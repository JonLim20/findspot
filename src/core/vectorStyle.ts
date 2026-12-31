import type { LngLat } from './types';
import { areasOf, boxOf, nameColumn, type Rings, type Shape, type VectorFeature, type VectorLayer } from './vectors';

/** How the user's own points, lines and areas look. The map, the key and the saved picture all draw from here. */

export type Stroke = 'solid' | 'dashed' | 'dotted';
export type Mark = 'circle' | 'square' | 'triangle' | 'diamond' | 'star' | 'cross';
/** Nothing, the names that the file gives, or one of its columns. */
export type Labels = 'none' | 'names' | `column ${string}`;

/** Lengths are in pixels of the screen. */
export interface VectorStyle {
  /** Of points, lines and the outlines of areas. */
  color: string;
  stroke: Stroke;
  /** Of lines and outlines. Areas can do without an outline, and then it is 0. */
  width: number;
  /** Null for the same colour as the outline. */
  fillColor: string | null;
  /** 0 leaves an area open, and 1 hides what lies below it. */
  fillStrength: number;
  mark: Mark;
  /** How wide a point is once the map is close enough. */
  size: number;
  labels: Labels;
}

/** All but the colour, which differs from file to file. */
export const USUAL_LOOK: Omit<VectorStyle, 'color'> = { stroke: 'solid', width: 2.2, fillColor: null, fillStrength: 0.06, mark: 'circle', size: 11, labels: 'none' };

/** Fields lie side by side in their thousands, so they get a thin line and nothing inside that would tint the image. */
export const FIELDS_LOOK: Omit<VectorStyle, 'color'> = { ...USUAL_LOOK, width: 1.2, fillStrength: 0 };

export const looksUsual = (l: VectorStyle, usual = USUAL_LOOK): boolean => (Object.keys(usual) as (keyof typeof usual)[]).every((k) => l[k] === usual[k]);

export const fillOf = (l: VectorStyle): string => l.fillColor ?? l.color;

/** The dark edge that keeps every colour in sight on bright ground. How much wider it is than a line, and how wide around a point. */
export const EDGE = { color: '#12282d', line: 2.3, lineStrength: 0.5, mark: 1.5 };

/** How much wider the dark edge is than a line. Seen from far, thousands of fields side by side would be nothing but edges, so theirs are thinner. */
export const edgeOf = (l: { fields?: unknown }): number => (l.fields ? 1.1 : EDGE.line);
/** For the same reason the lines of fields shrink as the map moves away. This is what is left of them where a whole image fits on the screen. */
export const FIELDS_AFAR = 0.75;

export const LABEL = { size: 13, color: '#12282d', halo: '#ffffff', haloWidth: 1.8 };

/** How long the strokes of a line and the gaps between them are, or null for a line without gaps. Round ends make every stroke longer by the width of the line. */
export function dashes(stroke: Stroke, width: number): [number, number] | null {
  if (stroke === 'solid' || !width) return null;
  return stroke === 'dashed' ? [2.5 * width + 2, 2 * width + 3] : [0, 1.6 * width + 3];
}

/** Points on a circle, the first at the top. */
const around = (n: number, r: (i: number) => number): [number, number][] => Array.from({ length: n }, (_, i) => [r(i) * Math.sin((2 * Math.PI * i) / n), -r(i) * Math.cos((2 * Math.PI * i) / n)]);

/** The corners of each mark, around 0 with y down. A circle of radius 1 looks about as large as each of them. */
const CORNERS: Record<Exclude<Mark, 'circle'>, [number, number][]> = {
  square: [[-0.88, -0.88], [0.88, -0.88], [0.88, 0.88], [-0.88, 0.88]],
  triangle: around(3, () => 1.25).map(([x, y]) => [x, y + 0.2]),
  diamond: around(4, () => 1.2),
  star: around(10, (i) => (i % 2 ? 0.58 : 1.35)),
  cross: [[-0.36, -1.1], [0.36, -1.1], [0.36, -0.36], [1.1, -0.36], [1.1, 0.36], [0.36, 0.36], [0.36, 1.1], [-0.36, 1.1], [-0.36, 0.36], [-1.1, 0.36], [-1.1, -0.36], [-0.36, -0.36]],
};
export const MARKS: Mark[] = ['circle', 'square', 'triangle', 'diamond', 'star', 'cross'];

