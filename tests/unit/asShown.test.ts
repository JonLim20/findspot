import { beforeEach, describe, expect, it, vi } from 'vitest';
import { couldRead, leftOut, notYet, readInstead, readOver, sayRead } from '../../src/asShown';
import type { AnalysisResult, MethodId, Scene } from '../../src/core/types';
import { bandView } from '../../src/core/views';
import { addLayer, addView, isOn, readable, readNow, toggleLayer } from '../../src/layers';
import { addRelief } from '../../src/relief';
import * as s from '../../src/state';

vi.mock('../../src/sources/heights', () => ({ readHeights: () => new Promise(() => {}) }));

const grid = { width: 2, height: 2, left: 0, top: 0, resX: 10, resY: 10, proj: 'EPSG:32648' };
const scene = { id: 'a', bands: ['blue', 'green', 'red', 'nir'].map((key) => ({ key, label: key, data: new Float32Array(4) })), kind: 'optical', units: 'reflectance', sensorId: 'sentinel2', date: '2026-01-02', grid, cloud: null } as unknown as Scene;
const result = (method: MethodId, kind: AnalysisResult['kind'], more: object = {}): AnalysisResult => ({ method, title: method, settings: {}, kind, grid, ...more }) as unknown as AnalysisResult;
const pca = result('highlight', 'score', { pca: { shown: 2 } });
const outlined = result('outline', 'outlines', { outlines: { list: [], active: null } });
const names = () => readNow.value.map((l) => (s.isResult(l) ? l.result.method : l.kind));
const idOf = (method: MethodId) => s.results.value.find((l) => l.result.method === method)!.id;
/** The heights of the ground have come in. */
const heights = () => void (s.relief.value = { grid, steep: new Float32Array(4), spacing: 30, detail: 'satellite' } as never);

describe('what a model that looks at the map gets to see', () => {
  beforeEach(() => {
    s.scene.value = scene;
    s.viewId.value = 'natural';
    s.layers.value = [];
    s.layerId.value = null;
    s.relief.value = null;
    s.divider.value = null;
    s.sides.value = { left: 'picture', right: 'results' };
    s.showing.value = 'picture';
    s.step.value = 'analyse';
  });

  it('is the picture itself until something lies over it', () => {
    expect(sayRead()).toBe('natural colour');
    expect(sayRead(true)).toBe('Natural colour');
    addLayer(pca);
    expect(names(), 'while the map shows the picture alone').toEqual([]);
    expect(couldRead()?.id).toBe(idOf('highlight'));
    readInstead(idOf('highlight'));
    expect(sayRead()).toBe('PCA component 2');
    expect(couldRead()).toBeUndefined();
    readInstead(null);
    expect(sayRead()).toBe('natural colour');
  });

  it('names what shines through, and in a file how it was blended', () => {
    addRelief('slope');
    expect(sayRead(), 'nothing can be seen before the heights are there').toBe('natural colour');
    expect(notYet()).toHaveLength(1);
    heights();
    expect(notYet()).toHaveLength(0);
    expect(sayRead()).toBe('slope map over natural colour');
    expect(sayRead(true)).toBe('Slope map (multiply, 70% strength) over natural colour');
    addLayer(pca);
    s.layers.value = [...s.layers.value].reverse();
    s.showing.value = 'result';
    expect(sayRead()).toBe('slope map over PCA component 2');
  });

  it('leaves out answers that are drawn on the ground', () => {
    const like = (r: AnalysisResult, topShare = 1): s.Layer => ({ kind: 'result', result: r, topShare }) as s.ResultLayer;
    expect([pca, result('unmix', 'colour'), result('unusual', 'score')].map((r) => readable(like(r)))).toEqual([true, true, true]);
    expect([result('group', 'classes'), outlined, result('shapes', 'shapes'), result('alike', 'score')].map((r) => readable(like(r)))).toEqual([false, false, false, false]);
    expect(readable(like(pca, 0.05)), 'only the strongest places, lit up').toBe(false);
    addLayer(result('group', 'classes'));
    s.showing.value = 'result';
    expect(names()).toEqual([]);
    expect(leftOut().map((l) => l.result.method)).toEqual(['group']);
  });

  it('stays on the map under what the model makes of it', () => {
    addLayer(result('group', 'classes'));
    addLayer(pca);
    s.showing.value = 'result';
    addLayer(outlined);
    expect(names()).toEqual(['highlight']);
    expect(s.results.value.filter(isOn).map((l) => l.result.method)).toEqual(['outline', 'highlight']);
    // Methods that work with numbers did not look at it, so their result comes alone.
    addLayer(result('unusual', 'score'));
    expect(s.results.value.filter(isOn).map((l) => l.result.method)).toEqual(['unusual']);
  });

  it('does not bring back an older result that was off the map when the model looked', () => {
    addLayer(pca);
    s.showing.value = 'picture';
    addLayer(outlined);
    s.showing.value = 'result';
    expect(names()).toEqual([]);
  });

  it('changes without taking the traced features off the map', () => {
    addLayer(pca);
    addLayer(outlined);
    s.showing.value = 'result';
    readInstead(idOf('highlight'));
    expect(s.results.value.filter(isOn).map((l) => l.result.method)).toEqual(['outline', 'highlight']);
    readInstead(null);
    expect(s.results.value.filter(isOn).map((l) => l.result.method)).toEqual(['outline']);
  });

  it('follows a view from Layers, and what a split screen shows of the results', () => {
    addView(bandView(scene, 'nir'));
    s.showing.value = 'result';
    expect(sayRead()).toBe('nir');
    expect(readOver()).toHaveLength(1);
    toggleLayer(s.layers.value[0].id);
    addLayer(pca);
    s.divider.value = 0.5;
    expect(sayRead()).toBe('PCA component 2');
    s.sides.value = { left: 'picture', right: 'base satellite' };
    expect(sayRead()).toBe('natural colour');
  });
});
