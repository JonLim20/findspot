import { boxCentre, boxesOverlap, coarsen, converter, gridBox, gridForArea, isGeographic, projForEpsg, utmEpsg } from '../core/geo';
import { openRaster, PlainError, rasterPixelSize, readOntoGrid, type OpenRaster } from '../core/raster';
import { BAND_NAMES } from '../core/measures';
import { boxMean } from '../core/stats';
import type { Band, BandKey, Grid, LngLatBox, Scene, SensorKind, Units } from '../core/types';
import { inTurn, MANY_PIXELS, MAX_PIXELS, type Coarser } from './detail';
import { addTerrain, capital, type ReadOptions } from './local';

export type SensorId = 'sentinel2' | 'landsat' | 'landsat7' | 'landsatMss' | 'sentinel1' | 'naip' | 'dem';

export interface Archive {
  name: string;
  /** Who runs it. */
  host: string;
  search: string;
  collection: string;
  /** Asset holding each band. A number after # picks a band inside one file. */
  assets: Partial<Record<BandKey, string>>;
  /** Bands that are read only when an index asks for one. Where the name differs from one satellite of the series to the next, all of them stand here. */
  more?: Partial<Record<BandKey, string[]>>;
  cloudAsset?: string;
  /** Small ready-made colour image inside the archive, for list pictures. */
  colourAsset?: string;
  /** How Planetary Computer should draw a small picture, for archives with no ready-made one. */
  preview?: string;
  /** Planetary Computer files need a short-lived signature, given out freely. */
  signed: boolean;
}

export interface Sensor {
  id: SensorId;
  /** The name specialists use. */
  name: string;
  /** What it is good for, in a few plain words. */
  plain: string;
  tip: string;
  kind: SensorKind;
  units: Units;
  res: number;
  /** Who made the data. */
  provider: string;
  /** First day in the archive, and the last one when the satellite has retired. */
  since: string;
  until?: string;
  /** How often a new picture comes. */
  every: string;
  /** Where in the world it has pictures. Everywhere when left out. */
  within?: { name: string; boxes: LngLatBox[] };
  /** Page that describes the data in full. */
  about: string;
  /** Something a specialist would want to know before choosing it. */
  caution?: string;
  hasCloud: boolean;
  hasDates: boolean;
  /** Stretch of time to list at first. */
  usual: 'year' | 'three' | 'all';
  /** Months over which a newer picture is worth more than an older one, when putting the likeliest first. */
  lookBackMonths: number;
  credit: (year: string) => string;
  archives: Archive[];
  extraQuery?: Record<string, unknown>;
}

const PC = 'https://planetarycomputer.microsoft.com/api/stac/v1/search';
const ES = 'https://earth-search.aws.element84.com/v1/search';

const LANDSAT_BANDS = { blue: 'blue', green: 'green', red: 'red', nir: 'nir08', swir1: 'swir16', swir2: 'swir22' };
/** The heat of the ground. Landsat 8 and 9 have two such bands, of which the first is the reliable one. */
const LANDSAT_HEAT = { heat: ['lwir11', 'lwir'] };
const LANDSAT_PREVIEW = 'assets=red&assets=green&assets=blue&color_formula=gamma+RGB+2.7%2C+saturation+1.5%2C+sigmoidal+RGB+15+0.55';
const LANDSAT_CREDIT = 'Landsat image courtesy of the U.S. Geological Survey';

