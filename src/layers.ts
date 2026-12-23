import { batch } from '@preact/signals';
import { blending } from './core/blend';
import type { AnalysisResult, MethodId } from './core/types';
import type { Season } from './core/season';
import * as s from './state';

/** What lies over the open image: which layers are on the map, in what order, and which result is being worked on. */

/** Enough to look back on, and little enough for the memory of an ordinary laptop. */
export const MOST_LAYERS = 12;

/** Bytes that the dates behind all seasons may take up together. */
const MOST_BYTES = 700e6;
/** What the dates of these layers take up. A copy shares them with the layer it was made from. */
const bytesOf = (list: s.Layer[]): number => [...new Set(list.map(seasonOf))].reduce((n, x) => n + (x?.values.reduce((m, v) => m + v.byteLength, 0) ?? 0), 0);
const seasonOf = (l: s.Layer): Season | undefined => (s.isResult(l) ? l.result.season : undefined);

/** Two results with the same key answer the same question, so the newer one takes the place of the older. */
const keyOf = (r: AnalysisResult): string => (r.season ? `season ${r.season.measure} ${r.settings.from} ${r.settings.to}` : r.method === 'highlight' || r.method === 'compare' ? `${r.method} ${r.settings.score}` : r.method === 'teach' ? `teach ${r.settings.learner}` : r.method === 'material' ? `material ${r.settings.material} ${r.settings.scored_by}` : r.method === 'unusual' ? `unusual ${r.settings.compared_with}` : r.method);

/** What a result is called in a list, where its method cannot be seen beside it. */
export function nameOf(r: AnalysisResult): string {
  if (r.pca) return r.pca.shown === 'mix' ? 'PCA in colour' : `PCA component ${r.pca.shown}`;
  if (r.outlines) return r.outlines.list.length === 1 ? r.outlines.list[0].name : `${r.outlines.list.length} traced features`;
  if (r.method === 'teach') return `Land cover, ${r.settings.learner}`;
  if (r.mixture) return `Unmix, ${typeof r.mixture.shown === 'number' ? lowerFirst(r.mixture.materials[r.mixture.shown - 1].name) : r.mixture.shown === 'mix' ? 'all materials' : 'misfit'}`;
  if (r.method === 'material') return `${r.title}, ${r.settings.scored_by === 'matched filter' ? 'how much' : 'what kind'}`;
  // Another year of the same place would otherwise have the same name.
  if (r.season && r.season.shown !== 'date') return `${r.title}, ${[...new Set([r.settings.from, r.settings.to].map((d) => String(d).slice(0, 4)))].join(' to ')}`;
  return r.title;
}

export const RELIEF_NAMES = { hillshade: 'Hillshade', slope: 'Slope map' };

/** What a layer is called in a list. */
export function layerName(l: s.Layer): string {
  const name = l.kind === 'result' ? nameOf(l.result) : l.kind === 'picture' ? l.view.name : RELIEF_NAMES[l.shows];
  return l.copy ? `${name}, copy${l.copy > 1 ? ` ${l.copy}` : ''}` : name;
}

/** How a layer joins what lies below, where that is not simply on top at full strength. */
export function sayBlend(l: s.Layer): string {
  return [l.blend === 'normal' ? null : blending(l.blend).name.toLowerCase(), l.opacity < 1 ? `${Math.round(l.opacity * 100)}% strength` : null].filter(Boolean).join(', ');
}

const lowerFirst = (t: string): string => t.charAt(0).toLowerCase() + t.slice(1);

/**
 * Lays a new result on top. It is shown by itself, because it would otherwise hide or colour what lies below, unless
 * the user has already laid several over each other.
 */
export function addLayer(r: AnalysisResult): void {
  const all = s.layers.peek();
  // A copy was made to be kept, so a new run leaves it alone.
  const old = s.results.peek().find((l) => !l.copy && keyOf(l.result) === keyOf(r));
  const stacked = s.results.peek().filter((l) => l.shown).length > 1;
  const fresh: s.ResultLayer = { kind: 'result', id: old?.id ?? s.newId(), result: r, shown: true, opacity: 1, blend: (stacked && old?.blend) || 'normal', copy: 0, onlyClass: null, topShare: 1, showUnreliable: true, spots: [] };
  const rest = all.filter((l) => l !== old).map((l) => (stacked || !s.isResult(l) ? l : { ...l, shown: false }));
  // In a stack, a result that is worked out again stays where the user put it.
  const at = stacked && old?.shown ? all.indexOf(old) : 0;
  batch(() => {
    s.layers.value = withRoom([...rest.slice(0, at), fresh, ...rest.slice(at)], fresh);
    s.layerId.value = fresh.id;
    const { left, right } = s.sides.peek();
    if (left !== 'results' && right !== 'results' && left !== `layer ${fresh.id}`) s.sides.value = withResults({ left, right });
  });
}

/** Lets go of the lowest layers when there are too many, but never of the new one or of work done by hand. */
function withRoom(list: s.Layer[], fresh: s.Layer): s.Layer[] {
  while (list.length > MOST_LAYERS) {
    const last = list.findLastIndex((l) => l !== fresh && !madeByHand(l));
    if (last < 0) break;
    list.splice(last, 1);
  }
  // A season holds every date it was made from. The lowest ones go when they no longer fit together.
  while (bytesOf(list) > MOST_BYTES) {
    const last = list.findLastIndex((l) => l !== fresh && seasonOf(l) && seasonOf(l) !== seasonOf(fresh));
    if (last < 0) break;
    list.splice(last, 1);
  }
  return list;
}

