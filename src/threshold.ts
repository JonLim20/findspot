import { signal } from '@preact/signals';
import { showResult, whileBusy } from './actions';
import { sayArea, sayShare } from './core/describe';
import { gridBox, pixelSizeM } from './core/geo';
import { limitsFor } from './core/knownLimits';
import { PlainError } from './core/raster';
import { mixRamp } from './core/ramps';
import type { PolygonFormat, RangeName } from './core/polygons';
import { countPatches, FEWEST_RANGES, intoRanges, MOST_RANGES, neatly, patchesOf, placeLimits, spreadOf, type Patches, type Placing, type RangeCount } from './core/threshold';
import type { AnalysisResult, ClassInfo, Grid, RangeFacts } from './core/types';
import { sayLimit, unitOf, type Unit } from './core/units';
import { lower } from './core/views';
import { add } from './ownLayers';
import { rasterOf, readRaster, type Raster, type RasterItem } from './raster';
import * as s from './state';
import { runJob } from './worker/client';

/** Threshold: cuts a raster into ranges of values, and turns every patch of ground into a polygon with its area. */

/** Up to this many pixels, all is counted while a limit is being dragged. Larger maps follow when the hand rests. */
const AT_ONCE = 1.2e6;
const REST = 180;

/** Whether the map has moved on and the counts have not yet. */
export const counting = signal(false);

/** The usual way of placing limits, which needs nothing but the raster. */
export type Worked = Exclude<Placing, 'known' | 'hand'>;
const isWorked = (by: Placing): by is Worked => by !== 'known' && by !== 'hand';

export const unitFor = (x: { band?: RangeFacts['raster']['band']; measure?: string }): Unit => unitOf(s.scene.value!, { band: x.band, measure: x.measure ? { id: x.measure } : undefined });

/** A range in words: "below 0.2", "0.2 to 0.45", "0.45 and above". */
export function sayRange(limits: number[], k: number, unit: Unit): string {
  const [from, to] = [limits[k - 1], limits[k]];
  if (from === undefined) return to === undefined ? 'every value' : `below ${sayLimit(to, unit)}`;
  return to === undefined ? `${sayLimit(from, unit)} and above` : `${sayLimit(from, { ...unit, sign: unit.sign.trim() === unit.sign ? unit.sign : '' })} to ${sayLimit(to, unit)}`;
}

const capital = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
export const rangeName = (f: Pick<RangeFacts, 'limits' | 'names' | 'raster'>, k: number): string => f.names[k] ?? capital(sayRange(f.limits, k, unitFor(f.raster)));

/** Colours for so many ranges, evenly from the raster's own ramp without its palest end, which would not show on a map. */
export const rangeColours = (ramp: string[], n: number): string[] => Array.from({ length: n }, (_, k) => mixRamp(ramp, n === 1 ? 0.7 : 0.14 + (0.84 * k) / (n - 1)));

const sameAs = (raster: string, k: number, n: number): string => `range ${k + 1} of ${n} in ${raster}`;

/** What a range is coloured, whether it has polygons or not. */
export const colourOf = (f: RangeFacts, k: number): string => {
  const n = f.limits.length + 1;
  return s.classColours.value[sameAs(f.raster.name, k, n)] ?? rangeColours(f.ramp, n)[k];
};

type Cut = Pick<RangeFacts, 'raster' | 'values' | 'hide' | 'spread' | 'ramp' | 'limits' | 'by' | 'names' | 'keep' | 'tidy' | 'smallest'>;

/** The ranges that become polygons, as classes of a map. */
function classesOf(f: Cut, counts: RangeCount[], grid: Grid): ClassInfo[] {
  const n = f.limits.length + 1;
  const px = pixelSizeM(grid);
  const usual = rangeColours(f.ramp, n);
  return counts.flatMap((c, k): ClassInfo[] => {
    if (!f.keep[k]) return [];
    const same = sameAs(f.raster.name, k, n);
    const pixels = c.pixels - c.droppedPixels;
    return [{ value: k + 1, name: rangeName(f, k), color: s.classColours.peek()[same] ?? usual[k], usual: usual[k], same, share: pixels / f.spread.count, areaM2: pixels * px.x * px.y }];
  });
}

const PLACED: Record<Placing, string> = { breaks: 'natural breaks', equal: 'equal steps', areas: 'equal areas', steps: 'standard deviations', known: 'published limits', hand: 'by hand' };

