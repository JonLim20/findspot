import * as ort from 'onnxruntime-web/wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import type { TrainingSet } from '../../src/core/forest';
import { HELPERS, measuresOf, readModel, suits, TILE, writeModel, writeTraining, type GroupModel, type SavedModel, type TaughtModel } from '../../src/core/model';
import { computeMeasure, MEASURES } from '../../src/core/measures';
import { NO_PRINT, printBands, PRINT_NUMBERS, type Prints } from '../../src/core/prints';
import { readTable } from '../../src/core/spectra';
import { SNIPPET_BANDS } from '../../src/core/snippets';
import { seededRandom } from '../../src/core/stats';
import { texture } from '../../src/core/texture';
import type { Band, BandKey, Scene } from '../../src/core/types';
import { runners, type LearnBy } from '../../src/worker/jobs';

const W = 130;
const H = 90;
const KEYS: BandKey[] = ['blue', 'green', 'red', 'nir', 'swir1'];
/** What each kind of ground reflects in the bands above. */
const GROUND = [[0.05, 0.08, 0.04, 0.45, 0.2], [0.12, 0.16, 0.22, 0.3, 0.38], [0.06, 0.05, 0.03, 0.02, 0.01]];
const kindAt = (i: number): number => Math.floor((i % W) / 44) % 3;

/** A made-up picture of three kinds of ground, with a gap, an edge of zeros and a roof that nobody taught. */
function picture(seed: number): Band[] {
  const random = seededRandom(seed);
  const bands = KEYS.map((key, b): Band => ({ key, label: key, data: Float32Array.from({ length: W * H }, (_, i) => GROUND[kindAt(i)][b] * (0.7 + 0.6 * random()) + 0.01 * random()) }));
  bands.forEach(({ data }, b) => {
    for (let i = 0; i < 300; i++) data[i] = b === 2 && i % W > 40 ? NaN : data[i];
    for (let y = 0; y < H; y++) for (let x = 0; x < 6; x++) data[y * W + x] = 0;
    for (let i = 5000; i < 5020; i++) data[i] = 0.95;
  });
  return bands;
}

/** Findspot takes pixels of nothing but zeros out when it opens a file. */
const opened = (bands: Band[]): Band[] => {
  const empty = bands[0].data.map((_, i) => (bands.every((b) => b.data[i] === 0) ? 1 : 0));
  return bands.map((b) => ({ ...b, data: b.data.map((v, i) => (empty[i] ? NaN : v)) }));
};

const image: SavedModel['image'] = { sensorId: 'sentinel-2', sensorName: 'Sentinel-2', kind: 'optical', units: 'reflectance', date: '2026-01-02', pixel: 10.01, onMap: 10 };
const bandsOf = (bands: Band[]) => bands.map(({ key, label }) => ({ key, label }));
const CLASSES = [{ name: 'Forest', color: '#155a30' }, { name: 'Bare “soil”', color: '#c08a4a' }, { name: 'Water', color: '#2b7fe1' }];

const prints: Prints = {
  by: 2,
  width: W / 2,
  numbers: Array.from({ length: PRINT_NUMBERS }, (_, n) => Int8Array.from({ length: (W / 2) * (H / 2) }, (_, i) => (i === 1000 ? NO_PRINT : ((n * 13) % 50) + ((i * 7 + n * 3) % 40) - 40 + (((i % (W / 2)) * 2) / 44 > 1 ? 20 : -20)))),
};

/** Steepness in degrees. Open sea has no heights, and Findspot takes it as level. */
const steep = Float32Array.from({ length: W * H }, (_, i) => (i % 97 === 5 ? NaN : ((i % W) * 5) / 44 + ((i * 31) % 17) / 9));
const level = steep.map((v) => (v === v ? v : 0));

