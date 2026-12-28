import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { OutlineEntry } from '../editor/visual/outline';
import { IconChevronRight } from './Icons';

interface Props {
  /** null until the open file has loaded. */
  entries: OutlineEntry[] | null;
  /** The heading the caret is under, an index into `entries`; -1 above the first. */
  current: number;
  open: boolean;
  onToggle(): void;
  onPick(entry: OutlineEntry): void;
}

/** The open file's headings under the file tree, the one the caret is in
 *  marked. One Tab stop, like the file tree: Up and Down, Home and End move
 *  between headings, Enter goes to one. */
export default function Outline({ entries, current, open, onToggle, onPick }: Props) {
  const list = useRef<HTMLOListElement>(null);
  const top = (entries ?? []).reduce((m, h) => Math.min(m, h.level), 9);
  /** The heading the keyboard is on; null: the Tab stop is the current heading. */
  const [cursor, setCursor] = useState<number | null>(null);
  const count = entries?.length ?? 0;
  const stop = cursor != null && cursor < count ? cursor : Math.max(0, Math.min(current, count - 1));
  const onKey = (e: KeyboardEvent<HTMLOListElement>) => {
    if (!count || e.altKey || e.ctrlKey || e.metaKey) return;
    const to = e.key === 'ArrowDown' ? Math.min(stop + 1, count - 1)
      : e.key === 'ArrowUp' ? Math.max(stop - 1, 0)
        : e.key === 'Home' ? 0 : e.key === 'End' ? count - 1 : null;
    if (to == null) return;
    e.preventDefault();
    setCursor(to);
    list.current?.querySelectorAll<HTMLElement>('[role="treeitem"]')[to]?.focus();
  };
  // The list does not move under a press: the release would land on another
  // heading, and the click on none.
  const pressed = useRef(false);
  const onPress = () => {
    pressed.current = true;
    const over = () => {
      for (const t of ['pointerup', 'pointercancel']) window.removeEventListener(t, over);
      setTimeout(() => { pressed.current = false; }); // the click comes after the release
    };
    for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, over);
  };
  useEffect(() => {
    if (pressed.current) return;
    list.current?.querySelector<HTMLElement>('.outline__item--current')?.scrollIntoView({ block: 'nearest' });
  }, [current, open]);
  return (
    <section className="outline" aria-label="Outline" data-testid="outline">
      <button type="button" className="outline__head" onClick={onToggle} aria-expanded={open} data-testid="outline-toggle">
        <span className={`outline__chev${open ? ' outline__chev--open' : ''}`} aria-hidden="true"><IconChevronRight /></span>
        Outline
      </button>
      {open && entries && (entries.length ? (
        <ol
          className="outline__list"
          ref={list}
          role="tree"
          aria-label="Sections"
          onKeyDown={onKey}
          onPointerDown={onPress}
          // leaving the list, the Tab stop goes back to the heading the caret is in
          onBlur={(e) => { if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setCursor(null); }}
        >
          {entries.map((h, i) => (
            <li key={`${h.line}:${i}`} role="none">
              <button
                type="button"
                role="treeitem"
                aria-level={h.level - top + 1}
                aria-selected={i === current}
                tabIndex={i === stop ? 0 : -1}
                onFocus={() => setCursor(i)}
                className={`outline__item${i === current ? ' outline__item--current' : ''}`}
                style={{ paddingLeft: 8 + (h.level - top) * 12 }}
                aria-current={i === current ? 'location' : undefined}
                title={`${h.title} · line ${h.line}`}
                onClick={() => onPick(h)}
                data-testid="outline-item"
                data-level={h.level}
              >
                {h.title}
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="outline__empty" data-testid="outline-empty">No sections in this file yet.</p>
      ))}
    </section>
  );
}