function resultOf(f: Cut, grid: Grid, labels: Uint8Array, counts: RangeCount[], credit?: string): AnalysisResult {
  const n = counts.length;
  const total = counts.reduce((a, c) => a + c.patches, 0);
  const px = pixelSizeM(grid);
  const unit = unitFor(f.raster);
  const kept = counts.filter((_, k) => f.keep[k]);
  const dropped = kept.reduce((a, c) => a + c.droppedPixels, 0);
  const count = (x: number): string => x.toLocaleString('en-GB');
  return {
    method: 'threshold',
    title: `${f.raster.name} in ${n === 1 ? 'one range' : `${n} ranges`}`,
    technical: n === 2 ? 'Thresholding' : 'Thresholding (density slicing)',
    grid,
    kind: 'classes',
    labels,
    classes: classesOf(f, counts, grid),
    ranges: { ...f, counts },
    credit,
    meaning: [
      `Every pixel got the range that its value of ${lower(f.raster.name)} falls in, whatever lies around it. Pixels of one range that touch along a side form one polygon.`,
      `That makes ${count(total)} polygon${total === 1 ? '' : 's'}. One pixel covers ${sayArea(px.x * px.y)}, so no area can be known more exactly than that.`,
      ...(dropped ? [`Patches of fewer than ${count(f.smallest)} pixels are left out. Together they hold ${sayShare(dropped / f.spread.count)} of the ground.`] : []),
    ],
    checks: [
      'A range holds everything with those values, whatever it is. Shadow and water can share one, and so can a field and a lawn. Open a few polygons of each range on the picture.',
      'Move a limit a little and watch the areas. If they change a lot, say so when you report them, or give the area for both limits.',
      'The same limits on another date or another satellite can mark other ground, because light, season and haze move the values.',
    ],
    settings: { raster: f.raster.name, limits: f.limits.map((v) => sayLimit(v, unit)), limits_placed_by: PLACED[f.by], tidy: f.tidy, smallest_patch_in_pixels: f.smallest, ranges_left_out: f.keep.some((k) => !k) ? counts.flatMap((_, k) => (f.keep[k] ? [] : [rangeName(f, k)])) : [] },
    figures: { polygons: total, ranges: counts.map((c, k) => ({ range: rangeName(f, k), ...boundsOf(f, k), polygons: f.keep[k] ? c.patches : null, pixels: c.pixels, area_m2: Math.round(c.pixels * px.x * px.y), left_out_as_too_small: c.dropped })) },
  };
}

/** Where a range begins and ends. The outer two end at the lowest and the highest value that there is. */
export const boundsOf = (f: Pick<RangeFacts, 'limits' | 'spread'>, k: number): { from: number; to: number } => ({ from: f.limits[k - 1] ?? Math.min(f.spread.least, f.limits[k] ?? f.spread.least), to: f.limits[k] ?? Math.max(f.spread.most, f.limits[k - 1] ?? f.spread.most) });

/** How a raster would be cut with some settings. */
export function planCut(raster: Raster, c: s.Cutting, known?: RangeFacts['spread']): Cut | null {
  const spread = known ?? spreadOf(raster.values, raster.hide);
  if (!spread) return null;
  const limits = isWorked(c.by) ? placeLimits(spread, c.count, c.by) : c.limits;
  const n = limits.length + 1;
  return {
    raster: { id: raster.id, name: raster.name, band: raster.band, measure: raster.measure },
    values: raster.values,
    hide: raster.hide,
    spread,
    ramp: raster.ramp,
    limits,
    by: c.by,
    names: Array.from({ length: n }, (_, k) => c.names[k] ?? null),
    keep: Array.from({ length: n }, (_, k) => c.keep[k] ?? true),
    tidy: c.tidy,
    smallest: c.smallest,
  };
}

export function runThreshold(): Promise<void> {
  const item = rasterOf('threshold');
  return whileBusy('Cutting into ranges', async (signal, report) => {
    report(null, 'Reading the raster');
    const raster = await readRaster(item, signal, report);
    s.rasterFor.value = { ...s.rasterFor.value, threshold: item.id };
    const cut = planCut(raster, cutFor(item));
    if (!cut) throw new PlainError(`${item.name} has no values here. Cloud or the outline of your study area may cover all of it.`);
    report(0.3, 'Joining pixels into patches');
    const raw = intoRanges(cut.values, cut.hide, cut.limits);
    const { labels, counts } = await runJob('threshold', { labels: raw, width: raster.grid.width, cut: { ranges: cut.limits.length + 1, keep: cut.keep, tidy: cut.tidy, smallest: cut.smallest } }, report, signal);
    showResult(resultOf(cut, raster.grid, labels, counts, raster.credit));
  });
}

