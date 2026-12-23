import { signal } from '@preact/signals';
import { sayDate } from '../core/describe';
import { measureById } from '../core/measures';
import { dayOf, FAINT, type PlaceCourse, type Season } from '../core/season';
import { courseAt, curvesFile, mostApart, readingSeason, sayMark, showSeason } from '../season';
import * as s from '../state';
import { fileStem, saveFile } from './export';
import { docked, NARROW } from './dock';
import { LETTERS, SPOT_COLOURS } from './MapView';
import { Button, Hint } from './parts';
import { ticks } from './Timeline';

/** From this many times the ordinary scatter on, two places are said to differ on a date. */
const APART = 1.5;

/** Whether the card lies open. Someone who puts it away wants to see the map. */
const open = signal(true);

const H = 168;
const LEFT = 34;
const TOP = 12;
const BASE = H - 22;

/** The score through the period, for the whole area and for the places clicked on the map. It floats beside those places. */
export function SeasonCard() {
  const x = s.result.value?.season;
  if (!x || !readingSeason()) return null;
  const spots = s.spotReadings.value;
  if (!open.value) {
    return (
      <Button id="show-curves" tip="Shows how the whole area, and each place you clicked, rose and fell through the period." onClick={() => (open.value = true)}>
        Curves
      </Button>
    );
  }
  const places = spots.map((p, i) => ({ id: p.id, letter: LETTERS[i], colour: SPOT_COLOURS[i], course: courseAt(x, p.at) }));
  const seen = places.filter((p): p is Place => p.course !== null);
  const two = seen.length > 1 ? seen.slice(-2) : null;
  const apart = two && mostApart(x, two[0].course, two[1].course);
  const name = measureById(x.measure).name;
  return (
    <section class={`spot-card season-card ${s.divider.value === null ? '' : 'raised'}`} aria-label="Curves through the period">
      <div class="row between">
        <strong>
          {name} through the period <Hint tip="The grey line is the middle of the whole area, and the pale band holds the middle half of it. Dots are clear dates of the places you clicked, and the line through them is smoothed. A bar at the top marks the time at which a place stood out most." />
        </strong>
        <Button kind="quiet" id="hide-curves" tip="Puts the curves away to show more of the map." onClick={() => (open.value = false)}>
          Hide
        </Button>
      </div>
      <Chart x={x} name={name} places={seen} />
      {spots.length > 0 && (
        <ul class="season-places small">
          {places.map((p) => (
            <li key={p.id}>
              <button type="button" class="link" data-tip="Take this place off the chart and the map." aria-label={`Remove place ${p.letter}`} onClick={() => (s.spotReadings.value = spots.filter((y) => y.id !== p.id))}>
                <i style={{ background: p.colour }}>{p.letter}</i>
              </button>
              <span>{p.course ? sayMark(x, p.course) : 'Lies outside the dates.'}</span>
            </li>
          ))}
        </ul>
      )}
      {spots.length < 2 && <p class="small muted">{spots.length ? 'Now click the ground just beside it to compare the two.' : 'Click a place on the map to add its curve.'}</p>}
      {two && apart && apart.gap < APART && (
        <p class="small">
          {two[0].letter} and {two[1].letter} ran together on every date.
        </p>
      )}
      {two && apart && apart.gap >= APART && (
        <p class="small">
          {two[0].letter} and {two[1].letter} differ most on{' '}
          <button type="button" class="link" id="most-apart" data-tip="Shows this date on the map." onClick={() => showSeason({ shown: 'date', day: apart.day, beside: true })}>
            {sayDate(x.looks[apart.day].date)}
          </button>
          , with {say(apart.a)} against {say(apart.b)}.
        </p>
      )}
      <p class="row small links">
        <button type="button" class="link" id="save-curves" data-tip="Every date with the score of the whole area and of each place you clicked, as a CSV table for a spreadsheet. It holds no positions." onClick={() => saveFile(`${fileStem('season-curves')}.csv`, curvesFile(x, LETTERS))}>
          Download as a table
        </button>
        {spots.length > 0 && (
          <button type="button" class="link" data-tip="Takes all places off the chart and the map." onClick={() => (s.spotReadings.value = [])}>
            Clear the places
          </button>
        )}
      </p>
    </section>
  );
}

interface Place {
  id: number;
  letter: string;
  colour: string;
  course: PlaceCourse;
}

const say = (v: number): string => (v === v ? v.toFixed(2).replace('-', '−') : 'hidden');

