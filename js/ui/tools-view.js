// The row of tools below the map, undo and redo, and keyboard shortcuts.
import { save } from './saved-view.js';
import { fit, map, planner } from './screen.js';
import { stopSearch } from './search-view.js';
import { closeSection, section } from './section-view.js';
import { showPrefs } from './settings-view.js';
import { $, click, drawer, keep, prefs, toast } from './shared.js';
import { closeTrail } from './trails-view.js';

export function setMode(mode) {
  if (prefs.mode === mode) return;
  prefs.mode = mode;
  keep(); showPrefs();
  if (mode !== 'trail') closeTrail();
  closeSection();
  $('undo').disabled = !planner.past.length;
  map.toggle('trails', prefs.trails || mode === 'trail'); // the lines to tap
}

// The message about the last change offers to undo it, so it goes once history moves.
// While a variant is drawn, they work on its own taps.
export const undo = () => {
  $('toast').hidden = true;
  if (section?.side?.past.length) section.side.undo(); else planner.undo();
};

const redo = () => {
  $('toast').hidden = true;
  if (section?.side?.future.length) section.side.redo(); else planner.redo();
};

click('undo', undo);
click('redo', redo);
click('reverse', () => planner.reverse());
click('outback', () => planner.outAndBack());
click('loop', () => planner.closeLoop(prefs.mode === 'line' ? 'line' : 'route'));
click('clear', () => { planner.clear(); toast('Route cleared.', 'Undo', () => planner.undo()); });
click('fit', fit);
click('retry', () => planner.retry());
click('straight', () => planner.straighten());

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { stopSearch(); drawer(false); }
  if (!(e.ctrlKey || e.metaKey) || e.target.matches('input, select')) return;
  const k = e.key.toLowerCase();
  if (k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
  if (k === 'y') { e.preventDefault(); redo(); }
  if (k === 's') { e.preventDefault(); save(); }
});

// On a narrow screen the tools run on past the edge, so let them fade there.
const tools = $('tools'), more = () => {
  tools.classList.toggle('more', tools.scrollLeft + tools.clientWidth < tools.scrollWidth - 8);
  tools.classList.toggle('less', tools.scrollLeft > 8);
};

tools.addEventListener('scroll', more, { passive: true });
new ResizeObserver(more).observe(tools);
