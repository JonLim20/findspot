import type { ComponentChildren } from 'preact';
import { useMemo } from 'preact/hooks';
import { cornersOf, dashes, EDGE, fillOf, kindsIn, labelChoices, FIELDS_LOOK, looksUsual, MARKS, USUAL_LOOK, type Labels, type Mark, type Stroke, type VectorStyle } from '../core/vectorStyle';
import { changeOwn } from '../ownLayers';
import type { OwnLayer } from '../state';
import { Named } from './parts';

/** How points, lines and areas look on the map, and the settings that change it. */

const STROKES: { id: Stroke; name: string }[] = [
  { id: 'solid', name: 'Solid' },
  { id: 'dashed', name: 'Dashed' },
  { id: 'dotted', name: 'Dotted' },
];
const MARK_NAMES: Record<Mark, string> = { circle: 'Circle', square: 'Square', triangle: 'Triangle', diamond: 'Diamond', star: 'Star', cross: 'Cross' };

const pathOf = (corners: [number, number][], x: number, y: number, r: number): string => `M${corners.map(([a, b]) => `${(x + a * r).toFixed(2)} ${(y + b * r).toFixed(2)}`).join('L')}Z`;

/** One mark, drawn as on the map. */
function MarkArt({ mark, x, y, r, fill, edge }: { mark: Mark; x: number; y: number; r: number; fill: string; edge?: number }) {
  const corners = cornersOf(mark);
  const look = { fill, stroke: edge ? EDGE.color : undefined, 'stroke-width': edge, 'stroke-linejoin': 'round' as const };
  return corners ? <path d={pathOf(corners, x, y, r)} {...look} /> : <circle cx={x} cy={y} r={r} {...look} />;
}

/** A small sample of a layer: what is in it, in the look it has. */
export function Sample({ l }: { l: OwnLayer }) {
  const has = useMemo(() => kindsIn(l.features), [l.features]);
  // Thick lines and large points would fill the sample and say nothing.
  const width = Math.min(l.width, has.size > 1 ? 2.4 : 4);
  const line = has.has('area') ? 'M4 6h20v14H4z' : has.has('line') ? 'M4 19L11 8L17 17L24 7' : null;
  const gaps = (w: number): string | undefined => dashes(l.stroke, w)?.map((d) => (d * 0.7).toFixed(1)).join(' ');
  const r = Math.min(l.size / 2, has.size > 1 ? 4 : 8);
  return (
    <svg class="sample" viewBox="0 0 28 26" aria-hidden="true">
      {line && (
        <g stroke-linejoin="round" stroke-linecap="round" fill="none">
          {has.has('area') && <path d={line} fill={fillOf(l)} fill-opacity={l.fillStrength} />}
          {width > 0 && <path d={line} stroke={EDGE.color} stroke-opacity={EDGE.lineStrength} stroke-width={width + 1.6} stroke-dasharray={gaps(width)} />}
          {width > 0 && <path d={line} stroke={l.color} stroke-width={width} stroke-dasharray={gaps(width)} />}
        </g>
      )}
      {has.has('point') && <MarkArt mark={l.mark} x={14} y={13} r={r} fill={l.color} edge={1.3} />}
    </svg>
  );
}

/** A row of small drawings to pick one from. */
function Picks<T extends string>({ is, wide, options, value, onPick, art }: { is: string; wide?: boolean; options: { id: T; name: string; tip: string }[]; value: T; onPick: (id: T) => void; art: (id: T) => ComponentChildren }) {
  return (
    <div class={`named ${wide ? 'wide' : ''}`} role="group" aria-label={is}>
      <span>{is}</span>
      <div class="picks">
        {options.map((o) => (
          <button key={o.id} type="button" class={value === o.id ? 'on' : ''} aria-pressed={value === o.id} aria-label={o.name} data-tip={o.tip} onClick={() => onPick(o.id)}>
            {art(o.id)}
          </button>
        ))}
      </div>
    </div>
  );
}

