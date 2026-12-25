// The Edit section tool: pick two places on the route, then cut, keep, redraw or add a variant.
import { duration, km, metres } from '../format.js';
import { climb, dist, progress } from '../geo.js';
import { measure } from './measure.js';
import { analysis, render, stops } from './render.js';
import { map, planner, profile } from './screen.js';
import { $, plural, prefs, toast } from './shared.js';
import { renderStretch } from './stretch-view.js';
import { setMode, undo } from './tools-view.js';
import { drawVariant, saveVariant, variantLines } from './variants-view.js';

const MEET = 30; // metres between two places that count as the same

/**
 * null, { state, picks: [sample indexes] }, while redrawing { tag }: the point where the route goes on,
 * or while drawing a variant { state, side: its own planner, from, to, loose, ends }.
 */
export let section = null;

/** Drops what was picked. The route stays as it is. */
export function closeSection() {
  section = null;
  renderSection();
}

/** While a variant is drawn, taps go to it. */
export function startDrawing(drawing) { section = drawing; }

/** A tap on the map while this tool is chosen. */
export function tapSection(p) {
  if (section?.side) { // drawing a variant
    const { side, loose } = section;
    if (loose) side.add(p, 'route'); else side.insert(side.state.points.length - 2, p);
    return;
  }
  if (section?.tag) { // redrawing
    const i = planner.state.points.findIndex((x) => x.tag === section.tag);
    if (i > 0) planner.insert(i - 1, p);
    return;
  }
  if (!planner.ready || !analysis) {
    toast(planner.busy ? 'Still finding the trail. Try again in a moment.' : 'Draw a route first.');
    return;
  }
  const hit = progress(analysis.samples, p, section?.picks.length === 1 ? section.picks[0] : null);
  if (hit.off > Math.max(60, map.degrees(25) * 80000)) { toast('Tap closer to the route.'); return; }
  pickSection(hit.index);
}

/** The first and then the second end of a section, as places in the samples of the route. */
export function pickSection(index) {
  if (section?.tag || section?.side || !planner.ready || !analysis) return;
  const first = section?.picks.length === 1 ? section.picks[0] : null, { samples } = analysis;
  if (first !== null && Math.abs(samples[index].d - samples[first].d) < 20) {
    toast('Tap farther from the first place.');
    return;
  }
  section = { state: planner.state, picks: first === null ? [index] : [first, index].sort((a, b) => a - b) };
  renderSection();
}

/** Both ends at once, as dragged over the profile. */
export function pickRange(from, to) {
  if (section?.tag || section?.side || !planner.ready || analysis.samples[to].d - analysis.samples[from].d < 20) {
    renderSection(); // nothing new, so mark what was there
    return;
  }
  section = { state: planner.state, picks: [from, to] };
  renderSection();
}

/** The section in figures, and what can be done with it. */
function sectionFacts() {
  const { samples, distance, hasElevation } = analysis, [i, j] = section.picks, a = samples[i], z = samples[j];
  const atStart = a.d < MEET, atEnd = z.d > distance - MEET;
  return {
    from: atStart ? 0 : a.d,
    to: atEnd ? Infinity : z.d,
    atStart, atEnd,
    whole: atStart && atEnd,
    meets: dist([a.lng, a.lat], [z.lng, z.lat]) < MEET, // it ends where it starts
    distance: z.d - a.d,
    time: z.time - a.time,
    ...(hasElevation && climb(samples.slice(i, j + 1).map((s) => s.ele))), // up, down
  };
}

export function renderSection() {
  // A changed route has other distances, so what was picked no longer means anything.
  const { state } = planner;
  if (section && (section.tag ? !state.points.some((p) => p.tag === section.tag) : section.state !== state)) section = null;
  $('section').hidden = prefs.mode !== 'part';
  map.showVariants(variantLines);
  map.mark(null);
  profile.highlight(null);
  renderStretch();
  if (prefs.mode !== 'part') return;
  $('section').innerHTML = `${sectionCard()}<button class="close" data-do="close" aria-label="Close" title="Close">×</button>`;
}

/** What the card says at each step. */
function sectionCard() {
  if (section?.tag) return redrawCard();
  if (section?.side) return drawingCard(section);
  if (!section) return '<b>Edit a section</b><div class="note">Tap the route, or the profile, where the section starts.</div>';
  return section.picks.length === 1 ? startCard(section.picks[0]) : pickedCard(...section.picks);
}

