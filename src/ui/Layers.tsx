import { useEffect, useRef, useState } from 'preact/hooks';
import { stopsFor } from '../core/ramps';
import { SPOTLIGHT } from '../core/render';
import { madeByHand, moveLayer, nameOf, openLayer, removeLayer, toggleLayer } from '../layers';
import * as s from '../state';
import { METHODS } from './methods';
import { AddFiles, OwnLayers } from './OwnLayers';
import { Button, Hint, Icon, Options, Prompt, type Option } from './parts';

/** Whether the window with the layers is open. By itself it opens once there are two results, because only then is there an order to choose. */
export const layersShown = (): boolean => s.layersOpen.value ?? (s.layers.value.length > 1 || s.ownLayers.value.length > 0);

/** The user's own points, lines and areas, and under them the results of all analyses, the topmost first. */
export function Layers() {
  const late = s.step.value === 'analyse' || s.step.value === 'save';
  const list = late ? s.layers.value : [];
  const own = s.ownLayers.value.length > 0;
  const box = useRef<HTMLOListElement>(null);
  const [held, setHeld] = useState<number | null>(null);
  const holding = useRef<(() => void) | null>(null);
  useEffect(() => () => holding.current?.(), []);
  // The Place step lists the user's own files in the panel, where there is more room for them.
  if (!(list.length || (own && s.step.value !== 'place')) || !layersShown()) return null;

  /** The row follows the pointer from place to place. The page listens, because moving a row takes the pointer away from it. */
  const grab = (e: PointerEvent, id: number): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    setHeld(id);
    const move = (m: PointerEvent): void => {
      const rows = [...(box.current?.children ?? [])].map((r) => r.getBoundingClientRect());
      const from = s.layers.value.findIndex((l) => l.id === id);
      const over = rows.findIndex((r) => m.clientY < r.bottom);
      const to = m.clientY < rows[0].top ? 0 : over < 0 ? rows.length - 1 : over;
      // Rows differ in height, so a row only trades places once the pointer is past the middle of the other one.
      const middle = rows[to].top + rows[to].height / 2;
      if ((to > from && m.clientY > middle) || (to < from && m.clientY < middle)) moveLayer(id, to);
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
  return (
    <section class="layers-window" aria-label="Layers">
      <header class="row between">
        <h2>
          Layers <Hint tip="What lies over the picture, from the top down: your own files, and then every result you have made from this image. Click the name of a result to go back to it." />
        </h2>
        <Button kind="quiet" id="close-layers" tip="Close this window. “Layers” above the map opens it again." onClick={() => (s.layersOpen.value = false)}>
          ×
        </Button>
      </header>
      {own && <OwnLayers />}
      {own && (
        <AddFiles id="more-files" kind="quiet">
          <Icon name="plus" /> Add another file
        </AddFiles>
      )}
      {list.length > 0 && <ol ref={box} class={`stack ${held === null ? '' : 'moving'}`}>
        {list.map((l, i) => (
          <Row key={l.id} l={l} i={i} last={i === list.length - 1} held={held === l.id} onGrab={(e) => grab(e, l.id)} />
        ))}
      </ol>}
      {s.view.value && (
        <p class="layer-base small">
          <i class="chip picture-chip" /> <span>Picture, {s.view.value.name.toLowerCase()}</span>
        </p>
      )}
      {list.length > 1 ? <WhatOnTop /> : list.length === 1 && !own && <p class="small muted">Run another method or another score, and its result is added here. You can then lay one over the other.</p>}
    </section>
  );
}

function Row({ l, i, last, held, onGrab }: { l: s.Layer; i: number; last: boolean; held: boolean; onGrab: (e: PointerEvent) => void }) {
  const on = s.onMap.value.includes(l.id);
  const name = nameOf(l.result);
  const active = s.layerId.value === l.id;
  const method = METHODS[l.result.method].name;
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
          moveLayer(l.id, i + by);
          // Moving the row in the page takes the focus away from it.
          requestAnimationFrame(() => grip.focus());
        }}
      >
        <Icon name="grip" />
      </button>
      <button type="button" class="eye" aria-pressed={on} aria-label={`Show ${name}`} data-tip={on ? 'On the map. Click to take it off.' : 'Not on the map. Click to put it there, over or under the others.'} onClick={() => toggleLayer(l.id)}>
        <Icon name={on ? 'eye' : 'closed'} />
      </button>
      <button type="button" class="layer-name" aria-current={active || undefined} data-tip={active ? 'This is the result you are working on.' : 'Go to this result, with its legend, numbers and settings.'} onClick={() => openLayer(l.id)}>
        <i class="chip" style={{ background: chip(l) }} />
        <span>
          <strong>{name}</strong>
          {method !== name && <span class="small muted">{method}</span>}
        </span>
      </button>
      <span class="order">
        <button type="button" aria-label={`Move ${name} up`} aria-disabled={i === 0 || undefined} data-tip={i === 0 ? 'It is at the top already.' : 'Move it up, over the one above.'} onClick={() => moveLayer(l.id, i - 1)}>
          <Icon name="up" />
        </button>
        <button type="button" aria-label={`Move ${name} down`} aria-disabled={last || undefined} data-tip={last ? 'It is at the bottom already.' : 'Move it down, under the one below.'} onClick={() => moveLayer(l.id, i + 1)}>
          <Icon name="down" />
        </button>
      </span>
      <button
        type="button"
        class="gone"
        aria-label={`Remove ${name}`}
        data-tip={l.result.method === 'outline' ? 'Take this result off the list. Your outlines are kept, and Outline brings them back.' : 'Take this result off the list. Run the method again to get it back.'}
        onClick={() => {
          if (madeByHand(l) && l.result.method !== 'outline' && !window.confirm('Remove this result? Your Yes and No answers go with it.')) return;
          removeLayer(l.id);
        }}
      >
        ×
      </button>
      {on && <input type="range" class="layer-fade" aria-label={`Strength of ${name}`} data-tip="How strongly it covers what lies below. Slide left to let that show through." min={0} max={1} step={0.05} value={l.opacity} onInput={(e) => s.changeLayer(l.id, { opacity: Number(e.currentTarget.value) })} />}
    </li>
  );
}

