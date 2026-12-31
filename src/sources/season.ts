import { COVER, EMPTY, inStack } from '../core/composite';
import { coarsen, pixelSizeM } from '../core/geo';
import { BAND_NAMES, type Measure } from '../core/measures';
import { PlainError, rasterPixelSize, readOntoGrid } from '../core/raster';
import { list } from '../core/describe';
import type { BandKey, Grid, Units } from '../core/types';
import type { BandLayout } from './bandNames';
import type { Candidate } from './catalogue';
import { openLocal, type LocalImage } from './local';
import { inTurn, MAX_PIXELS } from './detail';
import { readStacks } from './mosaic';

/** Reads the same few bands on many dates, from an archive or from the user's own files. */

/** One of the user's own images, with the mask that belongs to it. */
export interface SeasonFile {
  id: number;
  image: LocalImage;
  layout: BandLayout;
  /** Null until the user says when it was taken. */
  date: string | null;
  mask: LocalImage | null;
}

/** What was read of one date. */
export interface Look {
  bands: Map<BandKey, Int16Array>;
  cover: Uint8Array | null;
}

/** The bands a score needs, and those that show up cloud that a satellite's own map has missed. */
export function bandsFor(m: Pick<Measure, 'needs'>, has: BandKey[], findMissed: boolean): BandKey[] {
  const tell: BandKey[] = has.includes('blue') ? ['blue', 'red'] : ['green'];
  return [...new Set([...m.needs, ...(findMissed ? tell.filter((k) => has.includes(k)) : [])])];
}

/** Dates are followed on pixels as large as their own. Finer ones would only repeat the same values and slow everything down. */
export function seasonGrid(scene: Grid, metres: number, dates = 0): { grid: Grid; by: number; /** True where the pixels are larger than that, so that all dates can be held at once. */ shared: boolean } {
  const own = Math.max(1, Math.round(metres / pixelSizeM(scene).x));
  let by = own;
  let grid = coarsen(scene, by);
  while (grid.width * grid.height * dates > MOST_READINGS && by < 32) grid = coarsen(scene, ++by);
  return { grid, by, shared: by > own };
}

/** Pixels times dates. Each takes about 25 bytes at the busiest moment, which adds up to 2 GB, or 4 GB on a computer with plenty. */
export const MOST_READINGS = Math.max(80e6, MAX_PIXELS * 4);

/** Reads what is still missing of the chosen pictures. Those that cannot be read stay out. */
export async function readPictures(chosen: Candidate[], grid: Grid, keys: BandKey[], known: Map<string, Look>, o: { signal: AbortSignal; onProgress: (share: number, what: string) => void }): Promise<void> {
  const groups = new Map<string, Candidate[]>();
  for (const c of chosen) {
    const look = known.get(c.id);
    const missing = keys.filter((k) => !look?.bands.has(k));
    if (!missing.length) continue;
    const name = `${look ? 'old' : 'new'} ${missing.join()}`;
    groups.set(name, [...(groups.get(name) ?? []), c]);
  }
  const all = [...groups.values()].reduce((n, g) => n + g.length, 0);
  let before = 0;
  for (const [name, group] of groups) {
    const missing = name.split(' ')[1].split(',') as BandKey[];
    const fresh = name.startsWith('new');
    const { stacks, cover, used } = await readStacks(group, grid, missing, { signal: o.signal, withCover: fresh, onProgress: (p, what) => o.onProgress((before + p * group.length) / all, what) });
    used.forEach((d, i) => {
      const look = known.get(group[d].id) ?? { bands: new Map(), cover: cover?.[i] ?? null };
      missing.forEach((k, b) => look.bands.set(k, stacks[b][i]));
      known.set(group[d].id, look);
    });
    before += group.length;
  }
}

// ---------- The user's own files ----------

const isMask = (name: string): boolean => /udm2?(?![a-z])/i.test(name);

/** What an image and its mask have in common: the moment and the satellite in Planet's names, or else the name without its ending. */
export function pairName(name: string): string {
  const planet = /^\d{8}_\d{6}(?:_\d{2})?_[0-9a-z]{4}(?=_)/i.exec(name);
  if (planet) return planet[0].toLowerCase();
  return name
    .toLowerCase()
    .replace(/\.tiff?$/, '')
    .replace(/udm2?|analyticms|ortho|analytic|harmonized|file_format|clip|_sr|_3b|_[48]b/g, '')
    .replace(/[_\-. ]+/g, '');
}

