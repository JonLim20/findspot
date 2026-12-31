import { sayDate } from './describe';
import type { BandKey } from './types';

/** What the numbers in a map file that Findspot saved are. */
export type Holds =
  /** The image itself. */
  | 'image'
  /** Amounts, such as an index or a component. */
  | 'amounts'
  /** Numbers that stand for a class, a shape or a feature. */
  | 'labels';

export interface OwnFile {
  name: string;
  holds: Holds;
  /** The date of the image behind it, or two of them for a mosaic, a comparison or a season. */
  from?: string;
  to?: string;
  /** What each band is, in a file that holds an image. */
  bands?: BandKey[];
}

const START = 'FINDSPOT_';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The lines that go into a file, so that it can say what it is when it is opened again under another name. */
export function ownTags({ name, holds, from, to, bands }: OwnFile): Record<string, string> {
  const known = (d?: string): string | undefined => (d && DAY.test(d) ? d : undefined);
  const all = { NAME: name, HOLDS: holds, FROM: known(from), TO: to === from ? undefined : known(to), BANDS: bands?.join(' ') };
  return Object.fromEntries(Object.entries(all).flatMap(([k, v]) => (v ? [[START + k, v]] : [])));
}

/** Reads those lines. Null for a file from anywhere else. */
export function readOwn(tags: Record<string, string>): OwnFile | null {
  const get = (k: string): string | undefined => tags[START + k]?.trim() || undefined;
  const day = (k: string): string | undefined => (DAY.test(get(k) ?? '') ? get(k) : undefined);
  const name = get('NAME');
  const holds = get('HOLDS');
  if (name && (holds === 'image' || holds === 'amounts' || holds === 'labels')) return { name, holds, from: day('FROM'), to: day('TO'), bands: get('BANDS')?.split(' ') as BandKey[] | undefined };
  // Files saved before these lines existed describe a result in one sentence: “PCA component 2 (…). Image: … 2026-01-02.”
  const about = tags.Software?.startsWith('Findspot') ? /^(.+?) \(.*?\)\. (.*?) ?Image: .*?(\d{4}-\d{2}-\d{2})?(?: to (\d{4}-\d{2}-\d{2}))?\. /.exec(tags.ImageDescription ?? '') : null;
  return about && { name: about[1], holds: /^\d+ = /.test(about[2]) ? 'labels' : 'amounts', from: about[3], to: about[4] };
}

/** When its image was taken, to follow the name in a sentence. Empty when the file does not say. */
export const sayOwnWhen = ({ from, to }: OwnFile): string => (from && to ? `, from images between ${sayDate(from)} and ${sayDate(to)}` : from ? `, from an image of ${sayDate(from)}` : '');
