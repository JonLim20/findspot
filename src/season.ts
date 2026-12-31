import { batch, computed, signal } from '@preact/signals';
import { classTable, showResult, showSecond, today, whileBusy } from './actions';
import type { Cover } from './core/composite';
import { inText, sayDate, sayShare, trim } from './core/describe';
import { boxesOverlap, gridBox, lngLatToPixel, pixelSizeM } from './core/geo';
import { onSensor } from './core/library';
import { idForWorker, measureById, measureProblem, type Measure } from './core/measures';
import { RAMPS } from './core/ramps';
import { PlainError } from './core/raster';
import { contrastMap, dayOf, FAINT, FEWEST_LOOKS, followPlace, isoOf, longestGap, NEVER, partsOf, spreadOut, together, usualInRow, type Looking, type PlaceCourse, type Season, type SeasonView } from './core/season';
import { percentiles } from './core/stats';
import { bestMeasure } from './core/suggest';
import type { AnalysisResult, BandKey, Grid, LngLat, Scene } from './core/types';
import { revealLayer } from './layers';
import { searchImages, sensorById, type Candidate, type Sensor, type SensorId } from './sources/catalogue';
import { choosePictures, glanceAt, judge, likeliest, megabytes, passOf, sayLost, SPECK_RADIUS, stackScale, type Glance } from './sources/mosaic';
import { bandsFor, byDay, fileScale, metresOf, MOST_READINGS, openSeasonFiles, readFiles, readPictures, seasonGrid, type Look, type SeasonFile } from './sources/season';
import * as s from './state';
import { runJob } from './worker/client';

/** Follows every place of the open image through many dates, from the archives or from the user's own files. */

// ---------- What the user chose ----------

/** Where the dates come from. Null leaves it to the kind of image that is open. */
export const seasonFrom = signal<'online' | 'files' | null>(null);
export const seasonSensor = signal<SensorId | null>(null);
/** Null takes the year around the open image. */
export const seasonPeriod = signal<{ from: string; to: string } | null>(null);
export const seasonChoosing = signal({ maxCloud: 60, most: 30 });
/** Dates switched on or off by hand, by picture id. */
export const seasonByHand = signal<ReadonlyMap<string, boolean>>(new Map());
export const seasonMeasure = signal<string | null>(null);
/** Widest mark to look for in pixels, and whether to look for places of any size instead. */
export const seasonWidth = signal(2);
export const seasonAnySize = signal(false);
/** Null goes by the number of dates. */
export const seasonInRow = signal<number | null>(null);
export const seasonCloud = signal<{ remove: Cover; margin: number; keepSpecks: boolean; findMissed: boolean }>({ remove: { cloud: true, thin: true, shadow: true, snow: true }, margin: 60, keepSpecks: true, findMissed: true });

/** Satellites that come by often enough to follow a season. */
export const FOLLOWED: SensorId[] = ['sentinel2', 'landsat', 'landsat7', 'sentinel1'];

export const sourceNow = computed((): 'online' | 'files' => seasonFrom.value ?? (s.source.value?.type === 'file' && !s.isPractice.value ? 'files' : 'online'));

export const sensorNow = computed((): Sensor => {
  const open = s.scene.value?.sensorId as SensorId | undefined;
  return sensorById(seasonSensor.value ?? (open && FOLLOWED.includes(open) ? open : 'sentinel2'));
});

/** The year around the open image, or the last twelve months if that would run into the future. */
export function periodAround(scene: Pick<Scene, 'date' | 'mosaic'>, now: string): { from: string; to: string } {
  const m = scene.mosaic;
  if (m && dayOf(m.to) - dayOf(m.from) >= 90) return { from: m.from, to: m.to };
  const last = dayOf(now);
  const to = Math.min(last, dayOf(scene.date ?? now) + 183);
  return { from: isoOf(to - 365), to: isoOf(to) };
}

export const periodNow = computed((): { from: string; to: string } => seasonPeriod.value ?? periodAround(s.scene.value ?? { date: null }, today()));

export function setPeriod(end: 'from' | 'to', value: string): void {
  if (!value) return;
  const now = { ...periodNow.value, [end]: value };
  if (now.from > now.to) now[end === 'from' ? 'to' : 'from'] = value;
  seasonPeriod.value = now;
}

// ---------- The user's own files ----------

const added = signal<SeasonFile[]>([]);
export const fileNotes = signal<string[]>([]);

