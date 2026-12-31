import { runTeach } from '../../actions';
import { COSTS, GAMMAS } from '../../core/svm';
import type { AnalysisResult, Learner } from '../../core/types';
import * as s from '../../state';
import { ToAccuracy } from '../accuracy/ToAccuracy';
import { Papers } from '../Papers';
import { Choice, Options, Prompt, Slider, Toggle } from '../parts';

/** The two ways in which Teach can learn from the same examples. */
const WAYS: { id: Learner; name: string; note: string; tip: string }[] = [
  { id: 'forest', name: 'Random forest', note: 'Many small trees vote', tip: 'Many small decision trees learn from your examples and vote on every pixel. Quick, with hardly anything to set.' },
  { id: 'svm', name: 'Support vector machine', note: 'Finds the widest gap', tip: 'Finds the border with the widest gap between every two classes. Does well with few examples, and takes longer.' },
];

export const wayOf = (r: AnalysisResult): Learner => (r.settings.learner === 'random forest' ? 'forest' : 'svm');

/** The way that a result was not made with. */
export const otherWay = (r: AnalysisResult): (typeof WAYS)[number] => WAYS.find((w) => w.id !== wayOf(r))!;

/** Whether there is a result of the chosen way already. */
export const triedLearner = (): boolean => s.results.value.some((l) => l.result.method === 'teach' && wayOf(l.result) === s.teachBy.value);

export function LearnerChoice() {
  return (
    <div class="field">
      <span class="label">How it learns</span>
      <Choice label="How it learns" value={s.teachBy.value} options={WAYS} onChange={(id) => (s.teachBy.value = id)} />
    </div>
  );
}

export function WhichLearner() {
  const pick = (id: Learner) => ({ pick: () => void (s.teachBy.value = id), on: s.teachBy.value === id });
  return (
    <Prompt id="which-learner" ask="Random forest or support vector machine?">
      <p>Both learn from the same examples, and both are used widely on satellite images. Neither always wins, so try the two on your own area.</p>
      <Options
        items={[
          { label: 'Random forest', why: 'A sound first choice. It is quicker, has hardly any settings, and learns from every example even if you have thousands.', ...pick('forest') },
          { label: 'Support vector machine', why: 'Worth trying when examples are few, or when the trees mix up two classes. It can take longer, and learns from at most 1,500 examples.', ...pick('svm') },
        ]}
      />
      <p>
        We tried both on six Sentinel-2 images, with 8 and with 20 examples in each class, and checked them against the ESA WorldCover map. The support vector machine agreed with that map in about 2 more places out of 100 on average. On two of the images the trees did as well with few examples. Going from 8 to 20 examples helped more than either choice.
      </p>
      <p>
        Where the two maps disagree, look closer or add examples. To see which one is better here, test both with the same check points in <ToAccuracy />.
      </p>
      <Papers list={[{ id: 'sheykhmousa', on: 'a review of studies that compared the two' }]} />
    </Prompt>
  );
}

/** Settings of the support vector machine, for those who want to set them by hand. */
export function MachineSettings() {
  const now = s.teachSetting.value;
  const change = (part: Partial<NonNullable<typeof now>>): void => void (s.teachSetting.value = { ...now!, ...part });
  return (
    <>
      <Toggle
        id="svm-tune"
        label="Find the settings by testing"
        tip={`Tries ${COSTS.length * GAMMAS.length} pairs of C and gamma on held-back examples and keeps the best. Switch it off to set them yourself.`}
        on={now === null}
        onChange={(on) => (s.teachSetting.value = on ? null : { cost: COSTS[0], gamma: GAMMAS[0] })}
      />
      {now && (
        <>
          <Slider
            id="svm-cost"
            label={`C: ${Number(now.cost.toPrecision(2)).toLocaleString('en-GB')}`}
            tip="How strictly the border follows your examples. Low lets a few fall on the wrong side for a smoother border. High bends the border to fit each one, wrong examples included."
            min={-1}
            max={4}
            step={0.5}
            value={Math.log10(now.cost)}
            low="Smoother"
            high="Stricter"
            onInput={(v) => change({ cost: 10 ** v })}
          />
          <Slider
            id="svm-gamma"
            label={`Gamma: ${now.gamma === 1 ? 'the usual' : `${now.gamma < 1 ? `1/${1 / now.gamma}` : now.gamma} of the usual`}`}
            tip="How near a pixel must be to an example to be pulled by it. Low gives broad, simple borders. High wraps the border tightly around each example. The usual value is 1 divided by the number of bands and indices in use."
            min={-6}
            max={6}
            step={1}
            value={Math.log2(now.gamma)}
            low="Broader"
            high="Tighter"
            onInput={(v) => change({ gamma: 2 ** v })}
          />
        </>
      )}
    </>
  );
}

/** Runs the same examples through one way or the other, from the result itself. */
export function LearnAgain() {
  return (
    <label class="row small again" for="again">
      Try another way to learn
      <select
        id="again"
        class="slim"
        disabled={s.busy.value !== null}
        value={wayOf(s.result.value!)}
        data-tip="Makes the map again at once from the same examples. The map you have stays in the list of layers, so you can compare the two."
        onChange={(e) => {
          s.teachBy.value = e.currentTarget.value as Learner;
          void runTeach();
        }}
      >
        {WAYS.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** What is calculated, in a paragraph. */
export function LearnerDetail() {
  const texture = s.trained.value ? s.trained.value.model.scale !== null : s.teachTexture.value;
  const doubts = 'Stripes mark pixels further from your examples than those examples are from one another, or where';
  if (s.teachBy.value === 'forest') {
    return (
      <p>
        {s.teachTrees.value} trees. Each click teaches a 3 by 3 pixel patch{texture && ', and the trees also see how rough and how even the ground looks around it'}. Whole clicks are held back from each tree, so the score is an honest test on examples it has not seen. {doubts} under half of the vote agrees.
      </p>
    );
  }
  const own = s.teachSetting.value;
  return (
    <>
      <p>
        A support vector classifier (C-SVC) with a radial basis function (RBF) kernel. Each click teaches a 3 by 3 pixel patch{texture && ', with how rough and how even the ground looks around it'}. Bands and indices are first put on a common scale. Every two classes get a border of their own, and a pixel goes to the class that wins the most pairs.
      </p>
      <p>
        {own
          ? 'You set C and gamma yourself. The score comes from five rounds, each with a fifth of your clicks held back.'
          : `C (${[...COSTS].sort((a, b) => a - b).map((c) => c.toLocaleString('en-GB')).join(', ')}) and gamma (${[...GAMMAS].sort((a, b) => a - b).map((g) => (g < 1 ? `1/${1 / g}` : g)).join(', ')} times 1 divided by the number of bands and indices) are chosen in five rounds, each with a fifth of your clicks held back. The most usual pair that does about as well as the best one is kept. The score comes from clicks that had no part in that choice, so it is an honest test.`}{' '}
        {doubts} the chance of the winning class is under one half.
      </p>
    </>
  );
}
