import { describe, expect, it } from 'vitest';
import { projForEpsg } from '../../src/core/geo';
import { covers, frameAround, fromPolygons, INPUT, LOW, measure, pieceFrom, ringsOf, sameGrid, suits, toModel, toPolygons, type Frame, type Piece } from '../../src/core/outline';
import { renderResult } from '../../src/core/render';
import type { AnalysisResult, Grid } from '../../src/core/types';

const grid: Grid = { proj: projForEpsg(32648)!, epsg: 32648, left: 372800, top: 1487900, resX: 10, resY: 10, width: 300, height: 200 };

/** Scores as the model would give them for ground picked by a rule in pixels of the image. */
function scores(f: Frame, inside: (x: number, y: number) => boolean): Float32Array {
  const k = Math.max(f.width, f.height) / LOW;
  return Float32Array.from({ length: LOW * LOW }, (_, i) => (inside(f.left + ((i % LOW) + 0.5) * k, f.top + (Math.floor(i / LOW) + 0.5) * k) ? 5 : -5));
}
const always = (): boolean => true;
const pixels = (p: Piece): number => p.mask.reduce((a, b) => a + b, 0);

describe('the part the model looks at', () => {
  it('is a square with room around the box, kept inside the image', () => {
    expect(frameAround(grid, { left: 100, top: 80, right: 140, bottom: 100 }, 3)).toEqual({ left: 60, top: 30, width: 120, height: 120 });
    expect(frameAround(grid, { left: 0, top: 0, right: 40, bottom: 40 }, 3)).toEqual({ left: 0, top: 0, width: 120, height: 120 });
    // Larger than the image is high, so it takes the whole height.
    expect(frameAround(grid, { left: 20, top: 0, right: 280, bottom: 200 })).toEqual({ left: 20, top: 0, width: 260, height: 200 });
    expect(frameAround(grid, { left: 150, top: 90, right: 153, bottom: 92 }, 3).width).toBe(48);
  });

  it('serves again only for boxes that are inside it and not tiny in it', () => {
    const f = { left: 0, top: 0, width: 240, height: 200 };
    expect(suits(f, { left: 10, top: 10, right: 60, bottom: 40 })).toBe(true);
    expect(suits(f, { left: 10, top: 10, right: 20, bottom: 20 })).toBe(false);
    expect(suits(f, { left: 200, top: 10, right: 250, bottom: 40 })).toBe(false);
  });

  it('fills the model’s picture with its longer side', () => {
    const f = { left: 20, top: 40, width: 128, height: 64 };
    expect(toModel(f, 20, 40)).toEqual([0, 0]);
    expect(toModel(f, 148, 104)).toEqual([INPUT, INPUT / 2]);
  });
});

describe('from the model’s answer to an outline', () => {
  const frame: Frame = { left: 40, top: 20, width: 128, height: 128 };

  it('lands on the right pixels', () => {
    const p = pieceFrom(scores(frame, (x, y) => x >= 60 && x < 100 && y >= 50 && y < 70), frame, grid, always, [])!;
    expect({ left: p.left, top: p.top, width: p.width, height: p.height }).toEqual({ left: 60, top: 50, width: 40, height: 20 });
    expect(pixels(p)).toBe(800);
    expect(covers(p, 60, 50)).toBe(true);
    expect(covers(p, 59, 50)).toBe(false);
    const m = measure(p, grid);
    expect(m.length / 400).toBeCloseTo(1, 1);
    expect(m.width / 200).toBeCloseTo(1, 1);
    expect(m.cut).toBe(false);
  });

  it('drops crumbs and fills pinholes, unless they were clicked', () => {
    const answer = scores(frame, (x, y) => (x >= 60 && x < 100 && y >= 50 && y < 90 && !(x >= 70 && x < 72 && y >= 60 && y < 62)) || (x >= 120 && x < 124 && y >= 30 && y < 34));
    expect(pixels(pieceFrom(answer, frame, grid, always, [])!)).toBe(1600);
    expect(pixels(pieceFrom(answer, frame, grid, always, [{ x: 121.5, y: 31.5, add: true }])!)).toBe(1616);
    expect(pixels(pieceFrom(answer, frame, grid, always, [{ x: 70.5, y: 60.5, add: false }])!)).toBe(1596);
  });

  it('leaves out ground without data, and says when nothing is left', () => {
    const answer = scores(frame, (x, y) => x >= 60 && x < 100 && y >= 50 && y < 70);
    expect(pixels(pieceFrom(answer, frame, grid, (i) => i % grid.width < 80, [])!)).toBe(400);
    expect(pieceFrom(answer, frame, grid, () => false, [])).toBeNull();
  });

  it('knows when a feature runs off the image', () => {
    const f = { left: 0, top: 0, width: 128, height: 128 };
    expect(measure(pieceFrom(scores(f, (x, y) => x < 30 && y > 40 && y < 60), f, grid, always, [])!, grid).cut).toBe(true);
  });
});

