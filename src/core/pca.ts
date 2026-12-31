import { meanAndSd } from './stats';

export interface PcaResult {
  /** Pictures of the first components. */
  components: Float32Array[];
  /** Share of the image's variation held by each component, for all of them. */
  explained: number[];
  /** loadings[c][b]: how much band b contributes to component c, for all of them. */
  loadings: number[][];
  mean: number[];
  sd: number[];
  /**
   * How much of each component's picture is pattern on the ground rather than grain, from 0 to 1: how alike pixels two
   * apart are. Neighbours are no use for this, because resampling makes them alike whatever they show.
   */
  pattern: number[];
}

/** The amounts that make components out of bands, for making the same ones from another image. */
export type Patterns = Pick<PcaResult, 'loadings' | 'mean' | 'sd'>;

/** Distance between the pixels that are compared to tell pattern from grain. */
const APART = 2;

/** Principal components of standardised bands. Only the first few are painted, because any other can be made later with paintComponent. */
export function pca(bands: Float32Array[], mask: Uint8Array, width: number, keep = 3): PcaResult {
  const d = bands.length;
  const n = mask.length;
  const stats = bands.map((b) => meanAndSd(b, mask));
  const cov = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  const step = Math.max(1, Math.floor(n / 200_000));
  let count = 0;
  const v = new Float64Array(d);
  // The same sums between each pixel and the ones a little to the right and below. Those of a component follow from them.
  const near = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  let pairs = 0;
  const w = new Float64Array(d);
  const pair = (j: number): void => {
    if (!mask[j]) return;
    pairs++;
    for (let b = 0; b < d; b++) w[b] = (bands[b][j] - stats[b].mean) / stats[b].sd;
    for (let a = 0; a < d; a++) for (let b = 0; b < d; b++) near[a][b] += v[a] * w[b];
  };
  for (let i = 0; i < n; i += step) {
    if (!mask[i]) continue;
    count++;
    for (let b = 0; b < d; b++) v[b] = (bands[b][i] - stats[b].mean) / stats[b].sd;
    for (let a = 0; a < d; a++) for (let b = a; b < d; b++) cov[a][b] += v[a] * v[b];
    if ((i % width) + APART < width) pair(i + APART);
    if (i + APART * width < n) pair(i + APART * width);
  }
  if (count < 2) throw new Error('There are too few pixels with data.');
  for (let a = 0; a < d; a++) for (let b = a; b < d; b++) cov[b][a] = cov[a][b] = cov[a][b] / count;

  const { values, vectors } = symmetricEigen(cov);
  const order = values.map((_, i) => i).sort((a, b) => values[b] - values[a]);
  const total = values.reduce((s, x) => s + Math.max(0, x), 0);
  const loadings = order.map((c) => {
    const w = vectors.map((row) => row[c]);
    // The sign of a component is arbitrary; make the total positive so repeat runs look alike.
    return w.reduce((s, x) => s + x, 0) < 0 ? w.map((x) => -x) : w;
  });
  const alike = (w: number[]): number => w.reduce((sum, x, a) => sum + x * near[a].reduce((s, y, b) => s + y * w[b], 0), 0) / (pairs || 1);
  const scale = { mean: stats.map((s) => s.mean), sd: stats.map((s) => s.sd) };
  return {
    components: loadings.slice(0, keep).map((w) => paintComponent(bands, scale, w, (i) => mask[i] === 1)),
    explained: order.map((c) => Math.max(0, values[c]) / total),
    loadings,
    ...scale,
    // A component that holds nothing shows nothing.
    pattern: order.map((c, i) => (values[c] > 1e-9 ? Math.min(1, Math.max(0, alike(loadings[i]) / values[c])) : 0)),
  };
}

/** The picture of one component: the bands, each on its common scale, added up in the amounts that its loadings give. */
export function paintComponent(bands: Float32Array[], { mean, sd }: { mean: number[]; sd: number[] }, loadings: number[], has: (i: number) => boolean): Float32Array {
  const out = new Float32Array(bands[0].length);
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    for (let b = 0; b < bands.length; b++) s += loadings[b] * ((bands[b][i] - mean[b]) / sd[b]);
    out[i] = has(i) ? s : NaN;
  }
  return out;
}

/** Jacobi rotation. vectors[row][column] holds eigenvector `column`. */
export function symmetricEigen(input: number[][]): { values: number[]; vectors: number[][] } {
  const n = input.length;
  const a = input.map((r) => r.slice());
  const v: number[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p][q] ** 2;
    if (off < 1e-18) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-15) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const x = a[k][p];
          const y = a[k][q];
          a[k][p] = c * x - s * y;
          a[k][q] = s * x + c * y;
        }
        for (let k = 0; k < n; k++) {
          const x = a[p][k];
          const y = a[q][k];
          a[p][k] = c * x - s * y;
          a[q][k] = s * x + c * y;
        }
        for (let k = 0; k < n; k++) {
          const x = v[k][p];
          const y = v[k][q];
          v[k][p] = c * x - s * y;
          v[k][q] = s * x + c * y;
        }
      }
    }
  }
  return { values: a.map((r, i) => r[i]), vectors: v };
}
