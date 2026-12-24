// Saved: maps kept for places without signal.
import { bounds } from '../geo.js';
import { BASES, covers } from '../map.js';
import { deleteMap, listMaps, saveMap } from '../offline.js';
import { analysis } from './render.js';
import { map, planner } from './screen.js';
import { setBase } from './settings-view.js';
import { $, drawer, esc, prefs, toast } from './shared.js';

/** Maps whose terms allow saving. Others are swapped for the closest that does. */
const SAVABLE = ['outdoor', 'organic', 'streets', 'ign', 'photo', 'lidar', 'euskadi'];

/** The name of a base map as in the menu, with its region. */
function baseName(base) {
  const option = $('base').querySelector(`[value="${base}"]`), region = option.parentElement.label;
  return option.textContent + (region === 'Worldwide' ? '' : `, ${region}`);
}

const megabytes = (bytes) => `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;
let maps = [], saving = null;

export async function renderMaps() {
  try { maps = await listMaps(); } catch { maps = []; }
  $('maps').innerHTML = maps.map((m, i) => {
    const facts = `${esc(BASES[m.base] ? baseName(m.base) : m.base)} · ${megabytes(m.bytes)}`;
    return `<li>
    <button class="open" data-map="${i}"><b>${esc(m.name)}</b><span>${facts}</span></button>
    <button class="delete" data-map="${i}" aria-label="Delete the offline map of ${esc(m.name)}" title="Delete">×</button></li>`;
  }).join('');
}

/** Saves the map around the route, or stops doing so when pressed again. */
async function saveOffline() {
  if (saving) { saving.abort(); return; }
  if (!planner.ready || !analysis) { toast('Draw a route first.'); return; }
  const coords = planner.coords(), base = savableBase(coords), name = baseName(base), note = $('map-progress');
  saving = new AbortController();
  $('map-save').textContent = 'Stop';
  note.hidden = false;
  note.textContent = `Saving ${name}…`;
  try {
    const info = await saveMap({
      name: planner.state.name.trim() || 'Route',
      base,
      style: BASES[base].style,
      coords,
      bounds: bounds(coords),
      signal: saving.signal,
      onProgress: (part, bytes) => { note.textContent = `Saving ${name}: ${Math.round(part * 100)}%, ${megabytes(bytes)}`; },
    });
    toast(`Saved ${name} for offline use, ${megabytes(info.bytes)}.`);
  } catch (e) {
    if (e.name === 'AbortError') toast('Stopped. Nothing was saved.');
    else toast(e instanceof TypeError ? 'Could not reach the map service.' : e.message);
  }
  saving = null;
  $('map-save').textContent = 'Save map for this route';
  note.hidden = true;
  renderMaps();
}

/** The map on screen if its terms and its area allow it, or else the closest one. */
function savableBase(coords) {
  const inside = (base) => coords.every((c) => covers(base, c));
  if (SAVABLE.includes(prefs.base) && inside(prefs.base)) return prefs.base;
  return inside('ign') ? 'ign' : 'outdoor';
}

/** Without a connection, offer a saved map of the place on screen. */
export function offerSavedMap() {
  if (navigator.onLine) return;
  const [lng, lat] = map.center(), edge = 0.02; // degrees
  const here = maps.filter(({ bounds: [[w, s], [e, n]] }) => lng > w - edge && lng < e + edge && lat > s - edge && lat < n + edge);
  if (!here.length || here.some((m) => m.base === prefs.base)) return;
  toast('You are offline. There is a saved map of this area.', 'Show it', () => setBase(here[0].base));
}

$('map-save').addEventListener('click', saveOffline);

$('maps').addEventListener('click', async (e) => {
  const b = e.target.closest('button'), m = b && maps[b.dataset.map];
  if (!m) return;
  if (b.className === 'open') { if (prefs.base !== m.base) setBase(m.base); map.fit(m.bounds); drawer(false); return; }
  if (!confirm(`Delete the offline map of “${m.name}”?`)) return;
  await deleteMap(m.key);
  renderMaps();
});

window.addEventListener('offline', offerSavedMap);
