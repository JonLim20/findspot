import { batch } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import * as a from '../../accuracy';
import { plainName } from '../../core/accuracy';
import { nameOf } from '../../layers';
import * as m from '../../matrix';
import * as s from '../../state';
import { METHODS } from '../methods';
import { Papers } from '../Papers';
import { Button, Hint, Icon, More, Prompt } from '../parts';
import { flyToPoint } from '../MapView';
import './accuracy.css';
import { MatrixPart, ReportPart } from './Matrix';
import { Asking, SplitPart, TruthPart } from './Truth';

/** Whether the window with the layers was open before this one took its place. */
let layersBefore: boolean | null = null;

export function openAccuracy(): void {
  if (a.open.value) return;
  batch(() => {
    layersBefore = s.layersOpen.value;
    s.layersOpen.value = false;
    a.open.value = true;
  });
}
export function closeAccuracy(): void {
  batch(() => {
    a.stopMarking();
    m.cell.value = null;
    a.open.value = false;
    s.layersOpen.value = layersBefore;
  });
}

/** Opens the window. It waits in the corner as soon as there is an image. */
export function AccuracyButton() {
  if (!s.scene.value || a.open.value) return null;
  return (
    <button type="button" id="open-accuracy" class="btn accuracy-button" data-tip="Test a map against what is really on the ground. Findspot leads you through it: check points, ground truth, training and testing, and the confusion matrix." onClick={openAccuracy}>
      <Icon name="target" /> Check accuracy
    </button>
  );
}

const PARTS: { id: a.Part; name: string; tip: string }[] = [
  { id: 'map', name: 'Map', tip: 'Which map to test, and what its classes stand for.' },
  { id: 'truth', name: 'Ground truth', tip: 'Say what is really there: random check points, points you know, areas you draw, or a file.' },
  { id: 'split', name: 'Train, test', tip: 'Keep the places that teach a map apart from those that test it.' },
  { id: 'matrix', name: 'Matrix', tip: 'The confusion matrix, and what it says about your map.' },
  { id: 'report', name: 'Report', tip: 'Download the table, your sample points and areas, and a text for your report.' },
];

