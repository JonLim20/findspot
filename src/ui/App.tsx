import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { confirmFile, layoutChoices, REMOVED, studyPart, undoExample } from '../actions';
import { undoOutline } from '../outlining';
import { capital } from '../sources/local';
import { HEIGHTS_CREDIT } from '../sources/heights';
import { PRINTS_CREDIT } from '../sources/fingerprints';
import { FIELDS_CREDIT } from '../sources/fields';
import { TREES_CREDIT } from '../sources/trees';
import { SAY_FORMATS } from '../sources/vectors';
import { gridBox } from '../core/geo';
import { sayDate } from '../core/describe';
import { ENTRY_COUNT, INDEX_PAPER_IDS, LICENCE, SOURCE } from '../core/library';
import { BAND_NAMES } from '../core/measures';
import { sayOwnWhen } from '../core/ownFile';
import { paper, PAPERS, reference, type PaperId } from '../core/papers';
import type { BandKey } from '../core/types';
import * as a from '../accuracy';
import { canUndoPlace, materialReadings, undoPlace } from '../spectral';
import * as s from '../state';
import { splitToCheck } from '../layers';
import { AccuracyButton, AccuracyWindow } from './accuracy/Accuracy';
import { docked, dockWidth, LIST, reachable } from './dock';
import { Layers } from './Layers';
import { leftAt, Library } from './Library';
import { MapBar, sideName } from './MapBar';
import { flyTo, MapView, middleOfMap, zoomBy } from './MapView';
import { openAndGo } from './OwnLayers';
import { Button, Icon, Logo, More, Problem, TipLayer, Working } from './parts';
import { SpotCard } from './SpotCard';
import { SeasonCard } from './SeasonCard';
import { AnalyseStep } from './steps/Analyse';
import { ImageStep } from './steps/Image';
import { LookStep } from './steps/Look';
import { PlaceStep } from './steps/Place';
import { SaveStep } from './steps/Save';

const SMALLEST = 900;

