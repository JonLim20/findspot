import type { Band, Units } from './types';

interface Family {
  name: string;
  colours: string[];
  order: number;
}

const FAMILY: Record<string, Family> = {
  water: { name: 'Open water', colours: ['#2a7fb8', '#11497c', '#8cc7e3'], order: 0 },
  wet: { name: 'Wet or shaded ground', colours: ['#5a7d8c', '#8aa7b0', '#3b5561'], order: 1 },
  dense: { name: 'Dense plants', colours: ['#17693c', '#0a4326', '#3f9455', '#74b36c'], order: 2 },
  some: { name: 'Grass, crops or shrubs', colours: ['#9cc65f', '#c3d97e', '#7c9f3f'], order: 3 },
  thin: { name: 'Thin or dry plants', colours: ['#d9d06b', '#b9a93f', '#efe59a'], order: 4 },
  bare: { name: 'Bare or built-up ground', colours: ['#c98a4b', '#9a5b2b', '#e6bb84', '#6d3f20'], order: 5 },
  bright: { name: 'Very bright ground or roofs', colours: ['#f0c3b0', '#d98f7c', '#b4614f'], order: 6 },
};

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

/** Names and colours for a set of groups. Names carry a question mark because they are guesses. */
export function nameGroups(centres: number[][], bands: Pick<Band, 'key'>[], units: Units): { name: string; color: string; order: number; guessed: boolean }[] {
  const families = centres.map((c) => guessFamily(c, bands, units));
  const used: Record<string, number> = {};
  const totals: Record<string, number> = {};
  for (const f of families) if (f) totals[f] = (totals[f] ?? 0) + 1;
  return families.map((f, i) => {
    if (!f) return { name: `Group ${i + 1}`, color: SPARE[i % SPARE.length], order: i, guessed: false };
    const n = (used[f] = (used[f] ?? 0) + 1);
    const fam = FAMILY[f];
    return {
      name: totals[f] > 1 ? `${fam.name} ${n}?` : `${fam.name}?`,
      color: n <= fam.colours.length ? fam.colours[n - 1] : SPARE[i % SPARE.length],
      order: fam.order * 100 + n,
      guessed: true,
    };
  });
}
