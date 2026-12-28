// The map: base styles, overlays, the drawn route, and pointer editing.
import { colourRuns } from './colours.js';
import { DEM_URL } from './elevation.js';
import { dist } from './geo.js';
import { ORGANIC } from './organic.js';
import { OUTDOOR, contourTile, outdoorPin } from './outdoor.js';
import { slopeTile } from './slope.js';
import * as maplibregl from '../vendor/maplibre/maplibre-gl.mjs';

maplibregl.addProtocol('slope', slopeTile);
maplibregl.addProtocol('contour', contourTile);

const ROUTE = '#c2006b', HELD = '#0b4fa8', VARIANT = '#00736b';
// Services that cover one region, as [west, south, east, north].
const SPAIN = [-18.4, 27.4, 4.6, 44], EUSKADI = [-3.5, 42.4, -1.7, 43.5];
const raster = (tiles, attribution, maxzoom, bounds) => ({
  version: 8,
  sources: { base: { type: 'raster', tileSize: 256, tiles, attribution, maxzoom, ...(bounds && { bounds }) } },
  layers: [
    { id: 'paper', type: 'background', paint: { 'background-color': '#f2f2ee' } },
    { id: 'base', type: 'raster', source: 'base' },
  ],
});
const wmts = (url, layer, format) => [`${url}?service=WMTS&request=GetTile&version=1.0.0&style=default&tilematrixset=GoogleMapsCompatible&tilematrix={z}&tilecol={x}&tilerow={y}&layer=${layer}&format=image/${format}`];
const IGN = 'CC BY 4.0 <a href="https://www.scne.es">scne.es</a>';
const GEO = '<a href="https://www.geo.euskadi.eus">Eusko Jaurlaritza / Gobierno Vasco. geoEuskadi</a>';