/** The corners of a mark, or null for a circle. */
export const cornersOf = (mark: Mark): [number, number][] | null => (mark === 'circle' ? null : CORNERS[mark]);

/** Radius of a mark in its picture, before the map brings it to size. */
export const MARK_RADIUS = 12;

/**
 * The picture of a mark for the map, which holds the distance to its edge instead of colours. The map can then give it
 * any colour, size and edge. 191 is the edge itself, and 8 pixels are the whole range of a byte.
 */
export function markPicture(mark: Exclude<Mark, 'circle'>): { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> } {
  const corners = CORNERS[mark].map(([x, y]) => [x * MARK_RADIUS, y * MARK_RADIUS]);
  const across = 2 * Math.ceil(1.4 * MARK_RADIUS + 8);
  const data = new Uint8ClampedArray(across * across * 4);
  for (let i = 0; i < across * across; i++) {
    const [x, y] = [(i % across) + 0.5 - across / 2, Math.floor(i / across) + 0.5 - across / 2];
    let near = Infinity;
    let inside = false;
    corners.forEach(([ax, ay], k) => {
      const [bx, by] = corners[(k + 1) % corners.length];
      const along = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
      near = Math.min(near, Math.hypot(x - ax - along * (bx - ax), y - ay - along * (by - ay)));
      if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside;
    });
    data[i * 4 + 3] = Math.round(255 * (0.75 - (inside ? -near : near) / 8));
  }
  return { width: across, height: across, data };
}

export type VectorKind = 'area' | 'line' | 'point';

/** What there is to style in a layer. */
export function kindsIn(features: VectorFeature[]): Set<VectorKind> {
  return new Set(features.map((f) => (/Polygon/.test(f.shape.type) ? 'area' : /Line/.test(f.shape.type) ? 'line' : 'point')));
}

/** What Google Earth and togeojson note about the look of a place, and not about the place. */
const ABOUT_LOOK = /^(@.*|styleUrl|style(Map)?Hash|(stroke|fill|icon|label)(-.*)?|visibility|tessellate|extrude|altitudeMode)$/;
/** Beyond this a menu is no way to find anything. */
const MOST_COLUMNS = 60;

const text = (v: unknown): string => {
  if (v === null || v === undefined || typeof v === 'object') return '';
  const plain = (typeof v === 'number' ? String(Number(v.toPrecision(10))) : String(v)).replace(/\s+/g, ' ').trim();
  return plain.length > 60 ? `${plain.slice(0, 59).trimEnd()}…` : plain;
};

/** What can stand beside the features of a layer: their names, if they have any, and every column with something to read. */
export function labelChoices({ features }: Pick<VectorLayer, 'features'>): Labels[] {
  const columns = new Set<string>();
  const names = features.some((f) => f.name);
  // The names came from one of the columns, and once is enough.
  const known = names ? nameColumn(features.map((f) => f.properties)) : null;
  for (const f of features) for (const [k, v] of Object.entries(f.properties)) if (k !== known && !columns.has(k) && !ABOUT_LOOK.test(k) && text(v)) columns.add(k);
  return ['none', ...(names ? (['names'] as const) : []), ...[...columns].slice(0, MOST_COLUMNS).map((c): Labels => `column ${c}`)];
}

export interface Label {
  text: string;
  at: LngLat;
  /** Beside a point, so that both can be seen. On a line or an area it stands in the middle. */
  beside: boolean;
}

