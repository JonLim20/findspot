import { batch } from '@preact/signals';
import * as a from '../../accuracy';
import * as s from '../../state';
import type { Option } from '../parts';
import { openAccuracy } from './Accuracy';

/** Ways into the accuracy window from the questions and texts of the steps. */

/** Opens the window at one of its parts, with the result that the user is working on as the map to test. */
export function showAccuracy(part: a.Part): void {
  const l = s.layer.value;
  batch(() => {
    openAccuracy();
    if (l && !a.whyNotTest(l)) a.chosenMap.value = l.id;
    a.goTo(part);
  });
}

/** Whether the result that the user is working on can be tested as it is. */
export const canTest = (): boolean => s.layer.value !== null && !a.whyNotTest(s.layer.value);

/** The name of the window as a link to it, for use inside a sentence. */
export function ToAccuracy({ part = 'map' }: { part?: a.Part }) {
  return (
    <button type="button" class="link to-accuracy" data-tip="Opens the window that tests a map against the ground. It lies over the map, at the bottom right." onClick={() => showAccuracy(part)}>
      Check accuracy
    </button>
  );
}

/** The same as one of the things to do next. */
export const testIt = (label: string, why: string): Option[] => (canTest() ? [{ label, why: `Check accuracy. ${why}`, pick: () => showAccuracy('map') }] : []);
