import { batch, computed, effect, signal, type Signal } from '@preact/signals';
import type { BasemapId } from './basemaps';
import { leftOutAtFirst } from './core/bandsets';
import type { BlendMode } from './core/blend';
import type { BlendId } from './core/composite';
import type { Correction, Frame, PixelBox } from './core/outline';
import type { AnalysisResult, BandKey, Grid, Learner, LngLat, LngLatBox, MethodId, OutlinedFeature, Scene, Spot } from './core/types';
import type { Light } from './core/hillshade';
import type { Ground, SlopeColours } from './core/slope';
import type { Canopy, TreeColours } from './core/trees';
import type { ResampleId } from './core/resample';
import type { Pixels } from './core/layerPixels';
import type { Form } from './core/shapes';
import type { Placing } from './core/threshold';
import type { MatchBy } from './core/material';
import { clicksPerClass, type GroupModel, type TaughtModel } from './core/model';
import type { Spectra } from './core/spectra';
import type { Reading } from './core/separate';
import type { GoalId } from './core/suggest';
import type { Setting } from './core/svm';
import { formulaOf, ownIndex } from './core/indices';
import { onSensor } from './core/library';
import { measureById } from './core/measures';
import type { LayerStyle } from './core/ramps';
import { gridBox, sharedBox } from './core/geo';
import { outsideMask, type Rings, type VectorLayer } from './core/vectors';
import type { VectorStyle } from './core/vectorStyle';
import { RING } from './core/unusual';
import { isLayer, layerKey, viewOn, viewsFor, type Mix, type View } from './core/views';
import type { BandLayout } from './sources/bandNames';
import type { Candidate, SensorId, SortBy } from './sources/catalogue';
import type { LocalImage } from './sources/local';
import type { Coarser } from './sources/detail';
import type { Detail } from './sources/heights';
import type { Choosing, MosaicSettings } from './sources/mosaic';

export const STEPS = [
  { id: 'place', name: 'Place', tip: 'Choose where to look, or open your own image.' },
  { id: 'image', name: 'Image', tip: 'Choose a source, then a picture from it.' },
  { id: 'look', name: 'Look', tip: 'See the picture in different band combinations and check that it is good enough.' },
  { id: 'analyse', name: 'Analyse', tip: 'Pick a method, set it up and run it.' },
  { id: 'save', name: 'Download', tip: 'Check the result against the picture, then download it.' },
] as const;
export type StepId = (typeof STEPS)[number]['id'];

/** Where the open image came from, so it can be read again in more detail or for another date. */
export type Source =
  | { type: 'archive'; candidate: Candidate; /** How many times larger its pixels are than the finest that could be had. */ coarser?: Coarser }
  | { type: 'file'; image: LocalImage; layout: BandLayout }
  | { type: 'mosaic'; chosen: Candidate[]; settings: MosaicSettings; choosing: Choosing; from: string; to: string };

export type MapMode = 'none' | 'draw' | 'spot' | 'teach' | 'pin' | 'outline' | 'alike' | 'material' | 'known' | 'digitise';

