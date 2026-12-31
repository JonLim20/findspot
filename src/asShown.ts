import { batch } from '@preact/signals';
import { blending } from './core/blend';
import { renderView } from './core/render';
import type { Scene } from './core/types';
import { hides, inSight, inTheWay, layerName, lowerFirst, readable, readNow, revealLayer, sayBlend } from './layers';
import { paintLayer } from './paintings';
import { isReady, placeOn } from './pixels';
import * as s from './state';

/** The picture that the models of Outline, Find alike and Find by name look at: the map as it is shown, without anything drawn on it. */

export interface Read {
  key: string;
  scene: Scene;
  /** On the pixels of the open image. */
  rgba: Uint8ClampedArray<ArrayBuffer>;
  /** What it shows, such as "Slope map (multiply, 70% strength) over natural colour". */
  view: string;
}

let last: Read | null = null;
export function picture(scene: Scene): Read {
  const view = s.view.value!;
  const pieces = readNow.value
    .flatMap((l) => {
      const painted = paintLayer(l, { picture: 'main' });
      return painted ? [{ l, ...painted }] : [];
    })
    .reverse();
  const look = [view.id, view.bands.join('+'), view.measure, view.pair, JSON.stringify(view.style), s.brightness.value, s.clip.value, s.hideCloud.value];
  const key = [scene.id, ...look, ...pieces.map(({ l, picture: p }) => `${p.version} ${l.opacity} ${l.blend}`)].join('|');
  if (last?.key === key && last.scene === scene) return last;
  const rgba = renderView(scene, view, s.brightness.value, s.hideCloud.value, s.clip.value);
  return (last = { key, scene, rgba: pieces.length ? laidOver(scene, rgba, pieces) : rgba, view: sayRead(true) });
}

/** Lays layers over the picture just as the map does, from the lowest to the topmost. */
function laidOver({ grid }: Scene, rgba: Uint8ClampedArray<ArrayBuffer>, pieces: ({ l: s.Layer } & NonNullable<ReturnType<typeof paintLayer>>)[]): Uint8ClampedArray<ArrayBuffer> {
  const canvas = document.createElement('canvas');
  canvas.width = grid.width;
  canvas.height = grid.height;
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  c.putImageData(new ImageData(rgba, grid.width, grid.height), 0, 0);
  for (const p of pieces) {
    // Several fine pixels are averaged into one of the image. Coarse ones keep their edges, as on the map.
    c.imageSmoothingEnabled = p.grid.resX < grid.resX * 0.99;
    c.imageSmoothingQuality = 'high';
    c.globalAlpha = p.l.opacity;
    c.globalCompositeOperation = blending(p.l.blend).draw;
    c.drawImage(p.picture.canvas, ...placeOn(grid, p.grid));
  }
  return c.getImageData(0, 0, grid.width, grid.height).data as Uint8ClampedArray<ArrayBuffer>;
}

/** "PCA" and "NDVI" keep their capitals in the middle of a sentence. */
export const inSentence = (t: string): string => (/^[A-Z][a-z]/.test(t) ? lowerFirst(t) : t);

/** What a model would see now, from top to bottom: "slope map over natural colour". What lies under something solid is not named. A file also says how each is blended. */
export function sayRead(forFile = false): string {
  const seen = inSight(readNow.value.filter(isReady));
  const names = seen.map((l) => ({ name: layerName(l), blend: forFile ? sayBlend(l) : '' }));
  if (!seen.some(hides)) names.push({ name: s.view.value!.name, blend: '' });
  return names.map(({ name, blend }, i) => `${i || !forFile ? inSentence(name) : name}${blend ? ` (${blend})` : ''}`).join(' over ');
}

/** Layers whose heights are still being read, so that no model can see them yet. */
export const notYet = (): s.Layer[] => readNow.value.filter((l) => !isReady(l));

const solid = (l: s.Layer): boolean => s.isResult(l) || s.covers(l);

/** The results and views that a model sees now in place of the picture or over it. */
export const readOver = (): s.Layer[] => readNow.value.filter(solid);

/** The newest of the results and views in Layers that a model could look at, while it looks at none of them. */
export const couldRead = (): s.Layer | undefined => (readOver().length ? undefined : s.layers.value.find((l) => solid(l) && readable(l)));

/** What is on the map but hidden from the models, because it is an answer and no picture. Only what covers the ground is worth a word. */
export const leftOut = (): s.ResultLayer[] => s.results.value.filter((l) => s.onMap.value.includes(l.id) && !readable(l) && !l.result.outlines && l.result.method !== 'alike');

/** Has the models look at one layer, or at the picture alone. What was traced or found stays on the map, and so does what only shades the picture. */
export function readInstead(id: number | null): void {
  const on = s.onMap.peek();
  batch(() => {
    s.layers.value = s.layers.peek().map((l) => (l.id === id ? { ...l, shown: true } : inTheWay(l) ? { ...l, shown: on.includes(l.id) && Boolean(s.isResult(l) && l.result.outlines) } : l));
    if (id === null) return;
    if (!s.split.peek()) s.showing.value = 'result';
    revealLayer(id);
  });
}
