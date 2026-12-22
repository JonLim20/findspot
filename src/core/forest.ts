import { seededRandom } from './stats';

export interface TrainingSet {
  /** Row-major: sample s, feature f at x[s * features + f]. */
  x: Float32Array;
  /** Class of each sample, from 0. */
  y: Uint8Array;
  /** Which click each sample came from. Samples from one click are near-copies, so they stay together. */
  group: Int32Array;
  features: number;
  classes: number;
}

export interface Forest {
  trees: Trees;
  features: number;
  classes: number;
  /** Share of the total split quality that each feature provided. */
  importance: number[];
  /** Result on clicks each tree had not seen: confusion[true][predicted], counted in clicks. */
  confusion: number[][];
}

/**
 * Every tree in flat lists of whole numbers. Processor cores and graphics cards round decimals differently, but they
 * all count whole numbers alike, so every computer draws the same map from the same examples.
 */
export interface Trees {
  /**
   * Four numbers per node: the feature it looks at, its threshold (see inOrder), 1 if it splits or 0 if it is a leaf,
   * and how far the right branch lies beyond the left one. The left branch is always the next node.
   */
  nodes: Int32Array;
  /** What each node gives each class, in steps of 1 / VOTE. */
  votes: Uint32Array;
  /** First node of each tree. */
  roots: Int32Array;
  features: number;
  classes: number;
}

/** A tree's whole vote. The votes of 500 trees still fit in the 24 bits below a label. */
const VOTE = 2 ** 15;

/** Decimals as whole numbers that sort the same way, changed in place. */
function inOrder(x: Float32Array<ArrayBuffer>): Int32Array<ArrayBuffer> {
  const bits = new Int32Array(x.buffer, x.byteOffset, x.length);
  for (let i = 0; i < x.length; i++) {
    x[i] += 0; // Turns -0 into 0, which must not sort apart.
    const b = bits[i];
    bits[i] = b ^ ((b >> 31) & 0x7fffffff);
  }
  return bits;
}

/** What some of the trees learnt. */
export interface Lesson {
  trees: Trees;
  /** Split quality from each feature, one row per tree. Adding them up in the order of the trees always rounds alike. */
  importance: Float64Array;
  /** Votes for each class at each click, from the trees that had not seen it. */
  unseen: Float64Array;
}

/** Random forest (Breiman 2001). Whole clicks are drawn for each tree, so the check on unseen clicks is fair. */
export function trainForest(t: TrainingSet, options: { trees?: number; seed?: number; onProgress?: (p: number) => void } = {}): Forest {
  const { trees: count = 100, seed = 11, onProgress } = options;
  const lessons: Lesson[] = [];
  for (let k = 0; k < count; k += 10) {
    lessons.push(growTrees(t, k, Math.min(count, k + 10), seed));
    onProgress?.(Math.min(1, (k + 10) / count));
  }
  return joinLessons(t, lessons);
}

/** Grows the trees numbered from "from" up to but not including "to". Each has its own random numbers, so any core can grow it. */
export function growTrees(t: TrainingSet, from: number, to: number, seed = 11): Lesson {
  const n = t.y.length;
  const byClass: number[][] = Array.from({ length: t.classes }, () => []);
  const members = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const g = t.group[i];
    if (!members.has(g)) {
      members.set(g, []);
      byClass[t.y[i]].push(g);
    }
    members.get(g)!.push(i);
  }
  const clicks = [...members];
  const mtry = Math.max(1, Math.round(Math.sqrt(t.features)));
  const importance = new Float64Array((to - from) * t.features);
  const unseen = new Float64Array(clicks.length * t.classes);
  const grown: Tree[] = [];
  for (let k = from; k < to; k++) {
    const random = seededRandom(seed + k * 7919);
    const used = new Set<number>();
    const rows: number[] = [];
    for (const groups of byClass) {
      for (let i = 0; i < groups.length; i++) {
        const g = groups[Math.floor(random() * groups.length)];
        used.add(g);
        rows.push(...members.get(g)!);
      }
    }
    const tree = growTree(t, rows, mtry, random, importance.subarray((k - from) * t.features, (k - from + 1) * t.features));
    grown.push(tree);
    clicks.forEach(([g, list], at) => {
      if (used.has(g)) return;
      for (const s of list) {
        const leaf = findLeaf(tree, t.x, s * t.features);
        for (let c = 0; c < t.classes; c++) unseen[at * t.classes + c] += tree.votes[leaf * t.classes + c];
      }
    });
  }
  return { trees: joinTrees(grown.map((g) => ({ nodes: Int32Array.from(g.nodes), votes: Uint32Array.from(g.votes), roots: Int32Array.of(0), features: t.features, classes: t.classes }))), importance, unseen };
}

