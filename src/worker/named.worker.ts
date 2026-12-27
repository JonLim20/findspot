/// <reference lib="webworker" />
import type * as Ort from 'onnxruntime-web/jspi';
import { COARSE, INPUT, matchesIn, MOST_BOXES, strips, type Match } from '../core/named';
import { cutter, plainWords, type Vocabulary } from '../core/words';
import { fetchFile, fetchOnce } from './model';
import { MOST_KEPT, READER, SMALLER, WORDS, type Order, type Part, type Reply } from './namer';

declare const self: DedicatedWorkerGlobalScope;

type Report = (progress: number | null, label: string) => void;

interface Engine {
  ort: typeof Ort;
  reader: Ort.InferenceSession;
  finder: Ort.InferenceSession;
  examples: Ort.InferenceSession;
}

let engine: Engine | null = null;
let base = '';
/** Readings of common words, made beforehand with the largest word reader. */
let ready = new Map<string, Float32Array>();
let speller: { cut: ReturnType<typeof cutter>; words: Ort.InferenceSession } | null = null;
/** What the model made of the parts it read last. They stay on the graphics card, because they are large and only it needs them. */
const read = new Map<string, Ort.Tensor[]>();

async function load(report: Report): Promise<void> {
  let small = 0;
  let large = 0;
  const all = READER.bytes + SMALLER.bytes;
  const tell = (): void => report(Math.min(1, (small + large) / all), `Fetching the model, ${Math.round((small + large) / 1e6)} of ${Math.round(all / 1e6)} MB. Your browser then keeps it`);
  const count = (n: number): void => {
    small += n;
    tell();
  };
  const [weights, plan, finder, examples, table] = await Promise.all([
    fetchOnce(READER, (n) => {
      large = n;
      tell();
    }),
    ...[SMALLER.reader, SMALLER.finder, SMALLER.examples, SMALLER.ready].map((f) => fetchFile(base + f, count)),
  ]);
  report(null, 'Starting the model on the graphics card');
  const ort = await import('onnxruntime-web/jspi');
  ort.env.wasm.numThreads = 1;
  ort.env.webgpu.powerPreference = 'high-performance';
  // Errors only. It would otherwise report every small sum that it leaves to the processor.
  const card: Ort.InferenceSession.SessionOptions = { executionProviders: ['webgpu'], logSeverityLevel: 3 };
  engine = {
    ort,
    reader: await ort.InferenceSession.create(plan, { ...card, preferredOutputLocation: 'gpu-buffer', externalData: [{ path: 'reader.weights', data: weights }] }),
    finder: await ort.InferenceSession.create(finder, card),
    examples: await ort.InferenceSession.create(examples, card),
  };
  ready = readingsIn(table);
}

/** The ready-made readings: a list of the words with their lengths, and then the numbers in half precision. */
function readingsIn(file: Uint8Array<ArrayBuffer>): Map<string, Float32Array> {
  const view = new DataView(file.buffer);
  const size = view.getUint32(0, true);
  const { depth, words } = JSON.parse(new TextDecoder().decode(file.subarray(4, 4 + size))) as { depth: number; words: [string, number][] };
  let at = 4 + size;
  return new Map(
    words.map(([word, rows]) => {
      const values = Float32Array.from({ length: rows * depth }, (_, i) => half(view.getUint16(at + i * 2, true)));
      at += rows * depth * 2;
      return [word, values];
    }),
  );
}

function half(h: number): number {
  const sign = h & 0x8000 ? -1 : 1;
  const power = (h >> 10) & 31;
  const rest = h & 1023;
  return power ? sign * 2 ** (power - 15) * (1 + rest / 1024) : (sign * 2 ** -14 * rest) / 1024;
}

async function wordOf(text: string, report: Report): Promise<Float32Array<ArrayBuffer>> {
  const known = ready.get(plainWords(text));
  if (known) return known.slice();
  const { ort } = engine!;
  if (!speller) {
    let got = 0;
    const count = (n: number): void => {
      got += n;
      report(Math.min(1, got / WORDS.bytes), 'Fetching what the model needs to read new words');
    };
    const [words, vocabulary] = await Promise.all([fetchFile(base + WORDS.words, count), fetchFile(base + WORDS.vocabulary, count)]);
    speller = {
      cut: cutter(JSON.parse(new TextDecoder().decode(vocabulary)) as Vocabulary),
      // A few words are so little work that moving them to the graphics card would not pay.
      words: await ort.InferenceSession.create(words, { executionProviders: ['wasm'], logSeverityLevel: 3 }),
    };
  }
  const most = 16;
  const ids = speller.cut(text, most);
  const row = (of: (i: number) => number): Ort.Tensor => new ort.Tensor('int64', BigInt64Array.from({ length: most }, (_, i) => BigInt(of(i))), [1, most]);
  const { said } = await speller.words.run({ ids: row((i) => ids[i] ?? ids.at(-1)!), mask: row((i) => (i < ids.length ? 1 : 0)) });
  const values = (await said.getData()) as Float32Array;
  return new Float32Array(values.subarray(0, ids.length * said.dims[2]));
}