/** The open image itself counts as one of the dates when it is a file. */
export const seasonFiles = computed((): SeasonFile[] => {
  const src = s.source.value;
  const all = added.value;
  if (src?.type !== 'file' || s.isPractice.value || all.some((f) => f.image.name === src.image.name)) return all;
  return [{ id: 0, image: src.image, layout: src.layout, date: src.image.guess.date, mask: null }, ...all].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
});

export function addSeasonFiles(files: File[]): Promise<void> {
  return whileBusy('Opening your images', async (_signal, report) => {
    report(null, `Reading ${files.length === 1 ? 'the file' : `${files.length} files`} on your computer`);
    const src = s.source.value;
    const usual = src?.type === 'file' ? { layout: src.layout, bands: src.image.raster.bandCount } : null;
    const r = await openSeasonFiles(files, seasonFiles.value, usual, s.newId);
    batch(() => {
      added.value = r.files;
      fileNotes.value = r.notes;
    });
  });
}

export function changeSeasonFile(id: number, part: Partial<Pick<SeasonFile, 'date'>> | null): void {
  added.value = seasonFiles.value.flatMap((f) => (f.id !== id ? [f] : part ? [{ ...f, ...part }] : []));
}

/** Why a file cannot be used, or null when it can. */
export function fileProblem(f: SeasonFile): string | null {
  const grid = s.scene.value?.grid;
  if (grid && !boxesOverlap(f.image.box, gridBox(grid))) return 'Shows another place';
  if (!f.date) return 'Type its date';
  return f.image.guess.units !== seasonFiles.value.find((x) => x.date)?.image.guess.units ? 'Other units than the first file' : null;
}

// ---------- Dates from an archive ----------

const found = signal<{ key: string; pool: Candidate[]; covers: ReadonlyMap<string, Uint8Array | null> } | null>(null);
export const seasonSearch = signal<'idle' | 'searching' | 'failed'>('idle');

/** What a search depends on. The panel looks for dates again whenever this changes. */
export const searchKey = computed((): string | null => {
  const grid = s.scene.value?.grid;
  if (!grid || sourceNow.value !== 'online') return null;
  return JSON.stringify([sensorNow.value.id, periodNow.value, gridBox(grid)]);
});

/** Lists the pictures of the period and reads a coarse cloud map of each. */
export async function findDates(signal: AbortSignal): Promise<void> {
  const key = searchKey.value;
  const grid = s.scene.value?.grid;
  if (!key || !grid) return;
  const box = gridBox(grid);
  const { from, to } = periodNow.value;
  try {
    let pool = found.value?.key === key ? found.value.pool : null;
    if (!pool) {
      seasonSearch.value = 'searching';
      found.value = null;
      pool = likeliest((await searchImages(sensorNow.value, box, from, to, signal)).found, null);
      if (signal.aborted) return;
      found.value = { key, pool, covers: new Map() };
      seasonSearch.value = 'idle';
    }
    const missing = pool.filter((c) => !found.value!.covers.has(c.id));
    let waiting: Glance[] = [];
    const flush = (): void => {
      if (!waiting.length || signal.aborted || found.value?.key !== key) return;
      found.value = { ...found.value, covers: new Map([...found.value.covers, ...waiting.map((g) => [g.candidate.id, g.cover] as const)]) };
      waiting = [];
    };
    // Drawing every arrival on its own would keep the page busy.
    const timer = window.setInterval(flush, 250);
    try {
      await glanceAt(missing, box, (g) => waiting.push(g), signal);
      flush();
    } finally {
      window.clearInterval(timer);
    }
  } catch (e) {
    if (signal.aborted) return;
    console.warn('Dates for the season', e);
    seasonSearch.value = 'failed';
  }
}

// ---------- What would be run ----------

/** What the dates are made of, in the same terms as an open image, so that scores can say whether they work on them. */
export const followed = computed((): Pick<Scene, 'bands' | 'units' | 'kind' | 'nativeRes' | 'sensorId'> => {
  const make = (keys: BandKey[]): Scene['bands'] => keys.map((key) => ({ key, label: key, data: new Float32Array(0) }));
  if (sourceNow.value === 'files') {
    const first = seasonFiles.value.find((f) => !fileProblem(f)) ?? seasonFiles.value[0];
    if (first) return { bands: make(first.layout.bands), units: first.layout.kind === 'radar' ? 'decibels' : first.image.guess.units, kind: first.layout.kind, nativeRes: metresOf(first.image), sensorId: `file-${first.layout.id}` };
  }
  const x = sensorNow.value;
  return { bands: make([...Object.keys(x.archives[0].assets), ...Object.keys(x.archives[0].more ?? {})] as BandKey[]), units: x.units, kind: x.kind, nativeRes: x.res, sensorId: x.id };
});

