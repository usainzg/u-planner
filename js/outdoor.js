// The Outdoor base map: OpenStreetMap data from OpenFreeMap, with hillshading, contours and peaks.
import { DEM_URL } from './elevation.js';

const FONT = ['Noto Sans Regular'], BOLD = ['Noto Sans Bold'], ITALIC = ['Noto Sans Italic'];
const NAME = ['coalesce', ['get', 'name'], ['get', 'name:latin']];
const by = (...stops) => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops];
const cls = (...names) => ['in', ['get', 'class'], ['literal', names]];
const halo = (color = '#fff') => ({ 'text-halo-color': color, 'text-halo-width': 1.4 });
const tunnel = ['==', ['get', 'brunnel'], 'tunnel'];

const fill = (id, layer, filter, color, more = {}) => ({
  id,
  type: 'fill',
  source: 'osm',
  'source-layer': layer,
  ...(filter && { filter }),
  paint: { 'fill-color': color, 'fill-antialias': false, ...more },
});
const road = (id, filter, color, width, more = {}, minzoom = 5) => ({
  id,
  type: 'line',
  source: 'osm',
  'source-layer': 'transportation',
  filter: ['all', ['!', tunnel], filter],
  minzoom,
  layout: { 'line-join': 'round', 'line-cap': more['line-dasharray'] ? 'butt' : 'round' },
  paint: { 'line-color': color, 'line-width': width, ...more },
});
const PATH = cls('path'), TRACK = cls('track');
const MINOR = cls('minor', 'service');
const MID = cls('tertiary', 'secondary');
const MAJOR = cls('primary', 'trunk');
const MOTORWAY = cls('motorway');
const text = (id, layer, filter, layout, paint, minzoom = 0) => ({
  id,
  type: 'symbol',
  source: 'osm',
  'source-layer': layer,
  ...(filter && { filter }),
  minzoom,
  layout: { 'text-field': NAME, 'text-font': FONT, 'text-size': 12, 'text-max-width': 8, ...layout },
  paint,
});
/** A pin with a label to its right. */
const pin = (id, layer, filter, icon, color, minzoom, field = NAME, more = {}) => text(id, layer, filter, {
  'icon-image': icon,
  'icon-size': 1,
  'text-field': field,
  'text-font': BOLD,
  'text-size': 12,
  'text-anchor': 'left',
  'text-justify': 'left',
  'text-offset': [1.1, 0],
  'text-optional': true,
  'text-max-width': 9,
  ...more,
}, { 'text-color': color, ...halo('rgba(255,255,255,.85)') }, minzoom);

