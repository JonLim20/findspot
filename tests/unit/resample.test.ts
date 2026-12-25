import { describe, expect, it } from 'vitest';
import { gridOfSize, lineUp, mapPixel, ownGrid, RESAMPLE_METHODS, resampleRows, usualMethod, type OldRows, type ResampleId } from '../../src/core/resample';
import type { Grid, Scene } from '../../src/core/types';
import { fits, readToMatch, resampleScene, sourceGrid, type RunResample } from '../../src/sources/resampled';
import gdal from './fixtures/gdal-resampling.json';

const UTM = '+proj=utm +zone=48 +datum=WGS84 +units=m +no_defs';
const grid = (width: number, height: number, res = 10): Grid => ({ proj: UTM, epsg: 32648, left: 380_000, top: 1_490_000, resX: res, resY: res, width, height });
const rows = (band: ArrayLike<number>, width: number, more: Partial<OldRows> = {}): OldRows => ({ bands: [Float32Array.from(band)], cloud: null, looks: null, width, top: 0, ...more });
const whole = (old: OldRows, from: Grid, metres: number, method: ResampleId, decibels = false) => {
  const to = gridOfSize(from, metres);
  return resampleRows(old, from, to, method, [0, to.height], { decibels });
};
const run: RunResample = async (j) => resampleRows(j.old, j.from, j.to, j.method, j.rows, { decibels: j.decibels });

/** Even numbers from a formula, so that every run has the same ones. */
const wavy = (n: number): Float32Array => Float32Array.from({ length: n }, (_, i) => 0.3 + 0.2 * Math.sin(i * 1.7) + 0.1 * Math.cos(i * 0.31));

describe('resampling, against GDAL', () => {
  const from = grid(gdal.width, gdal.height, gdal.pixel);
  for (const c of gdal.cases) {
    const method = c.method as ResampleId;
    const larger = c.size > gdal.pixel;
    // GDAL counts a pixel that lies half under the new one in full here, and Findspot counts the half.
    if ((method === 'median' || method === 'majority') && c.size % gdal.pixel) continue;
    // GDAL reads only a part of the pixels where the middles of old and new ones coincide.
    if (method === 'lanczos' && c.size === 30) continue;
    it(`${method}, ${gdal.pixel} m to ${c.size} m`, () => {
      const to = gridOfSize(from, c.size);
      expect([to.width, to.height]).toEqual([c.width, c.height]);
      const [got] = whole(rows(method === 'majority' ? gdal.classes : gdal.image, from.width), from, c.size, method).bands;
      let compared = 0;
      for (let i = 0; i < got.length; i++) {
        const [x, y] = [((i % to.width) + 0.5) * (c.size / gdal.pixel), (Math.floor(i / to.width) + 0.5) * (c.size / gdal.pixel)];
        // GDAL turns to bilinear for smaller pixels along the edge of the image.
        if (method === 'cubic' && !larger && !(x > 1.5 && y > 1.5 && x < from.width - 1.5 && y < from.height - 1.5)) continue;
        expect(got[i], `pixel ${i}`).toBeCloseTo(c.values[i], 4);
        compared++;
      }
      expect(compared).toBeGreaterThan(got.length * 0.4);
    });
  }
});

