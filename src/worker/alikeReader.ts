/** The page's side of the Find alike model. Several copies read different parts of the image at once, and all of them stop when the image has been read. */

export type Order =
  | { do: 'fetch'; url: string; /** Size of the file as it is sent. */ bytes: number }
  | { do: 'start'; file: Uint8Array<ArrayBuffer> }
  | { do: 'read'; picture: Float32Array<ArrayBuffer> };

export interface Reply {
  progress?: number | null;
  label?: string;
  graphics?: boolean;
  file?: Uint8Array<ArrayBuffer>;
  squares?: Float32Array;
  error?: string;
}

const MODEL = { url: 'models/tips-s14/encoder.onnx.gz', bytes: 21_433_939 };

/** On four cores, three copies read twice as fast as one, and a fourth added nothing. */
function mostReaders(): number {
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  return memory < 4 ? 1 : Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
}

type Report = (progress: number | null, label: string) => void;

class Reader {
  private readonly worker = new Worker(new URL('./alike.worker.ts', import.meta.url), { type: 'module' });
  private fail: ((e: Error) => void) | null = null;

  ask(order: Order, give: Transferable[] = [], report?: Report): Promise<Reply> {
    return new Promise((done, fail) => {
      this.fail = fail;
      this.worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (data.label !== undefined) report?.(data.progress ?? null, data.label);
        else if (data.error !== undefined) fail(new Error(data.error));
        else done(data);
      };
      this.worker.onerror = (e) => fail(new Error(e.message || 'The model stopped unexpectedly.'));
      this.worker.postMessage(order, give);
    });
  }

  stop(): void {
    this.worker.terminate();
    this.fail?.(new DOMException('Stopped', 'AbortError'));
  }
}

/** The model could not be fetched or started. */
export class NoModel extends Error {}

/**
 * Has the model read every part. "cut" makes the picture of a part when its turn comes, so that they never fill the
 * memory together. Says whether a graphics card did it, and how many seconds each part took.
 */
export async function readParts(
  parts: number,
  cut: (part: number) => Float32Array<ArrayBuffer>,
  got: (part: number, squares: Float32Array) => void,
  report: (at: { fetching: number | null; label: string } | { done: number; pace: number | null }) => void,
  signal: AbortSignal,
): Promise<{ graphics: boolean; pace: number }> {
  const readers: Reader[] = [];
  const hire = (): Reader => {
    const r = new Reader();
    readers.push(r);
    return r;
  };
  const stop = (): void => readers.forEach((r) => r.stop());
  signal.addEventListener('abort', stop);
  try {
    const first = hire();
    const { graphics, file } = await first.ask({ do: 'fetch', url: new URL(MODEL.url, document.baseURI).href, bytes: MODEL.bytes }, [], (progress, label) => report({ fetching: progress, label })).catch((e) => {
      throw signal.aborted ? e : new NoModel(String(e));
    });
    let next = 0;
    let done = 0;
    let onCard = Boolean(graphics);
    const began = performance.now();
    const work = async (r: Reader): Promise<void> => {
      while (next < parts) {
        const part = next++;
        const picture = cut(part);
        const answer = await r.ask({ do: 'read', picture }, [picture.buffer]);
        onCard &&= Boolean(answer.graphics);
        got(part, answer.squares!);
        done++;
        report({ done, pace: (performance.now() - began) / 1000 / done });
      }
    };
    report({ done: 0, pace: null });
    const all = [work(first)];
    // The others start while the first is already reading. Without them it only takes longer.
    const more = graphics ? 0 : Math.min(mostReaders(), parts) - 1;
    for (let i = 0; i < more; i++) {
      const r = hire();
      all.push(
        r.ask({ do: 'start', file: file! }).then(
          () => work(r),
          (e) => {
            if (signal.aborted) throw e;
            console.warn('One reader fewer', e);
          },
        ),
      );
    }
    await Promise.all(all);
    signal.throwIfAborted();
    return { graphics: onCard, pace: (performance.now() - began) / 1000 / parts };
  } finally {
    signal.removeEventListener('abort', stop);
    stop();
  }
}
