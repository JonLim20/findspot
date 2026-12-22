import { describe, expect, it } from 'vitest';
import { buildShapes, cutShapes, formMatch, formScore, measureShapes, middles, outlines, type Shape } from '../../src/core/shapes';
import { meanAndSd, seededRandom, validMask } from '../../src/core/stats';
import { texture } from '../../src/core/texture';

const W = 120;
const H = 100;
const METRE = { x: 1, y: 1 };

/** Paints a picture from a rule that gives each pixel a brightness, with a little noise on top. */
function picture(bright: (x: number, y: number) => number): Float32Array[] {
  const random = seededRandom(7);
  return [1, 0.6].map((strength) => Float32Array.from({ length: W * H }, (_, i) => bright(i % W, Math.floor(i / W)) * strength + random() * 0.1));
}
const at = (x: number, y: number): number => y * W + x;
const ringArea = (ring: [number, number][]): number => ring.reduce((sum, [x, y], i) => sum + (ring.at(i - 1)![0] * y - x * ring.at(i - 1)![1]) / 2, 0);

/** A tilted rectangle, a disc, a thin bar, and a square moat around an island. */
const scene = picture((x, y) => {
  const u = (x - 30) * 0.8 + (y - 28) * 0.6;
  const v = (y - 28) * 0.8 - (x - 30) * 0.6;
  if (Math.abs(u) < 18 && Math.abs(v) < 9) return 2;
  if (Math.hypot(x - 90, y - 26) < 14) return 3;
  if (x > 8 && x < 56 && y > 80 && y < 86) return 4;
  if (x >= 70 && x < 110 && y >= 52 && y < 92 && !(x >= 78 && x < 102 && y >= 60 && y < 84)) return 5;
  return 0;
});

