import { describePlaces } from '../core/alike';
import { findChange } from '../core/change';
import { familiarGround, joinLessons, type Labelled, type Lesson, type TrainingSet, type Trees } from '../core/forest';
import type { Heights } from '../core/hillshade';
import { kmeans, sortInto, type Sorting } from '../core/kmeans';
import { matchMaterial, oddClicks, standsOut, type MatchBy, type MaterialClick } from '../core/material';
import type { Learnt } from '../core/model';
import { pca, type PcaResult } from '../core/pca';
import { printBands, printMask, type Prints } from '../core/prints';
import { resampleRows, type NewRows } from '../core/resample';
import { buildShapes, type ShapeTree } from '../core/shapes';
import { groundOnto, type Ground } from '../core/slope';
import { measureSpread } from '../core/spread';
import { tidyLabels, validMask } from '../core/stats';
import { assemble, COSTS, GAMMAS, judgeTrials, pairsOf, prepareSamples, type Fitted, type Machine, type Setting, type TrialPlan } from '../core/svm';
import { texture } from '../core/texture';
import { findPure, unmix, type Unmixed } from '../core/unmix';
import { joinSizes, oddInImage, planOdd, reachOf as reachOfRing } from '../core/unusual';
import type { ResampleJob } from '../sources/resampled';
import type { Grid } from '../core/types';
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

/** Work that runs away from the page so that it never freezes. */
export interface Jobs {
  group: {
    in: { bands: Float32Array[]; hide: Uint8Array | null; k: number; /** Groups found before, to sort into instead of looking for new ones. */ known?: Sorting | null; tidy: number; width: number; height: number };
    out: { labels: Uint8Array; centres: number[][]; sorting: Sorting };
  };
  pca: { in: { bands: Float32Array[]; hide: Uint8Array | null; width: number }; out: PcaResult };
  teach: {
    /** The numbers of the fingerprints come after the bands, both here and in the training set. */
    in: { bands: Float32Array[]; prints?: Prints | null; hide: Uint8Array | null; training: TrainingSet; by: LearnBy; /** What was learned before. Nothing is learned then, and the pixels are only labelled. */ known?: Learnt | null; tidy: number; width: number; height: number };
    out: { labels: Uint8Array; unlike: Uint8Array; unsure: Uint8Array; learnt: Learnt; /** Null when nothing was learned, for there was no test then. */ test: { importance: number[]; confusion: number[][]; machine?: MachineFacts } | null };
  };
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
  describe: { in: { all: Float32Array<ArrayBuffer>; seen: Uint8Array; cols: number; rows: number }; out: Float32Array<ArrayBuffer> };
}

export type JobName = keyof Jobs;
type Report = (p: number, label: string) => void;

/** Below about this many steps, one core is done before the others have started. */
const WORTH_SHARING = 2e7;

const slices = (bands: Float32Array[], { from, to }: Piece): Float32Array[] => bands.map((b) => b.slice(from, to));

/** What both ways of learning need to label a picture. */
interface Work {
  cores: Cores;
  size: number;
  cut: (piece: Piece) => { bands: Float32Array[]; mask: Uint8Array };
  labels: Uint8Array;
  unsure: Uint8Array;
  report: Report;
}

interface Lessons {
  learnt: Learnt;
  importance: number[];
  confusion: number[][];
  machine?: MachineFacts;
}

const keepIn = ({ labels, unsure }: Work) => (out: Labelled, { from }: Piece): void => {
  labels.set(out.labels, from);
  unsure.set(out.unsure, from);
};

const withCores = ({ count }: Cores): string => (count > 1 ? ` with ${count} processor cores` : '');

async function askTrees(work: Work, training: TrainingSet, trees: number): Promise<Lessons> {
  const { cores, report } = work;
  const lessons: { first: number; lesson: Lesson }[] = [];
  await cores.each('grow', training, piecesOf(trees, 5), (piece) => piece, (lesson, { from }) => lessons.push({ first: from, lesson }), { onProgress: (p) => report(p * 0.2, 'Learning from your examples') });
  const forest = joinLessons(training, lessons.sort((a, b) => a.first - b.first).map((l) => l.lesson));
  return { importance: forest.importance, confusion: forest.confusion, learnt: { trees: forest.trees, weights: forest.importance } };
}

