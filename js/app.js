import { Planner, geometry, pointsFromTrack } from './planner.js';
import { BASES, RouteMap, covers } from './map.js';
import { fromBackup, newer, pick, toBackup } from './backup.js';
import { deleteMap, listMaps, saveMap, sweep } from './offline.js';
import { Profile } from './profile.js';
import { SAC, SURFACES, legend } from './colours.js';
import { addresses, coordinates, merge, suggest } from './search.js';
import { KINDS, dryStretch, placesAlong } from './places.js';
import { SLOPES } from './slope.js';
import { agreement, compass, describe, forecast, hazards, otherForecasts, outing, spotsAlong, weatherAt } from './weather.js';
import { routeLoop } from './router.js';
import { SLOPE_STEPS, analyse, bounds, climbs, climb, cumulative, dist, modelFactors, nearest, onLine, progress, splits, sunTimes, tagSamples, tire } from './geo.js';
import { withElevation } from './elevation.js';
import { between, isLoop, trail, trailsAt } from './trails.js';
import { STOP_TYPES, fromGpx, stopType, toGpx } from './gpx.js';
import { routeTurns } from './turns.js';
import { chooseNights, cutLine, daysOf, schedule } from './days.js';
import { lineOf, locate } from './variants.js';
import { deleteRoute, listRoutes, loadDraft, saveDraft, saveRoute } from './store.js';
import { fromLink, speedsFromLink, toLink } from './share.js';
import { duration, km, metres, paceText, parsePace } from './format.js';

const $ = (id) => document.getElementById(id);
const PRESS = matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click';
const plural = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
const esc = (s) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---- preferences ----
const prefs = {
  sort: 'newest',
  activity: 'run', pace: { run: 390, hike: 800 }, factors: {}, tired: { run: 0, hike: 0 }, mode: 'route', base: 'outdoor', trails: false, hills: false, slopes: false, folded: false,
  by: 'gradient', tint: false, turns: true, places: [], loop: 10, start: '08:00',
  view: { center: [-2.55, 43.05], zoom: 8.3 }, // the Basque Country
};
try { Object.assign(prefs, JSON.parse(localStorage.getItem('u-planner') ?? '{}')); } catch { /* use defaults */ }
if (!BASES[prefs.base]) prefs.base = 'outdoor';
if (['stop', 'trail', 'part'].includes(prefs.mode)) prefs.mode = 'route';
const keep = () => localStorage.setItem('u-planner', JSON.stringify(prefs));

// ---- messages ----
let toastTimer;
function toast(text, action, run) {
  clearTimeout(toastTimer);
  $('toast').replaceChildren(text);
  if (action) {
    const b = document.createElement('button');
    b.textContent = action;
    b.onclick = () => { $('toast').hidden = true; run(); };
    $('toast').append(b);
  }
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, action ? 8000 : 5000);
}

// ---- planner and views ----
if (!document.createElement('canvas').getContext('webgl2')) {
  $('map').innerHTML = '<p class="empty">This browser cannot use the graphics card right now, and the map needs it (WebGL2).<br><br>If the map worked before, restart the computer: a graphics driver update is often waiting for that. Otherwise, turn on hardware or graphics acceleration in the browser settings, or try another browser. Your saved routes are safe.</p>';
  throw new Error('WebGL2 is not available');
}
const planner = new Planner();
const map = new RouteMap($('map'), {
  ...prefs,
  on: {
    add: (p) => (prefs.mode === 'trail' ? tapTrail(p) : prefs.mode === 'part' ? tapSection(p) : prefs.mode === 'stop' ? addStop({ lng: p[0], lat: p[1] }) : planner.add(p, prefs.mode)),
    hover: (p) => profile.select(p && analysis ? nearest(analysis.samples, p).index : null),
    insert: (leg, p) => planner.insert(leg, p),
    variant: showVariant,
    move: (i, p) => planner.move(i, p),
    // While picking a section, a point is a place on the route like any other.
    remove: (i) => (prefs.mode === 'part' ? tapSection([planner.state.points[i].lng, planner.state.points[i].lat]) : planner.remove(i)),
    view: (view) => { prefs.view = view; keep(); checkBase(); },
    message: toast,
    position: (p) => { here = p && { ...p, at: Date.now() }; if (!p) lastIndex = null; renderHere(); },
  },
});
const profile = new Profile($('profile'), (pos) => map.highlight(pos), (index) => { if (prefs.mode === 'part') pickSection(index); });

let analysis = null;
let saved = [];
let places = [];
let climbList = [];
let stops = [];
let days = []; // one entry per day, empty for a route of one day
let draftTimer;
let here = null; // the user's own position while tracking
let lastIndex = null;

const fresh = (coords) => analyse(coords, prefs.activity, prefs.pace[prefs.activity], prefs.factors[prefs.activity]);
/** Everything about a line, with times that allow for getting tired. Its nights are among `list`. */
function measure(coords, list = []) {
  const a = fresh(coords), percent = prefs.tired[prefs.activity];
  if (a && percent) a.time = tire(a.samples, percent, list.filter((s) => s.night).map((s) => reach(a, s)).filter((hit) => splitsDay(a, hit)).map((hit) => hit.index));
  return a;
}
/** Where a stop is reached: { index, off }, or null when it is too far away. */
function reach(a, stop) {
  const hit = nearest(a.samples, [stop.lng, stop.lat]);
  return hit.off <= 500 ? hit : null;
}
/** A night at the very start or end does not split anything. */
const splitsDay = (a, hit) => !!hit && a.samples[hit.index].d > 50 && a.samples[hit.index].d < a.distance - 50;

function render() {
  const { state } = planner;
  const legs = planner.legs();
  const ok = legs.length > 0 && legs.every((l) => l.status === 'ok');
  map.show(state.points, legs);
  analysis = measure(planner.coords(), state.stops);
  if (analysis) tagSamples(analysis.samples, legs);
  stops = locateStops(state.stops);
  days = analysis ? daysOf(analysis, stops, totalTime()) : [];
  lastIndex = null;
  renderStats();
  renderColours();
  profile.set(analysis, {
    by: prefs.by, stops: stops.filter((s) => s.at).map((s) => ({ d: s.at.d, n: s.n, night: s.night })), message: !state.points.length ? `${PRESS} the map to place your start.`
    : state.points.length === 1 ? `${PRESS} again to add the next point.`
    : planner.busy ? 'Finding the trail…' : 'No elevation data for this route.',
  });
  renderHere();
  map.mark(null);
  renderVariants();
  renderSection();
  detailsDue = true;
  if (!$('tab-details').hidden) renderDetails();
  queueWeather();
  if (ok) queuePlaces(); else if (!legs.length) { placesRun++; places = []; $('places-note').textContent = ''; renderPlaces(); }
  renderPins();

  if (document.activeElement !== $('name')) $('name').value = state.name;
  $('undo').disabled = !planner.past.length && !section?.side?.past.length;
  $('redo').hidden = !planner.future.length;
  $('clear').disabled = !state.points.length;
  $('loop').disabled = state.points.length < 2;
  for (const id of ['reverse', 'outback', 'export', 'save', 'share']) $(id).disabled = !ok;
  $('poster').disabled = !ok || !analysis?.hasElevation;
  $('fit').disabled = !state.points.length;
  $('routing').value = state.profile;
  $('sac').value = state.maxSac;

  const bad = legs.findIndex((l) => l.status === 'failed');
  $('status').hidden = !planner.busy && bad < 0;
  $('status').classList.toggle('error', bad >= 0);
  $('retry').hidden = $('straight').hidden = bad < 0;
  $('status-text').textContent = bad >= 0
    ? `Points ${bad + 1} and ${bad + 2}: ${legs[bad].error} Totals are incomplete.`
    : legs.some((l) => l.status === 'pending' && l.coords.length > 2) ? 'Checking for a better trail…' : 'Finding the trail…';

  queueDraft();
}
function queueDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    saveDraft({ ...planner.state, legs: planner.savedLegs(), held }).catch(() => {});
  }, 400);
}
/** The Details tab is only filled in while someone can see it. */
let detailsDue = true;
function renderDetails() {
  detailsDue = false;
  renderBreakdown(planner.legs());
  renderTiming();
  renderDays();
  renderStops();
  renderCompare();
}

function renderStats() {
  const a = analysis, e = a?.hasElevation;
  $('distance').textContent = a ? km(a.distance) : '0.0';
  $('ascent').textContent = e ? metres(a.ascent) : '–';
  $('descent').textContent = e ? metres(a.descent) : '–';
  $('highest').textContent = e ? metres(a.max) : '–';
  $('lowest').textContent = e ? metres(a.min) : '–';
  $('time').textContent = a ? duration(a.time) : '–';
}


function renderBreakdown(legs) {
  $('details').hidden = !analysis;
  $('no-details').hidden = !!analysis;
  if (!analysis) return;
  const sum = (kind) => legs.reduce((all, l) => {
    for (const [k, v] of Object.entries(l.info[kind])) all[k] = (all[k] ?? 0) + v;
    return all;
  }, {});
  const surface = sum('surface');
  const known = Object.values(surface).reduce((a, b) => a + b, 0);
  surface.unknown = (surface.unknown ?? 0) + Math.max(0, analysis.distance - known);
  const rows = Object.entries(SURFACES).map(([k, v]) => [k, ...v]).filter(([k]) => surface[k] > analysis.distance * 0.005);
  const total = rows.reduce((t, [k]) => t + surface[k], 0);
  $('surface').innerHTML = `<div class="bar">${rows.map(([k, , c]) => `<i style="flex:${surface[k]};background:${c}"></i>`).join('')}</div>
    <ul>${rows.map(([k, n, c]) => `<li><i style="background:${c}"></i>${n}<b>${km(surface[k])} km</b><span>${Math.round((surface[k] / total) * 100)}%</span></li>`).join('')}</ul>`;
  const sac = Object.entries(sum('sac')).sort();
  $('sac-list').innerHTML = sac.length
    ? `<ul>${sac.map(([g, m]) => `<li><b class="grade">${g}</b>${SAC[g][0]}<b>${km(m)} km</b></li>`).join('')}</ul>`
    : '<p class="note">No graded trail on this route.</p>';
  renderClimbs();
  $('splits').innerHTML = splits(analysis).map((s) =>
    `<tr><td>${km(s.end)}</td><td>${analysis.hasElevation ? metres(s.up) : '–'}</td><td>${analysis.hasElevation ? metres(s.down) : '–'}</td><td>${duration(s.time)}</td></tr>`).join('');
}

