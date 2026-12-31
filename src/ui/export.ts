import { wantedInside } from '../alike';
import { boxesOverlap, converter, gridBox, lngLatToPixel, pixelSizeM } from '../core/geo';
import { sayArea, sayKm, sayShare, sayWhen } from '../core/describe';
import { writeGeoTiff } from '../core/geotiffWrite';
import { citationsFor } from '../core/library';
import { measureById } from '../core/measures';
import { writeModel, writeTraining, type TaughtModel } from '../core/model';
import { stopsFor } from '../core/ramps';
import { layerRange, layerStops, limits, renderResult, renderView, SPOTLIGHT, USUAL_CUT } from '../core/render';
import { toPolygons } from '../core/outline';
import { ownTags } from '../core/ownFile';
import { outlines } from '../core/shapes';
import { writeSpectra } from '../core/spectra';
import { mapPixel, sayResampled } from '../core/resample';
import { capital } from '../sources/local';
import type { AnalysisResult, Grid, LngLat, Scene } from '../core/types';
import { sayContents, type Shape } from '../core/vectors';
import { cornersOf, dashes, EDGE, edgeOf, FIELDS_AFAR, fillOf, kindsIn, LABEL, labelsOf, type VectorStyle } from '../core/vectorStyle';
import { isLayer, layerKey, PAIRS, type View } from '../core/views';
import { blending } from '../core/blend';
import { LIGHTS } from '../core/hillshade';
import { SLOPE_COLOURS } from '../core/slope';
import { LEAST_TALL, TREE_COLOURS } from '../core/trees';
import { inSight, layerName, nameOf, sayBlend } from '../layers';
import { canvasGrid, isReady, newPixels, placeOn, sayMadeInto, sayPixels, seenLand, seenResult, seenTrees, viewPainting } from '../pixels';
import { liftOf, reliefNow, reliefPainting, steepestOf } from '../relief';
import { HEIGHTS_CREDIT } from '../sources/heights';
import { citeFields, FIELDS_CREDIT } from '../sources/fields';
import { citeTrees, TREES_CREDIT } from '../sources/trees';
import { accuracyFacts, outcome } from '../matrix';
import { modelOf } from '../models';
import * as s from '../state';
import { tallestOf, treesNow, treesPainting } from '../trees';
import { sayValue, unitOf } from './LayerControls';

const VERSION = '0.1.0';

