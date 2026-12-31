import { effect } from '@preact/signals';
import { sayPixel } from './core/describe';
import { landOnto, methodFor, resultOnto, viewOnto, type Held, type Once, type Pixels } from './core/layerPixels';
import { renderView } from './core/render';
import { MOST_ACROSS } from './core/geo';
import { gridOfSize, mapPixel, resampleMethod, sameSize, type ResampleId } from './core/resample';
import type { Ground } from './core/slope';
import { canopyOnto, type Canopy } from './core/trees';
import type { AnalysisResult, Grid, Scene } from './core/types';
import { viewOn } from './core/views';
import { reliefNow } from './relief';
import { treesNow } from './trees';
import { wrongSize } from './sources/resampled';
import * as s from './state';

/**
 * The pixel size of a single layer. It is part of how the layer is shown, like its strength: what the layer was made
 * with stays as it is, and so do the open image, every analysis and every other layer.
 */

type Which = 'main' | 'second';

/** What its pixels hold, or null where other pixels make no sense: shapes and outlines are drawn along the edges of the ones they were made with. */
export function heldBy(l: s.Layer): Held | null {
  if (l.kind === 'picture') return 'bands';
  if (l.kind === 'relief') return !reliefNow() ? null : l.shows === 'slope' ? 'values' : 'lean';
  if (l.kind === 'trees') return treesNow() && 'values';
  const r = l.result;
  if (r.shapes || r.outlines || r.ranges) return null;
  return r.kind === 'classes' ? 'classes' : r.mixture ? 'shares' : 'values';
}

/** The picture as it was opened, because nothing should be resampled twice. */
const openedPicture = (which: Which): Scene => (which === 'second' ? (s.opened.value?.second ?? s.second.value!.scene) : (s.opened.value?.scene ?? s.scene.value!));

/** The pixels that a layer is made from. */
export const madeWith = (l: s.Layer, which: Which = 'main'): Grid => (s.isResult(l) ? l.result.grid : l.kind === 'picture' ? openedPicture(which).grid : ((l.kind === 'trees' && treesNow()?.grid) || s.scene.value!.grid));

export interface NewPixels {
  from: Grid;
  to: Grid;
  /** Null for a picture that has the very pixels of the image as it was opened, while the image itself was given others. */
  method: ResampleId | null;
}

/** The pixels that the user gave a layer. Null while it has those it was made with, and where theirs cannot be had. */
export function newPixels(l: s.Layer, which: Which = 'main'): NewPixels | null {
  const held = l.pixels ? heldBy(l) : null;
  if (!held) return null;
  const { metres, method: wanted } = l.pixels!;
  const from = madeWith(l, which);
  if (wrongSize(gridOfSize(from, metres))) return null;
  const old = mapPixel(from).x;
  const method = methodFor(held, wanted, metres / old);
  // The B-spline is the only one that changes anything at the same size.
  if (!sameSize(metres, old)) return { from, to: once(`${l.id} ${which}`, 'grid', [from, metres], () => gridOfSize(from, metres)), method };
  if (method === 'spline') return { from, to: from, method };
  return l.kind === 'picture' && from !== s.scene.value!.grid ? { from, to: from, method: null } : null;
}

/** "30 m pixels", or nothing for a layer with the pixels it was made with. */
export function sayPixels(l: s.Layer): string {
  const p = newPixels(l);
  return p ? `${sayPixel(mapPixel(p.to).x)} pixels` : '';
}

/** The same with the method, for a key or a file. */
export function sayMadeInto(l: s.Layer): string {
  const method = newPixels(l)?.method;
  return [sayPixels(l), method && resampleMethod(method).name].filter(Boolean).join(', ');
}

/** The latest that was worked out for each layer, by the number of the layer. */
const kept = new Map<string, Map<string, { from: unknown[]; made: unknown }>>();
function once<T>(layer: string, name: string, from: unknown[], make: () => T): T {
  const mine = kept.get(layer) ?? new Map<string, { from: unknown[]; made: unknown }>();
  kept.set(layer, mine);
  const old = mine.get(name);
  if (old && old.from.length === from.length && old.from.every((v, i) => v === from[i])) return old.made as T;
  const made = make();
  mine.set(name, { from, made });
  return made;
}
effect(() => {
  const wanted = new Set(s.layers.value.filter((l) => l.pixels).map((l) => String(l.id)));
  for (const id of kept.keys()) if (!wanted.has(id.split(' ')[0])) kept.delete(id);
});

