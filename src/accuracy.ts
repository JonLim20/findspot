import { batch, computed, effect, signal, untracked } from '@preact/signals';
import { changeExamples, freeColour, MOST_CLASSES, sayOnMap, whileBusy } from './actions';
import { allocate, commonest, drawSample, nameCodes, plainName, sameClass, splitPlaces, type Allocation } from './core/accuracy';
import { CLASS_IDEAS } from './core/classColours';
import { COLUMNS } from './core/examples';
import { converter, lngLatToPixel, pixelSizeM, pixelToLngLat } from './core/geo';
import { lookedAt } from './core/named';
import { PlainError, rasterPixelSize, readOntoGrid } from './core/raster';
import { topThreshold } from './core/render';
import type { NamedSample } from './core/samples';
import { seededRandom } from './core/stats';
import type { AnalysisResult, ClassInfo, Grid, LngLat } from './core/types';
import { areasOf, boxOf, eachRun, type Shape } from './core/vectors';
import { layerName, splitScreen } from './layers';
import { seenResult } from './pixels';
import { openLocal, type LocalImage } from './sources/local';
import * as s from './state';

/**
 * Checking a map against what is really on the ground: which map, what is known about the ground, and which places
 * teach a map and which test it. The comparison itself is in matrix.ts.
 */

export type Part = 'map' | 'truth' | 'split' | 'matrix' | 'report';
export const open = signal(false);
export const part = signal<Part>('map');

/** Goes to a part of the window. Clicking on the map belongs to the part that started it. */
export function goTo(to: Part): void {
  batch(() => {
    stopMarking();
    part.value = to;
  });
}

// ---------- The map to test ----------

export interface TestedMap {
  layer: number;
  name: string;
  technical: string;
  grid: Grid;
  /** 0 where the map says nothing. */
  labels: Uint8Array;
  classes: Pick<ClassInfo, 'value' | 'name' | 'color'>[];
  /** Where the examples lay that taught it. */
  taught: LngLat[];
  /** How far around an example, in pixels of the map, it has practically seen the answer. */
  reach: number;
  /** Whether Findspot made two classes out of something else, such as a score. */
  made: boolean;
}

/** Why a result cannot be tested as a map of classes, or null when it can. */
export function whyNotTest({ result: r, topShare }: s.ResultLayer): string | null {
  if (r.method === 'alike') return 'Find alike suggests places, and your Yes and No answers there already say how often it is right.';
  if (r.season && r.kind === 'classes') return 'It says when something happened, and no one can check that by looking at a place. Show Higher or Lower instead, and only its strongest part.';
  if (r.kind === 'classes' || r.kind === 'outlines') return null;
  if (r.kind === 'shapes') return r.shapes!.form === 'any' ? 'It cuts the picture into shapes without saying which are of interest. Choose a form in Shapes, such as round, and it can be tested.' : null;
  if (r.mixture && r.mixture.shown !== 'misfit' && r.kind === 'colour') return 'It gives shares of several materials, not a map with classes. Show one material by itself and move the slider beside it, and the places with most of it can be tested.';
  if (r.mixture?.shown === 'misfit') return 'It shows how well the materials explain the image, and not what is there.';
  if (r.kind === 'colour') return 'It is a picture in three colours, not a map with classes.';
  return topShare < 1 ? null : 'It is a score that runs from low to high, not a map with classes. Show only its strongest part, with the slider beside its result, and that part can be tested.';
}

/** The two classes of a result that only marks something. */
const MARKED = [
  { value: 1, name: 'Feature', color: '#e0a100' },
  { value: 2, name: 'Background', color: '#8fa3a6' },
];

const made = new WeakMap<object, { share: number; labels: Uint8Array }>();

/** A result as a map of what it marks and what it does not. */
function markedOnly(r: AnalysisResult, topShare: number): Uint8Array {
  const key = r.outlines ?? r.shapes ?? r.values!;
  const old = made.get(key);
  if (old?.share === topShare) return old.labels;
  let labels: Uint8Array;
  if (r.outlines) {
    const data = s.scene.peek()?.bands[0].data;
    labels = Uint8Array.from({ length: r.grid.width * r.grid.height }, (_, i) => (data && data[i] !== data[i] ? 0 : 2));
    for (const { piece: p } of r.outlines.list) for (let i = 0; i < p.mask.length; i++) if (p.mask[i]) labels[(p.top + Math.floor(i / p.width)) * r.grid.width + p.left + (i % p.width)] = 1;
    // Ground that the model has not looked at is neither.
    if (r.naming) for (let i = 0; i < labels.length; i++) if (!lookedAt(r.naming, i % r.grid.width, Math.floor(i / r.grid.width))) labels[i] = 0;
  } else if (r.shapes) {
    const { ids, match } = r.shapes;
    labels = Uint8Array.from(ids, (id) => (!id ? 0 : match[id] > 0 ? 1 : 2));
  } else {
    const from = topThreshold(r.values!, topShare);
    labels = Uint8Array.from(r.values!, (v) => (v !== v ? 0 : v >= from ? 1 : 2));
  }
  made.set(key, { share: topShare, labels });
  return labels;
}

