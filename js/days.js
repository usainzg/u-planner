// Routes over several days: when each day starts and ends, what it holds, and where to sleep.
import { climb, cumulative } from './geo.js';

/**
 * Adds to each stop when it is reached (`arrive`, seconds after the start) and how long it holds
 * you up (`pause`). A night lasts until the same clock time as the first start, on the next morning.
 */
export function schedule(stops, start) {
  let extra = 0, day = 0;
  return stops.map((s) => {
    if (!s.at) return { ...s, night: false, pause: 0 };
    const arrive = s.at.time + extra + s.walk / 2;
    let pause = s.walk + (s.minutes ?? 0) * 60, wake;
    if (s.night) {
      const morning = () => { day++; const d = new Date(start); d.setDate(d.getDate() + day); return (d - start) / 1000; };
      do wake = morning(); while (wake <= arrive);
      pause = wake - arrive + s.walk;
    }
    extra += pause;
    return { ...s, arrive, pause, wake };
  });
}

/** One entry per day. `stops` come from schedule(), `total` is the time of the finish. */
export function daysOf({ samples, hasElevation }, stops, total) {
  const nights = stops.filter((s) => s.night);
  if (!nights.length) return [];
  const last = samples.length - 1;
  return [...nights, null].map((night, i) => {
    const before = nights[i - 1], from = before?.index ?? 0, to = night?.index ?? last;
    const part = samples.slice(from, to + 1), { up, down } = climb(part.map((s) => s.ele));
    return {
      n: i + 1, from, to, start: before?.wake ?? 0, finish: night?.arrive ?? total,
      names: [before?.name ?? 'Start', night?.name ?? 'Finish'],
      distance: samples[to].d - samples[from].d, up, down, hasElevation, moving: samples[to].time - samples[from].time,
    };
  });
}

/**
 * Where to spend the nights of a trip of `count` days: for each even share of the walking time, the
 * closest place, or the spot itself when nothing is near. `places` have `index`, a sample number.
 */
export function chooseNights(samples, places, count) {
  const share = samples.at(-1).time / count;
  let after = 0;
  return Array.from({ length: count - 1 }, (_, k) => {
    const target = share * (k + 1);
    const gap = (p) => Math.abs(samples[p.index].time - target);
    const place = places.filter((p) => samples[p.index].time > after + share * 0.3 && gap(p) < share * 0.35)
      .reduce((a, b) => (a && gap(a) <= gap(b) ? a : b), null);
    const index = place?.index ?? samples.findIndex((s) => s.time >= target);
    after = samples[index].time;
    return { place, index };
  });
}

/** The line between two distances, with its turns renumbered. */
export function cutLine(coords, turns, from, to) {
  const cum = cumulative(coords);
  const at = (d) => {
    const i = Math.min(coords.length - 2, Math.max(0, cum.findIndex((c) => c >= d) - 1)), span = cum[i + 1] - cum[i];
    const t = span ? (d - cum[i]) / span : 0, [a, b] = [coords[i], coords[i + 1]];
    return [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      Number.isFinite(a[2]) && Number.isFinite(b[2]) ? a[2] + (b[2] - a[2]) * t : null,
    ];
  };
  const inside = coords.flatMap((_, i) => (cum[i] > from + 0.5 && cum[i] < to - 0.5 ? [i] : []));
  const place = new Map(inside.map((i, k) => [i, k + 1]));
  return {
    coords: [from <= 0 ? coords[0] : at(from), ...inside.map((i) => coords[i]), to >= cum.at(-1) ? coords.at(-1) : at(to)],
    turns: turns.flatMap(([i, type]) => (place.has(i) ? [[place.get(i), type]] : [])),
  };
}
