import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useExitGhost } from '../exitGhost';
import { matchesShortcut, useShortcutLabel } from '../util/shortcuts';
import { idleSections, matchedRanges, pushRecent, rankCommands } from '../util/paletteRank';
import { lastInputWasKeyboard } from '../util/modality';
import { useDialogOpen } from '../util/dialogs';
import { safeStorage } from '../util/safeStorage';
import { fileIcon, IconBranch, IconDoc, IconFiles, IconPlus, IconSearch, IconSidebar } from './Icons';
import { useBackdropDismiss } from './Modal';

export interface Command {
  id: string;
  /** Verb and object ("Jump to source"); a qualifier goes in `detail`. */
  title: string;
  /** The shortcut, shown as a key cap. */
  hint?: string;
  /** A qualifier or state, right-aligned in quiet text ("Slower", "Current"); searched like keywords. */
  detail?: string;
  /** The 16px glyph before the title; else one for its section. */
  icon?: ReactNode;
  /** It flips a setting: listed once something is typed, never under Recent. */
  setting?: boolean;
  /** Destructive or acting on what is open: never listed before a query, never kept as recent. */
  noRecent?: boolean;
  /** The section it is listed under, a sentence-case heading ("Projects"). */
  group?: string;
  /** Other words it answers to; the title is always searched. */
  keywords?: string;
  /** The title is a file path: a long one is cut in the folders, never in
   *  the file name. */
  path?: boolean;
  run(): void;
}

interface Props {
  open: boolean;
  commands: Command[];
  onClose(): void;
  placeholder?: string;
  /** Section order before anything is typed. Sections not named follow in the order they first appear. */
  groupOrder?: string[];
  /** Rows a section shows before anything is typed; typing searches all of them. */
  idleSectionLimit?: number;
  /** Before anything is typed, only Recent (what was last chosen here, kept
   *  under `storageKey`, topped up from `fill`) and then `suggested`.
   *  Without it every section shows, in `groupOrder`. */
  idle?: { storageKey: string; suggested: string[]; fill?: string[]; skip?: string[] };
}

/** A section's glyph for commands that bring none of their own; without
 *  either the column stays empty, so titles still line up. */
const GROUP_ICON: Record<string, () => ReactNode> = {
  Projects: () => <IconDoc />,
  Project: () => <IconFiles />,
  View: () => <IconSidebar />,
  Git: () => <IconBranch />,
  Insert: () => <IconPlus />,
  New: () => <IconPlus />,
};
const iconFor = (c: Command) => c.icon ?? (c.path || c.group === 'Files' ? fileIcon(c.title, false) : (GROUP_ICON[c.group ?? '']?.() ?? null));

/** `text` with the letters in `ranges` (offset by `from` in the whole title) in bold. */
function Marked({ text, ranges, from = 0 }: { text: string; ranges: [number, number][]; from?: number }) {
  const out: ReactNode[] = [];
  let at = 0;
  for (const [a, b] of ranges) {
    const s = Math.max(a - from, at), e = Math.min(b - from, text.length);
    if (e <= s) continue;
    if (s > at) out.push(text.slice(at, s));
    out.push(<b key={s} className="palette__match">{text.slice(s, e)}</b>);
    at = e;
  }
  if (at < text.length) out.push(text.slice(at));
  return <>{out}</>;
}

/** The palette's visible door: a search field in the toolbar that names its shortcut. */
export function PaletteTrigger({ onOpen, label, shortLabel = 'Search' }: { onOpen(): void; label: string; shortLabel?: string }) {
  const keys = useShortcutLabel('palette');
  return (
    <button type="button" className="search-field palette-trigger" onClick={onOpen} data-testid="palette-open" aria-label={`${label} (${keys})`} aria-haspopup="dialog">
      <IconSearch />
      {/* a field too narrow for the whole label says the short one, never half of the long one */}
      <span className="palette-trigger__label palette-trigger__label--long" aria-hidden="true">{label}</span>
      <span className="palette-trigger__label palette-trigger__label--short" aria-hidden="true">{shortLabel}</span>
      <kbd className="kbd palette-trigger__kbd">{keys}</kbd>
    </button>
  );
}

/** The palette's shortcut (Mod+K unless changed in settings) toggles it from anywhere on the page. */
export function usePaletteHotkey(toggle: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!matchesShortcut(e, 'palette') || e.defaultPrevented) return;
      e.preventDefault();
      // Over another dialog the palette would open on top, and Escape would
      // then close the dialog underneath. The copy a closing dialog leaves
      // for its exit animation has no role.
      if (document.querySelector('[role="dialog"][aria-modal="true"]:not(.palette)')) return;
      toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle]);
}

/**
 * The command palette, in the ARIA 1.2 combobox pattern: focus stays in the
 * field and the highlighted result is its active descendant. Opened from the
 * keyboard it appears without animation; it is opened many times a day.
 */
