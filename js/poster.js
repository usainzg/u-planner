// The route profile as a wide image, in the style of race infographics.
import { colourRuns, legendItems } from './colours.js';
import { km, metres } from './format.js';
import { ticks } from './profile.js';

const W = 1600, H = 900, SCALE = 1.5;
const PLOT = { left: 90, right: 1550, bottom: 730 };
const FLAGS = { top: 205, row: 58, rows: 3 };
const INK = '#1c2326', SOFT = '#5b6770', LINE = '#dfe3e5', ACCENT = '#c2006b';
const font = (size, weight = 400) => `${weight} ${size}px system-ui, sans-serif`;

/** Shorten text to a width, given a function that measures it. */
export function fit(text, width, measure) {
  if (measure(text) <= width) return text;
  let cut = text.length;
  while (cut > 1 && measure(`${text.slice(0, cut).trimEnd()}…`) > width) cut--;
  return `${text.slice(0, cut).trimEnd()}…`;
}

/**
 * Place labels { x, width, must } without overlaps. Wide labels use up to `rows` rows; when they
 * do not fit, all are turned upright and spread sideways. Labels marked `must` are kept first.
 */
export function placeLabels(labels, { left, right, rows, gap = 18, upright = 44 }) {
  const ends = Array(rows).fill(-Infinity), flat = [];
  for (const l of labels) {
    const at = Math.max(left, Math.min(right - l.width, l.x - l.width / 2));
    const row = ends.findIndex((end) => at >= end + gap);
    if (row < 0) { flat.length = 0; break; }
    ends[row] = at + l.width;
    flat.push({ ...l, at, row });
  }
  if (flat.length === labels.length) return { upright: false, labels: flat };
  const room = Math.floor((right - left) / upright);
  const spare = labels.filter((l) => !l.must), must = labels.filter((l) => l.must);
  const keep = new Set([...must, ...spare.slice(0, Math.max(0, room - must.length))]);
  const kept = labels.filter((l) => keep.has(l)).map((l) => ({ ...l, at: Math.max(left, Math.min(right, l.x)) }));
  for (let i = 1; i < kept.length; i++) kept[i].at = Math.max(kept[i].at, kept[i - 1].at + upright);
  for (let i = kept.length - 1; i >= 0; i--) kept[i].at = Math.min(kept[i].at, i === kept.length - 1 ? right : kept[i + 1].at - upright);
  return { upright: true, labels: kept };
}

