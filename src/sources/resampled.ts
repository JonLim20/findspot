import { linesFor, mapPixel, ownGrid, reachOf, resampleRows, type NewRows, type OldRows, type ResampleId } from '../core/resample';
import { MOST_ACROSS } from '../core/geo';
import { PlainError } from '../core/raster';
import type { Band, Grid, Scene } from '../core/types';
import { MAX_PIXELS } from './detail';
import { addTerrain } from './local';

/** The most pixels a resampled image may have. Even a small computer can hold four times what it opens an image with. */
export const MOST_PIXELS = Math.max(5e6, MAX_PIXELS);

export const fits = (g: Grid): boolean => g.width * g.height <= MOST_PIXELS && Math.max(g.width, g.height) <= MOST_ACROSS;

/** Fewer pixels than this to a side show nothing any more. */
const FEWEST = 4;
/** What speaks against a grid, or null when nothing does. */
export const wrongSize = (g: Grid): 'many' | 'few' | null => (!fits(g) ? 'many' : Math.min(g.width, g.height) < FEWEST ? 'few' : null);

/** Values read at once. An image can be far larger than what fits in memory. */
const AT_ONCE = 24_000_000;

export interface ResampleJob {
  old: OldRows;
  from: Grid;
  to: Grid;
  method: ResampleId;
  rows: [number, number];
  decibels: boolean;
}

export type RunResample = (job: ResampleJob, give: Transferable[], onProgress: (p: number) => void) => Promise<NewRows>;

/** Reads an image onto the pixels of a grid, which can be a slice of a larger one. */
export type ReadPart = (onto: Grid, slice?: boolean) => Promise<Scene>;

/** Steepness, relief and shade follow from the heights, so they are worked out afresh for the new pixels. */
const DERIVED = ['slope', 'relief', 'shade'];
const measured = (scene: Scene): Band[] => (scene.kind === 'elevation' ? scene.bands.filter((b) => !DERIVED.includes(b.key)) : scene.bands);

const rowsOf = (g: Grid, a: number, b: number): Grid => ({ ...g, top: g.top - a * g.resY, height: b - a });

/**
 * Puts an image on another grid. The old pixels are either a scene already open, or are read slice by slice from
 * where the image came from, so that a large one can be made from its own pixels and not from a coarse copy.
 */
export async function resampleScene(old: Scene | { grid: Grid; bands: number; read: ReadPart }, to: Grid, method: ResampleId, options: { run: RunResample; signal?: AbortSignal; onProgress?: (p: number) => void }): Promise<Scene> {
  const from = old.grid;
  const { down } = linesFor(method, from, to);
  const count = 'read' in old ? old.bands : 0;
  let facts: Scene | null = null;
  let bands: Band[] = [];
  let cloud: Uint8Array | null = null;
  let looks: Uint8Array | null = null;
  for (let a = 0, b = to.height; a < to.height; a = b, b = to.height) {
    let [first, last] = reachOf(down, a, b);
    while (b - a > 1 && (last - first) * from.width * count > AT_ONCE) {
      b = a + Math.ceil((b - a) / 2);
      [first, last] = reachOf(down, a, b);
    }
    options.signal?.throwIfAborted();
    let part: Scene;
    let top = 0;
    if ('read' in old) {
      // Radar is calmed with its neighbours as it is read, which needs one more row on each side.
      top = Math.max(0, first - 1);
      part = await old.read(rowsOf(from, top, Math.min(from.height, last + 1)), true);
    } else part = old;
    const own = measured(part);
    if (!facts) {
      facts = part;
      const size = to.width * to.height;
      bands = own.map((x) => ({ ...x, data: new Float32Array(size) }));
      cloud = part.cloud && new Uint8Array(size);
      looks = part.mosaic ? new Uint8Array(size) : null;
    }
    const rows: OldRows = { bands: own.map((x) => x.data), cloud: part.cloud, looks: part.mosaic?.looks ?? null, width: from.width, top };
    const give = 'read' in old ? [...rows.bands, ...(rows.cloud ? [rows.cloud] : [])].map((x) => x.buffer as ArrayBuffer) : [];
    const share = (b - a) / to.height;
    const done = a / to.height;
    const made = await options.run({ old: rows, from, to, method, rows: [a, b], decibels: part.units === 'decibels' }, give, (p) => options.onProgress?.(done + p * share));
    made.bands.forEach((x, i) => bands[i].data.set(x, a * to.width));
    if (made.cloud) cloud?.set(made.cloud, a * to.width);
    if (made.looks) looks?.set(made.looks, a * to.width);
    options.onProgress?.(done + share);
  }
  if ('read' in old && !bands[0].data.some((v) => v === v)) throw new PlainError('This picture turned out to be empty over your area. Try another one.');
  const scene = facts!;
  if (scene.kind === 'elevation') addTerrain(bands, to);
  // The vision models remember by its id what they have seen.
  return { ...scene, id: `${scene.id} ${method} ${to.resX}`, grid: to, bands, more: undefined, cloud, ...(scene.mosaic ? { mosaic: { ...scene.mosaic, looks: looks! } } : {}), resampled: { method, from } };
}

