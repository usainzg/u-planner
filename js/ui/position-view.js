// The box with how far you are and what is left, while the phone's position is on.
import { duration, km, metres } from '../format.js';
import { climb, progress } from '../geo.js';
import { analysis, days, stops } from './render.js';
import { planner, profile } from './screen.js';
import { $, esc } from './shared.js';
import { timeAt, timeAtStop, totalTime } from './timing-view.js';

let here = null; // the user's own position while tracking
let lastIndex = null;

/** From the map: where the phone is, or null when tracking stops. */
export function setPosition(p) {
  here = p && { ...p, at: Date.now() };
  if (!p) lastIndex = null;
  renderHere();
}

/** After a change of the route, look for the position along all of it again. */
export function forgetProgress() { lastIndex = null; }

export function renderHere() {
  const box = $('here');
  if (!here || !analysis || !planner.ready) { box.hidden = true; profile.locate(null); return; }
  const { samples } = analysis;
  const p = progress(samples, here.pos, lastIndex);
  const stray = p.off > Math.max(50, here.accuracy * 1.5), far = p.off > 2000;
  if (!stray) lastIndex = p.index;
  const s = samples[p.index];

  const lines = far ? [`<b>You are ${km(p.off)} km from this route</b>`] : [leftText(p, s, stray), doneText(p, s)];
  const age = Date.now() - here.at;
  if (age > 60000) lines.push(`Position from ${duration(age / 1000)} ago`);
  box.hidden = false;
  box.classList.toggle('stray', stray);
  box.innerHTML = lines.map((l) => `<div>${l}</div>`).join('');
  profile.locate(far ? null : s);
}

/** On a longer trip, count to tonight's bed. */
const tonight = (s) => stops.find((x) => x.night && x.at.d > s.d + 20);

function leftText(p, s, stray) {
  if (stray) return `<b>${metres(p.off)} m off the route</b>`;
  const { samples } = analysis, night = tonight(s);
  const goal = night
    ? { d: night.at.d, index: night.index, time: night.arrive }
    : { d: samples.at(-1).d, index: samples.length - 1, time: totalTime() };
  const { up } = climb(samples.slice(p.index, goal.index + 1).map((x) => x.ele));
  const left = `${km(goal.d - s.d)} km ${night ? `to ${esc(night.name)}` : 'left'}`;
  return `<b>${left}</b> · ${metres(up)} m to climb · ${duration(goal.time - timeAt(s))}`;
}

function doneText(p, s) {
  const day = days.findLast((x) => x.from <= p.index), next = stops.find((x) => x.at && x.at.d > s.d + 20);
  const parts = [`${km(s.d)} km done`];
  if (day) parts.unshift(`Day ${day.n} of ${days.length}`);
  if (next && next !== tonight(s)) {
    parts.push(`${esc(next.name)} in ${km(next.at.d - s.d)} km, ${duration(timeAtStop(next) - timeAt(s))}`);
  }
  return parts.join(' · ');
}

setInterval(() => { if (here) renderHere(); }, 30000);
