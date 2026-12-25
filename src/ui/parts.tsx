import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import * as s from '../state';
import { roomy } from './dock';

/** Every control carries a tip. The type makes forgetting one a build error. */
interface Tipped {
  tip: string;
}

export function Button({
  tip,
  kind = 'plain',
  onClick,
  disabled,
  pressed,
  children,
  id,
}: Tipped & { kind?: 'main' | 'plain' | 'quiet' | 'icon'; onClick: () => void; disabled?: boolean; pressed?: boolean; children: ComponentChildren; id?: string }) {
  return (
    <button type="button" id={id} class={`btn ${kind}`} data-tip={tip} onClick={() => !disabled && onClick()} aria-disabled={disabled || undefined} aria-pressed={pressed} aria-label={kind === 'icon' ? tip : undefined}>
      {children}
    </button>
  );
}

/** A small question mark that explains the thing beside it. */
export function Hint({ tip }: Tipped) {
  return (
    <button type="button" class="hint" data-tip={tip} aria-label={`Explain: ${tip}`}>
      ?
    </button>
  );
}

export function Slider({ label, tip, value, min, max, step, onInput, low, high, id, inline }: Tipped & { inline?: boolean; label: string; value: number; min: number; max: number; step: number; onInput: (v: number) => void; low?: string; high?: string; id: string }) {
  return (
    <div class={`slider ${inline ? 'inline' : ''}`}>
      <div class="row between">
        <label for={id}>
          {label} <Hint tip={tip} />
        </label>
      </div>
      <input id={id} type="range" data-tip={tip} min={min} max={max} step={step} value={value} onInput={(e) => onInput(Number(e.currentTarget.value))} />
      {(low || high) && (
        <div class="row between small muted">
          <span>{low}</span>
          <span>{high}</span>
        </div>
      )}
    </div>
  );
}

export function Toggle({ label, tip, on, onChange, id }: Tipped & { label: string; on: boolean; onChange: (v: boolean) => void; id: string }) {
  return (
    <div class="toggle row between">
      <label for={id}>
        {label} <Hint tip={tip} />
      </label>
      <input id={id} type="checkbox" role="switch" data-tip={tip} checked={on} onChange={(e) => onChange(e.currentTarget.checked)} />
    </div>
  );
}

export function Choice<T extends string>({ options, value, onChange, label }: { options: { id: T; name: string; tip: string; badge?: string; note?: string; off?: boolean }[]; value: T | null; onChange: (id: T) => void; label: string }) {
  return (
    <div class="choices" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button type="button" key={o.id} role="radio" aria-checked={value === o.id} class={`choice ${value === o.id ? 'on' : ''}`} aria-disabled={o.off || undefined} data-tip={o.tip} onClick={() => !o.off && onChange(o.id)}>
          <span class="choice-name">{o.name}</span>
          {o.note && <span class="choice-note">{o.note}</span>}
          {o.badge && <span class="tag">{o.badge}</span>}
        </button>
      ))}
    </div>
  );
}

/** A section that opens and closes. With a name, it stays the way the user left it, on every later visit too. */
export function More({ title, tip, name, open = false, children }: Tipped & { title: string; name?: string; open?: boolean; children: ComponentChildren }) {
  const now = name === undefined ? open : (s.sections.value[name] ?? open);
  return (
    <details class="more" id={name && `section-${name}`} open={now} onToggle={(e) => name !== undefined && e.currentTarget.open !== now && (s.sections.value = { ...s.sections.value, [name]: e.currentTarget.open })}>
      <summary data-tip={tip}>{title}</summary>
      <div class="more-body">{children}</div>
    </details>
  );
}

/** A short name over a control, because a row holds several that look alike. */
export const Named = ({ is, wide = false, children }: { is: string; wide?: boolean; children: ComponentChildren }) => (
  <label class={`named ${wide ? 'wide' : ''}`}>
    <span>{is}</span>
    {children}
  </label>
);

/**
 * A question the user may be asking at this point. Clicking it opens a short answer that explains how a specialist
 * would decide. It never opens by itself, only one is open at a time, and all of them can be switched off.
 */
export function Prompt({ id, ask, children }: { id: string; ask: string; children: ComponentChildren }) {
  const box = useRef<HTMLDivElement>(null);
  const open = s.openPrompt.value === id;
  // Questions often stand at the end of a full panel, and an answer below its edge would go unseen.
  useLayoutEffect(() => void (open && box.current?.scrollIntoView({ block: 'nearest' })), [open]);
  if (!s.prompts.value) return null;
  return (
    <div ref={box} class={`prompt ${open ? 'open' : ''}`}>
      <button type="button" class="ask" aria-expanded={open} data-tip={open ? 'Close this answer.' : 'Opens a short answer here. Nothing changes until you choose something.'} onClick={() => (s.openPrompt.value = open ? null : id)}>
        <span class="mark" aria-hidden="true">?</span> {ask}
      </button>
      {open && <div class="answer">{children}</div>}
    </div>
  );
}

