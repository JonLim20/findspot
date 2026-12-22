import { fromEpsg, fromWkt, LNGLAT, type Projection } from '../core/projection';
import { PlainError } from '../core/raster';
import { openDatabase } from './sqlite';

/** A layer as it stands in the file, before its places are turned into longitude and latitude. */
export interface RawLayer {
  name: string;
  rows: { geometry: GeoJSON.Geometry | null; properties: Record<string, unknown> }[];
  projection: Projection;
  notes: string[];
}

const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;

/** Reads every layer of points, lines and areas in a GeoPackage, up to a number of layers. */
export async function readGeoPackage(bytes: Uint8Array, most: number): Promise<{ layers: RawLayer[]; more: number }> {
  // These two bytes say that a program keeps its latest changes in a second file. Without that file the database only opens once they say otherwise.
  const open = bytes[18] === 2 || bytes[19] === 2;
  const own = open ? bytes.slice() : bytes;
  if (open) own[18] = own[19] = 1;
  const db = await openDatabase(own).catch((e) => {
    throw new PlainError('The part of Findspot that reads GeoPackage files could not be loaded. Check that you are online, and try again.', { cause: e });
  });
  try {
    const rows = (sql: string): Record<string, unknown>[] => {
      const q = db.prepare(sql);
      const out: Record<string, unknown>[] = [];
      while (q.step()) out.push(q.getAsObject());
      q.free();
      return out;
    };
    const known = new Set(rows("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')").map((r) => String(r.name).toLowerCase()));
    if (!known.has('gpkg_geometry_columns')) throw new PlainError('This file holds no points, lines or areas. It may be a GeoPackage of images, or another kind of database.');
    const tables = rows('SELECT g.table_name AS t, g.column_name AS c, g.srs_id AS srs, s.organization AS org, s.organization_coordsys_id AS code, s.definition AS wkt FROM gpkg_geometry_columns g LEFT JOIN gpkg_spatial_ref_sys s ON s.srs_id = g.srs_id').filter((r) => known.has(String(r.t).toLowerCase()));
    const layers: RawLayer[] = [];
    for (const { t, c, org, code, wkt } of tables.slice(0, most)) {
      const epsg = String(org).toUpperCase() === 'EPSG' ? Number(code) : 0;
      const projection = epsg === 4326 ? LNGLAT : /\[/.test(String(wkt)) ? fromWkt(String(wkt)) : epsg ? await fromEpsg(epsg) : LNGLAT;
      let curved = 0;
      const found = rows(`SELECT * FROM ${quote(String(t))}`).map((row) => {
        const { [String(c)]: blob, ...properties } = row;
        let geometry: GeoJSON.Geometry | null = null;
        try {
          if (blob instanceof Uint8Array) geometry = readBlob(blob);
        } catch {
          curved++;
        }
        return { geometry, properties };
      });
      const notes = open ? ['Another program still has this file open, so its last changes may be missing here. Close it there and drop the file again.'] : [];
      if (curved) notes.push(`${curved} ${curved === 1 ? 'feature is' : 'features are'} drawn in a way that Findspot cannot read, such as true curves, and left out.`);
      layers.push({ name: String(t), rows: found, projection, notes });
    }
    return { layers, more: Math.max(0, tables.length - most) };
  } finally {
    db.close();
  }
}

/** The geometry column of a GeoPackage: a short header, and then the shape as well-known binary. */
export function readBlob(b: Uint8Array): GeoJSON.Geometry | null {
  if (b[0] !== 0x47 || b[1] !== 0x50) throw new Error('not a GeoPackage geometry');
  const flags = b[3];
  if (flags & 0x10) return null;
  const box = [0, 32, 48, 48, 64][(flags >> 1) & 7];
  return readWkb(new DataView(b.buffer, b.byteOffset + 8 + box, b.byteLength - 8 - box));
}

const KINDS = ['Point', 'LineString', 'Polygon', 'MultiPoint', 'MultiLineString', 'MultiPolygon', 'GeometryCollection'] as const;

function readWkb(v: DataView): GeoJSON.Geometry {
  let o = 0;
  const geometry = (): GeoJSON.Geometry => {
    const little = v.getUint8(o) === 1;
    const code = v.getUint32(o + 1, little);
    o += 5;
    // Heights and measures are told either by thousands or by the highest bits.
    const size = 2 + ([1, 2].includes(Math.floor((code & 0xffff) / 1000)) ? 1 : 0) + (Math.floor((code & 0xffff) / 1000) === 3 ? 2 : 0) + (code & 0x80000000 ? 1 : 0) + (code & 0x40000000 ? 1 : 0);
    if (code & 0x20000000) o += 4;
    const type = KINDS[((code & 0xffff) % 1000) - 1];
    const count = (): number => {
      o += 4;
      return v.getUint32(o - 4, little);
    };
    const point = (): GeoJSON.Position => {
      const p = [v.getFloat64(o, little), v.getFloat64(o + 8, little)];
      o += size * 8;
      return p;
    };
    const list = <T>(one: () => T): T[] => Array.from({ length: count() }, one);
    const line = (): GeoJSON.Position[] => list(point);
    const parts = <T extends GeoJSON.Geometry>(): T[] => list(geometry) as T[];
    switch (type) {
      case 'Point':
        return { type, coordinates: point() };
      case 'LineString':
        return { type, coordinates: line() };
      case 'Polygon':
        return { type, coordinates: list(line) };
      case 'MultiPoint':
        return { type, coordinates: parts<GeoJSON.Point>().map((g) => g.coordinates) };
      case 'MultiLineString':
        return { type, coordinates: parts<GeoJSON.LineString>().map((g) => g.coordinates) };
      case 'MultiPolygon':
        return { type, coordinates: parts<GeoJSON.Polygon>().map((g) => g.coordinates) };
      case 'GeometryCollection':
        return { type, geometries: parts() };
      default:
        throw new Error(`shape ${code}`);
    }
  };
  return geometry();
}
