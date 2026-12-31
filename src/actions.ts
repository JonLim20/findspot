import { batch, computed } from '@preact/signals';
import { tooCoarse } from './core/bandsets';
import { judgeTest } from './core/checks';
import type { BlockCache } from './core/blocks';
import { boxesOverlap, isGeographic, lngLatToPixel, sharedBox, pixelSizeM, pixelToLngLat, gridBox } from './core/geo';
import { inText, list, sayAlso, sayArea, sayDate, sayKm, sayShare, seasonGap, trim, sayWhen } from './core/describe';
import { CHANGE_COLOURS, CLASS_IDEAS, OWN_COLOURS } from './core/classColours';
import { nameGroups } from './core/groups';
import { examplesOf, writeExamples } from './core/examples';
import { computeMeasure, measureById, measureProblem, MEASURES, type Measure } from './core/measures';
import { HELPERS, measuresOf, patternName, SLOPE_NAME, suits, UNKNOWN, type GroupModel, type SavedModel, type TaughtModel } from './core/model';
import { readPattern } from './core/patterns';
import { paintComponent } from './core/pca';
import { lookedAt } from './core/named';
import { covers } from './core/outline';
import { NO_PRINT, PRINT_NUMBERS, printAt, PRINT_VALUES, type Prints } from './core/prints';
import { RAMPS } from './core/ramps';
import { PlainError } from './core/raster';
import { sayPixel } from './core/season';
import { largestPatches } from './core/spots';
import { countLabels, meanAndSd, percentiles, validMask } from './core/stats';
import { bestMeasure, pcaFirst } from './core/suggest';
import type { AlsoUsed, AnalysisResult, Band, ClassInfo, Grid, LngLat, LngLatBox, Scene } from './core/types';
import { topThreshold } from './core/render';
import { sayValue } from './core/units';
import { lower as midSentence } from './core/views';
import { SNIPPET_BANDS, type Snippets } from './core/snippets';
import { besideRing, sayOffset, type Offset } from './core/unusual';
import { cutShapes, FEWEST_SHAPES, formLimit, formMatch, formScore, measureShapes, middles, SMALLEST_SHAPE, type Form, type Shape, type ShapeTree } from './core/shapes';
import type { TrainingSet } from './core/forest';
import { checkLocalCloud, finestOf, loadCandidate, narrow, rankCandidates, searchImages, sensorById, type Candidate, type SensorId } from './sources/catalogue';
import { LAYOUTS, type BandLayout } from './sources/bandNames';
import { PRINTS_CREDIT } from './sources/fingerprints';
import { MANY_PIXELS, pixelsIn, stepFor, type Coarser } from './sources/detail';
import { loadLocal, openLocal, type LocalImage } from './sources/local';
import { readVectorFiles } from './sources/vectors';
import { choosePictures, expectLooks, glanceAt, judge, likeliest, loadMosaic, megabytes, megabytesFor, megabytesOf, passOf, pixelOf, usualBlend, type Choosing, type Glance, type MosaicSettings } from './sources/mosaic';
import { readToMatch, type ReadPart, type RunResample } from './sources/resampled';
import { moreInputs, settingsOf } from './alsoUse';
import { rememberWhatStays } from './goBack';
import { addKept, addLayer, layerName, revealLayer } from './layers';
import { readFor } from './moreBands';
import { fingerprintsOf } from './prints';
import { seenLand, seenTrees, seenResult } from './pixels';
import { oneInstead, type Raster } from './raster';
import { saySteepness } from './relief';
import { patchSize, rangeColours, unitFor } from './threshold';
import { sayTrees } from './trees';
import * as s from './state';
import { isOutOfDate } from './version';
import { runJob } from './worker/client';

const isAbort = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError';

/** Runs something slow with a progress bar, a Stop button and plain error messages. */
export async function whileBusy(title: string, work: (signal: AbortSignal, report: (p: number | null, label: string) => void) => Promise<void>, retry?: () => void): Promise<void> {
  const control = new AbortController();
  const cancel = (): void => control.abort();
  let over = false;
  s.problem.value = null;
  s.busy.value = { title, label: '', progress: null, cancel };
  try {
    await work(control.signal, (progress, label) => {
      // One of several downloads can still have something to say after another has failed.
      if (!over && !control.signal.aborted) s.busy.value = { title, label, progress, cancel };
    });
  } catch (e) {
    if (!isAbort(e) && !control.signal.aborted) {
      console.error(e);
      s.problem.value = await explain(title, e, retry);
    }
  } finally {
    over = true;
    s.busy.value = null;
  }
}

/** Puts an error in plain words. A reason that is known is already plain, unless something else lies behind it. */
async function explain(doing: string, e: unknown, retry?: () => void): Promise<s.Problem> {
  const known = e instanceof PlainError;
  if (known && e.cause === undefined) return { message: e.message, retry };
  if (await isOutOfDate()) return { message: 'Findspot was updated after you opened this page, and this part of the older version is no longer there. Save anything you still need, then load the page again.', reload: true };
  if (known) return { message: e.message, retry };
  return { message: 'Something went wrong, and it was not your doing. Trying again often helps.', retry, detail: `${doing}: ${e instanceof Error ? e.message : String(e)}` };
}

// ---------- Place ----------

/** Marks the area to look at. An outline goes with it only when the area was made from one. */
export function setArea(box: LngLatBox, name = '', study: s.StudyArea | null = null, found: LngLat | null = null): void {
  batch(() => {
    s.foundPlace.value = found && { name, at: found };
    s.markPlace.value = true;
    const changed = s.area.value?.join() !== box.join();
    s.area.value = box;
    s.placeName.value = name;
    s.studyArea.value = study;
    s.mapMode.value = 'none';
    if (changed) {
      s.candidates.value = null;
      s.mosaicByHand.value = new Map();
      s.mosaicCovers.value = new Map();
      s.coarser.value = 1;
      s.searchState.value = { state: 'idle' };
    }
  });
}

// ---------- Image ----------

export const today = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function monthsAgo(n: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() - n);
  return d.toISOString().slice(0, 10);
}

export function currentRange(): { from: string; to: string } {
  const r = s.dateRange.value;
  const sensor = sensorById(s.sensorId.value);
  if (r.preset === 'custom') return { from: r.from || monthsAgo(12), to: r.to || today() };
  if (r.preset === 'all') return { from: sensor.since || '1970-01-01', to: today() };
  return { from: monthsAgo({ recent: 3, year: 12, three: 36 }[r.preset]), to: today() };
}

/** Clears the list so that the next look at the Image step searches again. */
export function forgetSearch(): void {
  searchControl?.abort();
  batch(() => {
    s.candidates.value = null;
    s.searchState.value = { state: 'idle' };
  });
}

export function chooseSource(id: SensorId): void {
  batch(() => {
    if (s.sensorId.value !== id || !s.candidates.value) {
      forgetSearch();
      s.sensorId.value = id;
      // A stretch of time that suits one satellite can be empty for another, unless the user set the dates by hand.
      if (s.dateRange.value.preset !== 'custom') s.dateRange.value = { ...s.dateRange.value, preset: sensorById(id).usual };
    }
    s.sourceChosen.value = true;
  });
}

/** Changes one end of the dates by hand and keeps the other as it was. */
export function setDate(end: 'from' | 'to', value: string): void {
  if (!value) return;
  const now = { ...currentRange(), [end]: value };
  if (now.from > now.to) now[end === 'from' ? 'to' : 'from'] = value;
  s.dateRange.value = { preset: 'custom', ...now };
  forgetSearch();
}

let searchControl: AbortController | null = null;

/** How many of the likeliest pictures to check for cloud over the user's own area. */
const CHECKED = 12;

export async function search(): Promise<void> {
  const area = s.area.value;
  if (!area) return;
  searchControl?.abort();
  const control = (searchControl = new AbortController());
  s.searchState.value = { state: 'searching' };
  s.candidates.value = null;
  try {
    const { from, to } = currentRange();
    const sensor = sensorById(s.sensorId.value);
    const { found } = await searchImages(sensor, area, from, to, control.signal, (n) => {
      if (!control.signal.aborted) s.searchState.value = { state: 'searching', found: n };
    });
    if (found.length && sensor.hasCloud && !control.signal.aborted) s.searchState.value = { ...s.searchState.value, checking: true };
    const checked = await checkLocalCloud(found.slice(0, CHECKED), area, control.signal);
    if (control.signal.aborted) return;
    cloudChecked.clear();
    for (const c of checked) cloudChecked.add(c.id);
    batch(() => {
      s.candidates.value = rankCandidates([...checked, ...found.slice(CHECKED)], to);
      s.searchState.value = { state: 'idle' };
      s.searchCount.value++;
    });
  } catch (e) {
    if (control.signal.aborted) return;
    s.searchState.value = { state: 'failed', message: e instanceof PlainError ? e.message : 'The search did not work. Check your connection and try again.' };
  }
}

const cloudChecked = new Set<string>();

/** Checks cloud over the user's own area for pictures that have come into view, and fills it in where they stand. */
export async function checkInView(shown: Candidate[]): Promise<void> {
  const area = s.area.value;
  const fresh = shown.filter((c) => c.archive.cloudAsset && c.localCloud === undefined && !cloudChecked.has(c.id));
  if (!area || !fresh.length) return;
  for (const c of fresh) cloudChecked.add(c.id);
  const search = s.searchCount.value;
  const checked = new Map((await checkLocalCloud(fresh, area)).map((c) => [c.id, c]));
  if (s.searchCount.value === search && s.candidates.value) s.candidates.value = s.candidates.value.map((c) => checked.get(c.id) ?? c);
}

type Report = (p: number | null, label: string) => void;

/** Adds a guess at the time left to what is reported, once there is enough to go by and enough left to matter. */
export function withTimeLeft(report: (p: number, label: string) => void): (p: number, what: string) => void {
  const began = performance.now();
  return (p, what) => {
    const left = p > 0.08 ? ((performance.now() - began) / p) * (1 - p) : 0;
    report(p, left > 8000 ? `${what}, about ${left > 90_000 ? `${Math.round(left / 60_000)} minutes` : `${Math.ceil(left / 10_000) * 10} seconds`} left` : what);
  };
}

