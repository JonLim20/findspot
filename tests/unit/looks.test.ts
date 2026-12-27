import { describe, expect, it } from 'vitest';
import { leftOutAtFirst, tellingBands } from '../../src/core/bandsets';
import { alike, FormulaError, readFormula, trial } from '../../src/core/formula';
import { formulaOf, ownId, recognise } from '../../src/core/indices';
import { computeMeasure, measureById, measureProblem, MEASURES, MORE_MEASURES, onHills, type Measure } from '../../src/core/measures';
import { cite, paper, PAPERS, reference, type PaperId } from '../../src/core/papers';
import { RAMP_IDS, RAMPS } from '../../src/core/ramps';
import { layerRange, renderView } from '../../src/core/render';
import { RESAMPLE_METHODS } from '../../src/core/resample';
import type { BandKey, Scene } from '../../src/core/types';
import { PAIRS, viewsFor, type Mix, type View } from '../../src/core/views';
import { LEARNERS, METHODS, PATTERNS } from '../../src/ui/methods';

const ALL = [...MEASURES, ...MORE_MEASURES];

function scene(bands: Partial<Record<BandKey, number[]>>, more: Partial<Scene> = {}): Scene {
  const entries = Object.entries(bands) as [BandKey, number[]][];
  return {
    id: 't', title: 't', date: null, sensorId: 'sentinel2', sensorName: 't', kind: 'optical', units: 'reflectance',
    grid: { proj: 'EPSG:4326', left: 0, top: 0, resX: 1, resY: 1, width: entries[0][1].length, height: 1 },
    bands: entries.map(([key, v]) => ({ key, label: key, data: Float32Array.from(v) })), cloud: null, nativeRes: 1, credit: '', sources: [], notes: [], ...more,
  };
}
const at = (text: string, values: Partial<Record<BandKey, number>>): number => readFormula(text).run((k) => Float32Array.of(values[k]!))[0];
const wrong = (text: string): string => {
  try {
    readFormula(text);
  } catch (e) {
    if (e instanceof FormulaError) return e.message;
    throw e;
  }
  return '';
};

