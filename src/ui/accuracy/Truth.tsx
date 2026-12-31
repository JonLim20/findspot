import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import * as a from '../../accuracy';
import { expectedMargin, sameClass, type Allocation } from '../../core/accuracy';
import { CLASS_IDEAS } from '../../core/classColours';
import { sayShare } from '../../core/describe';
import { pixelSizeM } from '../../core/geo';
import { samplesGeoJson, samplesKml } from '../../core/samples';
import { sayContents } from '../../core/vectors';
import { listed } from '../../matrix';
import { SAY_FORMATS } from '../../sources/vectors';
import * as s from '../../state';
import { fileStem, saveFile } from '../export';
import { flyToPoint, rememberView } from '../MapView';
import { AddFiles } from '../OwnLayers';
import { Papers } from '../Papers';
import { Button, Choice, Hint, Icon, More, Options, Prompt, Slider, Toggle } from '../parts';
import { goSee, Next } from './Accuracy';

type Way = 'sample' | 'points' | 'areas' | 'file';
const way = signal<Way>('sample');

const many = (n: number, one: string, more = `${one}s`): string => `${n.toLocaleString('en-GB')} ${n === 1 ? one : more}`;

export function TruthPart() {
  const now = way.value;
  return (
    <>
      <h2>What is really on the ground?</h2>
      <Choice<Way>
        label="Where the ground truth comes from"
        value={now}
        onChange={(w) => {
          a.stopMarking();
          way.value = w;
        }}
        options={[
          { id: 'sample', name: 'Random check points', note: 'The fairest test of a map', tip: 'Findspot draws places at random, and you say what is at each one.' },
          { id: 'points', name: 'Points you know', note: 'Click them on the map', tip: 'Mark places whose class you are sure of, such as ones you have visited.' },
          { id: 'areas', name: 'Areas you draw', note: 'Click around them', tip: 'Draw polygons around ground of one class, such as a field you know.' },
          { id: 'file', name: 'A file', note: 'Points, areas or a map', tip: `Survey data as ${SAY_FORMATS}, or another map of classes as a GeoTIFF.` },
        ]}
      />
      <Classes />
      {now === 'sample' ? <RandomPoints /> : now === 'file' ? <FromFile /> : <ByHand mode={now === 'points' ? 'known' : 'digitise'} />}
      {now !== 'file' && (
        <Toggle id="blind" label="Hide the map’s answer meanwhile" tip="Takes the result off the map while you mark or answer, and puts it back afterwards. If you can see what the map says, you will agree with it more often than you should." on={a.blind.value} onChange={(v) => (a.blind.value = v)} />
      )}
      <Places />
      <SaveSamples id="truth" />
      <div class="prompts">
        <Prompt id="good-truth" ask="What counts as ground truth?">
          <ul class="plain">
            <li>
              <strong>Best: having been there</strong>, close to the date of the image. Fields change within weeks.
            </li>
            <li>
              <strong>Good: a much sharper image</strong> of about the same date, read by someone who knows the region.
            </li>
            <li>
              <strong>Weak: the image the map was made from.</strong> It can show gross mistakes, but it shares every weakness of the map.
            </li>
          </ul>
          <p>If a place could be two things, do not force an answer. Say that you cannot tell, and report how often that happened.</p>
          <Papers list={[{ id: 'stehmanFoody', on: 'how mistakes in the ground truth spoil a test' }, { id: 'stehmanWickham', on: 'why answers should be given without seeing the map' }]} />
        </Prompt>
        <Prompt id="which-truth" ask="Random points, my own places, or a file?">
          <ul class="plain">
            <li>
              <strong>To report how good a map is,</strong> use random check points. Only their figures hold for the whole map, with a known margin.
            </li>
            <li>
              <strong>To teach a map,</strong> your own points and areas are the best start. The next part splits them into training and testing.
            </li>
            <li>
              <strong>If you have survey data,</strong> open it as a file. It is as good as the way its places were chosen.
            </li>
          </ul>
        </Prompt>
      </div>
      <WayOn />
    </>
  );
}

