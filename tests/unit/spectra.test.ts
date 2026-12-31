import { describe, expect, it } from 'vitest';
import { readSpectra, readTable, spectraProblem, writeSpectra } from '../../src/core/spectra';
import type { BandKey } from '../../src/core/types';

const BANDS = (['blue', 'green', 'red', 'nir'] as BandKey[]).map((key) => ({ key, label: key === 'nir' ? 'Near-infrared' : key }));

describe('spectra in a table', () => {
  it('come back as they were', () => {
    const list = [
      { name: 'White clay, dry', values: [0.31, 0.35, 0.4, 0.45] },
      { name: 'The "old" slag?', values: [0.05, 0.06, 0.07, 0.081234567] },
      { name: 'white clay, dry', values: [0.1, 0.2, 0.3, 0.4] },
    ];
    const text = writeSpectra(BANDS, 'reflectance', list);
    const back = readSpectra(text);
    expect(back.units).toBe('reflectance');
    // Every column needs a name of its own, and the question mark only said that Findspot was guessing.
    expect(back.materials.map((m) => m.name)).toEqual(['White clay, dry', 'The "old" slag', 'white clay, dry 2']);
    expect(back.materials[1].values).toEqual({ blue: 0.05, green: 0.06, red: 0.07, nir: 0.08123457 });
  });

  it('can be written by hand or by a spreadsheet', () => {
    const own = readSpectra('\uFEFFBand;Chalk;Reeds\nBlue;0,31;0,02\nRed Edge;0,4;0,2\nnear-infrared;0,45;0,5\nThermal;290;291\n');
    expect(own).toEqual({ units: null, materials: [{ name: 'Chalk', values: { blue: 0.31, rededge: 0.4, nir: 0.45 } }, { name: 'Reeds', values: { blue: 0.02, rededge: 0.2, nir: 0.5 } }] });
    expect(readTable('a\tb\n"1\n2"\t3')).toEqual([['a', 'b'], ['1\n2', '3']]);
  });

  it('says plainly what is wrong with other tables', () => {
    expect(() => readSpectra('')).toThrow(/no table/);
    expect(() => readSpectra('name,height\nAnna,1.7\n')).toThrow(/does not name any band/);
    expect(() => readSpectra('band,soil\nred,\nnir,dark\n')).toThrow(/no numbers/);
  });

  it('says whether they fit an image', () => {
    const s = readSpectra(writeSpectra(BANDS, 'reflectance', [{ name: 'Chalk', values: [0.3, 0.3, 0.4, 0.4] }]));
    expect(spectraProblem(s, { bands: BANDS, units: 'reflectance' })).toBeNull();
    expect(spectraProblem(s, { bands: BANDS.slice(1), units: 'reflectance' })).toBeNull();
    expect(spectraProblem(s, { bands: BANDS, units: 'raw' })).toMatch(/surface reflectance.*raw brightness/);
    expect(spectraProblem(s, { bands: [...BANDS, { key: 'swir1', label: 'Shortwave infrared 1' }], units: 'reflectance' })).toMatch(/nothing about shortwave infrared 1.*that band/);
    expect(spectraProblem(s, { bands: [{ key: 'vv', label: 'Radar VV' }], units: 'reflectance' })).toMatch(/no band in common/);
  });
});
