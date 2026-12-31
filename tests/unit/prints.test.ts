import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { converter } from '../../src/core/geo';
import { nearestYear, NO_PRINT, printAt, printBands, printFiles, printMask, printMegabytes, printStep, PRINT_NUMBERS, PRINT_VALUES, readPrintIndex, zoneName, zonesOf, type Prints } from '../../src/core/prints';
import type { TrainingSet } from '../../src/core/forest';
import type { Grid } from '../../src/core/types';
import { PRINT_YEARS } from '../../src/sources/fingerprints';
import { runners } from '../../src/worker/jobs';

const LISTS = new URL('../../public/fingerprints/', import.meta.url);
const list = (zone: string) => readPrintIndex(readFileSync(new URL(`${zone}.txt`, LISTS), 'utf8'));
const utm = (epsg: number) => `+proj=utm +zone=${epsg % 100}${epsg > 32700 ? ' +south' : ''} +datum=WGS84 +units=m +no_defs`;

/** A square image around a place, in the map system of a satellite picture. */
function around(lng: number, lat: number, epsg: number, km: number, res = 10): Grid {
  const [x, y] = converter(utm(epsg)).fromLngLat(lng, lat);
  const n = Math.round((km * 1000) / res);
  return { proj: utm(epsg), epsg, left: Math.round((x - km * 500) / res) * res, top: Math.round((y + km * 500) / res) * res, resX: res, resY: res, width: n, height: n };
}
const filesOf = (g: Grid, year = 2024) => zonesOf(g).flatMap((epsg) => printFiles(g, epsg, list(zoneName(epsg)), year));

describe('where the fingerprints of a place are', () => {
  it('finds the files that the archive has for known places', () => {
    const paths = (g: Grid): string[] => filesOf(g).map((f) => f.path).sort();
    expect(paths(around(103.867, 13.4125, 32648, 8))).toEqual(['2024/48N/xblfh4ac803avh74r-0000000000-0000000000.tiff']);
    // Stonehenge lies on the border of two files.
    expect(paths(around(-1.8262, 51.1789, 32630, 4))).toEqual(['2024/30N/xks7764uu0jo1h8jh-0000008192-0000000000.tiff', '2024/30N/xks7764uu0jo1h8jh-0000008192-0000008192.tiff']);
    expect(paths(around(-75.13, -14.739, 32718, 8))).toEqual(['2024/18S/xmy91kqsag6h8q191-0000000000-0000008192.tiff']);
  });

  it('looks on both sides of the border of a zone, whatever map system the image has', () => {
    const g = around(0, 51.48, 32631, 10);
    expect(zonesOf(g).sort()).toEqual([32630, 32631]);
    expect(new Set(filesOf(g).map((f) => f.path.split('/')[1]))).toEqual(new Set(['30N', '31N']));
    const web: Grid = { proj: '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +no_defs', epsg: 3857, left: 11_560_000, top: 1_510_000, resX: 10, resY: 10, width: 300, height: 300 };
    expect(filesOf(web).map((f) => f.path)).toEqual(['2024/48N/xblfh4ac803avh74r-0000000000-0000000000.tiff']);
  });

  it('has nothing out at sea', () => {
    expect(filesOf(around(-30, 35, 32625, 8))).toEqual([]);
  });

  it('has one list for each zone, all of them small and of the same years', () => {
    const names = readdirSync(LISTS).filter((n) => n.endsWith('.txt'));
    expect(names).toHaveLength(120);
    for (const n of names) {
      const { years, cells } = list(n.slice(0, -4));
      expect(years, n).toEqual([...PRINT_YEARS]);
      for (const [at, files] of cells) {
        // Some files of a northern zone reach a little beyond the equator.
        expect(at).toMatch(/^\d+,-?\d+$/);
        expect(files).toHaveLength(years.length);
        expect(files.every((f) => f === null || /^[1-9a-f][a-z0-9]{16}$/.test(f)), n).toBe(true);
      }
    }
  });
});

