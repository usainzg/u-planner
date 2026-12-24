// Small line charts that share one distance axis and one crosshair.
import { ticks } from './profile.js';

const PAD = { top: 8, right: 20, bottom: 18, left: 40 }, HEIGHT = 120;

export class Charts {
  /** `onHover` gets the index of the place under the pointer, or null. */
  constructor(el, onHover) {
    Object.assign(this, { el, onHover, charts: [], x: [] });
    new ResizeObserver(() => { if (el.clientWidth !== this.width) this.draw(); }).observe(el);
    const point = (e) => {
      const plot = e.target.closest('.plot');
      if (plot) this.select(this.indexAt(e.clientX - plot.getBoundingClientRect().left));
    };
    el.addEventListener('pointermove', point);
    el.addEventListener('pointerdown', point);
    // A finger always leaves; its reading should stay to be read.
    el.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') this.select(null); });
    el.addEventListener('focusout', () => this.select(null));
    el.addEventListener('keydown', (e) => {
      const dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key], n = this.x.length - 1;
      if (!dir || !e.target.closest('.plot')) return;
      e.preventDefault();
      this.select(Math.max(0, Math.min(n, (this.index ?? (dir > 0 ? -1 : n + 1)) + dir * Math.max(1, Math.round(n / 100)))));
    });
  }

  /** `charts` are { title, note, show(value), unit, least, zero, series: [{ letter, color, values }] }. */
  set(x, charts) { Object.assign(this, { x, charts, index: null }); this.draw(); }

  indexAt(px) {
    const t = (px - PAD.left) / (this.width - PAD.left - PAD.right);
    return Math.round(Math.max(0, Math.min(1, t)) * (this.x.length - 1));
  }

  draw() {
    const w = (this.width = this.el.clientWidth), { x } = this, end = x.at(-1);
    if (!this.charts.length || w < 100) { this.el.innerHTML = ''; return; }
    const px = (this.px = (d) => PAD.left + (d / end) * (w - PAD.left - PAD.right)), base = HEIGHT - PAD.bottom;
    // More points than pixels only cost time.
    const every = Math.max(1, Math.floor(x.length / w));
    this.el.innerHTML = this.charts.map((c, k) => {
      let lo = Infinity, hi = -Infinity;
      for (const s of c.series) for (const v of s.values) if (v !== null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      if (c.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
      const spare = Math.max((hi - lo) * 0.06, c.least ? (c.least - (hi - lo)) / 2 : 0.5);
      lo -= spare; hi += spare;
      const y = (v) => PAD.top + (1 - (v - lo) / (hi - lo)) * (base - PAD.top);
      c.y = y;
      const { unit = 1 } = c; // marks fall on round numbers of this
      const path = (values) => {
        let out = '', open = false;
        for (let i = 0; i < values.length; i = i < values.length - 1 ? Math.min(values.length - 1, i + every) : values.length) {
          if (values[i] === null) { open = false; continue; }
          out += `${open ? 'L' : 'M'}${px(x[i]).toFixed(1)},${y(values[i]).toFixed(1)}`; open = true;
        }
        return out;
      };
      // Letters at the line ends, moved apart where the lines end together.
      const ends = c.series.map((s) => ({ s, at: s.values.findLast((v) => v !== null) }))
        .filter((e) => e.at !== undefined)
        .map((e) => ({ ...e, y: y(e.at) }))
        .sort((a, b) => a.y - b.y);
      ends.forEach((e, i) => { if (i) e.y = Math.max(e.y, ends[i - 1].y + 12); });
      const over = Math.max(0, (ends.at(-1)?.y ?? 0) - base);
      const right = w - PAD.right, words = `${c.title}. Use the left and right arrow keys to read places.`;
      const grid = ticks(lo / unit, hi / unit, 3).map((v) => v * unit).map((v) => {
        const zero = c.zero && Math.abs(v) < 1e-9 ? ' zero' : '';
        return `<line class="grid${zero}" x1="${PAD.left}" x2="${right}" y1="${y(v)}" y2="${y(v)}"/>`
          + `<text x="${PAD.left - 5}" y="${y(v) + 4}" text-anchor="end">${c.show(v)}</text>`;
      });
      const lines = c.series.map((s) => `<path d="${path(s.values)}" stroke="${s.color}"/>`);
      const letters = ends.map((e) => `<text class="end" x="${right + 5}" y="${e.y - over + 4}">${e.s.letter}</text>`);
      const below = ticks(0, end / 1000, 4).map((v) => (
        `<text x="${px(v * 1000)}" y="${HEIGHT - 3}" text-anchor="middle">${+v.toFixed(2)}${v === 0 ? ' km' : ''}</text>`));
      const dots = c.series.map((s) => `<circle r="3.5" fill="${s.color}"/>`);
      return `<h3>${c.title}</h3>${c.note ? `<p class="note">${c.note}</p>` : ''}
        <div class="plot" data-k="${k}" tabindex="0" role="img" aria-label="${words}">
        <svg width="${w}" height="${HEIGHT}" aria-hidden="true">
          ${[...grid, ...lines, ...letters, ...below].join('')}
          <g class="cursor" visibility="hidden"><line y1="${PAD.top}" y2="${base}"/>${dots.join('')}</g>
        </svg></div><p class="read note"></p>`;
    }).join('');
    this.select(null);
  }

  select(i) {
    this.index = i;
    this.onHover(i);
    this.el.querySelectorAll('.plot').forEach((plot, k) => {
      const c = this.charts[k], cursor = plot.querySelector('.cursor'), read = plot.nextElementSibling;
      cursor.setAttribute('visibility', i === null ? 'hidden' : 'visible');
      const at = i ?? this.x.length - 1;
      const value = (s) => `${s.letter} ${s.values[at] === null ? '–' : c.show(s.values[at])}`;
      read.textContent = `${(this.x[at] / 1000).toFixed(1)} km: ${c.series.map(value).join(' · ')}`;
      if (i === null) return;
      const x = this.px(this.x[i]), line = cursor.querySelector('line');
      line.setAttribute('x1', x); line.setAttribute('x2', x);
      cursor.querySelectorAll('circle').forEach((dot, n) => {
        const v = c.series[n].values[i];
        dot.setAttribute('visibility', v === null ? 'hidden' : 'inherit');
        if (v !== null) { dot.setAttribute('cx', x); dot.setAttribute('cy', c.y(v)); }
      });
    });
  }
}
