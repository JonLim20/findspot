import { MONTHS, sayDate, trim } from './describe';
import { boxMean, percentiles } from './stats';
import type { Grid } from './types';

/**
 * Follows every pixel through many dates. Two questions are asked of each: when did it stand out from the ground beside
 * it for a while, and how did it rise and fall over the whole period.
 *
 * A mark in crops may show for three weeks and be gone. An average of the year hides it, and the highest value of the
 * year mostly shows harvests and missed cloud. So each date is first compared with the ground around the pixel, which
 * takes away whatever the whole field does. Then the pixel's own usual difference is taken off, which takes away roads
 * and hedges that always differ. What is left must last for several clear dates in a row.
 */

export interface Looking {
  /** Widest mark to look for, in pixels. Null compares each pixel with the whole area, which finds places of any size. */
  width: number | null;
  /** Clear dates in a row on which a place must stand out. */
  inRow: number;
}

/** Fewest clear dates from which anything is said about a pixel. */
export const FEWEST_LOOKS = 4;
/** Below this many times the ordinary scatter, a place is said not to have stood out. Lines of faint pixels lie not far above it. */
export const FAINT = 0.7;
/** Marks a missing date in a map of dates. */
export const NEVER = 255;
/** Half the side of the square over which the ordinary scatter of a date is measured, in pixels. */
const NEARBY = 7;

/** The k-th smallest of the first n values, counted from 0. Changes the order of the values. */
function nth(a: Float64Array, n: number, k: number): number {
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const pivot = a[(lo + hi) >> 1];
    let i = lo;
    let j = hi;
    while (i <= j) {
      while (a[i] < pivot) i++;
      while (a[j] > pivot) j--;
      if (i <= j) {
        const t = a[i];
        a[i++] = a[j];
        a[j--] = t;
      }
    }
    if (k <= j) hi = j;
    else if (k >= i) lo = i;
    else break;
  }
  return a[k];
}

/** The middle of the first n values. Changes their order. */
function middle(a: Float64Array, n: number): number {
  if (!n) return NaN;
  const k = (n - 1) >> 1;
  const low = nth(a, n, k);
  if (n % 2) return low;
  let high = Infinity;
  for (let i = k + 1; i < n; i++) if (a[i] < high) high = a[i];
  return (low + high) / 2;
}

/** Turns a median absolute deviation into a standard deviation. */
const TO_SD = 1.4826;

/** Where to look around a pixel. Wide windows are sampled, because a middle value needs no more than some 80 pixels. */
function around(width: number): number[] {
  const step = Math.ceil(width / 4);
  const reach = Math.floor(width / step);
  return Array.from({ length: 2 * reach + 1 }, (_, i) => (i - reach) * step);
}

/**
 * How far one pixel lies above the middle of the ground around it. A window twice as wide as the mark and one pixel
 * more is mostly filled with other ground, whichever way the mark runs.
 */
function contrastAt(v: Float32Array, width: number, height: number, col: number, row: number, offsets: number[], buf: Float64Array): number {
  const here = v[row * width + col];
  if (here !== here) return NaN;
  let n = 0;
  for (const dy of offsets) {
    const y = row + dy;
    if (y < 0 || y >= height) continue;
    for (const dx of offsets) {
      const x = col + dx;
      if (x < 0 || x >= width) continue;
      const near = v[y * width + x];
      if (near === near) buf[n++] = near;
    }
  }
  // Beside a cloud too little ground is left to compare with.
  return n * 3 < offsets.length * offsets.length ? NaN : here - middle(buf, n);
}

/** What is usual on each date, against which single places are judged. */
export interface Ordinary {
  /** Middle value of the whole area by date, which places of any size are compared with. */
  level: number[];
  /** How much pixels ordinarily stray on each date, once their usual difference is taken off. */
  scatter: number[];
}

