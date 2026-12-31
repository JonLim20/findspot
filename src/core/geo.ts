import proj4 from 'proj4';
import type { Grid, LngLat, LngLatBox } from './types';

export const LNGLAT = '+proj=longlat +datum=WGS84 +no_defs';

/** Definitions for the projections that public archives use. Other files bring their own. */
export function projForEpsg(epsg: number): string | null {
  if (epsg === 4326) return LNGLAT;
  if (epsg === 3857) {
    return '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +no_defs';
  }
  if (epsg > 32600 && epsg <= 32660) return `+proj=utm +zone=${epsg - 32600} +datum=WGS84 +units=m +no_defs`;
  if (epsg > 32700 && epsg <= 32760) return `+proj=utm +zone=${epsg - 32700} +south +datum=WGS84 +units=m +no_defs`;
  if (epsg > 26900 && epsg <= 26923) return `+proj=utm +zone=${epsg - 26900} +ellps=GRS80 +towgs84=0,0,0 +units=m +no_defs`;
  return null;
}

export function utmEpsg([lng, lat]: LngLat): number {
  const zone = Math.min(60, Math.max(1, Math.floor((lng + 180) / 6) + 1));
  return (lat >= 0 ? 32600 : 32700) + zone;
}

export function isGeographic(proj: string): boolean {
  return /\+proj=(longlat|latlong|lonlat)|^GEOG/.test(proj);
}

/** Longitude and latitude as satellites use them, and not of an older system, which lies up to a kilometre away. */
export function isModernLngLat(proj: string): boolean {
  return isGeographic(proj) && /\+(datum|ellps)=WGS84/.test(proj) && !/\+(towgs84|datum=EPSG)|\+pm=(?!0 )/.test(proj);
}

export function converter(proj: string): { toLngLat: (x: number, y: number) => LngLat; fromLngLat: (lng: number, lat: number) => [number, number] } {
  if (isModernLngLat(proj)) {
    return { toLngLat: (x, y) => [x, y], fromLngLat: (lng, lat) => [lng, lat] };
  }
  const c = proj4(proj, LNGLAT);
  // Some grids count towards the west and the south.
  const turned = /\+axis=/.test(proj);
  return {
    toLngLat: (x, y) => c.forward([x, y], turned) as LngLat,
    fromLngLat: (lng, lat) => c.inverse([lng, lat], turned) as [number, number],
  };
}

/** Corner coordinates in the order MapLibre expects: top left, top right, bottom right, bottom left. */
export function gridCorners(g: Grid): [LngLat, LngLat, LngLat, LngLat] {
  const { toLngLat } = converter(g.proj);
  const right = g.left + g.resX * g.width;
  const bottom = g.top - g.resY * g.height;
  return [toLngLat(g.left, g.top), toLngLat(right, g.top), toLngLat(right, bottom), toLngLat(g.left, bottom)];
}

export function gridBox(g: Grid): LngLatBox {
  const c = gridCorners(g);
  const lngs = c.map((p) => p[0]);
  const lats = c.map((p) => p[1]);
  return [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
}

export function pixelToLngLat(g: Grid, col: number, row: number): LngLat {
  return converter(g.proj).toLngLat(g.left + (col + 0.5) * g.resX, g.top - (row + 0.5) * g.resY);
}

/** Column and row under a map position, or null when it lies outside the image. */
export function lngLatToPixel(g: Grid, [lng, lat]: LngLat): { col: number; row: number } | null {
  const [x, y] = converter(g.proj).fromLngLat(lng, lat);
  const col = Math.floor((x - g.left) / g.resX);
  const row = Math.floor((g.top - y) / g.resY);
  if (!(col >= 0 && row >= 0 && col < g.width && row < g.height)) return null;
  return { col, row };
}

/** Ground size of a pixel in metres, measured at the middle of the image. */
export function pixelSizeM(g: Grid): { x: number; y: number } {
  const midX = g.left + (g.resX * g.width) / 2;
  const midY = g.top - (g.resY * g.height) / 2;
  if (isGeographic(g.proj)) {
    return { x: g.resX * 111320 * Math.cos((midY * Math.PI) / 180), y: g.resY * 110574 };
  }
  // Comparing with true ground distance also corrects Web Mercator, whose metres are stretched.
  const { toLngLat } = converter(g.proj);
  const a = toLngLat(midX, midY);
  return {
    x: distanceM(a, toLngLat(midX + g.resX * 10, midY)) / 10,
    y: distanceM(a, toLngLat(midX, midY - g.resY * 10)) / 10,
  };
}

export function distanceM(a: LngLat, b: LngLat): number {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLng = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function boxSizeKm(b: LngLatBox): { width: number; height: number } {
  const midLat = (b[1] + b[3]) / 2;
  return {
    width: distanceM([b[0], midLat], [b[2], midLat]) / 1000,
    height: distanceM([b[0], b[1]], [b[0], b[3]]) / 1000,
  };
}

export function boxCentre(b: LngLatBox): LngLat {
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}

export function boxAround([lng, lat]: LngLat, km: number): LngLatBox {
  const dLat = km / 2 / 110.574;
  const dLng = km / 2 / (111.32 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
  return [lng - dLng, lat - dLat, lng + dLng, lat + dLat];
}

export function boxesOverlap(a: LngLatBox, b: LngLatBox): boolean {
  return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
}

/** The part that two boxes share, or null when they lie apart. */
export function sharedBox(a: LngLatBox, b: LngLatBox): LngLatBox | null {
  return boxesOverlap(a, b) ? [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])] : null;
}

/** Extent of a lng/lat box in a projection, following its edges as well as its corners. */
export function projectBox(b: LngLatBox, proj: string): { left: number; right: number; top: number; bottom: number } {
  const { fromLngLat } = converter(proj);
  let left = Infinity;
  let right = -Infinity;
  let top = -Infinity;
  let bottom = Infinity;
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const lng = b[0] + (b[2] - b[0]) * t;
    const lat = b[1] + (b[3] - b[1]) * t;
    for (const [px, py] of [fromLngLat(lng, b[1]), fromLngLat(lng, b[3]), fromLngLat(b[0], lat), fromLngLat(b[2], lat)]) {
      left = Math.min(left, px);
      right = Math.max(right, px);
      top = Math.max(top, py);
      bottom = Math.min(bottom, py);
    }
  }
  return { left, right, top, bottom };
}

