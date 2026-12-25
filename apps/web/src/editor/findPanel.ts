import { EditorSelection, EditorState, Prec, type Extension, type StateEffect } from '@codemirror/state';
import { EditorView, runScopeHandlers, showDialog, type Command, type KeyBinding, type Panel, type ViewUpdate } from '@codemirror/view';
import {
  closeSearchPanel, findNext, findPrevious, getSearchQuery, gotoLine, openSearchPanel, replaceAll, replaceNext, search, searchKeymap,
  SearchQuery, searchPanelOpen, selectMatches, setSearchQuery,
} from '@codemirror/search';
import { tip } from '../components/Tooltip';
import { crowdsCount } from '../util/findFit';
import { matchesChord } from '../util/shortcuts';
import { safeStorage } from '../util/safeStorage';
import { jumpEffects } from './jumpHold';

/** Match case, whole word and regex: the project search panel's key, so both finds share them. */
const TOGGLES = 'aldine.search';

/** The last query of any file's Find: a pane is rebuilt for every file, its search state with it. */
let lastQuery: SearchQuery | null = null;

function storedToggles(): { caseSensitive: boolean; wholeWord: boolean; regexp: boolean } {
  const v = safeStorage.getJSON<{ case?: unknown; word?: unknown; regex?: unknown } | null>(TOGGLES, {});
  return { caseSensitive: v?.case === true, wholeWord: v?.word === true, regexp: v?.regex === true };
}

function remember(query: SearchQuery): void {
  lastQuery = query;
  const t = storedToggles();
  if (t.caseSensitive !== query.caseSensitive || t.wholeWord !== query.wholeWord || t.regexp !== query.regexp) {
    safeStorage.setJSON(TOGGLES, { case: query.caseSensitive, word: query.wholeWord, regex: query.regexp });
  }
}

const literal = (q: SearchQuery) => new SearchQuery({
  search: q.search, replace: q.replace, caseSensitive: q.caseSensitive, regexp: q.regexp, wholeWord: q.wholeWord, test: q.test, literal: true,
});

/**
 * Every query is literal, as in project search: unquoted, `\noindent` looks
 * for a newline and a replacement `\textit` writes a tab. The panel builds
 * each query it commits without `literal`, so search()'s option alone is
 * lost at the first keystroke; the literal copy comes last and wins.
 * (SearchQuery.eq ignores `literal`, so the panel does not answer it.)
 */
const literalQueries = EditorState.transactionExtender.of((tr) => {
  const loose = tr.effects.filter((e): e is StateEffect<SearchQuery> => e.is(setSearchQuery) && !e.value.literal);
  return loose.length ? { effects: loose.map((e) => setSearchQuery.of(literal(e.value))) } : null;
});

const rememberQuery = EditorView.updateListener.of((u) => {
  for (const tr of u.transactions) for (const e of tr.effects) if (e.is(setSearchQuery)) remember(e.value);
});

const findPhrases = EditorState.phrases.of({
  close: 'Close',
  go: 'Go',
});

/**
 * The find colours of theme.css, shared with the PDF: every match a yellow
 * wash, the current one solid with dark ink in both themes. The syntax colours
 * are too pale on the wash, so a match is in the text colour.
 */
export const matchTheme = {
  '.cm-searchMatch': { backgroundColor: 'var(--find)', borderRadius: 'var(--radius-mark)', color: 'var(--text)' },
  '.cm-searchMatch *': { color: 'inherit' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'var(--find-current)', color: 'var(--find-current-ink)' },
};

/**
 * Go to line is still CodeMirror's dialog: its field and button styles are
 * for a light page (a white field under the panel's near-white text in the
 * dark theme) and 70% of the editor's size, which iOS zooms in on. Find is
 * the pill below, styled in app.css with the PDF's.
 */
