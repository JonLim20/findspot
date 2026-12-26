import { computed, effect, signal } from '@preact/signals';
import { nearestYear, type Prints } from './core/prints';
import { PlainError } from './core/raster';
import type { Grid, Scene } from './core/types';
import { planPrints, PRINT_YEARS, readPrints, type PrintPlan } from './sources/fingerprints';
import * as s from './state';

/** The satellite fingerprints that Teach can learn from, beside the bands of the open image. */

/** The year they are read for: the user's own choice, or the one closest to the image. */
export const printYear = computed(() => s.teachPrintYear.value ?? nearestYear(s.scene.value?.date ?? null, PRINT_YEARS));

/** What a run would download, or why that cannot be told. Null while it is being worked out. */
export const printPlan = signal<PrintPlan | { failed: string } | null>(null);

/** The last ones read, so that a second run with other settings downloads nothing. */
const kept = signal<{ grid: Grid; year: number; prints: Prints } | null>(null);
export const printsAreHere = computed(() => kept.value !== null && kept.value.grid === s.scene.value?.grid && kept.value.year === printYear.value);

effect(() => {
  const grid = s.scene.value?.grid;
  // They take a good deal of memory, which the next image needs.
  if (kept.peek() && kept.peek()!.grid !== grid) kept.value = null;
});

effect(() => {
  const grid = s.scene.value?.grid;
  const year = printYear.value;
  if (!s.teachPrints.value || !grid) return;
  printPlan.value = null;
  const current = (): boolean => s.teachPrints.peek() && s.scene.peek()?.grid === grid && printYear.peek() === year;
  planPrints(grid, year).then(
    (plan) => void (current() && (printPlan.value = plan)),
    (e: unknown) => {
      console.warn(e);
      if (current()) printPlan.value = { failed: 'Findspot could not look up the fingerprints of this place. Check your internet connection.' };
    },
  );
});

/** The fingerprints under an image, from the archive or from the last run. Null where the archive has none. */
export async function fingerprintsOf({ grid }: Scene, signal: AbortSignal, report: (p: number | null, label: string) => void): Promise<{ prints: Prints; plan: PrintPlan } | null> {
  const year = printYear.peek();
  report(null, 'Looking up the satellite fingerprints of this place');
  const plan = await planPrints(grid, year).catch((e: unknown) => {
    throw new PlainError('Findspot could not look up the fingerprints of this place. Check your internet connection and try again, or run it without them.', { cause: e });
  });
  if (!plan.files.length) return null;
  const old = kept.peek();
  if (old?.grid === grid && old.year === year) return { prints: old.prints, plan };
  const say = (p: number): void => report(p, `Reading satellite fingerprints, about ${plan.megabytes.toLocaleString('en-GB')} MB`);
  say(0);
  const prints = await readPrints(plan, signal, say);
  if (s.scene.peek()?.grid === grid) kept.value = { grid, year, prints };
  return { prints, plan };
}