/** Scripts whose letters join, change places or run from right to left, such as Arabic and Khmer. The map draws letter by letter and gets them wrong, so it is given a picture of the whole label. */
export const needsShaping = (t: string): boolean => /[\u0590-\u0dff\u0f00-\u109f\u1780-\u18af\u1900-\u1cff\ua800-\ua8ff\ua930-\uabff\ufb1d-\ufdff\ufe70-\ufefc]/.test(t);

/** One label for each thing in the file, however many parts it has. An area that comes with a point for its name is one thing. */
export function labelsOf({ features, labels }: Pick<VectorLayer, 'features'> & Pick<VectorStyle, 'labels'>): Label[] {
  if (labels === 'none') return [];
  const things = new Map<object, VectorFeature>();
  for (const f of features) if (!things.has(f.properties) || f.shape.type === 'Point') things.set(f.properties, f);
  return [...things.values()].flatMap((f) => {
    const says = labels === 'names' ? text(f.name) : text(f.properties[labels.slice('column '.length)]);
    return says ? [{ text: says, at: middleOf(f.shape), beside: /Point/.test(f.shape.type) }] : [];
  });
}

/** A place on a shape that stands for all of it: inside its largest area, or halfway along its longest line. */
export function middleOf(shape: Shape): LngLat {
  if (shape.type === 'Point') return shape.coordinates as LngLat;
  if (shape.type === 'MultiPoint') return shape.coordinates[0] as LngLat;
  const areas = areasOf(shape);
  if (areas.length) return within(largest(areas, (a) => Math.abs(sizeOf(a[0]))));
  const lines = (shape.type === 'LineString' ? [shape.coordinates] : (shape as GeoJSON.MultiLineString).coordinates) as LngLat[][];
  return halfway(largest(lines, lengthOf));
}

const largest = <T>(list: T[], size: (x: T) => number): T => list.reduce((a, b) => (size(b) > size(a) ? b : a));
const step = (l: LngLat[], i: number): number => Math.hypot((l[i][0] - l[i - 1][0]) * Math.cos((l[i][1] * Math.PI) / 180), l[i][1] - l[i - 1][1]);
const lengthOf = (l: LngLat[]): number => l.reduce((n, _, i) => (i ? n + step(l, i) : 0), 0);
const sizeOf = (r: LngLat[]): number => r.reduce((n, [x, y], i) => (i ? n + (r[i - 1][0] - r[0][0]) * (y - r[0][1]) - (x - r[0][0]) * (r[i - 1][1] - r[0][1]) : 0), 0) / 2;

function halfway(l: LngLat[]): LngLat {
  let left = lengthOf(l) / 2;
  for (let i = 1; i < l.length; i++) {
    const d = step(l, i);
    if (d >= left && d > 0) return [l[i - 1][0] + ((l[i][0] - l[i - 1][0]) * left) / d, l[i - 1][1] + ((l[i][1] - l[i - 1][1]) * left) / d];
    left -= d;
  }
  return l[0];
}

/** The middle of the longest stretch that lies inside, on a line from west to east halfway up. The centre of gravity could fall in a hole or a bend. */
function within(rings: Rings): LngLat {
  const [west, south, east, north] = boxOf([{ type: 'Polygon', coordinates: rings }]);
  const y = (south + north) / 2;
  const at: number[] = [];
  for (const r of rings) for (let i = 1; i < r.length; i++) if (r[i - 1][1] > y !== r[i][1] > y) at.push(r[i - 1][0] + ((y - r[i - 1][1]) / (r[i][1] - r[i - 1][1])) * (r[i][0] - r[i - 1][0]));
  at.sort((a, b) => a - b);
  let best: [number, number] = [(west + east) / 2, 0];
  for (let k = 0; k + 1 < at.length; k += 2) if (at[k + 1] - at[k] > best[1]) best = [(at[k] + at[k + 1]) / 2, at[k + 1] - at[k]];
  return [best[0], y];
}
