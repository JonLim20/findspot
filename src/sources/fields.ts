import { PMTiles } from 'pmtiles';
import { FIELD_ZOOM, fieldWindow, tilesIn, type FieldTile } from '../core/fields';
import { PlainError } from '../core/raster';
import type { LngLat, LngLatBox } from '../core/types';
import type { VectorFeature } from '../core/vectors';
import { runJob } from '../worker/client';
import { inTurn } from './detail';

/**
 * Global field boundaries of Fields of The World, second edition: one archive of map tiles for each year, read a few
 * tiles at a time from the copy that Source Cooperative keeps on the Registry of Open Data on AWS, with no key.
 */
const FILES = 'https://s3.us-west-2.amazonaws.com/us-west-2.opendata.source.coop/ftw/global-data-2e/vector/';

export const FIELD_YEARS = [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025] as const;

export const FIELDS_CREDIT = {
  name: 'Fields of The World',
  url: 'https://source.coop/ftw/global-data-2e',
  text: 'Fields of The World and Taylor Geospatial, Global Data, 2nd edition. Traced from modified Copernicus Sentinel data',
};
export const citeFields = (year: number, day = new Date()): string => `${FIELDS_CREDIT.text} ${year}. CC BY 4.0. Accessed ${day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`;

/** Tiles asked for at the same time. */
const TOGETHER = 6;

const archives = new Map<number, PMTiles>();

export interface FieldsRead {
  features: VectorFeature[];
  /** The part of a large image that was read, or null for all of it. */
  part: LngLatBox | null;
}

/** Reads the fields of one year under an image. Of a very large image it is the part around a place. */
export async function readFields(box: LngLatBox, year: number, around: LngLat | null, signal: AbortSignal, onProgress: (p: number) => void): Promise<FieldsRead> {
  const window = fieldWindow(box, around);
  const list = tilesIn(window);
  const tiles: FieldTile[] = [];
  try {
    const archive = archives.get(year) ?? new PMTiles(`${FILES}${year}/fields-${year}.pmtiles`);
    archives.set(year, archive);
    let done = 0;
    await inTurn(TOGETHER, list, async ({ x, y }) => {
      const tile = await archive.getZxy(FIELD_ZOOM, x, y, signal);
      if (tile) tiles.push({ x, y, data: new Uint8Array(tile.data) });
      onProgress((++done / list.length) * 0.6);
    });
  } catch (e) {
    signal.throwIfAborted();
    // What was learnt from a failed answer is not worth keeping.
    archives.delete(year);
    throw new PlainError('The archive of field boundaries did not answer. Check your internet connection and try again.', { cause: e });
  }
  const features = tiles.length ? await runJob('fields', { tiles, box: window.part ?? box }, (p) => onProgress(0.6 + p * 0.4), signal, tiles.map((t) => t.data.buffer as ArrayBuffer)) : [];
  return { features, part: window.part };
}
