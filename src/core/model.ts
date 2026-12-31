import { deflateSync, inflateSync } from 'fflate';
import { list, seasonGap } from './describe';
import { familiarGround, type Familiar, type TrainingSet, type Trees } from './forest';
import { readFormula } from './formula';
import type { Sorting } from './kmeans';
import { MEASURES, type Measure } from './measures';
import { Calculation, readNotes, TREES } from './onnx';
import type { Patterns } from './pca';
import { PRINT_NUMBERS } from './prints';
import { PlainError } from './raster';
import { BIAS, REACH, SNIPPET_BANDS, SNIPPET_SIDE, SNIPPETS, type Snippets } from './snippets';
import { quoted, SAY_UNITS } from './spectra';
import { pairsOf, type Machine } from './svm';
import type { BandKey, Scene, SensorKind, Units } from './types';

/**
 * What Teach or Group learned, as a file. The file is an ONNX model that holds the whole calculation, from the bands of
 * an image to its classes, so that other programs can run it. Notes in the same file hold what Findspot needs to open it
 * again, along with the examples it learned from, so that it can go on learning.
 */

export interface Learnt {
  /** What it learned with. */
  trees?: Trees;
  machine?: Machine;
  /** How much each feature counts when a pixel is compared with the examples. */
  weights: number[];
}

interface Common {
  /** Every band of the image it learned from, in the order of Findspot's own file of bands. */
  bands: { key: BandKey; label: string }[];
  /** The bands that it looks at. */
  used: BandKey[];
  image: { sensorId: string; sensorName: string; kind: SensorKind; units: Units; date: string | null; /** Side of a pixel in metres on the ground. */ pixel: number; /** The same as other programs know it: in metres on the map, which many map systems stretch a little. */ onMap: number };
  /** ISO date on which it was made. */
  saved: string;
  classes: { name: string; color: string }[];
}

export interface TaughtModel extends Common {
  method: 'teach';
  /** Scores that are worked out from the bands first. */
  measures: string[];
  /** The darkest and brightest value of each band, for telling grey levels apart. Null when it did not look at how rough and even the ground is. */
  scale: [number, number][] | null;
  /** The components of a principal component analysis that it learned from as well, in the amounts they had there. Null when it did not. */
  patterns: Patterns | null;
  /** Whether it learned from the slope of the ground, which comes as one more band after those of the image. */
  slope: boolean;
  /** What it holds against every place to see texture. Null when it did not. */
  snippets: Snippets | null;
  /** The year of the fingerprints it learned from. */
  prints: number | null;
  learnt: Learnt;
  /** The pixels it learned from. */
  training: TrainingSet;
  /** Images that gave some of these pixels before the last one did, in words. */
  before: string[];
  confusion: number[][];
  importance: number[];
  /** The setting of a support vector machine, and the clicks that it learned from. */
  setting?: { cost: number; clicks: number };
}

export interface GroupModel extends Common {
  method: 'group';
  sorting: Sorting;
  /** The class of each centre, from 0. Groups that the user joined share one. */
  of: number[];
}

export type SavedModel = TaughtModel | GroupModel;

/** The indices that help Teach to learn from few examples. */
export const HELPERS = ['ndvi', 'ndwi', 'bsi', 'gli', 'rvi'];

export const measuresOf = (m: Pick<TaughtModel, 'measures'>): Measure[] => m.measures.map((id) => MEASURES.find((x) => x.id === id)!);

const numbered = (n: number, name: (i: string) => string): string[] => Array.from({ length: n }, (_, i) => name(String(i + 1).padStart(2, '0')));

export const patternName = (i: number): string => `PCA component ${i + 1}`;
export const SLOPE_NAME = 'Slope of the ground';

/** Values that go into each decision, in order. */
export const featureNames = (m: Pick<TaughtModel, 'bands' | 'used' | 'measures' | 'scale' | 'patterns' | 'slope' | 'snippets' | 'prints'>): string[] => [
  ...m.used.map((k) => m.bands.find((b) => b.key === k)!.label),
  ...measuresOf(m).map((x) => x.name),
  ...(m.scale ? ['How rough the ground looks', 'How even the ground looks'] : []),
  ...(m.patterns?.loadings.map((_, i) => patternName(i)) ?? []),
  ...(m.slope ? [SLOPE_NAME] : []),
  ...(m.snippets ? [...numbered(SNIPPETS, (i) => `Like snippet ${i}`), ...numbered(SNIPPETS, (i) => `Unlike snippet ${i}`)] : []),
  ...(m.prints ? Array.from({ length: PRINT_NUMBERS }, (_, i) => `Fingerprint ${i + 1}`) : []),
];

/** Short names of the same values for the head of a table. The fingerprints have the names that their makers gave them. */
const columnNames = (m: TaughtModel): string[] => [
  ...m.used, ...m.measures, ...(m.scale ? ['texture_rough', 'texture_even'] : []), ...(m.patterns?.loadings.map((_, i) => `pca_${i + 1}`) ?? []), ...(m.slope ? ['slope'] : []), ...(m.snippets ? [...numbered(SNIPPETS, (i) => `like_snippet_${i}`), ...numbered(SNIPPETS, (i) => `unlike_snippet_${i}`)] : []),
  ...(m.prints ? Array.from({ length: PRINT_NUMBERS }, (_, i) => `A${String(i).padStart(2, '0')}`) : []),
];

