// Elevation profile, with coloured stretches and a crosshair tied to the map.
import { duration, esc, km, metres } from './format.js';
import { colourRuns } from './colours.js';

const PAD = { top: 30, right: 14, bottom: 20, left: 46 };

export function ticks(min, max, count) {
  const raw = (max - min) / count, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * mag >= raw) * mag;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(v);
  return out;
}

const LETTER = 6.2; // average width in pixels
/**
 * Names beside the stops, cut to the room there is: [{ x, text, end }], or null without room. `at` are
 * places in pixels, from left to right. `end` says that the text is on the left of its stop.
 */
export function nameStops(names, at, right) {
  let free = 0; // where the last name or stop ends
  return names.map((name, i) => {
    const from = at[i] + 12, room = (i + 1 < at.length ? at[i + 1] - 12 : right) - from, before = at[i] - 12 - free;
    const full = name.length * LETTER, end = room < full && before > room;
    const letters = Math.floor(Math.max(room, end ? before : 0) / LETTER);
    const text = name.length <= letters ? name : letters >= 5 ? `${name.slice(0, letters - 1).trimEnd()}…` : '';
    free = at[i] + 12 + (end ? 0 : text.length * LETTER);
    return text ? { x: end ? at[i] - 12 : from, text, end } : null;
  });
}

