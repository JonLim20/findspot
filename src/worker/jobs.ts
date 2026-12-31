import { describePlaces } from '../core/alike';
import { findChange } from '../core/change';
import { fieldsFrom, type FieldTile } from '../core/fields';
import { familiarGround, joinLessons, type Labelled, type Lesson, type TrainingSet } from '../core/forest';
import type { Heights } from '../core/hillshade';
import { kmeans, sortInto, type Sorting } from '../core/kmeans';
import { matchMaterial, oddClicks, standsOut, type MatchBy, type MaterialClick } from '../core/material';
import type { Learnt } from '../core/model';
import { paintComponent, pca, type Patterns, type PcaResult } from '../core/pca';
import { printBands, printMask, type Prints } from '../core/prints';
import { resampleRows, type NewRows } from '../core/resample';
import { buildShapes, type ShapeTree } from '../core/shapes';
import { groundOnto, type Ground } from '../core/slope';
import { measureSpread } from '../core/spread';
import { cutSnippets, likeness, windowAround, SNIPPET_BANDS, type Snippets } from '../core/snippets';
import { tidyLabels, validMask } from '../core/stats';
import { assemble, COSTS, GAMMAS, judgeTrials, pairsOf, prepareSamples, type Fitted, type Setting, type TrialPlan } from '../core/svm';
import { texture } from '../core/texture';
import { findPure, unmix, type Unmixed } from '../core/unmix';
import { joinSizes, oddInImage, planOdd, reachOf as reachOfRing } from '../core/unusual';
import { polygonsOf, rowOf, writePolygons, type PolygonFormat, type RangeName } from '../core/polygons';
import { countPatches, type CutSettings, type RangeCount } from '../core/threshold';
import type { VectorFeature } from '../core/vectors';
import type { ResampleJob } from '../sources/resampled';
import type { Grid, LngLatBox } from '../core/types';
import { reachOf, type BlendInput, type BlendOutput } from './blend';
import { Cores, piecesOf, type Piece } from './cores';
import { graphicsHelper } from './graphics';
import type { ScoreInput } from './seasonRows';
import { followSeason, scoreSeason, type FollowInput, type FollowOutput, type ScoreOutput } from './seasonWork';

/** How Teach is to learn. Without a setting, the support vector machine finds its own by testing. */
export type LearnBy = { learner: 'forest'; trees: number } | { learner: 'svm'; setting: Setting | null };

/** What a specialist would report about a support vector machine. */
export interface MachineFacts {
  cost: number;
  gamma: number;
  vectors: number;
  /** Clicks it learned from, which are fewer than there are when there are very many. */
  clicks: number;
}

/** Snippets that were cut from the first bands of an image, and what to leave out of their scores, which is less than the map itself leaves out. */
export interface SnippetsToUse {
  snippets: Snippets;
  cloud: Uint8Array | null;
}

