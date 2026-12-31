import { batch } from '@preact/signals';
import { useMemo } from 'preact/hooks';
import { focusOn, neighbours, openCandidate } from '../../actions';
import { sayCloud, sayDate, sayDetail, sayShare, sayWhen, trim } from '../../core/describe';
import { boxSizeKm, gridBox, pixelSizeM, sharedBox } from '../../core/geo';
import { measureById } from '../../core/measures';
import { invert, layerStops } from '../../core/render';
import { sayResampled } from '../../core/resample';
import { isLayer, layerKey, layerValues, type View } from '../../core/views';
import { cloudOf, type Candidate } from '../../sources/catalogue';
import * as s from '../../state';
import { focusOnView, placeInView } from '../MapView';
import { unitOf } from '../../core/units';
import { LayerControls } from '../LayerControls';
import { layersShown } from '../dock';
import { LeftBehind } from '../Layers';
import { AddRelief, Covered, KeepView } from '../AddLayer';
import { BrowseIndices } from '../Library';
import { Menu } from '../Menu';
import { LessonLink } from '../IndexLesson';
import { OnHills, ScorePapers } from '../OnHills';
import { Papers } from '../Papers';
import { Button, Icon, More, Options, Prompt, Slider, Toggle, type Option } from '../parts';
import { UNITS } from './Image';
import { ChannelNote, Channels, WhatIsAChannel } from './Channels';
import { WhatIsABand } from './Bands';
import { startIndex, OwnIndex } from './OwnIndex';
import { OwnMix, startMix } from './OwnMix';
import { PixelSize } from './PixelSize';

