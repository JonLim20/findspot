import { bestMeasure, GOALS, suggestMethods } from '../../core/suggest';
import { measureById, measureProblem } from '../../core/measures';
import type { AnalysisResult, MethodId } from '../../core/types';
import * as s from '../../state';
import { METHODS } from '../methods';
import { Options, Prompt, type Option } from '../parts';

/** The questions a specialist would ask at each point of the Analyse step, each with a short answer. */

export function openMethod(id: MethodId): void {
  s.openMethod.value = id;
  s.methodFace.value = s.result.value?.method === id ? 'result' : 'explain';
  s.openPrompt.value = null;
}

export function ChoosingAMethod() {
  const goal = s.goal.value;
  return (
    <div class="prompts">
      <Prompt id="which-method" ask="Which method suits my question?">
        <p>What are you after?</p>
        <div class="goals" role="group" aria-label="What you are after">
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
      </Prompt>
      <Prompt id="work-order" ask="In what order would a specialist work?">
        <ul class="plain">
          <li>
            <strong>Simplest first.</strong> If one score in Highlight already shows the feature, nothing more complicated will be more convincing.
          </li>
          <li>
            <strong>Then see what can be told apart.</strong> Group shows which kinds of ground the image can separate, before you name any.
          </li>
          <li>
            <strong>Then map it.</strong> Teach takes the longest, and gives a map with a tested score that you can report.
          </li>
          <li>
            <strong>Then try to prove yourself wrong.</strong> Run Compare on another date. A real feature in the ground usually comes back, and a chance pattern does not.
          </li>
        </ul>
      </Prompt>
    </div>
  );
}

/** Questions about the settings of one method. */
export function MethodPrompts({ id }: { id: MethodId }) {
  return (
    <div class="prompts">
      {id === 'highlight' && <WhichScore />}
      {id === 'group' && <HowManyGroups />}
      {id === 'teach' && <GoodExamples />}
      {id === 'compare' && <WhichDate />}
      {id === 'compare' && <HowStrict />}
      {(id === 'group' || id === 'teach' || id === 'shapes') && <WhichBands />}
      <WhenToUse id={id} />
    </div>
  );
}