/** Base maps. `area` and `bounds` mark the ones that only cover a region. */
export const BASES = {
  topo: {
    style: raster(['a', 'b', 'c'].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`),
      '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM · style © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)', 17),
  },
  outdoor: { style: OUTDOOR },
  organic: { style: ORGANIC },
  streets: { style: 'https://tiles.openfreemap.org/styles/liberty' },
  ign: {
    area: 'Spain', bounds: SPAIN,
    style: raster(wmts('https://www.ign.es/wmts/mapa-raster', 'MTN', 'jpeg'), `Map: ${IGN}`, 18, SPAIN),
  },
  photo: {
    area: 'Spain', bounds: SPAIN,
    style: raster(wmts('https://www.ign.es/wmts/pnoa-ma', 'OI.OrthoimageCoverage', 'jpeg'), `PNOA photo: ${IGN}`, 19, SPAIN),
  },
  lidar: {
    area: 'Spain', bounds: SPAIN,
    style: raster(wmts('https://wmts-mapa-lidar.idee.es/lidar', 'EL.GridCoverageDSM', 'png'), `LiDAR relief: ${IGN}`, 17, SPAIN),
  },
  euskadi: {
    area: 'the Basque Country', bounds: EUSKADI,
    style: raster(['https://www.geo.euskadi.eus/geoeuskadi/rest/services/U11/WMTS_KARTO/MapServer/WMTS/tile/1.0.0/U11_WMTS_KARTO/default/GoogleMapsCompatible/{z}/{y}/{x}.png'], GEO, 19, EUSKADI),
  },
  euskadiphoto: {
    area: 'the Basque Country', bounds: EUSKADI,
    style: raster(['https://www.geo.euskadi.eus/WMS_ORTOARGAZKIAK?service=WMS&request=GetMap&version=1.3.0&layers=ORTO_EGUNERATUENA_MAS_ACTUALIZADA&styles=&crs=EPSG:3857&bbox={bbox-epsg-3857}&width=256&height=256&format=image/jpeg'], `Photo: ${GEO}`, 19, EUSKADI),
  },
};
/** Whether a base map has anything to show at a position. */
export const covers = (base, [lng, lat]) => {
  const b = BASES[base].bounds;
  return !b || (lng >= b[0] && lng <= b[2] && lat >= b[1] && lat <= b[3]);
};
const empty = { type: 'FeatureCollection', features: [] };
const line = (coordinates, properties = {}) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates } });

function arrow() {
  // Kept off the graphics card, which is slow to hand an image back.
  const c = new OffscreenCanvas(24, 24).getContext('2d', { willReadFrequently: true });
  c.fillStyle = '#5c0033'; c.strokeStyle = '#fff'; c.lineWidth = 2.5; c.lineJoin = 'round';
  c.beginPath(); c.moveTo(5, 3); c.lineTo(21, 12); c.lineTo(5, 21); c.closePath(); c.fill(); c.stroke();
  return c.getImageData(0, 0, 24, 24);
}

export class RouteMap {
  constructor(el, { base, trails, hills, slopes, view, on }) {
    Object.assign(this, { base, trails, hills, slopes, on, markers: [], legs: [], points: [], pins: [] });
    this.map = new maplibregl.Map({
      container: el, style: BASES[base].style, center: view.center, zoom: view.zoom,
      attributionControl: { compact: true }, maxPitch: 0, dragRotate: false,
    });
    const m = this.map;
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    const locate = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true });
    let located = false;
    locate.on('error', (e) => {
      // Brief signal losses are normal once a position has been found.
      if ((e.code ?? e.error?.code) === 1) on.message('Location access is blocked. Allow it for this site in your browser settings.');
      else if (!located) on.message('Could not get your location yet. Try again with a clear view of the sky.');
    });
    locate.on('geolocate', (e) => {
      located = true;
      on.position({ pos: [e.coords.longitude, e.coords.latitude], accuracy: e.coords.accuracy });
    });
    locate.on('trackuserlocationend', () => setTimeout(() => {
      // Also fired when the map is moved by hand, which keeps tracking in the background.
      if (!el.querySelector('.maplibregl-ctrl-geolocate-active, .maplibregl-ctrl-geolocate-background')) on.position(null);
    }));
    m.addControl(locate, 'top-right');
    m.addControl(new maplibregl.ScaleControl(), 'bottom-left');
    m.on('style.load', () => this.addLayers());
    m.setMissingStyleImageResolver((id) => {
      const image = outdoorPin(id);
      if (image && !m.hasImage(id)) m.addImage(id, image, { pixelRatio: 2 });
    });
    m.on('click', (e) => {
      if (this.ignoreClick) { this.ignoreClick = false; return; }
      const at = e.lngLat.wrap().toArray();
      const id = m.getLayer('variants-hit') && !m.queryRenderedFeatures(e.point, { layers: ['route-hit'] }).length
        && m.queryRenderedFeatures(e.point, { layers: ['variants-hit'] })[0]?.properties.id;
      if (id && on.variant(id, at)) return;
      on.add(at);
    });
    m.on('mousemove', 'route-hit', (e) => on.hover(e.lngLat.wrap().toArray()));
    m.on('mouseleave', 'route-hit', () => on.hover(null));
    m.on('moveend', () => on.view({ center: m.getCenter().toArray(), zoom: m.getZoom() }));
    this.hover = new maplibregl.Marker({ element: Object.assign(document.createElement('div'), { className: 'hover-dot' }) });
    this.ghost = new maplibregl.Marker({ element: Object.assign(document.createElement('div'), { className: 'point ghost' }) });
    this.lineDragging();
  }

  addLayers() {
    const m = this.map;
    const label = m.getStyle().layers.find((l) => l.type === 'symbol')?.id;
    m.addSource('dem', {
      type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 14,
      tiles: [DEM_URL],
      attribution: 'Elevation: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Mapzen/Tilezen</a>',
    });
    m.addLayer({
      id: 'hills', type: 'hillshade', source: 'dem',
      layout: { visibility: this.hills ? 'visible' : 'none' }, paint: { 'hillshade-exaggeration': 0.4 },
    }, label);
    m.addSource('slopes', { type: 'raster', tileSize: 256, minzoom: 11, maxzoom: 13, tiles: ['slope://{z}/{x}/{y}'] });
    m.addLayer({
      id: 'slopes', type: 'raster', source: 'slopes', minzoom: 11,
      layout: { visibility: this.slopes ? 'visible' : 'none' }, paint: { 'raster-opacity': 0.45, 'raster-resampling': 'nearest' },
    }, label);
    m.addSource('trails', {
      type: 'raster', tileSize: 256, maxzoom: 18, tiles: ['https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png'],
      attribution: 'Trails © <a href="https://hiking.waymarkedtrails.org">Waymarked Trails</a>',
    });
    m.addLayer({
      id: 'trails',
      type: 'raster',
      source: 'trails',
      layout: { visibility: this.trails ? 'visible' : 'none' },
      paint: { 'raster-opacity': 0.75 },
    });

    m.addSource('route', { type: 'geojson', data: empty });
    for (const id of ['preview', 'tint', 'mark', 'held', 'picked', 'variants', 'recorded', 'back']) m.addSource(id, { type: 'geojson', data: empty });
    const round = { 'line-cap': 'round', 'line-join': 'round' };
    const ok = ['==', ['get', 'status'], 'ok'];
    m.addLayer({
      id: 'picked-casing',
      type: 'line',
      source: 'picked',
      layout: round,
      paint: { 'line-color': '#fff', 'line-width': 10 },
    });
    m.addLayer({
      id: 'picked',
      type: 'line',
      source: 'picked',
      layout: round,
      paint: { 'line-color': '#5b2a9d', 'line-width': 6 },
    });
    m.addLayer({ id: 'mark', type: 'line', source: 'mark', layout: round, paint: { 'line-color': '#ffd400', 'line-width': 17 } });
    m.addLayer({
      id: 'held-casing',
      type: 'line',
      source: 'held',
      layout: round,
      paint: { 'line-color': '#fff', 'line-width': 7 },
    });
    m.addLayer({
      id: 'held',
      type: 'line',
      source: 'held',
      paint: { 'line-color': HELD, 'line-width': 4, 'line-dasharray': [2, 1] },
    });
    m.addLayer({
      id: 'variants-casing',
      type: 'line',
      source: 'variants',
      layout: round,
      paint: { 'line-color': '#fff', 'line-width': 7 },
    });
    m.addLayer({
      id: 'variants',
      type: 'line',
      source: 'variants',
      paint: { 'line-color': VARIANT, 'line-width': 4, 'line-dasharray': [2, 1] },
    });
    m.addLayer({
      id: 'variants-hit',
      type: 'line',
      source: 'variants',
      paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 20 },
    });
    m.addLayer({
      id: 'route-casing',
      type: 'line',
      source: 'route',
      filter: ok,
      layout: round,
      paint: { 'line-color': '#fff', 'line-width': 8 },
    });
    m.addLayer({
      id: 'route-line',
      type: 'line',
      source: 'route',
      filter: ok,
      layout: round,
      paint: { 'line-color': ROUTE, 'line-width': 5 },
    });
    m.addLayer({
      id: 'tint',
      type: 'line',
      source: 'tint',
      layout: { 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 5 },
    });
    m.addLayer({
      id: 'route-open', type: 'line', source: 'route', filter: ['!=', ['get', 'status'], 'ok'],
      paint: {
        'line-color': ['match', ['get', 'status'], 'failed', '#c62828', '#444'],
        'line-width': 3,
        'line-dasharray': [2, 2],
      },
    });
    if (!m.hasImage('arrow')) m.addImage('arrow', arrow(), { pixelRatio: 2 });
    m.addLayer({
      id: 'route-arrows', type: 'symbol', source: 'route', filter: ok,
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 130,
        'icon-image': 'arrow',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    });
    m.addLayer({
      id: 'route-hit',
      type: 'line',
      source: 'route',
      filter: ok,
      paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 20 },
    });
    m.addLayer({
      id: 'preview',
      type: 'line',
      source: 'preview',
      paint: { 'line-color': ROUTE, 'line-width': 2, 'line-dasharray': [2, 2] },
    });
    m.addLayer({
      id: 'recorded-casing',
      type: 'line',
      source: 'recorded',
      layout: round,
      paint: { 'line-color': '#fff', 'line-width': 5 },
    });
    m.addLayer({
      id: 'recorded',
      type: 'line',
      source: 'recorded',
      layout: round,
      paint: { 'line-color': ['get', 'color'], 'line-width': 2.5 },
    });
    m.addLayer({
      id: 'back',
      type: 'line',
      source: 'back',
      paint: { 'line-color': '#c62828', 'line-width': 3, 'line-dasharray': [2, 1.5] },
    });
    this.drawLegs();
    this.tint(...(this.tinted ?? [null]));
    this.mark(this.marked);
    this.hold(this.heldLine);
    this.pick(this.pickedLine);
    this.showVariants(this.variantLines);
    this.showRecorded(this.recordedLines);
    this.showBack(this.backLine);
  }

  setBase(base) { this.base = base; this.map.setStyle(BASES[base].style, { diff: false }); }
  toggle(layer, on) {
    this[layer] = on;
    if (this.map.getLayer(layer)) this.map.setLayoutProperty(layer, 'visibility', on ? 'visible' : 'none');
  }
  fly(center, zoom = 13) { this.travel(() => this.map.flyTo({ center, zoom })); }
  /** Heights are heavy, so on the way they are not loaded for places and zooms that only pass by. */
  travel(go) {
    const heavy = ['relief', 'contours', 'dem', 'slopes'].map((id) => this.map.style?.tileManagers?.[id]).filter(Boolean);
    const arrive = () => { for (const s of heavy) s.resume(); };
    for (const s of heavy) s.pause();
    this.map.once('moveend', arrive);
    go();
    if (!this.map.isMoving()) arrive();
  }
  center() { return this.map.getCenter().wrap().toArray(); }
  /** `below` is the height in pixels of a panel covering the bottom of the map. */
  fit(bounds, below = 0) {
    const bottom = Math.min(60 + below, this.map.getContainer().clientHeight * 0.6);
    // More room on the right, where Undo and Redo lie on the map.
    this.travel(() => this.map.fitBounds(bounds, { padding: { top: 60, left: 60, right: 110, bottom }, maxZoom: 15 }));
  }

  // ---- drawing ----
  show(points, legs) {
    const unchanged = legs.length === this.legs.length && legs.every((l, i) => l === this.legs[i]);
    this.legs = legs;
    if (!unchanged) this.drawLegs(); // sending a long line to the map takes a while
    if (points === this.points) return;
    // Markers up to the first change stay. Those after it are made again, so the keyboard goes along the route.
    const old = this.points ?? [], role = (list, i) => (i === 0 ? 0 : i === list.length - 1 ? 2 : 1);
    let same = 0;
    while (same < points.length && points[same] === old[same] && role(points, same) === role(old, same)) same++;
    this.points = points;
    this.markers.splice(same).forEach((m) => m.remove());
    for (let i = same; i < points.length; i++) this.markers.push(this.marker(points[i], i));
  }
  drawLegs() {
    const features = this.legs.map((l, leg) => line(l.coords.map((c) => c.slice(0, 2)), { leg, status: l.status }));
    this.map.getSource('route')?.setData({ type: 'FeatureCollection', features });
  }
  /** Colour the line itself; pass null for the plain route colour. */
  tint(analysis, by) {
    const piece = (r) => {
      const coords = analysis.samples.slice(r.start, r.end + 1).map((s) => [s.lng, s.lat]);
      return line(coords, { color: r.color });
    };
    this.tinted = [analysis, by];
    const m = this.map;
    m.getSource('tint')?.setData(analysis ? {
      type: 'FeatureCollection',
      features: colourRuns(analysis, by).map(piece),
    } : empty);
    // Pale colours need a dark edge to stand out from the map.
    if (m.getLayer('route-casing')) m.setPaintProperty('route-casing', 'line-color', analysis ? '#1c2326' : '#fff');
  }
  mark(coords) {
    this.marked = coords;
    this.fill('mark', coords ? line(coords) : empty);
  }
  /** Most of these layers are empty most of the time. Emptying them again would redraw the map for nothing. */
  fill(id, data) {
    const source = this.map.getSource(id), bare = !data.features?.length && data.type === 'FeatureCollection';
    if (!source || (bare && source.bare !== false)) return;
    source.bare = bare;
    source.setData(data);
  }
  /** The version being compared with, drawn under the current route. */
  hold(coords) {
    this.heldLine = coords;
    this.fill('held', coords ? line(coords) : empty);
  }
  /** Other ways: [{ id, coords }]. */
  showVariants(lines = []) {
    this.variantLines = lines;
    this.fill('variants', {
      type: 'FeatureCollection',
      features: lines.map((v) => line(v.coords.map((c) => c.slice(0, 2)), { id: v.id })),
    });
  }
  /** Lines of recorded activities: [{ color, coords }]. */
  showRecorded(lines = []) {
    this.recordedLines = lines;
    this.fill('recorded', { type: 'FeatureCollection', features: lines.map((l) => line(l.coords, { color: l.color })) });
  }
  /** The straight line from where you are back to the route, or null. */
  showBack(coords) {
    this.backLine = coords;
    this.fill('back', coords ? line(coords) : empty);
  }
  /** While locked, points and the line cannot be dragged. */
  lock(on) {
    this.locked = on;
    this.map.getContainer().classList.toggle('locked', on);
  }
  /** With `stays` it is not closed when the pins change, but only by closePopup() or the person. */
  openPopup(at, content, { offset = 0, stays = false, onClose } = {}) {
    this.popup?.remove();
    this.popup = new maplibregl.Popup({ offset, closeOnClick: true, focusAfterOpen: !stays })
      .setLngLat(at).setDOMContent(content).addTo(this.map);
    this.popup.stays = stays;
    if (onClose) this.popup.on('close', onClose);
  }
  closePopup() { this.popup?.remove(); }
  /** The nearest named peak or pass within `reach` metres, as { name, pass }, on the base maps that know them. */
  peakNear(at, reach) {
    if (!this.map.getSource('osm')) return null;
    const near = this.map.querySourceFeatures('osm', { sourceLayer: 'mountain_peak' })
      .map((f) => ({ name: f.properties.name, pass: f.properties.class === 'saddle', off: dist(at, f.geometry.coordinates) }))
      .filter((p) => p.name && p.off <= reach).sort((a, b) => a.off - b.off);
    return near[0] ?? null;
  }
  /** A marked trail being looked at. */
  pick(coords) {
    this.pickedLine = coords;
    this.fill('picked', coords ? line(coords) : empty);
  }
  /** Degrees of longitude covered by a number of screen pixels. */
  degrees(px) { return (px * 360) / (512 * 2 ** this.map.getZoom()); }
  /**
   * Pins for places and stops: { lng, lat, html, className, title, open() }.
   * `same` tells one set from another, so that nothing is built again for the same pins.
   */
  showPins(pins, same) {
    if (!this.popup?.stays) this.popup?.remove();
    if (same === this.pinned) return;
    this.pinned = same;
    this.pins.forEach((p) => p.remove());
    this.pins = pins.map((p) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `pin ${p.className}`;
      el.innerHTML = p.html;
      el.title = p.title;
      el.setAttribute('aria-label', p.title);
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        p.open();
      });
      return new maplibregl.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(this.map);
    });
  }
  preview(from, to) {
    const ends = [from, to].filter(Boolean).map((p) => [p.lng, p.lat]);
    return (mid) => this.map.getSource('preview')?.setData(
      mid ? { type: 'FeatureCollection', features: ends.map((e) => line([e, mid])) } : empty);
  }
  marker(p, i) {
    const last = this.points.length - 1;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `point ${i === 0 ? 'start' : i === last ? 'end' : 'via'}`;
    el.title = `${i === 0 ? 'Start' : i === last ? 'End' : `Point ${i + 1}`}: drag to move, click to delete`;
    el.setAttribute('aria-label', el.title);
    const marker = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([p.lng, p.lat]).addTo(this.map);
    let dragged = false;
    let draw;
    marker.on('dragstart', () => { dragged = true; draw = this.preview(this.points[i - 1], this.points[i + 1]); });
    marker.on('drag', () => draw(marker.getLngLat().toArray()));
    marker.on('dragend', () => {
      draw(null);
      setTimeout(() => { dragged = false; });
      this.on.move(i, marker.getLngLat().wrap().toArray());
    });
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!dragged) this.on.remove(i);
    });
    return marker;
  }
  highlight(pos) {
    if (pos) this.hover.setLngLat(pos).addTo(this.map);
    else this.hover.remove();
  }

  // ---- dragging the line to add a point ----
  lineDragging() {
    const m = this.map, canvas = m.getCanvas();
    const begin = (e) => {
      const leg = e.features[0].properties.leg;
      const draw = this.preview(this.points[leg], this.points[leg + 1]);
      const start = e.point;
      let active = false;
      return {
        move: (ev) => {
          if (!active && ev.point.dist(start) < 4) return;
          active = true;
          this.ghost.setLngLat(ev.lngLat).addTo(m);
          draw(ev.lngLat.toArray());
        },
        end: (at) => {
          this.ghost.remove();
          draw(null);
          if (active && at) this.on.insert(leg, at.wrap().toArray());
          return active;
        },
      };
    };

    m.on('mouseenter', 'route-hit', () => { canvas.style.cursor = 'grab'; });
    m.on('mouseleave', 'route-hit', () => { canvas.style.cursor = ''; });
    m.on('mousedown', 'route-hit', (e) => {
      if (this.locked || e.originalEvent.button !== 0 || e.originalEvent.target !== canvas) return;
      e.preventDefault();
      const drag = begin(e);
      let at = e.lngLat;
      const move = (ev) => { at = ev.lngLat; drag.move(ev); };
      m.on('mousemove', move);
      // On window, so letting go outside the map still ends the drag.
      window.addEventListener('mouseup', () => { m.off('mousemove', move); drag.end(at); }, { once: true });
    });

    // On touch, hold the line briefly first; otherwise panning would edit the route.
    m.on('touchstart', 'route-hit', (e) => {
      if (this.locked || e.points.length !== 1 || e.originalEvent.target !== canvas) return;
      const drag = begin(e);
      let at = e.lngLat, held = false;
      const hold = setTimeout(() => {
        held = true;
        m.dragPan.disable();
        this.ghost.setLngLat(e.lngLat).addTo(m);
        navigator.vibrate?.(15);
      }, 350);
      const move = (ev) => {
        if (ev.points.length > 1) return finish(null);
        if (!held) { if (ev.point.dist(e.point) > 8) finish(null); return; }
        at = ev.lngLat;
        drag.move(ev);
      };
      const end = () => finish(at);
      const cancel = () => finish(null);
      const finish = (pos) => {
        clearTimeout(hold);
        m.off('touchmove', move); m.off('touchend', end); m.off('touchcancel', cancel);
        drag.end(held ? pos : null);
        if (held) {
          m.dragPan.enable();
          this.ignoreClick = true;
          setTimeout(() => { this.ignoreClick = false; }, 400);
        }
      };
      m.on('touchmove', move); m.on('touchend', end); m.on('touchcancel', cancel);
    });
  }
}
