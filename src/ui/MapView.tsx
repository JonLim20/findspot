import { effect } from '@preact/signals';
import * as maplibregl from 'maplibre-gl';
import { type CanvasSource, type GeoJSONSource, type Map as MapLibre, type MapMouseEvent, type MapTouchEvent } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef, useState } from 'preact/hooks';
import { BASEMAPS } from '../basemaps';
import { addExampleAt, describeAt, focusOn, readSpot, removeExample, sayOnMap, setArea, undoExample } from '../actions';
import { converter, gridBox, gridCorners, sharedBox } from '../core/geo';
import { blending, type BlendMode } from '../core/blend';
import { renderResult, renderView, SPOTLIGHT } from '../core/render';
import type { Grid, LngLat, LngLatBox, Scene } from '../core/types';
import { dashes, EDGE, edgeOf, FIELDS_AFAR, fillOf, LABEL, labelsOf, MARK_RADIUS, markPicture, MARKS, needsShaping } from '../core/vectorStyle';
import { viewOn, type View } from '../core/views';
import { addWanted } from '../alike';
import { canvasGrid, isReady, placeOn, seenLand, seenResult, seenTrees, viewPainting } from '../pixels';
import { reliefPainting } from '../relief';
import { lookAhead, stopOutliner, traceAt, traceBox, undoOutline } from '../outlining';
import { stopNamer } from '../named';
import { PRINTS_CREDIT } from '../sources/fingerprints';
import { HEIGHTS_CREDIT } from '../sources/heights';
import { FIELDS_CREDIT } from '../sources/fields';
import { TREES_CREDIT } from '../sources/trees';
import { addMaterialAt, awaitingMaterial, MATERIAL_COLOUR, materialReadings, removePlace, undoPlace } from '../spectral';
import { readingSeason } from '../season';
import * as a from '../accuracy';
import * as s from '../state';
import { treesPainting } from '../trees';
import { inSight } from '../layers';
import { docked, dockWidth } from './dock';
import { describeViews } from './viewValue';
import { closeAccuracy } from './accuracy/Accuracy';
import { truthClick, truthOnMap } from './accuracy/onMap';

maplibregl.setWorkerUrl(workerUrl);

let map: MapLibre | null = null;

/** More numbers than this would hide the ground they are about. */
const MOST_NUMBERS = 150;

export function visibleBox(): LngLatBox | null {
  if (!map) return null;
  // The panel covers part of the map, so use only what the person can see.
  const pad = { ...panelPadding(), top: 32 };
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const pts = [map.unproject([pad.left, pad.top]), map.unproject([w - pad.right, h - pad.bottom])];
  return [Math.min(pts[0].lng, pts[1].lng), Math.min(pts[0].lat, pts[1].lat), Math.max(pts[0].lng, pts[1].lng), Math.max(pts[0].lat, pts[1].lat)];
}

/** Reads the part of the image on the screen again, in as much detail as there is. */
export async function focusOnView(): Promise<void> {
  const b = visibleBox();
  const seen = b && sharedBox(b, gridBox(s.scene.value!.grid));
  if (seen) await focusOn(seen);
}

/** Where a place lies on the screen. */
export const onMap = (at: LngLat): { x: number; y: number } | null => map && map.project(at);

function panelPadding(): { left: number; right: number; top: number; bottom: number } {
  const p = document.querySelector('.panel')?.getBoundingClientRect();
  if (!p) return { left: 24, right: 24, top: 24, bottom: 24 };
  const narrow = p.width > window.innerWidth * 0.8;
  // The window that checks accuracy covers the right side, unless it was moved elsewhere or leaves too little of the map. Otherwise the list of layers may stand there.
  const w = a.open.peek() ? document.querySelector('.accuracy')?.getBoundingClientRect() : undefined;
  const taken = w && w.left - p.right > 240 && window.innerWidth - w.right < 60 ? window.innerWidth - w.left + 24 : docked.peek() ? dockWidth.peek() + 24 : 0;
  return narrow ? { left: 16, right: 16, top: 64, bottom: Math.min(window.innerHeight - p.top + 12, window.innerHeight * 0.7) } : { left: p.right + 24, right: Math.max(64, taken), top: 76, bottom: 40 };
}

/** What the map was last made to fit, for as long as the user leaves it like that. */
let fitted: LngLatBox | null = null;
/** True while the map begins to move because of `flyTo`, and not because of the user. */
let fitting = false;

export function flyTo(box: LngLatBox, animate = true): void {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  fitting = true;
  map?.fitBounds(box, { padding: panelPadding(), duration: animate && !calm ? 900 : 0, maxZoom: 19 });
  fitting = false;
  fitted = box;
}

export function flyToPoint(at: LngLat, zoom = 15): void {
  if (!map) return;
  fitted = null;
  map.easeTo({ center: at, zoom: Math.max(map.getZoom(), zoom), padding: panelPadding(), duration: 700 });
  map.once('moveend', () => map?.setPadding({ left: 0, right: 0, top: 0, bottom: 0 }));
}

/** Width of a screen pixel at the equator when the whole world is in one tile. */
const METRES_AT_0 = 78271.5;

/** Comes so close that every pixel of the image can be told from the next, to judge something a few pixels wide. */
export const flyToPixels = (at: LngLat, metres: number): void => flyToPoint(at, Math.min(19, Math.log2((METRES_AT_0 * Math.cos((at[1] * Math.PI) / 180) * 6) / metres)));

/** Remembers what the map shows now. Calling the answer goes back to it. */
export function rememberView(): () => void {
  const m = map;
  const was = m && { center: m.getCenter(), zoom: m.getZoom() };
  return () => {
    fitted = null;
    if (map === m && was) m!.easeTo({ ...was, duration: 500 });
  };
}

let zoomGoal: number | null = null;
/** Quick clicks add up, because each starts from where the last one was heading. */
export function zoomBy(d: number): void {
  if (!map) return;
  fitted = null;
  const goal = Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), (zoomGoal ?? map.getZoom()) + d));
  map.easeTo({ zoom: goal, duration: 200 });
  zoomGoal = goal;
  map.once('moveend', () => (zoomGoal = null));
}

