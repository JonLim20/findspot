import { seasonGap } from './describe';
import { longestGap } from './season';
import type { MethodId, Scene } from './types';

/**
 * Things in the user's own images and examples that a specialist would stop at before pressing run.
 * Each is only noticed here. The screen turns it into a question, and nothing is ever blocked.
 */
export type Notice =
  | { id: 'cloud'; share: number; hidden: boolean }
  | { id: 'joins' }
  | { id: 'season'; days: number }
  | { id: 'second-cloud'; share: number }
  | { id: 'direction' }
  | { id: 'uneven'; most: { name: string; n: number }; least: { name: string; n: number } }
  | { id: 'corner'; name: string }
  | { id: 'water'; share: number }
  | { id: 'tiny'; pixels: number }
  | { id: 'few'; dates: number }
  | { id: 'gap'; from: string; to: string; days: number };

export interface ClassPoints {
  name: string;
  /** Pixels of the image that were clicked. */
  at: { col: number; row: number }[];
}

export interface Situation {
  method: MethodId;
  scene: Scene;
  hideCloud: boolean;
  second?: Scene | null;
  /** Flight direction of the radar on each date. */
  directions?: [string | null, string | null];
  classes?: ClassPoints[];
  texture?: boolean;
  /** Side of the smallest example for Find alike, in pixels. */
  example?: number;
  /** The dates that Seasonal change would follow. */
  dates?: string[];
}

/** Below this many pixels across, an example has too little in it to be recognised. */
const TINY = 8;

/** With fewer dates than this, a single odd one can make or hide a mark. */
const FEW = 8;
/** Days without a clear date in which a mark could come and go unseen. */
const LONG_GAP = 40;

const shareOf = (mask: Uint8Array | null): number => (mask ? mask.reduce((a, b) => a + (b ? 1 : 0), 0) / mask.length : 0);

/** Examples closer together than this share of the image's width and height are all in one part of it. */
const ONE_PART = 0.3;

export function notice(x: Situation): Notice[] {
  const { method, scene } = x;
  const out: Notice[] = [];
  if (method === 'season') {
    // The open image is only the place. What counts here are the dates.
    const dates = x.dates ?? [];
    const gap = longestGap(dates);
    if (dates.length < FEW) out.push({ id: 'few', dates: dates.length });
    if (gap && gap.days > LONG_GAP) out.push({ id: 'gap', ...gap });
    return out;
  }
  const cloud = shareOf(scene.cloud);
  if (method === 'compare') {
    const { second } = x;
    if (second) {
      if (scene.date && second.date && !scene.mosaic && !second.mosaic) {
        const days = seasonGap(scene.date, second.date);
        if (days > 45 && scene.kind !== 'elevation') out.push({ id: 'season', days });
      }
      const [a, b] = x.directions ?? [null, null];
      if (a && b && a !== b) out.push({ id: 'direction' });
      const other = shareOf(second.cloud);
      if (Math.max(cloud, other) > 0.1 && !scene.mosaic) out.push({ id: 'second-cloud', share: Math.max(cloud, other) });
    }
    return out;
  }
  if (method === 'teach' && x.classes) {
    const used = x.classes.filter((c) => c.at.length > 0);
    const byCount = [...used].sort((a, b) => b.at.length - a.at.length);
    const most = byCount[0];
    const least = byCount.at(-1);
    if (most && least && most.at.length >= 12 && most.at.length >= least.at.length * 3) {
      out.push({ id: 'uneven', most: { name: most.name, n: most.at.length }, least: { name: least.name, n: least.at.length } });
    }
    const corner = used.find((c) => {
      if (c.at.length < 5) return false;
      const reach = (v: number[], size: number): number => (Math.max(...v) - Math.min(...v)) / size;
      return reach(c.at.map((p) => p.col), scene.grid.width) < ONE_PART && reach(c.at.map((p) => p.row), scene.grid.height) < ONE_PART;
    });
    if (corner) out.push({ id: 'corner', name: corner.name });
    if (used.length >= 2) {
      const wet = water(scene);
      if (wet && wet.share > 0.01 && !used.some((c) => c.at.some((p) => wet.is(p.row * scene.grid.width + p.col)))) out.push({ id: 'water', share: wet.share });
    }
  }
  if (method === 'alike' && x.example !== undefined && x.example < TINY) out.push({ id: 'tiny', pixels: x.example });
  if (scene.mosaic?.blend === 'newest' && (method === 'shapes' || (method === 'teach' && x.texture))) out.push({ id: 'joins' });
  if (!scene.mosaic && ((x.hideCloud && cloud > 0.1) || (!x.hideCloud && cloud > 0.02))) out.push({ id: 'cloud', share: cloud, hidden: x.hideCloud });
  return out;
}

const waters = new WeakMap<Scene, { share: number; is: (i: number) => boolean } | null>();

/**
 * Says in plain words how good a trained map did on examples it had not seen. The bar is what always naming the
 * commonest class would reach, because a map that does no better has learned nothing.
 */
export function judgeTest(names: string[], table: number[][]): { good: 'weak' | 'fair' | 'good'; say: string; mixed: string | null } | null {
  const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0);
  const total = sum(table.map(sum));
  if (!total) return null;
  const share = sum(table.map((row, i) => row[i])) / total;
  const least = Math.max(...table.map(sum)) / total;
  const good = share < 0.6 || share < least + 0.05 ? 'weak' : share < 0.8 ? 'fair' : 'good';
  const say = {
    weak: 'That is weak, so do not rely on this map yet.',
    fair: 'That is fair. The broad pattern can be used, but single places are often wrong.',
    good: 'That is good. Places unlike your examples may still do worse.',
  }[good];
  // Both ways round, because the user has to tell the two apart whichever the map got wrong.
  let most = { n: 0, a: 0, b: 0 };
  for (let a = 0; a < names.length; a++) for (let b = a + 1; b < names.length; b++) if (table[a][b] + table[b][a] > most.n) most = { n: table[a][b] + table[b][a], a, b };
  return { good, say, mixed: most.n && good !== 'good' ? `It mixed up ${names[most.a]} and ${names[most.b]} most often. A few more examples of both would help.` : null };
}

/** How much of the image is surely open water, by a high water score (NDWI). Null when the image cannot tell. */
function water(scene: Scene): { share: number; is: (i: number) => boolean } | null {
  const known = waters.get(scene);
  if (known !== undefined) return known;
  const green = scene.bands.find((b) => b.key === 'green')?.data;
  const nir = scene.bands.find((b) => b.key === 'nir')?.data;
  let out: { share: number; is: (i: number) => boolean } | null = null;
  if (green && nir && scene.units === 'reflectance') {
    const is = (i: number): boolean => (green[i] - nir[i]) / (green[i] + nir[i]) > 0.1 && !scene.cloud?.[i];
    let n = 0;
    for (let i = 0; i < green.length; i++) if (is(i)) n++;
    out = { share: n / green.length, is };
  }
  waters.set(scene, out);
  return out;
}
