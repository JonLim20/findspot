import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findChange } from '../../src/core/change';
import { sayArea, seasonGap } from '../../src/core/describe';
import { applyForest, countVotes, familiarGround, growTrees, joinLessons, packPixels, trainForest, unlikeExamples, type TrainingSet } from '../../src/core/forest';
import { boxSizeKm, gridCorners, gridForArea, lngLatToPixel, MOST_ACROSS, parseCoordinates, pixelSizeM, pixelToLngLat, projForEpsg, utmEpsg } from '../../src/core/geo';
import { writeGeoTiff } from '../../src/core/geotiffWrite';
import { guessFamily, nameGroups } from '../../src/core/groups';
import { kmeans } from '../../src/core/kmeans';
import { computeMeasure, MEASURES, measureById, measureProblem } from '../../src/core/measures';
import { pca } from '../../src/core/pca';
import { openRaster, readOntoGrid } from '../../src/core/raster';
import { largestPatches } from '../../src/core/spots';
import { boxMean, percentiles, seededRandom, tidyLabels, validMask } from '../../src/core/stats';
import { bestMeasure, GOALS, suggestMethods } from '../../src/core/suggest';
import { hexToRgb } from '../../src/core/render';
import { terrain } from '../../src/core/terrain';
import type { Band, Grid } from '../../src/core/types';

const utm48: Grid = { proj: projForEpsg(32648)!, epsg: 32648, left: 372800, top: 1487900, resX: 10, resY: 10, width: 800, height: 720 };
const bandsOf = (keys: string[]): Band[] => keys.map((k) => ({ key: k as Band['key'], label: k, data: new Float32Array([0.2]) }));

describe('map positions', () => {
  it('returns to the same pixel after a trip through longitude and latitude', () => {
    for (const [col, row] of [[0, 0], [799, 719], [400, 123]]) {
      expect(lngLatToPixel(utm48, pixelToLngLat(utm48, col, row))).toEqual({ col, row });
    }
  });
  it('puts Angkor Wat where it is', () => {
    const p = lngLatToPixel(utm48, [103.8667, 13.4125])!;
    expect(p.col).toBeGreaterThan(430);
    expect(p.col).toBeLessThan(470);
    expect(p.row).toBeGreaterThan(470);
    expect(p.row).toBeLessThan(500);
  });
  it('measures pixels in true metres, in UTM and in Web Mercator', () => {
    expect(pixelSizeM(utm48).x).toBeCloseTo(10, 1);
    const merc: Grid = { proj: projForEpsg(3857)!, epsg: 3857, left: 0, top: 8399737.9 + 500, resX: 10, resY: 10, width: 100, height: 100 };
    expect(pixelSizeM(merc).x).toBeCloseTo(5, 1); // 60 degrees north: half scale
  });
  it('chooses larger pixels for larger areas', () => {
    const src = { proj: utm48.proj, epsg: 32648, resX: 10, resY: 10, originX: 300000, originY: 1500000 };
    const small = gridForArea([103.85, 13.4, 103.88, 13.42], src, 1_000_000);
    const large = gridForArea([103.3, 12.8, 104.0, 13.5], src, 1_000_000);
    expect(small.resX).toBe(10);
    expect(large.resX).toBeGreaterThan(50);
    expect(large.width * large.height).toBeLessThan(1_050_000);
    expect((small.left - 300000) % 10).toBe(0);
    // A long, thin strip has few pixels, but no graphics card could show all of it at once.
    const strip = gridForArea([103, 13.4, 104.5, 13.41], src, 40_000_000);
    expect(strip.width).toBeLessThanOrEqual(MOST_ACROSS);
    expect(strip.resX).toBe(20);
  });
  it('finds the right UTM zone on both sides of the equator', () => {
    expect(utmEpsg([103.8, 1.35])).toBe(32648);
    expect(utmEpsg([-70, -30])).toBe(32719);
  });
  it('reads typed coordinates and rejects impossible ones', () => {
    expect(parseCoordinates('13.4125, 103.8667')).toEqual([103.8667, 13.4125]);
    expect(parseCoordinates('30.5 S 70.2 W')).toEqual([-70.2, -30.5]);
    expect(parseCoordinates('Angkor Wat')).toBeNull();
    expect(parseCoordinates('113, 20')).toBeNull();
  });
  it('reads degrees, minutes and seconds in the ways people write them', () => {
    const ways = ['34°33\'36"N 38°16\'2"E', '34°33′36″N, 38°16′2″E', '34° 33\' 36" N 38° 16\' 2" E', 'N34°33\'36" E38°16\'2"', '34 33 36 N 38 16 02 E', '34 33 36, 38 16 2', '34º33\'36\'\' 38º16\'2\'\'', '38°16\'2"E 34°33\'36"N', '34°33.6\'N 38°16.0333\'E'];
    for (const w of ways) {
      const p = parseCoordinates(w);
      expect(p?.[0], w).toBeCloseTo(38.26722, 4);
      expect(p?.[1], w).toBeCloseTo(34.56, 4);
    }
    expect(parseCoordinates('13°24\'S 72°30\'W')).toEqual([-72.5, -13.4]);
    expect(parseCoordinates('-33.5 -70.2')).toEqual([-70.2, -33.5]);
    for (const no of ['34°75\'0"N 38°0\'0"E', '34 N 38 S', '10 E 20 E', '34°33\'36"N', '12 34 56', 'Route 66', '1, 2, 3', '34.5 30 N 38 10 E']) expect(parseCoordinates(no), no).toBeNull();
  });
  it('sizes boxes in kilometres', () => {
    const c = gridCorners(utm48);
    const s = boxSizeKm([c[3][0], c[3][1], c[1][0], c[1][1]]);
    expect(s.width).toBeCloseTo(8, 0);
    expect(s.height).toBeCloseTo(7.2, 0);
  });
});

