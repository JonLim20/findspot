/** The two readers used here. The package brings no types of its own. */
declare module 'shpjs' {
  export function parseShp(shp: ArrayBuffer | Uint8Array): (GeoJSON.Geometry | null)[];
  export function parseDbf(dbf: ArrayBuffer | Uint8Array, encoding?: string | Uint8Array): Record<string, unknown>[];
}
