// Pure geometry and route maths. Coordinates are [lng, lat, elevation|null].

const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;

export function dist(a, b) {
  const dLat = rad(b[1] - a[1]);
  const dLng = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Points along a straight line, at most `step` metres apart, both ends included. */
export function densify(a, b, step = 25, max = 400) {
  const n = Math.max(1, Math.min(max, Math.ceil(dist(a, b) / step)));
  return Array.from({ length: n + 1 }, (_, i) => [
    a[0] + ((b[0] - a[0]) * i) / n,
    a[1] + ((b[1] - a[1]) * i) / n,
  ]);
}

/**
 * The indexes to keep of a line drawn with fewer points, so that no place or height is off by more
 * than `tolerance` metres. The ends and the indexes in `keep` always stay. Heights must be known
 * everywhere or nowhere, see fillElevation().
 */
export function simplify(coords, tolerance, keep = []) {
  const cum = cumulative(coords), kept = new Set([0, coords.length - 1, ...keep]);
  const fixed = [...kept].sort((a, b) => a - b), todo = fixed.slice(1).map((b, i) => [fixed[i], b]);
  const kx = Math.cos(rad(coords[0][1])) * rad(1) * R, ky = rad(1) * R;
  while (todo.length) {
    const [from, to] = todo.pop(), a = coords[from], b = coords[to];
    const dx = (b[0] - a[0]) * kx, dy = (b[1] - a[1]) * ky, square = dx * dx + dy * dy;
    let worst = tolerance, at = -1;
    for (let i = from + 1; i < to; i++) {
      const c = coords[i], x = (c[0] - a[0]) * kx, y = (c[1] - a[1]) * ky;
      const t = square ? Math.max(0, Math.min(1, (x * dx + y * dy) / square)) : 0;
      let off = Math.hypot(x - t * dx, y - t * dy);
      if (Number.isFinite(c[2])) {
        const height = a[2] + ((b[2] - a[2]) * (cum[i] - cum[from])) / (cum[to] - cum[from] || 1);
        off = Math.max(off, Math.abs(c[2] - height));
      }
      if (off > worst) { worst = off; at = i; }
    }
    if (at > 0) { kept.add(at); todo.push([from, at], [at, to]); }
  }
  return [...kept].sort((a, b) => a - b);
}

export function cumulative(coords) {
  const out = [0];
  for (let i = 1; i < coords.length; i++) out.push(out[i - 1] + dist(coords[i - 1], coords[i]));
  return out;
}

/** Fill elevation gaps by interpolating over distance. Returns null when nothing is known. */
export function fillElevation(coords, cum) {
  const ele = coords.map((c) => (Number.isFinite(c[2]) ? c[2] : null));
  const known = ele.flatMap((e, i) => (e === null ? [] : [i]));
  if (!known.length) return null;
  let k = 0;
  return ele.map((e, i) => {
    if (e !== null) return e;
    while (k < known.length && known[k] < i) k++;
    const next = known[k];
    const prev = known[k - 1];
    if (prev === undefined) return ele[next];
    if (next === undefined) return ele[prev];
    const span = cum[next] - cum[prev];
    return span ? ele[prev] + ((ele[next] - ele[prev]) * (cum[i] - cum[prev])) / span : ele[prev];
  });
}

/** Total climb and drop, ignoring wobbles smaller than `threshold` metres. */
export function climb(ele, threshold = 4) {
  let up = 0, down = 0, low = ele[0], high = ele[0], dir = 0, ref = ele[0];
  for (const e of ele) {
    if (dir === 0) {
      low = Math.min(low, e);
      high = Math.max(high, e);
      if (e - low >= threshold) { dir = 1; ref = low; down += ele[0] - low; high = e; }
      else if (high - e >= threshold) { dir = -1; ref = high; up += high - ele[0]; low = e; }
    } else if (dir === 1) {
      if (e > high) high = e;
      else if (high - e >= threshold) { up += high - ref; ref = high; low = e; dir = -1; }
    } else {
      if (e < low) low = e;
      else if (e - low >= threshold) { down += ref - low; ref = low; high = e; dir = 1; }
    }
  }
  if (dir === 1) up += high - ref;
  if (dir === -1) down += ref - low;
  return { up, down };
}

/**
 * Seconds to cover `d` metres while climbing `dz`, given a flat pace in s/km.
 * Hike: Swiss Alpine Club rates (400 m/h up, 800 m/h down; larger part plus half the smaller).
 * Run: Minetti's energy cost of gradient running, with a floor on downhill gains
 * because nobody descends technical trail as fast as the energy cost suggests.
 */
export function segmentTime(d, dz, activity, pace) {
  if (!d) return 0;
  const flat = (d / 1000) * pace;
  if (activity === 'hike') {
    const vertical = dz > 0 ? dz * 9 : -dz * 4.5;
    return Math.max(flat, vertical) + Math.min(flat, vertical) / 2;
  }
  const g = Math.max(-0.45, Math.min(0.45, dz / d));
  if (g < -0.15) return flat * (0.9 + (-g - 0.15) * 3);
  const cost = 155.4 * g ** 5 - 30.4 * g ** 4 - 43.3 * g ** 3 + 46.3 * g ** 2 + 19.5 * g + 3.6;
  return flat * Math.max(0.9, cost / 3.6);
}

/** The part of a route between two samples, in figures. `pace` is in seconds per km, `grade` in %. */
export function figuresOf(samples, from, to) {
  const part = samples.slice(from, to + 1), a = part[0], z = part.at(-1), ele = part.map((s) => s.ele);
  const distance = z.d - a.d, time = z.time - a.time;
  return {
    distance, time,
    ...climb(ele), // up, down
    pace: (time / distance) * 1000,
    grade: Math.round(((z.ele - a.ele) / distance) * 100) || 0, // never -0
    low: ele.reduce((x, y) => Math.min(x, y)),
    high: ele.reduce((x, y) => Math.max(x, y)),
  };
}

export const SLOPE_STEPS = [-20, -10, 10, 20];

/** The built-in model expressed as pace factors at SLOPE_STEPS, relative to the flat. */
export const modelFactors = (activity, pace) =>
  SLOPE_STEPS.map((g) => segmentTime(1000, g * 10, activity, pace) / pace);

/**
 * Seconds for `d` metres at `grade` percent, from personal pace factors at SLOPE_STEPS.
 * Between the steps pace is interpolated; beyond them vertical speed stays constant.
 */
export function personalTime(d, grade, pace, [down2, down1, up1, up2]) {
  const at = [down2, down1, 1, up1, up2];
  const g = Math.max(-60, Math.min(60, grade));
  let f;
  if (g <= -20) f = (down2 * g) / -20;
  else if (g >= 20) f = (up2 * g) / 20;
  else {
    const i = Math.min(3, Math.floor((g + 20) / 10)), t = (g + 20) / 10 - i;
    f = at[i] + (at[i + 1] - at[i]) * t;
  }
  return (d / 1000) * pace * f;
}

/** Everything the UI shows about a route, sampled at an even spacing. */
export function analyse(coords, activity, pace, factors = null) {
  if (coords.length < 2) return null;
  const cum = cumulative(coords);
  const total = cum.at(-1);
  if (total < 1) return null;
  const filled = fillElevation(coords, cum);
  const n = Math.max(2, Math.min(3000, Math.ceil(total / 10)));
  const step = total / n;

  const samples = [];
  let j = 0;
  for (let i = 0; i <= n; i++) {
    const d = i === n ? total : i * step;
    while (j < cum.length - 2 && cum[j + 1] < d) j++;
    const span = cum[j + 1] - cum[j];
    const t = span ? (d - cum[j]) / span : 0;
    const mix = (a, b) => a + (b - a) * t;
    samples.push({
      d,
      lng: mix(coords[j][0], coords[j + 1][0]),
      lat: mix(coords[j][1], coords[j + 1][1]),
      ele: filled ? mix(filled[j], filled[j + 1]) : 0,
    });
  }

  // Average over about 60 m to take out elevation-model noise.
  const half = Math.max(1, Math.round(30 / step));
  const raw = samples.map((s) => s.ele);
  const smooth = raw.map((_, i) => {
    const w = Math.min(half, i, n - i);
    let sum = 0;
    for (let k = i - w; k <= i + w; k++) sum += raw[k];
    return sum / (2 * w + 1);
  });

  const reach = Math.max(1, Math.round(50 / step));
  let time = 0;
  samples.forEach((s, i) => {
    s.ele = smooth[i];
    const a = Math.max(0, i - reach), b = Math.min(n, i + reach);
    s.grade = ((smooth[b] - smooth[a]) / ((b - a) * step)) * 100;
    if (i) {
      time += factors ? personalTime(step, s.grade, pace, factors)
        : segmentTime(step, smooth[i] - smooth[i - 1], activity, pace);
    }
    s.time = time;
  });

  const { up, down } = climb(smooth);
  return {
    distance: total,
    hasElevation: !!filled,
    ascent: up,
    descent: down,
    min: filled ? filled.reduce((a, b) => Math.min(a, b)) : 0,
    max: filled ? filled.reduce((a, b) => Math.max(a, b)) : 0,
    time,
    samples,
  };
}

/**
 * Slows the times of a route down steadily, until the pace is `percent` slower at the end of the
 * day. After a night, given as a sample index, it starts afresh. Returns the new total time.
 */
export function tire(samples, percent, nights = []) {
  const ends = [...new Set([0, ...nights, samples.length - 1])].sort((a, b) => a - b), fresh = samples.map((s) => s.time);
  let total = 0;
  for (let k = 1; k < ends.length; k++) {
    const from = fresh[ends[k - 1]], day = fresh[ends[k]] - from;
    // The sum of a pace that grows evenly with the time on your feet.
    const slowed = (t) => (day ? t + ((percent / 100) * t * t) / (2 * day) : 0);
    for (let i = ends[k - 1] + 1; i <= ends[k]; i++) samples[i].time = total + slowed(fresh[i] - from);
    total += slowed(day);
  }
  return total;
}

/** Per-kilometre table: distance, climb, drop and time of each split. A few metres at the end belong to the last one. */
export function splits(analysis, every = 1000) {
  const out = [];
  let from = 0;
  const { samples } = analysis;
  const step = samples[1].d;
  for (let end = every; from < samples.length - 1; end += every) {
    const last = samples.length - 1, rest = samples[last].d - end;
    const to = rest < 50 ? last : Math.min(last, Math.round(end / step));
    if (to <= from) continue;
    const part = samples.slice(from, to + 1);
    const { up, down } = climb(part.map((s) => s.ele), 2);
    out.push({ end: part.at(-1).d, length: part.at(-1).d - part[0].d, up, down, time: part.at(-1).time - part[0].time });
    from = to;
  }
  return out;
}

export function bounds(coords) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of coords) {
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
  }
  return [[b[0], b[1]], [b[2], b[3]]];
}