/** Gives the right side to the results, or the left one if the user chose a basemap to compare them with on the right. */
const withResults = ({ left, right }: { left: s.Side; right: s.Side }): { left: s.Side; right: s.Side } => (s.isBase(right) && !s.isBase(left) ? { left: 'results', right } : { left, right: 'results' });

/** Whether the user put work into it that a new run would not bring back. */
export const madeByHand = (l: s.Layer): boolean => s.isResult(l) && (l.result.method === 'outline' || l.spots.some((p) => p.verdict));

/** The newest result of a method, or the one being worked on if it is from that method. */
export function layerOf(id: MethodId): s.ResultLayer | null {
  const now = s.layer.value;
  if (now?.result.method === id) return now;
  const all = s.results.value.filter((l) => l.result.method === id);
  return all.find((l) => !l.copy) ?? all[0] ?? null;
}

/** True where no more layers can be added by hand. */
export const isFull = (): boolean => s.layers.value.length >= MOST_LAYERS;

/** Copies a layer. The copy lies right above it with the same look, and can then be changed by itself. */
export function copyLayer(id: number): void {
  const all = s.layers.peek();
  const at = all.findIndex((l) => l.id === id);
  if (at < 0 || isFull()) return;
  const from = all[at];
  const same = (l: s.Layer): boolean => layerName({ ...l, copy: 0 }) === layerName({ ...from, copy: 0 });
  const copy: s.Layer = { ...from, id: s.newId(), shown: true, copy: Math.max(...all.filter(same).map((l) => l.copy)) + 1 };
  batch(() => {
    if (s.isResult(from) && s.isResult(copy)) {
      const style = s.styleOf(from);
      if (style) s.layerStyles.value = { ...s.layerStyles.peek(), [s.styleName(copy)]: style };
    }
    s.layers.value = [...all.slice(0, at), copy, ...all.slice(at)];
    s.layersOpen.value = true;
  });
}

/** Lays a copy of the picture over it, below everything else. At half strength nothing changes at first, and then a change to either one shows. */
export function copyPicture(): void {
  const view = s.view.peek();
  if (!view || isFull()) return;
  const all = s.layers.peek();
  const same = all.filter((l) => l.kind === 'picture' && l.view.name === view.name);
  batch(() => {
    s.layers.value = [...all, { kind: 'picture', id: s.newId(), view, clip: s.clip.peek(), brightness: s.brightness.peek(), shown: true, opacity: 0.5, blend: 'normal', copy: Math.max(0, ...same.map((l) => l.copy)) + 1 }];
    s.layersOpen.value = true;
  });
}

/** Makes sure that a result can be seen. While only the picture is showing, the result comes alone. */
export function revealLayer(id: number): void {
  if (s.onMap.value.includes(id)) return;
  batch(() => {
    const { left, right } = s.sidesNow.value;
    const alone = s.divider.value === null && s.showing.value !== 'result';
    if (s.divider.value === null) s.showing.value = 'result';
    else if (left !== 'results' && right !== 'results') s.sides.value = withResults({ left, right });
    s.layers.value = s.layers.value.map((l) => (l.id === id ? { ...l, shown: true } : alone && s.isResult(l) ? { ...l, shown: false } : l));
  });
}

/** Whether the eye beside a layer is open. Relief and copies of the picture show whenever the picture does. */
export const isOn = (l: s.Layer): boolean => (s.isResult(l) ? s.onMap.value.includes(l.id) : l.shown);

/** Puts a layer on the map or takes it off. */
export function toggleLayer(id: number): void {
  const l = s.layers.value.find((x) => x.id === id);
  if (!l) return;
  if (!isOn(l)) return s.isResult(l) ? revealLayer(id) : s.changeLayer(id, { shown: true });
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
    if (!s.results.value.some((l) => l.shown)) s.changeLayer(s.layerId.value ?? s.results.value[0]?.id ?? null, { shown: true });
  });
}

/** Moves a layer to another place in a list, counted from the top. The list can leave out layers that a step does not show. */
export function moveLayer(id: number, place: number, list = s.layers.value): void {
  const all = s.layers.value;
  const from = all.findIndex((l) => l.id === id);
  const to = all.findIndex((l) => l.id === list[place]?.id);
  if (from < 0 || to < 0 || to === from) return;
  const next = all.filter((l) => l.id !== id);
  next.splice(to, 0, all[from]);
  s.layers.value = next;
}

/** Makes a result the one being worked on, and opens its card. */
export function openLayer(id: number): void {
  const l = s.results.value.find((x) => x.id === id);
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
    const all = s.results.value;
    const at = all.findIndex((l) => l.id === id);
    const next = all.filter((l) => l.id !== id);
    s.layers.value = s.layers.value.filter((l) => l.id !== id);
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
  } else if (late && s.results.value.length && !showsResult(left) && !showsResult(right)) {
    s.sides.value = withResults({ left: s.isBase(left) ? left : 'picture', right });
  }
  const now = s.sidesNow.value;
  if ((now.left === 'results' || now.right === 'results') && !s.results.value.some((l) => l.shown)) s.changeLayer(s.layerId.value, { shown: true });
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
    if (what === 'results' && !s.results.value.some((l) => l.shown)) s.changeLayer(s.layerId.value, { shown: true });
  });
}
