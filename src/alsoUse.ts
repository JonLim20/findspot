import type { PcaResult } from './core/pca';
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

export const worthCounting = ({ components, explained }: Pick<PcaResult, 'components' | 'explained'>): Float32Array[] => components.filter((_, i) => explained[i] > NOTHING);

export interface MoreInputs {
  patterns: Float32Array[];
  /** One picture, or none. */
  slope: Float32Array[];
  also?: AlsoUsed;
  settings: Record<string, number | string>;
  credit?: string;
}

/** Works out or fetches whatever has been switched on for a method. Components are those of the same bands and the same ground. */
export async function moreInputs(of: Takes, scene: Scene, bands: Band[], hide: Uint8Array | null, signal: AbortSignal, report: (p: number | null, label: string) => void): Promise<MoreInputs> {
  const can = canUse(scene.bands);
  const wants = s.alsoUse[of];
  const out: MoreInputs = { patterns: [], slope: [], settings: {} };
  if (wants.patterns.value && can.patterns && bands.length > 1) {
    const r = await runJob('pca', { bands: bands.map((b) => b.data), hide, width: scene.grid.width, all: true }, report, signal);
    out.patterns = worthCounting(r);
    out.also = { patterns: out.patterns.length };
  }
  if (wants.slope.value && can.slope) {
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