/** Work that runs away from the page so that it never freezes. */
export interface Jobs {
  group: {
    in: { bands: Float32Array[]; hide: Uint8Array | null; k: number; /** Groups found before, to sort into instead of looking for new ones. */ known?: Sorting | null; tidy: number; width: number; height: number };
    out: { labels: Uint8Array; centres: number[][]; sorting: Sorting };
  };
  pca: { in: { bands: Float32Array[]; hide: Uint8Array | null; width: number; /** Paints every component, and not only the first three. */ all?: boolean }; out: PcaResult };
  /** Paints components that were found in another image, in the amounts that they had there. */
  components: { in: { bands: Float32Array[]; hide: Uint8Array | null; known: Patterns }; out: Float32Array[] };
  teach: {
    /** The likeness to the snippets comes after the bands and the numbers of the fingerprints come last, both here and in the training set. */
    in: { bands: Float32Array[]; snippets?: SnippetsToUse | null; prints?: Prints | null; hide: Uint8Array | null; training: TrainingSet; by: LearnBy; /** What was learned before. Nothing is learned then, and the pixels are only labelled. */ known?: Learnt | null; tidy: number; width: number; height: number };
    out: { labels: Uint8Array; unlike: Uint8Array; unsure: Uint8Array; learnt: Learnt; /** Null when nothing was learned, for there was no test then. */ test: { importance: number[]; confusion: number[][]; machine?: MachineFacts } | null };
  };
  /** Reads field boundaries out of the tiles of a map, and joins those that lie across tiles. */
  fields: { in: { tiles: FieldTile[]; box: LngLatBox }; out: VectorFeature[] };
  /** Cuts snippets from the image, unless there are some already, and scores the pixels at these places by them, one after the other. */
  snippets: { in: { bands: Float32Array[]; hide: Uint8Array | null; known?: Snippets | null; places: Int32Array; width: number; height: number }; out: { snippets: Snippets; scores: Float32Array } };
  texture: {
    in: { bands: Float32Array[]; hide: Uint8Array | null; /** What counts as black and white, when that is known already. */ scale?: [number, number][] | null; width: number; height: number };
    out: { rough: Float32Array; even: Float32Array; scale: [number, number][] };
  };
  shapes: { in: { bands: Float32Array[]; hide: Uint8Array | null; width: number; height: number }; out: ShapeTree };
  change: {
    in: { before: Float32Array; after: Float32Array; hide: Uint8Array | null; strict: number; floor: number; removeShift: boolean; tidy: number; width: number; height: number };
    out: { difference: Float32Array; labels: Uint8Array; shift: number; threshold: number };
  };
  mosaic: { in: BlendInput; out: BlendOutput };
  score: { in: ScoreInput; out: ScoreOutput };
  follow: { in: FollowInput; out: FollowOutput };
  resample: { in: ResampleJob; out: NewRows };
  relief: { in: { grid: Grid; heights: Heights; stepped: boolean }; out: Ground };
  unusual: {
    /** Without sizes, every pixel is compared with the whole image. */
    in: { bands: Float32Array[]; hide: Uint8Array | null; sizes: number[] | null; ring: number; width: number; height: number };
    out: { values: Float32Array; best: Uint8Array | null; /** What a score of 1 stands for at each size, in the amounts by which the ground varies. */ marks: number[] };
  };
  material: {
    in: { bands: Float32Array[]; hide: Uint8Array | null; clicks: MaterialClick[]; target: number[]; by: MatchBy };
    out: { values: Float32Array; strength: number; odd: number[] };
  };
  unmix: { in: { bands: Float32Array[]; hide: Uint8Array | null; width: number; /** The pure materials, or how many to find. */ pure: number[][] | number }; out: Unmixed & { pure: number[][] } };
  /** Joins pixels of one range into patches, and counts them. */
  threshold: { in: { labels: Uint8Array; width: number; cut: CutSettings }; out: { labels: Uint8Array; counts: RangeCount[] } };
  /** Turns the patches into polygons, as a file or as features to lay over the map. */
  polygons: {
    in: { labels: Uint8Array; values: Float32Array; grid: Grid; ranges: RangeName[]; as: PolygonFormat | 'features'; /** The names of the files inside, and the title. */ stem: string; title: string };
    out: { file: Uint8Array<ArrayBuffer> | null; features: { range: number; list: VectorFeature[] }[]; count: number };
  };
  describe: { in: { all: Float32Array<ArrayBuffer>; seen: Uint8Array; cols: number; rows: number }; out: Float32Array<ArrayBuffer> };
}

export type JobName = keyof Jobs;
type Report = (p: number, label: string) => void;

/** Below about this many steps, one core is done before the others have started. */
const WORTH_SHARING = 2e7;

const slices = (bands: Float32Array[], { from, to }: Piece): Float32Array[] => bands.map((b) => b.slice(from, to));

/** What both ways of learning need. */
interface Work {
  cores: Cores;
  report: Report;
}

type Cut = (piece: Piece) => { bands: Float32Array[]; mask: Uint8Array };
type Keep = (out: Labelled, piece: Piece) => void;

