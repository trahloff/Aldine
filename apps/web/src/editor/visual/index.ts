import { EditorSelection, EditorState, Prec, StateField } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView, ViewPlugin, keymap } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import type * as Y from 'yjs';
import type { Awareness } from 'y-protocols/awareness';
import { revealField, setPreambleOpen } from './reveal';
import { atomicDecoAt, atomicField, atomicFiller } from './atomicField';
import { macroField } from './macros';
import { markPlugin } from './markPlugin';
import { visualTheme } from './theme';
import { ensureKatex } from './katex';
import { registerView, unregisterView } from './refresh';
import { setVisualContext, type NoticeKind } from './context';
import { suggestField, commentRangesField } from './suggestions';
import { rangeTracker, widgetPos } from './positions';
import { pasteText, rawAt } from './clipboard';
import { openMathEditor, closeMathPopover, mathliveCanEdit, preloadMathlive } from './mathPopover';
import { peerOutlines } from './remoteCarets';
import { pickedConstructs } from './picked';
import { mathSpans } from './widgets/math';
import { focusTableAt } from './widgets/table';
import { undoBoundary } from './history';
import { chipCaret, labelsOnlyTail, mathParts } from './decorations';
import {
  backspaceHiddenLine, backspaceIntoConstruct, breakAfterHeading, deleteHiddenLine, deleteIntoConstruct, headingTextEnd, itemBackspace, itemDelete,
  itemHome, listItemEnter, markerOn, paragraphEnter, selectConstructBackward, selectConstructForward, visibleLineAbove,
} from './commands';
import { chipClicked, clickSequence, retargetsClick } from './clicks';
import { diagnosticBars } from '../diagnostics';
import { resultKey } from './resultCommand';
import { preambleInfo, titleInfo, visualJoin, joinableBreak } from './structure';
import { commentKeepingStructure, composeRepair, edgeInput, endBeforeTag, indentKeepingStructure, insidePreamble, settleCaret, structCompose, structCut, structEdgeAt, structGuard, structInvariant, structProtect, structStop, structType, structWhole, preambleCaret } from './guard';

/** Problem bars: a problem inside a construct drawn whole is marked at the construct's first line. */
const problemBars = diagnosticBars((state, pos) => {
  let from: number | null = null;
  state.field(atomicField).deco.between(pos, pos + 1, (f, t, d) => {
    if (d.spec.closed && f <= pos && pos < t && (from === null || f < from)) from = f;
  });
  return from;
}, [atomicField as StateField<unknown>]);

/** The construct a chip drawn at `at` stands for, as the atomic decorations have it. */
function chipRange(view: EditorView, at: number): { from: number; to: number } | null {
  let hit: { from: number; to: number } | null = null;
  view.state.field(atomicField).deco.between(at, at, (from, to, d) => {
    if (from === at && d.spec.closed) hit = { from, to };
  });
  return hit;
}

/**
 * Clicking a rendered widget: math opens the MathLive editor; chips put the
 * caret inside their construct (chipCaret) → cursor-reveal shows the source,
 * and a double-click selects the construct whole (clicks.ts).
 * Positions come from where the widget is now, never from when it was drawn.
 */
const widgetClick = EditorView.domEventHandlers({
  mousedown(e, view) {
    if (e.button !== 0 || retargetsClick(view, e)) return false;
    const t = (e.target as HTMLElement).closest?.('.cm-vis-math, .cm-vis-chip') as HTMLElement | null;
    if (!t) return false;
    const at = widgetPos(view, t);
    if (at == null) return false;
    const math = mathSpans.get(t);
    if (math) {
      if (view.state.doc.sliceString(at, at + math.raw.length) !== math.raw) return false;
      e.preventDefault();
      openMathEditor(view, { innerFrom: at + math.innerStart, innerTo: at + math.innerEnd, rect: t.getBoundingClientRect(), el: t });
      return true;
    }
    closeMathPopover();
    const unit = chipRange(view, at);
    if (unit) chipClicked(view, unit);
    view.dispatch({ selection: { anchor: chipCaret(view.state, at) }, scrollIntoView: true });
    view.focus();
    return true;
  },
});

/**
 * Rich-text paste converts to clean LaTeX; plain prose is escaped. Text
 * dragged in from elsewhere converts the same way; a drag out of an editor
 * is its own copy (recordOwnCopies sees it) and drops as it is.
 */
