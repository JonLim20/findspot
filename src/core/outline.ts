import { converter, pixelSizeM } from './geo';
import { outlines, smallestRectangle, type Point, type Shape } from './shapes';
import type { Grid, LngLat } from './types';

/**
 * The sums around the Outline model: which part of the picture it looks at, where a click lands in it, and how its
 * answer becomes an outline on the image's own pixels.
 */

/** Side of the picture the model reads, and of the rough answer it gives back. */
export const INPUT = 1024;
export const LOW = 256;

/** A part of the image, in whole pixels. */
export interface Frame {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A box in pixels of the image. Its edges may fall between pixels. */
export interface PixelBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Correction {
  x: number;
  y: number;
  /** True for ground to add and false for ground to take away. */
  add: boolean;
}

/** One traced feature: a small mask and where it sits in the image. */
export interface Piece extends Frame {
  mask: Uint8Array;
}

/** A smaller part than this has too little in it to tell one thing from another. */
const SMALLEST_FRAME = 48;

/** The square around a box that is "room" times its size, moved and trimmed to stay inside the image. */
export function frameAround(grid: Pick<Grid, 'width' | 'height'>, box: PixelBox, room = 1): Frame {
  const side = Math.max(SMALLEST_FRAME, Math.ceil(Math.max(box.right - box.left, box.bottom - box.top) * room));
  const width = Math.min(grid.width, side);
  const height = Math.min(grid.height, side);
  const fit = (middle: number, size: number, all: number): number => Math.min(all - size, Math.max(0, Math.round(middle - size / 2)));
  return { left: fit((box.left + box.right) / 2, width, grid.width), top: fit((box.top + box.bottom) / 2, height, grid.height), width, height };
}

export const holds = (f: Frame, box: PixelBox): boolean => box.left >= f.left && box.top >= f.top && box.right <= f.left + f.width && box.bottom <= f.top + f.height;

/** Whether a part that was read before can serve for this box. Anything much smaller than the part would be too coarse in it. */
export function suits(f: Frame, box: PixelBox): boolean {
  return holds(f, box) && Math.max(box.right - box.left, box.bottom - box.top) * 12 >= Math.max(f.width, f.height);
}

const scaleOf = (f: Frame): number => INPUT / Math.max(f.width, f.height);

export function toModel(f: Frame, x: number, y: number): [number, number] {
  const k = scaleOf(f);
  return [(x - f.left) * k, (y - f.top) * k];
}

/**
 * Turns the model's rough answer into a mask on the image's pixels. Scores above 0 are inside. Crumbs far smaller than
 * the main part are dropped and pinholes are filled, unless the user clicked there on purpose.
 */
export function pieceFrom(scores: Float32Array, f: Frame, grid: Pick<Grid, 'width'>, usable: (i: number) => boolean, clicks: Correction[]): Piece | null {
  const { width, height } = f;
  const k = (scaleOf(f) * LOW) / INPUT;
  const mask = new Uint8Array(width * height);
  const last = LOW - 1;
  for (let y = 0; y < height; y++) {
    const v = Math.min(last, Math.max(0, (y + 0.5) * k - 0.5));
    const y0 = Math.min(last - 1, Math.floor(v));
    const fy = v - y0;
    for (let x = 0; x < width; x++) {
      if (!usable((f.top + y) * grid.width + f.left + x)) continue;
      const u = Math.min(last, Math.max(0, (x + 0.5) * k - 0.5));
      const x0 = Math.min(last - 1, Math.floor(u));
      const fx = u - x0;
      const i = y0 * LOW + x0;
      const score = (scores[i] * (1 - fx) + scores[i + 1] * fx) * (1 - fy) + (scores[i + LOW] * (1 - fx) + scores[i + LOW + 1] * fx) * fy;
      if (score > 0) mask[y * width + x] = 1;
    }
  }
  tidy(mask, f, clicks);
  return trimmed(mask, f);
}

export function tidy(mask: Uint8Array, f: Frame, clicks: Correction[]): void {
  const { width, height } = f;
  const clicked = (add: boolean): Set<number> => new Set(clicks.filter((c) => c.add === add).map((c) => (Math.floor(c.y) - f.top) * width + Math.floor(c.x) - f.left));
  const parts = regions(mask, width, height, 1);
  const biggest = parts.reduce((n, p) => Math.max(n, p.pixels.length), 0);
  const wanted = clicked(true);
  for (const p of parts) if (p.pixels.length < biggest * 0.1 && !p.pixels.some((i) => wanted.has(i))) for (const i of p.pixels) mask[i] = 0;
  const unwanted = clicked(false);
  for (const h of regions(mask, width, height, 0)) {
    if (!h.edge && h.pixels.length < Math.max(3, biggest * 0.01) && !h.pixels.some((i) => unwanted.has(i))) for (const i of h.pixels) mask[i] = 1;
  }
}

/** Connected parts of a mask that hold the given value, and whether each touches the edge. */
function regions(mask: Uint8Array, width: number, height: number, value: 0 | 1): { pixels: number[]; edge: boolean }[] {
  const seen = new Uint8Array(mask.length);
  const found: { pixels: number[]; edge: boolean }[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (seen[start] || mask[start] !== value) continue;
    const pixels = [start];
    let edge = false;
    seen[start] = 1;
    for (let at = 0; at < pixels.length; at++) {
      const i = pixels[at];
      const x = i % width;
      const visit = (j: number): void => {
        if (!seen[j] && mask[j] === value) {
          seen[j] = 1;
          pixels.push(j);
        }
      };
      if (x > 0) visit(i - 1);
      else edge = true;
      if (x < width - 1) visit(i + 1);
      else edge = true;
      if (i >= width) visit(i - width);
      else edge = true;
      if (i < (height - 1) * width) visit(i + width);
      else edge = true;
    }
    found.push({ pixels, edge });
  }
  return found;
}

/** Cuts a mask down to the part that is filled. */
export function trimmed(mask: Uint8Array, f: Frame): Piece | null {
  let [left, top, right, bottom] = [f.width, f.height, -1, -1];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const x = i % f.width;
    const y = (i - x) / f.width;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  if (right < 0) return null;
  const width = right - left + 1;
  const height = bottom - top + 1;
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) out.set(mask.subarray((top + y) * f.width + left, (top + y) * f.width + left + width), y * width);
  return { left: f.left + left, top: f.top + top, width, height, mask: out };
}

