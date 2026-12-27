import { expect, it } from 'vitest';
import type { LngLat } from '../../src/core/types';
import type { Shape, VectorFeature } from '../../src/core/vectors';
import { cornersOf, dashes, fillOf, labelChoices, labelsOf, looksUsual, markPicture, MARK_RADIUS, MARKS, middleOf, needsShaping, USUAL_LOOK } from '../../src/core/vectorStyle';

const box = (w: number, s: number, e: number, n: number): LngLat[] => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const feature = (name: string, shape: Shape, properties: Record<string, unknown> = {}): VectorFeature => ({ name, shape, properties });

it('puts a label where it stands for the whole shape', () => {
  expect(middleOf({ type: 'Point', coordinates: [1, 2] })).toEqual([1, 2]);
  expect(middleOf({ type: 'Polygon', coordinates: [box(0, 0, 4, 2)] })).toEqual([2, 1]);
  // A moat has its middle in the hole, so the label goes on the wider side of the ring.
  const moat = middleOf({ type: 'Polygon', coordinates: [box(0, 0, 10, 10), box(1, 1, 7, 9)] });
  expect(moat).toEqual([8.5, 5]);
  // Of several areas, the largest one.
  expect(middleOf({ type: 'MultiPolygon', coordinates: [[box(0, 0, 1, 1)], [box(10, 0, 16, 4)]] })).toEqual([13, 2]);
  // Halfway along a line, not at a corner of it, and on the longest of several.
  expect(middleOf({ type: 'LineString', coordinates: [[0, 0], [1, 0], [4, 0]] })).toEqual([2, 0]);
  expect(middleOf({ type: 'MultiLineString', coordinates: [[[0, 0], [1, 0]], [[0, 5], [6, 5]]] })[0]).toBeCloseTo(3);
  // A line that closes is an area to the eye.
  expect(middleOf({ type: 'LineString', coordinates: box(0, 0, 2, 2) })).toEqual([1, 1]);
});

it('labels each thing in a file once', () => {
  const zone = { name: 'Zone A' };
  const features = [
    feature('Zone A', { type: 'Polygon', coordinates: [box(0, 0, 4, 2)] }, zone),
    feature('Zone A', { type: 'Point', coordinates: [1, 1.5] }, zone),
    feature('Zone A', { type: 'Point', coordinates: [9, 9] }, { name: 'Zone A' }),
    feature('', { type: 'Point', coordinates: [3, 3] }),
  ];
  expect(labelsOf({ features, labels: 'none' })).toEqual([]);
  // The point that a KML placemark gives for the name decides where it stands.
  expect(labelsOf({ features, labels: 'names' })).toEqual([
    { text: 'Zone A', at: [1, 1.5], beside: true },
    { text: 'Zone A', at: [9, 9], beside: true },
  ]);
});

it('offers the columns that hold something to read, and leaves out how Google Earth drew them', () => {
  const at: Shape = { type: 'Point', coordinates: [0, 0] };
  const features = [
    feature('Mound', at, { Name: 'Mound', styleUrl: '#a', styleHash: '1f', 'icon-scale': 1.1, stroke: '#f00', description: { '@type': 'html', value: '<b>x</b>' }, Period: '', depth_m: 0.30000000000000004 }),
    feature('', at, { Period: `Iron\n  Age ${'x'.repeat(80)}`, 'column of names': 'yes' }),
  ];
  expect(labelChoices({ features })).toEqual(['none', 'names', 'column depth_m', 'column Period', 'column column of names']);
  expect(labelsOf({ features, labels: 'column depth_m' }).map((l) => l.text)).toEqual(['0.3']);
  expect(labelsOf({ features, labels: 'column column of names' }).map((l) => l.text)).toEqual(['yes']);
  const [long] = labelsOf({ features, labels: 'column Period' });
  expect(long.text).toMatch(/^Iron Age x+…$/);
  expect(long.text).toHaveLength(60);
  expect(labelChoices({ features: [feature('', at)] })).toEqual(['none']);
});

it('knows which scripts the map cannot write letter by letter', () => {
  for (const t of ['ប្រាសាទ', 'تل حلف', 'תל מגידו', 'मोहनजोदड़ो', 'ပုဂံ']) expect(needsShaping(t), t).toBe(true);
  for (const t of ['Ängkor Thom', 'Đông Sơn', 'Кносс', 'Κνωσός', '殷墟', 'อยุธยา', '']) expect(needsShaping(t), t).toBe(false);
});

it('knows the usual look, and fills areas in the colour of their outline until told otherwise', () => {
  const look = { ...USUAL_LOOK, color: '#ff4fa3' };
  expect(looksUsual({ ...look, color: '#000000' })).toBe(true);
  expect(looksUsual({ ...look, mark: 'star' })).toBe(false);
  expect(fillOf(look)).toBe('#ff4fa3');
  expect(fillOf({ ...look, fillColor: '#00ff00' })).toBe('#00ff00');
});

it('keeps gaps open between strokes, whatever the width of the line', () => {
  expect(dashes('solid', 3)).toBeNull();
  expect(dashes('dashed', 0)).toBeNull();
  // Round ends, and the dark edge around them, reach into the gap.
  for (const w of [0.6, 2.2, 8]) for (const kind of ['dashed', 'dotted'] as const) expect(dashes(kind, w)![1]).toBeGreaterThan(w + 2);
});

it('draws every mark as distances to its edge', () => {
  for (const mark of MARKS) {
    if (mark === 'circle') continue;
    const { width, height, data } = markPicture(mark);
    expect(data).toHaveLength(width * height * 4);
    const at = (x: number, y: number): number => data[(Math.floor(height / 2 + y * MARK_RADIUS) * width + Math.floor(width / 2 + x * MARK_RADIUS)) * 4 + 3];
    expect(at(0, 0), mark).toBeGreaterThan(191);
    // The edge has room all around, or the map would cut it off.
    for (let i = 0; i < width; i++) for (const k of [i, (height - 1) * width + i, i * width, i * width + width - 1]) expect(data[k * 4 + 3], mark).toBeLessThan(10);
    // About as much of each is seen as of a circle of radius 1.
    const seen = data.filter((v, i) => i % 4 === 3 && v >= 191).length / MARK_RADIUS ** 2;
    expect(seen, mark).toBeGreaterThan(1.9);
    expect(seen, mark).toBeLessThan(3.6);
    // Away from the edge, one pixel is an eighth of the range.
    const corners = cornersOf(mark)!;
    expect(Math.max(...corners.flat().map(Math.abs)) * MARK_RADIUS + 8).toBeLessThanOrEqual(width / 2 + 1);
  }
});
