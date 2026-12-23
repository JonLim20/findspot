import { beforeEach, describe, expect, it } from 'vitest';
import { recolour, recolourTaught } from '../../src/actions';
import { colourSets, difference, FAR_APART, isUsing, OWN_COLOURS, tooAlike } from '../../src/core/classColours';
import { nameGroups } from '../../src/core/groups';
import { hexToRgb, renderResult } from '../../src/core/render';
import type { AnalysisResult, ClassInfo, MethodId } from '../../src/core/types';
import { addLayer } from '../../src/layers';
import * as s from '../../src/state';

/** What full colour blindness of each kind makes of linear light, from Machado, Oliveira and Fernandes 2009. */
const BLIND = {
  red: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  green: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  blue: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
function seenBy(kind: keyof typeof BLIND, hex: string): string {
  const light = hexToRgb(hex).map((v) => (v <= 10 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  const back = BLIND[kind].map((row) => Math.min(1, Math.max(0, row.reduce((sum, x, i) => sum + x * light[i], 0)))).map((v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
  return `#${back.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
}
const closest = (set: string[]): number => Math.min(...set.flatMap((a, i) => set.slice(i + 1).map((b) => difference(a, b))));

const made = (colours: string[]): ClassInfo[] => colours.map((color, i) => ({ value: i + 1, name: `Class ${i + 1}`, color, usual: color, share: 0.1, areaM2: 1 }));
const result = (method: MethodId, classes: ClassInfo[]): AnalysisResult => ({ method, title: method, settings: {}, kind: 'classes', classes, grid: { width: 3, height: 1 }, labels: Uint8Array.from([0, 1, 2]) }) as unknown as AnalysisResult;
const colours = () => s.result.value!.classes!.map((c) => c.color);

describe('ready sets of colours', () => {
  it('stay apart, with and without colour blindness', () => {
    const change = colourSets('compare', made(['#8f3b1b', '#dc9a6a', '#eceeea', '#7db9c2', '#14606e'])).map((x) => [...x.colours.values()]);
    expect(change).toHaveLength(3);
    for (const set of [FAR_APART, ...change]) {
      expect(closest(set)).toBeGreaterThan(11);
      for (const kind of ['red', 'green', 'blue'] as const) expect(closest(set.map((c) => seenBy(kind, c))), `${set} to someone blind to ${kind}`).toBeGreaterThan(9);
    }
  });

  it('give each group its own colour and keep water blue and plants green', () => {
    const bands = (['blue', 'green', 'red', 'nir'] as const).map((key) => ({ key }));
    const centres = [[0.05, 0.05, 0.04, 0.02], [0.03, 0.05, 0.03, 0.4], [0.03, 0.06, 0.05, 0.35], [0.1, 0.12, 0.15, 0.2], [0.2, 0.25, 0.3, 0.4], [0.03, 0.04, 0.04, 0.3], [0.06, 0.09, 0.09, 0.3], [0.08, 0.1, 0.12, 0.24], [0.11, 0.14, 0.18, 0.22], [0.02, 0.03, 0.03, 0.05]];
    const names = nameGroups(centres, bands, 'reflectance');
    const classes = made(names.map((n) => n.color)).map((c, i) => ({ ...c, name: names[i].name }));
    const [usual, apart] = colourSets('group', classes);
    expect(isUsing(classes, usual)).toBe(true);
    expect(new Set(apart.colours.values()).size).toBe(10);
    expect(classes[0].name).toMatch(/water/);
    expect(apart.colours.get(1)).toBe('#2b7fe1');
    expect(classes[5].name).toBe('Dense plants 1?');
    expect(apart.colours.get(6)).toBe('#155a30');
  });

  it('are not offered where the classes have them already', () => {
    expect(colourSets('teach', made(OWN_COLOURS.slice(2, 5)))).toEqual([]);
    expect(colourSets('teach', made(['#ff0000', '#ff2200']))).toHaveLength(2);
  });
});

describe('colours that look the same', () => {
  it('are pointed out only when the user chose them', () => {
    const classes = made(['#155a30', '#2b7fe1', '#165b31']);
    expect(tooAlike(classes)).toBeNull();
    const [a, b, c] = classes;
    expect(tooAlike([a, { ...b, color: '#155c30' }, c])?.map((x) => x.value)).toContain(2);
    expect(tooAlike([a, { ...b, color: '#ff0000' }])).toBeNull();
  });

  it('are fine when they are greys, which let a class step back', () => {
    const [a, b] = made(['#155a30', '#2b7fe1']);
    expect(tooAlike([{ ...a, color: '#dddddd' }, { ...b, color: '#dcdcdc' }])).toBeNull();
  });
});

describe('changing the colour of a class', () => {
  beforeEach(() => {
    s.layers.value = [];
    s.layerId.value = null;
    s.teachClasses.value = [];
    s.classColours.value = {};
  });

  it('paints the map with it, and leaves places without a class clear', () => {
    addLayer(result('group', made(['#155a30', '#2b7fe1'])));
    recolour(s.layerId.value!, new Map([[1, '#ff8000']]));
    expect(colours()).toEqual(['#ff8000', '#2b7fe1']);
    expect([...renderResult(s.result.value!, {})]).toEqual([0, 0, 0, 0, 255, 128, 0, 255, 43, 127, 225, 255]);
    expect([...renderResult(s.result.value!, { only: 1 })].slice(8)).toEqual([0, 0, 0, 0]);
  });

  it('is remembered for the same class of another run until the usual colour is back', () => {
    addLayer(result('compare', made(['#8f3b1b', '#dc9a6a']).map((c) => ({ ...c, same: `compare ${c.name}` }))));
    recolour(s.layerId.value!, new Map([[2, '#ff8000']]));
    expect(s.classColours.value).toEqual({ 'compare Class 2': '#ff8000' });
    recolour(s.layerId.value!, new Map(s.result.value!.classes!.map((c) => [c.value, c.usual])));
    expect(colours()).toEqual(['#8f3b1b', '#dc9a6a']);
    expect(s.classColours.value).toEqual({});
  });

  it('keeps the examples and the map made from them in step, from either side', () => {
    s.teachClasses.value = [{ id: 71, name: 'Forest', color: '#155a30', usual: '#155a30' }, { id: 72, name: 'Water', color: '#2b7fe1', usual: '#2b7fe1' }];
    addLayer(result('teach', made(['#155a30', '#2b7fe1']).map((c, i) => ({ ...c, taught: 71 + i }))));
    addLayer(result('group', made(['#155a30', '#2b7fe1'])));
    const teach = s.results.value.find((l) => l.result.method === 'teach')!.id;
    recolour(teach, new Map([[2, '#00ffff']]));
    expect(s.teachClasses.value.map((c) => c.color)).toEqual(['#155a30', '#00ffff']);
    recolourTaught(71, '#ff8000');
    expect(s.results.value.find((l) => l.id === teach)!.result.classes!.map((c) => c.color)).toEqual(['#ff8000', '#00ffff']);
    expect(colours(), 'another result keeps its own').toEqual(['#155a30', '#2b7fe1']);
  });
});