/** The colours of a result, small. */
function chip({ result: r, topShare }: s.Layer): string {
  if (r.kind === 'classes') {
    const share = 100 / r.classes!.length;
    return `linear-gradient(90deg, ${r.classes!.map((c, i) => `${c.color} ${i * share}% ${(i + 1) * share}%`).join(', ')})`;
  }
  if (r.kind === 'score' && topShare >= 1) return `linear-gradient(90deg, ${stopsFor(r.ramp!, s.styleOf(s.scoreOf(r))).join(', ')})`;
  if (r.mixture && r.kind === 'colour') return `linear-gradient(90deg, ${r.mixture.materials.map((m) => m.color).join(', ')})`;
  if (r.kind === 'colour') return 'linear-gradient(90deg, #d8514b, #58b368, #4a7fd1)';
  return SPOTLIGHT;
}

function WhatOnTop() {
  const seen = s.layers.value.filter((l) => s.onMap.value.includes(l.id));
  const top = seen[0];
  const items: Option[] = [];
  if (top && seen.length > 1) {
    if (top.result.kind === 'score') items.push({ label: `Show only the strongest tenth of “${nameOf(top.result)}”`, why: 'Only its highest values stay, and what lies below shows everywhere else.', on: top.topShare === 0.1, pick: () => s.changeLayer(top.id, { topShare: 0.1 }) });
    items.push({ label: `Fade “${nameOf(top.result)}” by half`, why: 'Both results show at once. Two at a time is about as many as the eye can follow.', on: top.opacity === 0.5, pick: () => s.changeLayer(top.id, { opacity: 0.5 }) });
  }
  return (
    <div class="prompts">
      <Prompt id="on-top" ask="What should lie on top?">
        <ul class="plain">
          <li>
            <strong>What has gaps goes on top.</strong> Outlines, shapes and the strongest part of a score leave room to see through. A map that fills every pixel hides whatever is under it.
          </li>
          <li>
            <strong>Look for places where they agree.</strong> When two methods that use different information mark the same spot, chance is a poorer explanation. Two scores from the same bands agree anyway, so that says little.
          </li>
        </ul>
        {items.length > 0 && <Options items={items} />}
        {seen.length < 2 && <p>Switch on two results with the eye beside their names to lay them over each other.</p>}
      </Prompt>
    </div>
  );
}
