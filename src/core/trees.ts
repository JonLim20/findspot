import { gridBox, lngLatToPixel, MOST_ACROSS, pixelSizeM } from './geo';
import { paintScore } from './render';
import { valuesOnto } from './layerPixels';
import type { ResampleId } from './resample';
import type { Grid, LngLat } from './types';

/** How tall the trees are, from a map of the whole world that a model made from sharp satellite pictures (Brandt and others 2026). */
export interface Canopy {
  grid: Grid;
  /** Metres above the ground, on average over each pixel with its gaps. 0 is open ground, and also where the map has no data. NaN beyond its files. */
  tall: Float32Array;
}

/** Metres between two of its heights on the equator. */
const FINEST = 1.2;
/** What is lower than this is not worth calling a tree, and the map is not that exact. */
export const LEAST_TALL = 1;

/** Pixels that a layer of trees may have. */
const MOST_PIXELS = 6e6;

/** The pixels to read them with: finer than those of the image where that is coarse, because one satellite pixel can hold several trees. */
export function canopyGrid(image: Grid): Grid {
  const { x } = pixelSizeM(image);
  const { width, height } = image;
  const by = Math.max(1, Math.min(Math.floor(x / FINEST + 0.1), Math.floor(Math.sqrt(MOST_PIXELS / (width * height))), Math.floor(MOST_ACROSS / Math.max(width, height))));
  return by === 1 ? image : { ...image, resX: image.resX / by, resY: image.resY / by, width: width * by, height: height * by };
}

/** The files are the squares of web maps at this zoom. */
const ZOOM = 10;

/** The files that a grid touches, by the key that Bing Maps gives each square: one digit for every zoom, from 0 at the top left to 3 at the bottom right. */
export function canopyFiles(grid: Grid): string[] {
  const [west, south, east, north] = gridBox(grid);
  const n = 2 ** ZOOM;
  const col = (lng: number): number => Math.min(n - 1, Math.max(0, Math.floor(((lng + 180) / 360) * n)));
  const row = (lat: number): number => Math.min(n - 1, Math.max(0, Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n)));
  const out: string[] = [];
  for (let y = row(north); y <= row(south); y++) {
    for (let x = col(west); x <= col(east); x++) out.push(Array.from({ length: ZOOM }, (_, i) => ((x >> (ZOOM - 1 - i)) & 1) + 2 * ((y >> (ZOOM - 1 - i)) & 1)).join(''));
  }
  return out;
}

export type TreeColours = 'green' | 'bright';

export const TREE_COLOURS: Record<TreeColours, { name: string; stops: string[] }> = {
  green: { name: 'Greens', stops: ['#eef5c4', '#a9d18a', '#4f9f5b', '#1b6a45', '#0a3527'] },
  bright: { name: 'Yellow to purple', stops: ['#fff2a8', '#f9b24e', '#e4552e', '#9a2170', '#3a0e6c'] },
};

/** The least and the most metres that can have the darkest colour. */
export const LEAST_TALLEST = 3;
export const MOST_TALLEST = 80;

/** The height that the darkest colour should stand for, so that the taller trees of this place stand out. */
export function usualTallest({ tall }: Canopy): number {
  const step = Math.max(1, Math.floor(tall.length / 200_000));
  const some = tall.filter((v, i) => i % step === 0 && v >= LEAST_TALL).sort();
  if (!some.length) return 10;
  const high = some[Math.floor(some.length * 0.98)];
  return Math.min(60, Math.max(5, high < 10 ? Math.ceil(high) : Math.ceil(high / 5) * 5));
}

/** Trees in colour and everything lower left open, so that the picture shows between them. */
export function paintTrees({ tall }: Canopy, tallest: number, colours: TreeColours): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(tall.length * 4);
  paintScore(out, tall.map((v) => (v >= LEAST_TALL ? v : NaN)), [LEAST_TALL, tallest], TREE_COLOURS[colours].stops);
  return out;
}

export function canopyOnto(c: Canopy, to: Grid, method: ResampleId): Canopy {
  return { grid: to, tall: valuesOnto(c.tall, c.grid, to, method) };
}

/** The height at a place, or null beyond the image and the map. */
export function tallAt({ grid, tall }: Canopy, at: LngLat): number | null {
  const p = lngLatToPixel(grid, at);
  const v = p ? tall[p.row * grid.width + p.col] : NaN;
  return v === v ? v : null;
}

/** Whether there is anything to see, and otherwise why not. */
export function treesThere({ tall }: Canopy): 'trees' | 'none' | 'no data' {
  let known = false;
  for (const v of tall) {
    if (v >= LEAST_TALL) return 'trees';
    if (v === v) known = true;
  }
  return known ? 'none' : 'no data';
}