/**
 * The pixels to work from. An image that was opened with larger pixels than it has is read again from its own ones.
 * An archive keeps smaller copies of its images, which are used where the whole would take too long to download.
 */
export function sourceGrid(opened: Scene, to: Grid, archive: boolean): Grid {
  const { grid } = opened;
  if (!grid.step || grid.step === 1 || opened.mosaic) return grid;
  let step = 1;
  if (archive) while (size(ownGrid(grid, step)) > MOST_PIXELS && to.resX / ownGrid(grid, step * 2).resX >= 2) step *= 2;
  const own = ownGrid(grid, step);
  return own.resX < grid.resX * 0.999 ? own : grid;
}

const size = (g: Grid): number => g.width * g.height;

/** Reads a second image so that its pixels match those of the first, by the same steps if the first was resampled. "plain" is how it looked before that, where it was read whole. */
export async function readToMatch(main: Scene, opened: Scene, read: ReadPart, options: { run: RunResample; signal?: AbortSignal; onProgress?: (p: number) => void }): Promise<{ scene: Scene; plain: Scene | null }> {
  if (!main.resampled) {
    const scene = await read(main.grid);
    return { scene, plain: scene };
  }
  const { method, from } = main.resampled;
  if (from !== opened.grid) return { scene: await resampleScene({ grid: from, bands: opened.bands.length, read }, main.grid, method, options), plain: null };
  const plain = await read(opened.grid);
  return { scene: await resampleScene(plain, main.grid, method, options), plain };
}

/** A small piece of an image, before and after resampling. */
export interface Sample {
  before: Scene;
  after: Scene;
}

/**
 * Resamples only a small square around a place, for a preview. It gives the same values as the whole would.
 * "across" is how many metres wide the square is at least.
 */
export async function sampleAround(old: Scene | { grid: Grid; read: ReadPart }, whole: Grid, method: ResampleId, middle: { x: number; y: number }, across: number): Promise<Sample> {
  const square = squareIn(whole, middle, across);
  const from = old.grid;
  const { across: columns, down } = linesFor(method, from, square);
  // Two more pixels all round, so that the picture of the old ones fills the square as well.
  const span = ([a, b]: [number, number], most: number): [number, number] => [Math.max(0, a - 2), Math.min(most, b + 2)];
  const [c0, c1] = span(reachOf(columns, 0, square.width), from.width);
  const [r0, r1] = span(reachOf(down, 0, square.height), from.height);
  const piece: Grid = { ...from, left: from.left + c0 * from.resX, top: from.top - r0 * from.resY, width: c1 - c0, height: r1 - r0 };
  const before = 'read' in old ? await old.read(piece, true) : cutOut(old, piece, c0, r0);
  // So little work is done sooner here than it is sent elsewhere.
  const after = await resampleScene(before, square, method, { run: async (j) => resampleRows(j.old, j.from, j.to, j.method, j.rows, { decibels: j.decibels }) });
  return { before, after };
}

/** Whole pixels of a grid that make up a square around a place, moved inside the grid if need be. */
function squareIn(g: Grid, middle: { x: number; y: number }, across: number): Grid {
  const { x: sizeX, y: sizeY } = mapPixel(g);
  const place = (at: number, count: number, most: number): number => Math.max(0, Math.min(most - count, Math.round(at - count / 2)));
  const width = Math.min(g.width, Math.ceil(across / sizeX));
  const height = Math.min(g.height, Math.ceil(across / sizeY));
  const col = place((middle.x - g.left) / g.resX, width, g.width);
  const row = place((g.top - middle.y) / g.resY, height, g.height);
  return { ...g, left: g.left + col * g.resX, top: g.top - row * g.resY, width, height };
}

function cutOut(scene: Scene, piece: Grid, col: number, row: number): Scene {
  const from = scene.grid.width;
  const cut = <T extends Float32Array | Uint8Array>(a: T): T => {
    const out = a.slice(0, piece.width * piece.height) as T;
    for (let y = 0; y < piece.height; y++) out.set(a.subarray((row + y) * from + col, (row + y) * from + col + piece.width), y * piece.width);
    return out;
  };
  return { ...scene, grid: piece, more: undefined, bands: scene.bands.map((b) => ({ ...b, data: cut(b.data) })), cloud: scene.cloud && cut(scene.cloud), ...(scene.mosaic ? { mosaic: { ...scene.mosaic, looks: cut(scene.mosaic.looks) } } : {}) };
}
