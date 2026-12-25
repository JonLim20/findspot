import { boxSizeKm, MOST_ACROSS } from '../core/geo';
import type { LngLatBox } from '../core/types';

/**
 * How much detail an image is opened with. Clarity comes before speed: every pixel of the original, up to what the
 * computer can hold. Larger areas say so before they are opened.
 */

/** Memory of the computer in gigabytes, rounded by the browser to 1, 2, 4, 8, 16 or 32. Firefox and Safari do not tell. */
const memory = typeof navigator === 'undefined' ? undefined : (navigator as { deviceMemory?: number }).deviceMemory;

/**
 * The most pixels that an open image may have. Measured in December 2026 with 36 million pixels of 7 bands: 2 GB for
 * the open image, and about 6 GB at the busiest moment of an analysis.
 */
export const mostPixelsWith = (gigabytes = 8): number => (gigabytes >= 16 ? 40e6 : gigabytes >= 8 ? 24e6 : gigabytes >= 4 ? 10e6 : gigabytes >= 2 ? 4e6 : 1.25e6);
export const MAX_PIXELS = mostPixelsWith(memory);

/** An image with more bands than usual has to make do with fewer pixels. */
export const mostPixels = (bands: number): number => Math.round(MAX_PIXELS * Math.min(1, 8 / bands));

/** With more pixels than this, opening an image takes long enough that people should know before. */
export const MANY_PIXELS = 8e6;

/** How many times larger the pixels of an area have to be than the finest ones, so that the browser can hold it. */
export function stepFor(area: LngLatBox, metres: number, most = MAX_PIXELS): number {
  const { width, height } = boxSizeKm(area);
  return Math.max(1, Math.ceil(Math.sqrt((width * height * 1e6) / (metres * metres * most)) - 0.02), Math.ceil((Math.max(width, height) * 1000) / metres / MOST_ACROSS));
}

/** Pixels in a picture of an area. */
export function pixelsIn(area: LngLatBox, metres: number): number {
  const { width, height } = boxSizeKm(area);
  return (width * height * 1e6) / (metres * metres);
}

/** One picture in larger pixels, for those in a hurry. */
export type Coarser = 1 | 2 | 4;

/** Works through a list with a fixed number of jobs under way at once. */
export async function inTurn<T>(atOnce: number, list: T[], work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...list];
  await Promise.all(
    Array.from({ length: Math.min(atOnce, queue.length) }, async () => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) await work(next);
    }),
  );
}
