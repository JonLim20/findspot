import { lngLatToPixel } from '../core/geo';
import { measureById } from '../core/measures';
import type { LngLat, Scene } from '../core/types';
import { isLayer, layerValues, type View } from '../core/views';
import { hides, inSight } from '../layers';
import * as s from '../state';
import { sayValue, unitOf } from './LayerControls';

/** What a view that shows one value for each pixel is called, with its short name where that says more. */
export function viewLabel(v: View): string {
  const short = v.measure && measureById(v.measure).technical;
  return short && short !== v.name && !short.includes(' ') ? `${v.name} (${short})` : v.name;
}

/** The value of a view at a place, as text. Null for a colour picture, off the image and where there is no data. */
export function valueAt(scene: Scene, v: View, at: LngLat): string | null {
  if (!hasValue(v)) return null;
  const p = lngLatToPixel(scene.grid, at);
  if (!p) return null;
  const x = layerValues(scene, v)[p.row * scene.grid.width + p.col];
  return Number.isFinite(x) ? sayValue(x, unitOf(scene, { band: v.bands[0], measure: v.measure ? measureById(v.measure) : undefined })) : null;
}

/** The views that can be seen on one side of the map, from the top down: those that lie over the picture, and the picture itself unless something hides it. */
export function viewsInSight(face: s.Face): View[] {
  if (face.base) return [];
  const seen = inSight(face.layers);
  return [...seen.filter((l) => l.kind === 'picture').map((l) => l.view), ...(seen.some(hides) ? [] : [face.view])];
}

/** Whether a view shows one value for each pixel that means something by itself. */
export const hasValue = (v: View): boolean => isLayer(v) && v.bands[0] !== 'shade';

/** What the views on one side of the map say under the pointer. */
export function describeViews(at: LngLat, face: s.Face): string[] {
  const scene = face.picture === 'second' ? s.second.value?.scene : s.scene.value;
  if (!scene) return [];
  const said = viewsInSight(face).map((v) => {
    // The second date can lack a band that the view needs.
    if (v.measure ? !measureById(v.measure).needs.every((k) => scene.bands.some((b) => b.key === k)) : !scene.bands.some((b) => b.key === v.bands[0])) return null;
    const value = valueAt(scene, v, at);
    return value && `${viewLabel(v)}: ${value}`;
  });
  return [...new Set(said.filter((t): t is string => t !== null))];
}