/** Learns from a picture, and gives the map along with everything that is saved. */
async function teach(bands: Band[], by: LearnBy, { looks = 'rough', used = KEYS, withPrints = false, withMore = false }: { looks?: 'rough' | 'snippets' | 'off'; used?: BandKey[]; withPrints?: boolean; withMore?: boolean } = {}): Promise<{ model: TaughtModel; labels: Uint8Array; unreliable: Uint8Array }> {
  const own = bands.filter((b) => used.includes(b.key));
  const scene = { bands: own, units: 'reflectance', kind: 'optical' } as Scene;
  const extra = MEASURES.filter((m) => HELPERS.includes(m.id) && m.kinds.includes('optical') && m.needs.every((k) => used.includes(k)));
  const ground = looks === 'rough' ? texture(own.map((b) => b.data), new Uint8Array(W * H).map((_, i) => (own.every((b) => b.data[i] === b.data[i]) ? 1 : 0)), W, H) : null;
  const parts = withMore ? await runners.pca({ bands: own.map((b) => b.data), hide: null, width: W, all: true }, () => {}) : null;
  const features = [...own.map((b) => b.data), ...extra.map((m) => computeMeasure(m, scene)), ...(ground ? [ground.rough, ground.even] : []), ...(parts?.components ?? []), ...(withMore ? [level] : [])];
  const every = Int32Array.from({ length: W * H }, (_, i) => i);
  const likes = looks === 'snippets' ? await runners.snippets({ bands: own.map((b) => b.data), hide: null, places: every, width: W, height: H }, () => {}) : null;
  const x: number[] = [];
  const y: number[] = [];
  const group: number[] = [];
  for (let c = 0; c < 3; c++) {
    for (let k = 0; k < 14; k++) {
      for (let p = 0; p < 4; p++) {
        const i = (10 + k * 5) * W + c * 44 + 10 + ((k * 7) % 25) + p;
        x.push(...features.map((f) => f[i]), ...(likes ? likes.scores.subarray(i * SNIPPET_BANDS, (i + 1) * SNIPPET_BANDS) : []), ...(withPrints ? printBands(prints, W, i, i + 1).map((b) => b[0]) : []));
        y.push(c);
        group.push(c * 14 + k);
      }
    }
  }
  const training: TrainingSet = { x: Float32Array.from(x), y: Uint8Array.from(y), group: Int32Array.from(group), features: features.length + (likes ? SNIPPET_BANDS : 0) + (withPrints ? PRINT_NUMBERS : 0), classes: 3 };
  const r = await runners.teach({ bands: features, snippets: likes && { snippets: likes.snippets, cloud: null }, prints: withPrints ? prints : null, hide: null, training, by, tidy: 0, width: W, height: H }, () => {});
  const { importance, confusion, machine } = r.test!;
  return {
    model: {
      method: 'teach', bands: bandsOf(bands), used: own.map((b) => b.key), image, saved: '2026-12-31', classes: CLASSES, measures: extra.map((m) => m.id), scale: ground?.scale ?? null, patterns: parts && { loadings: parts.loadings, mean: parts.mean, sd: parts.sd }, slope: withMore, snippets: likes?.snippets ?? null, prints: withPrints ? 2025 : null,
      learnt: r.learnt, training, before: ['Sentinel-2, 3 May 2024'], confusion, importance, ...(machine ? { setting: { cost: machine.cost, clicks: machine.clicks } } : {}),
    },
    labels: r.labels,
    unreliable: r.unlike.map((v, i) => v | r.unsure[i]),
  };
}

/** Runs a file in ONNX Runtime, the program that most others use to run such models. */
async function runElsewhere(file: Uint8Array, bands: Float32Array[], width = W, height = H): Promise<Record<string, { channels: number; at: (c: number, i: number) => number }>> {
  const session = await ort.InferenceSession.create(file);
  const input = new Float32Array(bands.length * TILE * TILE).fill(NaN);
  bands.forEach((b, c) => {
    for (let y = 0; y < height; y++) input.set(b.subarray(y * width, (y + 1) * width), (c * TILE + y) * TILE);
  });
  const out = await session.run({ bands: new ort.Tensor('float32', input, [1, bands.length, TILE, TILE]) });
  return Object.fromEntries(
    Object.entries(out).map(([name, t]) => [name, { channels: t.dims[1], at: (c: number, i: number) => (t.data as Float32Array)[(c * TILE + Math.floor(i / width)) * TILE + (i % width)] }]),
  );
}

type Out = Awaited<ReturnType<typeof runElsewhere>>[string];
const strongest = (o: Out, i: number): number => {
  let best = 0;
  for (let c = 1; c < o.channels; c++) if (o.at(c, i) > o.at(best, i)) best = c;
  return best;
};
const all = Array.from({ length: W * H }, (_, i) => i);
const FOREST: LearnBy = { learner: 'forest', trees: 60 };
const MACHINE: LearnBy = { learner: 'svm', setting: null };

