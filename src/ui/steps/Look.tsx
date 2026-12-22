import { batch } from '@preact/signals';
import { focusOn, neighbours, openCandidate } from '../../actions';
import { sayCloud, sayDate, sayDetail, sayShare, sayWhen, trim } from '../../core/describe';
import { boxesOverlap, boxSizeKm, gridBox, pixelSizeM } from '../../core/geo';
import { measureById } from '../../core/measures';
import type { BandKey } from '../../core/types';
import { cloudOf, type Candidate } from '../../sources/catalogue';
import * as s from '../../state';
import { visibleBox } from '../MapView';
import { Button, Choice, Icon, More, Options, Prompt, Slider, Toggle, type Option } from '../parts';
import { UNITS } from './Image';

export function LookStep() {
  const scene = s.scene.value!;
  const px = pixelSizeM(scene.grid);
  const size = Math.max(px.x, px.y);
  const coarse = size > scene.nativeRes * 1.3;
  const here = boxSizeKm(gridBox(scene.grid));
  const all = s.wholeBox.value && boxSizeKm(s.wholeBox.value);
  const focused = all && here.width * here.height < all.width * all.height * 0.85;
  const cloudy = scene.cloud ? scene.cloud.reduce((a, b) => a + b, 0) / scene.cloud.length : 0;
  return (
    <>
      <h1>Take a look around</h1>
      <p class="lead">
        {scene.date ? `${sayWhen(scene)}. ` : ''}
        {sayDetail(size)}.
      </p>
      <OtherDates />
      {scene.notes.map((n) => (
        <p key={n} class="note">
          {n}
        </p>
      ))}
      <Choice label="Ways to see it" value={s.view.value?.id ?? null} options={s.views.value.map((v) => ({ id: v.id, name: v.name, note: v.technical, tip: v.tip }))} onChange={(id) => (s.viewId.value = id)} />
      <ReadingTheView />
      <OwnMix />
      <div class="prompts">
        <WhichView />
        <GoodEnough cloudy={cloudy} />
      </div>
      {s.spotReadings.value.length === 0 && (
        <p class="small muted with-icon">
          <Icon name="pin" />
          <span>{ASK_SPOT[scene.kind]} Click a second place to compare the two.</span>
        </p>
      )}
      {coarse && (
        <div class="note">
          <p>
            The image holds finer detail than this ({sayDetail(scene.nativeRes).replace('Each pixel is ', '').split(',')[0]} pixels). Zoom in to a part you like, then focus on it.
          </p>
          <Button
            tip="Reads only the part of the image you can see now, in the finest detail available."
            onClick={() => {
              const b = visibleBox();
              const whole = gridBox(scene.grid);
              if (!b || !boxesOverlap(b, whole)) return;
              void focusOn([Math.max(b[0], whole[0]), Math.max(b[1], whole[1]), Math.min(b[2], whole[2]), Math.min(b[3], whole[3])]);
            }}
          >
            Focus on what I see
          </Button>
        </div>
      )}
      {focused && (
        <Button tip="Goes back to everything the image covers. Large images show less detail that way." onClick={() => void focusOn(s.wholeBox.value!)}>
          Show the whole image again
        </Button>
      )}
      {scene.cloud && cloudy > 0.002 && (
        <Toggle
          id="hide-cloud"
          label={scene.mosaic ? `Hide places with too few clear dates (${sayShare(cloudy)} of your area)` : `Hide cloud and its shadow (${sayShare(cloudy)} of your area)`}
          tip={scene.mosaic ? 'Leaves these places out of the picture and of every analysis, because too few dates were clear there.' : 'Uses the satellite’s own cloud map and leaves those places out of every analysis. It is not perfect: bright roofs and pale soil are sometimes mistaken for cloud.'}
          on={s.hideCloud.value}
          onChange={(v) => (s.hideCloud.value = v)}
        />
      )}
      <Slider
        id="contrast"
        label="Contrast"
        tip="How many of the darkest and brightest pixels are allowed to go fully black or white. More of them gives everything else more contrast. It never affects the analysis."
        value={Math.sqrt(s.clip.value)}
        min={0}
        max={0.4}
        step={0.01}
        low="Soft"
        high={`Strong (cuts ${trim(s.clip.value * 100)}% at each end)`}
        onInput={(v) => (s.clip.value = v * v)}
      />
      <Slider id="brightness" label="Brightness" tip="Changes only how the picture looks. It never affects the analysis." value={s.brightness.value} min={-1} max={1} step={0.05} low="Darker" high="Brighter" onInput={(v) => (s.brightness.value = v)} />
      <Slider id="fade" label="Fade to the map" tip="Fades the image so that you can see the map and its place names underneath." value={s.imageOpacity.value} min={0} max={1} step={0.05} low="Map" high="Image" onInput={(v) => (s.imageOpacity.value = v)} />
      {(s.clip.value !== 0.02 || s.brightness.value !== 0 || s.imageOpacity.value !== 1) && (
        <button type="button" class="link small" data-tip="Puts contrast, brightness and fading back to where they began." onClick={() => batch(() => ((s.clip.value = 0.02), (s.brightness.value = 0), (s.imageOpacity.value = 1)))}>
          Put these back
        </button>
      )}
      <More title="About this image" tip="Where the image came from and what is in it.">
        <dl>
          <dt>Source</dt>
          <dd>{scene.sensorName}</dd>
          {scene.mosaic && (
            <>
              <dt>Made by</dt>
              <dd>{{ mean: 'Average (mean)', median: 'Middle value (median)', typical: 'Most typical date (medoid)', newest: 'Newest clear date' }[scene.mosaic.blend]}</dd>
              <dt>Dates</dt>
              <dd>{scene.mosaic.dates.map((d) => sayDate(d)).join(', ')}</dd>
            </>
          )}
          {scene.sources.length > 0 && !scene.mosaic && (
            <>
              <dt>Scene</dt>
              <dd class="ids">{scene.sources.join(', ')}</dd>
            </>
          )}
          <dt>Bands</dt>
          <dd>{scene.bands.filter((b) => b.key !== 'shade').map((b) => b.label).join(', ')}</dd>
          <dt>Values</dt>
          <dd>{UNITS[scene.units]}</dd>
          <dt>Size</dt>
          <dd>
            {boxSizeKm(gridBox(scene.grid)).width.toFixed(1)} by {boxSizeKm(gridBox(scene.grid)).height.toFixed(1)} km, {scene.grid.width} by {scene.grid.height} pixels{scene.grid.epsg ? `, EPSG:${scene.grid.epsg}` : ''}
          </dd>
          {scene.credit && (
            <>
              <dt>Credit</dt>
              <dd>{scene.credit}</dd>
            </>
          )}
        </dl>
      </More>
    </>
  );
}

