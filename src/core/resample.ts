import { sayPixel } from './describe';
import { pixelSizeM } from './geo';
import type { Reading } from './papers';
import type { Grid, Scene } from './types';

/** Changing the pixel size of an image: the methods, and the arithmetic behind them. Checked against GDAL, which QGIS uses. */

export type ResampleId = 'nearest' | 'bilinear' | 'cubic' | 'spline' | 'lanczos' | 'average' | 'median' | 'majority' | 'minimum' | 'maximum';

export interface ResampleMethod {
  id: ResampleId;
  name: string;
  /** The name that other programs use, where it differs. */
  technical: string;
  /** 'copy' takes one pixel, 'blend' weighs those around the middle, and 'sum' looks at all the ground under the new pixel. */
  family: 'copy' | 'blend' | 'sum';
  /** What it does. */
  what: string;
  /** What it is good for, in a few words. */
  use: string;
  /** What to look out for. */
  mind: string;
  papers: Reading[];
}

const GDAL: Reading = { id: 'gdal', on: 'the same methods in the library behind QGIS' };

export const RESAMPLE_METHODS: ResampleMethod[] = [
  {
    id: 'nearest', name: 'Nearest neighbour', technical: 'near', family: 'copy',
    what: 'Copies the value of the one pixel that lies under the middle of each new pixel. Nothing is mixed, so every value is one that was really measured.',
    use: 'Class maps, and keeping measured values.',
    mind: 'Edges turn jagged and can shift by up to half a pixel. With larger pixels, most of the old ones are simply left out.',
    papers: [{ id: 'parker', on: 'how it compares with smoother methods' }, { id: 'bian', on: 'what gets lost with larger pixels' }, GDAL],
  },
  {
    id: 'bilinear', name: 'Bilinear', technical: 'linear in both directions', family: 'blend',
    what: 'Blends the four pixels around the middle of each new pixel. The closer one lies, the more it counts.',
    use: 'Smaller pixels, a good first choice for images and heights.',
    mind: 'Softens edges and small bright or dark spots a little.',
    papers: [{ id: 'parker', on: 'how much it smooths' }, { id: 'dikshit', on: 'its effect on land cover maps' }, GDAL],
  },
  {
    id: 'cubic', name: 'Cubic', technical: 'cubic convolution', family: 'blend',
    what: 'Blends the sixteen pixels around the middle of each new pixel. Those a step further out count slightly against it, which keeps edges crisp.',
    use: 'Smaller pixels with sharper edges, for looking at.',
    mind: 'Beside a sharp edge, values can go a little beyond any that were measured.',
    papers: [{ id: 'keys', on: 'the method itself' }, { id: 'dikshit', on: 'its effect on land cover maps' }, GDAL],
  },
  {
    id: 'spline', name: 'Cubic B-spline', technical: 'cubic spline', family: 'blend',
    what: 'Blends the same sixteen pixels as Cubic, but all of them count in favour, so the picture comes out very smooth.',
    use: 'Calming noise, and heights without steps.',
    mind: 'It blurs, even where the pixel size hardly changes. Small features can fade.',
    papers: [{ id: 'hou', on: 'the method itself' }, { id: 'parker', on: 'how much it smooths' }, GDAL],
  },
  {
    id: 'lanczos', name: 'Lanczos', technical: 'windowed sinc', family: 'blend',
    what: 'Blends the thirty-six pixels around the middle of each new pixel with weights that swing between plus and minus. It keeps the most fine detail.',
    use: 'The sharpest picture, at any pixel size.',
    mind: 'Faint ripples can appear along strong edges. They can be mistaken for banks or ditches.',
    papers: [{ id: 'duchon', on: 'the method itself, and its ripples' }, GDAL],
  },
  {
    id: 'average', name: 'Average', technical: 'mean, weighted by area', family: 'sum',
    what: 'Takes the mean of all the ground under each new pixel. A pixel that lies only partly under it counts for that part.',
    use: 'Larger pixels, a good first choice for matching a coarser satellite.',
    mind: 'Anything much smaller than a new pixel melts into its surroundings.',
    papers: [{ id: 'bian', on: 'why it is the most predictable choice' }, GDAL],
  },
  {
    id: 'median', name: 'Median', technical: 'middle value', family: 'sum',
    what: 'Sorts all the values under each new pixel and takes the middle one.',
    use: 'Larger pixels when a few odd ones, such as glints, should not count.',
    mind: 'A feature that fills less than half of a new pixel vanishes.',
    papers: [{ id: 'bian', on: 'how it compares with the average' }, GDAL],
  },
  {
    id: 'majority', name: 'Majority', technical: 'mode', family: 'sum',
    what: 'Takes the value that covers the most ground under each new pixel.',
    use: 'Class maps, such as land cover from another program.',
    mind: 'Only for maps with a few fixed values. In an image hardly any two pixels are equal, so its choice there means little. Rare classes disappear.',
    papers: [{ id: 'gann', on: 'what happens to rare classes' }, GDAL],
  },
  {
    id: 'minimum', name: 'Minimum', technical: 'lowest value', family: 'sum',
    what: 'Takes the lowest value that each new pixel touches.',
    use: 'Keeping small dark things, such as pools and shadows.',
    mind: 'Makes the whole picture darker, so do not compare its values with another image.',
    papers: [GDAL],
  },
  {
    id: 'maximum', name: 'Maximum', technical: 'highest value', family: 'sum',
    what: 'Takes the highest value that each new pixel touches.',
    use: 'Keeping small bright things, such as walls and roofs.',
    mind: 'Makes the whole picture brighter, so do not compare its values with another image.',
    papers: [GDAL],
  },
];

