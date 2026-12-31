import { afterEach, describe, expect, it, vi } from 'vitest';
import { calibration, isBurntOut, clearByMonth, groupItems, narrow, previewUrl, rankCandidates, reaches, sceneFacts, searchImages, SENSORS, sensorById, yearsOf, gapIn, joinTiles, finestOf, type Candidate } from '../../src/sources/catalogue';
import { mostPixels, mostPixelsWith, stepFor } from '../../src/sources/detail';
import { boxAround, gridBox, projForEpsg } from '../../src/core/geo';
import { writeGeoTiff } from '../../src/core/geotiffWrite';
import { openRaster } from '../../src/core/raster';
import type { Grid } from '../../src/core/types';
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
  it('knows a real PlanetScope file by the names of its bands and what the file says about itself', () => {
    const descriptions = ['coastal_blue', 'blue', 'green_i', 'green', 'yellow', 'red', 'rededge', 'nir'];
    const tags = { ImageDescription: '{"atmospheric_correction": {"aerosol_model": "continental"}}', DateTime: '2023:04:15 03:15:22' };
    const real = guessBands('20230415_031522_12_2489_3B_AnalyticMS_SR_8b_clip.tif', file(8, { descriptions, tags }));
    expect(real).toMatchObject({ sure: true, units: 'reflectance', date: '2023-04-15' });
    expect(real.layout.id).toBe('planet8');
    // The names win over Planet's usual order.
    const turned = guessBands('20230415_031522_12_2489_3B_AnalyticMS_SR_8b_clip.tif', file(8, { descriptions: descriptions.toReversed(), tags }));
    expect(turned.layout.id).toBe('named');
    expect(turned.layout.bands[0]).toBe('nir');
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

  const some = groupItems([item('jan', '2026-01-10', 'T1', 5, '05.11'), item('jul', '2025-07-10', 'T1', 60, '05.11'), item('mar', '2024-03-10', 'T1', 30, '05.11')], s2, es, area);
  const ids = (l: typeof some) => l.map((c) => c.items[0].id);

  it('lists what the user asked for, in the order they asked for', () => {
    const all = { months: [], maxCloud: 100, sort: 'best' as const };
    expect(ids(narrow(some, all))).toEqual(['jan', 'jul', 'mar']);
    expect(ids(narrow(some, { ...all, sort: 'oldest' }))).toEqual(['mar', 'jul', 'jan']);
    expect(ids(narrow(some, { ...all, sort: 'clearest' }))).toEqual(['jan', 'mar', 'jul']);
    expect(ids(narrow(some, { ...all, months: [3, 7] }))).toEqual(['jul', 'mar']);
    expect(ids(narrow(some, { ...all, maxCloud: 40 }))).toEqual(['jan', 'mar']);
  });
  it('goes by cloud over the area itself once that is known', () => {
    const checked = some.map((c) => (c.items[0].id === 'jul' ? { ...c, localCloud: 0 } : c));
    expect(ids(narrow(checked, { months: [], maxCloud: 10, sort: 'best' }))).toEqual(['jan', 'jul']);
  });
  it('counts clear pictures by month', () => {
    const m = clearByMonth(some);
    expect(m[0]).toEqual({ all: 1, clear: 1 });
    expect(m[6]).toEqual({ all: 1, clear: 0 });
  });
  it('names the satellite and tile for people who cite them', () => {
    expect(sceneFacts(groupItems([item('x', '2026-01-10', 'MGRS-48PUV', 5, '05.11')], s2, es, area)[0])).toEqual(['Sentinel-2B', 'tile 48PUV']);
    const mss = sensorById('landsatMss');
    const old = groupItems([{ ...item('LM02', '1976-01-16', '', 5, ''), properties: { datetime: '1976-01-16T03:00:00Z', platform: 'landsat-2', 'landsat:wrs_path': '136', 'landsat:wrs_row': '051', 'landsat:collection_category': 'T2' } }], mss, mss.archives[0], area);
    expect(sceneFacts(old[0])).toEqual(['Landsat 2', 'path 136, row 51', 'Tier 2']);
    expect(previewUrl(old[0], area)).toMatch(/bbox\/0\.10000,0\.10000,0\.90000,0\.90000\/.*collection=landsat-c2-l1&item=LM02/);
  });
});

