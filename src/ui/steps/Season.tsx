import { batch } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { sayDate, sayMegabytes, sayShare, trim } from '../../core/describe';
import { pixelSizeM } from '../../core/geo';
import { cloudReading } from '../../core/papers';
import { usualInRow, type Season, type SeasonView } from '../../core/season';
import type { Cover } from '../../core/composite';
import { splitScreen } from '../../layers';
import {
  addSeasonFiles, changeSeasonFile, fileNotes, fileProblem, findDates, followed, FOLLOWED, inRowNow, openDay, periodAround, periodNow, searchKey,
  seasonAnySize, seasonByHand, seasonChoice, seasonChoosing, seasonCloud, seasonFiles, seasonFrom, seasonInRow, seasonMeasure, seasonPeriod, seasonPlan, seasonSearch, seasonSensor, seasonWidth, sensorNow, setPeriod, showSeason, sourceNow, VIEWS,
} from '../../season';
import { sensorById, type SensorId } from '../../sources/catalogue';
import { today } from '../../actions';
import * as s from '../../state';
import { middleOfMap } from '../MapView';
import { Papers } from '../Papers';
import { Button, Choice, Hint, Icon, Options, Prompt, Slider, Toggle, Waiting } from '../parts';
import { ByHand, Timeline } from '../Timeline';

/** Follows a place through many dates: the settings, the maps and the curve of any spot. */

const metresNow = (): number => pixelSizeM(seasonPlan.value!.grid).x;
const sayMetres = (m: number): string => `${m < 10 ? trim(m) : Math.round(m)} m`;

export function SeasonDates() {
  const key = searchKey.value;
  useEffect(() => {
    if (!key) return;
    const control = new AbortController();
    void findDates(control.signal);
    return () => control.abort();
  }, [key]);
  return (
    <>
      <Choice
        label="Where the dates come from"
        value={sourceNow.value}
        options={[
          { id: 'online', name: 'Online archive', note: 'found for you', tip: 'Finds dates of this place in the free archives. Only the few bands that the score needs are downloaded.' },
          { id: 'files', name: 'My own images', note: 'several GeoTIFFs', tip: 'Several images of this place from different dates, such as PlanetScope. They are read on this computer and never leave it.' },
        ]}
        onChange={(id) => (seasonFrom.value = id)}
      />
      {sourceNow.value === 'online' ? <Online /> : <OwnFiles />}
    </>
  );
}