export const resampleMethod = (id: ResampleId): ResampleMethod => RESAMPLE_METHODS.find((m) => m.id === id)!;

/** What specialists reach for first: the mean of what lies under larger pixels, and a light blend for smaller ones. */
export const usualMethod = (ratio: number): ResampleId => (ratio > 1 ? 'average' : 'bilinear');

/** Metres on the ground in one unit of the map, along each axis. */
function metresPerUnit(g: Grid): { x: number; y: number } {
  const size = pixelSizeM(g);
  // A map projection stretches the ground by a fraction of a percent. A pixel size is given in the metres or feet of the map itself.
  const plain = (v: number): number => [1, 0.3048].find((u) => Math.abs(v / u - 1) < 0.012) ?? v;
  return { x: plain(size.x / g.resX), y: plain(size.y / g.resY) };
}

/** The pixel size as other programs give it, in metres. Square pixels have the same on both sides. */
export function mapPixel(g: Grid): { x: number; y: number } {
  const unit = metresPerUnit(g);
  return { x: g.resX * unit.x, y: g.resY * unit.y };
}

/** Whether two pixel sizes are the same, but for rounding. */
export const sameSize = (a: number, b: number): boolean => Math.abs(a / b - 1) < 0.005;

/** The same ground with square pixels of another size. The top left corner stays where it is. */
export function gridOfSize(g: Grid, metres: number): Grid {
  const unit = metresPerUnit(g);
  return withPixels(g, metres / unit.x, metres / unit.y);
}

/** The source's own pixels, or so many of them to a side, for a grid that was opened with larger ones. */
export const ownGrid = (g: Grid, step = 1): Grid => withPixels(g, (g.resX * step) / (g.step ?? 1), (g.resY * step) / (g.step ?? 1), step);

function withPixels({ step: _, ...g }: Grid, resX: number, resY: number, step?: number): Grid {
  const count = (size: number): number => Math.max(1, Math.round(size - 1e-6));
  return { ...g, resX, resY, width: count((g.width * g.resX) / resX), height: count((g.height * g.resY) / resY), ...(step && step > 1 ? { step } : {}) };
}

/** "10 m to 20 m, Average", or nothing for an image with the pixels it was opened with. */
export function sayResampled({ grid, resampled }: Pick<Scene, 'grid' | 'resampled'>): string {
  return resampled ? `${sayPixel(mapPixel(resampled.from).x)} to ${sayPixel(mapPixel(grid).x)}, ${resampleMethod(resampled.method).name}` : '';
}

/** Along one side of the grid: which old pixels each new one uses, and how much each of them counts. */
export interface Line {
  /** First old pixel for each new one. */
  first: Int32Array;
  /** Where the weights of each new pixel begin, with one more entry for the end of the last. */
  at: Int32Array;
  weight: Float64Array;
  /** The old pixel under the middle. */
  middle: Int32Array;
}

