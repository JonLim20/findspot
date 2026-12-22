import { boxCentre, converter, gridForArea, isGeographic, projForEpsg, utmEpsg } from '../core/geo';
import { openRaster, PlainError, rasterPixelSize, readOntoGrid, type OpenRaster } from '../core/raster';
import { BAND_NAMES } from '../core/measures';
import { boxMean } from '../core/stats';
import type { Band, BandKey, Grid, LngLatBox, Scene, SensorKind, Units } from '../core/types';
import { addTerrain, capital, MAX_PIXELS } from './local';

export type SensorId = 'sentinel2' | 'landsat' | 'sentinel1' | 'naip' | 'dem';

interface Archive {
  name: string;
  search: string;
  collection: string;
  /** Asset holding each band. A number after # picks a band inside one file. */
  assets: Partial<Record<BandKey, string>>;
  cloudAsset?: string;
  /** Small ready-made colour image inside the archive, for list pictures. */
  colourAsset?: string;
  /** Planetary Computer files need a short-lived signature, given out freely. */
  signed: boolean;
}

export interface Sensor {
  id: SensorId;
  name: string;
  plain: string;
  tip: string;
  kind: SensorKind;
  units: Units;
  res: number;
  hasCloud: boolean;
  hasDates: boolean;
  /** Years of data to look back over at first. */
  lookBackMonths: number;
  credit: (year: string) => string;
  archives: Archive[];
  extraQuery?: Record<string, unknown>;
}

const PC = 'https://planetarycomputer.microsoft.com/api/stac/v1/search';
const ES = 'https://earth-search.aws.element84.com/v1/search';

export const SENSORS: Sensor[] = [
  {
    id: 'sentinel2',
    name: 'Sentinel-2',
    plain: 'Colour satellite',
    tip: 'Free European satellite pictures, 10 m detail, a new one every few days since 2015 to 2017. The best all-rounder.',
    kind: 'optical',
    units: 'reflectance',
    res: 10,
    hasCloud: true,
    hasDates: true,
    lookBackMonths: 12,
    credit: (y) => `Contains modified Copernicus Sentinel data ${y}`,
    archives: [
      {
        name: 'Earth Search',
        search: ES,
        collection: 'sentinel-2-l2a',
        assets: { blue: 'blue', green: 'green', red: 'red', rededge: 'rededge1', nir: 'nir', swir1: 'swir16', swir2: 'swir22' },
        cloudAsset: 'scl',
        colourAsset: 'visual',
        signed: false,
      },
      {
        name: 'Planetary Computer',
        search: PC,
        collection: 'sentinel-2-l2a',
        assets: { blue: 'B02', green: 'B03', red: 'B04', rededge: 'B05', nir: 'B08', swir1: 'B11', swir2: 'B12' },
        cloudAsset: 'SCL',
        colourAsset: 'visual',
        signed: true,
      },
    ],
  },
  {
    id: 'landsat',
    name: 'Landsat',
    plain: 'Long history',
    tip: 'American satellites with pictures back to the 1980s. Less detail (30 m), but good for change over decades.',
    kind: 'optical',
    units: 'reflectance',
    res: 30,
    hasCloud: true,
    hasDates: true,
    lookBackMonths: 24,
    credit: () => 'Landsat image courtesy of the U.S. Geological Survey',
    archives: [
      {
        name: 'Planetary Computer',
        search: PC,
        collection: 'landsat-c2-l2',
        assets: { blue: 'blue', green: 'green', red: 'red', nir: 'nir08', swir1: 'swir16', swir2: 'swir22' },
        cloudAsset: 'qa_pixel',
        signed: true,
      },
    ],
    // Landsat 7 has striped gaps after 2003, which confuse beginners and algorithms alike.
    extraQuery: { platform: { in: ['landsat-4', 'landsat-5', 'landsat-8', 'landsat-9'] } },
  },
  {
    id: 'sentinel1',
    name: 'Sentinel-1',
    plain: 'Radar, sees through cloud',
    tip: 'Works in any weather, day or night. It shows roughness and wetness rather than colour.',
    kind: 'radar',
    units: 'decibels',
    res: 10,
    hasCloud: false,
    hasDates: true,
    lookBackMonths: 6,
    credit: (y) => `Contains modified Copernicus Sentinel data ${y}`,
    archives: [{ name: 'Planetary Computer', search: PC, collection: 'sentinel-1-rtc', assets: { vv: 'vv', vh: 'vh' }, signed: true }],
  },
  {
    id: 'dem',
    name: 'Copernicus elevation',
    plain: 'Shape of the land',
    tip: 'Heights every 30 m for the whole world. Shows hills, terraces and river plains.',
    kind: 'elevation',
    units: 'metres',
    res: 30,
    hasCloud: false,
    hasDates: false,
    lookBackMonths: 0,
    credit: () => '© DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA',
    archives: [{ name: 'Planetary Computer', search: PC, collection: 'cop-dem-glo-30', assets: { height: 'data' }, signed: true }],
  },
  {
    id: 'naip',
    name: 'NAIP aerial photos',
    plain: 'Sharp, United States only',
    tip: 'Aerial photos at 1 m or finer. Good for trying Findspot on small features. United States only.',
    kind: 'optical',
    units: 'raw',
    res: 1,
    hasCloud: false,
    hasDates: true,
    lookBackMonths: 180,
    credit: () => 'USDA National Agriculture Imagery Program',
    archives: [{ name: 'Planetary Computer', search: PC, collection: 'naip', assets: { red: 'image#0', green: 'image#1', blue: 'image#2', nir: 'image#3' }, signed: true }],
  },
];

