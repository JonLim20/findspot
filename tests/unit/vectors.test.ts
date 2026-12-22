import { readFileSync } from 'node:fs';
import { DOMParser } from '@xmldom/xmldom';
import { strToU8, zipSync } from 'fflate';
import { beforeAll, expect, it, vi } from 'vitest';
import { distanceM } from '../../src/core/geo';
import { fromEpsg, fromWkt } from '../../src/core/projection';
import { areasOf, boxOf, outsideMask, roomAround, sayContents, shapesOf } from '../../src/core/vectors';
import type { Grid, LngLat } from '../../src/core/types';
import { readVectorFiles } from '../../src/sources/vectors';

// The browser fetches this part from the site, and Node has it on disk.
vi.mock('../../src/sources/sqlite', async () => {
  const start = (await import('sql.js')).default;
  const { Database } = await start();
  return { openDatabase: async (b: Uint8Array) => new Database(b) };
});
beforeAll(() => {
  const quiet = class extends DOMParser {
    constructor() {
      super({ onError: (level, message) => { if (level !== 'warning') throw new Error(message); } });
    }
  };
  Object.assign(globalThis, { DOMParser: quiet });
});

const file = (name: string, data: string | Uint8Array) => {
  const bytes = typeof data === 'string' ? strToU8(data) : data;
  return { name, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer };
};
const stored = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(`../files/${name}`, import.meta.url)));
const read = (name: string, data: string | Uint8Array) => readVectorFiles([file(name, data)]);

/** As Google Earth writes it, with a prefix that it forgot to declare and an ampersand that it should have escaped. */
const KML = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document><name>My places</name>
  <Style id="a"><LineStyle><color>ff00ffff</color></LineStyle></Style>
  <Folder><name>Survey</name>
    <Placemark><name>Phnom Bakheng</name><description><![CDATA[Hill & temple<br>]]></description><gx:balloonVisibility>1</gx:balloonVisibility><Point><coordinates>103.8562,13.4238,65</coordinates></Point></Placemark>
    <Placemark><name>Zone A & B</name><styleUrl>#a</styleUrl><MultiGeometry>
      <Point><coordinates>103.867,13.4125</coordinates></Point>
      <Polygon><outerBoundaryIs><LinearRing><coordinates>103.859,13.4055,0 103.875,13.4055,0 103.875,13.4195,0 103.859,13.4195,0 103.859,13.4055,0</coordinates></LinearRing></outerBoundaryIs>
        <innerBoundaryIs><LinearRing><coordinates>103.8615,13.4075,0 103.8725,13.4075,0 103.8725,13.417,0 103.8615,13.417,0 103.8615,13.4075,0</coordinates></LinearRing></innerBoundaryIs></Polygon>
    </MultiGeometry></Placemark>
    <Placemark><name>Walked edge</name><LineString><coordinates>103.80,13.40 103.81,13.40 103.81,13.41 103.80,13.40</coordinates></LineString></Placemark>
    <Placemark><name>Empty</name></Placemark>
  </Folder>
