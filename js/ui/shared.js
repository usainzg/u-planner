// Small helpers and the settings that every part of the screen uses.
import { esc } from '../format.js';
import { BASES } from '../map.js';

/** The element with this id. Every id is in index.html. */
export const $ = (id) => document.getElementById(id);
/** What to call a press on the map, on this device. */
export const PRESS = matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click';
export const plural = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
export { esc };
export const click = (id, fn) => $(id).addEventListener('click', fn);

/**
 * The settings, with what they are on a first visit. They are kept in this browser.
 * To add one, give it a value here, and call keep() after changing it.
 */
export const prefs = {
  // Plan
  activity: 'run', // or 'hike'
  pace: { run: 390, hike: 800 }, // seconds per km on the flat
  factors: {}, // own pace on slopes, for each activity
  tired: { run: 0, hike: 0 }, // slower by the end, %
  drink: { run: 0, hike: 0 }, // ml per hour, 0 when not planned
  carbs: { run: 0, hike: 0 }, // g per hour
  loop: 10, // km
  places: [], // the ticked kinds, see KINDS in places.js
  start: '08:00',
  // Tools below the map: 'route', 'line', 'stop', 'trail' or 'part'
  mode: 'route',
  // Map
  base: 'outdoor', // see BASES in map.js
  view: { center: [-2.55, 43.05], zoom: 8.3 }, // the Basque Country
  trails: false,
  hills: false,
  slopes: false,
  // Profile
  by: 'gradient', // see colours.js
  tint: false, // colour the line on the map too
  folded: false,
  // Out on the route
  awake: false, // keep the screen on
  warn: true, // when you leave the route
  // Saved and export
  sort: 'newest',
  turns: true,
};

try { Object.assign(prefs, JSON.parse(localStorage.getItem('u-planner') ?? '{}')); } catch { /* use defaults */ }
if (!BASES[prefs.base]) prefs.base = 'outdoor';
if (['stop', 'trail', 'part'].includes(prefs.mode)) prefs.mode = 'route';
/** Stores the settings. */
export const keep = () => localStorage.setItem('u-planner', JSON.stringify(prefs));
let toastTimer;

/** A short message at the bottom of the map, with an optional button: toast('Saved.', 'Undo', undo). */
export function toast(text, action, run) {
  clearTimeout(toastTimer);
  $('toast').replaceChildren(text);
  if (action) {
    const button = document.createElement('button');
    button.textContent = action;
    button.onclick = () => { $('toast').hidden = true; run(); };
    $('toast').append(button);
  }
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, action ? 8000 : 5000);
}

/** What a popup on the map shows: a title, lines of text and one button. Give it to map.openPopup(). */
export function popup(title, lines, action, run) {
  const el = document.createElement('div');
  el.innerHTML = `<b>${esc(title)}</b>${lines.filter(Boolean).map((l) => `<div>${esc(l)}</div>`).join('')}`;
  const button = document.createElement('button');
  button.textContent = action;
  button.onclick = run;
  el.append(button);
  return el;
}

/** Opens or closes the panel on a phone, where it covers the map. */
export const drawer = (open) => { document.body.classList.toggle('drawer', open); };
/** A route name without the characters that files cannot have. */
export const fileName = (name) => name.replace(/[\\/:*?"<>|]+/g, '-');

export function download(content, type, file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
