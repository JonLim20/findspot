import { fromBlob, fromUrl, Pool, type GeoTIFF, type GeoTIFFImage } from 'geotiff';
import { readWindow, type BlockCache } from './blocks';
import { converter, isGeographic, isModernLngLat, projForEpsg } from './geo';
import { aboutSystem, fromGeoKeys } from './projection';
import type { Grid, LngLatBox, RawGeoKeys } from './types';

let pool: Pool | null | undefined;
/** Decoding runs in background workers so the page stays responsive. */
function decoderPool(): Pool | null {
  if (pool === undefined) {
    pool = typeof Worker === 'undefined' ? null : new Pool(Math.min(6, navigator.hardwareConcurrency || 2), () => new Worker(new URL('../worker/decoder.worker.ts', import.meta.url), { type: 'module' }));
  }
  return pool;
}

interface Level {
  image: GeoTIFFImage;
  /** How many full-detail pixels fit across one pixel of this level. */
  factorX: number;
  factorY: number;
}

export interface OpenRaster {
  levels: Level[];
  width: number;
  height: number;
  bandCount: number;
  /** Pixel (col, row) to map units: x = a*col + b*row + c, y = d*col + e*row + f. */
  affine: [number, number, number, number, number, number];
  proj: string;
  epsg?: number;
  geoKeys?: RawGeoKeys;
  /** What to tell people about its map system, when that is an old one. */
  about: string | null;
  nodata: number | null;
  bits: number;
  float: boolean;
  /** Description stored in the file for each band, when there is one. */
  descriptions: (string | null)[];
  tags: Record<string, string>;
  hasAlpha: boolean;
}

export class PlainError extends Error {}

// Reading in blocks fetches a file's whole header at once, rather than in a dozen round trips. geotiff.js documents
// these two settings but leaves them out of its types.
const REMOTE: Parameters<typeof fromUrl>[1] & { blockSize: number; cacheSize: number } = { allowFullFile: true, blockSize: 65_536, cacheSize: 64 };

/**
 * Whoever reads many squares of a file at the same time has to keep room for all of them, in blocks of 64 KB: one that
 * is dropped before its reader comes for it counts as a failed download.
 */
export async function openRaster(source: string | Blob, signal?: AbortSignal, blocks = REMOTE.cacheSize): Promise<OpenRaster> {
  let tiff: GeoTIFF;
  try {
    tiff = typeof source === 'string' ? await fromUrl(source, { ...REMOTE, cacheSize: Math.max(blocks, REMOTE.cacheSize) } as typeof REMOTE, signal) : await fromBlob(source, signal);
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new PlainError(
      typeof source === 'string'
        ? 'The image archive did not answer. Check your connection and try again.'
        : 'Findspot could not read this file. It needs a GeoTIFF, which usually ends in .tif or .tiff.',
      { cause: e },
    );
  }
  const base = await tiff.getImage(0);
  const count = await tiff.getImageCount();
  const levels: Level[] = [{ image: base, factorX: 1, factorY: 1 }];
  for (let i = 1; i < count; i++) {
    const image = await tiff.getImage(i);
    const type = Number(image.fileDirectory.getValue('NewSubfileType') ?? 0);
    const isOverview = (type & 1) === 1 && (type & 4) === 0;
    if (!isOverview || image.getSamplesPerPixel() !== base.getSamplesPerPixel()) continue;
    levels.push({ image, factorX: base.getWidth() / image.getWidth(), factorY: base.getHeight() / image.getHeight() });
  }
  levels.sort((a, b) => a.factorX - b.factorX);

  const georef = await readGeoreference(base);
  const nodata = base.getGDALNoData();
  const bandCount = base.getSamplesPerPixel();
  const extra = toList(base.fileDirectory.getValue('ExtraSamples'));
  const descriptions: (string | null)[] = [];
  for (let i = 0; i < Math.min(bandCount, 64); i++) {
    const m = await base.getGDALMetadata(i).catch(() => null);
    descriptions.push(m && typeof m.DESCRIPTION === 'string' ? m.DESCRIPTION : null);
  }
  const general = (await base.getGDALMetadata().catch(() => null)) ?? {};
  const tags: Record<string, string> = {};
  for (const [k, v] of Object.entries(general)) if (typeof v === 'string') tags[k] = v;
  for (const name of ['ImageDescription', 'DateTime', 'Software'] as const) {
    const v = await base.fileDirectory.loadValue(name).catch(() => undefined);
    if (typeof v === 'string') tags[name] = v;
  }
  return {
    levels,
    width: base.getWidth(),
    height: base.getHeight(),
    bandCount,
    ...georef,
    nodata: nodata === null || Number.isNaN(nodata) ? null : nodata,
    bits: base.getBitsPerSample(0),
    float: base.getSampleFormat(0) === 3,
    descriptions,
    tags,
    hasAlpha: bandCount > 1 && extra.length > 0 && (extra[extra.length - 1] === 1 || extra[extra.length - 1] === 2),
  };
}