export function App() {
  const [wide, setWide] = useState(window.innerWidth >= SMALLEST);
  useEffect(() => {
    const check = (): void => setWide(window.innerWidth >= SMALLEST);
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);
  return (
    <>
      {!wide && <TooSmall />}
      {/* Kept alive while hidden so that narrowing a window by accident loses nothing. */}
      <div class="app" hidden={!wide}>
        <Workspace />
      </div>
    </>
  );
}

function TooSmall() {
  return (
    <main class="too-small">
      <Logo />
      <h1>Findspot needs a bigger screen</h1>
      <p>It reads and analyses large images, so it is made for laptops and desktop computers. Open this page on one, or make this window wider.</p>
    </main>
  );
}

function Workspace() {
  const [dropping, setDropping] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const step = s.step.value;
  useEffect(() => {
    body.current?.scrollTo(0, 0);
  }, [step, s.sourceChosen.value, s.openMethod.value, s.methodFace.value, s.pendingFile.value]);
  const library = s.library.value !== null;
  useLayoutEffect(() => {
    if (!library) return;
    body.current?.scrollTo(0, 0);
    // Coming back, the user finds the panel as they left it.
    return () => body.current?.scrollTo(0, leftAt());
  }, [library]);
  useEffect(() => {
    // Comes after the one above, which goes to the top of every new page.
    if (s.sought.value) document.getElementById(`section-${s.sought.value}`)?.scrollIntoView();
    s.sought.value = null;
  }, [step, s.sought.value]);
  useEffect(() => {
    s.openPrompt.value = null;
  }, [step, s.sourceChosen.value, s.openMethod.value, s.methodFace.value]);
  const arrived = useRef(false);
  useEffect(() => {
    // The button that led here is gone, and the focus with it. The next Tab would start at the top of the page, so it goes to the heading.
    const h1 = body.current?.querySelector('h1');
    if (arrived.current && h1 && (!document.activeElement || document.activeElement === document.body)) {
      h1.tabIndex = -1;
      h1.focus({ preventScroll: true });
    }
    arrived.current = true;
  }, [step, s.openMethod.value, s.methodFace.value, s.pendingFile.value, library]);
  useEffect(() => {
    // Modes belong to the step that started them.
    s.mapMode.value = 'none';
    splitToCheck(step, middleOfMap());
  }, [step]);
  useEffect(() => {
    // Examples, outlines, pins and answers are made by hand, and nothing can bring them back once the page is gone.
    const leaving = (e: BeforeUnloadEvent): void => {
      if ((s.unsavedExamples.value && s.examples.value.length > 0) || (s.unsavedPins.value && s.pins.value.length > 0) || (s.unsavedVerdicts.value && s.results.value.some((l) => l.spots.some((p) => p.verdict))) || (s.unsavedOutlines.value && s.outlines.value.length + s.outlinesAway.value.length > 0) || (s.unsavedTruth.value && a.places.value.length + a.answered.value > 0)) e.preventDefault();
    };
    window.addEventListener('beforeunload', leaving);
    return () => window.removeEventListener('beforeunload', leaving);
  }, []);
  return (
    <div
      class={`workspace ${dropping ? 'dropping' : ''} ${a.open.value && s.scene.value ? 'checking' : ''} ${docked.value ? 'docked' : ''}`}
      style={{ '--dock': `${dockWidth.value}px`, '--list': `${LIST.width}px` }}
      onDragOver={(e) => {
        // Text and links can be dragged too, and mean nothing here.
        if (!e.dataTransfer?.types.includes('Files')) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target || !e.relatedTarget) setDropping(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDropping(false);
        void openAndGo([...(e.dataTransfer?.files ?? [])]);
      }}
    >
      <MapView />
      <aside class="panel" aria-label="Findspot steps">
        <header>
          <a class="brand" href="./" data-tip="Start again from the beginning." onClick={(e) => { if (s.scene.value && !window.confirm('Start again? Anything you have not saved will be lost.')) e.preventDefault(); else s.unsavedExamples.value = s.unsavedPins.value = s.unsavedOutlines.value = s.unsavedVerdicts.value = s.unsavedTruth.value = false; }}>
            <Logo /> <span>Findspot</span>
          </a>
          <div class="row">
            <Button kind="quiet" id="prompts" pressed={s.prompts.value} tip={s.prompts.value ? 'Small questions sit beside the choices. Click one to see how a specialist would decide. Click here to hide them all.' : 'Show the small questions that explain how a specialist would decide.'} onClick={() => (s.prompts.value = !s.prompts.value)}>
              Prompts {s.prompts.value ? 'on' : 'off'}
            </Button>
            <Button kind="quiet" tip="How Findspot works, where its images come from, and what happens to yours." onClick={() => (s.helpOpen.value = true)}>
              Help
            </Button>
          </div>
        </header>
        <Steps />
        <div class="body" ref={body}>
          <Problem />
          {s.pendingFile.value ? <ConfirmBands /> : s.library.value && s.scene.value ? <Library use={s.library.value} /> : <CurrentStep />}
        </div>
        <Working />
        {!s.pendingFile.value && !s.library.value && <Footer />}
      </aside>
      <div class="map-top">
        <MapBar />
        <ModeBanner />
      </div>
      <MapButtons />
      {/* On a wide window these stand under each other beside the map. */}
      <div class="column">
        <Layers />
        <SpotCard />
        <SeasonCard />
      </div>
      <AccuracyButton />
      <AccuracyWindow />
      <Divider />
      {dropping && (
        <div class="drop-message">
          <div>
            Drop your files to open them
            <p>An image as GeoTIFF, points, lines and areas as {SAY_FORMATS}, or a trained model saved here</p>
          </div>
        </div>
      )}
      <Help />
      <TipLayer />
    </div>
  );
}

function CurrentStep() {
  switch (s.step.value) {
    case 'place':
      return <PlaceStep />;
    case 'image':
      return <ImageStep />;
    case 'look':
      return <LookStep />;
    case 'analyse':
      return <AnalyseStep />;
    case 'save':
      return <SaveStep />;
  }
}

function Steps() {
  const at = s.STEPS.findIndex((x) => x.id === s.step.value);
  return (
    <nav class="steps" aria-label="Steps">
      {s.STEPS.map((x, i) => {
        const open = s.reachable.value[x.id];
        return (
          <button type="button" key={x.id} class={i === at ? 'now' : i < at ? 'past' : ''} aria-current={i === at ? 'step' : undefined} aria-disabled={!open || undefined} data-tip={open ? x.tip : `${x.tip} Finish the steps before it first.`} onClick={() => open && !s.busy.value && ((s.pendingFile.value = null), (s.step.value = x.id))}>
            <i />
            {x.name}
          </button>
        );
      })}
    </nav>
  );
}

const NEXT: Record<s.StepId, { to: s.StepId; label: string; tip: string } | null> = {
  place: { to: 'image', label: 'Next: choose an image', tip: 'See every source Findspot can read for this place.' },
  image: { to: 'look', label: 'Next: look around', tip: 'Look at the image you have open.' },
  look: { to: 'analyse', label: 'Next: analyse it', tip: 'See the methods you can run on this image.' },
  analyse: { to: 'save', label: 'Next: download', tip: 'Compare the result with the picture and download it.' },
  save: null,
};

function Footer() {
  const step = s.step.value;
  const next = NEXT[step];
  const i = s.STEPS.findIndex((x) => x.id === step);
  // Inside a method card, the card's own button is the one thing to press.
  if (step === 'analyse' && s.openMethod.value) return null;
  const ready = next && s.reachable.value[next.to] && !(step === 'analyse' && !s.result.value);
  // The rail above already leads back, so a bar with nothing new on it would only take room from the lists.
  if (!ready) return null;
  return (
    <footer class="row between">
      {i > 0 ? (
        <Button kind="quiet" tip="Go back one step. Nothing is lost." onClick={() => (s.step.value = s.STEPS[i - 1].id)}>
          Back
        </Button>
      ) : (
        <span />
      )}
      {ready && next && (
        <Button kind="main" id="next" tip={next.tip} disabled={s.busy.value !== null} onClick={() => (s.step.value = next.to)}>
          {next.label}
        </Button>
      )}
    </footer>
  );
}

function ConfirmBands() {
  const p = s.pendingFile.value!;
  const { image, layout, purpose } = p;
  const r = image.raster;
  const count = Math.min(16, r.hasAlpha ? r.bandCount - 1 : r.bandCount);
  const fits = layoutChoices.filter((l) => l.bands.length === count || l.id === 'unknown');
  const options = layoutChoices.includes(image.guess.layout) ? fits : [image.guess.layout, ...fits];
  const { own } = image.guess;
  const custom = layout.id === 'custom';
  const keys = Array.from({ length: count }, (_, i): BandKey => layout.bands[i] ?? `band${i + 1}`);
  const setKey = (i: number, key: BandKey): void => {
    const bands = keys.slice();
    bands[i] = key;
    s.pendingFile.value = { ...p, layout: { id: 'custom', label: 'My own order', tip: '', bands, kind: 'optical' } };
  };
  return (
    <>
      <h1>Is this right?</h1>
      <p class="lead">
        {own ? (
          <>
            Findspot saved this file. It holds <strong>{own.name}</strong>
            {sayOwnWhen(own)}.
          </>
        ) : image.guess.layout.id === 'named' ? (
          <>The file names its own bands, so Findspot uses those names.</>
        ) : (
          <>
            {image.guess.sure ? 'This looks like ' : 'This might be '}
            <strong>{image.guess.layout.label}</strong>, because {image.guess.because}.
          </>
        )}
      </p>
      {image.guess.notes.map((n) => (
        <p key={n} class="note">
          {n}
        </p>
      ))}
      {options.length > 0 && (
        <div class="field">
          <label for="layout">What kind of image is it?</label>
          <select
            id="layout"
            data-tip="Tells Findspot which band is which. The wrong choice gives odd colours, and you can always open the file again."
            value={custom ? 'custom' : layout.id}
            onChange={(e) => {
              const l = options.find((x) => x.id === e.currentTarget.value);
              if (l) s.pendingFile.value = { ...p, layout: l };
            }}
          >
            {options.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
            {custom && <option value="custom">My own order</option>}
          </select>
        </div>
      )}
      <More title={`Check the ${count} band${count === 1 ? '' : 's'} one by one`} tip="Change what a single band is called.">
        <ol class="bands">
          {keys.map((k, i) => (
            <li key={i}>
              <label for={`band-${i}`}>Band {i + 1}</label>
              <select id={`band-${i}`} data-tip={`What band ${i + 1} records.`} value={k} onChange={(e) => setKey(i, e.currentTarget.value as BandKey)}>
                <option value={`band${i + 1}`}>Not sure</option>
                {Object.entries(BAND_NAMES)
                  .filter(([key]) => !['slope', 'relief'].includes(key))
                  .map(([key, name]) => (
                    <option key={key} value={key}>
                      {capital(name!)}
                    </option>
                  ))}
              </select>
            </li>
          ))}
        </ol>
      </More>
      <p class="small muted">
        {image.name}, {r.width.toLocaleString('en-GB')} by {r.height.toLocaleString('en-GB')} pixels. It stays on your computer.
      </p>
      {purpose === 'main' && studyPart(image) && <p class="small muted">Findspot will open the part around your study area, “{s.studyArea.value!.name}”. In Look you can go back to the whole image.</p>}
      <div class="run">
        <Button kind="main" id="confirm-bands" tip={purpose === 'main' ? 'Open the image on the map.' : 'Use this as the second date.'} disabled={s.busy.value !== null} onClick={() => void confirmFile()}>
          Yes, open it
        </Button>
        <Button kind="quiet" tip="Go back without opening this file." onClick={() => (s.pendingFile.value = null)}>
          Cancel
        </Button>
      </div>
    </>
  );
}

function MapButtons() {
  const sat = s.background.value === 'satellite';
  const scene = s.scene.value;
  return (
    <div class="map-buttons">
      <Button kind="icon" tip="Zoom in" onClick={() => zoomBy(1)}>
        <Icon name="plus" />
      </Button>
      <Button kind="icon" tip="Zoom out" onClick={() => zoomBy(-1)}>
        <Icon name="minus" />
      </Button>
      {scene && (
        <Button kind="icon" id="whole" tip="Go back to the whole image" onClick={() => flyTo(gridBox(scene.grid))}>
          <Icon name="whole" />
        </Button>
      )}
      <Button kind="icon" tip={sat ? 'Show the street map behind your image' : 'Show a satellite background instead of the street map. It is only for finding your way.'} pressed={sat} onClick={() => (s.background.value = sat ? 'map' : 'satellite')}>
        <Icon name="globe" />
      </Button>
    </div>
  );
}

function ModeBanner() {
  const mode = s.mapMode.value;
  const c = s.teachClasses.value.find((x) => x.id === s.teachActive.value);
  const note = s.mapNote.value;
  if (mode === 'outline') return <OutlineBanner note={note} />;
  if (mode === 'alike') return <AlikeBanner note={note} />;
  if (mode === 'known' || mode === 'digitise') return <TruthBanner note={note} />;
  const text = mode === 'draw' ? 'Press and drag across the area you want' : mode === 'pin' ? 'Click where you want the pin' : mode === 'teach' && c ? `Click places that are ${c.name.toLowerCase()}` : mode === 'material' ? 'Click places where the material lies' : null;
  if (!text) return note ? <div class="banner plain" role="status">{note}</div> : null;
  const putBack = note?.startsWith(REMOVED) ? 'Put it back' : 'Undo';
  const done = mode === 'teach' && c ? s.examples.value.filter((e) => e.classId === c.id).length : mode === 'material' ? materialReadings.value.list.length : 0;
  return (
    <div class="banner" role="status">
      {mode === 'teach' && c && <i style={{ background: c.color }} />}
      {note ?? text}
      {done > 0 && <span class="count">{done}</span>}
      {mode === 'material' && canUndoPlace.value && (
        <Button kind="quiet" tip="Take back the last click. Ctrl+Z does the same." onClick={undoPlace}>
          {putBack}
        </Button>
      )}
      {mode === 'teach' && s.exampleHistory.value.length > 0 && (
        <Button kind="quiet" tip="Take back the last click. Ctrl+Z does the same." onClick={undoExample}>
          {putBack}
        </Button>
      )}
      <Button kind="quiet" tip="Stop this and use the map normally. The Escape key does the same." onClick={() => (s.mapMode.value = 'none')}>
        {mode === 'teach' || mode === 'material' ? 'Done' : 'Cancel'}
      </Button>
    </div>
  );
}

function TruthBanner({ note }: { note: string | null }) {
  const c = a.classesNow.value.find((x) => x.id === a.active.value);
  const corners = a.draft.value.length;
  if (!c) return null;
  const text = s.mapMode.value === 'known' ? `Click places that are ${c.name.toLowerCase()}` : corners > 2 ? 'Double-click to finish the area' : corners ? 'Click the next corner' : `Click around an area of ${c.name.toLowerCase()}`;
  return (
    <div class="banner" role="status">
      <i style={{ background: c.color }} />
      {note ?? text}
      {(corners > 0 || a.placeHistory.value.length > 0) && (
        <Button kind="quiet" tip="Take back the last corner or place. Ctrl+Z does the same." onClick={a.undoPlace}>
          Undo
        </Button>
      )}
      {corners > 2 && (
        <Button kind="quiet" tip="Close this area. A double click or the Enter key does the same." onClick={a.closeDraft}>
          Finish
        </Button>
      )}
      <Button kind="quiet" tip="Stop marking and use the map normally. The Escape key does the same." onClick={a.stopMarking}>
        Done
      </Button>
    </div>
  );
}

function OutlineBanner({ note }: { note: string | null }) {
  const doing = s.outlineDoing.value;
  const active = s.outlines.value.find((o) => o.id === s.outlineActive.value);
  const text = doing === 'reading' ? 'Reading this part of the picture' : doing === 'tracing' ? 'Tracing' : s.outlineMoving.value ? 'Drag to move the map' : active?.frame ? 'Click to add or take away' : 'Drag a box around one feature';
  return (
    <div class="banner" role="status">
      {doing && <i class="spin" />}
      {note ?? text}
      {s.outlineHistory.value.length > 0 && (
        <Button kind="quiet" tip="Take back the last box or click. Ctrl+Z does the same." onClick={undoOutline}>
          Undo
        </Button>
      )}
      <Moving />
      <Button kind="quiet" tip="Stop tracing and use the map normally. The Escape key does the same." onClick={() => (s.mapMode.value = 'none')}>
        Done
      </Button>
    </div>
  );
}

function AlikeBanner({ note }: { note: string | null }) {
  const n = s.wanted.value.length;
  return (
    <div class="banner" role="status">
      {note ?? (s.outlineMoving.value ? 'Drag to move the map' : n ? 'Drag a box around another, or press Done' : 'Drag a box close around one example')}
      <Moving />
      <Button kind="quiet" tip="Stop marking and use the map normally. The Escape key does the same." onClick={() => (s.mapMode.value = 'none')}>
        Done
      </Button>
    </div>
  );
}

function Moving() {
  return (
    <Button kind="quiet" pressed={s.outlineMoving.value} tip="While this is on, dragging moves the map instead of drawing a box. Holding the space bar does the same." onClick={() => (s.outlineMoving.value = !s.outlineMoving.value)}>
      Move
    </Button>
  );
}

function Divider() {
  const d = s.divider.value;
  if (d === null || !s.faces.value) return null;
  const move = (x: number): void => void (s.divider.value = reachable(x / window.innerWidth));
  return (
    <div class="divider" style={{ left: `${d * 100}%` }}>
      <span class="side left">{sideName('left')}</span>
      <span class="side right">{sideName('right')}</span>
      <button
        type="button"
        role="slider"
        aria-label="Line of the split screen"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(d * 100)}
        data-tip="Drag left or right. The arrow keys work too."
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && move(e.clientX)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') move(window.innerWidth * (d - 0.02));
          if (e.key === 'ArrowRight') move(window.innerWidth * (d + 0.02));
        }}
      >
        <svg viewBox="0 0 24 24" class="icon" aria-hidden="true">
          <path d="M9 7l-5 5l5 5M15 7l5 5l-5 5" />
        </svg>
      </button>
    </div>
  );
}