function Online() {
  const plan = seasonPlan.value;
  const { from, to } = periodNow.value;
  const sensor = sensorNow.value;
  const c = seasonChoosing.value;
  const online = plan?.from === 'online' ? plan : null;
  const onSwitch = (id: string, on: boolean): void => void (seasonByHand.value = new Map([...seasonByHand.value, [id, on]]));
  return (
    <>
      <div class="field">
        <label for="season-sensor">Satellite</label>
        <select id="season-sensor" value={sensor.id} data-tip={`${sensor.tip} ${sensor.name} comes by ${sensor.every}.`} onChange={(e) => (seasonSensor.value = e.currentTarget.value as SensorId)}>
          {FOLLOWED.map((id) => {
            const x = sensorById(id);
            return (
              <option key={id} value={id}>
                {x.name}, {x.res} m, {x.every}
              </option>
            );
          })}
        </select>
      </div>
      <div class="row dates-row small">
        <label class="row" for="season-from">
          From <input id="season-from" type="date" value={from} max={today()} data-tip="The first day of the period to follow." onChange={(e) => setPeriod('from', e.currentTarget.value)} />
        </label>
        <label class="row" for="season-to">
          to <input id="season-to" type="date" value={to} max={today()} data-tip="The last day of the period to follow." onChange={(e) => setPeriod('to', e.currentTarget.value)} />
        </label>
      </div>
      {seasonSearch.value === 'searching' && <Waiting>Looking for dates</Waiting>}
      {online && online.judged.length > 0 && (
        <>
          <Timeline judged={online.judged} chosen={online.chosen} passed={online.passed} from={from} to={to} limit={sensor.hasCloud ? c.maxCloud : null} onSwitch={onSwitch} />
          {sensor.hasCloud && (
            <Slider id="season-cloud" label={`Skip dates with more than ${c.maxCloud}% cloud`} tip="Measured over your own area. On the dates that stay, cloud is still taken out pixel by pixel. Every clear look helps here, so be more generous than you would be with a single picture." value={c.maxCloud} min={0} max={100} step={5} low="Only clear dates" high="Any date" onInput={(maxCloud) => (seasonChoosing.value = { ...c, maxCloud })} />
          )}
          <label class="row small again" for="season-most">
            Most dates to use
            <select id="season-most" class="slim" value={c.most} data-tip="More dates follow the season more closely and take longer to download. The clearest date from each part of the period is taken first." onChange={(e) => (seasonChoosing.value = { ...c, most: Number(e.currentTarget.value) })}>
              {[10, 20, 30, 45, 60, 90].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <ByHand judged={online.judged} chosen={online.chosen} hasCloud={sensor.hasCloud} byHand={seasonByHand.value} use="to follow the season" onSwitch={onSwitch} onForget={() => (seasonByHand.value = new Map())} />
        </>
      )}
      {online && online.waiting > 0 && (
        <p class="small muted" role="status">
          Checking cloud over your area, {online.judged.length} of {online.judged.length + online.waiting}
        </p>
      )}
    </>
  );
}

/** How much will be fetched, right where the run is started. */
export function SeasonSize() {
  const plan = seasonPlan.value;
  if (plan?.from !== 'online' || plan.waiting > 0 || !plan.chosen.length) return null;
  return (
    <p class="small muted" id="season-size">
      Downloads about {sayMegabytes(plan.megabytes)} the first time, and hardly anything after that.
    </p>
  );
}

/** Many dates of a large image have to share the memory. */
export function SeasonPixels() {
  const plan = seasonPlan.value;
  if (!plan?.shared) return null;
  return (
    <p class="small muted" id="season-pixels">
      So many dates of an image this large are followed in {sayMetres(pixelSizeM(plan.grid).x)} pixels. For finer ones, use fewer dates, or focus on a smaller part in Look.
    </p>
  );
}

function OwnFiles() {
  const input = useRef<HTMLInputElement>(null);
  const files = seasonFiles.value;
  const pixel = files[0] && seasonPlan.value ? pixelSizeM(s.scene.value!.grid).x : 0;
  const finer = followed.value.nativeRes < pixel * 0.6;
  return (
    <>
      <Button id="add-dates" tip="Pick all the dates at once. For PlanetScope, pick the udm2 masks too, and each joins its image by name." onClick={() => input.current?.click()}>
        <Icon name="file" /> Add images from other dates
      </Button>
      <input
        ref={input}
        id="season-files"
        type="file"
        accept=".tif,.tiff,.gtiff,image/tiff"
        multiple
        hidden
        onChange={(e) => {
          const list = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          if (list.length) void addSeasonFiles(list);
        }}
      />
      {files.length > 0 && (
        <ul class="by-hand season-files">
          {files.map((f) => {
            const problem = fileProblem(f);
            return (
              <li key={f.id}>
                <input type="date" value={f.date ?? ''} max={today()} aria-label={`Date of ${f.image.name}`} data-tip="The day it was taken. Findspot reads it from the file name when it can." onChange={(e) => changeSeasonFile(f.id, { date: e.currentTarget.value || null })} />
                <span class="grow small" data-tip={f.image.name}>
                  <span class="name">{f.image.name}</span>
                  <span class={problem ? 'bad' : 'muted'}>{problem ?? (f.mask ? 'with its cloud mask' : 'no cloud mask')}</span>
                </span>
                {f.id !== 0 && (
                  <Button kind="quiet" tip={`Take ${f.image.name} out of the list. The file itself is not touched.`} onClick={() => changeSeasonFile(f.id, null)}>
                    ×
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {fileNotes.value.map((t) => (
        <p key={t} class="note small">
          {t}
        </p>
      ))}
      {finer && <p class="note small">Your images are finer than the open one, and they will be read with its larger pixels. Open one of them in Place first to keep their full detail.</p>}
      <Prompt id="season-planet" ask="How do I order dates from Planet?">
        <ul class="plain">
          <li>
            <strong>Surface reflectance</strong> (“SR” in the name), so that the light is comparable between dates.
          </li>
          <li>
            <strong>Harmonised to Sentinel-2,</strong> which evens out the differences between Planet’s many small satellites.
          </li>
          <li>
            <strong>Clipped to your area,</strong> so that the files stay small.
          </li>
          <li>
            <strong>With the UDM2 mask.</strong> It says where cloud and haze lie, and Findspot leaves those places out.
          </li>
          <li>
            <strong>One date every week or so</strong> through the growing season, and closer together where you expect marks.
          </li>
        </ul>
      </Prompt>
    </>
  );
}

/** What to look for in the dates. */
export function SeasonLooking() {
  const any = seasonAnySize.value;
  const width = seasonWidth.value;
  const plan = seasonPlan.value;
  if (!plan) return null;
  const n = plan.dates.length;
  const row = inRowNow.value;
  const metres = metresNow();
  return (
    <>
      <Choice
        label="What to look for"
        value={any ? 'any' : 'narrow'}
        options={[
          { id: 'narrow', name: 'Narrow marks', note: 'ditches, walls, roads', tip: 'Compares each pixel with the ground right beside it, so that whatever the whole field does falls away.' },
          { id: 'any', name: 'Places of any size', note: 'floods, burning, digging', tip: 'Compares each pixel with what is usual for it, whatever its neighbours do. Whole fields light up when they are harvested early or late.' },
        ]}
        onChange={(id) => (seasonAnySize.value = id === 'any')}
      />
      {!any && (
        <Slider id="season-width" label={`Marks up to ${sayMetres(width * metres)} wide`} tip="Each pixel is compared with the middle value of a square twice as wide as this around it. Keep it as narrow as your marks allow, because a wider square lets field edges in." value={width} min={1} max={10} step={1} low="Narrower" high="Wider" onInput={(v) => (seasonWidth.value = v)} />
      )}
      {n > 1 && (
        <Slider id="season-row" label={row === 1 ? 'Must show on any 1 clear date' : `Must show on ${row} clear dates in a row`} tip="A run is judged by its weakest date. With 1, a wisp of cloud can pass for a mark. More makes the map calmer, and misses marks that are gone sooner." value={row} min={1} max={Math.min(8, Math.max(2, n - 1))} step={1} low="Short-lived too" high="Only lasting" onInput={(v) => (seasonInRow.value = v)} />
      )}
    </>
  );
}

export function SeasonPrompts() {
  const plan = seasonPlan.value;
  if (!plan) return null;
  const metres = metresNow();
  const n = plan.dates.length;
  const about = followed.value;
  const has = (k: string): boolean => about.bands.some((b) => b.key === k);
  const now = seasonChoice()?.id;
  const score = (id: string, label: string, why: string) => ({ label, why, on: now === id, pick: () => void (seasonMeasure.value = id) });
  const near = periodAround(s.scene.value!, today());
  const year = (y: number) => ({ from: `${y}-01-01`, to: `${y}-12-31` < today() ? `${y}-12-31` : today() });
  const same = (p: { from: string; to: string }): boolean => p.from === periodNow.value.from && p.to === periodNow.value.to;
  const middle = Number((s.scene.value!.date ?? today()).slice(0, 4));
  const widths = [1, 2, 4].filter((w) => w * metres < 200);
  return (
    <>
      <Prompt id="season-score" ask="Which score should I follow?">
        <p>Choose what changes when your feature shows. The area’s curve afterwards says whether the score moves at all through the year.</p>
        <Options
          items={[
            ...(has('nir') ? [score('ndvi', 'Marks in crops or grass', 'Plant health. The usual choice, because plants over walls and ditches ripen and dry out at another time.')] : []),
            ...(has('rededge') ? [score('ndre', 'Marks in dense crops', 'Plant stress. Plant health levels off in thick growth, and the red edge keeps moving.')] : []),
            ...(has('swir1') ? [score('ndmi', 'Drought and damp', 'Moisture. Stress from drought often shows here before the plants turn pale.'), score('bsi', 'When the ground was bare', 'Bare ground. Its highest point is the time to look for marks in the soil.')] : []),
            ...(has('green') && has('nir') ? [score('ndwi', 'Floods and ponds', 'Open water. Choose “Places of any size” with it.')] : []),
            ...(about.kind === 'radar' ? [score('rvi', 'Growth, through cloud', 'Radar plant cover. It sees through cloud, and speckle hides anything narrow.'), score('rough', 'Floods and ploughing', 'Radar brightness. It drops sharply over still water.')] : []),
          ]}
        />
        <Papers list={[{ id: 'agapiouSeason', on: 'which bands and which weeks suit crop marks' }]} />
      </Prompt>
      {sourceNow.value === 'online' && (
        <Prompt id="season-period" ask="Which dates should I follow?">
          <p>Take in the whole growing season, with some weeks on both sides, because a mark is found by comparing it with the time when it was not there. Dry years are best: marks appear when plants run short of water.</p>
          <Options
            items={[
              { label: 'The year around my image', why: `${sayDate(near.from)} to ${sayDate(near.to)}.`, on: same(near), pick: () => void (seasonPeriod.value = null) },
              ...[middle, middle - 1, middle - 2].filter((y) => `${y}-04-01` < today() && year(y).to >= sensorNow.value.since).map((y) => ({ label: `All of ${y}`, why: y === middle ? 'The calendar year of your image.' : 'Another year. A real mark tends to come back in the same place.', on: same(year(y)), pick: () => void (seasonPeriod.value = year(y)) })),
            ]}
          />
          <p>If you know of a drought here, type its dates. In north-west Europe, the summers of 2018 and 2022 were very dry.</p>
          <Papers list={[{ id: 'agapiouSeason', on: 'how short the best time for crop marks is' }, { id: 'czajlik', on: 'why marks show on some soils and not on others' }]} />
        </Prompt>
      )}
      <Prompt id="season-size" ask="How wide are the marks I am after?">
        <p>One pixel here is {sayMetres(metres)}. A mark narrower than that still colours the pixels it crosses, only more faintly.</p>
        <Options
          items={widths.map((w, i) => ({
            label: `Up to ${sayMetres(w * metres)}`,
            why: ['Single walls and ditches, at the limit of what this image can show.', 'Roads, wide ditches and lines that cross the pixels at an angle. A good start.', 'Broad ditches, banks, old channels and building platforms.'][i],
            on: !seasonAnySize.value && seasonWidth.value === w,
            pick: () => batch(() => ((seasonAnySize.value = false), (seasonWidth.value = w))),
          }))}
        />
        <Papers list={[{ id: 'agapiouPixel', on: 'which pixel size suits buried features' }]} />
      </Prompt>
      <Prompt id="season-lasting" ask="How long must a mark last?">
        <p>Dates in a row are your safeguard against chance. Cloud, a passing shadow or a sprinkler touch one date, and a mark in the ground lasts for several.</p>
        <Options
          items={[
            { label: 'Leave it to the number of dates', why: `${usualInRow(n)} in a row for ${n} dates.`, on: seasonInRow.value === null, pick: () => void (seasonInRow.value = null) },
            { label: '2, for marks that are gone quickly', why: 'Catches a week or two if your dates are close together. Expect more false leads.', on: seasonInRow.value === 2, pick: () => void (seasonInRow.value = 2) },
            { label: '5, for a convincing map', why: 'Only what lasted for weeks. The faintest and shortest marks are lost.', on: seasonInRow.value === 5, pick: () => void (seasonInRow.value = 5) },
          ]}
        />
        <Papers list={[{ id: 'zhuForest', on: 'why several dates in a row make a change believable' }]} />
      </Prompt>
    </>
  );
}

const COVERS: { id: keyof Cover; name: string; tip: string }[] = [
  { id: 'cloud', name: 'Cloud', tip: 'Leaves out pixels that the cloud map calls cloud.' },
  { id: 'thin', name: 'Thin cloud', tip: 'Leaves out thin cloud and light haze, which you can partly see through.' },
  { id: 'shadow', name: 'Cloud shadow', tip: 'Leaves out ground darkened by a cloud’s shadow.' },
  { id: 'snow', name: 'Snow and ice', tip: 'Leaves out snow and ice.' },
];

export function SeasonFine() {
  const c = seasonCloud.value;
  const set = (part: Partial<typeof c>): void => void (seasonCloud.value = { ...c, ...part });
  if (followed.value.kind !== 'optical') return <p class="small muted">Radar sees through cloud, so there is nothing to leave out.</p>;
  return (
    <>
      <span class="label">What to take out of each date</span>
      <div class="chips" role="group" aria-label="What to take out of each date">
        {COVERS.map((k) => (
          <button key={k.id} type="button" class={c.remove[k.id] ? 'on' : ''} aria-pressed={c.remove[k.id]} data-tip={k.tip} onClick={() => set({ remove: { ...c.remove, [k.id]: !c.remove[k.id] } })}>
            {k.name}
          </button>
        ))}
      </div>
      <Slider id="season-margin" label={`Margin around cloud: ${c.margin} m`} tip="Also takes out this much ground around each cloud and shadow, because their thin edges are easily missed." value={c.margin} min={0} max={300} step={20} low="None" high="300 m" onInput={(margin) => set({ margin })} />
      <Toggle id="season-missed" label="Find cloud the satellite missed" tip="Compares each date with what is usual for that pixel, and takes whitish brightening for cloud. Switch it off if you follow snow, salt or fresh white sand." on={c.findMissed} onChange={(findMissed) => set({ findMissed })} />
      <Toggle id="season-specks" label="Keep small bright spots" tip="The satellite often mistakes bright roofs and pale ground for cloud. This keeps anything called cloud that is less than about 80 m across." on={c.keepSpecks} onChange={(keepSpecks) => set({ keepSpecks })} />
      <Papers list={cloudReading(sourceNow.value === 'online' ? sensorNow.value.id : undefined)} />
    </>
  );
}

// ---------- The result ----------

const SHELVES: { title: string; tip: string; views: SeasonView[] }[] = [
  { title: 'Marks that came and went', tip: 'Places that stood out from the ground around them for some dates in a row, and were ordinary the rest of the time.', views: ['either', 'up', 'down', 'when'] },
  { title: 'The whole period', tip: 'How each place rose and fell, from a smooth curve through its clear dates.', views: ['swing', 'high', 'low', 'parts'] },
  { title: 'Single dates', tip: 'The score as it was on one day.', views: ['date'] },
];

/** Which map of the season is showing, and what belongs to it. */
export function SeasonViews({ x }: { x: Season }) {
  return (
    <section class="season-views">
      {SHELVES.map((shelf) => (
        <div key={shelf.title}>
          <p class="small muted">
            {shelf.title} <Hint tip={shelf.tip} />
          </p>
          <div class="chips" role="radiogroup" aria-label={shelf.title}>
            {shelf.views.map((v) => (
              <button key={v} id={`season-${v}`} type="button" role="radio" aria-checked={x.shown === v} class={x.shown === v ? 'on' : ''} data-tip={VIEWS[v].tip} onClick={() => showSeason({ shown: v })}>
                {VIEWS[v].name}
              </button>
            ))}
          </div>
        </div>
      ))}
      {x.shown === 'date' && <OneDate x={x} />}
      {x.shown === 'when' && (
        <Slider id="season-strongest" label={`Showing the strongest ${sayShare(x.strongest)}`} tip="Slide left to keep only the places that stood out most." value={x.strongest} min={0.02} max={0.4} step={0.02} low="Fewer" high="More" onInput={(strongest) => showSeason({ strongest })} />
      )}
    </section>
  );
}

function OneDate({ x }: { x: Season }) {
  const last = x.looks.length - 1;
  const go = (day: number): void => showSeason({ day: Math.max(0, Math.min(last, day)) });
  const waiting = useRef(0);
  const look = x.looks[x.day];
  const clear = x.values[x.day].reduce((n, v) => n + (v === v ? 1 : 0), 0) / x.values[x.day].length;
  return (
    <div class="one-date">
      <div class="row between">
        <Button id="day-before" tip="The date before this one." disabled={x.day === 0} onClick={() => go(x.day - 1)}>
          <Icon name="back" />
        </Button>
        <strong role="status">{sayDate(look.date)}</strong>
        <Button id="day-after" tip="The date after this one." disabled={x.day === last} onClick={() => go(x.day + 1)}>
          <Icon name="forward" />
        </Button>
      </div>
      <Slider
        id="season-day"
        label={`Date ${x.day + 1} of ${last + 1}, ${sayShare(clear)} clear`}
        tip="Slide through the dates to watch places come and go. The colours mean the same on every date."
        value={x.day}
        min={0}
        max={last}
        step={1}
        onInput={(day) => {
          // However fast the slider moves, the map is redrawn once per frame at most.
          cancelAnimationFrame(waiting.current);
          waiting.current = requestAnimationFrame(() => go(day));
        }}
      />
      <Toggle id="season-beside" label="Compare with the ground beside it" tip="Shows how far each pixel lies above or below its surroundings on this date. Thin lines come out much more clearly." on={x.beside} onChange={(beside) => showSeason({ beside })} />
      <SeePicture x={x} />
    </div>
  );
}

function SeePicture({ x }: { x: Season }) {
  return (
    <Button
      id="see-day"
      tip="Opens the picture itself from this date, on the left of a split screen. It also becomes the second date for Compare."
      disabled={s.busy.value !== null}
      onClick={() =>
        void openDay(x, x.day, () => {
          splitScreen(s.divider.value ?? middleOfMap());
          s.sides.value = { left: 'second', right: 'results' };
        })
      }
    >
      <Icon name="split" /> See the picture of this day
    </Button>
  );
}

/** Questions about a finished season. */
export function SeasonResultPrompts() {
  return (
    <>
      <Prompt id="season-read" ask="How do I tell a buried feature from a field edge?">
        <ul class="plain">
          <li>
            <strong>Look at where it runs.</strong> A buried road or ditch pays no attention to today’s fields, and crosses from one to the next.
          </li>
          <li>
            <strong>Look at when it showed.</strong> Marks from drought come in a dry spell while the crop is still growing. Something that shows at harvest or ploughing is the farmer’s work.
          </li>
          <li>
            <strong>Compare two curves.</strong> Click the mark, and then the crop just beside it. Over a ditch the crop stays green for longer, and over a wall it fades sooner. The two run together before and after.
          </li>
          <li>
            <strong>Try another year.</strong> The crop changes and the ditch stays, so a real one can come back in the same place.
          </li>
        </ul>
        <Papers list={[{ id: 'agapiouSeason', on: 'the short time in which crop marks are clearest' }, { id: 'agapiouPhenology', on: 'curves over a buried fort and the field around it' }]} />
      </Prompt>
      <Prompt id="season-map" ask="Which of these maps should I look at?">
        <ul class="plain">
          <li>
            <strong>Lower, then Higher.</strong> They separate what tends to be walls and roads from what tends to be ditches and pits.
          </li>
          <li>
            <strong>When.</strong> Parts of one feature share a colour, and chance specks do not.
          </li>
          <li>
            <strong>Step through the dates</strong> once you know when. The best single date often shows a mark more plainly than any summary.
          </li>
          <li>
            <strong>Change and Low time</strong> for the fields themselves: what was grown, and when the soil lay open.
          </li>
        </ul>
        <Papers list={[{ id: 'timesat', on: 'what can be read from the curve of a year' }]} />
      </Prompt>
    </>
  );
}
