import { describe, expect, it } from 'vitest';
import type { TrainingSet } from '../../src/core/forest';
import { seededRandom, validMask } from '../../src/core/stats';
import { applyMachine, assemble, fitCurve, fitPair, pairsOf, prepareSamples, trainMachine } from '../../src/core/svm';
import { runners } from '../../src/worker/jobs';

const random = seededRandom(3);
const gauss = (): number => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

/** Clicks of a few pixels each, scattered around one centre per class. */
function clicksAround(centres: number[][], clicks: number, spread: number, pixels = 4): TrainingSet {
  const x: number[] = [];
  const y: number[] = [];
  const group: number[] = [];
  for (let i = 0; i < clicks * centres.length; i++) {
    for (let k = 0; k < pixels; k++) {
      y.push(i % centres.length);
      group.push(i);
      for (const v of centres[i % centres.length]) x.push(v + gauss() * spread);
    }
  }
  return { x: Float32Array.from(x), y: Uint8Array.from(y), group: Int32Array.from(group), features: centres[0].length, classes: centres.length };
}

/** A picture whose true classes are known. */
function pictureOf(centres: number[][], pixels: number, spread: number): { bands: Float32Array[]; truth: number[] } {
  const truth = Array.from({ length: pixels }, (_, i) => i % centres.length);
  const at = truth.map((c) => centres[c].map((v) => v + gauss() * spread));
  return { bands: centres[0].map((_, b) => Float32Array.from(at, (v) => v[b])), truth };
}

const share = (list: ArrayLike<number>): number => Array.from(list).reduce((a, b) => a + b, 0) / list.length;
const right = (confusion: number[][]): number => confusion.reduce((n, row, i) => n + row[i], 0) / confusion.flat().reduce((a, b) => a + b, 0);

const APART = [[0.1, 0.1, 0.5], [0.3, 0.3, 0.3], [0.05, 0.1, 0.02]];

/** What LIBSVM says about the 45 samples below, through scikit-learn 1.10: SVC(C, gamma=gamma / 3, tol=1e-6). */
const LIBSVM = [
  { setting: { cost: 1, gamma: 1 }, shifts: [-0.048, -0.012, -0.053], vectors: 38 },
  { setting: { cost: 10, gamma: 0.25 }, shifts: [-0.184, 0.035, -0.231], vectors: 29 },
  { setting: { cost: 1000, gamma: 4 }, shifts: [-0.002, 0.013, 0.009], vectors: 26 },
];

