import { symmetricEigen } from './pca';

/**
 * The usual ground of an image, and how its bands vary together. Bands mostly rise and fall as one, so a pixel can be
 * remarkable without being very bright or dark in any of them.
 */
export interface Spread {
  mean: number[];
  /**
   * whiten[c][b]: turns a difference from the mean into steps that are equally common in every direction. Bands that
   * only repeat others leave fewer rows than there are bands.
   */
  whiten: number[][];
}

/** Pixels that are enough to know the mean and the spread. */
const ENOUGH = 400_000;
/** Directions with less than this share of an average band's spread hold nothing but rounding. */
const EMPTY = 1e-7;

export function measureSpread(bands: Float32Array[], mask: Uint8Array): Spread {
  const d = bands.length;
  const step = Math.max(1, Math.floor(mask.length / ENOUGH));
  const mean = new Array<number>(d).fill(0);
  let n = 0;
  for (let i = 0; i < mask.length; i += step) {
    if (!mask[i]) continue;
    n++;
    for (let b = 0; b < d; b++) mean[b] += bands[b][i];
  }
  if (n < 2) throw new Error('There are too few pixels with data.');
  for (let b = 0; b < d; b++) mean[b] /= n;
  const cov = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  const v = new Float64Array(d);
  for (let i = 0; i < mask.length; i += step) {
    if (!mask[i]) continue;
    for (let b = 0; b < d; b++) v[b] = bands[b][i] - mean[b];
    for (let a = 0; a < d; a++) for (let b = a; b < d; b++) cov[a][b] += v[a] * v[b];
  }
  // Bands can be in different units, such as metres and degrees, so each is put on its own scale first.
  const sd = cov.map((row, b) => Math.sqrt(row[b] / n) || 1);
  const alike = cov.map((_, a) => cov.map((__, b) => cov[Math.min(a, b)][Math.max(a, b)] / n / (sd[a] * sd[b])));
  const { values, vectors } = symmetricEigen(alike);
  const whiten = values.flatMap((x, c) => (x > EMPTY ? [vectors.map((row, b) => row[c] / Math.sqrt(x) / sd[b])] : []));
  return { mean, whiten };
}

/** A set of band values as steps away from the usual ground. */
export function stepsFrom({ mean, whiten }: Spread, values: ArrayLike<number>): number[] {
  return whiten.map((w) => w.reduce((sum, x, b) => sum + x * (values[b] - mean[b]), 0));
}

export const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
};
