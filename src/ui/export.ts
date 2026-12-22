import { converter, gridBox, pixelSizeM } from '../core/geo';
import { sayArea, sayKm, sayShare, sayWhen } from '../core/describe';
import { writeGeoTiff } from '../core/geotiffWrite';
import { formulaOf } from '../core/indices';
import { measureById } from '../core/measures';
import { stopsFor } from '../core/ramps';
import { layerRange, layerStops, limits, renderResult, renderView, SPOTLIGHT, USUAL_CUT } from '../core/render';
import { outlines } from '../core/shapes';
import type { LngLat, Scene } from '../core/types';
import { isLayer, layerKey, PAIRS, type View } from '../core/views';
import * as s from '../state';
import { sayValue, unitOf } from './LayerControls';

const VERSION = '0.1.0';

export function saveFile(name: string, data: Blob): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data);
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}

/** The date, or the first and last dates of a mosaic. */
function period(scene: Scene | null): string {
  return scene?.mosaic ? `${scene.mosaic.from} to ${scene.mosaic.to}` : (scene?.date ?? '');
}

/** The start of every file name: the place, what the file shows, and when. */
export function fileStem(what = s.result.value?.title ?? s.view.value?.name ?? 'image'): string {
  const place = s.hideLocation.value ? '' : s.placeName.value.split(',')[0];
  return ['findspot', place, what, period(s.scene.value)]
    .join('-')
    .toLowerCase()
    .replace(/\.tiff?\b/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function layer(width: number, height: number, rgba: Uint8ClampedArray<ArrayBuffer>): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  c.getContext('2d')!.putImageData(new ImageData(rgba, width, height), 0, 0);
  return c;
}

/** Which colour stands for which band, for a mix whose colours are not what the eye would see. */
function bandColours(scene: Scene, view: View): { colour: string; name: string }[] {
  if (view.id === 'natural' || view.looks || view.bands.length < 2) return [];
  const colours = view.pair ? PAIRS[view.pair].colours : ['#ff0000', '#00ff00', '#0000ff'];
  return view.bands.map((k, i) => ({ colour: colours[i], name: scene.bands.find((b) => b.key === k)!.label }));
}

/** The picture on the map and how it is coloured, so that someone else can make the same one. */
function viewFacts(scene: Scene, view: View) {
  const facts = { name: view.name, bands: view.measure ? measureById(view.measure).needs : view.bands, formula: view.measure && measureById(view.measure).formula, two_band_colours: view.pair && PAIRS[view.pair].name, brightness: s.brightness.value };
  if (!isLayer(view)) return { ...facts, clipped_at_each_end: view.looks ? undefined : s.clip.value };
  return { ...facts, ...layerFacts(layerKey(view), layerRange(scene, view, s.hideCloud.value)) };
}

function layerFacts(name: string, [low, high]: [number, number]) {
  const style = s.layerStyles.value[name];
  return { colour_ramp: style?.ramp ?? 'usual', reversed: style?.flip ?? false, colours_from: low, colours_to: high, clipped_at_each_end: style?.range ? undefined : (style?.cut ?? USUAL_CUT), values_outside: style?.hideOutside ? 'hidden' : 'end colours' };
}

/** A finished picture with title, key, scale bar and credit, ready for a report. */
export async function makePicture(): Promise<Blob> {
  await document.fonts.ready;
  const scene = s.scene.value!;
  const r = s.result.value;
  const g = scene.grid;
  const zoom = Math.max(1, Math.min(3, Math.round(1600 / g.width)));
  const W = g.width * zoom;
  const H = g.height * zoom;
  const u = Math.max(15, W / 62);
  const pad = u * 1.6;
  const view = s.view.value!;
  const colours = r ? [] : bandColours(scene, view);
  const keyWidth = (r ? r.kind !== 'colour' : isLayer(view) || colours.length > 0) ? Math.max(u * 18, W * 0.26) : 0;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W + pad * 2 + keyWidth);
  canvas.height = Math.round(H + pad * 2 + u * 7.4);
  const c = canvas.getContext('2d')!;
  const font = (size: number, weight = 400): void => void (c.font = `${weight} ${size}px "Figtree Variable", system-ui, sans-serif`);
  c.fillStyle = '#fff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = '#12282d';
  c.textBaseline = 'alphabetic';
  font(u * 1.9, 650);
  const place = s.hideLocation.value ? '' : s.placeName.value;
  const title = r ? r.title : view.name;
  c.fillText(fit(c, place ? `${title}, ${place}` : title, canvas.width - pad * 2), pad, pad + u * 1.6);
  c.fillStyle = '#55686d';
  font(u * 1.05);
  const pair = r?.method === 'compare' && s.second.value ? [s.second.value.scene, scene].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '')) : [scene];
  const dates = pair.map(sayWhen).join(pair.some((x) => x.mosaic) ? ' and ' : ' to ');
  c.fillText([dates, scene.sensorName, r ? r.technical : view.measure ? view.technical : null].filter(Boolean).join('  ·  '), pad, pad + u * 3.4);

  const top = pad + u * 4.6;
  c.imageSmoothingEnabled = false;
  c.fillStyle = '#eef2f1';
  c.fillRect(pad, top, W, H);
  c.drawImage(layer(g.width, g.height, renderView(scene, view, s.brightness.value, s.hideCloud.value, s.clip.value)), pad, top, W, H);
  if (r) {
    c.globalAlpha = s.resultOpacity.value;
    c.drawImage(layer(g.width, g.height, renderResult(r, { only: s.onlyClass.value, topShare: s.topShare.value, showUnreliable: s.showUnreliable.value, layer: s.styleOf(String(r.settings.score)) })), pad, top, W, H);
    c.globalAlpha = 1;
  }

  const x = pad + W + u * 1.6;
  let y = top + u;
  const room = keyWidth - u * 2;
  /** The colours from low to high, with the values at both ends. */
  const ramp = (stops: string[], from: string, to: string): void => {
    const grad = c.createLinearGradient(x, 0, x + room, 0);
    stops.forEach((h, i) => grad.addColorStop(i / (stops.length - 1), h));
    c.fillStyle = grad;
    c.fillRect(x, y - u, room, u * 1.2);
    c.fillStyle = '#12282d';
    font(u * 0.95);
    y = wrap(c, from, x, y + u * 1.8, room, u * 1.25);
    y = wrap(c, to, x, y + u * 0.4, room, u * 1.25);
  };
  if (!r && isLayer(view)) {
    const m = view.measure ? measureById(view.measure) : null;
    const unit = unitOf(scene, { band: view.bands[0], measure: m ?? undefined });
    const [lo, hi] = layerRange(scene, view, s.hideCloud.value);
    ramp(layerStops(view), `${sayValue(lo, unit)}${m?.low ? `: ${m.low}` : ''}`, `${sayValue(hi, unit)}${m?.high ? `: ${m.high}` : ''}`);
  }
  for (const k of colours) {
    c.fillStyle = k.colour;
    c.fillRect(x, y - u * 0.9, u * 1.3, u * 1.3);
    c.fillStyle = '#12282d';
    font(u * 1.05, 550);
    c.fillText(fit(c, k.name, room - u * 2), x + u * 2, y);
    y += u * 2.1;
  }
  if (r && keyWidth) {
    if (r.kind === 'classes') {
      for (const k of r.classes!) {
        c.fillStyle = k.color;
        c.fillRect(x, y - u * 0.9, u * 1.3, u * 1.3);
        c.strokeStyle = 'rgba(18,40,45,.25)';
        c.strokeRect(x, y - u * 0.9, u * 1.3, u * 1.3);
        c.fillStyle = '#12282d';
        font(u * 1.05, 550);
        c.fillText(fit(c, k.name, room - u * 2), x + u * 2, y);
        c.fillStyle = '#55686d';
        font(u * 0.9);
        c.fillText(`${sayShare(k.share)}, ${sayArea(k.areaM2)}`, x + u * 2, y + u * 1.2);
        y += u * 3.1;
      }
      if (r.unreliable && s.showUnreliable.value) {
        c.save();
        c.beginPath();
        c.rect(x, y - u * 0.9, u * 1.3, u * 1.3);
        c.clip();
        c.fillStyle = '#4a5458';
        c.fillRect(x, y - u * 0.9, u * 1.3, u * 1.3);
        c.strokeStyle = '#fff';
        c.lineWidth = u * 0.22;
        for (let d = -2; d < 4; d++) {
          c.beginPath();
          c.moveTo(x + d * u * 0.5, y + u * 0.5);
          c.lineTo(x + d * u * 0.5 + u * 1.5, y - u);
          c.stroke();
        }
        c.restore();
        c.fillStyle = '#12282d';
        font(u * 1.05, 550);
        c.fillText('Unreliable', x + u * 2, y);
      }
    } else if (r.shapes) {
      c.fillStyle = SPOTLIGHT;
      c.fillRect(x, y - u, u * 1.3, u * 1.2);
      c.fillStyle = '#12282d';
      font(u * 1.05, 550);
      wrap(c, r.highLabel!, x, y + u * 1.8, room, u * 1.35);
    } else {
      const score = String(r.settings.score);
      if (s.topShare.value < 1) {
        c.fillStyle = SPOTLIGHT;
        c.fillRect(x, y - u, u * 1.3, u * 1.2);
        c.fillStyle = '#12282d';
        font(u * 0.95);
        wrap(c, `The strongest ${Math.max(1, Math.round(s.topShare.value * 100))}%: ${r.highLabel}`, x, y + u * 1.8, room, u * 1.25);
      } else {
        const style = s.styleOf(score);
        const unit = unitOf(scene, { measure: { id: score } });
        const [lo, hi] = style ? limits(r.values!, style) : r.range!;
        ramp(stopsFor(r.ramp!, style), `${sayValue(lo, unit)}: ${r.lowLabel}`, `${sayValue(hi, unit)}: ${r.highLabel}`);
      }
    }
  }

  // Scale bar in a round number of kilometres or metres.
  const metresPerPx = pixelSizeM(g).x / zoom;
  const target = metresPerPx * W * 0.22;
  const p = 10 ** Math.floor(Math.log10(target));
  const len = [5, 2, 1].map((k) => k * p).find((v) => v <= target) ?? p;
  const base = top + H + u * 1.5;
  c.fillStyle = '#12282d';
  c.fillRect(pad, base, len / metresPerPx, u * 0.28);
  font(u * 0.95, 550);
  c.fillText(sayKm(len / 1000), pad + len / metresPerPx + u * 0.6, base + u * 0.45);
  c.fillStyle = '#55686d';
  font(u * 0.82);
  c.fillText(fit(c, [scene.credit, 'Made with Jtec Findspot. Results are leads to check on the ground.'].filter(Boolean).join('. '), canvas.width - pad * 2), pad, base + u * 2);
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('The picture could not be made.'))), 'image/png'));
}

