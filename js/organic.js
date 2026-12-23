// The Organic Maps look, on the same data as the Outdoor map.
// Colours and line patterns adapted from the outdoor style of Organic Maps (data/styles, changed):
// Copyright 2020 My.com B.V. (Mail.Ru Group), 2020-2026 Organic Maps Contributors.
// Apache License 2.0, https://www.apache.org/licenses/LICENSE-2.0
import { OUTDOOR } from './outdoor.js';

const width = (...stops) => ['interpolate', ['linear'], ['zoom'], ...stops];
const kind = (of, yes, no) => ['match', ['get', 'class'], of, yes, no];
const height = (step, yes, no) => ['case', ['==', ['%', ['get', 'ele'], step], 0], yes, no];
const label = (color, halo = '#fff') => ({ 'text-color': color, 'text-halo-color': halo, 'text-halo-width': 1.3 });

// Changed paint per layer; null removes a layer of the Outdoor map.
const PAINT = {
  land: { 'background-color': '#e3e1d2' },
  farmland: { 'fill-color': '#e4dead' },
  grass: { 'fill-color': '#c6cf93' },
  wood: { 'fill-color': '#aabf65' },
  rock: { 'fill-color': '#d9d2bf' },
  sand: { 'fill-color': '#fcec7e' },
  ice: { 'fill-color': '#fff' },
  built: { 'fill-color': '#e0d8be' },
  quarry: { 'fill-color': '#e4e2eb' },
  relief: { 'hillshade-exaggeration': 0.28, 'hillshade-shadow-color': '#4c5a35', 'hillshade-highlight-color': '#fffdf0', 'hillshade-accent-color': '#7b8454' },
  contour: { 'line-color': '#496149', 'line-opacity': height(100, 0.45, height(50, 0.32, 0.2)), 'line-width': height(100, 1.1, 0.8) },
  water: { 'fill-color': '#8bd3e0' },
  streams: { 'line-color': '#36b0bf', 'line-width': width(10, kind('river', 1.4, 0), 12, kind('river', 2, 1), 14, kind('river', 3.5, 1.8), 16, kind('river', 4.6, 2.4)) },
  buildings: { 'fill-color': '#c9c8bb' },
  borders: { 'line-color': '#63635c' },
  rail: { 'line-color': '#818071' },
  'path-edge': null,
  path: {
    'line-color': ['match', ['get', 'subclass'], 'cycleway', '#534deb', ['footway', 'pedestrian', 'steps'], '#f7f5ea', '#a05012'],
    'line-width': width(12, 1.1, 13, 1.3, 14, 1.6, 15, 2, 16, 2.6, 18, 4), 'line-dasharray': [2.9, 1.6],
  },
  'track-edge': null,
  track: { 'line-color': '#635730', 'line-width': width(11, 1.1, 13, 1.6, 14, 2, 15, 2.5, 16, 3.2, 18, 5), 'line-dasharray': [3.6, 1.4] },
  'minor-edge': { 'line-color': '#b9b7a6' },
  'mid-edge': { 'line-color': kind('secondary', '#c98a1c', '#b0ae9c') },
  'major-edge': { 'line-color': '#c0601c' },
  'motorway-edge': { 'line-color': '#b84e16' },
  minor: { 'line-color': '#f2f2f2' },
  mid: { 'line-color': kind('secondary', '#ffb226', '#f7f7f7') },
  major: { 'line-color': kind('trunk', '#ff7326', '#ff8726') },
  motorway: { 'line-color': '#ff7326' },
  'contour-label': label('#496149', 'rgba(237,235,219,.8)'),
  'stream-name': label('#2f7f9c', 'rgba(255,255,255,.6)'),
  'water-name': label('#2f7f9c', 'rgba(255,255,255,.6)'),
  'road-name': label('#333'),
  'park-name': label('#3a7921', 'rgba(255,255,255,.7)'),
  hamlet: label('#555'),
  village: label('#222'),
  city: label('#222'),
};

export const ORGANIC = {
  ...OUTDOOR,
  sources: {
    ...OUTDOOR.sources,
    contours: { ...OUTDOOR.sources.contours, attribution: 'Style after <a href="https://organicmaps.app">Organic Maps</a>' },
  },
  layers: OUTDOOR.layers.filter((l) => PAINT[l.id] !== null).map((l) => (PAINT[l.id] ? {
    ...l, paint: { ...l.paint, ...PAINT[l.id] },
    ...(PAINT[l.id]['line-dasharray'] && { layout: { ...l.layout, 'line-cap': 'butt' } }),
  } : l)),
};