describe('Shapes', () => {
  const mask = validMask(scene);
  const tree = buildShapes(scene, mask, W, H);
  const { labels, count } = cutShapes(tree, 6);
  const list = measureShapes(labels, count, W, METRE);
  const shapeAt = (x: number, y: number): Shape => list[labels[at(x, y)] - 1]!;

  it('gives every clear pixel one shape, and about as many shapes as asked for', () => {
    for (const n of [6, 40, 150]) {
      const cut = cutShapes(tree, n);
      expect(cut.count).toBe(n);
      expect(new Set(cut.labels).size).toBe(n);
      expect(Math.min(...cut.labels)).toBe(1);
    }
  });

  it('only ever joins shapes as they get bigger', () => {
    const small = cutShapes(tree, 100).labels;
    const big = cutShapes(tree, 20).labels;
    const parent = new Map<number, number>();
    small.forEach((l, i) => {
      if (!parent.has(l)) parent.set(l, big[i]);
      expect(big[i]).toBe(parent.get(l));
    });
  });

  it('always joins the two neighbours that lose least by it', () => {
    const [width, height] = [90, 60];
    const random = seededRandom(9);
    // A grainy plain beside a brighter one, where the big shapes touch many small ones.
    const bands = [0, 1].map(() => Float32Array.from({ length: width * height }, (_, i) => (i % width > 60 ? 0.2 : 0.1) + random() * 0.08));
    const all = validMask(bands);
    const { pieces, count, kept, gone } = buildShapes(bands, all, width, height);
    const scaled = bands.map((b) => {
      const { mean, sd } = meanAndSd(b, all);
      return b.map((v) => (v - mean) / sd);
    });
    const now = Int32Array.from(pieces);
    const losses = (): Map<string, number> => {
      const size = new Float64Array(count);
      const sums = scaled.map(() => new Float64Array(count));
      const border = new Map<string, number>();
      now.forEach((p, i) => {
        size[p]++;
        scaled.forEach((b, k) => (sums[k][p] += b[i]));
        for (const q of [i % width < width - 1 ? now[i + 1] : p, i + width < now.length ? now[i + width] : p]) {
          const key = `${Math.min(p, q)},${Math.max(p, q)}`;
          if (q !== p) border.set(key, (border.get(key) ?? 0) + 1);
        }
      });
      for (const [key, shared] of border) {
        const [p, q] = key.split(',').map(Number);
        const apart = sums.reduce((t, s) => t + (s[p] / size[p] - s[q] / size[q]) ** 2, 0);
        border.set(key, (((size[p] * size[q]) / (size[p] + size[q])) * apart) / shared);
      }
      return border;
    };
    kept.forEach((a, i) => {
      if (i % 7 === 0) {
        const every = losses();
        expect(every.get(`${Math.min(a, gone[i])},${Math.max(a, gone[i])}`)! / Math.min(...every.values())).toBeCloseTo(1, 4);
      }
      now.forEach((p, k) => p === gone[i] && (now[k] = a));
    });
  });

  it('keeps features whole and measures them in metres', () => {
    const tilted = shapeAt(30, 28);
    expect(tilted.length / 36).toBeCloseTo(1, 0);
    expect(tilted.width / 18).toBeCloseTo(1, 0);
    expect(Math.abs(tilted.areaM2 - 36 * 18)).toBeLessThan(40);
    const wide = measureShapes(labels, count, W, { x: 3, y: 3 })[labels[at(30, 28)] - 1]!;
    expect(wide.length).toBeCloseTo(tilted.length * 3, 6);
    expect(wide.areaM2).toBeCloseTo(tilted.areaM2 * 9, 6);
  });

  it('tells a rectangle, a circle and a line apart, whichever way they point', () => {
    const matches = (x: number, y: number) => (['rectangle', 'round', 'long'] as const).filter((f) => formMatch(shapeAt(x, y), f, 0.4) > 0);
    expect(matches(30, 28)).toEqual(['rectangle']);
    expect(matches(90, 26)).toEqual(['round']);
    expect(matches(30, 83)).toEqual(['rectangle', 'long']);
  });

  it('counts a moat as the enclosure it surrounds', () => {
    const moat = shapeAt(72, 70);
    expect(moat.areaM2).toBe(40 * 40 - 24 * 24);
    expect(moat.enclosedM2).toBe(40 * 40);
    expect(formScore(moat, 'rectangle')).toBeCloseTo(1, 6);
  });

  it('does not judge shapes cut off by the edge or by a gap', () => {
    expect(list[labels[0] - 1]).toBeNull();
    const holed = scene.map((b) => b.slice());
    holed[0][at(40, 82)] = NaN;
    const cloudy = buildShapes(holed, validMask(holed), W, H);
    const cut = cutShapes(cloudy, 6);
    expect(cut.labels[at(40, 82)]).toBe(0);
    expect(measureShapes(cut.labels, cut.count, W, METRE)[cut.labels[at(20, 83)] - 1]).toBeNull();
    expect(measureShapes(cut.labels, cut.count, W, METRE)[cut.labels[at(90, 26)] - 1]).not.toBeNull();
  });

  it('copes with a picture that is all cloud, or split by it', () => {
    const none = buildShapes(scene, new Uint8Array(W * H), W, H);
    expect(cutShapes(none, 12)).toMatchObject({ count: 0 });
    const split = validMask(scene);
    for (let i = 0; i < split.length; i++) if (i % 4 === 0 || Math.floor(i / W) % 4 === 0) split[i] = 0;
    const islands = buildShapes(scene, split, W, H);
    const cut = cutShapes(islands, 12);
    split.forEach((ok, i) => expect(cut.labels[i] > 0).toBe(ok === 1));
  });

  it('draws outlines that hold exactly their own pixels and never touch themselves', () => {
    const cut = cutShapes(tree, 80);
    const pixels = new Map<number, number>();
    cut.labels.forEach((l) => pixels.set(l, (pixels.get(l) ?? 0) + 1));
    const drawn = outlines(cut.labels, W, () => true);
    expect(drawn.size).toBe(80);
    for (const [l, rings] of drawn) {
      expect(rings.reduce((a, r) => a + ringArea(r), 0)).toBe(pixels.get(l));
      expect(rings.filter((r) => ringArea(r) > 0)).toEqual([rings[0]]);
      for (const r of rings) expect(new Set(r.map(String)).size).toBe(r.length);
    }
    const moat = outlines(labels, W, (l) => l === labels[at(72, 70)]);
    expect([...moat.values()][0].map(ringArea)).toEqual([40 * 40, -24 * 24]);
  });

  it('splits an outline that meets itself at a corner', () => {
    //  # # #
    //  # . #     The gap in the lower right touches the outside only by a corner.
    //  # # .
    const tiny = Int32Array.from([1, 1, 1, 1, 0, 1, 1, 1, 0]);
    const rings = outlines(tiny, 3, () => true).get(1)!;
    expect(rings.map(ringArea)).toEqual([8, -1]);
  });

  it('puts a number on the shape itself, even on a ring', () => {
    const moat = labels[at(72, 70)];
    const p = middles(labels, W, [moat]).get(moat)!;
    expect(labels[at(p.col, p.row)]).toBe(moat);
  });
});

describe('texture', () => {
  it('tells rough ground from even ground of the same brightness', () => {
    const random = seededRandom(3);
    const band = Float32Array.from({ length: W * H }, (_, i) => (i % W < 60 ? 5 : 5 + (random() - 0.5) * 6));
    const { rough, even } = texture([band], validMask([band]), W, H);
    expect(rough[at(30, 50)]).toBe(0);
    expect(even[at(30, 50)]).toBe(1);
    expect(rough[at(90, 50)]).toBeGreaterThan(4);
    expect(even[at(90, 50)]).toBeLessThan(0.5);
  });

  it('matches a count of neighbouring pairs, and leaves blanks blank', () => {
    const band = Float32Array.from({ length: W * H }, (_, i) => (i % W) % 2);
    band[at(5, 5)] = NaN;
    const { rough, even } = texture([band], validMask([band]), W, H);
    // Every step across is the full 31 levels and every step down is none.
    expect(rough[at(60, 50)]).toBeCloseTo(Math.sqrt(31 ** 2 / 2), 3);
    expect(even[at(60, 50)]).toBeCloseTo((1 / (1 + 31 ** 2) + 1) / 2, 5);
    expect(rough[at(5, 5)]).toBeNaN();
    rough.forEach((v, i) => i !== at(5, 5) && expect(v).not.toBeNaN());
  });
});
