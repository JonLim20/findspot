import { meanAndSd } from './stats';

export interface PcaResult {
  components: Float32Array[];
  /** Share of the image's variation held by each returned component. */
  explained: number[];
  /** loadings[c][b]: how much band b contributes to component c. */
  loadings: number[][];
}

/** Principal components of standardised bands. */
export function pca(bands: Float32Array[], mask: Uint8Array, keep = 3): PcaResult {
  const d = bands.length;
  const n = mask.length;
  const stats = bands.map((b) => meanAndSd(b, mask));
  const cov = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  const step = Math.max(1, Math.floor(n / 200_000));
  let count = 0;
  const v = new Float64Array(d);
  for (let i = 0; i < n; i += step) {
    if (!mask[i]) continue;
    count++;
    for (let b = 0; b < d; b++) v[b] = (bands[b][i] - stats[b].mean) / stats[b].sd;
    for (let a = 0; a < d; a++) for (let b = a; b < d; b++) cov[a][b] += v[a] * v[b];
  }
  if (count < 2) throw new Error('There are too few pixels with data.');
  for (let a = 0; a < d; a++) for (let b = a; b < d; b++) cov[b][a] = cov[a][b] = cov[a][b] / count;

  const { values, vectors } = symmetricEigen(cov);
  const order = values.map((_, i) => i).sort((a, b) => values[b] - values[a]);
  const total = values.reduce((s, x) => s + Math.max(0, x), 0);
  const m = Math.min(keep, d);
  const loadings: number[][] = [];
  const explained: number[] = [];
  const components: Float32Array[] = [];
  for (let c = 0; c < m; c++) {
    let w = vectors.map((row) => row[order[c]]);
    // The sign of a component is arbitrary; make the total positive so repeat runs look alike.
    if (w.reduce((s, x) => s + x, 0) < 0) w = w.map((x) => -x);
    loadings.push(w);
    explained.push(Math.max(0, values[order[c]]) / total);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (!mask[i]) {
        out[i] = NaN;
        continue;
      }
      let s = 0;
      for (let b = 0; b < d; b++) s += w[b] * ((bands[b][i] - stats[b].mean) / stats[b].sd);
      out[i] = s;
    }
    components.push(out);
  }
  return { components, explained, loadings };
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