function WhenToUse({ id }: { id: MethodId }) {
  const m = METHODS[id];
  return (
    <Prompt id={`when-${id}`} ask={`When is ${m.name} the right choice?`}>
      <p>{m.needs}</p>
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
  { id: 'nbr', label: 'Recent burning', why: 'Burnt ground. It fades as plants grow back, so the date matters.' },
  { id: 'relief', label: 'Mounds, banks and hollows', why: 'Bumps and hollows. It takes away the wider slope and leaves local ups and downs.' },
  { id: 'slope', label: 'Terraces and edges', why: 'Steepness.' },
  { id: 'rvi', label: 'Forest against open ground', why: 'Radar plant cover.' },
  { id: 'rough', label: 'Buildings and rough ground', why: 'Radar brightness.' },
];

function WhichScore() {
  const scene = s.scene.value!;
  const now = s.highlightMeasure.value ?? bestMeasure(s.goal.value, scene)?.id ?? 'pca';
  const items: Option[] = SCORES.flatMap((x) => {
    const m = measureById(x.id);
    if (!m.kinds.includes(scene.kind) || measureProblem(m, scene) || (x.id === 'gli' && scene.bands.some((b) => b.key === 'nir'))) return [];
    return [{ label: x.label, why: x.why, pick: () => void (s.highlightMeasure.value = x.id), on: now === x.id }];
  });
  items.push({ label: 'I do not know what to look for', why: 'Strongest patterns. It lets the image decide, and it often brings out things nobody thought to look for.', pick: () => void (s.highlightMeasure.value = 'pca'), on: now === 'pca' });
  return (
    <Prompt id="which-score" ask="Which score suits my question?">
      <p>A score works when your feature and the ground beside it differ in the bands it uses. To find out, click both of them on the image in Look and compare the bars.</p>
      <Options items={items} />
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
      </ul>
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
    </Prompt>
  );
}

function WhichBands() {
  const scene = s.scene.value!;
  const leaveOut = (keys: string[]) => {
    const present = scene.bands.map((b) => b.key).filter((k) => keys.includes(k));
    return { pick: () => void (s.bandsLeftOut.value = present), on: s.bandsLeftOut.value.join() === present.join() };
  };
  const has = (k: string): boolean => scene.bands.some((b) => b.key === k);
  const items: Option[] = [{ label: 'Use all of them', why: 'The right start. More kinds of light usually separate more kinds of ground.', ...leaveOut([]) }];
  if (has('blue') && scene.bands.length > 3) items.push({ label: 'Leave out blue', why: 'When there is haze. Blue light scatters most in the air, so haze shows there first.', ...leaveOut(['coastal', 'blue']) });
  if (has('height')) items.push({ label: 'Leave out height', why: 'To go by the form of the land. With height in, a hill and a valley floor differ even when both are flat.', ...leaveOut(['height']) });
  return (
    <Prompt id="which-bands" ask="Which bands should I use?">
      <Options items={items} />
      <p>You can switch single bands on and off under Fine settings.</p>
    </Prompt>
  );
}

/** Questions about a finished result. */
export function ResultPrompts({ r }: { r: AnalysisResult }) {
  return (
    <div class="prompts">
      {r.method === 'shapes' && (
        <Prompt id="right-size" ask="How do I know the size is right?">
          <p>Find something on the map whose outline you know, such as a pond or a field, and move the slider until one shape fits it. If it is cut into pieces, go bigger. If it has swallowed its neighbours, go smaller.</p>
          <p>There is no single right size for a whole landscape. Specialists run through several, and note which size each feature shows at.</p>
        </Prompt>
      )}
      <Prompt id="how-far-trust" ask="How far can I trust this?">
        <ul class="plain">{r.checks.map((t) => <li key={t}>{t}</li>)}</ul>
      </Prompt>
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
    highlight: [
      { label: 'Try a second score', why: 'If the feature shows in two scores that use different bands, it is less likely to be chance.', pick: again },
      { label: 'Look for it on another date', why: 'Compare. Something buried tends to come back in the same place, while a wet patch or a mown strip does not.', pick: goTo('compare') },
      { label: 'Look for its form', why: 'Shapes. Straight sides and right angles say more about people than any score.', pick: goTo('shapes') },
      save,
    ],
    group: [
      { label: 'Join groups that are the same thing', why: 'Click a colour to see one group alone. Give two groups the same name to join them.', pick: () => void (s.openPrompt.value = null) },
      { label: 'Ask for more groups', why: 'If one group mixes things you need apart.', pick: again },
      { label: 'Turn it into a proper map', why: 'Teach. You now know which kinds of ground the image can tell apart, so use those as your classes.', pick: goTo('teach') },
      save,
    ],
    teach: [
      { label: 'Add examples where it is unsure', why: 'Click a few places inside the stripes, then run it again. A handful there helps more than many in easy places.', pick: again },
      { label: 'See which classes it mixes up', why: 'Open “The numbers behind it” below. Two classes that often swap may need more examples, or may be one class.', pick: () => ((s.sections.value = { ...s.sections.value, numbers: true }), void (s.openPrompt.value = null)) },
      save,
    ],
    compare: [
      { label: 'Try a third date', why: 'A change that lasts shows again against another year. One bad picture does not.', pick: again },
      { label: 'Check a few changes by eye', why: 'Look at the largest ones on the picture. Cloud edges, shadows and harvests are the usual false alarms.', pick: () => void (s.step.value = 'save') },
    ],
    shapes: [
      { label: 'Check the matches one by one', why: 'Start with the largest. Fields and roofs are regular too, so rule those out first.', pick: () => void (s.step.value = 'save') },
      { label: 'See whether another score shows them', why: 'Highlight. A shape that is also damp, or greener, is a stronger lead than a shape alone.', pick: goTo('highlight') },
    ],
  };
  return <Options items={items[r.method]} />;
}
