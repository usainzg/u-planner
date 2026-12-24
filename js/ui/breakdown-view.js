// Details: surface, difficulty, climbs and splits.
import { SAC, SURFACES } from '../colours.js';
import { duration, km, metres } from '../format.js';
import { bounds, climbs, splits } from '../geo.js';
import { analysis } from './render.js';
import { map } from './screen.js';
import { $, drawer } from './shared.js';
import { showStretch } from './stretch-view.js';

export function renderBreakdown(legs) {
  $('details').hidden = !analysis;
  $('no-details').hidden = !!analysis;
  if (!analysis) return;
  renderSurface(addUp(legs, 'surface'));
  renderDifficulty(addUp(legs, 'sac'));
  renderClimbs();
  renderSplits();
}

/** Metres of each surface or grade over all legs. */
function addUp(legs, kind) {
  const all = {};
  for (const l of legs) for (const [k, v] of Object.entries(l.info[kind])) all[k] = (all[k] ?? 0) + v;
  return all;
}

function renderSurface(surface) {
  const known = Object.values(surface).reduce((a, b) => a + b, 0);
  surface.unknown = (surface.unknown ?? 0) + Math.max(0, analysis.distance - known);
  const rows = Object.entries(SURFACES).map(([key, [name, colour]]) => ({ name, colour, m: surface[key] }))
    .filter((r) => r.m > analysis.distance * 0.005);
  const total = rows.reduce((t, r) => t + r.m, 0);
  const bar = rows.map((r) => `<i style="flex:${r.m};background:${r.colour}"></i>`).join('');
  const list = rows.map((r) => `<li><i style="background:${r.colour}"></i>${r.name}<b>${km(r.m)} km</b>`
    + `<span>${Math.round((r.m / total) * 100)}%</span></li>`).join('');
  $('surface').innerHTML = `<div class="bar">${bar}</div>
    <ul>${list}</ul>`;
}

function renderDifficulty(grades) {
  const rows = Object.entries(grades).sort()
    .map(([grade, m]) => `<li><b class="grade">${grade}</b>${SAC[grade][0]}<b>${km(m)} km</b></li>`);
  $('sac-list').innerHTML = rows.length ? `<ul>${rows.join('')}</ul>` : '<p class="note">No graded trail on this route.</p>';
}

function renderSplits() {
  const height = (m) => (analysis.hasElevation ? metres(m) : '–');
  $('splits').innerHTML = splits(analysis).map((s) => `<tr><td>${km(s.end)}</td><td>${height(s.up)}</td>`
    + `<td>${height(s.down)}</td><td>${duration(s.time)}</td></tr>`).join('');
}

let climbList = [];

function renderClimbs() {
  climbList = analysis?.hasElevation ? climbs(analysis) : [];
  $('climbs').innerHTML = climbList.map((c, i) => `<li><button data-climb="${i}">
      <b>${metres(c.gain)} m up in ${km(c.length)} km</b>`
      + `<span>From ${km(c.from)} km · ${Math.round(c.grade)}% average · ${duration(c.time)}</span></button></li>`).join('')
    || '<li class="note">No climbs of 50 m or more.</li>';
}

export function showClimb(c) {
  showStretch(c.start, c.end);
  map.fit(bounds(analysis.samples.slice(c.start, c.end + 1).map((s) => [s.lng, s.lat])));
  drawer(false);
}

$('climbs').addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (button) showClimb(climbList[button.dataset.climb]);
});
