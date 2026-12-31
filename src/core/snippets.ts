import { meanAndSd, seededRandom } from './stats';

/**
 * Texture by comparison with snippets of the image itself: the random convolutional features of Rolf and others (2021),
 * who call the method MOSAIKS. Small squares are cut out of the image at random places, and every place is scored by how
 * much the ground around it looks like each of them. Nothing is trained or downloaded.
 *
 * The steps follow the RCF model of TorchGeo (MIT licence) with its mode "empirical". Two things differ, because Teach
 * needs a score for each pixel and not one for a whole picture: the average is taken over a small square around each
 * pixel, and what is hidden or lies beyond the edge is left out of it.
 */
export interface Snippets {
  /** Of each band over the whole image, so that bright bands do not drown the others. */
  mean: number[];
  sd: number[];
  /** One after the other: for each snippet, each band and each row, the weights of its pixels. */
  weights: Float32Array;
}

/** Snippets that are cut. In our tests 64 did no better, and 16 did worse. */
export const SNIPPETS = 32;
/** Pixels along the side of a snippet. */
export const SNIPPET_SIDE = 3;
/** The scores are averaged over a square that reaches this many pixels to each side. */
export const REACH = 2;
/** Pixels beside a piece of the image that its scores depend on. */
export const MARGIN = REACH + 1;
/** Likeness and unlikeness to each snippet are numbers of their own, because a high score for one is not simply a low one for the other. */
export const SNIPPET_BANDS = SNIPPETS * 2;

const TAPS = SNIPPET_SIDE ** 2;
/** Keeps snippets that hardly differ from one another from being blown up. As in the paper's own code. */
export const CALM = 0.001;
export const BIAS = -1;

/** Cuts snippets at random places. The same image always gives the same ones. */
export function cutSnippets(bands: Float32Array[], mask: Uint8Array, width: number, height: number, seed = 5): Snippets {
  const scale = bands.map((b) => meanAndSd(b, mask));
  const [mean, sd] = [scale.map((x) => x.mean), scale.map((x) => x.sd)];
  const random = seededRandom(seed);
  const size = bands.length * TAPS;
  const cut: Float64Array[] = [];
  const whole = (i: number): boolean => [-1, 0, 1].every((dy) => [-1, 0, 1].every((dx) => mask[i + dy * width + dx]));
  for (let tries = 0; cut.length < SNIPPETS && width >= SNIPPET_SIDE && height >= SNIPPET_SIDE; tries++) {
    const i = (1 + Math.floor(random() * (height - 2))) * width + 1 + Math.floor(random() * (width - 2));
    // A gap counts as average ground. That only matters where the image is nearly all cloud.
    if (!whole(i) && tries < 5000) continue;
    const one = new Float64Array(size);
    bands.forEach((b, k) => {
      for (let t = 0; t < TAPS; t++) {
        const at = i + (Math.floor(t / 3) - 1) * width + (t % 3) - 1;
        one[k * TAPS + t] = mask[at] ? (b[at] - mean[k]) / sd[k] : 0;
      }
    });
    // Only the pattern counts, and not how strong it is.
    const middle = one.reduce((a, v) => a + v, 0) / size;
    const length = Math.sqrt(one.reduce((a, v) => a + (v - middle) ** 2, 0));
    cut.push(one.map((v) => (length > 1e-8 ? (v - middle) / length : 0)));
  }
  return { mean, sd, weights: Float32Array.from(setApart(cut, size).flatMap((r) => [...r])) };
}

/**
 * Turns each snippet into weights that answer to what sets it apart, and not to what most of the image shares. This is
 * the ZCA whitening of the paper, applied twice: P (PᵀP/n + c)⁻¹. It equals (PPᵀ/n + c)⁻¹ P, which is as small as there are snippets.
 */
export function setApart(p: Float64Array[], size: number): Float64Array[] {
  const n = p.length;
  const a = p.map((x, i) => Float64Array.from(p, (y, j) => x.reduce((s, v, k) => s + v * y[k], 0) / n + (i === j ? CALM : 0)));
  const out = p.map((x) => x.slice());
  // Gauss and Jordan. The sum of squares plus a constant never needs its rows swapped.
  for (let k = 0; k < n; k++) {
    const by = 1 / a[k][k];
    for (let j = 0; j < n; j++) a[k][j] *= by;
    for (let j = 0; j < size; j++) out[k][j] *= by;
    for (let i = 0; i < n; i++) {
      const f = a[i][k];
      if (i === k || !f) continue;
      for (let j = 0; j < n; j++) a[i][j] -= f * a[k][j];
      for (let j = 0; j < size; j++) out[i][j] -= f * out[k][j];
    }
  }
  return out;
}

/** A piece of an image, with as much around the part that is asked for as there is, up to the margin. */
export interface Window {
  bands: Float32Array[];
  mask: Uint8Array;
  width: number;
  /** The part that is asked for, within the piece. */
  left: number;
  top: number;
  cols: number;
  rows: number;
}

