import { batch, computed, effect, signal, type Signal } from '@preact/signals';
import type { BlendId } from './core/composite';
import type { Correction, Frame, PixelBox } from './core/outline';
import type { AnalysisResult, BandKey, Grid, LngLat, LngLatBox, MethodId, OutlinedFeature, Scene, Spot } from './core/types';
import type { Form } from './core/shapes';
import type { Reading } from './core/separate';
import type { GoalId } from './core/suggest';
import { formulaOf, ownIndex } from './core/indices';
import type { LayerStyle } from './core/ramps';
import { isLayer, layerKey, viewsFor, type Mix, type View } from './core/views';
import type { BandLayout } from './sources/bandNames';
import type { Candidate, SensorId, SortBy } from './sources/catalogue';
import type { LocalImage } from './sources/local';
import type { Choosing, MosaicSettings } from './sources/mosaic';

export const STEPS = [
  { id: 'place', name: 'Place', tip: 'Choose where to look, or open your own image.' },
  { id: 'image', name: 'Image', tip: 'Choose a source, then a picture from it.' },
  { id: 'look', name: 'Look', tip: 'See the picture in different band combinations and check that it is good enough.' },
  { id: 'analyse', name: 'Analyse', tip: 'Pick a method, set it up and run it.' },
  { id: 'save', name: 'Save', tip: 'Check the result against the picture, then download it.' },
] as const;
export type StepId = (typeof STEPS)[number]['id'];

/** Where the open image came from, so it can be read again in more detail or for another date. */
export type Source =
  | { type: 'archive'; candidate: Candidate }
  | { type: 'file'; image: LocalImage; layout: BandLayout }
  | { type: 'mosaic'; chosen: Candidate[]; settings: MosaicSettings; choosing: Choosing; from: string; to: string };

export type MapMode = 'none' | 'draw' | 'spot' | 'teach' | 'pin' | 'outline' | 'alike';

export interface TeachClass {
  id: number;
  name: string;
  color: string;
}
export interface Example {
  id: number;
  classId: number;
  at: LngLat;
}
/** What one place reflects. */
export interface SpotReading {
  id: number;
  at: LngLat;
  values: Reading[];
  /** Clear dates behind this pixel of a mosaic. */
  looks?: number;
}
/** The picture alone, the picture of the second date, the picture with the doubtful places striped, or the result. */
export type Showing = 'picture' | 'second' | 'unsure' | 'result';
export interface Pin {
  id: number;
  at: LngLat;
  note: string;
}

export interface Busy {
  title: string;
  label: string;
  progress: number | null;
  cancel?: () => void;
}

/** A preference that is still there on the next visit. It stays on this computer. */
function kept<T>(name: string, initial: T): Signal<T> {
  const key = `findspot:${name}`;
  let first = initial;
  try {
    const old = localStorage.getItem(key);
    if (old !== null) first = JSON.parse(old) as T;
  } catch {
    // Storage can be switched off, and then the preference lasts for this visit only.
  }
  const value = signal(first);
  effect(() => {
    const now = JSON.stringify(value.value);
    try {
      localStorage.setItem(key, now);
    } catch {
      // As above.
    }
  });
  return value;
}

/** Whether the small questions that open an answer are shown at all. */
export const prompts = kept('prompts', true);
/** Sections the user opened or closed by hand, by name. */
export const sections = kept<Record<string, boolean>>('sections', {});
/** The one question whose answer is open. */
export const openPrompt = signal<string | null>(null);

export const step = signal<StepId>('place');
export const mapMode = signal<MapMode>('none');
export const background = signal<'map' | 'satellite'>('map');

export const area = signal<LngLatBox | null>(null);
export const placeName = signal('');

export const sensorId = signal<SensorId>('sentinel2');
/** False while the whole catalogue of sources is showing, true once the user has picked one. */
export const sourceChosen = signal(false);
export const dateRange = signal<{ preset: 'recent' | 'year' | 'three' | 'all' | 'custom'; from: string; to: string }>({ preset: 'year', from: '', to: '' });
/** Months to list, from 1. Empty means every month. */
export const months = signal<number[]>([]);
/** Most cloud to list, in percent. 100 lists everything. */
export const maxCloud = signal(100);
export const sortBy = signal<SortBy>('best');
export const candidates = signal<Candidate[] | null>(null);
export const searchState = signal<{ state: 'idle' | 'searching' | 'failed'; message?: string; found?: number }>({ state: 'idle' });
/** Goes up by one with every finished search. */
export const searchCount = signal(0);

export const source = signal<Source | null>(null);
/** Everything the open image covers, kept so the user can return after focusing on a part. */
export const wholeBox = signal<LngLatBox | null>(null);
export const scene = signal<Scene | null>(null);
export const pendingFile = signal<{ image: LocalImage; layout: BandLayout; purpose: 'main' | 'second' } | null>(null);
export const isPractice = signal(false);