describe('resampling', () => {
  it('leaves an even image as it is, whatever the method and size', () => {
    const from = grid(40, 30);
    for (const m of RESAMPLE_METHODS) {
      for (const size of [3, 10, 14, 45]) {
        const [got] = whole(rows(new Float32Array(1200).fill(0.25), 40), from, size, m.id).bands;
        expect(Math.max(...got.map((v) => Math.abs(v - 0.25))), `${m.id} ${size}`).toBeLessThan(1e-6);
      }
    }
  });

  it('gives back the same image at the same pixel size, except for the B-spline, which always smooths', () => {
    const band = wavy(1200);
    for (const m of RESAMPLE_METHODS) {
      const [got] = whole(rows(band, 40), grid(40, 30), 10, m.id).bands;
      const off = Math.max(...got.map((v, i) => Math.abs(v - band[i])));
      if (m.id === 'spline') expect(off).toBeGreaterThan(0.01);
      else expect(off, m.id).toBeLessThan(1e-6);
    }
  });

  it('keeps gaps where they are and lets nothing leak out of them', () => {
    const band = wavy(400);
    for (let i = 0; i < 400; i++) if (i % 20 >= 10) band[i] = NaN;
    for (const m of RESAMPLE_METHODS) {
      for (const size of [5, 20]) {
        const w = 200 / size;
        const [got] = whole(rows(band, 20), grid(20, 20), size, m.id).bands;
        got.forEach((v, i) => expect(Number.isNaN(v), `${m.id} ${size} at ${i}`).toBe(i % w >= w / 2));
        const [lo, hi] = [Math.min(...band.filter((v) => v === v)), Math.max(...band.filter((v) => v === v))];
        // Cubic and Lanczos may go a little beyond, but never far.
        for (const v of got) if (v === v) expect(v).toBeGreaterThan(lo - 0.1), expect(v).toBeLessThan(hi + 0.1);
      }
    }
  });

  it('never mixes cloud into clear ground', () => {
    const band = new Float32Array(400).fill(0.1);
    const cloud = new Uint8Array(400);
    // One corner of 6 by 6 is cloud, which fills one new pixel of 40 m and a quarter of three others.
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) (band[y * 20 + x] = 0.9), (cloud[y * 20 + x] = 1);
    for (const m of RESAMPLE_METHODS) {
      const r = whole(rows(band, 20, { cloud }), grid(20, 20), 40, m.id);
      expect(r.cloud![0], m.id).toBe(1);
      expect(r.bands[0][0], m.id).toBeGreaterThan(0.5);
      r.bands[0].forEach((v, i) => r.cloud![i] || expect(v, `${m.id} at ${i}`).toBeCloseTo(0.1, 5));
      if (m.id !== 'nearest') expect([...r.cloud!].filter(Boolean).length).toBe(3);
    }
  });

  it('averages the strength of radar echoes, not their decibels', () => {
    const [got] = whole(rows([0, 0, -20, -20], 2), grid(2, 2), 20, 'average', true).bands;
    expect(got[0]).toBeCloseTo(10 * Math.log10((1 + 0.01) / 2), 4);
  });

  it('counts the fewest clear dates of a mosaic', () => {
    expect([...whole(rows([1, 1, 1, 1], 2, { looks: Uint8Array.from([9, 4, 7, 8]) }), grid(2, 2), 20, 'average').looks!]).toEqual([4]);
  });

  it('puts every weight of a line to use exactly once', () => {
    for (const m of RESAMPLE_METHODS) {
      const l = lineUp(m.id, 33, 100, 0, 100 / 33);
      for (let k = 0; k < 33; k++) expect(l.weight.slice(l.at[k], l.at[k + 1]).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    }
  });

  it('starts from the average for larger pixels and from bilinear for smaller ones', () => {
    expect([usualMethod(3), usualMethod(0.5)]).toEqual(['average', 'bilinear']);
  });
});

