import { useEffect, useRef, useState } from 'preact/hooks';
import {
  addClass, compareChoice, examplesFile, findSpots, FORMS, highlightChoice, MIN_EXAMPLES, newExamples, openExamples, openPracticeSecond, openSecond, pickFile,
  recolour, recolourTaught, recutShapes, removeClass, renameGroup, runCompare, runGroup, runHighlight, runShapes, runTeach, searchSecond, undoExample, MOST_CLASSES,
} from '../../actions';
import { CLASS_IDEAS, colourSets, isUsing, tooAlike } from '../../core/classColours';
import { sayArea, sayShare, sayWhen } from '../../core/describe';
import { onSensor } from '../../core/library';
import { MEASURES, measureById, measureProblem, MORE_MEASURES, type Measure } from '../../core/measures';
import { stopsFor } from '../../core/ramps';
import { limits, SPOTLIGHT, topThreshold } from '../../core/render';
import { bestMeasure, pcaFirst, suggestMethods } from '../../core/suggest';
import type { Reading } from '../../core/papers';
import type { AnalysisResult, LngLat, MethodId, Scene } from '../../core/types';
import type { Candidate } from '../../sources/catalogue';
import { capital } from '../../sources/local';
import { VECTOR_FILES } from '../../sources/vectors';
import { isOn, layerOf } from '../../layers';
import { sayPixels, seenResult } from '../../pixels';
import * as s from '../../state';
import { MethodPicture } from '../diagrams';
import { fileStem, saveFile } from '../export';
import { sortedNow, teachMissing } from '../../models';
import { sayValue, unitOf } from '../../core/units';
import { LayerControls } from '../LayerControls';
import { runOutline } from '../../outlining';
import { runNamed } from '../../named';
import { followed, runSeason, seasonChoice, seasonMeasure, seasonMissing } from '../../season';
import { pixelSide, runMaterial, runUnmix } from '../../spectral';
import { usesBands } from '../../raster';
import { runThreshold } from '../../threshold';
import { flyToPixels, flyToPoint, visibleBox } from '../MapView';
import { KeepResult } from '../AddLayer';
import { StayInside } from '../OwnLayers';
import { BrowseIndices } from '../Library';
import { Menu, type MenuItem } from '../Menu';
import { LEARNERS, METHODS, PATTERNS } from '../methods';
import { LessonLink } from '../IndexLesson';
import { OnHills, ScorePapers } from '../OnHills';
import { Papers } from '../Papers';
import { Button, Choice, Hint, Icon, More, Options, Prompt, Slider, Toggle, Waiting } from '../parts';
import { BandWord, withBands } from './Bands';
import { CandidateList, PicturesToCome } from './Image';
import { FingerprintChoice, FingerprintDetail } from './Fingerprints';
import { ChoosingAMethod, MethodPrompts, Noticed, openMethod, ResultPrompts } from './MethodHelp';
import { LearnAgain, LearnerChoice, LearnerDetail, MachineSettings, triedLearner, wayOf } from './Learner';
import { Numbers } from './Numbers';
import type { Takes } from '../../alsoUse';
import { AlsoDetail, alsoPapers } from './AlsoUse';
import { Components, PatternTable } from './Patterns';
import { ModelDecides, OpenGroups, OpenTrained, SavedGroups, SaveLearned, TrainedModel } from './Saved';
import { SecondMosaic } from './Mosaic';
import { SeasonDates, SeasonFine, SeasonLooking, SeasonPixels, SeasonSize, SeasonViews } from './Season';
import { OutlineControls } from './Outline';
import { AlikeControls, alikeMissing, AlikeSettings, searchAlike } from './Alike';
import { BeforeYouRun, NamedControls, NamedDetail, namedMissing, NamedSettings } from './Named';
import { publishedIndices } from './OwnIndex';
import { RasterChoice } from './RasterChoice';
import { PatchSettings, ThresholdDetail, ThresholdResult, ThresholdSettings } from './Threshold';
import { TextureChoice, TextureDetail, texturePapers } from './Texture';
import {
  MaterialFine, MaterialSettings, MixtureKey, MixtureParts, runUnusualAndList, SpectralAgain, SpectralDetail, spectralMissing, UnmixSettings, UnusualFine, UnusualSettings,
} from './Spectral';

export function AnalyseStep() {
  const open = s.openMethod.value;
  if (!open) return <MethodList />;
  return s.methodFace.value === 'result' && s.result.value?.method === open ? <ResultCard /> : <ExplainCard id={open} />;
}