export class Profile {
  /**
   * `onPick` gets the sample tapped. `onRange` gets two samples while someone drags from one to the
   * other, and whether that is done, or nothing when the drag was broken off.
   */
  constructor(el, { onHover, onPick, onRange }) {
    Object.assign(this, { el, onHover });
    // Asking for the size while drawing would make the browser lay out the whole page first.
    this.size = { width: 0, height: 0 };
    new ResizeObserver(([e]) => { this.size = e.contentRect; this.draw(); }).observe(el);
    let drag = null; // { from: sample, x, far: moved enough to be no tap }
    const point = (e) => this.point(e.clientX - el.getBoundingClientRect().left);
    el.addEventListener('pointerdown', (e) => {
      point(e);
      drag = null;
      // A finger reads the profile as it slides, unless a section is being picked.
      if (!this.data || e.button || !e.isPrimary || (e.pointerType === 'touch' && !this.picking)) return;
      drag = { from: this.index, x: e.clientX, far: false };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      point(e);
      if (!drag || !e.buttons) return;
      drag.far ||= Math.abs(e.clientX - drag.x) > 5;
      if (drag.far) onRange(drag.from, this.index, false);
    });
    el.addEventListener('pointerup', () => { if (drag?.far) onRange(drag.from, this.index, true); });
    el.addEventListener('pointercancel', () => { if (drag?.far) onRange(); drag = null; });
    // Lifting a finger has cleared the reading by now, so read the place again.
    el.addEventListener('click', (e) => {
      point(e);
      if (this.data && !drag?.far) onPick(this.index);
    });
    el.addEventListener('pointerleave', () => this.select(null));
    el.addEventListener('blur', () => this.select(null));
    let anchor = null; // where Shift was first held
    el.addEventListener('keydown', (e) => {
      const dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!dir || !this.data) return;
      e.preventDefault();
      const n = this.data.samples.length - 1;
      anchor = e.shiftKey ? anchor ?? this.index : null;
      this.select(Math.max(0, Math.min(n, (this.index ?? (dir > 0 ? -1 : n + 1)) + dir * Math.max(1, Math.round(n / 100)))));
      if (e.shiftKey) onRange(anchor ??= this.index, this.index, true);
    });
  }

  /**
   * `stops` are { d, n, night, name }: distance along the route, list number, and whether you sleep there.
   * `dark` are the parts passed at night, as { start, end } samples.
   */
  set(data, { by = 'gradient', stops = [], dark = [], message = '' } = {}) {
    this.data = data?.hasElevation ? data : null;
    Object.assign(this, { by, stops, dark, band: null });
    this.message = message;
    this.select(null);
    this.draw();
  }

  /** Mark the user's own position, given as a sample. */
  locate(sample) {
    if (sample === this.here) return;
    this.here = sample;
    this.draw();
  }

  /** Emphasise a stretch, given as sample indexes. */
  highlight(band) {
    if (band?.start === this.band?.start && band?.end === this.band?.end) return;
    this.band = band;
    this.placeBand();
  }
  /** Only the band moves, so that it can follow a drag. */
  placeBand() {
    const rect = this.el.querySelector('.band'), { band } = this;
    if (!rect) return;
    rect.setAttribute('visibility', band ? 'visible' : 'hidden');
    if (!band) return;
    const [from, to] = [band.start, band.end].map((i) => this.x(this.data.samples[i].d));
    rect.setAttribute('x', from);
    rect.setAttribute('width', Math.max(1, to - from));
  }

  /** While a section is picked, a finger picks too. */
  pick(on) {
    this.picking = on;
    this.el.classList.toggle('picking', on);
  }

  draw() {
    const { width: w, height: h } = this.size;
    if (!this.data || w < 80 || h < 50) {
      this.el.innerHTML = this.data ? '' : `<p class="empty">${this.message}</p>`;
      return;
    }
    const { samples, distance } = this.data;
    const lo0 = Math.min(...samples.map((s) => s.ele)), hi0 = Math.max(...samples.map((s) => s.ele));
    // At least 100 m of range, so flat routes do not look mountainous.
    const extra = Math.max(0, 100 - (hi0 - lo0)) / 2, pad = (hi0 - lo0) * 0.06;
    const lo = lo0 - extra - pad, hi = hi0 + extra + pad;
    const x = (this.x = (d) => PAD.left + (d / distance) * (w - PAD.left - PAD.right));
    const y = (this.y = (e) => PAD.top + (1 - (e - lo) / (hi - lo)) * (h - PAD.top - PAD.bottom));
    const base = h - PAD.bottom;

    const runs = colourRuns(this.data, this.by);
    // More than two points per pixel cannot be seen, but the highest and lowest must stay.
    const every = Math.max(1, Math.floor(samples.length / (2 * w)));
    const line = (from, to) => {
      const out = [];
      for (let i = from; i < to; i += every) {
        let low = i, high = i;
        for (let k = i + 1; k < Math.min(to, i + every); k++) {
          if (samples[k].ele < samples[low].ele) low = k;
          if (samples[k].ele > samples[high].ele) high = k;
        }
        // The lowest and the highest of each bit, in the order they come.
        out.push(pt(samples[Math.min(low, high)]));
        if (low !== high) out.push(pt(samples[Math.max(low, high)]));
      }
      out.push(pt(samples[to]));
      return out.join('L');
    };
    const pt = (s) => `${x(s.d).toFixed(1)},${y(s.ele).toFixed(1)}`;
    const areas = runs.map((r) => {
      const [a, b] = [x(samples[r.start].d).toFixed(1), x(samples[r.end].d).toFixed(1)];
      return `<path fill="${r.color}" d="M${a},${base}L${pt(samples[r.start])}L${line(r.start, r.end)}L${b},${base}Z"/>`;
    });
    const yt = ticks(lo, hi, Math.max(3, Math.floor(h / 45)));
    const xt = ticks(0, distance / 1000, Math.max(2, Math.floor(w / 110)));
    const { here } = this, right = w - PAD.right;
    /** A vertical line at a place on the route. */
    const mark = (kind, d, top) => `<line class="${kind}" x1="${x(d)}" x2="${x(d)}" y1="${top}" y2="${base}"/>`;
    const grid = yt.map((v) => `<line class="grid" x1="${PAD.left}" x2="${right}" y1="${y(v)}" y2="${y(v)}"/>`
      + `<text x="${PAD.left - 6}" y="${y(v) + 4}" text-anchor="end">${metres(v)}</text>`);
    const below = xt.map((v) => (
      `<text x="${x(v * 1000)}" y="${h - 5}" text-anchor="middle">${+v.toFixed(2)}${v === 0 ? ' km' : ''}</text>`));
    const names = nameStops(this.stops.map((s) => s.name), this.stops.map((s) => x(s.d)), w);
    const stops = this.stops.map((s, i) => `${mark('stop', s.d, 16)}
      <circle class="stop${s.night ? ' night' : ''}" cx="${x(s.d)}" cy="9" r="8"/>
      <text class="stop" x="${x(s.d)}" y="13" text-anchor="middle">${s.n}</text>
      ${names[i] ? `<text class="name" x="${names[i].x}" y="13"${names[i].end ? ' text-anchor="end"' : ''}>${esc(names[i].text)}</text>` : ''}`);
    const nights = this.dark.map((p) => {
      const from = x(samples[p.start].d), wide = x(samples[p.end].d) - from;
      return `<rect class="dark" x="${from}" width="${wide}" y="${PAD.top - 6}" height="${base - PAD.top + 6}"/>`
        + (wide > 34 ? `<text class="dark" x="${from + 5}" y="${PAD.top + 6}">Dark</text>` : '');
    });
    let position = '';
    if (here) {
      position = `${mark('here', here.d, PAD.top - 6)}<circle class="here" cx="${x(here.d)}" cy="${y(here.ele)}" r="6"/>`;
    }
    // What comes later is drawn on top.
    this.el.innerHTML = `<svg width="${w}" height="${h}" aria-hidden="true">
      ${nights.join('')}
      ${grid.join('')}
      <g shape-rendering="crispEdges">${areas.join('')}</g>
      <rect class="band" y="${PAD.top - 6}" height="${base - PAD.top + 6}" visibility="hidden"/>
      ${stops.join('')}
      <path class="ridge" d="M${line(0, samples.length - 1)}"/>
      ${position}
      ${below.join('')}
      <g class="cursor" visibility="hidden"><line y1="${PAD.top}" y2="${base}"/><circle r="5"/></g>
    </svg><div class="tip" hidden></div>`;
    this.placeBand();
  }

  point(px) {
    if (!this.data || !this.x) return;
    const { samples, distance } = this.data;
    const t = (px - PAD.left) / (this.x(distance) - PAD.left);
    this.select(Math.round(Math.max(0, Math.min(1, t)) * (samples.length - 1)));
  }

  select(i) {
    this.index = i;
    const s = i === null ? null : this.data?.samples[i];
    this.onHover(s ? [s.lng, s.lat] : null);
    const cursor = this.el.querySelector('.cursor'), tip = this.el.querySelector('.tip');
    if (!cursor) return;
    cursor.setAttribute('visibility', s ? 'visible' : 'hidden');
    tip.hidden = !s;
    if (!s) return;
    const x = this.x(s.d);
    cursor.querySelector('line').setAttribute('x1', x);
    cursor.querySelector('line').setAttribute('x2', x);
    cursor.querySelector('circle').setAttribute('cx', x);
    cursor.querySelector('circle').setAttribute('cy', this.y(s.ele));
    const g = Math.round(s.grade);
    const stop = this.stops.find((t) => Math.abs(this.x(t.d) - x) < 6); // its name may be cut above
    tip.innerHTML = `${stop ? `<b>${esc(stop.name)}</b> ` : ''}<b>${metres(s.ele)} m</b> <span>${km(s.d)} km</span> <span>${g > 0 ? '+' : ''}${g}%</span> <span>${duration(s.time)}</span>`;
    const half = tip.offsetWidth / 2;
    tip.style.left = `${Math.max(half, Math.min(this.el.clientWidth - half, x))}px`;
  }
}