export const viewId = signal('natural');
/** The ready-made view the user looked at last, to go back to from their own bands. */
export const readyView = signal<string | null>(null);
/** The bands the user chose to look at. */
export const mix = signal<Mix | null>(null);
/** An index the user is making: two bands to compare, or a formula of any kind. */
export interface IndexDraft {
  by: 'pair' | 'formula';
  pair: [BandKey, BandKey];
  text: string;
  name: string;
}
export const indexDraft = signal<IndexDraft | null>(null);
/** The last of its versions that could be worked out, as an id that holds its name and formula. */
export const indexId = signal<string | null>(null);
/** Indices the user kept, on this computer. */
export const keptIndices = kept<string[]>('indices', []);
// Storage can hold something an older or newer version of the page wrote.
if (!Array.isArray(keptIndices.value) || !keptIndices.value.every(readable)) keptIndices.value = [];
function readable(id: unknown): boolean {
  try {
    return typeof id === 'string' && Boolean(ownIndex(id, []));
  } catch {
    return false;
  }
}
/** Colours and limits the user gave to a single band or score, by band or score. They hold wherever it is shown. */
export const layerStyles = signal<Record<string, LayerStyle>>({});
/** What the scores of a result are called, to find the user's colours for them. */
export const scoreOf = (r: AnalysisResult): string => String(r.settings.score ?? r.method);
/** The user's colours and limits for a score, wherever it is shown. */
export const styleOf = (score: string): LayerStyle | undefined => layerStyles.value[formulaOf(score)];
/** Share of the darkest and of the brightest pixels that go fully dark or bright, to stretch the contrast. */
export const clip = signal(0.02);
export const brightness = signal(0);
export const imageOpacity = signal(1);
export const hideCloud = signal(true);
/** Places the user clicked to read what they reflect, oldest first. */
export const spotReadings = signal<SpotReading[]>([]);
/** A short remark on the map, such as why a click did nothing. */
export const mapNote = signal<string | null>(null);

/** What lies on the map in Analyse and Save. */
export const showing = signal<Showing>('result');
/** True while the user holds the key that uncovers the picture. */
export const peeking = signal(false);

export const goal = signal<GoalId>('unsure');
export const openMethod = signal<MethodId | null>(null);
/** Which face of the method card is showing. */
export const methodFace = signal<'explain' | 'result'>('explain');

/** Bands the user has left out of the analysis. */
export const bandsLeftOut = signal<BandKey[]>([]);
export const highlightMeasure = signal<string | null>(null);
export const groupCount = signal(6);
export const tidy = signal(1);
export const compareMeasure = signal<string | null>(null);
export const compareStrict = signal(3);
export const compareRemoveShift = signal(true);
export const second = signal<{ scene: Scene; source: Source | null } | null>(null);

/** 0 gives the smallest shapes and 1 the biggest. */
export const shapeSize = signal(0.5);
export const shapeForm = signal<Form>('any');
/** 0 accepts shapes loosely like the form and 1 only nearly perfect ones. */
export const shapeCloseness = signal(0.4);

export const teachTrees = signal(100);
export const teachTexture = signal(true);
export const teachClasses = signal<TeachClass[]>([]);
export const teachActive = signal<number | null>(null);
export const examples = signal<Example[]>([]);
/** The examples and classes as they were before each change, so that a change can be undone. */
export const exampleHistory = signal<{ examples: Example[]; classes: TeachClass[] }[]>([]);
/** A feature traced by the user, with everything needed to correct it further. */
export interface Outline extends OutlinedFeature {
  grid: Grid;
  /** The part of the picture the model looked at. Null while the outline is laid over another image, and then it cannot be corrected. */
  frame: Frame | null;
  /** The picture it was traced on, such as natural colour. */
  view: string;
  /** The satellite and date it was traced on. */
  image: string;
  /** Tells apart what the model has been shown. */
  picture: string;
  box: PixelBox | null;
  clicks: Correction[];
  /** The model's rough answer, which the next correction starts from. */
  scores: Float32Array | null;
  /** Small, middle and large answers to a single click, until one of them is corrected. */
  sizes: { piece: OutlinedFeature['piece']; scores: Float32Array }[] | null;
  /** The outline as it was traced, while it is laid over another image that may show only a part of it. */
  home: Outline | null;
}
export const outlines = signal<Outline[]>([]);
/** Outlines that lie wholly outside the open image. They come back with an image that holds them. */
export const outlinesAway = signal<Outline[]>([]);
export const outlineActive = signal<number | null>(null);
/** The outlines as they were before each change. */
export const outlineHistory = signal<{ outlines: Outline[]; active: number | null }[]>([]);
/** What the model is doing right now, while the map stays free to use. */
export const outlineDoing = signal<'reading' | 'tracing' | null>(null);
/** True while dragging moves the map instead of drawing a box. */
export const outlineMoving = signal(false);

