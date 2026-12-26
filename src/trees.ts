import { batch, computed, effect } from '@preact/signals';
import { LEAST_TALL, paintTrees, tallAt, treesThere, usualTallest, type Canopy } from './core/trees';
import type { Grid, LngLat } from './core/types';
import { isFull, numbered, showWhere } from './layers';
import { readCanopy } from './sources/trees';
import * as s from './state';

/** The heights of trees over the open image. They are read once for each image, while the rest of the page stays free to use. */

export function addTrees(): void {
  if (isFull()) return;
  batch(() => {
    s.layers.value = [numbered({ kind: 'trees', id: s.newId(), tallest: null, colours: 'green', shown: true, blend: 'normal', opacity: 0.85, copy: 0 }), ...s.layers.peek()];
    showWhere();
  });
}

/** The heights that fit the open image, once they are there. */
export const treesNow = (): Canopy | null => (s.trees.value?.of === s.scene.value?.grid ? (s.trees.value?.canopy ?? null) : null);

const suited = computed(() => (s.trees.value ? usualTallest(s.trees.value.canopy) : null));
/** Whether there are any trees, and otherwise why nothing shows. */
export const treesFound = computed(() => (s.trees.value ? treesThere(s.trees.value.canopy) : null));
/** Metres from which a tree has the darkest colour. */
export const tallestOf = (l: s.TreesLayer): number => l.tallest ?? suited.value ?? 30;

/** Everything that decides how the layer looks, and how to paint it. */
export function treesPainting(l: s.TreesLayer, c: Canopy): { from: unknown[]; paint: () => Uint8ClampedArray<ArrayBuffer> } {
  const tallest = tallestOf(l);
  return { from: [c, tallest, l.colours], paint: () => paintTrees(c, tallest, l.colours) };
}

/** The trees at a place, in words. */
export function sayTrees(c: Canopy, at: LngLat): string | null {
  const v = tallAt(c, at);
  if (v === null) return null;
  return v < LEAST_TALL ? 'No trees, or no data' : `Trees about ${Math.round(v)} m tall`;
}

let reading: { grid: Grid; control: AbortController } | null = null;

export async function readTrees(): Promise<void> {
  const grid = s.scene.peek()?.grid;
  if (!grid || reading?.grid === grid) return;
  reading?.control.abort();
  const control = new AbortController();
  const mine = (reading = { grid, control });
  const { signal } = control;
  const say = (progress: number): void => void (signal.aborted || (s.treesWait.value = { progress }));
  say(0);
  try {
    const canopy = await readCanopy(grid, signal, say);
    batch(() => {
      s.trees.value = { of: grid, canopy };
      s.treesWait.value = null;
    });
  } catch (e) {
    if (signal.aborted) return;
    console.warn(e);
    s.treesWait.value = { failed: e instanceof Error ? e.message : String(e) };
  } finally {
    if (reading === mine) reading = null;
  }
}

effect(() => {
  const wanted = s.layers.value.some((l) => l.kind === 'trees');
  const grid = s.scene.value?.grid;
  if (wanted && grid && s.trees.value?.of !== grid) void readTrees();
  else if (!wanted && reading) {
    reading.control.abort();
    reading = null;
    s.treesWait.value = null;
  }
});
