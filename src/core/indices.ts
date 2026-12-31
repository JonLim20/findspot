import { inText } from './describe';
import { alike, readFormula, trial, typedBand, type Formula } from './formula';
import type { Measure } from './measures';
import { BURN, PLANTS, RAMPS, SOIL, WATER } from './ramps';
import { fromComponent } from './recipe';
import type { BandKey, Scene } from './types';

/** A published index as a list gives it. Its bands and its sums follow from the formula. */
type Index = Pick<Measure, 'id' | 'about' | 'name' | 'technical' | 'typed' | 'what' | 'high' | 'low' | 'goodFor' | 'misleads' | 'papers' | 'ramp' | 'floor'>;

/** Formulas as published. Those with fixed numbers in them expect reflectance from 0 to 1. */
export const INDICES: Index[] = [
  {
    id: 'cig',
    about: 'plants',
    name: 'Chlorophyll, green',
    technical: 'CIg',
    typed: 'NIR / green - 1',
    what: 'Green light sinks deeper into a leaf than red and is soaked up a little by its chlorophyll. The more there is, the higher near-infrared stands over green.',
    high: 'More chlorophyll',
    low: 'Little chlorophyll, or bare ground',
    goodFor: 'How well fed and vigorous a crop is, where plant health looks the same everywhere.',
    misleads: 'It has no upper limit, so a few very green pixels can wash out the rest. Clip the values.',
    papers: [{ id: 'chlorophyll', on: 'why near-infrared over green follows chlorophyll' }],
    ramp: PLANTS,
    floor: 0.4,
  },
  {
    id: 'cire',
    about: 'plants',
    name: 'Chlorophyll, red edge',
    technical: 'CIre',
    typed: 'NIR / redEdge - 1',
    what: 'The same idea with the red edge, where a leaf changes from dark to bright. It keeps rising with chlorophyll in dense crops.',
    high: 'More chlorophyll',
    low: 'Little chlorophyll, or bare ground',
    goodFor: 'Small differences in dense, green crops.',
    misleads: 'Like every plant score, it cannot say whether soil, water or feeding made the difference.',
    papers: [{ id: 'chlorophyll', on: 'why near-infrared over the red edge follows chlorophyll' }],
    ramp: PLANTS,
    floor: 0.2,
  },
  {
    id: 'gndvi',
    about: 'plants',
    name: 'Green plant health',
    technical: 'GNDVI',
    typed: '(NIR - green) / (NIR + green)',
    what: 'Plant health with green light in place of red. It goes on responding when leaves already hold plenty of chlorophyll.',
    high: 'More chlorophyll',
    low: 'Bare ground, buildings or water',
    goodFor: 'Ripening and well-grown crops, with only four bands.',
    misleads: 'It is open water turned round, so wet ground and thin cover are hard to tell apart.',
    papers: [{ id: 'gitelsonGreen', on: 'what green adds over red' }],
    ramp: PLANTS,
    floor: 0.06,
  },
  {
    id: 'evi',
    about: 'plants',
    name: 'Enhanced plant health',
    technical: 'EVI',
    typed: '2.5 * (NIR - red) / (NIR + 6 * red - 7.5 * blue + 1)',
    what: 'Plant health corrected for soil and for haze, with blue light as the measure of haze. It keeps rising in dense forest.',
    high: 'Dense, leafy plants',
    low: 'Bare ground, buildings or water',
    goodFor: 'Dense forest, and places with a little haze.',
    misleads: 'Bright cloud and snow can throw it far off, because the bottom of the fraction can come close to zero.',
    papers: [{ id: 'huete', on: 'how it compares with plant health across the world' }],
    ramp: PLANTS,
    floor: 0.06,
  },
  {
    id: 'savi',
    about: 'plants',
    name: 'Soil-adjusted plant health',
    technical: 'SAVI',
    typed: '1.5 * (NIR - red) / (NIR + red + 0.5)',
    what: 'Plant health with a fixed number that evens out light and dark soil. The 0.5 suits middling cover. Use a number near 1 for thin cover and near 0 for dense.',
    high: 'More plant cover',
    low: 'Bare ground',
    goodFor: 'Fields where soil shows between the rows.',
    misleads: 'The right number depends on how much soil shows. Sparse plants (MSAVI2) sets it for each pixel by itself.',
    papers: [{ id: 'hueteSoil', on: 'why soil colour upsets plant health' }],
    ramp: PLANTS,
    floor: 0.06,
  },
  {
    id: 'sr',
    about: 'plants',
    name: 'Simple ratio',
    technical: 'SR',
    typed: 'NIR / red',
    what: 'Near-infrared divided by red. It ranks pixels just as plant health does, but spreads dense plants out and presses thin ones together.',
    high: 'Dense plants',
    low: 'Bare ground, buildings or water',
    goodFor: 'Differences inside dense crops. It did well on crop marks in Cyprus.',
    misleads: 'It has no upper limit, so clip the values to see anything but the greenest places.',
    papers: [{ id: 'jordan', on: 'the first use of this ratio' }, { id: 'cropMarks', on: '71 plant scores tried on crop marks' }],
    ramp: PLANTS,
    floor: 0.8,
  },
  {
    id: 'mtvi2',
    about: 'plants',
    name: 'Leaf area',
    technical: 'MTVI2',
    typed: '1.5 * (1.2 * (NIR - green) - 2.5 * (red - green)) / sqrt((2 * NIR + 1)^2 - (6 * NIR - 5 * sqrt(red)) - 0.5)',
    what: 'Built to follow how much leaf there is while paying little heed to how green the leaves are.',
    high: 'More leaf over the ground',
    low: 'Little leaf',
    goodFor: 'Growth in crops, apart from their colour.',
    misleads: 'It was made for a few crops in Canada. Treat it as a ranking, not as a measured leaf area.',
    papers: [{ id: 'haboudane', on: 'how it was built and tested' }],
    ramp: PLANTS,
    floor: 0.06,
  },
  {
    id: 'gemi',
    about: 'plants',
    name: 'Plants through haze',
    technical: 'GEMI',
    typed: '(2 * (NIR^2 - red^2) + 1.5 * NIR + 0.5 * red) / (NIR + red + 0.5) * (1 - 0.25 * (2 * (NIR^2 - red^2) + 1.5 * NIR + 0.5 * red) / (NIR + red + 0.5)) - (red - 0.125) / (1 - red)',
    what: 'A curved formula shaped so that the air between the satellite and the ground changes it less than it changes plant health.',
    high: 'More plant cover',
    low: 'Bare or dark ground',
    goodFor: 'Following plants over large areas and many dates.',
    misleads: 'Bright bare soil upsets it, so do not use it where cover is thin.',
    papers: [{ id: 'pinty', on: 'why a curved formula resists haze' }],
    ramp: PLANTS,
    floor: 0.05,
  },
  {
    id: 'vari',
    about: 'plants',
    name: 'Greenness through haze',
    technical: 'VARI',
    typed: '(green - red) / (green + red - blue)',
    what: 'Green against red in ordinary colour, with blue taken off below the line to weaken the effect of haze.',
    high: 'Greener plants',
    low: 'Bare or reddish ground',
    goodFor: 'Colour photos from the air, where there is no near-infrared.',
    misleads: 'It jumps wildly where green and red together are close to blue, as over water and shadow. Clip the values.',
    papers: [{ id: 'gitelsonVisible', on: 'plant cover from visible light alone' }],
    ramp: PLANTS,
    floor: 0.05,
  },
  {
    id: 'mndwi',
    about: 'water',
    name: 'Open water beside towns',
    technical: 'MNDWI',
    typed: '(green - SWIR1) / (green + SWIR1)',
    what: 'Open water with shortwave infrared in place of near-infrared. Buildings reflect plenty of it and water none, so the two come apart.',
    high: 'Water',
    low: 'Buildings, soil and plants',
    goodFor: 'Rivers, moats and canals that run through a town.',
    misleads: 'Snow and ice score as high as water. Shortwave infrared is often coarser, so narrow channels blur.',
    papers: [{ id: 'xu', on: 'why buildings pass for water in the older score' }],
    ramp: WATER,
    floor: 0.08,
  },
  {
    id: 'ndsi',
    about: 'water',
    name: 'Snow',
    technical: 'NDSI',
    typed: '(green - SWIR1) / (green + SWIR1)',
    what: 'Snow is bright in green light and dark in shortwave infrared. Cloud is bright in both, so the two come apart.',
    high: 'Snow, ice or water',
    low: 'Bare ground, plants or cloud',
    goodFor: 'Snow cover, and telling snow from cloud.',
    misleads: 'Its formula is the same as the one for open water beside towns, so water scores high as well.',
    papers: [{ id: 'hall', on: 'how snow is mapped from space' }],
    ramp: WATER,
    floor: 0.08,
  },
  {
    id: 'iron',
    about: 'ground',
    name: 'Iron oxide',
    technical: 'Iron oxide ratio',
    typed: 'red / blue',
    what: 'Rust and red earth reflect red light and soak up blue. This divides one by the other.',
    high: 'Redder, iron-rich ground',
    low: 'Grey, white or green ground',
    goodFor: 'Red soils, laterite and weathered rock.',
    misleads: 'Red roofs and dry grass score high, and haze lowers everything because it adds blue.',
    papers: [{ id: 'dogan', on: 'this ratio in use' }, { id: 'sabins', on: 'why iron shows in red and blue' }],
    ramp: SOIL,
    floor: 0.2,
  },
  {
    id: 'ferrous',
    about: 'ground',
    name: 'Iron-bearing minerals',
    technical: 'Ferrous minerals ratio',
    typed: 'SWIR1 / NIR',
    what: 'Some iron-bearing minerals soak up near-infrared and reflect shortwave infrared. This divides one by the other.',
    high: 'Iron-bearing rock, bare soil or buildings',
    low: 'Plants or water',
    goodFor: 'Rock types where the ground is bare.',
    misleads: 'Dry ground and buildings score high whatever they are made of. Read it only on bare rock and soil.',
    papers: [{ id: 'dogan', on: 'this ratio in use' }],
    ramp: SOIL,
    floor: 0.1,
  },
  {
    id: 'bai',
    about: 'ground',
    name: 'Charcoal',
    technical: 'BAI',
    typed: '1 / ((0.1 - red)^2 + (0.06 - NIR)^2)',
    what: 'Measures how close a pixel comes to the look of fresh charcoal, which is dark in red and in near-infrared.',
    high: 'Freshly burnt ground',
    low: 'Everything else',
    goodFor: 'Recent fires, when there is no shortwave infrared.',
    misleads: 'Water and deep shadow are dark in the same way. It shows recent charcoal on the surface, not ancient burning.',
    papers: [{ id: 'chuvieco', on: 'how burnt ground was told apart' }],
    ramp: BURN,
    floor: 20,
  },
];

