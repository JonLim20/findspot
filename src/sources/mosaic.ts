import { BAND_NAMES } from '../core/measures';
import { COVER, coverBits, EMPTY, inStack, type BlendId, type Cover } from '../core/composite';
import { tooCoarse } from '../core/bandsets';
import { sayShare } from '../core/describe';
import { boxCentre, boxSizeKm, coarsen, pixelSizeM, utmEpsg } from '../core/geo';
import { openRaster, PlainError, type OpenRaster } from '../core/raster';
import type { Band, BandKey, Grid, LngLatBox, Scene } from '../core/types';
import type { BlendInput, BlendOutput } from '../worker/blend';
import { fileOf, gridFor, joinTiles, partsRead, quickGrid, signedHref, type Archive, type Candidate, type Sensor } from './catalogue';
import { inTurn, MAX_PIXELS, stepFor, type Coarser } from './detail';
import { capital } from './local';

export interface MosaicSettings {
  blend: BlendId;
  /** Which kinds of cover to leave out. */
  remove: Cover;
  /** Metres to add around cloud and shadow. */
  margin: number;
  /** Keep small spots that the satellite calls cloud, which are often bright roofs. */
  keepSpecks: boolean;
  /** Compare dates with each other to find cloud the satellite missed. */
  findMissed: boolean;
  /** Places with fewer clear dates than this are hidden. */
  fewest: number;
  /** 1 reads full detail, 2 half and 4 a quarter. */
  coarser: Coarser;
}

/** A picture with a coarse map of what covers the area, enough to choose dates by. */
export interface Glance {
  candidate: Candidate;
  /** Null when the picture has no cloud map, or when it could not be read. */
  cover: Uint8Array | null;
}

/** What the archive's own quality layer says about one pixel. */
export function coverOf(cloudAsset: string, q: number): number {
  if (q !== q) return COVER.outside;
  if (cloudAsset.toLowerCase() === 'scl') {
    // Sentinel-2 scene classification: 0 no data, 1 faulty, 3 shadow, 8 and 9 cloud, 10 thin cirrus, 11 snow.
    if (q === 0) return COVER.outside;
    if (q === 1) return COVER.faulty;
    if (q === 3) return COVER.shadow;
    if (q === 8 || q === 9) return COVER.cloud;
    if (q === 10) return COVER.thin;
    return q === 11 ? COVER.snow : COVER.clear;
  }
  // Landsat quality bits: 0 fill, 1 near cloud, 2 cirrus, 3 cloud, 4 shadow, 5 snow.
  if (q & 1) return COVER.outside;
  return (q & 0b1010 ? COVER.cloud : 0) | (q & 0b100 ? COVER.thin : 0) | (q & 0b10000 ? COVER.shadow : 0) | (q & 0b100000 ? COVER.snow : 0);
}

const GLANCE_WIDTH = 64;

/** Reads the cloud map of every picture coarsely, a few at a time, and hands each over as it arrives. */
export async function glanceAt(list: Candidate[], area: LngLatBox, each: (g: Glance) => void, signal?: AbortSignal): Promise<void> {
  // One grid for the area, whichever pictures come first, so that all the maps line up.
  const grid = quickGrid({ properties: { 'proj:epsg': utmEpsg(boxCentre(area)) } }, area, GLANCE_WIDTH);
  await inTurn(12, list, async (candidate) => {
    const asset = candidate.archive.cloudAsset;
    if (!asset || !grid || grid.height > 512) return each({ candidate, cover: null });
    try {
      const inTime = AbortSignal.any([AbortSignal.timeout(20_000), ...(signal ? [signal] : [])]);
      each({ candidate, cover: await readCover(candidate, grid, async (href) => openRaster(await signedHref(href, candidate.archive, inTime), inTime), inTime) });
    } catch (e) {
      if (signal?.aborted) throw e;
      each({ candidate, cover: null });
    }
  });
}

async function readCover(c: Candidate, grid: Grid, open: (href: string) => Promise<OpenRaster>, signal?: AbortSignal): Promise<Uint8Array> {
  const asset = c.archive.cloudAsset!;
  const [codes] = await joinTiles(c, asset, [0], grid, open, { categorical: true, signal });
  return Uint8Array.from(codes, (q) => coverOf(asset, q));
}

