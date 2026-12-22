const CLEAR = 256;
const END = 257;

/** Unpacks TIFF's LZW compression. The common PlanetScope case, and about ten times faster than building arrays. */
export function unpackLzw(input: Uint8Array, expected = 0): Uint8Array<ArrayBuffer> {
  const prefix = new Uint16Array(4096);
  const last = new Uint8Array(4096);
  const length = new Uint16Array(4096);
  for (let i = 0; i < 256; i++) {
    last[i] = i;
    length[i] = 1;
  }
  let out = new Uint8Array(Math.max(expected, input.length * 2, 1024));
  let o = 0;
  let next = 258;
  let width = 9;
  let previous = -1;
  let held = 0;
  let bits = 0;
  let p = 0;
  for (;;) {
    while (bits < width && p < input.length) {
      held = (held << 8) | input[p++];
      bits += 8;
    }
    if (bits < width) break;
    bits -= width;
    const code = held >>> bits;
    held &= (1 << bits) - 1;
    if (code === END) break;
    if (code === CLEAR) {
      next = 258;
      width = 9;
      previous = -1;
      continue;
    }
    if (code > next || (code === next && previous < 0)) throw new Error('This LZW data is damaged.');
    // A code that is not in the table yet stands for the previous text plus its own first letter.
    const known = code < next;
    const text = known ? code : previous;
    const n = length[text];
    if (o + n + 1 > out.length) {
      const bigger = new Uint8Array(Math.max(out.length * 2, o + n + 1));
      bigger.set(out);
      out = bigger;
    }
    for (let at = o + n - 1, c = text; at >= o; at--) {
      out[at] = last[c];
      c = prefix[c];
    }
    const first = out[o];
    o += n;
    if (!known) out[o++] = first;
    if (previous >= 0 && next < 4096) {
      prefix[next] = previous;
      last[next] = first;
      length[next] = length[previous] + 1;
      next++;
      // TIFF widens its codes one step earlier than other formats do.
      if (next === (1 << width) - 1 && width < 12) width++;
    }
    previous = code;
  }
  return o === out.length ? out : out.slice(0, o);
}
