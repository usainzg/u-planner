// Details: a held version next to the current one.
import { duration, km, metres } from '../format.js';
import { bounds } from '../geo.js';
import { geometry } from '../planner.js';
import { measure } from './measure.js';
import { analysis, render } from './render.js';
import { map, planner } from './screen.js';
import { $, click, esc, toast } from './shared.js';

export let held = null; // a stored route: state plus legs
let heldGeometry = null;
const snapshot = () => ({ ...planner.state, legs: planner.savedLegs() });

export function hold(route) {
  held = route;
  heldGeometry = route && geometry(route);
  if (heldGeometry && !heldGeometry.complete) held = heldGeometry = null;
  map.hold(heldGeometry?.coords.map((c) => c.slice(0, 2)) ?? null);
  render();
}

export function renderCompare() {
  $('hold').disabled = !planner.ready;
  $('hold').textContent = held ? 'Hold current' : 'Hold this version';
  $('swap').hidden = $('release').hidden = $('compare').hidden = !held;
  $('swap').disabled = !planner.ready;
  $('compare-note').hidden = !!held;
  if (!held) return;
  const a = facts(measure(heldGeometry.coords, held.stops), heldGeometry.legs);
  const b = planner.ready ? facts(analysis, planner.legs()) : null;
  const rows = ROWS.map((row) => `<tr><td>${row.name}</td><td>${cell(row, a)}</td><td>${cell(row, b)}</td><td>${change(row, a, b)}</td></tr>`);
  const earlier = held.id === planner.state.id ? ', earlier version' : '';
  $('compare').innerHTML = `<p class="note">Held: ${esc(held.name || 'unnamed route')}${earlier}</p>
    <table><thead><tr><th></th><th><i class="key held"></i>Held</th><th><i class="key"></i>Current</th><th>Change</th></tr></thead>
    <tbody>${rows.join('')}</tbody></table>`;
}

/** `unit` is what a figure is rounded to on screen; `height` ones need elevation. */
const ROWS = [
  { name: 'Distance', key: 'distance', unit: 100, show: (v) => `${km(v)} km` },
  { name: 'Ascent', key: 'up', unit: 1, height: true, show: (v) => `${metres(v)} m` },
  { name: 'Descent', key: 'down', unit: 1, height: true, show: (v) => `${metres(v)} m` },
  { name: 'Est. time', key: 'time', unit: 60, show: duration },
  { name: 'On trail', key: 'trail', unit: 1, show: (v) => `${Math.round(v)}%` },
];

function facts(a, legs) {
  if (!a) return null;
  const trail = legs.reduce((t, l) => t + (l.info.surface.trail ?? 0), 0);
  return {
    distance: a.distance,
    up: a.ascent,
    down: a.descent,
    time: a.usual ?? a.time, // both at your own pace, as only one may have a target time
    trail: (trail / a.distance) * 100,
    ele: a.hasElevation,
  };
}

const known = (row, f) => !!f && (!row.height || f.ele);
const cell = (row, f) => (known(row, f) ? row.show(f[row.key]) : '–');

function change(row, a, b) {
  if (!known(row, a) || !known(row, b)) return '–';
  // Difference of the rounded figures, so the row adds up as shown.
  const { key, unit, show } = row, d = (Math.round(b[key] / unit) - Math.round(a[key] / unit)) * unit, text = show(Math.abs(d));
  return text === show(0) ? 'Same' : `${d > 0 ? '+' : '−'}${text}`;
}

export const fitBoth = () => map.fit(bounds([...planner.coords(), ...heldGeometry.coords]));
click('hold', () => { hold(snapshot()); toast('Version held. Change the route to compare.'); });
click('release', () => hold(null));

click('swap', () => {
  const route = held;
  hold(snapshot());
  planner.open(route);
});
