import { list } from './describe';
import type { Band, BandKey, PcaTable } from './types';
import { lower } from './views';

/** What the picture of one principal component shows, in words. */
export interface PatternReading {
  /** What goes into it. */
  about: string;
  /** What such a mixture often follows on the ground. Null when there is nothing honest to say. */
  often: string | null;
  low: string;
  high: string;
  /** True when it is little more than how bright a place is, or how strong its echo. */
  overall?: boolean;
}

const VISIBLE: BandKey[] = ['coastal', 'blue', 'greenI', 'green', 'yellow', 'red'];
const INFRARED: BandKey[] = ['rededge', 'nir', 'nir2'];
const SHORTWAVE: BandKey[] = ['swir1', 'swir2'];
/** How far apart two kinds of light must lie before it is worth a remark. */
const APART = 0.35;
/** The least a band must count to be named as the other side of a contrast. */
const RIVAL = 0.3;

/** Reads the loadings of one component as a specialist would: which bands count, and which of them pull against each other. */
export function readPattern(loadings: number[], bands: Pick<Band, 'key' | 'label'>[]): PatternReading {
  const all = loadings.map((v, i) => ({ v, name: lower(bands[i].label) })).sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  // The squares add up to 1, so this band alone makes up most of the picture.
  if (all.length > 1 && all[0].v ** 2 >= 0.7) {
    const { name, v } = all[0];
    return { about: `It is nearly all ${name}.`, often: null, low: `${v > 0 ? 'Less' : 'More'} ${name}`, high: `${v > 0 ? 'More' : 'Less'} ${name}` };
  }
  let counts = all.filter((x) => Math.abs(x.v) >= Math.abs(all[0].v) / 2);
  if (counts.length === 1 && all.length > 1) {
    // One band leads. What pulls hardest against it says more than its name alone.
    const { name, v } = all[0];
    const rival = all.find((x) => x.v * v < 0 && Math.abs(x.v) >= RIVAL);
    if (!rival) return { about: `It is mostly ${name}, with a little of the other bands.`, often: null, low: `${v > 0 ? 'Less' : 'More'} ${name}`, high: `${v > 0 ? 'More' : 'Less'} ${name}` };
    counts = [all[0], rival];
  }
  const plus = counts.filter((x) => x.v > 0).map((x) => x.name);
  const minus = counts.filter((x) => x.v < 0).map((x) => x.name);
  if (!plus.length || !minus.length) {
    const left = all.slice(counts.length).map((x) => x.name);
    const radar = bands[0].key === 'vv' || bands[0].key === 'vh';
    const what = radar ? 'how strong the echo is' : 'how bright a place is';
    // Most bands together are brightness. A few of them are something of their own.
    if (left.length <= all.length / 3) {
      const inAll = left.length ? 'most bands' : all.length === 2 ? 'both bands' : 'every band';
      return {
        about: `${left.length ? `Nearly all bands go into it in similar amounts, but hardly any ${some(left)}` : `${all.length === 2 ? 'Both' : 'All the'} bands go into it in similar amounts`}. So it mostly shows ${what} overall.`,
        often: null,
        low: `${radar ? 'Weak' : 'Dark'} in ${inAll}`,
        high: `${radar ? 'Strong' : 'Bright'} in ${inAll}`,
        overall: true,
      };
    }
    // The signs of a component add up to plus, so these are never the minus ones.
    return { about: `It adds up ${some(plus)}, which rise and fall together.`, often: null, low: `Less ${some(plus, 2)}`, high: `More ${some(plus, 2)}` };
  }
  return { about: `It sets ${some(plus)} against ${some(minus)}.`, often: whatFollows(loadings, bands), low: `More ${some(minus, 2)}`, high: `More ${some(plus, 2)}` };
}

const some = (names: string[], most = 3): string => (names.length <= most ? list(names) : `${names.slice(0, most).join(', ')} and ${names.length - most} more`);

function whatFollows(loadings: number[], bands: Pick<Band, 'key'>[]): string | null {
  const mean = (keys: BandKey[]): number | null => {
    const at = loadings.filter((_, i) => keys.includes(bands[i].key));
    return at.length ? at.reduce((a, b) => a + b, 0) / at.length : null;
  };
  const gap = (a: BandKey[], b: BandKey[]): number => {
    const [x, y] = [mean(a), mean(b)];
    return x === null || y === null || Math.abs(x - y) < APART ? 0 : x - y;
  };
  const plants = gap(INFRARED, VISIBLE);
  if (plants) return `${plants > 0 ? 'High' : 'Low'} values often follow growing plants.`;
  const dry = gap(SHORTWAVE, INFRARED);
  if (dry) return `${dry > 0 ? 'High' : 'Low'} values often follow dry or bare ground.`;
  return gap(['red', 'yellow'], ['blue', 'coastal']) ? 'This often follows the colour of the soil, or haze.' : null;
}

/**
 * The components that show more pattern than grain, counted from 1. The first is always one of them. How much a component
 * holds does not decide it: six kinds of visible light swell the first component of a PlanetScope image to nine tenths,
 * and the second, with everything that near-infrared has to say, is just as clear a picture on a twentieth.
 */
export const clearOnes = (pattern: number[]): number[] => pattern.flatMap((p, i) => (i === 0 || p >= 0.5 ? [i + 1] : []));

/** The bands that count most in a component, the strongest first. */
export const leaning = ({ bands, loadings }: Pick<PcaTable, 'bands' | 'loadings'>, component: number, most: number): BandKey[] =>
  loadings[component - 1]
    .map((v, i) => ({ v: Math.abs(v), key: bands[i] }))
    .sort((a, b) => b.v - a.v)
    .slice(0, most)
    .map((x) => x.key);

/** The band that counts most in each of the first components, none of them twice. Each stands for a pattern that the others do not show. */
export function leaders(p: Pick<PcaTable, 'bands' | 'loadings'>, components: number): BandKey[] {
  const picked: BandKey[] = [];
  for (let c = 1; c <= Math.min(components, p.loadings.length); c++) picked.push(leaning(p, c, p.bands.length).find((k) => !picked.includes(k))!);
  return picked;
}

/** A share with one decimal where that matters. */
export const finely = (share: number): string => (share >= 0.0995 ? `${Math.round(share * 100)}%` : share > 0 && share < 0.0005 ? '<0.1%' : `${(share * 100).toFixed(1)}%`);