/** Cuts the piece that is needed to score these pixels of an image. */
export function windowAround(bands: Float32Array[], mask: Uint8Array, width: number, height: number, part: { left: number; top: number; cols: number; rows: number }): Window {
  const [x0, y0] = [Math.max(0, part.left - MARGIN), Math.max(0, part.top - MARGIN)];
  const [x1, y1] = [Math.min(width, part.left + part.cols + MARGIN), Math.min(height, part.top + part.rows + MARGIN)];
  const cut = <T extends Float32Array | Uint8Array>(data: T): T => {
    if (x0 === 0 && x1 === width) return data.slice(y0 * width, y1 * width) as T;
    const out = new (data.constructor as new (n: number) => T)((x1 - x0) * (y1 - y0));
    for (let y = y0; y < y1; y++) out.set(data.subarray(y * width + x0, y * width + x1), (y - y0) * (x1 - x0));
    return out;
  };
  return { bands: bands.map(cut), mask: cut(mask), width: x1 - x0, left: part.left - x0, top: part.top - y0, cols: part.cols, rows: part.rows };
}

/**
 * How much the ground around each pixel looks like each snippet, and then how little. Every pixel is worked out from its
 * own surroundings in the same order, so the numbers do not depend on how the image was cut into pieces.
 */
export function likeness({ mean, sd, weights }: Snippets, { bands, mask, width: W, left, top, cols, rows }: Window): Float32Array<ArrayBuffer>[] {
  const H = mask.length / W;
  // A frame of average ground, which is 0 on this scale, saves asking at every edge.
  const F = W + 2;
  const even = bands.map((b, k) => {
    const out = new Float32Array(F * (H + 2));
    for (let y = 0, i = 0; y < H; y++) for (let x = 0, o = (y + 1) * F + 1; x < W; x++, i++, o++) if (mask[i]) out[o] = (b[i] - mean[k]) / sd[k];
    return out;
  });
  // The rows and columns whose own scores go into an average.
  const [y0, y1] = [Math.max(0, top - REACH), Math.min(H, top + rows + REACH)];
  const [x0, x1] = [Math.max(0, left - REACH), Math.min(W, left + cols + REACH)];
  const w = x1 - x0;
  const h = y1 - y0;
  const here = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) here.set(mask.subarray((y + y0) * W + x0, (y + y0) * W + x1), y * w);
  const average = averager(here, w, h, left - x0, top - y0, cols, rows);

  const answer = new Float32Array(w * h);
  const part = new Float32Array(w * h);
  const like: Float32Array<ArrayBuffer>[] = [];
  const unlike: Float32Array<ArrayBuffer>[] = [];
  const size = bands.length * TAPS;
  for (let s = 0; s * size < weights.length; s++) {
    answer.fill(BIAS);
    even.forEach((b, k) => {
      for (let r = 0; r < SNIPPET_SIDE; r++) {
        const at = s * size + k * TAPS + r * SNIPPET_SIDE;
        const [p, q, t] = [weights[at], weights[at + 1], weights[at + 2]];
        for (let y = 0; y < h; y++) {
          let i = (y + y0 + r) * F + x0;
          for (let o = y * w, end = o + w; o < end; o++, i++) answer[o] += p * b[i] + q * b[i + 1] + t * b[i + 2];
        }
      }
    });
    for (let i = 0; i < part.length; i++) part[i] = here[i] && answer[i] > 0 ? answer[i] : 0;
    like.push(average(part));
    for (let i = 0; i < part.length; i++) part[i] = here[i] && answer[i] < 0 ? -answer[i] : 0;
    unlike.push(average(part));
  }
  return [...like, ...unlike];
}

/** The mean over the square around each pixel that is asked for, of the pixels that are there. Hidden pixels have none themselves. */
function averager(here: Uint8Array, w: number, h: number, left: number, top: number, cols: number, rows: number): (data: Float32Array) => Float32Array<ArrayBuffer> {
  const along = new Float32Array(cols * h);
  const sums = (data: ArrayLike<number>): Float32Array<ArrayBuffer> => {
    for (let y = 0, o = 0; y < h; y++) {
      for (let x = left; x < left + cols; x++, o++) {
        let sum = 0;
        for (let i = y * w + Math.max(0, x - REACH), end = y * w + Math.min(w - 1, x + REACH); i <= end; i++) sum += data[i];
        along[o] = sum;
      }
    }
    const out = new Float32Array(cols * rows);
    for (let y = 0; y < rows; y++) {
      const o = y * cols;
      for (let r = Math.max(0, y + top - REACH), end = Math.min(h - 1, y + top + REACH); r <= end; r++) for (let x = 0; x < cols; x++) out[o + x] += along[r * cols + x];
    }
    return out;
  };
  const count = sums(here);
  for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < cols; x++, i++) if (!here[(y + top) * w + x + left]) count[i] = NaN;
  return (data) => {
    const out = sums(data);
    for (let i = 0; i < out.length; i++) out[i] /= count[i];
    return out;
  };
}
