import { beforeEach, describe, expect, it, vi } from 'vitest';
import { describeAt } from '../../src/actions';
import { gridBox, pixelToLngLat } from '../../src/core/geo';
import { canopyFiles, canopyGrid, canopyOnto, paintTrees, tallAt, treesThere, usualTallest, type Canopy } from '../../src/core/trees';
import type { Grid, Scene } from '../../src/core/types';
import { hiddenBy, layerName, pictureAlone, removeLayer } from '../../src/layers';
import { heldBy, isReady, madeWith } from '../../src/pixels';
import { citeTrees } from '../../src/sources/trees';
import * as s from '../../src/state';
import { addTrees, tallestOf, treesFound, treesPainting } from '../../src/trees';

/** One tree of 20 m, scrub of half a metre, open ground, and a corner beyond the map. */
const stand = ({ width, height }: Grid): Float32Array => Float32Array.from({ length: width * height }, (_, i) => (i === 0 ? 20 : i === 1 ? 0.5 : i === width * height - 1 ? NaN : i % 5 === 0 ? 8 : 0));
const read = vi.fn(async (image: Grid): Promise<Canopy> => ({ grid: canopyGrid(image), tall: stand(canopyGrid(image)) }));
vi.mock('../../src/sources/trees', async (real) => ({ ...(await real<object>()), readCanopy: (g: Grid) => read(g) }));

const UTM = '+proj=utm +zone=48 +datum=WGS84 +units=m +no_defs';
const grid = (width: number, height: number, res = 10): Grid => ({ proj: UTM, epsg: 32648, left: 380_000, top: 1_490_000, resX: res, resY: res, width, height });

describe('the files of tree heights', () => {
  it('are named by the squares of web maps', () => {
    // Undoes the name: every digit halves the square that is left.
    const boxOf = (key: string): [number, number, number, number] => {
      const [x, y] = [...key].reduce(([x, y], d) => [x * 2 + (Number(d) & 1), y * 2 + (Number(d) >> 1)], [0, 0]);
      const lat = (row: number): number => (Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / 1024))) * 180) / Math.PI;
      return [(x / 1024) * 360 - 180, lat(y + 1), ((x + 1) / 1024) * 360 - 180, lat(y)];
    };
    const g = grid(800, 800);
    const keys = canopyFiles(g);
    expect(keys.every((k) => /^[0-3]{10}$/.test(k))).toBe(true);
    const [west, south, east, north] = gridBox(g);
    const boxes = keys.map(boxOf);
    expect(Math.min(...boxes.map((b) => b[0]))).toBeLessThanOrEqual(west);
    expect(Math.min(...boxes.map((b) => b[1]))).toBeLessThanOrEqual(south);
    expect(Math.max(...boxes.map((b) => b[2]))).toBeGreaterThanOrEqual(east);
    expect(Math.max(...boxes.map((b) => b[3]))).toBeGreaterThanOrEqual(north);
    for (const b of boxes) expect(b[0] < east && b[2] > west && b[1] < north && b[3] > south, 'none too many').toBe(true);
  });

  it('are read with finer pixels than a coarse image has, as far as there is room', () => {
    expect(canopyGrid(grid(300, 300))).toMatchObject({ width: 2400, resX: 1.25 });
    expect(canopyGrid(grid(800, 800))).toMatchObject({ width: 2400, left: 380_000, top: 1_490_000 });
    const large = grid(3000, 3000);
    expect(canopyGrid(large)).toBe(large);
    const sharp = grid(2000, 2000, 0.6);
    expect(canopyGrid(sharp), 'nothing finer than the map itself').toBe(sharp);
  });
});

