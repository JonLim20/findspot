import { batch } from '@preact/signals';
import type { AnalysisResult, MethodId } from './core/types';
import * as s from './state';

/** The results of all analyses of the open image: which are on the map, in what order, and which is being worked on. */

/** Enough to look back on, and little enough for the memory of an ordinary laptop. */
export const MOST_LAYERS = 12;

/** Bytes that the dates behind all seasons may take up together. */
const MOST_BYTES = 700e6;
const bytesOf = (l: s.Layer): number => l.result.season?.values.reduce((n, v) => n + v.byteLength, 0) ?? 0;

/** Two results with the same key answer the same question, so the newer one takes the place of the older. */
const keyOf = (r: AnalysisResult): string => (r.season ? `season ${r.season.measure} ${r.settings.from} ${r.settings.to}` : r.method === 'highlight' || r.method === 'compare' ? `${r.method} ${r.settings.score}` : r.method === 'teach' ? `teach ${r.settings.learner}` : r.method);

/** What a result is called in a list, where its method cannot be seen beside it. */
export function nameOf(r: AnalysisResult): string {
  if (r.pca) return r.pca.shown === 'mix' ? 'PCA in colour' : `PCA component ${r.pca.shown}`;
  if (r.outlines) return r.outlines.list.length === 1 ? r.outlines.list[0].name : `${r.outlines.list.length} traced features`;
  if (r.method === 'teach') return `Land cover, ${r.settings.learner}`;
  // Another year of the same place would otherwise have the same name.
  if (r.season && r.season.shown !== 'date') return `${r.title}, ${[...new Set([r.settings.from, r.settings.to].map((d) => String(d).slice(0, 4)))].join(' to ')}`;
  return r.title;
}

/**
 * Lays a new result on top. It is shown by itself, because it would otherwise hide or colour what lies below, unless
 * the user has already laid several over each other.
 */
export function addLayer(r: AnalysisResult): void {
  const all = s.layers.peek();
  const old = all.find((l) => keyOf(l.result) === keyOf(r));
  const stacked = all.filter((l) => l.shown).length > 1;
  const fresh: s.Layer = { id: old?.id ?? s.newId(), result: r, shown: true, opacity: 1, onlyClass: null, topShare: 1, showUnreliable: true, spots: [] };
  const rest = all.filter((l) => l !== old).map((l) => (stacked ? l : { ...l, shown: false }));
  // In a stack, a result that is worked out again stays where the user put it.
  const at = stacked && old?.shown ? all.indexOf(old) : 0;
  const next = [...rest.slice(0, at), fresh, ...rest.slice(at)];
  while (next.length > MOST_LAYERS) {
    const last = next.findLastIndex((l) => l !== fresh && !madeByHand(l));
    if (last < 0) break;
    next.splice(last, 1);
  }
  // A season holds every date it was made from. The oldest one goes when they no longer fit together.
  for (let bytes = next.reduce((n, l) => n + bytesOf(l), 0); bytes > MOST_BYTES; ) {
    const last = next.findLastIndex((l) => l !== fresh && bytesOf(l) > 0);
    if (last < 0) break;
    bytes -= bytesOf(next.splice(last, 1)[0]);
  }
  batch(() => {
    s.layers.value = next;
    s.layerId.value = fresh.id;
    const { left, right } = s.sides.peek();
    if (left !== 'results' && right !== 'results' && left !== `layer ${fresh.id}`) s.sides.value = { left, right: 'results' };
  });
}

/** Whether the user put work into it that a new run would not bring back. */
export const madeByHand = (l: s.Layer): boolean => l.result.method === 'outline' || l.spots.some((p) => p.verdict);

/** The newest result of a method, or the one being worked on if it is from that method. */
export const layerOf = (id: MethodId): s.Layer | null => (s.layer.value?.result.method === id ? s.layer.value : (s.layers.value.find((l) => l.result.method === id) ?? null));

/** Makes sure that a result can be seen. While only the picture is showing, the result comes alone. */
export function revealLayer(id: number): void {
  if (s.onMap.value.includes(id)) return;
  batch(() => {
    const { left, right } = s.sidesNow.value;
    const alone = s.divider.value === null && s.showing.value !== 'result';
    if (s.divider.value === null) s.showing.value = 'result';
    else if (left !== 'results' && right !== 'results') s.sides.value = { left, right: 'results' };
    s.layers.value = s.layers.value.map((l) => (l.id === id ? { ...l, shown: true } : alone ? { ...l, shown: false } : l));
  });
}