describe('formulas the user types', () => {
  const v = { nir: 0.4, red: 0.1, green: 0.2, blue: 0.05, rededge: 0.25, swir1: 0.3 };
  it('follow the usual order of sums', () => {
    expect(at('NIR - red - green', v)).toBeCloseTo(0.1, 6);
    expect(at('NIR / red / green', v)).toBeCloseTo(20, 5);
    expect(at('red + NIR * green', v)).toBeCloseTo(0.18, 6);
    expect(at('2 ^ 3 ^ 2 * red', v)).toBeCloseTo(51.2, 4);
    expect(at('-red^2', v)).toBeCloseTo(-0.01, 6);
    expect(at('NIR * -red', v)).toBeCloseTo(-0.04, 6);
    expect(at('max(red, green) - min(red, green)', v)).toBeCloseTo(0.1, 6);
    expect(at('sqrt(red * red) + abs(red - green)', v)).toBeCloseTo(0.2, 6);
  });
  it('can be pasted the way they are printed', () => {
    expect(at('CIg = (NIR ÷ Green) − 1', v)).toBeCloseTo(1, 5);
    expect(at('[2NIR + 1] × red', v)).toBeCloseTo(0.18, 6);
    expect(at('(2*NIR+1)² - 8(NIR-red)', v)).toBeCloseTo(0.84, 5);
    expect(at('√(red) * √red', v)).toBeCloseTo(0.1, 6);
    expect(at('nir/Red_Edge - 1', v)).toBeCloseTo(0.6, 5);
    expect(at('NIR / red edge - 1', v)).toBeCloseTo(0.6, 5);
    expect(at('SWIR 1 / near-infrared', v)).toBeCloseTo(0.75, 5);
  });
  it('know what B8 means only where that is certain', () => {
    const numbers = new Map<number, BandKey>([[4, 'red'], [8, 'nir']]);
    expect(readFormula('(B8 - B04) / (B8 + B4)', numbers).text).toBe('(NIR - red) / (NIR + red)');
    expect(wrong('B8 / B4')).toMatch(/which band “B8” is/);
    expect(readFormula('band3 / band12').bands).toEqual(['band3', 'band12']);
  });
  it('say in plain words what is wrong', () => {
    expect(wrong('')).toMatch(/Type a formula/);
    expect(wrong('NIR +')).toBe('Something is missing after “+”.');
    expect(wrong('* NIR')).toBe('Something is missing before “×”.');
    expect(wrong('NIR - * red')).toBe('Something is missing between “−” and “×”.');
    expect(wrong('(NIR - red')).toMatch(/never closed/);
    expect(wrong('NIR - red)')).toMatch(/no opening one/);
    expect(wrong('NIR red')).toBe('A sign such as + or × is missing between “NIR” and “red”.');
    expect(wrong('NIR + infared')).toMatch(/does not know “infared”/);
    expect(wrong('1 + 2')).toMatch(/no band in this/);
    expect(wrong('NIR - 0,5')).toMatch(/point, as in 0\.5/);
    expect(wrong('sqrt NIR')).toMatch(/in brackets/);
    expect(wrong('max(NIR)')).toMatch(/two values/);
    expect(wrong('NIR; alert(1)')).toMatch(/cannot read “;”/);
    expect(wrong('constructor(NIR)')).toMatch(/does not know/);
    expect(wrong('NIR + '.repeat(80) + 'red')).toMatch(/shorter/);
  });
  it('keep their meaning when written out and read again', () => {
    for (const t of ['NIR - (red - green)', 'NIR / (red * green)', '(NIR + red)^2 / 3', '-(NIR + red)', '2^-NIR', '(-NIR)^2', 'NIR - -red', 'min(NIR, red + 1) * 2', ...ALL.map((m) => m.typed)]) {
      const a = readFormula(t);
      const b = readFormula(a.text);
      const c = readFormula(a.pretty);
      expect(b.text, t).toBe(a.text);
      for (const x of [b, c]) expect(alike(a.run((k) => trial(k)), x.run((k) => trial(k))), `${t} became ${a.pretty}`).toBe(true);
    }
  });
  it('know which ones need calibrated values, and which form is the usual one', () => {
    expect(readFormula('(NIR - red) / (red + NIR)')).toMatchObject({ scaleFree: true, pair: ['nir', 'red'] });
    expect(readFormula('NIR / green - 1')).toMatchObject({ scaleFree: true, pair: null });
    expect(readFormula('NIR - red').scaleFree).toBe(false);
    expect(readFormula('(NIR - red) / (NIR + green)').pair).toBeNull();
  });
  it('work out long images in full and leave gaps where there is no answer', () => {
    const n = 10_001;
    const nir = Float32Array.from({ length: n }, (_, i) => i);
    const r = readFormula('NIR / red').run((k) => (k === 'nir' ? nir : new Float32Array(n).fill(2)));
    expect(r[n - 1]).toBe(5000);
    expect(readFormula('1 / red').run(() => Float32Array.of(0, NaN, 2))).toEqual(Float32Array.of(NaN, NaN, 0.5));
  });
});

