import { DOMParser } from '@xmldom/xmldom';
import { unzipSync, strFromU8 } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { pixelSizeM, projForEpsg } from '../../src/core/geo';
import { polygonsOf, rowOf, writePolygons, type RangeName } from '../../src/core/polygons';
import { seededRandom } from '../../src/core/stats';
import { barsOf, countPatches, intoRanges, naturalBreaks, patchAt, patchesOf, placeLimits, spreadOf } from '../../src/core/threshold';
import type { Grid, LngLat } from '../../src/core/types';
import { readVectorFiles } from '../../src/sources/vectors';

beforeAll(() => void Object.assign(globalThis, { DOMParser }));

const W = 90;
const H = 60;
const grid: Grid = { proj: projForEpsg(32648)!, epsg: 32648, left: 372800, top: 1487900, resX: 10, resY: 10, width: W, height: H };

/** Three kinds of ground: 0.1 with a round pond of 0.7 that holds an island, and a bar of 0.4, all with a little noise. */
const random = seededRandom(3);
const values = Float32Array.from({ length: W * H }, (_, i) => {
  const [x, y] = [i % W, Math.floor(i / W)];
  const far = Math.hypot(x - 30, y - 30);
  return (far < 15 && far > 6 ? 0.7 : x > 60 && x < 80 && y > 10 && y < 50 ? 0.4 : 0.1) + (random() - 0.5) * 0.06;
});

/** The scatter inside the ranges that some limits leave. */
function scatter(list: number[], limits: number[]): number {
  const parts = [...limits, Infinity].map((to, i) => list.filter((v) => v < to && v >= (limits[i - 1] ?? -Infinity)));
  return parts.reduce((sum, p) => sum + p.reduce((n, v) => n + (v - p.reduce((a, b) => a + b, 0) / p.length) ** 2, 0), 0);
}

describe('limits between ranges', () => {
  const x = spreadOf(values, null)!;
  it('describes how the values are spread', () => {
    expect(x.count).toBe(W * H);
    expect(x.least).toBeCloseTo(Math.min(...values), 6);
    expect(x.most).toBeCloseTo(Math.max(...values), 6);
    expect(x.mean).toBeCloseTo(values.reduce((a, b) => a + b, 0) / values.length, 5);
    expect(barsOf(x, x.least, x.most, 20).reduce((a, b) => a + b, 0)).toBe(x.sorted.length);
  });
  it('leaves out what is hidden or empty', () => {
    const hide = Uint8Array.from(values, (v) => (v > 0.3 ? 1 : 0));
    expect(spreadOf(values, hide)!.most).toBeLessThan(0.3);
    expect(spreadOf(new Float32Array(9).fill(NaN), null)).toBeNull();
  });
  it('finds the gaps between kinds of ground with natural breaks', () => {
    const [a, b] = placeLimits(x, 3, 'breaks');
    expect(a).toBeGreaterThan(0.14);
    expect(a).toBeLessThan(0.36);
    expect(b).toBeGreaterThan(0.44);
    expect(b).toBeLessThan(0.66);
  });
  it('leaves no more scatter than any other limits, as natural breaks promise', () => {
    const list = Array.from({ length: 80 }, () => Math.round(random() ** 2 * 40));
    const sorted = Float64Array.from(list).sort();
    const found = scatter(list, naturalBreaks({ sorted, low: sorted[0], high: sorted[79] }, 3));
    let best = Infinity;
    for (let i = 1; i <= 40; i++) for (let j = i + 1; j <= 40; j++) best = Math.min(best, scatter(list, [i - 0.5, j - 0.5].filter((l) => list.some((v) => v < l) && list.some((v) => v >= l))));
    expect(found).toBeCloseTo(best, 6);
  });
  it('gives the threshold of Otsu for two ranges', () => {
    const [cut] = naturalBreaks(x, 2);
    // Otsu: the most scatter between the two sides.
    const between = (t: number): number => {
      const [low, high] = [values.filter((v) => v < t), values.filter((v) => v >= t)];
      const mean = (l: Float32Array): number => l.reduce((a, b) => a + b, 0) / l.length;
      return (low.length * high.length * (mean(low) - mean(high)) ** 2) / values.length ** 2;
    };
    for (let t = 0.12; t < 0.7; t += 0.02) expect(between(cut)).toBeGreaterThanOrEqual(between(t) - 1e-6);
  });
  it('places equal steps, equal areas and steps of the standard deviation', () => {
    const [equal] = placeLimits(x, 2, 'equal');
    expect(equal).toBeCloseTo((x.low + x.high) / 2, 2);
    const areas = placeLimits(x, 4, 'areas');
    const labels = intoRanges(values, null, areas);
    for (let k = 1; k <= 4; k++) expect(labels.filter((l) => l === k).length / values.length).toBeCloseTo(0.25, 1);
    const steps = placeLimits(x, 4, 'steps');
    expect(steps[0]).toBeCloseTo(x.mean, 2);
  });
  it('makes no empty ranges where there are few different values', () => {
    const two = spreadOf(Float32Array.from({ length: 100 }, (_, i) => (i < 40 ? 1 : 2)), null)!;
    for (const by of ['breaks', 'areas'] as const) expect(placeLimits(two, 5, by).length).toBe(1);
    expect(placeLimits(spreadOf(new Float32Array(50).fill(3), null)!, 3, 'breaks')).toEqual([]);
  });
});

