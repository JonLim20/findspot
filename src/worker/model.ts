/// <reference lib="webworker" />
import { isImitation } from './graphics';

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
