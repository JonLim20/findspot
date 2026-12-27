import { describe, expect, it } from 'vitest';
import { COVER, coverBits, dropMissed, dropSpecks, EMPTY, grow, mean, median } from '../../src/core/composite';
import { boxAround, projForEpsg } from '../../src/core/geo';
import { writeGeoTiff } from '../../src/core/geotiffWrite';
import { openRaster } from '../../src/core/raster';
import type { BandKey, Grid, LngLatBox } from '../../src/core/types';
import { guessBands } from '../../src/sources/bandNames';
import { partsRead, sensorById, type Candidate } from '../../src/sources/catalogue';
import { choosePictures, coverOf, expectLooks, judge, likeliest, megabytes, pixelOf, usualBlend, type Choosing } from '../../src/sources/mosaic';
import { blendRows, type BlendInput } from '../../src/worker/blend';
import { runners } from '../../src/worker/jobs';
import { seededRandom } from '../../src/core/stats';

const ALL = { cloud: true, thin: true, shadow: true, snow: true };
const s2 = sensorById('sentinel2');

const picture = (date: string, cloud = 0, orbit?: string): Candidate => ({
  id: date + (orbit ?? ''),
  sensor: s2,
  archive: s2.archives[0],
  items: [{ id: date, geometry: { type: 'Polygon', coordinates: [] }, assets: {}, properties: { datetime: `${date}T03:00:00Z`, 'sat:orbit_state': orbit } }],
  date,
  cloud,
  coverage: 1,
});

