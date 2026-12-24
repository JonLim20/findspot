import { beforeEach, describe, expect, it, vi } from 'vitest';
import { describeAt } from '../../src/actions';
import { tested } from '../../src/accuracy';
import { pixelToLngLat } from '../../src/core/geo';
import { landOnto, methodFor, methodsFor, resultOnto, valuesOnto, viewOnto, type Held } from '../../src/core/layerPixels';
import { renderResult } from '../../src/core/render';
import { gridOfSize, type ResampleId } from '../../src/core/resample';
import type { AnalysisResult, Band, BandKey, Grid, Scene } from '../../src/core/types';
import { bandView, layerValues, type View } from '../../src/core/views';
import { addLayer, copyLayer, keptView, addView } from '../../src/layers';
import { canvasGrid, choose, finerBy, madeWith, newPixels, placeOn, sayPixels, seenResult, viewPainting } from '../../src/pixels';
import * as s from '../../src/state';

vi.mock('../../src/sources/heights', () => ({ readHeights: () => new Promise(() => {}) }));

const UTM = '+proj=utm +zone=48 +datum=WGS84 +units=m +no_defs';
const grid = (width: number, height: number, res = 10): Grid => ({ proj: UTM, epsg: 32648, left: 380_000, top: 1_490_000, resX: res, resY: res, width, height });
const image = grid(12, 8);
const n = image.width * image.height;
const filled = (of: (x: number, y: number) => number): Float32Array => Float32Array.from({ length: n }, (_, i) => of(i % 12, Math.floor(i / 12)));
const ids = (held: Held): string[] => methodsFor(held).map((m) => m.id);
const group = (labels: Uint8Array, more: Partial<AnalysisResult> = {}): AnalysisResult =>
  ({ method: 'group', title: 'Groups', technical: 'K-means', grid: image, kind: 'classes', labels, classes: [1, 2].map((value) => ({ value, name: `Group ${value}`, color: '#112233', usual: '#112233', share: 0, areaM2: 0 })), meaning: [], checks: [], settings: {}, ...more }) as AnalysisResult;
const score = (values: Float32Array): AnalysisResult => ({ method: 'unusual', title: 'Unusual', technical: 'RX', grid: image, kind: 'score', values, range: [0, 1], ramp: ['#000000', '#ffffff'], meaning: [], checks: [], settings: {} }) as AnalysisResult;
const scene = (more: Partial<Scene> = {}): Scene =>
  ({ id: 'a', title: 'A', kind: 'optical', units: 'reflectance', grid: image, cloud: null, bands: (['red', 'nir'] as BandKey[]).map((key, k): Band => ({ key, label: key, data: filled((x, y) => 0.1 + 0.01 * (x + y) + 0.3 * k) }) as Band), ...more }) as Scene;

describe('which methods suit a layer', () => {
  it('never blends classes, and keeps shares adding up', () => {
    expect(ids('classes')).toEqual(['nearest', 'majority']);
    expect(ids('shares')).toEqual(['nearest', 'bilinear', 'spline', 'average']);
    expect(ids('values')).not.toContain('majority');
    expect(ids('lean')).not.toContain('maximum');
    expect(ids('bands')).toHaveLength(10);
  });

  it('starts from what specialists reach for, and falls back to it when the layer no longer suits the choice', () => {
    expect(methodFor('classes', null, 2)).toBe('majority');
    expect(methodFor('classes', null, 0.5)).toBe('nearest');
    expect(methodFor('values', null, 3)).toBe('average');
    expect(methodFor('values', null, 0.5)).toBe('bilinear');
    expect(methodFor('values', 'maximum', 3)).toBe('maximum');
    expect(methodFor('lean', 'maximum', 3)).toBe('average');
  });
});

