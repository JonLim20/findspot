import { batch } from '@preact/signals';
import { addClass, examplesInside, findSpots, highlightChoice, showComponent } from '../../actions';
import { wantedInside } from '../../alike';
import { notice, type Notice } from '../../core/checks';
import { leftOutAtFirst } from '../../core/bandsets';
import { list, sayDate, sayShare } from '../../core/describe';
import { GOALS, suggestMethods } from '../../core/suggest';
import { measureById, measureProblem } from '../../core/measures';
import { bestApart } from '../../core/library';
import type { Reading } from '../../core/papers';
import { compareReadings, readingsOf } from '../../core/separate';
import type { AnalysisResult, BandKey, MethodId, PcaTable, Scene } from '../../core/types';
import { lower, type Mix } from '../../core/views';
import { capital } from '../../sources/local';
import { leaning } from '../../core/patterns';
import { layerOf, openLayer } from '../../layers';
import { showPart } from '../../spectral';
import { openDay, seasonChoosing, seasonPlan, sourceNow } from '../../season';
import { canUse } from '../../alsoUse';
import * as s from '../../state';
import { WhatElse } from './AlsoUse';
import { passOf } from '../../sources/mosaic';
import { canTest, testIt, ToAccuracy } from '../accuracy/ToAccuracy';
import { METHODS } from '../methods';
import { Papers } from '../Papers';
import { Options, Prompt, type Option } from '../parts';
import { WhatAreFingerprints } from './Fingerprints';
import { otherWay, WhichLearner } from './Learner';
import { WhichPicture } from './ModelReads';
import { HowItSeesTexture } from './Texture';
import { NamedPrompts, NamedResultPrompts } from './Named';
import { MaterialPrompts, SpectralResultPrompts, UnmixPrompts, UnusualPrompts } from './Spectral';
import { ReusePrompt } from './Saved';
import { SeasonPrompts, SeasonResultPrompts } from './Season';
import { WhichRaster } from './RasterChoice';
import { ThresholdPrompts, ThresholdResultPrompts } from './Threshold';
import { chooseRaster, IMAGE, takesOne, usesBands } from '../../raster';

/** The questions a specialist would ask at each point of the Analyse step, each with a short answer. */

export function openMethod(id: MethodId): void {
  const again = layerOf(id);
  batch(() => {
    s.openPrompt.value = null;
    if (again) openLayer(again.id);
    s.openMethod.value = id;
    s.methodFace.value = again ? 'result' : 'explain';
    // An older result would hide the very picture that the next method is about.
    if (!again || id === 'alike') s.showing.value = 'picture';
  });
}

/** Goes to the principal component analysis: its result if there is one, and otherwise its settings, ready to run. */
export function openPca(): void {
  const done = s.results.value.find((l) => l.result.pca);
  batch(() => {
    s.openPrompt.value = null;
    s.step.value = 'analyse';
    if (done) return openLayer(done.id);
    s.highlightMeasure.value = 'pca';
    s.openMethod.value = 'highlight';
    s.methodFace.value = 'explain';
    s.showing.value = 'picture';
  });
}

export function ChoosingAMethod() {
  const goal = s.goal.value;
  return (
    <div class="prompts">
      <Prompt id="which-method" ask="Which method suits my question?">
        <p>What are you after?</p>
        <div class="goals aims" role="group" aria-label="What you are after">
          {GOALS.map((g) => (
            <button type="button" key={g.id} class={`goal ${goal === g.id ? 'on' : ''}`} aria-pressed={goal === g.id} data-tip={g.tip} onClick={() => (s.goal.value = goal === g.id ? 'unsure' : g.id)}>
              {g.label}
            </button>
          ))}
        </div>
        {goal !== 'unsure' && (
          <Options
            items={suggestMethods(goal, s.scene.value!)
              .filter((x) => x.start)
              .map((x) => ({ label: METHODS[x.method].name, why: x.reason, pick: () => openMethod(x.method) }))}
          />
        )}
        {goal !== 'unsure' && <p>The list below now says what each of the others would add.</p>}
        <Papers list={[{ id: 'luo', on: 'a hundred years of these methods in archaeology' }]} />
      </Prompt>
      <Prompt id="work-order" ask="In what order would a specialist work?">
        <ul class="plain">
          <li>
            <strong>Let the image speak first.</strong> The strongest patterns (PCA) in Highlight show what differs most, before you have an opinion. Look at the strongest components by themselves.
          </li>
          <li>
            <strong>Then the simplest score.</strong> If one score already shows the feature, nothing more complicated will be more convincing.
          </li>
          <li>
            <strong>Then see what can be told apart.</strong> Group shows which kinds of ground the image can separate, before you name any.
          </li>
          <li>
            <strong>Then ask what does not fit.</strong> Find unusual lists the places that differ from the ground around them, whatever they are. It is a quick way to notice what you were not looking for.
          </li>
          <li>
            <strong>Then map it.</strong> Teach takes the longest, and gives a map with exactly the classes you need.
          </li>
          <li>
            <strong>Then test the map.</strong> <ToAccuracy /> asks you what is really there at places drawn at random, and counts how often the map is right. That is the figure to report.
          </li>
          <li>
            <strong>Then try to prove yourself wrong.</strong> Run Compare on another date. A real feature in the ground usually comes back, and a chance pattern does not.
          </li>
        </ul>
        <Papers list={[{ id: 'casanaEye', on: 'why a trained eye stays in charge of the tools' }, { id: 'luo', on: 'what each kind of image has been used for' }]} />
      </Prompt>
    </div>
  );
}

