import { describe, expect, it } from 'vitest';
import { averageOf, matchMaterial, oddClicks, readClick, standsOut } from '../../src/core/material';
import { measureSpread, stepsFrom } from '../../src/core/spread';
import { percentiles, seededRandom } from '../../src/core/stats';
import { findPure, nameMaterials, unmix } from '../../src/core/unmix';
import { besideRing, joinSizes, oddInImage, oddRows, planOdd, reachOf, sayOffset } from '../../src/core/unusual';

const W = 120;
const H = 100;
const N = W * H;
const at = (x: number, y: number): number => y * W + x;

/** Chance that follows the bell curve. */
function bell(seed: number): () => number {
  const random = seededRandom(seed);
  return () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}

/**
 * Three bands of ordinary ground. The first two rise and fall together, as bands do. The slab is within the usual
 * range of either, but it is bright in the one and dark in the other, and no other ground does that.
 */
function ground(slab: { x: number; y: number; size: number } | null, seed = 3): Float32Array[] {
  const z = bell(seed);
  const bands = [0, 1, 2].map(() => new Float32Array(N));
  for (let i = 0; i < N; i++) {
    const light = z();
    bands[0][i] = 10 + light + 0.2 * z();
    bands[1][i] = 20 + 2 * light + 0.4 * z();
    bands[2][i] = 5 + 0.5 * z();
  }
  if (slab) {
    for (let y = slab.y; y < slab.y + slab.size; y++) {
      for (let x = slab.x; x < slab.x + slab.size; x++) {
        bands[0][at(x, y)] = 11 + 0.2 * z();
        bands[1][at(x, y)] = 18.5 + 0.4 * z();
      }
    }
  }
  return bands;
}
const all = new Uint8Array(N).fill(1);
const top = (v: Float32Array): number => v.reduce((best, x, i) => (x > (Number.isNaN(v[best]) ? -Infinity : v[best]) ? i : best), 0);

/** The distance of one place from its ring, worked out in the slowest and plainest way. */
function byHand(bands: Float32Array[], mask: Uint8Array, cx: number, cy: number, size: number, ring: number, floor: number[]): number {
  const half = (size - 1) / 2;
  const inside: number[] = [];
  const around: number[] = [];
  for (let y = Math.max(0, cy - half - 1 - ring); y <= Math.min(H - 1, cy + half + 1 + ring); y++) {
    for (let x = Math.max(0, cx - half - 1 - ring); x <= Math.min(W - 1, cx + half + 1 + ring); x++) {
      if (!mask[at(x, y)]) continue;
      const far = Math.max(Math.abs(x - cx), Math.abs(y - cy));
      if (far <= half) inside.push(at(x, y));
      else if (far > half + 1) around.push(at(x, y));
    }
  }
  const mean = (b: Float32Array, list: number[]): number => list.reduce((s, i) => s + b[i], 0) / list.length;
  const m = bands.map((b) => mean(b, around));
  const c = bands.map((p, i) => bands.map((q, j) => around.reduce((s, k) => s + (p[k] - m[i]) * (q[k] - m[j]), 0) / around.length + (i === j ? floor[i] : 0)));
  const d = bands.map((b, i) => mean(b, inside) - m[i]);
  // Three equations with three unknowns, by Cramer's rule.
  const det = (a: number[][]): number => a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
  const whole = det(c);
  return Math.sqrt(d.reduce((s, v, k) => s + (v * det(c.map((row, i) => row.map((x, j) => (j === k ? d[i] : x))))) / whole, 0));
}

