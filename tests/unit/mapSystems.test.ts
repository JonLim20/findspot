import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { distanceM, pixelToLngLat } from '../../src/core/geo';
import { writeGeoTiff } from '../../src/core/geotiffWrite';
import { aboutSystem, fromEpsg, fromGeoKeys, fromWkt } from '../../src/core/projection';
import { openRaster, rasterBox, readOntoGrid } from '../../src/core/raster';
import type { Grid, LngLat } from '../../src/core/types';

// Places in the middle of each system, from PROJ 9.8.
const PLACES: [number, string, LngLat, LngLat][] = JSON.parse(readFileSync(new URL('../files/numbered-map-systems.json', import.meta.url), 'utf8'));
const place = (epsg: number): { at: LngLat; truth: LngLat } => {
  const [, , at, truth] = PLACES.find(([code]) => code === epsg)!;
  return { at, truth };
};
const flat = (epsg: number): Record<string, unknown> => ({ GTModelTypeGeoKey: 1, ProjectedCSTypeGeoKey: epsg });

it.each(PLACES)('places EPSG:%i, %s, where it belongs', async (epsg, name, at, truth) => {
  const degrees = !/[/]|Grid/.test(name);
  const p = await fromGeoKeys(degrees ? { GTModelTypeGeoKey: 2, GeographicTypeGeoKey: epsg } : flat(epsg), at[1]);
  expect(distanceM(p.toLngLat(...at), truth)).toBeLessThan(25);
  expect(p.rough).toBe(false);
  expect(distanceM((await fromEpsg(epsg)).toLngLat(...at), truth)).toBeLessThan(25);
});

it('goes by the grid when an image names its geographic system too', async () => {
  const { at, truth } = place(27700);
  const p = await fromGeoKeys({ ...flat(27700), GeographicTypeGeoKey: 4277 }, at[1]);
  expect(distanceM(p.toLngLat(...at), truth)).toBeLessThan(25);
  expect(aboutSystem(p, 'image')).toMatch(/map system, EPSG:27700\. Findspot has moved it/);
  expect(aboutSystem(await fromGeoKeys(flat(2193), 0), 'image')).toBeNull();
});

it('reads a system that an image describes without a number', async () => {
  const { at, truth } = place(27700);
  const described = {
    GTModelTypeGeoKey: 1,
    ProjectedCSTypeGeoKey: 32767,
    GeographicTypeGeoKey: 32767,
    GeogSemiMajorAxisGeoKey: 6377563.396,
    GeogInvFlatteningGeoKey: 299.3249646,
    ProjectionGeoKey: 32767,
    ProjCoordTransGeoKey: 1,
    ProjNatOriginLatGeoKey: 49,
    ProjNatOriginLongGeoKey: -2,
    ProjScaleAtNatOriginGeoKey: 0.9996012717,
    ProjFalseEastingGeoKey: 400000,
    ProjFalseNorthingGeoKey: -100000,
    ProjLinearUnitsGeoKey: 9001,
  };
  for (const [more, name] of [
    [{ GeogCitationGeoKey: 'OSGB 1936' }, 'OSGB 1936'],
    [{ GeogCitationGeoKey: 'GCS Name = GCS_OSGB_1936|Datum = D_OSGB_1936|' }, 'OSGB 1936'],
    [{ GeogGeodeticDatumGeoKey: 6277 }, ''],
    [{ GeographicTypeGeoKey: 4277 }, ''],
  ] as const) {
    const p = await fromGeoKeys({ ...described, ...more }, at[1]);
    expect(distanceM(p.toLngLat(...at), truth), JSON.stringify(more)).toBeLessThan(25);
    expect(p.moved).toBe(name);
  }
  const unnamed = await fromGeoKeys(described, at[1]);
  expect(unnamed.rough).toBe(true);
  expect(aboutSystem(unnamed, 'image')).toMatch(/a few hundred metres off\. Saving it as WGS 84/);

  const feet = { ProjFalseEastingGeoKey: 400000 / 0.3048, ProjFalseNorthingGeoKey: -100000 / 0.3048, ProjLinearUnitsGeoKey: 9002, GeogCitationGeoKey: 'OSGB 1936' };
  const inFeet = await fromGeoKeys({ ...described, ...feet }, at[1]);
  expect(distanceM(inFeet.toLngLat(at[0] / 0.3048, at[1] / 0.3048), truth)).toBeLessThan(25);

  const [wkt, there, answer]: [string, LngLat, LngLat] = JSON.parse(readFileSync(new URL('../files/old-map-systems.json', import.meta.url), 'utf8'))[0];
  const arcgis = await fromGeoKeys({ GTModelTypeGeoKey: 1, GTCitationGeoKey: `ESRI PE String = ${wkt}`, ProjectedCSTypeGeoKey: 32767 }, there[1]);
  expect(distanceM(arcgis.toLngLat(...there), answer)).toBeLessThan(25);
});