/** The patch that an example teaches and one more, in the pixels that the map was made with. */
const TAUGHT = 2;

/** The result that the user picked for the test. */
export const chosenMap = signal<number | null>(null);
let lastTested: TestedMap | null = null;
/** The map to test: the one the user picked, or the one they are working on, or else the newest that can be tested. */
export const tested = computed((): TestedMap | null => {
  const all = s.results.value;
  const l = [all.find((x) => x.id === chosenMap.value), s.layer.value, ...all].find((x) => x && !whyNotTest(x));
  if (!l) return (lastTested = null);
  const r = seenResult(l);
  const marks = r.kind !== 'classes';
  const labels = marks ? markedOnly(r, l.topShare) : r.labels!;
  const classes = marks ? MARKED : r.classes!;
  const name = layerName(l);
  // Fading a layer or moving it in the stack changes nothing here, and must not start the sums again.
  if (lastTested?.layer === l.id && lastTested.labels === labels && lastTested.classes === classes && lastTested.name === name) return lastTested;
  return (lastTested = { layer: l.id, name, technical: r.technical, grid: r.grid, labels, classes, taught: r.taught ?? [], reach: Math.max(1, Math.ceil((TAUGHT * l.result.grid.resX) / r.grid.resX - 0.01)), made: marks });
});

/** 1 for every pixel too close to an example that taught the map. Null when no examples did. */
export const nearTaught = computed((): Uint8Array | null => {
  const t = tested.value;
  if (!t?.taught.length) return null;
  const { width, height } = t.grid;
  const out = new Uint8Array(width * height);
  for (const at of t.taught) {
    const p = lngLatToPixel(t.grid, at);
    if (!p) continue;
    for (let y = Math.max(0, p.row - t.reach); y <= Math.min(height - 1, p.row + t.reach); y++) out.fill(1, y * width + Math.max(0, p.col - t.reach), y * width + Math.min(width, p.col + t.reach + 1));
  }
  return out;
});

// ---------- Classes on the ground ----------

export interface TruthClass {
  id: number;
  name: string;
  color: string;
}
export const classes = signal<TruthClass[]>([]);
/** Beyond this neither the table nor the colours can be read. */
export const MOST_TRUTH = 16;

/** Which class on the ground each class of a map stands for, by layer and value. */
const links = signal<Record<string, { to: number; /** What the map called it then. */ name: string }>>({});
const linkKey = (t: TestedMap, value: number): string => `${t.layer} ${value}`;
export const linkOf = (t: TestedMap, value: number): number | null => links.value[linkKey(t, value)]?.to ?? null;
export function link(t: TestedMap, value: number, to: number): void {
  links.value = { ...links.value, [linkKey(t, value)]: { to, name: plainName(t.classes.find((c) => c.value === value)!.name) } };
}

const COLOURS = ['#d1495b', '#00798c', '#edae49', '#30638e', '#7b4ea3', '#66a182', '#c97b2f', '#5c6b73'];
const nextColour = (): string => COLOURS.find((c) => !classes.peek().some((x) => x.color === c)) ?? COLOURS[classes.peek().length % COLOURS.length];

export function addTruthClass(name: string, color = ''): TruthClass {
  // The colour it has on the map, or else the one that people expect, such as blue for water.
  const wanted = color || sameClass(CLASS_IDEAS, name)?.color;
  const c = { id: s.newId(), name, color: wanted && !classes.peek().some((x) => x.color === wanted) ? wanted : nextColour() };
  classes.value = [...classes.peek(), c];
  return c;
}

