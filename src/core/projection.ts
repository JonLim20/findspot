import proj4 from 'proj4';
import { needsShift, ownShift, shiftedDatum } from './datums';
import { converter, LNGLAT as DEGREES, projForEpsg } from './geo';
import { PlainError } from './raster';
import type { LngLat } from './types';

/** From the map system of someone's own file to longitude and latitude. */
export interface Projection {
  /** The system as text that proj4 reads. */
  definition: string;
  toLngLat: (x: number, y: number) => LngLat;
  /** The name of an old national system that was moved to match satellite images, which is good to some tens of metres. */
  moved?: string;
  /** True for an old system whose distance from the satellites' own is not known, so that places may be some way off. */
  rough: boolean;
}

export const LNGLAT: Projection = { definition: DEGREES, toLngLat: (x, y) => [x, y], rough: false };

/** For numbers that fit no reading of their system. */
const NOWHERE = { toLngLat: (): LngLat => [NaN, NaN] };

const UNKNOWN = 'Findspot does not recognise the map projection of this file. In QGIS, export it with the coordinate system EPSG:4326 and open that.';
const UNKNOWN_IMAGE = 'Findspot does not recognise this file’s map projection. Saving it as WGS 84 / UTM in QGIS will fix that.';

/** In the header of an image, this number says that the other keys describe the system. */
const DESCRIBED = 32767;

/** Systems that proj4 draws in another way than their makers did. */
const BEYOND_PROJ4 = [3973, 3974, 8441, 29701];

/** Oblique grids that count from the equator and not from their own middle, such as those of Malaysia and Brunei. The look-up leaves that out. */
const FROM_EQUATOR = [3078, 3079, 3167, 3168, 3375, 3376, 3468, 3591, 5247, 6394, 6497, 6808, 6809, 6810, 6811, 6840, 6841, 6842, 6843, 24571, 26731, 26931, 29874];


/** The part of a definition in brackets that begins with a word, such as GEOGCS["…"]. */
function part(wkt: string, word: string): string | null {
  const from = wkt.search(new RegExp(`\\b${word}\\s*\\[`));
  if (from < 0) return null;
  let depth = 0;
  let quoted = false;
  for (let i = from; i < wkt.length; i++) {
    const c = wkt[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === '[') depth++;
    else if (!quoted && c === ']' && --depth === 0) return wkt.slice(from, i + 1);
  }
  return null;
}

/** The Malaysian grids go by another name in files from ArcGIS than the one proj4 knows. */
const forProj4 = (wkt: string): string => wkt.replace(/Rectified_Skew_Orthomorphic_(Natural_Origin|Center)/, 'Hotine_Oblique_Mercator_Azimuth_$1').replace(/XY_Plane_Rotation/i, 'rectified_grid_angle');