describe('pixel sizes', () => {
  it('takes metres of the map as they are, and turns degrees and feet into them', () => {
    expect(mapPixel(grid(100, 100))).toEqual({ x: 10, y: 10 });
    expect(gridOfSize(grid(100, 90), 30)).toMatchObject({ resX: 30, resY: 30, width: 33, height: 30, left: 380_000, top: 1_490_000 });
    const degrees: Grid = { proj: '+proj=longlat +datum=WGS84 +no_defs', epsg: 4326, left: 100, top: 60.01, resX: 0.0001, resY: 0.0001, width: 200, height: 200 };
    const g = gridOfSize(degrees, 20);
    expect(mapPixel(g).x).toBeCloseTo(20, 3);
    expect(g.resX / g.resY).toBeCloseTo(2, 1);
    const feet: Grid = { ...grid(100, 100), proj: '+proj=utm +zone=48 +datum=WGS84 +to_meter=0.3048 +no_defs', epsg: undefined, left: 1_250_000, top: 4_900_000 };
    expect(mapPixel(feet).x).toBeCloseTo(3.048, 6);
  });

  it('goes back to the pixels of the source for an image that was opened with larger ones', () => {
    const coarse: Grid = { ...grid(2000, 1600, 24), step: 8 };
    expect(ownGrid(coarse)).toMatchObject({ resX: 3, width: 16_000, height: 12_800 });
    const opened = { grid: coarse } as Scene;
    expect(sourceGrid(opened, gridOfSize(coarse, 10), false).resX).toBe(3);
    // From an archive, one of its smaller copies will do, as long as it is at least twice as fine as what is wanted.
    expect(sourceGrid(opened, gridOfSize(coarse, 24), true).resX).toBe(12);
    expect(sourceGrid(opened, gridOfSize(coarse, 60), true).resX).toBe(12);
    expect(sourceGrid({ grid: grid(10, 10) } as Scene, grid(5, 5, 20), false).resX).toBe(10);
    expect(fits(gridOfSize(coarse, 12))).toBe(true);
    expect(fits(gridOfSize(coarse, 3))).toBe(false);
  });
});

describe('resampling a whole picture', () => {
  const scene = (g: Grid, band: Float32Array, more: Partial<Scene> = {}): Scene => ({ id: 'x', title: 'x', date: null, sensorId: 'x', sensorName: 'x', kind: 'optical', units: 'reflectance', grid: g, bands: [{ key: 'red', label: 'Red', data: band }], cloud: null, nativeRes: 10, credit: '', sources: [], notes: [], ...more });

  it('gives the same in slices as in one go', async () => {
    // Large enough to be read in several slices.
    const g = grid(4000, 3000, 3);
    const at = (row: number, col: number): number => 0.3 + 0.1 * Math.sin(row * 0.9 + col * 0.37);
    const part = (onto: Grid): Scene => {
      const first = Math.round((g.top - onto.top) / g.resY);
      return scene(onto, Float32Array.from({ length: onto.width * onto.height }, (_, i) => at(first + Math.floor(i / onto.width), i % onto.width)));
    };
    const to = gridOfSize(g, 10);
    const all = part(g);
    for (const method of ['average', 'lanczos', 'nearest', 'maximum'] as const) {
      let reads = 0;
      const sliced = await resampleScene({ grid: g, bands: 8, read: async (onto) => (reads++, part(onto)) }, to, method, { run });
      const once = await resampleScene(all, to, method, { run });
      expect(reads).toBeGreaterThan(3);
      expect(sliced.bands[0].data.every((v, i) => v === once.bands[0].data[i]), method).toBe(true);
      expect(sliced.resampled).toEqual({ method, from: g });
    }
  }, 30_000);

  it('works steepness out from the new heights', async () => {
    const g = grid(40, 40);
    const slope = Float32Array.from({ length: 1600 }, (_, i) => (i % 40) * 10);
    const land = scene(g, slope, { kind: 'elevation', units: 'metres', bands: [{ key: 'height', label: 'Height', data: slope }, { key: 'slope', label: 'Steepness', data: new Float32Array(1600).fill(1) }] });
    const got = await resampleScene(land, gridOfSize(g, 20), 'average', { run });
    expect(got.bands.map((b) => b.key)).toEqual(['height', 'slope', 'relief', 'shade']);
    expect(got.bands[1].data[205]).toBeCloseTo(45, 0);
  });

  it('puts a second date on the same pixels by the same steps', async () => {
    const g = grid(40, 40);
    const opened = scene(g, wavy(1600));
    const main = await resampleScene(opened, gridOfSize(g, 25), 'cubic', { run });
    const read = async (onto: Grid): Promise<Scene> => scene(onto, wavy(onto.width * onto.height));
    const { scene: second, plain } = await readToMatch(main, opened, read, { run });
    expect(second.grid).toBe(main.grid);
    expect(plain!.grid).toBe(g);
    expect([...second.bands[0].data]).toEqual([...main.bands[0].data]);
  });
});
