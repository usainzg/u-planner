// All saved routes in one file, and back.
import { isSpan } from './format.js';
import { infoFromRuns } from './geo.js';
import { stopType } from './gpx.js';
import { cleanTurns } from './turns.js';

const BAD = () => { throw new Error('This is not a u-planner backup, or it is damaged.'); };
const num = (v, limit) => (typeof v === 'number' && Math.abs(v) <= limit ? v : BAD());
const text = (v, max) => String(v ?? '').slice(0, max);
const uuid = (v) => (/^[\w-]{8,64}$/.test(v) ? v : crypto.randomUUID());
const list = (v, max) => (Array.isArray(v) && v.length <= max ? v : BAD());
const place = (p) => ({ lng: num(p?.lng, 180), lat: num(p?.lat, 85) });
const SURFACES = ['trail', 'gravel', 'paved', 'unknown'];

const path = (t) => ({
  coords: list(t?.coords, 2e5).map((c) => [num(c?.[0], 180), num(c[1], 85), Number.isFinite(c[2]) ? num(c[2], 1e4) : null]),
  info: infoFromRuns(list(t.info?.runs ?? [], 1e5).map((r) => ({
    m: num(r?.m, 1e7), surface: SURFACES.includes(r.surface) ? r.surface : 'unknown', sac: /^T[1-6]$/.test(r.sac) ? r.sac : null,
  })), cleanTurns(t.info?.turns, t.coords.length)),
});

const point = (p) => ({
  ...place(p), mode: p.mode === 'line' ? 'line' : 'route',
  ...(p.track && { track: { ...path(p.track), imported: !!p.track.imported } }),
});
const variant = (v) => {
  const points = list(v?.points, 5000).map(point);
  if (points.length < 2 || !points.slice(1).every((p) => p.track?.coords.length > 1)) BAD();
  return {
    id: uuid(v.id),
    name: text(v.name, 60),
    used: v.used === true,
    loose: v.loose === true,
    at: [num(v.at?.[0], 1e7), num(v.at[1], 1e7)],
    points,
  };
};

export const toBackup = (routes) => JSON.stringify({ app: 'u-planner', version: 1, saved: new Date().toISOString(), routes });

/** Files can come from anywhere, so only known fields with sensible values are kept. */
export function fromBackup(json) {
  let data;
  try { data = JSON.parse(json); } catch { BAD(); }
  if (data?.app !== 'u-planner' || data.version !== 1) BAD();
  return list(data.routes, 5000).map((r) => ({
    id: uuid(r?.id), name: text(r.name, 80) || 'Route',
    profile: r.profile === 'shortest' ? 'shortest' : 'trail',
    maxSac: [1, 2, 3, 4, 5, 6].includes(r.maxSac) ? r.maxSac : 3,
    distance: num(r.distance, 1e7), ascent: Number.isFinite(r.ascent) ? r.ascent : null, updated: num(r.updated, 1e14),
    points: list(r.points, 5000).map(point),
    ...(r.variants?.length && { variants: list(r.variants, 50).map(variant) }),
    ...(isSpan(r.target) && { target: r.target }),
    ...(isSpan(r.limit) && { limit: r.limit }),
    stops: list(r.stops ?? [], 500).map((s) => ({
      ...place(s),
      id: uuid(s.id),
      name: text(s.name, 60),
      kind: 'stop',
      type: stopType(s.type),
      ...(s.night === true && { night: true }),
      ...(isSpan(s.limit) && { limit: s.limit }),
      minutes: Math.min(600, Math.max(0, Math.round(s.minutes) || 0)),
      ...(s.place && { place: typeof s.place === 'number' ? s.place : text(s.place, 60) }),
    })),
    legs: list(r.legs ?? [], 5000).map((l) => [text(l?.[0], 500), path(l?.[1])]),
  }));
}
/** How many routes are not in the last backup, or changed since. `kept` has the `updated` of each route in it, by id. */
export const missing = (routes, kept) => routes.filter((r) => !(kept[r.id] >= r.updated)).length;

/** Restored routes to store: new ones, and those newer than what is already here. */
export const newer = (restored, current) => {
  const have = new Map(current.map((r) => [r.id, r.updated]));
  return restored.filter((r) => !(have.get(r.id) >= r.updated));
};

export const SORTS = {
  newest: (a, b) => b.updated - a.updated,
  name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
  longest: (a, b) => b.distance - a.distance,
  shortest: (a, b) => a.distance - b.distance,
  climb: (a, b) => (b.ascent ?? 0) - (a.ascent ?? 0),
};
const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Saved routes whose name has every word, ignoring accents, in the chosen order. */
export function pick(routes, query, sort) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return routes.filter((r) => words.every((w) => plain(r.name).includes(w))).sort(SORTS[sort] ?? SORTS.newest);
}