describe('a saved model', () => {
  const raw = picture(5);
  const bands = opened(raw);
  beforeAll(() => {
    ort.env.wasm.numThreads = 1;
    ort.env.logLevel = 'error';
  });

  it.each([['forest', FOREST, {}], ['svm', MACHINE, {}], ['forest, fewer bands and no texture', FOREST, { looks: 'off', used: ['green', 'nir'] as BandKey[] }], ['svm with fingerprints', MACHINE, { looks: 'off', withPrints: true }], ['forest with snippets', FOREST, { looks: 'snippets' }], ['svm with snippets and fingerprints', MACHINE, { looks: 'snippets', used: ['green', 'red', 'nir'] as BandKey[], withPrints: true }], ['forest with components and slope', FOREST, { withMore: true }], ['svm with everything', MACHINE, { looks: 'snippets', used: ['green', 'red', 'nir'] as BandKey[], withPrints: true, withMore: true }]] as const)('gives the same map in another program (%s)', async (_, by, how) => {
    const { model, labels, unreliable } = await teach(bands, by, how as Parameters<typeof teach>[2]);
    const file = writeModel(model, { title: 'A test', version: '1' });
    const out = await runElsewhere(file, [...raw.map((b) => b.data), ...('withMore' in how ? [steep] : []), ...('withPrints' in how ? printBands(prints, W, 0, W * H) : [])]);
    expect(new Set(labels)).toEqual(new Set([0, 1, 2, 3]));
    expect(unreliable.slice(5000, 5020).every((v) => v === 1)).toBe(true);
    expect(all.map((i) => strongest(out.votes, i))).toEqual([...labels]);
    expect(all.map((i) => out.unreliable.at(0, i))).toEqual([...unreliable]);
    // Shares of a pixel, which add up to 1 for trees.
    if (by === FOREST) expect(out.votes.at(1, 6000) + out.votes.at(2, 6000) + out.votes.at(3, 6000)).toBeCloseTo(1, 3);
  }, 60_000);

  it('groups another image the same way, and joined groups stay joined', async () => {
    const k = 5;
    const first = await runners.group({ bands: bands.map((b) => b.data), hide: null, k, tidy: 0, width: W, height: H }, () => {});
    const other = opened(picture(9));
    const again = await runners.group({ bands: other.map((b) => b.data), hide: null, k, known: first.sorting, tidy: 0, width: W, height: H }, () => {});
    const of = [0, 1, 2, 1, 3];
    const model: GroupModel = { method: 'group', bands: bandsOf(bands), used: KEYS, image, saved: '2026-12-31', classes: of.slice(0, 4).map((_, i) => ({ name: `Group ${i}`, color: '#123456' })), sorting: first.sorting, of };
    const out = await runElsewhere(writeModel(model, { title: 'A test', version: '1' }), other.map((b) => b.data));
    expect(all.map((i) => strongest(out.nearness, i))).toEqual([...again.labels].map((l) => (l ? of[l - 1] + 1 : 0)));
    expect(readModel(writeModel(model, { title: 'A test', version: '1' }))).toEqual(model);
  }, 60_000);

  it.each([['forest', FOREST, 'rough', false], ['svm', MACHINE, 'rough', false], ['forest with snippets', FOREST, 'snippets', false], ['forest with components and slope', FOREST, 'snippets', true]] as const)('opens again just as it was (%s)', async (_, by, looks, withMore) => {
    const { model, labels } = await teach(bands, by, { looks, withMore });
    const back = readModel(writeModel(model, { title: 'A test', version: '1' })) as TaughtModel;
    expect(back).toEqual(model);
    const own = back.used.map((k) => bands.find((b) => b.key === k)!);
    const ground = back.scale && texture(own.map((b) => b.data), new Uint8Array(W * H).map((_, i) => (own.every((b) => b.data[i] === b.data[i]) ? 1 : 0)), W, H, back.scale);
    const features = [...own.map((b) => b.data), ...measuresOf(back).map((m) => computeMeasure(m, { bands: own, units: 'reflectance', kind: 'optical' } as Scene)), ...(ground ? [ground.rough, ground.even] : []), ...(back.patterns ? await runners.components({ bands: own.map((b) => b.data), hide: null, known: back.patterns }, () => {}) : []), ...(back.slope ? [level] : [])];
    const r = await runners.teach({ bands: features, snippets: back.snippets && { snippets: back.snippets, cloud: null }, hide: null, training: back.training, by, known: back.learnt, tidy: 0, width: W, height: H }, () => {});
    expect(r.test).toBeNull();
    expect(r.labels).toEqual(labels);
  }, 60_000);
});