const ASK_SPOT = {
  optical: 'Click anywhere on the image to see how strongly it reflects each kind of light.',
  radar: 'Click anywhere on the image to see how strongly it echoes the radar.',
  elevation: 'Click anywhere on the image to see its height and steepness.',
};

/** Steps through the pictures of the Image step without going back to the list. */
function OtherDates() {
  const near = neighbours.value;
  if (!near || (!near.earlier && !near.later)) return null;
  const go = (c: Candidate | null, word: string, none: string) => {
    const cloud = c && cloudOf(c);
    return (
      <button type="button" class="step-date" aria-disabled={!c || s.busy.value !== null || undefined} data-tip={c ? `Opens ${sayDate(c.date)}${cloud !== null ? `, ${sayCloud(cloud).toLowerCase()} (${Math.round(cloud)}%)` : ''}. The map and your spots stay where they are.` : none} onClick={() => c && !s.busy.value && void openCandidate(c)}>
        {word === 'Earlier' && <Icon name="back" />}
        <span>
          <span class="small muted">{word}</span>
          <strong>{c ? sayDate(c.date).replace(/ (\p{L}{3})\p{L}* /u, ' $1 ') : 'None'}</strong>
        </span>
        {word === 'Later' && <Icon name="forward" />}
      </button>
    );
  };
  return (
    <div class="step-dates" role="group" aria-label="Other dates">
      {go(near.earlier, 'Earlier', 'This is the oldest picture that passes your filters on the Image step.')}
      {go(near.later, 'Later', 'This is the newest picture that passes your filters on the Image step.')}
    </div>
  );
}

/** What the colours of the present view mean. */
function ReadingTheView() {
  const v = s.view.value;
  if (!v) return null;
  const m = v.measure ? measureById(v.measure) : null;
  return (
    <div class="explain">
      <p>{v.tip}</p>
      {m && (
        <>
          <div class="ramp" style={{ background: `linear-gradient(90deg, ${m.ramp.join(', ')})` }} />
          <div class="row between small">
            <span>{m.low}</span>
            <span class="right">{m.high}</span>
          </div>
        </>
      )}
    </div>
  );
}

const COLOURS = ['Red', 'Green', 'Blue'] as const;

