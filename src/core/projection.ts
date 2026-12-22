import proj4 from 'proj4';
import { shiftedDatum } from './datums';
import { converter, projForEpsg } from './geo';
import { PlainError } from './raster';
import type { LngLat } from './types';

/** From the map system of someone's own file to longitude and latitude. */
export interface Projection {
  toLngLat: (x: number, y: number) => LngLat;
  /** The name of an old national system that was moved to match satellite images, which is good to some tens of metres. */
  moved?: string;
  /** True for an old system whose distance from the satellites' own is not known, so that places may be some way off. */
  rough: boolean;
}

export const LNGLAT: Projection = { toLngLat: (x, y) => [x, y], rough: false };

const UNKNOWN = 'Findspot does not recognise the map projection of this file. In QGIS, export it with the coordinate system EPSG:4326 and open that.';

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
  const wkt = forProj4(definition);
  const geographic = part(wkt, 'GEOGCS') ?? part(wkt, 'BASEGEOGCRS|GEOGCRS');
  if (geographic) {
    const name = geographic.match(/"([^"]*)"/)?.[1] ?? '';
    // The number of the system itself comes last, after those of its parts.
    const epsg = geographic.match(/(?:AUTHORITY|ID)\["EPSG",\s*"?(\d+)"?\]\s*\]$/)?.[1];
    const old = /TOWGS84/.test(geographic) ? undefined : shiftedDatum(name, epsg ? Number(epsg) : undefined);
    // proj4 finds the shift by the name of the datum.
    if (old) return { ...projection(wkt.replace(/(\bDATUM\s*\[\s*")[^"]*"/, `$1EPSG_${old}"`)), moved: name.replace(/^GCS_/, '').replaceAll('_', ' ') };
  }
  return projection(wkt);
}

/** Looks up the number that GeoJSON files made before 2016 can carry. */
export async function fromEpsg(epsg: number): Promise<Projection> {
  const known = projForEpsg(epsg);
  if (known) return projection(known);
  const { toProj4 } = await import('geotiff-geokeys-to-proj4');
  // One look-up knows both kinds of system, those on a flat grid and those in degrees.
  const found = toProj4({ ProjectedCSTypeGeoKey: epsg } as Parameters<typeof toProj4>[0]);
  if (!found.proj4 || found.errors.CRSNotSupported) throw new PlainError(UNKNOWN);
  const { rough, toLngLat } = projection(found.proj4);
  // Grids in feet come with the length of their unit apart.
  const { x: mx, y: my } = found.conversionParameters;
  return { rough, toLngLat: (x, y) => toLngLat(x * mx, y * my) };
}

/** How proj4 names a datum without a known shift. */
const NO_SHIFT = 5;

function projection(definition: string): Projection {
  try {
    const { datum } = proj4.Proj(definition) as unknown as { datum: { datum_type: number; a: number } };
    const { toLngLat } = converter(definition);
    // Modern systems all rest on an earth with this radius, and lie within a metre or two of one another.
    return { toLngLat, rough: datum.datum_type === NO_SHIFT && Math.abs(datum.a - 6378137) > 1 };
  } catch {
    throw new PlainError(UNKNOWN);
  }
}