function redrawCard() {
  return `<b>Redraw the section</b>
    <div class="note">The gap is joined by the best trail. Tap the places it should go through, in order.</div>
    <div class="row"><button data-do="done">Done</button></div>`;
}

function drawingCard({ side, loose, ends }) {
  const a = side.ready ? measure(side.coords()) : null;
  const same = side.state.points.length < 3 && a && Math.abs(a.distance - ends.length) < 20; // still the route itself
  map.showVariants([...variantLines, { id: 'new', coords: side.coords() }]);
  let text = '';
  if (side.legs().some((l) => l.status === 'failed')) text = 'No trail found. Undo the last tap.';
  else if (side.busy) text = 'Finding the trail…';
  else if (a) {
    const pace = analysis?.usual ? analysis.time / analysis.usual : 1; // with a target time, as fast as the rest
    text = figures(a.distance, a.hasElevation ? { up: a.ascent, down: a.descent } : null, a.time * pace);
  }
  return `<b>${loose ? 'New escape route' : 'New variant'}</b><div>${text}</div>
    <div class="note">${loose ? 'Tap where it goes, and last where it ends.' : 'Tap the places it goes through, in order.'}</div>
    <div class="row"><button data-do="add"${!side.ready || (!loose && same) ? ' disabled' : ''}>Save it</button>`
    + '<button data-do="cancel">Cancel</button></div>';
}

function startCard(i) {
  const { samples, distance } = analysis, line = [samples[i], samples[Math.min(samples.length - 1, i + 1)]];
  map.mark(line.map((s) => [s.lng, s.lat]));
  const escape = samples[i].d > distance - MEET
    ? ''
    : '<div class="row"><button data-do="escape">Escape route from here</button></div>';
  return `<b>From ${km(samples[i].d)} km</b><div class="note">Now tap where the section ends.</div>${escape}`;
}

function pickedCard(i, j) {
  const { samples } = analysis, f = sectionFacts();
  map.mark(samples.slice(i, j + 1).map((s) => [s.lng, s.lat]));
  profile.highlight({ start: i, end: j });
  const middle = !f.atStart && !f.atEnd;
  const buttons = [
    (!middle || f.meets) && ['cut', 'Cut out'],
    middle && ['redraw', 'Redraw'],
    ['keep', 'Keep only this'],
    !f.meets && ['variant', 'Add variant'],
  ].filter(Boolean).map(([act, name]) => `<button data-do="${act}">${name}</button>`);
  return `<b>${km(samples[i].d)} to ${km(samples[j].d)} km</b>
    <div>${figures(f.distance, f.up === undefined ? null : f, f.time)}</div>
    ${f.whole ? '<div class="note">This is the whole route.</div>' : `<div class="row">${buttons.join('')}</div>`}
    <div class="note">Tap the route again to pick another.</div>`;
}

function figures(distance, height, time) {
  const climbed = height ? ` · ${metres(height.up)} m up · ${metres(height.down)} m down` : '';
  return `${km(distance)} km${climbed} · ${duration(time)}`;
}

$('section').addEventListener('click', (e) => {
  const act = e.target.closest('button')?.dataset.do;
  if (act === 'close') setMode('route');
  if (act === 'done' || act === 'cancel') { section = null; render(); }
  if (act === 'add') saveVariant();
  if (!planner.ready) return;
  if (act === 'variant' || act === 'escape') drawVariant(act === 'escape');
  if (['cut', 'redraw', 'keep'].includes(act)) changeSection(act);
});

/** `act` is 'cut', 'redraw' or 'keep'. */
function changeSection(act) {
  const { from, to } = sectionFacts(), last = Math.min(to, analysis.distance);
  // Stops on what goes away go too, except when only its line changes.
  const goes = ({ d }) => (act === 'keep' ? d < from || d > last : d > from && d < last);
  const gone = new Set(stops.filter((s) => s.at && goes(s.at)).map((s) => s.id));
  const left = planner.state.stops.filter((s) => !gone.has(s.id));
  if (act === 'redraw') {
    const tag = crypto.randomUUID(); // on the point after the gap, to find it again
    section = { tag };
    planner.cutPart(from, to, { tag });
    return;
  }
  if (act === 'keep') planner.keepPart(from, to, left); else planner.cutPart(from, to, { stops: left });
  const lost = gone.size ? ` ${plural(gone.size, 'stop')} went with it.` : '';
  toast(`${act === 'keep' ? 'Kept only the section.' : 'Section cut out.'}${lost}`, 'Undo', undo);
}
