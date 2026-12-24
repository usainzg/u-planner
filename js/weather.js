// Hourly forecast for points on the route, from Open-Meteo (no key needed).
const FIELDS = [
  'temperature_2m', 'apparent_temperature', 'precipitation_probability', 'precipitation', 'weather_code', 'wind_gusts_10m',
  'wind_direction_10m', 'visibility', 'relative_humidity_2m', 'snow_depth', 'uv_index',
].join(',');
// Two services that work apart from the main one, to see how sure the forecast is.
const OTHERS = ['ecmwf_ifs025', 'icon_seamless'];
const CODES = [
  [[0], 'Clear'], [[1], 'Mostly clear'], [[2], 'Partly cloudy'], [[3], 'Overcast'], [[45, 48], 'Fog'],
  [[51, 53, 55], 'Drizzle'], [[56, 57, 66, 67], 'Freezing rain'], [[61], 'Light rain'], [[63], 'Rain'], [[65], 'Heavy rain'],
  [[71, 77], 'Light snow'], [[73], 'Snow'], [[75], 'Heavy snow'], [[80, 81], 'Rain showers'], [[82], 'Heavy showers'],
  [[85, 86], 'Snow showers'], [[95, 96, 99], 'Thunderstorm'],
];
export const describe = (code) => CODES.find(([list]) => list.includes(code))?.[1] ?? 'Unknown';

const HOUR = 3600;
const kept = new Map(); // answers by query, for 30 minutes

async function ask(points, days, more) {
  const list = (f) => points.map(f).join(',');
  // About 100 m of precision is plenty for weather and says less about the exact route.
  const query = String(new URLSearchParams({
    latitude: list((p) => p.lat.toFixed(3)), longitude: list((p) => p.lng.toFixed(3)), elevation: list((p) => Math.round(p.ele)),
    timeformat: 'unixtime', forecast_days: days, ...more,
  }));
  for (const [key, k] of kept) if (Date.now() - k.at > 18e5) kept.delete(key);
  if (kept.has(query)) return kept.get(query);
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${query}`, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Forecast ${res.status}`);
  const answer = { at: Date.now(), data: [(await res.json())].flat().map((d) => d.hourly) };
  kept.set(query, answer);
  return answer;
}
/** { at, data }: when it was asked for, and an hourly series for each { lat, lng, ele }. */
export const forecast = (points, days = 16) => ask(points, days, { hourly: FIELDS });
/** What other services say about rain and gusts: one list of series, as in `forecast`, for each. */
export async function otherForecasts(points, days = 16) {
  const { data } = await ask(points, days, { hourly: 'temperature_2m,precipitation,wind_gusts_10m', models: OTHERS.join(',') });
  return OTHERS.map((m) => data.map((h) => ({
    time: h.time,
    temperature_2m: h[`temperature_2m_${m}`],
    precipitation: h[`precipitation_${m}`],
    wind_gusts_10m: h[`wind_gusts_10m_${m}`],
  })));
}

/** The forecast for `date`, or null when it is outside the forecast. */
export function weatherAt(hourly, date) {
  const t = (date.getTime() / 1000 - hourly.time[0]) / HOUR, i = Math.round(t);
  if (i < 0 || i >= hourly.time.length || hourly.temperature_2m[i] == null) return null;
  // Rain and gusts are given for the hour that ends at each time.
  const j = Math.min(hourly.time.length - 1, Math.ceil(t)), at = (name, k) => hourly[name]?.[k] ?? null;
  // Nobody can time a storm to the hour, so one just before or after counts too.
  const storm = [i - 1, i, i + 1].some((k) => at('weather_code', k) >= 95);
  // Visibility is for the valley floor, humidity for your own height: above a sea of clouds the air is dry.
  const sky = at('weather_code', i);
  const sight = at('visibility', i);
  const fog = sky < 45 && sight !== null && sight < 1000 && at('relative_humidity_2m', i) >= 95;
  return {
    temp: hourly.temperature_2m[i], feels: at('apparent_temperature', i), chance: at('precipitation_probability', j),
    rain: at('precipitation', j) ?? 0, code: fog ? 45 : sky, gusts: at('wind_gusts_10m', j) ?? 0, storm,
    from: at('wind_direction_10m', i), snow: at('snow_depth', i), uv: at('uv_index', i),
  };
}
export const compass = (deg) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];

