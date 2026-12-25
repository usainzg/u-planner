// The tabs of the panel, opening it on a phone, and folding the profile.
import { detailsDue, render, renderDetails } from './render.js';
import { map } from './screen.js';
import { showPrefs } from './settings-view.js';
import { $, click, drawer, keep, prefs, toast } from './shared.js';
import { queueWeather } from './weather-view.js';

/** Resolves when what the tab needs has been loaded. */
export function openTab(name) {
  for (const b of document.querySelectorAll('[data-tab]')) {
    b.setAttribute('aria-pressed', b.dataset.tab === name);
    $(`tab-${b.dataset.tab}`).hidden = b.dataset.tab !== name;
  }
  if (name === 'details') { if (detailsDue) renderDetails(); queueWeather(); }
  return showRecorded(name === 'recorded').catch(() => toast('This part could not be loaded. Check your connection.'));
}

/** Loaded when first opened, since most visits do not need it. */
let recorded = null;

async function showRecorded(on) {
  if (!on && !recorded) return;
  recorded ??= import('./recordings-view.js')
    .then((m) => m.recordingsView({ map, toast, showMap: () => drawer(false), pace: ownPace }));
  recorded.catch(() => { recorded = null; });
  (await recorded).show(!$('tab-recorded').hidden);
}

/** What the Recorded tab may read and change of the pace under Plan. */
const ownPace = {
  activity: () => prefs.activity,
  tired: () => prefs.tired[prefs.activity],
  use({ pace, factors }) {
    const { activity } = prefs, before = [prefs.pace[activity], prefs.factors[activity]];
    const set = (p, f) => {
      prefs.pace[activity] = p;
      prefs.factors = { ...prefs.factors, [activity]: f };
      keep(); showPrefs(); render();
    };
    set(pace, factors);
    toast(`Your ${activity === 'run' ? 'trail run' : 'hike'} pace is set. Change it under Plan.`, 'Undo', () => {
      $('toast').hidden = true;
      set(...before);
    });
  },
};

for (const b of document.querySelectorAll('[data-tab]')) b.addEventListener('click', () => openTab(b.dataset.tab));
click('menu', () => drawer(true));
click('close', () => drawer(false));
click('fold', () => { prefs.folded = !prefs.folded; keep(); showPrefs(); });
