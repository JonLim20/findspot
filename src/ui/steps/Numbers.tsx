import type { AnalysisResult, Units } from '../../core/types';
import { sayDate, sayShare } from '../../core/describe';
import type { Season } from '../../core/season';
import { percentiles } from '../../core/stats';
import { showSeason } from '../../season';
import * as s from '../../state';
import type { MachineFacts } from '../../worker/jobs';
import { ToAccuracy } from '../accuracy/ToAccuracy';
import { shortBand } from '../bandNames';
import { Papers } from '../Papers';
import { Hint, More } from '../parts';
import { SpectralNumbers } from './Spectral';
import { ThresholdNumbers } from './Threshold';

const inUnits = (v: number, units: Units): string => (units === 'reflectance' ? v * 100 : v).toFixed(1).replace('-', '−');

/** The figures a specialist would ask to see before believing a result. */
export function Numbers({ r }: { r: AnalysisResult }) {
  const body = numbersFor(r);
  if (!body) return null;
  return (
    <More name="numbers" title="The numbers behind it" tip="Tables and figures for judging or reporting this result. They are saved with the recipe too.">
      {body}
    </More>
  );
}

function numbersFor(r: AnalysisResult) {
  const f = r.figures ?? {};
  switch (r.method) {
    case 'threshold':
      return <ThresholdNumbers r={r} />;
    case 'group':
      if (r.raster) return null;
      return <Centres r={r} centres={f.centres as number[][]} bands={f.bands as string[]} />;
    case 'teach':
      return <Accuracy names={f.classes as string[]} table={f.confusion as number[][]} importance={f.importance as Record<string, number>} machine={f.machine as MachineFacts | undefined} testedOn={f.tested_on as string | undefined} />;
    case 'compare':
      return (
        <dl>
          <dt>Counts as change from</dt>
          <dd>
            {(f.threshold as number).toFixed(3)} <Hint tip="Smallest difference in the index that counts, worked out from the ordinary scatter between the two dates." />
          </dd>
          <dt>Shift of the whole area</dt>
          <dd>
            {signed(f.sharedShift as number)} <Hint tip="The middle difference over the whole area, taken off before looking for change." />
          </dd>
        </dl>
      );
    case 'unusual':
    case 'material':
    case 'unmix':
      return <SpectralNumbers r={r} />;
    case 'season':
      return <Dates x={r.season!} />;
    default:
      return null;
  }
}