/**
 * Where to look at the weather: the named places, and others about an hour apart between them.
 * `named` are { name, at: sample, t }; `timeAt` gives the seconds until a sample is reached.
 */
export function spotsAlong(samples, named, timeAt, most = 16) {
  const out = named.slice(), moving = samples.at(-1).time, free = Math.max(0, most - named.length);
  const step = Math.max(HOUR, moving / (free + 1));
  for (let k = 1, i = 0; k * step < moving; k++) {
    while (samples[i].time < k * step) i++;
    const at = samples[i];
    // Close in time and place to a named one, it would only repeat it.
    if (!named.some((n) => Math.abs(n.at.time - at.time) < step * 0.4)) out.push({ at, t: timeAt(at) });
  }
  return out.sort((a, b) => a.at.d - b.at.d);
}

const RESTING = 3 * HOUR; // a gap this long between two places is a night, not time in the open
/**
 * The weather of a whole outing: { entries, code, low, high, rain, gusts, storm }, or null when part of it
 * is beyond the forecast. `spots` have `t`, the seconds after `start`; `data` has a series for each.
 */
export function outing(data, spots, start) {
  const entries = spots.map((s, i) => ({ ...s, w: weatherAt(data[i], new Date(start.getTime() + s.t * 1000)) }));
  if (entries.some((e) => !e.w)) return null;
  const all = (f) => entries.map((e) => f(e.w)), temps = all((w) => w.temp);
  let rain = 0;
  for (let i = 1; i < entries.length; i++) {
    const [a, b] = [entries[i - 1], entries[i]], gap = b.t - a.t;
    if (gap > 0 && gap < RESTING) rain += ((a.w.rain + b.w.rain) / 2) * (gap / HOUR);
  }
  return {
    entries,
    code: Math.max(...all((w) => w.code ?? 0)),
    low: Math.min(...temps),
    high: Math.max(...temps),
    rain,
    gusts: Math.max(...all((w) => w.gusts)),
    storm: all((w) => w.storm).includes(true),
  };
}

/** How far services differ on an outing: { rain: [least, most], gusts: [least, most], differ }, or null. */
export function agreement(outings) {
  const known = outings.filter(Boolean);
  if (known.length < 2) return null;
  const range = (key) => [Math.min(...known.map((o) => o[key])), Math.max(...known.map((o) => o[key]))];
  const rain = range('rain'), gusts = range('gusts');
  // Differences that would change the plan: from hardly any rain to a wet day, or from breezy to rough.
  return {
    rain,
    gusts,
    differ: (rain[1] - rain[0] >= 3 && rain[1] > 2 * rain[0]) || (gusts[1] - gusts[0] >= 25 && gusts[1] >= 50),
  };
}

/** Plain warnings for conditions that should change a mountain plan. */
export function hazards(entries) {
  const known = entries.filter((e) => e.w);
  const where = (test) => [...new Set(known.filter((e) => test(e.w)).map((e) => e.name))];
  const say = (names, text) => (names.length
    ? [`${text}: ${names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ')}.`]
    : []);
  return [
    ...say(where((w) => w.storm ?? w.code >= 95), 'Thunderstorms'),
    ...say(where((w) => w.gusts >= 60), 'Gusts of 60 km/h or more'),
    ...say(where((w) => w.feels !== null && w.feels <= -15), 'Feels like −15° or colder'),
    ...say(where((w) => w.feels >= 32), 'Feels like 32° or hotter'),
    ...say(where((w) => [56, 57, 66, 67].includes(w.code)), 'Freezing rain'),
    ...say(where((w) => [45, 48].includes(w.code)), 'Fog or cloud, so little to see'),
    ...say(where((w) => w.snow >= 0.05), 'Snow may lie on the ground'),
    ...say(where((w) => w.temp <= 0 && !(w.snow >= 0.05)), 'Below zero, so ice is possible'),
    ...say(where((w) => w.uv >= 8), 'Very strong sun, UV 8 or more'),
  ];
}
