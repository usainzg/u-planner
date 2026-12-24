// Turns at junctions, named as Suunto watches know them. In a leg they are [index in coords, type].
import { dist } from './geo.js';

// BRouter's codes: https://github.com/abrensch/brouter, VoiceHint.java
const CODES = {
  2: 'Left_turn', 3: 'Slight_left_turn', 4: 'Sharp_left_turn', 5: 'Right_turn', 6: 'Slight_right_turn', 7: 'Sharp_right_turn',
  8: 'Left_at_fork_turn', 9: 'Right_at_fork_turn', 10: 'U_turn', 11: 'U_turn', 15: 'U_turn', 17: 'Left_at_fork_turn', 18: 'Right_at_fork_turn',
};
export const TURNS = {
  Left_turn: 'Left', Slight_left_turn: 'Slight left', Sharp_left_turn: 'Sharp left', Left_at_fork_turn: 'Keep left',
  Right_turn: 'Right', Slight_right_turn: 'Slight right', Sharp_right_turn: 'Sharp right', Right_at_fork_turn: 'Keep right',
  U_turn: 'Turn around', Crossroads: 'Roundabout',
};

export const turnsFromHints = (hints = []) => hints.flatMap(([index, code]) => {
  const type = CODES[code] ?? (code === 13 || code === 14 ? 'Crossroads' : null);
  return type ? [[index, type]] : [];
});
// Valhalla's codes: https://valhalla.github.io/valhalla/api/turn-by-turn/api-reference/
const MANEUVERS = {
  9: 'Slight_right_turn', 10: 'Right_turn', 11: 'Sharp_right_turn', 12: 'U_turn', 13: 'U_turn', 14: 'Sharp_left_turn', 15: 'Left_turn',
  16: 'Slight_left_turn', 23: 'Right_at_fork_turn', 24: 'Left_at_fork_turn', 26: 'Crossroads',
};
export const turnsFromManeuvers = (list = []) => list.flatMap((m) => (MANEUVERS[m.type]
  ? [[m.begin_shape_index, MANEUVERS[m.type]]]
  : []));
/** The same junctions met from the other side. A fork is then a merge, where nobody needs telling. */
export const flipTurns = (turns, length) => turns?.filter(([, t]) => !/fork/.test(t))
  .map(([i, t]) => [
    length - 1 - i,
    /left/i.test(t) ? t.replace('Left', 'Right').replace('left', 'right') : t.replace('Right', 'Left').replace('right', 'left'),
  ]).reverse();
/** Turns between two indexes. The first point belongs to the part before, unless it is the start. */
export const sliceTurns = (turns, from, to) => turns?.filter(([i]) => (i > from || i === 0) && i >= from && i <= to).map(([i, t]) => [i - from, t]);
/** Only what makes sense for a line of this length, for links and backups. */
export const cleanTurns = (turns, length) => (Array.isArray(turns)
  ? turns.slice(0, 5000)
    .filter((t) => Number.isInteger(t?.[0]) && t[0] >= 0 && t[0] < length && Object.hasOwn(TURNS, t[1]))
    .map(([i, t]) => [i, t])
  : undefined);

/** Change of direction at a point, in degrees, right positive, looking `reach` metres each way. */
export function bend(coords, i, reach = 15) {
  const find = (step) => {
    let k = i;
    while (coords[k + step] && dist(coords[i], coords[k]) < reach) k += step;
    return coords[k];
  };
  const heading = (a, b) => (Math.atan2((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) * 180) / Math.PI;
  const a = find(-1), b = find(1);
  if (a === coords[i] || b === coords[i]) return 0;
  return ((heading(coords[i], b) - heading(a, coords[i]) + 540) % 360) - 180;
}

/**
 * All turns of a route as [index in the whole line, type]. The router knows the junctions inside
 * each leg. Where two legs meet, a clear change of direction counts as a turn.
 */
export function routeTurns(legs) {
  const coords = legs.flatMap((l, i) => (i ? l.coords.slice(1) : l.coords));
  const out = new Map();
  let start = 0;
  legs.forEach((leg, n) => {
    if (n && !(leg.imported && legs[n - 1].imported)) {
      const angle = bend(coords, start), size = Math.abs(angle), side = angle < 0 ? 'left' : 'right';
      if (size > 150) out.set(start, 'U_turn');
      else if (size > 120) out.set(start, `Sharp_${side}_turn`);
      else if (size > 45) out.set(start, side === 'left' ? 'Left_turn' : 'Right_turn');
    }
    for (const [i, type] of leg.turns ?? []) if (!out.has(start + i)) out.set(start + i, type);
    start += leg.coords.length - 1;
  });
  return [...out].sort((a, b) => a[0] - b[0]);
}
