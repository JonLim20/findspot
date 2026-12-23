import { useState } from 'preact/hooks';
import * as a from '../../accuracy';
import { sayArea } from '../../core/describe';
import * as m from '../../matrix';
import * as s from '../../state';
import { fileStem, saveFile } from '../export';
import { Papers } from '../Papers';
import { Button, Hint, Icon, More, Prompt, Toggle } from '../parts';
import { goSee, Next } from './Accuracy';
import { SaveSamples } from './Truth';

const KIND_NAMES: Record<m.TruthKind, { name: string; tip: string }> = {
  sample: { name: 'Random points', tip: 'The check points that Findspot drew and you answered. Their figures hold for the whole map.' },
  places: { name: 'Your places', tip: 'The points and areas that you marked or opened, except those for training.' },
  raster: { name: 'Another map', tip: 'Every pixel, compared with the map of classes that you opened.' },
};

/** What is still missing before there is anything to compare. */
function Nothing() {
  const t = a.tested.value;
  const places = a.places.value.length;
  return (
    <>
      <h2>The confusion matrix</h2>
      <p class="note">{!t ? 'There is no map to test yet. Make one with Group or Teach, and its matrix appears here.' : a.sample.value ? 'None of your check points has an answer yet. Go to the ground truth and answer a few.' : places ? 'All your places are for training. Hold some back for the test first.' : 'There is no ground truth yet. Draw check points, mark places you know, or open a file.'}</p>
      <Button kind="main" id="back-to-truth" tip="Goes to the part where this can be done." onClick={() => a.goTo(!t ? 'map' : !a.sample.value && places ? 'split' : 'truth')}>
        {!t ? 'Choose a map' : !a.sample.value && places ? 'Go to training and testing' : 'Go to the ground truth'}
      </Button>
    </>
  );
}

