import { useEffect, useState } from 'preact/hooks';
import { currentRange, mosaicPlan, mosaicPool, openMosaic, openSecondMosaic, readGlances, today } from '../../actions';
import type { BlendId, Cover } from '../../core/composite';
import { list, sayDate, sayDetail } from '../../core/describe';
import type { Sensor } from '../../sources/catalogue';
import { pixelOf, usualBlend, type Judged, type PickId } from '../../sources/mosaic';
import * as s from '../../state';
import { MosaicPicture } from '../diagrams';
import { Papers } from '../Papers';
import { Button, Choice, Hint, More, Options, Prompt, Slider, Toggle } from '../parts';

type Plan = NonNullable<typeof mosaicPlan.value>;

const set = (part: Partial<typeof s.mosaicSettings.value>): void => void (s.mosaicSettings.value = { ...s.mosaicSettings.value, ...part });
const choose = (part: Partial<typeof s.mosaicChoosing.value>): void => void (s.mosaicChoosing.value = { ...s.mosaicChoosing.value, ...part });

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const BLENDS: { id: BlendId; name: string; note: string; tip: string; why: string }[] = [
  { id: 'mean', name: 'Average', note: 'mean', tip: 'Adds up the clear dates at each pixel and divides by how many there are.', why: 'The smoothest. It evens out the seasons and calms speckle. Best with plenty of clear dates.' },
  { id: 'median', name: 'Middle value', note: 'median', tip: 'Puts the clear dates in order of brightness at each pixel and takes the middle one, band by band.', why: 'Ignores odd values, so it is safer when few dates are clear or haze keeps slipping through.' },
  { id: 'typical', name: 'Most typical date', note: 'medoid', tip: 'Takes every band from the one date that lies closest to the middle values.', why: 'Each pixel is a real measurement, so its bands belong together. Good before comparing bands closely.' },
  { id: 'newest', name: 'Newest clear date', note: 'latest valid pixel', tip: 'Takes each pixel from the most recent date on which it was clear.', why: 'Shows the ground as it is now. Joins appear where dates meet, and Shapes and Teach can mistake them for real edges.' },
];

const COVERS: { id: keyof Cover; name: string; tip: string }[] = [
  { id: 'cloud', name: 'Cloud', tip: 'Leaves out pixels the satellite’s own quality map calls cloud.' },
  { id: 'thin', name: 'Thin cloud', tip: 'Leaves out high, thin cloud (cirrus), which you can partly see through.' },
  { id: 'shadow', name: 'Cloud shadow', tip: 'Leaves out ground darkened by a cloud’s shadow.' },
  { id: 'snow', name: 'Snow and ice', tip: 'Leaves out snow and ice. Switch this off where snow lies all year, or those places stay blank.' },
];

/** Everything needed to turn a period into one picture. Works from the chosen source, dates, months and pictures found. */
export function MosaicPanel() {
  const pool = mosaicPool.value;
  // Cloud figures arriving in the list make new objects of the same pictures, which is no reason to start again.
  const which = pool.map((c) => c.id).join();
  useEffect(() => {
    const control = new AbortController();
    void readGlances(control.signal);
    return () => control.abort();
  }, [which]);
  const plan = mosaicPlan.value;
  if (!plan) return null;
  const { sensor } = plan;
  return (
    <div class="mosaic">
      <p>
        {sensor.kind === 'radar'
          ? 'Combines many dates into one picture. Radar sees through cloud, but every single picture is speckled. Averaging many calms the speckle and brings out faint shapes.'
          : 'Combines many dates into one clear picture. Clouds move and the ground stays, so each pixel is worked out from its clear dates only.'}
      </p>
      <Papers list={sensor.kind === 'radar' ? [{ id: 'quegan', on: 'calming speckle with many dates' }] : [{ id: 'qiu', on: 'ten ways to combine dates, compared' }, { id: 'white', on: 'choosing dates and pixels for a mosaic' }, { id: 'orengoRivers', on: 'old rivers found with many dates' }]} />
      <Prompt id="mosaic-how" ask="How does it work?">
        <figure class="picture">
          <MosaicPicture />
          <figcaption>
            <span>Many dates, each partly hidden</span>
            <span>Hidden pixels left out</span>
            <span>One value per pixel</span>
          </figcaption>
        </figure>
        <p>Findspot reads the same area from every date you use, takes out cloud and shadow pixel by pixel, and combines what is left. No single date has to be clear everywhere.</p>
        <p>The reading and the sums happen in your browser. Nothing is ordered or queued, and there is no quota.</p>
      </Prompt>
      <Blend sensor={sensor} />
      <Dates plan={plan} />
      {plan.passes.size > 1 && <Direction plan={plan} />}
      {sensor.hasCloud && <CloudFilter sensor={sensor} />}
      <Detail sensor={sensor} />
      <Run plan={plan} />
    </div>
  );
}