function MethodList() {
  const goal = s.goal.value;
  return (
    <>
      <h1>Choose a method</h1>
      <ChoosingAMethod />
      <ul class="methods">
        {suggestMethods(goal, s.scene.value!).map((x) => {
          const m = METHODS[x.method];
          const first = x.method === 'highlight';
          return (
            <li key={x.method} class={first ? 'first' : ''}>
              <button type="button" data-tip={`${m.what} Nothing runs until you say so.`} onClick={() => openMethod(x.method)}>
                <span class="row between">
                  <strong>{titleOf(x.method)}</strong>
                  {!first && goal !== 'unsure' && x.start && <span class="tag">Suits your question</span>}
                </span>
                <span class="asks">{goal === 'unsure' && !first ? m.question : x.reason}</span>
                <span class="technical">{capital(m.technical)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Highlight says in its name that it is where to begin. */
const titleOf = (id: MethodId): string => (id === 'highlight' ? `Suggested start: ${METHODS[id].name}` : METHODS[id].name);

function BackToMethods() {
  return (
    <button
      type="button"
      class="back"
      data-tip="Go back to the list of methods. Your settings and examples are kept."
      onClick={() => {
        s.openMethod.value = null;
        s.mapMode.value = 'none';
      }}
    >
      <Icon name="back" /> All methods
    </button>
  );
}

const RUN: Record<MethodId, () => Promise<void>> = { highlight: runHighlight, threshold: runThreshold, group: runGroup, teach: runTeach, compare: runCompare, shapes: runShapes, outline: () => runOutline(visibleBox()), alike: searchAlike, named: runNamed, unusual: runUnusualAndList, material: runMaterial, unmix: runUnmix, season: runSeason };

function ExplainCard({ id }: { id: MethodId }) {
  const patterns = id === 'highlight' && highlightChoice(s.scene.value!) === 'pca';
  const m = { ...METHODS[id], ...(patterns ? PATTERNS : id === 'teach' ? LEARNERS[s.teachBy.value] : {}) };
  const blocked = whatIsMissing(id);
  return (
    <>
      <BackToMethods />
      <div class="method-head">
        <h1>{layerOf(id) ? METHODS[id].name : titleOf(id)}</h1>
        <p class="technical muted">{capital(m.technical)}</p>
        {/* In one line, so that the first thing to choose is not pushed out of a low window. What each is about stands under “What exactly is calculated”. */}
        <Papers list={m.papers} brief />
      </div>
      <RasterChoice id={id} />
      {id === 'highlight' && <FirstStep />}
      {/* Open until the user closes it, and then closed for every method. Someone back from a result has read it already. */}
      <More name="how" open={s.prompts.value && (id === 'shapes' || (id === 'teach' ? !triedLearner() : !layerOf(id)))} title="How it works" tip="What the method does, in a picture and a few words. If you close it, it stays closed for every method.">
        <figure class="picture how">
          <MethodPicture id={id} patterns={patterns} learner={s.teachBy.value} />
          <figcaption>
            {m.steps.map((t) => (
              <span key={t}>{t}</span>
            ))}
          </figcaption>
        </figure>
        <p>{withBands(m.what)}</p>
      </More>
      <section class="settings">
        {id === 'highlight' && <HighlightSettings />}
        {id === 'threshold' && <ThresholdSettings />}
        {id === 'group' && <GroupSettings />}
        {id === 'teach' && <TeachSettings />}
        {id === 'compare' && <CompareSettings />}
        {id === 'outline' && <p class="small muted">The first time, your browser fetches the model, about 25 MB, and keeps it. The model runs on this computer, and your image never leaves it.</p>}
        {id === 'alike' && <AlikeSettings />}
        {id === 'named' && <BeforeYouRun />}
        {id === 'named' && <NamedSettings />}
        {id === 'unusual' && <UnusualSettings />}
        {id === 'material' && <MaterialSettings />}
        {id === 'unmix' && <UnmixSettings />}
        {id === 'season' && <SeasonSettings />}
        {id !== 'outline' && <StayInside />}
        <MethodPrompts id={id} />
      </section>
      {hasFineSettings(id) && (
        <More name="fine" title="Fine settings" tip="Bands and other choices that have a sensible value already.">
          <FineSettings id={id} />
        </More>
      )}
      <More name="papers" title="What exactly is calculated" tip="The formula or the steps, with the published work behind each.">
        <Detail id={id} />
      </More>
      <div class="run">
        {!blocked && <Noticed id={id} />}
        <Button kind="main" id="run" tip={blocked ?? 'Runs on your own computer. You can stop it at any time.'} disabled={blocked !== null || s.busy.value !== null} onClick={() => void RUN[id]()}>
          {m.run}
        </Button>
        {blocked && <Blocked id={id} why={blocked} />}
        {id === 'season' && !blocked && (
          <>
            <SeasonSize />
            <SeasonPixels />
          </>
        )}
        {!blocked && layerOf(id) && (
          <Button kind="quiet" tip="Go back to the result you already have." onClick={() => openMethod(id)}>
            See the last result
          </Button>
        )}
      </div>
    </>
  );
}

/** What is still missing, as a link to the control that it is about. A greyed-out button is often all that a low window shows. */
function Blocked({ id, why }: { id: MethodId; why: string }) {
  const go = (): void => {
    const to = document.querySelector<HTMLElement>(id === 'teach' ? '.settings .classes' : id === 'compare' ? '.settings .dates' : '.settings');
    to?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    to?.parentElement?.querySelector<HTMLElement>('button:not(.hint), input, select')?.focus({ preventScroll: true });
  };
  return (
    <button type="button" id="blocked" class="link small" data-tip="Goes to the setting that this is about." onClick={go}>
      {why}
    </button>
  );
}

const hasFineSettings = (id: MethodId): boolean => (id !== 'shapes' || usesBands(id)) && id !== 'outline' && id !== 'alike' && id !== 'named' && (id !== 'highlight' || highlightChoice(s.scene.value!) === 'pca');

function FineSettings({ id }: { id: MethodId }) {
  const tidy = s.tidy.value;
  const tidies = id === 'group' || id === 'teach' || id === 'compare';
  if (id === 'season') return <SeasonFine />;
  if (id === 'threshold')
    return (
      <>
        <PatchSettings />
        <Papers list={[{ id: 'huang', on: 'ways to tidy up a finished map, compared' }]} />
      </>
    );
  const known = id === 'teach' ? s.trained.value?.model : id === 'group' ? s.sorted.value?.model : undefined;
  return (
    <>
      {id === 'unusual' && <UnusualFine />}
      {id === 'material' && <MaterialFine />}
      {known ? <ModelDecides model={known} /> : id !== 'compare' && usesBands(id) && <BandPicker />}
      {id === 'teach' && (
        <>
          {!known && <TextureChoice />}
          {s.teachBy.value === 'svm' ? <MachineSettings /> : <Slider id="trees" label={`Number of trees: ${s.teachTrees.value}`} tip="More trees give a steadier map and take longer. Beyond a few hundred the map hardly changes." min={50} max={500} step={50} value={s.teachTrees.value} low="Faster" high="Steadier" onInput={(v) => (s.teachTrees.value = v)} />}
        </>
      )}
      {tidies && (
        <Slider id="tidy" label={`Tidy up single specks: ${['off', 'once', 'twice', 'three times'][tidy]}`} tip="Gives a lone pixel the class of at least five of the nine pixels around it. Thin lines are mostly kept. Off shows the raw result." min={0} max={3} step={1} value={tidy} low="Raw" high="Smooth" onInput={(v) => (s.tidy.value = v)} />
      )}
      <Papers
        list={[
          ...(id !== 'compare' && usesBands(id) ? [{ id: 'palFoody', on: 'when more bands make a map worse' } as const] : []),
          ...(id === 'teach' ? [...texturePapers(), s.teachBy.value === 'svm' ? ({ id: 'hsu', on: 'choosing C and gamma, step by step' } as const) : ({ id: 'probst', on: 'how many trees are enough' } as const)] : []),
          ...(tidies ? [{ id: 'huang', on: 'ways to tidy up a finished map, compared' } as const] : []),
        ]}
      />
    </>
  );
}

function BandPicker() {
  const bands = s.scene.value!.bands.filter((b) => b.key !== 'shade');
  const out = s.bandsLeftOut.value;
  const used = bands.filter((b) => !out.includes(b.key));
  return (
    <div class="field">
      <span class="label">
        <BandWord>Bands</BandWord> to use: {used.length} of {bands.length} <Hint tip="Click a band to leave it out or put it back. At least two are always used. The choice holds for every method that looks at all bands at once." />
      </span>
      <div class="chips" role="group" aria-label="Bands to use">
        {bands.map((b) => {
          const on = !out.includes(b.key);
          const last = on && used.length <= 2;
          return (
            <button type="button" key={b.key} class={on ? 'on' : ''} aria-pressed={on} aria-disabled={last || undefined} data-tip={last ? 'At least two bands are needed.' : on ? `Leave out ${b.label.toLowerCase()}.` : `Use ${b.label.toLowerCase()} again.`} onClick={() => !last && (s.bandsLeftOut.value = on ? [...out, b.key] : out.filter((k) => k !== b.key))}>
              {b.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function whatIsMissing(id: MethodId): string | null {
  if (id === 'compare' && !s.second.value) return 'Choose a second date above and this will be ready.';
  if (id === 'alike') return alikeMissing();
  if (id === 'named') return namedMissing();
  if (id === 'unusual' || id === 'material' || id === 'unmix') return spectralMissing(id);
  if (id === 'season') return seasonMissing();
  if (id === 'teach') return teachMissing();
  if (id === 'group' && sortedNow.value?.problem) return 'Your saved groups cannot be used with this image. Put them away to find new ones.';
  return null;
}

function Detail({ id }: { id: MethodId }) {
  const scene = s.scene.value!;
  const score = id === 'highlight' ? highlightChoice(scene) : id === 'compare' ? compareChoice(scene) : id === 'season' ? (seasonChoice()?.id ?? null) : null;
  const measure = score && score !== 'pca' ? measureById(score) : null;
  const words = id === 'teach' ? LEARNERS[s.teachBy.value] : score === 'pca' ? PATTERNS : METHODS[id];
  return (
    <>
      {measure && (
        <p>
          <strong>
            {measure.name} ({measure.technical})
          </strong>
          <br />
          <code>{measure.formula}</code>
        </p>
      )}
      {id === 'highlight' && score === 'pca' && <p>Bands are put on a common scale, so that a bright band does not outweigh a dark one. Then they are added up, each in its own amount, into a new picture that holds as much of the variation as one picture can. That is component 1. The next holds as much as possible of what is left, and so on, until there are as many components as bands. No two of them repeat each other.</p>}
      {id === 'threshold' && <ThresholdDetail />}
      {id === 'group' && <p>Bands are put on a common scale. Centres are learned from up to 20,000 pixels spread over the image, with four careful starts, and then every pixel joins its nearest centre.</p>}
      {id === 'teach' && <LearnerDetail />}
      {id === 'teach' && <TextureDetail />}
      {id === 'teach' && <FingerprintDetail />}
      {(id === 'teach' || (id === 'shapes' && usesBands(id))) && <AlsoDetail of={id} />}
      {id === 'shapes' && (
        <p>
          Bands are put on a common scale and the image is cut into small pieces about 5 pixels wide. Then the two most alike neighbours join, over and over. Alike means that little detail is lost for each step of border that goes. A rectangular shape is scored by how much of the smallest rectangle around it lies inside its outer edge, a round one by how much of a circle, and a long one by length over width. Holes count as part of the shape, so a moat scores as the enclosure it surrounds.
        </p>
      )}
      {id === 'outline' && (
        <>
          <p>The part of the picture around your box is enlarged to 1,024 pixels, with the colours it has on the map. The model reads it once, and then answers each box or click in under a second. It learned from the SA-1B collection of 11 million photos, and was not trained on satellite images.</p>
          <p>
            We tried it on 12 known features from 170 m to 5 km across, such as Angkor Wat, Maiden Castle and Monks Mound, in Sentinel-2 and NAIP images. With a box drawn loosely by up to a fifth, the traced and mapped outlines overlapped by 76% on average. Two clicks on the largest mistakes raised that to 85%, and four to 87%. It failed on Serpent Mound, which is long and thin, and that is not in the averages. A single click without a box reached 52%. No score the model gives said reliably which outlines were good, so none is shown.
          </p>
        </>
      )}
      {id === 'alike' && (
        <>
          <p>
            The image is enlarged or shrunk until an example is 42 pixels wide, and read in parts of 448 by 448 pixels, with the colours it has on the map. The model gives 384 numbers for every 14 pixels. Findspot averages them over each place, takes off 70% of the average around it, and compares the direction of what is left with your examples. A likeness of 1 is the same direction and 0 is nothing in common. Your answers move the direction towards the right finds, and half as strongly away from the wrong ones.
          </p>
          <p>
            We tried it on known sites in six areas, with one example each time and a box up to 30% too large. Of the first six places it listed, this many were right on average: 4.1 for the mounds at Moundville, 2.8 for tells and villages in the Khabur valley, 2.0 and 1.6 for the tombs at Furuichi and Mozu, 1.7 for the pyramids from Saqqara to Dahshur, and 0.9 for the low mounds at Cahokia. Yes and No answers over three rounds brought up to 49% more of the known sites into the first 24, but none at Mozu. The model learned from ordinary photos and was not trained on satellite images.
          </p>
        </>
      )}
      {id === 'named' && <NamedDetail />}
      {(id === 'unusual' || id === 'material' || id === 'unmix') && <SpectralDetail id={id} />}
      {id === 'season' && (
        <>
          <p>
            On each date, every pixel is compared with the middle value of the ground around it, in a square twice as wide as the widest mark. What a pixel always has over its surroundings, such as a road beside a field, is taken off. The rest is divided by its ordinary scatter, which is measured for each date and each place, so that hazy dates and restless ground count for less. A run of clear dates in a row is as strong as its weakest date, and the map shows the strongest run of each pixel.
          </p>
          <p>The curves, and the maps of the whole period, come from a smooth line through the clear dates (Whittaker smoothing). The line goes no further than the first and last clear date of each place.</p>
          <p>
            We tried it on the buried Roman town of Venta Icenorum in Norfolk with 34 Sentinel-2 dates from the dry year of 2018. The street grid came out as places that were lower for a while. Of the pixels on known streets, 56% were among the strongest 5% of the map. Neither the highest value nor the middle value of the year showed them. Some single dates around 3 July do, and the curves tell you which dates to look at. We also hid false marks one pixel wide in real dates. Faint ones that lasted a month were often missed.
          </p>
        </>
      )}
      {id === 'compare' && <p>Later minus earlier. A change counts when it is larger than the ordinary scatter between the dates, measured by the median absolute deviation.</p>}
      <Papers list={[...(measure?.papers ?? []), ...words.papers, ...words.finer]} />
    </>
  );
}

const SHELVES: { id: Measure['about'] | 'all'; title: string }[] = [
  { id: 'all', title: 'All bands' },
  { id: 'plants', title: 'Plants' },
  { id: 'water', title: 'Water' },
  { id: 'ground', title: 'Ground' },
  { id: 'form', title: 'Form' },
];

/** What scores need to know about the bands they would be worked out from. */
type Scored = Pick<Scene, 'bands' | 'units' | 'kind' | 'sensorId'>;

/** Every score, sorted by what it is about, with its technical name beside it. */
function Scores({ use, label, value, withPca, suggested, about, onChange }: { use: 'highlight' | 'compare' | 'season'; label: string; value: string; withPca: boolean; suggested: string | null; about?: Scored; onChange: (id: string) => void }) {
  const options = measureOptions(withPca, suggested, about);
  const more = moreScores(value, about);
  const beyond = more.flatMap((g) => g.items).some((x) => x.id === value);
  return (
    <div class="scores" role="radiogroup" aria-label={label}>
      {SHELVES.map((shelf) => {
        const here = options.filter((o) => o.about === shelf.id);
        if (!here.length) return null;
        return (
          <div key={shelf.id} class="score-shelf">
            <span class="small muted">{shelf.title}</span>
            <div>
              {here.map((o) => (
                <button type="button" key={o.id} role="radio" aria-checked={value === o.id} class={`choice ${value === o.id ? 'on' : ''}`} aria-disabled={o.off || undefined} data-tip={o.tip} onClick={() => !o.off && onChange(o.id)}>
                  <span class="choice-name">{o.name}</span>
                  <span class="choice-note">{o.short}</span>
                  {o.badge && <span class="tag">{o.badge}</span>}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      <div class="score-shelf">
        <span class="small muted">More</span>
        <div class={beyond ? 'beyond' : ''}>
          <Menu id="more-scores" label="More indices" tip="More published indices, and those you made in Look." value={beyond ? value : null} empty="More indices, such as CIg and EVI" groups={more} onPick={onChange} />
        </div>
      </div>
      <BrowseIndices use={use} about={about} />
    </div>
  );
}

/** Published indices beyond the short list, after the user's own. */
function moreScores(value: string, scene: Scored = s.scene.value!) {
  const lines = (ids: string[], note: (m: Measure) => string): MenuItem[] =>
    [...new Set(ids)]
      .map(measureById)
      .filter((m) => m.kinds.includes(scene.kind))
      .map((m) => ({ id: m.id, name: m.name, note: note(m), about: measureProblem(m, scene) ?? undefined, tip: `${m.what} ${m.formula}`, off: measureProblem(m, scene) !== null }));
  const short = [...MEASURES, ...MORE_MEASURES].map((m) => m.id);
  // The one that is chosen now stays in sight, even when others have been looked at since.
  const picked = [...(value.startsWith('asi-') ? [value] : []), ...s.pickedIndices.value.map((id) => onSensor(id, scene))].filter((id) => !short.includes(id));
  return [
    { title: 'Your own', items: lines([...s.keptIndices.value, ...(s.indexId.value ? [s.indexId.value] : [])], (m) => m.formula) },
    { title: 'Other indices you looked at', items: lines(picked, (m) => m.technical) },
    ...publishedIndices(scene, MORE_MEASURES),
  ];
}

/** Technical names that are too long to stand beside the plain one. */
const SHORT_NAMES: Record<string, string> = { redness: 'red ÷ green', clay: 'SWIR ratio', nbr: 'NBR', ndbi: 'NDBI', rvi: 'RVI', rough: 'VV', slope: 'degrees', relief: 'metres' };

function measureOptions(withPca: boolean, suggested: string | null, scene: Scored = s.scene.value!) {
  const options = MEASURES.filter((m) => m.kinds.includes(scene.kind)).map((m) => {
    const problem = measureProblem(m, scene);
    return { id: m.id, about: m.about as Measure['about'] | 'all', name: m.name, short: SHORT_NAMES[m.id] ?? m.technical, note: m.technical, tip: problem ?? `${m.what} Good for: ${m.goodFor}`, off: problem !== null, badge: m.id === suggested && s.goal.value !== 'unsure' ? 'Suits your question' : undefined };
  });
  if (withPca) options.unshift({ id: 'pca', about: 'all', short: 'PCA', name: 'Strongest patterns', note: 'PCA', tip: ABOUT_PCA, off: false, badge: undefined });
  // Scores the image cannot support go last, still visible so that the user learns they exist.
  return options.sort((a, b) => Number(a.off) - Number(b.off));
}

const ABOUT_PCA = 'Mixes all the bands into new pictures, called components, that bring out the biggest differences in the image, whatever they are.';

/** The strongest patterns stand above everything else, because that is where to begin with an image nobody has looked at yet. */
function FirstStep() {
  if (!pcaFirst(s.scene.value!)) return null;
  const on = highlightChoice(s.scene.value!) === 'pca';
  return (
    <button type="button" id="pca" class={`choice first-step ${on ? 'on' : ''}`} aria-pressed={on} data-tip={`${ABOUT_PCA} ${on ? 'It is chosen now.' : 'Click to choose it.'}`} onClick={() => (s.highlightMeasure.value = 'pca')}>
      <span class="tag">Recommended first step</span>
      <span>
        <span class="choice-name">Strongest patterns</span> <span class="choice-note">principal component analysis, PCA</span>
      </span>
      <span class="small">Shows what differs most in your image, before you decide what to look for.</span>
    </button>
  );
}

function HighlightSettings() {
  const scene = s.scene.value!;
  const first = pcaFirst(scene);
  const chosen = highlightChoice(scene);
  const m = chosen === 'pca' ? null : measureById(chosen);
  return (
    <>
      {first && <p class="label">Or go straight to one index</p>}
      <Scores use="highlight" label="What to highlight" value={chosen} withPca={!first} suggested={bestMeasure(s.goal.value, scene)?.id ?? null} onChange={(id) => (s.highlightMeasure.value = id)} />
      {m && (
        <div class="explain">
          <p>{m.high ? `${m.what} High scores mean ${m.high[0].toLowerCase()}${m.high.slice(1)}.` : `${m.what} ${m.misleads}`}</p>
          <LessonLink m={m} />
          <OnHills m={m} />
          <ScorePapers m={m} />
          <p class="small muted">It is the same index as on Look. Here you can light up its strongest places alone, list them, and download the map.</p>
        </div>
      )}
    </>
  );
}

function SeasonSettings() {
  const chosen = seasonChoice();
  return (
    <>
      <SeasonDates />
      {chosen && (
        <>
          <p class="label">
            Index to follow <Hint tip="Worked out for every date. The curve of each place shows how it rose and fell." />
          </p>
          <Scores use="season" label="Index to follow" value={chosen.id} withPca={false} suggested={bestMeasure(s.goal.value, followed.value)?.id ?? null} about={followed.value} onChange={(id) => (seasonMeasure.value = id)} />
          <div class="explain">
            <p>{chosen.what}</p>
            <Papers list={chosen.papers} />
          </div>
          <SeasonLooking />
        </>
      )}
    </>
  );
}

function GroupSettings() {
  if (s.sorted.value) return <SavedGroups />;
  return (
    <>
      <Slider id="groups" label={`Number of groups: ${s.groupCount.value}`} tip="Fewer give a simple picture. More split similar ground apart." min={2} max={10} step={1} value={s.groupCount.value} low="Simpler" high="Finer" onInput={(v) => (s.groupCount.value = v)} />
      <OpenGroups />
    </>
  );
}

function TeachSettings() {
  const scene = s.scene.value!;
  const inside = newExamples(scene);
  const classes = s.teachClasses.value;
  const active = classes.find((c) => c.id === s.teachActive.value);
  const on = s.mapMode.value === 'teach';
  const unused = CLASS_IDEAS.map((i) => i.name).filter((i) => !classes.some((c) => c.name.toLowerCase() === i.toLowerCase()));
  return (
    <>
      <TrainedModel />
      <LearnerChoice />
      <FingerprintChoice />
      <ol class="classes">
        {classes.map((c) => {
          const here = inside.get(c.id)?.length ?? 0;
          const saved = s.savedExamples.value.get(c.id) ?? 0;
          const n = here + saved;
          return (
            <li key={c.id} class={on && active?.id === c.id ? 'on' : ''}>
              <input
                type="color"
                value={c.color}
                aria-label={`Colour of ${c.name}`}
                data-tip="Change this class’s colour on the map."
                onInput={(e) => recolourTaught(c.id, e.currentTarget.value)}
              />
              <input type="text" value={c.name} aria-label="Class name" data-tip="Rename this class." onInput={(e) => (s.teachClasses.value = classes.map((x) => (x.id === c.id ? { ...x, name: e.currentTarget.value } : x)))} />
              <span class="small muted" data-tip={saved ? `${saved} from the trained model and ${here} new on this image.` : n < MIN_EXAMPLES ? `${MIN_EXAMPLES - n} more to reach the minimum.` : n < 20 ? 'Enough to run. Around 20 makes a better map.' : 'A good number of examples.'}>
                {n < 20 ? `${n} of 20` : `${n}`}
              </span>
              <Button
                tip={on && active?.id === c.id ? 'Stop adding examples.' : `Then click places on the map that are ${c.name.toLowerCase()}. Click an example again to remove it.`}
                pressed={on && active?.id === c.id}
                onClick={() => {
                  if (on && active?.id === c.id) s.mapMode.value = 'none';
                  else {
                    s.teachActive.value = c.id;
                    s.mapMode.value = 'teach';
                  }
                }}
              >
                {on && active?.id === c.id ? 'Done' : 'Add'}
              </Button>
              <Button
                kind="quiet"
                tip={`Remove ${c.name} and its examples. Undo brings them back.`}
                onClick={() => removeClass(c.id)}
              >
                ×
              </Button>
            </li>
          );
        })}
      </ol>
      {classes.length < MOST_CLASSES && (
        <div class="goals" role="group" aria-label="Add a class">
          {unused.slice(0, 4).map((i) => (
            <button key={i} type="button" class="goal" data-tip={`Add a class called ${i}, then click places on the map that are ${i.toLowerCase()}.`} onClick={() => addClass(i)}>
              + {i}
            </button>
          ))}
          <button type="button" class="goal" data-tip="Add a class with your own name, then click places on the map that belong to it." onClick={() => addClass()}>
            + My own class
          </button>
        </div>
      )}
      <KeepExamples />
    </>
  );
}

/** Examples take the longest to make of anything here, so they can be kept and used again. */
function KeepExamples() {
  const file = useRef<HTMLInputElement>(null);
  return (
    <p class="row small links">
      {s.exampleHistory.value.length > 0 && s.mapMode.value !== 'teach' && (
        <button type="button" id="undo-examples" class="link" data-tip="Takes back your last change to the examples, such as a click or a class you removed. Ctrl+Z does the same." onClick={undoExample}>
          Undo
        </button>
      )}
      {s.examples.value.length > 0 && (
        <button
          type="button"
          id="keep-examples"
          class="link"
          data-tip="Saves your examples as a GeoJSON file of points. Open it here another day, use it on another date of this place, or look at it in QGIS. It holds exact positions."
          onClick={() => {
            saveFile(`${fileStem('teach-examples')}.geojson`, examplesFile());
            s.unsavedExamples.value = false;
          }}
        >
          Download these examples
        </button>
      )}
      <OpenTrained />
      <button type="button" class="link" data-tip="Opens points with a class: a file saved here, or any GeoJSON, KML, GPX, GeoPackage or shapefile. The class is read from a column called “class”, or else from the name of each point." onClick={() => file.current?.click()}>
        Open examples from a file
      </button>
      <input
        ref={file}
        id="open-examples"
        type="file"
        accept={VECTOR_FILES}
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          if (files.length) void openExamples(files);
        }}
      />
    </p>
  );
}

function CompareSettings() {
  const scene = s.scene.value!;
  const src = s.source.value;
  const chosen = compareChoice(scene);
  const picked = s.second.value;
  const file = useRef<HTMLInputElement>(null);
  const suggested = bestMeasure(s.goal.value === 'unsure' ? 'change' : s.goal.value, scene)?.id ?? null;
  return (
    <>
      <div class="dates">
        <div>
          <span class="small muted">Your image</span>
          <strong>{sayWhen(scene)}</strong>
        </div>
        <div class={picked ? '' : 'empty'}>
          <span class="small muted">Compared with</span>
          <strong>{picked ? sayWhen(picked.scene) : 'Not chosen yet'}</strong>
        </div>
      </div>
      {picked ? (
        <Button kind="quiet" tip="Take this date out and choose another." onClick={() => (s.second.value = null)}>
          Choose another date
        </Button>
      ) : s.isPractice.value ? (
        <Button tip="Opens the same place six years earlier, from the same satellite and the same season." onClick={() => void openPracticeSecond()}>
          Use the practice image from January 2020
        </Button>
      ) : src?.type === 'mosaic' ? (
        <SecondMosaic />
      ) : src?.type === 'archive' ? (
        <SecondDate />
      ) : (
        <>
          <Button tip="Choose another file of the same place, ideally from the same satellite and season." onClick={() => file.current?.click()}>
            <Icon name="file" /> Open the second image
          </Button>
          <input
            ref={file}
            id="second-image"
            type="file"
            accept=".tif,.tiff,.gtiff,image/tiff"
            hidden
            onChange={(e) => {
              const f = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (f) void pickFile(f, 'second');
            }}
          />
        </>
      )}
      {chosen ? (
        <>
          <p class="label">
            Compare by <Hint tip="The index worked out for both dates before one is taken from the other." />
          </p>
          <Scores use="compare" label="Compare by" value={chosen} withPca={false} suggested={suggested} onChange={(id) => (s.compareMeasure.value = id)} />
          <div class="explain">
            <p>{measureById(chosen).what}</p>
            <Papers list={measureById(chosen).papers} />
          </div>
          <Slider id="strict" label={`A change counts from ${s.compareStrict.value} times the usual scatter`} tip="Lower shows small changes and more false alarms. Higher shows only the clearest ones." min={1} max={6} step={0.5} value={s.compareStrict.value} low="Small ones too" high="Only clear ones" onInput={(v) => (s.compareStrict.value = v)} />
          <Toggle id="shift" label="Ignore change shared by the whole area" tip="Takes off any overall shift, such as a greener season, so that local change stands out." on={s.compareRemoveShift.value} onChange={(v) => (s.compareRemoveShift.value = v)} />
        </>
      ) : (
        <p class="note">Findspot does not know what these bands are, so it cannot work out an index from them. Open the image again and name its bands to use Compare.</p>
      )}
    </>
  );
}

function SecondDate() {
  const scene = s.scene.value!;
  const src = s.source.value;
  const sensor = src?.type === 'archive' ? src.candidate.sensor : null;
  const year = Number((scene.date ?? '2020').slice(0, 4));
  const last = Number(sensor?.until?.slice(0, 4) ?? new Date().getFullYear());
  const first = Number(sensor?.since.slice(0, 4) || 2016);
  const years = Array.from({ length: last - first + 1 }, (_, i) => last - i);
  const [pick, setPick] = useState(Math.max(first, year - 1));
  const [wholeYear, setWholeYear] = useState(false);
  const [list, setList] = useState<Candidate[] | null>(null);
  const [shown, setShown] = useState(4);
  const [state, setState] = useState<'busy' | 'idle' | 'failed'>('idle');
  useEffect(() => {
    const c = new AbortController();
    setState('busy');
    setList(null);
    setShown(4);
    searchSecond(pick, wholeYear, c.signal).then(
      (r) => {
        if (c.signal.aborted) return;
        setList(r);
        setState('idle');
      },
      () => !c.signal.aborted && setState('failed'),
    );
    return () => c.abort();
  }, [pick, wholeYear]);
  return (
    <>
      <div class="row">
        <select id="year" value={pick} aria-label="Year to compare with" data-tip="Which year to compare with." onChange={(e) => setPick(Number(e.currentTarget.value))}>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <select id="season" value={wholeYear ? 'all' : 'same'} aria-label="Time of year" data-tip="The same time of year avoids mistaking summer and winter for real change." onChange={(e) => setWholeYear(e.currentTarget.value === 'all')}>
          <option value="same">Same time of year</option>
          <option value="all">Any time of year</option>
        </select>
      </div>
      {state === 'busy' && (
        <>
          <Waiting>Looking for pictures</Waiting>
          <PicturesToCome count={3} />
        </>
      )}
      {state === 'failed' && <p class="small">The archive is not answering. Pick another year, or try again in a minute.</p>}
      {list && list.length === 0 && <p class="small">Nothing found. Try another year{wholeYear ? '' : ', or any time of year'}.</p>}
      {list && <CandidateList list={list.slice(0, shown)} badge="Closest match" onPick={(c) => void openSecond(c)} />}
      {list && list.length > shown && (
        <Button kind="quiet" tip={`Lists the next ones. ${list.length - shown} are still to come.`} onClick={() => setShown(shown + 12)}>
          Show more
        </Button>
      )}
    </>
  );
}

/** What to read about the way a result was made, down to the score or the way of learning it used. */
function sourcesOf(r: AnalysisResult): Reading[] {
  if (r.pca) return PATTERNS.papers;
  if (r.method === 'teach') return [...LEARNERS[wayOf(r)].papers, ...(r.settings.texture === 'snippets' ? [{ id: 'rolf', on: 'the snippets it compared the ground with' } as const] : []), ...(r.settings.fingerprints ? [{ id: 'alphaEarth', on: 'the satellite fingerprints it learned from' } as const] : []), ...(r.also ? alsoPapers('teach', r.also) : [])];
  if (r.also) return [...METHODS[r.method].papers, ...alsoPapers(r.method as Takes, r.also)];
  const score = ['highlight', 'compare', 'season'].includes(r.method) ? measureById(String(r.settings.score)) : null;
  return [...(score?.papers ?? []), ...METHODS[r.method].papers];
}

function ResultCard() {
  const r = s.result.value!;
  const m = METHODS[r.method];
  const alike = r.method === 'alike';
  const layer = !alike || isOn(s.layer.value!);
  return (
    <>
      <BackToMethods />
      <div>
        <h1>{r.method === 'outline' || alike ? m.name : r.title}</h1>
        <p class="technical muted">{r.technical}</p>
        <Papers list={sourcesOf(r)} brief />
        {(r.raster || r.ranges) && <p class="small muted">Made from: {(r.raster ?? r.ranges!.raster).name}.</p>}
        {r.settings.picture && <p class="small muted">The model read: {String(r.settings.picture)}.</p>}
        {r.inside && <p class="small muted">Only inside “{r.inside.name}”, your study area.</p>}
      </div>
      {!r.pca && <TryAnother />}
      {r.pca && <Components p={r.pca} />}
      {r.ranges && <ThresholdResult r={r} />}
      {r.shapes && <ShapeControls />}
      {r.mixture && <MixtureParts m={r.mixture} />}
      {r.method === 'outline' && <OutlineControls />}
      {r.naming && <NamedControls r={r} />}
      {alike && <AlikeControls />}
      {r.season && <SeasonViews x={r.season} />}
      {layer && r.kind !== 'colour' && !r.ranges && <Legend />}
      {r.pca && <PatternTable p={r.pca} />}
      {r.pca && <TryAnother />}
      {r.warning && <p class="note">{r.warning}</p>}
      {!r.outlines && !r.pca && layer && <section>
        <h2>What it shows</h2>
        <ul class="plain">{r.meaning.map((t) => <li key={t}>{t}</li>)}</ul>
      </section>}
      <ResultPrompts r={r} />
      {((r.kind === 'score' && !alike && !r.pca && r.mixture?.shown !== 'misfit' && (!r.season || ['either', 'up', 'down'].includes(r.season.shown))) || r.method === 'compare' || (r.shapes?.form !== 'any' && r.shapes?.match.some((m) => m > 0))) && <SpotList />}
      {layer && <Slider id="result-fade" label="Fade the result" tip="Fades the result so you can see the picture underneath." value={s.resultOpacity.value} min={0} max={1} step={0.05} low="Picture" high="Result" onInput={(v) => (s.resultOpacity.value = v)} />}
      <Numbers r={r} />
      <div class="run">
        {r.outlines?.list.length !== 0 && <KeepResult />}
        <SaveLearned r={r} />
        <Button id="to-download" kind={s.layer.value!.trial ? 'plain' : 'main'} tip={r.naming && !r.outlines?.list.length ? 'There is nothing on the list to download.' : r.outlines?.list.length === 0 ? 'Trace a feature first.' : 'Check it against the picture, then download it.'} disabled={r.outlines?.list.length === 0} onClick={() => (s.step.value = 'save')}>
          Next: download
        </Button>
        <Button
          tip={alike ? 'Go back to your examples. Your answers are kept, and a new search starts from them.' : r.naming ? 'Go back and ask for something else. This result stays until you run it again.' : r.outlines ? 'Read again how Outline works. Your outlines are kept.' : r.method === 'teach' ? 'Go back to your examples. The map shows the picture with stripes where it is unsure, which is where new ones help most.' : `Go back to ${m.name}’s settings. This result stays until you run it again.`}
          onClick={() => {
            s.methodFace.value = 'explain';
            s.mapMode.value = 'none';
            if (r.method === 'teach') s.showing.value = 'unsure';
          }}
        >
          {r.naming ? 'Ask for something else' : r.outlines ? 'How it works' : r.method === 'teach' ? 'Add examples' : r.method === 'material' && r.taught ? 'Change the clicks' : alike ? 'Change the examples' : 'Change settings'}
        </Button>
      </div>
    </>
  );
}

/** The setting people change most, on the result itself. Trying several is how a specialist finds the one that shows a feature. */
function TryAnother() {
  const r = s.result.value!;
  const busy = s.busy.value !== null;
  if (r.method === 'group') {
    // With saved groups the number is given.
    if (s.sorted.value) return null;
    return (
      <label class="row small again" for="again">
        Try another number
        <select id="again" class="slim" disabled={busy} value={Number(r.settings.groups)} data-tip="Sorts the image again at once, into this many groups. The result you have stays in Layers, so you can compare the two." onChange={(e) => ((s.groupCount.value = Number(e.currentTarget.value)), void runGroup())}>
          {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
            <option key={n} value={n}>
              {n} groups
            </option>
          ))}
        </select>
      </label>
    );
  }
  if (r.method === 'teach') return <LearnAgain />;
  if (r.odd || r.mixture || r.method === 'material') return <SpectralAgain r={r} />;
  if (r.method !== 'highlight' && r.method !== 'compare' && r.method !== 'season') return null;
  const [about, choice, run] = r.method === 'season' ? [followed.value, seasonMeasure, runSeason] : [s.scene.value!, r.method === 'compare' ? s.compareMeasure : s.highlightMeasure, r.method === 'compare' ? runCompare : runHighlight];
  const options = [...measureOptions(r.method === 'highlight', null, about), ...moreScores(String(r.settings.score), about).flatMap((g) => g.items.map((x) => ({ ...x, short: x.note })))].filter((o) => !o.off);
  return (
    <label class="row small again" for="again">
      Try another index
      <select
        id="again"
        class="slim"
        disabled={busy || (r.method === 'season' && seasonMissing() !== null)}
        value={String(r.settings.score)}
        data-tip="Works it out again at once with this index. A feature that shows in two different indices is less likely to be chance."
        onChange={(e) => {
          choice.value = e.currentTarget.value;
          void run();
        }}
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name} ({o.short})
          </option>
        ))}
      </select>
    </label>
  );
}

function ShapeControls() {
  const form = s.shapeForm.value;
  const waiting = useRef(0);
  // However fast a slider moves, the map is redrawn once per frame at most.
  const change = (): void => {
    cancelAnimationFrame(waiting.current);
    waiting.current = requestAnimationFrame(recutShapes);
  };
  return (
    <section class="controls">
      <Slider id="shape-size" label="Size of the shapes" tip="Slide right to join shapes into bigger ones, and left to split them. Stop when the outlines fit the kind of feature you have in mind." value={s.shapeSize.value} min={0} max={1} step={0.025} low="Smaller" high="Bigger" onInput={(v) => ((s.shapeSize.value = v), change())} />
      <Choice label="Which shapes to light up" value={form} options={FORMS} onChange={(id) => ((s.shapeForm.value = id), change())} />
      {form !== 'any' && (
        <Slider id="shape-closeness" label="How close the match must be" tip="Slide left if something you can see is not lit. Slide right if too much is." value={s.shapeCloseness.value} min={0} max={1} step={0.05} low="Roughly" high="Nearly perfect" onInput={(v) => ((s.shapeCloseness.value = v), change())} />
      )}
    </section>
  );
}

const sayScore = (v: number): string => (Math.abs(v) >= 100 ? Math.round(v).toLocaleString('en-GB') : v.toFixed(2)).replace('-', '−');

export function Legend() {
  const r = s.result.value!;
  if (r.kind === 'score') {
    const share = s.topShare.value;
    const score = s.scoreOf(r);
    const style = s.styleOf(s.layer.value!);
    const range = style ? limits(r.values!, style) : r.range!;
    const unit = unitOf(s.scene.value!, { measure: { id: score } });
    const say = r.mixture?.shown === 'misfit' ? (v: number): string => sayValue(v, unit) : sayScore;
    return (
      <div class="legend">
        {share < 1 ? (
          <p class="lit">
            <i style={{ background: SPOTLIGHT }} />
            <span>
              {r.highLabel}, from <b>{say(topThreshold(seenResult(s.layer.value!).values!, share))}</b> up
            </span>
          </p>
        ) : (
          <>
            <div class="ramp" style={{ background: `linear-gradient(90deg, ${stopsFor(r.ramp!, style).join(', ')})` }} />
            <div class="row between small">
              <span>
                <b>{say(range[0])}</b> {r.lowLabel}
              </span>
              <span class="right">
                {r.highLabel} <b>{say(range[1])}</b>
              </span>
            </div>
          </>
        )}
        <Slider
          id="top-share"
          label={share >= 1 ? 'Showing everything' : `Showing the ${r.pca ? 'highest' : 'strongest'} ${share < 0.01 ? (share * 100).toFixed(1) : Math.round(share * 100)}%`}
          tip="Slide left to light up only the highest scores. The picture shows through, a little dimmed, everywhere else."
          value={Math.sqrt(share)}
          min={0.07}
          max={1}
          step={0.01}
          low={r.pca ? 'Highest only' : 'Strongest only'}
          high="Everything"
          onInput={(v) => (s.topShare.value = v >= 0.995 ? 1 : v * v)}
        />
        {share >= 1 && s.step.value === 'analyse' && (
          <More name="score-colours" title="Colours and range" tip="Choose the colour ramp and clip the values. It changes only how the result looks, not the values you save.">
            <LayerControls id="score" name={s.styleName(s.layer.value!)} values={r.values!} usual={r.ramp!} start={s.styleOf(s.layer.value!)} unit={unit} low={r.lowLabel} high={r.highLabel} />
          </More>
        )}
      </div>
    );
  }
  if (r.kind === 'shapes') {
    return (
      <p class="lit">
        <i style={{ background: SPOTLIGHT }} /> {r.highLabel}
      </p>
    );
  }
  if (r.outlines) {
    // While features are being traced, their list is the key.
    if (s.step.value === 'analyse') return null;
    return (
      <p class="lit">
        <i style={{ background: SPOTLIGHT }} /> {r.outlines.list.length === 1 ? `${r.outlines.list[0].name}, ${sayArea(r.outlines.list[0].size.areaM2)}` : `${r.outlines.list.length} ${r.naming ? 'places, each with its outline' : 'traced features'}`}
      </p>
    );
  }
  if (r.mixture) return <MixtureKey m={r.mixture} />;
  if (r.kind === 'colour' && r.season) return <p class="explain">{r.meaning[0]}</p>;
  if (r.kind === 'colour') return <p class="explain">Similar colours mean similar ground. Look for edges, lines and shapes.</p>;
  return <ClassKeys r={r} />;
}

/** The classes of a map, each with its colour to change, its share and an eye to see it alone. */
function ClassKeys({ r }: { r: AnalysisResult }) {
  const l = s.layer.value!;
  const { id } = l;
  // The shares are those of the map as it is shown, which can have other pixels than it was made with.
  const seen = seenResult(l);
  const classes = seen.classes!;
  const only = s.onlyClass.value;
  const alike = tooAlike(classes);
  return (
    <div class="legend">
      <ul class="keys">
        {classes.map((c) => (
          <li key={c.value} class={only && only !== c.value ? 'dim' : ''}>
            <input type="color" value={c.color} aria-label={`Colour of ${c.name}`} data-tip="Click to choose another colour. The map follows at once, and the files you save have it too." onInput={(e) => recolour(id, new Map([[c.value, e.currentTarget.value]]))} />
            {r.method === 'group' ? (
              <input
                type="text"
                value={c.name}
                aria-label="Group name"
                data-tip="A question mark means Findspot is guessing. Type a better name, or the name of another group to join the two."
                onChange={(e) => {
                  renameGroup(c.value, e.currentTarget.value);
                  if (!e.currentTarget.value.trim()) e.currentTarget.value = c.name;
                }}
              />
            ) : (
              <span class="grow">{c.name}</span>
            )}
            <span class="small muted" data-tip={`${sayArea(c.areaM2)} in total${sayPixels(l) && `, counted in the ${sayPixels(l)} that Layers gives this map`}.`}>
              {sayShare(c.share)}
            </span>
            <button type="button" class="alone" aria-pressed={only === c.value} aria-label={`Show only ${c.name}`} data-tip={only === c.value ? 'Show everything again.' : 'Show only this one on the map.'} onClick={() => (s.onlyClass.value = only === c.value ? null : c.value)}>
              <Icon name="eye" />
            </button>
          </li>
        ))}
      </ul>
      {alike && (
        <p class="note small" role="status">
          “{alike[0].name}” and “{alike[1].name}” now look almost the same on the map.
        </p>
      )}
      {classes.some((c) => c.color !== c.usual) && (
        <button type="button" class="link small" id="usual-colours" data-tip="Gives every class the colour it had at first." onClick={() => recolour(id, new Map(classes.map((c) => [c.value, c.usual])))}>
          Put the usual colours back
        </button>
      )}
      {r.plain && <Toggle id="show-plain" label={`Colour the ground without a clear change (${sayShare(classes.find((c) => c.value === r.plain)!.share)})`} tip="Off leaves it clear, so that you can see the place itself between the changes. The files you download always hold it." on={s.showPlain.value} onChange={(v) => (s.showPlain.value = v)} />}
      {s.step.value === 'analyse' && !r.season && <WhichColours r={r} />}
      {r.unreliable && (
        <Toggle id="unreliable" label={`Stripe the unreliable places (${sayShare(seen.unreliableShare ?? 0)})`} tip="Stripes mark ground unlike your examples, or where the method was torn between classes. Do not rely on the map there." on={s.showUnreliable.value} onChange={(v) => (s.showUnreliable.value = v)} />
      )}
    </div>
  );
}

function WhichColours({ r }: { r: AnalysisResult }) {
  const classes = r.classes!;
  const sets = colourSets(r.method, classes);
  return (
    <Prompt id="which-class-colours" ask="Which colours should I choose?">
      {sets.length > 0 && <Options items={sets.map((x) => ({ label: x.name, why: x.why, on: isUsing(classes, x), pick: () => recolour(s.layerId.value!, x.colours) }))} />}
      <ul class="plain">
        {r.method === 'compare' ? (
          <li>
            <strong>Keep the two ends equally strong and the middle pale.</strong> Otherwise a drop looks more important than a rise, or the other way round.
          </li>
        ) : (
          <>
            <li>
              <strong>Use the colours people expect.</strong> Blue for water and green for plants are read without looking at the key.
            </li>
            <li>
              <strong>Give related classes shades of one colour.</strong> Two kinds of forest in two greens still read as forest.
            </li>
          </>
        )}
        <li>
          <strong>To point out one class in a report,</strong> give it a strong colour and the others pale greys.
        </li>
      </ul>
      <Papers list={[{ id: 'crameri', on: 'how colours mislead, and which do not' }]} />
    </Prompt>
  );
}

/** Goes to an unusual place. It is small, and its own mark would hide what it is. */
function lookAt(at: LngLat): void {
  s.showing.value = 'picture';
  flyToPixels(at, pixelSide(s.scene.value!));
}

function SpotList() {
  const list = s.spots.value;
  const { kind, odd } = s.result.value!;
  const shapes = kind === 'shapes';
  if (list.length === 0) {
    return (
      <Button tip={shapes ? 'Lists the ten largest matches and numbers them on the map.' : odd ? 'Lists the ten most unusual places and numbers them on the map.' : 'Lists the ten largest patches with the strongest scores and numbers them on the map.'} onClick={findSpots}>
        <Icon name="pin" /> Where should I look first?
      </Button>
    );
  }
  return (
    <section>
      <h2>Places worth a look</h2>
      <p class="small muted">{shapes ? 'The largest matches.' : odd ? 'The most unusual first, and what sets each one apart. A score of 1 is what one place in a hundred reaches.' : 'The largest strong patches.'} They are leads to check, not proof.</p>
      <ol class="spots">
        {list.map((p) => (
          <li key={p.id}>
            <button type="button" data-tip={odd ? 'Zoom in on it and show the picture there. “Result” above the map brings the scores back.' : 'Zoom to this place.'} onClick={() => (odd ? lookAt(p.lngLat) : flyToPoint(p.lngLat))}>
              <b>{p.id}</b> {p.about ? `score ${sayScore(p.score)}, ${p.about}` : sayArea(p.areaM2)}
            </button>
          </li>
        ))}
      </ol>
      <Button
        kind="quiet"
        tip="Clear the numbers from the map."
        onClick={() => {
          s.spots.value = [];
          s.topShare.value = 1;
        }}
      >
        Clear these
      </Button>
    </section>
  );
}
