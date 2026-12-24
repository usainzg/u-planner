// Plan and Map: activity, pace, route choice, base map and layers.
import { paceText, parsePace } from '../format.js';
import { modelFactors, SLOPE_STEPS } from '../geo.js';
import { BASES, covers } from '../map.js';
import { SLOPES } from '../slope.js';
import { render, renderColours } from './render.js';
import { map, planner } from './screen.js';
import { $, click, keep, prefs, toast } from './shared.js';
import { setMode } from './tools-view.js';

/** Puts every setting on screen. */
export function showPrefs() {
  for (const group of ['mode', 'activity']) {
    for (const b of document.querySelectorAll(`[data-${group}]`)) b.setAttribute('aria-pressed', b.dataset[group] === prefs[group]);
  }
  for (const id of ['trails', 'hills', 'slopes', 'tint', 'turns']) $(id).checked = prefs[id];
  for (const id of ['base', 'by', 'start']) $(id).value = prefs[id];
  $('saved-sort').value = prefs.sort;
  $('loop-km').value = prefs.loop;
  $('slope-key').hidden = !prefs.slopes;
  for (const b of document.querySelectorAll('[data-place]')) b.checked = prefs.places.includes(b.dataset.place);
  showPace();
  document.body.classList.toggle('folded', prefs.folded);
  $('fold').textContent = prefs.folded ? 'Show profile' : 'Hide profile';
  $('fold').setAttribute('aria-expanded', !prefs.folded);
}

function showPace() {
  const { activity } = prefs, flat = prefs.pace[activity], own = prefs.factors[activity];
  $('pace').value = paceText(flat);
  (own ?? modelFactors(activity, flat)).forEach((factor, i) => {
    document.querySelector(`[data-slope="${SLOPE_STEPS[i]}"]`).value = paceText(factor * flat);
  });
  $('tired').value = prefs.tired[activity];
  $('slope-reset').disabled = !own;
  $('slope-state').textContent = own ? 'yours' : 'standard';
}

for (const b of document.querySelectorAll('[data-mode]')) b.addEventListener('click', () => setMode(b.dataset.mode));

for (const b of document.querySelectorAll('[data-activity]')) {
  b.addEventListener('click', () => {
    if (prefs.activity === b.dataset.activity) return;
    prefs.activity = b.dataset.activity;
    keep(); showPrefs(); render();
  });
}

$('pace').addEventListener('change', (e) => {
  const pace = parsePace(e.target.value);
  if (pace) { prefs.pace[prefs.activity] = pace; keep(); render(); }
  else toast('Enter a pace between 2:00 and 60:00 per km, such as 6:30.');
  showPrefs();
});

$('slope-pace').addEventListener('change', (e) => {
  const flat = prefs.pace[prefs.activity], pace = parsePace(e.target.value);
  if (pace) {
    const factors = [...(prefs.factors[prefs.activity] ?? modelFactors(prefs.activity, flat))];
    factors[SLOPE_STEPS.indexOf(Number(e.target.dataset.slope))] = pace / flat;
    prefs.factors = { ...prefs.factors, [prefs.activity]: factors };
    keep(); render();
  } else toast('Enter a pace between 2:00 and 60:00 per km, such as 12:30.');
  showPrefs();
});

$('tired').addEventListener('change', (e) => {
  const percent = Math.min(100, Math.max(0, Math.round(Number(e.target.value)) || 0));
  prefs.tired = { ...prefs.tired, [prefs.activity]: percent };
  keep(); showPrefs(); render();
});

click('slope-reset', () => {
  prefs.factors = { ...prefs.factors, [prefs.activity]: undefined };
  keep(); showPrefs(); render();
});

$('routing').addEventListener('change', (e) => planner.setRouting({ profile: e.target.value }));
$('sac').addEventListener('change', (e) => planner.setRouting({ maxSac: Number(e.target.value) }));

/** Regional maps are blank elsewhere, so say why. */
export function checkBase() {
  const outside = !covers(prefs.base, map.center());
  if (outside && $('base-note').hidden) toast(`This map only covers ${BASES[prefs.base].area}.`, 'Use Outdoor', () => setBase('outdoor'));
  $('base-note').hidden = !outside;
  $('base-note').textContent = outside ? `This map only covers ${BASES[prefs.base].area}.` : '';
}

export function setBase(base) {
  prefs.base = base;
  keep(); showPrefs();
  map.setBase(base);
  checkBase();
}
$('base').addEventListener('change', (e) => setBase(e.target.value));
for (const id of ['trails', 'hills', 'slopes']) {
  $(id).addEventListener('change', (e) => {
    prefs[id] = e.target.checked;
    keep();
    map.toggle(id, prefs[id] || (id === 'trails' && prefs.mode === 'trail')); // that tool needs them
    $('slope-key').hidden = !prefs.slopes;
  });
}
$('slope-key').insertAdjacentHTML('afterbegin',
  SLOPES.map((s) => `<span><i style="background:rgb(${s.rgb})"></i>${s.label}</span>`).join(''));
$('tint').addEventListener('change', (e) => { prefs.tint = e.target.checked; keep(); renderColours(); });
$('turns').addEventListener('change', (e) => { prefs.turns = e.target.checked; keep(); });
$('by').addEventListener('change', (e) => { prefs.by = e.target.value; keep(); render(); });