export const sensorById = (id: string): Sensor => SENSORS.find((s) => s.id === id)!;

interface StacItem {
  id: string;
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon;
  properties: Record<string, unknown>;
  assets: Record<string, { href: string }>;
}

/** One picture as the user sees it: all tiles taken on one pass, already matched up. */
export interface Candidate {
  id: string;
  sensor: Sensor;
  archive: Archive;
  date: string | null;
  /** Average over the whole satellite scene, 0 to 100. */
  cloud: number | null;
  /** Cloud and shadow over the user's own area, 0 to 100, once it has been checked. */
  localCloud?: number;
  /** Share of the user's area that the picture covers, 0 to 1. */
  coverage: number;
  items: StacItem[];
}

export async function searchImages(
  sensor: Sensor,
  area: LngLatBox,
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<{ found: Candidate[]; archive: string }> {
  let failure: unknown = null;
  for (const archive of sensor.archives) {
    try {
      const items = await stacSearch(sensor, archive, area, from, to, signal);
      return { found: rankCandidates(groupItems(items, sensor, archive, area), to), archive: archive.name };
    } catch (e) {
      if (signal?.aborted) throw e;
      failure = e;
    }
  }
  console.warn('Image search failed', failure);
  throw new PlainError('The image archive is not answering at the moment. Wait a minute and try again, or open an image from your computer.');
}

async function stacSearch(sensor: Sensor, a: Archive, area: LngLatBox, from: string, to: string, signal?: AbortSignal): Promise<StacItem[]> {
  const wanted = [...new Set(Object.values(a.assets).map((x) => x!.split('#')[0])), a.cloudAsset, a.colourAsset].filter(Boolean);
  const body: Record<string, unknown> = {
    collections: [a.collection],
    bbox: area,
    limit: 200,
    fields: {
      include: [
        'id', 'geometry', 'properties.datetime', 'properties.platform', 'properties.eo:cloud_cover', 'properties.proj:epsg', 'properties.proj:code',
        'properties.grid:code', 'properties.s2:mgrs_tile', 'properties.s2:processing_baseline', 'properties.earthsearch:boa_offset_applied',
        'properties.sat:orbit_state', 'properties.sat:relative_orbit', 'properties.landsat:wrs_path', 'properties.updated',
        ...wanted.map((x) => `assets.${x}`),
      ],
      exclude: ['links'],
    },
  };
  if (sensor.hasDates) {
    body.datetime = `${from}T00:00:00Z/${to}T23:59:59Z`;
    body.sortby = [{ field: 'properties.datetime', direction: 'desc' }];
  }
  // Scenes that are nearly all cloud would crowd out the useful ones, since one answer holds at most 200.
  if (sensor.hasCloud || sensor.extraQuery) body.query = { ...sensor.extraQuery, ...(sensor.hasCloud && { 'eo:cloud_cover': { lt: 85 } }) };
  const res = await fetch(a.search, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  if (!res.ok) throw new Error(`${a.name} answered ${res.status}`);
  const json = (await res.json()) as { features?: StacItem[] };
  return (json.features ?? []).filter((f) => wanted.every((w) => w === a.colourAsset || w === a.cloudAsset || f.assets?.[w as string]));
}

/** Joins the tiles of one satellite pass and drops older copies of the same tile. */
export function groupItems(items: StacItem[], sensor: Sensor, archive: Archive, area: LngLatBox): Candidate[] {
  const groups = new Map<string, StacItem[]>();
  for (const it of items) {
    const p = it.properties;
    const day = String(p.datetime ?? '').slice(0, 10);
    const key = sensor.hasDates ? [day, p.platform ?? '', p['landsat:wrs_path'] ?? p['sat:orbit_state'] ?? ''].join('|') : 'all';
    groups.set(key, [...(groups.get(key) ?? []), it]);
  }
  const out: Candidate[] = [];
  for (const [key, members] of groups) {
    const newest = new Map<string, StacItem>();
    for (const it of members) {
      const tile = String(it.properties['grid:code'] ?? it.properties['s2:mgrs_tile'] ?? it.id);
      const old = newest.get(tile);
      if (!old || version(it) > version(old)) newest.set(tile, it);
    }
    const kept = [...newest.values()];
    const clouds = kept.map((i) => i.properties['eo:cloud_cover']).filter((c): c is number => typeof c === 'number');
    const date = sensor.hasDates ? key.split('|')[0] : null;
    out.push({
      id: `${sensor.id}:${key}`,
      sensor,
      archive,
      date,
      cloud: sensor.hasCloud && clouds.length ? clouds.reduce((a, b) => a + b, 0) / clouds.length : null,
      coverage: coverageOf(kept, area),
      items: kept,
    });
  }
  return out.filter((c) => c.coverage > 0.02);
}

const version = (it: StacItem): string => `${it.properties['s2:processing_baseline'] ?? ''}|${it.properties.updated ?? ''}|${it.id}`;

export function coverageOf(items: StacItem[], [w, s, e, n]: LngLatBox): number {
  let hit = 0;
  const N = 12;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const p: [number, number] = [w + ((i + 0.5) / N) * (e - w), s + ((j + 0.5) / N) * (n - s)];
      if (items.some((it) => insideGeometry(p, it.geometry))) hit++;
    }
  }
  return hit / (N * N);
}