/** Everything Findspot can read without an account. Facts about each come from the archives' own descriptions. */
export const SENSORS: Sensor[] = [
  {
    id: 'sentinel2',
    name: 'Sentinel-2 L2A',
    plain: 'Colour and infrared, the best all-rounder',
    tip: 'European satellites. Surface reflectance in visible, red edge, near-infrared and shortwave infrared light. In the original, the red edge and the two shortwave infrared bands are 20 m, and coastal blue is 60 m.',
    kind: 'optical',
    units: 'reflectance',
    res: 10,
    provider: 'ESA Copernicus',
    since: '2015-06-27',
    every: 'every few days',
    about: 'https://planetarycomputer.microsoft.com/dataset/sentinel-2-l2a',
    hasCloud: true,
    hasDates: true,
    usual: 'year',
    lookBackMonths: 12,
    credit: (y) => `Contains modified Copernicus Sentinel data ${y}`,
    archives: [
      {
        name: 'Earth Search',
        host: 'Element 84, on Amazon',
        search: ES,
        collection: 'sentinel-2-l2a',
        assets: { coastal: 'coastal', blue: 'blue', green: 'green', red: 'red', rededge: 'rededge1', nir: 'nir', swir1: 'swir16', swir2: 'swir22' },
        more: { rededge2: ['rededge2'], rededge3: ['rededge3'], nirNarrow: ['nir08'] },
        cloudAsset: 'scl',
        colourAsset: 'visual',
        signed: false,
      },
      {
        name: 'Planetary Computer',
        host: 'Microsoft',
        search: PC,
        collection: 'sentinel-2-l2a',
        assets: { coastal: 'B01', blue: 'B02', green: 'B03', red: 'B04', rededge: 'B05', nir: 'B08', swir1: 'B11', swir2: 'B12' },
        more: { rededge2: ['B06'], rededge3: ['B07'], nirNarrow: ['B8A'] },
        cloudAsset: 'SCL',
        colourAsset: 'visual',
        signed: true,
      },
    ],
  },
  {
    id: 'landsat',
    name: 'Landsat 4, 5, 8 and 9',
    plain: 'Four decades of colour and infrared',
    tip: 'American satellites. Surface reflectance made to be comparable across the years, so it suits slow change.',
    kind: 'optical',
    units: 'reflectance',
    res: 30,
    provider: 'NASA and USGS',
    since: '1982-08-22',
    every: 'every 8 to 16 days',
    about: 'https://planetarycomputer.microsoft.com/dataset/landsat-c2-l2',
    caution: 'None of these was working from late 2011 to early 2013. Landsat 7 fills that gap.',
    hasCloud: true,
    hasDates: true,
    usual: 'three',
    lookBackMonths: 24,
    credit: () => LANDSAT_CREDIT,
    archives: [{ name: 'Planetary Computer', host: 'Microsoft', search: PC, collection: 'landsat-c2-l2', assets: LANDSAT_BANDS, more: LANDSAT_HEAT, cloudAsset: 'qa_pixel', preview: LANDSAT_PREVIEW, signed: true }],
    extraQuery: { platform: { in: ['landsat-4', 'landsat-5', 'landsat-8', 'landsat-9'] } },
  },
  {
    id: 'landsat7',
    name: 'Landsat 7',
    plain: 'Whole pictures from 1999 to 2003, striped after',
    tip: 'The same bands and detail as the other Landsats, kept apart because of its gaps.',
    kind: 'optical',
    units: 'reflectance',
    res: 30,
    provider: 'NASA and USGS',
    since: '1999-07-01',
    until: '2024-01-19',
    every: 'every 16 days',
    about: 'https://planetarycomputer.microsoft.com/dataset/landsat-c2-l2',
    caution: 'A part failed on 31 May 2003. Later pictures have empty stripes across about a fifth of the scene, which upset Group, Teach and Shapes.',
    hasCloud: true,
    hasDates: true,
    usual: 'all',
    lookBackMonths: 330,
    credit: () => LANDSAT_CREDIT,
    archives: [{ name: 'Planetary Computer', host: 'Microsoft', search: PC, collection: 'landsat-c2-l2', assets: LANDSAT_BANDS, more: LANDSAT_HEAT, cloudAsset: 'qa_pixel', preview: LANDSAT_PREVIEW, signed: true }],
    extraQuery: { platform: { in: ['landsat-7'] } },
  },
  {
    id: 'landsatMss',
    name: 'Landsat 1 to 5 MSS',
    plain: 'The oldest colour satellite pictures',
    tip: 'Green, red and near-infrared only, from the first Landsat scanner. Useful for land as it was before later building, clearance or irrigation.',
    kind: 'optical',
    units: 'raw',
    res: 60,
    provider: 'NASA and USGS',
    since: '1972-07-25',
    until: '2013-01-07',
    every: 'a few a year in most places',
    about: 'https://planetarycomputer.microsoft.com/dataset/landsat-c2-l1',
    caution: 'Brightness is not corrected for the air or the sun, and a scene marked Tier 2 can sit a kilometre or more out of place. Check it against the map before you measure or compare.',
    hasCloud: true,
    hasDates: true,
    usual: 'all',
    lookBackMonths: 660,
    credit: () => LANDSAT_CREDIT,
    archives: [
      {
        name: 'Planetary Computer',
        host: 'Microsoft',
        search: PC,
        collection: 'landsat-c2-l1',
        assets: { green: 'green', red: 'red', nir: 'nir08', nir2: 'nir09' },
        cloudAsset: 'qa_pixel',
        preview: 'assets=nir08&assets=red&assets=green&color_formula=gamma+RGB+2.6%2C+saturation+1.0%2C+sigmoidal+RGB+14+0.5',
        signed: true,
      },
    ],
  },
  {
    id: 'naip',
    name: 'NAIP aerial photos',
    plain: 'Sharp enough for small features',
    tip: 'Aerial photos in red, green, blue and near-infrared, at 30 cm to 1 m.',
    kind: 'optical',
    units: 'raw',
    res: 1,
    provider: 'US Department of Agriculture',
    since: '2010-01-01',
    every: 'every 2 to 3 years',
    within: { name: 'United States only', boxes: [[-124.784, 24.744, -66.951, 49.346], [-156.003, 19.059, -154.809, 20.127], [-67.316, 17.871, -65.596, 18.565], [-64.94, 17.622, -64.56, 17.814]] },
    about: 'https://planetarycomputer.microsoft.com/dataset/naip',
    hasCloud: false,
    hasDates: true,
    usual: 'all',
    lookBackMonths: 204,
    credit: () => 'USDA National Agriculture Imagery Program',
    archives: [{ name: 'Planetary Computer', host: 'Microsoft', search: PC, collection: 'naip', assets: { red: 'image#0', green: 'image#1', blue: 'image#2', nir: 'image#3' }, preview: 'assets=image&asset_bidx=image%7C1%2C2%2C3', signed: true }],
  },
  {
    id: 'sentinel1',
    name: 'Sentinel-1 RTC',
    plain: 'Radar that sees through cloud, day or night',
    tip: 'C-band radar in two polarisations, VV and VH, corrected for slopes. It shows roughness, structure and wetness, not colour.',
    kind: 'radar',
    units: 'decibels',
    res: 10,
    provider: 'ESA Copernicus, processed by Catalyst',
    since: '2014-10-10',
    every: 'every 6 to 12 days',
    about: 'https://planetarycomputer.microsoft.com/dataset/sentinel-1-rtc',
    hasCloud: false,
    hasDates: true,
    usual: 'year',
    lookBackMonths: 6,
    credit: (y) => `Contains modified Copernicus Sentinel data ${y}`,
    archives: [
      {
        name: 'Planetary Computer',
        host: 'Microsoft',
        search: PC,
        collection: 'sentinel-1-rtc',
        assets: { vv: 'vv', vh: 'vh' },
        preview: 'assets=vv&assets=vh&expression=vv_b1%3Bvh_b1%3Bvv_b1&asset_as_band=false&rescale=0%2C0.4&rescale=0%2C0.1&rescale=0%2C0.4',
        signed: true,
      },
    ],
  },
  {
    id: 'dem',
    name: 'Copernicus DEM GLO-30',
    plain: 'Heights, slopes and shaded relief',
    tip: 'One height every 30 m for the whole world, measured by radar satellites from 2011 to 2015. Heights include treetops and roofs.',
    kind: 'elevation',
    units: 'metres',
    res: 30,
    provider: 'ESA Copernicus, from DLR and Airbus',
    since: '',
    every: 'one edition',
    about: 'https://planetarycomputer.microsoft.com/dataset/cop-dem-glo-30',
    caution: 'Heights are of whatever the radar met first, so forest looks like raised ground.',
    hasCloud: false,
    hasDates: false,
    usual: 'all',
    lookBackMonths: 0,
    credit: () => '© DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA',
    archives: [{ name: 'Planetary Computer', host: 'Microsoft', search: PC, collection: 'cop-dem-glo-30', assets: { height: 'data' }, signed: true }],
  },
];

