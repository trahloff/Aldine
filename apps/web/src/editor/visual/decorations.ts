import { EditorState, Range, RangeSetBuilder } from '@codemirror/state';
import { Decoration, DecorationSet, WidgetType } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { RevealRange, headingLineTail, intersectsReveal, itemMarkerEnd, labelsOnlyTail, revealsWithin } from './reveal';
import { MathWidget } from './widgets/math';
import { figureChip, tableChip, citeChip, refChip, resultChip } from './widgets/chips';
import { resultValue } from './context';
import { resultKey } from './resultCommand';
import { TableWidget, tableModel } from './widgets/table';
import { ItemMarkerWidget } from './widgets/listMarker';
import { SymbolWidget } from './widgets/symbol';
import { macrosOf } from './macros';
import {
  ctrlSeq, envKind, envLayout, envName, envSet, isFinalDocEnd, joinableBreak, joinSpan, ownLine, preambleInfo, strictLineAt, theoremNumbers, titleInfo, visualJoin,
  type EnvLayout,
} from './structure';
import { EnvLabelWidget, FrameEdgeWidget, JoinWidget, MarginTagWidget, PreambleWidget, QedWidget, TitleBlockWidget } from './widgets/structure';

/** Copied from codemirror-lang-latex (internal SECTION_RANK, not exported). */
export const SECTION_RANK: Record<string, number> = {
  Book: 1, Part: 1, Chapter: 1,
  Section: 1, SubSection: 2, SubSubSection: 3,
  Paragraph: 4, SubParagraph: 4,
};

const STYLE_CLASS: Record<string, string> = {
  TextBoldCommand: 'cm-vis-b',
  TextItalicCommand: 'cm-vis-i',
  EmphasisCommand: 'cm-vis-i',
  UnderlineCommand: 'cm-vis-u',
  TextSmallCapsCommand: 'cm-vis-sc',
};

const MATH_NODES = ['DollarMath', 'BracketMath', 'ParenMath', 'EquationEnvironment', 'EquationArrayEnvironment'];

/**
 * Every node the walk below decorates, plus the containers whose extent its
 * output depends on (list numbering, verbatim, comments). An edit inside one
 * of these may change decorations anywhere inside it.
 */
export const CONSTRUCT_NODES = new Set([
  'ListEnvironment', 'TableEnvironment', 'BeginEnv', 'EndEnv', 'Item', 'Caption',
  'FigureEnvironment', 'TabularEnvironment', 'Cite', 'Ref', 'SectioningCommand',
  'VerbatimEnvironment', 'Comment', 'UnknownCommand', 'UrlCommand', 'Centering', 'Label', 'Maketitle', 'Title', 'Author', 'Date',
  ...MATH_NODES,
  ...Object.keys(STYLE_CLASS),
]);

const hide = Decoration.replace({});
/** A line Visual hides whole that shows as source only with a caret strictly inside (structure.ts strictLineAt). */
const hideStructLine = Decoration.replace({ block: true, struct: true });
/** Markup on a structure line that stays visible (a frame's title row). */
const hideStruct = Decoration.replace({ struct: true });
/** A frame title's closing markup at its line's end: End and clicks stop before it, as for a heading (index.ts). */
const hideStructCloser = Decoration.replace({ struct: true, headingCloser: true });
const joinDeco = Decoration.replace({ widget: new JoinWidget(false), join: true });
const joinNearDeco = Decoration.replace({ widget: new JoinWidget(true), join: true });
const frameTop = Decoration.replace({ block: true, struct: true, widget: new FrameEdgeWidget('top') });
const frameBottom = Decoration.replace({ block: true, struct: true, widget: new FrameEdgeWidget('bottom') });
/** ∎ drawn after the proof's last word (CSS), so no line break falls between them. */
const qedMark = Decoration.mark({ class: 'cm-vis-qedmark' });
const qedBlock = Decoration.widget({ widget: new QedWidget(true), side: 1 });
/** A line with a margin tag on it: it holds the tag's room where the margin is too narrow. */
const tagLine = Decoration.line({ class: 'cm-vis-hastag' });
const envLines = new Map<string, Decoration>();
function envLine(kind: string, style: string, depth: number): Decoration {
  const k = `${kind}/${style}/${depth}`;
  let d = envLines.get(k);
  if (!d) envLines.set(k, d = Decoration.line({ class: kind === 'frame' ? 'cm-vis-frame' : `cm-vis-env cm-vis-env--${style} cm-vis-env--d${Math.min(depth, 3)}${kind === 'abstract' ? ' cm-vis-env--abstract' : ''}` }));
  return d;
}
const frameHeadLine = Decoration.line({ class: 'cm-vis-frame cm-vis-frame--head' });
const preLine = Decoration.line({ class: 'cm-vis-pre' });
const preLineFirst = Decoration.line({ class: 'cm-vis-pre cm-vis-pre--first' });
const preLineLast = Decoration.line({ class: 'cm-vis-pre cm-vis-pre--last' });
const preLineOnly = Decoration.line({ class: 'cm-vis-pre cm-vis-pre--first cm-vis-pre--last' });
const frameTitleLine = Decoration.line({ class: 'cm-vis-frame--title' });

/** The closing brace of a heading that ends its line: End and clicks past the
 *  heading land before it, inside the heading (the filter in index.ts). */
