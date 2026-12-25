// The race plan as a tall image, to read on a phone or print and carry.
import { duration, km, metres } from './format.js';
import { fit } from './poster.js';

const W = 1080, SCALE = 1.5, EDGE = 48, HEAD = 250, FOOT = 70, COLUMN = 160;
const INK = '#1c2326', SOFT = '#5b6770', LINE = '#dfe3e5', ACCENT = '#c2006b', BAD = '#c62828';

/**
 * `rows` are the stages, each with `at` (the time of day you arrive), `cut` ({ at, gap, bad } or null)
 * and `take` (what to have along when the stage begins, or '').
 */
export function drawCard({ name, analysis, start, total, rows }) {
  const ROW = rows.some((r) => r.take) ? 126 : 92; // room for a third line
  const height = HEAD + rows.length * ROW + FOOT, canvas = document.createElement('canvas');
  canvas.width = W * SCALE; canvas.height = height * SCALE;
  const c = canvas.getContext('2d');
  c.scale(SCALE, SCALE);
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, height);
  c.fillStyle = ACCENT; c.fillRect(0, 0, W, 10);
  const say = (text, x, y, size, { weight = 400, color = INK, align = 'left', most = W - 2 * EDGE } = {}) => {
    c.font = `${weight} ${size}px system-ui, sans-serif`; c.fillStyle = color; c.textAlign = align;
    c.fillText(fit(text, most, (t) => c.measureText(t).width), x, y);
  };
  /** A figure at the right of its column. A long one, such as a time on the next day, is drawn smaller, never cut. */
  const figure = (text, x, y, size, look = {}) => {
    c.font = `${look.weight ?? 400} ${size}px system-ui, sans-serif`;
    say(text, x, y, Math.min(size, Math.floor((size * COLUMN) / c.measureText(text).width)), { align: 'right', most: Infinity, ...look });
  };
  const rule = (y) => { c.fillStyle = LINE; c.fillRect(EDGE, y, W - 2 * EDGE, 2); };
  const climbed = (up, down) => (analysis.hasElevation ? `+${metres(up)} m −${metres(down)} m` : '');

  say(name, EDGE, 78, 46, { weight: 700 });
  say([`${km(analysis.distance)} km`, climbed(analysis.ascent, analysis.descent), duration(total)].filter(Boolean).join('   '), EDGE, 126, 30, { weight: 600 });
  say(`Start ${start}`, EDGE, 168, 26, { color: SOFT });

  // Columns end at these places. Without cut-offs the others move over.
  const cuts = rows.some((r) => r.cut);
  const cut = W - EDGE, arrive = cuts ? cut - 190 : cut, time = arrive - 170, names = time - 160 - EDGE;
  const heading = { color: SOFT, align: 'right' };
  say('To', EDGE, HEAD - 18, 22, { color: SOFT });
  say('Stage', time, HEAD - 18, 22, heading);
  say('Arrive', arrive, HEAD - 18, 22, heading);
  if (cuts) say('Cut-off', cut, HEAD - 18, 22, heading);

  rows.forEach((r, i) => {
    const y = HEAD + i * ROW, top = y + 40, low = y + 72;
    rule(y);
    say(r.name, EDGE, top, 30, { weight: 700, most: names });
    say([`km ${km(r.d)}`, `stage ${km(r.distance)} km`, climbed(r.up, r.down)].filter(Boolean).join(' · '), EDGE, low, 22, { color: SOFT, most: names });
    if (r.take) say(`Take ${r.take}`, EDGE, y + 105, 22, { weight: 600 });
    const small = { color: SOFT }, pause = r.leave - r.arrive;
    figure(duration(r.moving), time, top, 28);
    if (pause >= 60) figure(`break ${duration(pause)}`, time, low, 22, small);
    figure(r.at, arrive, top, 30, { weight: 700 });
    figure(duration(r.arrive), arrive, low, 22, small);
    if (r.cut) {
      figure(r.cut.at, cut, top, 28);
      figure(r.cut.gap, cut, low, 22, { ...small, ...(r.cut.bad && { color: BAD, weight: 700 }) });
    }
  });
  rule(height - FOOT);
  say('u-planner', EDGE, height - 26, 20, { color: SOFT });
  say('Under each arrival: time since the start', cut, height - 26, 20, { color: SOFT, align: 'right', most: 850 });
  return canvas;
}