/** Measures the ordinary scatter from pixels spread evenly over the area. */
export function ordinary(values: Float32Array[], width: number, height: number, looking: Looking, hide?: Uint8Array | null): Ordinary {
  const size = width * height;
  let step = Math.max(1, Math.floor(size / 10_000));
  // A step that fits the width exactly would look at a few columns only.
  if (step > 1 && width % step === 0) step++;
  const inside = hide ? hide.map((h) => (h ? 0 : 1)) : null;
  const level = values.map((v) => percentiles(v, [0.5], inside)[0]);
  const offsets = looking.width === null ? [] : around(looking.width);
  const buf = new Float64Array(Math.max(offsets.length ** 2, values.length, Math.ceil(size / step)));
  const strays: number[][] = values.map(() => []);
  const own = new Float64Array(values.length);
  for (let i = 0; i < size; i += step) {
    if (hide?.[i]) continue;
    let n = 0;
    for (let d = 0; d < values.length; d++) {
      own[d] = looking.width === null ? values[d][i] - level[d] : contrastAt(values[d], width, height, i % width, Math.floor(i / width), offsets, buf);
    }
    for (let d = 0; d < values.length; d++) if (own[d] === own[d]) buf[n++] = own[d];
    if (n < FEWEST_LOOKS) continue;
    const usual = middle(buf, n);
    for (let d = 0; d < values.length; d++) if (own[d] === own[d]) strays[d].push(own[d] - usual);
  }
  const scatter = strays.map((list) => {
    if (list.length < 20) return NaN;
    list.forEach((x, i) => (buf[i] = x));
    const m = middle(buf, list.length);
    list.forEach((x, i) => (buf[i] = Math.abs(x - m)));
    return TO_SD * middle(buf, list.length);
  });
  const known = scatter.filter((x) => x === x);
  known.forEach((x, i) => (buf[i] = x));
  const fallback = known.length ? middle(buf, known.length) : 0;
  return { level, scatter: scatter.map((x) => Math.max(x === x ? x : fallback, 1e-6)) };
}

/** Rows above and below a piece that its pixels are compared with. */
export const marginOf = (looking: Looking): number => (looking.width === null ? 0 : looking.width + NEARBY);

/**
 * How far each pixel strays from its usual difference on each date, in units of the ordinary scatter there. Three
 * kinds of scatter are added up: that of the ground nearby on the same date, which keeps woods and field edges quiet,
 * that of the pixel itself over the period, and half of what is ordinary for the date. Rows before "above" and the last
 * "below" ones are only used for comparison.
 */
export function standOut(values: Float32Array[], width: number, height: number, above: number, below: number, o: Ordinary, looking: Looking): Float32Array[] {
  const inner = (height - above - below) * width;
  const dates = values.length;
  const out = values.map(() => new Float32Array(inner).fill(NaN));
  const buf = new Float64Array(Math.max(dates, looking.width === null ? 0 : around(looking.width).length ** 2));
  // The scatter nearby is wanted for the rows of the piece, so differences are needed a little further out.
  const pad = looking.width === null ? 0 : Math.min(above, NEARBY);
  const padBelow = looking.width === null ? 0 : Math.min(below, NEARBY);
  const first = above - pad;
  const rows = height - above - below + pad + padBelow;
  const c = values.map((v, d) => {
    const r = new Float32Array(rows * width);
    if (looking.width === null) for (let i = 0; i < r.length; i++) r[i] = v[first * width + i] - o.level[d];
    else {
      const offsets = around(looking.width);
      for (let y = 0; y < rows; y++) for (let x = 0; x < width; x++) r[y * width + x] = contrastAt(v, width, height, x, first + y, offsets, buf);
    }
    return r;
  });
  const own = new Float32Array(rows * width);
  for (let i = 0; i < own.length; i++) {
    let n = 0;
    for (let d = 0; d < dates; d++) if (c[d][i] === c[d][i]) buf[n++] = c[d][i];
    if (n < FEWEST_LOOKS) {
      for (let d = 0; d < dates; d++) c[d][i] = NaN;
      continue;
    }
    const usual = middle(buf, n);
    n = 0;
    for (let d = 0; d < dates; d++) {
      c[d][i] -= usual;
      if (c[d][i] === c[d][i]) buf[n++] = Math.abs(c[d][i]);
    }
    own[i] = TO_SD * middle(buf, n);
  }
  const skip = pad * width;
  for (let d = 0; d < dates; d++) {
    const sd = o.scatter[d];
    // A strong mark must not count as scatter, so what lies far out is cut short.
    const near = looking.width === null ? null : boxMean(c[d].map((x) => Math.min(Math.abs(x), 3 * sd)), width, rows, NEARBY);
    const base = near ? (sd / 2) ** 2 : sd * sd;
    for (let i = 0; i < inner; i++) {
      const j = i + skip;
      if (c[d][j] !== c[d][j]) continue;
      const local = near ? 1.2533 * near[j] : 0;
      out[d][i] = c[d][j] / Math.sqrt(local * local + own[j] * own[j] + base);
    }
  }
  return out;
}

