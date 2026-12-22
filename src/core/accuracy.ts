import { seededRandom } from './stats';

/**
 * The sums behind an accuracy assessment: where to check, how the answers are counted, and how sure the figures are.
 * Every figure is a share of one total in another, estimated from a sample that may be drawn class by class (Stehman
 * 2014). Where the classes of the map are the strata, this gives the estimates of Olofsson and others (2014).
 */

// ---------- Counting ----------

/** Places with the same answer. */
export interface Unit {
  /** Position of the class on the map in the list of classes. −1 where the map says nothing. */
  map: number;
  /** Position of the class on the ground. */
  truth: number;
  /** How many pixels, 1 for a point. */
  n: number;
  /** Pixels of one area share a number. They say less than as many places far apart, and the margins allow for it. */
  cluster: number;
  /** Which part of the sample it was drawn with. */
  stratum: number;
}

export interface Estimate {
  value: number;
  /** Standard error. Null when there are too few places to tell. */
  se: number | null;
  /** Separate places behind it: points, or whole areas. */
  places: number;
}

export interface Assessment {
  /** counts[map][truth], in points or pixels. */
  counts: number[][];
  /** shares[map][truth] of the ground, corrected for how the sample was drawn. They add up to 1. */
  shares: number[][];
  overall: Estimate;
  /** When the map says a class, how often it is right. */
  users: (Estimate | null)[];
  /** How much of a class on the ground the map finds. */
  producers: (Estimate | null)[];
  f1: (number | null)[];
  /** Share of the ground that a class really covers. */
  ground: Estimate[];
  /** Share of the ground that the map gives a class, by the same sample. */
  mapped: number[];
  kappa: number;
  /** Error from too much or too little of a class, and from the right amount in the wrong places. They add up to all error. */
  quantity: number;
  allocation: number;
  /** What calling everything by the commonest class would score. */
  guess: { index: number; value: number };
}

/** Half the width of a 95% interval, in standard errors. */
export const Z = 1.96;

/**
 * Compares map and ground truth. "sizes" holds the number of pixels in each stratum of a random sample. Without it,
 * every place counts the same. "every" is true when nothing was left to chance, because all pixels were compared.
 */
export function assess(units: Unit[], classes: number, sizes: number[] | null = null, every = false): Assessment | null {
  const seen = units.filter((u) => u.map >= 0);
  if (!seen.length) return null;
  const all = (from: (i: number, j: number) => number): number[][] => Array.from({ length: classes }, (_, i) => Array.from({ length: classes }, (_, j) => from(i, j)));
  const counts = all(() => 0);
  for (const u of seen) counts[u.map][u.truth] += u.n;
  const ratio = ratioOf(units, sizes, every);
  const on = (u: Unit): boolean => u.map >= 0;
  const shares = all((i, j) => (counts[i][j] ? ratio((u) => u.map === i && u.truth === j, on)!.value : 0));
  const list = Array.from({ length: classes }, (_, i) => i);
  const users = list.map((i) => ratio((u) => u.map === i && u.truth === i, (u) => u.map === i));
  const producers = list.map((j) => ratio((u) => u.map === j && u.truth === j, (u) => on(u) && u.truth === j));
  const ground = list.map((j) => ratio((u) => on(u) && u.truth === j, on)!);
  const mapped = shares.map((row) => total(row));
  const overall = ratio((u) => u.map === u.truth, on)!;
  const chance = total(list.map((i) => mapped[i] * ground[i].value));
  const quantity = total(list.map((i) => Math.abs(mapped[i] - ground[i].value))) / 2;
  const top = list.reduce((a, b) => (ground[b].value > ground[a].value ? b : a), 0);
  return {
    counts,
    shares,
    overall,
    users,
    producers,
    f1: list.map((i) => {
      const [u, p] = [users[i]?.value, producers[i]?.value];
      // Neither found nor named rightly is a score of 0. Never on the map or never on the ground is no score at all.
      return u === undefined || p === undefined ? null : u + p > 0 ? (2 * u * p) / (u + p) : 0;
    }),
    ground,
    mapped,
    kappa: chance < 1 ? (overall.value - chance) / (1 - chance) : 1,
    quantity,
    allocation: Math.max(0, 1 - overall.value - quantity),
    guess: { index: top, value: ground[top].value },
  };
}