let frame = 0;
let rest = 0;
let control = new AbortController();

/** The result of this method that is open, if its card is. */
export const openRanges = (): RangeFacts | null => (s.openMethod.value === 'threshold' && s.methodFace.value === 'result' ? (s.result.value?.ranges ?? null) : null);

/** How this raster is to be cut. Limits belong to the raster they were chosen for, so another one gets a start of its own. */
function cutFor(item: RasterItem): s.Cutting {
  const c = s.cutting.value;
  if (c.on === item.id) return c;
  const known = limitsFor(item.measure, s.scene.value!).find((k) => k.first);
  const fresh = { ...c, on: item.id, limits: [], names: [], keep: [] };
  if (known) return { ...fresh, by: 'known', count: known.limits.length + 1, limits: known.limits, names: known.names };
  return c.on && isWorked(c.by) ? fresh : { ...fresh, by: 'breaks', count: 3 };
}

/** The settings that the controls show: those of the open result, or those for the next run. */
export const cuttingNow = (): s.Cutting => {
  const f = openRanges();
  return f ? { count: f.limits.length + 1, by: f.by, limits: f.limits, names: f.names, keep: f.keep, tidy: f.tidy, smallest: f.smallest, on: f.raster.id } : cutFor(rasterOf('threshold'));
};

/** Changes how the raster is cut. An open result follows at once, without a new run. */
export function changeCut(part: Partial<s.Cutting>): void {
  const now = cuttingNow();
  const next = { ...now, ...part };
  // Names and ticks belong to the ranges there were. With another number of them, they would land on the wrong ground.
  if (!part.names && (next.count !== now.count || (part.by && part.by !== 'hand'))) next.names = [];
  if (!part.keep && next.count !== now.count) next.keep = [];
  s.cutting.value = next;
  if (!openRanges()) return;
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(recut);
}

function recut(): void {
  const l = s.layer.peek();
  const r = l?.result;
  if (!l || !r?.ranges) return;
  const f = r.ranges;
  const cut = planCut({ ...f, ...f.raster, grid: r.grid }, s.cutting.peek(), f.spread)!;
  const settings = { ranges: cut.limits.length + 1, keep: cut.keep, tidy: cut.tidy, smallest: cut.smallest };
  const raw = intoRanges(cut.values, cut.hide, cut.limits);
  const put = (labels: Uint8Array, counts: RangeCount[]): void => {
    const there = s.results.peek().find((x) => x.id === l.id);
    if (!there) return;
    const next = resultOf(cut, r.grid, labels, counts, r.credit);
    // A copy has colours of its own, which are kept nowhere but in the copy.
    const classes = there.copy && counts.length === f.counts.length ? next.classes!.map((c) => ({ ...c, color: there.result.classes!.find((x) => x.value === c.value)?.color ?? c.color })) : next.classes!;
    s.changeLayer(l.id, { result: { ...next, classes, inside: r.inside }, onlyClass: classes.some((c) => c.value === there.onlyClass) ? there.onlyClass : null });
  };
  control.abort();
  clearTimeout(rest);
  counting.value = false;
  if (raw.length <= AT_ONCE) {
    const done = countPatches(raw, r.grid.width, settings);
    return put(done.labels, done.counts);
  }
  // The colours move at once, with the old counts until the new ones are there.
  counting.value = true;
  put(cut.keep.every(Boolean) ? raw : raw.map((v) => (v && cut.keep[v - 1] ? v : 0)), Array.from({ length: settings.ranges }, (_, k) => f.counts[k] ?? { pixels: 0, patches: 0, single: 0, largest: 0, dropped: 0, droppedPixels: 0 }));
  const mine = (control = new AbortController());
  rest = window.setTimeout(() => {
    runJob('threshold', { labels: raw, width: r.grid.width, cut: settings }, () => undefined, mine.signal).then(
      ({ labels, counts }) => {
        counting.value = false;
        put(labels, counts);
      },
      (e: unknown) => {
        if (mine.signal.aborted) return;
        counting.value = false;
        console.error(e);
      },
    );
  }, REST);
}

/** Moves one limit. It cannot pass its neighbours, or two ranges would change places. */
export function moveLimit(limits: number[], at: number, to: number, spread: RangeFacts['spread']): void {
  const step = (spread.high - spread.low) / 1000 || 1e-6;
  const [below, above] = [limits[at - 1] ?? -Infinity, limits[at + 1] ?? Infinity];
  const v = neatly(Math.min(above - step, Math.max(below + step, to)), spread);
  if (!Number.isFinite(v) || v === limits[at] || v <= below || v >= above) return;
  changeCut({ by: 'hand', count: limits.length + 1, limits: limits.with(at, v) });
}