// ---- colours ----
function renderColours() {
  $('legend').innerHTML = legend(prefs.by);
  map.tint(prefs.tint && planner.ready ? analysis : null, prefs.by);
}

// ---- timing and daylight ----
const hours = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit' });
const clock = (d) => hours.format(d);
const startDate = () => new Date(`${$('date').value || isoDay(new Date())}T${prefs.start}`);
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function arrival(seconds) {
  const start = startDate(), at = new Date(start.getTime() + seconds * 1000);
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(start).setHours(0, 0, 0, 0)) / 864e5);
  return clock(at) + (days ? ` +${days} d` : '');
}
/** Seconds from the start until a sample is reached, with earlier breaks and detours. */
const timeAt = (sample) => stops.reduce((t, s) => t + (s.at && s.at.d < sample.d ? s.pause : 0), sample.time);
/** The same for a stop itself, which may lie off the route. */
const timeAtStop = (s) => s.arrive;
/** Stops at the very end still add their break to the day. */
const totalTime = () => stops.reduce((t, s) => t + (s.at ? s.pause : 0), analysis.time);
function renderTiming() {
  if (!analysis) return;
  const total = totalTime(), extra = stops.reduce((t, s) => t + (s.at ? (s.night ? s.walk : s.pause) : 0), 0);
  const start = startDate(), end = new Date(start.getTime() + total * 1000);
  const { lat, lng } = analysis.samples[0];
  const sun = sunTimes(start, lat, lng);
  const gap = (ms) => duration(Math.abs(ms) / 1000);
  const notes = [];
  if (!days.length) { // otherwise each day has its own
    if (sun && start < sun.sunrise) notes.push(`You start ${gap(sun.sunrise - start)} before sunrise.`);
    if (sun && end > sun.sunset) notes.push(start > sun.sunset ? 'You start after sunset.' : `You finish ${gap(end - sun.sunset)} after sunset.`);
  }
  $('timing').innerHTML = `<ul><li>Start<b>${clock(start)}</b></li>${extra >= 30 ? `<li>Moving<b>${duration(analysis.time)}</b></li><li>Breaks and detours<b>${duration(extra)}</b></li>` : ''}<li>Finish${extra >= 30 ? '' : ', without breaks'}<b>${arrival(total)}</b></li>
    <li>Daylight<b>${sun ? `${clock(sun.sunrise)}–${clock(sun.sunset)}` : 'No sunrise or sunset'}</b></li></ul>
    ${notes.length ? `<p class="warn">${notes.join(' ')} Bring a headlamp.</p>` : ''}`;
}

// ---- days ----
const dayText = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
function renderDays() {
  const when = (t) => new Date(startDate().getTime() + t * 1000);
  $('days').innerHTML = days.map((d, i) => {
    const [start, end] = [when(d.start), when(d.finish)], at = analysis.samples[d.to];
    const sun = sunTimes(start, at.lat, at.lng);
    const notes = [sun && start < sun.sunrise && 'Starts before sunrise.', sun && end > sun.sunset && 'Ends after sunset.'].filter(Boolean);
    const climbed = d.hasElevation ? `${metres(d.up)} m up · ${metres(d.down)} m down · ` : '';
    return `<li><button class="open" data-day="${i}"><b>Day ${d.n} · ${km(d.distance)} km</b><span>${esc(d.names.join(' → '))}</span>
      <span>${climbed}${duration(d.moving)}</span><span>${dayText.format(start)}, ${clock(start)}–${clock(end)}</span></button>
      <button data-day-gpx="${i}" aria-label="Export day ${d.n} as GPX">GPX</button>${notes.length ? `<p class="warn">${notes.join(' ')} Bring a headlamp.</p>` : ''}</li>`;
  }).join('');
}
async function suggestNights() {
  const count = Math.min(14, Math.max(1, Math.round(Number($('day-count').value)) || 1));
  $('day-count').value = count;
  const before = planner.state, { samples } = fresh(planner.coords());
  // Earlier suggestions go; the user's own stops stay, without the night.
  const kept = before.stops.filter((s) => !s.auto).map(({ night, ...s }) => s);
  if (count === 1) { planner.commit({ stops: kept }); return; }
  $('day-split').disabled = true;
  $('day-split').textContent = 'Looking for places…';
  let places = [], failed = false;
  try { ({ places } = await placesAlong(samples, ['sleep'], 500)); } catch { failed = true; }
  $('day-split').disabled = false;
  $('day-split').textContent = 'Suggest nights';
  if (planner.state !== before) { toast('The route changed meanwhile. Try again.'); return; }
  const nights = chooseNights(samples, places, count);
  const found = nights.filter((n) => n.place).length;
  for (const [i, { place: p, index }] of nights.entries()) {
    const own = p && kept.find((s) => s.place === p.id);
    if (own) own.night = true;
    else {
      kept.push({
        ...(p ? { lng: p.lng, lat: p.lat, name: p.name.slice(0, 60), place: p.id } : { lng: samples[index].lng, lat: samples[index].lat, name: `Night ${i + 1}` }),
        type: p?.type === 'camp_site' || !p ? 'Camp' : 'Lodging', night: true, auto: true, kind: 'stop', id: crypto.randomUUID(),
      });
    }
  }
  planner.commit({ stops: kept });
  toast(failed ? 'The places service is not responding, so the route is split evenly.'
    : found === nights.length ? `Split into ${count} days, with a place to sleep each night.`
    : `Split into ${count} days. No place to sleep found near ${plural(nights.length - found, 'night')}.`, 'Undo', undo);
}

// ---- position on the route ----
function renderHere() {
  const box = $('here');
  if (!here || !analysis || !planner.ready) { box.hidden = true; profile.locate(null); return; }
  const { samples } = analysis;
  const p = progress(samples, here.pos, lastIndex);
  const stray = p.off > Math.max(50, here.accuracy * 1.5);
  const far = p.off > 2000;
  if (!stray) lastIndex = p.index;
  const s = samples[p.index], end = samples.at(-1);
  const night = stops.find((x) => x.night && x.at.d > s.d + 20); // on a longer trip, count to tonight's bed
  const goal = night ? { d: night.at.d, index: night.index, time: night.arrive } : { d: end.d, index: samples.length - 1, time: totalTime() };
  const up = climb(samples.slice(p.index, goal.index + 1).map((x) => x.ele)).up;
  const day = days.findLast((x) => x.from <= p.index);
  const next = stops.find((x) => x.at && x.at.d > s.d + 20);
  box.hidden = false;
  box.classList.toggle('stray', stray);
  const lines = far ? [`<b>You are ${km(p.off)} km from this route</b>`] : [
    stray ? `<b>${metres(p.off)} m off the route</b>` : `<b>${km(goal.d - s.d)} km ${night ? `to ${esc(night.name)}` : 'left'}</b> · ${metres(up)} m to climb · ${duration(goal.time - timeAt(s))}`,
    `${day ? `Day ${day.n} of ${days.length} · ` : ''}${km(s.d)} km done${next && next !== night ? ` · ${esc(next.name)} in ${km(next.at.d - s.d)} km, ${duration(timeAtStop(next) - timeAt(s))}` : ''}`,
  ];
  const age = Date.now() - here.at;
  if (age > 60000) lines.push(`Position from ${duration(age / 1000)} ago`);
  box.innerHTML = lines.map((l) => `<div>${l}</div>`).join('');
  profile.locate(far ? null : s);
}
setInterval(() => { if (here) renderHere(); }, 30000);