const total = (a: number[]): number => a.reduce((x, y) => x + y, 0);

/** Makes a function that estimates the share of one kind of place among another kind. */
function ratioOf(units: Unit[], sizes: number[] | null, every: boolean) {
  // Pixels of one area count as one draw.
  const clusters = new Map<number, { stratum: number; units: Unit[] }>();
  for (const u of units) {
    const c = clusters.get(u.cluster);
    if (c) c.units.push(u);
    else clusters.set(u.cluster, { stratum: sizes ? u.stratum : 0, units: [u] });
  }
  const strata = new Map<number, Unit[][]>();
  for (const c of clusters.values()) strata.set(c.stratum, [...(strata.get(c.stratum) ?? []), c.units]);
  const sum = (list: Unit[], is: (u: Unit) => boolean): number => list.reduce((n, u) => n + (is(u) ? u.n : 0), 0);
  return (part: (u: Unit) => boolean, whole: (u: Unit) => boolean): Estimate | null => {
    let [y, x, places] = [0, 0, 0];
    const drawn = [...strata].map(([h, list]) => {
      const pairs = list.map((c) => ({ y: sum(c, (u) => part(u) && whole(u)), x: sum(c, whole) }));
      const size = sizes?.[h] ?? Infinity;
      const weight = sizes ? size / pairs.length : 1;
      for (const p of pairs) {
        y += weight * p.y;
        x += weight * p.x;
        if (p.x) places++;
      }
      return { pairs, weight, left: sizes ? Math.max(0, 1 - pairs.length / size) : 1 };
    });
    if (!x) return null;
    const value = y / x;
    if (every) return { value, se: 0, places };
    let variance = 0;
    let known = places > 1;
    for (const { pairs, weight, left } of drawn) {
      const off = pairs.map((p) => p.y - value * p.x);
      const n = off.length;
      const mean = total(off) / n;
      const spread = total(off.map((d) => (d - mean) ** 2));
      if (n > 1) variance += weight ** 2 * left * n * (spread / (n - 1));
      // One place alone cannot say how much its part of the map varies.
      else if (pairs[0].x) known = false;
    }
    return { value, se: known ? Math.sqrt(variance) / x : null, places };
  };
}

/** The 95% margin on either side, or null when it cannot be known. */
export const marginOf = (e: Estimate): number | null => (e.se === null ? null : Z * e.se);

/**
 * When every place was right, the usual margin comes out as nothing, which promises too much. This is the lowest share
 * that would still give that many right answers in a row one time in twenty.
 */
export const atLeast = (places: number): number => 0.05 ** (1 / places);

// ---------- Drawing a random sample ----------

/** How many places go to each class: the same for all, or by area with a floor under the rare ones. */
export type Allocation = 'balanced' | 'equal' | 'anywhere';

/** Shares the points out among the classes. No class gets more points than it has pixels. */
export function allocate(sizes: number[], points: number, how: Allocation): number[] {
  const used = sizes.map((s) => s > 0);
  const k = used.filter(Boolean).length;
  if (!k) return sizes.map(() => 0);
  const all = total(sizes);
  const even = points / k;
  // Halfway to an equal share, so that a rare class still gets a fair test (Olofsson and others 2014).
  const want = sizes.map((s) => (!s ? 0 : how === 'equal' ? even : how === 'anywhere' ? (points * s) / all : even / 2 + ((points / 2) * s) / all));
  const out = want.map((w, i) => Math.min(sizes[i], Math.floor(w)));
  // What rounding took away goes to those who lost the most.
  const order = want.map((w, i) => ({ i, lost: w - Math.floor(w) })).filter((x) => used[x.i]).sort((a, b) => b.lost - a.lost);
  let left = Math.min(points, all) - total(out);
  for (let turn = 0; left > 0; turn = (turn + 1) % order.length) {
    const { i } = order[turn];
    if (out[i] < sizes[i]) {
      out[i]++;
      left--;
    }
  }
  return out;
}