describe('results with other pixels', () => {
  it('takes the commonest class, and counts shares and areas afresh', () => {
    // Every block of four has three pixels of one class, and the lower half has no data.
    const labels = Uint8Array.from({ length: n }, (_, i) => {
      const [x, y] = [i % 12, Math.floor(i / 12)];
      if (y >= 4) return 0;
      return x % 2 && y % 2 ? 3 - (x < 4 ? 1 : 2) : x < 4 ? 1 : 2;
    });
    const r = group(labels, { unreliable: Uint8Array.from(labels, (_, i) => (i % 12 < 2 ? 1 : 0)) });
    const out = resultOnto(r, gridOfSize(image, 20), 'majority');
    expect([...out.labels!]).toEqual([1, 1, 2, 2, 2, 2, 1, 1, 2, 2, 2, 2, ...Array(12).fill(0)]);
    expect(out.classes!.map((c) => c.share)).toEqual([4 / 12, 8 / 12]);
    expect(out.classes![0].areaM2 / 1600).toBeCloseTo(1, 2);
    expect(out.unreliableShare).toBeCloseTo(2 / 12);
    expect(r.labels).toBe(labels);
    expect(r.classes![0].share).toBe(0);
  });

  it('does not creep out of the outline that a method was kept inside', () => {
    const inside = filled((x) => (x < 5 ? 1 : NaN));
    // Of the third new pixel, half lies inside. Of a wider one, only a quarter does.
    expect([...valuesOnto(inside, image, gridOfSize(image, 20), 'average')].slice(0, 4)).toEqual([1, 1, 1, NaN]);
    expect([...valuesOnto(inside, image, gridOfSize(image, 40), 'average')].slice(0, 3)).toEqual([1, NaN, NaN]);
    for (const m of ['bilinear', 'cubic', 'median', 'maximum'] as ResampleId[]) {
      const out = valuesOnto(inside, image, gridOfSize(image, 40), m);
      expect([out[0], out[1]], m).toEqual([1, NaN]);
    }
  });

  it('keeps the shares of a mixture adding up to one, and leaves the materials as they are', () => {
    const water = filled((x, y) => ((x * 7 + y * 3) % 10) / 10);
    const mixture = { shares: [water, water.map((v) => 1 - v)], misfit: filled(() => 0.02), materials: [{ name: 'Water', share: 0.45 }, { name: 'Soil', share: 0.55 }], shown: 'mix' };
    const r = { ...score(water), values: undefined, kind: 'colour', mixture } as unknown as AnalysisResult;
    for (const m of methodsFor('shares')) {
      for (const size of [5, 25]) {
        const { shares, materials } = resultOnto(r, gridOfSize(image, size), m.id).mixture!;
        shares[0].forEach((v, i) => expect(v + shares[1][i]).toBeCloseTo(1, 5));
        expect(materials).toBe(mixture.materials);
      }
    }
  });

  it('keeps the colours of the key, whatever the averages do to the extremes', () => {
    const r = score(filled((x) => (x % 2 ? 1 : 0)));
    const seen = resultOnto(r, gridOfSize(image, 20), 'average');
    const grey = (style: object) => renderResult(seen, style as never)[0];
    expect(grey({})).toBe(128);
    expect(grey({ layer: { cut: 0 }, like: r })).toBe(128);
    expect(grey({ layer: { cut: 0 } })).not.toBe(128);
  });

  it('works on each array once, even when only a colour has changed', () => {
    const made: string[] = [];
    const known = new Map<string, unknown>();
    const once = <T>(name: string, _: unknown[], make: () => T): T => {
      if (!known.has(name)) made.push(name), known.set(name, make());
      return known.get(name) as T;
    };
    const r = group(new Uint8Array(n).fill(1));
    const to = gridOfSize(image, 20);
    const a = resultOnto(r, to, 'majority', once);
    const b = resultOnto({ ...r, classes: r.classes!.map((c) => ({ ...c, color: '#ff0000' })) }, to, 'majority', once);
    expect(made).toEqual(['labels']);
    expect(b.labels).toBe(a.labels);
    expect(b.classes![0].color).toBe('#ff0000');
  });
});