function toList(v: unknown): number[] {
  if (v == null) return [];
  return typeof v === 'number' ? [v] : Array.from(v as ArrayLike<number>, Number);
}

async function readGeoreference(image: GeoTIFFImage): Promise<Pick<OpenRaster, 'affine' | 'proj' | 'epsg' | 'geoKeys' | 'about'>> {
  const dir = image.fileDirectory;
  const m = toList(await dir.loadValue('ModelTransformation').catch(() => undefined));
  const scale = toList(await dir.loadValue('ModelPixelScale').catch(() => undefined));
  const tie = toList(await dir.loadValue('ModelTiepoint').catch(() => undefined));
  const keys = image.getGeoKeys();
  if (!keys || (m.length < 8 && (scale.length < 2 || tie.length < 6))) {
    throw new PlainError(
      'This picture does not say where on Earth it is, so it cannot be placed on the map. Look for a georeferenced version (a GeoTIFF), or georeference it in QGIS first.',
    );
  }
  const affine: OpenRaster['affine'] =
    m.length >= 8
      ? [m[0], m[1], m[3], m[4], m[5], m[7]]
      : [scale[0], 0, tie[3] - tie[0] * scale[0], 0, -scale[1], tie[4] + tie[1] * scale[1]];
  if (Number(keys.GTRasterTypeGeoKey) === 2) {
    // Coordinates name pixel centres; shift to the outer corner.
    affine[2] -= (affine[0] + affine[1]) / 2;
    affine[5] -= (affine[3] + affine[4]) / 2;
  }
  const code = Number(keys.ProjectedCSTypeGeoKey ?? keys.GeographicTypeGeoKey ?? 0);
  const epsg = code > 0 && code < 32767 ? code : undefined;
  let proj = epsg ? projForEpsg(epsg) : null;
  let about: string | null = null;
  if (!proj) {
    const system = await fromGeoKeys(keys as Record<string, unknown>, affine[5]);
    proj = system.definition;
    about = aboutSystem(system, 'image');
  }
  if (isGeographic(proj) && !(Math.abs(affine[2]) <= 540 && Math.abs(affine[5]) <= 91)) {
    throw new PlainError('This image says that it is in longitude and latitude, but its numbers are not. Its map projection was probably lost on the way. In QGIS, set the right one with Assign Projection and open the new file.');
  }
  const geoKeys: RawGeoKeys = {
    directory: toList(dir.getValue('GeoKeyDirectory')),
    doubles: toList(await dir.loadValue('GeoDoubleParams').catch(() => undefined)),
    ascii: (await dir.loadValue('GeoAsciiParams').catch(() => undefined)) as string | undefined,
  };
  return { affine, proj, epsg, geoKeys, about };
}

/** Outline of the file in its own map units. */
export function rasterExtent(r: OpenRaster): { left: number; right: number; top: number; bottom: number } {
  const [a, b, c, d, e, f] = r.affine;
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [i, j] of [[0, 0], [r.width, 0], [0, r.height], [r.width, r.height]]) {
    xs.push(a * i + b * j + c);
    ys.push(d * i + e * j + f);
  }
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.max(...ys), bottom: Math.min(...ys) };
}

