import { batch, effect, signal, type Signal } from '@preact/signals';
import * as s from './state';

/**
 * Results belong to the picture they were made from, so another picture takes them off the map. The picture that they
 * were made from is kept with them, and the user can go back to it as it was.
 */

const KEPT = {
  scene: s.scene,
  source: s.source,
  area: s.area,
  placeName: s.placeName,
  studyArea: s.studyArea,
  wholeBox: s.wholeBox,
  isPractice: s.isPractice,
  sensorId: s.sensorId,
  candidates: s.candidates,
  second: s.second,
  opened: s.opened,
  pixelSize: s.pixelSize,
  layers: s.layers,
  layerId: s.layerId,
  layerLook: s.layerLook,
  layerStyles: s.layerStyles,
  aside: s.aside,
  showing: s.showing,
  openMethod: s.openMethod,
  methodFace: s.methodFace,
  viewId: s.viewId,
  readyView: s.readyView,
  mix: s.mix,
  bandsLeftOut: s.bandsLeftOut,
  highlightMeasure: s.highlightMeasure,
  compareMeasure: s.compareMeasure,
  spotReadings: s.spotReadings,
};
type Kept = { [K in keyof typeof KEPT]: (typeof KEPT)[K]['value'] };
const KEYS = Object.keys(KEPT) as (keyof typeof KEPT)[];

/** Everything as it was before the change that is under way. Effects run after a change, so during one this still holds what came before it. */
let now: Kept;
effect(() => void (now = Object.fromEntries(KEYS.map((k) => [k, KEPT[k].value])) as Kept));

/** The picture that the user left with results on it. One only, because a picture takes a lot of memory. */
export const leftBehind = signal<(Kept & { lost: number }) | null>(null);

/** Called within the change that puts another picture in place: remembers the one before it if it had anything that cannot come along. */
export function rememberWhatStays(before: Kept = now): void {
  const lost = before.layers.filter((l) => !s.layers.peek().some((x) => x.id === l.id)).length;
  if (before.scene && lost) leftBehind.value = { ...before, lost };
}

/** Brings back the picture and everything that was made from it. What was made since stays with the other picture, and the way back to that is kept. */
export function goBackToResults(): void {
  const to = leftBehind.value;
  if (!to) return;
  const from = now;
  batch(() => {
    leftBehind.value = null;
    for (const k of KEYS) (KEPT[k] as Signal<unknown>).value = to[k];
    s.removed.value = null;
    rememberWhatStays(from);
  });
}

/** Lets go of it, and of the memory it takes. */
export const forgetWhatStayed = (): void => void (leftBehind.value = null);