describe('Find unusual', () => {
  const slab = { x: 70, y: 40, size: 3 };
  const bands = ground(slab);
  const whole = (b: Float32Array[], mask: Uint8Array, sizes: number[], ring = 12): Float32Array[] => oddRows(planOdd(b, mask, W, sizes, ring), { bands: b, mask, above: 0, below: 0 });

  it('finds a slab that is not unusual in any single band', () => {
    for (const b of bands.slice(0, 2)) {
      const [low, high] = percentiles(b, [0.05, 0.95]);
      expect(b[at(71, 41)]).toBeGreaterThan(low);
      expect(b[at(71, 41)]).toBeLessThan(high);
    }
    const { values, best } = joinSizes(whole(bands, all, [1, 3, 5, 9]));
    expect(top(values)).toBe(at(71, 41));
    expect(best![at(71, 41)]).toBe(1);
    expect(top(whole(bands, all, [3])[0])).toBe(at(71, 41));
  });

  it('gives the distance that the textbook formula gives', () => {
    const mask = all.slice();
    for (let y = 30; y < 36; y++) for (let x = 20; x < 40; x++) mask[at(x, y)] = 0;
    const { floor } = planOdd(bands, mask, W, [1], 6);
    // A ring always counts as varying a little, but too little to matter.
    floor.forEach((f, b) => expect(f / measureSpread([bands[b]], mask).whiten[0][0] ** -2).toBeLessThan(0.002));
    for (const size of [1, 3, 5]) {
      const [v] = whole(bands, mask, [size], 6);
      // In the open, beside the hole, on the slab, and in a corner of the image.
      for (const [x, y] of [[60, 70], [30, 38], [71, 41], [4, 4], [118, 97]]) expect(v[at(x, y)] / byHand(bands, mask, x, y, size, 6, floor)).toBeCloseTo(1, 4);
      expect(v[at(30, 33)]).toBeNaN();
    }
  });

  it('gives the same answer when the image is cut into strips', () => {
    const sizes = [3, 9];
    const plan = planOdd(bands, all, W, sizes, 12);
    const once = oddRows(plan, { bands, mask: all, above: 0, below: 0 });
    const reach = reachOf(sizes, 12);
    for (const [from, to] of [[0, 33], [33, 66], [66, H]]) {
      const a = Math.max(0, from - reach);
      const b = Math.min(H, to + reach);
      const part = oddRows(plan, { bands: bands.map((x) => x.subarray(a * W, b * W)), mask: all.subarray(a * W, b * W), above: from - a, below: b - to });
      part.forEach((v, k) => v.forEach((x, i) => expect(Object.is(x, once[k][from * W + i]) || Math.abs(x - once[k][from * W + i]) < 1e-4).toBe(true)));
    }
  });

  it('leaves one place in a hundred above 1, at every size', () => {
    const pictures = whole(ground(null), all, [1, 9]);
    const { marks, values } = joinSizes(pictures);
    pictures.forEach((p, k) => expect(p.filter((x) => x / marks[k] > 1).length / p.filter((x) => !Number.isNaN(x)).length).toBeCloseTo(0.01, 3));
    for (const i of [at(60, 50), at(33, 71), at(71, 41)]) expect(values[i]).toBeCloseTo(Math.max(pictures[0][i] / marks[0], pictures[1][i] / marks[1]), 5);
    // In the very corner most of the wide ring lies outside the image, so that nothing is said about it.
    expect(pictures[1][0]).toBeNaN();
  });

  it('compares with the whole image too, where a large rare field stands out', () => {
    const field = ground({ x: 20, y: 20, size: 25 });
    const v = oddInImage(field, all);
    const mean = (inside: boolean): number => {
      const list = [...v].filter((_, i) => inside === (i % W >= 20 && i % W < 45 && i >= 20 * W && i < 45 * W));
      return list.reduce((a, b) => a + b, 0) / list.length;
    };
    expect(mean(true)).toBeGreaterThan(2 * mean(false));
    // The middle of the field is like everything around it, so beside its own ground it is ordinary.
    const [near] = whole(field, all, [1], 5);
    expect(near[at(32, 32)]).toBeLessThan(4);
  });

  it('copes with bands that never change or repeat each other', () => {
    const flat = [bands[0], bands[0].slice(), new Float32Array(N).fill(2)];
    for (const v of whole(flat, all, [1, 3])) expect(v.every((x, i) => Number.isFinite(x) || i % W < 12 || i % W > W - 13)).toBe(true);
    expect(oddInImage(flat, all).every((x) => Number.isFinite(x))).toBe(true);
  });

  it('says how a place differs from the ground beside it', () => {
    const { steps, inside, around } = besideRing(bands[1], () => false, W, H, { col: 71, row: 41 }, 3, 12)!;
    expect(inside).toBeCloseTo(18.5, 0);
    expect(around).toBeCloseTo(20, 0);
    expect(steps).toBeLessThan(0);
    expect(sayOffset([{ label: 'Red', steps: 3 }, { label: 'Near-infrared', steps: -5 }, { label: 'Blue', steps: 0.1 }], true)).toBe('brighter in red, darker in near-infrared');
    expect(sayOffset([{ label: 'Red', steps: 3 }, { label: 'Green', steps: 4 }, { label: 'Blue', steps: 2 }], true)).toBe('brighter in every band');
    expect(sayOffset([{ label: 'VV', steps: -4 }, { label: 'VH', steps: 0 }], false)).toBe('lower in VV');
    expect(sayOffset([{ label: 'Red', steps: 0.2 }], true)).toMatch(/odd mix/);
  });
});