/** Something to paint on the map, over all of it or on one side of the line of the split screen. */
interface Piece {
  picture: Painting;
  /** Where it lies. A layer can have other pixels than the image. */
  grid: Grid;
  opacity: number;
  blend: BlendMode;
  side: 'both' | 'left' | 'right';
}
/** A finished picture with a number that goes up each time it is painted again. */
interface Painting {
  canvas: HTMLCanvasElement;
  version: number;
}

/** Keeps finished pictures, and paints one again only when something it depends on has changed. */
class Paintings {
  private readonly kept = new Map<string | number, { painting: Painting; from: unknown[] }>();

  get(id: string | number, grid: Grid, from: unknown[], paint: () => Uint8ClampedArray<ArrayBuffer>): Painting {
    const old = this.kept.get(id);
    if (old && old.from.length === from.length && old.from.every((v, i) => v === from[i])) return old.painting;
    const painting: Painting = old ? { canvas: old.painting.canvas, version: old.painting.version + 1 } : { canvas: document.createElement('canvas'), version: 0 };
    painting.canvas.width = grid.width;
    painting.canvas.height = grid.height;
    painting.canvas.getContext('2d')!.putImageData(new ImageData(paint(), grid.width, grid.height), 0, 0);
    this.kept.set(id, { painting, from });
    return painting;
  }

  /** Lets go of what is not on the list. */
  keepOnly(ids: (string | number)[]): void {
    for (const id of this.kept.keys()) if (!ids.includes(id)) this.kept.delete(id);
  }
}

/** Pictures laid over the map, from the bottom up. Redrawing keeps the same canvas so that the map does not flicker. */
class Overlay {
  private canvas: HTMLCanvasElement | null = null;
  private pieces: Piece[] = [];
  private grid: Grid | null = null;
  private line: number | null = null;
  constructor(
    private readonly id: string,
    /** The layers that must stay above this one. The first that exists is used. */
    private readonly under: string[],
  ) {}

  /** The line is where the screen is split, in pixels from the left. */
  set(grid: Grid, pieces: Piece[], line: number | null): void {
    const same = this.grid === grid && this.line === line && this.pieces.length === pieces.length && pieces.every((p, i) => p.picture === this.pieces[i].picture && p.grid === this.pieces[i].grid && p.opacity === this.pieces[i].opacity && p.blend === this.pieces[i].blend && p.side === this.pieces[i].side);
    if (same) return;
    this.pieces = pieces;
    if (!this.canvas || this.grid !== grid) {
      this.remove();
      this.pieces = pieces;
      this.canvas = document.createElement('canvas');
      this.canvas.width = grid.width;
      this.canvas.height = grid.height;
      this.grid = grid;
      this.paint(line);
      map!.addSource(this.id, { type: 'canvas', canvas: this.canvas, coordinates: gridCorners(grid), animate: false });
      map!.addLayer({ id: this.id, type: 'raster', source: this.id, paint: { 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } }, this.under.find((l) => map!.getLayer(l)));
    } else {
      this.paint(line);
    }
    this.upload();
  }

  /** Moves the line of the split screen. */
  cut(line: number | null): void {
    if (!this.canvas || (this.pieces.every((p) => p.side === 'both') && line === this.line)) return;
    const matters = this.pieces.some((p) => p.side !== 'both');
    if (matters) this.paint(line);
    this.line = line;
    if (matters) this.upload();
  }

  private paint(line: number | null): void {
    this.line = line;
    const c = this.canvas!.getContext('2d')!;
    const g = this.grid!;
    c.clearRect(0, 0, g.width, g.height);
    c.imageSmoothingEnabled = false;
    for (const p of this.pieces) {
      c.save();
      if (p.side !== 'both' && line !== null) this.clip(c, line, p.side);
      c.globalAlpha = p.opacity;
      c.globalCompositeOperation = blending(p.blend).draw;
      c.drawImage(p.picture.canvas, ...placeOn(g, p.grid));
      c.restore();
    }
  }

  private clip(c: CanvasRenderingContext2D, line: number, side: 'left' | 'right'): void {
    const g = this.grid!;
    const { fromLngLat } = converter(g.proj);
    const h = map!.getContainer().clientHeight;
    const far = line + map!.getContainer().clientWidth * (side === 'right' ? 3 : -3);
    c.beginPath();
    [[line, -h], [far, -h], [far, 2 * h], [line, 2 * h]].forEach(([sx, sy], i) => {
      const at = map!.unproject([sx, sy]);
      const [mx, my] = fromLngLat(at.lng, at.lat);
      const [px, py] = [(mx - g.left) / g.resX, (g.top - my) / g.resY];
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    });
    c.closePath();
    c.clip();
  }

  private upload(): void {
    const src = map!.getSource(this.id) as CanvasSource | undefined;
    // Playing for a moment copies the canvas to the graphics card.
    src?.play();
    map!.once('render', () => src?.pause());
    map!.triggerRepaint();
  }

  opacity(v: number): void {
    if (map!.getLayer(this.id)) map!.setPaintProperty(this.id, 'raster-opacity', v);
  }

  remove(): void {
    if (map!.getLayer(this.id)) map!.removeLayer(this.id);
    if (map!.getSource(this.id)) map!.removeSource(this.id);
    this.canvas = this.grid = null;
    this.pieces = [];
  }
}

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

const boxFeature = (b: LngLatBox): GeoJSON.Feature => ({
  type: 'Feature',
  properties: {},
  geometry: { type: 'Polygon', coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] },
});

/** The parts that draw one of the user's own layers, from the lowest to the topmost. */
const OWN_PARTS = ['fill', 'halo', 'line', 'point', 'mark', 'label'] as const;
type OwnPart = (typeof OWN_PARTS)[number];
const ownPart = (id: number, part: OwnPart): string => `own ${id} ${part}`;
const ownSource = (id: number, part?: OwnPart): string => (part === 'label' ? `own ${id} labels` : `own ${id}`);

const NOT_POINTS: maplibregl.FilterSpecification = ['!=', ['geometry-type'], 'Point'];
const POINTS: maplibregl.FilterSpecification = ['==', ['geometry-type'], 'Point'];
/** Points shrink as the map moves away, or they would hide each other and the ground. Each value is for a point of full size. */
const byZoom = (v: number): maplibregl.ExpressionSpecification => ['interpolate', ['linear'], ['zoom'], 6, v * 0.55, 13, v];