export interface Option {
  label: string;
  /** Why a specialist would choose it. */
  why: string;
  pick: () => void;
  on?: boolean;
}

/** Ready-made answers inside a prompt. Clicking one changes the setting, and the user can see which it was. */
export function Options({ items }: { items: Option[] }) {
  return (
    <ul class="options">
      {items.map((o) => (
        <li key={o.label}>
          <button type="button" class={o.on ? 'on' : ''} aria-pressed={o.on ?? false} data-tip="Use this. You can change it again at any time." onClick={o.pick}>
            <strong>{o.label}</strong>
            <span>{o.why}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Problem() {
  const p = s.problem.value;
  if (!p) return null;
  return (
    <div class="problem" role="alert">
      <p>{p.message}</p>
      {p.detail && (
        <More title="What the browser said" tip="A few technical words. They help whoever looks into it, so please pass them on.">
          <p class="small">{p.detail}</p>
        </More>
      )}
      <div class="row">
        {p.reload && (
          <Button id="reload" tip="Opens the newest version. The image and the results on this page are not kept, so save what you need first." onClick={() => location.reload()}>
            Load the page again
          </Button>
        )}
        {p.retry && (
          <Button tip="Do the same thing once more." onClick={p.retry}>
            Try again
          </Button>
        )}
        <Button kind="quiet" tip="Hide this message." onClick={() => (s.problem.value = null)}>
          Close
        </Button>
      </div>
    </div>
  );
}

export function Working() {
  const b = s.busy.value;
  if (!b) return null;
  return (
    <div class="working" role="status">
      <div class="row between">
        <strong>{b.title}</strong>
        {b.cancel && (
          <Button kind="quiet" tip="Stop and go back to where you were. Nothing is lost." onClick={b.cancel}>
            Stop
          </Button>
        )}
      </div>
      <div class={`bar ${b.progress === null ? 'wait' : ''}`}>
        <i style={b.progress === null ? undefined : { width: `${Math.max(4, b.progress * 100)}%` }} />
      </div>
      <p class="small muted">{b.label || 'One moment'}</p>
    </div>
  );
}

/** One floating tip for the whole page, shown on hover, keyboard focus or a tap on a question mark. */
export function TipLayer() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; side: 'above' | 'below' | 'right' | 'left' } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  // Open help is above everything else on the page, and only a popover can go above that. A tip at the side also has to stay on the screen.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !tip) return;
    el.showPopover?.();
    if (tip.side === 'right' || tip.side === 'left') el.style.top = `${Math.min(window.innerHeight - 12 - el.offsetHeight / 2, Math.max(12 + el.offsetHeight / 2, tip.y))}px`;
  }, [tip]);
  useEffect(() => {
    let timer = 0;
    let owner: Element | null = null;
    // Where the pointer was at the last click. Until it moves, whatever turns up beneath it was not asked about.
    let still: { x: number; y: number } | null = null;
    const same = (at: { x: number; y: number }, e: PointerEvent): boolean => Math.hypot(at.x - e.clientX, at.y - e.clientY) < 3;
    const show = (el: Element): void => {
      const r = el.getBoundingClientRect();
      const text = el.getAttribute('data-tip')!;
      const middle = r.top + r.height / 2;
      owner = el;
      // Beside the panel, so that a tip never covers the choices it is about.
      const panel = el.closest('.panel')?.getBoundingClientRect();
      if (panel) return setTip({ text, x: panel.right + 10, y: middle, side: 'right' });
      const aside = el.closest('.accuracy, .layers-window, .docked .column')?.getBoundingClientRect() ?? (el.closest(roomy.peek() ? '.accuracy-button' : '.map-buttons, .accuracy-button') ? r : null);
      // Unless the window was moved to where nothing fits beside it.
      if (aside && aside.left > 300) return setTip({ text, x: aside.left - 10, y: middle, side: 'left' });
      const below = r.top < 90;
      setTip({ text, x: Math.min(window.innerWidth - 150, Math.max(150, r.left + r.width / 2)), y: below ? r.bottom + 8 : r.top - 8, side: below ? 'below' : 'above' });
    };
    const hide = (): void => {
      window.clearTimeout(timer);
      owner = null;
      setTip(null);
    };
    const over = (e: PointerEvent): void => {
      const el = (e.target as Element).closest?.('[data-tip]');
      if (e.pointerType === 'touch') return;
      if (still && same(still, e)) return;
      if (!el) return hide();
      if (el === owner) return;
      hide();
      timer = window.setTimeout(() => show(el), el.matches('.hint, .term') ? 60 : 420);
    };
    const move = (e: PointerEvent): void => {
      if (!still || same(still, e)) return;
      still = null;
      over(e);
    };
    const focus = (e: FocusEvent): void => {
      const el = (e.target as Element).closest?.('[data-tip]');
      if (el?.matches(':focus-visible')) show(el);
    };
    const tap = (e: MouseEvent): void => {
      still = { x: e.clientX, y: e.clientY };
      const el = (e.target as Element).closest?.('.hint, .term');
      if (el) {
        e.preventDefault();
        if (owner === el && tapped) hide();
        else show(el);
        tapped = true;
      } else {
        tapped = false;
        hide();
      }
    };
    let tapped = false;
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') hide();
    };
    document.addEventListener('pointerover', over);
    document.addEventListener('pointermove', move);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', hide);
    document.addEventListener('click', tap);
    document.addEventListener('keydown', key);
    document.addEventListener('scroll', hide, true);
    return () => {
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('click', tap);
      document.removeEventListener('keydown', key);
      document.removeEventListener('scroll', hide, true);
    };
  }, []);
  if (!tip) return null;
  return (
    <div ref={box} key={`${tip.x},${tip.y}`} popover="manual" class={`tip at-${tip.side}`} role="tooltip" style={{ left: `${tip.x}px`, top: `${tip.y}px` }}>
      {tip.text}
    </div>
  );
}

