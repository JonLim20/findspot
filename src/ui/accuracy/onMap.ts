import { effect } from '@preact/signals';
import type { FilterSpecification, GeoJSONSource, Map as MapLibre, MapMouseEvent } from 'maplibre-gl';
import * as a from '../../accuracy';
import { converter, lngLatToPixel } from '../../core/geo';
import { SPOTLIGHT } from '../../core/render';
import type { Grid, LngLat } from '../../core/types';
import * as m from '../../matrix';
import * as s from '../../state';

/** Places, check points and the area being drawn, on the map. */

type Features = GeoJSON.Feature[];
const point = (at: LngLat, properties: GeoJSON.GeoJsonProperties = {}): GeoJSON.Feature => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: at } });

/** The outline of one pixel. */
function pixelAt(g: Grid, at: LngLat): GeoJSON.Feature | null {
  const p = lngLatToPixel(g, at);
  if (!p) return null;
  const { toLngLat } = converter(g.proj);
  const corner = (dx: number, dy: number): LngLat => toLngLat(g.left + (p.col + dx) * g.resX, g.top - (p.row + dy) * g.resY);
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1), corner(0, 0)]] } };
}

/** How near a click must be to a corner or a point, in pixels of the screen. */
const NEAR = 10;
const close = (map: MapLibre, e: MapMouseEvent, at: LngLat, within = NEAR): boolean => {
  const p = map.project(at);
  return Math.hypot(p.x - e.point.x, p.y - e.point.y) < within;
};

/** Handles a click on the map while places are being marked. Returns whether the click was meant for this. */
export function truthClick(map: MapLibre, e: MapMouseEvent): boolean {
  const at: LngLat = [e.lngLat.lng, e.lngLat.lat];
  if (s.mapMode.value === 'known') {
    const hit = a.places.value.find((p) => p.shape.type === 'Point' && close(map, e, p.shape.coordinates as LngLat));
    if (hit) a.changePlaces(a.places.value.filter((p) => p !== hit));
    else a.addKnown(at);
    return true;
  }
  if (s.mapMode.value === 'digitise') {
    const corners = a.draft.value;
    if (corners.length > 2 && close(map, e, corners[0])) a.closeDraft();
    // The second half of a double click lands on the corner that the first half made.
    else if (!corners.length || !close(map, e, corners.at(-1)!, 5)) a.draft.value = [...corners, at];
    return true;
  }
  // An open question is no time to read what the ground reflects.
  return a.asking.value !== null;
}