/** What it takes to open one picture of the area from the chosen source. */
export const opening = computed(() => {
  const area = s.area.value;
  const sensor = sensorById(s.sensorId.value);
  if (!area) return null;
  const own = finestOf(sensor, s.candidates.value ?? []);
  const finest = own * stepFor(area, own);
  const large = pixelsIn(area, finest) > MANY_PIXELS;
  const now: Coarser = large ? s.coarser.value : 1;
  const metresAt = (by: Coarser): number => Number((finest * by).toFixed(2));
  const at = { ...sensor, res: own };
  const first = s.candidates.value?.[0];
  const megabytes = first ? megabytesFor(first, area, metresAt(now), undefined, at) : megabytesOf(at, sensor.archives[0], area, metresAt(now));
  return { own, large, now, metresAt, pixels: pixelsIn(area, metresAt(now)), megabytes };
});

export function openCandidate(c: Candidate): Promise<void> {
  const coarser = opening.value?.now ?? 1;
  return whileBusy(
    `Opening ${c.date ? sayDate(c.date) : c.sensor.name}`,
    async (signal, report) => {
      const area = s.area.value!;
      const scene = await loadCandidate(c, area, { coarser, signal, onProgress: withTimeLeft(report) });
      batch(() => {
        s.isPractice.value = false;
        s.wholeBox.value = area;
        show(scene, { type: 'archive', candidate: c, coarser });
        s.step.value = 'look';
      });
    },
    () => void openCandidate(c),
  );
}

/** Opens a file the user picked, then asks them to confirm what its bands are. */
export function pickFile(file: File, purpose: 'main' | 'second' = 'main'): Promise<void> {
  return whileBusy('Opening your image', async (_signal, report) => {
    report(null, 'Reading the file on your computer');
    const image = await openLocal(file, file.name);
    let layout = image.guess.layout;
    const src = s.source.value;
    // A second date from the same sensor almost certainly has the same bands.
    if (purpose === 'second' && src?.type === 'file' && src.image.raster.bandCount === image.raster.bandCount) layout = src.layout;
    s.pendingFile.value = { image, layout, purpose };
  });
}

export function confirmFile(): Promise<void> {
  const p = s.pendingFile.value;
  if (!p) return Promise.resolve();
  return whileBusy('Opening your image', async (signal, report) => {
    report(null, 'Reading the bands');
    const reading = { signal, onProgress: (share: number) => report(share, 'Reading the bands') };
    if (p.purpose === 'second') {
      const main = s.scene.value!;
      if (!boxesOverlap(p.image.box, gridBox(main.grid))) throw new PlainError('This image shows a different place from the first one, so there is nothing to compare.');
      await showSecond({ type: 'file', image: p.image, layout: p.layout }, signal, report);
      s.pendingFile.value = null;
      return;
    }
    const part = studyPart(p.image);
    await showLocal(p.image, p.layout, part, reading);
    batch(() => {
      if (part) {
        s.placeName.value = s.studyArea.value!.name;
        s.wholeBox.value = p.image.box;
      }
      s.pendingFile.value = null;
      s.isPractice.value = false;
    });
  });
}

/** The part of a file that covers the study area. Null when there is no study area in it, and then all of it is read. */
export const studyPart = (image: LocalImage): LngLatBox | null => s.studyArea.value && sharedBox(s.studyArea.value.box, image.box);

async function showLocal(image: LocalImage, layout: BandLayout, area: LngLatBox | null, reading: { signal?: AbortSignal; onProgress?: (share: number) => void } = {}): Promise<void> {
  const scene = await loadLocal(image, layout, area, reading);
  batch(() => {
    s.area.value = gridBox(scene.grid);
    if (!area) {
      s.placeName.value = image.name;
      s.wholeBox.value = image.box;
    }
    s.candidates.value = null;
    s.mosaicCovers.value = new Map();
    show(scene, { type: 'file', image, layout });
    s.step.value = 'look';
  });
}

export const PRACTICE = { main: 'angkor-2026-01-02', earlier: 'angkor-2020-01-14' };

async function fetchPractice(name: string, signal: AbortSignal, report: (p: number | null, l: string) => void): Promise<LocalImage> {
  const res = await fetch(`${import.meta.env.BASE_URL}practice/${name}.tif`, { signal });
  if (!res.ok || !res.body) throw new PlainError('The practice image did not download. Check your connection and try again.');
  const total = Number(res.headers.get('content-length')) || 0;
  const parts: BlobPart[] = [];
  let got = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value as Uint8Array<ArrayBuffer>);
    got += value.length;
    report(total ? got / total : null, `${trim(got / 1e6)} MB`);
  }
  const date = name.slice(-10);
  const image = await openLocal(new Blob(parts), `Angkor, ${sayDate(date)}`, `Contains modified Copernicus Sentinel data ${date.slice(0, 4)}`);
  // The practice files are Sentinel-2 surface reflectance stored as whole numbers.
  image.guess = { ...image.guess, units: 'reflectance', scale: 1 / 10_000, date, notes: [] };
  image.sensorName = 'Sentinel-2';
  return image;
}

export function openPractice(): Promise<void> {
  return whileBusy('Fetching the practice image', async (signal, report) => {
    const image = await fetchPractice(PRACTICE.main, signal, report);
    await showLocal(image, image.guess.layout, null);
    batch(() => {
      s.placeName.value = 'Angkor, Cambodia';
      s.isPractice.value = true;
    });
  }, () => void openPractice());
}

export function openPracticeSecond(): Promise<void> {
  return whileBusy('Fetching the earlier practice image', async (signal, report) => {
    const image = await fetchPractice(PRACTICE.earlier, signal, report);
    await showSecond({ type: 'file', image, layout: image.guess.layout }, signal, report);
  }, () => void openPracticeSecond());
}

// ---------- Look ----------

/** Reads a smaller part of the same image again, in as much detail as the source allows. */
export function focusOn(box: LngLatBox): Promise<void> {
  const src = s.source.value;
  if (!src) return Promise.resolve();
  return whileBusy(
    'Reading this part of the image',
    async (signal, report) => {
      const keepView = s.viewId.value;
      if (src.type === 'file') {
        const name = s.placeName.value;
        await showLocal(src.image, src.layout, box, { signal, onProgress: (share) => report(share, 'Reading the bands') });
        s.placeName.value = name;
      } else {
        // The whole comes back as it was, and any part of it in all its detail.
        const coarser = (box === s.wholeBox.value && (src.type === 'mosaic' ? src.settings.coarser : src.coarser)) || 1;
        const scene =
          src.type === 'mosaic'
            ? await blend(src.chosen, box, { ...src.settings, coarser }, signal, report)
            : await loadCandidate(src.candidate, box, { coarser, signal, onProgress: withTimeLeft(report) });
        batch(() => {
          s.area.value = box;
          s.candidates.value = null;
          s.mosaicCovers.value = new Map();
          show(scene, src);
        });
      }
      s.viewId.value = keepView;
    },
    () => void focusOn(box),
  );
}

/** As many places as can be told apart on one chart. */
export const MOST_SPOTS = 4;

/** How a note about something the last click took away begins. The way to undo it stands beside it. */
export const REMOVED = 'Removed an';

let noteTimer = 0;
/** Says something on the map for a moment. */
export function sayOnMap(text: string): void {
  window.clearTimeout(noteTimer);
  s.mapNote.value = text;
  noteTimer = window.setTimeout(() => (s.mapNote.value = null), text.startsWith(REMOVED) ? 6000 : 2600);
}

function readingAt(scene: Scene, at: LngLat): Omit<s.SpotReading, 'id'> | null {
  const p = lngLatToPixel(scene.grid, at);
  if (!p) return null;
  const i = p.row * scene.grid.width + p.col;
  const values = scene.bands.filter((b) => b.key !== 'shade').map((b) => ({ key: b.key, label: b.label, value: b.data[i] }));
  return values.every((v) => Number.isFinite(v.value)) ? { at, values, looks: scene.mosaic?.looks[i] } : null;
}

/** Reads a place the user clicked and puts it beside the ones already read. A fifth place takes the spot of the fourth. */
export function readSpot(at: LngLat): void {
  const scene = s.scene.value;
  if (!scene) return;
  const read = readingAt(scene, at);
  if (!read) return sayOnMap(lngLatToPixel(scene.grid, at) ? 'There is no data at that spot' : 'That is outside your image');
  s.spotReadings.value = [...s.spotReadings.value.slice(0, MOST_SPOTS - 1), { id: s.newId(), ...read }];
}

/** Reads the same places again in another picture, so that dates can be compared at one spot. */
function readSpotsAgain(scene: Scene): void {
  s.spotReadings.value = s.spotReadings.value.flatMap((x) => {
    const read = readingAt(scene, x.at);
    return read ? [{ id: x.id, ...read }] : [];
  });
}

/** Runs the arithmetic of a new pixel size away from the page. */
export const resampler = (signal: AbortSignal): RunResample => (job, give, onProgress) => runJob('resample', job, onProgress, signal, give);

/** Reads any image that is or was open again, onto the pixels asked for. */
export function readerOf(source: s.Source, signal: AbortSignal, report: (p: number | null, label: string) => void): ReadPart {
  const cache: BlockCache = new Map();
  return (onto, slice = false) => {
    // The slices are counted by whoever asks for them.
    const say: Report = slice ? () => {} : report;
    const tell = withTimeLeft(say);
    if (source.type === 'mosaic') return blend(source.chosen, gridBox(onto), source.settings, signal, say, onto);
    if (source.type === 'archive') return loadCandidate(source.candidate, gridBox(onto), { onto, slice, signal, onProgress: tell });
    return loadLocal(source.image, source.layout, null, { onto, slice, cache: slice ? cache : undefined, signal, onProgress: (p) => tell(p, 'Reading the bands') });
  };
}

/** Opens a picture to compare with the one on the map, with the same pixels. */
export async function showSecond(source: s.Source, signal: AbortSignal, report: (p: number | null, label: string) => void): Promise<void> {
  const main = s.scene.value!;
  const { scene, plain } = await readToMatch(main, s.opened.value?.scene ?? main, readerOf(source, signal, report), { run: resampler(signal), signal, onProgress: (p) => report(p, 'Giving it the same pixels as the first') });
  batch(() => {
    if (s.opened.value) s.opened.value = { ...s.opened.value, second: plain };
    s.second.value = { scene, source };
  });
}

/** Opens a picture in place of the one before it. */
export function show(scene: Scene, from: s.Source | null): void {
  batch(() => {
    s.showScene(scene, from);
    rememberWhatStays();
    readSpotsAgain(scene);
  });
}

/** The pictures just before and after the open one, among those that pass the filters of the Image step. */
export const neighbours = computed((): { earlier: Candidate | null; later: Candidate | null } | null => {
  const src = s.source.value;
  const all = s.candidates.value;
  if (src?.type !== 'archive' || !all || !src.candidate.date || src.candidate.sensor.id !== s.sensorId.value) return null;
  const { id, date } = src.candidate;
  const list = narrow(all, { months: s.months.value, maxCloud: s.maxCloud.value, sort: 'oldest' }).filter((c) => c.id !== id);
  return { earlier: list.filter((c) => c.date! < date!).at(-1) ?? null, later: list.find((c) => c.date! > date!) ?? null };
});