export function Icon({ name }: { name: 'search' | 'box' | 'view' | 'file' | 'plus' | 'minus' | 'back' | 'forward' | 'layers' | 'help' | 'download' | 'pin' | 'check' | 'down' | 'up' | 'swap' | 'split' | 'grip' | 'eye' | 'closed' | 'outline' | 'target' | 'copy' | 'globe' | 'whole' | 'clock' }) {
  const paths: Record<string, string> = {
    search: 'M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14M16.2 16.2L21 21',
    box: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3',
    view: 'M3 6l6-2l6 2l6-2v14l-6 2l-6-2l-6 2zM9 4v14M15 6v14',
    file: 'M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9zM13 3v6h6',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    back: 'M15 5l-7 7l7 7',
    forward: 'M9 5l7 7l-7 7',
    down: 'M6 9l6 6l6-6',
    up: 'M6 15l6-6l6 6',
    split: 'M12 3v18M4 6h4v12H4zM16 6h4v12h-4z',
    grip: 'M9 6v.01M15 6v.01M9 12v.01M15 12v.01M9 18v.01M15 18v.01',
    eye: 'M2.5 12s3.500-6.500 9.500-6.500s9.500 6.500 9.500 6.500s-3.500 6.500-9.500 6.500s-9.500-6.500-9.500-6.500M12 9.200a2.800 2.800 0 1 0 0 5.600a2.800 2.800 0 0 0 0-5.600',
    closed: 'M3 10s3.500 5 9 5s9-5 9-5M5.500 13l-2 2.500M12 15v3.200M18.500 13l2 2.500',
    outline: 'M5 6l9-1.500l5 6.500l-4 8l-9-1zM5 6v.01M14 4.500v.01M19 11v.01M15 19v.01M6 18v.01',
    target: 'M12 4.500a7.500 7.500 0 1 0 0 15a7.500 7.500 0 0 0 0-15M12 2v5M12 17v5M2 12h5M17 12h5',
    swap: 'M4 9h15M15 5l4 4l-4 4M20 16H5M9 12l-4 4l4 4',
    layers: 'M12 3l9 5l-9 5l-9-5zM3 13l9 5l9-5',
    globe: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M3.500 9h17M3.500 15h17M12 3c-2.600 2.400-3.900 5.400-3.900 9s1.300 6.600 3.900 9M12 3c2.600 2.400 3.900 5.400 3.900 9s-1.300 6.600-3.900 9',
    whole: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M9 9h6v6H9z',
    copy: 'M9 9h11v11H9zM15 9V4H4v11h5',
    clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 7v5l3.500 2',
    help: 'M9.2 9a2.9 2.9 0 1 1 4.2 2.6c-.9.5-1.4 1-1.4 2.1M12 17.2v.1M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18',
    download: 'M12 4v11M7 11l5 5l5-5M5 20h14',
    pin: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.800 12 21 12 21M12 7.500a2.200 2.200 0 1 0 0 4.400a2.200 2.200 0 0 0 0-4.400',
    check: 'M5 13l4.500 4.500L19 7.500',
  };
  return (
    <svg viewBox="0 0 24 24" class="icon" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

/** Turns while something is on its way whose length nobody knows. */
export function Waiting({ children }: { children: ComponentChildren }) {
  return (
    <p class="waiting-for" role="status">
      <i class="spin" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

export function Logo() {
  return (
    <svg viewBox="0 0 28 28" class="logo" aria-hidden="true">
      {[0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => <rect key={`${r}${c}`} x={2 + c * 8.500} y={2 + r * 8.500} width="7" height="7" rx="1.800" class={r === 1 && c === 2 ? 'found' : ''} />))}
    </svg>
  );
}