/** Every pixel that taught the model, with its class, as a table that any other program can learn from. It holds no positions. */
export function writeTraining(m: TaughtModel): string {
  const { x, y, group, features: F } = m.training;
  const rows = [`class,class_id,example,${columnNames(m).join(',')}`];
  y.forEach((c, i) => rows.push([quoted(m.classes[c].name), c + 1, group[i] + 1, ...Array.from(x.subarray(i * F, (i + 1) * F), (v) => String(Number(v.toPrecision(7))))].join(',')));
  return `${rows.join('\r\n')}\r\n`;
}

/** How many clicks taught each class. */
export function clicksPerClass(t: TrainingSet): number[] {
  const seen = Array.from({ length: t.classes }, () => new Set<number>());
  t.y.forEach((c, i) => seen[c].add(t.group[i]));
  return seen.map((x) => x.size);
}

// ---------- The calculation ----------

/** Side of the piece of an image that the model takes at a time, in pixels. */
export const TILE = 512;
/** Examples that every pixel is compared with at once. More would be faster and take more memory. */
const AT_ONCE = 64;
/** Larger than any decimal of 32 bits that is not endless. */
const ENDLESS = 3.4028234663852886e38;
/** To the end, for a step that cuts something short. */
const END = 2 ** 31 - 1;

const ordered = new Float32Array(1);
const orderedBits = new Int32Array(ordered.buffer);
/** A threshold as the decimal it stands for. The other way round is "inOrder" in forest.ts. */
function asDecimal(threshold: number): number {
  orderedBits[0] = threshold ^ ((threshold >> 31) & 0x7fffffff);
  return ordered[0];
}

/** The calculation up to the features: their names in the file, and which pixels have all of them. */
function prepare(g: Calculation, m: SavedModel): { x: string; ok: string; shape: string } {
  const prints = m.method === 'teach' && m.prints !== null;
  const slope = m.method === 'teach' && m.slope;
  const all = m.bands.length + (slope ? 1 : 0);
  const input = g.input('bands', 'float', ['batch', all + (prints ? PRINT_NUMBERS : 0), TILE, TILE], `Bands in this order: ${m.bands.map((b) => b.label).join(', ')}${slope ? ', and then the slope of the ground in degrees' : ''}${prints ? `, and then the ${PRINT_NUMBERS} numbers of the AlphaEarth embeddings` : ''}. Units: ${m.image.units}.`);
  const finite = (v: string): string => {
    // Something that is not a number is not below anything either.
    const each = g.cast(g.step('LessOrEqual', [g.step('Abs', [v]), g.constant('float', [], [ENDLESS])]), 'float');
    return g.step('Greater', [g.step('ReduceMin', [each], { axes: [1], keepdims: 1 }), g.constant('float', [], [0.5])]);
  };
  const used = g.step('Gather', [input, g.sizes(...m.used.map((k) => m.bands.findIndex((b) => b.key === k)))], { axis: 1 });
  let ok = finite(used);
  if (m.image.kind !== 'elevation') {
    // Many programs fill the edges of an image with zeros.
    const brightest = g.step('ReduceMax', [g.step('Abs', [used])], { axes: [1], keepdims: 1 });
    ok = g.step('And', [ok, g.step('Greater', [brightest, g.constant('float', [], [0])])]);
  }
  const zero = g.constant('float', [], [0]);
  const kept = (v: string, where: string): string => g.step('Where', [where, v, zero]);
  const bands = kept(used, ok);
  const features = [bands];
  if (m.method === 'teach') {
    const one = new Map(m.used.map((k, i) => [k, g.cast(g.step('Gather', [bands, g.sizes(i)], { axis: 1 }), 'double')]));
    const seen = ok;
    for (const measure of measuresOf(m)) {
      const v = g.cast(score(g, measure, (k) => one.get(k)!), 'float');
      const has = finite(v);
      features.push(kept(v, has));
      ok = g.step('And', [ok, has]);
    }
    if (m.scale) features.push(...roughAndEven(g, m.used.map((k) => one.get(k)!), m.scale, seen));
    if (m.patterns) features.push(kept(mixed(g, bands, m.patterns), seen));
    if (slope) {
      const v = g.step('Gather', [input, g.sizes(all - 1)], { axis: 1 });
      // Places without heights, such as open sea, count as level.
      features.push(kept(v, finite(v)));
    }
    if (m.snippets) features.push(...likeSnippets(g, bands, m.snippets, seen));
    if (prints) {
      const v = g.step('Slice', [input, g.sizes(all), g.sizes(all + PRINT_NUMBERS), g.sizes(1)]);
      const has = finite(v);
      features.push(kept(v, has));
      ok = g.step('And', [ok, has]);
    }
  }
  const together = g.step('Transpose', [features.length > 1 ? g.step('Concat', features, { axis: 1 }) : features[0]], { perm: [0, 2, 3, 1] });
  const count = m.method === 'teach' ? m.training.features : m.used.length;
  return {
    x: g.step('Reshape', [together, g.sizes(-1, count)]),
    ok,
    shape: g.step('Slice', [g.step('Shape', [together]), g.sizes(0), g.sizes(3), g.sizes(0)]),
  };
}

const STEPS: Record<string, string> = { '+': 'Add', '-': 'Sub', '*': 'Mul', '/': 'Div', '^': 'Pow', neg: 'Neg', sqrt: 'Sqrt', abs: 'Abs', ln: 'Log', exp: 'Exp', tanh: 'Tanh', min: 'Min', max: 'Max' };

function score(g: Calculation, m: Measure, band: (k: BandKey) => string): string {
  return readFormula(m.typed).fold<string>({ number: g.double, band, sum: (op, of) => g.step(STEPS[op], of) });
}