const findTheme = EditorView.theme({
  '.cm-textfield': {
    height: 'var(--control-m)', padding: '0 8px', verticalAlign: 'middle',
    border: '1px solid var(--hairline-strong)', borderRadius: 'var(--radius-sm)',
    backgroundColor: 'var(--bg-panel)', color: 'var(--text)', caretColor: 'var(--text)',
    fontFamily: 'var(--font-mono)', fontSize: 'var(--text-m)',
  },
  '.cm-textfield::placeholder': { color: 'var(--text-3)' },
  '.cm-textfield:focus': { outline: 'none', borderColor: 'var(--accent)', boxShadow: '0 0 0 3px var(--focus-halo)' },
  '.cm-button': {
    height: 'var(--control-m)', padding: '0 12px', verticalAlign: 'middle',
    border: '1px solid var(--hairline-strong)', borderRadius: 'var(--radius-sm)',
    backgroundColor: 'var(--bg-panel)', backgroundImage: 'none', color: 'var(--text)',
    fontFamily: 'var(--font-ui)', fontSize: 'var(--text-m)', fontWeight: '500', cursor: 'pointer',
  },
  '.cm-button:active': { backgroundImage: 'none', backgroundColor: 'var(--bg-active)' },
  '.cm-button:focus-visible': { outline: '2px solid var(--accent)', outlineOffset: '2px' },
  ...matchTheme,
  '.cm-selectionMatch': { backgroundColor: 'var(--accent-soft)' },
  '@media (hover: hover) and (pointer: fine)': {
    '.cm-button:hover': { backgroundColor: 'var(--bg-hover)' },
  },
  // iOS zooms the page when a focused field's text is under 16px; a finger needs 44px
  '@media (pointer: coarse)': {
    '.cm-textfield': { height: '44px', fontSize: '16px' },
    '.cm-button': { height: '44px' },
  },
});

/** Counting stops here, and the status says "1000+". */
const COUNT_CAP = 1000;

export interface MatchCount { total: number; current: number | null; capped: boolean }

/** The matches of `query`, up to `cap`, in document order. */
export interface MatchList { ranges: { from: number; to: number }[]; capped: boolean }

export function matchList(state: EditorState, query: SearchQuery, cap = COUNT_CAP): MatchList {
  const ranges: { from: number; to: number }[] = [];
  const cursor = query.getCursor(state);
  for (let m = cursor.next(); !m.done; m = cursor.next()) {
    ranges.push({ from: m.value.from, to: m.value.to });
    if (ranges.length >= cap) return { ranges, capped: !cursor.next().done };
  }
  return { ranges, capped: false };
}

/** Which match (1-based) the main selection is, by binary search over `list`. */
export function currentOf(state: EditorState, list: MatchList): MatchCount {
  const { from, to } = state.selection.main;
  const r = list.ranges;
  let lo = 0, hi = r.length - 1, current: number | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (r[mid].from < from) lo = mid + 1;
    else if (r[mid].from > from) hi = mid - 1;
    else { if (r[mid].to === to) current = mid + 1; break; }
  }
  return { total: r.length, current, capped: list.capped };
}

/** How many matches `query` has, up to `cap`, and which of them (1-based) the main selection is. */
export function countMatches(state: EditorState, query: SearchQuery, cap = COUNT_CAP): MatchCount {
  return currentOf(state, matchList(state, query, cap));
}

/** What a screen reader hears: '' for an empty query, `replaced` right after Replace all. */
export function findStatusText(query: SearchQuery, count: MatchCount | null, replaced: number | null = null): string {
  if (replaced != null) return `Replaced ${replaced} ${replaced === 1 ? 'match' : 'matches'}`;
  if (!query.search) return '';
  if (!query.valid) return 'Not a valid regular expression';
  if (!count || count.total === 0) return 'No matches';
  const total = `${count.total}${count.capped ? '+' : ''}`;
  if (count.current != null) return `${count.current} of ${total}`;
  return `${total} ${count.total === 1 && !count.capped ? 'match' : 'matches'}`;
}

/** The count in the pill's fixed slot: findStatusText, short enough for it. */
export function findCountText(query: SearchQuery, count: MatchCount | null, replaced: number | null = null): string {
  if (replaced != null) return `${replaced} replaced`;
  if (query.search && !query.valid) return 'Invalid';
  return findStatusText(query, count, null);
}

/** The phone shell's query (Editor.tsx): Find becomes one 52px row there. */
const PHONE = '(max-width: 640px)';

/** Whether Replace was showing when Find last closed: a pane is rebuilt for every file. */
let replaceShown = false;

