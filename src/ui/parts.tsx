import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import * as s from '../state';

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
    <details class="more" open={now} onToggle={(e) => name !== undefined && e.currentTarget.open !== now && (s.sections.value = { ...s.sections.value, [name]: e.currentTarget.open })}>
      <summary data-tip={tip}>{title}</summary>
      <div class="more-body">{children}</div>
    </details>
  );
}

/**
 * A question the user may be asking at this point. Clicking it opens a short answer that explains how a specialist
 * would decide. It never opens by itself, only one is open at a time, and all of them can be switched off.
 */
export function Prompt({ id, ask, children }: { id: string; ask: string; children: ComponentChildren }) {
  if (!s.prompts.value) return null;
  const open = s.openPrompt.value === id;
  return (
    <div class={`prompt ${open ? 'open' : ''}`}>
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
      <div class="row">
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
  const [tip, setTip] = useState<{ text: string; x: number; y: number; below: boolean } | null>(null);
  useEffect(() => {
    let timer = 0;
    let owner: Element | null = null;
    const show = (el: Element): void => {
      const r = el.getBoundingClientRect();
      const below = r.top < 90;
      owner = el;
      setTip({ text: el.getAttribute('data-tip')!, x: Math.min(window.innerWidth - 150, Math.max(150, r.left + r.width / 2)), y: below ? r.bottom + 8 : r.top - 8, below });
    };
    const hide = (): void => {
      window.clearTimeout(timer);
      owner = null;
      setTip(null);
    };
    const over = (e: PointerEvent): void => {
      const el = (e.target as Element).closest?.('[data-tip]');
      if (e.pointerType === 'touch') return;
      if (!el) return hide();
      if (el === owner) return;
      hide();
      timer = window.setTimeout(() => show(el), el.classList.contains('hint') ? 60 : 420);
    };
    const focus = (e: FocusEvent): void => {
      const el = (e.target as Element).closest?.('[data-tip]');
      if (el?.matches(':focus-visible')) show(el);
    };
    const tap = (e: MouseEvent): void => {
      const el = (e.target as Element).closest?.('.hint');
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
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', hide);
    document.addEventListener('click', tap);
    document.addEventListener('keydown', key);
    document.addEventListener('scroll', hide, true);
    return () => {
      document.removeEventListener('pointerover', over);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('click', tap);
      document.removeEventListener('keydown', key);
      document.removeEventListener('scroll', hide, true);
    };
  }, []);
  if (!tip) return null;
  return (
    <div class={`tip ${tip.below ? 'below' : ''}`} role="tooltip" style={{ left: `${tip.x}px`, top: `${tip.y}px` }}>
      {tip.text}
    </div>
  );
}

export function Icon({ name }: { name: 'search' | 'box' | 'view' | 'file' | 'plus' | 'minus' | 'back' | 'layers' | 'help' | 'download' | 'pin' | 'check' }) {
  const paths: Record<string, string> = {
    search: 'M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14M16.2 16.2L21 21',
    box: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3',
    view: 'M3 6l6-2l6 2l6-2v14l-6 2l-6-2l-6 2zM9 4v14M15 6v14',
    file: 'M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9zM13 3v6h6',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    back: 'M15 5l-7 7l7 7',
    layers: 'M12 3l9 5l-9 5l-9-5zM3 13l9 5l9-5',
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

export function Logo() {
  return (
    <svg viewBox="0 0 28 28" class="logo" aria-hidden="true">
      {[0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => <rect key={`${r}${c}`} x={2 + c * 8.500} y={2 + r * 8.500} width="7" height="7" rx="1.800" class={r === 1 && c === 2 ? 'found' : ''} />))}
    </svg>
  );
}
