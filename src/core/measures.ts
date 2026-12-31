import { list } from './describe';
import type { Reading } from './papers';
import { readFormula } from './formula';
import { fromFormula, INDICES, ownId, ownIndex } from './indices';
import { BURN, PLANTS, RADAR, SOIL, TOWN, WATER, type LayerStyle } from './ramps';
import type { Band, BandKey, Scene } from './types';

/** A score worked out for each pixel from a few bands. */
export interface Measure {
  id: string;
  /** What the score is mostly used to look at, for sorting the list. */
  about: 'plants' | 'water' | 'ground' | 'form';
  /** Plain name first, technical name second. */
  name: string;
  technical: string;
  needs: BandKey[];
  /** Some formulas only make sense on calibrated reflectance. */
  needsReflectance?: boolean;
  kinds: Scene['kind'][];
  what: string;
  /** What high and low scores mean. Empty for a formula of the user's own that nobody has explained. */
  high: string;
  low: string;
  goodFor: string;
  misleads: string;
  formula: string;
  /** The same formula as the user would type it. */
  typed: string;
  /** Where it comes from and what to read about it, the source of the formula first. */
  papers: Reading[];
  ramp: string[];
  /** For a score that jumps far off on a few pixels, which would use up the colours. */
  usualStyle?: LayerStyle;
  /** Smallest difference between two dates worth reporting. */
  floor: number;
  compute: (b: Float32Array[]) => Float32Array;
}

const each = (n: number, f: (i: number) => number): Float32Array => {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = f(i);
    out[i] = Number.isFinite(v) ? v : NaN;
  }
  return out;
};
const ratio = ([a, b]: Float32Array[]): Float32Array => each(a.length, (i) => (a[i] - b[i]) / (a[i] + b[i]));