export interface Marks {
  /** By how many times the ordinary scatter each place rose above its usual for the whole of its best run of dates. */
  up: Float32Array;
  /** The same for places that fell below it. */
  down: Float32Array;
  /** The date in the middle of that run, or 255. */
  upAt: Uint8Array;
  downAt: Uint8Array;
}

/**
 * The strongest run of clear dates at each place. A run is as strong as its weakest date, so one odd date, such as a
 * wisp of missed cloud, counts for nothing.
 */
export function strongestRuns(z: Float32Array[], inRow: number): Marks {
  const size = z[0].length;
  const out: Marks = { up: new Float32Array(size).fill(NaN), down: new Float32Array(size).fill(NaN), upAt: new Uint8Array(size).fill(NEVER), downAt: new Uint8Array(size).fill(NEVER) };
  const seen = new Uint8Array(z.length);
  for (let i = 0; i < size; i++) {
    let n = 0;
    for (let d = 0; d < z.length; d++) if (z[d][i] === z[d][i]) seen[n++] = d;
    if (n < Math.max(FEWEST_LOOKS, inRow + 1)) continue;
    let up = 0;
    let down = 0;
    for (let a = 0; a + inRow <= n; a++) {
      let least = Infinity;
      let most = -Infinity;
      for (let k = a; k < a + inRow; k++) {
        const v = z[seen[k]][i];
        if (v < least) least = v;
        if (v > most) most = v;
      }
      if (least > up) {
        up = least;
        out.upAt[i] = seen[a + (inRow >> 1)];
      }
      if (-most > down) {
        down = -most;
        out.downAt[i] = seen[a + (inRow >> 1)];
      }
    }
    out.up[i] = up;
    out.down[i] = down;
  }
  return out;
}

const DAY = 86_400_000;
export const dayOf = (iso: string): number => Math.round(Date.parse(iso) / DAY);
export const isoOf = (day: number): string => new Date(day * DAY).toISOString().slice(0, 10);

/** The even steps in time that a smooth curve is worked out on. */
export interface Steps {
  /** The first day, counted from 1970. */
  from: number;
  /** Days from one step to the next. */
  days: number;
  count: number;
  /** How stiff the curve is. */
  stiff: number;
  /** Rises and falls shorter than about this many days are smoothed away. */
  shortest: number;
}

/** Fewest days a rise and fall must take to stay in a smooth curve. */
const SHORTEST = 40;

export function stepsFor(dates: string[]): Steps {
  const days = dates.map(dayOf);
  const from = Math.min(...days);
  const span = Math.max(1, Math.max(...days) - from);
  const step = Math.max(1, Math.ceil(span / 72));
  const count = Math.max(5, Math.ceil(span / step) + 1);
  const gaps = Float64Array.from(days.slice(1), (d, i) => d - days[i]).filter((g) => g > 0);
  // Nothing shorter than two or three gaps between dates can be known.
  const shortest = Math.max(Math.min(SHORTEST, span / 2), 2.5 * (gaps.length ? middle(gaps, gaps.length) : 1));
  return { from, days: step, count, stiff: (shortest / (2 * Math.PI * step)) ** 4, shortest };
}

