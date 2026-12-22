import { boxAround, boxCentre, boxSizeKm, converter } from './geo';
import type { Grid, LngLat, LngLatBox } from './types';

/** Points, lines and areas from the user's own files, in longitude and latitude. */

export type Shape = GeoJSON.Point | GeoJSON.MultiPoint | GeoJSON.LineString | GeoJSON.MultiLineString | GeoJSON.Polygon | GeoJSON.MultiPolygon;

export interface VectorFeature {
  /** What the file calls it. Empty when it has no name. */
  name: string;
  properties: Record<string, unknown>;
  shape: Shape;
}

/** One layer of a file. Most formats hold one, a GeoPackage or a zip can hold many. */
export interface VectorLayer {
  name: string;
  /** Such as KML or Shapefile. */
  format: string;
  features: VectorFeature[];
  box: LngLatBox;
  /** What the user should know about how it was read. */
  notes: string[];
}

/** Rings of one area, the outer one first and then its holes. */
export type Rings = LngLat[][];

const NAME_COLUMNS = ['name', 'title', 'label', 'site_name', 'sitename', 'site', 'nom', 'nombre', 'nama', 'site_id', 'siteid', 'code', 'id'];

/** The column that holds the names. All features of a layer take theirs from the same one. */
export function nameColumn(rows: Record<string, unknown>[]): string | null {
  const columns = new Map<string, string>();
  for (const r of rows.slice(0, 200)) for (const [k, v] of Object.entries(r)) if (v !== null && v !== undefined && v !== '' && typeof v !== 'object') columns.set(k.toLowerCase(), k);
  for (const c of NAME_COLUMNS) if (columns.has(c)) return columns.get(c)!;
  return [...columns].find(([k]) => k.includes('name'))?.[1] ?? null;
}

/**
 * Puts the points, the lines and the areas of a geometry each into one shape, leaves out heights, and drops places that
 * are not on Earth. A KML placemark often holds an area together with the point where its name stands.
 */
export function shapesOf(geometry: GeoJSON.Geometry | null | undefined, place: (x: number, y: number) => LngLat): { shapes: Shape[]; lost: number } {
  const points: LngLat[] = [];
  const lines: LngLat[][] = [];
  const areas: Rings[] = [];
  let lost = 0;
  const at = (p: GeoJSON.Position): LngLat | null => {
    const [lng, lat] = p?.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? place(p[0], p[1]) : [NaN, NaN];
    return Math.abs(lng) <= 180.0001 && Math.abs(lat) <= 90.0001 ? [lng, lat] : null;
  };
  const path = (list: GeoJSON.Position[], fewest: number): LngLat[] | null => {
    const out = list.map(at).filter((p) => p !== null);
    if (out.length >= fewest) return out;
    lost++;
    return null;
  };
  const walk = (g: GeoJSON.Geometry | null | undefined): void => {
    switch (g?.type) {
      case 'Point':
      case 'MultiPoint':
        for (const c of g.type === 'Point' ? [g.coordinates] : g.coordinates) {
          const p = at(c);
          if (p) points.push(p);
          else lost++;
        }
        break;
      case 'LineString':
      case 'MultiLineString':
        for (const c of g.type === 'LineString' ? [g.coordinates] : g.coordinates) {
          const l = path(c, 2);
          if (l) lines.push(l);
        }
        break;
      case 'Polygon':
      case 'MultiPolygon':
        for (const c of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
          const outer = c.length ? path(c[0], 3) : null;
          if (outer) areas.push([outer, ...c.slice(1).flatMap((r) => (r.length > 2 ? [r.map(at).filter((p) => p !== null)] : []))].map(close));
        }
        break;
      case 'GeometryCollection':
        g.geometries.forEach(walk);
    }
  };
  walk(geometry);
  const shapes: Shape[] = [];
  if (areas.length) shapes.push(areas.length === 1 ? { type: 'Polygon', coordinates: areas[0] } : { type: 'MultiPolygon', coordinates: areas });
  if (lines.length) shapes.push(lines.length === 1 ? { type: 'LineString', coordinates: lines[0] } : { type: 'MultiLineString', coordinates: lines });
  if (points.length) shapes.push(points.length === 1 ? { type: 'Point', coordinates: points[0] } : { type: 'MultiPoint', coordinates: points });
  return { shapes, lost };
}

const same = (a: GeoJSON.Position, b: GeoJSON.Position): boolean => a[0] === b[0] && a[1] === b[1];
const close = (ring: LngLat[]): LngLat[] => (same(ring[0], ring.at(-1)!) ? ring : [...ring, ring[0]]);