export const MEASURES: Measure[] = [
  {
    id: 'ndvi',
    about: 'plants',
    name: 'Plant health',
    technical: 'NDVI',
    needs: ['nir', 'red'],
    kinds: ['optical'],
    what: 'Healthy leaves reflect a lot of near-infrared light and soak up red light. This compares the two.',
    high: 'Dense, healthy plants',
    low: 'Bare ground, buildings or water',
    goodFor: 'Crop marks, vegetation patterns over buried walls and ditches, and telling fields from forest.',
    misleads: 'It says nothing about why plants differ. Watering, crop type and season matter as much as what lies below.',
    formula: '(near-infrared − red) ÷ (near-infrared + red)',
    typed: '(NIR - red) / (NIR + red)',
    papers: [{ id: 'tucker', on: 'where this score comes from' }, { id: 'cropMarks', on: '71 plant scores tried on crop marks' }],
    ramp: PLANTS,
    floor: 0.08,
    compute: ratio,
  },
  {
    id: 'msavi',
    about: 'plants',
    name: 'Sparse plants',
    technical: 'MSAVI2',
    needs: ['nir', 'red'],
    needsReflectance: true,
    kinds: ['optical'],
    what: 'Like plant health, but adjusted so that bright soil showing between plants does not drown them out.',
    high: 'More plant cover',
    low: 'Bare ground',
    goodFor: 'Dry lands, young crops and thin grass.',
    misleads: 'In dense forest it adds little over plant health.',
    formula: '(2·NIR + 1 − √((2·NIR + 1)² − 8·(NIR − red))) ÷ 2',
    typed: '(2 * NIR + 1 - sqrt((2 * NIR + 1)^2 - 8 * (NIR - red))) / 2',
    papers: [{ id: 'qi', on: 'why bare soil needs its own correction' }],
    ramp: PLANTS,
    floor: 0.06,
    compute: ([n, r]) => each(n.length, (i) => (2 * n[i] + 1 - Math.sqrt((2 * n[i] + 1) ** 2 - 8 * (n[i] - r[i]))) / 2),
  },
  {
    id: 'ndre',
    about: 'plants',
    name: 'Plant stress',
    technical: 'NDRE',
    needs: ['nir', 'rededge'],
    kinds: ['optical'],
    what: 'Uses the red edge, the narrow band where leaf reflectance climbs steeply. It responds to chlorophyll in plants that already look green.',
    high: 'More chlorophyll',
    low: 'Stressed plants or bare ground',
    goodFor: 'Small differences inside a crop or forest where plant health looks the same everywhere.',
    misleads: 'Weak over bare ground and thin cover.',
    formula: '(near-infrared − red edge) ÷ (near-infrared + red edge)',
    typed: '(NIR - redEdge) / (NIR + redEdge)',
    papers: [{ id: 'gitelson', on: 'how red edge light follows chlorophyll' }],
    ramp: PLANTS,
    floor: 0.05,
    compute: ratio,
  },
  {
    id: 'gli',
    about: 'plants',
    name: 'Greenness',
    technical: 'GLI',
    needs: ['green', 'red', 'blue'],
    kinds: ['optical'],
    what: 'Measures how green a pixel looks using ordinary colours only.',
    high: 'Greener plants',
    low: 'Less green',
    goodFor: 'Drone and aerial photos that have no infrared.',
    misleads: 'Green paint, algae and shadows can look like plants. Prefer plant health if your image has near-infrared.',
    formula: '(2·green − red − blue) ÷ (2·green + red + blue)',
    typed: '(2 * green - red - blue) / (2 * green + red + blue)',
    papers: [{ id: 'louhaichi', on: 'greenness from an ordinary colour photo' }],
    ramp: PLANTS,
    floor: 0.04,
    compute: ([g, r, b]) => each(g.length, (i) => (2 * g[i] - r[i] - b[i]) / (2 * g[i] + r[i] + b[i])),
  },
  {
    id: 'ndwi',
    about: 'water',
    name: 'Open water',
    technical: 'NDWI',
    needs: ['green', 'nir'],
    kinds: ['optical'],
    what: 'Water absorbs near-infrared light almost completely, so it stands out against land.',
    high: 'Water',
    low: 'Dry land and plants',
    goodFor: 'Rivers, moats, ponds, canals and flooding.',
    misleads: 'Shadows and dark roofs can look like water. Muddy or weedy water can be missed.',
    formula: '(green − near-infrared) ÷ (green + near-infrared)',
    typed: '(green - NIR) / (green + NIR)',
    papers: [{ id: 'mcfeeters', on: 'where this score comes from' }],
    ramp: WATER,
    floor: 0.08,
    compute: ratio,
  },
  {
    id: 'ndmi',
    about: 'water',
    name: 'Moisture',
    technical: 'NDMI',
    needs: ['nir', 'swir1'],
    kinds: ['optical'],
    what: 'Shortwave infrared light is absorbed by water inside leaves and soil. This shows how wet the ground cover is.',
    high: 'Moist plants or soil',
    low: 'Dry',
    goodFor: 'Damp hollows, old river channels, irrigation and drought.',
    misleads: 'It mixes plant water with soil water. Recent rain changes it quickly.',
    formula: '(near-infrared − shortwave infrared 1) ÷ (near-infrared + shortwave infrared 1)',
    typed: '(NIR - SWIR1) / (NIR + SWIR1)',
    papers: [{ id: 'gao', on: 'how infrared light shows water in leaves' }],
    ramp: WATER,
    floor: 0.07,
    compute: ratio,
  },
  {
    id: 'bsi',
    about: 'ground',
    name: 'Bare ground',
    technical: 'BSI',
    needs: ['swir1', 'red', 'nir', 'blue'],
    kinds: ['optical'],
    what: 'Bare soil is bright in red and shortwave infrared, while plants are bright in near-infrared. This weighs one against the other.',
    high: 'Bare soil or rock',
    low: 'Plants or water',
    goodFor: 'Ploughed fields, disturbed ground, quarries and earthworks.',
    misleads: 'Buildings and roads score much like bare soil.',
    formula: '((SWIR1 + red) − (NIR + blue)) ÷ ((SWIR1 + red) + (NIR + blue))',
    typed: '((SWIR1 + red) - (NIR + blue)) / ((SWIR1 + red) + (NIR + blue))',
    papers: [{ id: 'rikimaru', on: 'the bare soil index' }],
    ramp: SOIL,
    floor: 0.06,
    compute: ([s, r, n, b]) => each(s.length, (i) => (s[i] + r[i] - n[i] - b[i]) / (s[i] + r[i] + n[i] + b[i])),
  },
  {
    id: 'ndbi',
    about: 'ground',
    name: 'Built-up ground',
    technical: 'NDBI',
    needs: ['swir1', 'nir'],
    kinds: ['optical'],
    what: 'Concrete, brick, metal and asphalt reflect more shortwave infrared than near-infrared, and plants do the opposite. This compares the two.',
    high: 'Buildings, roads or bare soil',
    low: 'Plants',
    goodFor: 'Towns, roads, and buildings spreading into farmland.',
    misleads: 'Dry bare soil scores just as high, and dark water can land anywhere, so check it against natural colour. It is the moisture score turned round, so the two never disagree.',
    formula: '(shortwave infrared 1 − near-infrared) ÷ (shortwave infrared 1 + near-infrared)',
    typed: '(SWIR1 - NIR) / (SWIR1 + NIR)',
    papers: [{ id: 'zha', on: 'where this score comes from' }],
    ramp: TOWN,
    floor: 0.07,
    compute: ratio,
  },
  {
    id: 'pisi',
    about: 'ground',
    name: 'Roofs and paving',
    technical: 'PISI',
    needs: ['blue', 'nir'],
    needsReflectance: true,
    kinds: ['optical'],
    what: 'Roofs and paving are bright in blue light for how little near-infrared they send back. Plants are dark in blue and bright in near-infrared, and most bare soil lies in between.',
    high: 'Roofs, roads, paving or water',
    low: 'Plants',
    goodFor: 'Buildings and roads in images without shortwave infrared, such as PlanetScope.',
    misleads: 'Water scores high too, so rule it out with open water first. The numbers were fitted to Landsat pictures of cities in China and may sit a little off elsewhere.',
    formula: '0.8192 × blue − 0.5735 × near-infrared + 0.0750',
    typed: '0.8192 * blue - 0.5735 * NIR + 0.075',
    papers: [{ id: 'tian', on: 'how it was fitted, and how well it does' }],
    ramp: TOWN,
    floor: 0.03,
    compute: ([b, n]) => each(b.length, (i) => 0.8192 * b[i] - 0.5735 * n[i] + 0.075),
  },
  {
    id: 'redness',
    about: 'ground',
    name: 'Red soil',
    technical: 'Redness index',
    needs: ['red', 'green'],
    kinds: ['optical'],
    what: 'Iron oxides make soil red. This compares red light with green light.',
    high: 'Redder ground',
    low: 'Greener or greyer ground',
    goodFor: 'Iron-rich soils, brick, fired clay and lateritic ground.',
    misleads: 'Red roofs and dry plants also score high. A red colour alone does not show burning.',
    formula: '(red − green) ÷ (red + green)',
    typed: '(red - green) / (red + green)',
    papers: [{ id: 'madeira', on: 'soil redness and iron' }],
    ramp: SOIL,
    floor: 0.05,
    compute: ratio,
  },
  {
    id: 'clay',
    about: 'ground',
    name: 'Clay-rich ground',
    technical: 'Clay minerals ratio',
    needs: ['swir1', 'swir2'],
    kinds: ['optical'],
    what: 'Clay minerals absorb the longer of the two shortwave infrared bands. This compares the pair.',
    high: 'More clay, or moist plants',
    low: 'Less clay',
    goodFor: 'Geology, soil types and mud-brick areas on bare ground.',
    misleads: 'Plants also score high, so read it only where the ground is bare.',
    formula: 'shortwave infrared 1 ÷ shortwave infrared 2',
    typed: 'SWIR1 / SWIR2',
    papers: [{ id: 'dogan', on: 'this ratio in use' }, { id: 'sabins', on: 'why clay shows in shortwave infrared' }],
    ramp: SOIL,
    floor: 0.1,
    compute: ([a, b]) => each(a.length, (i) => (b[i] > 0 ? a[i] / b[i] : NaN)),
  },
  {
    id: 'nbr',
    about: 'ground',
    name: 'Burnt ground',
    technical: 'Inverted NBR',
    needs: ['swir2', 'nir'],
    kinds: ['optical'],
    what: 'Fresh burns lose near-infrared brightness and gain shortwave infrared brightness. This is the burn ratio turned round, so burnt ground scores high.',
    high: 'Recently burnt or bare ground',
    low: 'Healthy plants',
    goodFor: 'Recent fires, most clearly when you compare before and after.',
    misleads: 'Bare soil and water can look burnt on a single date. It shows recent fires, not ancient ones.',
    formula: '−(near-infrared − shortwave infrared 2) ÷ (near-infrared + shortwave infrared 2)',
    typed: '(SWIR2 - NIR) / (SWIR2 + NIR)',
    papers: [{ id: 'key', on: 'measuring burns, and how to check them on the ground' }],
    ramp: BURN,
    floor: 0.1,
    compute: ratio,
  },
  {
    id: 'rvi',
    about: 'plants',
    name: 'Radar plant cover',
    technical: 'Dual-polarisation radar vegetation index',
    needs: ['vv', 'vh'],
    kinds: ['radar'],
    what: 'Leaves and branches scramble radar waves. This measures how scrambled the echo is.',
    high: 'More plant cover',
    low: 'Smooth ground or water',
    goodFor: 'Following crops and forest under cloud.',
    misleads: 'Buildings and rough ground also scramble the signal.',
    formula: '4·VH ÷ (VV + VH), with both in linear units',
    typed: '4 * 10^(VH / 10) / (10^(VV / 10) + 10^(VH / 10))',
    papers: [{ id: 'nasirzadehdizaji', on: 'how it follows the growth of crops' }],
    ramp: PLANTS,
    floor: 0.15,
    compute: ([vv, vh]) =>
      each(vv.length, (i) => {
        const a = 10 ** (vv[i] / 10);
        const b = 10 ** (vh[i] / 10);
        return (4 * b) / (a + b);
      }),
  },
  {
    id: 'rough',
    about: 'ground',
    name: 'Radar brightness',
    technical: 'VV backscatter',
    needs: ['vv'],
    kinds: ['radar'],
    what: 'Rough or wet ground and buildings send more radar energy back. Calm water sends almost none.',
    high: 'Rough, wet or built-up ground',
    low: 'Smooth ground or calm water',
    goodFor: 'Flooding, wet ground, and structures in cloudy places.',
    misleads: 'Hills facing the satellite look brighter than hills facing away.',
    formula: 'VV backscatter in decibels',
    typed: 'VV',
    papers: [{ id: 'sarHandbook', on: 'what makes a radar echo strong or weak' }],
    ramp: RADAR,
    floor: 1.5,
    compute: ([vv]) => vv.slice(),
  },
  {
    id: 'slope',
    about: 'form',
    name: 'Steepness',
    technical: 'Slope in degrees',
    needs: ['slope'],
    kinds: ['elevation'],
    what: 'How steep the ground is, worked out from the height of neighbouring pixels.',
    high: 'Steep ground',
    low: 'Flat',
    goodFor: 'Terraces, banks, river edges and finding level ground.',
    misleads: 'Tree tops and buildings count as ground in this elevation model.',
    formula: 'arctangent of the height change over distance (Horn’s method)',
    typed: 'slope',
    papers: [{ id: 'horn', on: 'how slope is worked out from heights' }],
    ramp: SOIL,
    floor: 2,
    compute: ([s]) => s.slice(),
  },
  {
    id: 'relief',
    about: 'form',
    name: 'Bumps and hollows',
    technical: 'Local relief',
    needs: ['relief'],
    kinds: ['elevation'],
    what: 'Subtracts the general lie of the land, so that low banks, mounds and hollows are left.',
    high: 'Ground higher than its surroundings',
    low: 'Lower than its surroundings',
    goodFor: 'Mounds, embankments, ditches and old channels.',
    misleads: 'At 30 m detail only large features show. Trees and buildings also stick up.',
    formula: 'height − average height of the surrounding area',
    typed: 'relief',
    papers: [{ id: 'hesse', on: 'finding low earthworks this way' }],
    ramp: SOIL,
    floor: 1,
    compute: ([s]) => s.slice(),
  },
];

