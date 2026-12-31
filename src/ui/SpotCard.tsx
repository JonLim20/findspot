import { signal } from '@preact/signals';
import { useLayoutEffect, useState } from 'preact/hooks';
import { inText } from '../core/describe';
import { bestApart, countFor, shortName, type Best } from '../core/library';
import { compareReadings, readingsOf } from '../core/separate';
import * as s from '../state';
import { shortBand } from './bandNames';
import { docked, layersShown, NARROW } from './dock';
import { openLibrary } from './Library';
import { LETTERS, onMap, SPOT_COLOURS } from './MapView';
import { Papers } from './Papers';
import { Button, Hint, More, Prompt } from './parts';
import { hasValue, valueAt, viewLabel, viewsInSight } from './viewValue';

const WHAT = {
  optical: { one: 'This spot reflects', many: 'These spots reflect', tip: 'Each line is one spot, and each point is one band. Plants are low in red and high in near-infrared. Water is low everywhere. Bare soil climbs steadily.' },
  radar: { one: 'This spot echoes', many: 'These spots echo', tip: 'Echo strength in decibels. Calm water is around −20 or lower, and buildings are close to 0.' },
  elevation: { one: 'The ground here', many: 'The ground here', tip: 'Height and local relief are in metres. Steepness is in degrees.' },
};

/** Whether the card shows only its first line. It stays that way for the next spots. */
const folded = signal(false);

/** The width of the card. */
const CARD = 364;
const H = 132;
const LEFT = 34;
const TOP = 8;
const BASE = H - 20;