/** Each open panel, so openFind can show its Replace row. */
const panels = new WeakMap<EditorView, FindPanel>();

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Icons.tsx's 12px glyphs (chevrons, close), for DOM built outside React. */
function glyph(d: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  for (const [k, v] of Object.entries({ width: '12', height: '12', viewBox: '0 0 12 12', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.25', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  svg.appendChild(path);
  return svg;
}
const CHEVRON_RIGHT = 'M4.75 2.5 8.25 6l-3.5 3.5';
const CHEVRON_UP = 'M2.5 7.75 6 4.25l3.5 3.5';
const CHEVRON_DOWN = 'M2.5 4.25 6 7.75l3.5-3.5';
const CROSS = 'M3 3l6 6M9 3 3 9';
const SLIDERS = 'M2 3.5h8M2 8.5h8M4.5 2v3M7.5 7v3';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string | undefined>, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

/** One id per panel: a second editor would otherwise share the rows' ids. */
let panelSeq = 0;

const chord = (key: string, mod = true, shift = false, alt = false) => ({ mod, shift, alt, key });

/** The attributes tip() gives a React control, as strings for setAttribute. */
function tipAttrs(label: string, ...keys: Parameters<typeof tip>[1][]): Record<string, string | undefined> {
  return tip(label, ...keys) as Record<string, string | undefined>;
}

const CLOSE_TIP = { 'aria-label': 'Close Find', ...tipAttrs('Close Find', 'Escape') };

/** A screen reader hears the count this long after it last changed, not at every keystroke. */
const ANNOUNCE_MS = 400;
/** Typing in the text recounts once it pauses this long; the selection alone never recounts. */
const RECOUNT_MS = 150;
/** The pill's distance from the text below it. */
const ROOM_GAP = 8;

/**
 * In-file Find: one floating pill over the top right of the text, the PDF
 * find's surface (app.css .find-pill), with project search's Aa/ab/.*
 * toggles inside the field. Replace is a second row behind the chevron. On a
 * phone it is one 52px row (field with its count inside, previous, next,
 * options, Done); the toggles and the Replace switch move to an options row.
 *
 * It floats inside .cm-panels-top, which is sticky and so its containing
 * block: below anything else up there (Go to line). While it is open the
 * scroller has the pill's height as top padding, with scrollTop moved by the
 * same amount, so nothing moves on open and the first lines can still be
 * scrolled clear of it. The field keeps CodeMirror's names (search, replace,
 * case, re, word) and `main-field`, which openSearchPanel focuses.
 */
class FindPanel implements Panel {
  readonly dom: HTMLElement;
  readonly top = true;
  private query: SearchQuery;
  private list: MatchList | null = null;
  private count: MatchCount | null = null;
  private replaced: number | null = null;
  /** The query `list` is for. */
  private counted: SearchQuery | null = null;
  private readonly field: HTMLInputElement;
  private readonly replaceField: HTMLInputElement | null;
  private readonly toggles: { case: HTMLButtonElement; word: HTMLButtonElement; re: HTMLButtonElement };
  private readonly toggleBox: HTMLElement;
  private readonly box: HTMLElement;
  /** The visible count: immediate, and hidden from screen readers. */
  private readonly countEl: HTMLElement;
  /** What a screen reader hears, ANNOUNCE_MS after the count settles. */
  private readonly live: HTMLElement;
  private readonly prev: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private readonly close: HTMLButtonElement;
  private readonly expand: HTMLButtonElement | null;
  private readonly optionsBtn: HTMLButtonElement;
  private readonly mainRow: HTMLElement;
  private readonly optionsRow: HTMLElement;
  private readonly replaceRow: HTMLElement | null;
  private readonly mq: MediaQueryList | null;
  private phone = false;
  private optionsShown = false;
  private announceTimer = 0;
  private recountTimer = 0;
  /** The top padding this panel gave the scroller. */
  private room = 0;
  private measuring = false;
  /** Set by showReplace and showOptions: once their row has made room, the current match is scrolled clear of it. */
  private revealAfterRoom = false;
  private shownCount = '';

  constructor(readonly view: EditorView) {
    this.query = getSearchQuery(view.state);
    const readOnly = view.state.readOnly;
    const commit = () => this.commit();
    const seq = ++panelSeq;

    this.live = el('span', { class: 'search__live', role: 'status', id: `find-status-${seq}`, 'data-testid': 'find-status' });
    this.field = el('input', {
      class: 'input find-pill__input find__input', name: 'search', 'main-field': 'true', form: '',
      placeholder: 'Find', 'aria-label': 'Find', spellcheck: 'false', autocomplete: 'off', 'data-testid': 'find-input',
    });
    this.field.value = this.query.search;
    this.field.addEventListener('input', () => { commit(); this.fitCount(); });

    const toggle = (name: string, label: string, text: string, mod: string, testid: string) => {
      const b = el('button', { type: 'button', class: `search__toggle${mod}`, name, 'aria-label': label, 'aria-pressed': 'false', 'data-tip': label, 'data-testid': testid }, text);
      b.addEventListener('click', () => { b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); commit(); });
      return b;
    };
    this.toggles = {
      case: toggle('case', 'Match case', 'Aa', '', 'find-case'),
      word: toggle('word', 'Whole word', 'ab', ' search__toggle--word', 'find-word'),
      re: toggle('re', 'Regular expression', '.*', ' search__toggle--mono', 'find-regex'),
    };
    this.toggleBox = el('span', { class: 'find__toggles' }, this.toggles.case, this.toggles.word, this.toggles.re);
    this.box = el('span', { class: 'find__box' }, this.field, this.toggleBox);
    this.countEl = el('span', { class: 'find-pill__count', 'aria-hidden': 'true', 'data-testid': 'find-count' });
    const fieldWrap = el('span', { class: 'find-pill__field' }, this.box, this.countEl, this.live);

    const iconBtn = (label: string, d: string, testid: string, run: () => void, ...keys: Parameters<typeof tip>[1][]) => {
      const b = el('button', { type: 'button', class: 'btn btn--ghost btn--small btn--icon', 'aria-label': label, 'data-testid': testid, ...tipAttrs(label, ...keys) }, glyph(d));
      b.addEventListener('click', run);
      return b;
    };
    this.prev = iconBtn('Previous match', CHEVRON_UP, 'find-prev', () => findPrevious(view), chord('g', true, true), chord('Enter', false, true));
    this.next = iconBtn('Next match', CHEVRON_DOWN, 'find-next', () => findNext(view), chord('g'), 'Enter');
    this.optionsBtn = iconBtn('Find options', SLIDERS, 'find-options', () => this.showOptions(!this.optionsShown));
    this.optionsBtn.classList.add('find__options-btn');
    this.optionsBtn.setAttribute('aria-expanded', 'false');
    this.close = el('button', { type: 'button', class: 'btn btn--ghost btn--small find-pill__close', 'data-testid': 'find-close' });
    this.close.addEventListener('click', () => closeSearchPanel(view));

    this.optionsRow = el('div', { class: 'find__row find__row--options', id: `find-options-${seq}`, hidden: '' });
    this.optionsBtn.setAttribute('aria-controls', this.optionsRow.id);

    if (readOnly) {
      this.expand = null;
      this.replaceField = null;
      this.replaceRow = null;
    } else {
      this.expand = el('button', {
        type: 'button', class: 'btn btn--ghost btn--small btn--icon find__expand', 'aria-label': 'Replace', 'aria-expanded': 'false',
        'aria-controls': `find-replace-${seq}`, 'data-testid': 'find-replace-toggle', ...tipAttrs('Replace', chord('f', true, false, true)),
      }, glyph(CHEVRON_RIGHT), el('span', { class: 'find__expand-label' }, 'Replace'));
      this.expand.addEventListener('click', () => this.showReplace(this.expand?.getAttribute('aria-expanded') !== 'true', true));
      this.replaceField = el('input', {
        class: 'input find-pill__input find__input', name: 'replace', form: '',
        placeholder: 'Replace with', 'aria-label': 'Replace with', spellcheck: 'false', autocomplete: 'off', 'data-testid': 'find-replace-input',
      });
      this.replaceField.value = this.query.replace;
      this.replaceField.addEventListener('input', commit);
      const replaceOne = el('button', { type: 'button', name: 'replace', class: 'btn btn--ghost btn--small', 'aria-label': 'Replace this match', 'data-testid': 'find-replace-one', ...tipAttrs('Replace this match', 'Enter') }, 'Replace');
      replaceOne.addEventListener('click', () => replaceNext(view));
      const all = el('button', { type: 'button', name: 'replaceAll', class: 'btn btn--ghost btn--small', 'aria-label': 'Replace all', 'data-testid': 'find-replace-all', ...tipAttrs('Replace all', chord('Enter', true, false, true)) }, 'All');
      all.addEventListener('click', () => replaceAll(view));
      this.replaceRow = el('div', { class: 'find__row find__row--replace', id: `find-replace-${seq}`, hidden: '' },
        el('span', { class: 'find-pill__field' }, el('span', { class: 'find__box' }, this.replaceField)), replaceOne, all);
    }

    this.mainRow = el('div', { class: 'find__row' }, ...(this.expand ? [this.expand] : []), fieldWrap, this.prev, this.next, this.optionsBtn, this.close);
    this.dom = el('div', { class: 'find-pill find', role: 'search', 'aria-label': 'Find in this file', 'data-testid': 'find' },
      this.mainRow, this.optionsRow, ...(this.replaceRow ? [this.replaceRow] : []));
    this.dom.addEventListener('keydown', (e) => this.keydown(e));

    this.setToggles(this.query);
    this.mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(PHONE) : null;
    this.mq?.addEventListener('change', this.layout);
    this.layout();
    this.showReplace(replaceShown && !readOnly, false);
    this.recount(view.state);
    panels.set(view, this);
  }

  /** Desktop: toggles inside the field, the chevron first. Phone: both in the options row, the switch above the Replace row it opens. */
  private layout = () => {
    this.phone = this.mq?.matches ?? false;
    if (this.phone) {
      if (this.expand) this.optionsRow.append(this.expand);
      this.optionsRow.append(this.toggleBox);
    } else {
      this.box.append(this.toggleBox);
      if (this.expand) this.mainRow.prepend(this.expand);
      this.showOptions(false);
    }
    this.close.replaceChildren(this.phone ? 'Done' : glyph(CROSS));
    this.close.classList.toggle('btn--icon', !this.phone);
    // "Done" names itself on a phone; the cross needs a name and a tip
    for (const [k, v] of Object.entries(CLOSE_TIP)) {
      if (this.phone && k !== 'aria-keyshortcuts') this.close.removeAttribute(k);
      else if (v != null) this.close.setAttribute(k, v);
    }
    this.fitCount();
    this.makeRoom();
  };

  private showOptions(on: boolean) {
    this.optionsShown = on && this.phone;
    this.optionsRow.hidden = !this.optionsShown;
    this.optionsBtn.setAttribute('aria-expanded', String(this.optionsShown));
    this.revealAfterRoom = this.optionsShown;
    this.makeRoom();
  }

  /** Shows or hides the Replace row; `focus` moves into it on the way in and back to Find on the way out. */
  showReplace(on: boolean, focus: boolean) {
    if (!this.replaceRow || !this.expand || !this.replaceField) return;
    replaceShown = on;
    this.replaceRow.hidden = !on;
    this.expand.setAttribute('aria-expanded', String(on));
    this.revealAfterRoom = on;
    this.makeRoom();
    if (!focus) return;
    const target = on ? this.replaceField : this.field;
    target.focus();
    target.select();
  }

  /** The field to focus for openFind; Replace's opens its row first. */
  fieldFor(which: 'search' | 'replace'): HTMLInputElement {
    if (which === 'replace' && this.replaceField) {
      this.showReplace(true, false);
      return this.replaceField;
    }
    return this.field;
  }

  /**
   * The scroller's top padding follows the pill's bottom edge; scrollTop
   * moves by the same amount in the same write, so the text stays put,
   * except at the very top, where the first lines move down clear of it.
   */
  private makeRoom() {
    if (this.measuring || !this.dom.isConnected) return;
    this.measuring = true;
    this.view.requestMeasure({
      read: (view) => {
        this.measuring = false;
        const bottom = pillBottom(view, this.dom);
        return bottom == null ? null : Math.max(0, Math.ceil(bottom + ROOM_GAP));
      },
      write: (room, view) => {
        if (room == null || !this.dom.isConnected) return;
        this.setRoom(view, room);
      },
    });
  }

  private setRoom(view: EditorView, room: number) {
    const delta = room - this.room;
    const reveal = this.revealAfterRoom;
    this.revealAfterRoom = false;
    if (!delta) return;
    this.room = room;
    const scroller = view.scrollDOM;
    // the target first: removing padding clamps scrollTop before it could be moved
    const target = delta > 0 && scroller.scrollTop === 0 ? 0 : scroller.scrollTop + delta;
    scroller.style.paddingTop = room ? `${room}px` : '';
    scroller.scrollTop = target;
    // a row the user just opened (Replace, options) may cover the current match: bring it out, after this measure
    if (reveal && delta > 0 && this.count?.current != null) {
      window.setTimeout(() => {
        if (this.dom.isConnected) view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main) });
      });
    }
  }

  /** On a phone the count sits inside the field; a query too long for both hides it (the screen reader still hears it). */
  private fitCount() {
    this.box.classList.toggle('find__box--long', this.phone && crowdsCount(this.field));
  }

  /** Tab order with Replace showing: Find, then Replace and its buttons, then the rest. */
  private tabOrder(): HTMLElement[] {
    const all = [...this.dom.querySelectorAll<HTMLElement>('input, button')].filter((n) => !(n as HTMLButtonElement).disabled && n.getClientRects().length > 0);
    if (!this.replaceRow || this.replaceRow.hidden) return all;
    const rep = all.filter((n) => this.replaceRow!.contains(n));
    const rest = all.filter((n) => !rep.includes(n));
    const at = rest.indexOf(this.field) + 1;
    return [...rest.slice(0, at), ...rep, ...rest.slice(at)];
  }

  private pressed(b: HTMLButtonElement) { return b.getAttribute('aria-pressed') === 'true'; }

  private setToggles(q: SearchQuery) {
    this.toggles.case.setAttribute('aria-pressed', String(q.caseSensitive));
    this.toggles.word.setAttribute('aria-pressed', String(q.wholeWord));
    this.toggles.re.setAttribute('aria-pressed', String(q.regexp));
  }

  private commit() {
    const query = new SearchQuery({
      search: this.field.value,
      replace: this.replaceField?.value ?? this.query.replace,
      caseSensitive: this.pressed(this.toggles.case),
      wholeWord: this.pressed(this.toggles.word),
      regexp: this.pressed(this.toggles.re),
      literal: true,
    });
    if (!query.eq(this.query)) {
      this.query = query;
      this.view.dispatch({ effects: setSearchQuery.of(query) });
    }
  }

  private keydown(e: KeyboardEvent) {
    if (e.isComposing) return;
    if (stepKey(this.view, e)) {
      e.preventDefault();
    } else if (runScopeHandlers(this.view, e, 'search-panel')) {
      e.preventDefault();
    } else if (e.key === 'Enter' && e.target === this.field) {
      e.preventDefault();
      if (e.altKey) selectAllMatches(this.view);
      else (e.shiftKey ? findPrevious : findNext)(this.view);
    } else if (e.key === 'Enter' && e.target === this.replaceField) {
      e.preventDefault();
      (e.metaKey || e.ctrlKey) && e.altKey ? replaceAll(this.view) : replaceNext(this.view);
    } else if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey && this.replaceRow && !this.replaceRow.hidden) {
      const order = this.tabOrder();
      const at = order.indexOf(e.target as HTMLElement);
      const to = order[at + (e.shiftKey ? -1 : 1)];
      if (at < 0) return;
      // past the last control the text, as without Replace (the DOM would go back to the Replace row);
      // before the first, the browser's way
      if (!to && e.shiftKey) return;
      e.preventDefault();
      if (to) to.focus();
      else this.view.focus();
    }
  }

  update(u: ViewUpdate) {
    for (const tr of u.transactions) for (const e of tr.effects) {
      if (e.is(setSearchQuery) && !e.value.eq(this.query)) {
        this.query = e.value;
        if (this.field.value !== e.value.search) { this.field.value = e.value.search; this.fitCount(); }
        if (this.replaceField && this.replaceField.value !== e.value.replace) this.replaceField.value = e.value.replace;
        this.setToggles(e.value);
      }
    }
    const query = getSearchQuery(u.state);
    const queryChanged = !this.counted || !query.eq(this.counted);
    const replaceAllTr = u.transactions.find((tr) => tr.isUserEvent('input.replace.all'));
    let redraw = false;
    if (replaceAllTr) {
      let n = 0;
      replaceAllTr.changes.iterChanges(() => { n++; }, true);
      this.replaced = n;
      redraw = true;
    } else if ((u.docChanged || queryChanged) && this.replaced != null) {
      this.replaced = null;
      redraw = true;
    }
    if (queryChanged || replaceAllTr) {
      this.recount(u.state);
    } else if (u.docChanged) {
      // the old ranges are stale until the pause: map them so the count reads on
      if (this.list) this.list = { ranges: this.list.ranges.map((r) => ({ from: u.changes.mapPos(r.from, 1), to: u.changes.mapPos(r.to, -1) })), capped: this.list.capped };
      this.count = this.list ? currentOf(u.state, this.list) : null;
      // typing waits for a pause, at most RECOUNT_MS (a throttle: steady typing still recounts);
      // Replace, undo, a paste and anything else recount now
      const typing = u.transactions.every((tr) => !tr.docChanged || tr.isUserEvent('input.type') || tr.isUserEvent('delete'));
      if (!typing) this.recount(u.state);
      else if (!this.recountTimer) this.recountTimer = window.setTimeout(() => this.recount(this.view.state), RECOUNT_MS);
      this.draw();
    } else if (u.selectionSet && this.list) {
      this.count = currentOf(u.state, this.list);
      this.draw();
    } else if (redraw) {
      this.draw();
    }
    if (u.geometryChanged) this.makeRoom();
  }

  private recount(state: EditorState) {
    window.clearTimeout(this.recountTimer);
    this.recountTimer = 0;
    const query = getSearchQuery(state);
    this.counted = query;
    this.list = query.search && query.valid ? matchList(state, query) : null;
    this.count = this.list ? currentOf(state, this.list) : null;
    this.draw();
  }

  private draw() {
    const q = this.counted;
    if (!q) return;
    const shown = findCountText(q, this.count, this.replaced);
    const invalid = !!q.search && !q.valid;
    if (shown !== this.shownCount) {
      this.shownCount = shown;
      this.countEl.textContent = shown;
      this.countEl.classList.toggle('find-pill__count--invalid', invalid && this.replaced == null);
      if (invalid) this.countEl.dataset.tip = 'Not a valid regular expression';
      else delete this.countEl.dataset.tip;
    }
    this.field.setAttribute('aria-invalid', String(invalid));
    if (invalid) this.field.setAttribute('aria-describedby', this.live.id);
    else this.field.removeAttribute('aria-describedby');
    const said = findStatusText(q, this.count, this.replaced);
    window.clearTimeout(this.announceTimer);
    if (said !== this.live.textContent) this.announceTimer = window.setTimeout(() => { this.live.textContent = said; }, ANNOUNCE_MS);
    const canStep = !!this.count?.total;
    this.prev.disabled = !canStep;
    this.next.disabled = !canStep;
  }

  mount() {
    this.field.select();
    this.makeRoom();
  }

  destroy() {
    window.clearTimeout(this.announceTimer);
    window.clearTimeout(this.recountTimer);
    this.mq?.removeEventListener('change', this.layout);
    this.setRoom(this.view, 0);
    if (panels.get(this.view) === this) panels.delete(this.view);
  }
}

