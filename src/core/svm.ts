import type { Labelled, TrainingSet } from './forest';

/**
 * Support vector machine (Cortes and Vapnik 1995) with a radial kernel. Each pair of classes gets a border of its own,
 * placed so that the gap to the nearest examples on both sides is as wide as it can be, and a pixel goes to the class
 * that wins the most pairs.
 */

/** How strictly the examples are followed (C), and how far one example reaches (gamma, as a multiple of 1 / features). */
export interface Setting {
  cost: number;
  gamma: number;
}

/** What is tried when the settings are chosen by testing, from the most usual to the least. */
export const COSTS = [10, 1, 100, 1000];
export const GAMMAS = [1, 0.25, 4, 0.0625];

/** Parts that the examples are cut into for testing. */
const FOLDS = 5;

/** Pixels to learn from. The work grows with the square of their number, and more improve the map very little. */
const MOST_SAMPLES = 1500;

/** Where the examples lie on a common scale, and which click and class each belongs to. */
export interface Samples {
  /** Scaled values, one sample after another. */
  x: Float32Array;
  /** Which click each sample came from, counted from 0. */
  click: Int32Array;
  /** Class of each click. */
  classOf: Uint8Array;
  /** Part of the examples that each click is tested with. */
  fold: Uint8Array;
  mean: Float64Array;
  sd: Float64Array;
  features: number;
  classes: number;
}

export function prepareSamples(t: TrainingSet, most = MOST_SAMPLES): Samples {
  const F = t.features;
  const byClass: number[][][] = Array.from({ length: t.classes }, () => []);
  const members = new Map<number, number[]>();
  t.group.forEach((g, i) => {
    let list = members.get(g);
    if (!list) {
      members.set(g, (list = []));
      byClass[t.y[i]].push(list);
    }
    list.push(i);
  });
  // Too many samples: first fewer pixels from each click, then fewer clicks, spread evenly over every class.
  const kept = byClass.map((clicks) => evenly(clicks, Math.max(FOLDS, Math.floor((clicks.length * most) / members.size))));
  const count = kept.reduce((n, clicks) => n + clicks.length, 0);
  const each = Math.max(1, Math.floor(most / count));
  const rows: number[] = [];
  const click: number[] = [];
  const classOf: number[] = [];
  const fold: number[] = [];
  kept.forEach((clicks, c) =>
    clicks.forEach((list, i) => {
      for (const row of evenly(list, each)) {
        rows.push(row);
        click.push(classOf.length);
      }
      classOf.push(c);
      fold.push(i % FOLDS);
    }),
  );
  const mean = new Float64Array(F);
  const sd = new Float64Array(F);
  for (const r of rows) for (let f = 0; f < F; f++) mean[f] += t.x[r * F + f] / rows.length;
  for (const r of rows) for (let f = 0; f < F; f++) sd[f] += (t.x[r * F + f] - mean[f]) ** 2 / rows.length;
  for (let f = 0; f < F; f++) sd[f] = Math.sqrt(sd[f]) || 1;
  const x = new Float32Array(rows.length * F);
  rows.forEach((r, i) => {
    for (let f = 0; f < F; f++) x[i * F + f] = (t.x[r * F + f] - mean[f]) / sd[f];
  });
  return { x, click: Int32Array.from(click), classOf: Uint8Array.from(classOf), fold: Uint8Array.from(fold), mean, sd, features: F, classes: t.classes };
}

/** At most "most" of a list, from all along it. */
function evenly<T>(list: T[], most: number): T[] {
  return list.length <= most ? list : Array.from({ length: most }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / most)]);
}

/** Every pair of classes. */
export function pairsOf(classes: number): [number, number][] {
  const out: [number, number][] = [];
  for (let a = 0; a < classes; a++) for (let b = a + 1; b < classes; b++) out.push([a, b]);
  return out;
}

// ---------- The kernel ----------

const STEPS = 64;
const FAR = 24;
const TABLE = Float64Array.from({ length: STEPS * FAR + 1 }, (_, i) => Math.exp(-i / STEPS));

/** e to the power of minus t, to 8 decimals, and several times faster than Math.exp. Nothing is left of it beyond FAR. */
function fade(t: number): number {
  if (t >= FAR) return 0;
  const i = (t * STEPS) | 0;
  const r = t - i / STEPS;
  return TABLE[i] * (1 - r * (1 - r * (0.5 - r / 6)));
}