describe('a model from a file', () => {
  const about = { title: 'A test', version: '1' };
  const small = async (): Promise<TaughtModel> => (await teach(opened(picture(5)), { learner: 'forest', trees: 10 }, { looks: 'off' })).model;
  /** The file with its notes changed, as a careless or ill-meaning hand might. */
  const altered = (file: Uint8Array, from: string, to: string): Uint8Array => {
    const text = Buffer.from(file).toString('latin1');
    expect(text).toContain(from);
    expect(to.length).toBe(from.length);
    return new Uint8Array(Buffer.from(text.replace(from, to), 'latin1'));
  };

  it('says plainly why it cannot be opened', async () => {
    const file = writeModel(await small(), about);
    expect(() => readModel(new Uint8Array(0))).toThrow(/not an ONNX model/);
    expect(() => readModel(new TextEncoder().encode('{"type":"FeatureCollection"}'))).toThrow(/not an ONNX model/);
    expect(() => readModel(altered(file, 'findspot_data', 'fundspot_data'))).toThrow(/damaged/);
    expect(() => readModel(altered(file, '"edition":1', '"edition":9'))).toThrow(/newer Findspot/);
    expect(() => readModel(altered(file, '"used":["blue"', '"used":["glue"'))).toThrow(/damaged/);
    expect(() => readModel(altered(file, '"method":"teach"', '"method":"group"'))).toThrow(/damaged/);
    // Cut short at any point, as a broken download is.
    for (let part = 1; part < 20; part++) expect(() => readModel(file.slice(0, Math.floor((file.length * part) / 20)))).toThrow(/ONNX model|damaged|not made with Findspot/);
  });

  it('opens what was saved before models could hold components and slope, and keeps others from an older Findspot', async () => {
    const m = await small();
    const plain = writeModel(m, about);
    const older = altered(altered(plain, '"components":null', '"kilometres":null'), '"slope":false', '"slape":false');
    expect(readModel(older)).toEqual(m);
    const more = (await teach(opened(picture(5)), { learner: 'forest', trees: 10 }, { looks: 'off', withMore: true })).model;
    const file = writeModel(more, about);
    altered(file, '"edition":2', '"edition":1');
    expect(writeTraining(more).split('\r\n')[0]).toMatch(/,pca_1,pca_2,.*,slope$/);
    expect(() => readModel(altered(file, '"slope":true', '"slope":null'))).toThrow(/damaged/);
  }, 60_000);

  it('says whether it suits another image', async () => {
    const m = await small();
    const scene = { bands: opened(picture(1)), units: 'reflectance', sensorName: 'Sentinel-2', date: '2026-01-20' } as Pick<Scene, 'bands' | 'units' | 'sensorName' | 'date'>;
    expect(suits(m, scene, 10)).toEqual({ problem: null, notes: [] });
    expect(suits(m, { ...scene, bands: scene.bands.slice(0, 3) }, 10).problem).toMatch(/nir and swir1, which this image does not have/);
    expect(suits(m, { ...scene, units: 'raw' }, 10).problem).toMatch(/surface reflectance.*raw brightness/);
    expect(suits(m, { ...scene, sensorName: 'PlanetScope', date: '2026-07-01' }, 3).notes).toHaveLength(3);
    // The end of one year and the start of the next are the same season.
    expect(suits(m, { ...scene, date: '2024-12-15' }, 10).notes).toEqual([]);
  });

  it('gives its examples as a table', async () => {
    const m = await small();
    const table = readTable(writeTraining(m));
    expect(table[0]).toEqual(['class', 'class_id', 'example', ...KEYS, ...m.measures]);
    expect(table).toHaveLength(m.training.y.length + 1);
    const last = table.at(-1)!;
    expect(last.slice(0, 3)).toEqual(['Water', '3', '42']);
    expect(table.find((r) => r[1] === '2')![0]).toBe('Bare “soil”');
    last.slice(3).forEach((v, i) => expect(Number(v)).toBeCloseTo(m.training.x.at(i - last.length + 3)!, 5));
  });
});
