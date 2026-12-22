import { computed, signal } from '@preact/signals';
import * as a from './accuracy';
import { assess, atLeast, marginOf, type Assessment, type Estimate, type Unit } from './core/accuracy';
import { sayArea, sayWhen } from './core/describe';
import { lngLatToPixel, pixelSizeM, pixelToLngLat } from './core/geo';
import { seededRandom } from './core/stats';
import type { LngLat } from './core/types';
import * as s from './state';

/** The comparison of a map with what is on the ground: the matrix, what it says, and a report of it. */

/** Random check points, places that somebody chose, or a whole map of the ground. */
export type TruthKind = 'sample' | 'places' | 'raster';
export const KINDS: TruthKind[] = ['sample', 'places', 'raster'];
const chosenKind = signal<TruthKind | null>(null);
export const testing = computed(() => a.places.value.filter((p) => p.role === 'test'));
export const has = computed((): Record<TruthKind, boolean> => ({
  sample: Boolean(a.sample.value?.points.some((p) => typeof p.answer === 'number')),
  places: testing.value.length > 0,
  raster: a.rasterFits.value && Object.values(a.raster.value!.classOf).some((c) => c !== null),
}));
/** What the map is tested with. Each kind says something else, so they are never mixed. */
export const kind = computed((): TruthKind | null => (chosenKind.value && has.value[chosenKind.value] ? chosenKind.value : (KINDS.find((k) => has.value[k]) ?? null)));
export const chooseKind = (k: TruthKind): void => void (chosenKind.value = k);

/** Whether places that taught the map are left out of its test. */
export const leaveTaught = signal(true);
/** Whether every pixel of an area counts, or each area once. */
export const areasBy = signal<'pixels' | 'areas'>('pixels');
/** Whether the table shows how many places there are or which share of the ground they stand for. */
export const tableIn = signal<'counts' | 'shares'>('counts');
/** The cell whose places are marked on the map. */
export const cell = signal<{ map: number; truth: number } | null>(null);

export interface Outcome {
  kind: TruthKind;
  /** The order of the rows and columns. */
  classes: a.TruthClass[];
  is: Assessment;
  /** Places drawn at random, whose figures hold for the whole map. */
  random: boolean;
  /** What a count means: a point, a pixel or an area. */
  unit: 'point' | 'pixel' | 'area' | 'place';
  left: { taught: number; off: number; clash: number; unsure: number; open: number };
  /** Classes of the map without a single answered check point. */
  empty: string[];
  /** Where the map says one thing and the ground another, at most MOST_SHOWN of each. */
  where: Map<string, LngLat[]>;
}
const MOST_SHOWN = 200;
const cellKey = (map: number, truth: number): string => `${map} ${truth}`;

