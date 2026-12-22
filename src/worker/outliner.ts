import type { Frame } from '../core/outline';

/** The page's side of the Outline model, which lives in a worker of its own and stays there between clicks. */

export type Order =
  | { do: 'load'; encoder: string; decoder: string; /** Size of both files together as they are sent. */ bytes: number }
  | { do: 'read'; key: string; rgba: Uint8ClampedArray<ArrayBuffer>; width: number; height: number }
  | { do: 'forget'; key: string }
  | {
      do: 'trace';
      key: string;
      /** Positions in the picture the model reads. */
      points: [number, number][];
      /** 1 adds, 0 takes away, 2 and 3 are the top left and bottom right of a box. */
      labels: number[];
      /** The scores of the answer that is being corrected. */
      before: Float32Array | null;
      /** Asks for a small, a middle and a large answer instead of one. */
      several: boolean;
    };

export interface Reply {
  progress?: number | null;
  label?: string;
  output?: unknown;
  error?: string;
}

export interface Answer {
  /** LOW by LOW scores. Above 0 is inside. */
  scores: Float32Array;
}

const MODEL = { encoder: 'models/mobile-sam/encoder.onnx.gz', decoder: 'models/mobile-sam/decoder.onnx.gz', bytes: 18_401_188 };
/** Each part of the picture takes 4 MB once it has been read. */
const MOST_KEPT = 12;

export class Outliner {
  private readonly worker = new Worker(new URL('./outline.worker.ts', import.meta.url), { type: 'module' });
  private readonly waiting = new Map<number, { done: (v: never) => void; fail: (e: Error) => void; report?: (p: number | null, label: string) => void }>();
  private readonly parts = new Map<string, { frame: Frame; ready: Promise<void> }>();
  private next = 1;
  graphics = false;
  /** How long the last part took to read. */
  ms: number | null = null;

  constructor() {
    this.worker.onmessage = (e: MessageEvent<Reply & { id: number }>) => {
      const w = this.waiting.get(e.data.id);
      if (!w) return;
      if (e.data.label !== undefined) return w.report?.(e.data.progress ?? null, e.data.label);
      this.waiting.delete(e.data.id);
      if (e.data.error !== undefined) w.fail(new Error(e.data.error));
      else w.done(e.data.output as never);
    };
    this.worker.onerror = (e) => this.stop(new Error(e.message || 'The outline model stopped unexpectedly.'));
  }

  private ask<T>(order: Order, give: Transferable[] = [], report?: (p: number | null, label: string) => void): Promise<T> {
    return new Promise((done, fail) => {
      const id = this.next++;
      this.waiting.set(id, { done, fail, report });
      this.worker.postMessage({ id, order }, give);
    });
  }

  async load(report: (p: number | null, label: string) => void): Promise<void> {
    const at = (path: string): string => new URL(path, document.baseURI).href;
    const r = await this.ask<{ graphics: boolean }>({ do: 'load', encoder: at(MODEL.encoder), decoder: at(MODEL.decoder), bytes: MODEL.bytes }, [], report);
    this.graphics = r.graphics;
  }

  /** Parts read so far from one picture. */
  framesOf(picture: string): Frame[] {
    return [...this.parts].filter(([key]) => key.startsWith(`${picture}|`)).map(([, p]) => p.frame);
  }

  /** Reads a part of the picture, unless it is known already. */
  read(key: string, frame: Frame, cut: () => Uint8ClampedArray<ArrayBuffer>): Promise<void> {
    const known = this.parts.get(key);
    if (known) {
      // The one used last is the last to be forgotten.
      this.parts.delete(key);
      this.parts.set(key, known);
      return known.ready;
    }
    const rgba = cut();
    const ready = this.ask<{ graphics: boolean; ms: number }>({ do: 'read', key, rgba, width: frame.width, height: frame.height }, [rgba.buffer]).then(
      (r) => {
        this.graphics = r.graphics;
        this.ms = r.ms;
      },
      (e) => {
        this.parts.delete(key);
        throw e;
      },
    );
    this.parts.set(key, { frame, ready });
    if (this.parts.size > MOST_KEPT) {
      const [oldest] = this.parts.keys();
      this.parts.delete(oldest);
      void this.ask({ do: 'forget', key: oldest });
    }
    return ready;
  }

  trace(order: Omit<Extract<Order, { do: 'trace' }>, 'do'>): Promise<Answer[]> {
    return this.ask({ do: 'trace', ...order });
  }

  stop(why: Error = new DOMException('Stopped', 'AbortError')): void {
    this.worker.terminate();
    for (const w of this.waiting.values()) w.fail(why);
    this.waiting.clear();
    this.parts.clear();
  }
}