/** Reads the text of a .prj file, or the same definition kept inside a GeoPackage. */
export function fromWkt(definition: string): Projection {
  let wkt = forProj4(definition);
  const geographic = part(wkt, 'GEOGCS') ?? part(wkt, 'BASEGEOGCRS|GEOGCRS');
  const name = geographic?.match(/"([^"]*)"/)?.[1] ?? '';
  if (geographic && !/TOWGS84/.test(geographic)) {
    // The number of the system itself comes last, after those of its parts.
    const epsg = geographic.match(/(?:AUTHORITY|ID)\["EPSG",\s*"?(\d+)"?\]\s*\]$/)?.[1];
    const old = shiftedDatum(name, epsg ? Number(epsg) : undefined);
    const own = old && ownShift(old);
    const earth = part(wkt, 'SPHEROID');
    if (own && earth) wkt = wkt.replace(earth, `${earth},TOWGS84[${own}]`);
    // proj4 finds the shift by the name of the datum.
    else if (old && !own) wkt = wkt.replace(/(\bDATUM\s*\[\s*")[^"]*"/, `$1EPSG_${old}"`);
  }
  return projection(wkt, sayName(name));
}

/** Looks up the number that GeoJSON files made before 2016 can carry. */
export async function fromEpsg(epsg: number): Promise<Projection> {
  const known = projForEpsg(epsg);
  if (known) return projection(known, '');
  const definition = await lookUp({}, epsg);
  if (!definition) throw new PlainError(UNKNOWN);
  const [south, north] = [1, -1].map((y) => facing(definition, y)).map((d) => d && projection(d, `EPSG:${epsg}`));
  if (!north) throw new PlainError(UNKNOWN);
  return { ...north, toLngLat: (x, y) => ((y > 0 ? south : north) || NOWHERE).toLngLat(x, y) };
}

/** The map system of an image, from the keys in its header. "top" is where the image begins in its own map units. */
export async function fromGeoKeys(keys: Record<string, unknown>, top: number): Promise<Projection> {
  const code = Number(keys.ProjectedCSTypeGeoKey ?? keys.GeographicTypeGeoKey ?? 0);
  const epsg = code > 0 && code < DESCRIBED ? code : undefined;
  // ArcGIS spells out a system without a number as in a .prj file.
  const spelled = [keys.GTCitationGeoKey, keys.PCSCitationGeoKey].map((c) => String(c ?? '').match(/ESRI PE String\s*=\s*(.*\])/s)?.[1]).find(Boolean);
  if (!epsg && spelled) return fromWkt(spelled);
  const found = await lookUp(keys, epsg);
  const definition = found && facing(found, top);
  if (!definition) throw new PlainError(UNKNOWN_IMAGE);
  return projection(definition, epsg ? `EPSG:${epsg}` : nameOf(keys));
}

/** What someone should know about the map system of their file, if anything. */
export function aboutSystem({ moved, rough }: Projection, what: 'file' | 'image'): string | null {
  if (moved !== undefined) return `This ${what} uses an older or national map system${moved && `, ${moved}`}. Findspot has moved it to match satellite images, which is usually right to within some tens of metres.`;
  if (!rough) return null;
  const fix = what === 'file' ? 'Exporting it from QGIS with the coordinate system EPSG:4326' : 'Saving it as WGS 84 / UTM in QGIS';
  return `This ${what} uses an older or national map system that Findspot has no exact conversion for, so everything in it may sit up to a few hundred metres off. ${fix} will fix that.`;
}

/**
 * Some grids, such as those of South Africa, count towards the west and the south. Many files hold negative numbers
 * for them, which count towards the east and the north after all. Null when the numbers fit neither.
 */
function facing(definition: string, y: number): string | null {
  const axes = definition.match(/ \+axis=(\w+)/);
  if (!axes) return definition;
  // Namibia counts from 22 degrees south, so that numbers there have either sign.
  if (axes[1] === 'wsu' && !/\+lat_0=0 /.test(definition)) return null;
  if (y <= 0) return definition.replace(axes[0], '');
  return axes[1] === 'wsu' ? definition : null;
}

/** A system by its number, or one that the keys of an image describe, as text for proj4. Null when proj4 would put it in the wrong place. */
async function lookUp(keys: Record<string, unknown>, epsg?: number): Promise<string | null> {
  const { toProj4 } = await import('geotiff-geokeys-to-proj4');
  // One look-up knows both kinds of system, those on a flat grid and those in degrees. Given both, it ignores the grid.
  const { proj4: found, errors, isGCS, conversionParameters } = toProj4((epsg ? { ProjectedCSTypeGeoKey: epsg } : keys) as Parameters<typeof toProj4>[0]);
  const unit = conversionParameters.x;
  if (errors.CRSNotSupported || errors.conversionNotSupported || errors.coordinateTransformationNotSupported || /\+proj=geocent/.test(found)) return null;
  if (epsg ? BEYOND_PROJ4.includes(epsg) : isGCS ? Number(keys.GTModelTypeGeoKey) === 1 : /\+proj=omerc/.test(found)) return null;
  // Degrees that are not of 360 to the circle.
  if (isGCS && unit !== 1) return null;
  let text = found.replace(/\+lat_1=(\S+) \+lat_ts(?= )/, '+lat_ts=$1');
  if (epsg && FROM_EQUATOR.includes(epsg)) text += ' +no_uoff';
  // Grids in feet come with the length of their unit apart.
  if (unit !== 1) text += ` +to_meter=${unit}`;

  const system = epsg ?? [Number(keys.GeographicTypeGeoKey), Number(keys.GeogGeodeticDatumGeoKey) - 2000].find((n) => n > 0 && n < DESCRIBED - 2000);
  const old = (system && needsShift(system)) || (/\+towgs84=/.test(text) ? undefined : shiftedDatum(epsg ? '' : nameOf(keys), system));
  if (!old) return text;
  const own = ownShift(old);
  return `${text.replace(/ \+towgs84=\S+/, '')} ${own ? `+towgs84=${own}` : `+datum=EPSG_${old}`}`;
}

/** The name of the geographic system in the header of an image, which reads "OSGB 1936" or "GCS Name = GCS_OSGB_1936|Datum = …". */
function nameOf(keys: Record<string, unknown>): string {
  const citation = String(keys.GeogCitationGeoKey ?? '');
  return sayName(citation.match(/GCS Name\s*=\s*([^|]*)/)?.[1] ?? citation.split('|')[0]);
}

const sayName = (name: string): string => name.replace(/^GCS_/, '').replaceAll('_', ' ').trim();

/** "definition" is text that proj4 reads. The name is for telling people about an old system. */
function projection(definition: string, name: string): Projection {
  try {
    const { datum } = proj4.Proj(definition) as unknown as { datum: { a: number; b: number; datum_params?: number[] } };
    const { toLngLat } = converter(definition);
    const shift = datum.datum_params;
    // Modern systems lie within a metre or two of one another, and all rest on an earth with this radius. Those drawn on a ball have no place of their own.
    const moved = shift?.slice(0, 3).some((m) => Math.abs(m) >= 3);
    const rough = !shift && Math.abs(datum.a - 6378137) > 1 && datum.a !== datum.b;
    return { definition, toLngLat, rough, ...(moved ? { moved: name } : {}) };
  } catch {
    throw new PlainError(UNKNOWN);
  }
}