export const hideHeadingCloser = Decoration.replace({ headingCloser: true });
/** A \begin/\end line of a list, hidden whole so the items keep their own lines. */
const hideLine = Decoration.replace({ block: true });
const styleMarks = Object.fromEntries(
  Object.entries(STYLE_CLASS).map(([k, cls]) => [k, Decoration.mark({ class: cls })]),
) as Record<string, Decoration>;
const headingLines = [1, 2, 3, 4].map((n) => Decoration.line({ class: `cm-vis-h cm-vis-h${n}` }));
/** A revealed heading's `\section{` and `}`: shown small beside a title that keeps its look. */
const headingMarker = Decoration.mark({ class: 'cm-vis-hmark' });
/** A blank line, and one right under a heading. */
const gapLine = Decoration.line({ class: 'cm-vis-gap' });
const tightGapLine = Decoration.line({ class: 'cm-vis-gap cm-vis-gap--tight' });
/** The `~` tying a word to a \ref or \cite after it: it typesets as a space. */
const tieMark = Decoration.mark({ class: 'cm-vis-tie' });
/** A heading sharing its line with body text (\paragraph{Para} text): only the argument is styled. */
const headingRun = Decoration.mark({ class: 'cm-vis-hrun' });
const urlMark = Decoration.mark({ class: 'cm-vis-url' });

/** Escapes that typeset as one character: `\%` → %. `\\` and `\ ` are not among them. */
export const CTRL_SYMBOLS: Record<string, string> = {
  '\\%': '%', '\\&': '&', '\\$': '$', '\\#': '#', '\\_': '_', '\\{': '{', '\\}': '}',
};
/** Control words that typeset as one character, written bare or with an empty `{}`. */
export const CTRL_WORDS: Record<string, string> = {
  '\\ldots': '…', '\\dots': '…', '\\textellipsis': '…',
  '\\textasciitilde': '~', '\\textasciicircum': '^', '\\textbackslash': '\\',
};
const symbolWidgets = new Map<string, Decoration>();
function symbol(text: string): Decoration {
  let d = symbolWidgets.get(text);
  if (!d) symbolWidgets.set(text, d = Decoration.replace({ widget: new SymbolWidget(text) }));
  return d;
}

/** Commands the parser does not know whose argument LaTeX typesets as written, escapes included. */
export const VERBATIM_ARG_CMDS = new Set(['\\path', '\\nolinkurl', '\\Verb', '\\mintinline', '\\detokenize']);

/** Whether `node` (an UnknownCommand) is one of VERBATIM_ARG_CMDS. */
export function verbatimArgCommand(node: SyntaxNode, doc: Doc): boolean {
  const seq = node.getChild('CtrlSeq');
  return !!seq && VERBATIM_ARG_CMDS.has(doc.sliceString(seq.from, seq.to));
}

/** The span of an escape that typesets as one character, and that character; null for anything else. */
export function symbolEscape(node: SyntaxNode, doc: Doc): { from: number; to: number; text: string } | null {
  const sym = node.getChild('CtrlSym');
  if (sym) {
    const text = CTRL_SYMBOLS[doc.sliceString(sym.from, sym.to)];
    return text ? { from: sym.from, to: sym.to, text } : null;
  }
  const seq = node.getChild('CtrlSeq');
  const text = seq && CTRL_WORDS[doc.sliceString(seq.from, seq.to)];
  if (!seq || !text) return null;
  const arg = node.getChild('TextArgument');
  if (!arg) return { from: seq.from, to: seq.to, text };
  // only an empty {} belongs to the escape; an argument with text is something else
  if (arg.from !== seq.to || doc.sliceString(arg.from, arg.to) !== '{}') return null;
  return { from: seq.from, to: arg.to, text };
}

export { headingLineTail, labelsOnlyTail };

/** A formula's source with each `\result{key}` as KaTeX should draw it: the value, or ??key. Only what is drawn changes, never the document. */
export function withResultValues(source: string): string {
  if (!source.includes('\\result')) return source;
  return source.replace(/\\result(?:value)?(?![A-Za-z@])\s*\{([^{}\\]*)\}/g, (whole, key: string) => {
    const r = resultValue(key);
    if (r.state === 'value') return `{${r.value.replace(/\\ensuremath(?![A-Za-z])/g, '')}}`;
    if (r.state === 'missing') return `\\textbf{??}\\texttt{${key.replace(/\s+/g, '').replace(/_/g, '\\_')}}`;
    return whole;
  });
}

export interface WalkEmit {
  /** Decoration.replace/widget material + atomic ranges (full-doc StateField). */
  atomic(from: number, to: number, deco: Decoration): void;
  /** Styling marks / line classes (viewport ViewPlugin). */
  mark(from: number, to: number, deco: Decoration): void;
  /** Which of the two the caller keeps, so the other's costly parts are skipped. */
  only?: 'atomic' | 'marks';
}

/** Whether `n` is a construct whose decorations depend on all of it (an edit inside re-walks it whole). */
export function isConstruct(n: SyntaxNode, doc: Doc, state: EditorState): boolean {
  if (CONSTRUCT_NODES.has(n.name)) return true;
  return n.name === 'Environment' && envKind(envSet(state), envName(n, doc)) !== null;
}

const OWN_LABEL = /^\s*\\label\s*\{[^{}]*\}\s*$/;

