import { batch, computed } from '@preact/signals';
import { showResult, whileBusy } from './actions';
import { wantedInside } from './alike';
import { sayWhen } from './core/describe';
import { pixelSizeM } from './core/geo';
import { askExamples, askWord, boxInPart, cutBy, gather, MOST_BOXES, partsOf, pieceOf, USUALLY_SURE, type Asked, type Seen } from './core/named';
import { frameAround, holds, measure, toPolygons, type Frame, type PixelBox } from './core/outline';
import { PlainError } from './core/raster';
import type { Mark } from './core/samples';
import type { AnalysisResult, FoundFeature, Naming, Scene } from './core/types';
import { plainWords } from './core/words';
import { boxInPixels, cut } from './outlining';
import { picture } from './asShown';
import { capital } from './sources/local';
import * as s from './state';
import { isImitation } from './worker/graphics';
import { forgetReader, Namer, readerIsHere } from './worker/namer';

/** The Find by name method: a word or a boxed example goes to the model, and everything that matches it comes back with its outline. */

/** More parts than this would keep even a fast card busy for a long time. */
export const MOST_PARTS = 64;

/** Asks the browser once what graphics card it offers, and whether the model is here from an earlier visit. */
export async function askAboutCard(): Promise<void> {
  if (s.card.value) return;
  const [found, here] = await Promise.all([cardHere(), readerIsHere()]);
  batch(() => {
    s.card.value = found;
    s.modelHere.value = here;
  });
}

async function cardHere(): Promise<NonNullable<typeof s.card.value>> {
  if (!navigator.gpu || !('Suspending' in WebAssembly)) return { missing: 'browser' };
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
  if (!adapter || isImitation(adapter.info)) return { missing: 'card' };
  const { vendor, architecture, description } = adapter.info;
  return { name: description || [vendor === 'amd' || vendor === 'nvidia' ? vendor.toUpperCase() : vendor.replace(/^./, (c) => c.toUpperCase()), architecture].filter(Boolean).join(' '), builtIn: builtIn(vendor, architecture) };
}

/** Graphics that are part of the processor. Intel's separate cards go by the names xe-hpg, xe2-hpg and the like. */
const builtIn = (vendor: string, architecture: string): boolean => vendor === 'intel' && !/hpg/.test(architecture);

export async function forgetModel(): Promise<void> {
  stopNamer();
  await forgetReader();
  s.modelHere.value = false;
}

let namer: Namer | null = null;
let starting: Namer | null = null;

async function ready(report: (p: number | null, label: string) => void): Promise<Namer> {
  if (namer) return namer;
  const next = (starting = new Namer());
  try {
    await next.load(report);
    return (namer = next);
  } catch (e) {
    next.stop();
    throw e;
  } finally {
    if (starting === next) starting = null;
  }
}

/** Frees the memory the model takes, on the card too. The next use starts it again from the browser's own copy. */
export function stopNamer(): void {
  starting?.stop();
  namer?.stop();
  starting = namer = null;
}

type Example = ReturnType<typeof wantedInside>[number];
const boxOf = (e: Example): PixelBox => ({ left: e.left, top: e.top, right: e.left + e.width, bottom: e.top + e.height });

/** What the next run would look at and what it would go by. */
export const nextNaming = computed((): { parts: Frame[]; side: number; word: string | null; examples: Example[] } | { missing: 'word' | 'example' | 'view' } => {
  const scene = s.scene.value;
  if (!scene) return { missing: 'view' };
  const word = s.askBy.value === 'word' ? plainWords(s.askWord.value) : null;
  if (word === '') return { missing: 'word' };
  const examples = word === null ? wantedInside(scene).slice(0, MOST_BOXES) : [];
  if (word === null && !examples.length) return { missing: 'example' };
  const { width, height } = scene.grid;
  const seen = s.onScreen.value && boxInPixels(scene.grid, s.onScreen.value);
  if (!seen) return { missing: 'view' };
  const view = frameAround(scene.grid, seen);
  const side = Math.max(view.width, view.height);
  const parts = s.lookWhere.value === 'screen' ? [view] : partsOf({ left: 0, top: 0, width, height }, side);
  return { parts, side, word, examples };
});

/** Seconds a run is likely to take, once this computer has read a part before. */
export const likelySeconds = (parts: number): number | null => s.lookingPace.value && 3 + parts * s.lookingPace.value;

