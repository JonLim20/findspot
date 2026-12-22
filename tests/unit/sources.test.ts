import { describe, expect, it } from 'vitest';
import { calibration, groupItems, rankCandidates, sensorById } from '../../src/sources/catalogue';
import { findDate, guessBands } from '../../src/sources/bandNames';

const file = (bandCount: number, extra: object = {}) => ({ bandCount, descriptions: Array<string | null>(bandCount).fill(null), bits: 16, float: false, tags: {}, hasAlpha: false, ...extra });

describe('recognising files', () => {
  it('tells four-band from eight-band PlanetScope and spots surface reflectance', () => {
    const eight = guessBands('20230415_031522_12_2489_3B_AnalyticMS_SR_8b_clip.tif', file(8));
    expect(eight.layout.id).toBe('planet8');
    expect(eight.units).toBe('reflectance');
    expect(eight.scale).toBe(1 / 10000);
    expect(eight.date).toBe('2023-04-15');
    const four = guessBands('20190415_031522_1027_3B_AnalyticMS_clip.tif', file(4));
    expect(four.layout.bands).toEqual(['blue', 'green', 'red', 'nir']);
    expect(four.units).toBe('raw');
    expect(four.notes.join()).toMatch(/surface reflectance/);
  });
  it('trusts names stored in the file', () => {
    const g = guessBands('stack.tif', file(3, { descriptions: ['B4 red', 'B8 NIR', 'B11 SWIR 1'] }));
    expect(g.layout.bands).toEqual(['red', 'nir', 'swir1']);
    expect(g.sure).toBe(true);
  });
  it('separates Planet’s two greens and the red edge by their stored names', () => {
    const g = guessBands('x.tif', file(8, { descriptions: ['coastal_blue', 'blue', 'green_i', 'green', 'yellow', 'red', 'rededge', 'nir'] }));
    expect(g.layout.bands).toEqual(['coastal', 'blue', 'greenI', 'green', 'yellow', 'red', 'rededge', 'nir']);
  });
  it('admits doubt', () => {
    expect(guessBands('mystery.tif', file(8)).sure).toBe(false);
    expect(guessBands('mystery.tif', file(5)).layout.id).toBe('unknown');
  });
  it('recognises photos, WorldView and elevation', () => {
    expect(guessBands('drone.tif', file(4, { bits: 8, hasAlpha: true })).layout.id).toBe('rgb');
    expect(guessBands('WV02_scene.tif', file(8)).layout.id).toBe('wv8');
    expect(guessBands('site_dtm.tif', file(1, { float: true, bits: 32 })).layout.kind).toBe('elevation');
  });
  it('warns about Planet’s mask file', () => {
    expect(guessBands('20230415_031522_12_2489_3B_udm2_clip.tif', file(8)).notes.join()).toMatch(/mask/);
  });
  it('ignores numbers that are not dates', () => {
    expect(findDate('20239915_x')).toBeNull();
    expect(findDate('2026:01:02 03:48:00')).toBe('2026-01-02');
  });
});

describe('archive pictures', () => {
  const s2 = sensorById('sentinel2');
  const [es, pc] = s2.archives;
  const square = (w: number, e: number) => ({ type: 'Polygon' as const, coordinates: [[[w, 0], [e, 0], [e, 1], [w, 1], [w, 0]]] });
  const item = (id: string, day: string, tile: string, cloud: number, baseline: string, geometry = square(0, 1), extra = {}) => ({
    id, geometry, assets: {}, properties: { datetime: `${day}T03:44:27Z`, platform: 'sentinel-2b', 'grid:code': tile, 'eo:cloud_cover': cloud, 's2:processing_baseline': baseline, ...extra },
  });
  const area: [number, number, number, number] = [0.1, 0.1, 0.9, 0.9];

  it('keeps only the newest processing of a tile', () => {
    const g = groupItems([item('a_0', '2020-01-14', 'T1', 0.06, '02.13'), item('a_1', '2020-01-14', 'T1', 0, '05.00')], s2, es, area);
    expect(g).toHaveLength(1);
    expect(g[0].items.map((i) => i.id)).toEqual(['a_1']);
  });
  it('joins neighbouring tiles from one pass', () => {
    const g = groupItems([item('l', '2026-01-02', 'T1', 0, '05.11', square(0, 0.5)), item('r', '2026-01-02', 'T2', 10, '05.11', square(0.5, 1))], s2, es, area);
    expect(g).toHaveLength(1);
    expect(g[0].coverage).toBe(1);
    expect(g[0].cloud).toBe(5);
  });
  it('puts clear, recent, complete pictures first', () => {
    const g = groupItems([
      item('cloudy', '2026-12-20', 'T1', 80, '05.11'),
      item('clear', '2026-11-20', 'T1', 1, '05.11'),
      item('partial', '2026-12-01', 'T1', 0, '05.11', square(0, 0.6)),
    ], s2, es, area);
    expect(rankCandidates(g, '2026-12-22').map((c) => c.items[0].id)).toEqual(['clear', 'partial', 'cloudy']);
  });
  it('applies the Sentinel-2 offset only where it is still in the data', () => {
    expect(calibration(s2, es, item('x', '2026-01-02', 'T1', 0, '05.11', undefined, { 'earthsearch:boa_offset_applied': true })).offset).toBe(0);
    expect(calibration(s2, es, item('x', '2026-01-02', 'T1', 0, '05.11', undefined, { 'earthsearch:boa_offset_applied': false })).offset).toBe(-0.1);
    expect(calibration(s2, pc, item('x', '2026-01-02', 'T1', 0, '05.11')).offset).toBe(-0.1);
    expect(calibration(s2, pc, item('x', '2020-01-02', 'T1', 0, '02.13')).offset).toBe(0);
  });
});