describe('published indices', () => {
  it('give the same numbers typed as built in', () => {
    for (const m of MEASURES) {
      const f = readFormula(m.typed);
      expect([...f.bands].sort(), m.id).toEqual([...m.needs].sort());
      const get = (k: BandKey): Float32Array => trial(k, m.kinds[0] === 'radar' ? -20 : 1);
      expect(alike(m.compute(m.needs.map(get)), f.run(get)), m.id).toBe(true);
    }
  });
  it('match hand calculations', () => {
    const one = scene({ blue: [0.05], green: [0.08], red: [0.06], rededge: [0.2], nir: [0.4], swir1: [0.2] });
    const v = (id: string): number => computeMeasure(measureById(id), one)[0];
    expect(v('cig')).toBeCloseTo(4, 4);
    expect(v('cire')).toBeCloseTo(1, 4);
    expect(v('evi')).toBeCloseTo((2.5 * 0.34) / (0.4 + 0.36 - 0.375 + 1), 4);
    expect(v('savi')).toBeCloseTo((1.5 * 0.34) / 0.96, 4);
    expect(v('bai')).toBeCloseTo(1 / (0.04 ** 2 + 0.34 ** 2), 3);
    expect(v('ndbi')).toBeCloseTo(-1 / 3, 5);
    expect(v('pisi')).toBeCloseTo(0.8192 * 0.05 - 0.5735 * 0.4 + 0.075, 5);
    expect(v('mtvi2')).toBeCloseTo((1.5 * (1.2 * 0.32 + 2.5 * 0.02)) / Math.sqrt(1.8 ** 2 - (2.4 - 5 * Math.sqrt(0.06)) - 0.5), 4);
    const eta = (2 * (0.16 - 0.0036) + 0.6 + 0.03) / 0.96;
    expect(v('gemi')).toBeCloseTo(eta * (1 - 0.25 * eta) - (0.06 - 0.125) / 0.94, 4);
  });
  it('are asked for calibrated values only when they hold fixed numbers', () => {
    const raw = { ...scene({ blue: [1], green: [1], red: [1], nir: [2] }), units: 'raw' as const };
    expect(measureProblem(measureById('cig'), raw)).toBeNull();
    expect(measureProblem(measureById('sr'), raw)).toBeNull();
    for (const id of ['evi', 'savi', 'gemi', 'bai', 'pisi']) expect(measureProblem(measureById(id), raw), id).toMatch(/reflectance/);
  });
  it('are recognised when someone types one', () => {
    expect(recognise(readFormula('(NIR - red) / (red + NIR)'), ALL)?.id).toBe('ndvi');
    expect(recognise(readFormula('(NIR - green) / green'), ALL)?.id).toBe('cig');
    expect(recognise(readFormula('NIR - green'), ALL)).toBeNull();
  });
  it('can be made by the user and found again by id', () => {
    const id = ownId('Marks = mine', readFormula('NIR / blue'));
    expect(id).toBe('Marks   mine = NIR / blue');
    expect(formulaOf(id)).toBe('NIR / blue');
    expect(measureById(id)).toMatchObject({ technical: 'NIR ÷ blue', needs: ['nir', 'blue'] });
    expect(measureById(ownId('', readFormula('(NIR - blue) / (NIR + blue)')))).toMatchObject({ name: 'My index', high: 'NIR is stronger', low: 'Blue is stronger' });
    expect(() => measureById('nonsense')).toThrow();
  });
});