function Blend({ sensor }: { sensor: Sensor }) {
  const now = s.mosaicSettings.value.blend ?? usualBlend(sensor);
  const usual = usualBlend(sensor);
  return (
    <section>
      <h2>How to combine the dates</h2>
      <Choice label="How to combine the dates" value={now} options={BLENDS.map((b) => ({ id: b.id, name: b.name, note: b.note, tip: b.tip, badge: b.id === usual ? 'Good place to start' : undefined }))} onChange={(blend) => set({ blend })} />
      <div class="explain small">
        <p>{BLENDS.find((b) => b.id === now)!.tip}</p>
        {now === 'typical' && <Papers list={[{ id: 'flood', on: 'why the most typical date keeps bands together' }]} />}
      </div>
      <Prompt id="mosaic-blend" ask="Which should I pick?">
        <Options items={BLENDS.map((b) => ({ label: b.name, why: b.why, on: now === b.id, pick: () => set({ blend: b.id }) }))} />
        {sensor.units === 'raw' && <p>These photos are not calibrated, and flights differ in light and colour. An average mixes those differences, so the newest clear date usually looks better.</p>}
      </Prompt>
    </section>
  );
}

function Dates({ plan }: { plan: Plan }) {
  const c = s.mosaicChoosing.value;
  const months = s.months.value;
  const clearest = clearestMonths(plan.judged);
  const cloudy = plan.sensor.hasCloud;
  return (
    <section>
      <h2>Which dates to use</h2>
      <Timeline plan={plan} />
      {cloudy && (
        <Slider id="mosaic-cloud" label={`Skip dates with more than ${c.maxCloud}% cloud`} tip="Measured over your own area, not the whole satellite scene. Skipped dates are not downloaded. On the dates that stay, cloud is still taken out pixel by pixel." value={c.maxCloud} min={0} max={100} step={5} low="Only clear dates" high="Any date" onInput={(maxCloud) => choose({ maxCloud })} />
      )}
      <div class="row">
        <label class="grow small" for="mosaic-most">
          Most dates to use
          <select id="mosaic-most" value={c.most} data-tip="More dates give a smoother picture with fewer gaps, and take longer to download." onChange={(e) => choose({ most: Number(e.currentTarget.value) })}>
            {[5, 10, 15, 20, 30, 40].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label class="grow small" for="mosaic-pick">
          If more dates fit
          <select id="mosaic-pick" value={c.pick} data-tip="How to choose when more dates fit than you want to use. “Spread them out” takes the clearest date from each part of the period." onChange={(e) => choose({ pick: e.currentTarget.value as PickId })}>
            <option value="spread">Spread them out</option>
            <option value="clearest">Take the clearest</option>
            <option value="newest">Take the newest</option>
          </select>
        </label>
      </div>
      <Prompt id="mosaic-period" ask="Which months, and how long a period?">
        <p>A long period suits things that never move, such as walls, moats, mounds and roads. A single season suits things that come and go. Crop marks and damp ground may show for only a few weeks, and a whole year would average them away.</p>
        <Options
          items={[
            { label: 'Every month', why: 'A typical view of the year. Fields blend several crops.', on: months.length === 0, pick: () => void (s.months.value = []) },
            ...(clearest && cloudy ? [{ label: list(clearest.map((m) => MONTHS[m - 1])), why: 'The three months with the least cloud here, in the pictures found.', on: months.join() === clearest.join(), pick: () => void (s.months.value = clearest) }] : []),
          ]}
        />
      </Prompt>
      <Prompt id="mosaic-number" ask="How many dates do I need?">
        <p>
          {plan.sensor.kind === 'radar'
            ? 'Speckle halves with every four times as many dates. Ten already look much calmer than one, and beyond thirty the gain is small.'
            : 'Aim for at least five clear dates at every place, so that Findspot can tell cloud from ground by comparing them. Beyond about twenty the picture changes little.'}
        </p>
        <Options items={[10, 20, 40].map((n, i) => ({ label: `Up to ${n}`, why: ['Quick to download.', 'Smooth, and still reasonably quick.', 'For very cloudy places and long periods.'][i], on: c.most === n, pick: () => choose({ most: n }) }))} />
      </Prompt>
      <ByHand plan={plan} />
    </section>
  );
}

function byMonth(judged: Judged[]): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (const g of judged) {
    const m = Number(g.candidate.date?.slice(5, 7));
    out.set(m, [...(out.get(m) ?? []), g.cloudy]);
  }
  return out;
}

