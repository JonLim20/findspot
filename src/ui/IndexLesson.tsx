import type { ComponentChildren } from 'preact';
import { COMMON, EXAMPLES, reflects, type Common } from '../core/ground';
import { lngLatToPixel } from '../core/geo';
import { entryOf, lessonOf, type Entry, type Topic } from '../core/library';
import { BAND_NAMES, computeMeasure, measureById, measureProblem, type Measure } from '../core/measures';
import type { Reading } from '../core/separate';
import type { BandKey, LngLat, Scene } from '../core/types';
import * as s from '../state';
import { shortBand } from './bandNames';
import { LETTERS, SPOT_COLOURS } from './MapView';
import { More } from './parts';

/** The page on an index in the textbook: why these bands, how the formula works, what it gives on common ground, and where it misleads. */

const WAVES: BandKey[] = ['coastal', 'blue', 'greenI', 'green', 'yellow', 'red', 'rededge', 'rededge2', 'rededge3', 'nir', 'nirNarrow', 'swir1', 'swir2'];
/** What the chart shows of every index, so that charts can be compared. */
const ALWAYS: BandKey[] = ['blue', 'green', 'red', 'rededge', 'nir', 'swir1', 'swir2'];
const nameOf = (k: BandKey): string => BAND_NAMES[k] ?? k;

const sayBand = (k: BandKey): string => shortBand(k).replace(' ', '');

const W = 332;
const H = 158;
const LEFT = 28;
const RIGHT = 80;
const TOP = 8;
const BASE = H - 20;