export const outcome = computed((): Outcome | null => {
  const t = a.tested.value;
  const k = kind.value;
  if (!t || !k) return null;
  const list = a.classesNow.value;
  const at = new Map(list.map((c, i) => [c.id, i]));
  const { width } = t.grid;
  // The class on the ground that the map claims for each of its values.
  const says = new Array<number>(256).fill(-1);
  for (const c of t.classes) says[c.value] = at.get(a.linkOf(t, c.value) ?? -1) ?? -1;
  const taught = leaveTaught.value ? a.nearTaught.value : null;
  const left: Outcome['left'] = { taught: 0, off: 0, clash: 0, unsure: 0, open: 0 };
  const where: Outcome['where'] = new Map();
  const show = (map: number, truth: number, place: LngLat): void => {
    const key = cellKey(map, truth);
    const old = where.get(key);
    if (!old) where.set(key, [place]);
    else if (old.length < MOST_SHOWN) old.push(place);
  };
  const units: Unit[] = [];
  /** What the map says at a pixel, or −1 where it says nothing or was taught. */
  const mapAt = (i: number): number => {
    if (says[t.labels[i]] < 0) left.off++;
    else if (taught?.[i]) left.taught++;
    else return says[t.labels[i]];
    return -1;
  };
  let unit: Outcome['unit'] = 'point';
  let sizes: number[] | null = null;
  const empty: string[] = [];

  if (k === 'sample') {
    const sample = a.sample.value!;
    sizes = sample.strata.map((x) => x.size);
    for (const p of sample.points) {
      if (p.answer === null) left.open++;
      else if (p.answer === 'unsure' || !at.has(p.answer)) left.unsure++;
      else {
        const px = lngLatToPixel(t.grid, p.at);
        const map = px ? mapAt(px.row * width + px.col) : (left.off++, -1);
        const truth = at.get(p.answer)!;
        // Points where the map says nothing stay in the sums, because they belong to the way the points were drawn.
        units.push({ map, truth, n: 1, cluster: p.id, stratum: p.stratum });
        if (map >= 0) show(map, truth, p.at);
      }
    }
    sample.strata.forEach((x, h) => x.size && !units.some((u) => u.stratum === h) && empty.push(x.name));
  } else if (k === 'places') {
    const all = testing.value.filter((p) => at.has(p.classId));
    // Pixels that two places share count once, and not at all if the places disagree.
    const truths = new Int16Array(t.labels.length).fill(-1);
    const CLASH = -2;
    for (const p of all) {
      for (const i of a.pixelsOf(p.shape, t.grid)) {
        const truth = at.get(p.classId)!;
        if (truths[i] === -1) truths[i] = truth;
        else if (truths[i] >= 0 && truths[i] !== truth) {
          truths[i] = CLASH;
          left.clash++;
        }
      }
    }
    const done = new Uint8Array(t.labels.length);
    const points = all.every((p) => p.shape.type === 'Point');
    unit = points ? 'point' : areasBy.value === 'pixels' ? 'pixel' : all.some((p) => p.shape.type === 'Point') ? 'place' : 'area';
    for (const p of all) {
      const pixels = a.pixelsOf(p.shape, t.grid);
      if (!pixels.length) left.off++;
      const truth = at.get(p.classId)!;
      const found = new Map<number, number>();
      for (const i of pixels) {
        if (done[i] || truths[i] === CLASH) continue;
        done[i] = 1;
        const map = mapAt(i);
        if (map >= 0) found.set(map, (found.get(map) ?? 0) + 1);
      }
      if (!found.size) continue;
      const most = [...found].sort((x, y) => y[1] - x[1])[0][0];
      for (const [map, n] of areasBy.value === 'pixels' ? found : [[most, 1]]) {
        units.push({ map, truth, n, cluster: p.id, stratum: 0 });
        show(map, truth, a.spotOf(p));
      }
    }
  } else {
    unit = 'pixel';
    const { values, classOf } = a.raster.value!;
    const n = list.length;
    const counts = new Array<number>(n * n).fill(0);
    const truthOf = new Map(Object.entries(classOf).map(([code, id]) => [Number(code), id === null ? -1 : (at.get(id) ?? -1)]));
    const each = (visit: (i: number, cellAt: number) => void): void => {
      for (let i = 0; i < values.length; i++) {
        const truth = truthOf.get(values[i]) ?? -1;
        if (truth < 0) continue;
        const map = mapAt(i);
        if (map >= 0) visit(i, map * n + truth);
      }
    };
    each((_, c) => counts[c]++);
    const { off, taught: near } = left;
    // A few pixels of each kind, spread over the image, to look at.
    const random = seededRandom(1);
    each((i, c) => random() < MOST_SHOWN / counts[c] && show(Math.floor(c / n), c % n, pixelToLngLat(t.grid, i % width, Math.floor(i / width))));
    Object.assign(left, { off, taught: near });
    counts.forEach((m, c) => m && units.push({ map: Math.floor(c / n), truth: c % n, n: m, cluster: 0, stratum: 0 }));
  }
  const is = assess(units, list.length, sizes, k === 'raster');
  return is && { kind: k, classes: list, is, random: k === 'sample', unit, left, empty, where };
});

export const placesIn = (o: Outcome, map: number, truth: number): LngLat[] => o.where.get(cellKey(map, truth)) ?? [];

// ---------- Saying what it means ----------

const percent = (v: number): string => (v > 0 && v < 0.005 ? 'under 1%' : v < 1 && v > 0.995 ? 'over 99%' : `${Math.round(v * 100)}%`);
export const sayPercent = percent;
/** Such as “84% ± 5”. When all were right the usual margin would promise too much, so the lowest likely share stands there. */
export function sayEstimate(e: Estimate | null, every = false): string {
  if (!e) return '–';
  if (every) return percent(e.value);
  if (e.value === 1) return e.places > 1 ? `100%, at least ${percent(atLeast(e.places))}` : '100%';
  const m = marginOf(e);
  return m === null || (m === 0 && e.value === 0) ? percent(e.value) : `${percent(e.value)} ± ${Math.max(1, Math.round(m * 100))}`;
}

export const sum = (list: number[]): number => list.reduce((x, y) => x + y, 0);
export const countOf = (o: Outcome): number => sum(o.is.counts.flat());
const say = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
export const sayUnits = (o: Outcome, n: number): string => say(n, o.unit);

