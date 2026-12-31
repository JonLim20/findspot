import { batch, computed } from '@preact/signals';
import { analysisBands, cloudMask, examplesInside, hideMask, REMOVED, sayOnMap, showResult, whileBusy } from './actions';
import { sayKm, sayShare } from './core/describe';
import { lngLatToPixel, pixelSizeM } from './core/geo';
import { averageOf, readClick } from './core/material';
import { RAMPS } from './core/ramps';
import { PlainError } from './core/raster';
import { percentiles } from './core/stats';
import type { AnalysisResult, Band, LngLat, Material, Mixture, Scene } from './core/types';
import { nameMaterials } from './core/unmix';
import { SIZES } from './core/unusual';
import { lower as midSentence } from './core/views';
import { revealLayer } from './layers';
import { oneInstead } from './raster';
import { spectraNow } from './models';
import * as s from './state';
import { runJob } from './worker/client';

/** The methods that compare whole sets of bands: Find unusual, Find material and Unmix. */

const NOTHING = 'There is no picture left to work on. Cloud or the outline of your study area covers all of it.';

/** Side of a pixel in metres, on average over both directions. */
export const pixelSide = (scene: Pick<Scene, 'grid'>): number => {
  const { x, y } = pixelSizeM(scene.grid);
  return Math.sqrt(x * y);
};

/** A number of pixels as a length on the ground. */
export const sayPixels = (n: number, scene: Pick<Scene, 'grid'>): string => sayKm(Number((n * pixelSide(scene)).toPrecision(2)) / 1000);

function needsPixels(hide: Uint8Array | null): void {
  if (hide?.every((v) => v)) throw new PlainError(NOTHING);
}

// ---------- Find unusual ----------

export function runUnusual(): Promise<void> {
  const scene = s.scene.value!;
  const against = s.oddAgainst.value;
  return whileBusy('Looking for what is unusual', async (signal, report) => {
    const one = await oneInstead('unusual', signal, report);
    const bands = analysisBands(scene);
    const grid = one?.grid ?? scene.grid;
    const { width, height } = grid;
    const hide = one ? one.hide : hideMask(scene);
    needsPixels(hide);
    const sizes = against === 'image' ? [1] : s.oddSize.value === null ? SIZES : [s.oddSize.value];
    const ring = s.oddRing.value;
    const r = await runJob('unusual', { bands: one ? [one.values] : bands.map((b) => b.data), hide, sizes: against === 'image' ? null : sizes, ring, width, height }, report, signal);
    const [middle, high, top] = percentiles(r.values, [0.5, 0.997, 1], null, 300_000);
    if (!(top > 0)) throw new PlainError(against === 'ground' ? 'Too little of the picture is left to compare places with the ground around them. Compare them with the whole image instead, or look less far around.' : NOTHING);
    showResult({
      method: 'unusual',
      title: against === 'ground' ? 'Unlike the ground around it' : 'Unlike the rest of the image',
      technical: against === 'ground' ? 'Local RX anomaly detection' : 'Global RX anomaly detection',
      raster: one ? { name: one.name } : undefined,
      credit: one?.credit,
      grid,
      kind: 'score',
      values: r.values,
      range: [middle, Math.max(high, 1.2)],
      ramp: RAMPS.magma.stops,
      lowLabel: 'Ordinary',
      highLabel: 'Unusual',
      odd: { against, bands: one ? [] : bands.map((b) => b.key), sizes, best: r.best, ring, one: one ? { label: one.name, data: one.values } : undefined },
      meaning: [
        against === 'ground'
          ? `Each place is compared with the ground around it, out to about ${sayPixels(ring, { grid })}, by its ${one ? `value of ${midSentence(one.name)}. Very high and very low values stand out alike` : 'mix of colours. Something can stand out without being very bright or dark in any one band'}.`
          : `Each pixel is compared with the usual ground of the whole image, by its ${one ? `value of ${midSentence(one.name)}` : 'mix of colours'}. What is rare in the image scores high, wherever it lies.`,
        `Only one ${sizes.length > 1 ? 'place in a hundred of the same size' : 'pixel in a hundred'} scores above 1. The strongest here reaches ${top.toFixed(1)}.`,
      ],
      checks: [
        'Every image has a most unusual place, so this always finds something. It can be a lone tree, a parked lorry, a pond or a fault in the picture.',
        'It says that a place differs, and not why. Look at each one in natural colour, and then on another date.',
        ...(scene.cloud ? ['Thin cloud and the edges of shadows that the cloud map missed are unusual too.'] : []),
      ],
      settings: { compared_with: against === 'ground' ? 'surroundings' : 'whole image', ...(against === 'ground' ? { sizes_in_pixels: sizes.join(', '), ring_in_pixels: ring } : {}), ...(one ? { raster: one.name } : { bands: bands.map((b) => b.key) }) },
      figures: { one_stands_for: Object.fromEntries(sizes.map((n, i) => [`${n} px`, Number(r.marks[i].toFixed(3))])), strongest: Number(top.toFixed(3)) },
    });
  });
}

