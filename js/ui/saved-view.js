// Saved: the list of routes, saving, and backups. Also the name of the route.
import { fromBackup, missing, newer, pick, toBackup } from '../backup.js';
import { km, metres } from '../format.js';
import { deleteRoute, listRoutes, saveRoute } from '../store.js';
import { fitBoth, hold } from './compare-view.js';
import { analysis } from './render.js';
import { fit, planner } from './screen.js';
import { $, click, download, drawer, esc, keep, plural, prefs, toast } from './shared.js';
import { openTab } from './tabs-view.js';
import { isoDay } from './timing-view.js';
import { undo } from './tools-view.js';

let saved = [];

// Whether the route on screen is the one that is stored. Each change makes new parts, so comparing them is quick.
const PARTS = ['id', 'name', 'points', 'stops', 'variants', 'target', 'limit', 'profile', 'maxSac'];
let stored = null; // the state that was saved or opened last
export const isSaved = () => !!stored && PARTS.every((p) => stored[p] === planner.state[p]);

/** Remembers that the route on screen is stored as it is, or with null that it is not. */
export function markSaved(state = planner.state) {
  stored = state;
  renderSave();
}
export function renderSave() {
  $('save').textContent = isSaved() ? 'Saved' : 'Save';
  $('save').disabled = !planner.ready || isSaved();
}

// What the last backup held: { at, routes: { id: updated } }. Apart from the settings, as it can be long.
const BACKUP = 'u-planner-backup';
let backup = { at: 0, routes: {} };
try { backup = { ...backup, ...JSON.parse(localStorage.getItem(BACKUP) ?? '{}') }; } catch { /* as if there was none */ }
function keptInFile(routes, at) {
  backup = { at, routes: { ...backup.routes, ...Object.fromEntries(routes.map((r) => [r.id, r.updated])) } };
  try { localStorage.setItem(BACKUP, JSON.stringify(backup)); } catch { /* then it asks again */ }
}
const REMIND = 5; // routes without a backup, after which saving says so

function renderBackup() {
  const without = missing(saved, backup.routes);
  let text = '';
  if (saved.length && !without) text = `All ${saved.length === 1 ? 'is' : 'are'} in your last backup.`;
  else if (without) text = `${plural(without, 'route')} ${without === 1 ? 'is' : 'are'} not in a backup yet.`;
  if (backup.at) text += ` Last one: ${new Date(backup.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}.`;
  $('backup-state').hidden = !text;
  $('backup-state').textContent = text;
  $('backup-state').className = without ? 'warn' : 'note';
}

export async function renderSaved() {
  try { saved = await listRoutes(); } catch { toast('This browser is blocking storage, so routes cannot be saved.'); }
  $('saved-tools').hidden = saved.length < 2;
  if (saved.length < 2) $('saved-query').value = '';
  $('backup').disabled = !saved.length;
  renderBackup();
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
  const { distance, ascent } = analysis, { state } = planner;
  try {
    const before = (await listRoutes()).find((r) => r.id === state.id);
    await saveRoute({ ...state, legs: planner.savedLegs(), distance, ascent, updated: Date.now() });
    navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear it when space runs low
    markSaved(state);
    await renderSaved();
    const without = missing(saved, backup.routes);
    if (before) toast('Saved over the earlier version.', 'Keep both', () => keepBoth(before));
    else if (without && without % REMIND === 0) toast(`Route saved. ${without} routes are only in this browser.`, 'Save backup', saveBackup);
    else toast('Route saved.');
  } catch { toast('The route could not be saved. Export it as GPX instead.'); }
}

/** Puts the version that was replaced back in the list, as a route of its own. */
async function keepBoth(before) {
  await saveRoute({ ...before, id: crypto.randomUUID(), name: `${before.name.slice(0, 70)}, earlier` });
  await renderSaved();
  toast('Both versions are in Saved.');
}

function saveBackup() {
  download(toBackup(saved), 'application/json', `u-planner-${isoDay(new Date())}.json`);
  keptInFile(saved, Date.now());
  renderBackup();
}

async function restore(file) {
  try {
    const all = fromBackup(await file.text()), add = newer(all, await listRoutes());
    for (const r of add) await saveRoute(r);
    keptInFile(all, backup.at);
    await renderSaved();
    const here = add.length < all.length ? ` ${plural(all.length - add.length, 'route')} already here.` : '';
    toast(add.length ? `Restored ${plural(add.length, 'route')}.${here}` : 'Everything in this backup is already here.');
  } catch (e) { toast(e.message); }
}

click('save', save);
click('backup', saveBackup);
click('restore', () => $('backup-file').click());
$('backup-file').addEventListener('change', (e) => { if (e.target.files[0]) restore(e.target.files[0]); e.target.value = ''; });
$('saved-query').addEventListener('input', renderSaved);
$('saved-sort').addEventListener('change', (e) => { prefs.sort = e.target.value; keep(); renderSaved(); });

$('saved').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  const route = b && saved.find((r) => r.id === b.dataset.id);
  if (!route) return;
  if (b.className === 'open') {
    const lost = planner.state.points.length > 1 && !isSaved();
    planner.open(route);
    markSaved();
    fit();
    drawer(false);
    if (lost) toast(`Opened “${route.name}”. The route you had was not saved.`, 'Bring it back', undo);
    return;
  }
  if (b.className === 'compare') { hold(route); openTab('details'); if (planner.ready) fitBoth(); else fit(); return; }
  await deleteRoute(route.id);
  const mark = stored;
  if (stored?.id === route.id) markSaved(null);
  await renderSaved();
  toast(`Deleted “${route.name}”.`, 'Undo', async () => { await saveRoute(route); markSaved(mark); renderSaved(); });
});

$('name').addEventListener('input', (e) => planner.rename(e.target.value));
$('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.target.blur(); save(); } });