describe('reading and writing GeoTIFFs', () => {
  const file = new Blob([readFileSync('public/practice/angkor-2026-01-02.tif')]);
  it('reads the practice image, its bands and its place', async () => {
    const r = await openRaster(file);
    expect([r.width, r.height, r.bandCount, r.epsg]).toEqual([800, 720, 7, 32648]);
    expect(r.descriptions).toEqual(['blue', 'green', 'red', 'rededge', 'nir', 'swir1', 'swir2']);
    const [red, nir] = await readOntoGrid(r, [2, 4], utm48);
    const at = lngLatToPixel(utm48, [103.8596, 13.4125])!; // moat west of Angkor Wat
    const i = at.row * 800 + at.col;
    expect((nir[i] - red[i]) / (nir[i] + red[i])).toBeLessThan(0.3);
    const j = 300 * 800 + 450; // forest inside Angkor Thom
    expect((nir[j] - red[j]) / (nir[j] + red[j])).toBeGreaterThan(0.6);
  });
  it('gives nearly the same values when read onto another projection', async () => {
    const r = await openRaster(file);
    const [direct] = await readOntoGrid(r, [4], utm48);
    const lngLat: Grid = { proj: projForEpsg(4326)!, epsg: 4326, left: 103.84, top: 13.44, resX: 0.0001, resY: 0.0001, width: 300, height: 300 };
    const [moved] = await readOntoGrid(r, [4], lngLat);
    let same = 0;
    for (let k = 0; k < moved.length; k += 97) {
      const p = lngLatToPixel(utm48, pixelToLngLat(lngLat, k % 300, Math.floor(k / 300)))!;
      if (direct[p.row * 800 + p.col] === moved[k]) same++;
    }
    expect(same / Math.ceil(moved.length / 97)).toBeGreaterThan(0.97);
  });
  it('reads rows that run straight the short way, and to the same values', async () => {
    const r = await openRaster(file);
    // The least turn sends it down the longer way that turned images need.
    const [a, , c, , e, f] = r.affine;
    const turned = { ...r, affine: [a, 1e-9, c, 1e-9, e, f] as typeof r.affine };
    const grids: Grid[] = [utm48, { ...utm48, left: utm48.left - 700, top: utm48.top + 300 }, { ...utm48, resX: 30, resY: 30, width: 266, height: 240 }, { ...utm48, resX: 4, resY: 4, left: utm48.left + 1001, width: 500, height: 400 }];
    for (const smooth of [false, true]) {
      for (const grid of grids) {
        const [short, long] = await Promise.all([r, turned].map((x) => readOntoGrid(x, [1, 4], grid, { smooth })));
        for (const b of [0, 1]) {
          let far = 0;
          for (let i = 0; i < short[b].length; i++) if (Number.isNaN(short[b][i]) !== Number.isNaN(long[b][i]) || Math.abs(short[b][i] - long[b][i]) > 0.01) far++;
          expect(far).toBe(0);
        }
      }
    }
  });
  it('leaves blanks outside the image', async () => {
    const r = await openRaster(file);
    const [b] = await readOntoGrid(r, [0], { ...utm48, left: utm48.left - 4000 });
    expect(Number.isNaN(b[0])).toBe(true);
    expect(Number.isNaN(b[401])).toBe(false);
  });
  it('writes labels and scores that read back unchanged and in place', async () => {
    const grid: Grid = { ...utm48, width: 130, height: 150 };
    const labels = Uint8Array.from({ length: 130 * 150 }, (_, i) => i % 5);
    const scores = Float32Array.from(labels, (l, i) => (l === 0 ? NaN : i / 7));
    for (const data of [labels, scores]) {
      const bytes = await writeGeoTiff({ grid, data, colours: new Map([[1, '#ff0000']]), description: 'Test – é' });
      const r = await openRaster(new Blob([bytes]));
      expect(r.epsg).toBe(32648);
      expect(r.affine).toEqual([10, 0, 372800, 0, -10, 1487900]);
      const [back] = await readOntoGrid(r, [0], grid);
      for (const i of [1, 77, 9999, 19499]) {
        if (data[i] !== data[i] || (data instanceof Uint8Array && data[i] === 0)) expect(Number.isNaN(back[i])).toBe(true);
        else expect(back[i]).toBeCloseTo(data[i], 3);
      }
    }
  });
  it('explains itself when a file is not a map image', async () => {
    await expect(openRaster(new Blob(['hello, not a tiff']))).rejects.toThrow(/GeoTIFF/);
  });
});