describe('ranges and patches', () => {
  it('gives a value on a limit to the range above it', () => {
    expect([...intoRanges(new Float32Array([-1, 0, 0.5, 1, NaN, 7]), new Uint8Array([0, 0, 0, 0, 0, 1]), [0, 1])]).toEqual([1, 2, 2, 3, 0, 0]);
  });
  const labels = intoRanges(values, null, [0.25, 0.55]);
  it('numbers patches that touch along a side, and no others', () => {
    // Two pixels that meet at a corner, and a U whose arms only meet at the bottom.
    const small = Uint8Array.from([1, 0, 2, 0, 2, 0, 1, 2, 0, 2, 0, 0, 2, 2, 2]);
    const p = patchesOf(small, 5);
    expect(p.count).toBe(3);
    expect([...p.ids]).toEqual([1, 0, 2, 0, 2, 0, 3, 2, 0, 2, 0, 0, 2, 2, 2]);
    expect([...p.pixels]).toEqual([0, 1, 7, 1]);
  });
  it('agrees with a slow count on random ground', () => {
    const noise = Uint8Array.from({ length: 40 * 30 }, () => Math.floor(random() * 3));
    const p = patchesOf(noise, 40);
    const sizes = new Map<number, number>();
    for (let i = 0; i < noise.length; i++) if (noise[i]) sizes.set(p.ids[i], p.pixels[p.ids[i]]);
    expect(sizes.size).toBe(p.count);
    for (let i = 0; i < noise.length; i += 7) expect(patchAt(noise, 40, i)).toBe(noise[i] ? p.pixels[p.ids[i]] : 0);
  });
  it('counts pixels and patches of each range', () => {
    const { counts } = countPatches(labels, W, { ranges: 3, keep: [true, true, true], tidy: 0, smallest: 1 });
    expect(counts.map((c) => c.patches)).toEqual([2, 1, 1]); // The island in the pond is a patch of its own.
    expect(counts[1].pixels).toBe(19 * 39);
    expect(counts.reduce((n, c) => n + c.pixels, 0)).toBe(W * H);
  });
  it('leaves out small patches and the ranges nobody asked for', () => {
    const { labels: left, counts } = countPatches(labels, W, { ranges: 3, keep: [true, false, true], tidy: 0, smallest: 200 });
    expect(counts[0]).toMatchObject({ patches: 1, dropped: 1 }); // The island.
    expect(counts[0].droppedPixels).toBeGreaterThan(80);
    expect(counts[1]).toMatchObject({ patches: 0, pixels: 19 * 39 });
    expect(left.some((l) => l === 2)).toBe(false);
    expect(left[30 * W + 30]).toBe(0);
  });
});

