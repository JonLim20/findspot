import { effect } from '@preact/signals';
import * as maplibregl from 'maplibre-gl';
import { type CanvasSource, type GeoJSONSource, type Map as MapLibre, type MapMouseEvent, type MapTouchEvent } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef, useState } from 'preact/hooks';
import { addExampleAt, changeExamples, describeAt, readSpot, sayOnMap, setArea, undoExample } from '../actions';
import { converter, gridBox, gridCorners } from '../core/geo';
import { renderResult, renderView, SPOTLIGHT } from '../core/render';
import type { Grid, LngLat, LngLatBox } from '../core/types';
import { viewOn } from '../core/views';
import { addWanted } from '../alike';
import { lookAhead, stopOutliner, traceAt, traceBox, undoOutline } from '../outlining';
import * as s from '../state';

maplibregl.setWorkerUrl(workerUrl);

let map: MapLibre | null = null;

export function visibleBox(): LngLatBox | null {
  if (!map) return null;
  // The panel covers part of the map, so use only what the person can see.
  const pad = { ...panelPadding(), top: 32 };
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const pts = [map.unproject([pad.left, pad.top]), map.unproject([w - pad.right, h - pad.bottom])];
  return [Math.min(pts[0].lng, pts[1].lng), Math.min(pts[0].lat, pts[1].lat), Math.max(pts[0].lng, pts[1].lng), Math.max(pts[0].lat, pts[1].lat)];
}

function panelPadding(): { left: number; right: number; top: number; bottom: number } {
  const p = document.querySelector('.panel')?.getBoundingClientRect();
  if (!p) return { left: 24, right: 24, top: 24, bottom: 24 };
  const narrow = p.width > window.innerWidth * 0.8;
  return narrow ? { left: 16, right: 16, top: 64, bottom: Math.min(window.innerHeight - p.top + 12, window.innerHeight * 0.7) } : { left: p.right + 24, right: 64, top: 76, bottom: 40 };
}

export function flyTo(box: LngLatBox, animate = true): void {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  map?.fitBounds(box, { padding: panelPadding(), duration: animate && !calm ? 900 : 0, maxZoom: 19 });
}

export function flyToPoint(at: LngLat): void {
  if (!map) return;
  map.easeTo({ center: at, zoom: Math.max(map.getZoom(), 15), padding: panelPadding(), duration: 700 });
  map.once('moveend', () => map?.setPadding({ left: 0, right: 0, top: 0, bottom: 0 }));
}

let zoomGoal: number | null = null;
/** Quick clicks add up, because each starts from where the last one was heading. */
export function zoomBy(d: number): void {
  if (!map) return;
  const goal = Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), (zoomGoal ?? map.getZoom()) + d));
  map.easeTo({ zoom: goal, duration: 200 });
  zoomGoal = goal;
  map.once('moveend', () => (zoomGoal = null));
}

/** A picture laid over the map. Redrawing keeps the same canvas so that the map does not flicker. */
class Overlay {
  private canvas: HTMLCanvasElement | null = null;
  private pixels: HTMLCanvasElement | null = null;
  private grid: Grid | null = null;
  constructor(
    private readonly id: string,
    /** The layers that must stay above this one. The first that exists is used. */
    private readonly under: string[],
  ) {}

  set(grid: Grid, rgba: Uint8ClampedArray<ArrayBuffer>, cut: number | null): void {
    this.pixels ??= document.createElement('canvas');
    this.pixels.width = grid.width;
    this.pixels.height = grid.height;
    this.pixels.getContext('2d')!.putImageData(new ImageData(rgba, grid.width, grid.height), 0, 0);
    if (!this.canvas || this.grid !== grid) {
      this.remove(false);
      this.canvas = document.createElement('canvas');
      this.canvas.width = grid.width;
      this.canvas.height = grid.height;
      this.grid = grid;
      this.paint(cut);
      map!.addSource(this.id, { type: 'canvas', canvas: this.canvas, coordinates: gridCorners(grid), animate: false });
      map!.addLayer({ id: this.id, type: 'raster', source: this.id, paint: { 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } }, this.under.find((l) => map!.getLayer(l)));
    } else {
      this.paint(cut);
    }
    this.upload();
  }

  /** Shows only the part right of a line across the screen, at x pixels from the left. */
  cut(x: number | null): void {
    if (!this.canvas) return;
    this.paint(x);
    this.upload();
  }