const pasteLatex = EditorView.domEventHandlers({
  paste(e, view) {
    const data = e.clipboardData;
    if (!data) return false;
    const latex = pasteText(data.getData('text/html'), data.getData('text/plain'), view.state.doc.toString(), rawAt(view.state, view.state.selection.main.head));
    if (latex == null) return false;
    e.preventDefault();
    view.dispatch(view.state.replaceSelection(latex), { userEvent: 'input.paste', scrollIntoView: true });
    return true;
  },
  drop(e, view) {
    const data = e.dataTransfer;
    if (!data || data.files.length || view.state.readOnly) return false;
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }, false);
    const latex = pasteText(data.getData('text/html'), data.getData('text/plain'), view.state.doc.toString(), rawAt(view.state, pos));
    if (latex == null) return false;
    e.preventDefault();
    view.focus();
    view.dispatch({ changes: { from: pos, insert: latex }, selection: { anchor: pos, head: pos + latex.length }, userEvent: 'input.drop', scrollIntoView: true });
    return true;
  },
});

/** Kick the lazy KaTeX chunk and keep the view re-measurable when it lands; MathLive follows at idle. */
const katexLifecycle = ViewPlugin.define((view) => {
  registerView(view);
  ensureKatex();
  preloadMathlive();
  return {
    destroy: () => {
      unregisterView(view);
      closeMathPopover();
    },
  };
});

/**
 * A cursor at the end of a rendered heading's line sits after its hidden `}`,
 * where typing would land outside the heading: End, a click past the text
 * and arrowing into the line all put it before the brace instead, and a click
 * past the text of a heading showing its source too. Once the caret is
 * inside, the arrow keys can pass the brace.
 */
const headingCloserStop = EditorState.transactionFilter.of((tr) => {
  if (!tr.selection || tr.docChanged || tr.selection.ranges.length > 1) return tr;
  const head = tr.selection.main;
  if (tr.startState.field(atomicField, false) === undefined) return tr;
  if (!head.empty) {
    // A click placed before the brace, then placed again after the heading
    // revealed under the held button, reads as a drag over the brace alone:
    // it is the click's caret, before the brace.
    if (!tr.isUserEvent('select.pointer')) return tr;
    const line = tr.startState.doc.lineAt(head.head);
    const end = headingTextEnd(tr.startState, line);
    if (end === null || head.from < end || head.to > line.to) return tr;
    return [tr, { selection: EditorSelection.cursor(end), sequential: true }];
  }
  const line = tr.startState.doc.lineAt(head.head);
  if (head.head !== line.to) return tr;
  let stop = -1;
  const deco = atomicDecoAt(tr.startState, line.from, line.to);
  deco?.between(line.from, line.to, (from, to, d) => {
    if (to === line.to && d.spec.headingCloser) stop = from;
  });
  // The pointer past a heading's text lands before the brace with the source
  // showing too: a click is re-placed after the heading reveals under the
  // held button, and its line is narrower then, so the pointer is past its end.
  if (stop < 0 && tr.isUserEvent('select.pointer')) stop = headingTextEnd(tr.startState, line) ?? -1;
  if (stop < 0) return tr;
  return [tr, { selection: EditorSelection.cursor(stop), sequential: true }];
});

/**
 * A caret at or before a bullet, where typing would land before `\item` (in
 * the previous item, or outside any item): a click there, an arrow up or
 * down onto the line or Delete from above puts it after the bullet instead.
 * Arrowing left from the item's text goes on to the line above that shows.
 */
const itemMarkerStop = EditorState.transactionFilter.of((tr) => {
  if (!tr.selection || tr.docChanged || tr.selection.ranges.length > 1) return tr;
  const sel = tr.selection.main;
  if (!sel.empty || tr.startState.field(atomicField, false) === undefined) return tr;
  const state = tr.startState;
  const line = state.doc.lineAt(sel.head);
  const marker = markerOn(state, atomicDecoAt(state, line.from, line.to), line);
  if (!marker || sel.head > marker.from) return tr;
  const prev = state.selection.main;
  if (!tr.isUserEvent('select.pointer') && prev.empty && prev.head === marker.to) {
    const above = visibleLineAbove(state, line.number);
    if (above) return [tr, { selection: EditorSelection.cursor(above.to), sequential: true }];
  }
  return [tr, { selection: EditorSelection.cursor(marker.to), sequential: true }];
});

