import { Annotation, EditorSelection, EditorState, Prec, StateEffect, StateField, Transaction } from '@codemirror/state';
import type { ChangeSet, ChangeSpec, SelectionRange, StateCommand, TransactionSpec } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import type { Text } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { atomicDecoAt, atomicField } from './atomicField';
import { recordOwnCopy } from './clipboard';
import { markerOn } from './commands';
import { headingEdit } from './headingEnds';
import { envKind, envLayout, envSet, isFinalDocEnd, maketitleAt, ownLine, preambleInfo } from './structure';
import { composeHold, composeOver, imeComposing, imeOpen } from './composeHold';
import { remote } from './remoteChange';
import { isClosed, revealField, setPreambleOpen } from './reveal';
import { atomicRangesIn } from './decorations';

/**
 * Hidden structure is never edited by accident. A caret never rests where
 * typing would go into markup that does not show, and no deletion, cut,
 * paste, drop, composition, comment toggle or typed replacement removes a
 * hidden line unless the selection covers the whole structure (both its
 * \begin and its \end).
 */

type Range = { from: number; to: number };

/** The open preamble as the folded one is drawn, for `keptAt`. */
const asFolded = Decoration.replace({ block: true, struct: true, preamble: true });

/**
 * The preamble where it is open and a selection runs across its end: one with
 * text of the body in it, or that started there. A selection of preamble lines
 * alone, down to the start of the line below them, is not one.
 */
function crossedPreamble(state: EditorState): Range | null {
  const pre = state.field(revealField, false)?.preambleOpen ? preambleInfo(state) : null;
  return pre && state.selection.ranges.some((r) => !r.empty && r.from <= pre.to && (r.anchor > pre.to || r.head > pre.to + 1)) ? { from: 0, to: pre.to } : null;
}

/** What edits keep near [from,to]: everything drawn there, and an open preamble the selection crosses as if it were folded. */
function keptAt(state: EditorState, from: number, to: number): DecorationSet | undefined {
  const deco = atomicDecoAt(state, from, to);
  const pre = deco && crossedPreamble(state);
  return pre ? deco.update({ add: [asFolded.range(pre.from, pre.to)] }) : deco;
}

/** Whether the preamble shows as source, and no selection makes it count as folded. */
const preambleShows = (state: EditorState) => !!state.field(revealField, false)?.preambleOpen && !crossedPreamble(state);

/** A hidden block (a structure line, the folded preamble, a title block, a frame edge) that `pos` is an edge of. */
export function structEdgeAt(state: EditorState, pos: number): (Range & { preamble: boolean }) | null {
  let hit: (Range & { preamble: boolean }) | null = null;
  keptAt(state, Math.max(0, pos - 1), Math.min(state.doc.length, pos + 1))?.between(pos, pos, (from, to, d) => {
    if (d.spec.struct && d.spec.block && (from === pos || to === pos)) hit = { from, to, preamble: !!d.spec.preamble };
  });
  return hit;
}

/** A \label joined to the line above that ends at `pos`: after it is the label's own line, which does not show. */
export function joinedTagEndingAt(state: EditorState, pos: number): Range | null {
  let hit: Range | null = null;
  keptAt(state, Math.max(0, pos - 1), pos)?.between(pos, pos, (from, to, d) => {
    if (d.spec.joined && to === pos) hit = { from, to };
  });
  return hit;
}

/** The document's own \end{document}, as a node, when it is the last one in the file. */
function docEndNode(state: EditorState): SyntaxNode | null {
  let end: SyntaxNode | null = null;
  syntaxTree(state).iterate({
    enter(n) {
      if (end) return false;
      if (n.name === 'DocumentEnvironment') { end = n.node.getChild('EndEnv'); return false; }
      if (n.name === 'Comment' || n.name === 'VerbatimEnvironment') return false;
    },
  });
  return end && isFinalDocEnd(state.doc, end) ? end : null;
}

/** The hidden \end{document} line, if Visual hides it. */
export function hiddenDocEnd(state: EditorState): Range | null {
  const end = docEndNode(state);
  if (!end) return null;
  const line = ownLine(state.doc, end.from, end.to);
  if (!line) return null;
  const e = structEdgeAt(state, line.from);
  return e && e.from === line.from ? line : null;
}

/** Past this no caret goes: the start of a hidden \end{document} with nothing but space after it. Notes after the end show and stay reachable. */
function docLimit(state: EditorState): { limit: number; end: Range | null } {
  const end = hiddenDocEnd(state);
  if (end && !state.doc.sliceString(end.to).trim()) return { limit: end.from, end };
  return { limit: state.doc.length, end: null };
}

/** Where a caret goes to open the preamble: the end of its last line before \begin{document}. */
export function insidePreamble(state: EditorState): number | null {
  const pre = preambleInfo(state);
  if (!pre) return null;
  return pre.beginLine - 1 > 0 ? pre.beginLine - 1 : pre.beginLine;
}

/**
 * Where an empty caret that landed on `pos` rests: on text that shows,
 * going on in its direction past hidden lines and joined labels, never past
 * the start of a final hidden \end{document}. Moving back out of the body
 * opens the preamble. With no text in that direction it turns round once;
 * with none at all it stays on the hidden edge, where typing makes a line.
 */
export function settleCaret(state: EditorState, pos: number, back: boolean): number {
  const { limit, end } = docLimit(state);
  let dir = back || pos > limit;
  let p = Math.min(pos, limit);
  // past the end counts as having turned round there
  let turns = pos > limit ? 1 : 0;
  let fallback = p;
  for (let i = 0; i < 200; i++) {
    const tag = joinedTagEndingAt(state, p);
    if (tag) {
      if (!dir && tag.to + 1 <= limit) p = tag.to + 1;
      else p = tag.from;
      continue;
    }
    const edge = structEdgeAt(state, p);
    if (!edge) {
      const line = state.doc.lineAt(p);
      const marker = markerOn(state, keptAt(state, line.from, line.to), line);
      return marker && p <= marker.from ? marker.to : p;
    }
    if (dir) {
      if (edge.from > 0) { p = edge.from - 1; continue; }
      if (edge.preamble && turns === 0) return insidePreamble(state) ?? p;
      if (turns++) return fallback;
      fallback = edge.to;
      dir = false;
      if (edge.to + 1 > limit) return fallback;
      p = edge.to + 1;
    } else {
      if (edge.to + 1 <= limit && !(end && edge.from === end.from)) { p = edge.to + 1; continue; }
      if (turns++) return fallback;
      fallback = edge.from;
      dir = true;
      if (edge.from === 0) return fallback;
      p = edge.from - 1;
    }
  }
  return pos;
}

/** Where one empty caret settles after a move from `old`. */
function settleOne(state: EditorState, head: number, old: number, pointer: boolean): number {
  const back = !pointer && head < old;
  // strictly inside something hidden (a jump, a remote edit): from its nearer side
  let inside: Range | null = null;
  keptAt(state, Math.max(0, head - 1), Math.min(state.doc.length, head + 1))?.between(head, head, (from, to, d) => {
    if ((d.spec.struct || d.spec.joined || d.spec.join) && from < head && head < to) inside = { from, to };
  });
  if (inside) {
    const { from, to } = inside as Range;
    const side = back || head - from <= to - head ? from : to;
    const target = settleCaret(state, side, side === from);
    return target === to && joinedTagEndingAt(state, to) ? from : target;
  }
  // after a joined \label is its own line: clicks stay on the text before it; only a step right from that text goes past
  const tag = joinedTagEndingAt(state, head);
  if (tag && !(old === tag.from && !pointer)) return tag.from;
  return settleCaret(state, head, back);
}

/**
 * A caret never rests on the edge of what Visual hides: it goes on in the
 * direction it was moving, read from the state after the move (a line the
 * caret was inside shows as source before, and is hidden after). Each
 * caret of a multiple selection settles on its own.
 */
