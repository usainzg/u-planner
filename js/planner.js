// The route being edited: its points, the legs between them, and undo history.
import { cumulative, densify, dist, infoFromRuns, sliceRuns } from './geo.js';
import { brouterLeg, routeLeg } from './router.js';
import { withElevation } from './elevation.js';
import { cutLine } from './days.js';
import { flipAll, lengthOf } from './variants.js';
import { flipTurns, sliceTurns } from './turns.js';

const SNAP = 100; // metres a point may be pulled onto the nearest trail
const round = (x) => Math.round(x * 1e6) / 1e6;
const at = (p) => [p.lng, p.lat];
const noInfo = () => infoFromRuns([], []);

/**
 * A point is { lng, lat, mode, track? }. `mode` ('route' | 'line') and `track` describe
 * the leg that arrives at it. A track is fixed geometry: an import or a reversed leg.
 */
export class Planner extends EventTarget {
  past = [];
  future = [];
  cache = new Map();
  failed = new Map();
  pending = new Map(); // key -> AbortController
  sketches = new Map(); // approximate lines of pending legs
  shown = new WeakMap(); // leg -> what legs() made of it

  constructor({ route = routeLeg, elevate = withElevation, lookup = brouterLeg } = {}) {
    super();
    this.route = route;
    this.elevate = elevate;
    this.lookup = lookup; // finds the turns of older routes, which came from BRouter
    this.state = this.blank();
  }

  blank() {
    return {
      id: crypto.randomUUID(), name: '', points: [], stops: [], variants: [], target: null, limit: null,
      profile: this.state?.profile ?? 'trail', maxSac: this.state?.maxSac ?? 3,
    };
  }

  // ---- history ----
  commit(patch) {
    this.past.push(this.state);
    if (this.past.length > 200) this.past.shift();
    this.future = [];
    this.state = { ...this.state, ...patch };
    this.sync();
  }
  step(from, to) {
    if (!from.length) return;
    to.push(this.state);
    const next = from.pop();
    // Renaming is not an undo step, so keep the current name of the same route.
    this.state = next.id === this.state.id ? { ...next, name: this.state.name } : next;
    this.sync();
  }
  undo() { this.step(this.past, this.future); }
  redo() { this.step(this.future, this.past); }

  // ---- editing ----
  add(lngLat, mode) {
    this.commit({ points: [...this.state.points, { lng: round(lngLat[0]), lat: round(lngLat[1]), mode }] });
  }
  insert(leg, lngLat) {
    const pts = this.state.points.map((p, i) => (i === leg + 1 ? free(p) : p));
    pts.splice(leg + 1, 0, { lng: round(lngLat[0]), lat: round(lngLat[1]), mode: pts[leg + 1].mode });
    this.commit({ points: pts });
  }
  move(i, lngLat) {
    this.commit({
      points: this.state.points.map((p, k) =>
        k === i ? { lng: round(lngLat[0]), lat: round(lngLat[1]), mode: p.mode } : k === i + 1 ? free(p) : p),
    });
  }
  remove(i) {
    const pts = this.state.points.map((p, k) => (k === i + 1 ? free(p) : p));
    pts.splice(i, 1);
    this.commit({ points: pts });
  }
  clear() { this.commit(this.blank()); }
  open(route) {
    for (const [key, leg] of route.legs ?? []) this.cache.set(key, leg);
    const { id, name, points, stops = [], variants = [], target = null, limit = null, profile, maxSac } = route;
    this.commit({ id, name, points, stops, variants, target, limit, profile, maxSac });
  }
  rename(name) {
    this.state = { ...this.state, name };
    this.dispatchEvent(new Event('rename')); // the line is as it was
  }
  addStop(stop) {
    this.commit({ stops: [...this.state.stops, { name: '', kind: 'stop', ...stop, id: crypto.randomUUID() }] });
  }
  changeStop(id, patch) { this.commit({ stops: this.state.stops.map((s) => (s.id === id ? { ...s, ...patch } : s)) }); }
  removeStop(id) { this.commit({ stops: this.state.stops.filter((s) => s.id !== id) }); }
  setRouting(patch) {
    this.commit({
      ...patch,
      points: this.state.points.map((p) => (p.track && !p.track.imported ? free(p) : p)),
    });
  }
  closeLoop(mode) {
    const p = this.state.points;
    if (p.length > 1 && dist(at(p[0]), at(p.at(-1))) > 5) this.add(at(p[0]), mode);
  }
  /** Points for travelling the current route backwards, on exactly the same line. */
  backwards() {
    const p = this.state.points, n = p.length;
    return p.map((_, j) => {
      const from = p[n - 1 - j];
      if (!j) return { lng: from.lng, lat: from.lat, mode: 'route' };
      const arriving = p[n - j], leg = this.leg(n - 1 - j);
      return {
        lng: from.lng, lat: from.lat, mode: arriving.mode,
        track: {
          coords: leg.coords.toReversed(),
          info: { ...leg.info, runs: leg.info.runs?.toReversed(), turns: flipTurns(leg.info.turns, leg.coords.length) },
          imported: !!arriving.track?.imported,
        },
      };
    });
  }
  reverse() {
    if (this.ready) this.commit({
      points: this.backwards(),
      variants: flipAll(this.state.variants, cumulative(this.coords()).at(-1)),
      stops: this.state.stops.map(({ limit, ...s }) => s), // cut-offs only hold in one direction
    });
  }
  outAndBack() { if (this.ready) this.commit({ points: [...this.state.points, ...this.backwards().slice(1)] }); }

