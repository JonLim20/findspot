import { reliefOnto, type Heights, type Relief } from './hillshade';
import { paintScore } from './render';
import type { Grid } from './types';

/** A slope map: how steep the ground is at every pixel, in degrees from level. It has no light, so nothing hides in shade. */

export interface Ground extends Relief {
  /** Degrees from level. NaN where there are no heights. */
  steep: Float32Array;
}

/**
 * Lays heights onto the grid of an image. "stepped" heights were rounded and not averaged since. A hillshade hardly
 * shows that, but a slope map draws a thin line along every step on flat land, so steepness is taken from softer ones.
 */
export function groundOnto(grid: Grid, heights: Heights, stepped: boolean, onProgress?: (p: number) => void): Ground {
  const relief = reliefOnto(grid, heights, (p) => onProgress?.(stepped ? p / 2 : p));
  const { east, north } = stepped ? reliefOnto(grid, softened(heights), (p) => onProgress?.((1 + p) / 2)) : relief;
  return { ...relief, steep: east.map((e, i) => (Math.atan(Math.hypot(e, north[i])) * 180) / Math.PI) };
}

/** Every height averaged with its eight neighbours, the nearer ones counting more. */
export function softened(h: Heights): Heights {
  const { width, height } = h;
  const along = (from: Float32Array, step: number, place: (i: number) => number, last: number): Float32Array<ArrayBuffer> =>
    new Float32Array(from).map((v, i) => (from[place(i) > 0 ? i - step : i] + 2 * v + from[place(i) < last ? i + step : i]) / 4);
  const rows = along(h.data, 1, (i) => i % width, width - 1);
  return { ...h, data: along(rows, width, (i) => Math.floor(i / width), height - 1) };
}

export type SlopeColours = 'grey' | 'warm';

/** Both begin with white, so that level ground keeps the colours of the picture below when the map is multiplied with it. */
export const SLOPE_COLOURS: Record<SlopeColours, { name: string; stops: string[] }> = {
  grey: { name: 'Greys', stops: ['#ffffff', '#1c2427'] },
  warm: { name: 'Reds', stops: ['#ffffff', '#fae3a4', '#f2ae5c', '#dc6a3b', '#a6312d', '#551522'] },
};

/** The least and the most degrees that can have the darkest colour. */
export const LEAST_STEEP = 2;
export const MOST_STEEP = 70;

/** The steepness that the darkest colour should stand for, so that the steeper slopes of this ground stand out: a few degrees on a plain, and dozens in mountains. */
export function usualSteepest({ steep }: Ground): number {
  const step = Math.max(1, Math.floor(steep.length / 40_000));
  const some = steep.filter((v, i) => i % step === 0 && v === v).sort();
  if (!some.length) return 30;
  const high = some[Math.floor(some.length * 0.98)];
  return Math.min(60, Math.max(4, high < 10 ? Math.ceil(high) : Math.ceil(high / 5) * 5));
}

export function paintSlope({ steep }: Ground, steepest: number, colours: SlopeColours): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(steep.length * 4);
  paintScore(out, steep, [0, steepest], SLOPE_COLOURS[colours].stops);
  return out;
}