/** Questions about the settings of one method. */
export function MethodPrompts({ id }: { id: MethodId }) {
  return (
    <div class="prompts">
      {id === 'highlight' && <WhichScore />}
      {(id === 'threshold' || takesOne(id)) && <WhichRaster id={id} />}
      {id === 'threshold' && <ThresholdPrompts />}
      {id === 'group' && <HowManyGroups />}
      {id === 'teach' && <WhichLearner />}
      {id === 'teach' && <HowItSeesTexture />}
      {id === 'teach' && <WhatAreFingerprints />}
      {id === 'teach' && <GoodExamples />}
      {id === 'compare' && <WhichDate />}
      {id === 'compare' && <HowStrict />}
      {id === 'unusual' && <UnusualPrompts />}
      {id === 'material' && <MaterialPrompts />}
      {id === 'unmix' && <UnmixPrompts />}
      {(id === 'group' || id === 'teach' || id === 'shapes' || id === 'unusual' || id === 'material' || id === 'unmix') && usesBands(id) && <WhichBands id={id} />}
      {(id === 'teach' || (id === 'shapes' && usesBands(id))) && <WhatElse of={id} />}
      {id === 'outline' && <WhatIsTheEdge />}
      {id === 'outline' && <WhichPicture id="outline" />}
      {id === 'alike' && <GoodExample />}
      {id === 'alike' && <WhichPicture id="alike" />}
      {id === 'named' && <NamedPrompts />}
      {id === 'named' && <WhichPicture id="named" />}
      {id === 'season' && <SeasonPrompts />}
      <WhenToUse id={id} />
    </div>
  );
}

function WhenToUse({ id }: { id: MethodId }) {
  const m = METHODS[id];
  return (
    <Prompt id={`when-${id}`} ask={`When is ${m.name} the right choice?`}>
      <p>
        <strong>What you need:</strong> {lower(m.needs)}
      </p>
      <div class="two">
        <section>
          <h2>Good for</h2>
          <ul>{m.goodFor.map((t) => <li key={t}>{t}</li>)}</ul>
        </section>
        <section>
          <h2>Can mislead</h2>
          <ul>{m.misleads.map((t) => <li key={t}>{t}</li>)}</ul>
        </section>
      </div>
    </Prompt>
  );
}

const SCORES: { id: string; label: string; why: string }[] = [
  { id: 'ndvi', label: 'Marks in crops or grass', why: 'Plant health. The usual first look, because plants over walls and ditches grow differently.' },
  { id: 'ndre', label: 'Marks where plants are already dense', why: 'Plant stress. Plant health stops rising in thick growth, and the red edge does not.' },
  { id: 'msavi', label: 'Dry land with thin cover', why: 'Sparse plants. Bare soil between plants skews plant health, and this corrects for it.' },
  { id: 'gli', label: 'Plants, without infrared', why: 'Greenness. The best that plain colour can do.' },
  { id: 'ndmi', label: 'Damp ground, buried ditches and channels', why: 'Moisture. Low ground and old cuts often hold water longer.' },
  { id: 'ndwi', label: 'Ponds, moats and rivers', why: 'Open water.' },
  { id: 'bsi', label: 'Clearings, tracks and ploughed ground', why: 'Bare ground.' },
  { id: 'ndbi', label: 'Towns, roads and new building', why: 'Built-up ground. Dry bare soil scores high too, so check it in natural colour.' },
  { id: 'pisi', label: 'Buildings, without shortwave infrared', why: 'Roofs and paving. Made from blue and near-infrared alone, so it also works on PlanetScope.' },
  { id: 'nbr', label: 'Recent burning', why: 'Burnt ground. It fades as plants grow back, so the date matters.' },
  { id: 'relief', label: 'Mounds, banks and hollows', why: 'Bumps and hollows. It takes away the wider slope and leaves local ups and downs.' },
  { id: 'slope', label: 'Terraces and edges', why: 'Steepness.' },
  { id: 'rvi', label: 'Forest against open ground', why: 'Radar plant cover.' },
  { id: 'rough', label: 'Buildings and rough ground', why: 'Radar brightness.' },
];

function WhichScore() {
  const scene = s.scene.value!;
  const now = highlightChoice(scene);
  const items: Option[] = SCORES.flatMap((x) => {
    const m = measureById(x.id);
    if (!m.kinds.includes(scene.kind) || measureProblem(m, scene) || (x.id === 'gli' && scene.bands.some((b) => b.key === 'nir')) || (x.id === 'pisi' && scene.bands.some((b) => b.key === 'swir1'))) return [];
    return [{ label: x.label, why: x.why, pick: () => void (s.highlightMeasure.value = x.id), on: now === x.id }];
  });
  const spots = s.spotReadings.value;
  if (spots.length > 1) {
    const d = compareReadings(scene, spots.at(-2)!.values, spots.at(-1)!.values);
    const m = bestApart(scene, readingsOf(scene, spots.at(-2)!), readingsOf(scene, spots.at(-1)!))?.usual?.gap.measure;
    if (m && !d.alike) items.unshift({ label: 'Whatever separates my last two spots', why: `${m.name}. Of the usual indices, it sets the two places you clicked in Look furthest apart.`, pick: () => void (s.highlightMeasure.value = m.id), on: now === m.id });
  }
  items.unshift({ label: 'I have not looked at this image yet', why: 'Strongest patterns (PCA). It lets the image decide, and it often brings out things nobody thought to look for. Pick an index afterwards, once you know which bands tell things apart.', pick: () => void (s.highlightMeasure.value = 'pca'), on: now === 'pca' });
  return (
    <Prompt id="which-score" ask="Which index suits my question?">
      <p>An index works when your feature and the ground beside it differ in the bands it uses. To find out, click both of them on the image in Look, and Findspot says which index sets them furthest apart.</p>
      <Options items={items} />
      <Papers list={[{ id: 'cropMarks', on: '71 plant indices tried on crop marks' }, { id: 'montero', on: 'a catalogue of indices, with the formula and the source of each' }]} />
    </Prompt>
  );
}