async function labelByTrees(work: Work, trees: Trees, from: number): Promise<void> {
  const { cores, size, cut, report } = work;
  const card = cores.shared ? graphicsHelper() : undefined;
  await cores.each('label', trees, piecesOf(size, 16_384), cut, keepIn(work), {
    onProgress: (p) => report(from + p * (0.75 - from), `Labelling every pixel${withCores(cores)}${card?.helps() ? ' and your graphics card' : ''}`),
    helper: card?.label(trees, cut, keepIn(work)),
  });
}

/** The graphics card does not help here. It rounds decimals in its own way, and the map would depend on who did which piece. */
async function labelByMachine(work: Work, machine: Machine, from: number): Promise<void> {
  const { cores, size, cut, report } = work;
  await cores.each('divide', machine, piecesOf(size, 16_384), cut, keepIn(work), { onProgress: (p) => report(from + p * (0.75 - from), `Labelling every pixel${withCores(cores)}`) });
}

async function askMachine(work: Work, training: TrainingSet, fixed: Setting | null): Promise<Lessons> {
  const { cores, report } = work;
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

export const runners: { [K in JobName]: (input: Jobs[K]['in'], report: Report) => Jobs[K]['out'] | Promise<Jobs[K]['out']> } = {
  group({ bands, hide, k, known, tidy, width, height }, report) {
    if (known) {
      const r = sortInto(known, bands, validMask(bands, hide), (p) => report(p, 'Sorting every pixel'));
      return { labels: tidyLabels(r.labels, width, height, tidy), centres: r.centres, sorting: known };
    }
    const r = kmeans(bands, validMask(bands, hide), k, { onProgress: (p) => report(p, p < 0.5 ? 'Looking for natural groups' : 'Sorting every pixel') });
    return { labels: tidyLabels(r.labels, width, height, tidy), centres: r.centres, sorting: r.sorting };
  },
  pca({ bands, hide, width }, report) {
    report(0.2, 'Finding the strongest patterns');
    return pca(bands, validMask(bands, hide), width);
  },
  async teach({ bands, prints, hide, training, by, known, tidy, width, height }, report) {
    const mask = validMask(bands, hide);
    if (prints) printMask(prints, width, height).forEach((has, i) => has || (mask[i] = 0));
    const size = mask.length;
    const work: Work = {
      cores: new Cores(size * (known?.trees?.roots.length ?? (by.learner === 'forest' ? by.trees : training.y.length)) > WORTH_SHARING),
      size,
      // Written out as bands, the fingerprints of a whole image would not fit in the memory.
      cut: (piece) => ({ bands: [...slices(bands, piece), ...(prints ? printBands(prints, width, piece.from, piece.to) : [])], mask: mask.slice(piece.from, piece.to) }),
      labels: new Uint8Array(size),
      unsure: new Uint8Array(size),
      report,
    };
    try {
      const test = known ? null : by.learner === 'forest' ? await askTrees(work, training, by.trees) : await askMachine(work, training, by.setting);
      const learnt = known ?? test!.learnt;
      if (learnt.trees) await labelByTrees(work, learnt.trees, known ? 0 : 0.2);
      else await labelByMachine(work, learnt.machine!, known ? 0 : 0.3);
      const unlike = new Uint8Array(size);
      await work.cores.each('unlike', familiarGround(training, learnt.weights), piecesOf(size, 65_536), work.cut, (out, { from }) => unlike.set(out, from), { onProgress: (p) => report(0.75 + p * 0.25, 'Checking where it might be wrong') });
      return { labels: tidyLabels(work.labels, width, height, tidy), unlike, unsure: work.unsure, learnt, test: test && { importance: test.importance, confusion: test.confusion, machine: test.machine } };
    } finally {
      work.cores.close();
    }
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
  describe({ all, seen, cols, rows }, report) {
    describePlaces(all, seen, cols, rows, (p) => report(p, 'Comparing every place with your example'));
    return all;
  },
};
