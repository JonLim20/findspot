import { batch, computed, effect, untracked } from '@preact/signals';
import { blending } from './core/blend';
import { sayAlso } from './core/describe';
import type { AnalysisResult, MethodId } from './core/types';
import type { Season } from './core/season';
import { lower, type View } from './core/views';
import * as s from './state';

/** What lies over the open image: which layers are on the map, in what order, and which result is being worked on. */

/** Enough to look back on, and little enough for the memory of an ordinary laptop. */
export const MOST_LAYERS = 12;

/** Bytes that the dates behind all seasons may take up together. */
const MOST_BYTES = 700e6;
/** What the dates of these layers take up. A copy shares them with the layer it was made from. */
const bytesOf = (list: s.Layer[]): number => [...new Set(list.map(seasonOf))].reduce((n, x) => n + (x?.values.reduce((m, v) => m + v.byteLength, 0) ?? 0), 0);
const seasonOf = (l: s.Layer): Season | undefined => (s.isResult(l) ? l.result.season : undefined);

/** Whether the user works on one result bit by bit, such as by adding examples or moving a slider. A new run then brings the same one up to date. */
export const buildsOn = (r: AnalysisResult): boolean => r.season !== undefined || r.method === 'teach' || r.method === 'material' || r.method === 'alike' || r.method === 'named' || r.method === 'outline' || r.method === 'shapes' || r.method === 'threshold';

/** Whether a trained model from a file made this map without learning anything new. */
export const byModel = (r: AnalysisResult): boolean => r.settings.learned_again === false;

/** Two results with the same key answer the same question, so the newer one takes the place of the older. Other settings ask another question. */
function keyOf(r: AnalysisResult): string {
  if (r.season) return `season ${r.season.measure} ${r.settings.from} ${r.settings.to}`;
  if (r.naming) return `named ${r.naming.word}`;
  // The map of a saved model stays beside the one from the user's own examples.
  if (r.method === 'teach') return `teach ${r.settings.learner} ${Boolean(r.settings.fingerprints)} ${byModel(r) ? r.settings.trained_model_from : ''}`;
  if (r.method === 'material') return `material ${r.settings.material} ${r.settings.scored_by}`;
  if (r.ranges) return `threshold ${r.ranges.raster.id}`;
  if (buildsOn(r)) return `${r.method} ${r.raster?.name ?? ''}`;
  // Which part of it is on the map is not a setting of the run.
  return JSON.stringify([r.method, { ...r.settings, shown: undefined }, r.inside?.name]);
}

/** What a result is called in a list, where its method cannot be seen beside it. */
export function nameOf(r: AnalysisResult): string {
  if (r.pca) return r.pca.shown === 'mix' ? 'PCA in colour' : `PCA component ${r.pca.shown}`;
  if (r.naming) return `${r.outlines!.list.length} × ${r.naming.word ?? 'like the example'}`;
  if (r.outlines) return r.outlines.list.length === 1 ? r.outlines.list[0].name : `${r.outlines.list.length} traced features`;
  // The same map made from more than the bands is another layer, and has to be told apart.
  const also = r.also ? `, with ${sayAlso(r.also)}` : '';
  if (r.method === 'teach') return `Land cover, ${r.settings.learner}${r.settings.fingerprints ? ', with fingerprints' : ''}${also}${byModel(r) ? ', saved model' : ''}`;
  if (r.raster) return `${r.title}, from ${lower(r.raster.name)}`;
  if (r.shapes) return `${r.title}${also}`;
  if (r.mixture) return `Unmix, ${typeof r.mixture.shown === 'number' ? lowerFirst(r.mixture.materials[r.mixture.shown - 1].name) : r.mixture.shown === 'mix' ? 'all materials' : 'misfit'}`;
  if (r.method === 'material') return `${r.title}, ${r.settings.scored_by === 'matched filter' ? 'how much' : 'how closely'}`;
  // Another year of the same place would otherwise have the same name.
  if (r.season && r.season.shown !== 'date') return `${r.title}, ${[...new Set([r.settings.from, r.settings.to].map((d) => String(d).slice(0, 4)))].join(' to ')}`;
  return r.title;
}

