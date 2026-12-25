import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { checkInView, chooseSource, currentRange, forgetSearch, openCandidate, pickFile, search, setDate, today } from '../../actions';
import { list as sayList, sayCloud, sayDate, sayKm, sayShare, MONTHS } from '../../core/describe';
import type { LngLatBox, SensorKind } from '../../core/types';
import { areaThumbnail, bandNames, clearByMonth, narrow, previewUrl, reaches, sceneFacts, SENSORS, sensorById, yearsOf, type Candidate, type Sensor, type SensorId, type SortBy } from '../../sources/catalogue';
import * as s from '../../state';
import { Button, Hint, Icon, More, Options, Prompt, Slider, Waiting } from '../parts';
import { LargeArea } from './Detail';
import { MosaicPanel } from './Mosaic';

export function ImageStep() {
  return s.sourceChosen.value ? <Scenes /> : <Sources />;
}

// ---------- Every source ----------

const KINDS: { kind: SensorKind; title: string }[] = [
  { kind: 'optical', title: 'Colour and infrared' },
  { kind: 'radar', title: 'Radar' },
  { kind: 'elevation', title: 'Elevation' },
];

const sayRes = (m: number): string => (m === 1 ? '1 m or finer' : `${m} m`);
const archiveNames = (sensor: Sensor): string => sensor.archives[0].name;

