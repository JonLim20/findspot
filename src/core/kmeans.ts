import { symmetricEigen } from './pca';
import { meanAndSd, seededRandom } from './stats';

/** All it takes to sort other pixels into the same groups. */
export interface Sorting {
  /** The scale that each band was put on. */
  mean: Float64Array;
  sd: Float64Array;
  /** Row c holds how much of each scaled band goes into direction c (see evenOut). */
  turn: Float64Array;
  /** The middle of each group along those directions, one group after another. */
  centres: Float64Array;
}

export interface KMeansResult {
  /** 0 where there is no data, otherwise 1 to k. */
  labels: Uint8Array;
  /** Average band values of each group, in the original units. */
  centres: number[][];
  counts: number[];
  sorting: Sorting;
}

/**
 * K-means with k-means++ starts. Learns the centres on a sample, then assigns every pixel. Bands are put on a
 * common scale first so that a bright band does not outvote the others, and bands that repeat each other are held back
 * so that they do not outvote the rest together (see evenOut).
 */
export function kmeans(
  bands: Float32Array[],
  mask: Uint8Array,
  k: number,
  options: { seed?: number; sample?: number; restarts?: number; onProgress?: (p: number) => void } = {},
): KMeansResult {
  const { seed = 7, sample = 20_000, restarts = 4, onProgress } = options;
  const d = bands.length;
  const n = mask.length;
  const random = seededRandom(seed);
  const stats = bands.map((b) => meanAndSd(b, mask));

  const valid: number[] = [];
  for (let i = 0; i < n; i++) if (mask[i]) valid.push(i);
  if (valid.length < k) throw new Error('There are too few pixels with data to sort into groups.');
  const m = Math.min(sample, valid.length);
  const pts = new Float64Array(m * d);
  for (let s = 0; s < m; s++) {
    // One pick from each equal slice of the image keeps the sample evenly spread.
    const i = valid[Math.floor(((s + random()) * valid.length) / m)];
    for (let b = 0; b < d; b++) pts[s * d + b] = (bands[b][i] - stats[b].mean) / stats[b].sd;
  }
  const turn = evenOut(pts, m, d);
  const v = new Float64Array(d);
  for (let s = 0; s < m; s++) {
    for (let b = 0; b < d; b++) v[b] = pts[s * d + b];
    turnBy(turn, v, pts, s * d);
  }

  let best: Float64Array | null = null;
  let bestCost = Infinity;
  for (let r = 0; r < restarts; r++) {
    const { centres, cost } = lloyd(pts, m, d, k, random);
    if (cost < bestCost) {
      bestCost = cost;
      best = centres;
    }
    onProgress?.(((r + 1) / restarts) * 0.5);
  }
  const sorting: Sorting = { mean: Float64Array.from(stats, (x) => x.mean), sd: Float64Array.from(stats, (x) => x.sd), turn, centres: best! };
  return { ...sortInto(sorting, bands, mask, (p) => onProgress?.(0.5 + p * 0.5)), sorting };
}

/** Gives every pixel to the nearest group. */
export function sortInto({ mean, sd, turn, centres: c }: Sorting, bands: Float32Array[], mask: Uint8Array, onProgress?: (p: number) => void): Omit<KMeansResult, 'sorting'> {
  const d = bands.length;
  const n = mask.length;
  const k = c.length / d;
  const labels = new Uint8Array(n);
  const counts = new Array<number>(k).fill(0);
  const sums = new Float64Array(k * d);
  const v = new Float64Array(d);
  const at = new Float64Array(d);
  const report = Math.ceil(n / 10);
  for (let i = 0; i < n; i++) {
    if (i % report === 0) onProgress?.(i / n);
    if (!mask[i]) continue;
    for (let b = 0; b < d; b++) v[b] = (bands[b][i] - mean[b]) / sd[b];
    turnBy(turn, v, at, 0);
    let near = 0;
    let nearD = Infinity;
    for (let g = 0; g < k; g++) {
      let dist = 0;
      for (let b = 0; b < d; b++) {
        const t = at[b] - c[g * d + b];
        dist += t * t;
      }
      if (dist < nearD) {
        nearD = dist;
        near = g;
      }
    }
    labels[i] = near + 1;
    counts[near]++;
    for (let b = 0; b < d; b++) sums[near * d + b] += bands[b][i];
  }
  // A group without a single pixel here has no average of its own. No pixel carries its number.
  const centres = Array.from({ length: k }, (_, g) => bands.map((_b, b) => (counts[g] ? sums[g * d + b] / counts[g] : mean[b])));
  return { labels, centres, counts };
}

