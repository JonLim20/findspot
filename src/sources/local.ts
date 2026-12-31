import type { BlockCache } from '../core/blocks';
import { gridForArea, pixelSizeM } from '../core/geo';
import { openRaster, rasterBox, rasterExtent, rasterPixelSize, readOntoGrid, type OpenRaster } from '../core/raster';
import { BAND_NAMES } from '../core/measures';
import { terrain } from '../core/terrain';
import type { Band, BandKey, Grid, LngLatBox, Scene } from '../core/types';
import { guessBands, type BandGuess, type BandLayout } from './bandNames';
import { mostPixels } from './detail';

export interface LocalImage {
  name: string;
  file: Blob;
  raster: OpenRaster;
  guess: BandGuess;
  box: LngLatBox;
  credit: string;
  /** Which satellite took it, when that is known for certain. */
  sensorName?: string;
}

export async function openLocal(file: Blob, name: string, credit = ''): Promise<LocalImage> {
  const raster = await openRaster(file);
  const guess = guessBands(name, raster);
  if (raster.about) guess.notes = [raster.about, ...guess.notes];
  return { name, file, raster, guess, box: rasterBox(raster), credit };
}

export interface ReadOptions {
  /** A grid to read onto, instead of one made for the area. */
  onto?: Grid;
  /** Only one slice of a larger image is wanted. It may be empty, and nothing is worked out from it yet. */
  slice?: boolean;
  /** Keeps what was unpacked for one slice at hand for the next. */
  cache?: BlockCache;
  signal?: AbortSignal;
}

/** Reads a file, or the part of it inside an area. A target grid makes a second date line up with the first. */
export async function loadLocal(img: LocalImage, layout: BandLayout, area: LngLatBox | null, options: ReadOptions & { onProgress?: (share: number) => void } = {}): Promise<Scene> {
  const { raster: r, guess } = img;
  const size = rasterPixelSize(r);
  const extent = rasterExtent(r);
  const count = Math.min(r.hasAlpha ? r.bandCount - 1 : r.bandCount, 16);
  const grid =
    options.onto ??
    gridForArea(
      area ?? img.box,
      { proj: r.proj, epsg: r.epsg, geoKeys: r.geoKeys, resX: size.x, resY: size.y, originX: extent.left, originY: extent.top },
      mostPixels(count),
      extent,
    );
  const samples = Array.from({ length: count }, (_, i) => i);
  const wanted = r.hasAlpha ? [...samples, r.bandCount - 1] : samples;
  const data = await readOntoGrid(r, wanted, grid, { signal: options.signal, onProgress: options.onProgress, cache: options.cache });
  const alpha = r.hasAlpha ? data.pop()! : null;
  const n = grid.width * grid.height;
  // Many products write zero in every band outside the picture without saying so in the file.
  const zeroIsEmpty = r.nodata === null && !r.float && layout.kind === 'optical';
  for (let i = 0; i < n; i++) {
    const empty = (alpha !== null && !(alpha[i] > 0)) || (zeroIsEmpty && data.every((d) => d[i] === 0));
    if (empty) for (const d of data) d[i] = NaN;
  }
  if (guess.scale !== 1 && layout.kind === 'optical') for (const d of data) for (let i = 0; i < n; i++) d[i] *= guess.scale;

  const bands: Band[] = data.map((d, i) => {
    const key: BandKey = layout.bands[i] ?? `band${i + 1}`;
    return { key, label: capital(layout.names?.[i] ?? BAND_NAMES[key] ?? `band ${i + 1}`), data: d };
  });
  const metres = pixelSizeM({ ...grid, resX: size.x, resY: size.y });
  if (layout.kind === 'elevation' && !options.slice) addTerrain(bands, grid);
  const units = layout.kind === 'elevation' ? 'metres' : layout.kind === 'radar' ? 'decibels' : guess.units;
  const notes = [...guess.notes];
  if (r.bandCount > 16) notes.push('Only the first 16 bands are used.');
  return {
    id: `file:${img.name}`,
    title: img.name,
    date: guess.date,
    sensorId: `file-${layout.id}`,
    sensorName: img.sensorName ?? (['unknown', 'named', 'findspot'].includes(layout.id) ? 'Your image' : layout.label),
    kind: layout.kind,
    units,
    grid,
    bands,
    cloud: null,
    nativeRes: Math.min(metres.x, metres.y),
    credit: img.credit,
    sources: [img.name],
    notes,
  };
}

export function addTerrain(bands: Band[], grid: Grid): void {
  const h = bands.find((b) => b.key === 'height');
  if (!h) return;
  const m = pixelSizeM(grid);
  const radius = Math.max(3, Math.round(Math.min(40, 300 / m.x)));
  const t = terrain(h.data, grid.width, grid.height, m.x, m.y, radius);
  const made: Band[] = [{ key: 'slope', label: 'Steepness', data: t.slope }, { key: 'relief', label: 'Local relief', data: t.relief }, { key: 'shade', label: 'Shaded relief', data: t.shade }];
  // A file that Findspot saved brings some of these along.
  bands.push(...made.filter((x) => !bands.some((b) => b.key === x.key)));
}

export function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