</Document></kml>`;

it('reads KML, with the flaws that Google Earth forgives', async () => {
  const { layers, failed } = await read('My places.kml', KML);
  expect(failed).toEqual([]);
  const [l] = layers;
  expect([l.name, l.format, l.notes]).toEqual(['My places', 'KML', []]);
  expect(sayContents(l.features)).toBe('1 area, 1 line, 2 points');
  expect(l.features.map((f) => f.name)).toEqual(['Phnom Bakheng', 'Zone A & B', 'Zone A & B', 'Walked edge']);
  expect(l.features[0].shape).toEqual({ type: 'Point', coordinates: [103.8562, 13.4238] });
  expect(l.features[1].shape.type).toBe('Polygon');
  expect(l.features[1].shape.coordinates).toHaveLength(2);
  expect(l.box).toEqual([103.8, 13.4, 103.875, 13.4238]);
});

it('reads KML whose tags all carry a prefix, and KML in another encoding', async () => {
  const prefixed = KML.replace(/<(\/?)(?=[A-Z])/g, '<$1kml:').replace('<kml xmlns=', '<kml:kml xmlns:kml=').replace('</kml>', '</kml:kml>');
  expect((await read('a.kml', prefixed)).layers[0].features).toHaveLength(4);
  const wide = Uint8Array.from([0xff, 0xfe, ...[...KML.replace('UTF-8', 'UTF-16')].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]);
  expect((await read('a.kml', wide)).layers[0].features).toHaveLength(4);
  const latin = Uint8Array.from(KML.replace('UTF-8', 'ISO-8859-1').replace('Phnom', 'Phnôm'), (c) => c.charCodeAt(0));
  expect((await read('a.kml', latin)).layers[0].features[0].name).toBe('Phnôm Bakheng');
});

it('reads KMZ and names it after the file outside', async () => {
  const kmz = zipSync({ 'doc.kml': strToU8(KML), 'files/icon.png': strToU8('x') });
  const { layers } = await read('Survey 2026.kmz', kmz);
  expect(layers.map((l) => [l.name, l.format, l.features.length])).toEqual([['Survey 2026', 'KMZ', 4]]);
});

it('says why a KML has nothing to show', async () => {
  const wrap = (x: string): string => `<kml xmlns="http://www.opengis.net/kml/2.2"><Document>${x}</Document></kml>`;
  expect((await read('a.kml', wrap('<NetworkLink><Link><href>http://x.test/y.kml</href></Link></NetworkLink>'))).failed[0]).toMatch(/kept somewhere else/);
  expect((await read('a.kml', wrap('<GroundOverlay><Icon><href>a.png</href></Icon><LatLonBox><north>1</north><south>0</south><east>1</east><west>0</west></LatLonBox></GroundOverlay>'))).failed[0]).toMatch(/only pictures/);
  expect((await read('a.kml', wrap('<name>Nothing</name>'))).failed[0]).toMatch(/no points, lines or areas/);
  expect((await read('a.kml', KML.slice(0, 900))).failed[0]).toMatch(/damaged or incomplete/);
});

it('reads a zipped shapefile in an old national system and moves it to where satellites see it', async () => {
  const { layers, failed } = await read('moats.zip', stored('moats-indian-1960.zip'));
  expect(failed).toEqual([]);
  const [l] = layers;
  expect([l.name, l.format, l.features.map((f) => f.name)]).toEqual(['moats_indian1960', 'Shapefile', ['Angkor Wat moat', 'Ängkor Thom ប្រាសាទ']]);
  const [west, south, east, north] = l.box;
  // Without the shift it would lie about 440 m away.
  expect(distanceM([west, south], [103.8435, 13.4055])).toBeLessThan(2);
  expect(distanceM([east, north], [103.875, 13.456])).toBeLessThan(2);
  expect(l.features[0].shape.coordinates).toHaveLength(2);
  expect(l.notes[0]).toMatch(/old map system, Indian 1960/);
});

it('puts the parts of a shapefile together, and asks for what is missing', async () => {
  const { unzipSync } = await import('fflate');
  const parts = Object.entries(unzipSync(stored('moats-indian-1960.zip'))).map(([n, b]) => file(n.replace('survey/', ''), b));
  const all = await readVectorFiles(parts);
  expect(all.failed).toEqual([]);
  expect(all.layers.map((l) => l.features.length)).toEqual([2]);
  const pick = (...ends: string[]) => readVectorFiles(parts.filter((p) => ends.some((e) => p.name.endsWith(e))));
  expect((await pick('.dbf', '.prj')).failed[0]).toMatch(/only one part of a shapefile/);
  expect((await pick('.shp')).failed[0]).toMatch(/not in longitude and latitude/);
});

it('reads every layer of a GeoPackage, each in its own projection', async () => {
  const { layers, failed } = await read('survey.gpkg', stored('survey.gpkg'));
  expect(failed).toEqual([]);
  expect(layers.map((l) => [l.name, sayContents(l.features), l.features[0].name])).toEqual([['enclosures', '2 areas', 'Angkor Wat moat'], ['temples', '3 points', 'Phnom Bakheng']]);
  expect(distanceM([layers[0].box[0], layers[0].box[1]], [103.8435, 13.4055])).toBeLessThan(0.1);
  expect(layers[1].features[0].shape).toEqual({ type: 'Point', coordinates: [103.8562, 13.4238] });
  // As QGIS leaves it while it has the file open.
  const open = stored('survey.gpkg');
  open[18] = open[19] = 2;
  expect((await read('survey.gpkg', open)).layers[0].notes[0]).toMatch(/still has this file open/);
});

it('reads GPX', async () => {
  const gpx = '<?xml version="1.0"?><gpx version="1.1" creator="GPS" xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="13.41" lon="103.86"><name>Sherds</name></wpt><trk><name>Walk 1</name><trkseg><trkpt lat="13.41" lon="103.86"/><trkpt lat="13.42" lon="103.87"/></trkseg></trk></gpx>';
  const { layers } = await read('walk.gpx', gpx);
  expect([layers[0].format, sayContents(layers[0].features)]).toEqual(['GPX', '1 line, 1 point']);
  expect(layers[0].features.map((f) => f.name).sort()).toEqual(['Sherds', 'Walk 1']);
});

it('reads GeoJSON of every kind', async () => {
  const point = { type: 'Point', coordinates: [103.86, 13.41] };
  for (const data of [point, { type: 'Feature', properties: null, geometry: point }, { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { a: 1 }, geometry: point }, { type: 'Feature', properties: {}, geometry: null }] }]) {
    expect((await read('a.geojson', JSON.stringify(data))).layers[0].features).toHaveLength(1);
  }
  const utm = { type: 'FeatureCollection', crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::32648' } }, features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [376000, 1484000] } }] };
  const [lng, lat] = (await read('a.json', JSON.stringify(utm))).layers[0].box;
  expect(distanceM([lng, lat], [103.85463, 13.421172])).toBeLessThan(1);
  expect((await read('a.json', JSON.stringify({ ...utm, crs: undefined }))).failed[0]).toMatch(/not in longitude and latitude/);
  expect((await read('recipe.json', '{"made_with":"Findspot"}')).failed[0]).toMatch(/is not GeoJSON/);
  expect((await read('a.dxf', '0\nSECTION')).failed[0]).toMatch(/cannot read “a.dxf”/);
});

it('knows old map systems by name and by number', async () => {
  // Positions from PROJ, for a place in each system.
  const cases: [string, LngLat, LngLat, number][] = JSON.parse(readFileSync(new URL('../files/old-map-systems.json', import.meta.url), 'utf8'));
  for (const [wkt, at, truth, within] of cases) {
    const p = fromWkt(wkt);
    expect(distanceM(p.toLngLat(...at), truth), wkt.slice(0, 60)).toBeLessThan(within);
    expect(p.rough, wkt.slice(0, 60)).toBe(false);
  }
  expect(fromWkt(cases[0][0].replaceAll('OSGB', 'Lost')).rough).toBe(true);
  expect(() => fromWkt('LOCAL_CS["Site grid"]')).toThrow(/does not recognise/);
  expect(distanceM((await fromEpsg(3148)).toLngLat(...cases[6][1]), cases[6][2])).toBeLessThan(1);
  await expect(fromEpsg(999999)).rejects.toThrow(/does not recognise/);
});

const GRID: Grid = { proj: '+proj=longlat +datum=WGS84 +no_defs', left: 0, top: 10, resX: 1, resY: 1, width: 10, height: 10 };
const square = (a: number, b: number, c: number, d: number): LngLat[] => [[a, b], [c, b], [c, d], [a, d], [a, b]];

it('marks what lies outside the areas, holes and all', () => {
  const { outside, inside } = outsideMask(GRID, [[square(1, 1, 7, 7), square(3, 3, 5, 5)], [square(6, 6, 9, 9)]]);
  // 36 minus 4 for the hole, plus 9, minus the 1 that both cover.
  expect(inside).toBe(40);
  expect(outside.reduce((a, b) => a + b, 0)).toBe(60);
  const at = (x: number, y: number): number => outside[(9 - y) * 10 + x];
  expect([at(0, 0), at(1, 1), at(4, 4), at(8, 8), at(9, 9)]).toEqual([1, 0, 1, 0, 1]);
  expect(outsideMask(GRID, [[square(-5, -5, 20, 20)]]).inside).toBe(100);
  expect(outsideMask(GRID, [[square(20, 20, 30, 30)]]).inside).toBe(0);
});

it('takes a closed line for an area, and leaves room around a small one', () => {
  const ring = square(1, 1, 2, 2);
  expect(areasOf({ type: 'LineString', coordinates: ring })).toEqual([[ring]]);
  expect(areasOf({ type: 'LineString', coordinates: ring.slice(0, 4) })).toEqual([]);
  expect(areasOf({ type: 'Point', coordinates: [1, 1] })).toEqual([]);
  const b = roomAround(boxOf([{ type: 'Point', coordinates: [103.86, 13.41] }]));
  expect(distanceM([b[0], 13.41], [b[2], 13.41])).toBeCloseTo(1000, -2);
  expect(shapesOf({ type: 'Point', coordinates: [500000, 1] }, (x, y) => [x, y])).toEqual({ shapes: [], lost: 1 });
});
