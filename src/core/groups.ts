import type { Band, Units } from './types';

interface Family {
  name: string;
  /** For a group that has the name to itself. */
  colour: string;
  /** From the darkest group to the brightest, when several share the name. */
  ramp: string[];
  order: number;
}

const FAMILY: Record<string, Family> = {
  water: { name: 'Open water', colour: '#2a7fb8', ramp: ['#0b3a66', '#2a7fb8', '#a5d6ec'], order: 0 },
  wet: { name: 'Wet or shaded ground', colour: '#5a7d8c', ramp: ['#2f444d', '#5a7d8c', '#abc3ca'], order: 1 },
  dense: { name: 'Dense plants', colour: '#17693c', ramp: ['#0d4a2a', '#2b8a52', '#94cd8a'], order: 2 },
  some: { name: 'Grass, crops or shrubs', colour: '#9cc65f', ramp: ['#5f7f28', '#9cc65f', '#d9ebac'], order: 3 },
  thin: { name: 'Thin or dry plants', colour: '#d9d06b', ramp: ['#7d6b14', '#d0c34f', '#f8f3c4'], order: 4 },
  bare: { name: 'Bare or built-up ground', colour: '#c98a4b', ramp: ['#6d3f20', '#c98a4b', '#f0d2a6'], order: 5 },
  bright: { name: 'Very bright ground or roofs', colour: '#f0c3b0', ramp: ['#a9503f', '#dc9482', '#fae0d6'], order: 6 },
};

/** The colour a share of the way along a ramp, from 0 to 1. */
function along(ramp: string[], share: number): string {
  const at = Math.min(ramp.length - 2, Math.floor(share * (ramp.length - 1)));
  const t = share * (ramp.length - 1) - at;
  const channel = (hex: string, c: number): number => parseInt(hex.slice(1 + c * 2, 3 + c * 2), 16);
  return `#${[0, 1, 2].map((c) => Math.round(channel(ramp[at], c) * (1 - t) + channel(ramp[at + 1], c) * t).toString(16).padStart(2, '0')).join('')}`;
}

const SPARE = ['#2a7fb8', '#e08a2e', '#17693c', '#d9698f', '#d9c94a', '#7a5fc7', '#8cc7e3', '#9a5b2b', '#74b36c', '#5a7d8c'];

/** A cautious guess at what a group is, from its average reflectance. Null when the numbers cannot say. */
export function guessFamily(centre: number[], bands: Pick<Band, 'key'>[], units: Units): string | null {
  if (units !== 'reflectance') return null;
  const at = (k: string): number | undefined => {
    const i = bands.findIndex((b) => b.key === k);
    return i < 0 ? undefined : centre[i];
  };
  const red = at('red');
  const green = at('green');
  const nir = at('nir');
  if (red === undefined || green === undefined || nir === undefined) return null;
  const swir = at('swir1');
  const ndvi = (nir - red) / (nir + red);
  const ndwi = (green - nir) / (green + nir);
  const visible = (red + green + (at('blue') ?? green)) / 3;
  if (ndwi > 0.05 && nir < 0.15 && (swir === undefined || swir < 0.1)) return 'water';
  // Anything this dark is water or shadow, even when a little green in it lifts the plant score.
  if (nir < 0.13 && visible < 0.09) return 'wet';
  if (ndvi >= 0.62) return 'dense';
  if (ndvi >= 0.4) return 'some';
  if (ndvi >= 0.25) return 'thin';
  if (visible > 0.24) return 'bright';
  return 'bare';
}

export interface GroupName {
  name: string;
  color: string;
  order: number;
  guessed: boolean;
  /** True when other groups have the same name, apart from its number. */
  shared: boolean;
}

/**
 * Names and colours for a set of groups. Names carry a question mark because they are guesses. Groups that share a name
 * are numbered from the darkest to the brightest, and stay within the colours of that name, so that a fifth kind of dry
 * ground does not turn up in the blue of water.
 */
export function nameGroups(centres: number[][], bands: Pick<Band, 'key'>[], units: Units): GroupName[] {
  const families = centres.map((c) => guessFamily(c, bands, units));
  const light = centres.map((c) => c.reduce((a, b) => a + b, 0));
  return families.map((f, i) => {
    if (!f) return { name: `Group ${i + 1}`, color: SPARE[i % SPARE.length], order: i, guessed: false, shared: false };
    const { name, colour, ramp, order } = FAMILY[f];
    const alike = families.flatMap((g, j) => (g === f ? [j] : [])).sort((a, b) => light[a] - light[b]);
    if (alike.length === 1) return { name: `${name}?`, color: colour, order: order * 100, guessed: true, shared: false };
    const at = alike.indexOf(i);
    // Two groups need not go to the ends of the ramp to be told apart. Many do.
    const edge = 1 / alike.length ** 2;
    return { name: `${name} ${at + 1}?`, color: along(ramp, edge + (1 - 2 * edge) * (at / (alike.length - 1))), order: order * 100 + at, guessed: true, shared: true };
  });
}
