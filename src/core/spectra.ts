import { PlainError } from './raster';
import { BAND_NAMES } from './measures';
import type { Band, BandKey, Units } from './types';

/** What materials reflect, as a table that a spreadsheet, R, Python or another program can read. */
export interface Spectra {
  /** Null when the file does not say. */
  units: Units | null;
  materials: { name: string; color?: string; /** By band. */ values: Partial<Record<string, number>> }[];
}

export const quoted = (t: string): string => (/[",;\n\r]/.test(t) || t !== t.trim() ? `"${t.replaceAll('"', '""')}"` : t);

/** One row for each band and one column for each material. */
export function writeSpectra(bands: Pick<Band, 'key' | 'label'>[], units: Units, materials: { name: string; values: number[] }[]): string {
  const names = distinct(materials.map((m) => m.name.replace(/\?$/, '')));
  const rows = [['band', 'name', 'units', ...names], ...bands.map((b, i) => [b.key, b.label, units, ...materials.map((m) => String(Number(m.values[i].toPrecision(7))))])];
  return `${rows.map((r) => r.map(quoted).join(',')).join('\r\n')}\r\n`;
}

/** Names that each stand for one column. */
export function distinct(names: string[]): string[] {
  const seen = new Set<string>();
  return names.map((n) => {
    let name = n;
    for (let k = 2; seen.has(name.toLowerCase()); k++) name = `${n} ${k}`;
    seen.add(name.toLowerCase());
    return name;
  });
}

/** Cuts a table into cells. Spreadsheets in many countries write semicolons between the cells and commas in decimals. */
export function readTable(text: string): string[][] {
  const plain = text.replace(/^\uFEFF/, '');
  const first = plain.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, '');
  const mark = [',', ';', '\t'].map((m) => ({ m, n: first.split(m).length })).sort((a, b) => b.n - a.n)[0].m;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const endRow = (): void => {
    row.push(cell.trim());
    if (row.some((c) => c)) rows.push(row);
    row = [];
    cell = '';
  };
  for (let i = 0; i < plain.length; i++) {
    const c = plain[i];
    if (inQuotes) {
      if (c !== '"') cell += c;
      else if (plain[i + 1] === '"') (cell += '"'), i++;
      else inQuotes = false;
    } else if (c === '"') inQuotes = true;
    else if (c === mark) {
      row.push(cell.trim());
      cell = '';
    } else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  endRow();
  return mark === ',' ? rows : rows.map((r) => r.map((c) => (/^-?\d+,\d+(e[+-]?\d+)?$/i.test(c) ? c.replace(',', '.') : c)));
}

const UNITS: Units[] = ['reflectance', 'raw', 'decibels', 'metres'];
const plainWord = (t: string): string => t.toLowerCase().replace(/[^a-z0-9]/g, '');
const KEYS = new Map([...Object.entries(BAND_NAMES).flatMap(([k, name]) => [[plainWord(k), k], [plainWord(name!), k]] as [string, string][])]);
/** More than this would not fit on a chart, and is most likely another kind of table. */
const MOST = 40;

/** Reads a table of spectra. Ones made elsewhere work too, as long as the first column names the bands. */
export function readSpectra(text: string): Spectra {
  const [head, ...rows] = readTable(text);
  const help = 'Findspot needs a table with one row for each band, such as blue, red or nir, and one column for each material.';
  if (!head || !rows.length || head.length < 2) throw new PlainError(`There is no table in this file. ${help}`);
  const keys = rows.map((r) => (KEYS.get(plainWord(r[0])) ?? (/^band[1-9]\d?$/.test(plainWord(r[0])) ? plainWord(r[0]) : null)) as BandKey | null);
  if (!keys.some((k) => k)) throw new PlainError(`The first column of this table does not name any band that Findspot knows. ${help}`);
  const at = head.findIndex((h) => plainWord(h) === 'units');
  const named = at > 0 ? UNITS.find((u) => u === rows[0][at]?.toLowerCase()) : undefined;
  const materials = head.flatMap((name, c) => {
    if (c === 0 || c === at) return [];
    const values: Record<string, number> = {};
    rows.forEach((r, i) => {
      const v = r[c] ? Number(r[c]) : NaN;
      if (keys[i] && Number.isFinite(v)) values[keys[i]] = v;
    });
    return Object.keys(values).length ? [{ name: name || `Material ${c}`, values }] : [];
  });
  if (!materials.length) throw new PlainError(`There are no numbers in this table. ${help}`);
  if (materials.length > MOST) throw new PlainError(`This table has ${materials.length} columns with numbers, so it is most likely not one of spectra. ${help}`);
  return { units: named ?? null, materials };
}

/** Why some spectra cannot be used with an image, or null. */
export function spectraProblem({ units, materials }: Spectra, scene: { bands: Pick<Band, 'key' | 'label'>[]; units: Units }): string | null {
  if (units && units !== scene.units) return `These spectra are in ${SAY_UNITS[units]}, and this image holds ${SAY_UNITS[scene.units]}, so the two cannot be compared.`;
  const without = scene.bands.filter((b) => materials.some((m) => m.values[b.key] === undefined));
  if (without.length === scene.bands.length) return 'These spectra have no band in common with this image.';
  return without.length ? `These spectra say nothing about ${without.map((b) => b.label.toLowerCase()).join(', ')}. Leave ${without.length === 1 ? 'that band' : 'those bands'} out under Fine settings, and they will fit.` : null;
}

export const SAY_UNITS: Record<Units, string> = { reflectance: 'surface reflectance', raw: 'raw brightness', decibels: 'decibels', metres: 'metres' };