function HowManyGroups() {
  const pick = (n: number) => ({ pick: () => void (s.groupCount.value = n), on: s.groupCount.value === n });
  return (
    <Prompt id="how-many-groups" ask="How many groups should I ask for?">
      <p>There is no right number in the data. Specialists ask for more than they expect to need, look at each group, and then join those that turn out to be the same thing.</p>
      <Options
        items={[
          { label: '4', why: 'To separate only the broad kinds: water, plants, bare ground and one more.', ...pick(4) },
          { label: '6', why: 'A balanced first try.', ...pick(6) },
          { label: '10', why: 'To split similar ground apart, then join groups afterwards.', ...pick(10) },
        ]}
      />
      <p>To join two groups in the result, give them the same name.</p>
      <Papers list={[{ id: 'jain', on: 'why the number of groups is yours to choose' }, { id: 'tibshirani', on: 'a test that suggests a number' }]} />
    </Prompt>
  );
}

function GoodExamples() {
  return (
    <Prompt id="good-examples" ask="What makes good examples?">
      <ul class="plain">
        <li>
          <strong>Name everything that is there.</strong> The map can only use your classes. Leave out roads, and every road becomes something else.
        </li>
        <li>
          <strong>Split what looks different.</strong> Dry fields and green fields are one word to us and two things to the satellite. Teach them apart.
        </li>
        <li>
          <strong>Spread out.</strong> Twenty clicks across the whole area beat fifty in one corner.
        </li>
        <li>
          <strong>Include awkward ones.</strong> Add pale, shaded and mixed places too, or it will only recognise perfect cases.
        </li>
        <li>
          <strong>Stay off the edges.</strong> Each click teaches a patch of 3 by 3 pixels, so aim for the middle of a field or pond.
        </li>
        <li>
          <strong>Keep some for the test.</strong> A map cannot be tested fairly at the places that taught it. <ToAccuracy part="split" /> can hold some of your examples back.
        </li>
      </ul>
      <Papers list={[{ id: 'millard', on: 'how the choice of examples changes the map' }]} />
    </Prompt>
  );
}

function WhichDate() {
  return (
    <Prompt id="which-date" ask="Which date should I compare with?">
      <p>If the satellite, the season and the light all differ, you will find change everywhere. So specialists keep everything but the ground the same.</p>
      <ul class="plain">
        <li>The same satellite, so that the bands match.</li>
        <li>The same time of year, within about a month, so that plants and shadows match.</li>
        <li>No cloud on either date where you are looking.</li>
        <li>Far enough apart for the change you expect: weeks for a fire or flood, years for building or clearance.</li>
      </ul>
      <p>A different season is worth choosing on purpose when the feature itself is seasonal, such as marks in crops.</p>
      <Papers list={[{ id: 'lu', on: 'what two dates need to have in common' }]} />
    </Prompt>
  );
}

function HowStrict() {
  const pick = (n: number) => ({ pick: () => void (s.compareStrict.value = n), on: s.compareStrict.value === n });
  return (
    <Prompt id="how-strict" ask="How big should a change be to count?">
      <p>Two pictures always differ a little. The setting is a multiple of that ordinary scatter, so it asks how sure you want to be.</p>
      <Options
        items={[
          { label: '2, for a first search', why: 'Misses little, but many of the changes will be noise. Use it when overlooking something is the worse mistake.', ...pick(2) },
          { label: '3, the usual choice', why: 'A balanced start. Little of the ordinary scatter reaches this far.', ...pick(3) },
          { label: '5, for reporting', why: 'Only changes that are hard to dispute. Use it when a false alarm is the worse mistake.', ...pick(5) },
        ]}
      />
      <p>
        Once you have a result, <ToAccuracy /> can tell you how many of its changes are real and how many it missed.
      </p>
      <Papers list={[{ id: 'lu', on: 'how the limit for a change is chosen' }, { id: 'rousseeuw', on: 'measuring the usual scatter' }]} />
    </Prompt>
  );
}

/** Why a PCA beforehand changes nothing for the methods that weigh the bands against each other themselves. */
const NO_PCA: Partial<Record<MethodId, { why: string; paper?: Reading }>> = {
  group: { why: 'No. Group already works with components inside, so that bands which repeat each other do not outvote the rest. In our tests in six areas, groups made from the components fitted a known map no better, and with the first three alone they fitted it a little worse.' },
  unusual: { why: 'No. This method already takes out what the bands repeat, so all the components give the very same places. The first three alone lose some of them. In our tests, 27 of 100 hidden patches were found with three, and 34 with all the bands.', paper: { id: 'taitano', on: 'images with very many bands, where the first components alone did help' } },
  material: { why: 'No. This method already takes out what the bands repeat, so all the components give the very same map. With the first three alone, about half of the best places changed in our tests, and four in five of those judged by how closely they match.' },
  unmix: { why: 'No. Half soil and half plants lies halfway between the two in the bands, and in the components as well, so the shares come out the same. An index would do harm, because it does not mix evenly. In our tests two of them put the shares wrong by 6 more points in 100.' },
};