/** Where the text typed last ends, while the caret has not left it; -1 otherwise. */
const typedEnd = StateField.define<number>({
  create: () => -1,
  update(value, tr) {
    const { main } = tr.state.selection;
    if (tr.docChanged && tr.isUserEvent('input.type')) return main.empty ? main.head : -1;
    const end = value < 0 ? value : tr.changes.mapPos(value);
    return main.empty && main.head === end ? end : -1;
  },
});

/**
 * Typing a letter right after a control word Visual hides (an `\item` with
 * no space after it, `\ldots` drawn as …) would run into the command name
 * and break it: a space goes between them, which TeX drops. A word still
 * being typed goes on as typed: `\itemsep` and `\dotsb` start like one.
 */
const controlWordGap = EditorView.inputHandler.of((view, from, to, text) => {
  if (from !== to || !/^[A-Za-z]/.test(text) || view.state.selection.ranges.length > 1) return false;
  if (view.state.field(typedEnd) === from) return false;
  let word = false;
  view.state.field(atomicField).deco.between(from, from, (a, b) => {
    if (b === from && /\\[A-Za-z]+$/.test(view.state.doc.sliceString(a, b))) word = true;
  });
  if (!word) return false;
  view.dispatch({ changes: { from, insert: ` ${text}` }, selection: { anchor: from + 1 + text.length }, scrollIntoView: true, userEvent: 'input.type' });
  return true;
});

function innermost(state: EditorState, pos: number, test: (n: SyntaxNode) => boolean): SyntaxNode | null {
  for (const side of [-1, 1] as const) {
    for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, side); n; n = n.parent) {
      if (test(n)) return n;
    }
  }
  return null;
}

/**
 * Mod-Enter with the caret in a construct that has a visual editor: a
 * formula opens the formula editor, a table moves the caret below it and puts
 * focus in its grid, and a citation, reference or figure beside the caret
 * shows its source with the caret where its chip's click puts it. 'source'
 * is a formula the formula editor would rewrite, already shown as the source
 * the caret is in; null is none of these.
 */
function openAtCursor(view: EditorView): 'opened' | 'source' | null {
  const { state } = view;
  const pos = state.selection.main.head;
  const math = innermost(state, pos, (n) => mathParts(n.name, n, state.doc) !== null);
  if (math) {
    const parts = mathParts(math.name, math, state.doc)!;
    if (!mathliveCanEdit(state.doc.sliceString(parts.innerFrom, parts.innerTo))) return 'source';
    const a = view.coordsAtPos(math.from);
    const b = view.coordsAtPos(math.to);
    if (!a || !b) return null;
    const rect = new DOMRect(a.left, Math.min(a.top, b.top), Math.max(1, b.right - a.left), Math.max(a.bottom, b.bottom) - Math.min(a.top, b.top));
    openMathEditor(view, { innerFrom: parts.innerFrom, innerTo: parts.innerTo, rect });
    return 'opened';
  }
  // a chip at the caret's edge opens its source, which arrows step over
  const chip = innermost(state, pos, (n) => (n.name === 'Cite' || n.name === 'Ref' || n.name === 'FigureEnvironment' || resultKey(n, state.doc) !== null) && (n.from === pos || n.to === pos));
  if (chip) {
    view.dispatch({ selection: { anchor: chipCaret(state, chip.from) }, scrollIntoView: true });
    return 'opened';
  }
  const table = innermost(state, pos, (n) => n.name === 'TabularEnvironment');
  if (table) {
    // the grid only draws while no caret is in its (or its table's) source
    const outer = innermost(state, table.from, (n) => n.name === 'TableEnvironment' && n.from <= table.from && n.to >= table.to) ?? table;
    const below = state.doc.sliceString(outer.to, outer.to + 1) === '\n' ? outer.to + 1 : outer.to;
    view.dispatch({ selection: { anchor: below }, scrollIntoView: true });
    focusTableAt(view, table.from);
    return 'opened';
  }
  return null;
}