/** The part of the picture at the size the model wants. A part that is not square is stretched, which is how the model learned to see. */
function enlarge({ rgba, width, height }: Part): Float32Array {
  const small = new OffscreenCanvas(width, height);
  small.getContext('2d')!.putImageData(new ImageData(rgba!, width, height), 0, 0);
  const c = new OffscreenCanvas(INPUT, INPUT).getContext('2d', { willReadFrequently: true })!;
  c.fillRect(0, 0, INPUT, INPUT);
  c.imageSmoothingQuality = 'high';
  c.drawImage(small, 0, 0, INPUT, INPUT);
  const px = c.getImageData(0, 0, INPUT, INPUT).data;
  const one = INPUT * INPUT;
  const data = new Float32Array(one * 3);
  for (let i = 0; i < one; i++) for (let b = 0; b < 3; b++) data[b * one + i] = px[i * 4 + b] / 127.5 - 1;
  return data;
}

/** What the model makes of a part, from memory if it read it a moment ago. */
async function look(part: Part): Promise<Ort.Tensor[]> {
  const known = read.get(part.key);
  if (known) {
    // The one used last is the last to be forgotten.
    read.delete(part.key);
    read.set(part.key, known);
    return known;
  }
  const { ort, reader } = engine!;
  while (read.size >= MOST_KEPT) {
    const [oldest] = read.keys();
    for (const t of read.get(oldest)!) t.dispose();
    read.delete(oldest);
  }
  const out = await reader.run({ [reader.inputNames[0]]: new ort.Tensor('float32', enlarge(part), [1, 3, INPUT, INPUT]) });
  const seen = reader.outputNames.map((n) => out[n]);
  read.set(part.key, seen);
  return seen;
}

/** A graphics card that fails can answer with nonsense instead of an error. */
function sound(values: Float32Array): Float32Array {
  if (!values.every(Number.isFinite)) throw new Error('The model gave no usable answer.');
  return values;
}

async function show(order: Extract<Order, { do: 'show' }>): Promise<Float32Array<ArrayBuffer>> {
  const { ort, examples } = engine!;
  const [, , seen] = await look(order.part);
  const { boxes } = order;
  const n = Math.min(MOST_BOXES, boxes.length);
  const flags = (): Ort.Tensor => new ort.Tensor('int64', BigInt64Array.from({ length: MOST_BOXES }, (_, i) => (i < n ? 1n : 0n)), [1, MOST_BOXES]);
  const places = new Float32Array(MOST_BOXES * 4);
  const tables = [0, 1].map((axis) => {
    const all = new Float32Array(MOST_BOXES * 7 * COARSE);
    boxes.slice(0, n).forEach((b, i) => all.set(strips(b[axis], b[axis + 2]), i * 7 * COARSE));
    return new ort.Tensor('float32', all, [MOST_BOXES, 7, COARSE]);
  });
  boxes.slice(0, n).forEach((b, i) => places.set(b, i * 4));
  const { shown } = await examples.run({ seen, boxes: new ort.Tensor('float32', places, [1, MOST_BOXES, 4]), labels: flags(), mask: flags(), across: tables[0], down: tables[1] });
  const values = sound((await shown.getData()) as Float32Array);
  const depth = shown.dims[2];
  // A row for each box, and the last one, which sums them up.
  const out = new Float32Array((n + 1) * depth);
  out.set(values.subarray(0, n * depth));
  out.set(values.subarray(MOST_BOXES * depth), n * depth);
  return out;
}

async function find(order: Extract<Order, { do: 'find' }>): Promise<{ matches: Match[]; presence: number }> {
  const { ort, finder } = engine!;
  const [f0, f1, f2] = await look(order.part);
  const { values, used } = order.asked;
  const out = await finder.run({ f0, f1, f2, prompt: new ort.Tensor('float32', values, [1, used.length, values.length / used.length]), mask: new ort.Tensor('int64', BigInt64Array.from(used, BigInt), [1, used.length]) });
  const [logits, presence, masks] = await Promise.all([out.logits, out.presence, out.masks].map(async (t) => sound((await t.getData()) as Float32Array)));
  return { matches: matchesIn(logits, presence[0], masks), presence: 1 / (1 + Math.exp(-presence[0])) };
}

async function obey(order: Order, report: Report): Promise<{ output: unknown; give?: Transferable[] }> {
  switch (order.do) {
    case 'load':
      ({ base } = order);
      return { output: await load(report) };
    case 'word':
      return { output: await wordOf(order.text, report) };
    case 'show':
      return { output: await show(order) };
    case 'find': {
      const output = await find(order);
      return { output, give: output.matches.map((m) => m.scores.buffer) };
    }
  }
}

// One order at a time, because the graphics card can only do one.
let line: Promise<void> = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<{ id: number; order: Order }>) => {
  const { id, order } = data;
  line = line.then(async () => {
    try {
      const { output, give = [] } = await obey(order, (progress, label) => self.postMessage({ id, progress, label } satisfies Reply & { id: number }));
      self.postMessage({ id, output }, give);
    } catch (e) {
      console.error(e);
      self.postMessage({ id, error: e instanceof Error ? e.message : String(e) } satisfies Reply & { id: number });
    }
  });
};