// ---------- Find material ----------

/** Fewer clicks leave too much to the chance of one pixel. In tests, more than this brought little. */
export const GOOD_CLICKS = 5;

/** The clicks on a material, on the map and on the chart. It stays apart from the greens and browns of the ground. */
export const MATERIAL_COLOUR = '#a02a7a';

export interface MaterialReading {
  id: number;
  at: LngLat;
  /** What it reflects in each band, or null where nothing can be read. */
  values: number[] | null;
}

/** The user's clicks on the material that lie in the open image, with what each reflects. */
export const materialReadings = computed((): { bands: Band[]; list: MaterialReading[] } => {
  const scene = s.scene.value;
  if (!scene) return { bands: [], list: [] };
  const bands = analysisBands(scene);
  const cloud = cloudMask(scene);
  const { width, height } = scene.grid;
  const list = s.materialPlaces.value.flatMap(({ id, at }) => {
    const p = lngLatToPixel(scene.grid, at);
    return p ? [{ id, at, values: readClick(bands.map((b) => b.data), (i) => cloud?.[i] === 1, width, height, p, s.materialWide.value) }] : [];
  });
  return { bands, list };
});

/** Places from before each change, so that a click can be taken back. */
const history: s.MaterialPlace[][] = [];
/** Goes up with every change, so that the page knows whether there is something to take back. */
export const canUndoPlace = computed(() => s.materialPlaces.value !== null && history.length > 0);

export function changePlaces(next: s.MaterialPlace[]): void {
  history.push(s.materialPlaces.peek());
  if (history.length > 100) history.shift();
  s.materialPlaces.value = next;
}

export function undoPlace(): void {
  const before = history.pop();
  if (before) s.materialPlaces.value = [...before];
}

export function removePlace(id: number): void {
  changePlaces(s.materialPlaces.value.filter((x) => x.id !== id));
  sayOnMap(`${REMOVED} example of the material`);
}

export function addMaterialAt(at: LngLat): void {
  const scene = s.scene.value;
  if (!scene) return;
  const p = lngLatToPixel(scene.grid, at);
  if (!p) return sayOnMap('That is outside your image');
  const i = p.row * scene.grid.width + p.col;
  if (cloudMask(scene)?.[i]) return sayOnMap('That spot is hidden by cloud');
  if (!analysisBands(scene).every((b) => Number.isFinite(b.data[i]))) return sayOnMap('There is no data at that spot');
  changePlaces([...s.materialPlaces.value, { id: s.newId(), at }]);
}

/** True while Find material still waits for its first click. The map then takes one without a button being pressed. */
export const awaitingMaterial = computed((): boolean => s.step.value === 'analyse' && s.openMethod.value === 'material' && s.methodFace.value === 'explain' && s.mapMode.value === 'none' && s.materialFrom.value === 'clicks' && materialReadings.value.list.length === 0);

