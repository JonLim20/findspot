import { coarsen, converter, pixelSizeM, utmEpsg } from './geo';
import type { Grid } from './types';

/**
 * Satellite fingerprints: the AlphaEarth Foundations embeddings of Brown and others (2025). A model of Google DeepMind
 * read a whole year of optical, radar and other satellite measurements at every 10 m of land and summed them up in 64
 * numbers, which together point in one direction. Ground that behaves alike through the year points the same way.
 */
export const PRINT_NUMBERS = 64;
/** Metres between two fingerprints. */
export const PRINT_SIZE = 10;
/** What the files hold where there is no fingerprint. */
export const NO_PRINT = -128;

/** The numbers come as whole ones from -127 to 127. This brings back what the model gave, from -1 to 1. */
export const PRINT_VALUES = Float32Array.from({ length: 256 }, (_, i) => {
  const v = i - 128;
  return v === NO_PRINT ? NaN : Math.sign(v) * (v / 127.5) ** 2;
});

export interface Prints {
  /** How many pixels of the image share one fingerprint, along each side. */
  by: number;
  width: number;
  /** One array for each of the 64 numbers, as stored. */
  numbers: Int8Array[];
}

/** The fingerprint of a pixel of the image, by its row and column. */
export const printAt = ({ by, width }: Prints, col: number, row: number): number => Math.floor(row / by) * width + Math.floor(col / by);

/** 1 where a pixel of the image has a fingerprint. */
export function printMask(p: Prints, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height);
  const [first] = p.numbers;
  for (let row = 0, i = 0; row < height; row++) for (let col = 0; col < width; col++, i++) out[i] = first[printAt(p, col, row)] === NO_PRINT ? 0 : 1;
  return out;
}

/** The 64 numbers of the pixels "from" to "to", counted along the rows of an image this wide, each as a band of its own. */
export function printBands(p: Prints, width: number, from: number, to: number): Float32Array[] {
  const places = new Int32Array(to - from);
  for (let i = from; i < to; i++) places[i - from] = printAt(p, i % width, Math.floor(i / width));
  return p.numbers.map((stored) => {
    const out = new Float32Array(places.length);
    for (let i = 0; i < out.length; i++) out[i] = PRINT_VALUES[stored[places[i]] + 128];
    return out;
  });
}

// ---------- Where the files lie ----------

/** Side of a file in pixels. Four of them make a cell, which has one name for each year. */
const FILE = 8192;
const FILE_M = FILE * PRINT_SIZE;
const CELL_M = FILE_M * 2;
/** Files are cut into squares of this many pixels, which are fetched whole. */
const SQUARE = 1024;
/** Megabytes of one such square with all of its 64 numbers. In 24 files around the world, half of them were below it, and the largest took 41. */
export const SQUARE_MB = 32;

export interface PrintIndex {
  years: number[];
  /** By column and row: for each year, which of the four files there are, and their name. */
  cells: Map<string, (string | null)[]>;
}

/** Reads one of the lists in public/fingerprints, whose README describes them. */
export function readPrintIndex(text: string): PrintIndex {
  const [first, ...rows] = text.trim().split('\n');
  return {
    years: first.split(' ').map(Number),
    cells: new Map(rows.map((row) => row.split(' ')).map(([at, ...names]) => [at, names.map((n) => (n === '-' ? null : n))])),
  };
}

type Bounds = [left: number, bottom: number, right: number, top: number];

/** The box around a grid in a zone of UTM, from places all along its edges, because straight lines bend from one map system to another. */
function boundsIn(grid: Grid, epsg: number): Bounds {
  const from = converter(grid.proj);
  const to = converter(`+proj=utm +zone=${epsg % 100}${epsg > 32700 ? ' +south' : ''} +datum=WGS84 +units=m +no_defs`);
  const out: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of edges(grid)) {
    const [e, n] = to.fromLngLat(...from.toLngLat(x, y));
    out[0] = Math.min(out[0], e);
    out[1] = Math.min(out[1], n);
    out[2] = Math.max(out[2], e);
    out[3] = Math.max(out[3], n);
  }
  return out;
}

function edges(g: Grid): [number, number][] {
  const out: [number, number][] = [];
  const [w, h] = [g.width * g.resX, g.height * g.resY];
  for (let i = 0; i <= 8; i++) for (const s of [0, 1]) out.push([g.left + (w * i) / 8, g.top - h * s], [g.left + w * s, g.top - (h * i) / 8]);
  return out;
}