export function rasterBox(r: OpenRaster): LngLatBox {
  const e = rasterExtent(r);
  const { toLngLat } = converter(r.proj);
  const pts = [toLngLat(e.left, e.top), toLngLat(e.right, e.top), toLngLat(e.left, e.bottom), toLngLat(e.right, e.bottom)];
  return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
}

export function rasterPixelSize(r: OpenRaster): { x: number; y: number } {
  const [a, b, , d, e] = r.affine;
  return { x: Math.hypot(a, d), y: Math.hypot(b, e) };
}

/** Large images are read in slices, so that the pieces on their way do not fill the memory and the page keeps answering in between. */
const MAX_SAMPLES_PER_READ = 16_000_000;

/**
 * Reads bands onto a grid, whatever the source projection. Returns one array per requested band with NaN where
 * the source has nothing. "smooth" blends neighbouring pixels, for coarse bands placed on a finer grid.
 */
export async function readOntoGrid(
  r: OpenRaster,
  samples: number[],
  grid: Grid,
  options: { smooth?: boolean; categorical?: boolean; signal?: AbortSignal; onProgress?: (share: number) => void; cache?: BlockCache } = {},
): Promise<Float32Array[]> {
  const size = grid.width * grid.height;
  const out = samples.map(() => new Float32Array(size).fill(NaN));
  const [a, b, c, d, e, f] = r.affine;
  const det = a * e - b * d;
  const direct = sameProjection(grid, r);
  /** Rows and columns of both run the same way. */
  const straight = direct && b === 0 && d === 0;
  const toGridLngLat = converter(grid.proj).toLngLat;
  const fromLngLat = converter(r.proj).fromLngLat;

  // Position in the source image, in full-detail pixels, of a position on the grid.
  const locate = (col: number, row: number): [number, number] => {
    let x = grid.left + col * grid.resX;
    let y = grid.top - row * grid.resY;
    if (!direct) [x, y] = fromLngLat(...toGridLngLat(x, y));
    const dx = x - c;
    const dy = y - f;
    return [(e * dx - b * dy) / det, (a * dy - d * dx) / det];
  };

  // Projecting every pixel is slow, so project a coarse mesh and interpolate inside it.
  const mesh = direct ? Math.max(grid.width, grid.height) : 24;
  const [u0, v0] = locate(grid.width / 2, grid.height / 2);
  const [u1, v1] = locate(grid.width / 2 + 1, grid.height / 2);
  const [u2, v2] = locate(grid.width / 2, grid.height / 2 + 1);
  const ratio = Math.min(Math.hypot(u1 - u0, v1 - v0), Math.hypot(u2 - u0, v2 - v0));
  if (!Number.isFinite(ratio)) return out;

  const level = [...r.levels].reverse().find((l) => l.factorX <= ratio * 1.05) ?? r.levels[0];
  const { image, factorX, factorY } = level;
  const levelW = image.getWidth();
  const levelH = image.getHeight();
  // When the level is still finer than the grid, average a few source pixels per grid pixel.
  const remaining = ratio / factorX;
  const sub = options.categorical || remaining < 1.6 ? 1 : Math.min(4, Math.round(remaining));

  const meshCols = Math.ceil(grid.width / mesh) + 1;
  const meshRows = Math.ceil(grid.height / mesh) + 1;
  const nodeU = new Float64Array(meshCols * meshRows);
  const nodeV = new Float64Array(meshCols * meshRows);
  for (let j = 0; j < meshRows; j++) {
    for (let i = 0; i < meshCols; i++) {
      const [u, v] = locate(i * mesh, j * mesh);
      nodeU[j * meshCols + i] = u / factorX;
      nodeV[j * meshCols + i] = v / factorY;
    }
  }
  const at = (col: number, row: number): [number, number] => {
    const i = Math.min(meshCols - 2, Math.floor(col / mesh));
    const j = Math.min(meshRows - 2, Math.floor(row / mesh));
    const s = col / mesh - i;
    const t = row / mesh - j;
    const n = j * meshCols + i;
    const w00 = (1 - s) * (1 - t);
    const w10 = s * (1 - t);
    const w01 = (1 - s) * t;
    const w11 = s * t;
    return [
      nodeU[n] * w00 + nodeU[n + 1] * w10 + nodeU[n + meshCols] * w01 + nodeU[n + meshCols + 1] * w11,
      nodeV[n] * w00 + nodeV[n + 1] * w10 + nodeV[n + meshCols] * w01 + nodeV[n + meshCols + 1] * w11,
    ];
  };

  const cache: BlockCache = options.cache ?? new Map();
  for (let rowStart = 0; rowStart < grid.height; ) {
    // Read in slices if the source window would be too large to hold in memory.
    let rows = grid.height - rowStart;
    let win = windowFor(at, grid.width, rowStart, rows, levelW, levelH);
    while (win && rows > 1 && (win[2] - win[0]) * (win[3] - win[1]) * samples.length > MAX_SAMPLES_PER_READ) {
      rows = Math.max(1, Math.floor(rows / 2));
      win = windowFor(at, grid.width, rowStart, rows, levelW, levelH);
    }
    if (win) {
      options.signal?.throwIfAborted();
      const data = await readWindow(image, win, samples, decoderPool(), cache, options.signal);
      const w = win[2] - win[0];
      const h = win[3] - win[1];
      const from = { data, w, h, x0: win[0], y0: win[1], nodata: r.nodata };
      if (options.smooth && sub === 1) for (let s = 0; s < samples.length; s++) blendBlock(from, data[s], at, out[s], grid.width, rowStart, rows, straight);
      else sampleBlock(from, at, out, grid.width, rowStart, rows, sub, straight);
    }
    rowStart += rows;
    options.onProgress?.(rowStart / grid.height);
  }
  return out;
}

