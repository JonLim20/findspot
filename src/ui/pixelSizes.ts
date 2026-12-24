import { gridOfSize, mapPixel, sameSize, type ResampleMethod } from '../core/resample';
import type { Grid } from '../core/types';
import { fits } from '../sources/resampled';

/** What the choosers of a pixel size have in common: the one for the whole image on Look, and the one for a single layer. */

/** Pixel sizes that people often need to match. */
const KNOWN: SizeIdea[] = [
  { metres: 3, name: 'as PlanetScope', short: 'PlanetScope' },
  { metres: 10, name: 'as Sentinel-2', short: 'Sentinel-2' },
  { metres: 30, name: 'as Landsat', short: 'Landsat' },
];

export const FAMILIES: { id: ResampleMethod['family']; title: string }[] = [
  { id: 'blend', title: 'Blend the pixels around the middle' },
  { id: 'sum', title: 'Look at all the ground under a new pixel' },
  { id: 'copy', title: 'Copy one pixel' },
];

export interface SizeIdea {
  metres: number;
  name: string;
  /** For where there is less room. */
  short?: string;
}

/** Sizes to offer, from the smallest up. Those in "more" come first where two are the same, and are offered even where they do not fit. */
export function sizeIdeas(from: Grid, more: SizeIdea[] = []): SizeIdea[] {
  const now = mapPixel(from).x;
  const ideas: SizeIdea[] = [...more, { metres: now / 2, name: 'half as wide', short: 'half' }, { metres: now * 2, name: 'twice as wide', short: 'double' }, ...KNOWN];
  return ideas
    .filter((x, i) => !sameSize(x.metres, now) && ideas.findIndex((y) => sameSize(x.metres, y.metres)) === i && (i < more.length || fits(gridOfSize(from, x.metres))))
    .sort((a, b) => a.metres - b.metres);
}

/** A size in metres as someone types it, or null while it is none. */
export function readSize(text: string): number | null {
  const v = Number(text.replace(',', '.'));
  return v > 0 && Number.isFinite(v) ? v : null;
}