/** Draws smooth curves through scattered looks, by the method of Whittaker as Eilers (2003) gives it. */
export class Smoother {
  readonly curve: Float64Array;
  /** First and last step with a look. Beyond them the curve is only a guess. */
  first = 0;
  last = 0;
  private readonly w: Float64Array;
  private readonly y: Float64Array;
  private readonly c: Float64Array;
  private readonly d: Float64Array;
  private readonly e: Float64Array;
  private readonly at: number[];

  constructor(
    private readonly steps: Steps,
    dates: string[],
  ) {
    this.at = dates.map((x) => Math.min(steps.count - 1, Math.round((dayOf(x) - steps.from) / steps.days)));
    const make = (): Float64Array => new Float64Array(steps.count);
    [this.curve, this.w, this.y, this.c, this.d, this.e] = [make(), make(), make(), make(), make(), make()];
  }

  /** Fits the looks at one pixel. False when there are too few to say anything. */
  fit(values: Float32Array[], i: number): boolean {
    const { w, y, c, d, e, curve: z, at } = this;
    const { count: m, stiff: s } = this.steps;
    w.fill(0);
    y.fill(0);
    let n = 0;
    this.first = m;
    this.last = -1;
    for (let k = 0; k < values.length; k++) {
      const v = values[k][i];
      if (v !== v) continue;
      const t = at[k];
      w[t]++;
      y[t] += v;
      n++;
      if (t < this.first) this.first = t;
      if (t > this.last) this.last = t;
    }
    if (n < FEWEST_LOOKS || this.last === this.first) return false;
    d[0] = w[0] + s;
    c[0] = (-2 * s) / d[0];
    e[0] = s / d[0];
    z[0] = y[0];
    d[1] = w[1] + 5 * s - d[0] * c[0] * c[0];
    c[1] = (-4 * s - d[0] * c[0] * e[0]) / d[1];
    e[1] = s / d[1];
    z[1] = y[1] - c[0] * z[0];
    for (let t = 2; t < m; t++) {
      const own = t < m - 2 ? 6 : t === m - 2 ? 5 : 1;
      d[t] = w[t] + own * s - c[t - 1] * c[t - 1] * d[t - 1] - e[t - 2] * e[t - 2] * d[t - 2];
      c[t] = ((t < m - 2 ? -4 : t === m - 2 ? -2 : 0) * s - d[t - 1] * c[t - 1] * e[t - 1]) / d[t];
      e[t] = s / d[t];
      z[t] = y[t] - c[t - 1] * z[t - 1] - e[t - 2] * z[t - 2];
    }
    z[m - 1] /= d[m - 1];
    z[m - 2] = z[m - 2] / d[m - 2] - c[m - 2] * z[m - 1];
    for (let t = m - 3; t >= 0; t--) z[t] = z[t] / d[t] - c[t] * z[t + 1] - e[t] * z[t + 2];
    return true;
  }
}

export interface Course {
  /** Highest less lowest point of the smooth curve. */
  swing: Float32Array;
  /** Steps at which the curve was highest and lowest, or 255. */
  highAt: Uint8Array;
  lowAt: Uint8Array;
  /** Average of the curve in the first, middle and last third of the period. */
  thirds: [Float32Array, Float32Array, Float32Array];
}