function fit(c: CanvasRenderingContext2D, text: string, room: number): string {
  if (c.measureText(text).width <= room) return text;
  let t = text;
  while (t.length > 1 && c.measureText(`${t}…`).width > room) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

function wrap(c: CanvasRenderingContext2D, text: string, x: number, y: number, room: number, line: number): number {
  let row = '';
  for (const word of text.split(' ')) {
    const next = row ? `${row} ${word}` : word;
    if (c.measureText(next).width > room && row) {
      c.fillText(row, x, y);
      y += line;
      row = word;
    } else row = next;
  }
  c.fillText(row, x, y);
  return y + line;
}

export async function makeGeoTiff(): Promise<Blob> {
  const r = s.result.value!;
  // Shapes are saved as their numbers, which match the numbers in the outlines file.
  const data = r.shapes ? Float32Array.from(r.shapes.ids, (l) => (r.shapes!.match[l] > 0 || (r.shapes!.form === 'any' && l > 0) ? l : NaN)) : r.kind === 'classes' ? r.labels! : r.kind === 'score' ? r.values! : r.rgb![0];
  const key = r.classes?.map((c) => `${c.value} = ${c.name}`).join('; ');
  const bytes = await writeGeoTiff({
    grid: r.grid,
    data,
    colours: r.kind === 'classes' ? new Map(r.classes!.map((c) => [c.value, c.color])) : undefined,
    description: `${r.title} (${r.technical}). ${key ?? ''} Image: ${s.scene.value!.sensorName} ${period(s.scene.value)}. Made with Jtec Findspot ${VERSION}.`,
  });
  return new Blob([bytes], { type: 'image/tiff' });
}

/** Every band of the open picture, for work in other programs. The names let Findspot recognise the bands if it is opened again. */
export async function makeBandsFile(): Promise<Blob> {
  const scene = s.scene.value!;
  const bands = scene.bands.filter((b) => b.key !== 'shade');
  const short: Partial<Record<string, string>> = { swir1: ' (SWIR 1)', swir2: ' (SWIR 2)' };
  const units = { reflectance: 'Surface reflectance, 0 to 1', raw: 'Raw brightness', decibels: 'Decibels', metres: 'Metres' }[scene.units];
  const hide = s.hideCloud.value ? scene.cloud : null;
  const bytes = await writeGeoTiff({
    grid: scene.grid,
    data: bands.map((b) => (hide ? b.data.map((v, i) => (hide[i] ? NaN : v)) : b.data)),
    names: bands.map((b) => b.label + (short[b.key] ?? '')),
    description: `${scene.title}, ${sayWhen(scene)}. ${units}. ${scene.credit}. Made with Jtec Findspot ${VERSION}.`,
  });
  return new Blob([bytes], { type: 'image/tiff' });
}

/** About 10 km: enough to say which region, not which site. */
const blur = (v: number): number => Math.round(v * 10) / 10;

export function placesFile(): Blob {
  const hide = s.hideLocation.value;
  const at = (p: LngLat): LngLat => (hide ? [blur(p[0]), blur(p[1])] : [Number(p[0].toFixed(6)), Number(p[1].toFixed(6))]);
  const features = [
    ...s.spots.value.map((p) => ({
      type: 'Feature',
      properties: { name: `Place ${p.id}`, kind: 'suggested by Findspot', area_m2: Math.round(p.areaM2), score: Number(p.score.toFixed(4)) },
      geometry: { type: 'Point', coordinates: at(p.lngLat) },
    })),
    ...s.pins.value.map((p, i) => ({
      type: 'Feature',
      properties: { name: `Pin ${String.fromCharCode(65 + (i % 26))}`, kind: 'marked by you', note: p.note },
      geometry: { type: 'Point', coordinates: at(p.at) },
    })),
  ];
  return new Blob([JSON.stringify({ type: 'FeatureCollection', features }, null, 2)], { type: 'application/geo+json' });
}

/** The shapes on the map as outlines with their measurements. */
export function shapesFile(): Blob {
  const { grid, shapes } = s.result.value!;
  const { ids, list, form, match } = shapes!;
  const { toLngLat } = converter(grid.proj);
  const metres = (v: number | undefined): number | null => (v === undefined ? null : Math.round(v * 10) / 10);
  const features = [...outlines(ids, grid.width, (n) => form === 'any' || match[n] > 0)].map(([n, rings]) => {
    const x = list[n - 1];
    return {
      type: 'Feature',
      properties: { shape: n, area_m2: metres(x?.areaM2), area_with_holes_m2: metres(x?.enclosedM2), length_m: metres(x?.length), width_m: metres(x?.width), ...(form === 'any' ? {} : { form, match: Number(match[n].toFixed(3)) }) },
      geometry: {
        type: 'Polygon',
        // GeoJSON wants the outside to run anticlockwise and every ring to end where it began.
        coordinates: rings.map((ring) => [...ring, ring[0]].reverse().map(([col, row]) => toLngLat(grid.left + col * grid.resX, grid.top - row * grid.resY).map((v) => Number(v.toFixed(7))))),
      },
    };
  });
  return new Blob([JSON.stringify({ type: 'FeatureCollection', features })], { type: 'application/geo+json' });
}

/** Everything needed to repeat the work or cite it. */
export function recipe(): Blob {
  const scene = s.scene.value!;
  const r = s.result.value;
  const hide = s.hideLocation.value;
  const box = gridBox(scene.grid).map((v) => (hide ? blur(v) : Number(v.toFixed(6))));
  const facts = (x: Scene) => ({ date: x.date, sensor: x.sensorName, sources: hide ? ['hidden to protect the location'] : x.sources, credit: x.credit, mosaic: x.mosaic && { from: x.mosaic.from, to: x.mosaic.to, dates: x.mosaic.dates, combined_by: x.mosaic.blend, settings: x.mosaic.settings, share_dropped_as_missed_cloud: Number(x.mosaic.missed.toFixed(4)) } });
  const classes = s.teachClasses.value;
  const text = {
    made_with: `Jtec Findspot ${VERSION}`,
    made_on: new Date().toISOString(),
    location: hide ? 'rounded to about 10 km' : 'exact',
    place: hide ? null : s.placeName.value || null,
    area_west_south_east_north: box,
    image: { ...facts(scene), units: scene.units, bands: scene.bands.map((b) => b.key), pixel_size: [scene.grid.resX, scene.grid.resY], projection: scene.grid.epsg ? `EPSG:${scene.grid.epsg}` : scene.grid.proj, cloud_hidden: Boolean(scene.cloud) && s.hideCloud.value },
    view: viewFacts(scene, s.view.value!),
    second_image: r?.method === 'compare' && s.second.value ? facts(s.second.value.scene) : undefined,
    result: r
      ? {
          method: r.method,
          technical_name: r.technical,
          settings: r.settings,
          formula: r.settings.score && r.settings.score !== 'pca' ? measureById(String(r.settings.score)).formula : undefined,
          colours: r.kind === 'score' ? layerFacts(formulaOf(String(r.settings.score)), s.styleOf(String(r.settings.score)) ? limits(r.values!, s.styleOf(String(r.settings.score))) : r.range!) : undefined,
          classes: r.classes?.map((c) => ({ value: c.value, name: c.name, color: c.color, share: Number(c.share.toFixed(4)), area_m2: Math.round(c.areaM2) })),
          unreliable_share: r.unreliableShare,
          figures: hide && r.method === 'compare' ? { ...r.figures, earlier: undefined, later: undefined } : r.figures,
          notes: [...r.meaning, ...(r.warning ? [r.warning] : []), ...r.checks],
        }
      : null,
    examples:
      r?.method === 'teach' && !hide
        ? s.examples.value.map((e) => ({ class: classes.find((c) => c.id === e.classId)?.name, lng: Number(e.at[0].toFixed(6)), lat: Number(e.at[1].toFixed(6)) }))
        : undefined,
  };
  return new Blob([JSON.stringify(text, null, 2)], { type: 'application/json' });
}
