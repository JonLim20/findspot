import { useEffect } from 'preact/hooks';
import { removeWanted, wantedInside } from '../../alike';
import { sayAbout } from '../../core/alike';
import { COMMON_WORDS, FIRST_WORDS } from '../../core/commonWords';
import { sayArea, sayKm } from '../../core/describe';
import { LEAST_SURE } from '../../core/named';
import type { AnalysisResult } from '../../core/types';
import { askAboutCard, bringBack, exampleShare, forgetModel, foundAreas, likelySeconds, MOST_PARTS, nextNaming, runNamed, setLeast, shownOf, takeOff } from '../../named';
import { boxOf } from '../../outlining';
import * as s from '../../state';
import { READER, SMALLER } from '../../worker/namer';
import { flyTo } from '../MapView';
import { Papers } from '../Papers';
import { Button, Choice, Hint, More, Options, Prompt, Slider } from '../parts';
import { Cutout, MapFiles } from './Alike';
import { openMethod } from './MethodHelp';

/** Find by name: what to ask for, what it asks of the computer, and what came of it. */

export const LICENCE = 'https://github.com/facebookresearch/sam3/blob/main/LICENSE';

const MEGABYTES = Math.round((READER.bytes + SMALLER.bytes) / 1e7) * 10;

/** What running it asks of the computer, to read before the first run. */
export function BeforeYouRun() {
  useEffect(() => void askAboutCard(), []);
  const card = s.card.value;
  if (!card) return <p class="small muted" role="status">Asking the browser about your graphics card.</p>;
  if ('missing' in card) {
    return (
      <div class="note" id="no-card" role="status">
        <strong>This method cannot run here</strong>
        <p>
          {card.missing === 'browser'
            ? 'It needs a graphics card, and this browser does not let web pages use one in the way it needs. A recent Chrome or Edge on a computer does.'
            : 'It needs a graphics card, and your browser offers none. If your computer has one, graphics acceleration may be switched off in the browser’s settings, under System.'}
        </p>
        <p>Without a card, each picture would take minutes. Find alike asks a similar question and runs on any computer.</p>
        <Button id="to-alike" tip="Opens Find alike. Examples you have boxed are kept." onClick={() => openMethod('alike')}>
          Use Find alike instead
        </Button>
      </div>
    );
  }
  const here = s.modelHere.value;
  const list = (
    <ul class="plain">
      <li>
        <strong>It works your graphics card hard.</strong> Your browser offers this one: {card.name}. {card.builtIn ? 'That looks like graphics built into the processor, which share its memory. Each part may take a minute or more.' : 'While it runs, the screen may stutter.'}
      </li>
      <li>
        <strong>It takes about 2 GB of memory.</strong> If there is too little, the run fails, and this page may stop with it. Download any work you want to keep first.
      </li>
      <li>
        <strong>{here ? `The model takes up ${MEGABYTES} MB in this browser.` : `The first run downloads about ${MEGABYTES} MB.`}</strong> {here ? 'It was downloaded on an earlier run.' : 'Your browser then keeps it. Avoid this on a phone connection.'}
      </li>
      <li>
        <strong>Your image stays here.</strong> The model runs on this computer. Its largest file comes from {READER.host}, which can see your internet address and that you fetched it, but not your image.
      </li>
      <li>
        <strong>The model has a licence of its own.</strong> SAM 3 is by Meta. Its{' '}
        <a href={LICENCE} target="_blank" rel="noreferrer" data-tip="Opens the licence on Meta’s own page, in a new tab.">
          licence
        </a>{' '}
        forbids military and some other uses, and asks you to name SAM 3 in anything you publish.
      </li>
    </ul>
  );
  if (s.modelAgreed.value) {
    return (
      <More name="before-named" title={here ? 'Uses your graphics card and about 2 GB of memory' : `First run: about ${MEGABYTES} MB to download`} tip="The warning you read before the first run: graphics card, memory, download and licence.">
        {list}
        {here && (
          <Button id="forget-model" kind="quiet" tip={`Deletes the model from this browser and frees ${MEGABYTES} MB. The next run would download it again.`} onClick={() => void forgetModel()}>
            Delete the model from this browser
          </Button>
        )}
      </More>
    );
  }
  return (
    <div class="note" id="before-named">
      <strong>Before you run this</strong>
      {list}
      <label class="row" for="agree-model">
        <input id="agree-model" type="checkbox" data-tip="The button below works once this is ticked. You are only asked once." onChange={() => (s.modelAgreed.value = true)} />I have read this and accept the licence
      </label>
    </div>
  );
}