const lastLabels = new Map<number, Uint8Array>();
/** Makes sure that every class of the map stands for a class on the ground, so that rows and columns of the matrix match. */
function matchClasses(t: TestedMap): void {
  const sameMap = lastLabels.get(t.layer) === t.labels;
  lastLabels.set(t.layer, t.labels);
  for (const c of t.classes) {
    const name = plainName(c.name);
    const old = links.peek()[linkKey(t, c.value)];
    const now = old && classes.peek().find((x) => x.id === old.to);
    if (now && old.name === name) continue;
    const twin = sameClass(classes.peek(), name);
    // The user gave a class of this very map another name, so the class on the ground follows.
    if (!twin && now && sameMap && now.name === old.name) changeClass(now.id, name);
    link(t, c.value, (twin ?? (now && sameMap ? now : null) ?? addTruthClass(name, c.color)).id);
  }
}
effect(() => {
  const t = tested.value;
  if (open.value && t) untracked(() => batch(() => matchClasses(t)));
});

export function changeClass(id: number, name: string): void {
  if (name.trim()) classes.value = classes.peek().map((c) => (c.id === id ? { ...c, name: name.trim() } : c));
}

/** How many places have this as their true class. */
export const uses = (id: number): number => places.value.filter((p) => p.classId === id).length + (sample.value?.points.filter((p) => p.answer === id).length ?? 0) + (raster.value && Object.values(raster.value.classOf).includes(id) ? 1 : 0);

export function removeTruthClass(id: number): void {
  batch(() => {
    changePlaces(places.value.filter((p) => p.classId !== id));
    if (sample.value) sample.value = { ...sample.value, points: sample.value.points.map((p) => (p.answer === id ? { ...p, answer: null } : p)) };
    if (raster.value) raster.value = { ...raster.value, classOf: Object.fromEntries(Object.entries(raster.value.classOf).map(([k, v]) => [k, v === id ? null : v])) };
    classes.value = classes.value.filter((c) => c.id !== id);
    if (active.value === id) stopMarking();
  });
}

/** The classes that matter now, in the order of the map: those it has, and others that something is known about. */
export const classesNow = computed((): TruthClass[] => {
  const t = tested.value;
  const colours = new Map<number, string>();
  if (t) for (const c of t.classes) if (linkOf(t, c.value) !== null && !colours.has(linkOf(t, c.value)!)) colours.set(linkOf(t, c.value)!, c.color);
  const seen = (c: TruthClass): TruthClass => ({ ...c, color: colours.get(c.id) ?? c.color });
  const first = [...colours.keys()].flatMap((id) => classes.value.filter((c) => c.id === id));
  // A class that was made for another map, and that nothing was ever said about, would only be in the way.
  const others = classes.value.filter((c) => !colours.has(c.id) && (uses(c.id) > 0 || own.value.has(c.id)));
  return [...first, ...others].map(seen);
});
/** Classes that the user added by hand. */
export const own = signal<ReadonlySet<number>>(new Set());
export function addOwnClass(name: string): TruthClass {
  const c = addTruthClass(name);
  own.value = new Set([...own.value, c.id]);
  return c;
}

// ---------- Marking on the map ----------

/** The class that the next click or area gets. */
export const active = signal<number | null>(null);
/** Corners of the area that is being drawn. */
export const draft = signal<LngLat[]>([]);
/** The check point whose question is on the screen. */
export const asking = signal<number | null>(null);
/** Whether the result is taken off the map while the user says what is on the ground. */
export const blind = signal(true);
const marking = computed(() => asking.value !== null || s.mapMode.value === 'known' || s.mapMode.value === 'digitise');

/** Knowing the map's answer sways one's own, so the result leaves the map until the user is done. */
let covered: { showing: s.Showing; divider: number | null } | null = null;
effect(() => {
  const hide = marking.value && blind.value;
  untracked(() =>
    batch(() => {
      if (hide && !covered) {
        covered = { showing: s.showing.value, divider: s.divider.value };
        splitScreen(null);
        s.showing.value = 'picture';
      } else if (!hide && covered) {
        s.showing.value = covered.showing;
        if (covered.divider !== null) splitScreen(covered.divider);
        covered = null;
      }
    }),
  );
});
effect(() => {
  if (s.mapMode.value !== 'digitise') draft.value = [];
});

export function mark(mode: 'known' | 'digitise', id: number): void {
  batch(() => {
    active.value = id;
    asking.value = null;
    s.mapMode.value = mode;
  });
}
export function stopMarking(): void {
  batch(() => {
    if (s.mapMode.value === 'known' || s.mapMode.value === 'digitise') s.mapMode.value = 'none';
    asking.value = null;
  });
}

// ---------- Places whose class is known ----------

export interface Place {
  id: number;
  classId: number;
  /** A point, or one area or more. */
  shape: Shape;
  role: 'train' | 'test';
  /** How it got here: “clicked”, “drawn”, “Teach”, or the name of a file. */
  from: string;
}
export const places = signal<Place[]>([]);
export const placeHistory = signal<Place[][]>([]);

