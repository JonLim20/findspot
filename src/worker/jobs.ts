import { describePlaces } from '../core/alike';
import { findChange } from '../core/change';
import { applyForest, trainForest, unlikeExamples, type TrainingSet } from '../core/forest';
import { kmeans } from '../core/kmeans';
import { pca } from '../core/pca';
import { buildShapes, type ShapeTree } from '../core/shapes';
import { tidyLabels, validMask } from '../core/stats';
import { texture } from '../core/texture';
import { blendDates, type BlendInput, type BlendOutput } from './blend';

/** Work that runs away from the page so that it never freezes. */
export interface Jobs {
  group: { in: { bands: Float32Array[]; hide: Uint8Array | null; k: number; tidy: number; width: number; height: number }; out: { labels: Uint8Array; centres: number[][] } };
  pca: { in: { bands: Float32Array[]; hide: Uint8Array | null }; out: { components: Float32Array[]; explained: number[]; loadings: number[][] } };
  teach: {
    in: { bands: Float32Array[]; hide: Uint8Array | null; training: TrainingSet; trees: number; tidy: number; width: number; height: number };
    out: { labels: Uint8Array; unlike: Uint8Array; unsure: Uint8Array; importance: number[]; confusion: number[][] };
  };
  texture: { in: { bands: Float32Array[]; hide: Uint8Array | null; width: number; height: number }; out: { rough: Float32Array; even: Float32Array } };
  shapes: { in: { bands: Float32Array[]; hide: Uint8Array | null; width: number; height: number }; out: ShapeTree };
  change: {
    in: { before: Float32Array; after: Float32Array; hide: Uint8Array | null; strict: number; floor: number; removeShift: boolean; tidy: number; width: number; height: number };
    out: { difference: Float32Array; labels: Uint8Array; shift: number; threshold: number };
  };
  mosaic: { in: BlendInput; out: BlendOutput };
  describe: { in: { all: Float32Array<ArrayBuffer>; seen: Uint8Array; cols: number; rows: number }; out: Float32Array<ArrayBuffer> };
}

export type JobName = keyof Jobs;
type Report = (p: number, label: string) => void;

export const runners: { [K in JobName]: (input: Jobs[K]['in'], report: Report) => Jobs[K]['out'] } = {
  group({ bands, hide, k, tidy, width, height }, report) {
    const r = kmeans(bands, validMask(bands, hide), k, { onProgress: (p) => report(p, p < 0.5 ? 'Looking for natural groups' : 'Sorting every pixel') });
    return { labels: tidyLabels(r.labels, width, height, tidy), centres: r.centres };
  },
  pca({ bands, hide }, report) {
    report(0.2, 'Finding the strongest patterns');
    return pca(bands, validMask(bands, hide));
  },
  teach({ bands, hide, training, trees, tidy, width, height }, report) {
    const mask = validMask(bands, hide);
    const forest = trainForest(training, { trees, onProgress: (p) => report(p * 0.2, 'Learning from your examples') });
    const { labels, agreement } = applyForest(forest, bands, mask, (p) => report(0.2 + p * 0.55, 'Labelling every pixel'));
    const { unlike } = unlikeExamples(training, forest.importance, bands, mask, (p) => report(0.75 + p * 0.25, 'Checking where it might be wrong'));
    const unsure = new Uint8Array(mask.length);
    for (let i = 0; i < unsure.length; i++) if (mask[i] && agreement[i] < 0.5) unsure[i] = 1;
    return { labels: tidyLabels(labels, width, height, tidy), unlike, unsure, importance: forest.importance, confusion: forest.confusion };
  },
  texture({ bands, hide, width, height }, report) {
    report(0, 'Measuring how rough the ground looks');
    return texture(bands, validMask(bands, hide), width, height);
  },
  shapes({ bands, hide, width, height }, report) {
    return buildShapes(bands, validMask(bands, hide), width, height, (p) => report(p, p < 0.5 ? 'Cutting the image into small pieces' : 'Joining pieces that look alike'));
  },
  change({ before, after, hide, strict, floor, removeShift, tidy, width, height }, report) {
    report(0.3, 'Subtracting one date from the other');
    const r = findChange(before, after, validMask([before, after], hide), { strict, floor, removeShift });
    return { ...r, labels: tidyLabels(r.labels, width, height, tidy) };
  },
  mosaic: (input, report) => blendDates(input, report),
  describe({ all, seen, cols, rows }, report) {
    describePlaces(all, seen, cols, rows, (p) => report(p, 'Comparing every place with your example'));
    return all;
  },
};
