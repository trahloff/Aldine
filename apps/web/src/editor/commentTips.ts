import { StateEffect, StateField, type EditorState, type Extension, type Transaction } from '@codemirror/state';
import { EditorView, hoverTooltip, keymap, showTooltip, type Tooltip } from '@codemirror/view';
import type { CommentRange } from './commentsEffect';
import { commentRangesField } from './visual/suggestions';
import { initials } from '../util/homeList';
import { timeAgo } from '../util/dates';
import { trackedText } from '../util/tracked';
import { arrival } from './tabOut';

/**
 * Commented text shows its comment: on hover, and while the caret is in it
 * (a click, or the keyboard). Typing in the text puts the caret's card away
 * until the caret leaves the comment, and Escape does too. Selection and
 * tooltips only: the document is never touched.
 */

/** Where an open suggestion's proposed text is drawn: right after the text it replaces. */
const insertsAtEnd = (r: CommentRange) => r.suggestion != null && !r.resolved && !r.changed;

/** The comments whose text holds `pos`, the shortest (innermost) first. An open
 *  suggestion also holds its end, where its new text is drawn, and a tracked
 *  change an empty file. */
export function commentsAt(ranges: readonly CommentRange[], pos: number, docLen: number): CommentRange[] {
  return ranges
    .filter((r) => (r.from < r.to || (!!r.tracked && !docLen)) && r.to <= docLen && r.from <= pos && (pos < r.to || (pos === r.to && insertsAtEnd(r))))
    .sort((a, b) => (a.to - a.from) - (b.to - b.from));
}

/** The comment the caret is in, or null. A selection is no caret, except,
 *  with `exact`, one that is a comment's whole text (Review's reveal). */
export function commentAtCaret(state: EditorState, exact = false): string | null {
  const sel = state.selection.main;
  const ranges = state.field(commentRangesField, false) ?? [];
  if (!sel.empty) return exact ? ranges.find((r) => r.from === sel.from && r.to === sel.to)?.id ?? null : null;
  return commentsAt(ranges, sel.head, state.doc.length)[0]?.id ?? null;
}

interface CaretTip { open: string | null; dismissed: string | null }

const closeTip = StateEffect.define<null>();
/** Shows the caret's card again after typing or Escape put it away. */
const reopenTip = StateEffect.define<null>();

const typed = (tr: Transaction) => tr.docChanged && ['input', 'delete', 'undo', 'redo', 'move'].some((e) => tr.isUserEvent(e));

const caretTip = StateField.define<CaretTip>({
  create: () => ({ open: null, dismissed: null }),
  update(value, tr) {
    const at = commentAtCaret(tr.state);
    if (tr.effects.some((e) => e.is(closeTip)) || typed(tr)) return { open: null, dismissed: at };
    if (tr.effects.some((e) => e.is(reopenTip))) return { open: at, dismissed: null };
    if (!tr.selection && !tr.docChanged && !tr.effects.length) return value;
    const dismissed = at && at === value.dismissed ? at : null;
    return { open: at && at !== dismissed ? at : null, dismissed };
  },
});

const SVG = 'http://www.w3.org/2000/svg';

/** A 12px stroke glyph on the 12-unit grid (Icons.tsx's small size). */
function glyph(d: string): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  for (const [k, v] of [['width', '12'], ['height', '12'], ['viewBox', '0 0 12 12'], ['fill', 'none'], ['stroke', 'currentColor'],
    ['stroke-width', '1.25'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true']]) svg.setAttribute(k, v);
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', d);
  svg.appendChild(path);
  return svg;
}
const CHECK = 'M2.5 6.25 5 8.75l4.5-5.5';
const CROSS = 'M3 3l6 6M9 3 3 9';
const BACK = 'M4.5 2.5 2 5l2.5 2.5M2 5h5a2.5 2.5 0 0 1 0 5H5';

/** Accepting or dismissing a suggestion goes the way Review's buttons go (Editor.tsx listens). */
const ACTS = {
  accept: { label: (r: CommentRange) => `Accept suggestion: ${r.suggestion}`, tip: 'Accept', icon: CHECK },
  resolve: { label: () => 'Dismiss suggestion', tip: 'Dismiss', icon: CROSS },
  keep: { label: () => 'Keep this change', tip: 'Keep', icon: CHECK },
  undo: { label: () => 'Undo this change', tip: 'Undo', icon: BACK },
};
export type SuggestionAction = keyof typeof ACTS;
/** The buttons on a comment's card. What was made for other words is not put into the text. */
export function actionsOf(r: CommentRange): SuggestionAction[] {
  if (r.suggestion == null || r.resolved) return [];
  if (r.tracked) return !r.canAccept ? [] : r.changed ? ['keep'] : ['keep', 'undo'];
  return [...(r.canAccept && !r.changed ? ['accept' as const] : []), ...(r.canDismiss ? ['resolve' as const] : [])];
}
function suggestionButton(r: CommentRange, action: SuggestionAction): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `cm-comment-tip__act cm-comment-tip__act--${action === 'keep' ? 'accept' : action}`;
  b.setAttribute('aria-label', ACTS[action].label(r));
  b.dataset.tip = ACTS[action].tip;
  b.dataset.testid = `vis-suggest-${action}`;
  b.append(glyph(ACTS[action].icon));
  // mousedown would move the caret out of the suggestion before the click lands
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', (e) => {
    e.preventDefault();
    window.dispatchEvent(new CustomEvent('aldine:suggestion', { detail: { id: r.id, action } }));
  });
  return b;
}

