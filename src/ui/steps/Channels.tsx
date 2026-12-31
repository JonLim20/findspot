import { bandOf, measureById } from '../../core/measures';
import type { Band, BandKey } from '../../core/types';
import { lower, PAIRS, type View } from '../../core/views';
import * as s from '../../state';
import { bandNote, shortBand } from '../bandNames';
import { Papers } from '../Papers';
import { Hint, Prompt } from '../parts';

/** Which band a picture shows in red, in green and in blue, and which bands an index is worked out from. */

const LIGHTS = [
  { name: 'Red', colour: '#ff0000', line: '#e2453d', more: 'redder' },
  { name: 'Green', colour: '#00ff00', line: '#2fa352', more: 'greener' },
  { name: 'Blue', colour: '#0000ff', line: '#3a6fe0', more: 'bluer' },
];

/** From short to long waves, each in its own colour, or in grey where our eyes see nothing. */
const SPECTRUM: Partial<Record<BandKey, string>> = {
  coastal: '#6a62d2', blue: '#3f7be0', greenI: '#3fae8c', green: '#4aa84e', yellow: '#e0bd3c', red: '#d94a40',
  rededge: '#8b7f80', rededge2: '#87817f', rededge3: '#828586', nir: '#7d898c', nirNarrow: '#7d898c', nir2: '#7d898c', swir1: '#667478', swir2: '#525f63', heat: '#a8705a',
};
const ORDER = Object.keys(SPECTRUM);
const SEEN = ORDER.indexOf('red');
/** More than this many cannot be told apart in the width of the panel. */
const MOST = 10;

