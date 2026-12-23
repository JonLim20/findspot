import type { Frame } from './outline';
import type { Grid } from './types';

/**
 * The sums around the Find alike model: how the image is divided into parts for it to read, how its answers become one
 * description for every place, and which places are described most like the examples.
 */

/** Side of the picture the model reads. It describes each square of 14 by 14 of its pixels with 384 numbers. */
export const INPUT = 448;
const SQUARE = 14;
const ACROSS_INPUT = INPUT / SQUARE;
export const DEPTH = 384;

/** Squares across one example. Three were as good as more in our tests, and more would take longer. */
const ACROSS = 3;
/** Squares at the edge of each part that are read but not used, because the model cannot see what lies beside them. */
const MARGIN = 2;
export const STEP = ACROSS_INPUT - 2 * MARGIN;
/**
 * Side of the square of squares that describes a place. One less than the example, because boxes are drawn too large
 * more often than too small: in our tests this cost nothing with a close box and found a third more with a loose one.
 */
const INNER = 2;
/** Side of the surroundings a place is compared with, in squares, and how much of them is taken off its description. */
const AROUND = 6;
const AROUND_WEIGHT = 0.7;
/** How strongly a find the user called wrong pushes away others like it. */
const WRONG_WEIGHT = 0.5;

/** How the search area is cut up. */
export interface Plan {
  area: Frame;
  /** Longer than wide or not, an example counts as a square with this side, in pixels of the image. */
  size: number;
  /** Side of a square in pixels of the image. */
  square: number;
  cols: number;
  rows: number;
  /** First square of each part, not counting the margin. */
  parts: { col: number; row: number }[];
}

export function planSearch(area: Frame, size: number): Plan {
  const square = size / ACROSS;
  const cols = Math.max(1, Math.ceil(area.width / square));
  const rows = Math.max(1, Math.ceil(area.height / square));
  const parts = [];
  for (let row = 0; row < rows; row += STEP) for (let col = 0; col < cols; col += STEP) parts.push({ col, row });
  return { area, size, square, cols, rows, parts };
}

/** The usual size of the examples, as the side of a square. */
export function usualSize(boxes: { width: number; height: number }[]): number {
  return Math.exp(boxes.reduce((sum, b) => sum + Math.log(Math.sqrt(b.width * b.height)), 0) / boxes.length);
}

/** A picture for the model to read. Hidden places are filled with its average colour, so that they draw no attention. */
export interface Plate {
  /** Red, green and blue for each pixel. */
  rgb: Uint8ClampedArray;
  width: number;
  height: number;
  /** Pixels of the image across one pixel here. */
  by: number;
}

/** Makes the plate, smaller by a whole number where the model would need only a fraction of the pixels. */
export function makePlate(rgba: Uint8ClampedArray, width: number, height: number, square: number): Plate {
  const by = Math.max(1, Math.floor(square / SQUARE));
  const w = Math.ceil(width / by);
  const h = Math.ceil(height / by);
  const rgb = new Uint8ClampedArray(w * h * 3);
  const empty: number[] = [];
  const total = [0, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let yy = y * by; yy < Math.min(height, (y + 1) * by); yy++) {
        for (let xx = x * by; xx < Math.min(width, (x + 1) * by); xx++) {
          const i = (yy * width + xx) * 4;
          if (!rgba[i + 3]) continue;
          r += rgba[i];
          g += rgba[i + 1];
          b += rgba[i + 2];
          n++;
        }
      }
      const o = (y * w + x) * 3;
      if (!n) {
        empty.push(o);
        continue;
      }
      total[0] += rgb[o] = r / n;
      total[1] += rgb[o + 1] = g / n;
      total[2] += rgb[o + 2] = b / n;
    }
  }
  const filled = w * h - empty.length;
  if (filled) for (const o of empty) for (let c = 0; c < 3; c++) rgb[o + c] = total[c] / filled;
  return { rgb, width: w, height: h, by };
}

/** Keys' cubic curve, the usual one for enlarging photos. */
function cubic(x: number): number {
  const a = Math.abs(x);
  if (a < 1) return 1.5 * a ** 3 - 2.5 * a ** 2 + 1;
  return a < 2 ? -0.5 * a ** 3 + 2.5 * a ** 2 - 4 * a + 2 : 0;
}