function insideGeometry(p: [number, number], g: StacItem['geometry']): boolean {
  if (!g) return true;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  return polys.some((rings) => {
    let inside = false;
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
    return inside;
  });
}

/** Clear, recent pictures that cover the whole area come first. */
export function rankCandidates(list: Candidate[], today: string): Candidate[] {
  const now = Date.parse(today);
  const cost = (c: Candidate): number => {
    const days = c.date ? Math.max(0, (now - Date.parse(c.date)) / 86_400_000) : 0;
    const span = c.sensor.lookBackMonths * 30 || 1;
    return (c.localCloud ?? c.cloud ?? 0) + (days / span) * 15 + (1 - c.coverage) * 120;
  };
  return [...list].sort((a, b) => cost(a) - cost(b));
}

const tokens = new Map<string, { value: string; until: number }>();

export async function signedHref(href: string, archive: Archive, signal?: AbortSignal): Promise<string> {
  if (!archive.signed) return href;
  const cached = tokens.get(archive.collection);
  if (cached && cached.until > Date.now() + 120_000) return `${href}?${cached.value}`;
  const res = await fetch(`https://planetarycomputer.microsoft.com/api/sas/v1/token/${archive.collection}`, { signal });
  if (!res.ok) throw new PlainError('The image archive would not hand out its files just now. Wait a minute and try again.');
  const json = (await res.json()) as { token: string; 'msft:expiry'?: string };
  tokens.set(archive.collection, { value: json.token, until: Date.parse(json['msft:expiry'] ?? '') || Date.now() + 600_000 });
  return `${href}?${json.token}`;
}

export function itemEpsg(it: StacItem): number | null {
  const code = it.properties['proj:epsg'] ?? String(it.properties['proj:code'] ?? '').replace('EPSG:', '');
  return Number(code) || null;
}

