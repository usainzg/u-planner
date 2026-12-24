// Details: a route over several days, and Suggest nights.
import { chooseNights } from '../days.js';
import { duration, km, metres } from '../format.js';
import { sunTimes } from '../geo.js';
import { placesAlong } from '../places.js';
import { showClimb } from './breakdown-view.js';
import { exportGpx } from './files-view.js';
import { fresh } from './measure.js';
import { analysis, days } from './render.js';
import { planner } from './screen.js';
import { $, click, esc, plural, toast } from './shared.js';
import { clock, dayText, startDate } from './timing-view.js';
import { undo } from './tools-view.js';

export function renderDays() {
  $('days').innerHTML = days.map(dayRow).join('');
}

function dayRow(d, i) {
  const when = (t) => new Date(startDate().getTime() + t * 1000);
  const start = when(d.start), end = when(d.finish), at = analysis.samples[d.to];
  const sun = sunTimes(start, at.lat, at.lng), notes = [];
  if (sun && start < sun.sunrise) notes.push('Starts before sunrise.');
  if (sun && end > sun.sunset) notes.push('Ends after sunset.');
  const climbed = d.hasElevation ? `${metres(d.up)} m up · ${metres(d.down)} m down · ` : '';
  return `<li><button class="open" data-day="${i}">
        <b>Day ${d.n} · ${km(d.distance)} km</b><span>${esc(d.names.join(' → '))}</span>
        <span>${climbed}${duration(d.moving)}</span>
        <span>${dayText.format(start)}, ${clock(start)}–${clock(end)}</span></button>
      <button data-day-gpx="${i}" aria-label="Export day ${d.n} as GPX">GPX</button>
      ${notes.length ? `<p class="warn">${notes.join(' ')} Bring a headlamp.</p>` : ''}</li>`;
}

/** Splits the route into days, with a stop to sleep at the end of each but the last. */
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

  const nights = chooseNights(samples, places, count), found = nights.filter((n) => n.place).length;
  nights.forEach(({ place, index }, i) => {
    const own = place && kept.find((s) => s.place === place.id);
    if (own) own.night = true; else kept.push(nightStop(place, samples[index], i + 1));
  });
  planner.commit({ stops: kept });

  let message = `Split into ${count} days. No place to sleep found near ${plural(nights.length - found, 'night')}.`;
  if (failed) message = 'The places service is not responding, so the route is split evenly.';
  else if (found === nights.length) message = `Split into ${count} days, with a place to sleep each night.`;
  toast(message, 'Undo', undo);
}

/** A stop at a place to sleep, or on the route itself where there is none. */
function nightStop(place, sample, n) {
  const where = place
    ? { lng: place.lng, lat: place.lat, name: place.name.slice(0, 60), place: place.id }
    : { lng: sample.lng, lat: sample.lat, name: `Night ${n}` };
  const type = !place || place.type === 'camp_site' ? 'Camp' : 'Lodging';
  return { ...where, type, night: true, auto: true, kind: 'stop', id: crypto.randomUUID() };
}

$('days').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b?.dataset.dayGpx) exportGpx(days[b.dataset.dayGpx]);
  else if (b) { const d = days[b.dataset.day]; showClimb({ start: d.from, end: d.to }); }
});

click('day-split', suggestNights);
$('day-count').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.target.blur(); suggestNights(); } });