/** Puts a result on the map or takes it off. */
export function toggleLayer(id: number): void {
  if (!s.onMap.value.includes(id)) return revealLayer(id);
  batch(() => {
    const { left, right } = s.sidesNow.value;
    const off = (x: s.Side): s.Side => (x === `layer ${id}` ? 'results' : x);
    s.sides.value = { left: off(left), right: off(right) };
    s.changeLayer(id, { shown: false });
  });
}

/** Brings the results back to the map. If all of them are off, the one being worked on comes on. */
export function showResults(): void {
  batch(() => {
    s.showing.value = 'result';
    if (!s.layers.value.some((l) => l.shown)) s.changeLayer(s.layerId.value ?? s.layers.value[0]?.id ?? null, { shown: true });
  });
}

/** Moves a result to another place in the stack, counted from the top. */
export function moveLayer(id: number, to: number): void {
  const all = s.layers.value;
  const from = all.findIndex((l) => l.id === id);
  if (from < 0 || to < 0 || to >= all.length || to === from) return;
  const next = all.filter((l) => l.id !== id);
  next.splice(to, 0, all[from]);
  s.layers.value = next;
}

/** Makes a result the one being worked on, and opens its card. */
export function openLayer(id: number): void {
  const l = s.layers.value.find((x) => x.id === id);
  if (!l) return;
  batch(() => {
    s.layerId.value = id;
    if (s.step.value === 'analyse') {
      s.openMethod.value = l.result.method;
      s.methodFace.value = 'result';
      s.mapMode.value = 'none';
    }
    revealLayer(id);
  });
}

export function removeLayer(id: number): void {
  batch(() => {
    const all = s.layers.value;
    const at = all.findIndex((l) => l.id === id);
    const next = all.filter((l) => l.id !== id);
    s.layers.value = next;
    if (s.layerId.value !== id) return;
    const heir = next[Math.min(at, next.length - 1)] ?? null;
    s.layerId.value = heir?.id ?? null;
    // Its card would be about something that is gone.
    if (s.methodFace.value === 'result' && s.step.value === 'analyse') {
      s.openMethod.value = null;
      s.methodFace.value = 'explain';
    }
  });
}

/** What lies on the map when the screen is split, before the user picks something else for a side. */
function pickSides(): void {
  const { left, right } = s.sidesNow.value;
  const other = s.second.value?.scene;
  const late = s.step.value === 'analyse' || s.step.value === 'save';
  if (late && s.openMethod.value === 'compare' && other && s.result.value?.method !== 'compare') {
    s.sides.value = (other.date ?? '') < (s.scene.value!.date ?? '') ? { left: 'second', right: 'picture' } : { left: 'picture', right: 'second' };
  } else if (late && s.layers.value.length && !showsResult(left) && !showsResult(right)) {
    s.sides.value = { left: 'picture', right: 'results' };
  }
  const now = s.sidesNow.value;
  if ((now.left === 'results' || now.right === 'results') && !s.layers.value.some((l) => l.shown)) s.changeLayer(s.layerId.value, { shown: true });
}

const showsResult = (x: s.Side): boolean => x === 'results' || x === 'unsure' || x.startsWith('layer ');

/** True while the Save step split the screen without being asked. */
let byItself = false;

/** Splits the screen at a place across the map, 0 to 1. Null joins the two sides again. */
export function splitScreen(at: number | null): void {
  byItself = false;
  batch(() => {
    if (at !== null) pickSides();
    s.divider.value = at;
  });
}

/** Checking a result means looking at it beside the picture, so the Save step begins with a split screen. */
export function splitToCheck(step: s.StepId, at: number): void {
  if (step !== 'save') {
    if (byItself) splitScreen(null);
  } else if (s.result.value && s.result.value.method !== 'alike') {
    // What Find alike lists lies on the picture, so there is no other side to compare it with unless the user asks.
    const already = s.split.value;
    splitScreen(already ? s.divider.value : at);
    byItself = !already;
  }
}

/** Chooses what one side shows. The picture under the results always follows the view that the panel changes. */
export function chooseSide(side: 'left' | 'right', what: s.Side): void {
  const now = s.sidesNow.value;
  const other = now[side === 'left' ? 'right' : 'left'];
  batch(() => {
    if (what.startsWith('view ') && other !== 'picture') {
      s.viewId.value = what.slice(5);
      s.sides.value = { ...now, [side]: 'picture' };
    } else s.sides.value = { ...now, [side]: what };
    if (what === 'results' && !s.layers.value.some((l) => l.shown)) s.changeLayer(s.layerId.value, { shown: true });
  });
}