/** Every date behind a season, with what it was like. */
function Dates({ x }: { x: Season }) {
  const seen = percentiles(Float32Array.from(x.clear), [0.05, 0.5]);
  return (
    <>
      <dl>
        <dt>Clear dates behind a place</dt>
        <dd>
          {seen[1]} of {x.looks.length} <Hint tip={`Half of all places were clear on at least this many dates. One place in twenty has only ${seen[0]} or fewer, and the result is weaker there.`} />
        </dd>
        <dt>Cloud found by comparing dates</dt>
        <dd>
          {sayShare(x.missed)} <Hint tip="Share of all looks that were left out because they were far brighter than usual, although the satellite’s own cloud map called them clear." />
        </dd>
        <dt>Curves are smoothed over</dt>
        <dd>
          about {Math.round(x.steps.shortest)} days <Hint tip="Rises and falls shorter than this are flattened in the smooth curves. The marks that came and went are found in the dates themselves, without any smoothing." />
        </dd>
      </dl>
      <div class="scroll tall">
        <table>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">
                Clear <Hint tip="Share of the area that was not under cloud on this date." />
              </th>
              <th scope="col">
                Middle <Hint tip="The middle value of the index over the whole area." />
              </th>
              <th scope="col">
                Scatter <Hint tip="How far pixels ordinarily stray from what is expected of them on this date. A hazy or noisy date has a larger one, and counts for less." />
              </th>
            </tr>
          </thead>
          <tbody>
            {x.looks.map((l, d) => (
              <tr key={l.id} class={x.shown === 'date' && x.day === d ? 'on' : ''}>
                <th scope="row">
                  <button type="button" class="link" data-tip="Shows this date on the map." onClick={() => showSeason({ shown: 'date', day: d })}>
                    {sayDate(l.date)}
                  </button>
                </th>
                <td>{sayShare(x.values[d].reduce((n, v) => n + (v === v ? 1 : 0), 0) / x.values[d].length)}</td>
                <td>{x.typical[d][1] === x.typical[d][1] ? x.typical[d][1].toFixed(2).replace('-', '−') : '–'}</td>
                <td>{x.ordinary.scatter[d] < 1e6 ? x.ordinary.scatter[d].toFixed(3) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const signed = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(3)}`;

function Accuracy({ names, table, importance, machine, testedOn }: { testedOn?: string; names: string[]; table: number[][]; importance: Record<string, number>; machine?: MachineFacts }) {
  const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0);
  const total = sum(table.map(sum));
  const right = sum(table.map((row, i) => row[i]));
  // Cohen's kappa compares the score with what guessing in the same proportions would reach.
  const chance = sum(names.map((_, i) => sum(table[i]) * sum(table.map((row) => row[i])))) / (total * total || 1);
  const kappa = chance < 1 ? (right / total - chance) / (1 - chance) : 1;
  const top = Object.entries(importance).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const most = top[0]?.[1] || 1;
  return (
    <>
      {testedOn && <p>These figures were saved with the model. They come from the image it learned from ({testedOn}), and say nothing about this one.</p>}
      <p>
        Overall {sayShare(right / total)} right, kappa {kappa.toFixed(2)}, on {total} held-back clicks.{' '}
        <Hint tip="Kappa is 1 when every answer is right and 0 when they are no better than guessing in the same proportions." />
      </p>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">
                Your example <Hint tip="Each row is a class you taught. The columns say what the map called those examples when it had not seen them." />
              </th>
              {names.map((n) => (
                <th scope="col" key={n}>
                  {n}
                </th>
              ))}
              <th scope="col">
                Found <Hint tip="Share of this class’s examples that the map got right. Also called producer’s accuracy, or recall." />
              </th>
            </tr>
          </thead>
          <tbody>
            {table.map((row, i) => (
              <tr key={names[i]}>
                <th scope="row">{names[i]}</th>
                {row.map((n, j) => (
                  <td key={j} class={i === j ? 'hit' : n ? 'miss' : 'none'}>
                    {n}
                  </td>
                ))}
                <td>{sum(row) ? sayShare(row[i] / sum(row)) : '–'}</td>
              </tr>
            ))}
            <tr>
              <th scope="row">
                Right when named <Hint tip="When the map says this class, how often it is right. Also called user’s accuracy, or precision." />
              </th>
              {names.map((n, j) => {
                const called = sum(table.map((row) => row[j]));
                return <td key={n}>{called ? sayShare(table[j][j] / called) : '–'}</td>;
              })}
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      <p class="small">
        {testedOn ? 'For figures about this map,' : 'You chose these places yourself, so the map may do worse elsewhere.'} <ToAccuracy /> tests it at places drawn at random, and gives each figure its margin.
      </p>
      <p>
        What it relied on <Hint tip="How much each band or index helped to tell your classes apart. Bands that carry the same information share the credit." />
      </p>
      <ul class="weights">
        {top.map(([name, v]) => (
          <li key={name}>
            <span>{name}</span>
            <i style={{ width: `${Math.max(1, (v / most) * 100)}%` }} />
            <b>{sayShare(v)}</b>
          </li>
        ))}
      </ul>
      {machine && (
        <dl>
          <dt>C</dt>
          <dd>
            {Number(machine.cost.toPrecision(2)).toLocaleString('en-GB')} <Hint tip="How strictly the borders follow your examples." />
          </dd>
          <dt>Gamma</dt>
          <dd>
            {Number(machine.gamma.toPrecision(3))} <Hint tip="How near a pixel must be to an example to be pulled by it, with bands and indices on a common scale." />
          </dd>
          <dt>Support vectors</dt>
          <dd>
            {machine.vectors.toLocaleString('en-GB')} <Hint tip="Example pixels that hold the borders in place. When nearly all of them do, the classes overlap a lot." />
          </dd>
        </dl>
      )}
      <Papers list={[{ id: 'foodyKappa', on: 'why kappa misleads' }, machine ? { id: 'guyon', on: 'judging what it relied on' } : { id: 'strobl', on: 'why what it relied on is only a hint' }]} />
    </>
  );
}

function Centres({ r, centres, bands }: { r: AnalysisResult; centres: number[][]; bands: string[] }) {
  const units = s.scene.value!.units;
  const joined = r.settings.joined;
  return (
    <>
      <p>
        The average of each group{units === 'reflectance' ? ', in percent reflectance' : ''}. <Hint tip="Two groups with nearly the same row are probably one kind of ground. Rows are the averages the method found, before any groups were joined." />
      </p>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Group</th>
              {bands.map((b) => (
                <th scope="col" key={b}>
                  {shortBand(b)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.classes!.map((c) => (
              <tr key={c.value}>
                <th scope="row">
                  <span class="dot" style={{ background: c.color }} /> <span class="visually-hidden">{c.name}</span>
                </th>
                {centres[c.value - 1].map((v, i) => (
                  <td key={i}>{inUnits(v, units)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {joined && <p class="small muted">Joined: {String(joined)}.</p>}
    </>
  );
}