// ---- weather ----
let weatherTimer, weatherRun = 0;
function queueWeather() {
  clearTimeout(weatherTimer);
  const run = ++weatherRun;
  if (!planner.ready || !analysis?.hasElevation || $('tab-details').hidden) return;
  weatherTimer = setTimeout(async () => {
    const { samples } = analysis;
    const high = samples.reduce((a, b) => (b.ele > a.ele ? b : a));
    const named = [
      { name: 'Start', at: samples[0], t: 0 },
      ...stops.filter((s) => s.at).slice(0, 10).map((s) => ({ name: s.name, at: s.at, t: timeAtStop(s) })),
      { name: 'Finish', at: samples.at(-1), t: totalTime() },
    ];
    if (named.every((s) => Math.abs(s.at.d - high.d) > 200)) named.push({ name: 'Highest point', at: high, t: timeAt(high) });
    const spots = spotsAlong(samples, named, timeAt).map((s) => ({ ...s, name: s.name ?? `${km(s.at.d)} km`, plain: !s.name }));
    if (!$('weather').children.length) $('weather').innerHTML = '<p class="note">Loading the forecast…</p>';
    try {
      const places = spots.map((s) => s.at), { data, at } = await forecast(places);
      if (run !== weatherRun) return;
      renderWeather(spots, data, at);
      const others = await otherForecasts(places).catch(() => []); // the main one is good without them
      if (run === weatherRun) renderAgreement(spots, [data, ...others]);
    } catch {
      if (run === weatherRun) $('weather').innerHTML = '<p class="note">The forecast is not responding. Change the start time or reopen this tab to retry.</p>';
    }
  }, 700);
}
const degrees = (t) => `${Math.round(t)}°`.replace('-', '−').replace('−0°', '0°');
const wet = (mm) => (mm < 0.05 ? '0' : mm < 10 ? mm.toFixed(1) : String(Math.round(mm)));
const HEAD = '<th>mm</th><th>Gusts</th></tr></thead>';
function renderWeather(spots, data, at) {
  const start = startDate(), entries = spots.map((s, i) => ({ ...s, w: weatherAt(data[i], new Date(start.getTime() + s.t * 1000)) }));
  const open = [...$('weather').querySelectorAll('details[open]')].map((d) => d.dataset.k);
  const none = entries.every((e) => !e.w), warn = hazards(entries), sum = outing(data, spots, start);
  const row = (e) => `<tr><td><b>${esc(e.name)}</b>${e.plain ? '' : ` ${km(e.at.d)} km`}<span>${arrival(e.t)} · ${metres(e.at.ele)} m</span>${e.w ? `<span>${describe(e.w.code)}</span>` : ''}</td>${e.w
    ? `<td><b>${degrees(e.w.temp)}</b><span>${e.w.feels === null ? '' : degrees(e.w.feels)}</span></td><td><b>${wet(e.w.rain)}</b><span>${e.w.chance === null ? '' : `${e.w.chance}%`}</span></td><td><b>${Math.round(e.w.gusts)}</b><span>${e.w.from === null ? '' : compass(e.w.from)}</span></td>`
    : '<td colspan="3"><span>Beyond the forecast</span></td>'}</tr>`;
  // The same route on other days, and at other times of the day.
  const line = (when, label, now, pick) => {
    const o = outing(data, spots, when);
    return `<tr${now ? ' class="now"' : ''}><td><button ${pick}${now ? ' aria-current="true"' : ''}>${label}</button><span>${o ? (o.storm ? 'Thunderstorm' : describe(o.code)) : 'Beyond the forecast'}</span></td>${o
      ? `<td>${degrees(o.low)} to ${degrees(o.high)}</td><td>${wet(o.rain)}</td><td>${Math.round(o.gusts)}</td>` : '<td colspan="3"></td>'}</tr>`;
  };
  const today = new Date(), day = (n) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + n, start.getHours(), start.getMinutes());
  const days = Array.from({ length: 8 }, (_, n) => day(n)).filter((d) => d > today || isoDay(d) === $('date').value);
  const own = prefs.start, times = [...new Set(['05:00', '07:00', '09:00', '11:00', '13:00', '15:00', own])].sort();
  const at2 = (time) => { const [h, m] = time.split(':'); return new Date(start.getFullYear(), start.getMonth(), start.getDate(), h, m); };
  const block = (k, title, rows) => `<details data-k="${k}"${open.includes(k) ? ' open' : ''}><summary>${title}</summary><table><thead><tr><th></th><th>°</th>${HEAD}<tbody>${rows}</tbody></table></details>`;
  $('weather').innerHTML = `${none ? '<p class="note">No forecast for this start time. Forecasts cover today and about the next two weeks.</p>' : ''}
    ${warn.length ? `<p class="warn">${warn.map(esc).join('<br>')}</p>` : ''}
    ${sum ? `<p>${degrees(sum.low)} to ${degrees(sum.high)} · ${wet(sum.rain)} mm in all · gusts up to ${Math.round(sum.gusts)} km/h</p>` : ''}
    <p id="weather-sure" class="note" hidden></p>
    ${none ? '' : `<table><thead><tr><th></th><th>°</th>${HEAD}<tbody>${entries.map(row).join('')}</tbody></table>
    <p class="note">Below each figure: feels like, chance of rain or snow, and where the wind comes from. Rain is per hour, gusts are in km/h.</p>`}
    ${block('days', 'Compare days', days.map((d) => line(d, dayText.format(d), isoDay(d) === $('date').value, `data-date="${isoDay(d)}"`)).join(''))}
    ${block('times', 'Compare start times', times.map((t) => line(at2(t), clock(at2(t)), t === own, `data-start="${t}"`)).join(''))}
    <p class="note">Asked at ${clock(new Date(at))}.</p>`;
}
function renderAgreement(spots, services) {
  const a = agreement(services.map((data) => outing(data, spots, startDate()))), box = $('weather-sure');
  if (!a || !box) return;
  const span = ([low, high], show) => (show(low) === show(high) ? show(low) : `${show(low)}–${show(high)}`);
  box.hidden = false;
  box.textContent = `${a.differ ? 'Forecasts differ, so look again closer to the day' : 'Forecasts agree'}: ${span(a.rain, wet)} mm, gusts up to ${span(a.gusts, (v) => String(Math.round(v)))} km/h.`;
}
$('weather').addEventListener('click', (e) => {
  const { date, start } = e.target.closest('button')?.dataset ?? {};
  if (date) $('date').value = date;
  if (start) { prefs.start = start; keep(); $('start').value = start; }
  if (date || start) render();
});

// ---- comparing two versions ----
let held = null; // a stored route: state plus legs
let heldGeometry = null;
const snapshot = () => ({ ...planner.state, legs: planner.savedLegs() });
function hold(route) {
  held = route;
  heldGeometry = route && geometry(route);
  if (heldGeometry && !heldGeometry.complete) held = heldGeometry = null;
  map.hold(heldGeometry?.coords.map((c) => c.slice(0, 2)) ?? null);
  render();
}
function renderCompare() {
  $('hold').disabled = !planner.ready;
  $('hold').textContent = held ? 'Hold current' : 'Hold this version';
  $('swap').hidden = $('release').hidden = $('compare').hidden = !held;
  $('swap').disabled = !planner.ready;
  $('compare-note').hidden = !!held;
  if (!held) return;
  const facts = (a, legs) => {
    const trail = legs.reduce((t, l) => t + (l.info.surface.trail ?? 0), 0);
    return a && { distance: a.distance, up: a.ascent, down: a.descent, time: a.time, trail: (trail / a.distance) * 100, ele: a.hasElevation };
  };
  const A = facts(measure(heldGeometry.coords, held.stops), heldGeometry.legs);
  const B = planner.ready ? facts(analysis, planner.legs()) : null;
  const rows = [
    ['Distance', 'distance', (v) => `${km(v)} km`], ['Ascent', 'up', (v) => `${metres(v)} m`], ['Descent', 'down', (v) => `${metres(v)} m`],
    ['Est. time', 'time', duration], ['On trail', 'trail', (v) => `${Math.round(v)}%`],
  ];
  const cell = (f, key, show) => (!f || ((key === 'up' || key === 'down') && !f.ele) ? '–' : show(f[key]));
  const change = (key, show) => {
    if (!B || !A || ((key === 'up' || key === 'down') && !(A.ele && B.ele))) return '–';
    // Difference of the rounded figures, so the row adds up as shown.
    const unit = { distance: 100, time: 60 }[key] ?? 1;
    const d = (Math.round(B[key] / unit) - Math.round(A[key] / unit)) * unit, text = show(Math.abs(d));
    return text === show(0) ? 'Same' : `${d > 0 ? '+' : '−'}${text}`;
  };
  const same = held.id === planner.state.id;
  $('compare').innerHTML = `<p class="note">Held: ${esc(held.name || 'unnamed route')}${same ? ', earlier version' : ''}</p>
    <table><thead><tr><th></th><th><i class="key held"></i>Held</th><th><i class="key"></i>Current</th><th>Change</th></tr></thead><tbody>
    ${rows.map(([name, key, show]) => `<tr><td>${name}</td><td>${cell(A, key, show)}</td><td>${cell(B, key, show)}</td><td>${change(key, show)}</td></tr>`).join('')}</tbody></table>`;
}

// ---- stops ----
const SNAP_STOP = 60; // metres within which a stop counts as on the line
function addStop(stop) {
  const hit = analysis && nearest(analysis.samples, [stop.lng, stop.lat]);
  // A tap close to the line means a stop on it. Real places keep their own position.
  if (hit && hit.off <= SNAP_STOP && !stop.place) stop = { ...stop, lng: analysis.samples[hit.index].lng, lat: analysis.samples[hit.index].lat };
  planner.addStop({ ...stop, name: stop.name || `Stop ${planner.state.stops.length + 1}` });
}
/** Stops in route order, each with the sample it is reached at (if near the route). */
function locateStops(list) {
  const located = list.map((s) => {
    const hit = analysis && reach(analysis, s);
    const at = hit ? analysis.samples[hit.index] : null;
    const detour = at && hit.off > SNAP_STOP ? 2 * hit.off : 0; // there and back, in a straight line
    const walk = (detour / 1000) * prefs.pace[prefs.activity];
    const night = !!s.night && splitsDay(analysis, hit);
    return { ...s, at, index: hit?.index, detour, walk, night };
  }).sort((a, b) => (a.at?.d ?? Infinity) - (b.at?.d ?? Infinity)).map((s, i) => ({ ...s, n: i + 1 }));
  return schedule(located, startDate());
}
const stopText = (s) => (s.at ? `${km(s.at.d)} km · ${arrival(timeAtStop(s))}${s.detour ? ` · detour of ${metres(s.detour)} m or more` : ''}` : 'Too far from the route');
function renderStops() {
  $('stops').innerHTML = stops.length ? stops.map((s) => `<li><b class="num${s.night ? ' night' : ''}">${s.n}</b>
      <input type="text" value="${esc(s.name)}" data-id="${s.id}" maxlength="60" aria-label="Name of stop ${s.n}">
      <label><input type="number" value="${s.minutes ?? 0}" data-break="${s.id}"${s.night ? ' disabled' : ''} min="0" max="600" step="5" aria-label="Break at ${esc(s.name)}, minutes"> min</label>
      <select data-type="${s.id}" aria-label="Kind of stop ${s.n}">${Object.entries(STOP_TYPES).map(([k, v]) => `<option value="${k}"${k === stopType(s.type) ? ' selected' : ''}>${v}</option>`).join('')}</select>
      <label class="night"><input type="checkbox" data-night="${s.id}"${planner.state.stops.find((x) => x.id === s.id).night ? ' checked' : ''}> Sleep here</label><span>${stopText(s)}</span>
      <button class="delete" data-id="${s.id}" aria-label="Remove ${esc(s.name)}" title="Remove">×</button></li>`).join('')
    : '<li class="note">Choose “Add stop” below the map, then tap the route.</li>';
}