/** How each pixel rose and fell over the whole period, from a smooth curve through its clear dates. */
export function followCourse(values: Float32Array[], dates: string[], steps: Steps): Course {
  const size = values[0].length;
  const make = (): Float32Array => new Float32Array(size).fill(NaN);
  const out: Course = { swing: make(), highAt: new Uint8Array(size).fill(NEVER), lowAt: new Uint8Array(size).fill(NEVER), thirds: [make(), make(), make()] };
  const s = new Smoother(steps, dates);
  const cut = [0, 1, 2, 3].map((k) => Math.round((k * steps.count) / 3));
  for (let i = 0; i < size; i++) {
    if (!s.fit(values, i)) continue;
    const { curve, first, last } = s;
    let [high, low] = [first, first];
    for (let t = first + 1; t <= last; t++) {
      if (curve[t] > curve[high]) high = t;
      if (curve[t] < curve[low]) low = t;
    }
    out.swing[i] = curve[high] - curve[low];
    out.highAt[i] = high;
    out.lowAt[i] = low;
    for (let k = 0; k < 3; k++) {
      let sum = 0;
      for (let t = cut[k]; t < cut[k + 1]; t++) sum += curve[Math.min(last, Math.max(first, t))];
      out.thirds[k][i] = sum / (cut[k + 1] - cut[k]);
    }
  }
  return out;
}

/** What one place did, date by date. */
export interface PlaceCourse {
  /** The score on each date. NaN where it was hidden. */
  values: number[];
  /** By how many times the ordinary scatter it stood out on each date. */
  strength: number[];
  /** The smooth curve by step, or null with too few looks. */
  curve: { step: number; value: number }[] | null;
  /** When it stood out most. */
  run: Run | null;
}

export interface Run {
  /** First and last date of it, as places in the list of dates. */
  from: number;
  to: number;
  higher: boolean;
  /** Its weakest date, among as many in a row as were asked for. */
  strength: number;
}

/** Follows one pixel, with the same arithmetic as the maps. */
export function followPlace(values: Float32Array[], width: number, height: number, at: number, dates: string[], steps: Steps, o: Ordinary, looking: Looking): PlaceCourse {
  const m = marginOf(looking);
  const col = at % width;
  const row = Math.floor(at / width);
  const [x0, x1] = [Math.max(0, col - m), Math.min(width, col + m + 1)];
  const [y0, y1] = [Math.max(0, row - m), Math.min(height, row + m + 1)];
  const w = x1 - x0;
  const patch = values.map((v) => {
    const p = new Float32Array(w * (y1 - y0));
    for (let y = y0; y < y1; y++) p.set(v.subarray(y * width + x0, y * width + x1), (y - y0) * w);
    return p;
  });
  const z = standOut(patch, w, y1 - y0, row - y0, y1 - row - 1, o, looking).map((r) => r[col - x0]);
  const s = new Smoother(steps, dates);
  const known = s.fit(values, at);
  return {
    values: values.map((v) => v[at]),
    strength: z,
    curve: known ? Array.from({ length: s.last - s.first + 1 }, (_, k) => ({ step: s.first + k, value: s.curve[s.first + k] })) : null,
    run: findRun(z, looking.inRow),
  };
}

/** The strongest run at one place, made longer on both sides for as long as the place still stands out half as much. */
export function findRun(z: number[], inRow: number): Run | null {
  const seen = z.map((_, d) => d).filter((d) => z[d] === z[d]);
  if (seen.length < Math.max(FEWEST_LOOKS, inRow + 1)) return null;
  let best: { a: number; higher: boolean; strength: number } | null = null;
  for (let a = 0; a + inRow <= seen.length; a++) {
    const part = seen.slice(a, a + inRow).map((d) => z[d]);
    for (const higher of [true, false]) {
      const strength = Math.min(...part.map((v) => (higher ? v : -v)));
      if (strength > 0 && (!best || strength > best.strength)) best = { a, higher, strength };
    }
  }
  if (!best) return null;
  const { higher, strength } = best;
  const still = (k: number): boolean => k >= 0 && k < seen.length && (higher ? z[seen[k]] : -z[seen[k]]) >= strength / 2;
  let from = best.a;
  let to = best.a + inRow - 1;
  while (still(from - 1)) from--;
  while (still(to + 1)) to++;
  return { from: seen[from], to: seen[to], higher, strength };
}