export function changePlaces(next: Place[]): void {
  batch(() => {
    placeHistory.value = [...placeHistory.value.slice(-99), places.value];
    places.value = next;
    s.unsavedTruth.value = true;
  });
}
export function undoPlace(): void {
  const before = placeHistory.value.at(-1);
  if (draft.value.length) return void (draft.value = draft.value.slice(0, -1));
  if (!before) return;
  batch(() => {
    // A class that was removed since then would leave its places without a name.
    places.value = before.filter((p) => classes.value.some((c) => c.id === p.classId));
    placeHistory.value = placeHistory.value.slice(0, -1);
  });
}

const middleOf = (shape: Shape): LngLat => {
  const b = boxOf([shape]);
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
};
/** Where to look for a place. */
export const spotOf = (p: Place): LngLat => (p.shape.type === 'Point' ? (p.shape.coordinates as LngLat) : middleOf(p.shape));

const pixelCache = new WeakMap<Shape, { grid: Grid; pixels: number[] }>();
/** The pixels whose middles lie in a place. An area too small to hold any takes the one it lies in. */
export function pixelsOf(shape: Shape, grid: Grid): number[] {
  const old = pixelCache.get(shape);
  if (old?.grid === grid) return old.pixels;
  const found = new Set<number>();
  for (const rings of areasOf(shape)) eachRun(grid, rings, (row, from, to) => { for (let i = from; i < to; i++) found.add(row * grid.width + i); });
  if (!found.size) {
    const p = lngLatToPixel(grid, shape.type === 'Point' ? (shape.coordinates as LngLat) : middleOf(shape));
    if (p) found.add(p.row * grid.width + p.col);
  }
  const pixels = [...found];
  pixelCache.set(shape, { grid, pixels });
  return pixels;
}

export function addKnown(at: LngLat): void {
  const grid = s.scene.value?.grid;
  if (active.value === null || !grid) return;
  if (!lngLatToPixel(grid, at)) return sayOnMap('That is outside your image');
  changePlaces([...places.value, { id: s.newId(), classId: active.value, shape: { type: 'Point', coordinates: at }, role: 'test', from: 'clicked' }]);
}

/** Closes the area being drawn. */
export function closeDraft(): void {
  const corners = draft.value;
  if (active.value === null || !corners.length) return;
  if (corners.length < 3) return sayOnMap('An area needs at least three corners');
  const grid = s.scene.value?.grid;
  const shape: Shape = { type: 'Polygon', coordinates: [[...corners, corners[0]]] };
  if (!grid || !pixelsOf(shape, grid).length) return sayOnMap('That is outside your image');
  batch(() => {
    changePlaces([...places.value, { id: s.newId(), classId: active.value!, shape, role: 'test', from: 'drawn' }]);
    draft.value = [];
  });
}

/** Every place with its class, to save as a file. Check points that were answered belong to it too. */
export function samplesNow(): NamedSample[] {
  const by = new Map(classesNow.value.map((c) => [c.id, c]));
  const of = (id: number, rest: Pick<NamedSample, 'use' | 'from' | 'shape'>): NamedSample[] => (by.has(id) ? [{ name: by.get(id)!.name, color: by.get(id)!.color, ...rest }] : []);
  return [
    ...places.value.flatMap((p) => of(p.classId, { use: p.role === 'train' ? 'training' : 'testing', from: p.from, shape: p.shape })),
    ...(sample.value?.points ?? []).flatMap((p) => (typeof p.answer === 'number' ? of(p.answer, { use: 'testing', from: RANDOM, shape: { type: 'Point', coordinates: p.at } }) : [])),
  ];
}
const RANDOM = 'random check point';

// ---------- Random check points ----------

export interface CheckPoint {
  id: number;
  at: LngLat;
  /** The class of the map it was drawn from, by its place in the list. */
  stratum: number;
  /** What is there, or that the user could not tell, or null before they have looked. */
  answer: number | 'unsure' | null;
}
export interface Sample {
  points: CheckPoint[];
  strata: { name: string; color: string; size: number; values: number[] }[];
  how: Allocation;
  seed: number;
  /** The map they were drawn from, to draw more in the same way. */
  map: string;
  grid: Grid;
  labels: Uint8Array;
  skip: Uint8Array | null;
  /** Whether the map was off the screen for every answer so far. */
  blind: boolean;
}
export const sample = signal<Sample | null>(null);
/** How many points to draw. Null leaves it to Findspot. */
export const wantedPoints = signal<number | null>(null);
export const howDrawn = signal<Allocation>('balanced');

