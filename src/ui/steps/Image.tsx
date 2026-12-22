import { useEffect, useRef, useState } from 'preact/hooks';
import { areaThumbnail, SENSORS, type Candidate, type SensorId } from '../../sources/catalogue';
import { openCandidate, search, today } from '../../actions';
import { sayCloud, sayDate, sayDetail, sayShare } from '../../core/describe';
import type { LngLatBox } from '../../core/types';
import * as s from '../../state';
import { Button, Choice, Hint } from '../parts';
import { MosaicPanel } from './Mosaic';

const RANGES = [
  { id: 'recent', name: 'Past 3 months', tip: 'The newest pictures only.' },
  { id: 'year', name: 'Usual span', tip: 'A sensible stretch of time for this satellite, normally the past year.' },
  { id: 'three', name: 'Past 3 years', tip: 'More pictures to choose from, including other seasons.' },
  { id: 'custom', name: 'Choose dates', tip: 'Pick your own start and end dates.' },
] as const;

export function ImageStep() {
  const sensor = SENSORS.find((x) => x.id === s.sensorId.value)!;
  const range = s.dateRange.value;
  const local = s.source.value?.type === 'file';
  const ready = s.area.value !== null;

  useEffect(() => {
    // Search straight away so the user meets pictures, not a form.
    if (ready && !s.candidates.value && s.searchState.value.state === 'idle' && !(range.preset === 'custom' && !(range.from && range.to))) void search();
  }, [s.sensorId.value, range.preset, range.from, range.to, s.area.value, s.candidates.value]);

  const reset = (): void => {
    s.candidates.value = null;
    s.searchState.value = { state: 'idle' };
  };
  return (
    <>
      <h1>Which picture of it?</h1>
      {local && (
        <p class="small muted">
          You are using {s.isPractice.value ? 'the practice image' : 'your own image'}. You can carry on with it, or choose a satellite picture of the same place below.
        </p>
      )}
      <Choice<SensorId>
        label="Kind of picture"
        value={s.sensorId.value}
        options={SENSORS.map((x) => ({ id: x.id, name: x.plain, note: x.name, tip: x.tip, badge: x.id === 'sentinel2' ? 'Good place to start' : undefined }))}
        onChange={(id) => {
          s.sensorId.value = id;
          reset();
        }}
      />
      <p class="small muted">{sayDetail(sensor.res)}.</p>
      {sensor.hasDates && (
        <div class="field">
          <label for="when">
            When <Hint tip="Season matters. Crop marks, bare fields and floods each show at certain times of year." />
          </label>
          <select
            id="when"
            data-tip="How far back to look for pictures."
            value={range.preset}
            onChange={(e) => {
              s.dateRange.value = { ...range, preset: e.currentTarget.value as typeof range.preset };
              reset();
            }}
          >
            {RANGES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          {range.preset === 'custom' && (
            <div class="row">
              {(['from', 'to'] as const).map((k) => (
                <label key={k} class="grow small">
                  {k === 'from' ? 'From' : 'To'}
                  <input
                    id={`date-${k}`}
                    type="date"
                    max={today()}
                    value={range[k]}
                    data-tip={k === 'from' ? 'Earliest date to look for.' : 'Latest date to look for.'}
                    onChange={(e) => {
                      s.dateRange.value = { ...range, [k]: e.currentTarget.value };
                      reset();
                    }}
                  />
                </label>
              ))}
            </div>
          )}
        </div>
      )}
      <Choice
        label="One date or many"
        value={s.imageMode.value}
        options={[
          { id: 'single', name: 'One date', tip: 'Choose a single picture from the list.' },
          { id: 'mosaic', name: 'Mosaic of a period', tip: 'Combine many dates into one picture, with cloud taken out.' },
        ]}
        onChange={(id) => (s.imageMode.value = id)}
      />
      {s.imageMode.value === 'mosaic' && s.candidates.value ? <MosaicPanel /> : <Results />}
    </>
  );
}

function Results() {
  const st = s.searchState.value;
  const list = s.candidates.value;
  const [shown, setShown] = useState(6);
  useEffect(() => setShown(6), [list]);
  if (st.state === 'searching') return <p class="muted" role="status">Looking for pictures of this place</p>;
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
  if (list.length === 0) return <p>No pictures found here for these dates. Try a longer span, or another kind of picture above.</p>;
  return (
    <>
      <p class="small muted">
        {list.length === 1 ? 'One picture.' : `${list.length} pictures, ${list[0].cloud === null ? 'recent' : 'clear and recent'} ones first.`}{' '}
        {list[0].cloud !== null && <Hint tip="Findspot checks the first pictures for cloud and shadow over your own area. Where it says “wider scene”, the figure is for the whole satellite scene, which is far larger. Scenes with 85% cloud or more are left out." />}
      </p>
      <CandidateList list={list.slice(0, shown)} onPick={(c) => void openCandidate(c)} suggestFirst />
      {list.length > shown && (
        <Button kind="quiet" tip="Show more pictures from the same search." onClick={() => setShown(shown + 8)}>
          Show more
        </Button>
      )}
    </>
  );
}

export function CandidateList({ list, onPick, suggestFirst, suggestText = 'Good place to start' }: { list: Candidate[]; onPick: (c: Candidate) => void; suggestFirst?: boolean; suggestText?: string }) {
  return (
    <ul class="pictures">
      {list.map((c, i) => (
        <li key={c.id}>
          <button type="button" data-tip="Open this picture on the map." onClick={() => onPick(c)}>
            <Thumb c={c} />
            <span class="grow">
              <strong>{c.date ? sayDate(c.date) : c.sensor.name}</strong>
              <span class="small muted">
                {[c.localCloud !== undefined ? `${sayCloud(c.localCloud)} here (${sayShare(c.localCloud / 100)})` : c.cloud !== null ? `${sayCloud(c.cloud)} in the wider scene (${Math.round(c.cloud)}%)` : null, c.coverage < 0.97 ? `covers ${Math.round(c.coverage * 100)}% of your area` : null, c.sensor.kind === 'radar' ? 'cloud does not matter' : null].filter(Boolean).join(', ') || c.sensor.name}
              </span>
              {i === 0 && suggestFirst && list.length > 1 && <span class="tag">{suggestText}</span>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const thumbs = new Map<string, Promise<ImageData | null>>();

function Thumb({ c }: { c: Candidate }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const area = s.area.value as LngLatBox;
  useEffect(() => {
    if (!c.archive.colourAsset) return;
    let live = true;
    const key = `${c.id}|${area.join()}`;
    if (!thumbs.has(key)) thumbs.set(key, areaThumbnail(c, area).catch(() => null));
    void thumbs.get(key)!.then((img) => {
      if (live && img && ref.current) {
        ref.current.getContext('2d')!.putImageData(img, 0, 0);
        ref.current.classList.add('ready');
      }
    });
    return () => {
      live = false;
    };
  }, [c.id]);
  if (!c.archive.colourAsset) return <span class={`thumb plain ${c.sensor.kind}`} aria-hidden="true" />;
  return <canvas ref={ref} class="thumb" width="96" height="72" aria-hidden="true" />;
}