/** Mod-Enter's formula and table editors for a command outside the keymap; null outside Visual mode too. */
export function editAtCursor(view: EditorView): 'opened' | 'source' | null {
  return view.state.field(atomicField, false) === undefined ? null : openAtCursor(view);
}

/**
 * End inside a heading whose `}` ends its line (or is followed by nothing
 * but its \label) goes to the end of the heading text, before the brace (where a click past the text lands too); only an
 * arrow key passes the brace.
 */
function headingEnd(view: EditorView): boolean {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty || state.selection.ranges.length > 1) return false;
  const cmd = innermost(state, sel.head, (n) => n.name === 'SectioningCommand');
  const close = cmd?.getChild('SectioningArgument')?.getChild('CloseBrace');
  if (!cmd || !close || close.to !== cmd.to || sel.head > close.from) return false;
  const line = state.doc.lineAt(sel.head);
  if (close.to > line.to || !labelsOnlyTail(state.doc.sliceString(close.to, line.to))) return false;
  if (sel.head < close.from) view.dispatch({ selection: { anchor: close.from }, scrollIntoView: true, userEvent: 'select' });
  return true;
}

/** Where a click on a structure widget puts the caret: inside its source, which then shows. */
function structTarget(view: EditorView, kind: string, at: number, part: string | undefined): number | null {
  const { state } = view;
  const doc = state.doc;
  if (kind === 'title') {
    const info = titleInfo(doc);
    const t = part === 'author' ? info?.authorAt : part === 'date' ? info?.dateAt : info?.titleAt;
    return t ?? info?.titleAt ?? (doc.lineAt(at).to > at + 1 ? at + 1 : null);
  }
  if (kind === 'label') {
    // the tag stands for the \label at the end of what it replaces
    let to = -1;
    state.field(atomicField).deco.between(at, at, (f, t, d) => { if (f === at && d.spec.closed) to = t; });
    // a heading's \label is hidden with its closing brace: search the rest of its line
    const text = doc.sliceString(at, to > 0 ? to : doc.lineAt(at).to);
    const all = [...text.matchAll(/\\label\s*\{[^{}]*\}/g)];
    if (!all.length) return null;
    // the tag clicked (one of a group) opens its own \label; without one, the last
    const n = part !== undefined && /^\d+$/.test(part) ? Math.min(Number(part), all.length - 1) : to > 0 ? all.length - 1 : 0;
    return at + all[n].index! + all[n][0].length - 1;
  }
  if (kind === 'env' || kind === 'frame') {
    // a run-in label sits at the start of the line after its \begin; a frame edge on the line it hides
    const line = kind === 'env' ? doc.lineAt(Math.max(0, doc.lineAt(at).from - 1)) : doc.lineAt(at);
    const text = line.text.trimEnd();
    const opt = /\[([^\]]*)\]/.exec(text);
    if (opt && kind === 'env') return line.from + opt.index + opt[0].length - 1;
    return text.length > 1 ? line.from + text.length - 1 : null;
  }
  return null;
}

/** Opens or folds the preamble from its row or Mod-Enter; open, the caret goes to its first line, folded to the first text below it. */
function togglePreamble(view: EditorView, open: boolean): boolean {
  const { state } = view;
  const pre = preambleInfo(state);
  if (!pre) return false;
  const first = state.doc.line(1);
  const caret = open
    ? (first.to > 0 && first.to < pre.to ? first.to : insidePreamble(state) ?? 0)
    : null;
  view.dispatch({ effects: setPreambleOpen.of(open), ...(caret !== null ? { selection: { anchor: caret } } : {}), userEvent: 'select' });
  if (!open) {
    const head = view.state.selection.main.head;
    if (head <= pre.to) view.dispatch({ selection: { anchor: settleCaret(view.state, pre.to + 1 <= view.state.doc.length ? pre.to + 1 : pre.to, false) }, userEvent: 'select' });
  }
  view.focus();
  return true;
}

