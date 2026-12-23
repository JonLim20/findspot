import { BAND_NAMES } from '../core/measures';
import { COVER, coverBits, EMPTY, type BlendId, type Cover } from '../core/composite';
import { sayShare } from '../core/describe';
import { boxCentre, boxSizeKm, gridBox, pixelSizeM, utmEpsg } from '../core/geo';
import { openRaster, PlainError, rasterPixelSize, readOntoGrid, type OpenRaster } from '../core/raster';
import type { Band, BandKey, Grid, LngLatBox, Scene } from '../core/types';
import type { BlendInput, BlendOutput } from '../worker/blend';
import { calibration, coverageOf, gridFor, itemEpsg, quickGrid, signedHref, type Candidate, type Sensor } from './catalogue';
import { capital, MAX_PIXELS } from './local';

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
  coarser: 1 | 2 | 4;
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
  const cover = new Uint8Array(grid.width * grid.height).fill(COVER.outside);
  for (const it of tilesFor(c, grid)) {
    if (!it.assets[asset]) continue;
    if (!cover.includes(COVER.outside)) break;
    const [q] = await readOntoGrid(await open(it.assets[asset].href), [0], grid, { categorical: true, signal });
    for (let i = 0; i < cover.length; i++) if (cover[i] === COVER.outside) cover[i] = coverOf(asset, q[i]);
  }
  return cover;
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

/** Pixel size of the finished picture in metres. A large area gets larger pixels, as it does for a single date. */
export function pixelOf(sensor: Sensor, area: LngLatBox, coarser: number): number {
  const km = boxSizeKm(area);
  return sensor.res * coarser * Math.max(1, Math.ceil(Math.sqrt((km.width * km.height * 1e6) / (sensor.res * sensor.res * MAX_PIXELS))));
}

/** Roughly how much must be downloaded. Files are read in whole blocks, so small areas cost more than their size. */
export function megabytes(chosen: Candidate[], area: LngLatBox, coarser: number, keys = Object.keys(chosen[0].archive.assets) as BandKey[]): number {
  const { sensor, archive } = chosen[0];
  const stored = STORED[archive.collection] ?? { block: 512, reduced: 512, bytes: 1.5 };
  const km = boxSizeKm(area);
  let total = 0;
  for (const key of keys) {
    const own = sensor.id === 'sentinel2' && ['rededge', 'swir1', 'swir2'].includes(key) ? 20 : sensor.res;
    const res = Math.max(own, pixelOf(sensor, area, coarser));
    const block = res > own ? stored.reduced : stored.block;
    const across = (length: number): number => (length * 1000) / res / block + 1;
    total += across(km.width) * across(km.height) * block * block * stored.bytes;
  }
  return (chosen.length * total) / 1e6;
}

/** Stack units in one unit of the finished picture, by kind of picture. */
export const stackScale = (s: Sensor): number => (s.units === 'reflectance' ? 10_000 : s.units === 'decibels' ? 100 : 1);

export type RunBlend = (input: BlendInput, onProgress: (p: number, label: string) => void) => Promise<BlendOutput>;

const AT_ONCE = 10;

/** Reads every chosen picture over the area and combines them into one. */
export async function loadMosaic(
  chosen: Candidate[],
  area: LngLatBox,
  settings: MosaicSettings,
  options: { run: RunBlend; onto?: Grid; signal?: AbortSignal; onProgress?: (share: number, what: string) => void },
): Promise<Scene> {
  if (chosen.length === 0) throw new PlainError('No pictures are left to combine. Allow more cloud, or choose a longer period.');
  const { signal, onProgress, run } = options;
  const { sensor } = chosen[0];
  const optical = sensor.kind === 'optical';
  onProgress?.(0, 'Finding the files');
  const best = chosen.reduce((a, b) => (b.coverage > a.coverage ? b : a));
  const grid = options.onto ?? coarsen(await gridFor(best, area, openerOf(best, signal)), settings.coarser);
  const size = grid.width * grid.height;

  const keys = Object.keys(chosen[0].archive.assets) as BandKey[];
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
    const name = chosen[0].archive.assets[key]!.split('#')[0];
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
    ...[...files].flatMap(([asset, held]) =>
      chosen.map((c, d) => () => safely(d, () => readBands(c, asset, held, grid, openerOf(c, signal), held.map((k) => stacks.get(k)![d]), signal), capital(BAND_NAMES[held[0]] ?? held[0]))),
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

/** Reads the bands held in one file. Neighbouring tiles overlap, so later ones are read only where there is a gap. */
async function readBands(c: Candidate, asset: string, keys: BandKey[], grid: Grid, open: (href: string) => Promise<OpenRaster>, into: Int16Array[], signal?: AbortSignal): Promise<void> {
  const { sensor, archive } = c;
  const unit = stackScale(sensor);
  const samples = keys.map((k) => Number(archive.assets[k]!.split('#')[1] ?? 0));
  for (const it of tilesFor(c, grid)) {
    if (!into[0].includes(EMPTY)) return;
    const r = await open(it.assets[asset].href);
    const got = await readOntoGrid(r, samples, grid, { smooth: rasterPixelSize(r).x > grid.resX * 1.5, signal });
    const { scale, offset } = calibration(sensor, archive, it);
    got.forEach((v, k) => {
      const to = into[k];
      for (let i = 0; i < v.length; i++) {
        if (to[i] !== EMPTY || v[i] !== v[i]) continue;
        const x = sensor.units === 'decibels' ? (v[i] > 0 ? 10 * Math.log10(v[i]) : NaN) : v[i] * scale + offset;
        if (x === x) to[i] = Math.max(-32767, Math.min(32767, Math.round(x * unit)));
      }
    });
  }
}

/** The tile that shows most of the area comes first, and one in the grid's own projection before one that is not. */
function tilesFor(c: Candidate, grid: Grid): Candidate['items'] {
  const box = gridBox(grid);
  const rank = c.items.map((it) => ({ it, covers: coverageOf([it], box), same: itemEpsg(it) === grid.epsg }));
  return rank.sort((a, b) => b.covers - a.covers || Number(b.same) - Number(a.same)).map((r) => r.it);
}

export function coarsen(g: Grid, by: number): Grid {
  return by === 1 ? g : { ...g, resX: g.resX * by, resY: g.resY * by, width: Math.ceil(g.width / by), height: Math.ceil(g.height / by), step: (g.step ?? 1) * by };
}

/** Works through a list with a fixed number of jobs under way at once. */
export async function inTurn<T>(atOnce: number, list: T[], work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...list];
  await Promise.all(
    Array.from({ length: Math.min(atOnce, queue.length) }, async () => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) await work(next);
    }),
  );
}
