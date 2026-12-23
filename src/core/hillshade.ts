import { blending, type BlendMode } from './blend';
import { converter, gridBox, pixelSizeM } from './geo';
import type { Grid } from './types';

/**
 * A hillshade for the open image, made from heights on the tiles of a web map. Heights lie on squares of a Mercator
 * map, so they are bent onto the grid of the image. What is kept is how steeply the ground rises towards the east and
 * the north. From those two, light from any side is quick to work out again.
 */

/** Pixels along one side of a tile of heights. */
export const TILE = 512;
/** Metres around the equator on a web map. */
const AROUND = 2 * Math.PI * 6378137;
/** Few enough tiles to download in seconds and to hold in memory. */
const MOST_TILES = 40;

/** Heights in metres on the pixels of a web map at one zoom, for a window of that map. */
export interface Heights {
  z: number;
  /** First column and row, counted in pixels from the top left of the world. */
  left: number;
  top: number;
  width: number;
  height: number;
  data: Float32Array<ArrayBuffer>;
}
export type HeightWindow = Omit<Heights, 'data'>;

/** How steeply the ground rises at every pixel of an image, in metres per metre. */
export interface Relief {
  grid: Grid;
  east: Float32Array;
  north: Float32Array;
  /** Distance between the heights it was made from, in metres. */
  spacing: number;
}

export const worldPixel = (lng: number, lat: number, z: number): [number, number] => {
  const across = TILE * 2 ** z;
  return [((lng + 180) / 360) * across, ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * across];
};

/** Metres on the ground between two heights at a zoom and latitude. */
export const spacingAt = (z: number, lat: number): number => (AROUND * Math.cos((lat * Math.PI) / 180)) / (TILE * 2 ** z);

/** The part of the world map that holds an image, with room at the edges for the pixels that each slope is made from. */
export function windowAt(grid: Grid, z: number): HeightWindow {
  const [west, south, east, north] = gridBox(grid);
  const [x0, y0] = worldPixel(west, north, z);
  const [x1, y1] = worldPixel(east, south, z);
  const across = TILE * 2 ** z;
  const span = (a: number, b: number): [number, number] => [Math.max(0, Math.floor(a) - 3), Math.min(across, Math.ceil(b) + 3)];
  const [left, right] = span(x0, x1);
  const [top, bottom] = span(y0, y1);
  return { z, left, top, width: right - left, height: bottom - top };
}

export function tilesOf(w: HeightWindow): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let y = Math.floor(w.top / TILE); y * TILE < w.top + w.height; y++) for (let x = Math.floor(w.left / TILE); x * TILE < w.left + w.width; x++) out.push({ x, y });
  return out;
}

/** The zoom whose heights lie about as close together as the pixels of the image. Finer ones would show nothing more. */
export function zoomFor(grid: Grid, finest: number): number {
  const [, south, , north] = gridBox(grid);
  const { x, y } = pixelSizeM(grid);
  const lat = (south + north) / 2;
  let z = Math.min(finest, Math.max(0, Math.ceil(Math.log2(spacingAt(0, lat) / (Math.min(x, y) * 1.4)))));
  while (z > 0 && tilesOf(windowAt(grid, z)).length > MOST_TILES) z--;
  return z;
}

/** The same window, a number of zooms further in. */
export const closer = (w: HeightWindow, by: number): HeightWindow => ({ z: w.z + by, left: w.left * 2 ** by, top: w.top * 2 ** by, width: w.width * 2 ** by, height: w.height * 2 ** by });

/**
 * How many zooms further in to read. The archive rounds heights to half a metre at zoom 12, a quarter at 13, and so on,
 * which turns gentle slopes into steps. Finer heights, averaged, have no such steps.
 */
export function extraFor(w: HeightWindow, finest: number): number {
  let by = Math.max(0, Math.min(2, finest - w.z));
  while (by > 0 && tilesOf(closer(w, by)).length > MOST_TILES) by--;
  return by;
}

/** Averages heights read "by" zooms further in than the window they are for. */
export function averaged(h: Heights, by: number): Heights {
  if (!by) return h;
  const f = 2 ** by;
  const [width, height] = [h.width / f, h.height / f];
  const data = new Float32Array(width * height);
  for (let y = 0, i = 0; y < h.height; y++) {
    const row = Math.floor(y / f) * width;
    for (let x = 0; x < h.width; x++, i++) data[row + Math.floor(x / f)] += h.data[i] / (f * f);
  }
  return { z: h.z - by, left: h.left / f, top: h.top / f, width, height, data };
}

