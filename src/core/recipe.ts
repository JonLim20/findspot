import { typedBand } from './formula';
import type { PcaTable } from './types';

/**
 * A component of a principal component analysis, written as a formula. A component is a sum of bands on their common
 * scale, so fixed amounts of the plain bands give the same picture, on this image and on any other.
 */
export function componentText({ bands, loadings, mean, sd }: Pick<PcaTable, 'bands' | 'loadings' | 'mean' | 'sd'>, component: number): string {
  const parts = loadings[component - 1]
    // Three figures are as much as anybody can read, and leave the picture as it was.
    .map((v, i) => ({ loading: v, amount: Number((v / sd[i]).toPrecision(3)), mean: mean[i], name: typedBand(bands[i]) }))
    .filter((x) => x.amount !== 0)
    // The bands that make it bright come first and those that make it dark after them, each side with its strongest in front.
    .sort((a, b) => Math.abs(b.loading) - Math.abs(a.loading))
    .sort((a, b) => Math.sign(b.loading) - Math.sign(a.loading));
  const text = parts.map((x, i) => `${x.amount < 0 ? '- ' : i ? '+ ' : ''}${Math.abs(x.amount)} * ${x.name}`).join(' ');
  // Worked out from the amounts as they are written, so that the average place stays at 0.
  const level = Number((-parts.reduce((sum, x) => sum + x.amount * x.mean, 0)).toPrecision(4));
  return level ? `${text} ${level < 0 ? '-' : '+'} ${Math.abs(level)}` : text;
}

/** The longest name an index may have. */
const LONGEST = 30;

/** The name such a formula gets, which says where its amounts come from. */
export const componentName = (component: number, from: string): string => `PCA ${component} of ${from}`.slice(0, LONGEST).trim();

/** What a name says about where a formula comes from, or null when it is not a component. */
export function fromComponent(name: string): { component: number; from: string } | null {
  const m = /^PCA (\d+) of (.+)$/.exec(name);
  return m && { component: Number(m[1]), from: m[2] };
}