describe('the catalogue', () => {
  it('says who made every source, where it is read from, its bands and its years', () => {
    for (const x of SENSORS) {
      expect(x.provider, x.id).toBeTruthy();
      expect(x.archives[0].host, x.id).toBeTruthy();
      expect(x.about, x.id).toMatch(/^https:/);
      expect(Object.keys(x.archives[0].assets).length, x.id).toBeGreaterThan(0);
    }
    expect(yearsOf(sensorById('landsatMss'))).toBe('1972 to 2013');
    expect(yearsOf(sensorById('sentinel2'))).toBe('2015 to now');
  });
  it('knows which places a regional source reaches', () => {
    expect(reaches(sensorById('naip'), [-90.1, 38.6, -90, 38.7])).toBe(true);
    expect(reaches(sensorById('naip'), [103.8, 13.3, 103.9, 13.5])).toBe(false);
    expect(reaches(sensorById('sentinel2'), [103.8, 13.3, 103.9, 13.5])).toBe(true);
  });
});

describe('searching an archive', () => {
  afterEach(() => vi.unstubAllGlobals());
  const s2 = sensorById('sentinel2');
  const scene = (n: number, scheme = 'https') => ({
    id: `scene-${n}`,
    geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] },
    assets: Object.fromEntries(['coastal', 'blue', 'green', 'red', 'rededge1', 'nir', 'swir16', 'swir22'].map((k) => [k, { href: `${scheme}://files/${k}.tif` }])),
    properties: { datetime: new Date(Date.UTC(2020, 0, n)).toISOString(), 'grid:code': 'T1' },
  });

  it('reads every page, following the archive’s own bookmark', async () => {
    const asked: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      asked.push(body);
      const start = body.next ? 201 : 1;
      const features = Array.from({ length: body.next ? 30 : 200 }, (_, i) => scene(start + i));
      return { ok: true, json: async () => ({ features, links: body.next ? [] : [{ rel: 'next', body: { next: 'second' } }] }) };
    });
    const seen: number[] = [];
    const { found, archive } = await searchImages(s2, [0.1, 0.1, 0.9, 0.9], '2020-01-01', '2020-12-31', undefined, (n) => seen.push(n));
    expect(found).toHaveLength(230);
    expect(archive).toBe('Earth Search');
    expect(seen).toEqual([200, 230]);
    expect(asked[1]).toMatchObject({ next: 'second', collections: ['sentinel-2-l2a'] });
  });
  it('turns to the next archive when the first one never answers', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (url: string, { signal }: { signal: AbortSignal }) =>
      url.includes('earth-search')
        ? new Promise((_, fail) => signal.addEventListener('abort', () => fail(signal.reason)))
        : Promise.resolve({ ok: true, json: async () => ({ features: [] }) }),
    );
    const search = searchImages(s2, [0.1, 0.1, 0.9, 0.9], '2020-01-01', '2020-12-31');
    await vi.advanceTimersByTimeAsync(31_000);
    expect((await search).archive).toBe('Planetary Computer');
    vi.useRealTimers();
  });
  it('leaves out scenes whose files a browser cannot open', async () => {
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ features: [scene(1), scene(2, 's3')] }) }));
    const { found } = await searchImages(s2, [0.1, 0.1, 0.9, 0.9], '2020-01-01', '2020-12-31');
    expect(found.map((c) => c.date)).toEqual(['2020-01-01']);
  });
});

