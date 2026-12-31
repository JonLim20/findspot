import { tidyLabels } from './stats';

/** Cutting a raster of one value per pixel into ranges, and counting the patches of ground that each range makes. */

export const FEWEST_RANGES = 2;
export const MOST_RANGES = 8;

/** How the limits between the ranges are placed. */
export type Placing = 'breaks' | 'equal' | 'areas' | 'steps' | 'known' | 'hand';

/** How the values of a raster are spread. */
export interface Spread {
  /** Pixels that have a value. */
  count: number;
  least: number;
  most: number;
  /** The same without the outermost thousandth at each end, which a few odd pixels can stretch a long way. */
  low: number;
  high: number;
  mean: number;
  sd: number;
  /** An even sample of the values, the lowest first. */
  sorted: Float64Array;
}

const SAMPLE = 200_000;

export function spreadOf(values: Float32Array, hide: Uint8Array | null, sample = SAMPLE): Spread | null {
  let count = 0;
  let least = Infinity;
  let most = -Infinity;
  let sum = 0;
  let squares = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v) || hide?.[i]) continue;
    count++;
    sum += v;
    squares += v * v;
    if (v < least) least = v;
    if (v > most) most = v;
  }
  if (!count) return null;
  // Every nth pixel that has a value, and not every nth pixel, so that a small study area is still read in full.
  const every = Math.max(1, Math.ceil(count / sample));
  const sorted = new Float64Array(Math.ceil(count / every));
  for (let i = 0, n = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v) || hide?.[i]) continue;
    if (n % every === 0) sorted[n / every] = v;
    n++;
  }
  sorted.sort();
  const at = (share: number): number => sorted[Math.round(share * (sorted.length - 1))];
  const mean = sum / count;
  return { count, least, most, low: at(0.001), high: at(0.999), mean, sd: Math.sqrt(Math.max(0, squares / count - mean * mean)), sorted };
}

/** How many of the values lie in each of so many equal steps from one value to another. */
export function barsOf({ sorted }: Spread, from: number, to: number, bars: number): number[] {
  const n = new Array<number>(bars).fill(0);
  for (const v of sorted) {
    const k = Math.floor(((v - from) / (to - from)) * bars);
    if (k >= 0 && k < bars) n[k]++;
    else if (v === to) n[bars - 1]++;
  }
  return n;
}

/** The limits that a way of placing them gives for so many ranges. There are fewer when the raster has too few different values. */
export function placeLimits(x: Spread, ranges: number, by: Exclude<Placing, 'known' | 'hand'>): number[] {
  const { low, high, mean, sd, sorted } = x;
  const inner = Array.from({ length: ranges - 1 }, (_, i) => i + 1);
  const raw =
    by === 'breaks'
      ? naturalBreaks(x, ranges)
      : by === 'equal'
        ? inner.map((i) => low + ((high - low) * i) / ranges)
        : by === 'areas'
          ? inner.map((i) => sorted[Math.min(sorted.length - 1, Math.round((i / ranges) * sorted.length))])
          : // Each range is one standard deviation wide, evenly to both sides of the mean.
            inner.map((i) => mean + (i - ranges / 2) * sd);
  return tidyLimits(raw, x);
}

/** Limits as a person would write them, in order, and only those with something on either side. */
export function tidyLimits(limits: number[], x: Pick<Spread, 'least' | 'most' | 'low' | 'high'>): number[] {
  const neat = limits.map((v) => neatly(v, x));
  return [...new Set(neat)].filter((v) => v > x.least && v <= x.most).sort((a, b) => a - b);
}

/** Rounded to about a thousandth of the spread. More digits would claim more than the image can say. */
export function neatly(v: number, { low, high }: Pick<Spread, 'low' | 'high'>): number {
  const span = high - low;
  if (!(span > 0)) return v;
  return Number(v.toFixed(Math.min(12, Math.max(0, Math.ceil(-Math.log10(span / 1000))))));
}

const BINS = 1024;

/**
 * Natural breaks: the limits that leave the least scatter inside the ranges, found by trying every split of 1,024 fine
 * steps (Fisher 1958, Jenks 1967). For two ranges it is the threshold of Otsu (1979).
 */
export function naturalBreaks({ sorted, low, high }: Pick<Spread, 'sorted' | 'low' | 'high'>, ranges: number): number[] {
  // Only steps that hold something, each with its lowest and highest value.
  const bins: { n: number; sum: number; squares: number; from: number; to: number }[] = [];
  let last = -1;
  for (const v of sorted) {
    // Odd pixels count as the end of the ordinary values, or they would take a range for themselves.
    const w = Math.min(high, Math.max(low, v));
    const k = high > low ? Math.min(BINS - 1, Math.floor(((w - low) / (high - low)) * BINS)) : 0;
    if (k !== last) {
      bins.push({ n: 0, sum: 0, squares: 0, from: w, to: w });
      last = k;
    }
    const b = bins[bins.length - 1];
    b.n++;
    b.sum += w;
    b.squares += w * w;
    b.to = w;
  }
  const m = bins.length;
  const k = Math.min(ranges, m);
  if (k < 2) return [];
  const n = new Float64Array(m + 1);
  const sum = new Float64Array(m + 1);
  const squares = new Float64Array(m + 1);
  bins.forEach((b, i) => {
    n[i + 1] = n[i] + b.n;
    sum[i + 1] = sum[i] + b.sum;
    squares[i + 1] = squares[i] + b.squares;
  });
  // Scatter of steps i to j - 1 around their own mean.
  const scatter = (i: number, j: number): number => squares[j] - squares[i] - (sum[j] - sum[i]) ** 2 / (n[j] - n[i]);
  let best = Float64Array.from({ length: m + 1 }, (_, j) => (j ? scatter(0, j) : 0));
  const cuts: Int32Array[] = [];
  for (let c = 2; c <= k; c++) {
    const next = new Float64Array(m + 1).fill(Infinity);
    const cut = new Int32Array(m + 1);
    for (let j = c; j <= m; j++) {
      for (let i = c - 1; i < j; i++) {
        const t = best[i] + scatter(i, j);
        if (t < next[j]) {
          next[j] = t;
          cut[j] = i;
        }
      }
    }
    cuts.push(cut);
    best = next;
  }
  const out: number[] = [];
  for (let c = cuts.length - 1, j = m; c >= 0; c--) {
    j = cuts[c][j];
    out.unshift((bins[j - 1].to + bins[j].from) / 2);
  }
  return out;
}