interface Lessons {
  learnt: Learnt;
  importance: number[];
  confusion: number[][];
  machine?: MachineFacts;
}

/** The share of the time that goes into learning, before the first pixel is labelled. */
const LEARNING = { forest: 0.2, svm: 0.3 };

const withCores = ({ count }: Cores): string => (count > 1 ? ` with ${count} processor cores` : '');

async function askTrees({ cores, report }: Work, training: TrainingSet, trees: number): Promise<Lessons> {
  const lessons: { first: number; lesson: Lesson }[] = [];
  await cores.each('grow', training, piecesOf(trees, 5), (piece) => piece, (lesson, { from }) => lessons.push({ first: from, lesson }), { onProgress: (p) => report(p * LEARNING.forest, 'Learning from your examples') });
  const forest = joinLessons(training, lessons.sort((a, b) => a.first - b.first).map((l) => l.lesson));
  return { importance: forest.importance, confusion: forest.confusion, learnt: { trees: forest.trees, weights: forest.importance } };
}

async function askMachine({ cores, report }: Work, training: TrainingSet, fixed: Setting | null): Promise<Lessons> {
  const samples = prepareSamples(training);
  const pairs = pairsOf(samples.classes).length;
  const plan: TrialPlan = { samples, costs: fixed ? [fixed.cost] : COSTS, gammas: fixed ? [fixed.gamma] : GAMMAS };
  const reaches = plan.gammas.length;
  const sides: Float32Array[][] = Array.from({ length: pairs }, () => []);
  await cores.each('try', plan, piecesOf(pairs * reaches, 1), ({ from }) => from, (out, { from }) => (sides[Math.floor(from / reaches)][from % reaches] = out), {
    onProgress: (p) => report(p * 0.25, fixed ? 'Testing itself on your examples' : 'Trying settings on your examples'),
  });
  const verdict = judgeTrials(plan, sides);
  const fitted: Fitted[] = [];
  await cores.each('fit', { samples, setting: verdict.setting }, piecesOf(pairs, 1), ({ from }) => from, (out, { from }) => (fitted[from] = out), { onProgress: (p) => report(0.25 + p * 0.05, 'Learning from your examples') });
  const { machine, importance } = assemble(samples, verdict, fitted);
  return {
    importance,
    confusion: verdict.confusion,
    // The kernel looks at all features alike, so what is far away for it is far away in all of them together.
    learnt: { machine, weights: importance.map(() => 1 / importance.length) },
    machine: { cost: verdict.setting.cost, gamma: machine.gamma, vectors: machine.starts[machine.classes], clicks: samples.classOf.length },
  };
}

/** Written out for every pixel, the likeness to the snippets would not fit in the memory, so the image is done in parts of about this many pixels, which take 130 MB. */
const PART = 500_000;