export interface Judged extends Glance {
  /** Share of the pictured part of the area under cover the user wants removed, 0 to 100. */
  cloudy: number;
  /** Share of the whole area that this picture shows clearly, 0 to 1. */
  clear: number;
}

export function judge(g: Glance, remove: Cover): Judged {
  if (!g.cover) {
    const cloudy = g.candidate.localCloud ?? g.candidate.cloud ?? 0;
    return { ...g, cloudy, clear: g.candidate.coverage * (1 - cloudy / 100) };
  }
  const bits = coverBits(remove) & ~COVER.outside;
  let seen = 0;
  let bad = 0;
  for (const c of g.cover) {
    if (c & COVER.outside) continue;
    seen++;
    if (c & bits) bad++;
  }
  return { ...g, cloudy: seen ? (100 * bad) / seen : 100, clear: (seen - bad) / g.cover.length };
}

export type PickId = 'spread' | 'clearest' | 'newest';

export interface Choosing {
  /** Skip a picture when more than this share of the area is covered, 0 to 100. */
  maxCloud: number;
  /** Months to use, 1 to 12, or null for every month. */
  months: ReadonlySet<number> | null;
  most: number;
  pick: PickId;
  /** Radar pictures taken from the east and from the west do not match, so one direction is used. */
  pass?: string | null;
  /** Dates the user switched on or off by hand. */
  byHand: ReadonlyMap<string, boolean>;
}

/** Direction the satellite was flying in, for radar. */
export const passOf = (c: Candidate): string | null => (c.items[0]?.properties['sat:orbit_state'] as string | undefined) ?? null;

/** Splits the pictures into those that pass the filters and, of those, the ones to use. */
export function choosePictures(list: Judged[], o: Choosing): { chosen: Judged[]; passed: Judged[] } {
  const passed = list.filter((g) => {
    const c = g.candidate;
    const month = Number(c.date?.slice(5, 7));
    return g.clear > 0.01 && g.cloudy <= o.maxCloud && (!month || !o.months || o.months.has(month)) && (!o.pass || passOf(c) === o.pass);
  });
  const forced = list.filter((g) => o.byHand.get(g.candidate.id) === true);
  const open = passed.filter((g) => !o.byHand.has(g.candidate.id));
  const room = Math.max(0, o.most - forced.length);
  const chosen = [...forced, ...pickFrom(open, room, o.pick)];
  return { chosen: chosen.sort(byDate), passed };
}

/** Each cloud map is two small downloads, so this many take a few seconds. */
const MOST_GLANCES = 200;

/** Thins a very long list to the pictures most likely to be clear in each part of the period, going by the archive's own cloud figures. */
export function likeliest(found: Candidate[], months: ReadonlySet<number> | null): Candidate[] {
  if (found.length <= MOST_GLANCES) return found;
  const judged = found.map((candidate) => judge({ candidate, cover: null }, { cloud: true, thin: true, shadow: true, snow: true }));
  return choosePictures(judged, { maxCloud: 100, months, most: MOST_GLANCES, pick: 'spread', byHand: new Map() }).chosen.map((g) => g.candidate);
}

const time = (g: Glance): number => Date.parse(g.candidate.date ?? '') || 0;
const byDate = (a: Glance, b: Glance): number => time(a) - time(b);
const byClear = (a: Judged, b: Judged): number => b.clear - a.clear || time(b) - time(a);

function pickFrom(list: Judged[], room: number, how: PickId): Judged[] {
  if (list.length <= room) return list;
  if (how === 'newest') return [...list].sort((a, b) => time(b) - time(a)).slice(0, room);
  const best = [...list].sort(byClear);
  if (how === 'clearest') return best.slice(0, room);
  // The clearest picture from each equal part of the period, then the clearest of what is left.
  const from = Math.min(...list.map(time));
  const span = Math.max(...list.map(time)) - from || 1;
  const slot = (g: Judged): number => Math.min(room - 1, Math.floor(((time(g) - from) / span) * room));
  const taken = new Map<number, Judged>();
  for (const g of best) if (!taken.has(slot(g))) taken.set(slot(g), g);
  const out = [...taken.values()];
  for (const g of best) if (out.length < room && !out.includes(g)) out.push(g);
  return out;
}

