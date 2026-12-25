import { opening } from '../../actions';
import { sayDetail, sayKm, sayMegabytes, sayMillions } from '../../core/describe';
import { boxSizeKm } from '../../core/geo';
import { MAX_PIXELS, type Coarser } from '../../sources/detail';
import * as s from '../../state';
import { Hint, Icon } from '../parts';

/** Marks something that will take a while, before it is begun. */
export function SlowLabel({ children }: { children: string }) {
  return (
    <span class="slow-label">
      <Icon name="clock" /> {children}
    </span>
  );
}

/** The finest pixels that there are for an area, and two larger sizes that are quicker. */
export function DetailChips({ metresAt, now, onPick }: { metresAt: (by: Coarser) => number; now: Coarser; onPick: (by: Coarser) => void }) {
  return (
    <div class="chips" role="group" aria-label="Detail">
      {([1, 2, 4] as const).map((by) => (
        <button key={by} type="button" class={now === by ? 'on' : ''} aria-pressed={now === by} data-tip={`${sayDetail(metresAt(by))}.`} onClick={() => onPick(by)}>
          {metresAt(by)} m{by === 1 ? ', finest' : ''}
        </button>
      ))}
    </div>
  );
}

/** Says what a wide area costs before anything of it is opened, and offers larger pixels to those in a hurry. */
export function LargeArea() {
  const plan = opening.value;
  const area = s.area.value;
  if (!plan?.large || !area) return null;
  const { own, metresAt, now, megabytes, pixels } = plan;
  const size = boxSizeKm(area);
  const metres = metresAt(now);
  const least = metresAt(1);
  // The area that would just fit at the satellite's own detail.
  const across = Math.floor((Math.sqrt(MAX_PIXELS) * own) / 1000);
  return (
    <div class="note" id="large-area">
      <SlowLabel>Large area</SlowLabel>
      <p>
        {sayKm(size.width)} by {sayKm(size.height)} is {sayMillions(pixels)} pixels of {metres} m. Opening one picture downloads about {sayMegabytes(megabytes)}{now === 1 ? ' and can take minutes. The methods take longer too' : ''}.
      </p>
      <div class="row">
        <span class="label small">
          Detail <Hint tip="Larger pixels open sooner. You can always zoom in on the next step and read that part in full detail. For full detail everywhere, and sooner, choose a smaller area in Place." />
        </span>
        <DetailChips metresAt={metresAt} now={now} onPick={(by) => (s.coarser.value = by)} />
      </div>
      {least > own && (
        <p class="small">
          These pictures have pixels of {own} m, which is more than the browser on this computer can hold here. That fits areas up to about {across} km across.
        </p>
      )}
    </div>
  );
}
