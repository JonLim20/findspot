import type { BandKey, MosaicFacts } from './types';

/**
 * Combines many dates of one place into a single picture. Every date is held as whole numbers on the same grid,
 * which takes a quarter of the memory that decimals with cloud masks would.
 */

/** What covers the ground, as bits, so that each kind can be kept or removed on its own. */
export const COVER = { clear: 0, cloud: 1, thin: 2, shadow: 4, snow: 8, faulty: 16, outside: 32 } as const;

/** Marks a value that is missing in a stack. */
export const EMPTY = -32768;

/** Stack units in one unit of a band. Heat runs up to 350 kelvin and reflectance to about 1, and both have to fit in 16 bits. */
export const inStack = (key: BandKey, scale: number): number => (key === 'heat' ? scale / 1000 : scale);

export type BlendId = MosaicFacts['blend'];

export interface Cover {
  cloud: boolean;
  thin: boolean;
  shadow: boolean;
  snow: boolean;
}

/** The bits to leave out. Faulty pixels and places outside the picture are never used. */
export function coverBits(remove: Cover): number {
  let bits: number = COVER.faulty | COVER.outside;
  for (const kind of ['cloud', 'thin', 'shadow', 'snow'] as const) if (remove[kind]) bits |= COVER[kind];
  return bits;
}

/** 1 where any set pixel lies within r pixels, sideways and up and down. */
export function grow(mask: Uint8Array, width: number, height: number, r: number): Uint8Array {
  if (r < 1) return mask.slice();
  const across = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    const at = y * width;
    let n = 0;
    for (let x = 0; x < Math.min(r, width); x++) n += mask[at + x];
    for (let x = 0; x < width; x++) {
      if (x + r < width) n += mask[at + x + r];
      if (x - r - 1 >= 0) n -= mask[at + x - r - 1];
      across[at + x] = n > 0 ? 1 : 0;
    }
  }
  const out = new Uint8Array(mask.length);
  const n = new Int32Array(width);
  for (let y = 0; y < Math.min(r, height); y++) for (let x = 0; x < width; x++) n[x] += across[y * width + x];
  for (let y = 0; y < height; y++) {
    const add = y + r < height ? (y + r) * width : -1;
    const drop = y - r - 1 >= 0 ? (y - r - 1) * width : -1;
    for (let x = 0; x < width; x++) {
      if (add >= 0) n[x] += across[add + x];
      if (drop >= 0) n[x] -= across[drop + x];
      out[y * width + x] = n[x] > 0 ? 1 : 0;
    }
  }
  return out;
}

const flip = (m: Uint8Array): Uint8Array => m.map((v) => (v ? 0 : 1));

/** Removes set areas narrower than about 2r pixels and leaves the outline of larger ones much as it was. */
export function dropSpecks(mask: Uint8Array, width: number, height: number, r: number): Uint8Array {
  if (r < 1) return mask.slice();
  return grow(flip(grow(flip(mask), width, height, r)), width, height, r);
}

export interface MaskOptions {
  remove: Cover;
  /** Pixels to add around cloud and shadow, whose edges are thinner than the satellite's map says. */
  margin: number;
  /** Cloud narrower than about twice this many pixels is taken for a bright roof and kept. */
  specks: number;
}

/** 1 where this date can be used. */
export function usable(cover: Uint8Array, width: number, height: number, o: MaskOptions): Uint8Array {
  const soft = coverBits({ ...o.remove, snow: false }) & ~(COVER.faulty | COVER.outside);
  const hard = coverBits({ cloud: false, thin: false, shadow: false, snow: o.remove.snow });
  let sky: Uint8Array = cover.map((c) => (c & soft ? 1 : 0));
  if (o.specks >= 1) sky = dropSpecks(sky, width, height, o.specks);
  if (o.margin >= 1) sky = grow(sky, width, height, o.margin);
  return cover.map((c, i) => (sky[i] || c & hard ? 0 : 1));
}

function sortShort(a: Int16Array, n: number): void {
  for (let i = 1; i < n; i++) {
    const v = a[i];
    let j = i - 1;
    while (j >= 0 && a[j] > v) {
      a[j + 1] = a[j];
      j--;
    }
    a[j + 1] = v;
  }
}

const middle = (a: Int16Array, n: number): number => (n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2);

/** Fewest clear dates for which a pixel's own usual brightness means anything. */
const ENOUGH = 4;

export interface MissedOptions {
  /** How far above its usual brightness a pixel must be to count as missed cloud, in stack units. */
  brighter: number;
  /** How far below in both infrared bands to count as missed shadow. It must also be 30% below. */
  darker: number;
}

/** The bands that tell cloud and shadow from ground. All but green can be missing. */
export interface Telling {
  green: Int16Array[];
  blue?: Int16Array[];
  red?: Int16Array[];
  nir?: Int16Array[];
  swir?: Int16Array[];
}

