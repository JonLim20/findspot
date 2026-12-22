import { meanAndSd, seededRandom } from './stats';

export interface KMeansResult {
  /** 0 where there is no data, otherwise 1 to k. */
  labels: Uint8Array;
  /** Average band values of each group, in the original units. */
  centres: number[][];
  counts: number[];
}

/**
 * K-means with k-means++ starts. Learns the centres on a sample, then assigns every pixel. Bands are put on a
 * common scale first so that a bright band does not outvote the others.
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
  const c = best!;

  const labels = new Uint8Array(n);
  const counts = new Array<number>(k).fill(0);
  const v = new Float64Array(d);
  const report = Math.ceil(n / 10);
  for (let i = 0; i < n; i++) {
    if (i % report === 0) onProgress?.(0.5 + (i / n) * 0.5);
    if (!mask[i]) continue;
    for (let b = 0; b < d; b++) v[b] = (bands[b][i] - stats[b].mean) / stats[b].sd;
    let near = 0;
    let nearD = Infinity;
    for (let g = 0; g < k; g++) {
      let dist = 0;
      for (let b = 0; b < d; b++) {
        const t = v[b] - c[g * d + b];
        dist += t * t;
      }
      if (dist < nearD) {
        nearD = dist;
        near = g;
      }
    }
    labels[i] = near + 1;
    counts[near]++;
  }
  const centres = Array.from({ length: k }, (_, g) => bands.map((_b, b) => c[g * d + b] * stats[b].sd + stats[b].mean));
  return { labels, centres, counts };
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