/** For each pixel the model reads along one side: which pixels of the plate it draws on, and how much of each. Beyond the edge the picture is mirrored. */
function taps(from: number, length: number, size: number): { at: Int32Array; share: Float32Array; each: number } {
  const step = length / INPUT;
  const wide = Math.max(1, step);
  const each = Math.ceil(4 * wide) + 1;
  const at = new Int32Array(INPUT * each);
  const share = new Float32Array(INPUT * each);
  for (let i = 0; i < INPUT; i++) {
    const middle = from + (i + 0.5) * step - 0.5;
    const first = Math.ceil(middle - 2 * wide);
    let sum = 0;
    for (let k = 0; k < each; k++) {
      const v = cubic((first + k - middle) / wide);
      const m = (((first + k) % (2 * size)) + 2 * size) % (2 * size);
      at[i * each + k] = m < size ? m : 2 * size - 1 - m;
      share[i * each + k] = v;
      sum += v;
    }
    for (let k = 0; k < each; k++) share[i * each + k] /= sum;
  }
  return { at, share, each };
}

/** The picture of one part as the model wants it: all red, then all green, then all blue, from 0 to 1. */
export function cutPart(plate: Plate, plan: Plan, part: Plan['parts'][number]): Float32Array<ArrayBuffer> {
  const { rgb, width, height, by } = plate;
  const length = (ACROSS_INPUT * plan.square) / by;
  const across = taps((plan.area.left + (part.col - MARGIN) * plan.square) / by, length, width);
  const down = taps((plan.area.top + (part.row - MARGIN) * plan.square) / by, length, height);
  const out = new Float32Array(3 * INPUT * INPUT);
  // Many rows of the answer draw on the same rows of the plate, so each of those is worked out once.
  const known = new Map<number, Float32Array>();
  const row = (y: number): Float32Array => {
    let r = known.get(y);
    if (r) return r;
    r = new Float32Array(3 * INPUT);
    for (let x = 0; x < INPUT; x++) {
      for (let k = x * across.each; k < (x + 1) * across.each; k++) {
        const share = across.share[k] / 255;
        if (!share) continue;
        const i = (y * width + across.at[k]) * 3;
        r[x] += share * rgb[i];
        r[INPUT + x] += share * rgb[i + 1];
        r[2 * INPUT + x] += share * rgb[i + 2];
      }
    }
    known.set(y, r);
    return r;
  };
  for (let y = 0; y < INPUT; y++) {
    for (let k = y * down.each; k < (y + 1) * down.each; k++) {
      const share = down.share[k];
      if (!share) continue;
      const r = row(down.at[k]);
      for (let c = 0; c < 3; c++) {
        const o = (c * INPUT + y) * INPUT;
        for (let x = 0; x < INPUT; x++) out[o + x] += share * r[c * INPUT + x];
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.min(1, Math.max(0, out[i]));
  return out;
}

/** Takes the squares that count out of the model's answer, which starts with two that stand for the whole picture. */
export function innerSquares(tokens: Float32Array): Float32Array<ArrayBuffer> {
  const out = new Float32Array(STEP * STEP * DEPTH);
  for (let y = 0; y < STEP; y++) {
    const from = (2 + (y + MARGIN) * ACROSS_INPUT + MARGIN) * DEPTH;
    out.set(tokens.subarray(from, from + STEP * DEPTH), y * STEP * DEPTH);
  }
  return out;
}

/** Puts the squares of one part in their place among all of them. */
export function place(all: Float32Array, plan: Plan, part: Plan['parts'][number], squares: Float32Array): void {
  const wide = Math.min(STEP, plan.cols - part.col);
  for (let y = 0; y < Math.min(STEP, plan.rows - part.row); y++) {
    all.set(squares.subarray(y * STEP * DEPTH, (y * STEP + wide) * DEPTH), ((part.row + y) * plan.cols + part.col) * DEPTH);
  }
}

/** 1 for each square of which at least half can be seen. */
export function seenSquares(plan: Plan, rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const { cols, rows, square, area } = plan;
  const out = new Uint8Array(cols * rows);
  // A few points in each square are enough to tell.
  const points = Math.min(6, Math.max(1, Math.floor(square)));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let seen = 0;
      for (let a = 0; a < points; a++) {
        for (let b = 0; b < points; b++) {
          const x = Math.floor(area.left + (c + (a + 0.5) / points) * square);
          const y = Math.floor(area.top + (r + (b + 0.5) / points) * square);
          if (x < width && y < height && rgba[(y * width + x) * 4 + 3]) seen++;
        }
      }
      if (seen * 2 >= points * points) out[r * cols + c] = 1;
    }
  }
  return out;
}

/** Average over a square window around each place. At the edges the last row or column is repeated. */
function windowMean(v: Float32Array, cols: number, rows: number, side: number): Float32Array {
  // A window with an even side cannot sit in the middle, so it reaches one further right and down.
  const back = (side - 1) >> 1;
  const on = side - 1 - back;
  const pass = (from: Float32Array, n: number, lines: number, step: number, next: number): Float32Array => {
    const to = new Float32Array(from.length);
    for (let l = 0; l < lines; l++) {
      const get = (i: number): number => from[l * next + Math.min(n - 1, Math.max(0, i)) * step];
      let sum = 0;
      for (let i = -back; i <= on; i++) sum += get(i);
      for (let i = 0; i < n; i++) {
        to[l * next + i * step] = sum / side;
        sum += get(i + on + 1) - get(i - back);
      }
    }
    return to;
  };
  return pass(pass(v, cols, rows, 1, cols), rows, cols, cols, 1);
}

/**
 * Turns the model's numbers into one description for every place: the average over the size of an example, less most of
 * what surrounds it, less what the whole area has in common. All have length 1, so that two can be compared by
 * multiplying them. Works on "all" itself, since it may take up hundreds of megabytes.
 */
export function describePlaces(all: Float32Array, seen: Uint8Array, cols: number, rows: number, report: (share: number) => void = () => {}): void {
  const n = cols * rows;
  const count = seen.reduce((a, b) => a + b, 0) || 1;
  const one = new Float32Array(n);
  const length = new Float32Array(n);
  for (let d = 0; d < DEPTH; d++) {
    let sum = 0;
    for (let i = 0; i < n; i++) if (seen[i]) sum += one[i] = all[i * DEPTH + d];
    for (let i = 0; i < n; i++) if (!seen[i]) one[i] = sum / count;
    const near = windowMean(one, cols, rows, INNER);
    const around = windowMean(one, cols, rows, AROUND);
    let common = 0;
    for (let i = 0; i < n; i++) {
      near[i] -= AROUND_WEIGHT * around[i];
      if (seen[i]) common += near[i];
    }
    common /= count;
    for (let i = 0; i < n; i++) {
      const v = near[i] - common;
      all[i * DEPTH + d] = v;
      length[i] += v * v;
    }
    if (d % 32 === 31) report((d + 1) / DEPTH);
  }
  for (let i = 0; i < n; i++) {
    const k = 1 / (Math.sqrt(length[i]) || 1);
    for (let d = i * DEPTH; d < (i + 1) * DEPTH; d++) all[d] *= k;
  }
}

/** The place whose middle is nearest to a point of the image. A place covers its own square and the next ones right and below, so its middle is the corner where they meet. */
export function squareAt(plan: Plan, x: number, y: number): number {
  const c = Math.min(plan.cols - 1, Math.max(0, Math.round((x - plan.area.left) / plan.square) - 1));
  const r = Math.min(plan.rows - 1, Math.max(0, Math.round((y - plan.area.top) / plan.square) - 1));
  return r * plan.cols + c;
}

/** How alike each place is to the right ones and unlike the wrong ones, from -1 to 1. Hidden places are not a number. */
export function likeness(all: Float32Array, seen: Uint8Array, right: number[], wrong: number[]): Float32Array {
  const want = new Float32Array(DEPTH);
  const add = (squares: number[], weight: number): void => {
    for (const i of squares) for (let d = 0; d < DEPTH; d++) want[d] += (weight * all[i * DEPTH + d]) / squares.length;
  };
  add(right, 1);
  add(wrong, -WRONG_WEIGHT);
  const k = 1 / (Math.hypot(...want) || 1);
  const out = new Float32Array(seen.length).fill(NaN);
  for (let i = 0; i < out.length; i++) {
    if (!seen[i]) continue;
    let sum = 0;
    for (let d = 0, o = i * DEPTH; d < DEPTH; d++) sum += want[d] * all[o + d];
    out[i] = sum * k;
  }
  return out;
}

/** Where a curve through three scores is highest, from half a step before the middle one to half a step after it. */
function between(before: number, middle: number, after: number, inside: boolean): number {
  const bend = before - 2 * middle + after;
  return inside && bend < 0 ? Math.min(0.5, Math.max(-0.5, (before - after) / (2 * bend))) : 0;
}

/** Best places first, in pixels of the image, each at least most of an example's size away from the others and from those known already. */
export function bestPlaces(scores: Float32Array, plan: Plan, known: { x: number; y: number }[], most: number): { x: number; y: number; score: number }[] {
  const { cols, rows, square, size, area } = plan;
  const reach = Math.max(1, Math.round(0.6 * ACROSS));
  const peaks: { x: number; y: number; score: number }[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const score = scores[r * cols + c];
      if (score !== score) continue;
      let top = true;
      for (let y = Math.max(0, r - reach); top && y <= Math.min(rows - 1, r + reach); y++) {
        for (let x = Math.max(0, c - reach); x <= Math.min(cols - 1, c + reach); x++) if (scores[y * cols + x] > score) top = false;
      }
      if (!top) continue;
      // The best spot lies somewhere between the squares, and the scores on either side say where.
      const x = c + 1 + between(scores[r * cols + c - 1], score, scores[r * cols + c + 1], c > 0 && c < cols - 1);
      const y = r + 1 + between(scores[(r - 1) * cols + c], score, scores[(r + 1) * cols + c], r > 0 && r < rows - 1);
      // It stays on the last pixel at the edge, because beyond it there is no picture to show.
      peaks.push({ x: Math.min(area.left + area.width - 0.5, area.left + x * square), y: Math.min(area.top + area.height - 0.5, area.top + y * square), score });
    }
  }
  const taken = [...known];
  const out: typeof peaks = [];
  for (const p of peaks.sort((a, b) => b.score - a.score)) {
    if (out.length >= most) break;
    if (taken.some((t) => Math.hypot(t.x - p.x, t.y - p.y) < 0.8 * size)) continue;
    taken.push(p);
    out.push(p);
  }
  return out;
}