export const structStop = EditorState.transactionFilter.of((tr) => {
  if (!tr.selection || tr.docChanged || tr.startState.field(atomicField, false) === undefined) return tr;
  // a caret an input method places while composing stays where it put it
  if (tr.startState.field(composeHold, false)) return tr;
  const before = tr.startState.selection;
  const pointer = tr.isUserEvent('select.pointer');
  // an input method's own caret never opens the folded preamble: what it composes there would replace its source
  const pre = tr.startState.field(imeOpen, false) && !tr.startState.field(revealField, false)?.preambleOpen ? preambleInfo(tr.state) : null;
  const edited = tr.isUserEvent('delete') || tr.isUserEvent('input') ? preambleInfo(tr.state) : null;
  let changed = false;
  const ranges = tr.selection.ranges.map((r, i): SelectionRange => {
    // (a selection reaching on into the body, select-all among them, is the person's)
    if (pre && r.head <= pre.to && r.anchor <= pre.to) {
      changed = true;
      return EditorSelection.cursor(bodyStart(tr.state, pre.to));
    }
    if (!r.empty) return r;
    const old = (before.ranges[i] ?? before.main).head;
    let t = settleOne(tr.state, r.head, old, pointer);
    // a key that found nothing to take in the body leaves the caret in the body: the next press would eat the preamble
    if (edited && t <= edited.to) {
      if (old > edited.to) t = old;
      else if (crossedPreamble(tr.startState)) t = bodyStart(tr.state, edited.to);
    }
    if (pre && t <= pre.to) t = bodyStart(tr.state, pre.to);
    if (t === r.head) return r;
    changed = true;
    return EditorSelection.cursor(t);
  });
  if (!changed) return tr;
  return [tr, { selection: EditorSelection.create(ranges, tr.selection.mainIndex), sequential: true }];
});

/** How text typed at a hidden edge `head` goes in: on the line that shows beside it, or on a new line of its own; `offset` is the caret's place in `insert`. */
function edgeInsert(state: EditorState, head: number, text: string): { from: number; insert: string; offset: number } | null {
  const edge = structEdgeAt(state, head);
  if (!edge) return null;
  if (edge.preamble || head === edge.to) {
    // after the hidden block: on the line below when it shows, else a new one
    const below = edge.to + 1 <= state.doc.length && !structEdgeAt(state, edge.to + 1) ? edge.to + 1 : null;
    if (below !== null) return { from: below, insert: text, offset: text.length };
    return { from: edge.to, insert: `\n${text}`, offset: 1 + text.length };
  }
  return { from: edge.from, insert: `${text}\n`, offset: text.length };
}

/**
 * Text typed or pasted with a caret on the edge of hidden structure (only
 * where there is no text to put it on: an empty body, a fresh document)
 * becomes a line of its own beside the hidden line, for every caret.
 */
export const edgeInput = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !tr.isUserEvent('input') || tr.isUserEvent('input.type.compose') || tr.isUserEvent('input.drop')) return tr;
  const state = tr.startState;
  const sel = state.selection;
  if (state.field(atomicField, false) === undefined || sel.ranges.some((r) => !r.empty)) return tr;
  if (!sel.ranges.some((r) => structEdgeAt(state, r.head))) return tr;
  const inserts: string[] = [];
  let plain = true;
  tr.changes.iterChanges((fromA, toA, _fB, _tB, text) => { if (toA !== fromA) plain = false; else inserts.push(text.toString()); });
  // one insertion per caret; the browser may put text typed on a hidden edge after the hidden block, so where it landed does not matter
  if (!plain || inserts.length !== sel.ranges.length) return tr;
  const order = sel.ranges.map((r, i) => ({ r, i })).sort((a, b) => a.r.head - b.r.head);
  const placed = order.map(({ r }, k) => edgeInsert(state, r.head, inserts[k]) ?? { from: r.head, insert: inserts[k], offset: inserts[k].length });
  const cs = state.changes(placed.map((p) => ({ from: p.from, insert: p.insert })));
  const carets: SelectionRange[] = new Array(sel.ranges.length);
  order.forEach(({ i }, k) => { carets[i] = EditorSelection.cursor(cs.mapPos(placed[k].from, -1) + placed[k].offset); });
  return { changes: cs, selection: EditorSelection.create(carets, sel.mainIndex), scrollIntoView: true, userEvent: tr.annotation(Transaction.userEvent) ?? 'input.type' };
});

/** The parts of the source a hidden piece belongs with: both lines of an environment, \begin{document} with \end{document}. */
export function structureOf(state: EditorState, piece: Range, preamble: boolean): Range[] {
  const doc = state.doc;
  const tree = syntaxTree(state);
  if (preamble) {
    // the preamble goes whole only with the whole text, to its last character: never because a selection covers
    // [0, \begin{document}] or reaches an \end{document} that notes, or a second end, follow
    const last = doc.sliceString(0).trimEnd().length;
    return [piece, { from: last, to: last }];
  }
  const line = doc.lineAt(piece.from);
  const start = line.from + (line.text.length - line.text.trimStart().length);
  for (let n: SyntaxNode | null = tree.resolveInner(start, 1); n && n.from === start; n = n.parent) {
    if (n.name === 'BeginEnv' || n.name === 'EndEnv') {
      const env = n.parent;
      if (env?.name === 'DocumentEnvironment') {
        const b = env.getChild('BeginEnv');
        return b ? [line, { from: b.from, to: b.to }] : [line];
      }
      const lay = env && envLayout(env, state, envSet(state));
      if (lay) return [lay.beginLine, lay.endLine];
      return [line];
    }
    if (n.name === 'Title' || n.name === 'Author' || n.name === 'Date') {
      const make = maketitleAt(doc);
      return make >= 0 ? [line, doc.lineAt(make)] : [line];
    }
  }
  return [line];
}

/**
 * What of [from,to] must stay: hidden pieces whose structure the range does
 * not cover whole, with the line breaks around a hidden line. `lines` gets
 * the hidden lines kept, one entry per line.
 */
export function keptIn(state: EditorState, from: number, to: number, lines?: string[], cover: Range = { from, to }): Range[] {
  const out: Range[] = [];
  const deco = keptAt(state, Math.max(0, from - 1), Math.min(state.doc.length, to + 1));
  deco?.between(Math.max(0, from - 1), Math.min(state.doc.length, to + 1), (f, t, d) => {
    if (!d.spec.struct || d.spec.tag) return;
    // a hidden piece that starts or ends a line keeps the line break beside it, so no text joins its line
    const lineEdgeStart = d.spec.block || state.doc.lineAt(f).from === f;
    const lineEdgeEnd = d.spec.block || state.doc.lineAt(t).to === t;
    const lo = lineEdgeStart ? Math.max(0, f - 1) : f;
    const hi = lineEdgeEnd ? Math.min(state.doc.length, t + 1) : t;
    if (!(lo < to && hi > from)) return;
    const parts = structureOf(state, { from: f, to: t }, !!d.spec.preamble);
    if (parts.every((r) => r.from >= cover.from && r.to <= cover.to)) return;
    out.push({ from: Math.max(from, lo), to: Math.min(to, hi) });
    if (lines) for (const l of state.sliceDoc(f, t).split('\n')) if (l.trim()) lines.push(l.trim());
  });
  out.sort((a, b) => a.from - b.from);
  const merged: Range[] = [];
  for (const r of out) {
    const last = merged[merged.length - 1];
    if (last && r.from <= last.to) last.to = Math.max(last.to, r.to);
    else merged.push({ ...r });
  }
  return merged;
}

/** Whether `text` holds every line of `lines` as a line of its own, as many times as it is listed. */
export function holdsEvery(text: string, lines: string[]): boolean {
  if (!lines.length) return false;
  const need = new Map<string, number>();
  for (const l of lines) need.set(l, (need.get(l) ?? 0) + 1);
  const have = text.split('\n').map((l) => l.trim());
  for (const [l, n] of need) if (have.filter((h) => h === l).length < n) return false;
  return true;
}

/** Whether `pos` is a place text shows at: not on a hidden edge, not after a joined label, not past the end. */
function shows(state: EditorState, pos: number): boolean {
  return pos <= docLimit(state).limit && !structEdgeAt(state, pos) && !joinedTagEndingAt(state, pos);
}

/** The first stretch of [from,to] drawn as text (not hidden, not under a widget) that holds more than space. */
function firstDrawnText(state: EditorState, r: Range): Range | null {
  const covered: Range[] = [];
  keptAt(state, r.from, r.to)?.between(r.from, r.to, (f, t) => { if (t > f) covered.push({ from: Math.max(f, r.from), to: Math.min(t, r.to) }); });
  covered.sort((a, b) => a.from - b.from);
  let pos = r.from;
  const free: Range[] = [];
  for (const c of covered) { if (c.from > pos) free.push({ from: pos, to: c.from }); pos = Math.max(pos, c.to); }
  if (pos < r.to) free.push({ from: pos, to: r.to });
  for (const f of free) {
    // whole lines' breaks stay out of it: the input method gets only text on one line
    const text = state.sliceDoc(f.from, f.to);
    const m = /\S[^\n]*/.exec(text);
    if (!m) continue;
    const from = f.from + m.index;
    return { from, to: from + m[0].length };
  }
  return null;
}