const kindOf = (bands: BandKey[]): Scene['kind'] => (bands.some((k) => k === 'vv' || k === 'vh') ? 'radar' : bands.some((k) => k === 'height' || k === 'slope' || k === 'relief') ? 'elevation' : 'optical');

const compute = (f: Formula): Measure['compute'] => (data) => f.run((k) => data[f.bands.indexOf(k)]);

export function fromFormula(x: Index): Measure {
  const f = readFormula(x.typed);
  return { ...x, needs: f.bands, needsReflectance: !f.scaleFree || undefined, kinds: [kindOf(f.bands)], formula: f.pretty, compute: compute(f) };
}

/** The id of a user's own index: its name and its formula. */
export const ownId = (name: string, f: Pick<Formula, 'text'>): string => `${name.replace(/=/g, ' ').trim() || 'My index'} = ${f.text}`;
export const isOwn = (id: string): boolean => id.includes(' = ');
/** The formula alone, so that renaming an index changes nothing else about it. */
export const formulaOf = (id: string): string => (isOwn(id) ? id.slice(id.indexOf(' = ') + 3) : id);

/** The published score that gives the same numbers, if there is one. */
export function recognise(f: Formula, known: Measure[]): Measure | null {
  const mine = f.run((k) => trial(k));
  return known.find((m) => m.needs.length === f.bands.length && m.needs.every((k) => f.bands.includes(k)) && alike(m.compute(m.needs.map((k) => trial(k))), mine)) ?? null;
}

