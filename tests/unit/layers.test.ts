import { beforeEach, describe, expect, it } from 'vitest';
import type { AnalysisResult, MethodId } from '../../src/core/types';
import { addLayer, chooseSide, MOST_LAYERS, moveLayer, openLayer, removeLayer, splitScreen, toggleLayer } from '../../src/layers';
import * as s from '../../src/state';

const result = (method: MethodId, score?: string): AnalysisResult => ({ method, title: score ?? method, settings: score ? { score } : {}, kind: 'score' }) as unknown as AnalysisResult;
const titles = () => s.layers.value.map((l) => l.result.title);
const onMap = () => s.layers.value.filter((l) => s.onMap.value.includes(l.id)).map((l) => l.result.title);
const idOf = (title: string) => s.layers.value.find((l) => l.result.title === title)!.id;

describe('several results on one image', () => {
  beforeEach(() => {
    s.scene.value = { bands: [], kind: 'optical', units: 'reflectance', date: '2026-01-02' } as never;
    s.layers.value = [];
    s.layerId.value = null;
    s.divider.value = null;
    s.sides.value = { left: 'picture', right: 'results' };
    s.showing.value = 'result';
    s.step.value = 'analyse';
    s.openMethod.value = null;
    addLayer(result('highlight', 'ndvi'));
    addLayer(result('group'));
    addLayer(result('shapes'));
  });

  it('puts the newest on top and shows it by itself', () => {
    expect(titles()).toEqual(['shapes', 'group', 'ndvi']);
    expect(onMap()).toEqual(['shapes']);
    expect(s.layer.value?.result.title).toBe('shapes');
  });

  it('replaces a result of the same method, but keeps different scores apart', () => {
    addLayer(result('group'));
    addLayer(result('highlight', 'ndwi'));
    expect(titles()).toEqual(['ndwi', 'group', 'shapes', 'ndvi']);
  });

  it('leaves a stack as the user built it when one of its results is worked out again', () => {
    toggleLayer(idOf('group'));
    expect(onMap()).toEqual(['shapes', 'group']);
    addLayer(result('group'));
    expect(titles()).toEqual(['shapes', 'group', 'ndvi']);
    expect(onMap()).toEqual(['shapes', 'group']);
  });

  it('moves a result within the list and never off its ends', () => {
    moveLayer(idOf('ndvi'), 0);
    expect(titles()).toEqual(['ndvi', 'shapes', 'group']);
    moveLayer(idOf('ndvi'), -1);
    moveLayer(idOf('group'), 3);
    expect(titles()).toEqual(['ndvi', 'shapes', 'group']);
  });

  it('keeps the order apart from which one is being worked on', () => {
    openLayer(idOf('ndvi'));
    expect(titles()).toEqual(['shapes', 'group', 'ndvi']);
    expect(s.result.value?.title).toBe('ndvi');
    expect(s.openMethod.value).toBe('highlight');
    expect(onMap()).toContain('ndvi');
  });

  it('settles on another result when the current one is removed', () => {
    removeLayer(idOf('shapes'));
    expect(s.result.value?.title).toBe('group');
    removeLayer(idOf('group'));
    removeLayer(idOf('ndvi'));
    expect(s.result.value).toBeNull();
    expect(titles()).toEqual([]);
  });

  it('settings of one result stay with it', () => {
    s.topShare.value = 0.2;
    openLayer(idOf('group'));
    expect(s.topShare.value).toBe(1);
    openLayer(idOf('shapes'));
    expect(s.topShare.value).toBe(0.2);
  });

  it('forgets the oldest when there are too many, but never what was made by hand', () => {
    s.layers.value = [];
    addLayer(result('outline'));
    for (let i = 0; i < MOST_LAYERS + 3; i++) addLayer(result('highlight', `score ${i}`));
    expect(titles()).toHaveLength(MOST_LAYERS);
    expect(titles()).toContain('outline');
    expect(titles()).not.toContain('score 0');
  });

  it('shows two results side by side', () => {
    splitScreen(0.5);
    chooseSide('left', `layer ${idOf('ndvi')}`);
    chooseSide('right', `layer ${idOf('group')}`);
    expect(onMap().sort()).toEqual(['group', 'ndvi']);
    // Taking one of them off the map brings that side back to the stack.
    toggleLayer(idOf('group'));
    expect(s.sidesNow.value.right).toBe('results');
    splitScreen(null);
    expect(s.split.value).toBe(false);
  });

  it('puts a basemap on one side, with no picture or result over it', () => {
    splitScreen(0.5);
    chooseSide('right', 'base satellite');
    expect(s.behind.value).toEqual({ left: 'map', right: 'satellite' });
    expect(s.faces.value?.right).toMatchObject({ base: 'satellite', layers: [] });
    expect(s.faces.value?.left.base).toBeNull();
    // Joined again, the map has the background that it had before.
    splitScreen(null);
    expect(s.behind.value).toEqual({ left: 'map', right: 'map' });
  });

  it('brings a new result to the side without the basemap', () => {
    splitScreen(0.5);
    chooseSide('left', 'picture');
    chooseSide('right', 'base satellite');
    addLayer(result('teach'));
    expect(s.sidesNow.value).toEqual({ left: 'results', right: 'base satellite' });
    chooseSide('left', 'base map');
    chooseSide('right', 'picture');
    openLayer(idOf('group'));
    expect(s.sidesNow.value).toEqual({ left: 'base map', right: 'results' });
    // The basemap also stays while the screen is joined for a moment.
    chooseSide('right', 'picture');
    splitScreen(null);
    splitScreen(0.5);
    expect(s.sidesNow.value).toEqual({ left: 'base map', right: 'results' });
  });
});