/** Where text replacing [from,to] goes when every part of it is kept: on the side that shows. */
function placeFor(state: EditorState, from: number, to: number): number {
  if (shows(state, to)) return outOfPreamble(state, to);
  if (shows(state, from)) return outOfPreamble(state, from);
  return outOfPreamble(state, settleCaret(state, from, true));
}

/** A place in the folded preamble is no place for text: the first body position that shows instead. */
function outOfPreamble(state: EditorState, pos: number): number {
  const pre = preambleInfo(state);
  if (!pre || pos > pre.to || preambleShows(state)) return pos;
  return bodyStart(state, pre.to);
}

/** The first body position that shows, after a preamble ending at `preTo`. */
function bodyStart(state: EditorState, preTo: number): number {
  const body = Math.min(state.doc.length, preTo + 1);
  return structEdgeAt(state, body) ? settleCaret(state, body, false) : body;
}

/** Whether the editor counts a composition, written to or not (view.composing only counts one that has written). */
function imeLive(view: EditorView): boolean {
  const input = (view as unknown as { inputState?: { composing?: number } }).inputState;
  return (input?.composing ?? -1) >= 0;
}

/** How many compositions each view has begun: a settle scheduled at one composition's end must not end the next. */
const compositionsBegun = new WeakMap<EditorView, number>();

function beginComposition(view: EditorView): void {
  compositionsBegun.set(view, (compositionsBegun.get(view) ?? 0) + 1);
}

/** Settles the composition that just ended, after `delay`, unless another has begun since (its own end settles both). */
function settleAfterEnd(view: EditorView, delay: number): void {
  const at = compositionsBegun.get(view) ?? 0;
  setTimeout(() => {
    if ((compositionsBegun.get(view) ?? 0) !== at && imeLive(view)) return;
    settleComposition(view, true);
    markComposing(view, false);
  }, delay);
}

/** Drops the editor's count of a composition the browser has abandoned without a compositionend. */
function forgetComposition(view: EditorView): void {
  const input = (view as unknown as { inputState?: Record<string, unknown> }).inputState;
  if (!input) return;
  input.composing = -1;
  input.compositionFirstChange = null;
  input.compositionPendingChange = false;
}

/** Records that an input method's composition began or ended (imeOpen). */
function markComposing(view: EditorView, on: boolean): void {
  if (view.state.field(imeOpen, false) === on || (on && !preambleInfo(view.state))) return;
  view.dispatch({ effects: imeComposing.of(on) });
}

/** [from,to] widened over any drawn construct an end falls inside, as CodeMirror widens a deletion over an atomic range. */
export function widenToAtomic(state: EditorState, from: number, to: number): Range {
  let a = from;
  let b = to;
  keptAt(state, Math.max(0, from - 1), Math.min(state.doc.length, to + 1))?.between(from, to, (f, t) => {
    if (f < a && a < t) a = f;
    if (f < b && b < t) b = t;
  });
  return { from: a, to: b };
}

/**
 * Deletions, cuts, pastes, drops and typing over a selection in Visual keep
 * every hidden structure line the selection does not cover whole: only what
 * shows goes. Typing over a selection replaces exactly the selection, as
 * Backspace would delete it. A drop lands where a click would put the
 * caret, and a drag that would move hidden markup does not happen.
 */
export const structGuard = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !(tr.isUserEvent('delete') || tr.isUserEvent('input') || tr.isUserEvent('move')) || tr.annotation(structureAware)) return tr;
  // a composition is put in order before it starts (structCompose); Replace and completion change exactly the text they name
  // Replace and completion change exactly the text they name; a widget's own edit (a table cell, a formula) writes inside its construct
  if (tr.isUserEvent('input.replace') || tr.isUserEvent('input.complete') || tr.isUserEvent('input.comment') || tr.isUserEvent('input.visual')) return tr;
  const state = tr.startState;
  // a composition is left to the input method; composeRepair puts back what it took
  if (tr.isUserEvent('input.type.compose')) return tr;
  if (state.field(atomicField, false) === undefined) return tr;
  let changes: Array<{ from: number; to: number; insert: string }> = [];
  tr.changes.iterChanges((fromA, toA, _fB, _tB, text) => { changes.push({ from: fromA, to: toA, insert: text.toString() }); });
  const sel = state.selection.main;
  let rewritten = false;
  if (tr.isUserEvent('input.type') && !tr.isUserEvent('input.type.compose') && !sel.empty && state.selection.ranges.length === 1 && changes.length === 1
    && changes[0].from <= sel.to && changes[0].to >= sel.from
    && (changes[0].from !== sel.from || changes[0].to !== sel.to)) {
    // the DOM's selection can end inside a widget; the editor's selection is what was chosen
    changes = [{ from: sel.from, to: sel.to, insert: changes[0].insert }];
    rewritten = true;
  }
  if (tr.isUserEvent('input.type') && !sel.empty && state.selection.ranges.length === 1 && changes.length === 1
    && changes[0].from === sel.from && changes[0].to === sel.to) {
    // whole lines the DOM kept at the start of the selection (a line shown as source) are not typed text
    const removed = state.sliceDoc(sel.from, sel.to);
    const ins = changes[0].insert;
    let p = 0;
    while (p < removed.length && p < ins.length && removed[p] === ins[p]) p++;
    const cut = p > 0 ? removed.lastIndexOf('\n', p - 1) + 1 : 0;
    if (cut > 0) { changes[0].insert = ins.slice(cut); rewritten = true; }
  }
  if (tr.isUserEvent('input.drop') || tr.isUserEvent('move.drop')) {
    // a drop lands where a click there would put the caret, never on or past hidden structure
    for (const c of changes) {
      if (c.from !== c.to || !c.insert) continue;
      const p = settleCaret(state, c.from, false);
      // with no text to land on (an empty body) it becomes a line of its own beside the hidden one
      const e = structEdgeAt(state, p) ? edgeInsert(state, p, c.insert) : null;
      if (e) { c.from = c.to = e.from; c.insert = e.insert; rewritten = true; }
      else if (p !== c.from) { c.from = c.to = p; rewritten = true; }
    }
    changes.sort((a, b) => a.from - b.from);
  }
  // a selection deleted takes what Backspace would: a construct an end of it falls inside goes whole.
  // Only the person's selection: a widget's own edit (a table cell, a formula) writes inside its construct.
  if (tr.isUserEvent('delete') || tr.isUserEvent('input.type') || tr.isUserEvent('input.paste')) {
    for (const c of changes) {
      if (c.to <= c.from) continue;
      const chosen = state.selection.ranges.find((r) => !r.empty && r.from <= c.from && r.to >= c.to);
      if (!chosen) continue;
      const w = widenToAtomic(state, c.from, c.to);
      if (w.from !== c.from || w.to !== c.to) { c.from = w.from; c.to = w.to; rewritten = true; }
    }
  }
  const out: ChangeSpec[] = [];
  let kept = false;
  let caret: number | null = null;
  for (const c of changes) {
    if (c.to <= c.from) { out.push(c); continue; }
    const lines: string[] = [];
    // a structure goes whole only when the person chose it whole: the selection, not a command's line-wide reach
    const chosen = state.selection.ranges.find((r) => !r.empty && r.from < c.to && r.to > c.from);
    const cover = chosen ? (() => { const w = widenToAtomic(state, chosen.from, chosen.to); return { from: Math.max(c.from, w.from), to: Math.min(c.to, w.to) }; })()
      : tr.isUserEvent('delete.line') ? { from: c.to, to: c.to } : { from: c.from, to: c.to };
    let keep = keptIn(state, c.from, c.to, lines, cover);
    // pasted source that holds every hidden line it would replace, as many times, puts them back: nothing is doubled
    if (keep.length && tr.isUserEvent('input.paste') && holdsEvery(c.insert, lines)) keep = [];
    if (!keep.length) { out.push(c); continue; }
    kept = true;
    let pos = c.from;
    let placed = false;
    // the removed gaps; the text goes into the first one that shows, else beside them where text shows
    const gaps: Range[] = [];
    for (const k of keep) {
      if (k.from > pos) gaps.push({ from: pos, to: k.from });
      pos = Math.max(pos, k.to);
    }
    if (pos < c.to) gaps.push({ from: pos, to: c.to });
    const home = gaps.find((g) => shows(state, g.from));
    for (const g of gaps) out.push({ from: g.from, to: g.to, insert: g === home ? c.insert : '' });
    if (home) caret ??= home.from;
    else {
      const at = placeFor(state, c.from, c.to);
      caret ??= at;
      if (c.insert) out.push({ from: at, insert: c.insert });
    }
  }
  if (!kept && !rewritten) return tr;
  if (kept && tr.isUserEvent('move')) return { selection: state.selection };
  const cs = state.changes(out);
  let selection: EditorSelection;
  if (changes.length === 1) {
    const ins = changes[0].insert.length;
    const anchor = caret === null ? cs.mapPos(changes[0].from, -1) + ins : cs.mapPos(caret, -1) + ins;
    selection = EditorSelection.single(Math.min(anchor, cs.newLength));
  } else {
    selection = state.selection.map(cs, 1);
  }
  const spec: TransactionSpec = { changes: cs, selection, scrollIntoView: true, userEvent: tr.annotation(Transaction.userEvent) };
  return spec;
});

