import { EditorSelection, EditorState, Prec, StateEffect, Transaction } from '@codemirror/state';
import type { Text } from '@codemirror/state';
import { ViewPlugin } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { atomicDecoAt } from './atomicField';
import { visualNotice } from './context';
import { composing, fullyExempt, keptIn } from './guard';
import { headingEdit, looseBraces, without } from './headingEnds';

/**
 * A deletion, cut or replacement of a selection that would take the hidden
 * \begin of a list or table and leave its \end, or the other way round, does
 * not happen. It is allowed or refused as it is, never changed. Other hidden
 * structure lines are structGuard's; a style or heading an end of the
 * selection is in shows as source, and a formula or figure goes whole.
 */

type Range = { from: number; to: number };

/** The \begin and \end of a list or table that has both, of one name. */
function delimiters(state: EditorState, n: SyntaxNode): [Range, Range] | null {
  if (n.name !== 'ListEnvironment' && n.name !== 'TableEnvironment') return null;
  const [begin, end] = [n.getChild('BeginEnv'), n.getChild('EndEnv')];
  const name = (e: SyntaxNode | null) => { const g = e?.getChild('EnvNameGroup'); return g ? state.sliceDoc(g.from, g.to) : ''; };
  return begin && end && name(begin) === name(end) ? [begin, end] : null;
}

/** Whether Visual draws nothing of [from,to] as source at this moment. */
function isHidden(state: EditorState, r: Range): boolean {
  let hidden = false;
  atomicDecoAt(state, r.from, r.to)?.between(r.from, r.to, (from, to) => { if (from <= r.from && to >= r.to) hidden = true; });
  return hidden;
}

/** Whether removing [from,to] takes exactly one delimiter of a list or table that hides both. */
function halvesHidden(state: EditorState, { from, to }: Range): boolean {
  // one that keeps a delimiter reaches past the range at one of its ends
  for (const [pos, side] of [[from, 1], [to, -1]] as const) {
    for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, side); n; n = n.parent) {
      const pair = n.from < pos && pos < n.to ? delimiters(state, n) : null;
      if (!pair) continue;
      const [begin, end] = pair.map((d) => from < d.to && to > d.from);
      if (begin !== end && isHidden(state, pair[0]) && isHidden(state, pair[1])) return true;
    }
  }
  return false;
}

/** How many \begin and \end of `doc` have no partner. */
function unpaired(doc: Text): number {
  const open: string[] = [];
  let count = 0;
  for (const m of doc.toString().matchAll(/\\(begin|end)\s*\{([^{}]*)\}|\\[^]|%.*/g)) {
    if (m[1] === 'begin') open.push(m[2]);
    else if (m[1]) {
      const i = open.lastIndexOf(m[2]);
      count += i < 0 ? 1 : open.length - i - 1;
      if (i >= 0) open.length = i;
    }
  }
  return count + open.length;
}

const refused = StateEffect.define<null>();

/** The person's own deletion, cut or text put over one selection. */
function overSelection(tr: Transaction): boolean {
  const { ranges, main } = tr.startState.selection;
  if (main.empty || ranges.length > 1 || fullyExempt(tr)) return false;
  return tr.isUserEvent('delete') || tr.isUserEvent('input.type') || tr.isUserEvent('input.paste') || tr.annotation(Transaction.userEvent) === 'input';
}

/** A step of a composition or a command (guard.ts's '.inner' events), which must not be refused. */
const step = (tr: Transaction) => composing(tr) || tr.isUserEvent('delete.selection.inner') || tr.isUserEvent('input.type.inner');

// judged as structGuard and structWhole leave it, before structInvariant marks its repairs
export const halfGuard = Prec.high(EditorState.transactionFilter.of((tr) => {
  if (!overSelection(tr) || step(tr)) return tr;
  let half = false;
  tr.changes.iterChangedRanges((from, to) => { if (to > from && !half) half = halvesHidden(tr.startState, { from, to }); });
  // two lists joined, or a stray \begin or \end this one pairs with: nothing more is left over than before
  return half && unpaired(tr.newDoc) > unpaired(tr.startState.doc) ? { effects: refused.of(null) } : tr;
}));

/**
 * A selection from inside a heading across its end, or from outside into it,
 * takes the text and leaves the heading its braces (headingEdit). Not where the
 * exact source goes to a clipboard: a cut and Vim's delete take what they put
 * there, so pasting it back restores the text. Nor under a composition that
 * has begun, whose place in the text must not move.
 */
export const headingGuard = Prec.high(EditorState.transactionFilter.of((tr) => {
  if (!overSelection(tr) || tr.isUserEvent('delete.cut') || (step(tr) && !tr.isUserEvent('delete.selection.inner.key'))) return tr;
  const state = tr.startState;
  const cut: Range[] = [];
  const texts: Array<{ at: number; text: string }> = [];
  tr.changes.iterChanges((from, to, _fB, _tB, text) => {
    if (to > from) cut.push({ from, to });
    if (text.length) texts.push({ at: from, text: text.toString() });
  });
  if (!cut.length || texts.length > 1) return tr;
  const { main } = state.selection;
  const from = Math.min(main.from, cut[0].from);
  const to = Math.max(main.to, cut[cut.length - 1].to);
  // all of the selection, but for the hidden lines structGuard keeps of it
  if (without(without([main], cut), keptIn(state, from, to)).length) return tr;
  const typed = texts[0]?.text ?? '';
  const edit = headingEdit(state, from, to, typed);
  if (!edit) return tr;
  // structGuard may have put the text beside a hidden line it kept
  const { at, insert } = texts.length && texts[0].at !== cut[0].from ? { at: texts[0].at, insert: typed } : edit;
  const changes = state.changes([...without(edit.take ? [...cut, edit.take] : cut, edit.keep), { from: at, insert }]);
  if (looseBraces(changes.apply(state.doc).toString()) !== looseBraces(typed)) return tr;
  return { changes, selection: EditorSelection.cursor(changes.mapPos(at, -1) + insert.length), scrollIntoView: true, userEvent: tr.annotation(Transaction.userEvent) };
}));

const MESSAGE = 'Nothing was deleted: the selection takes only half of a list or table. Delete the text inside it and the text outside it separately.';

/** Says that an edit was refused, once while its key is held. */
export const halfNotice = ViewPlugin.define(() => {
  let last: { doc: Text; selection: EditorSelection; at: number } | null = null;
  return {
    update(u) {
      if (!u.transactions.some((tr) => tr.effects.some((e) => e.is(refused)))) return;
      const { doc, selection } = u.state;
      const now = { doc, selection, at: Date.now() };
      const repeated = last && last.doc === doc && last.selection.eq(selection) && now.at - last.at < 2_000;
      last = now;
      if (!repeated) visualNotice(MESSAGE, 'info');
    },
  };
});