export const RELIEF_NAMES = { hillshade: 'Hillshade', slope: 'Slope map' };
export const TREES_NAME = 'Tree heights';

/** What a layer is called in a list. */
export function layerName(l: s.Layer): string {
  const name = `${l.kind === 'result' ? nameOf(l.result) : l.kind === 'picture' ? l.view.name : l.kind === 'trees' ? TREES_NAME : RELIEF_NAMES[l.shows]}${l.nth ? ` (${l.nth})` : ''}`;
  return l.copy ? `${name}, copy${l.copy > 1 ? ` ${l.copy}` : ''}` : name;
}

/** Numbers a layer after others that would have the same name. */
export function numbered<L extends s.Layer>(l: L): L {
  const same = s.layers.peek().filter((o) => o.id !== l.id && layerName({ ...o, copy: 0 }) === layerName({ ...l, copy: 0 }));
  return { ...l, copy: same.length ? Math.max(...same.map((o) => o.copy)) + 1 : 0 };
}

/** How a layer joins what lies below, where that is not simply on top at full strength. */
export function sayBlend(l: s.Layer): string {
  return [l.blend === 'normal' ? null : blending(l.blend).name.toLowerCase(), l.opacity < 1 ? `${Math.round(l.opacity * 100)}% strength` : null].filter(Boolean).join(', ');
}

export const lowerFirst = (t: string): string => t.charAt(0).toLowerCase() + t.slice(1);

/** Whether two results show the same thing. The settings alone do not say so, because the bands, the cloud or the study area can have changed since. */
function same(a: AnalysisResult, b: AnalysisResult): boolean {
  if (nameOf(a) !== nameOf(b)) return false;
  const [x, y] = [a, b].map((r) => r.values ?? r.labels ?? r.rgb?.[0]);
  return x === y || (x?.length === y?.length && x!.every((v, i) => v === y![i] || (v !== v && y![i] !== y![i])));
}

/** Whether a layer hides, colours or replaces what lies below. A hillshade or slope map usually only shades it, and trees leave open ground as it is. */
const fills = (l: s.Layer): boolean => l.kind !== 'trees' && (l.kind !== 'relief' || (l.blend === 'normal' && l.opacity === 1));

/** Whether nothing at all can be seen through a layer. Strongest places, single classes and outlines leave the rest open. */
export function hides(l: s.Layer): boolean {
  if (l.blend !== 'normal' || l.opacity < 1) return false;
  if (!s.isResult(l)) return l.kind !== 'trees';
  return l.result.kind === 'score' ? l.topShare >= 1 : (l.result.kind === 'classes' && !l.result.dim && l.onlyClass === null && (!l.result.plain || l.showPlain)) || l.result.kind === 'colour';
}

/** The layers on the map that lie over this one and leave nothing of it to see. A split screen can show them side by side, so there it is not said. */
export function hiddenBy(l: s.Layer): s.Layer[] {
  if (s.split.value || !isOn(l)) return [];
  const all = s.layers.value;
  return all.slice(0, all.indexOf(l)).filter((x) => isOn(x) && hides(x));
}

/** The layers of one side that can be seen, down to the first that hides everything below it. */
export function inSight(layers: s.Layer[]): s.Layer[] {
  const last = layers.findIndex(hides);
  return last < 0 ? layers : layers.slice(0, last + 1);
}

/** Makes everything that hides a layer half see-through. */
export function letShow(l: s.Layer): void {
  const over = hiddenBy(l).map((x) => x.id);
  s.layers.value = s.layers.value.map((x) => (over.includes(x.id) ? { ...x, opacity: 0.5 } : x));
}