export function seasonChoice(): Measure | null {
  const about = followed.value;
  const chosen = seasonMeasure.value;
  if (chosen) {
    const m = measureById(onSensor(chosen, about));
    if (m.kinds.includes(about.kind) && !measureProblem(m, about)) return m;
  }
  return bestMeasure(s.goal.value, about) ?? bestMeasure('unsure', about);
}

export const seasonPlan = computed(() => {
  const scene = s.scene.value;
  if (!scene) return null;
  const m = seasonChoice();
  const has = followed.value.bands.map((b) => b.key);
  const keys = m ? bandsFor(m, has, seasonCloud.value.findMissed && followed.value.units === 'reflectance') : [];
  const gridOf = (dates: number) => seasonGrid(scene.grid, followed.value.nativeRes, dates);
  const common = { measure: m, keys };
  if (sourceNow.value === 'files') {
    const days = byDay(seasonFiles.value.filter((f) => !fileProblem(f)));
    return { ...common, ...gridOf(days.length), from: 'files' as const, days, dates: days.map((d) => d.date), waiting: 0 };
  }
  const { pool = [], covers = new Map<string, Uint8Array | null>() } = found.value ?? {};
  const judged = pool.filter((c) => covers.has(c.id)).map((candidate) => judge({ candidate, cover: covers.get(candidate.id)! }, seasonCloud.value.remove));
  // Radar taken from the east and from the west does not match, so the direction with more pictures is used.
  const passes = pool.map(passOf);
  const pass = sensorNow.value.kind === 'radar' ? (['ascending', 'descending'].sort((a, b) => passes.filter((p) => p === b).length - passes.filter((p) => p === a).length)[0] ?? null) : null;
  const { chosen, passed } = choosePictures(judged, { ...seasonChoosing.value, months: null, pick: 'spread', pass, byHand: seasonByHand.value });
  const pixels = gridOf(chosen.length);
  return {
    ...common,
    ...pixels,
    from: 'online' as const,
    judged,
    chosen,
    passed,
    dates: chosen.map((g) => g.candidate.date!),
    waiting: pool.length - judged.length,
    megabytes: chosen.length && keys.length ? megabytes(chosen.map((g) => g.candidate), gridBox(scene.grid), pixelSizeM(pixels.grid).x, keys) : 0,
  };
});

export const inRowNow = computed((): number => {
  const most = Math.max(1, (seasonPlan.value?.dates.length ?? 0) - 1);
  return Math.min(most, seasonInRow.value ?? usualInRow(seasonPlan.value?.dates.length ?? 0));
});

/** Null when everything is there to begin. */
export function seasonMissing(): string | null {
  const plan = seasonPlan.value;
  if (!plan) return null;
  if (!plan.measure) return 'These files have no bands that an index can be worked out from. Open them with their bands named first.';
  if (plan.from === 'online') {
    if (seasonSearch.value === 'failed') return 'The archive is not answering. Try again in a minute, or use your own files.';
    if (seasonSearch.value === 'searching' || !found.value || plan.waiting) return 'Ready once the dates have been checked for cloud.';
  }
  const n = plan.dates.length;
  const fit = Math.floor(MOST_READINGS / (plan.grid.width * plan.grid.height));
  if (n > fit) return `${n} dates of an area this large are more than a browser can hold. ${fit >= FEWEST_LOOKS ? `Use at most ${fit} dates, or choose a smaller part of the image in Look.` : 'Choose a smaller part of the image in Look.'}`;
  if (n >= FEWEST_LOOKS) return null;
  return plan.from === 'files' ? `Ready with ${FEWEST_LOOKS} dates. ${n ? `You have ${n}.` : 'Add your images above.'}` : `Only ${n} date${n === 1 ? ' fits' : 's fit'}, and it takes at least ${FEWEST_LOOKS}. Allow more cloud, or choose a longer period.`;
}

// ---------- The run ----------

/** Everything read so far for one grid, so that another score or setting needs little or no new reading. */
let read: { grid: string; looks: Map<string, Look> } | null = null;
let scored: { key: string; values: Float32Array[]; looks: Uint8Array; missed: number } | null = null;
/** Where each date can be opened from as a picture. */
const origins = new Map<string, s.Source>();

const nameGrid = (g: Grid): string => JSON.stringify([g.proj, g.left, g.top, g.resX, g.resY, g.width, g.height]);