  // ---- sections, given as distances along the route ----
  /** Points for the part between two distances, on exactly the same line. */
  part(from, to) {
    const { points } = this.state, out = [];
    let start = 0;
    this.legs().forEach((leg, i) => {
      const length = cumulative(leg.coords).at(-1), a = Math.max(from - start, 0), z = Math.min(to - start, length);
      start += length;
      if (z - a < 1) return;
      const first = a < 1, last = z > length - 1;
      if (first && last) {
        if (!out.length) out.push(free(points[i]));
        out.push(points[i + 1]);
        return;
      }
      const { coords, turns } = cutLine(leg.coords, leg.turns ?? [], first ? 0 : a, last ? Infinity : z);
      const runs = leg.info.runs ?? [], scale = runs.reduce((t, r) => t + r.m, 0) / length;
      const place = (c) => ({ lng: round(c[0]), lat: round(c[1]) });
      if (!out.length) out.push({ ...(first ? { lng: points[i].lng, lat: points[i].lat } : place(coords[0])), mode: 'route' });
      out.push({
        ...(last ? { lng: points[i + 1].lng, lat: points[i + 1].lat } : place(coords.at(-1))), mode: points[i + 1].mode,
        track: { coords, info: infoFromRuns(sliceRuns(runs, a * scale, z * scale), leg.turns && turns), imported: leg.imported },
      });
    });
    return out;
  }
  /** Drops everything outside a section. */
  keepPart(from, to, stops = this.state.stops) { this.commit({ points: this.part(from, to), stops }); }
  /**
   * Takes a section out. What is left on both sides is joined by a new leg, unless the ends meet.
   * `tag` marks the point where the route goes on, so that it can be found again.
   */
  cutPart(from, to, { tag, stops = this.state.stops } = {}) {
    const before = this.part(0, from), after = this.part(to, Infinity);
    if (before.length && after.length) {
      if (!tag && dist(at(before.at(-1)), at(after[0])) < 2) after.shift();
      else after[0] = { ...after[0], mode: 'route', ...(tag && { tag }) };
    }
    this.commit({ points: [...before, ...after], stops });
  }