/** The next thing to do, which for random points is to draw and answer them. */
function WayOn() {
  const t = a.tested.value;
  const x = a.sample.value;
  const left = x ? x.points.length - a.answered.value : 0;
  const total = a.planNow.value.reduce((n, p) => n + p, 0);
  // Random points only test, so there is nothing to split.
  const on = a.answered.value && !a.places.value.length ? { to: 'matrix' as const, label: 'Next: the matrix', tip: 'Compare the map with your answers.' } : { to: 'split' as const, label: 'Next: training and testing', tip: 'Decide which places teach a map and which test it.' };
  if (way.value !== 'sample' || (x ? !left : !t)) return <Next {...on} />;
  return (
    <Next {...on} label={on.label.replace('Next', 'Or go on')}>
      {x ? (
        <Button kind="main" id="carry-on" tip="Shows the next point without an answer." onClick={a.askNext}>
          {a.answered.value ? 'Carry on answering' : 'Begin'}
        </Button>
      ) : (
        <Button kind="main" id="place-points" tip="Draws the points at random. You then see them one by one." disabled={!total} onClick={() => (a.placeSample(), a.askNext())}>
          Place {total.toLocaleString('en-GB')} points and begin
        </Button>
      )}
    </Next>
  );
}

/** The classes on the ground, which all kinds of ground truth share. */
function Classes() {
  const [name, setName] = useState('');
  const list = a.classesNow.value;
  const add = (n = name.trim()): void => {
    if (!n || list.length >= a.MOST_TRUTH) return;
    // One that was hidden because nothing used it comes back.
    const old = sameClass(a.classes.value, n);
    if (old && old.name.toLowerCase() === n.toLowerCase()) a.own.value = new Set([...a.own.value, old.id]);
    else a.addOwnClass(n);
    setName('');
  };
  const linked = (id: number): boolean => a.tested.value?.classes.some((c) => a.linkOf(a.tested.value!, c.value) === id) ?? false;
  return (
    <More name="truth-classes" title={list.length ? `${many(list.length, 'class', 'classes')} on the ground` : 'Name your classes'} tip="Rename, add or remove the kinds of ground that you tell apart." open={!a.tested.value}>
      <ul class="truth-classes">
        {list.map((c) => (
          <li key={c.id}>
            <i class="dot" style={{ background: c.color }} />
            <input type="text" aria-label={`Name of ${c.name}`} data-tip="Type to rename this class." value={c.name} onChange={(e) => (e.currentTarget.value.trim() ? a.changeClass(c.id, e.currentTarget.value) : (e.currentTarget.value = c.name))} />
            {linked(c.id) ? (
              <span class="small muted">on the map</span>
            ) : (
              <button
                type="button"
                class="gone"
                aria-label={`Remove ${c.name}`}
                data-tip="Remove this class and every place that has it."
                onClick={() => (!a.uses(c.id) || window.confirm(`Remove “${c.name}” and the places that have it?`)) && a.removeTruthClass(c.id)}
              >
                ×
              </button>
            )}
          </li>
        ))}
      </ul>
      <form
        class="row"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input type="text" id="new-truth-class" aria-label="Name of a new class" data-tip="Such as a kind of ground that the map has no class for. Press Enter to add it." placeholder="Another class" value={name} onInput={(e) => setName(e.currentTarget.value)} />
        <Button id="add-truth-class" tip="Adds this class." disabled={!name.trim()} onClick={() => add()}>
          Add
        </Button>
      </form>
      {!a.tested.value && (
        <div class="chips ideas">
          {CLASS_IDEAS.filter((c) => !sameClass(list, c.name)).map((c) => (
            <button type="button" key={c.name} data-tip={`Adds a class called ${c.name}.`} onClick={() => add(c.name)}>
              + {c.name}
            </button>
          ))}
        </div>
      )}
    </More>
  );
}

// ---------- Random check points ----------

const HOW: { id: Allocation; name: string; note: string; tip: string }[] = [
  { id: 'balanced', name: 'Balanced', note: 'Rare classes get more than their share', tip: 'Halfway between the other two. Every class gets a fair test, and most points still go where most of the map is. A good choice for most maps.' },
  { id: 'equal', name: 'Equal', note: 'As many for each class', tip: 'Best when each class matters as much as the next, whatever its size.' },
  { id: 'anywhere', name: 'Anywhere', note: 'Large classes get most', tip: 'Drawn from the whole map without looking at the classes. Best for one overall figure, but a rare class may get no point at all.' },
];