/** The text of [from,to] that a deletion keeps none of: what shows. */
function removedText(state: EditorState, from: number, to: number): string {
  const keep = keptIn(state, from, to);
  let text = '';
  let pos = from;
  for (const k of keep) { if (k.from > pos) text += state.sliceDoc(pos, k.from); pos = Math.max(pos, k.to); }
  if (pos < to) text += state.sliceDoc(pos, to);
  return text;
}

/**
 * A cut that keeps hidden lines (structGuard) puts on the clipboard only
 * what it removes, so pasting it elsewhere moves text and never doubles a
 * \begin or an \end; with several ranges, their texts one per line.
 */
export const structCut = EditorView.domEventHandlers({
  cut(e, view) {
    const { state } = view;
    const ranges = state.selection.ranges.filter((r) => !r.empty);
    if (!ranges.length || !e.clipboardData || state.readOnly) return false;
    if (!ranges.some((r) => keptIn(state, r.from, r.to).length)) return false;
    const text = ranges.map((r) => { const w = widenToAtomic(state, r.from, r.to); return removedText(state, w.from, w.to); }).join(state.lineBreak);
    e.preventDefault();
    e.clipboardData.clearData();
    e.clipboardData.setData('text/plain', text);
    recordOwnCopy(text);
    // a caret, as after Backspace: what stays of the selection must not go with the next key
    const selection = state.selection.ranges.length === 1 ? { anchor: ranges[0].from } : undefined;
    view.dispatch({ changes: ranges.map((r) => ({ from: r.from, to: r.to })), selection, userEvent: 'delete.cut', scrollIntoView: true });
    return true;
  },
});

/**
 * An input method announces itself with a keydown (key "Process", code
 * 229) before its composition begins. Over a selection that holds or
 * touches hidden or drawn source, what Backspace would delete goes then,
 * and the caret goes into text drawn as text, so the composition begins
 * from a plain caret. Where no such key comes first (Safari's order,
 * dictation, handwriting), the composition runs as the input method makes
 * it and composeRepair puts the hidden source back when it ends.
 */
function beforeComposition(view: EditorView): boolean {
  const { state } = view;
  if (state.field(atomicField, false) === undefined || state.readOnly) return false;
  const sel = state.selection;
  if (sel.ranges.length !== 1 || !(touchesHidden(state, sel.main) || headingEdit(state, sel.main.from, sel.main.to))) return false;
  view.dispatch(state.update({ changes: { from: sel.main.from, to: sel.main.to }, selection: { anchor: sel.main.from }, userEvent: 'delete.selection.inner.key' }));
  const st = view.state;
  const at = st.selection.main.head;
  if (!drawnAt(st, at)) {
    const next = firstDrawnText(st, { from: at, to: Math.min(st.doc.length, at + 2000) });
    const target = next ? next.from : settleCaret(st, at, false);
    if (target !== at) view.dispatch({ selection: { anchor: target }, userEvent: 'select' });
  }
  return true;
}

/** Whether a caret at pos sits in text drawn as text: on a line with some, and never on or inside hidden source. */
function drawnAt(state: EditorState, pos: number): boolean {
  const line = state.doc.lineAt(pos);
  if (!firstDrawnText(state, { from: line.from, to: line.to })) return false;
  let inside = false;
  keptAt(state, line.from, line.to)?.between(line.from, line.to, (f, t, d) => {
    if (t <= f) return;
    if ((f < pos && pos < t) || ((f === pos || t === pos) && f <= line.from && t >= line.to) || (d.spec.struct && (f === pos || t === pos) && !d.spec.tag)) inside = true;
  });
  return !inside;
}

/** Marks what atCompositionStart changes as the composition begins: it readies the composition and never ends it. */
const composeSetup = Annotation.define<boolean>();

/**
 * Where no keydown came first, the composition is about to replace a
 * selection the browser can only partly see. Nothing may move under it
 * once it runs, so before it does: what Backspace would delete goes,
 * except one stretch of text drawn as text, which stays selected for the
 * input method to replace. Where Backspace deletes no such text (only a
 * hidden line break), the character after the caret is selected instead
 * and put back after the composed text when the composition ends.
 */
function atCompositionStart(view: EditorView): void {
  const { state } = view;
  if (state.field(atomicField, false) === undefined || state.readOnly) return;
  const sel = state.selection;
  if (sel.ranges.length === 1 && sel.main.empty && structEdgeAt(state, sel.main.head)) {
    // a caret on a hidden edge (an empty body): to text beside it, or a line of its own where there is none
    const head = sel.main.head;
    const settled = settleCaret(state, head, false);
    if (settled !== head && !structEdgeAt(state, settled)) view.dispatch({ selection: { anchor: settled }, userEvent: 'select' });
    else {
      const e = edgeInsert(state, head, '');
      if (e) view.dispatch({ changes: { from: e.from, insert: e.insert }, selection: { anchor: e.from + e.offset }, userEvent: 'input', annotations: structureAware.of(true) });
    }
    view.contentDOM.blur();
    view.focus();
    return;
  }
  if (sel.ranges.length !== 1 || !touchesHidden(state, sel.main)) return;
  const { from, to } = sel.main;
  const del = state.update({ changes: { from, to }, selection: { anchor: from }, userEvent: 'delete.selection.inner' });
  const spans: Range[] = [];
  let inserts = false;
  del.changes.iterChanges((a, b, _c, _d, text) => { if (text.length) inserts = true; if (b > a) spans.push({ from: a, to: b }); });
  if (inserts) return;
  let home: Range | null = null;
  for (const g of spans) if ((home = firstDrawnText(state, g))) break;
  if (home) {
    const h = home;
    const rest: Range[] = [];
    for (const g of spans) {
      if (h.from >= g.from && h.to <= g.to) {
        if (h.from > g.from) rest.push({ from: g.from, to: h.from });
        if (g.to > h.to) rest.push({ from: h.to, to: g.to });
      } else rest.push(g);
    }
    const cs = state.changes(rest);
    view.dispatch({ changes: cs, selection: EditorSelection.single(cs.mapPos(h.from, 1), cs.mapPos(h.to, -1)), userEvent: 'delete.selection', filter: false, annotations: composeSetup.of(true) });
    return;
  }
  // Backspace leaves no text of it: borrow the character beside the caret it would leave
  const cs = state.changes(spans);
  const after = cs.apply(state.doc);
  // the caret Backspace leaves, on the side drawn as text
  const ahead = drawnAt(state, to) || drawnAt(state, from) ? null : firstDrawnText(state, { from: to, to: Math.min(state.doc.length, to + 2000) });
  const caret = drawnAt(state, to) ? cs.mapPos(to, 1) : drawnAt(state, from) ? cs.mapPos(from, -1) : ahead ? cs.mapPos(ahead.from, 1) : null;
  const line = caret === null ? null : after.lineAt(caret);
  const next = line && caret! < line.to ? caret : null;
  const prev = line && caret! > line.from ? caret! - 1 : null;
  const at = next ?? prev;
  if (at === null || caret === null) {
    view.dispatch({ changes: cs, selection: { anchor: caret ?? cs.mapPos(from, -1) }, userEvent: 'delete.selection', filter: false, annotations: composeSetup.of(true) });
    return;
  }
  view.dispatch({
    changes: cs, selection: EditorSelection.single(at, at + 1), userEvent: 'delete.selection', filter: false, annotations: composeSetup.of(true),
    effects: borrow.of({ pos: at, text: after.sliceString(at, at + 1), after: at === next }),
  });
}