function Help() {
  const ref = useRef<HTMLDialogElement>(null);
  const open = s.helpOpen.value;
  useEffect(() => {
    const box = ref.current;
    if (!open) return box?.close();
    box?.showModal();
    // The browser goes to the first link or button, which stands far down, and a beginner would start at the end.
    box?.querySelector('h1')?.focus();
    box?.scrollTo(0, 0);
  }, [open]);
  return (
    <dialog ref={ref} class="help" onClose={() => (s.helpOpen.value = false)} aria-label="Help">
      <h1 tabIndex={-1}>How Findspot works</h1>
      <ol>
        {s.STEPS.map((x) => (
          <li key={x.id}>
            <strong>{x.name}.</strong> {x.tip}
          </li>
        ))}
      </ol>
      <p>Every option is on the screen, and you can move between the steps in any order once an image is open. Hover over anything to see what it does.</p>
      <p>The small questions beside the choices open an answer that says how a specialist would decide. If you know your way around, switch them off with “Prompts” at the top.</p>
      <h2>Shortcuts</h2>
      <dl class="keys-list">
        <dt>
          <kbd>P</kbd>
        </dt>
        <dd>Hold it down to see the picture under a result</dd>
        <dt>
          <kbd>Ctrl</kbd> <kbd>Z</kbd>
        </dt>
        <dd>Take back the last example you clicked for Teach or Find material, the last step in Outline, or the last place you marked in Check accuracy</dd>
        <dt>
          <kbd>Space</kbd>
        </dt>
        <dd>Hold it down while tracing to move the map by dragging</dd>
        <dt>
          <kbd>Esc</kbd>
        </dt>
        <dd>Stop drawing, tracing, pinning or clicking examples, or close Check accuracy</dd>
        <dt>
          <kbd>1</kbd> to <kbd>9</kbd>
        </dt>
        <dd>In Check accuracy, answer a check point with that class. 0 says that you cannot tell, and Backspace goes back</dd>
        <dt>
          <kbd>Enter</kbd>
        </dt>
        <dd>Close the area you are drawing in Check accuracy</dd>
      </dl>
      <h2>Layers</h2>
      <p>Layers, at the right of the map, lists everything that lies over your picture, the topmost first. The eye hides a layer, a click on its name goes to it and opens its settings, and dragging changes the order. The × takes it off the list, and “Put it back” returns it.</p>
      <p>
        <strong>Keep in Layers.</strong> What Highlight and Look show is a try, and the next one takes its place. “Keep in Layers” holds on to it, so that you can come back to it or lay it over another. Results of the other methods are kept without asking.
      </p>
      <p>
        <strong>Strength and blending.</strong> A layer covers what lies below. Lower its strength to see through it, or choose how its colours join those below. “Multiply” darkens, so a hillshade under a map gives it relief.
      </p>
      <p>
        <strong>Split screen.</strong> The button over the map puts two things side by side with a line that you can drag: two views, two dates, a result and the picture, or any of them and a basemap.
      </p>
      <h2>Your own points, lines and areas</h2>
      <p>Drop a file anywhere on the page, as {SAY_FORMATS}. It lies over the map at every step, and Layers lists it. Any outline in it can become your study area, and the methods then stay inside it.</p>
      <h2>Your images stay with you</h2>
      <p>Files you open are read and analysed on this computer. They are never uploaded. When you search for satellite pictures or place names, the services that answer can see which area you asked about, and so can the public archives behind a hillshade, a slope map, tree heights and satellite fingerprints when you ask for them. For a sensitive site, work from your own files, skip the search and leave those four out. The basemap around them still comes from OpenStreetMap or EOX, whose servers can see which part of the world is on your screen.</p>
      <h2>Results are leads, not proof</h2>
      <p>Every method shows where ground looks similar, different or changed. Only a visit or other evidence can say what is there. “Check accuracy”, at the bottom right once an image is open, counts how often a map is right.</p>
      <h2>What to read</h2>
      <p>The published work behind a technique stands under its description. This is the whole list.</p>
      <More title={`All ${Object.keys(PAPERS).length} references`} tip="Every paper and guide that Findspot points to, in order of name.">
        <References of={Object.keys(PAPERS) as PaperId[]} />
      </More>
      <h2>The index catalogue</h2>
      <p>
        The formulas, constants and references under “Find another index” come from{' '}
        <a href={SOURCE.url} target="_blank" rel="noreferrer" data-tip="The catalogue on GitHub. Opens in a new tab.">
          {SOURCE.name}
        </a>
        , made by David Montero Loaiza and contributors and shared under the MIT licence. Findspot holds the {ENTRY_COUNT} indices it had on {sayDate(SOURCE.taken)}. If one of them helps your work, please cite its own paper and the catalogue: {reference('montero')}{' '}
        <a href={paper('montero').url} target="_blank" rel="noreferrer" data-tip="The paper about the catalogue, free to read. Opens in a new tab.">
          {paper('montero').url.replace('https://', '')}
        </a>
      </p>
      <More title={`The ${INDEX_PAPER_IDS.length} papers behind its indices`} tip="The source of each index in the catalogue that is not on the list above, in order of name.">
        <References of={INDEX_PAPER_IDS} />
      </More>
      <More title="The licence of the catalogue" tip="The MIT licence, which lets anyone use the catalogue as long as this notice goes with it.">
        <p class="licence small">{LICENCE}</p>
      </More>
      <h2>Where the images come from</h2>
      <p>
        Satellite pictures come from <a href="https://github.com/Element84/earth-search" target="_blank" rel="noreferrer" data-tip="About the Earth Search archive.">Earth Search</a> and{' '}
        <a href="https://planetarycomputer.microsoft.com" target="_blank" rel="noreferrer" data-tip="About Microsoft Planetary Computer.">Microsoft Planetary Computer</a>, which need no account. The Image step lists every source with who made it and which archive it is read from. The map is by{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" data-tip="About OpenStreetMap.">OpenStreetMap</a> contributors, and place search is by <a href="https://nominatim.org" target="_blank" rel="noreferrer" data-tip="About the Nominatim place search.">Nominatim</a>. The heights behind a hillshade or a slope map are from{' '}
        <a href={HEIGHTS_CREDIT.url} target="_blank" rel="noreferrer" data-tip="The surveys and agencies that these open heights come from.">{HEIGHTS_CREDIT.name}</a>, which joins the Copernicus DEM with what about 30 countries have published. Tree heights are from the <a href={TREES_CREDIT.url} target="_blank" rel="noreferrer" data-tip="About the Canopy Height Maps of Meta and the World Resources Institute.">Canopy Height Maps</a> of Meta and the World Resources Institute (“How these heights were made”, under the layer, explains the method), field boundaries are from <a href={FIELDS_CREDIT.url} target="_blank" rel="noreferrer" data-tip="About these field boundaries, which a model traced.">{FIELDS_CREDIT.name}</a>, with Taylor Geospatial (“How these fields were traced”, under the layer), and satellite fingerprints from{' '}
        <a href={PRINTS_CREDIT.url} target="_blank" rel="noreferrer" data-tip="About the satellite fingerprints of Google and Google DeepMind.">{PRINTS_CREDIT.name}</a> by Google and Google DeepMind.
      </p>
      <h2 id="about">About</h2>
      <address>
        Software by Dr Jonathan S. Lim
        <a href="https://github.com/JonLim20/findspot" target="_blank" rel="noreferrer" data-tip="The code of Findspot, which is open source. Opens in a new tab.">
          github.com/JonLim20/findspot
        </a>
        <span>McDonald Institute for Archaeological Research, University of Cambridge</span>
        <a href="mailto:jl2695@cam.ac.uk" data-tip="Write an email.">
          jl2695@cam.ac.uk
        </a>
      </address>
      <Button kind="main" tip="Close this and carry on." onClick={() => (s.helpOpen.value = false)}>
        Got it
      </Button>
    </dialog>
  );
}

function References({ of }: { of: PaperId[] }) {
  return (
    <ul class="references">
      {[...of]
        .sort((a, b) => reference(a).localeCompare(reference(b), 'en'))
        .map((id) => {
          const p = paper(id);
          return (
            <li key={id}>
              {p.authors} ({p.year}).{' '}
              <a href={p.url} target="_blank" rel="noreferrer" data-tip={`${p.free ? 'Free to read. ' : ''}Opens in a new tab.`}>
                {p.title}
              </a>
              . {p.where}.
            </li>
          );
        })}
    </ul>
  );
}