const NEXT_KEYS = { mod: true, shift: false, alt: false, key: 'g' };
const PREV_KEYS = { mod: true, shift: true, alt: false, key: 'g' };

/**
 * Mod+G and Shift+Mod+G, matched with Shift itself: CodeMirror's keymap reads
 * a shifted letter from the key it types ("G"), and a Shift+Ctrl+G whose key
 * stays "g" (Chrome under automation on Linux) runs Find next instead.
 */
function stepKey(view: EditorView, e: KeyboardEvent): boolean {
  if (matchesChord(e, PREV_KEYS)) return findPrevious(view);
  if (matchesChord(e, NEXT_KEYS)) return findNext(view);
  return false;
}

const stepKeys = Prec.highest(EditorView.domEventHandlers({
  keydown: (e, view) => {
    if (e.isComposing || !stepKey(view, e)) return false;
    e.preventDefault();
    return true;
  },
}));

/**
 * Matches scrolled to stay below the pill: it floats over the text, so the
 * editor's own panel margin is 0.
 */
const pillMargin = EditorView.scrollMargins.of((view) => {
  const pill = panels.get(view)?.dom;
  const bottom = pill ? pillBottom(view, pill) : null;
  return bottom != null && bottom > 0 ? { top: bottom + ROOM_GAP } : null;
});

