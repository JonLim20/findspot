import { PlainError } from './raster';
import type { LngLat } from './types';

/** Examples for Teach as a file that QGIS, ArcGIS and other programs can learn from too. */

export interface NamedExample {
  name: string;
  color?: string;
  at: LngLat;
}

export function writeExamples(list: NamedExample[]): string {
  // ArcGIS looks for "classname" and "classvalue", and Orfeo Toolbox and many scripts for a whole number.
  const names = [...new Set(list.map((e) => e.name))];
  const features = list.map((e) => ({
    type: 'Feature',
    properties: { class: e.name, classname: e.name, classvalue: names.indexOf(e.name) + 1, color: e.color },
    geometry: { type: 'Point', coordinates: [Number(e.at[0].toFixed(6)), Number(e.at[1].toFixed(6))] },
  }));
  return JSON.stringify({ type: 'FeatureCollection', features }, null, 2);
}

/** Names people give the column that holds the class, best first. */
export const COLUMNS = ['class', 'classname', 'class_name', 'landcover', 'land_cover', 'label', 'name', 'type', 'category'];

/** Reads points from GeoJSON. Files made elsewhere work too, as long as one column names the class. */
export function readExamples(text: string): NamedExample[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new PlainError('This file is not GeoJSON. In QGIS, export your points as GeoJSON and open that.');
  }
  const features = (data as { features?: GeoJSON.Feature[] })?.features;
  if (!Array.isArray(features)) throw new PlainError('This file holds no points. Findspot needs a GeoJSON file of points, each with a class.');
  return examplesOf(features);
}

/** Takes the examples out of points from any kind of file. */
export function examplesOf(features: Pick<GeoJSON.Feature, 'geometry' | 'properties'>[]): NamedExample[] {
  const out: NamedExample[] = [];
  let points = 0;
  let far = 0;
  for (const f of features) {
    const g = f?.geometry;
    const places = g?.type === 'Point' ? [g.coordinates] : g?.type === 'MultiPoint' ? g.coordinates : [];
    const props = Object.entries(f?.properties ?? {});
    const found = COLUMNS.map((c) => props.find(([k, v]) => k.toLowerCase() === c && v !== null && v !== '')).find((x) => x) ?? props.find(([, v]) => typeof v === 'string' && v !== '');
    const color = props.find(([k, v]) => /^colou?r$/i.test(k) && typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v))?.[1] as string | undefined;
    for (const [lng, lat] of places) {
      points++;
      if (!(Math.abs(lng) <= 180 && Math.abs(lat) <= 90)) far++;
      else if (found) out.push({ name: String(found[1]).trim(), color, at: [lng, lat] });
    }
  }
  if (!points) throw new PlainError('This file holds no points. Findspot needs points, not lines or areas.');
  if (far === points) throw new PlainError('These points are not in longitude and latitude. Export them again with the coordinate system EPSG:4326.');
  if (!out.length) throw new PlainError('The points in this file have no class. Give them a column called “class”.');
  return out;
}
