import { EditorState, StateEffect, StateField } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode, Tree } from '@lezer/common';
import { remote } from './remoteChange';
import { resultKey } from './resultCommand';
import { carryStructure, ctrlSeq, preambleInfo, strictLineAt } from './structure';

export interface RevealRange { from: number; to: number }

/**
 * Constructs Visual draws as one widget (a chip, a formula, a table grid).
 * Their source shows only while a caret or an end of a selection is strictly
 * inside one; at its edges, and covered whole by a selection, it stays drawn
 * and moves, selects and deletes as one unit.
 */
export const CLOSED_UNITS = new Set([
  'Cite', 'Ref',
  'DollarMath', 'BracketMath', 'ParenMath', 'EquationEnvironment', 'EquationArrayEnvironment',
  'FigureEnvironment', 'TabularEnvironment', 'Label',
]);

/**
 * Node names that form "reveal units": the construct shows raw source instead
 * of its rendering while the local caret is in or touches it, or an end of a
 * selection is strictly inside it (a closed unit only from strictly inside).
 * Innermost unit wins so e.g. bold inside a heading reveals only the bold.
 */
const UNIT_NAMES = new Set([
  'SectioningCommand',
  'TextBoldCommand', 'TextItalicCommand', 'EmphasisCommand', 'UnderlineCommand', 'TextSmallCapsCommand',
  ...CLOSED_UNITS,
  'BeginEnv', 'EndEnv', 'Caption', 'UrlCommand', 'Centering',
]);
/** A closed unit by its name, or a \result{key} (an UnknownCommand the editor draws as a chip). */
export const isClosed = (n: SyntaxNode, doc: Doc) => CLOSED_UNITS.has(n.name) || resultKey(n, doc) !== null;
// \item reveals only its marker token, and only from strictly inside it.
const ITEM = 'Item';

type Doc = { sliceString(from: number, to: number): string };

/** Where the `\item ` marker Visual hides ends: after the token and one space that follows it. */
export function itemMarkerEnd(doc: Doc, tok: { to: number }): number {
  return doc.sliceString(tok.to, tok.to + 1) === ' ' ? tok.to + 1 : tok.to;
}

const LABELS_ONLY = /^(?:\s*\\label\s*\{[^{}]*\})*\s*$/;

/** Whether `rest` after a heading's `}` holds only \label{…}s and spaces, hidden with the brace. */
export function labelsOnlyTail(rest: string): boolean {
  return LABELS_ONLY.test(rest);
}
/**
 * Whether `rest`, the text after a heading's `}` up to the end of its line,
 * still leaves the heading on a line of its own: whitespace, a \label{…} and
 * a comment are not body text.
 */
export function headingLineTail(rest: string): boolean {
  return /^\s*(?:\\label\s*\{[^{}]*\}\s*)*(?:%.*)?$/.test(rest);
}

/**
 * The unit a caret (`caret`) or a selection end at `pos` reveals, climbing
 * from `node`. A closed unit `pos` is not strictly inside hides everything in
 * it, so the climb goes on above it.
 */
function unitAt(state: EditorState, tree: Tree, node: SyntaxNode, pos: number, caret: boolean): RevealRange | null {
  const doc = state.doc;
  let found: RevealRange | null = null;
  for (let n: SyntaxNode | null = node; n; n = n.parent) {
    const inside = n.from < pos && pos < n.to;
    const closed = isClosed(n, doc);
    if (closed && !inside) {
      found = null;
      continue;
    }
    if (found) continue;
    // a hidden structure line shows only from strictly inside it (strictLines)
    if ((n.name === 'BeginEnv' || n.name === 'EndEnv') && strictLineAt(state, tree, doc.lineAt(n.from))) continue;
    if (n.name === 'UnknownCommand' && ctrlSeq(n, doc) === '\\frametitle' && (caret || inside)) {
      found = { from: n.from, to: n.to };
    } else if (n.name === ITEM) {
      const tok = n.getChild('ItemCtrlSeq');
      if (tok && tok.from < pos && pos < itemMarkerEnd(doc, tok)) found = { from: tok.from, to: tok.to };
    } else if ((UNIT_NAMES.has(n.name) || closed) && (caret || inside)) {
      found = { from: n.from, to: n.to };
    }
  }
  return found;
}

/** Whether `node` lies in a closed unit (itself included) that `pos` is not strictly inside. */
function outsideClosed(doc: Doc, node: SyntaxNode, pos: number): boolean {
  for (let n: SyntaxNode | null = node; n; n = n.parent) {
    if (isClosed(n, doc) && !(n.from < pos && pos < n.to)) return true;
  }
  return false;
}