/** A result as the map shows it. Whatever it says about a place, and every file made from it, goes by this one. */
export function seenResult(l: s.ResultLayer): AnalysisResult {
  const p = newPixels(l);
  if (!p?.method) return l.result;
  const { to, method } = p;
  const mine: Once = (name, from, make) => once(`${l.id} main`, name, from, make);
  return mine('result', [l.result, to, method], () => resultOnto(l.result, to, method, mine));
}

/** The ground as a hillshade or slope map shows it. Null until its heights are there. */
export function seenLand(l: s.ReliefLayer): Ground | null {
  const land = reliefNow();
  const p = land && newPixels(l);
  if (!p?.method) return land;
  const { to, method } = p;
  return once(`${l.id} main`, 'land', [land, to, method], () => landOnto(land!, to, method));
}

/** The trees as a layer shows them. Null until their heights are there. */
export function seenTrees(l: s.TreesLayer): Canopy | null {
  const all = treesNow();
  const p = all && newPixels(l);
  if (!p?.method) return all;
  const { to, method } = p;
  return once(`${l.id} main`, 'trees', [all, to, method], () => canopyOnto(all!, to, method));
}

/** Whether what a layer shows is there to be painted. Heights are read when the first layer asks for them. */
export const isReady = (l: s.Layer): boolean => (l.kind === 'relief' ? reliefNow() !== null : l.kind !== 'trees' || treesNow() !== null);

/** A view of the picture on the pixels of its layer: everything that decides how it looks, and how to paint it. */
export function viewPainting(l: s.PictureLayer, which: Which): { grid: Grid; from: unknown[]; paint: () => Uint8ClampedArray<ArrayBuffer> } {
  const p = newPixels(l, which);
  const scene = p ? openedPicture(which) : which === 'second' ? s.second.value!.scene : s.scene.value!;
  const hide = s.hideCloud.value;
  const grid = p?.to ?? s.scene.value!.grid;
  const paint = (): Uint8ClampedArray<ArrayBuffer> => {
    const view = viewOn(scene, l.view);
    return renderView(p?.method ? viewOnto(scene, view, grid, p.method) : scene, view, l.brightness, hide, l.clip, scene);
  };
  return { grid, from: [scene, l.view, l.brightness, hide, l.clip, grid, p?.method], paint };
}

/** What the user chose, for a layer that takes the place of this one. */
export const choose = (l: s.Layer, part: Partial<Pixels> | null): void => {
  const now = l.pixels ?? { metres: mapPixel(madeWith(l)).x, method: null };
  s.changeLayer(l.id, { pixels: part ? { ...now, ...part } : undefined });
};

/** How many times finer the canvas for all layers has to be than the pixels of the open image, so that small pixels are not lost and those of 15 m do not turn into 10 m and 20 m by turns. */
export function finerBy(image: Grid, others: Grid[]): number {
  const widths = others.map((g) => g.resX / image.resX);
  const least = Math.max(1, Math.ceil(1 / Math.min(1, ...widths) - 0.01));
  const room = (k: number): boolean => image.width * image.height * k * k <= MOST_DRAWN && Math.max(image.width, image.height) * k <= MOST_ACROSS;
  const even = (k: number): boolean => widths.every((w) => w * k >= 4 || Math.abs(w * k - Math.round(w * k)) < 0.02);
  for (let k = least; k <= least + 3; k++) if (room(k) && even(k)) return k;
  let k = least;
  while (k > 1 && !room(k)) k--;
  return k;
}

/** Pixels that the canvas of all layers may have, for an ordinary graphics card to keep up with a slider. */
const MOST_DRAWN = 8e6;

const canvases = new WeakMap<Grid, Map<number, Grid>>();
/** The grid of that canvas. The same one comes back each time, so that the map keeps its canvas. */
export function canvasGrid(image: Grid, others: Grid[]): Grid {
  const k = finerBy(image, others);
  if (k === 1) return image;
  const made = canvases.get(image) ?? new Map<number, Grid>();
  canvases.set(image, made);
  const old = made.get(k);
  if (old) return old;
  const grid = { ...image, resX: image.resX / k, resY: image.resY / k, width: image.width * k, height: image.height * k };
  made.set(k, grid);
  return grid;
}

/** Where a grid lies on a canvas with another one: left, top, width and height in pixels of the canvas. */
export function placeOn(canvas: Grid, g: Grid): [number, number, number, number] {
  // A canvas blurs any edge that misses a whole pixel by a rounding error.
  const whole = (v: number): number => (Math.abs(v - Math.round(v)) < 1e-6 ? Math.round(v) : v);
  return [whole((g.left - canvas.left) / canvas.resX), whole((canvas.top - g.top) / canvas.resY), whole((g.width * g.resX) / canvas.resX), whole((g.height * g.resY) / canvas.resY)];
}
