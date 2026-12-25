// Details: the forecast along the route.
import { km, metres } from '../format.js';
import { agreement, compass, describe, forecast, hazards, otherForecasts, outing, spotsAlong, weatherAt } from '../weather.js';
import { analysis, stops } from './render.js';
import { planner } from './screen.js';
import { $, esc, keep, prefs } from './shared.js';
import { arrival, begin, clock, dayText, isoDay, startDate, timeAt, timeAtStop, timeOf, totalTime } from './timing-view.js';

let weatherTimer, weatherRun = 0;

/** Asks for the forecast a moment after the last change, while Details is open. */
export function queueWeather() {
  clearTimeout(weatherTimer);
  const run = ++weatherRun;
  if (!planner.ready || !analysis?.hasElevation || $('tab-details').hidden) return;
  weatherTimer = setTimeout(async () => {
    const spots = weatherSpots(), places = spots.map((s) => s.at);
    if (!$('weather').children.length) $('weather').innerHTML = '<p class="note">Loading the forecast…</p>';
    try {
      const { data, at } = await forecast(places);
      if (run !== weatherRun) return;
      renderWeather(spots, data, at);
      const others = await otherForecasts(places).catch(() => []); // the main one is good without them
      if (run === weatherRun) renderAgreement(spots, [data, ...others]);
    } catch {
      if (run === weatherRun) $('weather').innerHTML = '<p class="note">The forecast is not responding. Change the start time or reopen this tab to retry.</p>';
    }
  }, 700);
}

/** The places to ask about: { name, at: sample, t: seconds from the start, plain: true if it is only a distance }. */
function weatherSpots() {
  const { samples } = analysis, high = samples.reduce((a, b) => (b.ele > a.ele ? b : a));
  const named = [
    { name: 'Start', at: samples[0], t: 0 },
    ...stops.filter((s) => s.at).slice(0, 10).map((s) => ({ name: s.name, at: s.at, t: timeAtStop(s) })),
    { name: 'Finish', at: samples.at(-1), t: totalTime() },
  ];
  if (named.every((s) => Math.abs(s.at.d - high.d) > 200)) named.push({ name: 'Highest point', at: high, t: timeAt(high) });
  return spotsAlong(samples, named, timeAt).map((s) => ({ ...s, name: s.name ?? `${km(s.at.d)} km`, plain: !s.name }));
}

const degrees = (t) => `${Math.round(t)}°`.replace('-', '−').replace('−0°', '0°');
const wet = (mm) => (mm < 0.05 ? '0' : mm < 10 ? mm.toFixed(1) : String(Math.round(mm)));
const HEAD = '<thead><tr><th></th><th>°</th><th>mm</th><th>Gusts</th></tr></thead>';

function renderWeather(spots, data, at) {
  const start = startDate();
  const entries = spots.map((s, i) => ({ ...s, w: weatherAt(data[i], new Date(start.getTime() + s.t * 1000)) }));
  const none = entries.every((e) => !e.w), warnings = hazards(entries), sum = outing(data, spots, start);
  const parts = [];
  if (none) parts.push('<p class="note">No forecast for this start time. Forecasts cover today and about the next two weeks.</p>');
  if (warnings.length) parts.push(`<p class="warn">${warnings.map(esc).join('<br>')}</p>`);
  if (sum) {
    parts.push(`<p>${degrees(sum.low)} to ${degrees(sum.high)} · ${wet(sum.rain)} mm in all · gusts up to ${Math.round(sum.gusts)} km/h</p>`);
  }
  parts.push('<p id="weather-sure" class="note" hidden></p>'); // filled in by renderAgreement
  if (!none) {
    parts.push(`<table>${HEAD}<tbody>${entries.map(spotRow).join('')}</tbody></table>
      <p class="note">Below each figure: feels like, chance of rain or snow, and where the wind comes from.
      Rain is per hour, gusts are in km/h.</p>`);
  }
  parts.push(
    foldable('days', 'Compare days', otherDays(start).map((o) => outingRow(o, outing(data, spots, o.when)))),
    foldable('times', 'Compare start times', otherTimes(start).map((o) => outingRow(o, outing(data, spots, o.when)))),
    `<p class="note">Asked at ${clock(new Date(at))}.</p>`,
  );
  $('weather').innerHTML = parts.join('');
}

