import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import polygonClipping, { type MultiPolygon } from 'polygon-clipping';
import { boxCentre } from './geo';
import type { LngLat, LngLatBox } from './types';
import { boxOf, type VectorFeature } from './vectors';

/**
 * Field boundaries that a model traced from satellite images, out of the tiles of a web map. A field that lies across
 * tiles comes in pieces, one from each, and here they are put together again.
 */

/** Further out the archive leaves fields away, so only this zoom has them all. */
export const FIELD_ZOOM = 13;
/** Steps along the side of a tile, in which its corners are written. */
const STEPS = 4096;
const TILES = 2 ** FIELD_ZOOM;
const AROUND_EARTH_M = 40_075_016.7;
/**
 * The edges follow pixels of 2.5 m, in stairs. Leaving out corners that move an edge by less than this takes the stairs
 * away and saves two thirds of the corners. The images they were traced from have pixels of 10 m.
 */
const STRAIGHTEN_M = 2;

export interface FieldTile {
  x: number;
  y: number;
  data: Uint8Array;
}

/** The part of the world to read, in tiles. */
export interface FieldWindow {
  from: { x: number; y: number };
  across: number;
  down: number;
  /** Null when it covers the whole image, and otherwise what it covers. */
  part: LngLatBox | null;
}

const tileX = (lng: number): number => ((lng + 180) / 360) * TILES;
const tileY = (lat: number): number => ((1 - Math.asinh(Math.tan((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180)) / Math.PI) / 2) * TILES;
const lngLat = (x: number, y: number): LngLat => [(x / TILES) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / TILES))) * 180) / Math.PI];

/** Tiles along each side at most. Eight are about 27 km in the south of Europe, and hold up to 170,000 fields where fields are small. */
export const MOST_ACROSS = 8;

/** Which tiles to read for an image. Of a large one it is the part around a place. */
export function fieldWindow(box: LngLatBox, around: LngLat | null): FieldWindow {
  const [x0, x1, y0, y1] = [tileX(box[0]), tileX(box[2]), tileY(box[3]), tileY(box[1])];
  const at = around ?? boxCentre(box);
  const side = (from: number, to: number, middle: number): [number, number] => {
    const [first, last] = [Math.floor(from), Math.floor(to)];
    if (last - first < MOST_ACROSS) return [first, last - first + 1];
    return [Math.max(first, Math.min(last - MOST_ACROSS + 1, Math.round(middle - MOST_ACROSS / 2))), MOST_ACROSS];
  };
  const [x, across] = side(x0, x1, tileX(at[0]));
  const [y, down] = side(y0, y1, tileY(at[1]));
  const whole = x <= x0 && y <= y0 && x + across >= x1 && y + down >= y1;
  const [west, north] = lngLat(Math.max(x, x0), Math.max(y, y0));
  const [east, south] = lngLat(Math.min(x + across, x1), Math.min(y + down, y1));
  return { from: { x, y }, across, down, part: whole ? null : [west, south, east, north] };
}

export const tilesIn = ({ from, across, down }: FieldWindow): { x: number; y: number }[] => Array.from({ length: across * down }, (_, i) => ({ x: from.x + (i % across), y: from.y + Math.floor(i / across) }));


/** The names of the two columns, as the user reads them. */
export const SIZE = 'Size in hectares';
export const CERTAINTY = 'Certainty, 0 to 100';

interface Pieces {
  hectares: number;
  certainty: number;
  pieces: MultiPolygon[];
}