function RandomPoints() {
  const t = a.tested.value;
  const now = a.sample.value;
  if (now) return <Drawn />;
  if (!t) return <p class="note">Check points are drawn from the classes of a map, so make a map first. Until then, mark points and areas that you know, and use some of them to teach a map.</p>;
  const strata = a.strataNow.value;
  const plan = a.planNow.value;
  const total = plan.reduce((x, y) => x + y, 0);
  const all = strata.reduce((n, x) => n + x.size, 0);
  const margin = expectedMargin(strata.map((x) => x.size), plan);
  const k = t.classes.length;
  const pick = (n: number): (() => void) => () => (a.wantedPoints.value = Math.min(MOST_POINTS, n));
  return (
    <section class="stage">
      <Slider id="points" label={`${total.toLocaleString('en-GB')} points`} tip="How many places you will look at. You can stop at any time and still have a fair test, or add more later." min={20} max={MOST_POINTS} step={10} value={a.pointsNow.value} onInput={(v) => (a.wantedPoints.value = v)} low="Quick look" high="For publication" />
      <div class="choices three" role="radiogroup" aria-label="How the points are shared out">
        {HOW.map((h) => (
          <button type="button" key={h.id} role="radio" aria-checked={a.howDrawn.value === h.id} class={`choice ${a.howDrawn.value === h.id ? 'on' : ''}`} data-tip={h.tip} onClick={() => (a.howDrawn.value = h.id)}>
            <span class="choice-name">{h.name}</span>
            <span class="choice-note">{h.note}</span>
          </button>
        ))}
      </div>
      <table class="plan">
        <thead>
          <tr>
            <th scope="col">Drawn from</th>
            <th scope="col">Of the map</th>
            <th scope="col">Points</th>
          </tr>
        </thead>
        <tbody>
          {strata.map((x, i) => (
            <tr key={x.name}>
              <th scope="row">
                <i class="dot" style={{ background: x.color }} /> {x.name}
              </th>
              <td>{sayShare(x.size / (all || 1))}</td>
              <td>{plan[i]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="small muted">
        If the map is right about 85 times in 100, this many points will say so to within about ± {Math.max(1, Math.round(margin * 100))}.{t.taught.length ? ' No point falls beside an example that taught the map.' : ''}
      </p>
      <div class="prompts">
        <Prompt id="how-many" ask="How many points do I need?">
          <p>Enough for the rarest class that matters. Four times as many points halve the margin.</p>
          <Options
            items={[
              { label: `A first look: 20 for each class, ${Math.min(MOST_POINTS, 20 * k)} in all`, why: 'Shows which classes are badly mixed up. Too few to publish.', on: a.pointsNow.value === 20 * k, pick: pick(20 * k) },
              { label: `The rule of thumb: 50 for each class, ${Math.min(MOST_POINTS, 50 * k)} in all`, why: 'Used for decades, and enough for most purposes.', on: a.pointsNow.value === 50 * k, pick: pick(50 * k) },
              { label: `For publication: 100 for each class, ${Math.min(MOST_POINTS, 100 * k)} in all`, why: 'For maps with many classes, or when areas are to be estimated.', on: a.pointsNow.value === 100 * k, pick: pick(100 * k) },
            ]}
          />
          <Papers list={[{ id: 'congalton', on: 'the rule of 50 for each class' }, { id: 'olofsson', on: 'how to work out the number for your own map' }]} />
        </Prompt>
      </div>
    </section>
  );
}
const MOST_POINTS = 1000;

function Drawn() {
  const now = a.sample.value!;
  const done = a.answered.value;
  const total = now.points.length;
  const t = a.tested.value;
  return (
    <section class="stage">
      <div class="row between">
        <strong>
          {done} of {total} points answered
        </strong>
        <span class="small muted">drawn from “{now.map}”</span>
      </div>
      <div class="bar">
        <i style={{ width: `${(done / total) * 100}%` }} />
      </div>
      {t && t.labels !== now.labels && <p class="small muted">The map has changed since these points were drawn. They are still a fair test of the new one, because chance chose them.</p>}
      {done < total && done > 0 && <p class="small muted">You can stop at any point. They come in a random order, so those you have answered are a fair sample by themselves.</p>}
      <div class="row wrap">
        <Button id="more-points" tip="Draws 50 more in the same way. Together with the others they are still one random sample." disabled={total >= 5000} onClick={() => a.morePoints(50)}>
          <Icon name="plus" /> 50 more
        </Button>
        <Button kind="quiet" id="drop-sample" tip="Removes these points with their answers, so that you can draw others." onClick={() => (!done || window.confirm(`Remove the points and your ${many(done, 'answer')}?`)) && a.dropSample()}>
          Draw new ones
        </Button>
      </div>
    </section>
  );
}

/** One question at a time, while the map shows the place. */
export function Asking() {
  const now = a.sample.value;
  const at = now?.points.findIndex((p) => p.id === a.asking.value) ?? -1;
  const p = now?.points[at];
  const grid = now?.grid;
  // Afterwards the map goes back to where the user had it.
  useEffect(rememberView, []);
  useEffect(() => {
    if (!p || !grid) return;
    // Close enough for a pixel to be seen as a square.
    const metres = pixelSizeM(grid).x;
    flyToPoint(p.at, Math.min(20, Math.log2((156_543 * Math.cos((p.at[1] * Math.PI) / 180) * 12) / metres)));
  }, [p?.id]);
  if (!now || !p) return null;
  const list = a.classesNow.value;
  const [lng, lat] = p.at;
  return (
    <section class="asking">
      <div class="row between small">
        <strong id="asking-at">
          Point {at + 1} of {now.points.length}
        </strong>
        <span class="muted">{a.answered.value} answered</span>
      </div>
      <div class="bar">
        <i style={{ width: `${(a.answered.value / now.points.length) * 100}%` }} />
      </div>
      <h2>What is really in the white frame?</h2>
      <p class="small muted">{a.blind.value ? 'The map’s own answer is hidden, so that it cannot sway you. ' : ''}Try other band mixes, zoom out for context, or look at a sharper image.</p>
      <div class="answers">
        {list.map((c, i) => (
          <button type="button" key={c.id} class={p.answer === c.id ? 'on' : ''} aria-pressed={p.answer === c.id} data-tip={i < 9 ? `Says that it is ${c.name}, and goes on to the next point. The key ${i + 1} does the same.` : `Says that it is ${c.name}, and goes on to the next point.`} onClick={() => a.answer(c.id)}>
            <i class="dot" style={{ background: c.color }} />
            <span class="grow">{c.name}</span>
            {i < 9 && <kbd>{i + 1}</kbd>}
          </button>
        ))}
        <button type="button" id="cannot-tell" class={p.answer === 'unsure' ? 'on' : ''} aria-pressed={p.answer === 'unsure'} data-tip="Leaves this point out of the sums, and counts how often that happened. The key 0 does the same." onClick={() => a.answer('unsure')}>
          <i class="dot none" />
          <span class="grow">I cannot tell</span>
          <kbd>0</kbd>
        </button>
      </div>
      {s.hideLocation.value ? null : (
        <a class="small" href={`https://www.google.com/maps/@?api=1&map_action=map&center=${lat.toFixed(6)}%2C${lng.toFixed(6)}&zoom=18&basemap=satellite`} target="_blank" rel="noreferrer" data-tip="Opens this spot in Google Maps in a new tab. Google then sees which place you look at, so do not use it for a site that must stay secret. Its images may be years older or newer than yours.">
          Look at it in Google Maps
        </a>
      )}
      <div class="row between ends">
        <Button kind="quiet" id="ask-back" tip="Goes back to the point before, to look again or change your answer." disabled={at === 0} onClick={() => a.askStep(-1)}>
          Back
        </Button>
        <Button id="stop-asking" tip="Your answers are kept. You can carry on later, or go to the matrix now." onClick={a.stopMarking}>
          Stop for now
        </Button>
      </div>
    </section>
  );
}

// ---------- Points and areas by hand ----------

function ByHand({ mode }: { mode: 'known' | 'digitise' }) {
  const list = a.classesNow.value;
  const on = s.mapMode.value === mode ? a.active.value : null;
  const point = mode === 'known';
  if (!list.length) return <p class="note">Name your classes above first, such as Forest and Water.</p>;
  return (
    <section class="stage">
      <p>{point ? 'Choose a class, then click places on the map that you are sure of. Click a point again to remove it.' : 'Choose a class, then click the corners of an area that is all of that class. Double-click to finish.'}</p>
      <div class="answers">
        {list.map((c) => {
          const n = a.places.value.filter((p) => p.classId === c.id && (p.shape.type === 'Point') === point).length;
          return (
            <button type="button" key={c.id} class={on === c.id ? 'on' : ''} aria-pressed={on === c.id} data-tip={on === c.id ? 'You are marking this class now. Click to stop.' : point ? `Then click places that are ${c.name}.` : `Then click around an area of ${c.name}.`} onClick={() => (on === c.id ? a.stopMarking() : a.mark(mode, c.id))}>
              <i class="dot" style={{ background: c.color }} />
              <span class="grow">{c.name}</span>
              <span class="small muted">{n || ''}</span>
            </button>
          );
        })}
      </div>
      <div class="prompts">
        {point ? (
          <Prompt id="where-points" ask="Where should I put my points?">
            <ul class="plain">
              <li>
                <strong>Spread them over the whole image,</strong> and over every look a class has: dark and pale fields, sunny and shaded slopes.
              </li>
              <li>
                <strong>Keep them apart.</strong> Ten points in one field say little more than one.
              </li>
              <li>
                <strong>Take the difficult places too.</strong> A test with only the clear ones flatters the map.
              </li>
            </ul>
          </Prompt>
        ) : (
          <Prompt id="good-areas" ask="What makes a good area?">
            <ul class="plain">
              <li>
                <strong>All one class.</strong> Stay a pixel or two inside the edge, where two kinds of ground mix within one pixel.
              </li>
              <li>
                <strong>Many small ones rather than a few large ones.</strong> A thousand pixels of one field are a single place seen a thousand times. The margins in the matrix allow for that.
              </li>
            </ul>
            <Papers list={[{ id: 'stehmanFoody', on: 'why pixels of one area count for less' }]} />
          </Prompt>
        )}
      </div>
    </section>
  );
}

/** What has been marked, with ways to look at it and mend it. */
function Places() {
  const all = a.places.value;
  const by = new Map(a.classesNow.value.map((c) => [c.id, c]));
  if (!all.length) return null;
  const points = all.filter((p) => p.shape.type === 'Point').length;
  const areas = all.length - points;
  return (
    <More name="your-places" title={`Your ${listed([points ? many(points, 'point') : '', areas ? many(areas, 'area') : ''].filter(Boolean))}`} tip="Look at each place, change its class, or remove it.">
      <ul class="places">
        {[...all].reverse().slice(0, MOST_ROWS).map((p) => {
          const c = by.get(p.classId);
          return (
            <li key={p.id}>
              <i class={`dot ${p.role === 'train' ? 'hollow' : ''}`} style={{ background: p.role === 'train' ? undefined : c?.color, borderColor: p.role === 'train' ? c?.color : undefined }} />
              <button type="button" class="link" data-tip={`Go there on the map. It is ${p.role === 'train' ? 'for training' : 'for testing'}, and came from: ${p.from}.`} onClick={() => goSee(a.spotOf(p))}>
                {p.shape.type === 'Point' ? 'Point' : 'Area'}
              </button>
              <select class="slim" aria-label="Class of this place" data-tip="Change its class." value={p.classId} onChange={(e) => a.changePlaces(a.places.value.map((x) => (x.id === p.id ? { ...x, classId: Number(e.currentTarget.value) } : x)))}>
                {a.classesNow.value.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </select>
              <button type="button" class="gone" aria-label="Remove this place" data-tip="Remove this place." onClick={() => a.changePlaces(a.places.value.filter((x) => x.id !== p.id))}>
                ×
              </button>
            </li>
          );
        })}
      </ul>
      {all.length > MOST_ROWS && <p class="small muted">These are the newest {MOST_ROWS}.</p>}
      <div class="row wrap">
        {a.placeHistory.value.length > 0 && (
          <Button kind="quiet" id="undo-place" tip="Takes back your last change to these places. Ctrl+Z does the same while you mark." onClick={a.undoPlace}>
            Undo
          </Button>
        )}
        <Button kind="quiet" id="clear-places" tip="Removes all of them. Undo brings them back." onClick={() => a.changePlaces([])}>
          Remove all
        </Button>
      </div>
    </More>
  );
}
const MOST_ROWS = 100;

/** Downloads the sample points and areas, to open here again or in other programs. */
export function SaveSamples({ id }: { id: string }) {
  const list = a.samplesNow();
  if (!list.length) return null;
  const secret = s.hideLocation.value ? ' It holds exact positions, although you chose to hide the location in what you share.' : ' It holds exact positions.';
  const save = (text: string, kind: 'geojson' | 'kml'): void => {
    saveFile(`${fileStem('samples')}.${kind}`, new Blob([text], { type: kind === 'kml' ? 'application/vnd.google-earth.kml+xml' : 'application/geo+json' }));
    s.unsavedTruth.value = false;
  };
  return (
    <div class="save-samples">
      <span class="small">
        <strong>Download your {many(list.length, 'sample')}</strong> with {list.length === 1 ? 'its class' : 'their classes'}, to open here another day or in other programs.
      </span>
      <div class="row wrap">
        <Button id={`${id}-geojson`} tip={`GeoJSON, for QGIS and ArcGIS, and to open here again under “A file”.${secret}`} onClick={() => save(samplesGeoJson(list), 'geojson')}>
          <Icon name="download" /> GeoJSON
        </Button>
        <Button id={`${id}-kml`} tip={`KML, for Google Earth, and to open here again under “A file”.${secret}`} onClick={() => save(samplesKml(list, 'Findspot samples'), 'kml')}>
          <Icon name="download" /> KML
        </Button>
      </div>
    </div>
  );
}

// ---------- From a file ----------

function FromFile() {
  // Field boundaries were traced by a model, so they are no proof of what is there.
  const layers = s.ownLayers.value.filter((l) => !l.fields);
  const known = useRef(new Set(layers.map((l) => l.id)));
  const map = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // A file that was opened just now is the one to go on with.
    const fresh = layers.filter((l) => !known.current.has(l.id) && a.usableIn(l));
    known.current = new Set(layers.map((l) => l.id));
    if (!fresh.length) return;
    s.layersOpen.value = false;
    a.chooseFile(fresh.at(-1)!);
  }, [layers]);
  const list = layers.filter((l) => a.usableIn(l));
  const r = a.raster.value;
  return (
    <section class="stage">
      <div class="row between">
        <strong>Points or areas</strong>
        <AddFiles id="truth-file" kind="plain">
          <Icon name="file" /> Open a file
        </AddFiles>
      </div>
      {list.length > 0 && (
        <ul class="files">
          {list.map((l) => {
            const on = a.fileChoice.value?.layer === l.id;
            const used = a.places.value.filter((p) => p.from === l.name).length;
            return (
              <li key={l.id}>
                <button type="button" class={`choice ${on ? 'on' : ''}`} aria-expanded={on} data-tip={on ? 'Close this file.' : 'Choose which column holds the class, and what its values mean.'} onClick={() => (on ? (a.fileChoice.value = null) : a.chooseFile(l))}>
                  <span class="choice-name">{l.name}</span>
                  <span class="choice-note">{used ? `${many(used, 'place')} in use` : `${l.format}, ${sayContents(l.features)}`}</span>
                </button>
                {on && <Columns l={l} />}
              </li>
            );
          })}
        </ul>
      )}
      {!list.length && <p class="small muted">Survey points, fields or sites with a class for each, as {SAY_FORMATS}. Samples that you saved here open the same way.</p>}
      <div class="row between line">
        <strong>
          A map of classes <Hint tip="A raster with one number for each class, such as an official land cover map. Your map is compared with it pixel by pixel." />
        </strong>
        <Button id="open-truth-map" tip="Opens a GeoTIFF with one number for each class. It stays on your computer." disabled={s.busy.value !== null} onClick={() => map.current?.click()}>
          <Icon name="file" /> Open a GeoTIFF
        </Button>
        <input
          ref={map}
          id="truth-map"
          type="file"
          accept=".tif,.tiff"
          hidden
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (file) void a.openRasterTruth(file);
          }}
        />
      </div>
      {r && <Codes r={r} />}
      <Trouble />
    </section>
  );
}

/** Problems with a file show here as well as in the panel, because this is where the user is looking. */
function Trouble() {
  const p = s.problem.value;
  if (!p) return null;
  return (
    <div class="note" role="alert">
      <p>{p.message}</p>
      <Button kind="quiet" tip="Hide this message." onClick={() => (s.problem.value = null)}>
        Close
      </Button>
    </div>
  );
}

/** A menu of the classes, with a new one and none at all. */
function ClassMenu({ label, value, fresh, onPick }: { label: string; value: number | 'new' | null; fresh: string | null; onPick: (to: number | 'new' | null) => void }) {
  return (
    <select
      class="slim"
      aria-label={label}
      data-tip="Which class on the ground this stands for."
      value={value ?? 'none'}
      onChange={(e) => {
        const v = e.currentTarget.value;
        onPick(v === 'none' ? null : v === 'new' ? 'new' : Number(v));
      }}
    >
      {a.classesNow.value.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
      {fresh && <option value="new">New class “{fresh}”</option>}
      <option value="none">Leave out</option>
    </select>
  );
}

function Columns({ l }: { l: s.OwnLayer }) {
  const choice = a.fileChoice.value!;
  const columns = a.columnsIn(l);
  const values = choice.column === null ? null : a.valuesIn(l, choice.column);
  const set = (v: string, to: number | 'new' | null): void => void (a.fileChoice.value = { ...choice, classOf: { ...choice.classOf, [v]: to } });
  const n = values ? [...values].reduce((sum, [v, k]) => sum + (choice.classOf[v] === null ? 0 : k), 0) : choice.classOf[''] === null ? 0 : a.usableIn(l);
  return (
    <div class="columns">
      <label class="row between small" for="class-column">
        Column with the class
        <select id="class-column" class="slim" data-tip="Which column of the table says what is at each place." value={choice.column ?? ''} onChange={(e) => a.chooseColumn(l, e.currentTarget.value || null)}>
          {columns.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
          <option value="">None, it is all one class</option>
        </select>
      </label>
      <ul class="meanings">
        {(values ? [...values] : [['', a.usableIn(l)] as [string, number]]).map(([v, k]) => (
          <li key={v}>
            <span>
              {v || 'Everything'} <span class="muted">({k})</span>
            </span>
            <span aria-hidden="true">is</span>
            <ClassMenu label={`Class of ${v || 'everything'}`} value={choice.classOf[v]} fresh={sameClass(a.classesNow.value, v || l.name)?.name.toLowerCase() === (v || l.name).toLowerCase() ? null : v || l.name} onPick={(to) => set(v, to)} />
          </li>
        ))}
      </ul>
      {l.notes.map((x) => (
        <p key={x} class="small muted">
          {x}
        </p>
      ))}
      <Button kind="main" id="take-file" tip="Lays them on the map in the colours of their classes. The next part splits them into training and testing." disabled={!n} onClick={a.takeFile}>
        Use {many(n, 'place')} as ground truth
      </Button>
    </div>
  );
}

function Codes({ r }: { r: a.TruthRaster }) {
  const open = r.codes.some((c) => r.classOf[c.code] === null);
  return (
    <div class="columns">
      <div class="row between">
        <span>{r.name}</span>
        <button type="button" class="gone" aria-label={`Remove ${r.name}`} data-tip="Stop using this map. Your file is not touched." onClick={() => (a.raster.value = null)}>
          ×
        </button>
      </div>
      {!a.rasterFits.value && a.tested.value ? (
        <Button id="read-again" tip="This file was read for another image, or for a map with other pixels." disabled={s.busy.value !== null} onClick={() => void a.readRasterAgain()}>
          Read it for this map
        </Button>
      ) : null}
      <p class="small muted">Say what each number stands for. {open ? 'Numbers that are left out do not count.' : ''}</p>
      <ul class="meanings">
        {r.codes.map((c) => (
          <li key={c.code}>
            <span>
              {c.code}
              {c.name ? `, ${c.name}` : ''} <span class="muted">({sayShare(c.share)})</span>
            </span>
            <span aria-hidden="true">is</span>
            <ClassMenu label={`Class of ${c.name ?? c.code}`} value={r.classOf[c.code]} fresh={sameClass(a.classesNow.value, c.name ?? `Class ${c.code}`) ? null : (c.name ?? `Class ${c.code}`)} onPick={(to) => a.matchCode(c.code, to)} />
          </li>
        ))}
      </ul>
      {r.notes.map((n) => (
        <p key={n} class="small muted">
          {n}
        </p>
      ))}
    </div>
  );
}

// ---------- Training and testing ----------

export function SplitPart() {
  const all = a.places.value;
  const train = all.filter((p) => p.role === 'train');

  const inTeach = s.examples.value.length;
  const list = a.classesNow.value.filter((c) => all.some((p) => p.classId === c.id));
  const r = a.raster.value;
  const share = a.trainShare.value;
  return (
    <>
      <h2>Which places teach, and which test?</h2>
      <p>A map must not be tested at the places it learned from, because there it knows the answer. Some of your places teach a map, and the others are held back for the test.</p>
      {!all.length && !inTeach && (
        <p class="note">
          {a.sample.value ? 'Random check points only ever test, so there is nothing to split. Go on to the matrix.' : 'You have not marked any places yet. Go back to the ground truth and click points, draw areas or open a file.'}
        </p>
      )}
      {all.length > 0 && (
        <section class="stage">
          <Slider id="train-share" label={`${Math.round(share * 100)}% teach, ${100 - Math.round(share * 100)}% test`} tip="The split is made separately for each class. Neighbours always go to the same side." min={0} max={0.9} step={0.05} value={share} onInput={(v) => (a.trainShare.value = v)} low="All test" high="Most teach" />
          <Button id="split-places" tip="Splits your places at random. Press again for another split." onClick={a.split}>
            {train.length ? 'Split them again' : 'Split them'}
          </Button>
          <table class="plan">
            <thead>
              <tr>
                <th scope="col">Class</th>
                <th scope="col">Training</th>
                <th scope="col">Testing</th>
              </tr>
            </thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id}>
                  <th scope="row">
                    <i class="dot" style={{ background: c.color }} /> {c.name}
                  </th>
                  <td>{train.filter((p) => p.classId === c.id).length}</td>
                  <td>{all.filter((p) => p.classId === c.id && p.role === 'test').length}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p class="small muted">On the map, training places are hollow and testing places are filled. New places start as testing.</p>
          {train.length > 0 && (
            <Button id="to-teach" tip="Copies the training places into Teach as its examples, and opens it. An area gives up to 20 examples, spread over it at random. Nothing runs until you press the button there." onClick={a.giveToTeach}>
              Teach a map with the {many(train.length, 'training place')}
            </Button>
          )}
          <Trouble />
        </section>
      )}
      {inTeach > 0 && (
        <section class="stage">
          <strong>Teach has {many(inTeach, 'example')}</strong>
          <p class="small muted">Findspot can hold {100 - Math.round(share * 100)}% of them back for a test. They leave Teach and join your testing places. Then run Teach again, so that it forgets them.</p>
          <Button id="hold-back" tip="Takes some of Teach’s examples away from it, so that they can test the map. Undo in Teach brings them back." onClick={a.holdBack}>
            Hold some back for the test
          </Button>
        </section>
      )}
      {r && a.rasterFits.value && Object.values(r.classOf).some((v) => v !== null) && (
        <section class="stage">
          <strong>Training points from “{r.name}”</strong>
          <p class="small muted">Findspot can draw points from your ground truth map to teach a map with. It stays away from the edges between classes.</p>
          <Button id="raster-points" tip="Draws up to 50 points for each class at random. Pixels beside them are left out of the comparison later." onClick={() => a.pointsFromRaster(50)}>
            Draw 50 for each class
          </Button>
        </section>
      )}
      <div class="prompts">
        <Prompt id="what-share" ask="How should I split them?">
          <p>Both sides need enough. A map taught by five places is poor, and a test with five places says nothing.</p>
          <Options
            items={[
              { label: 'Half and half', why: 'A good start when you have a hundred places or more.', on: share === 0.5, pick: () => (a.trainShare.value = 0.5) },
              { label: '70% teach, 30% test', why: 'When places are scarce and the map needs them more.', on: share === 0.7, pick: () => (a.trainShare.value = 0.7) },
              { label: 'All test', why: 'When the map is finished, or was made without examples, as in Group.', on: share === 0, pick: () => (a.trainShare.value = 0) },
            ]}
          />
          <p>Best of all is to teach with everything you have, and to test with random check points.</p>
        </Prompt>
        <Prompt id="why-neighbours" ask="Why do neighbours stay together?">
          <p>Ground a few pixels apart looks much the same. If one of two neighbours teaches and the other tests, the map has practically seen the answer. In one study this raised the score by 8 to 14 points for no real gain. Findspot keeps places closer than ten pixels on the same side, and an area is never cut in two.</p>
          <Papers list={[{ id: 'karasiak', on: 'how much neighbours flatter a map' }]} />
        </Prompt>
      </div>
      <Next to="matrix" label="Next: the matrix" tip="Compare the map with your testing places." />
    </>
  );
}
