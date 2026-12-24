// The Marked trail tool: tap a GR or PR and use it, or a part of it.
import { withElevation } from '../elevation.js';
import { km, metres } from '../format.js';
import { bounds, dist, onLine } from '../geo.js';
import { pointsFromTrack } from '../planner.js';
import { between, isLoop, trail, trailsAt } from '../trails.js';
import { measure } from './measure.js';
import { fit, map, planner } from './screen.js';
import { $, esc, toast } from './shared.js';
import { setMode, undo } from './tools-view.js';

const LONG = 60000; // metres above which looking up the climb would load too much
const WHOLE = 150000; // metres above which only a part can become the route
let picked = null; // { list } or { trail, stretch, climb, step: 'info' | 'start' | 'end', from }
let trailRun = 0;

function pickTrail(next) {
  picked = next;
  map.pick(next?.stretch?.coords ?? null);
  map.highlight(next?.from?.pos ?? null);
  renderTrail();
}

export function closeTrail() {
  trailRun++; // an answer still on its way is ignored
  pickTrail(null);
}

/** The card on the map: a message, the trails to choose from, or the chosen one. */
function renderTrail(message) {
  $('trail').hidden = !message && !picked;
  let html = '';
  if (message) html = `<div>${esc(message)}</div>`;
  else if (picked?.list) html = trailChoice(picked.list);
  else if (picked) html = trailFacts(picked);
  else return;
  $('trail').innerHTML = `${html}<button class="close" data-do="close" aria-label="Close" title="Close">×</button>`;
}

function trailChoice(list) {
  const rows = list.map((t) => `<li><button data-trail="${t.id}">${esc(t.title)}</button></li>`);
  return `<b>${list.length} marked trails here</b><ul>${rows.join('')}</ul>`;
}

function trailFacts({ trail: t, stretch, climb: c, step }) {
  const n = t.stretches.length;
  let height = stretch.length > LONG ? '' : ' · looking up the climb…';
  if (c) height = ` · ${metres(c.up)} m up · ${metres(c.down)} m down`;
  const note = {
    info: n > 1 ? `The map data has a gap, so this is one of ${n} stretches.` : '',
    start: 'Tap the trail where you want to start.',
    end: 'Now tap where you want to finish.',
  }[step];
  const whole = stretch.length <= WHOLE ? `<button data-do="whole">Use ${n > 1 ? 'this stretch' : 'whole trail'}</button>` : '';
  const buttons = step === 'info' ? `${whole}<button data-do="part">Use a part</button>` : '<button data-do="info">Back</button>';
  return `<b>${esc(t.title)}</b><div>${km(stretch.length)} km${isLoop(stretch) ? ' loop' : ''}${height}</div>`
    + `${note ? `<div class="note">${note}</div>` : ''}<div class="row">${buttons}</div>`;
}

export async function tapTrail(p) {
  if (picked?.step === 'start' || picked?.step === 'end') return tapPart(p);
  const reach = map.degrees(12);
  if (reach > 0.01) { toast('Zoom in, then tap a marked trail.'); return; }
  const run = ++trailRun;
  pickTrail(null);
  renderTrail('Looking for marked trails…');
  try {
    const list = await trailsAt(p, reach);
    if (run !== trailRun) return;
    if (!list.length) { pickTrail(null); toast('No marked trail here. Tap one of the coloured lines.'); return; }
    if (list.length === 1) await openTrail(list[0].id, p); else pickTrail({ list, at: p });
  } catch {
    if (run === trailRun) noAnswer();
  }
}

function noAnswer() {
  pickTrail(null);
  toast('The marked trails service is not responding. Try again shortly.');
}

async function openTrail(id, at) {
  const run = ++trailRun;
  renderTrail('Loading the trail…');
  const t = await trail(id);
  if (run !== trailRun) return;
  if (!t.stretches.length) throw new Error('No line');
  const off = (s) => onLine(s.coords, at).off;
  const stretch = t.stretches.reduce((a, b) => (off(b) < off(a) ? b : a)); // the nearest one
  pickTrail({ trail: t, stretch, step: 'info' });
  map.fit(bounds(stretch.coords), $('trail').offsetHeight);
  if (stretch.length > LONG) return;
  const a = measure(await withElevation(stretch.coords));
  if (picked?.stretch !== stretch) return;
  picked.climb = a?.hasElevation ? { up: a.ascent, down: a.descent } : null;
  if (picked.climb) renderTrail();
}

function tapPart(p) {
  const hit = onLine(picked.stretch.coords, p);
  if (hit.off > Math.max(100, map.degrees(25) * 80000)) { toast('Tap closer to the purple trail.'); return; }
  if (picked.step === 'start') { pickTrail({ ...picked, from: hit, step: 'end' }); return; }
  const { from, stretch, trail: t } = picked;
  if (between(stretch, from, hit).coords.length < 2 || dist(from.pos, hit.pos) < 20) { toast('Tap farther from the start.'); return; }
  const use = (longer) => useTrail(between(stretch, from, hit, longer), `${t.title}, part`,
    isLoop(stretch) && !longer ? ['Go the other way', () => use(true)] : undefined);
  use(false);
}

/** Makes it the route. `other` is a button for the message, [text, function], in place of Undo. */
async function useTrail({ coords, runs }, name, other) {
  const run = ++trailRun;
  renderTrail('Making the route…');
  const line = await withElevation(coords);
  if (run !== trailRun) return;
  pickTrail(null);
  setMode('route');
  planner.commit({ ...planner.blank(), name: name.slice(0, 80), points: pointsFromTrack(line, { runs }) });
  fit();
  toast('The trail is now your route.', ...(other ?? ['Undo', undo]));
}

$('trail').addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  const { trail: id, do: act } = button.dataset;
  if (id) openTrail(Number(id), picked.at).catch(noAnswer);
  if (act === 'close') closeTrail();
  if (act === 'info') pickTrail({ ...picked, from: null, step: 'info' });
  if (act === 'part') pickTrail({ ...picked, step: 'start' });
  if (act === 'whole') useTrail(picked.stretch, picked.trail.title);
});