/** Takes over places that the user read in Look. */
export function takeSpots(ids: number[]): void {
  changePlaces([...s.materialPlaces.value, ...s.spotReadings.value.filter((x) => ids.includes(x.id)).map((x) => ({ id: s.newId(), at: x.at }))]);
}

/** Below this, the ground without any of the material scores almost as high as pixels with some. */
const FAINT = 3;

export function runMaterial(): Promise<void> {
  const scene = s.scene.value!;
  const by = s.materialBy.value;
  const { bands, list } = materialReadings.value;
  const read = list.filter((x): x is MaterialReading & { values: number[] } => x.values !== null);
  const file = s.materialFrom.value === 'file' ? s.spectra.value : null;
  const known = file && spectraNow(bands, file.picked);
  const name = s.materialName.value.trim() || (known?.materials[0]?.name ?? '');
  const like = file ? 'the spectrum in your file' : 'your clicks';
  return whileBusy('Looking for the material', async (signal, report) => {
    if (known?.problem) throw new PlainError(known.problem);
    if (!known && !read.length) throw new PlainError('None of your clicks can be read in this image. Click on the material again.');
    const hide = hideMask(scene);
    needsPixels(hide);
    const target = known ? known.materials[0].values : averageOf(read.map((x) => x.values));
    const r = await runJob('material', { bands: bands.map((b) => b.data), hide, clicks: known ? [] : read, target, by }, report, signal);
    const wander = 1 / r.strength;
    const odd = r.odd.map((id) => list.findIndex((x) => x.id === id) + 1);
    const it = name ? name.toLowerCase() : 'the material';
    const faint = r.strength < FAINT;
    showResult({
      method: 'material',
      title: name ? `Find ${name.toLowerCase()}` : 'Like your clicks',
      technical: by === 'amount' ? 'Matched filter' : 'Adaptive cosine estimator (ACE)',
      grid: scene.grid,
      kind: 'score',
      values: r.values,
      range: [0, 1],
      ramp: RAMPS.viridis.stops,
      lowLabel: by === 'amount' ? 'None of it' : 'No match',
      highLabel: by === 'amount' ? `Like your ${file ? 'spectrum' : 'clicks'}` : 'A close match',
      meaning:
        by === 'amount'
          ? [
              `1 means just like ${like}, and 0 means the usual ground of this image. In between, the score is roughly the share of the pixel that ${it} fills, so 0.3 is about a third.`,
              `Ground without any of it still scores up to about ${wander.toFixed(2)} either way by chance${wander < 0.2 ? ', so even small amounts can show' : ''}.`,
            ]
          : [`1 means that a pixel differs from the usual ground in the same way as ${like}, however faintly, and 0 that it differs in another way. It says how closely a place matches, and not how much of ${it} there is.`],
      warning: odd.length
        ? `Click ${odd.join(' and ')} ${odd.length === 1 ? 'looks' : 'look'} quite unlike the others. If it was a slip, take it out and run this again.`
        : faint && by === 'amount'
          ? `What you ${file ? 'opened' : 'clicked'} is close to the usual ground of this image, so these scores are rough. Look only at the highest ones, or try more bands or another season.`
          : undefined,
      checks: [
        'Something else that reflects the same light scores just as high. Check a few of the strongest places in natural colour.',
        'Dark materials are easily mistaken for shadow, and pale ones for dry soil.',
        file
          ? 'The spectrum was not measured in this image. In other light, or on damper ground, the same material reflects differently, so check a place where you know that it lies.'
          : `It goes by ${read.length === 1 ? 'one click' : `${read.length} clicks`}. ${read.length < GOOD_CLICKS ? `About ${GOOD_CLICKS}, on different patches, make it steadier.` : 'Clicks on different patches count for more than several on one.'}`,
      ],
      settings: { material: name || 'your clicks', scored_by: by === 'amount' ? 'matched filter' : 'adaptive cosine estimator', ...(file ? { spectrum_from: file.name } : { clicks: read.length, pixels_per_click: s.materialWide.value ? 9 : 1 }), bands: bands.map((b) => b.key) },
      taught: file ? undefined : read.map((x) => x.at),
      figures: { bands: bands.map((b) => b.key), [file ? 'spectrum' : 'average_of_clicks']: target, stands_out_by: Number(r.strength.toFixed(3)) },
    });
  });
}

