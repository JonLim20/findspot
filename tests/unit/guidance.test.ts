import { describe, expect, it } from 'vitest';
import { judgeTest, notice, type Situation } from '../../src/core/checks';
import { readExamples, writeExamples } from '../../src/core/examples';
import { renderResult } from '../../src/core/render';
import { compareReadings } from '../../src/core/separate';
import type { AnalysisResult, Band, Scene } from '../../src/core/types';
import { viewOn, viewsFor } from '../../src/core/views';

const SIDE = 100;
/** Left half water, right half forest, with a strip of soil at the bottom. Values are typical surface reflectance. */
const GROUND = { water: [0.03, 0.04, 0.02, 0.01], forest: [0.02, 0.05, 0.03, 0.35], soil: [0.1, 0.14, 0.2, 0.28] };
const KEYS = ['blue', 'green', 'red', 'nir'] as const;
const kindAt = (i: number): keyof typeof GROUND => (Math.floor(i / SIDE) > 80 ? 'soil' : i % SIDE < 50 ? 'water' : 'forest');

function scene(more: Partial<Scene> = {}): Scene {
  const bands: Band[] = KEYS.map((key, b) => ({ key, label: key, data: Float32Array.from({ length: SIDE * SIDE }, (_, i) => GROUND[kindAt(i)][b] + ((i * 7) % 11) * 0.0005) }));
  return {
    id: 'x', title: 'x', date: '2026-01-02', sensorId: 'x', sensorName: 'x', kind: 'optical', units: 'reflectance',
    grid: { proj: '+proj=utm +zone=48 +datum=WGS84 +units=m +no_defs', epsg: 32648, left: 0, top: 0, resX: 10, resY: 10, width: SIDE, height: SIDE },
    bands, cloud: null, nativeRes: 10, credit: '', sources: [], notes: [], ...more,
  };
}
const read = (kind: keyof typeof GROUND) => KEYS.map((key, b) => ({ key, label: key, value: GROUND[kind][b] }));

describe('telling two places apart', () => {
  it('names the band and the score with the largest difference', () => {
    const d = compareReadings(scene(), read('water'), read('forest'));
    expect(d.alike).toBe(false);
    expect(d.band.label).toBe('nir');
    expect(['ndvi', 'ndwi', 'msavi']).toContain(d.score!.measure.id);
    expect(d.score!.gap).toBeGreaterThan(0.8);
  });
  it('says so when two places look the same', () => {
    expect(compareReadings(scene(), read('forest'), read('forest')).alike).toBe(true);
  });
  it('offers no score that the image cannot support', () => {
    const raw = scene({ units: 'raw' });
    expect(compareReadings(raw, read('soil'), read('forest')).score?.measure.needsReflectance).not.toBe(true);
  });
});

describe('things noticed before a run', () => {
  const at = (n: number, col: number, row: number, step = 0) => Array.from({ length: n }, (_, i) => ({ col: col + ((i * step) % 45), row: row + ((i * step) % 75) }));
  const ids = (x: Partial<Situation> & Pick<Situation, 'method'>): string[] => notice({ scene: scene(), hideCloud: true, ...x }).map((n) => n.id);

  it('is silent when nothing is wrong', () => {
    expect(ids({ method: 'group' })).toEqual([]);
    expect(ids({ method: 'teach', classes: [{ name: 'Water', at: at(8, 2, 2, 11) }, { name: 'Forest', at: at(8, 52, 2, 11) }] })).toEqual([]);
  });
  it('notices uneven classes, examples in one corner, and water that nobody named', () => {
    expect(ids({ method: 'teach', classes: [{ name: 'Forest', at: at(20, 52, 2, 11) }, { name: 'Soil', at: [{ col: 4, row: 95 }, { col: 30, row: 90 }, { col: 60, row: 92 }, { col: 80, row: 95 }, { col: 95, row: 85 }] }] })).toEqual(['uneven', 'water']);
    expect(ids({ method: 'teach', classes: [{ name: 'Water', at: at(6, 10, 10, 1) }, { name: 'Forest', at: at(6, 52, 2, 13) }] })).toEqual(['corner']);
  });
  it('notices other seasons, other directions and cloud on either date', () => {
    expect(ids({ method: 'compare', second: scene({ date: '2025-07-01' }) })).toEqual(['season']);
    expect(ids({ method: 'compare', second: scene({ date: '2025-01-20' }) })).toEqual([]);
    expect(ids({ method: 'compare', second: scene({ kind: 'radar' }), directions: ['ascending', 'descending'] })).toEqual(['direction']);
    const cloud = new Uint8Array(SIDE * SIDE).fill(1, 0, 2000);
    expect(ids({ method: 'compare', second: scene({ cloud }) })).toEqual(['second-cloud']);
  });
  it('notices cloud in the image, more so when it is left in', () => {
    const little = scene({ cloud: new Uint8Array(SIDE * SIDE).fill(1, 0, 500) });
    expect(ids({ method: 'group', scene: little })).toEqual([]);
    expect(ids({ method: 'group', scene: little, hideCloud: false })).toEqual(['cloud']);
  });
});

