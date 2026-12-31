import type { BandKey, Scene } from './types';
import { formulaOf } from './indices';
import { computeMeasure, measureById, measureProblem } from './measures';
import type { Reading } from './papers';
import type { LayerStyle } from './ramps';

export interface View {
  id: string;
  name: string;
  technical: string;
  tip: string;
  /** What it is good for, in a few words. */
  use: string;
  /** Which part of the list it stands in. */
  group: 'colour' | 'more' | 'score' | 'catalogue' | 'own' | 'dates' | 'mix' | 'index';
  /** Three bands shown as red, green and blue, two shown in the colours of a pair, or one shown on a ramp. */
  bands: BandKey[];
  /** The colours of two bands. */
  pair?: PairId;
  /** Set when the view shows a measure instead of bands. */
  measure?: string;
  /** Set when the view shows how many clear dates a mosaic had at each pixel. */
  looks?: boolean;
  /** The user's own colours and limits for a picture of one band or score. */
  style?: LayerStyle;
  papers?: Reading[];
}

/** Two light colours for two bands. The first three add up to white, so equal strength looks grey. */
export const PAIRS = {
  'red-cyan': { name: 'Red and cyan', colours: ['#ff0000', '#00ffff'], names: ['red', 'cyan'], tip: 'The usual pair. Even places look grey, and each colour takes over where its band is stronger.' },
  'green-magenta': { name: 'Green and magenta', colours: ['#00ff00', '#ff00ff'], names: ['green', 'magenta'], tip: 'Even places look grey. Easier than red and cyan for most people with colour blindness.' },
  'yellow-blue': { name: 'Yellow and blue', colours: ['#ffff00', '#0000ff'], names: ['yellow', 'blue'], tip: 'Even places look grey. Yellow looks much brighter than blue, so put the band you care about first.' },
  'red-green': { name: 'Red and green, no blue', colours: ['#ff0000', '#00ff00'], names: ['red', 'green'], tip: 'Leaves blue empty. Even places look yellow.' },
  'red-blue': { name: 'Red and blue, no green', colours: ['#ff0000', '#0000ff'], names: ['red', 'blue'], tip: 'Leaves green empty. Even places look purple.' },
  'green-blue': { name: 'Green and blue, no red', colours: ['#00ff00', '#0000ff'], names: ['green', 'blue'], tip: 'Leaves red empty. Even places look cyan.' },
} as const;
export type PairId = keyof typeof PAIRS;

/** The user's own choice of bands: one, two or three of them. */
export interface Mix {
  count: 1 | 2 | 3;
  /** Always three, so that going back to more bands brings back the earlier ones. Only the first `count` are shown. */
  bands: [BandKey, BandKey, BandKey];
  pair: PairId;
}

const NASA: Reading = { id: 'riebeek', on: 'how to read a picture in colours we cannot see' };