/** Any three bands as red, green and blue. */
function OwnMix() {
  const scene = s.scene.value!;
  const bands = scene.bands.filter((b) => b.key !== 'shade');
  if (bands.length < 2) return null;
  const now = s.view.value;
  const shown = s.mix.value ?? (now && now.bands.length === 3 ? (now.bands as [BandKey, BandKey, BandKey]) : ([bands[0], bands[1], bands[2] ?? bands[0]].map((b) => b.key) as [BandKey, BandKey, BandKey]));
  return (
    <More name="mix" title="Mix your own bands" tip="Show any three bands as red, green and blue.">
      <div class="mix">
        {COLOURS.map((colour, i) => (
          <label key={colour} class="small" for={`mix-${i}`}>
            {colour}
            <select
              id={`mix-${i}`}
              data-tip={`The band to show as ${colour.toLowerCase()}.`}
              value={shown[i]}
              onChange={(e) => {
                const next = [...shown] as [BandKey, BandKey, BandKey];
                next[i] = e.currentTarget.value as BandKey;
                s.mix.value = next;
                s.viewId.value = 'mix';
              }}
            >
              {bands.map((b) => (
                <option key={b.key} value={b.key}>
                  {b.label}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
    </More>
  );
}

function WhichView() {
  const scene = s.scene.value!;
  const wants: { view: string; label: string; why: string }[] = {
    optical: [
      { view: 'plants', label: 'Marks in crops, and healthy against struggling plants', why: 'Colour infrared. Plants reflect near-infrared far more strongly than green, so small differences in health show up sooner.' },
      { view: 'edge', label: 'Differences inside a forest or one field', why: 'Red edge. It still changes where plants are so dense that the other views look the same all over.' },
      { view: 'soil', label: 'Soil, rock and old ground', why: 'Shortwave infrared. Clay, sand, burnt ground and stone differ here when they look alike in colour.' },
      { view: 'farm', label: 'Damp hollows, buried ditches and old channels', why: 'Shortwave infrared is soaked up by water, so damp ground turns darker than dry ground beside it.' },
      { view: 'ndwi', label: 'Where the water is', why: 'One score for water, which separates it from shadow better than colour does.' },
      { view: 'natural', label: 'Checking what something is', why: 'Natural colour. Go back to it whenever another view shows something odd, to rule out a road, a roof or a cloud.' },
    ],
    radar: [{ view: 'radar', label: 'Forest, buildings and water', why: 'Two polarisations together. Leaves and branches scatter one, walls bounce back the other, and calm water returns neither.' }],
    elevation: [
      { view: 'shade', label: 'Banks, terraces and old river courses', why: 'Shaded relief from several sides, so that nothing hides because it runs along the light.' },
      { view: 'height', label: 'Which ground floods and which stays dry', why: 'Plain height, best for wide and gentle differences.' },
    ],
  }[scene.kind];
  const items = wants.flatMap((w): Option[] => {
    const v = s.views.value.find((x) => x.id === w.view);
    return v ? [{ label: w.label, why: w.why, pick: () => void (s.viewId.value = v.id), on: s.view.value?.id === v.id }] : [];
  });
  return (
    <Prompt id="which-view" ask="Which view shows what I am after?">
      <p>Specialists rarely trust one view. They look for something that shows in two or three, and at different contrast.</p>
      {items.length > 0 ? <Options items={items} /> : <p>Findspot does not know which band is which in this image. Try different mixes below the list of views, and look for the one with the most contrast.</p>}
    </Prompt>
  );
}

function GoodEnough({ cloudy }: { cloudy: number }) {
  const scene = s.scene.value!;
  return (
    <Prompt id="good-enough" ask="Is this image good enough to use?">
      <ul class="plain">
        {scene.kind === 'optical' && (
          <>
            <li>
              <strong>Haze.</strong> Look at dark water or forest in natural colour. If it looks milky or blue, thin cloud is lifting every value.
            </li>
            <li>
              <strong>Cloud and shadow.</strong> {scene.cloud ? `The satellite’s own map marks ${sayShare(cloudy)} of your area.` : 'This source has no cloud map, so check by eye.'} Shadows lie to one side of each cloud and look like water.
            </li>
          </>
        )}
        {scene.kind === 'radar' && (
          <li>
            <strong>Speckle.</strong> Radar is always grainy. Trust patches many pixels wide, not single bright dots.
          </li>
        )}
        {scene.kind === 'elevation' ? (
          <li>
            <strong>Trees and roofs.</strong> Heights follow the treetops, so a forest edge looks like a step in the ground.
          </li>
        ) : (
          <li>
            <strong>Season.</strong> {scene.date ? `This is from ${sayDate(scene.date)}. ` : ''}Ask whether your feature could show at that time of year.
          </li>
        )}
        <li>
          <strong>Detail.</strong> Zoom in to something you know the size of. If you cannot make it out, nothing smaller will show either.
        </li>
        {scene.units === 'raw' && (
          <li>
            <strong>Calibration.</strong> These are raw values. They work well within this image, and poorly for comparing it with another date.
          </li>
        )}
      </ul>
      <p>If it fails one of these, another date usually costs less time than working around it.</p>
    </Prompt>
  );
}