// ---------- Analyse ----------

/** Bands that carry information for the pattern methods. */
export function analysisBands(scene: Scene): Band[] {
  const all = scene.bands.filter((b) => b.key !== 'shade');
  const kept = all.filter((b) => !s.bandsLeftOut.value.includes(b.key));
  return kept.length ? kept : all;
}

export const cloudMask = (scene: Scene): Uint8Array | null => (s.hideCloud.value ? scene.cloud : null);
/** What the methods leave out: cloud, and everything outside the study area. Both dates of a comparison share one grid. */
export const hideMask = (scene: Scene): Uint8Array | null => combine(cloudMask(scene), s.outside.value);

/** Adds up how much ground each class holds. Classes that the user has coloured before get the same colour again. */
export function classTable(labels: Uint8Array, grid: Grid, names: (Omit<ClassInfo, 'usual' | 'share' | 'areaM2'> & { usual?: string })[]): ClassInfo[] {
  const counts = countLabels(labels);
  const total = labels.length - counts[0] || 1;
  const px = pixelSizeM(grid);
  const chosen = s.classColours.peek();
  return names.map((n) => ({ ...n, color: (n.same && chosen[n.same]) || n.color, usual: n.usual ?? n.color, share: counts[n.value] / total, areaM2: counts[n.value] * px.x * px.y }));
}

/** Puts a new result on the map and opens its card. */
export function showResult(r: AnalysisResult): void {
  const study = r.method !== 'outline' && s.outside.value ? s.studyArea.value : null;
  batch(() => {
    addLayer(study ? { ...r, inside: { name: study.name, areas: study.areas } } : r);
    s.mapMode.value = 'none';
    s.methodFace.value = 'result';
    s.showing.value = 'result';
  });
}

/** The strongest patterns come first, whatever the user is after, until the user chooses something else. */
export function highlightChoice(scene: Scene): string {
  const chosen = s.highlightMeasure.value;
  if (chosen === 'pca') return 'pca';
  if (chosen && !measureProblem(measureById(chosen), scene)) return chosen;
  return pcaFirst(scene) ? 'pca' : (bestMeasure(s.goal.value, scene)?.id ?? 'pca');
}

export function runHighlight(): Promise<void> {
  const scene = s.scene.value!;
  const id = highlightChoice(scene);
  return whileBusy('Highlighting', async (signal, report) => {
    const hide = hideMask(scene);
    if (id === 'pca') {
      const bands = analysisBands(scene);
      const { components, explained, loadings, mean, sd, pattern } = await runJob('pca', { bands: bands.map((b) => b.data), hide, width: scene.grid.width }, report, signal);
      while (components.length < 3) components.push(components[0]);
      const keys = bands.map((b) => b.key);
      showResult(
        componentOf(scene, {
          method: 'highlight',
          title: 'Strongest patterns',
          technical: 'Principal component analysis (PCA)',
          grid: scene.grid,
          kind: 'colour',
          rgb: components.slice(0, 3) as [Float32Array, Float32Array, Float32Array],
          pca: { bands: keys, mean, sd, explained, loadings, pattern, shown: 1 },
          meaning: [],
          checks: [],
          settings: { score: 'pca', bands: keys },
          figures: { explained, loadings, pattern, bands: keys },
        }, 1),
      );
      return;
    }
    report(0.5, 'Scoring every pixel');
    const m = measureById(id);
    const values = computeMeasure(m, scene);
    if (hide) for (let i = 0; i < values.length; i++) if (hide[i]) values[i] = NaN;
    const [lo, hi] = percentiles(values, [0.02, 0.98]);
    showResult({
      method: 'highlight',
      title: m.name,
      technical: m.technical,
      grid: scene.grid,
      kind: 'score',
      values,
      range: [lo, hi],
      ramp: m.ramp,
      lowLabel: m.low || 'Low values',
      highLabel: m.high || 'High values',
      meaning: [m.what, ...(m.high ? [`High scores mean ${lower(m.high)}. Low scores mean ${lower(m.low)}.`] : [])],
      checks: [m.misleads],
      settings: { score: id },
      figures: { range: [lo, hi] },
    });
  });
}

/** The result of a principal component analysis as one of its components, or as the first three in colour. */
function componentOf(scene: Scene, r: AnalysisResult, shown: number | 'mix'): AnalysisResult {
  const p = r.pca!;
  const first = r.rgb![0];
  const base = { method: r.method, title: r.title, technical: r.technical, grid: r.grid, rgb: r.rgb, figures: r.figures, inside: r.inside };
  const checks = ['A pattern here is only a difference. Compare it with the natural colour view to see what causes it.', 'Bright and dark have no meaning of their own. The whole picture could be turned round and would say the same.'];
  if (shown === 'mix') {
    const three = Math.min(3, p.explained.length);
    return {
      ...base,
      kind: 'colour',
      pca: { ...p, shown },
      meaning: [`These colours hold ${sayShare(p.explained.slice(0, three).reduce((a, b) => a + b, 0))} of all the variation in your image.`, 'The colours have no fixed meaning. Look for shapes and edges that you could not see before.'],
      checks,
      settings: { score: 'pca', shown: 'first three in colour', bands: p.bands },
    };
  }
  const bands = p.bands.map((k) => scene.bands.find((b) => b.key === k)!);
  const values = shown <= 3 ? r.rgb![shown - 1] : paintComponent(bands.map((b) => b.data), p, p.loadings[shown - 1], (i) => first[i] === first[i]);
  const reading = readPattern(p.loadings[shown - 1], bands);
  const [lo, hi] = percentiles(values, [0.02, 0.98]);
  return {
    ...base,
    kind: 'score',
    pca: { ...p, shown },
    values,
    range: [lo, hi],
    ramp: RAMPS.grey.stops,
    lowLabel: reading.low,
    highLabel: reading.high,
    meaning: [reading.about, ...(reading.often ? [reading.often] : [])],
    checks,
    settings: { score: 'pca', shown: `component ${shown}`, bands: p.bands },
  };
}

/** Puts another component of the same analysis on the map, to try. Nothing is worked out again but its picture. */
export function showComponent(shown: number | 'mix'): void {
  const r = s.result.value;
  if (!r?.pca) return;
  batch(() => {
    addLayer(componentOf(s.scene.value!, r, shown));
    revealLayer(s.layerId.value!);
  });
}

/** The principal component analysis whose components can be added as layers. */
export const analysed = (): AnalysisResult | null => (s.result.value?.pca ? s.result.value : (s.results.value.find((l) => l.result.pca)?.result ?? null));

/** Adds a component as a layer over everything else. */
export function addComponent(shown: number | 'mix'): void {
  const r = analysed();
  if (r) addKept(componentOf(s.scene.value!, r, shown));
}

/** Renames a group. Giving it the name of another group joins the two, as specialists do after asking for too many. */
export function renameGroup(value: number, name: string): void {
  const r = s.result.value;
  const to = name.trim();
  if (!r?.classes || !r.labels || !to) return;
  const twin = r.classes.find((c) => c.value !== value && c.name.toLowerCase() === to.toLowerCase());
  if (!twin) {
    s.result.value = { ...r, classes: r.classes.map((c) => (c.value === value ? { ...c, name: to } : c)) };
    return;
  }
  const gone = r.classes.find((c) => c.value === value)!;
  const joined = r.settings.joined ? `${r.settings.joined}, ` : '';
  batch(() => {
    s.onlyClass.value = null;
    s.result.value = {
      ...r,
      labels: r.labels!.map((l) => (l === value ? twin.value : l)),
      model: r.model?.method === 'group' ? { ...r.model, of: r.model.of.map((c) => (c === value - 1 ? twin.value - 1 : c)) } : r.model,
      classes: r.classes!.filter((c) => c.value !== value).map((c) => (c.value === twin.value ? { ...c, share: c.share + gone.share, areaM2: c.areaM2 + gone.areaM2 } : c)),
      settings: { ...r.settings, joined: `${joined}${gone.name} into ${twin.name}` },
    };
  });
}

/** Gives classes of a result other colours, by the value of the class. */
export function recolour(id: number, colours: ReadonlyMap<number, string>): void {
  const l = s.results.peek().find((x) => x.id === id);
  if (!l?.result.classes) return;
  // The colours of a copy are its own. They say nothing about later results or about the examples.
  const changed = l.copy ? [] : l.result.classes.filter((c) => colours.has(c.value));
  const kept = { ...s.classColours.peek() };
  for (const c of changed) {
    if (!c.same) continue;
    const color = colours.get(c.value)!;
    if (color === c.usual) delete kept[c.same];
    else kept[c.same] = color;
  }
  batch(() => {
    s.classColours.value = kept;
    s.changeLayer(id, { result: { ...l.result, classes: l.result.classes!.map((c) => ({ ...c, color: colours.get(c.value) ?? c.color })) } });
    // The examples on the map have the colours of their classes too.
    for (const c of changed) if (c.taught !== undefined) recolourTaught(c.taught, colours.get(c.value)!);
  });
}

/** Gives a class of the user's examples another colour, also in the map that was made from them. */
export function recolourTaught(id: number, color: string): void {
  batch(() => {
    s.teachClasses.value = s.teachClasses.peek().map((c) => (c.id === id ? { ...c, color } : c));
    for (const { id: layer, result, copy } of s.results.peek()) {
      if (!copy && result.classes?.some((c) => c.taught === id && c.color !== color)) s.changeLayer(layer, { result: { ...result, classes: result.classes.map((c) => (c.taught === id ? { ...c, color } : c)) } });
    }
  });
}

const lower = (t: string): string => t.charAt(0).toLowerCase() + t.slice(1);

/** The facts about an image that whoever uses a model later needs to know. */
const imageOf = (scene: Scene): SavedModel['image'] => {
  const { x, y } = pixelSizeM(scene.grid);
  const pixel = Number(Math.sqrt(x * y).toPrecision(6));
  return { sensorId: scene.sensorId, sensorName: scene.sensorName, kind: scene.kind, units: scene.units, date: scene.date, pixel, onMap: isGeographic(scene.grid.proj) ? pixel : scene.grid.resX };
};
const bandsIn = (scene: Scene): SavedModel['bands'] => scene.bands.filter((b) => b.key !== 'shade').map(({ key, label }) => ({ key, label }));

