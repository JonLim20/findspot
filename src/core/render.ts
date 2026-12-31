import type { AnalysisResult, Mixture, OutlinedFeature, Scene, ShapeCut } from './types';
import { measureById } from './measures';
import { RAMPS, stopsFor, type LayerStyle } from './ramps';
import { percentiles } from './stats';
import { isLayer, layerValues, PAIRS, type View } from './views';

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** 256 colours along a list of stops. */
export function rampTable(stops: string[]): Uint8Array {
  const rgb = stops.map(hexToRgb);
  const out = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const p = (i / 255) * (rgb.length - 1);
    const a = Math.min(rgb.length - 2, Math.floor(p));
    const t = p - a;
    for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round(rgb[a][c] * (1 - t) + rgb[a + 1][c] * t);
  }
  return out;
}

/** From no clear dates to all of them. */
const LOOKS = ['#f4f1e6', '#a9d3cf', '#3d9398', '#0a4a52'];

/** The colours of a single-layer view, from its lowest value to its highest. */
export const layerStops = (view: View): string[] => stopsFor(view.measure ? measureById(view.measure).ramp : RAMPS.grey.stops, view.style);

/** The values that take the first and the last colour of a single-layer view. */
export const layerRange = (scene: Scene, view: View, hideCloud: boolean): [number, number] => limits(layerValues(scene, view), view.style, hideCloud && scene.cloud ? invert(scene.cloud) : null);

/** The user's own limits, or else the values that leave a small share of the pixels beyond each end. */
export function limits(values: Float32Array, style?: LayerStyle, clear: Uint8Array | null = null): [number, number] {
  if (style?.range) return style.range;
  const cut = style?.cut ?? USUAL_CUT;
  if (cut === 0) {
    let [lo, hi] = [Infinity, -Infinity];
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      if (v !== v || (clear && !clear[i])) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    return lo <= hi ? [lo, hi] : [0, 0];
  }
  const [lo, hi] = percentiles(values, [cut, 1 - cut], clear);
  return [lo, hi];
}

/** Share of the pixels cut off at each end unless the user says otherwise. */
export const USUAL_CUT = 0.02;

const CURVE = 65_535;
/** The brightness on the screen for shares from 0 to 1, in 65,536 steps. A power for every pixel would make the sliders lag on a large image. */
function curve(gamma: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(CURVE + 1);
  for (let i = 0; i <= CURVE; i++) out[i] = 255 * (i / CURVE) ** gamma;
  return out;
}

/** Paints a view of the image. brightness runs from -1 (darker) to 1 (brighter). clip is the share of pixels at each end of each band that go fully dark or bright, when several are mixed. A cutting takes its colours from the whole picture, "like". */
export function renderView(scene: Scene, view: View, brightness: number, hideCloud: boolean, clip = 0.02, like = scene): Uint8ClampedArray<ArrayBuffer> {
  const n = scene.grid.width * scene.grid.height;
  const out = new Uint8ClampedArray(n * 4);
  const hide = hideCloud ? scene.cloud : null;
  if (view.looks) {
    const { looks, dates } = scene.mosaic!;
    paintScore(out, Float32Array.from(looks), [0, dates.length], LOOKS, brightness);
    return out;
  }
  if (isLayer(view)) {
    paintScore(out, layerValues(scene, view), layerRange(like, view, hideCloud), layerStops(view), brightness, view.style?.hideOutside);
  } else {
    const [data, all] = [scene, like].map((x) => view.bands.map((k) => x.bands.find((b) => b.key === k)!.data));
    const clear = hideCloud && like.cloud ? invert(like.cloud) : null;
    if (view.pair) {
      const gamma = 2 ** -brightness;
      const [first, second] = PAIRS[view.pair].colours.map(hexToRgb);
      const [t0, t1] = all.map((d) => percentiles(d, [clip, 1 - clip], clear));
      const share = (v: number, [lo, hi]: number[]): number => Math.min(1, Math.max(0, (v - lo) / (hi - lo || 1))) ** gamma;
      for (let i = 0; i < n; i++) {
        const p = data[0][i];
        const q = data[1][i];
        if (p !== p || q !== q) continue;
        const a = share(p, t0);
        const b = share(q, t1);
        for (let c = 0; c < 3; c++) out[i * 4 + c] = a * first[c] + b * second[c];
        out[i * 4 + 3] = 255;
      }
    } else {
      let gamma = 2 ** -brightness;
      const tables = all.map((d) => {
        const [lo, hi] = percentiles(d, [clip, 1 - clip], clear);
        return { lo, span: hi > lo ? hi - lo : 1 };
      });
      // True colour needs one brightness scale for all three bands. Separate scales turn dry fields purple.
      // Uncalibrated bands have no common scale, so they keep their own.
      if (view.id === 'natural' && scene.units === 'reflectance') {
        // It has one dark end as well as one bright end, or else soil turns pink and crops turn yellow.
        const lo = Math.min(...tables.map((t) => t.lo));
        const span = Math.max(...tables.map((t) => t.lo + t.span)) - lo;
        for (const t of tables) Object.assign(t, { lo, span });
        // The ground is much darker than the few bright roofs that set the top of that scale. A screen shows light by about this curve.
        gamma *= 0.5;
      }
      const light = curve(gamma);
      const [red, green, blue] = data;
      const [r0, g0, b0] = tables.map((t) => t.lo);
      const [r1, g1, b1] = tables.map((t) => CURVE / t.span);
      const at = (x: number): number => (x <= 0 ? 0 : x >= CURVE ? CURVE : (x + 0.5) | 0);
      for (let i = 0, o = 0; i < n; i++, o += 4) {
        const r = red[i];
        const g = green[i];
        const b = blue[i];
        if (r !== r || g !== g || b !== b) continue;
        out[o] = light[at((r - r0) * r1)];
        out[o + 1] = light[at((g - g0) * g1)];
        out[o + 2] = light[at((b - b0) * b1)];
        out[o + 3] = 255;
      }
    }
  }
  if (hide) for (let i = 0; i < n; i++) if (hide[i]) out[i * 4 + 3] = 0;
  return out;
}