/** What four kinds of common ground reflect, with the bands that the index uses marked. */
function Curves({ needs, kinds }: { needs: BandKey[]; kinds: Common[] }) {
  const bands = WAVES.filter((k) => ALWAYS.includes(k) || needs.includes(k));
  const top = kinds.some((k) => k === 'snow' || k === 'cloud') ? 1 : 0.5;
  const step = (W - LEFT - RIGHT) / (bands.length - 1);
  const x = (i: number): number => LEFT + 6 + i * step;
  const y = (v: number): number => BASE - (v / top) * (BASE - TOP);
  const ends = kinds.map((k) => ({ k, y: y(reflects(k, bands.at(-1)!)) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 13);
  const over = Math.max(0, ends.at(-1)!.y - BASE + 2);
  // Neighbouring names need room, and those of the bands in use come first.
  const half = (i: number): number => sayBand(bands[i]).length * 3.3 + 1.5;
  const named = new Set<number>();
  for (const used of [true, false]) bands.forEach((k, i) => needs.includes(k) === used && [...named].every((o) => Math.abs(x(o) - x(i)) > half(o) + half(i)) && named.add(i));
  return (
    <svg class="profile curves" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Chart of what ${kinds.map((k) => COMMON[k].name.toLowerCase()).join(', ')} reflect in each band. This index uses ${needs.filter((k) => bands.includes(k)).map(nameOf).join(', ')}.`}>
      {bands.map((k, i) => needs.includes(k) && <rect key={k} class="used" x={x(i) - Math.min(11, step / 2)} y={0} width={Math.min(22, step)} height={BASE} />)}
      {[0, top / 2, top].map((v) => (
        <g key={v}>
          <line x1={LEFT} x2={W - RIGHT + 8} y1={y(v)} y2={y(v)} class="grid" />
          <text x={LEFT - 4} y={y(v) + 3.5} text-anchor="end">
            {v * 100}%
          </text>
        </g>
      ))}
      {bands.map((k, i) => named.has(i) && (
        <text key={k} x={x(i)} y={H - 5} text-anchor="middle" class={needs.includes(k) ? 'on' : ''}>
          {sayBand(k)}
        </text>
      ))}
      {kinds.map((g) => (
        <polyline key={g} points={bands.map((k, i) => `${x(i)},${y(reflects(g, k))}`).join(' ')} fill="none" stroke={COMMON[g].colour} stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
      ))}
      {kinds.map((g) => bands.map((k, i) => needs.includes(k) && <circle key={g + k} cx={x(i)} cy={y(reflects(g, k))} r="4" fill={COMMON[g].colour} stroke="#fff" stroke-width="2" />))}
      {ends.map((e) => (
        <text key={e.k} x={W - RIGHT + 13} y={e.y - over + 4} class="end">
          {COMMON[e.k].short}
        </text>
      ))}
      {bands.map((k, i) => (
        <rect key={k} x={x(i) - step / 2} y={0} width={step} height={H} fill="transparent" data-tip={`${nameOf(k)[0].toUpperCase()}${nameOf(k).slice(1)}${needs.includes(k) ? ', which this index uses' : ''}. ${kinds.map((g) => `${COMMON[g].name} ${Math.round(reflects(g, k) * 1000) / 10}%`).join(', ')}.`} />
      ))}
    </svg>
  );
}

/** What a place reflects in the bands that were read later, which a spot does not hold. */
export function moreAt(scene: Scene, at: LngLat): Reading[] {
  const p = lngLatToPixel(scene.grid, at);
  return p ? (scene.more ?? []).map((b) => ({ key: b.key, label: b.label, value: b.data[p.row * scene.grid.width + p.col] })) : [];
}

interface Row {
  id: string;
  name: string;
  colour: string;
  letter?: string;
  heat?: number;
  value: number;
}

/** What the user's own spots score, where the picture is on the scale that the formula expects. */
function ownRows(m: Measure): Row[] {
  const scene = s.scene.value;
  if (!scene || scene.units === 'raw' || measureProblem(m, scene)) return [];
  return s.spotReadings.value.flatMap((spot, i) => {
    const bands = [...spot.values, ...moreAt(scene, spot.at)].map((v) => ({ key: v.key, label: v.label, data: Float32Array.of(v.value) }));
    if (!m.needs.every((k) => bands.some((b) => b.key === k))) return [];
    return [{ id: LETTERS[i], name: 'Your spot', letter: LETTERS[i], colour: SPOT_COLOURS[i], heat: bands.find((b) => b.key === 'heat')?.data[0], value: computeMeasure(m, { bands })[0] }];
  });
}

/** With as many decimals as it takes to tell the two closest apart, within reason. */
function sayer(values: number[]): (v: number) => string {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const gaps = sorted.slice(1).map((v, i) => v - sorted[i]).filter((g) => g > 0);
  const size = Math.max(...sorted.map(Math.abs), 1e-9);
  const usual = size >= 100 ? 0 : size >= 10 ? 1 : 2;
  const digits = Math.min(5, Math.max(usual, gaps.length ? Math.ceil(-Math.log10(Math.max(Math.min(...gaps), size / 1000))) : 0));
  return (v) => (Number.isFinite(v) ? v.toFixed(digits).replace(/^-(?=0\.?0*$)/, '').replace('-', '−') : 'none');
}

/** The score on common ground and on the user's spots, the highest first, each on the colours of the index. */
function Scores({ m, kinds, stretched }: { m: Measure; kinds: Common[]; /** Heat counts from the coolest to the hottest ground, which is that of the picture on the map, and here that of the list. */ stretched?: boolean }) {
  const heats = kinds.map((g) => reflects(g, 'heat'));
  const usual = stretched ? measureById(`${m.id.split('@')[0]}@${Math.min(...heats)}-${Math.max(...heats)}`) : m;
  const worked = computeMeasure(usual, { bands: usual.needs.map((k) => ({ key: k, label: k, data: Float32Array.from(kinds, (g) => reflects(g, k)) })) });
  const heated = usual.needs.includes('heat');
  const common: Row[] = kinds.map((g, i) => ({ id: g, name: COMMON[g].name, colour: COMMON[g].colour, heat: heated ? reflects(g, 'heat') : undefined, value: worked[i] }));
  const own = stretched ? [] : ownRows(m);
  const rows = [...common, ...own].sort((a, b) => (Number.isFinite(b.value) ? b.value : -Infinity) - (Number.isFinite(a.value) ? a.value : -Infinity));
  const known = common.map((r) => r.value).filter(Number.isFinite);
  const [low, high] = [Math.min(...known), Math.max(...known)];
  const at = (v: number): number => (high > low ? Math.min(1, Math.max(0, (v - low) / (high - low))) : 0.5);
  const say = sayer(common.map((r) => r.value));
  return (
    <table class="lesson-scores">
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <th scope="row">
              {r.letter ? <b style={{ color: r.colour }}>{r.letter}</b> : <i class="line-key" style={{ background: r.colour }} />}
              {r.name}
              {heated && r.heat !== undefined && <span class="muted">, {Math.round(r.heat - 273.15)} °C</span>}
            </th>
            <td>{say(r.value)}</td>
            <td aria-hidden="true">
              {Number.isFinite(r.value) && (
                <span class="place-on" style={{ background: `linear-gradient(90deg, ${m.ramp.join(', ')})` }}>
                  <i style={{ left: `${at(r.value) * 100}%` }} />
                </span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const Part = ({ title, children }: { title: string; children: ComponentChildren }) => (
  <section>
    <h4>{title}</h4>
    {children}
  </section>
);

export function Lesson({ m, e }: { m?: Measure; e?: Entry | null }) {
  const lesson = lessonOf(m?.id, e);
  if (!lesson) return null;
  const [bands, formula, misleads] = lesson;
  const topic: Topic = e?.topic ?? (m?.kinds.includes('radar') ? 'radar' : m?.id === 'nbr' ? 'burnt' : 'soil');
  const kinds: Common[] = EXAMPLES[topic];
  const seen = m && m.needs.every((k) => Number.isFinite(reflects(kinds[0], k)));
  return (
    <div class="lesson">
      <Part title={m?.kinds.includes('elevation') ? 'What it looks at' : m?.needs.length === 1 ? 'Why this band' : 'Why these bands'}>
        <p>{bands}</p>
        {seen && m.kinds.includes('optical') && <Curves needs={m.needs} kinds={kinds} />}
      </Part>
      <Part title="How the formula works">
        <p>{formula}</p>
      </Part>
      {seen && (
        <Part title="What it gives on common ground">
          <Scores m={m} kinds={kinds} stretched={e?.stretch} />
          <p class="small muted">Round numbers for typical places in summer. Yours will differ, so click a spot that you know and compare.</p>
        </Part>
      )}
      {misleads && (
        <Part title="Where it misleads">
          <p>{misleads}</p>
          {m?.misleads.startsWith(misleads) && <p class="small muted">{m.misleads.slice(misleads.length)}</p>}
        </Part>
      )}
    </div>
  );
}

/** The same folded up, for places where the index is already in use. It stays open for whoever opens it. */
export function LessonLink({ m }: { m: Measure }) {
  const e = entryOf(m.id);
  if (!lessonOf(m.id, e)) return null;
  return (
    <More name="lesson" title="How this index works" tip="Why it uses these bands, how its formula works, what it gives on common ground and where it misleads.">
      <Lesson m={m} e={e} />
    </More>
  );
}
