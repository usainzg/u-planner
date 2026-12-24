// Saved: the list of routes, saving, and backups. Also the name of the route.
import { fromBackup, newer, pick, toBackup } from '../backup.js';
import { km, metres } from '../format.js';
import { deleteRoute, listRoutes, saveRoute } from '../store.js';
import { fitBoth, hold } from './compare-view.js';
import { analysis } from './render.js';
import { fit, planner } from './screen.js';
import { $, click, download, drawer, esc, keep, plural, prefs, toast } from './shared.js';
import { openTab } from './tabs-view.js';
import { isoDay } from './timing-view.js';

let saved = [];

export async function renderSaved() {
  try { saved = await listRoutes(); } catch { toast('This browser is blocking storage, so routes cannot be saved.'); }
  $('saved-tools').hidden = saved.length < 2;
  if (saved.length < 2) $('saved-query').value = '';
  $('backup').disabled = !saved.length;
  $('saved').innerHTML = pick(saved, $('saved-query').value, prefs.sort).map(savedRow).join('')
    || `<li class="note">${saved.length ? 'No saved route has that name.' : 'Routes you save appear here.'}</li>`;
}

function savedRow(r) {
  const facts = `${km(r.distance)} km · ${metres(r.ascent)} m up`;
  return `<li>
      <button class="open" data-id="${r.id}"><b>${esc(r.name)}</b><span>${facts}</span></button>
      <button class="compare" data-id="${r.id}" aria-label="Compare with ${esc(r.name)}">Compare</button>
      <button class="delete" data-id="${r.id}" aria-label="Delete ${esc(r.name)}" title="Delete">×</button></li>`;
}

export async function save() {
  if ($('save').disabled) return;
  if (!planner.state.name.trim()) {
    const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    planner.rename(`Route ${today}`);
  }
  const { distance, ascent } = analysis;
  try {
    await saveRoute({ ...planner.state, legs: planner.savedLegs(), distance, ascent, updated: Date.now() });
    toast('Route saved.');
  } catch { toast('The route could not be saved. Export it as GPX instead.'); }
  renderSaved();
}

async function restore(file) {
  try {
    const all = fromBackup(await file.text()), add = newer(all, await listRoutes());
    for (const r of add) await saveRoute(r);
    await renderSaved();
    const here = add.length < all.length ? ` ${plural(all.length - add.length, 'route')} already here.` : '';
    toast(add.length ? `Restored ${plural(add.length, 'route')}.${here}` : 'Everything in this backup is already here.');
  } catch (e) { toast(e.message); }
}

click('save', save);
click('backup', () => download(toBackup(saved), 'application/json', `u-planner-${isoDay(new Date())}.json`));
click('restore', () => $('backup-file').click());
$('backup-file').addEventListener('change', (e) => { if (e.target.files[0]) restore(e.target.files[0]); e.target.value = ''; });
$('saved-query').addEventListener('input', renderSaved);
$('saved-sort').addEventListener('change', (e) => { prefs.sort = e.target.value; keep(); renderSaved(); });

$('saved').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  const route = b && saved.find((r) => r.id === b.dataset.id);
  if (!route) return;
  if (b.className === 'open') { planner.open(route); fit(); drawer(false); return; }
  if (b.className === 'compare') { hold(route); openTab('details'); if (planner.ready) fitBoth(); else fit(); return; }
  await deleteRoute(route.id);
  await renderSaved();
  toast(`Deleted “${route.name}”.`, 'Undo', async () => { await saveRoute(route); renderSaved(); });
});

$('name').addEventListener('input', (e) => planner.rename(e.target.value));
$('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.target.blur(); save(); } });
