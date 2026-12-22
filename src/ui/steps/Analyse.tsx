import { useEffect, useRef, useState } from 'preact/hooks';
import {
  addClass, compareChoice, examplesInside, findSpots, FORMS, highlightChoice, MIN_EXAMPLES, openPracticeSecond, openSecond, pickFile,
  recutShapes, runCompare, runGroup, runHighlight, runShapes, runTeach, searchSecond, CLASS_IDEAS, MOST_CLASSES,
} from '../../actions';
import { sayArea, sayShare, sayWhen } from '../../core/describe';
import { MEASURES, measureById, measureProblem } from '../../core/measures';
import { SPOTLIGHT } from '../../core/render';
import { bestMeasure, GOALS, suggestMethods } from '../../core/suggest';
import type { MethodId } from '../../core/types';
import type { Candidate } from '../../sources/catalogue';
import * as s from '../../state';
import { MethodPicture } from '../diagrams';
import { flyToPoint } from '../MapView';
import { METHODS } from '../methods';
import { Button, Choice, Hint, Icon, More, Slider, Toggle } from '../parts';
import { CandidateList } from './Image';
import { SecondMosaic } from './Mosaic';

export function AnalyseStep() {
  const open = s.openMethod.value;
  if (!open) return <MethodList />;
  return s.methodFace.value === 'result' && s.result.value?.method === open ? <ResultCard /> : <ExplainCard id={open} />;
}

