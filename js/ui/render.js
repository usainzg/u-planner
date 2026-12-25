// Brings the whole screen up to date after a change. Start here to follow what happens after a tap.
import { legend } from '../colours.js';
import { daysOf } from '../days.js';
import { duration, km, metres } from '../format.js';
import { darkParts, tagSamples } from '../geo.js';
import { aimFor } from '../stages.js';
import { saveDraft } from '../store.js';
import { renderBreakdown } from './breakdown-view.js';
import { held, renderCompare } from './compare-view.js';
import { renderDays } from './days-view.js';
import { measure } from './measure.js';
import { clearPlaces, queuePlaces, renderPins } from './places-view.js';
import { forgetProgress, renderHere } from './position-view.js';
import { map, planner, profile } from './screen.js';
import { isSaved, renderSave } from './saved-view.js';
import { renderSection, section } from './section-view.js';
import { $, prefs, PRESS } from './shared.js';
import { locateStops, renderStops } from './stops-view.js';
import { renderStages } from './stages-view.js';
import { renderTiming, startDate, timeAt, totalTime } from './timing-view.js';
import { renderVariants } from './variants-view.js';
import { queueWeather } from './weather-view.js';

// What the last render() worked out. Other files read these; only render() changes them.
export let analysis = null; // the figures and samples of the route, see analyse() in geo.js
export let stops = []; // in route order, see locateStops()
export let days = []; // one entry per day, empty for a route of one day
export let dark = []; // parts between sunset and sunrise, see darkParts()

/** Runs after every change of the route or of a setting that affects it. */
export function render() {
  const { state } = planner;
  const legs = planner.legs();
  const ok = legs.length > 0 && legs.every((l) => l.status === 'ok');

  // Work out the figures first: everything below reads them.
  map.show(state.points, legs);
  analysis = measure(planner.coords(), state.stops);
  if (analysis) tagSamples(analysis.samples, legs);
  stops = locateStops(state.stops);
  if (state.target && analysis && aimFor(analysis, stops, state.target)) stops = locateStops(state.stops); // now at other times
  days = analysis ? daysOf(analysis, stops, totalTime()) : [];
  const start = startDate().getTime();
  dark = analysis ? darkParts(analysis.samples, (s) => start + timeAt(s) * 1000) : [];
  forgetProgress();

  // Below and on the map
  renderStats();
  renderColours();
  renderProfile();
  renderHere();
  map.mark(null);
  renderVariants();
  renderSection();

  // The panel, and what comes from services
  detailsDue = true;
  if (!$('tab-details').hidden) renderDetails();
  queueWeather();
  if (ok) queuePlaces(); else if (!legs.length) clearPlaces();
  renderPins();

  renderControls(ok);
  renderStatus(legs);
  queueDraft();
}

function renderProfile() {
  const { points } = planner.state;
  let message = 'No elevation data for this route.';
  if (!points.length) message = `${PRESS} the map to place your start.`;
  else if (points.length === 1) message = `${PRESS} again to add the next point.`;
  else if (planner.busy) message = 'Finding the trail…';
  const marks = stops.filter((s) => s.at).map((s) => ({ d: s.at.d, n: s.n, night: s.night, name: s.name }));
  profile.set(analysis, { by: prefs.by, stops: marks, dark, message });
}

/** Buttons that only work with a finished route, and fields that follow it. */
function renderControls(ok) {
  const { state } = planner;
  if (document.activeElement !== $('name')) $('name').value = state.name;
  $('undo').disabled = !planner.past.length && !section?.side?.past.length;
  $('redo').hidden = !planner.future.length;
  $('clear').disabled = !state.points.length;
  $('loop').disabled = state.points.length < 2;
  for (const id of ['reverse', 'outback', 'export', 'share']) $(id).disabled = !ok;
  renderSave();
  $('poster').disabled = !ok || !analysis?.hasElevation;
  $('fit').disabled = !state.points.length;
  $('routing').value = state.profile;
  $('sac').value = state.maxSac;
}

/** The box that says the trail is being looked for, or was not found. */
function renderStatus(legs) {
  const bad = legs.findIndex((l) => l.status === 'failed');
  const drawn = legs.some((l) => l.status === 'pending' && l.coords.length > 2);
  $('status').hidden = !planner.busy && bad < 0;
  $('status').classList.toggle('error', bad >= 0);
  $('retry').hidden = $('straight').hidden = bad < 0;
  if (bad >= 0) $('status-text').textContent = `Points ${bad + 1} and ${bad + 2}: ${legs[bad].error} Totals are incomplete.`;
  else $('status-text').textContent = drawn ? 'Checking for a better trail…' : 'Finding the trail…';
}

function renderStats() {
  const a = analysis, e = a?.hasElevation;
  $('distance').textContent = a ? km(a.distance) : '0.0';
  $('ascent').textContent = e ? metres(a.ascent) : '–';
  $('descent').textContent = e ? metres(a.descent) : '–';
  $('highest').textContent = e ? metres(a.max) : '–';
  $('lowest').textContent = e ? metres(a.min) : '–';
  $('time-name').textContent = a?.usual ? 'Moving time' : 'Est. time';
  $('time').textContent = a ? duration(a.time) : '–';
}

export function renderColours() {
  $('legend').innerHTML = legend(prefs.by);
  map.tint(prefs.tint && planner.ready ? analysis : null, prefs.by);
}

/** The Details tab is only filled in while someone can see it. */
export let detailsDue = true;

export function renderDetails() {
  detailsDue = false;
  renderBreakdown(planner.legs());
  renderTiming();
  renderStages();
  renderDays();
  renderStops();
  renderCompare();
}

let draftTimer;

/** Keeps the route as it is, saved or not, for the next visit. */
export function queueDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    saveDraft({ ...planner.state, legs: planner.savedLegs(), held, saved: isSaved() }).catch(() => {});
  }, 400);
}

export function stopDraft() { clearTimeout(draftTimer); }
