// Water, huts, places to sleep, food and toilets near a route, from OpenStreetMap. Overpass knows most, but is
// often busy; then the map tiles tell almost the same, except for springs.
import { nearest } from './geo.js';
import { placesInTiles } from './tile-places.js';

const RADIUS = 300; // metres either side of the route
export const KINDS = {
  water: { label: 'Water', filters: ['["amenity"~"^(drinking_water|water_point)$"]', '["natural"="spring"]'] },
  hut: {
    label: 'Huts and shelters',
    filters: ['["tourism"~"^(alpine_hut|wilderness_hut)$"]', '["amenity"="shelter"]["shelter_type"!="public_transport"]'],
  },
  sleep: {
    label: 'Places to sleep',
    filters: ['["tourism"~"^(alpine_hut|wilderness_hut|hostel|guest_house|hotel|camp_site)$"]'],
  },
  food: {
    label: 'Food and shops',
    filters: ['["amenity"~"^(restaurant|cafe)$"]', '["shop"~"^(supermarket|convenience|bakery)$"]'],
  },
  toilet: { label: 'Toilets', filters: ['["amenity"="toilets"]'] },
};
const NAMES = {
  drinking_water: 'Drinking water', water_point: 'Water point', spring: 'Spring', alpine_hut: 'Mountain hut',
  wilderness_hut: 'Wilderness hut', shelter: 'Shelter', restaurant: 'Restaurant', cafe: 'Café', supermarket: 'Supermarket',
  convenience: 'Small shop', bakery: 'Bakery', toilets: 'Toilets',
  hostel: 'Hostel', guest_house: 'Guest house', hotel: 'Hotel', camp_site: 'Campsite',
};
const TYPES = { // what the map tiles call them
  water: ['drinking_water', 'water_point'], hut: ['alpine_hut', 'wilderness_hut', 'shelter'],
  sleep: ['alpine_hut', 'wilderness_hut', 'hostel', 'guest_house', 'hotel', 'camp_site'],
  food: ['restaurant', 'cafe', 'supermarket', 'convenience', 'bakery'], toilet: ['toilets'],
};
const PATIENCE = 5000; // milliseconds before looking in the tiles instead
const RETRY = 15000;
const cache = new Map();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function queryFor(samples, kinds, radius) {
  const count = Math.min(samples.length, 250, Math.max(80, Math.round(samples.at(-1).d / 300)));
  const line = Array.from({ length: count }, (_, i) => samples[Math.round((i * (samples.length - 1)) / (count - 1))])
    .map((s) => `${s.lat.toFixed(4)},${s.lng.toFixed(4)}`).join(',');
  const body = kinds.flatMap((k) => KINDS[k].filters.map((f) => `nwr${f}(around:${radius + 200},${line});`)).join('');
  return `[out:json][timeout:20];(${body});out center 400;`;
}
async function overpass(query) {
  if (cache.has(query)) return cache.get(query);
  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error(`Overpass ${res.status}`);
  const found = (await res.json()).elements.map((e) => {
    const t = e.tags ?? {};
    return {
      type: e.type,
      id: e.id,
      lon: e.lon ?? e.center?.lon,
      lat: e.lat ?? e.center?.lat,
      name: t.name,
      closed: t.access === 'private',
      drinkable: t.drinking_water,
      what: t.natural === 'spring' ? 'spring' : t.tourism ?? t.shop ?? t.amenity,
    };
  });
  if (cache.size > 20) cache.clear();
  cache.set(query, found);
  return found;
}

/** In route order, each with `index` (sample) and `off` (metres). */
function along(found, samples, kinds, radius, partial) {
  return found.flatMap(({ type: object, id, lon: lng, lat, what: type, name, closed, drinkable }) => {
    if (lng === undefined || closed) return [];
    const kind = type === 'spring' || /water/.test(type) ? 'water'
      : type === 'toilets' ? 'toilet'
      : /hut|shelter/.test(type) ? 'hut'
      : /hostel|guest_house|hotel|camp_site/.test(type) && kinds.includes('sleep') ? 'sleep'
      : 'food';
    const what = NAMES[type] ?? KINDS[kind].label;
    const { index, off } = nearest(samples, [lng, lat]);
    if (off > radius) return [];
    // Many Spanish fountains carry the warning only in their name.
    const note = drinkable === 'no' || /no potable|ez edangarria/i.test(name) ? 'Not drinkable'
      : (type === 'spring' && drinkable !== 'yes') || /sin garant|no tratada|sin tratar/i.test(name) ? 'May not be drinkable'
      : type === 'shelter' && partial ? 'May be a bus shelter' : '';
    return [{ id: `${object}${id}`, lng, lat, kind, type, name: name ?? what, what, note, index, off }];
  }).sort((a, b) => a.index - b.index).slice(0, 150);
}

/**
 * { places, partial, later }: places of the given kinds near a route. `partial` ones come from the map
 * tiles, and `later` is then a promise of the full list, or of null.
 */
export async function placesAlong(samples, kinds, radius = RADIUS, { patience = PATIENCE, retry = RETRY } = {}) {
  if (!kinds.length) return { places: [], partial: false };
  const query = queryFor(samples, kinds, radius), full = overpass(query);
  const first = await Promise.race([full.then((found) => ({ found }), () => ({ failed: true })), wait(patience)]);
  if (first?.found) return { places: along(first.found, samples, kinds, radius, false), partial: false };
  let found;
  try { found = await placesInTiles(samples, radius); } catch (e) {
    if (first?.failed) throw e;
    return { places: along(await full, samples, kinds, radius, false), partial: false };
  }
  const wanted = new Set(kinds.flatMap((k) => TYPES[k]));
  const again = first?.failed ? wait(retry).then(() => overpass(query)) : full;
  const later = again.then((all) => along(all, samples, kinds, radius, false), () => null);
  return { places: along(found.filter((p) => wanted.has(p.what)), samples, kinds, radius, true), partial: true, later };
}

/** The longest stretch without water that is safe to drink: { from, to } in metres. */
export function dryStretch(places, samples) {
  const taps = places.filter((p) => p.kind === 'water' && !p.note).map((p) => samples[p.index].d);
  const stops = [0, ...taps, samples.at(-1).d];
  let best = { from: 0, to: 0 };
  for (let i = 1; i < stops.length; i++) {
    const from = stops[i - 1], to = stops[i];
    if (to - from > best.to - best.from) best = { from, to };
  }
  return best;
}