/** What a card says about one comment; `text` is the commented text as the document has it now. */
function card(r: CommentRange, text: string, onOpen: (id: string) => void): HTMLElement {
  const box = document.createElement('div');
  box.className = 'cm-comment-tip__item';
  box.dataset.commentId = r.id;
  const head = document.createElement('div');
  head.className = 'cm-comment-tip__head';
  const face = document.createElement('span');
  face.className = 'cm-comment-tip__avatar';
  face.setAttribute('aria-hidden', 'true');
  face.textContent = initials(r.author || 'Comment');
  const who = document.createElement('strong');
  who.textContent = r.author || 'Comment';
  head.append(face, who);
  const when = r.at ? timeAgo(r.at, Date.now(), { short: true }) : '';
  const extra = [when, r.resolved ? 'Resolved' : '', r.replies ? `${r.replies} ${r.replies === 1 ? 'reply' : 'replies'}` : ''].filter(Boolean).join(' · ');
  if (extra) {
    const meta = document.createElement('span');
    meta.className = 'cm-comment-tip__meta';
    meta.textContent = extra;
    head.append(meta);
  }
  const can = actionsOf(r);
  if (can.length) {
    const acts = document.createElement('span');
    acts.className = 'cm-comment-tip__acts';
    acts.append(...can.map((a) => suggestionButton(r, a)));
    head.append(acts);
  }
  box.append(head);
  if (r.body) {
    const body = document.createElement('div');
    body.className = 'cm-comment-tip__body';
    body.textContent = r.body;
    box.append(body);
  }
  if (r.tracked) {
    const { out, put } = trackedText(r.tracked.kind, r.changed ? r.quote ?? text : text, r.suggestion ?? '');
    const sugg = document.createElement('div');
    sugg.className = 'cm-comment-tip__suggestion';
    for (const [tag, s] of [['del', out], ['ins', put]] as const) {
      if (!s) continue;
      const el = document.createElement(tag);
      el.textContent = s;
      sugg.append(...(sugg.childNodes.length ? [' '] : []), el);
    }
    box.append(sugg);
  } else if (r.suggestion !== undefined) {
    const sugg = document.createElement('div');
    sugg.className = 'cm-comment-tip__suggestion';
    const del = document.createElement('del');
    del.textContent = r.changed ? r.quote ?? text : text;
    sugg.append(del);
    if (r.suggestion) {
      const ins = document.createElement('ins');
      ins.textContent = r.suggestion;
      sugg.append(' ', ins);
    } else {
      const note = document.createElement('span');
      note.className = 'cm-comment-tip__note';
      note.textContent = ' Suggests deleting this text';
      sugg.append(note);
    }
    box.append(sugg);
  }
  if (r.changed && !r.resolved) {
    const note = document.createElement('div');
    note.className = 'cm-comment-tip__note';
    note.textContent = 'The text was changed since.';
    box.append(note);
  }
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'cm-comment-tip__open';
  open.textContent = 'Open in Review';
  open.dataset.testid = 'comment-tip-open';
  // mousedown would move the caret out of the comment before the click lands
  open.addEventListener('mousedown', (e) => e.preventDefault());
  open.addEventListener('click', () => onOpen(r.id));
  box.append(open);
  return box;
}

