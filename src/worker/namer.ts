import type { Asked, Match } from '../core/named';
import { STORE } from './store';

/** The page's side of the Find by name model, which lives in a worker of its own and stays there between questions. */

export type Order =
  | { do: 'load'; base: string }
  /** Turns words into the model's numbers. */
  | { do: 'word'; text: string }
  /** Turns boxed examples in a part of the picture into the model's numbers. */
  | { do: 'show'; part: Part; boxes: [number, number, number, number][] }
  | { do: 'find'; part: Part; asked: Asked };

/** A part of the picture. The pixels go along only when the worker does not hold the part any more. */
export interface Part {
  key: string;
  width: number;
  height: number;
  rgba: Uint8ClampedArray<ArrayBuffer> | null;
}

export interface Reply {
  progress?: number | null;
  label?: string;
  output?: unknown;
  error?: string;
}

/** The half of the model that reads pictures is too large for this site, so it comes from where its publishers keep it. Its fingerprint makes sure that it is the same file. */
export const READER = {
  url: 'https://huggingface.co/ai-babai/sam3-text-onnx/resolve/ace12d73da1617d09bd694a69f8e1f3763c75afc/onnx/vision_encoder_q4.onnx',
  bytes: 351_934_362,
  sha256: '0a49a08c56a5fdecd6d3b78c9a0fad458e68fe94adf4c4aa29701e8174e2c276',
  host: 'Hugging Face',
};
/** The rest comes from this site: a plan of the reader, the finder, the reader of examples, and ready-made readings of common words. */
export const SMALLER = { reader: 'reader.onnx.gz', finder: 'finder.onnx.gz', examples: 'examples.onnx.gz', ready: 'ready.bin.gz', bytes: 41_224_293 };
/** Read only when someone types a word that is not ready-made. */
export const WORDS = { words: 'words.onnx.gz', vocabulary: 'vocabulary.json.gz', bytes: 44_905_266 };

/** Whether the browser still holds the large file from an earlier visit. */
export async function readerIsHere(): Promise<boolean> {
  try {
    return Boolean(await (await caches.open(STORE)).match(READER.url));
  } catch {
    return false;
  }
}

export async function forgetReader(): Promise<void> {
  await caches.delete(STORE).catch(() => false);
}

/** Parts the worker keeps after it has read them, about 110 MB each. */
export const MOST_KEPT = 2;

type Report = (progress: number | null, label: string) => void;

export class Namer {
  private readonly worker = new Worker(new URL('./named.worker.ts', import.meta.url), { type: 'module' });
  private readonly waiting = new Map<number, { done: (v: never) => void; fail: (e: Error) => void; report?: Report }>();
  /** The parts the worker holds, the one used last at the end. */
  private held: string[] = [];
  private next = 1;

  constructor() {
    this.worker.onmessage = (e: MessageEvent<Reply & { id: number }>) => {
      const w = this.waiting.get(e.data.id);
      if (!w) return;
      if (e.data.label !== undefined) return w.report?.(e.data.progress ?? null, e.data.label);
      this.waiting.delete(e.data.id);
      if (e.data.error !== undefined) w.fail(new Error(e.data.error));
      else w.done(e.data.output as never);
    };
    this.worker.onerror = (e) => this.stop(new Error(e.message || 'The model stopped unexpectedly.'));
  }

  private ask<T>(order: Order, give: Transferable[] = [], report?: Report): Promise<T> {
    return new Promise((done, fail) => {
      const id = this.next++;
      this.waiting.set(id, { done, fail, report });
      this.worker.postMessage({ id, order }, give);
    });
  }

  load(report: Report): Promise<void> {
    return this.ask({ do: 'load', base: new URL('models/sam3/', document.baseURI).href }, [], report);
  }

  word(text: string, report: Report): Promise<Float32Array> {
    return this.ask({ do: 'word', text }, [], report);
  }

  show(key: string, size: { width: number; height: number }, cut: () => Uint8ClampedArray<ArrayBuffer>, boxes: [number, number, number, number][]): Promise<Float32Array> {
    const part = this.part(key, size, cut);
    return this.ask({ do: 'show', part, boxes }, part.rgba ? [part.rgba.buffer] : []);
  }

  find(key: string, size: { width: number; height: number }, cut: () => Uint8ClampedArray<ArrayBuffer>, asked: Asked): Promise<{ matches: Match[]; presence: number }> {
    const part = this.part(key, size, cut);
    return this.ask({ do: 'find', part, asked }, part.rgba ? [part.rgba.buffer] : []);
  }

  /** Whether a part would have to be read first, which is nearly all of the work. */
  holds(key: string): boolean {
    return this.held.includes(key);
  }

  private part(key: string, { width, height }: { width: number; height: number }, cut: () => Uint8ClampedArray<ArrayBuffer>): Part {
    const rgba = this.holds(key) ? null : cut();
    this.held = [...this.held.filter((k) => k !== key), key].slice(-MOST_KEPT);
    return { key, width, height, rgba };
  }

  stop(why: Error = new DOMException('Stopped', 'AbortError')): void {
    this.worker.terminate();
    for (const w of this.waiting.values()) w.fail(why);
    this.waiting.clear();
    this.held = [];
  }
}