// ---------- Unmix ----------

/** More cannot be told apart, and seldom help. Three to seven is what specialists use. */
export const MOST_MATERIALS = 6;
export const mostMaterials = (scene: Scene): number => Math.min(MOST_MATERIALS, analysisBands(scene).length);
/** How many will be looked for, which is never more than the bands can tell apart. */
export const materialsWanted = (scene: Scene): number => Math.min(s.mixCount.value, mostMaterials(scene));

/** The classes of Teach that can serve as pure materials: those with at least one example that can be read here. */
export function classesToUnmix(scene: Scene): { name: string; color: string; values: number[] }[] {
  const bands = analysisBands(scene).map((b) => b.data);
  const cloud = cloudMask(scene);
  const { width, height } = scene.grid;
  const inside = examplesInside(scene);
  return s.teachClasses.value.flatMap((c) => {
    const read = (inside.get(c.id) ?? []).flatMap((p) => readClick(bands, (i) => cloud?.[i] === 1, width, height, p, true) ?? []);
    const each = Array.from({ length: read.length / bands.length }, (_, i) => read.slice(i * bands.length, (i + 1) * bands.length));
    return each.length ? [{ name: c.name, color: c.color, values: averageOf(each) }] : [];
  });
}

export function runUnmix(): Promise<void> {
  const scene = s.scene.value!;
  const from = s.mixFrom.value;
  return whileBusy('Taking the pixels apart', async (signal, report) => {
    const bands = analysisBands(scene);
    const hide = hideMask(scene);
    needsPixels(hide);
    const known = from === 'file' ? spectraNow(bands)! : null;
    if (known?.problem) throw new PlainError(known.problem);
    const guessed = known && nameMaterials(known.materials.map((m) => m.values), bands, scene.units);
    const taught = (known ? known.materials.map((m, i) => ({ ...m, color: guessed![i].color })) : from === 'examples' ? classesToUnmix(scene) : null)?.slice(0, mostMaterials(scene));
    const r = await runJob('unmix', { bands: bands.map((b) => b.data), hide, width: scene.grid.width, pure: taught ? taught.map((c) => c.values) : materialsWanted(scene) }, report, signal);
    const named = taught ?? nameMaterials(r.pure, bands, scene.units);
    const materials = r.pure.map((values, i): Material => ({ name: named[i].name, color: named[i].color, usual: named[i].color, values, share: meanOf(r.shares[i]) }));
    const order = taught ? materials.map((_, i) => i) : materials.map((_, i) => i).sort((a, b) => (named[a] as { order: number }).order - (named[b] as { order: number }).order);
    const mixture: Mixture = { bands: bands.map((b) => b.key), materials: order.map((i) => materials[i]), shares: order.map((i) => r.shares[i]), misfit: r.misfit, from, shown: 'mix' };
    showResult(
      partOf({
        method: 'unmix',
        title: '',
        technical: 'Linear spectral unmixing',
        grid: scene.grid,
        kind: 'colour',
        mixture,
        meaning: [],
        checks: [],
        settings: { materials: materials.length, pure_ground: from === 'image' ? 'found in the image' : from === 'file' ? `spectra from ${s.spectra.value!.name}` : 'examples in Teach', bands: mixture.bands },
      }),
    );
  });
}

function meanOf(v: Float32Array): number {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < v.length; i++) {
    if (v[i] !== v[i]) continue;
    sum += v[i];
    n++;
  }
  return n ? sum / n : 0;
}

const bare = (name: string): string => name.replace(/\?$/, '');
const lower = (t: string): string => t.charAt(0).toLowerCase() + t.slice(1);

