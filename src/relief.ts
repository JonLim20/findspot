import { batch, effect } from '@preact/signals';
import type { BlendMode } from './core/blend';
import { lngLatToPixel } from './core/geo';
import { levelGrey, paintShade, usualLift } from './core/hillshade';
import { paintSlope, usualSteepest, type Ground } from './core/slope';
import type { Grid, LngLat } from './core/types';
import { isFull, numbered, showWhere } from './layers';
import { readHeights, type Detail } from './sources/heights';
import * as s from './state';
import { runJob } from './worker/client';

/** The hillshade and the slope map under or over the open image. Their heights are read once for each grid of pixels, while the rest of the page stays free to use. */

type Shows = s.ReliefLayer['shows'];

/** The look with which each begins. Both leave level ground as it is, and let the picture show through on slopes. */
const USUAL: Record<Shows, { blend: BlendMode; opacity: number }> = { hillshade: { blend: 'hard-light', opacity: 0.6 }, slope: { blend: 'multiply', opacity: 0.7 } };

export function addRelief(shows: Shows): void {
  if (isFull()) return;
  batch(() => {
    s.layers.value = [numbered({ kind: 'relief', id: s.newId(), shows, light: 315, lift: null, steepest: null, colours: 'grey', shown: true, ...USUAL[shows], copy: 0 }), ...s.layers.peek()];
    showWhere();
  });
}

/** Puts a slope map in the place of a hillshade, or the other way round. A way of blending that the user chose stays. */
export function turnRelief(l: s.ReliefLayer, shows: Shows): void {
  if (l.shows === shows) return;
  const [was, next] = [USUAL[l.shows], USUAL[shows]];
  s.changeLayer(l.id, numbered({ ...l, shows, ...(l.blend === was.blend && { blend: next.blend, opacity: l.opacity === was.opacity ? next.opacity : l.opacity }) }));
}

/** What suits the ground, worked out once for all its heights. */
function suited(from: (r: Ground) => number): () => number | null {
  const known = new WeakMap<Ground, number>();
  return () => {
    const r = s.relief.value;
    if (!r) return null;
    const v = known.get(r) ?? from(r);
    known.set(r, v);
    return v;
  };
}
const suitedLift = suited(usualLift);
const suitedSteepest = suited(usualSteepest);
/** How many times a hillshade multiplies the heights. */
export const liftOf = (l: s.ReliefLayer): number => l.lift ?? suitedLift() ?? 1;
/** Degrees from which a slope map has its darkest colour. */
export const steepestOf = (l: s.ReliefLayer): number => l.steepest ?? suitedSteepest() ?? 30;

/** Everything that decides how a layer of relief looks, and how to paint it. */
export function reliefPainting(l: s.ReliefLayer, r: Ground): { from: unknown[]; paint: () => Uint8ClampedArray<ArrayBuffer> } {
  if (l.shows === 'slope') {
    const steepest = steepestOf(l);
    return { from: [r, steepest, l.colours], paint: () => paintSlope(r, steepest, l.colours) };
  }
  const [lift, flat] = [liftOf(l), levelGrey(l.blend)];
  return { from: [r, l.light, lift, flat], paint: () => paintShade(r, l.light, lift, flat) };
}

/** The steepness at a place, in words. Satellite heights are too coarse for parts of a degree. */
export function saySteepness({ grid, steep }: Ground, at: LngLat): string | null {
  const p = lngLatToPixel(grid, at);
  if (!p) return null;
  const v = steep[p.row * grid.width + p.col];
  if (v !== v) return null;
  return s.relief.value!.detail === 'satellite' ? `Slope about ${Math.round(v)}°` : `Slope ${v.toFixed(1)}°`;
}

/** The heights that fit the open image, once they are there. */
export const reliefNow = (): Ground | null => (s.relief.value?.grid === s.scene.value?.grid ? s.relief.value : null);

let reading: { grid: Grid; control: AbortController } | null = null;

/** Reads the heights under a grid and works out the ground from them. */
async function groundUnder(grid: Grid, signal: AbortSignal, report: (p: number) => void): Promise<Ground & { detail: Detail }> {
  const { heights, detail, stepped } = await readHeights(grid, signal, (p) => report(p * 0.85));
  const ground = await runJob('relief', { grid, heights, stepped }, (p) => report(0.85 + p * 0.15), signal, [heights.data.buffer]);
  // The grid that comes back from a worker is a copy, and the open image is known by its own.
  return { ...ground, grid, detail };
}

/** How steep the ground under the open image is, for a method that learns from it. What a layer has read already is not read again. */
export async function slopeFor(grid: Grid, signal: AbortSignal, report: (p: number, label: string) => void): Promise<Ground & { detail: Detail }> {
  const have = s.relief.peek();
  if (have?.grid === grid) return have;
  const ground = await groundUnder(grid, signal, (p) => report(p, 'Reading the heights of the ground'));
  if (s.scene.peek()?.grid === grid) s.relief.value = ground;
  return ground;
}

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
    const ground = await groundUnder(grid, signal, say);
    batch(() => {
      s.relief.value = ground;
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
  const wanted = s.layers.value.some((l) => l.kind === 'relief');
  const grid = s.scene.value?.grid;
  if (wanted && grid && s.relief.value?.grid !== grid) void readRelief();
  else if (!wanted && reading) {
    reading.control.abort();
    reading = null;
    s.reliefWait.value = null;
  }
});