export function MatrixPart() {
  const o = m.outcome.value;
  if (!o) return <Nothing />;
  const kinds = m.KINDS.filter((k) => m.has.value[k]);
  const every = o.kind === 'raster';
  const areas = o.kind === 'places' && m.testing.value.some((p) => p.shape.type !== 'Point');
  return (
    <>
      <div class="score">
        <strong id="overall">{m.sayEstimate(o.is.overall, every)}</strong>
        <span>
          {o.random ? `of the map is right, judged by ${m.sayUnits(o, m.countOf(o))}` : `of ${m.sayUnits(o, m.countOf(o))} ${m.countOf(o) === 1 ? 'is' : 'are'} right`}{' '}
          <Hint
            tip={
              every
                ? 'Overall accuracy: the share of pixels on which the two maps agree. Every pixel was compared, so there is no margin.'
                : 'Overall accuracy: how much of the map agrees with the ground. If the test were repeated with other places drawn the same way, the true value would lie within the ± about 95 times in 100.'
            }
          />
        </span>
      </div>
      {kinds.length > 1 && (
        <div class="chips" role="radiogroup" aria-label="Tested with">
          {kinds.map((k) => (
            <button type="button" key={k} role="radio" aria-checked={o.kind === k} class={o.kind === k ? 'on' : ''} data-tip={KIND_NAMES[k].tip} onClick={() => ((m.cell.value = null), m.chooseKind(k))}>
              {KIND_NAMES[k].name}
            </button>
          ))}
        </div>
      )}
      <Table o={o} />
      <Looking o={o} />
      <ul class="plain">
        {m.sayings(o).map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
      <Notices o={o} />
      {areas && (
        <div class="chips" role="radiogroup" aria-label="How areas count">
          <button type="button" role="radio" aria-checked={m.areasBy.value === 'pixels'} class={m.areasBy.value === 'pixels' ? 'on' : ''} data-tip="Large areas count for more. The margins allow for pixels of one area being alike." onClick={() => (m.areasBy.value = 'pixels')}>
            Count every pixel
          </button>
          <button type="button" role="radio" aria-checked={m.areasBy.value === 'areas'} class={m.areasBy.value === 'areas' ? 'on' : ''} data-tip="Each area counts once, by the class that the map gives to most of it. A fair choice for fields and other whole things." onClick={() => (m.areasBy.value = 'areas')}>
            Count each area once
          </button>
        </div>
      )}
      {a.nearTaught.value && <Toggle id="leave-taught" label="Leave out places that taught the map" tip="Leaves out whatever lies within two pixels of an example that Teach learned from. The map has seen the answer there." on={m.leaveTaught.value} onChange={(v) => (m.leaveTaught.value = v)} />}
      <ByClass o={o} />
      <Others o={o} />
      <Questions o={o} />
      <Next to="report" label="Next: the report" tip="Download the matrix, your samples and a text for your report." />
    </>
  );
}

const share = (v: number): string => (v === 0 ? '0' : v < 0.0005 ? '<0.1' : (v * 100).toFixed(1));

function Table({ o }: { o: m.Outcome }) {
  const { is, classes, random } = o;
  const shares = random && m.tableIn.value === 'shares';
  const every = o.kind === 'raster';
  const cells = shares ? is.shares : is.counts;
  const show = (v: number): string => (shares ? share(v) : v.toLocaleString('en-GB'));
  const now = m.cell.value;
  // Narrow columns have room for a name only on its side.
  const short = classes.length > 5 || (classes.length > 3 && classes.some((c) => c.name.length > 9));
  return (
    <section class="matrix">
      <div class="row between small">
        <span class="muted">Rows: what the map says. Columns: what the ground is.</span>
        {random && (
          <div class="segments" role="radiogroup" aria-label="What the table shows">
            <button type="button" role="radio" aria-checked={!shares} class={shares ? '' : 'on'} data-tip="How many points fall in each cell." onClick={() => (m.tableIn.value = 'counts')}>
              Points
            </button>
            <button type="button" role="radio" id="in-shares" aria-checked={shares} class={shares ? 'on' : ''} data-tip="Which share of the ground each cell stands for, in percent. Rare classes got more points than their share, and this puts that right." onClick={() => (m.tableIn.value = 'shares')}>
              % of ground
            </button>
          </div>
        )}
      </div>
      <div class="scroll">
        <table id="matrix">
          <thead>
            <tr>
              <th />
              {classes.map((c) => (
                <th scope="col" key={c.id} class={short ? 'slant' : ''}>
                  <span>
                    <i class="dot" style={{ background: c.color }} />
                    <ClassName name={c.name} />
                  </span>
                </th>
              ))}
              <th scope="col">
                Right <Hint tip="When the map says this class, how often it is right. Called user’s accuracy, or precision. What is missing to 100% are errors of commission." />
              </th>
            </tr>
          </thead>
          <tbody>
            {classes.map((c, i) => (
              <tr key={c.id}>
                <th scope="row">
                  <span>
                    <i class="dot" style={{ background: c.color }} />
                    <ClassName name={c.name} />
                  </span>
                </th>
                {classes.map((g, j) => {
                  const n = is.counts[i][j];
                  const on = now?.map === i && now.truth === j;
                  return (
                    <td key={g.id} class={i === j ? 'hit' : n ? 'miss' : 'none'}>
                      <button type="button" aria-pressed={on} aria-disabled={!n || undefined} data-tip={`${n ? m.sayUnits(o, n) : `No ${o.unit}s`}: the map says ${c.name}, and it ${i === j ? 'is' : `is really ${g.name}`}.${n ? ' Click to see where.' : ''}`} onClick={() => n && (m.cell.value = on ? null : { map: i, truth: j })}>
                        {show(cells[i][j])}
                      </button>
                    </td>
                  );
                })}
                <td class="figure">{is.users[i] ? m.sayPercent(is.users[i].value) : '–'}</td>
              </tr>
            ))}
            <tr class="foot">
              <th scope="row">
                Found <Hint tip="How much of this class on the ground the map finds. Called producer’s accuracy, or recall. What is missing to 100% are errors of omission." />
              </th>
              {classes.map((c, j) => (
                <td key={c.id} class="figure">
                  {is.producers[j] ? m.sayPercent(is.producers[j].value) : '–'}
                </td>
              ))}
              <td class="hit" data-tip="Overall accuracy.">
                {m.sayPercent(is.overall.value)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      {!every && !now && <p class="small muted">Click a number to see those places on the map.</p>}
    </section>
  );
}

/** A name that may be cut short, but never loses the number that tells it from its neighbours. */
function ClassName({ name }: { name: string }) {
  const [, stem, number] = /^(.*?)(\s\d+)?$/.exec(name)!;
  return (
    <>
      <span class="stem">{stem}</span>
      {number && <span>{number}</span>}
    </>
  );
}

/** The places of one cell, one after the other. */
function Looking({ o }: { o: m.Outcome }) {
  const now = m.cell.value;
  const key = now ? `${now.map} ${now.truth}` : '';
  const [at, setAt] = useState({ key: '', i: -1 });
  if (!now || !o.classes[now.map] || !o.classes[now.truth]) return null;
  const list = m.placesIn(o, now.map, now.truth);
  const n = o.is.counts[now.map][now.truth];
  const i = at.key === key ? at.i : -1;
  const step = (by: number): void => {
    const to = (i + by + list.length) % list.length;
    setAt({ key, i: to });
    goSee(list[to]);
  };
  const [says, is] = [o.classes[now.map].name, o.classes[now.truth].name];
  return (
    <div class="looking">
      <p>
        {now.map === now.truth ? `${says}, and rightly so` : `Called ${says}, but really ${is}`}: {m.sayUnits(o, n)}
        {list.length < n && o.unit === 'pixel' ? `, of which ${list.length === 1 ? 'one place is' : `${list.length} places are`} ringed` : ', ringed on the map'}.
      </p>
      <div class="row">
        <Button id="look-first" tip="Goes from one of these places to the next." disabled={!list.length} onClick={() => step(1)}>
          {i < 0 ? 'Look at the first' : `Next (${i + 1} of ${list.length})`}
        </Button>
        {i >= 0 && list.length > 1 && (
          <Button kind="quiet" tip="Goes back to the place before." onClick={() => step(-1)}>
            Back
          </Button>
        )}
        <Button kind="quiet" id="look-done" tip="Takes the rings off the map." onClick={() => (m.cell.value = null)}>
          Done
        </Button>
      </div>
    </div>
  );
}

function Notices({ o }: { o: m.Outcome }) {
  const list = m.notices(o);
  if (!list.length) return null;
  return (
    <div class="notices">
      <h2>Before you trust these figures</h2>
      <ul>
        {list.map((n) => (
          <li key={n.id}>
            <strong>{n.title}.</strong> {n.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ByClass({ o }: { o: m.Outcome }) {
  const { is, classes } = o;
  const every = o.kind === 'raster';
  const areas = o.random ? m.areas(o) : null;
  return (
    <More name="by-class" title="Class by class, with margins" tip="How sure the figures of each class are, and how much ground it really covers.">
      <div class="scroll">
        <table class="plan">
          <thead>
            <tr>
              <th scope="col">Class</th>
              <th scope="col">
                Right <Hint tip="User’s accuracy: when the map says it, how often it is right." />
              </th>
              <th scope="col">
                Found <Hint tip="Producer’s accuracy: how much of it the map finds." />
              </th>
              <th scope="col">
                F1 <Hint tip="Both in one figure, their harmonic mean. It is high only when both are. 1 is best." />
              </th>
            </tr>
          </thead>
          <tbody>
            {classes.map((c, i) => (
              <tr key={c.id}>
                <th scope="row">
                  <i class="dot" style={{ background: c.color }} /> {c.name}
                </th>
                <td>{m.sayEstimate(is.users[i], every)}</td>
                <td>{m.sayEstimate(is.producers[i], every)}</td>
                <td>{is.f1[i] === null ? '–' : is.f1[i].toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {areas && (
        <>
          <p>
            How much ground each class covers <Hint tip="A map with mistakes also gets areas wrong. The check points show by how much, and put it right." />
          </p>
          <table class="plan" id="areas">
            <thead>
              <tr>
                <th scope="col">Class</th>
                <th scope="col">On the map</th>
                <th scope="col">By the check points</th>
              </tr>
            </thead>
            <tbody>
              {classes.map((c, i) => (
                <tr key={c.id}>
                  <th scope="row">
                    <i class="dot" style={{ background: c.color }} /> {c.name}
                  </th>
                  <td>{sayArea(areas[i].mapped)}</td>
                  <td>
                    {sayArea(areas[i].ground)}
                    {areas[i].margin ? ` ± ${sayArea(areas[i].margin!)}` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Papers list={[{ id: 'olofsson', on: 'why areas should come from the check points and not from counting pixels' }]} />
        </>
      )}
    </More>
  );
}

function Others({ o }: { o: m.Outcome }) {
  const { is, classes } = o;
  return (
    <More name="other-measures" title="Kappa and other measures" tip="Single figures that reviewers and older papers may ask for.">
      <dl class="measures">
        <dt>
          Too much or too little <Hint tip="Quantity disagreement: the error that comes from the map having more of one class and less of another than there really is." />
        </dt>
        <dd>{m.sayPercent(is.quantity)}</dd>
        <dt>
          In the wrong place <Hint tip="Allocation disagreement: the error that is left when the amounts are right, because classes have swapped places." />
        </dt>
        <dd>{m.sayPercent(is.allocation)}</dd>
        <dt>
          Everything {classes[is.guess.index].name} <Hint tip="What a map would score that calls everything by the commonest class. A useful map does clearly better." />
        </dt>
        <dd>{m.sayPercent(is.guess.value)}</dd>
        <dt>
          Kappa <Hint tip="Accuracy after taking off what guessing in the same proportions would reach. 1 is perfect and 0 no better than guessing. Open the question about it below before you report it." />
        </dt>
        <dd id="kappa">{is.kappa.toFixed(2).replace('-', '−')}</dd>
      </dl>
      <p class="small muted">The first two add up to all the error there is.</p>
      <Papers list={[{ id: 'pontius', on: 'splitting the error into these two parts' }]} />
    </More>
  );
}

function Questions({ o }: { o: m.Outcome }) {
  return (
    <div class="prompts">
      <Prompt id="read-matrix" ask="How do I read this table?">
        <ul class="plain">
          <li>
            <strong>The diagonal is where map and ground agree.</strong> Everything beside it is a mistake.
          </li>
          <li>
            <strong>Go along a row</strong> to see what else hides in a class of the map. This matters to whoever uses the map: can I trust it where it says {o.classes[0].name}?
          </li>
          <li>
            <strong>Go down a column</strong> to see what became of a class on the ground. This matters to whoever looks for something: how much of the {o.classes[0].name} did we find?
          </li>
        </ul>
        <p>Some books and programs turn the table round, with the map in the columns. Always say which way yours goes.</p>
        <Papers list={[{ id: 'congalton', on: 'the table and its figures, explained from the start' }]} />
      </Prompt>
      <Prompt id="good-score" ask="What is a good score?">
        <p>There is no such number. The 85% that many reports aim for was a target set for one kind of land cover map in the 1970s, and it does not fit every purpose.</p>
        <ul class="plain">
          <li>
            <strong>Compare it with guessing.</strong> Where one class covers 90% of the ground, a map that calls everything by its name scores 90%.
          </li>
          <li>
            <strong>Look at the class you care about.</strong> A map can be 95% right and miss every single site.
          </li>
          <li>
            <strong>Decide which mistake costs more.</strong> In a search for sites, a false lead costs a visit, and a missed one is lost.
          </li>
        </ul>
        <Papers list={[{ id: 'foodyHarsh', on: 'why 85% is often the wrong target' }]} />
      </Prompt>
      <Prompt id="use-kappa" ask="Should I report kappa?">
        <p>Report overall, user’s and producer’s accuracy with their margins, and the matrix itself. Many specialists now advise against kappa: it corrects for a kind of guessing that nobody does, it moves with how common the classes are, and it says little that the other figures do not. Give it only if a journal or a client asks for it.</p>
        <Papers list={[{ id: 'foodyKappa', on: 'why kappa misleads' }, { id: 'pontius', on: 'what to use in its place' }, { id: 'olofsson', on: 'what to report' }]} />
      </Prompt>
      <Prompt id="improve-map" ask="How do I make the map better?">
        <ul class="plain">
          <li>
            <strong>Click the largest number off the diagonal</strong> and look at those places. They often share something, such as shadow, wet ground or a burnt edge.
          </li>
          <li>
            <strong>Give Teach more examples of that kind,</strong> from other places than your check points. A point that teaches can no longer test.
          </li>
          <li>
            <strong>Join two classes</strong> if the image cannot tell them apart and you do not need both.
          </li>
        </ul>
        <p>Then test the new map with the same random points. Do not change the map again and again until these very points are right, or they will no longer be a fair test.</p>
      </Prompt>
    </div>
  );
}

// ---------- Save ----------

export function ReportPart() {
  const o = m.outcome.value;
  const [copied, setCopied] = useState(false);
  const text = o ? m.reportText(o) : '';
  return (
    <>
      <h2>Save your assessment</h2>
      {o ? (
        <>
          <section class="stage">
            <div class="row between">
              <strong>
                For your report <Hint tip="Says how the test was made and what came out. Reviewers ask for all of this. Change it as you like after pasting it." />
              </strong>
              <Button
                id="copy-report"
                tip="Copies this text, to paste into your document."
                onClick={() => {
                  void navigator.clipboard.writeText(text).then(() => {
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 2000);
                  });
                }}
              >
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <p class="report" id="report-text">
              {text}
            </p>
          </section>
          <section class="stage">
            <strong>The matrix</strong>
            <div class="row wrap">
              <Button
                id="save-matrix"
                tip="A table for Excel or any other program: the counts, the accuracy of each class with its margin, and the shares and areas if the points were drawn at random."
                onClick={() => saveFile(`${fileStem('confusion-matrix')}.csv`, new Blob([m.matrixCsv(o)], { type: 'text/csv' }))}
              >
                <Icon name="download" /> Table (CSV)
              </Button>
            </div>
            <p class="small muted">The recipe in the Download step holds this test too, so that others can repeat it.</p>
          </section>
        </>
      ) : (
        <p class="note">The matrix and a text for your report appear here once there is a map and some ground truth to compare it with.</p>
      )}
      {a.samplesNow().length > 0 ? <SaveSamples id="report" /> : null}
      {s.hideLocation.value && <p class="small muted">You chose to hide the location. The text and the table hold no positions or file names. The files of samples do.</p>}
    </>
  );
}
