import { dot, stepsFrom, type Spread } from './spread';

/** What one click on the map says about a material: the average of the pixels it covers. */
export interface MaterialClick {
  id: number;
  values: number[];
}

/** Reads a click with its eight neighbours, or alone. Null when nothing there can be read. */
export function readClick(bands: Float32Array[], blocked: (i: number) => boolean, width: number, height: number, at: { col: number; row: number }, wide: boolean): number[] | null {
  const reach = wide ? 1 : 0;
  const sum = bands.map(() => 0);
  let n = 0;
  for (let row = Math.max(0, at.row - reach); row <= Math.min(height - 1, at.row + reach); row++) {
    for (let col = Math.max(0, at.col - reach); col <= Math.min(width - 1, at.col + reach); col++) {
      const i = row * width + col;
      if (blocked(i) || !bands.every((b) => Number.isFinite(b[i]))) continue;
      bands.forEach((b, k) => (sum[k] += b[i]));
      n++;
    }
  }
  return n ? sum.map((v) => v / n) : null;
}

export const averageOf = (list: number[][]): number[] => list[0].map((_, b) => list.reduce((sum, v) => sum + v[b], 0) / list.length);

/** 'amount' is the matched filter and 'kind' the adaptive cosine estimator. */
export type MatchBy = 'amount' | 'kind';

/**
 * Scores every pixel for one material against the usual ground of the image.
 *
 * The matched filter follows the amount: 0 on the usual ground, 1 where a pixel is like the clicks, and in between
 * roughly the share of the pixel that the material fills. The adaptive cosine estimator (ACE) follows the kind: 1
 * where a pixel differs from the usual ground in the same way as the clicks, however faintly, and 0 where it differs in
 * another way.
 */
export function matchMaterial(bands: Float32Array[], mask: Uint8Array, spread: Spread, target: number[], by: MatchBy): Float32Array {
  const d = bands.length;
  const { mean, whiten } = spread;
  const t = stepsFrom(spread, target);
  const strength = dot(t, t);
  // Both scores need how far a pixel goes in the direction of the material, which is one weighted sum of its bands.
  const weights = mean.map((_, b) => whiten.reduce((sum, w, c) => sum + w[b] * t[c], 0));
  const out = new Float32Array(mask.length).fill(NaN);
  const v = new Float64Array(d);
  for (let i = 0; i < out.length; i++) {
    if (!mask[i]) continue;
    let along = 0;
    for (let b = 0; b < d; b++) along += weights[b] * (v[b] = bands[b][i] - mean[b]);
    if (by === 'amount') {
      out[i] = along / strength;
      continue;
    }
    let far = 0;
    for (const w of whiten) {
      let y = 0;
      for (let b = 0; b < d; b++) y += w[b] * v[b];
      far += y * y;
    }
    out[i] = far > 0 ? along / Math.sqrt(strength * far) : 0;
  }
  return out;
}

/**
 * How far the material stands from the usual ground, in the amounts by which the ground varies. Where there is none of
 * it, the matched filter still wanders by about one divided by this.
 */
export const standsOut = (spread: Spread, target: number[]): number => {
  const t = stepsFrom(spread, target);
  return Math.sqrt(dot(t, t));
};

/** Below this likeness to the other clicks, a click probably shows something else. */
const ODD_ONE = 0.35;
/** And only when the others agree at least this well among themselves. */
const AGREE = 0.6;

/** Clicks that are unlike all the others, which often means that something else was clicked by mistake. */
export function oddClicks(spread: Spread, clicks: MaterialClick[]): number[] {
  if (clicks.length < 3) return [];
  const steps = clicks.map((c) => stepsFrom(spread, c.values));
  const likeness = (i: number, among: number[]): number => {
    const others = averageOf(among.filter((j) => j !== i).map((j) => steps[j]));
    return dot(steps[i], others) / (Math.sqrt(dot(steps[i], steps[i]) * dot(others, others)) || 1);
  };
  const all = clicks.map((_, i) => i);
  const odd = all.filter((i) => likeness(i, all) < ODD_ONE);
  const rest = all.filter((i) => !odd.includes(i));
  // When most disagree there is no telling which are the mistakes.
  if (!odd.length || rest.length < 2 || odd.length > clicks.length / 3) return [];
  return rest.reduce((sum, i) => sum + likeness(i, rest), 0) / rest.length >= AGREE ? odd.map((i) => clicks[i].id) : [];
}
