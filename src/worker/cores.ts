import { buffersIn } from './buffers';
import { strips, type StripName, type Strips } from './strips';

export interface Piece {
  from: number;
  to: number;
}

/** Cuts 0 to total into pieces of about this size. */
export function piecesOf(total: number, size: number): Piece[] {
  const count = Math.max(1, Math.ceil(total / size));
  return Array.from({ length: count }, (_, i) => ({ from: Math.floor((i * total) / count), to: Math.floor(((i + 1) * total) / count) }));
}

/** Pieces still to do, and how fast the processor is getting through them. */
export interface Queue {
  left: Piece[];
  /** Pieces that all cores together finish in a millisecond. 0 until the first ones are done. */
  pace(): number;
  done(piece: Piece): void;
}

/** Another pair of hands, such as the graphics card. It takes pieces off the queue and puts back any it could not finish. */
export type Helper = (queue: Queue) => Promise<void>;

/**
 * All processor cores but one, which is left for the page so that the map keeps moving. GitHub Pages cannot send the
 * headers that let workers share memory, so each core is sent a copy of its own piece.
 */
export class Cores {
  readonly count: number;
  /** False where everything is done here, piece by piece: for small jobs, and in browsers without workers inside workers. */
  readonly shared: boolean;
  private readonly workers: Worker[] = [];

  constructor(worthSharing: boolean) {
    this.shared = worthSharing && typeof Worker !== 'undefined';
    this.count = this.shared ? Math.max(1, (navigator.hardwareConcurrency || 2) - 1) : 1;
  }

  /** Cuts pieces off with "cut", has them worked on, and hands each result to "keep". The order they finish in varies. */
  async each<K extends StripName>(
    name: K,
    shared: Strips[K]['shared'],
    pieces: Piece[],
    cut: (piece: Piece) => Strips[K]['in'],
    keep: (output: Strips[K]['out'], piece: Piece) => void,
    options: { onProgress?: (p: number) => void; helper?: Helper } = {},
  ): Promise<void> {
    const began = performance.now();
    let done = 0;
    let byCores = 0;
    const tick = (): void => options.onProgress?.(++done / pieces.length);
    const queue: Queue = {
      left: [...pieces],
      pace: () => byCores / (performance.now() - began),
      done: tick,
    };
    const lane = async (work: (input: Strips[K]['in']) => Strips[K]['out'] | Promise<Strips[K]['out']>): Promise<void> => {
      for (let piece = queue.left.shift(); piece; piece = queue.left.shift()) {
        keep(await work(cut(piece)), piece);
        byCores++;
        tick();
      }
    };
    const cores = async (): Promise<void> => {
      if (!this.shared) return lane((input) => strips[name](shared, input));
      const lanes = Math.min(this.count, pieces.length);
      while (this.workers.length < lanes) this.workers.push(new Worker(new URL('./strip.worker.ts', import.meta.url), { type: 'module' }));
      const hired = this.workers.slice(0, lanes);
      for (const w of hired) w.postMessage({ name, shared });
      await Promise.all(hired.map((w) => lane((input) => ask(w, input))));
    };
    await Promise.all([cores(), options.helper?.(queue)]);
    // Whatever the helper gave back after the cores had finished.
    if (queue.left.length) await cores();
  }

  close(): void {
    for (const w of this.workers.splice(0)) w.terminate();
  }
}

function ask<T>(worker: Worker, input: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<{ output: T } | { error: string }>) => ('error' in e.data ? reject(new Error(e.data.error)) : resolve(e.data.output));
    worker.onerror = (e) => reject(new Error(e.message || 'The analysis stopped unexpectedly.'));
    worker.postMessage({ input }, buffersIn(input));
  });
}