describe('polygons of ranges', () => {
  const labels = intoRanges(values, null, [0.25, 0.55]);
  const ranges: RangeName[] = [['Dry, bare', '#c99655', 0.07, 0.25], ['Mittlere Böschung', '#6aad58', 0.25, 0.55], ['Water', '#2f87bd', 0.55, 0.73]].map(([name, color, from, to], i) => ({ value: i + 1, name, color, from, to }) as RangeName);
  const list = polygonsOf({ labels, values, grid, ranges });
  const px = pixelSizeM(grid);
  /** Area by the shoelace formula, in square metres of the image's own map system. */
  const flat = (ring: LngLat[]): number => {
    const [lng, lat] = ring[0];
    const k = 111320 * Math.cos((lat * Math.PI) / 180);
    const p = ring.map(([x, y]) => [(x - lng) * k, (y - lat) * 110574]);
    return p.reduce((sum, [x, y], i) => sum + (i ? (p[i - 1][0] * y - x * p[i - 1][1]) / 2 : 0), 0);
  };
  it('has one for each patch, with its area, edge and average', () => {
    expect(list.length).toBe(4);
    const pond = list.find((p) => p.range.name === 'Water')!;
    expect(pond.rings.length).toBe(2);
    expect(pond.mean).toBeCloseTo(0.7, 1);
    expect(pond.areaM2).toBeCloseTo(pond.pixels * px.x * px.y, 3);
    // The outside runs anticlockwise and holds the hole, so the two areas add up to that of the pixels.
    expect(flat(pond.rings[0])).toBeGreaterThan(0);
    expect(flat(pond.rings[1])).toBeLessThan(0);
    expect(pond.rings.reduce((n, r) => n + flat(r), 0) / pond.areaM2).toBeCloseTo(1, 1);
    const bar = list.find((p) => p.range.value === 2)!;
    expect(bar.edgeM).toBeCloseTo(2 * (19 * px.x + 39 * px.y), 1);
    expect(bar.cut).toBe(false);
    expect(list[0].cut).toBe(true);
    expect(list.map((p) => p.id)).toEqual([1, 2, 3, 4]);
  });
  it('writes GeoJSON that holds the same table', () => {
    const file = JSON.parse(strFromU8(writePolygons(list, 'geojson', 'x', 'x')));
    expect(file.features.length).toBe(4);
    expect(file.features[3].properties).toEqual(rowOf(list[3]));
    expect(JSON.parse(strFromU8(writePolygons([], 'geojson', 'x', 'x'))).features).toEqual([]);
  });
  it('writes a shapefile and KML that open again as they were', async () => {
    const zip = writePolygons(list, 'shapefile', 'ranges', 'x');
    expect(Object.keys(unzipSync(zip)).sort()).toEqual(['ranges.cpg', 'ranges.dbf', 'ranges.prj', 'ranges.shp', 'ranges.shx']);
    const kml = writePolygons(list, 'kml', 'ranges', 'Ranges');
    const file = (name: string, bytes: Uint8Array<ArrayBuffer>) => ({ name, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer });
    const read = await readVectorFiles([file('ranges.zip', zip)]);
    const again = await readVectorFiles([file('ranges.kml', kml)]);
    for (const back of [read, again]) expect(back.layers.flatMap((l) => l.features).length).toBe(4);
    const rows = read.layers[0].features;
    const pond = rows.find((f) => f.properties.RANGE_NO === 3)!;
    expect(pond.properties.NAME).toBe('Water');
    expect(pond.properties.AREA_M2).toBeCloseTo(list.find((p) => p.range.value === 3)!.areaM2, 0);
    expect(rows.some((f) => f.properties.NAME === 'Mittlere Böschung')).toBe(true);
    expect(JSON.stringify(pond)).toContain(String(list.find((p) => p.range.value === 3)!.rings[1][0][0]));
  });
});