export function AccuracyWindow() {
  const box = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  /** How far the user has moved the window from its corner. */
  const [off, setOff] = useState({ x: 0, y: 0 });
  const hold = useRef<{ x: number; y: number } | null>(null);
  const now = a.part.value;
  const asking = a.asking.value;
  useEffect(() => {
    body.current?.scrollTo(0, 0);
    s.openPrompt.value = null;
  }, [now, asking === null]);
  useEffect(() => {
    if (now !== 'matrix') m.cell.value = null;
  }, [now]);
  if (!a.open.value || !s.scene.value) return null;

  const drag = (e: PointerEvent): void => {
    if (!hold.current || !box.current) return;
    const r = box.current.getBoundingClientRect();
    // The title must stay within reach.
    const dx = Math.min(window.innerWidth - 60 - r.left, Math.max(60 - r.right, e.clientX - hold.current.x));
    const dy = Math.min(window.innerHeight - 50 - r.top, Math.max(4 - r.top, e.clientY - hold.current.y));
    hold.current = { x: hold.current.x + dx, y: hold.current.y + dy };
    setOff({ x: off.x + dx, y: off.y + dy });
  };
  return (
    <section ref={box} class={`accuracy ${now === 'matrix' && a.classesNow.value.length > 3 ? 'wide' : ''}`} aria-label="Check accuracy" style={{ translate: `${off.x}px ${off.y}px`, '--classes': a.classesNow.value.length }}>
      <header
        class="row between"
        onPointerDown={(e) => {
          if ((e.target as Element).closest('button')) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          hold.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={drag}
        onPointerUp={() => (hold.current = null)}
        onPointerCancel={() => (hold.current = null)}
      >
        <h1>
          Check accuracy <Hint tip="Also called accuracy assessment or validation. Drag this bar to move the window. Everything here stays on your computer." />
        </h1>
        <Button kind="quiet" id="close-accuracy" tip="Close this window. Your points, areas and answers are kept until you leave the page." onClick={closeAccuracy}>
          ×
        </Button>
      </header>
      {asking === null && (
        <nav class="parts" aria-label="Parts of the assessment">
          {PARTS.map((p, i) => (
            <button type="button" key={p.id} id={`part-${p.id}`} class={p.id === now ? 'now' : ''} aria-current={p.id === now ? 'step' : undefined} data-tip={p.tip} onClick={() => a.goTo(p.id)}>
              <i>{i + 1}</i> {p.name}
            </button>
          ))}
        </nav>
      )}
      <div class="body" ref={body}>
        {asking !== null ? <Asking /> : now === 'map' ? <MapPart /> : now === 'truth' ? <TruthPart /> : now === 'split' ? <SplitPart /> : now === 'matrix' ? <MatrixPart /> : <ReportPart />}
      </div>
    </section>
  );
}

function MapPart() {
  const all = s.layers.value;
  const t = a.tested.value;
  return (
    <>
      <h2>Which map do you want to test?</h2>
      <p>When the map says forest, is it forest? You say what is really there at a number of places, and Findspot counts how often the map agrees. The count is called a confusion matrix.</p>
      <figure class="picture">
        <MatrixPicture />
        <figcaption>
          <span>The map says</span>
          <span>The ground is</span>
          <span>How often they agree</span>
        </figcaption>
      </figure>
      {all.length > 0 ? (
        <div class="choices one" role="radiogroup" aria-label="Map to test">
          {all.map((l) => {
            const why = a.whyNotTest(l);
            const on = t?.layer === l.id;
            const method = METHODS[l.result.method].name;
            return (
              <button type="button" key={l.id} role="radio" aria-checked={on} class={`choice ${on ? 'on' : ''}`} aria-disabled={why !== null || undefined} data-tip={why ?? (l.result.kind === 'classes' ? `Test all ${l.result.classes!.length} classes of this map.` : 'Test it as a map of two classes: what it marks, and everything else.')} onClick={() => !why && (a.chosenMap.value = l.id)}>
                <span class="choice-name">{nameOf(l.result)}</span>
                <span class="choice-note">{why ? 'Not a map with classes. Rest the pointer here to see why.' : method}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <div class="note">
          <p>There is no map to test yet. Make one with Group or Teach first, or begin with your ground truth and use part of it to teach a map.</p>
          <div class="row">
            <Button id="go-methods" tip="Opens the list of methods in the panel on the left. This window stays open." onClick={() => batch(() => ((s.step.value = 'analyse'), (s.openMethod.value = null)))}>
              See the methods
            </Button>
          </div>
        </div>
      )}
      {t && <Meanings t={t} />}
      <div class="prompts">
        <Prompt id="fair-test" ask="What makes a test fair?">
          <ul class="plain">
            <li>
              <strong>Places drawn at random.</strong> People pick clear, typical places, where any map does well. Drawing lots is the only way to speak for the whole map.
            </li>
            <li>
              <strong>Places the map has not learned from.</strong> Teach already knows the answer at its own examples.
            </li>
            <li>
              <strong>Ground truth that is better than the map.</strong> A visit, a sharper image or a survey. The same image looked at twice proves little.
            </li>
          </ul>
          <Papers list={[{ id: 'stehmanFoody', on: 'the main issues, one by one' }, { id: 'olofsson', on: 'the way of working that this window follows' }, { id: 'stehman', on: 'the formulas it uses' }, { id: 'stehmanWickham', on: 'a short guide' }]} />
        </Prompt>
        <Prompt id="which-map" ask="Which of my results can be tested?">
          <p>Any result with classes: Group, Teach and Compare. A result that marks something is tested as a map of two classes, the feature and its background. That goes for outlines, for shapes of one form, and for the strongest part of a score.</p>
          <p>A score that runs from low to high makes no claim that could be right or wrong, until you decide from which value on it counts.</p>
        </Prompt>
      </div>
      <Next to="truth" label="Next: ground truth" tip="Say what is really on the ground." />
    </>
  );
}

/** What each class of the map stands for on the ground. Several may stand for the same. */
function Meanings({ t }: { t: a.TestedMap }) {
  const options = a.classesNow.value;
  return (
    <More name="meanings" title="What each class stands for on the ground" tip="Rename the classes, or say that two classes of the map mean the same on the ground." open={t.made || t.classes.some((c) => /\?$/.test(c.name))}>
      <p class="small muted">{t.made ? 'Give the feature the name of what you were looking for.' : 'Names that end in a question mark are guesses. If two classes of the map are the same kind of ground, give both the same meaning.'}</p>
      <ul class="meanings">
        {t.classes.map((c) => {
          const to = a.linkOf(t, c.value);
          return (
            <li key={c.value}>
              <span>
                <i class="dot" style={{ background: c.color }} /> {plainName(c.name)}
              </span>
              <span aria-hidden="true">is</span>
              <select aria-label={`What ${plainName(c.name)} stands for`} data-tip="The class on the ground that this one stands for." value={to ?? ''} onChange={(e) => a.link(t, c.value, Number(e.currentTarget.value))}>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </li>
          );
        })}
      </ul>
      <p class="small muted">You can rename the classes on the ground in the next part.</p>
    </More>
  );
}

/** The way on, always in sight. Where something else comes first, that is the button to press, and this one steps back. */
export function Next({ to, label, tip, children }: { to: a.Part; label: string; tip: string; children?: ComponentChildren }) {
  return (
    <div class="next">
      {children}
      <Button kind={children ? 'quiet' : 'main'} id="accuracy-next" tip={tip} onClick={() => a.goTo(to)}>
        {label}
      </Button>
    </div>
  );
}

/** Goes to the place on the map, close enough to see single pixels, but no closer than the user already is. */
export const goSee = (at: [number, number]): void => flyToPoint(at);

/** A small map, the ground under it, and the table that comes of comparing them. */
function MatrixPicture() {
  const map = ['ffffw', 'fffww', 'ffbww', 'fbbbw', 'bbbbb'];
  const ground = ['ffffw', 'fffww', 'fbbww', 'ffbbb', 'bbbbb'];
  const fill: Record<string, string> = { f: '#3f7d52', b: '#d3a25f', w: '#5b93d3' };
  const grid = (rows: string[], x: number, marks: boolean) => (
    <g transform={`translate(${x} 10)`}>
      {rows.flatMap((r, y) => [...r].map((c, i) => <rect key={`${y}${i}`} x={i * 18} y={y * 18} width="16.500" height="16.500" rx="2.500" fill={fill[c]} />))}
      {marks && rows.flatMap((r, y) => [...r].map((c, i) => c !== ground[y][i] && <path key={`${y}${i}`} d={`M${i * 18 + 4.5} ${y * 18 + 4.5}l7.500 7.500m0-7.500l-7.500 7.500`} stroke="#fff" stroke-width="2" stroke-linecap="round" />))}
    </g>
  );
  const names = ['f', 'b', 'w'];
  return (
    <svg viewBox="0 0 352 112" class="diagram" role="img" aria-label="The map and the ground are compared at the same places. A table counts how often each class of the map meets each class on the ground.">
      {grid(map, 6, true)}
      {grid(ground, 128, false)}
      <g transform="translate(256 10)">
        {names.map((n, i) => (
          <g key={n}>
            <rect x={22 + i * 24} y="2" width="12" height="12" rx="3" fill={fill[n]} />
            <rect x="0" y={24 + i * 24} width="12" height="12" rx="3" fill={fill[n]} />
            {names.map((g, j) => {
              const count = map.join('').split('').filter((c, k) => c === n && ground.join('')[k] === g).length;
              return (
                <g key={g}>
                  <rect x={18 + j * 24} y={18 + i * 24} width="22" height="22" rx="4" fill={i === j ? '#cfe9e8' : '#fff'} />
                  <text x={29 + j * 24} y={33 + i * 24} class={i === j ? 'strong' : ''}>
                    {count}
                  </text>
                </g>
              );
            })}
          </g>
        ))}
      </g>
    </svg>
  );
}
