import { gpx, kml } from '@tmcw/togeojson';
import { unzipSync } from 'fflate';
import { parseDbf, parseShp } from 'shpjs';
import { fromEpsg, fromWkt, LNGLAT } from '../core/projection';
import { PlainError } from '../core/raster';
import { boxOf, nameColumn, shapesOf, type VectorLayer } from '../core/vectors';
import { readGeoPackage, type RawLayer } from './geopackage';

/** Reads points, lines and areas from the kinds of file that Google Earth, GPS devices, QGIS and ArcGIS write. */

/** For the browser's window to choose files. */
export const VECTOR_FILES = '.kml,.kmz,.geojson,.json,.gpx,.gpkg,.zip,.shp,.dbf,.prj,.cpg';
export const SAY_FORMATS = 'KML, KMZ, GeoJSON, GPX, GeoPackage or shapefile';

/** Layers taken from one drop. More would fill the list and the memory. */
const MOST_LAYERS = 20;
/** Beyond this a browser tab may run out of memory. */
const MOST_BYTES = 400e6;

interface Item {
  name: string;
  bytes: Uint8Array;
}
export interface Read {
  layers: VectorLayer[];
  /** Why the others could not be read, in plain words. */
  failed: string[];
}

const ending = (name: string): string => name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
const bare = (name: string): string => name.split(/[/\\]/).pop()!.replace(/\.[a-z0-9]+$/i, '');

/** The files that together make a shapefile. Only the first is indispensable. */
const PARTS = ['shp', 'dbf', 'prj', 'cpg'];
/** Files that come along with others and hold nothing to show. */
const ALONG = /\.(shx|sbn|sbx|qix|qpj|qmd|qml|sld|lyr|lyrx|fbn|fbx|ain|aih|atx|ixs|mxs|xml|txt|md|pdf|gpkg-wal|gpkg-shm|png|jpe?g|gif|ds_store)$/i;

export async function readVectorFiles(files: { name: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> }[]): Promise<Read> {
  if (files.reduce((n, f) => n + f.size, 0) > MOST_BYTES) throw new PlainError('These files are too large for a browser. In QGIS, save only the part you need as a new file and open that.');
  const items = await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
  return readItems(items, 0);
}

async function readItems(items: Item[], depth: number): Promise<Read> {
  const out: Read = { layers: [], failed: [] };
  const attempt = async (name: string, read: () => Promise<Read | RawLayer[]>, format = ''): Promise<void> => {
    try {
      const got = await read();
      if (!Array.isArray(got)) {
        out.layers.push(...got.layers);
        out.failed.push(...got.failed);
        return;
      }
      const layers = got.map((l) => finish(l, format)).filter((l) => l !== null);
      if (!layers.length) throw new PlainError(`There are no points, lines or areas in “${name}”.`);
      out.layers.push(...layers);
    } catch (e) {
      // With something else behind it, the reason is not in the file.
      if (e instanceof PlainError && e.cause !== undefined) throw e;
      if (!(e instanceof PlainError)) console.warn(name, e);
      out.failed.push(e instanceof PlainError ? e.message : `“${name}” could not be read. It may be damaged or incomplete.`);
    }
  };

  const sets = new Map<string, Record<string, Item>>();
  const others: Item[] = [];
  for (const item of items) {
    const kind = ending(item.name);
    if (PARTS.includes(kind)) {
      const key = item.name.toLowerCase().slice(0, -4);
      sets.set(key, { ...sets.get(key), [kind]: item });
    } else others.push(item);
  }
  for (const set of sets.values()) {
    const name = Object.values(set)[0].name;
    await attempt(name, async () => [readShapefile(set)], 'Shapefile');
  }
  const single = items.length === 1;
  for (const item of others) {
    const kind = kindOf(item);
    if (kind === null && !single && ALONG.test(item.name)) continue;
    const { name, bytes } = item;
    await attempt(
      name,
      async () => {
        switch (kind) {
          case 'zip':
            return readZip(item, depth);
          case 'gpkg': {
            const { layers, more } = await readGeoPackage(bytes, MOST_LAYERS);
            if (more) layers.at(-1)!.notes.push(`This file has ${more} more ${more === 1 ? 'layer' : 'layers'}. Findspot reads the first ${MOST_LAYERS}.`);
            return layers;
          }
          case 'kml':
            return [readKml(name, decode(bytes))];
          case 'gpx':
            return [{ name: bare(name), rows: rowsOf(gpx(parseXml(decode(bytes)))), projection: LNGLAT, notes: [] }];
          case 'json':
            return [await readGeoJson(name, decode(bytes))];
          default:
            throw new PlainError(`Findspot cannot read “${name}”. It reads images as GeoTIFF, and points, lines and areas as ${SAY_FORMATS}. QGIS can turn most other files into one of these.`);
        }
      },
      kind ? { zip: '', gpkg: 'GeoPackage', kml: 'KML', gpx: 'GPX', json: 'GeoJSON' }[kind] : '',
    );
  }
  if (out.layers.length > MOST_LAYERS) out.failed.push(`Only the first ${MOST_LAYERS} of the ${out.layers.splice(MOST_LAYERS).length + MOST_LAYERS} layers were added.`);
  return out;
}