/** How many clear looks the chosen pictures give, from the coarse maps. Null when there are no cloud maps. */
export function expectLooks(chosen: Glance[], remove: Cover): { usual: number; worst: number } | null {
  const maps = chosen.map((g) => g.cover).filter((c) => c !== null);
  if (!maps.length || maps.length < chosen.length) return null;
  const bits = coverBits(remove);
  const n = Array.from(maps[0], (_, i) => maps.reduce((a, m) => a + (m[i] & bits ? 0 : 1), 0)).sort((a, b) => a - b);
  return { usual: n[Math.floor(n.length / 2)], worst: n[Math.floor(n.length * 0.02)] };
}

/** The plain average suits calibrated pictures. Aerial photos differ too much between flights to be averaged. */
export const usualBlend = (sensor: Sensor): BlendId => (sensor.units === 'raw' ? 'newest' : 'mean');

/** How the archives store their files: block size in pixels at full and at reduced detail, and bytes per pixel once packed. Measured in December 2026. */
const STORED: Record<string, { block: number; reduced: number; bytes: number }> = {
  'sentinel-2-l2a': { block: 1024, reduced: 512, bytes: 1.4 },
  'landsat-c2-l2': { block: 256, reduced: 256, bytes: 1.6 },
  'sentinel-1-rtc': { block: 512, reduced: 512, bytes: 3.3 },
};

/**
 * The most pixels that a mosaic of so many dates may have. All of them are held at once, at 2 bytes for each value and
 * one for the cloud, and may take up to 100 bytes for each pixel that a single image could have.
 */
export const mostInMosaic = (dates: number, bands: number): number => Math.min(MAX_PIXELS, Math.max(1.25e6, (MAX_PIXELS * 100) / (Math.max(1, dates) * (bands * 2 + 1))));

/** The bands that a mosaic is planned for. A band with coarse pixels comes along where there is room, and never makes the others coarser. */
const sharpBands = (sensor: Sensor, archive: Archive): BandKey[] => (Object.keys(archive.assets) as BandKey[]).filter((k) => !tooCoarse(sensor.id, k));

/** Pixel size of the finished picture in metres. A large area gets larger pixels, and the more so the more dates there are. */
export function pixelOf(sensor: Sensor, area: LngLatBox, coarser: number, dates: number): number {
  return sensor.res * coarser * stepFor(area, sensor.res, mostInMosaic(dates, sharpBands(sensor, sensor.archives[0]).length));
}

/** Roughly how much one picture of an area is to download in pixels of this size. A wide area lies on several tiles, which overlap. */
export function megabytesFor(c: Candidate, area: LngLatBox, metres: number, keys?: BandKey[], sensor = c.sensor): number {
  return partsRead(c.items, area).reduce((sum, part) => sum + megabytesOf(sensor, c.archive, part, metres, keys), 0);
}

/** The same for an area that lies on one tile. Files are read in whole blocks, so small areas cost more than their size. */
export function megabytesOf(sensor: Sensor, archive: Archive, area: LngLatBox, metres: number, keys = Object.keys(archive.assets) as BandKey[]): number {
  const stored = STORED[archive.collection] ?? { block: 512, reduced: 512, bytes: 1.5 };
  const km = boxSizeKm(area);
  let total = 0;
  for (const key of keys) {
    const own = sensor.id !== 'sentinel2' ? sensor.res : key === 'coastal' ? 60 : ['blue', 'green', 'red', 'nir'].includes(key) ? sensor.res : 20;
    const res = Math.max(own, metres);
    const block = res > own ? stored.reduced : stored.block;
    const across = (length: number): number => (length * 1000) / res / block + 1;
    total += across(km.width) * across(km.height) * block * block * stored.bytes;
  }
  return total / 1e6;
}
export const megabytes = (chosen: Candidate[], area: LngLatBox, metres: number, keys?: BandKey[]): number => chosen.reduce((sum, c) => sum + megabytesFor(c, area, metres, keys), 0);

/** Stack units in one unit of the finished picture, by kind of picture. */
export const stackScale = (s: Sensor): number => (s.units === 'reflectance' ? 10_000 : s.units === 'decibels' ? 100 : 1);

export type RunBlend = (input: BlendInput, onProgress: (p: number, label: string) => void) => Promise<BlendOutput>;

const AT_ONCE = 10;