export function runSeason(): Promise<void> {
  const scene = s.scene.value!;
  const plan = seasonPlan.value!;
  const m = plan.measure!;
  const { grid, keys, by } = plan;
  const cloud = seasonCloud.value;
  const looking: Looking = { width: seasonAnySize.value ? null : seasonWidth.value, inRow: inRowNow.value };
  return whileBusy(
    `Following ${plan.dates.length} dates`,
    async (signal, report) => {
      const began = performance.now();
      const reading = (p: number, what: string): void => {
        const left = p > 0.08 ? ((performance.now() - began) / p) * (1 - p) : 0;
        report(p * 0.85, left > 8000 ? `${what}, about ${left > 90_000 ? `${Math.round(left / 60_000)} minutes` : `${Math.ceil(left / 10_000) * 10} seconds`} left` : what);
      };
      report(0, 'Finding the files');
      const place = nameGrid(grid);
      if (read?.grid !== place) read = { grid: place, looks: new Map() };
      const { looks } = read;
      let scale: number;
      let wanted: { id: string; date: string; source: string; open: s.Source }[];
      if (plan.from === 'online') {
        const chosen = plan.chosen.map((g) => g.candidate);
        wanted = chosen.map((c) => ({ id: c.id, date: c.date!, source: c.items.map((i) => i.id).join(' '), open: { type: 'archive', candidate: c } }));
        for (const id of looks.keys()) if (!wanted.some((w) => w.id === id)) looks.delete(id);
        scale = stackScale(chosen[0].sensor);
        await readPictures(chosen, grid, keys, looks, { signal, onProgress: reading });
      } else {
        wanted = plan.days.map((d) => ({ id: d.id, date: d.date, source: d.files.map((f) => f.image.name).join(' '), open: { type: 'file', image: d.files[0].image, layout: d.files[0].layout } }));
        for (const id of looks.keys()) if (!wanted.some((w) => w.id === id)) looks.delete(id);
        const files = plan.days.flatMap((d) => d.files);
        scale = fileScale(followed.value.units, files);
        await readFiles(files, grid, keys, scale, looks, { signal, onProgress: reading });
      }
      signal.throwIfAborted();
      const used = wanted.filter((w) => looks.has(w.id)).sort((a, b) => a.date.localeCompare(b.date));
      if (used.length < FEWEST_LOOKS) throw new PlainError('Too few of these pictures could be read. Wait a minute and try again.');
      const metres = Math.max(pixelSizeM(grid).x, 0.1);
      const covers = used.map((u) => looks.get(u.id)!.cover);
      const key = JSON.stringify([place, m.id, keys, used.map((u) => u.id), cloud]);
      if (scored?.key !== key) {
        scored = null;
        const out = await runJob(
          'score',
          {
            measure: idForWorker(m),
            keys,
            bands: keys.map((k) => used.map((u) => looks.get(u.id)!.bands.get(k)!)),
            cover: covers.every((c) => c !== null) ? (covers as Uint8Array[]) : null,
            width: grid.width,
            height: grid.height,
            mask: { remove: cloud.remove, margin: Math.round(cloud.margin / metres), specks: cloud.keepSpecks ? Math.round(SPECK_RADIUS / metres) : 0 },
            findMissed: cloud.findMissed && followed.value.units === 'reflectance',
            scale,
          },
          (p, what) => report(0.85 + p * 0.05, what),
          signal,
        );
        scored = { key, ...out };
      }
      const { values, looks: clear, missed } = scored;
      const dates = used.map((u) => u.date);
      const outside = s.outside.value && coarse(s.outside.value, scene.grid, grid, by);
      const out = await runJob('follow', { values, dates, width: grid.width, height: grid.height, looking, hide: outside }, (p, what) => report(0.9 + p * 0.1, what), signal);
      if (!out.course.swing.some((v) => v === v)) throw new PlainError(`No place was clear on ${FEWEST_LOOKS} dates or more, so there is nothing to follow. Add more dates, or allow more cloud.`);
      for (const u of used) origins.set(u.id, u.open);
      const inside = outside ? outside.map((v) => (v ? 0 : 1)) : null;
      const near = scene.date ? dates.reduce((a, d, i) => (Math.abs(dayOf(d) - dayOf(scene.date!)) < Math.abs(dayOf(dates[a]) - dayOf(scene.date!)) ? i : a), 0) : dates.length - 1;
      showResult(
        seasonResult(scene, {
          ...out,
          measure: m.id,
          lost: wanted.length - used.length,
          credit: plan.from === 'online' ? sensorNow.value.credit([...new Set([dates[0].slice(0, 4), dates.at(-1)!.slice(0, 4)])].join(' to ')) : '',
          looks: used.map(({ id, date, source }) => ({ id, date, source })),
          grid,
          by,
          values,
          clear,
          missed,
          looking,
          typical: values.map((v) => percentiles(v, [0.25, 0.5, 0.75], inside) as [number, number, number]),
          shown: 'either',
          day: near,
          beside: false,
          strongest: 0.1,
        }),
      );
    },
    () => void runSeason(),
  );
}