/** Three bytes hold a height: whole metres in two, and parts of a metre in the third. */
export function heightsFrom(rgba: Uint8Array | Uint8ClampedArray): Float32Array<ArrayBuffer> {
  const out = new Float32Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = rgba[i * 4] * 256 + rgba[i * 4 + 1] + rgba[i * 4 + 2] / 256 - 32768;
  return out;
}

/** Copies a tile into the window. A tile from further out, "up" zooms above, is enlarged smoothly. */
export function layTile(into: Heights, tile: Float32Array, x: number, y: number, up = 0): void {
  const x0 = Math.max(into.left, x * TILE);
  const x1 = Math.min(into.left + into.width, (x + 1) * TILE);
  const y0 = Math.max(into.top, y * TILE);
  const y1 = Math.min(into.top + into.height, (y + 1) * TILE);
  const scale = 2 ** up;
  const [ox, oy] = [Math.floor(x / scale) * TILE, Math.floor(y / scale) * TILE];
  const w = new Float64Array(8);
  for (let py = y0; py < y1; py++) {
    const row = (py - into.top) * into.width - into.left;
    if (!up) {
      into.data.set(tile.subarray((py - y * TILE) * TILE + x0 - x * TILE, (py - y * TILE) * TILE + x1 - x * TILE), row + x0);
      continue;
    }
    const v = (py + 0.5) / scale - 0.5 - oy;
    for (let px = x0; px < x1; px++) into.data[row + px] = splineAt(tile, TILE, TILE, (px + 0.5) / scale - 0.5 - ox, v, w);
  }
}

/** Weights of four neighbours for a smooth curve through the middle, and how fast each weight changes. */
function weights(t: number, w: Float64Array, slope: Float64Array): void {
  const s = 1 - t;
  w[0] = (s * s * s) / 6;
  w[1] = (3 * t * t * t - 6 * t * t + 4) / 6;
  w[2] = (3 * s * s * s - 6 * s * s + 4) / 6;
  w[3] = (t * t * t) / 6;
  slope[0] = (-s * s) / 2;
  slope[1] = (3 * t * t - 4 * t) / 2;
  slope[2] = (-3 * s * s + 4 * s) / 2;
  slope[3] = (t * t) / 2;
}

const spare = new Float64Array(4);
function splineAt(data: Float32Array, width: number, height: number, u: number, v: number, w: Float64Array): number {
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const [wx, wy] = [w.subarray(0, 4), w.subarray(4, 8)];
  weights(u - i, wx, spare);
  weights(v - j, wy, spare);
  let sum = 0;
  for (let b = 0; b < 4; b++) {
    const row = Math.min(height - 1, Math.max(0, j + b - 1)) * width;
    for (let a = 0; a < 4; a++) sum += wy[b] * wx[a] * data[row + Math.min(width - 1, Math.max(0, i + a - 1))];
  }
  return sum;
}

/** Projecting every pixel is slow, so a coarse mesh is projected and the places inside it are worked out in proportion. */
const MESH = 16;

/** How steep the ground is at every pixel of an image. */
export function reliefOnto(grid: Grid, h: Heights, onProgress?: (p: number) => void): Relief {
  const { width, height } = grid;
  const { toLngLat } = converter(grid.proj);
  const across = TILE * 2 ** h.z;
  const cols = Math.ceil(width / MESH) + 1;
  const rows = Math.ceil(height / MESH) + 1;
  const [nodeX, nodeY] = [new Float64Array(cols * rows), new Float64Array(cols * rows)];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const [x, y] = worldPixel(...toLngLat(grid.left + i * MESH * grid.resX, grid.top - j * MESH * grid.resY), h.z);
      nodeX[j * cols + i] = x - h.left - 0.5;
      nodeY[j * cols + i] = y - h.top - 0.5;
    }
  }
  const east = new Float32Array(width * height).fill(NaN);
  const north = new Float32Array(width * height).fill(NaN);
  const [wx, wy, sx, sy] = [new Float64Array(4), new Float64Array(4), new Float64Array(4), new Float64Array(4)];
  for (let row = 0; row < height; row++) {
    const y = (row + 0.5) / MESH;
    const j = Math.floor(y);
    const t = y - j;
    // Metres between heights shrink towards the poles, and hardly change along a row.
    const middle = nodeY[j * cols + (cols >> 1)] * (1 - t) + nodeY[(j + 1) * cols + (cols >> 1)] * t + h.top + 0.5;
    const metres = AROUND / Math.cosh(Math.PI * (1 - (2 * middle) / across)) / across;
    for (let col = 0; col < width; col++) {
      const x = (col + 0.5) / MESH;
      const i = Math.floor(x);
      const s = x - i;
      const n = j * cols + i;
      const [a, b, c, d] = [(1 - s) * (1 - t), s * (1 - t), (1 - s) * t, s * t];
      const u = nodeX[n] * a + nodeX[n + 1] * b + nodeX[n + cols] * c + nodeX[n + cols + 1] * d;
      const v = nodeY[n] * a + nodeY[n + 1] * b + nodeY[n + cols] * c + nodeY[n + cols + 1] * d;
      const [p, q] = [Math.floor(u), Math.floor(v)];
      if (p < 1 || q < 1 || p + 2 >= h.width || q + 2 >= h.height) continue;
      weights(u - p, wx, sx);
      weights(v - q, wy, sy);
      let [e, f] = [0, 0];
      for (let k = 0, at = (q - 1) * h.width + p - 1; k < 4; k++, at += h.width) {
        const [h0, h1, h2, h3] = [h.data[at], h.data[at + 1], h.data[at + 2], h.data[at + 3]];
        e += wy[k] * (sx[0] * h0 + sx[1] * h1 + sx[2] * h2 + sx[3] * h3);
        f += sy[k] * (wx[0] * h0 + wx[1] * h1 + wx[2] * h2 + wx[3] * h3);
      }
      east[row * width + col] = e / metres;
      // Rows run south, and the slope is wanted towards the north.
      north[row * width + col] = -f / metres;
    }
    if (row % 256 === 255) onProgress?.(row / height);
  }
  const [, south, , top] = gridBox(grid);
  return { grid, east, north, spacing: spacingAt(h.z, (south + top) / 2) };
}

