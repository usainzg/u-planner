// A race plan: a target time, and the stages between stops with their cut-offs.
import { climb } from './geo.js';

const minute = (s) => Math.round(s / 60) * 60;
const END = 50; // metres from the start or finish within which a stop does not make a stage

/**
 * Speeds a route up or slows it down, evenly, so that it takes `target` seconds with its breaks.
 * `usual` keeps the time at your own pace. Returns false, and changes nothing, when that cannot be:
 * the breaks alone take longer, or there is a night in between.
 */
export function aimFor(analysis, stops, target) {
  const moving = target - stops.reduce((t, s) => t + (s.at ? s.pause : 0), 0);
  if (moving <= 0 || stops.some((s) => s.night)) return false;
  const factor = moving / analysis.time;
  analysis.usual = analysis.time;
  analysis.time = moving;
  for (const s of analysis.samples) s.time *= factor;
  return true;
}

/**
 * One entry per stage: up to each stop, and to the finish. `stops` come from schedule(), `total` is
 * the time of the finish and `limit` its cut-off. Times are seconds after the start. `spare` is what
 * is left before the cut-off, below zero when it is missed; it goes by whole minutes, like the times on screen.
 */
export function stagesOf({ samples, distance }, stops, total, limit) {
  const between = stops.filter((s) => s.at && s.at.d > END && s.at.d < distance - END);
  const ends = [
    ...between.map((s) => ({ id: s.id, n: s.n, name: s.name, to: s.index, arrive: s.arrive, leave: s.arrive + s.pause, limit: s.limit })),
    { id: null, name: 'Finish', to: samples.length - 1, arrive: total, leave: total, limit },
  ];
  return ends.map((end, i) => {
    const from = ends[i - 1]?.to ?? 0, { up, down } = climb(samples.slice(from, end.to + 1).map((s) => s.ele));
    return {
      ...end, from, up, down,
      d: samples[end.to].d,
      distance: samples[end.to].d - samples[from].d,
      moving: samples[end.to].time - samples[from].time,
      spare: end.limit ? end.limit - minute(end.arrive) : null,
    };
  });
}