/** The middle pixel speaks for each larger one. */
function coarse(mask: Uint8Array, from: Grid, to: Grid, by: number): Uint8Array {
  if (by === 1) return mask;
  const half = by >> 1;
  return Uint8Array.from({ length: to.width * to.height }, (_, i) => mask[Math.min(from.height - 1, Math.floor(i / to.width) * by + half) * from.width + Math.min(from.width - 1, (i % to.width) * by + half)]);
}

// ---------- The maps ----------

export const VIEWS: Record<SeasonView, { name: string; note: string; tip: string }> = {
  either: { name: 'Either way', note: 'brief marks', tip: 'Places that stood out from the ground around them for a while, whether higher or lower, and then faded again.' },
  up: { name: 'Higher', note: 'for a while', tip: 'Only places that rose above the ground around them for a while. In crops, this is how buried ditches and pits tend to show.' },
  down: { name: 'Lower', note: 'for a while', tip: 'Only places that fell below the ground around them for a while. In crops, this is how buried walls, floors and roads tend to show.' },
  when: { name: 'When', note: 'by month', tip: 'Colours the strongest of these places by the time at which they stood out most. Parts of one feature tend to show together.' },
  swing: { name: 'Change', note: 'range', tip: 'How far each place rose and fell over the whole period.' },
  high: { name: 'Peak time', note: 'peak', tip: 'Colours each place by the time of its highest point. Different crops peak at different times.' },
  low: { name: 'Low time', note: 'trough', tip: 'Colours each place by the time of its lowest point. With plant health, that is when the ground was bare, and when marks in the soil itself can show.' },
  parts: { name: 'In colour', note: 'early, middle, late', tip: 'Red for the first third of the period, green for the middle and blue for the last. One picture that holds the whole season.' },
  date: { name: 'Step through the dates', note: 'step through', tip: 'The score on a single date. Step through them to watch a mark come and go.' },
};

/**
 * Below this, a map of marks looks like noise to the eye. Forest in the Amazon and at Angkor came to 0.03 to 0.10, and
 * farmland at Stonehenge and at Venta Icenorum, where buried streets show, to 0.13 to 0.28.
 */
const SPECKLED = 0.11;

const upper = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
export const daysOf = (x: Season): string[] => x.looks.map((l) => l.date);

