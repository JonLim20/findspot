import { covers, tidy, trimmed, type Frame, type Piece, type PixelBox } from './outline';
import type { Grid } from './types';

/**
 * The sums around the Find by name model: which parts of the picture it looks at, how a boxed example is handed to it,
 * and how its rough answers become outlines on the image's own pixels.
 */

/** Side of the picture the model reads, of the rough outlines it gives back, and of the coarse view it compares examples in. */
export const INPUT = 1008;
export const ROUGH = 288;
export const COARSE = 72;
/** Numbers for each word or example, and the places there are for them. */
export const DEPTH = 256;
export const WORD_PLACES = 32;
export const MOST_BOXES = 8;
export const PLACES = WORD_PLACES + MOST_BOXES + 1;

/** From this sureness on, a match counts. Below the least one, it is not even kept. */
export const USUALLY_SURE = 0.5;
export const LEAST_SURE = 0.2;

/** What the model is asked to find, in its own numbers. */
export interface Asked {
  /** PLACES rows of DEPTH numbers. */
  values: Float32Array;
  /** 1 for each row that says something. */
  used: Uint8Array;
}

export function askWord(tokens: Float32Array): Asked {
  const n = tokens.length / DEPTH;
  if (n > WORD_PLACES) throw new Error('That is too many words.');
  const values = new Float32Array(PLACES * DEPTH);
  values.set(tokens);
  return { values, used: Uint8Array.from({ length: PLACES }, (_, i) => (i < n ? 1 : 0)) };
}

/** Adds boxed examples to the words. Each set holds a row for every box and one that sums them up, and only the first sum is used. */
export function askExamples(words: Asked, sets: Float32Array[]): Asked {
  const values = words.values.slice();
  const used = words.used.slice();
  let box = 0;
  sets.forEach((set, k) => {
    const boxes = set.length / DEPTH - 1;
    for (let i = 0; i < boxes && box < MOST_BOXES; i++, box++) {
      values.set(set.subarray(i * DEPTH, (i + 1) * DEPTH), (WORD_PLACES + box) * DEPTH);
      used[WORD_PLACES + box] = 1;
    }
    if (k === 0) values.set(set.subarray(boxes * DEPTH), (PLACES - 1) * DEPTH);
  });
  used[PLACES - 1] = box ? 1 : 0;
  return { values, used };
}

/** Parts overlap by at least this share of their side, so that a thing on a join is seen whole in one of them. */
const OVERLAP = 0.15;

/** Squares of one size that cover an area, in rows from the top left. */
export function partsOf(area: Frame, side: number): Frame[] {
  const along = (from: number, size: number): { at: number; size: number }[] => {
    const one = Math.min(size, Math.max(1, Math.round(side)));
    const n = one >= size ? 1 : 1 + Math.ceil((size - one) / (one * (1 - OVERLAP)));
    return Array.from({ length: n }, (_, i) => ({ at: from + (n === 1 ? 0 : Math.round(((size - one) * i) / (n - 1))), size: one }));
  };
  const cols = along(area.left, area.width);
  return along(area.top, area.height).flatMap((y) => cols.map((x) => ({ left: x.at, top: y.at, width: x.size, height: y.size })));
}

/** A box as its middle and size, each as a share of the part it lies in. */
export function boxInPart(b: PixelBox, f: Frame): [number, number, number, number] {
  const share = (v: number, from: number, size: number): number => Math.min(1, Math.max(0, (v - from) / size));
  const [l, r] = [share(b.left, f.left, f.width), share(b.right, f.left, f.width)];
  const [t, m] = [share(b.top, f.top, f.height), share(b.bottom, f.top, f.height)];
  return [(l + r) / 2, (t + m) / 2, r - l, m - t];
}

const SQUARES = 7;

/**
 * How much each of the coarse columns, or rows, counts for each of the 7 strips of a box. The model reads what lies in a
 * box as 7 by 7 averages (RoI align), and a graphics card cannot work these out in one step without such a table.
 */
export function strips(middle: number, size: number): Float32Array {
  const table = new Float32Array(SQUARES * COARSE);
  const from = (middle - size / 2) * COARSE;
  const wide = size * COARSE;
  const samples = Math.max(1, Math.ceil(wide / SQUARES));
  for (let strip = 0; strip < SQUARES; strip++) {
    for (let k = 0; k < samples; k++) {
      const at = from + ((strip + (k + 0.5) / samples) * wide) / SQUARES;
      if (at < -1 || at > COARSE) continue;
      const x = Math.min(COARSE - 1, Math.max(0, at));
      const low = Math.floor(x);
      const high = Math.min(COARSE - 1, low + 1);
      table[strip * COARSE + low] += (1 - (x - low)) / samples;
      table[strip * COARSE + high] += (x - low) / samples;
    }
  }
  return table;
}

/** One thing the model marked: how sure it is, and its rough outline as scores in a window of the rough picture. Above 0 is inside. */
export interface Match {
  sure: number;
  left: number;
  top: number;
  width: number;
  height: number;
  scores: Float32Array<ArrayBuffer>;
}

const chance = (v: number): number => 1 / (1 + Math.exp(-v));