export const CSV = 'text/csv;charset=utf-8';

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
export function fileStem(what = (s.layer.value && layerName(s.layer.value)) ?? s.view.value?.name ?? 'image'): string {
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

/** The formula of a score and whom to cite for it. */
function formulaFacts(score?: string) {
  if (!score) return {};
  const m = measureById(score);
  return { formula: m.formula, formula_from: m.papers.length ? citationsFor(m) : undefined };
}

/** The picture on the map and how it is coloured, so that someone else can make the same one. */
function viewFacts(scene: Scene, view: View) {
  const facts = { name: view.name, bands: view.measure ? measureById(view.measure).needs : view.bands, ...formulaFacts(view.measure), two_band_colours: view.pair && PAIRS[view.pair].name, brightness: s.brightness.value };
  if (!isLayer(view)) return { ...facts, clipped_at_each_end: view.looks ? undefined : s.clip.value };
  return { ...facts, ...layerFacts(layerKey(view), layerRange(scene, view, s.hideCloud.value)) };
}

function layerFacts(name: string, [low, high]: [number, number]) {
  const style = s.layerStyles.value[name];
  return { colour_ramp: style?.ramp ?? 'usual', reversed: style?.flip ?? false, colours_from: low, colours_to: high, clipped_at_each_end: style?.range ? undefined : (style?.cut ?? USUAL_CUT), values_outside: style?.hideOutside ? 'hidden' : 'end colours' };
}

/**
 * Whether a layer belongs in the saved picture. What Find alike found are places, and its layer of scores would hide
 * them, so that one joins in only while it is on the map.
 */
const joinsIn = (l: s.Layer): boolean => l.shown && (s.isResult(l) ? l.result.method !== 'alike' || s.onMap.value.includes(l.id) : isReady(l));

/** The pixels of a layer and how to paint them. Null while the heights that relief needs are missing. */
function paintLayer(l: s.Layer, noShade: boolean): { grid: Grid; paint: () => Uint8ClampedArray<ArrayBuffer> } | null {
  if (l.kind === 'picture') return viewPainting(l, 'main');
  if (l.kind === 'result') {
    const r = seenResult(l);
    return { grid: r.grid, paint: () => renderResult(r, { like: l.result, only: l.onlyClass, topShare: l.topShare, showUnreliable: l.showUnreliable, showPlain: l.showPlain, layer: s.styleOf(l), noShade }) };
  }
  if (l.kind === 'trees') {
    const canopy = seenTrees(l);
    return canopy && { grid: canopy.grid, paint: treesPainting(l, canopy).paint };
  }
  const land = seenLand(l);
  return land && { grid: land.grid, paint: reliefPainting(l, land).paint };
}

/** The picture with everything on it, blended as on the map. */
function blended(scene: Scene, all: s.Layer[]): HTMLCanvasElement {
  const pieces = all.map((l, i) => ({ l, piece: paintLayer(l, all.slice(i + 1).some(s.isResult)) }));
  const canvas = canvasGrid(scene.grid, pieces.flatMap(({ piece }) => piece?.grid ?? []));
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const c = out.getContext('2d')!;
  c.imageSmoothingEnabled = false;
  const lay = (grid: Grid, pixels: Uint8ClampedArray<ArrayBuffer>): void => c.drawImage(layer(grid.width, grid.height, pixels), ...placeOn(canvas, grid));
  lay(scene.grid, renderView(scene, s.view.value!, s.brightness.value, s.hideCloud.value, s.clip.value));
  for (const { l, piece } of pieces.reverse()) {
    if (!piece) continue;
    c.globalAlpha = l.opacity;
    c.globalCompositeOperation = blending(l.blend).draw;
    lay(piece.grid, piece.paint());
  }
  return out;
}

const sayLight = (l: s.ReliefLayer): string => (l.light === 'several' ? 'light from several sides' : `light from the ${LIGHTS.find((x) => x.light === l.light)!.name.toLowerCase()}`);

/** The pixels that the user gave a layer. */
function resampledFacts(l: s.Layer) {
  const p = newPixels(l);
  const metres = (g: Grid): number => Number(mapPixel(g).x.toFixed(4));
  return p ? { method: p.method ?? 'none, as opened', from_pixels_of_m: metres(p.from), to_pixels_of_m: metres(p.to) } : undefined;
}

/** The hillshade, the slope map, the trees and the copies of the picture, for the recipe, and how every layer joins the ones below. */
function layerFactsFor(l: s.Layer) {
  const base = { layer: layerName(l), on_the_map: l.shown, blend: blending(l.blend).name, strength: l.opacity, resampled: resampledFacts(l) };
  if (l.kind === 'relief') {
    const shown = l.shows === 'slope' ? { colours: `${SLOPE_COLOURS[l.colours].name.toLowerCase()}, white where level`, darkest_from_degrees: steepestOf(l) } : { light: l.light === 'several' ? 'several sides' : `${l.light}°`, heights_multiplied_by: liftOf(l) };
    return { ...base, ...shown, heights_from: `${HEIGHTS_CREDIT.name}, ${HEIGHTS_CREDIT.url}`, metres_between_heights: reliefNow() ? Number(reliefNow()!.spacing.toFixed(1)) : undefined };
  }
  if (l.kind === 'trees') {
    const now = treesNow();
    return { ...base, colours: TREE_COLOURS[l.colours].name.toLowerCase(), nothing_shown_below_m: LEAST_TALL, darkest_from_m: tallestOf(l), heights_from: `${TREES_CREDIT.name}, ${TREES_CREDIT.url}`, credit: citeTrees(), metres_between_heights: now ? Number(pixelSizeM(now.grid).x.toFixed(1)) : undefined };
  }
  return l.kind === 'picture' ? { ...base, view: l.view.name, bands: l.view.measure ? undefined : l.view.bands, ...formulaFacts(l.view.measure), clipped_at_each_end: l.clip, brightness: l.brightness } : base;
}

/** The user's own layers that are switched on and reach into the image, the topmost first. */
const ownInPicture = (g: Grid): s.OwnLayer[] => s.ownLayers.value.filter((l) => l.shown && l.features.length > 0 && boxesOverlap(padded(l.box), gridBox(g))).reverse();
/** A single point has no width, and would overlap nothing. */
const padded = (b: s.OwnLayer['box']): s.OwnLayer['box'] => [b[0] - 1e-6, b[1] - 1e-6, b[2] + 1e-6, b[3] + 1e-6];

/** How large a pixel of the screen is in the picture, as a share of its unit. */
const SCREEN = 0.073;

/** Draws the user's own shapes as the map does. The place is where a position falls in the picture. */
function drawShapes(c: CanvasRenderingContext2D, shapes: Shape[], look: VectorStyle & Pick<s.OwnLayer, 'fields'>, place: (p: GeoJSON.Position) => [number, number], u: number): void {
  const px = u * SCREEN * (look.fields ? FIELDS_AFAR : 1);
  const edges = new Path2D();
  const dots: [number, number][] = [];
  const trace = (path: Path2D, list: GeoJSON.Position[]): void => list.forEach((p, i) => (i ? path.lineTo(...place(p)) : path.moveTo(...place(p))));
  c.save();
  for (const x of shapes) {
    if (x.type === 'Point') dots.push(place(x.coordinates));
    else if (x.type === 'MultiPoint') dots.push(...x.coordinates.map(place));
    else if (x.type === 'LineString') trace(edges, x.coordinates);
    else if (x.type === 'MultiLineString') x.coordinates.forEach((l) => trace(edges, l));
    else {
      const area = new Path2D();
      (x.type === 'MultiPolygon' ? x.coordinates.flat() : x.coordinates).forEach((r) => trace(area, r));
      c.globalAlpha = look.fillStrength;
      c.fillStyle = fillOf(look);
      c.fill(area, 'evenodd');
      edges.addPath(area);
    }
  }
  c.lineJoin = c.lineCap = 'round';
  if (look.width > 0) {
    c.setLineDash((dashes(look.stroke, look.width) ?? []).map((d) => d * px));
    c.globalAlpha = EDGE.lineStrength;
    c.lineWidth = (look.width + edgeOf(look)) * px;
    c.strokeStyle = EDGE.color;
    c.stroke(edges);
    c.globalAlpha = 1;
    c.lineWidth = look.width * px;
    c.strokeStyle = look.color;
    c.stroke(edges);
    c.setLineDash([]);
  }
  c.globalAlpha = 1;
  c.fillStyle = look.color;
  c.strokeStyle = EDGE.color;
  c.lineWidth = EDGE.mark * 2 * px;
  const r = (look.size / 2) * px;
  const corners = cornersOf(look.mark);
  for (const [x, y] of dots) {
    c.beginPath();
    if (corners) corners.forEach(([a, b], i) => (i ? c.lineTo(x + a * r, y + b * r) : c.moveTo(x + a * r, y + b * r)));
    else c.arc(x, y, r, 0, Math.PI * 2);
    c.closePath();
    // The edge lies around the mark, as on the map, so the half of it that falls inside is painted over.
    c.stroke();
    c.fill();
  }
  c.restore();
}

/** Writes the labels of the user's own layers inside a frame. One that would cover another is left out, as on the map. */
function drawLabels(c: CanvasRenderingContext2D, own: s.OwnLayer[], place: (p: GeoJSON.Position) => [number, number], u: number, frame: [number, number, number, number]): void {
  const px = u * SCREEN;
  const taken: (typeof frame)[] = [];
  const meet = (a: typeof frame, b: typeof frame): boolean => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const high = LABEL.size * px;
  c.save();
  c.font = `400 ${high}px "Figtree Variable", system-ui, sans-serif`;
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.lineWidth = LABEL.haloWidth * 2 * px;
  c.strokeStyle = LABEL.halo;
  c.fillStyle = LABEL.color;
  for (const l of own) {
    for (const { text, at, beside } of labelsOf(l)) {
      const [x, y] = place(at);
      const wide = c.measureText(text).width;
      const left = beside ? x + (l.size / 2) * px + 0.35 * high : x - wide / 2;
      const box: typeof frame = [left, y - high * 0.6, left + wide, y + high * 0.6];
      if (!meet(box, frame) || taken.some((b) => meet(box, b))) continue;
      taken.push(box);
      c.strokeText(text, left, y);
      c.fillText(text, left, y);
    }
  }
  c.restore();
}

/** Everyone whose data is in the picture. */
function creditsFor(scene: Scene, all: s.Layer[], own: s.OwnLayer[]): string {
  const results = all.filter(s.isResult).flatMap((l) => [l.result.season?.credit, l.result.credit]);
  const heights = all.some((l) => l.kind === 'relief') && `Heights: ${HEIGHTS_CREDIT.name} (${HEIGHTS_CREDIT.url.replace('https://', '')})`;
  const trees = all.some((l) => l.kind === 'trees') && `Tree heights: ${citeTrees()}`;
  const read = own.find((l) => l.fields)?.fields!.read;
  const fields = read && `Fields: ${citeFields(read.year)}`;
  return [...new Set([scene.credit, ...results]), heights, trees, fields, 'Made with Findspot. Results are leads to check on the ground.'].filter(Boolean).join('. ');
}

/** A finished picture with title, key, scale bar and credit, ready for a report. */
export async function makePicture(): Promise<Blob> {
  await document.fonts.ready;
  const scene = s.scene.value!;
  /** Results, relief and copies of the picture, the topmost first. What lies under one that hides everything is not in the picture, so it is not in the key either. */
  const everything = inSight(s.layers.value.filter(joinsIn));
  const stack = everything.filter(s.isResult);
  const alike = s.result.value?.method === 'alike';
  /** What the picture is about, and whether it is a list of places. */
  const r = stack[0]?.result ?? (alike ? s.result.value : null);
  const g = scene.grid;
  const image = blended(scene, everything);
  // A layer with smaller pixels than the image keeps them.
  const finer = image.width / g.width;
  const zoom = Math.max(1, Math.round(Math.min(3, 1600 / g.width) / finer)) * finer;
  const W = g.width * zoom;
  const H = g.height * zoom;
  const u = Math.max(15, W / 62);
  const pad = u * 1.6;
  const view = s.view.value!;
  const colours = r ? [] : bandColours(scene, view);
  const own = ownInPicture(g);
  const keyWidth = own.length || everything.length > stack.length || (r ? stack.length > 1 || r.kind !== 'colour' || r.mixture !== undefined : isLayer(view) || colours.length > 0) ? Math.max(u * 18, W * 0.26) : 0;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W + pad * 2 + keyWidth);
  const c = canvas.getContext('2d')!;
  const font = (size: number, weight = 400): void => void (c.font = `${weight} ${size}px "Figtree Variable", system-ui, sans-serif`);
  font(u * 0.82);
  // Licences ask for these names, so the picture grows until all of them fit.
  const credits = rowsOf(c, creditsFor(scene, everything, own), canvas.width - pad * 2);
  canvas.height = Math.round(H + pad * 2 + u * (7.4 + (credits.length - 1) * 1.15));
  c.fillStyle = '#fff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = '#12282d';
  c.textBaseline = 'alphabetic';
  font(u * 1.9, 650);
  const place = s.hideLocation.value ? '' : s.placeName.value;
  /** What hides the picture completely, or is what the picture is about, so that the title names that instead. */
  const cover = r ? undefined : everything.find((l) => l.blend === 'normal' && (l.opacity === 1 || l.kind === 'trees'));
  const title = cover ? layerName({ ...cover, copy: 0 }) : stack.length > 1 ? stack.map(layerName).join(' over ') : r ? (r.pca ? nameOf(r) : r.title) : view.name;
  c.fillText(fit(c, place ? `${title}, ${place}` : title, canvas.width - pad * 2), pad, pad + u * 1.6);
  c.fillStyle = '#55686d';
  font(u * 1.05);
  const pair = stack.some((l) => l.result.method === 'compare') && s.second.value ? [s.second.value.scene, scene].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '')) : [scene];
  const dates = pair.map(sayWhen).join(pair.some((x) => x.mosaic) ? ' and ' : ' to ');
  c.fillText(cover?.kind === 'relief' ? `Worked out from open heights (${HEIGHTS_CREDIT.name})` : [dates, scene.sensorName, stack.length > 1 ? [...new Set(stack.map((l) => l.result.technical))].join(' and ') : r ? r.technical : view.measure ? view.technical : null, r?.inside && stack.every((l) => l.result.inside?.name === r.inside!.name) && !s.hideLocation.value ? `inside ${r.inside.name}` : null].filter(Boolean).join('  ·  '), pad, pad + u * 3.4);

  const top = pad + u * 4.6;
  c.imageSmoothingEnabled = false;
  c.fillStyle = '#eef2f1';
  c.fillRect(pad, top, W, H);
  c.drawImage(image, pad, top, W, H);
  for (const l of stack) {
    l.result.outlines?.list.forEach((o, i) => numbered(c, i + 1, pad + (o.piece.left + o.piece.width / 2) * zoom, Math.max(top + u, top + o.piece.top * zoom - u * 1.1), u));
  }
  if (own.length) {
    const { fromLngLat } = converter(g.proj);
    c.save();
    c.beginPath();
    c.rect(pad, top, W, H);
    c.clip();
    const place = ([lng, lat]: GeoJSON.Position): [number, number] => {
      const [mx, my] = fromLngLat(lng, lat);
      return [pad + ((mx - g.left) / g.resX) * zoom, top + ((g.top - my) / g.resY) * zoom];
    };
    for (const l of [...own].reverse()) drawShapes(c, l.features.map((f) => f.shape), l, place, u);
    // Names can give a place away.
    if (!s.hideLocation.value) drawLabels(c, own, place, u, [pad, top, pad + W, top + H]);
    c.restore();
  }
  // What the user called wrong stays out of the picture. The file of places still has it.
  const finds = alike ? s.spots.value.filter((p) => p.verdict !== 'wrong') : [];
  if (alike) {
    c.lineWidth = u * 0.22;
    c.strokeStyle = SPOTLIGHT;
    for (const e of wantedInside(scene)) c.strokeRect(pad + e.left * zoom, top + e.top * zoom, e.width * zoom, e.height * zoom);
    for (const p of finds) {
      const at = lngLatToPixel(g, p.lngLat);
      if (at) numbered(c, p.id, pad + (at.col + 0.5) * zoom, top + (at.row + 0.5) * zoom, u);
    }
  }

  const x = pad + W + u * 1.6;
  let y = top + u;
  const room = keyWidth - u * 2;
  own.slice(0, MOST_OWN_KEYS).forEach((l, i) => {
    const has = kindsIn(l.features);
    const [west, east, north, south] = [x + u * 0.1, x + u * 1.4, y - u * 0.85, y + u * 0.15];
    const sample: Shape[] = has.has('area') ? [{ type: 'Polygon', coordinates: [[[west, north], [east, north], [east, south], [west, south], [west, north]]] }] : has.has('line') ? [{ type: 'LineString', coordinates: [[west, y - u * 0.35], [east, y - u * 0.35]] }] : [];
    if (has.has('point')) sample.push({ type: 'Point', coordinates: [x + u * 0.75, y - u * 0.35] });
    // Thick lines and large points would run into the name beside them.
    drawShapes(c, sample, { ...l, width: Math.min(l.width, has.has('area') ? 2.4 : 6), size: Math.min(l.size, has.size > 1 ? 9 : 18) }, ([a, b]) => [a, b], u);
    c.fillStyle = '#12282d';
    font(u * 1.05, 550);
    // The name of a file can give a place away.
    c.fillText(fit(c, s.hideLocation.value && !l.fields ? `Own layer ${i + 1}` : l.name, room - u * 2), x + u * 2, y);
    y += u * 2.1;
  });
  if (own.length > MOST_OWN_KEYS) {
    c.fillStyle = '#55686d';
    font(u * 0.95);
    c.fillText(`and ${own.length - MOST_OWN_KEYS} more layers`, x + u * 2, y);
    y += u * 2.1;
  }
  if (own.length) y += u * 0.8;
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
  const drawKey = (l: s.ResultLayer): void => {
    const r = seenResult(l);
    if (r.kind === 'classes') {
      for (const k of r.classes!) {
        const clear = k.value === r.plain && !l.showPlain;
        if (!clear) {
          c.fillStyle = k.color;
          c.fillRect(x, y - u * 0.9, u * 1.3, u * 1.3);
        }
        c.strokeStyle = clear ? 'rgba(18,40,45,.6)' : 'rgba(18,40,45,.25)';
        c.strokeRect(x, y - u * 0.9, u * 1.3, u * 1.3);
        c.fillStyle = '#12282d';
        font(u * 1.05, 550);
        c.fillText(fit(c, k.name, room - u * 2), x + u * 2, y);
        c.fillStyle = '#55686d';
        font(u * 0.9);
        c.fillText(`${sayShare(k.share)}, ${sayArea(k.areaM2)}`, x + u * 2, y + u * 1.2);
        y += u * 3.1;
      }
      if (r.unreliable && l.showUnreliable) {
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
        y += u * 2.1;
      }
    } else if (r.shapes) {
      c.fillStyle = SPOTLIGHT;
      c.fillRect(x, y - u, u * 1.3, u * 1.2);
      c.fillStyle = '#12282d';
      font(u * 1.05, 550);
      y = wrap(c, r.highLabel!, x, y + u * 1.8, room, u * 1.35);
    } else if (r.outlines) {
      const { list } = r.outlines;
      const most = Math.floor((H - u * 2) / (u * 2.7));
      for (const [i, o] of list.slice(0, most).entries()) {
        numbered(c, i + 1, x + u * 0.8, y - u * 0.25, u);
        c.fillStyle = '#12282d';
        font(u * 1.05, 550);
        c.fillText(fit(c, o.name, room - u * 2.2), x + u * 2.2, y);
        c.fillStyle = '#55686d';
        font(u * 0.9);
        c.fillText(fit(c, `${sayArea(o.size.areaM2)}, ${sayKm(o.size.length / 1000)} by ${sayKm(o.size.width / 1000)}`, room - u * 2.2), x + u * 2.2, y + u * 1.2);
        y += u * 2.7;
      }
      if (list.length > most) {
        c.fillText(`and ${list.length - most} more`, x + u * 2.2, y);
        y += u * 2;
      }
    } else if (r.mixture && r.kind === 'colour') {
      for (const m of r.mixture.materials) {
        c.fillStyle = m.color;
        c.fillRect(x, y - u * 0.9, u * 1.3, u * 1.3);
        c.fillStyle = '#12282d';
        font(u * 1.05, 550);
        c.fillText(fit(c, m.name, room - u * 2), x + u * 2, y);
        c.fillStyle = '#55686d';
        font(u * 0.9);
        c.fillText(`${sayShare(m.share)} of the image`, x + u * 2, y + u * 1.2);
        y += u * 3.1;
      }
      y = wrap(c, 'Each pixel blends these colours by its shares.', x, y, room, u * 1.25);
    } else if (r.kind === 'colour') {
      c.fillStyle = '#55686d';
      font(u * 0.95);
      y = wrap(c, r.season ? r.meaning[0] : 'Components 1, 2 and 3 as red, green and blue. Similar colours mean similar ground.', x, y, room, u * 1.25);
    } else {
      const score = s.scoreOf(r);
      if (l.topShare < 1) {
        c.fillStyle = SPOTLIGHT;
        c.fillRect(x, y - u, u * 1.3, u * 1.2);
        c.fillStyle = '#12282d';
        font(u * 0.95);
        y = wrap(c, `The highest ${Math.max(1, Math.round(l.topShare * 100))}%: ${r.highLabel}`, x, y + u * 1.8, room, u * 1.25);
      } else {
        const style = s.styleOf(l);
        const unit = unitOf(scene, { measure: { id: score } });
        const [lo, hi] = style ? limits(l.result.values!, style) : r.range!;
        ramp(stopsFor(r.ramp!, style), `${sayValue(lo, unit)}: ${r.lowLabel}`, `${sayValue(hi, unit)}: ${r.highLabel}`);
      }
    }
  };
  for (const [i, l] of everything.entries()) {
    if (!keyWidth) break;
    if (y > top + H - u * 5) {
      c.fillStyle = '#55686d';
      font(u * 0.95);
      c.fillText(`and ${everything.length - i} more below`, x, y);
      break;
    }
    const how = sayBlend(l);
    if (everything.length > 1 || how || sayPixels(l) || !s.isResult(l)) {
      // Names say which key belongs to which result. Colours that were blended are no longer those of the key.
      c.fillStyle = '#55686d';
      font(u * 0.95, 600);
      y = wrap(c, layerName(l), x, y, room, u * 1.25);
      font(u * 0.9);
      const keyed = l.kind === 'trees' || (l.kind === 'relief' && l.shows === 'slope');
      const more = [l.kind === 'picture' ? 'copy of the picture' : l.kind === 'relief' && !keyed ? sayLight(l) : null, sayMadeInto(l), how].filter(Boolean).join(', ');
      if (more) y = wrap(c, capital(more), x, y, room, u * 1.2);
      y += s.isResult(l) || keyed ? u * 0.9 : -u * 0.3;
    }
    if (s.isResult(l)) drawKey(l);
    else if (l.kind === 'trees') ramp(TREE_COLOURS[l.colours].stops, `${LEAST_TALL} m`, `${tallestOf(l)} m or taller`);
    else if (l.kind === 'relief' && l.shows === 'slope') ramp(SLOPE_COLOURS[l.colours].stops, '0°: level', `${steepestOf(l)}° or steeper`);
    y += u * 1.6;
  }
  if (alike && !stack.some((l) => l.result.method === 'alike')) {
    c.lineWidth = u * 0.22;
    c.strokeStyle = SPOTLIGHT;
    c.strokeRect(x + u * 0.1, y - u * 0.95, u * 1.4, u * 1.4);
    c.fillStyle = '#12282d';
    font(u * 1.05, 550);
    c.fillText('Example', x + u * 2.2, y);
    y += u * 2.4;
    const most = Math.floor((H - u * 5) / (u * 2.1));
    for (const p of finds.slice(0, most)) {
      numbered(c, p.id, x + u * 0.8, y - u * 0.25, u);
      c.fillStyle = p.verdict ? '#12282d' : '#55686d';
      font(u * 1.05, p.verdict ? 550 : 400);
      c.fillText(p.verdict ? 'Looks right' : 'Not checked yet', x + u * 2.2, y);
      y += u * 2.1;
    }
    if (finds.length > most) c.fillText(`and ${finds.length - most} more`, x + u * 2.2, y);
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
  credits.forEach((row, i) => c.fillText(row, pad, base + u * (2 + i * 1.15)));
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('The picture could not be made.'))), 'image/png'));
}