/** What would stand in the way of something new. A faint copy of the picture belongs to the picture. */
export const inTheWay = (l: s.Layer): boolean => l.shown && (s.isResult(l) || s.covers(l));

// ---------- What a model gets to see ----------

/** Methods whose model looks at the map as a picture. The others work with the numbers in the bands. */
export const looksAtMap = (id: MethodId): boolean => id === 'outline' || id === 'alike' || id === 'named';

/** Whether a layer is a picture of the ground in its own right. Outlines, places, shapes, classes and lit-up spots are answers drawn on top of one. */
export const readable = (l: s.Layer): boolean => !s.isResult(l) || ((l.result.kind === 'score' || l.result.kind === 'colour') && l.result.method !== 'alike' && l.topShare >= 1);

/** The layers that belong to the picture a model gets to see, the first on top. They are those on the map, whichever side of a split screen they are on. */
export const readNow = computed((): s.Layer[] => {
  const { left, right } = s.sidesNow.value;
  const late = s.step.value === 'analyse' || s.step.value === 'save';
  const all = s.split.value ? left === 'results' || right === 'results' : !late || s.showing.value === 'result';
  return s.layers.value.filter((l) => l.shown && readable(l) && (all || !(s.isResult(l) || s.covers(l))));
});

/** Whether the user has laid several over each other. What a model found lies over what it looked at by itself, so those two are not a stack yet. */
function isStacked(on: s.Layer[]): boolean {
  if (!on.some((l) => s.isResult(l) && looksAtMap(l.result.method))) return on.length > 1;
  const pictures = on.filter(readable).length;
  return Math.max(pictures, on.length - pictures) > 1;
}

/**
 * Lays a new result on top. It is shown by itself, because it would otherwise hide or colour what lies below, unless
 * the user has already laid several over each other. What a model looked at stays under what it made of it. What Highlight makes is quick to make and often one of many tries,
 * so it only waits there until the user keeps it or tries something else.
 */
export function addLayer(r: AnalysisResult): void {
  s.madeRoom.value = [];
  const trial = r.method === 'highlight';
  const results = s.results.peek();
  const last = results.find((l) => l.trial);
  const kept = trial ? (results.find((l) => l.id === s.layerId.peek() && !l.trial && same(l.result, r)) ?? results.find((l) => !l.trial && same(l.result, r))) : undefined;
  if (kept) {
    return batch(() => {
      s.layers.value = s.layers.peek().filter((l) => l !== last);
      openLayer(kept.id);
    });
  }
  const all = s.layers.peek();
  // A copy was made to be kept, so a new run leaves it alone.
  const old = trial ? last : results.find((l) => !l.copy && keyOf(l.result) === keyOf(r));
  const stacked = isStacked(all.filter(inTheWay));
  // The same again is what the user has already, with the names and colours they gave it.
  if (old && !trial && !buildsOn(r) && same(old.result, r)) return openLayer(old.id, !stacked);
  const look = stacked && old ? { opacity: old.opacity, blend: old.blend } : { opacity: 1, blend: 'normal' as const };
  const fresh: s.ResultLayer = { kind: 'result', id: old?.id ?? s.newId(), result: r, trial, shown: true, ...look, copy: 0, onlyClass: null, topShare: 1, showUnreliable: true, showPlain: false, spots: [] };
  // A map that is brought up to date keeps the pixel size that the user gave it.
  if (!trial && old?.pixels) fresh.pixels = old.pixels;
  if (!trial && !old) fresh.nth = nthOf(fresh);
  const looked = looksAtMap(r.method) ? readNow.peek() : [];
  const rest = all.filter((l) => l !== old).map((l) => (stacked || !inTheWay(l) || looked.includes(l) ? l : { ...l, shown: false }));
  // In a stack, a result that is worked out again stays where the user put it.
  const at = stacked && old?.shown ? all.indexOf(old) : 0;
  batch(() => {
    const list = [...rest.slice(0, at), fresh, ...rest.slice(at)];
    s.layers.value = withRoom([...list], fresh);
    s.madeRoom.value = list.filter((l) => !s.layers.value.includes(l)).map(layerName);
    s.layerId.value = fresh.id;
    s.aside.value = [];
    const { left, right } = s.sides.peek();
    if (left !== 'results' && right !== 'results' && left !== `layer ${fresh.id}`) s.sides.value = withResults({ left, right });
  });
}

