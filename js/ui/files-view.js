// Export GPX, Import GPX and Profile image.
import { cutLine } from '../days.js';
import { withElevation } from '../elevation.js';
import { climbs } from '../geo.js';
import { fromGpx, toGpx } from '../gpx.js';
import { pointsFromTrack } from '../planner.js';
import { routeTurns } from '../turns.js';
import { analysis, stops } from './render.js';
import { fit, planner } from './screen.js';
import { $, click, download, drawer, fileName, plural, prefs, toast } from './shared.js';

/** The whole route, or one entry of `days`. */
export async function exportGpx(day) {
  if (prefs.turns && !(await findTurns())) return;
  const legs = planner.legs(), title = planner.state.name.trim() || 'Route', name = day ? `${title}, day ${day.n}` : title;
  let coords = planner.coords(), turns = prefs.turns ? routeTurns(legs) : [], inside = stops;
  if (day) {
    const from = analysis.samples[day.from].d, to = analysis.samples[day.to].d;
    inside = stops.filter((s) => s.at && s.at.d >= from && s.at.d <= to);
    ({ coords, turns } = cutLine(coords, turns, from, to));
  }
  if (prefs.turns) {
    const missing = legs.some((l) => !l.turns) ? ' Turns are not known for imported parts.' : '';
    toast(`GPX saved with ${plural(inside.length, 'stop')} and ${plural(turns.length, 'turn')}.${missing}`);
  }
  download(toGpx(name, coords, inside, turns), 'application/gpx+xml', `${fileName(name)}.gpx`);
}

/** Looks up turns that are not known yet. False if the route changed while doing so. */
async function findTurns() {
  const before = planner.state;
  if (!planner.legs().some((l, i) => !l.turns && !before.points[i + 1].track)) return true;
  toast('Looking up the turns of this route…');
  $('export').disabled = true;
  await planner.findTurns().catch(() => {}); // without them the file is still good
  $('export').disabled = !planner.ready;
  if (planner.state === before) return true;
  toast('The route changed meanwhile. Export it again.');
  return false;
}

async function exportPoster() {
  const name = planner.state.name.trim() || 'Route', data = { name, analysis, stops, climbs: climbs(analysis), by: prefs.by };
  const poster = await import('../poster.js').catch(() => null);
  if (!poster) { toast('The image could not be made. Check your connection.'); return; }
  const { canvas, left } = poster.drawPoster(data);
  canvas.toBlob((blob) => {
    if (!blob) { toast('The image could not be made.'); return; }
    download(blob, 'image/png', `${fileName(name)} profile.png`);
    toast(left ? `Profile image saved. There was no room for ${left} of the stops.` : 'Profile image saved.');
  }, 'image/png');
}

async function importGpx(file) {
  try {
    const gpx = fromGpx(await file.text());
    if (gpx.coords.every((c) => c[2] === null)) {
      toast('Looking up elevation for this file…');
      gpx.coords = await withElevation(gpx.coords);
    }
    planner.commit({
      ...planner.blank(),
      name: gpx.name || file.name.replace(/\.gpx$/i, ''),
      points: pointsFromTrack(gpx.coords),
      stops: gpx.stops.map((s, i) => ({ ...s, name: s.name || `Stop ${i + 1}`, kind: 'stop', id: crypto.randomUUID() })),
    });
    fit();
    drawer(false);
    toast('GPX imported.', 'Undo', () => planner.undo());
  } catch (e) { toast(e.message); }
}

click('export', () => exportGpx());
click('poster', exportPoster);
click('import', () => $('file').click());
$('file').addEventListener('change', (e) => { if (e.target.files[0]) importGpx(e.target.files[0]); e.target.value = ''; });