const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;

/** The three months with the least cloud, in calendar order, or null when too few months have pictures. */
function clearestMonths(judged: Judged[]): number[] | null {
  const months = [...byMonth(judged)].map(([m, v]) => ({ m, cloud: mean(v) }));
  if (months.length < 6) return null;
  return months
    .sort((a, b) => a.cloud - b.cloud)
    .slice(0, 3)
    .map((x) => x.m)
    .sort((a, b) => a - b);
}

const W = 372;
const LEFT = 34;
const RIGHT = W - 8;

/** Every picture found, by date and by how cloudy it was over the area. Clicking a dot switches it on or off. */
function Timeline({ plan }: { plan: Plan }) {
  const { from, to } = currentRange();
  const start = Date.parse(from);
  const span = Math.max(1, Date.parse(to) - start);
  const flat = !plan.sensor.hasCloud;
  const TOP = 12;
  const BASE = flat ? 34 : 104;
  const x = (day: string): number => LEFT + ((Date.parse(day) - start) / span) * (RIGHT - LEFT);
  const y = (cloud: number): number => (flat ? 24 : BASE - (cloud / 100) * (BASE - TOP));
  const used = new Set(plan.chosen.map((g) => g.candidate.id));
  const fits = new Set(plan.passed.map((g) => g.candidate.id));
  const state = (g: Judged): 'used' | 'spare' | 'out' => (used.has(g.candidate.id) ? 'used' : fits.has(g.candidate.id) ? 'spare' : 'out');
  const spare = plan.passed.filter((g) => !used.has(g.candidate.id)).length;
  const limit = s.mosaicChoosing.value.maxCloud;
  const order = { out: 0, spare: 1, used: 2 };
  return (
    <figure class="timeline">
      {!flat && <p class="small muted">Cloud over your area on each date</p>}
      <svg viewBox={`0 0 ${W} ${BASE + 20}`} role="img" aria-label={`${plan.judged.length} pictures found, ${plan.chosen.length} used. The list under “Choose dates by hand” holds the same facts.`}>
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
        {!flat && limit < 100 && <line x1={LEFT} x2={RIGHT} y1={y(limit)} y2={y(limit)} class="limit" />}
        {[...plan.judged]
          .sort((a, b) => order[state(a)] - order[state(b)])
          .map((g) => {
            const c = g.candidate;
            const st = state(g);
            return (
              <g key={c.id} class={`dot ${st}`} data-tip={`${sayDate(c.date)}${flat ? '' : `, ${Math.round(g.cloudy)}% cloud here`}. ${{ used: 'Used. Click to leave it out.', spare: 'Fits, but not needed. Click to add it.', out: 'Left out. Click to add it anyway.' }[st]}`} onClick={() => switchDate(c.id, st !== 'used')}>
                <circle cx={x(c.date!)} cy={y(g.cloudy)} r="8" fill="transparent" />
                <circle cx={x(c.date!)} cy={y(g.cloudy)} r={st === 'out' ? 2.5 : 4} class="mark" />
              </g>
            );
          })}
      </svg>
      <figcaption class="small">
        <span class="key used">{plan.chosen.length} used</span>
        <span class="key spare">{spare} spare</span>
        <span class="key out">{plan.judged.length - plan.chosen.length - spare} left out</span>
        {!flat && <Hint tip="Each dot is one date. Its height shows how much of your area was under cloud, shadow or anything else you leave out. The dashed line is your limit. Click a dot to use that date or leave it out." />}
      </figcaption>
    </figure>
  );
}