/** Published indices beyond the ones above. They are kept apart so that the short list stays short. */
export const MORE_MEASURES: Measure[] = INDICES.map(fromFormula);

const byId = new Map([...MEASURES, ...MORE_MEASURES].map((m) => [m.id, m]));

let elsewhere: ((id: string) => Measure | null) | null = null;
/** Lets a longer list of scores be found by id too. The workers go without it, because it is large. */
export const lookAlsoIn = (find: (id: string) => Measure | null): void => void (elsewhere = find);

/** Any score by its id. The id of a user's own index is its name and formula, so it needs no list to be found in. */
export function measureById(id: string): Measure {
  let m = byId.get(id);
  if (!m) byId.set(id, (m = elsewhere?.(id) ?? ownIndex(id, [...MEASURES, ...MORE_MEASURES])));
  return m;
}

/** An id by which a worker finds the score as well: its name and formula, if it comes from the longer list. */
export const idForWorker = (m: Measure): string => (m.id.startsWith('asi-') ? ownId(m.technical, { text: m.typed }) : m.id);

/** Null when the measure works on this image; otherwise a plain sentence saying what is missing. */
export function measureProblem(m: Measure, scene: Pick<Scene, 'bands' | 'more' | 'units' | 'kind'>): string | null {
  const missing = m.needs.filter((k) => !bandOf(scene, k));
  if (missing.length) return `Needs ${list(missing.map((k) => BAND_NAMES[k] ?? k))}, which this image does not have.`;
  if (m.needsReflectance && scene.units !== 'reflectance') return 'Needs calibrated surface reflectance. This image holds raw brightness.';
  return null;
}