/** A score made from a user's own formula. Throws when the id is neither a known score nor a formula. */
export function ownIndex(id: string, known: Measure[]): Measure {
  if (!isOwn(id)) throw new Error(`Unknown measure ${id}`);
  const f = readFormula(formulaOf(id));
  const same = recognise(f, known);
  const [a, b] = (f.pair ?? []).map(typedBand);
  const name = id.slice(0, id.indexOf(' = '));
  const component = same ? null : aboutComponent(name, f);
  return {
    id,
    about: 'ground',
    name,
    technical: f.pretty.length > 60 ? 'your own formula' : f.pretty,
    needs: f.bands,
    kinds: [kindOf(f.bands)],
    what: same ? `This is ${inText(same.name)} (${same.technical}). ${same.what}` : f.pair ? `Compares two bands and evens out how brightly each place is lit. It runs from −1 to 1, and 0 means the two are equally strong.` : 'Your own formula, worked out for every pixel.',
    high: same?.high ?? (a ? `${upper(a)} is stronger` : ''),
    low: same?.low ?? (b ? `${upper(b)} is stronger` : ''),
    goodFor: same?.goodFor ?? 'Whatever you made it for.',
    misleads: same?.misleads ?? 'This formula is your own, so nobody has tested it for this. Check it on places you know before you trust it.',
    formula: f.pretty,
    typed: f.text,
    papers: same?.papers ?? [],
    ramp: same?.ramp ?? RAMPS.viridis.stops,
    floor: 0,
    compute: compute(f),
    ...component,
  };
}

