import type { BandKey } from './types';

/**
 * What common ground reflects, in round numbers, to explain an index with and to check what is said about it. Light is a share from
 * 0 to 1 in the bands of Sentinel-2 and PlanetScope, heat is in kelvin on a sunny summer morning, and radar is in decibels.
 */
export const GROUND_BANDS: BandKey[] = ['coastal', 'blue', 'greenI', 'green', 'yellow', 'red', 'rededge', 'nir', 'swir1', 'swir2', 'vv', 'vh', 'rededge2', 'rededge3', 'nirNarrow', 'heat'];
export const GROUND = {
  forest: [0.02, 0.03, 0.04, 0.05, 0.045, 0.03, 0.08, 0.35, 0.16, 0.07, -8, -14, 0.24, 0.32, 0.36, 295],
  crop: [0.03, 0.04, 0.07, 0.09, 0.07, 0.045, 0.13, 0.48, 0.22, 0.11, -9, -15, 0.36, 0.45, 0.49, 297],
  sparse: [0.06, 0.07, 0.09, 0.1, 0.11, 0.11, 0.15, 0.26, 0.27, 0.19, -12, -19, 0.2, 0.23, 0.27, 308],
  soil: [0.09, 0.11, 0.14, 0.16, 0.2, 0.22, 0.25, 0.31, 0.39, 0.34, -13, -22, 0.27, 0.29, 0.32, 315],
  town: [0.12, 0.13, 0.135, 0.14, 0.15, 0.155, 0.165, 0.19, 0.21, 0.19, -3, -11, 0.175, 0.185, 0.195, 312],
  clear: [0.06, 0.055, 0.045, 0.04, 0.025, 0.02, 0.014, 0.01, 0.006, 0.004, -20, -28, 0.012, 0.011, 0.009, 292],
  muddy: [0.06, 0.07, 0.09, 0.1, 0.1, 0.09, 0.075, 0.035, 0.01, 0.006, -20, -28, 0.06, 0.045, 0.03, 293],
  snow: [0.9, 0.91, 0.92, 0.92, 0.91, 0.9, 0.88, 0.8, 0.1, 0.07, -15, -22, 0.86, 0.83, 0.77, 268],
  burnt: [0.035, 0.04, 0.045, 0.05, 0.055, 0.06, 0.07, 0.09, 0.17, 0.2, -13, -21, 0.075, 0.082, 0.095, 318],
};
/** Two more that lie above the ground. */
export const SKY = {
  cloud: [0.6, 0.59, 0.58, 0.58, 0.58, 0.58, 0.59, 0.61, 0.46, 0.34, NaN, NaN, 0.6, 0.6, 0.61, 270],
  shadow: [0.045, 0.045, 0.04, 0.04, 0.037, 0.035, 0.037, 0.06, 0.035, 0.022, NaN, NaN, 0.05, 0.055, 0.06, 300],
};

export type Common = keyof typeof GROUND | keyof typeof SKY;
const ALL = { ...GROUND, ...SKY };
export const reflects = (what: Common, band: BandKey): number => ALL[what][GROUND_BANDS.indexOf(band)];

/** Names and colours. Neighbours in a list below can be told apart by people who are colour-blind, and each line also carries its name. */
export const COMMON: Record<Common, { name: string; short: string; colour: string }> = {
  forest: { name: 'Leafy forest', short: 'Forest', colour: '#008a17' },
  crop: { name: 'Green crop', short: 'Crop', colour: '#008a17' },
  sparse: { name: 'Thin, dry plants', short: 'Thin plants', colour: '#f2a600' },
  soil: { name: 'Dry, bare soil', short: 'Soil', colour: '#9c4a1f' },
  town: { name: 'Town', short: 'Town', colour: '#6a4ce2' },
  clear: { name: 'Clear water', short: 'Water', colour: '#257de0' },
  muddy: { name: 'Muddy water', short: 'Muddy', colour: '#ee7fac' },
  snow: { name: 'Snow', short: 'Snow', colour: '#00b894' },
  burnt: { name: 'Burnt ground', short: 'Burnt', colour: '#d6409f' },
  cloud: { name: 'Cloud', short: 'Cloud', colour: '#ee7fac' },
  shadow: { name: 'Cloud shadow', short: 'Shadow', colour: '#6a4ce2' },
};

/** Which four say most about an index of each topic. */
export const EXAMPLES = {
  plants: ['crop', 'sparse', 'soil', 'clear'],
  water: ['clear', 'muddy', 'crop', 'town'],
  soil: ['soil', 'sparse', 'crop', 'town'],
  rock: ['soil', 'sparse', 'crop', 'town'],
  towns: ['soil', 'town', 'crop', 'clear'],
  burnt: ['forest', 'burnt', 'soil', 'clear'],
  snow: ['forest', 'snow', 'soil', 'clear'],
  cloud: ['forest', 'cloud', 'shadow', 'soil'],
  radar: ['crop', 'sparse', 'soil', 'town'],
} satisfies Record<string, Common[]>;
