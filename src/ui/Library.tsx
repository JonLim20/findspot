import { batch, signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { sayDate } from '../core/describe';
import { CATALOGUE, citationsFor, countFor, inCatalogue, libraryFor, listed, searchLibrary, SOURCE, TOPICS, type Entry, type Listed, type Pictured, type Topic } from '../core/library';
import { BAND_NAMES, bandOf, type Measure } from '../core/measures';
import { cite, paper, reference, type PaperId, type Reading } from '../core/papers';
import { gapsBetween, type Gap, type Reading as SpotValue } from '../core/separate';
import { lngLatToPixel } from '../core/geo';
import type { LngLat, Scene } from '../core/types';
import { scoreView } from '../core/views';
import { addView } from '../layers';
import { followed, seasonChoice, seasonMeasure } from '../season';
import { compareChoice, highlightChoice } from '../actions';
import { moreFailed, readingMore, readMore, readsItself } from '../moreBands';
import * as s from '../state';
import { LETTERS, SPOT_COLOURS } from './MapView';
import { OnHills } from './OnHills';
import { Papers } from './Papers';
import { Button, Hint, Icon, More, Prompt } from './parts';
import { cutOut, SmallPicture, type Cutting } from './smallPicture';
import { startFrom } from './steps/OwnIndex';

/** The long list of published indices. It stands in the panel, so that the map beside it stays in sight and can be clicked. */

type Order = 'known' | 'apart' | 'name';
const text = signal('');
const topic = signal<Topic | null>(null);
const order = signal<Order>('known');
const openCard = signal<string | null>(null);
const showMissing = signal(false);
const PAGE = 20;
const most = signal(PAGE);

/** Another choice of what to list begins at its top. */
const list = (change: () => void) => (): void =>
  batch(() => {
    change();
    most.value = PAGE;
    openCard.value = null;
  });

let left = 0;
/** How far down the panel was scrolled when the list took its place. */
export const leftAt = (): number => left;

export function openLibrary(use: s.LibraryUse, by?: Order): void {
  left = document.querySelector('.panel .body')?.scrollTop ?? 0;
  batch(() => {
    if (by) list(() => ((order.value = by), (text.value = ''), (topic.value = null)))();
    s.openPrompt.value = null;
    s.library.value = use;
  });
}
const close = (): void => {
  s.library.value = null;
};

const USES: Record<s.LibraryUse, { back: string; take: string; tip: string; now: () => string | null; pick: (m: Measure) => void }> = {
  look: { back: 'Look', take: 'Use this view', tip: 'Goes back to Look with this index on the map. It then stands among the suggested views.', now: () => s.view.value?.measure ?? null, pick: (m) => showOnMap(m) },
  highlight: { back: 'Highlight', take: 'Highlight by this', tip: 'Goes back to Highlight with this index chosen. Nothing runs until you say so.', now: () => highlightChoice(s.scene.value!), pick: (m) => (s.highlightMeasure.value = m.id) },
  compare: { back: 'Compare', take: 'Compare by this', tip: 'Goes back to Compare with this index chosen. Nothing runs until you say so.', now: () => compareChoice(s.scene.value!), pick: (m) => (s.compareMeasure.value = m.id) },
  season: { back: 'Seasonal change', take: 'Follow this', tip: 'Goes back to Seasonal change with this index chosen. Nothing runs until you say so.', now: () => seasonChoice()?.id ?? null, pick: (m) => (seasonMeasure.value = m.id) },
  layer: { back: 'the step you came from', take: 'Put it in Layers', tip: 'Lays this index over everything else on the map. What you have stays below it.', now: () => null, pick: (m) => addView(scoreView(m.id, 'catalogue')) },
  formula: { back: 'your own index', take: 'Start from this formula', tip: 'Puts the formula in the box, where you can change it.', now: () => null, pick: startFrom },
};

function showOnMap(m: Measure): void {
  batch(() => {
    s.pickIndex(m.id);
    s.viewId.value = m.id;
  });
}

/** The way in, with how many there are. Nothing stands here for heights, or while the bands have no names. */
export function BrowseIndices({ use, about = s.scene.value! }: { use: s.LibraryUse; about?: Pictured }) {
  const n = countFor(about);
  if (!n) return null;
  return (
    <button type="button" id="browse-indices" class="browse" data-tip={`Opens every published index that this image can make, to search and to sort. Each one stands beside a small picture of your own ground. They come from ${SOURCE.name}.`} onClick={() => openLibrary(use)}>
      <Icon name="search" />
      <span>
        <strong>Find another index</strong>
        <span class="small muted">Search {n} of them, or see which one tells two spots apart</span>
      </span>
      <Icon name="forward" />
    </button>
  );
}

export function Library({ use }: { use: s.LibraryUse }) {
  const scene = s.scene.value!;
  const about: Pictured = use === 'season' ? followed.value : scene;
  const all = libraryFor(about);
  const more = s.moreRead.value;
  const waiting = all.filter((x) => x.waits.length);
  // The bands that these need are read as soon as the list is open, because few people open it only to leave again.
  useEffect(() => {
    if (waiting.length && readsItself(scene) && !moreFailed.value) void readMore();
  }, [scene, all]);
  const cutting = useMemo(() => cutOut(scene, s.onScreen.value, 96, 96, s.hideCloud.value), [scene, s.onScreen.value, s.hideCloud.value, more]);
  const spots = s.spotReadings.value;
  const pair = spots.length > 1 ? ([spots.length - 2, spots.length - 1] as const) : null;
  const gaps = useMemo(() => {
    if (order.value !== 'apart' || !pair) return null;
    const usable = all.flatMap((x) => (x.problem || x.waits.length ? [] : [x.measure!]));
    const [a, b] = pair.map((i) => [...spots[i].values, ...moreAt(scene, spots[i].at)]);
    return new Map(gapsBetween(scene, usable, a, b).map((g) => [g.measure.id, g]));
  }, [scene, all, spots, order.value]);

  const byName = (a: Listed, b: Listed): number => shortName(a).localeCompare(shortName(b), 'en');
  const sorted = [...all].sort(order.value === 'name' ? byName : (a, b) => Number(isShort(b)) - Number(isShort(a)) || b.cited - a.cited || byName(a, b));
  const matching = searchLibrary(sorted, text.value);
  if (order.value === 'name') matching.sort(byName);
  const here = topic.value ? matching.filter((x) => x.topic === topic.value) : matching;
  const missing = here.filter((x) => x.problem);
  let can = here.filter((x) => !x.problem);
  let repeats = 0;
  if (gaps) {
    // Many formulas are another one written differently. In a ranking they would push everything else down.
    const once = can.filter((x) => !(x.entry?.twin && x.entry.twin[1] !== 'order' && can.some((y) => y.key === x.entry!.twin![0])));
    repeats = can.length - once.length;
    // In steps of 5%, because smaller differences mean nothing. The better known one of two that do equally well comes first.
    const gap = (x: Listed): number => Math.round((gaps.get(x.measure!.id)?.seen ?? -1) * 20);
    can = once.sort((a, b) => gap(b) - gap(a));
  }
  const nowMissing = showMissing.value || (!can.length && missing.length > 0);
  const total = all.filter((x) => !x.problem).length;
  const countOf = (t: Topic | null): number => matching.filter((x) => !x.problem && (!t || x.topic === t)).length;
  const topics = TOPICS.filter((t) => all.some((x) => !x.problem && x.topic === t.id));
  const now = USES[use].now();
  return (
    <div class="library">
      <div>
        <Button kind="quiet" id="library-back" tip={`Goes back to ${USES[use].back}. Nothing changes.`} onClick={close}>
          <Icon name="back" /> Back to {USES[use].back}
        </Button>
      </div>
      <h1>Find an index</h1>
      <p>
        An index turns several bands into one score for each place. {use === 'season' ? 'The pictures of your season' : 'This image'} can make {total} of them.
      </p>
      <Credit />
      <div class="prompts">
        <WhichIndex />
      </div>
      <div class="search">
        <Icon name="search" />
        <input id="find-index" type="search" autocomplete="off" aria-label="Search the indices" placeholder="Water, crops, iron, NDRE" value={text.value} data-tip="Type what you are after, a short name such as NDRE, a band such as red edge, or an author." onInput={(e) => list(() => (text.value = e.currentTarget.value))()} />
        {text.value && (
          <Button kind="quiet" tip="Empties the search." onClick={list(() => (text.value = ''))}>
            Clear
          </Button>
        )}
      </div>
      {topics.length > 1 && <div class="chips topics" role="group" aria-label="What it is about">
        {[{ id: null, name: 'All', tip: 'Every topic.' }, ...topics].map((t) => {
          const n = countOf(t.id);
          if (!n && t.id !== topic.value && t.id !== null) return null;
          return (
            <button type="button" key={t.id} class={topic.value === t.id ? 'on' : ''} aria-pressed={topic.value === t.id} data-tip={t.tip} onClick={list(() => (topic.value = t.id))}>
              {t.name} <span class="muted">{n}</span>
            </button>
          );
        })}
      </div>}
      <div class="sort-by">
        <span class="small muted" id="order-label">
          Order
        </span>
        <div class="chips" role="radiogroup" aria-labelledby="order-label">
          {ORDERS.map((o) => (
            <button type="button" key={o.id} id={`order-${o.id}`} role="radio" aria-checked={order.value === o.id} class={order.value === o.id ? 'on' : ''} data-tip={o.tip} onClick={list(() => (order.value = o.id))}>
              {o.id === 'apart' && pair ? `Tells ${LETTERS[pair[0]]} from ${LETTERS[pair[1]]}` : o.name}
            </button>
          ))}
        </div>
      </div>
      {waiting.length > 0 && <Waiting scene={scene} list={waiting} />}
      {order.value === 'apart' && <Apart pair={pair} repeats={repeats} best={gaps && can.length ? (gaps.get(can[0].measure!.id)?.seen ?? 0) : 1} />}
      {can.length > 0 ? (
        <ul class="index-list" aria-label="Indices">
          {can.slice(0, most.value).map((x) => (
            <Card key={x.key} x={x} use={use} cutting={x.measure!.needs.every((k) => bandOf(scene, k)?.data.length) ? cutting : null} gap={gaps?.get(x.measure!.id)} pair={pair} chosen={x.measure!.id === now} />
          ))}
        </ul>
      ) : (
        <p class="note">
          {missing.length ? 'This image has none of the bands that these need.' : 'No index matches that.'} Try a plainer word, such as water or soil, or another topic.
        </p>
      )}
      {can.length > most.value && (
        <Button id="more-indices-shown" tip="Adds the next ones to the end of the list." onClick={() => (most.value += PAGE)}>
          Show {Math.min(PAGE, can.length - most.value)} more of {can.length - most.value}
        </Button>
      )}
      {missing.length > 0 && (
        <>
          <button type="button" id="missing-indices" class="link small" aria-expanded={nowMissing} data-tip="They stay in the list so that you know they exist, each with what it needs." onClick={() => (showMissing.value = !showMissing.value)}>
            {nowMissing ? `${missing.length} that ${use === 'season' ? 'these pictures' : 'this image'} cannot make` : `Show ${missing.length} more that ${use === 'season' ? 'these pictures' : 'this image'} cannot make, and why`}
          </button>
          {nowMissing && (
            <ul class="index-list missing" aria-label="Indices that this image cannot make">
              {missing.map((x) => (
                <Card key={x.key} x={x} use={use} cutting={null} pair={null} chosen={false} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

const ORDERS: { id: Order; name: string; tip: string }[] = [
  { id: 'known', name: 'Best known', tip: `The usual ones first, which Findspot also has in its short lists. Then by how often the paper behind each had been cited when the catalogue counted, on ${sayDate(SOURCE.counted)}. Well known does not mean best for your ground.` },
  { id: 'apart', name: 'Tells two spots apart', tip: 'Puts first what gives the last two spots you clicked the most different colours. Where several do equally well, the best known comes first.' },
  { id: 'name', name: 'A to Z', tip: 'By short name.' },
];

/** Whether it is one of the scores that Findspot describes itself, which are those that specialists use most. */
const isShort = (x: Listed): boolean => !x.measure?.id.startsWith('asi-') && !x.problem;
/** Some scores have no short name, only a longer one that says how they are made. */
const shortName = (x: Listed): string => (x.measure && !x.measure.technical.includes(' ') ? x.measure.technical : x.entry ? x.key : x.name);

/** Who made the catalogue. It stands above the list at all times. */
function Credit() {
  return (
    <p class="small muted" id="library-credit">
      From{' '}
      <a href={SOURCE.url} target="_blank" rel="noreferrer" data-tip="The catalogue on GitHub, made by David Montero Loaiza and contributors. Opens in a new tab.">
        {SOURCE.name}
      </a>{' '}
      (
      <a href={paper(CATALOGUE.id).url} target="_blank" rel="noreferrer" data-tip={`${reference(CATALOGUE.id)} Free to read. Opens in a new tab.`}>
        {cite(CATALOGUE.id)}
      </a>
      , MIT licence), and a few of Findspot’s own. <Hint tip="The formulas, constants and references are the catalogue’s. What each index is good for, in plain words, was written for Findspot. Open an index to see its own paper and to copy both references." />
    </p>
  );
}

function WhichIndex() {
  const look = s.library.value === 'look';
  return (
    <Prompt id="which-index" ask="Which one should I pick?">
      <p>Nobody can say beforehand which index shows a given thing best, so specialists try several. Three ways to get from hundreds to a few:</p>
      <ul class="plain">
        <li>
          <strong>Say what you are after.</strong> Choose a topic, or type a word such as “moisture” or “iron”.
        </li>
        <li>
          <strong>Look at the small pictures.</strong> Each shows the part of your image that is on the screen. Look for the one where your feature stands out from the ground around it.
        </li>
        <li>
          <strong>Let two spots decide.</strong> {look ? 'Click your feature on the map, and then the ordinary ground beside it.' : 'On Look, click your feature and then the ordinary ground beside it.'} “Tells two spots apart” puts the best ones first.{' '}
          {order.value !== 'apart' && (
            <button type="button" class="link" data-tip="Sorts the list by your last two spots." onClick={list(() => (order.value = 'apart'))}>
              Sort it that way
            </button>
          )}
        </li>
      </ul>
      <p>Then see whether it still works in a second place and on another date. Many indices are close relatives, so two that agree are not two proofs.</p>
      <Papers list={[{ id: 'cropMarks', on: '71 plant scores tried on crop marks' }, { id: 'stott', on: 'why finding a crop mark comes down to its contrast' }, { id: 'montero', on: 'how the catalogue was made' }]} />
    </Prompt>
  );
}

/** What a place reflects in the bands that were read later, which a spot does not hold. */
function moreAt(scene: Scene, at: LngLat): SpotValue[] {
  const p = lngLatToPixel(scene.grid, at);
  return p ? (scene.more ?? []).map((b) => ({ key: b.key, label: b.label, value: b.data[p.row * scene.grid.width + p.col] })) : [];
}

const bandsOf = (list: Listed[]): string => listed([...new Set(list.flatMap((x) => x.waits))].map((k) => BAND_NAMES[k]!));

/** Bands that only a few indices need are read when the list is open. */
function Waiting({ scene, list }: { scene: Scene; list: Listed[] }) {
  const done = readingMore.value;
  const n = `${list.length} of these`;
  if (done !== null)
    return (
      <div class="waiting-bands" id="more-bands" role="status">
        <p class="small muted">
          Reading {bandsOf(list)} for {n}.
        </p>
        <div class={`bar ${done ? '' : 'wait'}`}>
          <i style={done ? { width: `${Math.max(4, done * 100)}%` } : undefined} />
        </div>
      </div>
    );
  return (
    <div class="waiting-bands" id="more-bands">
      <p class="small muted">{moreFailed.value ? `The bands for ${n} could not be read. Your connection or the archive may have paused.` : `${upperFirst(n)} need ${bandsOf(list)}, which most people never use. ${readsItself(scene) ? '' : 'Your image is large, so this can take a minute.'}`}</p>
      <Button id="read-more-bands" tip={`Reads ${bandsOf(list)} for your image. Everything else stays as it is.`} onClick={() => void readMore()}>
        {moreFailed.value ? 'Try again' : 'Read them'}
      </Button>
    </div>
  );
}
const upperFirst = (t: string): string => t[0].toUpperCase() + t.slice(1);

/** What the order by two spots rests on, or how to get it. */
function Apart({ pair, repeats, best }: { pair: readonly [number, number] | null; repeats: number; best: number }) {
  if (!pair)
    return (
      <p class="note" id="need-spots">
        {s.step.value === 'look' ? 'Click your feature on the map, and then the ordinary ground just beside it. The list then sorts itself.' : 'On the Look step, click your feature and then the ordinary ground just beside it. Then come back here.'}
      </p>
    );
  return (
    <p class="small muted" id="apart-note">
      Best first for {LETTERS[pair[0]]} and {LETTERS[pair[1]]}. Out of so many, some come first by luck. {s.step.value === 'look' ? 'Click another pair of the same kind and see which ones stay near the top.' : 'Try another pair on Look and see which ones stay near the top.'}
      {repeats > 0 && ` ${repeats} that only repeat another are left out.`}
      {best < 0.25 && ' Here even the first gives them similar colours. After you choose one, narrow the range of its colours to bring the difference out.'}
    </p>
  );
}

function Card({ x, use, cutting, gap, pair, chosen }: { x: Listed; use: s.LibraryUse; cutting: Cutting | null; gap?: Gap; pair: readonly [number, number] | null; chosen: boolean }) {
  const open = openCard.value === x.key;
  const line = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    // What opened below the edge comes into view, as far as its own name can stay there.
    const panel = line.current?.closest('.body');
    if (!open || !panel) return;
    const [at, room] = [line.current!.getBoundingClientRect(), panel.getBoundingClientRect()];
    if (at.bottom > room.bottom || at.top < room.top) panel.scrollBy(0, Math.min(at.bottom - room.bottom + 12, at.top - room.top - 12));
  }, [open]);
  const toggle = (): void => {
    openCard.value = open ? null : x.key;
    if (!open && use === 'look' && x.measure && !x.problem && !x.waits.length) showOnMap(x.measure);
  };
  // One that was opened while its bands were still on their way goes on the map when they are there.
  const waited = useRef(false);
  const waits = x.waits.length > 0;
  useEffect(() => {
    if (open && waited.current && !waits && use === 'look' && x.measure) showOnMap(x.measure);
    waited.current = waits;
  }, [waits]);
  return (
    <li ref={line} class={`${open ? 'open' : ''} ${chosen ? 'chosen' : ''}`}>
      <button type="button" class="index-card" data-index={x.key} aria-expanded={open} data-tip={open ? 'Closes the details.' : x.problem ? 'Shows what it is for and where it was published.' : use === 'look' ? 'Shows it on the map, and says more about it here.' : 'Says more about it, and lets you choose it.'} onClick={toggle}>
        {cutting ? <SmallPicture measure={x.measure!} of={cutting} /> : !x.problem && <span class="no-picture" />}
        <span class="grow">
          <span class="index-name">
            <strong>{shortName(x)}</strong> {shortName(x) === x.name ? x.measure!.technical : x.name}
          </span>
          <span class="index-use">{x.problem ?? x.use}</span>
          {gap && pair && (
            <span class="index-gap" data-tip={`${Math.round(gap.seen * 100)}% of the colour ramp lies between the two spots.`}>
              <i>
                <i style={{ width: `${gap.seen * 100}%` }} />
              </i>
              {pair.map((k, i) => (
                <span key={k}>
                  <b style={{ color: SPOT_COLOURS[k] }}>{LETTERS[k]}</b> {figure(i ? gap.b : gap.a, gap.a - gap.b)}
                </span>
              ))}
            </span>
          )}
        </span>
      </button>
      {open && <About x={x} use={use} />}
    </li>
  );
}

/** With as many decimals as it takes to tell the two apart, because some scores hardly move. */
const figure = (v: number, apart: number): string => v.toFixed(Math.max(Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2, apart ? Math.min(5, Math.ceil(-Math.log10(Math.abs(apart)))) : 0)).replace('-', '−');

/** Everything about one index: what it does, how far to trust it, and where it comes from. */
function About({ x, use }: { x: Listed; use: s.LibraryUse }) {
  const { measure: m, entry: e } = x;
  const sources: Reading[] = [...(m?.papers ?? [])];
  if (e && !sources.some((p) => p.id === e.paper)) sources.push({ id: e.paper as PaperId, on: m ? 'the source that the catalogue gives for it' : 'the source of this index' });
  if (e && !sources.some((p) => p.id === CATALOGUE.id)) sources.push(CATALOGUE);
  const take = USES[use];
  const waits = x.waits.length > 0;
  return (
    <div class="explain about-index">
      {m && !x.problem ? (
        <>
          <p>{m.what}</p>
          {m.high && (
            <div>
              <div class="ramp" style={{ background: `linear-gradient(90deg, ${m.ramp.join(', ')})` }} />
              <div class="row between small muted ends">
                <span>{m.low}</span>
                <span class="right">{m.high}</span>
              </div>
            </div>
          )}
        </>
      ) : (
        x.problem && x.use && <p>{x.use}</p>
      )}
      {!x.problem && m && (
        <div class="row wrap">
          <Button
            kind="main"
            id="take-index"
            disabled={waits}
            tip={waits ? `Findspot has to read ${bandsOf([x])} for your image first.` : take.tip}
            onClick={() =>
              batch(() => {
                if (use !== 'formula') s.pickIndex(m.id);
                take.pick(m);
                close();
              })
            }
          >
            {take.take}
          </Button>
          {use === 'look' && (
            <Button kind="quiet" id="change-index" tip="Opens the formula under “Make your own index”, where you can change its numbers and its bands." onClick={() => (close(), startFrom(m))}>
              Change its formula
            </Button>
          )}
        </div>
      )}
      {m ? <p class="formula">{m.formula}</p> : <p class="small">As the catalogue writes it: <code>{e!.published}</code></p>}
      {e?.set && <Numbers set={e.set} />}
      {e?.corrected && (
        <p class="small">
          <strong>Differs from the catalogue.</strong> {e.corrected}
        </p>
      )}
      {!x.problem && m && <OnHills m={m} />}
      {m && !x.problem && <p class="small muted">{m.misleads}</p>}
      {e?.twin && <Twin twin={e.twin} />}
      {x.also.map((a) => (
        <p key={a.id} class="small">
          <strong>Also published as {a.id}</strong>, {a.name}. <Source of={a} />
        </p>
      ))}
      <Papers list={sources} title="Sources" />
      <div class="row links small">
        {(m || e) && <CopyReferences m={m} e={e ?? null} />}
        {e && (
          <a href={SOURCE.page(e.id)} target="_blank" rel="noreferrer" data-tip={`Added to the catalogue by ${e.by}. Opens in a new tab.`}>
            Its page in the catalogue
          </a>
        )}
      </div>
    </div>
  );
}

const Source = ({ of }: { of: Entry }) => <Papers brief title="Source" list={[{ id: of.paper as PaperId, on: `the source of ${of.id}` }]} />;

/** The constants in a formula, which a specialist may want to change. */
function Numbers({ set }: { set: NonNullable<Entry['set']> }) {
  return (
    <More title={set.length > 1 ? 'The numbers in it that you can change' : 'The number in it that you can change'} tip="Fixed numbers of the formula, with what the catalogue says about them. Change them under “Make your own index”.">
      <ul class="plain small">
        {set.map(([letter, value, meaning, others]) => (
          <li key={letter}>
            <strong>
              {letter} = {String(value).replace('-', '−')}.
            </strong>{' '}
            {meaning.replace(/\.$/, '')}.{others && ` Other values: ${others}.`}
          </li>
        ))}
      </ul>
    </More>
  );
}

const TWINS = {
  same: ['Gives the same numbers as ', ', which was published for another use.'],
  order: ['Puts places in the same order as ', ', so both are highest in the same places. Only the steps between them differ.'],
  reverse: ['Is ', ' turned round: what is high in one is low in the other.'],
} as const;

/** Says when two names stand for one and the same ranking, so that nobody takes them for two witnesses. */
function Twin({ twin: [id, how] }: { twin: NonNullable<Entry['twin']> }) {
  const [before, after] = TWINS[how];
  const e = inCatalogue(id)!;
  return (
    <p class="small">
      {before}
      <button type="button" class="link" data-tip={`Goes to ${e.name} in the list.`} onClick={() => batch(() => ((text.value = id), (topic.value = null), (openCard.value = id)))}>
        {id}
      </button>
      {after}
    </p>
  );
}

function CopyReferences({ m, e }: { m?: Measure; e: Entry | null }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const all = citationsFor(m ?? { papers: [] }, e);
  return (
    <button type="button" id="copy-references" class="link" data-tip={`Copies the full ${all.length > 1 ? 'references' : 'reference'}, to paste into your document.`} onClick={() => void navigator.clipboard.writeText(all.join('\n\n')).then(() => setCopied(true))}>
      {copied ? 'Copied' : e ? 'Copy the references, with the catalogue’s' : 'Copy the references'}
    </button>
  );
}