it('follows grids that count towards the west and the south', async () => {
  const { at, truth } = place(2048);
  const east: LngLat = [-at[0], -at[1]];
  expect(distanceM((await fromGeoKeys(flat(2048), east[1])).toLngLat(...east), truth)).toBeLessThan(5);
  expect(distanceM((await fromEpsg(2048)).toLngLat(...east), truth)).toBeLessThan(5);
  const krovak = place(5514);
  expect(distanceM((await fromGeoKeys(flat(5513), krovak.at[1])).toLngLat(...krovak.at), krovak.truth)).toBeLessThan(25);
  await expect(fromGeoKeys(flat(5513), -krovak.at[1])).rejects.toThrow(/does not recognise/);
});

it('says so when it does not know a map system', async () => {
  // A number that the look-up lacks, a number that nobody gave out, a grid on Laborde's projection, grads, Namibia, and no number at all.
  for (const epsg of [27701, 1234, 29701, 4807, 29373, 32767]) await expect(fromGeoKeys({ ...flat(epsg), GeographicTypeGeoKey: 4326 }, 0), String(epsg)).rejects.toThrow(/does not recognise/);
  for (const epsg of [27701, 29701, 29373]) await expect(fromEpsg(epsg), String(epsg)).rejects.toThrow(/does not recognise/);
});

it('knows the shifts that proj4 lacks by name as well', () => {
  const wkt = 'GEOGCS["GCS_Korean_Datum_1985",DATUM["D_Korean_Datum_1985",SPHEROID["Bessel_1841",6377397.155,299.1528128]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
  const p = fromWkt(wkt);
  expect(p.moved).toBe('Korean Datum 1985');
  // PROJ puts this place at 127, 36.145.
  expect(distanceM(p.toLngLat(127.0020895, 36.1422), [127, 36.145])).toBeLessThan(60);
});

const WIDE: Pick<Grid, 'width' | 'height'> = { width: 40, height: 40 };
const file = async (grid: Grid): Promise<Blob> => {
  const data = new Uint8Array(grid.width * grid.height);
  // One bright pixel, right in the middle.
  data[20 * grid.width + 20] = 200;
  return new Blob([await writeGeoTiff({ grid, data, description: '' })]);
};

it('opens an image in an old national system where satellites see it', async () => {
  const { at, truth } = place(27700);
  const image = await openRaster(await file({ proj: '+proj=tmerc', epsg: 27700, left: at[0] - 205, top: at[1] + 205, resX: 10, resY: 10, ...WIDE }));
  expect(image.about).toMatch(/EPSG:27700/);
  const box = rasterBox(image);
  expect(distanceM([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], truth)).toBeLessThan(25);

  // Its bright pixel shows at the same place on a grid of longitude and latitude.
  const step = 0.0001;
  const onto: Grid = { proj: '+proj=longlat +datum=WGS84 +no_defs', epsg: 4326, left: truth[0] - 20.5 * step, top: truth[1] + 20.5 * step, resX: step, resY: step, width: 41, height: 41 };
  const [read] = await readOntoGrid(image, [0], onto);
  const lit = [...read.keys()].filter((i) => read[i] > 50);
  expect(lit.length).toBeGreaterThan(0);
  for (const i of lit) expect(distanceM(pixelToLngLat(onto, i % 41, Math.floor(i / 41)), truth)).toBeLessThan(30);
});

it('moves an image in old longitudes and latitudes too', async () => {
  const { at, truth } = place(4245);
  const step = 0.0001;
  const image = await openRaster(await file({ proj: '+proj=longlat', epsg: 4245, left: at[0] - 20.5 * step, top: at[1] + 20.5 * step, resX: step, resY: step, ...WIDE }));
  const onto: Grid = { proj: '+proj=longlat +datum=WGS84 +no_defs', left: truth[0] - 20.5 * step, top: truth[1] + 20.5 * step, resX: step, resY: step, width: 41, height: 41 };
  const [read] = await readOntoGrid(image, [0], onto);
  const lit = [...read.keys()].filter((i) => read[i] > 50);
  expect(lit.length).toBeGreaterThan(0);
  for (const i of lit) expect(distanceM(pixelToLngLat(onto, i % 41, Math.floor(i / 41)), truth)).toBeLessThan(30);
});

it('does not take metres for degrees', async () => {
  await expect(file({ proj: '+proj=longlat', epsg: 4326, left: 500000, top: 1500000, resX: 10, resY: 10, ...WIDE }).then((f) => openRaster(f))).rejects.toThrow(/its numbers are not/);
});
