import { computeMeasure, MEASURES, measureProblem, type Measure } from './measures';
import { percentiles } from './stats';
import type { BandKey, Scene } from './types';

/** What one place reflects, band by band, in the order of the scene's bands. */
export interface Reading {
  key: BandKey;
  label: string;
  value: number;
}

export interface Difference {
  /** The band in which the two places differ most. */
  band: { label: string; gap: number };
  /** The score that sets them furthest apart, or null when the image supports none. */
  score: { measure: Measure; a: number; b: number; gap: number } | null;
  /** True when nothing in this image tells the two places apart. */
  alike: boolean;
}

/** Below this share of the image's own range, a difference is too small to see on a map. */
const TOO_SMALL = 0.12;

const spreads = new WeakMap<Scene, Map<string, number>>();

/** The width of the middle 96% of a band or score over the whole image, which makes different ones comparable. */
function spread(scene: Scene, id: string, make: () => Float32Array): number {
  let known = spreads.get(scene);
  if (!known) spreads.set(scene, (known = new Map()));
  let v = known.get(id);
  if (v === undefined) {
    const [lo, hi] = percentiles(make(), [0.02, 0.98]);
    known.set(id, (v = hi - lo));
  }
  return v;
}

/** A thinned copy of the image, so that every score can be measured in a moment. */
function thin(scene: Scene): Pick<Scene, 'bands'> {
  const step = Math.max(1, Math.floor(scene.bands[0].data.length / 40_000));
  return { bands: scene.bands.map((b) => ({ ...b, data: b.data.filter((_, i) => i % step === 0 && !scene.cloud?.[i]) })) };
}

/**
 * Which band and which score tell two places apart best. A gap is given as a share of the range that the band or
 * score covers over the whole image, so 1 means as different as the darkest and the brightest ground here.
 */
export function compareReadings(scene: Scene, a: Reading[], b: Reading[]): Difference {
  let small: Pick<Scene, 'bands'> | null = null;
  const sample = (): Pick<Scene, 'bands'> => (small ??= thin(scene));
  const share = (d: number, range: number): number => (range > 0 ? Math.abs(d) / range : 0);
  const bands = a.map((x, i) => ({ label: x.label, gap: share(x.value - b[i].value, spread(scene, x.key, () => sample().bands.find((y) => y.key === x.key)!.data)) }));
  const pair: Pick<Scene, 'bands'> = { bands: a.map((x, i) => ({ key: x.key, label: x.label, data: Float32Array.of(x.value, b[i].value) })) };
  const scores = MEASURES.filter((m) => m.kinds.includes(scene.kind) && !measureProblem(m, scene) && m.needs.every((k) => a.some((x) => x.key === k)))
    .map((measure) => {
      const [va, vb] = computeMeasure(measure, pair);
      return { measure, a: va, b: vb, gap: share(va - vb, spread(scene, `score ${measure.id}`, () => computeMeasure(measure, sample()))) };
    })
    .filter((x) => Number.isFinite(x.gap))
    .sort((x, y) => y.gap - x.gap);
  const band = bands.reduce((best, x) => (x.gap > best.gap ? x : best));
  const score = scores[0] ?? null;
  return { band, score, alike: band.gap < TOO_SMALL && (score?.gap ?? 0) < TOO_SMALL };
}