/** Reads every chosen picture over the area and combines them into one. */
export async function loadMosaic(
  chosen: Candidate[],
  area: LngLatBox,
  settings: MosaicSettings,
  options: { run: RunBlend; onto?: Grid; /** Whether to read bands with coarse pixels as well. Goes by the room there is when left out. */ coarse?: boolean; signal?: AbortSignal; onProgress?: (share: number, what: string) => void },
): Promise<Scene> {
  if (chosen.length === 0) throw new PlainError('No pictures are left to combine. Allow more cloud, or choose a longer period.');
  const { signal, onProgress, run } = options;
  const { sensor } = chosen[0];
  const optical = sensor.kind === 'optical';
  onProgress?.(0, 'Finding the files');
  const best = chosen.reduce((a, b) => (b.coverage > a.coverage ? b : a));
  const { archive } = chosen[0];
  const all = Object.keys(archive.assets) as BandKey[];
  const sharp = sharpBands(sensor, archive);
  const grid = options.onto ?? coarsen(await gridFor(best, area, openerOf(best, signal), mostInMosaic(chosen.length, sharp.length)), settings.coarser);
  const size = grid.width * grid.height;
  const keys = (options.coarse ?? size <= mostInMosaic(chosen.length, all.length)) ? all : sharp;

  const { stacks, cover, used } = await readStacks(chosen, grid, keys, { signal, onProgress: (share, what) => onProgress?.(share * 0.94, what) });
  const lost = chosen.length - used.length;
  const metres = Math.max(pixelSizeM(grid).x, 1);
  const out = await run(
    {
      blend: settings.blend,
      keys,
      bands: stacks,
      cover,
      width: grid.width,
      height: grid.height,
      mask: { remove: settings.remove, margin: Math.round(settings.margin / metres), specks: settings.keepSpecks ? Math.round(SPECK_RADIUS / metres) : 0 },
      findMissed: settings.findMissed && optical && sensor.units === 'reflectance',
      fewest: settings.fewest,
      decibels: sensor.units === 'decibels',
      scale: stackScale(sensor),
    },
    (p, what) => onProgress?.(0.94 + p * 0.06, what),
  );
  if (!out.bands[0].some((v) => v === v)) throw new PlainError('These pictures turned out to be empty over your area. Try other dates.');

  const kept = used.map((d) => chosen[d]);
  const dates = [...new Set(kept.map((c) => c.date!))].sort();
  const bands: Band[] = keys.map((key, i) => ({ key, label: capital(BAND_NAMES[key] ?? key), data: out.bands[i] }));
  const notes: string[] = [];
  if (lost) notes.push(sayLost(lost, chosen.length));
  if (keys.length < all.length) notes.push('Coastal blue was left out, because holding it for so many dates would have taken larger pixels. The view “Shallow water” needs it. Fewer dates or a smaller area bring it back.');
  if (cover && kept.length > 1) {
    const thin = out.looks.reduce((a, n) => a + (n < FEW ? 1 : 0), 0) / size;
    if (thin > 0.01) notes.push(`${sayShare(thin)} of the area had fewer than ${FEW} clear dates, so haze or gaps may remain there. The view “Clear dates” shows where.`);
  }
  return {
    id: `mosaic:${sensor.id}:${settings.blend}:${dates.join()}`,
    title: `${sensor.name} mosaic`,
    date: new Date((Date.parse(dates[0]) + Date.parse(dates[dates.length - 1])) / 2).toISOString().slice(0, 10),
    sensorId: sensor.id,
    sensorName: sensor.name,
    kind: sensor.kind,
    units: sensor.units,
    grid,
    bands,
    cloud: out.hidden.some((v) => v) ? out.hidden : null,
    nativeRes: sensor.res,
    credit: sensor.credit([...new Set([dates[0].slice(0, 4), dates[dates.length - 1].slice(0, 4)])].join(' to ')),
    sources: kept.flatMap((c) => c.items.map((i) => `${c.archive.name}/${c.archive.collection}/${i.id}`)),
    notes,
    mosaic: { from: dates[0], to: dates[dates.length - 1], dates, blend: settings.blend, looks: out.looks, missed: out.missed, settings: { ...settings } },
  };
}

export const sayLost = (lost: number, of: number): string => `${lost} of the ${of} pictures could not be read, so ${lost === 1 ? 'it was' : 'they were'} left out.`;