describe('support vector machine', () => {
  it('places the borders where LIBSVM does', () => {
    const x = Float32Array.from({ length: 135 }, (_, i) => Math.sin(i * 12.9898) + 0.6 * Math.floor(i / 45) * (i % 3 ? 1 : -1));
    const rows = Array.from({ length: 45 }, (_, i) => i);
    const t: TrainingSet = { x, y: Uint8Array.from(rows, (i) => Math.floor(i / 15)), group: Int32Array.from(rows), features: 3, classes: 3 };
    const samples = prepareSamples(t);
    for (const { setting, shifts, vectors } of LIBSVM) {
      const fitted = pairsOf(3).map(([a, b]) => fitPair(samples, setting, a, b));
      fitted.forEach((f, k) => expect(f.shift).toBeCloseTo(shifts[k], 2));
      const { machine } = assemble(samples, { setting, curves: fitted.map(() => ({ slope: -1, shift: 0 })) }, fitted);
      // One that only just touches the edge may fall either way.
      expect(Math.abs(machine.starts[3] - vectors)).toBeLessThanOrEqual(1);
    }
  });

  it('learns from a few clicks and scores itself on clicks it has not seen', () => {
    const { machine, confusion, importance, setting } = trainMachine(clicksAround(APART, 12, 0.03));
    expect(confusion.flat().reduce((a, b) => a + b, 0)).toBe(36);
    expect(right(confusion)).toBeGreaterThan(0.95);
    expect(share(importance) * importance.length).toBeCloseTo(1, 6);
    expect(setting).toEqual({ cost: 10, gamma: 1 }); // Where everything does well, the usual setting stays.
    const { bands, truth } = pictureOf(APART, 3000, 0.03);
    const { labels, unsure } = applyMachine(machine, bands, validMask(bands));
    expect(share(truth.map((c, i) => Number(labels[i] === c + 1)))).toBeGreaterThan(0.95);
    expect(share(unsure)).toBeLessThan(0.05);
  });

  it('follows a border that no straight line can', () => {
    // One class in the middle and the other in a ring around it.
    const ring = (i: number): number[] => (i % 2 ? [gauss() * 0.2, gauss() * 0.2] : [Math.cos(i) + gauss() * 0.1, Math.sin(i) + gauss() * 0.1]);
    const rows = Array.from({ length: 80 }, (_, i) => i);
    const t: TrainingSet = { x: Float32Array.from(rows.flatMap(ring)), y: Uint8Array.from(rows, (i) => i % 2), group: Int32Array.from(rows), features: 2, classes: 2 };
    expect(right(trainMachine(t).confusion)).toBeGreaterThan(0.95);
  });

  it('does not flatter itself when the classes cannot be told apart', () => {
    // Choosing the best of 16 settings by the same score that is reported would give well over half.
    const scores = Array.from({ length: 8 }, () => right(trainMachine(clicksAround([[0.2, 0.2, 0.2], [0.2, 0.2, 0.2]], 15, 0.05, 2)).confusion));
    expect(share(scores)).toBeGreaterThan(0.38);
    expect(share(scores)).toBeLessThan(0.62);
  });

  it('gives a pixel the same class however the picture is cut, and leaves blanks blank', () => {
    const near = [[0.1, 0.2, 0.3], [0.2, 0.2, 0.2], [0.15, 0.25, 0.25]];
    const { machine } = trainMachine(clicksAround(near, 10, 0.03), { cost: 100, gamma: 4 });
    const { bands } = pictureOf(near, 1003, 0.05);
    bands[1][10] = NaN;
    const mask = validMask(bands);
    const whole = applyMachine(machine, bands, mask);
    expect(whole.labels[10]).toBe(0);
    for (const [from, to] of [[0, 1], [1, 7], [7, 502], [502, 1003]]) {
      const part = applyMachine(machine, bands.map((b) => b.slice(from, to)), mask.slice(from, to));
      expect(part.labels).toEqual(whole.labels.slice(from, to));
      expect(part.unsure).toEqual(whole.unsure.slice(from, to));
    }
  });

  it('keeps some of every class when there are too many examples', () => {
    const t = clicksAround(APART, 900, 0.03, 1);
    const rare = t.group.map((g, i) => (t.y[i] === 2 && g > 60 ? -1 : g));
    const keep = Array.from(rare.keys()).filter((i) => rare[i] >= 0);
    const some: TrainingSet = { ...t, x: Float32Array.from(keep.flatMap((i) => [...t.x.subarray(i * 3, i * 3 + 3)])), y: Uint8Array.from(keep, (i) => t.y[i]), group: Int32Array.from(keep, (i) => t.group[i]) };
    const p = prepareSamples(some, 300);
    expect(p.click.length).toBeLessThanOrEqual(305);
    const perClass = [0, 1, 2].map((c) => p.classOf.filter((x) => x === c).length);
    expect(Math.min(...perClass)).toBeGreaterThanOrEqual(5);
    // With fewer clicks, each still gives as many of its pixels as there is room for.
    expect(prepareSamples(clicksAround(APART, 10, 0.03, 9), 120).click.length).toBe(120);
  });

  it('copes with a class whose examples all turned out to be under cloud', () => {
    const t = clicksAround(APART, 8, 0.03);
    const { machine, confusion } = trainMachine({ ...t, classes: 4 });
    expect(confusion[3]).toEqual([0, 0, 0, 0]);
    const { bands } = pictureOf(APART, 300, 0.03);
    expect(applyMachine(machine, bands, validMask(bands)).labels.includes(4)).toBe(false);
  });

  it('turns distance into a chance that is never certain', () => {
    const { slope, shift } = fitCurve([-2, -1.5, -1, 1, 1.4, 2], [false, false, false, true, true, true]);
    const chance = (f: number): number => 1 / (1 + Math.exp(slope * f + shift));
    expect(chance(0)).toBeCloseTo(0.5, 1);
    expect(chance(2)).toBeGreaterThan(0.75);
    expect(chance(2)).toBeLessThan(0.99);
    expect(chance(-2)).toBeCloseTo(1 - chance(2), 1);
  });

  it('runs as a job, and marks ground that looks like none of the examples', async () => {
    const training = clicksAround(APART, 20, 0.03, 1);
    const { bands, truth } = pictureOf(APART, 2500, 0.03);
    bands.forEach((b) => (b[1234] = 0.95)); // snow-white roof, never taught
    const said: string[] = [];
    const r = await runners.teach({ bands, hide: null, training, by: { learner: 'svm', setting: null }, tidy: 0, width: 50, height: 50 }, (p, label) => void said.push(`${p >= 0 && p <= 1} ${label}`));
    expect(share(truth.map((c, i) => Number(r.labels[i] === c + 1)))).toBeGreaterThan(0.95);
    expect(r.unlike[1234]).toBe(1);
    expect(share(r.unlike)).toBeLessThan(0.15);
    expect(r.test!.machine).toMatchObject({ cost: 10, clicks: 60 });
    expect(r.test!.machine!.vectors).toBeGreaterThan(2);
    expect(said.every((x) => x.startsWith('true'))).toBe(true);
  });
});