/**
 * What light and shade on slopes do to a score made from light. A slope in shade is darker in every band at once, so a
 * formula that gives the same answer in half the light evens most of that out, and one with fixed numbers in it does not.
 * Null for radar and heights, where the sun plays no part.
 */
export function onHills(m: Measure): { evens: boolean; say: string; tip: string } | null {
  if (!m.kinds.includes('optical')) return null;
  return readFormula(m.typed).scaleFree
    ? {
        evens: true,
        say: 'Dividing bands cancels most of the difference in light between sunny and shaded slopes, so the slope itself leaves fewer false marks.',
        tip: 'A shaded slope is darker in every band at once, and a ratio takes out what all bands share. Haze and deep shadow do not cancel, so be careful with the darkest places. Real differences stay too, because sunny slopes are often drier.',
      }
    : {
        evens: false,
        say: 'This score does not cancel the difference in light between sunny and shaded slopes, so a slope can stand out for its light alone. Compare it with a score that does, such as plant health (NDVI).',
        tip: 'Its formula is more than a ratio of bands, so the light stays in it. In a study of a steep forest in Japan, EVI, which is also of this kind, varied about six times as much as NDVI.',
      };
}

/** A band of a picture, whether it was opened with the picture or read later. */
export const bandOf = (scene: Pick<Scene, 'bands' | 'more'>, key: BandKey): Band | undefined => scene.bands.find((b) => b.key === key) ?? scene.more?.find((b) => b.key === key);

