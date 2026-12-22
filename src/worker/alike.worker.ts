/// <reference lib="webworker" />
import type * as Ort from 'onnxruntime-web/wasm';
import { INPUT, innerSquares } from '../core/alike';
import type { Order, Reply } from './alikeReader';
import { fetchFile, hasGraphicsCard } from './model';

declare const self: DedicatedWorkerGlobalScope;

let model: { ort: typeof Ort; session: Ort.InferenceSession; graphics: boolean } | null = null;
/** Kept only beside a graphics card, in case the model has to start again without it. */
let spare: Uint8Array<ArrayBuffer> | null = null;

async function start(file: Uint8Array, graphics: boolean): Promise<NonNullable<typeof model>> {
  const ort: typeof Ort = graphics ? await import('onnxruntime-web/jspi') : await import('onnxruntime-web/wasm');
  // More threads need a header that GitHub Pages does not send. Several workers side by side do the same job.
  ort.env.wasm.numThreads = 1;
  return { ort, session: await ort.InferenceSession.create(file, { executionProviders: [graphics ? 'webgpu' : 'wasm'] }), graphics };
}

async function read(picture: Float32Array): Promise<Float32Array<ArrayBuffer>> {
  const { ort, session } = model!;
  const out = await session.run({ image: new ort.Tensor('float32', picture, [1, 3, INPUT, INPUT]) });
  const tokens = (await out.tokens.getData()) as Float32Array;
  // A graphics card that fails can answer with nonsense instead of an error.
  if (!Number.isFinite(tokens[0])) throw new Error('The model gave no usable answer.');
  return innerSquares(tokens);
}

async function obey(order: Order, reply: (r: Reply, give?: Transferable[]) => void): Promise<void> {
  if (order.do === 'fetch') {
    let got = 0;
    const file = await fetchFile(order.url, (n) => {
      got += n;
      reply({ progress: Math.min(1, got / order.bytes), label: 'Fetching the model, which your browser then keeps' });
    });
    reply({ progress: null, label: 'Starting the model' });
    model = await start(file, await hasGraphicsCard()).catch((err) => {
      console.warn('Find alike goes on without the graphics card', err);
      return start(file, false);
    });
    if (model.graphics) spare = file.slice();
    return reply({ graphics: model.graphics, file }, [file.buffer]);
  }
  if (order.do === 'start') {
    model = await start(order.file, false);
    return reply({ graphics: false });
  }
  let squares: Float32Array<ArrayBuffer>;
  try {
    squares = await read(order.picture);
  } catch (err) {
    if (!model!.graphics) throw err;
    console.warn('Find alike goes on without the graphics card', err);
    model = await start(spare!, false);
    squares = await read(order.picture);
  }
  reply({ graphics: model!.graphics, squares }, [squares.buffer]);
}

// The page gives each worker one order at a time.
self.onmessage = (e: MessageEvent<Order>) => {
  const reply = (r: Reply, give: Transferable[] = []): void => self.postMessage(r, give);
  obey(e.data, reply).catch((err) => reply({ error: err instanceof Error ? err.message : String(err) }));
};
