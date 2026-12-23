import { computed, effect, signal } from '@preact/signals';
import * as a from '../accuracy';
import { isTrial } from '../layers';
import * as s from '../state';

/**
 * Where the list of layers stands. On a wide window it has a column of its own at the right, open from the first image
 * on, and the map treats that column as taken, as it does the panel on the left. What the user reads off the map, spot
 * by spot, stands under it, so that nothing covers the image. On a narrower one a column would leave
 * too little of the map, so there the list lies over it and only opens once there is something in it.
 */

/** How wide the list is, and how far it stands from the edge of the window. */
export const LIST = { width: 316, edge: 20 };
/** The width for which a chart in the same column is drawn. */
export const NARROW = 310;

const wide = window.matchMedia('(min-width: 1240px)');
/** Whether the list has room beside the map. The styles use the same width. */
export const roomy = signal(wide.matches);
wide.addEventListener('change', () => (roomy.value = wide.matches));

/** Whether there is anything to list. The Place step shows the user's own files in the panel, where there is more room for them. */
export const listable = computed(() => s.scene.value !== null || (s.ownLayers.value.length > 0 && s.step.value !== 'place'));

/** Whether the list is open. Once the user has opened or hidden it, it stays that way. */
export const layersShown = computed(() => {
  if (!listable.value) return false;
  const all = s.layers.value.filter((l) => !isTrial(l));
  return s.layersOpen.value ?? (roomy.value || all.length > 1 || all.some((l) => !s.isResult(l)) || s.ownLayers.value.length > 0);
});

/** Whether it stands in its column. The window that checks accuracy needs that place for itself. */
export const docked = computed(() => layersShown.value && roomy.value && !a.open.value);

/** How much of the right side of the window the column takes, in pixels. */
export const dockWidth = computed(() => (docked.value ? LIST.width + LIST.edge : 0));

/** The nearest place for the line of a split screen where the user can still take hold of it, as a share of the window. */
export function reachable(at: number): number {
  const w = window.innerWidth;
  const left = document.querySelector('.panel')?.getBoundingClientRect().right ?? 0;
  return Math.max((left + 30) / w, Math.min(0.98, (w - dockWidth.peek() - 30) / w, at));
}
effect(() => {
  if (!docked.value) return;
  const at = s.divider.peek();
  if (at !== null && reachable(at) !== at) s.divider.value = reachable(at);
});