/** The image that a model learned from, in a few words. */
export const learnedOn = ({ image }: SavedModel): string => `${image.sensorName === UNKNOWN ? 'an image of yours' : image.sensorName}${image.date ? `, ${sayDate(image.date)}` : ''}`;

/** Whether an opened model can be used with the open image. */
export const suitsHere = (m: SavedModel, scene: Scene) => suits(m, scene, imageOf(scene).pixel);

/** The bands that a model looks at, from this image. Stops with the reason when it cannot be used here. */
function bandsFor(m: SavedModel, scene: Scene): Band[] {
  const { problem } = suitsHere(m, scene);
  if (problem) throw new PlainError(`This cannot be used with this image. ${problem}`);
  return m.used.map((k) => scene.bands.find((b) => b.key === k)!);
}

/** Sorts the image into groups that were found in another one. */
function sortAgain({ model }: s.Opened<GroupModel>): Promise<void> {
  const scene = s.scene.value!;
  return whileBusy('Sorting into your saved groups', async (signal, report) => {
    const bands = bandsFor(model, scene);
    const { width, height } = scene.grid;
    const r = await runJob('group', { bands: bands.map((b) => b.data), hide: hideMask(scene), k: model.of.length, known: model.sorting, tidy: s.tidy.value, width, height }, report, signal);
    const labels = r.labels.map((l) => (l ? model.of[l - 1] + 1 : 0));
    const classes = classTable(labels, scene.grid, model.classes.map((c, i) => ({ value: i + 1, name: c.name, color: c.color })));
    const empty = classes.filter((c) => c.share === 0);
    showResult({
      method: 'group',
      title: `${classes.length} saved groups`,
      technical: 'K-means clustering, with centres from another image',
      grid: scene.grid,
      kind: 'classes',
      labels,
      classes,
      meaning: [
        `Every pixel went to the nearest of the groups that were found in another image (${learnedOn(model)}). A colour means the same kind of ground in both maps.`,
        ...(empty.length ? [`Nothing here belongs to ${list(empty.map((c) => c.name))}.`] : []),
      ],
      checks: [
        'Ground that the first image did not have goes to the group it is least unlike, and nothing marks it. If a group looks wrong here, look for new groups instead.',
        'Light, haze and season change what the same ground reflects. Check a few places in each group against the picture.',
      ],
      settings: { groups: classes.length, tidy: s.tidy.value, bands: model.used, groups_found_in: learnedOn(model) },
      // Joined groups have several rows here, and the table shows the first.
      figures: { centres: classes.map((_, i) => r.centres[model.of.indexOf(i)]), bands: model.used },
      model,
    });
  });
}

export function runGroup(): Promise<void> {
  const known = s.sorted.value;
  if (known) return sortAgain(known);
  const scene = s.scene.value!;
  const k = s.groupCount.value;
  return whileBusy('Sorting into groups', async (signal, report) => {
    const one = await oneInstead('group', signal, report);
    if (one) return groupOne(one, k, signal, report);
    const bands = analysisBands(scene);
    const { width, height } = scene.grid;
    const r = await runJob('group', { bands: bands.map((b) => b.data), hide: hideMask(scene), k, tidy: s.tidy.value, width, height }, report, signal);
    const names = nameGroups(r.centres, bands, scene.units);
    const order = names.map((_, i) => i).sort((a, b) => names[a].order - names[b].order);
    const guessed = names.some((n) => n.guessed);
    showResult({
      method: 'group',
      title: `${k} groups`,
      technical: 'K-means clustering',
      grid: scene.grid,
      kind: 'classes',
      labels: r.labels,
      classes: classTable(r.labels, scene.grid, order.map((i) => ({ value: i + 1, name: names[i].name, color: names[i].color, same: names[i].guessed ? `group ${names[i].name}` : undefined }))),
      meaning: [
        'Pixels with the same colour look alike to the satellite.',
        guessed
          ? 'The names are Findspot’s guesses, which is why they end in a question mark. Rename them once you know better.'
          : 'Findspot cannot guess what these groups are, so you can name them yourself.',
        ...(names.some((n) => n.shared) ? ['Groups that share a name are numbered from the darkest ground to the brightest, and their colours follow.'] : []),
      ],
      checks: ['One group can mix different things that reflect light in the same way, such as pale soil and rooftops.', 'Check a few places in each group against the picture before you trust its name.'],
      settings: { groups: k, tidy: s.tidy.value, bands: bands.map((b) => b.key) },
      figures: { centres: r.centres, bands: bands.map((b) => b.key) },
      model: { method: 'group', bands: bandsIn(scene), used: bands.map((b) => b.key), image: imageOf(scene), saved: today(), classes: names.map((n) => ({ name: n.name, color: n.color })), sorting: r.sorting, of: names.map((_, i) => i) },
    });
  });
}

/** Sorts the values of one raster into groups, from the lowest to the highest. There is no model to save, because other images have no such raster yet. */
async function groupOne(one: Raster, k: number, signal: AbortSignal, report: Report): Promise<void> {
  const { width, height } = one.grid;
  const r = await runJob('group', { bands: [one.values], hide: one.hide, k, tidy: s.tidy.value, width, height }, report, signal);
  const order = r.centres.map((_, i) => i).sort((a, b) => r.centres[a][0] - r.centres[b][0]);
  // Named by their place in the order. What a value stands for is for the user to say.
  const colours = rangeColours(one.ramp, k);
  const unit = unitFor(one);
  showResult({
    method: 'group',
    title: `${k} groups`,
    technical: 'K-means clustering',
    raster: { name: one.name },
    grid: one.grid,
    kind: 'classes',
    labels: r.labels,
    classes: classTable(r.labels, one.grid, order.map((i, n) => ({ value: i + 1, name: `Group ${n + 1}, around ${sayValue(r.centres[i][0], unit)}`, color: colours[n], same: `group ${n + 1} of ${k} in ${one.name}` }))),
    credit: one.credit,
    meaning: [`Pixels with the same colour have much the same value of ${midSentence(one.name)}. The groups are numbered from the lowest to the highest.`, 'You can name them yourself, once you know what they are.'],
    checks: ['One raster says one thing about the ground. Two kinds of ground with the same value end up in one group.', 'Check a few places in each group against the picture before you give it a name.'],
    settings: { groups: k, tidy: s.tidy.value, raster: one.name },
    figures: { centres: r.centres },
  });
}

/** Fewest examples per class before Teach can run. */
export const MIN_EXAMPLES = 5;

export function examplesInside(scene: Scene): Map<number, { col: number; row: number }[]> {
  const out = new Map<number, { col: number; row: number }[]>();
  for (const c of s.teachClasses.value) out.set(c.id, []);
  for (const e of s.examples.value) {
    const p = lngLatToPixel(scene.grid, e.at);
    if (p) out.get(e.classId)?.push(p);
  }
  return out;
}

/** What the example pixels of a trained model reflect, each with its class. */
const knownPixels = new WeakMap<TaughtModel, Set<string>>();

/**
 * The examples in the image that the trained model does not have yet. After saving a model, the examples it learned from
 * are often still on the map, and they must not count twice.
 */
export function newExamples(scene: Scene): ReturnType<typeof examplesInside> {
  const inside = examplesInside(scene);
  const t = s.trained.value;
  const bands = t?.model.used.map((k) => scene.bands.find((b) => b.key === k)?.data);
  if (!t || !bands?.every((b) => b !== undefined)) return inside;
  let known = knownPixels.get(t.model);
  if (!known) {
    const { x, y, features } = t.model.training;
    known = new Set(Array.from(y, (c, i) => `${c} ${x.subarray(i * features, i * features + bands.length).join()}`));
    knownPixels.set(t.model, known);
  }
  const { width, height } = scene.grid;
  const has = known;
  return new Map(
    [...inside].map(([id, list]) => {
      const c = t.ids.indexOf(id);
      return [id, c < 0 ? list : list.filter(({ col, row }) => !(col < width && row < height && has.has(`${c} ${bands.map((b) => b[row * width + col]).join()}`)))];
    }),
  );
}

/** Replaces the examples, and remembers the ones before so that this can be undone. */
export function changeExamples(next: s.Example[]): void {
  batch(() => {
    s.exampleHistory.value = [...s.exampleHistory.value.slice(-99), { examples: s.examples.value, classes: s.teachClasses.value }];
    s.examples.value = next;
    s.unsavedExamples.value = true;
  });
}

export function undoExample(): void {
  const past = s.exampleHistory.value;
  if (!past.length) return;
  const before = past.at(-1)!;
  const now = s.teachClasses.value;
  // A removed class comes back in its place. Names and colours changed since then stay as they are.
  const back = before.classes.map((c) => now.find((x) => x.id === c.id) ?? c);
  // A newer class stays if it is still empty. If it has examples, it came with the file whose opening is being undone.
  const newer = now.filter((x) => !before.classes.some((c) => c.id === x.id) && !s.examples.value.some((e) => e.classId === x.id));
  batch(() => {
    s.examples.value = before.examples;
    s.teachClasses.value = [...back, ...newer].slice(0, MOST_CLASSES);
    s.exampleHistory.value = past.slice(0, -1);
    s.unsavedExamples.value = true;
  });
}

export function removeClass(id: number): void {
  batch(() => {
    changeExamples(s.examples.value.filter((e) => e.classId !== id));
    s.teachClasses.value = s.teachClasses.value.filter((c) => c.id !== id);
    if (s.teachActive.value === id) s.mapMode.value = 'none';
  });
}

/** Takes away one example. A click near it can mean a new one beside it, so the map says what went. */
export function removeExample(id: number): void {
  const gone = s.examples.value.find((e) => e.id === id);
  if (!gone) return;
  changeExamples(s.examples.value.filter((e) => e !== gone));
  const c = s.teachClasses.value.find((x) => x.id === gone.classId);
  sayOnMap(`${REMOVED} example${c ? ` of ${c.name}` : ''}`);
}

export function addExampleAt(at: LngLat): void {
  const scene = s.scene.value;
  if (!scene || s.teachActive.value === null) return;
  const p = lngLatToPixel(scene.grid, at);
  if (!p) return sayOnMap('That is outside your image');
  if (cloudMask(scene)?.[p.row * scene.grid.width + p.col]) return sayOnMap('That spot is hidden by cloud');
  changeExamples([...s.examples.value, { id: s.newId(), classId: s.teachActive.value, at }]);
}

