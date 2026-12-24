// The search box on the map.
import { addresses, coordinates, merge, suggest } from '../search.js';
import { map, planner } from './screen.js';
import { $, esc, popup, prefs } from './shared.js';

let results = [], searching = new AbortController(), typing; // `typing` is a timer

export function stopSearch() {
  clearTimeout(typing);
  searching.abort();
  $('results').hidden = true;
}

/** While typing, only places. `all`, after Enter, also looks for streets and addresses. */
async function search(text, all) {
  stopSearch();
  const at = coordinates(text), near = map.center(), { signal } = searching = new AbortController();
  if (at) {
    if (all) showPlace({ name: `${at[1]}, ${at[0]}`, kind: 'Map position', where: '', at });
    return;
  }
  if (all) { results = []; showResults('Searching…'); }
  // While typing, a failure stays quiet: Enter tries again and says so.
  const quick = await suggest(text, near, signal).catch(() => null);
  if (signal.aborted) return;
  results = quick ?? [];
  if (!all) {
    showResults(quick && !quick.length ? 'Nothing yet. Press Enter to search streets and addresses too.' : '');
    return;
  }
  if (results.length) showResults('Searching streets and addresses…');
  const more = await addresses(text, near, signal).catch(() => null);
  if (signal.aborted) return;
  const focused = $('results').contains(document.activeElement) ? document.activeElement.dataset.n : null;
  results = merge(results, more ?? [], text);
  if (results.length) showResults('');
  else showResults(quick || more ? 'No places found.' : 'Search is not responding. Try again shortly.');
  if (focused) $('results').querySelector(`[data-n="${focused}"]`)?.focus();
}

function showResults(note) {
  $('results').hidden = !results.length && !note;
  const rows = results.map((r, i) => `<li><button type="button" data-n="${i}"><b>${esc(r.name)}</b><span>${esc(factsOf(r))}</span></button></li>`);
  $('results').innerHTML = rows.join('') + (note ? `<li class="note">${note}</li>` : '');
}

const factsOf = (r) => [r.kind, r.where].filter(Boolean).join(' · ');

/** Go there, and offer to put it on the route. */
function showPlace(r) {
  stopSearch();
  const [[w, s], [e, n]] = r.box ?? [r.at, r.at], size = Math.max(n - s, e - w); // degrees
  if (size > 0.02) map.fit([[w, s], [e, n]]); else map.fly(r.at, 14);
  if (size > 0.3) return; // a region is not a place to start
  map.openPopup(r.at, popup(r.name, [factsOf(r)], planner.state.points.length ? 'Add to route' : 'Start here', () => {
    map.popup?.remove();
    planner.add(r.at, prefs.mode === 'line' ? 'line' : 'route');
  }));
}

$('search').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('query').value.trim();
  if (text) search(text, true);
});

$('query').addEventListener('input', (e) => {
  const text = e.target.value.trim();
  clearTimeout(typing);
  if (text.length < 3) return stopSearch();
  typing = setTimeout(() => search(text), 350);
});

$('search').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' || $('results').hidden) return;
  e.preventDefault();
  const all = [$('query'), ...$('results').querySelectorAll('button')];
  all[all.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
});

$('results').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) showPlace(results[b.dataset.n]);
});