function eachPoint(shape: Shape, visit: (p: GeoJSON.Position) => void): void {
  const walk = (c: unknown): void => {
    if (typeof (c as number[])[0] === 'number') visit(c as GeoJSON.Position);
    else for (const x of c as unknown[]) walk(x);
  };
  walk(shape.coordinates);
}

export function boxOf(shapes: Shape[]): LngLatBox {
  const b: LngLatBox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of shapes) {
    eachPoint(s, ([x, y]) => {
      if (x < b[0]) b[0] = x;
      if (y < b[1]) b[1] = y;
      if (x > b[2]) b[2] = x;
      if (y > b[3]) b[3] = y;
    });
  }
  return b;
}

/** The areas of a shape. A line that ends where it began counts as one, because many people draw a boundary that way. */
export function areasOf(shape: Shape): Rings[] {
  if (shape.type === 'Polygon') return [shape.coordinates as Rings];
  if (shape.type === 'MultiPolygon') return shape.coordinates as Rings[];
  const lines = shape.type === 'LineString' ? [shape.coordinates] : shape.type === 'MultiLineString' ? shape.coordinates : [];
  return lines.filter((l) => l.length > 3 && same(l[0], l.at(-1)!)).map((l) => [l as LngLat[]]);
}

/** Smallest side of a study area, in km. Less than this shows nothing of what lies around a site. */
const LEAST_KM = 1;

/** The part of the world to read for a study area: all of it with a little room around, and never too little to look at. */
export function roomAround(b: LngLatBox): LngLatBox {
  const [dx, dy] = [(b[2] - b[0]) * 0.05, (b[3] - b[1]) * 0.05];
  const wide: LngLatBox = [Math.max(-180, b[0] - dx), Math.max(-90, b[1] - dy), Math.min(180, b[2] + dx), Math.min(90, b[3] + dy)];
  const size = boxSizeKm(wide);
  const least = boxAround(boxCentre(b), LEAST_KM);
  return [size.width < LEAST_KM ? least[0] : wide[0], size.height < LEAST_KM ? least[1] : wide[1], size.width < LEAST_KM ? least[2] : wide[2], size.height < LEAST_KM ? least[3] : wide[3]];
}

/** Visits every run of pixels, from one column up to another, whose middles lie inside an area. Holes are left out. */
export function eachRun(grid: Grid, rings: Rings, visit: (row: number, from: number, to: number) => void): void {
  const { width, height } = grid;
  const { fromLngLat } = converter(grid.proj);
  const edges = rings.map((r) =>
    r.map(([lng, lat]): [number, number] => {
      const [x, y] = fromLngLat(lng, lat);
      return [(x - grid.left) / grid.resX, (grid.top - y) / grid.resY];
    }),
  );
  // Where the edges cross the middle line of each row of pixels, two by two, lies the inside.
  const crossings = new Map<number, number[]>();
  for (const ring of edges) {
    for (let i = 1; i < ring.length; i++) {
      const [a, b] = ring[i - 1][1] < ring[i][1] ? [ring[i - 1], ring[i]] : [ring[i], ring[i - 1]];
      const last = Math.min(height, Math.ceil(b[1] - 0.5));
      for (let row = Math.max(0, Math.ceil(a[1] - 0.5)); row < last; row++) {
        const x = a[0] + ((row + 0.5 - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
        const list = crossings.get(row);
        if (list) list.push(x);
        else crossings.set(row, [x]);
      }
    }
  }
  for (const [row, list] of crossings) {
    list.sort((a, b) => a - b);
    for (let k = 0; k + 1 < list.length; k += 2) {
      const from = Math.max(0, Math.ceil(list[k] - 0.5));
      const to = Math.min(width, Math.ceil(list[k + 1] - 0.5));
      if (to > from) visit(row, from, to);
    }
  }
}

/** Marks with 1 every pixel whose middle lies outside all the areas. Holes in an area are outside too. */
export function outsideMask(grid: Grid, areas: Rings[]): { outside: Uint8Array; inside: number } {
  const { width, height } = grid;
  const outside = new Uint8Array(width * height).fill(1);
  let inside = 0;
  for (const rings of areas) {
    eachRun(grid, rings, (row, from, to) => {
      for (let i = row * width + from; i < row * width + to; i++) {
        inside += outside[i];
        outside[i] = 0;
      }
    });
  }
  return { outside, inside };
}

const KINDS = [
  { is: /Polygon/, one: 'area', many: 'areas' },
  { is: /Line/, one: 'line', many: 'lines' },
  { is: /Point/, one: 'point', many: 'points' },
];

/** Such as “12 points, 3 areas”. */
export function sayContents(features: VectorFeature[]): string {
  return KINDS.flatMap(({ is, one, many }) => {
    const n = features.filter((f) => is.test(f.shape.type)).length;
    return n ? [`${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`] : [];
  }).join(', ');
}