export function covers(p: Piece, col: number, row: number): boolean {
  const x = col - p.left;
  const y = row - p.top;
  return x >= 0 && y >= 0 && x < p.width && y < p.height && p.mask[y * p.width + x] === 1;
}

/** Outlines in pixels of the image, the outside of each part first and then any holes. */
export function ringsOf(p: Piece): Point[][] {
  return (outlines(Int32Array.from(p.mask), p.width, () => true).get(1) ?? []).map((ring) => ring.map(([x, y]): Point => [x + p.left, y + p.top]));
}

/** Area inside a ring in pixels. It is negative when the ring goes round a hole. */
const areaOf = (ring: Point[]): number => ring.reduce((sum, [x, y], i) => sum + ring.at(i - 1)![0] * y - x * ring.at(i - 1)![1], 0) / 2;

export function measure(p: Piece, grid: Grid): Shape & { /** True when the feature runs off the image, so that its true size is larger. */ cut: boolean } {
  const pixel = pixelSizeM(grid);
  const each = pixel.x * pixel.y;
  const rings = ringsOf(p);
  const pixels = p.mask.reduce((a, b) => a + b, 0);
  return {
    pixels,
    areaM2: pixels * each,
    enclosedM2: rings.map(areaOf).filter((a) => a > 0).reduce((a, b) => a + b, 0) * each,
    ...smallestRectangle(rings.flat().map(([x, y]): Point => [x * pixel.x, y * pixel.y])),
    cut: p.left === 0 || p.top === 0 || p.left + p.width === grid.width || p.top + p.height === grid.height,
  };
}

/** The outlines as map positions, in the order GeoJSON wants: outsides anticlockwise, and every ring closed. */
export function toPolygons(p: Piece, grid: Grid): LngLat[][][] {
  const { toLngLat } = converter(grid.proj);
  const place = (ring: Point[]): LngLat[] => [...ring, ring[0]].reverse().map(([x, y]) => toLngLat(grid.left + x * grid.resX, grid.top - y * grid.resY));
  const rings = ringsOf(p);
  const outsides = rings.filter((r) => areaOf(r) > 0);
  const polygons = outsides.map((r) => [place(r)]);
  for (const hole of rings.filter((r) => areaOf(r) < 0)) {
    // A step to the side of the hole's first corner lies in the ground around it, which belongs to one part only.
    const [x, y] = hole[0];
    const owner = outsides.length === 1 ? 0 : outsides.findIndex((r) => within(r, x, y));
    polygons[Math.max(0, owner)].push(place(hole));
  }
  return polygons;
}

function within(ring: Point[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring.at(i - 1)!;
    const [bx, by] = ring[i];
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside;
  }
  return inside;
}

/** Draws outlines again on another image of the same place, by filling them pixel by pixel. */
export function fromPolygons(polygons: LngLat[][][], grid: Grid): Piece | null {
  const { fromLngLat } = converter(grid.proj);
  const rings = polygons.flat().map((ring) =>
    ring.map(([lng, lat]): Point => {
      const [x, y] = fromLngLat(lng, lat);
      return [(x - grid.left) / grid.resX, (grid.top - y) / grid.resY];
    }),
  );
  const mask = new Uint8Array(grid.width * grid.height);
  for (let row = 0; row < grid.height; row++) {
    const y = row + 0.5;
    const cuts: number[] = [];
    for (const ring of rings) {
      for (let i = 1; i < ring.length; i++) {
        const [ax, ay] = ring[i - 1];
        const [bx, by] = ring[i];
        if (ay > y !== by > y) cuts.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
    }
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) {
      for (let col = Math.max(0, Math.ceil(cuts[i] - 0.5)); col < Math.min(grid.width, cuts[i + 1] - 0.5); col++) mask[row * grid.width + col] = 1;
    }
  }
  return trimmed(mask, { left: 0, top: 0, width: grid.width, height: grid.height });
}

export const sameGrid = (a: Grid, b: Grid): boolean => a.proj === b.proj && (['left', 'top', 'resX', 'resY', 'width', 'height'] as const).every((k) => a[k] === b[k]);
