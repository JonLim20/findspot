import { batch } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import { sayOnMap } from '../../actions';
import { inText, list } from '../../core/describe';
import { featureNames, type SavedModel } from '../../core/model';
import type { AnalysisResult, MethodId } from '../../core/types';
import { MODEL_FILES, openModel, putAwayTrained, sortedNow, SPECTRA_FILES, openSpectra, trainedNow } from '../../models';
import * as s from '../../state';
import { ToAccuracy } from '../accuracy/ToAccuracy';
import { fileStem, modelFile, saveFile, spectraFile } from '../export';
import { METHODS } from '../methods';
import { Papers } from '../Papers';
import { Button, Icon, Prompt } from '../parts';

/** Everything on screen about what was learned on one image and is used on another. */

/** A link that lets the user choose a file. */
function FileLink({ id, tip, accept, open, children }: { id: string; tip: string; accept: string; open: (file: File) => void; children: ComponentChildren }) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" class="link" data-tip={tip} onClick={() => file.current?.click()}>
        {children}
      </button>
      <input
        ref={file}
        id={id}
        type="file"
        accept={accept}
        hidden
        onChange={(e) => {
          const chosen = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (chosen) open(chosen);
        }}
      />
    </>
  );
}

/** Opens a model here. One of the other method goes where it belongs. */
async function openHere(file: File): Promise<void> {
  const method = await openModel(file);
  if (method) goToModel(method);
}

/** Shows the method that a file was opened for, ready to run. Without an image, the file waits there. */
function goToModel(method: MethodId): void {
  if (!s.scene.value) return sayOnMap(`Opened. It waits in ${METHODS[method].name} until you have an image`);
  batch(() => {
    s.step.value = 'analyse';
    s.openMethod.value = method;
    s.methodFace.value = 'explain';
    s.openPrompt.value = null;
  });
  // What it says about the file is what matters now, and it can lie below the edge of the panel.
  requestAnimationFrame(() => document.querySelector('.in-use, #open-spectra')?.closest('.in-use, .field')?.scrollIntoView({ block: 'center' }));
}

/** Whether a file looks like something that was learned on another image. */
export const isLearned = (f: File): boolean => /\.(onnx|csv)$/i.test(f.name);

/** Opens such a file when it is dropped on the page. */
export async function openLearned(file: File): Promise<void> {
  const now = s.openMethod.value;
  const method = /\.csv$/i.test(file.name) ? await openSpectra(file, now === 'material' || now === 'unmix' ? now : null) : await openModel(file);
  if (method) goToModel(method);
}

export const OpenTrained = () => (
  <FileLink id="open-model" accept={MODEL_FILES} open={(f) => void openHere(f)} tip="Opens a trained model that you or a colleague saved here (.onnx). It can map this image at once, and you can go on teaching it.">
    Open a trained model
  </FileLink>
);

export const OpenGroups = () => (
  <p class="row small links">
    <FileLink id="open-groups" accept={MODEL_FILES} open={(f) => void openHere(f)} tip="Opens groups that you saved from another image (.onnx) and sorts this image into the same ones, so that a colour means the same ground in both maps.">
      Open saved groups
    </FileLink>
  </p>
);

const count = (n: number, one: string): string => `${n.toLocaleString('en-GB')} ${one}${n === 1 ? '' : 's'}`;

function InUse({ id, name, about, problem, notes, putAway, away, children }: { id: string; name: string; about: string; problem: string | null; notes: string[]; putAway: () => void; away: string; children?: ComponentChildren }) {
  return (
    <section class="in-use" id={id}>
      <div class="row between">
        <strong class="file-name" data-tip={name}>
          {name}
        </strong>
        <Button kind="quiet" tip={away} onClick={putAway}>
          Put away
        </Button>
      </div>
      <p class="small">{about}</p>
      {problem ? <p class="small warn">{problem}</p> : children}
      {!problem && notes.map((t) => <p key={t} class="small warn">{t}</p>)}
    </section>
  );
}

