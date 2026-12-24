// Finds the trail between two points: the fast router first, then the public BRouter server
// (https://brouter.de), which looks harder for trails but can take many seconds.
import { infoFromRuns } from './geo.js';
import { turnsFromHints } from './turns.js';
import { fastLeg } from './valhalla.js';

const URL_BASE = 'https://brouter.de/brouter';
/** Waits, but no longer once `signal` is aborted. */
const sleep = (ms, signal) => new Promise((r) => {
  const t = setTimeout(r, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true });
});

const PAVED = /^(asphalt|paved|concrete.*|paving_stones|sett|cobblestone.*|metal|chipseal|bricks?)$/;
const GRAVEL = /^(gravel|fine_gravel|compacted|pebblestone)$/;
const TRAIL = /^(ground|dirt|earth|grass|rock|rocks|stone|mud|sand|unpaved|wood|woodchips|snow|ice|scree|bare_rock|roots|grass_paver)$/;
const SAC = {
  hiking: 'T1', mountain_hiking: 'T2', demanding_mountain_hiking: 'T3',
  alpine_hiking: 'T4', demanding_alpine_hiking: 'T5', difficult_alpine_hiking: 'T6',
};

export function classify(wayTags) {
  const tags = Object.fromEntries(wayTags.split(' ').filter(Boolean).map((t) => {
    const at = t.indexOf('=');
    return [t.slice(0, at), t.slice(at + 1)];
  }));
  const { surface = '', highway = '', tracktype } = tags;
  let kind = 'unknown';
  if (PAVED.test(surface)) kind = 'paved';
  else if (GRAVEL.test(surface)) kind = 'gravel';
  else if (TRAIL.test(surface)) kind = 'trail';
  else if (highway === 'path') kind = 'trail';
  else if (highway === 'track') kind = tracktype === 'grade1' ? 'paved' : 'gravel';
  else if (/^(motorway|trunk|primary|secondary|tertiary|residential|living_street|pedestrian|unclassified)/.test(highway)) kind = 'paved';
  return { surface: kind, sac: SAC[tags.sac_scale] ?? null };
}

/** Surface, SAC grade and turns along a routed leg. */
export function summarise(messages, turns) {
  const [head, ...rows] = messages;
  const iDist = head.indexOf('Distance'), iTags = head.indexOf('WayTags');
  const runs = [];
  for (const row of rows) {
    const m = Number(row[iDist]), c = classify(row[iTags]), last = runs.at(-1);
    if (last && last.surface === c.surface && last.sac === c.sac) last.m += m;
    else runs.push({ m, ...c });
  }
  return infoFromRuns(runs, turns);
}

let lastRequest = 0;
async function request(points, { profile, maxSac }, extra = {}, retries = 2, signal = undefined) {
  const q = new URLSearchParams({
    lonlats: points.map((p) => `${p[0]},${p[1]}`).join('|'),
    profile: 'hiking-mountain',
    alternativeidx: 0,
    format: 'geojson',
    timode: 1, // include turns
    'profile:SAC_scale_limit': maxSac,
    'profile:SAC_scale_preferred': Math.min(2, maxSac),
    'profile:processUnusedTags': 1,
    'profile:shortest_way': profile === 'shortest' ? 1 : 0,
    ...extra,
  });
  for (let attempt = 0; ; attempt++) {
    await sleep(Math.max(0, lastRequest + 400 - Date.now()), signal);
    if (signal?.aborted) return null;
    lastRequest = Date.now();
    let text = '', status = 0;
    try {
      const limit = AbortSignal.timeout(30000);
      const res = await fetch(`${URL_BASE}?${q}`, { signal: signal ? AbortSignal.any([limit, signal]) : limit });
      status = res.status;
      text = await res.text();
      if (res.ok && text.startsWith('{')) {
        const f = JSON.parse(text).features[0];
        return {
          coords: f.geometry.coordinates,
          info: summarise(f.properties.messages, turnsFromHints(f.properties.voicehints)),
        };
      }
    } catch { /* network error or timeout: retried below */ }
    if (signal?.aborted) return null;
    // Only these mean there is no route. Anything else is the shared server under load: try again.
    const final = status === 400 && /datafile|not mapped|island|no track found/i.test(text);
    const limited = status === 403 || status === 429;
    if (!final && attempt < retries) { await sleep((limited ? 5000 : 1500) * (attempt + 1), signal); continue; }
    if (!final) console.warn(`BRouter ${status}: ${text.slice(0, 200)}`);
    if (limited) throw new Error('The routing service is limiting requests. Wait a minute, then retry.');
    if (!final) throw new Error('The routing service is not responding. Retry in a moment.');
    if (/datafile.*not found/i.test(text)) throw new Error('There is no trail data for this area. Move a point or use a straight line.');
    if (/not mapped/i.test(text)) throw new Error('One of them is too far from any trail. Move it or use a straight line.');
    throw new Error('No trail connects these points. Move one or use a straight line.');
  }
}

// One request at a time: BRouter cancels parallel requests from the same visitor.
let queue = Promise.resolve();
function enqueue(run) {
  const job = queue.then(run);
  queue = job.catch(() => {});
  return job;
}
/** Null when `signal` is aborted: the next leg then does not wait for this one. */
export function brouterLeg(a, b, options, signal, retries = 2) {
  return enqueue(() => (signal?.aborted ? null : request([a, b], options, {}, retries, signal)));
}
// How much paved road makes it worth asking for something better: this share and these metres.
const ROADS = 0.4, ROAD_METRES = 800;
const PATIENCE = 10000; // ms to wait for that
/** `draft` gets an early line to show while the search goes on. */
export async function routeLeg(a, b, options, signal, draft, { fast = fastLeg, thorough = brouterLeg } = {}) {
  const leg = await fast(a, b, options, signal, draft);
  if (signal?.aborted) return null;
  // No line within the difficulty limit, or the service is down.
  if (!leg) return thorough(a, b, options, signal);
  const quick = { coords: leg.coords, info: leg.info };
  if (options.profile === 'shortest' || leg.road < Math.max(ROAD_METRES, ROADS * leg.length)) return quick;
  draft?.(leg.coords);
  const limit = AbortSignal.timeout(PATIENCE);
  try {
    const other = await thorough(a, b, options, signal ? AbortSignal.any([signal, limit]) : limit, 0);
    return signal?.aborted ? null : other ?? quick;
  } catch { return signal?.aborted ? null : quick; }
}
/** A round trip of roughly `metres`, setting off in compass `direction`. */
export function routeLoop(start, metres, direction, { maxSac }) {
  return enqueue(() => request([start], { profile: 'trail', maxSac }, {
    engineMode: 4, roundTripLength: Math.round(metres), direction: Math.round(direction) % 360,
  }, 0));
}