export function invert(mask: Uint8Array): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) out[i] = mask[i] ? 0 : 1;
  return out;
}

/** Colours one value per pixel along a ramp, from the first of two limits to the second. */
export function paintScore(out: Uint8ClampedArray, v: Float32Array, [lo, hi]: [number, number], ramp: string[], brightness = 0, hideOutside = false): void {
  const table = rampTable(ramp);
  const span = hi > lo ? hi - lo : 1;
  const light = brightness ? curve(2 ** -brightness) : null;
  for (let i = 0; i < v.length; i++) {
    const x = v[i];
    if (x !== x || (hideOutside && (x < lo || x > hi))) continue;
    const share = Math.min(1, Math.max(0, (x - lo) / span));
    const t = light ? light[Math.round(share * CURVE)] : Math.round(255 * share);
    out[i * 4] = table[t * 3];
    out[i * 4 + 1] = table[t * 3 + 1];
    out[i * 4 + 2] = table[t * 3 + 2];
    out[i * 4 + 3] = 255;
  }
}

export interface ResultStyle {
  /** Show only this class. */
  only?: number | null;
  /** Show only scores in this top share, 0 to 1. */
  topShare?: number;
  showUnreliable?: boolean;
  /** Colour the class that says nothing happened, too. */
  showPlain?: boolean;
  /** Leave out the shade around what is lit up. Over another result it would change the colours that its key explains. */
  noShade?: boolean;
  /** Only stripe the unreliable places and leave the rest clear, to see what lies beneath them. */
  onlyUnreliable?: boolean;
  /** Fill the outline that is being worked on. */
  working?: boolean;
  /** The user's own colours and limits for a score. */
  layer?: LayerStyle;
  /** The result as it was made, to take the limits of the colours from. Other pixels then keep the colours that the key explains. */
  like?: AnalysisResult;
}

export function renderResult(r: AnalysisResult, style: ResultStyle): Uint8ClampedArray<ArrayBuffer> {
  const like = style.like ?? r;
  const n = r.grid.width * r.grid.height;
  const out = new Uint8ClampedArray(n * 4);
  if (style.onlyUnreliable) {
    const w = r.grid.width;
    const c = hexToRgb(SPOTLIGHT);
    for (let i = 0; i < n; i++) {
      if (!r.unreliable?.[i] || !r.labels?.[i]) continue;
      const at = ((i % w) + Math.floor(i / w)) % 7;
      // A dark edge keeps the bright line visible on pale ground.
      if (at < 2) out.set([c[0], c[1], c[2], 255], i * 4);
      else if (at === 2) out.set([10, 24, 28, 150], i * 4);
    }
    return out;
  }
  if (r.kind === 'classes' && r.labels && r.classes) {
    // A table of finished pixels keeps up with a colour that is being dragged. Values without a class stay clear.
    const table = new Uint8ClampedArray(256 * 4);
    for (const c of r.classes) if (style.only ? style.only === c.value : style.showPlain || c.value !== r.plain) table.set([...hexToRgb(c.color), 255], c.value * 4);
    if (r.dim && !style.noShade) table.set(SHADE, 0);
    const pixels = new Uint32Array(out.buffer);
    const colours = new Uint32Array(table.buffer);
    for (let i = 0; i < n; i++) pixels[i] = colours[r.labels[i]];
  } else if (r.kind === 'score' && r.values) {
    const share = style.topShare ?? 1;
    if (share < 1) spotlight(out, r.values, topThreshold(r.values, share), !style.noShade);
    else paintScore(out, r.values, style.layer ? limits(like.values!, style.layer) : r.range!, stopsFor(r.ramp!, style.layer), 0, style.layer?.hideOutside);
  } else if (r.shapes) {
    drawShapes(out, r.shapes, r.grid.width, !style.noShade);
  } else if (r.outlines) {
    drawOutlines(out, r.outlines.list, r.grid.width, style.working ? r.outlines.active : null, style.working ? 1 : Math.max(1, Math.round(Math.max(r.grid.width, r.grid.height) / 500)));
  } else if (r.mixture) {
    paintMixture(out, r.mixture);
  } else if (r.rgb) {
    const t = like.rgb!.map((d) => percentiles(d, [0.02, 0.98]));
    for (let i = 0; i < n; i++) {
      if (r.rgb[0][i] !== r.rgb[0][i]) continue;
      for (let c = 0; c < 3; c++) out[i * 4 + c] = (255 * (r.rgb[c][i] - t[c][0])) / (t[c][1] - t[c][0] || 1);
      out[i * 4 + 3] = 255;
    }
  }
  if (style.showUnreliable && r.unreliable) {
    // Diagonal stripes read as "crossed out" without needing a colour of their own.
    const w = r.grid.width;
    for (let i = 0; i < n; i++) {
      if (!r.unreliable[i] || out[i * 4 + 3] === 0) continue;
      const x = i % w;
      const y = (i - x) / w;
      const on = (x + y) % 6 < 3;
      out[i * 4] = on ? 255 : 74;
      out[i * 4 + 1] = on ? 255 : 84;
      out[i * 4 + 2] = on ? 255 : 88;
    }
  }
  return out;
}

