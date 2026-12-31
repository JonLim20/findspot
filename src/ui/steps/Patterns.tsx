import { batch } from '@preact/signals';
import { useState } from 'preact/hooks';
import { showComponent } from '../../actions';
import { list, sayShare } from '../../core/describe';
import { readFormula } from '../../core/formula';
import { formulaOf, ownId } from '../../core/indices';
import { clearOnes, finely, readPattern } from '../../core/patterns';
import { componentName, componentText } from '../../core/recipe';
import type { PcaTable } from '../../core/types';
import { lower } from '../../core/views';
import { followed, seasonMeasure } from '../../season';
import * as s from '../../state';
import { shortBand } from '../bandNames';
import { shortWhen } from '../MapBar';
import { Papers } from '../Papers';
import { Button, Hint, More, Prompt } from '../parts';
import { openMethod } from './MethodHelp';

/** The components of a principal component analysis, to look at one at a time, and the table behind them. */

const bandOf = (key: string) => s.scene.value!.bands.find((b) => b.key === key)!;

/** One bar per component, as tall as its share. Clicking a bar puts that component on the map by itself. */
export function Components({ p }: { p: PcaTable }) {
  const n = p.explained.length;
  const clear = clearOnes(p.pattern);
  const { shown } = p;
  const reading = shown === 'mix' ? null : readPattern(p.loadings[shown - 1], p.bands.map(bandOf));
  return (
    <section class="components">
      <h2>{shown === 'mix' ? `The first ${n > 2 ? 'three' : 'two'} in colour` : shown === 1 ? 'Look at the strongest by itself first' : `Component ${shown} by itself`}</h2>
      <p>{advice(p, clear, readPattern(p.loadings[0], p.bands.map(bandOf)).overall === true)}</p>
      <div class="bars" role="radiogroup" aria-label="Component on the map" style={{ gridTemplateColumns: `repeat(${Math.min(n, 9)}, 1fr)` }}>
        {p.explained.map((e, i) => (
          <button
            type="button"
            key={i}
            id={`component-${i + 1}`}
            role="radio"
            aria-checked={shown === i + 1}
            class={`${shown === i + 1 ? 'on' : ''} ${clear.includes(i + 1) ? 'strong' : ''}`}
            data-tip={`Shows component ${i + 1} by itself. It holds ${finely(e)} of all the differences in the image${i === 0 ? ', more than any other. Start here.' : clear.includes(i + 1) ? '. It shows more pattern than grain, so look at it by itself too.' : '. It is mostly grain, though a faint feature can still sit in it.'}`}
            onClick={() => showComponent(i + 1)}
          >
            <span class="bar-space">
              <i style={{ height: `${Math.max(3, (e / p.explained[0]) * 100)}%` }} />
            </span>
            <strong>{i + 1}</strong>
            <span class="share">{finely(e)}</span>
          </button>
        ))}
      </div>
      <p class="row between small muted">
        <span class="key strong-key">
          More pattern than grain <Hint tip="On the ground, places close together look alike. Grain jumps from pixel to pixel. A component can hold very little and still be a clear picture, so go by the colour of the bars and not only by their height." />
        </span>
        {n > 1 && (
          <button type="button" id="component-mix" class={`btn small ${shown === 'mix' ? 'on' : ''}`} aria-pressed={shown === 'mix'} data-tip="Shows the first three components together, as red, green and blue. Good for an overview once you have seen them one by one." onClick={() => showComponent(shown === 'mix' ? 1 : 'mix')}>
            {n > 2 ? 'First three in colour' : 'Both in colour'}
          </button>
        )}
      </p>
      <p class="explain">
        {reading ? (
          <>
            <strong>Component {shown}.</strong> {reading.about} {reading.often}
          </>
        ) : (
          'Similar colours mean similar ground. Look for edges, lines and shapes. The colours have no fixed meaning, and a faint pattern is easier to see in one component by itself.'
        )}
      </p>
      {shown !== 'mix' && <OtherDates p={p} component={shown} />}
    </section>
  );
}