export function truthOnMap(map: MapLibre): () => void {
  const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
  for (const id of ['truth', 'truth-ring', 'truth-draft']) map.addSource(id, { type: 'geojson', data: empty });
  const flat: FilterSpecification = ['==', ['geometry-type'], 'Polygon'];
  const dots: FilterSpecification = ['==', ['geometry-type'], 'Point'];
  const color = ['get', 'color'] as unknown as string;
  map.addLayer({ id: 'truth-fill', type: 'fill', source: 'truth', filter: flat, paint: { 'fill-color': color, 'fill-opacity': ['case', ['get', 'train'], 0.08, 0.35] } });
  map.addLayer({ id: 'truth-halo', type: 'line', source: 'truth', filter: flat, paint: { 'line-color': '#fff', 'line-width': 4.5, 'line-opacity': 0.8 } });
  map.addLayer({ id: 'truth-line', type: 'line', source: 'truth', filter: flat, paint: { 'line-color': color, 'line-width': 2.2 } });
  // Hollow points teach and filled ones test. In the matrix, a dark edge marks a mistake.
  map.addLayer({
    id: 'truth-point',
    type: 'circle',
    source: 'truth',
    filter: dots,
    paint: {
      'circle-radius': ['case', ['get', 'wrong'], 6.5, 5.5],
      'circle-color': ['case', ['get', 'train'], '#fff', ['get', 'color']],
      'circle-stroke-color': ['case', ['get', 'train'], ['get', 'color'], ['get', 'wrong'], '#12282d', '#fff'],
      'circle-stroke-width': ['case', ['get', 'train'], 3, ['get', 'wrong'], 3, 2],
    },
  });
  map.addLayer({ id: 'ring-halo', type: 'circle', source: 'truth-ring', filter: dots, paint: { 'circle-radius': 12, 'circle-opacity': 0, 'circle-stroke-color': '#12282d', 'circle-stroke-width': 5, 'circle-stroke-opacity': 0.7 } });
  map.addLayer({ id: 'ring', type: 'circle', source: 'truth-ring', filter: dots, paint: { 'circle-radius': 12.5, 'circle-opacity': 0, 'circle-stroke-color': SPOTLIGHT, 'circle-stroke-width': 2.5 } });
  map.addLayer({ id: 'asked-halo', type: 'line', source: 'truth-ring', filter: flat, layout: { 'line-join': 'round' }, paint: { 'line-color': '#12282d', 'line-width': 6, 'line-opacity': 0.75 } });
  map.addLayer({ id: 'asked', type: 'line', source: 'truth-ring', filter: flat, layout: { 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': 2.5 } });
  map.addLayer({ id: 'draft-line', type: 'line', source: 'truth-draft', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': color, 'line-width': 2.5 } });
  map.addLayer({ id: 'draft-corner', type: 'circle', source: 'truth-draft', filter: dots, paint: { 'circle-radius': 4.5, 'circle-color': '#fff', 'circle-stroke-color': color, 'circle-stroke-width': 2.5 } });
  const put = (id: string, features: Features): void => void (map.getSource(id) as GeoJSONSource).setData({ type: 'FeatureCollection', features });

  let pointer: LngLat | null = null;
  const drawDraft = (): void => {
    const corners = a.draft.value;
    if (!corners.length) return put('truth-draft', []);
    const c = a.classesNow.value.find((x) => x.id === a.active.value)?.color ?? '#12282d';
    const path = pointer ? [...corners, pointer, ...(corners.length > 1 ? [corners[0]] : [])] : corners;
    put('truth-draft', [...(path.length > 1 ? [{ type: 'Feature', properties: { color: c }, geometry: { type: 'LineString', coordinates: path } } as GeoJSON.Feature] : []), ...corners.map((p) => point(p, { color: c }))]);
  };

  const stops = [
    effect(() => {
      const checking = a.part.value === 'matrix' || a.part.value === 'report';
      // One question at a time: other places would only distract, or give away what is near.
      if (!a.open.value || a.asking.value !== null) return put('truth', []);
      const by = new Map(a.classesNow.value.map((c) => [c.id, c.color]));
      const t = checking ? a.tested.value : null;
      const wrong = (at: LngLat, classId: number): boolean => {
        const p = t && lngLatToPixel(t.grid, at);
        const v = p ? t.labels[p.row * t.grid.width + p.col] : 0;
        return v > 0 && a.linkOf(t!, v) !== classId;
      };
      const kind = checking ? m.kind.value : null;
      const places = kind && kind !== 'places' ? [] : a.places.value.filter((p) => !checking || p.role === 'test');
      const points = kind === 'places' || kind === 'raster' ? [] : (a.sample.value?.points ?? []);
      put('truth', [
        // The large ones first, so that small ones lie on top.
        ...places.filter((p) => p.shape.type !== 'Point').map((p): GeoJSON.Feature => ({ type: 'Feature', properties: { color: by.get(p.classId), train: p.role === 'train', wrong: false }, geometry: p.shape })),
        ...places.filter((p) => p.shape.type === 'Point').map((p) => point(a.spotOf(p), { color: by.get(p.classId), train: p.role === 'train', wrong: checking && wrong(a.spotOf(p), p.classId) })),
        ...points.flatMap((p) => (typeof p.answer === 'number' ? [point(p.at, { color: by.get(p.answer), train: false, wrong: checking && wrong(p.at, p.answer) })] : [])),
      ]);
    }),
    effect(() => {
      const asked = a.sample.value?.points.find((p) => p.id === a.asking.value);
      const cell = m.cell.value;
      const o = cell && a.open.value ? m.outcome.value : null;
      if (asked) {
        const frame = pixelAt(a.sample.value!.grid, asked.at);
        put('truth-ring', frame ? [frame] : []);
      } else put('truth-ring', o ? m.placesIn(o, cell!.map, cell!.truth).map((p) => point(p)) : []);
    }),
    effect(drawDraft),
    effect(() => {
      if (s.mapMode.value === 'digitise' || s.mapMode.value === 'known') map.doubleClickZoom.disable();
      else {
        map.doubleClickZoom.enable();
        pointer = null;
      }
    }),
  ];
  const move = (e: MapMouseEvent): void => {
    if (s.mapMode.value !== 'digitise') return;
    pointer = [e.lngLat.lng, e.lngLat.lat];
    drawDraft();
  };
  const twice = (e: MapMouseEvent): void => {
    if (s.mapMode.value !== 'digitise') return;
    e.preventDefault();
    a.closeDraft();
  };
  /** Before the rest of the page, because Escape first drops the corners and only then stops the drawing. */
  const key = (e: KeyboardEvent): void => {
    if ((e.target as Element).closest?.('input:not([type=range], [type=checkbox]), select, textarea') || e.altKey) return;
    const done = (act: () => void): void => {
      e.preventDefault();
      e.stopImmediatePropagation();
      act();
    };
    const control = e.ctrlKey || e.metaKey;
    if (a.asking.value !== null) {
      if (control) return;
      if (e.key === 'Escape') return done(a.stopMarking);
      if (e.key === 'Backspace') return done(() => a.askStep(-1));
      if (e.key === '0') return done(() => a.answer('unsure'));
      const c = /^[1-9]$/.test(e.key) ? a.classesNow.value[Number(e.key) - 1] : null;
      if (c) done(() => a.answer(c.id));
    } else if (s.mapMode.value === 'digitise' || s.mapMode.value === 'known') {
      if ((control && e.key.toLowerCase() === 'z') || (e.key === 'Backspace' && a.draft.value.length)) return done(a.undoPlace);
      if (!a.draft.value.length) return;
      if (e.key === 'Enter') done(a.closeDraft);
      if (e.key === 'Escape') done(() => (a.draft.value = []));
    }
  };
  map.on('mousemove', move);
  map.on('dblclick', twice);
  window.addEventListener('keydown', key, true);
  return () => {
    stops.forEach((stop) => stop());
    map.off('mousemove', move);
    map.off('dblclick', twice);
    window.removeEventListener('keydown', key, true);
  };
}