/** A season as one of its maps. */
export function seasonResult(scene: Scene, x: Season): AnalysisResult {
  const m = measureById(x.measure);
  const word = inText(m.name);
  const plants = m.about === 'plants';
  const dates = daysOf(x);
  const first = dates[0];
  const last = dates.at(-1)!;
  const { width: mark, inRow } = x.looking;
  const pixel = pixelSizeM(x.grid).x;
  const spread = <T extends Float32Array | Uint8Array>(a: T): T => spreadOut(a, x.grid, x.by, scene.grid);
  const gap = longestGap(dates);
  const base = {
    method: 'season' as const,
    technical: `Time series of ${m.technical}`,
    grid: scene.grid,
    season: x,
    settings: {
      score: x.measure,
      shown: VIEWS[x.shown].name.toLowerCase(),
      ...(x.shown === 'date' ? { date: dates[x.day], beside_surroundings: x.beside } : {}),
      ...(x.shown === 'when' ? { strongest_share: x.strongest } : {}),
      from: first,
      to: last,
      dates: dates.length,
      widest_mark_m: mark === null ? 'any size' : Math.round(mark * pixel * 10) / 10,
      dates_in_a_row: inRow,
      cloud_left_out: Object.entries(seasonCloud.peek().remove).filter(([, on]) => on).map(([k]) => k),
      cloud_margin_m: seasonCloud.peek().margin,
    },
    figures: {
      dates,
      sources: x.looks.map((l) => l.source),
      pixel_m: Number(pixel.toFixed(2)),
      ordinary_scatter: x.ordinary.scatter.map((v) => Number(v.toPrecision(3))),
      area_quarter_middle_three_quarters: x.typical.map((t) => t.map((v) => Number(v.toPrecision(4)))),
      share_dropped_as_missed_cloud: Number(x.missed.toFixed(4)),
      smoothing_days: Math.round(x.steps.shortest),
    },
  };
  const checks = {
    marks: [
      'Field edges, tracks, mown strips and harvest stand out for a while too. Look for lines that ignore the modern fields.',
      `Marks narrower than a pixel, here ${trim(pixel)} m, are at the limit of what can be seen. That a mark is missing proves nothing.`,
      ...(gap && gap.days > 30 ? [`There is no date between ${sayDate(gap.from)} and ${sayDate(gap.to)}. A mark that showed only then is not here.`] : []),
      'Look at the same place in the picture of a date on which it stood out.',
    ],
    course: ['The curve is smoothed, so a rise or fall shorter than about ' + Math.round(x.steps.shortest) + ' days is flattened.', 'Water, roofs and shade make noise of their own, which can look like a season.'],
  };
  const warning =
    [...(x.lost ? [sayLost(x.lost, x.lost + dates.length)] : []), ...(dates.length < 8 ? [`This rests on only ${dates.length} dates. A single odd one can make or hide a mark, so add more if you can.`] : [])].join(' ') || undefined;
  const times = 'The number says by how many times the ordinary scatter.';
  const stood = `${mark === null ? 'from what is usual in the whole area' : 'from the ground beside them'} on ${inRow === 1 ? 'one date or more' : `at least ${inRow} clear dates in a row`}, and not for the rest of the period`;

  /** A map of times, one class for each part of the period. */
  const byTime = (at: Uint8Array, iso: (v: number) => string, keep: (i: number) => boolean) => {
    const { parts, partAt } = partsOf(first, last);
    const table = new Uint8Array(256);
    const seen = new Set(at);
    for (const v of seen) if (v !== NEVER) table[v] = partAt(iso(v)) + 1;
    const labels = spread(Uint8Array.from(at, (v, i) => (v !== NEVER && keep(i) ? table[v] : 0)));
    const present = new Set(labels);
    const names = parts.map((p, i) => ({ value: i + 1, name: p.name, color: p.color, same: `time ${p.name}` })).filter((p) => present.has(p.value));
    return { kind: 'classes' as const, labels, classes: classTable(labels, scene.grid, names) };
  };
  const marked = (v: Float32Array): Pick<AnalysisResult, 'kind' | 'values' | 'range' | 'ramp' | 'lowLabel'> => {
    // Dark for most of the area and bright early, so that a faint line of pixels shows as a line.
    const [low, high] = percentiles(v, [0.7, 0.98]);
    return { kind: 'score', values: spread(v), range: [low, Math.max(high, low + 0.8)], ramp: RAMPS.magma.stops, lowLabel: 'Nothing unusual' };
  };
  const { up, down, upAt, downAt } = x.marks;
  const either = (): Float32Array => up.map((v, i) => Math.max(v, down[i]));
  /** Said first on a map of marks that shows next to nothing but chance. */
  const specks = (v: Float32Array): string[] => (together(v, x.grid.width, x.grid.height) < SPECKLED ? ['Most of this is speckle: the bright pixels lie scattered instead of forming lines or patches. Look only at those that do. “Change” above gives a steadier picture of the season.'] : []);
  const ditch = plants ? ['Plants over a filled ditch or pit have deeper, damper soil and stay green for longer.'] : [];
  const wall = plants ? ['Plants over a buried wall, floor or road have thin soil and suffer first in a dry spell.'] : [];

  switch (x.shown) {
    case 'either':
      return { ...base, ...marked(either()), title: `Brief marks in ${word}`, highLabel: 'Stood out for a while', meaning: [...specks(either()), `Bright places stood out ${stood}. ${times}`, 'Click a place on the map to see its whole season as a curve.'], checks: checks.marks, warning };
    case 'up':
      return { ...base, ...marked(up), title: `Higher ${word} for a while`, highLabel: 'Higher for a while', meaning: [...specks(up), `Bright places rose above the rest: they stood out ${stood}. ${times}`, ...ditch], checks: checks.marks, warning };
    case 'down':
      return { ...base, ...marked(down), title: `Lower ${word} for a while`, highLabel: 'Lower for a while', meaning: [...specks(down), `Bright places fell below the rest: they stood out ${stood}. ${times}`, ...wall], checks: checks.marks, warning };
    case 'when': {
      const v = either();
      const [from] = percentiles(v, [1 - x.strongest]);
      const at = upAt.map((a, i) => (up[i] >= down[i] ? a : downAt[i]));
      return { ...base, ...byTime(at, (k) => dates[k], (i) => v[i] >= from && v[i] > 0), dim: true, title: `When marks showed in ${word}`, meaning: [`Shows the strongest ${sayShare(x.strongest)} of the places that stood out, coloured by when they did so most.`, 'Lines of one colour that belong together are a better lead than single specks.'], checks: checks.marks, warning };
    }
    case 'swing': {
      const [low, high] = percentiles(x.course.swing, [0.02, 0.98]);
      return { ...base, kind: 'score', values: spread(x.course.swing), range: [low, high], ramp: RAMPS.viridis.stops, lowLabel: 'Hardly changed', highLabel: 'Changed most', title: `How much ${word} changed`, meaning: ['The number is the highest point of each place’s curve less its lowest.', ...(plants ? ['Crops and trees that drop their leaves change the most. Evergreen woods, roofs and bare rock hardly do.', 'Water can light up too, from waves, weed and mud. That says nothing about the ground.'] : ['A place that stays the same all year is dark.'])], checks: checks.course, warning };
    }
    case 'high':
    case 'low': {
      const high = x.shown === 'high';
      const at = high ? x.course.highAt : x.course.lowAt;
      const swing = percentiles(x.course.swing, [0.1])[0];
      return { ...base, ...byTime(at, (k) => isoOf(Math.min(dayOf(last), x.steps.from + k * x.steps.days)), (i) => x.course.swing[i] > swing), title: `When ${word} was ${high ? 'highest' : 'lowest'}`, meaning: [`Each colour is the time at which a place was at its ${high ? 'highest' : 'lowest'}. The tenth of the area that changed least is left out, because its time would be chance.`, plants ? (high ? 'Fields with the same crop share a colour. An odd patch inside a field grew at another pace.' : 'With plant health, the lowest point is when the ground was bare. Dates near it are the ones to look at for marks in the soil.') : 'Neighbours with the same colour changed together.'], checks: checks.course, warning };
    }
    case 'parts': {
      const cut = [0, 1, 2, 3].map((k) => isoOf(x.steps.from + Math.round((k * x.steps.count) / 3) * x.steps.days - (k ? 1 : 0)));
      const part = (k: number): string => `${sayDate(k ? isoOf(dayOf(cut[k]) + 1) : cut[0]).replace(/ \d{4}$/, '')} to ${sayDate(k === 2 ? last : cut[k + 1]).replace(/ \d{4}$/, '')}`;
      return { ...base, kind: 'colour', rgb: x.course.thirds.map(spread) as [Float32Array, Float32Array, Float32Array], title: `${upper(word)} in three parts of the period`, meaning: [`Red is the average from ${part(0)}, green from ${part(1)} and blue from ${part(2)}.`, 'A red place was high early and low later. Yellow was high until the last part. Grey, white and black stayed as they were.', 'Each colour is stretched by itself, so compare places with each other and not one colour with another.'], checks: checks.course, warning };
    }
    case 'date': {
      const v = x.values[x.day];
      const beside = x.beside ? contrastMap(v, x.grid.width, x.grid.height, mark ?? 2) : null;
      const picked = x.looks.map((_, d) => d).filter((d) => x.typical[d][2] > x.typical[d][0]);
      const ends = picked.map((d) => percentiles(x.values[d], [0.02, 0.98], null, 4000));
      const reach = beside ? Math.max(...percentiles(beside, [0.02, 0.98]).map(Math.abs)) : 0;
      const range: [number, number] = beside ? [-reach, reach] : [Math.min(...ends.map((e) => e[0])), Math.max(...ends.map((e) => e[1]))];
      return {
        ...base, kind: 'score', values: spread(beside ?? v), range, ramp: beside ? RAMPS.grey.stops : m.ramp, lowLabel: beside ? 'Lower than beside it' : m.low || 'Low values', highLabel: beside ? 'Higher than beside it' : m.high || 'High values',
        title: `${upper(word)} on ${sayDate(dates[x.day])}`,
        meaning: [beside ? 'Shows how far each pixel lies above or below the ground beside it on this one date, which brings out thin lines.' : 'The colours mean the same on every date, so you can watch places rise and fall.', 'Blank places were under cloud or outside the picture on this date.'],
        checks: ['One date can mislead. A mark in the ground lasts for more than one.', m.misleads], warning: undefined,
      };
    }
  }
}