/** One limit more, in the middle of the range that holds most of the ground, or one fewer. */
export function changeCount(n: number): void {
  const now = cuttingNow();
  const count = Math.min(MOST_RANGES, Math.max(FEWEST_RANGES, n));
  // Limits by hand belong to their number, so another number starts again from natural breaks.
  changeCut({ count, by: isWorked(now.by) ? now.by : 'breaks', limits: [] });
}

/** Names a range. An empty name goes back to its values. */
export function nameRange(k: number, name: string): void {
  const f = openRanges();
  if (!f) return;
  changeCut({ names: f.names.map((x, i) => (i === k ? name.trim() || null : x)) });
}

/** Ranges with what their polygons are labelled with. */
const rangeNames = (r: AnalysisResult): RangeName[] => r.classes!.map((c) => ({ value: c.value, name: c.name, color: c.color, ...boundsOf(r.ranges!, c.value - 1) }));

let last: { of: Uint8Array; patches: Patches } | null = null;
/** Patches of very large maps are not kept in memory only to say how large one is. */
const MOST_KEPT = 2.5e7;

/** Pixels in the patch at one of them, or null where that cannot be said quickly. */
export function patchSize(labels: Uint8Array, width: number, i: number): number | null {
  if (labels.length > MOST_KEPT) return null;
  if (last?.of !== labels) last = { of: labels, patches: patchesOf(labels, width) };
  return last.patches.pixels[last.patches.ids[i]];
}

/** All polygons of a result, as a file. */
export async function polygonFile(r: AnalysisResult, as: PolygonFormat, stem: string, signal: AbortSignal, report: (p: number, label: string) => void): Promise<Blob> {
  const { file } = await runJob('polygons', { labels: r.labels!, values: r.ranges!.values, grid: r.grid, ranges: rangeNames(r), as, stem, title: `Findspot, ${r.title}` }, report, signal);
  return new Blob([file!], { type: { geojson: 'application/geo+json', kml: 'application/vnd.google-earth.kml+xml', shapefile: 'application/zip' }[as] });
}

/** More outlines than this make the map slow to move. */
export const MOST_DRAWN = 20_000;

/** Lays the polygons over the map as outlines, one layer for each range in its colour. */
export function drawPolygons(): Promise<void> {
  const r = s.result.value!;
  return whileBusy('Drawing the polygons', async (signal, report) => {
    const ranges = rangeNames(r);
    const { features } = await runJob('polygons', { labels: r.labels!, values: r.ranges!.values, grid: r.grid, ranges, as: 'features', stem: '', title: '' }, report, signal);
    add(
      features.map(({ range, list }) => {
        const { name, color } = ranges.find((x) => x.value === range)!;
        return { name: `${r.ranges!.raster.name}: ${name}`, format: 'Polygons from Threshold', features: list, box: gridBox(r.grid), notes: [], color };
      }),
    );
  });
}

const cell = (v: string | number): string => (typeof v === 'number' ? String(v) : /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** One line for each range: how many polygons, how much ground, and what share of the image. It holds no positions. */
export function rangeTable(r: AnalysisResult): string {
  const f = r.ranges!;
  const px = pixelSizeM(r.grid);
  const each = px.x * px.y;
  const m2 = (n: number): number => Number((n * each).toFixed(1));
  const rows = f.counts.map((c, k) => {
    const { from, to } = boundsOf(f, k);
    const pixels = c.pixels - c.droppedPixels;
    return [k + 1, rangeName(f, k), Number(from.toPrecision(6)), Number(to.toPrecision(6)), f.keep[k] ? c.patches : '', pixels, m2(pixels), Number(((pixels * each) / 1e4).toFixed(4)), Number(((100 * pixels) / f.spread.count).toFixed(3)), f.keep[k] && c.patches ? m2(pixels / c.patches) : '', f.keep[k] && c.patches ? m2(c.largest) : '', c.dropped, m2(c.droppedPixels)];
  });
  const head = ['range', 'name', 'from_value', 'to_value', 'polygons', 'pixels', 'area_m2', 'area_ha', 'share_percent', 'average_polygon_m2', 'largest_polygon_m2', 'too_small_polygons', 'too_small_area_m2'];
  return `\uFEFF${[head, ...rows].map((l) => l.map(cell).join(',')).join('\r\n')}\r\n`;
}
