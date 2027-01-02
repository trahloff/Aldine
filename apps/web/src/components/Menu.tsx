import {
  useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode,
  type TouchEvent as ReactTouchEvent, type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import { IconCheck, IconChevronRight } from './Icons';
import ActionSheet from './ActionSheet';
import { useExitGhost } from '../exitGhost';
import { menuKey, placeMenu, typeahead, type MenuAnchor, type MenuPlacement } from '../util/menuModel';

/** One command. `checked` makes it one of a set of choices (radio) or an on/off switch (checkbox). */
export interface MenuAction {
  kind?: 'item';
  id: string;
  label: string;
  /** A word after the label, such as "Beta": read with it. */
  badge?: string;
  onSelect(): void;
  icon?: ReactNode;
  /** The command's keys, shown on the right. */
  shortcut?: string;
  /** Depth in an outline (0 for the top), drawn as an indent. */
  level?: number;
  /** What the command does, as a wrapping second line inside the item. */
  detail?: string;
  /** Destroys or removes something: drawn in the error colour. */
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  role?: 'radio' | 'checkbox';
  testId?: string;
  /** Choosing it leaves the menu open (it turns into a field in the next render). */
  keepOpen?: boolean;
  /** Icon buttons at the row's right edge, shown on hover or focus; Right arrow reaches them. */
  actions?: MenuRowAction[];
}

/** A command on one row: merge, delete. Drawn as a 24×24 icon button inside the row's highlight. */
export interface MenuRowAction {
  id: string;
  label: string;
  icon: ReactNode;
  onSelect(): void;
  testId?: string;
}

/** A text field in the menu, for the name of what an item makes: Enter submits, Escape
 *  goes back to the item, and the menu stays open for an error under the field. */
export interface MenuField {
  kind: 'field';
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  error?: string | null;
  /** Said quietly under the field when there is no error, e.g. how the input was changed. */
  note?: string | null;
  submitLabel: string;
  onChange(value: string): void;
  onSubmit(): void;
  onCancel(): void;
  testId?: string;
  submitTestId?: string;
  errorTestId?: string;
}

export interface MenuSubmenu {
  kind: 'submenu';
  id: string;
  label: string;
  items: MenuEntry[];
  icon?: ReactNode;
  disabled?: boolean;
  testId?: string;
}

export type MenuEntry =
  | MenuAction
  | MenuSubmenu
  | MenuField
  | { kind: 'separator'; id?: string }
  | { kind: 'label'; id?: string; label: string }
  /** Who or what the menu is about, above its items (an account's name and email). */
  | { kind: 'header'; id?: string; title: string; detail?: string | null; testId?: string }
  /** A line of advice that does nothing when chosen. Right after an item it is
   *  that item's description; `standalone` (or after a separator, or first)
   *  it stands on its own, like a group label ("Here now: …"). */
  | { kind: 'hint'; id?: string; label: string; testId?: string; standalone?: boolean };

export type MenuCloseReason = 'escape' | 'tab' | 'outside' | 'select';
export type { MenuAnchor };

const LONG_PRESS_MS = 500;
/** A finger that travels further than this is scrolling, not pressing. */
const LONG_PRESS_SLOP = 10;
const SUBMENU_OPEN_MS = 120;
/** Long enough to cross a neighbouring item on the way into an open submenu. */
const SUBMENU_CLOSE_MS = 250;
const TYPEAHEAD_MS = 500;

/** A phone: a menu opened by touch comes up as a sheet from the bottom edge (ActionSheet). */
const PHONE = '(max-width: 640px)';
export const sheetFits = () => typeof window !== 'undefined' && !!window.matchMedia?.(PHONE).matches;

const takesFocus = (e: MenuEntry) => e.kind !== 'separator' && e.kind !== 'label' && e.kind !== 'header' && e.kind !== 'hint';
const labelOf = (e: MenuEntry) => (e.kind !== 'field' && 'label' in e ? e.label : '');

interface Tree {
  instant: boolean;
  elements: Set<HTMLElement>;
  closeAll(reason: MenuCloseReason): void;
  select(item: MenuAction): void;
}

export interface MenuProps {
  items: MenuEntry[];
  anchor: MenuAnchor;
  /** The menu's accessible name, unless `labelledBy` names an element that has one. */
  label: string;
  labelledBy?: string;
  id?: string;
  testId?: string;
  /** Keyboard opens focus an item; a pointer opens the menu with nothing
   *  highlighted. `checked`: the chosen one of a set of choices, else the first. */
  initialFocus?: 'first' | 'last' | 'menu' | 'checked';
  /** Opened from the keyboard: no entrance or exit animation. */
  instant?: boolean;
  /** Focus goes back here when the menu closes. */
  returnFocus?: HTMLElement | null;
  /** A press on this element is not a press outside (the button that toggles the menu). */
  trigger?: HTMLElement | null;
  /** Mark the trigger with data-menu-open while the menu is open, for a
   *  card or row that shows it is what the menu acts on. */
  markTrigger?: boolean;
  className?: string;
  onClose(reason: MenuCloseReason): void;
}

/**
 * A menu in the ARIA menu pattern, drawn over the page: arrow keys, Home and
 * End, typeahead, Escape, Tab closes, one level of submenus, and placement
 * that flips to stay inside the window. Focus returns to `returnFocus` when
 * it closes. Usually opened through MenuButton or useContextMenu.
 */
export function Menu({ items, anchor, label, labelledBy, id, testId, initialFocus = 'first', instant = false, returnFocus, trigger, markTrigger = false, className, onClose }: MenuProps) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const closed = useRef(false);

  const tree = useMemo<Tree>(() => {
    const t: Tree = {
      instant,
      elements: new Set(),
      closeAll(reason) {
        if (closed.current) return;
        closed.current = true;
        const back = returnFocus;
        if (reason === 'outside') {
          // The press lands where it was aimed. Only when it landed on nothing
          // that takes focus does focus go back to where the menu came from.
          requestAnimationFrame(() => {
            const active = document.activeElement;
            if (back?.isConnected && (!active || active === document.body)) back.focus({ preventScroll: true });
          });
        } else {
          back?.focus({ preventScroll: true });
        }
        closeRef.current(reason);
      },
      select(item) {
        t.closeAll('select');
        item.onSelect();
      },
    };
    return t;
    // One tree per open menu: the props it reads are fixed while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // What the menu acts on shows it while the menu is open (a card, a tree row).
  useEffect(() => {
    if (!markTrigger) return;
    const on = trigger ?? returnFocus;
    on?.setAttribute('data-menu-open', '');
    return () => on?.removeAttribute('data-menu-open');
  }, [markTrigger, trigger, returnFocus]);

  useEffect(() => {
    const inside = (target: EventTarget | null) => target instanceof Node && [...tree.elements].some((el) => el.contains(target));
    const onDown = (e: PointerEvent) => {
      if (inside(e.target) || (trigger && e.target instanceof Node && trigger.contains(e.target))) return;
      tree.closeAll('outside');
    };
    // A scroll the page makes on its own (scroll anchoring after content
    // above changes height) leaves the trigger where it was: the menu stays.
    const from = (trigger ?? returnFocus)?.getBoundingClientRect();
    const onScroll = (e: Event) => {
      if (inside(e.target)) return;
      const now = (trigger ?? returnFocus)?.isConnected ? (trigger ?? returnFocus)!.getBoundingClientRect() : null;
      if (from && now && Math.abs(now.top - from.top) < 1 && Math.abs(now.left - from.left) < 1) return;
      tree.closeAll('outside');
    };
    // An on-screen keyboard that comes or goes changes only the height; the
    // menu's anchor moves only when the width does.
    let width = window.innerWidth;
    const onResize = () => { if (window.innerWidth !== width) tree.closeAll('outside'); width = window.innerWidth; };
    const onBlur = () => tree.closeAll('outside');
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('blur', onBlur);
    };
  }, [tree, trigger, returnFocus]);

  return (
    <MenuLevel
      tree={tree}
      depth={0}
      items={items}
      anchor={anchor}
      initialFocus={initialFocus}
      focusNonce={0}
      label={label}
      labelledBy={labelledBy}
      id={id}
      testId={testId}
      className={className}
      onCloseLevel={() => tree.closeAll('escape')}
    />
  );
}

interface LevelProps {
  tree: Tree;
  depth: number;
  items: MenuEntry[];
  anchor: MenuAnchor;
  initialFocus: 'first' | 'last' | 'menu' | 'checked' | 'none';
  /** Bumped by the parent to move focus into an already open submenu. */
  focusNonce: number;
  label: string;
  labelledBy?: string;
  id?: string;
  testId?: string;
  className?: string;
  onCloseLevel(): void;
  onPointerEnterLevel?(): void;
}

function MenuLevel({ tree, depth, items, anchor, initialFocus, focusNonce, label, labelledBy, id, testId, className, onCloseLevel, onPointerEnterLevel }: LevelProps) {
  const ownId = useId();
  const menuId = id ?? `menu${ownId}`;
  const ref = useRef<HTMLDivElement | null>(null);
  const leave = useExitGhost();
  const rows = useRef<(HTMLElement | null)[]>([]);
  /** A row that holds more than its item: one with actions, or a field. */
  const groups = useRef<(HTMLElement | null)[]>([]);
  const actionEls = useRef(new Map<number, (HTMLElement | null)[]>());
  /** The row to focus once the next render has drawn it (an item that became a field, and back). */
  const pending = useRef<number | null>(null);
  /** The row that has focus, by its place among the focusable ones. */
  const focusedAt = useRef(-1);
  const shownErrors = useRef(new Map<string, string>());
  const [place, setPlace] = useState<MenuPlacement | null>(null);
  const [sub, setSub] = useState<{ index: number; rect: DOMRect; outer: { left: number; right: number }; focus: 'first' | 'none'; nonce: number } | null>(null);
  const openTimer = useRef<{ index: number; id: number } | null>(null);
  const closeTimer = useRef<number | null>(null);
  const typed = useRef({ text: '', timer: 0 });

  const focusable = items.map((e, i) => (takesFocus(e) ? i : -1)).filter((i) => i >= 0);
  const current = () => {
    const a = document.activeElement;
    return focusable.findIndex((i) => rows.current[i] === a || (!!a && !!groups.current[i]?.contains(a)));
  };
  const focusRow = (n: number) => { if (n >= 0) rows.current[focusable[n]]?.focus(); };

  const cancelTimers = useCallback(() => {
    if (openTimer.current) { clearTimeout(openTimer.current.id); openTimer.current = null; }
    if (closeTimer.current !== null) { clearTimeout(closeTimer.current); closeTimer.current = null; }
  }, []);
  useEffect(() => () => { cancelTimers(); clearTimeout(typed.current.timer); }, [cancelTimers]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    tree.elements.add(el);
    // Layout size: the entrance animation scales the box while it is measured.
    setPlace(placeMenu(anchor, el.offsetWidth, el.offsetHeight, document.documentElement.clientWidth || window.innerWidth, clearOfToasts(window.innerHeight)));
    return () => { tree.elements.delete(el); };
    // Placed once, when it opens: a menu does not follow its anchor around.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    if (!place) return;
    if (initialFocus === 'first') focusRow(0);
    else if (initialFocus === 'checked') focusRow(Math.max(0, focusable.findIndex((i) => { const e = items[i]; return (e.kind === undefined || e.kind === 'item') && e.checked === true && e.role !== 'checkbox'; })));
    else if (initialFocus === 'last') focusRow(focusable.length - 1);
    else if (initialFocus === 'menu') ref.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place, focusNonce]);

  useLayoutEffect(() => {
    if (pending.current !== null) {
      const el = rows.current[pending.current];
      pending.current = null;
      el?.focus({ preventScroll: true });
    }
    // The focused row went with a new list: focus moves to the row before it, not to the page.
    if (current() < 0 && focusedAt.current >= 0 && document.activeElement === document.body) focusRow(Math.min(Math.max(0, focusedAt.current - 1), focusable.length - 1));
    focusedAt.current = current();
    // A field that gets an error keeps its text selected, to be typed over.
    items.forEach((e, i) => {
      if (e.kind !== 'field') return;
      const was = shownErrors.current.get(e.id);
      if (e.error && e.error !== was) {
        const input = rows.current[i];
        if (input instanceof HTMLInputElement) { input.focus({ preventScroll: true }); input.select(); }
      }
      if (e.error) shownErrors.current.set(e.id, e.error); else shownErrors.current.delete(e.id);
    });
  });

  const openSub = (index: number, focus: 'first' | 'none') => {
    const row = rows.current[index];
    if (!row) return;
    cancelTimers();
    const box = ref.current;
    const outer = box && place ? { left: place.left, right: place.left + box.offsetWidth } : (() => { const r = row.getBoundingClientRect(); return { left: r.left - 5, right: r.right + 5 }; })();
    setSub((s) => ({ index, rect: row.getBoundingClientRect(), outer, focus, nonce: (s?.nonce ?? 0) + 1 }));
  };
  const closeSub = () => {
    const at = sub?.index;
    cancelTimers();
    setSub(null);
    if (at !== undefined) rows.current[at]?.focus();
  };

  const activate = (index: number, fromKeyboard: boolean) => {
    const e = items[index];
    if (e.kind === 'submenu') { if (!e.disabled) openSub(index, fromKeyboard ? 'first' : 'none'); return; }
    if (e.kind === 'separator' || e.kind === 'label' || e.kind === 'header' || e.kind === 'hint' || e.kind === 'field' || e.disabled) return;
    if (e.keepOpen) { pending.current = index; e.onSelect(); return; }
    tree.select(e);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    // A submenu is drawn apart from its parent: its keys are its own.
    if (!ref.current?.contains(e.target as Node)) return;
    // F6 moves to the next pane: the menu closes first, and the key goes on to the page
    if (e.key === 'F6') { tree.closeAll('tab'); return; }
    const target = e.target as HTMLElement;
    // A field keeps its own keys: letters, Space, Home and End, Left and Right.
    const fieldAt = focusable.find((i) => items[i].kind === 'field' && !!groups.current[i]?.contains(target));
    if (fieldAt !== undefined) {
      const f = items[fieldAt] as MenuField;
      const onInput = target instanceof HTMLInputElement;
      if (e.nativeEvent.isComposing) return;
      if (e.key === 'Enter') {
        if (!onInput) return; // the button's own click
        e.preventDefault();
        e.stopPropagation();
        f.onSubmit();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        pending.current = fieldAt;
        f.onCancel();
        return;
      }
      // between the field and its button; past either end the menu closes, as Tab does anywhere in it
      if (e.key === 'Tab' && onInput !== e.shiftKey) return;
      if (e.key !== 'Tab' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    }
    const at = current();
    const entry = at >= 0 ? items[focusable[at]] : null;
    const acts = entry && (entry.kind === undefined || entry.kind === 'item') ? entry.actions : undefined;
    if (acts?.length) {
      const els = actionEls.current.get(focusable[at]) ?? [];
      const k = els.findIndex((el) => el === document.activeElement);
      const move = (el: HTMLElement | null | undefined) => { e.preventDefault(); e.stopPropagation(); el?.focus({ preventScroll: true }); };
      if (e.key === 'ArrowRight') { move(els[Math.min(k + 1, els.length - 1)]); return; }
      if (e.key === 'ArrowLeft' && k >= 0) { move(k > 0 ? els[k - 1] : rows.current[focusable[at]]); return; }
      if ((e.key === 'Enter' || (e.key === ' ' && !typed.current.text)) && k >= 0) {
        e.preventDefault();
        e.stopPropagation();
        tree.closeAll('select');
        acts[k].onSelect();
        return;
      }
    }
    const action = menuKey(e, {
      count: focusable.length,
      index: at,
      isSubmenu: depth > 0,
      onSubmenuItem: entry?.kind === 'submenu' && !entry.disabled,
      typing: typed.current.text.length > 0,
    });
    if (!action) return;
    if (action.type === 'close' && action.reason === 'tab') {
      // No preventDefault: focus is back on the trigger, and Tab moves on from there.
      tree.closeAll('tab');
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    switch (action.type) {
      case 'focus': if (sub) setSub(null); focusRow(action.index); break;
      case 'activate': activate(focusable[at], true); break;
      case 'open-submenu': openSub(focusable[at], 'first'); break;
      case 'close-submenu': onCloseLevel(); break;
      case 'close': tree.closeAll(action.reason); break;
      case 'typeahead': {
        const t = typed.current;
        clearTimeout(t.timer);
        t.text += action.char;
        t.timer = window.setTimeout(() => { t.text = ''; }, TYPEAHEAD_MS);
        const hit = typeahead(focusable.map((i) => labelOf(items[i])), at, t.text);
        if (hit >= 0) { if (sub) setSub(null); focusRow(hit); }
        break;
      }
    }
  };

  // Only a pointer that moves highlights a row, so a menu that opens under a
  // resting pointer does not pick whatever happens to be beneath it.
  const onRowPointerMove = (index: number, e: ReactPointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') return;
    const row = rows.current[index];
    if (row && document.activeElement !== row) row.focus({ preventScroll: true });
    const entry = items[index];
    if (entry.kind === 'submenu' && !entry.disabled) {
      if (closeTimer.current !== null) { clearTimeout(closeTimer.current); closeTimer.current = null; }
      if (sub?.index === index || openTimer.current?.index === index) return;
      if (openTimer.current) clearTimeout(openTimer.current.id);
      openTimer.current = { index, id: window.setTimeout(() => { openTimer.current = null; openSub(index, 'none'); }, SUBMENU_OPEN_MS) };
      return;
    }
    if (openTimer.current) { clearTimeout(openTimer.current.id); openTimer.current = null; }
    if (sub && closeTimer.current === null) {
      closeTimer.current = window.setTimeout(() => { closeTimer.current = null; setSub(null); }, SUBMENU_CLOSE_MS);
    }
  };

  // The check column only where it will hold a check: an on/off item, or a
  // set of choices with one chosen. A set with none chosen here (overflowed
  // panels while another panel shows) would leave an empty gutter.
  const hasCheck = items.some((e) => (e.kind === undefined || e.kind === 'item') && e.checked !== undefined && (e.checked || e.role === 'checkbox'));
  const hasIcon = items.some((e) => 'icon' in e && !!e.icon);
  const rowId = (i: number) => `${menuId}-row-${i}`;
  // A hint is not an item: right after one, it describes it.
  const hintFor = new Map<number, string>();
  items.forEach((e, i) => {
    if (e.kind !== 'hint' || e.standalone) return;
    let j = i - 1;
    while (j >= 0 && items[j].kind === 'hint') j--;
    if (j >= 0 && takesFocus(items[j])) hintFor.set(j, [hintFor.get(j), rowId(i)].filter(Boolean).join(' '));
  });

  const body = items.map((e, i) => {
    if (e.kind === 'separator') return <div key={e.id ?? `sep-${i}`} role="separator" className="menu__sep" />;
    if (e.kind === 'label') return <div key={e.id ?? `label-${i}`} role="presentation" className="menu__label">{e.label}</div>;
    if (e.kind === 'header') {
      return (
        <div key={e.id ?? `header-${i}`} role="presentation" className="menu__header" data-testid={e.testId}>
          <span className="menu__header-title">{e.title}</span>
          {e.detail && <span className="menu__header-detail">{e.detail}</span>}
        </div>
      );
    }
    if (e.kind === 'field') {
      const errId = `${rowId(i)}-error`;
      return (
        <div key={e.id} role="none" className="menu__field" ref={(el) => { groups.current[i] = el; }}>
          <div className="menu__field-row">
            <input
              ref={(el) => { rows.current[i] = el; }}
              id={rowId(i)}
              className="input"
              aria-label={e.label}
              placeholder={e.placeholder}
              value={e.value}
              spellCheck={false}
              autoComplete="off"
              aria-invalid={e.error ? true : undefined}
              aria-describedby={e.error || e.note ? errId : undefined}
              data-testid={e.testId}
              onChange={(ev) => e.onChange(ev.target.value)}
            />
            <button type="button" className="btn btn--small" onClick={e.onSubmit} data-testid={e.submitTestId}>{e.submitLabel}</button>
          </div>
          {e.error
            ? <p id={errId} className="menu__error" role="alert" data-testid={e.errorTestId}>{e.error}</p>
            : <p id={errId} className="menu__note" aria-live="polite" data-testid={e.testId && `${e.testId}-note`}>{e.note}</p>}
        </div>
      );
    }
    const common = {
      id: rowId(i),
      ref: (el: HTMLElement | null) => { rows.current[i] = el; },
      tabIndex: -1,
      onPointerMove: (ev: ReactPointerEvent<HTMLElement>) => onRowPointerMove(i, ev),
      onClick: () => activate(i, false),
      'aria-describedby': hintFor.get(i),
      'data-testid': e.testId,
    };
    if (e.kind === 'hint') {
      return (
        <div key={e.id ?? `hint-${i}`} id={rowId(i)} role="presentation" className="menu__item menu__item--hint" data-testid={e.testId}>
          <span className="menu__text">{e.label}</span>
        </div>
      );
    }
    const detail = e.kind !== 'submenu' ? e.detail : undefined;
    const text = e.kind !== 'submenu' && e.badge ? <>{e.label} <span className="badge">{e.badge}</span></> : e.label;
    const lead = (
      <>
        {hasCheck && <span className="menu__check" aria-hidden="true">{e.kind !== 'submenu' && e.checked ? <IconCheck /> : null}</span>}
        {hasIcon && <span className="menu__icon" aria-hidden="true">{e.icon}</span>}
        {detail ? (
          <span className="menu__stack">
            <span className="menu__text" id={`${rowId(i)}-label`}>{text}</span>
            <span className="menu__detail" id={`${rowId(i)}-detail`}>{detail}</span>
          </span>
        ) : <span className="menu__text" data-level={e.kind !== 'submenu' && e.level ? Math.min(e.level, 3) : undefined}>{text}</span>}
      </>
    );
    if (e.kind === 'submenu') {
      const open = sub?.index === i;
      return (
        <div
          key={e.id}
          {...common}
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-disabled={e.disabled || undefined}
          className={`menu__item${open ? ' menu__item--open' : ''}`}
        >
          {lead}
          <span className="menu__chev" aria-hidden="true"><IconChevronRight /></span>
        </div>
      );
    }
    const role = e.checked === undefined ? 'menuitem' : e.role === 'checkbox' ? 'menuitemcheckbox' : 'menuitemradio';
    const acts = e.actions?.length ? e.actions : null;
    const actsId = acts ? `${rowId(i)}-actions` : undefined;
    const described = [...(detail ? [`${rowId(i)}-detail`] : []), hintFor.get(i), actsId].filter(Boolean).join(' ') || undefined;
    const row = (
      <div
        key={e.id}
        {...common}
        role={role}
        aria-checked={e.checked === undefined ? undefined : e.checked}
        aria-disabled={e.disabled || undefined}
        aria-labelledby={detail ? `${rowId(i)}-label` : undefined}
        aria-describedby={described}
        className={`menu__item${e.danger ? ' menu__item--danger' : ''}`}
      >
        {lead}
        {e.shortcut && <span className="menu__hint">{e.shortcut}</span>}
        {acts && <span id={actsId} hidden>Press Right arrow for: {acts.map((a) => a.label).join('; ')}</span>}
      </div>
    );
    if (!acts) return row;
    return (
      <div key={e.id} role="none" className="menu__row" style={{ '--menu-actions': acts.length } as CSSProperties} ref={(el) => { groups.current[i] = el; }}>
        {row}
        <span role="none" className="menu__actions">
          {acts.map((a, k) => (
            <div
              key={a.id}
              role="menuitem"
              tabIndex={-1}
              aria-label={a.label}
              data-tip={a.label}
              className="menu__action"
              data-testid={a.testId}
              ref={(el) => { const list = actionEls.current.get(i) ?? []; list[k] = el; actionEls.current.set(i, list); }}
              onPointerMove={(ev) => { if (ev.pointerType !== 'touch' && document.activeElement !== ev.currentTarget) ev.currentTarget.focus({ preventScroll: true }); }}
              onClick={() => { tree.closeAll('select'); a.onSelect(); }}
            >
              {a.icon}
            </div>
          ))}
        </span>
      </div>
    );
  });

  const subEntry = sub ? items[sub.index] : null;

  const panel = (
    <div
      ref={(el) => { ref.current = el; if (!tree.instant) leave(el); }}
      role="menu"
      id={menuId}
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      aria-orientation="vertical"
      tabIndex={-1}
      className={`menu menu--floating${className ? ` ${className}` : ''}`}
      data-instant={tree.instant || undefined}
      data-testid={testId}
      style={place
        ? { left: place.left, top: place.top, maxHeight: place.maxHeight, transformOrigin: place.origin }
        : { left: 0, top: 0, visibility: 'hidden' }}
      onKeyDown={onKeyDown}
      onFocus={() => { focusedAt.current = current(); }}
      onPointerEnter={() => { cancelTimers(); onPointerEnterLevel?.(); }}
      onPointerLeave={(e) => {
        // Leaving the menu takes the highlight along, unless it went into the open submenu.
        // A field being typed in keeps the caret.
        if (e.pointerType !== 'touch' && !sub && ref.current?.contains(document.activeElement) && !(document.activeElement instanceof HTMLInputElement)) ref.current.focus({ preventScroll: true });
      }}
      onContextMenu={(e: ReactMouseEvent) => e.preventDefault()}
    >
      {body}
    </div>
  );

  return (
    <>
      {createPortal(panel, document.body)}
      {sub && subEntry?.kind === 'submenu' && (
        <MenuLevel
          key={sub.index}
          tree={tree}
          depth={depth + 1}
          items={subEntry.items}
          anchor={{ type: 'rect', rect: sub.rect, outer: sub.outer, placement: 'right-start' }}
          initialFocus={sub.focus}
          focusNonce={sub.nonce}
          label={subEntry.label}
          labelledBy={rowId(sub.index)}
          testId={subEntry.testId ? `${subEntry.testId}-menu` : undefined}
          className={className}
          onCloseLevel={closeSub}
          onPointerEnterLevel={cancelTimers}
        />
      )}
    </>
  );
}

type Placement = 'bottom-start' | 'bottom-end';

/** The height a menu may use: above the toasts on screen at the bottom, so
 *  one that would open over them opens upwards instead. */
function clearOfToasts(vh: number): number {
  const toasts = document.querySelector('.toasts');
  if (!toasts?.childElementCount) return vh;
  const top = toasts.getBoundingClientRect().top;
  // a window too short to leave a menu room above them keeps its full height
  return top > vh / 2 ? Math.min(vh, top) : vh;
}

/**
 * A button that opens a menu: click, Enter or Space opens it, ArrowDown
 * opens it on its first item and ArrowUp on its last. A pointer click opens
 * it with nothing highlighted; the arrow keys then start at either end.
 */
export function MenuButton({
  items, label, children, className = 'btn', testId, menuTestId, placement = 'bottom-start', tip, ariaLabel, disabled, busy, focusChecked, menuClassName, tabIndex, sheetTitle, role, selected, ariaHidden, markTrigger, id, live,
}: {
  items: MenuEntry[] | (() => MenuEntry[]);
  /** An open menu takes up items that arrive later; else it keeps those it opened with. */
  live?: boolean;
  /** The menu's name for assistive tech when the button's own text does not name it. */
  label: string;
  children: ReactNode;
  className?: string;
  testId?: string;
  menuTestId?: string;
  placement?: Placement;
  /** The button's tooltip (Tooltip.tsx). */
  tip?: string;
  ariaLabel?: string;
  disabled?: boolean;
  /** Working on the last choice: the menu does not open, but the button keeps
   *  focus (a disabled one would drop it onto the page). */
  busy?: boolean;
  /** A keyboard open starts at the checked item (a role menu), not the first. */
  focusChecked?: boolean;
  menuClassName?: string;
  /** -1 keeps the button off the Tab order where a roving item already reaches its menu. */
  tabIndex?: number;
  id?: string;
  /** Given, a tap on a phone opens the menu as a sheet with this title. */
  sheetTitle?: string;
  /** A tab whose menu holds further tabs: `selected` while it shows one of them. */
  role?: 'tab';
  selected?: boolean;
  /** The button carries data-menu-open while its menu is open (Menu's markTrigger). */
  markTrigger?: boolean;
  /** Out of the accessibility tree, beside an item that opens the same menu
   *  with Shift+F10 (a tree's row, whose tree may hold nothing but rows). */
  ariaHidden?: boolean;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  const ownId = useId();
  const btnId = id ?? ownId;
  const menuId = useId();
  const lastPointer = useRef('');
  const [open, setOpen] = useState<{ items: MenuEntry[]; rect: DOMRect; focus: 'first' | 'last' | 'menu' | 'checked'; keyboard: boolean; sheet: boolean } | null>(null);
  const now = () => (typeof items === 'function' ? items() : items);
  const show = (focus: 'first' | 'last' | 'menu', keyboard: boolean) => {
    if (!btn.current || busy) return;
    const sheet = !keyboard && sheetTitle !== undefined && lastPointer.current === 'touch' && sheetFits();
    setOpen({ items: now(), rect: btn.current.getBoundingClientRect(), focus: focusChecked && focus === 'first' ? 'checked' : focus, keyboard, sheet });
  };
  return (
    <>
      <button
        ref={btn}
        id={btnId}
        type="button"
        className={className}
        role={role}
        aria-selected={role === 'tab' ? !!selected : undefined}
        aria-haspopup="menu"
        aria-expanded={!!open}
        aria-controls={open ? menuId : undefined}
        aria-label={ariaLabel}
        aria-hidden={ariaHidden || undefined}
        data-tip={tip}
        disabled={disabled}
        aria-disabled={busy || undefined}
        aria-busy={busy || undefined}
        tabIndex={tabIndex}
        data-testid={testId}
        // A click from Enter or Space has no pointer position (detail 0).
        onPointerDown={(e) => { lastPointer.current = e.pointerType; }}
        onClick={(e) => (open ? setOpen(null) : show(e.detail === 0 ? 'first' : 'menu', e.detail === 0))}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          show(e.key === 'ArrowDown' ? 'first' : 'last', true);
        }}
      >
        {children}
      </button>
      {open?.sheet && <ActionSheet label={label} title={sheetTitle} items={live ? now() : open.items} testId={menuTestId} onClose={() => setOpen(null)} />}
      {open && !open.sheet && (
        <Menu
          items={live ? now() : open.items}
          anchor={{ type: 'rect', rect: open.rect, placement }}
          label={label}
          labelledBy={ariaLabel ? undefined : btnId}
          id={menuId}
          testId={menuTestId}
          initialFocus={open.focus}
          instant={open.keyboard}
          returnFocus={btn.current}
          trigger={btn.current}
          markTrigger={markTrigger}
          className={menuClassName}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

/** How long after a long press is released its click may still arrive. */
const RELEASE_CLICK_MS = 350;

/** Swallows the click that ends a long press on `pressed`, which would otherwise activate it. A click elsewhere (the menu that opened) goes through. */
function swallowClickOnRelease(pressed: Element): void {
  const stop = (e: Event) => { if (e.target instanceof Node && pressed.contains(e.target)) { e.preventDefault(); e.stopPropagation(); } };
  const release = () => {
    window.removeEventListener('pointerup', release, true);
    window.removeEventListener('pointercancel', release, true);
    setTimeout(() => window.removeEventListener('click', stop, true), RELEASE_CLICK_MS);
  };
  window.addEventListener('click', stop, true);
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
}

/** Under (or over) the pressed element, not under the finger that pressed it. */
function besideElement(el: HTMLElement): MenuAnchor {
  return { type: 'rect', rect: el.getBoundingClientRect(), placement: 'bottom-start' };
}

/**
 * A context menu for any element: right-click (or Control-click), a 500ms
 * long press on touch, and Shift+F10 or the Menu key. Spread
 * `bind(() => items)` onto the element and render `element`.
 */
export function useContextMenu({ label, testId, className, markTrigger }: { label: string; testId?: string; className?: string; markTrigger?: boolean }) {
  const [state, setState] = useState<{ items: MenuEntry[]; anchor: MenuAnchor; trigger: HTMLElement; keyboard: boolean; sheet?: string | null } | null>(null);
  const press = useRef<{ timer: number; x: number; y: number; fired: boolean } | null>(null);

  const endPress = () => {
    if (press.current) clearTimeout(press.current.timer);
  };

  /** `sheetTitle`: a long press on a phone opens the menu as a sheet with this title. */
  const bind = useCallback((getItems: () => MenuEntry[], sheetTitle?: string) => ({
    'data-context-menu': '',
    onContextMenu(e: ReactMouseEvent<HTMLElement>) {
      e.preventDefault();
      const p = press.current;
      if (p?.fired) return; // the long press already opened it
      if (p) {
        // A touch browser's own long press (Android): the same as ours.
        endPress();
        p.fired = true;
        swallowClickOnRelease(e.currentTarget);
        setState({ items: getItems(), anchor: besideElement(e.currentTarget), trigger: e.currentTarget, keyboard: false, sheet: sheetTitle !== undefined && sheetFits() ? sheetTitle : null });
        return;
      }
      setState({ items: getItems(), anchor: { type: 'point', x: e.clientX, y: e.clientY }, trigger: e.currentTarget, keyboard: false });
    },
    onKeyDown(e: ReactKeyboardEvent<HTMLElement>) {
      if (!(e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) return;
      e.preventDefault();
      const r = e.currentTarget.getBoundingClientRect();
      setState({ items: getItems(), anchor: { type: 'rect', rect: r, placement: 'bottom-start' }, trigger: e.currentTarget, keyboard: true });
    },
    onPointerDown(e: ReactPointerEvent<HTMLElement>) {
      endPress();
      press.current = null;
      if (e.pointerType === 'mouse' || !e.isPrimary) return;
      const el = e.currentTarget;
      const { clientX: x, clientY: y } = e;
      const p = { x, y, fired: false, timer: 0 };
      p.timer = window.setTimeout(() => {
        p.fired = true;
        swallowClickOnRelease(el);
        setState({ items: getItems(), anchor: besideElement(el), trigger: el, keyboard: false, sheet: sheetTitle !== undefined && sheetFits() ? sheetTitle : null });
      }, LONG_PRESS_MS);
      press.current = p;
    },
    onPointerMove(e: ReactPointerEvent<HTMLElement>) {
      const p = press.current;
      if (p && !p.fired && Math.hypot(e.clientX - p.x, e.clientY - p.y) > LONG_PRESS_SLOP) { endPress(); press.current = null; }
    },
    onPointerUp() {
      if (press.current && !press.current.fired) { endPress(); press.current = null; }
    },
    onPointerCancel() {
      if (press.current && !press.current.fired) { endPress(); press.current = null; }
    },
    onTouchEnd(e: ReactTouchEvent<HTMLElement>) {
      // A cancelled touchend is one the browser makes no click of.
      if (press.current?.fired && e.cancelable) e.preventDefault();
    },
  }), []);

  useEffect(() => () => endPress(), []);

  const element = state?.sheet != null ? (
    <ActionSheet label={label} title={state.sheet} items={state.items} testId={testId} onClose={() => setState(null)} />
  ) : state ? (
    <Menu
      items={state.items}
      anchor={state.anchor}
      label={label}
      testId={testId}
      className={className}
      initialFocus={state.keyboard ? 'first' : 'menu'}
      instant={state.keyboard}
      returnFocus={state.trigger}
      markTrigger={markTrigger}
      onClose={() => setState(null)}
    />
  ) : null;

  return { bind, element, open: !!state, close: () => setState(null) };
}
