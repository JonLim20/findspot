/// <reference lib="webworker" />
import { addDecoder, BaseDecoder, getDecoder } from 'geotiff';
import { unpackLzw } from '../core/lzw';

declare const self: DedicatedWorkerGlobalScope;

class FastLzw extends BaseDecoder {
  decodeBlock(buffer: ArrayBufferLike): ArrayBuffer {
    return unpackLzw(new Uint8Array(buffer)).buffer;
  }
}
addDecoder(5, () => Promise.resolve(FastLzw));

self.onmessage = async (e: MessageEvent): Promise<void> => {
  const { compression, decoderParameters, buffer, ...rest } = e.data;
  try {
    const decoder = await getDecoder(compression, decoderParameters);
    const decoded = (await decoder.decode(buffer)) as ArrayBuffer;
    self.postMessage({ decoded, ...rest }, [decoded]);
  } catch (error) {
    self.postMessage({ error: String(error), ...rest });
  }
};