const structClick = EditorView.domEventHandlers({
  mousedown(e, view) {
    if (e.button !== 0 || retargetsClick(view, e)) return false;
    const t = (e.target as HTMLElement).closest?.('.cm-vis-struct') as HTMLElement | null;
    if (!t || !t.dataset.struct) return false;
    if (t.dataset.struct === 'preamble') {
      e.preventDefault();
      return togglePreamble(view, !view.state.field(revealField).preambleOpen);
    }
    const at = widgetPos(view, t);
    if (at == null) return false;
    const part = ((e.target as HTMLElement).closest?.('[data-part]') as HTMLElement | null)?.dataset.part;
    const target = structTarget(view, t.dataset.struct, at, part);
    if (target == null) return false;
    e.preventDefault();
    view.dispatch({ selection: { anchor: target }, scrollIntoView: true, userEvent: 'select' });
    view.focus();
    return true;
  },
});

/** Focus arriving with the caret on hidden structure (a fresh document starts at 0) puts it on the first text that shows. */
const structFocus = EditorView.domEventHandlers({
  focus(_e, view) {
    const sel = view.state.selection;
    if (sel.ranges.length > 1 || !sel.main.empty || view.state.field(atomicField, false) === undefined) return false;
    if (!structEdgeAt(view.state, sel.main.head)) return false;
    const at = settleCaret(view.state, sel.main.head, false);
    if (at !== sel.main.head) view.dispatch({ selection: { anchor: at }, userEvent: 'select' });
    return false;
  },
});

/**
 * Mod-Enter beside hidden structure shows its source: on the folded
 * preamble's edge, or at the start of the first line below it, the preamble
 * (and folds an open one with the caret in it); at the start of a line below
 * a hidden line (a theorem's label, the title block) that line.
 */
function openStructure(view: EditorView): boolean {
  const { state } = view;
  const pos = state.selection.main.head;
  const pre = preambleInfo(state);
  if (pre && state.field(revealField).preambleOpen && pos <= pre.to) return togglePreamble(view, false);
  const edge = structEdgeAt(state, pos);
  if (edge?.preamble) return togglePreamble(view, true);
  const line = state.doc.lineAt(pos);
  if (line.number < 2 || state.doc.sliceString(line.from, pos).trim()) return false;
  const above = state.doc.line(line.number - 1);
  const hidden = structEdgeAt(state, above.to);
  if (!hidden) return false;
  if (hidden.preamble) return togglePreamble(view, true);
  const tagged = state.doc.lineAt(hidden.from);
  const info = /\\(?:maketitle|titlepage)/.test(tagged.text) ? titleInfo(state.doc) : null;
  const text = tagged.text.trimEnd();
  const opt = /\[([^\]]*)\]/.exec(text);
  const target = info?.titleAt ?? (opt ? tagged.from + opt.index + opt[0].length - 1 : tagged.from + text.length - 1);
  view.dispatch({ selection: { anchor: target }, scrollIntoView: true, userEvent: 'select' });
  return true;
}

/** The joined line break the caret is at either side of, as drawn: its span. */
function joinAt(state: EditorState, pos: number): { from: number; to: number } | null {
  let hit: { from: number; to: number } | null = null;
  state.field(atomicField).deco.between(pos, pos, (from, to, d) => { if (d.spec.join && (from === pos || to === pos)) hit = { from, to }; });
  return hit;
}

/**
 * With paragraph joining on, a single line break in prose draws as a space,
 * so Enter starts a new paragraph: a blank line, which is what LaTeX reads
 * as one. At a joined break the break itself becomes the blank line.
 */
const joinEnter = ({ state, dispatch }: { state: EditorState; dispatch: (tr: import('@codemirror/state').Transaction) => void }): boolean => {
  if (!state.facet(visualJoin)) return false;
  const sel = state.selection.main;
  if (!sel.empty || state.selection.ranges.length > 1) return false;
  const pos = sel.head;
  const line = state.doc.lineAt(pos);
  const join = joinAt(state, pos);
  if (join) {
    const nl = state.doc.sliceString(join.from, join.to).indexOf('\n') + join.from;
    const next = state.doc.lineAt(nl + 1);
    const indent = /^[ \t]*/.exec(next.text)![0];
    dispatch(state.update({ changes: { from: join.from, to: nl + 1, insert: '\n\n' }, selection: { anchor: join.from + 2 + indent.length }, scrollIntoView: true, userEvent: 'input' }));
    return true;
  }
  const prose = (line.number > 1 && joinableBreak(state, line.from - 1)) || joinableBreak(state, line.to);
  if (!prose) return false;
  const indent = /^[ \t]*/.exec(line.text)![0];
  // no line of spaces is left behind: the blank line is empty
  const before = state.doc.sliceString(line.from, pos).trimEnd().length + line.from;
  const insert = `\n\n${indent}`;
  dispatch(state.update({ changes: { from: before, to: pos, insert }, selection: { anchor: before + insert.length }, scrollIntoView: true, userEvent: 'input' }));
  return true;
};

