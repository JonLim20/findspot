/// <reference lib="webworker" />
import { isImitation } from './graphics';
import { STORE } from './store';

/** What the workers that run a vision model have in common. */

/** A graphics card reads a picture many times faster than the processor. Software that only imitates one is slower, so it does not count. */
export async function hasGraphicsCard(): Promise<boolean> {
  if (!('Suspending' in WebAssembly)) return false;
  const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
  return Boolean(adapter) && !isImitation(adapter!.info);
}

/** Fetches a file and unpacks it, unless the server or the browser has already done so. */
export async function fetchFile(url: string, got: (bytes: number) => void): Promise<Uint8Array<ArrayBuffer>> {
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

export interface LargeFile {
  url: string;
  bytes: number;
  /** Its fingerprint, so that another file at the same address is never run. */
  sha256: string;
}

/** Fetches a large file once and keeps it for later visits. "got" is told how many bytes are here so far. */
export async function fetchOnce(file: LargeFile, got: (bytes: number) => void): Promise<Blob> {
  // Storage can be switched off or full, and then the file lasts for this visit only.
  const store = await caches.open(STORE).catch(() => null);
  const kept = await store?.match(file.url).then((r) => r?.blob(), () => null);
  if (kept?.size === file.bytes) {
    got(file.bytes);
    return kept;
  }
  let sum = 0;
  const r = await fetch(file.url);
  if (!r.ok || !r.body) throw new Error(`The model could not be fetched (${r.status}).`);
  const counted = r.body.pipeThrough(
    new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform(chunk, out) {
        got((sum += chunk.byteLength));
        out.enqueue(chunk);
      },
    }),
  );
  const whole = await new Response(counted).blob();
  const print = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await whole.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (print !== file.sha256) throw new Error('The model file is not the one that was expected.');
  await store?.put(file.url, new Response(whole)).catch((e) => console.warn('The browser could not keep the model', e));
  return whole;
}