/** Reads the fields out of tiles, joins their pieces, and keeps those that touch the part of the world that is asked for. */
export function fieldsFrom(tiles: FieldTile[], box: LngLatBox, onProgress?: (p: number) => void): VectorFeature[] {
  const found = new Map<string, Pieces>();
  tiles.forEach(({ x, y, data }, n) => {
    const layer = new VectorTile(new PbfReader(data)).layers.fields;
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const f = layer.feature(i);
      if (f.type !== 3) continue;
      const by = STEPS / layer.extent;
      const id = String(f.properties.id);
      const field = found.get(id) ?? { hectares: Number(f.properties['metrics:area']) / 10_000, certainty: Number(f.properties.score), pieces: [] };
      found.set(id, field);
      field.pieces.push(polygons(f.loadGeometry().map((r) => r.map((p): [number, number] => [x * STEPS + p.x * by, y * STEPS + p.y * by]))));
    }
    onProgress?.((n + 1) / tiles.length / 2);
  });
  const out: VectorFeature[] = [];
  let done = 0;
  for (const { hectares, certainty, pieces } of found.values()) {
    if (++done % 2000 === 0) onProgress?.(0.5 + done / found.size / 2);
    const areas = joined(pieces).flatMap((rings) => {
      const [outer, ...holes] = rings.map(straightened);
      return outer ? [[outer, ...holes.filter((h) => h !== null)].map((r) => r.map(([x, y]) => rounded(lngLat(x / STEPS, y / STEPS))))] : [];
    });
    if (!areas.length) continue;
    const shape: VectorFeature['shape'] = areas.length === 1 ? { type: 'Polygon', coordinates: areas[0] } : { type: 'MultiPolygon', coordinates: areas };
    const [west, south, east, north] = boxOf([shape]);
    if (west > box[2] || east < box[0] || south > box[3] || north < box[1]) continue;
    out.push({ name: `Field of ${sayHectares(hectares)} ha`, properties: { [SIZE]: Number(sayHectares(hectares)), [CERTAINTY]: Math.round(certainty) }, shape });
  }
  return out;
}

const sayHectares = (ha: number): string => (ha < 10 ? ha.toFixed(1) : ha.toFixed(0)).replace(/^0\.0$/, '0.1');
const rounded = ([lng, lat]: LngLat): LngLat => [Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6];

type Ring = [number, number][];

/** Which way round a ring runs, and twice its size. */
const turn = (r: Ring): number => r.reduce((sum, [x, y], i) => (i ? sum + (r[i - 1][0] - r[0][0]) * (y - r[0][1]) - (x - r[0][0]) * (r[i - 1][1] - r[0][1]) : 0), 0);

/** Outer rings, each with its holes. In a tile, a hole follows its outer ring and runs the other way round. */
function polygons(rings: Ring[]): MultiPolygon {
  const out: MultiPolygon = [];
  let way = 0;
  for (const r of rings) {
    const t = turn(r);
    if (!t) continue;
    way ||= Math.sign(t);
    if (Math.sign(t) === way) out.push([r]);
    else out.at(-1)!.push(r);
  }
  return out;
}

/** Tiles overlap a little, so the pieces of a field do too. */
function joined(pieces: MultiPolygon[]): MultiPolygon {
  const [first, ...rest] = pieces;
  const other = rest.filter((p) => JSON.stringify(p) !== JSON.stringify(first));
  if (!other.length) return first;
  try {
    return polygonClipping.union(first, ...other);
  } catch {
    // Very rarely the edges run into each other so closely that they cannot be sorted out. The pieces cover the same ground.
    return pieces.flat();
  }
}

/** Drops corners that hardly matter (Douglas and Peucker), and rings that have no size after that. */
function straightened(ring: Ring): Ring | null {
  if (ring.length < 4) return null;
  const metres = (AROUND_EARTH_M / TILES / STEPS) * Math.cos((lngLat(ring[0][0] / STEPS, ring[0][1] / STEPS)[1] * Math.PI) / 180);
  const near = (STRAIGHTEN_M / metres) ** 2;
  // A ring has no ends, so it is held at its first corner and at the one furthest from there.
  let far = 0;
  let most = 0;
  ring.forEach(([x, y], i) => {
    const d = (x - ring[0][0]) ** 2 + (y - ring[0][1]) ** 2;
    if (d > most) [far, most] = [i, d];
  });
  if (!far) return null;
  const keep = new Uint8Array(ring.length);
  keep[0] = keep[far] = keep[ring.length - 1] = 1;
  const todo = [[0, far], [far, ring.length - 1]];
  for (let part = todo.pop(); part; part = todo.pop()) {
    const [a, b] = part;
    const [ax, ay] = ring[a];
    const [dx, dy] = [ring[b][0] - ax, ring[b][1] - ay];
    const long = dx * dx + dy * dy;
    let worst = near;
    let at = 0;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = [ring[i][0] - ax, ring[i][1] - ay];
      const t = long ? Math.max(0, Math.min(1, (px * dx + py * dy) / long)) : 0;
      const d = (px - t * dx) ** 2 + (py - t * dy) ** 2;
      if (d > worst) [worst, at] = [d, i];
    }
    if (at) {
      keep[at] = 1;
      todo.push([a, at], [at, b]);
    }
  }
  const out = ring.filter((_, i) => keep[i]);
  return out.length > 3 && turn(out) ? out : null;
}
