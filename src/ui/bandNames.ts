import type { BandKey } from '../core/types';

const SHORT: Partial<Record<BandKey, string>> = { coastal: 'Coast', blue: 'Blue', greenI: 'Grn I', green: 'Green', yellow: 'Yellow', red: 'Red', rededge: 'RE', nir: 'NIR', nir2: 'NIR 2', swir1: 'SW 1', swir2: 'SW 2', vv: 'VV', vh: 'VH', height: 'Height', slope: 'Steep', relief: 'Relief' };

/** A band name short enough for the head of a table or the foot of a chart. */
export const shortBand = (k: string): string => SHORT[k as BandKey] ?? k.replace('band', 'B');