/** Height of each curve at a distance from the middle, in pixels, and how far it reaches. */
const CURVES: Partial<Record<ResampleId, { reach: number; of: (d: number) => number }>> = {
  bilinear: { reach: 1, of: (d) => Math.max(0, 1 - d) },
  cubic: { reach: 2, of: (d) => (d <= 1 ? (1.5 * d - 2.5) * d * d + 1 : d < 2 ? ((-0.5 * d + 2.5) * d - 4) * d + 2 : 0) },
  spline: { reach: 2, of: (d) => (d <= 1 ? (3 * d * d * d - 6 * d * d + 4) / 6 : d < 2 ? (2 - d) ** 3 / 6 : 0) },
  lanczos: { reach: 3, of: (d) => (d === 0 ? 1 : d < 3 ? (3 * Math.sin(Math.PI * d) * Math.sin((Math.PI * d) / 3)) / (Math.PI * d) ** 2 : 0) },
};

/** offset is where the new grid begins, in old pixels, and ratio is how many old pixels fit across a new one. */
export function lineUp(method: ResampleId, count: number, old: number, offset: number, ratio: number): Line {
  const first = new Int32Array(count);
  const at = new Int32Array(count + 1);
  const middle = new Int32Array(count);
  const weights: number[] = [];
  const curve = CURVES[method];
  // Over larger pixels the curve is widened, so that no old pixel is skipped.
  const wide = Math.max(1, ratio);
  for (let k = 0; k < count; k++) {
    const mid = offset + (k + 0.5) * ratio;
    middle[k] = Math.min(old - 1, Math.max(0, Math.floor(mid + 1e-6)));
    let from = middle[k];
    let list = [1];
    if (method !== 'nearest') {
      const reach = curve ? curve.reach * wide : ratio / 2;
      from = Math.max(0, Math.floor(mid - reach + 1e-6));
      const to = Math.min(old, Math.ceil(mid + reach - 1e-6));
      list = [];
      for (let i = from; i < to; i++) list.push(curve ? curve.of(Math.abs(i + 0.5 - mid) / wide) : Math.min(i + 1, mid + reach) - Math.max(i, mid - reach));
      // A pixel that counts for nothing must not make a gap where it has no data.
      const tiny = 1e-9 * wide;
      while (list.length && Math.abs(list[0]) < tiny) (list.shift(), from++);
      while (list.length && Math.abs(list.at(-1)!) < tiny) list.pop();
      const sum = list.reduce((a, b) => a + b, 0);
      list = list.length ? list.map((w) => w / sum) : [1];
      if (from >= old || !(sum > 0)) (from = middle[k]), (list = [1]);
    }
    first[k] = from;
    for (const w of list) weights.push(w);
    at[k + 1] = weights.length;
  }
  return { first, at, weight: Float64Array.from(weights), middle };
}

/** Rows or columns of the new grid from a to b need the old ones from the first to just before the last. */
export function reachOf(line: Line, a: number, b: number): [number, number] {
  let lo = Infinity;
  let hi = 0;
  for (let k = a; k < b; k++) {
    lo = Math.min(lo, line.first[k], line.middle[k]);
    hi = Math.max(hi, line.first[k] + line.at[k + 1] - line.at[k], line.middle[k] + 1);
  }
  return [lo, hi];
}

export interface Lines {
  across: Line;
  down: Line;
}

export function linesFor(method: ResampleId, from: Grid, to: Grid): Lines {
  return {
    across: lineUp(method, to.width, from.width, (to.left - from.left) / from.resX, to.resX / from.resX),
    down: lineUp(method, to.height, from.height, (from.top - to.top) / from.resY, to.resY / from.resY),
  };
}

/** Rows of an image, from row "top" on. */
export interface OldRows {
  bands: Float32Array[];
  /** 1 where the archive reports cloud. */
  cloud: Uint8Array | null;
  /** How many clear dates stand behind each pixel of a mosaic. */
  looks: Uint8Array | null;
  width: number;
  top: number;
}

export interface NewRows {
  bands: Float32Array[];
  cloud: Uint8Array | null;
  looks: Uint8Array | null;
}

/**
 * Works out rows a to b of the new grid. Pixels without data never count. Neither does cloud: a new pixel is cloudy
 * when at least half of the ground under it is, and any other is made from its clear part alone.
 */
