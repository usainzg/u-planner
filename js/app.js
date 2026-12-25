// Starts the app: connects the parts and opens the last route.
import { sweep } from './offline.js';
import { loadDraft } from './store.js';
import { hold } from './ui/compare-view.js';
import { offerSavedMap, renderMaps } from './ui/offline-view.js';
import { queueDraft, render, stopDraft } from './ui/render.js';
import { markSaved, renderSave, renderSaved } from './ui/saved-view.js';
import { planner } from './ui/screen.js';
import { section } from './ui/section-view.js';
import { showPrefs } from './ui/settings-view.js';
import { openLink } from './ui/share-view.js';
import { $, toast } from './ui/shared.js';
// These only have to be loaded: each one listens to its own buttons.
import './ui/breakdown-view.js';
import './ui/days-view.js';
import './ui/drop-view.js';
import './ui/files-view.js';
import './ui/loops-view.js';
import './ui/places-view.js';
import './ui/position-view.js';
import './ui/search-view.js';
import './ui/stops-view.js';
import './ui/tabs-view.js';
import './ui/timing-view.js';
import './ui/tools-view.js';
import './ui/trails-view.js';
import './ui/variants-view.js';
import './ui/weather-view.js';

planner.addEventListener('change', render);

planner.addEventListener('rename', () => {
  if (section?.state) section.state = planner.state; // a new name does not move the section
  if (document.activeElement !== $('name')) $('name').value = planner.state.name;
  renderSave();
  queueDraft();
});

showPrefs();
render();
renderSaved();
stopDraft(); // keep the stored draft until it has been read

loadDraft().catch(() => null).then(async (draft) => {
  if (draft?.held) hold(draft.held);
  if (draft?.points.length && !planner.state.points.length) {
    planner.open(draft);
    planner.past = [];
    if (draft.saved) markSaved();
    render();
  }
  sweep()?.catch(() => {});
  await renderMaps();
  offerSavedMap();
  await openLink(); // after the draft, so Undo brings the draft back
});

window.addEventListener('hashchange', openLink);

if ('serviceWorker' in navigator && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data === 'updated') toast('A new version is ready.', 'Reload', () => location.reload());
  });
}