/** One part of a layer in the words of the map. */
function ownLook(l: s.OwnLayer, part: OwnPart): Pick<maplibregl.AddLayerObject & { filter?: maplibregl.FilterSpecification }, 'type' | 'filter'> & { layout: Record<string, unknown>; paint: Record<string, unknown> } {
  const visible = (on: boolean): 'visible' | 'none' => (l.shown && on ? 'visible' : 'none');
  const wide = (width: number): number | maplibregl.ExpressionSpecification => (l.fields ? ['interpolate', ['linear'], ['zoom'], 11, width * 0.3, 13, width * FIELDS_AFAR, 15, width] : width);
  const line = (width: number): Record<string, unknown> => ({ 'line-width': wide(width), 'line-dasharray': dashes(l.stroke, l.width)?.map((d) => d / width) });
  const round = { 'line-join': 'round', 'line-cap': 'round' };
  switch (part) {
    case 'fill':
      // Even an open area has one, because it lets the pointer find the area anywhere inside it.
      return { type: 'fill', filter: ['==', ['geometry-type'], 'Polygon'], layout: { visibility: visible(true) }, paint: { 'fill-color': fillOf(l), 'fill-opacity': l.fillStrength } };
    case 'halo':
      return { type: 'line', filter: NOT_POINTS, layout: { visibility: visible(l.width > 0), ...round }, paint: { 'line-color': EDGE.color, 'line-opacity': EDGE.lineStrength, ...line(l.width + edgeOf(l)) } };
    case 'line':
      return { type: 'line', filter: NOT_POINTS, layout: { visibility: visible(l.width > 0), ...round }, paint: { 'line-color': l.color, ...line(l.width) } };
    case 'point':
      return { type: 'circle', filter: POINTS, layout: { visibility: visible(l.mark === 'circle') }, paint: { 'circle-radius': byZoom(l.size / 2), 'circle-color': l.color, 'circle-stroke-color': EDGE.color, 'circle-stroke-width': EDGE.mark } };
    case 'mark': {
      const scale = l.size / 2 / MARK_RADIUS;
      return {
        type: 'symbol',
        filter: POINTS,
        layout: { visibility: visible(l.mark !== 'circle'), 'icon-image': `mark ${l.mark}`, 'icon-size': byZoom(scale), 'icon-allow-overlap': true, 'icon-ignore-placement': true },
        // The picture of a mark knows only 6 pixels around it, so the edge of a very small one is thinner.
        paint: { 'icon-color': l.color, 'icon-halo-color': EDGE.color, 'icon-halo-width': ['interpolate', ['linear'], ['zoom'], 6, Math.min(EDGE.mark, 5 * scale * 0.55), 13, Math.min(EDGE.mark, 5 * scale)] },
      };
    }
    case 'label': {
      const aside = l.size / 2 / LABEL.size + 0.35;
      const anchor = ['case', ['get', 'beside'], 'left', 'center'];
      const drawn = { 'icon-image': ['case', ['get', 'drawn'], ['concat', LABEL_PICTURE, ['get', 'text']], ''], 'icon-anchor': anchor, 'icon-offset': ['case', ['get', 'beside'], ['literal', [aside * LABEL.size - LABEL_ROOM, 0]], ['literal', [0, 0]]] };
      return {
        type: 'symbol',
        layout: { visibility: visible(l.labels !== 'none'), ...drawn, 'text-field': ['case', ['get', 'drawn'], '', ['get', 'text']], 'text-font': ['Figtree Variable'], 'text-size': LABEL.size, 'text-anchor': anchor, 'text-offset': ['case', ['get', 'beside'], ['literal', [aside, 0]], ['literal', [0, 0]]], 'text-justify': 'auto' },
        paint: { 'text-color': LABEL.color, 'text-halo-color': LABEL.halo, 'text-halo-width': LABEL.haloWidth },
      };
    }
  }
}

/** What the names of such pictures begin with. The map asks for each one when it first needs it. */
const LABEL_PICTURE = 'label ';
/** Room around the letters for their light edge. */
const LABEL_ROOM = 3;

/** A label that the browser wrote, in the look of the others. */
function labelPicture(text: string): { picture: ImageData; pixelRatio: number } {
  const pixelRatio = Math.max(2, Math.ceil(window.devicePixelRatio));
  const c = document.createElement('canvas').getContext('2d')!;
  const font = `${LABEL.size}px "Figtree Variable", system-ui, sans-serif`;
  c.font = font;
  const high = LABEL.size * 1.7;
  c.canvas.width = Math.ceil((c.measureText(text).width + LABEL_ROOM * 2) * pixelRatio);
  c.canvas.height = Math.ceil((high + LABEL_ROOM * 2) * pixelRatio);
  c.scale(pixelRatio, pixelRatio);
  Object.assign(c, { font, textAlign: 'left', textBaseline: 'middle', lineJoin: 'round', lineWidth: LABEL.haloWidth * 2, strokeStyle: LABEL.halo, fillStyle: LABEL.color });
  // Text from right to left would otherwise begin at the other end.
  c.direction = 'ltr';
  c.strokeText(text, LABEL_ROOM, LABEL_ROOM + high / 2);
  c.fillText(text, LABEL_ROOM, LABEL_ROOM + high / 2);
  return { picture: c.getImageData(0, 0, c.canvas.width, c.canvas.height), pixelRatio };
}