export interface TeachClass {
  id: number;
  name: string;
  color: string;
  /** The colour it began with. */
  usual: string;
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
/** A section of the panel to open and to bring into view, for a link from elsewhere. */
export const sought = signal<string | null>(null);
export function seek(section: string, on: StepId): void {
  batch(() => {
    sections.value = { ...sections.value, [section]: true };
    step.value = on;
    sought.value = section;
  });
}
/** The one question whose answer is open. */
export const openPrompt = signal<string | null>(null);

export const step = signal<StepId>('place');
export const mapMode = signal<MapMode>('none');
/** The basemap behind the image. A side of the split screen can show another one. */
export const background = signal<BasemapId>('map');

export const area = signal<LngLatBox | null>(null);
export const placeName = signal('');
/** The place the user searched for. The picture hides the names on the map, so it is marked there. */
export const foundPlace = signal<{ name: string; at: LngLat } | null>(null);
export const markPlace = signal(true);

/** Points, lines and areas from one of the user's own files, laid over everything else. */
export interface OwnLayer extends VectorLayer, VectorStyle {
  id: number;
  shown: boolean;
  /** Set when these are field boundaries that Findspot fetched, and not a file of the user's. There is one such layer at most. */
  fields?: FieldsAsked;
}
export const ownLayers = signal<OwnLayer[]>([]);

/** Which field boundaries a layer shows. */
export interface FieldsAsked {
  /** The year the user chose. Null follows the image. */
  year: number | null;
  /** Of a very large image only the part around a place is read. Null is its middle. */
  around: LngLat | null;
  /** What the shapes in the layer were read for, or null before any were. */
  read: { of: string; year: number; part: LngLatBox | null } | null;
}
/** Set while field boundaries are being read, and when that failed. */
export const fieldsWait = signal<{ progress: number } | { failed: string } | null>(null);

/** A study area that follows an outline from the user's own file, rather than a box. */
export interface StudyArea {
  name: string;
  /** Where it came from: a layer, and one feature of it or null for all. */
  layer: number;
  feature: number | null;
  /** The part of the world to read, with a little room around the outline. */
  box: LngLatBox;
  /** The outline itself. Empty when it was made from points or lines, which only say where to look. */
  areas: Rings[];
}
export const studyArea = signal<StudyArea | null>(null);
/** Whether the methods look only inside the outline of the study area. */
export const stayInside = signal(true);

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
export const searchState = signal<{ state: 'idle' | 'searching' | 'failed'; message?: string; found?: number; /** All have been found, and the likeliest are being checked for cloud. */ checking?: boolean }>({ state: 'idle' });
/** Goes up by one with every finished search. */
export const searchCount = signal(0);

export const source = signal<Source | null>(null);
/** Everything the open image covers, kept so the user can return after focusing on a part. */
export const wholeBox = signal<LngLatBox | null>(null);
export const scene = signal<Scene | null>(null);
/** Goes up when bands that were read later arrive in an open picture, so that whatever may use them is worked out again. */
export const moreRead = signal(0);
/** Too few pixels to analyse on their own. */
const FEWEST_INSIDE = 60;
/** How the outline of the study area falls on the open image. Null when no part of it does. */
export const studyFit = computed((): { outside: Uint8Array; inside: number; enough: boolean } | null => {
  const grid = scene.value?.grid;
  const study = studyArea.value;
  if (!grid || !study?.areas.length || !sharedBox(study.box, gridBox(grid))) return null;
  const fit = outsideMask(grid, study.areas);
  return fit.inside ? { ...fit, enough: fit.inside >= FEWEST_INSIDE } : null;
});
/** The pixels that the methods leave out because they lie outside the study area. */
export const outside = computed(() => (stayInside.value && studyFit.value?.enough ? studyFit.value.outside : null));

/** The pictures as they were opened, kept while the map shows them with another pixel size. A second one that was read straight onto the new pixels has none. */
export const opened = signal<{ scene: Scene; second: Scene | null } | null>(null);
/** The pixel size the user is thinking about, in metres, and the method. Null until they choose. */
export const pixelSize = signal<number | null>(null);
export const pixelMethod = signal<ResampleId | null>(null);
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
/** Published indices that the user looked at lately, the newest first, on this computer. */
export const pickedIndices = kept<string[]>('picked', []);
if (!Array.isArray(pickedIndices.value) || !pickedIndices.value.every(findable)) pickedIndices.value = [];
function findable(id: unknown): boolean {
  try {
    return typeof id === 'string' && Boolean(measureById(id));
  } catch {
    return false;
  }
}
const MOST_PICKED = 8;
/** Puts an index at the top of the menus. One that is there already stays where it is. */
export function pickIndex(id: string): void {
  // What follows the @ goes with one image, and the index is the same one.
  const same = (k: string): boolean => k === id || (id.startsWith('asi-') && k.split('@')[0] === id.split('@')[0]);
  pickedIndices.value = pickedIndices.value.some(same) ? pickedIndices.value.map((k) => (same(k) ? id : k)) : [id, ...pickedIndices.value].slice(0, MOST_PICKED);
}
/** What the long list of indices was opened for. It takes the place of the step until the user goes back. */
export interface Cutting {
  /** How many ranges. */
  count: number;
  by: Placing;
  /** Typed or published limits. Other ways of placing them work them out from the raster. */
  limits: number[];
  names: (string | null)[];
  /** Ranges that do not become polygons are false. What is missing counts as true. */
  keep: boolean[];
  tidy: number;
  smallest: number;
  /** The raster that these were chosen for. Another one starts afresh. */
  on?: string;
}

export type LibraryUse = 'look' | 'highlight' | 'compare' | 'season' | 'layer' | 'formula';
export const library = signal<LibraryUse | null>(null);
// It belongs to the step it was opened on.
effect(() => {
  void step.value;
  library.value = null;
});
/** Colours and limits the user gave to a single band or score, by band or score. They hold wherever it is shown. */
export const layerStyles = signal<Record<string, LayerStyle>>({});
/** Colours the user gave to classes that other runs find too, such as “Dropped a lot”. New results take them over. */
export const classColours = signal<Readonly<Record<string, string>>>({});
/** What the scores of a result are called, to find the user's colours for them. */
export const scoreOf = (r: AnalysisResult): string => (r.season ? `season ${r.season.shown}${r.season.shown === 'date' ? ` ${r.season.measure}${r.season.beside ? ' beside' : ''}` : ''}` : r.pca && r.pca.shown !== 'mix' ? `component ${r.pca.shown}` : r.mixture ? `unmix ${r.mixture.shown}` : String(r.settings.score ?? r.method));
/** What the colours and limits of a result are kept under. A score has the same ones wherever it is shown, but a copy or a score that the user kept has its own. */
export const styleName = (l: ResultLayer): string => (l.copy || (l.result.method === 'highlight' && !l.trial) ? `layer ${l.id}` : formulaOf(scoreOf(l.result)));
/** Clips more of a score that jumps far off on a few pixels, until the user says otherwise. */
const usualStyle = (score: string): LayerStyle | undefined => (score.startsWith('asi-') ? measureById(score).usualStyle : undefined);
/** The user's colours and limits for a result. */
export const styleOf = (l: ResultLayer): LayerStyle | undefined => layerStyles.value[styleName(l)] ?? usualStyle(scoreOf(l.result));
/** Share of the darkest and of the brightest pixels that go fully dark or bright, to stretch the contrast. */
export const clip = signal(0.02);
export const brightness = signal(0);
export const imageOpacity = signal(1);
export const hideCloud = signal(true);
/** Places the user clicked to read what they reflect, oldest first. */
export const spotReadings = signal<SpotReading[]>([]);
/** A short remark on the map, such as why a click did nothing. */
export const mapNote = signal<string | null>(null);

/** What lies on the map in Analyse and Download. */
export const showing = signal<Showing>('result');
/** True while the user holds the key that uncovers the picture. */
export const peeking = signal(false);

export const goal = signal<GoalId>('unsure');
export const openMethod = signal<MethodId | null>(null);
/** Which face of the method card is showing. */
export const methodFace = signal<'explain' | 'result'>('explain');

/** Bands that are left out of the analysis: the user's choice, or what leftOutAtFirst says until they make one. */
export const bandsLeftOut = signal<BandKey[]>([]);
export const highlightMeasure = signal<string | null>(null);
/** The raster that each method is to work on, where the user chose one. The names are those of src/raster.ts. */
export const rasterFor = signal<Partial<Record<MethodId, string>>>({});
/** How Threshold is to cut the next raster. */
export const cutting = signal<Cutting>({ count: 3, by: 'breaks', limits: [], names: [], keep: [], tidy: 0, smallest: 1 });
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

/** What Find unusual compares each place with: the ring of ground around it, or the whole image. */
export const oddAgainst = signal<'ground' | 'image'>('ground');
/** About how wide the thing is that the user is after, in pixels. Null tries several sizes. */
export const oddSize = signal<number | null>(null);
/** Width of the ring in pixels. */
export const oddRing = signal(RING);

/** A place the user clicked because the material they are after lies there. */
export interface MaterialPlace {
  id: number;
  at: LngLat;
}
export const materialPlaces = signal<MaterialPlace[]>([]);
/** What the user calls the material. */
export const materialName = signal('');
export const materialBy = signal<MatchBy>('amount');
/** Whether a click also reads the eight pixels around it. */
export const materialWide = signal(true);

/** Pure materials to look for in the image. */
export const mixCount = signal(4);
/** Whether the materials are found in the image, taken from the examples in Teach or read from a file. */
export const mixFrom = signal<'image' | 'examples' | 'file'>('image');
/** Whether Find material goes by the user's clicks or by a spectrum from a file. */
export const materialFrom = signal<'clicks' | 'file'>('clicks');

/** Something that was learned on another image or another day and opened from a file. */
export interface Opened<T> {
  /** The name of its file. */
  name: string;
  model: T;
}
/** A trained model that Teach uses. "ids" are the classes in Teach that stand for its own, in order. */
export const trained = signal<(Opened<TaughtModel> & { ids: number[] }) | null>(null);
/** How many examples each class in Teach has from the trained model that is open. */
export const savedExamples = computed((): ReadonlyMap<number, number> => {
  const t = trained.value;
  const counts = t ? clicksPerClass(t.model.training) : [];
  return new Map(t?.ids.map((id, i) => [id, counts[i]]));
});
/** Groups that Group sorts into instead of looking for new ones. */
export const sorted = signal<Opened<GroupModel> | null>(null);
/** Spectra that Find material and Unmix can use, and which of them is the material to find. */
export const spectra = signal<(Opened<Spectra> & { picked: number }) | null>(null);

export const teachBy = signal<Learner>('forest');
export const teachTrees = signal(100);
/** Null while Findspot chooses the settings of the support vector machine by testing. */
export const teachSetting = signal<Setting | null>(null);
/** How Teach looks at texture: by comparing each place with snippets of the image, by how rough and even the ground looks, or not at all. */
export type Texture = 'snippets' | 'rough' | 'off';
export const teachTexture = signal<Texture>('snippets');
/** What Teach and Shapes are given besides the bands themselves. */
export const alsoUse = { teach: { patterns: signal(false), slope: signal(false) }, shapes: { patterns: signal(false), slope: signal(false) } };
/** Whether Teach learns from satellite fingerprints too, and from which year. Null follows the image. */
export const teachPrints = signal(false);
export const teachPrintYear = signal<number | null>(null);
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
/** Find by name: whether it goes by a word or by the boxes in "wanted", the word, and how far it looks. */
export const askBy = signal<'word' | 'example'>('word');
export const askWord = signal('');
export const lookWhere = signal<'screen' | 'image'>('screen');
/** What the browser says about the graphics card. Null until it has been asked. */
export const card = signal<{ name: string; builtIn: boolean } | { missing: 'card' | 'browser' } | null>(null);
/** Whether the large file of that model is in this browser already. */
export const modelHere = signal(false);
/** Whether the user has read what running it asks of their computer. */
export const modelAgreed = kept('model-agreed', false);
/** Seconds this computer takes to read one part for Find by name, once it has read any. */
export const lookingPace = kept<number | null>('looking-pace', null);
/** How each round of suggestions went: places judged, and how many of them were right. */
export const alikeRounds = signal<{ judged: number; right: number }[]>([]);
/** Number of the first place in the present round. */
export const roundStart = signal(1);

/** Work done by hand that no file holds yet. */
export const unsavedOutlines = signal(false);
export const unsavedVerdicts = signal(false);
export const unsavedExamples = signal(false);
export const unsavedPins = signal(false);
export const unsavedTruth = signal(false);

/** What every layer over the picture has, whatever it shows. */
interface LayerBase {
  id: number;
  /** Whether it is on the map. Results also wait for a step and a side of the map that shows them. */
  shown: boolean;
  opacity: number;
  /** How its colours join those below. */
  blend: BlendMode;
  /** 0 for a layer that was made, 1 for its first copy, and so on. */
  copy: number;
  /** Tells apart layers that would have the same name, from 2. */
  nth?: number;
  /** Other pixels to show it with. Without them it has those it was made with. */
  pixels?: Pixels;
}
/** One result and the way it is shown. */
export interface ResultLayer extends LayerBase {
  kind: 'result';
  result: AnalysisResult;
  /** True while the user is only trying it out. The next thing they try takes its place, unless they keep it. */
  trial: boolean;
  /** Shows a single class. */
  onlyClass: number | null;
  /** Shows only the highest scores, 0 to 1. */
  topShare: number;
  showUnreliable: boolean;
  /** Colours the ground where nothing happened, too. */
  showPlain: boolean;
  /** Places listed from it. */
  spots: Spot[];
}
/** Another view of the picture to lay over it. It keeps the contrast and brightness that the picture had when it was added. */
export interface PictureLayer extends LayerBase {
  kind: 'picture';
  view: View;
  clip: number;
  brightness: number;
}
/** The lie of the land, from open heights: in light and shade, or as a map of how steep it is. It keeps the settings of both, so that going from one to the other loses nothing. */
export interface ReliefLayer extends LayerBase {
  kind: 'relief';
  shows: 'hillshade' | 'slope';
  /** Where the light of the hillshade comes from. */
  light: Light;
  /** How many times the hillshade multiplies the heights. Null takes what suits the ground. */
  lift: number | null;
  /** Degrees from which the slope map has its darkest colour. Null takes what suits the ground. */
  steepest: number | null;
  colours: SlopeColours;
}
/** How tall the trees are, from an open map of the whole world. */
export interface TreesLayer extends LayerBase {
  kind: 'trees';
  /** Metres from which it has its darkest colour. Null takes what suits the place. */
  tallest: number | null;
  colours: TreeColours;
}
export type Layer = ResultLayer | PictureLayer | ReliefLayer | TreesLayer;
export const isResult = (l: Layer): l is ResultLayer => l.kind === 'result';
/** Whether it is a view that hides the picture completely. */
export const covers = (l: Layer): boolean => l.kind === 'picture' && l.blend === 'normal' && l.opacity === 1;
/** Everything over the picture: results made from the open image, views of the picture, the hillshade, the slope map and the trees. The first lies on top. */
export const layers = signal<Layer[]>([]);
/** The names of results that had to go when the last one came, because Layers was full. */
export const madeRoom = signal<string[]>([]);
/** The layer whose settings are open. One at a time, so that the list stays short. */
export const layerLook = signal<number | null>(null);
/** What the user took off the list last, and the place in the list it had, until something else is added or taken away. */
export const removed = signal<{ layer: Layer; at: number; active: boolean; face: 'explain' | 'result' } | null>(null);
/** The results alone, in the same order. */
export const results = computed(() => layers.value.filter(isResult));
/** The one being worked on. Its card is open, and the files are made from it. */
export const layerId = signal<number | null>(null);
export const layer = computed(() => results.value.find((l) => l.id === layerId.value) ?? null);
export function changeLayer(id: number | null, part: Partial<Omit<ResultLayer, 'id' | 'kind'>> | Partial<Omit<PictureLayer, 'id' | 'kind'>> | Partial<Omit<ReliefLayer, 'id' | 'kind'>> | Partial<Omit<TreesLayer, 'id' | 'kind'>>): void {
  if (layers.peek().some((l) => l.id === id)) layers.value = layers.peek().map((l) => (l.id === id ? ({ ...l, ...part } as Layer) : l));
}

/** How steep the ground under the open image is, once a hillshade or slope map has asked for it, and how good its heights are. */
export const relief = signal<(Ground & { detail: Detail }) | null>(null);
/** Why neither can be seen yet: its heights are being read, or could not be. */
export const reliefWait = signal<{ progress: number } | { failed: string } | null>(null);
/** The heights of the trees, once a layer has asked for them, and the pixels of the image that they were read for. */
export const trees = signal<{ of: Grid; canopy: Canopy } | null>(null);
/** Why they cannot be seen yet. */
export const treesWait = signal<{ progress: number } | { failed: string } | null>(null);
/** One property of the layer being worked on, to read and write like a signal. */
function ofLayer<K extends keyof Omit<ResultLayer, 'id' | 'kind'>, None>(key: K, none: None) {
  const now = computed((): ResultLayer[K] | None => (layer.value ? layer.value[key] : none));
  return {
    get value(): ResultLayer[K] | None {
      return now.value;
    },
    set value(v: ResultLayer[K]) {
      changeLayer(layerId.peek(), { [key]: v });
    },
  };
}
export const result = ofLayer('result', null);
export const resultOpacity = ofLayer('opacity', 1);
export const onlyClass = ofLayer('onlyClass', null);
export const topShare = ofLayer('topShare', 1);
export const showUnreliable = ofLayer('showUnreliable', true);
export const showPlain = ofLayer('showPlain', false);
export const spots = ofLayer('spots', [] as Spot[]);

/** Position of the line of the split screen across the map, 0 to 1, or null when the screen is not split. */
export const divider = signal<number | null>(null);
/** What one side of the split screen shows: the picture, the second date, the results as they are stacked, the doubtful places, another view of the picture, a single result or a basemap. */
export type Side = 'picture' | 'second' | 'results' | 'unsure' | `view ${string}` | `layer ${number}` | `base ${BasemapId}`;
export const isBase = (x: Side): x is `base ${BasemapId}` => x.startsWith('base ');
export const sides = signal<{ left: Side; right: Side }>({ left: 'picture', right: 'results' });
/** What was on the map until the user asked for one layer by itself. */
export const aside = signal<number[]>([]);
/** Whether the window with the layers is open. Null leaves it to open by itself. */
export const layersOpen = signal<boolean | null>(null);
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

export const views = computed(() => {
  const now = scene.value;
  void moreRead.value;
  return now ? viewsFor(now, { mix: mix.value, index: indexId.value, kept: keptIndices.value, picked: pickedIndices.value.map((id) => onSensor(id, now)) }) : [];
});
/** A view with the colours and limits that the user gave it. */
export const styledView = (v: View): View => styled(v)!;
const styled = (v: View | null): View | null => {
  const style = v && isLayer(v) ? (layerStyles.value[layerKey(v)] ?? (v.measure ? usualStyle(v.measure) : undefined)) : undefined;
  return v && style ? { ...v, style } : v;
};
export const view = computed((): View | null => styled(views.value.find((x) => x.id === viewId.value) ?? views.value[0] ?? null));
/** A view that differs from the one on the map, to put beside it. */
const another = computed((): View | null => views.value.find((v) => v.id !== view.value?.id) ?? view.value);

const late = computed(() => step.value === 'analyse' || step.value === 'save');
/** What one side of the map shows. Without a split screen both sides are the same. */
export interface Face {
  picture: 'main' | 'second';
  view: View;
  /** What lies over it. The first lies on top. */
  layers: Layer[];
  /** Whether only the doubtful places of the result are marked. */
  unsure: boolean;
  /** The basemap that takes the place of the picture. */
  base: BasemapId | null;
}

/** Whether the screen is split. Moving the line does not change this. */
export const split = computed(() => divider.value !== null);

/** The sides as chosen, with a stand-in for anything that is not there any more. */
export const sidesNow = computed((): { left: Side; right: Side } => {
  const all = results.value;
  const there = (x: Side): Side => {
    if (isBase(x)) return x;
    if (x === 'second') return second.value ? x : 'picture';
    if (x.startsWith('view ')) return views.value.some((v) => `view ${v.id}` === x) ? x : 'picture';
    if (x.startsWith('layer ') && layers.value.some((l) => !isResult(l) && `layer ${l.id}` === x)) return x;
    if (x === 'picture' || !all.length) return 'picture';
    return x === 'results' || (x === 'unsure' ? result.value?.unreliable : all.some((l) => `layer ${l.id}` === x)) ? x : 'results';
  };
  const left = there(sides.value.left);
  const right = there(sides.value.right);
  if (left !== 'picture' || right !== 'picture') return { left, right };
  return { left, right: all.length ? 'results' : `view ${another.value?.id}` };
});

export const faces = computed((): { left: Face; right: Face } | null => {
  const v = view.value;
  if (!v) return null;
  const stack = peeking.value ? [] : layers.value.filter((l) => l.shown);
  // Relief, trees and faint copies of the picture belong to the picture, so they stay when the results are off. A view that covers it does not.
  const bare: Face = { picture: 'main', view: v, layers: stack.filter((l) => !isResult(l) && !covers(l)), unsure: false, base: null };
  if (!split.value) {
    // Before Analyse there are no results to go back and forth with, so every other layer simply lies on the picture.
    const early: Face = { ...bare, layers: stack.filter((l) => !isResult(l)) };
    if (!late.value) return { left: early, right: early };
    const what = showing.value;
    const whole: Face = what === 'second' && second.value ? { ...bare, picture: 'second' } : what === 'result' ? { ...bare, layers: stack } : what === 'unsure' && layer.value?.result.unreliable && !peeking.value ? { ...bare, layers: [layer.value, ...bare.layers], unsure: true } : bare;
    return { left: whole, right: whole };
  }
  const { left, right } = sidesNow.value;
  const face = (x: Side, other: Side): Face => {
    // What the other side shows alone is there to be compared, so the picture on this side goes without it.
    const plain: Face = { ...bare, layers: bare.layers.filter((l) => other !== `layer ${l.id}`) };
    if (isBase(x)) return { ...plain, layers: [], base: x.slice(5) as BasemapId };
    if (x === 'second') return { ...plain, picture: 'second' };
    if (x === 'results') return { ...plain, layers: stack };
    if (x === 'unsure') return { ...plain, layers: layer.value && !peeking.value ? [layer.value, ...plain.layers] : [], unsure: true };
    if (x.startsWith('layer ')) return { ...plain, layers: peeking.value ? [] : layers.value.filter((l) => `layer ${l.id}` === x) };
    if (x.startsWith('view ')) return { ...plain, view: styled(views.value.find((o) => x === `view ${o.id}`) ?? null) ?? v };
    return plain;
  };
  return { left: face(left, right), right: face(right, left) };
});

/** The basemap behind each side. */
export const behind = computed((): { left: BasemapId; right: BasemapId } => ({ left: faces.value?.left.base ?? background.value, right: faces.value?.right.base ?? background.value }));
/** Which date is on the map, when only one is. */
export const under = computed((): 'main' | 'second' => faces.value?.left.picture ?? 'main');
/** What the methods made that lies over the picture somewhere on the map. */
export const over = computed((): 'none' | 'unsure' | 'result' => {
  const both = faces.value ? [faces.value.left, faces.value.right] : [];
  if (both.some((f) => f.layers.some(isResult) && !f.unsure)) return 'result';
  return both.some((f) => f.unsure && f.layers.length) ? 'unsure' : 'none';
});
/** The layers that can be seen now. */
export const onMap = computed((): number[] => {
  const f = faces.value;
  return f ? [...new Set([...f.left.layers, ...f.right.layers].map((l) => l.id))] : [];
});

export const reachable = computed<Record<StepId, boolean>>(() => ({
  place: true,
  image: area.value !== null || scene.value !== null,
  look: scene.value !== null,
  analyse: scene.value !== null,
  save: scene.value !== null,
}));

/** A copy of the picture can move to another date of the same satellite, and a hillshade, a slope map or trees to any picture of ground that was asked about already. */
function staysWith(next: Scene, before: Scene | null) {
  const box = gridBox(next.grid);
  const old = before && gridBox(before.grid);
  // A little beyond the edge is still the same ground. Asking for heights further away would tell the archive about a new place.
  const inside = old !== null && box.every((v, i) => (i < 2 ? old[i] - v : v - old[i]) < (old[i % 2 ? 3 : 2] - old[i % 2 ? 1 : 0]) * 0.03);
  const alike = before?.sensorId === next.sensorId && before.units === next.units;
  return (l: Layer): boolean => (l.kind === 'relief' || l.kind === 'trees' ? inside : l.kind === 'picture' && alike && viewOn(next, l.view) === l.view);
}

/** Shows a scene. Anything tied to the old picture is cleared; the user's examples and pins stay. */
export function showScene(next: Scene, from: Source | null): void {
  batch(() => {
    const before = scene.value;
    const sameSensor = before?.sensorId === next.sensorId;
    // Limits in one unit mean nothing in another. On the same satellite they stay, so that dates can be compared.
    if (!sameSensor || before?.units !== next.units) layerStyles.value = {};
    scene.value = next;
    source.value = from;
    layers.value = layers.value.filter(staysWith(next, before));
    removed.value = null;
    madeRoom.value = [];
    layerId.value = null;
    aside.value = [];
    second.value = null;
    opened.value = null;
    pixelSize.value = null;
    showing.value = 'result';
    methodFace.value = 'explain';
    if (!sameSensor) {
      viewId.value = viewsFor(next)[0].id;
      readyView.value = null;
      mix.value = null;
      bandsLeftOut.value = leftOutAtFirst(next);
      highlightMeasure.value = null;
      compareMeasure.value = null;
      rasterFor.value = {};
      cutting.value = { ...cutting.value, on: undefined };
    }
  });
}

let nextId = 1;
export const newId = (): number => nextId++;

// ---------- Mosaic ----------

/** Whether the Image step offers single pictures or a mosaic of them. */
export const imageMode = signal<'single' | 'mosaic'>('single');
/** For a large area, how many times larger than the finest its pixels are to be. */
export const coarser = signal<Coarser>(1);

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