/** Puts another map of the same season on the screen. Nothing is read or followed again. */
export function showSeason(change: Partial<Pick<Season, 'shown' | 'day' | 'beside' | 'strongest'>>): void {
  const r = s.result.value;
  if (!r?.season) return;
  const next = { ...r.season, ...change };
  batch(() => {
    s.result.value = { ...seasonResult(s.scene.value!, next), inside: r.inside };
    if (next.shown !== r.season!.shown) {
      s.topShare.value = 1;
      s.onlyClass.value = null;
    }
    s.spots.value = [];
    revealLayer(s.layerId.value!);
  });
}

/** Opens the picture of one date beside the image on the map. */
export function openDay(x: Season, day: number, then: () => void): Promise<void> {
  const from = origins.get(x.looks[day].id);
  if (!from) return Promise.resolve();
  return whileBusy(
    `Opening ${sayDate(x.looks[day].date)}`,
    async (signal, report) => {
      await showSecond(from, signal, report);
      then();
    },
    () => void openDay(x, day, then),
  );
}

// ---------- Single places ----------

/** True while a click on the map should add a place to the chart. */
export const readingSeason = (): boolean => s.step.value === 'analyse' && s.openMethod.value === 'season' && s.methodFace.value === 'result' && Boolean(s.result.value?.season) && s.mapMode.value === 'none';