describe('how much to read', () => {
  it('counts the squares that a place touches', () => {
    const whole = [{ path: '', part: [0, 0, 81_920, 81_920] as [number, number, number, number] }];
    expect(printMegabytes(whole, 10)).toBe(64 * 32);
    expect(printMegabytes(whole, 20)).toBe(16 * 32);
    expect(printMegabytes([{ path: '', part: [1000, 1000, 9000, 9000] }], 10)).toBe(32);
    expect(printMegabytes([{ path: '', part: [9000, 9000, 17_000, 17_000] }], 10)).toBe(4 * 32);
    expect(printMegabytes([], 10)).toBe(0);
  });

  it('gives small pixels one fingerprint together, and large areas coarser ones', () => {
    const most = 6e6;
    const step = (km: number, res: number): number => {
      const g = around(103.867, 13.4125, 32648, km, res);
      return printStep(g, filesOf(g), most);
    };
    expect(step(8, 10)).toBe(1);
    expect(step(5, 3)).toBe(3);
    expect(step(2, 0.6)).toBe(17);
    expect(step(20, 30)).toBe(1);
    expect(step(60, 10)).toBeGreaterThan(1);
    const g = around(103.867, 13.4125, 32648, 60);
    expect(printMegabytes(filesOf(g), 10 * step(60, 10))).toBeLessThanOrEqual(500);
  });

  it('takes the year closest to the image', () => {
    expect(nearestYear('2021-05-01', PRINT_YEARS)).toBe(2021);
    expect(nearestYear('1987-05-01', PRINT_YEARS)).toBe(2017);
    expect(nearestYear('2026-11-01', PRINT_YEARS)).toBe(2025);
    expect(nearestYear(null, PRINT_YEARS)).toBe(2025);
  });
});

/** Fingerprints of a picture six pixels wide and four high, in which 2 by 2 pixels share one. The first number of each is its place. */
const small: Prints = { by: 2, width: 3, numbers: Array.from({ length: PRINT_NUMBERS }, (_, n) => Int8Array.from({ length: 6 }, (_, i) => (i === 5 ? NO_PRINT : n === 0 ? i + 1 : -n))) };

describe('fingerprints as bands', () => {
  it('turns whole numbers back into values', () => {
    const value = (v: number): number => PRINT_VALUES[v + 128];
    expect(value(0)).toBe(0);
    expect(value(127)).toBeCloseTo((127 / 127.5) ** 2, 6);
    expect(value(-64)).toBeCloseTo(-((64 / 127.5) ** 2), 6);
    expect(value(NO_PRINT)).toBeNaN();
  });

  it('gives every pixel the fingerprint that it lies in, wherever a piece is cut', () => {
    const whole = printBands(small, 6, 0, 24);
    expect(whole).toHaveLength(64);
    const place = (i: number): number => printAt(small, i % 6, Math.floor(i / 6));
    expect(Array.from({ length: 24 }, (_, i) => place(i))).toEqual([0, 0, 1, 1, 2, 2, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 3, 3, 4, 4, 5, 5]);
    expect(whole[0][3]).toBeCloseTo((2 / 127.5) ** 2, 8);
    const [a, b] = [printBands(small, 6, 0, 10), printBands(small, 6, 10, 24)];
    whole.forEach((band, n) => expect([...a[n], ...b[n]]).toEqual([...band]));
    expect([...printMask(small, 6, 4)]).toEqual([...Array(16).fill(1), 0, 0, 1, 1, 1, 1, 0, 0]);
  });

  it.each(['forest', 'svm'] as const)('lets Teach tell apart what looks the same in the image (%s)', async (learner) => {
    const [width, height] = [60, 40];
    // The image is grey noise. Only the fingerprints know that the left half differs from the right, and one corner has none.
    const kind = (col: number): number => (col < 15 ? 0 : 1);
    const prints: Prints = {
      by: 2,
      width: 30,
      numbers: Array.from({ length: PRINT_NUMBERS }, (_, n) => Int8Array.from({ length: 600 }, (_, i) => (i === 599 ? NO_PRINT : (n % 2 === kind(i % 30) ? 40 : -40) + ((i * 7 + n * 3) % 9)))),
    };
    const band = Float32Array.from({ length: width * height }, (_, i) => 0.2 + ((i * 37) % 11) / 100);
    const at = [0, 1].flatMap((c) => Array.from({ length: 8 }, (_, k) => ({ c, i: (3 + k * 4) * width + c * 30 + 5 + ((k * 5) % 20) })));
    const x = at.flatMap(({ i }) => [band[i], ...printBands(prints, width, i, i + 1).map((b) => b[0])]);
    const training: TrainingSet = { x: Float32Array.from(x), y: Uint8Array.from(at, (a) => a.c), group: Int32Array.from(at, (_, g) => g), features: 65, classes: 2 };
    const r = await runners.teach({ bands: [band], prints, hide: null, training, by: learner === 'svm' ? { learner, setting: null } : { learner, trees: 50 }, tidy: 0, width, height }, () => {});
    const last = width * height - 1;
    for (let i = 0; i < r.labels.length; i++) {
      const blank = i % width >= 58 && i >= (height - 2) * width;
      expect(r.labels[i], `pixel ${i}`).toBe(blank ? 0 : i % width < 30 ? 1 : 2);
    }
    expect(r.labels[last]).toBe(0);
    expect(r.test!.importance).toHaveLength(65);
    expect(r.test!.importance[0]).toBeLessThan(0.1);
  });
});