describe('Find material', () => {
  const bands = ground(null);
  const spread = measureSpread(bands, all);
  const target = [12, 17, 6.5];
  /** The image with this share of the material mixed into some of its pixels. */
  const mixed = (share: number): Float32Array[] => bands.map((b, k) => b.map((v, i) => (i < 4000 ? v * (1 - share) + target[k] * share : v)));
  const mean = (v: ArrayLike<number>, from: number, to: number): number => Array.from({ length: to - from }, (_, i) => v[from + i]).reduce((a, b) => a + b, 0) / (to - from);

  it('measures the usual ground so that every direction counts the same', () => {
    const steps = Array.from({ length: N }, (_, i) => stepsFrom(spread, bands.map((b) => b[i])));
    for (let a = 0; a < 3; a++) {
      expect(steps.reduce((s, v) => s + v[a], 0) / N).toBeCloseTo(0, 4);
      for (let b = 0; b < 3; b++) expect(steps.reduce((s, v) => s + v[a] * v[b], 0) / N).toBeCloseTo(a === b ? 1 : 0, 2);
    }
  });

  it('scores a pixel by the share of the material in it', () => {
    for (const share of [0, 0.25, 0.6, 1]) expect(mean(matchMaterial(mixed(share), all, spread, target, 'amount'), 0, 4000)).toBeCloseTo(share, 1);
    const v = matchMaterial(bands, all, spread, target, 'amount');
    // Without any of it, scores wander by one divided by how far the material stands out.
    expect(Math.sqrt(v.reduce((s, x) => s + x * x, 0) / N)).toBeCloseTo(1 / standsOut(spread, target), 2);
  });

  it('knows the kind whatever the amount', () => {
    const probe = [0.1, 1, 3].map((k) => target.map((t, b) => spread.mean[b] + (t - spread.mean[b]) * k));
    const v = matchMaterial([0, 1, 2].map((b) => Float32Array.from(probe, (p) => p[b])), new Uint8Array(3).fill(1), spread, target, 'kind');
    for (const x of v) expect(x).toBeCloseTo(1, 4);
    const other = matchMaterial([0, 1, 2].map((b) => Float32Array.of(2 * spread.mean[b] - target[b])), new Uint8Array(1).fill(1), spread, target, 'kind');
    expect(other[0]).toBeLessThanOrEqual(0);
  });

  it('leaves hidden pixels out of the score and out of a click', () => {
    const mask = all.slice();
    mask[at(5, 5)] = 0;
    expect(matchMaterial(bands, mask, spread, target, 'amount')[at(5, 5)]).toBeNaN();
    const tiny = [Float32Array.of(1, 1, 1, 1, 4, 1, 1, 1, 100)];
    const middle = { col: 1, row: 1 };
    expect(readClick(tiny, () => false, 3, 3, middle, false)).toEqual([4]);
    expect(readClick(tiny, (i) => i === 8, 3, 3, middle, true)![0]).toBeCloseTo(11 / 8, 6);
    expect(readClick(tiny, () => true, 3, 3, middle, true)).toBeNull();
    expect(averageOf([[1, 4], [3, 8]])).toEqual([2, 6]);
  });

  it('notices a click on something else', () => {
    const like = (d: number): number[] => target.map((t) => t + d);
    const clicks = [like(0), like(0.1), like(-0.1), [8, 25, 4], like(0.05)].map((values, id) => ({ id, values }));
    expect(oddClicks(spread, clicks)).toEqual([3]);
    expect(oddClicks(spread, clicks.filter((c) => c.id !== 3))).toEqual([]);
  });
});