/** The same as "texture" in texture.ts, with the scale of the image that the model learned from. */
function roughAndEven(g: Calculation, bands: string[], scale: [number, number][], seen: string): string[] {
  const n = bands.length;
  let grey = g.constant('float', [], [0]);
  bands.forEach((b, i) => {
    const [lo, hi] = scale[i];
    const level = g.step('Div', [g.step('Sub', [b, g.double(lo)]), g.double((hi - lo || 1) * n)]);
    const share = g.step('Min', [g.double(1 / n), g.step('Max', [g.double(0), level])]);
    grey = g.cast(g.step('Add', [g.cast(grey, 'double'), share]), 'float');
  });
  const levels = g.step('Min', [g.double(31), g.step('Floor', [g.step('Mul', [g.cast(grey, 'double'), g.double(32)])])]);
  const has = g.cast(seen, 'double');
  /** Contrast, likeness and whether there is a neighbour at all, on average over 5 x 5 pixels. */
  const along = (axis: 2 | 3): { rough: string; even: string; has: string } => {
    const next = (v: string): string => g.step('Slice', [v, g.sizes(1), g.sizes(END), g.sizes(axis)]);
    const own = (v: string): string => g.step('Slice', [v, g.sizes(0), g.sizes(-1), g.sizes(axis)]);
    const both = g.step('Mul', [own(has), next(has)]);
    const apart = g.step('Sub', [own(levels), next(levels)]);
    const contrast = g.step('Mul', [apart, apart]);
    const alike = g.cast(g.cast(g.step('Div', [g.double(1), g.step('Add', [g.double(1), contrast])]), 'float'), 'double');
    // The last row or column has no neighbour. Two more pixels on every side make room for the square.
    const edge = [0, 0, 2, 2, 0, 0, 2, 2];
    edge[axis + 4]++;
    let sums = g.step('Pad', [g.step('Concat', [g.step('Mul', [contrast, both]), g.step('Mul', [alike, both]), both], { axis: 1 }), g.sizes(...edge)]);
    for (const over of [2, 3]) sums = g.step('Sum', [-4, -3, -2, -1, 0].map((to, from) => g.step('Slice', [sums, g.sizes(from), g.sizes(to || END), g.sizes(over)])));
    const part = (i: number): string => g.step('Gather', [sums, g.sizes(i)], { axis: 1 });
    const count = g.step('Max', [part(2), g.double(1)]);
    const mean = (i: number): string => g.cast(g.cast(g.step('Div', [part(i), count]), 'float'), 'double');
    const room = [0, 0, 0, 0, 0, 0, 0, 0];
    room[axis + 4] = 1;
    return { rough: mean(0), even: mean(1), has: g.step('Pad', [both, g.sizes(...room)]) };
  };
  const right = along(3);
  const below = along(2);
  const count = g.step('Max', [g.step('Add', [right.has, below.has]), g.double(1)]);
  const mean = (a: string, b: string): string => g.cast(g.step('Div', [g.step('Add', [g.step('Mul', [a, right.has]), g.step('Mul', [b, below.has])]), count]), 'float');
  return [g.cast(g.step('Sqrt', [g.cast(mean(right.rough, below.rough), 'double')]), 'float'), mean(right.even, below.even)];
}

/** The same as "paintComponent" in pca.ts, for all components at once. */
function mixed(g: Calculation, bands: string, { mean, sd, loadings }: Patterns): string {
  const n = mean.length;
  const onScale = g.step('Div', [g.step('Sub', [g.cast(bands, 'double'), g.constant('double', [1, n, 1, 1], mean)]), g.constant('double', [1, n, 1, 1], sd)]);
  const turned = mean.flatMap((_, b) => loadings.map((w) => w[b]));
  const sums = g.step('MatMul', [g.step('Transpose', [onScale], { perm: [0, 2, 3, 1] }), g.constant('double', [n, loadings.length], turned)]);
  return g.cast(g.step('Transpose', [sums], { perm: [0, 3, 1, 2] }), 'float');
}

/** The same as "likeness" in snippets.ts, but for the rounding of the last decimal. */
function likeSnippets(g: Calculation, bands: string, { mean, sd, weights }: Snippets, seen: string): string[] {
  const n = mean.length;
  const zero = g.constant('float', [], [0]);
  const onScale = g.cast(g.step('Div', [g.step('Sub', [g.cast(bands, 'double'), g.constant('double', [1, n, 1, 1], mean)]), g.constant('double', [1, n, 1, 1], sd)]), 'float');
  // What is hidden or lies beyond the edge counts as average ground, which is 0 on this scale.
  const even = g.step('Where', [seen, onScale, zero]);
  const answer = g.step('Conv', [even, g.constant('float', [SNIPPETS, n, SNIPPET_SIDE, SNIPPET_SIDE], weights), g.constant('float', [SNIPPETS], new Float32Array(SNIPPETS).fill(BIAS))], { kernel_shape: [SNIPPET_SIDE, SNIPPET_SIDE], pads: [1, 1, 1, 1] });
  const has = g.cast(seen, 'float');
  const side = 2 * REACH + 1;
  /** On average over the square around each pixel, of the pixels that are there. */
  const average = (v: string): string => g.step('AveragePool', [v], { kernel_shape: [side, side], pads: [REACH, REACH, REACH, REACH], count_include_pad: 1 });
  const count = g.step('Max', [average(has), g.constant('float', [], [0.5 / side ** 2])]);
  return [answer, g.step('Neg', [answer])].map((v) => g.step('Div', [average(g.step('Mul', [g.step('Relu', [v]), has])), count]));
}

