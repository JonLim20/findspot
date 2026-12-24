import type { Shape } from './vectors';

/** Sample points and areas as files that Findspot, QGIS and Google Earth can open again. */

export interface NamedSample {
  /** The class on the ground. */
  name: string;
  color: string;
  use: 'training' | 'testing';
  /** Where it came from: clicked, drawn, or the name of a file. */
  from: string;
  shape: Shape;
}

/** One thing on the ground, as it goes into a file. */
export interface Mark {
  name: string;
  /** Google Earth shows a folder for each group, in its colour. */
  group: string;
  color: string;
  /** The columns of its row in the table. */
  properties: Record<string, string | number | null>;
  shape: Shape;
}

const markOf = (x: NamedSample): Mark => ({ name: x.name, group: x.name, color: x.color, properties: { class: x.name, use: x.use, color: x.color, source: x.from }, shape: x.shape });

/** Seven decimals are about a centimetre. */
const round = (v: unknown): unknown => (typeof v === 'number' ? Number(v.toFixed(7)) : (v as unknown[]).map(round));

export const samplesGeoJson = (list: NamedSample[]): string => marksGeoJson(list.map(markOf));
export const samplesKml = (list: NamedSample[], title: string): string => marksKml(list.map(markOf), title);

export function marksGeoJson(list: Mark[]): string {
  const features = list.map((x) => ({
    type: 'Feature',
    properties: x.properties,
    geometry: { type: x.shape.type, coordinates: round(x.shape.coordinates) },
  }));
  return JSON.stringify({ type: 'FeatureCollection', features }, null, 1);
}

const safe = (t: string): string => t.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** For Google Earth: a folder for each group, in its colour. */
export function marksKml(list: Mark[], title: string): string {
  // KML writes colours from blue to red, with how solid they are in front.
  const colour = (hex: string, solid: string): string => solid + hex.slice(5, 7) + hex.slice(3, 5) + hex.slice(1, 3);
  const path = (p: GeoJSON.Position[]): string => (round(p) as number[][]).map((c) => c.join(',')).join(' ');
  const ring = (kind: string, r: GeoJSON.Position[]): string => `<${kind}BoundaryIs><LinearRing><coordinates>${path(r)}</coordinates></LinearRing></${kind}BoundaryIs>`;
  const area = (rings: GeoJSON.Position[][]): string => `<Polygon>${rings.map((r, i) => ring(i ? 'inner' : 'outer', r)).join('')}</Polygon>`;
  const point = (p: GeoJSON.Position): string => `<Point><coordinates>${path([p])}</coordinates></Point>`;
  const line = (l: GeoJSON.Position[]): string => `<LineString><coordinates>${path(l)}</coordinates></LineString>`;
  const many = (parts: string[]): string => (parts.length === 1 ? parts[0] : `<MultiGeometry>${parts.join('')}</MultiGeometry>`);
  const shape = (x: Shape): string => {
    switch (x.type) {
      case 'Point':
        return point(x.coordinates);
      case 'MultiPoint':
        return many(x.coordinates.map(point));
      case 'LineString':
        return line(x.coordinates);
      case 'MultiLineString':
        return many(x.coordinates.map(line));
      case 'Polygon':
        return area(x.coordinates);
      case 'MultiPolygon':
        return many(x.coordinates.map(area));
    }
  };
  const groups = [...new Map(list.map((x) => [x.group, x.color]))];
  const styles = groups.map(([, c], i) => `<Style id="c${i}"><IconStyle><color>${colour(c, 'ff')}</color><Icon><href>https://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon></IconStyle><LabelStyle><scale>0</scale></LabelStyle><LineStyle><color>${colour(c, 'ff')}</color><width>2</width></LineStyle><PolyStyle><color>${colour(c, '55')}</color></PolyStyle></Style>`);
  const data = (k: string, v: string): string => `<Data name="${k}"><value>${safe(v)}</value></Data>`;
  const folders = groups.map(([group], i) => {
    const marks = list.filter((x) => x.group === group).map((x) => {
      const rows = Object.entries(x.properties).flatMap(([k, v]) => (v === null ? [] : [data(k, String(v))]));
      return `<Placemark><name>${safe(x.name)}</name><styleUrl>#c${i}</styleUrl><ExtendedData>${rows.join('')}</ExtendedData>${shape(x.shape)}</Placemark>`;
    });
    return `<Folder><name>${safe(group)}</name>\n${marks.join('\n')}\n</Folder>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${safe(title)}</name>\n${styles.join('\n')}\n${folders.join('\n')}\n</Document></kml>\n`;
}
