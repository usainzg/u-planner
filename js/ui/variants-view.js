// Details: variants and escape routes, and drawing new ones.
import { duration, km, metres } from '../format.js';
import { geometry, Planner } from '../planner.js';
import { lineOf, locate } from '../variants.js';
import { measure } from './measure.js';
import { analysis } from './render.js';
import { map, planner } from './screen.js';
import { renderSection, section, startDrawing } from './section-view.js';
import { $, esc, popup, prefs, toast } from './shared.js';
import { setMode, undo } from './tools-view.js';

export let variantLines = [];
let variantList = []; // each variant with its `place` on the route and what it would change
let variantMemo = {};
const VARIANTS = 10;

export function renderVariants() {
  updateVariants();
  variantLines = variantList.filter((v) => v.place || v.waiting).map((v) => ({ id: v.id, coords: lineOf(v.points) }));
  $('variants').innerHTML = variantList.map(variantRow).join('')
    || `<li class="note">Choose “Edit section” below the map and pick two places on the route to add another way between them,
      or one place to add an escape route.</li>`;
}

/** Where each variant meets the route, and what it would change. Only worked out again when something it depends on changes. */
function updateVariants() {
  const { state } = planner;
  if (!planner.ready) { variantList = state.variants.map((v) => ({ ...v, place: null, waiting: true })); return; }
  const nights = state.stops.filter((s) => s.night).map((s) => [s.lng, s.lat]);
  const tune = JSON.stringify([prefs.activity, prefs.pace, prefs.factors, prefs.tired, nights]);
  if (variantMemo.points === state.points && variantMemo.variants === state.variants && variantMemo.tune === tune) return;
  variantMemo = { points: state.points, variants: state.variants, tune };
  variantList = state.variants.map((v) => {
    const place = locate(analysis.samples, v);
    return place ? { ...v, place, change: changeWith(v, place) } : { ...v, place };
  });
}

/** The difference with the route as it is, if this variant were used. */
function changeWith(v, place) {
  const { state } = planner, other = geometry({ ...state, ...planner.swapped(v.id, place), legs: planner.savedLegs() });
  const b = measure(other.coords, state.stops);
  return {
    distance: b.distance - analysis.distance,
    up: b.hasElevation && analysis.hasElevation ? b.ascent - analysis.ascent : null,
    time: b.time - (analysis.usual ?? analysis.time),
  };
}

function variantRow(v) {
  return `<li><input type="text" value="${esc(v.name)}" data-id="${v.id}" maxlength="60" aria-label="Name of variant">
      <button class="use" data-use="${v.id}"${v.place ? '' : ' disabled'}>${v.used ? 'Switch back' : 'Use'}</button>
      <button class="delete" data-drop="${v.id}" aria-label="Remove ${esc(v.name)}" title="Remove">×</button>`
    + `<span>${esc(variantText(v))}</span></li>`;
}

/** "+1.2 km", or "same distance" when there is no difference to show. */
function signed(value, show, unit, same) {
  const text = show(Math.abs(value));
  return text === show(0) ? same : `${value > 0 ? '+' : '−'}${text}${unit}`;
}

function variantText(v) {
  if (v.waiting) return 'Finding the trail…';
  if (!v.place) return 'Does not meet the route as it is now';
  const { distance, up, time } = v.change, facts = [signed(distance, km, ' km', 'same distance')];
  if (up !== null) facts.push(signed(up, metres, ' m up', 'same climb'));
  facts.push(signed(time, duration, '', 'same time'));
  const from = `${km(v.place.from)} km: `;
  const intro = v.used ? 'In use. The original: ' : v.loose ? `Leaves at ${from}` : `At ${from}`;
  return intro + facts.join(' · ');
}

function useVariant(id) {
  const v = variantList.find((x) => x.id === id);
  if (!v?.place || !planner.ready) return;
  planner.swapVariant(id, v.place);
  toast(v.used ? `Back to the original way.` : `The route now takes “${v.name}”.`, 'Undo', undo);
}

/** A tap on a dashed line. Only while adding points: the other modes need the tap themselves. */
export function showVariant(id, at) {
  const v = variantList.find((x) => x.id === id);
  if (!v || !['route', 'line'].includes(prefs.mode)) return false;
  map.openPopup(at, popup(v.name, [variantText(v)], v.used ? 'Switch back' : 'Use this way', () => useVariant(id)));
  return true;
}

/** Starts drawing from the picked section. A `loose` one, an escape route, has no fixed end. */
export function drawVariant(loose) {
  const { state } = planner;
  if (state.variants.length >= VARIANTS) { toast(`A route can have ${VARIANTS} variants. Remove one first.`); return; }
  const [i, j] = section.picks, from = analysis.samples[i], to = loose ? null : analysis.samples[j];
  const end = (s) => s && { lng: s.lng, lat: s.lat, mode: 'route' };
  const ends = { a: end(from), z: end(to), length: loose ? 0 : to.d - from.d };

  // It is drawn in a planner of its own, with its own undo.
  const side = new Planner();
  side.state = { ...side.state, profile: state.profile, maxSac: state.maxSac, points: [ends.a, ends.z].filter(Boolean) };
  const drawing = { state, side, loose, ends, at: [from.d, loose ? analysis.distance : to.d] };
  side.addEventListener('change', () => {
    if (section !== drawing) return;
    $('undo').disabled = !planner.past.length && !side.past.length;
    renderSection();
  });
  startDrawing(drawing);
  side.sync();
}

export function saveVariant() {
  const { side, loose, ends, at } = section, points = side.freeze(side.state.points);
  // The ends stay where they were picked, even if the router starts from a trail beside the route.
  points[0] = { ...ends.a };
  if (!loose) points[points.length - 1] = { ...points.at(-1), lng: ends.z.lng, lat: ends.z.lat };
  const n = planner.state.variants.filter((v) => v.loose === loose).length + 1;
  setMode('route');
  planner.addVariant({ name: `${loose ? 'Escape route' : 'Variant'} ${n}`, points, at, loose });
  toast(`${loose ? 'Escape route' : 'Variant'} saved. Tap the dashed line to use it.`, 'Undo', undo);
}

$('variants').addEventListener('change', (e) => {
  planner.changeVariant(e.target.dataset.id, { name: e.target.value.trim() || 'Variant' });
});

$('variants').addEventListener('click', (e) => {
  const { use, drop } = e.target.closest('button')?.dataset ?? {};
  if (use) useVariant(use);
  if (drop) { planner.removeVariant(drop); toast('Variant removed.', 'Undo', undo); }
});