/** Every example with its class, as a file for QGIS or for opening here again. */
export function examplesFile(): Blob {
  const classes = new Map(s.teachClasses.value.map((c) => [c.id, c]));
  const list = s.examples.value.flatMap((e) => {
    const c = classes.get(e.classId);
    return c ? [{ name: c.name, color: c.color, at: e.at }] : [];
  });
  return new Blob([writeExamples(list)], { type: 'application/geo+json' });
}

/** Adds examples from the points in a file to the ones already there. Classes with the same name are joined. */
export async function openExamples(files: File[]): Promise<void> {
  try {
    const { layers, failed } = await readVectorFiles(files);
    if (!layers.length) throw new PlainError(failed.join(' ') || 'This file holds no points.');
    const found = examplesOf(layers.flatMap((l) => l.features.map((f) => ({ geometry: f.shape, properties: f.properties }))));
    const classes = [...s.teachClasses.value];
    const byName = new Map(classes.map((c) => [c.name.toLowerCase(), c]));
    const added: s.Example[] = [];
    for (const e of found) {
      let c = byName.get(e.name.toLowerCase());
      if (!c) {
        if (classes.length >= MOST_CLASSES) throw new PlainError(`This file has more classes than Findspot can keep apart, which is ${MOST_CLASSES}. Join some of them first.`);
        const color = freeColour(classes, e.name, e.color);
        c = { id: s.newId(), name: e.name, color, usual: color };
        classes.push(c);
        byName.set(e.name.toLowerCase(), c);
      }
      added.push({ id: s.newId(), classId: c.id, at: e.at });
    }
    const scene = s.scene.value!;
    const outside = added.filter((e) => !lngLatToPixel(scene.grid, e.at)).length;
    batch(() => {
      s.problem.value = outside ? { message: outside === added.length ? 'None of these examples lie inside this image, so they cannot teach it anything. They are kept in case you open another image.' : `${outside} of the ${added.length} examples lie outside this image and will not be used.` } : null;
      changeExamples([...s.examples.value, ...added]);
      s.teachClasses.value = classes;
      s.mapMode.value = 'none';
    });
  } catch (e) {
    if (!(e instanceof PlainError)) console.error(e);
    s.problem.value = { message: e instanceof PlainError ? e.message : 'This file could not be read.' };
  }
}

/** The classes with enough examples to learn from, in the image or in the trained model that is open. Those of the model come first, in its order. */
export const taughtClasses = (scene: Scene): s.TeachClass[] => {
  const inside = newExamples(scene);
  const saved = s.savedExamples.value;
  const enough = s.teachClasses.value.filter((c) => (inside.get(c.id)?.length ?? 0) + (saved.get(c.id) ?? 0) >= MIN_EXAMPLES);
  return [...[...saved.keys()].flatMap((id) => enough.find((c) => c.id === id) ?? []), ...enough.filter((c) => !saved.has(c.id))];
};

/** Each click teaches the pixel and its eight neighbours, as far as they are in the image. */
function patchAround({ col, row }: { col: number; row: number }, { width, height }: Grid): { col: number; row: number }[] {
  return [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ col: col + dx, row: row + dy }))).filter((p) => p.col >= 0 && p.row >= 0 && p.col < width && p.row < height);
}

/** How much the ground at every new example looks like each snippet, of this image or of the one that a trained model learned from. */
interface TaughtLikeness {
  snippets: Snippets;
  /** Where the scores of a pixel begin. */
  at: Map<number, number>;
  scores: Float32Array;
}

async function likenessOfExamples(scene: Scene, bands: Float32Array[], hide: Uint8Array | null, known: Snippets | null, report: Report, signal: AbortSignal): Promise<TaughtLikeness> {
  const { width, height } = scene.grid;
  const inside = newExamples(scene);
  const places = new Set(taughtClasses(scene).flatMap((c) => inside.get(c.id)!.flatMap((p) => patchAround(p, scene.grid).map(({ col, row }) => row * width + col))));
  const { snippets, scores } = await runJob('snippets', { bands, hide, known, places: Int32Array.from(places), width, height }, report, signal);
  return { snippets, scores, at: new Map([...places].map((place, i) => [place, i * SNIPPET_BANDS])) };
}

/** What a pixel has besides its bands: how much it looks like each snippet, and the fingerprints. */
interface Besides {
  likes: TaughtLikeness | null;
  prints: Prints | null;
}

/** Reads what lies under the examples. A trained model adds the pixels that it learned from. "fresh" counts the examples it did not have yet. */
export function buildTraining(scene: Scene, bands: Float32Array[], hide: Uint8Array | null, { likes, prints }: Besides = { likes: null, prints: null }, known: { training: TrainingSet; ids: number[] } | null = null): { training: TrainingSet; classes: s.TeachClass[]; fresh: number } {
  const inside = newExamples(scene);
  const classes = taughtClasses(scene);
  const F = bands.length + (likes ? SNIPPET_BANDS : 0) + (prints?.numbers.length ?? 0);
  const x: number[] = [];
  const y: number[] = [];
  const group: number[] = [];
  let g = 0;
  let fresh = 0;
  classes.forEach((c, ci) => {
    const own = known?.ids.indexOf(c.id) ?? -1;
    const renumbered = new Map<number, number>();
    known?.training.y.forEach((k, i) => {
      if (k !== own) return;
      const row = known.training.x.subarray(i * F, (i + 1) * F);
      for (const v of row) x.push(v);
      y.push(ci);
      const click = known.training.group[i];
      if (!renumbered.has(click)) renumbered.set(click, g++);
      group.push(renumbered.get(click)!);
    });
  });
  classes.forEach((c, ci) => {
    for (const p of inside.get(c.id)!) {
      const start = y.length;
      for (const { col, row } of patchAround(p, scene.grid)) {
        const i = row * scene.grid.width + col;
        if (hide?.[i] || !bands.every((b) => Number.isFinite(b[i]))) continue;
        const print = prints ? printAt(prints, col, row) : 0;
        if (prints && prints.numbers[0][print] === NO_PRINT) continue;
        for (const b of bands) x.push(b[i]);
        if (likes) x.push(...likes.scores.subarray(likes.at.get(i)!, likes.at.get(i)! + SNIPPET_BANDS));
        if (prints) for (const n of prints.numbers) x.push(PRINT_VALUES[n[print] + 128]);
        y.push(ci);
        group.push(g);
      }
      if (y.length === start) continue;
      g++;
      fresh++;
    }
  });
  return { training: { x: Float32Array.from(x), y: Uint8Array.from(y), group: Int32Array.from(group), features: F, classes: classes.length }, classes, fresh };
}

/** Whether Teach is set to learn in the way that a model already did. */
const sameWay = ({ learnt }: TaughtModel): boolean => (s.teachBy.value === 'svm' ? learnt.machine !== undefined && s.teachSetting.value === null : learnt.trees?.roots.length === s.teachTrees.value);

/** Whether a trained model labels the image as it is. Otherwise it goes on learning, from its own examples and the new ones. */
export const usesAsItIs = (scene: Scene): boolean => {
  const t = s.trained.value;
  if (!t || !sameWay(t.model)) return false;
  const classes = taughtClasses(scene);
  const inside = newExamples(scene);
  return classes.length === t.ids.length && classes.every((c, i) => c.id === t.ids[i] && !inside.get(c.id)?.length);
};

/** Everything a decision goes by. A trained model brings its own choice, and otherwise the settings of Teach decide. */
async function featuresFor(scene: Scene, model: TaughtModel | null, signal: AbortSignal, report: (p: number | null, label: string) => void) {
  // Examples from outside the study area still teach what their kind of ground looks like.
  const cloud = cloudMask(scene);
  const bands = model ? bandsFor(model, scene) : analysisBands(scene);
  // Ready-made indices help the method learn from few examples.
  const usable = new Set(bands.map((b) => b.key));
  const extra: Measure[] = model ? measuresOf(model) : MEASURES.filter((m) => HELPERS.includes(m.id) && m.kinds.includes(scene.kind) && m.needs.every((k) => usable.has(k)) && !measureProblem(m, scene));
  const { width, height } = scene.grid;
  const texture: s.Texture = model ? (model.snippets ? 'snippets' : model.scale ? 'rough' : 'off') : s.teachTexture.value;
  const ground = texture === 'rough' ? await runJob('texture', { bands: bands.map((b) => b.data), hide: cloud, scale: model?.scale, width, height }, report, signal) : null;
  const likes = texture === 'snippets' ? await likenessOfExamples(scene, bands.map((b) => b.data), cloud, model?.snippets ?? null, report, signal) : null;
  const read = (model ? model.prints : s.teachPrints.value) ? await fingerprintsOf(scene, signal, report) : null;
  const more = await moreInputs('teach', scene, bands, cloud, signal, report, model);
  if (model?.prints && !read) throw new PlainError('This model goes by satellite fingerprints, and there are none of this place. They cover land and the water near it.');
  return {
    bands,
    extra,
    texture,
    scale: ground?.scale ?? null,
    values: [...bands.map((b) => b.data), ...extra.map((m) => computeMeasure(m, scene)), ...(ground ? [ground.rough, ground.even] : []), ...more.patterns, ...more.slope],
    names: [...bands.map((b) => b.label), ...extra.map((m) => m.name), ...(ground ? ['How rough the ground looks', 'How even the ground looks'] : []), ...more.patterns.map((_, i) => patternName(i)), ...more.slope.map(() => SLOPE_NAME)],
    likes,
    read,
    more,
  };
}