export const sensorById = (id: string): Sensor => SENSORS.find((s) => s.id === id)!;

/** The bands Findspot reads from a source, in words. */
export const bandNames = (sensor: Sensor): string[] => (Object.keys(sensor.archives[0].assets) as BandKey[]).map((k) => BAND_NAMES[k] ?? k);

/** "2015 to now", or "1999 to 2024" for a satellite that has retired. */
export const yearsOf = (sensor: Sensor): string => (sensor.since ? `${sensor.since.slice(0, 4)} to ${sensor.until?.slice(0, 4) ?? 'now'}` : 'No dates');

/** False when the source has nothing anywhere near this area. */
export const reaches = (sensor: Sensor, area: LngLatBox): boolean => !sensor.within || sensor.within.boxes.some((b) => boxesOverlap(b, area));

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
  onFound?: (scenes: number) => void,
): Promise<{ found: Candidate[]; archive: string }> {
  let failure: unknown = null;
  for (const archive of sensor.archives) {
    try {
      const items = await stacSearch(sensor, archive, area, from, to, signal, onFound);
      return { found: rankCandidates(groupItems(items, sensor, archive, area), to), archive: archive.name };
    } catch (e) {
      if (signal?.aborted) throw e;
      failure = e;
    }
  }
  console.warn('Image search failed', failure);
  throw new PlainError('The image archive is not answering at the moment. Wait a minute and try again, or open an image from your computer.');
}

