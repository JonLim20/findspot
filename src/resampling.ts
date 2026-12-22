import { batch, computed } from '@preact/signals';
import { readerOf, resampler, show, whileBusy } from './actions';
import { gridOfSize, resampleMethod, type ResampleId } from './core/resample';
import type { Scene } from './core/types';
import { readToMatch, resampleScene, sourceGrid, type ReadPart } from './sources/resampled';
import * as s from './state';

/** Changing the pixel size of the open image. It always starts from the image as it was opened, so that nothing is resampled twice. */

export const openedScene = computed((): Scene | null => s.opened.value?.scene ?? s.scene.value);

/** The pixels that a new size would be made from. */
export function sourceFor(metres: number) {
  const first = openedScene.value!;
  return sourceGrid(first, gridOfSize(first.grid, metres), s.source.value?.type === 'archive');
}

/** The second picture on another grid, from its copy in memory where there is one. */
const secondReader = (plain: Scene | null, read: ReadPart): ReadPart => (onto, slice) => (plain?.grid === onto ? Promise.resolve(plain) : read(onto, slice));

export function resample(metres: number, method: ResampleId): Promise<void> {
  const first = openedScene.value!;
  const source = s.source.value;
  const second = s.second.value;
  const kept = s.opened.value ? s.opened.value.second : (second?.scene ?? null);
  const to = gridOfSize(first.grid, metres);
  const from = sourceFor(metres);
  return whileBusy(
    `Resampling with ${resampleMethod(method).name}`,
    async (signal, report) => {
      const say = (p: number): void => report(second ? p / 2 : p, from === first.grid ? 'Working out the new pixels' : 'Reading the image’s own pixels');
      const options = { run: resampler(signal), signal, onProgress: say };
      const scene = await resampleScene(from === first.grid ? first : { grid: from, bands: first.bands.length, read: readerOf(source!, signal, report) }, to, method, options);
      let other: Awaited<ReturnType<typeof readToMatch>> | null = null;
      if (second?.source) other = await readToMatch(scene, first, secondReader(kept, readerOf(second.source, signal, report)), { ...options, onProgress: (p) => report(0.5 + p / 2, 'The same for your second date') });
      batch(() => {
        show(scene, source);
        s.opened.value = { scene: first, second: other?.plain ?? kept };
        s.second.value = other && { scene: other.scene, source: second!.source };
        s.pixelSize.value = metres;
      });
    },
    () => void resample(metres, method),
  );
}

/** Goes back to the pixels that the image was opened with. */
export function undoResampling(): Promise<void> {
  const { scene, second: kept } = s.opened.value!;
  const source = s.source.value;
  const second = s.second.value;
  return whileBusy('Going back to the pixels as opened', async (signal, report) => {
    const plain = second && (kept ?? (second.source ? await readerOf(second.source, signal, report)(scene.grid) : null));
    batch(() => {
      show(scene, source);
      s.second.value = plain && { scene: plain, source: second!.source };
    });
  });
}
