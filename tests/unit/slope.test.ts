import { describe, expect, it } from 'vitest';
import { TILE, windowAt, zoomFor, type Heights } from '../../src/core/hillshade';
import { groundOnto, LEAST_STEEP, MOST_STEEP, paintSlope, SLOPE_COLOURS, softened, usualSteepest, type Ground } from '../../src/core/slope';
import { converter } from '../../src/core/geo';
import type { Grid } from '../../src/core/types';

const g = { proj: '+proj=utm +zone=48 +datum=WGS84 +units=m +no_defs', epsg: 32648, left: 372800, top: 1487900, resX: 10, resY: 10, width: 120, height: 90 } as Grid;
const z = zoomFor(g, 12);

/** Heights for the grid, from a rule in the metres of its own map. */
function heights(height: (x: number, y: number) => number): Heights {
  const w = windowAt(g, z);
  const { fromLngLat } = converter(g.proj);
  const across = TILE * 2 ** z;
  const data = Float32Array.from({ length: w.width * w.height }, (_, i) => {
    const [x, y] = [w.left + (i % w.width) + 0.5, w.top + Math.floor(i / w.width) + 0.5];
    return height(...fromLngLat((x / across) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / across))) * 180) / Math.PI));
  });
  return { ...w, data };
}
const steep = (values: number[]): Ground => ({ grid: g, east: new Float32Array(1), north: new Float32Array(1), spacing: 10, steep: Float32Array.from(values) });
const spread = (v: Float32Array): number => {
  const mean = v.reduce((a, x) => a + x, 0) / v.length;
  return Math.sqrt(v.reduce((a, x) => a + (x - mean) ** 2, 0) / v.length);
};

describe('how steep the ground is', () => {
  it('is in degrees, and the same whichever way the ground falls', () => {
    for (const [e, n] of [[1, 0], [-1, 0], [0, 1], [0, -1], [Math.SQRT1_2, Math.SQRT1_2]]) {
      for (const stepped of [false, true]) {
        const { steep } = groundOnto(g, heights((x, y) => Math.tan(Math.PI / 6) * ((x - g.left) * e + (y - g.top) * n)), stepped);
        expect(Math.min(...steep)).toBeGreaterThan(29.5);
        expect(Math.max(...steep)).toBeLessThan(30.5);
      }
    }
    expect(Math.max(...groundOnto(g, heights(() => 12), false).steep)).toBeLessThan(0.01);
  });

  it('draws fewer lines along the steps of rounded heights, and leaves the hillshade as it was', () => {
    // One metre in a hundred, held in steps of half a metre as the archive does at this zoom.
    const h = heights((x) => Math.round((x - g.left) / 100 / 0.5) * 0.5);
    const [raw, soft] = [groundOnto(g, h, false), groundOnto(g, h, true)];
    expect(spread(soft.steep)).toBeLessThan(spread(raw.steep) * 0.75);
    expect(soft.east).toEqual(raw.east);
    expect(soft.north).toEqual(raw.north);
  });

  it('softens without moving or losing height', () => {
    const data = new Float32Array(25);
    data[12] = 16;
    const { data: out } = softened({ z: 1, left: 0, top: 0, width: 5, height: 5, data });
    expect(Array.from(out)).toEqual([0, 0, 0, 0, 0, 0, 1, 2, 1, 0, 0, 2, 4, 2, 0, 0, 1, 2, 1, 0, 0, 0, 0, 0, 0]);
    const level = softened({ z: 1, left: 0, top: 0, width: 5, height: 5, data: new Float32Array(25).fill(7) });
    expect(level.data.every((v) => v === 7), 'the edges too').toBe(true);
  });

  it('suggests a limit that suits the ground', () => {
    const ramp = (most: number) => steep(Array.from({ length: 1000 }, (_, i) => (most * i) / 1000));
    expect(usualSteepest(ramp(1)), 'below this only the errors of the heights would show').toBe(4);
    expect(usualSteepest(ramp(8))).toBe(8);
    expect(usualSteepest(ramp(33))).toBe(35);
    expect(usualSteepest(ramp(89))).toBe(60);
    expect(usualSteepest(steep([NaN, NaN]))).toBe(30);
    for (const most of [1, 8, 33, 89]) {
      expect(usualSteepest(ramp(most))).toBeGreaterThanOrEqual(LEAST_STEEP);
      expect(usualSteepest(ramp(most))).toBeLessThanOrEqual(MOST_STEEP);
    }
  });

  it('paints level ground white, the limit and beyond darkest, and gaps not at all', () => {
    for (const id of Object.keys(SLOPE_COLOURS) as (keyof typeof SLOPE_COLOURS)[]) {
      const px = paintSlope(steep([0, 5, 10, 60, NaN]), 10, id);
      const at = (i: number) => Array.from(px.slice(i * 4, i * 4 + 4));
      const light = (i: number) => at(i)[0] + at(i)[1] + at(i)[2];
      expect(at(0)).toEqual([255, 255, 255, 255]);
      expect(light(1)).toBeLessThan(light(0));
      expect(light(2)).toBeLessThan(light(1));
      expect(at(3)).toEqual(at(2));
      expect(at(4)[3]).toBe(0);
    }
  });
});
