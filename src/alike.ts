import { batch, computed, effect } from '@preact/signals';
import { sayOnMap, showResult, whileBusy } from './actions';
import { bestPlaces, cutPart, DEPTH, likeness, makePlate, place, planSearch, seenSquares, spread, squareAt, usualSize, type Plan } from './core/alike';
import { sayWhen } from './core/describe';
import { boxesOverlap, converter, gridBox, pixelSizeM, pixelToLngLat } from './core/geo';
import type { PixelBox } from './core/outline';
import { PlainError } from './core/raster';
import { limits } from './core/render';
import type { Mark } from './core/samples';
import type { AnalysisResult, Grid, LngLat, LngLatBox, Scene, Spot } from './core/types';
import type { Shape } from './core/vectors';
import { revealLayer } from './layers';
import { boxInPixels } from './outlining';
import { picture, readOver } from './asShown';
import * as s from './state';
import { NoModel, readParts } from './worker/alikeReader';
import { runJob } from './worker/client';

/** The Find alike method: the user marks an example, the model describes the whole image, and the places most like it are listed for the user to judge. */

/** Places suggested at a time. */
export const A_ROUND = 6;
/** More parts than this would take many minutes and fill the memory. */
export const MOST_PARTS = 120;

/** The examples that lie in this image, in its pixels. */
export function wantedInside(scene: Scene): { id: number; left: number; top: number; width: number; height: number; x: number; y: number }[] {
  const all = gridBox(scene.grid);
  return s.wanted.value.flatMap(({ id, box }) => {
    if (!boxesOverlap(all, box)) return [];
    const b = boxInPixels(scene.grid, box);
    if (!b) return [];
    const x = (b.left + b.right) / 2;
    const y = (b.top + b.bottom) / 2;
    return [{ id, left: b.left, top: b.top, width: b.right - b.left, height: b.bottom - b.top, x, y }];
  });
}

export function addWanted(box: LngLatBox): void {
  const scene = s.scene.value!;
  const b = boxInPixels(scene.grid, box);
  if (!b) return sayOnMap('That is outside your image');
  if (Math.min(b.right - b.left, b.bottom - b.top) < 2) return sayOnMap('Drag a box around the whole of it');
  s.mapNote.value = null;
  s.wanted.value = [...s.wanted.value, { id: s.newId(), box }];
}

export function removeWanted(id: number): void {
  s.wanted.value = s.wanted.value.filter((w) => w.id !== id);
}

type Inside = ReturnType<typeof wantedInside>;

/** What the next search would read and which examples it would go by. */
export const nextSearch = computed((): { plan: Plan; examples: Inside } | { missing: 'example' | 'example-on-screen' } => {
  const scene = s.scene.value;
  const inside = scene ? wantedInside(scene) : [];
  if (!scene || !inside.length) return { missing: 'example' };
  const { width, height } = scene.grid;
  const screen = s.searchWhere.value === 'screen' && s.onScreen.value;
  const seen = screen ? boxInPixels(scene.grid, screen) : { left: 0, top: 0, right: width, bottom: height };
  // An example is known by what the model makes of it, so it has to be among the ground that is read.
  const examples = seen ? inside.filter((e) => holdsPoint(seen, e)) : [];
  if (!seen || !examples.length) return { missing: 'example-on-screen' };
  const left = Math.floor(seen.left);
  const top = Math.floor(seen.top);
  const area = { left, top, width: Math.ceil(seen.right) - left, height: Math.ceil(seen.bottom) - top };
  return { plan: planSearch(area, Math.max(3, usualSize(examples))), examples };
});
const holdsPoint = (b: PixelBox, p: { x: number; y: number }): boolean => p.x >= b.left && p.x <= b.right && p.y >= b.top && p.y <= b.bottom;

/** Seconds a search is likely to take. The first guess comes from a laptop without a graphics card. */
export const likelySeconds = (p: Plan): number => 3 + p.parts.length * (s.readingPace.value ?? 1.5);

