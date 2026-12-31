// Turns the Awesome Spectral Indices catalogue into src/core/awesome.ts and docs/INDICES.md. See README.md beside this file.
// Run it from the top of the repository: node scripts/spectral-indices/build.mjs [the catalogue's own file, if you have it already]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFormula } from '../../src/core/formula.ts';
import { GROUND, GROUND_BANDS } from '../../src/core/ground.ts';
import { PAPERS } from '../../src/core/papers.ts';
import { FREE, PAPER_FIXES } from './papers.mjs';
import { BANDS, BUILT_IN, CARE, CORRECTED, ENDS, FORMULAS, HEAT, HEAT_AS, SHOW, STRETCH, TAKE_CARE, TO_BE_SET, WAVE_FORMULAS, WAVES, WHY, WHY_NOT } from './texts.mjs';

const COMMIT = 'c90cdce0f3f93b8ab167188e05b0547d2efa49a6';
const TAKEN = '2026-12-01';
const REPOSITORY = 'https://github.com/awesome-spectral-indices/awesome-spectral-indices';
const RAW = `https://raw.githubusercontent.com/awesome-spectral-indices/awesome-spectral-indices/${COMMIT}`;

const here = new URL('.', import.meta.url);
const file = process.argv[2];
const catalogue = file ? readFileSync(file, 'utf8') : await fetched(`${RAW}/output/v1/spectral-indices-dict.json`);
const LICENCE = file ? readFileSync(process.argv[3], 'utf8') : await fetched(`${RAW}/LICENSE`);
// Two indices are called GDVI. The catalogue keeps them apart by the key, so the key is the name here.
const all = Object.entries(JSON.parse(catalogue).SpectralIndices).map(([acronym, x]) => ({ ...x, acronym }));

async function fetched(url) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
  return answer.text();
}

const uses = new Map(
  readFileSync(new URL('uses.txt', here), 'utf8')
    .split('\n')
    .filter((l) => l.includes('|') && !l.startsWith('#'))
    .map((l) => l.split('|').map((x) => x.trim()))
    .map(([id, topic, ends, use]) => [id, { topic, ends: ends === '-' ? null : ends, use }]),
);
for (const id of uses.keys()) if (!all.some((x) => x.acronym === id)) throw new Error(`uses.txt names ${id}, which is not in the catalogue`);

/** Why these bands, how the formula works and where it misleads, by index. One that stands under another name has a line about itself alone. */
const lessons = new Map();
const sayings = new Map();
for (const name of readdirSync(new URL('explain/', here))) {
  for (const l of readFileSync(new URL(`explain/${name}`, here), 'utf8').split('\n')) {
    if (!l.includes('|') || l.startsWith('#')) continue;
    const [id, ...parts] = l.split('|').map((x) => x.trim());
    const [first, same] = id.split(' = ');
    if (lessons.has(first) || sayings.has(first)) throw new Error(`explain/${name} explains ${first} for the second time`);
    if (same) sayings.set(first, { same, says: parts[0] });
    else lessons.set(first, parts);
  }
}

// ---------- Papers ----------

const PARTICLES = new Set(['van', 'von', 'de', 'der', 'dos', 'da', 'del', 'la', 'le']);
/** Family names of two words that carry no small word to show it. */
const DOUBLE = [/ Balik Sanli$/, / Von Bargen$/, / Van Wittenberghe$/, / Al-Saad Al-Kuwari$/];

/** "Anatoly A. Gitelson" and "S K McFEETERS" become "Gitelson, A. A." and "McFeeters, S. K.". */
function author(raw) {
  const name = raw.replace(/[†*¶]/g, '').replace(/\s+/g, ' ').replace(/’/g, '’').trim();
  const words = name.split(' ');
  let cut = words.findIndex((w, i) => i > 0 && PARTICLES.has(w));
  if (cut < 0) cut = words.length - (DOUBLE.some((d) => d.test(` ${name}`)) ? 2 : 1);
  const family = words.slice(cut).map((w) => (/^[A-Z]{3,}$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w)).join(' ');
  const initials = words
    .slice(0, cut)
    .flatMap((w) => w.split('.').filter(Boolean))
    .flatMap((w) => (/^[A-Z]{2,3}$/.test(w) && w !== 'YU' ? [...w] : [w]))
    .map((w) => w.split('-').map((p) => `${p[0].toUpperCase()}.`).join('-'))
    .join(' ');
  return initials ? `${family}, ${initials}` : family;
}

