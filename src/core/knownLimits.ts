import type { Reading } from './papers';
import type { Scene } from './types';

/** Limits that others have published for a raster, with what they called the ranges. They are places to begin, and none of them holds everywhere. */
export interface KnownLimits {
  id: string;
  /** The measure or band that they are for. */
  measure: string;
  name: string;
  /** What they rest on, and where they go wrong. */
  about: string;
  limits: number[];
  names: string[];
  paper: Reading;
  units?: Scene['units'];
  /** Chosen at first for its raster, because it did better than natural breaks in our tests. */
  first?: boolean;
}

/** The slope classes of the FAO are given in percent, and Findspot measures slope in degrees. */
const degrees = (percent: number): number => Number(((Math.atan(percent / 100) * 180) / Math.PI).toFixed(2));

export const KNOWN_LIMITS: KnownLimits[] = [
  {
    id: 'water',
    measure: 'ndwi',
    name: 'Water above 0',
    about: 'The rule that came with the index. It can miss muddy or shallow water and narrow channels, and can take buildings for water. The best limit moves with the place, the date and the satellite, so look at the edges and correct it.',
    limits: [0],
    names: ['Land', 'Water'],
    paper: { id: 'mcfeeters', on: 'where 0 as the limit for water comes from' },
    units: 'reflectance',
    first: true,
  },
  {
    id: 'plants',
    measure: 'ndvi',
    name: 'Bare, sparse and dense plants',
    about: 'Values that the US Geological Survey gives: up to 0.1 for rock, sand and snow, about 0.2 to 0.5 for shrubs, grass and ageing crops, and about 0.6 to 0.9 for dense plants. It leaves gaps in between, and Findspot puts the limits inside them. They say how green the ground is, not whether trees, crops or grass grow there.',
    limits: [0.1, 0.2, 0.55],
    names: ['Rock, sand, snow or water', 'Between bare and sparse', 'Sparse plants', 'Dense plants'],
    paper: { id: 'usgsNdvi', on: 'what values of NDVI usually stand for' },
    units: 'reflectance',
  },
  {
    id: 'slope',
    measure: 'slope',
    name: 'Slope classes of the FAO',
    about: 'The classes that soil surveys use, at 2, 5, 10, 15, 30 and 60 percent, turned into degrees. They were made for describing soil in the field, not for telling banks and mounds apart.',
    limits: [2, 5, 10, 15, 30, 60].map(degrees),
    names: ['Flat to very gently sloping', 'Gently sloping', 'Sloping', 'Strongly sloping', 'Moderately steep', 'Steep', 'Very steep'],
    paper: { id: 'faoSoil', on: 'the slope classes, in table 7' },
  },
];

/** Those that fit a raster of this image. */
export const limitsFor = (measure: string | undefined, scene: Pick<Scene, 'units'>): KnownLimits[] => KNOWN_LIMITS.filter((k) => k.measure === measure && (!k.units || k.units === scene.units));
