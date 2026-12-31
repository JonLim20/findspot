import { batch } from '@preact/signals';
import { sayOnMap, setArea, whileBusy, pickFile } from './actions';
import { showWhere } from './layers';
import { gridBox, sharedBox } from './core/geo';
import { PlainError } from './core/raster';
import { areasOf, boxOf, roomAround, type VectorLayer } from './core/vectors';
import { labelChoices, USUAL_LOOK, type VectorStyle } from './core/vectorStyle';
import type { LngLatBox } from './core/types';
import { readVectorFiles } from './sources/vectors';
import * as s from './state';

/** Points, lines and areas from the user's own files: opening them, showing them, and using them as the study area. */

/** Colours that stand out on fields, forest, water and bare soil, and are not used for anything else on the map. */
const COLOURS = ['#ff4fa3', '#ff9a1f', '#a06bff', '#19c3e6', '#9ad72c', '#ff6b57'];

async function isImage(file: File): Promise<boolean> {
  if (/\.(tiff?|gtiff)$/i.test(file.name)) return true;
  let b: Uint8Array;
  try {
    b = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  } catch {
    // Browsers hand over a folder as if it were a file, and then cannot read it.
    throw new PlainError(`“${file.name}” cannot be opened. If it is a folder, open it and drop the files inside.`);
  }
  return (b[0] === 0x49 && b[1] === 0x49 && (b[2] === 42 || b[2] === 43)) || (b[0] === 0x4d && b[1] === 0x4d && (b[3] === 42 || b[3] === 43));
}

/**
 * Opens whatever the user dropped or chose. Images go on to the question about their bands, and everything else is laid
 * over the map. Returns the part of the world to show, if the map should move there.
 */
export async function openFiles(files: File[]): Promise<LngLatBox | null> {
  if (!files.length) return null;
  if (s.busy.value) {
    sayOnMap('One moment. Drop it again when this is done');
    return null;
  }
  let image: File | null = null;
  let goTo: LngLatBox | null = null;
  await whileBusy(files.length === 1 ? 'Opening your file' : 'Opening your files', async (signal, report) => {
    report(null, 'Reading it on your computer');
    const kinds = await Promise.all(files.map(isImage));
    image = files.find((_, i) => kinds[i]) ?? null;
    const others = files.filter((_, i) => !kinds[i]);
    if (!others.length) return;
    const { layers, failed } = await readVectorFiles(others);
    if (signal.aborted) return;
    if (!layers.length) {
      // What lies beside an image, such as a file of statistics, is no reason to complain.
      if (image) return;
      s.problem.value = { message: failed.join(' ') || 'There is nothing in these files that Findspot can show.' };
      return;
    }
    goTo = add(layers);
    if (failed.length) s.problem.value = { message: failed.join(' ') };
  });
  if (image) await pickFile(image);
  return goTo;
}

/** Lays files, or what Findspot made of a map, over everything else. A layer can bring its own colour. */
export function add(layers: (VectorLayer & { color?: string })[]): LngLatBox | null {
  const all = [...s.ownLayers.value];
  for (const l of layers) {
    // The same file again is a newer version of it.
    const old = all.findIndex((x) => x.name === l.name && x.format === l.format);
    if (old >= 0) all[old] = { ...all[old], ...l, labels: labelChoices(l).includes(all[old].labels) ? all[old].labels : 'none', shown: true };
    else all.push({ ...l, ...USUAL_LOOK, id: s.newId(), color: l.color ?? COLOURS.find((c) => !all.some((x) => x.color === c)) ?? COLOURS[all.length % COLOURS.length], shown: true });
  }
  const box = boxOfBoxes(layers.map((l) => l.box));
  const grid = s.scene.value?.grid;
  const near = grid && sharedBox(box, gridBox(grid));
  batch(() => {
    s.ownLayers.value = all;
    showWhere();
  });
  if (!grid) return box;
  if (!near) sayOnMap('This lies outside your image. Click its name to go there');
  return null;
}

const boxOfBoxes = (boxes: LngLatBox[]): LngLatBox => [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];

export function changeOwn(id: number, part: Partial<VectorStyle & Pick<s.OwnLayer, 'shown'>>): void {
  s.ownLayers.value = s.ownLayers.value.map((l) => (l.id === id ? { ...l, ...part } : l));
}

/** Takes a file off the map. A study area made from it stays, because it is the user's choice of where to look. */
export function removeOwn(id: number): void {
  s.ownLayers.value = s.ownLayers.value.filter((l) => l.id !== id);
}

/** The features that enclose an area, by their place in the layer. */
export const enclosing = (l: VectorLayer): { index: number; name: string }[] => {
  let n = 0;
  return l.features.flatMap((f, index) => (areasOf(f.shape).length ? [{ index, name: f.name || `Area ${++n}` }] : []));
};

/** A study area from everything in a layer, or from one feature of it. */
export function studyFrom(l: s.OwnLayer, feature: number | null): s.StudyArea {
  const shapes = (feature === null ? l.features : [l.features[feature]]).map((f) => f.shape);
  const closed = shapes.filter((x) => areasOf(x).length);
  const one = feature === null ? null : enclosing(l).find((e) => e.index === feature)?.name;
  return { name: one ?? l.name, layer: l.id, feature, box: roomAround(boxOf(closed.length ? closed : shapes)), areas: closed.flatMap(areasOf) };
}

/** Whether an image is being worked on, so that a new study area changes where the methods look and not which image to find. */
export const working = (): boolean => s.scene.value !== null && !['place', 'image'].includes(s.step.value);

/** Why this cannot be the study area now, or null when it can. */
export function whyNot(study: s.StudyArea): string | null {
  if (!working()) return null;
  return sharedBox(study.box, gridBox(s.scene.value!.grid)) ? null : 'This lies outside the open image. Go to Place to use it there and find another image.';
}

/** Makes an outline the study area. Before an image is open it says what to look for, and after that where the methods look. */
export function setStudy(study: s.StudyArea): void {
  s.stayInside.value = true;
  if (!working()) return setArea(study.box, study.name, study);
  s.studyArea.value = study;
  const fit = s.studyFit.value;
  sayOnMap(!fit ? 'None of it lies on your image' : fit.enough ? `The methods now stay inside “${study.name}”` : `“${study.name}” is too small on this image to analyse alone`);
}

/** Drops the outline and keeps the box around it. */
export function dropStudy(): void {
  s.studyArea.value = null;
}