/** Squared distances between every pixel and some points. "square" is the squared length of each pixel. */
function distances(g: Calculation, x: string, square: string, points: Float64Array, F: number, from: number, to: number): string {
  const n = to - from;
  const turned = new Float64Array(F * n);
  const lengths = new Float64Array(n);
  for (let p = 0; p < n; p++) {
    for (let f = 0; f < F; f++) {
      const v = points[(from + p) * F + f];
      turned[f * n + p] = -2 * v;
      lengths[p] += v * v;
    }
  }
  const sum = g.step('Add', [g.step('MatMul', [x, g.constant('double', [F, n], turned)]), g.step('Add', [square, g.constant('double', [1, n], lengths)])]);
  return g.step('Max', [sum, g.double(0)]);
}

const squareOf = (g: Calculation, x: string): string => g.step('ReduceSum', [g.step('Mul', [x, x]), g.sizes(1)], { keepdims: 1 });

const piecesOf = (n: number): [number, number][] => Array.from({ length: Math.ceil(n / AT_ONCE) }, (_, i) => [i * AT_ONCE, Math.min(n, (i + 1) * AT_ONCE)]);

/** 1 where a pixel is unlike every example. The same as "unlikeExamples" in forest.ts. */
function unlike(g: Calculation, x: string, { points, mean, scale, limit }: Familiar): string {
  const F = scale.length;
  const v = g.step('Mul', [g.step('Sub', [g.cast(x, 'double'), g.constant('double', [1, F], mean)]), g.constant('double', [1, F], scale)]);
  const square = squareOf(g, v);
  const nearest = piecesOf(points.length / F).map(([a, b]) => g.step('ReduceMin', [distances(g, v, square, points, F, a, b)], { axes: [1], keepdims: 1 }));
  return g.step('Greater', [nearest.length > 1 ? g.step('Min', nearest) : nearest[0], g.double(limit)]);
}

/** Share of the votes for each class, and whether the winner has less than half. */
function countTrees(g: Calculation, x: string, { nodes, votes, roots, classes: C }: Trees): { shares: string; unsure: string } {
  const n = nodes.length / 4;
  const tree: number[] = [];
  const id: number[] = [];
  const leaves: number[] = [];
  for (let i = 0, k = -1; i < n; i++) {
    if (roots[k + 1] === i) k++;
    tree.push(k);
    id.push(i - roots[k]);
    if (!nodes[i * 4 + 2]) leaves.push(i);
  }
  const of = <T>(f: (i: number, splits: boolean) => T): T[] => Array.from({ length: n }, (_, i) => f(i, nodes[i * 4 + 2] === 1));
  const given = leaves.flatMap((i) => Array.from({ length: C }, (_, c) => [i, c]));
  const sums = g.step(
    'TreeEnsembleRegressor',
    [x],
    {
      n_targets: C,
      aggregate_function: 'SUM',
      post_transform: 'NONE',
      nodes_treeids: tree,
      nodes_nodeids: id,
      nodes_featureids: of((i, splits) => (splits ? nodes[i * 4] : 0)),
      nodes_modes: of((_, splits) => (splits ? 'BRANCH_LEQ' : 'LEAF')),
      nodes_values: Float32Array.from(of((i, splits) => (splits ? asDecimal(nodes[i * 4 + 1]) : 0))),
      nodes_truenodeids: of((i, splits) => (splits ? id[i] + 1 : 0)),
      nodes_falsenodeids: of((i, splits) => (splits ? id[i] + 1 + nodes[i * 4 + 3] : 0)),
      target_treeids: given.map(([i]) => tree[i]),
      target_nodeids: given.map(([i]) => id[i]),
      target_ids: given.map(([, c]) => c),
      target_weights: Float32Array.from(given, ([i, c]) => votes[i * C + c]),
    },
    TREES,
  );
  const whole = roots.length * 2 ** 15;
  return {
    shares: g.step('Div', [sums, g.constant('float', [], [whole])]),
    unsure: g.step('Less', [g.step('ReduceMax', [sums], { axes: [1], keepdims: 1 }), g.constant('float', [], [whole / 2])]),
  };
}