// ---- places near the route ----
const ICONS = {
  water: '<path d="M8 2c3 4 4.5 6 4.5 8a4.5 4.5 0 0 1-9 0C3.500 8 5 6 8 2z"/>',
  hut: '<path d="M8 2 1.500 8H4v6h8V8h2.500z"/>',
  sleep: '<path d="M1 4h1.500v5H7V6h5a3 3 0 0 1 3 3v4h-1.500v-2h-11v2H1zm3.700 1a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3z"/>',
  food: '<path d="M3 4h8v1h1.500a2 2 0 0 1 0 5H11a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3zm8 2.500v2h1a1 1 0 0 0 0-2z"/>',
};
let placesTimer, placesRun = 0;
function queuePlaces() {
  clearTimeout(placesTimer);
  const run = ++placesRun;
  if (!prefs.places.length) { places = []; $('places-note').textContent = ''; renderPlaces(); return; }
  placesTimer = setTimeout(async () => {
    $('places-note').textContent = 'Looking for places…';
    const { samples } = analysis, water = prefs.places.includes('water');
    const show = (found, partial) => {
      places = found;
      $('places-note').textContent = `${found.length ? `${found.length} within 300 m of the route.` : 'Nothing mapped within 300 m of the route.'}${partial ? ` The places service is busy, so these come from the map${water ? ', without springs' : ''}.` : ''}`;
      renderPlaces();
      renderPins();
    };
    try {
      const { places: found, partial, later } = await placesAlong(samples, prefs.places);
      if (run !== placesRun) return;
      show(found, partial);
      const full = await later;
      if (full && run === placesRun) show(full, false);
    } catch {
      if (run !== placesRun) return;
      places = [];
      $('places-note').textContent = 'The places service is not responding. Tick a box again to retry.';
      renderPlaces();
      renderPins();
    }
  }, 900);
}
/** The same places as the pins, in the order you pass them. */
function renderPlaces() {
  const samples = analysis?.samples, listed = samples ? places.filter((p) => samples[p.index]) : [];
  const dry = listed.length && prefs.places.includes('water') ? dryStretch(listed, samples) : null;
  $('place-dry').hidden = !dry;
  if (dry) {
    $('place-dry').textContent = listed.some((p) => p.kind === 'water' && !p.note)
      ? `Longest stretch without drinking water: ${km(dry.to - dry.from)} km, from ${km(dry.from)} to ${km(dry.to)} km.` : 'No sure drinking water on this route.';
  }
  $('place-list').innerHTML = listed.map((p, i) => `<li><button data-place-at="${esc(p.id)}"><b>${km(samples[p.index].d)} km</b><span>${esc(p.name)}<i>${[p.what === p.name ? '' : p.what, p.note, p.off >= 30 ? `${metres(p.off)} m off` : ''].filter(Boolean).map(esc).join(' · ')}</i></span></button></li>`).join('');
}
const placePopup = (p) => popup(p.name, [p.what === p.name ? '' : p.what, p.note, `At ${km(analysis.samples[p.index]?.d ?? 0)} km, ${metres(p.off)} m from the route`], 'Add as stop',
  () => addStop({ lng: p.lng, lat: p.lat, name: p.name, place: p.id, type: p.type === 'camp_site' ? 'Camp' : PLACE_TYPES[p.kind] }));
function popup(title, lines, action, run) {
  const el = document.createElement('div');
  el.innerHTML = `<b>${esc(title)}</b>${lines.filter(Boolean).map((l) => `<div>${esc(l)}</div>`).join('')}`;
  const b = document.createElement('button');
  b.textContent = action;
  b.onclick = run;
  el.append(b);
  return el;
}
const PLACE_TYPES = { water: 'Water_point', hut: 'Lodging', sleep: 'Lodging', food: 'Food' };
function renderPins() {
  const taken = new Set(stops.map((s) => s.place));
  const same = JSON.stringify([places.map((p) => [p.id, p.index]), stops.map((s) => [s.id, s.lng, s.lat, s.name, s.n, s.night, stopText(s)])]);
  map.showPins([
    ...places.filter((p) => !taken.has(p.id)).map((p) => ({
      ...p, className: p.kind, title: p.name,
      html: p.kind === 'toilet' ? 'WC' : `<svg viewBox="0 0 16 16" aria-hidden="true">${ICONS[p.kind]}</svg>`,
      popup: () => placePopup(p),
    })),
    ...stops.map((s) => ({
      ...s, className: `stop${s.night ? ' night' : ''}`, title: s.name, html: String(s.n),
      popup: () => popup(s.name, [stopText(s)], 'Remove stop', () => planner.removeStop(s.id)),
    })),
  ], same);
}

// ---- climbs ----
function renderClimbs() {
  climbList = analysis?.hasElevation ? climbs(analysis) : [];
  $('climbs').innerHTML = climbList.length ? climbList.map((c, i) => `<li><button data-climb="${i}">
      <b>${metres(c.gain)} m up in ${km(c.length)} km</b><span>From ${km(c.from)} km · ${Math.round(c.grade)}% average · ${duration(c.time)}</span></button></li>`).join('')
    : '<li class="note">No climbs of 50 m or more.</li>';
}
function showClimb(c) {
  const coords = analysis.samples.slice(c.start, c.end + 1).map((s) => [s.lng, s.lat]);
  profile.highlight(c);
  map.mark(coords);
  map.fit(bounds(coords));
  drawer(false);
}

// ---- loops ----
let heading = Math.random() * 360;
/** Trails rarely allow an exact loop, so try a few directions and lengths and keep the closest. */
async function closestLoop(start, options) {
  const target = prefs.loop * 1000;
  let best = null, off = Infinity, ask = target;
  for (let i = 0; i < 3 && off > 0.15; i++) {
    heading += 137.5; // spreads attempts around the compass
    const leg = await routeLoop(start, ask, heading, options).catch((e) => { if (/limiting/.test(e.message)) i = 4; return null; });
    if (!leg) continue;
    const length = cumulative(leg.coords).at(-1);
    if (Math.abs(length / target - 1) < off) { best = leg; off = Math.abs(length / target - 1); }
    ask = Math.min(target * 2, Math.max(target * 0.3, (ask * target) / length));
  }
  return best;
}
async function suggestLoop() {
  const first = planner.state.points[0];
  const start = first ? [first.lng, first.lat] : map.center();
  $('loop-go').disabled = true;
  $('loop-go').textContent = 'Finding a loop…';
  try {
    const before = planner.state;
    const leg = await closestLoop(start, before);
    if (!leg) throw new Error('No loop');
    if (planner.state.points !== before.points) return; // the route was edited meanwhile
    planner.commit({ ...(first ? {} : planner.blank()), variants: [], points: pointsFromTrack(leg.coords, { runs: leg.info.runs, turns: leg.info.turns, imported: false, max: 6 }) });
    fit();
    toast(`${Math.abs(analysis.distance / prefs.loop / 1000 - 1) > 0.2 ? 'The closest loop found is' : 'Found a loop of'} ${km(analysis.distance)} km with ${metres(analysis.ascent)} m of climb.`, 'Undo', () => planner.undo());
  } catch { toast('No loop found from here. Try again for another direction, or move the start.'); }
  finally {
    $('loop-go').disabled = false;
    $('loop-go').textContent = 'Suggest a loop';
  }
}

