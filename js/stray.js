// Notices when you leave the route, and says which way it is.
const SURE = 8000; // milliseconds off the route before it counts: a single bad position does not

/** Metres off the route that count as having left it, for a position that is right to within `accuracy` metres. */
export const strayLimit = (accuracy) => Math.max(50, accuracy * 1.5);

/**
 * Returns a function to call with every position: `off` metres from the route, with its `limit` and the time
 * `t` in milliseconds. It gives true once each time you leave the route, having been well on it before.
 */
export function strayWatch() {
  let on = false, since = null;
  return ({ off, limit, t }) => {
    if (off <= limit) {
      if (off <= limit * 0.6) on = true;
      since = null;
      return false;
    }
    if (!on) return false;
    since ??= t;
    if (t - since < SURE) return false;
    on = false;
    return true;
  };
}

const NAMES = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** The direction from one [lng, lat] to another, such as "north-east". */
export function direction(from, to) {
  const east = (to[0] - from[0]) * Math.cos((from[1] * Math.PI) / 180), north = to[1] - from[1];
  return NAMES[(Math.round(Math.atan2(east, north) / (Math.PI / 4)) + 8) % 8];
}