/** Reads the chosen picture over the area, joining tiles where needed. */
export async function loadCandidate(
  c: Candidate,
  area: LngLatBox,
  options: { onto?: Grid; signal?: AbortSignal; onProgress?: (done: number, total: number, what: string) => void } = {},
): Promise<Scene> {
  const { sensor, archive, items } = c;
  const { signal, onProgress } = options;
  const opened = new Map<string, Promise<OpenRaster>>();
  const open = async (href: string): Promise<OpenRaster> => {
    if (!opened.has(href)) opened.set(href, signedHref(href, archive, signal).then((u) => openRaster(u, signal)));
    return opened.get(href)!;
  };
  const entries = Object.entries(archive.assets) as [BandKey, string][];
  const grid = options.onto ?? (await gridFor(c, area, open));

  const files = new Map<string, { key: BandKey; sample: number }[]>();
  for (const [key, asset] of entries) {
    const [name, n] = asset.split('#');
    files.set(name, [...(files.get(name) ?? []), { key, sample: Number(n ?? 0) }]);
  }
  const total = (files.size + (archive.cloudAsset ? 1 : 0)) * items.length;
  let done = 0;
  const tick = (what: string): void => onProgress?.(++done, total, what);
  onProgress?.(0, total, 'Finding the files');

  const data = new Map<BandKey, Float32Array>();
  let cloud: Uint8Array | null = null;
  const jobs: Promise<void>[] = [];
  for (const [asset, wants] of files) {
    jobs.push(
      (async () => {
        const merged = wants.map(() => new Float32Array(grid.width * grid.height).fill(NaN));
        for (const it of items) {
          const r = await open(it.assets[asset].href);
          const got = await readOntoGrid(r, wants.map((w) => w.sample), grid, { smooth: rasterPixelSize(r).x > grid.resX * 1.5 || sensor.id === 'dem', signal });
          const { scale, offset } = calibration(sensor, archive, it);
          got.forEach((g, k) => {
            const m = merged[k];
            for (let i = 0; i < m.length; i++) if (m[i] !== m[i] && g[i] === g[i]) m[i] = g[i] * scale + offset;
          });
          tick(capital(BAND_NAMES[wants[0].key] ?? asset));
        }
        wants.forEach((w, k) => data.set(w.key, merged[k]));
      })(),
    );
  }
  if (archive.cloudAsset) {
    const asset = archive.cloudAsset;
    jobs.push(
      (async () => {
        const mask = new Uint8Array(grid.width * grid.height);
        for (const it of items) {
          if (it.assets[asset]) {
            const [q] = await readOntoGrid(await open(it.assets[asset].href), [0], grid, { categorical: true, signal });
            for (let i = 0; i < mask.length; i++) if (isCloud(sensor.id, q[i])) mask[i] = 1;
          }
          tick('Cloud map');
        }
        cloud = mask;
      })(),
    );
  }
  await Promise.all(jobs);

  const bands: Band[] = entries.map(([key]) => ({ key, label: capital(BAND_NAMES[key] ?? key), data: data.get(key)! }));
  if (sensor.kind === 'radar') {
    for (const b of bands) {
      // Average neighbouring pixels before converting to decibels, to calm radar speckle.
      for (let i = 0; i < b.data.length; i++) if (!(b.data[i] > 0)) b.data[i] = NaN;
      const m = boxMean(b.data, grid.width, grid.height, 1);
      for (let i = 0; i < m.length; i++) b.data[i] = 10 * Math.log10(m[i]);
    }
  }
  if (sensor.kind === 'elevation') addTerrain(bands, grid);
  if (!bands[0].data.some((v) => v === v)) throw new PlainError('This picture turned out to be empty over your area. Try another date.');

  const notes: string[] = [];
  if (c.coverage < 0.97) notes.push(`This picture covers about ${Math.round(c.coverage * 100)}% of your area. The rest stays blank.`);
  return {
    id: c.id,
    title: sensor.name,
    date: c.date,
    sensorId: sensor.id,
    sensorName: sensor.name,
    kind: sensor.kind,
    units: sensor.units,
    grid,
    bands,
    cloud,
    nativeRes: sensor.res,
    credit: sensor.credit((c.date ?? '').slice(0, 4)),
    sources: items.map((i) => `${archive.name}/${archive.collection}/${i.id}`),
    notes,
  };
}

export async function gridFor(c: Candidate, area: LngLatBox, open: (href: string) => Promise<OpenRaster>): Promise<Grid> {
  const first = c.items[0];
  const asset = Object.values(c.archive.assets)[0]!.split('#')[0];
  let epsg = itemEpsg(first);
  let res = c.sensor.res;
  let originX = 0;
  let originY = 0;
  let proj = epsg ? projForEpsg(epsg) : null;
  if (c.sensor.id !== 'dem') {
    // Line pixels up with the archive's own so values are copied, not blended.
    const r = await open(first.assets[asset].href);
    proj = r.proj;
    epsg = r.epsg ?? epsg;
    res = rasterPixelSize(r).x;
    originX = r.affine[2];
    originY = r.affine[5];
  }
  if (!proj || isGeographic(proj)) {
    epsg = utmEpsg(boxCentre(area));
    proj = projForEpsg(epsg)!;
    res = c.sensor.res;
    originX = originY = 0;
  }
  return gridForArea(area, { proj, epsg: epsg ?? undefined, resX: res, resY: res, originX, originY }, MAX_PIXELS);
}