// ---- marked trails ----
const LONG = 60000; // metres above which looking up the climb would load too much
const WHOLE = 150000; // metres above which only a part can become the route
let picked = null; // { list } or { trail, stretch, climb, step: 'info' | 'start' | 'end', from }
let trailRun = 0;
function pickTrail(next) {
  picked = next;
  map.pick(next?.stretch?.coords ?? null);
  map.highlight(next?.from?.pos ?? null);
  renderTrail();
}
function renderTrail(message) {
  const box = $('trail'), show = (html) => { box.hidden = false; box.innerHTML = `${html}<button class="close" data-do="close" aria-label="Close" title="Close">×</button>`; };
  if (message) return show(`<div>${esc(message)}</div>`);
  if (!picked) { box.hidden = true; return; }
  if (picked.list) return show(`<b>${picked.list.length} marked trails here</b><ul>${picked.list.map((t) => `<li><button data-trail="${t.id}">${esc(t.title)}</button></li>`).join('')}</ul>`);
  const { trail: t, stretch, climb: c, step } = picked, n = t.stretches.length;
  const facts = `${km(stretch.length)} km${isLoop(stretch) ? ' loop' : ''}${c ? ` · ${metres(c.up)} m up · ${metres(c.down)} m down` : stretch.length > LONG ? '' : ' · looking up the climb…'}`;
  const text = { info: n > 1 ? `The map data has a gap, so this is one of ${n} stretches.` : '', start: 'Tap the trail where you want to start.', end: 'Now tap where you want to finish.' }[step];
  show(`<b>${esc(t.title)}</b><div>${facts}</div>${text ? `<div class="note">${text}</div>` : ''}<div class="row">${step === 'info'
    ? `${stretch.length <= WHOLE ? `<button data-do="whole">Use ${n > 1 ? 'this stretch' : 'whole trail'}</button>` : ''}<button data-do="part">Use a part</button>` : '<button data-do="info">Back</button>'}</div>`);
}
async function tapTrail(p) {
  if (picked?.step === 'start' || picked?.step === 'end') return tapPart(p);
  const reach = map.degrees(12);
  if (reach > 0.01) { toast('Zoom in, then tap a marked trail.'); return; }
  const run = ++trailRun;
  pickTrail(null);
  renderTrail('Looking for marked trails…');
  try {
    const list = await trailsAt(p, reach);
    if (run !== trailRun) return;
    if (!list.length) { pickTrail(null); toast('No marked trail here. Tap one of the coloured lines.'); return; }
    if (list.length === 1) await openTrail(list[0].id, p); else pickTrail({ list, at: p });
  } catch { if (run === trailRun) { pickTrail(null); toast('The marked trails service is not responding. Try again shortly.'); } }
}
async function openTrail(id, at) {
  const run = ++trailRun;
  renderTrail('Loading the trail…');
  const t = await trail(id);
  if (run !== trailRun) return;
  if (!t.stretches.length) throw new Error('No line');
  const stretch = t.stretches.reduce((a, b) => (onLine(b.coords, at).off < onLine(a.coords, at).off ? b : a));
  pickTrail({ trail: t, stretch, step: 'info' });
  map.fit(bounds(stretch.coords), $('trail').offsetHeight);
  if (stretch.length > LONG) return;
  const a = measure(await withElevation(stretch.coords));
  if (picked?.stretch !== stretch) return;
  picked.climb = a?.hasElevation ? { up: a.ascent, down: a.descent } : null;
  if (picked.climb) renderTrail();
}
function tapPart(p) {
  const hit = onLine(picked.stretch.coords, p);
  if (hit.off > Math.max(100, map.degrees(25) * 80000)) { toast('Tap closer to the purple trail.'); return; }
  if (picked.step === 'start') { pickTrail({ ...picked, from: hit, step: 'end' }); return; }
  const { from, stretch, trail: t } = picked;
  if (between(stretch, from, hit).coords.length < 2 || dist(from.pos, hit.pos) < 20) { toast('Tap farther from the start.'); return; }
  const use = (longer) => useTrail(between(stretch, from, hit, longer), `${t.title}, part`,
    isLoop(stretch) && !longer ? ['Go the other way', () => use(true)] : undefined);
  use(false);
}
async function useTrail({ coords, runs }, name, other) {
  const run = ++trailRun;
  renderTrail('Making the route…');
  const line = await withElevation(coords);
  if (run !== trailRun) return;
  pickTrail(null);
  setMode('route');
  planner.commit({ ...planner.blank(), name: name.slice(0, 80), points: pointsFromTrack(line, { runs }) });
  fit();
  toast('The trail is now your route.', ...(other ?? ['Undo', undo]));
}
$('trail').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.trail) {
    openTrail(Number(b.dataset.trail), picked.at).catch(() => { pickTrail(null); toast('The marked trails service is not responding. Try again shortly.'); });
    return;
  }
  const act = b.dataset.do;
  if (act === 'close') { trailRun++; pickTrail(null); }
  if (act === 'info') pickTrail({ ...picked, from: null, step: 'info' });
  if (act === 'part') pickTrail({ ...picked, step: 'start' });
  if (act === 'whole') useTrail(picked.stretch, picked.trail.title);
});
function setMode(mode) {
  if (prefs.mode === mode) return;
  prefs.mode = mode;
  keep(); showPrefs();
  if (mode !== 'trail') { trailRun++; pickTrail(null); }
  section = null;
  renderSection(); // the route is as it was
  $('undo').disabled = !planner.past.length;
  map.toggle('trails', prefs.trails || mode === 'trail'); // the lines to tap
}

// ---- a section of the route ----
const MEET = 30; // metres between two places that count as the same
/**
 * null, { state, picks: [sample indexes] }, while redrawing { tag }: the point where the route goes on,
 * or while drawing a variant { state, side: its own planner, from, to, loose, ends }.
 */
let section = null;
function tapSection(p) {
  if (section?.side) {
    const { side, loose } = section;
    if (loose) side.add(p, 'route'); else side.insert(side.state.points.length - 2, p);
    return;
  }
  if (section?.tag) {
    const i = planner.state.points.findIndex((x) => x.tag === section.tag);
    if (i > 0) planner.insert(i - 1, p);
    return;
  }
  if (!planner.ready || !analysis) { toast(planner.busy ? 'Still finding the trail. Try again in a moment.' : 'Draw a route first.'); return; }
  const hit = progress(analysis.samples, p, section?.picks.length === 1 ? section.picks[0] : null);
  if (hit.off > Math.max(60, map.degrees(25) * 80000)) { toast('Tap closer to the route.'); return; }
  pickSection(hit.index);
}
function pickSection(index) {
  if (section?.tag || section?.side || !planner.ready || !analysis) return;
  const first = section?.picks.length === 1 ? section.picks[0] : null;
  if (first !== null && Math.abs(analysis.samples[index].d - analysis.samples[first].d) < 20) { toast('Tap farther from the first place.'); return; }
  section = { state: planner.state, picks: first === null ? [index] : [first, index].sort((a, b) => a - b) };
  renderSection();
}
/** The section in figures, and what can be done with it. */
function sectionFacts() {
  const { samples, distance, hasElevation } = analysis, [i, j] = section.picks, [a, z] = [samples[i], samples[j]];
  const atStart = a.d < MEET, atEnd = z.d > distance - MEET;
  return {
    from: atStart ? 0 : a.d, to: atEnd ? Infinity : z.d, atStart, atEnd, whole: atStart && atEnd, distance: z.d - a.d, time: z.time - a.time,
    ...(hasElevation && climb(samples.slice(i, j + 1).map((s) => s.ele))),
    meets: dist([a.lng, a.lat], [z.lng, z.lat]) < MEET,
  };
}
function renderSection() {
  const box = $('section');
  // A changed route has other distances, so what was picked no longer means anything.
  if (section && (section.tag ? !planner.state.points.some((p) => p.tag === section.tag) : section.state !== planner.state)) section = null;
  box.hidden = prefs.mode !== 'part';
  map.showVariants(variantLines);
  map.mark(null);
  profile.highlight(null);
  if (box.hidden) return;
  const show = (html) => { box.innerHTML = `${html}<button class="close" data-do="close" aria-label="Close" title="Close">×</button>`; };
  if (section?.tag) return show('<b>Redraw the section</b><div class="note">The gap is joined by the best trail. Tap the places it should go through, in order.</div><div class="row"><button data-do="done">Done</button></div>');
  if (section?.side) {
    const { side, loose, ends } = section, points = side.state.points, ok = side.ready;
    const a = ok ? measure(side.coords()) : null, failed = side.legs().some((l) => l.status === 'failed');
    const plain = points.length < 3 && a && Math.abs(a.distance - ends.length) < 20; // still the route itself
    map.showVariants([...variantLines, { id: 'new', coords: side.coords() }]);
    const facts = a ? `${km(a.distance)} km${a.hasElevation ? ` · ${metres(a.ascent)} m up · ${metres(a.descent)} m down` : ''} · ${duration(a.time)}` : '';
    return show(`<b>${loose ? 'New escape route' : 'New variant'}</b><div>${failed ? 'No trail found. Undo the last tap.' : side.busy ? 'Finding the trail…' : facts}</div>
      <div class="note">${loose ? 'Tap where it goes, and last where it ends.' : 'Tap the places it goes through, in order.'}</div>
      <div class="row"><button data-do="add"${!ok || (!loose && plain) ? ' disabled' : ''}>Save it</button><button data-do="cancel">Cancel</button></div>`);
  }
  if (!section) return show('<b>Edit a section</b><div class="note">Tap the route, or the profile, where the section starts.</div>');
  const { samples } = analysis, [i, j] = section.picks;
  if (j === undefined) {
    map.mark([samples[i], samples[Math.min(samples.length - 1, i + 1)]].map((s) => [s.lng, s.lat]));
    return show(`<b>From ${km(samples[i].d)} km</b><div class="note">Now tap where the section ends.</div>${samples[i].d > analysis.distance - MEET ? '' : '<div class="row"><button data-do="escape">Escape route from here</button></div>'}`);
  }
  const f = sectionFacts();
  map.mark(samples.slice(i, j + 1).map((s) => [s.lng, s.lat]));
  profile.highlight({ start: i, end: j });
  show(`<b>${km(samples[i].d)} to ${km(samples[j].d)} km</b><div>${km(f.distance)} km${f.up === undefined ? '' : ` · ${metres(f.up)} m up · ${metres(f.down)} m down`} · ${duration(f.time)}</div>
    ${f.whole ? '<div class="note">This is the whole route.</div>' : `<div class="row">${f.atStart || f.atEnd || f.meets ? '<button data-do="cut">Cut out</button>' : ''}${f.atStart || f.atEnd ? '' : '<button data-do="redraw">Redraw</button>'}<button data-do="keep">Keep only this</button>${f.meets ? '' : '<button data-do="variant">Add variant</button>'}</div>`}
    <div class="note">Tap the route again to pick another.</div>`);
}
$('section').addEventListener('click', (e) => {
  const act = e.target.closest('button')?.dataset.do;
  if (!act) return;
  if (act === 'close') { setMode('route'); return; }
  if (act === 'done' || act === 'cancel') { section = null; render(); return; }
  if (act === 'add') { saveVariant(); return; }
  if (!planner.ready) return;
  if (act === 'variant' || act === 'escape') { drawVariant(act === 'escape'); return; }
  const { from, to } = sectionFacts(), last = Math.min(to, analysis.distance), lost = (s) => s.at && s.at.d > from && s.at.d < last;
  // Stops on what goes away go too, except when only its line changes.
  const gone = new Set(stops.filter((s) => s.at && (act === 'keep' ? s.at.d < from || s.at.d > last : lost(s))).map((s) => s.id));
  const left = planner.state.stops.filter((s) => !gone.has(s.id));
  const tag = act === 'redraw' ? crypto.randomUUID() : undefined;
  if (tag) section = { tag };
  if (act === 'keep') planner.keepPart(from, to, left);
  else planner.cutPart(from, to, tag ? { tag } : { stops: left });
  if (tag) return;
  toast(`${act === 'keep' ? 'Kept only the section.' : 'Section cut out.'}${gone.size ? ` ${plural(gone.size, 'stop')} went with it.` : ''}`, 'Undo', undo);
});