/** How many dates in a row to ask for, when the user has not said. More dates allow a stricter test. */
export const usualInRow = (dates: number): number => (dates >= 20 ? 3 : dates >= 8 ? 2 : 1);

// ---------- A finished analysis ----------

/** What the map can show of a season: marks that came and went, how each place rose and fell, or a single date. */
export type SeasonView = 'either' | 'up' | 'down' | 'when' | 'swing' | 'high' | 'low' | 'parts' | 'date';

export interface SeasonLook {
  id: string;
  /** ISO date. */
  date: string;
  /** The picture it was read from. */
  source: string;
}

/** Everything worked out about a season, from which any of its maps is made without a new run. */
export interface Season {
  /** The score that was followed, by its id. */
  measure: string;
  /** The dates, oldest first. */
  looks: SeasonLook[];
  /** The pixels the dates were read on. They can be larger than those of the open image, by a whole number. */
  grid: Grid;
  by: number;
  /** The score by date. */
  values: Float32Array[];
  /** Clear dates behind each pixel. */
  clear: Uint8Array;
  /** Pictures that were chosen and could not be read. */
  lost: number;
  /** Whom to credit for the pictures. */
  credit: string;
  /** Share of looks left out as cloud that the satellite's own map had missed. */
  missed: number;
  looking: Looking;
  marks: Marks;
  course: Course;
  ordinary: Ordinary;
  steps: Steps;
  /** Middle half of the whole area on each date: a quarter lies below the first number, half below the second. */
  typical: [number, number, number][];
  shown: SeasonView;
  /** The date on the map, as its place in the list. */
  day: number;
  /** Whether that date is shown as its difference from the ground nearby. */
  beside: boolean;
  /** The share of places, strongest first, whose time is shown. */
  strongest: number;
}

/** Fewer pixels than this in one patch can come together by chance. */
const A_PATCH = 12;

/**
 * How much of the strongest fiftieth of a map lies in patches or lines, from 0 to 1. Real marks hang together. Chance
 * makes specks, and a map of specks says that there is nothing to see, which is hard to tell when they are bright.
 */
export function together(v: Float32Array, width: number, height: number): number {
  const seen = v.filter((x) => x === x);
  const [from] = percentiles(seen, [0.98]);
  const strong = Uint8Array.from(v, (x) => (x > 0 && x >= from ? 1 : 0));
  let [all, joined] = [0, 0];
  const stack: number[] = [];
  for (let i = 0; i < strong.length; i++) {
    if (!strong[i]) continue;
    let size = 0;
    stack.push(i);
    strong[i] = 0;
    while (stack.length) {
      const j = stack.pop()!;
      size++;
      const x = j % width;
      const y = (j - x) / width;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(height - 1, y + 1); yy++) {
        for (let xx = Math.max(0, x - 1); xx <= Math.min(width - 1, x + 1); xx++) {
          const k = yy * width + xx;
          if (!strong[k]) continue;
          strong[k] = 0;
          stack.push(k);
        }
      }
    }
    all += size;
    if (size >= A_PATCH) joined += size;
  }
  return all ? joined / all : 0;
}

/** Gives every pixel of the open image the value of the larger pixel it lies in. */
export function spreadOut<T extends Float32Array | Uint8Array>(a: T, from: Grid, by: number, to: Grid): T {
  if (by === 1 && from.width === to.width) return a;
  const out = new (a.constructor as new (n: number) => T)(to.width * to.height);
  for (let y = 0; y < to.height; y++) {
    const row = Math.floor(y / by) * from.width;
    for (let x = 0; x < to.width; x++) out[y * to.width + x] = a[row + Math.floor(x / by)];
  }
  return out;
}