/** Draws the image. `left` counts stops there was no room for; `foot` and `summit` are heights in it. */
export function drawPoster({ name, analysis, stops, climbs, by }) {
  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE; canvas.height = H * SCALE;
  const c = canvas.getContext('2d');
  c.scale(SCALE, SCALE);
  const say = (text, x, y, size, { weight, color = INK, align = 'left' } = {}) => {
    c.font = font(size, weight); c.fillStyle = color; c.textAlign = align;
    c.fillText(text, x, y);
    return c.measureText(text).width;
  };
  const line = (x1, y1, x2, y2, color, width = 1, dash = []) => {
    c.strokeStyle = color; c.lineWidth = width; c.setLineDash(dash);
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); c.setLineDash([]);
  };
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
  c.fillStyle = ACCENT; c.fillRect(0, 0, W, 10);

  // Title and totals.
  const { samples, distance } = analysis;
  const lowest = samples.reduce((a, s) => (s.ele < a.ele ? s : a)), highest = samples.reduce((a, s) => (s.ele > a.ele ? s : a));
  c.font = font(46, 700);
  say(fit(name, W - 2 * 50, (t) => c.measureText(t).width), 50, 74, 46, { weight: 700 });
  let x = 50;
  for (const [label, value, unit] of [
    ['Distance', km(distance), 'km'],
    ['Climb', `+${metres(analysis.ascent)}`, 'm'],
    ['Descent', `−${metres(analysis.descent)}`, 'm'],
    ['Highest', metres(highest.ele), 'm'],
    ['Lowest', metres(lowest.ele), 'm'],
  ]) {
    say(label, x, 112, 18, { color: SOFT });
    const w = say(value, x, 152, 38, { weight: 700 });
    x += w + 8 + say(unit, x + w + 8, 152, 22, { color: SOFT }) + 52;
  }

  // Flags for the start, stops, highest point and finish.
  const px = (d) => PLOT.left + (d / distance) * (PLOT.right - PLOT.left);
  const near = (d) => distance * 0.012 >= Math.abs(d);
  const flags = [
    { name: 'Start', s: samples[0], must: true }, { name: 'Finish', s: samples.at(-1), must: true },
    ...stops.filter((s) => s.at).map((s) => ({ name: s.name || 'Stop', s: s.at })),
  ];
  if (!flags.some((f) => near(f.s.d - highest.d))) flags.push({ name: 'Highest point', s: highest, must: true });
  flags.sort((a, b) => a.s.d - b.s.d);
  const width = (t, size, weight) => { c.font = font(size, weight); return c.measureText(t).width; };
  const labelled = (most) => flags.map((f) => {
    const title = fit(f.name, most, (t) => width(t, 19, 700)), note = `km ${km(f.s.d)} · ${metres(f.s.ele)} m`;
    return { ...f, title, note, x: px(f.s.d), width: Math.max(width(title, 19, 700), width(note, 16)) };
  });
  // Whole names if they fit side by side, then shorter ones, and else upright.
  const place = (most) => placeLabels(labelled(most), { left: 50, right: W - 50, rows: FLAGS.rows });
  const whole = place(600), placed = whole.upright ? place(230) : whole;
  // Rows that stay empty go to the plot.
  const used = placed.upright ? FLAGS.rows : Math.max(...placed.labels.map((l) => l.row)) + 1;
  const foot = FLAGS.top + used * FLAGS.row; // where poles meet their labels
  const plotTop = foot + 41;

  // Scales. At least 200 m of range, so flat routes do not look mountainous.
  const range = Math.max(200, (highest.ele - lowest.ele) * 1.12);
  const lo = lowest.ele - range * 0.08, hi = lo + range;
  const py = (e) => PLOT.bottom - ((e - lo) / (hi - lo)) * (PLOT.bottom - plotTop);
  for (const v of ticks(lo, hi, 4)) {
    line(PLOT.left, py(v), PLOT.right, py(v), LINE);
    say(`${metres(v)} m`, PLOT.left - 10, py(v) + 5, 16, { color: SOFT, align: 'right' });
  }

  // Poles, drawn before the curve so they end behind it.
  for (const f of placed.labels) {
    const top = py(f.s.ele);
    if (placed.upright) {
      line(f.x, top, f.x, foot + 14, SOFT, 1.5); line(f.x, foot + 14, f.at, foot + 2, SOFT, 1.5);
      c.save(); c.translate(f.at, foot - 4); c.rotate(-Math.PI / 2);
      say(fit(f.name, foot - 190, (t) => width(t, 17, 700)), 0, -3, 17, { weight: 700 });
      say(f.note, 0, 15, 14, { color: SOFT });
      c.restore();
    } else {
      const y = foot - f.row * FLAGS.row;
      line(f.x, top, f.x, y, SOFT, 1.5);
      // White behind the text keeps poles of higher rows from crossing it.
      c.fillStyle = '#fff'; c.fillRect(f.at - 6, y - 46, f.width + 12, 46);
    }
  }
  if (!placed.upright) for (const f of placed.labels) {
    const y = foot - f.row * FLAGS.row;
    say(f.title, f.at, y - 27, 19, { weight: 700 });
    say(f.note, f.at, y - 7, 16, { color: SOFT });
  }

  // The curve.
  for (const r of colourRuns(analysis, by)) {
    c.fillStyle = r.color;
    c.beginPath(); c.moveTo(px(samples[r.start].d), PLOT.bottom);
    for (let i = r.start; i <= r.end; i++) c.lineTo(px(samples[i].d), py(samples[i].ele));
    c.lineTo(px(samples[r.end].d) + 0.6, py(samples[r.end].ele)); // cover the seam between stretches
    c.lineTo(px(samples[r.end].d) + 0.6, PLOT.bottom); c.fill();
  }
  c.strokeStyle = INK; c.lineWidth = 4; c.lineJoin = 'round';
  c.beginPath(); samples.forEach((s) => c.lineTo(px(s.d), py(s.ele))); c.stroke();
  line(PLOT.left, PLOT.bottom, PLOT.right, PLOT.bottom, INK, 2);
  for (const f of placed.labels) {
    c.beginPath(); c.arc(f.x, py(f.s.ele), 7, 0, 7); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 4; c.strokeStyle = ACCENT; c.stroke();
  }
  for (const v of ticks(0, distance / 1000, 12)) {
    line(px(v * 1000), PLOT.bottom, px(v * 1000), PLOT.bottom + 7, INK, 2);
    say(v === 0 ? '0 km' : String(+v.toFixed(2)), px(v * 1000), PLOT.bottom + 27, 17, { color: SOFT, align: 'center' });
  }

  // The main climbs, bracketed below where there is room to name them.
  const y = PLOT.bottom + 50;
  const taken = [];
  for (const climb of [...climbs].sort((a, b) => b.gain - a.gain).slice(0, 8)) {
    const from = px(climb.from), to = px(climb.from + climb.length), middle = (from + to) / 2;
    const options = [
      `+${metres(climb.gain)} m in ${km(climb.length)} km · ${Math.round(climb.grade)}%`,
      `+${metres(climb.gain)} m`,
    ].map((text) => {
      const half = width(text, 17, 700) / 2, at = Math.max(50 + half, Math.min(W - 50 - half, middle));
      return { text, at, half };
    });
    // Bigger climbs come first, and a label may run past its bracket but not into another one.
    const label = options.find((o) => o.half * 2 <= to - from + 60
      && taken.every((u) => Math.abs(u.at - o.at) >= u.half + o.half + 14));
    if (!label) continue;
    taken.push(label);
    line(from, y, to, y, INK, 3); line(from, y - 6, from, y + 6, INK, 3); line(to, y - 6, to, y + 6, INK, 3);
    say(label.text, label.at, y + 25, 17, { weight: 700, align: 'center' });
  }
  if (taken.length) say('Climbs', 50, y + 5, 15, { color: SOFT, align: 'center' });

  // Key and credit.
  x = 50;
  for (const [label, color] of legendItems(by)) {
    c.fillStyle = color; c.fillRect(x, H - 45, 22, 16);
    x += 30 + say(label, x + 30, H - 31, 16, { color: SOFT }) + 22;
  }
  say('u-planner · © OpenStreetMap contributors', W - 50, H - 31, 16, { color: SOFT, align: 'right' });
  return { canvas, left: flags.length - placed.labels.length, foot, summit: py(highest.ele) };
}
