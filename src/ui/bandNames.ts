import { BAND_NAMES } from '../core/measures';
import type { BandKey } from '../core/types';

const SHORT: Partial<Record<BandKey, string>> = { coastal: 'Coast', blue: 'Blue', greenI: 'Grn I', green: 'Green', yellow: 'Yellow', red: 'Red', rededge: 'RE', rededge2: 'RE 2', rededge3: 'RE 3', nirNarrow: 'NIR n.', heat: 'Heat', nir: 'NIR', nir2: 'NIR 2', swir1: 'SWIR 1', swir2: 'SWIR 2', vv: 'VV', vh: 'VH', height: 'Height', slope: 'Steep', relief: 'Relief' };

/** A band name short enough for the head of a table or the foot of a chart. */
export const shortBand = (k: string): string => SHORT[k as BandKey] ?? k.replace('band', 'B');

/** What stands out in each kind of light, in the few words that fit under a small picture. */
export const SHOWS: Partial<Record<BandKey, string>> = {
  coastal: 'Haze and shallow seabeds show',
  blue: 'Haze shows first',
  green: 'Close to what we see',
  red: 'Plants are dark',
  rededge: 'Plants begin to glow',
  nir: 'Plants are bright, water is black',
  swir1: 'Damp ground is dark',
  swir2: 'Dry and burnt ground is bright',
  vv: 'Rough ground and walls are bright',
  vh: 'Trees and bushes are bright',
  height: 'High ground is bright',
  slope: 'Steep ground is bright',
  relief: 'Banks are bright, hollows are dark',
};

/** A band name as specialists write it in the middle of a line. */
export const bandNote = (k: string): string => ({ nir: 'NIR', nir2: 'NIR 2', swir1: 'SWIR 1', swir2: 'SWIR 2', vv: 'VV', vh: 'VH' })[k] ?? (BAND_NAMES[k] ?? k.replace('band', 'band ')).toLowerCase();
