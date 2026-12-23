// Water, huts, places to sleep, food and toilets near a route, from OpenStreetMap through Overpass.
import { nearest } from './geo.js';

const RADIUS = 300; // metres either side of the route
export const KINDS = {
  water: { label: 'Water', filters: ['["amenity"~"^(drinking_water|water_point)$"]', '["natural"="spring"]'] },
  hut: { label: 'Huts and shelters', filters: ['["tourism"~"^(alpine_hut|wilderness_hut)$"]', '["amenity"="shelter"]["shelter_type"!="public_transport"]'] },
  sleep: { label: 'Places to sleep', filters: ['["tourism"~"^(alpine_hut|wilderness_hut|hostel|guest_house|hotel|camp_site)$"]'] },
  food: { label: 'Food and shops', filters: ['["amenity"~"^(restaurant|cafe)$"]', '["shop"~"^(supermarket|convenience|bakery)$"]'] },
  toilet: { label: 'Toilets', filters: ['["amenity"="toilets"]'] },
};
const NAMES = {
  drinking_water: 'Drinking water', water_point: 'Water point', spring: 'Spring', alpine_hut: 'Mountain hut',
  wilderness_hut: 'Wilderness hut', shelter: 'Shelter', restaurant: 'Restaurant', cafe: 'Café', supermarket: 'Supermarket',
  convenience: 'Small shop', bakery: 'Bakery', toilets: 'Toilets',
  hostel: 'Hostel', guest_house: 'Guest house', hotel: 'Hotel', camp_site: 'Campsite',
};
const cache = new Map();

/** Places of the given kinds, in route order, each with `index` (sample) and `off` (metres). */
export async function placesAlong(samples, kinds, radius = RADIUS) {
  if (!kinds.length) return [];
  const count = Math.min(samples.length, 250, Math.max(80, Math.round(samples.at(-1).d / 300)));
  const line = Array.from({ length: count }, (_, i) => samples[Math.round((i * (samples.length - 1)) / (count - 1))])
    .map((s) => `${s.lat.toFixed(4)},${s.lng.toFixed(4)}`).join(',');
  const body = kinds.flatMap((k) => KINDS[k].filters.map((f) => `nwr${f}(around:${radius + 200},${line});`)).join('');
  const query = `[out:json][timeout:20];(${body});out center 400;`;
  if (!cache.has(query)) {
    const ask = () => fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(25000),
    });
    let res = await ask();
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 4000)); // briefly busy: one more try
      res = await ask();
    }
    if (!res.ok) throw new Error(`Overpass ${res.status}`);
    if (cache.size > 20) cache.clear();
    cache.set(query, (await res.json()).elements);
  }
  return cache.get(query).flatMap((e) => {
    const t = e.tags ?? {}, lng = e.lon ?? e.center?.lon, lat = e.lat ?? e.center?.lat;
    if (lng === undefined || t.access === 'private') return [];
    const type = t.natural === 'spring' ? 'spring' : t.tourism ?? t.shop ?? t.amenity;
    const kind = type === 'spring' || /water/.test(type) ? 'water' : type === 'toilets' ? 'toilet' : /hut|shelter/.test(type) ? 'hut' : /hostel|guest_house|hotel|camp_site/.test(type) && kinds.includes('sleep') ? 'sleep' : 'food';
    const what = NAMES[type] ?? KINDS[kind].label;
    const { index, off } = nearest(samples, [lng, lat]);
    if (off > radius) return [];
    const note = t.drinking_water === 'no' ? 'Not drinkable' : type === 'spring' && t.drinking_water !== 'yes' ? 'May not be drinkable' : '';
    return [{ id: `${e.type}${e.id}`, lng, lat, kind, type, name: t.name ?? what, what, note, index, off }];
  }).sort((a, b) => a.index - b.index).slice(0, 150);
}