/** A box the user drew around something they want to find more of. */
export interface Wanted {
  id: number;
  box: LngLatBox;
}
export const wanted = signal<Wanted[]>([]);
/** Whether Find alike searches the whole image or only the part on the screen. */
export const searchWhere = signal<'image' | 'screen'>('image');
/** The part of the world on the screen, beside the panel. */
export const onScreen = signal<LngLatBox | null>(null);
/** Seconds this computer takes to read one part of an image, once it has read any. */
export const readingPace = kept<number | null>('reading-pace', null);
/** How each round of suggestions went: places judged, and how many of them were right. */
export const alikeRounds = signal<{ judged: number; right: number }[]>([]);
/** Number of the first place in the present round. */
export const roundStart = signal(1);

/** Work done by hand that no file holds yet. */
export const unsavedOutlines = signal(false);
export const unsavedVerdicts = signal(false);
export const unsavedExamples = signal(false);
export const unsavedPins = signal(false);

export const result = signal<AnalysisResult | null>(null);
export const resultOpacity = signal(1);
export const onlyClass = signal<number | null>(null);
export const topShare = signal(1);
export const showUnreliable = signal(true);
/** Position of the before/after divider across the map, 0 to 1, or null when off. */
export const divider = signal<number | null>(null);
export const spots = signal<Spot[]>([]);
export const pins = signal<Pin[]>([]);
export const hideLocation = signal(false);

export const busy = signal<Busy | null>(null);
export interface Problem {
  message: string;
  retry?: () => void;
  /** The page is older than the site, so only loading it again helps. */
  reload?: boolean;
  /** What the browser said, for whoever has to find out why. */
  detail?: string;
}
export const problem = signal<Problem | null>(null);
export const helpOpen = signal(false);

export const views = computed(() => (scene.value ? viewsFor(scene.value, { mix: mix.value, index: indexId.value, kept: keptIndices.value }) : []));
export const view = computed((): View | null => {
  const v = views.value.find((x) => x.id === viewId.value) ?? views.value[0] ?? null;
  const style = v && isLayer(v) ? layerStyles.value[layerKey(v)] : undefined;
  return style ? { ...v, style } : v;
});

const late = computed(() => step.value === 'analyse' || step.value === 'save');
/** Which date is on the map. */
export const under = computed((): 'main' | 'second' => (late.value && showing.value === 'second' && second.value ? 'second' : 'main'));
/** What lies over it. */
export const over = computed((): 'none' | 'unsure' | 'result' => {
  const r = result.value;
  if (!late.value || !r || peeking.value) return 'none';
  // The before and after line needs something on both of its sides.
  if (divider.value !== null || showing.value === 'result') return 'result';
  return showing.value === 'unsure' && r.unreliable ? 'unsure' : 'none';
});

export const reachable = computed<Record<StepId, boolean>>(() => ({
  place: true,
  image: area.value !== null || scene.value !== null,
  look: scene.value !== null,
  analyse: scene.value !== null,
  save: scene.value !== null,
}));

/** Shows a scene. Anything tied to the old picture is cleared; the user's examples and pins stay. */
export function showScene(next: Scene, from: Source | null): void {
  batch(() => {
    const sameSensor = scene.value?.sensorId === next.sensorId;
    // Limits in one unit mean nothing in another. On the same satellite they stay, so that dates can be compared.
    if (!sameSensor || scene.value?.units !== next.units) layerStyles.value = {};
    scene.value = next;
    source.value = from;
    result.value = null;
    second.value = null;
    spots.value = [];
    showing.value = 'result';
    divider.value = null;
    onlyClass.value = null;
    methodFace.value = 'explain';
    if (!sameSensor) {
      viewId.value = viewsFor(next)[0].id;
      readyView.value = null;
      mix.value = null;
      bandsLeftOut.value = [];
      highlightMeasure.value = null;
      compareMeasure.value = null;
    }
  });
}

let nextId = 1;
export const newId = (): number => nextId++;

// ---------- Mosaic ----------

/** Whether the Image step offers single pictures or a mosaic of them. */
export const imageMode = signal<'single' | 'mosaic'>('single');

export const mosaicSettings = signal<Omit<MosaicSettings, 'blend'> & { /** Null until the user picks one. */ blend: BlendId | null }>({
  blend: null,
  remove: { cloud: true, thin: true, shadow: true, snow: true },
  margin: 60,
  keepSpecks: true,
  findMissed: true,
  fewest: 1,
  coarser: 1,
});
/** How dates are chosen, beside the months and the period that the whole Image step shares. */
export const mosaicChoosing = signal<Pick<Choosing, 'maxCloud' | 'most' | 'pick'>>({ maxCloud: 50, most: 20, pick: 'spread' });
/** Radar direction. Null takes whichever has more pictures. */
export const mosaicPass = signal<string | null>(null);
/** Dates switched on or off by hand, by picture id. */
export const mosaicByHand = signal<ReadonlyMap<string, boolean>>(new Map());
/** Coarse cloud maps of the area, by picture id. Null where one could not be read. */
export const mosaicCovers = signal<ReadonlyMap<string, Uint8Array | null>>(new Map());