function switchDate(id: string, on: boolean): void {
  s.mosaicByHand.value = new Map([...s.mosaicByHand.value, [id, on]]);
}

/** Month names for a short period, years for a long one. */
function ticks(from: string, to: string): { day: string; label: string }[] {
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

function ByHand({ plan }: { plan: Plan }) {
  const [open, setOpen] = useState(false);
  const used = new Set(plan.chosen.map((g) => g.candidate.id));
  const changed = plan.judged.filter((g) => s.mosaicByHand.value.has(g.candidate.id)).length;
  return (
    <details class="more" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary data-tip="Shows every date found, so that you can tick the ones you want.">Choose dates by hand</summary>
      {open && (
        <div class="more-body">
          {changed > 0 && (
            <Button kind="quiet" tip="Forget the dates you switched on or off, and let the filters decide again." onClick={() => (s.mosaicByHand.value = new Map())}>
              Undo my {changed === 1 ? 'change' : `${changed} changes`}
            </Button>
          )}
          <ul class="by-hand">
            {[...plan.judged]
              .sort((a, b) => (b.candidate.date ?? '').localeCompare(a.candidate.date ?? ''))
              .map(({ candidate: c, cloudy }) => (
                <li key={c.id}>
                  <label>
                    <input type="checkbox" checked={used.has(c.id)} data-tip={`Use ${sayDate(c.date)} in the mosaic.`} onChange={(e) => switchDate(c.id, e.currentTarget.checked)} />
                    <span class="grow">{sayDate(c.date)}</span>
                    <span class="small muted">{[plan.sensor.hasCloud ? `${Math.round(cloudy)}% cloud` : null, c.coverage < 0.97 ? `covers ${Math.round(c.coverage * 100)}%` : null].filter(Boolean).join(', ')}</span>
                  </label>
                </li>
              ))}
          </ul>
        </div>
      )}
    </details>
  );
}

const PASSES: Record<string, string> = { ascending: 'Flying north (ascending)', descending: 'Flying south (descending)' };

function Direction({ plan }: { plan: Plan }) {
  const now = plan.choosing.pass ?? 'both';
  return (
    <section>
      <h2>
        Direction of flight <Hint tip="Radar looks sideways. Going north it lights slopes and walls from one side, and going south from the other. Mixing the two blurs hills and tall buildings, but matters little on flat ground." />
      </h2>
      <div class="chips" role="group" aria-label="Direction of flight">
        {[...plan.passes].map(([id, n]) => (
          <button key={id} type="button" class={now === id ? 'on' : ''} aria-pressed={now === id} data-tip={`Use only the ${n} pictures taken in this direction.`} onClick={() => (s.mosaicPass.value = id)}>
            {PASSES[id] ?? id}, {n}
          </button>
        ))}
        <button type="button" class={now === 'both' ? 'on' : ''} aria-pressed={now === 'both'} data-tip="Mix both directions. Fine on flat ground." onClick={() => (s.mosaicPass.value = 'both')}>
          Both
        </button>
      </div>
    </section>
  );
}

function CloudFilter({ sensor }: { sensor: Sensor }) {
  const m = s.mosaicSettings.value;
  const c = s.mosaicChoosing.value;
  return (
    <section>
      <h2>What to take out of each date</h2>
      <div class="chips" role="group" aria-label="What to take out of each date">
        {COVERS.map((k) => (
          <button key={k.id} type="button" class={m.remove[k.id] ? 'on' : ''} aria-pressed={m.remove[k.id]} data-tip={k.tip} onClick={() => set({ remove: { ...m.remove, [k.id]: !m.remove[k.id] } })}>
            {k.name}
          </button>
        ))}
      </div>
      <p class="small muted">{m.findMissed ? 'Uses the satellite’s own cloud map, and then compares the dates with each other to find what that map missed.' : 'Uses the satellite’s own cloud map.'}</p>
      <Papers list={[{ id: 'zhu', on: 'finding missed cloud by comparing dates' }, { id: 'zhang', on: 'telling haze from bright ground' }, sensor.id === 'sentinel2' ? { id: 'baetens', on: 'how good Sentinel-2’s cloud maps are' } : { id: 'foga', on: 'how good Landsat’s cloud maps are' }]} />
      <Prompt id="mosaic-strict" ask="How strict should I be with cloud?">
        <p>Two filters work together. The limit above skips whole dates. The choices here take cloud out of the dates that stay. Being strict gives cleaner pixels but fewer of them.</p>
        <Options
          items={[
            { label: 'Strict', why: 'Skips dates above 20% cloud and leaves a wide margin. For places with many clear days.', on: c.maxCloud === 20 && m.margin === 120, pick: () => (choose({ maxCloud: 20 }), set({ margin: 120 })) },
            { label: 'Balanced', why: 'Skips dates above 50% and leaves a 60 m margin. Where most people start.', on: c.maxCloud === 50 && m.margin === 60, pick: () => (choose({ maxCloud: 50 }), set({ margin: 60 })) },
            { label: 'Relaxed', why: 'Skips only dates above 80%. For the wet tropics, where a clear day is rare. Middle value copes best with this.', on: c.maxCloud === 80 && m.margin === 60, pick: () => (choose({ maxCloud: 80 }), set({ margin: 60 })) },
          ]}
        />
      </Prompt>
      <More name="mosaic-cloud" title="Finer cloud settings" tip="Margin around clouds, missed cloud, bright roofs, and how many clear dates to insist on.">
        <Slider id="mosaic-margin" label={`Margin around cloud: ${m.margin} m`} tip="Also takes out this much ground around each cloud and shadow, because their thin edges are easily missed." value={m.margin} min={0} max={300} step={20} low="None" high="300 m" onInput={(margin) => set({ margin })} />
        <Toggle id="mosaic-missed" label="Find cloud the satellite missed" tip="Compares each date with what is usual for that pixel. Whitish brightening is taken for cloud, and strong darkening in both infrared bands for shadow. Needs at least four clear dates. It can also take out short floods." on={m.findMissed} onChange={(findMissed) => set({ findMissed })} />
        <Toggle id="mosaic-specks" label="Keep small bright spots" tip="The satellite often mistakes bright roofs and pale ground for cloud. This keeps anything called cloud that is less than about 80 m across." on={m.keepSpecks} onChange={(keepSpecks) => set({ keepSpecks })} />
        <Slider id="mosaic-fewest" label={`Hide places with fewer than ${m.fewest} clear date${m.fewest === 1 ? '' : 's'}`} tip="Places seen clearly only once or twice may still hold haze. Raise this to hide them. You can show them again on the next screen." value={m.fewest} min={1} max={10} step={1} low="1" high="10" onInput={(fewest) => set({ fewest })} />
      </More>
    </section>
  );
}

function Detail({ sensor }: { sensor: Sensor }) {
  const now = s.mosaicSettings.value.coarser;
  const area = s.area.value!;
  return (
    <section>
      <h2>
        Detail <Hint tip="Larger pixels download faster. Make a quick one first to check your settings, then make it again in the finest detail. For finer detail still, choose a smaller area." />
      </h2>
      <div class="chips" role="group" aria-label="Detail">
        {([1, 2, 4] as const).map((by) => (
          <button key={by} type="button" class={now === by ? 'on' : ''} aria-pressed={now === by} data-tip={`${sayDetail(pixelOf(sensor, area, by))}.`} onClick={() => set({ coarser: by })}>
            {pixelOf(sensor, area, by)} m{by === 1 ? ', finest' : ''}
          </button>
        ))}
      </div>
    </section>
  );
}

function Run({ plan }: { plan: Plan }) {
  const n = plan.chosen.length;
  const { looks } = plan;
  const size = plan.megabytes >= 1000 ? `${(plan.megabytes / 1000).toFixed(1)} GB` : `${plan.megabytes < 95 ? Math.max(5, Math.round(plan.megabytes / 10) * 10) : Math.round(plan.megabytes / 50) * 50} MB`;
  const thin = looks && n > 1 && looks.worst < 4;
  return (
    <div class="run">
      {plan.waiting > 0 ? (
        <p class="small muted" role="status">
          Checking {plan.sensor.hasCloud ? 'cloud over your area' : 'the pictures'}, {plan.judged.length} of {plan.judged.length + plan.waiting}
        </p>
      ) : n === 0 ? (
        <p class="small">No dates fit. Allow more cloud, add months, or choose a longer period.</p>
      ) : (
        <p class="small muted">
          Roughly {size} to download.
          {looks && ` Most places get ${looks.usual} clear date${looks.usual === 1 ? '' : 's'}, and the cloudiest get ${looks.worst}.`}
          {thin && ' Allow more cloud or more dates to fill the thin places.'}
        </p>
      )}
      <Button kind="main" id="make-mosaic" disabled={plan.waiting > 0 || n === 0 || s.busy.value !== null} tip="Reads these dates and combines them into one picture. You can stop it at any time." onClick={() => void openMosaic()}>
        {n === 1 ? 'Open this date' : `Combine ${n} dates`}
      </Button>
    </div>
  );
}

/** Lets Compare set this mosaic against the same one from another year. */
export function SecondMosaic() {
  const src = s.source.value;
  const first = src?.type === 'mosaic' ? Number(src.from.slice(0, 4)) : new Date().getFullYear();
  const sensor = src?.type === 'mosaic' ? src.chosen[0].sensor : null;
  const oldest = Number(sensor?.since.slice(0, 4) ?? first);
  const newest = Number((sensor?.until ?? today()).slice(0, 4));
  const years = Array.from({ length: newest - oldest + 1 }, (_, i) => newest - i).filter((y) => y !== first);
  const [year, setYear] = useState(years.find((y) => y < first) ?? years[0]);
  if (src?.type !== 'mosaic') return null;
  const months = `${sayDate(src.from).replace(/ \d{4}$/, '')} to ${sayDate(src.to).replace(/ \d{4}$/, '')}`;
  return (
    <>
      <div class="field">
        <label for="mosaic-year">
          The same period in another year <Hint tip={`Uses the same settings and the same dates of the year (${months}), so that the seasons match.`} />
        </label>
        <select id="mosaic-year" value={year} data-tip="The year in which the other period begins." onChange={(e) => setYear(Number(e.currentTarget.value))}>
          {years.map((y) => (
            <option key={y} value={y}>
              Starting in {y}
            </option>
          ))}
        </select>
      </div>
      <Button id="second-mosaic" tip="Finds the pictures, filters the cloud and combines them, just as for your first mosaic." disabled={s.busy.value !== null} onClick={() => void openSecondMosaic(year)}>
        Make the same mosaic for {year}
      </Button>
    </>
  );
}