/** A number for a layer that would otherwise have the name of another one. */
function nthOf(l: s.Layer): number | undefined {
  const name = layerName({ ...l, nth: undefined });
  const others = s.layers.peek().filter((x) => x.id !== l.id && !x.copy && !isTrial(x) && layerName({ ...x, nth: undefined }) === name);
  return others.length ? Math.max(...others.map((x) => x.nth ?? 1)) + 1 : undefined;
}

export const isTrial = (l: s.Layer): boolean => s.isResult(l) && l.trial;

/** The window opens the first time, so that the user sees where a layer went. Someone who closed it has seen it. */
export const showWhere = (): void => void (s.layersOpen.value ??= true);

/** Keeps what the user is trying out. From then on it only changes when the user changes it. */
export function keepLayer(id: number): void {
  const l = s.results.peek().find((x) => x.id === id);
  if (!l?.trial || isFull()) return;
  const style = s.styleOf(l);
  const kept: s.ResultLayer = { ...l, trial: false, nth: nthOf(l) };
  batch(() => {
    s.layers.value = s.layers.peek().map((x) => (x === l ? kept : x));
    if (style) s.layerStyles.value = { ...s.layerStyles.peek(), [s.styleName(kept)]: style };
    showWhere();
  });
}

/** Lays a finished result on top of what is on the map, and keeps it. */
export function addKept(r: AnalysisResult): void {
  const there = s.results.peek().find((l) => !l.copy && same(l.result, r));
  if (!there && isFull()) return;
  const made: s.ResultLayer = there ?? { kind: 'result', id: s.newId(), result: r, trial: true, shown: true, opacity: 1, blend: 'normal', copy: 0, onlyClass: null, topShare: 1, showUnreliable: true, showPlain: false, spots: [] };
  batch(() => {
    putOnTop(made);
    keepLayer(made.id);
    // The panel follows only where it is about the same thing.
    if (s.openMethod.peek() === r.method) s.layerId.value = made.id;
  });
}

const sameView = (a: View, b: View): boolean => (['bands', 'pair', 'measure', 'looks', 'style'] as const).every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));

/** The layer that shows the picture just as it is on the map now, if the user kept it. With other pixels it no longer does. */
export function keptView(view: View): s.PictureLayer | undefined {
  return s.layers.value.find((l): l is s.PictureLayer => l.kind === 'picture' && !l.copy && !l.pixels && sameView(l.view, view) && l.clip === s.clip.value && l.brightness === s.brightness.value);
}

/** Lays a view of the picture on top of everything. The picture itself keeps the view it has. */
export function addView(view: View): void {
  const there = keptView(view);
  if (!there && isFull()) return;
  const made: s.PictureLayer = { kind: 'picture', id: s.newId(), view, clip: s.clip.peek(), brightness: s.brightness.peek(), shown: true, opacity: 1, blend: 'normal', copy: 0 };
  batch(() => {
    putOnTop(there ?? { ...made, nth: nthOf(made) });
    showWhere();
  });
}

/** Everything else stays as it was, below it. */
function putOnTop(l: s.Layer): void {
  s.layers.value = [{ ...l, shown: true }, ...s.layers.peek().filter((x) => x.id !== l.id)];
  revealLayer(l.id);
}