describe('Unmix', () => {
  const KEYS = ['blue', 'green', 'red', 'nir', 'swir1'].map((key) => ({ key }) as { key: 'blue' });
  const PLANTS = [0.03, 0.06, 0.04, 0.45, 0.2];
  const SOIL = [0.1, 0.15, 0.22, 0.3, 0.38];
  const WATER = [0.05, 0.04, 0.03, 0.02, 0.01];
  const pure = [PLANTS, SOIL, WATER];
  /** Known shares: a pure patch of each, and mixtures everywhere else, with the grain of a real image. */
  const random = seededRandom(11);
  const z = bell(5);
  const truth = Array.from({ length: N }, (_, i) => {
    const [x, y] = [i % W, Math.floor(i / W)];
    if (y < 12) return [0, 1, 2].map((k) => (Math.floor(x / 40) === k ? 1 : 0));
    const cut = [random(), random()].sort((a, b) => a - b);
    return [cut[0], cut[1] - cut[0], 1 - cut[1]];
  });
  const bands = KEYS.map((_, b) => Float32Array.from(truth, (t) => t.reduce((s, share, k) => s + share * pure[k][b], 0) + 0.002 * z()));

  it('finds the pure materials in the image', () => {
    const found = findPure(bands, all, W, 3);
    for (const p of pure) {
      const near = Math.min(...found.map((f) => Math.max(...f.map((v, b) => Math.abs(v - p[b])))));
      expect(near).toBeLessThan(0.02);
    }
    expect(findPure(bands, all, W, 3)).toEqual(found);
  });

  it('works the shares back, and they add up', () => {
    const { shares, misfit } = unmix(bands, all, pure);
    for (let i = 0; i < N; i += 7) {
      expect(shares[0][i] + shares[1][i] + shares[2][i]).toBeCloseTo(1, 4);
      shares.forEach((s, k) => {
        expect(s[i]).toBeGreaterThanOrEqual(0);
        expect(Math.abs(s[i] - truth[i][k])).toBeLessThan(0.06);
      });
      expect(misfit[i]).toBeLessThan(0.008);
    }
  });

  it('gives the best mixture there is, also outside the corners', () => {
    const odd = [[0.3, 0.3, 0.3, 0.3, 0.3], [0.02, 0.01, 0.01, 0.7, 0.1], [0, 0, 0, 0, 0]];
    const { shares, misfit } = unmix(KEYS.map((_, b) => Float32Array.from(odd, (p) => p[b])), new Uint8Array(3).fill(1), pure);
    odd.forEach((p, i) => {
      let least = Infinity;
      for (let a = 0; a <= 200; a++) for (let b = 0; a + b <= 200; b++) least = Math.min(least, Math.hypot(...p.map((v, k) => v - (PLANTS[k] * a + SOIL[k] * b + WATER[k] * (200 - a - b)) / 200)));
      expect(misfit[i]).toBeLessThanOrEqual(least / Math.sqrt(5) + 1e-6);
      expect(misfit[i]).toBeGreaterThan(least / Math.sqrt(5) - 0.001);
      expect(shares.reduce((s, x) => s + x[i], 0)).toBeCloseTo(1, 5);
    });
    // Something that is no mixture of the three is left unexplained.
    expect(misfit[0]).toBeGreaterThan(0.05);
  });

  it('leaves hidden pixels empty', () => {
    const mask = all.slice();
    mask[50] = 0;
    const { shares, misfit } = unmix(bands, mask, pure);
    expect(shares[0][50]).toBeNaN();
    expect(misfit[50]).toBeNaN();
  });

  it('names what it can, and tells several kinds of ground apart by their brightness', () => {
    expect(nameMaterials(pure, KEYS, 'reflectance').map((n) => n.name)).toEqual(['Dense plants?', 'Bare or built-up ground?', 'Water or shade?']);
    const soils = [SOIL, SOIL.map((v) => v * 0.5), SOIL.map((v) => v * 0.8), PLANTS];
    const named = nameMaterials(soils, KEYS, 'reflectance');
    expect(named.map((n) => n.name)).toEqual(['Pale ground?', 'Dark ground?', 'Medium ground?', 'Dense plants?']);
    expect(new Set(named.map((n) => n.color)).size).toBe(4);
    expect(nameMaterials(pure, KEYS, 'raw').map((n) => n.name)).toEqual(['Material 1', 'Material 2', 'Material 3']);
  });
});
