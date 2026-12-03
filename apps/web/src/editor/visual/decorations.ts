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
  'VerbatimEnvironment', 'Comment', 'UnknownCommand', 'UrlCommand', 'Centering',
  ...MATH_NODES,
  ...Object.keys(STYLE_CLASS),
]);

const hide = Decoration.replace({});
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
  // enumerate counters per list nesting depth
  const listStack: Array<{ name: string; counter: number }> = [];
  syntaxTree(state).iterate({
    from,
    to,
    leave(n) {
      if (n.name === 'ListEnvironment' || n.name === 'TableEnvironment') listStack.pop();
    },
    enter(n) {
      if (n.name === 'VerbatimEnvironment') return false;
      if (n.name === 'Comment') return false;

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
        if (!intersectsReveal(reveals, cmd.from, cmd.to)) {
          emit.atomic(cmd.from, parts.openEnd, hide);
          emit.atomic(parts.closeFrom, tail, withLabels ? hideHeadingCloser : hide);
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
}

/** Atomic (replace) decorations for [from,to] as ranges, unsorted. */
export function atomicRangesIn(state: EditorState, reveals: readonly RevealRange[], from: number, to: number): Range<Decoration>[] {
  const ranges: Range<Decoration>[] = [];
  walk(state, reveals, from, to, {
    atomic: (a, b, deco) => { if (a < b) ranges.push(deco.range(a, b)); },
    mark: () => {},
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
  ranges.sort((a, b) => a.from - b.from || a.to - b.to);
  const b = new RangeSetBuilder<Decoration>();
  let prev: { from: number; to: number } | null = null;
  for (const r of ranges) {
    if (prev && prev.from === r.from && prev.to === r.to) continue; // dedupe overlapping viewport chunks
    b.add(r.from, r.to, r.deco);
    prev = r;
  }
  return b.finish();
}

export { WidgetType };
