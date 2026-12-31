import { batch } from '@preact/signals';
import { Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { BLENDINGS, BLEND_GROUPS, blending, type BlendMode } from '../core/blend';
import { LIGHTS, MOST_LIFT, type Light } from '../core/hillshade';
import { LEAST_STEEP, MOST_STEEP, SLOPE_COLOURS, type SlopeColours } from '../core/slope';
import { LEAST_TALL, LEAST_TALLEST, MOST_TALLEST, TREE_COLOURS, type TreeColours } from '../core/trees';
import { RAMP_IDS, RAMPS, stopsFor, type RampId } from '../core/ramps';
import { layerStops, SPOTLIGHT } from '../core/render';
import { sayPixel, sayWhen } from '../core/describe';
import { gridBox, pixelSizeM } from '../core/geo';
import { mapPixel } from '../core/resample';
import { isLayer, type View } from '../core/views';
import { bringBack, copyLayer, copyPicture, hiddenBy, isFull, isOn, isTrial, keepLayer, layerName, letShow, moveLayer, openLayer, pictureAlone, putBack, RELIEF_NAMES, removeLayer, showAlone, showPicture, toggleLayer, waiting } from '../layers';
import { forgetWhatStayed, goBackToResults, leftBehind } from '../goBack';
import { sayPixels } from '../pixels';
import { fieldsLayer } from '../fields';
import { citeTrees, TREES_CREDIT } from '../sources/trees';
import { readTrees, tallestOf, treesFound, treesNow } from '../trees';
import { liftOf, readRelief, reliefNow, steepestOf, turnRelief } from '../relief';
import * as s from '../state';
import { AddLayer, FULL, viewShelves } from './AddLayer';
import { layersShown, listable } from './dock';
import { ReadFields } from './Fields';
import { LayerPixels, ToWholeImage, WhyPixels } from './LayerPixels';
import { flyTo } from './MapView';
import { METHODS } from './methods';
import { AddFiles, OwnLayers } from './OwnLayers';
import { Papers } from './Papers';
import { Button, Hint, Icon, More, Named, Options, Prompt, type Option } from './parts';

const late = (): boolean => s.step.value === 'analyse' || s.step.value === 'save';

/** Every layer but the one that the user is only trying out. */
export const listed = (): s.Layer[] => s.layers.value.filter((l) => !isTrial(l));

/** Results wait for the steps that are about them. Their rows stand in the list on every step, so that nothing the user kept seems to be gone. */
const waits = (l: s.Layer): boolean => s.isResult(l) && !late();
const goTo = (id: number): void =>
  batch(() => {
    s.step.value = 'analyse';
    openLayer(id);
  });

/** A click on a name also brings the map to it. Every layer covers the open image. The eyes leave the map where it is, for comparing one place. */
const goThere = (show: () => void, id: number | null = null): void => {
  show();
  if (id !== null) s.layerLook.value = id;
  flyTo(gridBox(s.scene.value!.grid));
};

/** The user's own points, lines and areas, and under them everything that lies over the picture, the topmost first. */
export function Layers() {
  const list = listed();
  const results = list.filter(s.isResult);
  const own = s.ownLayers.value.length > 0;
  const box = useRef<HTMLOListElement>(null);
  const [held, setHeld] = useState<number | null>(null);
  const holding = useRef<(() => void) | null>(null);
  useEffect(() => () => holding.current?.(), []);
  if (!listable.value) return null;
  if (!layersShown.value) return <Folded n={list.length + s.ownLayers.value.length} />;

  /** The row follows the pointer from place to place. The page listens, because moving a row takes the pointer away from it. */
  const grab = (e: PointerEvent, id: number): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    setHeld(id);
    const move = (m: PointerEvent): void => {
      const rows = [...(box.current?.querySelectorAll(':scope > li:not(.was)') ?? [])].map((r) => r.getBoundingClientRect());
      const from = listed().findIndex((l) => l.id === id);
      const over = rows.findIndex((r) => m.clientY < r.bottom);
      const to = m.clientY < rows[0].top ? 0 : over < 0 ? rows.length - 1 : over;
      // Rows differ in height, so a row only trades places once the pointer is past the middle of the other one.
      const middle = rows[to].top + rows[to].height / 2;
      if ((to > from && m.clientY > middle) || (to < from && m.clientY < middle)) moveLayer(id, to, listed());
    };
    const drop = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', drop);
      holding.current = null;
      setHeld(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', drop);
    holding.current = drop;
  };
  const full = isFull();
  const trial = late() ? s.results.value.find((l) => l.trial) : undefined;
  const elsewhere = late() ? 0 : results.length;
  const was = s.removed.value;
  /** How many of the rows stand above the place of the one that was taken off. */
  const gap = was ? s.layers.value.slice(0, was.at).filter((l) => !isTrial(l)).length : -1;
  const away = waiting().filter((l) => late() || !s.isResult(l)).length;
  return (
    <section class="layers-window" aria-label="Layers">
      <header class="row between">
        <h2>
          Layers <Hint tip="What lies over the picture, from the top down. Click a name to go to that one and see it by itself, and a result with its settings too. The eyes put layers on the map and take them off, and leave the map where it is." />
        </h2>
        <Button kind="quiet" id="close-layers" tip="Folds this list up, and gives its room to the map. Click “Layers” in the same place to open it again." onClick={() => (s.layersOpen.value = false)}>
          Hide
        </Button>
      </header>
      <AddLayer />
      <LeftBehind />
      {own && <OwnLayers />}
      {s.ownLayers.value.some((l) => !l.fields) && (
        <AddFiles id="more-files" kind="quiet">
          <Icon name="plus" /> Add another file
        </AddFiles>
      )}
      {trial && <Trial l={trial} full={full} />}
      {(list.length > 0 || was) && <ol ref={box} class={`stack ${held === null ? '' : 'moving'}`}>
        {list.map((l, i) => (
          <Fragment key={l.id}>
            {i === gap && <Removed />}
            <Row l={l} i={i} last={i === list.length - 1} held={held === l.id} onGrab={(e) => grab(e, l.id)} />
          </Fragment>
        ))}
        {gap === list.length && <Removed />}
      </ol>}
      {s.view.value && (
        <div class="layer-base small">
          <button type="button" id="picture-alone" class="layer-name" data-tip="The image you opened, below everything else, in the view that Look gives it. Click to go to it and see it without the layers that hide it." onClick={() => goThere(showPicture)}>
            <i class="chip picture-chip" />
            <span>
              <strong>The open image</strong>
              <span class="small">{s.view.value.name}</span>
            </span>
          </button>
          <button type="button" id="copy-picture" aria-label="Copy the picture" aria-disabled={full || undefined} data-tip={full ? FULL : 'Lay a copy of the picture over it. The copy keeps its view, contrast and brightness, so you can change the picture below and blend the two.'} onClick={copyPicture}>
            <Icon name="copy" />
          </button>
          <p class="small">
            {sayPixel(mapPixel(s.scene.value!.grid).x)} pixels.{' '}
            <ToWholeImage id="resample-image" tip="Goes to Look, where you give the whole image larger or smaller pixels, and every analysis after that. To change a single layer, use “Pixels” under its name.">
              Resample the image
            </ToWholeImage>
          </p>
        </div>
      )}
      {away > 0 && (
        <p class="small">
          You are looking at {pictureAlone() ? 'the picture' : 'one'} by itself.{' '}
          <button type="button" id="bring-back" class="link" data-tip="Shows what was on the map before you clicked a name, together with this one." onClick={bringBack}>
            Put the other{away > 1 ? 's' : ''} back
          </button>
        </p>
      )}
      {elsewhere > 0 && (
        <p class="small">
          {elsewhere === 1 ? 'Your result shows' : 'Your results show'} in{' '}
          <button type="button" id="to-results" class="link" data-tip="Goes to Analyse, where the results are on the map again." onClick={() => (s.step.value = 'analyse')}>
            Analyse
          </button>
          , and a click on {elsewhere === 1 ? 'its' : 'a'} name takes you there.
        </p>
      )}
      {s.madeRoom.value.length > 0 && <p class="note small">Layers was full, so {s.madeRoom.value.map((x) => `“${x}”`).join(' and ')} had to go. Run it again to get it back.</p>}
      {!list.length && !trial && !fieldsLayer.value && <p class="small muted">Nothing lies over the picture yet. Add a layer here, or press “Keep in Layers” on a view or a result that you want to see again.</p>}
      {list.length > elsewhere && !away && <p class="small muted">Click a name to go to it and see it by itself, with its settings. Open more than one eye to lay them over each other.</p>}
      {results.length > 1 && !elsewhere && <WhatOnTop />}
      {list.length > elsewhere && <HowToBlend list={list} />}
      <WhyPixels list={list} />
      {reliefNow() && list.some((l) => l.kind === 'relief' && l.shows === 'hillshade') && <ReadHillshade />}
      {reliefNow() && list.some((l) => l.kind === 'relief' && l.shows === 'slope') && <ReadSlope />}
      {list.some((l) => l.kind === 'trees') && <ReadTrees />}
      <ReadFields />
    </section>
  );
}

/** Stands where a layer was, so that taking it off by mistake costs one click. */
function Removed() {
  const was = s.removed.value!;
  return (
    <li class="was" role="status">
      <span>Removed “{layerName(was.layer)}”</span>
      <button type="button" id="put-back" class="link" data-tip="Puts it back where it was, with its settings." onClick={putBack}>
        Put it back
      </button>
    </li>
  );
}

/** Says where the results went when another picture was opened, and leads back to them. */
export function LeftBehind() {
  const was = leftBehind.value;
  if (!was) return null;
  const { lost } = was;
  const when = was.scene!.date ? sayWhen(was.scene!) : was.scene!.title;
  return (
    <div class="note small left-behind" role="status">
      <p>
        {lost === 1 ? 'One layer was' : `${lost} layers were`} made from {when}, and stayed with that image.
      </p>
      <div class="row">
        <Button id="back-to-results" tip="Opens that image again as you left it, with everything that was in Layers. What you have now is kept in the same way." disabled={s.busy.value !== null} onClick={goBackToResults}>
          Go back to {lost === 1 ? 'it' : 'them'}
        </Button>
        <Button kind="quiet" id="let-go" tip="Hides this and frees the memory. The layers of that image are then gone." onClick={forgetWhatStayed}>
          Forget {lost === 1 ? 'it' : 'them'}
        </Button>
      </div>
    </div>
  );
}

/** What is left of the list while it is hidden, in the same corner. */
function Folded({ n }: { n: number }) {
  return (
    <button type="button" id="layers" class="btn layers-folded" data-tip="Lists what you kept and everything else that lies over the picture. Look at one again, add another, blend them together, or put them in another order." onClick={() => (s.layersOpen.value = true)}>
      <Icon name="layers" /> Layers {n > 0 && <span class="count">{n}</span>}
    </button>
  );
}

/** What Highlight is showing, until the user keeps it or tries something else. */
function Trial({ l, full }: { l: s.ResultLayer; full: boolean }) {
  const on = isOn(l);
  const name = layerName(l);
  return (
    <div class={`trial ${on ? '' : 'off'}`}>
      <button type="button" class="eye" aria-pressed={on} aria-label={`Show ${name}`} data-tip={on ? 'On the map. Click to take it off.' : 'Not on the map. Click to put it there, over or under the others.'} onClick={() => toggleLayer(l.id)}>
        <Icon name={on ? 'eye' : 'closed'} />
      </button>
      <button type="button" class="layer-name" data-tip="Go to this result. The next thing you try in Highlight takes its place, unless you keep it." onClick={() => goThere(() => openLayer(l.id))}>
        <i class="chip" style={{ background: chip(l) }} />
        <span>
          <strong>{name}</strong>
          <span class="small muted">Not kept yet</span>
        </span>
      </button>
      <button type="button" class="btn small keep-it" aria-label={`Keep ${name} in Layers`} aria-disabled={full || undefined} data-tip={full ? FULL : 'Keeps it in this list as it looks now, whatever you try next.'} onClick={() => keepLayer(l.id)}>
        Keep
      </button>
    </div>
  );
}

function Row({ l, i, last, held, onGrab }: { l: s.Layer; i: number; last: boolean; held: boolean; onGrab: (e: PointerEvent) => void }) {
  const on = isOn(l);
  const name = layerName(l);
  const active = s.layerId.value === l.id;
  const kind = s.isResult(l) ? METHODS[l.result.method].name : l.kind === 'picture' ? kindOf(l.view) : l.kind === 'trees' ? treesText() : reliefText();
  const move = (to: number): void => moveLayer(l.id, to, listed());
  const hidden = hiddenBy(l);
  const about = [kind !== name && kind, sayPixels(l)].filter(Boolean).join(' · ');
  const label = (
    <>
      <i class="chip" style={{ background: chip(l) }} />
      <span>
        <strong>{name}</strong>
        {about && <span class="small muted">{about}</span>}
      </span>
    </>
  );
  const full = isFull();
  // An archive that did not answer says so whether or not the settings are open.
  const failed = (l.kind === 'relief' && s.reliefWait.value && 'failed' in s.reliefWait.value) || (l.kind === 'trees' && s.treesWait.value && 'failed' in s.treesWait.value);
  const open = on && (s.layerLook.value === l.id || Boolean(failed));
  return (
    <li class={`${active ? 'active' : ''} ${on ? '' : 'off'} ${held ? 'held' : ''}`}>
      <button
        type="button"
        class="grip"
        aria-label={`Move ${name}`}
        data-tip="Drag up or down to change the order. The up and down arrow keys do the same."
        onPointerDown={onGrab}
        onKeyDown={(e) => {
          const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
          if (!by) return;
          e.preventDefault();
          const grip = e.currentTarget;
          move(i + by);
          // Moving the row in the page takes the focus away from it.
          requestAnimationFrame(() => grip.focus());
        }}
      >
        <Icon name="grip" />
      </button>
      <button type="button" class="eye" aria-pressed={on} aria-label={`Show ${name}`} data-tip={on ? 'On the map. Click to take it off.' : waits(l) ? 'Results show in Analyse. Click to see it there.' : 'Not on the map. Click to put it there, over or under the others.'} onClick={() => (waits(l) ? goTo(l.id) : toggleLayer(l.id))}>
        <Icon name={on ? 'eye' : 'closed'} />
      </button>
      <button
        type="button"
        class="layer-name"
        aria-current={active || undefined}
        data-tip={waits(l) ? 'See it in Analyse, with its key, numbers and settings.' : s.isResult(l) ? 'Go to it and see it by itself, with its key, numbers and settings on the left.' : l.kind === 'relief' && reliefNow() ? `Go to it and see it over the picture alone. ${DETAIL[s.relief.value!.detail]}` : l.kind === 'trees' ? 'Go to it and see it over the picture alone.' : 'Go to it and see it by itself.'}
        onClick={() => goThere(() => (waits(l) ? goTo(l.id) : s.isResult(l) ? openLayer(l.id) : showAlone(l.id)), l.id)}
      >
        {label}
      </button>
      <button
        type="button"
        class="open-look"
        aria-label={`Look of ${name}`}
        aria-expanded={open}
        data-tip={open ? 'Close these settings.' : 'Change how it looks: how strongly it covers or blends with what lies below, its colours and its pixels.'}
        onClick={() => {
          s.layerLook.value = open ? null : l.id;
          // Settings for something out of sight would seem to do nothing.
          if (!open && !on && !waits(l)) toggleLayer(l.id);
        }}
      >
        <Icon name={open ? 'up' : 'down'} />
      </button>
      <button type="button" class="copy" aria-label={`Copy ${name}`} aria-disabled={full || undefined} data-tip={full ? FULL : 'Make a copy, right above this one. You can then change the look of each by itself.'} onClick={() => copyLayer(l.id)}>
        <Icon name="copy" />
      </button>
      <span class="order">
        <button type="button" aria-label={`Move ${name} up`} aria-disabled={i === 0 || undefined} data-tip={i === 0 ? 'It is at the top already.' : 'Move it up, over the one above.'} onClick={() => move(i - 1)}>
          <Icon name="up" />
        </button>
        <button type="button" aria-label={`Move ${name} down`} aria-disabled={last || undefined} data-tip={last ? 'It is at the bottom already.' : 'Move it down, under the one below.'} onClick={() => move(i + 1)}>
          <Icon name="down" />
        </button>
      </span>
      <button
        type="button"
        class="gone"
        aria-label={`Remove ${name}`}
        data-tip={s.isResult(l) && l.result.method === 'outline' ? 'Take this result off the list. Your outlines are kept, and Outline brings them back.' : 'Take it off the list. You can put it back from the same place.'}
        onClick={() => removeLayer(l.id)}
      >
        ×
      </button>
      {hidden.length > 0 && (
        <p class="hidden-by small">
          Hidden by {hidden.length > 1 ? `${hidden.length} layers above it` : `“${layerName(hidden[0])}”`}.{' '}
          <button type="button" class="link" data-tip={`Fades ${hidden.length > 1 ? 'them' : 'it'} to half strength, so that you see both at once.`} onClick={() => letShow(l)}>
            Let it show through
          </button>
        </p>
      )}
      {open && (
        <div class="look">
          <Named is="Blend">
            <Blend l={l} name={name} />
          </Named>
          <Named is="Strength">
            <input type="range" class="layer-fade" aria-label={`Strength of ${name}`} data-tip="How strongly it covers or blends with what lies below. Slide left to let that show through." min={0} max={1} step={0.05} value={l.opacity} onInput={(e) => s.changeLayer(l.id, { opacity: Number(e.currentTarget.value) })} />
          </Named>
          {l.kind === 'relief' && <ReliefLook l={l} name={name} />}
          {l.kind === 'trees' && <TreesLook l={l} name={name} />}
          {l.kind === 'picture' && (
            <Named is="Shows" wide={!isLayer(l.view)}>
              <OtherView l={l} name={name} />
            </Named>
          )}
          {l.kind === 'picture' && isLayer(l.view) && (
            <Named is="Colours">
              <BandColours l={l} name={name} />
            </Named>
          )}
          <LayerPixels l={l} name={name} />
          {l.kind === 'trees' && <TreesSource />}
        </div>
      )}
    </li>
  );
}

function Blend({ l, name }: { l: s.Layer; name: string }) {
  return (
    <select class="slim blend" aria-label={`How ${name} blends`} data-tip={`How its colours join those below. ${blending(l.blend).name}: ${blending(l.blend).does}`} value={l.blend} onChange={(e) => s.changeLayer(l.id, { blend: e.currentTarget.value as BlendMode })}>
      {BLEND_GROUPS.map((g) => (
        <optgroup key={g.id} label={g.title}>
          {BLENDINGS.filter((b) => b.group === g.id).map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

const metres = (m: number): string => (m < 9.5 ? `${Number(m.toFixed(1))} m` : `${Math.round(m)} m`);

/** What the heights are and how close together, or why they are not there yet. */
function reliefText(): string {
  const wait = s.reliefWait.value;
  if (wait) return 'progress' in wait ? `Reading heights, ${Math.round(wait.progress * 100)}%` : 'No heights yet';
  const r = s.relief.value;
  if (!r || !reliefNow()) return '';
  return { national: `Survey heights, every ${metres(r.spacing)}`, satellite: 'Satellite heights, every 30 m', enough: `Heights every ${metres(r.spacing)}` }[r.detail];
}

const DETAIL = {
  national: 'Heights that a country has published, often from laser scans that reach the ground between trees. Banks and ditches can show.',
  satellite: 'Nothing finer is published for this place, so these are satellite heights (Copernicus DEM). They show hills, valleys and large banks, but not small earthworks, and treetops count as ground.',
  enough: 'Heights about as far apart as the pixels of your image. If you open it with smaller pixels, or a part of it, finer heights are used where a country has published them.',
};

/** The slider moves in equal steps of "how many times", because twice as steep looks like one step anywhere. */
const toSlide = (lift: number): number => Math.log(lift) / Math.log(MOST_LIFT);
const fromSlide = (v: number): number => {
  const lift = MOST_LIFT ** v;
  return lift < 3 ? Math.round(lift * 4) / 4 : lift < 10 ? Math.round(lift * 2) / 2 : Math.round(lift);
};

/** What a layer of relief shows, and the settings of that. */
function ReliefLook({ l, name }: { l: s.ReliefLayer; name: string }) {
  const wait = s.reliefWait.value;
  if (wait && 'failed' in wait) {
    return (
      <p class="small" role="alert">
        {wait.failed}{' '}
        <button type="button" class="link" data-tip="Asks the archive of heights once more." onClick={() => void readRelief()}>
          Try again
        </button>
      </p>
    );
  }
  if (!reliefNow()) return null;
  return (
    <>
      {s.relief.value!.detail !== 'national' && <p class="small muted treetops">Treetops count as ground here, so {l.shows === 'slope' ? 'the edge of a wood looks steep' : 'a wood looks like a raised step'}.</p>}
      <Named is="Shows">
        <select class="slim shows" aria-label={`What ${name} shows`} data-tip="Light and shade, or how steep the ground is. Both come from the same heights, so you can go back and forth." value={l.shows} onChange={(e) => turnRelief(l, e.currentTarget.value as s.ReliefLayer['shows'])}>
          {(['hillshade', 'slope'] as const).map((id) => (
            <option key={id} value={id}>
              {RELIEF_NAMES[id]}
            </option>
          ))}
        </select>
      </Named>
      {l.shows === 'slope' ? <Steepness l={l} name={name} /> : <Shading l={l} name={name} />}
    </>
  );
}

function Shading({ l, name }: { l: s.ReliefLayer; name: string }) {
  const lift = liftOf(l);
  return (
    <>
      <Named is="Light from">
        <select class="slim light" aria-label={`Light on ${name}`} data-tip="Where the light comes from. A bank that runs towards the light hardly shows, so try another side, or make a copy and light that one from elsewhere." value={String(l.light)} onChange={(e) => s.changeLayer(l.id, { light: e.currentTarget.value === 'several' ? 'several' : (Number(e.currentTarget.value) as Light) })}>
          {LIGHTS.map((x) => (
            <option key={x.name} value={String(x.light)}>
              {x.name}
            </option>
          ))}
        </select>
      </Named>
      <label class="lift small">
        <span>
          Heights × {lift}
          {l.lift === null && <span class="muted"> (suggested)</span>}
        </span>
        <input type="range" aria-label={`Heights of ${name}`} data-tip="Makes the ground look steeper than it is. Flat land needs a lot of it, and mountains need none. Double-click to go back to what Findspot suggests." min={0} max={1} step={0.01} value={toSlide(lift)} onInput={(e) => s.changeLayer(l.id, { lift: fromSlide(Number(e.currentTarget.value)) })} onDblClick={() => s.changeLayer(l.id, { lift: null })} />
      </label>
    </>
  );
}

/** The slider moves in equal steps of "how many times", because a plain needs finer steps than a mountain. */
const steepToSlide = (degrees: number): number => Math.log(degrees / LEAST_STEEP) / Math.log(MOST_STEEP / LEAST_STEEP);
const slideToSteep = (v: number): number => {
  const degrees = LEAST_STEEP * (MOST_STEEP / LEAST_STEEP) ** v;
  return degrees < 10 ? Math.round(degrees * 2) / 2 : Math.round(degrees);
};

function Steepness({ l, name }: { l: s.ReliefLayer; name: string }) {
  const steepest = steepestOf(l);
  return (
    <>
      <Named is="Colours">
        <select class="slim slope-colours" aria-label={`Colours of ${name}`} data-tip="Level ground is white in both. Multiply then leaves the picture as it is there, and darkens it where the ground is steep." value={l.colours} onChange={(e) => s.changeLayer(l.id, { colours: e.currentTarget.value as SlopeColours })}>
          {(Object.keys(SLOPE_COLOURS) as SlopeColours[]).map((id) => (
            <option key={id} value={id}>
              {SLOPE_COLOURS[id].name}
            </option>
          ))}
        </select>
      </Named>
      <p class="slope-key">
        0° <i style={{ background: `linear-gradient(90deg, ${SLOPE_COLOURS[l.colours].stops.join(', ')})` }} /> {steepest}° or steeper
      </p>
      <label class="lift steepest small">
        <span>Darkest from</span>
        <input type="range" aria-label={`Darkest steepness of ${name}`} data-tip="How steep the ground must be for the darkest colour. Slide left to bring out low banks on flat land, and right for mountains. Double-click to go back to what Findspot suggests." min={0} max={1} step={0.01} value={steepToSlide(steepest)} onInput={(e) => s.changeLayer(l.id, { steepest: slideToSteep(Number(e.currentTarget.value)) })} onDblClick={() => s.changeLayer(l.id, { steepest: null })} />
        <span class="muted">{l.steepest === null && 'suggested'}</span>
      </label>
    </>
  );
}

/** What the heights of the trees are, or why they are not there yet. */
function treesText(): string {
  const wait = s.treesWait.value;
  if (wait) return 'progress' in wait ? `Reading tree heights, ${Math.round(wait.progress * 100)}%` : 'No tree heights yet';
  const c = treesNow();
  if (!c) return '';
  return treesFound.value === 'no data' ? 'No data here' : treesFound.value === 'none' ? 'Nothing tall here, or no data' : `Estimates, every ${metres(Math.max(1.2, pixelSizeM(c.grid).x)).replace(' ', '\u00a0')}`;
}

/** The slider moves in equal steps of "how many times", because low scrub needs finer steps than a rainforest. */
const tallToSlide = (m: number): number => Math.log(m / LEAST_TALLEST) / Math.log(MOST_TALLEST / LEAST_TALLEST);
const slideToTall = (v: number): number => Math.round(LEAST_TALLEST * (MOST_TALLEST / LEAST_TALLEST) ** v);

function TreesLook({ l, name }: { l: s.TreesLayer; name: string }) {
  const wait = s.treesWait.value;
  if (wait && 'failed' in wait) {
    return (
      <p class="small" role="alert">
        {wait.failed}{' '}
        <button type="button" class="link" data-tip="Asks the archive of tree heights once more." onClick={() => void readTrees()}>
          Try again
        </button>
      </p>
    );
  }
  if (!treesNow() || treesFound.value !== 'trees') return null;
  const tallest = tallestOf(l);
  return (
    <>
      <p class="small muted treetops">Ground without colour has no trees, or no data.</p>
      <Named is="Colours">
        <select class="slim tree-colours" aria-label={`Colours of ${name}`} data-tip="Greens look like trees. Yellow to purple stands out better over dark forest." value={l.colours} onChange={(e) => s.changeLayer(l.id, { colours: e.currentTarget.value as TreeColours })}>
          {(Object.keys(TREE_COLOURS) as TreeColours[]).map((id) => (
            <option key={id} value={id}>
              {TREE_COLOURS[id].name}
            </option>
          ))}
        </select>
      </Named>
      <p class="slope-key tree-key">
        {LEAST_TALL} m <i style={{ background: `linear-gradient(90deg, ${TREE_COLOURS[l.colours].stops.join(', ')})` }} /> {tallest} m or taller
      </p>
      <label class="lift steepest small">
        <span>Darkest from</span>
        <input type="range" aria-label={`Darkest height of ${name}`} data-tip="How tall a tree must be for the darkest colour. Slide left to tell low trees and scrub apart, and right for tall forest. Double-click to go back to what Findspot suggests." min={0} max={1} step={0.01} value={tallToSlide(tallest)} onInput={(e) => s.changeLayer(l.id, { tallest: slideToTall(Number(e.currentTarget.value)) })} onDblClick={() => s.changeLayer(l.id, { tallest: null })} />
        <span class="muted">{l.tallest === null && 'suggested'}</span>
      </label>
    </>
  );
}

/** Who made the tree heights, and how. It is part of the layer and not a question, because the questions can be switched off. */
function TreesSource() {
  const c = treesNow();
  if (!c) return null;
  const apart = pixelSizeM(c.grid).x;
  return (
    <div class="about-pixels trees-source">
      <p class="muted">
        Source:{' '}
        <a href={TREES_CREDIT.url} target="_blank" rel="noreferrer" data-tip="The page of this data, with who made it and how to download it. Opens in a new tab.">
          Canopy Height Maps, version 2
        </a>
        , by Meta and the World Resources Institute. Estimates from pictures of mostly 2018 to 2020.
      </p>
      <More title="How these heights were made" tip="The pictures and the model behind them, how far off they are, and how to cite them.">
        <p>
          <strong>The pictures.</strong> Colour pictures from the satellites of Vantor, formerly Maxar, with pixels of about 0.6 m. About 80% are from 2018 to 2020, and some are older. Each height comes from a single picture.
        </p>
        <p>
          <strong>The model.</strong> DINOv3, an image model that had learned from satellite pictures, was trained to read heights from them. The heights it learned from are laser scans made from aircraft in places such as the United States, Brazil, Indonesia, the Netherlands and Mozambique.
        </p>
        <p>
          <strong>How far off they are.</strong> 3 m on average, when checked against laser scans. The tallest trees come out too low. Expect more mistakes in places unlike those the model learned from.
        </p>
        <p>
          <strong>Look out for</strong> straight seams where two pictures meet, and gaps where there was cloud. The makers advise leaving out water, towns and bare ground.
        </p>
        <p>
          <strong>What Findspot does.</strong> It reads the part of the map under your image, from the copy on{' '}
          <a href="https://source.coop/tge-labs/meta-chm-v2" target="_blank" rel="noreferrer" data-tip="The copy that web pages can read, kept by Taylor Geospatial Engine Labs. Opens in a new tab.">
            Source Cooperative
          </a>
          . {apart > 1.3 && `The map has a height every 1.2 m or less, and here they are averaged to one every ${metres(apart)}. `}Findspot corrects nothing.
        </p>
        <p>
          <strong>To cite the data:</strong> {citeTrees()}. Free to use with this credit, under{' '}
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer" data-tip="What this licence allows. Opens in a new tab.">
            CC BY 4.0
          </a>
          .
        </p>
        <Papers
          list={[
            { id: 'canopy', on: 'how this version was made and tested' },
            { id: 'tolan', on: 'the first version, and the method that this one builds on' },
          ]}
        />
      </More>
    </div>
  );
}

/** What a view is, in a word or two. */
const kindOf = (v: View): string => (v.measure ? 'Index' : isLayer(v) ? 'One band' : 'Picture');

/** Which view of the picture a layer shows. */
function OtherView({ l, name }: { l: s.PictureLayer; name: string }) {
  const shelves = viewShelves(s.scene.value!);
  const all = shelves.flatMap((x) => x.views);
  const there = all.some((v) => v.id === l.view.id && v.name === l.view.name);
  return (
    <select class={`slim other-view ${isLayer(l.view) ? 'beside' : ''}`} aria-label={`View of ${name}`} data-tip="What this layer shows. The up and down arrow keys step through the bands and views." value={there ? l.view.id : 'own'} onChange={(e) => s.changeLayer(l.id, { view: s.styledView(all.find((v) => v.id === e.currentTarget.value)!), copy: 0, nth: undefined })}>
      {!there && <option value="own">{l.view.name}</option>}
      {shelves.map((x) => (
        <optgroup key={x.id} label={x.title}>
          {x.views.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

/** The colours of a layer with one value for each pixel. */
function BandColours({ l, name }: { l: s.PictureLayer; name: string }) {
  const { style } = l.view;
  return (
    <select class="slim ramp-of" aria-label={`Colours of ${name}`} data-tip="The colours that run from low to high in this layer." value={style?.ramp ?? 'usual'} onChange={(e) => s.changeLayer(l.id, { view: { ...l.view, style: { ...style, ramp: e.currentTarget.value === 'usual' ? undefined : (e.currentTarget.value as RampId) } } })}>
      <option value="usual">Usual colours</option>
      {RAMP_IDS.map((id) => (
        <option key={id} value={id}>
          {RAMPS[id].name}, {RAMPS[id].note}
        </option>
      ))}
    </select>
  );
}

/** The colours of a layer, small. */
function chip(l: s.Layer): string {
  if (l.kind === 'relief') return l.shows === 'slope' ? `linear-gradient(90deg, ${SLOPE_COLOURS[l.colours].stops.join(', ')})` : 'linear-gradient(135deg, #f6f6f2 45%, #4c5457 55%)';
  if (l.kind === 'trees') return `linear-gradient(90deg, ${TREE_COLOURS[l.colours].stops.join(', ')})`;
  if (l.kind === 'picture') return isLayer(l.view) ? `linear-gradient(90deg, ${layerStops(l.view).join(', ')})` : 'linear-gradient(#a7c7d8 45%, #7d9a62 45%)';
  const { result: r, topShare } = l;
  if (r.kind === 'classes') {
    const share = 100 / r.classes!.length;
    return `linear-gradient(90deg, ${r.classes!.map((c, i) => `${c.color} ${i * share}% ${(i + 1) * share}%`).join(', ')})`;
  }
  if (r.kind === 'score' && topShare >= 1) return `linear-gradient(90deg, ${stopsFor(r.ramp!, s.styleOf(l)).join(', ')})`;
  if (r.mixture && r.kind === 'colour') return `linear-gradient(90deg, ${r.mixture.materials.map((m) => m.color).join(', ')})`;
  if (r.kind === 'colour') return 'linear-gradient(90deg, #d8514b, #58b368, #4a7fd1)';
  return SPOTLIGHT;
}

function WhatOnTop() {
  const seen = s.results.value.filter((l) => s.onMap.value.includes(l.id));
  const top = seen[0];
  const items: Option[] = [];
  if (top && seen.length > 1) {
    if (top.result.kind === 'score') items.push({ label: `Show only the strongest tenth of “${layerName(top)}”`, why: 'Only its highest values stay, and what lies below shows everywhere else.', on: top.topShare === 0.1, pick: () => s.changeLayer(top.id, { topShare: 0.1 }) });
    items.push({ label: `Fade “${layerName(top)}” by half`, why: 'Both results show at once. Two at a time is about as many as the eye can follow.', on: top.opacity === 0.5, pick: () => s.changeLayer(top.id, { opacity: 0.5 }) });
  }
  return (
    <div class="prompts">
      <Prompt id="on-top" ask="What should lie on top?">
        <ul class="plain">
          <li>
            <strong>What has gaps goes on top.</strong> Outlines, shapes and the strongest part of a score leave room to see through. A map that fills every pixel hides whatever is under it.
          </li>
          <li>
            <strong>Look for places where they agree.</strong> When two methods that use different information mark the same spot, chance is a poorer explanation. Two indices from the same bands agree anyway, so that says little.
          </li>
        </ul>
        {items.length > 0 && <Options items={items} />}
        {seen.length < 2 && <p>Switch on two results with the eye beside their names to lay them over each other.</p>}
      </Prompt>
    </div>
  );
}

/** Light and shade is easy to read the wrong way round, and then every mound is a pit. */
function ReadHillshade() {
  return (
    <div class="prompts">
      <Prompt id="read-hillshade" ask="How do I read a hillshade?">
        <p>Picture the bare land lit by a low sun. Slopes that face the light are bright, slopes that face away are dark, and level ground is in between.</p>
        <div class="bumps">
          {BUMPS.map((b) => (
            <figure key={b.name}>
              <i class={b.id} aria-hidden="true" />
              <figcaption>
                <strong>{b.name}.</strong> {b.say}
              </figcaption>
            </figure>
          ))}
        </div>
        <ul class="plain">
          <li>
            <strong>Do hills look like pits?</strong> Keep the light in the north-west, at the top left. Our eyes expect light from above.
          </li>
          <li>
            <strong>Look for what nature seldom makes.</strong> Straight lines, right angles and even circles are often banks, terraces, tracks or old fields.
          </li>
          <li>
            <strong>Change the light.</strong> A bank that runs towards the light casts no shade. What shows under two lights is really there.
          </li>
          {s.relief.value!.detail !== 'national' && (
            <li>
              <strong>Mind the trees.</strong> These heights follow the treetops. Check every step and mound against the picture, in case it is only the edge of a wood.
            </li>
          )}
        </ul>
        <Papers list={[{ id: 'kokalj', on: 'choosing how to show relief in archaeology' }]} />
      </Prompt>
    </div>
  );
}

/** A slope map looks like a hillshade at first, and says something else. */
function ReadSlope() {
  return (
    <div class="prompts">
      <Prompt id="read-slope" ask="How do I read a slope map?">
        <p>The darker, the steeper. Level ground is white, whether it is a valley floor or the top of a terrace. Rest the pointer on the map to read the degrees.</p>
        <div class="bumps flat">
          <figure>
            <i class="ring" aria-hidden="true" />
            <figcaption>
              <strong>A mound.</strong> A dark ring around a pale top.
            </figcaption>
          </figure>
          <figure>
            <i class="ring" aria-hidden="true" />
            <figcaption>
              <strong>A hollow.</strong> Just the same.
            </figcaption>
          </figure>
        </div>
        <ul class="plain">
          <li>
            <strong>Nothing hides.</strong> There is no light, so a bank shows as clearly whichever way it runs. In a hillshade, one that runs towards the light can vanish.
          </li>
          <li>
            <strong>It cannot tell up from down.</strong> Turn it into a hillshade for a moment, or lay one over it.
          </li>
          <li>
            <strong>What the degrees mean.</strong> At 2° ground looks level. 10° is a steep street, 30° a steep hillside, and at 45° it rises as fast as it goes forward.
          </li>
          {s.relief.value!.detail !== 'national' && (
            <li>
              <strong>Not every edge is ground.</strong> These heights are far apart, so banks look gentler than they are, and small ones do not show. Edges of woods look steep.
            </li>
          )}
        </ul>
        <Papers list={[{ id: 'challis', on: 'ways to show relief in archaeology, slope among them' }, { id: 'kokalj', on: 'choosing between them' }]} />
      </Prompt>
    </div>
  );
}

/** What an archaeologist can use tree heights for, and where they go wrong. */
function ReadTrees() {
  return (
    <div class="prompts">
      <Prompt id="read-trees" ask="What can tree heights tell me?">
        <p>The darker, the taller. Rest the pointer on the map to read the metres. Each pixel is an average with the gaps between crowns in it.</p>
        <ul class="plain">
          <li>
            <strong>Which banks are only woods.</strong> Satellite heights follow the treetops. If a step in a hillshade or slope map runs along the edge of tall trees, it is most likely the wood.
          </li>
          <li>
            <strong>Where a forest has gaps.</strong> A straight line or a regular gap can be a track, a clearing or water. It is a lead to check, not a find.
          </li>
          <li>
            <strong>Which ground you can see.</strong> Where trees are tall, the satellite saw leaves, and marks in crops or soil cannot show.
          </li>
        </ul>
        <p>
          These are estimates, 3 m off on average. A wood felled or planted since the pictures were taken will not match yours. “How these heights were made”, under the layer, says where they come from.
        </p>
      </Prompt>
    </div>
  );
}

const BUMPS = [
  { id: 'mound', name: 'A mound', say: 'Bright towards the light, dark behind.' },
  { id: 'pit', name: 'A hollow', say: 'The other way round.' },
];

/** What a specialist would do with the layers that are there, and what every way of blending does. */
function HowToBlend({ list }: { list: s.Layer[] }) {
  const seen = list.filter(isOn);
  const items: Option[] = [];
  const offer = (l: s.Layer | undefined, blend: BlendMode, opacity: number, label: string, why: string): void => {
    if (l) items.push({ label, why, on: l.blend === blend && l.opacity === opacity, pick: () => s.changeLayer(l.id, { blend, opacity }) });
  };
  const shade = seen.find((l) => l.kind === 'relief' && l.shows === 'hillshade');
  const slope = seen.find((l) => l.kind === 'relief' && l.shows === 'slope');
  const trees = seen.find((l) => l.kind === 'trees');
  const map = seen.find((l) => s.isResult(l) && (l.result.kind === 'classes' || l.result.kind === 'colour'));
  const score = seen.find((l) => s.isResult(l) && l.result.kind === 'score' && l.topShare >= 1);
  const copy = seen.find((l) => l.kind === 'picture');
  offer(shade, 'hard-light', 0.6, 'Give the ground relief', 'Hard light. Slopes turn lighter or darker, and level ground keeps its colours. The hillshade goes above what it should light.');
  offer(slope, 'multiply', 0.7, 'Darken the steep ground', 'Multiply. Level ground keeps its colours, and banks and edges are drawn over the picture.');
  offer(slope, 'normal', 1, 'See the slope map by itself', 'Normal, at full strength. Its colours then match its key.');
  offer(trees, 'color', 1, 'Tint the picture with the trees', 'Colour. The picture keeps its light and dark, so crowns and shadows still show through the heights.');
  offer(map, 'color', 1, `Tint the picture with “${map && layerName(map)}”`, 'Colour. The picture keeps its light and dark, so roads and field edges still show through the classes.');
  offer(score, 'multiply', 1, `See the picture through “${score && layerName(score)}”`, 'Multiply. High and low values colour the picture, and its dark lines stay.');
  offer(copy, 'normal', 0.5, `See “${copy && layerName(copy)}” and what lies below at once`, 'Normal, at half strength.');
  offer(copy, 'difference', 1, `See where “${copy && layerName(copy)}” differs from what lies below`, `Difference. Black means the same.${copy?.copy ? ' Give the copy another view first.' : ''}`);
  return (
    <div class="prompts">
      <Prompt id="how-blend" ask="How should layers blend?">
        <p>The menu under a layer says how its colours join those below it. Only the look changes, never the values.</p>
        {items.length > 0 && <Options items={items} />}
        <More title={`All ${BLENDINGS.length} ways, in pictures`} tip="What each way of blending does with a grey layer over a picture.">
          <ul class="blend-kinds">
            {BLENDINGS.map((b) => (
              <li key={b.id}>
                <span class="blend-swatch" aria-hidden="true">
                  <i style={{ mixBlendMode: b.id }} />
                </span>
                <span>
                  <strong>{b.name}.</strong> {b.does}
                </span>
              </li>
            ))}
          </ul>
          <p class="small muted">In each square, the lower half of the picture has a layer over it that runs from black to white.</p>
        </More>
        <p>Blended colours no longer match a key exactly. To read a value, rest the pointer on the map, or set the layer back to Normal.</p>
        <Papers list={[{ id: 'kokaljSomrak', on: 'blending views of relief into one picture, for archaeology' }]} />
      </Prompt>
    </div>
  );
}