/** Everything needed to rank the places again without the model. */
interface Field {
  scene: Scene;
  plan: Plan;
  /** One description per place. This is most of the memory the method takes. */
  all: Float32Array;
  seen: Uint8Array;
  /** The pixels that had a picture when it was searched, inside the study area if there is one. */
  shown: Uint8Array;
  /** 1 for each place that lies outside the study area. An example may lie there, but nothing is suggested. */
  barred: Uint8Array | null;
  examples: { x: number; y: number }[];
  /** Where each suggested place lies, by its number. */
  at: Map<number, { x: number; y: number }>;
  next: number;
}
let field: Field | null = null;
effect(() => {
  if (!s.results.value.some((l) => l.result.method === 'alike')) field = null;
});

export function runAlike(): Promise<void> {
  const scene = s.scene.value!;
  const search = nextSearch.value;
  if ('missing' in search) return Promise.resolve();
  const { plan, examples } = search;
  const p = picture(scene);
  // The places are judged on what the model looked at, so a result that it read stays on the map.
  const over = readOver().length > 0;
  const { width, height } = scene.grid;
  s.mapMode.value = 'none';
  return whileBusy(
    'Finding places alike',
    async (signal, report) => {
      const all = new Float32Array(plan.cols * plan.rows * DEPTH);
      const plate = makePlate(p.rgba, width, height, plan.square);
      const parts = plan.parts.length;
      const read = await readParts(
        parts,
        (i) => cutPart(plate, plan, plan.parts[i]),
        (i, squares) => place(all, plan, plan.parts[i], squares),
        (at) => {
          if ('fetching' in at) return report(at.fetching, at.label);
          const left = at.pace === null || at.done >= parts ? null : at.pace * (parts - at.done);
          report(at.done / parts, `Reading the image, ${at.done} of ${parts} parts${left === null ? '' : `, ${left < 1 ? 1 : Math.ceil(left)} s left`}`);
        },
        signal,
      ).catch((e) => {
        if (!(e instanceof NoModel)) throw e;
        console.error(e);
        throw new PlainError('The model could not be loaded. Check that you are online, and try again.', { cause: e });
      });
      s.readingPace.value = read.pace;
      const seen = seenSquares(plan, p.rgba, width, height);
      const described = await runJob('describe', { all, seen, cols: plan.cols, rows: plan.rows }, report, signal, [all.buffer]);
      // Answers from the search before this one still hold, because they are about the same picture of the same ground.
      const kept = s.result.value?.method === 'alike' ? s.spots.value.filter((x) => x.verdict).map((x) => ({ ...x, round: 0 })) : [];
      const outside = s.outside.value;
      const barred = outside && Uint8Array.from(seen, (_, i) => {
        const x = Math.min(width - 1, Math.floor(plan.area.left + ((i % plan.cols) + 1) * plan.square));
        const y = Math.min(height - 1, Math.floor(plan.area.top + (Math.floor(i / plan.cols) + 1) * plan.square));
        return outside[y * width + x];
      });
      const next: Field = { scene, plan, all: described, seen, barred, shown: Uint8Array.from({ length: width * height }, (_, i) => (p.rgba[i * 4 + 3] && !outside?.[i] ? 1 : 0)), examples, at: new Map(kept.map((x) => [x.id, field!.at.get(x.id)!])), next: Math.max(0, ...kept.map((x) => x.id)) + 1 };
      const scores = rank(next, kept);
      batch(() => {
        dropLimits();
        showResult(resultFrom(next, scores, p.view, read.graphics));
        field = next;
        s.spots.value = kept;
        s.alikeRounds.value = [];
        s.roundStart.value = next.next;
        // The places are easier to judge on the picture itself than under a layer of scores.
        showLikeness(false, over);
        suggest(next, scores, A_ROUND);
      });
    },
    () => void runAlike(),
  );
}

/** Lays the scores of every place over the map, or takes them off and leaves what the model looked at. */
export function showLikeness(on: boolean, over = readOver().length > 0): void {
  const id = s.layerId.peek()!;
  if (on) revealLayer(id);
  else if (over) s.changeLayer(id, { shown: false });
  else s.showing.value = 'picture';
}