/** The heading whose `}` and same-line \label Visual hides as one, when `pos` is strictly inside that hidden tail. */
function headingTailAt(state: EditorState, tree: Tree, pos: number): RevealRange | null {
  const line = state.doc.lineAt(pos);
  if (pos >= line.to || !line.text.includes('\\label')) return null;
  let hit: RevealRange | null = null;
  tree.iterate({
    from: line.from,
    to: pos,
    enter(n) {
      if (hit) return false;
      if (n.name !== 'SectioningCommand') return;
      const close = n.node.getChild('SectioningArgument')?.getChild('CloseBrace');
      if (close && close.to === n.to && n.from >= line.from && n.to <= line.to && close.from < pos
        && !state.doc.sliceString(line.from, n.from).trim() && labelsOnlyTail(state.doc.sliceString(n.to, line.to))) {
        hit = { from: n.from, to: n.to };
      }
      return false;
    },
  });
  return hit;
}

/**
 * Where a `\` or `{` the person typed ends, while the caret stands right
 * behind it. A `\` is kept while the person only types and deletes after it,
 * so the caret that comes back to it by deleting a typo counts again. Moving
 * the caret or any other edit of theirs forgets all of them.
 */
const typedOpeners = StateField.define<readonly number[]>({
  create: () => [],
  update(value, tr) {
    const { state } = tr;
    const { main: { empty, head } } = state.selection;
    const before = (pos: number) => state.doc.sliceString(pos - 1, pos);
    const stays = (pos: number) => pos === head || (pos < head && before(pos) === '\\');
    if (!empty) return [];
    if (!tr.docChanged) return tr.startState.selection.main.head === head ? value : [];
    if (remote(tr)) return value.map((pos) => tr.changes.mapPos(pos, -1)).filter(stays);
    const typing = tr.isUserEvent('input.type');
    if (!typing && !tr.isUserEvent('delete.backward')) return [];
    let start = Infinity;
    let typed = false;
    tr.changes.iterChanges((fromA, _toA, from, to) => {
      start = Math.min(start, fromA);
      if (from < head && head <= to) typed = true;
    });
    const kept = value.filter((pos) => pos <= start && stays(pos));
    return typing && typed && /[\\{]/.test(before(head)) ? [...kept, head] : kept;
  },
});

/**
 * The escape a `\` or `{` typed at `pos` made with what stands after it: the
 * `}` closeBrackets added turns `\` into `\}`, and its pair `\ldots` into
 * `\ldots{}`. Visual draws these as one character, an atomic range that would
 * throw the next letter typed past its end.
 */
function typedEscapeAt(state: EditorState, node: SyntaxNode, pos: number): RevealRange | null {
  let cmd: SyntaxNode | null = node;
  while (cmd && cmd.name !== 'UnknownCommand') cmd = cmd.parent;
  const name = cmd && (cmd.getChild('CtrlSym') ?? cmd.getChild('CtrlSeq'));
  if (!name || pos <= name.from) return null;
  const to = state.doc.sliceString(name.to, name.to + 2) === '{}' ? name.to + 2 : name.to;
  return pos < to ? { from: name.from, to } : null;
}

function pushUnique(out: RevealRange[], r: RevealRange | null) {
  if (r && !out.some((o) => o.from === r.from && o.to === r.to)) out.push(r);
}

function revealAt(state: EditorState, tree: Tree, pos: number, caret: boolean, out: RevealRange[]) {
  for (const side of [-1, 1] as const) {
    const node = tree.resolveInner(pos, side);
    pushUnique(out, unitAt(state, tree, node, pos, caret));
    if (caret && state.field(typedOpeners, false)?.includes(pos)) pushUnique(out, typedEscapeAt(state, node, pos));
  }
  pushUnique(out, headingTailAt(state, tree, pos));
  strictLines(state, tree, pos, out);
  if (!caret) return;
  // A list's \begin/\end line is hidden whole, indentation included: a
  // caret in that indentation is on the hidden line.
  const line = state.doc.lineAt(pos);
  const start = line.from + (line.text.length - line.text.trimStart().length);
  const end = line.to - (line.text.length - line.text.trimEnd().length);
  if (start > end || (start === line.from && end === line.to) || (pos > start && pos < end)) return;
  for (let n: SyntaxNode | null = tree.resolveInner(start, 1); n && n.from === start; n = n.parent) {
    if ((n.name === 'BeginEnv' || n.name === 'EndEnv' || n.name === 'Centering') && n.to === end && !outsideClosed(state.doc, n, pos) && !strictLineAt(state, tree, line)) {
      pushUnique(out, { from: n.from, to: n.to });
    }
  }
}

/**
 * The structure lines Visual hides whole show as
 * source only while a caret or a selection end is strictly inside them: at
 * their edges, where arrows step over them, they stay drawn.
 */
function strictLines(state: EditorState, tree: Tree, pos: number, out: RevealRange[]) {
  const line = state.doc.lineAt(pos);
  if (pos > line.from && pos < line.to && strictLineAt(state, tree, line)) pushUnique(out, { from: line.from, to: line.to });
}

/**
 * What the local selection reveals: for a caret, the construct it is in or
 * touches; for a selection, the constructs an end of it is strictly inside.
 * A construct a selection covers whole stays drawn, its source hidden in the
 * selection. Sorted by `from`; nested ranges are kept apart, so a closed unit
 * can tell a caret inside it from an enclosing construct that is revealed.
 */
export function computeRevealRanges(state: EditorState, preambleOpen = false): RevealRange[] {
  const tree = syntaxTree(state);
  const out: RevealRange[] = [];
  for (const r of state.selection.ranges) {
    revealAt(state, tree, r.head, r.empty, out);
    if (!r.empty) revealAt(state, tree, r.anchor, false, out);
  }
  const pre = preambleOpen ? preambleInfo(state) : null;
  if (pre) pushUnique(out, { from: 0, to: pre.to });
  out.sort((a, b) => a.from - b.from || a.to - b.to);
  return out;
}

function sameRanges(a: RevealRange[], b: RevealRange[]): boolean {
  return a.length === b.length && a.every((r, i) => r.from === b[i].from && r.to === b[i].to);
}

export interface RevealState { ranges: RevealRange[]; preambleOpen: boolean }

/** Opens (true) or folds (false) the preamble: its row's click, Mod-Enter. */
export const setPreambleOpen = StateEffect.define<boolean>();

/**
 * Whether the preamble shows as source after `tr`. A caret or selection end
 * strictly inside opens it (a Find match, arrows from the body, a click on
 * the title); it stays open while the person works with the pointer
 * anywhere, and folds on its row, Mod-Enter, or the keyboard taking the
 * caret out into the body.
 */
function preambleOpenAfter(open: boolean, tr: import('@codemirror/state').Transaction): boolean {
  const pre = preambleInfo(tr.state);
  if (!pre) return false;
  for (const e of tr.effects) if (e.is(setPreambleOpen)) return e.value;
  const inside = (p: number) => p > 0 && p < pre.to;
  if (tr.state.selection.ranges.some((r) => inside(r.head) || (!r.empty && inside(r.anchor)))) return true;
  // the keyboard taking the caret out of the preamble into the body folds it; typing or a click in the body does not
  const was = tr.startState.selection.main.head;
  const prev = preambleInfo(tr.startState);
  if (open && tr.selection && !tr.docChanged && !tr.isUserEvent('select.pointer') && prev && was <= prev.to
    && tr.state.selection.ranges.every((r) => r.head > pre.to)) return false;
  return open;
}

/**
 * Reveal ranges, recomputed on selection and doc changes, and when the
 * parser reaches further: a caret placed beyond a partial tree (a jump deep
 * into a fresh document) sits in no construct until then. Only the local
 * selection reveals: a collaborator's caret in a construct outlines it
 * instead (remoteCarets.ts). Returns the previous object when nothing
 * changed, so consumers can gate expensive rebuilds on object identity.
 */
export const revealField = StateField.define<RevealState>({
  create(state) {
    return { ranges: computeRevealRanges(state), preambleOpen: false };
  },
  update(value, tr) {
    if (!tr.docChanged && !tr.selection && syntaxTree(tr.state) === syntaxTree(tr.startState) && !tr.effects.some((e) => e.is(setPreambleOpen))) return value;
    carryStructure(tr);
    const open = preambleOpenAfter(value.preambleOpen, tr);
    const ranges = computeRevealRanges(tr.state, open);
    if (!tr.docChanged && open === value.preambleOpen && sameRanges(ranges, value.ranges)) return value;
    return { ranges, preambleOpen: open };
  },
  provide: () => typedOpeners,
});

export function intersectsReveal(reveals: readonly RevealRange[], from: number, to: number): boolean {
  for (const r of reveals) {
    if (r.from >= to) break;
    if (r.to > from) return true;
  }
  return false;
}

/** Whether a reveal range lies within [from,to]: a caret or a selection end is inside that construct, not only in one around it. */
export function revealsWithin(reveals: readonly RevealRange[], from: number, to: number): boolean {
  for (const r of reveals) {
    if (r.from >= to) break;
    if (r.from >= from && r.to <= to) return true;
  }
  return false;
}
