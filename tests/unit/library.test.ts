import { describe, expect, it } from 'vitest';
import { ENTRIES, INDEX_PAPERS } from '../../src/core/awesome';
import { inText } from '../../src/core/describe';
import { readFormula } from '../../src/core/formula';
import { EXAMPLES, reflects } from '../../src/core/ground';
import { ownId } from '../../src/core/indices';
import { bestApart, byFame, citationsFor, countFor, entryOf, everyMeasure, isShort, lessonOf, libraryFor, onSensor, rankApart, sayingOf, searchLibrary, SOURCE, TOPICS, type Listed } from '../../src/core/library';
import { computeMeasure, idForWorker, measureById, MEASURES, MORE_MEASURES } from '../../src/core/measures';
import { cite, paper, PAPERS, reference, type PaperId } from '../../src/core/papers';
import { compareReadings, gapsBetween } from '../../src/core/separate';
import type { BandKey, Scene } from '../../src/core/types';
import { viewsFor } from '../../src/core/views';
import awesome from './fixtures/awesome-values.json';

const LETTERS: Partial<Record<BandKey, string>> = { coastal: 'A', blue: 'B', greenI: 'G1', green: 'G', yellow: 'Y', red: 'R', rededge: 'RE1', rededge2: 'RE2', rededge3: 'RE3', nir: 'N', nirNarrow: 'N2', swir1: 'S1', swir2: 'S2', heat: 'T', vv: 'VV', vh: 'VH' };
const ground = awesome.ground as Record<string, number>[];
/** A band on the made-up ground. Findspot has radar in decibels and the catalogue as plain strength. */
const band = (k: BandKey): Float32Array => Float32Array.from(ground, (g) => (k === 'vv' || k === 'vh' ? 10 * Math.log10(g[LETTERS[k]!]) : g[LETTERS[k]!]));

const S2: BandKey[] = ['blue', 'green', 'red', 'rededge', 'nir', 'swir1', 'swir2'];
const LANDSAT: BandKey[] = ['blue', 'green', 'red', 'nir', 'swir1', 'swir2'];
/** What the archives hold beside those, and Findspot reads only when an index asks. */
const S2_MORE: BandKey[] = ['rededge2', 'rededge3', 'nirNarrow'];
const bands = (keys: BandKey[]) => keys.map((key) => ({ key, label: key, data: band(key) }));
const PLANET: BandKey[] = ['coastal', 'blue', 'greenI', 'green', 'yellow', 'red', 'rededge', 'nir'];
const RADAR: BandKey[] = ['vv', 'vh'];
function scene(keys: BandKey[], more: Partial<Scene> = {}): Scene {
  return {
    id: 't', title: 't', date: null, sensorId: 'sentinel2', sensorName: 't', kind: keys.includes('vv') ? 'radar' : 'optical', units: keys.includes('vv') ? 'decibels' : 'reflectance',
    grid: { proj: 'EPSG:4326', left: 0, top: 0, resX: 1, resY: 1, width: ground.length, height: 1 },
    bands: bands(keys), cloud: null, nativeRes: 1, credit: '', sources: [], notes: [], ...more,
  };
}
const usable = (list: Listed[]): Listed[] => list.filter((x) => !x.problem);
const found = (words: string, on = scene(S2)): string[] => usable(searchLibrary(libraryFor(on), words)).map((x) => x.key);

