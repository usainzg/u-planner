// Hourly forecast for points on the route, from Open-Meteo (no key needed).
const FIELDS = 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_gusts_10m';
const CODES = [
  [[0], 'Clear'], [[1], 'Mostly clear'], [[2], 'Partly cloudy'], [[3], 'Overcast'], [[45, 48], 'Fog'],
  [[51, 53, 55], 'Drizzle'], [[56, 57, 66, 67], 'Freezing rain'], [[61], 'Light rain'], [[63], 'Rain'], [[65], 'Heavy rain'],
  [[71, 77], 'Light snow'], [[73], 'Snow'], [[75], 'Heavy snow'], [[80, 81], 'Rain showers'], [[82], 'Heavy showers'],
  [[85, 86], 'Snow showers'], [[95, 96, 99], 'Thunderstorm'],
];
export const describe = (code) => CODES.find(([list]) => list.includes(code))?.[1] ?? 'Unknown';

let last = { key: '', at: 0, data: null };

/** Forecast series for each { lat, lng, ele }. Kept for 30 minutes per set of points. */
export async function forecast(points) {
  const list = (f) => points.map(f).join(',');
  // About 100 m of precision is plenty for weather and says less about the exact route.
  const query = new URLSearchParams({
    latitude: list((p) => p.lat.toFixed(3)), longitude: list((p) => p.lng.toFixed(3)), elevation: list((p) => Math.round(p.ele)),
    hourly: FIELDS, timeformat: 'unixtime', forecast_days: 16,
  });
  const key = String(query);
  if (last.key === key && Date.now() - last.at < 18e5) return last.data;
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${key}`, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Forecast ${res.status}`);
  const data = [(await res.json())].flat().map((d) => d.hourly);
  last = { key, at: Date.now(), data };
  return data;
}

/** The forecast hour closest to `date`, or null when it is outside the forecast. */
export function weatherAt(hourly, date) {
  const t = date.getTime() / 1000;
  const i = Math.round((t - hourly.time[0]) / 3600);
  if (i < 0 || i >= hourly.time.length || hourly.temperature_2m[i] == null) return null;
  return {
    temp: hourly.temperature_2m[i], feels: hourly.apparent_temperature[i], chance: hourly.precipitation_probability[i],
    rain: hourly.precipitation[i], code: hourly.weather_code[i], gusts: hourly.wind_gusts_10m[i],
  };
}

/** Plain warnings for conditions that should change a mountain plan. */
export function hazards(entries) {
  const known = entries.filter((e) => e.w);
  const where = (test) => known.filter((e) => test(e.w)).map((e) => e.name);
  const say = (names, text) => (names.length ? [`${text}: ${names.join(', ')}.`] : []);
  return [
    ...say(where((w) => w.code >= 95), 'Thunderstorms'),
    ...say(where((w) => w.gusts >= 60), 'Gusts of 60 km/h or more'),
    ...say(where((w) => w.feels <= -15), 'Feels like −15° or colder'),
    ...say(where((w) => w.feels >= 32), 'Feels like 32° or hotter'),
    ...say(where((w) => [56, 57, 66, 67].includes(w.code)), 'Freezing rain'),
  ];
}