/** Where the light comes from: degrees clockwise from north, or several sides at once. */
export type Light = number | 'several';

export const LIGHTS: { light: Light; name: string }[] = [
  { light: 315, name: 'North-west' },
  { light: 'several', name: 'Several sides' },
  { light: 0, name: 'North' },
  { light: 45, name: 'North-east' },
  { light: 90, name: 'East' },
  { light: 135, name: 'South-east' },
  { light: 180, name: 'South' },
  { light: 225, name: 'South-west' },
  { light: 270, name: 'West' },
];

const sun = (azimuth: number, height: number): [number, number, number] => {
  const [a, e] = [(azimuth * Math.PI) / 180, (height * Math.PI) / 180];
  return [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)];
};
const sunsFor = (light: Light): [number, number, number][] => (light === 'several' ? [225, 270, 315, 360].map((a) => sun(a, 35)) : [sun(light, 45)]);

/** How often heights are multiplied, at most. Beyond this, only the errors of the heights would show. */
export const MOST_LIFT = 30;

/**
 * How many times to raise the heights so that the steeper slopes of this ground stand out. In mountains that is not at
 * all, and on a plain, where a bank of two metres matters, it is a great deal.
 */
export function usualLift({ east, north }: Relief): number {
  const steps: number[] = [];
  const step = Math.max(1, Math.floor(east.length / 40_000));
  for (let i = 0; i < east.length; i += step) if (east[i] === east[i]) steps.push(Math.hypot(east[i], north[i]));
  if (!steps.length) return 1;
  const steep = steps.sort((a, b) => a - b)[Math.floor(steps.length * 0.95)];
  const lift = Math.min(MOST_LIFT / 2, Math.max(1, 0.6 / (steep || 0.001)));
  return lift < 3 ? Math.round(lift * 2) / 2 : Math.round(lift);
}

/** The grey of level ground that suits a way of blending. Level ground then keeps the look of what lies below, and only slopes are lit or shaded. */
export function levelGrey(blend: BlendMode): number {
  const { neutral } = blending(blend);
  // Without a little room on the far side, one half of the slopes could not be told from level ground.
  return neutral === null ? 0.72 : Math.min(0.9, Math.max(0.1, neutral));
}

/** Paints light and shade in greys. "flat" is the grey of level ground, from 0 to 1: the lit side goes from there to white, and the far side to black. */
export function paintShade({ east, north }: Relief, light: Light, lift: number, flat: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(east.length * 4);
  const suns = sunsFor(light);
  const level = suns[0][2];
  // The most light any slope can catch from all sides together.
  const most = Math.hypot(...[0, 1, 2].map((k) => suns.reduce((a, v) => a + v[k], 0) / suns.length));
  for (let i = 0; i < east.length; i++) {
    const e = east[i] * lift;
    const n = north[i] * lift;
    if (e !== e) continue;
    const long = Math.sqrt(e * e + n * n + 1);
    let lit = 0;
    for (const [sx, sy, sz] of suns) lit += Math.max(0, (sz - e * sx - n * sy) / long);
    lit /= suns.length;
    const grey = 255 * (lit < level ? (flat * lit) / level : flat + ((1 - flat) * (lit - level)) / (most - level));
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = grey;
    out[i * 4 + 3] = 255;
  }
  return out;
}