/** What to say about a component of a PCA that was kept as a formula. Null for any other formula, whatever it is called. */
function aboutComponent(name: string, f: Formula): Pick<Measure, 'technical' | 'what' | 'high' | 'low' | 'goodFor' | 'misleads' | 'papers'> | null {
  const from = fromComponent(name);
  if (!from) return null;
  // How much the formula changes with each band by itself, and whether it is a plain sum of them.
  const at = (light: (k: BandKey) => number): number => f.run((k) => Float32Array.of(light(k)))[0];
  const nothing = at(() => 0);
  const amounts = f.bands.map((k) => ({ k, by: at((x) => (x === k ? 1 : 0)) - nothing }));
  const all = amounts.reduce((sum, x) => sum + 3 * x.by, nothing);
  if (!(Math.abs(at(() => 3) - all) <= 1e-3 * (Math.abs(nothing) + amounts.reduce((sum, x) => sum + 3 * Math.abs(x.by), 0)))) return null;
  const [up, down] = [amounts.find((x) => x.by > 0), amounts.find((x) => x.by < 0)];
  return {
    technical: 'a PCA component',
    what: `Component ${from.component} of a principal component analysis (PCA), kept as a formula. The amounts of each band were worked out on one image, ${from.from}, and stay the same on every other, so that dates can be compared.`,
    high: up ? `${upper(typedBand(up.k))} is stronger` : '',
    low: down ? `${upper(typedBand(down.k))} is stronger` : '',
    goodFor: 'Looking for what that component showed on other dates, or on the ground around it.',
    misleads: 'The amounts suit the image that they come from. In another season, on other ground or with another satellite they may bring out something else. They are no ratio, so haze and shade come through as well.',
    papers: [{ id: 'agapiou', on: 'components turned into fixed formulas for crop marks, plants and soil' }, { id: 'asi-TMTCbrightness', on: 'fixed amounts of the Landsat bands, used in the same way on any date' }],
  };
}

const upper = (t: string): string => t[0].toUpperCase() + t.slice(1);
