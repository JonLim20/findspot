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

export function blendDates(o: BlendInput, report: (p: number, label: string) => void): BlendOutput {
  report(0, 'Taking out cloud and shadow');
  const size = o.width * o.height;
  const dates = o.bands[0].length;
  const use = Array.from({ length: dates }, (_, d) => (o.cover ? usable(o.cover[d], o.width, o.height, o.mask) : new Uint8Array(size).fill(1)));
  for (let d = 0; d < dates; d++) for (const stack of o.bands) for (let i = 0; i < size; i++) if (stack[d][i] === EMPTY) use[d][i] = 0;

  let missed = 0;
  if (o.findMissed) {
    report(0.2, 'Looking for cloud the satellite missed');
    const stack = (key: BandKey): Int16Array[] | undefined => o.bands[o.keys.indexOf(key)];
    const green = stack('green');
    const all = countLooks(use).reduce((a, b) => a + b, 0);
    const limits = { brighter: 0.04 * o.scale, darker: 0.04 * o.scale };
    if (green) missed = dropMissed({ green, blue: stack('blue'), red: stack('red'), nir: stack('nir'), swir: stack('swir1') }, use, limits) / (all || 1);
  }

  const looks = countLooks(use);
  const hidden = looks.map((n) => (n < o.fewest ? 1 : 0));

  let pick: Uint8Array | null = null;
  if (o.blend === 'newest') pick = firstUsable(use, Array.from({ length: dates }, (_, d) => dates - 1 - d));
  if (o.blend === 'typical') pick = mostTypical(o.bands, use);
  const bands = o.bands.map((stack, b) => {
    report(0.4 + (0.6 * b) / o.bands.length, 'Combining the dates');
    const v = pick ? take(stack, pick) : o.blend === 'mean' ? mean(stack, use, o.decibels) : median(stack, use);
    for (let i = 0; i < size; i++) v[i] /= o.scale;
    return v;
  });
  return { bands, hidden, looks, missed };
}
