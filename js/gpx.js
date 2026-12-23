const esc = (s) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function toGpx(name, coords, stops = []) {
  const pts = coords.map(([lng, lat, ele]) =>
    `<trkpt lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}">${Number.isFinite(ele) ? `<ele>${ele.toFixed(1)}</ele>` : ''}</trkpt>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="u-planner" xmlns="http://www.topografix.com/GPX/1/1">
<metadata><name>${esc(name)}</name></metadata>
${stops.map((s) => `<wpt lat="${s.lat.toFixed(6)}" lon="${s.lng.toFixed(6)}"><name>${esc(s.name)}</name></wpt>\n`).join('')}<trk><name>${esc(name)}</name><trkseg>
${pts.join('\n')}
</trkseg></trk>
</gpx>
`;
}

export function fromGpx(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('This file is not valid GPX.');
  const all = (tag) => [...doc.getElementsByTagNameNS('*', tag)];
  const nodes = all('trkpt').length ? all('trkpt') : all('rtept');
  const coords = [];
  for (const n of nodes) {
    const lng = parseFloat(n.getAttribute('lon')), lat = parseFloat(n.getAttribute('lat'));
    if (!(Math.abs(lng) <= 180 && Math.abs(lat) <= 85)) continue;
    const last = coords.at(-1);
    if (last && last[0] === lng && last[1] === lat) continue;
    const ele = parseFloat(n.getElementsByTagNameNS('*', 'ele')[0]?.textContent);
    coords.push([lng, lat, Number.isFinite(ele) ? ele : null]);
  }
  if (coords.length < 2) throw new Error('This GPX file has no track or route in it.');
  const owner = nodes[0].closest('trk, rte');
  const name = [...(owner?.children ?? [])].find((c) => c.localName === 'name')?.textContent
    ?? doc.querySelector('metadata > name')?.textContent ?? '';
  const stops = all('wpt').flatMap((n) => {
    const lng = parseFloat(n.getAttribute('lon')), lat = parseFloat(n.getAttribute('lat'));
    if (!(Math.abs(lng) <= 180 && Math.abs(lat) <= 85)) return [];
    return [{ lng, lat, name: n.getElementsByTagNameNS('*', 'name')[0]?.textContent.trim() ?? '' }];
  });
  return { name: name.trim(), coords, stops };
}
