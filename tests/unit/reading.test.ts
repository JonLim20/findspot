import { readFileSync } from 'node:fs';
import { fromArrayBuffer, getDecoder } from 'geotiff';
import { describe, expect, it } from 'vitest';
import { readWindow } from '../../src/core/blocks';
import { unpackLzw } from '../../src/core/lzw';

/** TIFF-style LZW packing, only for making test data. */
function pack(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  let held = 0;
  let bits = 0;
  let width = 9;
  let next = 258;
  let table = new Map<string, number>();
  const put = (code: number): void => {
    held = (held << width) | code;
    bits += width;
    while (bits >= 8) {
      bits -= 8;
      out.push((held >>> bits) & 255);
      held &= (1 << bits) - 1;
    }
  };
  const codeOf = (t: string): number => (t.length === 1 ? t.charCodeAt(0) : table.get(t)!);
  put(256);
  let text = '';
  for (const v of data) {
    const c = String.fromCharCode(v);
    if (text === '' || table.has(text + c)) {
      text += c;
      continue;
    }
    put(codeOf(text));
    table.set(text + c, next++);
    if (next === 4094) {
      put(256);
      table = new Map();
      next = 258;
      width = 9;
    } else if (next === 1 << width) width++;
    text = c;
  }
  put(codeOf(text));
  next++;
  if (next === 1 << width && width < 12) width++;
  put(257);
  if (bits) out.push((held << (8 - bits)) & 255);
  return Uint8Array.from(out);
}

const bytes = (n: number, f: (i: number) => number): Uint8Array => Uint8Array.from({ length: n }, (_, i) => f(i));

describe('LZW', () => {
  const samples = {
    'one letter': bytes(1, () => 7),
    'a long run, which uses codes before they are finished': bytes(50_000, () => 0),
    'a slow slope': bytes(60_000, (i) => (i >> 5) & 255),
    'noise that fills the table many times': bytes(60_000, (i) => Math.imul(i + 1, 2654435761) >>> 24),
  };
  for (const [name, data] of Object.entries(samples)) {
    it(`unpacks ${name}, as geotiff.js does`, async () => {
      const packed = pack(data);
      expect(Buffer.compare(unpackLzw(packed), data)).toBe(0);
      const theirs = await getDecoder(5, { tileWidth: 1, tileHeight: 1, predictor: 1, bitsPerSample: 8, planarConfiguration: 1 });
      const same = new Uint8Array((await theirs.decode(packed.slice().buffer)) as ArrayBuffer);
      expect(Buffer.compare(same, data)).toBe(0);
    });
  }
  it('stops quietly at a cut-off end and refuses damaged data', () => {
    const packed = pack(samples['a slow slope']);
    expect(unpackLzw(packed.slice(0, 2000)).length).toBeGreaterThan(1000);
    expect(() => unpackLzw(Uint8Array.from([128, 63, 255, 255, 255]))).toThrow(/damaged/);
  });
});

describe('reading blocks', () => {
  it('gives the same numbers as the general reader, across block edges', async () => {
    const raw = readFileSync('public/practice/angkor-2026-01-02.tif');
    const image = await (await fromArrayBuffer(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length) as ArrayBuffer)).getImage();
    const cache = new Map();
    for (const win of [[0, 0, 40, 30], [200, 240, 530, 300], [500, 290, 800, 720]] as [number, number, number, number][]) {
      const ours = await readWindow(image, win, [0, 4, 6], null, cache);
      const theirs = (await image.readRasters({ window: win, samples: [0, 4, 6], interleave: false })) as unknown as Uint16Array[];
      ours.forEach((band, k) => expect(Buffer.compare(Buffer.from((band as Uint16Array).buffer), Buffer.from(theirs[k].slice().buffer))).toBe(0));
    }
  });
});