/**
 * The pill's bottom edge below the scroller's top, from its layout box: its
 * client rect is scaled while it pops in, and would come out a pixel short.
 */
function pillBottom(view: EditorView, pill: HTMLElement): number | null {
  const holder = pill.offsetParent;
  if (!holder || !pill.offsetHeight) return null;
  return holder.getBoundingClientRect().top + pill.offsetTop + pill.offsetHeight - view.scrollDOM.getBoundingClientRect().top;
}

/**
 * Every match of the query as a selection, the text focused to type over
 * them. With nothing to select it opens Find instead.
 */
export function selectAllMatches(view: EditorView): boolean {
  const query = getSearchQuery(view.state);
  if (!searchPanelOpen(view.state) || !query.search || !query.valid) return openFind(view);
  if (!selectMatches(view)) return false;
  view.focus();
  return true;
}

/** In-file Find (Mod-F): a pill over the text, literal, and with the toggles project search uses. */
export function findPanel(): Extension {
  return [
    search({ top: true, literal: true, ...storedToggles(), createPanel: (view) => new FindPanel(view) }),
    literalQueries, rememberQuery, findPhrases, findTheme, pillMargin, stepKeys,
  ];
}

/** Find opened from outside the text (the palette, the pane's Find button), its field focused. */
export function openFind(view: EditorView, field: 'search' | 'replace' = 'search'): boolean {
  openSearchPanel(view);
  const input = panels.get(view)?.fieldFor(field);
  if (!input) return false;
  input.focus();
  input.select();
  return true;
}

