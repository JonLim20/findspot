import { describe, expect, it } from 'vitest';
import { ENTRIES, INDEX_PAPERS } from '../../src/core/awesome';
import { readFormula } from '../../src/core/formula';
import { ownId } from '../../src/core/indices';
import { bestApart, byFame, citationsFor, countFor, entryOf, everyMeasure, isShort, libraryFor, onSensor, rankApart, searchLibrary, SOURCE, TOPICS, type Listed } from '../../src/core/library';
import { idForWorker, measureById, MEASURES, MORE_MEASURES } from '../../src/core/measures';
import { cite, paper, PAPERS, reference, type PaperId } from '../../src/core/papers';
import { compareReadings, gapsBetween } from '../../src/core/separate';
import type { BandKey, Scene } from '../../src/core/types';
import { viewsFor } from '../../src/core/views';
import awesome from './fixtures/awesome-values.json';

const LETTERS: Partial<Record<BandKey, string>> = { coastal: 'A', blue: 'B', greenI: 'G1', green: 'G', yellow: 'Y', red: 'R', rededge: 'RE1', nir: 'N', nir2: 'N2', swir1: 'S1', swir2: 'S2', vv: 'VV', vh: 'VH' };
const ground = awesome.ground as Record<string, number>[];
/** A band on the made-up ground. Findspot has radar in decibels and the catalogue as plain strength. */
const band = (k: BandKey): Float32Array => Float32Array.from(ground, (g) => (k === 'vv' || k === 'vh' ? 10 * Math.log10(g[LETTERS[k]!]) : g[LETTERS[k]!]));

const S2: BandKey[] = ['blue', 'green', 'red', 'rededge', 'nir', 'swir1', 'swir2'];
const PLANET: BandKey[] = ['coastal', 'blue', 'greenI', 'green', 'yellow', 'red', 'rededge', 'nir'];
const RADAR: BandKey[] = ['vv', 'vh'];
function scene(keys: BandKey[], more: Partial<Scene> = {}): Scene {
  return {
    id: 't', title: 't', date: null, sensorId: 'sentinel2', sensorName: 't', kind: keys.includes('vv') ? 'radar' : 'optical', units: keys.includes('vv') ? 'decibels' : 'reflectance',
    grid: { proj: 'EPSG:4326', left: 0, top: 0, resX: 1, resY: 1, width: ground.length, height: 1 },
    bands: keys.map((key) => ({ key, label: key, data: band(key) })), cloud: null, nativeRes: 1, credit: '', sources: [], notes: [], ...more,
  };
}
const usable = (list: Listed[]): Listed[] => list.filter((x) => !x.problem);
const found = (words: string, on = scene(S2)): string[] => usable(searchLibrary(libraryFor(on), words)).map((x) => x.key);

