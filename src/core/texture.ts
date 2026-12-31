import { boxMean, percentiles } from './stats';

const LEVELS = 32;
/** The texture of a pixel is read from a square this many pixels to each side of it. */
const REACH = 2;

/**
 * How rough or even the ground looks around each pixel. These are the contrast and homogeneity of Haralick and others
 * (1973) for pixels side by side and one above the other. Both depend only on the step between two neighbours, so
 * averaging the steps gives exactly what counting pairs of grey levels would.
 */
export function texture(bands: Float32Array[], mask: Uint8Array, width: number, height: number, scale = greyScale(bands, mask)): { rough: Float32Array; even: Float32Array; scale: [number, number][] } {
  const n = mask.length;
  const grey = new Float32Array(n);
  for (const [k, b] of bands.entries()) {
    const [lo, hi] = scale[k];
    const span = (hi - lo || 1) * bands.length;
    for (let i = 0; i < n; i++) grey[i] += Math.min(1 / bands.length, Math.max(0, (b[i] - lo) / span));
  }
  for (let i = 0; i < n; i++) grey[i] = mask[i] ? Math.min(LEVELS - 1, Math.floor(grey[i] * LEVELS)) : NaN;
  const steps = (offset: number, last: (i: number) => boolean): [Float32Array, Float32Array] => {
    const contrast = new Float32Array(n).fill(NaN);
    const alike = new Float32Array(n).fill(NaN);
    for (let i = 0; i < n; i++) {
      if (last(i)) continue;
      const t = (grey[i] - grey[i + offset]) ** 2;
      contrast[i] = t;
      alike[i] = 1 / (1 + t);
    }
    return [contrast, alike].map((d) => boxMean(d, width, height, REACH)) as [Float32Array, Float32Array];
  };
  const [c1, h1] = steps(1, (i) => i % width === width - 1);
  const [c2, h2] = steps(width, (i) => i >= n - width);
  // The last row and column have a neighbour on one side only.
  const both = (a: Float32Array, b: Float32Array): Float32Array => a.map((v, i) => (!mask[i] ? NaN : v !== v ? (b[i] === b[i] ? b[i] : 0) : b[i] !== b[i] ? v : (v + b[i]) / 2));
  return { rough: both(c1, c2).map(Math.sqrt), even: both(h1, h2), scale };
}

/** What counts as black and as white in each band. A saved model brings that of the image it learned from. */
const greyScale = (bands: Float32Array[], mask: Uint8Array): [number, number][] => bands.map((b) => percentiles(b, [0.02, 0.98], mask) as [number, number]);
