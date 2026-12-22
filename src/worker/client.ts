// Part of the page itself, so that every method still runs after a newer version of the site has replaced this one's files.
import AnalysisWorker from './analysis.worker?worker&inline';
import type { JobName, Jobs } from './jobs';

/** Runs a job in a fresh worker. Aborting stops it at once. Large arrays named in "give" move there without a copy. */
export function runJob<K extends JobName>(name: K, input: Jobs[K]['in'], onProgress: (p: number, label: string) => void, signal: AbortSignal, give: Transferable[] = []): Promise<Jobs[K]['out']> {
  return new Promise((resolve, reject) => {
    const worker = new AnalysisWorker();
    const stop = (): void => {
      worker.terminate();
      signal.removeEventListener('abort', onAbort);
    };
    const onAbort = (): void => {
      stop();
      reject(new DOMException('Stopped', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort);
    worker.onmessage = (e: MessageEvent<{ progress?: number; label?: string; output?: Jobs[K]['out']; error?: string }>) => {
      const m = e.data;
      if (m.output) {
        stop();
        resolve(m.output);
      } else if (m.error) {
        stop();
        reject(new Error(m.error));
      } else {
        onProgress(m.progress ?? 0, m.label ?? '');
      }
    };
    worker.onerror = (e) => {
      stop();
      reject(new Error(e.message || 'The analysis stopped unexpectedly.'));
    };
    worker.postMessage({ name, input }, give);
  });
}