/** Totals per surface and SAC grade from ordered runs of { m, surface, sac }. */
/** `turns` stay undefined when nobody knows them, as in imported files. */
export function infoFromRuns(runs, turns) {
  const info = { surface: {}, sac: {}, runs, ...(turns && { turns }) };
  for (const r of runs) {
    info.surface[r.surface] = (info.surface[r.surface] ?? 0) + r.m;
    if (r.sac) info.sac[r.sac] = (info.sac[r.sac] ?? 0) + r.m;
  }
  return info;
}

/** The part of `runs` between two distances. */
export function sliceRuns(runs, from, to) {
  const out = [];
  let at = 0;
  for (const r of runs) {
    const m = Math.min(to, at + r.m) - Math.max(from, at);
    if (m > 0) out.push({ ...r, m });
    at += r.m;
  }
  return out;
}

/** Mark every sample with the surface and SAC grade of the way it lies on. */
export function tagSamples(samples, legs) {
  let i = 0, start = 0;
  for (const leg of legs) {
    const length = cumulative(leg.coords).at(-1);
    const runs = leg.info.runs ?? [];
    const scale = length / (runs.reduce((t, r) => t + r.m, 0) || 1);
    let end = start;
    for (const r of runs) {
      end += r.m * scale;
      for (; i < samples.length && samples[i].d <= end; i++) Object.assign(samples[i], { surface: r.surface, sac: r.sac });
    }
    start += length;
    for (; i < samples.length && samples[i].d <= start; i++) Object.assign(samples[i], { surface: 'unknown', sac: null });
  }
  for (; i < samples.length; i++) Object.assign(samples[i], {
    surface: samples[i - 1]?.surface ?? 'unknown',
    sac: samples[i - 1]?.sac ?? null,
  });
}