describe('views and heights with other pixels', () => {
  it('resamples only the bands that a view needs, and an index as an index', () => {
    const it1 = scene();
    const to = gridOfSize(image, 20);
    const red = viewOnto(it1, bandView(it1, 'red'), to, 'average');
    expect(red.bands.map((b) => b.key)).toEqual(['red']);
    expect(red.bands[0].data[0]).toBeCloseTo(0.11);
    const health: View = { id: 'ndvi', name: 'Plant health', bands: [], measure: 'ndvi' } as unknown as View;
    const out = viewOnto(it1, health, to, 'nearest');
    // The middle of a new pixel belongs to the old one on its lower right.
    expect(layerValues(out, health)[0]).toBeCloseTo(layerValues(it1, health)[13], 6);
  });

  it('averages the strength of an echo and not its decibels', () => {
    const radar = scene({ units: 'decibels', bands: [{ key: 'red', label: 'VV', data: filled((x) => (x % 2 ? -10 : -20)) } as Band] });
    const out = viewOnto(radar, { id: 'vv', name: 'VV', bands: ['red'] } as unknown as View, gridOfSize(image, 20), 'average');
    expect(out.bands[0].data[0]).toBeCloseTo(10 * Math.log10((0.1 + 0.01) / 2), 4);
  });

  it('leaves cloud out of the clear part', () => {
    const cloudy = scene({ cloud: Uint8Array.from({ length: n }, (_, i) => (i === 0 ? 1 : 0)) });
    cloudy.bands[0].data[0] = 9;
    const out = viewOnto(cloudy, bandView(cloudy, 'red'), gridOfSize(image, 20), 'average');
    expect(out.cloud![0]).toBe(0);
    expect(out.bands[0].data[0]).toBeLessThan(0.2);
  });

  it('averages the lean of the ground, so that a bank with two sides comes out level', () => {
    const land = { grid: image, east: filled((x) => (x % 2 ? 0.2 : -0.2)), north: filled(() => 0), steep: filled(() => 11), spacing: 30 };
    const out = landOnto(land, gridOfSize(image, 20), 'average');
    expect(Math.abs(out.east[0])).toBeLessThan(1e-6);
    expect(out.steep[0]).toBeCloseTo(11);
    expect(out.spacing).toBe(30);
  });
});

describe('the canvas for all layers', () => {
  it('is only finer than the image where a layer needs it', () => {
    const big = grid(1200, 1000);
    expect(finerBy(big, [])).toBe(1);
    expect(finerBy(big, [grid(400, 333, 30)])).toBe(1);
    expect(finerBy(big, [grid(2400, 2000, 5)])).toBe(2);
    // 15 m would otherwise be 10 m and 20 m by turns.
    expect(finerBy(big, [grid(800, 667, 15)])).toBe(2);
    // As even as can be, and no more pixels than a graphics card keeps up with.
    expect(finerBy(grid(300, 200), [grid(1000, 667, 3)])).toBe(4);
    expect(finerBy(big, [grid(1000, 833, 12)])).toBe(1);
    expect(finerBy(grid(300, 200), [grid(250, 167, 12)])).toBe(4);
  });

  it('stays the same object, or the map would build a new canvas each time', () => {
    const fine = canvasGrid(image, [grid(24, 16, 5)]);
    expect(fine).toMatchObject({ width: 24, height: 16, resX: 5 });
    expect(canvasGrid(image, [grid(24, 16, 5)])).toBe(fine);
    expect(canvasGrid(image, [])).toBe(image);
    expect(placeOn(fine, image)).toEqual([0, 0, 24, 16]);
    expect(placeOn(fine, grid(3, 2, 40))).toEqual([0, 0, 24, 16]);
  });
});

