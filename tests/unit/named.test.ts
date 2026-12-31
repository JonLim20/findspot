import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { COMMON_WORDS, FIRST_WORDS } from '../../src/core/commonWords';
import { projForEpsg } from '../../src/core/geo';
import { askExamples, askWord, boxInPart, COARSE, cutBy, DEPTH, gather, lookedAt, matchesIn, partsOf, PLACES, pieceOf, ROUGH, strips, WORD_PLACES, type Seen } from '../../src/core/named';
import type { Frame, Piece } from '../../src/core/outline';
import type { Grid } from '../../src/core/types';
import { cutter, plainWords, type Vocabulary } from '../../src/core/words';
import { SMALLER, WORDS } from '../../src/worker/namer';

const grid: Grid = { proj: projForEpsg(32648)!, epsg: 32648, left: 372800, top: 1487900, resX: 10, resY: 10, width: 300, height: 200 };
const files = new URL('../../public/models/sam3/', import.meta.url);
const file = (name: string): Buffer => readFileSync(new URL(name, files));
const always = (): boolean => true;
const pixels = (p: Piece): number => p.mask.reduce((a, b) => a + b, 0);
const block = (left: number, top: number, width: number, height: number): Piece => ({ left, top, width, height, mask: new Uint8Array(width * height).fill(1) });

describe('the parts the model looks at', () => {
  it('cover the whole image with squares of one size that overlap', () => {
    const parts = partsOf({ left: 0, top: 0, width: 300, height: 200 }, 100);
    const seen = new Uint8Array(300 * 200);
    for (const f of parts) {
      expect([f.width, f.height]).toEqual([100, 100]);
      for (let y = f.top; y < f.top + f.height; y++) for (let x = f.left; x < f.left + f.width; x++) seen[y * 300 + x]++;
    }
    expect(seen.every((n) => n > 0)).toBe(true);
    const across = [...new Set(parts.map((f) => f.left))];
    for (let i = 1; i < across.length; i++) expect(across[i - 1] + 100 - across[i]).toBeGreaterThanOrEqual(15);
  });

  it('are one when the view holds the image, and never larger than the image', () => {
    expect(partsOf({ left: 0, top: 0, width: 300, height: 200 }, 500)).toEqual([{ left: 0, top: 0, width: 300, height: 200 }]);
    expect(partsOf({ left: 0, top: 0, width: 300, height: 200 }, 250).every((f) => f.width === 250 && f.height === 200)).toBe(true);
  });

  it('tell which ground was looked at', () => {
    const naming = { parts: [{ left: 10, top: 10, width: 20, height: 20 }] };
    expect(lookedAt(naming, 10, 29)).toBe(true);
    expect(lookedAt(naming, 30, 15)).toBe(false);
  });
});

describe('what the model is asked', () => {
  const rows = (n: number, from: number): Float32Array => Float32Array.from({ length: n * DEPTH }, (_, i) => from + Math.floor(i / DEPTH));

  it('holds a word in the first places', () => {
    const a = askWord(rows(3, 1));
    expect(a.values.length).toBe(PLACES * DEPTH);
    expect([...a.used].map((v, i) => (v ? i : -1)).filter((i) => i >= 0)).toEqual([0, 1, 2]);
    expect(a.values[2 * DEPTH]).toBe(3);
    expect(() => askWord(rows(33, 0))).toThrow();
  });

  it('holds boxes from several parts after the words, and one sum at the end', () => {
    const a = askExamples(askWord(rows(3, 1)), [rows(3, 10), rows(2, 20)]);
    expect([...a.used].map((v, i) => (v ? i : -1)).filter((i) => i >= 0)).toEqual([0, 1, 2, 32, 33, 34, 40]);
    const at = (i: number): number => a.values[i * DEPTH];
    // Two boxes and their sum from the first part, then one box of the second.
    expect([at(WORD_PLACES), at(WORD_PLACES + 1), at(WORD_PLACES + 2), at(PLACES - 1)]).toEqual([10, 11, 20, 12]);
  });

  it('says where a box lies as shares of its part', () => {
    expect(boxInPart({ left: 20, top: 30, right: 40, bottom: 80 }, { left: 10, top: 30, width: 100, height: 200 })).toEqual([0.2, 0.125, expect.closeTo(0.2), 0.25]);
  });

  it('reads the ground in a box as the original model does (RoI align of torchvision)', () => {
    const ground = (x: number, y: number): number => ((y * COARSE + x) * 0.37) % 5;
    const read = (cx: number, cy: number, w: number, h: number): number[] => {
      const across = strips(cx, w);
      const down = strips(cy, h);
      return [0, 3, 6].flatMap((r) =>
        [0, 3, 6].map((c) => {
          let sum = 0;
          for (let y = 0; y < COARSE; y++) for (let x = 0; x < COARSE; x++) sum += down[r * COARSE + y] * across[c * COARSE + x] * ground(x, y);
          return sum;
        }),
      );
    };
    KNOWN.forEach(({ box, values }) => read(...box).forEach((v, i) => expect(v).toBeCloseTo(values[i], 3)));
  });
});

