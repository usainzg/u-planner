// Lines up recordings of one route, so that they can be compared place by place.
// Every watch draws a slightly different line, so distances alone do not name the same place.
import { climb, dist } from './geo.js';

const STEP = 10; // metres between compared places; more on very long routes
const MOST = 2500; // places at most, since every pair of them is looked at
const REACH = 30; // metres apart at which two places stop counting as the same
const STILL = 0.25; // metres per second below which you are standing

/** Seconds on the move up to each point. Watches wander while you stand, so look at 20 s at a time. */
export function movingTime(points) {
  const out = [0], gap = (i) => points[i][0] - points[i - 1][0] > 20;
  let a = 0, b = 0;
  for (let i = 1; i < points.length; i++) {
    const dt = points[i][0] - points[i - 1][0], mid = points[i - 1][0] + dt / 2;
    let from = i - 1, to = i;
    if (!gap(i)) {
      if (gap(i - 1 || 1) && i > 1) a = i - 1;
      while (a < i - 1 && points[a + 1][0] <= mid - 10) a++;
      b = Math.max(b, i);
      while (b < points.length - 1 && points[b][0] < mid + 10 && !gap(b + 1)) b++;
      from = a; to = b;
    }
    const speed = dist(points[from].slice(1, 3), points[to].slice(1, 3)) / (points[to][0] - points[from][0]);
    out.push(out[i - 1] + (speed < STILL ? 0 : dt));
  }
  return out;
}

/** The recording at an even spacing: arrays of lng, lat, time, moving time, elevation and heart rate. */
export function even(points, step) {
  const cum = [0], moving = movingTime(points);
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + dist(points[i - 1].slice(1, 3), points[i].slice(1, 3)));
  const total = cum.at(-1), n = Math.max(1, Math.floor(total / step));
  const out = { step: total / n, total, lng: [], lat: [], time: [], moving: [], ele: [], hr: [] };
  let j = 0;
  for (let i = 0; i <= n; i++) {
    const d = Math.min(total, i * out.step);
    while (j < cum.length - 2 && cum[j + 1] < d) j++;
    const [p, q] = [points[j], points[j + 1]], span = cum[j + 1] - cum[j], t = span ? (d - cum[j]) / span : 0;
    const mix = (a, b) => (a === null || b === null ? a ?? b : a + (b - a) * t);
    out.time.push(mix(p[0], q[0])); out.moving.push(mix(moving[j], moving[j + 1]));
    out.lng.push(mix(p[1], q[1])); out.lat.push(mix(p[2], q[2]));
    out.ele.push(mix(p[3], q[3])); out.hr.push(mix(p[4], q[4]));
  }
  const reach = Math.max(1, Math.round(30 / out.step)), raw = out.ele;
  out.ele = raw.map((_, i) => {
    const w = Math.min(reach, i, n - i);
    let sum = 0;
    for (let k = i - w; k <= i + w; k++) { if (raw[k] === null) return null; sum += raw[k]; }
    return sum / (2 * w + 1);
  });
  return out;
}

/**
 * Finds the longest stretch two even lines share, walked in the same order, and where each place of
 * `a` lies on `b`. Detours, early starts and places passed twice are allowed for.
 * (Smith-Waterman local alignment: near places add to the score, far ones and skips cost.)
 * Returns { from, to, at }: indexes into `a`, and for each a fractional index into `b`; or null.
 */
export function align(a, b) {
  const n = a.lng.length, m = b.lng.length;
  const ky = 111195, kx = ky * Math.cos((a.lat[0] * Math.PI) / 180);
  const xy = (l) => [Float32Array.from(l.lng, (v) => (v - a.lng[0]) * kx), Float32Array.from(l.lat, (v) => (v - a.lat[0]) * ky)];
  const [ax, ay] = xy(a), [bx, by] = xy(b);
  const back = new Uint8Array(n * m); // 0 start here, 1 both, 2 only a, 3 only b
  let before = new Float32Array(m), row = new Float32Array(m), best = 0, end = -1;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const near = Math.max(-1, 1 - Math.sqrt((ax[i] - bx[j]) ** 2 + (ay[i] - by[j]) ** 2) / REACH);
      const skip = Math.min(near, 0) - 0.15;
      let score = near + (i && j ? before[j - 1] : 0), way = i && j ? 1 : 0;
      if (i && before[j] + skip > score) { score = before[j] + skip; way = 2; }
      if (j && row[j - 1] + skip > score) { score = row[j - 1] + skip; way = 3; }
      if (score <= 0) { score = 0; way = 0; }
      row[j] = score; back[i * m + j] = way;
      if (score > best) { best = score; end = i * m + j; }
    }
    [before, row] = [row, before];
  }
  if (end < 0) return null;
  const at = new Float64Array(n).fill(NaN), least = new Float64Array(n).fill(Infinity), to = Math.floor(end / m);
  let from = to;
  for (let c = end; ;) {
    const i = Math.floor(c / m), j = c % m, d = Math.hypot(ax[i] - bx[j], ay[i] - by[j]);
    from = i;
    if (d < least[i]) { least[i] = d; at[i] = j; }
    const way = back[c];
    if (!way) break;
    c -= way === 1 ? m + 1 : way === 2 ? m : 1;
  }
  // Between two places of `b`, take the closest point of the line, and never step back.
  const off = new Float64Array(n);
  for (let i = from, last = 0; i <= to; i++) {
    let pos = at[i], close = Infinity;
    for (const j of [at[i] - 1, at[i]]) {
      if (j < 0 || j + 1 >= m) continue;
      const dx = bx[j + 1] - bx[j], dy = by[j + 1] - by[j], size = dx * dx + dy * dy;
      const t = size ? Math.max(0, Math.min(1, ((ax[i] - bx[j]) * dx + (ay[i] - by[j]) * dy) / size)) : 0;
      const d = Math.hypot(ax[i] - bx[j] - t * dx, ay[i] - by[j] - t * dy);
      if (d < close) { close = d; pos = j + t; }
    }
    at[i] = last = Math.max(last, pos);
    off[i] = close;
  }
  return { from, to, at, off };
}