/** The likeness on the image's own pixels, blended between the middles of the places. */
export function spread(scores: Float32Array, plan: Plan, grid: Pick<Grid, 'width' | 'height'>, seen: (i: number) => boolean): Float32Array {
  const { cols, rows, square, area } = plan;
  const out = new Float32Array(grid.width * grid.height).fill(NaN);
  for (let y = area.top; y < area.top + area.height; y++) {
    const v = Math.min(rows - 1, Math.max(0, (y + 0.5 - area.top) / square - 1));
    const r = Math.min(Math.max(0, rows - 2), Math.floor(v));
    const below = rows > 1 ? cols : 0;
    for (let x = area.left; x < area.left + area.width; x++) {
      const i = y * grid.width + x;
      if (!seen(i)) continue;
      const u = Math.min(cols - 1, Math.max(0, (x + 0.5 - area.left) / square - 1));
      const c = Math.min(Math.max(0, cols - 2), Math.floor(u));
      const beside = cols > 1 ? 1 : 0;
      const at = r * cols + c;
      let sum = 0;
      let share = 0;
      // Squares that are hidden have no score, so the others stand in for them.
      for (let k = 0; k < 4; k++) {
        const s = scores[at + (k & 1 ? beside : 0) + (k & 2 ? below : 0)];
        if (s !== s) continue;
        const w = (k & 1 ? u - c : 1 - u + c) * (k & 2 ? v - r : 1 - v + r);
        sum += w * s;
        share += w;
      }
      if (share > 0) out[i] = sum / share;
    }
  }
  return out;
}

/** "about 40 seconds", in steps that suit a guess. */
export function sayAbout(seconds: number): string {
  if (seconds < 8) return 'a few seconds';
  if (seconds < 50) return `about ${Math.round(seconds / 10) * 10} seconds`;
  const minutes = Math.round(seconds / 60);
  return minutes <= 1 ? 'about a minute' : `about ${minutes} minutes`;
}
