import { describe, expect, it } from 'vitest';
import { BLENDINGS, BLEND_GROUPS, blending } from '../../src/core/blend';
import { averaged, closer, extraFor, heightsFrom, layTile, levelGrey, MOST_LIFT, paintShade, reliefOnto, spacingAt, TILE, tilesOf, usualLift, windowAt, worldPixel, zoomFor, type Heights, type Relief } from '../../src/core/hillshade';
import { converter } from '../../src/core/geo';
import type { Grid } from '../../src/core/types';

const UTM48 = '+proj=utm +zone=48 +datum=WGS84 +units=m +no_defs';
const grid = (size: number, across: number, down = across): Grid => ({ proj: UTM48, epsg: 32648, left: 372800, top: 1487900, resX: size, resY: size, width: across, height: down }) as Grid;

/** Heights for a grid, from a rule in the metres of its own map. */
function ground(g: Grid, z: number, height: (x: number, y: number) => number): Heights {
  const w = windowAt(g, z);
  const { fromLngLat } = converter(g.proj);
  const across = TILE * 2 ** z;
  const data = new Float32Array(w.width * w.height);
  for (let y = 0; y < w.height; y++) {
    for (let x = 0; x < w.width; x++) {
      const lng = ((w.left + x + 0.5) / across) * 360 - 180;
      const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (w.top + y + 0.5)) / across))) * 180) / Math.PI;
      data[y * w.width + x] = height(...fromLngLat(lng, lat));
    }
  }
  return { ...w, data };
}
const middle = (g: Grid): number => (g.height >> 1) * g.width + (g.width >> 1);
const shade = (r: Relief, ...rest: [Parameters<typeof paintShade>[1], number, number]) => paintShade(r, ...rest)[middle(r.grid) * 4];

describe('heights on the tiles of a web map', () => {
  it('finds places where web maps put them', () => {
    expect(worldPixel(0, 0, 0)).toEqual([TILE / 2, TILE / 2]);
    const [x, y] = worldPixel(103.8562, 13.4238, 12);
    // OpenStreetMap draws Phnom Bakheng on its tile 12/3229/1893.
    expect([Math.floor(x / TILE), Math.floor(y / TILE)]).toEqual([3229, 1893]);
  });

  it('asks for heights about as close together as the pixels, and for few enough tiles', () => {
    const lat = 13.45;
    const g = grid(10, 800);
    const z = zoomFor(g, 17);
    expect(spacingAt(z, lat)).toBeLessThanOrEqual(14);
    expect(spacingAt(z, lat)).toBeGreaterThan(7);
    expect(zoomFor(grid(0.5, 800), 15), 'nothing finer than there is').toBe(15);
    const vast = grid(3, 40_000);
    expect(tilesOf(windowAt(vast, zoomFor(vast, 17))).length).toBeLessThanOrEqual(40);
  });

  it('reads further in and averages, which undoes the rounding of the archive', () => {
    const g = grid(10, 400);
    const z = zoomFor(g, 17);
    const w = windowAt(g, z);
    const by = extraFor(w, 17);
    expect(by).toBe(2);
    expect(extraFor(w, z)).toBe(0);
    // A slope of one in a thousand. At this zoom the archive would hold it as steps of a quarter of a metre.
    const slope = (x: number): number => 20 + (x - g.left) / 1000;
    const rounded = (h: Heights, step: number): Heights => ({ ...h, data: h.data.map((v) => Math.round(v / step) * step) });
    const wide = closer(w, by);
    const near = ground(g, z + by, slope);
    const fine: Heights = { ...wide, data: new Float32Array(wide.width * wide.height).fill(NaN) };
    for (let y = 0; y < near.height; y++) for (let x = 0; x < near.width; x++) fine.data[(y + near.top - wide.top) * wide.width + x + near.left - wide.left] = near.data[y * near.width + x];
    const smooth = averaged(rounded(fine, 1 / 16), by);
    expect(smooth).toMatchObject({ z, left: w.left, top: w.top, width: w.width, height: w.height });
    const worst = (h: Heights): number => {
      const { east } = reliefOnto(g, h);
      let most = 0;
      for (let y = 40; y < 360; y += 7) for (let x = 40; x < 360; x++) most = Math.max(most, Math.abs(east[y * 400 + x] - 0.001));
      return most;
    };
    expect(worst(smooth)).toBeLessThan(worst(rounded(ground(g, z, slope), 1 / 4)) / 4);
  });

  it('reads heights from colours', () => {
    expect([...heightsFrom(new Uint8Array([128, 0, 0, 255, 128, 65, 128, 255, 127, 255, 0, 255]))]).toEqual([0, 65.5, -1]);
  });

  it('puts a tile where it belongs, and enlarges one from further out', () => {
    const into: Heights = { z: 3, left: TILE - 2, top: TILE - 1, width: 4, height: 3, data: new Float32Array(12) };
    const tile = (v: (x: number, y: number) => number): Float32Array => Float32Array.from({ length: TILE * TILE }, (_, i) => v(i % TILE, Math.floor(i / TILE)));
    layTile(into, tile((x, y) => x * 1000 + y), 1, 1);
    expect([...into.data]).toEqual([0, 0, 0, 0, 0, 0, 0, 1000, 0, 0, 1, 1001]);
    // One tile of zoom 2 covers four of zoom 3. A slope keeps its steepness across them.
    const wide: Heights = { z: 3, left: 200, top: 300, width: 600, height: 400, data: new Float32Array(240_000) };
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) layTile(wide, tile((px) => px), x, y, 1);
    for (const x of [0, 100, 311, 312, 599]) expect(wide.data[200 * 600 + x]).toBeCloseTo((200 + x + 0.5) / 2 - 0.5, 3);
  });
});