export function Channels({ view }: { view: View }) {
  const scene = s.scene.value!;
  const m = view.measure ? measureById(view.measure) : null;
  const used = m ? m.needs : view.bands;
  if (!m && used.length !== 3) return null;
  const place = (b: Band): number => (ORDER.includes(b.key) ? ORDER.indexOf(b.key) : ORDER.length);
  const all = [...scene.bands, ...(scene.more ?? []).filter((b) => used.includes(b.key))].filter((b) => b.key !== 'shade').sort((a, b) => place(a) - place(b));
  const row = all.length > MOST ? all.filter((b) => used.includes(b.key)) : all;
  const label = (k: BandKey): string => bandOf(scene, k)!.label;
  const from = (k: BandKey): number => ((row.findIndex((b) => b.key === k) + 0.5) / row.length) * 100;
  const known = scene.kind === 'optical' && row.every((b) => ORDER.includes(b.key));
  const seen = known ? row.filter((b) => ORDER.indexOf(b.key) <= SEEN).length : 0;
  const strong = scene.kind === 'radar' ? 'The stronger the echo' : 'The more of it the ground reflects';
  return (
    <figure class="channels" aria-label={m ? `${m.name} is worked out from ${used.map((k) => lower(label(k))).join(', ')}` : LIGHTS.map((l, i) => `${l.name} shows ${lower(label(used[i]))}`).join(', ')}>
      <div class="spectrum" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${row.length}, 1fr)` }}>
        {seen > 0 && <span class="kind" style={{ gridColumn: `1 / ${seen + 1}` }}>Light we see</span>}
        {seen > 0 && seen < row.length && <span class="kind" style={{ gridColumn: `${seen + 1} / -1` }}>{row.length - seen > 2 ? 'Light we cannot see' : 'Unseen'}</span>}
        {row.map((b) => (
          <span key={b.key} class={`band ${used.includes(b.key) ? '' : 'idle'}`} data-tip={`${b.label}. ${used.includes(b.key) ? 'This view uses it.' : 'This view leaves it out.'}`}>
            <i style={{ background: SPECTRUM[b.key] ?? '#667478' }} />
            {shortBand(b.key)}
          </span>
        ))}
      </div>
      <svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">
        {used.map((k, i) => {
          const to = m ? 50 : ((i + 0.5) / 3) * 100;
          return <path key={i} d={`M${from(k)} 0C${from(k)} 14 ${to} 10 ${to} 24`} stroke={m ? 'var(--accent)' : LIGHTS[i].line} />;
        })}
      </svg>
      {m ? (
        <div class="one-score">
          <span>
            One score for each pixel <Hint tip="These bands are worked into a single number for each pixel, so there is no red, green or blue to share out. The colours below run from low to high." />
          </span>
          <span class="formula">{m.formula}</span>
        </div>
      ) : (
        <div class="lights">
          {LIGHTS.map((l, i) => (
            <span key={l.name} data-tip={`The ${l.name.toLowerCase()} channel shows ${lower(label(used[i]))}. ${strong}, the ${l.more} the place. Where all three are strong it looks white, and where all are weak it looks black.`}>
              <span>
                <i class="dot-key" style={{ background: l.colour }} /> {l.name} channel
              </span>
              <strong>{label(used[i])}</strong>
            </span>
          ))}
        </div>
      )}
    </figure>
  );
}

/** The bands that light up the red, the green and the blue of the screen. Null where a view shows one value for each place. */
function fills(view: View | null): (BandKey | null)[] | null {
  if (!view || view.measure || view.looks || view.bands.length < 2) return null;
  if (!view.pair) return view.bands;
  const { colours } = PAIRS[view.pair];
  return LIGHTS.map((_, c) => view.bands.find((_, i) => colours[i].slice(1 + c * 2, 3 + c * 2) === 'ff') ?? null);
}

/** What a channel is, why there are three, and what each of them shows at the moment. */
export function WhatIsAChannel({ view }: { view: View | null }) {
  const scene = s.scene.value!;
  const bands = scene.bands.filter((b) => b.key !== 'shade').length;
  const now = fills(view);
  return (
    <Prompt id="what-channel" ask="What is a channel, and why are there three?">
      <p>
        A channel is one of the three lights in every dot of your screen: red, green or blue. A band is what was measured, and a channel is where the screen shows it.
      </p>
      <p>There are three because our eyes have three kinds of cells for seeing colour. By mixing three lights, a screen can make almost every colour that we can see.</p>
      <div class="three-lights">
        <svg viewBox="0 0 120 112" role="img" aria-label="Three lights that overlap. Red and green make yellow, green and blue make cyan, red and blue make magenta, and all three make white.">
          <rect width="120" height="112" rx="10" fill="#10201f" />
          {[[60, 40], [41, 72], [79, 72]].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r="32" fill={LIGHTS[i].colour} />
          ))}
        </svg>
        <div>
          {now ? (
            <>
              <strong>In this view</strong>
              <ul>
                {LIGHTS.map((l, i) => (
                  <li key={l.name}>
                    <i class="dot-key" style={{ background: l.colour }} /> {l.name} shows {now[i] ? lower(scene.bands.find((b) => b.key === now[i])!.label) : 'nothing'}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>The view you have open gives each place a single value. It needs no channels, because its colours come from one scale.</p>
          )}
        </div>
      </div>
      <p>Where red and green are both strong you see yellow. Where all three are strong you see white, and where all are weak, black.</p>
      <p>
        So a colour picture holds three bands at most. {bands > 3 && `This image has ${bands}, and each view is a choice of which to show. `}The methods in Analyse are not limited to three.
      </p>
      <Papers list={[{ id: 'horning', on: 'pixels, bands and channels explained for beginners' }, { id: 'kalloniatis', on: 'how our eyes see colour' }]} />
    </Prompt>
  );
}

/** The same in a few letters, for the list of views. Ends with nothing where a view is not made of three bands. */
export function ChannelNote({ view }: { view: View }) {
  // Most technical names are the bands themselves, which stand here already.
  const name = view.technical.includes(',') ? null : view.technical;
  if (view.bands.length !== 3) return <>{view.technical}</>;
  return (
    <>
      {name && <span>{name}</span>}
      <span class="channel-note" aria-label={LIGHTS.map((l, i) => `${l.name.toLowerCase()} is ${bandNote(view.bands[i])}`).join(', ')}>
        {LIGHTS.map((l, i) => (
          <span key={l.name}>
            <i class="dot-key" style={{ background: l.colour }} /> {bandNote(view.bands[i])}
          </span>
        ))}
      </span>
    </>
  );
}
