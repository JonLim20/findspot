import { readOwn, type OwnFile } from '../core/ownFile';
import type { OpenRaster } from '../core/raster';
import type { BandKey, SensorKind, Units } from '../core/types';

/** A known arrangement of bands in a file. */
export interface BandLayout {
  id: string;
  label: string;
  tip: string;
  bands: BandKey[];
  /** What to call bands that are not a kind of light, such as a score. */
  names?: string[];
  kind: SensorKind;
}

export const LAYOUTS: BandLayout[] = [
  { id: 'planet8', label: 'PlanetScope, 8 bands', tip: 'SuperDove images from 2020 onwards.', bands: ['coastal', 'blue', 'greenI', 'green', 'yellow', 'red', 'rededge', 'nir'], kind: 'optical' },
  { id: 'planet4', label: 'PlanetScope, 4 bands', tip: 'Blue, green, red and near-infrared.', bands: ['blue', 'green', 'red', 'nir'], kind: 'optical' },
  { id: 'wv8', label: 'WorldView-2 or 3, 8 bands', tip: 'Maxar images with eight bands.', bands: ['coastal', 'blue', 'green', 'yellow', 'red', 'rededge', 'nir', 'nir2'], kind: 'optical' },
  { id: 'bgrn', label: 'Blue, green, red, near-infrared', tip: 'The usual order for four-band satellites such as GeoEye, QuickBird, Pléiades and SPOT.', bands: ['blue', 'green', 'red', 'nir'], kind: 'optical' },
  { id: 'rgbn', label: 'Red, green, blue, near-infrared', tip: 'The usual order for aerial and drone images with infrared.', bands: ['red', 'green', 'blue', 'nir'], kind: 'optical' },
  { id: 'rgb', label: 'Ordinary colour photo', tip: 'Red, green and blue only.', bands: ['red', 'green', 'blue'], kind: 'optical' },
  { id: 'height', label: 'Heights (elevation model)', tip: 'One band that holds the height of the ground.', bands: ['height'], kind: 'elevation' },
  { id: 'unknown', label: 'Something else', tip: 'Bands keep their numbers. Group and Teach still work.', bands: [], kind: 'optical' },
];

export interface BandGuess {
  layout: BandLayout;
  /** Plain reason, so the user can judge it. */
  because: string;
  sure: boolean;
  units: Units;
  /** Multiply stored values by this to get reflectance (or metres). */
  scale: number;
  date: string | null;
  notes: string[];
  /** Set for a file that Findspot saved itself. */
  own?: OwnFile;
}

const WORDS: [RegExp, BandKey][] = [
  [/coastal|aerosol/i, 'coastal'],
  [/green[\s_-]*(i|1)\b/i, 'greenI'],
  [/yellow/i, 'yellow'],
  [/red[\s_-]*edge[\s_-]*2\b|\bre[\s_-]?2\b/i, 'rededge2'],
  [/red[\s_-]*edge[\s_-]*3\b|\bre[\s_-]?3\b/i, 'rededge3'],
  [/red[\s_-]*edge|\bre(?:[\s_-]?1)?\b/i, 'rededge'],
  [/swir[\s_-]*(1|16)|swir\s*i\b/i, 'swir1'],
  [/swir[\s_-]*(2|22)|swir\s*ii\b/i, 'swir2'],
  [/nir[\s_-]*2/i, 'nir2'],
  [/nir[\s_-]*narrow|narrow[\s_-]*nir|near[\s_-]*infrared[\s_-]*narrow|narrow[\s_-]*near[\s_-]*infra/i, 'nirNarrow'],
  [/nir|near[\s_-]*infra/i, 'nir'],
  [/blue/i, 'blue'],
  [/green/i, 'green'],
  [/red/i, 'red'],
  [/\bvv\b/i, 'vv'],
  [/\bvh\b/i, 'vh'],
];

const byId = (id: string): BandLayout => LAYOUTS.find((l) => l.id === id)!;

