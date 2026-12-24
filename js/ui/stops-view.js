// Stops: the box on the map to name one, and the list under Details.
import { schedule } from '../days.js';
import { km, metres } from '../format.js';
import { nearest } from '../geo.js';
import { givenName, isGiven, STOP_TYPES, stopType } from '../gpx.js';
import { reach, splitsDay } from './measure.js';
import { analysis, stops } from './render.js';
import { map, planner } from './screen.js';
import { $, esc, prefs, PRESS } from './shared.js';
import { arrival, startDate, timeAtStop } from './timing-view.js';

const SNAP_STOP = 60; // metres within which a stop counts as on the line
const SUMMIT = 100; // metres within which a tap means the peak

/** `stop` needs { lng, lat }, and can have a name, a type and the id of a real place. */
export function addStop(stop) {
  const hit = analysis && nearest(analysis.samples, [stop.lng, stop.lat]);
  // A tap close to the line means a stop on it. Real places keep their own position.
  if (hit && hit.off <= SNAP_STOP && !stop.place) {
    const { lng, lat } = analysis.samples[hit.index];
    stop = { ...stop, lng, lat };
  }
  planner.addStop({ ...stop, name: stop.name?.slice(0, 60) || givenName(stop.type, planner.state.stops) });
}

/** A tap on the map with Add stop: the box to name it opens at once. On a peak it has that name already. */
export function tapStop(p) {
  const peak = map.peakNear(p, SUMMIT);
  addStop({ lng: p[0], lat: p[1], ...(peak && { name: peak.name, type: peak.pass ? 'Waypoint' : 'Peak' }) });
  openStop(planner.state.stops.at(-1).id);
}

const find = (id) => planner.state.stops.find((s) => s.id === id);

/** An empty name gets one that says what it is. */
function rename(id, text) {
  const stop = find(id);
  if (!stop) return;
  const name = text.trim() || (isGiven(stop.name) ? stop.name : givenName(stop.type, others(id)));
  if (name !== stop.name) planner.changeStop(id, { name });
}
/** A name the app made up changes with the kind, one that you typed does not. */
function changeKind(id, type) {
  const { name } = find(id);
  planner.changeStop(id, { type, ...(isGiven(name) && { name: givenName(type, others(id)) }) });
}
const others = (id) => planner.state.stops.filter((s) => s.id !== id);
const kinds = (type) => Object.entries(STOP_TYPES)
  .map(([key, name]) => `<option value="${key}"${key === stopType(type) ? ' selected' : ''}>${name}</option>`).join('');

let open = null; // { id, el }: the stop whose box is on the map

/** The box on the map with the name and kind of a stop. */
export function openStop(id) {
  const { lng, lat } = find(id), el = document.createElement('form');
  el.className = 'stop-box';
  el.innerHTML = `<input type="text" maxlength="60" aria-label="Name of the stop" autocomplete="off" enterkeyhint="done">
    <select aria-label="Kind of stop">${kinds(find(id).type)}</select>
    <p class="note"></p>
    <div class="row"><button class="primary">Done</button><button type="button" class="remove">Remove</button></div>`;
  const input = el.querySelector('input'), save = () => rename(id, input.value);
  input.addEventListener('change', save);
  el.querySelector('select').addEventListener('change', (e) => {
    const kind = e.target.value; // saving the name fills in the box again
    save();
    changeKind(id, kind);
  });
  el.addEventListener('submit', (e) => { e.preventDefault(); map.closePopup(); });
  el.querySelector('.remove').addEventListener('click', () => planner.removeStop(id));
  // Escape leaves the name as it was.
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { fillStop(); map.closePopup(); } });
  map.openPopup([lng, lat], el, { offset: 14, stays: true, onClose: () => {
    if (open?.el === el) open = null;
    save();
  } });
  open = { id, el };
  fillStop();
  if (PRESS === 'Click') input.focus(); // on a phone the keyboard would cover the map
}

function fillStop(typing = false) {
  const stop = find(open.id), input = open.el.querySelector('input');
  // A made-up name is only a hint, so that you can type at once.
  if (!typing) input.value = isGiven(stop.name) ? '' : stop.name;
  input.placeholder = `Name, now “${stop.name}”`;
  open.el.querySelector('select').value = stopType(stop.type);
  open.el.querySelector('.note').textContent = stopText(stops.find((s) => s.id === stop.id) ?? stop);
}

/** After a change of the route: the box follows its stop, and goes when the stop is gone. */
export function checkStop() {
  if (!open) return;
  if (!find(open.id)) { map.closePopup(); return; }
  fillStop(open.el.querySelector('input') === document.activeElement);
}

/** Stops in route order, each with the sample it is reached at (if near the route). */
export function locateStops(list) {
  const located = list.map((s) => {
    const hit = analysis && reach(analysis, s);
    const at = hit ? analysis.samples[hit.index] : null;
    const detour = at && hit.off > SNAP_STOP ? 2 * hit.off : 0; // there and back, in a straight line
    const walk = (detour / 1000) * prefs.pace[prefs.activity];
    const night = !!s.night && splitsDay(analysis, hit);
    return { ...s, at, index: hit?.index, detour, walk, night };
  }).sort((a, b) => (a.at?.d ?? Infinity) - (b.at?.d ?? Infinity)).map((s, i) => ({ ...s, n: i + 1 }));
  return schedule(located, startDate());
}

export function stopText(s) {
  if (!s.at) return 'Too far from the route';
  const detour = s.detour ? ` · detour of ${metres(s.detour)} m or more` : '';
  return `${km(s.at.d)} km · ${arrival(timeAtStop(s))}${detour}`;
}

export function renderStops() {
  $('stops').innerHTML = stops.map(stopRow).join('')
    || '<li class="note">Choose “Add stop” below the map, then tap the route.</li>';
}

function stopRow(s) {
  const sleeps = planner.state.stops.find((x) => x.id === s.id).night;
  return `<li><b class="num${s.night ? ' night' : ''}">${s.n}</b>
      <input type="text" value="${esc(s.name)}" data-id="${s.id}" maxlength="60" aria-label="Name of stop ${s.n}">
      <label><input type="number" value="${s.minutes ?? 0}" data-break="${s.id}"${s.night ? ' disabled' : ''}
        min="0" max="600" step="5" aria-label="Break at ${esc(s.name)}, minutes"> min</label>
      <select data-type="${s.id}" aria-label="Kind of stop ${s.n}">${kinds(s.type)}</select>
      <label class="night"><input type="checkbox" data-night="${s.id}"${sleeps ? ' checked' : ''}> Sleep here</label><span>${stopText(s)}</span>
      <button class="delete" data-id="${s.id}" aria-label="Remove ${esc(s.name)}" title="Remove">×</button></li>`;
}

$('stops').addEventListener('change', (e) => {
  const { id, break: stop, type, night } = e.target.dataset;
  if (night) planner.changeStop(night, { night: e.target.checked });
  else if (type) changeKind(type, e.target.value);
  else if (id) { rename(id, e.target.value); renderStops(); }
  else planner.changeStop(stop, { minutes: Math.min(600, Math.max(0, Math.round(Number(e.target.value)) || 0)) });
});

$('stops').addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (button) planner.removeStop(button.dataset.id);
});
