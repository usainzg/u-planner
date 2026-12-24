// Writes and reads GPX files, with stops as waypoints and turns that Suunto watches announce.
import { esc } from './format.js';
import { onLine } from './geo.js';
import { TURNS } from './turns.js';

const OWN = 'https://usainzg.github.io/u-planner/gpx';
const NEAR = 500; // metres within which a stop belongs to the route

/** Kinds of stop, named as Suunto watches know them. https://apizone.suunto.com/route-description */
export const STOP_TYPES = {
  Waypoint: 'Stop', Aid_station: 'Aid station', Water_point: 'Water', Food: 'Food', Lodging: 'Hut', Camp: 'Camp',
  Peak: 'Peak', Sight: 'Viewpoint', Danger: 'Danger', Parking: 'Parking',
};
export const stopType = (t) => {
  const key = Object.keys(STOP_TYPES).find((k) => k.toLowerCase() === String(t).trim().toLowerCase());
  return key ?? 'Waypoint';
};

const GIVEN = new RegExp(`^(${Object.values(STOP_TYPES).join('|')})( \\d+)?$`);
/** Whether the app made up this name, as in "Stop 3", so that a better one may take its place. */
export const isGiven = (name) => GIVEN.test(name);
/** A name for a new stop, or one that changes kind: "Peak", then "Peak 2". Plain stops always have a number. */
export function givenName(type, others) {
  const kind = STOP_TYPES[stopType(type)], taken = new Set(others.map((s) => s.name));
  if (kind !== STOP_TYPES.Waypoint && !taken.has(kind)) return kind;
  let n = kind === STOP_TYPES.Waypoint ? others.length + 1 : 2;
  while (taken.has(`${kind} ${n}`)) n++;
  return `${kind} ${n}`;
}

/**
 * Suunto only shows waypoints whose coordinates equal a point of the track, so stops are moved onto
 * the line, which gets an extra point there. Turns are named on the track points themselves: a
 * route can pass one junction twice and turn differently. `turns` are [index in coords, type].
 */
export function toGpx(name, coords, stops = [], turns = []) {
  const at = ([lng, lat]) => `lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}"`;
  const point = (c, type) => {
    const ele = Number.isFinite(c[2]) ? `<ele>${c[2].toFixed(1)}</ele>` : '';
    const turn = type ? `<name>${TURNS[type]}</name><type>${type}</type>` : '';
    return `<trkpt ${at(c)}>${ele}${turn}</trkpt>`;
  };
  const extra = new Map(), turnAt = new Map(turns);
  const waypoints = stops.map((s) => {
    const own = [s.lng, s.lat], hit = onLine(coords, own);
    let pos = own;
    if (hit && hit.off <= NEAR) {
      const ends = [coords[hit.index], coords[hit.index + 1]];
      pos = ends.find((c) => at(c) === at(hit.pos)) ?? hit.pos;
      if (pos === hit.pos) extra.set(hit.index, [...(extra.get(hit.index) ?? []), hit]);
    }
    // Where the place really is, for opening this file here again.
    const real = at(pos) === at(own) ? '' : `<extensions><u:place ${at(own)}/></extensions>`;
    return `<wpt ${at(pos)}><name>${esc(s.name)}</name><type>${stopType(s.type)}</type>${real}</wpt>\n`;
  });
  const points = coords.flatMap((c, i) => [
    point(c, turnAt.get(i)),
    ...(extra.get(i) ?? []).sort((a, b) => a.t - b.t).map((hit) => point(hit.pos)),
  ]);
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="u-planner" xmlns="http://www.topografix.com/GPX/1/1" xmlns:u="${OWN}">
<metadata><name>${esc(name)}</name></metadata>
${waypoints.join('')}<trk><name>${esc(name)}</name><trkseg>
${points.join('\n')}
</trkseg></trk>
</gpx>
`;
}

export function fromGpx(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('This file is not valid GPX.');
  const all = (tag) => [...doc.getElementsByTagNameNS('*', tag)];
  const nodes = all('trkpt').length ? all('trkpt') : all('rtept');
  const position = (n) => {
    const lng = parseFloat(n.getAttribute('lon')), lat = parseFloat(n.getAttribute('lat'));
    return Math.abs(lng) <= 180 && Math.abs(lat) <= 85 ? { lng, lat } : null;
  };
  const coords = [];
  for (const n of nodes) {
    const p = position(n), last = coords.at(-1);
    if (!p || (last && last[0] === p.lng && last[1] === p.lat)) continue;
    const ele = parseFloat(n.getElementsByTagNameNS('*', 'ele')[0]?.textContent);
    coords.push([p.lng, p.lat, Number.isFinite(ele) ? ele : null]);
  }
  if (coords.length < 2) throw new Error('This GPX file has no track or route in it.');
  const owner = nodes[0].closest('trk, rte');
  const name = [...(owner?.children ?? [])].find((c) => c.localName === 'name')?.textContent
    ?? doc.querySelector('metadata > name')?.textContent ?? '';
  const stops = all('wpt').flatMap((n) => {
    const real = n.getElementsByTagNameNS(OWN, 'place')[0];
    const p = (real && position(real)) ?? position(n);
    const child = (tag) => n.getElementsByTagNameNS('*', tag)[0]?.textContent.trim() ?? '';
    return p ? [{ ...p, name: child('name'), type: stopType(child('type')) }] : [];
  });
  return { name: name.trim(), coords, stops };
}