/** From nearly white, through a colour, to a dark shade of it. */
export function rampTo(color: string): string[] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  const blend = (to: [number, number, number], t: number): string => `#${[r, g, b].map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
  return [blend([250, 249, 244], 0.94), blend([250, 249, 244], 0.5), color, blend([12, 20, 22], 0.5)];
}

/** The result of an unmixing as the material, the blend or the misfit that is chosen in it. */
function partOf(r: AnalysisResult): AnalysisResult {
  const m = r.mixture!;
  const base = { ...r, figures: figuresOf(m), settings: { ...r.settings, shown: typeof m.shown === 'number' ? m.materials[m.shown - 1].name : m.shown } };
  const checks = [
    'The shares are only as good as the pure materials. If one of them is itself a mixture, everything made of it is off.',
    'Something that is not on the list is shared out among those that are. Show the misfit to see where that happened.',
  ];
  if (m.shown === 'mix') {
    const dark = darkOf(m);
    return {
      ...base,
      kind: 'colour',
      values: undefined,
      title: 'What each pixel is made of',
      checks,
      meaning: ['Each pixel has the colours of its materials, blended by how much of it each one fills.', ...(dark ? [`Shade darkens every band, so shaded ground and the gaps between trees count as ${lower(bare(dark.name))}. There is less of it than the figure says.`] : [])],
    };
  }
  if (m.shown === 'misfit') {
    const [lo, hi] = percentiles(m.misfit, [0, 0.99]);
    return { ...base, kind: 'score', values: m.misfit, range: [lo, hi], ramp: RAMPS.magma.stops, lowLabel: 'Explained well', highLabel: 'Something else here', title: 'What the materials do not explain', checks, meaning: ['Bright places are not a mixture of the materials on the list. Something else lies there, and its shares cannot be trusted.'] };
  }
  const one = m.materials[m.shown - 1];
  return {
    ...base,
    kind: 'score',
    values: m.shares[m.shown - 1],
    range: [0, 1],
    ramp: rampTo(one.color),
    lowLabel: 'None',
    highLabel: 'All of it',
    title: `Share of ${lower(bare(one.name))}`,
    checks,
    meaning: [`0.4 means that it fills about 40% of the pixel. Over the whole image it comes to ${sayShare(one.share)}.`, ...(one === darkOf(m) ? ['Shade darkens every band, so shaded ground and the gaps between trees count as this too.'] : [])],
  };
}

/** The material that shade will be taken for: the darkest, if it is much darker than the others. */
function darkOf(m: Mixture): Material | null {
  const light = m.materials.map((x) => x.values.reduce((a, b) => a + b, 0));
  const least = Math.min(...light);
  return least < Math.max(...light) / 3 ? m.materials[light.indexOf(least)] : null;
}

const figuresOf = (m: Mixture) => ({ materials: m.materials.map((x) => ({ name: x.name, share: Number(x.share.toFixed(4)), values: Object.fromEntries(m.bands.map((b, i) => [b, Number(x.values[i].toPrecision(5))])) })), average_misfit: Number(meanOf(m.misfit).toPrecision(4)) });

const change = (id: number, next: Partial<Mixture>): void => {
  const l = s.results.peek().find((x) => x.id === id);
  if (l?.result.mixture) s.changeLayer(id, { result: partOf({ ...l.result, mixture: { ...l.result.mixture, ...next } }) });
};

/** Puts another part of the same unmixing on the map. Nothing is worked out again. */
export function showPart(shown: Mixture['shown']): void {
  batch(() => {
    change(s.layerId.value!, { shown });
    s.topShare.value = 1;
    s.spots.value = [];
    revealLayer(s.layerId.value!);
  });
}

export function changeMaterial(index: number, next: Partial<Pick<Material, 'name' | 'color'>>): void {
  const m = s.result.value?.mixture;
  if (m) change(s.layerId.value!, { materials: m.materials.map((x, i) => (i === index ? { ...x, ...next } : x)) });
}