/** How alike sample i and sample j are, from 1 for the same down to 0. */
function likeness(x: Float32Array, i: number, j: number, F: number, gamma: number): number {
  let d = 0;
  for (let a = i * F, b = j * F, end = a + F; a < end; a++, b++) d += (x[a] - x[b]) * (x[a] - x[b]);
  return fade(d * gamma);
}

// ---------- One pair of classes ----------

/** Stops a border that never settles, as with two classes that cannot be told apart. */
const MOST_STEPS = 20_000;

/** The border between two classes while it is being placed. */
interface Border {
  /** Weight of each sample, above 0 for the first class and below for the second. */
  weight: Float64Array;
  /** How far each sample is from where it should be. */
  error: Float64Array;
  shift: number;
}

/**
 * Sequential minimal optimisation with the second-order choice of Fan, Chen and Lin (2005): moves weight between the two
 * samples that improve the border most, until none do. K holds the likeness of every two samples of the pair, "size" to a
 * row, and only the samples in "use" count. Carries on from where "border" is, so a stricter cost starts from a looser one.
 */
function settle(K: Float32Array, size: number, use: Int32Array, first: Uint8Array, cost: number, border: Border): void {
  const { weight: w, error: e } = border;
  const m = use.length;
  let top = 0;
  let bottom = 0;
  for (let step = 0; step < MOST_STEPS; step++) {
    let i = -1;
    top = -Infinity;
    for (let k = 0; k < m; k++) {
      const s = use[k];
      if (e[s] > top && w[s] < (first[s] ? cost : 0)) {
        top = e[s];
        i = s;
      }
    }
    let j = -1;
    let best = 0;
    bottom = Infinity;
    const Ki = i * size;
    for (let k = 0; k < m; k++) {
      const s = use[k];
      if (w[s] <= (first[s] ? 0 : -cost)) continue;
      if (e[s] < bottom) bottom = e[s];
      const gap = top - e[s];
      if (gap <= 0) continue;
      const gain = (gap * gap) / Math.max(1e-12, 2 - 2 * K[Ki + s]);
      if (gain > best) {
        best = gain;
        j = s;
      }
    }
    if (i < 0 || j < 0 || top - bottom < 1e-3) break;
    const roomI = (first[i] ? cost : 0) - w[i];
    const roomJ = w[j] - (first[j] ? 0 : -cost);
    const move = Math.min((top - e[j]) / Math.max(1e-12, 2 - 2 * K[Ki + j]), roomI, roomJ);
    w[i] = move === roomI ? (first[i] ? cost : 0) : w[i] + move;
    w[j] = move === roomJ ? (first[j] ? 0 : -cost) : w[j] - move;
    const Kj = j * size;
    for (let k = 0; k < m; k++) {
      const s = use[k];
      e[s] -= move * (K[Ki + s] - K[Kj + s]);
    }
  }
  // Samples right on the edge of the gap say where the border is.
  let sum = 0;
  let free = 0;
  for (let k = 0; k < m; k++) {
    const s = use[k];
    if (w[s] !== 0 && Math.abs(w[s]) < cost) {
      sum += e[s];
      free++;
    }
  }
  border.shift = free ? sum / free : (top + bottom) / 2;
}

/** The samples of two classes, and which of them belong to the first. */
function samplesOf(p: Samples, a: number, b: number): { rows: Int32Array; first: Uint8Array } {
  const rows = Int32Array.from(Array.from(p.click.keys()).filter((i) => p.classOf[p.click[i]] === a || p.classOf[p.click[i]] === b));
  return { rows, first: Uint8Array.from(rows, (i) => (p.classOf[p.click[i]] === a ? 1 : 0)) };
}

const newBorder = (first: Uint8Array): Border => ({ weight: new Float64Array(first.length), error: Float64Array.from(first, (f) => (f ? 1 : -1)), shift: 0 });

// ---------- Choosing the settings, and an honest test ----------

/**
 * The parts left out of each trial. Each part alone gives the test. Every two parts together let the settings be chosen
 * without the part they are then tested on, because a score that helped to choose them would flatter the map.
 */
