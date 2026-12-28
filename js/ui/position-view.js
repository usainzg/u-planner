// The box with how far you are, what is left and how that compares to the plan, while the phone's position is on.
import { duration, km, metres, shorten } from '../format.js';
import { climb, progress } from '../geo.js';
import { versusPlan } from '../stages.js';
import { direction, strayLimit, strayWatch } from '../stray.js';
import { setTracking, warn } from './outing-view.js';
import { analysis, days, stops } from './render.js';
import { map, planner, profile } from './screen.js';
import { $, click, esc, toast } from './shared.js';
import { arrival, begin, clock, setOff, startDate, timeAt, timeAtStop, totalTime } from './timing-view.js';

const END = 30; // metres before the finish where you have made it
let here = null; // the user's own position while tracking
let lastIndex = null;
let nearest = null; // the sample you are at, null when you are off the route
let leaves = strayWatch(); // says when you leave the route
let before = null; // the last place where you were on the route
let unlocked = false; // the route may be changed while you are out

/** From the map: where the phone is, or null when tracking stops. */
export function setPosition(p) {
  here = p && { ...p, at: Date.now() };
  if (!p) { forgetProgress(); unlocked = false; }
  setTracking(!!p);
  const off = renderHere();
  if (off !== null && leaves({ off, limit: strayLimit(p.accuracy), t: here.at }) && !meant(before)) warn();
  before = nearest ?? before;
}

/** Leaving the route is no surprise at the finish, or for a stop that lies off it. */
const meant = (s) => !!s && (analysis.samples.at(-1).d - s.d < 100 || stops.some((x) => x.detour && Math.abs(x.at.d - s.d) < 150));

/** Whether a tap may not change the route, because you are out on it. Says so when it may not. */
export function locked() {
  if (!isLocked()) return false;
  toast('The route is locked while you are out, so that a stray tap does not change it.', 'Unlock', () => { unlocked = true; renderHere(); });
  return true;
}
const isLocked = () => !!here && !unlocked && setOff();

/** After a change of the route, look for the position along all of it again. A route that moved away is not one you left. */
export function forgetProgress() { lastIndex = before = null; leaves = strayWatch(); }

/** Returns how many metres you are off the route, or null when that is not known. */
export function renderHere() {
  const box = $('here');
  map.lock(isLocked());
  if (!here || !analysis || !planner.ready) { box.hidden = true; profile.locate(null); map.showBack(null); return null; }
  const { samples } = analysis;
  const p = progress(samples, here.pos, lastIndex);
  const stray = p.off > strayLimit(here.accuracy), far = p.off > 2000;
  if (!stray) lastIndex = p.index;
  const s = samples[p.index], left = samples.at(-1).d - s.d;
  nearest = stray ? null : s;
  const out = setOff() && !stray && left > END ? against(p, s) : null;

  const done = doneText(p, s), next = nextText(s, out);
  let lines = [leftText(p, s, stray, out), [done, next].filter(Boolean).join(' · ')];
  const way = `to the ${direction(here.pos, [s.lng, s.lat])}`;
  if (far) lines = [`<b>You are ${km(p.off)} km from this route</b>`, `It is ${way}`];
  else if (stray) lines = [lines[0], `The route is ${way}`, done];
  else if (out) lines = [lines[0], next, `${lateText(out)} · ${done}`, cutText(s, out)].filter(Boolean);
  const age = Date.now() - here.at;
  if (age > 60000) lines.push(`Position from ${duration(age / 1000)} ago`);
  box.hidden = false;
  box.classList.toggle('stray', stray);
  const html = lines.map((l) => `<div>${l}</div>`).join('');
  if ($('here-text').innerHTML !== html) $('here-text').innerHTML = html;
  $('set-off').hidden = stray || setOff() || left <= END;
  profile.locate(far ? null : s);
  map.showBack(stray && !far ? [here.pos, [s.lng, s.lat]] : null);
  return p.off;
}

/** The time of day, seen from today: on the second day of a trip that is not "+1 d". */
const timeOfDay = (seconds) => arrival(seconds, here.at);

/** On a longer trip, count to tonight's bed. */
const tonight = (s) => stops.find((x) => x.night && x.at.d > s.d + 20);

/** How it goes since you set off, at the time of the last position. */
function against(p, s) {
  const since = days.findLast((x) => x.from <= p.index)?.start ?? 0;
  return versusPlan({ elapsed: (here.at - startDate()) / 1000, d: s.d, planned: timeAt(s), since }, stops);
}

const lateText = ({ late }) => (Math.abs(late) < 60 ? 'On plan' : `${duration(Math.abs(late))} ${late > 0 ? 'behind' : 'ahead of'} plan`);

/** The next cut-off up to tonight, and whether you will make it. */
function cutText(s, { eta }) {
  const bed = tonight(s), next = stops.find((x) => x.limit && x.at && x.at.d > s.d + 20 && (!bed || x.at.d <= bed.at.d));
  const { limit } = planner.state;
  const cut = next ? { name: ` at ${esc(shorten(next.name))}`, limit: next.limit, d: next.at.d, time: next.arrive }
    : limit && !bed ? { name: ' at the finish', limit, d: analysis.samples.at(-1).d, time: totalTime() } : null;
  if (!cut) return '';
  const spare = cut.limit - eta(cut), gap = duration(Math.abs(spare));
  const text = Math.abs(spare) < 60 ? 'no time to spare' : `${gap} ${spare < 0 ? 'too late' : 'to spare'}`;
  return `<span${spare < 60 ? ' class="bad"' : ''}>Cut-off${cut.name} ${timeOfDay(cut.limit)}: ${text}</span>`;
}

function leftText(p, s, stray, out) {
  if (stray) return `<b>${metres(p.off)} m off the route</b>`;
  const { samples } = analysis, night = tonight(s);
  const goal = night
    ? { d: night.at.d, index: night.index, time: night.arrive }
    : { d: samples.at(-1).d, index: samples.length - 1, time: totalTime() };
  const { up } = climb(samples.slice(p.index, goal.index + 1).map((x) => x.ele));
  const left = `${km(goal.d - s.d)} km ${night ? `to ${esc(shorten(night.name))}` : 'left'}`;
  const time = out ? `there at ${timeOfDay(out.eta(goal))}` : duration(goal.time - timeAt(s));
  return `<b>${left}</b> · ${metres(up)} m to climb · ${time}`;
}

function doneText(p, s) {
  const day = days.findLast((x) => x.from <= p.index);
  return `${day ? `Day ${day.n} of ${days.length} · ` : ''}${km(s.d)} km done`;
}

function nextText(s, out) {
  const next = stops.find((x) => x.at && x.at.d > s.d + 20);
  if (!next || next === tonight(s)) return '';
  const time = timeAtStop(next);
  const when = out ? `at ${timeOfDay(out.eta({ d: next.at.d, time }))}` : duration(time - timeAt(s));
  return `${esc(shorten(next.name))} in ${km(next.at.d - s.d)} km, ${when}`;
}

click('set-off', () => {
  if (!nearest) return;
  // Further on, take it that you are on plan here: when you really set off is not known.
  const onTheWay = nearest.d > 300, at = Date.now() - (onTheWay ? timeAt(nearest) * 1000 : 0);
  begin(at);
  toast(`${onTheWay ? 'Counting as if you were on plan here: set off at' : 'You set off at'} ${clock(startDate())}. Correct it under Details.`, 'Undo', () => begin(null));
});

setInterval(() => { if (here) renderHere(); }, 30000);