export function runTeach(): Promise<void> {
  const scene = s.scene.value!;
  const open = s.trained.value;
  const old = open?.model ?? null;
  return whileBusy(open && usesAsItIs(scene) ? 'Using your trained model' : 'Learning from your examples', async (signal, report) => {
    if (taughtClasses(scene).length < 2) throw new PlainError(`Findspot needs at least two classes with ${MIN_EXAMPLES} examples each, inside the picture and away from cloud.`);
    const hide = hideMask(scene);
    const { bands, extra, texture, scale, values: features, names, likes, read, more } = await featuresFor(scene, old, signal, report);
    const prints = read?.prints ?? null;
    const { width, height } = scene.grid;
    const cloud = cloudMask(scene);
    const built = buildTraining(scene, features, cloud, { likes, prints }, open && { training: open.model.training, ids: open.ids });
    const { classes, fresh } = built;
    // Nothing new to learn from, so the model labels the image just as it was saved.
    const asItIs = old !== null && fresh === 0 && sameWay(old) && classes.length === open!.ids.length && classes.every((c, i) => c.id === open!.ids[i]);
    const training = asItIs ? old.training : built.training;
    const svm = s.teachBy.value === 'svm';
    const trees = s.teachTrees.value;
    const r = await runJob('teach', { bands: features, snippets: likes && { snippets: likes.snippets, cloud }, prints, hide, training, by: svm ? { learner: 'svm', setting: s.teachSetting.value } : { learner: 'forest', trees }, known: asItIs ? old.learnt : null, tidy: s.tidy.value, width, height }, report, signal);
    const { confusion, importance } = r.test ?? old!;
    const own = r.learnt.machine;
    const clicks = new Set(training.group).size;
    const machine = r.test?.machine ?? (own && old?.setting ? { cost: old.setting.cost, gamma: own.gamma, vectors: own.starts[own.classes], clicks: old.setting.clicks } : undefined);

    const right = confusion.reduce((a, row, i) => a + row[i], 0);
    const tested = confusion.flat().reduce((a, b) => a + b, 0);
    let worst = { n: 0, a: 0, b: 0 };
    confusion.forEach((row, a) => row.forEach((n, b) => a !== b && n > worst.n && (worst = { n, a, b })));
    // What a saved model reached on its own image, with most of the examples there, does not judge this map.
    const judged = old ? null : judgeTest(classes.map((c) => c.name), confusion);
    const unreliable = new Uint8Array(r.labels.length);
    let bad = 0;
    let seen = 0;
    for (let i = 0; i < unreliable.length; i++) {
      if (r.labels[i]) seen++;
      if (r.unlike[i] || r.unsure[i]) {
        unreliable[i] = 1;
        bad++;
      }
    }
    const share = bad / (seen || 1);
    const relied: [string, number][] = names.map((n, i) => [n, importance[i]]);
    // One of these numbers by itself means nothing to anyone, so each set of them is judged together.
    const together = (from: number, count: number): number => importance.slice(from, from + count).reduce((a, b) => a + b, 0);
    if (likes) relied.push(['Snippets of the image', together(names.length, SNIPPET_BANDS)]);
    if (prints) relied.push(['Satellite fingerprints', together(names.length + (likes ? SNIPPET_BANDS : 0), PRINT_NUMBERS)]);
    const top = [...relied].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([n]) => inText(n));
    const count = (n: number): string => n.toLocaleString('en-GB');
    const meaning = asItIs
      ? [
          `Your trained model made this map. It learned from ${count(clicks)} examples on another image (${learnedOn(old)}), and nothing was learned anew.`,
          `There it got ${right} of ${tested} right on examples it had not seen. That does not say how good it is here.`,
        ]
      : [...(old ? [`It learned from ${count(clicks - fresh)} examples in your trained model and ${fresh ? count(fresh) : 'none'} on this image.`] : []), `When tested on examples it had not seen${old ? (fresh ? ', from both images' : ', all from the other image') : ''}, it got ${right} of ${tested} right.${judged ? ` ${judged.say}` : ''}`, ...(judged?.mixed ? [judged.mixed] : [])];
    meaning.push(
      `${sayShare(share)} of the map is marked as unreliable, because the ground there looks unlike ${asItIs ? 'the examples it learned from' : 'your examples'} or the method was torn between classes.`,
      `It relied most on ${top.join(' and ')}.`,
    );
    if (machine && machine.clicks < clicks) meaning.push(`It learned from ${count(machine.clicks)} of your ${count(clicks)} examples, taken evenly from every class, because a support vector machine slows down steeply with more. A random forest uses them all.`);
    if (!old && s.teachPrints.value && !read) meaning.push('There are no satellite fingerprints of this place, so the map was made without them.');
    const checks: string[] = [];
    if (asItIs) checks.push('Light, season and haze differ from image to image, and a model takes no notice. Compare each class with the picture before you rely on it.');
    if (worst.n > 0) checks.push(`${asItIs ? 'On the image it learned from, it' : 'It'} most often mistook ${classes[worst.a].name} for ${classes[worst.b].name}. A few more examples of both would help.`);
    if (share > 0.15) checks.push(asItIs ? 'Add a few examples inside the striped areas, then run it again. It then learns from them as well as from those it has.' : 'Add examples inside the striped areas, then run it again. The map should improve.');
    if (!asItIs && tested < 60) checks.push(`${tested} examples is a small test, so treat the score as a rough guide.`);
    if (!asItIs) checks.push(old ? 'The score counts the examples of the other image too. Check accuracy tests this map alone.' : 'Your examples decide the score. It is only fair if they are spread across the whole area.');
    showResult({
      method: 'teach',
      title: 'Your land cover map',
      technical: `${svm ? 'Support vector machine classification' : 'Random forest classification'}${read ? ' with AlphaEarth embeddings' : ''}${read && more.also ? ',' : ''}${more.also ? ` with ${sayAlso(more.also)}` : ''}`,
      grid: scene.grid,
      kind: 'classes',
      labels: r.labels,
      // The colour can have changed while the method was learning.
      classes: classTable(r.labels, scene.grid, classes.map((c, i) => ({ value: i + 1, name: c.name, color: s.teachClasses.value.find((x) => x.id === c.id)?.color ?? c.color, usual: c.usual, taught: c.id }))),
      unreliable,
      unreliableShare: share,
      meaning,
      checks,
      settings: {
        ...(machine ? { learner: 'support vector machine', cost: machine.cost, gamma: Number(machine.gamma.toPrecision(4)), settings_chosen_by_testing: s.teachSetting.value === null } : { learner: 'random forest', trees }),
        texture,
        fingerprints: read ? read.plan.year : false,
        tidy: s.tidy.value,
        bands: bands.map((b) => b.key),
        ...more.settings,
        ...(old ? { trained_model_from: learnedOn(old), learned_again: !asItIs } : {}),
      },
      also: more.also,
      credit: [read && PRINTS_CREDIT.text, more.credit].filter(Boolean).join('. ') || undefined,
      taught: s.examples.value.filter((e) => classes.some((c) => c.id === e.classId)).map((e) => e.at),
      figures: { classes: classes.map((c) => c.name), confusion, importance: Object.fromEntries(relied), machine, ...(asItIs ? { tested_on: learnedOn(old) } : {}) },
      model: asItIs
        ? old
        : {
            method: 'teach', ...(old && !fresh ? { bands: old.bands, image: old.image, before: old.before } : { bands: bandsIn(scene), image: imageOf(scene), before: old ? [...new Set([...old.before, learnedOn(old)])] : [] }), used: bands.map((b) => b.key), saved: today(), classes: classes.map(({ name, color }) => ({ name, color })),
            measures: extra.map((m) => m.id), scale, patterns: more.amounts, slope: more.slope.length > 0, snippets: likes?.snippets ?? null, prints: read?.plan.year ?? null, learnt: r.learnt, training,
            confusion, importance, ...(machine ? { setting: { cost: machine.cost, clicks: machine.clicks } } : {}),
          },
    });
  });
}

export const FORMS: { id: Form; name: string; tip: string }[] = [
  { id: 'any', name: 'Every shape', tip: 'Outlines every shape. A good way to check that the edges follow what you see.' },
  { id: 'rectangle', name: 'Rectangular', tip: 'Lights up shapes that nearly fill a rectangle, such as moated enclosures, ponds and fields. The rectangle can point in any direction.' },
  { id: 'round', name: 'Round', tip: 'Lights up shapes that nearly fill a circle, such as ring ditches, mounds and round ponds.' },
  { id: 'long', name: 'Long and thin', tip: 'Lights up shapes much longer than they are wide, such as canals, banks and straight roads.' },
];

export function runShapes(): Promise<void> {
  const scene = s.scene.value!;
  return whileBusy('Finding the shapes', async (signal, report) => {
    const one = await oneInstead('shapes', signal, report);
    if (one) {
      const { width, height } = one.grid;
      const tree = await runJob('shapes', { bands: [one.values], hide: one.hide, width, height }, report, signal);
      if (tree.count === 0) throw new PlainError(`${one.name} has no values here, so there are no shapes to find.`);
      return showResult({ ...shapesResult(one.grid, tree, undefined, one.name), credit: one.credit });
    }
    const { width, height } = scene.grid;
    const bands = analysisBands(scene);
    const more = await moreInputs('shapes', scene, bands, hideMask(scene), signal, report);
    // Shapes puts all it is given on one scale, so the components stand in for the bands: beside them they would count twice.
    const tree = await runJob('shapes', { bands: [...(more.patterns.length ? more.patterns : bands.map((b) => b.data)), ...more.slope], hide: hideMask(scene), width, height }, report, signal);
    if (tree.count === 0) throw new PlainError(`Cloud covers ${s.outside.value ? 'the whole of your study area' : 'this whole picture'}, so there are no shapes to find. Try another date.`);
    showResult({ ...shapesResult(scene.grid, tree, more.also), credit: more.credit });
  });
}

/** Follows the size, form and closeness controls without a new run. */
export function recutShapes(): void {
  const r = s.result.value;
  if (!r?.shapes) return;
  const next = { ...shapesResult(r.grid, r.shapes.tree, r.also, r.raster?.name), inside: r.inside, credit: r.credit };
  batch(() => {
    s.result.value = next;
    s.spots.value = [];
  });
}

function shapesResult(grid: Grid, tree: ShapeTree, also?: AlsoUsed, raster?: string): AnalysisResult {
  const form = s.shapeForm.value;
  // Each step of the slider multiplies the number of shapes, so that it feels even from end to end.
  const most = Math.max(FEWEST_SHAPES, tree.count / 4);
  const { labels: ids, count } = cutShapes(tree, Math.round(most * (FEWEST_SHAPES / most) ** s.shapeSize.value));
  const pixel = pixelSizeM(grid);
  const list = measureShapes(ids, count, grid.width, pixel);
  const match = new Float32Array(count + 1);
  const closeness = s.shapeCloseness.value;
  if (form !== 'any') list.forEach((x, i) => x && (match[i + 1] = formMatch(x, form, closeness)));
  const judged = list.filter((x) => x !== null).length;
  const lit = match.reduce((n, m) => n + (m > 0 ? 1 : 0), 0);
  const name = FORMS.find((f) => f.id === form)!.name.toLowerCase();
  const each = `Shapes under ${SMALLEST_SHAPE} pixels (about ${sayArea(Number((SMALLEST_SHAPE * pixel.x * pixel.y).toPrecision(1)))}) are too small to judge, and so are shapes cut off by cloud or by the edge of the picture or study area.`;
  return {
    method: 'shapes',
    title: form === 'any' ? 'Shapes in your image' : `${FORMS.find((f) => f.id === form)!.name} shapes`,
    technical: `Superpixels and region merging${also ? ` with ${sayAlso(also)}` : ''}`,
    also,
    raster: raster ? { name: raster } : undefined,
    grid,
    kind: 'shapes',
    shapes: { tree, ids, list, form, match },
    highLabel: form === 'any' ? `Edges of ${count.toLocaleString('en-GB')} shapes` : lit === 1 ? `1 ${name} shape` : `${lit.toLocaleString('en-GB')} ${name} shapes`,
    meaning:
      form === 'any'
        ? ['Each outline holds ground that looks much the same all the way across.', 'Pick a form above to light up only the shapes that match it.']
        : [`${lit.toLocaleString('en-GB')} of the ${judged.toLocaleString('en-GB')} shapes that can be judged ${lit === 1 ? 'is' : 'are'} ${name}.`, each],
    checks:
      form === 'any'
        ? ['An outline marks a change in what the sensor saw, which is not always a real edge on the ground.']
        : ['Fields, roads and buildings have regular forms too. A match is a lead to check, not proof.', 'A feature lights up only when the shapes are about its own size, so try a few sizes before you decide that nothing is there.'],
    settings: { shapes: count, form, closeness, ...settingsOf(also), ...(raster && { raster }) },
    figures: form === 'any' ? undefined : { matches: lit, judged, lowestScore: formLimit(form, closeness) },
  };
}

