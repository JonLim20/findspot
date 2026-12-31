import { effect, signal, untracked } from '@preact/signals';
import { resampler } from './actions';
import { gridBox } from './core/geo';
import { onSensor } from './core/library';
import { bandsToRead, measureById, type Measure } from './core/measures';
import type { Scene } from './core/types';
import { loadCandidate } from './sources/catalogue';
import { MANY_PIXELS } from './sources/detail';
import { resampleScene, type ReadPart } from './sources/resampled';
import * as s from './state';

/**
 * Reads the bands that only a few indices need, such as the heat band of Landsat. Most people never ask for one of those
 * indices, so their images open without waiting for these bands. They belong to the open picture and end with it.
 */

/** How far the reading has come, from 0 to 1. Null when nothing is being read. */
export const readingMore = signal<number | null>(null);
export const moreFailed = signal(false);

/** With more pixels than this, the bands are read when the user asks for them and not by themselves. */
export const readsItself = (scene: Scene): boolean => scene.grid.width * scene.grid.height <= MANY_PIXELS;

const waiting = (scene: Scene) => (scene.canRead ?? []).filter((k) => !scene.more?.some((b) => b.key === k));
const under = new WeakMap<Scene, Promise<void>>();

/** Reads all of them for one picture. Asking twice while they are on their way waits for the same reading. */
function fill(scene: Scene, source: s.Source | null | undefined, signal: AbortSignal, onProgress?: (p: number) => void): Promise<void> {
  const keys = waiting(scene);
  if (!keys.length || source?.type !== 'archive') return Promise.resolve();
  const now = under.get(scene);
  if (now) return now;
  const read: ReadPart = (onto, slice) => loadCandidate(source.candidate, gridBox(onto), { onto, slice: slice ?? true, only: keys, signal, onProgress });
  const { resampled } = scene;
  const job = (resampled ? resampleScene({ grid: resampled.from, bands: keys.length, read }, scene.grid, resampled.method, { run: resampler(signal), signal }) : read(scene.grid))
    .then(({ bands }) => {
      signal.throwIfAborted();
      const full = bands.filter((b) => b.data.some((v) => v === v));
      scene.more = [...(scene.more ?? []), ...full];
      // A band without a single value has nothing to give, however often it is read.
      scene.canRead = full.map((b) => b.key);
      s.moreRead.value++;
    })
    .finally(() => under.delete(scene));
  under.set(scene, job);
  return job;
}

let control = new AbortController();

/** Reads them for the open picture, and for its second date where there is one. */
export async function readMore(): Promise<void> {
  const scene = s.scene.value;
  if (!scene || readingMore.value !== null || !waiting(scene).length) return;
  const { signal } = control;
  // When one band fails, the others stop too. Otherwise they would go on telling how far they are.
  const over = new AbortController();
  readingMore.value = 0;
  moreFailed.value = false;
  try {
    await fill(scene, s.source.value, AbortSignal.any([signal, over.signal]), (p) => !signal.aborted && !over.signal.aborted && (readingMore.value = p));
  } catch (e) {
    if (signal.aborted) return;
    console.warn('More bands', e);
    moreFailed.value = true;
  } finally {
    over.abort();
    if (!signal.aborted) readingMore.value = null;
  }
}

/** Makes sure that a score can be worked out on both dates, for a method that is about to use it. */
export async function readFor(m: Measure, signal: AbortSignal): Promise<void> {
  const second = s.second.value;
  for (const [scene, source] of [[s.scene.value, s.source.value], [second?.scene, second?.source]] as const) if (scene && bandsToRead(m, scene).length) await fill(scene, source, signal);
}

/** Whether an index that the user chose before needs them. */
const wanted = (scene: Scene): boolean => [...s.pickedIndices.value, ...s.keptIndices.value].some((id) => bandsToRead(measureById(onSensor(id, scene)), scene).length > 0);

// Another picture ends what was under way for the last one. An index that was chosen before comes along.
effect(() => {
  const scene = s.scene.value;
  untracked(() => {
    control.abort();
    control = new AbortController();
    readingMore.value = null;
    moreFailed.value = false;
    if (scene && wanted(scene) && readsItself(scene)) void readMore();
  });
});

// The second date shows the same index as the first.
effect(() => {
  const second = s.second.value;
  void s.moreRead.value;
  untracked(() => {
    if (second && s.scene.value?.more?.length) void fill(second.scene, second.source, control.signal).catch((e: unknown) => console.warn('More bands of the second date', e));
  });
});