/** Made with torchvision.ops.roi_align(ground, box, 7) on the same ground. */
const KNOWN: { box: [number, number, number, number]; values: number[] }[] = [
  { box: [0.35, 0.617, 0.033, 0.05], values: [4.27231, 3.76793, 0.62013, 1.80259, 2.17936, 2.55613, 4.33288, 3.74279, 0.25213] },
  { box: [0.02, 0.5, 0.1, 0.3], values: [0.0, 2.37466, 2.58637, 0.0, 2.84066, 2.44666, 0.0, 2.70094, 2.18194] },
];

describe('what the model answers', () => {
  const window = (inside: (x: number, y: number) => boolean): Float32Array => Float32Array.from({ length: ROUGH * ROUGH }, (_, i) => (inside(i % ROUGH, Math.floor(i / ROUGH)) ? 4 : -4));

  it('is kept when it is sure enough, and cut down to what it fills', () => {
    const masks = new Float32Array(3 * ROUGH * ROUGH);
    masks.set(window((x, y) => x >= 100 && x < 120 && y >= 50 && y < 60), 0);
    masks.set(window(() => true), ROUGH * ROUGH);
    masks.set(window(() => false), 2 * ROUGH * ROUGH);
    const found = matchesIn(Float32Array.of(3, -3, 3), 5, masks);
    expect(found.length).toBe(1);
    expect(found[0]).toMatchObject({ left: 99, top: 49, width: 22, height: 12 });
    expect(found[0].sure).toBeCloseTo(0.946, 3);
    // Sure of the outline, but not that there is anything of the kind.
    expect(matchesIn(Float32Array.of(3, -3, 3), -3, masks)).toEqual([]);
  });

  it('lies on the right pixels of the image, whatever the size of the part', () => {
    for (const f of [{ left: 50, top: 20, width: 144, height: 144 }, { left: 10, top: 10, width: 72, height: 144 }] as Frame[]) {
      const [kx, ky] = [f.width / ROUGH, f.height / ROUGH];
      const [m] = matchesIn(Float32Array.of(3), 5, window((x, y) => x >= 80 && x < 120 && y >= 40 && y < 80));
      const p = pieceOf(m, f, grid, always)!;
      expect([p.left, p.top, p.width, p.height]).toEqual([f.left + 80 * kx, f.top + 40 * ky, 40 * kx, 40 * ky]);
      expect(pixels(p)).toBeGreaterThanOrEqual(p.width * p.height - 4);
    }
  });

  it('leaves out ground without a picture', () => {
    const f = { left: 0, top: 0, width: 144, height: 144 };
    const [m] = matchesIn(Float32Array.of(3), 5, window((x, y) => x >= 80 && x < 120 && y >= 40 && y < 80));
    expect(pieceOf(m, f, grid, () => false)).toBeNull();
    const half = pieceOf(m, f, grid, (i) => i % grid.width < 50)!;
    expect(half.left + half.width).toBe(50);
  });

  it('knows a piece that its part cut off from one at the edge of the image', () => {
    const f = { left: 100, top: 0, width: 100, height: 200 };
    expect(cutBy(block(100, 50, 10, 10), f, grid)).toBe(true);
    expect(cutBy(block(150, 0, 10, 10), f, grid)).toBe(false);
    expect(cutBy(block(190, 50, 10, 10), f, grid)).toBe(true);
    expect(cutBy(block(150, 190, 10, 10), f, grid)).toBe(false);
  });
});