/** The same as "applyMachine" in svm.ts: pairs won, with the lead as a tie-breaker, from 0 to 1. */
function countPairs(g: Calculation, x: string, m: Machine): { shares: string; unsure: string } {
  const { features: F, classes: C, points, starts, weights } = m;
  const pairs = pairsOf(C);
  const count = starts[C];
  const v = g.step('Div', [g.step('Sub', [g.cast(x, 'double'), g.constant('double', [1, F], m.mean)]), g.constant('double', [1, F], m.sd)]);
  const square = squareOf(g, v);
  // The weight of every point in every pair.
  const all = new Float64Array(count * pairs.length);
  for (let c = 0; c < C; c++) {
    pairs.flatMap(([a, b], k) => (a === c || b === c ? [k] : [])).forEach((k, row) => {
      for (let s = starts[c]; s < starts[c + 1]; s++) all[s * pairs.length + k] = weights[row * count + s];
    });
  }
  const parts = piecesOf(count).map(([a, b]) => {
    const near = g.step('Exp', [g.step('Mul', [distances(g, v, square, points, F, a, b), g.double(-m.gamma)])]);
    return g.step('MatMul', [near, g.constant('double', [b - a, pairs.length], all.subarray(a * pairs.length, b * pairs.length))]);
  });
  const sides = g.step('Sum', [g.constant('double', [1, pairs.length], m.shifts), ...parts]);
  const table = (f: (a: number, b: number, c: number) => number): string => g.constant('double', [pairs.length, C], pairs.flatMap(([a, b]) => Array.from({ length: C }, (_, c) => f(a, b, c))));
  const first = table((a, _b, c) => (a === c ? 1 : 0));
  const second = table((_a, b, c) => (b === c ? 1 : 0));
  const forBoth = (a: string, b: string): string => g.step('Add', [g.step('MatMul', [a, first]), g.step('MatMul', [b, second])]);
  const zero = g.double(0);
  const one = g.double(1);
  const wins = forBoth(g.cast(g.step('Greater', [sides, zero]), 'double'), g.cast(g.step('Less', [sides, zero]), 'double'));
  const lead = g.step('MatMul', [sides, table((a, b, c) => (a === c ? 1 : b === c ? -1 : 0))]);
  const held = g.step('Div', [lead, g.step('Add', [one, g.step('Abs', [lead])])]);
  const won = g.step('Add', [wins, g.step('Mul', [g.double(0.5), held])]);
  // The chance that the winner is right, as in "chanceOf" in svm.ts.
  const curve = (f: (c: { slope: number; shift: number }) => number): string => g.constant('double', [1, pairs.length], m.curves.map(f));
  const z = g.step('Exp', [g.step('Add', [g.step('Mul', [sides, curve((c) => c.slope)]), curve((c) => c.shift)])]);
  const against = g.step('Add', [g.double(2 - C), forBoth(g.step('Add', [one, z]), g.step('Add', [one, g.step('Div', [one, z])]))]);
  const chance = g.step('Div', [one, against]);
  const winner = g.step('GatherElements', [chance, g.step('ArgMax', [won], { axis: 1, keepdims: 1 })], { axis: 1 });
  const sure = g.step('GreaterOrEqual', [g.step('Div', [winner, g.step('ReduceSum', [chance, g.sizes(1)], { keepdims: 1 })]), g.double(0.5)]);
  return { shares: g.cast(g.step('Div', [g.step('Add', [won, g.double(0.5)]), g.double(C)]), 'float'), unsure: g.step('Not', [sure]) };
}

/** How near each pixel is to each group: 1 at its centre, and less further away. */
function nearGroups(g: Calculation, x: string, { sorting, of, classes }: GroupModel): string {
  const d = sorting.mean.length;
  const v = g.step('Div', [g.step('Sub', [g.cast(x, 'double'), g.constant('double', [1, d], sorting.mean)]), g.constant('double', [1, d], sorting.sd)]);
  const turned = new Float64Array(d * d);
  for (let a = 0; a < d; a++) for (let b = 0; b < d; b++) turned[b * d + a] = sorting.turn[a * d + b];
  const t = g.step('MatMul', [v, g.constant('double', [d, d], turned)]);
  const far = distances(g, t, squareOf(g, t), sorting.centres, d, 0, of.length);
  const nearest = classes.map((_, c) => {
    const own = of.flatMap((x, i) => (x === c ? [i] : []));
    return g.step('ReduceMin', [g.step('Gather', [far, g.sizes(...own)], { axis: 1 })], { axes: [1], keepdims: 1 });
  });
  return g.cast(g.step('Div', [g.double(1), g.step('Add', [g.double(1), g.step('Concat', nearest, { axis: 1 })])]), 'float');
}

/** What goes with the model for people and for other programs. */
export interface About {
  /** One line on what it is. */
  title: string;
  version: string;
}

export function writeModel(m: SavedModel, about: About): Uint8Array<ArrayBuffer> {
  const g = new Calculation();
  const { x, ok, shape } = prepare(g, m);
  const C = m.classes.length;
  const back = (v: string, channels: number): string => g.step('Transpose', [g.step('Reshape', [v, g.step('Concat', [shape, g.sizes(channels)], { axis: 0 })])], { perm: [0, 3, 1, 2] });
  const seen = g.cast(ok, 'float');
  /** Where there is no data, the first channel wins, so that the number of the strongest channel is that in Findspot's own map. */
  const finish = (shares: string): string => g.step('Concat', [g.cast(g.step('Not', [ok]), 'float'), g.step('Mul', [back(shares, C), seen])], { axis: 1 });
  const names = { 0: 'No data', ...Object.fromEntries(m.classes.map((c, i) => [i + 1, c.name])) };
  let heads: Record<string, string>[] = [names];
  if (m.method === 'teach') {
    const { trees, machine, weights } = m.learnt;
    const { shares, unsure } = trees ? countTrees(g, x, trees) : countPairs(g, x, machine!);
    const doubt = g.step('Or', [unlike(g, x, familiarGround(m.training, weights)), unsure]);
    g.output('votes', 'float', ['batch', C + 1, TILE, TILE], `${trees ? 'Share of the trees that chose each class' : 'Share of the pairs that each class won'}. The class of a pixel is the channel with the largest value. Channel 0 is no data.`, finish(shares));
    g.output('unreliable', 'float', ['batch', 1, TILE, TILE], '1 where the ground is unlike the examples or the method was torn between classes, and 0 elsewhere.', g.step('Mul', [back(g.cast(doubt, 'float'), 1), seen]));
    heads = [names, { 0: 'Unreliable' }];
  } else {
    g.output('nearness', 'float', ['batch', C + 1, TILE, TILE], 'How near each pixel is to each group. The group of a pixel is the channel with the largest value. Channel 0 is no data.', finish(nearGroups(g, x, m)));
  }
  const { head, data } = pack(m);
  const scale = Array.from({ length: m.bands.length + (m.method === 'teach' ? (m.slope ? 1 : 0) + (m.prints ? PRINT_NUMBERS : 0) : 0) }, () => 1 / 255);
  return g.file(
    { name: m.method === 'teach' ? 'findspot_teach' : 'findspot_group', text: about.title, version: about.version },
    {
      // What the Deepness plugin for QGIS looks for. It divides every value by 255, and this takes that back.
      model_type: JSON.stringify('Segmentor'),
      class_names: JSON.stringify(heads.length > 1 ? heads : names),
      resolution: JSON.stringify(Number((m.image.onMap * 100).toPrecision(6))),
      tile_size: JSON.stringify(TILE),
      tiles_overlap: JSON.stringify(5),
      seg_thresh: JSON.stringify(0),
      seg_small_segment: JSON.stringify(1),
      standardization_mean: JSON.stringify(scale.map(() => 0)),
      standardization_std: JSON.stringify(scale),
      findspot: JSON.stringify(head),
      findspot_data: data,
    },
  );
}