function WhichBands({ id }: { id: MethodId }) {
  const scene = s.scene.value!;
  const leaveOut = (keys: string[]) => {
    const present = scene.bands.map((b) => b.key).filter((k) => keys.includes(k));
    return { pick: () => void (s.bandsLeftOut.value = present), on: s.bandsLeftOut.value.join() === present.join() };
  };
  const has = (k: string): boolean => scene.bands.some((b) => b.key === k);
  const none = scene.bands.length > 2 ? NO_PCA[id] : undefined;
  const first = leftOutAtFirst(scene);
  const items: Option[] = first.length
    ? [
        { label: 'All but coastal blue', why: 'The right start here. Its pixels are 60 m across, so it would blur what the other bands show.', ...leaveOut(first) },
        { label: 'Use all of them', why: 'When you look for something several hundred metres wide, such as shallow seabeds or muddy water.', ...leaveOut([]) },
      ]
    : [{ label: 'Use all of them', why: 'The right start. More kinds of light usually separate more kinds of ground.', ...leaveOut([]) }];
  if (has('blue') && scene.bands.length > 3) items.push({ label: 'Leave out blue', why: 'When there is haze. Blue light scatters most in the air, so haze shows there first.', ...leaveOut(['coastal', 'blue']) });
  if (has('height')) items.push({ label: 'Leave out height', why: 'To go by the form of the land. With height in, a hill and a valley floor differ even when both are flat.', ...leaveOut(['height']) });
  return (
    <Prompt id="which-bands" ask="Which bands should I use?">
      <Options items={items} />
      <p>You can switch single bands on and off under Fine settings.</p>
      {none && (
        <p>
          <strong>Would a PCA help here first?</strong> {none.why}
        </p>
      )}
      <Papers list={[{ id: 'palFoody', on: 'when more bands make a map worse' }, ...(none?.paper ? [none.paper] : []), ...(has('blue') ? [{ id: 'chavez', on: 'how haze changes with the colour of the light' } as const] : [])]} />
    </Prompt>
  );
}

function WhatIsTheEdge() {
  return (
    <Prompt id="what-edge" ask="What should count as the edge?">
      <p>Decide before you trace. The same moated site can be measured to the water’s inner side, its outer side, or the bank beyond, and the areas will differ a lot.</p>
      <ul class="plain">
        <li>
          <strong>Choose one rule</strong> and keep to it for every feature you want to compare, such as the outer lip of the ditch.
        </li>
        <li>
          <strong>Write it down.</strong> Put it in the name or in your notes, because no one can tell it from the outline afterwards.
        </li>
        <li>
          <strong>Do not outline what you only suspect.</strong> Where the edge fades out, say so in your report instead of letting the line look certain.
        </li>
      </ul>
      <Papers list={[{ id: 'quintus', on: 'why features traced by hand should be checked by someone else' }]} />
    </Prompt>
  );
}

function GoodExample() {
  return (
    <Prompt id="good-example" ask="What makes a good example?">
      <ul class="plain">
        <li>
          <strong>Clear.</strong> Choose the one you can see best, not the most famous one. If you would struggle to recognise it in this picture, so will the model.
        </li>
        <li>
          <strong>Typical.</strong> A half-ploughed mound finds other half-ploughed mounds.
        </li>
        <li>
          <strong>Boxed closely.</strong> Keep the box to the thing itself. With a loose box, its surroundings count as part of what you want.
        </li>
        <li>
          <strong>More than one, if they vary.</strong> Two or three examples tell the model what they share. Keep them about the same size, and search for much larger or smaller ones separately.
        </li>
      </ul>
      <Papers list={[{ id: 'demir', on: 'choosing the examples that teach a search most' }]} />
    </Prompt>
  );
}

// ---------- Things noticed in the user's own work ----------

const directionOf = (src: s.Source | null | undefined): string | null => (src?.type === 'archive' ? passOf(src.candidate) : null);

/** Side of the smallest example in pixels. */
function exampleSize(scene: Scene): number | undefined {
  const sides = wantedInside(scene).map((e) => Math.sqrt(e.width * e.height));
  return sides.length ? Math.min(...sides) : undefined;
}

/** Questions about the user's own images and examples, asked only when there is something to ask, and never in the way. */
export function Noticed({ id }: { id: MethodId }) {
  const scene = s.scene.value!;
  const inside = id === 'teach' ? examplesInside(scene) : null;
  const found = notice({
    method: id,
    scene,
    hideCloud: s.hideCloud.value,
    second: s.second.value?.scene,
    directions: [directionOf(s.source.value), directionOf(s.second.value?.source)],
    classes: inside ? s.teachClasses.value.map((c) => ({ name: c.name, at: inside.get(c.id) ?? [] })) : undefined,
    texture: s.teachTexture.value !== 'off',
    example: id === 'alike' ? exampleSize(scene) : undefined,
    dates: id === 'season' ? seasonPlan.value?.dates : undefined,
  }).slice(0, 2);
  if (!found.length || !s.prompts.value) return null;
  return (
    <div class="prompts noticed">
      {found.map((n) => {
        const { ask, say, options } = explain(n, id);
        return (
          <Prompt key={n.id} id={`noticed-${n.id}`} ask={ask}>
            <p>{say}</p>
            {options.length > 0 && <Options items={options} />}
          </Prompt>
        );
      })}
    </div>
  );
}

/** Ways to get more dates out of an archive. */
function moreDates(): Option[] {
  const plan = seasonPlan.value;
  const c = seasonChoosing.value;
  if (plan?.from !== 'online') return [];
  const out: Option[] = [];
  if (c.maxCloud < 100 && plan.passed.length < plan.judged.length) out.push({ label: `Allow up to ${Math.min(100, c.maxCloud + 20)}% cloud`, why: 'Adds dates that are partly clear. Cloud is still taken out pixel by pixel.', pick: () => void (seasonChoosing.value = { ...c, maxCloud: Math.min(100, c.maxCloud + 20) }) });
  if (plan.chosen.length < plan.passed.length) out.push({ label: 'Use more dates', why: `Up to ${c.most + 30}. It takes longer to download.`, pick: () => void (seasonChoosing.value = { ...c, most: c.most + 30 }) });
  return out;
}

