import { countLooks, dropMissed, EMPTY, firstUsable, mean, median, mostTypical, take, usable, type BlendId, type MaskOptions } from '../core/composite';
import type { BandKey } from '../core/types';

export interface BlendInput {
  blend: BlendId;
  keys: BandKey[];
  /** One stack per band, each holding one array per date, oldest first. */
  bands: Int16Array[][];
  cover: Uint8Array[] | null;
  width: number;
  height: number;
  mask: MaskOptions;
  findMissed: boolean;
  fewest: number;
  decibels: boolean;
  /** Stack units in one unit of the finished bands. */
  scale: number;
}

export interface BlendOutput {
  bands: Float32Array[];
  /** 1 where too few dates were clear. */
  hidden: Uint8Array;
  /** Clear dates behind each pixel. */
  looks: Uint8Array;
  /** Share of looks dropped as cloud or shadow that the satellite's map had missed. */
  missed: number;
}

/** Some rows of a finished mosaic, with the counts behind its share of missed cloud. */
export interface BlendRows extends Omit<BlendOutput, 'missed'> {
  looked: number;
  dropped: number;
}

/** How many rows away a cloud can still change a pixel: the margin around it, and the search for bright roofs. */
export const reachOf = (m: MaskOptions): number => Math.ceil(m.margin) + 2 * Math.ceil(m.specks);

/** Blends some rows of the picture. The first "above" and last "below" rows only show where cloud lies near the edge. */
export function blendRows(all: BlendInput, above: number, below: number): BlendRows {
  const from = above * all.width;
  const to = (all.height - below) * all.width;
  const size = to - from;
  const dates = all.bands[0].length;
  const use = Array.from({ length: dates }, (_, d) => (all.cover ? usable(all.cover[d], all.width, all.height, all.mask).subarray(from, to) : new Uint8Array(size).fill(1)));
  const o = { ...all, bands: all.bands.map((stack) => stack.map((d) => d.subarray(from, to))) };
  for (let d = 0; d < dates; d++) for (const stack of o.bands) for (let i = 0; i < size; i++) if (stack[d][i] === EMPTY) use[d][i] = 0;

  let looked = 0;
  let dropped = 0;
  if (o.findMissed) {
    const stack = (key: BandKey): Int16Array[] | undefined => o.bands[o.keys.indexOf(key)];
    const green = stack('green');
    for (const n of countLooks(use)) looked += n;
    const limits = { brighter: 0.04 * o.scale, darker: 0.04 * o.scale };
    if (green) dropped = dropMissed({ green, blue: stack('blue'), red: stack('red'), nir: stack('nir'), swir: stack('swir1') }, use, limits);
  }

  const looks = countLooks(use);
  const hidden = looks.map((n) => (n < o.fewest ? 1 : 0));

  let pick: Uint8Array | null = null;
  if (o.blend === 'newest') pick = firstUsable(use, Array.from({ length: dates }, (_, d) => dates - 1 - d));
  // Coastal blue has the largest pixels, so it has no say in which date is the most typical.
  if (o.blend === 'typical') pick = mostTypical(o.bands.filter((_, b) => o.keys[b] !== 'coastal'), use);
  const bands = o.bands.map((stack) => {
    const v = pick ? take(stack, pick) : o.blend === 'mean' ? mean(stack, use, o.decibels) : median(stack, use);
    for (let i = 0; i < size; i++) v[i] /= o.scale;
    return v;
  });
  return { bands, hidden, looks, looked, dropped };
}