export function joinLessons(t: TrainingSet, lessons: Lesson[]): Forest {
  const importance = new Float64Array(t.features);
  for (const l of lessons) for (let i = 0; i < l.importance.length; i++) importance[i % t.features] += l.importance[i];
  const total = importance.reduce((a, b) => a + b, 0) || 1;
  const classOf = new Map<number, number>();
  t.group.forEach((g, i) => classOf.has(g) || classOf.set(g, t.y[i]));
  const confusion = Array.from({ length: t.classes }, () => new Array<number>(t.classes).fill(0));
  [...classOf.values()].forEach((c, at) => {
    const v = new Float64Array(t.classes);
    for (const l of lessons) for (let k = 0; k < t.classes; k++) v[k] += l.unseen[at * t.classes + k];
    // A click that every tree had seen cannot be tested.
    if (v.some((x) => x > 0)) confusion[c][argMax(v)]++;
  });
  return { trees: joinTrees(lessons.map((l) => l.trees)), features: t.features, classes: t.classes, importance: Array.from(importance, (x) => x / total), confusion };
}

function joinTrees(all: Trees[]): Trees {
  const nodes = new Int32Array(all.reduce((a, t) => a + t.nodes.length, 0));
  const votes = new Uint32Array(all.reduce((a, t) => a + t.votes.length, 0));
  const roots: number[] = [];
  let at = 0;
  for (const t of all) {
    nodes.set(t.nodes, at * 4);
    votes.set(t.votes, at * t.classes);
    for (const r of t.roots) roots.push(r + at);
    at += t.nodes.length / 4;
  }
  return { nodes, votes, roots: Int32Array.from(roots), features: all[0].features, classes: all[0].classes };
}

/** One tree while it grows. The first two lists are laid out as in Trees. */
interface Tree {
  nodes: number[];
  votes: number[];
  threshold: number[];
}

function argMax(v: ArrayLike<number>): number {
  let best = 0;
  for (let i = 1; i < v.length; i++) if (v[i] > v[best]) best = i;
  return best;
}

function findLeaf({ nodes, threshold }: Tree, x: ArrayLike<number>, offset: number): number {
  let node = 0;
  while (nodes[node * 4 + 2]) node += x[offset + nodes[node * 4]] <= threshold[node] ? 1 : 1 + nodes[node * 4 + 3];
  return node;
}

function growTree(t: TrainingSet, rows: number[], mtry: number, random: () => number, importance: Float64Array): Tree {
  const nodes: number[] = [];
  const threshold: number[] = [];
  const votes: number[] = [];
  const C = t.classes;

  const build = (list: number[], depth: number): number => {
    const id = threshold.length;
    nodes.push(0, 0, 0, 0);
    threshold.push(0);
    const counts = new Float64Array(C);
    for (const r of list) counts[t.y[r]]++;
    for (let c = 0; c < C; c++) votes.push(Math.round((counts[c] / list.length) * VOTE));
    let squares = 0;
    for (let c = 0; c < C; c++) squares += counts[c] * counts[c];
    const impurity = list.length - squares / list.length;
    if (impurity < 1e-9 || list.length < 4 || depth > 24) return id;

    const pool = Array.from({ length: t.features }, (_, i) => i);
    let bestGain = 1e-9;
    let bestF = -1;
    let bestT = 0;
    for (let tried = 0; tried < t.features; tried++) {
      // Look at mtry features, and keep going only if none of them could split the node.
      if (tried >= mtry && bestF >= 0) break;
      const pick = tried + Math.floor(random() * (t.features - tried));
      [pool[tried], pool[pick]] = [pool[pick], pool[tried]];
      const f = pool[tried];
      const sorted = list.slice().sort((a, b) => t.x[a * t.features + f] - t.x[b * t.features + f]);
      const lc = new Float64Array(C);
      const rc = counts.slice();
      let ls = 0;
      let rs = squares;
      for (let i = 0; i < sorted.length - 1; i++) {
        const c = t.y[sorted[i]];
        ls += 2 * lc[c] + 1;
        rs += -2 * rc[c] + 1;
        lc[c]++;
        rc[c]--;
        const a = t.x[sorted[i] * t.features + f];
        const b = t.x[sorted[i + 1] * t.features + f];
        if (a === b) continue;
        const nl = i + 1;
        const nr = sorted.length - nl;
        const gain = impurity - (nl - ls / nl) - (nr - rs / nr);
        if (gain > bestGain) {
          bestGain = gain;
          bestF = f;
          bestT = (a + b) / 2;
          // Rounding to 32 bits must not push the threshold onto the larger value.
          if (Math.fround(bestT) >= b) bestT = a;
        }
      }
    }
    if (bestF < 0) return id;
    importance[bestF] += bestGain;
    bestT = Math.fround(bestT);
    const l: number[] = [];
    const r: number[] = [];
    for (const s of list) (t.x[s * t.features + bestF] <= bestT ? l : r).push(s);
    if (l.length === 0 || r.length === 0) return id;
    threshold[id] = bestT;
    build(l, depth + 1);
    const right = build(r, depth + 1);
    nodes.splice(id * 4, 4, bestF, inOrder(Float32Array.of(bestT))[0], 1, right - id - 1);
    return id;
  };
  build(rows, 0);
  return { nodes, votes, threshold };
}