const COLOUR_VIEWS: (Omit<View, 'group'> & { kinds: Scene['kind'][] })[] = [
  { id: 'natural', name: 'Natural colour', technical: 'red, green, blue', tip: 'What your eyes would see from above.', use: 'Checking what something is.', bands: ['red', 'green', 'blue'], kinds: ['optical'], papers: [NASA] },
  { id: 'plants', name: 'Plants glow red', technical: 'colour infrared', tip: 'Healthy plants reflect near-infrared light, shown here as red. The brighter the red, the denser the plants.', use: 'Marks in crops, and healthy against struggling plants.', bands: ['nir', 'red', 'green'], kinds: ['optical'], papers: [{ id: 'verhoeven', on: 'crop marks in near-infrared' }, NASA] },
  { id: 'soil', name: 'Soil and rock', technical: 'SWIR 2, SWIR 1, blue', tip: 'Uses light our eyes cannot see to separate kinds of bare ground. Different soils and rocks take different colours.', use: 'Soil, rock and old ground.', bands: ['swir2', 'swir1', 'blue'], kinds: ['optical'], papers: [{ id: 'sabins', on: 'telling rocks and clays apart' }, NASA] },
  { id: 'farm', name: 'Fields and moisture', technical: 'SWIR 1, NIR, blue', tip: 'Growing crops look bright green, dry ground looks pink or purple, and water looks dark.', use: 'Damp hollows, buried ditches and old channels.', bands: ['swir1', 'nir', 'blue'], kinds: ['optical'], papers: [{ id: 'gao', on: 'how infrared light shows water in leaves' }, NASA] },
  { id: 'urban', name: 'Towns and roads', technical: 'SWIR 2, SWIR 1, red', tip: 'Plants look green and water blue or black, so what is built stands out in purple, pink or cream. Bare fields can look much the same.', use: 'Buildings, roads and spreading towns.', bands: ['swir2', 'swir1', 'red'], kinds: ['optical'], papers: [{ id: 'esriBands', on: 'this and other well-known mixes' }, { id: 'london', on: 'one city in natural and in infrared colours' }] },
  { id: 'edge', name: 'Plant differences', technical: 'NIR, red edge, red', tip: 'The red edge picks up small differences in plants that all look equally green to the eye.', use: 'Differences inside a forest or one field.', bands: ['nir', 'rededge', 'red'], kinds: ['optical'], papers: [{ id: 'delegido', on: 'what the red edge adds' }] },
  { id: 'radar', name: 'Radar colour', technical: 'VV, VH, VV', tip: 'Green areas scramble the radar, as forest does. Pink areas bounce it straight back. Black is smooth, like calm water.', use: 'Forest, buildings and water.', bands: ['vv', 'vh', 'vv'], kinds: ['radar'], papers: [{ id: 'sarHandbook', on: 'reading radar pictures' }] },
  { id: 'shade', name: 'Shaded relief', technical: 'multi-direction hillshade', tip: 'Lights the ground from several sides so that hills and hollows stand out.', use: 'Banks, terraces and old river courses.', bands: ['shade'], kinds: ['elevation'], papers: [{ id: 'kokalj', on: 'choosing how to show relief in archaeology' }, { id: 'mark', on: 'light from several sides' }] },
  { id: 'height', name: 'Height', technical: 'elevation in metres', tip: 'Dark is low and light is high.', use: 'Which ground floods and which stays dry.', bands: ['height'], kinds: ['elevation'], papers: [{ id: 'kokalj', on: 'choosing how to show relief in archaeology' }] },
];

const LANDSAT: Reading = { id: 'esriBands', on: 'this and other well-known mixes' };
const SENTINEL: Reading = { id: 'gisGeography', on: 'this and other mixes for Sentinel-2' };
const HAZE: Reading = { id: 'chavez', on: 'why haze is worst in blue light' };

/**
 * Other well-known mixes, for those who know them by name or want a second opinion. They stand below the first ones.
 * The colours in the descriptions were checked on Sentinel-2 and Landsat pictures of farmland, forest, towns and coasts.
 */