export function NamedSettings() {
  const by = s.askBy.value;
  const next = nextNaming.value;
  const parts = 'parts' in next ? next.parts.length : 0;
  const time = likelySeconds(parts);
  return (
    <>
      <div class="field">
        <span class="label">What to look for</span>
        <Choice
          label="What to look for"
          value={by}
          options={[
            { id: 'word', name: 'A word', tip: 'Type what you are looking for, in English. Best for everyday things that people write about, such as a building or a pond.' },
            { id: 'example', name: 'An example', tip: 'Draw a box around one of them. Best for things that no everyday word describes, such as a tomb seen from above.' },
          ]}
          onChange={(v) => ((s.askBy.value = v), void (s.mapMode.value = 'none'))}
        />
      </div>
      {by === 'word' ? <WordField /> : <ExampleField />}
      <div class="field">
        <span class="label">
          Where to look <Hint tip="The zoom of the map sets how closely the model looks. It sees each part at about 1,000 by 1,000 pixels, so zoom in until the things you are after are easy to see." />
        </span>
        <Choice
          label="Where to look"
          value={s.lookWhere.value}
          options={[
            { id: 'screen', name: 'What is on the screen', tip: 'Looks once at the part of the image you can see beside this panel.' },
            { id: 'image', name: 'The whole image', tip: 'Goes over the whole image in parts. Each is as large as what you see now, so zoom in for a closer look and out for a quicker one.' },
          ]}
          onChange={(v) => (s.lookWhere.value = v)}
        />
        {parts > 0 && parts <= MOST_PARTS && (
          <p class="small muted" id="how-many-parts">
            {parts === 1 ? 'One part' : `${parts} parts`}
            {time ? `, which will take ${sayAbout(time)}` : '. After the first run, Findspot can say how long it takes'}.
          </p>
        )}
      </div>
    </>
  );
}

function WordField() {
  const word = s.askWord.value;
  return (
    <div class="field">
      <label class="label" for="ask-word">
        Your word <Hint tip="Use a plain English word or two for what can be seen, and not for what it means. “Mound” works better than “burial site”. One kind of thing at a time." />
      </label>
      <input
        id="ask-word"
        type="text"
        list="common-words"
        maxLength={60}
        autocomplete="off"
        placeholder="Such as mound"
        value={word}
        data-tip="A list of common words appears as you type. You can use any other word too."
        onInput={(e) => (s.askWord.value = e.currentTarget.value)}
        onKeyDown={(e) => e.key === 'Enter' && namedMissing() === null && !s.busy.value && void runNamed()}
      />
      <datalist id="common-words">
        {COMMON_WORDS.map((w) => (
          <option key={w} value={w} />
        ))}
      </datalist>
      <div class="chips" role="group" aria-label="Words to try">
        {FIRST_WORDS.map((w) => (
          <button type="button" key={w} class={word === w ? 'on' : ''} aria-pressed={word === w} data-tip={`Look for “${w}”.`} onClick={() => (s.askWord.value = w)}>
            {w}
          </button>
        ))}
      </div>
    </div>
  );
}