/** What the clicked places reflect, side by side. It floats on the map, next to the places themselves. */
export function SpotCard() {
  const spots = s.spotReadings.value;
  const scene = s.scene.value;
  const [aside, setAside] = useState(false);
  // The card must not lie on the very places it is about. It moves only when a spot is added, and not while the map is dragged.
  useLayoutEffect(() => {
    const at = spots.map((x) => onMap(x.at)).filter((p) => p !== null);
    const left = document.querySelector('.panel')?.getBoundingClientRect().right ?? 0;
    /** How many places would lie under the card, which is about 440 pixels high. */
    const covered = (from: number, to: number, foot: number): number => at.filter((p) => p.x > from && p.x < to && p.y > window.innerHeight - foot - 440 && p.y < window.innerHeight - foot).length;
    const right = window.innerWidth - 80;
    const roomy = right - left > 2 * CARD + 40 && !layersShown.value;
    setAside(roomy && covered(left, left + CARD + 24, 20) > covered(right - CARD, right, 144));
  }, [spots]);
  if (!scene || !spots.length || s.step.value !== 'look') return null;
  const what = WHAT[scene.kind];
  const chart = (scene.units === 'reflectance' || scene.units === 'raw') && spots[0].values.length > 2;
  const show = (v: number): string => (scene.units === 'reflectance' ? `${Math.round(v * 100)}%` : v.toFixed(scene.units === 'raw' ? 0 : 1)).replace('-', '−');
  const names = spots.map((_, i) => LETTERS[i]);
  /** The view on the map, where it shows one value for each pixel. */
  const now = s.faces.value && viewsInSight(s.faces.value.left).find(hasValue);
  const onScreen = now && (
    <p class="small on-screen" id="spot-view">
      {viewLabel(now)}:{' '}
      {spots.map((x, i) => (
        <span key={x.id}>
          <b style={{ color: SPOT_COLOURS[i] }}>{LETTERS[i]}</b> {valueAt(scene, now, x.at) ?? 'no data'}
        </span>
      ))}
    </p>
  );
  const table = (
    <table>
      <thead>
        <tr>
          <th scope="col">Band</th>
          {names.map((n) => (
            <th scope="col" key={n}>
              {n}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {spots[0].values.map((v, i) => (
          <tr key={v.key}>
            <th scope="row">{v.label}</th>
            {spots.map((x) => (
              <td key={x.id}>{show(x.values[i].value)}</td>
            ))}
          </tr>
        ))}
        {(['Latitude', 'Longitude'] as const).map((name, k) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            {spots.map((x) => (
              <td key={x.id}>{x.at[1 - k].toFixed(4).replace('-', '−')}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <section class={`spot-card ${aside ? 'aside' : ''}`} aria-label="Spots you clicked">
      <div class="row between">
        <strong>
          {spots.length > 1 ? what.many : what.one} <Hint tip={what.tip} />
        </strong>
        <span class="row">
          <Button kind="quiet" id="fold-spots" pressed={folded.value} tip={folded.value ? 'Shows the chart and the figures again.' : 'Folds this card up, so that Layers above it has more room. The spots stay on the map.'} onClick={() => (folded.value = !folded.value)}>
            {folded.value ? 'Open' : 'Fold'}
          </Button>
          <Button kind="quiet" tip="Take the spots off the map." onClick={() => (s.spotReadings.value = [])}>
            Clear
          </Button>
        </span>
      </div>
      {folded.value ? (
        onScreen
      ) : (
        <>
          <ul class="spot-keys">
            {spots.map((x, i) => (
              <li key={x.id}>
                <button type="button" data-tip={`Spot ${LETTERS[i]}, at ${x.at[1].toFixed(5)}, ${x.at[0].toFixed(5)}. Click to take it away.`} onClick={() => (s.spotReadings.value = spots.filter((y) => y.id !== x.id))}>
                  <i style={{ background: SPOT_COLOURS[i] }}>{LETTERS[i]}</i> ×
                </button>
              </li>
            ))}
            {spots.length === 1 && <li class="small muted">Click a second spot to compare</li>}
          </ul>
          {onScreen}
          {chart ? <Profile show={show} /> : <div class="scroll">{table}</div>}
          {spots.some((x) => x.looks !== undefined) && <p class="small muted">{sayLooks(spots)}</p>}
          {spots.length > 1 && <Verdict />}
          {chart && (
            <More name="spot-figures" title="The figures" tip="The same readings as a table.">
              <div class="scroll">{table}</div>
            </More>
          )}
          {scene.kind === 'optical' && scene.units === 'reflectance' && (
            <Prompt id="read-spot" ask="How do I read these lines?">
              <ul class="plain">
                <li>Low in red, then a steep jump to near-infrared (NIR): living plants. The bigger the jump, the denser they are.</li>
                <li>Low everywhere, and lowest in infrared: water, or deep shadow.</li>
                <li>Climbing steadily from blue to shortwave infrared (SW): bare, dry soil.</li>
                <li>High everywhere: cloud, pale sand or a bright roof.</li>
              </ul>
              <p>Click your feature, then the ordinary ground just beside it. One pixel can mislead, so try the pair again a little further along before you trust the answer.</p>
              <Papers list={[{ id: 'kokaly', on: 'measured lines of plants, soils, rocks and building materials' }]} />
            </Prompt>
          )}
        </>
      )}
    </section>
  );
}

function sayLooks(spots: s.SpotReading[]): string {
  if (spots.length === 1) return `Worked out from ${spots[0].looks} clear date${spots[0].looks === 1 ? '' : 's'}.`;
  return `Clear dates behind each: ${spots.map((x, i) => `${LETTERS[i]} ${x.looks}`).join(', ')}.`;
}

/** Reflectance across the bands, one line for each spot. */
function Profile({ show }: { show: (v: number) => string }) {
  const spots = s.spotReadings.value;
  // Drawn for the width it has, so that its letters keep their size.
  const W = docked.value ? NARROW : 332;
  const n = spots[0].values.length;
  const top = nice(Math.max(...spots.flatMap((x) => x.values.map((v) => v.value)), 1e-6));
  const x = (i: number): number => LEFT + 10 + (i / (n - 1)) * (W - LEFT - 34);
  const y = (v: number): number => BASE - (Math.max(0, v) / top) * (BASE - TOP);
  return (
    <svg class="profile" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Chart of the readings. The same figures are in the table below.">
      {[0, top / 2, top].map((v) => (
        <g key={v}>
          <line x1={LEFT} x2={W - 4} y1={y(v)} y2={y(v)} class="grid" />
          <text x={LEFT - 6} y={y(v) + 3.5} text-anchor="end">
            {show(v)}
          </text>
        </g>
      ))}
      {spots[0].values.map((v, i) => (
        <text key={v.key} x={x(i)} y={H - 5} text-anchor="middle">
          {shortBand(v.key)}
        </text>
      ))}
      {spots.map((spot, k) => (
        <g key={spot.id}>
          <polyline points={spot.values.map((v, i) => `${x(i)},${y(v.value)}`).join(' ')} fill="none" stroke={SPOT_COLOURS[k]} stroke-width="2" stroke-linejoin="round" />
          {spot.values.map((v, i) => (
            <circle key={v.key} cx={x(i)} cy={y(v.value)} r="4" fill={SPOT_COLOURS[k]} stroke="#fff" stroke-width="2" />
          ))}
          <text x={x(n - 1) + 9} y={endAt(spots, k, (v) => y(v)) + 4} class="end">
            {LETTERS[k]}
          </text>
        </g>
      ))}
      {spots[0].values.map((v, i) => (
        <rect key={v.key} x={x(i) - (W - LEFT) / n / 2} y={0} width={(W - LEFT) / n} height={H} fill="transparent" data-tip={`${v.label}: ${spots.map((z, k) => `${LETTERS[k]} ${show(z.values[i].value)}`).join(', ')}`} />
      ))}
    </svg>
  );
}

/** Keeps the letters at the ends of the lines from lying on top of each other. */
function endAt(spots: s.SpotReading[], k: number, y: (v: number) => number): number {
  const ends = spots.map((x, i) => ({ i, y: y(x.values.at(-1)!.value) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 12);
  const over = Math.max(0, ends.at(-1)!.y - BASE);
  return ends.find((e) => e.i === k)!.y - over;
}

/** The next round number above a value. */
function nice(v: number): number {
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 3, 4, 6, 8, 10].find((m) => m * p >= v) ?? 10) * p;
}

/** Which band and which index tell the last two spots apart, which is how a specialist chooses what to highlight. */
function Verdict() {
  const scene = s.scene.value!;
  // Bands that were read later bring more indices to choose from.
  void s.moreRead.value;
  const spots = s.spotReadings.value;
  const [i, j] = [spots.length - 2, spots.length - 1];
  const d = compareReadings(scene, spots[i].values, spots[j].values);
  const pair = `${LETTERS[i]} and ${LETTERS[j]}`;
  if (d.alike) return <p class="small verdict">{pair} look nearly the same in every band, so no index will separate them in this image. Another season or another source might.</p>;
  const best = bestApart(scene, readingsOf(scene, spots[i]), readingsOf(scene, spots[j]));
  const usual = best?.usual ?? null;
  const m = usual?.gap.measure;
  return (
    <div class="verdict">
      <p class="small">
        {pair} differ most in {lowerFirst(d.band.label)}, for how much each band varies here.{' '}
        <Hint tip="The widest gap on the chart is not always the most telling. A band that varies a lot all over the image needs a wider gap to mean something. So each gap is measured against the range of its band over the whole image, and indices are judged the same way." />{' '}
        {m && usual.gap.gap >= d.band.gap * 0.6 && (
          <>
            {best!.first === usual ? `Of the ${best!.of} indices that ${best!.of < countFor(scene) ? 'Findspot can work out so far' : 'this image can make'}, the one` : 'Of the usual indices, the one'} that sets them furthest apart is <strong>{inText(m.name)}</strong> ({m.technical}), {signed(usual.gap.a)} against {signed(usual.gap.b)}. {sayName(m.id)} {best!.first !== usual && <Beyond best={best!} />}
          </>
        )}
      </p>
      <div class="row wrap">
        {m && s.view.value?.measure !== m.id && s.views.value.some((v) => v.id === m.id) && (
          <Button kind="quiet" id="show-best" tip={`Shows ${inText(m.name)} on the map, as if you had picked it from the suggested views.`} onClick={() => (s.viewId.value = m.id)}>
            Show it on the map
          </Button>
        )}
        {countFor(scene) > 0 && s.library.value === null && (
          <Button kind="quiet" id="sort-indices" tip={`Opens every published index that this image can make, with those that set ${pair} furthest apart first.`} onClick={() => openLibrary('look', 'apart')}>
            Sort all {countFor(scene)} by this
          </Button>
        )}
      </div>
    </div>
  );
}

/** The first of the long list, where that is a less usual one. */
function Beyond({ best }: { best: Best }) {
  const { x } = best.first;
  return (
    <>
      Out of all {best.of}, <span data-tip={`${x.name}. ${x.use}`}>{shortName(x)}</span> comes first.
    </>
  );
}

/** What the names of some indices seem to say about a place. */
const SOUNDS: Record<string, string> = { nbr: 'has burnt', bsi: 'is bare', ndbi: 'is built on', pisi: 'is a roof or a road', ndwi: 'is water', clay: 'is clay', redness: 'is red soil' };
/** Indices are named after what they were made for, and that is easily read as a finding. */
const sayName = (id: string): string => (SOUNDS[id] ? `That is only the name of the index. It does not mean that either place ${SOUNDS[id]}.` : '');

const signed = (v: number): string => v.toFixed(2).replace('-', '−');
const lowerFirst = (t: string): string => (/^[A-Z]{2}/.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1));
