import { CARE, ENDS, ENTRIES, INDEX_PAPERS, LICENCE, SOURCE, WHY, type Entry, type Topic } from './awesome';
import { fromFormula, isOwn, ownIndex } from './indices';
import { BAND_NAMES, lookAlsoIn, measureById, measureProblem, MEASURES, MORE_MEASURES, type Measure } from './measures';
import { addPapers, paper, reference, type PaperId, type Reading } from './papers';
import { gapsBetween, type Gap, type Reading as Place } from './separate';
import { BURN, PLANTS, RADAR, RAMPS, SOIL, TOWN, WATER } from './ramps';
import type { BandKey, Scene } from './types';

/**
 * Every index that Findspot knows, to search and to choose from: those of the catalogue Awesome Spectral Indices, and
 * those of its own that are not in there. The workers never import this file, because the list is long.
 */

export { LICENCE, SOURCE, type Entry, type Topic };

export const CATALOGUE: Reading = { id: 'montero', on: 'the catalogue that it was taken from' };

export const TOPICS: { id: Topic; name: string; tip: string; /** Other words that people search for. */ words: string }[] = [
  { id: 'plants', name: 'Plants', tip: 'How much grows, how green it is and how much water it holds. Crop marks show here first.', words: 'vegetation crops crop marks trees forest leaves grass' },
  { id: 'water', name: 'Water', tip: 'Rivers, lakes, floods and wet ground.', words: 'river lake sea flood wetland pond moat canal damp' },
  { id: 'soil', name: 'Soil', tip: 'Ground without plants, and its colour and brightness.', words: 'earth ground soil marks clearing field' },
  { id: 'rock', name: 'Rock', tip: 'Minerals in bare rock and soil, such as iron and clay.', words: 'minerals geology iron clay stone quarry' },
  { id: 'towns', name: 'Towns', tip: 'Buildings, roads and roofs.', words: 'urban built-up buildings houses city roads roofs settlement' },
  { id: 'burnt', name: 'Burnt', tip: 'Recent fires and how badly they burnt.', words: 'fire burned charcoal ash' },
  { id: 'snow', name: 'Snow', tip: 'Snow and ice, and telling them from cloud.', words: 'ice glacier' },
  { id: 'cloud', name: 'Cloud', tip: 'Cloud and its shadow.', words: 'shadow haze' },
  { id: 'radar', name: 'Radar', tip: 'For Sentinel-1, which sees by its own radio waves, through cloud and at night.', words: 'sentinel-1 sar backscatter' },
];

const RAMP: Record<(typeof ENDS)[keyof typeof ENDS][2], string[]> = { PLANTS, WATER, SOIL, BURN, TOWN };

export const ENTRY_COUNT = ENTRIES.length;
export const INDEX_PAPER_IDS = Object.keys(INDEX_PAPERS) as PaperId[];

const entryById = new Map(ENTRIES.map((e) => [e.id, e]));

addPapers(INDEX_PAPERS);
lookAlsoIn((id) => (id.startsWith('asi-') ? make(id) : isOwn(id) ? ownIndex(id, everyMeasure()) : null));

let every: Measure[] | null = null;
/** Every score there is, to recognise a formula by. Findspot's own come first and then the best known. One band by itself is not worth a name. */
export function everyMeasure(): Measure[] {
  if (!every) {
    const known = ENTRIES.filter((e) => typeof e.typed === 'string' && !e.built && !e.as).sort((a, b) => (b.cited ?? 0) - (a.cited ?? 0));
    every = [...MEASURES, ...MORE_MEASURES, ...known.map((e) => measureById(`asi-${e.id}`)).filter((m) => m.needs.length > 1)];
  }
  return every;
}

/** Which wavelengths a picture has, for the few formulas with wavelengths in them. */
type Satellite = 'sentinel2' | 'landsat' | 'planet';
const satelliteOf = (sensorId = ''): Satellite => (sensorId.startsWith('landsat') ? 'landsat' : sensorId.includes('planet') ? 'planet' : 'sentinel2');