function ExampleField() {
  const inside = wantedInside(s.scene.value!);
  const on = s.mapMode.value === 'alike';
  const share = exampleShare();
  return (
    <div class="field">
      <span class="label">
        {inside.length ? `Your example${inside.length === 1 ? '' : 's'}` : 'Mark an example'} <Hint tip="One clear example is often enough. A few that differ tell the model what they have in common. Find alike uses the same boxes." />
      </span>
      {inside.length > 0 && (
        <ul class="examples">
          {inside.map((e, i) => (
            <li key={e.id}>
              <button type="button" aria-label={`Example ${i + 1}`} data-tip="Zoom to this example." onClick={() => flyTo(s.wanted.value.find((w) => w.id === e.id)!.box)}>
                <Cutout x={e.x} y={e.y} size={Math.sqrt(e.width * e.height)} />
              </button>
              <Button kind="quiet" tip={`Remove example ${i + 1}.`} onClick={() => removeWanted(e.id)}>
                ×
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button id="mark" kind={inside.length || on ? 'plain' : 'main'} pressed={on} tip={on ? 'Stop marking and use the map normally. The Escape key does the same.' : 'Then drag a box around it on the map, close to its edge.'} onClick={() => (s.mapMode.value = on ? 'none' : 'alike')}>
        {on ? 'Drag a box on the map' : inside.length ? 'Mark another' : 'Mark an example'}
      </Button>
      {share !== null && share < 0.015 && <p class="small">At this zoom your example is only about {Math.max(1, Math.round(share * 1008))} of the 1,008 pixels that the model sees across a part. Zoom in, so that it is easier to recognise.</p>}
      {share !== null && share > 0.6 && <p class="small">At this zoom your example fills most of a part. Zoom out, so that there is room for others.</p>}
    </div>
  );
}

/** What stops a run from starting, in words that say what to do about it. */
export function namedMissing(): string | null {
  const card = s.card.value;
  if (!card) return 'Findspot is asking your browser about the graphics card.';
  if ('missing' in card) return 'This needs a graphics card. The note above says more.';
  const next = nextNaming.value;
  if ('missing' in next) return next.missing === 'word' ? 'Type a word above and this will be ready.' : next.missing === 'example' ? 'Mark an example above and this will be ready.' : 'Your image is not on the screen. Move the map until it is.';
  if (next.parts.length > MOST_PARTS) return `That is ${next.parts.length} parts, too many at once. Zoom out a little, or choose “What is on the screen”.`;
  if (!s.modelAgreed.value) return 'Read the note above and tick its box first.';
  return null;
}

/** So many rows are shown at first. The map shows all of them. */
const FIRST_ROWS = 12;

export function NamedControls({ r }: { r: AnalysisResult }) {
  const n = r.naming!;
  const list = shownOf(n);
  const hidden = n.all.filter((f) => f.sure < n.least && !n.gone.includes(f.id)).length;
  const what = n.word === null ? 'your example' : `“${n.word}”`;
  return (
    <section class="controls">
      <p class="lead" id="found" role="status">
        {list.length
          ? `${list.length} place${list.length === 1 ? '' : 's'} ${list.length === 1 ? 'fits' : 'fit'} ${what}. Go over them by eye, and take off the wrong ones.`
          : n.all.length
            ? `Nothing fits ${what} for sure. Slide towards “More” to see the model’s guesses.`
            : `The model sees nothing here that fits ${what}.`}
      </p>
      {n.all.length > 0 && (
        <Slider id="least-sure" label={`Show from ${Math.round(n.least * 100)}% sure`} tip="How sure the model has to be before a place is shown. Further left you see more of them, and more of those are wrong. It ranks the places and is not a chance of being right." value={n.least} min={LEAST_SURE} max={0.95} step={0.05} low="More" high="Only the surest" onInput={setLeast} />
      )}
      {!list.length && <TryThis r={r} />}
      {list.length > 0 && (
        <ol class="outlined">
          {list.slice(0, FIRST_ROWS).map((f, i) => (
            <Row key={f.id} f={f} n={i + 1} />
          ))}
        </ol>
      )}
      {list.length > FIRST_ROWS && (
        <More name="more-found" title={`The other ${list.length - FIRST_ROWS}`} tip="The places the model is less sure of. All of them are on the map.">
          <ol class="outlined">
            {list.slice(FIRST_ROWS).map((f, i) => (
              <Row key={f.id} f={f} n={i + FIRST_ROWS + 1} />
            ))}
          </ol>
        </More>
      )}
      {(hidden > 0 || n.gone.length > 0) && (
        <p class="small muted">
          {hidden > 0 && `${hidden} less sure ${hidden === 1 ? 'one is' : 'ones are'} hidden. `}
          {n.gone.length > 0 && `You took ${n.gone.length} off. `}
          {n.gone.length > 0 && (
            <Button id="bring-back" kind="quiet" tip="Puts every place you took off back on the list." onClick={bringBack}>
              Bring back
            </Button>
          )}
        </p>
      )}
      {list.length > 0 && <NamedFiles count={list.length} />}
    </section>
  );
}

function Row({ f, n }: { f: ReturnType<typeof shownOf>[number]; n: number }) {
  const { grid } = s.scene.value!;
  return (
    <li>
      <div class="row">
        <button type="button" class="number" aria-label={`Place ${n}`} data-tip={`Zoom to place ${n}.`} onClick={() => flyTo(boxOf({ piece: f.piece, grid }))}>
          {n}
        </button>
        <span class="grow small" data-tip={`${sayKm(f.size.length / 1000)} long and ${sayKm(f.size.width / 1000)} wide.${f.cut ? ' It runs off the image, so its true size is larger.' : ''}`}>
          {sayArea(f.size.areaM2)}
        </span>
        <span class="small muted figure" data-tip="How sure the model is, from 0 to 100%. It ranks the places of this search and is not a chance of being right.">
          {Math.round(f.sure * 100)}% sure
        </span>
        <Button kind="quiet" tip={`Take place ${n} off. You can bring it back.`} onClick={() => takeOff(f.id)}>
          ×
        </Button>
      </div>
    </li>
  );
}

/** What to do when nothing was found. */
function TryThis({ r }: { r: AnalysisResult }) {
  const byWord = r.naming!.word !== null;
  const again = (by: 'word' | 'example') => () => {
    s.askBy.value = by;
    s.methodFace.value = 'explain';
  };
  return (
    <Options
      items={[
        ...(byWord ? [{ label: 'Try a plainer word', why: 'Say what can be seen and not what it means. In our tests “circle” found round fields that “circular field” did not.', pick: again('word') }] : []),
        { label: byWord ? 'Box an example instead' : 'Box another example', why: byWord ? 'Works where words fail. In our tests no word found the tombs at Furuichi, and one boxed tomb found about half of them.' : 'A clearer one, or two or three that differ.', pick: again('example') },
        { label: 'Look more closely', why: 'Zoom in first. Things that are tiny in a part are easily missed.', pick: () => void (s.methodFace.value = 'explain') },
      ]}
    />
  );
}

export function NamedFiles({ count }: { count: number }) {
  return (
    <div class="map-files">
      <strong>Download as map files</strong>
      <MapFiles id="found-areas" method="find by name" name="Outlines" note={`${count} place${count === 1 ? '' : 's'}`} what="Every place on the list with its outline, area, length, width and how sure the model is." make={foundAreas} />
    </div>
  );
}

export function NamedPrompts() {
  return (
    <>
      <Prompt id="how-named" ask="How can it know what a mound is?">
        <p>
          <strong>Pictures become numbers.</strong> The model cuts each part of your image into 72 by 72 squares and describes every square by 256 numbers. The numbers stand for what it sees there and around it: edges, textures, shapes, and how they go together.
        </p>
        <p>
          <strong>Words become numbers too.</strong> During its training the model saw millions of pictures in which people and other models had marked what a phrase stands for, with about 4 million different phrases. It learned to give a word numbers that fit those of its picture. Your boxed example is turned into numbers of the same kind.
        </p>
        <p>
          <strong>Then it compares.</strong> It proposes 200 outlines, sets each against your word or example, and keeps those that fit. One last figure says whether there is anything of the kind in the picture at all, which stops it from marking the least bad match when there is none.
        </p>
        <p>So it does not know what a mound is. It knows what pictures look like that people called a mound, and most of those were taken from the ground.</p>
        <Papers list={[{ id: 'carion', on: 'how the model is built and what it learned from' }, { id: 'zeng', on: 'how it reads words' }]} />
      </Prompt>
      <Prompt id="which-word" ask="Which words work?">
        <ul class="plain">
          <li>
            <strong>Say what can be seen.</strong> The model learned words from captions of ordinary photos. It knows ponds, roofs and trees, and has hardly met a barrow or a tell.
          </li>
          <li>
            <strong>Keep it short.</strong> One or two words for one kind of thing. More detail often finds less.
          </li>
          <li>
            <strong>Try two or three.</strong> Words that mean nearly the same can give very different answers.
          </li>
          <li>
            <strong>Box an example when words fail.</strong> On satellite and aerial images, that is usually the stronger way.
          </li>
        </ul>
        <Papers list={[{ id: 'dabaja', on: 'words and boxed examples compared on satellite and aerial images' }]} />
      </Prompt>
      <Prompt id="which-zoom" ask="How far should I zoom in?">
        <p>Until the thing you are after is easy to see, with others like it around. The model sees each part at about 1,000 by 1,000 pixels, whatever its size on the ground. In our tests, mounds that filled about 3% of the view from side to side were found.</p>
        <p>A closer look helps most where the thing was too small before. It cannot help where it hardly stands out. The low mounds at Cahokia and most pyramids between Saqqara and Dahshur were missed from close up too.</p>
        <p>Zooming in closer than the image’s own pixels adds nothing. If it is still too small then, look for a sharper image.</p>
        <Papers list={[{ id: 'corley', on: 'why the size of things in the picture matters to such models' }]} />
      </Prompt>
      <Prompt id="named-or-alike" ask="This or Find alike?">
        <p>
          <strong>Find by name</strong> marks each thing with its outline and says how sure it is. It needs a graphics card and a large download.
        </p>
        <p>
          <strong>Find alike</strong> gives a ranked list of places to check, learns from your Yes and No, and runs on any computer.
        </p>
        <p>Both go by looks alone. If both point to the same place, look there first.</p>
        <Papers list={[{ id: 'carion', on: 'the model behind Find by name' }, { id: 'maninis', on: 'the model behind Find alike' }]} />
      </Prompt>
    </>
  );
}

export function NamedResultPrompts() {
  return (
    <>
      <Prompt id="named-check" ask="How should I go over these?">
        <ul class="plain">
          <li>
            <strong>Start at the bottom of the list.</strong> The least sure ones are where most mistakes are. If the last few are wrong, raise the slider.
          </li>
          <li>
            <strong>Look for what was missed.</strong> Find one you know and see whether it is marked. If it is not, others are missing too.
          </li>
          <li>
            <strong>Ask in another way.</strong> Run it with another word or an example. What comes back both times is a stronger lead.
          </li>
          <li>
            <strong>Do not count from it yet.</strong> A number of mounds or houses is only as good as your check of the ones it found and the ones it did not.
          </li>
        </ul>
        <Papers list={[{ id: 'casanaEye', on: 'why a trained eye has the last word' }, { id: 'blair', on: 'searchers who were sure they had found most of it, and had found a fifth' }]} />
      </Prompt>
      <Prompt id="named-sure" ask="What does “70% sure” mean?">
        <p>It is two figures multiplied: how well this outline fits what you asked for, and how likely it is that the part of the picture holds anything of the kind.</p>
        <p>The model learned to give high figures to good matches in ordinary photos. Nobody has checked them against mounds seen from space, so 70% sure does not mean that 7 in 10 are right. Use it to put the places in order.</p>
        <p>To learn how many are truly right, check some of them yourself. “Check accuracy” draws places at random for you and works out the share, with its margin of error.</p>
        <Papers list={[{ id: 'carion', on: 'the two figures' }, { id: 'olofsson', on: 'checking a map with places drawn at random' }]} />
      </Prompt>
    </>
  );
}

/** The steps behind it and how it did in tests. */
export function NamedDetail() {
  return (
    <>
      <p>
        Each part of the picture is brought to 1,008 by 1,008 pixels, with the colours it has on the map. SAM 3 turns it into a grid of 72 by 72 places, and your word or boxed example into numbers of the same kind. It then proposes 200 outlines and says how well each fits. How sure it is means the fit of the outline, times the chance that there is anything of the kind in the part. Findspot keeps everything from 20% on and shows what reaches 50%. Parts overlap by 15%, and a thing that two parts saw is joined into one.
      </p>
      <p>
        To fit into a browser, the weights of the model are stored in 4 and 8 bits. Words on the list were read beforehand with the full word reader. Any other word is read by a smaller one, which misses more. The model learned from photos and videos, and was not trained on satellite images.
      </p>
      <p>We tried it on known sites in six areas, using their positions in OpenStreetMap. The whole area was one part, and each figure is for places from 50% sure on.</p>
      <ul class="plain">
        <li>
          <strong>Mounds at Moundville, Alabama, aerial photo.</strong> “Mound” marked 17 places and 15 were right, of 22 known. With one mound boxed it was 12 to 15, but one low mound as the example led to none.
        </li>
        <li>
          <strong>Kofun tombs at Furuichi and Mozu, Japan, Sentinel-2.</strong> No word worked at Furuichi. One tomb boxed marked 16 to 18 places, and 7 to 9 were right, of 15 others. At Mozu, “pond” found 5 of 9 because of the moats, and one tomb boxed found 5 of the 8 others.
        </li>
        <li>
          <strong>Tells and villages in the Khabur valley, Syria, Sentinel-2.</strong> No word worked. One tell boxed marked 45 to 49 places, among them 8 to 10 of the 13 others on the map. By eye, most of the rest are villages that the map does not name.
        </li>
        <li>
          <strong>Pyramids from Saqqara to Dahshur, Sentinel-2, and low mounds at Cahokia, aerial photo.</strong> It all but failed. No word found a pyramid, and one pyramid boxed found one other at most, or 3 from closer up among many wrong places. At Cahokia “mound” found none, and one from closer up.
        </li>
      </ul>
      <p>What stands out to your eye, it often finds. What is worn or low, it mostly misses. We could test it only on a computer that imitates a graphics card, so how long it takes on yours is not known before the first run.</p>
    </>
  );
}
