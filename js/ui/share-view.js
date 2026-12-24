// Share link, and opening the links it makes.
import { fromLink, speedsFromLink, toLink } from '../share.js';
import { render } from './render.js';
import { fit, planner } from './screen.js';
import { showPrefs } from './settings-view.js';
import { click, keep, prefs, toast } from './shared.js';

async function share() {
  const url = await toLink(planner.state);
  const title = planner.state.name.trim() || 'Route';
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title, url });
    else { await navigator.clipboard.writeText(url); toast('Link copied. Open it on another device to get this route.'); }
  } catch (e) {
    if (e.name !== 'AbortError') toast('The link could not be copied. Export the route as GPX instead.');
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
    planner.open({ ...planner.blank(), ...(await fromLink(hash)) });
    fit();
    toast('Route opened from a link. Save it to keep it.');
    return true;
  } catch { toast('This route link is damaged or incomplete.'); return false; }
}

click('share', share);
