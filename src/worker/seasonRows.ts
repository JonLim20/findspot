import { countLooks, dropMissed, EMPTY, inStack, usable, type MaskOptions } from '../core/composite';
import { measureById } from '../core/measures';
import { followCourse, standOut, strongestRuns, type Course, type Looking, type Marks, type Ordinary, type Steps } from '../core/season';
import type { BandKey } from '../core/types';

/** Everything read for a season, on its way to becoming one score per pixel and date. */
export interface ScoreInput {
  /** The score to follow, by its id. */
  measure: string;
  keys: BandKey[];
  /** One stack per band, each holding one array per date, oldest first. */
  bands: Int16Array[][];
  cover: Uint8Array[] | null;
  width: number;
  height: number;
  mask: MaskOptions;
  findMissed: boolean;
  /** Stack units in one unit of the band. */
  scale: number;
}

export interface ScoreRows {
  values: Float32Array[];
  looked: number;
  dropped: number;
}

/** Missed cloud is brighter than usual by this much, in reflectance. */
const BRIGHTER = 0.04;

/** Scores some rows on every date, without cloud. The first "above" and last "below" rows only show where cloud lies near. */
export function scoreRows(all: ScoreInput, above: number, below: number): ScoreRows {
  const { width, height, keys, scale } = all;
  const from = above * width;
  const to = (height - below) * width;
  const size = to - from;
  const dates = all.bands[0].length;
  const use = Array.from({ length: dates }, (_, d) => (all.cover ? usable(all.cover[d], width, height, all.mask).subarray(from, to) : new Uint8Array(size).fill(1)));
  const bands = all.bands.map((stack) => stack.map((d) => d.subarray(from, to)));
  for (let d = 0; d < dates; d++) for (const stack of bands) for (let i = 0; i < size; i++) if (stack[d][i] === EMPTY) use[d][i] = 0;
  let looked = 0;
  let dropped = 0;
  const stack = (key: BandKey): Int16Array[] | undefined => bands[keys.indexOf(key)];
  // Haze and cloud brighten blue the most, so blue can stand in for green.
  const tell = stack('blue') ?? stack('green');
  if (all.findMissed && tell) {
    for (const n of countLooks(use)) looked += n;
    dropped = dropMissed({ green: tell, blue: stack('blue'), red: stack('red'), nir: stack('nir'), swir: stack('swir1') }, use, { brighter: BRIGHTER * scale, darker: BRIGHTER * scale });
  }
  const m = measureById(all.measure);
  const values = use.map((u, d) => {
    const v = m.compute(
      m.needs.map((k) => {
        const unit = inStack(k, scale);
        return Float32Array.from(stack(k)![d], (x) => x / unit);
      }),
    );
    for (let i = 0; i < size; i++) if (!u[i]) v[i] = NaN;
    return v;
  });
  return { values, looked, dropped };
}

export interface FollowRows {
  marks: Marks;
  course: Course;
}

/** What goes to every core once. */
export interface FollowShared {
  dates: string[];
  steps: Steps;
  ordinary: Ordinary;
  looking: Looking;
  width: number;
}

export function followRows({ dates, steps, ordinary: o, looking, width }: FollowShared, values: Float32Array[], above: number, below: number): FollowRows {
  const height = values[0].length / width;
  const marks = strongestRuns(standOut(values, width, height, above, below, o, looking), looking.inRow);
  const own = values.map((v) => v.subarray(above * width, (height - below) * width));
  return { marks, course: followCourse(own, dates, steps) };
}
