// Figures for a line, with the paces and settings of this person.
import { analyse, nearest, tire } from '../geo.js';
import { prefs } from './shared.js';

/** The same without getting tired. */
export const fresh = (coords) => {
  const { activity, pace, factors } = prefs;
  return analyse(coords, activity, pace[activity], factors[activity]);
};

/** Everything about a line, with times that allow for getting tired. Its nights are among `list`. */
export function measure(coords, list = []) {
  const a = fresh(coords), percent = prefs.tired[prefs.activity];
  if (a && percent) {
    const nights = list.filter((s) => s.night).map((s) => reach(a, s)).filter((hit) => splitsDay(a, hit));
    a.time = tire(a.samples, percent, nights.map((hit) => hit.index));
  }
  return a;
}

/** Where a stop is reached: { index, off }, or null when it is too far away. */
export function reach(a, stop) {
  const hit = nearest(a.samples, [stop.lng, stop.lat]);
  return hit.off <= 500 ? hit : null;
}

/** A night at the very start or end does not split anything. */
export const splitsDay = (a, hit) => !!hit && a.samples[hit.index].d > 50 && a.samples[hit.index].d < a.distance - 50;