/** The zones of UTM that a grid touches, as numbers of EPSG. The one with its middle comes first. */
export function zonesOf(grid: Grid): number[] {
  const { toLngLat } = converter(grid.proj);
  const middle = utmEpsg(toLngLat(grid.left + (grid.width * grid.resX) / 2, grid.top - (grid.height * grid.resY) / 2));
  return [...new Set([middle, ...edges(grid).map(([x, y]) => utmEpsg(toLngLat(x, y)))])];
}

/** How the archive writes a zone, such as 31N. */
export const zoneName = (epsg: number): string => `${epsg % 100}${epsg > 32700 ? 'S' : 'N'}`;

export interface PrintFile {
  /** Within the archive. */
  path: string;
  /** The part of it that the image touches, in metres from its lower left corner. */
  part: Bounds;
}

/** The files of one year with a part of the image in them. */
export function printFiles(grid: Grid, epsg: number, index: PrintIndex, year: number): PrintFile[] {
  const at = index.years.indexOf(year);
  const zone = zoneName(epsg);
  const [left, bottom, right, top] = boundsIn(grid, epsg);
  const [x0, y0] = [8480, zone.endsWith('S') ? 5760 : 0];
  const out: PrintFile[] = [];
  for (let up = Math.floor((bottom - y0) / FILE_M); y0 + up * FILE_M < top; up++) {
    for (let along = Math.floor((left - x0) / FILE_M); x0 + along * FILE_M < right; along++) {
      const [w, s] = [x0 + along * FILE_M, y0 + up * FILE_M];
      const [east, north] = [along & 1, up & 1];
      const name = index.cells.get(`${(w - x0 - east * FILE_M) / CELL_M},${(s - y0 - north * FILE_M) / CELL_M}`)?.[at];
      if (!name || !(parseInt(name[0], 16) & (1 << (north * 2 + east)))) continue;
      const corner = (n: number): string => String(n * FILE).padStart(10, '0');
      out.push({ path: `${year}/${zone}/x${name.slice(1)}-${corner(north)}-${corner(east)}.tiff`, part: [Math.max(0, left - w), Math.max(0, bottom - s), Math.min(FILE_M, right - w), Math.min(FILE_M, top - s)] });
    }
  }
  return out;
}

/** The levels of detail in a file, by how many of its finest pixels lie along a side of one of theirs. Coarser ones are too small to matter. */
const LEVELS = [1, 2, 4, 8, 16];

/** About how much has to be downloaded for fingerprints this many metres apart. */
export function printMegabytes(files: PrintFile[], metres: number): number {
  const level = LEVELS.findLast((l) => l <= (metres / PRINT_SIZE) * 1.05) ?? 1;
  const side = SQUARE * PRINT_SIZE * level;
  // Reading takes in two pixels more on every side.
  const more = 2 * PRINT_SIZE * level;
  const squares = ([left, bottom, right, top]: Bounds): number => {
    const along = (a: number, b: number): number => Math.floor(Math.min(FILE_M - 1, b + more) / side) - Math.floor(Math.max(0, a - more) / side) + 1;
    return along(left, right) * along(bottom, top);
  };
  return files.reduce((sum, f) => sum + squares(f.part), 0) * SQUARE_MB;
}

/** More than this takes some minutes on an ordinary connection. */
export const MOST_PRINT_MB = 500;

/**
 * How many pixels of the image share a fingerprint. Small pixels share one because nothing finer exists, and those of
 * a large area because the computer could not hold more, or the download would take too long.
 */
export function printStep(grid: Grid, files: PrintFile[], most: number): number {
  const { x, y } = pixelSizeM(grid);
  const metres = Math.sqrt(x * y);
  let by = Math.max(1, Math.round(PRINT_SIZE / metres));
  const heavy = (): boolean => {
    const g = coarsen(grid, by);
    return g.width * g.height > most || (printMegabytes(files, metres * by) > MOST_PRINT_MB && by < 256);
  };
  while (heavy()) by++;
  return by;
}

/** The year that lies closest to an image, among those with fingerprints. */
export function nearestYear(date: string | null, years: readonly number[]): number {
  const wanted = date ? Number(date.slice(0, 4)) : Infinity;
  return Math.min(years.at(-1)!, Math.max(years[0], wanted));
}
