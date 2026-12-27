import type { BandKey, Scene } from './types';

/**
 * The three bands, or two, that together show the most: each varies a lot and none repeats another. This is the
 * measure of Sheffield (1985), the determinant of their variances and covariances. Bands are taken as they are, so a
 * band that hardly changes over the image counts for little.
 */
export function tellingBands(scene: Scene, count: 2 | 3): BandKey[] | null {
  const bands = scene.bands.filter((b) => b.key !== 'shade');
  if (bands.length <= count) return null;
  const n = bands[0].data.length;
  const step = Math.max(1, Math.floor(n / 20_000));
  const rows: number[][] = [];
  for (let i = 0; i < n; i += step) {
    if (scene.cloud?.[i]) continue;
    const row = bands.map((b) => b.data[i]);
    if (row.every(Number.isFinite)) rows.push(row);
  }
  if (rows.length < 50) return null;
  const mean = bands.map((_, b) => rows.reduce((a, r) => a + r[b], 0) / rows.length);
  const cov = bands.map((_, a) => bands.map((_, b) => rows.reduce((sum, r) => sum + (r[a] - mean[a]) * (r[b] - mean[b]), 0) / rows.length));
  let best: number[] = [];
  let most = 0;
  const weigh = (set: number[]): void => {
    const c = (i: number, j: number): number => cov[set[i]][set[j]];
    const d = count === 2 ? c(0, 0) * c(1, 1) - c(0, 1) ** 2 : c(0, 0) * (c(1, 1) * c(2, 2) - c(1, 2) ** 2) - c(0, 1) * (c(0, 1) * c(2, 2) - c(1, 2) * c(0, 2)) + c(0, 2) * (c(0, 1) * c(1, 2) - c(1, 1) * c(0, 2));
    if (d > most) [most, best] = [d, set];
  };
  for (let a = 0; a < bands.length; a++) for (let b = a + 1; b < bands.length; b++) if (count === 2) weigh([a, b]);
    else for (let c = b + 1; c < bands.length; c++) weigh([a, b, c]);
  // Longest wavelength first, so that it shows as red, the way the usual mixes do it.
  return best.length ? best.reverse().map((i) => bands[i].key) : null;
}

/** The coastal blue of Sentinel-2 has pixels of 60 m, where the other bands have 10 or 20 m. It is there to look at. */
export const tooCoarse = (sensorId: string, key: BandKey): boolean => sensorId === 'sentinel2' && key === 'coastal';

/** Bands that the methods leave out until the user puts them back, because they would blur the others. */
export const leftOutAtFirst = (scene: Scene): BandKey[] => scene.bands.map((b) => b.key).filter((k) => tooCoarse(scene.sensorId, k));