const CHANGES = ['Dropped a lot', 'Dropped', 'No clear change', 'Rose', 'Rose a lot'];

export function compareChoice(scene: Scene): string | null {
  const chosen = s.compareMeasure.value;
  if (chosen && !measureProblem(measureById(chosen), scene)) return chosen;
  return bestMeasure(s.goal.value === 'unsure' ? 'change' : s.goal.value, scene)?.id ?? null;
}

export function runCompare(): Promise<void> {
  const main = s.scene.value!;
  const other = s.second.value!.scene;
  const id = compareChoice(main);
  return whileBusy('Comparing the two dates', async (signal, report) => {
    if (!id) throw new PlainError('This image has no bands that an index can be worked out from. Name its bands first, or use Group.');
    const m = measureById(id);
    await readFor(m, signal);
    const missing = measureProblem(m, other);
    if (missing) throw new PlainError(`${m.name} cannot be worked out for the second image. ${missing}`);
    const mainFirst = !main.date || !other.date || main.date <= other.date;
    const [early, late] = mainFirst ? [main, other] : [other, main];
    const { width, height } = main.grid;
    const hide = combine(hideMask(early), hideMask(late));
    const r = await runJob(
      'change',
      { before: computeMeasure(m, early), after: computeMeasure(m, late), hide, strict: s.compareStrict.value, floor: m.floor, removeShift: s.compareRemoveShift.value, tidy: s.tidy.value, width, height },
      report,
      signal,
    );
    const word = inText(m.name);
    const classes = classTable(r.labels, main.grid, CHANGES.map((name, i) => ({ value: i + 1, name, color: CHANGE_COLOURS[i], same: `compare ${name}` })));
    const changed = 1 - classes[2].share;
    const meaning = [
      `Shows where “${word}” (${m.technical}) went down or up ${early.mosaic || late.mosaic ? `when ${sayWhen(early)} is compared with ${sayWhen(late)}` : `from ${sayDate(early.date)} to ${sayDate(late.date)}`}.`,
      `${sayShare(changed)} of the area changed clearly.`,
    ];
    if (s.compareRemoveShift.value && Math.abs(r.shift) > m.floor / 2) {
      meaning.push(`The whole area went ${r.shift > 0 ? 'up' : 'down'} a little, perhaps because of the season. Findspot took that off, so what you see is local change.`);
    }
    const checks = ['A change in the index is not always a change on the ground. Harvests, rain, shadows and haze can all cause it.'];
    const warning = early.date && late.date && seasonGap(early.date, late.date) > 45 ? 'These dates are from different seasons, so many differences may simply be seasonal.' : undefined;
    showResult({
      method: 'compare',
      title: `Change in ${word}`,
      technical: `${m.technical} difference`,
      grid: main.grid,
      kind: 'classes',
      labels: r.labels,
      classes,
      plain: 3,
      values: r.difference,
      meaning,
      warning,
      checks,
      settings: { score: id, strictness: s.compareStrict.value, removeSharedShift: s.compareRemoveShift.value, from: early.mosaic ? sayWhen(early) : (early.date ?? ''), to: late.mosaic ? sayWhen(late) : (late.date ?? '') },
      figures: { threshold: r.threshold, sharedShift: r.shift, earlier: early.sources, later: late.sources },
    });
  });
}

function combine(a: Uint8Array | null, b: Uint8Array | null): Uint8Array | null {
  if (!a || !b) return a ?? b;
  return a.map((v, i) => v | b[i]);
}

/** Finds pictures from the same satellite in another year, near the same time of year unless asked for all of it. */
export async function searchSecond(year: number, wholeYear: boolean, signal: AbortSignal): Promise<Candidate[]> {
  const scene = s.scene.value!;
  const src = s.source.value;
  if (src?.type !== 'archive' || !scene.date) return [];
  const mid = Date.parse(`${year}${scene.date.slice(4)}`.replace('02-29', '02-28'));
  const day = 86_400_000;
  const iso = (t: number): string => new Date(t).toISOString().slice(0, 10);
  const [from, to] = wholeYear ? [`${year}-01-01`, `${year}-12-31`] : [iso(mid - 60 * day), iso(Math.min(Date.now(), mid + 60 * day))];
  const { found } = await searchImages(src.candidate.sensor, gridBox(scene.grid), from, to, signal);
  const cost = (c: Candidate): number => (c.localCloud ?? c.cloud ?? 0) + (c.date ? seasonGap(c.date, scene.date!) * 0.25 : 0) + (1 - c.coverage) * 120;
  const others = found.filter((c) => c.date !== scene.date).sort((a, b) => cost(a) - cost(b));
  const checked = (await checkLocalCloud(others.slice(0, CHECKED), gridBox(scene.grid), signal)).sort((a, b) => cost(a) - cost(b));
  return [...checked, ...others.slice(CHECKED)];
}

export function openSecond(c: Candidate): Promise<void> {
  return whileBusy(
    `Opening ${sayDate(c.date)}`,
    async (signal, report) => {
      await showSecond({ type: 'archive', candidate: c }, signal, report);
    },
    () => void openSecond(c),
  );
}

// ---------- Places worth a look ----------

export function findSpots(): void {
  const r = s.result.value;
  if (!r) return;
  const { width, height } = r.grid;
  if (r.shapes) {
    const { ids, list, match } = r.shapes;
    const best = list
      .map((x, i) => ({ x, n: i + 1 }))
      .filter((t): t is { x: Shape; n: number } => match[t.n] > 0)
      .sort((a, b) => b.x.enclosedM2 - a.x.enclosedM2)
      .slice(0, 10);
    const at = middles(ids, width, best.map((t) => t.n));
    s.spots.value = best.map(({ x, n }, i) => ({ id: i + 1, lngLat: pixelToLngLat(r.grid, at.get(n)!.col, at.get(n)!.row), areaM2: x.enclosedM2, score: match[n] }));
    return;
  }
  let marked: Uint8Array;
  let score: Float32Array;
  if (r.method === 'compare') {
    marked = r.labels!.map((l) => (l === 1 || l === 5 ? 1 : 0));
    score = r.values!;
  } else if (r.kind === 'score') {
    const share = Math.min(usualShare(r), s.topShare.value);
    const from = topThreshold(r.values!, share);
    marked = Uint8Array.from(r.values!, (v) => (v >= from ? 1 : 0));
    score = r.values!;
    s.topShare.value = share;
  } else return;
  const px = pixelSizeM(r.grid);
  // What is unusual is often small, and there the strongest matters more than the largest.
  const options = r.odd ? { keep: 10, minPixels: 2, strongest: true } : { keep: 10, minPixels: 6 };
  s.spots.value = largestPatches(marked, score, width, height, options).map((p, i) => ({
    id: i + 1,
    lngLat: pixelToLngLat(r.grid, p.col, p.row),
    areaM2: p.pixels * px.x * px.y,
    score: p.score,
    about: r.odd ? aboutOdd(r, p) : undefined,
  }));
}

/** How much of a score is lit up when its strongest places are listed. */
function usualShare(r: AnalysisResult): number {
  if (r.odd) return 0.01;
  if (r.method !== 'material' && typeof r.mixture?.shown !== 'number') return 0.05;
  // Pixels that hold at least as much of the material as of everything else.
  let half = 0;
  let all = 0;
  for (const v of r.values!) {
    if (v !== v) continue;
    all++;
    if (v >= 0.5) half++;
  }
  return Math.max(0.001, Math.min(0.05, half / (all || 1)));
}

/** What sets an unusual place apart, in words. */
function aboutOdd(r: AnalysisResult, at: { col: number; row: number }): string {
  const scene = s.scene.value!;
  const { against, bands, sizes, best, ring, one } = r.odd!;
  const { width, height } = r.grid;
  const size = sizes[best?.[at.row * width + at.col] ?? 0];
  // On pixels of its own, the raster has the gaps of the mask in it already.
  const hide = r.grid.width === scene.grid.width && r.grid.height === scene.grid.height ? hideMask(scene) : null;
  const offsets = (one ? [one] : bands.map((k) => scene.bands.find((x) => x.key === k)!)).map((b): Offset => {
    if (against === 'ground') return { label: b.label, steps: besideRing(b.data, (i) => hide?.[i] === 1, width, height, at, size, ring)?.steps ?? 0 };
    const { mean, sd } = meanAndSd(b.data, validMask([b.data], hide));
    return { label: b.label, steps: (b.data[at.row * width + at.col] - mean) / sd };
  });
  return sayOffset(offsets, scene.kind === 'optical' && !one);
}

/** What each result on the map says under a map position, from the top down. */
export function describeAt(at: LngLat, layers: s.Layer[]): string[] {
  const said = layers.filter(s.isResult).map((l) => ({ l, text: describe(seenResult(l), l.result.grid, at) })).filter((x) => x.text !== null);
  // With several results, a class or a size alone would not say which one it is from.
  const slope = layers.find((l): l is s.ReliefLayer => l.kind === 'relief' && l.shows === 'slope');
  const land = slope && seenLand(slope);
  const steep = land ? saySteepness(land, at) : null;
  const wood = layers.find((l) => l.kind === 'trees');
  const canopy = wood && seenTrees(wood);
  const tall = canopy ? sayTrees(canopy, at) : null;
  return [...said.map(({ l, text }) => (said.length > 1 && l.result.kind !== 'score' ? `${layerName(l)}: ${text}` : text!)), ...[steep, tall].filter((t) => t !== null)];
}

