import { batch, computed, signal } from '@preact/signals';
import type { BlendId } from './core/composite';
import type { AnalysisResult, LngLat, LngLatBox, MethodId, Scene, Spot } from './core/types';
import type { Form } from './core/shapes';
import type { GoalId } from './core/suggest';
import { viewsFor } from './core/views';
import type { BandLayout } from './sources/bandNames';
import type { Candidate, SensorId } from './sources/catalogue';
import type { LocalImage } from './sources/local';
import type { Choosing, Glance, MosaicSettings } from './sources/mosaic';

export const STEPS = [
  { id: 'place', name: 'Place', tip: 'Choose where to look, or open your own image.' },
  { id: 'image', name: 'Image', tip: 'Choose which picture of that place to use.' },
  { id: 'look', name: 'Look', tip: 'See the picture in different ways before analysing it.' },
  { id: 'analyse', name: 'Analyse', tip: 'Pick a method, read what it does, then run it.' },
  { id: 'save', name: 'Save', tip: 'Check the result against the picture, then download it.' },
] as const;
export type StepId = (typeof STEPS)[number]['id'];

/** Where the open image came from, so it can be read again in more detail or for another date. */
export type Source =
  | { type: 'archive'; candidate: Candidate }
  | { type: 'file'; image: LocalImage; layout: BandLayout }
  | { type: 'mosaic'; chosen: Candidate[]; settings: MosaicSettings; choosing: Choosing; from: string; to: string };

export type MapMode = 'none' | 'draw' | 'spot' | 'teach' | 'pin';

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

export const step = signal<StepId>('place');
export const mapMode = signal<MapMode>('none');
export const background = signal<'map' | 'satellite'>('map');

export const area = signal<LngLatBox | null>(null);
export const placeName = signal('');

export const sensorId = signal<SensorId>('sentinel2');
export const dateRange = signal<{ preset: 'recent' | 'year' | 'three' | 'custom'; from: string; to: string }>({ preset: 'year', from: '', to: '' });
export const candidates = signal<Candidate[] | null>(null);
export const searchState = signal<{ state: 'idle' | 'searching' | 'failed'; message?: string }>({ state: 'idle' });

export const source = signal<Source | null>(null);
/** Everything the open image covers, kept so the user can return after focusing on a part. */
export const wholeBox = signal<LngLatBox | null>(null);
export const scene = signal<Scene | null>(null);
export const pendingFile = signal<{ image: LocalImage; layout: BandLayout; purpose: 'main' | 'second' } | null>(null);
export const isPractice = signal(false);

export const viewId = signal('natural');
export const brightness = signal(0);
export const imageOpacity = signal(1);
export const hideCloud = signal(true);
export const spotReading = signal<{ at: LngLat; values: { label: string; value: number }[]; /** Clear dates behind this pixel of a mosaic. */ looks?: number } | null>(null);

export const goal = signal<GoalId>('unsure');
export const openMethod = signal<MethodId | null>(null);
/** Which face of the method card is showing. */
export const methodFace = signal<'explain' | 'result'>('explain');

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

export const teachClasses = signal<TeachClass[]>([]);
export const teachActive = signal<number | null>(null);
export const examples = signal<Example[]>([]);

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
export const problem = signal<{ message: string; retry?: () => void } | null>(null);
export const helpOpen = signal(false);

export const views = computed(() => (scene.value ? viewsFor(scene.value) : []));
export const view = computed(() => views.value.find((v) => v.id === viewId.value) ?? views.value[0] ?? null);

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
    scene.value = next;
    source.value = from;
    result.value = null;
    second.value = null;
    spots.value = [];
    spotReading.value = null;
    divider.value = null;
    onlyClass.value = null;
    methodFace.value = 'explain';
    if (!sameSensor) {
      viewId.value = viewsFor(next)[0].id;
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
export const mosaicChoosing = signal<Omit<Choosing, 'byHand' | 'pass'>>({ maxCloud: 50, months: new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), most: 20, pick: 'spread' });
/** Radar direction. Null takes whichever has more pictures. */
export const mosaicPass = signal<string | null>(null);
/** Dates switched on or off by hand, by picture id. */
export const mosaicByHand = signal<ReadonlyMap<string, boolean>>(new Map());
/** The coarse cloud maps read so far for the pictures that were found. */
export const mosaicGlances = signal<{ of: Candidate[]; got: Glance[] } | null>(null);
