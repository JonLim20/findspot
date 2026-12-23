import { guessFamily, nameGroups } from './groups';
import { symmetricEigen } from './pca';
import { seededRandom } from './stats';
import type { Band, Units } from './types';

/**
 * Linear spectral unmixing. Most pixels hold more than one kind of ground, and what the satellite sees is close to the
 * average of what lies in them, by area. Given what each pure material reflects, the shares can be worked back.
 */

/** Pixels looked at to find the pure materials. */
const CANDIDATES = 40_000;
const NEIGHBOURS = 60_000;
/** Share of the image that is averaged around each corner. A single extreme pixel is more often a glint or a fault than pure ground. */
const CORNER = 0.01;
const TRIES = 5;

/**
 * Finds the pure materials in the image itself. Seen in their principal components, mixtures lie between the materials
 * they are made of, so the purest pixels are the corners of the cloud of all pixels. N-FINDR (Winter 1999) finds the
 * corners that enclose the most. Here it looks at small even patches, and each corner is then the average of the
 * hundredth of the image that comes closest to it.
 */
export function findPure(bands: Float32Array[], mask: Uint8Array, width: number, count: number, seed = 7): number[][] {
  const random = seededRandom(seed);
  const d = bands.length;
  const height = mask.length / width;
  const patches = evenPatches(bands, mask, width, height, random);
  if (patches.length < count * 3) throw new Error('There are too few pixels with data.');
  const corners = widestCorners(project(patches, count - 1), count, random).map((i) => patches[i]);

  const near = pick(mask, NEIGHBOURS, random);
  const keep = Math.max(5, Math.floor(near.length * CORNER));
  return corners.map((e) => {
    const far = near.map((i) => {
      let sum = 0;
      for (let b = 0; b < d; b++) sum += (bands[b][i] - e[b]) ** 2;
      return sum;
    });
    const order = Array.from(near.keys()).sort((a, b) => far[a] - far[b]).slice(0, keep);
    return bands.map((b) => order.reduce((sum, j) => sum + b[near[j]], 0) / order.length);
  });
}

/** Pixels drawn at random from those with data. */
function pick(mask: Uint8Array, most: number, random: () => number): number[] {
  let n = 0;
  for (let i = 0; i < mask.length; i++) n += mask[i];
  const out: number[] = [];
  let left = Math.min(most, n);
  for (let i = 0; i < mask.length && left; i++) {
    if (!mask[i]) continue;
    if (random() < left / n) {
      out.push(i);
      left--;
    }
    n--;
  }
  return out;
}

/** Averages of three by three pixels, from the more even half of the image. A patch across an edge is a mixture for certain. */
function evenPatches(bands: Float32Array[], mask: Uint8Array, width: number, height: number, random: () => number): number[][] {
  const found: { mean: number[]; rough: number }[] = [];
  for (const i of pick(mask, CANDIDATES * 2, random)) {
    const col = i % width;
    const row = (i - col) / width;
    if (!col || !row || col === width - 1 || row === height - 1) continue;
    let whole = true;
    for (let dy = -1; dy <= 1 && whole; dy++) for (let dx = -1; dx <= 1; dx++) if (!mask[i + dy * width + dx]) whole = false;
    if (!whole) continue;
    let spread = 0;
    let size = 0;
    const mean = bands.map((b) => {
      let sum = 0;
      let sq = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const v = b[i + dy * width + dx];
          sum += v;
          sq += v * v;
        }
      }
      const m = sum / 9;
      spread += Math.max(0, sq / 9 - m * m);
      size += m * m;
      return m;
    });
    found.push({ mean, rough: spread / (size + 1e-9) });
  }
  return found.sort((a, b) => a.rough - b.rough).slice(0, Math.ceil(found.length / 2)).map((f) => f.mean);
}

/** The strongest principal components of a list of points, without putting the bands on a common scale: mixing happens in the light itself. */
function project(points: number[][], keep: number): number[][] {
  const d = points[0].length;
  const mean = points[0].map((_, b) => points.reduce((sum, p) => sum + p[b], 0) / points.length);
  const cov = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  for (const p of points) for (let a = 0; a < d; a++) for (let b = a; b < d; b++) cov[a][b] += ((p[a] - mean[a]) * (p[b] - mean[b])) / points.length;
  for (let a = 0; a < d; a++) for (let b = 0; b < a; b++) cov[a][b] = cov[b][a];
  // The rotation stops at a fixed precision, which has to be small beside the numbers.
  const scale = Math.max(...cov.map((row, b) => row[b])) || 1;
  const { values, vectors } = symmetricEigen(cov.map((row) => row.map((v) => v / scale)));
  const order = values.map((_, i) => i).sort((a, b) => values[b] - values[a]).slice(0, keep);
  return points.map((p) => order.map((c) => p.reduce((sum, v, b) => sum + (v - mean[b]) * vectors[b][c], 0) / Math.sqrt(scale)));
}

