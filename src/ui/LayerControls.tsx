import { useMemo } from 'preact/hooks';
import type { Measure } from '../core/measures';
import { RAMPS, RAMP_IDS, stopsFor, type LayerStyle, type RampId } from '../core/ramps';
import { limits, USUAL_CUT } from '../core/render';
import { percentiles } from '../core/stats';
import type { BandKey, Scene } from '../core/types';
import * as s from '../state';
import { Menu } from './Menu';
import { Papers } from './Papers';
import { Options, Prompt, Toggle } from './parts';

/** How the values of a band or a score are written. */
export interface Unit {
  times: number;
  sign: string;
  digits: number;
}

export function unitOf(scene: Pick<Scene, 'units'>, what: { band?: BandKey; measure?: Pick<Measure, 'id'> }): Unit {
  const id = what.measure?.id;
  if (what.band === 'slope' || id === 'slope') return { times: 1, sign: '°', digits: 1 };
  if (what.band === 'shade') return { times: 1, sign: '', digits: 2 };
  if (id && id !== 'relief' && id !== 'rough' && id !== 'unmix misfit') return { times: 1, sign: '', digits: 2 };
  return { reflectance: { times: 100, sign: '%', digits: 1 }, decibels: { times: 1, sign: ' dB', digits: 1 }, metres: { times: 1, sign: ' m', digits: 1 }, raw: { times: 1, sign: '', digits: 0 } }[scene.units];
}

export const sayValue = (v: number, u: Unit): string => `${(v * u.times).toFixed(Math.abs(v * u.times) >= 1000 ? 0 : u.digits)}${u.sign}`.replace('-', '−');

const BARS = 56;
const CUTS = [0, 0.01, USUAL_CUT, 0.05];

/**
 * Colours and limits of a picture that shows one value per pixel. The choice is kept under a name, so the same band
 * or score looks the same wherever it is shown.
 */