/** Picks the answers worth keeping out of all that the model gives, each cut down to the part that is filled. */
export function matchesIn(logits: Float32Array, presence: number, masks: Float32Array): Match[] {
  const there = chance(presence);
  const out: Match[] = [];
  for (let n = 0; n < logits.length; n++) {
    const sure = chance(logits[n]) * there;
    if (!(sure >= LEAST_SURE)) continue;
    const scores = masks.subarray(n * ROUGH * ROUGH, (n + 1) * ROUGH * ROUGH);
    let [left, top, right, bottom] = [ROUGH, ROUGH, -1, -1];
    for (let i = 0; i < scores.length; i++) {
      if (scores[i] <= 0) continue;
      const x = i % ROUGH;
      const y = (i - x) / ROUGH;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    if (right < 0) continue;
    // One more on each side, so that the edge can fall between two of them.
    left = Math.max(0, left - 1);
    top = Math.max(0, top - 1);
    const width = Math.min(ROUGH, right + 2) - left;
    const height = Math.min(ROUGH, bottom + 2) - top;
    const cut = new Float32Array(width * height);
    for (let y = 0; y < height; y++) cut.set(scores.subarray((top + y) * ROUGH + left, (top + y) * ROUGH + left + width), y * width);
    out.push({ sure, left, top, width, height, scores: cut });
  }
  return out;
}

/** Lays a match over the image's pixels. */
export function pieceOf(m: Match, f: Frame, grid: Pick<Grid, 'width'>, usable: (i: number) => boolean): Piece | null {
  const kx = ROUGH / f.width;
  const ky = ROUGH / f.height;
  const from = (v: number, k: number): number => Math.max(0, Math.floor(v / k));
  const window: Frame = { left: f.left + from(m.left, kx), top: f.top + from(m.top, ky), width: 0, height: 0 };
  window.width = Math.min(f.left + f.width, f.left + Math.ceil((m.left + m.width) / kx)) - window.left;
  window.height = Math.min(f.top + f.height, f.top + Math.ceil((m.top + m.height) / ky)) - window.top;
  const mask = new Uint8Array(window.width * window.height);
  const near = (at: number, size: number): [number, number, number] => {
    const v = Math.min(size - 1, Math.max(0, at));
    const low = Math.floor(v);
    return [low, Math.min(size - 1, low + 1), v - low];
  };
  for (let y = 0; y < window.height; y++) {
    const [y0, y1, fy] = near((window.top - f.top + y + 0.5) * ky - 0.5 - m.top, m.height);
    for (let x = 0; x < window.width; x++) {
      const [x0, x1, fx] = near((window.left - f.left + x + 0.5) * kx - 0.5 - m.left, m.width);
      const at = (row: number): number => m.scores[row * m.width + x0] * (1 - fx) + m.scores[row * m.width + x1] * fx;
      if (at(y0) * (1 - fy) + at(y1) * fy > 0 && usable((window.top + y) * grid.width + window.left + x)) mask[y * window.width + x] = 1;
    }
  }
  tidy(mask, window, []);
  return trimmed(mask, window);
}

export interface Seen {
  piece: Piece;
  sure: number;
  /** True when it runs to the edge of its part while the image goes on, so that it may be cut off there. */
  cut: boolean;
}

/** Whether a piece touches an edge of its part that is not an edge of the image. */
export function cutBy(p: Piece, f: Frame, grid: Pick<Grid, 'width' | 'height'>): boolean {
  return (p.left <= f.left && f.left > 0) || (p.top <= f.top && f.top > 0) || (p.left + p.width >= f.left + f.width && f.left + f.width < grid.width) || (p.top + p.height >= f.top + f.height && f.top + f.height < grid.height);
}

const filled = (p: Piece): number => p.mask.reduce((a, b) => a + b, 0);

function shared(a: Piece, b: Piece): number {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.left + a.width, b.left + b.width);
  const bottom = Math.min(a.top + a.height, b.top + b.height);
  let n = 0;
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) if (covers(a, x, y) && covers(b, x, y)) n++;
  return n;
}

function together(a: Piece, b: Piece): Piece {
  const left = Math.min(a.left, b.left);
  const top = Math.min(a.top, b.top);
  const width = Math.max(a.left + a.width, b.left + b.width) - left;
  const height = Math.max(a.top + a.height, b.top + b.height) - top;
  const mask = new Uint8Array(width * height);
  for (const p of [a, b]) for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) if (p.mask[y * p.width + x]) mask[(p.top - top + y) * width + p.left - left + x] = 1;
  return { left, top, width, height, mask };
}

/**
 * Brings together what several parts saw, the surest first. Where two parts saw the same thing, the surer outline stays.
 * If one of the two was cut off at the edge of its part, the two are joined instead.
 */
export function gather(list: Seen[]): Seen[] {
  const kept: (Seen & { size: number })[] = [];
  for (const next of [...list].sort((a, b) => b.sure - a.sure)) {
    let mine = { ...next, size: filled(next.piece) };
    for (let i = 0; i < kept.length; i++) {
      const other = kept[i];
      const both = shared(mine.piece, other.piece);
      if (!both) continue;
      const cut = mine.cut || other.cut;
      if (both / (mine.size + other.size - both) <= 0.5 && !(cut && both / Math.min(mine.size, other.size) > 0.5)) continue;
      if (cut) {
        const piece = together(other.piece, mine.piece);
        mine = { piece, sure: Math.max(other.sure, mine.sure), cut: other.cut && mine.cut, size: filled(piece) };
      } else mine = other;
      kept.splice(i--, 1);
    }
    kept.push(mine);
  }
  return kept.sort((a, b) => b.sure - a.sure).map(({ piece, sure, cut }) => ({ piece, sure, cut }));
}

/** Whether a pixel lies in the ground that was looked at. */
export const lookedAt = (n: { parts: Frame[] }, col: number, row: number): boolean => n.parts.some((f) => col >= f.left && row >= f.top && col < f.left + f.width && row < f.top + f.height);