/** Pixels handled together, few enough for their values to stay in the processor's fast memory. */
const TOGETHER = 2048;

/** The features of the pixels that have data, one pixel after another, ready for the trees. "at" says where each came from. */
export function packPixels(bands: Float32Array[], mask: Uint8Array): { x: Int32Array<ArrayBuffer>; at: Int32Array } {
  const at = new Int32Array(mask.length);
  let count = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) at[count++] = i;
  const F = bands.length;
  const x = new Float32Array(count * F);
  for (let from = 0; from < count; from += TOGETHER) {
    const to = Math.min(count, from + TOGETHER);
    for (let f = 0; f < F; f++) {
      const b = bands[f];
      for (let k = from, o = from * F + f; k < to; k++, o += F) x[o] = b[at[k]];
    }
  }
  return { x: inOrder(x), at: at.subarray(0, count) };
}

/** The winning class of each packed pixel, from 0, in the top 8 bits, and the votes it won in the 24 below. */
export function countVotes({ nodes, votes, roots, features: F, classes: C }: Trees, x: Int32Array): Uint32Array {
  const count = x.length / F;
  const out = new Uint32Array(count);
  const sums = new Uint32Array(TOGETHER * C);
  for (let from = 0; from < count; from += TOGETHER) {
    const m = Math.min(TOGETHER, count - from);
    sums.fill(0);
    for (const root of roots) {
      // Four pixels walk down the tree side by side. A processor that guesses which way each will turn is wrong half
      // the time, so the turns are worked out with sums instead of choices: "left" is -1 where the threshold is lower.
      for (let i = 0; i < m; i += 4) {
        const o0 = (from + i) * F;
        const o1 = i + 1 < m ? o0 + F : o0;
        const o2 = i + 2 < m ? o1 + F : o0;
        const o3 = i + 3 < m ? o2 + F : o0;
        let a = root * 4;
        let b = a;
        let c = a;
        let d = a;
        while (nodes[a + 2] | nodes[b + 2] | nodes[c + 2] | nodes[d + 2]) {
          let t = nodes[a + 1];
          let v = x[o0 + nodes[a]];
          a = (a + ((nodes[a + 2] + (nodes[a + 3] & (((t & ~v) | (~(t ^ v) & (t - v))) >> 31))) << 2)) | 0;
          t = nodes[b + 1];
          v = x[o1 + nodes[b]];
          b = (b + ((nodes[b + 2] + (nodes[b + 3] & (((t & ~v) | (~(t ^ v) & (t - v))) >> 31))) << 2)) | 0;
          t = nodes[c + 1];
          v = x[o2 + nodes[c]];
          c = (c + ((nodes[c + 2] + (nodes[c + 3] & (((t & ~v) | (~(t ^ v) & (t - v))) >> 31))) << 2)) | 0;
          t = nodes[d + 1];
          v = x[o3 + nodes[d]];
          d = (d + ((nodes[d + 2] + (nodes[d + 3] & (((t & ~v) | (~(t ^ v) & (t - v))) >> 31))) << 2)) | 0;
        }
        const s = i * C;
        a = (a >> 2) * C;
        b = (b >> 2) * C;
        c = (c >> 2) * C;
        d = (d >> 2) * C;
        for (let k = 0; k < C; k++) {
          sums[s + k] += votes[a + k];
          sums[s + C + k] += votes[b + k];
          sums[s + 2 * C + k] += votes[c + k];
          sums[s + 3 * C + k] += votes[d + k];
        }
      }
    }
    for (let i = 0; i < m; i++) {
      let best = 0;
      for (let k = 1; k < C; k++) if (sums[i * C + k] > sums[i * C + best]) best = k;
      out[from + i] = best * 2 ** 24 + sums[i * C + best];
    }
  }
  return out;
}

export interface Labelled {
  /** From 1. 0 where there is no data. */
  labels: Uint8Array;
  /** 1 where under half of the trees' votes went to the winner. */
  unsure: Uint8Array;
}

