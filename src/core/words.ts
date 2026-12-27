/** Cuts words into the pieces that the model learned to read (byte pair encoding, as in CLIP). */

export interface Vocabulary {
  /** Every piece, in the order of its number. */
  pieces: string[];
  /** Pairs that are joined, the most common first. */
  merges: string[];
}

export const START = 49406;
export const END = 49407;

/** Each byte as a letter that can be printed, which is how the pieces are written down. */
const LETTERS = ((): string[] => {
  const plain = (b: number): boolean => (b >= 33 && b <= 126) || (b >= 161 && b <= 172) || (b >= 174 && b <= 255);
  let next = 256;
  return Array.from({ length: 256 }, (_, b) => String.fromCharCode(plain(b) ? b : next++));
})();

const PARTS = /'s|'t|'re|'ve|'m|'ll|'d|\p{L}+|\p{N}|[^\s\p{L}\p{N}]+/gu;

/** Returns a way to turn text into the numbers of its pieces, between a start and an end, at most "most" of them. */
export function cutter(v: Vocabulary): (text: string, most: number) => number[] {
  const number = new Map(v.pieces.map((p, i) => [p, i]));
  const rank = new Map(v.merges.map((m, i) => [m, i]));
  const encoder = new TextEncoder();
  return (text, most) => {
    const out: number[] = [];
    for (const [part] of text.normalize('NFC').toLowerCase().matchAll(PARTS)) {
      const p = [...encoder.encode(part)].map((b) => LETTERS[b]);
      p[p.length - 1] += '</w>';
      for (;;) {
        let best = -1;
        let first = Infinity;
        for (let i = 0; i + 1 < p.length; i++) {
          const r = rank.get(`${p[i]} ${p[i + 1]}`) ?? Infinity;
          if (r < first) [best, first] = [i, r];
        }
        if (best < 0) break;
        p.splice(best, 2, p[best] + p[best + 1]);
      }
      out.push(...p.map((x) => number.get(x)!));
    }
    return [START, ...out.slice(0, most - 2), END];
  };
}

/** The same words written in another way are the same question. */
export const plainWords = (text: string): string => text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}'-]+/gu, ' ').trim();