/** The id under which measureById finds an entry, or null where Findspot cannot work it out. */
function idOf(e: Entry, sensorId?: string): string | null {
  if (e.built) return e.built;
  if (!e.typed) return null;
  if (typeof e.typed === 'string') return `asi-${e.id}`;
  // A satellite with no version of its own lacks the bands, and any other version says which.
  const satellite = satelliteOf(sensorId);
  return `asi-${e.id}@${e.typed[satellite] ? satellite : Object.keys(e.typed)[0]}`;
}

/** The same index with the wavelengths of another picture. */
export function onSensor(id: string, sensorId?: string): string {
  const e = id.includes('@') ? entryById.get(id.slice(4, id.indexOf('@'))) : undefined;
  return (e && idOf(e, sensorId)) ?? id;
}

/** The entry of the catalogue behind a score, if it has one. */
export function entryOf(measureId: string): Entry | null {
  return (measureId.startsWith('asi-') ? entryById.get(measureId.slice(4).split('@')[0]) : ENTRIES.find((e) => e.built === measureId && !e.as)) ?? null;
}

export const inCatalogue = (id: string): Entry | undefined => entryById.get(id);

const upper = (t: string): string => t[0].toUpperCase() + t.slice(1);
/** "Red, green and blue". */
export const listed = (all: string[]): string => (all.length < 2 ? (all[0] ?? '') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
const named = (keys: BandKey[] = []): string => listed(keys.map((k) => BAND_NAMES[k] ?? k));

/** Says from its bands alone when a score is high. */
function sayBands({ up = [], down = [] }: Entry, needs: BandKey[]): string {
  const is = (k: BandKey[]): string => (k.length > 1 ? 'are' : 'is');
  if (!up.length && !down.length) return needs.length > 1 ? `Worked out from ${named(needs)} together, and no single one of them decides it.` : `Worked out from ${named(needs)} alone.`;
  return `High where ${[up.length && `${named(up)} ${is(up)} strong`, down.length && `${named(down)} ${is(down)} weak`].filter(Boolean).join(' and ')}.`;
}

/** What a high and a low score mean, in words about the ground, or else about the bands. */
function endsOf({ ends, up = [], down = [] }: Entry): [string, string] {
  if (ends) return [ENDS[ends][0], ENDS[ends][1]];
  const of = (k: BandKey[], other: BandKey[]): string => (k.length ? `${upper(named(k))} stronger` : other.length ? `${upper(named(other))} weaker` : '');
  return [of(up, down), of(down, up)];
}

function make(id: string): Measure | null {
  const [name, satellite] = id.slice(4).split('@') as [string, Satellite | undefined];
  const e = entryById.get(name);
  const typed = typeof e?.typed === 'object' ? satellite && e.typed[satellite] : e?.typed;
  if (!e || !typed) return null;
  const [high, low] = endsOf(e);
  const m = fromFormula({
    id,
    about: e.topic === 'plants' ? 'plants' : e.topic === 'water' || e.topic === 'snow' ? 'water' : 'ground',
    name: e.name,
    technical: e.id,
    typed,
    what: '',
    high,
    low,
    goodFor: e.use ?? '',
    misleads: ['Findspot has not tested this index. Check it on places you know before you trust it.', ...(e.care ?? []).map((k) => CARE[k])].join(' '),
    papers: [{ id: e.paper as PaperId, on: 'the source of this index' }, CATALOGUE],
    ramp: e.ends ? RAMP[ENDS[e.ends][2]] : e.topic === 'radar' ? RADAR : RAMPS.viridis.stops,
    floor: 0,
  });
  // Decibels are no reflectance, whatever fixed numbers the formula holds.
  return { ...m, what: `${e.use ?? ''} ${sayBands(e, m.needs)}`.trim(), needsReflectance: m.needsReflectance && m.kinds.includes('optical') ? true : undefined };
}

/** What indices need to know about a picture. */
export type Pictured = Pick<Scene, 'bands' | 'units' | 'kind'> & { sensorId?: string };

/** One line of the list. */
export interface Listed {
  /** Its short name, which is unique in the list. */
  key: string;
  name: string;
  use: string;
  topic: Topic;
  /** Left out for a score of Findspot's own that the catalogue does not have. */
  entry?: Entry;
  /** Left out where Findspot cannot work it out on any picture. */
  measure?: Measure;
  /** Why this picture cannot make it, or null when it can. */
  problem: string | null;
  /** Other published names for the same numbers and the same use. */
  also: Entry[];
  /** How often its paper has been cited, so that well-known ones can come first. */
  cited: number;
}

const TOPIC_OF_OWN: Record<string, Topic> = { clay: 'rock', iron: 'rock', ferrous: 'rock', redness: 'soil', pisi: 'towns', rough: 'radar' };

const lists = new WeakMap<object, Listed[]>();

/** Every index, with whether this picture can make it. */
export function libraryFor(scene: Pictured): Listed[] {
  const known = lists.get(scene);
  if (known) return known;
  const list = ENTRIES.filter((e) => !e.as).map((entry): Listed => {
    const id = idOf(entry, scene.sensorId);
    const measure = id ? measureById(id) : undefined;
    return {
      key: entry.id,
      name: measure?.name ?? entry.name,
      use: measure?.goodFor ?? entry.use ?? '',
      topic: entry.topic,
      entry,
      measure,
      problem: measure ? (measure.kinds.includes(scene.kind) ? measureProblem(measure, scene) : OTHER_KIND[measure.kinds[0]]) : WHY[entry.why!],
      also: ENTRIES.filter((e) => e.as === entry.id),
      cited: entry.cited ?? 0,
    };
  });
  const built = new Set(ENTRIES.map((e) => e.built));
  const own = [...MEASURES, ...MORE_MEASURES].filter((m) => !built.has(m.id) && !m.kinds.includes('elevation'));
  for (const m of own) {
    const topic = TOPIC_OF_OWN[m.id] ?? (m.kinds.includes('radar') ? 'radar' : m.about === 'plants' ? 'plants' : m.about === 'water' ? 'water' : 'soil');
    list.push({ key: m.technical, name: m.name, use: m.goodFor, topic, measure: m, problem: m.kinds.includes(scene.kind) ? measureProblem(m, scene) : OTHER_KIND[m.kinds[0]], also: [], cited: 0 });
  }
  lists.set(scene, list);
  return list;
}

const OTHER_KIND: Record<Scene['kind'], string> = {
  radar: 'Needs a radar picture, such as one from Sentinel-1.',
  optical: 'Needs a picture made from light, such as one from Sentinel-2.',
  elevation: 'Needs heights.',
};

/** Whether it is one of the scores that Findspot describes itself, which are those that specialists use most. */
export const isShort = (x: Listed): boolean => !x.measure?.id.startsWith('asi-') && !x.problem;
/** Some scores have no short name, only a longer one that says how they are made. */
export const shortName = (x: Listed): string => (x.measure && !x.measure.technical.includes(' ') ? x.measure.technical : x.entry ? x.key : x.name);
export const byName = (a: Listed, b: Listed): number => shortName(a).localeCompare(shortName(b), 'en');
/** The usual ones first, and then the most cited. */
export const byFame = (a: Listed, b: Listed): number => Number(isShort(b)) - Number(isShort(a)) || b.cited - a.cited || byName(a, b);

/** Puts first what sets two places furthest apart on the map. The list comes in the order that decides between those that do equally well. */
export function rankApart(list: Listed[], gaps: ReadonlyMap<string, Gap>): Listed[] {
  // Many formulas are another one written differently. In a ranking they would push everything else down.
  const once = list.filter((x) => !(x.entry?.twin && x.entry.twin[1] !== 'order' && list.some((y) => y.key === x.entry!.twin![0])));
  // In steps of 5%, because smaller differences mean nothing.
  const gap = (x: Listed): number => Math.round((gaps.get(x.measure!.id)?.seen ?? -1) * 20);
  return once.sort((a, b) => gap(b) - gap(a));
}

export interface Best {
  /** The first of the long list. */
  first: { x: Listed; gap: Gap };
  /** The first of those that Findspot describes itself. Often the same one. */
  usual: { x: Listed; gap: Gap } | null;
  /** Out of how many. */
  of: number;
}
let lastBest: { scene: Scene; key: string; best: Best | null } | null = null;
/** Which indices set two places furthest apart, by the same rule as the long list has when it is sorted by them. */
export function bestApart(scene: Scene, a: Place[], b: Place[]): Best | null {
  const key = [...a, ...b].map((x) => x.value).join();
  if (lastBest?.scene === scene && lastBest.key === key) return lastBest.best;
  const can = libraryFor(scene).filter((x) => !x.problem).sort(byFame);
  const gaps = new Map(gapsBetween(scene, can.map((x) => x.measure!), a, b).map((g) => [g.measure.id, g]));
  const ranked = rankApart(can, gaps).flatMap((x) => (gaps.has(x.measure!.id) ? [{ x, gap: gaps.get(x.measure!.id)! }] : []));
  const best = ranked.length ? { first: ranked[0], usual: ranked.find((r) => isShort(r.x)) ?? null, of: can.length } : null;
  lastBest = { scene, key, best };
  return best;
}

/** How many of them this picture can make. */
export const countFor = (scene: Pictured): number => libraryFor(scene).filter((x) => !x.problem).length;

const plain = (t: string): string =>
  t
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

const BAND_WORDS: Partial<Record<BandKey, string>> = { nir: 'nir infrared', nir2: 'nir infrared', swir1: 'swir infrared', swir2: 'swir infrared', rededge: 'rededge', vv: 'sentinel-1', vh: 'sentinel-1' };

interface Words {
  names: string;
  rest: string;
  /** Words for its topic, which would find far too much where something better matches. */
  topic: string;
}
const words = new WeakMap<Listed, Words>();
function wordsOf(x: Listed): Words {
  let w = words.get(x);
  if (!w) {
    const topic = TOPICS.find((t) => t.id === x.topic)!;
    const bands = (x.measure?.needs ?? []).map((k) => `${BAND_NAMES[k] ?? k} ${BAND_WORDS[k] ?? ''}`);
    const papers = [x.entry?.paper, ...(x.measure?.papers ?? []).map((p) => p.id), ...x.also.map((e) => e.paper)].filter((p) => p && p !== 'montero') as PaperId[];
    words.set(
      x,
      (w = {
        names: plain([x.key, x.name, x.entry?.name, x.measure?.technical, ...x.also.flatMap((e) => [e.id, e.name])].join(' ')),
        rest: plain([x.use, topic.name, ...bands, x.measure?.high, x.measure?.low, ...x.also.map((e) => e.use), ...papers.map((p) => `${paper(p).authors} ${paper(p).year}`)].join(' ')),
        topic: plain(`${topic.name} ${topic.words}`),
      }),
    );
  }
  return w;
}

/** The lines that hold every word of a search, those with it in their name first. Where none does, whole topics that go by that word. */
export function searchLibrary(list: Listed[], text: string): Listed[] {
  const asked = plain(text).split(/[\s,]+/).filter(Boolean);
  if (!asked.length) return list;
  const whole = asked.join(' ');
  const rank = (x: Listed): number => {
    const { names, rest } = wordsOf(x);
    if (!asked.every((a) => names.includes(a) || rest.includes(a))) return 9;
    const short = [x.key, x.measure?.technical ?? '', ...x.also.map((e) => e.id)].map(plain);
    return short.includes(whole) ? 0 : short.some((k) => k.startsWith(whole)) ? 1 : asked.every((a) => names.includes(a)) ? 2 : 3;
  };
  const found = list.map((x) => ({ x, r: rank(x) })).filter((y) => y.r < 9);
  if (!found.length) return list.filter((x) => asked.every((a) => wordsOf(x).topic.includes(a)));
  return found.sort((a, b) => a.r - b.r).map((y) => y.x);
}

/** What stands behind an index, for a reference list: its own paper, then the catalogue. */
export function citationsFor(m: Pick<Measure, 'papers'>, entry?: Entry | null): string[] {
  const ids = [...m.papers.map((p) => p.id), ...(entry ? [entry.paper as PaperId, 'montero' as const] : [])];
  return [...new Set(ids)].map((id) => `${reference(id)} ${paper(id).url}`);
}