  // ---- variants ----
  addVariant(v) {
    this.commit({ variants: [...this.state.variants, { name: '', loose: false, used: false, ...v, id: crypto.randomUUID() }] });
  }
  changeVariant(id, patch) { this.commit({ variants: this.state.variants.map((v) => (v.id === id ? { ...v, ...patch } : v)) }); }
  removeVariant(id) { this.commit({ variants: this.state.variants.filter((v) => v.id !== id) }); }
  /** Points that carry their own lines. They must be part of the current route. */
  freeze(points) {
    const s = { ...this.state, points };
    return points.map((p, i) => (!i || p.track ? p : {
      ...p,
      track: { ...this.cache.get(this.key(i - 1, s)), imported: false },
    }));
  }
  /** The route with a variant in use, and the section it replaces kept in its place. */
  swapped(id, { from, to }) {
    const v = this.state.variants.find((x) => x.id === id);
    const join = (a, b) => (a.length && b.length ? [...a, ...b.slice(1)] : [...a, ...b]);
    const old = this.freeze(this.part(from, v.loose ? Infinity : to));
    const points = join(join(this.part(0, from), v.points), v.loose ? [] : this.freeze(this.part(to, Infinity)));
    const change = lengthOf(v.points) - lengthOf(old), shift = (d) => (d >= to - 1 ? d + change : d);
    return {
      points,
      variants: this.state.variants.map((x) => (x === v
        ? { ...v, points: old, used: !v.used, at: [from, to + change] }
        : { ...x, at: x.at.map(shift) })),
    };
  }
  swapVariant(id, place) { if (this.ready) this.commit(this.swapped(id, place)); }

  // ---- legs ----
  key(i, s = this.state) {
    const [a, b] = [s.points[i], s.points[i + 1]];
    const ends = `${at(a)}|${at(b)}`;
    return b.mode === 'line' ? `line|${ends}` : `${s.profile}|${s.maxSac}|${ends}`;
  }
  leg(i) {
    return this.state.points[i + 1].track ?? this.cache.get(this.key(i)) ?? null;
  }
  get ready() {
    return this.state.points.length > 1 && this.state.points.slice(1).every((_, i) => this.leg(i));
  }
  get busy() {
    return this.state.points.slice(1).some((_, i) => !this.leg(i) && !this.failed.has(this.key(i)));
  }

  /**
   * Legs for display: { coords, info, turns, imported, status: 'ok' | 'pending' | 'failed', error }.
   * A leg that is still the same is the same object, so that others can see that nothing changed.
   */
  legs() {
    return this.state.points.slice(1).map((b, i) => {
      const a = at(this.state.points[i]), z = at(b), leg = this.leg(i);
      if (!leg) {
        const error = this.failed.get(this.key(i));
        const sketch = error ? [] : this.sketches.get(this.key(i)) ?? [];
        return {
          coords: [a, ...sketch, z].map(([x, y, e = null]) => [x, y, e]),
          info: noInfo(),
          status: error ? 'failed' : 'pending',
          error,
        };
      }
      const { turns } = leg.info, imported = !!b.track?.imported, last = this.shown.get(leg);
      if (last && last.ends === `${a}|${z}` && last.turns === turns && last.leg.imported === imported) return last.leg;
      // Bridge the gap when a point sits away from the trail its leg starts or ends on.
      const coords = [...leg.coords];
      const bridged = dist(a, coords[0]) > 1;
      if (bridged) coords.unshift([...a, coords[0][2]]);
      if (dist(z, coords.at(-1)) > 1) coords.push([...z, coords.at(-1)[2]]);
      const made = { coords, info: leg.info, turns: turns?.map(([k, t]) => [k + bridged, t]), imported, status: 'ok' };
      this.shown.set(leg, { leg: made, ends: `${a}|${z}`, turns });
      return made;
    });
  }
  coords() {
    return this.legs().flatMap((l, i) => (i ? l.coords.slice(1) : l.coords));
  }
  /** Computed legs to store with a saved route, so reopening needs no routing. */
  savedLegs() {
    return this.state.points.slice(1).flatMap((p, i) => {
      const leg = !p.track && this.leg(i);
      return leg ? [[this.key(i), leg]] : [];
    });
  }

  /** Routes saved before turns were known get them from the router, if it still finds the same line. */
  async findTurns() {
    const { points, profile, maxSac } = this.state;
    for (let i = 0; i < points.length - 1; i++) {
      const leg = this.leg(i);
      if (!leg || leg.info.turns || points[i + 1].track) continue;
      const again = await this.lookup(at(points[i]), at(points[i + 1]), { profile, maxSac });
      const same = again?.coords.length === leg.coords.length && again.coords.every((c, k) => dist(c, leg.coords[k]) < 1);
      if (same) leg.info.turns = again.info.turns;
    }
  }

  needs(key) { return this.state.points.slice(1).some((_, k) => this.key(k) === key); }

