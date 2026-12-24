import { DOMParser } from '@xmldom/xmldom';
import { strToU8 } from 'fflate';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { placesFound, sampleAreas } from '../../src/alike';
import { distanceM, pixelToLngLat } from '../../src/core/geo';
import { marksGeoJson, marksKml, samplesGeoJson, samplesKml, type Mark } from '../../src/core/samples';
import type { Grid, LngLat, Spot } from '../../src/core/types';
import { boxOf } from '../../src/core/vectors';
import { addLayer } from '../../src/layers';
import { readVectorFiles } from '../../src/sources/vectors';
import * as s from '../../src/state';

beforeAll(() => {
  Object.assign(globalThis, { DOMParser });
});

/** 4 by 4 km at Angkor, in pixels of 10 m. */
const grid: Grid = { proj: '+proj=utm +zone=48 +datum=WGS84 +units=m +no_defs', epsg: 32648, left: 374000, top: 1486000, resX: 10, resY: 10, width: 400, height: 400 };
/** Each suggested place is a square of 24 pixels, so 240 m. */
const spot = (id: number, col: number, row: number, rest: Partial<Spot>): Spot => ({ id, lngLat: pixelToLngLat(grid, col, row), areaM2: 240 ** 2, score: 0.61234, verdict: null, round: 1, ...rest });
const reopened = async (name: string, text: string) => {
  const bytes = strToU8(text);
  const { layers, failed } = await readVectorFiles([{ name, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer }]);
  expect(failed).toEqual([]);
  return layers.flatMap((l) => l.features);
};
const corners = (m: Mark): LngLat[] => (m.shape as GeoJSON.Polygon).coordinates[0] as LngLat[];
/** Positive for a ring that runs anticlockwise, as GeoJSON asks of the outside of an area. */
const turn = (ring: LngLat[]): number => ring.slice(1).reduce((sum, [x, y], i) => sum + (ring[i][0] * y - x * ring[i][1]), 0);

describe('the files of Find alike', () => {
  beforeEach(() => {
    s.layers.value = [];
    s.scene.value = { grid, bands: [], kind: 'optical', units: 'reflectance', date: '2026-01-02' } as never;
    const [west, south] = pixelToLngLat(grid, 100, 130);
    const [east, north] = pixelToLngLat(grid, 124, 106);
    s.wanted.value = [
      { id: 71, box: [west, south, east, north] },
      // Marked on another image, far away.
      { id: 72, box: [-1.9, 51.1, -1.8, 51.2] },
    ];
    addLayer({ method: 'alike', title: 'Places like the example', settings: { picture: 'Natural colour, 2 January 2026' }, kind: 'score', grid } as never);
    s.spots.value = [spot(1, 200, 200, { verdict: 'right', round: 0 }), spot(2, 300, 80, { verdict: 'wrong' }), spot(3, 50, 350, { round: 2 })];
  });

  it('hold the examples in this image and the answers as sample areas', () => {
    const list = sampleAreas();
    expect(list.map((m) => [m.name, m.properties.class, m.properties.likeness])).toEqual([
      ['Example 1', 'Like the example', null],
      ['Place 1', 'Like the example', 0.6123],
      ['Place 2', 'Not like it', 0.6123],
    ]);
    expect(list.every((m) => m.properties.use === 'training')).toBe(true);
    expect(boxOf([list[0].shape])).toEqual(s.wanted.value[0].box);
  });

  it('hold every place with its answer and the round it was listed in', () => {
    expect(placesFound().map((m) => [m.name, m.properties.your_answer, m.properties.listed_in, m.properties.square_side_m])).toEqual([
      ['Place 1', 'right', 'an earlier search', 240],
      ['Place 2', 'wrong', 'round 1', 240],
      ['Place 3', 'not checked', 'round 2', 240],
    ]);
  });

  it('put each square around its place, as large as the example', () => {
    for (const [i, m] of placesFound().entries()) {
      const ring = corners(m);
      expect(ring).toHaveLength(5);
      expect(ring[4]).toEqual(ring[0]);
      expect(distanceM(ring[0], ring[1])).toBeCloseTo(240, -1);
      expect(distanceM(ring[1], ring[2])).toBeCloseTo(240, -1);
      const middle: LngLat = [(ring[0][0] + ring[2][0]) / 2, (ring[0][1] + ring[2][1]) / 2];
      expect(distanceM(middle, s.spots.value[i].lngLat)).toBeLessThan(0.1);
    }
    for (const m of [...placesFound(), ...sampleAreas()]) expect(turn(corners(m)), m.name).toBeGreaterThan(0);
  });

  it('open again from both formats, in the same place and with the same table', async () => {
    for (const list of [sampleAreas(), placesFound()]) {
      const fromJson = await reopened('a.geojson', marksGeoJson(list));
      // KML gathers them by group, so the order can differ.
      const fromKml = await reopened('a.kml', marksKml(list, 'Find alike'));
      expect(fromJson.map((f) => f.name)).toEqual(list.map((m) => m.name));
      expect(fromKml).toHaveLength(list.length);
      for (const m of list) {
        for (const f of [fromJson, fromKml].map((all) => all.find((x) => x.name === m.name)!)) {
          boxOf([f.shape]).forEach((v, k) => expect(v).toBeCloseTo(boxOf([m.shape])[k], 6));
          for (const [k, v] of Object.entries(m.properties)) if (v !== null) expect(String(f.properties[k]), `${m.name}, ${k}`).toBe(String(v));
        }
      }
    }
  });
});

it('keeps the files of the accuracy window as they were', () => {
  const list = [{ name: 'Forest & scrub', color: '#155a30', use: 'testing' as const, from: 'clicked', shape: { type: 'Point' as const, coordinates: [103.85, 13.42] } }];
  expect(JSON.parse(samplesGeoJson(list)).features[0].properties).toEqual({ class: 'Forest & scrub', use: 'testing', color: '#155a30', source: 'clicked' });
  expect(samplesKml(list, 'Samples')).toContain('<Placemark><name>Forest &#38; scrub</name><styleUrl>#c0</styleUrl><ExtendedData><Data name="class"><value>Forest &#38; scrub</value></Data><Data name="use"><value>testing</value></Data><Data name="color"><value>#155a30</value></Data><Data name="source"><value>clicked</value></Data></ExtendedData><Point>');
});