// ---- variants and escape routes ----
let variantLines = [];
let variantList = []; // each variant with its `place` on the route and what it would change
let variantMemo = {};
const VARIANTS = 10;
function renderVariants() {
  const { state } = planner, tune = JSON.stringify([prefs.activity, prefs.pace, prefs.factors, prefs.tired, state.stops.filter((s) => s.night).map((s) => [s.lng, s.lat])]);
  if (!planner.ready) variantList = state.variants.map((v) => ({ ...v, place: null, waiting: true }));
  else if (variantMemo.points !== state.points || variantMemo.variants !== state.variants || variantMemo.tune !== tune) {
    variantMemo = { points: state.points, variants: state.variants, tune };
    variantList = state.variants.map((v) => {
      const place = locate(analysis.samples, v);
      if (!place) return { ...v, place };
      const other = geometry({ ...state, ...planner.swapped(v.id, place), legs: planner.savedLegs() }), b = measure(other.coords, state.stops);
      return { ...v, place, change: { distance: b.distance - analysis.distance, up: b.hasElevation && analysis.hasElevation ? b.ascent - analysis.ascent : null, time: b.time - analysis.time } };
    });
  }
  variantLines = variantList.filter((v) => v.place || v.waiting).map((v) => ({ id: v.id, coords: lineOf(v.points) }));
  $('variants').innerHTML = variantList.length ? variantList.map((v) => `<li><input type="text" value="${esc(v.name)}" data-id="${v.id}" maxlength="60" aria-label="Name of variant">
      <button class="use" data-use="${v.id}"${v.place ? '' : ' disabled'}>${v.used ? 'Switch back' : 'Use'}</button>
      <button class="delete" data-drop="${v.id}" aria-label="Remove ${esc(v.name)}" title="Remove">×</button><span>${esc(variantText(v))}</span></li>`).join('')
    : '<li class="note">Choose “Edit section” below the map and pick two places on the route to add another way between them, or one place to add an escape route.</li>';
}
const signed = (v, show) => (show(Math.abs(v)) === show(0) ? 'same' : `${v > 0 ? '+' : '−'}${show(Math.abs(v))}`);
function variantText(v) {
  if (v.waiting) return 'Finding the trail…';
  if (!v.place) return 'Does not meet the route as it is now';
  const { distance, up, time } = v.change;
  const facts = [`${signed(distance, km)} km`, up !== null && `${signed(up, metres)} m up`, signed(time, duration)].filter(Boolean).map((t) => t.replace(/^same .*/, (x) => `same ${/km/.test(x) ? 'distance' : 'climb'}`).replace(/^same$/, 'same time'));
  return `${v.used ? 'In use. The original: ' : v.loose ? `Leaves at ${km(v.place.from)} km: ` : `At ${km(v.place.from)} km: `}${facts.join(' · ')}`;
}
function useVariant(id) {
  const v = variantList.find((x) => x.id === id);
  if (!v?.place || !planner.ready) return;
  planner.swapVariant(id, v.place);
  toast(v.used ? `Back to the original way.` : `The route now takes “${v.name}”.`, 'Undo', undo);
}
/** A tap on a dashed line. Only while adding points: the other modes need the tap themselves. */
function showVariant(id, at) {
  const v = variantList.find((x) => x.id === id);
  if (!v || !['route', 'line'].includes(prefs.mode)) return false;
  map.openPopup(at, popup(v.name, [variantText(v)], v.used ? 'Switch back' : 'Use this way', () => useVariant(id)));
  return true;
}
function drawVariant(loose) {
  if (planner.state.variants.length >= VARIANTS) { toast(`A route can have ${VARIANTS} variants. Remove one first.`); return; }
  const { samples } = analysis, [i, j] = section.picks, end = (k) => ({ lng: samples[k].lng, lat: samples[k].lat, mode: 'route' });
  const side = new Planner(), ends = { a: end(i), z: loose ? null : end(j), length: loose ? 0 : samples[j].d - samples[i].d };
  side.state = { ...side.state, profile: planner.state.profile, maxSac: planner.state.maxSac, points: [ends.a, ends.z].filter(Boolean) };
  const at = [samples[i].d, loose ? analysis.distance : samples[j].d], drawing = { state: planner.state, side, loose, ends, at };
  side.addEventListener('change', () => { if (section === drawing) { $('undo').disabled = !planner.past.length && !side.past.length; renderSection(); } });
  section = drawing;
  side.sync();
}
function saveVariant() {
  const { side, loose, ends, at } = section, points = side.freeze(side.state.points);
  // The ends stay where they were picked, even if the router starts from a trail beside the route.
  points[0] = { ...ends.a };
  if (!loose) points[points.length - 1] = { ...points.at(-1), lng: ends.z.lng, lat: ends.z.lat };
  const n = planner.state.variants.filter((v) => v.loose === loose).length + 1;
  setMode('route');
  planner.addVariant({ name: `${loose ? 'Escape route' : 'Variant'} ${n}`, points, at, loose });
  toast(`${loose ? 'Escape route' : 'Variant'} saved. Tap the dashed line to use it.`, 'Undo', undo);
}
$('variants').addEventListener('change', (e) => planner.changeVariant(e.target.dataset.id, { name: e.target.value.trim() || 'Variant' }));
$('variants').addEventListener('click', (e) => {
  const { use, drop } = e.target.closest('button')?.dataset ?? {};
  if (use) useVariant(use);
  if (drop) { planner.removeVariant(drop); toast('Variant removed.', 'Undo', undo); }
});

async function renderSaved() {
  try { saved = await listRoutes(); } catch { toast('This browser is blocking storage, so routes cannot be saved.'); }
  $('saved-tools').hidden = saved.length < 2;
  if (saved.length < 2) $('saved-query').value = '';
  $('backup').disabled = !saved.length;
  const shown = pick(saved, $('saved-query').value, prefs.sort);
  $('saved').innerHTML = shown.length ? shown.map((r) => `<li>
      <button class="open" data-id="${r.id}"><b>${esc(r.name)}</b><span>${km(r.distance)} km · ${metres(r.ascent)} m up</span></button>
      <button class="compare" data-id="${r.id}" aria-label="Compare with ${esc(r.name)}">Compare</button>
      <button class="delete" data-id="${r.id}" aria-label="Delete ${esc(r.name)}" title="Delete">×</button></li>`).join('')
    : `<li class="note">${saved.length ? 'No saved route has that name.' : 'Routes you save appear here.'}</li>`;
}