const usual = (t: TestedMap): number => Math.min(300, Math.max(100, 50 * t.classes.length));
export const pointsNow = computed(() => wantedPoints.value ?? (tested.value ? usual(tested.value) : 200));

const randomSeed = (): number => 1 + Math.floor(Math.random() * 999_999);

/** Pixels of each class that a point can fall on. */
export const strataNow = computed((): Sample['strata'] => {
  const t = tested.value;
  if (!t) return [];
  const counts = new Array<number>(256).fill(0);
  const skip = nearTaught.value;
  for (let i = 0; i < t.labels.length; i++) if (!skip?.[i]) counts[t.labels[i]]++;
  if (howDrawn.value === 'anywhere') return [{ name: 'the whole map', color: '#5c6b73', size: t.classes.reduce((n, c) => n + counts[c.value], 0), values: t.classes.map((c) => c.value) }];
  return t.classes.map((c) => ({ name: plainName(c.name), color: c.color, size: counts[c.value], values: [c.value] }));
});
export const planNow = computed(() => allocate(strataNow.value.map((x) => x.size), pointsNow.value, howDrawn.value));

function draw(from: Pick<Sample, 'labels' | 'grid' | 'strata'>, wanted: number[], skip: Uint8Array | null, seed: number): CheckPoint[] {
  return drawSample(from.labels, from.strata.map((x) => x.values), wanted, skip, seededRandom(seed)).map(({ pixel, stratum }) => ({
    id: s.newId(),
    at: pixelToLngLat(from.grid, pixel % from.grid.width, Math.floor(pixel / from.grid.width)),
    stratum,
    answer: null,
  }));
}

export function placeSample(): void {
  const t = tested.value;
  if (!t) return;
  const seed = randomSeed();
  const from = { labels: t.labels, grid: t.grid, strata: strataNow.value };
  const skip = nearTaught.value;
  sample.value = { ...from, points: draw(from, planNow.value, skip, seed), how: howDrawn.value, seed, map: t.name, skip, blind: true };
}

/** Draws more points in the same way, so that all of them together are still one random sample. */
export function morePoints(n: number): void {
  const now = sample.value;
  if (!now) return;
  const skip = now.skip?.slice() ?? new Uint8Array(now.labels.length);
  const taken = now.strata.map(() => 0);
  for (const p of now.points) {
    const { col, row } = lngLatToPixel(now.grid, p.at)!;
    skip[row * now.grid.width + col] = 1;
    taken[p.stratum]++;
  }
  const wanted = allocate(now.strata.map((x, h) => x.size - taken[h]), n, now.how);
  sample.value = { ...now, points: [...now.points, ...draw(now, wanted, skip, now.seed + now.points.length)] };
}

export function dropSample(): void {
  batch(() => {
    asking.value = null;
    sample.value = null;
  });
}

export const answered = computed(() => sample.value?.points.filter((p) => p.answer !== null).length ?? 0);

/** Opens the first question without an answer, after the one on the screen if there is one. */
export function askNext(): void {
  const points = sample.value?.points ?? [];
  const at = points.findIndex((p) => p.id === asking.value);
  const next = points.slice(at + 1).find((p) => p.answer === null) ?? points.find((p) => p.answer === null);
  batch(() => {
    if (s.mapMode.value !== 'none') s.mapMode.value = 'none';
    asking.value = next?.id ?? null;
  });
}
export function askStep(by: number): void {
  const points = sample.value?.points ?? [];
  const to = points[points.findIndex((p) => p.id === asking.value) + by];
  if (to) asking.value = to.id;
}

export function answer(a: number | 'unsure'): void {
  const now = sample.value;
  const id = asking.value;
  if (!now || id === null) return;
  batch(() => {
    sample.value = { ...now, points: now.points.map((p) => (p.id === id ? { ...p, answer: a } : p)), blind: now.blind && blind.value };
    s.unsavedTruth.value = true;
    askNext();
  });
}

// ---------- Ground truth from a file of points or areas ----------

/** The layer whose features become places, and what its values mean. */
export interface FileChoice {
  layer: number;
  /** The column with the class. Null when everything in the file is one class. */
  column: string | null;
  /** By value, or under '' when there is no column: a class, a new class of that name, or nothing. */
  classOf: Record<string, number | 'new' | null>;
}
export const fileChoice = signal<FileChoice | null>(null);
const MOST_VALUES = 40;

const usable = (l: s.OwnLayer): s.OwnLayer['features'] => l.features.filter((f) => /Point/.test(f.shape.type) || areasOf(f.shape).length);
export const usableIn = (l: s.OwnLayer): number => usable(l).length;