/** Has the model learn from the boxed examples. Each is read with the ground around it, at the scale of the search. */
async function askWithBoxes(scene: Scene, words: Asked, examples: Example[], parts: Frame[], side: number, show: (f: Frame, boxes: [number, number, number, number][]) => Promise<Float32Array>): Promise<Asked> {
  const sets: Float32Array[] = [];
  let left = examples;
  while (left.length) {
    const first = boxOf(left[0]);
    const count = (f: Frame): number => left.filter((e) => holds(f, boxOf(e))).length;
    const known = parts.filter((f) => holds(f, first)).sort((a, b) => count(b) - count(a))[0];
    const home = known ?? frameAround(scene.grid, first, Math.max(1.5, side / Math.max(first.right - first.left, first.bottom - first.top)));
    const here = left.filter((e) => e === left[0] || holds(home, boxOf(e)));
    sets.push(await show(home, here.map((e) => boxInPart(boxOf(e), home))));
    left = left.filter((e) => !here.includes(e));
  }
  return askExamples(words, sets);
}

/** The word that goes with a boxed example. It stands for "whatever is in the box", and the model learned it as such. */
const ANYTHING = 'visual';

export function runNamed(): Promise<void> {
  const scene = s.scene.value!;
  const next = nextNaming.value;
  if ('missing' in next || !s.card.value || 'missing' in s.card.value) return Promise.resolve();
  const { side, word, examples } = next;
  const p = picture(scene);
  const outside = s.outside.value;
  const { width } = scene.grid;
  const usable = (i: number): boolean => p.rgba[i * 4 + 3] > 0 && !outside?.[i];
  const parts = next.parts.filter((f) => holdsAny(f, width, usable));
  const card = s.card.value.name;
  s.mapMode.value = 'none';
  return whileBusy(
    'Finding by name',
    async (signal, report) => {
      signal.addEventListener('abort', stopNamer);
      try {
        if (!parts.length) throw new PlainError('There is no picture in the part you chose. Move the map, or search the whole image.');
        const model = await ready(report).catch(async (e) => {
          if (signal.aborted) throw e;
          console.error(e);
          const here = await readerIsHere();
          throw new PlainError(here ? 'The model would not start on this graphics card. Close other programs and tabs that use the card, and try again. If that does not help, Find alike needs far less.' : 'The model could not be fetched. Check that you are online, and try again.', { cause: e });
        });
        s.modelHere.value = await readerIsHere();
        const keyOf = (f: Frame): string => [p.key, f.left, f.top, f.width, f.height].join('|');
        const cutOut = (f: Frame) => () => cut(p.rgba, f, width);
        try {
          report(null, 'Reading what you asked for');
          const words = askWord(await model.word(word ?? ANYTHING, report));
          const asked = word === null ? await askWithBoxes(scene, words, examples, parts, side, (f, boxes) => model.show(keyOf(f), f, cutOut(f), boxes)) : words;
          const seen: Seen[] = [];
          let spent = 0;
          let read = 0;
          let presence = 0;
          for (const [i, f] of parts.entries()) {
            const pace = read ? spent / read : s.lookingPace.value;
            report(parts.length > 1 ? i / parts.length : null, `Looking at ${parts.length > 1 ? `part ${i + 1} of ${parts.length}` : 'this part'}${pace ? `, about ${Math.max(1, Math.ceil(pace * (parts.length - i)))} s left` : ''}`);
            const fresh = !model.holds(keyOf(f));
            const began = performance.now();
            const answer = await model.find(keyOf(f), f, cutOut(f), asked);
            if (fresh) {
              spent += (performance.now() - began) / 1000;
              read++;
            }
            presence = Math.max(presence, answer.presence);
            for (const m of answer.matches) {
              const piece = pieceOf(m, f, scene.grid, usable);
              if (piece) seen.push({ piece, sure: m.sure, cut: cutBy(piece, f, scene.grid) });
            }
          }
          if (read) s.lookingPace.value = spent / read;
          const all = gather(seen).map(({ piece, sure }, i): FoundFeature => {
            const { cut: runsOff, ...size } = measure(piece, scene.grid);
            return { id: i + 1, name: capital(word ?? 'like the example'), piece, size, cut: runsOff, sure };
          });
          const px = pixelSizeM(scene.grid);
          showResult(
            resultOf({ word, all, parts, least: USUALLY_SURE, gone: [] }, {
              grid: scene.grid,
              settings: {
                asked_for: word ?? `${examples.length} boxed example${examples.length === 1 ? '' : 's'}`,
                searched: s.lookWhere.value === 'screen' ? 'what was on the screen' : 'whole image',
                parts: parts.length,
                side_of_a_part_m: Math.round(side * Math.sqrt(px.x * px.y)),
                picture: `${p.view}, ${sayWhen(scene)}`,
                model: 'SAM 3 (Meta, 2025), weights in 4 and 8 bits',
                graphics_card: card,
              },
              figures: { presence: Number(presence.toFixed(4)) },
            }),
          );
        } catch (e) {
          if (signal.aborted || e instanceof PlainError) throw e;
          console.error(e);
          stopNamer();
          throw new PlainError('The graphics card stopped during the work, most likely because it ran out of memory. Close other programs and tabs that use the card, and try again. If that does not help, Find alike needs far less.', { cause: e });
        }
      } finally {
        signal.removeEventListener('abort', stopNamer);
      }
    },
    () => void runNamed(),
  );
}

