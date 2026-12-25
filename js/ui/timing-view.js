// Details: start, finish, breaks and daylight. Also the clock helpers that others use.
import { duration, km } from '../format.js';
import { sunTimes } from '../geo.js';
import { analysis, dark, days, render, stops } from './render.js';
import { $, keep, prefs } from './shared.js';

const hours = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit' });
/** The time of day, as 08:30. */
export const clock = (d) => hours.format(d);
export const startDate = () => new Date(`${$('date').value || isoDay(new Date())}T${prefs.start}`);
/** A date as 2026-12-24. */
export function isoDay(d) {
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
export const dayText = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

/** The time of day after so many seconds on the way, to the nearest minute as in duration(), with "+1 d" when that is tomorrow. */
export function arrival(seconds) {
  const start = startDate(), at = new Date(start.getTime() + Math.round(seconds / 60) * 60000);
  const midnight = (d) => new Date(d).setHours(0, 0, 0, 0);
  const later = Math.round((midnight(at) - midnight(start)) / 864e5);
  return clock(at) + (later ? ` +${later} d` : '');
}

/** Seconds from the start until a sample is reached, with earlier breaks and detours. */
export const timeAt = (sample) => stops.reduce((t, s) => t + (s.at && s.at.d < sample.d ? s.pause : 0), sample.time);

/** The same for a stop itself, which may lie off the route. */
export const timeAtStop = (s) => s.arrive;

/** Stops at the very end still add their break to the day. */
export const totalTime = () => stops.reduce((t, s) => t + (s.at ? s.pause : 0), analysis.time);

export function renderTiming() {
  if (!analysis) return;
  const total = totalTime(), start = startDate(), end = new Date(start.getTime() + total * 1000);
  const extra = stops.reduce((t, s) => t + (s.at ? (s.night ? s.walk : s.pause) : 0), 0), breaks = extra >= 30;
  const { lat, lng } = analysis.samples[0], sun = sunTimes(start, lat, lng);

  const gap = (ms) => duration(Math.abs(ms) / 1000), notes = [];
  if (!days.length && sun) { // with several days, each has its own
    if (start < sun.sunrise) notes.push(`You start ${gap(sun.sunrise - start)} before sunrise.`);
    if (start > sun.sunset) notes.push('You start after sunset.');
    else if (end > sun.sunset) notes.push(`You finish ${gap(end - sun.sunset)} after sunset.`);
  }

  if (!days.length && dark.length) {
    const { samples } = analysis;
    notes.push(`In the dark: ${dark.map((p) => `${km(samples[p.start].d)} to ${km(samples[p.end].d)} km`).join(' and ')}.`);
  }

  const rows = [
    ['Start', clock(start)],
    ...(breaks ? [['Moving', duration(analysis.time)], ['Breaks and detours', duration(extra)]] : []),
    [breaks ? 'Finish' : 'Finish, without breaks', arrival(total)],
    ['Daylight', sun ? `${clock(sun.sunrise)}–${clock(sun.sunset)}` : 'No sunrise or sunset'],
  ];
  $('timing').innerHTML = `<ul>${rows.map(([name, value]) => `<li>${name}<b>${value}</b></li>`).join('')}</ul>
    ${notes.length ? `<p class="warn">${notes.join(' ')} Bring a headlamp.</p>` : ''}`;
}

$('date').value = isoDay(new Date());
$('date').addEventListener('change', render);
$('start').addEventListener('change', (e) => { if (e.target.value) { prefs.start = e.target.value; keep(); render(); } });