// ---------- Findspot's own notes ----------

/** Goes up when an older Findspot could not read what a newer one writes. The first does not know components or slope. */
const EDITION = 2;
const editionOf = (m: SavedModel): number => (m.method === 'teach' && (m.patterns || m.slope) ? 2 : 1);

const KINDS = { f4: Float32Array, f8: Float64Array, i4: Int32Array, u4: Uint32Array, u1: Uint8Array };
type Kind = keyof typeof KINDS;
type Numbers = Float32Array | Float64Array | Int32Array | Uint32Array | Uint8Array;

interface Head {
  edition: number;
  arrays: [string, Kind, number][];
  [k: string]: unknown;
}

const letters = (b: Uint8Array): string => {
  let out = '';
  for (let i = 0; i < b.length; i += 0x6000) out += btoa(String.fromCharCode(...b.subarray(i, i + 0x6000)));
  return out;
};

function pack(m: SavedModel): { head: Head; data: string } {
  const arrays: Record<string, Numbers> = {};
  let rest: Record<string, unknown>;
  const { bands, used, image, saved, classes } = m;
  if (m.method === 'group') {
    const { mean, sd, turn, centres } = m.sorting;
    Object.assign(arrays, { mean, sd, turn, centres });
    rest = { of: m.of };
  } else {
    const { learnt, training: t } = m;
    Object.assign(arrays, { x: t.x, y: t.y, group: t.group });
    if (m.snippets) arrays.snippets = m.snippets.weights;
    if (learnt.trees) Object.assign(arrays, { nodes: learnt.trees.nodes, votes: learnt.trees.votes, roots: learnt.trees.roots });
    if (learnt.machine) {
      const { points, starts, weights, shifts, mean, sd, curves } = learnt.machine;
      Object.assign(arrays, { points, starts, weights, shifts, mean, sd, curves: Float64Array.from(curves.flatMap((c) => [c.slope, c.shift])) });
    }
    rest = {
      learner: learnt.trees ? 'random forest' : 'support vector machine',
      measures: m.measures, texture: m.scale, components: m.patterns, slope: m.slope, snippets: m.snippets && { mean: m.snippets.mean, sd: m.snippets.sd }, fingerprints: m.prints, features: featureNames(m), examples: clicksPerClass(t),
      before: m.before, confusion: m.confusion, importance: m.importance, weights: learnt.weights, gamma: learnt.machine?.gamma, setting: m.setting,
    };
  }
  const lists = Object.entries(arrays);
  // The widest numbers first, so that every list starts where a number of its kind may start.
  lists.sort(([, a], [, b]) => b.BYTES_PER_ELEMENT - a.BYTES_PER_ELEMENT);
  const all = new Uint8Array(lists.reduce((n, [, a]) => n + a.byteLength, 0));
  let at = 0;
  for (const [, a] of lists) {
    all.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), at);
    at += a.byteLength;
  }
  const kindOf = (a: Numbers): Kind => (Object.keys(KINDS) as Kind[]).find((k) => a instanceof KINDS[k])!;
  return { head: { edition: editionOf(m), method: m.method, saved, bands, used, image, classes, ...rest, arrays: lists.map(([name, a]) => [name, kindOf(a), a.length]) }, data: letters(deflateSync(all)) };
}

const DAMAGED = 'This model is damaged, so Findspot cannot open it. If you have another copy, try that one.';

function check(ok: unknown): asserts ok {
  if (!ok) throw new PlainError(DAMAGED);
}

/** Opens a model that Findspot saved. Everything in it is checked, because a file can come from anywhere. */
export function readModel(file: Uint8Array): SavedModel {
  const notes = readNotes(file);
  if (!notes) throw new PlainError('This file is not an ONNX model, or it is damaged.');
  const own = notes.get('findspot');
  if (!own) throw new PlainError('This model was not made with Findspot. Findspot can only open models that were saved from Teach or Group, because only those say which bands they need and in what units.');
  try {
    return unpack(JSON.parse(own) as Head, notes.get('findspot_data') ?? '');
  } catch (e) {
    if (e instanceof PlainError) throw e;
    throw new PlainError(DAMAGED, { cause: e });
  }
}