/**
 * Grows [a,b] by what structure decorations make depend on each other: the
 * preamble row is one unit, a \label alone on its line joins the line above,
 * and a joined line break depends on both its lines.
 */
export function structGrow(state: EditorState, a: number, b: number, grow: (x: number, y: number) => void): void {
  const doc = state.doc;
  const pre = preambleInfo(state);
  if (pre && a <= pre.to) grow(0, pre.to);
  if (b < doc.length && doc.sliceString(b, b + 1) === '\n') {
    const next = doc.lineAt(b + 1);
    if (OWN_LABEL.test(next.text)) grow(b, next.to);
    else if (state.facet(visualJoin)) grow(b, b + 1);
  }
  if (a > 0 && state.facet(visualJoin) && doc.sliceString(a - 1, a) === '\n') grow(a - 1, a);
}

/** The \label key inside `node` (a Label), or null when it is not closed. */
function labelKey(node: SyntaxNode, doc: Doc): string | null {
  const arg = node.getChild('LabelArgument')?.getChild('ShortTextArgument');
  const open = arg?.getChild('OpenBrace');
  const close = arg?.getChild('CloseBrace');
  if (!arg || !open || !close || close.to !== node.to) return null;
  return doc.sliceString(open.to, close.from).trim();
}

function inside(node: SyntaxNode, name: string): boolean {
  for (let p = node.parent; p; p = p.parent) if (p.name === name) return true;
  return false;
}

/** The run-in label a theorem, proof or abstract starts with. */
function envLabel(state: EditorState, lay: EnvLayout): Decoration {
  const k = lay.kind;
  let head = k.label;
  if (k.kind === 'theorem' && k.counter) head += ` ${theoremNumbers(state).get(lay.begin.from) ?? ''}`.trimEnd();
  if (k.kind === 'proof' && lay.note) head = lay.note;
  const note = k.kind === 'theorem' ? lay.note : '';
  return Decoration.widget({ widget: new EnvLabelWidget(k.kind, head, note, lay.label), side: -1 });
}

type Doc = { sliceString(from: number, to: number): string };

/**
 * Extract renderable math from a math node, or null if `name` isn't math or
 * the construct is incomplete. Equation-array content is wrapped in `aligned`
 * so KaTeX can typeset the `&`/`\\` alignment. `innerFrom`/`innerTo` bound
 * the formula exactly as written, which is what the formula editor edits.
 */
export function mathParts(name: string, node: SyntaxNode, doc: Doc): { source: string; display: boolean; innerFrom: number; innerTo: number } | null {
  const slice = (a: number, b: number) => doc.sliceString(a, b).trim();
  if (name === 'DollarMath') {
    if (node.getChildren('Dollar').length < 2) return null;
    const inline = node.getChild('InlineMath');
    // $$…$$ nests: DollarMath[$, DisplayMath[$, Math, $], $]
    const display = node.getChild('DisplayMath');
    const inner = inline ?? (display && display.getChildren('Dollar').length === 2 ? display.getChild('Math') : null);
    if (!inner) return null;
    return { source: slice(inner.from, inner.to), display: !inline, innerFrom: inner.from, innerTo: inner.to };
  }
  if (name === 'BracketMath' || name === 'ParenMath') {
    const open = node.getChild(name === 'BracketMath' ? 'OpenBracketMath' : 'OpenParenMath');
    const close = node.getChild(name === 'BracketMath' ? 'CloseBracketMath' : 'CloseParenMath');
    if (!open || !close) return null;
    return { source: slice(open.to, close.from), display: name === 'BracketMath', innerFrom: open.to, innerTo: close.from };
  }
  if (name === 'EquationEnvironment' || name === 'EquationArrayEnvironment') {
    const begin = node.getChild('BeginEnv');
    const end = node.getChild('EndEnv');
    if (!begin || !end || end.to !== node.to) return null;
    const body = slice(begin.to, end.from);
    return {
      source: name === 'EquationArrayEnvironment' ? `\\begin{aligned}${body}\\end{aligned}` : body,
      display: true,
      innerFrom: begin.to,
      innerTo: end.from,
    };
  }
  return null;
}

/**
 * The argument interior of a `\cmd{...}` wrapper: returns the hide ranges for
 * `\cmd{` and `}` plus the interior span — or null when the construct is
 * incomplete (unclosed brace ⇒ leave as raw source).
 */
function wrapperParts(node: SyntaxNode, argName: string) {
  const arg = node.getChild(argName);
  const open = arg?.getChild('OpenBrace');
  const close = arg?.getChild('CloseBrace');
  if (!arg || !open || !close || close.to !== node.to) return null;
  return { openEnd: open.to, closeFrom: close.from, closeTo: close.to };
}

/** Past this many characters a caption is cut, with an ellipsis. */
const CAPTION_MAX = 240;

/** First braced-argument interior text of a node (e.g. a caption), trimmed. */
function argText(node: SyntaxNode, doc: Doc): string {
  const arg = node.getChild('TextArgument') ?? node.getChild('ShortTextArgument');
  const open = arg?.getChild('OpenBrace');
  const close = arg?.getChild('CloseBrace');
  if (!arg || !open || !close) return '';
  const text = doc.sliceString(open.to, close.from).trim().replace(/\s+/g, ' ');
  return text.length > CAPTION_MAX ? `${text.slice(0, CAPTION_MAX - 1).trimEnd()}…` : text;
}