  async compute(i, key, signal) {
    const p = this.state.points, a = at(p[i]), b = at(p[i + 1]);
    if (dist(a, b) < 2) return { coords: [[...a, null], [...b, null]], info: noInfo() };
    if (p[i + 1].mode === 'line') return { coords: await this.elevate(densify(a, b)), info: noInfo() };
    const { profile, maxSac } = this.state;
    return this.route(a, b, { profile, maxSac }, signal, (coords) => {
      if (signal.aborted) return;
      this.sketches.set(key, coords);
      this.soon ??= setTimeout(() => { this.soon = null; this.emit(); }); // often several at once
    });
  }

  sync() {
    // Searches for lines that are no longer part of the route would hold up the new ones.
    for (const [key, search] of this.pending) if (!this.needs(key)) search.abort();
    this.emit();
    this.state.points.slice(1).forEach(async (p, i) => {
      const key = this.key(i);
      if (p.track || this.cache.has(key) || this.failed.has(key) || this.pending.has(key)) return;
      const search = new AbortController();
      this.pending.set(key, search);
      let leg = null, error = null;
      try { leg = await this.compute(i, key, search.signal); } catch (e) { error = e.message; }
      this.pending.delete(key);
      this.sketches.delete(key);
      if (leg) this.cache.set(key, leg);
      else if (error) this.failed.set(key, error);
      // Skipped as outdated, but an undo may have made it relevant again meanwhile.
      if (!leg && !error) return this.sync();
      if (!this.busy) this.snap();
      this.emit();
    });
  }

  retry() {
    this.failed.clear();
    this.sync();
  }

  /** Straight lines where no trail was found, as one step to undo. */
  straighten() {
    this.commit({ points: this.state.points.map((p, i) => (i && this.failed.has(this.key(i - 1))
      ? { ...free(p), mode: 'line' }
      : p)) });
  }

  /** Pull points onto the trail the router chose. Not an undo step. */
  snap() {
    const old = this.state, pts = old.points;
    let moved = false;
    const points = pts.map((p, i) => {
      const next = pts[i + 1];
      if (p.track || next?.track) return p;
      const arriving = i && p.mode === 'route' ? this.leg(i - 1) : null;
      const leaving = next?.mode === 'route' ? this.leg(i) : null;
      const to = arriving?.coords.at(-1) ?? leaving?.coords[0];
      const gap = to ? dist(at(p), to) : 0;
      if (gap <= 1 || gap > SNAP) return p;
      moved = true;
      return { ...p, lng: round(to[0]), lat: round(to[1]) };
    });
    if (!moved) return;
    const state = { ...old, points };
    points.slice(1).forEach((p, i) => {
      const leg = !p.track && p.mode === 'route' && this.leg(i);
      if (leg) this.cache.set(this.key(i, state), leg);
      const error = this.failed.get(this.key(i, old));
      if (error) this.failed.set(this.key(i, state), error);
    });
    this.state = state;
    this.sync();
  }

  emit() { this.dispatchEvent(new Event('change')); }
}

/** Geometry of a stored route, without opening it. */
export function geometry(route) {
  const p = new Planner();
  p.cache = new Map(route.legs);
  p.state = { ...p.state, ...route };
  return { coords: p.coords(), legs: p.legs(), complete: p.ready };
}

function free(p) {
  const { track, ...rest } = p;
  return rest;
}

/** Turn a whole line into editable points, keeping its exact geometry in between. */
export function pointsFromTrack(coords, { runs = [], turns, imported = true, max = 20 } = {}) {
  const legs = Math.max(1, Math.min(max, Math.round(coords.length / 50), coords.length - 1));
  const cum = cumulative(coords);
  const scale = runs.reduce((t, r) => t + r.m, 0) / (cum.at(-1) || 1);
  const idx = Array.from({ length: legs + 1 }, (_, i) => Math.round((i * (coords.length - 1)) / legs));
  return idx.map((k, i) => ({
    lng: coords[k][0], lat: coords[k][1], mode: 'route',
    ...(i && { track: {
      coords: coords.slice(idx[i - 1], k + 1), imported,
      info: infoFromRuns(sliceRuns(runs, cum[idx[i - 1]] * scale, cum[k] * scale), sliceTurns(turns, idx[i - 1], k)),
    } }),
  }));
}