export function VectorLook({ l }: { l: OwnLayer }) {
  // A file can hold very many features, and a slider asks again at every step.
  const [has, choices] = useMemo(() => [kindsIn(l.features), labelChoices(l)] as const, [l.features]);
  const usual = l.fields ? FIELDS_LOOK : USUAL_LOOK;
  const areas = has.has('area');
  const lines = has.has('line');
  const points = has.has('point');
  const set = (part: Partial<VectorStyle>): void => changeOwn(l.id, part);
  const drawn = [lines && 'lines', areas && 'outlines', points && 'points'].filter(Boolean).join(' and ');
  const slider = (is: string, label: string, tip: string, key: 'width' | 'size' | 'fillStrength', min: number, max: number, step: number) => (
    <Named is={is}>
      <input type="range" aria-label={`${label} of ${l.name}`} data-tip={tip} min={min} max={max} step={step} value={l[key]} onInput={(e) => set({ [key]: Number(e.currentTarget.value) })} />
    </Named>
  );
  return (
    <div class="look">
      <Named is="Colour">
        <input type="color" value={l.color} aria-label={`Colour of ${l.name}`} data-tip={`The colour of its ${drawn}.`} onInput={(e) => set({ color: e.currentTarget.value })} />
      </Named>
      {(areas || lines) && (
        <>
          <Picks
            is={lines ? 'Line' : 'Outline'}
            options={STROKES.map((x) => ({ ...x, tip: `${x.name}.` }))}
            value={l.stroke}
            onPick={(stroke) => set({ stroke })}
            art={(id) => (
              <svg viewBox="0 0 26 10" aria-hidden="true">
                <path d="M3 5h20" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-dasharray={{ solid: undefined, dashed: '4 5', dotted: '0 5' }[id]} />
              </svg>
            )}
          />
          {slider('Width', 'Line width', lines ? 'How thick the lines are.' : 'How thick the outline is. All the way to the left there is none.', 'width', lines ? 0.6 : 0, 8, 0.2)}
        </>
      )}
      {areas && (
        <>
          <Named is="Fill colour">
            <input type="color" value={fillOf(l)} aria-label={`Fill colour of ${l.name}`} data-tip="The colour inside its areas. It follows the first colour until you choose another one here." onInput={(e) => set({ fillColor: e.currentTarget.value, fillStrength: Math.max(l.fillStrength, 0.3) })} />
          </Named>
          {slider('Fill strength', 'Fill strength', 'How much the fill covers what lies below. All the way to the left there is none.', 'fillStrength', 0, 1, 0.02)}
        </>
      )}
      {points && (
        <>
          {slider('Point size', 'Point size', 'How large the points are. They shrink as you zoom out.', 'size', 4, 26, 1)}
          <Picks
            is="Point shape"
            wide
            options={MARKS.map((id) => ({ id, name: MARK_NAMES[id], tip: `${MARK_NAMES[id]}.` }))}
            value={l.mark}
            onPick={(mark) => set({ mark })}
            art={(id) => (
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <MarkArt mark={id} x={10} y={10} r={6} fill="currentColor" />
              </svg>
            )}
          />
        </>
      )}
      {choices.length > 1 && (
        <Named is="Labels">
          <select class="slim" aria-label={`Labels of ${l.name}`} data-tip="Writes a name, or anything else the file holds, beside each point, line or area. Where labels would overlap, some wait until you zoom in." value={l.labels} onChange={(e) => set({ labels: e.currentTarget.value as Labels })}>
            {choices.map((c) => (
              <option key={c} value={c}>
                {c === 'none' ? 'None' : c === 'names' ? 'Names' : c.slice('column '.length)}
              </option>
            ))}
          </select>
        </Named>
      )}
      {!looksUsual(l, usual) && (
        <p>
          <button type="button" class="link" data-tip="Undoes everything here but the colour." onClick={() => set(usual)}>
            Put the usual look back
          </button>
        </p>
      )}
    </div>
  );
}
