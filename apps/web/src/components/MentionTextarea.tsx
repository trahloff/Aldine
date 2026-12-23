import { forwardRef, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent, type TextareaHTMLAttributes } from 'react';
import { flushSync } from 'react-dom';
import type { Person } from '../api';

/** The ids of the people whose `@Name` the text carries: what a comment or a
 *  reply mentions. The server checks the same thing again. */
export function mentionsIn(text: string, people: Person[]): string[] {
  const names = nameAt(people);
  if (!names) return [];
  const found = new Set(text.normalize('NFC').match(names));
  return people.filter((p) => found.has(`@${p.name.normalize('NFC')}`)).map((p) => p.id);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** `@Name` of one of `people` in NFC text: a whole name (not "@Al" inside
 *  "@Alice"), and the longest that fits. The server has the same rule (people.ts). */
const nameAt = (people: Person[]) => {
  const names = people.map((p) => p.name.normalize('NFC')).filter(Boolean).sort((a, b) => b.length - a.length);
  return names.length ? new RegExp(`(@(?:${names.map(escape).join('|')})(?![\\p{L}\\p{N}\\p{M}]))`, 'gu') : null;
};

/** The `@query` the caret is in, or null: an @ at the start or after a space,
 *  then at most three words without a line break. */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const m = /(^|\s)@([^\s@][^@\n]{0,40}|)$/.exec(text.slice(0, caret));
  if (!m || m[2].split(' ').length > 3) return null;
  return { start: caret - m[2].length - 1, query: m[2] };
}

/** People whose name, or a word of it, starts with `query`. */
export function matchPeople(people: Person[], query: string, max = 6): Person[] {
  const q = query.toLowerCase();
  return people.filter((p) => {
    const n = p.name.toLowerCase();
    return n.startsWith(q) || n.split(/\s+/).some((w) => w.startsWith(q));
  }).slice(0, max);
}

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & {
  value: string;
  onValue(text: string): void;
  /** Who @ offers; empty turns the menu off. */
  people: Person[];
};

/** A textarea where typing @ offers the project's people. Arrow keys move,
 *  Enter or Tab inserts `@Name`, Escape closes the menu (not the dialog). */
const MentionTextarea = forwardRef<HTMLTextAreaElement, Props>(function MentionTextarea({ value, onValue, people, onKeyDown, className, ...rest }, ref) {
  const inner = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => inner.current!);
  const [at, setAt] = useState<{ start: number; query: string } | null>(null);
  const [sel, setSel] = useState(0);
  const [dismissed, setDismissed] = useState<number | null>(null);
  /** The name picked last, while the text still has it there: what follows it is the sentence, not more of a name. */
  const [picked, setPicked] = useState<{ start: number; name: string } | null>(null);
  const listId = useId();
  const done = !!at && !!picked && picked.start === at.start && at.query.startsWith(`${picked.name} `);
  const options = at && people.length && dismissed !== at.start && !done ? matchPeople(people, at.query) : [];
  const open = options.length > 0;
  const menu = useRef<HTMLDivElement>(null);
  /** The menu opens above the text: below it there is no room. */
  const [up, setUp] = useState(false);
  const place = () => {
    const box = inner.current?.parentElement;
    if (!box || !menu.current) return;
    let top = 0;
    let bottom = window.visualViewport?.height ?? window.innerHeight;
    for (let el = box.parentElement; el && el !== document.body; el = el.parentElement) {
      if (getComputedStyle(el).overflowY === 'visible') continue;
      const r = el.getBoundingClientRect();
      top = Math.max(top, r.top);
      bottom = Math.min(bottom, r.bottom);
    }
    const r = box.getBoundingClientRect();
    const below = bottom - r.bottom;
    setUp(below < menu.current.offsetHeight + 4 && r.top - top > below);
  };
  useLayoutEffect(() => { if (open) place(); }, [open, options.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const track = (text: string, caret: number) => {
    const q = mentionQuery(text, caret);
    setAt(q);
    if (!q || q.start !== at?.start) setDismissed(null);
    if (picked && !text.startsWith(`@${picked.name} `, picked.start)) setPicked(null);
    setSel(0);
  };
  const insert = (p: Person) => {
    const el = inner.current;
    if (!el || !at) return;
    const caret = el.selectionStart;
    const next = `${value.slice(0, at.start)}@${p.name} ${value.slice(caret)}`;
    const pos = at.start + p.name.length + 2;
    // Drawn before this returns: the next key may come before the next frame,
    // and a value set by React leaves the caret at its end.
    flushSync(() => {
      el.focus();
      el.setSelectionRange(at.start, caret);
      // as typed, so that Undo takes it back; where the browser does not do it, the value is set
      if (!document.execCommand('insertText', false, `@${p.name} `)) onValue(next);
      setAt(null);
      setPicked({ start: at.start, name: p.name });
    });
    el.setSelectionRange(pos, pos);
  };
  const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (open && !e.nativeEvent.isComposing) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setSel((i) => (i + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
        return;
      }
      if ((e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.shiftKey) || e.key === 'Tab') {
        e.preventDefault();
        insert(options[Math.min(sel, options.length - 1)]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setDismissed(at!.start);
        return;
      }
    }
    onKeyDown?.(e);
  };

  return (
    // the reply box grows when it takes the caret, which takes room from below it
    <div className="mention-box" onTransitionEnd={place}>
      <textarea
        {...rest}
        ref={inner}
        className={className}
        value={value}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${sel}` : undefined}
        onChange={(e) => { onValue(e.target.value); track(e.target.value, e.target.selectionStart); }}
        onSelect={(e) => track(e.currentTarget.value, e.currentTarget.selectionStart)}
        onBlur={(e) => { rest.onBlur?.(e); setTimeout(() => setAt(null), 120); }}
        onKeyDown={keys}
      />
      {open && (
        <div ref={menu} className={`mention-menu${up ? ' mention-menu--up' : ''}`} role="listbox" id={listId} aria-label="People to mention" data-testid="mention-menu">
          {options.map((p, i) => (
            <div key={p.id} id={`${listId}-${i}`} role="option" aria-selected={i === sel}
              className={`mention-menu__item${i === sel ? ' mention-menu__item--sel' : ''}`}
              data-testid="mention-option"
              onMouseDown={(e) => { e.preventDefault(); insert(p); }}>
              {p.name}
            </div>
          ))}
        </div>
      )}
    </div>
  );
});
export default MentionTextarea;

/** `text` cut at each `@Name`; `marked` where that is someone it mentions. */
export function mentionParts(text: string, mentions: string[] | undefined, people: Person[]): Array<{ text: string; marked: boolean }> {
  const marked = new Set(people.filter((p) => mentions?.includes(p.id)).map((p) => `@${p.name.normalize('NFC')}`));
  const names = marked.size ? nameAt(people) : null;
  if (!names) return [{ text, marked: false }];
  // split puts the names at the odd places
  return text.normalize('NFC').split(names).map((s, i) => ({ text: s, marked: i % 2 === 1 && marked.has(s) }));
}

/** Comment text with each `@Name` of the people it mentions marked. */
export function MentionText({ text, mentions, people }: { text: string; mentions?: string[]; people: Person[] }) {
  return <>{mentionParts(text, mentions, people).map((s, i) => (s.marked ? <span key={i} className="mention" data-testid="mention">{s.text}</span> : s.text))}</>;
}