/** Turns stored whole numbers into reflectance. */
export function calibration(sensor: Sensor, archive: Archive, it: Pick<StacItem, 'properties'>): { scale: number; offset: number } {
  if (sensor.id === 'landsat') return { scale: 0.0000275, offset: -0.2 };
  if (sensor.id !== 'sentinel2') return { scale: 1, offset: 0 };
  // ESA added 1,000 to every value from processing baseline 04.00. Earth Search has usually taken it off again
  // and says so in earthsearch:boa_offset_applied, even though its band metadata still lists the offset.
  const baseline = Number(it.properties['s2:processing_baseline'] ?? 0);
  const removed = archive.name === 'Earth Search' && it.properties['earthsearch:boa_offset_applied'] === true;
  return { scale: 0.0001, offset: baseline >= 4 && !removed ? -0.1 : 0 };
}

function isCloud(id: SensorId, q: number): boolean {
  if (id === 'sentinel2') return q === 3 || q === 8 || q === 9 || q === 10;
  // Landsat quality bits: 1 dilated cloud, 2 cirrus, 3 cloud, 4 cloud shadow.
  if (id === 'landsat') return q === q && (q & 0b11110) !== 0;
  return false;
}

/** A coarse grid over the area, for quick looks. */
export function quickGrid(it: StacItem, area: LngLatBox, width: number, height?: number): Grid | null {
  const epsg = itemEpsg(it);
  const proj = epsg ? projForEpsg(epsg) : null;
  if (!proj) return null;
  const { fromLngLat } = converter(proj);
  const [cx, cy] = fromLngLat(...boxCentre(area));
  const [ex] = fromLngLat(area[2], (area[1] + area[3]) / 2);
  const [, ny] = fromLngLat((area[0] + area[2]) / 2, area[3]);
  const res = (Math.abs(ex - cx) * 2 || 2000) / width;
  const rows = height ?? Math.max(1, Math.round((Math.abs(ny - cy) * 2) / res));
  return { proj, epsg: epsg!, left: cx - (res * width) / 2, top: cy + (res * rows) / 2, resX: res, resY: res, width, height: rows };
}

/**
 * Measures cloud over the user's own area. A scene that is 6% cloudy can still be cloudy just where it matters.
 * Pictures that cannot be checked in time keep the scene average.
 */
export async function checkLocalCloud(list: Candidate[], area: LngLatBox, signal?: AbortSignal): Promise<Candidate[]> {
  const inTime = AbortSignal.any([AbortSignal.timeout(8000), ...(signal ? [signal] : [])]);
  return Promise.all(
    list.map(async (c) => {
      const asset = c.archive.cloudAsset;
      const grid = asset ? quickGrid(c.items[0], area, 64) : null;
      if (!asset || !grid || grid.height > 256) return c;
      try {
        const cells = new Float32Array(grid.width * grid.height).fill(NaN);
        for (const it of c.items) {
          if (!it.assets[asset]) continue;
          const [q] = await readOntoGrid(await openRaster(await signedHref(it.assets[asset].href, c.archive, inTime), inTime), [0], grid, { categorical: true, signal: inTime });
          for (let i = 0; i < cells.length; i++) if (cells[i] !== cells[i] && q[i] === q[i]) cells[i] = isCloud(c.sensor.id, q[i]) ? 1 : 0;
        }
        const seen = cells.filter((v) => v === v);
        return seen.length ? { ...c, localCloud: (100 * seen.reduce((a, b) => a + b, 0)) / seen.length } : c;
      } catch {
        return c;
      }
    }),
  );
}

/** A small picture of the user's own area on that date, so that local cloud is easy to see. */
export async function areaThumbnail(c: Candidate, area: LngLatBox, signal?: AbortSignal): Promise<ImageData | null> {
  const asset = c.archive.colourAsset;
  const it = c.items[0];
  if (!asset || !it.assets[asset]) return null;
  const W = 96;
  const H = 72;
  const grid = quickGrid(it, area, W, H);
  if (!grid) return null;
  const layers: Float32Array[][] = [];
  for (const item of c.items.slice(0, 4)) {
    if (!item.assets[asset]) continue;
    const r = await openRaster(await signedHref(item.assets[asset].href, c.archive, signal), signal);
    layers.push(await readOntoGrid(r, [0, 1, 2], grid, { signal }));
  }
  const img = new ImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    const hit = layers.find((l) => l[0][i] === l[0][i]);
    if (!hit) continue;
    for (let k = 0; k < 3; k++) img.data[i * 4 + k] = hit[k][i];
    img.data[i * 4 + 3] = 255;
  }
  return img;
}
