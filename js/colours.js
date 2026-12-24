// What the profile and the map line can be coloured by.

// Diverging: blue downhill, grey flat, red uphill. Darker is steeper.
const GRADES = [
  { to: -25, color: '#1757ac', label: 'Down over 25%' },
  { to: -15, color: '#257de0', label: 'Down 15–25%' },
  { to: -5, color: '#84b9f3', label: 'Down 5–15%' },
  { to: 5, color: '#cfcfcf', label: 'Within 5%' },
  { to: 15, color: '#f0a09f', label: 'Up 5–15%' },
  { to: 25, color: '#dc3c3d', label: 'Up 15–25%' },
  { to: Infinity, color: '#941f22', label: 'Up over 25%' },
];
export const SURFACES = {
  trail: ['Trail', '#96530f'],
  gravel: ['Gravel or track', '#d9a441'],
  paved: ['Paved', '#3b6fb0'],
  unknown: ['Unknown', '#d5d8da'],
};
export const SAC = {
  T1: ['Hiking', '#b3a6f2'], T2: ['Mountain hiking', '#9480ee'], T3: ['Demanding mountain', '#7459e4'],
  T4: ['Alpine', '#5738c9'], T5: ['Demanding alpine', '#40289a'], T6: ['Difficult alpine', '#2a1966'],
};
const NO_GRADE = '#d5d8da';

/** Consecutive stretches of one colour: { color, start, end } as sample indexes. */
export function colourRuns({ samples, distance }, by) {
  const n = samples.length - 1, runs = [];
  const push = (color, start, end) => {
    if (runs.at(-1)?.color === color) runs.at(-1).end = end;
    else runs.push({ color, start, end });
  };
  if (by === 'gradient') {
    // Bins wide enough to read, each with its average gradient.
    const bin = Math.max(1, Math.round(Math.max(100, distance / 150) / samples[1].d));
    for (let i = 0; i < n; i += bin) {
      const end = Math.min(n, i + bin);
      const g = ((samples[end].ele - samples[i].ele) / (samples[end].d - samples[i].d)) * 100;
      push(GRADES.find((b) => g < b.to || b.to === Infinity).color, i, end);
    }
  } else {
    for (let i = 0; i < n; i++) {
      const s = samples[i + 1];
      push(by === 'surface' ? SURFACES[s.surface][1] : SAC[s.sac]?.[1] ?? NO_GRADE, i, i + 1);
    }
  }
  return runs;
}

/** Plain [name, colour] pairs, for images. */
export function legendItems(by) {
  if (by === 'gradient') return GRADES.map((g) => [g.label, g.color]);
  if (by === 'surface') return Object.values(SURFACES);
  return [...Object.entries(SAC).map(([k, [name, c]]) => [`${k} ${name}`, c]), ['Ungraded', NO_GRADE]];
}

export function legend(by) {
  const chip = (color, title) => `<i style="background:${color}" title="${title}"></i>`;
  if (by === 'gradient') return `Down ${GRADES.map((g) => chip(g.color, g.label)).join('')} Up <span class="scale">steps at 5, 15 and 25%</span>`;
  const items = by === 'surface' ? Object.values(SURFACES).map(([name, c]) => [name, c, name])
    : [...Object.entries(SAC).map(([k, [name, c]]) => [k, c, name]), ['Ungraded', NO_GRADE, 'No SAC grade']];
  return items.map(([name, c, title]) => `<span>${chip(c, title)} ${name}</span>`).join('');
}
