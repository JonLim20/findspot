import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from './parts';

export interface MenuItem {
  id: string;
  name: string;
  /** Technical name, beside the plain one. */
  note?: string;
  /** Takes the place of the technical name while the list is open, where a drawing says more. */
  listNote?: ComponentChildren;
  /** A few words under the name, readable without hovering. */
  about?: string;
  tip: string;
  /** Drawn at the start of the line, such as the colours of a ramp. */
  art?: ComponentChildren;
  /** Shown, but cannot be picked. "about" then says why. */
  off?: boolean;
}

/**
 * A drop-down list whose lines have room for an explanation and a tip, which the browser's own cannot hold.
 * The keys are the usual ones, and with the list closed the up and down arrows step through it.
 */
export function Menu({ id, label, tip, value, groups, empty = 'Choose one', onPick }: { id: string; label: string; tip: string; value: string | null; groups: { title?: string; items: MenuItem[] }[]; empty?: string; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const items = groups.flatMap((g) => g.items);
  const now = items.find((x) => x.id === value);
  const lines = (): HTMLButtonElement[] => [...(box.current?.querySelectorAll<HTMLButtonElement>('[role=option]') ?? [])];

  useLayoutEffect(() => {
    if (!open) return;
    const list = box.current!.querySelector('.menu-list')!;
    list.scrollIntoView({ block: 'nearest' });
    const at = lines().find((x) => x.getAttribute('aria-selected') === 'true') ?? lines()[0];
    at?.focus({ preventScroll: true });
    if (at) list.scrollTop = at.offsetTop - list.clientHeight / 2 + at.offsetHeight / 2;
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent): void => {
      if (!box.current?.contains(e.target as Element)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const close = (): void => {
    setOpen(false);
    button.current?.focus();
  };
  const step = (by: number): void => {
    const can = items.filter((x) => !x.off);
    const next = can[can.findIndex((x) => x.id === value) + by];
    if (next) onPick(next.id);
  };
  const keys = (e: KeyboardEvent): void => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!open) {
      if (by) (e.preventDefault(), step(by));
      return;
    }
    const all = lines();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = by ? at + by : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : null;
    if (to !== null) (e.preventDefault(), all[Math.min(all.length - 1, Math.max(0, to))]?.focus());
    else if (e.key === 'Escape') (e.stopPropagation(), close());
    else if (e.key === 'Tab') setOpen(false);
    else if (/^[a-z\d]$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const starts = (x: HTMLElement): boolean => x.dataset.name!.toLowerCase().startsWith(e.key.toLowerCase());
      ([...all.slice(at + 1), ...all.slice(0, at + 1)].find(starts) ?? null)?.focus();
    }
  };
  return (
    <div class={`menu ${open ? 'open' : ''}`} ref={box} onKeyDown={keys}>
      <button type="button" id={id} ref={button} class="menu-button" aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${now?.name ?? empty}`} data-tip={tip} onClick={() => setOpen(!open)}>
        {now?.art}
        <span class="grow">
          <span class="choice-name">{now?.name ?? empty}</span>
          {now?.note && <span class="choice-note">{now.note}</span>}
        </span>
        <Icon name="down" />
      </button>
      {open && (
        <div class="menu-list" role="listbox" aria-label={label}>
          {groups
            .filter((g) => g.items.length)
            .map((g, i) => (
              <div key={g.title ?? i} role="group" aria-label={g.title}>
                {g.title && <p class="menu-title">{g.title}</p>}
                {g.items.map((x) => (
                  <button
                    type="button"
                    key={x.id}
                    role="option"
                    tabIndex={-1}
                    data-name={x.name}
                    aria-selected={x.id === value}
                    aria-disabled={x.off || undefined}
                    data-tip={x.tip}
                    onClick={() => {
                      if (x.off) return;
                      onPick(x.id);
                      close();
                    }}
                  >
                    {x.art}
                    <span class="grow">
                      <span class="choice-name">{x.name}</span>
                      {(x.listNote ?? x.note) && <span class="choice-note">{x.listNote ?? x.note}</span>}
                      {x.about && <span class="menu-about">{x.about}</span>}
                    </span>
                  </button>
                ))}
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
