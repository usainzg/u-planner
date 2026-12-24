// Works out your own pace on the flat and on slopes from recorded outings.
import { modelFactors, personalTime } from './geo.js';
import { even } from './match.js';

const STEP = 10, REACH = 5; // metres, and steps each way: slopes over 100 m, as in the plan
const KNOTS = [-20, -10, 0, 10, 20];
const LEAST = 2000; // metres on the move needed to say anything
const LITTLE = 500; // metres on a slope below which its pace is mostly the standard one

/** How much each of the five paces counts at a slope. The same shape as personalTime. */
export function shares(grade) {
  const g = Math.max(-60, Math.min(60, grade)), out = [0, 0, 0, 0, 0];
  if (g <= -20) out[0] = g / -20;
  else if (g >= 20) out[4] = g / 20;
  else { const i = Math.min(3, Math.floor((g + 20) / 10)), t = (g + 20) / 10 - i; out[i] = 1 - t; out[i + 1] = t; }
  return out;
}

/** Solves a small set of linear equations with a symmetric matrix, by elimination. */
function solve(A, b) {
  const M = A.map((r, i) => [...r, b[i]]), n = b.length;
  for (let i = 0; i < n; i++) for (let k = i + 1; k < n; k++) {
    const f = M[k][i] / M[i][i];
    for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j];
  }
  const x = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) x[i] = (M[i][n] - x.reduce((t, v, j) => t + (j > i ? v * M[i][j] : 0), 0)) / M[i][i];
  return x;
}

/**
 * { pace, factors, distance, metres } from recordings, or null when they say too little.
 * `percent` is how much slower you are set to get over a day, which is taken out here because the
 * plan adds it again. `metres` is how far you moved near each slope.
 */
export function paceFrom(recordings, activity, percent = 0) {
  const pieces = [];
  for (const { points } of recordings) {
    const l = even(points, STEP), n = l.lng.length - 1, all = l.moving[n];
    for (let i = REACH; i + REACH <= n; i += REACH) {
      const [a, b] = [i - REACH, i + REACH], run = (b - a) * l.step, t = l.moving[b] - l.moving[a];
      if (l.ele[a] === null || l.ele[b] === null) continue;
      const pace = (t / run) * 1000 / (1 + (percent / 100) * (l.moving[i] / all));
      // Faster than 2:00 or slower than 100:00 per km is a GPS jump or a rest.
      if (pace > 120 && pace < 6000) pieces.push({
        pace,
        share: shares(((l.ele[b] - l.ele[a]) / run) * 100),
        grade: ((l.ele[b] - l.ele[a]) / run) * 100,
      });
    }
  }
  const metres = KNOTS.map((_, k) => pieces.reduce((t, p) => t + Math.min(1, p.share[k]), 0) * REACH * STEP);
  const distance = pieces.length * REACH * STEP;
  if (distance < LEAST) return null;

  // Where a slope is missing, lean on the standard shape at your own level.
  const total = pieces.reduce((t, p) => t + p.pace, 0);
  const model = modelFactors(activity, activity === 'hike' ? 800 : 390);
  const level = total / pieces.reduce((t, p) => t + personalTime(1000, p.grade, 1, model), 0);
  const usual = [model[0], model[1], 1, model[2], model[3]].map((f) => f * level);
  let x = usual;
  const pull = LITTLE / (REACH * STEP) / 2;
  for (let round = 0; round < 8; round++) {
    const A = KNOTS.map((_, i) => KNOTS.map((__, j) => (i === j ? pull : 0))), b = usual.map((v) => v * pull);
    for (const { pace, share } of pieces) {
      const off = Math.abs(pace - share.reduce((t, s, k) => t + s * x[k], 0));
      const w = Math.min(1, (0.25 * level) / (off || 1)); // odd pieces count less
      for (let i = 0; i < 5; i++) {
        if (!share[i]) continue;
        b[i] += w * share[i] * pace;
        for (let j = 0; j < 5; j++) A[i][j] += w * share[i] * share[j];
      }
    }
    x = solve(A, b);
  }
  // The plan should give these outings the time they really took.
  const scale = total / pieces.reduce((t, p) => t + p.share.reduce((s, v, k) => s + v * x[k], 0), 0);
  const [down2, down1, flat, up1, up2] = x.map((v) => v * scale);
  if (!(flat >= 120 && flat <= 3600)) return null;
  return {
    pace: Math.round(flat), distance, metres,
    factors: [down2, down1, up1, up2].map((v) => Math.round(Math.max(0.3, Math.min(10, v / Math.round(flat))) * 1000) / 1000),
    unsure: [0, 1, 3, 4].map((k) => metres[k] < LITTLE),
  };
}
