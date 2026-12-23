// A quick approximate line between two points, shown until the real one arrives. It comes from
// the Valhalla server of FOSSGIS, which answers fast but knows less about trails than BRouter.
const URL_ROUTE = 'https://valhalla1.openstreetmap.de/route';
const GAP = 1050; // ms: the server allows one request a second

/** Valhalla's encoded line, as [lng, lat] pairs. */
export function decode(text) {
  const out = [], sum = [0, 0];
  for (let i = 0; i < text.length;) {
    for (const k of [0, 1]) {
      let value = 0, shift = 0, b;
      do { b = text.charCodeAt(i++) - 63; value |= (b & 31) << shift; shift += 5; } while (b >= 32);
      sum[k] += value & 1 ? ~(value >> 1) : value >> 1;
    }
    out.push([sum[1] / 1e6, sum[0] / 1e6]);
  }
  return out;
}

let last = 0, queue = Promise.resolve();
/** Null when there is no line, or nobody needs it any more by the time it can be asked for. */
export function sketchLeg(a, b, { profile, maxSac }, stillNeeded = () => true) {
  const job = queue.then(async () => {
    if (!stillNeeded()) return null;
    await new Promise((r) => setTimeout(r, Math.max(0, last + GAP - Date.now())));
    if (!stillNeeded()) return null;
    last = Date.now();
    const res = await fetch(URL_ROUTE, {
      method: 'POST', signal: AbortSignal.timeout(6000), headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        locations: [a, b].map(([lon, lat]) => ({ lon, lat })), costing: 'pedestrian', directions_type: 'none',
        costing_options: { pedestrian: { max_hiking_difficulty: maxSac, use_tracks: 1, walkway_factor: 0.6, use_hills: 1, shortest: profile === 'shortest' } },
      }),
    });
    return res.ok ? decode((await res.json()).trip.legs[0].shape) : null;
  }).catch(() => null);
  queue = job;
  return job;
}
