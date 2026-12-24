// A section picked on the profile, with its figures. It only looks: Edit section is what changes the route.
import { duration, km, metres, paceText } from '../format.js';
import { figuresOf } from '../geo.js';
import { analysis } from './render.js';
import { map, planner, profile } from './screen.js';
import { pickRange } from './section-view.js';
import { $, click, prefs, PRESS } from './shared.js';
import { setMode } from './tools-view.js';

const SHORTEST = 20; // metres
let stretch = null; // { points, from, to }: indexes of samples, `to` is null after the first of two taps
let picking = false; // the button is on: a finger then picks, where it otherwise reads the profile

const sorted = (a, b) => [Math.min(a, b), Math.max(a, b)];
const longEnough = (a, b) => Math.abs(analysis.samples[a].d - analysis.samples[b].d) >= SHORTEST;

/** Shows the section between two samples. While it is still being dragged, `done` is false. */
export function showStretch(a, b, done = true) {
  if (!planner.ready || !analysis) return;
  const [from, to] = sorted(a, b);
  if (prefs.mode === 'part') { // the profile then picks what to edit
    if (!done) profile.highlight({ start: from, end: to }); else pickRange(from, to);
    return;
  }
  if (longEnough(a, b)) stretch = { points: planner.state.points, from, to };
  if (done) picking = false;
  renderStretch();
}

/** A tap on the profile while picking: first where the section starts, then where it ends. */
export function tapStretch(index) {
  if (!picking || !analysis) return;
  if (stretch?.to === null) { if (longEnough(stretch.from, index)) showStretch(stretch.from, index); return; }
  stretch = { points: planner.state.points, from: index, to: null };
  renderStretch();
}

export function closeStretch() {
  stretch = null;
  picking = false;
  renderStretch();
}

/** Called from renderSection(), as both mark the same places on the map and the profile. */
export function renderStretch() {
  const editing = prefs.mode === 'part';
  if (editing || !planner.ready || !analysis?.hasElevation) picking = false;
  // On a changed route the same distances are other places.
  if (editing || !planner.ready || stretch?.points !== planner.state.points) stretch = null;
  profile.pick(picking);
  $('pick').hidden = editing;
  $('pick').disabled = !planner.ready || !analysis?.hasElevation;
  $('pick').setAttribute('aria-pressed', picking);
  $('stretch').hidden = !stretch && !picking;
  if (editing) return;
  const whole = stretch && stretch.to !== null;
  map.mark(whole ? analysis.samples.slice(stretch.from, stretch.to + 1).map((s) => [s.lng, s.lat]) : null);
  profile.highlight(stretch && { start: stretch.from, end: stretch.to ?? stretch.from });
  if (!$('stretch').hidden) $('stretch').innerHTML = whole ? figures() : hint();
}

const close = '<button class="close" data-do="close" aria-label="Close" title="Close">×</button>';

function hint() {
  const text = stretch
    ? `<b>From ${km(analysis.samples[stretch.from].d)} km.</b> Now ${PRESS.toLowerCase()} where the section ends.`
    : `Drag across the profile, or ${PRESS.toLowerCase()} where the section starts.`;
  return `<span>${text}</span>${close}`;
}

function figures() {
  const { samples, hasElevation } = analysis, f = figuresOf(samples, stretch.from, stretch.to);
  const list = [
    `${km(f.distance)} km`,
    ...(hasElevation ? [`${metres(f.up)} m up`, `${metres(f.down)} m down`] : []),
    duration(f.time),
    `${paceText(f.pace)} per km`,
    ...(hasElevation ? [`${f.grade > 0 ? '+' : ''}${f.grade}% average`, `between ${metres(f.low)} and ${metres(f.high)} m`] : []),
  ].map((text) => `<span>${text}</span>`).join('');
  return `<b>${km(samples[stretch.from].d)} to ${km(samples[stretch.to].d)} km</b>${list}
    <button data-do="edit">Edit</button>${close}`;
}

click('pick', () => {
  if (picking) { closeStretch(); return; }
  stretch = null;
  picking = true;
  renderStretch();
});

$('stretch').addEventListener('click', (e) => {
  const act = e.target.closest('button')?.dataset.do;
  if (act === 'close') closeStretch();
  if (act === 'edit') {
    const { from, to } = stretch;
    setMode('part');
    pickRange(from, to);
  }
});

document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (stretch || picking)) closeStretch(); });