export default function CommandPalette({ open, commands, onClose, placeholder = 'Type a command or file…', groupOrder, idleSectionLimit, idle }: Props) {
  const [query, setQuery] = useState('');
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const leave = useExitGhost();
  const backdrop = useBackdropDismiss(onClose);
  const listId = useId();
  const optionId = (i: number) => `${listId}-option-${i}`;

  const [wasOpen, setWasOpen] = useState(open);
  const [instant, setInstant] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    // Cleared here, not in the effect below: a letter typed before a later
    // render would be added to the last search.
    if (open) { setInstant(lastInputWasKeyboard()); setQuery(''); setSel(0); }
  }

  useEffect(() => {
    if (!open) return;
    returnTo.current = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    return () => {
      // Dismissed: back to where the palette was opened from. A command has
      // had focus put back before it ran (choose), and may have moved it since.
      const back = returnTo.current;
      returnTo.current = null;
      const active = document.activeElement;
      if (back?.isConnected && (!active || active === document.body)) back.focus({ preventScroll: true });
    };
  }, [open]);
  useDialogOpen(open);

  const recentKey = idle?.storageKey;
  // read when the palette opens: what was chosen the last time is in it
  const recent = useMemo(() => (open && recentKey ? safeStorage.getJSON<string[]>(recentKey, [], (v): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')) : []), [open, recentKey]);
  const sections = useMemo(() => {
    if (idle && !query.trim()) {
      const skip = new Set(idle.skip);
      return idleSections(commands, [...recent, ...(idle.fill ?? [])].filter((x) => !skip.has(x)), idle.suggested);
    }
    return rankCommands(commands, query, groupOrder, undefined, idle ? undefined : idleSectionLimit);
  }, [commands, query, groupOrder, idleSectionLimit, idle, recent]);
  const results = useMemo(() => sections.flatMap((s) => s.items), [sections]);

  // The list fades at its foot only while more is below.
  const [more, setMore] = useState(false);
  const measure = () => {
    const l = listRef.current;
    setMore(!!l && l.scrollTop + l.clientHeight < l.scrollHeight - 1);
  };
  useLayoutEffect(() => { if (open) measure(); }, [open, sections]);
  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open]);

  useEffect(() => { if (sel >= results.length) setSel(0); }, [results, sel]);

  useEffect(() => {
    listRef.current?.querySelector('[data-sel="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  if (!open) return null;

  const choose = (i: number) => {
    const cmd = results[i];
    if (!cmd) return;
    // Focus goes back first, so a command that opens something of its own
    // (a dialog, the formula editor) keeps the focus it moves there.
    const back = returnTo.current;
    returnTo.current = null;
    if (back?.isConnected) back.focus({ preventScroll: true });
    if (recentKey && !cmd.noRecent) safeStorage.setJSON(recentKey, pushRecent(recent, cmd.id));
    onClose();
    cmd.run();
  };

  const cut = (t: string) => t.lastIndexOf('/') + 1;
  const marks = (c: Command) => matchedRanges(query, c.title);
  let row = -1;
  return (
    <div
      ref={instant ? undefined : leave}
      className={`modal-backdrop${instant ? ' modal-backdrop--instant' : ''}`}
      {...backdrop}
      data-testid="command-palette"
    >
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette" onClick={(e) => e.stopPropagation()}>
        <div className="palette__field">
          <IconSearch className="palette__glass" />
          <input
            ref={inputRef}
            className="palette__input"
            placeholder={placeholder}
            value={query}
            role="combobox"
            aria-expanded={results.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={results[sel] ? optionId(sel) : undefined}
            aria-label="Search commands"
            autoComplete="off"
            spellCheck={false}
            data-testid="palette-input"
            onChange={(e) => { setQuery(e.target.value); setSel(0); }}
            onKeyDown={(e) => {
              // Enter that ends an IME composition picks the text, not a row
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, results.length - 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
              else if (e.key === 'Home' && e.ctrlKey) { e.preventDefault(); setSel(0); }
              else if (e.key === 'End' && e.ctrlKey) { e.preventDefault(); setSel(Math.max(results.length - 1, 0)); }
              else if (e.key === 'Enter') { e.preventDefault(); choose(sel); }
              else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
              // the field is the palette's only stop; Tab must not reach the page behind the scrim
              else if (e.key === 'Tab') e.preventDefault();
            }}
          />
        </div>
        {results.length === 0 && <div className="palette__empty" role="status">No matches</div>}
        <div className={`palette__list${more ? ' has-more' : ''}`} ref={listRef} role="listbox" id={listId} aria-label="Results" hidden={results.length === 0} onScroll={measure}>
          {sections.map((s, n) => {
            const headingId = `${listId}-group-${n}`;
            const rows = s.items.map((c) => {
              row += 1;
              const i = row;
              return (
                <div
                  key={c.id}
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === sel}
                  className={`palette__item${i === sel ? ' palette__item--sel' : ''}`}
                  data-sel={i === sel}
                  data-testid={`palette-item-${c.id}`}
                  // Only a pointer that moves picks a row: the list scrolling
                  // under a resting pointer must not steal the highlight.
                  onPointerMove={() => { if (i !== sel) setSel(i); }}
                  onClick={() => choose(i)}
                >
                  <span className="palette__icon" aria-hidden="true">{iconFor(c)}</span>
                  {c.path && c.title.includes('/')
                    ? (
                      <span className="palette__title palette__title--path" title={c.title}>
                        <span className="palette__dir"><Marked text={c.title.slice(0, cut(c.title))} ranges={marks(c)} /></span>
                        <span className="palette__base"><Marked text={c.title.slice(cut(c.title))} ranges={marks(c)} from={cut(c.title)} /></span>
                      </span>
                    )
                    : <span className="palette__title"><Marked text={c.title} ranges={marks(c)} /></span>}
                  {c.detail && <span className="palette__detail">{c.detail}</span>}
                  {c.hint && <kbd className="kbd palette__hint">{c.hint}</kbd>}
                </div>
              );
            });
            return s.group ? (
              <div key={s.group} role="group" aria-labelledby={headingId} className="palette__group">
                <div id={headingId} className="menu__label palette__label" aria-hidden="true">{s.group}</div>
                {rows}
              </div>
            ) : <Fragment key="">{rows}</Fragment>;
          })}
        </div>
        <div className="palette__foot" aria-hidden="true">
          <span><kbd className="kbd">↑</kbd><kbd className="kbd">↓</kbd> to choose</span>
          <span><kbd className="kbd">↵</kbd> to run</span>
          <span><kbd className="kbd">esc</kbd> to close</span>
        </div>
      </div>
    </div>
  );
}