/** Opens images and masks that the user picked together, and pairs them by name. */
export async function openSeasonFiles(files: File[], had: SeasonFile[], usual: { layout: BandLayout; bands: number } | null, newId: () => number): Promise<{ files: SeasonFile[]; notes: string[] }> {
  const notes: string[] = [];
  const out = [...had];
  const masks: LocalImage[] = [];
  const failed: string[] = [];
  await inTurn(4, files, async (file) => {
    try {
      if (isMask(file.name)) {
        const mask = await openLocal(file, file.name);
        if (mask.raster.bandCount >= 6) masks.push(mask);
        else notes.push(`“${file.name}” is an older kind of mask that Findspot cannot use. Order the images with UDM2 to get one that it can.`);
        return;
      }
      if (out.some((f) => f.image.name === file.name)) return;
      const image = await openLocal(file, file.name);
      const layout = usual && usual.bands === image.raster.bandCount && !image.guess.sure ? usual.layout : image.guess.layout;
      out.push({ id: newId(), image, layout, date: image.guess.date, mask: null });
    } catch (e) {
      if (!(e instanceof PlainError)) console.warn(file.name, e);
      failed.push(`“${file.name}”`);
    }
  });
  if (failed.length) notes.push(`${list(failed)} could not be read as ${failed.length === 1 ? 'an image' : 'images'}.`);
  const alone: string[] = [];
  for (const mask of masks) {
    const at = out.findIndex((f) => pairName(f.image.name) === pairName(mask.name));
    if (at < 0) alone.push(`“${mask.name}”`);
    else out[at] = { ...out[at], mask };
  }
  if (alone.length) notes.push(`${list(alone)} ${alone.length === 1 ? 'is a mask' : 'are masks'} without an image of the same name, so ${alone.length === 1 ? 'it was' : 'they were'} left out.`);
  return { files: out.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '')), notes };
}

/** Pixel size of a file in metres. */
export function metresOf(image: LocalImage): number {
  const { x, y } = rasterPixelSize(image.raster);
  const [, , left, , , top] = image.raster.affine;
  return pixelSizeM({ proj: image.raster.proj, left, top, resX: x, resY: y, width: 1, height: 1 }).x;
}

/** Whole numbers are kept for each value. Raw brightness runs up to 65,535, and one kind of file only to 255. */
export function fileScale(units: Units, files: SeasonFile[]): number {
  if (units === 'reflectance') return 10_000;
  if (units === 'decibels') return 100;
  return files.every((f) => f.image.raster.bits === 8) ? 100 : 0.5;
}

/** Planet's usable data mask has one band for each kind of cover: clear, snow, shadow, light haze, heavy haze and cloud. */
const UDM2 = [COVER.clear, COVER.snow, COVER.shadow, COVER.thin, COVER.cloud, COVER.cloud];

/** Reads what is still missing of the user's own files. Files from one day, such as neighbouring scenes, become one date. */
export async function readFiles(files: SeasonFile[], grid: Grid, keys: BandKey[], scale: number, known: Map<string, Look>, o: { signal: AbortSignal; onProgress: (share: number, what: string) => void }): Promise<void> {
  const size = grid.width * grid.height;
  const days = byDay(files).filter(({ id }) => keys.some((k) => !known.get(id)?.bands.has(k)));
  let done = 0;
  const total = days.reduce((n, d) => n + d.files.length, 0);
  await inTurn(2, days, async ({ id, files: same }) => {
    const bands = new Map<BandKey, Int16Array>(keys.map((k) => [k, new Int16Array(size).fill(EMPTY)]));
    const cover = new Uint8Array(size).fill(COVER.outside);
    for (const f of same) {
      const { raster, guess } = f.image;
      const samples = keys.map((k) => f.layout.bands.indexOf(k));
      const lacks = keys.filter((_, i) => samples[i] < 0);
      if (lacks.length) throw new PlainError(`“${f.image.name}” has no ${list(lacks.map((k) => BAND_NAMES[k] ?? k))} band, which this score needs. Choose another score, or leave the file out.`);
      const wanted = raster.hasAlpha ? [...samples, raster.bandCount - 1] : samples;
      const got = await readOntoGrid(raster, wanted, grid, { signal: o.signal });
      const alpha = raster.hasAlpha ? got.pop()! : null;
      const mask = f.mask && (await readOntoGrid(f.mask.raster, UDM2.map((_, i) => i), grid, { categorical: true, signal: o.signal }));
      const zeroIsEmpty = raster.nodata === null && !raster.float;
      const to = keys.map((k) => bands.get(k)!);
      for (let i = 0; i < size; i++) {
        if (cover[i] !== COVER.outside || (alpha && !(alpha[i] > 0)) || got.some((v) => v[i] !== v[i]) || (zeroIsEmpty && got.every((v) => v[i] === 0))) continue;
        cover[i] = mask ? UDM2.reduce<number>((c, kind, b) => (mask[b][i] === 1 ? c | kind : c), 0) : COVER.clear;
        to.forEach((t, b) => (t[i] = Math.max(-32767, Math.min(32767, Math.round(got[b][i] * guess.scale * inStack(keys[b], scale))))));
      }
      o.onProgress(++done / total, f.image.name);
    }
    const old = known.get(id);
    known.set(id, { bands: new Map([...(old?.bands ?? []), ...bands]), cover });
  });
}

/** Files by the day they were taken. The name of a day changes when the user gives a file another date or adds a mask. */
export function byDay(files: SeasonFile[]): { id: string; date: string; files: SeasonFile[] }[] {
  const days = new Map<string, SeasonFile[]>();
  for (const f of files) if (f.date) days.set(f.date, [...(days.get(f.date) ?? []), f]);
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, same]) => ({ id: `files ${date} ${same.map((f) => `${f.id}${f.mask ? 'm' : ''}`).join()}`, date, files: same }));
}