/** Puts counted votes back where their pixels came from. */
export function placeVotes(counted: Uint32Array, at: Int32Array, trees: number, out: Labelled): void {
  const half = (trees * VOTE) / 2;
  for (let k = 0; k < at.length; k++) {
    out.labels[at[k]] = (counted[k] >>> 24) + 1;
    out.unsure[at[k]] = (counted[k] & 0xffffff) < half ? 1 : 0;
  }
}

/** Labels every pixel, on one processor core. */
export function applyForest({ trees }: Pick<Forest, 'trees'>, bands: Float32Array[], mask: Uint8Array): Labelled {
  const out = { labels: new Uint8Array(mask.length), unsure: new Uint8Array(mask.length) };
  const { x, at } = packPixels(bands, mask);
  placeVotes(countVotes(trees, x), at, trees.roots.length, out);
  return out;
}

/** Where the examples lie, and how far from them a pixel may be before it counts as unlike them. */
export interface Familiar {
  /** One averaged point per click, on the scaled features. */
  points: Float64Array;
  mean: Float64Array;
  scale: number[];
  /** The distance that is still familiar, squared. */
  limit: number;
}

/**
 * Measures the examples for the area of applicability of Meyer and Pebesma (2021): distance to the nearest example, on
 * scaled features weighted by importance, compared with how far apart the examples themselves are.
 */
export function familiarGround(t: TrainingSet, importance: number[]): Familiar {
  const F = t.features;
  // One averaged point per click.
  const sums = new Map<number, { v: Float64Array; n: number }>();
  for (let i = 0; i < t.y.length; i++) {
    const e = sums.get(t.group[i]) ?? { v: new Float64Array(F), n: 0 };
    for (let f = 0; f < F; f++) e.v[f] += t.x[i * F + f];
    e.n++;
    sums.set(t.group[i], e);
  }
  const clicks = [...sums.values()].map((e) => e.v.map((x) => x / e.n));
  const m = clicks.length;
  const mean = new Float64Array(F);
  const sd = new Float64Array(F);
  for (const c of clicks) for (let f = 0; f < F; f++) mean[f] += c[f] / m;
  for (const c of clicks) for (let f = 0; f < F; f++) sd[f] += (c[f] - mean[f]) ** 2 / m;
  const scale = Array.from(sd, (s, f) => (s > 0 ? importance[f] / Math.sqrt(s) : 0));
  const pts = new Float64Array(m * F);
  clicks.forEach((c, i) => {
    for (let f = 0; f < F; f++) pts[i * F + f] = (c[f] - mean[f]) * scale[f];
  });
  const between = (a: number, b: number): number => {
    let s = 0;
    for (let f = 0; f < F; f++) s += (pts[a * F + f] - pts[b * F + f]) ** 2;
    return Math.sqrt(s);
  };
  let sum = 0;
  let pairs = 0;
  const nearest: number[] = [];
  for (let a = 0; a < m; a++) {
    let near = Infinity;
    for (let b = 0; b < m; b++) {
      if (a === b) continue;
      const q = between(a, b);
      sum += q;
      pairs++;
      near = Math.min(near, q);
    }
    nearest.push(near);
  }
  const typical = pairs ? sum / pairs : 1;
  const own = nearest.map((x) => x / typical).sort((a, b) => a - b);
  const q = (p: number): number => {
    const pos = p * (own.length - 1);
    const i = Math.floor(pos);
    return own[i] + (own[Math.min(own.length - 1, i + 1)] - own[i]) * (pos - i);
  };
  const fence = q(0.75) + 1.5 * (q(0.75) - q(0.25));
  const threshold = Math.max(...own.filter((x) => x <= fence));
  return { points: pts, mean, scale, limit: (threshold * typical) ** 2 };
}

/** Marks pixels unlike anything in the examples. */
export function unlikeExamples({ points: pts, mean, scale, limit }: Familiar, bands: Float32Array[], mask: Uint8Array): Uint8Array {
  const F = scale.length;
  const m = pts.length / F;
  const n = mask.length;
  const unlike = new Uint8Array(n);
  const v = new Float64Array(F);
  let last = 0;
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    for (let f = 0; f < F; f++) v[f] = (bands[f][i] - mean[f]) * scale[f];
    // Any example within the limit settles it; neighbours usually share one, so try the last match first.
    let ok = false;
    for (let k = 0; k < m; k++) {
      const p = k === 0 ? last : k <= last ? k - 1 : k;
      let s = 0;
      for (let f = 0; f < F && s <= limit; f++) s += (v[f] - pts[p * F + f]) ** 2;
      if (s <= limit) {
        ok = true;
        last = p;
        break;
      }
    }
    if (!ok) unlike[i] = 1;
  }
  return unlike;
}