/** Sustained climbs: at least 50 m gained, 3% or steeper, tolerating short dips. */
export function climbs(analysis) {
  const s = analysis.samples, out = [];
  let start = 0, sum = 0, best = 0, top = 0;
  const close = () => {
    const gain = s[top].ele - s[start].ele;
    if (top > start && gain >= 50) {
      const length = s[top].d - s[start].d;
      out.push({
        start,
        end: top,
        from: s[start].d,
        length,
        gain,
        grade: (gain / length) * 100,
        time: s[top].time - s[start].time,
      });
    }
  };
  for (let i = 1; i < s.length; i++) {
    sum += s[i].ele - s[i - 1].ele - 0.03 * (s[i].d - s[i - 1].d);
    if (sum > best) { best = sum; top = i; }
    if (best - sum > Math.max(20, best * 0.2)) { close(); i = Math.max(top, start) + 1; start = i; sum = best = 0; top = i; }
    else if (sum <= 0) { start = i; sum = best = 0; top = i; }
  }
  close();
  return out;
}

/** Closest place on a line to a position: { index, t, pos, off }, a share `t` of the way from `index`. */
export function onLine(coords, pos) {
  const kx = Math.cos(rad(pos[1]));
  let best = null, least = Infinity;
  for (let i = 0; i < coords.length - 1; i++) {
    const [a, b] = [coords[i], coords[i + 1]];
    const dx = (b[0] - a[0]) * kx, dy = b[1] - a[1], px = (pos[0] - a[0]) * kx, py = pos[1] - a[1];
    const size = dx * dx + dy * dy, t = size ? Math.max(0, Math.min(1, (px * dx + py * dy) / size)) : 0;
    const gap = (px - t * dx) ** 2 + (py - t * dy) ** 2;
    if (gap < least - 1e-14) { least = gap; best = { index: i, t }; }
  }
  if (!best) return null;
  const [a, b] = [coords[best.index], coords[best.index + 1]], mix = (k) => a[k] + (b[k] - a[k]) * best.t;
  const at = [mix(0), mix(1), Number.isFinite(a[2]) && Number.isFinite(b[2]) ? mix(2) : null];
  return { ...best, pos: at, off: dist(at, pos) };
}

