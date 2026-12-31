import { lngLatToPixel } from './geo';
import { bandOf, computeMeasure, MEASURES, measureProblem, type Measure } from './measures';
import { percentiles } from './stats';
import type { Band, BandKey, LngLat, Scene } from './types';

/** What one place reflects, band by band, in the order of the scene's bands. */
export interface Reading {
  key: BandKey;
  label: string;
  value: number;
}

/** What a place reflects in the bands that were read later, which a spot does not hold. */
export function moreAt(scene: Scene, at: LngLat): Reading[] {
  const p = lngLatToPixel(scene.grid, at);
  return p ? (scene.more ?? []).map((b) => ({ key: b.key, label: b.label, value: b.data[p.row * scene.grid.width + p.col] })) : [];
}

/** What a spot reflects in every band that the image has by now. */
export const readingsOf = (scene: Scene, spot: { at: LngLat; values: Reading[] }): Reading[] => [...spot.values, ...moreAt(scene, spot.at)];

export interface Difference {
  /** The band in which the two places differ most. */
  band: { label: string; gap: number };
  /** The score that sets them furthest apart, or null when the image supports none. */
  score: Gap | null;
  /** True when nothing in this image tells the two places apart. */
  alike: boolean;
}

/** Below this share of the image's own range, a difference is too small to see on a map. */
const TOO_SMALL = 0.12;

const ranges = new WeakMap<Scene, Map<string, [number, number]>>();
const thinned = new WeakMap<Scene, Pick<Scene, 'bands' | 'more'>>();

/** Where the middle 96% of a band or score over the whole image begins and ends, which makes different ones comparable. */
function rangeOf(scene: Scene, id: string, make: (small: Pick<Scene, 'bands' | 'more'>) => Float32Array, cut = 0.02): [number, number] {
  let known = ranges.get(scene);
  if (!known) ranges.set(scene, (known = new Map()));
  let v = known.get(id);
  if (!v) known.set(id, (v = percentiles(make(thin(scene)), [cut, 1 - cut], null, 10_000) as [number, number]));
  return v;
}

/** The same for one band. */
export const bandRange = (scene: Scene, key: BandKey): [number, number] => rangeOf(scene, key, (small) => bandOf(small, key)!.data);

/** The same for a score, or less of it for one that jumps far off on a few pixels. */
export const usualRange = (scene: Scene, m: Measure): [number, number] => m.usualStyle?.range ?? rangeOf(scene, `score ${m.id}`, (small) => computeMeasure(m, small), m.usualStyle?.cut);

/** A thinned copy of the image, so that every score can be measured in a moment. */
function thin(scene: Scene): Pick<Scene, 'bands' | 'more'> {
  let small = thinned.get(scene);
  if (!small || small.more?.length !== scene.more?.length) {
    const step = Math.max(1, Math.floor(scene.bands[0].data.length / 40_000));
    const some = (b: Band): Band => ({ ...b, data: b.data.filter((_, i) => i % step === 0 && !scene.cloud?.[i]) });
    small = { bands: small?.bands ?? scene.bands.map(some), more: scene.more?.map(some) };
    thinned.set(scene, small);
  }
  return small;
}

export interface Gap {
  measure: Measure;
  a: number;
  b: number;
  /** The gap between the two places, as a share of the range that the score covers over the whole image. */
  gap: number;
  /** The part of it that shows on a map, where whatever lies beyond that range takes the colour of its end. 1 is from one end to the other. */
  seen: number;
}

const share = (d: number, [lo, hi]: [number, number]): number => (hi > lo ? Math.abs(d) / (hi - lo) : 0);

/** How far each score sets two places apart, the furthest first. Scores that this image or one of the places cannot support are left out. */
export function gapsBetween(scene: Scene, list: Measure[], a: Reading[], b: Reading[]): Gap[] {
  const pair: Pick<Scene, 'bands'> = { bands: a.map((x, i) => ({ key: x.key, label: x.label, data: Float32Array.of(x.value, b[i].value) })) };
  return list
    .filter((m) => m.kinds.includes(scene.kind) && !measureProblem(m, scene) && m.needs.every((k) => a.some((x) => x.key === k)))
    .map((measure) => {
      const [va, vb] = computeMeasure(measure, pair);
      const [lo, hi] = usualRange(scene, measure);
      const held = (v: number): number => Math.min(hi, Math.max(lo, v));
      return { measure, a: va, b: vb, gap: share(va - vb, [lo, hi]), seen: share(held(va) - held(vb), [lo, hi]) };
    })
    .filter((x) => Number.isFinite(x.gap))
    .sort((x, y) => y.gap - x.gap);
}

/**
 * Which band and which score tell two places apart best. A gap is given as a share of the range that the band or
 * score covers over the whole image, so 1 means as different as the darkest and the brightest ground here.
 */
export function compareReadings(scene: Scene, a: Reading[], b: Reading[]): Difference {
  const bands = a.map((x, i) => ({ label: x.label, gap: share(x.value - b[i].value, rangeOf(scene, x.key, (small) => bandOf(small, x.key)!.data)) }));
  const band = bands.reduce((best, x) => (x.gap > best.gap ? x : best));
  const score = gapsBetween(scene, MEASURES, a, b)[0] ?? null;
  return { band, score, alike: band.gap < TOO_SMALL && (score?.gap ?? 0) < TOO_SMALL };
}
