/// <reference lib="webworker" />
import type * as Ort from 'onnxruntime-web/wasm';
import { INPUT, LOW } from '../core/outline';
import type { Answer, Order, Reply } from './outliner';

declare const self: DedicatedWorkerGlobalScope;

interface Engine {
  ort: typeof Ort;
  encoder: Ort.InferenceSession;
  decoder: Ort.InferenceSession;
  graphics: boolean;
}

let engine: Engine | null = null;
let files: { encoder: Uint8Array; decoder: Uint8Array } | null = null;
/** What the model made of each part of the picture it has read. Clicks need only this and not the picture. */
const read = new Map<string, Ort.Tensor>();

/** A graphics card reads a picture many times faster than the processor. Software that only imitates one is slower, so it does not count. */
async function hasGraphicsCard(): Promise<boolean> {
  if (!('Suspending' in WebAssembly)) return false;
  const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
  return Boolean(adapter) && !adapter!.info?.isFallbackAdapter;
}

async function start(graphics: boolean): Promise<Engine> {
  const ort: typeof Ort = graphics ? await import('onnxruntime-web/jspi') : await import('onnxruntime-web/wasm');
  // More threads need a header that GitHub Pages does not send.
  ort.env.wasm.numThreads = 1;
  const [encoder, decoder] = [
    await ort.InferenceSession.create(files!.encoder, { executionProviders: [graphics ? 'webgpu' : 'wasm'] }),
    // Clicks are so little work that moving them to the graphics card would not pay.
    await ort.InferenceSession.create(files!.decoder, { executionProviders: ['wasm'] }),
  ];
  return { ort, encoder, decoder, graphics };
}

/** Fetches a file and unpacks it, unless the server or the browser has already done so. */
async function fetchFile(url: string, got: (bytes: number) => void): Promise<Uint8Array> {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`The model could not be fetched (${r.status}).`);
  const counted = r.body.pipeThrough(
    new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform(chunk, out) {
        got(chunk.byteLength);
        out.enqueue(chunk);
      },
    }),
  );
  const whole = new Uint8Array(await new Response(counted).arrayBuffer());
  if (whole[0] !== 0x1f || whole[1] !== 0x8b) return whole;
  return new Uint8Array(await new Response(new Blob([whole]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

/** The part of the picture at the size the model wants, with its longer side filling that size. */
function enlarge(rgba: Uint8ClampedArray<ArrayBuffer>, width: number, height: number): { data: Float32Array; width: number; height: number } {
  const small = new OffscreenCanvas(width, height);
  small.getContext('2d')!.putImageData(new ImageData(rgba, width, height), 0, 0);
  const k = INPUT / Math.max(width, height);
  const [w, h] = [Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k))];
  const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
  c.fillRect(0, 0, w, h);
  c.imageSmoothingQuality = 'high';
  c.drawImage(small, 0, 0, w, h);
  const px = c.getImageData(0, 0, w, h).data;
  const data = new Float32Array(w * h * 3);
  for (let i = 0, o = 0; i < px.length; i += 4) {
    data[o++] = px[i];
    data[o++] = px[i + 1];
    data[o++] = px[i + 2];
  }
  return { data, width: w, height: h };
}

async function encode(e: Engine, order: Extract<Order, { do: 'read' }>): Promise<Ort.Tensor> {
  const { data, width, height } = enlarge(order.rgba, order.width, order.height);
  const out = await e.encoder.run({ input_image: new e.ort.Tensor('float32', data, [height, width, 3]) });
  const made = out.image_embeddings;
  return new e.ort.Tensor('float32', new Float32Array((await made.getData()) as Float32Array), made.dims);
}

async function obey(order: Order, report: (progress: number | null, label: string) => void): Promise<unknown> {
  switch (order.do) {
    case 'load': {
      let got = 0;
      const count = (n: number): void => {
        got += n;
        report(Math.min(1, got / order.bytes), 'Fetching the model, which your browser then keeps');
      };
      const [encoder, decoder] = await Promise.all([fetchFile(order.encoder, count), fetchFile(order.decoder, count)]);
      files = { encoder, decoder };
      report(null, 'Starting the model');
      engine = await start(await hasGraphicsCard()).catch((err) => {
        console.warn('Outline goes on without the graphics card', err);
        return start(false);
      });
      return { graphics: engine.graphics };
    }
    case 'read': {
      const began = performance.now();
      try {
        read.set(order.key, await encode(engine!, order));
      } catch (err) {
        if (!engine!.graphics) throw err;
        console.warn('Outline goes on without the graphics card', err);
        engine = await start(false);
        read.set(order.key, await encode(engine, order));
      }
      return { graphics: engine!.graphics, ms: performance.now() - began };
    }
    case 'forget':
      read.delete(order.key);
      return {};
    case 'trace': {
      const { ort, decoder } = engine!;
      const seen = read.get(order.key);
      if (!seen) throw new Error('That part of the picture has not been read.');
      const labels = [...order.labels];
      const points = order.points.flat();
      // The model expects an empty point in place of a missing box.
      if (!labels.includes(2)) {
        labels.push(-1);
        points.push(0, 0);
      }
      const tensor = (data: ArrayLike<number>, dims: number[]): Ort.Tensor => new ort.Tensor('float32', Float32Array.from(data), dims);
      const out = await decoder.run({
        image_embeddings: seen,
        point_coords: tensor(points, [1, labels.length, 2]),
        point_labels: tensor(labels, [1, labels.length]),
        mask_input: tensor(order.before ?? new Float32Array(LOW * LOW), [1, 1, LOW, LOW]),
        has_mask_input: tensor([order.before ? 1 : 0], [1]),
        orig_im_size: tensor([LOW, LOW], [2]),
      });
      const all = (await out.low_res_masks.getData()) as Float32Array;
      // The first answer is meant for a box or several clicks. The other three are a part, a middle size and a whole, for a single click.
      return (order.several ? [1, 2, 3] : [0]).map((i): Answer => ({ scores: all.slice(i * LOW * LOW, (i + 1) * LOW * LOW) }));
    }
  }
}

// One at a time, because the model cannot do two things at once.
let line: Promise<void> = Promise.resolve();
self.onmessage = (e: MessageEvent<{ id: number; order: Order }>) => {
  const { id, order } = e.data;
  const reply = (r: Reply): void => self.postMessage({ id, ...r });
  line = line.then(() =>
    obey(order, (progress, label) => reply({ progress, label })).then(
      (output) => reply({ output }),
      (err) => reply({ error: err instanceof Error ? err.message : String(err) }),
    ),
  );
};