/** How far every pixel of one date lies above or below the ground around it. */
export function contrastMap(v: Float32Array, width: number, height: number, mark: number): Float32Array {
  const offsets = around(mark);
  const buf = new Float64Array(offsets.length ** 2);
  return Float32Array.from(v, (_, i) => contrastAt(v, width, height, i % width, Math.floor(i / width), offsets, buf));
}

/** One part of the year in a map that says when. */
export interface Part {
  name: string;
  color: string;
}

/** Round the year and back to where it began, from winter blue through green and yellow to autumn red. */
const MONTH_COLOURS = ['#2c4f9e', '#2f86c6', '#27a79d', '#4aa84f', '#a4c93a', '#f0dc3c', '#f5a623', '#ea6a2b', '#c8353f', '#a1246f', '#77419c', '#4b3a8f'];
/** For a period too short to tell by its months, from early to late. */
const EARLY_TO_LATE = ['#2c4f9e', '#2f86c6', '#27a79d', '#4aa84f', '#a4c93a', '#f0dc3c', '#f5a623', '#ea6a2b', '#c8353f', '#a1246f'];

/**
 * Divides the period into parts that can be told apart on a map: months, or thirds of a month when the period is short.
 * Several years share one set of months.
 */
export function partsOf(first: string, last: string): { parts: Part[]; partAt: (iso: string) => number } {
  const months = (Number(last.slice(0, 4)) - Number(first.slice(0, 4))) * 12 + Number(last.slice(5, 7)) - Number(first.slice(5, 7)) + 1;
  if (months > 3) {
    const start = Number(first.slice(5, 7)) - 1;
    const order = Array.from({ length: Math.min(12, months) }, (_, i) => (start + i) % 12);
    return { parts: order.map((m) => ({ name: MONTHS[m], color: MONTH_COLOURS[m] })), partAt: (iso) => order.indexOf(Number(iso.slice(5, 7)) - 1) };
  }
  const third = (iso: string): number => Math.min(2, Math.floor((Number(iso.slice(8, 10)) - 1) / 10));
  const at = (iso: string): number => ((Number(iso.slice(0, 4)) - Number(first.slice(0, 4))) * 12 + Number(iso.slice(5, 7)) - Number(first.slice(5, 7))) * 3 + third(iso);
  const start = third(first);
  const count = at(last) - start + 1;
  const month = Number(first.slice(5, 7)) - 1;
  const parts = Array.from({ length: count }, (_, i) => {
    const k = i + start;
    return { name: `${['Early', 'Mid', 'Late'][k % 3]} ${MONTHS[(month + Math.floor(k / 3)) % 12]}`, color: EARLY_TO_LATE[count === 1 ? 0 : Math.round((i * (EARLY_TO_LATE.length - 1)) / (count - 1))] };
  });
  return { parts, partAt: (iso) => at(iso) - start };
}

/** The longest stretch of days without a date, if it is long enough to hide something. */
export function longestGap(dates: string[]): { from: string; to: string; days: number } | null {
  let best: { from: string; to: string; days: number } | null = null;
  for (let i = 1; i < dates.length; i++) {
    const days = dayOf(dates[i]) - dayOf(dates[i - 1]);
    if (!best || days > best.days) best = { from: dates[i - 1], to: dates[i], days };
  }
  return best;
}

/** What a map of marks says about one of its pixels. Null where the plain number says it best. */
export function sayPixel(x: Season, v: number, i: number): string | null {
  if (!Number.isFinite(v)) return 'Not clear often enough';
  if (x.shown !== 'either' && x.shown !== 'up' && x.shown !== 'down') return null;
  if (v < FAINT) return 'Did not stand out';
  const higher = x.shown === 'up' || (x.shown === 'either' && x.marks.up[i] >= x.marks.down[i]);
  const at = (higher ? x.marks.upAt : x.marks.downAt)[i];
  return `${higher ? 'Higher' : 'Lower'} for a while, by ${trim(v)} times the usual scatter${at === NEVER ? '' : `. Most on ${sayDate(x.looks[at].date)}`}`;
}
