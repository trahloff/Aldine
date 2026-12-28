import { isDocument } from '../util/previewDocument';
import { forwardRef, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, dropCursor, rectangularSelection, highlightSpecialChars, tooltips, Decoration, DecorationSet } from '@codemirror/view';
import { EditorState, StateField, StateEffect, Compartment, Prec } from '@codemirror/state';
import { indentOnInput, indentUnit, bracketMatching, foldGutter, syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { highlightSelectionMatches } from '@codemirror/search';
import { acceptCompletion, autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, completionStatus } from '@codemirror/autocomplete';
import { latexCompletionSource } from 'codemirror-lang-latex';
import type * as Y from 'yjs';
import { yCollab, ySyncFacet, YRange } from 'y-codemirror.next';
import type { HocuspocusProvider } from '@hocuspocus/provider';
import { api, localUser } from '../api';
import { citeCompletionSource, refCompletionSource, keyCommandCompletionSource, latexPackageCompletions, latexCloseBrackets, keyBraceGuard, citeHoverTooltip, warmBib } from '../editor/latexExtras';
import { noticeMargin } from '../editor/noticeMargin';
import { findKeymap, findPanel, gotoLineTop, openFind, restoreFind, selectAllMatches } from '../editor/findPanel';
import { formatChanges } from '../editor/formatChanges';
import { wrapIndent } from '../editor/wrapIndent';
import { inputCount, lastInputWasPointer } from '../util/modality';
import { arrival, nextTabOut, TAB_INDENTS, tabLeaves, type TabOutEvent } from '../editor/tabOut';
import { FORMAT_DOCUMENT_KEYS, matchesChord } from '../util/shortcuts';
import { everydayCompletionSource, macroCompletionSource, pathCompletionSource } from '../editor/completions';
import { spellcheckExtension } from '../editor/spellcheck';
import { latexNewlineIndent } from '../editor/newlineIndent';
import { aldineHighlight, aldineLatex } from '../editor/latexHighlight';
import { steadyDispatch } from '../editor/steadyScroll';
import { setComments, type AnchoredComment, type CommentPlaces, type CommentRange } from '../editor/commentsEffect';
import { charIds, locate, locator, makeAnchor, type Anchor } from '../util/anchors';
import { latexWordCount } from '../util/latexwords';
import { visualExtensions, editAtCursor, publishEditorFocus, recordOwnCopies, type VisualDeps } from '../editor/visual';
import { JOIN_FLAG } from '../editor/visual/structure';
import { structureAware } from '../editor/visual/guard';
import { agentHighlight } from '../editor/agentHighlight';
import { agentMarks, setAgentSeen } from '../editor/agentMarks';
import { toggleStyle, setSectionLevel, toggleItemize, formatStateAt, sameFormatState, type FormatState } from '../editor/visual/commands';
import { commentRangesField } from '../editor/visual/suggestions';
import { commentTips } from '../editor/commentTips';
import { closeBeginBrace, closeBeginBraceInput, endCompletionSource, enterAtBeginKey } from '../editor/beginEnv';
import { pasteImageHandler } from '../editor/pasteImage';
import { documentOutline, OutlineEntry } from '../editor/visual/outline';
import type { PresenceUser } from './Presence';
import { useToast } from './Toast';
import type { Text, Transaction } from '@codemirror/state';
import { safeStorage } from '../util/safeStorage';
import { loadEditorThemes, sizeVars, themeVars, useEditorLook } from '../editorSettings';
import { loadVim, vimIfLoaded, vimWrite } from '../editor/vim';
import { diffGutter, setDiffBaseline, type DiffBaseline } from '../editor/diffGutter';
import { splitLines } from '../editor/lineDiff';
import { readOnlyDoc, toShared } from '../editor/readOnly';
import { undoFirst, undoKeymap } from '../editor/undo';
import type { Direction } from '../editor/acceptSteps';
import { notDelivered, offeredTexts, openDoc, parkDoc, waitingDocs } from '../editor/docCache';
import { captureSpot, clampSpot, fileSpots, spotScroll, spotSelection } from '../editor/fileSpots';
import { jumpEffects, jumpHold } from '../editor/jumpHold';
import { titleBlockJump } from '../editor/titleBlock';
import { watchSync, reconnectProvider, type SyncState } from '../editor/syncStatus';
import { citationEdit } from '../editor/citeInsert';
import { diagnostics as diagnosticsExt, diagnosticNumberHandlers, setDiagnostics, setHiddenDiagnostics, stepDiagnostic, type Diagnostic } from '../editor/diagnostics';
import { foldMarker } from '../editor/foldMarker';
import { liveTyping } from '../live/typing';
import { livePagesOn } from '../live/useLivePages';
import type { LiveClient } from '../live/client';

/** Longest turn of searching for comments, and the pause after it. */
const PLACING_MS = 12;

export type EditorMode = 'source' | 'visual';

/**
 * Find a search match again when edits moved it since the search ran: the
 * occurrence of its text nearest the saved offset, or the clamped offset when
 * the text is gone. An occurrence whose surrounding text still reads the same
 * (`context`) is preferred: an insert above moves an earlier occurrence onto
 * the saved offset, and the nearest one is then the wrong one. Comments go by
 * the stricter rule in util/anchors.
 */
function reanchor<R extends { from: number; to: number; quote?: string }>(doc: Text, r: R, context?: MatchContext): R {
  const len = doc.length;
  const from = Math.min(Math.max(0, r.from), len);
  const to = Math.min(Math.max(from, r.to), len);
  const quote = r.quote;
  if (!quote) return { ...r, from, to };
  const fits = (i: number) => !context
    || (doc.sliceString(Math.max(0, i - context.before.length), i) === context.before
      && doc.sliceString(i + quote.length, Math.min(len, i + quote.length + context.after.length)) === context.after);
  if (doc.sliceString(from, to) === quote && fits(from)) return { ...r, from, to }; // still exact
  const text = doc.toString();
  let best = -1, bestDist = Infinity;
  for (const strict of context ? [true, false] : [false]) {
    for (let i = text.indexOf(quote); i !== -1; i = text.indexOf(quote, i + 1)) {
      if (strict && !fits(i)) continue;
      const d = Math.abs(i - r.from);
      if (d < bestDist) { best = i; bestDist = d; }
    }
    if (best !== -1) break;
  }
  if (best === -1) return { ...r, from, to }; // quote gone — keep clamped offset
  return { ...r, from: best, to: best + quote.length };
}

/** The text a search showed on either side of a match, on its line. */
export interface MatchContext { before: string; after: string }

export interface GotoOptions {
  flash?: boolean;
  /** Fires (with the line count) when the line is past the end of the doc. */
  onClamped?: (lines: number) => void;
  /** The PDF text a SyncTeX jump came from, to place a jump to \maketitle (titleBlock.ts). */
  clicked?: string;
  /** A jump to \maketitle that the clicked text could not place. */
  onTitleBlock?: () => void;
}

/** An agent edit waiting on this person: where it would change the text, and until when it waits. */
export interface AgentWaitNotice { id: string; agent: string; from: number; to: number; until: number }

export interface RangeOptions { quote: string; focus: boolean; context?: MatchContext }
export interface CommentJump { /** Shows the text and leaves the keyboard where it is. */ keepFocus?: boolean; onPlaced(line: number): void; onLost(why: 'gone' | 'unclear'): void }

/** A line, or what finds it in the text at the moment of the jump. */
export type LineTarget = number | ((text: string) => { line: number; /** Where on it the caret goes, as an offset in the text; its start without. */ at?: number });

type PassageFind = (text: string) => { from: number; to: number } | null;
type PassageDone = (anchor: Anchor | null) => void;

export interface CodePaneHandle {
  /** Deferred until the collab doc has synced: a fresh pane holds an empty
   *  document until then, and line N of nothing is line 1. */
  gotoLine(line: LineTarget, opts?: GotoOptions): void;
  /** Select from..to, re-anchored by `quote` (and the text around it) when
   *  edits moved it, and scroll it into view; deferred like gotoLine.
   *  Selection only: no document change. */
  selectRange(from: number, to: number, opts: RangeOptions): void;
  /** Select a comment's text, or say why it has no place; deferred like gotoLine. */
  selectComment(anchor: Anchor, jump: CommentJump): void;
  /** Selects the range `find` names in the text and hands it over as a comment on it is
   *  stored; null when it names none. Deferred like gotoLine; the keyboard stays where it is. */
  selectPassage(find: PassageFind, done: PassageDone): void;
  insertAtCursor(text: string): void;
  /** Replaces the selection with what `make` returns for the text before and after it on its lines; false in a read-only editor. */
  insertBesideCaret(make: (lineBefore: string, lineAfter: string, doc: string) => string): boolean;
  /** Inserts what `make` returns for the text and the caret in it; null changes nothing. False in a read-only editor or before the text has synced. */
  insertFor(make: (doc: string, caret: number) => { at: number; insert: string } | null): boolean;
  /** The caret to the text at this window point, as a drop there would put it; false when the point is not over the text. */
  placeCaretAt(x: number, y: number): boolean;
  /** The whole document as the editor holds it; null before the editor exists. */
  getText(): string | null;
  /** Cites `key` at the cursor (citeInsert.ts): 'inserted' a new \cite, 'added' to the citation there, or
   *  'present' already; null when the document cannot take it (no view, read-only). */
  insertCitation(key: string): 'inserted' | 'added' | 'present' | null;
  currentLine(): number | null;
  /** The selected text as a comment on it is stored. */
  getSelection(): Anchor | null;
  setCommentRanges(ranges: AnchoredComment[]): void;
  /** The open text's undo history; null before there is one. */
  undoHistory(): Y.UndoManager | null;
  revealPos(pos: number): void;
  /** Scrolls to the caret of the collaborator with this name and colour, leaving this
   *  person's own caret where it is; false when their caret is not in this document. */
  revealPeer(who: { name: string; color: string }): boolean;
  /** Lets the announced agent edit `id` in where this person is typing, for a minute and only there. */
  allowAgentWait(id: string): void;
  format(action: 'bold' | 'italic' | 'list' | { section: 1 | 2 | 3 | 4 }): void;
  getOutline(): OutlineEntry[];
  /** Keyboard focus back to the text, the caret where it was. Focus that arrives without a
   *  pointer already lets Tab move on until the person types, moves the caret or clicks;
   *  `tabLeaves` does so too when the text had focus already (a page load). */
  focus(opts?: { tabLeaves?: boolean }): void;
  /** Visual mode: opens the formula editor or the table grid at the caret. 'source': a formula
   *  that edits only as source, which the caret is already in; null: neither is at the caret. */
  editAtCursor(): 'opened' | 'source' | null;
  /** Open the collab connection again, on a fresh socket: after a sign-in
   *  in place, so edits this tab holds reach the server. */
  reconnect(): void;
  /** The same where the socket is up and the server has not opened the document on it. */
  reconnectRefused(): void;
  /** Changes the open document as `edit` says once it has synced, in one undo step of its own; `done` says whether anything changed. */
  editDocument(edit: (text: string) => Array<{ from: number; to: number; insert: string }> | null, done?: (changed: boolean) => void): void;
  /** In-file Find, its search (or replace) field focused; false without an editor to find in. */
  openFind(field?: 'search' | 'replace'): boolean;
  /** Every match of Find's query selected, the text focused; Find opens when there is no query yet. */
  selectAllMatches(): boolean;
  /** The Go to line prompt above the text. */
  gotoLinePrompt(): void;
  /** The caret to the next (1) or previous (-1) line the last typeset marked, its card open; false when none is marked. */
  stepProblem(dir: 1 | -1): boolean;
  /** Runs `format` on the document's text and indent unit, then applies only
   *  the characters that differ, in one undo step of its own. 'stale': the
   *  document changed before `format` answered, and nothing was applied;
   *  null: no synced document this editor may change, or the pane moved on
   *  to another file. A rejection of `format` passes through. */
  formatDocument(format: (text: string, indent: string) => Promise<string>): Promise<'formatted' | 'unchanged' | 'stale' | null>;
}

/** Comment highlight decorations, updatable via an effect and tracking edits.
 *  Each carries its comment's id, which editor/commentTips and the tests read. */
const commentMark = (r: CommentRange) => Decoration.mark({
  // an open suggestion is drawn as the edit it proposes, not as a comment (suggestions.ts, app.css)
  // a tracked change is in the text already: what it added is marked, never struck
  class: r.tracked && !r.resolved && !r.guess && !r.changed ? `cm-comment-range${r.tracked.kind === 'delete' ? '' : ' cm-comment-range--added'}` : (r.guess || r.changed) && !r.resolved ? 'cm-comment-range cm-comment-range--guess' : r.resolved ? 'cm-comment-range cm-comment-resolved' : r.suggestion != null ? 'cm-comment-range cm-comment-range--suggestion' : 'cm-comment-range',
  attributes: { 'data-comment-id': r.id },
});
const commentField = StateField.define<DecorationSet>({
  create() { return Decoration.none; },
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setComments)) {
        const docLen = tr.state.doc.length;
        deco = Decoration.set(
          e.value
            .filter((r) => r.from < r.to && r.to <= docLen)
            .sort((a, b) => a.from - b.from)
            .map((r) => commentMark(r).range(r.from, r.to)),
          true,
        );
      }
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** One-shot line highlight for deep links (?file=&line=): a line decoration
 *  the CSS animates out; cleared by a timer, tracked through edits meanwhile. */
const FLASH_MS = 1600;
const flashLine = StateEffect.define<number>(); // doc offset of the line start
const clearFlash = StateEffect.define<null>();
const flashMark = Decoration.line({ class: 'cm-deeplink-flash', attributes: { 'data-testid': 'deeplink-flash' } });
const flashField = StateField.define<DecorationSet>({
  create() { return Decoration.none; },
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(flashLine)) deco = Decoration.set([flashMark.range(tr.state.doc.lineAt(e.value).from)]);
      else if (e.is(clearFlash)) deco = Decoration.none;
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export type DocEndReason = 'branch-gone' | 'doc-replaced';

interface Props {
  projectId: string;
  branch: string;
  /** May change while the pane stays: the file was renamed, and the document
   *  goes on under the new name (docCache, follow). Another file needs a new pane. */
  filePath: string;
  /** Project root file — figure previews resolve image paths against its dir. */
  rootFile?: string;
  onUsers(users: PresenceUser[]): void;
  /** Fires on every doc change; `local` is false for applied remote updates. */
  onDocChanged?(local: boolean): void;
  /** `document`: the file `file` has a \\documentclass of its own. */
  onStats?(stats: { words: number; selWords: number | null; file: string; document: boolean }): void;
  spellcheck?: boolean;
  /** The spellcheck dictionary's language; '' follows the browser. */
  spellLang?: string;
  /** The open .tex file's headings and the one the caret is under (-1: none), when either changes. */
  onOutline?(outline: { entries: OutlineEntry[]; current: number }): void;
  /** Vim keybindings (this browser's choice). */
  vim?: boolean;
  /** Vim's :w, :wq and :x. */
  onWrite?(): void;
  /** The collab server refused this session the document: the owner took
   *  this account's access away, or the session ended. */
  onAccessDenied?(): void;
  /** The server no longer has the document this pane shows (collab.ts DocEnded). */
  onDocEnded?(reason: DocEndReason): void;
  mode?: EditorMode;
  /** Who this client is to collaborators (awareness): the account when
   *  signed in; without one the browser's anonymous "Writer N". */
  identity?: { name: string; color: string; avatar?: string };
  /** A read-only showcase: nothing typed or inserted here changes the text. */
  readOnly?: boolean;
  /** Whether this file's edits have reached the server; on every change. */
  onSync?(s: SyncState): void;
  /** What the server lets this socket do, on every (re)connect: a role the
   *  owner changed while the pane is open shows here first. */
  onScope?(readOnly: boolean): void;
  /** "Open in Review" on a commented text's card. */
  onOpenComment?(id: string): void;
  /** The comment the caret is in, whenever that changes (null: none).
   *  `byHand`: the person moved the caret, by pointer, key or typing. False when the mark
   *  was not taken: it is offered again. */
  onCommentCaret?(id: string | null, byHand: boolean): boolean | void;
  /** This person's agent review mark (server ms): Claude's changes after it
   *  are marked in the gutter. Null while unknown. */
  agentSeenAt?: number | null;
  /** Mark the lines changed since the branch's last checkpoint (source mode). */
  changeMarks?: boolean;
  /** Bumped when the branch's history may have moved: the baseline is asked again. */
  baselineVersion?: number;
  /** The live pages that follow the typing here (live/). */
  live?: LiveClient | null;
  /** Format document's keys (Shift+Alt+F) in the text. */
  onFormat?(): void;
  /** An agent edit held off by this person's typing, announced so they can let it in; null once it lapses or lands. */
  onAgentWait?(wait: AgentWaitNotice | null): void;
  /** The project commits by hand: the baseline is the last commit. */
  manualCommits?: boolean;
  /** A paste that carries only an image; true when it is taken care of. */
  onPasteImage?(image: File): boolean;
  /** The last typeset's problems in this file, marked at their lines. */
  diagnostics?: Diagnostic[];
  /** The typeset the diagnostics come from: they are placed again only for a new one, or when they
   *  change; otherwise the marks stay where edits since moved them. */
  diagnosticsRun?: unknown;
  /** Messages of the warnings this project ignores: their marks are left out. */
  hiddenDiagnostics?: readonly string[];
  /** "Show in Problems" on a problem's card. */
  onShowProblems?(line: number): void;
  /** What the format bar shows as on at the caret, whenever that changes. */
  onFormatState?(state: FormatState): void;
  /** Escape that nothing else used: Tab now leaves the text, for a screen reader to be told. */
  onTabLeaves?(): void;
  /** Text was typed or pasted while it is read-only. */
  onRefusedInput?(): void;
  /** Where the open file's comments are, each time that was worked out. */
  onCommentPlaces?(places: CommentPlaces): void;
  /** Undo or redo was pressed in the text: true when the page took the step (editor/acceptSteps). */
  onUndoStep?(dir: Direction, history: Y.UndoManager): boolean;
}

const NO_DIAGNOSTICS: Diagnostic[] = [];
const NO_HIDDEN: readonly string[] = [];

/** Source mode's own: wrapped lines under their indentation, \begin completion, and the
 *  matching bracket (Visual draws its braces as the construct, so it has none). */
const sourceExtensions = [wrapIndent, enterAtBeginKey, bracketMatching()];

const aldineTheme = EditorView.theme({
  '&': { backgroundColor: 'var(--bg-panel)', color: 'var(--text)' },
  '.cm-cursor': { borderLeftColor: 'var(--text)' },
  // where dragged text lands: the caret's shape in the accent colour, so it is not mistaken for the caret
  '.cm-dropCursor': { borderLeft: '2px solid var(--accent)' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: 'var(--selection) !important' },
  // remote collaborator caret + always-visible name label (y-codemirror.next)
  '.cm-ySelectionCaret': { position: 'relative', borderLeftWidth: '1.5px', borderRightWidth: '1.5px', marginLeft: '-1px', marginRight: '-1px', boxSizing: 'border-box' },
  '.cm-ySelectionInfo': {
    // max-content: a caret at a line's end or wrap point gives the label a containing block too narrow
    // to size it, which squeezes the background to the last word while the text overflows it.
    // An indented line's hanging indent (wrapIndent.ts) is a negative text-indent, which the label would
    // inherit: its name would start left of its own background.
    position: 'absolute', top: '-1.35em', left: '-1px', textIndent: '0', fontSize: 'var(--text-xs)', fontWeight: '600', lineHeight: 'var(--lh-xs)',
    color: '#000', padding: '0 4px', borderRadius: 'var(--radius-xs) var(--radius-xs) var(--radius-xs) 0', whiteSpace: 'nowrap', opacity: '1',
    userSelect: 'none', pointerEvents: 'none', zIndex: '20', fontFamily: 'var(--font-ui)',
  },
  // Above the first line the label would be cut off by the editor's top edge: it hangs below the caret there.
  '.cm-line:first-child .cm-ySelectionInfo': { top: '100%', borderRadius: '0 var(--radius-xs) var(--radius-xs) var(--radius-xs)' },
  '.cm-tooltip': {
    backgroundColor: 'var(--bg-panel)',
    border: '1px solid var(--hairline)',
    borderRadius: 'var(--radius-m)',
    boxShadow: 'var(--shadow-menu)',
    fontFamily: 'var(--font-ui)',
    overflow: 'hidden',
  },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--accent-fill)', color: 'var(--on-accent)' },
  '.cm-completionDetail': { fontStyle: 'normal', opacity: 0.65, fontSize: 'var(--text-xs)' },
  '.cm-panels': { backgroundColor: 'var(--bg-inset)', color: 'var(--text)', borderColor: 'var(--hairline)' },
});

/** The heading `line` is under: the last one at or above it, -1 above the first. */
function headingAt(entries: OutlineEntry[], line: number): number {
  let at = -1;
  for (let i = 0; i < entries.length && entries[i].line <= line; i++) at = i;
  return at;
}

const sameOutline = (a: OutlineEntry[], b: OutlineEntry[]) =>
  a.length === b.length && a.every((h, i) => h.line === b[i].line && h.level === b[i].level && h.title === b[i].title && h.pos === b[i].pos);

const CodePane = forwardRef<CodePaneHandle, Props>(function CodePane({ projectId, branch, filePath, rootFile, onUsers, onDocChanged, onStats, spellcheck = false, spellLang = '', onOutline, vim = false, onWrite, onAccessDenied, onDocEnded, mode = 'source', identity, readOnly = false, onSync, onScope, onOpenComment, onCommentCaret, agentSeenAt = null, changeMarks = false, baselineVersion = 0, manualCommits = false, onFormat, onAgentWait, onPasteImage, diagnostics = NO_DIAGNOSTICS, diagnosticsRun, hiddenDiagnostics = NO_HIDDEN, onShowProblems, onFormatState, onTabLeaves, onCommentPlaces, onUndoStep, onRefusedInput, live = null }, ref) {
  const hostRef = useRef<HTMLDivElement>(null);
  const look = useEditorLook();
  useEffect(() => { void loadEditorThemes(api.themes); }, []);
  /** The text a screen reader reads after the editor's name: how Tab behaves, and the way out. */
  const keysHint = `editor-keys${useId()}`;
  const viewRef = useRef<EditorView | null>(null);
  const cbRef = useRef({ onDocChanged, onStats, onWrite, onAccessDenied, onDocEnded, onSync, onOutline, onScope, onOpenComment, onCommentCaret, onFormat, onAgentWait, onPasteImage, onShowProblems, onFormatState, onTabLeaves, onCommentPlaces, onUndoStep, onRefusedInput });
  cbRef.current = { onDocChanged, onStats, onWrite, onAccessDenied, onDocEnded, onSync, onOutline, onScope, onOpenComment, onCommentCaret, onFormat, onAgentWait, onPasteImage, onShowProblems, onFormatState, onTabLeaves, onCommentPlaces, onUndoStep, onRefusedInput };
  const providerRef = useRef<HocuspocusProvider | null>(null);
  const fileRef = useRef(filePath);
  fileRef.current = filePath;
  const liveRef = useRef(live);
  liveRef.current = live;
  /** Tells the page again what it keeps by file name. */
  const renamedRef = useRef<() => void>(() => {});
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  // Per-mount reconfiguration handles: compartments + the deps visualExtensions needs.
  const reconfRef = useRef<{ modeComp: Compartment; spellComp: Compartment; vimComp: Compartment; diffComp: Compartment; deps: VisualDeps } | null>(null);
  /** The open file's change-mark baseline, once loaded; null: no marks. */
  const baselineRef = useRef<DiffBaseline | null>(null);
  const readOnlyRef = useRef<{ comp: Compartment; ydoc: Y.Doc; on: boolean; /** Shows the shared text where the screen has another. */ resync(): void } | null>(null);
  const lastCommentRanges = useRef<AnchoredComment[]>([]);
  const ytextRef = useRef<Y.Text | null>(null);
  const diagRef = useRef({ list: diagnostics, hidden: hiddenDiagnostics });
  diagRef.current = { list: diagnostics, hidden: hiddenDiagnostics };
  const diagRunRef = useRef(diagnosticsRun);
  diagRunRef.current = diagnosticsRun;
  /** What the marks were last placed from: a run and its list's content. */
  const diagPlaced = useRef<{ run: unknown; content: string } | null>(null);
  const agentSeenRef = useRef(agentSeenAt);
  agentSeenRef.current = agentSeenAt;
  const syncedRef = useRef(false);
  const pendingGoto = useRef<
    | { kind: 'line'; line: LineTarget; opts: GotoOptions }
    | { kind: 'range'; from: number; to: number; opts: RangeOptions }
    | { kind: 'comment'; anchor: Anchor; jump: CommentJump }
    | { kind: 'passage'; find: PassageFind; done: PassageDone }
    | null
  >(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoRef = useRef<Y.UndoManager | null>(null);
  const tabOutRef = useRef(TAB_INDENTS);
  const tabOut = (view: EditorView, event: TabOutEvent) => {
    const was = tabLeaves(tabOutRef.current);
    tabOutRef.current = nextTabOut(tabOutRef.current, event);
    const now = tabLeaves(tabOutRef.current);
    if (was !== now) view.setTabFocusMode(now);
  };
  const pendingEdits = useRef<Array<() => void>>([]);
  /** The text has loaded and takes edits. 'synced' comes a little earlier: an edit made then is dropped by the load gate. */
  const takesEdits = useRef(false);

  const applyRange = (view: EditorView, from: number, to: number, opts: RangeOptions) => {
    const r = reanchor(view.state.doc, { from, to, quote: opts.quote }, opts.context);
    view.dispatch({ selection: { anchor: r.from, head: r.to }, effects: jumpEffects(r.from), annotations: arrival.of(true) });
    if (opts.focus) view.focus();
  };

  const applyComment = (view: EditorView, anchor: Anchor, jump: CommentJump) => {
    const at = locate(view.state.doc.toString(), anchor, () => ytextRef.current);
    if ('lost' in at) { jump.onLost(at.lost); return; }
    view.dispatch({ selection: { anchor: at.from, head: at.to }, effects: jumpEffects(at.from), annotations: arrival.of(true) });
    if (!jump.keepFocus) view.focus();
    jump.onPlaced(view.state.doc.lineAt(at.from).number);
  };

  const anchorOf = (view: EditorView, from: number, to: number): Anchor => {
    const ytext = ytextRef.current;
    return { ...makeAnchor(view.state.doc.toString(), from, to), ...(ytext ? charIds(ytext, from, to) : {}) };
  };

  /** One jump waits for the text at a time; a passage that gives way is answered, as its caller waits for it. */
  const queueGoto = (next: typeof pendingGoto.current) => {
    const last = pendingGoto.current;
    pendingGoto.current = next;
    if (last?.kind === 'passage') last.done(null);
  };

  const applyPassage = (view: EditorView, find: PassageFind, done: PassageDone) => {
    const at = find(view.state.doc.toString());
    if (!at || at.to <= at.from) { done(null); return; }
    // the caret alone: a passage left selected here would be what the next Comment takes, unseen beside a PDF on its own
    view.dispatch({ selection: { anchor: at.from }, effects: jumpEffects(at.from), annotations: arrival.of(true) });
    done(anchorOf(view, at.from, at.to));
  };

  const placing = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * Draws the comments where their text is; one without a place is not drawn.
   * Those that take a search through the text are asked for in short turns, so
   * typing never waits for them: until its turn, one stays where the edits
   * carried it. A resolved comment is not searched for (undefined): then
   * nothing is said about its place.
   */
  const placeComments = (view: EditorView, ifMoved = false) => {
    if (placing.current) { clearTimeout(placing.current); placing.current = null; }
    const doc = view.state.doc;
    const list = lastCommentRanges.current;
    const at = locator(doc.toString(), () => ytextRef.current);
    const found = list.map((c) => at.glance(c.anchor) ?? (c.resolved ? undefined : null));
    const draw = () => {
      const drawn = view.state.field(commentRangesField);
      const old = found.includes(null) ? new Map(drawn.map((r) => [r.id, r])) : null;
      const places: CommentPlaces = new Map();
      const ranges = list.flatMap(({ anchor, ...c }, i) => {
        const p = found[i] === null ? old?.get(c.id) : found[i];
        if (!p) return [];
        const how = 'lost' in p ? {} : { ...(p.guess ? { guess: true as const } : {}), ...(p.changed ? { changed: true as const } : {}) };
        if (found[i]) places.set(c.id, 'lost' in p ? p : { from: p.from, to: p.to, ...how });
        // the text an accepted suggestion put in needs no mark
        if ('lost' in p || (p.changed && c.resolved)) return [];
        return [{ ...c, from: p.from, to: p.to, ...how, ...(p.changed ? { quote: anchor.quote } : {}) }];
      });
      if (!ifMoved || drawn.length !== ranges.length || ranges.some((r, i) => r.id !== drawn[i].id || r.from !== drawn[i].from || r.to !== drawn[i].to || r.guess !== drawn[i].guess || r.changed !== drawn[i].changed)) {
        view.dispatch({ effects: setComments.of(ranges) });
      }
      return places;
    };
    let next = found.indexOf(null);
    if (next === -1) { cbRef.current.onCommentPlaces?.(draw()); return; }
    draw();
    const turn = () => {
      placing.current = null;
      if (viewRef.current !== view || view.state.doc !== doc) return; // edited meanwhile: asked again when the typing rests
      const until = performance.now() + PLACING_MS;
      for (; next < list.length && performance.now() < until; next++) if (found[next] === null) found[next] = at.place(list[next].anchor);
      if (next < list.length) placing.current = setTimeout(turn, PLACING_MS);
      else { ifMoved = true; cbRef.current.onCommentPlaces?.(draw()); }
    };
    placing.current = setTimeout(turn, 0);
  };

  const applyGoto = (view: EditorView, target: LineTarget, opts: GotoOptions) => {
    const { line, at } = typeof target === 'number' ? { line: target, at: undefined } : target(view.state.doc.toString());
    const { flash = false, onClamped, clicked, onTitleBlock } = opts;
    let l = Math.min(Math.max(1, line), view.state.doc.lines);
    if (line > view.state.doc.lines) onClamped?.(view.state.doc.lines);
    if (clicked !== undefined) {
      const lines = Array.from({ length: l }, (_, i) => view.state.doc.line(i + 1).text);
      const jump = titleBlockJump(lines, l, clicked);
      if (jump.kind === 'found') l = jump.line;
      else if (jump.kind === 'maketitle') onTitleBlock?.();
    }
    const pos = Math.min(at ?? view.state.doc.line(l).from, view.state.doc.length);
    const effects = [...jumpEffects(pos), ...(flash ? [flashLine.of(pos)] : [])];
    view.dispatch({ selection: { anchor: pos }, effects, annotations: arrival.of(true) });
    view.focus();
    if (flash) {
      if (flashTimer.current) clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => {
        flashTimer.current = null;
        if (viewRef.current === view) view.dispatch({ effects: clearFlash.of(null) });
      }, FLASH_MS);
    }
  };

  // The caret can stand where the next key goes since before the live pages started.
  useEffect(() => {
    if (live && viewRef.current) live.cursor(fileRef.current, viewRef.current.state.selection.main.head);
  }, [live]);

  useImperativeHandle(ref, () => ({
    gotoLine(line: LineTarget, opts: GotoOptions = {}) {
      const view = viewRef.current;
      // Before the view exists (handle is live from the first commit, the
      // view from the mount effect) or before the doc has synced: queue it.
      if (!view || !syncedRef.current) { queueGoto({ kind: 'line', line, opts }); return; }
      applyGoto(view, line, opts);
    },
    selectRange(from: number, to: number, opts: RangeOptions) {
      const view = viewRef.current;
      if (!view || !syncedRef.current) { queueGoto({ kind: 'range', from, to, opts }); return; }
      applyRange(view, from, to, opts);
    },
    selectComment(anchor: Anchor, jump: CommentJump) {
      const view = viewRef.current;
      if (!view || !syncedRef.current) { queueGoto({ kind: 'comment', anchor, jump }); return; }
      applyComment(view, anchor, jump);
    },
    selectPassage(find: PassageFind, done: PassageDone) {
      const view = viewRef.current;
      if (!view || !syncedRef.current) { queueGoto({ kind: 'passage', find, done }); return; }
      applyPassage(view, find, done);
    },
    insertAtCursor(text: string) {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch(view.state.replaceSelection(text));
      view.focus();
    },
    undoHistory() {
      return undoRef.current;
    },
    getText() {
      return viewRef.current?.state.doc.toString() ?? null;
    },
    placeCaretAt(x: number, y: number) {
      const view = viewRef.current;
      const pos = view?.posAtCoords({ x, y });
      if (!view || pos == null) return false;
      view.dispatch({ selection: { anchor: pos } });
      return true;
    },
    insertBesideCaret(make: (lineBefore: string, lineAfter: string, doc: string) => string) {
      const view = viewRef.current;
      if (!view || view.state.readOnly) return false;
      const sel = view.state.selection.main;
      const line = view.state.doc.lineAt(sel.from);
      const text = make(view.state.sliceDoc(line.from, sel.from), view.state.sliceDoc(sel.to, view.state.doc.lineAt(sel.to).to), view.state.doc.toString());
      view.dispatch({ changes: { from: sel.from, to: sel.to, insert: text }, selection: { anchor: sel.from + text.length }, scrollIntoView: true, userEvent: 'input.paste' });
      view.focus();
      return true;
    },
    insertFor(make) {
      const view = viewRef.current;
      if (!view || !syncedRef.current || view.state.readOnly) return false;
      const edit = make(view.state.doc.toString(), view.state.selection.main.head);
      if (edit?.insert) view.dispatch({ changes: { from: edit.at, insert: edit.insert }, scrollIntoView: true, userEvent: 'input' });
      return true;
    },
    insertCitation(key: string) {
      const view = viewRef.current;
      if (!view || view.state.readOnly) return null;
      const sel = view.state.selection.main;
      const edit = citationEdit(view.state.doc.toString(), sel.from, key, sel.to);
      if (edit.kind === 'present') view.dispatch({ selection: { anchor: edit.cursor }, scrollIntoView: true });
      else view.dispatch({ changes: { from: edit.from, to: edit.to, insert: edit.insert }, selection: { anchor: edit.cursor }, scrollIntoView: true, userEvent: 'input' });
      view.focus();
      return edit.kind === 'insert' ? 'inserted' : edit.kind === 'add' ? 'added' : 'present';
    },
    currentLine() {
      const view = viewRef.current;
      if (!view) return null;
      return view.state.doc.lineAt(view.state.selection.main.head).number;
    },
    getSelection() {
      const view = viewRef.current;
      if (!view) return null;
      const sel = view.state.selection.main;
      if (sel.empty) return null;
      return anchorOf(view, sel.from, sel.to);
    },
    setCommentRanges(ranges) {
      lastCommentRanges.current = ranges; // remember for a re-apply once the doc syncs
      const view = viewRef.current;
      if (view && syncedRef.current) placeComments(view);
    },
    revealPos(pos) {
      const view = viewRef.current;
      if (!view) return;
      const p = Math.min(Math.max(0, pos), view.state.doc.length);
      view.dispatch({ selection: { anchor: p }, effects: jumpEffects(p), annotations: arrival.of(true) });
      view.focus();
    },
    allowAgentWait(id) {
      const awareness = providerRef.current?.awareness;
      if (awareness?.getLocalState()) awareness.setLocalStateField('agentAllow', { id });
    },
    revealPeer(who) {
      const view = viewRef.current;
      const awareness = providerRef.current?.awareness;
      const conf = view?.state.facet(ySyncFacet);
      if (!view || !awareness || !conf) return false;
      let pos: number | null = null;
      awareness.getStates().forEach((state, clientId) => {
        const s = state as { user?: { name?: unknown; color?: unknown }; cursor?: { head?: unknown } };
        if (pos !== null || clientId === awareness.clientID || s.user?.name !== who.name || s.user?.color !== who.color || !s.cursor?.head) return;
        try {
          pos = conf.fromYPos(s.cursor.head as Y.RelativePosition).pos;
        } catch {
          /* a position from another doc epoch */
        }
      });
      if (pos === null) return false;
      view.dispatch({ effects: EditorView.scrollIntoView(Math.min(pos, view.state.doc.length), { y: 'center' }) });
      return true;
    },
    format(action) {
      const view = viewRef.current;
      if (!view) return;
      if (action === 'bold') toggleStyle('bold')(view);
      else if (action === 'italic') toggleStyle('italic')(view);
      else if (action === 'list') toggleItemize(view);
      else setSectionLevel(action.section)(view);
      view.focus();
    },
    getOutline() {
      const view = viewRef.current;
      return view ? documentOutline(view.state) : [];
    },
    focus(opts) {
      const view = viewRef.current;
      if (!view) return;
      view.focus();
      if (opts?.tabLeaves && view.hasFocus) tabOut(view, { type: 'placed' });
    },
    editAtCursor() {
      const view = viewRef.current;
      return view ? editAtCursor(view) : null;
    },
    reconnect() {
      if (providerRef.current) reconnectProvider(providerRef.current);
    },
    reconnectRefused() {
      const p = providerRef.current;
      if (p && p.status === 'connected' && !p.isSynced) reconnectProvider(p);
    },
    editDocument(edit, done) {
      const run = () => {
        const view = viewRef.current;
        const changes = view ? edit(view.state.doc.toString()) : null;
        if (!view || !changes?.length) { done?.(false); return; }
        undoRef.current?.stopCapturing();
        // a deliberate edit of the source (a rename, a fix): hidden lines may change with it
        const before = view.state.doc;
        view.dispatch({ changes, userEvent: 'input', annotations: structureAware.of(true) });
        undoRef.current?.stopCapturing();
        // a read-only editor lets no change through
        done?.(!view.state.doc.eq(before));
      };
      if (viewRef.current && takesEdits.current) run();
      else pendingEdits.current.push(run);
    },
    openFind(field) {
      const view = viewRef.current;
      return view ? openFind(view, field) : false;
    },
    selectAllMatches() {
      const view = viewRef.current;
      return view ? selectAllMatches(view) : false;
    },
    stepProblem(dir) {
      const view = viewRef.current;
      if (!view) return false;
      view.focus();
      return stepDiagnostic(dir)(view);
    },
    gotoLinePrompt() {
      const view = viewRef.current;
      if (view) gotoLineTop(view);
    },
    async formatDocument(format) {
      const view = viewRef.current;
      if (!view || !syncedRef.current || view.state.readOnly) return null;
      const doc = view.state.doc;
      const before = doc.toString();
      const after = await format(before, view.state.facet(indentUnit));
      if (viewRef.current !== view) return null;
      // Any edit meanwhile, here or a collaborator's, makes a new doc.
      if (view.state.doc !== doc) return 'stale';
      const changes = formatChanges(before, after);
      if (!changes.length) return 'unchanged';
      undoRef.current?.stopCapturing();
      view.dispatch({ changes, userEvent: 'input.format' });
      undoRef.current?.stopCapturing();
      return 'formatted';
    },
  }), []);

  // A layout effect: the view is in place before the browser paints the
  // switch, and the cleanup reads the scroll position while the pane is
  // still in the document.
  useLayoutEffect(() => {
    if (!hostRef.current) return;
    let statsTimer: ReturnType<typeof setTimeout> | null = null;
    let lastFormat: FormatState | null = null;
    let outlineTimer: ReturnType<typeof setTimeout> | null = null;
    let commentTimer: ReturnType<typeof setTimeout> | null = null;
    let outline: { entries: OutlineEntry[]; current: number } | null = null;
    // Read again only after the typing stops: the whole file is parsed for it.
    const reportOutline = (reparse: boolean) => {
      const view = viewRef.current;
      if (!view || !cbRef.current.onOutline || !/\.tex$/i.test(fileRef.current)) return;
      const entries = reparse || !outline ? documentOutline(view.state) : outline.entries;
      const current = headingAt(entries, view.state.doc.lineAt(view.state.selection.main.head).number);
      if (outline && outline.current === current && sameOutline(outline.entries, entries)) return;
      outline = { entries: outline && sameOutline(outline.entries, entries) ? outline.entries : entries, current };
      cbRef.current.onOutline(outline);
    };
    warmBib(projectId, branch); // so \cite hover tooltips have data immediately
    const docName = `${projectId}::${branch}::${fileRef.current}`;
    // A file left recently comes back from editor/docCache already synced,
    // with its undo history; any other loads empty until 'synced'.
    const doc = openDoc(docName);
    const { ydoc, ytext, provider, undoManager } = doc;
    ytextRef.current = ytext;
    // Doc-change notifications come from the Y level, not the CM update
    // listener: tr.local distinguishes this client's edits from applied remote
    // updates, so auto-typeset can react to typing without every collaborator
    // recompiling on every remote keystroke.
    // A peer's update, and the server's first load, reach the view as CodeMirror
    // transactions like any edit; this is true while one is applied, so Tab-out
    // survives it. Observed before the view exists, ahead of y-codemirror's own
    // observer that dispatches it; cleared once the Yjs transaction is done.
    let yRemote = false;
    const onYChange = (_e: unknown, tr: { local: boolean }) => {
      yRemote = !tr.local;
      cbRef.current.onDocChanged?.(tr.local);
    };
    const onYDone = () => { yRemote = false; };
    ytext.observe(onYChange);
    ydoc.on('afterTransaction', onYDone);
    const user = identity ?? localUser();
    provider.setAwarenessField('user', { name: user.name, color: user.color, colorLight: user.color + '55', ...('avatar' in user && user.avatar ? { avatar: user.avatar } : {}) });

    const awareness = provider.awareness!;
    const modeComp = new Compartment();
    const spellComp = new Compartment();
    const vimComp = new Compartment();
    tabOutRef.current = TAB_INDENTS;
    const diffComp = new Compartment();
    const bracketComp = new Compartment();
    const readOnlyComp = new Compartment();
    // Until the first sync the editor holds an empty document: an edit made to
    // it would land at the top of the file once the server's text arrives.
    const loadGate = new Compartment();
    const deps: VisualDeps = { projectId, branch, rootFile, ydoc, awareness, undoManager, notify: (text, kind) => toastRef.current(text, kind), join: safeStorage.get(JOIN_FLAG) === '1' };
    undoRef.current = undoManager;
    // First-seen times per agent client, so the presence tooltip can say when
    // the session started; entries drop with the awareness state so the next
    // session (same server-side clientID) gets a fresh start time. A start
    // time the server sends wins: it predates this page's load.
    const agentSince = new Map<number, number>();
    const reportUsers = () => {
      // key by Yjs clientID so two collaborators with the same display name stay distinct
      const byClient = new Map<number, PresenceUser>();
      awareness.getStates().forEach((s, clientId) => {
        const u = (s as { user?: PresenceUser }).user;
        if (!u?.name) return;
        if (u.isAgent && !agentSince.has(clientId)) agentSince.set(clientId, Date.now());
        byClient.set(clientId, u.isAgent ? { ...u, startedAt: u.startedAt ?? agentSince.get(clientId) } : u);
      });
      for (const cid of [...agentSince.keys()]) if (!byClient.has(cid)) agentSince.delete(cid);
      onUsers(Array.from(byClient.values()));
    };
    awareness.on('change', reportUsers);
    // The server's agent state names, in agentWait, the clients a held-off edit waits on.
    let waitKey = '';
    const reportWait = () => {
      let notice: AgentWaitNotice | null = null;
      const view = viewRef.current;
      const conf = view?.state.facet(ySyncFacet);
      awareness.getStates().forEach((s) => {
        const st = s as { user?: { isAgent?: boolean; name?: string }; agentWait?: { id?: unknown; ranges?: Array<{ from?: unknown; to?: unknown }>; clients?: unknown; until?: unknown } };
        const w = st.agentWait;
        if (notice || !st.user?.isAgent || !w || typeof w.id !== 'string' || !Array.isArray(w.clients) || !w.clients.includes(awareness.clientID)) return;
        if (typeof w.until !== 'number' || !conf || !Array.isArray(w.ranges) || !w.ranges.length) return;
        try {
          const from = Math.min(...w.ranges.map((r) => conf.fromYPos(r.from as Y.RelativePosition).pos));
          const to = Math.max(...w.ranges.map((r) => conf.fromYPos(r.to as Y.RelativePosition).pos));
          notice = { id: w.id, agent: st.user.name || 'Assistant', from, to, until: w.until };
        } catch { /* positions from another doc epoch */ }
      });
      const key = notice ? (notice as AgentWaitNotice).id : '';
      if (key === waitKey) return;
      waitKey = key;
      cbRef.current.onAgentWait?.(notice);
    };
    awareness.on('change', reportWait);
    reportUsers();

    // A kept doc opens where its pane left it; a loading one once it syncs.
    const spot = fileSpots.get(docName);
    const start = provider.isSynced && spot ? clampSpot(spot, ytext.length) : null;
    let restore = provider.isSynced ? null : spot;
    const collabComp = new Compartment();
    const collab = yCollab(ytext, awareness, { undoManager });
    const view = new EditorView({
      parent: hostRef.current,
      dispatchTransactions: steadyDispatch(),
      scrollTo: start ? spotScroll(start) : undefined,
      state: EditorState.create({
        doc: ytext.toString(),
        selection: start ? spotSelection(start) : undefined,
        extensions: [
          // first, though its own precedence already puts it ahead of every keymap
          vimComp.of((vim && vimIfLoaded()) || []),
          vimWrite.of(() => cbRef.current.onWrite?.()),
          lineNumbers({ domEventHandlers: diagnosticNumberHandlers }),
          // The typeset's problems: a gutter bar in Source, beside the text in Visual.
          diagnosticsExt((line) => cbRef.current.onShowProblems?.(line)),
          // Visual hides the gutters: the marks are a Source view only.
          diffComp.of(changeMarks && mode === 'source' ? diffGutter(provider.isSynced ? baselineRef.current : null, manualCommits ? 'commit' : 'checkpoint') : []),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          foldGutter({ markerDOM: foldMarker }),
          drawSelection(),
          dropCursor(),
          EditorState.allowMultipleSelections.of(true),
          indentOnInput(),
          syntaxHighlighting(aldineHighlight),
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          closeBrackets(),
          bracketComp.of(latexCloseBrackets(fileRef.current)),
          rectangularSelection(),
          highlightActiveLine(),
          jumpHold,
          highlightSelectionMatches(),
          // Every source is listed here: an override ignores languageData, where the package
          // registers its command list with a \cite and \ref that insert the bare name.
          autocompletion({
            override: [
              endCompletionSource,
              latexPackageCompletions(latexCompletionSource(true)),
              keyCommandCompletionSource,
              everydayCompletionSource,
              macroCompletionSource(projectId, branch, () => fileRef.current),
              pathCompletionSource(projectId, branch, () => fileRef.current),
              citeCompletionSource(projectId, branch),
              refCompletionSource(projectId, branch, () => fileRef.current),
            ],
          }),
          // enableAutocomplete:false keeps the package from adding an autocompletion with its own override;
          // enableTooltips:false so our richer \cite hover (reference preview) is the only hover
          aldineLatex({ autoCloseTags: true, enableLinting: false, enableAutocomplete: false, enableTooltips: false }),
          latexNewlineIndent,
          Prec.high(keymap.of([{ key: '}', run: closeBeginBrace }])),
          closeBeginBraceInput,
          keyBraceGuard,
          citeHoverTooltip(projectId, branch),
          // Tab takes the highlighted completion; with no list open it indents
          Prec.highest(keymap.of([{ key: 'Tab', run: acceptCompletion }])),
          // ahead of defaultKeymap, whose Mod-i selects the parent syntax node
          Prec.high(keymap.of([
            { key: 'Mod-b', run: toggleStyle('bold') },
            { key: 'Mod-i', run: toggleStyle('italic') },
          ])),
          // VS Code's Format Document keys, by physical key: CodeMirror's keymap
          // reads Option+Shift+F on a Mac as the character it types (Ï).
          EditorView.domEventHandlers({
            keydown: (e) => {
              const f = cbRef.current.onFormat;
              if (!f || !matchesChord(e, FORMAT_DOCUMENT_KEYS)) return false;
              e.preventDefault();
              f();
              return true;
            },
          }),
          findPanel(),
          noticeMargin,
          // Tab-out (editor/tabOut) lasts until the text is used: CodeMirror's own two
          // seconds after an Escape are too short to hear the hint.
          Prec.lowest(keymap.of([{
            key: 'Escape',
            run: (view) => {
              if (tabOutRef.current.mode === 'escape') return false;
              tabOut(view, { type: 'escape' });
              cbRef.current.onTabLeaves?.();
              return false;
            },
          }])),
          EditorView.domEventHandlers({
            beforeinput: (e, view) => { if (view.state.readOnly && e.inputType.startsWith('insert')) cbRef.current.onRefusedInput?.(); return false; },
            paste: (_e, view) => { if (view.state.readOnly) cbRef.current.onRefusedInput?.(); return false; },
          }),
          EditorView.domEventHandlers({
            mousedown: (_e, view) => { tabOut(view, { type: 'used', input: inputCount() }); return false; },
            // a window that loses focus keeps its focused element, any other blur does not
            blur: (_e, view) => { tabOut(view, { type: 'blur', window: view.root.activeElement === view.contentDOM }); return false; },
            focus: (_e, view) => { tabOut(view, { type: 'focus', pointer: lastInputWasPointer(), input: inputCount() }); return false; },
          }),
          undoFirst.of((dir) => !!cbRef.current.onUndoStep?.(dir, undoManager)),
          keymap.of([
            ...closeBracketsKeymap,
            // CodeMirror's own binding, told to the state that also sets this mode
            { key: 'Ctrl-m', mac: 'Shift-Alt-m', run: (view) => { tabOut(view, { type: 'toggle' }); return true; } },
            // Mod-Enter typesets (the editor page's keys), after Visual's formula and table editors
            ...defaultKeymap.filter((b) => b.key !== 'Mod-Enter'),
            ...findKeymap,
            ...undoKeymap,
            ...completionKeymap,
            indentWithTab,
          ]),
          EditorView.updateListener.of((u) => {
            // any edit or caret move made here, Vim's and the Yjs undo included, ends Tab-out;
            // so does an open completion list, whose entry Tab accepts
            const used = (tr: Transaction) => tr.docChanged || (tr.selection && (u.view.hasFocus || !tr.annotation(arrival)));
            if ((!yRemote && u.transactions.some(used)) || completionStatus(u.state) === 'active') {
              tabOut(u.view, { type: 'used', input: inputCount() });
            }
            if (u.docChanged || u.selectionSet) {
              const fs = formatStateAt(u.state, u.state.selection.main.head);
              if (!lastFormat || !sameFormatState(fs, lastFormat)) { lastFormat = fs; cbRef.current.onFormatState?.(fs); }
              if (statsTimer) clearTimeout(statsTimer);
              statsTimer = setTimeout(() => {
                const state = viewRef.current?.state;
                if (!state || !cbRef.current.onStats) return;
                const sel = state.selection.main;
                const text = state.doc.toString();
                cbRef.current.onStats({
                  file: fileRef.current,
                  document: isDocument(text),
                  words: latexWordCount(text),
                  selWords: sel.empty ? null : latexWordCount(state.sliceDoc(sel.from, sel.to)),
                });
              }, 350);
            }
            if (u.docChanged) {
              if (outlineTimer) clearTimeout(outlineTimer);
              outlineTimer = setTimeout(() => { outlineTimer = null; reportOutline(true); }, 400);
              // The marks move with the text at once; whether each still has a place is asked when the typing rests.
              if (commentTimer) clearTimeout(commentTimer);
              commentTimer = lastCommentRanges.current.length ? setTimeout(() => {
                commentTimer = null;
                if (viewRef.current && syncedRef.current) placeComments(viewRef.current, true);
              }, 400) : null;
            } else if (u.selectionSet && !outlineTimer) {
              reportOutline(false);
            }
          }),
          commentField,
          // outside the mode compartment: a copy in Source pastes as source in Visual
          recordOwnCopies,
          pasteImageHandler((image) => cbRef.current.onPasteImage?.(image) ?? false),
          // outside the mode compartment: Visual's inline suggestions read it when they mount
          commentRangesField,
          commentTips((id) => cbRef.current.onOpenComment?.(id), (id, byHand) => cbRef.current.onCommentCaret?.(id, byHand)),
          flashField,
          aldineTheme,
          // cards (comments, problems, completions) place and flip inside the editor, never over the next pane
          tooltips({ tooltipSpace: (view) => view.dom.getBoundingClientRect() }),
          EditorView.lineWrapping,
          // browser-native spellcheck on prose (only meaningful for .tex/.md)
          spellComp.of(spellcheckExtension(spellcheck, spellLang, fileRef.current)),
          EditorView.contentAttributes.of(() => ({ 'aria-label': `Text of ${fileRef.current}`, 'aria-describedby': keysHint })),
          readOnlyComp.of(readOnly ? readOnlyDoc(ydoc) : []),
          loadGate.of(provider.isSynced ? [] : readOnlyDoc(ydoc)),
          modeComp.of(mode === 'visual' ? visualExtensions(deps) : sourceExtensions),
          collabComp.of(collab),
          publishEditorFocus(awareness),
          ...(livePagesOn() ? [liveTyping(() => liveRef.current, provider, () => fileRef.current)] : []),
          agentMarks(ydoc, ytext, agentSeenRef.current),
          ...(safeStorage.get('aldine.experimental.agentPresence') === '1'
            ? [agentHighlight(ydoc, ytext, () => provider.isSynced)]
            : []),
        ],
      }),
    });
    viewRef.current = view;
    reconfRef.current = { modeComp, spellComp, vimComp, diffComp, deps };
    restoreFind(view);
    readOnlyRef.current = { comp: readOnlyComp, ydoc, on: readOnly, resync() {
      const change = toShared(view.state.doc.toString(), ytext.toString());
      if (!change) return;
      // The binding is off meanwhile: it would take this for typing.
      view.dispatch({ effects: collabComp.reconfigure([]) });
      view.dispatch({ changes: change, filter: false });
      view.dispatch({ effects: collabComp.reconfigure(collab) });
    } };

    // Undo steps from an earlier pane on this doc keep their selection under
    // that pane's binding, which this one cannot read: the caret is put
    // where the step was here.
    const earlier = new WeakSet<object>([...undoManager.undoStack, ...undoManager.redoStack]);
    const onPopped = ({ stackItem }: { stackItem: { meta: Map<unknown, unknown> } }) => {
      if (!earlier.has(stackItem)) return;
      const range = [...stackItem.meta.values()].find((v): v is YRange => v instanceof YRange);
      if (!range) return;
      try {
        const sel = view.state.facet(ySyncFacet).fromYRange(range);
        view.dispatch({ selection: sel, effects: EditorView.scrollIntoView(sel) });
      } catch { /* a position from before the server replaced the text */ }
    };
    undoManager.on('stack-item-popped', onPopped);

    syncedRef.current = provider.isSynced;
    const initialStats = () => {
      // 'synced' also fires when the connection drops, with nothing loaded yet.
      if (!provider.isSynced) return;
      syncedRef.current = true;
      const goto = pendingGoto.current;
      pendingGoto.current = null;
      const back = restore;
      restore = null;
      if (goto?.kind === 'line') applyGoto(view, goto.line, goto.opts);
      else if (goto?.kind === 'range') applyRange(view, goto.from, goto.to, goto.opts);
      else if (goto?.kind === 'comment') applyComment(view, goto.anchor, goto.jump);
      else if (goto?.kind === 'passage') applyPassage(view, goto.find, goto.done);
      else if (back) {
        const s = clampSpot(back, view.state.doc.length);
        // A caret left at the very start is where it is now. Set again, Visual would
        // take it for one coming out of the preamble, onto the first heading's LaTeX.
        view.dispatch({ ...(s.anchor || s.head ? { selection: spotSelection(s) } : {}), effects: spotScroll(s) });
      }
      // Compared only against the server's text: the empty doc before it
      // would mark the whole baseline removed.
      if (baselineRef.current) view.dispatch({ effects: setDiffBaseline.of(baselineRef.current) });
      const loaded = view.state.doc.toString();
      cbRef.current.onStats?.({ words: latexWordCount(loaded), selWords: null, file: fileRef.current, document: isDocument(loaded) });
      reportOutline(true);
      diagPlaced.current = { run: diagRunRef.current, content: JSON.stringify(diagRef.current.list) };
      view.dispatch({ effects: [setDiagnostics.of(diagRef.current.list), setHiddenDiagnostics.of(diagRef.current.hidden)] });
      if (lastCommentRanges.current.length) placeComments(view);
    };
    if (provider.isSynced) initialStats();
    provider.on('synced', initialStats);
    /** Its connection stays closed: each new one would be refused as well. */
    const ended = (reason?: string) => {
      if (reason !== 'branch-gone' && reason !== 'doc-replaced') return false;
      doc.pause();
      cbRef.current.onDocEnded?.(reason);
      return true;
    };
    const onDenied = ({ reason }: { reason?: string }) => { if (!ended(reason)) cbRef.current.onAccessDenied?.(); };
    provider.on('authenticationFailed', onDenied);
    const onAuthed = () => cbRef.current.onScope?.(provider.authorizedScope === 'readonly');
    provider.on('authenticated', onAuthed);
    if (provider.isAuthenticated) onAuthed();
    // The open file's spot, for a reload or the next visit; the others were
    // kept when their panes let go of them.
    const keepSpot = () => {
      if (document.visibilityState !== 'hidden' || !provider.isSynced) return;
      const s = captureSpot(view);
      if (s) fileSpots.set(doc.name, s);
    };
    document.addEventListener('visibilitychange', keepSpot);
    // Focus can move off the text while the window is away, without a blur event.
    const onWindowFocus = () => {
      if (tabOutRef.current.away && view.root.activeElement !== view.contentDOM) tabOut(view, { type: 'blur', window: false });
    };
    window.addEventListener('focus', onWindowFocus);
    // Without accounts a refused document closes the socket as Forbidden (a
    // project in the trash): the project route then says why.
    const onClosed = ({ event }: { event: { code: number; reason?: string } }) => { if (!ended(event?.reason) && event?.code === 4403) cbRef.current.onAccessDenied?.(); };
    provider.on('close', onClosed);
    providerRef.current = provider;
    // A kept doc is synced already: it opens without the load gate.
    let gated = !provider.isSynced;
    const nowTakesEdits = () => { takesEdits.current = true; for (const run of pendingEdits.current.splice(0)) run(); };
    if (!gated) nowTakesEdits();
    if (!gated) view.dom.parentElement?.setAttribute('data-loaded', 'true');
    else view.dom.parentElement?.setAttribute('aria-busy', 'true');
    // Back on a file whose edits still wait: their text to read, outside the
    // editor, so that nothing of it can end up in the document that loads.
    const held = gated && waitingDocs().find((d) => d.name === docName);
    const heldText = held ? document.createElement('pre') : null;
    if (held && heldText) {
      heldText.className = 'code-pane__held';
      heldText.tabIndex = 0;
      heldText.dataset.testid = 'held-text';
      heldText.setAttribute('aria-label', `Your version of ${fileRef.current}, not saved yet`);
      heldText.textContent = held.ytext.toString();
      view.dom.parentElement?.append(heldText);
    }
    // It stays until it is in the document that loaded, or was asked about.
    const holding = () => !!held && !offeredTexts.has(held.ytext) && notDelivered(held.ytext);
    let last: SyncState | null = null;
    const onSyncState = (state: SyncState) => {
      last = state;
      const s = gated && holding() ? { ...state, loaded: false } : state;
      if (gated && s.loaded) {
        gated = false;
        view.dispatch({ effects: loadGate.reconfigure([]) });
        view.dom.parentElement?.setAttribute('data-loaded', 'true');
        view.dom.parentElement?.removeAttribute('aria-busy');
        heldText?.remove();
        nowTakesEdits();
      }
      cbRef.current.onSync?.(s);
    };
    const sync = watchSync(provider, ydoc, onSyncState, window, doc.stored);
    let freeFor = 0;
    const heldTimer = held ? setInterval(() => {
      freeFor = holding() ? 0 : freeFor + 1;
      // one round more: the text comes over another socket than its confirmation
      if (freeFor < 2) return;
      clearInterval(heldTimer);
      if (last) onSyncState(last);
    }, 200) : undefined;

    renamedRef.current = () => {
      view.dispatch({ effects: bracketComp.reconfigure(latexCloseBrackets(fileRef.current)) });
      if (last) onSyncState(last);
      if (!syncedRef.current) return;
      const text = view.state.doc.toString();
      cbRef.current.onStats?.({ words: latexWordCount(text), selWords: null, file: fileRef.current, document: isDocument(text) });
      outline = null;
      reportOutline(true);
    };

    return () => {
      renamedRef.current = () => {};
      window.removeEventListener('focus', onWindowFocus);
      if (statsTimer) clearTimeout(statsTimer);
      if (commentTimer) clearTimeout(commentTimer);
      if (placing.current) { clearTimeout(placing.current); placing.current = null; }
      ytextRef.current = null;
      if (outlineTimer) clearTimeout(outlineTimer);
      if (flashTimer.current) { clearTimeout(flashTimer.current); flashTimer.current = null; }
      queueGoto(null);
      document.removeEventListener('visibilitychange', keepSpot);
      undoManager.off('stack-item-popped', onPopped);
      pendingEdits.current = [];
      takesEdits.current = false;
      ytext.unobserve(onYChange);
      ydoc.off('afterTransaction', onYDone);
      provider.off('synced', initialStats);
      provider.off('authenticationFailed', onDenied);
      provider.off('close', onClosed);
      provider.off('authenticated', onAuthed);
      sync.dispose();
      clearInterval(heldTimer);
      providerRef.current = null;
      awareness.off('change', reportUsers);
      awareness.off('change', reportWait);
      if (waitKey) cbRef.current.onAgentWait?.(null);
      // The roster is this file's: a preview, or no open file, has nobody in it.
      onUsers([]);
      if (provider.isSynced) {
        const s = captureSpot(view);
        if (s) fileSpots.set(doc.name, s);
      }
      // yCollab gives each binding an UndoManager of its own that nothing
      // uses; on a doc that outlives the pane it would stay subscribed.
      view.state.facet(ySyncFacet).undoManager.destroy();
      view.destroy();
      parkDoc(doc);
      viewRef.current = null;
      reconfRef.current = null;
      readOnlyRef.current = null;
    };
  }, [projectId, branch]);
  const shownFile = useRef(filePath);
  useLayoutEffect(() => {
    if (shownFile.current === filePath) return;
    shownFile.current = filePath;
    renamedRef.current();
  }, [filePath]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: setAgentSeen.of(agentSeenAt) });
  }, [agentSeenAt]);

  // Placed again only for a new typeset or a changed list: a list that is only a new array
  // (the file list reloaded) would put the marks back on the lines edits have since moved.
  const diagContent = JSON.stringify(diagnostics);
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !syncedRef.current) return;
    const placed = diagPlaced.current;
    if (placed && placed.run === diagnosticsRun && placed.content === diagContent) return;
    diagPlaced.current = { run: diagnosticsRun, content: diagContent };
    view.dispatch({ effects: setDiagnostics.of(diagRef.current.list) });
  }, [diagnosticsRun, diagContent]);
  const hiddenContent = JSON.stringify(hiddenDiagnostics);
  useEffect(() => {
    viewRef.current?.dispatch({ effects: setHiddenDiagnostics.of(diagRef.current.hidden) });
  }, [hiddenContent]);

  useEffect(() => {
    const view = viewRef.current, rc = reconfRef.current;
    if (!view || !rc) return;
    const on = changeMarks && mode === 'source';
    view.dispatch({ effects: rc.diffComp.reconfigure(on ? diffGutter(syncedRef.current ? baselineRef.current : null, manualCommits ? 'commit' : 'checkpoint') : []) });
  }, [changeMarks, mode, manualCommits]);
  // The baseline moves with the branch's checkpoints (commits, with manual
  // commits); `since` keeps an unmoved one from being sent again.
  useEffect(() => {
    if (!changeMarks) return;
    let live = true;
    api.diffBaseline(projectId, branch, filePath, baselineRef.current?.commit).then((r) => {
      if (!live || r.unchanged) return;
      const next: DiffBaseline | null = r.commit && !r.large ? { commit: r.commit, lines: r.content == null ? null : splitLines(r.content) } : null;
      baselineRef.current = next;
      const view = viewRef.current;
      if (view && syncedRef.current) view.dispatch({ effects: setDiffBaseline.of(next) });
    }, () => { /* no marks until the next try */ });
    return () => { live = false; };
  }, [projectId, branch, filePath, baselineVersion, changeMarks, manualCommits]);

  // Mode and spellcheck are presentation-only: swap them at runtime through
  // compartments so the Yjs doc, collab socket, scroll, and cursor survive.
  useEffect(() => {
    const view = viewRef.current, rc = reconfRef.current;
    if (!view || !rc) return;
    view.dispatch({ effects: rc.modeComp.reconfigure(mode === 'visual' ? visualExtensions(rc.deps) : sourceExtensions) });
  }, [mode]);
  useEffect(() => {
    const view = viewRef.current, rc = reconfRef.current;
    if (!view || !rc) return;
    view.dispatch({ effects: rc.spellComp.reconfigure(spellcheckExtension(spellcheck, spellLang, filePath)) });
  }, [spellcheck, spellLang, filePath]);
  // Vim is keybindings only: switching it changes how keys move and edit,
  // never the document, so it swaps in place like the two above.
  useEffect(() => {
    const view = viewRef.current, rc = reconfRef.current;
    if (!view || !rc) return;
    if (!vim) { view.dispatch({ effects: rc.vimComp.reconfigure([]) }); return; }
    let live = true;
    loadVim().then((ext) => {
      if (live && viewRef.current === view && rc.vimComp.get(view.state) !== ext) view.dispatch({ effects: rc.vimComp.reconfigure(ext) });
    }, () => {
      if (live) toastRef.current('Could not load the Vim keybindings — check the connection and turn them on again', 'error');
    });
    return () => { live = false; };
  }, [vim, projectId, branch, filePath]);
  // A name changed while the file is open reaches co-authors' avatars at once.
  useEffect(() => {
    if (identity) providerRef.current?.setAwarenessField('user', { name: identity.name, color: identity.color, colorLight: identity.color + '55', ...(identity.avatar ? { avatar: identity.avatar } : {}) });
  }, [identity?.name, identity?.color, identity?.avatar]);
  // The project's details load again while its pane is open, and the
  // showcase flag in them can have changed.
  useEffect(() => {
    const view = viewRef.current, ro = readOnlyRef.current;
    if (!view || !ro || ro.on === readOnly) return;
    ro.on = readOnly;
    // Typed at another place than the screen shows, everything after would be too.
    if (!readOnly) ro.resync();
    view.dispatch({ effects: ro.comp.reconfigure(readOnly ? readOnlyDoc(ro.ydoc) : []) });
  }, [readOnly]);

  // Size and spacing change line heights without a resize CodeMirror would notice.
  useEffect(() => { viewRef.current?.requestMeasure(); }, [look.fontSize, look.spacing]);

  return (
    <>
      <div
        ref={hostRef}
        className="code-pane"
        data-testid="code-pane"
        data-editor-theme={look.theme?.id}
        data-editor-kind={look.theme?.kind}
        style={{ ...(look.theme ? themeVars(look.theme) : {}), ...sizeVars(look.fontSize, look.spacing) } as CSSProperties}
      />
      <p id={keysHint} hidden data-testid="editor-keys-hint">{vim
        ? 'Until you type or move the caret, Tab moves on. After that Tab indents. Press F6 to move focus out of the editor, to the next pane.'
        : 'Until you type or move the caret, Tab moves on. After that Tab indents; press Escape, then Tab, to move focus out of the editor. F6 moves to the next pane.'}</p>
    </>
  );
});

export default CodePane;