/** Closest sample to a position: { index, off } with `off` in metres. */
export function nearest(samples, pos) {
  // On a flat map, which is exact enough to pick the closest and far quicker.
  const ky = rad(1) * R, kx = ky * Math.cos(rad(pos[1]));
  let index = 0, off = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const dx = (samples[i].lng - pos[0]) * kx, dy = (samples[i].lat - pos[1]) * ky, d = Math.sqrt(dx * dx + dy * dy);
    if (d < off - 1) { off = d; index = i; }
  }
  return { index, off: samples.length ? dist([samples[index].lng, samples[index].lat], pos) : off };
}

/**
 * Where on the route a position is. Where the route passes the same place twice, stay close to
 * the `last` known sample, preferring to move forward.
 */
export function progress(samples, pos, last = null) {
  const off = samples.map((s) => dist([s.lng, s.lat], pos));
  const min = off.reduce((a, b) => Math.min(a, b));
  let index = -1, cost = Infinity;
  off.forEach((d, i) => {
    if (d > min + 25) return;
    // Among one pass's samples the closest wins; between passes, the least travel does.
    const travel = last === null ? samples[i].d : (samples[i].d - samples[last].d) * (i < last ? -3 : 1);
    const c = travel + (d - min) * 4;
    if (c < cost) { cost = c; index = i; }
  });
  return { index, off: min };
}

/** Sunrise and sunset as Dates for the calendar day of `date`; null where the sun does not cross the horizon. */
export function sunTimes(date, lat, lng) {
  const sin = (d) => Math.sin(rad(d)), cos = (d) => Math.cos(rad(d));
  const day = Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 12) / 864e5 + 2440587.5 - 2451545);
  const mean = day - lng / 360;
  const M = 357.5291 + 0.98560028 * mean;
  const L = M + 1.9148 * sin(M) + 0.02 * sin(2 * M) + 0.0003 * sin(3 * M) + 282.9372;
  const noon = 2451545 + mean + 0.0053 * sin(M) - 0.0069 * sin(2 * L);
  const sinDec = sin(L) * sin(23.4397);
  const c = (sin(-0.833) - sin(lat) * sinDec) / (cos(lat) * Math.sqrt(1 - sinDec ** 2));
  if (Math.abs(c) > 1) return null;
  const half = Math.acos(c) / (2 * Math.PI);
  const toDate = (jd) => new Date((jd - 2440587.5) * 864e5);
  return { sunrise: toDate(noon - half), sunset: toDate(noon + half) };
}

/**
 * The parts of a route passed between sunset and sunrise, as { start, end } sample indexes. `when` gives
 * the time a sample is reached, in milliseconds like Date.getTime(), and never goes back. Where the sun
 * does not set or rise, nothing is known to be dark.
 */
export function darkParts(samples, when) {
  const { lat, lng } = samples[0], out = [];
  let midnight = -Infinity, sun = null, open = null; // the sun is only worked out once a day
  samples.forEach((s, i) => {
    const t = when(s);
    if (t >= midnight) {
      const date = new Date(t);
      sun = sunTimes(date, lat, lng);
      midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
    }
    if (!sun || (t >= sun.sunrise && t <= sun.sunset)) open = null;
    else if (open) open.end = i;
    else out.push(open = { start: i, end: i });
  });
  return out.filter((p) => p.end > p.start);
}