const judged = (list: Spot[], verdict: 'right' | 'wrong'): Spot[] => list.filter((p) => p.verdict === verdict);

function rank(f: Field, spots: Spot[]): Float32Array {
  const square = (p: { x: number; y: number }): number => squareAt(f.plan, p.x, p.y);
  const { left, top, width, height } = f.plan.area;
  const area = { left, top, right: left + width, bottom: top + height };
  const of = (verdict: 'right' | 'wrong'): number[] => judged(spots, verdict).map((p) => f.at.get(p.id)!).filter((p) => holdsPoint(area, p)).map(square);
  const scores = likeness(f.all, f.seen, [...f.examples.map(square), ...of('right')], of('wrong'));
  return f.barred ? scores.map((v, i) => (f.barred![i] ? NaN : v)) : scores;
}

/** Adds the best places that are not on the list yet. */
function suggest(f: Field, scores: Float32Array, most: number): void {
  const shown = s.spots.value;
  const px = pixelSizeM(f.scene.grid);
  const areaM2 = f.plan.size ** 2 * px.x * px.y;
  const more = bestPlaces(scores, f.plan, [...f.examples, ...shown.map((p) => f.at.get(p.id)!)], most).map((p): Spot => {
    const id = f.next++;
    f.at.set(id, p);
    return { id, lngLat: pixelToLngLat(f.scene.grid, p.x - 0.5, p.y - 0.5), areaM2, score: p.score, verdict: null, round: s.alikeRounds.value.length + 1 };
  });
  s.spots.value = [...shown, ...more];
  if (more.length < most) sayOnMap(more.length ? 'These are the last ones in this area' : 'There are no more places to suggest here');
}

/** This round's places. */
export const thisRound = computed(() => s.spots.value.filter((p) => p.id >= s.roundStart.value));
/** The places judged before it, which the present order has learned from. */
export const judgedBefore = computed(() => s.spots.value.filter((p) => p.verdict && p.id < s.roundStart.value));

/** Lists more places in the present order. */
export function suggestMore(): void {
  if (field) suggest(field, rank(field, judgedBefore.value), A_ROUND);
}

/** Says whether a place is right. Saying the same again takes it back. */
export function judge(id: number, verdict: 'right' | 'wrong'): void {
  s.spots.value = s.spots.value.map((p) => (p.id === id ? { ...p, verdict: p.verdict === verdict ? null : verdict } : p));
  s.unsavedVerdicts.value = true;
}

/** Ranks every place again by the user's answers and starts a new round. Places left open go back into the pool. */
export function learn(): void {
  const f = field;
  const r = s.result.value;
  if (!f || !r) return;
  const round = thisRound.value.filter((p) => p.verdict);
  const spots = s.spots.value.filter((p) => p.verdict);
  const scores = rank(f, spots);
  batch(() => {
    s.alikeRounds.value = [...s.alikeRounds.value, { judged: round.length, right: judged(round, 'right').length }];
    s.roundStart.value = f.next;
    s.spots.value = spots;
    dropLimits();
    s.result.value = { ...r, ...layerFrom(f, scores) };
    suggest(f, scores, A_ROUND);
  });
}

/** Likeness is measured afresh each time, so limits the user set for the last scores mean nothing for the next. */
function dropLimits(): void {
  const { alike, ...rest } = s.layerStyles.value;
  if (!alike?.range) return;
  const { range: _, ...kept } = alike;
  s.layerStyles.value = Object.keys(kept).length ? { ...rest, alike: kept } : rest;
}

const RAMP = ['#f3f2ea', '#dcd9ea', '#bcb4d9', '#9a89c2', '#7a5fa8', '#5b378a', '#371560'];

function layerFrom(f: Field, scores: Float32Array): Pick<AnalysisResult, 'values' | 'range'> {
  const values = spread(scores, f.plan, f.scene.grid, (i) => f.shown[i] > 0);
  return { values, range: limits(values) };
}