function sameProjection(g: Grid, r: OpenRaster): boolean {
  // Two files in one system can still count in opposite directions.
  const turned = (proj: string): boolean => /\+axis=/.test(proj);
  if (g.epsg && r.epsg) return g.epsg === r.epsg && turned(g.proj) === turned(r.proj);
  return g.proj === r.proj || (isModernLngLat(g.proj) && isModernLngLat(r.proj));
}

function windowFor(
  at: (col: number, row: number) => [number, number],
  width: number,
  rowStart: number,
  rows: number,
  w: number,
  h: number,
): [number, number, number, number] | null {
  let u0 = Infinity;
  let v0 = Infinity;
  let u1 = -Infinity;
  let v1 = -Infinity;
  for (let i = 0; i <= 16; i++) {
    for (const row of [rowStart, rowStart + rows]) {
      const [u, v] = at((width * i) / 16, row);
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
  }
  const win: [number, number, number, number] = [
    Math.max(0, Math.floor(u0) - 2),
    Math.max(0, Math.floor(v0) - 2),
    Math.min(w, Math.ceil(u1) + 2),
    Math.min(h, Math.ceil(v1) + 2),
  ];
  return win[2] > win[0] && win[3] > win[1] ? win : null;
}

/** Part of a file, one array per band. x0 and y0 are where it begins in the whole image. */
interface Block {
  data: ArrayLike<number>[];
  w: number;
  h: number;
  x0: number;
  y0: number;
  nodata: number | null;
}

type Locate = (col: number, row: number) => [number, number];

/** Fills rows of the grid with the source pixel at each place or, when "sub" is above 1, with the average of sub by sub of them. */
function sampleBlock({ data, w, h, x0, y0, nodata }: Block, at: Locate, out: Float32Array[], width: number, rowStart: number, rows: number, sub: number, straight: boolean): void {
  const each = sub * sub;
  // Finding a place takes longer than reading it, so each row's places are found once for all bands.
  const places = new Int32Array(width * each);
  const nudge = sub > 1 ? 0 : 1e-6;
  // Where the rows run the same way, every one of them has its columns in the same places.
  const columns = straight ? new Int32Array(width * sub) : null;
  if (columns) for (let col = 0, k = 0; col < width; col++) for (let p = 0; p < sub; p++, k++) columns[k] = Math.floor(at(col + (p + 0.5) / sub, rowStart)[0] + nudge) - x0;
  for (let row = rowStart; row < rowStart + rows; row++) {
    if (columns) {
      for (let q = 0; q < sub; q++) {
        const j = Math.floor(at(0, row + (q + 0.5) / sub)[1] + nudge) - y0;
        const start = j < 0 || j >= h ? -1 : j * w;
        for (let col = 0, c = 0; col < width; col++) {
          for (let p = 0, k = col * each + q * sub; p < sub; p++, k++, c++) places[k] = start < 0 || columns[c] < 0 || columns[c] >= w ? -1 : start + columns[c];
        }
      }
    } else for (let col = 0, k = 0; col < width; col++) {
      for (let q = 0; q < sub; q++) {
        for (let p = 0; p < sub; p++, k++) {
          const [u, v] = at(col + (p + 0.5) / sub, row + (q + 0.5) / sub);
          const i = Math.floor(u + nudge) - x0;
          const j = Math.floor(v + nudge) - y0;
          places[k] = i < 0 || j < 0 || i >= w || j >= h ? -1 : j * w + i;
        }
      }
    }
    for (let b = 0; b < data.length; b++) {
      const src = data[b];
      const dst = out[b];
      for (let col = 0, k = 0, o = row * width; col < width; col++, o++) {
        let sum = 0;
        let n = 0;
        for (const end = k + each; k < end; k++) {
          if (places[k] < 0) continue;
          const x = src[places[k]];
          if (x !== x || x === nodata) continue;
          sum += x;
          n++;
        }
        if (n > 0) dst[o] = sum / n;
      }
    }
  }
}

/** Fills rows of the grid by blending the four nearest source pixels. */
function blendBlock({ w, h, x0, y0, nodata }: Block, src: ArrayLike<number>, at: Locate, dst: Float32Array, width: number, rowStart: number, rows: number, straight: boolean): void {
  const get = (i: number, j: number): number => {
    if (i < 0 || j < 0 || i >= w || j >= h) return NaN;
    const v = src[j * w + i];
    return nodata !== null && v === nodata ? NaN : v;
  };
  const none = nodata ?? NaN;
  // Where the rows run the same way, every one of them has its columns in the same places.
  const columns = straight ? Float64Array.from({ length: width }, (_, col) => at(col + 0.5, rowStart)[0]) : null;
  for (let row = rowStart; row < rowStart + rows; row++) {
    const level = columns ? at(0, row + 0.5)[1] : 0;
    const above = Math.floor(level - 0.5 - y0);
    const lower = level - 0.5 - y0 - above;
    for (let col = 0; col < width; col++) {
      if (columns && above >= 0 && above + 1 < h) {
        // Nearly every pixel has four neighbours with a value, and then this is all there is to it.
        const x = columns[col] - 0.5 - x0;
        const i = Math.floor(x);
        if (i >= 0 && i + 1 < w) {
          const o = above * w + i;
          const p = src[o];
          const q = src[o + 1];
          const r = src[o + w];
          const z = src[o + w + 1];
          if (p !== none && q !== none && r !== none && z !== none) {
            const right = x - i;
            const value = (p * (1 - right) + q * right) * (1 - lower) + (r * (1 - right) + z * right) * lower;
            if (value === value) {
              dst[row * width + col] = value;
              continue;
            }
          }
        }
      }
      const [u, v] = columns ? [columns[col], level] : at(col + 0.5, row + 0.5);
      const fu = u - 0.5 - x0;
      const fv = v - 0.5 - y0;
      const i = Math.floor(fu);
      const j = Math.floor(fv);
      const s = fu - i;
      const t = fv - j;
      let sum = 0;
      let weight = 0;
      for (const [di, dj, k] of [[0, 0, (1 - s) * (1 - t)], [1, 0, s * (1 - t)], [0, 1, (1 - s) * t], [1, 1, s * t]] as const) {
        const x = get(i + di, j + dj);
        if (x === x && k > 0) {
          sum += x * k;
          weight += k;
        }
      }
      const centre = get(Math.floor(u) - x0, Math.floor(v) - y0);
      if (weight > 0 && centre === centre) dst[row * width + col] = sum / weight;
    }
  }
}
