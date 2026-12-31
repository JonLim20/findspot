import { sayArea, sayKm, sayShare } from '../../core/describe';
import { formScore } from '../../core/shapes';
import { inSentence } from '../../asShown';
import * as s from '../../state';
import { boxOf, nameOutline, pickOutline, pickSize, removeOutline, undoOutline } from '../../outlining';
import { flyTo } from '../MapView';
import { Button, Choice, Hint } from '../parts';
import { RasterChoice } from './RasterChoice';

/** The traced features, and the controls for the one being worked on. */
export function OutlineControls() {
  const list = s.outlines.value;
  const on = s.mapMode.value === 'outline';
  return (
    <section class="controls">
      {list.length === 0 && (
        <p class="lead">
          Drag a box around one feature on the map. The model traces its edge, and then you correct it by clicking.
        </p>
      )}
      <div class="row">
        <Button
          id="trace"
          pressed={on}
          tip={on ? 'Stop tracing and use the map normally. The Escape key does the same.' : 'Then drag a box around a feature on the map, or click it.'}
          onClick={() => (s.mapMode.value = on ? 'none' : 'outline')}
        >
          {on ? 'Stop tracing' : list.length ? 'Trace or correct' : 'Start tracing'}
        </Button>
        {s.outlineHistory.value.length > 0 && (
          <Button id="undo-outline" kind="quiet" tip="Takes back the last box, click or removal. Ctrl+Z does the same." onClick={undoOutline}>
            Undo
          </Button>
        )}
      </div>
      <RasterChoice id="outline" />
      {list.length > 0 && (
        <ol class="outlined">
          {list.map((o, i) => (
            <Row key={o.id} o={o} n={i + 1} />
          ))}
        </ol>
      )}
      {s.outlinesAway.value.length > 0 && (
        <p class="small muted">{s.outlinesAway.value.length === 1 ? 'One more lies outside this image. It is' : `${s.outlinesAway.value.length} more lie outside this image. They are`} kept, and saved with the others.</p>
      )}
    </section>
  );
}

function Row({ o, n }: { o: s.Outline; n: number }) {
  const active = s.outlineActive.value === o.id;
  return (
    <li class={active ? 'on' : ''}>
      <div class="row">
        <button
          type="button"
          class="number"
          aria-pressed={active}
          data-tip={active ? 'Stop working on this one, so that the next click starts a new outline.' : `Go to ${o.name} and work on it.`}
          onClick={() => {
            pickOutline(active ? null : o.id);
            if (!active) flyTo(boxOf(o));
          }}
        >
          {n}
        </button>
        <input type="text" value={o.name} aria-label={`Name of feature ${n}`} data-tip="Give it a name. It is saved with the outline." onInput={(e) => nameOutline(o.id, e.currentTarget.value)} />
        <span class="small muted figure" data-tip={`${sayKm(o.size.length / 1000)} long and ${sayKm(o.size.width / 1000)} wide.`}>
          {sayArea(o.size.areaM2)}
        </span>
        <Button kind="quiet" tip={`Remove ${o.name}. Undo brings it back.`} onClick={() => removeOutline(o.id)}>
          ×
        </Button>
      </div>
      {active && <Active o={o} />}
    </li>
  );
}

const SIZES = [
  { name: 'Small', tip: 'The least the model saw under your click, such as one building or part of a bank.' },
  { name: 'Middle', tip: 'The answer in between. On sites we tested, it was right the most often.' },
  { name: 'Large', tip: 'The most the model saw as one thing, such as the whole enclosure.' },
];

function Active({ o }: { o: s.Outline }) {
  const { size } = o;
  const hole = size.enclosedM2 > size.areaM2 * 1.02;
  const judged = size.pixels >= 30;
  return (
    <div class="active">
      {o.sizes && o.sizes.length > 1 && (
        <>
          <span class="label">
            How much of it did you mean? <Hint tip="One click can mean a part or the whole, so the model gives an answer for each. A box around the feature leaves less to guess." />
          </span>
          <Choice
            label="How much of it did you mean?"
            value={String(o.sizes.findIndex((x) => x.scores === o.scores))}
            options={o.sizes.map((x, i) => ({ id: String(i), ...SIZES[o.sizes!.length === 3 ? i : i * 2], note: `${x.piece.mask.reduce((a, b) => a + b, 0).toLocaleString('en-GB')} pixels` }))}
            onChange={(i) => pickSize(o.id, Number(i))}
          />
        </>
      )}
      <dl>
        <dt>Area</dt>
        <dd>
          {sayArea(size.areaM2)}
          {hole && `, or ${sayArea(size.enclosedM2)} with what it encloses`}
        </dd>
        <dt>Size</dt>
        <dd>
          {sayKm(size.length / 1000)} by {sayKm(size.width / 1000)} <Hint tip="Sides of the smallest rectangle around it, turned to fit." />
        </dd>
        {judged && (
          <>
            <dt>Form</dt>
            <dd>
              Fills {sayShare(formScore(size, 'rectangle'))} of a rectangle, {sayShare(formScore(size, 'round'))} of a circle <Hint tip="How much of the smallest rectangle and circle around it lies inside its outer edge. A perfect circle still fills 79% of its square." />
            </dd>
          </>
        )}
      </dl>
      {size.pixels < 100 && <p class="small">This is only {size.pixels} pixels, so its edge and area are rough. A sharper image would settle them.</p>}
      {o.cut && <p class="small">It runs off the image, so its true size is larger.</p>}
      <p class="small muted">Traced on: {inSentence(o.view)}.</p>
      <p class="small muted">
        {o.frame
          ? s.mapMode.value === 'outline'
            ? 'Click ground it missed to add it. Click ground inside it to take that away.'
            : 'To correct it, switch on “Trace or correct”.'
          : 'This was traced on an image with other pixels. Open that one again to correct it, or draw a new box here.'}
      </p>
    </div>
  );
}
