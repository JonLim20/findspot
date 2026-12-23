import { PMTiles } from 'pmtiles';
import { averaged, closer, extraFor, heightsFrom, layTile, TILE, tilesOf, windowAt, zoomFor, type Heights } from '../core/hillshade';
import { PlainError } from '../core/raster';
import type { Grid } from '../core/types';

/**
 * Mapterhorn: open heights for the whole world, joined from the Copernicus DEM (30 m) and, where a country publishes
 * them, laser scans and surveys of up to half a metre. The files are read a few tiles at a time from the copy that
 * Source Cooperative keeps on the Registry of Open Data on AWS, with no key.
 */
const FILES = 'https://s3.us-west-2.amazonaws.com/us-west-2.opendata.source.coop/mapterhorn/mapterhorn/';
export const HEIGHTS_CREDIT = { name: 'Mapterhorn', url: 'https://mapterhorn.com/attribution' };

/** The finest zoom that covers the whole world. Beyond it, only some countries have files, one for each square of zoom 6. */
const EVERYWHERE = 12;
const FINEST = 17;
const SQUARES = 6;

const files = new Map<string, PMTiles>();
/** Files that turned out not to exist, which means that nothing finer is known there. */
const missing = new Set<string>();

const fileFor = (z: number, x: number, y: number): string => (z <= EVERYWHERE ? 'planet' : `${SQUARES}-${x >> (z - SQUARES)}-${y >> (z - SQUARES)}`);

/** One tile of heights, or null where the archive has none. */
async function readTile(z: number, x: number, y: number, signal: AbortSignal): Promise<Float32Array | null> {
  const name = fileFor(z, x, y);
  if (missing.has(name)) return null;
  const file = files.get(name) ?? new PMTiles(`${FILES}${name}.pmtiles`);
  files.set(name, file);
  try {
    const tile = await file.getZxy(z, x, y, signal);
    return tile ? heightsFrom(await pixelsOf(new Blob([tile.data]))) : null;
  } catch (e) {
    signal.throwIfAborted();
    // What was learnt from a failed answer is not worth keeping.
    files.delete(name);
    if (name !== 'planet' && /\b40[34]\b/.test(String(e))) {
      missing.add(name);
      return null;
    }
    throw e;
  }
}

/** The bytes of a picture exactly as stored. Some browsers change what a page reads back from a canvas, to protect privacy, and in heights the smallest change is a cliff. */
async function pixelsOf(picture: Blob): Promise<Uint8Array | Uint8ClampedArray> {
  const image = await createImageBitmap(picture, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const { width, height } = image;
  if (width !== TILE || height !== TILE) throw new Error(`A tile of ${width} by ${height} pixels`);
  try {
    if (typeof VideoFrame !== 'undefined') {
      const frame = new VideoFrame(image, { timestamp: 0 });
      try {
        const order = frame.format;
        if (order && /^(RGB|BGR)[AX]$/.test(order)) {
          const bytes = new Uint8Array(width * height * 4);
          await frame.copyTo(bytes, { layout: [{ offset: 0, stride: width * 4 }] });
          if (order.startsWith('B')) for (let i = 0; i < bytes.length; i += 4) [bytes[i], bytes[i + 2]] = [bytes[i + 2], bytes[i]];
          return bytes;
        }
      } finally {
        frame.close();
      }
    }
    const c = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
    c.drawImage(image, 0, 0);
    return c.getImageData(0, 0, width, height).data;
  } finally {
    image.close();
  }
}

/** Tiles asked for at the same time. */
const TOGETHER = 6;

/**
 * How good the heights are: from the surveys of a country, or from satellites because nothing finer is published there.
 * Under large pixels finer heights would be of no use, so nobody asks whether there are any.
 */
export type Detail = 'national' | 'satellite' | 'enough';

/** Reads the heights under an image, about as far apart as its pixels, or as close together as anyone has published them. They are "stepped" when the archive's rounding is still in them. */
export async function readHeights(grid: Grid, signal: AbortSignal, onProgress: (p: number) => void): Promise<{ heights: Heights; detail: Detail; stepped: boolean }> {
  try {
    const wanted = zoomFor(grid, FINEST);
    const most = wanted + extraFor(windowAt(grid, wanted), FINEST);
    for (let z = most; ; z--) {
      const by = Math.max(0, z - wanted);
      const w = closer(windowAt(grid, z - by), by);
      const tiles = tilesOf(w);
      const found = new Map<string, Float32Array>();
      let done = 0;
      await inTurn(tiles, async ({ x, y }) => {
        const tile = await readTile(z, x, y, signal);
        if (tile) found.set(`${x} ${y}`, tile);
        onProgress(++done / tiles.length);
      });
      // A few gaps are filled from further out. Where most of it is a gap, the finer heights belong to a neighbour.
      if (z > EVERYWHERE && found.size < tiles.length / 2) continue;
      const out: Heights = { ...w, data: new Float32Array(w.width * w.height) };
      await inTurn(tiles, async ({ x, y }) => {
        const tile = found.get(`${x} ${y}`);
        if (tile) return layTile(out, tile, x, y);
        for (let up = 1; up <= z; up++) {
          const above = await readTile(z - up, x >> up, y >> up, signal);
          if (above) return layTile(out, above, x, y, up);
        }
      });
      return { heights: averaged(out, by), stepped: by === 0, detail: z > EVERYWHERE ? 'national' : most > EVERYWHERE ? 'satellite' : 'enough' };
    }
  } catch (e) {
    signal.throwIfAborted();
    throw new PlainError('The archive of heights did not answer. Check your internet connection and try again.', { cause: e });
  }
}

async function inTurn<T>(list: T[], work: (x: T) => Promise<void>): Promise<void> {
  const queue = [...list];
  await Promise.all(
    Array.from({ length: TOGETHER }, async () => {
      for (let x = queue.shift(); x; x = queue.shift()) await work(x);
    }),
  );
}
