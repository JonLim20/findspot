import { marginOf, ordinary, stepsFor, type Course, type Looking, type Marks, type Ordinary, type Steps } from '../core/season';
import { reachOf } from './blend';
import { piecesOf, type Cores } from './cores';
import type { FollowRows, FollowShared, ScoreInput } from './seasonRows';

/** Shares the work of a season out among the processor cores. What each core does is in seasonRows.ts. */

export interface ScoreOutput {
  /** The score by date. NaN where the ground was hidden. */
  values: Float32Array[];
  /** Clear dates behind each pixel. */
  looks: Uint8Array;
  /** Share of looks left out as cloud or shadow that the satellite's own map had missed. */
  missed: number;
}

type Report = (p: number, label: string) => void;

export async function scoreSeason(input: ScoreInput, cores: Cores, report: Report): Promise<ScoreOutput> {
  const { width, height, bands } = input;
  const reach = input.cover ? reachOf(input.mask) : 0;
  const values = bands[0].map(() => new Float32Array(width * height));
  let looked = 0;
  let dropped = 0;
  await cores.each(
    'score',
    null,
    piecesOf(height, Math.max(16, 2 * reach, height / (cores.count * 2))),
    ({ from, to }) => {
      const above = Math.min(from, reach);
      const below = Math.min(height - to, reach);
      const rows = <T extends Int16Array | Uint8Array>(a: T): T => a.slice((from - above) * width, (to + below) * width) as T;
      return { rows: { ...input, bands: bands.map((s) => s.map(rows)), cover: input.cover?.map(rows) ?? null, height: to - from + above + below }, above, below };
    },
    (r, { from }) => {
      r.values.forEach((v, d) => values[d].set(v, from * width));
      looked += r.looked;
      dropped += r.dropped;
    },
    { onProgress: (p) => report(p, 'Scoring every date') },
  );
  const looks = new Uint8Array(width * height);
  for (const v of values) for (let i = 0; i < looks.length; i++) if (v[i] === v[i]) looks[i]++;
  return { values, looks, missed: dropped / (looked || 1) };
}

/** What the maps of a season are made from. */
export interface FollowInput {
  values: Float32Array[];
  dates: string[];
  width: number;
  height: number;
  looking: Looking;
  /** 1 where the map is to stay empty, such as outside the study area. The ground there still counts as surroundings. */
  hide: Uint8Array | null;
}

export interface FollowOutput extends FollowRows {
  ordinary: Ordinary;
  steps: Steps;
}

export async function followSeason(input: FollowInput, cores: Cores, report: Report): Promise<FollowOutput> {
  const { values, dates, width, height, looking, hide } = input;
  report(0, 'Measuring the ordinary scatter');
  const steps = stepsFor(dates);
  const shared: FollowShared = { dates, steps, ordinary: ordinary(values, width, height, looking, hide), looking, width };
  const size = width * height;
  const number = (): Float32Array => new Float32Array(size);
  const place = (): Uint8Array => new Uint8Array(size);
  const marks: Marks = { up: number(), down: number(), upAt: place(), downAt: place() };
  const course: Course = { swing: number(), highAt: place(), lowAt: place(), thirds: [number(), number(), number()] };
  const reach = marginOf(looking);
  await cores.each(
    'follow',
    shared,
    piecesOf(height, Math.max(16, 2 * reach, height / (cores.count * 3))),
    ({ from, to }) => {
      const above = Math.min(from, reach);
      const below = Math.min(height - to, reach);
      return { values: values.map((v) => v.slice((from - above) * width, (to + below) * width)), above, below };
    },
    (r, { from }) => {
      const at = from * width;
      for (const k of ['up', 'down', 'upAt', 'downAt'] as const) marks[k].set(r.marks[k], at);
      for (const k of ['swing', 'highAt', 'lowAt'] as const) course[k].set(r.course[k], at);
      r.course.thirds.forEach((t, k) => course.thirds[k].set(t, at));
    },
    { onProgress: (p) => report(p, 'Following every place through the dates') },
  );
  if (hide) {
    for (const m of [marks.up, marks.down, course.swing, ...course.thirds]) for (let i = 0; i < size; i++) if (hide[i]) m[i] = NaN;
    for (const m of [marks.upAt, marks.downAt, course.highAt, course.lowAt]) for (let i = 0; i < size; i++) if (hide[i]) m[i] = 255;
  }
  return { marks, course, ordinary: shared.ordinary, steps };
}