const MORE_VIEWS: Omit<View, 'group'>[] = [
  { id: 'swir', name: 'Plants and bare ground', technical: 'shortwave infrared', tip: 'Plants look green. Bare and built-up ground looks pink, purple or brown, and water is nearly black.', use: 'Where plants end and open or built-up ground begins.', bands: ['swir2', 'nir', 'red'], papers: [SENTINEL, LANDSAT] },
  { id: 'clear', name: 'Near natural, less haze', technical: 'natural with atmospheric removal', tip: 'Plants look green and water dark, much as you would expect, though bare ground can turn pink. It leaves out blue, the light that haze scatters most, so a hazy picture looks clearer than in natural colour.', use: 'An easy picture to read when the air is a little hazy.', bands: ['swir2', 'nir', 'green'], papers: [LANDSAT, HAZE] },
  { id: 'haze', name: 'Through haze', technical: 'atmospheric penetration', tip: 'Made from infrared light alone, which haze scatters far less than the light we see. Plants look blue, bare ground yellow or brown, and water black. Thick cloud still hides everything below it.', use: 'Streets, fields and rivers that haze hides in natural colour.', bands: ['swir2', 'swir1', 'nir'], papers: [LANDSAT, HAZE] },
  { id: 'glow', name: 'Plants glow orange', technical: 'healthy vegetation', tip: 'Plants look orange or red, and the lusher they are, the brighter. Bare ground looks green or pale blue, towns grey or blue, and water black or deep blue.', use: 'Seeing at a glance where plants are, and how lush.', bands: ['nir', 'swir1', 'blue'], papers: [LANDSAT, NASA] },
  { id: 'greens', name: 'Shades of green', technical: 'vegetation analysis', tip: 'All plants look green, but not the same green. Lush crops and broad leaves are bright, conifers are dark, and thin or drying plants lean towards yellow. Dry ground looks pink or purple.', use: 'Telling crops, forest and dry grass apart.', bands: ['swir1', 'nir', 'red'], papers: [LANDSAT, { id: 'horningMixes', on: 'what the best-known mixes show, and how to choose' }] },
  { id: 'shore', name: 'Land and water', technical: 'land/water', tip: 'Water sends back hardly any infrared light, so even muddy water looks black or deep blue beside bright land. Plants look orange, and bare ground green or pale blue.', use: 'Shorelines, rivers, ponds and moats.', bands: ['nir', 'swir1', 'red'], papers: [LANDSAT, { id: 'horningMixes', on: 'why the edge of water is so clear in this mix' }] },
  { id: 'depth', name: 'Shallow water', technical: 'bathymetric', tip: 'In clear water, blue light reaches deep and red light only a little way, so colour follows depth. Shallow sand looks white or brown, deeper places blue, and the deepest almost black. Mud shows as pale green or brown trails, which can pass for a shallow bottom.', use: 'Seabeds, reefs, and mud carried by water.', bands: ['red', 'green', 'coastal'], papers: [SENTINEL, { id: 'poursanidis', on: 'mapping seabeds with coastal blue light' }] },
];

/** The same view on another picture, or the first one it has when a band is missing there. */
export function viewOn(scene: Scene, view: View): View {
  const has = (k: BandKey): boolean => scene.bands.some((b) => b.key === k);
  const m = view.measure && measureById(view.measure);
  const fits = view.looks ? Boolean(scene.mosaic) : m ? !measureProblem(m, scene) : view.bands.every(has);
  return fits ? view : viewsFor(scene)[0];
}

/** What the user made to look at, beside the ready-made views. */
export interface Own {
  mix?: Mix | null;
  /** The index being worked on. */
  index?: string | null;
  /** Indices kept for later. */
  kept?: string[];
  /** Published indices picked from the long list. */
  picked?: string[];
}

/** A score as something to look at. */
export const scoreView = (id: string, group: View['group'], as = id): View => {
  const m = measureById(id);
  return { id: as, name: m.name, technical: m.technical, tip: m.what, use: m.goodFor, group, bands: [], measure: id, papers: m.papers };
};

/** Every view this image can show, with the user's own ones last. Falls back to its first bands when none are recognised. */
export function viewsFor(scene: Scene, { mix, index, kept = [], picked = [] }: Own = {}): View[] {
  const has = (k: BandKey): boolean => scene.bands.some((b) => b.key === k);
  const works = (id: string): boolean => measureById(id).kinds.includes(scene.kind) && !measureProblem(measureById(id), scene);
  const views: View[] = COLOUR_VIEWS.filter((v) => v.kinds.includes(scene.kind) && v.bands.every(has)).map((v) => ({ ...v, group: 'colour' }));
  if (scene.kind === 'optical') views.push(...MORE_VIEWS.filter((v) => v.bands.every(has)).map((v): View => ({ ...v, group: 'more' })));
  for (const id of ['ndvi', 'ndwi', 'ndmi', 'ndbi', 'pisi', 'bsi']) if (works(id)) views.push(scoreView(id, 'score'));
  for (const id of picked) if (works(id) && !views.some((v) => v.id === id)) views.push(scoreView(id, 'catalogue'));
  if (scene.mosaic) {
    views.push({ id: 'looks', name: 'Clear dates', technical: `0 to ${scene.mosaic.dates.length} per pixel`, tip: 'Shows how many clear dates stand behind each pixel. Pale places rest on few dates, so cloud or haze may remain there. Click the picture to read the number.', use: 'Where to trust the mosaic less.', group: 'dates', bands: [], looks: true });
  }
  if (views.length === 0) {
    const keys = scene.bands.map((b) => b.key);
    // A result that was saved and opened again knows what it is called.
    const first = scene.bands[0]?.label ?? 'Band 1';
    const named = !/^Band \d+$/.test(first);
    if (keys.length >= 3) views.push({ id: 'first3', name: 'First three bands', technical: named ? scene.bands.slice(0, 3).map((b) => b.label).join(', ') : 'bands 1, 2, 3', tip: 'Shows the first three bands as red, green and blue. Colours may look odd until the bands are named.', use: 'A first look.', group: 'colour', bands: keys.slice(0, 3) });
    views.push({ id: 'grey', name: named ? first : 'Single band', technical: named ? 'one band' : keys[0], tip: 'Shows one band in shades of grey.', use: 'Seeing one band by itself.', group: 'colour', bands: [keys[0]] });
  }
  for (const id of kept) if (works(id)) views.push(scoreView(id, 'own'));
  if (mix && mix.bands.slice(0, mix.count).every(has)) views.push(ownMix(scene, mix));
  if (index && works(index)) views.push(scoreView(index, 'index', 'index'));
  return views;
}

