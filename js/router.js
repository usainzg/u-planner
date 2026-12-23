// Trail routing through the public BRouter server (https://brouter.de).
import { infoFromRuns } from './geo.js';
import { turnsFromHints } from './turns.js';

const URL_BASE = 'https://brouter.de/brouter';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
async function request(points, { profile, maxSac }, extra = {}, retries = 2) {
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
    await sleep(Math.max(0, lastRequest + 400 - Date.now()));
    lastRequest = Date.now();
    let text = '', status = 0;
    try {
      const res = await fetch(`${URL_BASE}?${q}`, { signal: AbortSignal.timeout(30000) });
      status = res.status;
      text = await res.text();
      if (res.ok && text.startsWith('{')) {
        const f = JSON.parse(text).features[0];
        return { coords: f.geometry.coordinates, info: summarise(f.properties.messages, turnsFromHints(f.properties.voicehints)) };
      }
    } catch { /* network error or timeout: retried below */ }
    // Only these mean there is no route. Anything else is the shared server under load: try again.
    const final = status === 400 && /datafile|not mapped|island|no track found/i.test(text);
    const limited = status === 403 || status === 429;
    if (!final && attempt < retries) { await sleep((limited ? 5000 : 1500) * (attempt + 1)); continue; }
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
export function routeLeg(a, b, options, stillNeeded = () => true) {
  return enqueue(() => (stillNeeded() ? request([a, b], options) : null));
}
/** A round trip of roughly `metres`, setting off in compass `direction`. */
export function routeLoop(start, metres, direction, { maxSac }) {
  return enqueue(() => request([start], { profile: 'trail', maxSac }, {
    engineMode: 4, roundTripLength: Math.round(metres), direction: Math.round(direction) % 360,
  }, 0));
}
