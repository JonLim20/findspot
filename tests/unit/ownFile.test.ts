import { describe, expect, it } from 'vitest';
import { writeGeoTiff } from '../../src/core/geotiffWrite';
import { projForEpsg } from '../../src/core/geo';
import { ownTags, readOwn, sayOwnWhen, type OwnFile } from '../../src/core/ownFile';
import type { Grid } from '../../src/core/types';
import { viewsFor } from '../../src/core/views';
import { loadLocal, openLocal } from '../../src/sources/local';

const grid: Grid = { proj: projForEpsg(32648)!, epsg: 32648, left: 372800, top: 1487900, resX: 10, resY: 10, width: 60, height: 50 };
const ramp = (k: number): Float32Array => Float32Array.from({ length: 3000 }, (_, i) => k + i / 3000);
const save = async (own: OwnFile, data: Uint8Array | Float32Array | Float32Array[], names: string[], description = 'Test. Made with Findspot 1.'): Promise<Blob> => new Blob([await writeGeoTiff({ grid, data, names, description, about: ownTags(own) })]);
/** Opens a file that was given another name meanwhile. */
const open = async (file: Blob) => {
  const image = await openLocal(file, 'renamed.tif');
  return { image, scene: await loadLocal(image, image.guess.layout, null) };
};

describe('files that Findspot saved', () => {
  it('open with their name and date, and not as heights', async () => {
    const { image, scene } = await open(await save({ name: 'PCA component 2', holds: 'amounts', from: '2026-01-02' }, ramp(-1), ['PCA component 2']));
    expect(image.guess.layout.kind).toBe('optical');
    expect(image.guess.own).toMatchObject({ name: 'PCA component 2', holds: 'amounts' });
    expect(sayOwnWhen(image.guess.own!)).toBe(', from an image of 2 January 2026');
    expect([scene.date, scene.units, scene.kind]).toEqual(['2026-01-02', 'raw', 'optical']);
    expect(scene.bands.map((b) => [b.key, b.label])).toEqual([['band1', 'PCA component 2']]);
    expect(scene.bands[0].data[1500]).toBeCloseTo(-0.5, 3);
    expect(viewsFor(scene)[0].name).toBe('PCA component 2');
  });

  it('do not mistake a name for a colour of light', async () => {
    const { scene } = await open(await save({ name: 'Redness', holds: 'amounts', from: '2026-01-02' }, ramp(0), ['Redness']));
    expect(scene.bands[0].key).toBe('band1');
    const { image } = await open(await save({ name: 'Unmix, all materials', holds: 'amounts' }, [ramp(0), ramp(1), ramp(2)], ['Share of Green plants', 'Share of Red soil', 'Misfit']));
    expect(image.guess.layout).toMatchObject({ bands: ['band1', 'band2', 'band3'], names: ['Share of Green plants', 'Share of Red soil', 'Misfit'] });
  });

  it('say so when their numbers are labels', async () => {
    const { image } = await open(await save({ name: '6 groups', holds: 'labels', from: '2020-01-14', to: '2026-01-02' }, new Uint8Array(3000).map((_, i) => i % 6), ['6 groups']));
    expect(image.guess.notes.join()).toMatch(/label and not an amount/);
    expect(image.guess.date).toBeNull();
    expect(sayOwnWhen(image.guess.own!)).toBe(', from images between 14 January 2020 and 2 January 2026');
  });

  it('bring back an image with its bands, reflectance and heights included', async () => {
    const s2 = await open(await save({ name: 'Angkor', holds: 'image', from: '2026-01-02', bands: ['blue', 'nirNarrow', 'swir1'] }, [ramp(0), ramp(0), ramp(0)], ['Blue', 'Narrow near-infrared', 'Shortwave infrared (SWIR 1)'], 'Angkor. Surface reflectance, 0 to 1. Made with Findspot 1.'));
    expect(s2.scene.bands.map((b) => b.key)).toEqual(['blue', 'nirNarrow', 'swir1']);
    expect([s2.scene.units, s2.scene.date]).toEqual(['reflectance', '2026-01-02']);
    const dem = await open(await save({ name: 'Heights', holds: 'image', bands: ['height', 'slope', 'relief'] }, [ramp(10), ramp(0), ramp(0)], ['Height', 'Steepness', 'Local relief']));
    expect([dem.scene.kind, dem.scene.units]).toEqual(['elevation', 'metres']);
    expect(dem.scene.bands.map((b) => b.key)).toEqual(['height', 'slope', 'relief', 'shade']);
  });

  it('are known by their description when they are older', () => {
    const old = (d: string) => readOwn({ Software: 'Findspot', ImageDescription: d });
    expect(old('PCA component 2 (principal component analysis).  Image: Sentinel-2 2026-01-02. Made with Findspot 0.1.0.')).toMatchObject({ name: 'PCA component 2', holds: 'amounts', from: '2026-01-02' });
    expect(old('6 groups (k-means). 1 = Water; 2 = Forest Image: Sentinel-2 2025-01-01 to 2025-12-31. Contains data. Made with Findspot 0.1.0.')).toMatchObject({ name: '6 groups', holds: 'labels', from: '2025-01-01', to: '2025-12-31' });
    // The image itself names its bands already.
    expect(old('Angkor, 2 January 2026. Surface reflectance, 0 to 1. Copernicus. Made with Findspot 0.1.0.')).toBeNull();
    expect(readOwn({ Software: 'GDAL', ImageDescription: 'PCA (x). Image: y 2026-01-02. ' })).toBeNull();
  });
});