function findDescendant(node: SyntaxNode, name: string): SyntaxNode | null {
  const c = node.cursor();
  do {
    if (c.name === name) return c.node;
  } while (c.next() && c.from < node.to);
  return null;
}

/** First `name` descendant that belongs to `node` itself, not to a nested `skip` (a subfigure's caption). */
function ownDescendant(node: SyntaxNode, name: string, skip: string): SyntaxNode | null {
  for (let c = node.firstChild; c; c = c.nextSibling) {
    if (c.name === name) return c;
    if (c.name === skip) continue;
    const hit = ownDescendant(c, name, skip);
    if (hit) return hit;
  }
  return null;
}

/**
 * Where a click on the chip drawn for the construct at `at` puts the caret:
 * at the end of a citation's or reference's keys or a result's key, of a figure's caption (the
 * one its chip shows), after a table's \begin line. Never inside a command
 * name, where the first key typed would break it; `at` itself otherwise.
 */
export function chipCaret(state: EditorState, at: number): number {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(at, 1); n && n.from === at; n = n.parent) {
    if (n.name === 'Cite' || n.name === 'Ref') {
      const arg = n.getChild(n.name === 'Cite' ? 'BibKeyArgument' : 'RefArgument');
      const close = (arg?.getChild('ShortTextArgument') ?? arg)?.getChild('CloseBrace');
      return close ? close.from : at;
    }
    if (n.name === 'FigureEnvironment') {
      const caption = ownDescendant(n, 'Caption', 'FigureEnvironment') ?? findDescendant(n, 'Caption');
      const close = caption?.getChild('TextArgument')?.getChild('CloseBrace');
      return close ? close.from : n.getChild('BeginEnv')?.to ?? at;
    }
    if (n.name === 'TabularEnvironment') return n.getChild('BeginEnv')?.to ?? at;
    if (resultKey(n, state.doc) !== null) return n.getChild('TextArgument')?.getChild('CloseBrace')?.from ?? at;
  }
  return at;
}

const itemLine = Decoration.line({ class: 'cm-vis-li' });
const captionMark = Decoration.mark({ class: 'cm-vis-cap' });

/**
 * Single tree walk over [from,to] emitting visual decorations. Whitelist-only:
 * anything not positively matched (unknown commands, ⚠ errors, unclosed
 * constructs) stays raw source. Verbatim subtrees are never entered. Nodes
 * intersecting a reveal range show their source, a closed unit (reveal.ts)
 * only when one lies within it; headings and text styles keep their marks
 * there. Closed units' widgets are marked `closed`, item markers `itemMarker`.
 */