export const structCompose = EditorView.domEventHandlers({
  keydown(e, view) {
    if (e.isComposing || (e.keyCode !== 229 && e.key !== 'Process')) return false;
    beforeComposition(view);
    return false;
  },
  compositionstart(_e, view) {
    beginComposition(view);
    atCompositionStart(view);
    markComposing(view, true);
    return false;
  },
});

/** The lines that show in the selection: never one Visual hides, nor one holding hidden markup, unless the selection takes its structure whole. */
function visibleLinesIn(state: EditorState): Array<{ from: number; to: number; text: string }> {
  const out: Array<{ from: number; to: number; text: string }> = [];
  const seen = new Set<number>();
  for (const r of state.selection.ranges) {
    const span = { from: state.doc.lineAt(r.from).from, to: state.doc.lineAt(r.to).to };
    for (let n = state.doc.lineAt(span.from).number; n <= state.doc.lineAt(span.to).number; n++) {
      const line = state.doc.line(n);
      if (seen.has(line.from)) continue;
      seen.add(line.from);
      let hidden = false;
      keptAt(state, line.from, line.to)?.between(line.from, line.to, (f, t, d) => {
        if (!d.spec.struct || d.spec.tag || t < line.from || f > line.to) return;
        const parts = structureOf(state, { from: f, to: t }, !!d.spec.preamble);
        if (!parts.every((p) => p.from >= span.from && p.to <= span.to)) hidden = true;
      });
      // a \begin or \end line Visual draws (a titled frame's head) is structure too
      const env = /^\s*\\(?:begin|end)\s*\{\s*([A-Za-z*]+)\s*\}/.exec(line.text);
      if (!hidden && env) {
        // a frame's head with its title, and every structure environment Visual draws, is structure
        if (env[1] === 'frame' || env[1] === 'document' || envKind(envSet(state), env[1])) hidden = true;
        keptAt(state, line.from, line.to)?.between(line.from, line.to, (f, t) => { if (t > f && f < line.to && t > line.from) hidden = true; });
      }
      if (!hidden) out.push({ from: line.from, to: line.to, text: line.text });
    }
  }
  return out;
}

/**
 * Mod-/ in Visual toggles a line comment on the lines that show, and
 * decides by them alone: a hidden \begin or a frame's title line is never
 * commented, and a second press uncomments what the first commented.
 */
export const commentKeepingStructure: StateCommand = ({ state, dispatch }) => {
  if (state.field(atomicField, false) === undefined || state.readOnly) return false;
  const lines = visibleLinesIn(state).filter((l) => l.text.trim());
  if (!lines.length) return true;
  const commented = lines.every((l) => /^\s*%/.test(l.text));
  const changes: ChangeSpec[] = lines.map((l) => {
    const indent = /^\s*/.exec(l.text)![0].length;
    if (!commented) return { from: l.from + indent, insert: '% ' };
    const m = /^(\s*)% ?/.exec(l.text)!;
    return { from: l.from + m[1].length, to: l.from + m[0].length };
  });
  const cs = state.changes(changes);
  dispatch(state.update({ changes: cs, selection: state.selection.map(cs, 1), userEvent: 'input.comment', scrollIntoView: true, annotations: structureAware.of(true) }));
  return true;
};

/** Tab and Shift-Tab (Mod-] and Mod-[) over a selection indent only the lines that show; a caret keeps the usual meaning. */
export function indentKeepingStructure(more: boolean): StateCommand {
  return ({ state, dispatch }) => {
    if (state.field(atomicField, false) === undefined || state.readOnly) return false;
    if (state.selection.ranges.every((r) => r.empty)) return false;
    const lines = visibleLinesIn(state).filter((l) => l.text.trim());
    const unit = '  ';
    const changes: ChangeSpec[] = [];
    for (const l of lines) {
      if (more) changes.push({ from: l.from, insert: unit });
      else {
        const m = /^( {1,2}|\t)/.exec(l.text);
        if (m) changes.push({ from: l.from, to: l.from + m[0].length });
      }
    }
    if (!changes.length) return true;
    const cs = state.changes(changes);
    dispatch(state.update({ changes: cs, selection: state.selection.map(cs, 1), userEvent: more ? 'input.indent' : 'delete.dedent', scrollIntoView: true, annotations: structureAware.of(true) }));
    return true;
  };
}

/**
 * End on a line whose \label is joined from the line below stops at the
 * end of the text, before the tag; only a step right from there goes past.
 */
export function endBeforeTag(view: EditorView): boolean {
  const sel = view.state.selection;
  if (sel.ranges.length > 1 || !sel.main.empty) return false;
  const { state } = view;
  // an own-line \label drawn at the end of this line: End stops on the text before it, whatever lies after
  const line = state.doc.lineAt(sel.main.head);
  const target = view.moveToLineBoundary(sel.main, true).head;
  let joined = false;
  atomicDecoAt(state, line.to, Math.min(state.doc.length, line.to + 1))?.between(line.to, line.to, (from, _to, d) => { if (d.spec.joined && from === line.to) joined = true; });
  if (joined && (target > line.to || sel.main.head === line.to)) {
    if (sel.main.head !== line.to) view.dispatch({ selection: { anchor: line.to }, scrollIntoView: true, userEvent: 'select' });
    return true;
  }
  const tag = joinedTagEndingAt(state, target);
  if (!tag) return false;
  view.dispatch({ selection: { anchor: tag.from }, scrollIntoView: true, userEvent: 'select' });
  return true;
}

/**
 * Text typed over a selection that holds or touches hidden structure is
 * put in here, not left to the browser: over a widget the browser may type
 * nothing, or rewrite the text around it. Here it replaces exactly what
 * Backspace deletes, through structGuard.
 */
/** Whether a selection range holds or touches hidden structure or a drawn block. */
function touchesHidden(state: EditorState, r: SelectionRange): boolean {
  if (r.empty) return false;
  let hit = false;
  const a = Math.max(0, r.from - 1);
  const b = Math.min(state.doc.length, r.to + 1);
  keptAt(state, a, b)?.between(a, b, (_f, _t, d) => { if (d.spec.struct || d.spec.block) hit = true; });
  return hit;
}

function typeOver(view: EditorView, text: string, target: EventTarget | null): boolean {
  // a widget's own field (a table cell, the formula editor) takes its own keys
  if (target instanceof HTMLElement && target !== view.contentDOM && target.closest('input, textarea, math-field, [contenteditable="true"]') !== view.contentDOM) return false;
  const { state } = view;
  if (state.readOnly || state.field(atomicField, false) === undefined) return false;
  if (!state.selection.ranges.some((r) => touchesHidden(state, r))) return false;
  view.dispatch(state.update(state.replaceSelection(text), { userEvent: 'input.type', scrollIntoView: true }));
  return true;
}

export const structType = EditorView.domEventHandlers({
  // a key: with the selection starting on a widget the browser sends no input at all
  keydown(e, view) {
    if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.defaultPrevented) return false;
    if (!typeOver(view, e.key, e.target)) return false;
    e.preventDefault();
    return true;
  },
  // text an input method or a script sends without a key
  beforeinput(e, view) {
    if (e.inputType !== 'insertText' || !e.data || e.isComposing || e.defaultPrevented) return false;
    if (!typeOver(view, e.data, e.target)) return false;
    e.preventDefault();
    return true;
  },
});

// ---------------------------------------------------------------- the protection model

/**
 * Marks a change that already keeps hidden structure as it should: the
 * commands here that work on the lines that show, the repairs below, and
 * deliberate edits of the whole source (formatting, a rename, a revert).
 */
export const structureAware = Annotation.define<boolean>();

/**
 * Every change is protected by default; only these are not: remote updates,
 * undo and redo, Replace, completion, a widget's own edit, document
 * formatting, and changes marked structureAware.
 */
function exempt(tr: Transaction): boolean {
  if (fullyExempt(tr)) return true;
  for (const ev of ['input.replace', 'input.visual', 'input.format']) if (tr.isUserEvent(ev)) return true;
  // a completion at a caret changes the word it completes; over a selection it replaces as typing does
  return tr.isUserEvent('input.complete') && tr.startState.selection.ranges.every((r) => r.empty);
}

/**
 * Exempt from the invariant too: remote updates, undo and redo, and marked
 * changes. Replace (it changes exactly the matches the person chose, a
 * hidden \begin's name among them) and a widget's own edit (inside its
 * construct) are left out of the invariant as well.
 */
export function fullyExempt(tr: Transaction): boolean {
  if (!tr.docChanged || tr.annotation(structureAware) || remote(tr)) return true;
  if (tr.isUserEvent('undo') || tr.isUserEvent('redo')) return true;
  return tr.startState.field(atomicField, false) === undefined;
}

