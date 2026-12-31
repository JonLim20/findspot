import { applyForest, growTrees, unlikeExamples, type Familiar, type Labelled, type Lesson, type TrainingSet, type Trees } from '../core/forest';
import { likeness, type Snippets, type Window } from '../core/snippets';
import { applyMachine, fitPair, pairsOf, tryPair, type Fitted, type Machine, type Samples, type Setting, type TrialPlan } from '../core/svm';
import { oddRows, type OddPlan, type OddRows } from '../core/unusual';
import { blendRows, type BlendInput, type BlendRows } from './blend';
import { followRows, scoreRows, type FollowRows, type FollowShared, type ScoreInput, type ScoreRows } from './seasonRows';

/**
 * Work that can be cut into pieces, so that every processor core takes some. "shared" goes to each core once, and
 * "in" is one piece. A piece must give the same answer whichever core does it and however the rest is cut.
 */
export interface Strips {
  grow: { shared: TrainingSet; in: { from: number; to: number }; out: Lesson };
  label: { shared: Trees; in: { bands: Float32Array[]; mask: Uint8Array }; out: Labelled };
  /** One pair of classes at one reach. Pieces count through the reaches of the first pair, then of the next. */
  try: { shared: TrialPlan; in: number; out: Float32Array };
  /** The final border between one pair of classes. */
  fit: { shared: { samples: Samples; setting: Setting }; in: number; out: Fitted };
  divide: { shared: Machine; in: { bands: Float32Array[]; mask: Uint8Array }; out: Labelled };
  unlike: { shared: Familiar; in: { bands: Float32Array[]; mask: Uint8Array }; out: Uint8Array };
  /** Some rows of the image. */
  snippets: { shared: Snippets; in: Window; out: Float32Array[] };
  /** Some rows of the image, once for each size. */
  odd: { shared: OddPlan; in: OddRows; out: Float32Array[] };
  blend: { shared: null; in: { rows: BlendInput; above: number; below: number }; out: BlendRows };
  score: { shared: null; in: { rows: ScoreInput; above: number; below: number }; out: ScoreRows };
  follow: { shared: FollowShared; in: { values: Float32Array[]; above: number; below: number }; out: FollowRows };
}

export type StripName = keyof Strips;

export const strips: { [K in StripName]: (shared: Strips[K]['shared'], input: Strips[K]['in']) => Strips[K]['out'] } = {
  grow: (examples, { from, to }) => growTrees(examples, from, to),
  label: (trees, { bands, mask }) => applyForest({ trees }, bands, mask),
  try: (plan, i) => {
    const [a, b] = pairsOf(plan.samples.classes)[Math.floor(i / plan.gammas.length)];
    return tryPair(plan, a, b, i % plan.gammas.length);
  },
  fit: ({ samples, setting }, i) => {
    const [a, b] = pairsOf(samples.classes)[i];
    return fitPair(samples, setting, a, b);
  },
  divide: (machine, { bands, mask }) => applyMachine(machine, bands, mask),
  unlike: (familiar, { bands, mask }) => unlikeExamples(familiar, bands, mask),
  snippets: likeness,
  odd: oddRows,
  blend: (_, { rows, above, below }) => blendRows(rows, above, below),
  score: (_, { rows, above, below }) => scoreRows(rows, above, below),
  follow: (shared, { values, above, below }) => followRows(shared, values, above, below),
};