export function walk(state: EditorState, reveals: readonly RevealRange[], from: number, to: number, emit: WalkEmit): void {
  const doc = state.doc;
  const macros = macrosOf(state);
  const tree = syntaxTree(state);
  const marks = emit.only !== 'atomic';
  const envs = envSet(state);
  // enumerate counters per list nesting depth
  const listStack: Array<{ name: string; counter: number }> = [];
  // structure environments open around the node, for their rule's depth
  const envStack: Array<{ from: number; frame: boolean }> = [];
  /** \begin/\end nodes of structure environments, drawn by their environment. */
  const structEdges = new Set<number>();
  /** Labels before this are on a line drawn otherwise (a heading's, a theorem's \begin). */
  let skipLabelsUntil = -1;
  const pre = preambleInfo(state);
  let start = from;
  let skipTo = -1;
  if (pre && !reveals.some((r) => r.from === 0 && r.to === pre.to)) {
    skipTo = pre.to;
    if (from <= pre.to) emit.atomic(0, pre.to, Decoration.replace({ block: true, widget: new PreambleWidget(pre.summary, false), struct: true, preamble: true, closed: true }));
    start = Math.max(from, pre.to + 1);
  } else if (pre && from === 0) {
    // open, the row stays above the source as its disclosure
    emit.atomic(0, 0, Decoration.widget({ block: true, side: -1, widget: new PreambleWidget(pre.summary, true), point: true }));
  }
  if (pre && skipTo < 0 && marks && from <= pre.to) {
    // the open preamble is code: a mono well
    for (let pos = Math.max(0, doc.lineAt(Math.min(from, pre.to)).from); pos <= Math.min(pre.to, to);) {
      const line = doc.lineAt(pos);
      emit.mark(line.from, line.from, line.from === 0 ? (line.to >= pre.to ? preLineOnly : preLineFirst) : line.to >= pre.to ? preLineLast : preLine);
      pos = line.to + 1;
    }
  }
  const lineRevealed = (line: { from: number; to: number }) => intersectsReveal(reveals, line.from, line.to);
  if (start <= to && start <= doc.length) tree.iterate({
    from: start,
    to,
    leave(n) {
      if (n.name === 'ListEnvironment' || n.name === 'TableEnvironment') listStack.pop();
      if (n.name === 'Environment' && envStack[envStack.length - 1]?.from === n.from) envStack.pop();
    },
    enter(n) {
      // a construct that starts in the collapsed preamble is drawn by it (a \section there spans the body)
      if (n.from <= skipTo) return;
      if (n.name === 'VerbatimEnvironment') return false;
      if (n.name === 'Comment') return false;

      if (n.name === 'Environment') {
        const lay = envLayout(n.node, state, envs);
        if (!lay) return;
        structEdges.add(lay.begin.from);
        structEdges.add(lay.end.from);
        const frame = lay.kind.kind === 'frame';
        envStack.push({ from: n.from, frame });
        const beginShown = lineRevealed(lay.beginLine);
        const endShown = lineRevealed(lay.endLine);
        if (!frame) skipLabelsUntil = Math.max(skipLabelsUntil, lay.beginLine.to);
        // the \begin line
        if (frame && lay.frameTitle) {
          const t = lay.frameTitle;
          if (!beginShown) {
            emit.atomic(lay.beginLine.from, t.openEnd, hideStruct);
            emit.atomic(t.closeFrom, lay.beginLine.to, hideStructCloser);
          } else {
            emit.mark(lay.begin.from, t.openEnd, headingMarker);
            emit.mark(t.closeFrom, lay.begin.to, headingMarker);
          }
          emit.mark(lay.beginLine.from, lay.beginLine.from, frameHeadLine);
        } else if (!beginShown) {
          emit.atomic(lay.beginLine.from, lay.beginLine.to, frame ? frameTop : hideStructLine);
        } else if (frame) emit.mark(lay.beginLine.from, lay.beginLine.from, envLine('frame', '', 0));
        if (!endShown) emit.atomic(lay.endLine.from, lay.endLine.to, frame ? frameBottom : hideStructLine);
        else if (frame) emit.mark(lay.endLine.from, lay.endLine.from, envLine('frame', '', 0));
        if (marks) {
          const first = lay.beginLine.to + 1;
          const last = lay.endLine.from - 1;
          const deco = envLine(lay.kind.kind, lay.kind.style, envStack.filter((e) => !e.frame).length);
          for (let pos = Math.max(first, doc.lineAt(Math.max(from, first)).from); pos <= Math.min(last, to);) {
            const line = doc.lineAt(pos);
            emit.mark(line.from, line.from, deco);
            pos = line.to + 1;
          }
          if (!frame && !beginShown && first >= from && first <= to) {
            emit.mark(first, first, envLabel(state, lay));
            if (lay.label) emit.mark(first, first, tagLine);
          }
          if (lay.kind.kind === 'proof' && !endShown) {
            // the mark goes after the last text, past a list's or another environment's hidden \end
            const DISPLAY = /(?:\\\]|\$\$|\\end\s*\{(?:equation|align|gather|multline|eqnarray|displaymath)\*?\})\s*$/;
            let line = doc.lineAt(last);
            // past an own-line \label and a list's hidden \end; a display formula's \end is where it stops
            for (let k = 0; k < 12 && line.from > first && !DISPLAY.test(line.text)
              && (!line.text.trim() || OWN_LABEL.test(line.text) || /^\s*\\(?:end|begin)\s*\{[^}]*\}\s*$/.test(line.text)); k++) line = doc.lineAt(line.from - 1);
            const afterMath = DISPLAY.test(line.text);
            if (line.to >= from && line.to <= to && line.text.trim()) {
              if (afterMath) emit.mark(line.to, line.to, qedBlock);
              else emit.mark(line.from + /\S+\s*$/.exec(line.text)!.index, line.to, qedMark);
            }
          }
        }
        return;
      }
      if ((n.name === 'BeginEnv' || n.name === 'EndEnv') && structEdges.has(n.from)) return;
      if (n.name === 'BeginEnv' && n.node.parent?.name === 'DocumentEnvironment') return;
      if (n.name === 'EndEnv' && n.node.parent?.name === 'DocumentEnvironment') {
        const line = ownLine(doc, n.from, n.to);
        if (line && !lineRevealed(line) && isFinalDocEnd(doc, n)) emit.atomic(line.from, line.to, hideStructLine);
        return;
      }

      if (n.name === 'Maketitle' || (n.name === 'UnknownCommand' && ctrlSeq(n.node, doc) === '\\titlepage')) {
        const info = titleInfo(doc);
        const line = ownLine(doc, n.from, n.to);
        if (!info || !line) return n.name === 'Maketitle' ? false : undefined;
        if (!lineRevealed(line)) {
          const inFrame = envStack.some((e) => e.frame);
          emit.atomic(line.from, line.to, Decoration.replace({ block: true, struct: true, widget: new TitleBlockWidget(info.title, info.author, info.date, inFrame) }));
        }
        return false;
      }
      if ((n.name === 'Title' || n.name === 'Author' || n.name === 'Date') && strictLineAt(state, tree, doc.lineAt(n.from))) {
        const line = doc.lineAt(n.from);
        if (!lineRevealed(line)) {
          emit.atomic(line.from, line.to, hideStructLine);
          return false;
        }
      }

      if (n.name === 'Label') {
        if (n.from < skipLabelsUntil || revealsWithin(reveals, n.from, n.to) || inside(n.node, 'FigureEnvironment')) return false;
        const key = labelKey(n.node, doc);
        if (key === null) return false;
        const line = doc.lineAt(n.from);
        // labels one after another on a line are one tag group
        const keys = [key];
        let end = n.to;
        for (let m = /^\s*\\label\s*\{([^{}]*)\}/.exec(doc.sliceString(end, line.to)); m; m = /^\s*\\label\s*\{([^{}]*)\}/.exec(doc.sliceString(end, line.to))) {
          if (revealsWithin(reveals, end, end + m[0].length)) break;
          keys.push(m[1].trim());
          end += m[0].length;
        }
        skipLabelsUntil = Math.max(skipLabelsUntil, end);
        const prev = line.number > 1 ? doc.line(line.number - 1) : null;
        // a label between two spaces takes the one after it, shown only where the tag runs inline (no double space beside a tag in the margin)
        const spaced = doc.sliceString(n.from - 1, n.from) === ' ' && doc.sliceString(end, end + 1) === ' ';
        const tag = { widget: new MarginTagWidget(keys.join('\u0000'), spaced), closed: true, struct: true, tag: true };
        if (prev && OWN_LABEL.test(line.text) && prev.text.trim() && !OWN_LABEL.test(prev.text)
          && !/^\s*\\(?:begin|end|centering|maketitle|titlepage)(?![A-Za-z])/.test(prev.text) && !(pre && prev.to <= pre.to)) {
          emit.atomic(prev.to, line.to, Decoration.replace({ ...tag, joined: true }));
          emit.mark(prev.from, prev.from, tagLine);
        } else {
          emit.atomic(n.from, spaced ? end + 1 : end, Decoration.replace(tag));
          emit.mark(line.from, line.from, tagLine);
        }
        return false;
      }

      if (n.name === 'UnknownCommand' && ctrlSeq(n.node, doc) === '\\frametitle' && inside(n.node, 'Environment')) {
        const parts = wrapperParts(n.node, 'TextArgument');
        const line = parts && ownLine(doc, n.from, n.to);
        if (!parts || !line || parts.openEnd >= parts.closeFrom) return;
        if (!intersectsReveal(reveals, n.from, n.to)) {
          emit.atomic(line.from, parts.openEnd, hideStruct);
          emit.atomic(parts.closeFrom, line.to, hideStructCloser);
        } else {
          emit.mark(n.from, parts.openEnd, headingMarker);
          emit.mark(parts.closeFrom, parts.closeTo, headingMarker);
        }
        emit.mark(line.from, line.from, frameTitleLine);
        return;
      }

      if (n.name === 'ListEnvironment' || n.name === 'TableEnvironment') {
        const envName = findDescendant(n.node, n.name === 'ListEnvironment' ? 'ListEnvName' : 'TableEnvName');
        listStack.push({ name: envName ? doc.sliceString(envName.from, envName.to) : 'itemize', counter: 0 });
        return; // walk into items / tabular / caption
      }
      if (n.name === 'BeginEnv' || n.name === 'EndEnv') {
        const inList = listStack.length > 0;
        if (!inList || intersectsReveal(reveals, n.from, n.to)) return;
        const line = doc.lineAt(n.from);
        if (n.to <= line.to && !doc.sliceString(line.from, n.from).trim() && !doc.sliceString(n.to, line.to).trim()) {
          emit.atomic(line.from, line.to, hideLine);
          return;
        }
        // \begin{...}/\end{...} sharing its line with content: hide it with one
        // adjacent newline so the list still reads as a block
        let hideFrom = n.from;
        let hideTo = n.to;
        if (n.name === 'BeginEnv' && hideTo < doc.length && doc.sliceString(hideTo, hideTo + 1) === '\n') hideTo += 1;
        else if (n.name === 'EndEnv' && hideFrom > 0 && doc.sliceString(hideFrom - 1, hideFrom) === '\n') hideFrom -= 1;
        emit.atomic(hideFrom, hideTo, hide);
        return;
      }
      if (n.name === 'Item') {
        const top = listStack[listStack.length - 1];
        const tok = n.node.getChild('ItemCtrlSeq');
        if (!top || !tok || !['itemize', 'enumerate', 'description'].includes(top.name)) return;
        if (intersectsReveal(reveals, tok.from, tok.to)) return;
        const markerTo = itemMarkerEnd(doc, tok);
        const marker = top.name === 'enumerate' ? `${++top.counter}. ` : top.name === 'description' ? '– ' : '•  ';
        emit.atomic(tok.from, markerTo, Decoration.replace({ widget: new ItemMarkerWidget(marker), itemMarker: true }));
        emit.mark(doc.lineAt(tok.from).from, doc.lineAt(tok.from).from, itemLine);
        return;
      }

      if (n.name === 'Caption') {
        if (intersectsReveal(reveals, n.from, n.to)) return;
        const parts = wrapperParts(n.node, 'TextArgument');
        if (!parts) return;
        emit.atomic(n.from, parts.openEnd, hide);
        emit.atomic(parts.closeFrom, parts.closeTo, hide);
        if (parts.openEnd < parts.closeFrom) emit.mark(parts.openEnd, parts.closeFrom, captionMark);
        return;
      }

      if (n.name === 'FigureEnvironment') {
        if (revealsWithin(reveals, n.from, n.to)) return; // revealed: show raw source
        const end = n.node.getChild('EndEnv');
        if (!end || end.to !== n.to) return; // incomplete env stays raw
        const caption = ownDescendant(n.node, 'Caption', 'FigureEnvironment') ?? findDescendant(n.node, 'Caption');
        const label = caption ? argText(caption, doc) : '';
        let image: string | null = null;
        const ig = findDescendant(n.node, 'IncludeGraphics');
        const igArg = ig && (findDescendant(ig, 'FilePathArgument') ?? findDescendant(ig, 'BareFilePathArgument'));
        if (igArg) {
          const open = igArg.getChild('OpenBrace');
          const close = igArg.getChild('CloseBrace');
          image = open && close ? doc.sliceString(open.to, close.from).trim() : doc.sliceString(igArg.from, igArg.to).trim();
        }
        const kind = image ? 'graphic' : /\\begin\s*\{tikzpicture\}/.test(doc.sliceString(n.from, n.to)) ? 'tikz' : 'other';
        emit.atomic(n.from, n.to, Decoration.replace({ widget: figureChip(label, image, kind), closed: true }));
        return false;
      }

      if (n.name === 'TabularEnvironment') {
        if (revealsWithin(reveals, n.from, n.to)) return; // revealed: show raw source
        const begin = n.node.getChild('BeginEnv');
        const end = n.node.getChild('EndEnv');
        if (!begin || !end || end.to !== n.to) return;
        const model = tableModel(doc, n.node);
        const source = doc.sliceString(n.from, n.to);
        emit.atomic(n.from, n.to, Decoration.replace({ widget: model ? new TableWidget(model, source, macros) : tableChip(''), closed: true }));
        return false;
      }

      if (n.name === 'Cite' || n.name === 'Ref') {
        if (revealsWithin(reveals, n.from, n.to)) return;
        const argName = n.name === 'Cite' ? 'BibKeyArgument' : 'RefArgument';
        const arg = n.node.getChild(argName);
        const inner = arg?.getChild('ShortTextArgument') ?? arg;
        const open = inner?.getChild('OpenBrace');
        const close = inner?.getChild('CloseBrace');
        if (!inner || !open || !close || close.to !== n.to) return;
        const keys = doc.sliceString(open.to, close.from).trim();
        if (n.from > 0 && doc.sliceString(n.from - 1, n.from) === '~' && doc.sliceString(n.from - 2, n.from - 1) !== '\\') emit.mark(n.from - 1, n.from, tieMark);
        if (n.name === 'Cite') {
          const notes = n.node.getChildren('OptionalArgument').map((o) => doc.sliceString(o.from + 1, o.to - 1));
          emit.atomic(n.from, n.to, Decoration.replace({ widget: citeChip(keys, notes), closed: true }));
        } else {
          emit.atomic(n.from, n.to, Decoration.replace({ widget: refChip(keys), closed: true }));
        }
        return false;
      }

      const rank = SECTION_RANK[n.name];
      if (rank) {
        const cmd = n.node.getChild('SectioningCommand');
        if (!cmd) return;
        const parts = wrapperParts(cmd, 'SectioningArgument');
        if (!parts || parts.closeTo !== cmd.to) return;
        const line = doc.lineAt(cmd.from);
        const rest = doc.sliceString(parts.closeTo, line.to);
        const ownLine = !doc.sliceString(line.from, cmd.from).trim() && headingLineTail(rest);
        const withLabels = ownLine && labelsOnlyTail(rest);
        const tail = withLabels ? line.to : parts.closeTo;
        if (ownLine) skipLabelsUntil = Math.max(skipLabelsUntil, line.to);
        if (!intersectsReveal(reveals, cmd.from, cmd.to)) {
          emit.atomic(cmd.from, parts.openEnd, hide);
          emit.atomic(parts.closeFrom, tail, withLabels ? hideHeadingCloser : hide);
          // its \label shows as a tag, like any other
          const keys = withLabels ? [...rest.matchAll(/\\label\s*\{([^{}]*)\}/g)].map((m) => m[1].trim()) : [];
          if (keys.length && marks) {
            emit.mark(parts.closeFrom, parts.closeFrom, Decoration.widget({ widget: new MarginTagWidget(keys.join('\u0000')), side: -1 }));
            emit.mark(line.from, line.from, tagLine);
          }
        } else {
          // revealed, the title keeps the heading's look and the markup shows small beside it
          emit.mark(cmd.from, parts.openEnd, headingMarker);
          emit.mark(parts.closeFrom, tail, headingMarker);
        }
        if (ownLine) {
          emit.mark(line.from, line.from, headingLines[rank - 1]);
          if (line.number < doc.lines) {
            const next = doc.line(line.number + 1);
            if (!next.text.trim()) emit.mark(next.from, next.from, tightGapLine);
          }
        }
        else if (parts.openEnd < parts.closeFrom) emit.mark(parts.openEnd, parts.closeFrom, headingRun);
        return; // children of the heading argument render as plain heading text
      }

      const math = mathParts(n.name, n.node, doc);
      if (math) {
        if (revealsWithin(reveals, n.from, n.to)) return false;
        const widget = new MathWidget(withResultValues(math.source), math.display, doc.sliceString(n.from, n.to), math.innerFrom - n.from, math.innerTo - n.from, macros);
        emit.atomic(n.from, n.to, Decoration.replace({ widget, closed: true }));
        return false; // math interior is the widget's business
      }

      if (n.name === 'UnknownCommand') {
        if (verbatimArgCommand(n.node, doc)) return false;
        const key = resultKey(n.node, doc);
        if (key !== null) {
          if (!revealsWithin(reveals, n.from, n.to)) emit.atomic(n.from, n.to, Decoration.replace({ widget: resultChip(key), closed: true }));
          return false;
        }
        const esc = symbolEscape(n.node, doc);
        if (!esc) return; // an unknown macro's arguments may hold constructs of their own
        if (!intersectsReveal(reveals, esc.from, esc.to)) emit.atomic(esc.from, esc.to, symbol(esc.text));
        return false;
      }

      if (n.name === 'UrlCommand') {
        if (intersectsReveal(reveals, n.from, n.to)) return false;
        const arg = n.node.getChild('UrlArgument');
        const open = arg?.getChild('OpenBrace');
        const close = arg?.getChild('CloseBrace');
        if (!arg || !open || !close || close.to !== n.to || open.to >= close.from) return false;
        emit.atomic(n.from, open.to, hide);
        emit.atomic(close.from, close.to, hide);
        emit.mark(open.to, close.from, urlMark);
        return false;
      }

      if (n.name === 'Centering') {
        if (intersectsReveal(reveals, n.from, n.to)) return false;
        const line = doc.lineAt(n.from);
        if (!doc.sliceString(line.from, n.from).trim() && !doc.sliceString(n.to, line.to).trim()) {
          emit.atomic(line.from, line.to, hideLine);
        } else {
          let to = n.to;
          while (to < line.to && /[ \t]/.test(doc.sliceString(to, to + 1))) to++;
          emit.atomic(n.from, to, hide);
        }
        return false;
      }

      const styleMark = styleMarks[n.name];
      if (styleMark) {
        const parts = wrapperParts(n.node, 'TextArgument');
        if (!parts) return;
        // revealed, the markup shows around text that keeps its style
        if (!intersectsReveal(reveals, n.from, n.to)) {
          emit.atomic(n.from, parts.openEnd, hide);
          emit.atomic(parts.closeFrom, parts.closeTo, hide);
        }
        if (parts.openEnd < parts.closeFrom) emit.mark(parts.openEnd, parts.closeFrom, styleMark);
        return; // interior may nest further styles; walk continues into it
      }
    },
  });
  if (emit.only !== 'marks' && state.facet(visualJoin)) {
    // the breaks at either end of the caret's own source line show their return mark
    const sel = state.selection.main;
    const caretLine = sel.empty ? doc.lineAt(sel.head) : null;
    for (let line = doc.lineAt(Math.max(0, from - 1)); ; line = doc.line(line.number + 1)) {
      if (line.to + 1 > from && line.to < to && joinableBreak(state, line.to)) {
        const span = joinSpan(doc, line.to);
        const near = !!caretLine && (line.number === caretLine.number || line.number + 1 === caretLine.number);
        emit.atomic(span.from, span.to, near ? joinNearDeco : joinDeco);
      }
      if (line.to >= to || line.number >= doc.lines) break;
    }
  }
}

