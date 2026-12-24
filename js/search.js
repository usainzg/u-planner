// Place search. Photon (https://photon.komoot.io) answers while you type, forgives typos and prefers
// what is near; Nominatim adds streets and addresses once you press Enter. Both use OpenStreetMap.
/** What Photon is asked for while typing. */
const TAGS = [
  'place', 'natural', 'mountain_pass', 'waterway', 'railway:station', 'amenity:shelter', 'amenity:parking', 'historic',
  'tourism:alpine_hut', 'tourism:wilderness_hut', 'tourism:camp_site', 'tourism:hostel', 'tourism:viewpoint',
  'tourism:attraction',
];
/** What each kind is called on screen. */
const KIND = {
  // Mountains
  peak: 'Peak',
  volcano: 'Peak',
  saddle: 'Pass',
  mountain_pass: 'Pass',
  ridge: 'Ridge',
  cliff: 'Cliff',
  cave_entrance: 'Cave',
  valley: 'Valley',
  glacier: 'Glacier',
  // Water and woods
  spring: 'Spring',
  beach: 'Beach',
  wood: 'Forest',
  water: 'Lake',
  bay: 'Bay',
  river: 'River',
  stream: 'Stream',
  waterfall: 'Waterfall',
  dam: 'Dam',
  island: 'Island',
  // To sleep, see or park
  alpine_hut: 'Mountain hut',
  wilderness_hut: 'Wilderness hut',
  shelter: 'Shelter',
  camp_site: 'Campsite',
  hostel: 'Hostel',
  viewpoint: 'Viewpoint',
  attraction: 'Sight',
  parking: 'Car park',
  station: 'Station',
  castle: 'Castle',
  ruins: 'Ruins',
  monument: 'Monument',
  archaeological_site: 'Ancient site',
  wayside_shrine: 'Shrine',
  // Where people live
  city: 'City',
  town: 'Town',
  village: 'Village',
  hamlet: 'Hamlet',
  suburb: 'District',
  locality: 'Locality',
  municipality: 'Municipality',
  isolated_dwelling: 'Farm',
  farm: 'Farm',
};
const FIRST = new Set(['Peak', 'Pass', 'Mountain hut', 'Wilderness hut', 'City', 'Town', 'Village']);
const AHEAD = 4; // places that those may overtake
const FAR = 300e3; // metres: further away, only what begins with the text, and last
const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const begins = (r, text) => plain(r.name).startsWith(plain(text));
const apart = (a, b) => Math.hypot(a.at[1] - b.at[1], (a.at[0] - b.at[0]) * Math.cos((a.at[1] * Math.PI) / 180)) * 111320;
const same = (a, b) => plain(a.name) === plain(b.name) && (a.kind === b.kind ? apart(a, b) < 5000 : apart(a, b) < 300);
const distinct = (list) => list.filter((r, i) => !list.slice(0, i).some((o) => same(o, r)));

/** { name, kind, where, at: [lng, lat], box? } from Photon's answer, best first. */
export function readPhoton(features, text = '', near = null, most = 7) {
  const list = features.flatMap(({ properties: p, geometry }) => {
    if (!p.name || p.osm_value === 'house') return [];
    const kind = p.osm_key === 'mountain_pass' ? 'Pass' : KIND[p.osm_value];
    if (!kind) return [];
    const far = near && apart({ at: near }, { at: geometry.coordinates }) > FAR;
    if (far && !begins({ name: p.name }, text)) return [];
    const { extent: e } = p;
    const parts = new Set([p.city ?? p.county, p.state, p.countrycode === 'ES' ? '' : p.country]);
    const where = [...parts].filter((w) => w && w !== p.name).join(', ');
    return [{ far, name: p.name, kind, where, at: geometry.coordinates, ...(e && { box: [[e[0], e[3]], [e[2], e[1]]] }) }];
  });
  return distinct(list.map((r, i) => [r, i - (FIRST.has(r.kind) ? AHEAD : 0) + (r.far ? 100 : 0)])
    .sort((a, b) => a[1] - b[1])
    .map(([{ far, ...r }]) => r)).slice(0, most);
}
export function readNominatim(found) {
  return found.map((r) => {
    const [name, ...rest] = r.display_name.split(', '), [s, n, w, e] = r.boundingbox.map(Number);
    return { name, kind: '', where: rest.join(', '), at: [+r.lon, +r.lat], box: [[w, s], [e, n]] };
  });
}
/** Places and addresses together. If no place begins with the text, it was probably an address. */
export function merge(list, more, text) {
  const extra = more.filter((r) => !list.some((o) => plain(o.name) === plain(r.name) && apart(o, r) < 5000));
  return list.some((r) => begins(r, text)) ? [...list, ...extra] : [...extra, ...list];
}

/** "43.05, -2.75" as [lng, lat], or null. */
export function coordinates(text) {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*°?\s*[, ;]\s*(-?\d+(?:\.\d+)?)\s*°?\s*$/.exec(text);
  return m && Math.abs(m[1]) <= 85 && Math.abs(m[2]) <= 180 ? [+m[2], +m[1]] : null;
}

const cache = new Map();
async function ask(url, signal, timeout) {
  if (cache.has(url)) return cache.get(url);
  const res = await fetch(url, { signal: AbortSignal.any([AbortSignal.timeout(timeout), signal]) });
  if (!res.ok) throw new Error(`Search ${res.status}`);
  const answer = await res.json();
  if (cache.size > 50) cache.clear();
  cache.set(url, answer);
  return answer;
}
/** `near` is the middle of the map; only about where it is gets sent. */
export async function suggest(text, near, signal) {
  const q = new URLSearchParams({
    q: text,
    limit: 15,
    lat: near[1].toFixed(1),
    lon: near[0].toFixed(1),
    zoom: 9,
    location_bias_scale: 0.4,
  });
  for (const t of TAGS) q.append('osm_tag', t);
  return readPhoton((await ask(`https://photon.komoot.io/api/?${q}`, signal, 6000)).features, text, near);
}
export async function addresses(text, near, signal) {
  const [x, y] = near.map((n) => +n.toFixed(1));
  const q = new URLSearchParams({
    q: text,
    format: 'jsonv2',
    limit: 6,
    viewbox: [x - 1, y + 0.7, x + 1, y - 0.7].map((n) => n.toFixed(1)),
  });
  return readNominatim(await ask(`https://nominatim.openstreetmap.org/search?${q}`, signal, 12000));
}
