import { measureSpread } from './spread';
import { percentiles } from './stats';

/**
 * The RX detector of Reed and Yu (1990). Each place is compared with the ring of ground around it: how far its colours
 * lie from the average of the ring, counted in the amounts by which the ring itself varies.
 */

/** Widths in pixels that are tried when the user does not know how big a thing they are after. */
export const SIZES = [1, 3, 5, 9];
/** Width of the ring in pixels. Narrower rings know too little about their ground, and then the grain of the image looks unusual. */
export const RING = 12;
/** Pixels left out between a place and its ring, because a thing colours the pixels beside it too. */
const GAP = 1;

/** Widths of the squares inside and outside the ring. */
export const ringAround = (size: number, ring: number): { inner: number; outer: number } => ({ inner: size + 2 * GAP, outer: size + 2 * (GAP + ring) });

/** Rows above and below a piece of the image that it has to see. */
export const reachOf = (sizes: number[], ring: number): number => Math.max(...sizes.map((size) => (ringAround(size, ring).outer - 1) / 2));

/** What every piece of the image has to know about the whole. */
export interface OddPlan {
  width: number;
  sizes: number[];
  ring: number;
  /** Taken off each band before anything is added up, so that the sums stay exact. */
  mean: number[];
  /** The least variation a ring is taken to have in each band, so that a flat pond does not make every ripple remarkable. */
  floor: number[];
}

/** Share of the grain between neighbouring pixels that every ring is taken to have at least. */
const FLOOR = 1e-3;

export function planOdd(bands: Float32Array[], mask: Uint8Array, width: number, sizes: number[], ring: number): OddPlan {
  const mean: number[] = [];
  const floor: number[] = [];
  const step = Math.max(1, Math.floor(mask.length / 200_000));
  for (const b of bands) {
    let sum = 0;
    let n = 0;
    let grain = 0;
    let pairs = 0;
    for (let i = 0; i < mask.length; i += step) {
      if (!mask[i]) continue;
      sum += b[i];
      n++;
      if ((i + 1) % width === 0 || !mask[i + 1]) continue;
      grain += (b[i + 1] - b[i]) ** 2 / 2;
      pairs++;
    }
    mean.push(sum / (n || 1));
    floor.push(FLOOR * (grain / (pairs || 1)) || 1e-12);
  }
  return { width, sizes, ring, mean, floor };
}

/** Rows of the image, with "above" and "below" more rows around them that are only looked at. */
export interface OddRows {
  bands: Float32Array[];
  mask: Uint8Array;
  above: number;
  below: number;
}

/** How far each pixel stands out from the ring around it, once for each size. NaN where too little of the ring can be seen. */
export function oddRows({ width, sizes, ring, mean, floor }: OddPlan, { bands, mask, above, below }: OddRows): Float32Array[] {
  const height = mask.length / width;
  const x = bands.map((b, k) => Float64Array.from(b, (v) => v - mean[k]));
  return sizes.map((size) => slide(x, mask, width, height, above, height - below, size, ring, floor));
}