/** Atomic (replace) decorations for [from,to] as ranges, unsorted. */
export function atomicRangesIn(state: EditorState, reveals: readonly RevealRange[], from: number, to: number): Range<Decoration>[] {
  const ranges: Range<Decoration>[] = [];
  walk(state, reveals, from, to, {
    atomic: (a, b, deco) => { if (a < b || (a === b && deco.spec.point)) ranges.push(deco.range(a, b)); },
    mark: () => {},
    only: 'atomic',
  });
  return ranges;
}

/** Whether `node` lies in verbatim text, where a blank line is text as written. */
function inVerbatim(node: SyntaxNode | null): boolean {
  for (let n = node; n; n = n.parent) if (n.name === 'VerbatimEnvironment') return true;
  return false;
}

/** Full-document atomic set (replace decorations). */
export function buildAtomic(state: EditorState, reveals: readonly RevealRange[]): DecorationSet {
  return Decoration.set(atomicRangesIn(state, reveals, 0, state.doc.length), true);
}

/** Viewport mark/line set for the given visible ranges. */
export function buildMarks(state: EditorState, reveals: readonly RevealRange[], visible: readonly { from: number; to: number }[]): DecorationSet {
  const ranges: Array<{ from: number; to: number; deco: Decoration }> = [];
  for (const v of visible) {
    walk(state, reveals, v.from, v.to, {
      atomic: () => {},
      mark: (from, to, deco) => ranges.push({ from, to, deco }),
      only: 'marks',
    });
  }
  const tree = syntaxTree(state);
  const headingGaps = new Set(ranges.filter((r) => r.deco === tightGapLine).map((r) => r.from));
  for (const v of visible) {
    for (let pos = v.from; pos <= v.to;) {
      const line = state.doc.lineAt(pos);
      pos = line.to + 1;
      if (line.text.trim() || headingGaps.has(line.from) || inVerbatim(tree.resolveInner(line.from, 1))) continue;
      ranges.push({ from: line.from, to: line.from, deco: gapLine });
    }
  }
  // line decorations are zero-length at line start and must precede marks there
  ranges.sort((a, b) => a.from - b.from || a.deco.startSide - b.deco.startSide || a.to - b.to);
  const b = new RangeSetBuilder<Decoration>();
  let here: Array<{ from: number; to: number; deco: Decoration }> = [];
  for (const r of ranges) {
    if (here.length && here[0].from !== r.from) here = [];
    // dedupe overlapping viewport chunks
    if (here.some((p) => p.to === r.to && (p.deco === r.deco || p.deco.eq(r.deco)))) continue;
    b.add(r.from, r.to, r.deco);
    here.push(r);
  }
  return b.finish();
}

export { WidgetType };