/**
 * Draws pixels at random from each stratum, which holds one class or several, without taking any twice. Mixes them so
 * that the order gives nothing away.
 */
export function drawSample(labels: Uint8Array, strata: number[][], wanted: number[], skip: Uint8Array | null, random: () => number): { pixel: number; stratum: number }[] {
  const place = new Int16Array(256).fill(-1);
  strata.forEach((values, h) => values.forEach((v) => (place[v] = h)));
  const eligible = strata.map(() => 0);
  const open = (i: number): number => (skip?.[i] ? -1 : place[labels[i]]);
  for (let i = 0; i < labels.length; i++) if (open(i) >= 0) eligible[open(i)]++;
  // Which of the pixels of a class to take, counted from its first.
  const ranks = strata.map((_, h) => {
    const chosen = new Set<number>();
    const n = Math.min(wanted[h], eligible[h]);
    for (let j = eligible[h] - n; j < eligible[h]; j++) {
      const t = Math.floor(random() * (j + 1));
      chosen.add(chosen.has(t) ? j : t);
    }
    return chosen;
  });
  const at = strata.map(() => 0);
  const out: { pixel: number; stratum: number }[] = [];
  for (let i = 0; i < labels.length; i++) {
    const h = open(i);
    if (h >= 0 && ranks[h].has(at[h]++)) out.push({ pixel: i, stratum: h });
  }
  return shuffle(out, random);
}

export function shuffle<T>(list: T[], random: () => number): T[] {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The margin to expect before anything is checked, if the map is right this often everywhere. */
export function expectedMargin(sizes: number[], points: number[], right = 0.85): number {
  const all = total(sizes);
  return Z * Math.sqrt(total(sizes.map((s, i) => (s && points[i] > 1 ? ((s / all) ** 2 * right * (1 - right)) / (points[i] - 1) : 0))));
}

// ---------- Training and testing ----------

export interface Splittable {
  id: number;
  classId: number;
  /** Position in pixels. */
  x: number;
  y: number;
}

/** Places closer together than this many pixels look alike because they are neighbours, and go to the same side. */
export const NEAR = 10;

/**
 * Picks which places teach, close to the wanted share in every class. Neighbours stay together, because a test beside
 * a training place asks about something the map has practically seen (Karasiak and others 2022).
 */
export function splitPlaces(list: Splittable[], share: number, seed: number, near = NEAR): Set<number> {
  const random = seededRandom(seed);
  const groups = shuffle(neighbours(list, near), random);
  const missing = new Map<number, number>();
  for (const p of list) missing.set(p.classId, (missing.get(p.classId) ?? 0) + 1);
  for (const [c, n] of missing) missing.set(c, n > 1 ? Math.min(n - 1, Math.max(share > 0 ? 1 : 0, Math.round(n * share))) : Math.round(share));
  const train = new Set<number>();
  const taught = new Set<number>();
  // The large groups first, while there is still room for them.
  for (const g of groups.sort((a, b) => b.length - a.length)) {
    const take = new Map<number, number>();
    for (const p of g) take.set(p.classId, (take.get(p.classId) ?? 0) + 1);
    // How much closer to the wanted number this group would bring every class.
    const gain = total([...take].map(([c, n]) => Math.abs(missing.get(c)!) - Math.abs(missing.get(c)! - n)));
    // A class that lies in a single clump cannot be split. A map that never saw it could not be tested on it either.
    if (gain < 0 || (gain === 0 && [...take.keys()].every((c) => taught.has(c) || !missing.get(c)))) continue;
    for (const p of g) train.add(p.id);
    for (const [c, n] of take) {
      taught.add(c);
      missing.set(c, missing.get(c)! - n);
    }
  }
  return train;
}

/** Joins places into groups, in which each is near another. */
function neighbours(list: Splittable[], near: number): Splittable[][] {
  const root = list.map((_, i) => i);
  const find = (i: number): number => {
    while (root[i] !== i) i = root[i] = root[root[i]];
    return i;
  };
  // Only cells beside each other can hold neighbours, so that thousands of places take no time.
  const cells = new Map<string, number[]>();
  list.forEach((p, i) => {
    const [cx, cy] = [Math.floor(p.x / near), Math.floor(p.y / near)];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const j of cells.get(`${cx + dx},${cy + dy}`) ?? []) if (Math.hypot(list[j].x - p.x, list[j].y - p.y) < near) root[find(i)] = find(j);
      }
    }
    const key = `${cx},${cy}`;
    const cell = cells.get(key);
    if (cell) cell.push(i);
    else cells.set(key, [i]);
  });
  const groups = new Map<number, Splittable[]>();
  list.forEach((p, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), p]));
  return [...groups.values()];
}