function explain(n: Notice, id: MethodId): { ask: string; say: string; options: Option[] } {
  const teachMore = (name: string): Option[] => {
    const c = s.teachClasses.value.find((x) => x.name === name);
    return c ? [{ label: `Add more ${name.toLowerCase()}`, why: 'Then click places on the map.', pick: () => ((s.teachActive.value = c.id), (s.mapMode.value = 'teach'), void (s.openPrompt.value = null)) }] : [];
  };
  const otherPicture: Option[] = s.source.value?.type === 'archive' ? [{ label: 'Choose another picture', why: 'Goes back to the list. A mosaic of several dates is there too.', pick: () => void (s.step.value = 'image') }] : [];
  const otherSecond: Option[] = [{ label: 'Choose another second date', why: 'Takes this one out. Nothing else changes.', pick: () => ((s.second.value = null), (s.showing.value = 'picture'), void (s.openPrompt.value = null)) }];
  switch (n.id) {
    case 'cloud':
      return n.hidden
        ? { ask: `${sayShare(n.share)} of this image is under cloud. Does that matter?`, say: `Findspot leaves those places blank. Thin edges often slip past, though, and can turn into ${id === 'shapes' ? 'shapes' : id === 'outline' ? 'edges' : id === 'alike' || id === 'named' ? 'finds' : id === 'highlight' || id === 'material' ? 'high or low scores' : id === 'unusual' ? 'unusual places' : id === 'unmix' ? 'a material' : 'classes'} of their own. If your site lies near a gap, a clearer date is safer.`, options: otherPicture }
        : { ask: `Cloud is included right now (${sayShare(n.share)}). Is that what you want?`, say: 'The method will treat cloud and its shadow as if they were ground. That is only useful when the cloud map is wrong, for example when it has taken a bright roof for cloud.', options: [{ label: 'Leave cloud out', why: 'Uses the satellite’s own cloud map.', pick: () => void (s.hideCloud.value = true) }] };
    case 'season':
      return { ask: `These dates are about ${Math.round(n.days / 30.4)} months apart in the year. Does that matter?`, say: 'Usually yes. Plants, damp ground and shadows all change with the season, so much of the change you find may only be the time of year. Specialists keep the season the same, unless the season is the point, as with marks in crops.', options: otherSecond };
    case 'second-cloud':
      return { ask: `One of these dates is ${sayShare(n.share)} cloud. Does that matter?`, say: 'Places hidden on either date are left out. Cloud edges that slip past show up as change, so be careful with any change that lies beside a gap.', options: otherSecond };
    case 'direction':
      return { ask: 'The radar looked from opposite sides on these dates. Does that matter?', say: 'On slopes and buildings, yes. A wall that faced the radar on one date is turned away on the other, and that looks like change. On flat, open ground it matters little.', options: otherSecond };
    case 'uneven':
      return { ask: `${n.most.name} has ${n.most.n} examples and ${n.least.name} has ${n.least.n}. Does that matter?`, say: `It can. The method leans towards the class it has seen most, so ${n.least.name.toLowerCase()} may lose ground that belongs to it. Specialists aim for similar numbers, unless one class really is rare.`, options: teachMore(n.least.name) };
    case 'corner':
      return { ask: `Your ${n.name.toLowerCase()} examples are all in one part of the image. Does that matter?`, say: 'Yes. Places close together look alike, so the test score comes out better than the map really is, and the far side may be mapped badly. A few clicks in each part of the image fix both.', options: teachMore(n.name) };
    case 'water': {
      const own = s.teachClasses.value.find((c) => /water|river|pond|lake|moat/i.test(c.name));
      return { ask: `About ${sayShare(n.share)} of this image looks like open water. Is it in your classes?`, say: 'The map can only use the classes you teach it. Without an example of water, every pond and river becomes something else.', options: own ? teachMore(own.name) : [{ label: 'Add a class for water', why: 'Then click a few ponds, rivers or moats.', pick: () => (addClass('Water'), void (s.openPrompt.value = null)) }] };
    }
    case 'tiny':
      return { ask: `This example is only ${Math.max(1, Math.round(n.pixels))} pixels across. Is that enough?`, say: 'Probably not. With so few pixels, a mound, a tree and a lorry can all look like the same pale dot. Look for a sharper image, in which it is at least 10 pixels across.', options: otherPicture };
    case 'few':
      return { ask: `Only ${n.dates} dates. Is that enough?`, say: 'It can show how fields differ, but a short-lived mark is hard to believe with so few. One odd date can make or hide it. Specialists like to have 20 or more, spread over the growing season.', options: moreDates() };
    case 'gap':
      return { ask: `Nothing between ${sayDate(n.from)} and ${sayDate(n.to)}. Does that matter?`, say: `It does if marks could have shown then, because these ${n.days} days leave no trace. In winter, with bare fields, it matters little.`, options: moreDates() };
    case 'joins':
      return { ask: 'This mosaic has joins between dates. Could they pass for real edges?', say: 'They can. Where one date meets another, the light and the season jump. If a straight edge follows nothing you can see in the picture, suspect a join. An average or a middle-value mosaic avoids most of them.', options: [] };
  }
}