/** The trained model that Teach uses, and what it will do. */
export function TrainedModel() {
  const t = trainedNow.value;
  if (!t) return null;
  const { model, fresh } = t;
  const saved = new Set(model.training.group).size;
  return (
    <InUse
      id="trained-model"
      name={t.name}
      about={`Trained model: ${model.learnt.trees ? 'random forest' : 'support vector machine'}, ${count(model.classes.length, 'class').replace('classs', 'classes')} from ${count(saved, 'example')} on ${[...model.before, t.from].join(' and ')}.`}
      problem={t.problem}
      notes={t.notes}
      putAway={putAwayTrained}
      away="Stops using this model and takes away its classes, except those that you gave examples here. The file itself is not touched."
    >
      <p class="small" id="model-plan">
        {t.asItIs
          ? 'It is ready to make the map as it is. About five examples for each class on this image usually make that map much better. It then learns from both.'
          : `It will learn again from its own examples${fresh > 0 ? ` and ${count(fresh, 'new one')}` : ', because its classes or settings changed'}.`}
      </p>
    </InUse>
  );
}

/** The saved groups that Group sorts into. */
export function SavedGroups() {
  const t = sortedNow.value;
  if (!t) return null;
  return (
    <InUse id="saved-groups" name={t.name} about={`Saved groups: ${list(t.model.classes.map((c) => c.name))}, found on ${t.from}.`} problem={t.problem} notes={t.notes} putAway={() => void (s.sorted.value = null)} away="Stops using these groups, so that Group finds new ones in this image. The file itself is not touched.">
      <p class="small">Every pixel will join the nearest of these groups. No new ones are looked for.</p>
    </InUse>
  );
}

/** Under Fine settings, in place of the choices that a saved model has made already. */
export function ModelDecides({ model }: { model: SavedModel }) {
  const names = model.method === 'teach' ? featureNames({ ...model, snippets: null, prints: null }) : model.used.map((k) => model.bands.find((b) => b.key === k)!.label);
  return (
    <p class="small muted">
      The saved {model.method === 'teach' ? 'model' : 'groups'} decide{model.method === 'teach' ? 's' : ''} what to look at: {list(names.map(inText))}
      {model.method === 'teach' && model.snippets && ', and how much the ground looks like the snippets it cut from its first image'}
      {model.method === 'teach' && model.prints && ', and satellite fingerprints'}.
    </p>
  );
}

// ---------- Spectra ----------

export const OpenSpectra = ({ use }: { use: 'material' | 'unmix' }) => (
  <FileLink
    id="open-spectra"
    accept={SPECTRA_FILES}
    open={(f) => void openSpectra(f, use)}
    tip="Opens a table (.csv) with a row for each band and a column for each material. Findspot saves such tables, and you can write your own, for example from a field spectrometer. Its values must be in the units of this image."
  >
    {s.spectra.value ? 'Open another table' : 'Open a table of spectra'}
  </FileLink>
);

// ---------- After a result ----------

/** What a result learned that can be used on another image, and the file that holds it. Groups of one raster have none, because another image has no such raster yet. */
export function learnedBy(r: AnalysisResult): { name: 'trained model' | 'groups' | 'spectra'; tip: string; save(): void } | null {
  if (r.model) {
    const teach = r.model.method === 'teach';
    return {
      name: teach ? 'trained model' : 'groups',
      tip: teach
        ? `What was learned here, as one file (ONNX). Open it in Teach on another image${r.settings.fingerprints ? '' : ', or run it in QGIS or Python'}. It holds what the example pixels reflect, but no positions.`
        : 'These groups with their names and colours, as one file (ONNX). Open it in Group on another image, or run it in QGIS or Python. It holds no positions.',
      save: () => saveFile(`${fileStem()}-model.onnx`, modelFile()),
    };
  }
  if (r.mixture || r.method === 'material')
    return {
      name: 'spectra',
      tip: 'What each material reflects in every band, as a table (CSV). Open it in Unmix or Find material on another image, or in a spreadsheet, R or Python. It holds no positions.',
      save: () => saveFile(`${fileStem()}-spectra.csv`, spectraFile()),
    };
  return null;
}

/** Saves what was learned. It stands at the foot of a result, and once more where its use is explained. */
export function SaveLearned({ r, id = 'save-learned' }: { r: AnalysisResult; id?: string }) {
  const it = learnedBy(r);
  return it && (
    <Button id={id} tip={it.tip} onClick={it.save}>
      <Icon name="download" /> Save the {it.name}
    </Button>
  );
}