function holdsAny(f: Frame, width: number, usable: (i: number) => boolean): boolean {
  for (let y = f.top; y < f.top + f.height; y++) for (let x = f.left; x < f.left + f.width; x++) if (usable(y * width + x)) return true;
  return false;
}

export const shownOf = (n: Naming): FoundFeature[] => n.all.filter((f) => f.sure >= n.least && !n.gone.includes(f.id));

function resultOf(naming: Naming, base: Pick<AnalysisResult, 'grid' | 'settings' | 'figures' | 'inside'>): AnalysisResult {
  const list = shownOf(naming);
  const { word } = naming;
  return {
    ...base,
    method: 'named',
    title: word === null ? 'Places like your example' : `Places the model calls “${word}”`,
    technical: 'Segment Anything 3 (SAM 3)',
    kind: 'outlines',
    outlines: { list, active: null },
    naming,
    meaning: [`${list.length} place${list.length === 1 ? '' : 's'} marked, each with its outline. The model was asked for ${word === null ? 'whatever looks like the boxed example' : `“${word}”`}.`],
    checks: [
      'The model goes by looks and by how people use a word in captions. It knows nothing about the age of a place or who made it.',
      'A place that is not marked may still be there. Try another word, a boxed example or a closer view before you say that there is none.',
      'How sure it is only ranks the places within one search. It is not a chance of being right.',
      'Before you report a find, look at it on another date and in another view, and check it against maps and records.',
    ],
    figures: {
      ...base.figures,
      least_sureness_shown: naming.least,
      taken_off_by_you: naming.gone.length,
      places: list.map((f, i) => ({ number: i + 1, name: f.name, sureness: Number(f.sure.toFixed(3)), area_m2: Math.round(f.size.areaM2), length_m: Math.round(f.size.length), width_m: Math.round(f.size.width), runs_off_image: f.cut })),
    },
  };
}

function change(next: Partial<Naming>): void {
  const l = s.layer.value;
  const naming = l?.result.naming;
  if (!l || !naming) return;
  s.changeLayer(l.id, { result: resultOf({ ...naming, ...next }, l.result) });
}

export const setLeast = (least: number): void => change({ least });
export const takeOff = (id: number): void => change({ gone: [...s.layer.value!.result.naming!.gone, id] });
export const bringBack = (): void => change({ gone: [] });

/** The places on the map as outlines for other map programs. */
export function foundAreas(): Mark[] {
  const r = s.result.value!;
  const metres = (v: number): number => Math.round(v * 10) / 10;
  const group = r.naming!.word ?? 'Like the example';
  return shownOf(r.naming!).map((f, i) => {
    const polygons = toPolygons(f.piece, r.grid);
    return {
      name: `${group} ${i + 1}`,
      group,
      color: '#d9620f',
      properties: { number: i + 1, name: `${group} ${i + 1}`, asked_for: String(r.settings.asked_for), sureness: Number(f.sure.toFixed(3)), area_m2: metres(f.size.areaM2), length_m: metres(f.size.length), width_m: metres(f.size.width), runs_off_image: String(f.cut), picture: String(r.settings.picture), method: 'SAM 3 in Findspot' },
      shape: polygons.length === 1 ? { type: 'Polygon', coordinates: polygons[0] } : { type: 'MultiPolygon', coordinates: polygons },
    };
  });
}

/** The share of a part that the smallest example fills from side to side. */
export function exampleShare(): number | null {
  const next = nextNaming.value;
  if ('missing' in next || !next.examples.length) return null;
  return Math.min(...next.examples.map((e) => Math.max(e.width, e.height))) / next.side;
}