export const runners: { [K in JobName]: (input: Jobs[K]['in'], report: Report) => Jobs[K]['out'] | Promise<Jobs[K]['out']> } = {
  group({ bands, hide, k, known, tidy, width, height }, report) {
    if (known) {
      const r = sortInto(known, bands, validMask(bands, hide), (p) => report(p, 'Sorting every pixel'));
      return { labels: tidyLabels(r.labels, width, height, tidy), centres: r.centres, sorting: known };
    }
    const r = kmeans(bands, validMask(bands, hide), k, { onProgress: (p) => report(p, p < 0.5 ? 'Looking for natural groups' : 'Sorting every pixel') });
    return { labels: tidyLabels(r.labels, width, height, tidy), centres: r.centres, sorting: r.sorting };
  },
  pca({ bands, hide, width, all }, report) {
    report(0.2, 'Finding the strongest patterns');
    return pca(bands, validMask(bands, hide), width, all ? bands.length : undefined);
  },
  components({ bands, hide, known }, report) {
    const mask = validMask(bands, hide);
    return known.loadings.map((w, i) => {
      report(i / known.loadings.length, 'Working out the components of your trained model');
      return paintComponent(bands, known, w, (j) => mask[j] === 1);
    });
  },
  async teach({ bands, snippets, prints, hide, training, by, known, tidy, width, height }, report) {
    const mask = validMask(bands, hide);
    if (prints) printMask(prints, width, height).forEach((has, i) => has || (mask[i] = 0));
    const size = mask.length;
    const cores = new Cores(size * ((known?.trees?.roots.length ?? (by.learner === 'forest' ? by.trees : training.y.length)) + (snippets ? 300 : 0)) > WORTH_SHARING);
    // The card takes a moment to wake, so that starts before the learning.
    const card = cores.shared && (known ? known.trees : by.learner === 'forest') ? graphicsHelper() : undefined;
    const [labels, unsure, unlike] = [new Uint8Array(size), new Uint8Array(size), new Uint8Array(size)];
    const likely = snippets && startLikeness(cores, snippets, bands, width, height);
    const cut: Cut = (piece) => ({
      // Written out as bands, the fingerprints of a whole image would not fit in the memory either.
      bands: [...slices(bands, piece), ...(likely ? likely.slices(piece) : []), ...(prints ? printBands(prints, width, piece.from, piece.to) : [])],
      mask: mask.slice(piece.from, piece.to),
    });
    try {
      const test = known ? null : by.learner === 'forest' ? await askTrees({ cores, report }, training, by.trees) : await askMachine({ cores, report }, training, by.setting);
      const learnt = known ?? test!.learnt;
      const familiar = familiarGround(training, learnt.weights);
      const parts = likely ? piecesOf(height, Math.max(1, Math.round(PART / width))) : [{ from: 0, to: height }];
      const [begun, scored, labelled] = [known ? 0 : LEARNING[by.learner], likely ? 0.25 : 0, 0.7];
      for (const [i, rows] of parts.entries()) {
        const say = (p: number, label: string): void => report(begun + ((1 - begun) * (i + p)) / parts.length, label);
        await likely?.prepare(rows, (p) => say(p * scored, 'Comparing every place with the snippets'));
        const pieces = (most: number): Piece[] => piecesOf((rows.to - rows.from) * width, most).map(({ from, to }) => ({ from: rows.from * width + from, to: rows.from * width + to }));
        const keep: Keep = (out, { from }) => {
          labels.set(out.labels, from);
          unsure.set(out.unsure, from);
        };
        const onProgress = (p: number): void => say(scored + p * (labelled - scored), `Labelling every pixel${withCores(cores)}${card?.helps() ? ' and your graphics card' : ''}`);
        if (learnt.trees) await cores.each('label', learnt.trees, pieces(16_384), cut, keep, { onProgress, helper: card?.label(learnt.trees, cut, keep) });
        // The graphics card does not help here. It rounds decimals in its own way, and the map would depend on who did which piece.
        else await cores.each('divide', learnt.machine!, pieces(16_384), cut, keep, { onProgress });
        await cores.each('unlike', familiar, pieces(65_536), cut, (out, { from }) => unlike.set(out, from), { onProgress: (p) => say(labelled + p * (1 - labelled), 'Checking where it might be wrong') });
      }
      return { labels: tidyLabels(labels, width, height, tidy), unlike, unsure, learnt, test: test && { importance: test.importance, confusion: test.confusion, machine: test.machine } };
    } finally {
      card?.close();
      cores.close();
    }
  },
  snippets({ bands, hide, known, places, width, height }, report) {
    report(0, known ? 'Comparing your examples with the snippets' : 'Cutting snippets from your image');
    const mask = validMask(bands, hide);
    const snippets = known ?? cutSnippets(bands, mask, width, height);
    const scores = new Float32Array(places.length * SNIPPET_BANDS);
    places.forEach((place, i) => {
      const at = { left: place % width, top: Math.floor(place / width), cols: 1, rows: 1 };
      likeness(snippets, windowAround(bands, mask, width, height, at)).forEach((b, k) => (scores[i * SNIPPET_BANDS + k] = b[0]));
    });
    return { snippets, scores };
  },
  fields({ tiles, box }, report) {
    return fieldsFrom(tiles, box, (p) => report(p, 'Joining the fields'));
  },
  texture({ bands, hide, scale, width, height }, report) {
    report(0, 'Measuring how rough the ground looks');
    return texture(bands, validMask(bands, hide), width, height, scale ?? undefined);
  },
  shapes({ bands, hide, width, height }, report) {
    return buildShapes(bands, validMask(bands, hide), width, height, (p) => report(p, p < 0.5 ? 'Cutting the image into small pieces' : 'Joining pieces that look alike'));
  },
  change({ before, after, hide, strict, floor, removeShift, tidy, width, height }, report) {
    report(0.3, 'Subtracting one date from the other');
    const r = findChange(before, after, validMask([before, after], hide), { strict, floor, removeShift });
    return { ...r, labels: tidyLabels(r.labels, width, height, tidy) };
  },
  async mosaic(input, report) {
    const { width, height } = input;
    const size = width * height;
    const dates = input.bands[0].length;
    const cores = new Cores(size * dates * input.bands.length > WORTH_SHARING);
    const reach = input.cover ? reachOf(input.mask) : 0;
    const out: BlendOutput = { bands: input.bands.map(() => new Float32Array(size)), hidden: new Uint8Array(size), looks: new Uint8Array(size), missed: 0 };
    let looked = 0;
    let dropped = 0;
    report(0, 'Combining the dates');
    try {
      // Pieces much thinner than the reach of a cloud would mostly repeat each other's work.
      await cores.each(
        'blend',
        null,
        piecesOf(height, Math.max(16, 2 * reach, height / (cores.count * 2))),
        ({ from, to }) => {
          const above = Math.min(from, reach);
          const below = Math.min(height - to, reach);
          const rows = <T extends Int16Array | Uint8Array>(a: T): T => a.slice((from - above) * width, (to + below) * width) as T;
          return { rows: { ...input, bands: input.bands.map((stack) => stack.map(rows)), cover: input.cover?.map(rows) ?? null, height: to - from + above + below }, above, below };
        },
        (r, { from }) => {
          r.bands.forEach((b, i) => out.bands[i].set(b, from * width));
          out.hidden.set(r.hidden, from * width);
          out.looks.set(r.looks, from * width);
          looked += r.looked;
          dropped += r.dropped;
        },
        { onProgress: (p) => report(p, 'Combining the dates') },
      );
    } finally {
      cores.close();
    }
    return { ...out, missed: dropped / (looked || 1) };
  },
  async score(input, report) {
    const cores = new Cores(input.width * input.height * input.bands[0].length * input.bands.length > WORTH_SHARING);
    try {
      return await scoreSeason(input, cores, report);
    } finally {
      cores.close();
    }
  },
  async follow(input, report) {
    // Each value is compared with some 25 others.
    const cores = new Cores(input.width * input.height * input.values.length * 10 > WORTH_SHARING);
    try {
      return await followSeason(input, cores, report);
    } finally {
      cores.close();
    }
  },
  resample({ old, from, to, method, rows, decibels }, report) {
    return resampleRows(old, from, to, method, rows, { decibels, onProgress: (p) => report(p, 'Working out the new pixels') });
  },
  relief({ grid, heights, stepped }, report) {
    return groundOnto(grid, heights, stepped, (p) => report(p, 'Shading the ground'));
  },
  async unusual({ bands, hide, sizes, ring, width, height }, report) {
    const mask = validMask(bands, hide);
    if (!sizes) {
      report(0.3, 'Comparing every pixel with the whole image');
      return joinSizes([oddInImage(bands, mask)]);
    }
    const plan = planOdd(bands, mask, width, sizes, ring);
    const reach = reachOfRing(sizes, ring);
    const pictures = sizes.map(() => new Float32Array(width * height));
    const label = 'Comparing every place with the ground around it';
    const cores = new Cores(mask.length * sizes.length * bands.length ** 2 > WORTH_SHARING);
    report(0, label);
    try {
      await cores.each(
        'odd',
        plan,
        // The rows around a piece are read for every piece, so thin pieces would mostly repeat each other's work.
        piecesOf(height, Math.max(48, 2 * reach, height / (cores.count * 3))),
        ({ from, to }) => {
          const above = Math.min(from, reach);
          const below = Math.min(height - to, reach);
          const cut = <T extends Float32Array | Uint8Array>(a: T): T => a.slice((from - above) * width, (to + below) * width) as T;
          return { bands: bands.map(cut), mask: cut(mask), above, below };
        },
        (out, { from }) => out.forEach((p, k) => pictures[k].set(p, from * width)),
        { onProgress: (p) => report(p * 0.95, label) },
      );
    } finally {
      cores.close();
    }
    return joinSizes(pictures);
  },
  material({ bands, hide, clicks, target, by }, report) {
    const mask = validMask(bands, hide);
    report(0.2, 'Learning what the usual ground looks like');
    const spread = measureSpread(bands, mask);
    report(0.5, 'Scoring every pixel');
    return { values: matchMaterial(bands, mask, spread, target, by), strength: standsOut(spread, target), odd: oddClicks(spread, clicks) };
  },
  unmix({ bands, hide, width, pure }, report) {
    const mask = validMask(bands, hide);
    report(0.1, 'Looking for the purest ground');
    const found = typeof pure === 'number' ? findPure(bands, mask, width, pure) : pure;
    return { ...unmix(bands, mask, found, (p) => report(0.3 + p * 0.7, 'Working out what is in every pixel')), pure: found };
  },
  threshold({ labels, width, cut }, report) {
    report(0.4, 'Joining pixels into patches');
    return countPatches(labels, width, cut);
  },
  polygons({ labels, values, grid, ranges, as, stem, title }, report) {
    const list = polygonsOf({ labels, values, grid, ranges }, (p) => report(p, 'Drawing the edges'));
    report(0.8, 'Writing the file');
    if (as !== 'features') return { file: writePolygons(list, as, stem, title), features: [], count: list.length };
    const features = ranges.map(({ value }) => ({ range: value, list: list.filter((p) => p.range.value === value).map((p): VectorFeature => ({ name: `${p.range.name}, ${p.id}`, properties: rowOf(p), shape: { type: 'Polygon', coordinates: p.rings } })) }));
    return { file: null, features: features.filter((f) => f.list.length), count: list.length };
  },
  describe({ all, seen, cols, rows }, report) {
    describePlaces(all, seen, cols, rows, (p) => report(p, 'Comparing every place with your example'));
    return all;
  },
};

/** Scores one part of an image after another by its snippets, and hands them out as bands. */
function startLikeness(cores: Cores, { snippets, cloud }: SnippetsToUse, all: Float32Array[], width: number, height: number) {
  const bands = all.slice(0, snippets.mean.length);
  const seen = validMask(bands, cloud);
  let start = 0;
  let scores: Float32Array[] = [];
  return {
    async prepare({ from, to }: Piece, onProgress: (p: number) => void): Promise<void> {
      start = from * width;
      scores = Array.from({ length: SNIPPET_BANDS }, () => new Float32Array((to - from) * width));
      // The rows beside a piece are read for every piece, so thin pieces would mostly repeat each other's work.
      const pieces = piecesOf(to - from, Math.max(24, Math.ceil(65_536 / width)));
      await cores.each(
        'snippets',
        snippets,
        pieces,
        (rows) => windowAround(bands, seen, width, height, { left: 0, top: from + rows.from, cols: width, rows: rows.to - rows.from }),
        (out, rows) => out.forEach((b, k) => scores[k].set(b, rows.from * width)),
        { onProgress },
      );
    },
    slices: ({ from, to }: Piece): Float32Array[] => scores.map((b) => b.slice(from - start, to - start)),
  };
}
