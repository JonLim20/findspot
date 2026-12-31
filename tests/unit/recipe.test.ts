import { describe, expect, it } from 'vitest';
import { inText } from '../../src/core/describe';
import { readFormula } from '../../src/core/formula';
import { ownId, ownIndex } from '../../src/core/indices';
import { computeMeasure, onHills } from '../../src/core/measures';
import { paintComponent, pca } from '../../src/core/pca';
import { componentName, componentText, fromComponent } from '../../src/core/recipe';
import type { BandKey, Scene } from '../../src/core/types';

/** Bands that partly repeat each other, on the scale of reflectance or of raw counts. */
function image(scale: number) {
  const keys: BandKey[] = ['blue', 'green', 'red', 'nir', 'swir1'];
  let seed = 7;
  const next = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const base = Array.from({ length: 900 }, () => [next(), next()]);
  const bands = keys.map((_, b) => Float32Array.from(base, ([x, y]) => scale * (0.05 + 0.02 * b + 0.1 * x * (b < 3 ? 1 : 0.3) + 0.2 * y * (b < 3 ? -0.2 : 1) + 0.01 * next())));
  return { keys, bands, table: pca(bands, new Uint8Array(900).fill(1), 30) };
}

describe('a component as a formula', () => {
  for (const [name, scale] of [['reflectance', 1], ['raw counts', 10000]] as const) {
    it(`gives the picture of the component, from ${name}`, () => {
      const { keys, bands, table } = image(scale);
      for (let c = 1; c <= keys.length; c++) {
        const f = readFormula(componentText({ ...table, bands: keys }, c));
        const again = f.run((k) => bands[keys.indexOf(k)]);
        const map = paintComponent(bands, table, table.loadings[c - 1], () => true);
        const spread = Math.sqrt(map.reduce((s, v) => s + v * v, 0) / map.length);
        const worst = Math.max(...map.map((v, i) => Math.abs(v - again[i])));
        expect(worst / spread, `component ${c}`).toBeLessThan(0.08);
      }
    });
  }

  it('puts the strongest band of each side first, and is written the way it is kept', () => {
    const p = { bands: ['blue', 'nir', 'red', 'swir1'] as BandKey[], loadings: [[-0.7, 0.4, -0.2, 0.55]], mean: [0.1, 0.3, 0.1, 0.2], sd: [0.05, 0.1, 0.05, 0.1] };
    const text = componentText(p, 1);
    expect(text).toBe('5.5 * SWIR1 + 4 * NIR - 14 * blue - 4 * red - 0.5');
    expect(readFormula(text).text).toBe(text);
    expect(componentText({ ...p, loadings: [[-0.7, 0, 0, 0]] }, 1)).toBe('- 14 * blue + 1.4');
  });

  it('explains itself once it is kept, and only then', () => {
    const f = readFormula('5.5 * SWIR1 + 4 * NIR - 14 * blue - 4 * red - 0.5');
    const m = ownIndex(ownId(componentName(2, '3 Jun 2024'), f), []);
    expect(m.name).toBe('PCA 2 of 3 Jun 2024');
    expect(m.what).toContain('Component 2');
    expect(m.what).toContain('3 Jun 2024');
    expect([m.high, m.low]).toEqual(['SWIR1 is stronger', 'Blue is stronger']);
    expect(m.papers.map((p) => p.id)).toContain('agapiou');
    expect(onHills(m)!.evens).toBe(false);
    // A name alone does not make a formula a component.
    expect(ownIndex('PCA 2 of 3 Jun 2024 = (NIR - red) / (NIR + blue)', []).technical).not.toBe('a PCA component');
    expect(ownIndex('Mine = 2 * NIR - red', []).technical).not.toBe('a PCA component');
    const scene = { bands: [{ key: 'nir', label: 'NIR', data: Float32Array.of(0.3) }, { key: 'swir1', label: 'SWIR', data: Float32Array.of(0.2) }, { key: 'blue', label: 'Blue', data: Float32Array.of(0.1) }, { key: 'red', label: 'Red', data: Float32Array.of(0.1) }] } as unknown as Scene;
    expect(computeMeasure(m, scene)[0]).toBeCloseTo(0, 5);
  });

  it('keeps its name short enough', () => {
    expect(componentName(10, 'Mosaic 2020 to 2021')).toHaveLength(29);
    expect(componentName(2, 'a very long name of a file that goes on.tif').length).toBeLessThanOrEqual(30);
    expect(fromComponent('PCA 12 of Mosaic 2023')).toEqual({ component: 12, from: 'Mosaic 2023' });
    expect(fromComponent('Plant health')).toBeNull();
    expect(inText('PCA 2 of 3 Jun 2024')).toBe('PCA 2 of 3 Jun 2024');
  });
});
