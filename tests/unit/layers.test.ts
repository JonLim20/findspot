import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnalysisResult, MethodId } from '../../src/core/types';
import { addRelief, turnRelief } from '../../src/relief';
import { addKept, addLayer, addView, bringBack, chooseSide, copyLayer, copyPicture, hiddenBy, inSight, isFull, isTrial, keepLayer, keptView, layerName, letShow, MOST_LAYERS, moveLayer, openLayer, putBack, removeLayer, sayBlend, showAlone, showPicture, splitScreen, toggleLayer, waiting } from '../../src/layers';
import { bandView } from '../../src/core/views';
import { forgetWhatStayed, goBackToResults, leftBehind, rememberWhatStays } from '../../src/goBack';
import * as s from '../../src/state';
import { batch } from '@preact/signals';

// A hillshade asks for heights as soon as it is added, and here nobody answers.
vi.mock('../../src/sources/heights', () => ({ readHeights: () => new Promise(() => {}) }));

const result = (method: MethodId, score?: string): AnalysisResult => ({ method, title: score ?? method, settings: score ? { score } : {}, kind: 'score' }) as unknown as AnalysisResult;
const titles = () => s.results.value.map((l) => l.result.title);
const onMap = () => s.results.value.filter((l) => s.onMap.value.includes(l.id)).map((l) => l.result.title);
const idOf = (title: string) => s.results.value.find((l) => l.result.title === title)!.id;
/** Runs Highlight and keeps what it shows. */
const kept = (score: string) => {
  addLayer(result('highlight', score));
  keepLayer(s.layerId.value!);
};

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
    kept('ndvi');
    addLayer(result('group'));
    addLayer(result('shapes'));
  });

  it('puts the newest on top and shows it by itself', () => {
    expect(titles()).toEqual(['shapes', 'group', 'ndvi']);
    expect(onMap()).toEqual(['shapes']);
    expect(s.layer.value?.result.title).toBe('shapes');
  });

  it('replaces a result of the same method, but keeps different scores apart', () => {
    // The same settings on other pixels, such as with the clouds left in.
    addLayer({ ...result('group'), labels: new Uint8Array([1]) });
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
    expect(onMap(), 'and shows it by itself').toEqual(['ndvi']);
  });

  it('settles on another result when the current one is removed', () => {
    removeLayer(idOf('shapes'));
    expect(s.result.value?.title).toBe('group');
    removeLayer(idOf('group'));
    removeLayer(idOf('ndvi'));
    expect(s.result.value).toBeNull();
    expect(titles()).toEqual([]);
  });

  it('puts back what was removed last, where it was and as the one on screen', () => {
    s.openMethod.value = 'group';
    s.methodFace.value = 'result';
    openLayer(idOf('group'));
    removeLayer(idOf('group'));
    expect(titles()).toEqual(['shapes', 'ndvi']);
    expect(s.openMethod.value, 'the panel stays with the method').toBe('group');
    expect(s.methodFace.value).toBe('explain');
    putBack();
    expect(titles()).toEqual(['shapes', 'group', 'ndvi']);
    expect(s.result.value?.title).toBe('group');
    expect(s.methodFace.value).toBe('result');
    removeLayer(idOf('ndvi'));
    addLayer(result('unmix'));
    expect(s.removed.value, 'something new ends the offer').toBeNull();
  });

  it('opens the settings of one layer at a time, those of the newest', () => {
    expect(s.layerLook.value).toBe(idOf('shapes'));
    addLayer(result('unmix'));
    expect(s.layerLook.value).toBe(idOf('unmix'));
  });

  it('leaves out of the key what a full layer hides', () => {
    toggleLayer(idOf('group'));
    expect(inSight(s.layers.value.filter((l) => l.shown)).map((l) => l.id)).toEqual([idOf('shapes')]);
    s.changeLayer(idOf('shapes'), { opacity: 0.5 });
    expect(inSight(s.layers.value.filter((l) => l.shown)).length).toBe(2);
  });

  it('keeps the results with their image, and goes back and forth between the two', () => {
    const first = s.scene.value;
    const other = { ...first!, date: '2026-03-04' };
    batch(() => {
      s.scene.value = other;
      s.layers.value = [];
      s.layerId.value = null;
      rememberWhatStays();
    });
    expect(leftBehind.value?.lost).toBe(3);
    addLayer(result('unmix'));
    goBackToResults();
    expect(s.scene.value).toBe(first);
    expect(titles()).toEqual(['shapes', 'group', 'ndvi']);
    expect(leftBehind.value?.scene, 'and what was made on the other one is not lost either').toBe(other);
    goBackToResults();
    expect(titles()).toEqual(['unmix']);
    forgetWhatStayed();
    expect(leftBehind.value).toBeNull();
  });

  it('settings of one result stay with it', () => {
    s.topShare.value = 0.2;
    openLayer(idOf('group'));
    expect(s.topShare.value).toBe(1);
    openLayer(idOf('shapes'));
    expect(s.topShare.value).toBe(0.2);
  });

  it('forgets the lowest when there are too many, but never what was made by hand or kept', () => {
    s.layers.value = [];
    addLayer(result('outline'));
    kept('ndvi');
    for (let i = 0; i < MOST_LAYERS + 3; i++) addLayer({ ...result('material'), title: `run ${i}`, settings: { material: i, scored_by: 'kind' } } as unknown as AnalysisResult);
    expect(titles()).toHaveLength(MOST_LAYERS);
    expect(titles()).toContain('outline');
    expect(titles()).toContain('ndvi');
    expect(titles()).not.toContain('run 0');
  });

  it('says which ones had to go', () => {
    s.layers.value = [];
    for (let i = 0; i < MOST_LAYERS; i++) addLayer({ ...result('compare'), title: `run ${i}`, settings: { score: i } } as unknown as AnalysisResult);
    expect(s.madeRoom.value).toEqual([]);
    addLayer(result('group'));
    expect(s.madeRoom.value).toEqual(['run 0']);
    addLayer(result('group'));
    expect(s.madeRoom.value).toEqual([]);
  });

  it('gives a run with other settings a row of its own, and goes back to one that is there already', () => {
    const groups = (n: number) => ({ ...result('group', `${n} groups`), settings: { groups: n, bands: ['red'] }, labels: new Uint8Array([n]) }) as AnalysisResult;
    s.layers.value = [];
    addLayer(groups(6));
    const six = s.layerId.value;
    addLayer(groups(8));
    expect(titles()).toEqual(['8 groups', '6 groups']);
    expect(onMap()).toEqual(['8 groups']);
    addLayer(groups(6));
    expect(titles()).toEqual(['8 groups', '6 groups']);
    expect(s.layerId.value).toBe(six);
    expect(onMap()).toEqual(['6 groups']);
    // The same number from other bands would have the same name.
    addLayer({ ...groups(6), settings: { groups: 6, bands: ['nir'] } });
    expect(s.layers.value.map(layerName)).toEqual(['6 groups (2)', '8 groups', '6 groups']);
    // Examples are added bit by bit, so there the map is brought up to date.
    const map = (n: number) => ({ ...result('teach', `map ${n}`), settings: { learner: 'random forest', trees: n } }) as AnalysisResult;
    addLayer(map(1));
    addLayer(map(2));
    expect(titles().filter((x) => x.startsWith('map'))).toEqual(['map 2']);
  });

  it('knows what a layer is hidden by, and lets it show through', () => {
    toggleLayer(idOf('group'));
    toggleLayer(idOf('ndvi'));
    const at = (title: string) => s.results.value.find((l) => l.result.title === title)!;
    const over = (title: string) => hiddenBy(at(title)).map(layerName);
    expect(over('shapes')).toEqual([]);
    expect(over('group')).toEqual(at('shapes').result.kind === 'shapes' ? [] : ['shapes']);
    expect(over('ndvi')).toContain('group');
    letShow(at('ndvi'));
    expect(over('ndvi')).toEqual([]);
    expect(at('group').opacity).toBe(0.5);
    s.changeLayer(at('group').id, { opacity: 1, blend: 'multiply' });
    expect(over('ndvi')).toEqual([]);
  });

  it('puts one try in Highlight in the place of the other, until one is kept', () => {
    addLayer(result('highlight', 'ndwi'));
    addLayer(result('highlight', 'ndmi'));
    expect(titles()).toEqual(['ndmi', 'shapes', 'group', 'ndvi']);
    expect(s.layers.value.filter(isTrial)).toHaveLength(1);
    keepLayer(s.layerId.value!);
    addLayer(result('highlight', 'nbr'));
    expect(titles()).toEqual(['nbr', 'ndmi', 'shapes', 'group', 'ndvi']);
    expect(onMap()).toEqual(['nbr']);
  });

  it('goes back to what was kept when the user tries the same again', () => {
    const before = s.results.value.find((l) => l.result.title === 'ndvi');
    addLayer(result('highlight', 'ndwi'));
    addLayer(result('highlight', 'ndvi'));
    expect(titles()).toEqual(['shapes', 'group', 'ndvi']);
    expect(s.layer.value).toMatchObject({ id: before!.id, trial: false });
    expect(onMap()).toEqual(['ndvi']);
    // The same score of other pixels, such as with the clouds left in, is something else.
    addLayer({ ...result('highlight', 'ndvi'), values: new Float32Array([1, NaN]) });
    expect(s.layer.value?.trial).toBe(true);
    keepLayer(s.layerId.value!);
    expect(s.layers.value.map(layerName)).toEqual(['ndvi (2)', 'shapes', 'group', 'ndvi']);
  });

  it('gives what is kept its own colours, which later tries do not touch', () => {
    const paint = (ramp: string) => (s.layerStyles.value = { ...s.layerStyles.value, [s.styleName(s.layer.value!)]: { ramp } as never });
    addLayer(result('highlight', 'ndwi'));
    paint('magma');
    const { id } = s.layer.value!;
    keepLayer(id);
    s.layerStyles.value = { ...s.layerStyles.value, ndwi: { ramp: 'grey' } };
    expect(s.styleOf(s.layer.value!)?.ramp).toBe('magma');
    paint('viridis');
    expect(s.layerStyles.value.ndwi.ramp).toBe('grey');
  });

  it('shows one of a stack by itself, and puts the others back', () => {
    toggleLayer(idOf('group'));
    toggleLayer(idOf('ndvi'));
    expect(onMap()).toEqual(['shapes', 'group', 'ndvi']);
    openLayer(idOf('group'));
    expect(onMap()).toEqual(['group']);
    openLayer(idOf('ndvi'));
    expect(onMap()).toEqual(['ndvi']);
    expect(waiting()).toHaveLength(2);
    bringBack();
    expect(onMap()).toEqual(['shapes', 'group', 'ndvi']);
    expect(waiting()).toEqual([]);
    // Without a stack there is nothing to put back.
    s.showing.value = 'picture';
    openLayer(idOf('ndvi'));
    expect(onMap()).toEqual(['ndvi']);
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

describe('copies, a hillshade and blending', () => {
  const names = () => s.layers.value.map(layerName);
  const idOf = (name: string) => s.layers.value.find((l) => layerName(l) === name)!.id;
  const of = (name: string) => s.layers.value.find((l) => layerName(l) === name)!;
  const grid = (left: number, top: number, size = 1000) => ({ proj: '+proj=longlat +datum=WGS84 +no_defs', epsg: 4326, left, top, resX: 0.0001, resY: 0.0001, width: size, height: size });
  const scene = (at = grid(103.8, 13.5), more = {}) => ({ bands: ['blue', 'green', 'red', 'nir'].map((key) => ({ key, label: key, data: new Float32Array(4) })), kind: 'optical', units: 'reflectance', sensorId: 's2', date: '2026-01-02', grid: at, notes: [], sources: [], ...more }) as never;

  beforeEach(() => {
    s.scene.value = null;
    s.showScene(scene(), null);
    s.layers.value = [];
    s.layerId.value = null;
    s.layerStyles.value = {};
    s.divider.value = null;
    s.sides.value = { left: 'picture', right: 'results' };
    s.showing.value = 'result';
    s.step.value = 'analyse';
    s.aside.value = [];
    kept('ndvi');
    addLayer(result('group'));
  });

  it('copies a layer right above itself, with a look of its own', () => {
    s.changeLayer(idOf('ndvi'), { opacity: 0.4, blend: 'multiply' });
    copyLayer(idOf('ndvi'));
    expect(names()).toEqual(['group', 'ndvi, copy', 'ndvi']);
    expect(of('ndvi, copy')).toMatchObject({ opacity: 0.4, blend: 'multiply', shown: true });
    s.changeLayer(idOf('ndvi, copy'), { opacity: 1 });
    expect(of('ndvi').opacity).toBe(0.4);
    copyLayer(idOf('ndvi, copy'));
    expect(names()).toEqual(['group', 'ndvi, copy 2', 'ndvi, copy', 'ndvi']);
    expect(sayBlend(of('ndvi'))).toBe('multiply, 40% strength');
    expect(sayBlend(of('group'))).toBe('');
  });

  it('gives a copy its own colours, starting from those it had', () => {
    const paint = (l: s.ResultLayer, ramp: string) => (s.layerStyles.value = { ...s.layerStyles.value, [s.styleName(l)]: { ramp } as never });
    paint(of('ndvi') as s.ResultLayer, 'magma');
    copyLayer(idOf('ndvi'));
    const [copy, from] = [of('ndvi, copy') as s.ResultLayer, of('ndvi') as s.ResultLayer];
    expect(s.styleOf(copy)?.ramp).toBe('magma');
    paint(copy, 'viridis');
    expect(s.styleOf(copy)?.ramp).toBe('viridis');
    expect(s.styleOf(from)?.ramp).toBe('magma');
  });

  it('keeps a copy when its method runs again', () => {
    copyLayer(idOf('group'));
    addLayer(result('group'));
    expect(names().filter((n) => n.startsWith('group')).sort()).toEqual(['group', 'group, copy']);
    expect(s.result.value).toBe((of('group') as s.ResultLayer).result);
  });

  it('lays a copy of the picture at the bottom, and it keeps the view it had', () => {
    s.clip.value = 0.05;
    copyPicture();
    s.clip.value = 0.02;
    s.viewId.value = s.views.value[1].id;
    copyPicture();
    const [first, second] = s.layers.value.slice(-2) as s.PictureLayer[];
    expect([first.kind, second.kind]).toEqual(['picture', 'picture']);
    expect([first.clip, second.clip]).toEqual([0.05, 0.02]);
    expect(first.view.name).not.toBe(second.view.name);
  });

  it('puts a hillshade on top, and lets nobody add one layer too many', () => {
    addRelief('hillshade');
    expect(names()[0]).toBe('Hillshade');
    addLayer(result('shapes'));
    expect(names().slice(0, 2), 'a new result goes above it').toEqual(['shapes', 'Hillshade']);
    expect(of('Hillshade').shown, 'and does not switch it off').toBe(true);
    while (!isFull()) copyLayer(idOf('Hillshade'));
    copyLayer(idOf('Hillshade'));
    copyPicture();
    addRelief('hillshade');
    addView(bandView(s.scene.value!, 'nir'));
    addKept(result('highlight', 'nbr'));
    expect(s.layers.value).toHaveLength(MOST_LAYERS);
    // There is always room to try something, but not to keep it.
    addLayer(result('highlight', 'ndwi'));
    keepLayer(s.layerId.value!);
    expect(s.layer.value).toMatchObject({ trial: true, result: { title: 'ndwi' } });
  });

  it('lays a band over a picture, and either can be seen by itself', () => {
    const shows = () => s.layers.value.filter((l) => s.onMap.value.includes(l.id)).map(layerName);
    s.layers.value = [];
    s.step.value = 'look';
    addView(s.views.value.find((v) => v.id === 'plants')!);
    addView(bandView(s.scene.value!, 'nir'));
    expect(names()).toEqual(['nir', 'Plants glow red']);
    expect(shows()).toEqual(['nir', 'Plants glow red']);
    showAlone(idOf('Plants glow red'));
    expect(shows()).toEqual(['Plants glow red']);
    bringBack();
    expect(shows()).toEqual(['nir', 'Plants glow red']);
    showPicture();
    expect(shows()).toEqual([]);
    // The same view again is the layer that is there already, and comes to the top.
    addView(s.views.value.find((v) => v.id === 'plants')!);
    expect(names()).toEqual(['Plants glow red', 'nir']);
    expect(shows()).toEqual(['Plants glow red']);
  });

  it('shows the picture again as soon as the user changes how it looks', () => {
    s.layers.value = [];
    s.step.value = 'look';
    s.viewId.value = 'natural';
    addView(s.view.value!);
    expect(keptView(s.view.value!)).toBeDefined();
    addRelief('hillshade');
    expect(s.onMap.value).toHaveLength(2);
    s.viewId.value = 'plants';
    expect(s.layers.value.map((l) => [layerName(l), s.onMap.value.includes(l.id)])).toEqual([['Hillshade', true], ['Natural colour', false]]);
    expect(keptView(s.view.value!)).toBeUndefined();
    bringBack();
    expect(s.onMap.value).toHaveLength(2);
  });

  it('keeps a view off the picture where the picture itself is wanted', () => {
    addView(bandView(s.scene.value!, 'nir'));
    const shows = (side: 'left' | 'right') => s.faces.value![side].layers.map(layerName);
    expect(shows('left')[0]).toBe('nir');
    s.showing.value = 'picture';
    expect(shows('left')).toEqual([]);
    toggleLayer(idOf('nir'));
    expect(shows('left'), 'it comes back alone').toEqual(['nir']);
    s.layers.value = s.layers.value.filter((l) => l.kind === 'picture');
    s.step.value = 'look';
    splitScreen(0.5);
    expect([shows('left'), shows('right')]).toEqual([[], ['nir']]);
  });

  it('adds a finished result as a layer without a stop in between', () => {
    addLayer(result('highlight', 'ndwi'));
    addKept(result('highlight', 'nbr'));
    expect(names()).toEqual(['nbr', 'ndwi', 'group', 'ndvi']);
    expect(s.results.value.map((l) => l.trial)).toEqual([false, true, false, false]);
  });

  it('puts a slope map in the place of a hillshade and back, with the settings of both', () => {
    addRelief('hillshade');
    const first = of('Hillshade') as s.ReliefLayer;
    s.changeLayer(first.id, { light: 90 });
    const turn = (name: string, shows: s.ReliefLayer['shows']) => turnRelief(of(name) as s.ReliefLayer, shows);
    turn('Hillshade', 'slope');
    expect(names()).not.toContain('Hillshade');
    // Each begins with a look that leaves level ground alone.
    expect(of('Slope map')).toMatchObject({ id: first.id, blend: 'multiply' });
    s.changeLayer(first.id, { colours: 'warm' });
    turn('Slope map', 'hillshade');
    expect(of('Hillshade')).toMatchObject({ blend: first.blend, opacity: first.opacity, light: 90 });
    // A way of blending that the user chose stays.
    s.changeLayer(first.id, { blend: 'normal', opacity: 1 });
    turn('Hillshade', 'slope');
    expect(of('Slope map')).toMatchObject({ blend: 'normal', opacity: 1, colours: 'warm' });
    // Both can be there, and no two layers have the same name.
    addRelief('hillshade');
    expect(names().slice(0, 2)).toEqual(['Hillshade', 'Slope map']);
    turn('Hillshade', 'slope');
    expect(names().slice(0, 2)).toEqual(['Slope map, copy', 'Slope map']);
  });

  it('puts a hillshade beside the picture without it', () => {
    addRelief('hillshade');
    copyPicture();
    const shows = (side: 'left' | 'right') => s.faces.value![side].layers.map(layerName);
    splitScreen(0.5);
    chooseSide('left', 'picture');
    chooseSide('right', 'results');
    expect(shows('left')).toEqual(['Hillshade', 'Natural colour, copy']);
    expect(shows('right')).toEqual(['Hillshade', 'group', 'Natural colour, copy']);
    chooseSide('right', `layer ${idOf('Hillshade')}`);
    expect(shows('left')).not.toContain('Hillshade');
    expect(shows('left')).toHaveLength(1);
    expect(shows('right')).toEqual(['Hillshade']);
    // The stack stays as the user laid it.
    chooseSide('left', 'results');
    expect(shows('left')).toContain('Hillshade');
  });

  it('keeps the hillshade on another date of the same ground, and drops it when the place changes', () => {
    addRelief('hillshade');
    copyPicture();
    s.showScene(scene(grid(103.8, 13.5), { date: '2026-02-02' }), null);
    expect(s.layers.value.map((l) => l.kind)).toEqual(['relief', 'picture']);
    s.showScene(scene(grid(103.82, 13.48, 300)), null);
    expect(s.layers.value.map((l) => l.kind), 'a part of it').toEqual(['relief', 'picture']);
    s.showScene(scene(grid(104.8, 13.5)), null);
    expect(s.layers.value.some((l) => l.kind === 'relief'), 'the archive is not told about a new place').toBe(false);
  });
});