describe('how much detail an image is opened with', () => {
  const place = (km: number) => boxAround([103.87, 13.41], km);
  it('keeps the satellite’s own pixels for as long as the computer can hold them', () => {
    const plenty = mostPixelsWith(32);
    expect([12, 30, 60].map((km) => stepFor(place(km), 10, plenty))).toEqual([1, 1, 1]);
    expect(stepFor(place(70), 10, plenty)).toBe(2);
    expect(stepFor(place(60), 10, mostPixelsWith(4))).toBe(2);
    // Some browsers do not tell how much memory there is.
    expect(mostPixelsWith(undefined)).toBe(mostPixelsWith(8));
  });
  it('never makes a picture longer than a graphics card can show', () => {
    expect(stepFor([103, 13.4, 104.5, 13.41], 10, 40e6)).toBe(2);
  });
  it('goes by the sharpest of the aerial photos, which have become sharper over the years', () => {
    const photos = [1, 0.3, 0.6].map((gsd) => ({ items: [{ properties: { gsd } }] })) as unknown as Candidate[];
    expect(finestOf(sensorById('naip'), photos)).toBe(0.3);
    expect(finestOf(sensorById('naip'), [])).toBe(1);
    expect(finestOf(sensorById('sentinel2'), photos)).toBe(10);
  });
  it('gives an image with many bands fewer pixels', () => {
    expect(mostPixels(8)).toBe(mostPixels(3));
    expect(mostPixels(16)).toBe(mostPixels(8) / 2);
  });
});

describe('joining the tiles of one pass', () => {
  const whole: Grid = { proj: projForEpsg(32648)!, epsg: 32648, left: 400_000, top: 1_500_000, resX: 10, resY: 10, width: 60, height: 40 };
  const tile = async (left: number, width: number, value: number) => {
    const grid = { ...whole, left: whole.left + left * 10, width };
    const file = await writeGeoTiff({ grid, data: new Float32Array(width * 40).fill(value), description: 'test' });
    const [w, s, e, n] = gridBox(grid);
    return { file: new Blob([file]), geometry: { type: 'Polygon' as const, coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } };
  };
  it('finds the gap that is left', () => {
    const v = new Float32Array(20);
    expect(gapIn(v, { width: 5, height: 4 })).toBeNull();
    v[7] = v[13] = NaN;
    expect(gapIn(v, { width: 5, height: 4 })).toEqual({ left: 2, top: 1, width: 2, height: 2 });
  });
  it('starts with the tile that shows most, and reads the others only where it left a gap', async () => {
    const tiles = { small: await tile(35, 25, 1000), large: await tile(0, 45, 3000) };
    const c = {
      id: 'x', sensor: sensorById('sentinel2'), archive: { ...sensorById('sentinel2').archives[0] }, date: '2026-01-02', cloud: 0, coverage: 1,
      items: Object.entries(tiles).map(([id, t]) => ({ id, geometry: t.geometry, assets: { red: { href: id } }, properties: { 'proj:epsg': 32648, 'earthsearch:boa_offset_applied': true } })),
    } as Candidate;
    const opened: string[] = [];
    const [red] = await joinTiles(c, 'red', [0], whole, async (href) => {
      opened.push(href);
      return openRaster(tiles[href as keyof typeof tiles].file);
    });
    expect(opened).toEqual(['large', 'small']);
    expect(red.some((v) => v !== v)).toBe(false);
    expect([red[0], red[44], red[45], red[59], red[39 * 60 + 50]].map((v) => Number(v.toFixed(4)))).toEqual([0.3, 0.3, 0.1, 0.1, 0.1]);
  });
});

describe('small pictures of bright ground', () => {
  const picture = (...pixels: number[][]) => Uint8ClampedArray.from(pixels.flat());
  it('counts desert that has turned full white in red, and leaves cloud and dark ground alone', () => {
    const [desert, cloud, field, none] = [[255, 230, 170, 255], [255, 255, 255, 255], [60, 80, 50, 255], [0, 0, 0, 0]];
    expect(isBurntOut(picture(desert, desert, field, field))).toBe(true);
    expect(isBurntOut(picture(cloud, cloud, cloud, field))).toBe(false);
    expect(isBurntOut(picture(field, field, none, none))).toBe(false);
    expect(isBurntOut(picture(none))).toBe(false);
  });
});