export function LookStep() {
  const scene = s.scene.value!;
  const px = pixelSizeM(scene.grid);
  const size = Math.max(px.x, px.y);
  const coarse = size > scene.nativeRes * 1.3 && !scene.resampled;
  const here = boxSizeKm(gridBox(scene.grid));
  const all = s.wholeBox.value && boxSizeKm(s.wholeBox.value);
  const focused = all && here.width * here.height < all.width * all.height * 0.85;
  const study = s.studyArea.value;
  const part = study && sharedBox(study.box, gridBox(scene.grid));
  const partSize = part && boxSizeKm(part);
  const single = s.view.value !== null && isLayer(s.view.value);
  const cloudy = scene.cloud ? scene.cloud.reduce((a, b) => a + b, 0) / scene.cloud.length : 0;
  return (
    <>
      <h1>Take a look around</h1>
      {s.prompts.value && (
        <p id="look-aim">
          <strong>This step is a search for contrast.</strong> Find a view in which what you are after stands out from the ground around it. Pattern recognition comes next and builds on that difference.
          {scene.kind !== 'elevation' && ' It can also find differences that no single view shows.'}
        </p>
      )}
      <p id="image-when" class={s.prompts.value ? 'small muted' : 'lead'}>
        {scene.date ? `${sayWhen(scene)}. ` : ''}
        {sayDetail(size)}.
      </p>
      <OtherDates />
      {!layersShown.value && <LeftBehind />}
      {scene.notes.map((n) => (
        <p key={n} class="note">
          {n}
        </p>
      ))}
      <div class="prompts">
        <WhatIsABand />
        <WhatIsAChannel view={s.view.value} />
      </div>
      <WaysToSee />
      <Covered />
      <KeepView />
      <div class="prompts">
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
            onClick={() => void focusOnView()}
          >
            Focus on what I see
          </Button>
          {partSize && partSize.width * partSize.height < here.width * here.height * 0.85 && (
            <Button id="focus-study" tip="Reads only the part of the image around your study area, in the finest detail available." onClick={() => void focusOn(part)}>
              Focus on “{study.name}”
            </Button>
          )}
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
      {!single && (
        <Slider
          id="contrast"
          label="Contrast"
          tip="How many of the darkest and brightest pixels of each band are allowed to go fully dark or bright. More of them gives everything else more contrast. It never affects the analysis."
          value={Math.sqrt(s.clip.value)}
          min={0}
          max={0.4}
          step={0.01}
          low="Soft"
          high={`Strong (clips ${trim(s.clip.value * 100)}% at each end)`}
          onInput={(v) => (s.clip.value = v * v)}
        />
      )}
      <Slider id="brightness" label="Brightness" tip="Changes only how the picture looks. It never affects the analysis." value={s.brightness.value} min={-1} max={1} step={0.05} low="Darker" high="Brighter" onInput={(v) => (s.brightness.value = v)} />
      <Slider id="fade" label="Fade to the map" tip="Fades the image so that you can see the map and its place names underneath." value={s.imageOpacity.value} min={0} max={1} step={0.05} low="Map" high="Image" onInput={(v) => (s.imageOpacity.value = v)} />
      {placeInView() && <Toggle id="mark-place" label={`Mark ${s.foundPlace.value!.name}`} tip="Shows on the map where the place you searched for is. The mark is not part of your files." on={s.markPlace.value} onChange={(v) => (s.markPlace.value = v)} />}
      {((!single && s.clip.value !== 0.02) || s.brightness.value !== 0 || s.imageOpacity.value !== 1) && (
        <button type="button" class="link small" data-tip="Puts contrast, brightness and fading back to where they began." onClick={() => batch(() => ((s.clip.value = 0.02), (s.brightness.value = 0), (s.imageOpacity.value = 1)))}>
          Put these back
        </button>
      )}
      <AddRelief />
      <PixelSize />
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
          {scene.resampled && (
            <>
              <dt>Resampled</dt>
              <dd>{sayResampled(scene)}</dd>
            </>
          )}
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
      <button type="button" class="step-date" aria-disabled={!c || s.busy.value !== null || undefined} data-tip={c ? `Opens ${sayDate(c.date)}${cloud !== null ? `, ${sayCloud(cloud).toLowerCase()} (${Math.round(cloud)}%)` : ''}. The map and your spots stay where they are. ${s.layers.value.some(s.isResult) ? 'Results stay with the image they were made from, and Layers takes you back to them.' : ''}`.trim() : none} onClick={() => c && !s.busy.value && void openCandidate(c)}>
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

type Way = 'ready' | 'mix' | 'index';
const WAYS: { id: Way; name: string; note: string; tip: string }[] = [
  { id: 'ready', name: 'Suggested views', note: 'pick from a list', tip: 'Views that specialists use often, each with what it is good for.' },
  { id: 'mix', name: 'Mix your own bands', note: 'one, two or three', tip: 'Show one band by itself, two bands in two colours, or any three as red, green and blue.' },
  { id: 'index', name: 'Make your own index', note: 'or type a formula', tip: 'Compare two bands, start from a published index, or type any formula you like.' },
];

/** The picture as a ready-made view, as the user's own bands, or as their own index. */
function WaysToSee() {
  const v = s.view.value;
  if (!v) return null;
  const now: Way = v.group === 'mix' || v.group === 'index' ? v.group : 'ready';
  const layer = isLayer(v) && <LayerOf view={v} />;
  const go = (way: Way): void => {
    if (way === now) return;
    if (now === 'ready') s.readyView.value = v.id;
    if (way === 'mix') startMix(v);
    else if (way === 'index') startIndex(v);
    else s.viewId.value = s.readyView.value ?? s.views.value[0].id;
  };
  return (
    <section class="ways">
      <div class="tabs" role="tablist" aria-label="Ways to see it">
        {WAYS.map((w) => (
          <button type="button" key={w.id} id={`way-${w.id}`} role="tab" aria-selected={now === w.id} data-tip={w.tip} onClick={() => go(w.id)}>
            <strong>{w.name}</strong>
            <span>{w.note}</span>
          </button>
        ))}
      </div>
      {now === 'ready' && <ReadyViews view={v} />}
      {now === 'mix' && <OwnMix>{layer}</OwnMix>}
      {now === 'index' && <OwnIndex>{layer}</OwnIndex>}
      {now === 'ready' && layer}
      {now === 'ready' && (
        <div class="prompts">
          <WhichView />
        </div>
      )}
    </section>
  );
}

const GROUPS: { id: View['group']; title: string }[] = [
  { id: 'colour', title: 'Colour pictures' },
  { id: 'more', title: 'More colour pictures' },
  { id: 'score', title: 'Indices, one score for each pixel' },
  { id: 'catalogue', title: 'Other indices you looked at' },
  { id: 'own', title: 'Your own indices' },
  { id: 'dates', title: 'This mosaic' },
];

function ReadyViews({ view }: { view: View }) {
  const m = view.measure ? measureById(view.measure) : null;
  return (
    <>
      <Menu
        id="view"
        label="Suggested views"
        tip="Opens the list of views. With the list closed, the up and down arrow keys step through them."
        value={view.id}
        groups={GROUPS.map((g) => ({ title: g.title, items: s.views.value.filter((v) => v.group === g.id).map((v) => ({ id: v.id, name: v.name, note: v.technical, listNote: v.bands.length === 3 ? <ChannelNote view={v} /> : undefined, about: v.use, tip: v.tip })) }))}
        onPick={(id) => (s.viewId.value = id)}
      />
      <BrowseIndices use="look" />
      <Channels view={view} />
      <div class="explain">
        <p>{view.tip}</p>
        {m && <LessonLink m={m} />}
        {m && <OnHills m={m} />}
        {m ? <ScorePapers m={m} /> : <Papers list={view.papers ?? []} />}
      </div>
    </>
  );
}

/** Colours and limits, for any picture that shows a single band or score. */
function LayerOf({ view }: { view: View }) {
  const scene = s.scene.value!;
  const m = view.measure ? measureById(view.measure) : null;
  const clear = useMemo(() => (scene.cloud && s.hideCloud.value ? invert(scene.cloud) : null), [scene, s.hideCloud.value]);
  return <LayerControls id="layer" name={layerKey(view)} values={layerValues(scene, view)} clear={clear} usual={layerStops({ ...view, style: undefined })} start={view.style} unit={unitOf(scene, { band: view.bands[0], measure: m ?? undefined })} low={m?.low} high={m?.high} />;
}

function WhichView() {
  const scene = s.scene.value!;
  const wants: { view: string; label: string; why: string }[] = {
    optical: [
      { view: 'plants', label: 'Marks in crops, and healthy against struggling plants', why: 'Colour infrared. Plants reflect near-infrared far more strongly than green, so small differences in health show up sooner.' },
      { view: 'edge', label: 'Differences inside a forest or one field', why: 'Red edge. It still changes where plants are so dense that the other views look the same all over.' },
      { view: 'soil', label: 'Soil, rock and old ground', why: 'Shortwave infrared. Clay, sand, burnt ground and stone differ here when they look alike in colour.' },
      { view: 'farm', label: 'Damp hollows, buried ditches and old channels', why: 'Shortwave infrared is soaked up by water, so damp ground turns darker than dry ground beside it.' },
      { view: 'urban', label: 'Towns, roads and new building', why: 'Shortwave infrared with red. Buildings and roads stand out in purple, pink or cream against green plants. Built-up ground (NDBI) turns the same idea into one score.' },
      { view: 'pisi', label: 'Buildings, without shortwave infrared', why: 'Roofs and paving. Made from blue and near-infrared alone, so it also works on PlanetScope.' },
      { view: 'ndwi', label: 'Where the water is', why: 'An index for water, which separates it from shadow better than colour does.' },
      { view: 'depth', label: 'Shallow seabeds, reefs and muddy water', why: 'Coastal blue reaches deep into clear water. Open an area that is mostly water, because bright land takes up the contrast.' },
      { view: 'haze', label: 'The ground under haze', why: 'Infrared alone, which haze scatters least. It can show streets and fields where natural colour is a blur.' },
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
    // One urban view is enough to suggest when the image has the bands for the better one.
    return v && !(w.view === 'pisi' && scene.bands.some((b) => b.key === 'swir1')) ? [{ label: w.label, why: w.why, pick: () => void (s.viewId.value = v.id), on: s.view.value?.id === v.id }] : [];
  });
  return (
    <Prompt id="which-view" ask="Which view shows what I am after?">
      <p>Specialists rarely trust one view. They look for something that shows in two or three, and at different contrast.</p>
      {items.length > 0 ? <Options items={items} /> : <p>Findspot does not know which band is which in this image. Try different mixes under “Mix your own bands”, and look for the one with the most contrast.</p>}
      <Papers list={[{ id: 'stott', on: 'why finding a crop mark comes down to its contrast' }]} />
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
