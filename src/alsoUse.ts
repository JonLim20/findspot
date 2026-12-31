import type { Patterns, PcaResult } from './core/pca';
import type { TaughtModel } from './core/model';
import type { AlsoUsed, Band, Scene } from './core/types';
import { slopeFor } from './relief';
import { HEIGHTS_CREDIT } from './sources/heights';
import * as s from './state';
import { runJob } from './worker/client';

/** What Teach and Shapes can be given besides the bands: every component of a PCA, and the slope of the ground. */

export type Takes = keyof typeof s.alsoUse;

/** With one band there is nothing to mix, and an image of heights has its slope among the bands already. */
export const canUse = (bands: Pick<Band, 'key'>[]): { patterns: boolean; slope: boolean } => ({ patterns: bands.length > 1, slope: !bands.some((b) => b.key === 'slope') });

/** Shares below this are only the rounding of bands that say the same. On a common scale they would count as much as the rest. */
const NOTHING = 1e-6;

export const worthCounting = <T extends Pick<PcaResult, 'components' | 'explained' | 'loadings'>>(r: T): T => {
  const holds = (_: unknown, i: number): boolean => r.explained[i] > NOTHING;
  return { ...r, components: r.components.filter(holds), loadings: r.loadings.filter(holds) };
};

export interface MoreInputs {
  patterns: Float32Array[];
  /** The amounts that made them, for a model that is saved. */
  amounts: Patterns | null;
  /** One picture, or none. */
  slope: Float32Array[];
  also?: AlsoUsed;
  settings: Record<string, number | string>;
  credit?: string;
}

/**
 * Works out or fetches whatever has been switched on for a method. Components are those of the same bands and the same
 * ground, unless a trained model brings its own: a component found anew here could show something else.
 */
export async function moreInputs(of: Takes, scene: Scene, bands: Band[], hide: Uint8Array | null, signal: AbortSignal, report: (p: number | null, label: string) => void, model: Pick<TaughtModel, 'patterns' | 'slope'> | null = null): Promise<MoreInputs> {
  const can = canUse(scene.bands);
  const wants = s.alsoUse[of];
  const out: MoreInputs = { patterns: [], amounts: null, slope: [], settings: {} };
  const data = bands.map((b) => b.data);
  if (model?.patterns) {
    out.patterns = await runJob('components', { bands: data, hide, known: model.patterns }, report, signal);
    out.amounts = model.patterns;
  } else if (!model && wants.patterns.value && can.patterns && bands.length > 1) {
    const { components, loadings, mean, sd } = worthCounting(await runJob('pca', { bands: data, hide, width: scene.grid.width, all: true }, report, signal));
    out.patterns = components;
    out.amounts = { loadings, mean, sd };
  }
  if (out.amounts) out.also = { patterns: out.patterns.length };
  if (model ? model.slope : wants.slope.value && can.slope) {
    const { steep, detail } = await slopeFor(scene.grid, signal, report);
    // Open sea has no heights. It is level, and leaving it out would tear a hole in the map.
    out.slope = [steep.map((v) => (v === v ? v : 0))];
    out.also = { ...out.also, slope: detail };
    out.credit = `Heights: ${HEIGHTS_CREDIT.name}`;
  }
  out.settings = settingsOf(out.also);
  return out;
}

/** The same for the record that is saved with a result. */
export const settingsOf = (also: AlsoUsed = {}): Record<string, number | string> => ({
  ...(also.patterns && { pca_components: also.patterns }),
  ...(also.slope && { slope_from: { national: 'surveys of the country', satellite: 'satellite heights, 30 m apart', enough: 'heights as fine as the pixels' }[also.slope] }),
});