/** Most scenes to list from one search. The whole Sentinel-2 record of one place is about half of this. */
const MOST_SCENES = 2000;
const PAGE = 200;

/** How long an archive may take over one page, in milliseconds, before the next archive is asked. They usually need 1 to 5 seconds. */
const PATIENCE = 30_000;

/** Asks an archive for one page. One that does not answer counts as one that is down. */
async function ask(a: Archive, body: Record<string, unknown>, signal?: AbortSignal): Promise<StacPage> {
  const late = new AbortController();
  const timer = setTimeout(() => late.abort(new Error(`${a.name} did not answer`)), PATIENCE);
  try {
    const res = await fetch(a.search, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, late.signal]) : late.signal });
    if (!res.ok) throw new Error(`${a.name} answered ${res.status}`);
    return (await res.json()) as StacPage;
  } finally {
    clearTimeout(timer);
  }
}

interface StacPage {
  features?: StacItem[];
  links?: { rel: string; body?: Record<string, unknown> }[];
}

async function stacSearch(sensor: Sensor, a: Archive, area: LngLatBox, from: string, to: string, signal?: AbortSignal, onFound?: (scenes: number) => void): Promise<StacItem[]> {
  const wanted = [...new Set(Object.values(a.assets).map((x) => x!.split('#')[0])), a.cloudAsset, a.colourAsset].filter(Boolean);
  // A picture without these is still a good one.
  const welcome = Object.values(a.more ?? {}).flat();
  let body: Record<string, unknown> = {
    collections: [a.collection],
    bbox: area,
    limit: PAGE,
    fields: {
      include: [
        'id', 'geometry', 'properties.datetime', 'properties.platform', 'properties.eo:cloud_cover', 'properties.proj:epsg', 'properties.proj:code',
        'properties.grid:code', 'properties.s2:mgrs_tile', 'properties.s2:processing_baseline', 'properties.earthsearch:boa_offset_applied',
        'properties.sat:orbit_state', 'properties.sat:relative_orbit', 'properties.landsat:wrs_path', 'properties.landsat:wrs_row', 'properties.landsat:collection_category', 'properties.updated', 'properties.gsd',
        ...[...wanted, ...welcome].map((x) => `assets.${x}`),
      ],
      exclude: ['links'],
    },
  };
  if (sensor.hasDates) {
    body.datetime = `${from}T00:00:00Z/${to}T23:59:59Z`;
    body.sortby = [{ field: 'properties.datetime', direction: 'desc' }];
  }
  if (sensor.extraQuery) body.query = sensor.extraQuery;
  const found: StacItem[] = [];
  while (found.length < MOST_SCENES) {
    const json = await ask(a, body, signal);
    const page = json.features ?? [];
    found.push(...page);
    onFound?.(found.length);
    // Each archive names its own bookmark for the next page, so pass on whatever it gives.
    const next = json.links?.find((l) => l.rel === 'next')?.body;
    if (!next || page.length < PAGE) break;
    body = { ...body, ...next };
  }
  // A few Sentinel-2 scenes point to files that a browser cannot open. Nearly all of them have a second copy that it can.
  const readable = (f: StacItem, w: string): boolean => f.assets?.[w]?.href.startsWith('https:') ?? false;
  return found.filter((f) => wanted.every((w) => w === a.colourAsset || w === a.cloudAsset || readable(f, w as string)));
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

/**
 * What is read of each tile of a picture, as boxes: a later tile is read only where the ones before it left a gap.
 * This foretells what joinTiles will do, from the outlines of the tiles alone.
 */
export function partsRead(items: StacItem[], area: LngLatBox): LngLatBox[] {
  const N = 24;
  const [w, s, e, n] = area;
  const at = (i: number, j: number): [number, number] => [w + ((i + 0.5) / N) * (e - w), s + ((j + 0.5) / N) * (n - s)];
  const boxOf = (cells: number[]): LngLatBox => {
    const [x, y] = [cells.map((c) => c % N), cells.map((c) => Math.floor(c / N))];
    return [w + (Math.min(...x) / N) * (e - w), s + (Math.min(...y) / N) * (n - s), w + ((Math.max(...x) + 1) / N) * (e - w), s + ((Math.max(...y) + 1) / N) * (n - s)];
  };
  let gap = Array.from({ length: N * N }, (_, c) => c);
  const parts: LngLatBox[] = [];
  for (const it of [...items].sort((a, b) => coverageOf([b], area) - coverageOf([a], area))) {
    if (!gap.length) break;
    const [gw, gs, ge, gn] = boxOf(gap);
    const shown = Array.from({ length: N * N }, (_, c) => c).filter((c) => {
      const p = at(c % N, Math.floor(c / N));
      return p[0] > gw && p[0] < ge && p[1] > gs && p[1] < gn && insideGeometry(p, it.geometry);
    });
    if (!shown.length) continue;
    parts.push(boxOf(shown));
    const seen = new Set(shown);
    gap = gap.filter((c) => !seen.has(c));
  }
  return parts.length ? parts : [area];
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

export type SortBy = 'best' | 'newest' | 'oldest' | 'clearest';

/** Cloud over the area itself when that has been checked, and over the whole scene until then. */
export const cloudOf = (c: Candidate): number | null => c.localCloud ?? c.cloud;

/** The part of a search the user asked to see, in the order they asked for. "best" keeps the order it came in. */
export function narrow(list: Candidate[], by: { months: number[]; maxCloud: number; sort: SortBy }): Candidate[] {
  const kept = list.filter((c) => (!by.months.length || !c.date || by.months.includes(Number(c.date.slice(5, 7)))) && (by.maxCloud >= 100 || (cloudOf(c) ?? 0) <= by.maxCloud));
  const byDate = (a: Candidate, b: Candidate): number => (a.date ?? '').localeCompare(b.date ?? '');
  if (by.sort === 'newest') kept.sort((a, b) => byDate(b, a));
  if (by.sort === 'oldest') kept.sort(byDate);
  if (by.sort === 'clearest') kept.sort((a, b) => (cloudOf(a) ?? 0) - (cloudOf(b) ?? 0));
  return kept;
}

/** For each month, how many pictures there are and how many of those are mostly clear. */
export function clearByMonth(list: Candidate[]): { all: number; clear: number }[] {
  const months = Array.from({ length: 12 }, () => ({ all: 0, clear: 0 }));
  for (const c of list) {
    if (!c.date) continue;
    const m = months[Number(c.date.slice(5, 7)) - 1];
    m.all++;
    if ((c.cloud ?? 0) < 20) m.clear++;
  }
  return months;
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

export function itemEpsg(it: Pick<StacItem, 'properties'>): number | null {
  const code = it.properties['proj:epsg'] ?? String(it.properties['proj:code'] ?? '').replace('EPSG:', '');
  return Number(code) || null;
}

/** The tile that shows most of the area comes first, and one in the grid's own projection before one that is not. */
function tilesFor(c: Candidate, grid: Grid): StacItem[] {
  const box = gridBox(grid);
  const rank = c.items.map((it) => ({ it, covers: coverageOf([it], box), same: itemEpsg(it) === grid.epsg }));
  return rank.sort((a, b) => b.covers - a.covers || Number(b.same) - Number(a.same)).map((r) => r.it);
}

/** The smallest part of a grid that holds every pixel without a value. Null when there is none. */
export function gapIn(values: Float32Array, { width, height }: Pick<Grid, 'width' | 'height'>): { left: number; top: number; width: number; height: number } | null {
  let [left, right, top, bottom] = [width, -1, height, -1];
  for (let y = 0; y < height; y++) {
    const start = y * width;
    let first = 0;
    while (first < width && values[start + first] === values[start + first]) first++;
    if (first === width) continue;
    let last = width - 1;
    while (values[start + last] === values[start + last]) last--;
    left = Math.min(left, first);
    right = Math.max(right, last);
    top = Math.min(top, y);
    bottom = y;
  }
  return right < 0 ? null : { left, top, width: right - left + 1, height: bottom - top + 1 };
}

/**
 * Reads some bands of one file onto a grid from every tile that the satellite's pass was cut into. Neighbouring tiles
 * overlap, so a later one is read only where the ones before it left a gap. Values come out in their own units.
 */
export async function joinTiles(
  c: Candidate,
  asset: string,
  samples: number[],
  grid: Grid,
  open: (href: string) => Promise<OpenRaster>,
  { categorical, signal, onProgress }: { categorical?: boolean; signal?: AbortSignal; onProgress?: (share: number) => void } = {},
): Promise<Float32Array[]> {
  let joined: Float32Array[] | null = null;
  const tiles = tilesFor(c, grid).filter((it) => it.assets[asset]);
  for (const [n, it] of tiles.entries()) {
    const gap = joined ? gapIn(joined[0], grid) : { left: 0, top: 0, width: grid.width, height: grid.height };
    if (!gap) break;
    const part: Grid = joined ? { ...grid, left: grid.left + gap.left * grid.resX, top: grid.top - gap.top * grid.resY, width: gap.width, height: gap.height } : grid;
    const r = await open(it.assets[asset].href);
    const got = await readOntoGrid(r, samples, part, { categorical, smooth: !categorical && (rasterPixelSize(r).x > grid.resX * 1.5 || c.sensor.id === 'dem'), signal, onProgress: (p) => onProgress?.((n + p) / tiles.length) });
    const { scale, offset } = categorical ? { scale: 1, offset: 0 } : calibration(c.sensor, c.archive, it, asset);
    // A cloud map says in its own code where it has nothing.
    if (categorical) for (const g of got) for (let i = 0; i < g.length; i++) if (hasNoCode(asset, g[i])) g[i] = NaN;
    if (scale !== 1 || offset !== 0) for (const g of got) for (let i = 0; i < g.length; i++) g[i] = g[i] * scale + offset;
    if (!joined) {
      joined = got;
      continue;
    }
    got.forEach((g, k) => {
      const all = joined![k];
      for (let y = 0, i = 0; y < gap.height; y++) {
        for (let x = 0, o = (gap.top + y) * grid.width + gap.left; x < gap.width; x++, i++, o++) if (all[o] !== all[o]) all[o] = g[i];
      }
    });
  }
  onProgress?.(1);
  return joined ?? samples.map(() => new Float32Array(grid.width * grid.height).fill(NaN));
}

/** The file that holds a band of a picture, for the bands that are read with every picture as well as for those read later. */
export function fileOf(c: Candidate, key: BandKey): string | undefined {
  const { assets, more } = c.archive;
  return assets[key] ?? more?.[key]?.find((asset) => c.items.some((it) => it.assets[asset]));
}

/** Reads the chosen picture over the area, joining tiles where needed. "coarser" makes its pixels that many times larger. */
export async function loadCandidate(
  c: Candidate,
  area: LngLatBox,
  options: Omit<ReadOptions, 'cache'> & { coarser?: Coarser; /** Reads these bands and nothing else. */ only?: BandKey[]; onProgress?: (share: number, what: string) => void } = {},
): Promise<Scene> {
  const { sensor, archive, items } = c;
  const { signal, onProgress } = options;
  onProgress?.(0, 'Finding the files');
  const opened = new Map<string, Promise<OpenRaster>>();
  const open = async (href: string): Promise<OpenRaster> => {
    if (!opened.has(href)) opened.set(href, signedHref(href, archive, signal).then((u) => openRaster(u, signal)));
    return opened.get(href)!;
  };
  const { only } = options;
  const entries = only ? only.flatMap((k): [BandKey, string][] => { const asset = fileOf(c, k); return asset ? [[k, asset]] : []; }) : (Object.entries(archive.assets) as [BandKey, string][]);
  const cloudAsset = only ? undefined : archive.cloudAsset;
  if (!entries.length) throw new PlainError('This picture came without that band.');
  const grid = options.onto ?? coarsen(await gridFor(c, area, open), options.coarser ?? 1);

  const files = new Map<string, { key: BandKey; sample: number }[]>();
  for (const [key, asset] of entries) {
    const [name, n] = asset.split('#');
    files.set(name, [...(files.get(name) ?? []), { key, sample: Number(n ?? 0) }]);
  }
  // How far each file has come, from 0 to 1.
  const shares = new Array<number>(files.size + (cloudAsset ? 1 : 0)).fill(0);
  const teller = (n: number, what: string) => (p: number): void => {
    shares[n] = p;
    onProgress?.(shares.reduce((a, b) => a + b, 0) / shares.length, what);
  };

  const data = new Map<BandKey, Float32Array>();
  let cloud: Uint8Array | null = null;
  const jobs = [...files].map(([asset, wants], n) => async (): Promise<void> => {
    const got = await joinTiles(c, asset, wants.map((w) => w.sample), grid, open, { signal, onProgress: teller(n, capital(BAND_NAMES[wants[0].key] ?? asset)) });
    wants.forEach((w, k) => data.set(w.key, got[k]));
  });
  if (cloudAsset) {
    const asset = cloudAsset;
    jobs.push(async () => {
      const [codes] = await joinTiles(c, asset, [0], grid, open, { categorical: true, signal, onProgress: teller(files.size, 'Cloud map') });
      cloud = Uint8Array.from(codes, (q) => (isCloud(sensor.id, q) ? 1 : 0));
    });
  }
  // All files at once is quickest. Over a large area, the pieces on their way would fill the memory.
  await inTurn(grid.width * grid.height > MANY_PIXELS ? 3 : jobs.length, jobs, (job) => job());

  const bands: Band[] = entries.map(([key]) => ({ key, label: capital(BAND_NAMES[key] ?? key), data: data.get(key)! }));
  if (sensor.kind === 'radar') {
    for (const b of bands) {
      // Average neighbouring pixels before converting to decibels, to calm radar speckle.
      for (let i = 0; i < b.data.length; i++) if (!(b.data[i] > 0)) b.data[i] = NaN;
      const m = boxMean(b.data, grid.width, grid.height, 1);
      for (let i = 0; i < m.length; i++) b.data[i] = 10 * Math.log10(m[i]);
    }
  }
  if (sensor.kind === 'elevation' && !options.slice) addTerrain(bands, grid);
  if (!options.slice && !bands[0].data.some((v) => v === v)) throw new PlainError('This picture turned out to be empty over your area. Try another date.');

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
    canRead: Object.keys(archive.more ?? {}).filter((k) => fileOf(c, k as BandKey)) as BandKey[],
  };
}

/** Pixel size of the sharpest of these pictures in metres. Aerial photos have become sharper over the years, and satellites stay the same. */
export function finestOf(sensor: Sensor, candidates: Candidate[]): number {
  const sizes = sensor.id === 'naip' ? candidates.map((c) => Number(c.items[0].properties.gsd)).filter((x) => x > 0) : [];
  return sizes.length ? Math.min(...sizes) : sensor.res;
}

export async function gridFor(c: Candidate, area: LngLatBox, open: (href: string) => Promise<OpenRaster>, most = MAX_PIXELS): Promise<Grid> {
  const first = c.items[0];
  // Red is as sharp as an image gets. The first band need not be: Sentinel-2 begins with coastal blue, at 60 m.
  const asset = (c.archive.assets.red ?? Object.values(c.archive.assets)[0]!).split('#')[0];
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
  return gridForArea(area, { proj, epsg: epsg ?? undefined, resX: res, resY: res, originX, originY }, most);
}

/** Turns stored whole numbers into reflectance, or into kelvin for the heat of the ground. */
export function calibration(sensor: Sensor, archive: Archive, it: Pick<StacItem, 'properties'>, asset = ''): { scale: number; offset: number } {
  if (LANDSAT_HEAT.heat.includes(asset)) return { scale: 0.00341802, offset: 149 };
  if (sensor.id === 'landsat' || sensor.id === 'landsat7') return { scale: 0.0000275, offset: -0.2 };
  if (sensor.id !== 'sentinel2') return { scale: 1, offset: 0 };
  // ESA added 1,000 to every value from processing baseline 04.00. Earth Search has usually taken it off again
  // and says so in earthsearch:boa_offset_applied, even though its band metadata still lists the offset.
  const baseline = Number(it.properties['s2:processing_baseline'] ?? 0);
  const removed = archive.name === 'Earth Search' && it.properties['earthsearch:boa_offset_applied'] === true;
  return { scale: 0.0001, offset: baseline >= 4 && !removed ? -0.1 : 0 };
}

/** Sentinel-2 writes 0 where it has no data, and Landsat sets the first bit. */
const hasNoCode = (cloudAsset: string, q: number): boolean => (cloudAsset.toLowerCase() === 'scl' ? q === 0 : (q & 1) === 1);

function isCloud(id: SensorId, q: number): boolean {
  if (id === 'sentinel2') return q === 3 || q === 8 || q === 9 || q === 10;
  // Landsat quality bits: 1 dilated cloud, 2 cirrus, 3 cloud, 4 cloud shadow.
  if (id === 'landsat' || id === 'landsat7' || id === 'landsatMss') return q === q && (q & 0b11110) !== 0;
  return false;
}

/** A coarse grid over the area, for quick looks. */
export function quickGrid(it: Pick<StacItem, 'properties'>, area: LngLatBox, width: number, height?: number): Grid | null {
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

/** Address of a small picture of the user's own area, drawn by the archive. Null when it cannot draw one. */
export function previewUrl(c: Candidate, area: LngLatBox): string | null {
  // One scene is enough here. Its neighbours would only fill the edges.
  const it = c.items[0];
  if (!c.archive.preview || !it) return null;
  return `https://planetarycomputer.microsoft.com/api/data/v1/item/bbox/${area.map((v) => v.toFixed(5)).join()}/192x144.png?collection=${c.archive.collection}&item=${encodeURIComponent(it.id)}&${c.archive.preview}`;
}

/** Which satellite took it and where it sits in that satellite's own numbering, for people who need to cite it. */
export function sceneFacts(c: Candidate): string[] {
  const p = c.items[0].properties;
  const platform = typeof p.platform === 'string' ? capital(p.platform.toLowerCase()).replace('Landsat-', 'Landsat ').replace('Tandem-x', 'TanDEM-X').replace(/\d[a-d]$/, (x) => x.toUpperCase()) : null;
  const tiles = c.items.map((it) => it.properties['s2:mgrs_tile'] ?? String(it.properties['grid:code'] ?? '').replace('MGRS-', '')).filter(Boolean);
  const path = p['landsat:wrs_path'] ? `path ${Number(p['landsat:wrs_path'])}, row ${c.items.map((it) => Number(it.properties['landsat:wrs_row'])).join(' and ')}` : null;
  const orbit = p['sat:orbit_state'] ? `${p['sat:orbit_state']} orbit ${p['sat:relative_orbit'] ?? ''}`.trim() : null;
  // Tier 2 means that the scene could not be matched to the ground closely enough to line up with the rest.
  const tier = c.items.some((it) => it.properties['landsat:collection_category'] === 'T2') ? 'Tier 2' : null;
  return [platform, tiles.length ? `tile ${[...new Set(tiles)].join(' and ')}` : null, path, tier, c.sensor.kind === 'radar' ? orbit : null].filter((x): x is string => Boolean(x));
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
  return isBurntOut(img.data) ? ((await brightThumbnail(c, grid, signal).catch(() => null)) ?? img) : img;
}

/**
 * Whether much of a ready-made picture is bright ground that has lost its colour. ESA's pictures turn full white from a
 * reflectance of about 0.36, and desert is brighter. Cloud is as white in blue as in red, and does not count.
 */
export function isBurntOut(pixels: Uint8ClampedArray): boolean {
  let seen = 0;
  let burnt = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3]) continue;
    seen++;
    if (pixels[i] === 255 && pixels[i + 2] < 235) burnt++;
  }
  return burnt > seen * 0.1;
}

