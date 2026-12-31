import { hideMask } from './actions';
import { canUse } from './alsoUse';
import { sayWhen } from './core/describe';
import { sameGrid } from './core/outline';
import { MEASURES, measureById, measureProblem } from './core/measures';
import { PlainError } from './core/raster';
import { RAMPS, stopsFor } from './core/ramps';
import { SLOPE_COLOURS } from './core/slope';
import { bestMeasure } from './core/suggest';
import { TREE_COLOURS } from './core/trees';
import type { BandKey, Grid, MethodId, Scene } from './core/types';
import { isLayer, layerValues, lower, scoreView } from './core/views';
import { layerName, TREES_NAME } from './layers';
import { seenResult } from './pixels';
import { reliefNow, slopeFor } from './relief';
import { HEIGHTS_CREDIT } from './sources/heights';
import { TREES_CREDIT } from './sources/trees';
import * as s from './state';
import { treesNow } from './trees';

/**
 * Rasters that a method can work on: whatever holds one value for each pixel. That is a band, an index, the slope of
 * the ground, or a layer that Findspot made.
 */

/** Methods that usually take every band and work on a single raster too. */
export type TakesOne = 'group' | 'shapes' | 'unusual';
export const takesOne = (id: MethodId): id is TakesOne => id === 'group' || id === 'shapes' || id === 'unusual';

/** The open image with all the bands that are in use. */
export const IMAGE = 'image';

export interface RasterItem {
  id: string;
  name: string;
  /** Its technical name. */
  note?: string;
  about?: string;
  tip: string;
  /** Why it cannot be used now. */
  off?: boolean;
  /** What its values are, which decides how they are written. */
  band?: BandKey;
  measure?: string;
}

export interface Raster extends Pick<RasterItem, 'id' | 'name' | 'band' | 'measure'> {
  values: Float32Array;
  grid: Grid;
  /** 1 where there is cloud or where the study area ends. */
  hide: Uint8Array | null;
  /** Its colours from low to high. */
  ramp: string[];
  credit?: string;
}

const bandsOf = (scene: Scene) => scene.bands.filter((b) => b.key !== 'shade');

/** The indices worth offering: the short list, and whatever the user has looked at besides. */
function measuresHere(scene: Scene): string[] {
  const seen = s.layers.value.flatMap((l) => (l.kind === 'picture' && isLayer(l.view) && l.view.measure ? [l.view.measure] : s.isResult(l) && plain(l) ? [String(l.result.settings.score)] : []));
  const ids = [...MEASURES.map((m) => m.id), ...s.keptIndices.value, ...s.pickedIndices.value, ...(s.indexId.value ? [s.indexId.value] : []), ...seen];
  return [...new Set(ids)].filter((id) => {
    const m = measureById(id);
    return m.kinds.includes(scene.kind) && !measureProblem(m, scene) && !scene.bands.some((b) => b.key === id);
  });
}

/** Whether a layer is an index just as it is worked out from the image, which is on the list already. */
const plain = (l: s.Layer): boolean => s.isResult(l) && l.result.method === 'highlight' && !l.result.pca && !l.pixels && l.result.settings.score !== undefined;

/** A result that holds one value for each pixel. */
const single = (l: s.Layer): boolean => s.isResult(l) && l.result.values !== undefined && !plain(l);

/** All rasters that there are now, in the order in which they are listed. */
export function rasterGroups(scene: Scene): { title: string; items: RasterItem[] }[] {
  const made = s.results.value.filter(single).map((l): RasterItem => {
    const r = l.result;
    return { id: `layer ${l.id}`, name: layerName(l), note: r.pca ? undefined : 'in Layers', tip: `What ${lower(layerName(l))} shows in Layers, as the numbers behind its colours.`, measure: s.scoreOf(r) };
  });
  const ground: RasterItem[] = [];
  if (canUse(scene.bands).slope) ground.push({ id: 'slope', name: 'Slope of the ground', note: 'degrees', about: reliefNow() ? undefined : 'Its heights are read when you run the method.', tip: 'How steep the ground is, worked out from open heights. In about 30 countries they come from surveys, and elsewhere from satellites, 30 m apart.', measure: 'slope' });
  if (s.layers.value.some((l) => l.kind === 'trees')) ground.push({ id: 'trees', name: TREES_NAME, note: 'metres', about: treesNow() ? undefined : 'Still being read.', off: !treesNow(), tip: 'How tall the trees are, from the layer you added.', measure: 'height' });
  const indices = measuresHere(scene).map((id): RasterItem => {
    const m = measureById(id);
    return { id: `index ${id}`, name: m.name, note: m.technical, tip: m.what, measure: id };
  });
  const bands = bandsOf(scene).map((b): RasterItem => ({ id: `band ${b.key}`, name: b.label, note: 'one band', tip: `The values of ${lower(b.label)} alone, just as they are in the image.`, band: b.key }));
  return [
    { title: 'Made in Findspot', items: made },
    { title: 'The ground', items: ground },
    { title: scene.kind === 'optical' ? 'Indices, worked out from the bands' : 'Worked out from the bands', items: indices },
    { title: 'Single bands', items: bands },
  ].filter((g) => g.items.length);
}