export function trialsFor(choices: number): number[][] {
  const single = Array.from({ length: FOLDS }, (_, a) => [a]);
  return choices > 1 ? [...single, ...pairsOf(FOLDS)] : single;
}

export interface TrialPlan {
  samples: Samples;
  costs: number[];
  gammas: number[];
}

/**
 * Places the border between two classes at every cost and with each part left out, and says on which side every click
 * that was left out falls: above 0 for the first class. In the order cost, trial, click.
 */
export function tryPair({ samples: p, costs, gammas }: TrialPlan, a: number, b: number, g: number): Float32Array {
  const { rows, first } = samplesOf(p, a, b);
  const n = p.click.length;
  const size = rows.length;
  const clicks = p.classOf.length;
  const trials = trialsFor(costs.length * gammas.length);
  const gamma = gammas[g] / p.features;
  const all = new Float32Array(n * size);
  for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) all[i * size + k] = likeness(p.x, i, rows[k], p.features, gamma);
  const K = new Float32Array(size * size);
  rows.forEach((i, k) => K.set(all.subarray(i * size, (i + 1) * size), k * size));
  const samplesIn = new Float64Array(clicks);
  for (const c of p.click) samplesIn[c]++;
  const out = new Float32Array(costs.length * trials.length * clicks);
  const rising = costs.map((_, i) => i).sort((x, y) => costs[x] - costs[y]);
  trials.forEach((left, t) => {
    const isLeft = (c: number): boolean => left.includes(p.fold[c]);
    const use = Int32Array.from(Array.from(rows.keys()).filter((k) => !isLeft(p.click[rows[k]])));
    const firsts = use.reduce((s, k) => s + first[k], 0);
    const border = newBorder(first);
    for (const c of rising) {
      const at = (c * trials.length + t) * clicks;
      if (firsts === 0 || firsts === use.length) {
        // Only one of the two was seen, so it wins.
        for (let q = 0; q < clicks; q++) if (isLeft(q)) out[at + q] = use.length === 0 ? 0 : firsts ? 1 : -1;
        continue;
      }
      settle(K, size, use, first, costs[c], border);
      const held = use.filter((k) => border.weight[k] !== 0);
      for (let i = 0; i < n; i++) {
        const q = p.click[i];
        if (!isLeft(q)) continue;
        let f = border.shift;
        for (const k of held) f += border.weight[k] * all[i * size + k];
        out[at + q] += f / samplesIn[q];
      }
    }
  });
  return out;
}

/** Turns the distance from a border into a chance: 1 / (1 + exp(slope * distance + shift)), after Platt (1999). */
export interface Curve {
  slope: number;
  shift: number;
}

export interface Verdict {
  setting: Setting;
  /** Result on clicks left out while learning and while choosing the settings: confusion[true][predicted]. */
  confusion: number[][];
  /** One per pair of classes. */
  curves: Curve[];
}

