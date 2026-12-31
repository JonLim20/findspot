import { pixelSizeM } from './geo';
import { RESAMPLE_METHODS, resampleRows, usualMethod, type ResampleId, type ResampleMethod } from './resample';
import type { Ground } from './slope';
import { countLabels } from './stats';
import type { AnalysisResult, Grid, Scene } from './types';
import { isLayer, layerValues, setLayerValues, type View } from './views';

/** Giving one layer other pixels, while the image and every other layer keep theirs. */

/** The pixel size that the user chose for a layer. */
export interface Pixels {
  metres: number;
  /** Null takes what suits the layer and the size. */
  method: ResampleId | null;
}

/** What the pixels of a layer hold: numbers that stand for classes, shares that add up to one, the way the ground leans, one value, or bands. */
export type Held = 'classes' | 'shares' | 'lean' | 'values' | 'bands';

/** Halfway between class 1 and class 3 is not class 2. Shares must still add up to one, and the lowest lean to the east says nothing without the one to the north. */
const SUITED: Record<Held, (m: ResampleMethod) => boolean> = {
  classes: (m) => m.id === 'nearest' || m.id === 'majority',
  shares: (m) => ['nearest', 'bilinear', 'spline', 'average'].includes(m.id),
  lean: (m) => m.family !== 'sum' || m.id === 'average',
  values: (m) => m.id !== 'majority',
  bands: () => true,
};

export const methodsFor = (held: Held): ResampleMethod[] => RESAMPLE_METHODS.filter(SUITED[held]);

/** The method to use. A layer can have changed since the user chose one, such as from a slope map to a hillshade. */
export function methodFor(held: Held, wanted: ResampleId | null, ratio: number): ResampleId {
  if (wanted && methodsFor(held).some((m) => m.id === wanted)) return wanted;
  return held === 'classes' ? (ratio > 1 ? 'majority' : 'nearest') : usualMethod(ratio);
}

/** Does a piece of work, or gives back what it made last time from the same things. */
export type Once = <T>(name: string, from: unknown[], make: () => T) => T;
const always: Once = (_, __, make) => make();

const rows = (band: Float32Array, from: Grid) => ({ bands: [band], cloud: null, looks: null, width: from.width, top: 0 });

/** One value for each pixel. A new pixel with less than half of its ground in the map stays empty, or a map that keeps inside an outline would creep out of it. */
export function valuesOnto(values: Float32Array, from: Grid, to: Grid, method: ResampleId): Float32Array {
  const [out] = resampleRows(rows(values, from), from, to, method, [0, to.height]).bands;
  if (method === 'nearest' || !values.some((v) => v !== v)) return out;
  const there = new Float32Array(values.length);
  for (let i = 0; i < there.length; i++) there[i] = values[i] === values[i] ? 1 : 0;
  const [share] = resampleRows(rows(there, from), from, to, 'average', [0, to.height]).bands;
  for (let i = 0; i < out.length; i++) if (share[i] < 0.499999) out[i] = NaN;
  return out;
}

/** Numbers that stand for something. 0, for nothing there, counts like any other. */
const codesOnto = (codes: Uint8Array, from: Grid, to: Grid, method: 'nearest' | 'majority'): Uint8Array =>
  Uint8Array.from(resampleRows(rows(Float32Array.from(codes), from), from, to, method, [0, to.height]).bands[0]);

/** A result with other pixels. The shares and areas of its classes are counted afresh. Whatever was found in the image itself, such as the materials of a mixture, stays as it was. */
export function resultOnto(r: AnalysisResult, to: Grid, method: ResampleId, once: Once = always): AnalysisResult {
  const values = (name: string, v: Float32Array): Float32Array => once(name, [v, to, method], () => valuesOnto(v, r.grid, to, method));
  const codes = (name: string, v: Uint8Array, how: 'nearest' | 'majority'): Uint8Array => once(name, [v, to, how], () => codesOnto(v, r.grid, to, how));
  const how = method === 'nearest' ? 'nearest' : 'majority';
  const out: AnalysisResult = { ...r, grid: to };
  if (r.values) out.values = values('values', r.values);
  if (r.rgb) out.rgb = r.rgb.map((v, i) => values(`colour ${i}`, v)) as AnalysisResult['rgb'];
  if (r.mixture) out.mixture = { ...r.mixture, shares: r.mixture.shares.map((v, i) => values(`share ${i}`, v)), misfit: values('misfit', r.mixture.misfit) };
  if (r.odd?.best) out.odd = { ...r.odd, best: codes('best', r.odd.best, 'nearest') };
  if (r.labels) {
    const labels = (out.labels = codes('labels', r.labels, how));
    const counts = countLabels(labels);
    const all = labels.length - counts[0] || 1;
    const px = pixelSizeM(to);
    out.classes = r.classes?.map((c) => ({ ...c, share: counts[c.value] / all, areaM2: counts[c.value] * px.x * px.y }));
    if (r.unreliable) {
      const unreliable = (out.unreliable = codes('unreliable', r.unreliable, how));
      out.unreliableShare = labels.reduce((n, l, i) => n + (l && unreliable[i] ? 1 : 0), 0) / all;
    }
  }
  return out;
}

/** The lie of the land with other pixels. */
export function landOnto(land: Ground, to: Grid, method: ResampleId): Ground {
  const [east, north, steep] = [land.east, land.north, land.steep].map((v) => valuesOnto(v, land.grid, to, method));
  return { ...land, grid: to, east, north, steep };
}

/** A picture with other pixels, holding no more than one view of it needs. An index is resampled as the index that the layer shows, and not band by band. */
export function viewOnto(scene: Scene, view: View, to: Grid, method: ResampleId): Scene {
  const keys = [...new Set(view.bands)];
  const old = view.looks ? [Float32Array.from(scene.mosaic!.looks)] : isLayer(view) ? [layerValues(scene, view)] : keys.map((k) => scene.bands.find((b) => b.key === k)!.data);
  const decibels = scene.units === 'decibels' && !view.looks && !view.measure;
  const { bands, cloud } = resampleRows({ bands: old, cloud: scene.cloud, looks: null, width: scene.grid.width, top: 0 }, scene.grid, to, method, [0, to.height], { decibels });
  const next: Scene = { ...scene, grid: to, cloud, more: undefined, bands: view.looks || view.measure ? [] : keys.map((k, i) => ({ ...scene.bands.find((b) => b.key === k)!, data: bands[i] })) };
  if (view.looks) next.mosaic = { ...scene.mosaic!, looks: Uint8Array.from(bands[0], Math.round) };
  if (view.measure) setLayerValues(next, view, bands[0]);
  return next;
}