function slide(x: Float64Array[], mask: Uint8Array, width: number, height: number, from: number, to: number, size: number, ring: number, floor: number[]): Float32Array {
  const d = x.length;
  const { inner, outer } = ringAround(size, ring);
  const near = (size - 1) / 2;
  const hole = (inner - 1) / 2;
  const far = (outer - 1) / 2;
  const out = new Float32Array((to - from) * width).fill(NaN);
  // For each column, sums over its rows: how many pixels, the bands, and every product of two bands. The place itself needs no products.
  const parts = 1 + d + (d * (d + 1)) / 2;
  const plain = 1 + d;
  const place = new Float64Array(width * plain);
  const middle = new Float64Array(width * parts);
  const wide = new Float64Array(width * parts);
  const add = (sums: Float64Array, stride: number, row: number, sign: number): void => {
    if (row < 0 || row >= height) return;
    for (let c = 0, i = row * width, o = 0; c < width; c++, i++, o += stride) {
      if (!mask[i]) continue;
      sums[o] += sign;
      let at = o + plain;
      for (let a = 0; a < d; a++) {
        const v = sign * x[a][i];
        sums[o + 1 + a] += v;
        if (stride > plain) for (let b = 0; b <= a; b++) sums[at++] += v * x[b][i];
      }
    }
  };
  for (let r = from - near; r < from + near; r++) add(place, plain, r, 1);
  for (let r = from - hole; r < from + hole; r++) add(middle, parts, r, 1);
  for (let r = from - far; r < from + far; r++) add(wide, parts, r, 1);

  const enough = Math.max(3 * d, 0.3 * (outer * outer - inner * inner));
  // The same sums for the squares around one pixel.
  const here = new Float64Array(plain);
  const small = new Float64Array(parts);
  const big = new Float64Array(parts);
  const mu = new Float64Array(d);
  const L = new Float64Array((d * (d + 1)) / 2);
  const y = new Float64Array(d);
  const take = (sums: Float64Array, col: number, into: Float64Array, sign: number): void => {
    if (col < 0 || col >= width) return;
    const stride = into.length;
    for (let p = 0, o = col * stride; p < stride; p++) into[p] += sign * sums[o + p];
  };
  for (let r = from; r < to; r++) {
    add(place, plain, r + near, 1);
    add(middle, parts, r + hole, 1);
    add(wide, parts, r + far, 1);
    here.fill(0);
    small.fill(0);
    big.fill(0);
    for (let c = 0; c < near; c++) take(place, c, here, 1);
    for (let c = 0; c < hole; c++) take(middle, c, small, 1);
    for (let c = 0; c < far; c++) take(wide, c, big, 1);
    for (let c = 0; c < width; c++) {
      take(place, c + near, here, 1);
      take(middle, c + hole, small, 1);
      take(wide, c + far, big, 1);
      const n = big[0] - small[0];
      if (mask[r * width + c] && n >= enough) {
        for (let a = 0; a < d; a++) mu[a] = (big[1 + a] - small[1 + a]) / n;
        // The Cholesky factor of the ring's covariance and the solution against it, in one pass.
        let score = 0;
        let row = 0;
        for (let a = 0; a < d; a++) {
          let rest = here[1 + a] / here[0] - mu[a];
          let col = 0;
          for (let b = 0; b <= a; b++) {
            const at = plain + row + b;
            let v = (big[at] - small[at]) / n - mu[a] * mu[b];
            for (let k = 0; k < b; k++) v -= L[row + k] * L[col + k];
            if (b < a) {
              L[row + b] = v / L[col + b];
              rest -= L[row + b] * y[b];
            } else L[row + a] = Math.sqrt(Math.max(v, 0) + floor[a]);
            col += b + 1;
          }
          y[a] = rest / L[row + a];
          score += y[a] * y[a];
          row += a + 1;
        }
        out[(r - from) * width + c] = Math.sqrt(score);
      }
      take(place, c - near, here, -1);
      take(middle, c - hole, small, -1);
      take(wide, c - far, big, -1);
    }
    add(place, plain, r - near, -1);
    add(middle, parts, r - hole, -1);
    add(wide, parts, r - far, -1);
  }
  return out;
}

/** The share of places that every size is measured against. A score of 1 is as unusual as this many of them. */
export const YARDSTICK = 0.01;

/**
 * Joins the pictures made at several sizes. Each is first divided by the value that only one place in a hundred
 * reaches, because wide squares stand out from their surroundings more than single pixels do. The strongest then wins.
 */
