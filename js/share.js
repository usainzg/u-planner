// Routes packed into a link. The part after # never leaves the browser that opens it.
// The link holds a list of points as in planner.js, and in `l` the lines found between them, so that
// whoever opens it gets the same route without looking for the trails again.
import { isSpan } from './format.js';
import { cumulative, fillElevation, infoFromRuns, simplify } from './geo.js';
import { stopType } from './gpx.js';
import { cleanTurns } from './turns.js';

const E = 1e5; // about 1 m
const BAD = () => { throw new Error('Bad route link'); };
const number = (v, limit) => (Number.isFinite(v) && Math.abs(v) <= limit ? v : BAD());
const text = (v, max) => String(v ?? '').slice(0, max);

async function pipe(bytes, transform) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(transform)).arrayBuffer());
}

const FINE = 1; // metres a line may be off, to make the link shorter
/** Whole numbers as text, small ones in one character, like Google's encoded lines. */
function toText(numbers) {
  let out = '';
  for (const n of numbers) {
    let v = n < 0 ? -2 * n - 1 : 2 * n;
    for (; v >= 32; v = Math.floor(v / 32)) out += String.fromCharCode((v % 32) + 95);
    out += String.fromCharCode(v + 63);
  }
  return out;
}
function fromText(line) {
  const out = [];
  for (let i = 0, value = 0, unit = 1; i < line.length; i++) {
    const v = line.charCodeAt(i) - 63;
    if (!(v >= 0 && v < 64)) BAD();
    value += (v % 32) * unit;
    unit *= 32;
    if (v < 32) { out.push(value % 2 ? -(value + 1) / 2 : value / 2); value = 0; unit = 1; }
  }
  return out;
}

/** A line: each point as the difference from the one before, which is short. Without heights it starts with "-". */
function pack(coords) {
  let last = [0, 0, 0];
  const numbers = coords.flatMap(([lng, lat, ele]) => {
    const now = [Math.round(lng * E), Math.round(lat * E), ...(ele === null ? [] : [Math.round(ele)])];
    const out = now.map((v, i) => v - last[i]);
    last = now;
    return out;
  });
  return (coords[0][2] === null ? '-' : '') + toText(numbers);
}
function unpack(line) {
  if (typeof line !== 'string') return unpackList(line);
  const flat = line[0] === '-', step = flat ? 2 : 3, numbers = fromText(flat ? line.slice(1) : line);
  if (numbers.length < 2 * step || numbers.length % step) BAD();
  const coords = [];
  let [x, y, z] = [0, 0, 0];
  for (let i = 0; i < numbers.length; i += step) {
    x += numbers[i]; y += numbers[i + 1];
    if (!flat) z += numbers[i + 2];
    coords.push([number(x / E, 180), number(y / E, 85), flat ? null : number(z, 1e4)]);
  }
  return coords;
}
/** How the first links held a line: a list of [lng, lat, height or null, …]. They must keep working. */
function unpackList(flat) {
  if (!Array.isArray(flat) || flat.length < 6 || flat.length % 3) BAD();
  const coords = [];
  let [x, y, z] = [0, 0, 0];
  for (let i = 0; i < flat.length; i += 3) {
    x += flat[i]; y += flat[i + 1];
    if (flat[i + 2] !== null) z += flat[i + 2];
    coords.push([number(x / E, 180), number(y / E, 85), flat[i + 2] === null ? null : number(z, 1e4)]);
  }
  return coords;
}

/** A line and what is known about it: [line, imported, runs, turns]. */
function packTrack({ coords: line, info, imported }) {
  const heights = fillElevation(line, cumulative(line)), coords = line.map(([x, y], i) => [x, y, heights?.[i] ?? null]);
  const turns = info.turns ?? null, keep = simplify(coords, FINE, turns?.map(([i]) => i));
  return [
    pack(keep.map((i) => coords[i])),
    imported ? 1 : 0,
    (info.runs ?? []).map((r) => [Math.round(r.m), r.surface, r.sac]),
    turns?.map(([i, type]) => [keep.indexOf(i), type]) ?? 0,
  ];
}
const packPoint = (p) => [
  Math.round(p.lng * E), Math.round(p.lat * E), p.mode === 'line' ? 1 : 0,
  ...(p.track ? packTrack(p.track) : []),
];
const place = (a) => ({ lng: number(a[0] / E, 180), lat: number(a[1] / E, 85) });
const SURFACES = ['trail', 'gravel', 'paved', 'unknown'];
function unpackTrack([line, imported, runs, turns]) {
  const coords = unpack(line);
  return {
    coords,
    imported: !!imported,
    info: infoFromRuns((runs ?? []).map(([m, surface, sac]) => ({
      m: number(m, 1e7), surface: SURFACES.includes(surface) ? surface : 'unknown', sac: /^T[1-6]$/.test(sac) ? sac : null,
    })), cleanTurns(turns, coords.length)),
  };
}
const unpackPoint = (p, i) => ({
  ...place(p), mode: p[2] ? 'line' : 'route',
  ...(i && p[3] && { track: unpackTrack(p.slice(3)) }),
});
function unpackVariant([name, used, loose, at, points]) {
  if (!Array.isArray(points) || points.length < 2 || points.length > 200 || !points.slice(1).every((p) => p[3])) BAD();
  return {
    id: crypto.randomUUID(),
    name: text(name, 60),
    used: !!used,
    loose: !!loose,
    at: [number(at?.[0], 1e7), number(at[1], 1e7)],
    points: points.map(unpackPoint),
  };
}