/** Everything the visual mode needs from the hosting CodePane. */
export interface VisualDeps {
  projectId: string;
  branch: string;
  /** Root file path — image previews resolve \includegraphics against its dir. */
  rootFile?: string;
  ydoc: Y.Doc;
  awareness: Awareness;
  /** Shows a short message to the person: a widget edit that could not be written or a widget that failed ('error'), why a widget opened its source ('info'). */
  notify?: (text: string, kind: NoticeKind) => void;
  /** The editor's undo history, which a table operation closes the open step of on both sides. */
  undoManager?: { stopCapturing(): void };
  /** Draw hard-wrapped prose lines as one paragraph (aldine.experimental.visualJoin). */
  join?: boolean;
}

/**
 * The Visual editing mode: a pure decoration layer over the shared Y.Text.
 * It never dispatches document changes on its own — source bytes are only
 * ever modified by explicit user edits, the widget editors (table cells, the
 * formula editor) and the formatting commands in ./commands.ts.
 */
export { recordOwnCopies } from './clipboard';
export { publishEditorFocus } from './remoteCarets';

export function visualExtensions(deps: VisualDeps): Extension {
  setVisualContext(deps.projectId, deps.branch, deps.rootFile, deps.notify);
  return [
    visualJoin.of(!!deps.join), deps.join ? EditorView.editorAttributes.of({ class: 'cm-vis-joined' }) : [],
    revealField, macroField, atomicField, atomicFiller, markPlugin, visualTheme, EditorView.editorAttributes.of({ class: 'cm-visual' }), problemBars, widgetClick, clickSequence, pasteLatex, katexLifecycle,
    deps.undoManager ? undoBoundary.of(() => deps.undoManager!.stopCapturing()) : [],
    // after atomicField: a mark of lower precedence than a widget wraps it
    pickedConstructs, peerOutlines(deps.awareness),
    commentRangesField, suggestField, rangeTracker, headingCloserStop, itemMarkerStop, composeRepair, structProtect, structWhole, structInvariant, preambleCaret, structStop, structGuard, structCut, structCompose, structType, edgeInput, structFocus, structClick, typedEnd, controlWordGap,
    Prec.high(keymap.of([
      // elsewhere, and in a formula that only edits as source, Mod-Enter keeps its usual meaning
      { key: 'Mod-Enter', run: (view) => openAtCursor(view) === 'opened' || openStructure(view) },
      { key: 'Enter', run: breakAfterHeading, shift: breakAfterHeading },
      { key: 'Enter', run: listItemEnter },
      { key: 'Enter', run: joinEnter },
      { key: 'Enter', run: paragraphEnter },
      { key: 'Backspace', run: itemBackspace },
      { key: 'Backspace', run: selectConstructBackward },
      { key: 'Backspace', run: backspaceIntoConstruct },
      { key: 'Backspace', run: backspaceHiddenLine },
      { key: 'Delete', run: itemDelete },
      { key: 'Delete', run: selectConstructForward },
      { key: 'Delete', run: deleteIntoConstruct },
      { key: 'Delete', run: deleteHiddenLine },
      { key: 'Home', run: itemHome(false), shift: itemHome(true) },
      { mac: 'Cmd-ArrowLeft', run: itemHome(false), shift: itemHome(true) },
      { key: 'End', run: endBeforeTag },
      { mac: 'Cmd-ArrowRight', run: endBeforeTag },
      { key: 'End', run: headingEnd },
      { mac: 'Cmd-ArrowRight', run: headingEnd },
      { key: 'Mod-/', run: commentKeepingStructure },
      { key: 'Tab', run: indentKeepingStructure(true) },
      { key: 'Shift-Tab', run: indentKeepingStructure(false) },
      { key: 'Mod-]', run: indentKeepingStructure(true) },
      { key: 'Mod-[', run: indentKeepingStructure(false) },
    ])),
  ];
}