/** Beyond this the key of the user's own layers would leave no room for the results. */
const MOST_OWN_KEYS = 6;

/** A number in a dark circle, as on the map. */
function numbered(c: CanvasRenderingContext2D, n: number, x: number, y: number, u: number): void {
  c.beginPath();
  c.arc(x, y, u * 0.8, 0, Math.PI * 2);
  c.fillStyle = '#12282d';
  c.fill();
  c.lineWidth = u * 0.12;
  c.strokeStyle = '#fff';
  c.stroke();
  c.fillStyle = '#fff';
  c.font = `700 ${u * 0.85}px "Figtree Variable", system-ui, sans-serif`;
  c.textAlign = 'center';
  c.fillText(String(n), x, y + u * 0.3);
  c.textAlign = 'left';
}

function fit(c: CanvasRenderingContext2D, text: string, room: number): string {
  if (c.measureText(text).width <= room) return text;
  let t = text;
  while (t.length > 1 && c.measureText(`${t}…`).width > room) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** Cuts a text between words into rows that fit. */
function rowsOf(c: CanvasRenderingContext2D, text: string, room: number): string[] {
  const rows: string[] = [];
  let row = '';
  for (const word of text.split(' ')) {
    const next = row ? `${row} ${word}` : word;
    if (c.measureText(next).width > room && row) {
      rows.push(row);
      row = word;
    } else row = next;
  }
  return [...rows, row];
}

function wrap(c: CanvasRenderingContext2D, text: string, x: number, y: number, room: number, line: number): number {
  for (const row of rowsOf(c, text, room)) {
    c.fillText(row, x, y);
    y += line;
  }
  return y;
}

/** The days behind a result, for the file to remember. */
function daysOf(r: AnalysisResult): { from?: string; to?: string } {
  const scene = s.scene.value!;
  if (r.season) return { from: r.season.looks[0].date, to: r.season.looks.at(-1)!.date };
  if (r.method === 'compare') return { from: String(r.settings.from), to: String(r.settings.to) };
  return { from: scene.mosaic?.from ?? scene.date ?? undefined, to: scene.mosaic?.to };
}

export async function makeGeoTiff(): Promise<Blob> {
  const l = s.layer.value!;
  const r = seenResult(l);
  const made = newPixels(l);
  // Shapes and outlines are saved as their numbers, which match the numbers in the outlines file.
  const data = r.outlines ? numbersOf(r) : r.shapes ? Float32Array.from(r.shapes.ids, (l) => (r.shapes!.match[l] > 0 || (r.shapes!.form === 'any' && l > 0) ? l : NaN)) : r.kind === 'classes' ? r.labels! : r.mixture ? [...r.mixture.shares, r.mixture.misfit] : r.kind === 'score' ? r.values! : r.rgb!.slice(0, r.pca?.explained.length ?? 3);
  const key = r.classes?.map((c) => `${c.value} = ${c.name}`).join('; ') ?? r.outlines?.list.map((o, i) => `${i + 1} = ${o.name}`).join('; ');
  const bytes = await writeGeoTiff({
    grid: r.grid,
    data,
    // Whatever part of it the map shows, the file holds every share, because they only mean something together.
    names: r.mixture ? [...r.mixture.materials.map((m) => `Share of ${m.name}`), 'Misfit'] : r.kind === 'colour' ? (r.season ? ['Early', 'Middle', 'Late'] : ['Component 1', 'Component 2', 'Component 3'].slice(0, r.pca!.explained.length)) : [nameOf(r)],
    about: ownTags({ name: nameOf(r), holds: r.outlines || r.shapes || r.kind === 'classes' ? 'labels' : 'amounts', ...daysOf(r) }),
    colours: r.kind === 'classes' ? new Map(r.classes!.map((c) => [c.value, c.color])) : undefined,
    description: `${nameOf(r)} (${r.technical}). ${key ?? ''} Image: ${s.scene.value!.sensorName} ${period(s.scene.value)}.${made?.method ? ` Resampled from ${sayResampled({ grid: made.to, resampled: { from: made.from, method: made.method } })}.` : ''}${r.credit ? ` ${r.credit}.` : ''} Made with Findspot ${VERSION}.`,
  });
  return new Blob([bytes], { type: 'image/tiff' });
}

/** Every date that a season was made from, as one band each. */
export async function makeSeasonStack(): Promise<Blob> {
  const x = s.result.value!.season!;
  const m = measureById(x.measure);
  const bytes = await writeGeoTiff({
    grid: x.grid,
    data: x.values,
    names: x.looks.map((l) => l.date),
    about: ownTags({ name: `${m.name} on ${x.looks.length} dates`, holds: 'amounts', from: x.looks[0].date, to: x.looks.at(-1)!.date }),
    description: `${m.name} (${m.technical}) on ${x.looks.length} dates, one band each. Cloud is left empty. ${x.credit}. Made with Findspot ${VERSION}.`,
  });
  return new Blob([bytes], { type: 'image/tiff' });
}

/** The number of the feature at each pixel. Small ones are written last, because they may lie inside large ones. */
function numbersOf(r: AnalysisResult): Float32Array {
  const { width, height } = r.grid;
  const out = new Float32Array(width * height).fill(NaN);
  const order = r.outlines!.list.map((o, i) => ({ o, n: i + 1 })).sort((a, b) => b.o.size.areaM2 - a.o.size.areaM2);
  for (const { o, n } of order) {
    const p = o.piece;
    for (let i = 0; i < p.mask.length; i++) if (p.mask[i]) out[(p.top + Math.floor(i / p.width)) * width + p.left + (i % p.width)] = n;
  }
  return out;
}

/** The traced features with their names and measurements. */
export function featuresFile(): Blob {
  const metres = (v: number): number => Math.round(v * 10) / 10;
  // An outline that is laid over another image is saved as it was traced.
  const features = [...s.outlines.value, ...s.outlinesAway.value].map((shown, i) => {
    const o = shown.home ? { ...shown.home, name: shown.name } : shown;
    const polygons = toPolygons(o.piece, o.grid).map((rings) => rings.map((ring) => ring.map(([x, y]) => [Number(x.toFixed(7)), Number(y.toFixed(7))])));
    return {
      type: 'Feature',
      properties: {
        number: i + 1,
        name: o.name,
        area_m2: metres(o.size.areaM2),
        area_with_holes_m2: metres(o.size.enclosedM2),
        length_m: metres(o.size.length),
        width_m: metres(o.size.width),
        runs_off_image: o.cut,
        clicks: o.clicks.length,
        traced_on: o.view,
        image: o.image,
        method: 'Segment Anything (MobileSAM) in Findspot',
      },
      geometry: polygons.length === 1 ? { type: 'Polygon', coordinates: polygons[0] } : { type: 'MultiPolygon', coordinates: polygons },
    };
  });
  return new Blob([JSON.stringify({ type: 'FeatureCollection', features })], { type: 'application/geo+json' });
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
    about: ownTags({ name: scene.title, holds: 'image', from: scene.mosaic?.from ?? scene.date ?? undefined, to: scene.mosaic?.to, bands: bands.map((b) => b.key) }),
    description: `${scene.title}, ${sayWhen(scene)}. ${units}.${scene.resampled ? ` Resampled from ${sayResampled(scene)}.` : ''} ${scene.credit}. Made with Findspot ${VERSION}.`,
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
      properties: {
        name: `Place ${p.id}`,
        kind: 'suggested by Findspot',
        // Find alike only says that a place looks like the example, and measures nothing.
        ...(p.verdict === undefined ? { area_m2: Math.round(p.areaM2), score: Number(p.score.toFixed(4)) } : { likeness: Number(p.score.toFixed(4)), your_answer: p.verdict ?? 'not checked' }),
      },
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

/** The examples, and how the user judged what was found. Without the last, no one could tell how good the search was. */
function alikeFigures(hide: boolean): Record<string, unknown> {
  const round = (v: number): number => Number(v.toFixed(6));
  const count = (verdict: 'right' | 'wrong' | null): number => s.spots.value.filter((p) => p.verdict === verdict).length;
  return {
    examples_west_south_east_north: hide ? undefined : s.wanted.value.map((w) => w.box.map(round)),
    rounds: s.alikeRounds.value.map((r) => ({ checked: r.judged, right: r.right })),
    places: { right: count('right'), wrong: count('wrong'), not_checked: count(null) },
  };
}

/** Enough to repeat most work, and short enough for a small file of text. */
const MOST_CORNERS = 5000;

/** The outline that a method was kept inside, to use again. */
function outlineFacts(areas: LngLat[][][]): unknown {
  const corners = areas.reduce((n, rings) => n + rings.reduce((k, r) => k + r.length, 0), 0);
  if (corners > MOST_CORNERS) return `${corners} corners, too many to repeat here. Keep the file it came from.`;
  return { type: 'MultiPolygon', coordinates: areas.map((rings) => rings.map((r) => r.map((p) => p.map((v) => Number(v.toFixed(6)))))) };
}

function resultFacts(l: s.ResultLayer, hide: boolean) {
  const r = seenResult(l);
  return {
    method: r.method,
    technical_name: r.technical,
    settings: r.settings,
    credit: r.credit,
    resampled: resampledFacts(l),
    ...formulaFacts(r.settings.score && r.settings.score !== 'pca' ? String(r.settings.score) : undefined),
    // The table of a principal component analysis: one entry for each component, the strongest first.
    components: r.pca?.explained.map((share, c) => ({ share: Number(share.toFixed(4)), pattern: Number(r.pca!.pattern[c].toFixed(4)), loadings: Object.fromEntries(r.pca!.bands.map((b, j) => [b, Number(r.pca!.loadings[c][j].toFixed(4))])) })),
    colours: r.kind === 'score' ? layerFacts(s.styleName(l), s.styleOf(l) ? limits(l.result.values!, s.styleOf(l)) : r.range!) : undefined,
    classes: r.classes?.map((c) => ({ value: c.value, name: c.name, color: c.color, share: Number(c.share.toFixed(4)), area_m2: Math.round(c.areaM2) })),
    unreliable_share: r.unreliableShare,
    only_inside: r.inside && (hide ? 'an outline that is left out here to protect the location' : { name: r.inside.name, outline: outlineFacts(r.inside.areas) }),
    figures: hide && r.method === 'compare' ? { ...r.figures, earlier: undefined, later: undefined } : hide && r.season ? { ...r.figures, sources: undefined } : r.method === 'alike' ? alikeFigures(hide) : r.figures,
    notes: [...r.meaning, ...(r.warning ? [r.warning] : []), ...r.checks],
  };
}

/** The look of one of the user's own layers, as far as it matters to what is in it. */
function lookFacts(l: s.OwnLayer) {
  const has = kindsIn(l.features);
  const edged = has.has('line') || has.has('area');
  return {
    colour: l.color,
    line: edged ? l.stroke : undefined,
    line_width: edged ? l.width : undefined,
    fill_colour: has.has('area') ? fillOf(l) : undefined,
    fill_strength: has.has('area') ? l.fillStrength : undefined,
    point_shape: has.has('point') ? l.mark : undefined,
    point_size: has.has('point') ? l.size : undefined,
    labels: l.labels === 'none' ? undefined : l.labels.replace(/^column /, ''),
  };
}

/** Everything needed to repeat the work or cite it. */
/** What Teach or Group learned, as a file that Findspot and other programs can use on other images. */
export function modelFile(): Blob {
  const r = s.result.value!;
  const date = r.model!.image.date;
  return new Blob([writeModel(modelOf(r)!, { title: `${nameOf(r)}${date ? `, ${date}` : ''}`, version: VERSION })], { type: 'application/octet-stream' });
}

/** The pixels that Teach learned from, as a table. */
export const trainingFile = (): Blob => new Blob([writeTraining(modelOf(s.result.value!) as TaughtModel)], { type: CSV });

/** What the materials of Unmix or Find material reflect, as a table. */
export function spectraFile(): Blob {
  const r = s.result.value!;
  const scene = s.scene.value!;
  const f = r.figures!;
  const keys = (r.mixture?.bands ?? f.bands) as string[];
  const materials = r.mixture?.materials ?? [{ name: r.settings.material === 'your clicks' ? 'Material' : String(r.settings.material), values: (f.average_of_clicks ?? f.spectrum) as number[] }];
  return new Blob([writeSpectra(keys.map((k) => scene.bands.find((b) => b.key === k)!), scene.units, materials)], { type: CSV });
}

export function recipe(): Blob {
  const scene = s.scene.value!;
  const r = s.result.value;
  const hide = s.hideLocation.value;
  const box = gridBox(scene.grid).map((v) => (hide ? blur(v) : Number(v.toFixed(6))));
  const metres = (g: Grid): number => Number(mapPixel(g).x.toFixed(4));
  const facts = (x: Scene) => ({ date: x.date, sensor: x.sensorName, sources: hide ? ['hidden to protect the location'] : x.sources, credit: x.credit, mosaic: x.mosaic && { from: x.mosaic.from, to: x.mosaic.to, dates: x.mosaic.dates, combined_by: x.mosaic.blend, settings: x.mosaic.settings, share_dropped_as_missed_cloud: Number(x.mosaic.missed.toFixed(4)) }, resampled: x.resampled && { method: x.resampled.method, from_pixels_of_m: metres(x.resampled.from), to_pixels_of_m: metres(x.grid) } });
  const classes = s.teachClasses.value;
  const text = {
    made_with: `Findspot ${VERSION}`,
    made_on: new Date().toISOString(),
    location: hide ? 'rounded to about 10 km' : 'exact',
    place: hide ? null : s.placeName.value || null,
    area_west_south_east_north: box,
    image: { ...facts(scene), units: scene.units, bands: scene.bands.map((b) => b.key), bands_read_for_indices: scene.more?.length ? scene.more.map((b) => b.key) : undefined, pixel_size: [scene.grid.resX, scene.grid.resY], projection: scene.grid.epsg ? `EPSG:${scene.grid.epsg}` : scene.grid.proj, cloud_hidden: Boolean(scene.cloud) && s.hideCloud.value },
    view: viewFacts(scene, s.view.value!),
    own_layers: s.ownLayers.value.length && !hide ? s.ownLayers.value.map((l) => ({ name: l.name, format: l.format, contents: sayContents(l.features), on_the_map: l.shown, look: lookFacts(l), ...(l.fields?.read && { year: l.fields.read.year, whole_image: l.fields.read.part === null, credit: citeFields(l.fields.read.year), source: FIELDS_CREDIT.url }) })) : undefined,
    second_image: r?.method === 'compare' && s.second.value ? facts(s.second.value.scene) : undefined,
    result: s.layer.value && resultFacts(s.layer.value, hide),
    // The order on the map, for a picture that shows several.
    all_results_from_top: s.results.value.length > 1 ? s.results.value.map((l) => ({ ...resultFacts(l, hide), on_the_map: s.onMap.value.includes(l.id), opacity: l.opacity, only_highest_share: l.topShare < 1 ? l.topShare : undefined })) : undefined,
    layers_from_top: s.layers.value.some((l) => !s.isResult(l) || l.copy || l.blend !== 'normal') ? s.layers.value.map(layerFactsFor) : undefined,
    accuracy_assessment: outcome.value ? accuracyFacts(outcome.value) : undefined,
    clicks_on_the_material: r?.method === 'material' && !hide ? r.taught?.map((at) => at.map((v) => Number(v.toFixed(6)))) : undefined,
    examples:
      r?.method === 'teach' && !hide
        ? s.examples.value.map((e) => ({ class: classes.find((c) => c.id === e.classId)?.name, lng: Number(e.at[0].toFixed(6)), lat: Number(e.at[1].toFixed(6)) }))
        : undefined,
  };
  return new Blob([JSON.stringify(text, null, 2)], { type: 'application/json' });
}
