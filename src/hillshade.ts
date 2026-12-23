import { batch, effect } from '@preact/signals';
import { usualLift, type Relief } from './core/hillshade';
import type { Grid } from './core/types';
import { isFull } from './layers';
import { readHeights } from './sources/heights';
import * as s from './state';
import { runJob } from './worker/client';

/** The hillshade under or over the open image. Its heights are read once for each grid of pixels, while the rest of the page stays free to use. */

/** The strength at which light and shade can be seen without hiding the picture. */
const USUAL_STRENGTH = 0.6;

export function addHillshade(): void {
  if (isFull()) return;
  const other = s.layers.peek().filter((l) => l.kind === 'hillshade');
  batch(() => {
    s.layers.value = [{ kind: 'hillshade', id: s.newId(), light: 315, lift: null, shown: true, opacity: USUAL_STRENGTH, blend: 'hard-light', copy: other.length ? Math.max(...other.map((l) => l.copy)) + 1 : 0 }, ...s.layers.peek()];
    s.layersOpen.value = true;
  });
}

/** How many times a hillshade multiplies the heights. */
const lifts = new WeakMap<Relief, number>();
export function liftOf(l: s.HillshadeLayer): number {
  const r = s.relief.value;
  if (l.lift !== null || !r) return l.lift ?? 1;
  const known = lifts.get(r) ?? usualLift(r);
  lifts.set(r, known);
  return known;
}

/** The heights that fit the open image, once they are there. */
export const reliefNow = (): Relief | null => (s.relief.value?.grid === s.scene.value?.grid ? s.relief.value : null);

let reading: { grid: Grid; control: AbortController } | null = null;

export async function readRelief(): Promise<void> {
  const grid = s.scene.peek()?.grid;
  if (!grid || reading?.grid === grid) return;
  reading?.control.abort();
  const control = new AbortController();
  const mine = (reading = { grid, control });
  const { signal } = control;
  const say = (progress: number): void => void (signal.aborted || (s.reliefWait.value = { progress }));
  say(0);
  try {
    const { heights, detail } = await readHeights(grid, signal, (p) => say(p * 0.85));
    const relief = await runJob('relief', { grid, heights }, (p) => say(0.85 + p * 0.15), signal, [heights.data.buffer]);
    batch(() => {
      // The grid that comes back from a worker is a copy, and the open image is known by its own.
      s.relief.value = { ...relief, grid, detail };
      s.reliefWait.value = null;
    });
  } catch (e) {
    if (signal.aborted) return;
    console.warn(e);
    s.reliefWait.value = { failed: e instanceof Error ? e.message : String(e) };
  } finally {
    if (reading === mine) reading = null;
  }
}

effect(() => {
  const wanted = s.layers.value.some((l) => l.kind === 'hillshade');
  const grid = s.scene.value?.grid;
  if (wanted && grid && s.relief.value?.grid !== grid) void readRelief();
  else if (!wanted && reading) {
    reading.control.abort();
    reading = null;
    s.reliefWait.value = null;
  }
});