/** Lets go of the lowest results when there are too many, but never of the new one, of work done by hand or of what the user chose to keep. */
function withRoom(list: s.Layer[], fresh: s.Layer): s.Layer[] {
  while (list.filter((l) => !isTrial(l)).length > MOST_LAYERS) {
    const last = list.findLastIndex((l) => l !== fresh && s.isResult(l) && !chosen(l));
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

/** Whether the user put it there, and not a run of a method. */
const chosen = (l: s.ResultLayer): boolean => l.copy > 0 || l.result.method === 'highlight' || madeByHand(l);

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
export const isFull = (): boolean => s.layers.value.filter((l) => !isTrial(l)).length >= MOST_LAYERS;

/** Copies a layer. The copy lies right above it with the same look, and can then be changed by itself. */
export function copyLayer(id: number): void {
  const all = s.layers.peek();
  const at = all.findIndex((l) => l.id === id);
  if (at < 0 || isFull()) return;
  const from = all[at];
  const same = (l: s.Layer): boolean => layerName({ ...l, copy: 0 }) === layerName({ ...from, copy: 0 });
  const copy: s.Layer = { ...from, id: s.newId(), shown: true, nth: undefined, copy: Math.max(...all.filter(same).map((l) => l.copy)) + 1 };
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

/** Makes sure that a layer can be seen. While only the picture is showing, the layer comes alone. */
export function revealLayer(id: number): void {
  if (s.onMap.value.includes(id)) return;
  batch(() => {
    const { left, right } = s.sidesNow.value;
    const alone = s.divider.value === null && s.showing.value !== 'result';
    if (s.divider.value === null) s.showing.value = 'result';
    else if (left !== 'results' && right !== 'results') s.sides.value = s.results.value.length ? withResults({ left, right }) : { left, right: `layer ${id}` };
    s.layers.value = s.layers.value.map((l) => (l.id === id ? { ...l, shown: true } : alone && inTheWay(l) ? { ...l, shown: false } : l));
  });
}

/** Whether the eye beside a layer is open. Relief, trees and faint copies of the picture show whenever the picture does. */
export const isOn = (l: s.Layer): boolean => (s.isResult(l) || s.covers(l) ? s.onMap.value.includes(l.id) : l.shown);

/** Puts a layer on the map or takes it off. */
export function toggleLayer(id: number): void {
  const l = s.layers.value.find((x) => x.id === id);
  if (!l) return;
  if (!isOn(l)) return s.isResult(l) || s.covers(l) ? revealLayer(id) : s.changeLayer(id, { shown: true });
  batch(() => {
    const { left, right } = s.sidesNow.value;
    const off = (x: s.Side): s.Side => (x === `layer ${id}` ? 'results' : x);
    s.sides.value = { left: off(left), right: off(right) };
    s.changeLayer(id, { shown: false });
  });
}

/** Takes every layer off the map that would hide another one, and remembers them, so that a stack is not lost by looking at one part of it. */
function setAside(but: number | null): void {
  const on = s.layers.value.filter((l) => fills(l) && isOn(l)).map((l) => l.id);
  // Going from one to the next keeps what was there before the first of them.
  if (on.length > 1 || but === null) s.aside.value = on;
  s.layers.value = s.layers.value.map((l) => (l.id === but ? { ...l, shown: true } : fills(l) && l.shown ? { ...l, shown: false } : l));
}

/** Shows one layer by itself. A hillshade or slope map stays, because it only shades the ground. */
export function showAlone(id: number): void {
  batch(() => {
    setAside(id);
    revealLayer(id);
  });
}

/** Shows the picture without anything that hides it. */
export function showPicture(): void {
  batch(() => setAside(null));
}

/** What waits off the map since the user asked for one layer by itself. */
export const waiting = (): s.Layer[] => s.layers.value.filter((l) => s.aside.value.includes(l.id) && !isOn(l));

/** Whether the picture can be seen, with nothing over it but shade. */
export const pictureAlone = (): boolean => !s.layers.value.some((l) => fills(l) && isOn(l));

/** Puts them back over and under it. */
export function bringBack(): void {
  const ids = waiting().map((l) => l.id);
  batch(() => {
    s.layers.value = s.layers.value.map((l) => (ids.includes(l.id) ? { ...l, shown: true } : l));
    if (ids.length) revealLayer(ids[0]);
    s.aside.value = [];
  });
}

let known = new Set<number>();
// Someone who adds a layer wants to set how it looks, so its settings open and those of the one before close.
effect(() => {
  const ids = s.layers.value.map((l) => l.id);
  const fresh = ids.filter((id) => !known.has(id));
  known = new Set(ids);
  if (fresh.length !== 1) return;
  untracked(() =>
    batch(() => {
      s.layerLook.value = fresh[0];
      if (s.removed.value) s.removed.value = null;
    }),
  );
});

/** What the user last did to the look of the picture, by picture. */
let looked: { scene: unknown; look: string } | null = null;
// A layer that covers the picture would hide any change to it, and the controls would seem to do nothing.
effect(() => {
  const now = { scene: s.scene.value, look: JSON.stringify([s.view.value, s.clip.value, s.brightness.value]) };
  const before = looked;
  looked = now;
  if (!before || before.scene !== now.scene || before.look === now.look) return;
  untracked(() => {
    if (!s.split.value && !s.results.value.some(isOn) && s.layers.value.some((l) => s.covers(l) && isOn(l))) showPicture();
  });
});

/** Brings the results back to the map. If all of them are off, the one being worked on comes on. */
export function showResults(): void {
  batch(() => {
    s.showing.value = 'result';
    if (!s.layers.value.some(inTheWay)) s.changeLayer(s.layerId.value ?? s.results.value[0]?.id ?? null, { shown: true });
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

/** Makes a result the one being worked on, opens its card and shows it, by itself unless the user is looking at several. */
export function openLayer(id: number, alone = true): void {
  const l = s.results.value.find((x) => x.id === id);
  if (!l) return;
  batch(() => {
    s.layerId.value = id;
    if (s.step.value === 'analyse') {
      s.openMethod.value = l.result.method;
      s.methodFace.value = 'result';
      s.mapMode.value = 'none';
    }
    if (alone) showAlone(id);
    else revealLayer(id);
  });
}

export function removeLayer(id: number): void {
  batch(() => {
    const all = s.results.value;
    const at = all.findIndex((l) => l.id === id);
    const next = all.filter((l) => l.id !== id);
    s.madeRoom.value = [];
    const active = s.layerId.value === id;
    const place = s.layers.value.findIndex((l) => l.id === id);
    if (place < 0) return;
    s.removed.value = { layer: s.layers.value[place], at: place, active, face: s.methodFace.value };
    s.layers.value = s.layers.value.filter((l) => l.id !== id);
    if (!active) return;
    const heir = next[Math.min(at, next.length - 1)] ?? null;
    s.layerId.value = heir?.id ?? null;
    // Its card would be about something that is gone, so the settings that it was made with take its place.
    if (s.methodFace.value === 'result' && s.step.value === 'analyse') s.methodFace.value = 'explain';
  });
}

/** Puts what was taken off the list last back where it was. */
export function putBack(): void {
  const was = s.removed.value;
  if (!was) return;
  batch(() => {
    s.removed.value = null;
    const list = [...s.layers.value];
    list.splice(was.at, 0, was.layer);
    s.layers.value = list;
    if (!was.active) return;
    s.layerId.value = was.layer.id;
    if (s.step.value === 'analyse' && s.isResult(was.layer) && s.openMethod.value === was.layer.result.method) s.methodFace.value = was.face;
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
  } else if (!s.results.value.length && left === 'picture' && right.startsWith('view ')) {
    // A view that lies over the picture is what the user would compare it with.
    const top = s.layers.value.find((l) => l.shown && s.covers(l));
    if (top) s.sides.value = { left, right: `layer ${top.id}` };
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
