import type { BandKey, Scene } from './types';
import { MEASURES, measureProblem } from './measures';

export interface View {
  id: string;
  name: string;
  technical: string;
  tip: string;
  /** Three bands shown as red, green and blue; or one band shown on a ramp. */
  bands: BandKey[];
  /** Set when the view shows a measure instead of bands. */
  measure?: string;
  /** Set when the view shows how many clear dates a mosaic had at each pixel. */
  looks?: boolean;
}

const COLOUR_VIEWS: (View & { kinds: Scene['kind'][] })[] = [
  { id: 'natural', name: 'Natural colour', technical: 'red, green, blue', tip: 'What your eyes would see from above.', bands: ['red', 'green', 'blue'], kinds: ['optical'] },
  { id: 'plants', name: 'Plants glow red', technical: 'colour infrared', tip: 'Healthy plants reflect near-infrared light, shown here as red. The brighter the red, the denser the plants.', bands: ['nir', 'red', 'green'], kinds: ['optical'] },
  { id: 'soil', name: 'Soil and rock', technical: 'SWIR 2, SWIR 1, blue', tip: 'Uses light our eyes cannot see to separate kinds of bare ground. Different soils and rocks take different colours.', bands: ['swir2', 'swir1', 'blue'], kinds: ['optical'] },
  { id: 'farm', name: 'Fields and moisture', technical: 'SWIR 1, NIR, blue', tip: 'Growing crops look bright green, dry ground looks pink or purple, and water looks dark.', bands: ['swir1', 'nir', 'blue'], kinds: ['optical'] },
  { id: 'edge', name: 'Plant differences', technical: 'NIR, red edge, red', tip: 'The red edge picks up small differences in plants that all look equally green to the eye.', bands: ['nir', 'rededge', 'red'], kinds: ['optical'] },
  { id: 'radar', name: 'Radar colour', technical: 'VV, VH, VV', tip: 'Green areas scramble the radar, as forest does. Pink areas bounce it straight back. Black is smooth, like calm water.', bands: ['vv', 'vh', 'vv'], kinds: ['radar'] },
  { id: 'shade', name: 'Shaded relief', technical: 'multi-direction hillshade', tip: 'Lights the ground from several sides so that hills and hollows stand out.', bands: ['shade'], kinds: ['elevation'] },
  { id: 'height', name: 'Height', technical: 'elevation in metres', tip: 'Dark is low and light is high.', bands: ['height'], kinds: ['elevation'] },
];

/** The same view on another picture, or the first one it has when a band is missing there. */
export function viewOn(scene: Scene, view: View): View {
  const has = (k: BandKey): boolean => scene.bands.some((b) => b.key === k);
  const m = view.measure && MEASURES.find((x) => x.id === view.measure);
  const fits = view.looks ? Boolean(scene.mosaic) : m ? !measureProblem(m, scene) : view.bands.every(has);
  return fits ? view : viewsFor(scene)[0];
}

/** Every view this image can show, with the user's own mix last. Falls back to its first bands when none are recognised. */
export function viewsFor(scene: Scene, mix: [BandKey, BandKey, BandKey] | null = null): View[] {
  const has = (k: BandKey): boolean => scene.bands.some((b) => b.key === k);
  const views: View[] = COLOUR_VIEWS.filter((v) => v.kinds.includes(scene.kind) && v.bands.every(has));
  for (const id of ['ndvi', 'ndwi']) {
    const m = MEASURES.find((x) => x.id === id)!;
    if (m.kinds.includes(scene.kind) && !measureProblem(m, scene)) {
      views.push({ id, name: m.name, technical: m.technical, tip: m.what, bands: [], measure: id });
    }
  }
  if (scene.mosaic) {
    views.push({ id: 'looks', name: 'Clear dates', technical: `0 to ${scene.mosaic.dates.length} per pixel`, tip: 'Shows how many clear dates stand behind each pixel. Pale places rest on few dates, so cloud or haze may remain there. Click the picture to read the number.', bands: [], looks: true });
  }
  if (views.length === 0) {
    const keys = scene.bands.map((b) => b.key);
    if (keys.length >= 3) views.push({ id: 'first3', name: 'First three bands', technical: 'bands 1, 2, 3', tip: 'Shows the first three bands as red, green and blue. Colours may look odd until the bands are named.', bands: keys.slice(0, 3) });
    views.push({ id: 'grey', name: 'Single band', technical: keys[0], tip: 'Shows one band in shades of grey.', bands: [keys[0]] });
  }
  if (mix?.every(has)) {
    const label = (k: BandKey): string => scene.bands.find((b) => b.key === k)!.label;
    views.push({ id: 'mix', name: 'My own mix', technical: mix.map(label).join(', '), tip: `${label(mix[0])} shown as red, ${label(mix[1]).toLowerCase()} as green and ${label(mix[2]).toLowerCase()} as blue.`, bands: mix });
  }
  return views;
}