/** What stands for the whole image in the list. */
export function imageItem(scene: Scene): RasterItem {
  const all = bandsOf(scene).length;
  const used = bandsOf(scene).filter((b) => !s.bandsLeftOut.value.includes(b.key)).length;
  const what = all === 1 ? 'its one band' : used < all ? `${used} of its ${all} bands` : `all ${all} bands`;
  return { id: IMAGE, name: `Your image, ${what}`, about: `${scene.sensorName}, ${sayWhen(scene)}`, tip: 'The open image with the bands that are in use. You can leave some out under Fine settings.' };
}

/** Where to begin when nothing was chosen: what the user is looking at if it is one raster, and else the index that suits the question. */
function usual(scene: Scene): string {
  const now = s.layer.value;
  if (now && plain(now)) return `index ${String(now.result.settings.score)}`;
  if (now && single(now)) return `layer ${now.id}`;
  const view = s.view.value;
  if (view && isLayer(view) && view.bands[0] !== 'shade') return view.measure ? `index ${view.measure}` : `band ${view.bands[0]}`;
  const best = bestMeasure(s.goal.value, scene);
  return best ? `index ${best.id}` : `band ${bandsOf(scene)[0].key}`;
}

/** The raster that a method would work on now. One that is gone, such as a layer that was removed, gives way to the usual one. */
export function rasterOf(id: MethodId): RasterItem {
  const scene = s.scene.value!;
  const items = rasterGroups(scene).flatMap((g) => g.items).filter((x) => !x.off);
  const find = (x: string | undefined): RasterItem | undefined => items.find((i) => i.id === x);
  const chosen = s.rasterFor.value[id];
  // Saved groups were learned from bands, and can only be found in the same bands.
  if (id === 'group' && s.sorted.value) return imageItem(scene);
  if (takesOne(id)) return find(chosen) ?? imageItem(scene);
  return find(chosen) ?? find(usual(scene)) ?? items.at(-1)!;
}

/** Whether a method would use the bands of the image now, and not one raster in their place. */
export const usesBands = (id: MethodId): boolean => id !== 'threshold' && (!takesOne(id) || rasterOf(id).id === IMAGE);

export const chooseRaster = (method: MethodId, id: string): void => void (s.rasterFor.value = { ...s.rasterFor.value, [method]: id });

/** The mask of the image on other pixels that lie within its own. */
function maskOnto(hide: Uint8Array | null, from: Grid, to: Grid): Uint8Array | null {
  if (!hide || sameGrid(from, to)) return hide;
  if (from.proj !== to.proj) return null;
  const out = new Uint8Array(to.width * to.height);
  for (let y = 0; y < to.height; y++) {
    const row = Math.floor((from.top - (to.top - (y + 0.5) * to.resY)) / from.resY);
    if (row < 0 || row >= from.height) continue;
    for (let x = 0; x < to.width; x++) {
      const col = Math.floor((to.left + (x + 0.5) * to.resX - from.left) / from.resX);
      if (col >= 0 && col < from.width) out[y * to.width + x] = hide[row * from.width + col];
    }
  }
  return out;
}

/** The values of a raster, if they need no reading first. */
export function rasterNow(item: RasterItem): Raster | null {
  const scene = s.scene.value!;
  const { id, name, band, measure } = item;
  const base = { id, name, band, measure };
  const over = (grid: Grid): Uint8Array | null => maskOnto(hideMask(scene), scene.grid, grid);
  if (id === 'slope') {
    const land = reliefNow();
    return land && { ...base, values: land.steep, grid: scene.grid, hide: over(scene.grid), ramp: SLOPE_COLOURS.warm.stops, credit: `Heights: ${HEIGHTS_CREDIT.name}` };
  }
  if (id === 'trees') {
    const trees = treesNow();
    return trees && { ...base, values: trees.tall, grid: trees.grid, hide: over(trees.grid), ramp: TREE_COLOURS.green.stops, credit: TREES_CREDIT.name };
  }
  if (id.startsWith('layer ')) {
    const l = s.results.value.find((x) => `layer ${x.id}` === id);
    if (!l) return null;
    const r = seenResult(l);
    return { ...base, values: r.values!, grid: r.grid, hide: over(r.grid), ramp: stopsFor(r.ramp ?? RAMPS.viridis.stops, s.styleOf(l)), credit: r.credit };
  }
  if (measure) return { ...base, values: layerValues(scene, scoreView(measure, 'score')), grid: scene.grid, hide: hideMask(scene), ramp: measureById(measure).ramp };
  return { ...base, values: scene.bands.find((b) => b.key === band)!.data, grid: scene.grid, hide: hideMask(scene), ramp: RAMPS.viridis.stops };
}

/** The same, after reading what is still missing. */
export async function readRaster(item: RasterItem, signal: AbortSignal, report: (p: number | null, label: string) => void): Promise<Raster> {
  if (item.id === 'slope' && !reliefNow()) {
    await slopeFor(s.scene.value!.grid, signal, report);
    signal.throwIfAborted();
  }
  const found = rasterNow(item);
  if (!found) throw new PlainError(`${item.name} is not there any more. Choose another raster at the top.`);
  return found;
}

/** For a method that usually takes every band: the one raster it is to take instead, or null. */
export async function oneInstead(id: TakesOne, signal: AbortSignal, report: (p: number | null, label: string) => void): Promise<Raster | null> {
  const item = rasterOf(id);
  return item.id === IMAGE ? null : readRaster(item, signal, report);
}