/** Below this, what is left of a pattern is rounding, as when a file holds the same band twice. */
const NOTHING = 1e-9;

/**
 * Turns pixels so that each direction is a pattern of its own (a principal component), and gives every pattern the
 * square root of its usual spread. Six kinds of visible light mostly say the same thing: how bright a place is. Counted
 * one by one they drown out the infrared, and the groups come out as steps of brightness. Giving every pattern the same
 * spread would go too far the other way and let noise in. In our tests on a PlanetScope scene and seven Sentinel-2
 * pictures, halfway was better than either end.
 */
function evenOut(pts: Float64Array, m: number, d: number): Float64Array {
  const cov = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  const mean = new Float64Array(d);
  for (let s = 0; s < m; s++) for (let b = 0; b < d; b++) mean[b] += pts[s * d + b] / m;
  for (let s = 0; s < m; s++) for (let a = 0; a < d; a++) for (let b = a; b < d; b++) cov[a][b] += ((pts[s * d + a] - mean[a]) * (pts[s * d + b] - mean[b])) / m;
  for (let a = 0; a < d; a++) for (let b = 0; b < a; b++) cov[a][b] = cov[b][a];
  const { values, vectors } = symmetricEigen(cov);
  const turn = new Float64Array(d * d);
  values.forEach((v, c) => {
    if (v > NOTHING) for (let b = 0; b < d; b++) turn[c * d + b] = vectors[b][c] / Math.sqrt(Math.sqrt(v));
  });
  return turn;
}

function turnBy(turn: Float64Array, from: Float64Array, to: Float64Array, at: number): void {
  const d = from.length;
  for (let c = 0; c < d; c++) {
    let t = 0;
    for (let b = 0; b < d; b++) t += turn[c * d + b] * from[b];
    to[at + c] = t;
  }
}

function lloyd(pts: Float64Array, m: number, d: number, k: number, random: () => number): { centres: Float64Array; cost: number } {
  const centres = new Float64Array(k * d);
  const dist = (p: number, g: number): number => {
    let s = 0;
    for (let b = 0; b < d; b++) {
      const t = pts[p * d + b] - centres[g * d + b];
      s += t * t;
    }
    return s;
  };
  const copy = (p: number, g: number): void => {
    for (let b = 0; b < d; b++) centres[g * d + b] = pts[p * d + b];
  };
  copy(Math.floor(random() * m), 0);
  const nearest = new Float64Array(m).fill(Infinity);
  for (let g = 1; g < k; g++) {
    let total = 0;
    for (let p = 0; p < m; p++) {
      nearest[p] = Math.min(nearest[p], dist(p, g - 1));
      total += nearest[p];
    }
    let t = random() * total;
    let pick = m - 1;
    for (let p = 0; p < m; p++) {
      t -= nearest[p];
      if (t <= 0) {
        pick = p;
        break;
      }
    }
    copy(pick, g);
  }
  const own = new Int32Array(m).fill(-1);
  let cost = Infinity;
  for (let iter = 0; iter < 60; iter++) {
    let moved = 0;
    cost = 0;
    const sums = new Float64Array(k * d);
    const counts = new Int32Array(k);
    for (let p = 0; p < m; p++) {
      let near = 0;
      let nearD = Infinity;
      for (let g = 0; g < k; g++) {
        const q = dist(p, g);
        if (q < nearD) {
          nearD = q;
          near = g;
        }
      }
      if (own[p] !== near) {
        own[p] = near;
        moved++;
      }
      cost += nearD;
      counts[near]++;
      for (let b = 0; b < d; b++) sums[near * d + b] += pts[p * d + b];
    }
    for (let g = 0; g < k; g++) {
      if (counts[g] === 0) copy(Math.floor(random() * m), g);
      else for (let b = 0; b < d; b++) centres[g * d + b] = sums[g * d + b] / counts[g];
    }
    if (moved < m * 0.0005) break;
  }
  return { centres, cost };
}
