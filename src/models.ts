import { batch, computed } from '@preact/signals';
import { freeColour, learnedOn, MIN_EXAMPLES, MOST_CLASSES, sayOnMap, suitsHere, taughtClasses, usesAsItIs } from './actions';
import { readModel, type SavedModel, type TaughtModel } from './core/model';
import { PlainError } from './core/raster';
import { readSpectra, spectraProblem } from './core/spectra';
import type { AnalysisResult, MethodId } from './core/types';
import * as s from './state';

/** What was learned on another image: opening it from a file, putting it away, and making the file to save. */

export const MODEL_FILES = '.onnx';
export const SPECTRA_FILES = '.csv,.txt';
/** Far more than any file that Findspot makes. */
const MOST_BYTES = 200e6;

async function attempt<T>(work: () => Promise<T>): Promise<T | null> {
  try {
    s.problem.value = null;
    return await work();
  } catch (e) {
    if (!(e instanceof PlainError)) console.error(e);
    s.problem.value = { message: e instanceof PlainError ? e.message : 'This file could not be read.' };
    return null;
  }
}

/** Puts a file of something Findspot learned to use, and returns the method that it belongs to. */
export const openModel = (file: File): Promise<MethodId | null> =>
  attempt(async () => {
    if (file.size > MOST_BYTES) throw new PlainError('This file is too large to be a trained model from Findspot.');
    const model = readModel(new Uint8Array(await file.arrayBuffer()));
    if (model.method === 'teach') takeUp(model, file.name);
    else s.sorted.value = { name: file.name, model };
    return model.method;
  });

const plain = (name: string): string => name.trim().toLowerCase();

/** Gives every class of the model its place in Teach. Classes with the same name are one. */
function takeUp(model: TaughtModel, name: string): void {
  const classes = withoutTrained();
  const ids: number[] = [];
  for (const c of model.classes) {
    let own = classes.find((x) => plain(x.name) === plain(c.name) && !ids.includes(x.id));
    if (!own) {
      if (classes.length >= MOST_CLASSES) throw new PlainError(`With your own classes, this model would make more than Findspot can keep apart, which is ${MOST_CLASSES}. Remove some of yours first.`);
      const color = freeColour(classes, c.name, c.color);
      own = { id: s.newId(), name: c.name, color, usual: color };
      classes.push(own);
    }
    ids.push(own.id);
  }
  batch(() => {
    putAwayTrained();
    s.teachClasses.value = classes;
    s.trained.value = { name, model, ids };
    s.teachBy.value = model.learnt.machine ? 'svm' : 'forest';
    if (model.learnt.trees) s.teachTrees.value = model.learnt.trees.roots.length;
    s.teachSetting.value = null;
    s.teachTexture.value = model.scale !== null;
    s.teachPrints.value = model.prints !== null;
    s.mapMode.value = 'none';
  });
}

/** The classes that stay when the trained model goes: all but those that came with it and got no examples here. */
function withoutTrained(): s.TeachClass[] {
  const came = s.trained.peek()?.ids ?? [];
  return s.teachClasses.peek().filter((c) => !came.includes(c.id) || s.examples.peek().some((e) => e.classId === c.id));
}

export function putAwayTrained(): void {
  if (!s.trained.peek()) return;
  const stay = withoutTrained();
  batch(() => {
    const gone = new Set(s.teachClasses.peek().filter((c) => !stay.includes(c)).map((c) => c.id));
    s.teachClasses.value = stay;
    // Undo must not bring them back either, unless they had examples then.
    s.exampleHistory.value = s.exampleHistory.peek().map((h) => ({ ...h, classes: h.classes.filter((c) => !gone.has(c.id) || h.examples.some((e) => e.classId === c.id)) }));
    s.trained.value = null;
    if (gone.has(s.teachActive.peek() ?? NaN)) s.mapMode.value = 'none';
  });
}

/** What a trained model will do when Teach runs, for the open image. */
export const trainedNow = computed(() => {
  const t = s.trained.value;
  const scene = s.scene.value;
  if (!t || !scene) return null;
  const { problem, notes } = suitsHere(t.model, scene);
  const saved = s.savedExamples.value;
  const count = (n: number, c: s.TeachClass): number => n + (saved.get(c.id) ?? 0);
  return { ...t, problem, notes, from: learnedOn(t.model), examples: taughtClasses(scene).reduce(count, 0), asItIs: usesAsItIs(scene) };
});

export const sortedNow = computed(() => {
  const t = s.sorted.value;
  const scene = s.scene.value;
  return t && scene ? { ...t, ...suitsHere(t.model, scene), from: learnedOn(t.model) } : null;
});

/** Why Teach cannot run yet, or null. */
export function teachMissing(): string | null {
  if (trainedNow.value?.problem) return 'Your trained model cannot be used with this image. Put it away to go on without it.';
  return taughtClasses(s.scene.value!).length < 2 ? `Ready once two classes have ${MIN_EXAMPLES} examples each.` : null;
}

// ---------- Spectra ----------

export const openSpectra = (file: File, use: 'material' | 'unmix'): Promise<boolean | null> =>
  attempt(async () => {
    if (file.size > MOST_BYTES) throw new PlainError('This file is too large to be a table of spectra.');
    const model = readSpectra(await file.text());
    batch(() => {
      s.spectra.value = { name: file.name, model, picked: 0 };
      if (use === 'unmix') s.mixFrom.value = 'file';
      else {
        s.materialFrom.value = 'file';
        s.mapMode.value = 'none';
      }
    });
    return true;
  });

/** The opened spectra, and why they cannot be used with the bands that are in use. */
export const spectraNow = (bands: Parameters<typeof spectraProblem>[1]['bands'], only?: number): { problem: string | null; materials: { name: string; values: number[] }[] } | null => {
  const f = s.spectra.value;
  if (!f) return null;
  const materials = only === undefined ? f.model.materials : [f.model.materials[only]];
  const problem = spectraProblem({ ...f.model, materials }, { bands, units: s.scene.value!.units });
  return { problem, materials: problem ? [] : materials.map((m) => ({ name: m.name, values: bands.map((b) => m.values[b.key]!) })) };
};

// ---------- Opening from anywhere ----------

/** Opens a model that was dropped on the page. Without an image it waits. */
export async function dropModel(file: File): Promise<MethodId | null> {
  const method = await openModel(file);
  if (method && !s.scene.value) sayOnMap(`Opened. It waits for you in ${method === 'teach' ? 'Teach' : 'Group'}, once an image is open`);
  return method;
}

/** What was learned for a result, with the names and colours that its classes have now. */
export function modelOf(r: AnalysisResult): SavedModel | null {
  const m = r.model;
  if (!m || !r.classes) return null;
  if (m.method === 'teach') {
    const now = (c: (typeof m.classes)[number], i: number) => r.classes!.find((x) => x.value === i + 1) ?? c;
    return { ...m, classes: m.classes.map((c, i) => ({ name: now(c, i).name, color: now(c, i).color })) };
  }
  // Groups that were joined leave gaps in the numbers.
  return { ...m, classes: r.classes.map(({ name, color }) => ({ name, color })), of: m.of.map((v) => r.classes!.findIndex((c) => c.value === v + 1)) };
}
