import type { ClassInfo, MethodId } from './types';

/** The colours of classes: the usual ones, ready sets to change to, and whether two can be told apart. */

/** Class ideas in colours people expect. Every pair stays apart for colour-blind readers too. */
export const CLASS_IDEAS: { name: string; color: string }[] = [
  { name: 'Forest', color: '#155a30' },
  { name: 'Fields', color: '#fce078' },
  { name: 'Water', color: '#2b7fe1' },
  { name: 'Bare ground', color: '#b06d26' },
  { name: 'Grass', color: '#58c341' },
  { name: 'Buildings', color: '#e72898' },
];
export const OWN_COLOURS = ['#581a9b', '#6fd1f5', ...CLASS_IDEAS.map((i) => i.color).reverse()];

/** Ten colours, for the most groups there can be, that also stay apart for colour-blind readers. The last two are for want of others. */
export const FAR_APART = [...OWN_COLOURS, '#1f1f1f', '#c3fff0'];

/** From a strong drop to a strong rise. */
export const CHANGE_COLOURS = ['#8f3b1b', '#dc9a6a', '#eceeea', '#7db9c2', '#14606e'];
// Both from ColorBrewer, where they are called RdBu and PRGn.
const RED_BLUE = ['#ca0020', '#f4a582', '#f7f7f7', '#92c5de', '#0571b0'];
const PURPLE_GREEN = ['#7b3294', '#c2a5cf', '#f7f7f7', '#a6dba0', '#008837'];

/** Where a colour lies in Oklab (Ottosson 2020), a space in which equal distances look about equally different. */
function place(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => (v <= 10 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/** How different two colours look. Black and white are 100 apart. */
export function difference(a: string, b: string): number {
  const [p, q] = [place(a), place(b)];
  return 100 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/** Below this, two colours in different parts of a map pass for the same one. */
const ALIKE = 5;

const isGrey = (hex: string): boolean => Math.hypot(place(hex)[1], place(hex)[2]) < 0.02;

/**
 * The two classes that are hardest to tell apart, if the user's own choice of colours made them so. Two greys do not
 * count, because that is how a specialist lets the classes that do not matter step back.
 */
export function tooAlike(classes: ClassInfo[]): [ClassInfo, ClassInfo] | null {
  let worst: [ClassInfo, ClassInfo] | null = null;
  let least = ALIKE;
  classes.forEach((a, i) => {
    for (const b of classes.slice(i + 1)) {
      if ((a.color === a.usual && b.color === b.usual) || (isGrey(a.color) && isGrey(b.color))) continue;
      const d = difference(a.color, b.color);
      if (d < least) [worst, least] = [[a, b], d];
    }
  });
  return worst;
}

/** Shares out a set of colours so that each class keeps one close to its usual colour: water stays blue, and plants green. */
function shareOut(classes: ClassInfo[], set: string[]): Map<number, string> {
  const pairs = classes.flatMap((c) => set.map((color) => ({ c, color, d: difference(c.usual, color) }))).sort((a, b) => a.d - b.d);
  const out = new Map<number, string>();
  const taken = new Set<string>();
  for (const { c, color } of pairs) {
    if (out.has(c.value) || taken.has(color)) continue;
    out.set(c.value, color);
    taken.add(color);
  }
  return out;
}

export interface ColourSet {
  name: string;
  /** When a specialist would choose it. */
  why: string;
  /** The colour of each class, by its value. */
  colours: Map<number, string>;
}

/** Sets that suit the kind of map. The usual colours come first. */
export function colourSets(method: MethodId, classes: ClassInfo[]): ColourSet[] {
  const usual = new Map(classes.map((c) => [c.value, c.usual]));
  if (method === 'compare') {
    const along = (set: string[]): Map<number, string> => new Map(classes.map((c) => [c.value, set[c.value - 1]]));
    return [
      { name: 'Brown and teal', why: 'The usual colours. Brown for a drop and teal for a rise.', colours: usual },
      { name: 'Red and blue', why: 'Stronger, so small patches of change are easier to see.', colours: along(RED_BLUE) },
      { name: 'Purple and green', why: 'Suits plant scores. Green where plants gained, purple where they lost.', colours: along(PURPLE_GREEN) },
    ];
  }
  const apart = shareOut(classes, FAR_APART.slice(0, Math.max(classes.length, OWN_COLOURS.length)));
  const sets = [{ name: 'The usual colours', why: method === 'group' ? 'Groups that seem to be the same kind of ground have shades of one colour.' : 'The colours your classes had when you made them.', colours: usual }];
  // Classes made here begin with these colours, so there would be nothing to choose.
  if (classes.some((c) => c.usual !== apart.get(c.value))) sets.push({ name: 'Easy to tell apart', why: 'Every class stands out from the others, also for people with colour blindness.', colours: apart });
  return sets.length > 1 ? sets : [];
}

export const isUsing = (classes: ClassInfo[], { colours }: ColourSet): boolean => classes.every((c) => colours.get(c.value) === c.color);