/** The range of every pixel, from 1 for the lowest. A value right on a limit belongs to the range above it. 0 marks no data. */
export function intoRanges(values: Float32Array, hide: Uint8Array | null, limits: number[]): Uint8Array {
  const labels = new Uint8Array(values.length);
  const n = limits.length;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v) || hide?.[i]) continue;
    let k = 0;
    while (k < n && v >= limits[k]) k++;
    labels[i] = k + 1;
  }
  return labels;
}

/** Patches of ground: pixels of one range that touch along a side. */
export interface Patches {
  /** Number of the patch at each pixel, from 1. 0 where there is none. */
  ids: Int32Array;
  count: number;
  /** Pixels of patch n, at n, and the range it belongs to. */
  pixels: Uint32Array;
  range: Uint8Array;
}

/** Joins neighbours that share a side and a range (Rosenfeld and Pfaltz 1966). Pixels that meet only at a corner stay apart. */
export function patchesOf(labels: Uint8Array, width: number): Patches {
  const n = labels.length;
  // At first, ids holds an earlier pixel of the same patch, and in the end its number.
  const ids = new Int32Array(n);
  const root = (i: number): number => {
    while (ids[i] !== i) i = ids[i] = ids[ids[i]];
    return i;
  };
  for (let i = 0; i < n; i++) {
    const l = labels[i];
    if (!l) continue;
    const up = i >= width && labels[i - width] === l ? root(i - width) : -1;
    const left = i % width && labels[i - 1] === l ? root(i - 1) : -1;
    if (up < 0 && left < 0) ids[i] = i;
    else if (up < 0 || left < 0) ids[i] = Math.max(up, left);
    else {
      const first = Math.min(up, left);
      ids[up] = ids[left] = ids[i] = first;
    }
  }
  let count = 0;
  // An earlier pixel has its number by the time a later one asks for it. Numbers are negative meanwhile, to tell them from positions.
  for (let i = 0; i < n; i++) if (labels[i]) ids[i] = ids[i] === i ? -++count : ids[ids[i]];
  const pixels = new Uint32Array(count + 1);
  const range = new Uint8Array(count + 1);
  for (let i = 0; i < n; i++) {
    if (!labels[i]) continue;
    const id = (ids[i] = -ids[i]);
    pixels[id]++;
    range[id] = labels[i];
  }
  return { ids, count, pixels, range };
}

/** What one range holds. */
export interface RangeCount {
  /** Pixels in it. */
  pixels: number;
  /** Patches of it that become polygons, how many of them are a single pixel, and the pixels of the largest. */
  patches: number;
  single: number;
  largest: number;
  /** Patches that were too small, and the pixels they held. */
  dropped: number;
  droppedPixels: number;
}

export interface CutSettings {
  /** How many ranges there are. */
  ranges: number;
  /** Which of them become polygons, the lowest first. */
  keep: boolean[];
  /** How often single specks are smoothed away. */
  tidy: number;
  /** Patches of fewer pixels are left out. */
  smallest: number;
}

/** Smooths, leaves out what is not wanted, and counts what is left. */
export function countPatches(labels: Uint8Array, width: number, { ranges, keep, tidy, smallest }: CutSettings): { labels: Uint8Array; counts: RangeCount[] } {
  const out = tidy ? tidyLabels(labels, width, labels.length / width, tidy) : labels.slice();
  const counts = Array.from({ length: ranges }, (): RangeCount => ({ pixels: 0, patches: 0, single: 0, largest: 0, dropped: 0, droppedPixels: 0 }));
  for (let i = 0; i < out.length; i++) {
    const l = out[i];
    if (!l) continue;
    counts[l - 1].pixels++;
    if (!keep[l - 1]) out[i] = 0;
  }
  const { ids, count, pixels, range } = patchesOf(out, width);
  for (let p = 1; p <= count; p++) {
    const c = counts[range[p] - 1];
    if (pixels[p] < smallest) {
      c.dropped++;
      c.droppedPixels += pixels[p];
      continue;
    }
    c.patches++;
    if (pixels[p] === 1) c.single++;
    c.largest = Math.max(c.largest, pixels[p]);
  }
  if (smallest > 1) for (let i = 0; i < out.length; i++) if (ids[i] && pixels[ids[i]] < smallest) out[i] = 0;
  return { labels: out, counts };
}

/** How many pixels are in the patch at this one. */
export function patchAt(labels: Uint8Array, width: number, at: number): number {
  const own = labels[at];
  if (!own) return 0;
  const seen = new Uint8Array(labels.length);
  seen[at] = 1;
  const next = [at];
  let count = 0;
  while (next.length) {
    const i = next.pop()!;
    count++;
    for (const j of [i % width ? i - 1 : -1, (i + 1) % width ? i + 1 : -1, i - width, i + width]) {
      if (j < 0 || j >= labels.length || labels[j] !== own || seen[j]) continue;
      seen[j] = 1;
      next.push(j);
    }
  }
  return count;
}