// ---- offline maps ----
/** Maps whose terms allow saving. Others are swapped for the closest that does. */
const SAVABLE = ['outdoor', 'organic', 'streets', 'ign', 'photo', 'lidar', 'euskadi'];
const baseName = (base) => {
  const o = $('base').querySelector(`[value="${base}"]`);
  return `${o.textContent}${o.parentElement.label === 'Worldwide' ? '' : `, ${o.parentElement.label}`}`;
};
const megabytes = (bytes) => `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;
let maps = [], saving = null;
async function renderMaps() {
  try { maps = await listMaps(); } catch { maps = []; }
  $('maps').innerHTML = maps.map((m, i) => `<li>
    <button class="open" data-map="${i}"><b>${esc(m.name)}</b><span>${esc(BASES[m.base] ? baseName(m.base) : m.base)} · ${megabytes(m.bytes)}</span></button>
    <button class="delete" data-map="${i}" aria-label="Delete the offline map of ${esc(m.name)}" title="Delete">×</button></li>`).join('');
}
async function saveOffline() {
  if (saving) { saving.abort(); return; }
  if (!planner.ready || !analysis) { toast('Draw a route first.'); return; }
  const coords = planner.coords();
  const base = SAVABLE.includes(prefs.base) && coords.every((c) => covers(prefs.base, c)) ? prefs.base
    : coords.every((c) => covers('ign', c)) ? 'ign' : 'outdoor';
  saving = new AbortController();
  $('map-save').textContent = 'Stop';
  $('map-progress').hidden = false;
  $('map-progress').textContent = `Saving ${baseName(base)}…`;
  try {
    const info = await saveMap({
      name: planner.state.name.trim() || 'Route', base, style: BASES[base].style, coords, bounds: bounds(coords), signal: saving.signal,
      onProgress: (part, bytes) => { $('map-progress').textContent = `Saving ${baseName(base)}: ${Math.round(part * 100)}%, ${megabytes(bytes)}`; },
    });
    toast(`Saved ${baseName(base)} for offline use, ${megabytes(info.bytes)}.`);
  } catch (e) {
    toast(e.name === 'AbortError' ? 'Stopped. Nothing was saved.' : e instanceof TypeError ? 'Could not reach the map service.' : e.message);
  }
  saving = null;
  $('map-save').textContent = 'Save map for this route';
  $('map-progress').hidden = true;
  renderMaps();
}
/** Without a connection, offer a saved map of the place on screen. */
function offerSavedMap() {
  if (navigator.onLine) return;
  const [lng, lat] = map.center();
  const here = maps.filter(({ bounds: [[w, s], [e, n]] }) => lng > w - 0.02 && lng < e + 0.02 && lat > s - 0.02 && lat < n + 0.02);
  if (!here.length || here.some((m) => m.base === prefs.base)) return;
  toast('You are offline. There is a saved map of this area.', 'Show it', () => setBase(here[0].base));
}

const fit = () => { if (planner.state.points.length) map.fit(bounds(planner.legs().length ? planner.coords() : planner.state.points.map((p) => [p.lng, p.lat]))); };
const drawer = (open) => { document.body.classList.toggle('drawer', open); };

// ---- actions ----
async function save() {
  if ($('save').disabled) return;
  if (!planner.state.name.trim()) planner.rename(`Route ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`);
  try {
    await saveRoute({ ...planner.state, legs: planner.savedLegs(), distance: analysis.distance, ascent: analysis.ascent, updated: Date.now() });
    toast('Route saved.');
  } catch { toast('The route could not be saved. Export it as GPX instead.'); }
  renderSaved();
}

const fileName = (name) => name.replace(/[\\/:*?"<>|]+/g, '-');
/** The whole route, or one entry of `days`. */
async function exportGpx(day) {
  const before = planner.state, name = `${before.name.trim() || 'Route'}${day ? `, day ${day.n}` : ''}`;
  const [from, to] = day ? [analysis.samples[day.from].d, analysis.samples[day.to].d] : [0, Infinity];
  const inside = day ? stops.filter((s) => s.at && s.at.d >= from && s.at.d <= to) : stops;
  let legs = planner.legs(), turns = [];
  if (prefs.turns) {
    const missing = () => legs.some((l) => !l.turns);
    if (missing() && legs.some((l, i) => !l.turns && !before.points[i + 1].track)) {
      toast('Looking up the turns of this route…');
      $('export').disabled = true;
      await planner.findTurns().catch(() => {}); // without them the file is still good
      $('export').disabled = !planner.ready;
      if (planner.state !== before) { toast('The route changed meanwhile. Export it again.'); return; }
      legs = planner.legs();
    }
    turns = routeTurns(legs);
  }
  let coords = planner.coords();
  if (day) ({ coords, turns } = cutLine(coords, turns, from, to));
  if (prefs.turns) {
    toast(`GPX saved with ${plural(inside.length, 'stop')} and ${plural(turns.length, 'turn')}.${legs.some((l) => !l.turns) ? ' Turns are not known for imported parts.' : ''}`);
  }
  download(toGpx(name, coords, inside, turns), 'application/gpx+xml', `${fileName(name)}.gpx`);
}
async function exportPoster() {
  const name = planner.state.name.trim() || 'Route', data = { name, analysis, stops, climbs: climbs(analysis), by: prefs.by };
  const poster = await import('./poster.js').catch(() => null);
  if (!poster) { toast('The image could not be made. Check your connection.'); return; }
  const { canvas, left } = poster.drawPoster(data);
  canvas.toBlob((blob) => {
    if (!blob) { toast('The image could not be made.'); return; }
    download(blob, 'image/png', `${fileName(name)} profile.png`);
    toast(left ? `Profile image saved. There was no room for ${left} of the stops.` : 'Profile image saved.');
  }, 'image/png');
}
function download(content, type, file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function restore(file) {
  try {
    const all = fromBackup(await file.text()), add = newer(all, await listRoutes());
    for (const r of add) await saveRoute(r);
    await renderSaved();
    const s = (n) => `${n} route${n === 1 ? '' : 's'}`;
    toast(add.length ? `Restored ${s(add.length)}.${add.length < all.length ? ` ${s(all.length - add.length)} already here.` : ''}` : 'Everything in this backup is already here.');
  } catch (e) { toast(e.message); }
}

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
async function openLink() {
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

async function importGpx(file) {
  try {
    const gpx = fromGpx(await file.text());
    if (gpx.coords.every((c) => c[2] === null)) {
      toast('Looking up elevation for this file…');
      gpx.coords = await withElevation(gpx.coords);
    }
    planner.commit({ ...planner.blank(), name: gpx.name || file.name.replace(/\.gpx$/i, ''), points: pointsFromTrack(gpx.coords),
      stops: gpx.stops.map((s, i) => ({ ...s, name: s.name || `Stop ${i + 1}`, kind: 'stop', id: crypto.randomUUID() })) });
    fit();
    drawer(false);
    toast('GPX imported.', 'Undo', () => planner.undo());
  } catch (e) { toast(e.message); }
}

let results = [], searching = new AbortController(), typing;
function stopSearch() {
  clearTimeout(typing);
  searching.abort();
  $('results').hidden = true;
}
/** `all` also looks for streets and addresses. */
async function search(text, all) {
  stopSearch();
  const at = coordinates(text), near = map.center(), { signal } = searching = new AbortController();
  if (at) { if (all) showPlace({ name: `${at[1]}, ${at[0]}`, kind: 'Map position', where: '', at }); return; }
  const list = (note) => {
    $('results').hidden = !results.length && !note;
    $('results').innerHTML = results.map((r, i) => `<li><button type="button" data-n="${i}"><b>${esc(r.name)}</b><span>${esc([r.kind, r.where].filter(Boolean).join(' · '))}</span></button></li>`).join('') + (note ? `<li class="note">${note}</li>` : '');
  };
  if (all) { results = []; list('Searching…'); }
  // While typing, a failure stays quiet: Enter tries again and says so.
  const quick = await suggest(text, near, signal).catch(() => null);
  if (signal.aborted) return;
  results = quick ?? [];
  if (!all) return list(quick && !quick.length ? 'Nothing yet. Press Enter to search streets and addresses too.' : '');
  if (results.length) list('Searching streets and addresses…');
  const more = await addresses(text, near, signal).catch(() => null);
  if (signal.aborted) return;
  const focused = $('results').contains(document.activeElement) ? document.activeElement.dataset.n : null;
  results = merge(results, more ?? [], text);
  list(results.length ? '' : quick || more ? 'No places found.' : 'Search is not responding. Try again shortly.');
  if (focused) $('results').querySelector(`[data-n="${focused}"]`)?.focus();
}
/** Go there, and offer to put it on the route. */
function showPlace(r) {
  stopSearch();
  const [[w, s], [e, n]] = r.box ?? [r.at, r.at];
  if (n - s > 0.02 || e - w > 0.02) map.fit([[w, s], [e, n]]); else map.fly(r.at, 14);
  if (n - s > 0.3 || e - w > 0.3) return; // a region is not a place to start
  map.openPopup(r.at, popup(r.name, [[r.kind, r.where].filter(Boolean).join(' · ')], planner.state.points.length ? 'Add to route' : 'Start here', () => {
    map.popup?.remove();
    planner.add(r.at, prefs.mode === 'line' ? 'line' : 'route');
  }));
}

// ---- wiring ----
planner.addEventListener('change', render);
planner.addEventListener('rename', () => {
  if (section?.state) section.state = planner.state; // a new name does not move the section
  if (document.activeElement !== $('name')) $('name').value = planner.state.name;
  queueDraft();
});
const click = (id, fn) => $(id).addEventListener('click', fn);
// The message about the last change offers to undo it, so it goes once history moves.
// While a variant is drawn, they work on its own taps.
const undo = () => {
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
click('loop-go', suggestLoop);
click('clear', () => { planner.clear(); toast('Route cleared.', 'Undo', () => planner.undo()); });
click('fit', fit);
click('save', save);
click('export', () => exportGpx());
click('poster', exportPoster);
click('share', share);
click('import', () => $('file').click());
click('backup', () => download(toBackup(saved), 'application/json', `u-planner-${isoDay(new Date())}.json`));
click('restore', () => $('backup-file').click());
$('backup-file').addEventListener('change', (e) => { if (e.target.files[0]) restore(e.target.files[0]); e.target.value = ''; });
$('saved-query').addEventListener('input', renderSaved);
$('saved-sort').addEventListener('change', (e) => { prefs.sort = e.target.value; keep(); renderSaved(); });
click('retry', () => planner.retry());
click('straight', () => planner.straighten());
click('menu', () => drawer(true));
click('fold', () => { prefs.folded = !prefs.folded; keep(); showPrefs(); });
click('close', () => drawer(false));
$('file').addEventListener('change', (e) => { if (e.target.files[0]) importGpx(e.target.files[0]); e.target.value = ''; });
$('name').addEventListener('input', (e) => planner.rename(e.target.value));
$('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.target.blur(); save(); } });
$('routing').addEventListener('change', (e) => planner.setRouting({ profile: e.target.value }));
$('sac').addEventListener('change', (e) => planner.setRouting({ maxSac: Number(e.target.value) }));

function showPrefs() {
  for (const group of ['mode', 'activity']) {
    for (const b of document.querySelectorAll(`[data-${group}]`)) b.setAttribute('aria-pressed', b.dataset[group] === prefs[group]);
  }
  const flat = prefs.pace[prefs.activity], own = prefs.factors[prefs.activity];
  $('pace').value = paceText(flat);
  (own ?? modelFactors(prefs.activity, flat)).forEach((f, i) => { document.querySelector(`[data-slope="${SLOPE_STEPS[i]}"]`).value = paceText(f * flat); });
  $('tired').value = prefs.tired[prefs.activity];
  $('slope-reset').disabled = !own;
  $('slope-state').textContent = own ? 'yours' : 'standard';
  $('base').value = prefs.base;
  $('saved-sort').value = prefs.sort;
  $('trails').checked = prefs.trails;
  $('hills').checked = prefs.hills;
  $('tint').checked = prefs.tint;
  $('turns').checked = prefs.turns;
  document.body.classList.toggle('folded', prefs.folded);
  $('fold').textContent = prefs.folded ? 'Show profile' : 'Hide profile';
  $('fold').setAttribute('aria-expanded', !prefs.folded);
  $('slopes').checked = prefs.slopes;
  $('slope-key').hidden = !prefs.slopes;
  $('by').value = prefs.by;
  $('loop-km').value = prefs.loop;
  $('start').value = prefs.start;
  for (const b of document.querySelectorAll('[data-place]')) b.checked = prefs.places.includes(b.dataset.place);
}
for (const group of ['mode', 'activity']) {
  for (const b of document.querySelectorAll(`[data-${group}]`)) {
    b.addEventListener('click', () => {
      if (group === 'mode') { setMode(b.dataset.mode); return; }
      if (prefs[group] === b.dataset[group]) return;
      prefs[group] = b.dataset[group];
      keep(); showPrefs();
      if (group === 'activity') render();
    });
  }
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
  prefs.tired = { ...prefs.tired, [prefs.activity]: Math.min(100, Math.max(0, Math.round(Number(e.target.value)) || 0)) };
  keep(); showPrefs(); render();
});
click('slope-reset', () => {
  prefs.factors = { ...prefs.factors, [prefs.activity]: undefined };
  keep(); showPrefs(); render();
});
/** Regional maps are blank elsewhere, so say why. */
function checkBase() {
  const outside = !covers(prefs.base, map.center());
  if (outside && $('base-note').hidden) toast(`This map only covers ${BASES[prefs.base].area}.`, 'Use Outdoor', () => setBase('outdoor'));
  $('base-note').hidden = !outside;
  $('base-note').textContent = outside ? `This map only covers ${BASES[prefs.base].area}.` : '';
}
function setBase(base) { prefs.base = base; keep(); showPrefs(); map.setBase(base); checkBase(); }
$('base').addEventListener('change', (e) => setBase(e.target.value));
for (const id of ['trails', 'hills', 'slopes']) $(id).addEventListener('change', (e) => { prefs[id] = e.target.checked; keep(); map.toggle(id, prefs[id] || (id === 'trails' && prefs.mode === 'trail')); $('slope-key').hidden = !prefs.slopes; });

$('tint').addEventListener('change', (e) => { prefs.tint = e.target.checked; keep(); renderColours(); });
$('turns').addEventListener('change', (e) => { prefs.turns = e.target.checked; keep(); });
$('by').addEventListener('change', (e) => { prefs.by = e.target.value; keep(); render(); });
$('date').value = isoDay(new Date());
$('date').addEventListener('change', render);
$('start').addEventListener('change', (e) => { if (e.target.value) { prefs.start = e.target.value; keep(); render(); } });
$('loop-km').addEventListener('change', (e) => {
  prefs.loop = Math.min(60, Math.max(2, Number(e.target.value) || prefs.loop));
  e.target.value = prefs.loop;
  keep();
});
$('loop-km').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.target.blur(); suggestLoop(); } });
$('places').addEventListener('change', () => {
  prefs.places = [...document.querySelectorAll('[data-place]:checked')].map((b) => b.dataset.place);
  keep();
  if (planner.ready) queuePlaces();
  renderPins();
});
$('stops').addEventListener('change', (e) => {
  const { id, break: stop, type, night } = e.target.dataset;
  if (night) planner.changeStop(night, { night: e.target.checked });
  else if (type) planner.changeStop(type, { type: e.target.value });
  else if (id) planner.changeStop(id, { name: e.target.value.trim() || 'Stop' });
  else planner.changeStop(stop, { minutes: Math.min(600, Math.max(0, Math.round(Number(e.target.value)) || 0)) });
});
$('stops').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) planner.removeStop(b.dataset.id); });
$('climbs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) showClimb(climbList[b.dataset.climb]); });
$('days').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b?.dataset.dayGpx) exportGpx(days[b.dataset.dayGpx]);
  else if (b) { const d = days[b.dataset.day]; showClimb({ start: d.from, end: d.to }); }
});
click('day-split', suggestNights);
$('day-count').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.target.blur(); suggestNights(); } });
function openTab(name) {
  for (const b of document.querySelectorAll('[data-tab]')) {
    b.setAttribute('aria-pressed', b.dataset.tab === name);
    $(`tab-${b.dataset.tab}`).hidden = b.dataset.tab !== name;
  }
  if (name === 'details') { if (detailsDue) renderDetails(); queueWeather(); }
  showRecorded(name === 'recorded').catch(() => toast('This part could not be loaded. Check your connection.'));
}
/** Loaded when first opened, since most visits do not need it. */
let recorded = null;
async function showRecorded(on) {
  if (!on && !recorded) return;
  recorded ??= import('./recordings-view.js').then((m) => m.recordingsView({ map, toast, showMap: () => drawer(false),
    pace: {
      activity: () => prefs.activity, tired: () => prefs.tired[prefs.activity],
      use({ pace, factors }) {
        const { activity } = prefs, before = [prefs.pace[activity], prefs.factors[activity]];
        const set = (p, f) => { prefs.pace[activity] = p; prefs.factors = { ...prefs.factors, [activity]: f }; keep(); showPrefs(); render(); };
        set(pace, factors);
        toast(`Your ${activity === 'run' ? 'trail run' : 'hike'} pace is set. Change it under Plan.`, 'Undo', () => { $('toast').hidden = true; set(...before); });
      },
    },
  }));
  recorded.catch(() => { recorded = null; });
  (await recorded).show(!$('tab-recorded').hidden);
}
for (const b of document.querySelectorAll('[data-tab]')) b.addEventListener('click', () => openTab(b.dataset.tab));
const fitBoth = () => map.fit(bounds([...planner.coords(), ...heldGeometry.coords]));
click('hold', () => { hold(snapshot()); toast('Version held. Change the route to compare.'); });
click('release', () => hold(null));
click('swap', () => {
  const route = held;
  hold(snapshot());
  planner.open(route);
});

$('search').addEventListener('submit', (e) => { e.preventDefault(); const t = $('query').value.trim(); if (t) search(t, true); });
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
$('map-save').addEventListener('click', saveOffline);
$('maps').addEventListener('click', async (e) => {
  const b = e.target.closest('button'), m = b && maps[b.dataset.map];
  if (!m) return;
  if (b.className === 'open') { if (prefs.base !== m.base) setBase(m.base); map.fit(m.bounds); drawer(false); return; }
  if (!confirm(`Delete the offline map of “${m.name}”?`)) return;
  await deleteMap(m.key);
  renderMaps();
});
window.addEventListener('offline', offerSavedMap);
$('saved').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  const route = b && saved.find((r) => r.id === b.dataset.id);
  if (!route) return;
  if (b.className === 'open') { planner.open(route); fit(); drawer(false); return; }
  if (b.className === 'compare') { hold(route); openTab('details'); if (planner.ready) fitBoth(); else fit(); return; }
  await deleteRoute(route.id);
  await renderSaved();
  toast(`Deleted “${route.name}”.`, 'Undo', async () => { await saveRoute(route); renderSaved(); });
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { stopSearch(); drawer(false); }
  if (!(e.ctrlKey || e.metaKey) || e.target.matches('input, select')) return;
  const k = e.key.toLowerCase();
  if (k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
  if (k === 'y') { e.preventDefault(); redo(); }
  if (k === 's') { e.preventDefault(); save(); }
});

$('places').innerHTML = Object.entries(KINDS).map(([k, v]) => `<label class="check"><input type="checkbox" data-place="${k}"> ${v.label}</label>`).join('');
$('place-list').addEventListener('click', (e) => {
  const p = places.find((x) => x.id === e.target.closest('button')?.dataset.placeAt);
  if (!p) return;
  drawer(false);
  map.fit([[p.lng - 0.004, p.lat - 0.003], [p.lng + 0.004, p.lat + 0.003]]);
  map.openPopup([p.lng, p.lat], placePopup(p));
});
// On a narrow screen the tools run on past the edge, so let them fade there.
const tools = $('tools'), more = () => {
  tools.classList.toggle('more', tools.scrollLeft + tools.clientWidth < tools.scrollWidth - 8);
  tools.classList.toggle('less', tools.scrollLeft > 8);
};
tools.addEventListener('scroll', more, { passive: true });
new ResizeObserver(more).observe(tools);
$('slope-key').insertAdjacentHTML('afterbegin', SLOPES.map((s) => `<span><i style="background:rgb(${s.rgb})"></i>${s.label}</span>`).join(''));
showPrefs();
render();
renderSaved();
clearTimeout(draftTimer); // keep the stored draft until it has been read
loadDraft().catch(() => null).then(async (draft) => {
  if (draft?.held) hold(draft.held);
  if (draft?.points.length && !planner.state.points.length) {
    planner.open(draft);
    planner.past = [];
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
