import type { Band, Units } from '../core/types';
import { shortBand } from './bandNames';

/** What something reflects across the bands, as one line on a chart. */
export interface Line {
  id: number | string;
  name: string;
  color: string;
  values: number[];
  /** Drawn thin and without dots, as background to the others. */
  faint?: boolean;
  dashed?: boolean;
}

const W = 332;
const H = 136;
const LEFT = 34;
const TOP = 8;
const BASE = H - 20;

export const sayIn = (units: Units, v: number): string => (units === 'reflectance' ? `${Number((v * 100).toFixed(1))}%` : v.toFixed(units === 'raw' ? 0 : 1)).replace('-', '−');

/** The next round number above a value. */
function nice(v: number): number {
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 3, 4, 6, 8, 10].find((m) => m * p >= v) ?? 10) * p;
}

/** Lines of reflectance, with the figures of every band under the pointer. */
export function Lines({ bands, lines, units, label }: { bands: Pick<Band, 'key' | 'label'>[]; lines: Line[]; units: Units; label: string }) {
  const n = bands.length;
  const all = lines.flatMap((l) => l.values);
  // Echoes in decibels lie below nought, so there the chart begins at the lowest.
  const low = Math.min(0, ...all);
  const top = low < 0 ? Math.max(...all, low + 1) : nice(Math.max(...all, 1e-6));
  const x = (i: number): number => LEFT + 10 + (n > 1 ? i / (n - 1) : 0.5) * (W - LEFT - 24);
  const y = (v: number): number => BASE - ((v - low) / (top - low)) * (BASE - TOP);
  const wide = (W - LEFT) / n;
  // With many bands the names would run into each other, so every other one is left out.
  const every = n > 9 ? 2 : 1;
  return (
    <svg class="profile" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      {[low, (low + top) / 2, top].map((v) => (
        <g key={v}>
          <line x1={LEFT} x2={W - 4} y1={y(v)} y2={y(v)} class="grid" />
          <text x={LEFT - 6} y={y(v) + 3.5} text-anchor="end">
            {sayIn(units, v)}
          </text>
        </g>
      ))}
      {bands.map((b, i) =>
        i % every ? null : (
          <text key={b.key} x={x(i)} y={H - 5} text-anchor="middle">
            {shortBand(b.key)}
          </text>
        ),
      )}
      {lines.map((l) => (
        <g key={l.id} opacity={l.faint ? 0.45 : 1}>
          <polyline points={l.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={l.color} stroke-width={l.faint ? 1.5 : 2.5} stroke-linejoin="round" stroke-dasharray={l.dashed ? '4 4' : undefined} />
          {!l.faint && !l.dashed && l.values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="3.6" fill={l.color} stroke="#fff" stroke-width="1.5" />)}
        </g>
      ))}
      {bands.map((b, i) => (
        <rect key={b.key} x={x(i) - wide / 2} y={0} width={wide} height={H} fill="transparent" data-tip={`${b.label}: ${lines.filter((l) => !l.faint).map((l) => `${l.name} ${sayIn(units, l.values[i])}`).join(', ')}`} />
      ))}
    </svg>
  );
}
