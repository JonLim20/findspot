import { getDecoder, type GeoTIFFImage, type Pool } from 'geotiff';

type Decoder = { decode(buffer: ArrayBuffer): Promise<ArrayBufferLike> };
type Numbers = Uint8Array | Int8Array | Uint16Array | Int16Array | Uint32Array | Int32Array | Float32Array | Float64Array;

/** Decoded blocks shared between neighbouring reads, so that none is unpacked twice. */
export type BlockCache = Map<string, Promise<Numbers>>;

const ARRAYS: Record<string, new (b: ArrayBufferLike) => Numbers> = {
  '1/8': Uint8Array, '1/16': Uint16Array, '1/32': Uint32Array,
  '2/8': Int8Array, '2/16': Int16Array, '2/32': Int32Array,
  '3/32': Float32Array, '3/64': Float64Array,
};

/**
 * Reads a window of an image, one array per band. Gives the same numbers as GeoTIFFImage.readRasters but copies
 * whole runs from typed arrays, which matters for scenes with hundreds of millions of values.
 */
export async function readWindow(image: GeoTIFFImage, win: [number, number, number, number], samples: number[], pool: Pool | null, cache: BlockCache, signal?: AbortSignal): Promise<ArrayLike<number>[]> {
  const Typed = arrayType(image);
  if (!Typed) return (await image.readRasters({ window: win, samples, interleave: false, pool, signal })) as unknown as ArrayLike<number>[];
  const decoder = await decoderFor(image, pool);
  const [x0, y0, x1, y1] = win;
  const w = x1 - x0;
  const separate = image.planarConfiguration === 2;
  const step = separate ? 1 : image.getSamplesPerPixel();
  const tw = image.getTileWidth();
  const th = image.getTileHeight();
  const Out = Typed as unknown as new (n: number) => Numbers;
  const out = samples.map(() => new Out(w * (y1 - y0)));
  const jobs: Promise<void>[] = [];
  const wanted = new Set<string>();
  for (let ty = Math.floor(y0 / th); ty * th < y1; ty++) {
    for (let tx = Math.floor(x0 / tw); tx * tw < x1; tx++) {
      for (const plane of separate ? samples : [0]) {
        const key = `${tx}/${ty}/${plane}`;
        wanted.add(key);
        if (!cache.has(key)) cache.set(key, image.getTileOrStrip(tx, ty, plane, decoder as Parameters<GeoTIFFImage['getTileOrStrip']>[3], signal).then((t) => new Typed(t.data as ArrayBufferLike)));
        jobs.push(
          cache.get(key)!.then((block) => {
            const left = Math.max(x0, tx * tw);
            const right = Math.min(x1, (tx + 1) * tw);
            const top = Math.max(y0, ty * th);
            const bottom = Math.min(y1, (ty + 1) * th);
            samples.forEach((sample, k) => {
              if (separate && sample !== plane) return;
              const to = out[k];
              for (let y = top; y < bottom; y++) {
                let from = ((y - ty * th) * tw + (left - tx * tw)) * step + (separate ? 0 : sample);
                let at = (y - y0) * w + (left - x0);
                for (let x = left; x < right; x++, from += step) to[at++] = block[from];
              }
            });
          }),
        );
      }
    }
  }
  await Promise.all(jobs);
  for (const key of cache.keys()) if (!wanted.has(key)) cache.delete(key);
  return out;
}

/** The plain number type every band shares, or null when the file needs the slower, more general reader. */
function arrayType(image: GeoTIFFImage): (new (b: ArrayBufferLike) => Numbers) | null {
  const count = image.getSamplesPerPixel();
  const kinds = new Set(Array.from({ length: count }, (_, i) => `${image.getSampleFormat(i)}/${image.getBitsPerSample(i)}`));
  if (kinds.size !== 1) return null;
  const [kind] = kinds;
  return image.littleEndian || kind.endsWith('/8') ? (ARRAYS[kind] ?? null) : null;
}

const STOP = new Error('Only the decoder was wanted.');

/** geotiff.js keeps its decoder settings private, but hands them to the pool just before it reads anything. */
async function decoderFor(image: GeoTIFFImage, pool: Pool | null): Promise<Decoder> {
  let settings: Parameters<Pool['bindParameters']> | null = null;
  const listener = {
    bindParameters(...given: Parameters<Pool['bindParameters']>) {
      settings = given;
      throw STOP;
    },
  } as unknown as Pool;
  await image.readRasters({ window: [0, 0, 1, 1], samples: [0], pool: listener }).catch((e: unknown) => {
    if (e !== STOP) throw e;
  });
  return (pool ? pool.bindParameters(...settings!) : await getDecoder(...settings!)) as unknown as Decoder;
}
