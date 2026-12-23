// The fast trail router: the Valhalla server of FOSSGIS. It answers in a fraction of a second.
import { cumulative, dist, infoFromRuns } from './geo.js';
import { turnsFromManeuvers } from './turns.js';

const URL_BASE = 'https://valhalla1.openstreetmap.de/';
const GAP = 1050; // ms between requests: the server is shared
const FAR = 150; // metres from a point to the line that call for a closer look
const HARDEST = 6; // SAC grade
const STEP = 30; // metres between elevations

/** Valhalla's encoded line, as [lng, lat] pairs. */
export function decode(text) {
  const out = [], sum = [0, 0];
  for (let i = 0; i < text.length;) {
    for (const k of [0, 1]) {
      let value = 0, shift = 0, b;
      do { b = text.charCodeAt(i++) - 63; value |= (b & 31) << shift; shift += 5; } while (b >= 32);
      sum[k] += value & 1 ? ~(value >> 1) : value >> 1;
    }
    out.push([sum[1] / 1e6, sum[0] / 1e6]);
  }
  return out;
}

/** Heights given at even steps along the line, for each of its points. */
export function spread(coords, heights) {
  if (!heights?.length) return coords.map(([x, y]) => [x, y, null]);
  const cum = cumulative(coords), scale = cum.at(-1) ? (heights.length - 1) / cum.at(-1) : 0;
  return coords.map(([x, y], i) => {
    const at = cum[i] * scale, k = Math.min(heights.length - 1, Math.floor(at)), next = heights[k + 1] ?? heights[k];
    return [x, y, heights[k] + (next - heights[k]) * (at - k)];
  });
}

const SURFACE = { paved_smooth: 'paved', paved: 'paved', paved_rough: 'paved', compacted: 'gravel', gravel: 'gravel', dirt: 'trail', path: 'trail', impassable: 'trail' };
const KINDS = { path: 'trail', mountain_bike: 'trail', track: 'gravel' };
const PATHS = /^(footway|path|track|steps|sidewalk|pedestrian|bridleway|pedestrian_crossing|mountain_bike)$/;
/** Surface and SAC grade along the line, and the metres on paved roads. */
export function readEdges(coords, edges) {
  const cum = cumulative(coords), runs = [];
  let road = 0;
  for (const e of edges) {
    const m = cum[e.end_shape_index] - cum[e.begin_shape_index];
    if (!(m > 0)) continue;
    // Unless paved, the kind of way says more: Valhalla guesses the surface of untagged paths.
    const known = SURFACE[e.surface] ?? 'unknown', surface = known === 'paved' ? known : KINDS[e.use] ?? known;
    const sac = e.sac_scale >= 1 && e.sac_scale <= 6 ? `T${e.sac_scale}` : null;
    if (surface === 'paved' && !PATHS.test(e.use)) road += m;
    const last = runs.at(-1);
    if (last && last.surface === surface && last.sac === sac) last.m += m;
    else runs.push({ m, surface, sac });
  }
  return { runs, road };
}

let last = 0, queue = Promise.resolve();
function post(path, body, signal) {
  const job = queue.then(async () => {
    if (signal?.aborted) return null;
    await new Promise((r) => setTimeout(r, Math.max(0, last + GAP - Date.now())));
    if (signal?.aborted) return null;
    last = Date.now();
    const res = await fetch(URL_BASE + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      signal: AbortSignal.any([AbortSignal.timeout(6000), ...(signal ? [signal] : [])]),
    });
    return res.ok ? res.json() : null;
  }).catch(() => null);
  queue = job;
  return job;
}

const ask = (a, b, options, signal) => post('route', {
  locations: [a, b].map(([lon, lat]) => ({ lon, lat })), costing: 'pedestrian', costing_options: { pedestrian: options },
  directions_type: 'maneuvers', elevation_interval: STEP,
}, signal);
const gaps = (a, b, coords) => [dist(a, coords[0]), dist(b, coords.at(-1))];

async function line(a, b, options, signal, draft) {
  const answer = await ask(a, b, options, signal);
  const leg = answer?.trip?.legs?.[0], flat = leg ? decode(leg.shape) : [];
  if (flat.length < 2) return null;
  const far = gaps(a, b, flat);
  if (Math.max(...far) > FAR && options.max_hiking_difficulty < HARDEST) {
    // Is that simply the nearest trail, or was a nearer one too hard? Then this is not what was meant.
    const any = (await ask(a, b, { ...options, max_hiking_difficulty: HARDEST }, signal))?.trip?.legs?.[0];
    if (!any || gaps(a, b, decode(any.shape)).some((g, i) => g < far[i] - 30)) return null;
  }
  const coords = spread(flat, leg.elevation);
  draft?.(coords);
  const known = await post('trace_attributes', {
    encoded_polyline: leg.shape, shape_match: 'edge_walk', costing: 'pedestrian', costing_options: { pedestrian: options },
    filters: { action: 'include', attributes: ['edge.surface', 'edge.sac_scale', 'edge.use', 'edge.begin_shape_index', 'edge.end_shape_index'] },
  }, signal);
  if (signal?.aborted) return null;
  const length = cumulative(coords).at(-1);
  const { runs, road } = known?.edges ? readEdges(coords, known.edges) : { runs: [{ m: length, surface: 'unknown', sac: null }], road: 0 };
  return { coords, info: infoFromRuns(runs, turnsFromManeuvers(leg.maneuvers)), length, road };
}

/** The better of two lines for someone who prefers trails: road metres count double. */
export const better = (a, b) => (b && b.length + b.road < a.length + a.road ? b : a);

/**
 * The leg { coords, info, length, road }, or null when this router has none. `draft` gets the line
 * as soon as it is known, before its surface is.
 */
export async function fastLeg(a, b, { profile, maxSac }, signal, draft) {
  const limit = { max_hiking_difficulty: maxSac };
  const direct = await line(a, b, { ...limit, shortest: true }, signal, draft);
  if (!direct || profile === 'shortest' || direct.road < Math.max(300, 0.1 * direct.length)) return direct;
  return better(direct, await line(a, b, { ...limit, use_tracks: 1, walkway_factor: 0.3, sidewalk_factor: 2 }, signal));
}
