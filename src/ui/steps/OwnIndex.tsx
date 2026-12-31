import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { FormulaError, readFormula, typedBand, type Formula } from '../../core/formula';
import { formulaOf, ownId, recognise } from '../../core/indices';
import { everyMeasure } from '../../core/library';
import { list } from '../../core/describe';
import { BAND_NAMES, bandsToRead, measureById, measureProblem, MEASURES, MORE_MEASURES, type Measure } from '../../core/measures';
import type { BandKey, Scene } from '../../core/types';
import { isLayer, type View } from '../../core/views';
import { moreFailed, readMore } from '../../moreBands';
import * as s from '../../state';
import { BrowseIndices } from '../Library';
import { Menu, type MenuItem } from '../Menu';
import { LessonLink } from '../IndexLesson';
import { OnHills, ScorePapers } from '../OnHills';
import { Papers } from '../Papers';
import { Button, Hint, Icon, Prompt } from '../parts';
import { openMethod } from './MethodHelp';

const usable = () => [...s.scene.value!.bands, ...(s.scene.value!.more ?? [])].filter((b) => b.key !== 'shade');

/** What B1, B2 and so on mean in the open picture, or null where they could mean the satellite's own numbers or the order in the file. */
function bandNumbers(scene: Scene): Map<number, BandKey> | null {
  if (scene.sensorId === 'sentinel2' || scene.sensorName === 'Sentinel-2') return new Map([[1, 'coastal'], [2, 'blue'], [3, 'green'], [4, 'red'], [5, 'rededge'], [6, 'rededge2'], [7, 'rededge3'], [8, 'nir'], [11, 'swir1'], [12, 'swir2']]);
  return scene.sensorId.startsWith('file') && scene.sensorId !== 'file-named' ? new Map(scene.bands.filter((b) => scene.kind !== 'elevation' || b.key === 'height').map((b, i) => [i + 1, b.key])) : null;
}

const pairText = ([a, b]: [BandKey, BandKey]): string => `(${typedBand(a)} - ${typedBand(b)}) / (${typedBand(a)} + ${typedBand(b)})`;

/** The user's name for it, the one written before an equals sign, or the published one. */
function nameOf(d: s.IndexDraft, f: Formula): string {
  const before = d.by === 'formula' ? /^([^=]{1,30})=/.exec(d.text)?.[1].trim() : '';
  return d.name.trim() || before || recognise(f, everyMeasure())?.technical || 'My index';
}

/** Checks a draft. Returns what is wrong with it, or null once it can be used. Its picture goes on the map unless show is false. */
function tryDraft(d: s.IndexDraft, show = true): string | null {
  try {
    const f = readFormula(d.by === 'pair' ? pairText(d.pair) : d.text, bandNumbers(s.scene.value!));
    const id = ownId(nameOf(d, f), f);
    const m = measureById(id);
    if (bandsToRead(m, s.scene.value!).length) {
      if (moreFailed.value) return 'The bands for this could not be read. “Find another index” lets you try again.';
      void readMore();
      return `Reading ${list(bandsToRead(m, s.scene.value!).map((k) => BAND_NAMES[k]!))}. Your index appears when they are here.`;
    }
    const problem = measureProblem(m, s.scene.value!);
    if (problem) return problem;
    s.indexId.value = id;
    if (show) s.viewId.value = 'index';
    return null;
  } catch (e) {
    if (e instanceof FormulaError) return e.message;
    throw e;
  }
}

/** Opens with a published formula in the box, to be changed. */
export function startFrom(m: Measure): void {
  const bands = usable().map((b) => b.key);
  const d: s.IndexDraft = { by: 'formula', pair: s.indexDraft.value?.pair ?? [bands[0], bands[1] ?? bands[0]], text: m.typed, name: m.technical };
  s.indexDraft.value = d;
  tryDraft(d);
}

/** Opens on the index already on the map, or on a sensible first one for this kind of image. */
export function startIndex(from: View): void {
  const scene = s.scene.value!;
  const old = s.indexDraft.value;
  if (old && tryDraft(old) === null) return;
  const bands = usable().map((b) => b.key);
  const has = (k: BandKey): boolean => bands.includes(k);
  const pair: [BandKey, BandKey] = has('nir') && has('red') ? ['nir', 'red'] : has('green') && has('red') ? ['green', 'red'] : [bands[0], bands[1] ?? bands[0]];
  const shown = isLayer(from) && from.measure ? measureById(from.measure) : null;
  const known = shown && readFormula(shown.typed);
  const first: s.IndexDraft = known?.pair
    ? { by: 'pair', pair: known.pair, text: known.text, name: '' }
    : known
      ? { by: 'formula', pair, text: known.text, name: '' }
      : scene.kind === 'optical' && bands.length > 1
        ? { by: 'pair', pair, text: pairText(pair), name: '' }
        : { by: 'formula', pair, text: scene.kind === 'radar' ? 'VV - VH' : scene.kind === 'elevation' ? 'max(relief, 0)' : typedBand(bands[0]), name: '' };
  s.indexDraft.value = first;
  tryDraft(first);
}

