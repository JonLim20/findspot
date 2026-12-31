import { describe, expect, it } from 'vitest';
import type { TrainingSet } from '../../src/core/forest';
import { CALM, cutSnippets, likeness, setApart, SNIPPET_BANDS, SNIPPETS, windowAround } from '../../src/core/snippets';
import { seededRandom, validMask } from '../../src/core/stats';
import { runners } from '../../src/worker/jobs';

const W = 60;
const H = 44;
const all = { left: 0, top: 0, cols: W, rows: H };

/** Two bands with the same average everywhere. The left half is speckled, and the right half is smooth. */
function ground(seed = 3): Float32Array[] {
  const random = seededRandom(seed);
  return [100, 400].map((mean) => Float32Array.from({ length: W * H }, (_, i) => mean + (random() - 0.5) * (i % W < W / 2 ? 60 : 6)));
}
const none = async (): Promise<void> => {};

describe('snippets of the image', () => {
  const bands = ground();
  const mask = validMask(bands);
  const snippets = cutSnippets(bands, mask, W, H);

  it('are the same every time, and do not hang on the scale of a band', () => {
    expect(cutSnippets(bands, mask, W, H)).toEqual(snippets);
    const other = cutSnippets([bands[0].map((v) => v * 8 + 1000), bands[1]], mask, W, H);
    other.weights.forEach((w, i) => expect(w).toBeCloseTo(snippets.weights[i], 1));
    expect(snippets.weights).toHaveLength(SNIPPETS * bands.length * 9);
  });

  it('are whitened as in the paper, though worked out in a shorter way', () => {
    const random = seededRandom(4);
    const patches = Array.from({ length: 32 }, () => Float64Array.from({ length: 90 }, () => random() - 0.5));
    const weights = setApart(patches, 90);
    // The paper whitens twice: W = P (PᵀP/n + c)⁻¹. So multiplying by what was inverted gives the patches back.
    for (const [i, w] of weights.entries()) {
      const back = Float64Array.from(w, (v) => v * CALM);
      for (const p of patches) {
        const along = w.reduce((sum, v, k) => sum + v * p[k], 0) / patches.length;
        p.forEach((v, k) => (back[k] += along * v));
      }
      back.forEach((v, k) => expect(v).toBeCloseTo(patches[i][k], 9));
    }
  });

  it('give the same scores however the image is cut into parts', () => {
    const whole = likeness(snippets, windowAround(bands, mask, W, H, all));
    expect(whole).toHaveLength(SNIPPET_BANDS);
    for (const part of [{ left: 0, top: 0, cols: W, rows: 7 }, { left: 0, top: 21, cols: W, rows: 1 }, { left: 0, top: 39, cols: W, rows: 5 }, { left: 17, top: 9, cols: 1, rows: 1 }, { left: W - 1, top: H - 1, cols: 1, rows: 1 }]) {
      const some = likeness(snippets, windowAround(bands, mask, W, H, part));
      some.forEach((b, k) => b.forEach((v, i) => expect(v).toBe(whole[k][(part.top + Math.floor(i / part.cols)) * W + part.left + (i % part.cols)])));
    }
  });

  it('leave hidden ground out, and score what lies beside it', () => {
    const hide = Uint8Array.from({ length: W * H }, (_, i) => (i % W > 20 && i % W < 26 ? 1 : 0));
    const cloudy = bands.map((b) => b.map((v, i) => (hide[i] ? 9000 : v)));
    const seen = validMask(cloudy, hide);
    const cut = cutSnippets(cloudy, seen, W, H);
    const scores = likeness(cut, windowAround(cloudy, seen, W, H, all));
    scores[0].forEach((v, i) => expect(Number.isNaN(v)).toBe(hide[i] === 1));
    // The cloud is thousands of times brighter than the ground, and nothing of it may leak out.
    for (const b of scores) for (const v of b) if (v === v) expect(v).toBeLessThan(60);
    // Whatever lies under the cloud makes no difference.
    const other = bands.map((b) => b.map((v, i) => (hide[i] ? -70 : v)));
    expect(likeness(cutSnippets(other, seen, W, H), windowAround(other, seen, W, H, all))).toEqual(scores);
  });

  it('work on an image without any differences, and on one that is nearly all cloud', () => {
    const flat = [new Float32Array(W * H).fill(5), new Float32Array(W * H).fill(7)];
    for (const b of likeness(cutSnippets(flat, mask, W, H), windowAround(flat, mask, W, H, all))) expect(b.every(Number.isFinite)).toBe(true);
    const few = Uint8Array.from({ length: W * H }, (_, i) => (i % 97 === 0 ? 1 : 0));
    likeness(cutSnippets(bands, few, W, H), windowAround(bands, few, W, H, all))[0].forEach((v, i) => expect(Number.isFinite(v)).toBe(few[i] === 1));
  });

  it('tell speckled ground from smooth ground of the same colour, which Teach cannot do without them', async () => {
    const wide = 700;
    const high = 800;
    const random = seededRandom(9);
    // More pixels than one part holds, so that the parts have to fit together.
    const big = [100, 400].map((mean) => Float32Array.from({ length: wide * high }, (_, i) => mean + (random() - 0.5) * (i % wide < wide / 2 ? 60 : 40)));
    const clicks = Array.from({ length: 24 }, (_, i) => ({ y: i % 2, at: 20 + Math.floor(random() * 300) + (i % 2) * 350 + (10 + Math.floor(random() * (high - 20))) * wide }));
    const places = Int32Array.from(clicks.flatMap(({ at }) => [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => at + dy * wide + dx))));
    const cut = await runners.snippets({ bands: big, hide: null, places, width: wide, height: high }, none);
    expect(cut.scores).toHaveLength(places.length * SNIPPET_BANDS);
    const right = async (by: 'forest' | 'svm', use: boolean): Promise<{ share: number; matters: number }> => {
      const features = 2 + (use ? SNIPPET_BANDS : 0);
      const training: TrainingSet = { x: Float32Array.from([...places].flatMap((p, i) => [big[0][p], big[1][p], ...(use ? cut.scores.subarray(i * SNIPPET_BANDS, (i + 1) * SNIPPET_BANDS) : [])])), y: Uint8Array.from(places, (_, i) => clicks[Math.floor(i / 9)].y), group: Int32Array.from(places, (_, i) => Math.floor(i / 9)), features, classes: 2 };
      const r = await runners.teach({ bands: big, snippets: use ? { snippets: cut.snippets, cloud: null } : null, hide: null, training, by: by === 'svm' ? { learner: 'svm', setting: { cost: 1, gamma: 1 } } : { learner: 'forest', trees: 30 }, tidy: 0, width: wide, height: high }, none);
      const { importance } = r.test!;
      expect(importance).toHaveLength(features);
      return { share: r.labels.reduce((n, v, i) => n + (v === (i % wide < wide / 2 ? 1 : 2) ? 1 : 0), 0) / r.labels.length, matters: importance.slice(2).reduce((a, b) => a + b, 0) };
    };
    for (const by of ['forest', 'svm'] as const) {
      const [without, withThem] = [await right(by, false), await right(by, true)];
      expect(without.share).toBeLessThan(0.8);
      expect(withThem.share).toBeGreaterThan(0.95);
      expect(withThem.matters).toBeGreaterThan(0.6);
    }
  }, 60_000);
});