/** One place on the route. */
function spotRow({ name, plain, at, t, w }) {
  const cell = (value, below) => `<td><b>${value}</b><span>${below ?? ''}</span></td>`;
  const place = `<b>${esc(name)}</b>${plain ? '' : ` ${km(at.d)} km`}<span>${arrival(t)} · ${metres(at.ele)} m</span>`;
  if (!w) return `<tr><td>${place}</td><td colspan="3"><span>Beyond the forecast</span></td></tr>`;
  return `<tr><td>${place}<span>${describe(w.code)}</span></td>`
    + cell(degrees(w.temp), w.feels === null ? '' : degrees(w.feels))
    + cell(wet(w.rain), w.chance === null ? '' : `${w.chance}%`)
    + `${cell(Math.round(w.gusts), w.from === null ? '' : compass(w.from))}</tr>`;
}

/** The whole route on another day or at another time. `sum` is null beyond the forecast. */
function outingRow({ label, chosen, pick }, sum) {
  const sky = !sum ? 'Beyond the forecast' : sum.storm ? 'Thunderstorm' : describe(sum.code);
  const figures = sum
    ? `<td>${degrees(sum.low)} to ${degrees(sum.high)}</td><td>${wet(sum.rain)}</td><td>${Math.round(sum.gusts)}</td>`
    : '<td colspan="3"></td>';
  return `<tr${chosen ? ' class="now"' : ''}><td><button ${pick}${chosen ? ' aria-current="true"' : ''}>${label}</button>`
    + `<span>${sky}</span></td>${figures}</tr>`;
}

/** The next eight days at the same time. */
function otherDays(start) {
  const now = new Date(), own = $('date').value;
  return Array.from({ length: 8 }, (_, n) => {
    const when = new Date(now.getFullYear(), now.getMonth(), now.getDate() + n, start.getHours(), start.getMinutes());
    const day = isoDay(when);
    return { when, label: dayText.format(when), chosen: day === own, pick: `data-date="${day}"` };
  }).filter((d) => d.when > now || d.chosen);
}

/** The same day at other times, and at the chosen one. */
function otherTimes(start) {
  const times = new Set(['05:00', '07:00', '09:00', '11:00', '13:00', '15:00', timeOf(start)]);
  return [...times].sort().map((time) => {
    const [h, m] = time.split(':'), when = new Date(start.getFullYear(), start.getMonth(), start.getDate(), h, m);
    return { when, label: clock(when), chosen: time === timeOf(start), pick: `data-start="${time}"` };
  });
}

/** A table that opens with a tap. It stays open when the forecast is drawn again. */
function foldable(key, title, rows) {
  const open = $('weather').querySelector(`[data-k="${key}"]`)?.open;
  return `<details data-k="${key}"${open ? ' open' : ''}><summary>${title}</summary><table>${HEAD}<tbody>${rows.join('')}</tbody></table></details>`;
}

/** Whether other forecasts say the same. */
function renderAgreement(spots, services) {
  const a = agreement(services.map((data) => outing(data, spots, startDate()))), box = $('weather-sure');
  if (!a || !box) return;
  const span = ([low, high], show) => (show(low) === show(high) ? show(low) : `${show(low)}–${show(high)}`);
  const gusts = span(a.gusts, (v) => String(Math.round(v)));
  box.hidden = false;
  box.textContent = `${a.differ ? 'Forecasts differ, so look again closer to the day' : 'Forecasts agree'}: `
    + `${span(a.rain, wet)} mm, gusts up to ${gusts} km/h.`;
}

$('weather').addEventListener('click', (e) => {
  const { date, start } = e.target.closest('button')?.dataset ?? {};
  if (date) $('date').value = date;
  if (start) { prefs.start = start; keep(); }
  if (date || start) begin(null); // a plan, also if you had set off
});
