import type { Measure } from './measures';
import type { BandKey, Scene } from './types';

/** How the values of a band or a score are written. */
export interface Unit {
  times: number;
  sign: string;
  digits: number;
}

export function unitOf(scene: Pick<Scene, 'units'>, what: { band?: BandKey; measure?: Pick<Measure, 'id'> }): Unit {
  const id = what.measure?.id;
  if (what.band === 'slope' || id === 'slope') return { times: 1, sign: '°', digits: 1 };
  if (what.band === 'shade') return { times: 1, sign: '', digits: 2 };
  if (id && id !== 'relief' && id !== 'rough' && id !== 'unmix misfit') return { times: 1, sign: '', digits: 2 };
  return { reflectance: { times: 100, sign: '%', digits: 1 }, decibels: { times: 1, sign: ' dB', digits: 1 }, metres: { times: 1, sign: ' m', digits: 1 }, raw: { times: 1, sign: '', digits: 0 } }[scene.units];
}

export const sayValue = (v: number, u: Unit): string => `${(v * u.times).toFixed(Math.abs(v * u.times) >= 1000 ? 0 : u.digits)}${u.sign}`.replace('-', '−');

/** A limit in full. It has been rounded already, and rounding it once more could make two of them look the same. */
export const sayLimit = (v: number, u: Unit): string => `${inUnit(v, u)}${u.sign}`.replace('-', '−');
/** The same as a number to type over. */
export const inUnit = (v: number, u: Unit): number => Number((v * u.times).toPrecision(6));