/** The commonest mistake, with the classes it is between. */
export function worst(o: Outcome): { map: number; truth: number; n: number; share: number } | null {
  let best = null;
  const by = o.random ? o.is.shares : o.is.counts;
  for (const [map, row] of by.entries()) for (const [truth, v] of row.entries()) if (map !== truth && v > 0 && (!best || v > best.v)) best = { map, truth, v };
  return best && { map: best.map, truth: best.truth, n: o.is.counts[best.map][best.truth], share: o.is.shares[best.map][best.truth] };
}

/** The matrix in sentences, the most important first. */
export function sayings(o: Outcome): string[] {
  const { is, classes } = o;
  const name = (i: number): string => `“${classes[i].name}”`;
  const out: string[] = [];
  const mistake = worst(o);
  if (mistake) out.push(`Its commonest mistake is to take ${name(mistake.truth)} for ${name(mistake.map)}, at ${sayUnits(o, mistake.n)}.`);
  const low = (list: (Estimate | null)[]): { i: number; e: Estimate } | null => list.map((e, i) => ({ e, i })).filter((x): x is { e: Estimate; i: number } => x.e !== null && x.e.value < 1).sort((x, y) => x.e.value - y.e.value)[0] ?? null;
  const [u, p] = [low(is.users), low(is.producers)];
  if (u) out.push(`Trust it least where it says ${name(u.i)}: that is right ${percent(u.e.value)} of the time.`);
  if (p) out.push(`It misses ${name(p.i)} most often, and finds ${percent(p.e.value)} of it.`);
  if (classes.length > 1) {
    const gain = is.overall.value - is.guess.value;
    out.push(`Calling everything ${name(is.guess.index)} would score ${percent(is.guess.value)}, so the map ${gain > 0.1 ? 'knows a good deal more than that' : gain > 0.02 ? 'does only a little better' : 'does no better than that'}.`);
  }
  return out;
}

export interface Notice {
  id: string;
  title: string;
  text: string;
}
/** Fewest places in a class for a figure worth reporting, the old rule of thumb (Congalton 1991). */
const FEW = 50;

/** What could mislead whoever reads the figures. */
export function notices(o: Outcome): Notice[] {
  const { is, classes, left } = o;
  const out: Notice[] = [];
  const t = a.tested.value!;
  if (o.empty.length) out.push({ id: 'empty', title: `Nothing is checked yet where the map says ${listed(o.empty)}`, text: 'The figures leave out that part of the map altogether. Answer a few of its points before you use them.' });
  if (left.open && o.random) out.push({ id: 'open', title: `${say(left.open, 'point')} still to answer`, text: 'They come in a random order, so the figures are fair already. They become surer with every answer.' });
  if (o.kind === 'places') out.push({ id: 'chosen', title: 'These places were chosen, not drawn at random', text: 'People tend to choose clear and typical places, where a map is right more often than elsewhere. The figures hold for these places. For the map as a whole, use random check points.' });
  if (left.taught) out.push({ id: 'taught', title: `${say(left.taught, o.kind === 'places' && o.unit !== 'point' ? 'pixel' : o.unit)} beside examples that taught the map ${left.taught === 1 ? 'is' : 'are'} left out`, text: 'The map has seen the answer there, so a test at the same spot says nothing about the rest of the map.' });
  if (!leaveTaught.value && a.nearTaught.value) out.push({ id: 'seen', title: 'Places that taught the map are counted too', text: 'The map has seen the answer there, so the figures are probably too good.' });
  // Every pixel of an area is right or wrong together with its neighbours, so what counts here is separate places.
  const few = o.kind === 'raster' ? [] : classes.flatMap((c, i) => ((is.users[i]?.places ?? 0) < FEW && t.classes.some((m) => a.linkOf(t, m.value) === c.id) ? [`${c.name} (${is.users[i]?.places ?? 0})`] : []));
  if (few.length) out.push({ id: 'few', title: `Fewer than ${FEW} places where the map says ${listed(few)}`, text: `Figures for ${few.length === 1 ? 'this class' : 'these classes'} are only a rough guide. ${FEW} places for each class is the usual rule of thumb. The ± beside a figure says how rough it is.` });
  const lone = classes.filter((c) => !t.classes.some((m) => a.linkOf(t, m.value) === c.id));
  if (lone.length) out.push({ id: 'lone', title: `The map has no class for ${listed(lone.map((c) => c.name))}`, text: 'Every such place therefore counts as a mistake. If one of the map’s classes includes it, say so in the first step, under what each class stands for.' });
  if (left.clash) out.push({ id: 'clash', title: `${say(left.clash, 'pixel')} with two answers left out`, text: 'Places of different classes overlap there.' });
  if (left.unsure) out.push({ id: 'unsure', title: `${say(left.unsure, 'point')} left out because you could not tell`, text: 'If these are mostly in one kind of ground, the figures look better than they should. Say in your report how many there were.' });
  if (o.kind === 'raster') for (const [i, n] of a.raster.value!.notes.entries()) out.push({ id: `raster-${i}`, title: n.startsWith('Its numbers') ? 'This ground truth is itself a map' : n.startsWith('Its pixels') ? 'The two maps differ in detail' : 'The ground truth uses another map system', text: n });
  return out;
}