/** Turns the component on the map into a formula of the user's own, which works on other dates as well. */
function OtherDates({ p, component }: { p: PcaTable; component: number }) {
  const f = readFormula(componentText(p, component));
  const kept = s.keptIndices.value.find((k) => formulaOf(k) === f.text);
  const id = kept ?? ownId(componentName(component, shortWhen(s.scene.value!)), f);
  const inSeason = f.bands.every((k) => followed.value.bands.some((b) => b.key === k));
  const look = (): void =>
    batch(() => {
      s.viewId.value = id;
      s.openPrompt.value = null;
      s.step.value = 'look';
    });
  return (
    <>
      {kept ? (
        <p class="small" id="component-kept" role="status">
          <strong>{id.slice(0, id.indexOf(' = '))}</strong> is among your views now.{' '}
          <button type="button" class="link" data-tip="Opens it in Look, where you can change its colours." onClick={look}>
            See it in Look
          </button>
          ,{' '}
          <button type="button" class="link" data-tip="Opens Compare with this formula chosen. You then pick a second date, and nothing runs until you say so." onClick={() => ((s.compareMeasure.value = id), openMethod('compare'))}>
            compare it with another date
          </button>
          {inSeason && (
            <>
              {' '}
              or{' '}
              <button type="button" class="link" data-tip="Opens Seasonal change with this formula chosen. Nothing runs until you say so." onClick={() => ((seasonMeasure.value = id), openMethod('season'))}>
                follow it through a season
              </button>
            </>
          )}
          .
        </p>
      ) : (
        <p>
          <Button id="component-view" tip="Writes this component as a formula and adds it to your own views. Look, Highlight, Compare and Seasonal change can then use it, on this image and on others." onClick={() => (s.keptIndices.value = [...s.keptIndices.value, id])}>
            Use component {component} on other dates
          </Button>
        </p>
      )}
      <Prompt id="component-elsewhere" ask="How can a component work on another date?">
        <p>A component is a sum of the bands, each counted by a fixed amount. This is component {component} as a formula:</p>
        <p class="formula">{f.pretty}</p>
        <p>It gives every pixel the value that you see on the map now. The amounts look unlike those in the table, because the table puts all bands on one scale first. A band that hardly varies needs a large amount to count at all. The last number makes the average place in this image 0.</p>
        <p>Used on another date, the formula stays as it is. Any difference between the two dates then comes from the light and not from the way of measuring.</p>
        <p>
          <strong>That is not the same as a new PCA.</strong> On another date PCA works out new amounts, which suit that image. Component {component} may then show something else, so two PCAs cannot be compared pixel by pixel.
        </p>
        <p>
          <strong>Keep to images of the same kind.</strong> The amounts suit this satellite, this ground and this season. Haze and shade count too, because the formula is a sum and not a ratio. Check it on a place that has not changed.
        </p>
        <Papers list={[{ id: 'agapiou', on: 'components turned into fixed formulas for crop marks, plants and soil' }, { id: 'asi-TMTCbrightness', on: 'fixed amounts of the Landsat bands, used in the same way on any date' }]} />
      </Prompt>
    </>
  );
}

/** What to look at next, in the light of what is on the map. */
function advice({ shown, explained }: PcaTable, clear: number[], brightness: boolean): string {
  const share = (c: number): string => finely(explained[c - 1]);
  if (shown === 'mix') return `The first ones are on the map together. If you have not done so yet, look at the strongest by itself. It holds ${share(1)} of all the differences in this image.`;
  if (shown === 1) {
    const next = clear.slice(1);
    const run = next.length > 2 && next.at(-1)! - next[0] === next.length - 1;
    const which = next.length === 1 ? `component ${next[0]}, which is a clear picture too` : `components ${run ? `${next[0]} to ${next.at(-1)}` : list(next.map(String))}, which are clear pictures too`;
    const others = next.length ? (brightness ? ` Look at ${which}.` : ` Then do the same with ${which}.`) : explained.length > 2 ? ' The others are mostly grain, but a faint feature can still sit in one of them.' : explained.length > 1 ? ' The other one is mostly grain, but a faint feature can still sit in it.' : '';
    const plain = brightness ? `It mostly shows how bright each place is, so it may look much like the picture you know. That is normal.${explained.length > 1 ? ' New things tend to show from component 2 on.' : ''}` : 'Look for shapes and edges that you had not seen before.';
    return `Component 1 holds ${share(1)} of all the differences in this image, and it is on the map now. ${plain}${others}`;
  }
  if (clear.includes(shown)) return `Component ${shown} is on the map now. It holds ${share(shown)}, and it shows more pattern than grain. Look for what was not in the one before.`;
  return `Component ${shown} is on the map now. It holds ${share(shown)} and is mostly grain. Still, a feature that shows in just one or two bands can sit here.`;
}