/** Compares the trials. sides[pair][gamma] is what tryPair gave. */
export function judgeTrials({ samples: p, costs, gammas }: TrialPlan, sides: Float32Array[][]): Verdict {
  const pairs = pairsOf(p.classes);
  const clicks = p.classOf.length;
  // The most usual ones first.
  const settings = gammas.flatMap((_, g) => costs.map((_, c) => ({ g, c }))).sort((x, y) => x.g + x.c - y.g - y.c);
  const trials = trialsFor(settings.length);
  const side = (pair: number, { g, c }: { g: number; c: number }, t: number, q: number): number => sides[pair][g][(c * trials.length + t) * clicks + q];
  const f = new Float64Array(pairs.length);
  const called = (x: { g: number; c: number }, t: number, q: number): number => {
    for (let k = 0; k < pairs.length; k++) f[k] = side(k, x, t, q);
    return winner(f, p.classes);
  };
  /** Clicks of one part that a trial got right. */
  const right = (x: { g: number; c: number }, t: number, part: number): number => {
    let n = 0;
    for (let q = 0; q < clicks; q++) if (p.fold[q] === part && called(x, t, q) === p.classOf[q]) n++;
    return n;
  };
  /**
   * The most usual setting that does as well as the best one, give or take one standard error (Breiman and others 1984).
   * With few examples the very best is mostly luck. In our tests on six images this rule gave slightly better maps.
   */
  const best = (score: (x: { g: number; c: number }) => number): { g: number; c: number } => {
    if (settings.length === 1) return settings[0];
    const scores = settings.map(score);
    const top = Math.max(...scores);
    const chance = Math.sqrt((top * (clicks - top)) / clicks);
    return settings[scores.findIndex((x) => x >= top - chance)];
  };
  const parts = Array.from({ length: FOLDS }, (_, a) => a);
  const chosen = best((x) => parts.reduce((n, a) => n + right(x, a, a), 0));

  const confusion = Array.from({ length: p.classes }, () => new Array<number>(p.classes).fill(0));
  for (const a of parts) {
    const x = best((y) => trials.reduce((n, left, t) => (left.length === 2 && left.includes(a) ? n + right(y, t, left[0] === a ? left[1] : left[0]) : n), 0));
    for (let q = 0; q < clicks; q++) if (p.fold[q] === a) confusion[p.classOf[q]][called(x, a, q)]++;
  }
  const curves = pairs.map(([a, b], k) => {
    const own = Array.from({ length: clicks }, (_, q) => q).filter((q) => p.classOf[q] === a || p.classOf[q] === b);
    return fitCurve(own.map((q) => side(k, chosen, p.fold[q], q)), own.map((q) => p.classOf[q] === a));
  });
  return { setting: { cost: costs[chosen.c], gamma: gammas[chosen.g] }, confusion, curves };
}

/** The class that wins the most pairs. A draw goes to the one that wins by more. */
function winner(f: ArrayLike<number>, classes: number): number {
  let best = 0;
  let most = -Infinity;
  for (let c = 0; c < classes; c++) {
    let wins = 0;
    let lead = 0;
    for (let a = 0, k = 0; a < classes; a++) {
      for (let b = a + 1; b < classes; b++, k++) {
        if (a !== c && b !== c) continue;
        const v = a === c ? f[k] : -f[k];
        if (v > 0) wins++;
        lead += v;
      }
    }
    // Keeps the lead below one win.
    const score = wins + 0.5 * (lead / (1 + Math.abs(lead)));
    if (score > most) {
      most = score;
      best = c;
    }
  }
  return best;
}

/** Newton's method with a line search, as Lin, Lin and Weng (2007) give it. Never certain, so that a few examples cannot claim to be. */
export function fitCurve(f: number[], first: boolean[]): Curve {
  const ones = first.filter(Boolean).length;
  const zeros = first.length - ones;
  const goal = first.map((x) => (x ? (ones + 1) / (ones + 2) : 1 / (zeros + 2)));
  let slope = 0;
  let shift = Math.log((zeros + 1) / (ones + 1));
  const loss = (a: number, b: number): number => f.reduce((s, v, i) => {
    const z = a * v + b;
    return s + (z >= 0 ? goal[i] * z + Math.log1p(Math.exp(-z)) : (goal[i] - 1) * z + Math.log1p(Math.exp(z)));
  }, 0);
  let now = loss(slope, shift);
  for (let step = 0; step < 100; step++) {
    let [h11, h22, h21, g1, g2] = [1e-12, 1e-12, 0, 0, 0];
    f.forEach((v, i) => {
      const chance = 1 / (1 + Math.exp(slope * v + shift));
      const d2 = chance * (1 - chance);
      const d1 = goal[i] - chance;
      h11 += v * v * d2;
      h22 += d2;
      h21 += v * d2;
      g1 += v * d1;
      g2 += d1;
    });
    if (Math.abs(g1) < 1e-5 && Math.abs(g2) < 1e-5) break;
    const det = h11 * h22 - h21 * h21;
    const da = -(h22 * g1 - h21 * g2) / det;
    const db = -(-h21 * g1 + h11 * g2) / det;
    const down = g1 * da + g2 * db;
    let size = 1;
    for (; size >= 1e-10; size /= 2) {
      const next = loss(slope + size * da, shift + size * db);
      if (next < now + 1e-4 * size * down) {
        slope += size * da;
        shift += size * db;
        now = next;
        break;
      }
    }
    if (size < 1e-10) break;
  }
  return { slope, shift };
}

// ---------- The finished machine ----------