/** How to use what was learned on another image or in another program, and what to expect of it. */
export function ReusePrompt({ r }: { r: AnalysisResult }) {
  if (!learnedBy(r)) return null;
  if (r.method === 'teach') {
    return (
      <Prompt id="reuse" ask="Can I use this on another image, or in another program?">
        <p>Yes. Save the trained model, open another image, and open the file in Teach there. It maps the image without new examples, or learns on from the ones you add.</p>
        <SaveLearned r={r} id="save-model-here" />
        <ul class="plain">
          <li>
            <strong>Expect it to do worse there.</strong> Light, damp and plants change between two pictures, so the same ground reflects something else. In our test on six areas, a model was right 74% of the time on its own image, 63% on the same place a year later, 59% in another season, and 49% at another place. The same satellite, season and kind of land work best.
          </li>
          <li>
            <strong>Add a few examples there.</strong> Five for each class brought it back to about 70%. Ground unlike anything it has seen is striped, so that is a good place to click.
          </li>
          <li>
            <strong>Test it there.</strong> The score you have belongs to this image. <ToAccuracy /> measures it afresh on the new one.
          </li>
          <li>
            <strong>In QGIS or Python.</strong> The file is in the open format ONNX. The free QGIS plugin Deepness runs it on a file of image bands saved here. <GuideLink />{r.settings.fingerprints ? ' This model also needs the 64 fingerprints as bands, which Findspot does not save, so keep it for Findspot.' : ''}{r.also?.slope ? ' This model also needs one more band, the slope of the ground in degrees, after those of the image.' : ''}
          </li>
        </ul>
        <Papers
          list={[
            { id: 'knorn', on: 'a forest map carried across neighbouring images, which lost about 2% at each step' },
            { id: 'woodcockForest', on: 'using a trained model at other places and dates' },
            { id: 'meyer', on: 'knowing where a model no longer holds' },
            { id: 'deepness', on: 'the QGIS plugin that runs such files' },
          ]}
        />
      </Prompt>
    );
  }
  if (r.method === 'group') {
    return (
      <Prompt id="reuse" ask="Can I use the same groups on another image?">
        <p>Yes. Group finds new groups in every image, so “group 3” means something else each time. Name and join your groups first, save them, and open the file in Group on another image. A colour then means the same ground in both maps.</p>
        <SaveLearned r={r} id="save-model-here" />
        <p>It works best with the same satellite and a similar season. Every pixel joins its nearest group, even ground that the first image did not have, and nothing marks that. If a group looks wrong there, find new ones instead.</p>
        <p>The file is in the open format ONNX, which QGIS (with the free plugin Deepness) and Python can run too. <GuideLink /></p>
        <Papers list={[{ id: 'woodcockForest', on: 'using what one image taught at other places and dates' }, { id: 'deepness', on: 'the QGIS plugin that runs such files' }]} />
      </Prompt>
    );
  }
  const it = r.mixture ? 'these materials' : 'this material';
  return (
    <Prompt id="reuse" ask={`Can I look for ${it} in another image?`}>
      <p>
        Yes. Save what {r.mixture ? 'they reflect' : 'it reflects'} as a table, open another image, and open the table in {r.mixture ? 'Unmix' : 'Find material'} there.{r.mixture ? ' The shares are then of the same materials, so they can be compared between dates.' : ' You then need no clicks.'}
      </p>
      <SaveLearned r={r} id="save-spectra-here" />
      <p>Use surface reflectance, from the same satellite. The same soil reflects less when it is damp and more when it is freshly dry, so spectra from another season can be off.</p>
      <Papers list={[{ id: 'somers', on: 'why one line on the chart never fits a material everywhere' }]} />
    </Prompt>
  );
}

/** Steps for other programs change with those programs, so they stand in the guide and not here. */
const GuideLink = () => (
  <a href="https://github.com/JonLim20/findspot/blob/main/docs/USING_FINDSPOT.md#use-what-a-method-learned-elsewhere" target="_blank" rel="noreferrer" data-tip="The steps in QGIS, and a short Python script, in the guide on GitHub. Opens in a new tab.">
    See the steps
  </a>
);