/** N-FINDR: swaps one corner at a time for whichever point makes the enclosed volume largest, until none does. */
function widestCorners(points: number[][], count: number, random: () => number): number[] {
  const rows = points.map((p) => [1, ...p]);
  let best: number[] = [];
  let most = -1;
  for (let t = 0; t < TRIES; t++) {
    const chosen = spreadOut(points, count, Math.floor(random() * points.length));
    let volume = Math.abs(determinant(chosen.map((i) => rows[i])));
    for (let sweep = 0, changed = true; changed && sweep < 30; sweep++) {
      changed = false;
      for (let j = 0; j < count; j++) {
        // The volume is linear in the row of corner j, so its weights are found once for all points.
        const others = chosen.map((i) => rows[i]);
        const weights = others[j].map((_, q) => (-1) ** (j + q) * determinant(others.filter((__, r) => r !== j).map((row) => row.filter((___, c) => c !== q))));
        let widest = volume * (1 + 1e-9);
        for (let i = 0; i < rows.length; i++) {
          let v = 0;
          for (let q = 0; q < count; q++) v += rows[i][q] * weights[q];
          if (Math.abs(v) <= widest) continue;
          widest = Math.abs(v);
          chosen[j] = i;
          volume = widest;
          changed = true;
        }
      }
    }
    if (volume > most) {
      most = volume;
      best = chosen;
    }
  }
  return best;
}

/** Points that lie far apart, one after another. A good start saves many swaps. */
function spreadOut(points: number[][], count: number, first: number): number[] {
  const chosen = [first];
  const nearest = new Float64Array(points.length).fill(Infinity);
  while (chosen.length < count) {
    const last = points[chosen.at(-1)!];
    let far = 0;
    for (let i = 0; i < points.length; i++) {
      let sum = 0;
      for (let c = 0; c < last.length; c++) sum += (points[i][c] - last[c]) ** 2;
      if (sum < nearest[i]) nearest[i] = sum;
      if (nearest[i] > nearest[far]) far = i;
    }
    chosen.push(far);
  }
  return chosen;
}

function determinant(input: number[][]): number {
  const m = input.map((r) => r.slice());
  let out = 1;
  for (let c = 0; c < m.length; c++) {
    let p = c;
    for (let r = c + 1; r < m.length; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (!m[p][c]) return 0;
    if (p !== c) {
      [m[p], m[c]] = [m[c], m[p]];
      out = -out;
    }
    out *= m[c][c];
    for (let r = c + 1; r < m.length; r++) {
      const f = m[r][c] / m[c][c];
      for (let q = c; q < m.length; q++) m[r][q] -= f * m[c][q];
    }
  }
  return out;
}

/** A choice of materials, and how to read their shares from a pixel. */
interface Mix {
  parts: number[];
  /** weights[p][b] and base[p]: the share of part p is base[p] plus the sum of each band times its weight. */
  weights: number[][];
  base: number[];
}

/**
 * Every way to choose some of the materials, the largest choices first. Trying them all gives the exact best shares
 * that are not negative and add up to one, and with at most six materials there are only 63 ways.
 */
export function mixesOf(pure: number[][]): Mix[] {
  const k = pure.length;
  const out: Mix[] = [];
  for (let set = 1; set < 1 << k; set++) {
    const parts = pure.flatMap((_, i) => (set & (1 << i) ? [i] : []));
    const first = pure[parts[0]];
    const sides = parts.slice(1).map((i) => pure[i].map((v, b) => v - first[b]));
    // Least squares on the differences from the first material, so that the shares add up to one by themselves.
    const inverse = invert(sides.map((p) => sides.map((q) => p.reduce((sum, v, b) => sum + v * q[b], 0))));
    // Two materials that reflect alike cannot be told apart, so they are never tried together.
    if (!inverse) continue;
    const rest = inverse.map((row) => first.map((_, b) => row.reduce((sum, v, j) => sum + v * sides[j][b], 0)));
    const weights = [first.map((_, b) => -rest.reduce((sum, w) => sum + w[b], 0)), ...rest];
    const base = weights.map((w, p) => (p ? 0 : 1) - w.reduce((sum, v, b) => sum + v * first[b], 0));
    out.push({ parts, weights, base });
  }
  return out.sort((a, b) => b.parts.length - a.parts.length);
}

function invert(m: number[][]): number[][] | null {
  const n = m.length;
  const a = m.map((r, i) => [...r, ...r.map((_, j) => (i === j ? 1 : 0))]);
  const size = Math.max(0, ...m.map((r, i) => r[i]));
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    if (Math.abs(a[p][c]) < size * 1e-10) return null;
    [a[p], a[c]] = [a[c], a[p]];
    const by = a[c][c];
    for (let q = c; q < 2 * n; q++) a[c][q] /= by;
    for (let r = 0; r < n; r++) {
      if (r === c || !a[r][c]) continue;
      const f = a[r][c];
      for (let q = c; q < 2 * n; q++) a[r][q] -= f * a[c][q];
    }
  }
  return a.map((r) => r.slice(n));
}