function Sources() {
  const file = useRef<HTMLInputElement>(null);
  const area = s.area.value;
  const openNow = s.scene.value?.sensorId;
  return (
    <>
      <h1>Choose a source</h1>
      <p class="muted small">All free, with no account. The figure is the size of one pixel on the ground.</p>
      <div class="prompts">
        <WhichSource />
        <HowSmall />
      </div>
      {KINDS.map(({ kind, title }) => (
        <section key={kind} class="shelf">
          <h2>{title}</h2>
          <ul class="sources">
            {SENSORS.filter((x) => x.kind === kind).map((x) => {
              const here = !area || reaches(x, area);
              return (
                <li key={x.id}>
                  <button type="button" data-source={x.id} aria-disabled={!here || undefined} data-tip={here ? x.tip : `${x.name} has no pictures of this area. ${x.within!.name}.`} onClick={() => here && chooseSource(x.id)}>
                    <span class="row between">
                      <strong>{x.name}</strong>
                      <span class="figure">{sayRes(x.res)}</span>
                    </span>
                    <span>{x.plain}</span>
                    <span class="small muted">
                      {x.provider}. From {archiveNames(x)}. {x.hasDates ? yearsOf(x) : 'One edition'}
                      {x.within && `. ${x.within.name}`}.
                    </span>
                    {openNow === x.id && <span class="tag">Open now</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <section class="shelf">
        <h2>Your computer</h2>
        <ul class="sources">
          <li>
            <button type="button" data-tip="Opens a GeoTIFF from your computer. It is never uploaded." onClick={() => file.current?.click()}>
              <span class="row between">
                <strong>Your own image</strong>
                <span class="figure">Any</span>
              </span>
              <span>PlanetScope, Maxar, drone or any other GeoTIFF</span>
              <span class="small muted">Read on this computer and never uploaded.</span>
              {openNow?.startsWith('file-') && <span class="tag">Open now</span>}
            </button>
          </li>
        </ul>
        <input
          ref={file}
          id="own-image-2"
          type="file"
          accept=".tif,.tiff,.gtiff,image/tiff"
          hidden
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (f) void pickFile(f);
          }}
        />
      </section>
    </>
  );
}

function WhichSource() {
  const go = (id: SensorId) => () => chooseSource(id);
  const us = s.area.value !== null && reaches(sensorById('naip'), s.area.value);
  return (
    <Prompt id="which-source" ask="Which source suits my question?">
      <p>Specialists start from what must be visible: how small it is, when it happened, and whether colour, texture or height gives it away.</p>
      <Options
        items={[
          { label: 'Plants, soil, water or land cover', why: 'Sentinel-2. It has infrared light, which separates these far better than colour alone, and a new picture every few days.', pick: go('sentinel2') },
          { label: 'How a place changed over decades', why: 'Landsat 4, 5, 8 and 9. Coarser, but made to be comparable since 1982.', pick: go('landsat') },
          { label: 'The land before 1982', why: 'Landsat MSS, from 1972. Coarse and with three kinds of light, but nothing else free in colour goes back so far.', pick: go('landsatMss') },
          { label: 'It is nearly always cloudy there', why: 'Sentinel-1 radar. Cloud does not matter to it. Use it for water, flooding, clearance and buildings.', pick: go('sentinel1') },
          { label: 'Terraces, banks and old river courses', why: 'Copernicus elevation. At 30 m it shows large earthworks and landforms, so look for lidar of your area for anything smaller.', pick: go('dem') },
          ...(us ? [{ label: 'Something only a few metres wide', why: 'NAIP aerial photos, since your area is in the United States.', pick: go('naip') }] : []),
        ]}
      />
      {!us && <p>For something only a few metres wide, open your own image, such as PlanetScope, Maxar or a drone survey. No free source is that sharp here.</p>}
    </Prompt>
  );
}

function HowSmall() {
  return (
    <Prompt id="how-small" ask="How small a thing can each one show?">
      <p>As a rule of thumb, something must be about three pixels wide before you can recognise its form. A long line, such as a road or canal, can show when it is narrower than one pixel if it differs strongly from the ground beside it.</p>
      <dl>
        {([['NAIP', 1], ['PlanetScope (your own)', 3], ['Sentinel-1 and 2', 10], ['Landsat and elevation', 30], ['Landsat MSS', 60]] as const).map(([name, m]) => (
          <>
            <dt>{name}</dt>
            <dd>about {sayKm((m * 3) / 1000)} across</dd>
          </>
        ))}
      </dl>
    </Prompt>
  );
}

// ---------- The scenes of one source ----------

const SPANS = [
  { id: 'recent', name: '3 months', tip: 'The past three months.' },
  { id: 'year', name: '1 year', tip: 'The past year, so every season is there once.' },
  { id: 'three', name: '3 years', tip: 'The past three years.' },
  { id: 'all', name: 'All years', tip: 'Everything in the archive. This can take a few seconds.' },
] as const;

const SORTS: { id: SortBy; name: string }[] = [
  { id: 'best', name: 'Best first' },
  { id: 'newest', name: 'Newest first' },
  { id: 'oldest', name: 'Oldest first' },
  { id: 'clearest', name: 'Clearest first' },
];

const MODES = [
  { id: 'single', name: 'One date', tip: 'Choose a single picture from the list.' },
  { id: 'mosaic', name: 'Mosaic of a period', tip: 'Average many dates into one picture, with the cloud taken out.' },
] as const;

/** Pictures must line up to be combined, and the oldest Landsats do not. */
const canBlend = (sensor: Sensor): boolean => sensor.hasDates && sensor.id !== 'landsatMss';

function Scenes() {
  const sensor = sensorById(s.sensorId.value);
  const range = s.dateRange.value;
  const dates = currentRange();
  const ready = s.area.value !== null;
  const local = s.source.value?.type === 'file';
  const mosaic = s.imageMode.value === 'mosaic' && canBlend(sensor);

  useEffect(() => {
    if (ready && !s.candidates.value && s.searchState.value.state === 'idle') void search();
  }, [s.sensorId.value, range.preset, range.from, range.to, s.area.value, s.candidates.value]);

  return (
    <>
      <button type="button" class="back" data-tip="Go back to the full list of sources." onClick={() => (s.sourceChosen.value = false)}>
        <Icon name="back" /> All sources
      </button>
      <div>
        <h1>{sensor.name}</h1>
        <SourceLine sensor={sensor} />
      </div>
      {sensor.caution && <p class="explain small">{sensor.caution}</p>}
      {local && <p class="small muted">You have {s.isPractice.value ? 'the practice image' : 'your own image'} open. Opening a picture here replaces it.</p>}
      {sensor.hasDates && (
        <div class="chips" role="group" aria-label="One date or many">
          {MODES.map((m) => {
            const on = mosaic === (m.id === 'mosaic');
            const open = m.id === 'single' || canBlend(sensor);
            return (
              <button type="button" key={m.id} class={on ? 'on' : ''} aria-pressed={on} aria-disabled={!open || undefined} data-tip={open ? m.tip : 'Not for this source. Its pictures can sit a kilometre apart, so a mosaic would only blur them.'} onClick={() => open && (s.imageMode.value = m.id)}>
                {m.name}
              </button>
            );
          })}
        </div>
      )}
      {sensor.hasDates && (
        <section class="filters">
          <div class="row dates-row">
            {(['from', 'to'] as const).map((k) => (
              <label key={k} class="grow small row" for={`date-${k}`}>
                {k === 'from' ? 'From' : 'To'}
                <input id={`date-${k}`} type="date" min={sensor.since} max={today()} value={dates[k]} data-tip={k === 'from' ? 'First day to list.' : 'Last day to list.'} onChange={(e) => setDate(k, e.currentTarget.value)} />
              </label>
            ))}
          </div>
          <div class="chips" role="group" aria-label="Quick spans">
            {SPANS.filter((x) => !sensor.until || x.id === 'all').map((x) => (
              <button
                type="button"
                key={x.id}
                class={range.preset === x.id ? 'on' : ''}
                aria-pressed={range.preset === x.id}
                data-tip={x.tip}
                onClick={() => {
                  s.dateRange.value = { ...range, preset: x.id };
                  forgetSearch();
                }}
              >
                {x.name}
              </button>
            ))}
          </div>
          <Months />
          {sensor.hasCloud && !mosaic && (
            <Slider
              id="max-cloud"
              inline
              label={s.maxCloud.value >= 100 ? 'Any cloud' : `Up to ${s.maxCloud.value}% cloud`}
              tip="Hides pictures with more cloud than this. It goes by cloud over your own area where Findspot has checked it, and by the whole scene elsewhere."
              min={0}
              max={100}
              step={5}
              value={s.maxCloud.value}
              onInput={(v) => (s.maxCloud.value = v)}
            />
          )}
          {!mosaic && (
            <div class="prompts side">
              <WhichSeason sensor={sensor} />
              {sensor.hasCloud && <HowCloudy />}
              {sensor.kind === 'radar' && <WhichPass />}
            </div>
          )}
        </section>
      )}
      {mosaic && s.candidates.value?.length ? <MosaicPanel /> : <Results />}
    </>
  );
}

function SourceLine({ sensor }: { sensor: Sensor }) {
  const archive = s.candidates.value?.[0]?.archive ?? sensor.archives[0];
  return (
    <>
      <p class="small muted">
        {sensor.provider}, read from {archive.name}. {sayRes(sensor.res)}.
      </p>
      <More name="about-source" title="About this source" tip="Bands, dates, how often it comes, and where it is described in full.">
        <dl>
          <dt>Read from</dt>
          <dd>
            {archive.name} ({archive.host})
          </dd>
          <dt>Bands</dt>
          <dd>{sayList(bandNames(sensor))}</dd>
          <dt>Dates</dt>
          <dd>{sensor.hasDates ? `${yearsOf(sensor)}, ${sensor.every}` : 'One edition'}</dd>
          <dt>Values</dt>
          <dd>{UNITS[sensor.units]}</dd>
          {sensor.archives.length > 1 && (
            <>
              <dt>In reserve</dt>
              <dd>
                {sensor.archives[1].name} ({sensor.archives[1].host}), if the first does not answer
              </dd>
            </>
          )}
          <dt>In full</dt>
          <dd>
            <a href={sensor.about} target="_blank" rel="noreferrer" data-tip="Opens the archive’s own description in a new tab.">
              {sensor.archives.at(-1)!.collection}
            </a>
          </dd>
        </dl>
      </More>
    </>
  );
}

export const UNITS: Record<Sensor['units'], string> = {
  reflectance: 'Surface reflectance, comparable between dates',
  raw: 'Raw brightness, not calibrated',
  decibels: 'Radar echo in decibels',
  metres: 'Metres above sea level',
};

/** Twelve switches that double as a small chart of when this place is usually clear. */
function Months() {
  const list = s.candidates.value;
  const picked = s.months.value;
  const counts = useMemo(() => clearByMonth(list ?? []), [list]);
  const cloud = sensorById(s.sensorId.value).hasCloud;
  const most = Math.max(1, ...counts.map((m) => (cloud ? m.clear : m.all)));
  const toggle = (m: number): void => void (s.months.value = picked.includes(m) ? picked.filter((x) => x !== m) : [...picked, m].sort((a, b) => a - b));
  return (
    <div class="field">
      <div class="row between">
        <span class="label small">
          {picked.length ? `Only ${sayList(picked.map((m) => MONTHS[m - 1].slice(0, 3)))}` : 'Any month'}{' '}
          <Hint tip={cloud ? 'Click months to list only those. The bars show how many mostly clear pictures each month has in the dates above.' : 'Click months to list only those. The bars show how many pictures each month has in the dates above.'} />
        </span>
        {picked.length > 0 && (
          <button type="button" class="link small" data-tip="List every month again." onClick={() => (s.months.value = [])}>
            Any month
          </button>
        )}
      </div>
      <div class="months" role="group" aria-label="Months to list">
        {MONTHS.map((name, i) => {
          const { all, clear } = counts[i];
          return (
            <button type="button" key={name} class={picked.includes(i + 1) ? 'on' : ''} aria-pressed={picked.includes(i + 1)} aria-label={name} data-tip={list ? `${name}: ${all} picture${all === 1 ? '' : 's'}${cloud ? `, ${clear} mostly clear` : ''}.` : name} onClick={() => toggle(i + 1)}>
              <span class="bar-room" aria-hidden="true">
                <i style={{ height: `${((cloud ? clear : all) / most) * 100}%` }} />
              </span>
              {name[0]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function WhichSeason({ sensor }: { sensor: Sensor }) {
  const list = s.candidates.value;
  const counts = clearByMonth(list ?? []);
  const best = Math.max(...counts.map((m) => m.clear));
  const clearest = counts.flatMap((m, i) => (best > 0 && m.clear >= best * 0.7 ? [i] : []));
  return (
    <Prompt id="season" ask="Which season?">
      <p>Season often decides whether a feature shows at all, so specialists choose it before they choose a date.</p>
      <ul class="plain">
        {sensor.kind === 'radar' ? (
          <>
            <li>Floods and wet ground: the wet season, next to a dry month for comparison.</li>
            <li>Buildings and bare ground: the dry season, when crops are low.</li>
          </>
        ) : (
          <>
            <li>Marks in crops over buried walls or ditches: while crops are growing, above all in a dry spell, when stressed plants show first.</li>
            <li>Marks in soil: just after harvest or ploughing, when the ground is bare.</li>
            <li>Ground under trees: when the leaves are down, if they fall there.</li>
            <li>Change between years: the same month in each year.</li>
          </>
        )}
      </ul>
      {sensor.hasCloud && clearest.length > 0 && clearest.length < 9 && (
        <>
          <p>Here, the most clear pictures come in {sayList(clearest.map((i) => MONTHS[i]))}. Clear sky is not a reason by itself, so check that the feature could show then.</p>
          <Options items={[{ label: `List only ${sayList(clearest.map((i) => MONTHS[i].slice(0, 3)))}`, why: 'Keeps the clearest months in view.', pick: () => (s.months.value = clearest.map((i) => i + 1)), on: s.months.value.join() === clearest.map((i) => i + 1).join() }]} />
        </>
      )}
    </Prompt>
  );
}

function HowCloudy() {
  const pick = (v: number) => ({ pick: () => void (s.maxCloud.value = v), on: s.maxCloud.value === v });
  return (
    <Prompt id="how-cloudy" ask="How much cloud is too much?">
      <p>The figure that matters is cloud over your own area. A scene is over 100 km wide, so one that is 40% cloudy can be perfectly clear where you are looking, and one at 5% can hide your site.</p>
      <Options
        items={[
          { label: 'At most 10%', why: 'For Group, Teach and Shapes, which read every pixel. Thin cloud and shadow turn into classes of their own.', ...pick(10) },
          { label: 'At most 40%', why: 'For looking by eye, or where clear days are rare. Look at the small picture before you open it.', ...pick(40) },
          { label: 'Show them all', why: 'When the date matters more than the weather, such as just after an event.', ...pick(100) },
        ]}
      />
      <p>Findspot leaves out the cloud and shadow it knows about. Thin haze often gets past that, so trust your eyes too.</p>
    </Prompt>
  );
}

function WhichPass() {
  return (
    <Prompt id="which-pass" ask="What do ascending and descending mean?">
      <p>The radar looks sideways, from the west on one pass and from the east on the other. Slopes and walls facing it look bright. To compare two dates, use the same direction and the same orbit number, or the change you see may only be the change of view.</p>
    </Prompt>
  );
}

function Results() {
  const st = s.searchState.value;
  const list = s.candidates.value;
  const sensor = sensorById(s.sensorId.value);
  const [shown, setShown] = useState(8);
  // The order holds still while cloud figures arrive, so that no picture moves away from under the pointer.
  const order = useMemo(() => narrow(list ?? [], { months: s.months.value, maxCloud: s.maxCloud.value, sort: s.sortBy.value }).map((c) => c.id), [s.searchCount.value, list === null, s.months.value, s.maxCloud.value, s.sortBy.value]);
  useEffect(() => setShown(8), [order]);
  const byId = useMemo(() => new Map((list ?? []).map((c) => [c.id, c])), [list]);
  const view = order.slice(0, shown).flatMap((id) => byId.get(id) ?? []);
  useEffect(() => void checkInView(view), [order, shown]);

  if (st.state === 'searching') {
    const scenes = st.found && `Found ${st.found.toLocaleString('en-GB')} scene${st.found === 1 ? '' : 's'}`;
    return (
      <section>
        <Waiting>{!scenes ? `Asking ${archiveNames(sensor)} for pictures` : st.checking ? `${scenes}. Checking cloud over your area` : `${scenes} so far`}</Waiting>
        <PicturesToCome />
      </section>
    );
  }
  if (st.state === 'failed') {
    return (
      <div class="problem" role="alert">
        <p>{st.message}</p>
        <Button tip="Ask the archive again." onClick={() => void search()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!list) return null;
  if (list.length === 0) return <p>No pictures of your area {sensor.hasDates ? 'between these dates. Try a longer span, or another source.' : 'in this source. Try another one.'}</p>;
  return (
    <section>
      <LargeArea />
      <div class="row between">
        <h2>
          {order.length === list.length ? `${list.length.toLocaleString('en-GB')} picture${list.length === 1 ? '' : 's'}` : `${order.length.toLocaleString('en-GB')} of ${list.length.toLocaleString('en-GB')} pictures`}{' '}
          <Hint tip="One picture is everything the satellite took of your area on one pass. Neighbouring tiles are joined for you." />
        </h2>
        {list.length > 1 && (
          <select id="sort" class="slim" aria-label="Order" data-tip="Best puts clear, recent pictures that cover your whole area first." value={s.sortBy.value} onChange={(e) => (s.sortBy.value = e.currentTarget.value as SortBy)}>
            {SORTS.filter((x) => sensor.hasCloud || x.id !== 'clearest').map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {order.length === 0 && (
        <div class="note">
          <p>None match these months and this much cloud.</p>
          <Button
            tip="Lists every month and any amount of cloud again."
            onClick={() => {
              s.months.value = [];
              s.maxCloud.value = 100;
            }}
          >
            Show them all
          </Button>
        </div>
      )}
      <CandidateList list={view} onPick={(c) => void openCandidate(c)} />
      {order.length > shown && (
        <Button kind="quiet" tip={`Lists the next ones. ${(order.length - shown).toLocaleString('en-GB')} are still to come.`} onClick={() => setShown(shown + 20)}>
          Show more
        </Button>
      )}
    </section>
  );
}

/** Takes the place of the pictures while they are searched for. */
export function PicturesToCome({ count = 4 }: { count?: number }) {
  return (
    <ul class="pictures to-come" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} style={{ '--turn': i }}>
          <span class="thumb" />
          <span class="grow">
            <i />
            <i />
            <i />
          </span>
        </li>
      ))}
    </ul>
  );
}

export function CandidateList({ list, onPick, badge }: { list: Candidate[]; onPick: (c: Candidate) => void; badge?: string }) {
  const src = s.source.value;
  const open = src?.type === 'archive' ? src.candidate.id : null;
  return (
    <ul class="pictures">
      {list.map((c, i) => (
        <li key={c.id}>
          <button type="button" data-tip={`Opens this picture on the map. Scene ${c.items.map((it) => it.id).join(' and ')}.`} onClick={() => onPick(c)}>
            <Thumb c={c} />
            <span class="grow">
              <strong>{c.date ? sayDate(c.date) : c.sensor.name}</strong>
              <span class="small muted">{sayConditions(c) || 'Covers your whole area'}</span>
              <span class="fine muted">{sceneFacts(c).join(', ')}</span>
              {i === 0 && badge && list.length > 1 && <span class="tag">{badge}</span>}
              {c.id === open && <span class="tag">Open now</span>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function sayConditions(c: Candidate): ComponentChildren {
  return [
    c.localCloud !== undefined ? `${sayCloud(c.localCloud)} here (${sayShare(c.localCloud / 100)})` : c.cloud !== null ? `${sayCloud(c.cloud)} in the wider scene (${Math.round(c.cloud)}%)` : null,
    c.coverage < 0.97 ? `covers ${Math.round(c.coverage * 100)}% of your area` : null,
  ]
    .filter(Boolean)
    .join(', ');
}

const thumbs = new Map<string, Promise<ImageData | null>>();

function Thumb({ c }: { c: Candidate }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const area = s.area.value as LngLatBox;
  const ready = c.archive.colourAsset !== undefined;
  useEffect(() => {
    if (!ready) return;
    let live = true;
    const key = `${c.id}|${area.join()}`;
    if (!thumbs.has(key)) thumbs.set(key, areaThumbnail(c, area).catch(() => null));
    void thumbs.get(key)!.then((img) => {
      if (!live || !ref.current) return;
      if (img) ref.current.getContext('2d')!.putImageData(img, 0, 0);
      ref.current.classList.add('ready');
    });
    return () => {
      live = false;
    };
  }, [c.id]);
  if (ready) return <canvas ref={ref} class="thumb" width="96" height="72" aria-hidden="true" />;
  const drawn = previewUrl(c, area);
  if (!drawn || failed) return <span class={`thumb plain ${c.sensor.kind}`} aria-hidden="true" />;
  return <img class="thumb" src={drawn} alt="" width="96" height="72" loading="lazy" onLoad={(e) => e.currentTarget.classList.add('ready')} onError={() => setFailed(true)} />;
}