describe('examples in a file', () => {
  it('come back as they were', () => {
    const list = [{ name: 'Moat', color: '#2b7fe1', at: [103.866712, 13.412534] as [number, number] }];
    expect(readExamples(writeExamples(list))).toEqual(list);
  });
  it('can come from other programs', () => {
    const file = (properties: object, geometry: object) => JSON.stringify({ features: [{ type: 'Feature', properties, geometry }] });
    const point = { type: 'Point', coordinates: [10, 20] };
    expect(readExamples(file({ id: 3, LandCover: 'Forest' }, point))[0].name).toBe('Forest');
    expect(readExamples(file({ id: 3, kind_of: 'Pond' }, { type: 'MultiPoint', coordinates: [[10, 20], [11, 21]] }))).toHaveLength(2);
    expect(() => readExamples(file({ class: 'a' }, { type: 'Point', coordinates: [372800, 1487900] }))).toThrow(/longitude and latitude/);
    expect(() => readExamples(file({ id: 3 }, point))).toThrow(/no class/);
    expect(() => readExamples(file({ class: 'a' }, { type: 'Polygon', coordinates: [] }))).toThrow(/no points/);
    expect(() => readExamples('PK')).toThrow(/not GeoJSON/);
  });
});

describe('what lies on the map', () => {
  it('stripes only the unreliable places and leaves the rest of the picture clear', () => {
    const { grid } = scene();
    const n = grid.width * grid.height;
    const r = { grid, kind: 'classes', labels: new Uint8Array(n).fill(1), classes: [{ value: 1, name: 'a', color: '#112233', share: 1, areaM2: 1 }], unreliable: new Uint8Array(n).fill(1, n / 2) } as unknown as AnalysisResult;
    const out = renderResult(r, { onlyUnreliable: true });
    const shown = (from: number, to: number): number => Array.from({ length: to - from }, (_, i) => out[(from + i) * 4 + 3]).filter((a) => a > 0).length;
    expect(shown(0, n / 2)).toBe(0);
    expect(shown(n / 2, n) / (n / 2)).toBeCloseTo(3 / 7, 1);
  });
  it('falls back to a view the second picture has', () => {
    const a = scene();
    const plants = viewsFor(a).find((v) => v.id === 'plants')!;
    expect(viewOn(a, plants)).toBe(plants);
    const b = scene();
    b.bands = b.bands.filter((x) => x.key !== 'nir');
    expect(viewOn(b, plants).id).toBe('natural');
  });
});

describe('how good a trained map is, in plain words', () => {
  const names = ['Water', 'Trees', 'Soil'];
  it('calls a map weak when it is right about half the time, and names the two that it mixes up', () => {
    const j = judgeTest(names, [[2, 3, 1], [2, 3, 0], [1, 2, 3]])!;
    expect(j.good).toBe('weak');
    expect(j.say).toMatch(/do not rely/);
    expect(j.mixed).toMatch(/mixed up Water and Trees most often/);
  });
  it('is not taken in by one large class', () => {
    // 85% right, and naming everything Water would have done as well.
    expect(judgeTest(names, [[17, 0, 0], [2, 0, 0], [1, 0, 0]])!.good).toBe('weak');
  });
  it('praises a good map without sending the user back for more examples', () => {
    expect(judgeTest(names, [[10, 0, 0], [1, 9, 0], [0, 0, 10]])).toMatchObject({ good: 'good', mixed: null });
    expect(judgeTest(names, [[7, 3, 0], [2, 8, 0], [0, 2, 8]])!.good).toBe('fair');
    expect(judgeTest(names, [[0, 0, 0], [0, 0, 0], [0, 0, 0]])).toBeNull();
  });
});

describe('ground where nothing happened', () => {
  it('stays clear until the user wants it coloured or looks at it alone', () => {
    const r = { method: 'compare', kind: 'classes', plain: 3, grid: { width: 2, height: 1 }, labels: Uint8Array.from([3, 5]), classes: [{ value: 3, color: '#eeeeee' }, { value: 5, color: '#00aa00' }] } as unknown as AnalysisResult;
    const seen = (style: object): number[] => [3, 7].map((i) => renderResult(r, style)[i]);
    expect(seen({})).toEqual([0, 255]);
    expect(seen({ showPlain: true })).toEqual([255, 255]);
    expect(seen({ only: 3 })).toEqual([255, 0]);
  });
});
