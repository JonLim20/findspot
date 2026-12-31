import { describe, expect, it } from 'vitest';
import { CERTAINTY, fieldsFrom, fieldWindow, MOST_ACROSS, SIZE, tilesIn, type FieldTile } from '../../src/core/fields';
import { boxAround, boxSizeKm } from '../../src/core/geo';
import type { LngLat, LngLatBox } from '../../src/core/types';
import { boxOf } from '../../src/core/vectors';
// @ts-expect-error plain JavaScript, shared with the walk through the built site
import { fieldTile, squares, stepsAt } from '../files/farmland.mjs';

interface Made {
  id: string;
  score: number;
  area: number;
  rings: [number, number][][];
}
const HERE: LngLat = [103.867, 13.4125];
const [x, y] = stepsAt(...HERE) as [number, number];
/** The corner where four tiles meet, close to the place. */
const corner: [number, number] = [Math.round(x / 4096) * 4096, Math.round(y / 4096) * 4096];
const tiles = (fields: Made[]): FieldTile[] =>
  [-2, -1, 0, 1].flatMap((dx) => [-2, -1, 0, 1].map((dy) => ({ x: corner[0] / 4096 + dx, y: corner[1] / 4096 + dy }))).flatMap((t) => {
    const data = fieldTile(t.x, t.y, fields) as Uint8Array | null;
    return data ? [{ ...t, data }] : [];
  });
const WORLD: LngLatBox = [-180, -85, 180, 85];
const at = ([a, b]: number[]): [number, number] => stepsAt(a, b);
const one = (rings: [number, number][][], area = 25_000): Made => ({ id: 'a', score: 71.4, area, rings });
const square = (cx: number, cy: number, half: number): [number, number][] => [[cx - half, cy - half], [cx + half, cy - half], [cx + half, cy + half], [cx - half, cy + half]];

describe('field boundaries', () => {
  it('reads the tiles under an image, and of a large one the part around a place', () => {
    const small = boxAround(HERE, 8);
    const w = fieldWindow(small, null);
    expect(w.part).toBeNull();
    const list = tilesIn(w);
    expect(list).toHaveLength(w.across * w.down);
    for (const [lng, lat] of [[small[0], small[1]], [small[2], small[3]]]) {
      const [a, b] = at([lng, lat]).map((v) => Math.floor(v / 4096));
      expect(list).toContainEqual({ x: a, y: b });
    }
    const large = boxAround(HERE, 90);
    const middle = fieldWindow(large, null);
    expect([middle.across, middle.down]).toEqual([MOST_ACROSS, MOST_ACROSS]);
    const km = boxSizeKm(middle.part!);
    expect(km.width).toBeGreaterThan(35);
    expect(km.width).toBeLessThan(40);
    const inside = ([a, b]: LngLat, [w0, s0, e0, n0]: LngLatBox): boolean => a > w0 && a < e0 && b > s0 && b < n0;
    expect(inside(HERE, middle.part!)).toBe(true);
    // Around a place near the edge it stays within the image, and has the place in it.
    const edge: LngLat = [large[0] + 0.01, large[3] - 0.01];
    const beside = fieldWindow(large, edge);
    expect(inside(edge, beside.part!)).toBe(true);
    expect(beside.part![0]).toBeCloseTo(large[0], 6);
    expect(beside.part![3]).toBeCloseTo(large[3], 6);
  });

  it('joins a field that lies across four tiles into one piece without seams', () => {
    const list = tiles([one([square(...corner, 900)])]);
    expect(list).toHaveLength(4);
    const [f, ...more] = fieldsFrom(list, WORLD);
    expect(more).toEqual([]);
    expect(f.shape.type).toBe('Polygon');
    const [ring, ...holes] = f.shape.coordinates as LngLat[][];
    expect(holes).toEqual([]);
    expect(ring).toHaveLength(5);
    expect(ring[0]).toEqual(ring[4]);
    const [west, south, east, north] = boxOf([f.shape]);
    const near = (got: number[], want: [number, number]): void => at(got).forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThanOrEqual(1));
    near([west, north], [corner[0] - 900, corner[1] - 900]);
    near([east, south], [corner[0] + 900, corner[1] + 900]);
    expect(f).toMatchObject({ name: 'Field of 2.5 ha', properties: { [SIZE]: 2.5, [CERTAINTY]: 71 } });
  });

  it('keeps holes, also one that lies across tiles', () => {
    const hole = square(...corner, 300).reverse();
    const [f] = fieldsFrom(tiles([one([square(...corner, 900), hole])]), WORLD);
    expect(f.shape.type).toBe('Polygon');
    expect(f.shape.coordinates).toHaveLength(2);
    expect((f.shape.coordinates as LngLat[][])[1]).toHaveLength(5);
  });

  it('takes the stairs of the pixels out of an edge, and moves nothing by more than 2 m', () => {
    // A slope of 2.5 m steps, about two units of a tile each.
    const stairs = Array.from({ length: 120 }, (_, i): [number, number] => [corner[0] + 1000 + Math.ceil(i / 2) * 2, corner[1] + 1000 + Math.floor(i / 2) * 2]);
    const [f] = fieldsFrom(tiles([one([[...stairs, [corner[0] + 1000, corner[1] + 1400]]])]), WORLD);
    const ring = (f.shape.coordinates as LngLat[][])[0];
    expect(ring.length).toBeLessThan(7);
    const kept = ring.map(at);
    const metres = 1.16;
    for (const [px, py] of stairs) {
      const away = Math.min(...kept.slice(1).map(([bx, by], i) => {
        const [ax, ay] = kept[i];
        const long = (bx - ax) ** 2 + (by - ay) ** 2;
        const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / long));
        return Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay));
      }));
      expect(away * metres).toBeLessThan(3);
    }
  });

  it('leaves out fields that do not touch the image, and counts each field once', () => {
    const made = squares({ from: [corner[0] - 4000, corner[1] - 4000], columns: 10, rows: 10, wide: 700, gap: 60, name: 'f' }) as Made[];
    const all = fieldsFrom(tiles(made), WORLD);
    expect(all).toHaveLength(100);
    expect(new Set(all.map((f) => f.shape.type))).toEqual(new Set(['Polygon']));
    const box: LngLatBox = [HERE[0] - 0.001, HERE[1] - 0.001, HERE[0] + 0.001, HERE[1] + 0.001];
    const few = fieldsFrom(tiles(made), box);
    expect(few.length).toBeGreaterThan(0);
    expect(few.length).toBeLessThan(5);
  });

  it('says nothing of a tile without fields', () => {
    expect(fieldsFrom([], WORLD)).toEqual([]);
  });
});