export function resampleRows(old: OldRows, from: Grid, to: Grid, method: ResampleId, [a, b]: [number, number], options: { decibels?: boolean; onProgress?: (p: number) => void } = {}): NewRows {
  const lines = linesFor(method, from, to);
  // How much ground of each old pixel lies under a new one. This decides about cloud, whatever the method.
  const ground = method === 'nearest' ? lines : linesFor('average', from, to);
  const job: Job = { width: old.width, top: old.top, columns: to.width, a, b };
  const [seen] = old.bands;
  let cloud: Uint8Array | null = null;
  if (old.cloud) {
    const covered = Float32Array.from(old.cloud, (c, i) => (seen[i] === seen[i] ? c : NaN));
    cloud = Uint8Array.from(weigh(covered, covered, null, job, ground, false), (share) => (share >= 0.499999 ? 1 : 0));
  }
  const looks = old.looks && Uint8Array.from(choose(Float32Array.from(old.looks), null, null, job, ground, 'minimum'));
  const blends = CURVES[method] !== undefined;
  const bands = old.bands.map((band, k) => {
    let out: Float32Array;
    if (blends || method === 'average') {
      // Decibels are a logarithm. Only the strength of the echo itself can be averaged.
      const all = options.decibels ? band.map((v) => 10 ** (v / 10)) : band;
      const clear = cloud ? all.map((v, i) => (old.cloud![i] ? NaN : v)) : all;
      out = weigh(clear, all, cloud, job, lines, blends);
      if (options.decibels) {
        for (let o = 0; o < out.length; o++) {
          if (out[o] <= 0) out[o] = all[middleOf(job, lines, o)];
          out[o] = 10 * Math.log10(out[o]);
        }
      }
    } else if (method === 'nearest') {
      out = new Float32Array(job.columns * (b - a));
      for (let o = 0; o < out.length; o++) out[o] = band[middleOf(job, lines, o)];
    } else out = choose(band, old.cloud, cloud, job, lines, method);
    options.onProgress?.((k + 1) / old.bands.length);
    return out;
  });
  return { bands, cloud, looks };
}

interface Job {
  /** Columns of the old grid. */
  width: number;
  /** First old row at hand. */
  top: number;
  /** Columns of the new grid. */
  columns: number;
  a: number;
  b: number;
}

/** Where the old pixel under the middle of a new one is kept. */
const middleOf = ({ width, top, columns, a }: Job, { across, down }: Lines, o: number): number => (down.middle[a + Math.floor(o / columns)] - top) * width + across.middle[o % columns];

/**
 * Adds up old pixels by their weights, first along the rows and then down the columns, which gives the same as all
 * at once and takes far fewer steps. A gap anywhere under a new pixel comes out as a gap, and those are then worked
 * out one by one from what is there: from "clear" where the new pixel is clear, and from "all" where it is cloudy.
 */
function weigh(clear: Float32Array, all: Float32Array, cloud: Uint8Array | null, job: Job, lines: Lines, needsMiddle: boolean): Float32Array {
  const { width, top, columns, a, b } = job;
  const { across, down } = lines;
  const [r0, r1] = reachOf(down, a, b);
  const half = new Float32Array(columns * (r1 - r0));
  for (let row = r0, o = 0; row < r1; row++) {
    const start = (row - top) * width;
    for (let c = 0; c < columns; c++, o++) {
      let i = start + across.first[c];
      let sum = 0;
      for (let j = across.at[c]; j < across.at[c + 1]; j++, i++) sum += across.weight[j] * clear[i];
      half[o] = sum;
    }
  }
  const out = new Float32Array(columns * (b - a));
  const line = new Float64Array(columns);
  for (let r = a; r < b; r++) {
    line.fill(0);
    let o = (down.first[r] - r0) * columns;
    for (let j = down.at[r]; j < down.at[r + 1]; j++) {
      const w = down.weight[j];
      for (let c = 0; c < columns; c++, o++) line[c] += w * half[o];
    }
    out.set(line, (r - a) * columns);
  }
  for (let o = 0; o < out.length; o++) {
    if (out[o] === out[o]) continue;
    const middle = all[middleOf(job, lines, o)];
    // Otherwise the edge of the image would creep outwards.
    if (needsMiddle && middle !== middle) continue;
    const r = a + Math.floor(o / columns);
    const c = o % columns;
    out[o] = cloud?.[o] ? patch(all, job, lines, c, r) : patch(clear, job, lines, c, r);
    if (out[o] !== out[o]) out[o] = patch(all, job, lines, c, r);
  }
  return out;
}