/** What the card is to assistive technology: a named group. */
function cardLabel(list: CommentRange[]): string {
  if (list.length > 1) return `${list.length} comments`;
  const r = list[0];
  return `${r.tracked ? 'Tracked change' : r.suggestion != null ? 'Suggestion' : 'Comment'} by ${r.author || 'someone'}`;
}

/** A card's create, kept while what the card says is unchanged (see commentTips). */
type CardCache = { key: string; create: Tooltip['create'] } | null;

function tooltipFor(state: EditorState, list: CommentRange[], onOpen: (id: string) => void, testId: string, cache?: { current: CardCache }): Tooltip {
  const first = list[0];
  const key = JSON.stringify(list.map((r) => [r.id, r.author, r.body, r.suggestion, r.tracked, r.resolved, r.replies, r.at, r.canAccept, r.canDismiss, r.changed, state.sliceDoc(r.from, r.to)]));
  if (cache?.current?.key === key) return { pos: first.from, end: first.to, above: true, create: cache.current.create };
  const tip: Tooltip = {
    pos: first.from,
    end: first.to,
    above: true,
    create(view) {
      const dom = document.createElement('div');
      dom.className = 'cm-comment-tip';
      dom.dataset.testid = testId;
      dom.setAttribute('role', 'group');
      dom.setAttribute('aria-label', cardLabel(list));
      dom.setAttribute('aria-keyshortcuts', 'Alt+Enter');
      for (const r of list.slice(0, 3)) dom.append(card(r, state.sliceDoc(r.from, r.to), onOpen));
      // Escape in the card puts it away and goes back to the text
      dom.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        view.dispatch({ effects: closeTip.of(null) });
        view.focus();
      });
      return { dom };
    },
  };
  if (cache) cache.current = { key, create: tip.create };
  return tip;
}

/**
 * `onOpen`: the person asked for a comment's thread in Review. `onCaret`: the
 * comment the caret is in changed (null: none), so Review can mark its card;
 * `byHand` when the person moved it, or went to a line or heading. One it answers with false is offered again.
 */
export function commentTips(onOpen: (id: string) => void, onCaret: (id: string | null, byHand: boolean) => boolean | void): Extension {
  let lastCaret: string | null = null;
  // The caret's card keeps one create while it says the same: CodeMirror then keeps its
  // DOM, and the focus in it, through edits elsewhere (a collaborator typing).
  const caretCard: { current: CardCache } = { current: null };
  return [
    caretTip,
    showTooltip.compute([caretTip, commentRangesField], (state) => {
      const { open } = state.field(caretTip);
      if (!open) return null;
      const ranges = state.field(commentRangesField, false) ?? [];
      const list = commentsAt(ranges, state.selection.main.head, state.doc.length);
      return list.length ? tooltipFor(state, list, onOpen, 'comment-tip', caretCard) : null;
    }),
    hoverTooltip((view, pos, side) => {
      const ranges = view.state.field(commentRangesField, false) ?? [];
      // the character on the hovered side of `pos`
      const list = commentsAt(ranges, side < 0 ? pos - 1 : pos, view.state.doc.length);
      if (!list.length || view.state.field(caretTip).open === list[0].id) return null;
      return tooltipFor(view.state, list, onOpen, 'comment-hover');
    }, { hoverTime: 250 }),
    keymap.of([{
      key: 'Escape',
      run: (view) => {
        if (!view.state.field(caretTip).open) return false;
        view.dispatch({ effects: closeTip.of(null) });
        return true;
      },
    }, {
      // into the caret's card: Accept on a suggestion, Keep on a tracked change, else Open in Review. Never Dismiss, which Enter would press.
      key: 'Alt-Enter',
      run: (view) => {
        if (!commentAtCaret(view.state)) return false;
        if (!view.state.field(caretTip).open) view.dispatch({ effects: reopenTip.of(null) });
        // the card mounts in the view's next measure: wait a few frames for it
        let frames = 10;
        const focus = () => {
          const button = view.dom.querySelector<HTMLElement>('[data-testid="comment-tip"] button:not(.cm-comment-tip__act--resolve)');
          if (button) button.focus();
          else if (frames-- > 0) requestAnimationFrame(focus);
        };
        focus();
        return true;
      },
    }]),
    EditorView.updateListener.of((u) => {
      const at = commentAtCaret(u.state, true);
      const byHand = u.transactions.some((tr) => tr.isUserEvent('select') || typed(tr) || (!!tr.annotation(arrival) && tr.newSelection.main.empty));
      if (at !== lastCaret && onCaret(at, byHand) !== false) lastCaret = at;
    }),
  ];
}
