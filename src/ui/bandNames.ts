import { BAND_NAMES } from '../core/measures';
import type { BandKey } from '../core/types';

const SHORT: Partial<Record<BandKey, string>> = { coastal: 'Coast', blue: 'Blue', greenI: 'Grn I', green: 'Green', yellow: 'Yellow', red: 'Red', rededge: 'RE', nir: 'NIR', nir2: 'NIR 2', swir1: 'SW 1', swir2: 'SW 2', vv: 'VV', vh: 'VH', height: 'Height', slope: 'Steep', relief: 'Relief' };

/** A band name short enough for the head of a table or the foot of a chart. */
export const shortBand = (k: string): string => SHORT[k as BandKey] ?? k.replace('band', 'B');

/** A band name as specialists write it in the middle of a line. */
export const bandNote = (k: string): string => ({ nir: 'NIR', nir2: 'NIR 2', swir1: 'SWIR 1', swir2: 'SWIR 2', vv: 'VV', vh: 'VH' })[k] ?? (BAND_NAMES[k] ?? k.replace('band', 'band ')).toLowerCase();
