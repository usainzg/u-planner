// Variants: other ways between two places on the route, and escape routes that leave it for good.
// A variant is { id, name, at: [from, to], loose, used, points }. Its points hold their own lines,
// so it never needs routing. `at` are distances along the route, to tell apart two passes of one place.
import { cumulative, dist } from './geo.js';
import { flipTurns } from './turns.js';

const NEAR = 40; // metres within which an end still counts as on the route

export const lineOf = (points) => points.slice(1).flatMap((p, i) => (i ? p.track.coords.slice(1) : p.track.coords));
export const lengthOf = (points) => cumulative(lineOf(points)).at(-1);

/** Where a variant leaves and rejoins the route, in metres, or null when it no longer fits. */
export function locate(samples, { points, at, loose }) {
  const find = (p, hint) => {
    const off = samples.map((s) => dist([s.lng, s.lat], [p.lng, p.lat])), min = off.reduce((a, b) => Math.min(a, b));
    if (min > NEAR) return null;
    let best = null, cost = Infinity;
    off.forEach((o, i) => {
      const c = Math.abs(samples[i].d - hint) + (o - min) * 4;
      if (o <= min + 25 && c < cost) { cost = c; best = samples[i].d; }
    });
    return best;
  };
  const from = find(points[0], at[0]), to = loose ? samples.at(-1).d : find(points.at(-1), at[1]);
  return from === null || to === null || to - from < 20 ? null : { from, to };
}

/** The same line, walked the other way. */
export function flip(points) {
  const n = points.length;
  return points.map((_, j) => {
    const { lng, lat } = points[n - 1 - j];
    if (!j) return { lng, lat, mode: 'route' };
    const { mode, track } = points[n - j];
    return {
      lng,
      lat,
      mode,
      track: {
        ...track,
        coords: track.coords.toReversed(),
        info: { ...track.info, runs: track.info.runs?.toReversed(), turns: flipTurns(track.info.turns, track.coords.length) },
      },
    };
  });
}
/** Variants of a route of `total` metres that has been turned around. Escape routes still lead out. */
export const flipAll = (variants, total) => variants.map((v) => (v.loose
  ? { ...v, at: [total - v.at[0], total] } : { ...v, points: flip(v.points), at: [total - v.at[1], total - v.at[0]] }));