export interface Fitted {
  /** Weight of each sample. 0 for those that do not hold up the border, and for other classes. */
  weight: Float64Array;
  shift: number;
  /** How much wider the gap would be without each feature. */
  matters: Float64Array;
}

/** The final border between two classes, from all their samples. */
export function fitPair(p: Samples, { cost, gamma: times }: Setting, a: number, b: number): Fitted {
  const F = p.features;
  const gamma = times / F;
  const { rows, first } = samplesOf(p, a, b);
  const size = rows.length;
  const weight = new Float64Array(p.click.length);
  const matters = new Float64Array(F);
  const firsts = first.reduce((s, x) => s + x, 0);
  if (firsts === 0 || firsts === size) return { weight, shift: size === 0 ? 0 : firsts ? 1 : -1, matters };
  const K = new Float32Array(size * size);
  for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) K[i * size + j] = likeness(p.x, rows[i], rows[j], F, gamma);
  const border = newBorder(first);
  const use = Int32Array.from(rows.keys());
  for (const c of COSTS.filter((c) => c < cost).sort((x, y) => x - y)) settle(K, size, use, first, c, border);
  settle(K, size, use, first, cost, border);
  // Guyon and others (2002): how much the width of the gap depends on a feature, with the weights left as they are.
  const held = use.filter((k) => border.weight[k] !== 0);
  for (const i of held) {
    for (const j of held) {
      const share = border.weight[i] * border.weight[j] * K[i * size + j];
      if (share === 0) continue;
      for (let f = 0; f < F; f++) {
        const d = p.x[rows[i] * F + f] - p.x[rows[j] * F + f];
        matters[f] += share * (1 - Math.exp(gamma * d * d));
      }
    }
  }
  rows.forEach((r, k) => (weight[r] = border.weight[k]));
  return { weight, shift: border.shift, matters };
}

/** Everything a processor core needs to label pixels. */
export interface Machine {
  /** The samples that hold up a border, the support vectors, one after another and class by class. */
  points: Float64Array;
  /** Where the points of each class start, and after the last class where they end. */
  starts: Int32Array;
  /** One row for each of the other classes, in their order: the weight of every point in the pair of its own class and that one. */
  weights: Float64Array;
  /** One per pair of classes. */
  shifts: Float64Array;
  curves: Curve[];
  mean: Float64Array;
  sd: Float64Array;
  /** For the distances as they are, not a multiple. */
  gamma: number;
  features: number;
  classes: number;
}

/** Joins the borders. fitted[pair] is what fitPair gave. */
export function assemble(p: Samples, { setting, curves }: Pick<Verdict, 'setting' | 'curves'>, fitted: Fitted[]): { machine: Machine; importance: number[] } {
  const F = p.features;
  const pairs = pairsOf(p.classes);
  // Samples come class by class already.
  const held = Array.from(p.click.keys()).filter((i) => fitted.some((x) => x.weight[i] !== 0));
  const points = new Float64Array(held.length * F);
  const weights = new Float64Array(held.length * (p.classes - 1));
  const starts = new Int32Array(p.classes + 1);
  held.forEach((i, k) => {
    points.set(p.x.subarray(i * F, (i + 1) * F), k * F);
    const c = p.classOf[p.click[i]];
    starts.fill(k + 1, c + 1);
    pairs.filter(([a, b]) => a === c || b === c).forEach((pair, row) => (weights[row * held.length + k] = fitted[pairs.indexOf(pair)].weight[i]));
  });
  const matters = new Float64Array(F);
  for (const x of fitted) x.matters.forEach((v, f) => (matters[f] += Math.max(0, v)));
  const total = matters.reduce((a, b) => a + b, 0) || 1;
  return {
    machine: { points, starts, weights, shifts: Float64Array.from(fitted, (x) => x.shift), curves, mean: p.mean, sd: p.sd, gamma: setting.gamma / F, features: F, classes: p.classes },
    importance: Array.from(matters, (v) => v / total),
  };
}

