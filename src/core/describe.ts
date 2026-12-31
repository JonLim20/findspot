import { fromComponent } from './recipe';
import type { AlsoUsed, Scene } from './types';

/** Turns numbers into words a newcomer can use. */

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The name of an index as it stands within a sentence. Abbreviations and the names of people, places and satellites keep their capitals, and so does the date in the name of a component. */
export const inText = (name: string): string => fromComponent(name) ? name : name.replace(/[\p{L}\d]+/gu, (w) => (/^[A-Z][A-Z\d]|[a-z][A-Z]|^(Sentinel|Landsat|Ashburn|Gitelson|Merzlyak|Kawashima)$/.test(w) ? w : w.toLowerCase()));

export function sayDate(iso: string | null): string {
  if (!iso) return 'Date unknown';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** The same with the month in three letters, for places with little room. */
export function sayShortDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  // Written out, because browsers disagree on whether September has three letters or four.
  return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`;
}

/** The date of a picture, or the period and number of dates behind a mosaic. */
export function sayWhen(scene: Pick<Scene, 'date' | 'mosaic'>): string {
  const m = scene.mosaic;
  if (!m) return sayDate(scene.date);
  if (m.dates.length === 1) return sayDate(m.from);
  return `${sayDate(m.from)} to ${sayDate(m.to)} (${m.dates.length} dates)`;
}

export function sayCloud(percent: number | null): string {
  if (percent === null) return 'Cloud cover not recorded';
  if (percent < 1) return 'Clear sky';
  if (percent < 10) return 'A few clouds';
  if (percent < 35) return 'Partly cloudy';
  if (percent < 70) return 'Mostly cloudy';
  return 'Very cloudy';
}

export function sayDetail(metres: number): string {
  const size = metres < 1 ? `${Math.round(metres * 100)} cm` : `${metres < 10 ? trim(metres) : Math.round(metres)} m`;
  const like =
    metres < 0.7 ? 'you can make out people-sized things'
    : metres < 1.6 ? 'about the size of a table'
    : metres < 4 ? 'about the size of a car'
    : metres < 7 ? 'about the size of a small room or van'
    : metres < 14 ? 'about the size of a house'
    : metres < 25 ? 'about the size of a large house plot'
    : metres < 45 ? 'about a third of a football pitch long'
    : 'several buildings across';
  return `Each pixel is ${size}, ${like}`;
}

/** A pixel size or another short length, to the centimetre. */
export function sayPixel(metres: number): string {
  return metres < 1 ? `${Number((metres * 100).toFixed(1))} cm` : `${Number(metres.toFixed(2)).toLocaleString('en-GB')} m`;
}

export function trim(x: number, digits = 1): string {
  return x.toFixed(digits).replace(/\.0+$/, '');
}

export function sayArea(m2: number): string {
  if (m2 < 10_000) return `${Math.round(m2).toLocaleString('en-GB')} m²`;
  if (m2 < 1_000_000) return `${trim(m2 / 10_000)} ha`;
  return `${m2 < 100_000_000 ? trim(m2 / 1_000_000) : Math.round(m2 / 1_000_000).toLocaleString('en-GB')} km²`;
}

export function sayShare(s: number): string {
  if (s > 0 && s < 0.01) return 'under 1%';
  return `${Math.round(s * 100)}%`;
}

/** A download, as roughly as it can be known beforehand. */
export function sayMegabytes(mb: number): string {
  if (mb >= 1000) return `${(mb / 1000).toFixed(1)} GB`;
  return `${mb < 95 ? Math.max(5, Math.round(mb / 10) * 10) : Math.round(mb / 50) * 50} MB`;
}

/** "36 million", or "2.5 million" where a half matters. */
export const sayMillions = (n: number): string => `${trim(n / 1e6, n < 9.95e6 ? 1 : 0)} million`;

export function sayKm(km: number): string {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${trim(km)} km`;
}

/** Days between two calendar dates ignoring the year, from 0 to 183. */
export function seasonGap(a: string, b: string): number {
  const day = (s: string): number => {
    const [, m, d] = s.split('-').map(Number);
    return (Date.UTC(2001, m - 1, d) - Date.UTC(2001, 0, 1)) / 86_400_000;
  };
  const gap = Math.abs(day(a) - day(b));
  return Math.min(gap, 365 - gap);
}

export function list(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** What a method was given besides the bands, for its name in a list. */
export const sayAlso = ({ patterns, slope }: AlsoUsed): string => list([...(patterns ? ['PCA'] : []), ...(slope ? ['slope'] : [])]);