const isText = (v: unknown, most = 200): v is string => typeof v === 'string' && v.length <= most;
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const areNumbers = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every(isNumber);
const isIndex = (v: unknown, below: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < below;

/** A model that needs more than this was not made with Findspot. */
const MOST_BYTES = 400e6;

function unpack(h: Head, data: string): SavedModel {
  check(isNumber(h.edition));
  if (h.edition > EDITION) throw new PlainError('This model was saved with a newer Findspot than the one that is open. Load the page again to get the newest one.');
  const { method, saved, bands, used, image, classes } = h as unknown as SavedModel;
  check(method === 'teach' || method === 'group');
  check(isText(saved, 10) && Array.isArray(bands) && bands.length > 0 && bands.length < 1000 && bands.every((b) => /^[a-zA-Z0-9]{1,20}$/.test(b.key) && isText(b.label)));
  check(Array.isArray(used) && used.length > 0 && new Set(used).size === used.length && used.every((k) => bands.some((b) => b.key === k)));
  check(isText(image.sensorId) && isText(image.sensorName) && ['optical', 'radar', 'elevation'].includes(image.kind) && ['reflectance', 'raw', 'decibels', 'metres'].includes(image.units));
  check((image.date === null || /^\d{4}-\d\d-\d\d$/.test(image.date)) && [image.pixel, image.onMap].every((v) => isNumber(v) && v > 0));
  check(Array.isArray(classes) && classes.length > 0 && classes.length < 256 && classes.every((c) => isText(c.name) && /^#[0-9a-f]{6}$/i.test(c.color)));
  const common: Common = {
    bands: bands.map(({ key, label }) => ({ key, label })),
    used: [...used],
    image: { sensorId: image.sensorId, sensorName: image.sensorName, kind: image.kind, units: image.units, date: image.date, pixel: image.pixel, onMap: image.onMap },
    saved,
    classes: classes.map(({ name, color }) => ({ name, color })),
  };

  check(Array.isArray(h.arrays) && h.arrays.every(([name, kind, n]) => isText(name, 20) && Object.hasOwn(KINDS, kind) && isIndex(n, 1e9)));
  const size = h.arrays.reduce((a, [, kind, n]) => a + n * KINDS[kind].BYTES_PER_ELEMENT, 0);
  check(size <= MOST_BYTES);
  const packed = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const all = inflateSync(packed, { out: new Uint8Array(size) });
  check(all.length === size);
  const found = new Map<string, Numbers>();
  let at = 0;
  for (const [name, kind, n] of h.arrays) {
    const bytes = n * KINDS[kind].BYTES_PER_ELEMENT;
    found.set(name, new KINDS[kind](all.slice(at, at + bytes).buffer));
    at += bytes;
  }
  const take = <K extends Kind>(name: string, kind: K, n?: number): InstanceType<(typeof KINDS)[K]> => {
    const a = found.get(name);
    check(a instanceof KINDS[kind] && (n === undefined || a.length === n));
    return a as InstanceType<(typeof KINDS)[K]>;
  };
  const real = (a: Float32Array | Float64Array): boolean => a.every((v) => Number.isFinite(v));

  if (method === 'group') {
    const d = used.length;
    const { of } = h as unknown as GroupModel;
    check(Array.isArray(of) && of.length > 0 && of.length < 256 && of.every((c) => isIndex(c, classes.length)) && classes.every((_, c) => of.includes(c)));
    const sorting: Sorting = { mean: take('mean', 'f8', d), sd: take('sd', 'f8', d), turn: take('turn', 'f8', d * d), centres: take('centres', 'f8', of.length * d) };
    check(Object.values(sorting).every(real) && sorting.sd.every((v) => v > 0));
    return { ...common, method, sorting, of: [...of] };
  }

  const { measures, texture: scale, components: mix = null, slope = false, snippets: cut, fingerprints: prints, before, confusion, importance, weights, setting } = h as unknown as { before: string[]; measures: string[]; texture: [number, number][] | null; components?: Patterns | null; slope?: boolean; snippets: Omit<Snippets, 'weights'> | null; fingerprints: number | null; confusion: number[][]; importance: number[]; weights: number[]; setting?: TaughtModel['setting'] };
  const C = classes.length;
  check(C > 1 && Array.isArray(measures) && measures.every((id) => HELPERS.includes(id)) && measuresOf({ measures }).every((x) => x.needs.every((k) => used.includes(k))));
  check(scale === null || (Array.isArray(scale) && scale.length === used.length && scale.every((x) => areNumbers(x, 2))));
  check(cut === null || (areNumbers(cut.mean, used.length) && areNumbers(cut.sd, used.length) && cut.sd.every((v) => v > 0)));
  const snippets = cut && { mean: cut.mean, sd: cut.sd, weights: take('snippets', 'f4', SNIPPETS * used.length * SNIPPET_SIDE ** 2) };
  check(!snippets || real(snippets.weights));
  check(mix === null || (areNumbers(mix.mean, used.length) && areNumbers(mix.sd, used.length) && mix.sd.every((v) => v > 0) && Array.isArray(mix.loadings) && mix.loadings.length > 0 && mix.loadings.length <= used.length && mix.loadings.every((w) => areNumbers(w, used.length))));
  const patterns = mix && { mean: mix.mean, sd: mix.sd, loadings: mix.loadings };
  check(typeof slope === 'boolean');
  check(prints === null || isIndex(prints, 3000));
  check(Array.isArray(before) && before.length < 100 && before.every((t) => isText(t)));
  const F = used.length + measures.length + (scale ? 2 : 0) + (patterns?.loadings.length ?? 0) + (slope ? 1 : 0) + (snippets ? SNIPPET_BANDS : 0) + (prints ? PRINT_NUMBERS : 0);
  check(Array.isArray(confusion) && confusion.length === C && confusion.every((row) => areNumbers(row, C)) && areNumbers(importance, F) && areNumbers(weights, F));
  const y = take('y', 'u1');
  const training: TrainingSet = { x: take('x', 'f4', y.length * F), y, group: take('group', 'i4', y.length), features: F, classes: C };
  check(y.length > 0 && real(training.x) && y.every((c) => c < C) && training.group.every((v) => v >= 0));
  const learnt: Learnt = { weights };
  if (found.has('nodes')) {
    const nodes = take('nodes', 'i4');
    const n = nodes.length / 4;
    const roots = take('roots', 'i4');
    check(Number.isInteger(n) && roots.length > 0 && roots.length <= 500 && roots.every((r, i) => (i === 0 ? r === 0 : r > roots[i - 1] && r < n)));
    // Every branch must lead further on and stay in its tree, or a pixel could walk for ever.
    for (let i = 0, k = 0; i < n; i++) {
      while (k + 1 < roots.length && roots[k + 1] <= i) k++;
      const end = k + 1 < roots.length ? roots[k + 1] : n;
      const splits = nodes[i * 4 + 2];
      check(splits === 0 ? nodes[i * 4 + 3] === 0 && isIndex(nodes[i * 4], F) : splits === 1 && isIndex(nodes[i * 4], F) && nodes[i * 4 + 3] > 0 && i + 1 + nodes[i * 4 + 3] < end);
    }
    const votes = take('votes', 'u4', n * C);
    check(votes.every((v) => v <= 2 ** 15));
    learnt.trees = { nodes, votes, roots, features: F, classes: C };
  } else {
    const starts = take('starts', 'i4', C + 1);
    const count = starts[C];
    const pairs = (C * (C - 1)) / 2;
    check(starts[0] === 0 && starts.every((v, i) => i === 0 || v >= starts[i - 1]) && isNumber(h.gamma) && h.gamma > 0);
    const curves = take('curves', 'f8', pairs * 2);
    const machine: Machine = {
      points: take('points', 'f8', count * F), starts, weights: take('weights', 'f8', count * (C - 1)), shifts: take('shifts', 'f8', pairs), mean: take('mean', 'f8', F), sd: take('sd', 'f8', F),
      curves: Array.from({ length: pairs }, (_, i) => ({ slope: curves[i * 2], shift: curves[i * 2 + 1] })), gamma: h.gamma, features: F, classes: C,
    };
    check([machine.points, machine.weights, machine.shifts, machine.mean, machine.sd, curves].every(real) && machine.sd.every((v) => v > 0));
    check(setting && isNumber(setting.cost) && isNumber(setting.clicks));
    learnt.machine = machine;
  }
  return { ...common, method, measures: [...measures], scale, patterns, slope, snippets, prints, learnt, training, before: [...before], confusion, importance, ...(setting ? { setting: { cost: setting.cost, clicks: setting.clicks } } : {}) };
}

// ---------- Using it on an image ----------

export interface Suits {
  /** Why it cannot be used, or null. */
  problem: string | null;
  /** What differs from the image it learned from, in ways that can change the map. */
  notes: string[];
}

/** What an image is called when its file does not say where it comes from. */
export const UNKNOWN = 'Your image';
/** From about this many days apart in the year, plants look different. */
const OTHER_SEASON = 45;

/** Whether a model can be used with an image, and what to be careful about. */
export function suits(m: SavedModel, scene: Pick<Scene, 'bands' | 'units' | 'sensorName' | 'date'>, pixel: number): Suits {
  const missing = m.used.filter((k) => !scene.bands.some((b) => b.key === k));
  if (missing.length) return { problem: `It looks at ${list(missing.map((k) => m.bands.find((b) => b.key === k)!.label.toLowerCase()))}, which this image does not have.`, notes: [] };
  if (scene.units !== m.image.units) return { problem: `It learned from ${SAY_UNITS[m.image.units]}, and this image holds ${SAY_UNITS[scene.units]}. The same ground has quite different numbers in the two.`, notes: [] };
  const notes: string[] = [];
  if ([scene.sensorName, m.image.sensorName].includes(UNKNOWN)) notes.push(`${m.image.sensorName === UNKNOWN ? 'It does not say which satellite it learned from' : `It learned from ${m.image.sensorName}`}. If this image is from another one, bands of the same name see slightly different light, so check the map with care.`);
  else if (scene.sensorName !== m.image.sensorName) notes.push(`It learned from ${m.image.sensorName}, and this image is from ${scene.sensorName}. Bands of the same name see slightly different light, so check the map with care.`);
  if (scene.date && m.image.date && seasonGap(scene.date, m.image.date) >= OTHER_SEASON) notes.push(`It learned from an image of ${sayMonth(m.image.date)}, and this one is of ${sayMonth(scene.date)}. Plants, damp ground and shadows look different then.`);
  if (scene.units === 'raw' && scene.date !== m.image.date) notes.push('Both images hold raw brightness, which changes with the light and haze of the day. A model carries over better between images of surface reflectance.');
  const times = pixel / m.image.pixel;
  if (times > 1.5 || times < 1 / 1.5) notes.push(`It learned from pixels of ${sayMetres(m.image.pixel)}, and these are ${sayMetres(pixel)}.${m.method === 'teach' && (m.scale || m.snippets) ? ' The texture of the ground looks different then.' : ''}`);
  return { problem: null, notes };
}

const sayMonth = (date: string): string => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
const sayMetres = (v: number): string => `${Number(v.toPrecision(2))} m`;
