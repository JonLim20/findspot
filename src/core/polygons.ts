import { strToU8, zipSync } from 'fflate';
import { converter, pixelSizeM } from './geo';
import { marksKml } from './samples';
import { outlines, type Point } from './shapes';
import { writeShapefile, type Column } from './shapefile';
import { patchesOf } from './threshold';
import type { Grid, LngLat } from './types';

/** Patches of ground as polygons with a row of numbers each, for programs such as QGIS and ArcGIS. */

/** A range of values, as its polygons are to be labelled. */
export interface RangeName {
  /** Its number in the label raster, from 1. */
  value: number;
  name: string;
  color: string;
  from: number;
  to: number;
}

export interface Polygon {
  id: number;
  range: RangeName;
  pixels: number;
  areaM2: number;
  /** Length of all its edges, those of its holes too. */
  edgeM: number;
  mean: number;
  /** True when it touches the edge of the image, so that its true size may be larger. */
  cut: boolean;
  /** The outside first, then any holes. Outsides run anticlockwise, holes clockwise, and every ring ends where it began. */
  rings: LngLat[][];
}

/** Polygons that follow the edges of the pixels. The largest of the lowest range comes first. */
export function polygonsOf({ labels, values, grid, ranges }: { labels: Uint8Array; values: Float32Array; grid: Grid; ranges: RangeName[] }, onProgress?: (p: number) => void): Polygon[] {
  const { width, height } = grid;
  const { ids, count, pixels, range } = patchesOf(labels, width);
  onProgress?.(0.2);
  const sums = new Float64Array(count + 1);
  const cut = new Uint8Array(count + 1);
  for (let i = 0; i < ids.length; i++) {
    const p = ids[i];
    if (!p) continue;
    sums[p] += values[i];
    const x = i % width;
    if (x === 0 || x === width - 1 || i < width || i >= width * (height - 1)) cut[p] = 1;
  }
  const rings = outlines(ids, width, () => true);
  onProgress?.(0.6);
  const px = pixelSizeM(grid);
  const { toLngLat } = converter(grid.proj);
  // Seven decimals are about a centimetre.
  const place = ([x, y]: Point): LngLat => toLngLat(grid.left + x * grid.resX, grid.top - y * grid.resY).map((v) => Number(v.toFixed(7))) as LngLat;
  const names = new Map(ranges.map((r) => [r.value, r]));
  const order = Array.from({ length: count }, (_, i) => i + 1).sort((a, b) => range[a] - range[b] || pixels[b] - pixels[a]);
  return order.map((p, i): Polygon => ({
    id: i + 1,
    range: names.get(range[p])!,
    pixels: pixels[p],
    areaM2: pixels[p] * px.x * px.y,
    edgeM: rings.get(p)!.reduce((sum, r) => sum + r.reduce((n, [x, y], k) => n + Math.abs(x - r.at(k - 1)![0]) * px.x + Math.abs(y - r.at(k - 1)![1]) * px.y, 0), 0),
    mean: sums[p] / pixels[p],
    cut: cut[p] === 1,
    // They come the other way round, with the outside clockwise as seen on the map.
    rings: rings.get(p)!.map((r) => [...r, r[0]].reverse().map(place)),
  }));
}

const digits = (v: number, n: number): number => Number(v.toFixed(n));
/** Enough digits for a value, whatever its size. */
const plain = (v: number): number => Number(v.toPrecision(6));

/** The columns of the table, in the words that a file of any kind can hold. A shapefile allows ten letters. */
const COLUMNS: { name: string; short: string; of: (p: Polygon) => string | number; digits?: number }[] = [
  { name: 'id', short: 'ID', of: (p) => p.id, digits: 0 },
  { name: 'range', short: 'RANGE_NO', of: (p) => p.range.value, digits: 0 },
  { name: 'name', short: 'NAME', of: (p) => p.range.name },
  { name: 'from_value', short: 'FROM_VAL', of: (p) => plain(p.range.from), digits: 6 },
  { name: 'to_value', short: 'TO_VAL', of: (p) => plain(p.range.to), digits: 6 },
  { name: 'mean_value', short: 'MEAN_VAL', of: (p) => plain(p.mean), digits: 6 },
  { name: 'area_m2', short: 'AREA_M2', of: (p) => digits(p.areaM2, 1), digits: 1 },
  { name: 'area_ha', short: 'AREA_HA', of: (p) => digits(p.areaM2 / 1e4, 4), digits: 4 },
  { name: 'perimeter_m', short: 'PERIM_M', of: (p) => digits(p.edgeM, 1), digits: 1 },
  { name: 'pixels', short: 'PIXELS', of: (p) => p.pixels, digits: 0 },
  { name: 'at_image_edge', short: 'AT_EDGE', of: (p) => (p.cut ? 'yes' : 'no') },
];

export const rowOf = (p: Polygon): Record<string, string | number> => Object.fromEntries(COLUMNS.map((c) => [c.name, c.of(p)]));

export type PolygonFormat = 'geojson' | 'kml' | 'shapefile';

/** The bytes of a file with all the polygons and their table. "stem" names the files inside a zip. */
export function writePolygons(list: Polygon[], as: PolygonFormat, stem: string, title: string): Uint8Array<ArrayBuffer> {
  if (as === 'geojson') {
    // One line for each polygon, without a single text for the whole collection, which can grow past what the browser allows.
    const lines = list.map((p) => strToU8(`${p.id > 1 ? ',\n' : ''}${JSON.stringify({ type: 'Feature', properties: rowOf(p), geometry: { type: 'Polygon', coordinates: p.rings } })}`));
    return joined([strToU8('{"type":"FeatureCollection","features":[\n'), ...lines, strToU8('\n]}\n')]);
  }
  if (as === 'kml') return strToU8(marksKml(list.map((p) => ({ name: `${p.range.name}, ${p.id}`, group: p.range.name, color: p.range.color, properties: rowOf(p), shape: { type: 'Polygon', coordinates: p.rings } })), title)) as Uint8Array<ArrayBuffer>;
  const columns: Column[] = COLUMNS.map((c) => ({ name: c.short, digits: c.digits, values: list.map(c.of) }));
  const files = writeShapefile(list.map((p) => p.rings), columns);
  return zipSync(Object.fromEntries(Object.entries(files).map(([end, bytes]) => [`${stem}.${end}`, bytes]))) as Uint8Array<ArrayBuffer>;
}

function joined(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