export interface Unmixed {
  /** One picture for each material: the share of every pixel that it fills, from 0 to 1. */
  shares: Float32Array[];
  /** How far the best mixture still is from what the satellite saw, on average over the bands and in their units. */
  misfit: Float32Array;
}

/** Fully constrained least squares: shares of 0 or more that add up to 1 and come closest to each pixel (Heinz and Chang 2001). */
export function unmix(bands: Float32Array[], mask: Uint8Array, pure: number[][], onProgress?: (p: number) => void): Unmixed {
  const d = bands.length;
  const k = pure.length;
  const mixes = mixesOf(pure);
  const shares = pure.map(() => new Float32Array(mask.length).fill(NaN));
  const misfit = new Float32Array(mask.length).fill(NaN);
  const x = new Float64Array(d);
  const f = new Float64Array(k);
  const best = new Float64Array(k);
  for (let i = 0; i < mask.length; i++) {
    if (i % 200_000 === 0) onProgress?.(i / mask.length);
    if (!mask[i]) continue;
    for (let b = 0; b < d; b++) x[b] = bands[b][i];
    let least = Infinity;
    for (let m = 0; m < mixes.length; m++) {
      const { parts, weights, base } = mixes[m];
      let possible = true;
      for (let p = 0; p < parts.length; p++) {
        const w = weights[p];
        let share = base[p];
        for (let b = 0; b < d; b++) share += w[b] * x[b];
        if (share < -1e-9) {
          possible = false;
          break;
        }
        f[p] = share;
      }
      if (!possible) continue;
      let error = 0;
      for (let b = 0; b < d; b++) {
        let v = x[b];
        for (let p = 0; p < parts.length; p++) v -= f[p] * pure[parts[p]][b];
        error += v * v;
      }
      if (error < least) {
        least = error;
        best.fill(0);
        for (let p = 0; p < parts.length; p++) best[parts[p]] = f[p];
        // With every material in use and no share below nought, nothing can fit better.
        if (parts.length === k) break;
      }
    }
    for (let j = 0; j < k; j++) shares[j][i] = best[j];
    misfit[i] = Math.sqrt(least / d);
  }
  return { shares, misfit };
}

const GROUND = ['wet', 'thin', 'bare', 'bright'];
/** From the darkest ground to the palest. The hues change too, because shades of one brown turn to mud when they are blended. */
const GROUND_COLOURS = ['#43305f', '#8a3a2c', '#cf5f2e', '#e39a3c', '#ecc65a', '#f7ecc3'];
const PLANT_COLOURS = ['#0f4f2c', '#2f8a45', '#7dbb4e', '#cbe58a'];
/** Shares a row of colours out evenly, from its first to its last. */
const along = (colours: string[], at: number, last: number): string => colours[last ? Math.floor((at / last) * (colours.length - 1)) : 0];

/**
 * Names and colours for pure materials that were found in the image. When several kinds of ground would share a
 * guess, their brightness says more, because the corners of a mixture are often the darkest and the palest ground. Every
 * pixel with some shade in it takes a share of the darkest material, so that one is never called water alone.
 */
export function nameMaterials(pure: number[][], bands: Pick<Band, 'key'>[], units: Units): { name: string; color: string; order: number }[] {
  const families = pure.map((p) => guessFamily(p, bands, units));
  const named = nameGroups(pure, bands, units).map((n, i) => ({ name: n.guessed ? n.name.replace('Open water', 'Water or shade') : `Material ${i + 1}`, color: n.color, order: n.order }));
  const light = (i: number): number => pure[i].reduce((a, b) => a + b, 0);
  const among = (kinds: string[]): number[] => families.flatMap((f, i) => (f && kinds.includes(f) ? [i] : [])).sort((a, b) => light(a) - light(b));
  const plants = among(['dense', 'some']);
  if (new Set(plants.map((i) => families[i])).size < plants.length) plants.forEach((i, k) => (named[i].color = along(PLANT_COLOURS, k, plants.length - 1)));
  const ground = among(GROUND);
  if (new Set(ground.map((i) => families[i])).size === ground.length) return named;
  const last = ground.length - 1;
  ground.forEach((i, k) => {
    const name = k === 0 ? 'Dark ground' : k === last ? 'Pale ground' : last > 2 ? `Medium ground ${k}` : 'Medium ground';
    named[i] = { name: `${name}?`, color: along(GROUND_COLOURS, k, last), order: 400 + k };
  });
  return named;
}