describe('one, two or three bands', () => {
  const s = scene({ red: [0, 1, 2, 3, 4], nir: [4, 3, 2, 1, 0], blue: [0, 0, 1, 0, 0] });
  const mixed = (mix: Partial<Mix>): View => viewsFor(s, { mix: { count: 3, bands: ['red', 'nir', 'blue'], pair: 'red-cyan', ...mix } }).find((v) => v.id === 'mix')!;
  const pixel = (v: View, i: number, clip = 0): number[] => [...renderView(s, v, 0, false, clip).slice(i * 4, i * 4 + 4)];
  it('shows only as many as asked for', () => {
    expect(mixed({ count: 1 }).bands).toEqual(['red']);
    expect(mixed({ count: 2 }).bands).toEqual(['red', 'nir']);
    expect(mixed({}).bands).toEqual(['red', 'nir', 'blue']);
  });
  it('gives natural colour one scale, so that grey ground stays grey', () => {
    // From dark soil to a pale road, with one pixel of very green crop.
    const land = scene({ red: [0.04, 0.12, 0.3, 0.03], green: [0.04, 0.12, 0.3, 0.09], blue: [0.04, 0.12, 0.3, 0.02], nir: [0.1, 0.2, 0.3, 0.5] });
    const natural = viewsFor(land).find((v) => v.id === 'natural')!;
    const seen = [0, 1, 2, 3].map((i) => [...renderView(land, natural, 0, false, 0).slice(i * 4, i * 4 + 3)]);
    for (const [r, g, b] of seen.slice(0, 3)) expect([g, b]).toEqual([r, r]);
    expect(seen[3][1]).toBeGreaterThan(seen[3][0] + 40);
    expect(seen[3][1]).toBeGreaterThan(seen[3][2] + 40);
  });
  it('paints two bands in their own colours, and grey where they are equal', () => {
    expect(pixel(mixed({ count: 2 }), 4)).toEqual([255, 0, 0, 255]);
    expect(pixel(mixed({ count: 2 }), 0)).toEqual([0, 255, 255, 255]);
    const [r, g, b] = pixel(mixed({ count: 2 }), 2);
    expect(r).toBe(g);
    expect(g).toBe(b);
    for (const p of Object.values(PAIRS)) expect(p.colours[0]).not.toBe(p.colours[1]);
  });
  it('clips one band, colours it, turns it round and hides the rest', () => {
    const v = (style: View['style']): View => ({ ...mixed({ count: 1 }), style });
    expect(layerRange(s, v({ cut: 0 }), false)).toEqual([0, 4]);
    expect(layerRange(s, v({ range: [1, 3] }), false)).toEqual([1, 3]);
    const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const [first, last] = [RAMPS.viridis.stops[0], RAMPS.viridis.stops.at(-1)!].map(rgb);
    const clipped = v({ ramp: 'viridis', range: [1, 3] });
    expect(pixel(clipped, 0).slice(0, 3)).toEqual(first);
    expect(pixel(clipped, 4).slice(0, 3)).toEqual(last);
    expect(pixel(v({ ramp: 'viridis', range: [1, 3], flip: true }), 0).slice(0, 3)).toEqual(last);
    const hidden = v({ range: [1, 3], hideOutside: true });
    expect([0, 1, 2, 3, 4].map((i) => pixel(hidden, i)[3])).toEqual([0, 255, 255, 255, 0]);
  });
  it('leaves cloud out of the range', () => {
    const cloudy = { ...s, cloud: Uint8Array.of(0, 0, 0, 0, 1) };
    const v = { ...mixed({ count: 1 }), style: { cut: 0 } };
    expect(layerRange(cloudy, v, true)).toEqual([0, 3]);
    expect(layerRange(cloudy, v, false)).toEqual([0, 4]);
  });
  it('suggests the bands that vary most and repeat least', () => {
    const n = 400;
    const wave = (k: number, by = 1): number[] => Array.from({ length: n }, (_, i) => by * Math.sin((i * k) / 7));
    const t = scene({ blue: wave(1), green: wave(1, 1.1), red: wave(2), nir: wave(3), swir1: wave(3, 0.01) });
    expect(tellingBands(t, 3)).toEqual(['nir', 'red', 'green']);
    expect(tellingBands(t, 2)).not.toContain('blue');
    expect(tellingBands(scene({ red: [1, 2], nir: [2, 1] }), 2)).toBeNull();
  });
  it('offers an urban view with and without shortwave infrared', () => {
    const ids = (x: Scene): string[] => viewsFor(x).map((v) => v.id);
    expect(ids(scene({ blue: [1], green: [1], red: [1], nir: [1], swir1: [1], swir2: [1] }))).toEqual(expect.arrayContaining(['urban', 'ndbi']));
    const planet = ids(scene({ blue: [1], green: [1], red: [1], nir: [1] }));
    expect(planet).toContain('pisi');
    expect(planet).not.toContain('ndbi');
  });
  it('offers the well-known mixes wherever the image has their bands', () => {
    const mixes = (x: Scene): string[] => viewsFor(x).filter((v) => v.bands.length === 3).map((v) => v.bands.join(' '));
    const all = scene({ coastal: [1], blue: [1], green: [1], red: [1], rededge: [1], nir: [1], swir1: [1], swir2: [1] });
    // From gisgeography.com for Sentinel-2 and from Esri for Landsat 8, in the order red, green, blue.
    const known = ['red green blue', 'nir red green', 'swir2 nir red', 'swir1 nir blue', 'swir2 swir1 blue', 'red green coastal', 'swir2 swir1 red', 'swir2 swir1 nir', 'nir swir1 blue', 'nir swir1 red', 'swir2 nir green', 'swir1 nir red'];
    expect(mixes(all)).toEqual(expect.arrayContaining(known));
    expect(new Set(mixes(all)).size).toBe(mixes(all).length);
    const names = viewsFor(all).map((v) => v.name);
    expect(new Set(names).size).toBe(names.length);
    // PlanetScope has coastal blue and no shortwave infrared, and Landsat the other way round.
    const planet = viewsFor(scene({ coastal: [1], blue: [1], green: [1], red: [1], rededge: [1], nir: [1] }));
    expect(planet.filter((v) => v.group === 'more').map((v) => v.id)).toEqual(['depth']);
    const landsat = viewsFor(scene({ blue: [1], green: [1], red: [1], nir: [1], swir1: [1], swir2: [1] })).map((v) => v.id);
    expect(landsat).toContain('haze');
    expect(landsat).not.toContain('depth');
  });
  it('leaves the coarse coastal blue of Sentinel-2 out of the methods until it is asked for', () => {
    const bands = { coastal: [1], blue: [1], red: [1], nir: [1] };
    expect(leftOutAtFirst(scene(bands))).toEqual(['coastal']);
    expect(leftOutAtFirst(scene({ blue: [1], red: [1] }))).toEqual([]);
    expect(leftOutAtFirst(scene(bands, { sensorId: 'file-planet8' })), 'as sharp as the others on PlanetScope').toEqual([]);
  });
  it('has ramps with even ends and plain descriptions', () => {
    for (const id of RAMP_IDS) {
      expect(RAMPS[id].stops.every((c) => /^#[\da-f]{6}$/.test(c)), id).toBe(true);
      expect(RAMPS[id].tip.length).toBeGreaterThan(30);
    }
  });
});

describe('scores on hills', () => {
  const dim = (m: Measure, by: number): Float32Array => m.compute(m.needs.map((_, i) => Float32Array.from([0.05, 0.08, 0.21, 0.3, 0.12, 0.4], (v, j) => (v + 0.07 * ((i * 5 + j * 3) % 4)) * by)));
  it('are said to even out the light only where half the light gives the same score', () => {
    for (const m of ALL.filter((x) => x.kinds.includes('optical'))) {
      const [full, half] = [dim(m, 1), dim(m, 0.5)];
      expect(onHills(m)!.evens, m.id).toBe(full.every((v, i) => Math.abs(v - half[i]) < 1e-4 * Math.max(1, Math.abs(v))));
    }
    const evens = (id: string): boolean => onHills(measureById(id))!.evens;
    expect(['ndvi', 'ndwi', 'ndmi', 'sr', 'clay'].every(evens)).toBe(true);
    expect(['evi', 'savi', 'msavi', 'pisi', 'bai'].some(evens)).toBe(false);
  });
  it('leave radar and heights out', () => {
    for (const m of ALL.filter((x) => !x.kinds.includes('optical'))) expect(onHills(m), m.id).toBeNull();
  });
});

describe('papers', () => {
  const ids = Object.keys(PAPERS) as PaperId[];
  it('stand under every technique', () => {
    for (const m of ALL) expect(m.papers.length, m.id).toBeGreaterThan(0);
    for (const m of [...Object.values(METHODS), ...Object.values(LEARNERS).map((l) => ({ ...l, name: l.technical })), { ...PATTERNS, name: 'PCA' }]) {
      expect(m.papers.length, m.name).toBeGreaterThan(1);
      expect(m.finer.length, `${m.name}, what is calculated`).toBeGreaterThan(0);
      const both = [...m.papers, ...m.finer].map((x) => x.id);
      expect(new Set(both).size, `${m.name} names a paper twice`).toBe(both.length);
    }
    for (const m of RESAMPLE_METHODS) expect(m.papers.length, m.name).toBeGreaterThan(0);
    const all = scene(Object.fromEntries((['coastal', 'blue', 'green', 'red', 'rededge', 'nir', 'swir1', 'swir2'] as const).map((k) => [k, [1]])));
    for (const v of viewsFor(all)) expect(v.papers?.length, v.id).toBeGreaterThan(0);
  });
  it('have an address, a year and a place each, once', () => {
    for (const id of ids) {
      const p = paper(id);
      expect(p.url, id).toMatch(/^https:\/\/\S+$/);
      expect(p.year, id).toBeGreaterThan(1950);
      expect(reference(id)).toContain(p.title);
    }
    expect(new Set(ids.map((id) => paper(id).url)).size).toBe(ids.length);
  });
  it('are cited the way a sentence does it', () => {
    expect(cite('tucker')).toBe('Tucker 1979');
    expect(cite('zhu')).toBe('Zhu and Woodcock 2014');
    expect(cite('qi')).toBe('Qi and others 1994');
    expect(cite('kokaly')).toBe('Kokaly and others 2017');
    for (const id of ids) expect(cite(id), id).toMatch(/^[\p{L}\- ]+ \d{4}$/u);
  });
});
