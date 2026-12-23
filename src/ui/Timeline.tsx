import { useState } from 'preact/hooks';
import { MONTHS, sayDate } from '../core/describe';
import type { Judged } from '../sources/mosaic';
import { Button, Hint } from './parts';

/** The dates that several pictures are chosen from, as a chart and as a list. */

const W = 372;
const LEFT = 34;
const RIGHT = W - 8;

interface Dates {
  judged: Judged[];
  /** The ones that are used. */
  chosen: Judged[];
  onSwitch: (id: string, on: boolean) => void;
}

/** Every picture found, by date and by how cloudy it was over the area. Clicking a dot switches it on or off. Without a limit the satellite sees through cloud. */
export function Timeline({ judged, chosen, passed, from, to, limit, onSwitch }: Dates & { passed: Judged[]; from: string; to: string; limit: number | null }) {
  const start = Date.parse(from);
  const span = Math.max(1, Date.parse(to) - start);
  const flat = limit === null;
  const TOP = 12;
  const BASE = flat ? 34 : 104;
  const x = (day: string): number => LEFT + ((Date.parse(day) - start) / span) * (RIGHT - LEFT);
  const y = (cloud: number): number => (flat ? 24 : BASE - (cloud / 100) * (BASE - TOP));
  const used = new Set(chosen.map((g) => g.candidate.id));
  const fits = new Set(passed.map((g) => g.candidate.id));
  const state = (g: Judged): 'used' | 'spare' | 'out' => (used.has(g.candidate.id) ? 'used' : fits.has(g.candidate.id) ? 'spare' : 'out');
  const spare = passed.filter((g) => !used.has(g.candidate.id)).length;
  const order = { out: 0, spare: 1, used: 2 };
  return (
    <figure class="timeline">
      {!flat && <p class="small muted">Cloud over your area on each date</p>}
      <svg viewBox={`0 0 ${W} ${BASE + 20}`} role="img" aria-label={`${judged.length} pictures found, ${chosen.length} used. The list under “Choose dates by hand” holds the same facts.`}>
        {!flat &&
          [0, 50, 100].map((v) => (
            <g key={v}>
              <line x1={LEFT} x2={RIGHT} y1={y(v)} y2={y(v)} class="grid" />
              <text x={LEFT - 6} y={y(v) + 3.5} text-anchor="end">
                {v}%
              </text>
            </g>
          ))}
        {flat && <line x1={LEFT} x2={RIGHT} y1={24} y2={24} class="grid" />}
        {ticks(from, to).map((t) => (
          <text key={t.day} x={x(t.day)} y={BASE + 15} text-anchor="middle">
            {t.label}
          </text>
        ))}
        {limit !== null && limit < 100 && <line x1={LEFT} x2={RIGHT} y1={y(limit)} y2={y(limit)} class="limit" />}
        {[...judged]
          .sort((a, b) => order[state(a)] - order[state(b)])
          .map((g) => {
            const c = g.candidate;
            const st = state(g);
            return (
              <g key={c.id} class={`dot ${st}`} data-tip={`${sayDate(c.date)}${flat ? '' : `, ${Math.round(g.cloudy)}% cloud here`}. ${{ used: 'Used. Click to leave it out.', spare: 'Fits, but not needed. Click to add it.', out: 'Left out. Click to add it anyway.' }[st]}`} onClick={() => onSwitch(c.id, st !== 'used')}>
                <circle cx={x(c.date!)} cy={y(g.cloudy)} r="8" fill="transparent" />
                <circle cx={x(c.date!)} cy={y(g.cloudy)} r={st === 'out' ? 2.5 : 4} class="mark" />
              </g>
            );
          })}
      </svg>
      <figcaption class="small">
        <span class="key used">{chosen.length} used</span>
        <span class="key spare">{spare} spare</span>
        <span class="key out">{judged.length - chosen.length - spare} left out</span>
        {!flat && <Hint tip="Each dot is one date. Its height shows how much of your area was under cloud, shadow or anything else you leave out. The dashed line is your limit. Click a dot to use that date or leave it out." />}
      </figcaption>
    </figure>
  );
}

/** Month names for a short period, years for a long one. */
export function ticks(from: string, to: string): { day: string; label: string }[] {
  const [y0, m0] = from.split('-').map(Number);
  const [y1, m1] = to.split('-').map(Number);
  const months = (y1 - y0) * 12 + m1 - m0;
  const step = [1, 2, 3, 6, 12, 24, 60, 120].find((n) => months / n <= 7) ?? 240;
  const out: { day: string; label: string }[] = [];
  for (let k = from.endsWith('-01') ? 0 : 1; k <= months; k++) {
    const month = (m0 - 1 + k) % 12;
    const year = y0 + Math.floor((m0 - 1 + k) / 12);
    const whole = step >= 12 ? month === 0 && year % (step / 12) === 0 : month % step === 0;
    if (whole) out.push({ day: `${year}-${String(month + 1).padStart(2, '0')}-01`, label: step >= 12 || month === 0 ? String(year) : MONTHS[month].slice(0, 3) });
  }
  return out;
}

/** The same dates as a list to tick. */
export function ByHand({ judged, chosen, hasCloud, byHand, use, onSwitch, onForget }: Dates & { hasCloud: boolean; byHand: ReadonlyMap<string, boolean>; use: string; onForget: () => void }) {
  const [open, setOpen] = useState(false);
  const used = new Set(chosen.map((g) => g.candidate.id));
  const changed = judged.filter((g) => byHand.has(g.candidate.id)).length;
  return (
    <details class="more" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary data-tip="Shows every date found, so that you can tick the ones you want.">Choose dates by hand</summary>
      {open && (
        <div class="more-body">
          {changed > 0 && (
            <Button kind="quiet" tip="Forget the dates you switched on or off, and let the filters decide again." onClick={onForget}>
              Undo my {changed === 1 ? 'change' : `${changed} changes`}
            </Button>
          )}
          <ul class="by-hand">
            {[...judged]
              .sort((a, b) => (b.candidate.date ?? '').localeCompare(a.candidate.date ?? ''))
              .map(({ candidate: c, cloudy }) => (
                <li key={c.id}>
                  <label>
                    <input type="checkbox" checked={used.has(c.id)} data-tip={`Use ${sayDate(c.date)} ${use}.`} onChange={(e) => onSwitch(c.id, e.currentTarget.checked)} />
                    <span class="grow">{sayDate(c.date)}</span>
                    <span class="small muted">{[hasCloud ? `${Math.round(cloudy)}% cloud` : null, c.coverage < 0.97 ? `covers ${Math.round(c.coverage * 100)}%` : null].filter(Boolean).join(', ')}</span>
                  </label>
                </li>
              ))}
          </ul>
        </div>
      )}
    </details>
  );
}