/** What was read of several pictures, as whole numbers on one grid. */
export interface Stacks {
  /** One stack per band, each holding one array per picture. */
  stacks: Int16Array[][];
  /** What covers the ground in each picture. Null when the archive does not say. */
  cover: Uint8Array[] | null;
  /** Which of the pictures these are. One that could not be read is left out. */
  used: number[];
}

/** Files are let go as soon as they are read. Hundreds of open ones would fill the computer's memory. */
const openerOf = (c: Candidate, signal?: AbortSignal) => async (href: string) => openRaster(await signedHref(href, c.archive, signal), signal);

/** Reads some bands of every picture onto one grid, a few files at a time, with their cloud maps unless told not to. */
export async function readStacks(chosen: Candidate[], grid: Grid, keys: BandKey[], { signal, onProgress, withCover = true }: { signal?: AbortSignal; onProgress?: (share: number, what: string) => void; withCover?: boolean }): Promise<Stacks> {
  const size = grid.width * grid.height;
  const masked = withCover && chosen[0].archive.cloudAsset !== undefined;
  // One file can hold one band or several, depending on the satellite.
  const files = new Map<string, BandKey[]>();
  for (const key of keys) {
    const name = chosen[0].archive.assets[key]?.split('#')[0] ?? key;
    files.set(name, [...(files.get(name) ?? []), key]);
  }
  const steps = chosen.length * (files.size + (masked ? 1 : 0));
  let done = 0;

  const lost = new Set<number>();
  const safely = async (d: number, work: () => Promise<void>, what: string): Promise<void> => {
    if (!lost.has(d)) {
      try {
        await work().catch((e: unknown) => {
          if (signal?.aborted) throw e;
          return work();
        });
      } catch (e) {
        if (signal?.aborted) throw e;
        console.warn('Left out', chosen[d].id, e);
        lost.add(d);
      }
    }
    onProgress?.(++done / steps, what);
  };

  const cover: Uint8Array[] = chosen.map(() => new Uint8Array(size));
  const stacks = new Map<BandKey, Int16Array[]>(keys.map((k) => [k, chosen.map(() => new Int16Array(size).fill(EMPTY))]));
  const jobs = [
    ...(masked ? chosen.map((c, d) => () => safely(d, async () => void (cover[d] = await readCover(c, grid, openerOf(c, signal), signal)), 'Cloud maps')) : []),
    ...[...files.values()].flatMap((held) =>
      chosen.map((c, d) => () => safely(d, () => readBands(c, held, grid, openerOf(c, signal), held.map((k) => stacks.get(k)![d]), signal), capital(BAND_NAMES[held[0]] ?? held[0]))),
    ),
  ];
  await inTurn(AT_ONCE, jobs, (job) => job());
  signal?.throwIfAborted();
  if (lost.size * 2 > chosen.length) throw new PlainError('The image archive stopped answering part of the way through. Wait a minute and try again.');

  const used = chosen.map((_, d) => d).filter((d) => !lost.has(d));
  return { stacks: keys.map((k) => used.map((d) => stacks.get(k)![d])), cover: masked ? used.map((d) => cover[d]) : null, used };
}

/** With fewer clear dates than this, missed cloud cannot be told from ground. */
const FEW = 4;

/** Roofs up to about 80 m across are kept when the satellite calls them cloud. */
export const SPECK_RADIUS = 40;

/** Reads the bands held in one file. */
async function readBands(c: Candidate, keys: BandKey[], grid: Grid, open: (href: string) => Promise<OpenRaster>, into: Int16Array[], signal?: AbortSignal): Promise<void> {
  const { sensor } = c;
  const places = keys.map((k) => fileOf(c, k)?.split('#') ?? []);
  if (!places[0][0]) throw new Error(`No ${keys[0]} in ${c.id}`);
  const got = await joinTiles(c, places[0][0], places.map(([, sample]) => Number(sample ?? 0)), grid, open, { signal });
  got.forEach((v, k) => {
    const to = into[k];
    const unit = inStack(keys[k], stackScale(sensor));
    for (let i = 0; i < v.length; i++) {
      const x = sensor.units === 'decibels' ? (v[i] > 0 ? 10 * Math.log10(v[i]) : NaN) : v[i];
      if (x === x) to[i] = Math.max(-32767, Math.min(32767, Math.round(x * unit)));
    }
  });
}