/**
 * `legs` are the lines found between the points, as planner.leg() gives them. Without them the link is
 * shorter: only points, stops and imported lines, which nobody could look up again.
 */
export async function toLink(state, legs = null, base = location.origin + location.pathname) {
  const points = legs ? state.points : state.points.map((p) => (p.track?.imported ? p : { ...p, track: null }));
  const found = legs?.flatMap((leg, i) => (leg && !points[i + 1].track ? [[i, ...packTrack(leg)]] : []));
  const data = {
    v: 1, n: state.name, p: state.profile, m: state.maxSac,
    s: state.stops.map((s) => [
      Math.round(s.lng * E),
      Math.round(s.lat * E),
      s.name,
      s.minutes ?? 0,
      stopType(s.type),
      s.night ? 1 : 0,
      ...(s.limit ? [s.limit] : []),
    ]),
    ...((state.target || state.limit) && { t: [state.target ?? 0, state.limit ?? 0] }),
    w: points.map(packPoint),
    ...(found?.length && { l: found }),
    ...(legs && state.variants?.length && { x: state.variants.map((v) => [
      v.name,
      v.used ? 1 : 0,
      v.loose ? 1 : 0,
      v.at.map(Math.round),
      v.points.map(packPoint),
    ]) }),
  };
  const bytes = await pipe(new TextEncoder().encode(JSON.stringify(data)), new CompressionStream('deflate-raw'));
  let raw = '';
  for (const b of bytes) raw += String.fromCharCode(b);
  return `${base}#r=${btoa(raw).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}`;
}

/** Personal speeds as #s=run:405,1.1,0.9,1.3,2.1;hike:… (flat pace in s/km, then factors by slope). */
export function speedsFromLink(hash) {
  const out = {};
  for (const part of hash.replace(/^#s=/, '').split(';')) {
    const [activity, list = ''] = part.split(':');
    const [pace, ...factors] = list.split(',').map(Number);
    if (!['run', 'hike'].includes(activity) || !(pace >= 120 && pace <= 3600)) BAD();
    if (factors.length !== 4 || !factors.every((f) => f >= 0.3 && f <= 10)) BAD();
    out[activity] = { pace, factors };
  }
  return out;
}

/** Links can come from anyone, so every value is checked. */
export async function fromLink(hash) {
  const raw = atob(hash.replace(/^#r=/, '').replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = await pipe(Uint8Array.from(raw, (c) => c.charCodeAt(0)), new DecompressionStream('deflate-raw'));
  const d = JSON.parse(new TextDecoder().decode(bytes));
  if (d.v !== 1 || !Array.isArray(d.w) || !d.w.length || d.w.length > 500) BAD();
  return {
    name: text(d.n, 80),
    profile: d.p === 'shortest' ? 'shortest' : 'trail',
    maxSac: [1, 2, 3, 4, 5, 6].includes(d.m) ? d.m : 3,
    stops: (d.s ?? []).slice(0, 100).map((s) => ({
      ...place(s),
      name: text(s[2], 60),
      minutes: Math.min(600, Math.max(0, Math.round(s[3]) || 0)),
      type: stopType(s[4]),
      ...(s[5] === 1 && { night: true }),
      ...(isSpan(s[6]) && { limit: s[6] }),
      kind: 'stop',
      id: crypto.randomUUID(),
    })),
    target: isSpan(d.t?.[0]) ? d.t[0] : null,
    limit: isSpan(d.t?.[1]) ? d.t[1] : null,
    points: d.w.map(unpackPoint),
    // The lines found between points, as [index of the leg, { coords, info }]
    found: (d.l ?? []).slice(0, 500).flatMap(([i, ...track]) => {
      if (!Number.isInteger(i) || i < 0 || i > d.w.length - 2) BAD();
      const { coords, info } = unpackTrack(track);
      return [[i, { coords, info }]];
    }),
    variants: (d.x ?? []).slice(0, 20).map(unpackVariant),
  };
}