/** Lays the user's own points, lines and areas over the pictures and results. */
function ownLayers(m: MapLibre): () => void {
  const drawn = new Map<number, s.OwnLayer>();
  for (const mark of MARKS) if (mark !== 'circle') m.addImage(`mark ${mark}`, markPicture(mark), { sdf: true });
  // Not in the event `styleimagemissing`: by then the map has given up on the picture, and often never draws it.
  m.setMissingStyleImageResolver((id) => {
    if (!id.startsWith(LABEL_PICTURE) || m.hasImage(id)) return;
    const { picture, pixelRatio } = labelPicture(id.slice(LABEL_PICTURE.length));
    m.addImage(id, picture, { pixelRatio });
  });
  const remove = (id: number): void => {
    for (const p of OWN_PARTS) m.removeLayer(ownPart(id, p));
    for (const source of [ownSource(id), ownSource(id, 'label')]) m.removeSource(source);
    drawn.delete(id);
  };
  const shapes = (l: s.OwnLayer): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features: l.features.map((f) => ({ type: 'Feature', properties: { name: f.name }, geometry: f.shape })) });
  const labels = (l: s.OwnLayer): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features: labelsOf(l).map(({ text, at, beside }) => ({ type: 'Feature', properties: { text, beside, drawn: needsShaping(text) }, geometry: { type: 'Point', coordinates: at } })) });
  const add = (l: s.OwnLayer): void => {
    // Labels lie over the shapes of every file, so that no filled area hides them. Field boundaries lie below every file.
    const over = [...drawn.keys()].map((id) => ownPart(id, l.fields ? OWN_PARTS[0] : 'label'))[0] ?? 'area-halo';
    m.addSource(ownSource(l.id), { type: 'geojson', data: shapes(l), tolerance: 0.2 });
    m.addSource(ownSource(l.id, 'label'), { type: 'geojson', data: labels(l) });
    for (const p of OWN_PARTS) {
      const { type, filter, layout, paint } = ownLook(l, p);
      const given = Object.fromEntries(Object.entries(paint).filter(([, v]) => v !== undefined));
      m.addLayer({ id: ownPart(l.id, p), type, source: ownSource(l.id, p), ...(filter && { filter }), layout, paint: given } as maplibregl.AddLayerObject, p === 'label' ? 'area-halo' : over);
    }
  };
  const change = (old: s.OwnLayer, l: s.OwnLayer): void => {
    if (old.features !== l.features) (m.getSource(ownSource(l.id)) as GeoJSONSource).setData(shapes(l));
    if (old.features !== l.features || old.labels !== l.labels) (m.getSource(ownSource(l.id, 'label')) as GeoJSONSource).setData(labels(l));
    for (const p of OWN_PARTS) {
      const [was, now] = [ownLook(old, p), ownLook(l, p)];
      const changed = (kind: 'layout' | 'paint') => Object.entries(now[kind]).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(was[kind][k])) as [never, never][];
      for (const [k, v] of changed('layout')) m.setLayoutProperty(ownPart(l.id, p), k, v);
      for (const [k, v] of changed('paint')) m.setPaintProperty(ownPart(l.id, p), k, v);
    }
  };
  return effect(() => {
    const all = s.ownLayers.value;
    for (const id of [...drawn.keys()]) if (!all.some((l) => l.id === id)) remove(id);
    for (const l of all) {
      const old = drawn.get(l.id);
      if (old === l) continue;
      if (old) change(old, l);
      else add(l);
      drawn.set(l.id, l);
    }
  });
}

/** Names of the user's own features under the pointer, the topmost first. */
function ownNamesAt(m: MapLibre, { x, y }: { x: number; y: number }): string[] {
  const layers = s.ownLayers.value.filter((l) => l.shown).flatMap((l) => OWN_PARTS.filter((p) => p !== 'halo' && p !== 'label').map((p) => ownPart(l.id, p))).filter((id) => m.getLayer(id));
  if (!layers.length) return [];
  const found = m.queryRenderedFeatures([[x - 4, y - 4], [x + 4, y + 4]], { layers }).map((f) => String(f.properties.name ?? ''));
  return [...new Set(found.filter(Boolean))].slice(0, 4);
}