describe('bringing the parts together', () => {
  const seen = (piece: Piece, sure: number, cut = false): Seen => ({ piece, sure, cut });

  it('keeps the surer of two outlines of one thing, and both of two things', () => {
    const list = gather([seen(block(10, 10, 20, 20), 0.6), seen(block(11, 10, 20, 20), 0.9), seen(block(60, 10, 20, 20), 0.7)]);
    expect(list.map((x) => [x.piece.left, x.sure])).toEqual([[11, 0.9], [60, 0.7]]);
  });

  it('joins the two halves of a thing on a join', () => {
    const list = gather([seen(block(80, 10, 20, 10), 0.6, true), seen(block(85, 10, 30, 10), 0.8, true)]);
    expect(list.length).toBe(1);
    expect(list[0].piece).toMatchObject({ left: 80, width: 35 });
    expect(list[0].sure).toBe(0.8);
  });

  it('leaves a small thing inside a large one alone', () => {
    expect(gather([seen(block(0, 0, 100, 100), 0.9), seen(block(40, 40, 10, 10), 0.8)]).length).toBe(2);
  });
});

describe('words', () => {
  const cut = cutter(JSON.parse(gunzipSync(file(WORDS.vocabulary)).toString()) as Vocabulary);

  it('are cut into the same pieces as by the original reader', () => {
    const known: Record<string, number[]> = {
      'a photo of a cat': [320, 1125, 539, 320, 2368],
      mound: [21414],
      'keyhole-shaped tomb': [2891, 5341, 268, 10127, 15582],
      "farmer's field 12": [10474, 568, 1570, 272, 273],
      'ancient  Wall!': [5810, 2569, 256],
      château: [48669, 24931],
      'irrigated crop circle': [582, 18462, 943, 9955, 7117],
    };
    for (const [text, ids] of Object.entries(known)) expect(cut(text, 32), text).toEqual([49406, ...ids, 49407]);
    expect(cut('one two three four five six', 5)).toEqual([49406, 637, 1237, 2097, 49407]);
  });

  it('mean the same however they are written', () => {
    expect(plainWords('  Round   Field. ')).toBe('round field');
    expect(plainWords('?!')).toBe('');
  });

  it('on the list all have a ready-made reading', () => {
    const table = gunzipSync(file(SMALLER.ready));
    const { depth, words } = JSON.parse(table.subarray(4, 4 + table.readUInt32LE(0)).toString()) as { depth: number; words: [string, number][] };
    expect(depth).toBe(DEPTH);
    const here = new Map(words);
    expect([...COMMON_WORDS, ...FIRST_WORDS, 'visual'].filter((w) => !here.has(plainWords(w)))).toEqual([]);
    expect(words.every(([w, n]) => n === cut(w, 32).length)).toBe(true);
    expect(table.length).toBe(4 + table.readUInt32LE(0) + words.reduce((a, [, n]) => a + n, 0) * depth * 2);
  });
});

describe('the files of the model', () => {
  it('are as large as the app says', () => {
    const { bytes, ...small } = SMALLER;
    expect(Object.values(small).reduce((a, f) => a + file(f).length, 0)).toBe(bytes);
    const { bytes: more, ...words } = WORDS;
    expect(Object.values(words).reduce((a, f) => a + file(f).length, 0)).toBe(more);
  });
});