/** The values of a column and how often each occurs, or null when there are too many to be classes. */
export function valuesIn(l: s.OwnLayer, column: string): Map<string, number> | null {
  const out = new Map<string, number>();
  for (const f of usable(l)) {
    const v = f.properties[column];
    if (v === null || v === undefined || v === '' || typeof v === 'object') continue;
    out.set(String(v).trim(), (out.get(String(v).trim()) ?? 0) + 1);
    if (out.size > MOST_VALUES) return null;
  }
  return out.size ? out : null;
}
export const columnsIn = (l: s.OwnLayer): string[] => [...new Set(usable(l).flatMap((f) => Object.keys(f.properties)))].filter((c) => !c.startsWith('@') && valuesIn(l, c));

export function chooseFile(l: s.OwnLayer): void {
  const all = columnsIn(l);
  const best = COLUMNS.map((c) => all.find((x) => x.toLowerCase() === c)).find((x) => x) ?? all.find((c) => [...valuesIn(l, c)!.keys()].some((v) => sameClass(classesNow.value, v)));
  chooseColumn(l, best ?? null);
}
export function chooseColumn(l: s.OwnLayer, column: string | null): void {
  const values = column === null ? null : valuesIn(l, column);
  const guess = (v: string): number | 'new' => sameClass(classesNow.value, v)?.id ?? 'new';
  fileChoice.value = { layer: l.id, column, classOf: values ? Object.fromEntries([...values.keys()].map((v) => [v, guess(v)])) : { '': sameClass(classesNow.value, l.name)?.id ?? classesNow.value[0]?.id ?? 'new' } };
}

/** Turns the features of the chosen file into places. Taking the same file again replaces what it gave before. */
export function takeFile(): void {
  const choice = fileChoice.value;
  const l = s.ownLayers.value.find((x) => x.id === choice?.layer);
  if (!choice || !l) return;
  const { column } = choice;
  const of = new Map<string, number>();
  const wanted = Object.entries(choice.classOf).filter(([, to]) => to === 'new').length;
  if (classesNow.value.length + wanted > MOST_TRUTH) return void (s.problem.value = { message: `That would make more than ${MOST_TRUTH} classes, which no table can show. Join some of them to a class you have, or leave them out.` });
  batch(() => {
    for (const [v, to] of Object.entries(choice.classOf)) if (to !== null) of.set(v, to === 'new' ? (sameClass(classes.value, v || l.name) ?? addTruthClass(v || l.name)).id : to);
    const added = usable(l).flatMap((f): Place[] => {
      const classId = of.get(column === null ? '' : String(f.properties[column] ?? '').trim());
      if (classId === undefined) return [];
      // A file saved here says which places teach.
      const role = f.properties.use === 'training' ? 'train' : 'test';
      const shapes: Shape[] = f.shape.type === 'MultiPoint' ? f.shape.coordinates.map((c) => ({ type: 'Point', coordinates: c })) : /Line/.test(f.shape.type) ? [{ type: 'MultiPolygon', coordinates: areasOf(f.shape) }] : [f.shape];
      return shapes.map((shape) => ({ id: s.newId(), classId, shape, role, from: l.name }));
    });
    changePlaces([...places.value.filter((p) => p.from !== l.name), ...added]);
    // They now lie on the map in the colours of their classes, and twice would be too much.
    s.ownLayers.value = s.ownLayers.value.map((x) => (x.id === l.id ? { ...x, shown: false } : x));
    fileChoice.value = null;
  });
}

// ---------- Ground truth from a map of classes ----------

export interface TruthRaster {
  name: string;
  image: LocalImage;
  grid: Grid;
  /** The code at each pixel of the map that is tested. */
  values: Float32Array;
  codes: { code: number; name: string | null; share: number }[];
  classOf: Record<number, number | null>;
  /** Side of its pixels in metres. */
  pixel: number;
  notes: string[];
}
export const raster = signal<TruthRaster | null>(null);
const MOST_CODES = 40;

export function openRasterTruth(file: File): Promise<void> {
  return whileBusy('Opening your ground truth map', async (signal, report) => {
    report(null, 'Reading it on your computer');
    await readRaster(await openLocal(file, file.name), signal);
  });
}
/** Reads it again for another image, or for a map with other pixels. */
export const readRasterAgain = (): Promise<void> => whileBusy('Reading your ground truth map', (signal) => readRaster(raster.value!.image, signal, raster.value!.classOf));

