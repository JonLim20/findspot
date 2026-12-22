import { describe, expect, it } from 'vitest';
import { paintComponent, pca } from '../../src/core/pca';
import { finely, leaders, leaning, readPattern, strongOnes } from '../../src/core/patterns';
import { renderResult } from '../../src/core/render';
import { pcaFirst, suggestMethods } from '../../src/core/suggest';
import type { AnalysisResult, Band, BandKey, Scene } from '../../src/core/types';

const named = (...keys: BandKey[]) => keys.map((key) => ({ key, label: { nir: 'Near-infrared', red: 'Red', blue: 'Blue', green: 'Green', swir1: 'Shortwave infrared 1' }[key as string] ?? key }));

/** Four bands: three that follow one pattern, one that follows another, and a little noise in each. */
function mixture(size = 5000) {
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
  const one = Float64Array.from({ length: size }, random);
  const two = Float64Array.from({ length: size }, random);
  return [one, one, one, two].map((from, b) => Float32Array.from(from, (v) => 5 + (b + 1) * v + 0.05 * random()));
}

describe('all components of a PCA', () => {
  const bands = mixture();
  const mask = new Uint8Array(bands[0].length).fill(1);
  const r = pca(bands, mask);

  it('has a share and a row of loadings for every component, the strongest first', () => {
    expect(r.explained).toHaveLength(4);
    expect(r.loadings).toHaveLength(4);
    expect(r.explained).toEqual([...r.explained].sort((a, b) => b - a));
    expect(r.explained.reduce((a, b) => a + b)).toBeCloseTo(1, 6);
    expect(r.explained[0]).toBeCloseTo(0.75, 1);
    expect(r.explained[1]).toBeCloseTo(0.25, 1);
  });

  it('has loadings whose squares add up to 1 and which stand at right angles', () => {
    for (const a of r.loadings) for (const b of r.loadings) expect(a.reduce((sum, v, i) => sum + v * b[i], 0)).toBeCloseTo(a === b ? 1 : 0, 6);
  });

  it('paints any component later exactly as the first run did', () => {
    r.components.forEach((c, i) => expect(paintComponent(bands, r, r.loadings[i], () => true)).toEqual(c));
    const weak = paintComponent(bands, r, r.loadings[3], (i) => i > 0);
    expect(weak[0]).toBeNaN();
    // What a component holds is how much its picture varies.
    const spread = weak.slice(1).reduce((sum, v) => sum + v * v, 0) / (weak.length - 1);
    expect(spread / 4).toBeCloseTo(r.explained[3], 4);
  });
});

describe('reading a component', () => {
  it('calls even amounts of all bands brightness', () => {
    const p = readPattern([0.5, 0.5, 0.5, 0.5], named('blue', 'green', 'red', 'nir'));
    expect(p.about).toMatch(/All the bands go into it.*how bright/);
    expect(p.high).toBe('Bright in every band');
    expect(p.often).toBeNull();
  });

  it('names a band that stands alone, and turns the ends round when its sign does', () => {
    expect(readPattern([0.1, 0.99], named('red', 'nir'))).toMatchObject({ about: 'It is nearly all near-infrared.', high: 'More near-infrared' });
    expect(readPattern([0.1, -0.99], named('red', 'nir'))).toMatchObject({ high: 'Less near-infrared', low: 'More near-infrared' });
  });

  it('sets bands against each other, and says which end follows plants', () => {
    const p = readPattern([-0.5, -0.5, 0.7], named('blue', 'red', 'nir'));
    expect(p.about).toMatch(/near-infrared against (blue and red|red and blue)/);
    expect(p.often).toMatch(/^High values often follow growing plants/);
    expect(readPattern([0.5, 0.5, -0.7], named('blue', 'red', 'nir')).often).toMatch(/^Low values/);
  });

  it('counts a component as strong when it says more than one band could', () => {
    expect(strongOnes([0.76, 0.15, 0.07, 0.01, 0.005, 0.003, 0.002])).toBe(2);
    expect(strongOnes([0.25, 0.25, 0.25, 0.25])).toBe(1);
    expect(strongOnes([1])).toBe(1);
  });

  it('picks one band for each of the first components, never the same one twice', () => {
    const p = { bands: ['red', 'nir', 'swir1'] as BandKey[], loadings: [[0.9, 0.3, 0.3], [0.8, -0.6, 0.1], [0, 0.1, 0.99]] };
    expect(leaning(p, 2, 2)).toEqual(['red', 'nir']);
    expect(leaders(p, 3)).toEqual(['red', 'nir', 'swir1']);
    expect(leaders({ bands: p.bands.slice(0, 2), loadings: [[1, 0], [0, 1]] }, 3)).toEqual(['red', 'nir']);
  });

  it('writes small shares with a decimal', () => {
    expect([0.764, 0.0702, 0.0004, 0].map(finely)).toEqual(['76%', '7.0%', '<0.1%', '0.0%']);
  });
});

describe('the strongest part of a score', () => {
  const score = { kind: 'score', grid: { width: 10, height: 1 }, values: Float32Array.from({ length: 10 }, (_, i) => i), range: [0, 9], ramp: 'grey' } as unknown as AnalysisResult;
  const alpha = (noShade: boolean) => [...renderResult(score, { topShare: 0.1, noShade })].filter((_, i) => i % 4 === 3);

  it('dims the picture around it, but leaves the colours of another result alone', () => {
    expect(new Set(alpha(false))).toEqual(new Set([105, 255]));
    expect(alpha(true)).toEqual(alpha(false).map((a) => (a === 105 ? 0 : a)));
  });
});

describe('the suggested start', () => {
  const bands = (...keys: BandKey[]) => keys.map((key) => ({ key, label: key, data: new Float32Array(1) }) as Band);
  const optical: Pick<Scene, 'bands' | 'units' | 'kind' | 'nativeRes'> = { bands: bands('blue', 'green', 'red', 'nir'), units: 'reflectance', kind: 'optical', nativeRes: 10 };

  it('is Highlight with a PCA for every question, and says so', () => {
    for (const goal of ['unsure', 'faint', 'form', 'kinds', 'landcover', 'change', 'water', 'ground'] as const) {
      const [first] = suggestMethods(goal, optical);
      expect(first).toMatchObject({ method: 'highlight', start: true });
      expect(first.reason).toMatch(/^Begin with the strongest patterns \(PCA\)/);
    }
  });

  it('is a single score where a PCA would say nothing new', () => {
    const heights = { ...optical, kind: 'elevation' as const, units: 'metres' as Scene['units'], bands: bands('height', 'shade') };
    expect(pcaFirst(heights)).toBe(false);
    expect(suggestMethods('unsure', heights)[0].reason).not.toMatch(/PCA/);
    expect(pcaFirst({ ...optical, bands: bands('red') })).toBe(false);
    expect(pcaFirst(optical)).toBe(true);
  });
});