export const composing = (tr: Transaction) => tr.isUserEvent('input.type.compose');

/** Typing, pasting, dropping and deleting: reshaped by structGuard and filtered part by part. */
function typingLike(tr: Transaction): boolean {
  return tr.isUserEvent('input.type') || tr.isUserEvent('input.paste') || tr.isUserEvent('input.drop') || tr.isUserEvent('move.drop')
    || tr.isUserEvent('delete') || tr.annotation(Transaction.userEvent) === 'input';
}

/**
 * `after`: text that went into the piece goes back after it, not before (the preamble: nothing may stand before \documentclass).
 * `drawn`: markup of a drawn element, and which side of text written over it it goes back on: 'before' (an opening
 * `\section{`, a chip) or 'after' (a closing brace). `shown`: that markup shows as source beside the caret.
 */
type Piece = { from: number; to: number; text: string; line: boolean; after?: boolean; drawn?: 'before' | 'after'; shown?: boolean };
/** A piece of the composition snapshot: `a`/`b` its mapped ends, `lo` its start mapped to the front of text written over it. */
type Mapped = Piece & { a: number; b: number; lo: number };

/**
 * The hidden source in [lo, hi] (whole document without bounds) that an
 * edit must leave as it is: every hidden piece, with the line break on each
 * side of a hidden line as a piece of its own, except those whose structure
 * a selection of the state takes whole.
 */
export function protectedPieces(state: EditorState, lo = 0, hi = state.doc.length, lines?: string[]): Piece[] {
  const sel = state.selection.ranges.filter((r) => !r.empty).map((r) => widenToAtomic(state, r.from, r.to));
  const len = state.doc.length;
  const out: Piece[] = [];
  const a = Math.max(0, lo - 1);
  const b = Math.min(len, hi + 1);
  keptAt(state, a, b)?.between(a, b, (f, t, d) => {
    if (!d.spec.struct || d.spec.tag || f === t) return;
    const parts = structureOf(state, { from: f, to: t }, !!d.spec.preamble);
    if (sel.some((r) => parts.every((p) => p.from >= r.from && p.to <= r.to))) return;
    const startsLine = d.spec.block || state.doc.lineAt(f).from === f;
    const endsLine = d.spec.block || state.doc.lineAt(t).to === t;
    if (startsLine && f > 0 && state.sliceDoc(f - 1, f) === '\n') out.push({ from: f - 1, to: f, text: '\n', line: false });
    out.push({ from: f, to: t, text: state.sliceDoc(f, t), line: startsLine && endsLine, after: !!d.spec.preamble });
    if (endsLine && t < len && state.sliceDoc(t, t + 1) === '\n') out.push({ from: t, to: t + 1, text: '\n', line: false, after: !!d.spec.preamble });
    if (lines) for (const l of state.sliceDoc(f, t).split('\n')) if (l.trim()) lines.push(l.trim());
  });
  // a line break shared by two hidden lines is one piece
  out.sort((x, y) => x.from - y.from || x.to - y.to);
  return out.filter((p, k) => !k || p.from !== out[k - 1].from || p.to !== out[k - 1].to);
}

/** Whether a reveal shows a closed unit's source (a chip's): the caret is inside it and its source is the text being edited. */
function revealsClosedUnit(state: EditorState, r: Range): boolean {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(r.from, 1); n && n.from === r.from; n = n.parent) {
    if (n.to === r.to && isClosed(n, state.doc)) return true;
  }
  return false;
}

/**
 * The markup of drawn elements in [lo, hi] (a heading's `\section{` and `}`, a chip's source, a margin tag), drawn or
 * shown beside the text a caret is in, except a chip the caret is inside and what a selection of the state takes whole.
 * An input method composes over the source, markup included, while only the drawn text shows.
 */
function drawnPieces(state: EditorState, lo: number, hi: number): Piece[] {
  const sel = state.selection.ranges.filter((r) => !r.empty).map((r) => widenToAtomic(state, r.from, r.to));
  const all = state.field(revealField, false)?.ranges ?? [];
  const reveals = all.filter((r) => revealsClosedUnit(state, r));
  const found: Range[] = [];
  for (const d of atomicRangesIn(state, reveals, lo, hi)) {
    const { from: f, to: t } = d;
    if (f === t || (d.value.spec.struct && !d.value.spec.tag) || d.value.spec.preamble) continue;
    if (sel.some((r) => r.from <= f && r.to >= t)) continue;
    found.push({ from: f, to: t });
  }
  found.sort((x, y) => x.from - y.from || x.to - y.to);
  const starts = new Set(found.map((r) => r.from));
  const tree = syntaxTree(state);
  return found.map((r) => {
    // markup that ends a construct another piece opens: what is written over it goes before it
    let closes = false;
    for (let n: SyntaxNode | null = tree.resolveInner(r.from, 1); n && n.to <= r.to; n = n.parent) if (n.from < r.from && starts.has(n.from)) closes = true;
    return { from: r.from, to: r.to, text: state.sliceDoc(r.from, r.to), line: false, drawn: closes ? 'after' : 'before', shown: all.some((v) => v.from <= r.from && v.to >= r.to) };
  });
}

/** A transaction's changes with what each keeps of the text it replaces left out: an input method may rewrite a whole word to change one letter. */
function trimmedChanges(tr: Transaction): ChangeSet {
  const specs: ChangeSpec[] = [];
  tr.changes.iterChanges((fromA, toA, _fB, _tB, text) => {
    const del = tr.startState.sliceDoc(fromA, toA);
    const ins = text.toString();
    let p = 0;
    while (p < del.length && p < ins.length && del[p] === ins[p]) p++;
    let q = 0;
    while (q < del.length - p && q < ins.length - p && del[del.length - 1 - q] === ins[ins.length - 1 - q]) q++;
    if (toA - q > fromA + p || ins.length - q > p) specs.push({ from: fromA + p, to: toA - q, insert: ins.slice(p, ins.length - q) });
  });
  return tr.startState.changes(specs);
}

function changedSpan(tr: Transaction): Range | null {
  let lo = Infinity;
  let hi = -1;
  tr.changes.iterChangedRanges((fromA, toA) => { lo = Math.min(lo, fromA); hi = Math.max(hi, toA); });
  return hi < 0 ? null : { from: lo, to: hi };
}

function pastedText(tr: Transaction): string {
  let pasted = '';
  tr.changes.iterChanges((_a, _b, _c, _d, text) => { pasted += text.toString(); });
  return pasted;
}

/** A copy pasted back: it holds every hidden line it would replace, so nothing hidden is lost or doubled. */
function pastedBack(tr: Transaction, lines: string[]): boolean {
  return tr.isUserEvent('input.paste') && holdsEvery(pastedText(tr), lines);
}

/** The protected pieces of a typing-like edit as change-filter ranges (touching ones stay apart: text may go in between). */
export function protectedRanges(tr: Transaction): number[] | null {
  const span = changedSpan(tr);
  if (!span) return null;
  const lines: string[] = [];
  const pieces = protectedPieces(tr.startState, span.from, span.to, lines);
  if (!pieces.length || pastedBack(tr, lines)) return null;
  const flat: number[] = [];
  for (const p of pieces) {
    if (flat.length && p.from < flat[flat.length - 1]) flat[flat.length - 1] = Math.max(flat[flat.length - 1], p.to);
    else flat.push(p.from, p.to);
  }
  return flat;
}

/**
 * Typing, pasting and deleting keep what they may of a change: the parts
 * that would change hidden source are dropped before it applies, whatever
 * path the edit takes (a key, the DOM, execCommand, a script).
 */
export const structProtect = EditorState.changeFilter.of((tr) => {
  if (exempt(tr) || composing(tr) || !typingLike(tr)) return true;
  if (reshapedByGuard(tr)) return true;
  const kept = protectedRanges(tr);
  // a delete key in the body stops at an open preamble as at the folded one
  const pre = tr.isUserEvent('delete') && preambleShows(tr.startState) ? preambleInfo(tr.startState) : null;
  if (!pre || !tr.startState.selection.ranges.every((r) => r.empty && r.head > pre.to)) return kept ?? true;
  return [0, pre.to + 1, ...(kept ?? []).map((p) => Math.max(p, pre.to + 1))];
});

/**
 * The edits structGuard reshapes and protects itself: text typed or pasted
 * over the selection (it replaces exactly the selection, so its text must
 * not be cut away first) and drops (moved to where a click would put the
 * caret). A change filter runs before any transaction filter and would drop
 * their text where it starts on a protected line break.
 */