describe('the index catalogue', () => {
  /** Told apart from the catalogue on purpose, or written with wavelengths or a kernel that its formula only names. */
  const OTHERWISE = ENTRIES.filter((e) => e.corrected || typeof e.typed === 'object' || e.stretch || ['NBUI', 'FDI'].includes(e.id) || e.care?.includes('kernel')).map((e) => e.id);
  const compared = ENTRIES.filter((e) => typeof e.typed === 'string' && !OTHERWISE.includes(e.id));

  it('gives the numbers that its own formulas give', () => {
    expect(compared.length).toBeGreaterThan(260);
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
    expect(at('mND705', 0)).toBeCloseTo((ground[0].RE2 - ground[0].RE1) / (ground[0].RE2 + ground[0].RE1 - 2 * ground[0].A), 4);
    expect(at('mSR705', 0)).toBeCloseTo((ground[0].RE2 - ground[0].A) / (ground[0].RE1 - ground[0].A), 4);
    expect(ENTRIES.filter((e) => e.corrected).map((e) => e.id).sort()).toEqual(['AWEInsh', 'NDDI', 'VARI700', 'mND705', 'mSR705']);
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
    expect(measureById('asi-FDI').compute(measureById('asi-FDI').needs.map(band))[0]).toBeCloseTo(g.N - (g.RE2 + (10 * (g.S1 - g.RE2) * (832.8 - 664.6)) / (1613.7 - 664.6)), 4);
    const landsat = scene(LANDSAT, { sensorId: 'landsat7' });
    expect(onSensor(fai('sentinel2').id, landsat)).toBe(fai('landsat').id);
    expect(onSensor('ndvi', landsat)).toBe('ndvi');
    expect(onSensor('asi-MSI', landsat)).toBe('asi-MSI');
    // PlanetScope has no shortwave infrared, so it has no version of its own.
    expect(libraryFor(scene(PLANET, { sensorId: 'file-planet8' })).find((x) => x.key === 'FAI')!.problem).toMatch(/^Needs shortwave infrared 1/);
  });

  it('waits for bands that the archive can still give, and says so where it cannot', () => {
    const get = (s: Scene, key: string): Listed => libraryFor(s).find((x) => x.key === key)!;
    const s = scene(S2, { canRead: S2_MORE });
    const before = countFor(s);
    expect(before).toBeGreaterThan(countFor(scene(S2)) + 20);
    expect(get(s, 'MTCI')).toMatchObject({ problem: null, waits: ['rededge2'] });
    expect(get(s, 'NDVI').waits).toEqual([]);
    // One formula takes the narrow band where there is one, and the wide one where there is none.
    expect(get(s, 'SeLI').measure!.needs).toContain('nirNarrow');
    expect(get(scene(S2), 'SeLI').measure!.needs).toContain('nir');
    expect(get(scene(S2), 'SeLI').measure!.what).toMatch(/High where near-infrared is strong/);
    s.more = bands(S2_MORE);
    expect(get(s, 'MTCI').waits).toEqual([]);
    expect(countFor(s)).toBe(before);
    const g = ground[0];
    const m = get(s, 'MTCI').measure!;
    expect(computeMeasure(m, s)[0]).toBeCloseTo((g.RE2 - g.RE1) / (g.RE1 - g.R), 4);
    expect(viewsFor(s, { picked: [m.id] }).some((v) => v.id === m.id)).toBe(true);
    // A band that came back empty is one that the picture does not have.
    expect(get(scene(S2, { canRead: [], more: [] }), 'MTCI').problem).toMatch(/^Needs red edge 2, which this image does not have/);
    const mosaic = { from: '', to: '' } as unknown as Scene['mosaic'];
    expect(get(scene(S2, { mosaic }), 'MTCI').problem).toMatch(/Open a single date/);
  });

  it('puts heat on the scale that each paper used', () => {
    const s = scene(LANDSAT, { sensorId: 'landsat', canRead: ['heat'] });
    expect(libraryFor(s).filter((x) => x.waits.length).length).toBeGreaterThan(16);
    s.more = bands(['heat']);
    const g = ground[3];
    const score = (key: string): number => computeMeasure(libraryFor(s).find((x) => x.key === key)!.measure!, s)[3];
    const T = (g.T - 240) / 164;
    expect(score('NBUI')).toBeCloseTo(((g.S1 - g.N) * 510) / (10 * Math.sqrt(510 * (g.S1 + T))) - (1.5 * (g.N - g.R)) / (g.N + g.R + 0.5) - (g.G - g.S1) / (g.G + g.S1), 3);
    // Heat from the coolest to the hottest ground of this image, and light on a scale of the same length.
    const x = libraryFor(s).find((y) => y.key === 'NDISIr')!;
    const [, cool, hot] = /@(\d+)-(\d+)$/.exec(x.measure!.id)!.map(Number);
    expect([cool, hot]).toEqual([291, 319]);
    const [t, rest] = [(g.T - cool) / (hot - cool), (2 * (g.R + g.N + g.S1)) / 3];
    expect(score('NDISIr')).toBeCloseTo((t - rest) / (t + rest), 4);
    // Compared with another date, it keeps the numbers of the first, and in another image it takes new ones.
    expect(onSensor(x.measure!.id, scene(LANDSAT, { sensorId: 'landsat', canRead: ['heat'] }))).toBe(x.measure!.id);
    expect(onSensor('asi-NDISIr@280-300', s)).toBe(x.measure!.id);
    expect(entryOf(x.measure!.id)!.id).toBe('NDISIr');
  });

  it('explains every index: its bands, its formula, and where it misleads', () => {
    for (const e of ENTRIES) {
      if (e.as) {
        expect(sayingOf(e), e.id).toMatch(/[.]$/);
        expect(lessonOf(undefined, entryOf(`asi-${e.as}`)), e.id).not.toBeNull();
        continue;
      }
      const lesson = lessonOf(undefined, e)!;
      expect(lesson, e.id).not.toBeNull();
      expect(lesson.length, e.id).toBe(e.why ? 2 : 3);
      // Whole, plain sentences.
      for (const part of lesson) expect(part, e.id).toMatch(/^[^a-z][^—–;]{20,}[.]$/);
    }
    for (const m of [...MEASURES, ...MORE_MEASURES]) expect(lessonOf(m.id, entryOf(m.id)), m.id).toHaveLength(3);
    // No two share a text, or somebody forgot to write one.
    const texts = ENTRIES.filter((e) => !e.as).map((e) => lessonOf(undefined, e)!.join(' '));
    expect(new Set(texts).size).toBe(texts.length);
    // What misleads comes first wherever a result is explained.
    expect(measureById('asi-MSI').misleads.startsWith(lessonOf('asi-MSI', entryOf('asi-MSI'))![2]!)).toBe(true);
  });

  it('gives a score on the common ground that explains it', () => {
    for (const e of ENTRIES.filter((x) => !x.as && !x.why)) {
      const id = typeof e.typed === 'object' ? `asi-${e.id}@sentinel2` : e.stretch ? `asi-${e.id}@292-315` : (e.built ?? `asi-${e.id}`);
      const m = measureById(id);
      const kinds = EXAMPLES[e.topic];
      const scores = computeMeasure(m, { bands: m.needs.map((k) => ({ key: k, label: k, data: Float32Array.from(kinds, (g) => reflects(g, k)) })) });
      expect(scores.filter(Number.isFinite).length, e.id).toBeGreaterThanOrEqual(3);
      expect(new Set(scores).size, e.id).toBeGreaterThan(1);
    }
  });

  it('does not let a few wild pixels use up the colours', () => {
    expect(measureById('asi-S2REP').usualStyle).toEqual({ range: [705, 735] });
    expect(measureById('asi-MSI').usualStyle).toBeUndefined();
    const wild = ENTRIES.filter((e) => e.care?.includes('wild') && typeof e.typed === 'string' && !e.built);
    expect(wild.length).toBeGreaterThan(10);
    for (const e of wild) expect(measureById(`asi-${e.id}`).usualStyle, e.id).toEqual({ cut: 0.05 });
  });

  it('keeps the capitals of abbreviations and of proper names within a sentence', () => {
    expect(['Sentinel-2 Red-Edge Position', 'Modified MCARI', 'Ashburn Vegetation Index', 'WorldView Water Index', 'Plant health', 'Disease-Water Stress Index'].map(inText)).toEqual(['Sentinel-2 red-edge position', 'modified MCARI', 'Ashburn vegetation index', 'WorldView water index', 'plant health', 'disease-water stress index']);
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
    for (const [keys, sensorId] of [[S2, 'sentinel2'], [S2, 'landsat'], [[...S2, 'coastal', ...S2_MORE], 'sentinel2'], [[...LANDSAT, 'heat'], 'landsat'], [PLANET, 'file-planet8'], [RADAR, 'sentinel1'], [['red', 'green', 'blue'], 'file-named']] as [BandKey[], string][]) {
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
    for (const e of ENTRIES.filter((x) => x.as)) expect(searchLibrary(libraryFor(scene([...S2, ...S2_MORE, 'heat', ...RADAR])), e.id).map((x) => x.key), e.id).toContain(e.as);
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