export function LayerControls({ name, values, clear, usual, start, unit, low, high, id }: { name: string; values: Float32Array; clear?: Uint8Array | null; usual: string[]; /** What holds until the user changes something. */ start?: LayerStyle; unit: Unit; low?: string; high?: string; id: string }) {
  const style: LayerStyle = s.layerStyles.value[name] ?? start ?? {};
  const set = (part: Partial<LayerStyle>): void => {
    const next = { ...style, ...part };
    for (const k of Object.keys(next) as (keyof LayerStyle)[]) if (next[k] === undefined) delete next[k];
    s.layerStyles.value = { ...s.layerStyles.value, [name]: next };
  };
  const [lo, hi] = limits(values, style, clear);
  // The chart leaves out the outermost thousandth, or a few odd pixels would press everything else into one bar.
  const [min, max, least, most, sample] = useMemo(() => {
    const step = Math.max(1, Math.floor(values.length / 60_000));
    const picked: number[] = [];
    for (let i = 0; i < values.length; i += step) if (values[i] === values[i] && (!clear || clear[i])) picked.push(values[i]);
    const [a, b, all, end] = percentiles(values, [0.001, 0.999, 0, 1], clear);
    return [a, b, all, end, picked];
  }, [values, clear]);
  const from = Math.min(min, lo);
  const to = Math.max(max, hi, from + 1e-9);
  const bars = useMemo(() => {
    const n = new Array<number>(BARS).fill(0);
    for (const v of sample) {
      const k = Math.floor(((v - from) / (to - from)) * BARS);
      if (k >= 0 && k < BARS) n[k]++;
      else if (k === BARS) n[BARS - 1]++;
    }
    // Square roots keep the thin ends of the range in sight beside a tall middle.
    const top = Math.sqrt(Math.max(...n, 1));
    return n.map((x) => Math.sqrt(x) / top);
  }, [sample, from, to]);
  const stops = stopsFor(usual, style);
  const at = (v: number): number => ((v - from) / (to - from)) * 100;
  const ends = style.hideOutside ? 'transparent' : null;
  const strip = `linear-gradient(90deg, ${ends ?? stops[0]} ${at(lo)}%, ${stops.map((c, i) => `${c} ${at(lo + ((hi - lo) * i) / (stops.length - 1))}%`).join(', ')}, ${ends ?? stops.at(-1)} ${at(hi)}%)`;
  const step = 10 ** Math.floor(Math.log10((to - from) / 200));
  const move = (a: number, b: number): void => {
    if (Number.isFinite(a) && Number.isFinite(b) && a !== b) set({ range: a < b ? [a, b] : [b, a], cut: undefined });
  };
  const cut = style.range ? null : (style.cut ?? USUAL_CUT);
  const [p2, p98] = limits(values, undefined, clear);
  const wide = Math.max(Math.abs(p2), Math.abs(p98));
  const even = p2 < 0 && p98 > 0;
  const changed = Object.keys(s.layerStyles.value[name] ?? {}).length > 0;
  return (
    <section class="layer" aria-label="Colours and range">
      <div class="row">
        <Menu
          id={`${id}-ramp`}
          label="Colour ramp"
          tip="The colours that run from low to high. Up and down arrow keys step through them."
          value={style.ramp ?? 'usual'}
          groups={[
            { items: [{ id: 'usual', name: 'Usual colours', tip: 'The colours Findspot chose for this band or score.', art: <Swatch stops={style.flip ? [...usual].reverse() : usual} /> }] },
            { title: 'Colour ramps', items: RAMP_IDS.map((r) => ({ id: r, name: RAMPS[r].name, note: RAMPS[r].note, tip: RAMPS[r].tip, art: <Swatch stops={stopsFor([], { ramp: r, flip: style.flip })} /> })) },
          ]}
          onPick={(r) => set({ ramp: r === 'usual' ? undefined : (r as RampId) })}
        />
        <button type="button" class={`btn small ${style.flip ? 'on' : ''}`} aria-pressed={Boolean(style.flip)} data-tip="Turns the colours round, so that low values take the colour of high ones." onClick={() => set({ flip: style.flip ? undefined : true })}>
          Reverse
        </button>
      </div>
      <div class="spread" data-tip="How many pixels have each value. The colours run between the two handles. Drag a handle to give more contrast to the values between them.">
        <svg viewBox={`0 0 ${BARS} 20`} preserveAspectRatio="none" aria-hidden="true">
          {bars.map((b, i) => {
            const v = from + ((i + 0.5) / BARS) * (to - from);
            return <rect key={i} x={i + 0.08} width={0.84} y={20 - b * 20} height={b * 20} class={v < lo || v > hi ? 'out' : ''} />;
          })}
        </svg>
        <div class="ramp" style={{ background: strip }} />
        <input type="range" id={`${id}-low`} aria-label="Lowest value of the colours" data-tip="Drag to set the value that takes the first colour." min={from} max={to} step={step} value={lo} onInput={(e) => move(Math.min(Number(e.currentTarget.value), hi - step), hi)} />
        <input type="range" id={`${id}-high`} aria-label="Highest value of the colours" data-tip="Drag to set the value that takes the last colour." min={from} max={to} step={step} value={hi} onInput={(e) => move(lo, Math.max(Number(e.currentTarget.value), lo + step))} />
      </div>
      <div class="row between small ends">
        <Limit id={`${id}-low-value`} label="From" tip="Type the value that takes the first colour. Everything lower takes it too." value={lo} unit={unit} onSet={(v) => move(v, hi)} />
        <Limit id={`${id}-high-value`} label="to" tip="Type the value that takes the last colour. Everything higher takes it too." value={hi} unit={unit} onSet={(v) => move(lo, v)} />
      </div>
      {(low || high) && (
        <div class="row between small muted">
          <span>{low}</span>
          <span class="right">{high}</span>
        </div>
      )}
      <div class="chips clips" role="group" aria-label="Share of the pixels to clip at each end">
        <span class="small" data-tip="Clipping gives the lowest and the highest values the end colours, so that a few extreme pixels do not use up the rest.">
          Clip
        </span>
        {CUTS.map((c) => (
          <button key={c} type="button" class={cut === c ? 'on' : ''} aria-pressed={cut === c} data-tip={c === 0 ? `Colours every value, from ${sayValue(least, unit)} to ${sayValue(most, unit)}. A few odd pixels can use up most of the colours.` : `Clips the lowest ${c * 100}% and the highest ${c * 100}% of the pixels, and spreads the colours over the rest.`} onClick={() => set({ range: undefined, cut: c === USUAL_CUT ? undefined : c })}>
            {c === 0 ? 'None' : `${c * 100}%`}
          </button>
        ))}
        {even && (
          <button type="button" class={style.range?.[0] === -wide && style.range[1] === wide ? 'on' : ''} data-tip="Puts 0 in the middle of the colours, with the same distance on either side. Goes well with a two-sided ramp such as Vik." onClick={() => move(-wide, wide)}>
            Even around 0
          </button>
        )}
      </div>
      <Toggle id={`${id}-hide`} label="Hide values outside this range" tip="Leaves them out of the picture, so that only the values you are after stay on the map." on={Boolean(style.hideOutside)} onChange={(v) => set({ hideOutside: v || undefined })} />
      {changed && (
        <button
          type="button"
          class="link small"
          data-tip="Goes back to the usual colours and range of this band or score."
          onClick={() => {
            const { [name]: _, ...rest } = s.layerStyles.value;
            s.layerStyles.value = rest;
          }}
        >
          Put the usual colours and range back
        </button>
      )}
      <Prompt id={`${id}-which-ramp`} ask="Which colours and range should I use?">
        <Options
          items={[
            { label: 'To see faint differences', why: 'An even ramp such as Viridis, with 5% clipped at each end. More colours are left for the values in between, where faint marks lie.', on: style.ramp === 'viridis' && cut === 0.05, pick: () => set({ ramp: 'viridis', range: undefined, cut: 0.05 }) },
            { label: 'To see form and texture', why: 'Grey. The eye follows edges by light and dark better than by colour.', on: style.ramp === 'grey', pick: () => set({ ramp: 'grey' }) },
            ...(even ? [{ label: 'To see what lies above and below zero', why: 'Vik, even around 0. White then means neither.', on: style.ramp === 'vik' && style.range?.[0] === -wide, pick: () => set({ ramp: 'vik', range: [-wide, wide] as [number, number], cut: undefined }) }] : []),
            { label: 'To pick out one kind of ground', why: 'Move both handles close around its values, then hide the rest. Click the place in the picture to read its values.', on: Boolean(style.hideOutside), pick: () => set({ hideOutside: true }) },
          ]}
        />
        <p>To compare two dates, type the same two values for both. Otherwise the same colour means something different on each. Be careful with rainbow colours. They draw edges where the ground has none.</p>
        <Papers list={[{ id: 'crameri', on: 'how colours mislead, and which do not' }]} />
      </Prompt>
    </section>
  );
}

function Swatch({ stops }: { stops: string[] }) {
  return <i class="ramp-swatch" style={{ background: `linear-gradient(90deg, ${stops.join(', ')})` }} />;
}

function Limit({ id, label, tip, value, unit, onSet }: { id: string; label: string; tip: string; value: number; unit: Unit; onSet: (v: number) => void }) {
  return (
    <label for={id} class="limit">
      {label}
      <input id={id} type="number" step="any" data-tip={tip} value={Number((value * unit.times).toFixed(unit.digits))} onChange={(e) => e.currentTarget.value !== '' && onSet(Number(e.currentTarget.value) / unit.times)} />
      {unit.sign.trim()}
    </label>
  );
}
