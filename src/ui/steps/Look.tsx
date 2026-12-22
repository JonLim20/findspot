import { focusOn } from '../../actions';
import { sayDate, sayDetail, sayShare, sayWhen, trim } from '../../core/describe';
import { boxesOverlap, boxSizeKm, gridBox, pixelSizeM } from '../../core/geo';
import type { BandKey } from '../../core/types';
import * as s from '../../state';
import { visibleBox } from '../MapView';
import { Button, Choice, Hint, More, Options, Prompt, Slider, Toggle, type Option } from '../parts';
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
      {scene.notes.map((n) => (
        <p key={n} class="note">
          {n}
        </p>
      ))}
      <Choice label="Ways to see it" value={s.view.value?.id ?? null} options={s.views.value.map((v) => ({ id: v.id, name: v.name, note: v.technical, tip: v.tip }))} onChange={(id) => (s.viewId.value = id)} />
      <OwnMix />
      <div class="prompts">
        <WhichView />
        <GoodEnough cloudy={cloudy} />
      </div>
      <SpotCard />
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

/** What one spot reflects, as bars. */
function SpotCard() {
  const r = s.spotReading.value;
  const scene = s.scene.value!;
  const what = {
    optical: { ask: 'how strongly that spot reflects each kind of light', title: 'This spot reflects', tip: 'Each bar is one band. Plants are low in red and high in near-infrared. Water is low everywhere. Bare soil climbs steadily.' },
    radar: { ask: 'how strongly that spot echoes the radar', title: 'This spot echoes', tip: 'Echo strength in decibels. Calm water is around −20 or lower, and buildings are close to 0.' },
    elevation: { ask: 'the height and steepness there', title: 'The ground here', tip: 'Height and local relief are in metres. Steepness is in degrees.' },
  }[scene.kind];
  if (!r) return <p class="small muted">Click anywhere on the image to see {what.ask}.</p>;
  const signed = scene.units === 'decibels' || scene.units === 'metres';
  const top = Math.max(...r.values.map((v) => Math.abs(v.value)), 1e-6);
  const show = (v: number): string => (scene.units === 'reflectance' ? `${Math.round(v * 100)}%` : v.toFixed(scene.units === 'raw' ? 0 : 1));
  return (
    <figure class="spot">
      <figcaption class="row between">
        <span>
          {what.title} <Hint tip={what.tip} />
        </span>
        <Button kind="quiet" tip="Close this chart." onClick={() => (s.spotReading.value = null)}>
          Close
        </Button>
      </figcaption>
      <ul>
        {r.values.map((v) => (
          <li key={v.label}>
            <span>{v.label}</span>
            {!signed && (
              <span class="track">
                <i style={{ width: `${Math.max(1, (Math.max(0, v.value) / top) * 100)}%` }} />
              </span>
            )}
            <b>{show(v.value)}</b>
          </li>
        ))}
      </ul>
      {r.looks !== undefined && <p class="small muted">Worked out from {r.looks} clear date{r.looks === 1 ? '' : 's'}.</p>}
      {scene.kind === 'optical' && scene.units === 'reflectance' && (
        <Prompt id="read-spot" ask="How do I read these numbers?">
          <ul class="plain">
            <li>Low in red and high in near-infrared: living plants. The bigger the jump, the denser they are.</li>
            <li>Low in everything, and lowest in infrared: water, or deep shadow.</li>
            <li>Climbing steadily from blue to shortwave infrared: bare, dry soil.</li>
            <li>High in everything: cloud, pale sand or a bright roof.</li>
          </ul>
          <p>Click your feature, then the ground just beside it. A view or score built on the band where they differ most will show it best.</p>
        </Prompt>
      )}
    </figure>
  );
}
