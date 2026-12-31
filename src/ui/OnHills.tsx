import { onHills, type Measure } from '../core/measures';
import { Papers } from './Papers';
import { Hint } from './parts';

/** Says whether a score evens out the light and shade of slopes, with the reason one click away. Stands under what the score is. */
export function OnHills({ m }: { m: Measure }) {
  const note = onHills(m);
  if (!note) return null;
  return (
    <p class="small on-hills">
      <strong>On hills.</strong> {note.say} <Hint tip={note.tip} />
    </p>
  );
}

/** What to read about a score, and about slopes where the sun matters to it. */
export function ScorePapers({ m }: { m: Measure }) {
  return <Papers list={onHills(m) ? [...m.papers, { id: 'matsushita', on: 'why slopes upset some indices and not others' }] : m.papers} />;
}