function ownMix(scene: Scene, { count, bands, pair }: Mix): View {
  const mine = { id: 'mix', group: 'mix', use: 'Your own choice of bands.' } as const;
  const label = (k: BandKey): string => scene.bands.find((b) => b.key === k)!.label;
  const [a, b, c] = bands;
  const low = (k: BandKey): string => lower(label(k));
  if (count === 1) return { ...mine, name: `${label(a)} only`, technical: 'one band', tip: `Only ${low(a)}. ${scene.kind === 'elevation' ? '' : 'The colour shows how strong it is at each place.'}`.trim(), bands: [a] };
  if (count === 2) {
    const [x, y] = PAIRS[pair].names;
    return { ...mine, name: `${label(a)} and ${low(b)}`, technical: 'two bands', tip: `${capital(x)} where ${low(a)} is stronger, and ${y} where ${low(b)} is stronger.`, bands: [a, b], pair };
  }
  return { ...mine, name: 'My own mix', technical: bands.map(label).join(', '), tip: `${label(a)} shown as red, ${low(b)} as green and ${low(c)} as blue.`, bands };
}

/** One band by itself, under its own name. */
export function bandView(scene: Scene, band: BandKey): View {
  return { ...ownMix(scene, { count: 1, bands: [band, band, band], pair: 'red-cyan' }), id: `band ${band}`, name: scene.bands.find((b) => b.key === band)!.label };
}

const capital = (t: string): string => t[0].toUpperCase() + t.slice(1);
/** Leaves names such as VV and NIR 2 alone. */
export const lower = (t: string): string => (/^[A-Z][A-Z\d]/.test(t) ? t : t[0].toLowerCase() + t.slice(1));

/** Whether a view paints a single value per pixel, so that the user can choose its colours and limits. */
export const isLayer = (v: View): boolean => !v.looks && (v.measure !== undefined || v.bands.length === 1);

/** What the user's colours and limits are remembered under. A score keeps them wherever it is shown. */
export const layerKey = (v: View): string => (v.measure ? formulaOf(v.measure) : v.bands[0]);

const worked = new WeakMap<Scene, Map<string, Float32Array>>();

/** The values a single-layer view paints. Scores are worked out once for each picture. */
export function layerValues(scene: Scene, v: View): Float32Array {
  if (!v.measure) return scene.bands.find((b) => b.key === v.bands[0])!.data;
  const known = worked.get(scene)?.get(layerKey(v));
  if (known) return known;
  const values = computeMeasure(measureById(v.measure), scene);
  setLayerValues(scene, v, values);
  return values;
}

/** Gives a picture the values of a score that were worked out elsewhere. */
export function setLayerValues(scene: Scene, v: View, values: Float32Array): void {
  worked.set(scene, (worked.get(scene) ?? new Map<string, Float32Array>()).set(layerKey(v), values));
}
