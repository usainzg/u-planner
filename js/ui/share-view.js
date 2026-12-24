// The window behind Share link, and opening the links it makes.
import { km, metres } from '../format.js';
import { fromLink, speedsFromLink, toLink } from '../share.js';
import { analysis, render } from './render.js';
import { save } from './saved-view.js';
import { fit, planner } from './screen.js';
import { showPrefs } from './settings-view.js';
import { $, click, keep, prefs, toast } from './shared.js';

const SCANNABLE = 1000; // characters in a QR code that a phone still reads easily from a screen
let links = null; // { full, short }, for the route in the window

const facts = () => [`${km(analysis.distance)} km`, analysis.hasElevation && `${metres(analysis.ascent)} m up`].filter(Boolean).join(' · ');
const title = () => planner.state.name.trim() || 'Route';

async function openShare() {
  const { state } = planner;
  if (!planner.ready) return;
  const legs = state.points.slice(1).map((_, i) => planner.leg(i));
  try {
    const [full, short] = await Promise.all([toLink(state, legs), toLink(state)]);
    links = { full, short, variants: state.variants.length > 0 };
  } catch { toast('The link could not be made. Export the route as GPX instead.'); return; }
  $('share-what').textContent = `${title()} · ${facts()}`;
  $('share-send').hidden = !navigator.share;
  // An imported line has to be in both, so then there may be little to win.
  $('share-short-row').hidden = links.short.length > links.full.length * 0.8;
  $('share-short').checked = false;
  showLink();
  if (!$('share-box').open) $('share-box').showModal();
  $('share-copy').focus();
}

const chosen = () => ($('share-short').checked ? links.short : links.full);

async function showLink() {
  const short = $('share-short').checked, url = chosen();
  $('share-link').value = url;
  $('share-copy').textContent = 'Copy link';
  let note = 'It opens with exactly this line, stops and variants. Anyone with the link can see the route.';
  if (short) {
    const lost = links.variants ? ' Variants are left out.' : '';
    note = `Holds only the points and stops. The trails are looked up when it is opened, so the line can differ a little.${lost}`;
  }
  $('share-note').textContent = note;

  const small = [url, links.short].find((u) => u.length <= SCANNABLE);
  $('share-code').replaceChildren();
  $('share-code-note').textContent = '';
  const code = small && await import('../qr.js').catch(() => null); // only needed here
  if (url !== chosen()) return; // the choice changed meanwhile
  if (code) $('share-code').innerHTML = code.drawQr(code.qr(small));
  if (!small) $('share-code-note').textContent = 'This route is too long for a QR code. Copy the link instead.';
  else if (code) $('share-code-note').textContent = `Scan with a phone to open it there.${small === url ? '' : ' The code holds the shorter link.'}`;
}

async function copy() {
  try {
    await navigator.clipboard.writeText(chosen());
    $('share-copy').textContent = 'Copied';
  } catch {
    $('share-link').select();
    $('share-note').textContent = 'This browser does not allow copying. The link is selected: copy it yourself.';
  }
}

async function send() {
  try { await navigator.share({ title: title(), text: `${title()} · ${facts()}`, url: chosen() }); $('share-box').close(); } catch (e) {
    if (e.name !== 'AbortError') $('share-note').textContent = 'The link could not be sent. Copy it instead.';
  }
}

/** Personal speeds carried in the address. They are kept in this browser only. */
function openSpeeds() {
  const before = JSON.stringify([prefs.pace, prefs.factors]);
  try {
    for (const [activity, s] of Object.entries(speedsFromLink(location.hash))) {
      prefs.pace = { ...prefs.pace, [activity]: s.pace };
      prefs.factors = { ...prefs.factors, [activity]: s.factors };
    }
    keep(); showPrefs(); render();
    toast('Your speeds are set for time estimates.', 'Undo', () => {
      [prefs.pace, prefs.factors] = JSON.parse(before);
      keep(); showPrefs(); render();
    });
  } catch { toast('This link is damaged or incomplete.'); }
  history.replaceState(null, '', location.pathname + location.search);
  return false;
}

/** Open a route carried in the address, then drop it from the address bar. */
export async function openLink() {
  if (location.hash.startsWith('#s=')) return openSpeeds();
  if (!location.hash.startsWith('#r=')) return false;
  const hash = location.hash;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const { found, ...route } = await fromLink(hash), before = planner.state.points.length > 0;
    planner.open({ ...planner.blank(), ...route, legs: found.map(([i, leg]) => [planner.key(i, route), leg]) });
    fit();
    const back = before ? ' Undo brings back the one you had.' : '';
    if (planner.ready) toast(`Opened “${title()}”, ${facts()}.${back}`, 'Save', save);
    else toast(`Opened “${title()}” from a link.${back}`);
    return true;
  } catch { toast('This route link is damaged or incomplete.'); return false; }
}

click('share', openShare);
click('share-copy', copy);
click('share-send', send);
click('share-close', () => $('share-box').close());
$('share-short').addEventListener('change', showLink);
$('share-link').addEventListener('focus', (e) => e.target.select());
$('share-box').addEventListener('click', (e) => { if (e.target === $('share-box')) $('share-box').close(); }); // beside it
$('share-box').addEventListener('keydown', (e) => e.stopPropagation()); // the shortcuts are for the route