export function listed(list: string[]): string {
  return list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
}

// ---------- Report ----------

/** Share of the ground that a class covers by the map and by the ground truth, as areas. */
export function areas(o: Outcome): { mapped: number; ground: number; margin: number | null }[] {
  const sample = a.sample.value;
  const px = sample && pixelSizeM(sample.grid);
  const all = px ? sum(sample.strata.map((x) => x.size)) * px.x * px.y : 0;
  return o.classes.map((_, i) => ({ mapped: o.is.mapped[i] * all, ground: o.is.ground[i].value * all, margin: marginOf(o.is.ground[i]) === null ? null : marginOf(o.is.ground[i])! * all }));
}

const exact = (v: number): string => `${(v * 100).toFixed(1)}%`;
const withMargin = (e: Estimate, every: boolean): string => {
  const m = marginOf(e);
  return every || m === null || e.value === 1 ? exact(e.value) : `${exact(e.value)} (± ${exact(m)})`;
};

/** How the test was made and what came out, ready to paste into a paper. */
export function reportText(o: Outcome): string {
  const t = a.tested.value!;
  const scene = s.scene.value!;
  const { is, classes, left } = o;
  const every = o.kind === 'raster';
  const px = Math.round(pixelSizeM(t.grid).x * 10) / 10;
  const out = [`The map tested is “${t.name}”${t.technical === t.name ? '' : ` (${t.technical})`}, made with Findspot from ${scene.sensorName}, ${sayWhen(scene)}, in pixels of ${px} m.`];
  const n = countOf(o);
  if (o.kind === 'sample') {
    const x = a.sample.value!;
    out.push(
      x.how === 'anywhere'
        ? `It was tested with ${say(n, 'check point')} drawn at random from the whole map (seed ${x.seed}).`
        : `It was tested with ${say(n, 'check point')} drawn at random within each class of the map (stratified random sampling, seed ${x.seed}), ${x.how === 'equal' ? 'the same number for each class' : 'shared out halfway between an equal number for each class and a number in proportion to its area'}: ${listed(x.strata.map((h, i) => `${x.points.filter((p) => p.stratum === i && typeof p.answer === 'number').length} in ${h.name}`))}.`,
      x.skip ? 'No point was drawn within two pixels of a training example, and that ground is left out of the weights.' : '',
      `Each point stands for one pixel, whose class was judged by eye from imagery${x.blind ? ' without seeing the map' : ''}.`,
      left.unsure ? `${say(left.unsure, 'point')} could not be judged and ${left.unsure === 1 ? 'was' : 'were'} left out.` : '',
      'Accuracies and areas are weighted by the share of the map that each part of the sample stands for (Olofsson and others 2014; Stehman 2014).',
    );
  } else if (o.kind === 'places') {
    const files = [...new Set(testing.value.map((p) => p.from))];
    const from = files.map((f) => ({ clicked: 'points placed by hand', drawn: 'areas drawn by hand', Teach: 'examples held back from training' })[f] ?? (s.hideLocation.value ? 'a file' : `the file “${f}”`));
    const points = testing.value.filter((p) => p.shape.type === 'Point').length;
    const drawn = testing.value.length - points;
    out.push(`It was tested with ${listed([points ? say(points, 'point') : '', drawn ? say(drawn, 'area') : ''].filter(Boolean))} from ${listed([...new Set(from)])}${drawn ? `, ${areasBy.value === 'pixels' ? `which hold ${say(n, 'pixel')}. The margins allow for pixels of one area not being independent` : 'each counted once, by its commonest class on the map'}` : ''}.`, 'The places were chosen and not drawn at random, so the figures describe these places and not the map as a whole.');
  } else {
    const r = a.raster.value!;
    out.push(`It was compared pixel by pixel with ${s.hideLocation.value ? 'another map of classes' : `“${r.name}”`}, whose pixels are ${Math.round(r.pixel * 10) / 10} m wide, over ${say(n, 'pixel')}. Where several of its pixels fall in one, the commonest class counts.`);
  }
  if (left.taught) out.push(`Places within two pixels of a training example were left out (${left.taught.toLocaleString('en-GB')}).`);
  out.push(`Overall accuracy is ${withMargin(is.overall, every)}${every ? '' : ', with the 95% margin in brackets'}. Calling everything ${classes[is.guess.index].name} would score ${exact(is.guess.value)}. Of the disagreement, ${exact(is.quantity)} comes from too much or too little of a class and ${exact(is.allocation)} from classes in the wrong place (Pontius and Millones 2011).`);
  out.push(...classes.map((c, i) => `${c.name}: user’s accuracy ${is.users[i] ? withMargin(is.users[i], every) : 'not known'}, producer’s accuracy ${is.producers[i] ? withMargin(is.producers[i], every) : 'not known'}.`));
  if (o.random) out.push(`Areas estimated from the check points: ${areas(o).map((x, i) => `${classes[i].name} ${sayArea(x.ground)}${x.margin === null ? '' : ` (± ${sayArea(x.margin)})`}, ${sayArea(x.mapped)} on the map`).join('; ')}.`);
  return out.filter(Boolean).join(' ');
}