/** Questions about a finished result. */
export function ResultPrompts({ r }: { r: AnalysisResult }) {
  return (
    <div class="prompts">
      {r.method === 'shapes' && (
        <Prompt id="right-size" ask="How do I know the size is right?">
          <p>Find something on the map whose outline you know, such as a pond or a field, and move the slider until one shape fits it. If it is cut into pieces, go bigger. If it has swallowed its neighbours, go smaller.</p>
          <p>There is no single right size for a whole landscape. Specialists run through several, and note which size each feature shows at.</p>
          <Papers list={[{ id: 'woodcock', on: 'why the right scale depends on the ground and on the question' }]} />
        </Prompt>
      )}
      {r.method === 'alike' && (
        <Prompt id="how-to-judge" ask="How should I judge these?">
          <ul class="plain">
            <li>
              <strong>Say No as readily as Yes.</strong> Wrong answers teach the search as much as right ones. In our tests, answers over three rounds brought in up to half as many right ones again, though not everywhere.
            </li>
            <li>
              <strong>Leave it open when you cannot tell.</strong> A guess would mislead the search. Places left open can come back later.
            </li>
            <li>
              <strong>Look at it on the map first.</strong> Click its picture to zoom in, and see what lies around it.
            </li>
            <li>
              <strong>Decide by one rule.</strong> Do you want every mound, or only undamaged ones? Keep to it from the first to the last.
            </li>
          </ul>
          <Papers list={[{ id: 'rui', on: 'how a user’s answers steer a search for pictures' }, { id: 'casanaEye', on: 'why a trained eye has the last word' }]} />
        </Prompt>
      )}
      {r.method === 'alike' && (
        <Prompt id="when-to-stop" ask="When should I stop looking?">
          <p>Watch how many are right in each round. When a round or two bring nothing new, you have most likely seen what this example can find.</p>
          <p>That is not the same as having found them all. Before you say so, take a site you know and did not mark, and see whether the search found it. If it did not, others are missing too. Then try another example, another view or another date.</p>
          <Papers list={[{ id: 'blair', on: 'searchers who were sure they had found most of it, and had found a fifth' }]} />
        </Prompt>
      )}
      <SpectralResultPrompts r={r} />
      {r.naming && <NamedResultPrompts />}
      {r.method === 'outline' && <WhatIsTheEdge />}
      {r.method === 'outline' && <WhichPicture id="outline" />}
      {r.method === 'outline' && (
        <Prompt id="better-outline" ask="How do I get a better outline?">
          <ul class="plain">
            <li>
              <strong>Draw the box just outside the edge</strong> on all four sides. A loose box lets the neighbours in.
            </li>
            <li>
              <strong>Correct the biggest mistake first.</strong> Click in the middle of the ground that is wrong and not on its edge. Two or three clicks usually do it.
            </li>
            <li>
              <strong>Zoom in on small features.</strong> The model then looks at that part more closely.
            </li>
            <li>
              <strong>Try to break it.</strong> Draw the box again a little differently. If the outline jumps, the picture does not settle where the edge is, and that is worth writing down.
            </li>
          </ul>
          <Papers list={[{ id: 'osco', on: 'boxes, clicks and words tried on satellite and aerial images' }]} />
        </Prompt>
      )}
      {r.ranges && <ThresholdResultPrompts r={r} />}
      {r.season && <SeasonResultPrompts />}
      <Prompt id="how-far-trust" ask="How far can I trust this?">
        <ul class="plain">{r.checks.map((t) => <li key={t}>{t}</li>)}</ul>
        {canTest() && (
          <p>
            {r.method === 'teach' ? 'The score above comes from places that you chose, and people choose clear ones. For a figure that holds for the whole map, test it at places drawn at random with ' : 'To put a figure on it, test it at places drawn at random with '}
            <ToAccuracy />.
          </p>
        )}
        <Papers list={[canTest() || r.method === 'teach' ? { id: 'olofsson', on: 'testing a map before you report it' } : { id: 'casanaEye', on: 'why a trained eye has the last word' }]} />
      </Prompt>
      <ReusePrompt r={r} />
      <Prompt id="what-next" ask="What would a specialist do next?">
        <NextStep r={r} />
      </Prompt>
    </div>
  );
}