/**
 * Finds cloud and shadow that the satellite's own map missed, by comparing each date with what is usual for that
 * pixel. Follows the median test of Zhu and Woodcock (2014), and also asks that cloud brighten blue about as much as
 * red, because ploughed or harvested fields brighten too but mostly in red. Changes "use" and returns how many looks
 * were dropped.
 */
export function dropMissed(b: Telling, use: Uint8Array[], o: MissedOptions): number {
  const dates = use.length;
  const buf = new Int16Array(dates);
  let dropped = 0;
  const usual = (stack: Int16Array[] | undefined, i: number): number => {
    let n = 0;
    if (stack) for (let d = 0; d < dates; d++) if (use[d][i] && stack[d][i] !== EMPTY) buf[n++] = stack[d][i];
    if (n < ENOUGH) return NaN;
    sortShort(buf, n);
    return middle(buf, n);
  };
  const { green, blue, red, nir, swir } = b;
  for (let i = 0; i < use[0].length; i++) {
    const g = usual(green, i);
    if (g !== g) continue;
    const bl = usual(blue, i);
    const r = usual(red, i);
    const n = usual(nir, i);
    const s = usual(swir, i);
    // Comparisons with a missing band are false, which leaves that test out.
    const lowN = Math.min(n - o.darker, n * 0.7);
    const lowS = Math.min(s - o.darker, s * 0.7);
    for (let d = 0; d < dates; d++) {
      if (!use[d][i]) continue;
      const soil = blue && red ? blue[d][i] - bl < WHITE * (red[d][i] - r) : false;
      const cloud = green[d][i] > g + o.brighter && !soil;
      const shadow = nir && swir ? nir[d][i] < lowN && swir[d][i] < lowS : false;
      if (cloud || shadow) {
        use[d][i] = 0;
        dropped++;
      }
    }
  }
  return dropped;
}

/** Cloud brightens blue at least this much for each step it brightens red. Bare soil manages about a third. */
const WHITE = 0.7;

/** Number of dates used at each pixel. */
export function countLooks(use: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(use[0].length);
  for (const u of use) for (let i = 0; i < out.length; i++) if (u[i]) out[i]++;
  return out;
}

/** The middle value of the usable dates at each pixel. */
export function median(stack: Int16Array[], use: Uint8Array[]): Float32Array {
  const size = stack[0].length;
  const out = new Float32Array(size).fill(NaN);
  const buf = new Int16Array(stack.length);
  for (let i = 0; i < size; i++) {
    let n = 0;
    for (let d = 0; d < stack.length; d++) {
      const v = stack[d][i];
      if (use[d][i] && v !== EMPTY) buf[n++] = v;
    }
    if (!n) continue;
    sortShort(buf, n);
    out[i] = middle(buf, n);
  }
  return out;
}

/** The plain average. Radar is stored in hundredths of a decibel and has to be averaged as echo strength. */
export function mean(stack: Int16Array[], use: Uint8Array[], decibels = false): Float32Array {
  const size = stack[0].length;
  const sum = new Float64Array(size);
  const n = new Uint16Array(size);
  for (let d = 0; d < stack.length; d++) {
    const s = stack[d];
    const u = use[d];
    for (let i = 0; i < size; i++) {
      if (!u[i] || s[i] === EMPTY) continue;
      sum[i] += decibels ? 10 ** (s[i] / 1000) : s[i];
      n[i]++;
    }
  }
  const out = new Float32Array(size);
  for (let i = 0; i < size; i++) out[i] = n[i] ? (decibels ? 1000 * Math.log10(sum[i] / n[i]) : sum[i] / n[i]) : NaN;
  return out;
}

const NONE = 255;

/** Which date to take at each pixel: the first usable one, in the order given. 255 where there is none. */
export function firstUsable(use: Uint8Array[], order: number[]): Uint8Array {
  const out = new Uint8Array(use[0].length).fill(NONE);
  for (const d of order) for (let i = 0; i < out.length; i++) if (out[i] === NONE && use[d][i]) out[i] = d;
  return out;
}

/** The date whose bands together lie closest to the middle values, so that each pixel is a real measurement. */
export function mostTypical(bands: Int16Array[][], use: Uint8Array[]): Uint8Array {
  const size = use[0].length;
  const dates = use.length;
  const middles = bands.map((stack) => median(stack, use));
  const out = new Uint8Array(size).fill(NONE);
  for (let i = 0; i < size; i++) {
    let best = Infinity;
    for (let d = 0; d < dates; d++) {
      if (!use[d][i]) continue;
      let far = 0;
      for (let b = 0; b < bands.length; b++) {
        const v = bands[b][d][i];
        far += v === EMPTY ? Infinity : (v - middles[b][i]) ** 2;
      }
      if (far < best) {
        best = far;
        out[i] = d;
      }
    }
  }
  return out;
}

export function take(stack: Int16Array[], pick: Uint8Array): Float32Array {
  const out = new Float32Array(pick.length).fill(NaN);
  for (let i = 0; i < out.length; i++) {
    if (pick[i] === NONE) continue;
    const v = stack[pick[i]][i];
    if (v !== EMPTY) out[i] = v;
  }
  return out;
}