describe('cloud maps', () => {
  it('reads Sentinel-2 classes and Landsat bits as the same kinds of cover', () => {
    expect([0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((v) => coverOf('scl', v))).toEqual([
      COVER.outside, COVER.faulty, COVER.shadow, 0, 0, 0, 0, COVER.cloud, COVER.cloud, COVER.thin, COVER.snow,
    ]);
    // Values from the USGS table: fill, clear land, clear water, cloud with high confidence, cloud shadow, snow, and cirrus.
    expect([1, 21824, 21952, 22280, 23888, 30048, 54596].map((v) => coverOf('qa_pixel', v))).toEqual([
      COVER.outside, 0, 0, COVER.cloud, COVER.shadow, COVER.snow, COVER.thin,
    ]);
    expect(coverOf('scl', NaN)).toBe(COVER.outside);
  });
  it('never uses faulty pixels, whatever the user keeps', () => {
    expect(coverBits({ cloud: false, thin: false, shadow: false, snow: false })).toBe(COVER.faulty | COVER.outside);
  });
  it('widens a mask by a set distance, also at the edges', () => {
    const m = new Uint8Array(49);
    m[24] = 1;
    expect(grow(m, 7, 7, 2).reduce((a, b) => a + b, 0)).toBe(25);
    const corner = new Uint8Array(49);
    corner[0] = 1;
    expect(grow(corner, 7, 7, 1).reduce((a, b) => a + b, 0)).toBe(4);
    expect(grow(corner, 7, 7, 20).reduce((a, b) => a + b, 0)).toBe(49);
  });
  it('drops specks, such as roofs, and leaves a real cloud its outline', () => {
    const m = new Uint8Array(400);
    m[21] = 1;
    for (let y = 8; y < 16; y++) for (let x = 8; x < 16; x++) m[y * 20 + x] = 1;
    const kept = dropSpecks(m, 20, 20, 2);
    expect(kept[21]).toBe(0);
    expect(kept.reduce((a, b) => a + b, 0)).toBe(64);
  });
});

describe('combining dates', () => {
  const use = (n: number): Uint8Array[] => Array.from({ length: n }, () => new Uint8Array([1]));
  const stack = (...v: number[]): Int16Array[] => v.map((x) => new Int16Array([x]));

  it('takes the average and the middle value of what is there', () => {
    expect(mean(stack(100, 200, 600), use(3))[0]).toBe(300);
    expect(median(stack(100, 200, 600), use(3))[0]).toBe(200);
    expect(mean(stack(100, EMPTY, 300), use(3))[0]).toBe(200);
    expect(median(stack(EMPTY, EMPTY), use(2))[0]).toBeNaN();
  });
  it('averages radar as echo strength, not as decibels', () => {
    // 0 dB and -10 dB are strengths of 1 and 0.1, so the average is 0.55, which is -2.6 dB and not -5.
    expect(mean(stack(0, -1000), use(2), true)[0]).toBeCloseTo(-259.6, 0);
  });
  it('takes white cloud and dark shadow for missed cover, and leaves a harvested field alone', () => {
    // Six dates at three places: cloud on date 1, shadow on date 2, and a harvest on date 3.
    const flat = (v: number): Int16Array[] => Array.from({ length: 6 }, () => new Int16Array([v, v, v]));
    const b = { blue: flat(500), green: flat(700), red: flat(600), nir: flat(3000), swir: flat(2000) };
    for (const [k, v] of [['blue', 2000], ['green', 2200], ['red', 2100]] as const) b[k][1][0] = v;
    for (const [k, v] of [['nir', 1000], ['swir', 700]] as const) b[k][2][1] = v;
    for (const [k, v] of [['blue', 900], ['green', 1300], ['red', 1800]] as const) b[k][3][2] = v;
    const u = Array.from({ length: 6 }, () => new Uint8Array([1, 1, 1]));
    expect(dropMissed(b, u, { brighter: 400, darker: 400 })).toBe(2);
    expect(u.map((x) => [...x])).toEqual([[1, 1, 1], [0, 1, 1], [1, 0, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1]]);
  });

  const input = (part: Partial<BlendInput>): BlendInput => ({
    blend: 'mean',
    keys: ['green', 'nir'] as BandKey[],
    bands: [
      [100, 200, 900].map((v) => new Int16Array([v, v])),
      [3000, 3100, 5000].map((v) => new Int16Array([v, v])),
    ],
    cover: [new Uint8Array([0, 0]), new Uint8Array([0, 0]), new Uint8Array([0, COVER.cloud])],
    width: 2,
    height: 1,
    mask: { remove: ALL, margin: 0, specks: 0 },
    findMissed: false,
    fewest: 1,
    decibels: false,
    scale: 10_000,
    ...part,
  });
  const run = async (part: Partial<BlendInput>) => runners.mosaic(input(part), () => {});

  it('counts the clear dates behind each pixel and hides places with too few', async () => {
    const out = await run({ fewest: 3 });
    expect([...out.looks]).toEqual([3, 2]);
    expect([...out.hidden]).toEqual([0, 1]);
    expect(out.bands[0][0]).toBeCloseTo(0.04, 5);
    expect(out.bands[0][1]).toBeCloseTo(0.015, 5);
  });
  it('takes the newest clear date, or the most typical one, whole', async () => {
    const newest = await run({ blend: 'newest' });
    expect([...newest.bands[0]].map((v) => Math.round(v * 1e4))).toEqual([900, 200]);
    expect([...newest.bands[1]].map((v) => Math.round(v * 1e4))).toEqual([5000, 3100]);
    const typical = await run({ blend: 'typical' });
    expect(Math.round(typical.bands[0][0] * 1e4)).toBe(200);
    expect(Math.round(typical.bands[1][0] * 1e4)).toBe(3100);
    // The coarse coastal blue comes along, and does not change which date that is.
    const bands = [...input({}).bands, [900, 200, 900].map((v) => new Int16Array([v, v]))];
    const three = await run({ blend: 'typical', keys: ['green', 'nir', 'coastal'], bands });
    expect(three.bands.map((b) => Math.round(b[0] * 1e4))).toEqual([200, 3100, 200]);
  });
  it('leaves a place blank when no date is clear there', async () => {
    const out = await run({ cover: [COVER.cloud, COVER.thin, COVER.snow].map((c) => new Uint8Array([0, c])) });
    expect(out.looks[1]).toBe(0);
    expect(out.hidden[1]).toBe(1);
    expect(out.bands[0][1]).toBeNaN();
  });
  it('drops a date at a pixel where any band is missing, so that bands never mix dates', async () => {
    const bands = input({}).bands;
    bands[1][0][0] = EMPTY;
    expect([...(await run({ bands })).looks]).toEqual([2, 2]);
  });
  it('gives the same picture whether it is made whole or in pieces, down to the cloud edges', async () => {
    const [width, height, dates] = [37, 210, 7];
    const random = seededRandom(4);
    const bands = ['green', 'blue', 'red'].map(() => Array.from({ length: dates }, () => Int16Array.from({ length: width * height }, () => 500 + random() * 200 + (random() < 0.02 ? 3000 : 0))));
    // Clouds of every size, some of them small enough to pass for roofs.
    const cover = Array.from({ length: dates }, () => {
      const c = new Uint8Array(width * height);
      for (let k = 0; k < 12; k++) {
        const [x, y, r] = [random() * width, random() * height, 1 + random() * 9];
        for (let i = 0; i < c.length; i++) if (Math.hypot((i % width) - x, Math.floor(i / width) - y) < r) c[i] = COVER.cloud;
      }
      return c;
    });
    const all = input({ keys: ['green', 'blue', 'red'] as BandKey[], bands, cover, width, height, mask: { remove: ALL, margin: 4, specks: 3 }, findMissed: true, fewest: 2 });
    const { looked, dropped, ...whole } = blendRows(all, 0, 0);
    expect(dropped).toBeGreaterThan(20);
    expect(await runners.mosaic(all, () => {})).toEqual({ ...whole, missed: dropped / looked });
  });
});

describe('choosing dates', () => {
  const every = (days: number, n: number, cloud: (i: number) => number) => Array.from({ length: n }, (_, i) => judge({ candidate: picture(new Date(Date.UTC(2025, 0, 1 + i * days)).toISOString().slice(0, 10), cloud(i)), cover: null }, ALL));
  const o: Choosing = { maxCloud: 50, months: null, most: 4, pick: 'spread', byHand: new Map() };
  const dates = (l: { candidate: Candidate }[]) => l.map((g) => g.candidate.date);

  it('goes by cloud over the area and by what the user wants removed', () => {
    const cover = new Uint8Array([0, COVER.cloud, COVER.snow, COVER.outside]);
    expect(judge({ candidate: picture('2025-01-01'), cover }, ALL).cloudy).toBeCloseTo(66.7, 1);
    expect(judge({ candidate: picture('2025-01-01'), cover }, { ...ALL, snow: false }).cloudy).toBeCloseTo(33.3, 1);
    expect(judge({ candidate: picture('2025-01-01'), cover }, ALL).clear).toBe(0.25);
  });
  it('spreads dates over the period, though the clearest all lie at the start', () => {
    const list = every(10, 36, (i) => (i < 9 ? 0 : 30));
    const { chosen, passed } = choosePictures(list, o);
    expect(passed).toHaveLength(36);
    expect(new Set(dates(chosen).map((d) => Math.floor((Number(d!.slice(5, 7)) - 1) / 3))).size).toBe(4);
    expect(dates(choosePictures(list, { ...o, pick: 'clearest' }).chosen).at(-1)! < '2025-04').toBe(true);
    expect(dates(choosePictures(list, { ...o, pick: 'newest' }).chosen)[0]! > '2025-11').toBe(true);
  });
  it('obeys the cloud limit, the months, and above all the user’s own hand', () => {
    const list = every(10, 36, (i) => (i % 2 ? 80 : 10));
    expect(choosePictures(list, o).passed).toHaveLength(18);
    expect(dates(choosePictures(list, { ...o, months: new Set([3]) }).chosen).every((d) => d!.startsWith('2025-03'))).toBe(true);
    const byHand = new Map([['2025-01-11', true], ['2025-01-01', false]]);
    const { chosen } = choosePictures(list, { ...o, byHand });
    expect(chosen).toHaveLength(4);
    expect(dates(chosen)).toContain('2025-01-11');
    expect(dates(chosen)).not.toContain('2025-01-01');
  });
  it('keeps to one direction of flight for radar', () => {
    const list = ['ascending', 'descending', 'ascending'].map((d, i) => judge({ candidate: picture(`2025-01-0${i + 1}`, 0, d), cover: null }, ALL));
    expect(choosePictures(list, { ...o, pass: 'ascending' }).chosen).toHaveLength(2);
  });
  it('checks only so many pictures of a very long list, and only in the months wanted', () => {
    const long = every(1, 700, (i) => i % 90).map((g) => g.candidate);
    expect(likeliest(long.slice(0, 50), null)).toHaveLength(50);
    const some = likeliest(long, null);
    expect(some).toHaveLength(200);
    expect(some[0].date! < '2025-01-10' && some.at(-1)!.date! > '2026-11-15').toBe(true);
    expect(likeliest(long, new Set([6])).every((c) => c.date!.slice(5, 7) === '06')).toBe(true);
  });
  it('foretells how many clear dates each place will get', () => {
    const maps = [[0, 0, COVER.cloud], [0, COVER.shadow, COVER.cloud], [0, 0, COVER.outside]].map((c) => ({ candidate: picture('2025-01-01'), cover: new Uint8Array(c) }));
    expect(expectLooks(maps, ALL)).toEqual({ usual: 2, worst: 0 });
    expect(expectLooks([{ ...maps[0], cover: null }], ALL)).toBeNull();
  });
  it('asks for less data at coarser detail', () => {
    const area: [number, number, number, number] = [103.83, 13.38, 103.9, 13.45];
    const list = [picture('2025-01-01'), picture('2025-02-01')];
    expect(megabytes(list, area, 40)).toBeLessThan(megabytes(list, area, 10) / 3);
  });
  it('counts what is read twice where the tiles of a picture overlap', () => {
    const tile = (w: number, e: number) => ({ geometry: { type: 'Polygon', coordinates: [[[w, 13], [e, 13], [e, 14], [w, 14], [w, 13]]] } }) as unknown as Candidate['items'][number];
    const [west, east] = [tile(103, 103.7), tile(103.6, 104.5)];
    const onWest: LngLatBox = [103.1, 13.1, 103.5, 13.5];
    expect(partsRead([west, east], onWest)).toEqual([onWest]);
    // The tile that shows most comes first, and the other is read only where that one leaves a gap.
    const parts = partsRead([west, east], [103.4, 13.1, 104.36, 13.5]);
    expect(parts).toHaveLength(2);
    expect(parts[0][0]).toBeCloseTo(103.6);
    expect(parts[1][2]).toBeCloseTo(103.6);
    // An area that no single tile spans from top to bottom or side to side is read in part twice.
    const corner = (w: number, s: number) => ({ geometry: { type: 'Polygon', coordinates: [[[w, s], [w + 1, s], [w + 1, s + 1], [w, s + 1], [w, s]]] } }) as unknown as Candidate['items'][number];
    const four = [corner(103, 13), corner(103.9, 13), corner(103, 13.9), corner(103.9, 13.9)];
    const area: LngLatBox = [103.47, 13.47, 104.43, 14.43];
    const size = ([w, s, e, n]: LngLatBox): number => (e - w) * (n - s);
    expect(partsRead(four, area).reduce((sum, b) => sum + size(b), 0)).toBeGreaterThan(size(area) * 1.03);
  });
  it('gives larger pixels to more dates, because all of them are held at once', () => {
    const area = boxAround([103.87, 13.41], 40);
    expect(pixelOf(s2, area, 1, 1)).toBe(10);
    expect(pixelOf(s2, area, 1, 40)).toBe(20);
    expect(pixelOf(s2, boxAround([103.87, 13.41], 11), 1, 40)).toBe(10);
    expect(pixelOf(s2, area, 2, 1)).toBe(20);
  });
  it('starts from the average, except for photos that are not calibrated', () => {
    expect(usualBlend(s2)).toBe('mean');
    expect(usualBlend(sensorById('sentinel1'))).toBe('mean');
    expect(usualBlend(sensorById('naip'))).toBe('newest');
  });
});

describe('the image file', () => {
  it('keeps every band, its values and its name, and is recognised when opened again', async () => {
    const grid: Grid = { proj: projForEpsg(32648)!, epsg: 32648, left: 372800, top: 1487900, resX: 10, resY: 10, width: 70, height: 130 };
    const data = [0.1, 0.2, 0.3].map((v) => new Float32Array(70 * 130).fill(v));
    data[1][5] = NaN;
    const names = ['Green', 'Red', 'Near-infrared'];
    const bytes = await writeGeoTiff({ grid, data, names, description: 'A mosaic & more' });
    const r = await openRaster(new Blob([bytes]));
    expect([r.width, r.height, r.bandCount]).toEqual([70, 130, 3]);
    expect(r.descriptions).toEqual(names);
    const guess = guessBands('mosaic-bands.tif', r);
    expect(guess.layout.bands).toEqual(['green', 'red', 'nir']);
    expect(guess.sure).toBe(true);
  });
});
