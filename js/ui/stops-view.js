// Details: the list of stops.
import { schedule } from '../days.js';
import { km, metres } from '../format.js';
import { nearest } from '../geo.js';
import { STOP_TYPES, stopType } from '../gpx.js';
import { reach, splitsDay } from './measure.js';
import { analysis, stops } from './render.js';
import { planner } from './screen.js';
import { $, esc, prefs } from './shared.js';
import { arrival, startDate, timeAtStop } from './timing-view.js';

const SNAP_STOP = 60; // metres within which a stop counts as on the line

/** `stop` needs { lng, lat }, and can have a name, a type and the id of a real place. */
export function addStop(stop) {
  const hit = analysis && nearest(analysis.samples, [stop.lng, stop.lat]);
  // A tap close to the line means a stop on it. Real places keep their own position.
  if (hit && hit.off <= SNAP_STOP && !stop.place) {
    const { lng, lat } = analysis.samples[hit.index];
    stop = { ...stop, lng, lat };
  }
  planner.addStop({ ...stop, name: stop.name || `Stop ${planner.state.stops.length + 1}` });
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
  const types = Object.entries(STOP_TYPES)
    .map(([key, name]) => `<option value="${key}"${key === stopType(s.type) ? ' selected' : ''}>${name}</option>`).join('');
  return `<li><b class="num${s.night ? ' night' : ''}">${s.n}</b>
      <input type="text" value="${esc(s.name)}" data-id="${s.id}" maxlength="60" aria-label="Name of stop ${s.n}">
      <label><input type="number" value="${s.minutes ?? 0}" data-break="${s.id}"${s.night ? ' disabled' : ''}
        min="0" max="600" step="5" aria-label="Break at ${esc(s.name)}, minutes"> min</label>
      <select data-type="${s.id}" aria-label="Kind of stop ${s.n}">${types}</select>
      <label class="night"><input type="checkbox" data-night="${s.id}"${sleeps ? ' checked' : ''}> Sleep here</label><span>${stopText(s)}</span>
      <button class="delete" data-id="${s.id}" aria-label="Remove ${esc(s.name)}" title="Remove">×</button></li>`;
}

$('stops').addEventListener('change', (e) => {
  const { id, break: stop, type, night } = e.target.dataset;
  if (night) planner.changeStop(night, { night: e.target.checked });
  else if (type) planner.changeStop(type, { type: e.target.value });
  else if (id) planner.changeStop(id, { name: e.target.value.trim() || 'Stop' });
  else planner.changeStop(stop, { minutes: Math.min(600, Math.max(0, Math.round(Number(e.target.value)) || 0)) });
});

$('stops').addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (button) planner.removeStop(button.dataset.id);
});