async function readRaster(image: LocalImage, signal: AbortSignal, known: TruthRaster['classOf'] = {}): Promise<void> {
  const grid = tested.value?.grid ?? s.scene.value!.grid;
  const r = image.raster;
  const one = rasterPixelSize(r);
  const pixel = pixelSizeM({ ...grid, proj: r.proj, left: r.affine[2], top: r.affine[5], resX: one.x, resY: one.y, width: r.width, height: r.height });
  const here = pixelSizeM(grid);
  // A finer map has several answers for each pixel, and the commonest of them counts.
  const times = Math.min(3, Math.max(1, Math.round(here.x / pixel.x)));
  const fine = { ...grid, resX: grid.resX / times, resY: grid.resY / times, width: grid.width * times, height: grid.height * times };
  const [read] = await readOntoGrid(r, [0], fine, { categorical: true, signal });
  const values = commonest(read, grid.width, grid.height, times);
  const counts = new Map<number, number>();
  let seen = 0;
  for (const v of values) {
    if (v !== v) continue;
    seen++;
    counts.set(v, (counts.get(v) ?? 0) + 1);
    if (counts.size > MOST_CODES || !Number.isInteger(v)) throw new PlainError(`“${image.name}” holds measurements, not classes. Findspot needs a map with one number for each class, such as 1 for forest and 2 for water.`);
  }
  if (!seen) throw new PlainError(`“${image.name}” does not cover your image, or holds nothing there.`);
  const codes = [...counts.keys()].sort((a, b) => a - b);
  const { names, worldcover } = nameCodes(codes, Object.values(r.tags).join(' '));
  const notes: string[] = [];
  if (worldcover) notes.push('Its numbers are those of ESA WorldCover, so Findspot has named them. WorldCover is itself a map made by a computer, and about one pixel in four is wrong. It can show where two maps differ, but not which is right.');
  if (pixel.x > here.x * 1.5) notes.push(`Its pixels are ${Math.round(pixel.x)} m wide and those of your map ${Math.round(here.x)} m, so your map will seem wrong along edges where it only shows more detail.`);
  if (r.about) notes.push(r.about);
  batch(() => {
    const classOf: TruthRaster['classOf'] = {};
    for (const c of codes) classOf[c] = c in known ? known[c] : names.has(c) ? (sameClass(classes.value, names.get(c)!)?.id ?? null) : null;
    raster.value = { name: image.name, image, grid, values, codes: codes.map((code) => ({ code, name: names.get(code) ?? null, share: counts.get(code)! / seen })), classOf, pixel: pixel.x, notes };
  });
}

export function matchCode(code: number, to: number | 'new' | null): void {
  const r = raster.value;
  if (!r) return;
  batch(() => {
    const name = r.codes.find((c) => c.code === code)?.name ?? `Class ${code}`;
    raster.value = { ...r, classOf: { ...r.classOf, [code]: to === 'new' ? (sameClass(classes.value, name) ?? addTruthClass(name)).id : to } };
  });
}
export const rasterFits = computed(() => raster.value !== null && raster.value.grid === tested.value?.grid);

/** Takes points for training from the ground truth map: the same number for each class, away from edges between classes. */
export function pointsFromRaster(each: number): void {
  const r = raster.value;
  if (!r) return;
  const { width, height } = r.grid;
  const ids = [...new Set(Object.values(r.classOf).filter((v) => v !== null))];
  const at = (i: number): number => (r.values[i] === r.values[i] ? ids.indexOf(r.classOf[r.values[i]] ?? -1) + 1 : 0);
  const labels = new Uint8Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const c = at(i);
      if (c && [-width - 1, -width, -width + 1, -1, 1, width - 1, width, width + 1].every((d) => at(i + d) === c)) labels[i] = c;
    }
  }
  const drawn = drawSample(labels, ids.map((_, k) => [k + 1]), ids.map(() => each), null, seededRandom(randomSeed()));
  changePlaces([...places.value.filter((p) => p.from !== r.name), ...drawn.map(({ pixel, stratum }): Place => ({ id: s.newId(), classId: ids[stratum], shape: { type: 'Point', coordinates: pixelToLngLat(r.grid, pixel % width, Math.floor(pixel / width)) }, role: 'train', from: r.name }))]);
}

// ---------- Training and testing ----------

/** Share of the places that teach. */
export const trainShare = signal(0.5);

export function split(): void {
  const grid = s.scene.value?.grid;
  if (!grid) return;
  const { fromLngLat } = converter(grid.proj);
  const train = splitPlaces(
    places.value.map((p) => {
      const [x, y] = fromLngLat(...spotOf(p));
      return { id: p.id, classId: p.classId, x: (x - grid.left) / grid.resX, y: (grid.top - y) / grid.resY };
    }),
    trainShare.value,
    randomSeed(),
  );
  changePlaces(places.value.map((p) => ({ ...p, role: train.has(p.id) ? 'train' : 'test' })));
}