function NextStep({ r }: { r: AnalysisResult }) {
  const again = (): void => void (s.methodFace.value = 'explain');
  const goTo = (id: MethodId) => () => openMethod(id);
  const save = { label: 'Check it against the picture', why: 'Put the two side by side and look for places where the result is wrong, not only where it is right.', pick: () => void (s.step.value = 'save') };
  const items: Record<MethodId, Option[]> = {
    highlight: r.pca ? afterPca(r.pca, save) : [
      ...(s.results.value.some((l) => l.result.pca) ? [] : [{ label: 'See the strongest patterns (PCA)', why: 'An index only answers the question you put to it. The strongest patterns can show what you did not think to ask about.', pick: openPca }]),
      ...(r.kind === 'score' ? [{ label: 'Turn it into polygons with areas', why: 'Threshold. It cuts these scores at limits you choose, and counts and measures every patch, ready for ArcGIS Pro or QGIS.', pick: () => (chooseRaster('threshold', `index ${String(r.settings.score)}`), openMethod('threshold')) }] : []),
      { label: 'Try a second index', why: 'Pick one at the top of this result. If the feature shows in two indices that use different bands, it is less likely to be chance.', pick: () => void document.getElementById('again')?.focus() },
      { label: 'Look for it on another date', why: 'Compare. Something buried tends to come back in the same place, while a wet patch or a mown strip does not.', pick: goTo('compare') },
      { label: 'Look for its form', why: 'Shapes. Straight sides and right angles say more about people than any score.', pick: goTo('shapes') },
      ...(canTest()
        ? testIt('Test its strongest places', 'It asks you about places drawn at random, inside and outside the marked part, and counts how often the score is right.')
        : [{ label: 'Show only its strongest places', why: 'Move the slider above to the left. What is left can be tested with Check accuracy, which counts how often it is right.', pick: () => void document.getElementById('top-share')?.focus() }]),
      save,
    ],
    threshold: [
      { label: 'Look at a few polygons of each range', why: 'Fade the result, or split the screen with the picture. Ten of each range show quickly whether a limit sits too high or too low.', pick: () => void (s.showing.value = 'picture') },
      { label: 'Cut another raster', why: 'Go back and choose one at the top. If the same patches come out of two rasters that use different bands, they are less likely to be chance.', pick: again },
      ...testIt('Test it at random places', 'It asks you what is really there at places drawn at random, and counts how often the ranges are right. With that you can also correct the areas.'),
      { label: 'Go by form as well', why: 'Shapes. Threshold knows only values. Shapes can pick out the round or rectangular ones, from the same raster if you choose it there.', pick: () => (chooseRaster('shapes', r.ranges && !r.ranges.raster.id.startsWith('layer') ? r.ranges.raster.id : IMAGE), openMethod('shapes')) },
      { label: 'Let several bands decide', why: 'Teach. If two things share a range whatever you do, one raster is not enough to tell them apart.', pick: goTo('teach') },
      save,
    ],
    group: [
      { label: 'Join groups that are the same thing', why: 'Click the eye beside a group to see it alone. Give two groups the same name to join them.', pick: () => void (s.openPrompt.value = null) },
      { label: 'Ask for more groups', why: 'If one group mixes things you need apart.', pick: again },
      { label: 'Turn it into a proper map', why: 'Teach. You now know which kinds of ground the image can tell apart, so use those as your classes.', pick: goTo('teach') },
      ...testIt('Test how well the groups fit', 'Name them first. It then asks you what is really there at places drawn at random, and counts how often the names are right.'),
      save,
    ],
    teach: [
      { label: 'Add examples where it is unsure', why: 'Click a few places inside the stripes, then run it again. A handful there helps more than many in easy places.', pick: () => (again(), void (s.showing.value = 'unsure')) },
      ...testIt('Test it at random places', 'It hides the map, asks you what is really there, and counts how often the map was right. This is the figure to report.'),
      { label: `Try a ${otherWay(r).name.toLowerCase()}`, why: 'It learns from the same examples in another way. Then split the screen, or stack the two maps in Layers. Where they disagree is where to look closer.', pick: () => void document.getElementById('again')?.focus() },
      ...(r.settings.fingerprints || s.trained.value ? [] : [{ label: 'Add satellite fingerprints', why: 'They sum up a whole year of satellite images, and help most when examples are few. Switch them on and make the map again. This one stays in Layers.', pick: () => (again(), void (s.teachPrints.value = true)) }]),
      { label: 'See which classes it mixes up', why: 'Open “The numbers behind it” below. Two classes that often swap may need more examples, or may be one class.', pick: () => ((s.sections.value = { ...s.sections.value, numbers: true }), void (s.openPrompt.value = null)) },
      save,
    ],
    compare: [
      { label: 'Try a third date', why: 'A change that lasts shows again against another year. One bad picture does not.', pick: again },
      { label: 'Check a few changes by eye', why: 'Switch between the two dates at the top of the map and watch one place. Cloud edges, shadows and harvests are the usual false alarms.', pick: () => void (s.showing.value = 'second') },
      ...testIt('Count how many changes are real', 'Look at places drawn at random on both dates. You learn how many of the changes are false, and how many were missed.'),
    ],
    shapes: [
      { label: 'Check the matches one by one', why: 'Start with the largest. Fields and roofs are regular too, so rule those out first.', pick: () => void (s.step.value = 'save') },
      { label: 'See whether another index shows them', why: 'Highlight. A shape that is also damp, or greener, is a stronger lead than a shape alone.', pick: goTo('highlight') },
      ...(r.also?.slope || !canUse(s.scene.value!.bands).slope ? [] : [{ label: 'Let the slope of the ground count too', why: 'Banks, mounds and ditches then make edges of their own. This switches it on, and you find the shapes again.', pick: () => (again(), chooseRaster('shapes', IMAGE), void (s.alsoUse.shapes.slope.value = true)) }]),
      { label: 'Trace one of them exactly', why: 'Outline. Its edge follows the picture more closely, and you can correct it by hand.', pick: goTo('outline') },
      ...testIt('Count how many matches are right', 'It asks you about places drawn at random, inside and outside the matches, so you also learn how much was missed.'),
    ],
    outline: [
      { label: 'See whether it is there on another date', why: 'Open another date of this place in Look, then come back to Outline. Your outlines are laid over it, so you can see whether the edge still fits.', pick: () => void (s.step.value = 'look') },
      { label: 'Look for others like it', why: 'Find alike. Mark this one as the example, and it lists the places that look most like it.', pick: goTo('alike') },
      { label: 'Look for others by their form', why: 'Shapes. You now know how large the feature is and how round or rectangular, so set the size and form to match.', pick: goTo('shapes') },
      ...testIt('Test the outlines against a survey', 'Open areas from a survey as ground truth, or draw them, and see how far the two agree.'),
      save,
    ],
    season: [
      { label: 'Click a mark, and then the ground beside it', why: 'Two curves say more than any map. Look for the weeks in which they part and come together again.', pick: () => void (s.openPrompt.value = null) },
      { label: 'See the picture from that time', why: 'Opens the date that is chosen under “Step through the dates”, next to the map.', pick: () => void openDay(r.season!, r.season!.day, () => (s.showing.value = 'second')) },
      { label: 'Follow another year', why: 'Change the dates and run it again. Both results stay in Layers. A buried feature can come back in the same place, and this year’s farming does not.', pick: () => (again(), void (s.openPrompt.value = sourceNow.value === 'online' ? 'season-period' : null)) },
      { label: 'Look for its form', why: 'Open the best date as your image first, and then run Shapes on it. Straight sides and right angles say more about people than any score.', pick: goTo('shapes') },
      ...testIt('Test its strongest places', 'It asks you about places drawn at random, inside and outside the marked part, and counts how often the marks are right.'),
      save,
    ],
    alike: [
      { label: 'Trace the right ones', why: 'Outline. It gives each find an edge, a size and a name, which a point does not.', pick: goTo('outline') },
      { label: 'Look for them on another date', why: 'Open another date of this place in Look, then search again. Your examples stay where they are. A find that comes back on a second date is a stronger lead.', pick: () => void (s.step.value = 'look') },
      { label: 'Check them against what is known', why: 'Download the places found, and lay them over your site records in QGIS. What you called wrong is in the file too, because it says how good the search was.', pick: () => void (s.step.value = 'save') },
    ],
    named: [
      { label: 'Ask in another way', why: 'Another word, or a boxed example. A place that comes back both times is a stronger lead.', pick: again },
      { label: 'Set it beside Find alike', why: 'Find alike goes by another model. Your boxed examples are there already.', pick: goTo('alike') },
      { label: 'See whether they are there on another date', why: 'Open another date of this place in Look, then run it again. A mound is there both times. A shadow or a heap of hay is not.', pick: () => void (s.step.value = 'look') },
      { label: 'Correct an edge by hand', why: 'Outline. Its model traces one thing at a time, and your clicks correct it.', pick: goTo('outline') },
      ...testIt('Count how many are right', 'It asks you about places drawn at random, inside and outside the outlines, so you also learn how much was missed.'),
      save,
    ],
    unusual: [
      { label: 'See whether they come back on another date', why: 'Open another date of this place in Look, then run it again. A thing in the ground is there both times. A vehicle, a glint or a wisp of cloud is not.', pick: () => void (s.step.value = 'look') },
      { label: 'Look for more of one of them', why: 'Find material. Click the one that interests you, and it marks everywhere that reflects light in the same way.', pick: goTo('material') },
      { label: 'Trace the ones worth keeping', why: 'Outline. It gives a place an edge, a size and a name to put in your records.', pick: goTo('outline') },
      ...testIt('Count how many lead somewhere', 'It asks you about places drawn at random, inside and outside the marked part. For a first survey, a few good leads among many false ones can be a fine result.'),
      save,
    ],
    material: [
      { label: 'Look at the best place you did not click', why: 'List the strongest places below, and see whether the material is really there. If something else scores as high, the image cannot tell the two apart.', pick: () => (findSpots(), void (s.openPrompt.value = null)) },
      { label: 'Score it the other way', why: 'By amount or by kind. A place that is high in both is a stronger lead.', pick: () => void document.getElementById('again')?.focus() },
      { label: 'Teach it beside its look-alikes', why: 'Teach. When one other thing keeps scoring high, give each of them a class with examples, and let the method learn what sets them apart.', pick: goTo('teach') },
      ...testIt('Test it at random places', 'It asks you about places drawn at random, inside and outside the marked part, and counts how often the score is right.'),
      save,
    ],
    unmix: [
      ...(r.mixture?.from === 'image' ? [{ label: 'Use pure places you know', why: 'Click examples of each kind of ground in Teach, then unmix with those. The shares are then of something you chose, and can be compared between dates.', pick: () => ((s.mixFrom.value = 'examples'), openMethod('teach')) }] : []),
      { label: 'See what is left unexplained', why: 'A clear shape there is made of something that is not on the list. That can be the most interesting ground in the image.', pick: () => (showPart('misfit'), void (s.openPrompt.value = null)) },
      { label: 'Find where one of them is purest', why: 'Press the eye beside a material and move the slider. What is left can be listed, saved, and tested with Check accuracy.', pick: () => (showPart(1), void (s.openPrompt.value = null)) },
      { label: 'Compare it with a plain index', why: 'Highlight. For green plants, plant health shows more and less just as well. What unmixing adds is a percentage, and an answer for soil and other ground.', pick: goTo('highlight') },
      save,
    ],
  };
  return <Options items={items[r.method]} />;
}