describe('a layer that the user gives other pixels', () => {
  const image = grid(24, 16);
  const n = image.width * image.height;
  const open = (): Scene => scene({ grid: image, bands: [{ key: 'red', label: 'Red', data: Float32Array.from({ length: n }, (_, i) => 0.1 + (i % 24) / 100) } as Band] });
  beforeEach(() => {
    s.scene.value = open();
    s.opened.value = null;
    s.layers.value = [];
    s.layerId.value = null;
    s.divider.value = null;
    s.showing.value = 'result';
    s.step.value = 'analyse';
    // The second class is a single column of pixels along the left edge.
    addLayer(group(Uint8Array.from({ length: n }, (_, i) => (i % 24 === 0 ? 2 : 1)), { grid: image }));
  });
  const layer = () => s.layer.value!;
  const at = pixelToLngLat(image, 0, 0);

  it('changes by itself, and goes back to just what it was', () => {
    const made = layer().result;
    expect(seenResult(layer())).toBe(made);
    expect(describeAt(at, [layer()])).toEqual(['Group 2']);
    choose(layer(), { metres: 40 });
    expect(sayPixels(layer())).toBe('40 m pixels');
    expect(newPixels(layer())).toMatchObject({ method: 'majority', to: { width: 6, height: 4 } });
    expect(describeAt(at, [layer()])).toEqual(['Group 1']);
    expect(layer().result).toBe(made);
    // Asking again gives the same one, because the map paints whatever is new.
    expect(seenResult(layer())).toBe(seenResult(layer()));
    choose(layer(), { method: 'nearest' });
    expect(newPixels(layer())!.method).toBe('nearest');
    choose(layer(), null);
    expect(seenResult(layer())).toBe(made);
    expect(sayPixels(layer())).toBe('');
  });

  it('is checked for accuracy with the pixels it shows', () => {
    expect(tested.value!.grid).toBe(image);
    choose(layer(), { metres: 40 });
    expect(tested.value!.labels).toHaveLength(24);
    expect(tested.value!.grid).toBe(seenResult(layer()).grid);
    choose(layer(), { metres: 5 });
    expect(tested.value!.reach).toBe(4);
  });

  it('keeps its pixels in a copy, and when its method runs again', () => {
    choose(layer(), { metres: 20 });
    copyLayer(layer().id);
    expect(s.layers.value.map(sayPixels)).toEqual(['20 m pixels', '20 m pixels']);
    addLayer(group(new Uint8Array(n).fill(1), { grid: image }));
    expect(sayPixels(layer())).toBe('20 m pixels');
  });

  it('stays as made where the size cannot be had', () => {
    choose(layer(), { metres: 0.001 });
    expect(newPixels(layer())).toBeNull();
    choose(layer(), { metres: 500 });
    expect(newPixels(layer())).toBeNull();
    expect(seenResult(layer())).toBe(layer().result);
  });

  it('makes a view from the image as it was opened, and never resamples twice', () => {
    const first = s.scene.value!;
    const view = bandView(first, 'red');
    addView(view);
    const picture = () => s.layers.value.find((l) => l.kind === 'picture')!;
    expect(keptView(view)).toBe(picture());
    const coarse = { ...open(), grid: gridOfSize(image, 20), bands: viewOnto(first, view, gridOfSize(image, 20), 'average').bands };
    s.opened.value = { scene: first, second: null };
    s.scene.value = coarse;
    expect(viewPainting(picture(), 'main').grid).toBe(coarse.grid);
    choose(picture(), { metres: 30 });
    expect(madeWith(picture())).toBe(image);
    expect(newPixels(picture())!.from).toBe(image);
    expect(keptView(view)).toBeUndefined();
    // The size it was opened with brings back the very pixels.
    choose(picture(), { metres: 10 });
    expect(viewPainting(picture(), 'main').grid).toBe(image);
    expect(sayPixels(picture())).toBe('10 m pixels');
  });
});