const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]);
const clean = (t) =>
  t
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x002B;/g, '+')
    .replace(/<sup>.*?<\/sup>/gs, '')
    .replace(/<[^>]*>/g, '')
    .replace(/[¶☆]/g, '')
    .replace(/‐/g, '-')
    .replace(/---/g, ': ')
    .replace(/- eliminated/, '-eliminated')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.,]$/, '');
const shorter = (t) =>
  clean(t)
    .replace(/^Proceedings\. 2005 IEEE International Geoscience and Remote Sensing Symposium.*$/, 'IGARSS 2005')
    .replace(/^Proceedings of IGARSS '94.*$/, 'IGARSS 1994')
    .replace(/^IGARSS 2001\..*$/, 'IGARSS 2001')
    .replace(/^IEEE International Geoscience and Remote Sensing Symposium$/, 'IGARSS 2002')
    .replace(/^2021 IEEE International Geoscience and Remote Sensing Symposium IGARSS$/, 'IGARSS 2021')
    .replace(/^SPIE Proceedings$/, 'Proceedings of SPIE');

const doiOf = (url) => decodeURIComponent(/doi\.org\/(.+)$/.exec(url)?.[1] ?? /tandfonline\.com\/doi\/abs\/(.+)$/.exec(url)?.[1] ?? '').toLowerCase();
const known = new Map(Object.entries(PAPERS).filter(([, p]) => doiOf(p.url)).map(([id, p]) => [doiOf(p.url), id]));
/** The same paper under another address than a DOI. */
known.set('https://www.researchgate.net/publication/255718070_tropical_forest_cover_density_mapping', 'rikimaru');

const papers = {};
const paperOf = new Map();
/** Where the catalogue counts citations, the day it did so. */
let counted = '';
for (const x of all) {
  const link = x.source.source_link;
  const same = known.get(doiOf(link) || link.toLowerCase());
  const m = x.source.source_metadata ?? {};
  if (m.citations_metrics?.date) counted = m.citations_metrics.date;
  if (same) {
    paperOf.set(x.acronym, same);
    continue;
  }
  const url = (doiOf(link) ? `https://doi.org/${/doi\.org\/(.+)$/.exec(link)?.[1] ?? doiOf(link)}` : link).replace(/^http:/, 'https:');
  const before = Object.entries(papers).find(([, p]) => p.link === (doiOf(link) || link));
  if (before) {
    paperOf.set(x.acronym, before[0]);
    continue;
  }
  const fix = PAPER_FIXES[x.acronym] ?? {};
  const place = m.journal ? shorter(m.journal) : '';
  const p = {
    authors: fix.authors ?? (m.authors ? listed(m.authors.map(author)) : null),
    year: fix.year ?? m.year,
    title: fix.title ?? (m.title && clean(m.title)),
    where: fix.where ?? (place && `${place}${m.volume ? `${place.startsWith('IGARSS') ? ', volume' : ''} ${m.volume}` : ''}${m.volume && m.issue ? `(${m.issue.replace('-', '–')})` : ''}`),
    url: fix.url ?? url,
    ...(fix.free || FREE.some((f) => f.test(url)) ? { free: true } : {}),
    ...(fix.unsure ? { unsure: fix.unsure } : {}),
  };
  for (const k of ['authors', 'year', 'title', 'where']) if (!p[k]) throw new Error(`${x.acronym}: its paper has no ${k}. Add it to papers.mjs.`);
  const id = `asi-${x.acronym}`;
  papers[id] = { ...p, link: doiOf(link) || link };
  paperOf.set(x.acronym, id);
}

// ---------- Formulas ----------

const NUMBER = (v) => (v < 0 ? `(${v})` : String(v));

/** The formula in Findspot's words, or why there is none. */
function typed(x) {
  const why = whyNot(x);
  if (why) return { why };
  if (WAVE_FORMULAS[x.acronym]) {
    const { of, write } = WAVE_FORMULAS[x.acronym];
    return Object.fromEntries(Object.entries(WAVES).filter(([, w]) => of.every((k) => w[k])).map(([sensor, w]) => [sensor, write(w, sensor === 'sentinel2' ? 'NIRnarrow' : 'NIR')]));
  }
  if (CORRECTED[x.acronym]) return { any: CORRECTED[x.acronym][0] };
  if (FORMULAS[x.acronym]) return { any: FORMULAS[x.acronym] };
  // The narrow near-infrared band is a band of its own on Sentinel-2, and the only one on Landsat 8 and PlanetScope.
  const forms = x.bands.includes('N2') ? (x.bands.some((b) => /^RE[23]$/.test(b)) ? { any: 'NIRnarrow' } : { sentinel2: 'NIRnarrow', other: 'NIR' }) : { any: 'NIR' };
  return Object.fromEntries(Object.entries(forms).map(([sensor, narrow]) => [sensor, inWords(x, narrow)]));
}

function inWords(x, narrow) {
  const text = x.formula.replace(/[A-Za-z_][A-Za-z_\d]*/g, (w) => {
    if (w in x.constants) return NUMBER(x.constants[w].default_value);
    if (w === 'N2') return narrow;
    if (/^T1?$/.test(w)) return HEAT_AS[HEAT[x.acronym]];
    if (w in BANDS) return BANDS[w];
    if (w === 'log') return 'ln';
    throw new Error(`${x.acronym}: ${w} is not known. Add it to FORMULAS or WHY_NOT in texts.mjs.`);
  });
  return TO_BE_SET.includes(x.acronym) ? text : tidy(text);
}

/** Works out what is only numbers, as in (1 - 0.74), and leaves out "1 *". Indices whose numbers are there to be changed keep them in sight. */
function tidy(text) {
  const sums = { '+': (a, b) => a + b, '-': (a, b) => a - b };
  let now = readFormula(text).text;
  for (let before = ''; before !== now; ) {
    before = now;
    now = now
      .replace(/(\d+(?:\.\d+)?) \/ (\d+\.\d+)(?=\))/g, (_, a, b) => String(Number((a / b).toPrecision(4))))
      .replace(/\((\d+(?:\.\d+)?) ([+-]) (\d+(?:\.\d+)?)\)(?!\^)/g, (_, a, sign, b) => String(Number(sums[sign](Number(a), Number(b)).toPrecision(4))))
      .replace(/(^|[-+(] ?)1 \* /g, '$1');
  }
  return now;
}

function whyNot(x) {
  if (WHY_NOT[x.acronym]) return WHY_NOT[x.acronym];
  const uses = [...x.bands, ...x.polarizations];
  if (uses.some((b) => /^R\d/.test(b))) return 'narrow';
  if (uses.some((b) => /^H|^VH$/.test(b)) && uses.some((b) => /^H/.test(b))) return 'waves';
  return null;
}

// ---------- How each one behaves on typical ground ----------

const KEYS = GROUND_BANDS;
const NAMES = Object.keys(GROUND);
/** Scores of Findspot's own that the catalogue does not have. */
const OWN_LESSONS = ['nbr', 'ferrous', 'rough', 'slope', 'relief'];
let seed = 7;
const chance = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
/** Mixtures of that ground, so that bands go together as they do outdoors. */
const MIXED = Array.from({ length: 1500 }, () => {
  const [a, b] = [GROUND[NAMES[Math.floor(chance() * NAMES.length)]], GROUND[NAMES[Math.floor(chance() * NAMES.length)]]];
  const w = chance();
  return a.map((v, i) => (v * w + b[i] * (1 - w)) * (KEYS[i] === 'heat' ? 0.99 + 0.02 * chance() : KEYS[i][0] === 'v' ? 0.95 + 0.1 * chance() : 0.85 + 0.3 * chance()));
});
const on = (f, rows, change = (v) => v) => f.run((k) => Float32Array.from(rows, (r) => change(r[KEYS.indexOf(k)], k)));

/** The bands that raise a score and those that lower it, where they do so nearly everywhere. */
function pulls(f) {
  const base = on(f, MIXED);
  const up = [];
  const down = [];
  for (const k of f.bands) {
    const more = on(f, MIXED, (v, key) => (key === k ? v + (k[0] === 'v' ? 0.2 : k === 'heat' ? 1 : 0.004) : v));
    let plus = 0;
    let minus = 0;
    for (let i = 0; i < base.length; i++) {
      if (more[i] > base[i]) plus++;
      else if (more[i] < base[i]) minus++;
    }
    if (plus > 0.9 * (plus + minus)) up.push(k);
    else if (minus > 0.9 * (plus + minus)) down.push(k);
  }
  return { up, down };
}

const CHECKS = {
  cover: [['forest', 'crop'], ['soil', 'clear']], green: [['crop'], ['soil']], chl: [['forest', 'crop'], ['soil', 'clear']], wet: [['forest', 'crop'], ['soil', 'sparse']], dry: [['soil', 'sparse'], ['forest', 'crop']],
  water: [['clear', 'muddy'], ['forest', 'crop', 'soil', 'town']], land: [['forest', 'crop', 'soil', 'town'], ['clear', 'muddy']], snow: [['snow'], ['forest', 'crop', 'soil']], burnt: [['burnt'], ['forest', 'crop']], unburnt: [['forest', 'crop'], ['burnt', 'soil']],
  town: [['town'], ['forest', 'crop', 'clear']], hard: [['town', 'soil'], ['forest', 'crop']], bare: [['soil'], ['forest', 'crop', 'clear']],
};
function checkEnds(id, ends, f) {
  const v = on(f, NAMES.map((n) => GROUND[n]));
  const at = (n) => v[NAMES.indexOf(n)];
  const [high, low] = CHECKS[ends];
  for (const h of high) for (const l of low) if (!(at(h) > (Number.isNaN(at(l)) ? -Infinity : at(l)))) console.log(`${id}: called "${ends}", but ${h} gives ${at(h).toFixed(3)} and ${l} gives ${at(l).toFixed(3)}`);
}

const order = (v) => {
  const at = [...v.keys()].sort((a, b) => v[a] - v[b]);
  const out = new Float64Array(v.length);
  at.forEach((i, rank) => (out[i] = rank));
  return out;
};
/** 1 when two scores put every place in the same order, −1 when the order is turned round. */
function agree(a, b) {
  const n = a.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += (a[i] - b[i]) ** 2;
  return 1 - (6 * sum) / (n * (n * n - 1));
}

// ---------- Putting the entries together ----------

const entries = all.map((x) => {
  const { why, ...forms } = typed(x);
  const own = uses.get(x.acronym);
  if (!why && !own) throw new Error(`${x.acronym} has no line in uses.txt`);
  const e = { id: x.acronym, name: clean(x.name), topic: own?.topic ?? { vegetation: 'plants', water: 'water', burn: 'burnt', snow: 'snow', urban: 'towns', soil: 'soil', geology: 'rock', clouds: 'cloud' }[x.classification.application_domain], use: own?.use ?? '' };
  if (own?.ends) e.ends = own.ends;
  if (BUILT_IN[x.acronym]) e.built = BUILT_IN[x.acronym];
  if (why) e.why = why;
  else {
    e.typed = Object.fromEntries(Object.entries(forms).map(([k, t]) => [k, readFormula(t).text]));
    const f = readFormula(Object.values(e.typed)[0]);
    e.values = on(f, MIXED);
    e.ranks = order(e.values);
    e.bands = [...f.bands].sort();
    const p = pulls(f);
    if (p.up.length) e.up = p.up;
    if (p.down.length) e.down = p.down;
    if (e.ends) checkEnds(e.id, e.ends, f);
    const sorted = [...e.values].filter(Number.isFinite).sort((a, b) => a - b);
    const middle = sorted[Math.floor(sorted.length * 0.95)] - sorted[Math.floor(sorted.length * 0.05)];
    e.care = [...(TAKE_CARE[x.acronym] ?? []), ...(HEAT[x.acronym] ? ['heat', ...(CARE[HEAT[x.acronym]] ? [HEAT[x.acronym]] : [])] : []), ...(sorted.at(-1) - sorted[0] > 12 * middle ? [SHOW[x.acronym] ? 'shown' : 'wild'] : [])];
    if (SHOW[x.acronym]) e.show = SHOW[x.acronym];
    if (!e.care.length) delete e.care;
    if (Object.keys(e.typed).length === 1) e.typed = Object.values(e.typed)[0];
  }
  e.published = x.formula;
  if (HEAT[x.acronym] === 'image') e.stretch = true;
  if (CORRECTED[x.acronym]) e.corrected = CORRECTED[x.acronym][1];
  const set = Object.entries(x.constants).filter(([, c]) => c.default_value !== undefined);
  if (set.length) e.set = set.map(([k, c]) => [k, c.default_value, clean(c.description), said(c)]);
  e.paper = paperOf.get(x.acronym);
  const count = x.source.source_metadata?.citations_metrics?.citation_count;
  if (count) e.cited = count;
  e.by = x.contributor.replace('https://github.com/', '');
  return e;
});

/** The values that the catalogue suggests for a constant, on one line. */
function said(c) {
  const v = Object.entries(c.suggested_values ?? {}).map(([when, value]) => `${Array.isArray(value) ? value.join(' to ') : value} (${when[0].toLowerCase()}${when.slice(1)})`);
  return v.length ? v.join(', ') : c.suggested_range ? `${c.suggested_range.join(' to ')}` : '';
}

const alike = (a, b) => a.every((v, i) => (Number.isNaN(v) ? Number.isNaN(b[i]) : Math.abs(v - b[i]) <= 1e-4 * Math.max(1, Math.abs(v))));
const sameBands = (a, b) => a.length === b.length && a.every((k, i) => k === b[i]);
/** The best known of a family stands for it: first the ones Findspot describes at length, then by citations. */
const standing = [...entries].filter((e) => e.values).sort((a, b) => Number(Boolean(b.built)) - Number(Boolean(a.built)) || (b.cited ?? 0) - (a.cited ?? 0));
for (const e of entries) {
  if (!e.values) continue;
  const first = standing.find((o) => o !== e && standing.indexOf(o) < standing.indexOf(e) && !o.as && !TO_BE_SET.includes(o.id) && sameBands(o.bands, e.bands) && alike(o.values, e.values) && o.topic === e.topic && !TO_BE_SET.includes(e.id) && !e.built);
  if (first) e.as = first.id;
}
for (const e of standing) {
  if (e.as) continue;
  for (const o of standing.slice(0, standing.indexOf(e))) {
    if (o.as || !sameBands(o.bands, e.bands)) continue;
    const r = agree(o.ranks, e.ranks);
    if (alike(o.values, e.values)) e.twin = [o.id, 'same'];
    else if (r > 0.99999) e.twin = [o.id, 'order'];
    else if (r < -0.99999) e.twin = [o.id, 'reverse'];
    if (e.twin) break;
  }
}

for (const e of entries) {
  const lesson = lessons.get(e.id);
  if (e.as ? sayings.get(e.id)?.same !== e.as : !lesson) throw new Error(`${e.id} has no explanation in explain/${e.as ? `, as another name for ${e.as}` : ''}`);
  if (lesson && lesson.length !== (e.why ? 2 : 3)) throw new Error(`The explanation of ${e.id} has ${lesson.length} parts`);
}
for (const id of [...lessons.keys(), ...sayings.keys()]) if (!entries.some((e) => e.id === id) && !OWN_LESSONS.includes(id)) throw new Error(`explain/ names ${id}, which is not in the catalogue`);

// ---------- The table for the app ----------

const say = (v) => (typeof v === 'string' ? `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'` : Array.isArray(v) ? `[${v.map(say).join(', ')}]` : typeof v === 'object' ? `{ ${Object.entries(v).map(([k, x]) => `${/^\w+$/.test(k) ? k : say(k)}: ${say(x)}`).join(', ')} }` : String(v));
const line = (e, keys) => `  { ${keys.filter((k) => e[k] !== undefined && e[k] !== '').map((k) => `${k}: ${say(e[k])}`).join(', ')} },`;
const KEPT = ['id', 'name', 'topic', 'ends', 'use', 'typed', 'stretch', 'show', 'why', 'up', 'down', 'care', 'corrected', 'published', 'set', 'paper', 'cited', 'by', 'built', 'as', 'twin'];

const table = `/*
 * GENERATED by scripts/spectral-indices/build.mjs. Change the files there, not this one.
 *
 * The names, formulas, constants, references and citation counts below come from Awesome Spectral Indices,
 * ${REPOSITORY}
 * version 1 of the catalogue, commit ${COMMIT} (${TAKEN}).
 *
 * Montero, D., Aybar, C., Mahecha, M. D., Martinuzzi, F., Söchting, M. and Wieneke, S. (2023). A standardized catalogue of
 * spectral indices to advance the use of remote sensing in Earth system research. Scientific Data 10, 197.
 * https://doi.org/10.1038/s41597-023-02096-0
 *
 * The use of each index, what high and low scores mean, and the formulas in Findspot's own words were written for Findspot.
 *
 * ${/Copyright.*/.exec(LICENCE)[0]}. MIT licence, whose text is in LICENCE below and in the app under Help.
 */
import type { Paper } from './papers';
import type { BandKey } from './types';

export type Topic = 'plants' | 'water' | 'burnt' | 'snow' | 'towns' | 'soil' | 'rock' | 'cloud' | 'radar';

export interface Entry {
  /** The catalogue's short name. */
  id: string;
  name: string;
  topic: Topic;
  /** What high and low scores mean. Left out where only the bands can say. */
  ends?: keyof typeof ENDS;
  use?: string;
  /** The formula as Findspot reads it, or one for each satellite whose wavelengths it needs. */
  typed?: string | Partial<Record<'sentinel2' | 'landsat' | 'planet' | 'other', string>>;
  /** Its formula holds STRETCH, in which the coolest and hottest ground of an image belong. */
  stretch?: true;
  /** Why Findspot cannot work it out. */
  why?: keyof typeof WHY;
  /** The bands that raise the score, and those that lower it, on nearly all ground. */
  up?: BandKey[];
  down?: BandKey[];
  /** The values that take the first and the last colour to begin with. */
  show?: [number, number];
  care?: (keyof typeof CARE)[];
  /** Where Findspot's formula follows the paper instead of the catalogue, and how they differ. */
  corrected?: string;
  /** The formula as the catalogue writes it. */
  published: string;
  /** The numbers in it that can be changed: letter, usual value, meaning, and other values the catalogue suggests. */
  set?: [string, number, string, string][];
  paper: string;
  /** How often its paper was cited when the catalogue counted. */
  cited?: number;
  /** Who added it to the catalogue, by their name on GitHub. */
  by: string;
  /** The score of Findspot's own that this is. */
  built?: string;
  /** Another entry with the same numbers and the same use, which stands for both. */
  as?: string;
  /** A better known entry that gives the same numbers, the same order of places, or that order turned round. */
  twin?: [string, 'same' | 'order' | 'reverse'];
}

export const SOURCE = {
  name: 'Awesome Spectral Indices',
  url: '${REPOSITORY}',
  page: (id: string): string => \`https://awesome-spectral-indices.github.io/awesome-spectral-indices/indices/\${id}.html\`,
  commit: '${COMMIT.slice(0, 7)}',
  taken: '${TAKEN}',
  /** The day the catalogue counted citations. */
  counted: '${counted}',
} as const;

/** Of the catalogue. Its text has to go wherever the catalogue goes, so the app shows it too. */
export const LICENCE = ${say(LICENCE.trim()).replace(/\n/g, '\\n')};

/** What a high and a low score mean, and the colours they are shown in. */
export const ENDS = {
${Object.entries(ENDS).map(([k, v]) => `  ${k}: ${say(v)},`).join('\n')}
} as const;

/** Heat from 0 to 1, for the 40 kelvin above 280 until the numbers of an image take their place. */
export const STRETCH = ${say(readFormula(STRETCH).text)};

export const WHY = {
${Object.entries(WHY).map(([k, v]) => `  ${k}: ${say(v)},`).join('\n')}
} as const;

export const CARE = {
${Object.entries(CARE).map(([k, v]) => `  ${k}: ${say(v)},`).join('\n')}
} as const;

/** The papers behind the entries, beside those in papers.ts. */
export const INDEX_PAPERS: Record<string, Paper> = {
${Object.entries(papers).map(([k, { link, unsure, ...p }]) => `  ${say(k)}: ${say(p)},`).join('\n')}
};

export const ENTRIES: Entry[] = [
${entries.map((e) => line(e, KEPT)).join('\n')}
];
`;
writeFileSync(new URL('../../src/core/awesome.ts', here), table);

writeFileSync(
  new URL('../../src/core/lessons.ts', here),
  `/*
 * GENERATED by scripts/spectral-indices/build.mjs from the files in scripts/spectral-indices/explain. Change those, not this one.
 * Written for Findspot. The indices come from Awesome Spectral Indices, which awesome.ts credits.
 */

/** For each index: why it uses these bands, how its formula works, and where it misleads. One that Findspot cannot work out has the first two. */
export const LESSONS: Record<string, [bands: string, formula: string, misleads?: string]> = {
${[...lessons].map(([id, parts]) => `  ${say(id)}: ${say(parts)},`).join('\n')}
};

/** What to say about a second name for the same numbers. */
export const SAME: Record<string, string> = {
${[...sayings].map(([id, { says }]) => `  ${say(id)}: ${say(says)},`).join('\n')}
};
`,
);

// ---------- The table for people ----------

const refOf = (id) => {
  const p = PAPERS[id] ?? papers[id];
  return `${p.authors} (${p.year}). ${p.title}. ${p.where}. ${p.url}${p.unsure ? ` (${p.unsure})` : ''}`;
};
const TOPICS = { plants: 'Plants', water: 'Water', burnt: 'Burnt ground', snow: 'Snow and ice', towns: 'Towns', soil: 'Soil', rock: 'Rock', cloud: 'Cloud and its shadow', radar: 'Radar' };
const refs = [...new Set(entries.map((e) => e.paper))].sort((a, b) => refOf(a).localeCompare(refOf(b), 'en'));
const cell = (t) => t.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const works = entries.filter((e) => !e.why);
const doc = `# The index catalogue

<!-- Generated by scripts/spectral-indices/build.mjs. Change the files there, not this one. -->

Findspot offers the spectral indices of **[Awesome Spectral Indices](${REPOSITORY})**, a catalogue that David Montero Loaiza and ${new Set(entries.map((e) => e.by)).size - 1} other contributors keep on GitHub. The names, formulas, constants, references and citation counts are theirs. What each index is for, in plain words, and what high and low scores mean were written for Findspot.

If an index from this list helped your work, please cite the catalogue and the paper of that index:

> Montero, D., Aybar, C., Mahecha, M. D., Martinuzzi, F., Söchting, M. and Wieneke, S. (2023). A standardized catalogue of spectral indices to advance the use of remote sensing in Earth system research. Scientific Data 10, 197. https://doi.org/10.1038/s41597-023-02096-0

- Version used: version 1 of the catalogue, commit [\`${COMMIT.slice(0, 7)}\`](${REPOSITORY}/tree/${COMMIT}), ${TAKEN}.
- Licence: MIT, Copyright (c) 2021 David Montero Loaiza. The whole text stands [at the end](#licence-of-the-catalogue).
- The catalogue holds ${entries.length} indices. Findspot can work out ${works.length} of them, each where the image has the bands. The other ${entries.length - works.length} are listed with the reason.
- Added to the catalogue by: ${[...new Set(entries.map((e) => e.by))].map((b) => `[${b}](https://github.com/${b})`).join(', ')}.

Formulas stand as the catalogue writes them: A coastal blue, B blue, G1 green I, G green, Y yellow, R red, RE1 to RE3 red edge, N and N2 near-infrared, S1 and S2 shortwave infrared, T heat, and R followed by a number for one narrow band.
${Object.entries(TOPICS)
  .map(([t, title]) => {
    const rows = entries.filter((e) => e.topic === t);
    return `
## ${title}

| Index | What it is for | Formula | Paper |
| --- | --- | --- | --- |
${rows.map((e) => `| **[${e.id}](https://awesome-spectral-indices.github.io/awesome-spectral-indices/indices/${e.id}.html)** ${cell(e.name)} | ${cell([e.use, e.why && WHY[e.why], e.corrected].filter(Boolean).join(' '))} | \`${cell(e.published)}\`${e.set ? ` with ${e.set.map(([k, v]) => `${k} = ${v}`).join(', ')}` : ''} | [${refs.indexOf(e.paper) + 1}](#papers) |`).join('\n')}

### How they work${t === 'plants' ? '\n\nWhy each index uses its bands, how its formula works, and where it misleads. The app shows this beside the index, with what it gives on common kinds of ground.' : ''}

${rows.map((e) => `- **${e.id}**${e.as ? ` is ${e.as}. ${sayings.get(e.id).says}` : `. ${lessons.get(e.id).map((x, i) => `*${['The bands.', 'The formula.', 'Where it misleads.'][i]}* ${x}`).join(' ')}`}`).join('\n')}
`;
  })
  .join('')}
## Papers

${refs.map((r, i) => `${i + 1}. ${refOf(r)}`).join('\n')}

## Licence of the catalogue

\`\`\`
${LICENCE.trim()}
\`\`\`
`;
writeFileSync(new URL('../../docs/INDICES.md', here), doc);

const doubled = entries.filter((e) => e.as).length;
console.log(`${entries.length} indices, ${works.length} usable, ${doubled} of them stand under another name, ${Object.keys(papers).length} papers added to the ${refs.length - Object.keys(papers).length} known ones.`);
console.log(`Longest formula: ${Math.max(...works.flatMap((e) => (typeof e.typed === 'string' ? [e.typed] : Object.values(e.typed))).map((t) => t.length))} characters`);