describe('light and shade', () => {
  const g = grid(10, 120, 90);
  const z = zoomFor(g, 17);
  // It rises one metre in five towards the east, and one in ten towards the south.
  const tilted = reliefOnto(g, ground(g, z, (x, y) => (x - g.left) / 5 - (y - g.top) / 10));
  const level = reliefOnto(g, ground(g, z, () => 7));

  it('measures slopes in metres per metre, at any latitude', () => {
    expect(tilted.east[middle(g)]).toBeCloseTo(0.2, 2);
    expect(tilted.north[middle(g)]).toBeCloseTo(-0.1, 2);
    expect(Math.min(...tilted.east)).toBeGreaterThan(0.19);
    expect(Math.max(...tilted.east)).toBeLessThan(0.21);
    expect(level.east.every((v) => Math.abs(v) < 1e-6)).toBe(true);
    const north = { ...grid(10, 60), proj: '+proj=utm +zone=33 +datum=WGS84 +units=m +no_defs', left: 500000, top: 7_700_000 };
    const r = reliefOnto(north, ground(north, zoomFor(north, 17), (x) => (x - north.left) / 5));
    expect(r.east[middle(north)]).toBeCloseTo(0.2, 2);
  });

  it('puts a hill where the hill is', () => {
    const [cx, cy] = [g.left + 805, g.top - 295];
    const r = reliefOnto(g, ground(g, z, (x, y) => 30 * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / 20_000)));
    // Level at the top, rising towards it on every side.
    const at = (col: number, row: number): [number, number] => [r.east[row * g.width + col], r.north[row * g.width + col]];
    expect(Math.hypot(...at(80, 29))).toBeLessThan(0.005);
    expect(at(70, 29)[0]).toBeGreaterThan(0.1);
    expect(at(90, 29)[0]).toBeLessThan(-0.1);
    expect(at(80, 19)[1]).toBeLessThan(-0.1);
    expect(at(80, 39)[1]).toBeGreaterThan(0.1);
  });

  it('lights the side that faces the light', () => {
    // The ground falls towards the west and the north.
    expect(shade(tilted, 270, 1, 0.5)).toBeGreaterThan(128);
    expect(shade(tilted, 90, 1, 0.5)).toBeLessThan(127);
    expect(shade(tilted, 315, 1, 0.5)).toBeGreaterThan(shade(tilted, 225, 1, 0.5));
    expect(shade(tilted, 90, 4, 0.5)).toBeLessThan(shade(tilted, 90, 1, 0.5));
    expect(shade(tilted, 'several', 1, 0.5)).toBeGreaterThan(128);
  });

  it('leaves level ground as it was under every way of blending that can', () => {
    for (const b of BLENDINGS) {
      const flat = levelGrey(b.id);
      for (const light of [315, 90, 'several'] as const) expect(Math.abs(shade(level, light, 5, flat) - flat * 255)).toBeLessThan(1);
      if (b.neutral !== null) expect(Math.abs(flat - b.neutral)).toBeLessThanOrEqual(0.1);
    }
  });

  it('raises plains and leaves mountains alone', () => {
    const steep = (v: number): Relief => ({ grid: g, east: new Float32Array(500).fill(v), north: new Float32Array(500), spacing: 10 });
    expect(usualLift(steep(0.8))).toBe(1);
    expect(usualLift(steep(0.1))).toBe(6);
    expect(usualLift(steep(0))).toBeLessThanOrEqual(MOST_LIFT);
    expect(usualLift(steep(NaN))).toBe(1);
  });
});

describe('ways to blend', () => {
  it('each has a name, a group and an explanation of its own', () => {
    expect(new Set(BLENDINGS.map((b) => b.name)).size).toBe(BLENDINGS.length);
    expect(new Set(BLENDINGS.map((b) => b.does)).size).toBe(BLENDINGS.length);
    for (const b of BLENDINGS) expect(BLEND_GROUPS.some((x) => x.id === b.group)).toBe(true);
    expect(blending('hard-light').name).toBe('Hard light');
  });
});