/** Columns that fit beside the band names. */
const FIT = 5;

/** The table of results, with a letter on each kind of number and a note that explains it in the numbers of this very image. */
export function PatternTable({ p }: { p: PcaTable }) {
  const [all, setAll] = useState(false);
  const n = p.explained.length;
  const wide = n > FIT + 1;
  const columns = Array.from({ length: wide && !all ? FIT : n }, (_, i) => i);
  const sums = p.explained.map((_, i) => p.explained.slice(0, i + 1).reduce((a, b) => a + b, 0));
  return (
    <section class="pattern-table">
      <h2>The table of results</h2>
      <p class="small">Each column is one component. Click its number to see it on the map.</p>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Component</th>
              {columns.map((c) => (
                <th scope="col" key={c} class={p.shown === c + 1 ? 'on' : ''}>
                  <button type="button" aria-pressed={p.shown === c + 1} data-tip={`Shows component ${c + 1} by itself.`} onClick={() => showComponent(c + 1)}>
                    {c + 1}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">
                <Mark is="A" /> Holds
              </th>
              {columns.map((c) => (
                <td key={c} class={p.shown === c + 1 ? 'on' : ''}>
                  <b>{finely(p.explained[c])}</b>
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">
                <Mark is="B" /> So far
              </th>
              {columns.map((c) => (
                <td key={c} class={p.shown === c + 1 ? 'on' : ''}>
                  {sums[c] > 0.9995 ? '100%' : finely(sums[c])}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">
                <Mark is="C" /> Pattern
              </th>
              {columns.map((c) => (
                <td key={c} class={p.shown === c + 1 ? 'on' : ''}>
                  {Math.round(p.pattern[c] * 100)}%
                </td>
              ))}
            </tr>
            <tr class="between-rows">
              <th scope="rowgroup" colSpan={columns.length + 1}>
                <Mark is="D" /> <Mark is="E" /> How much of each band goes in
              </th>
            </tr>
            {p.bands.map((b, j) => (
              <tr key={b}>
                <th scope="row" data-tip={bandOf(b).label}>
                  {shortName(b)}
                </th>
                {columns.map((c) => {
                  const v = p.loadings[c][j];
                  return (
                    <td key={c} class={`${p.shown === c + 1 ? 'on' : ''} loading`} style={{ background: tint(v) }}>
                      {signed(v)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {wide && (
        <button type="button" class="link small" data-tip="The weaker components stand further to the right." onClick={() => setAll(!all)}>
          {all ? `Show only the first ${FIT}` : `Show all ${n} components`}
        </button>
      )}
      <More name="read-table" open title="What the numbers mean" tip="What each part of the table says, with examples from your own image. If you close it, it stays closed.">
        <Notes p={p} sums={sums} />
        <Papers list={[{ id: 'green', on: 'why a component that holds little can still be a clear picture' }, { id: 'cerra', on: 'crop marks that showed in the first component, and again in the fourth' }, { id: 'agapiou', on: 'the first three turned into axes for crop marks, plants and soil' }]} />
      </More>
    </section>
  );
}

const Mark = ({ is }: { is: string }) => <b class="letter">{is}</b>;

/** Short names only where the full one would push the numbers off the panel. */
const shortName = (key: string): string => {
  const { label } = bandOf(key);
  return label.length > 13 ? (label.startsWith('Shortwave infrared') ? label.replace('Shortwave infrared', 'SWIR') : shortBand(key)) : label;
};

const signed = (v: number): string => (Math.abs(v) < 0.005 ? '0.00' : v.toFixed(2).replace('-', '−'));

/** Green-blue for plus and orange for minus, the deeper the further from 0. The sign says the same without colour. */
const tint = (v: number): string => `rgb(${v > 0 ? '11 118 125' : '194 87 12'} / ${Math.min(0.5, Math.abs(v) * 0.6).toFixed(2)})`;

function Notes({ p, sums }: { p: PcaTable; sums: number[] }) {
  const n = p.explained.length;
  const label = (j: number): string => lower(bandOf(p.bands[j]).label);
  // The component on the map makes the best example. For the signs it has to have both of them.
  const here = p.shown === 'mix' ? 0 : p.shown - 1;
  const clear = (c: number): boolean => Math.max(...p.loadings[c]) > 0.15 && Math.min(...p.loadings[c]) < -0.15;
  const mixed = clear(here) ? here : p.loadings.findIndex((_, c) => clear(c));
  const strongest = (c: number): number => p.loadings[c].reduce((best, v, j, w) => (Math.abs(v) > Math.abs(w[best]) ? j : best), 0);
  const most = strongest(here);
  const enough = Math.max(1, sums.findIndex((x) => x >= 0.9) + 1);
  // The best example of a small share that is a clear picture.
  const small = p.pattern.findIndex((x, c) => c > 0 && x >= 0.5 && p.explained[c] < 1 / n);
  const ends = mixed < 0 ? null : [p.loadings[mixed].indexOf(Math.max(...p.loadings[mixed])), p.loadings[mixed].indexOf(Math.min(...p.loadings[mixed]))];
  return (
    <ul class="notes">
      <li>
        <Mark is="A" />
        <p>
          <strong>Holds</strong> is the share of all the differences between places in your image. Component 1 holds {finely(p.explained[0])}, so that one picture shows {finely(p.explained[0])} of everything that varies. The strongest always comes first. <span class="muted">Also called explained variance.</span>
        </p>
      </li>
      {n > 1 && (
        <li>
          <Mark is="B" />
          <p>
            <strong>So far</strong> adds the shares up. {enough === 1 ? `The first alone already holds ${sayShare(sums[0])}` : `The first ${enough} together hold ${sayShare(sums[enough - 1])}`}
            {enough < n ? `, and the other ${n - enough === 1 ? 'one holds' : `${n - enough} share`} what is left.` : '.'}
          </p>
        </li>
      )}
      <li>
        <Mark is="C" />
        <p>
          <strong>Pattern</strong> says how much of the picture is pattern on the ground and not grain. {small < 0 ? `Component 1 is ${sayShare(p.pattern[0])} pattern.` : `Component ${small + 1} holds only ${finely(p.explained[small])}, yet it is ${sayShare(p.pattern[small])} pattern, so a small share need not mean a poor picture.`} It compares pixels two apart, which look alike where there is a pattern. <span class="muted">Also called spatial autocorrelation.</span>
        </p>
      </li>
      <li>
        <Mark is="D" />
        <p>
          <strong>The size of a band’s number</strong> says how much of that band goes into the component. Near 0 it hardly counts. The further from 0, the more it counts, and the deeper the colour. In component {here + 1}, {label(most)} counts most, with {signed(p.loadings[here][most])}. <span class="muted">Also called loadings, or eigenvectors.</span>
        </p>
      </li>
      <li>
        <Mark is="E" />
        <p>
          <strong>Plus and minus</strong> pull against each other. {ends ? `Component ${mixed + 1} is bright where ${label(ends[0])} is high and ${label(ends[1])} is low, and dark where it is the other way round.` : 'Here all the bands pull the same way, so bright means high in every band.'} Only the contrast matters. Bright and dark could change places, and it would say the same.
        </p>
      </li>
    </ul>
  );
}
