import { batch, computed, effect } from '@preact/signals';
import { gridBox } from './core/geo';
import { nearestYear } from './core/prints';
import type { Grid, LngLat } from './core/types';
import { FIELDS_LOOK } from './core/vectorStyle';
import { showWhere } from './layers';
import { FIELD_YEARS, readFields } from './sources/fields';
import * as s from './state';

/** Field boundaries over the open image. They are read once for each image and year, while the rest of the page stays free to use. */

export const FIELDS_NAME = 'Field boundaries';
/** No other layer of shapes gets this colour by itself, and it stands out on fields, bare soil and forest. */
const COLOUR = '#ffe14a';

export const fieldsLayer = computed(() => s.ownLayers.value.find((l) => l.fields) ?? null);

/** The year that is shown: the user's own choice, or the one closest to the image. */
export const fieldYear = computed(() => fieldsLayer.value?.fields!.year ?? nearestYear(s.scene.value?.date ?? null, FIELD_YEARS));

/** Images of the same ground with other pixels have the same fields. */
const keyOf = (grid: Grid, year: number, around: LngLat | null): string => [...gridBox(grid).map((v) => v.toFixed(5)), year, ...(around ?? [])].join(' ');

const wanted = computed(() => {
  const asked = fieldsLayer.value?.fields;
  const grid = s.scene.value?.grid;
  return asked && grid ? keyOf(grid, fieldYear.value, asked.around) : null;
});

export function addFields(): void {
  if (fieldsLayer.peek()) return;
  const box = s.scene.peek() ? gridBox(s.scene.peek()!.grid) : null;
  if (!box) return;
  batch(() => {
    // First in the list means below the user's own files, which are fewer and matter more.
    s.ownLayers.value = [{ id: s.newId(), name: FIELDS_NAME, format: 'Fields of The World', features: [], box, notes: [], ...FIELDS_LOOK, color: COLOUR, shown: true, fields: { year: null, around: null, read: null } }, ...s.ownLayers.peek()];
    showWhere();
  });
}

const change = (part: Partial<s.OwnLayer>, asked: Partial<s.FieldsAsked>): void => void (s.ownLayers.value = s.ownLayers.peek().map((l) => (l.fields ? { ...l, ...part, fields: { ...l.fields, ...asked } } : l)));

export const chooseFieldYear = (year: number): void => change({}, { year });
export const readFieldsAround = (around: LngLat): void => change({}, { around });

let reading: { key: string; control: AbortController } | null = null;
/** What was asked for last and did not come. Only the user asks for it again. */
let failed: string | null = null;

function stop(): void {
  reading?.control.abort();
  reading = null;
}

/** Fetches what the layer should show now. The shapes that are there stay until the new ones arrive. */
export async function fetchFields(): Promise<void> {
  const key = wanted.peek();
  const grid = s.scene.peek()?.grid;
  if (!key || !grid || reading?.key === key) return;
  stop();
  failed = null;
  const control = new AbortController();
  const mine = (reading = { key, control });
  const { signal } = control;
  const year = fieldYear.peek();
  const box = gridBox(grid);
  const say = (progress: number): void => void (signal.aborted || (s.fieldsWait.value = { progress }));
  say(0);
  try {
    const { features, part } = await readFields(box, year, fieldsLayer.peek()!.fields!.around, signal, say);
    if (signal.aborted) return;
    batch(() => {
      const l = fieldsLayer.peek();
      // Another year has other fields, so a study area made from these is no longer one of theirs. It stays as it is, as it does when a file is taken away.
      if (l && s.studyArea.peek()?.layer === l.id) s.studyArea.value = { ...s.studyArea.peek()!, layer: -1 };
      change({ name: `${FIELDS_NAME}, ${year}`, features, box: part ?? box }, { read: { of: key, year, part } });
      s.fieldsWait.value = null;
    });
  } catch (e) {
    if (signal.aborted) return;
    console.warn(e);
    failed = key;
    s.fieldsWait.value = { failed: e instanceof Error ? e.message : String(e) };
  } finally {
    if (reading === mine) reading = null;
  }
}

effect(() => {
  const key = wanted.value;
  if (key) {
    const has = fieldsLayer.value!.fields!.read?.of;
    if (has === key) {
      // The user went back to what is there already.
      stop();
      s.fieldsWait.value = null;
    } else if (failed !== key) void fetchFields();
  } else if (!fieldsLayer.value) {
    stop();
    failed = null;
    s.fieldsWait.value = null;
  }
});