/** The table with its totals and accuracies, for a spreadsheet. */
export function matrixCsv(o: Outcome): string {
  const { is, classes } = o;
  const every = o.kind === 'raster';
  const quote = (v: string | number): string => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v));
  const cut = (v: number | null | undefined): string => (v === null || v === undefined ? '' : String(Number(v.toFixed(4))));
  const margin = (e: Estimate | null): string => (every || !e ? '' : cut(marginOf(e)));
  const names = classes.map((c) => c.name);
  const rows: (string | number)[][] = [
    [`Counts of ${o.unit}s. Rows are the map and columns are the ground truth.`],
    ['', ...names, 'Total', 'User’s accuracy', '95% margin'],
    ...is.counts.map((row, i) => [names[i], ...row, sum(row), cut(is.users[i]?.value), margin(is.users[i])]),
    ['Total', ...names.map((_, j) => sum(is.counts.map((r) => r[j]))), countOf(o)],
    ['Producer’s accuracy', ...is.producers.map((e) => cut(e?.value))],
    ['95% margin', ...is.producers.map(margin)],
    ['F1', ...is.f1.map(cut)],
    [],
    ['Overall accuracy', cut(is.overall.value), '95% margin', margin(is.overall)],
    ['Kappa', cut(is.kappa)],
    ['Quantity disagreement', cut(is.quantity)],
    ['Allocation disagreement', cut(is.allocation)],
  ];
  if (o.random) {
    const m2 = areas(o);
    rows.push([], ['Shares of the ground, corrected for how the points were drawn'], ['', ...names], ...is.shares.map((row, i) => [names[i], ...row.map(cut)]), [], ['Class', 'Area on the map, m2', 'Area by the check points, m2', '95% margin, m2'], ...m2.map((x, i) => [names[i], Math.round(x.mapped), Math.round(x.ground), x.margin === null ? '' : Math.round(x.margin)]));
  }
  // The mark at the start tells Excel that names with accents are UTF-8.
  return `\uFEFF${rows.map((r) => r.map(quote).join(',')).join('\r\n')}\r\n`;
}

/** The test in the file of settings. */
export function accuracyFacts(o: Outcome) {
  const t = a.tested.value!;
  const cut = (v: number | null | undefined): number | null => (v === null || v === undefined ? null : Number(v.toFixed(4)));
  const est = (e: Estimate | null) => e && { value: cut(e.value), margin_95: o.kind === 'raster' ? null : cut(marginOf(e)) };
  const x = a.sample.value;
  return {
    map: t.name,
    ground_truth: { sample: 'random check points', places: 'chosen places', raster: 'a map of classes' }[o.kind],
    sampling: o.random && x ? { how: x.how, seed: x.seed, strata: x.strata.map((h, i) => ({ name: h.name, pixels: h.size, points: x.points.filter((p) => p.stratum === i).length })), answered_without_seeing_the_map: x.blind } : undefined,
    counted_by: o.unit,
    classes: o.classes.map((c) => c.name),
    rows_map_columns_ground: o.is.counts,
    overall: est(o.is.overall),
    users_accuracy: o.is.users.map(est),
    producers_accuracy: o.is.producers.map(est),
    kappa: cut(o.is.kappa),
    quantity_disagreement: cut(o.is.quantity),
    allocation_disagreement: cut(o.is.allocation),
    left_out: o.left,
    stands_for: Object.fromEntries(t.classes.map((c) => [c.name, a.classes.value.find((k) => k.id === a.linkOf(t, c.value))?.name])),
  };
}