/** What a result says about a place. "made" is the grid it was made on, which can have other pixels than the one it is shown with. */
function describe(r: AnalysisResult, made: Grid, at: LngLat): string | null {
  const p = lngLatToPixel(r.grid, at);
  if (!p) return null;
  const i = p.row * r.grid.width + p.col;
  if (r.mixture && r.mixture.shown !== 'misfit') {
    const { materials, shares } = r.mixture;
    if (shares[0][i] !== shares[0][i]) return 'No data here';
    // Everything that fills a twentieth or more, the most first.
    return materials.map((m, k) => ({ name: m.name, share: shares[k][i] })).filter((x) => x.share >= 0.05).sort((a, b) => b.share - a.share).map((x) => `${x.name} ${sayShare(x.share)}`).join(', ');
  }
  if (r.kind === 'classes') {
    const c = r.classes!.find((x) => x.value === r.labels![i]);
    if (r.ranges) {
      const { values, hide, smallest } = r.ranges;
      if (!Number.isFinite(values[i]) || hide?.[i]) return 'No data here';
      if (!c) return smallest > 1 ? 'Left out: its range is switched off, or its patch is too small' : 'Left out: its range is switched off';
      const px = pixelSizeM(r.grid);
      const n = patchSize(r.labels!, r.grid.width, i);
      return `${c.name}: ${sayValue(values[i], unitFor(r.ranges.raster))}${n ? `, in a polygon of ${sayArea(n * px.x * px.y)}` : ''}`;
    }
    if (!c) return 'No data here';
    return r.unreliable?.[i] ? `${c.name}, but not reliable here` : c.name;
  }
  if (r.shapes) {
    const { ids, list, form } = r.shapes;
    if (!ids[i]) return 'No data here';
    const x = list[ids[i] - 1];
    if (!x) return 'Too small or cut off to judge';
    const size = `${sayArea(x.areaM2)}, ${sayKm(x.length / 1000)} by ${sayKm(x.width / 1000)}`;
    if (form === 'any') return size;
    const score = formScore(x, form);
    return `${size}. ${form === 'long' ? `${trim(score)} times as long as wide` : `Fills ${sayShare(score)} of a ${form === 'round' ? 'circle' : 'rectangle'}`}`;
  }
  if (r.outlines) {
    // The smallest one, because a feature may lie inside another.
    const hit = r.outlines.list.filter((o) => covers(o.piece, p.col, p.row)).sort((a, b) => a.size.pixels - b.size.pixels)[0];
    if (r.naming && !hit) return lookedAt(r.naming, p.col, p.row) ? null : 'Not looked at';
    return hit ? `${hit.name}, ${sayArea(hit.size.areaM2)}` : null;
  }
  if (r.season && r.kind === 'score') {
    // The curves lie on a coarser grid of their own.
    const own = lngLatToPixel(r.season.grid, at)!;
    return sayPixel(r.season, r.values![i], own.row * r.season.grid.width + own.col) ?? `${r.title}: ${r.values![i].toFixed(2).replace('-', '−')}`;
  }
  if (r.kind === 'score') {
    const v = r.values![i];
    // Places outside the part that was searched have no score either.
    if (r.method === 'alike') return Number.isFinite(v) ? `Likeness ${v.toFixed(2).replace('-', '−')}` : 'Not searched';
    if (r.mixture && Number.isFinite(v)) return `Misfit ${s.scene.value?.units === 'reflectance' ? `${(v * 100).toFixed(1)}%` : v.toPrecision(2)}`;
    if (r.odd && Number.isFinite(v)) return `Unusual: ${v.toFixed(2)}${r.odd.best && v >= 1 ? `, as something about ${sayKm((r.odd.sizes[r.odd.best[i]] * pixelSizeM(made).x) / 1000)} across` : ''}`;
    return Number.isFinite(v) ? `${r.pca ? `Component ${r.pca.shown}` : r.title}: ${v.toFixed(2).replace('-', '−')}` : 'No data here';
  }
  return null;
}

export const MOST_CLASSES = OWN_COLOURS.length;

/** The colour people expect for a class, or the one from its file, or else the next that is free. */
export function freeColour(list: s.TeachClass[], name: string, wanted?: string): string {
  const used = new Set(list.map((c) => c.color));
  const usual = wanted ?? CLASS_IDEAS.find((i) => i.name === name)?.color;
  return usual && !used.has(usual) ? usual : (OWN_COLOURS.find((c) => !used.has(c)) ?? OWN_COLOURS[0]);
}

export function addClass(name = ''): void {
  const list = s.teachClasses.value;
  const color = freeColour(list, name);
  const c = { id: s.newId(), name: name || `Class ${list.length + 1}`, color, usual: color };
  batch(() => {
    s.teachClasses.value = [...list, c];
    s.teachActive.value = c.id;
    // Clicking examples is always the next thing to do.
    s.mapMode.value = 'teach';
  });
}

export const layoutChoices = LAYOUTS;

// ---------- Mosaic ----------

/** The pictures a mosaic is chosen from. */
export const mosaicPool = computed((): Candidate[] => likeliest(s.candidates.value ?? [], monthsWanted()));

const monthsWanted = (): ReadonlySet<number> | null => (s.months.value.length ? new Set(s.months.value) : null);

/** Reads the cloud maps that are still missing, so that dates can be chosen before anything large is read. */
export async function readGlances(signal: AbortSignal): Promise<void> {
  const area = s.area.value;
  const missing = mosaicPool.value.filter((c) => !s.mosaicCovers.value.has(c.id));
  if (!area || !missing.length) return;
  let waiting: Glance[] = [];
  const flush = (): void => {
    if (!waiting.length || signal.aborted || s.area.value !== area) return;
    s.mosaicCovers.value = new Map([...s.mosaicCovers.value, ...waiting.map((g) => [g.candidate.id, g.cover] as const)]);
    waiting = [];
  };
  // Drawing every arrival on its own would keep the page busy.
  const timer = window.setInterval(flush, 250);
  try {
    await glanceAt(missing, area, (g) => waiting.push(g), signal);
    flush();
  } catch (e) {
    if (!signal.aborted) console.warn('Cloud maps', e);
  } finally {
    window.clearInterval(timer);
  }
}

/** What the present settings would combine. */
export const mosaicPlan = computed(() => {
  const area = s.area.value;
  const pool = mosaicPool.value;
  if (!area || !pool.length) return null;
  const { sensor } = pool[0];
  const settings: MosaicSettings = { ...s.mosaicSettings.value, blend: s.mosaicSettings.value.blend ?? usualBlend(sensor) };
  const covers = s.mosaicCovers.value;
  const judged = pool.filter((c) => covers.has(c.id)).map((candidate) => judge({ candidate, cover: covers.get(candidate.id)! }, settings.remove));
  const passes = new Map<string, number>();
  for (const c of pool) if (passOf(c)) passes.set(passOf(c)!, (passes.get(passOf(c)!) ?? 0) + 1);
  const busiest = [...passes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const wanted = s.mosaicPass.value;
  const pass = wanted === 'both' || sensor.kind !== 'radar' ? null : wanted && passes.has(wanted) ? wanted : busiest;
  const choosing: Choosing = { ...s.mosaicChoosing.value, months: monthsWanted(), pass, byHand: s.mosaicByHand.value };
  const { chosen, passed } = choosePictures(judged, choosing);
  return {
    sensor,
    settings,
    choosing,
    passes,
    judged,
    chosen,
    passed,
    waiting: pool.length - judged.length,
    looks: expectLooks(chosen, settings.remove),
    megabytes: chosen.length ? megabytes(chosen.map((g) => g.candidate), area, pixelOf(sensor, area, settings.coarser, chosen.length)) : 0,
  };
});

/** Reads and combines, with the worker doing the sums and a guess at the time left. */
function blend(chosen: Candidate[], area: LngLatBox, settings: MosaicSettings, signal: AbortSignal, report: (p: number, label: string) => void, onto?: Grid): Promise<Scene> {
  return loadMosaic(chosen, area, settings, {
    onto,
    // Read again onto other pixels, or slice by slice, it keeps to the bands of the open picture.
    coarse: onto && s.scene.value!.bands.some((b) => tooCoarse(chosen[0].sensor.id, b.key)),
    signal,
    onProgress: withTimeLeft(report),
    run: (input, onProgress) => runJob('mosaic', input, onProgress, signal, [...input.bands.flat(), ...(input.cover ?? [])].map((a) => a.buffer as ArrayBuffer)),
  });
}

export function openMosaic(): Promise<void> {
  const plan = mosaicPlan.value;
  const area = s.area.value;
  if (!plan || !area || !plan.chosen.length) return Promise.resolve();
  const { settings, choosing } = plan;
  const chosen = plan.chosen.map((g) => g.candidate);
  const { from, to } = currentRange();
  return whileBusy(
    `Combining ${chosen.length} pictures`,
    async (signal, report) => {
      const scene = await blend(chosen, area, settings, signal, report);
      batch(() => {
        s.isPractice.value = false;
        s.wholeBox.value = area;
        show(scene, { type: 'mosaic', chosen, settings, choosing, from, to });
        s.step.value = 'look';
      });
    },
    () => void openMosaic(),
  );
}

/** Makes the same mosaic for a period that began in another year, to compare with the open one. */
export function openSecondMosaic(year: number): Promise<void> {
  const src = s.source.value;
  const main = s.scene.value;
  if (src?.type !== 'mosaic' || !main) return Promise.resolve();
  const shift = year - Number(src.from.slice(0, 4));
  const move = (day: string): string => `${Number(day.slice(0, 4)) + shift}${day.slice(4)}`.replace(/-02-29$/, '-02-28');
  return whileBusy(
    `Making the same mosaic for ${year}`,
    async (signal, report) => {
      report(null, 'Looking for pictures');
      const box = gridBox(main.grid);
      const found = likeliest((await searchImages(src.chosen[0].sensor, box, move(src.from), move(src.to), signal)).found, src.choosing.months);
      const got: Glance[] = [];
      await glanceAt(found, box, (g) => got.push(g) && report(null, `Checking cloud, ${got.length} of ${found.length}`), signal);
      const { chosen } = choosePictures(got.map((g) => judge(g, src.settings.remove)), { ...src.choosing, byHand: new Map() });
      if (!chosen.length) throw new PlainError('No pictures from that period are clear enough. Try another year, or make the first mosaic again with more cloud allowed.');
      await showSecond({ ...src, chosen: chosen.map((g) => g.candidate), from: move(src.from), to: move(src.to) }, signal, report);
    },
    () => void openSecondMosaic(year),
  );
}