/** One new pixel from the old ones that have data. It stays between the lowest and the highest of them, because the weights no longer balance. */
function patch(values: Float32Array, { width, top }: Job, { across, down }: Lines, c: number, r: number): number {
  let sum = 0;
  let weight = 0;
  let lowest = Infinity;
  let highest = -Infinity;
  for (let j = down.at[r], row = down.first[r] - top; j < down.at[r + 1]; j++, row++) {
    for (let k = across.at[c], i = row * width + across.first[c]; k < across.at[c + 1]; k++, i++) {
      const v = values[i];
      if (v !== v) continue;
      const w = down.weight[j] * across.weight[k];
      sum += v * w;
      weight += w;
      if (v < lowest) lowest = v;
      if (v > highest) highest = v;
    }
  }
  if (lowest > highest) return NaN;
  return weight > 0.01 ? Math.min(highest, Math.max(lowest, sum / weight)) : (lowest + highest) / 2;
}

/** One value out of all those under each new pixel. */
function choose(values: Float32Array, oldCloud: Uint8Array | null, cloud: Uint8Array | null, job: Job, { across, down }: Lines, method: ResampleId): Float32Array {
  const { width, top, columns, a, b } = job;
  const out = new Float32Array(columns * (b - a)).fill(NaN);
  const widest = (l: Line): number => l.first.reduce((most, _, k) => Math.max(most, l.at[k + 1] - l.at[k]), 1);
  const held = new Float32Array(widest(across) * widest(down));
  const weights = new Float32Array(held.length);
  for (let r = a, o = 0; r < b; r++) {
    for (let c = 0; c < columns; c++, o++) {
      const gather = (withCloud: boolean): number => {
        let n = 0;
        for (let j = down.at[r], row = down.first[r] - top; j < down.at[r + 1]; j++, row++) {
          for (let k = across.at[c], i = row * width + across.first[c]; k < across.at[c + 1]; k++, i++) {
            const v = values[i];
            if (v !== v || (!withCloud && oldCloud?.[i])) continue;
            held[n] = v;
            weights[n++] = down.weight[j] * across.weight[k];
          }
        }
        return n;
      };
      const n = gather(Boolean(cloud?.[o])) || gather(true);
      if (n) out[o] = PICK[method]!(held, weights, n);
    }
  }
  return out;
}

const PICK: Partial<Record<ResampleId, (v: Float32Array, w: Float32Array, n: number) => number>> = {
  minimum(v, _, n) {
    let best = v[0];
    for (let i = 1; i < n; i++) if (v[i] < best) best = v[i];
    return best;
  },
  maximum(v, _, n) {
    let best = v[0];
    for (let i = 1; i < n; i++) if (v[i] > best) best = v[i];
    return best;
  },
  /** The value with half of the ground at or below it. Between two, the lower one, so that it is always one that was measured. */
  median(v, w, n) {
    sortTogether(v, w, n);
    let total = 0;
    for (let i = 0; i < n; i++) total += w[i];
    let below = 0;
    for (let i = 0; i < n; i++) {
      below += w[i];
      if (below > total * 0.499999) return v[i];
    }
    return v[n - 1];
  },
  /** Of several with the same share, the one that gets there first, from the top left on. */
  majority(v, w, n) {
    const shares = new Map<number, number>();
    let best = v[0];
    let most = 0;
    for (let i = 0; i < n; i++) {
      const share = (shares.get(v[i]) ?? 0) + w[i];
      shares.set(v[i], share);
      if (share > most * 1.000001) [best, most] = [v[i], share];
    }
    return best;
  },
};

/** Insertion sort, because a new pixel seldom covers more than a few dozen old ones. */
function sortTogether(v: Float32Array, w: Float32Array, n: number): void {
  if (n > 200) {
    const order = Array.from({ length: n }, (_, i) => i).sort((p, q) => v[p] - v[q]);
    v.set(order.map((i) => v[i]));
    w.set(order.map((i) => w[i]));
    return;
  }
  for (let i = 1; i < n; i++) {
    const a = v[i];
    const b = w[i];
    let j = i - 1;
    for (; j >= 0 && v[j] > a; j--) {
      v[j + 1] = v[j];
      w[j + 1] = w[j];
    }
    v[j + 1] = a;
    w[j + 1] = b;
  }
}