function reshapedByGuard(tr: Transaction): boolean {
  if (tr.isUserEvent('input.drop') || tr.isUserEvent('move.drop')) return true;
  if (!(tr.isUserEvent('input.paste') || (tr.isUserEvent('input.type') && !composing(tr)))) return false;
  const sel = tr.startState.selection;
  if (sel.ranges.length !== 1 || sel.main.empty) return false;
  let touches = false;
  tr.changes.iterChangedRanges((fromA, toA) => { if (fromA <= sel.main.to && toA >= sel.main.from) touches = true; });
  return touches;
}

/** Whether a change reaches protected source: deletes into a piece or its line breaks, or inserts on or inside a hidden piece. */
function reaches(tr: Transaction, pieces: Piece[]): boolean {
  const state = tr.startState;
  let hit = false;
  tr.changes.iterChanges((fromA, toA) => {
    for (const p of pieces) {
      if (toA > fromA ? toA > p.from && fromA < p.to : p.text !== '\n' && fromA >= p.from && fromA <= p.to) hit = true;
    }
  });
  if (hit) return true;
  // over a selection that holds hidden source, a command reaching its lines (a wrap, a list, a copied line) would
  // split or repeat a structure it does not hold whole
  for (const r of state.selection.ranges) {
    if (r.empty) continue;
    const span = { from: state.doc.lineAt(r.from).from, to: state.doc.lineAt(r.to).to };
    if (!pieces.some((p) => p.text !== '\n' && p.from < span.to && p.to > span.from)) continue;
    tr.changes.iterChangedRanges((fromA, toA) => { if (fromA >= span.from && toA <= span.to + 1) hit = true; });
  }
  return hit;
}

/**
 * Every other change (a command, the palette, the toolbar, a plugin) goes
 * whole or not at all: never half of it, as a moved line that kept its
 * copy and lost its original. One that replaces the selection with text
 * (Insert equation, a snippet) replaces what Backspace would delete there,
 * as typing does.
 */
export const structWhole = EditorState.transactionFilter.of((tr) => {
  if (exempt(tr) || composing(tr) || typingLike(tr)) return tr;
  const state = tr.startState;
  const span = changedSpan(tr);
  if (!span) return tr;
  const pieces = protectedPieces(state, span.from, span.to);
  // the selection's own lines count too (a command may reach any of them)
  for (const r of state.selection.ranges) if (!r.empty) pieces.push(...protectedPieces(state, state.doc.lineAt(r.from).from, state.doc.lineAt(r.to).to));
  if (!pieces.length || !reaches(tr, pieces)) return tr;
  const changes: Array<{ from: number; to: number; insert: string }> = [];
  tr.changes.iterChanges((fromA, toA, _b, _c, text) => { changes.push({ from: fromA, to: toA, insert: text.toString() }); });
  const sel = state.selection;
  const c0 = changes[0];
  if (changes.length === 1 && sel.ranges.length === 1 && !sel.main.empty && c0.to === sel.main.to && c0.from < sel.main.from && c0.from >= state.doc.lineAt(sel.main.from).from && !crossedPreamble(state)) {
    // a completion: it replaces its word before the selection and the selection; the selection goes as Backspace takes it
    const del = state.update({ changes: { from: sel.main.from, to: sel.main.to }, selection: { anchor: sel.main.from }, userEvent: 'delete.selection.inner' });
    const parts: ChangeSpec[] = [{ from: c0.from, to: sel.main.from, insert: c0.insert }];
    del.changes.iterChanges((a, b, _c, _d, text) => parts.push({ from: a, to: b, insert: text }));
    const cs = state.changes(parts);
    return { changes: cs, selection: { anchor: cs.mapPos(sel.main.from, -1) }, scrollIntoView: true, userEvent: tr.annotation(Transaction.userEvent), annotations: structureAware.of(true) };
  }
  if (changes.length === 1 && sel.ranges.length === 1 && !sel.main.empty && changes[0].from === sel.main.from && changes[0].to === sel.main.to) {
    const typed = state.update({ changes: changes[0], selection: { anchor: sel.main.from + changes[0].insert.length }, userEvent: 'input.type.inner', scrollIntoView: true });
    return { changes: typed.changes, selection: typed.selection, scrollIntoView: true, userEvent: 'input.type', annotations: structureAware.of(true) };
  }
  return [];
});

/** Changes that put back what a change removed of the pieces, at their mapped places, leaving any text that went in there beside them. */
/** A repair change; `moved`: it carries text written into the preamble out after it. */
type Repair = { from: number; to: number; insert: string; moved?: boolean };

function repairOf(doc: Text, pieces: Mapped[]): Repair[] {
  const out: Repair[] = [];
  for (const p of pieces) {
    const a = p.a;
    const b = Math.max(p.a, p.b);
    if (p.drawn && p.b <= p.a) {
      // written over whole: the markup goes back on its side of the written text, never inside a repair before it
      const at = Math.max(p.drawn === 'after' ? p.a : p.lo, out.length ? out[out.length - 1].to : 0);
      out.push({ from: at, to: at, insert: p.text });
      continue;
    }
    const cur = doc.sliceString(a, b);
    if (cur === p.text) continue;
    // a hidden line indented anew (formatting) is still the same line
    if (p.text.trim() && cur.trim() === p.text.trim() && cur.split('\n').length === p.text.split('\n').length) continue;
    let pre = 0;
    while (pre < cur.length && pre < p.text.length && cur[pre] === p.text[pre]) pre++;
    let suf = 0;
    while (suf < cur.length - pre && suf < p.text.length - pre && cur[cur.length - 1 - suf] === p.text[p.text.length - 1 - suf]) suf++;
    const extra = cur.slice(pre, cur.length - suf);
    // an edit within markup that shows as source and leaves both its ends is the person's own edit of it (`\section*`, `\subsection`,
    // `\Emph`): a region that reaches past the markup takes one of its ends. Hidden markup is never the person's to edit this way.
    if (p.drawn && p.shown && pre > 0 && suf > 0) continue;
    // text that went into a hidden line stays, on a line of its own before it (after the preamble)
    const insert = !extra ? p.text : p.line ? (p.after ? `${p.text}\n${extra}` : `${extra}\n${p.text}`) : p.after || p.drawn === 'before' ? p.text + extra : extra + p.text;
    if (out.length && a < out[out.length - 1].to) continue;
    out.push({ from: a, to: b, insert, moved: !!extra && p.after });
  }
  return out;
}

/**
 * The invariant under all of it: after any change that is not exempt, a
 * hidden piece it removed or changed (its structure not taken whole by the
 * selection) is put back in the same transaction. It covers the paths no
 * one has found yet.
 */
export const structInvariant = Prec.highest(EditorState.transactionFilter.of((tr) => {
  if (fullyExempt(tr) || composing(tr) || tr.isUserEvent('input.replace') || tr.isUserEvent('input.visual')) return tr;
  const span = changedSpan(tr);
  if (!span) return tr;
  const pieces = protectedPieces(tr.startState, span.from, span.to);
  if (!pieces.length) return tr;
  const mapped = pieces.map((p) => ({ ...p, a: tr.changes.mapPos(p.from, 1), b: tr.changes.mapPos(p.to, -1), lo: tr.changes.mapPos(p.from, -1) }));
  const repair = repairOf(tr.newDoc, mapped);
  if (!repair.length) return tr;
  // a copy pasted back holds the lines it replaced: nothing is lost
  const lost = mapped.filter((p) => p.text.trim() && tr.newDoc.sliceString(p.a, Math.max(p.a, p.b)) !== p.text).flatMap((p) => p.text.split('\n').map((l) => l.trim()).filter(Boolean));
  if (tr.isUserEvent('input.paste') && holdsEvery(pastedText(tr), lost)) return tr;
  return [tr, { changes: repair, sequential: true, annotations: structureAware.of(true) }];
}));

/**
 * An edit that would leave the caret in the folded preamble (Backspace over
 * a selection from the top) leaves it at the first body position that
 * shows: text typed next goes where it can be seen.
 */
export const preambleCaret = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || fullyExempt(tr) || composing(tr) || !(tr.isUserEvent('delete') || tr.isUserEvent('input'))) return tr;
  const state = tr.startState;
  const pre = preambleInfo(state);
  if (!pre || preambleShows(state)) return tr;
  const sel = tr.newSelection;
  if (sel.ranges.length !== 1 || !sel.main.empty || sel.main.head > pre.to) return tr;
  const target = outOfPreamble(state, sel.main.head);
  if (target === sel.main.head) return tr;
  return [tr, { selection: { anchor: Math.min(tr.changes.mapPos(target, 1), tr.newDoc.length) }, sequential: true }];
});