export const OUTDOOR = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    osm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
    relief: {
      type: 'raster-dem',
      encoding: 'terrarium',
      tileSize: 256,
      maxzoom: 13,
      tiles: [DEM_URL],
      attribution: 'Elevation: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Mapzen/Tilezen</a>',
    },
    contours: { type: 'vector', tiles: ['contour://{z}/{x}/{y}'], minzoom: 11, maxzoom: 13 },
  },
  layers: [
    { id: 'land', type: 'background', paint: { 'background-color': '#c9dfae' } },
    fill('farmland', 'landcover', cls('farmland'), '#d5dfa6'),
    fill('grass', 'landcover', cls('grass'), '#bcd694'),
    fill('wood', 'landcover', cls('wood'), '#96c97e'),
    fill('rock', 'landcover', cls('rock'), '#d9d8d0'),
    fill('sand', 'landcover', cls('sand'), '#f0e6bd'),
    fill('ice', 'landcover', cls('ice'), '#eef6fa'),
    fill('built', 'landuse', cls('residential', 'commercial', 'industrial', 'retail'), '#e4e7dc'),
    fill('quarry', 'landuse', cls('quarry'), '#d8d2c6'),
    {
      id: 'relief',
      type: 'hillshade',
      source: 'relief',
      paint: {
        'hillshade-exaggeration': 0.45,
        'hillshade-shadow-color': '#2f5230',
        'hillshade-highlight-color': '#fffbe0',
        'hillshade-accent-color': '#5b7f4a',
      },
    },
    {
      id: 'contour',
      type: 'line',
      source: 'contours',
      'source-layer': 'contour',
      filter: ['any', ['>=', ['zoom'], 14], ['==', ['%', ['get', 'ele'], 50], 0]],
      paint: {
        'line-color': '#a8703a',
        'line-opacity': ['case', ['==', ['%', ['get', 'ele'], 50], 0], 0.5, 0.22],
        'line-width': ['case', ['==', ['%', ['get', 'ele'], 50], 0], 1, 0.7],
      },
    },
    fill('water', 'water', ['!', tunnel], '#7fc0ea', { 'fill-antialias': true }),
    {
      id: 'streams',
      type: 'line',
      source: 'osm',
      'source-layer': 'waterway',
      filter: ['!', tunnel],
      paint: {
        'line-color': '#79bbe6',
        'line-width': [
          'interpolate',
          ['exponential', 1.4],
          ['zoom'],
          9,
          ['match', ['get', 'class'], 'river', 1, 0.2],
          14,
          ['match', ['get', 'class'], 'river', 3, 1.4],
          18,
          ['match', ['get', 'class'], 'river', 14, 4],
        ],
      },
    },
    fill('buildings', 'building', null, '#cfd0c6', { 'fill-antialias': true }),
    {
      id: 'borders',
      type: 'line',
      source: 'osm',
      'source-layer': 'boundary',
      filter: ['all', ['<=', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]],
      paint: { 'line-color': '#7d7f86', 'line-dasharray': [4, 2], 'line-width': 1, 'line-opacity': 0.6 },
    },
    road('rail', cls('rail'), '#8b8d8f', by(9, 0.6, 16, 2.5), { 'line-dasharray': [5, 2] }, 9),
    road('path-edge', PATH, 'rgba(255,255,255,.45)', by(12, 1, 15, 3.4, 18, 6), {}, 12.5),
    road('path', PATH, '#2f7a45', by(12, 0.8, 15, 1.5, 18, 3), { 'line-dasharray': [3, 1.6] }, 12),
    road('track-edge', TRACK, '#b08a63', by(11, 0.8, 15, 3.4, 18, 9), {}, 11.5),
    road('track', TRACK, '#fbf1e6', by(11, 0.4, 15, 2.2, 18, 7), {}, 11.5),
    road('minor-edge', MINOR, '#a9a393', by(12, 0.8, 15, 5, 18, 17), {}, 12),
    road('mid-edge', MID, '#a39c8b', by(8, 0.6, 12, 3, 15, 8, 18, 24), {}, 8),
    road('major-edge', MAJOR, '#a8925a', by(6, 0.6, 12, 4, 15, 10, 18, 28), {}, 6),
    road('motorway-edge', MOTORWAY, '#a87b3c', by(5, 0.8, 12, 5, 15, 12, 18, 32)),
    road('minor', MINOR, '#fff', by(12, 0.5, 15, 3.6, 18, 14), {}, 12),
    road('mid', MID, '#fff', by(8, 0.4, 12, 2, 15, 6, 18, 21), {}, 8),
    road('major', MAJOR, '#fdeeb5', by(6, 0.4, 12, 2.8, 15, 8, 18, 25), {}, 6),
    road('motorway', MOTORWAY, '#f8cf85', by(5, 0.5, 12, 3.6, 15, 9.5, 18, 28)),
    {
      id: 'contour-label',
      type: 'symbol',
      source: 'contours',
      'source-layer': 'contour',
      minzoom: 12.5,
      filter: ['==', ['%', ['get', 'ele'], 50], 0],
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 260,
        'text-field': ['concat', ['to-string', ['get', 'ele']], ' m'],
        'text-font': FONT,
        'text-size': 10,
        'text-padding': 12,
      },
      paint: { 'text-color': '#9a6129', ...halo('rgba(235,243,216,.8)') },
    },
    text('stream-name', 'waterway', null,
      { 'symbol-placement': 'line', 'symbol-spacing': 400, 'text-font': ITALIC, 'text-size': 11 },
      { 'text-color': '#2f7fb8', ...halo('rgba(255,255,255,.6)') }, 13),
    text('road-name', 'transportation_name', cls('minor', 'service', 'tertiary', 'secondary', 'primary', 'trunk', 'track', 'path'),
      { 'symbol-placement': 'line', 'symbol-spacing': 350, 'text-size': 11 },
      { 'text-color': '#4c4a43', ...halo() }, 14),
    text('water-name', 'water_name', null,
      { 'text-font': ITALIC, 'text-size': 12 },
      { 'text-color': '#2272ab', ...halo('rgba(255,255,255,.6)') }, 9),
    text('park-name', 'park', ['has', 'name'],
      { 'text-font': ITALIC, 'text-size': 12, 'text-padding': 40 },
      { 'text-color': '#37693a', ...halo('rgba(255,255,255,.7)') }, 10),
    pin('spring', 'poi', ['in', ['get', 'subclass'], ['literal', ['drinking_water', 'spring']]], 'o-water', '#1f6fae', 14, ''),
    pin('view', 'poi', ['==', ['get', 'subclass'], 'viewpoint'], 'o-view', '#1f6fae', 14, ''),
    pin('picnic', 'poi', ['==', ['get', 'subclass'], 'picnic_site'], 'o-picnic', '#6d6418', 14),
    pin('shelter', 'poi', ['in', ['get', 'subclass'], ['literal', ['alpine_hut', 'wilderness_hut', 'shelter']]],
      'o-hut', '#7a4a1d', 14),
    text('hamlet', 'place', cls('hamlet', 'suburb', 'neighbourhood', 'quarter', 'isolated_dwelling', 'locality'),
      { 'text-size': 12 },
      { 'text-color': '#44463f', ...halo() }, 13),
    pin('peak', 'mountain_peak', cls('peak', 'volcano', 'saddle'), 'o-peak', '#3b3d3c', 11,
      ['case', ['has', 'ele'], ['concat', NAME, '\n', ['to-string', ['round', ['to-number', ['get', 'ele']]]], ' m'], NAME],
      { 'symbol-sort-key': ['-', 0, ['to-number', ['get', 'ele'], 0]] }),
    text('village', 'place', cls('village', 'town'),
      { 'text-font': BOLD, 'text-size': by(9, 11, 15, 16) },
      { 'text-color': '#2c2e2a', ...halo() }, 9),
    text('city', 'place', cls('city'),
      { 'text-font': BOLD, 'text-size': by(5, 12, 13, 20) },
      { 'text-color': '#22241f', ...halo() }, 5),
    text('country', 'place', cls('country'), { 'text-font': BOLD, 'text-size': 14 }, { 'text-color': '#22241f', ...halo() }, 2),
  ],
};
const PINS = {
  'o-peak': ['#4a4d4b', 'M5 14.500 9 7l2.200 3.600L12.500 9l3 5.500z'],
  'o-water': ['#2f8fdc', 'M10 5c2.500 3.400 3.800 5 3.800 6.800a3.800 3.800 0 0 1-7.600 0C6.200 10 7.500 8.400 10 5z'],
  'o-view': [
    '#2f7fd0',
    'M4.500 10C6 7.600 8 6.500 10 6.500s4 1.100 5.500 3.500c-1.500 2.400-3.500 3.500-5.500 3.500S6 12.400 4.500 10zM10 8.200a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600z',
  ],
  'o-picnic': ['#8a7f1f', 'M6 7h8v1.500h-1.400l.8 2H16V12h-2l1 2.500h-1.500l-1-2.500h-5l-1 2.500H5L6 12H4v-1.500h2.600l.8-2H6z'],
  'o-hut': ['#8f5524', 'M10 5 4.500 9.800H6.500V14.500h7V9.800h2z'],
};
/** Draw a pin symbol on request, as pixels for the map. */
export function outdoorPin(id) {
  const [color, shape] = PINS[id] ?? [];
  if (!color) return null;
  const c = new OffscreenCanvas(48, 48).getContext('2d', { willReadFrequently: true });
  c.scale(2.4, 2.4);
  c.fillStyle = '#fff'; c.beginPath(); c.arc(10, 10, 9.5, 0, 7); c.fill();
  c.fillStyle = color; c.beginPath(); c.arc(10, 10, 8.3, 0, 7); c.fill();
  c.fillStyle = '#fff'; c.fill(new Path2D(shape), 'evenodd');
  return c.getImageData(0, 0, 48, 48);
}

let worker, last = 0;
const waiting = new Map();
/** MapLibre protocol handler for contour://z/x/y. */
export function contourTile({ url }) {
  if (!worker) {
    worker = new Worker(new URL('./contour-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const { resolve, reject } = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) reject(new Error(data.error)); else resolve({ data: data.buffer });
    };
  }
  const [z, x, y] = url.replace('contour://', '').split('/').map(Number);
  return new Promise((resolve, reject) => {
    waiting.set(++last, { resolve, reject });
    worker.postMessage({ id: last, z, x, y });
  });
}
