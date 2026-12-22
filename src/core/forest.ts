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
  trees: Tree[];
  features: number;
  classes: number;
  /** Share of the total split quality that each feature provided. */
  importance: number[];
  /** Result on clicks each tree had not seen: confusion[true][predicted], counted in clicks. */
  confusion: number[][];
}

interface Tree {
  feature: Int16Array;
  threshold: Float32Array;
  left: Int32Array;
  right: Int32Array;
  /** Class shares at each leaf, classes values per node. */
  share: Float32Array;
}

/** Random forest (Breiman 2001). Whole clicks are drawn for each tree, so the check on unseen clicks is fair. */
export function trainForest(
  t: TrainingSet,
  options: { trees?: number; seed?: number; onProgress?: (p: number) => void } = {},
): Forest {
  const { trees: count = 100, seed = 11, onProgress } = options;
  const random = seededRandom(seed);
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
  const mtry = Math.max(1, Math.round(Math.sqrt(t.features)));
  const importance = new Float64Array(t.features);
  const votes = new Map<number, Float64Array>();
  const trees: Tree[] = [];

  for (let k = 0; k < count; k++) {
    const used = new Set<number>();
    const rows: number[] = [];
    for (const groups of byClass) {
      for (let i = 0; i < groups.length; i++) {
        const g = groups[Math.floor(random() * groups.length)];
        used.add(g);
        rows.push(...members.get(g)!);
      }
    }
    const tree = growTree(t, rows, mtry, random, importance);
    trees.push(tree);
    for (const [g, list] of members) {
      if (used.has(g)) continue;
      const v = votes.get(g) ?? new Float64Array(t.classes);
      for (const s of list) {
        const leaf = findLeaf(tree, t.x, s * t.features);
        for (let c = 0; c < t.classes; c++) v[c] += tree.share[leaf * t.classes + c];
      }
      votes.set(g, v);
    }
    if (k % 10 === 9) onProgress?.((k + 1) / count);
  }

  const confusion = Array.from({ length: t.classes }, () => new Array<number>(t.classes).fill(0));
  for (const [g, v] of votes) confusion[t.y[members.get(g)![0]]][argMax(v)]++;
  const total = importance.reduce((a, b) => a + b, 0) || 1;
  return { trees, features: t.features, classes: t.classes, importance: Array.from(importance, (x) => x / total), confusion };
}

function argMax(v: ArrayLike<number>): number {
  let best = 0;
  for (let i = 1; i < v.length; i++) if (v[i] > v[best]) best = i;
  return best;
}

function findLeaf(tree: Tree, x: ArrayLike<number>, offset: number): number {
  let node = 0;
  while (tree.feature[node] >= 0) node = x[offset + tree.feature[node]] <= tree.threshold[node] ? tree.left[node] : tree.right[node];
  return node;
}

function growTree(t: TrainingSet, rows: number[], mtry: number, random: () => number, importance: Float64Array): Tree {
  const feature: number[] = [];
  const threshold: number[] = [];
  const left: number[] = [];
  const right: number[] = [];
  const share: number[] = [];
  const C = t.classes;

  const build = (list: number[], depth: number): number => {
    const id = feature.length;
    feature.push(-1);
    threshold.push(0);
    left.push(0);
    right.push(0);
    const counts = new Float64Array(C);
    for (const r of list) counts[t.y[r]]++;
    for (let c = 0; c < C; c++) share.push(counts[c] / list.length);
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
    const l: number[] = [];
    const r: number[] = [];
    for (const s of list) (t.x[s * t.features + bestF] <= Math.fround(bestT) ? l : r).push(s);
    if (l.length === 0 || r.length === 0) return id;
    feature[id] = bestF;
    threshold[id] = bestT;
    left[id] = build(l, depth + 1);
    right[id] = build(r, depth + 1);
    return id;
  };
  build(rows, 0);
  return {
    feature: Int16Array.from(feature),
    threshold: Float32Array.from(threshold),
    left: Int32Array.from(left),
    right: Int32Array.from(right),
    share: Float32Array.from(share),
  };
}

/** Labels every pixel from 1, and records what share of the trees agreed. */
export function applyForest(
  forest: Forest,
  bands: Float32Array[],
  mask: Uint8Array,
  onProgress?: (p: number) => void,
): { labels: Uint8Array; agreement: Float32Array } {
  const n = mask.length;
  const labels = new Uint8Array(n);
  const agreement = new Float32Array(n).fill(NaN);
  const x = new Float32Array(forest.features);
  const C = forest.classes;
  const v = new Float64Array(C);
  const report = Math.max(1, Math.floor(n / 20));
  for (let i = 0; i < n; i++) {
    if (i % report === 0) onProgress?.(i / n);
    if (!mask[i]) continue;
    for (let f = 0; f < forest.features; f++) x[f] = bands[f][i];
    v.fill(0);
    for (const tree of forest.trees) {
      const leaf = findLeaf(tree, x, 0) * C;
      for (let c = 0; c < C; c++) v[c] += tree.share[leaf + c];
    }
    const best = argMax(v);
    labels[i] = best + 1;
    agreement[i] = v[best] / forest.trees.length;
  }
  return { labels, agreement };
}

/**
 * Marks pixels unlike anything in the examples, following the area of applicability of Meyer and Pebesma (2021):
 * distance to the nearest example, on scaled features weighted by importance, compared with how far apart the
 * examples themselves are.
 */
export function unlikeExamples(
  t: TrainingSet,
  importance: number[],
  bands: Float32Array[],
  mask: Uint8Array,
  onProgress?: (p: number) => void,
): { unlike: Uint8Array; threshold: number } {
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
  const limit = (threshold * typical) ** 2;

  const n = mask.length;
  const unlike = new Uint8Array(n);
  const v = new Float64Array(F);
  const report = Math.max(1, Math.floor(n / 20));
  let last = 0;
  for (let i = 0; i < n; i++) {
    if (i % report === 0) onProgress?.(i / n);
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
  return { unlike, threshold };
}