/** Many graphics cards cannot show a picture that is longer than this on either side. */
export const MOST_ACROSS = 8192;

/**
 * Builds a pixel grid over an area. Pixels are lined up with the source (originX/originY) so that at full
 * detail every value is copied rather than blended. Large areas use bigger pixels to stay within maxPixels.
 */
export function gridForArea(
  box: LngLatBox,
  source: Pick<Grid, 'proj' | 'epsg' | 'geoKeys'> & { resX: number; resY: number; originX: number; originY: number },
  maxPixels: number,
  limit?: { left: number; right: number; top: number; bottom: number },
): Grid {
  const e = projectBox(box, source.proj);
  if (limit) {
    e.left = Math.max(e.left, limit.left);
    e.right = Math.min(e.right, limit.right);
    e.top = Math.min(e.top, limit.top);
    e.bottom = Math.max(e.bottom, limit.bottom);
  }
  const cols = (e.right - e.left) / source.resX;
  const rows = (e.top - e.bottom) / source.resY;
  const step = Math.max(1, Math.ceil(Math.sqrt((cols * rows) / maxPixels) - 1e-6), Math.ceil((Math.max(cols, rows) + 1) / MOST_ACROSS));
  const resX = source.resX * step;
  const resY = source.resY * step;
  const left = source.originX + Math.floor((e.left - source.originX) / source.resX + 1e-6) * source.resX;
  const top = source.originY - Math.floor((source.originY - e.top) / source.resY + 1e-6) * source.resY;
  return {
    proj: source.proj,
    epsg: source.epsg,
    geoKeys: source.geoKeys,
    left,
    top,
    resX,
    resY,
    width: Math.max(1, Math.ceil((e.right - left) / resX - 1e-6)),
    height: Math.max(1, Math.ceil((top - e.bottom) / resY - 1e-6)),
    ...(step > 1 ? { step } : {}),
  };
}

/** The same grid with pixels that many times larger. */
export function coarsen(g: Grid, by: number): Grid {
  return by === 1 ? g : { ...g, resX: g.resX * by, resY: g.resY * by, width: Math.ceil(g.width / by), height: Math.ceil(g.height / by), step: (g.step ?? 1) * by };
}

/**
 * Reads a pair of coordinates as people write them: 13.41, 103.87 or 34°33'36"N 38°16'2"E. This happens here, so that
 * the place of a sensitive site is not sent to a search service.
 */
export function parseCoordinates(text: string): LngLat | null {
  const plain = text
    .trim()
    .replace(/[′’‘´`]/g, "'")
    .replace(/''|[″”“]/g, '"')
    .replace(/[º˚]|\bdeg\b/gi, '°')
    .replace(/−/g, '-')
    .toUpperCase();
  const parts = inTwo(plain);
  if (!parts) return null;
  const read = parts.map(readAngle);
  if (read.some((x) => x === null)) return null;
  let [a, b] = read as { value: number; side: string }[];
  // Some write the longitude first, and say so with its letter.
  if (/[EW]/.test(a.side) && !/[EW]/.test(b.side)) [a, b] = [b, a];
  if (/[EW]/.test(a.side) || /[NS]/.test(b.side)) return null;
  const lat = a.side === 'S' ? -Math.abs(a.value) : a.value;
  const lng = b.side === 'W' ? -Math.abs(b.value) : b.value;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return [lng, lat];
}

/** Cuts the text between latitude and longitude: at a comma or semicolon, after or before a letter for the side, or else in the middle. */
function inTwo(t: string): [string, string] | null {
  const cut = t.split(/[,;]/).map((x) => x.trim());
  if (cut.length > 2) return null;
  if (cut.length === 2) return [cut[0], cut[1]];
  const sided = t.match(/^(.*\d\W*[NSEW])\s*(.*\d\W*[NSEW])$/) ?? t.match(/^([NSEW].*\d\W*?)\s*([NSEW].*)$/);
  if (sided) return [sided[1], sided[2]];
  const words = t.split(/\s+/);
  return words.length % 2 === 0 ? [words.slice(0, words.length / 2).join(' '), words.slice(words.length / 2).join(' ')] : null;
}

function readAngle(t: string): { value: number; side: string } | null {
  const side = t.match(/^[NSEW]|[NSEW]$/)?.[0] ?? '';
  const m = t.replace(side, '').trim().match(/^(-?\d+(?:\.\d+)?)°?(?:\s*(\d+(?:\.\d+)?)'?(?:\s*(\d+(?:\.\d+)?)"?)?)?$/);
  if (!m) return null;
  const [minutes, seconds] = [Number(m[2] ?? 0), Number(m[3] ?? 0)];
  if (minutes >= 60 || seconds >= 60) return null;
  // Only the last figure can have decimals. "13.41 30" is two numbers, and not degrees and minutes.
  if ((m[2] && m[1].includes('.')) || (m[3] && m[2].includes('.'))) return null;
  const size = Math.abs(Number(m[1])) + minutes / 60 + seconds / 3600;
  return { value: m[1].startsWith('-') ? -size : size, side };
}
