// Marked trails (GR, PR and others) from Waymarked Trails, which reads them from OpenStreetMap.
import { cumulative, dist, sliceRuns } from './geo.js';
import { classify } from './router.js';

const API = 'https://hiking.waymarkedtrails.org/api/v1';
const GAP = 60; // metres between two ways that still count as joined
const HALF = 20037508.342789244;
const toMetres = ([lng, lat]) => [(lng * HALF) / 180, (Math.log(Math.tan(((90 + lat) * Math.PI) / 360)) * HALF) / Math.PI];
const toDegrees = ([x, y]) => [(x * 180) / HALF, (Math.atan(Math.exp((y * Math.PI) / HALF)) * 360) / Math.PI - 90];

async function get(path) {
  const res = await fetch(`${API}/${path}`, { signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error(`Waymarked Trails ${res.status}`);
  return res.json();
}

const titleOf = ({ ref, name, id }) => [ref, name].filter(Boolean).join(' · ') || `Trail ${id}`;

/** Trails within `reach` degrees of longitude of a position: { id, title }. */
export async function trailsAt([lng, lat], reach) {
  const [x, y] = toMetres([lng, lat]), r = (reach * HALF) / 180;
  const box = [x - r, y - r, x + r, y + r].map((v) => v.toFixed(1)).join(',');
  const { results = [] } = await get(`list/by_area?bbox=${box}&limit=20`);
  return results.filter((t) => t.type === 'relation').map((t) => ({ id: t.id, title: titleOf(t) }));
}

/** Every way of the main line in order. Where directions split, the forward one is used. */
function ways(part) {
  if (Array.isArray(part)) return part.flatMap(ways);
  if (part?.geometry) return [part];
  return ways(part?.main ?? part?.ways ?? part?.forward ?? []);
}

const TAGS = ['surface', 'highway', 'tracktype', 'sac_scale'];
/** Joins ways end to end into stretches { coords, runs, length }, starting a new one at every gap. */
export function stretches(route) {
  const list = ways(route).map((w) => ({
    coords: w.geometry.coordinates.map(toDegrees),
    ...classify(TAGS.filter((k) => w.tags?.[k]).map((k) => `${k}=${w.tags[k]}`).join(' ')),
  })).filter((w) => w.coords.length > 1);
  const out = [];
  list.forEach((w, i) => {
    let { coords } = w;
    const next = list[i + 1]?.coords, last = out.at(-1);
    const ends = (a, b) => Math.min(dist(a, b[0]), dist(a, b.at(-1)));
    const joined = last && ends(last.coords.at(-1), coords) <= GAP;
    // Ways are drawn in either direction, so turn each to follow on from the one before.
    const flip = joined ? dist(last.coords.at(-1), coords.at(-1)) < dist(last.coords.at(-1), coords[0])
      : next && ends(coords[0], next) < ends(coords.at(-1), next);
    if (flip) coords = coords.toReversed();
    const run = { m: cumulative(coords).at(-1), surface: w.surface, sac: w.sac };
    if (joined) {
      last.coords.push(...coords.slice(dist(last.coords.at(-1), coords[0]) < 0.5 ? 1 : 0));
      last.runs.push(run);
    } else out.push({ coords: [...coords], runs: [run] });
  });
  return out.map((s) => ({ ...s, length: cumulative(s.coords).at(-1) }));
}

const cache = new Map();
export async function trail(id) {
  if (!cache.has(id)) {
    const d = await get(`details/relation/${id}`);
    if (cache.size > 10) cache.clear();
    cache.set(id, { id, title: titleOf(d), stretches: stretches(d.route) });
  }
  return cache.get(id);
}

export const isLoop = ({ coords }) => dist(coords[0], coords.at(-1)) <= GAP;

/**
 * The part of a stretch between two places given as { index, t, pos }, in the order they were
 * chosen. On a loop there are two ways round: the shorter one, unless `longer`.
 */
export function between(stretch, from, to, longer = false) {
  const { coords, runs } = stretch;
  const cum = cumulative(coords), total = cum.at(-1);
  const where = (p) => cum[p.index] + p.t * (cum[p.index + 1] - cum[p.index]);
  const [a, b] = [where(from), where(to)];
  const [first, second] = a <= b ? [from, to] : [to, from];
  const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
  const around = isLoop(stretch) && (hi - lo > total / 2) !== longer;
  const tidy = (list) => list.filter((c, i) => !i || dist(c, list[i - 1]) > 0.1);
  const cut = around
    ? tidy([second.pos, ...coords.slice(second.index + 1), ...coords.slice(0, first.index + 1), first.pos])
    : tidy([first.pos, ...coords.slice(first.index + 1, second.index + 1), second.pos]);
  const scale = runs.reduce((t, r) => t + r.m, 0) / total;
  const part = (x, y) => sliceRuns(runs, x * scale, y * scale);
  const kinds = around ? [...part(hi, total), ...part(0, lo)] : part(lo, hi);
  // Going around, the line above runs from the later place to the earlier one.
  const backwards = around ? a <= b : a > b;
  return backwards ? { coords: cut.toReversed(), runs: kinds.toReversed() } : { coords: cut, runs: kinds };
}