/** The class of Teach that has this name, or a new one. */
function teachClass(list: s.TeachClass[], c: TruthClass): s.TeachClass {
  const old = sameClass(list, c.name);
  if (old) return old;
  if (list.length >= MOST_CLASSES) throw new PlainError(`Teach can keep ${MOST_CLASSES} classes apart, and this would make more. Remove one of its classes, or leave a class of yours out of the training places.`);
  const color = freeColour(list, c.name, c.color);
  const fresh = { id: s.newId(), name: c.name, color, usual: color };
  list.push(fresh);
  return fresh;
}

/** Examples in Teach that came from this window. They are replaced when it hands over new ones. */
let given = new Set<number>();
/** How many examples one area gives. More from the same field would say the same again. */
const FROM_AREA = 20;

/** Hands the training places to Teach, and opens it. */
export function giveToTeach(): void {
  const grid = s.scene.value?.grid;
  const train = places.value.filter((p) => p.role === 'train');
  if (!grid || !train.length) return;
  try {
    const list = [...s.teachClasses.value];
    const random = seededRandom(1);
    const fresh = train.flatMap((p): s.Example[] => {
      const classId = teachClass(list, classes.value.find((c) => c.id === p.classId)!).id;
      const pixels = pixelsOf(p.shape, grid);
      if (p.shape.type === 'Point') return pixels.length ? [{ id: s.newId(), classId, at: p.shape.coordinates as LngLat }] : [];
      const labels = new Uint8Array(pixels.length).fill(1);
      return drawSample(labels, [[1]], [FROM_AREA], null, random).map(({ pixel: k }) => ({ id: s.newId(), classId, at: pixelToLngLat(grid, pixels[k] % grid.width, Math.floor(pixels[k] / grid.width)) }));
    });
    batch(() => {
      changeExamples([...s.examples.value.filter((e) => !given.has(e.id)), ...fresh]);
      s.teachClasses.value = list;
      given = new Set(fresh.map((e) => e.id));
      stopMarking();
      s.step.value = 'analyse';
      s.openMethod.value = 'teach';
      s.methodFace.value = 'explain';
    });
  } catch (e) {
    if (!(e instanceof PlainError)) throw e;
    s.problem.value = { message: e.message };
  }
}

/** Takes the examples of Teach as places, holds some back for the test, and leaves Teach with the rest. */
export function holdBack(): void {
  const grid = s.scene.value?.grid;
  if (!grid) return;
  const { fromLngLat } = converter(grid.proj);
  const named = new Map(s.teachClasses.value.map((c) => [c.id, c]));
  const inside = s.examples.value.filter((e) => named.has(e.classId) && lngLatToPixel(grid, e.at));
  batch(() => {
    const truth = new Map([...named.values()].map((c) => [c.id, (sameClass(classes.value, c.name) ?? addTruthClass(c.name, c.color)).id]));
    // Those held back before take part in the new split.
    const before = places.value.filter((p) => p.from === 'Teach' && p.role === 'test');
    const all = [...inside.map((e) => ({ id: e.id, classId: truth.get(e.classId)!, at: e.at })), ...before.map((p) => ({ id: p.id, classId: p.classId, at: spotOf(p) }))];
    const train = splitPlaces(
      all.map((x) => {
        const [mx, my] = fromLngLat(...x.at);
        return { ...x, x: (mx - grid.left) / grid.resX, y: (grid.top - my) / grid.resY };
      }),
      trainShare.value,
      randomSeed(),
    );
    const teachId = new Map([...truth].map(([teach, t]) => [t, teach]));
    const back = before.filter((p) => train.has(p.id) && teachId.has(p.classId)).map((p): s.Example => ({ id: s.newId(), classId: teachId.get(p.classId)!, at: spotOf(p) }));
    const held = new Set(inside.filter((e) => !train.has(e.id)).map((e) => e.id));
    changePlaces([...places.value.filter((p) => p.from !== 'Teach'), ...all.map((x): Place => ({ id: s.newId(), classId: x.classId, shape: { type: 'Point', coordinates: x.at }, role: train.has(x.id) ? 'train' : 'test', from: 'Teach' }))]);
    changeExamples([...s.examples.value.filter((e) => !held.has(e.id)), ...back]);
    given = new Set([...inside.filter((e) => train.has(e.id)), ...back].map((e) => e.id));
  });
}