export function joinSizes(pictures: Float32Array[]): { values: Float32Array; best: Uint8Array | null; marks: number[] } {
  const marks = pictures.map((p) => percentiles(p, [1 - YARDSTICK], null, 200_000)[0] || 1);
  const [first, ...more] = pictures;
  const values = first.map((v) => v / marks[0]);
  if (!more.length) return { values, best: null, marks };
  const best = new Uint8Array(values.length);
  more.forEach((p, k) => {
    for (let i = 0; i < values.length; i++) {
      const v = p[i] / marks[k + 1];
      if (v > values[i] || (values[i] !== values[i] && v === v)) {
        values[i] = v;
        best[i] = k + 1;
      }
    }
  });
  return { values, best, marks };
}

/** How far each pixel lies from the usual ground of the whole image, in the amounts by which the image varies. */
export function oddInImage(bands: Float32Array[], mask: Uint8Array): Float32Array {
  const { mean, whiten } = measureSpread(bands, mask);
  const out = new Float32Array(mask.length).fill(NaN);
  const d = bands.length;
  const v = new Float64Array(d);
  for (let i = 0; i < out.length; i++) {
    if (!mask[i]) continue;
    for (let b = 0; b < d; b++) v[b] = bands[b][i] - mean[b];
    let sum = 0;
    for (const w of whiten) {
      let y = 0;
      for (let b = 0; b < d; b++) y += w[b] * v[b];
      sum += y * y;
    }
    out[i] = Math.sqrt(sum);
  }
  return out;
}

/** How a place differs from the ring around it in one band. "steps" counts in the amounts by which the ring varies. */
export interface Beside {
  inside: number;
  around: number;
  steps: number;
}

export function besideRing(band: Float32Array, blocked: (i: number) => boolean, width: number, height: number, at: { col: number; row: number }, size: number, ring: number): Beside | null {
  const { inner, outer } = ringAround(size, ring);
  const far = (outer - 1) / 2;
  const own = { n: 0, sum: 0 };
  const rest = { n: 0, sum: 0, squares: 0 };
  for (let row = Math.max(0, at.row - far); row <= Math.min(height - 1, at.row + far); row++) {
    for (let col = Math.max(0, at.col - far); col <= Math.min(width - 1, at.col + far); col++) {
      const i = row * width + col;
      const v = band[i];
      if (v !== v || blocked(i)) continue;
      const off = 2 * Math.max(Math.abs(col - at.col), Math.abs(row - at.row)) + 1;
      if (off <= size) {
        own.n++;
        own.sum += v;
      } else if (off > inner) {
        rest.n++;
        rest.sum += v;
        rest.squares += v * v;
      }
    }
  }
  if (!own.n || rest.n < 2) return null;
  const inside = own.sum / own.n;
  const around = rest.sum / rest.n;
  return { inside, around, steps: (inside - around) / Math.sqrt(Math.max(1e-12, rest.squares / rest.n - around * around)) };
}

/** A band and how far a place lies above or below its surroundings in it, in the amounts by which those vary. */
export interface Offset {
  label: string;
  steps: number;
}

/** Fewer steps than this are common in any ring. */
const CLEAR = 1.5;

/** What makes a place differ from its surroundings, in a few words. */
export function sayOffset(list: Offset[], optical: boolean): string {
  const clear = list.filter((b) => Math.abs(b.steps) >= CLEAR).sort((a, b) => Math.abs(b.steps) - Math.abs(a.steps));
  if (!clear.length) return 'an odd mix of bands, none of them odd by itself';
  const up = clear.filter((b) => b.steps > 0);
  const down = clear.filter((b) => b.steps < 0);
  const [more, less] = optical ? ['brighter', 'darker'] : ['higher', 'lower'];
  if (list.length > 2 && (up.length === list.length || down.length === list.length)) return `${up.length ? more : less} in every band`;
  const word = ({ label }: Offset): string => (/^[A-Z]{2}/.test(label) ? label : label.toLowerCase());
  const some = (from: Offset[]): string => from.slice(0, 2).map(word).join(' and ');
  if (up.length && down.length) return `${more} in ${word(up[0])}, ${less} in ${word(down[0])}`;
  return `${up.length ? more : less} in ${some(clear)}`;
}