describe('the index catalogue', () => {
  /** Told apart from the catalogue on purpose, or written with wavelengths or a kernel that its formula only names. */
  const OTHERWISE = ENTRIES.filter((e) => e.corrected || typeof e.typed === 'object' || e.care?.includes('kernel')).map((e) => e.id);
  const compared = ENTRIES.filter((e) => typeof e.typed === 'string' && !OTHERWISE.includes(e.id));

  it('gives the numbers that its own formulas give', () => {
    expect(compared.length).toBeGreaterThan(225);
    for (const e of compared) {
      const theirs = (awesome.values as Record<string, (number | null)[]>)[e.id];
      expect(theirs, e.id).toBeDefined();
      const ours = readFormula(e.typed as string).run(band);
      theirs.forEach((v, i) => {
        if (v === null) expect(ours[i], `${e.id} on ground ${i}`).toBeNaN();
        else expect(Math.abs(ours[i] - v), `${e.id} on ground ${i}: ${ours[i]} and not ${v}`).toBeLessThan(2e-4 * Math.max(1, Math.abs(v)));
      });
    }
  });

  it('follows the paper where the catalogue slipped, and says so', () => {
    const at = (id: string, i: number): number => measureById(`asi-${id}`).compute(measureById(`asi-${id}`).needs.map(band))[i];
    const g = ground[2];
    expect(at('AWEInsh', 2)).toBeCloseTo(4 * (g.G - g.S1) - 0.25 * g.N - 2.75 * g.S2, 5);
    expect(at('VARI700', 0)).toBeCloseTo((ground[0].RE1 - 1.7 * ground[0].R + 0.7 * ground[0].B) / (ground[0].RE1 + 2.3 * ground[0].R - 1.3 * ground[0].B), 5);
    const [ndvi, ndwi] = [(ground[1].N - ground[1].R) / (ground[1].N + ground[1].R), (ground[1].N - ground[1].S2) / (ground[1].N + ground[1].S2)];
    expect(at('NDDI', 1)).toBeCloseTo((ndvi - ndwi) / (ndvi + ndwi), 4);
    expect(ENTRIES.filter((e) => e.corrected).map((e) => e.id).sort()).toEqual(['AWEInsh', 'NDDI', 'VARI700']);
  });

  it('gives the same numbers as the scores of Findspot that stand in for its entries', () => {
    for (const e of ENTRIES.filter((x) => x.built)) {
      const m = measureById(e.built!);
      const theirs = (awesome.values as Record<string, (number | null)[]>)[e.id];
      const ours = m.compute(m.needs.map(band));
      theirs.forEach((v, i) => expect(Math.abs(ours[i] - v!), `${e.id} as ${m.id}`).toBeLessThan(2e-4 * Math.max(1, Math.abs(v!))));
    }
  });

  it('takes the wavelengths of the open image', () => {
    const fai = (sensorId: string) => libraryFor(scene(S2, { sensorId })).find((x) => x.key === 'FAI')!.measure!;
    const g = ground[0];
    for (const [sensor, red, nir, swir] of [['sentinel2', 664.6, 832.8, 1613.7], ['landsat', 655, 865, 1610]] as const) {
      const m = fai(sensor);
      expect(m.compute(m.needs.map(band))[0]).toBeCloseTo(g.N - (g.R + ((g.S1 - g.R) * (nir - red)) / (swir - red)), 4);
    }
    expect(onSensor(fai('sentinel2').id, 'landsat7')).toBe(fai('landsat').id);
    expect(onSensor('ndvi', 'landsat')).toBe('ndvi');
    expect(onSensor('asi-MSI', 'landsat')).toBe('asi-MSI');
    // PlanetScope has no shortwave infrared, so it has no version of its own.
    expect(libraryFor(scene(PLANET, { sensorId: 'file-planet8' })).find((x) => x.key === 'FAI')!.problem).toMatch(/^Needs shortwave infrared 1/);
  });

  it('cites every entry in full', () => {
    for (const e of ENTRIES) {
      const p = paper(e.paper as PaperId);
      expect(reference(e.paper as PaperId), e.id).toContain(p.title);
      expect(p.url, e.id).toMatch(/^https:\/\/\S+$/);
      expect(e.by, e.id).toMatch(/\S/);
      if (e.typed) expect(e.use, e.id).toMatch(/^[A-Z][^]*\.$/);
      else expect(e.why, e.id).toBeDefined();
    }
    for (const id of Object.keys(INDEX_PAPERS) as PaperId[]) expect(cite(id), id).toMatch(/^[\p{L}\-’ ]+ \d{4}$/u);
    const urls = [...Object.values(PAPERS), ...Object.values(INDEX_PAPERS)].map((p) => p.url.toLowerCase());
    expect(new Set(urls).size, 'no paper twice').toBe(urls.length);
    const m = measureById('asi-MSI');
    const refs = citationsFor(m, entryOf(m.id));
    expect(refs).toHaveLength(2);
    expect(refs[1]).toMatch(/^Montero, D\.[^]*Scientific Data[^]*https:\/\/doi\.org\/10\.1038\/s41597-023-02096-0$/);
    expect(SOURCE.url).toMatch(/awesome-spectral-indices$/);
  });

  it('offers what each image can make, with a reason for the rest', () => {
    const counts = Object.fromEntries(Object.entries({ s2: S2, planet: PLANET, radar: RADAR }).map(([k, keys]) => [k, countFor(scene(keys))]));
    expect(counts.s2).toBeGreaterThan(200);
    expect(counts.planet).toBeGreaterThan(110);
    expect(counts.radar).toBeGreaterThan(8);
    for (const [keys, sensorId] of [[S2, 'sentinel2'], [S2, 'landsat'], [PLANET, 'file-planet8'], [RADAR, 'sentinel1'], [['red', 'green', 'blue'], 'file-named']] as [BandKey[], string][]) {
      for (const x of libraryFor(scene(keys, { sensorId }))) {
        expect(TOPICS.some((t) => t.id === x.topic), x.key).toBe(true);
        if (x.problem !== null) expect(x.problem, x.key).toMatch(/^[A-Z][^]*\.$/);
        else {
          expect(x.measure!.what, x.key).toMatch(/\.$/);
          expect(x.use, x.key).toMatch(/\.$/);
          expect(x.measure!.papers.length, x.key).toBeGreaterThan(0);
          expect(Boolean(x.measure!.high), x.key).toBe(Boolean(x.measure!.low));
        }
      }
    }
    // Raw brightness suits a ratio and not a formula with fixed numbers in it.
    const raw = libraryFor(scene(S2, { units: 'raw' }));
    expect(raw.find((x) => x.key === 'MSI')!.problem).toBeNull();
    expect(raw.find((x) => x.key === 'EVI2')!.problem).toMatch(/reflectance/);
    // Every name in the list is there once, and every entry stands somewhere.
    const list = libraryFor(scene(S2));
    expect(new Set(list.map((x) => x.key)).size).toBe(list.length);
    expect(list.reduce((n, x) => n + (x.entry ? 1 + x.also.length : 0), 0)).toBe(ENTRIES.length);
  });

  it('is found by short name, by plain word, by band and by author', () => {
    expect(found('ndvi')[0]).toBe('NDVI');
    expect(found('MSI')[0]).toBe('MSI');
    expect(found('moisture').length).toBeLessThan(25);
    expect(found('moisture')).toContain('NDMI');
    expect(found('snow').length).toBeGreaterThan(5);
    expect(found('red edge chlorophyll').length).toBeGreaterThan(2);
    expect(found('feyisa')).toEqual(expect.arrayContaining(['AWEInsh', 'AWEIsh']));
    expect(found('charcoal')).toContain('BAI');
    // A word for a whole topic finds all of it, but only where nothing better matches.
    expect(found('vineyards')).toEqual([]);
    expect(found('settlement').length).toBeGreaterThan(5);
    expect(found('')).toHaveLength(countFor(scene(S2)));
    // Another name for the same numbers leads to the one that stands for both.
    for (const e of ENTRIES.filter((x) => x.as)) expect(searchLibrary(libraryFor(scene([...S2, ...RADAR])), e.id).map((x) => x.key), e.id).toContain(e.as);
  });

  it('names the same best index in the card of two spots as at the top of the sorted list', () => {
    const s = scene(S2);
    const at = (i: number) => s.bands.map((b) => ({ key: b.key, label: b.label, value: b.data[i] }));
    const best = bestApart(s, at(0), at(2))!;
    const can = usable(libraryFor(s)).sort(byFame);
    const gaps = new Map(gapsBetween(s, can.map((x) => x.measure!), at(0), at(2)).map((g) => [g.measure.id, g]));
    const list = rankApart(can, gaps);
    expect(best.first.x.key).toBe(list[0].key);
    expect(best.usual!.x.key).toBe(list.find(isShort)!.key);
    expect(best.of).toBe(can.length);
  });

  it('sorts by what tells two places apart, as the map would show them', () => {
    const s = scene(S2);
    const at = (i: number) => s.bands.map((b) => ({ key: b.key, label: b.label, value: b.data[i] }));
    const all = usable(libraryFor(s)).map((x) => x.measure!);
    const gaps = gapsBetween(s, all, at(0), at(2));
    expect(gaps.length).toBeGreaterThan(200);
    for (const g of gaps) {
      expect(g.seen, g.measure.id).toBeGreaterThanOrEqual(0);
      expect(g.seen, g.measure.id).toBeLessThanOrEqual(1);
      expect(g.seen, g.measure.id).toBeLessThanOrEqual(g.gap + 1e-6);
    }
    expect(gaps.find((g) => g.measure.id === 'ndvi')!.seen).toBeGreaterThan(0.5);
    // This one looks at the short list alone.
    expect(MEASURES).toContain(compareReadings(s, at(0), at(2)).score!.measure);
  });

  it('works wherever a score does', () => {
    const s = scene(S2);
    expect(viewsFor(s, { picked: ['asi-MSI', 'ndvi', 'asi-CCI'] }).filter((v) => v.group === 'catalogue').map((v) => v.id)).toEqual(['asi-MSI']);
    expect(() => measureById('asi-nothing')).toThrow();
    // A worker does not have the list, and finds the score by its formula.
    for (const x of usable(libraryFor(s))) {
      const id = idForWorker(x.measure!);
      if (!x.measure!.id.startsWith('asi-')) expect(id).toBe(x.measure!.id);
      else {
        const f = readFormula(id.slice(id.indexOf(' = ') + 3));
        expect(Array.from(f.run(band)), x.key).toEqual(Array.from(x.measure!.compute(x.measure!.needs.map(band))));
      }
    }
  });

  it('knows a published formula when the user types it', () => {
    const typed = measureById(ownId('Mine', readFormula('swir1 / nir')));
    expect(typed.papers.map((p) => p.id)).toEqual(measureById('ferrous').papers.map((p) => p.id));
    const lesser = measureById(ownId('Mine', readFormula('(nir - blue) / (blue + nir)')));
    expect(lesser.what).toMatch(/\(BNDVI\)/);
    expect(lesser.papers.map((p) => p.id)).toContain('montero');
    expect(measureById(ownId('Mine', readFormula('nir'))).what).toMatch(/^Your own formula/);
    expect(everyMeasure().slice(0, MEASURES.length + MORE_MEASURES.length)).toEqual([...MEASURES, ...MORE_MEASURES]);
  });
});