describe('how trees look', () => {
  const g = grid(4, 2);
  const c = (tall: number[]): Canopy => ({ grid: g, tall: Float32Array.from(tall) });

  it('leaves open ground and unknown ground uncoloured', () => {
    const out = paintTrees(c([0, 0.9, 1, 10, 20, 90, NaN, 5]), 20, 'green');
    expect(Array.from({ length: 8 }, (_, i) => out[i * 4 + 3])).toEqual([0, 0, 255, 255, 255, 255, 0, 255]);
    expect([...out.slice(16, 19)], 'taller than the limit looks the same').toEqual([...out.slice(20, 23)]);
    expect(out[8] + out[9] + out[10], 'taller is darker').toBeGreaterThan(out[12] + out[13] + out[14]);
  });

  it('suggests a limit that suits the place', () => {
    const wood = (most: number) => ({ grid: g, tall: Float32Array.from({ length: 1000 }, (_, i) => (most * i) / 1000) });
    expect(usualTallest(wood(3)), 'scrub').toBe(5);
    expect(usualTallest(wood(8))).toBe(8);
    expect(usualTallest(wood(32))).toBe(35);
    expect(usualTallest(wood(90))).toBe(60);
    expect(usualTallest(c([0, 0, 0, 0, 0, 0, 0, NaN]))).toBe(10);
  });

  it('tells no trees from no data', () => {
    expect(treesThere(c([0, 0, 0, 2, 0, 0, 0, 0]))).toBe('trees');
    expect(treesThere(c([0, 0, 0, 0.5, 0, 0, 0, NaN]))).toBe('none');
    expect(treesThere(c(Array(8).fill(NaN)))).toBe('no data');
  });

  it('counts the gaps when pixels are joined', () => {
    const half = canopyOnto(c([20, 0, 0, 0, 20, 0, 0, 0]), { ...g, resX: 20, resY: 20, width: 2, height: 1 }, 'average');
    expect([...half.tall]).toEqual([10, 0]);
    expect(tallAt(half, pixelToLngLat(half.grid, 0, 0))).toBe(10);
    expect(tallAt(half, [0, 0])).toBeNull();
  });
});

describe('the layer of trees', () => {
  const image = grid(30, 20);
  beforeEach(() => {
    s.scene.value = { id: 'a', title: 'A', kind: 'optical', units: 'reflectance', bands: [], cloud: null, grid: image, date: '2026-01-02' } as unknown as Scene;
    s.layers.value = [];
    s.trees.value = null;
    s.divider.value = null;
    s.step.value = 'look';
    read.mockClear();
  });
  const layer = () => s.layers.value.find((l): l is s.TreesLayer => l.kind === 'trees')!;

  it('asks for the heights once, and only when somebody wants them', async () => {
    expect(read).not.toHaveBeenCalled();
    addTrees();
    expect(layerName(layer())).toBe('Tree heights');
    expect(isReady(layer())).toBe(false);
    expect(heldBy(layer()), 'no other pixels before there are any').toBeNull();
    await vi.waitFor(() => expect(isReady(layer())).toBe(true));
    removeLayer(layer().id);
    addTrees();
    expect(isReady(layer())).toBe(true);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('keeps its own fine pixels, and says how tall the trees are', async () => {
    addTrees();
    await vi.waitFor(() => expect(isReady(layer())).toBe(true));
    const fine = canopyGrid(image);
    expect(madeWith(layer())).toBe(s.trees.value!.canopy.grid);
    expect(fine.width).toBe(240);
    expect(treesFound.value).toBe('trees');
    const say = (col: number, row: number) => describeAt(pixelToLngLat(fine, col, row), s.layers.value);
    expect(say(0, 0)).toEqual(['Trees about 20 m tall']);
    expect(say(1, 0)).toEqual(['No trees, or no data']);
    expect(say(239, 159)).toEqual([]);
    expect(tallestOf(layer())).toBe(8);
    s.changeLayer(layer().id, { tallest: 30 });
    expect(treesPainting(layer(), s.trees.value!.canopy).from).toContain(30);
  });

  it('hides nothing below it, because open ground stays clear', async () => {
    addTrees();
    addTrees();
    expect(s.layers.value.map(layerName)).toEqual(['Tree heights, copy', 'Tree heights']);
    s.changeLayer(s.layers.value[0].id, { opacity: 1 });
    expect(hiddenBy(s.layers.value[1])).toEqual([]);
    expect(pictureAlone()).toBe(true);
  });

  it('is cited as its makers ask, with the day', () => {
    expect(citeTrees(new Date('2026-12-26T12:00:00'))).toBe('Meta and World Resources Institute (WRI) - 2026. Version 2 High Resolution Canopy Height Maps (CHMv2). Source imagery for CHM © 2016 Vantor. Accessed 26 December 2026');
  });
});