function resultFrom(f: Field, scores: Float32Array, view: string, graphics: boolean): AnalysisResult {
  const { scene, plan } = f;
  const px = pixelSizeM(scene.grid);
  const whole = plan.area.width === scene.grid.width && plan.area.height === scene.grid.height;
  return {
    method: 'alike',
    title: 'Places like the example',
    technical: 'Cosine similarity of TIPS features',
    grid: scene.grid,
    kind: 'score',
    ...layerFrom(f, scores),
    ramp: RAMP,
    lowLabel: 'Least like it',
    highLabel: 'Most like your example',
    meaning: ['Each place has a score for how much it looks like your examples. The score only ranks places within this search. It is not a chance of being right.'],
    checks: [
      'The model goes by looks alone. It does not know what a place is, how old it is or who made it.',
      'It finds only what can be seen in this picture. A place that is missing from the list may still be there, under trees or worn too low to show.',
      'The scores from two searches cannot be compared.',
      'Before you report a find, look at it on another date and in another view, and check it against maps and records.',
    ],
    settings: {
      examples: f.examples.length,
      example_size_m: Math.round(plan.size * Math.sqrt(px.x * px.y)),
      searched: whole ? 'whole image' : 'part of the image',
      picture: `${view}, ${sayWhen(scene)}`,
      model: 'TIPS S/14-HR vision encoder',
      graphics_card: graphics,
    },
  };
}

const YES = '#1d7a45';
const NO = '#a3402f';
const VERDICTS = { right: { group: 'Right', color: YES }, wrong: { group: 'Wrong', color: NO }, open: { group: 'Not checked', color: '#ffffff' } };

/** The ground a place was judged by: a square as large as the example, along the rows and columns of the image. */
function squareAround(g: Grid, p: Spot): Shape {
  const px = pixelSizeM(g);
  const half = Math.sqrt(p.areaM2 / (px.x * px.y)) / 2;
  const { fromLngLat, toLngLat } = converter(g.proj);
  const [x, y] = fromLngLat(...p.lngLat);
  const corner = (right: number, up: number): LngLat => toLngLat(x + right * half * g.resX, y + up * half * g.resY);
  return { type: 'Polygon', coordinates: [[corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), corner(-1, -1)]] };
}

/** What the search learned from or can learn from: the boxes the user drew, and the places they said Yes or No to. */
export function sampleAreas(): Mark[] {
  const scene = s.scene.value!;
  const { grid } = s.result.value!;
  // None of these was drawn at random, so they can teach a map but not test one.
  const mark = (name: string, like: boolean, part: Mark['properties'], shape: Shape): Mark => {
    const group = like ? 'Like the example' : 'Not like it';
    const color = like ? YES : NO;
    return { name, group, color, properties: { class: group, name, use: 'training', color, ...part }, shape };
  };
  const drawn = new Set(wantedInside(scene).map((w) => w.id));
  return [
    ...s.wanted.value
      .filter((w) => drawn.has(w.id))
      .map(({ box: [west, south, east, north] }, i) => mark(`Example ${i + 1}`, true, { source: 'drawn by you', likeness: null }, { type: 'Polygon', coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]] })),
    ...s.spots.value.filter((p) => p.verdict).map((p) => mark(`Place ${p.id}`, p.verdict === 'right', { source: 'found by Find alike, judged by you', likeness: Number(p.score.toFixed(4)) }, squareAround(grid, p))),
  ];
}

/** Every place on the list. The square says where to look and is no outline of what stands there. */
export function placesFound(): Mark[] {
  const { grid, settings } = s.result.value!;
  return s.spots.value.map((p) => {
    const { group, color } = VERDICTS[p.verdict ?? 'open'];
    const [lng, lat] = p.lngLat.map((v) => Number(v.toFixed(6)));
    return {
      name: `Place ${p.id}`,
      group,
      color,
      properties: { name: `Place ${p.id}`, your_answer: group.toLowerCase(), likeness: Number(p.score.toFixed(4)), listed_in: p.round ? `round ${p.round}` : 'an earlier search', middle_lng: lng, middle_lat: lat, square_side_m: Math.round(Math.sqrt(p.areaM2)), picture: String(settings.picture) },
      shape: squareAround(grid, p),
    };
  });
}