/** Works out what a file's bands are from its name, its labels and its shape. */
export function guessBands(name: string, r: Pick<OpenRaster, 'bandCount' | 'descriptions' | 'bits' | 'float' | 'tags' | 'hasAlpha'>): BandGuess {
  const count = r.hasAlpha ? r.bandCount - 1 : r.bandCount;
  const text = Object.values(r.tags).join(' ');
  const planet = /_3B_|planetscope|PSScene|PSB\.SD|PS2|AnalyticMS|ortho_analytic|superdove/i.test(name) || /planetscope|atmospheric_correction|PSB\.SD/i.test(text);
  const reflectanceName = /_SR(_|\.|\b)|surface.?reflectance|_boa/i.test(name) || /atmospheric_correction|surface.?reflectance/i.test(text);
  const notes: string[] = [];
  const own = readOwn(r.tags);
  if (own) return guessOwn(own, count, r.descriptions, /surface.?reflectance/i.test(text));
  const date = findDate(name) ?? findDate(r.tags.DateTime ?? '');

  if (/udm2?(_|\.|\b)/i.test(name)) {
    notes.push('This looks like a usable-data mask, which marks clouds, rather than the image itself. The image file usually has “AnalyticMS” or “ortho_analytic” in its name.');
  }

  let layout: BandLayout;
  let because: string;
  let sure = true;
  const named = r.descriptions.slice(0, count).map(readName);
  const recognised = named.filter(Boolean).length;
  // Planet's own order says more than the names alone: which satellite it is, and what B1, B2 and so on mean.
  const known = planet ? LAYOUTS.find((l) => l.id.startsWith('planet') && l.bands.length === count && l.bands.every((k, i) => k === named[i])) : undefined;
  if (known) {
    layout = known;
    because = 'the file names its bands, and they are Planet’s';
  } else if (count >= 1 && recognised === count && new Set(named).size === count) {
    layout = { id: 'named', label: 'Names from the file', tip: 'The file itself says what each band is.', bands: named as BandKey[], kind: named.includes('vv') ? 'radar' : 'optical' };
    because = 'the file names its own bands';
  } else if (planet && count === 8) {
    layout = byId('planet8');
    because = 'the file name follows Planet’s pattern and it has eight bands';
  } else if (planet && count === 4) {
    layout = byId('planet4');
    because = 'the file name follows Planet’s pattern and it has four bands';
  } else if (count === 8) {
    layout = byId(/wv0?[23]|worldview|maxar|digitalglobe|M[12]BS|MUL/i.test(name) ? 'wv8' : 'planet8');
    sure = layout.id === 'wv8';
    because = sure ? 'the file name mentions WorldView and it has eight bands' : 'it has eight bands, which is most often PlanetScope';
  } else if (count === 4) {
    const aerial = r.bits === 8;
    layout = byId(aerial ? 'rgbn' : 'bgrn');
    sure = false;
    because = aerial ? 'it has four 8-bit bands, as most aerial images do' : 'it has four bands, usually stored in this order by satellites';
  } else if (count === 3) {
    layout = byId('rgb');
    sure = r.bits === 8;
    because = 'it has three bands, like an ordinary photo';
  } else if (count === 1 && (r.float || /dem|dtm|dsm|elev|height|lidar/i.test(name))) {
    layout = byId('height');
    sure = /dem|dtm|dsm|elev|height|lidar/i.test(name);
    because = sure ? 'the file name mentions elevation' : 'it has one band of decimal numbers, as elevation models do';
  } else {
    layout = byId('unknown');
    sure = false;
    because = `it has ${count} band${count === 1 ? '' : 's'} without names`;
  }

  let units: Units = 'raw';
  let scale = 1;
  if (layout.kind === 'elevation') {
    units = 'metres';
  } else if (layout.kind === 'radar') {
    units = 'decibels';
  } else if (reflectanceName && !r.float && r.bits === 16) {
    units = 'reflectance';
    scale = 1 / 10_000;
  } else if (reflectanceName && r.float) {
    units = 'reflectance';
  } else if (planet && r.bits === 16) {
    notes.push('This does not look like a surface reflectance file (those have “SR” in the name). It still works, but colours and scores are less comparable between dates.');
  }
  return { layout, because, sure, units, scale, date, notes };
}

/** A file that Findspot saved says itself what it holds, whatever it is called by now. */
function guessOwn(own: OwnFile, count: number, descriptions: (string | null)[], reflectance: boolean): BandGuess {
  const { bands } = own;
  const common = { because: 'Findspot saved it', sure: true, scale: 1, date: own.to ? null : (own.from ?? null), notes: [], own };
  if (own.holds === 'image' && bands?.length === count) {
    const kind = bands.includes('height') ? 'elevation' : bands.includes('vv') || bands.includes('vh') ? 'radar' : 'optical';
    return { ...common, layout: { id: 'named', label: 'Names from the file', tip: 'The file itself says what each band is.', bands, kind }, units: kind === 'elevation' ? 'metres' : kind === 'radar' ? 'decibels' : reflectance ? 'reflectance' : 'raw' };
  }
  return {
    ...common,
    layout: {
      id: 'findspot',
      label: count > 1 ? 'Results from Findspot' : 'A result from Findspot',
      tip: 'Each band keeps the name that it was saved with.',
      bands: Array.from({ length: count }, (_, i): BandKey => `band${i + 1}`),
      names: Array.from({ length: count }, (_, i) => descriptions[i] ?? (count > 1 ? `Band ${i + 1}` : own.name)),
      kind: 'optical',
    },
    units: 'raw',
    notes: own.holds === 'labels' ? ['Every number in this file stands for a class, a shape or a feature. It is a label and not an amount, so 4 is not more than 2. It is good to look at, and the methods that measure need the image itself.'] : [],
  };
}

function readName(d: string | null): BandKey | null {
  if (!d) return null;
  for (const [pattern, key] of WORDS) if (pattern.test(d)) return key;
  return null;
}

/** Finds a date such as 20260102 or 2026-01-02 in a file name or tag. */
export function findDate(s: string): string | null {
  for (const m of s.matchAll(/(?<!\d)((?:19|20)\d{2})[-_:]?(\d{2})[-_:]?(\d{2})(?!\d)/g)) {
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return `${m[1]}-${m[2]}-${m[3]}`;
  }
  return null;
}