// ---------- Names of classes ----------

/** Words that people use for the same kind of ground, so that a map and a file can be matched without asking. */
const SAME = [
  ['forest', 'forests', 'tree cover', 'trees', 'tree', 'woodland', 'wood', 'woods', 'dense vegetation'],
  ['fields', 'field', 'cropland', 'crops', 'crop', 'farmland', 'agriculture', 'agricultural land', 'cultivated'],
  ['water', 'open water', 'water bodies', 'permanent water bodies', 'waterbody', 'river', 'lake'],
  ['bare ground', 'bare', 'bare soil', 'soil', 'bare earth', 'bare / sparse vegetation', 'barren'],
  ['grass', 'grassland', 'grasses', 'pasture'],
  ['buildings', 'building', 'built-up', 'built up', 'built', 'urban', 'settlement'],
];

/** The name without the question mark that marks a guess. */
export const plainName = (name: string): string => name.replace(/\s*\?+$/, '').trim();

const key = (name: string): string => {
  const n = plainName(name).toLowerCase().replace(/[_\s]+/g, ' ');
  return SAME.find((g) => g.includes(n))?.[0] ?? n;
};

/** The class of this name, or else one whose name means the same. */
export function sameClass<T extends { name: string }>(list: T[], name: string): T | undefined {
  const exact = plainName(name).toLowerCase();
  return list.find((c) => plainName(c.name).toLowerCase() === exact) ?? list.find((c) => key(c.name) === key(name));
}

// ---------- Ground truth from a map of classes ----------

/** The commonest value in each block of a map that was read this many times finer, or NaN where most of it is empty. */
export function commonest(fine: Float32Array, width: number, height: number, times: number): Float32Array {
  if (times === 1) return fine;
  const out = new Float32Array(width * height);
  const block = new Float32Array(times * times);
  for (let row = 0, o = 0; row < height; row++) {
    for (let col = 0; col < width; col++, o++) {
      for (let q = 0, k = 0; q < times; q++) for (let p = 0; p < times; p++, k++) block[k] = fine[(row * times + q) * width * times + col * times + p];
      let [best, most] = [NaN, 0];
      for (const v of block) {
        let n = 0;
        for (const w of block) if (w === v || (w !== w && v !== v)) n++;
        if (n > most) [best, most] = [v, n];
      }
      out[o] = best;
    }
  }
  return out;
}

/** Codes of ESA WorldCover, the land cover map that people reach for most often. */
const WORLDCOVER = new Map([[10, 'Tree cover'], [20, 'Shrubland'], [30, 'Grassland'], [40, 'Cropland'], [50, 'Built-up'], [60, 'Bare ground'], [70, 'Snow and ice'], [80, 'Water'], [90, 'Wetland'], [95, 'Mangroves'], [100, 'Moss and lichen']]);

/** What the codes in a map stand for, as far as the file says, such as “1 = Forest; 2 = Water” in a map saved by Findspot. */
export function nameCodes(codes: number[], description = ''): { names: Map<number, string>; worldcover: boolean } {
  const names = new Map<number, string>();
  for (const [, code, name] of description.matchAll(/(?:^|[\s;(])(\d+) = ([^;]+?)(?=;|\. |\.?$)/g)) names.set(Number(code), name.trim());
  if (names.size) return { names, worldcover: false };
  const worldcover = codes.length > 1 && codes.every((c) => WORLDCOVER.has(c)) && codes.some((c) => c >= 30);
  return { names: worldcover ? WORLDCOVER : names, worldcover };
}