function afterPca(p: PcaTable, save: Option): Option[] {
  const next = p.shown === 'mix' ? 1 : p.shown + 1;
  const about = p.shown === 'mix' ? 1 : p.shown;
  const scene = s.scene.value!;
  const three = leaning(p, about, 3);
  const items: Option[] = [];
  if (next <= p.explained.length) items.push({ label: `Look at component ${next} by itself`, why: 'Go through them one at a time. A faint feature often sits in one of the weaker ones, away from the big differences.', pick: () => showComponent(next) });
  if (three.length === 3) items.push({ label: 'Mix the bands that count most in it', why: `${capital(list(three.map((k) => lower(scene.bands.find((b) => b.key === k)!.label))))}. Shows in plain bands what the component brought out, in Look.`, pick: () => mixThese(three) });
  items.push({ label: 'Follow it up with one index', why: 'A component means something only in this image. A score such as plant health means the same everywhere, so you can compare it and report it.', pick: () => void document.getElementById('again')?.focus() });
  items.push(save);
  return items;
}

/** Shows three bands as red, green and blue in the Look step. */
export function mixThese(three: BandKey[]): void {
  batch(() => {
    s.mix.value = { count: 3, bands: three as Mix['bands'], pair: s.mix.value?.pair ?? 'red-cyan' };
    s.viewId.value = 'mix';
    s.openPrompt.value = null;
    s.step.value = 'look';
  });
}