/** Goes by what is in a file, because names and types are often wrong or missing. */
function kindOf({ bytes }: Item): 'zip' | 'gpkg' | 'kml' | 'gpx' | 'json' | null {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3) return 'zip';
  const start = decode(bytes.subarray(0, 4096)).trimStart();
  if (start.startsWith('SQLite format 3')) return 'gpkg';
  if (/^[{[]/.test(start)) return 'json';
  if (!start.startsWith('<')) return null;
  return /<(\w+:)?gpx[\s>]/i.test(start) ? 'gpx' : /<(\w+:)?(kml|Document|Folder|Placemark)[\s>]/.test(start) ? 'kml' : null;
}

/** Text in the encoding that it names itself, or else UTF-8. */
function decode(bytes: Uint8Array): string {
  const mark = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null;
  const named = mark ?? new TextDecoder('latin1').decode(bytes.subarray(0, 200)).match(/^\s*<\?xml[^>]*encoding=["']([\w-]+)["']/)?.[1] ?? 'utf-8';
  try {
    // A file that can be read this way as text of single bytes was not written in two.
    return new TextDecoder(mark || !/^utf-?16/i.test(named) ? named : 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

function finish(raw: RawLayer, format: string): VectorLayer | null {
  const column = nameColumn(raw.rows.map((r) => r.properties));
  let lost = 0;
  const features = raw.rows.flatMap(({ geometry, properties }) => {
    const found = shapesOf(geometry, raw.projection.toLngLat);
    lost += found.lost;
    const name = column === null ? '' : String(properties[column] ?? '').trim();
    return found.shapes.map((shape) => ({ name, properties, shape }));
  });
  if (!features.length) {
    if (lost) throw new PlainError(`The places in “${raw.name}” are not in longitude and latitude, and the file does not say which map projection it uses. In QGIS, export it with the coordinate system EPSG:4326 and open that.`);
    return null;
  }
  const notes = [...raw.notes];
  if (lost) notes.push(`${lost} ${lost === 1 ? 'shape has' : 'shapes have'} no usable position and ${lost === 1 ? 'is' : 'are'} left out.`);
  if (raw.projection.moved) notes.push(`This file uses an old map system, ${raw.projection.moved}. Findspot has moved it to match satellite images, which is usually right to within some tens of metres.`);
  if (raw.projection.rough) notes.push('This file uses an old map system that Findspot has no exact conversion for, so everything in it may sit up to a few hundred metres off. Exporting it from QGIS with the coordinate system EPSG:4326 will fix that.');
  return { name: raw.name, format, features, box: boxOf(features.map((f) => f.shape)), notes };
}

const rowsOf = (c: GeoJSON.FeatureCollection<GeoJSON.Geometry | null>): RawLayer['rows'] => c.features.map((f) => ({ geometry: f.geometry, properties: (f.properties ?? {}) as Record<string, unknown> }));

function readShapefile(set: Record<string, Item>): RawLayer {
  const { shp, dbf, prj, cpg } = set;
  if (!shp) throw new PlainError(`“${Object.values(set)[0].name}” is only one part of a shapefile. Drop the .shp, .dbf and .prj files that share its name all together, or a zip that holds them.`);
  const shapes = parseShp(shp.bytes);
  const table = dbf ? parseDbf(dbf.bytes, cpg?.bytes) : [];
  const notes: string[] = [];
  if (!prj) notes.push('This shapefile came without its .prj file, so Findspot took its numbers for longitude and latitude. If it sits in the wrong place, drop the .prj file along with it.');
  if (!dbf) notes.push('This shapefile came without its .dbf file, which holds the names.');
  return { name: bare(shp.name), rows: shapes.map((geometry, i) => ({ geometry, properties: table[i] ?? {} })), projection: prj ? fromWkt(new TextDecoder().decode(prj.bytes)) : LNGLAT, notes };
}

async function readZip({ name, bytes }: Item, depth: number): Promise<Read> {
  if (depth > 2) return { layers: [], failed: [] };
  let size = 0;
  const inside = unzipSync(bytes, {
    filter: (f) => {
      if (f.name.endsWith('/') || /(^|\/)(__MACOSX|\._)/.test(f.name) || ALONG.test(f.name)) return false;
      size += f.originalSize;
      if (size > MOST_BYTES) throw new PlainError(`“${name}” is too large for a browser once it is unpacked. In QGIS, save only the part you need as a new file and open that.`);
      return true;
    },
  });
  const items = Object.entries(inside).map(([path, data]) => ({ name: path, bytes: data }));
  const wanted = items.filter((i) => PARTS.includes(ending(i.name)) || kindOf(i) !== null);
  const kmz = ending(name) === 'kmz' || items.some((i) => i.name === 'doc.kml');
  if (!wanted.length) {
    const image = items.some((i) => /\.tiff?$/i.test(i.name));
    throw new PlainError(image ? `“${name}” holds an image. Unpack it first and open the GeoTIFF inside.` : `There is nothing in “${name}” that Findspot can read. It looks for ${SAY_FORMATS} files.`);
  }
  const read = await readItems(wanted, depth + 1);
  // Google Earth calls what is inside every KMZ “doc”, so the name that means something is the one outside.
  if (kmz) read.layers = read.layers.map((l) => ({ ...l, format: 'KMZ', name: read.layers.length === 1 ? bare(name) : l.name }));
  return read;
}

function readKml(name: string, text: string): RawLayer {
  const doc = parseXml(text);
  const all = rowsOf(kml(doc, { skipNullGeometry: true }));
  const rows = all.filter((r) => r.properties['@geometry-type'] !== 'groundoverlay');
  const links = doc.getElementsByTagName('NetworkLink').length;
  const pictures = all.length - rows.length;
  if (!rows.length && links) throw new PlainError(`“${name}” only points to data that is kept somewhere else. Open it in Google Earth, right-click the folder that appears, choose “Save Place As”, and drop the new file here.`);
  if (!rows.length && pictures) throw new PlainError(`“${name}” holds only pictures laid over the ground, and no points, lines or areas. To use such a picture here, save it from QGIS as a GeoTIFF.`);
  const notes: string[] = [];
  if (links) notes.push('Part of this file is kept somewhere else, and Findspot does not fetch it.');
  if (pictures) notes.push('The pictures laid over the ground in this file are left out.');
  return { name: bare(name), rows, projection: LNGLAT, notes };
}

/** Reads XML, and mends the flaws that Google Earth forgives and browsers do not. */
function parseXml(source: string): Document {
  let text = source.replace(/^[\s\uFEFF]+/, '');
  // Some programs write every tag as <kml:Placemark>.
  const prefix = text.match(/<(\w+):(?:kml|gpx)[\s>]/)?.[1];
  if (prefix) text = text.replaceAll(`<${prefix}:`, '<').replaceAll(`</${prefix}:`, '</');
  const used = new Set([...text.matchAll(/<\/?([A-Za-z_][\w.-]*):|\s([A-Za-z_][\w.-]*):[\w.-]+\s*=\s*["']/g)].map((m) => m[1] ?? m[2]));
  const missing = [...used].filter((p) => p !== 'xml' && p !== 'xmlns' && !new RegExp(`xmlns:${p.replace(/[.-]/g, '\\$&')}\\s*=`).test(text));
  if (missing.length) text = text.replace(/<([A-Za-z_][\w.-]*)(?=[\s/>])/, (tag) => `${tag}${missing.map((p) => ` xmlns:${p}="findspot:${p}"`).join('')}`);
  const doc = tryXml(text) ?? tryXml(text.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/gi, '&amp;').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ''));
  if (!doc) throw new PlainError('This file is damaged or incomplete, so it cannot be read. Open it in Google Earth or QGIS and save it again.');
  return doc;
}

function tryXml(text: string): Document | null {
  try {
    const doc = new DOMParser().parseFromString(text, 'text/xml');
    return doc.getElementsByTagName('parsererror').length ? null : doc;
  } catch {
    return null;
  }
}

async function readGeoJson(name: string, text: string): Promise<RawLayer> {
  let data: GeoJSON.GeoJSON & { crs?: { properties?: { name?: string } } };
  try {
    data = JSON.parse(text);
  } catch {
    throw new PlainError(`“${name}” is not complete GeoJSON, so it cannot be read. Export it again.`);
  }
  const type = (data as { type?: string } | null)?.type;
  if (type === 'Topology') throw new PlainError(`“${name}” is TopoJSON, which Findspot cannot read. In QGIS, export it as GeoJSON and open that.`);
  const features: GeoJSON.Feature<GeoJSON.Geometry | null>[] | null =
    data?.type === 'FeatureCollection' && Array.isArray(data.features) ? data.features : data?.type === 'Feature' ? [data] : type && ('coordinates' in data || 'geometries' in data) ? [{ type: 'Feature', properties: {}, geometry: data as GeoJSON.Geometry }] : null;
  if (!features) throw new PlainError(`“${name}” is not GeoJSON, so it holds nothing to put on the map.`);
  const epsg = Number(data.crs?.properties?.name?.match(/EPSG:+(\d+)$/)?.[1] ?? 4326);
  return { name: bare(name), rows: rowsOf({ type: 'FeatureCollection', features: features.filter((f) => f) }), projection: epsg === 4326 ? LNGLAT : await fromEpsg(epsg), notes: [] };
}
