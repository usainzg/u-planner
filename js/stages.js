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
    ...between.map((s) => ({ id: s.id, n: s.n, name: s.name, type: s.type, to: s.index, arrive: s.arrive, leave: s.arrive + s.pause, limit: s.limit })),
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

/** Kinds of stop where you can fill up, see STOP_TYPES in gpx.js. */
const REFILL = {
  drink: ['Aid_station', 'Water_point', 'Food', 'Lodging'],
  carbs: ['Aid_station', 'Food', 'Lodging'],
};
const STEP = { drink: 100, carbs: 5 }; // ml and g to round up to

/**
 * What to take along: for each stage, a list of { what: 'drink' | 'carbs', amount, to } to have when it
 * begins, up to the next place to fill up. `perHour` has ml of drink and g of carbs for an hour on the
 * move, and 0 for what is not wanted.
 */
export function supplies(stages, perHour) {
  const out = stages.map(() => []);
  for (const what of ['drink', 'carbs']) {
    if (!perHour[what]) continue;
    let from = 0, moving = 0;
    stages.forEach((s, i) => {
      moving += s.moving;
      if (i < stages.length - 1 && !REFILL[what].includes(s.type)) return;
      const need = (moving / 3600) * perHour[what];
      out[from].push({ what, amount: Math.ceil(need / STEP[what] - 1e-6) * STEP[what], to: s.name });
      from = i + 1;
      moving = 0;
    });
  }
  return out;
}

const HERE = 30; // metres around a stop that count as being there
const SOON = 1200; // seconds before being late says something about the rest

/**
 * How an outing goes against its plan. `elapsed` is the time since the start, `d` how far along the route
 * you are and `planned` when you would be there; `since` is when today began, all in seconds and metres.
 * Gives `late` in seconds (below zero when early) and `eta(target)` for a target further on, with
 * { d, time } as planned. Whoever is late is expected to stay as slow; whoever is early to go on as planned.
 */
export function versusPlan({ elapsed, d, planned, since = 0 }, stops) {
  // During a planned break you are on time from the start to the end of it.
  const rest = stops.find((s) => s.at && s.pause && Math.abs(s.at.d - d) <= HERE);
  const from = rest ? rest.arrive : planned, to = rest ? rest.arrive + rest.pause - (rest.walk ?? 0) / 2 : planned;
  const late = elapsed > to ? elapsed - to : Math.min(0, elapsed - from);
  const slower = late > 0 && to - since >= SOON ? Math.min(2, 1 + late / (to - since)) : 1;
  const leave = rest?.night ? Math.max(elapsed, to) : elapsed;
  return {
    late,
    eta({ d: goal, time }) {
      const breaks = stops.reduce((t, s) => t + (s.at && s !== rest && s.at.d > d && s.at.d < goal ? s.pause : 0), 0);
      return leave + Math.max(0, time - to - breaks) * slower + breaks;
    },
  };
}
