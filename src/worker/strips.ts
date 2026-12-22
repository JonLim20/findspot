import { applyForest, growTrees, unlikeExamples, type Familiar, type Labelled, type Lesson, type TrainingSet, type Trees } from '../core/forest';
import { blendRows, type BlendInput, type BlendRows } from './blend';

/**
 * Work that can be cut into pieces, so that every processor core takes some. "shared" goes to each core once, and
 * "in" is one piece. A piece must give the same answer whichever core does it and however the rest is cut.
 */
export interface Strips {
  grow: { shared: TrainingSet; in: { from: number; to: number }; out: Lesson };
  label: { shared: Trees; in: { bands: Float32Array[]; mask: Uint8Array }; out: Labelled };
  unlike: { shared: Familiar; in: { bands: Float32Array[]; mask: Uint8Array }; out: Uint8Array };
  blend: { shared: null; in: { rows: BlendInput; above: number; below: number }; out: BlendRows };
}

export type StripName = keyof Strips;

export const strips: { [K in StripName]: (shared: Strips[K]['shared'], input: Strips[K]['in']) => Strips[K]['out'] } = {
  grow: (examples, { from, to }) => growTrees(examples, from, to),
  label: (trees, { bands, mask }) => applyForest({ trees }, bands, mask),
  unlike: (familiar, { bands, mask }) => unlikeExamples(familiar, bands, mask),
  blend: (_, { rows, above, below }) => blendRows(rows, above, below),
};