const flipped = (l) => ({ ...l, lng: l.lng.toReversed(), lat: l.lat.toReversed() });
const share = (values, part) => values.toSorted((a, b) => a - b)[Math.floor((values.length - 1) * part)];

/**
 * Compares recordings with the first one, over the stretch they all share.
 * Returns { x, items, distance } with one item per recording: either { problem } or
 * { time, moving, ele, hr: one value per place in x, length, up, down, meanHr, off, offMost }.
 */
export function compareRecordings(recordings) {
  const step = Math.max(STEP, ...recordings.map((r) => even(r.points, 1e9).total / MOST));
  const lines = recordings.map((r) => even(r.points, step)), first = lines[0];
  const links = lines.map((l, k) => {
    if (!k) return { from: 0, to: l.lng.length - 1, at: l.lng.map((_, i) => i), off: l.lng.map(() => 0) };
    const enough = Math.max(200, 0.3 * Math.min(first.total, l.total)), long = (a) => (a ? (a.to - a.from) * first.step : 0);
    const link = align(first, l);
    if (long(link) >= enough) return link;
    return { problem: long(align(first, flipped(l))) >= enough ? 'Goes the other way round' : 'Not on the same route' };
  });
  const good = links.filter((l) => !l.problem);
  const from = Math.max(...good.map((l) => l.from));
  const to = Math.min(...good.map((l) => l.to));
  if (good.length < 2 || (to - from) * first.step < 100) {
    return {
      x: [],
      distance: 0,
      items: links.map((l, k) => ({
        problem: l.problem ?? (k && good.length > 1 ? 'Shares no stretch with all the others' : ''),
      })),
    };
  }
  const places = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const items = links.map((link, k) => {
    if (link.problem) return { problem: link.problem };
    const l = lines[k], read = (list) => places.map((i) => {
      const p = link.at[i], j = Math.min(list.length - 2, Math.floor(p)), [a, b] = [list[j], list[j + 1]];
      return a === null || b === null ? null : a + (b - a) * (p - j);
    });
    const since = (list) => list.map((v) => v - list[0]);
    const raw = read(l.time), [a, b] = [link.at[from], link.at[to]];
    const ele = l.ele.slice(Math.floor(a), Math.ceil(b) + 1), known = !ele.includes(null);
    const beats = recordings[k].points.filter((p) => p[4] && p[0] >= raw[0] && p[0] <= raw.at(-1));
    const off = places.map((i) => link.off[i]);
    return {
      time: since(raw), moving: since(read(l.moving)), ele: read(l.ele), hr: read(l.hr), length: (b - a) * l.step,
      ...(known ? climb(ele) : { up: null, down: null }),
      meanHr: beats.length ? beats.reduce((t, p) => t + p[4], 0) / beats.length : null,
      off: k ? share(off, 0.5) : null, offMost: k ? share(off, 0.95) : null,
    };
  });
  return {
    x: places.map((i) => (i - from) * first.step),
    items,
    distance: (to - from) * first.step,
    places: places.map((i) => [first.lng[i], first.lat[i]]),
  };
}

/** Seconds each recording took for every kilometre of the shared stretch: [{ end, length, times }]. */
export function kilometres({ x, items }, key = 'time') {
  const out = [];
  for (let from = 0, end = 1000; from < x.length - 1; end += 1000) {
    let to = x.findIndex((d) => d >= end);
    if (to < 0 || x.at(-1) - x[to] < 50) to = x.length - 1; // a few metres at the end belong to the last one
    out.push({
      end: x[to],
      length: x[to] - x[from],
      times: items.map((it) => (it.problem === undefined ? it[key][to] - it[key][from] : null)),
    });
    from = to;
  }
  return out;
}