/** Every pixel in the colours of its materials, blended by their shares. */
function paintMixture(out: Uint8ClampedArray, { materials, shares }: Mixture): void {
  const colours = materials.map((m) => hexToRgb(m.color));
  for (let i = 0; i < shares[0].length; i++) {
    if (shares[0][i] !== shares[0][i]) continue;
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let m = 0; m < shares.length; m++) sum += shares[m][i] * colours[m][c];
      out[i * 4 + c] = sum;
    }
    out[i * 4 + 3] = 255;
  }
}

/** Bright enough to find on dark forest and pale soil alike. */
export const SPOTLIGHT = '#ffe14d';
/** A thin shade, through which the picture still shows. */
const SHADE = [10, 24, 28, 105];

/** Lights up the highest scores and lays a thin shade over the rest, so the picture still shows. */
function spotlight(out: Uint8ClampedArray, v: Float32Array, from: number, shade: boolean): void {
  const c = hexToRgb(SPOTLIGHT);
  for (let i = 0; i < v.length; i++) {
    if (v[i] !== v[i]) continue;
    if (v[i] >= from) out.set([c[0], c[1], c[2], 255], i * 4);
    else if (shade) out.set(SHADE, i * 4);
  }
}

/** Outlines every shape or, when a form was chosen, lights up the matches and dims the rest. */
function drawShapes(out: Uint8ClampedArray, { ids, form, match }: ShapeCut, width: number, shade: boolean): void {
  const [r, g, b] = hexToRgb(SPOTLIGHT);
  for (let i = 0; i < ids.length; i++) {
    const l = ids[i];
    if (!l) continue;
    const x = i % width;
    // Lines between shapes are one pixel wide. The line around a match lies wholly inside it.
    const start = (x > 0 && ids[i - 1] !== l) || ids[i - width] !== l;
    if (form === 'any') {
      if (start && i >= width) out.set([r, g, b, 255], i * 4);
    } else if (!match[l]) {
      if (shade) out.set(SHADE, i * 4);
    } else out.set([r, g, b, start || ids[i + 1] !== l || ids[i + width] !== l ? 255 : 90], i * 4);
  }
}

/**
 * A bright line just inside each traced feature with a dark one around it, so that it shows on pale and dark ground. The one being worked on is filled as well.
 * A line of one pixel shows the edge best while it is being corrected, and a wider one is easier to see in the whole picture.
 */
function drawOutlines(out: Uint8ClampedArray, list: OutlinedFeature[], width: number, active: number | null, line: number): void {
  const [r, g, b] = hexToRgb(SPOTLIGHT);
  const height = out.length / 4 / width;
  for (const { id, piece: p } of [...list].sort((a, z) => Number(a.id === active) - Number(z.id === active))) {
    const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < p.width && y < p.height && p.mask[y * p.width + x] === 1;
    for (let y = -1; y <= p.height; y++) {
      for (let x = -1; x <= p.width; x++) {
        const [col, row] = [p.left + x, p.top + y];
        if (col < 0 || row < 0 || col >= width || row >= height) continue;
        const within = (d: number): boolean[] => [inside(x - d, y), inside(x + d, y), inside(x, y - d), inside(x, y + d)];
        const o = (row * width + col) * 4;
        if (inside(x, y)) {
          let edge = false;
          for (let d = 1; d <= line && !edge; d++) edge = !within(d).every(Boolean);
          if (edge) out.set([r, g, b, 255], o);
          else if (id === active) out.set([r, g, b, 64], o);
        } else if (within(1).some(Boolean) && out[o + 3] !== 255) out.set([10, 24, 28, 150], o);
      }
    }
  }
}

export function topThreshold(values: Float32Array, share: number): number {
  return percentiles(values, [1 - share], null, 200_000)[0];
}