const ABOUT: { id: Measure['about']; title: string }[] = [
  { id: 'plants', title: 'Plants' },
  { id: 'water', title: 'Water and snow' },
  { id: 'ground', title: 'Ground, towns and fire' },
  { id: 'form', title: 'Form' },
];

/** Every published index, sorted by what it is about. Those this image cannot support stay in sight and say why. */
export function publishedIndices(scene: Pick<Scene, 'bands' | 'units' | 'kind'>, list: Measure[]): { title: string; items: MenuItem[] }[] {
  return ABOUT.map((g) => ({
    title: g.title,
    items: list
      .filter((m) => m.about === g.id && m.kinds.includes(scene.kind))
      .map((m) => {
        const problem = measureProblem(m, scene);
        return { id: m.id, name: m.name, note: m.technical, about: problem ?? m.goodFor, tip: `${m.what} ${m.formula}`, off: problem !== null };
      })
      .sort((a, b) => Number(a.off) - Number(b.off)),
  }));
}

export function OwnIndex({ children }: { children?: ComponentChildren }) {
  const d = s.indexDraft.value;
  const [wrong, setWrong] = useState<string | null>(null);
  /** What was typed a moment ago and has not been worked out yet. */
  const waiting = useRef<{ timer: number; draft: s.IndexDraft } | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const scene = s.scene.value!;
  const bands = usable();
  /** Works out what is still waiting, for a press that comes right after typing. Returns the index to use, or null if there is a mistake in it. */
  const finish = (show = true): string | null => {
    const last = waiting.current;
    if (!last) return wrong === null ? s.indexId.value : null;
    window.clearTimeout(last.timer);
    waiting.current = null;
    if (!s.scene.value) return null;
    const problem = tryDraft(last.draft, show);
    setWrong(problem);
    return problem === null ? s.indexId.value : null;
  };
  // Leaving for another view must not bring this one back a moment later. A layout effect is in place before the first press.
  useLayoutEffect(() => () => void finish(false), []);
  // Bands that the formula was waiting for have come, or have failed to.
  const come = s.moreRead.value;
  const failed = moreFailed.value;
  useEffect(() => {
    if (wrong !== null && s.indexDraft.value) setWrong(tryDraft(s.indexDraft.value));
  }, [come, failed]);
  if (!d) return null;
  const change = (part: Partial<s.IndexDraft>, wait = 0): void => {
    const next = { ...d, ...part };
    s.indexDraft.value = next;
    window.clearTimeout(waiting.current?.timer);
    // While someone is typing, half a formula is not a mistake yet.
    waiting.current = { draft: next, timer: window.setTimeout(finish, wait) };
    if (!wait) finish();
  };
  const insert = (text: string): void => {
    const el = field.current!;
    const before = el.value.slice(0, el.selectionStart);
    const gap = before && !/[\s(]$/.test(before) && text !== ')' && text !== '^' ? ' ' : '';
    el.setRangeText(gap + text, el.selectionStart, el.selectionEnd, 'end');
    el.focus();
    change({ text: el.value }, 600);
  };
  const keep = (): void => {
    const now = finish();
    if (now) s.keptIndices.value = [...s.keptIndices.value.filter((k) => formulaOf(k) !== formulaOf(now)), now];
  };
  const id = s.indexId.value;
  const m = id ? measureById(id) : null;
  const same = m && recognise(readFormula(m.typed), everyMeasure());
  const isKept = id !== null && s.keptIndices.value.includes(id);
  const fixed = m && scene.units === 'raw' && !readFormula(m.typed).scaleFree;
  return (
    <>
      <div class="chips" role="group" aria-label="How to make it">
        <button type="button" class={d.by === 'pair' ? 'on' : ''} aria-pressed={d.by === 'pair'} aria-disabled={bands.length < 2 || undefined} data-tip="The usual form of an index: the difference between two bands, divided by their sum." onClick={() => bands.length > 1 && change({ by: 'pair' })}>
          Compare two bands
        </button>
        <button type="button" class={d.by === 'formula' ? 'on' : ''} aria-pressed={d.by === 'formula'} data-tip="Any formula at all, typed by you or started from a published one such as CIg." onClick={() => change({ by: 'formula', text: d.by === 'pair' ? pairText(d.pair) : d.text })}>
          Type any formula
        </button>
      </div>
      {d.by === 'pair' ? (
        <>
          <div class="pair">
            {([0, 1] as const).map((i) => (
              <label key={i} class="small" for={`pair-${i}`}>
                {i === 0 ? 'High where this is strong' : 'and this is weak'}
                <select id={`pair-${i}`} value={d.pair[i]} data-tip={i === 0 ? 'The band your feature is bright in.' : 'The band your feature is dark in.'} onChange={(e) => change({ pair: i === 0 ? [e.currentTarget.value as BandKey, d.pair[1]] : [d.pair[0], e.currentTarget.value as BandKey] })}>
                  {bands.map((b) => (
                    <option key={b.key} value={b.key}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <Button kind="icon" tip="Swap the two bands" onClick={() => change({ pair: [d.pair[1], d.pair[0]] })}>
              <Icon name="swap" />
            </Button>
          </div>
          <Sum top={[d.pair[0], '−', d.pair[1]]} bottom={[d.pair[0], '+', d.pair[1]]} />
        </>
      ) : (
        <>
          <Menu
            id="published"
            label="Start from a published index"
            tip="Puts a published formula in the box below, where you can change it."
            value={null}
            empty="Start from a published index"
            groups={publishedIndices(scene, [...MORE_MEASURES, ...MEASURES])}
            onPick={(k) => {
              const x = measureById(k);
              change({ text: x.typed, name: x.technical });
            }}
          />
          <BrowseIndices use="formula" />
          <div class="field">
            <label for="formula">
              Formula <Hint tip="Use band names, numbers, brackets and + - * / ^ (to the power of). Also sqrt( ), abs( ), min( , ), max( , ), ln( ), log( ), exp( ) and tanh( ). Capital letters make no difference." />
            </label>
            <textarea id="formula" ref={field} rows={d.text.length > 80 ? 4 : 2} spellcheck={false} autocomplete="off" value={d.text} aria-invalid={wrong !== null} data-tip="Type any formula. The picture follows as you type." onInput={(e) => change({ text: e.currentTarget.value }, 450)} />
            {wrong && (
              <p class="small wrong" role="status">
                {wrong}
                {m && <span class="muted"> The map still shows {m.name}.</span>}
              </p>
            )}
          </div>
          <div class="chips keys-pad" role="group" aria-label="Add to the formula">
            {bands.map((b) => (
              <button type="button" key={b.key} data-tip={`Adds ${b.label.startsWith('Band') ? b.label.toLowerCase() : (BAND_NAMES[b.key] ?? b.label)} to the formula.`} onClick={() => insert(typedBand(b.key))}>
                {typedBand(b.key)}
              </button>
            ))}
            {OPS.map((o) => (
              <button type="button" key={o.t} class="op" data-tip={o.tip} onClick={() => insert(o.t)}>
                {o.show}
              </button>
            ))}
          </div>
        </>
      )}
      {d.by === 'pair' && wrong && <p class="small wrong">{wrong}</p>}
      {m && !wrong && (
        <div class="explain">
          {/* How it was read, whenever that is not plain from what was typed. */}
          {d.by === 'formula' && plain(d.text) !== plain(m.typed) && <p class="formula">{m.formula}</p>}
          <p>{m.what}</p>
          {!same && d.by === 'formula' && <p class="small muted">{m.misleads}</p>}
          {same && <LessonLink m={same} />}
          <OnHills m={m} />
          <ScorePapers m={m} />
        </div>
      )}
      {fixed && !wrong && <p class="note">This formula holds fixed numbers, which usually expect reflectance from 0 to 1. This image holds raw brightness, so read the result as a ranking at most.</p>}
      {scene.units === 'decibels' && d.by === 'pair' && <p class="note">These values are in decibels, where taking one from the other (VV − VH) is already a ratio. That usually tells you more than this form.</p>}
      {children}
      <div class="row keep">
        <label class="small row grow" for="index-name">
          Name
          <input id="index-name" type="text" maxLength={30} value={d.name} placeholder={m?.name ?? 'My index'} data-tip="What to call it in the lists and in your files." onInput={(e) => change({ name: e.currentTarget.value }, 300)} />
        </label>
        <Button id="keep-index" disabled={!id || isKept || wrong !== null} tip={isKept ? 'It is in your list already.' : 'Adds it to your own list, on this computer. It then stands among the suggested views, in Highlight and in Compare, on later visits too.'} onClick={keep}>
          {isKept ? 'Saved' : 'Save this index'}
        </Button>
      </div>
      <Kept
        onOpen={(k) => {
          const x = measureById(k);
          change({ by: 'formula', text: x.typed, name: x.name });
        }}
      />
      {id && !wrong && (
        <Button
          kind="quiet"
          id="index-highlight"
          tip="Opens Highlight with this index chosen, to light up its strongest places and save the result. Nothing runs until you say so."
          onClick={() => {
            const now = finish();
            if (!now) return;
            s.highlightMeasure.value = now;
            openMethod('highlight');
            s.step.value = 'analyse';
          }}
        >
          Use it in Highlight
        </Button>
      )}
      <div class="prompts">
        <Prompt id="good-index" ask="What makes a good index?">
          <ul class="plain">
            <li>
              <strong>One band where your feature is bright, one where it is dark.</strong> Click the feature and the ground beside it on the image, and look for the bands where the two lines part.
            </li>
            <li>
              <strong>Divide, so that light cancels out.</strong> A slope in shade is darker in every band. A ratio takes most of that away, and so gives fewer false leads on hills. A plain difference, or a formula with fixed numbers in it, does not.
            </li>
            <li>
              <strong>Expect false friends.</strong> Other things will share the same score. Name them before you trust the map.
            </li>
            <li>
              <strong>Try it where you know the answer.</strong> A formula that finds the known site and little else is worth keeping.
            </li>
          </ul>
          <p class="small">
            Many published ones are under “Find another index”. Esri lists some with their formulas too, in its{' '}
            <a href="https://pro.arcgis.com/en/pro-app/3.6/help/data/imagery/indices-gallery.htm" target="_blank" rel="noreferrer" data-tip="Opens Esri’s page in a new tab. Its formulas can be typed in here.">
              indices gallery
            </a>
            .
          </p>
          <Papers list={[{ id: 'cropMarks', on: '71 plant indices tried on crop marks' }, { id: 'agapiou', on: 'making new combinations of bands for buried sites' }, { id: 'chenSlopes', on: 'four plant indices tested on mountains' }]} />
        </Prompt>
      </div>
    </>
  );
}

const plain = (t: string): string => t.toLowerCase().replace(/\s/g, '');

const OPS: { t: string; show: string; tip: string }[] = [
  { t: '+', show: '+', tip: 'Plus.' },
  { t: '-', show: '−', tip: 'Minus.' },
  { t: '*', show: '×', tip: 'Times. Typed as *.' },
  { t: '/', show: '÷', tip: 'Divided by. Typed as /.' },
  { t: '^', show: '^', tip: 'To the power of. NIR^2 is NIR times itself.' },
  { t: '(', show: '(', tip: 'Opens a bracket. What is inside is worked out first.' },
  { t: ')', show: ')', tip: 'Closes a bracket.' },
  { t: 'sqrt(', show: '√', tip: 'Square root. Typed as sqrt( ).' },
];

/** A fraction the way it is written by hand. */
function Sum({ top, bottom }: { top: [BandKey, string, BandKey]; bottom: [BandKey, string, BandKey] }) {
  const line = ([a, sign, b]: [BandKey, string, BandKey]): string => `${typedBand(a)} ${sign} ${typedBand(b)}`;
  return (
    <p class="fraction" aria-label={`(${line(top)}) ÷ (${line(bottom)})`}>
      <span>{line(top)}</span>
      <span>{line(bottom)}</span>
    </p>
  );
}

function Kept({ onOpen }: { onOpen: (id: string) => void }) {
  const kept = s.keptIndices.value;
  if (!kept.length) return null;
  return (
    <div class="field">
      <span class="label small">Your indices</span>
      <ul class="kept">
        {kept.map((k) => {
          const m = measureById(k);
          return (
            <li key={k}>
              <button type="button" data-tip={`Opens ${m.formula} again.`} onClick={() => onOpen(k)}>
                <strong>{m.name}</strong> <span class="muted">{m.formula}</span>
              </button>
              <Button kind="quiet" tip={`Takes ${m.name} off your list.`} onClick={() => (s.keptIndices.value = kept.filter((x) => x !== k))}>
                ×
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
