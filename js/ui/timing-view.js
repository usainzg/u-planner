// Details: start, finish, breaks and daylight. Also the clock helpers that others use.
import { duration, km } from '../format.js';
import { sunTimes } from '../geo.js';
import { analysis, dark, days, render, stops } from './render.js';
import { planner } from './screen.js';
import { $, keep, prefs, toast } from './shared.js';

const hours = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit' });
/** The time of day, as 08:30. */
export const clock = (d) => hours.format(d);
/** When the route starts: when you really set off, or else as planned. */
export const startDate = () => (setOff() ? new Date(begun.at) : typedStart(prefs.start));
const typedStart = (time) => new Date(`${$('date').value || isoDay(new Date())}T${time}`);
/** A time as 08:05, the way fields and settings hold it. */
export const timeOf = (d) => [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
/** A date as 2026-12-24. */
export function isoDay(d) {
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
export const dayText = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

/** The time of day after so many seconds on the way, to the nearest minute as in duration(), with "+1 d" when that is the day after `today`. */
export function arrival(seconds, today = startDate()) {
  const start = startDate(), at = new Date(start.getTime() + Math.round(seconds / 60) * 60000);
  const midnight = (d) => new Date(d).setHours(0, 0, 0, 0);
  const later = Math.round((midnight(at) - midnight(today)) / 864e5);
  return clock(at) + (later ? ` +${later} d` : '');
}

/** Seconds from the start until a sample is reached, with earlier breaks and detours. */
export const timeAt = (sample) => stops.reduce((t, s) => t + (s.at && s.at.d < sample.d ? s.pause : 0), sample.time);

/** The same for a stop itself, which may lie off the route. */
export const timeAtStop = (s) => s.arrive;

/** Stops at the very end still add their break to the day. */
export const totalTime = () => stops.reduce((t, s) => t + (s.at ? s.pause : 0), analysis.time);

// When you set off, for the route it was: { route, at, until } with times in milliseconds. It ends by itself.
const OUTING = 'u-planner-outing', LONGER = 12 * 36e5;
let begun = null;
try { begun = JSON.parse(localStorage.getItem(OUTING)); } catch { /* as if you had not */ }
/** Whether you are out on the route on screen. */
export const setOff = () => !!begun && begun.route === planner.state.id && Date.now() < begun.until;

/** Counts from this moment on, or with null from the planned start again. */
export function begin(at) {
  const minute = at && Math.floor(at / 60000) * 60000;
  begun = at ? { route: planner.state.id, at: minute, until: minute + totalTime() * 1000 + LONGER } : null;
  try { localStorage.setItem(OUTING, JSON.stringify(begun)); } catch { /* then only until the page is closed */ }
  if (at) $('date').value = isoDay(new Date(minute));
  render();
}

/** After a change of the date or the time. While you are out it corrects when you set off. */
function changeStart() {
  const time = $('start').value || prefs.start, at = typedStart(time).getTime();
  if (setOff() && at <= Date.now()) { begin(at); return; }
  if (setOff()) toast('That is later than now, so this is a plan again.');
  prefs.start = time;
  keep();
  begin(null);
}

export function renderTiming() {
  if (!analysis) return;
  const total = totalTime(), start = startDate(), end = new Date(start.getTime() + total * 1000);
  const extra = stops.reduce((t, s) => t + (s.at ? (s.night ? s.walk : s.pause) : 0), 0), breaks = extra >= 30;
  $('date').value = isoDay(start);
  $('start').value = timeOf(start);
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
    [setOff() ? 'You set off' : 'Start', clock(start)],
    ...(breaks ? [['Moving', duration(analysis.time)], ['Breaks and detours', duration(extra)]] : []),
    [breaks ? 'Finish' : 'Finish, without breaks', arrival(total)],
    ['Daylight', sun ? `${clock(sun.sunrise)}–${clock(sun.sunset)}` : 'No sunrise or sunset'],
  ];
  $('timing').innerHTML = `<ul>${rows.map(([name, value]) => `<li>${name}<b>${value}</b></li>`).join('')}</ul>
    ${notes.length ? `<p class="warn">${notes.join(' ')} Bring a headlamp.</p>` : ''}
    ${setOff() ? '<button>Back to the planned start</button>' : ''}`;
}

$('date').value = isoDay(new Date());
$('date').addEventListener('change', changeStart);
$('start').addEventListener('change', (e) => { if (e.target.value) changeStart(); });
$('timing').addEventListener('click', (e) => { if (e.target.closest('button')) begin(null); });
