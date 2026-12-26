import { coarsen, pixelSizeM } from '../core/geo';
import { NO_PRINT, printFiles, printMegabytes, printStep, PRINT_NUMBERS, readPrintIndex, SQUARE_MB, zoneName, zonesOf, type PrintFile, type PrintIndex, type Prints } from '../core/prints';
import { openRaster, PlainError, readOntoGrid } from '../core/raster';
import type { Grid } from '../core/types';
import { inTurn, MAX_PIXELS } from './detail';

/**
 * AlphaEarth Foundations, one GeoTIFF for every 82 by 82 km and year, read a few squares at a time from the copy on
 * Source Cooperative, with no key. Lists of our own in public/fingerprints say which file covers what, so that nobody
 * has to download the 5 MB index of the archive.
 */
const FILES = 'https://s3.us-west-2.amazonaws.com/us-west-2.opendata.source.coop/tge-labs/aef/v1/annual/';

/** The words are the ones that its licence, CC BY 4.0, asks for. */
export const PRINTS_CREDIT = {
  name: 'AlphaEarth Foundations',
  url: 'https://source.coop/tge-labs/aef',
  text: 'The AlphaEarth Foundations Satellite Embedding dataset is produced by Google and Google DeepMind',
};

export const PRINT_YEARS = [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025] as const;

/** Every pixel with a fingerprint takes 64 bytes, and twice that while they are handed to a worker. */
const MOST_PRINTS = MAX_PIXELS / 4;

const lists = new Map<number, Promise<PrintIndex | null>>();

/** The list of a zone, or null where the archive has nothing, which is out at sea. */
function listOf(epsg: number): Promise<PrintIndex | null> {
  const known = lists.get(epsg);
  if (known) return known;
  const asked = (async () => {
    const r = await fetch(new URL(`fingerprints/${zoneName(epsg)}.txt`, document.baseURI));
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`The list of ${zoneName(epsg)} gave ${r.status}`);
    return readPrintIndex(await r.text());
  })();
  lists.set(epsg, asked);
  // What was learnt from a failed answer is not worth keeping.
  asked.catch(() => lists.delete(epsg));
  return asked;
}

export interface PrintPlan {
  grid: Grid;
  year: number;
  files: PrintFile[];
  by: number;
  /** Metres between two fingerprints on this image. */
  metres: number;
  megabytes: number;
}

/** What has to be read for an image, before any of it is. No files means that there are no fingerprints of the place. */
export async function planPrints(grid: Grid, year: number): Promise<PrintPlan> {
  const files = (
    await Promise.all(
      zonesOf(grid).map(async (epsg) => {
        const list = await listOf(epsg);
        return list ? printFiles(grid, epsg, list, year) : [];
      }),
    )
  ).flat();
  const by = printStep(grid, files, MOST_PRINTS);
  const { x, y } = pixelSizeM(grid);
  const metres = Math.sqrt(x * y) * by;
  return { grid, year, files, by, metres, megabytes: printMegabytes(files, metres) };
}

/** Numbers read at the same time. Each is a band of its own in the files. */
const TOGETHER = 6;

/** Blocks of 64 KB that these can need at once, with room for squares that are larger than most. */
const blocksFor = (squares: number): number => Math.ceil(((TOGETHER * squares * SQUARE_MB * 1e6) / PRINT_NUMBERS / 65_536) * 2);

/** Reads the fingerprints under an image. */
export async function readPrints({ grid, files, by, metres }: PrintPlan, signal: AbortSignal, onProgress: (p: number) => void): Promise<Prints> {
  const coarse = coarsen(grid, by);
  // When one part cannot be had, the others need not go on.
  const own = new AbortController();
  const stop = (): void => own.abort();
  signal.addEventListener('abort', stop);
  try {
    const open = await Promise.all(files.map((f) => again(() => openRaster(FILES + f.path, own.signal, blocksFor(printMegabytes([f], metres) / SQUARE_MB)), own.signal)));
    const numbers: Int8Array[] = [];
    let done = 0;
    await inTurn(TOGETHER, Array.from({ length: PRINT_NUMBERS }, (_, i) => i), async (n) => {
      const out = new Int8Array(coarse.width * coarse.height).fill(NO_PRINT);
      for (const file of open) {
        const [read] = await again(() => readOntoGrid(file, [n], coarse, { signal: own.signal }), own.signal);
        // Files of neighbouring zones overlap, and either will do.
        for (let i = 0; i < out.length; i++) if (out[i] === NO_PRINT && read[i] === read[i] && read[i] !== NO_PRINT) out[i] = Math.round(read[i]);
        onProgress(++done / (PRINT_NUMBERS * open.length));
      }
      numbers[n] = out;
    });
    return { by, width: coarse.width, numbers };
  } catch (e) {
    signal.throwIfAborted();
    throw new PlainError('The archive of satellite fingerprints did not answer. Check your internet connection and try again, or run it without fingerprints.', { cause: e });
  } finally {
    signal.removeEventListener('abort', stop);
    stop();
  }
}

/** With hundreds of small downloads one of them can fail by chance, so each gets two more tries. */
async function again<T>(work: () => Promise<T>, signal: AbortSignal): Promise<T> {
  for (const wait of [1000, 4000]) {
    try {
      return await work();
    } catch (e) {
      signal.throwIfAborted();
      console.warn(e);
      await new Promise((go) => setTimeout(go, wait));
      signal.throwIfAborted();
    }
  }
  return work();
}