/** The reflectance that is drawn as full white over bright ground. The same for every date, so that the dates can be compared. */
const BRIGHT_WHITE = 0.62;

/** The same small picture from the bands themselves, with room for the brightness of desert. */
async function brightThumbnail(c: Candidate, grid: Grid, signal?: AbortSignal): Promise<ImageData | null> {
  const names = (['red', 'green', 'blue'] as const).map((k) => c.archive.assets[k]);
  if (c.sensor.units !== 'reflectance' || names.some((n) => !n || n.includes('#'))) return null;
  const img = new ImageData(grid.width, grid.height);
  for (const it of c.items.slice(0, 4)) {
    if (names.some((n) => !it.assets[n!])) continue;
    const bands = await Promise.all(
      names.map(async (n) => {
        const [stored] = await readOntoGrid(await openRaster(await signedHref(it.assets[n!].href, c.archive, signal), signal), [0], grid, { signal });
        const { scale, offset } = calibration(c.sensor, c.archive, it);
        return stored.map((v) => v * scale + offset);
      }),
    );
    for (let i = 0; i < grid.width * grid.height; i++) {
      if (img.data[i * 4 + 3] || !(bands[0][i] === bands[0][i])) continue;
      for (let k = 0; k < 3; k++) img.data[i * 4 + k] = (255 * bands[k][i]) / BRIGHT_WHITE;
      img.data[i * 4 + 3] = 255;
    }
  }
  return img;
}
