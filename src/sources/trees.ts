import { PlainError, openRaster, readOntoGrid } from '../core/raster';
import { canopyFiles, canopyGrid, type Canopy } from '../core/trees';
import type { Grid } from '../core/types';
import { inTurn } from './detail';

/**
 * Canopy Height Maps, version 2, by Meta and the World Resources Institute: one GeoTIFF for each square of a web map
 * at zoom 10, read a few blocks at a time from the copy that Source Cooperative keeps on the Registry of Open Data on
 * AWS, with no key. The bucket of Meta itself does not let web pages read from it.
 */
const FILES = 'https://s3.us-west-2.amazonaws.com/us-west-2.opendata.source.coop/tge-labs/meta-chm-v2/chm/';

/** The makers ask to be cited like this, with the day on which the data was read. */
export const TREES_CREDIT = {
  name: 'Meta and WRI',
  url: 'https://registry.opendata.aws/dataforgood-fb-forestsv2/',
  text: 'Meta and World Resources Institute (WRI) - 2026. Version 2 High Resolution Canopy Height Maps (CHMv2). Source imagery for CHM © 2016 Vantor',
};
export const citeTrees = (day = new Date()): string => `${TREES_CREDIT.text}. Accessed ${day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`;

/** Files read at the same time. */
const TOGETHER = 4;

/** Reads the heights of the trees on an image. */
export async function readCanopy(image: Grid, signal: AbortSignal, onProgress: (p: number) => void): Promise<Canopy> {
  const grid = canopyGrid(image);
  const tall = new Float32Array(grid.width * grid.height).fill(NaN);
  const files = canopyFiles(grid);
  try {
    const shares = files.map(() => 0);
    const say = (i: number, share: number): void => {
      shares[i] = share;
      onProgress(shares.reduce((a, b) => a + b, 0) / files.length);
    };
    await inTurn(TOGETHER, files.map((name, i) => ({ name, i })), async ({ name, i }) => {
      const url = `${FILES}${name}.tif`;
      // There is no file for squares of open sea, and that is worth telling from an archive that does not answer.
      const there = await fetch(url, { headers: { range: 'bytes=0-15' }, signal });
      if (there.ok) {
        const file = await openRaster(url, signal);
        // The files call 0 "no data", but it is also what open ground has, and an average without the gaps would make every tree taller.
        const [read] = await readOntoGrid({ ...file, nodata: null }, [0], grid, { signal, onProgress: (p) => say(i, p) });
        for (let k = 0; k < tall.length; k++) if (read[k] === read[k]) tall[k] = read[k];
      } else if (there.status !== 404) throw new Error(`${name} gave ${there.status}`);
      say(i, 1);
    });
    return { grid, tall };
  } catch (e) {
    signal.throwIfAborted();
    throw new PlainError('The archive of tree heights did not answer. Check your internet connection and try again.', { cause: e });
  }
}