  private paint(x: number | null): void {
    const c = this.canvas!.getContext('2d')!;
    const g = this.grid!;
    c.clearRect(0, 0, g.width, g.height);
    c.save();
    if (x !== null) {
      const { fromLngLat } = converter(g.proj);
      const h = map!.getContainer().clientHeight;
      const far = map!.getContainer().clientWidth * 3;
      const toPixel = (sx: number, sy: number): [number, number] => {
        const p = map!.unproject([sx, sy]);
        const [mx, my] = fromLngLat(p.lng, p.lat);
        return [(mx - g.left) / g.resX, (g.top - my) / g.resY];
      };
      c.beginPath();
      [[x, -h], [x + far, -h], [x + far, 2 * h], [x, 2 * h]].forEach(([sx, sy], i) => {
        const [px, py] = toPixel(sx, sy);
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      });
      c.closePath();
      c.clip();
    }
    c.drawImage(this.pixels!, 0, 0);
    c.restore();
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

  remove(forget = true): void {
    if (map!.getLayer(this.id)) map!.removeLayer(this.id);
    if (map!.getSource(this.id)) map!.removeSource(this.id);
    if (forget) this.canvas = this.grid = null;
  }
}

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

const boxFeature = (b: LngLatBox): GeoJSON.Feature => ({
  type: 'Feature',
  properties: {},
  geometry: { type: 'Polygon', coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] },
});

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
      sources: {
        streets: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' },
        satellite: {
          type: 'raster',
          tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg'],
          tileSize: 256,
          maxzoom: 14,
          attribution: '<a href="https://cloudless.eox.at">EOxCloudless</a> by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020)',
        },
      },
      layers: [
        { id: 'ground', type: 'background', paint: { 'background-color': '#e9efee' } },
        { id: 'streets', type: 'raster', source: 'streets', paint: { 'raster-saturation': -0.65, 'raster-contrast': -0.12, 'raster-brightness-min': 0.1 } },
        { id: 'satellite', type: 'raster', source: 'satellite', layout: { visibility: 'none' } },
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
  const image = new Overlay('image', ['result', 'area-line']);
  const found = new Overlay('result', ['area-line']);

  m.on('load', () => {
    m.addSource('area', { type: 'geojson', data: EMPTY });
    m.addLayer({ id: 'area-line', type: 'line', source: 'area', paint: { 'line-color': '#0b6f76', 'line-width': 2 } });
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
        (m.getSource('area') as GeoJSONSource).setData(b ? { type: 'FeatureCollection', features: [boxFeature(b)] } : EMPTY);
      }),
      effect(() => {
        m.setLayoutProperty('streets', 'visibility', s.background.value === 'map' ? 'visible' : 'none');
        m.setLayoutProperty('satellite', 'visibility', s.background.value === 'satellite' ? 'visible' : 'none');
      }),
      effect(() => {
        const scene = s.scene.value;
        const view = s.view.value;
        if (!scene || !view) return image.remove();
        const shown = s.under.value === 'second' ? s.second.value!.scene : scene;
        image.set(scene.grid, renderView(shown, viewOn(shown, view), s.brightness.value, s.hideCloud.value, s.clip.value), null);
        image.opacity(s.imageOpacity.peek());
      }),
      effect(() => image.opacity(s.imageOpacity.value)),
      effect(() => {
        const r = s.result.value;
        const over = s.over.value;
        if (!r || over === 'none') return found.remove();
        found.set(r.grid, renderResult(r, { only: s.onlyClass.value, topShare: s.topShare.value, showUnreliable: s.showUnreliable.value, onlyUnreliable: over === 'unsure', layer: s.styleOf(s.scoreOf(r)), working: s.step.value === 'analyse' }), dividerX());
        found.opacity(s.resultOpacity.peek());
      }),
      effect(() => found.opacity(s.resultOpacity.value)),
      effect(() => {
        void s.divider.value;
        found.cut(dividerX());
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
        const show = s.step.value === 'analyse' ? s.openMethod.value === 'alike' : s.step.value === 'save' && s.result.value?.method === 'alike';
        (m.getSource('wanted') as GeoJSONSource).setData({ type: 'FeatureCollection', features: show ? s.wanted.value.map((w) => boxFeature(w.box)) : [] });
      }),
      markers(),
      drawing(m),
      effect(() => {
        // The model needs a lot of memory, so it runs only while Outline is open.
        if (s.openMethod.value !== 'outline') stopOutliner();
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
    );
  });
  let soon = 0;
  const lookSoon = (): void => {
    window.clearTimeout(soon);
    if (s.mapMode.peek() === 'outline') soon = window.setTimeout(() => lookAhead(visibleBox()), 500);
  };
  m.on('move', () => {
    if (s.divider.peek() !== null) found.cut(dividerX());
  });
  m.on('click', (e) => {
    const at: LngLat = [e.lngLat.lng, e.lngLat.lat];
    if (s.mapMode.value === 'teach' && s.teachActive.value !== null) {
      const near = nearestExample(e);
      if (near !== null) changeExamples(s.examples.value.filter((x) => x.id !== near));
      else addExampleAt(at);
    } else if (s.mapMode.value === 'pin') {
      s.pins.value = [...s.pins.value, { id: s.newId(), at, note: '' }];
      s.unsavedPins.value = true;
      s.mapMode.value = 'none';
    } else if (s.step.value === 'look') {
      readSpot(at);
    }
  });
  const nearestExample = (e: MapMouseEvent): number | null => {
    for (const x of s.examples.value) {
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

function dividerX(): number | null {
  const d = s.divider.value;
  return d === null || !map ? null : d * map.getContainer().clientWidth;
}

/** Letters and colours for the places being read. The colours stay apart for colour-blind readers, and the letters say the same. */
export const LETTERS = ['A', 'B', 'C', 'D'];
export const SPOT_COLOURS = ['#1668c7', '#c2570c', '#0a8463', '#a02a7a'];

/** Numbered places from the result, the person's own pins, and the places being read. */
function markers(): () => void {
  const shown: maplibregl.Marker[] = [];
  const add = (at: LngLat, className: string, text: string, label: string, colour = '', anchor?: maplibregl.PositionAnchor): void => {
    const el = document.createElement('div');
    el.className = className;
    el.textContent = text;
    if (colour) el.style.background = colour;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', label);
    shown.push(new maplibregl.Marker({ element: el, anchor: anchor ?? (className.includes('pin') ? 'bottom' : 'center') }).setLngLat(at).addTo(map!));
  };
  return effect(() => {
    shown.splice(0).forEach((x) => x.remove());
    const late = s.step.value === 'analyse' || s.step.value === 'save';
    const judging = s.result.value?.method === 'alike';
    // While another method is being set up, the places on the map would be answers to an older question.
    if (late && !(judging && s.step.value === 'analyse' && s.openMethod.value !== 'alike')) for (const p of s.spots.value) add(p.lngLat, `spot-mark ${p.verdict ?? ''}`, String(p.id), `Place ${p.id}${p.verdict ? `, ${p.verdict}` : ''}`);
    if (late) s.pins.value.forEach((p, i) => add(p.at, 'pin-mark', String.fromCharCode(65 + (i % 26)), `Your pin ${String.fromCharCode(65 + (i % 26))}`));
    if (late && s.over.value === 'result' && s.result.value?.outlines) {
      s.outlines.value.forEach((o, i) => {
        const { left, top, width } = o.piece;
        const place = (x: number, y: number): LngLat => converter(o.grid.proj).toLngLat(o.grid.left + x * o.grid.resX, o.grid.top - y * o.grid.resY);
        add(place(left + width / 2, top), 'outline-mark', String(i + 1), `${o.name}, number ${i + 1}`, '', 'bottom');
        if (o.id === s.outlineActive.value && s.mapMode.value === 'outline') for (const c of o.clicks) add(place(c.x, c.y), `click-mark ${c.add ? 'more' : 'less'}`, c.add ? '+' : '−', c.add ? 'Added here' : 'Taken away here');
      });
    }
    if (s.step.value === 'look') s.spotReadings.value.forEach((r, i) => add(r.at, 'spot-mark', LETTERS[i], `Spot ${LETTERS[i]}`, SPOT_COLOURS[i]));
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
    m.getCanvas().style.cursor = s.outlineMoving.value ? 'grab' : s.mapMode.value !== 'none' ? 'crosshair' : s.step.value === 'look' ? 'help' : '';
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
    if (e.key === 'Escape' && s.mapMode.value !== 'none') s.mapMode.value = 'none';
    if ((e.target as Element).closest?.('input:not([type=range], [type=checkbox]), select, textarea')) return;
    if (e.key.toLowerCase() === 'z' && (e.ctrlKey || e.metaKey) && s.step.value === 'analyse' && !s.busy.value) {
      const undo = s.openMethod.value === 'teach' && s.methodFace.value === 'explain' ? undoExample : s.openMethod.value === 'outline' && s.methodFace.value === 'result' ? undoOutline : null;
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
  const [under, setUnder] = useState<{ x: number; y: number; text: string } | null>(null);
  useEffect(() => {
    const stop = start(ref.current!);
    const m = map!;
    const look = (e: MapMouseEvent): void => {
      const show = s.over.value !== 'none' && s.mapMode.value === 'none';
      const left = s.divider.value !== null && e.point.x < (dividerX() ?? 0);
      const text = show && !left ? describeAt([e.lngLat.lng, e.lngLat.lat]) : null;
      setUnder(text ? { x: e.point.x, y: e.point.y, text } : null);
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
          {under.text}
        </div>
      )}
    </>
  );
}
