import { describe, expect, it } from 'vitest';
import { canUse, settingsOf, worthCounting } from '../../src/alsoUse';
import { sayAlso } from '../../src/core/describe';
import { buildShapes, cutShapes } from '../../src/core/shapes';
import { nameOf } from '../../src/layers';
import type { AnalysisResult } from '../../src/core/types';
import { runners } from '../../src/worker/jobs';

const quiet = (): void => {};
const [width, height] = [60, 60];
const at = (f: (x: number, y: number) => number): Float32Array => Float32Array.from({ length: width * height }, (_, i) => f(i % width, Math.floor(i / width)));
const grain = (seed: number) => (x: number, y: number): number => (((x * 73 + y * 179 + seed * 31) * 7919) % 101) / 101 - 0.5;

describe('what Teach and Shapes can use besides the bands', () => {
  it('leaves out components that are only the rounding of bands that say the same', async () => {
    const grey = at((x, y) => x / 60 + 0.1 * grain(1)(x, y));
    const same = await runners.pca({ bands: [grey, grey.slice(), grey.map((v) => v * 2 + 1)], hide: null, width, all: true }, quiet);
    expect(same.components).toHaveLength(3);
    expect(worthCounting(same).components).toHaveLength(1);
    expect(worthCounting(same).loadings).toEqual([same.loadings[0]]);
    const four = await runners.pca({ bands: [1, 2, 3, 4].map((k) => at((x, y) => x / 60 + grain(k)(x, y))), hide: null, width, all: true }, quiet);
    expect(worthCounting(four).components).toHaveLength(4);
  });

  it('lets components bring out a difference that the bands drown', async () => {
    // A square that is a little brighter in one band and darker in the next, over ground whose light varies far more.
    const inside = (x: number, y: number): boolean => x >= 20 && x < 40 && y >= 20 && y < 40;
    const light = (x: number, y: number): number => Math.sin(x / 9) + Math.cos(y / 7);
    const bands = [0.12, -0.12, 0.12].map((d, k) => at((x, y) => light(x, y) + (inside(x, y) ? d : 0) + 0.02 * grain(k + 1)(x, y)));
    const best = (input: Float32Array[]): number => {
      const tree = buildShapes(input, new Uint8Array(width * height).fill(1), width, height);
      let top = 0;
      for (let n = 6; n < tree.count; n = Math.ceil(n * 1.3)) {
        const { labels, count } = cutShapes(tree, n);
        const [size, hit] = [new Int32Array(count + 1), new Int32Array(count + 1)];
        labels.forEach((l, i) => (size[l]++, inside(i % width, Math.floor(i / width)) && hit[l]++));
        hit.forEach((h, l) => (top = Math.max(top, h / (size[l] + 400 - h))));
      }
      return top;
    };
    const parts = worthCounting(await runners.pca({ bands, hide: null, width, all: true }, quiet)).components;
    expect(best(parts)).toBeGreaterThan(best(bands) + 0.2);
  });

  it('offers only what an image can give, and says what was used', () => {
    expect(canUse([{ key: 'red' }])).toEqual({ patterns: false, slope: true });
    expect(canUse([{ key: 'height' }, { key: 'slope' }, { key: 'relief' }])).toEqual({ patterns: true, slope: false });
    expect(settingsOf({ patterns: 7, slope: 'national' })).toEqual({ pca_components: 7, slope_from: 'surveys of the country' });
    expect(settingsOf()).toEqual({});
    expect([sayAlso({ patterns: 7 }), sayAlso({ patterns: 7, slope: 'satellite' })]).toEqual(['PCA', 'PCA and slope']);
    const map = { method: 'teach', settings: { learner: 'random forest' }, also: { slope: 'enough' } } as unknown as AnalysisResult;
    expect(nameOf(map)).toBe('Land cover, random forest, with slope');
  });
});