// ---------------------------------------------------------------- compositions


/**
 * The hidden source as it was when a composition began, mapped through
 * every change since. Mid-composition nothing is filtered (changing the
 * text under an input method desynchronises it: doubled text, a stuck
 * composition); when it ends, composeRepair puts back what it removed.
 */
type Borrowed = { pos: number; end: number; text: string; after: boolean };
const borrow = StateEffect.define<{ pos: number; text: string; after: boolean }>();

/** A character the composition was given to replace so it could start beside hidden source; it goes back when it ends. */
const composeBorrow = StateField.define<Borrowed | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(borrow)) return { pos: e.value.pos, end: e.value.pos + 1, text: e.value.text, after: e.value.after };
    if (tr.effects.some((e) => e.is(composeOver))) return null;
    // any other edit before the composition writes means it never came: nothing was lent
    if (value && tr.docChanged && !composing(tr) && !tr.state.field(composeHold, false)) return null;
    if (value && tr.docChanged) value = { ...value, pos: tr.changes.mapPos(value.pos, -1), end: tr.changes.mapPos(value.end, 1) };
    return value;
  },
});

export const composeSnapshot = StateField.define<Mapped[] | null>({
  create: () => null,
  update(value, tr) {
    if (tr.effects.some((e) => e.is(composeOver))) return null;
    if (!value && composing(tr) && tr.docChanged && tr.startState.field(atomicField, false) !== undefined) {
      const st = tr.startState;
      const span = changedSpan(tr)!;
      // the input method's region is a word at the caret: the lines around it hold all the drawn markup it can reach
      const lo = st.doc.lineAt(Math.max(0, st.doc.lineAt(span.from).from - 1)).from;
      const hi = st.doc.lineAt(Math.min(st.doc.length, st.doc.lineAt(span.to).to + 1)).to;
      value = [...protectedPieces(st), ...drawnPieces(st, lo, hi)].sort((x, y) => x.from - y.from || x.to - y.to).map((p) => ({ ...p, a: p.from, b: p.to, lo: p.from }));
    }
    if (value && tr.docChanged) {
      // only what the composition itself took is put back: a collaborator's change there stands
      const own = composing(tr);
      const changes = own ? trimmedChanges(tr) : tr.changes;
      value = value.filter((p) => {
        if (own) return true;
        let hit = false;
        tr.changes.iterChangedRanges((fromA, toA) => { if (toA > fromA ? fromA < p.b && toA > p.a : fromA > p.a && fromA < p.b) hit = true; });
        return !hit;
        // text put in at the very start or end of the preamble is inside it too: it comes back on a body line of its own
      }).map((p) => ({ ...p, a: changes.mapPos(p.a, p.after && p.a === 0 ? -1 : 1), b: changes.mapPos(p.b, p.after && p.line ? 1 : -1), lo: changes.mapPos(p.lo, -1) }));
    }
    return value;
  },
});

/** The repair a finished composition needs: what it removed of the hidden source, put back. */
export function compositionRepair(state: EditorState): ChangeSpec[] {
  const snap = state.field(composeSnapshot, false);
  return snap ? repairOf(state.doc, snap) : [];
}

/** Ends the editor's record of a composition the browser has already finished (or abandoned), restoring the selection. */
function endComposition(view: EditorView): void {
  const input = (view as unknown as { inputState?: Record<string, unknown> }).inputState;
  if (!input || !view.composing) return;
  input.composing = -1;
  input.compositionEndedAt = Date.now();
  input.compositionFirstChange = null;
  input.compositionPendingChange = false;
  input.compositionPendingKey = false;
  const sel = view.state.selection;
  view.contentDOM.blur();
  view.focus();
  view.dispatch({ selection: sel });
}

/** After a composition: hidden source it removed comes back, once, without touching the composed text. */
function settleComposition(view: EditorView, force: boolean): void {
  if (!view.state.field(composeSnapshot, false) && !view.state.field(composeHold, false) && !view.state.field(composeBorrow, false)) return;
  // before the composition has written anything only its end settles it
  if (!force && !view.state.field(composeHold, false)) return;
  if (view.composing) {
    if (!force) return;
    endComposition(view);
  }
  const now = view.state.field(composeSnapshot, false);
  const repair: Array<Repair | { from: number; insert: string }> = now ? repairOf(view.state.doc, now) : [];
  const lent = view.state.field(composeBorrow, false);
  if (lent) {
    const at = lent.after ? lent.end : lent.pos;
    if (!repair.some((r) => { const c = r as { from: number; to?: number }; return at >= c.from && at <= (c.to ?? c.from); })) repair.push({ from: at, insert: lent.text });
  }
  // text the composition wrote into the folded preamble now stands after it: the caret follows it there, and the preamble folds
  const moved = repair.find((r): r is Repair => 'moved' in r && !!r.moved);
  const cs = view.state.changes(repair);
  view.dispatch({
    changes: cs, effects: moved ? [composeOver.of(null), setPreambleOpen.of(false)] : composeOver.of(null),
    selection: moved ? { anchor: cs.mapPos(moved.to, 1) } : undefined,
    annotations: [structureAware.of(true), Transaction.addToHistory.of(repair.length > 0)],
  });
}

export const composeRepair = [
  composeHold,
  composeSnapshot,
  composeBorrow,
  imeOpen,
  // undo or redo while a composition has text in the document rewrites it under the input method: it doubles a character and never ends
  // (only then: a composition that began and was abandoned unwritten must not keep undo refused)
  Prec.highest(EditorView.domEventHandlers({
    keydown(e, view) {
      if (!view.composing || !(e.metaKey || e.ctrlKey) || !/^[zy]$/i.test(e.key)) return false;
      e.preventDefault();
      return true;
    },
    beforeinput(e, view) {
      if (!view.composing || (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo')) return false;
      e.preventDefault();
      return true;
    },
  })),
  EditorView.domEventHandlers({
    compositionend(_e, view) {
      // the editor applies the last of the composition just after this event; a flag still set then is stuck
      settleAfterEnd(view, 80);
      return false;
    },
    blur(_e, view) {
      setTimeout(() => {
        // the browser ends a composition when focus leaves; one the editor still counts then never got its end
        if (!view.hasFocus && imeLive(view)) forgetComposition(view);
        settleComposition(view, false);
        if (!imeLive(view)) markComposing(view, false);
      }, 0);
      return false;
    },
  }),
  ViewPlugin.define((view) => {
    // with EditContext (Chrome on Android) a composition starts and ends on the context, not on the content
    let context: EventTarget | null = null;
    const start = () => { beginComposition(view); atCompositionStart(view); markComposing(view, true); };
    // EditContext applies each update as it comes: nothing is pending at its end
    const end = () => settleAfterEnd(view, 10);
    // the context is made with the view's DOM observer, which may come after this plugin
    const attach = () => {
      const now = (view.contentDOM as unknown as { editContext?: EventTarget | null }).editContext ?? null;
      if (now === context) return;
      context?.removeEventListener('compositionstart', start);
      context?.removeEventListener('compositionend', end);
      context = now;
      context?.addEventListener('compositionstart', start);
      context?.addEventListener('compositionend', end);
    };
    attach();
    queueMicrotask(attach);
    return {
    destroy() {
      context?.removeEventListener('compositionstart', start);
      context?.removeEventListener('compositionend', end);
    },
    update(u) {
      attach();
      // an end the editor took without an event (a missed compositionend) still ends the record
      if (u.state.field(imeOpen, false)) setTimeout(() => { if (!imeLive(view)) markComposing(view, false); }, 0);
      if (!u.state.field(composeSnapshot, false) && !u.state.field(composeHold, false) && !u.state.field(composeBorrow, false)) return;
      // a plain edit while the editor still counts a composition: the composition is over, whatever the flag says
      // (not the edit that readies it: ending the composition there makes its commit arrive again as typed text)
      if (u.transactions.some((t) => t.docChanged && !composing(t) && !exempt(t) && !t.annotation(composeSetup) && (t.isUserEvent('input') || t.isUserEvent('delete')))) {
        setTimeout(() => settleComposition(view, true), 0);
      } else if (!view.composing) {
        setTimeout(() => settleComposition(view, false), 0);
      }
    },
    };
  }),
];
