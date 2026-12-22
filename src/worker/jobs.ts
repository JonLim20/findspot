import { describePlaces } from '../core/alike';
import { findChange } from '../core/change';
import { familiarGround, joinLessons, type Lesson, type TrainingSet } from '../core/forest';
import { kmeans } from '../core/kmeans';
import { pca, type PcaResult } from '../core/pca';
import { resampleRows, type NewRows } from '../core/resample';
import { buildShapes, type ShapeTree } from '../core/shapes';
import { tidyLabels, validMask } from '../core/stats';
import { texture } from '../core/texture';
import type { ResampleJob } from '../sources/resampled';
import { reachOf, type BlendInput, type BlendOutput } from './blend';
import { Cores, piecesOf, type Piece } from './cores';
import { graphicsHelper } from './graphics';

/** Work that runs away from the page so that it never freezes. */
export interface Jobs {
  group: { in: { bands: Float32Array[]; hide: Uint8Array | null; k: number; tidy: number; width: number; height: number }; out: { labels: Uint8Array; centres: number[][] } };
  pca: { in: { bands: Float32Array[]; hide: Uint8Array | null }; out: PcaResult };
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
  resample: { in: ResampleJob; out: NewRows };
  describe: { in: { all: Float32Array<ArrayBuffer>; seen: Uint8Array; cols: number; rows: number }; out: Float32Array<ArrayBuffer> };
}

export type JobName = keyof Jobs;
type Report = (p: number, label: string) => void;

/** Below about this many steps, one core is done before the others have started. */
const WORTH_SHARING = 2e7;

const slices = (bands: Float32Array[], { from, to }: Piece): Float32Array[] => bands.map((b) => b.slice(from, to));

export const runners: { [K in JobName]: (input: Jobs[K]['in'], report: Report) => Jobs[K]['out'] | Promise<Jobs[K]['out']> } = {
  group({ bands, hide, k, tidy, width, height }, report) {
    const r = kmeans(bands, validMask(bands, hide), k, { onProgress: (p) => report(p, p < 0.5 ? 'Looking for natural groups' : 'Sorting every pixel') });
    return { labels: tidyLabels(r.labels, width, height, tidy), centres: r.centres };
  },
  pca({ bands, hide }, report) {
    report(0.2, 'Finding the strongest patterns');
    return pca(bands, validMask(bands, hide));
  },
  async teach({ bands, hide, training, trees, tidy, width, height }, report) {
    const mask = validMask(bands, hide);
    const size = mask.length;
    const cores = new Cores(size * trees > WORTH_SHARING);
    const card = cores.shared ? graphicsHelper() : undefined;
    try {
      const lessons: { first: number; lesson: Lesson }[] = [];
      await cores.each('grow', training, piecesOf(trees, 5), (piece) => piece, (lesson, { from }) => lessons.push({ first: from, lesson }), { onProgress: (p) => report(p * 0.2, 'Learning from your examples') });
      const forest = joinLessons(training, lessons.sort((a, b) => a.first - b.first).map((l) => l.lesson));

      const labels = new Uint8Array(size);
      const unsure = new Uint8Array(size);
      const cut = (piece: Piece) => ({ bands: slices(bands, piece), mask: mask.slice(piece.from, piece.to) });
      const place = (out: { labels: Uint8Array; unsure: Uint8Array }, { from }: Piece): void => {
        labels.set(out.labels, from);
        unsure.set(out.unsure, from);
      };
      await cores.each('label', forest.trees, piecesOf(size, 16_384), cut, place, {
        onProgress: (p) => report(0.2 + p * 0.55, `Labelling every pixel${cores.count > 1 ? ` with ${cores.count} processor cores` : ''}${card?.helps() ? ' and your graphics card' : ''}`),
        helper: card?.label(forest.trees, cut, place),
      });

      const unlike = new Uint8Array(size);
      await cores.each('unlike', familiarGround(training, forest.importance), piecesOf(size, 65_536), cut, (out, { from }) => unlike.set(out, from), { onProgress: (p) => report(0.75 + p * 0.25, 'Checking where it might be wrong') });
      return { labels: tidyLabels(labels, width, height, tidy), unlike, unsure, importance: forest.importance, confusion: forest.confusion };
    } finally {
      cores.close();
    }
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
  resample({ old, from, to, method, rows, decibels }, report) {
    return resampleRows(old, from, to, method, rows, { decibels, onProgress: (p) => report(p, 'Working out the new pixels') });
  },
  describe({ all, seen, cols, rows }, report) {
    describePlaces(all, seen, cols, rows, (p) => report(p, 'Comparing every place with your example'));
    return all;
  },
};