function Chart({ x, name, places }: { x: Season; name: string; places: Place[] }) {
  // Drawn for the width it has, so that its letters keep their size.
  const W = docked.value ? NARROW : 400;
  const RIGHT = W - 16;
  const days = x.looks.map((l) => dayOf(l.date));
  const from = days[0];
  const to = Math.max(days.at(-1)!, from + 1);
  const all = [...x.typical.flat(), ...places.flatMap((p) => p.course.values)].filter((v) => Number.isFinite(v));
  const [low, high] = [Math.min(...all), Math.max(...all)];
  const step = niceStep((high - low) / 4 || 1);
  const marks = Array.from({ length: 12 }, (_, i) => (Math.ceil(low / step) + i) * step).filter((v) => v <= high + step * 0.01);
  const room = (high - low) * 0.06 || 1;
  const px = (day: number): number => LEFT + ((day - from) / (to - from)) * (RIGHT - LEFT);
  const py = (v: number): number => BASE - ((v - low + room) / (high - low + 2 * room)) * (BASE - TOP);
  const line = (list: { day: number; v: number }[]): string => list.map((p) => `${px(p.day).toFixed(1)},${py(p.v).toFixed(1)}`).join(' ');
  const known = x.typical.map((t, d) => ({ t, day: days[d] })).filter(({ t }) => t[2] > t[0]);
  const edge = (k: 0 | 1 | 2) => known.map((x) => ({ day: x.day, v: x.t[k] }));
  /** The strip of the chart that belongs to one date: half of the way to its neighbours. */
  const strip = (d: number): [number, number] => [d ? (px(days[d - 1]) + px(days[d])) / 2 : LEFT - 4, d < days.length - 1 ? (px(days[d]) + px(days[d + 1])) / 2 : RIGHT + 4];
  const tail = keepApart(places.map((p) => py(p.course.curve?.at(-1)?.value ?? low)));
  const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  return (
    <svg class="profile" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${name} on ${x.looks.length} dates. The same figures are in the table that you can download.`}>
      {marks.map((v) => (
        <g key={v}>
          <line x1={LEFT} x2={RIGHT} y1={py(v)} y2={py(v)} class="grid" />
          <text x={LEFT - 6} y={py(v) + 3.5} text-anchor="end">
            {v.toFixed(digits).replace('-', '−')}
          </text>
        </g>
      ))}
      {ticks(x.looks[0].date, x.looks.at(-1)!.date).map((t) => (
        <text key={t.day} x={px(dayOf(t.day))} y={H - 5} text-anchor="middle">
          {t.label}
        </text>
      ))}
      <polygon points={`${line(edge(2))} ${line(edge(0).reverse())}`} class="usual" />
      <polyline points={line(edge(1))} class="usual-line" />
      {x.shown === 'date' && <line x1={px(days[x.day])} x2={px(days[x.day])} y1={TOP} y2={BASE} class="now" />}
      {places.map(({ id, letter, colour, course: { curve, values, run } }, k) => (
        <g key={id}>
          {run && run.strength >= FAINT && <line x1={px(days[run.from]) - 3} x2={px(days[run.to]) + 3} y1={1 + 4 * k} y2={1 + 4 * k} stroke={colour} stroke-width="3" stroke-linecap="round" />}
          {curve && <polyline points={line(curve.map((c) => ({ day: Math.min(to, x.steps.from + c.step * x.steps.days), v: c.value })))} fill="none" stroke={colour} stroke-width="2" stroke-linejoin="round" />}
          {values.map((v, d) => v === v && <circle key={d} cx={px(days[d])} cy={py(v)} r="3" fill={colour} stroke="#fff" stroke-width="1" />)}
          <text x={RIGHT + 5} y={tail[k] + 4} class="end">
            {letter}
          </text>
        </g>
      ))}
      {x.looks.map((l, d) => {
        const [a, b] = strip(d);
        const read = [`Area ${say(x.typical[d][1])}`, ...places.map((p) => `${p.letter} ${say(p.course.values[d])}`)].join(', ');
        return <rect key={l.id} x={a} y={0} width={Math.max(0.5, b - a)} height={BASE} fill="transparent" class="pick" data-tip={`${sayDate(l.date)}. ${read}. Click to see this date on the map.`} onClick={() => showSeason({ shown: 'date', day: d })} />;
      })}
    </svg>
  );
}

/** A round step for the lines of the chart. */
function niceStep(v: number): number {
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 5, 10].find((k) => k * p >= v) ?? 10) * p;
}

/** Keeps the letters at the ends of the curves from lying on top of each other. */
function keepApart(y: number[]): number[] {
  const order = y.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  for (let k = 1; k < order.length; k++) order[k].v = Math.max(order[k].v, order[k - 1].v + 12);
  const over = Math.max(0, (order.at(-1)?.v ?? 0) - BASE);
  const out = [...y];
  for (const o of order) out[o.i] = o.v - over;
  return out;
}