const courses = new WeakMap<Float32Array[], Map<string, PlaceCourse | null>>();

/** The whole season of one place. Null when it lies outside. */
export function courseAt(x: Season, at: LngLat): PlaceCourse | null {
  const known = courses.get(x.values) ?? new Map<string, PlaceCourse | null>();
  courses.set(x.values, known);
  const key = `${at.join()} ${x.looking.width} ${x.looking.inRow}`;
  if (!known.has(key)) {
    const p = lngLatToPixel(x.grid, at);
    known.set(key, p && followPlace(x.values, x.grid.width, x.grid.height, p.row * x.grid.width + p.col, daysOf(x), x.steps, x.ordinary, x.looking));
  }
  return known.get(key)!;
}

/** The date on which two places lay furthest apart, for how much pixels ordinarily stray on that date. */
export function mostApart(x: Season, a: PlaceCourse, b: PlaceCourse): { day: number; a: number; b: number; gap: number } | null {
  let best: { day: number; a: number; b: number; gap: number } | null = null;
  for (let d = 0; d < x.looks.length; d++) {
    const gap = Math.abs(a.values[d] - b.values[d]) / x.ordinary.scatter[d];
    if (gap === gap && (!best || gap > best.gap)) best = { day: d, a: a.values[d], b: b.values[d], gap };
  }
  return best;
}

/** What a result says about one pixel, beyond its number. */
export function sayMark(x: Season, course: PlaceCourse): string {
  const r = course.run;
  const clear = course.values.filter((v) => v === v).length;
  if (!course.curve) return `Clear on only ${clear} date${clear === 1 ? '' : 's'}, too few to say anything.`;
  if (!r || r.strength < FAINT) return 'Never clearly stood out from what is usual for it.';
  const [from, to] = [x.looks[r.from].date, x.looks[r.to].date];
  return `Stood out ${r.strength < 1.5 ? 'a little' : 'clearly'} ${from === to ? `on ${sayDate(from)}` : `from ${sayDate(from)} to ${sayDate(to)}`}, ${r.higher ? 'higher' : 'lower'} than ${x.looking.width === null ? 'usual' : 'the ground beside it'}, by ${trim(r.strength)} times the usual scatter.`;
}

/** The curves of the clicked places as a table for a spreadsheet. */
export function curvesFile(x: Season, letters: string[]): Blob {
  const places = s.spotReadings.value.map((p) => courseAt(x, p.at));
  const say = (v: number | undefined): string => (v === undefined || v !== v ? '' : String(Number(v.toPrecision(6))));
  const head = ['date', 'area_lower_quarter', 'area_middle', 'area_upper_quarter', ...places.flatMap((_, i) => [letters[i], `${letters[i]}_times_usual_scatter`])];
  const rows = x.looks.map((l, d) => [l.date, ...x.typical[d].map(say), ...places.flatMap((p) => [say(p?.values[d]), say(p?.strength[d])])]);
  return new Blob([[head, ...rows].map((r) => r.join(',')).join('\n') + '\n'], { type: 'text/csv' });
}