/**
 * Go to line, above the text like Find: CodeMirror's own opens below it. It
 * takes what CodeMirror's takes: a line, +n or -n lines from the cursor, a
 * percentage of the document, and :column after any of them.
 */
export const gotoLineTop: Command = (view) => {
  const { close, result } = showDialog(view, {
    label: view.state.phrase('Go to line'),
    input: { type: 'text', name: 'line', value: String(view.state.doc.lineAt(view.state.selection.main.head).number) },
    focus: true,
    submitLabel: view.state.phrase('go'),
    top: true,
  });
  result.then((form) => {
    const field = form?.elements.namedItem('line') as HTMLInputElement | null;
    const match = field && /^([+-])?(\d+)?(:\d+)?(%)?$/.exec(field.value);
    if (!match) { view.dispatch({ effects: close }); return; }
    // The document as it is now: collaborators may have edited it while the dialog was open.
    const { state } = view;
    const start = state.doc.lineAt(state.selection.main.head);
    const [, sign, ln, cl, percent] = match;
    const col = cl ? +cl.slice(1) : 0;
    let line = ln ? +ln : start.number;
    if (ln && percent) {
      let pc = line / 100;
      if (sign) pc = pc * (sign === '-' ? -1 : 1) + start.number / state.doc.lines;
      line = Math.round(state.doc.lines * pc);
    } else if (ln && sign) {
      line = line * (sign === '-' ? -1 : 1) + start.number;
    }
    const to = state.doc.line(Math.max(1, Math.min(state.doc.lines, line)));
    const selection = EditorSelection.cursor(to.from + Math.max(0, Math.min(col, to.length)));
    view.dispatch({ effects: [close, ...jumpEffects(selection.from)], selection });
  });
  return true;
};

/**
 * CodeMirror's search keys, with Mod-Alt-G opening Go to line above the text,
 * Mod-Alt-F opening Find with its Replace row, and Mod-Shift-L in the field
 * selecting every match (the pill has no button for it).
 */
export const findKeymap: readonly KeyBinding[] = [
  { key: 'Mod-Alt-f', run: (view) => openFind(view, 'replace'), scope: 'editor search-panel', preventDefault: true },
  { key: 'Mod-Shift-l', run: selectAllMatches, scope: 'search-panel', preventDefault: true },
  ...searchKeymap.map((b) => (b.run === gotoLine ? { ...b, run: gotoLineTop } : b)),
];

/** Carries the last Find query into a pane just built for another file. */
export function restoreFind(view: EditorView): void {
  if (lastQuery) view.dispatch({ effects: setSearchQuery.of(lastQuery) });
}