function MethodList() {
  const scene = s.scene.value!;
  const goal = s.goal.value;
  return (
    <>
      <h1>What would you like to find out?</h1>
      <p class="muted">Pick one if you like, and Findspot will point out a good place to start. Every method stays open to you.</p>
      <div class="goals" role="group" aria-label="What you are curious about">
        {GOALS.map((g) => (
          <button type="button" key={g.id} class={`goal ${goal === g.id ? 'on' : ''}`} aria-pressed={goal === g.id} data-tip={g.tip} onClick={() => (s.goal.value = goal === g.id ? 'unsure' : g.id)}>
            {g.label}
          </button>
        ))}
      </div>
      <ul class="methods">
        {suggestMethods(goal, scene).map((x) => {
          const m = METHODS[x.method];
          return (
            <li key={x.method}>
              <button
                type="button"
                data-tip={`Read how ${m.name} works. Nothing runs until you say so.`}
                onClick={() => {
                  s.openMethod.value = x.method;
                  s.methodFace.value = s.result.value?.method === x.method ? 'result' : 'explain';
                }}
              >
                <span class="row between">
                  <strong>{m.name}</strong>
                  {x.start && <span class="tag">Good place to start</span>}
                </span>
                <span>{m.question}</span>
                <span class="small muted">{x.reason}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p class="small muted">Coming later: Outline, which traces the edge of a feature from one click.</p>
    </>
  );
}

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

const RUN: Record<MethodId, () => Promise<void>> = { highlight: runHighlight, group: runGroup, teach: runTeach, compare: runCompare, shapes: runShapes };

function ExplainCard({ id }: { id: MethodId }) {
  const m = METHODS[id];
  const blocked = whatIsMissing(id);
  return (
    <>
      <BackToMethods />
      <h1>{m.name}</h1>
      <p class="technical">
        {m.question} <span class="muted">The technical name is {m.technical}.</span>
      </p>
      <figure class="picture">
        <MethodPicture id={id} />
        <figcaption>
          {m.steps.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </figcaption>
      </figure>
      <p class="lead">{m.what}</p>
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
      <section class="settings">
        <h2>What it needs</h2>
        <p class="small muted">{m.needs}</p>
        {id === 'highlight' && <HighlightSettings />}
        {id === 'group' && <GroupSettings />}
        {id === 'teach' && <TeachSettings />}
        {id === 'compare' && <CompareSettings />}
      </section>
      <More title="Show me the detail" tip="The formula, extra settings and the published research behind this method.">
        <Detail id={id} />
      </More>
      <div class="run">
        <Button kind="main" id="run" tip={blocked ?? 'Runs on your own computer. You can stop it at any time.'} disabled={blocked !== null || s.busy.value !== null} onClick={() => void RUN[id]()}>
          {m.run}
        </Button>
        {blocked && <p class="small muted">{blocked}</p>}
        {!blocked && s.result.value?.method === id && (
          <Button kind="quiet" tip="Go back to the result you already have." onClick={() => (s.methodFace.value = 'result')}>
            See the last result
          </Button>
        )}
      </div>
    </>
  );
}

function whatIsMissing(id: MethodId): string | null {
  if (id === 'compare' && !s.second.value) return 'Choose a second date above and this will be ready.';
  if (id === 'teach') {
    const counts = [...examplesInside(s.scene.value!).values()].map((l) => l.length);
    const ready = counts.filter((n) => n >= MIN_EXAMPLES).length;
    if (ready < 2) return `Ready once two classes have ${MIN_EXAMPLES} examples each.`;
  }
  return null;
}

function Detail({ id }: { id: MethodId }) {
  const scene = s.scene.value!;
  const score = id === 'highlight' ? highlightChoice(scene) : id === 'compare' ? compareChoice(scene) : null;
  const measure = score && score !== 'pca' ? measureById(score) : null;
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
      {id === 'highlight' && score === 'pca' && <p>Bands are put on a common scale, then combined into three new pictures that hold as much of the variation as possible. They are shown as red, green and blue.</p>}
      {id === 'group' && <p>Bands are put on a common scale. Centres are learned from up to 20,000 pixels spread over the image, with four careful starts, and then every pixel joins its nearest centre.</p>}
      {id === 'teach' && <p>100 trees. Each click teaches a 3 by 3 pixel patch, and the trees also see how rough and how even the ground looks around it. Whole clicks are held back from each tree, so the score is an honest test on examples it has not seen. Stripes mark pixels further from your examples than those examples are from one another, or where under half of the vote agrees.</p>}
      {id === 'shapes' && (
        <p>
          Bands are put on a common scale and the image is cut into small pieces about 5 pixels wide. Then the two most alike neighbours join, over and over. Alike means that little detail is lost for each step of border that goes. A rectangular shape is scored by how much of the smallest rectangle around it lies inside its outer edge, a round one by how much of a circle, and a long one by length over width. Holes count as part of the shape, so a moat scores as the enclosure it surrounds.
        </p>
      )}
      {id === 'compare' && (
        <>
          <p>Later minus earlier. A change counts when it is larger than the ordinary scatter between the dates, measured by the median absolute deviation.</p>
          <Slider id="strict" label="How big a change counts" tip="Lower shows small changes and more false alarms. Higher shows only the clearest ones." min={1} max={6} step={0.5} value={s.compareStrict.value} low="Small ones too" high="Only clear ones" onInput={(v) => (s.compareStrict.value = v)} />
          <Toggle id="shift" label="Ignore change shared by the whole area" tip="Takes off any overall shift, such as a greener season, so that local change stands out." on={s.compareRemoveShift.value} onChange={(v) => (s.compareRemoveShift.value = v)} />
        </>
      )}
      {id !== 'highlight' && id !== 'shapes' && (
        <Toggle id="tidy" label="Tidy up single specks" tip="Replaces lone pixels with the class around them. Thin lines are kept. Turn it off to see the raw result." on={s.tidy.value > 0} onChange={(v) => (s.tidy.value = v ? 1 : 0)} />
      )}
      <p class="small">
        Read more:{' '}
        {[...METHODS[id].sources, ...(measure ? [measure.source] : [])]
          .filter((x, i, all) => all.findIndex((y) => y.url === x.url) === i)
          .map((x, i) => (
            <span key={x.url}>
              {i > 0 && '; '}
              <a href={x.url} target="_blank" rel="noreferrer" data-tip="Opens the published source in a new tab.">
                {x.label}
              </a>
            </span>
          ))}
      </p>
    </>
  );
}

function measureOptions(withPca: boolean, suggested: string | null) {
  const scene = s.scene.value!;
  const options = MEASURES.filter((m) => m.kinds.includes(scene.kind)).map((m) => {
    const problem = measureProblem(m, scene);
    return { id: m.id, name: m.name, note: m.technical, tip: problem ?? `${m.what} Good for: ${m.goodFor}`, off: problem !== null, badge: m.id === suggested ? 'Try first' : undefined };
  });
  if (withPca) options.push({ id: 'pca', name: 'Strongest patterns', note: 'PCA', tip: 'Mixes all the bands to bring out the biggest differences in the image, whatever they are. Good when you do not know what to look for.', off: false, badge: suggested === 'pca' ? 'Try first' : undefined });
  // Scores the image cannot support go last, still visible so that the user learns they exist.
  return options.sort((a, b) => Number(a.off) - Number(b.off));
}

function HighlightSettings() {
  const scene = s.scene.value!;
  const suggested = bestMeasure(s.goal.value, scene)?.id ?? 'pca';
  const chosen = highlightChoice(scene);
  const m = chosen === 'pca' ? null : measureById(chosen);
  return (
    <>
      <Choice label="What to highlight" value={chosen} options={measureOptions(true, suggested)} onChange={(id) => (s.highlightMeasure.value = id)} />
      <p class="explain">
        {m ? `${m.what} ${m.misleads}` : 'Mixes all the bands to bring out the biggest differences in the image, whatever they are. The colours have no fixed meaning.'}
      </p>
    </>
  );
}

function GroupSettings() {
  return (
    <Slider id="groups" label={`Number of groups: ${s.groupCount.value}`} tip="Start with six. Use fewer for a simple picture and more to split similar ground apart." min={2} max={10} step={1} value={s.groupCount.value} low="Simpler" high="Finer" onInput={(v) => (s.groupCount.value = v)} />
  );
}

function TeachSettings() {
  const scene = s.scene.value!;
  const inside = examplesInside(scene);
  const classes = s.teachClasses.value;
  const active = classes.find((c) => c.id === s.teachActive.value);
  const on = s.mapMode.value === 'teach';
  const unused = CLASS_IDEAS.map((i) => i.name).filter((i) => !classes.some((c) => c.name.toLowerCase() === i.toLowerCase()));
  return (
    <>
      <ol class="classes">
        {classes.map((c) => {
          const n = inside.get(c.id)?.length ?? 0;
          return (
            <li key={c.id} class={on && active?.id === c.id ? 'on' : ''}>
              <input
                type="color"
                value={c.color}
                aria-label={`Colour of ${c.name}`}
                data-tip="Change this class’s colour on the map."
                onInput={(e) => (s.teachClasses.value = classes.map((x) => (x.id === c.id ? { ...x, color: e.currentTarget.value } : x)))}
              />
              <input type="text" value={c.name} aria-label="Class name" data-tip="Rename this class." onInput={(e) => (s.teachClasses.value = classes.map((x) => (x.id === c.id ? { ...x, name: e.currentTarget.value } : x)))} />
              <span class="small muted" data-tip={n < MIN_EXAMPLES ? `${MIN_EXAMPLES - n} more to reach the minimum.` : n < 20 ? 'Enough to run. Around 20 makes a better map.' : 'A good number of examples.'}>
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
                tip={`Remove ${c.name} and its examples.`}
                onClick={() => {
                  s.teachClasses.value = classes.filter((x) => x.id !== c.id);
                  s.examples.value = s.examples.value.filter((e) => e.classId !== c.id);
                  if (active?.id === c.id) s.mapMode.value = 'none';
                }}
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
      {classes.length > 0 && <p class="small muted">Tip: spread your clicks over the whole area, and include the odd-looking places too.</p>}
    </>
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
            Compare by <Hint tip="The score worked out for both dates before one is taken from the other." />
          </p>
          <Choice label="Compare by" value={chosen} options={measureOptions(false, suggested)} onChange={(id) => (s.compareMeasure.value = id)} />
        </>
      ) : (
        <p class="note">Findspot does not know what these bands are, so it cannot score them. Open the image again and name its bands to use Compare.</p>
      )}
    </>
  );
}

function SecondDate() {
  const scene = s.scene.value!;
  const year = Number((scene.date ?? '2020').slice(0, 4));
  const now = new Date().getFullYear();
  const firstYear = scene.sensorId === 'landsat' ? 1984 : scene.sensorId === 'naip' ? 2010 : 2016;
  const years = Array.from({ length: now - firstYear + 1 }, (_, i) => now - i);
  const [pick, setPick] = useState(Math.max(firstYear, year - 1));
  const [list, setList] = useState<Candidate[] | null>(null);
  const [state, setState] = useState<'busy' | 'idle' | 'failed'>('idle');
  useEffect(() => {
    const c = new AbortController();
    setState('busy');
    setList(null);
    searchSecond(pick, c.signal).then(
      (r) => {
        if (c.signal.aborted) return;
        setList(r);
        setState('idle');
      },
      () => !c.signal.aborted && setState('failed'),
    );
    return () => c.abort();
  }, [pick]);
  return (
    <>
      <div class="field">
        <label for="year">
          Around the same time of year in <Hint tip="Matching the season avoids mistaking summer and winter for real change." />
        </label>
        <select id="year" value={pick} data-tip="Which year to compare with." onChange={(e) => setPick(Number(e.currentTarget.value))}>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>
      {state === 'busy' && <p class="small muted">Looking for matching pictures</p>}
      {state === 'failed' && <p class="small">The archive is not answering. Pick another year, or try again in a minute.</p>}
      {list && list.length === 0 && <p class="small">Nothing found near this time of year. Try another year.</p>}
      {list && <CandidateList list={list.slice(0, 4)} suggestFirst suggestText="Closest match" onPick={(c) => void openSecond(c)} />}
    </>
  );
}

function ResultCard() {
  const r = s.result.value!;
  const m = METHODS[r.method];
  return (
    <>
      <BackToMethods />
      <h1>{r.title}</h1>
      {r.shapes && <ShapeControls />}
      <Legend />
      <section>
        <h2>What it shows</h2>
        <ul class="plain">{r.meaning.map((t) => <li key={t}>{t}</li>)}</ul>
      </section>
      <section>
        <h2>Before you trust it</h2>
        <ul class="plain">{r.checks.map((t) => <li key={t}>{t}</li>)}</ul>
      </section>
      {(r.kind === 'score' || r.method === 'compare' || (r.shapes?.form !== 'any' && r.shapes?.match.some((m) => m > 0))) && <SpotList />}
      <Slider id="result-fade" label="Fade the result" tip="Fades the result so you can see the picture underneath." value={s.resultOpacity.value} min={0} max={1} step={0.05} low="Picture" high="Result" onInput={(v) => (s.resultOpacity.value = v)} />
      <div class="run">
        <Button kind="main" tip="Check it against the picture, then download it." onClick={() => (s.step.value = 'save')}>
          Check and save
        </Button>
        <Button tip={r.shapes ? 'Read again how Shapes works. This result stays until you run it again.' : `Go back to ${m.name}’s settings. This result stays until you run it again.`} onClick={() => (s.methodFace.value = 'explain')}>
          {r.shapes ? 'How it works' : 'Change settings'}
        </Button>
      </div>
      {r.method === 'group' && (
        <p class="small muted">
          Next, you could use{' '}
          <button type="button" class="link" data-tip="Open Teach to make a map with your own classes." onClick={() => ((s.openMethod.value = 'teach'), (s.methodFace.value = 'explain'))}>
            Teach
          </button>{' '}
          to turn what you learned here into your own classes.
        </p>
      )}
    </>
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

export function Legend() {
  const r = s.result.value!;
  if (r.kind === 'score') {
    const share = s.topShare.value;
    return (
      <div class="legend">
        {share < 1 ? (
          <p class="lit">
            <i style={{ background: SPOTLIGHT }} /> {r.highLabel}
          </p>
        ) : (
          <>
            <div class="ramp" style={{ background: `linear-gradient(90deg, ${r.ramp!.join(', ')})` }} />
            <div class="row between small">
              <span>{r.lowLabel}</span>
              <span class="right">{r.highLabel}</span>
            </div>
          </>
        )}
        <Slider
          id="top-share"
          label={share >= 1 ? 'Showing everything' : `Showing the strongest ${share < 0.01 ? (share * 100).toFixed(1) : Math.round(share * 100)}%`}
          tip="Slide left to light up only the highest scores. The picture shows through, a little dimmed, everywhere else."
          value={Math.sqrt(share)}
          min={0.07}
          max={1}
          step={0.01}
          low="Strongest only"
          high="Everything"
          onInput={(v) => (s.topShare.value = v >= 0.995 ? 1 : v * v)}
        />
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
  if (r.kind === 'colour') return <p class="explain">Similar colours mean similar ground. Look for edges, lines and shapes.</p>;
  const rename = r.method === 'group';
  return (
    <div class="legend">
      <ul class="keys">
        {r.classes!.map((c) => (
          <li key={c.value} class={s.onlyClass.value && s.onlyClass.value !== c.value ? 'dim' : ''}>
            <button type="button" class="swatch" style={{ background: c.color }} aria-pressed={s.onlyClass.value === c.value} aria-label={`Show only ${c.name}`} data-tip={s.onlyClass.value === c.value ? 'Show everything again.' : 'Show only this one on the map.'} onClick={() => (s.onlyClass.value = s.onlyClass.value === c.value ? null : c.value)} />
            {rename ? (
              <input
                type="text"
                value={c.name}
                aria-label="Group name"
                data-tip="A question mark means Findspot is guessing. Type a better name."
                onChange={(e) => (s.result.value = { ...r, classes: r.classes!.map((x) => (x.value === c.value ? { ...x, name: e.currentTarget.value || x.name } : x)) })}
              />
            ) : (
              <span class="grow">{c.name}</span>
            )}
            <span class="small muted" data-tip={`${sayArea(c.areaM2)} in total.`}>
              {sayShare(c.share)}
            </span>
          </li>
        ))}
      </ul>
      {r.unreliable && (
        <Toggle id="unreliable" label={`Stripe the unreliable places (${sayShare(r.unreliableShare ?? 0)})`} tip="Stripes mark ground unlike your examples, or where the method was torn between classes. Do not rely on the map there." on={s.showUnreliable.value} onChange={(v) => (s.showUnreliable.value = v)} />
      )}
    </div>
  );
}

function SpotList() {
  const list = s.spots.value;
  const shapes = s.result.value!.kind === 'shapes';
  if (list.length === 0) {
    return (
      <Button tip={shapes ? 'Lists the ten largest matches and numbers them on the map.' : 'Lists the ten largest patches with the strongest scores and numbers them on the map.'} onClick={findSpots}>
        <Icon name="pin" /> Where should I look first?
      </Button>
    );
  }
  return (
    <section>
      <h2>Places worth a look</h2>
      <p class="small muted">{shapes ? 'The largest matches.' : 'The largest strong patches.'} They are leads to check, not proof.</p>
      <ol class="spots">
        {list.map((p) => (
          <li key={p.id}>
            <button type="button" data-tip="Zoom to this place." onClick={() => flyToPoint(p.lngLat)}>
              <b>{p.id}</b> {sayArea(p.areaM2)}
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
