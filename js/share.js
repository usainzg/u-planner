// Routes packed into a link. The part after # never leaves the browser that opens it.
import { infoFromRuns } from './geo.js';
import { stopType } from './gpx.js';
import { cleanTurns } from './turns.js';

const E = 1e5; // about 1 m
const BAD = () => { throw new Error('Bad route link'); };
const number = (v, limit) => (Number.isFinite(v) && Math.abs(v) <= limit ? v : BAD());
const text = (v, max) => String(v ?? '').slice(0, max);

async function pipe(bytes, transform) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(transform)).arrayBuffer());
}

/** Coordinates as differences from the previous point, which compress well. */
function pack(coords) {
  let last = [0, 0, 0];
  return coords.flatMap(([lng, lat, ele]) => {
    const now = [Math.round(lng * E), Math.round(lat * E), Number.isFinite(ele) ? Math.round(ele) : null];
    const out = [now[0] - last[0], now[1] - last[1], now[2] === null ? null : now[2] - last[2]];
    last = [now[0], now[1], now[2] ?? last[2]];
    return out;
  });
}
function unpack(flat) {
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

const packPoint = (p) => [
  Math.round(p.lng * E), Math.round(p.lat * E), p.mode === 'line' ? 1 : 0,
  ...(p.track ? [
    pack(p.track.coords),
    p.track.imported ? 1 : 0,
    (p.track.info.runs ?? []).map((r) => [Math.round(r.m), r.surface, r.sac]),
    p.track.info.turns ?? 0,
  ] : []),
];
const place = (a) => ({ lng: number(a[0] / E, 180), lat: number(a[1] / E, 85) });
const SURFACES = ['trail', 'gravel', 'paved', 'unknown'];
const unpackPoint = (p, i) => ({
  ...place(p), mode: p[2] ? 'line' : 'route',
  ...(i && p[3] && {
    track: {
      coords: unpack(p[3]), imported: !!p[4],
      info: infoFromRuns((p[5] ?? []).map(([m, surface, sac]) => ({
        m: number(m, 1e7), surface: SURFACES.includes(surface) ? surface : 'unknown', sac: /^T[1-6]$/.test(sac) ? sac : null,
      })), cleanTurns(p[6], p[3].length / 3)),
    },
  }),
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

export async function toLink(state, base = location.origin + location.pathname) {
  const data = {
    v: 1, n: state.name, p: state.profile, m: state.maxSac,
    s: state.stops.map((s) => [
      Math.round(s.lng * E),
      Math.round(s.lat * E),
      s.name,
      s.minutes ?? 0,
      stopType(s.type),
      s.night ? 1 : 0,
    ]),
    w: state.points.map(packPoint),
    ...(state.variants?.length && { x: state.variants.map((v) => [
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
      kind: 'stop',
      id: crypto.randomUUID(),
    })),
    points: d.w.map(unpackPoint),
    variants: (d.x ?? []).slice(0, 20).map(unpackVariant),
  };
}