/** Bands of this score that the source of the picture has and that have not been read yet. Empty when others are missing as well. */
export function bandsToRead(m: Pick<Measure, 'needs'>, scene: Pick<Scene, 'bands' | 'more' | 'canRead'>): BandKey[] {
  const missing = m.needs.filter((k) => !bandOf(scene, k));
  return missing.every((k) => scene.canRead?.includes(k)) ? missing : [];
}

export function computeMeasure(m: Measure, scene: Pick<Scene, 'bands' | 'more'>): Float32Array {
  return m.compute(m.needs.map((k) => bandOf(scene, k)!.data));
}

export const BAND_NAMES: Partial<Record<string, string>> = {
  coastal: 'coastal blue',
  blue: 'blue',
  greenI: 'green I',
  green: 'green',
  yellow: 'yellow',
  red: 'red',
  rededge: 'red edge',
  rededge2: 'red edge 2',
  rededge3: 'red edge 3',
  nir: 'near-infrared',
  nirNarrow: 'narrow near-infrared',
  nir2: 'near-infrared 2',
  swir1: 'shortwave infrared 1',
  swir2: 'shortwave infrared 2',
  heat: 'surface temperature',
  vv: 'radar VV',
  vh: 'radar VH',
  height: 'height',
  slope: 'steepness',
  relief: 'local relief',
};