function start(container: HTMLElement): () => void {
  map = new maplibregl.Map({
    container,
    center: [60, 22],
    zoom: 1.8,
    maxZoom: 21,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    attributionControl: false,
    style: {
      version: 8,
      sources: Object.fromEntries(BASEMAPS.map((b) => [`base ${b.id}`, { type: 'raster', tiles: [b.tiles], tileSize: 256, maxzoom: b.maxzoom, attribution: b.credit }])),
      layers: [
        { id: 'ground', type: 'background', paint: { 'background-color': '#e9efee' } },
        ...BASEMAPS.map((b): maplibregl.LayerSpecification => ({ id: `base ${b.id}`, type: 'raster', source: `base ${b.id}`, layout: { visibility: b.id === s.background.peek() ? 'visible' : 'none' }, paint: b.paint })),
      ],
    },
  });
  const m = map;
  m.touchZoomRotate.disableRotation();
  m.keyboard.disableRotation();
  m.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
  m.addControl(new maplibregl.ScaleControl({ maxWidth: 120 }), 'bottom-right');
  if (import.meta.env.MODE !== 'production' || new URLSearchParams(location.search).has('debug')) Object.assign(window, { findspotMap: m });

  const cleanups: (() => void)[] = [];
  const pictures = new Paintings();
  const results = new Paintings();
  /** The picture itself, or one on each side of a split screen. */
  const picturePieces = (scene: Scene, f: { left: s.Face; right: s.Face }): Piece[] => {
    const { grid } = scene;
    const paint = (side: 'left' | 'right'): Painting => {
      const { picture, view } = f[side];
      const shown = picture === 'second' ? s.second.value!.scene : scene;
      return pictures.get(side, grid, [shown, viewKey(view), s.brightness.value, s.hideCloud.value, s.clip.value], () => renderView(shown, viewOn(shown, view), s.brightness.value, s.hideCloud.value, s.clip.value));
    };
    const plain = { opacity: 1, blend: 'normal' as const };
    if (!f.left.base && !f.right.base && f.left.picture === f.right.picture && viewKey(f.left.view) === viewKey(f.right.view)) return [{ ...plain, picture: paint('left'), grid, side: 'both' }];
    // Where a side shows a basemap, no picture lies over it.
    return (['left', 'right'] as const).filter((x) => !f[x].base).map((side) => ({ ...plain, picture: paint(side), grid, side }));
  };
  const image = new Overlay('image', ['result', 'own']);
  const found = new Overlay('result', ['own']);

  const topmost = BASEMAPS[BASEMAPS.length - 1].id;
  /** The side of the line that keeps the topmost basemap, or null while both sides have the same one. */
  let keep: 'left' | 'right' | null = null;

  m.on('load', () => {
    // MapLibre cannot cut a layer in two, so one step before the topmost basemap closes half of the screen to drawing, and one step after it opens that half again.
    const step = (id: string, render: (gl: WebGLRenderingContext | WebGL2RenderingContext) => void): maplibregl.CustomLayerInterface => ({ id, type: 'custom', render });
    m.addLayer(step('cut', (gl) => {
      const line = lineX();
      if (!keep || line === null) return;
      const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
      const at = Math.min(w, Math.max(0, Math.round((line / m.getContainer().clientWidth) * w)));
      gl.enable(gl.SCISSOR_TEST);
      if (keep === 'left') gl.scissor(0, 0, at, h);
      else gl.scissor(at, 0, w - at, h);
    }), `base ${topmost}`);
    m.addLayer(step('whole', (gl) => gl.disable(gl.SCISSOR_TEST)));
    m.addSource('area', { type: 'geojson', data: EMPTY });
    // Draws nothing. It marks the place between the pictures below and the user's own layers above.
    m.addLayer({ id: 'own', type: 'line', source: 'area', layout: { visibility: 'none' } });
    // The outline of the study area lies over dark forest as often as over bright fields.
    m.addLayer({ id: 'area-halo', type: 'line', source: 'area', filter: ['has', 'outline'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': 6, 'line-opacity': 0.75 } });
    // Beside an outline, the box around it matters less.
    m.addLayer({ id: 'area-line', type: 'line', source: 'area', paint: { 'line-color': '#0b6f76', 'line-width': ['case', ['has', 'outline'], 3, 2], 'line-opacity': ['case', ['has', 'aside'], 0.45, 1] } });
    m.addSource('drawing', { type: 'geojson', data: EMPTY });
    m.addLayer({ id: 'drawing-fill', type: 'fill', source: 'drawing', paint: { 'fill-color': '#0d7f86', 'fill-opacity': 0.16 } });
    m.addLayer({ id: 'drawing-line', type: 'line', source: 'drawing', paint: { 'line-color': '#0b6f76', 'line-width': 2 } });
    m.addSource('wanted', { type: 'geojson', data: EMPTY });
    m.addLayer({ id: 'wanted-edge', type: 'line', source: 'wanted', paint: { 'line-color': '#12282d', 'line-width': 5, 'line-opacity': 0.7 } });
    m.addLayer({ id: 'wanted', type: 'line', source: 'wanted', paint: { 'line-color': SPOTLIGHT, 'line-width': 2.5 } });
    m.addSource('examples', { type: 'geojson', data: EMPTY });
    m.addLayer({ id: 'examples', type: 'circle', source: 'examples', paint: { 'circle-radius': 6, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });

    cleanups.push(
      effect(() => {
        const b = s.area.value;
        const areas = s.studyArea.value?.areas ?? [];
        const box = b && { ...boxFeature(b), properties: areas.length ? { aside: true } : {} };
        const outline: GeoJSON.Feature = { type: 'Feature', properties: { outline: true }, geometry: { type: 'MultiPolygon', coordinates: areas } };
        (m.getSource('area') as GeoJSONSource).setData({ type: 'FeatureCollection', features: [...(box ? [box] : []), ...(areas.length ? [outline] : [])] });
      }),
      effect(() => {
        const { left, right } = s.behind.value;
        for (const { id } of BASEMAPS) m.setLayoutProperty(`base ${id}`, 'visibility', id === left || id === right ? 'visible' : 'none');
        // The upper of two basemaps is cut at the line, so that the lower one shows on the other side.
        keep = left === right ? null : left === topmost ? 'left' : 'right';
        m.triggerRepaint();
      }),
      effect(() => {
        const scene = s.scene.value;
        const f = s.faces.value;
        if (!scene || !f) return image.remove();
        image.set(scene.grid, picturePieces(scene, f), lineX());
        image.opacity(s.imageOpacity.peek());
      }),
      effect(() => {
        const f = s.faces.value;
        // A layer that blends needs the picture on its own canvas, and then this one would only shine through.
        image.opacity(f && blends(f) ? 0 : s.imageOpacity.value);
      }),
      effect(() => {
        const scene = s.scene.value;
        const f = s.faces.value;
        if (!scene || !f) {
          results.keepOnly([]);
          return found.remove();
        }
        const { left, right } = f;
        results.keepOnly(s.layers.value.flatMap((l) => [l.id, `unsure ${l.id}`, `main ${l.id}`, `second ${l.id}`]));
        const working = s.step.value === 'analyse';
        const piece = (l: s.Layer, { picture, unsure }: s.Face, side: Piece['side'], noShade: boolean): Piece | null => {
          const { blend } = l;
          // Relief, trees and copies of the picture belong to the picture, so they fade to the map with it.
          const opacity = s.isResult(l) ? l.opacity : l.opacity * s.imageOpacity.value;
          if (l.kind === 'relief') {
            const land = seenLand(l);
            if (!land) return null;
            const { from, paint } = reliefPainting(l, land);
            return { picture: results.get(l.id, land.grid, from, paint), grid: land.grid, opacity, blend, side };
          }
          if (l.kind === 'trees') {
            const canopy = seenTrees(l);
            if (!canopy) return null;
            const { from, paint } = treesPainting(l, canopy);
            return { picture: results.get(l.id, canopy.grid, from, paint), grid: canopy.grid, opacity, blend, side };
          }
          if (l.kind === 'picture') {
            const { grid, from, paint } = viewPainting(l, picture);
            return { picture: results.get(`${picture} ${l.id}`, grid, from, paint), grid, opacity, blend, side };
          }
          const layer = s.styleOf(l);
          const r = seenResult(l);
          const mine = working && Boolean(l.result.outlines);
          const painting = results.get(unsure ? `unsure ${l.id}` : l.id, r.grid, [r, l.onlyClass, l.topShare, l.showUnreliable, l.showPlain, unsure, layer, mine, noShade], () => renderResult(r, { like: l.result, only: l.onlyClass, topShare: l.topShare, showUnreliable: l.showUnreliable, showPlain: l.showPlain, onlyUnreliable: unsure, layer, working: mine, noShade }));
          return { picture: painting, grid: r.grid, opacity, blend, side };
        };
        /** From the lowest to the topmost, because that is the order of painting. */
        const paint = (face: s.Face, side: Piece['side']): Piece[] =>
          face.layers
            .map((l, i) => piece(l, face, side, face.layers.slice(i + 1).some(s.isResult)))
            .filter((p) => p !== null)
            .reverse();
        const same = left.unsure === right.unsure && left.layers.length === right.layers.length && left.layers.every((l, i) => l === right.layers[i]) && (left.picture === right.picture || !left.layers.some((l) => l.kind === 'picture'));
        const pieces = same ? paint(left, 'both') : [...paint(left, 'left'), ...paint(right, 'right')];
        if (!pieces.length) return found.remove();
        const base = blends(f) ? picturePieces(scene, f).map((p) => ({ ...p, opacity: s.imageOpacity.value })) : [];
        found.set(canvasGrid(scene.grid, pieces.map((p) => p.grid)), [...base, ...pieces], lineX());
      }),
      effect(() => {
        // The map names those whose work is on it.
        const credit = (id: string, wanted: boolean, attribution: string): void => {
          if (wanted === Boolean(m.getSource(id))) return;
          if (wanted) {
            m.addSource(id, { type: 'geojson', data: EMPTY, attribution });
            m.addLayer({ id, type: 'line', source: id }, 'own');
          } else {
            m.removeLayer(id);
            m.removeSource(id);
          }
        };
        const on = (kind: s.Layer['kind']): boolean => s.layers.value.some((l) => l.kind === kind && l.shown && isReady(l));
        credit('heights', on('relief'), `Heights: <a href="${HEIGHTS_CREDIT.url}">${HEIGHTS_CREDIT.name}</a>`);
        credit('trees', on('trees'), `Tree heights: <a href="${TREES_CREDIT.url}">${TREES_CREDIT.name}</a>, imagery © 2016 Vantor`);
        credit('fields', s.ownLayers.value.some((l) => l.fields && l.shown && l.features.length > 0), `Fields: <a href="${FIELDS_CREDIT.url}">${FIELDS_CREDIT.name}</a>, CC BY 4.0`);
        credit('prints', s.results.value.some((l) => l.result.credit && s.onMap.value.includes(l.id)), `Fingerprints: <a href="${PRINTS_CREDIT.url}">AlphaEarth Foundations</a>, Google and Google DeepMind`);
      }),
      effect(() => {
        void s.divider.value;
        image.cut(lineX());
        found.cut(lineX());
        if (keep) m.triggerRepaint();
      }),
      effect(() => {
        const colours = new Map(s.teachClasses.value.map((c) => [c.id, c.color]));
        const show = s.openMethod.value === 'teach' && s.step.value === 'analyse' && s.methodFace.value === 'explain';
        (m.getSource('examples') as GeoJSONSource).setData({
          type: 'FeatureCollection',
          features: !show ? [] : s.examples.value.map((e) => ({ type: 'Feature', properties: { color: colours.get(e.classId) ?? '#000' }, geometry: { type: 'Point', coordinates: e.at } })),
        });
      }),
      effect(() => {
        const show = s.step.value === 'analyse' ? s.openMethod.value === 'alike' || (s.openMethod.value === 'named' && s.askBy.value === 'example') : s.step.value === 'save' && s.result.value?.method === 'alike';
        (m.getSource('wanted') as GeoJSONSource).setData({ type: 'FeatureCollection', features: show ? s.wanted.value.map((w) => boxFeature(w.box)) : [] });
      }),
      ownLayers(m),
      truthOnMap(m),
      markers(),
      drawing(m),
      effect(() => {
        // The model needs a lot of memory, so it runs only while Outline is open.
        if (s.openMethod.value !== 'outline') stopOutliner();
        if (s.openMethod.value !== 'named') stopNamer();
      }),
      effect(() => {
        // Another view is another picture to the model.
        void [s.view.value, s.brightness.value, s.clip.value, s.hideCloud.value, s.mapMode.value];
        lookSoon();
      }),
    );
    m.on('moveend', lookSoon);
    const see = (): void => void (s.onScreen.value = visibleBox());
    m.on('moveend', see);
    see();
    // Fly only when the place changes. Another date of the same place keeps the view, so that the two can be compared.
    let last: LngLatBox | null = null;
    cleanups.push(
      effect(() => {
        const g = s.scene.value?.grid;
        if (!g) return void (last = null);
        const box = gridBox(g);
        const near = last?.every((v, i) => Math.abs(v - box[i]) < (box[i % 2 ? 3 : 2] - box[i % 2 ? 1 : 0]) * 0.03);
        if (!near) flyTo(box);
        last = box;
      }),
      effect(() => {
        // Beside the accuracy window there is no room for the credits on a small screen. They fold to their sign, as they do when the map is dragged.
        if (!a.open.value || window.innerWidth >= 1240) return;
        const credits = container.querySelector('.maplibregl-ctrl-attrib');
        credits?.classList.remove('maplibregl-compact-show');
        credits?.removeAttribute('open');
      }),
      effect(() => {
        // The list of layers takes room from the map or gives it back. A place that the user went to stays where it is.
        void docked.value;
        if (fitted && !a.open.peek()) flyTo(fitted);
      }),
    );
  });
  let soon = 0;
  const lookSoon = (): void => {
    window.clearTimeout(soon);
    if (s.mapMode.peek() === 'outline') soon = window.setTimeout(() => lookAhead(visibleBox()), 500);
  };
  // From here on the user decides what the map shows. A window that changes its size also moves the map, and does not count.
  const letGo = (): void => {
    if (!fitting) fitted = null;
  };
  m.on('zoomstart', letGo);
  m.on('dragstart', letGo);
  m.getCanvas().addEventListener('keydown', (e) => e.key.startsWith('Arrow') && letGo());
  m.on('move', () => {
    if (s.divider.peek() === null) return;
    image.cut(lineX());
    found.cut(lineX());
  });
  m.on('click', (e) => {
    if (truthClick(m, e)) return;
    const at: LngLat = [e.lngLat.lng, e.lngLat.lat];
    if (s.mapMode.value === 'teach' && s.teachActive.value !== null) {
      const near = nearestTo(e, s.examples.value);
      if (near !== null) removeExample(near);
      else addExampleAt(at);
    } else if (s.mapMode.value === 'material' || awaitingMaterial.value) {
      s.mapMode.value = 'material';
      const near = nearestTo(e, s.materialPlaces.value);
      if (near !== null) removePlace(near);
      else addMaterialAt(at);
    } else if (s.mapMode.value === 'pin') {
      s.pins.value = [...s.pins.value, { id: s.newId(), at, note: '' }];
      s.unsavedPins.value = true;
      s.mapMode.value = 'none';
    } else if (s.step.value === 'look' || readingSeason()) {
      readSpot(at);
    }
  });
  const nearestTo = (e: MapMouseEvent, places: { id: number; at: LngLat }[]): number | null => {
    for (const x of places) {
      const p = m.project(x.at);
      if (Math.hypot(p.x - e.point.x, p.y - e.point.y) < 9) return x.id;
    }
    return null;
  };
  const resize = new ResizeObserver(() => m.resize());
  resize.observe(container);
  return () => {
    window.clearTimeout(soon);
    cleanups.forEach((c) => c());
    resize.disconnect();
    m.remove();
    map = null;
  };
}

/** Whether anything on the map blends with what lies below it. */
const blends = ({ left, right }: { left: s.Face; right: s.Face }): boolean => [...left.layers, ...right.layers].some((l) => l.blend !== 'normal' && isReady(l));

/** Everything about a view that changes its picture. */
const viewKey = (v: View): string => JSON.stringify([v.id, v.bands, v.pair, v.measure, v.looks, v.style]);

/** Where the screen is split, in pixels from the left. */
function lineX(): number | null {
  const d = s.divider.peek();
  return d === null || !map ? null : d * map.getContainer().clientWidth;
}

/** Splits the screen in the middle of what can be seen of the map. */
export function middleOfMap(): number {
  const { left } = panelPadding();
  return (left + window.innerWidth - dockWidth.peek()) / 2 / window.innerWidth;
}

/** Letters and colours for the places being read. The colours stay apart for colour-blind readers, and the letters say the same. */
export const LETTERS = ['A', 'B', 'C', 'D'];
export const SPOT_COLOURS = ['#1668c7', '#c2570c', '#0a8463', '#a02a7a'];

const within = ([x, y]: LngLat, [west, south, east, north]: LngLatBox): boolean => x >= west && x <= east && y >= south && y <= north;

/** The place the user searched for, if the open image shows it. */
export function placeInView(): { name: string; at: LngLat } | null {
  const found = s.foundPlace.value;
  return found && s.scene.value && within(found.at, gridBox(s.scene.value.grid)) ? found : null;
}

/** Numbered places from the result, the person's own pins, and the places being read. */
function markers(): () => void {
  const shown: maplibregl.Marker[] = [];
  const add = (at: LngLat, className: string, text: string, label: string, colour = '', anchor?: maplibregl.PositionAnchor, offset?: maplibregl.PointLike): void => {
    const el = document.createElement('div');
    el.className = className;
    el.textContent = text;
    if (colour) el.style.background = colour;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', label);
    shown.push(new maplibregl.Marker({ element: el, anchor: anchor ?? (className.includes('pin') ? 'bottom' : 'center'), offset }).setLngLat(at).addTo(map!));
  };
  return effect(() => {
    shown.splice(0).forEach((x) => x.remove());
    const late = s.step.value === 'analyse' || s.step.value === 'save';
    const judging = s.result.value?.method === 'alike';
    const traced = s.over.value === 'result' && s.results.value.some((l) => l.result.method === 'outline' && s.onMap.value.includes(l.id));
    const named = s.over.value === 'result' && s.layer.value && s.onMap.value.includes(s.layer.value.id) && s.layer.value.result.naming ? s.layer.value.result : null;
    // While another method is being set up, the places on the map would be answers to an older question. Without their layer they would say nothing.
    const older = s.step.value === 'analyse' && s.openMethod.value !== s.result.value?.method && (judging || s.openMethod.value !== null);
    if (late && !older && (judging || s.layer.value?.shown)) {
      for (const p of s.spots.value) {
        const label = `Place ${p.id}${p.verdict ? `, ${p.verdict}` : ''}`;
        // The number would hide something small, so there it stands at the upper right.
        if (p.about) add(p.lngLat, 'spot-mark beside', String(p.id), label, '', 'bottom-left', [4, -4]);
        else add(p.lngLat, `spot-mark ${p.verdict ?? ''}`, String(p.id), label);
      }
    }
    if (late) s.pins.value.forEach((p, i) => add(p.at, 'pin-mark', String.fromCharCode(65 + (i % 26)), `Your pin ${String.fromCharCode(65 + (i % 26))}`));
    if (late && traced) {
      s.outlines.value.forEach((o, i) => {
        const { left, top, width } = o.piece;
        const place = (x: number, y: number): LngLat => converter(o.grid.proj).toLngLat(o.grid.left + x * o.grid.resX, o.grid.top - y * o.grid.resY);
        add(place(left + width / 2, top), 'outline-mark', String(i + 1), `${o.name}, number ${i + 1}`, '', 'bottom');
        if (o.id === s.outlineActive.value && s.mapMode.value === 'outline') for (const c of o.clicks) add(place(c.x, c.y), `click-mark ${c.add ? 'more' : 'less'}`, c.add ? '+' : '−', c.add ? 'Added here' : 'Taken away here');
      });
    }
    if (late && !older && named) {
      const { grid } = named;
      const { toLngLat } = converter(grid.proj);
      named.outlines!.list.slice(0, MOST_NUMBERS).forEach(({ piece: p }, i) => add(toLngLat(grid.left + (p.left + p.width / 2) * grid.resX, grid.top - p.top * grid.resY), 'outline-mark', String(i + 1), `Place ${i + 1}`, '', 'bottom'));
    }
    if (s.step.value === 'analyse' && s.openMethod.value === 'material' && s.methodFace.value === 'explain') materialReadings.value.list.forEach((x, i) => add(x.at, 'spot-mark small', String(i + 1), `Click ${i + 1} on the material`, MATERIAL_COLOUR));
    const found = placeInView();
    if (found && s.markPlace.value && s.step.value !== 'place') add(found.at, 'place-mark', found.name, `${found.name}, the place you searched for`, '', 'left', [-6, 0]);
    if (s.step.value === 'look' || readingSeason()) s.spotReadings.value.forEach((r, i) => add(r.at, 'spot-mark', LETTERS[i], `Spot ${LETTERS[i]}`, SPOT_COLOURS[i]));
  });
}

/** Drag to draw a box. */
function drawing(m: MapLibre): () => void {
  let from: LngLat | null = null;
  let start: { x: number; y: number } | null = null;
  /** Dragging draws a box, unless the user asked to move the map. */
  const boxing = (): boolean => s.mapMode.value === 'draw' || (tracing() && !s.outlineMoving.value);
  const tracing = (): boolean => s.mapMode.value === 'outline' || s.mapMode.value === 'alike';
  const src = (): GeoJSONSource => m.getSource('drawing') as GeoJSONSource;
  const box = (a: LngLat, b: LngLat): LngLatBox => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  const down = (e: MapMouseEvent | MapTouchEvent): void => {
    if (!boxing() || ('button' in e.originalEvent && e.originalEvent.button !== 0)) return;
    if ('points' in e && e.points.length > 1) return;
    e.preventDefault();
    from = [e.lngLat.lng, e.lngLat.lat];
    start = e.point;
  };
  /** A hand that shakes a little while it clicks has not drawn a box. */
  const isClick = (e: MapMouseEvent | MapTouchEvent): boolean => s.mapMode.value === 'outline' && Math.hypot(e.point.x - start!.x, e.point.y - start!.y) < 6;
  const move = (e: MapMouseEvent | MapTouchEvent): void => {
    if (from && !isClick(e)) src().setData({ type: 'FeatureCollection', features: [boxFeature(box(from, [e.lngLat.lng, e.lngLat.lat]))] });
  };
  const up = (e: MapMouseEvent | MapTouchEvent): void => {
    if (!from) return;
    const b = box(from, [e.lngLat.lng, e.lngLat.lat]);
    const click = isClick(e);
    from = null;
    src().setData(EMPTY);
    if (s.mapMode.value === 'outline') {
      const { shiftKey, altKey } = e.originalEvent;
      return void (click ? traceAt([e.lngLat.lng, e.lngLat.lat], shiftKey ? 'add' : altKey ? 'less' : 'judge') : traceBox(b));
    }
    if (s.mapMode.value === 'alike') {
      if (Math.hypot(e.point.x - start!.x, e.point.y - start!.y) < 6) return sayOnMap('Press and drag, from one corner to the other');
      return addWanted(b);
    }
    const a = m.project([b[0], b[3]]);
    const z = m.project([b[2], b[1]]);
    if (Math.abs(z.x - a.x) < 12 || Math.abs(z.y - a.y) < 12) return;
    setArea(b, '');
    flyTo(b);
  };
  const stop = effect(() => {
    if (!tracing()) s.outlineMoving.value = false;
    const on = boxing();
    m.getCanvas().style.cursor = s.outlineMoving.value ? 'grab' : s.mapMode.value !== 'none' || awaitingMaterial.value ? 'crosshair' : s.step.value === 'look' || readingSeason() ? 'help' : '';
    if (on) m.dragPan.disable();
    else m.dragPan.enable();
    if (!on) {
      from = null;
      src().setData(EMPTY);
    }
  });
  /** True while the space bar is down. */
  let held = false;
  const key = (e: KeyboardEvent): void => {
    // What is being done on the map stops first. The next Escape closes the window that covers it.
    if (e.key === 'Escape' && s.mapMode.value !== 'none') s.mapMode.value = 'none';
    else if (e.key === 'Escape' && a.open.value && !document.querySelector('dialog[open]') && !(e.target as Element).closest?.('input:not([type=range], [type=checkbox]), select, textarea')) closeAccuracy();
    if ((e.target as Element).closest?.('input:not([type=range], [type=checkbox]), select, textarea')) return;
    if (e.key.toLowerCase() === 'z' && (e.ctrlKey || e.metaKey) && s.step.value === 'analyse' && !s.busy.value) {
      const undo = s.openMethod.value === 'teach' && s.methodFace.value === 'explain' ? undoExample : s.openMethod.value === 'material' && s.methodFace.value === 'explain' ? undoPlace : s.openMethod.value === 'outline' && s.methodFace.value === 'result' ? undoOutline : null;
      if (undo) {
        e.preventDefault();
        undo();
      }
    }
    // On a button, the space bar still presses the button.
    if (e.key === ' ' && tracing() && !(e.target as Element).closest?.('button, a, summary')) {
      e.preventDefault();
      if (!e.repeat) s.outlineMoving.value = held = true;
    }
    if (e.key.toLowerCase() === 'p' && !e.ctrlKey && !e.metaKey && !e.altKey) s.peeking.value = true;
  };
  const rest = (e: Event): void => {
    s.peeking.value = false;
    if (held && (!(e instanceof KeyboardEvent) || e.key === ' ')) s.outlineMoving.value = held = false;
  };
  m.on('mousedown', down);
  m.on('mousemove', move);
  m.on('mouseup', up);
  m.on('touchstart', down);
  m.on('touchmove', move);
  m.on('touchend', up);
  window.addEventListener('keydown', key);
  window.addEventListener('keyup', rest);
  window.addEventListener('blur', rest);
  return () => {
    stop();
    window.removeEventListener('keydown', key);
    window.removeEventListener('keyup', rest);
    window.removeEventListener('blur', rest);
  };
}

export function MapView() {
  const ref = useRef<HTMLDivElement>(null);
  const [under, setUnder] = useState<{ x: number; y: number; text: string[] } | null>(null);
  useEffect(() => {
    const stop = start(ref.current!);
    const m = map!;
    const look = (e: MapMouseEvent): void => {
      const f = s.faces.value;
      const side = f && s.mapMode.value === 'none' ? (e.point.x < (lineX() ?? 0) ? f.left : f.right) : null;
      const text = [...(s.mapMode.value === 'none' ? ownNamesAt(m, e.point) : []), ...(side ? [...describeAt([e.lngLat.lng, e.lngLat.lat], inSight(side.layers)), ...describeViews([e.lngLat.lng, e.lngLat.lat], side)] : [])];
      setUnder(text.length ? { x: e.point.x, y: e.point.y, text } : null);
    };
    m.on('mousemove', look);
    m.on('click', look);
    m.on('mouseout', () => setUnder(null));
    return stop;
  }, []);
  return (
    <>
      <div ref={ref} class="map" role="application" aria-label="Map" />
      {under && (
        <div class="under-pointer" style={{ left: `${under.x}px`, top: `${under.y}px` }}>
          {under.text.map((line) => (
            <div key={line}>{line}</div>
          ))}
        </div>
      )}
    </>
  );
}