/** Two or more clouds of points in three bands. */
function blobs(perClass: number, centres: number[][], sd = 0.03): { bands: Float32Array[]; truth: Uint8Array } {
  const random = seededRandom(3);
  const gauss = (): number => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const n = perClass * centres.length;
  const bands = centres[0].map(() => new Float32Array(n));
  const truth = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const c = i % centres.length;
    truth[i] = c;
    centres[c].forEach((v, b) => (bands[b][i] = v + gauss() * sd));
  }
  return { bands, truth };
}

describe('methods', () => {
  const centres = [[0.1, 0.1, 0.5], [0.3, 0.3, 0.3], [0.05, 0.1, 0.02]];

  it('Group separates clearly different ground and gives the same map each time', () => {
    const { bands, truth } = blobs(2000, centres);
    const mask = validMask(bands);
    const a = kmeans(bands, mask, 3);
    const b = kmeans(bands, mask, 3);
    expect(a.labels).toEqual(b.labels);
    const seen = new Map<number, Set<number>>();
    truth.forEach((t, i) => seen.set(t, (seen.get(t) ?? new Set()).add(a.labels[i])));
    expect(a.counts.reduce((x, y) => x + y, 0)).toBe(6000);
    // Each true kind falls almost entirely in one group.
    for (let t = 0; t < 3; t++) {
      const counts = [0, 0, 0, 0];
      truth.forEach((x, i) => x === t && counts[a.labels[i]]++);
      expect(Math.max(...counts) / 2000).toBeGreaterThan(0.98);
    }
  });

  it('Group does not let bands that repeat each other outvote the rest', () => {
    // Two kinds of ground of every brightness. Six bands show the brightness and only the seventh tells them apart.
    const random = seededRandom(5);
    const n = 4000;
    const light = Float64Array.from({ length: n }, random);
    const kind = Uint8Array.from({ length: n }, () => (random() < 0.5 ? 0 : 1));
    const bands = Array.from({ length: 7 }, (_, b) => Float32Array.from(light, (v, i) => (b < 6 ? 0.1 + 0.1 * v : 0.3 + 0.03 * v + 0.05 * kind[i]) + 0.004 * (random() - 0.5)));
    const r = kmeans(bands, validMask(bands), 4);
    const mixed = [1, 2, 3, 4].map((g) => {
      const of = kind.filter((_, i) => r.labels[i] === g);
      const share = of.reduce((a, b) => a + b, 0) / of.length;
      return Math.min(share, 1 - share);
    });
    expect(Math.max(...mixed)).toBeLessThan(0.05);
  });

  it('Group copes with a band that is there twice or never changes, and gives the average of each group', () => {
    const { bands } = blobs(1000, centres);
    const all = [...bands, bands[0].slice(), new Float32Array(3000).fill(0.2)];
    const r = kmeans(all, validMask(all), 3);
    expect(r.counts.every((c) => c > 900)).toBe(true);
    r.centres.forEach((c, g) => {
      const of = all[2].filter((_, i) => r.labels[i] === g + 1);
      expect(c[2]).toBeCloseTo(of.reduce((a, b) => a + b, 0) / of.length, 5);
      expect(c[3]).toBe(c[0]);
      expect(c[4]).toBeCloseTo(0.2, 5);
    });
  });

  it('Group leaves blank pixels blank', () => {
    const { bands } = blobs(500, centres);
    bands[1][10] = NaN;
    const r = kmeans(bands, validMask(bands), 3);
    expect(r.labels[10]).toBe(0);
  });

  it('Teach learns from a few clicks and scores itself on clicks it has not seen', () => {
    const { bands, truth } = blobs(3000, centres);
    const x: number[] = [];
    const y: number[] = [];
    const group: number[] = [];
    for (let i = 0; i < 90; i++) {
      for (let k = 0; k < 3; k++) {
        const p = (i + k * 90) % truth.length;
        bands.forEach((b) => x.push(b[p]));
        y.push(truth[p]);
        group.push(i);
      }
    }
    const t: TrainingSet = { x: Float32Array.from(x), y: Uint8Array.from(y), group: Int32Array.from(group), features: 3, classes: 3 };
    const forest = trainForest(t, { trees: 40 });
    const right = forest.confusion.reduce((s, row, i) => s + row[i], 0);
    const all = forest.confusion.flat().reduce((a, b) => a + b, 0);
    expect(all).toBe(90);
    expect(right / all).toBeGreaterThan(0.95);
    expect(forest.importance.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    const { labels, unsure } = applyForest(forest, bands, validMask(bands));
    let hits = 0;
    truth.forEach((c, i) => (hits += labels[i] === c + 1 ? 1 : 0));
    expect(hits / truth.length).toBeGreaterThan(0.95);
    expect(unsure.reduce((a, b) => a + b, 0) / truth.length).toBeLessThan(0.05);
  });

  it('Teach grows the same trees however the work is shared, and walks them without a wrong turn', () => {
    const { bands, truth } = blobs(400, [[0.1, 0.2, 0.3], [0.2, 0.2, 0.2], [0.15, 0.25, 0.25]]);
    const rows = Array.from({ length: 120 }, (_, i) => i * 7);
    const t: TrainingSet = { x: Float32Array.from(rows.flatMap((i) => bands.map((b) => b[i]))), y: Uint8Array.from(rows.map((i) => truth[i])), group: Int32Array.from(rows), features: 3, classes: 3 };
    const whole = trainForest(t, { trees: 23 });
    expect(joinLessons(t, [growTrees(t, 0, 4), growTrees(t, 4, 5), growTrees(t, 5, 23)])).toEqual(whole);

    const { nodes, votes, roots } = whole.trees;
    // Values exactly on a threshold go left, and so does -0 where the threshold is 0.
    bands[0][5] = -0;
    bands[1][6] = NaN;
    const mask = validMask(bands);
    const { x, at } = packPixels(bands, mask);
    expect(at).toHaveLength(mask.length - 1);
    for (let i = 0; i < 30; i++) x[i * 3 + nodes[0]] = nodes[1];
    const counted = countVotes(whole.trees, x);
    counted.forEach((v, p) => {
      const sums = [0, 0, 0];
      for (const root of roots) {
        let k = root;
        while (nodes[k * 4 + 2]) k += x[p * 3 + nodes[k * 4]] <= nodes[k * 4 + 1] ? 1 : 1 + nodes[k * 4 + 3];
        for (let c = 0; c < 3; c++) sums[c] += votes[k * 3 + c];
      }
      const win = sums.indexOf(Math.max(...sums));
      expect(v).toBe(win * 2 ** 24 + sums[win]);
    });
  });

  it('Teach admits when ground looks like nothing it was shown', () => {
    const { bands, truth } = blobs(1000, centres);
    const rows = Array.from({ length: 60 }, (_, i) => i);
    const t: TrainingSet = {
      x: Float32Array.from(rows.flatMap((i) => bands.map((b) => b[i]))),
      y: Uint8Array.from(rows.map((i) => truth[i])),
      group: Int32Array.from(rows),
      features: 3,
      classes: 3,
    };
    const forest = trainForest(t, { trees: 30 });
    bands.forEach((b) => (b[2999] = 0.95)); // snow-white roof, never taught
    const unlike = unlikeExamples(familiarGround(t, forest.importance), bands, validMask(bands));
    expect(unlike[2999]).toBe(1);
    const share = unlike.reduce((a, b) => a + b, 0) / unlike.length;
    expect(share).toBeLessThan(0.12);
  });

  it('Teach reports poor scores when the classes cannot be told apart', () => {
    const { bands } = blobs(300, [[0.2, 0.2, 0.2], [0.2, 0.2, 0.2]]);
    const rows = Array.from({ length: 80 }, (_, i) => i);
    const f = trainForest({ x: Float32Array.from(rows.flatMap((i) => bands.map((b) => b[i]))), y: Uint8Array.from(rows.map((i) => i % 2)), group: Int32Array.from(rows), features: 3, classes: 2 });
    const right = f.confusion[0][0] + f.confusion[1][1];
    expect(right / 80).toBeLessThan(0.7);
  });

  it('Compare finds a real change and ignores a shift shared by the whole area', () => {
    const random = seededRandom(5);
    const n = 10_000;
    const before = Float32Array.from({ length: n }, () => 0.5 + (random() - 0.5) * 0.04);
    const after = Float32Array.from(before, (v, i) => v + 0.15 + (random() - 0.5) * 0.04 - (i < 200 ? 0.5 : 0));
    const mask = new Uint8Array(n).fill(1);
    const r = findChange(before, after, mask, { strict: 3, floor: 0.08, removeShift: true });
    expect(r.shift).toBeCloseTo(0.15, 1);
    expect(Array.from(r.labels.slice(0, 200)).every((l) => l <= 2)).toBe(true);
    expect(Array.from(r.labels.slice(200)).filter((l) => l !== 3).length).toBeLessThan(20);
  });

  it('Compare reports nothing when nothing changed', () => {
    const v = Float32Array.from({ length: 1000 }, (_, i) => i / 1000);
    const r = findChange(v, v.slice(), new Uint8Array(1000).fill(1), { strict: 3, floor: 0.08, removeShift: true });
    expect(new Set(r.labels)).toEqual(new Set([3]));
  });

  it('calls a place that stayed the same unchanged, even for a score without a smallest difference', () => {
    const before = new Float32Array(1000).fill(720);
    const after = before.slice();
    after.fill(712, 0, 40);
    const { labels } = findChange(before, after, new Uint8Array(1000).fill(1), { strict: 3, floor: 0, removeShift: true });
    expect([labels.filter((v) => v === 1).length, labels.filter((v) => v === 3).length]).toEqual([40, 960]);
  });

  it('principal components are ordered and account for most of the variation', () => {
    const { bands } = blobs(2000, centres);
    const r = pca(bands, validMask(bands), bands[0].length);
    expect(r.explained[0]).toBeGreaterThan(r.explained[1]);
    expect(r.explained.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 3);
  });

  it('scores match hand calculations', () => {
    const scene = { bands: [{ key: 'red', label: '', data: new Float32Array([0.05, 0]) }, { key: 'nir', label: '', data: new Float32Array([0.45, 0]) }] as Band[] };
    const v = computeMeasure(measureById('ndvi'), scene);
    expect(v[0]).toBeCloseTo(0.8, 5);
    expect(Number.isNaN(v[1])).toBe(true);
    // MSAVI2 for NIR 0.45, red 0.05: (1.9 − √(3.61 − 3.2)) ÷ 2
    expect(computeMeasure(measureById('msavi'), scene)[0]).toBeCloseTo((1.9 - Math.sqrt(0.41)) / 2, 5);
  });

  it('lists the largest patches and marks a ring on the ring, not in its middle', () => {
    const w = 20;
    const marked = new Uint8Array(400);
    for (let i = 5; i < 15; i++) for (const j of [5, 14]) marked[j * w + i] = marked[i * w + j] = 1;
    marked[0] = 1;
    const p = largestPatches(marked, new Float32Array(400).fill(2), w, 20, { keep: 5, minPixels: 3 });
    expect(p).toHaveLength(1);
    expect(marked[p[0].row * w + p[0].col]).toBe(1);
    expect(p[0].score).toBe(2);
  });

  it('works out slope from a known hillside', () => {
    const h = Float32Array.from({ length: 400 }, (_, i) => (i % 20) * 10); // rises 10 m every 10 m
    const t = terrain(h, 20, 20, 10, 10, 3);
    expect(t.slope[210]).toBeCloseTo(45, 3);
    expect(t.relief[210]).toBeCloseTo(0, 3);
  });
});

describe('small helpers', () => {
  it('tidies single specks but keeps solid areas', () => {
    const l = new Uint8Array(25).fill(1);
    l[12] = 2;
    expect(tidyLabels(l, 5, 5, 1)[12]).toBe(1);
  });
  it('averages around gaps', () => {
    const d = new Float32Array([1, NaN, 3]);
    const m = boxMean(d, 3, 1, 1);
    expect(m[0]).toBe(1);
    expect(Number.isNaN(m[1])).toBe(true);
  });
  it('takes percentiles without blanks', () => {
    expect(percentiles(new Float32Array([NaN, 1, 2, 3]), [0, 0.5, 1])).toEqual([1, 2, 3]);
  });
  it('compares seasons across the new year', () => {
    expect(seasonGap('2020-12-30', '2026-01-03')).toBe(4);
    expect(seasonGap('2020-01-14', '2026-07-14')).toBeGreaterThan(170);
  });
  it('writes areas in familiar units', () => {
    expect(sayArea(500)).toBe('500 m²');
    expect(sayArea(25_000)).toBe('2.5 ha');
    expect(sayArea(3_200_000)).toBe('3.2 km²');
  });
});

describe('guesses about groups', () => {
  const bands = bandsOf(['blue', 'green', 'red', 'nir', 'swir1']);
  it('recognises plain cases', () => {
    expect(guessFamily([0.05, 0.06, 0.04, 0.02, 0.01], bands, 'reflectance')).toBe('water');
    expect(guessFamily([0.03, 0.05, 0.03, 0.4, 0.15], bands, 'reflectance')).toBe('dense');
    expect(guessFamily([0.1, 0.13, 0.17, 0.24, 0.32], bands, 'reflectance')).toBe('bare');
    // Dark, slightly green water must not pass for forest.
    expect(guessFamily([0.02, 0.03, 0.015, 0.08, 0.04], bands, 'reflectance')).toBe('wet');
  });
  it('makes no guess without calibrated values', () => {
    expect(guessFamily([500, 600, 400, 200, 100], bands, 'raw')).toBeNull();
    expect(nameGroups([[1, 2, 3, 4, 5]], bands, 'raw')[0].name).toBe('Group 1');
  });
  it('gives every group its own name and colour', () => {
    const c = Array.from({ length: 6 }, (_, i) => [0.03, 0.05, 0.03, 0.4 + i * 0.01, 0.15]);
    const g = nameGroups(c, bands, 'reflectance');
    expect(new Set(g.map((x) => x.name)).size).toBe(6);
    expect(new Set(g.map((x) => x.color)).size).toBe(6);
  });
  it('numbers groups of one name from dark to bright, in the colours of that name', () => {
    // Five kinds of dry ground, as Group finds them in the dry season. None may look like water.
    const dry = [0.24, 0.2, 0.28, 0.22, 0.26].map((v) => [v / 3, v / 2, v / 2, v, v]);
    const g = nameGroups([...dry, [0.03, 0.05, 0.03, 0.4, 0.15]], bands, 'reflectance');
    expect(g.map((x) => x.name)).toEqual(['Thin or dry plants 3?', 'Thin or dry plants 1?', 'Thin or dry plants 5?', 'Thin or dry plants 2?', 'Thin or dry plants 4?', 'Dense plants?']);
    expect(g.map((x) => x.shared)).toEqual([true, true, true, true, true, false]);
    for (const { color } of g.slice(0, 5)) {
      const [r, , b] = hexToRgb(color);
      expect(r).toBeGreaterThan(b);
    }
    const light = (hex: string) => hexToRgb(hex).reduce((a, b) => a + b);
    const rising = g.slice(0, 5).sort((a, b) => a.order - b.order).map((x) => light(x.color));
    expect(rising).toEqual([...rising].sort((a, b) => a - b));
  });
});

describe('gentle suggestions', () => {
  const scenes = {
    sentinel: { bands: bandsOf(['blue', 'green', 'red', 'rededge', 'nir', 'swir1', 'swir2']), units: 'reflectance' as const, kind: 'optical' as const, nativeRes: 10 },
    planet: { bands: bandsOf(['blue', 'green', 'red', 'nir']), units: 'reflectance' as const, kind: 'optical' as const, nativeRes: 3 },
    photo: { bands: bandsOf(['red', 'green', 'blue']), units: 'raw' as const, kind: 'optical' as const, nativeRes: 0.05 },
    radar: { bands: bandsOf(['vv', 'vh']), units: 'decibels' as const, kind: 'radar' as const, nativeRes: 10 },
    heights: { bands: bandsOf(['height', 'slope', 'relief']), units: 'metres' as const, kind: 'elevation' as const, nativeRes: 1 },
  };
  it('always offers every method, whatever the goal or image', () => {
    for (const scene of Object.values(scenes)) {
      for (const goal of [...GOALS.map((g) => g.id), 'unsure' as const]) {
        const s = suggestMethods(goal, scene);
        expect(s.map((x) => x.method)).toEqual(['highlight', 'threshold', 'group', 'unusual', 'material', 'unmix', 'teach', 'compare', 'season', 'shapes', 'outline', 'alike', 'named']);
        const marked = s.filter((x) => x.start).length;
        expect(marked).toBeGreaterThanOrEqual(1);
        expect(marked).toBeLessThanOrEqual(2);
        expect(s.every((x) => x.reason.length > 10)).toBe(true);
      }
    }
  });
  it('leads to every method from one question or another', () => {
    const led = GOALS.flatMap((g) => suggestMethods(g.id, scenes.sentinel).filter((x) => x.start).map((x) => x.method));
    expect(new Set(led).size).toBe(12);
  });
  it('never gives orders', () => {
    for (const goal of GOALS) for (const s of suggestMethods(goal.id, scenes.sentinel)) expect(s.reason).not.toMatch(/\b(must|should|need to|have to)\b/i);
  });
  it('suggests only scores the image can support', () => {
    expect(bestMeasure('ground', scenes.sentinel)?.id).toBe('bsi');
    expect(bestMeasure('ground', scenes.planet)?.id).toBe('redness'); // no shortwave infrared
    expect(bestMeasure('faint', scenes.photo)?.id).toBe('gli');
    expect(bestMeasure('water', scenes.photo)?.id).toBe('gli');
    expect(bestMeasure('faint', scenes.heights)?.id).toBe('relief');
  });
  it('says what is missing when a score cannot run', () => {
    expect(measureProblem(measureById('nbr'), scenes.planet)).toMatch(/shortwave infrared 2/);
    expect(measureProblem(measureById('ndvi'), scenes.planet)).toBeNull();
    expect(MEASURES.every((m) => m.what && m.goodFor && m.misleads && m.papers.length)).toBe(true);
  });
});