/** Labels every pixel, on one processor core. */
export function applyMachine(m: Machine, bands: Float32Array[], mask: Uint8Array): Labelled {
  const { points, starts, weights, shifts, curves, features: F, classes: C, gamma } = m;
  const labels = new Uint8Array(mask.length);
  const unsure = new Uint8Array(mask.length);
  const pairs = pairsOf(C);
  const count = starts[C];
  const own = Array.from({ length: C }, (_, c) => pairs.flatMap(([a, b], k) => (a === c || b === c ? [k] : [])));
  const f = new Float64Array(pairs.length);
  const against = new Float64Array(C);
  // Four pixels at a time, side by side, which keeps the processor twice as busy as one after another.
  const at = new Int32Array(4);
  const v = new Float64Array(F * 4);
  const near = new Float64Array(count * 4);
  const sums = new Float64Array(pairs.length * 4);
  for (let i = 0; i < mask.length; ) {
    let n = 0;
    for (; n < 4 && i < mask.length; i++) {
      if (!mask[i]) continue;
      for (let b = 0; b < F; b++) v[b * 4 + n] = (bands[b][i] - m.mean[b]) / m.sd[b];
      at[n++] = i;
    }
    if (n === 0) break;
    for (let s = 0, o = 0, k = 0; s < count; s++, k += 4) {
      let d0 = 0;
      let d1 = 0;
      let d2 = 0;
      let d3 = 0;
      for (let b = 0, q = 0; b < F; b++, o++, q += 4) {
        const p = points[o];
        const q0 = v[q] - p;
        const q1 = v[q + 1] - p;
        const q2 = v[q + 2] - p;
        const q3 = v[q + 3] - p;
        d0 += q0 * q0;
        d1 += q1 * q1;
        d2 += q2 * q2;
        d3 += q3 * q3;
      }
      near[k] = fade(d0 * gamma);
      near[k + 1] = fade(d1 * gamma);
      near[k + 2] = fade(d2 * gamma);
      near[k + 3] = fade(d3 * gamma);
    }
    for (let k = 0; k < pairs.length; k++) sums.fill(shifts[k], k * 4, k * 4 + 4);
    for (let c = 0; c < C; c++) {
      for (let q = 0; q < C - 1; q++) {
        let s0 = 0;
        let s1 = 0;
        let s2 = 0;
        let s3 = 0;
        const row = q * count;
        for (let s = starts[c], k = s * 4, end = starts[c + 1]; s < end; s++, k += 4) {
          const w = weights[row + s];
          s0 += w * near[k];
          s1 += w * near[k + 1];
          s2 += w * near[k + 2];
          s3 += w * near[k + 3];
        }
        const to = own[c][q] * 4;
        sums[to] += s0;
        sums[to + 1] += s1;
        sums[to + 2] += s2;
        sums[to + 3] += s3;
      }
    }
    for (let j = 0; j < n; j++) {
      for (let k = 0; k < pairs.length; k++) f[k] = sums[k * 4 + j];
      const win = winner(f, C);
      labels[at[j]] = win + 1;
      if (!(chanceOf(win, f, curves, against) >= 0.5)) unsure[at[j]] = 1;
    }
  }
  return { labels, unsure };
}

/** The chance that a class is the right one, from its chances in every pair, after Price and others (1994). */
function chanceOf(win: number, f: Float64Array, curves: Curve[], against: Float64Array): number {
  const C = against.length;
  against.fill(2 - C);
  for (let a = 0, k = 0; a < C; a++) {
    for (let b = a + 1; b < C; b++, k++) {
      const z = Math.exp(curves[k].slope * f[k] + curves[k].shift);
      against[a] += 1 + z;
      against[b] += 1 + 1 / z;
    }
  }
  let sum = 0;
  for (let c = 0; c < C; c++) sum += 1 / against[c];
  return 1 / against[win] / sum;
}

/** The whole work on one processor core. */
export function trainMachine(t: TrainingSet, fixed?: Setting): Verdict & { machine: Machine; importance: number[] } {
  const samples = prepareSamples(t);
  const plan: TrialPlan = { samples, costs: fixed ? [fixed.cost] : COSTS, gammas: fixed ? [fixed.gamma] : GAMMAS };
  const pairs = pairsOf(t.classes);
  const verdict = judgeTrials(plan, pairs.map(([a, b]) => plan.gammas.map((_, g) => tryPair(plan, a, b, g))));
  return { ...verdict, ...assemble(samples, verdict, pairs.map(([a, b]) => fitPair(samples, verdict.setting, a, b))) };
}
