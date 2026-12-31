import { percentiles } from './stats';

export interface ChangeResult {
  /** Later minus earlier, after removing any shift shared by the whole area. */
  difference: Float32Array;
  /** 1 strong drop, 2 drop, 3 no clear change, 4 rise, 5 strong rise, 0 no data. */
  labels: Uint8Array;
  /** Shift shared by the whole area, such as a greener season. */
  shift: number;
  /** Difference beyond which change is reported. */
  threshold: number;
}

/** Compares a score on two dates. "Strict" from 1 (report small changes) to 5 (only clear ones). */
export function findChange(before: Float32Array, after: Float32Array, mask: Uint8Array, options: { strict: number; floor: number; removeShift: boolean }): ChangeResult {
  const n = mask.length;
  const difference = new Float32Array(n).fill(NaN);
  for (let i = 0; i < n; i++) if (mask[i]) difference[i] = after[i] - before[i];
  const [median] = percentiles(difference, [0.5]);
  const shift = options.removeShift ? median : 0;
  for (let i = 0; i < n; i++) difference[i] -= shift;
  const spreadOf = new Float32Array(n);
  const centre = options.removeShift ? 0 : median;
  for (let i = 0; i < n; i++) spreadOf[i] = Math.abs(difference[i] - centre);
  // Median absolute deviation: ordinary variation, not inflated by the changes being looked for.
  const usual = 1.4826 * percentiles(spreadOf, [0.5])[0];
  const threshold = Math.max(options.floor, usual * options.strict);
  const labels = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const v = difference[i];
    if (v !== v) continue;
    // Where nothing varies at all, the limit is 0, and a place that stayed the same has still not changed.
    labels[i] = v === 0 ? 3 : v <= -2 * threshold ? 1 : v <= -threshold ? 2 : v < threshold ? 3 : v < 2 * threshold ? 4 : 5;
  }
  return { difference, labels, shift, threshold };
}