describe('a moat with a pond beside it', () => {
  const frame: Frame = { left: 40, top: 20, width: 128, height: 128 };
  const moat = (x: number, y: number): boolean => x >= 60 && x < 100 && y >= 40 && y < 80 && !(x >= 68 && x < 92 && y >= 48 && y < 72);
  const pond = (x: number, y: number): boolean => x >= 110 && x < 130 && y >= 40 && y < 60;
  const p = pieceFrom(scores(frame, (x, y) => moat(x, y) || pond(x, y)), frame, grid, always, [])!;

  it('has two outsides and one hole', () => {
    expect(ringsOf(p)).toHaveLength(3);
    const m = measure(p, grid);
    expect(m.areaM2 / (1024 * 100 + 400 * 100)).toBeCloseTo(1, 1);
    expect(m.enclosedM2 / (1600 * 100 + 400 * 100)).toBeCloseTo(1, 1);
    expect(m.length / 700).toBeCloseTo(1, 1);
  });

  it('becomes two polygons, with the hole in the right one', () => {
    const polygons = toPolygons(p, grid);
    expect(polygons.map((rings) => rings.length).sort()).toEqual([1, 2]);
    for (const rings of polygons) for (const ring of rings) expect(ring[0]).toEqual(ring.at(-1));
    // GeoJSON wants outsides anticlockwise and holes clockwise.
    const turn = (ring: [number, number][]): number => ring.slice(1).reduce((sum, [x, y], i) => sum + (ring[i][0] - ring[0][0]) * (y - ring[0][1]) - (x - ring[0][0]) * (ring[i][1] - ring[0][1]), 0);
    const [outside, hole] = polygons.find((rings) => rings.length === 2)!;
    expect(turn(outside)).toBeGreaterThan(0);
    expect(turn(hole)).toBeLessThan(0);
  });

  it('comes back the same on its own grid, and in place on a finer one', () => {
    const polygons = toPolygons(p, grid);
    expect(fromPolygons(polygons, grid)).toEqual(p);
    const finer: Grid = { ...grid, left: grid.left + 200, top: grid.top - 100, resX: 5, resY: 5, width: 400, height: 300 };
    expect(sameGrid(grid, finer)).toBe(false);
    const q = fromPolygons(polygons, finer)!;
    expect({ left: q.left, top: q.top, width: q.width, height: q.height }).toEqual({ left: 80, top: 60, width: 140, height: 80 });
    expect(pixels(q)).toBe(pixels(p) * 4);
    expect(fromPolygons(polygons, { ...grid, left: grid.left + 50_000 })).toBeNull();
  });

  it('is drawn with a line inside its edge, and filled only while it is worked on', () => {
    const size = measure(p, grid);
    const r = { method: 'outline', kind: 'outlines', grid, outlines: { list: [{ id: 7, name: 'Moat', piece: p, size, cut: false }], active: 7 } } as unknown as AnalysisResult;
    const alpha = (rgba: Uint8ClampedArray, x: number, y: number): number => rgba[(y * grid.width + x) * 4 + 3];
    const still = renderResult(r, {});
    expect(alpha(still, 60, 60)).toBe(255);
    expect(alpha(still, 64, 60)).toBe(0);
    expect(alpha(still, 59, 60)).toBeGreaterThan(0);
    expect(alpha(still, 80, 60)).toBe(0);
    expect(alpha(renderResult(r, { working: true }), 64, 60)).toBeGreaterThan(0);
  });
});
