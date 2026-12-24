// Plan: water, huts, food and toilets near the route, and every pin on the map.
import { km, metres } from '../format.js';
import { dryStretch, KINDS, placesAlong } from '../places.js';
import { analysis, stops } from './render.js';
import { map, planner } from './screen.js';
import { $, drawer, esc, keep, popup, prefs } from './shared.js';
import { addStop, checkStop, openStop, stopText } from './stops-view.js';

const ICONS = {
  water: '<path d="M8 2c3 4 4.5 6 4.5 8a4.5 4.5 0 0 1-9 0C3.500 8 5 6 8 2z"/>',
  hut: '<path d="M8 2 1.500 8H4v6h8V8h2.500z"/>',
  sleep: '<path d="M1 4h1.500v5H7V6h5a3 3 0 0 1 3 3v4h-1.500v-2h-11v2H1zm3.700 1a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3z"/>',
  food: '<path d="M3 4h8v1h1.500a2 2 0 0 1 0 5H11a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3zm8 2.500v2h1a1 1 0 0 0 0-2z"/>',
};

/** What a place becomes as a stop, see STOP_TYPES in gpx.js. */
const PLACE_TYPES = { water: 'Water_point', hut: 'Lodging', sleep: 'Lodging', food: 'Food' };
let places = [];
let placesTimer, placesRun = 0; // the number of the latest search: answers to earlier ones are ignored

/** Looks for places a moment after the last change. */
export function queuePlaces() {
  clearTimeout(placesTimer);
  const run = ++placesRun;
  if (!prefs.places.length) { places = []; $('places-note').textContent = ''; renderPlaces(); return; }
  placesTimer = setTimeout(async () => {
    $('places-note').textContent = 'Looking for places…';
    try {
      const { places: found, partial, later } = await placesAlong(analysis.samples, prefs.places);
      if (run !== placesRun) return;
      showFound(found, partial);
      const full = await later;
      if (full && run === placesRun) showFound(full, false);
    } catch {
      if (run !== placesRun) return;
      showFound([], false);
      $('places-note').textContent = 'The places service is not responding. Tick a box again to retry.';
    }
  }, 900);
}

/** `partial` when they come from the map, because the places service is busy. */
function showFound(found, partial) {
  places = found;
  let note = found.length ? `${found.length} within 300 m of the route.` : 'Nothing mapped within 300 m of the route.';
  if (partial) {
    const missing = prefs.places.includes('water') ? ', without springs' : '';
    note += ` The places service is busy, so these come from the map${missing}.`;
  }
  $('places-note').textContent = note;
  renderPlaces();
  renderPins();
}

/** For a route that has been emptied. */
export function clearPlaces() {
  placesRun++; // an answer still on its way is ignored
  places = [];
  $('places-note').textContent = '';
  renderPlaces();
}

/** The same places as the pins, in the order you pass them. */
function renderPlaces() {
  const samples = analysis?.samples, listed = samples ? places.filter((p) => samples[p.index]) : [];
  $('place-list').innerHTML = listed.map((p) => {
    const facts = [p.what === p.name ? '' : p.what, p.note, p.off >= 30 ? `${metres(p.off)} m off` : ''].filter(Boolean);
    return `<li><button data-place-at="${esc(p.id)}"><b>${km(samples[p.index].d)} km</b>`
      + `<span>${esc(p.name)}<i>${facts.map(esc).join(' · ')}</i></span></button></li>`;
  }).join('');

  const dry = listed.length > 0 && prefs.places.includes('water');
  $('place-dry').hidden = !dry;
  if (!dry) return;
  const { from, to } = dryStretch(listed, samples), sure = listed.some((p) => p.kind === 'water' && !p.note);
  $('place-dry').textContent = sure
    ? `Longest stretch without drinking water: ${km(to - from)} km, from ${km(from)} to ${km(to)} km.`
    : 'No sure drinking water on this route.';
}

function placePopup(p) {
  const where = `At ${km(analysis.samples[p.index]?.d ?? 0)} km, ${metres(p.off)} m from the route`;
  const type = p.type === 'camp_site' ? 'Camp' : PLACE_TYPES[p.kind];
  return popup(p.name, [p.what === p.name ? '' : p.what, p.note, where], 'Add as stop',
    () => addStop({ lng: p.lng, lat: p.lat, name: p.name, place: p.id, type }));
}

/** Pins for the places that are not stops yet, and for the stops. */
export function renderPins() {
  const taken = new Set(stops.map((s) => s.place));
  const icon = (kind) => (kind === 'toilet' ? 'WC' : `<svg viewBox="0 0 16 16" aria-hidden="true">${ICONS[kind]}</svg>`);
  const placePins = places.filter((p) => !taken.has(p.id))
    .map((p) => ({ ...p, className: p.kind, title: p.name, html: icon(p.kind),
      open: () => map.openPopup([p.lng, p.lat], placePopup(p), { offset: 14 }) }));
  const stopPins = stops.map((s) => ({
    ...s, className: `stop${s.night ? ' night' : ''}`, title: s.name,
    html: `${s.n}${/^Stop \d+$/.test(s.name) ? '' : `<span class="name">${esc(s.name)}</span>`}`,
    open: () => openStop(s.id),
  }));
  // The map builds the pins again only when this text changes.
  const same = JSON.stringify([
    places.map((p) => [p.id, p.index]),
    stops.map((s) => [s.id, s.lng, s.lat, s.name, s.n, s.night, stopText(s)]),
  ]);
  checkStop();
  map.showPins([...placePins, ...stopPins], same);
}

$('places').innerHTML = Object.entries(KINDS)
  .map(([kind, { label }]) => `<label class="check"><input type="checkbox" data-place="${kind}"> ${label}</label>`).join('');

$('places').addEventListener('change', () => {
  prefs.places = [...document.querySelectorAll('[data-place]:checked')].map((b) => b.dataset.place);
  keep();
  if (planner.ready) queuePlaces();
  renderPins();
});

$('place-list').addEventListener('click', (e) => {
  const p = places.find((x) => x.id === e.target.closest('button')?.dataset.placeAt);
  if (!p) return;
  drawer(false);
  map.fit([[p.lng - 0.004, p.lat - 0.003], [p.lng + 0.004, p.lat + 0.003]]);
  map.openPopup([p.lng, p.lat], placePopup(p));
});
