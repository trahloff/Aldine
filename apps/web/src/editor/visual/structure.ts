import { Facet } from '@codemirror/state';
import type { EditorState, Text } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode, Tree } from '@lezer/common';
import { loadedPackages, stripComments } from './preamble';
import { rootPreambleText } from './context';

/**
 * The document's structure as Visual draws it: the preamble row, the title
 * block, theorem-like environments, abstracts, proofs and Beamer frames.
 * Everything here reads the source; nothing writes it.
 */

type Doc = { sliceString(from: number, to: number): string; lineAt(pos: number): { from: number; to: number; number: number; text: string } };

/** Whether Visual joins hard-wrapped prose lines into paragraphs (aldine.experimental.visualJoin). */
export const visualJoin = Facet.define<boolean, boolean>({ combine: (v) => v.some(Boolean) });

export const JOIN_FLAG = 'aldine.experimental.visualJoin';

/** A line holding only `[from,to]` (and, with `labels`, \label{…}s after it). */
export function ownLine(doc: Doc, from: number, to: number, labels = false): { from: number; to: number } | null {
  const line = doc.lineAt(from);
  if (to > line.to || doc.sliceString(line.from, from).trim()) return null;
  const rest = doc.sliceString(to, line.to);
  if (labels ? !/^(?:\s*\\label\s*\{[^{}]*\})*\s*$/.test(rest) : rest.trim()) return null;
  return { from: line.from, to: line.to };
}

// ---------------------------------------------------------------- preamble

export interface PreambleInfo {
  /** The end of the \begin{document} line: the row stands for [0, to]. */
  to: number;
  /** Where the \begin{document} line starts. */
  beginLine: number;
  summary: string;
}

let preambleCache = new WeakMap<Tree, { doc: Text; value: PreambleInfo | null }>();

function documentBegin(tree: Tree): SyntaxNode | null {
  let found: SyntaxNode | null = null;
  tree.iterate({
    enter(n) {
      if (found) return false;
      if (n.name === 'DocumentEnvironment') {
        found = n.node.getChild('BeginEnv');
        return false;
      }
      if (n.name === 'Comment' || n.name === 'VerbatimEnvironment') return false;
    },
  });
  return found;
}

/** The preamble Visual collapses into one row: only where \begin{document} has a line of its own below some text. */
export function preambleInfo(state: EditorState): PreambleInfo | null {
  const tree = syntaxTree(state);
  const hit = preambleCache.get(tree);
  if (hit && hit.doc === state.doc) return hit.value;
  let value: PreambleInfo | null = null;
  const begin = documentBegin(tree);
  if (begin) {
    const line = ownLine(state.doc, begin.from, begin.to);
    const before = line ? state.doc.sliceString(0, line.from) : '';
    if (line && line.from > 0 && stripComments(before).trim()) {
      value = { to: line.to, beginLine: line.from, summary: preambleSummary(before) };
    }
  }
  preambleCache.set(tree, { doc: state.doc, value });
  return value;
}

/** 'article, 11pt · 6 packages' */
export function preambleSummary(text: string): string {
  const code = stripComments(text);
  const cls = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/.exec(code);
  const parts: string[] = [];
  if (cls) {
    const opts = (cls[1] ?? '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 2);
    parts.push([cls[2].trim(), ...opts].join(', '));
  }
  const n = loadedPackages(code).size;
  if (n) parts.push(`${n} ${n === 1 ? 'package' : 'packages'}`);
  return parts.join(' · ');
}

// ---------------------------------------------------------------- title block

export interface TitleInfo {
  title: string;
  author: string;
  date: string;
  /** Where a click on each part puts the caret: the end of its argument. */
  titleAt: number | null;
  authorAt: number | null;
  dateAt: number | null;
  /** A key that changes when anything the block draws does. */
  key: string;
}

/** The balanced `{…}` at `i` (after spaces and one optional `[…]`): its interior span. */
function braced(text: string, i: number): { from: number; to: number } | null {
  while (/\s/.test(text[i] ?? '')) i++;
  if (text[i] === '[') {
    const close = text.indexOf(']', i);
    if (close < 0) return null;
    i = close + 1;
    while (/\s/.test(text[i] ?? '')) i++;
  }
  if (text[i] !== '{') return null;
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    const ch = text[j];
    if (ch === '\\') { j++; continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return { from: i + 1, to: j };
  }
  return null;
}

/** Blank out comments, keeping every offset. */
function maskComments(text: string): string {
  return text.replace(/(^|[^\\])(%.*)$/gm, (_w, a: string, c: string) => a + ' '.repeat(c.length));
}

let titleCache = new WeakMap<Text, TitleInfo | null>();
const TITLE_CMD = /\\(title|author|date)(?![A-Za-z@])/g;
const MAKETITLE = /\\(?:maketitle|titlepage)(?![A-Za-z@])/;

/** The position of the first \maketitle or \titlepage outside a comment, or -1. */
export function maketitleAt(doc: Text): number {
  let pos = 0;
  for (const it = doc.iterLines(); !it.next().done;) {
    const line = it.value;
    if (line.includes('title')) {
      const m = MAKETITLE.exec(maskComments(line));
      if (m) return pos + m.index;
    }
    pos += line.length + 1;
  }
  return -1;
}

/** What \maketitle draws: the last \title, \author and \date before it. Null without a \maketitle. */
export function titleInfo(doc: Text): TitleInfo | null {
  if (titleCache.has(doc)) return titleCache.get(doc)!;
  const at = maketitleAt(doc);
  let value: TitleInfo | null = null;
  if (at >= 0) {
    const text = maskComments(doc.sliceString(0, at));
    const raw = doc.sliceString(0, at);
    const parts: Record<string, { from: number; to: number }> = {};
    for (const m of text.matchAll(TITLE_CMD)) {
      const arg = braced(text, m.index! + m[0].length);
      if (arg) parts[m[1]] = arg;
    }
    const get = (k: string) => (parts[k] ? raw.slice(parts[k].from, parts[k].to) : '');
    const title = plainText(get('title'));
    const author = plainText(get('author'));
    const date = plainText(get('date'));
    if (title || author) {
      value = {
        title, author, date,
        titleAt: parts.title?.to ?? null,
        authorAt: parts.author?.to ?? null,
        dateAt: parts.date?.to ?? null,
        key: `${title}\u0000${author}\u0000${date}`,
      };
    }
  }
  titleCache.set(doc, value);
  return value;
}

/** The key of what the title block draws; '' without one. */
export function titleKey(doc: Text): string {
  return titleInfo(doc)?.key ?? '';
}

/** Text as a title block shows it: commands dropped, their arguments kept, `\\` a line break, `\and` a separator. */
export function plainText(src: string): string {
  let s = src;
  // \thanks{…} and \footnote{…} are notes, not the title
  for (let i = s.search(/\\(?:thanks|footnote)\s*\{/); i >= 0; i = s.search(/\\(?:thanks|footnote)\s*\{/)) {
    const arg = braced(s, s.indexOf('{', i));
    s = s.slice(0, i) + (arg ? s.slice(arg.to + 1) : '');
  }
  s = s
    .replace(/(^|[^\\])%.*$/gm, '$1')
    .replace(/\\today(?![A-Za-z])/g, new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }))
    .replace(/\\\\(?:\s*\[[^\]]*\])?/g, '\n')
    .replace(/\s*\\and(?![A-Za-z])\s*/g, '\u2003\u2003')
    .replace(/\\([%&$#_{}])/g, '$1')
    .replace(/~/g, ' ')
    .replace(/\\[,;:! ]/g, ' ')
    .replace(/\\[A-Za-z@]+\*?\s*(?:\[[^\]]*\])?/g, '')
    .replace(/[{}]/g, '')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/[ \t]+/g, ' ');
  return s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
}

// ---------------------------------------------------------------- environments

export type EnvStyle = 'plain' | 'definition' | 'remark';

export interface EnvKind {
  /** What the run-in label says: 'Theorem', 'Proof', 'Abstract'. */
  label: string;
  kind: 'theorem' | 'proof' | 'abstract' | 'frame';
  style: EnvStyle;
  /** The counter a numbered theorem steps (its own name or the one it shares); null when unnumbered. */
  counter: string | null;
  /** The counter a theorem's number restarts under ('section'), or null. */
  within: string | null;
}

const PLAIN = ['theorem', 'lemma', 'corollary', 'proposition', 'conjecture', 'claim', 'fact', 'hypothesis', 'observation', 'criterion'];
const DEFINITION = ['definition', 'example', 'exercise', 'problem', 'notation', 'assumption', 'question', 'axiom', 'condition'];
const REMARK = ['remark', 'note', 'case'];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function builtIn(): Map<string, EnvKind> {
  const m = new Map<string, EnvKind>();
  for (const [names, style] of [[PLAIN, 'plain'], [DEFINITION, 'definition'], [REMARK, 'remark']] as const) {
    for (const n of names) m.set(n, { label: cap(n), kind: 'theorem', style, counter: n, within: null });
  }
  m.set('proof', { label: 'Proof', kind: 'proof', style: 'remark', counter: null, within: null });
  m.set('abstract', { label: 'Abstract', kind: 'abstract', style: 'remark', counter: null, within: null });
  m.set('frame', { label: '', kind: 'frame', style: 'remark', counter: null, within: null });
  return m;
}

/** The environments Visual draws as structure, by name, and a key that changes when the set does. */
export interface EnvSet { kinds: Map<string, EnvKind>; key: string }

const envCache = new Map<string, EnvSet>();
/** `root` is the root preamble the set was read from, or false when the file has a preamble of its own. */
let envByDoc = new WeakMap<Text, { set: EnvSet; root: string | null | false }>();

/** \newtheorem{name}[shared]{Label}[within], \newtheorem*{name}{Label}, \declaretheorem{name}, under \theoremstyle{…}. */
export function theoremDecls(preamble: string): Array<[string, EnvKind]> {
  const out: Array<[string, EnvKind]> = [];
  const code = stripComments(preamble);
  let style: EnvStyle = 'plain';
  const re = /\\(theoremstyle|newtheorem|declaretheorem)(\*?)(?![A-Za-z])/g;
  for (let m = re.exec(code); m; m = re.exec(code)) {
    let i = m.index + m[0].length;
    const arg = (open: string, close: string) => {
      while (/\s/.test(code[i] ?? '')) i++;
      if (code[i] !== open) return null;
      const end = code.indexOf(close, i);
      if (end < 0) return null;
      const v = code.slice(i + 1, end).trim();
      i = end + 1;
      return v;
    };
    if (m[1] === 'theoremstyle') {
      const s = arg('{', '}');
      if (s === 'plain' || s === 'definition' || s === 'remark') style = s;
      continue;
    }
    if (m[1] === 'declaretheorem') {
      arg('[', ']');
      const name = arg('{', '}');
      if (name) out.push([name, { label: cap(name), kind: 'theorem', style, counter: name, within: null }]);
      continue;
    }
    const name = arg('{', '}');
    if (!name) continue;
    const shared = arg('[', ']');
    const label = arg('{', '}');
    if (label === null) continue;
    const within = shared === null ? arg('[', ']') : null;
    out.push([name, { label: plainText(label) || cap(name), kind: 'theorem', style, counter: m[2] ? null : shared ?? name, within }]);
  }
  return out;
}

/** The structure environments for `state`: the built-in ones plus those its preamble (or the root's) declares. */
export function envSet(state: EditorState): EnvSet {
  const doc = state.doc;
  const known = envByDoc.get(doc);
  // the root preamble is read again in the background; a set borrowed from it is good only while it stands
  if (known && (known.root === false || known.root === rootPreambleText())) return known.set;
  const head = doc.sliceString(0, Math.min(doc.length, 200_000));
  const own = /\\begin\s*\{document\}/.exec(head);
  // a file with a \documentclass is the root itself: with no \begin{document} it declares nothing, as on a fresh load
  const root = own || /\\documentclass(?![A-Za-z])/.test(stripComments(head)) ? false : rootPreambleText();
  const preamble = own ? head.slice(0, own.index) : root || '';
  const decls = theoremDecls(preamble);
  const key = decls.map(([n, k]) => `${n}/${k.label}/${k.style}/${k.counter}/${k.within}`).join('\n');
  let set = envCache.get(key);
  if (!set) {
    const kinds = builtIn();
    for (const [n, k] of decls) kinds.set(n, k);
    set = { kinds, key };
    if (envCache.size > 50) envCache.clear();
    envCache.set(key, set);
  }
  envByDoc.set(doc, { set, root });
  return set;
}

/** The kind of an environment named `name` (a starred theorem is unnumbered), or null when Visual leaves it as source. */
export function envKind(set: EnvSet, name: string): EnvKind | null {
  const k = set.kinds.get(name);
  if (k) return k;
  if (name.endsWith('*')) {
    const base = set.kinds.get(name.slice(0, -1));
    if (base && base.kind === 'theorem') return { ...base, counter: null };
  }
  return null;
}

export function envName(node: SyntaxNode, doc: { sliceString(from: number, to: number): string }): string {
  const begin = node.getChild('BeginEnv');
  const name = begin?.getChild('EnvNameGroup')?.getChild('EnvName');
  return name ? doc.sliceString(name.from, name.to).trim() : '';
}

/**
 * How a structure environment is drawn, or null for one left as source: an
 * incomplete one, one whose \begin or \end shares its line with text, one
 * with no line between them, and a theorem whose first line is markup of
 * its own (a list, another environment).
 */
export interface EnvLayout {
  kind: EnvKind;
  name: string;
  begin: { from: number; to: number };
  end: { from: number; to: number };
  /** The \begin and \end lines. */
  beginLine: { from: number; to: number };
  endLine: { from: number; to: number };
  /** A frame's `{Title}` argument: the title shows in place, its markup hidden. */
  frameTitle: { from: number; to: number; openEnd: number; closeFrom: number } | null;
  /** The optional `[note]` text and the \label key on the \begin line. */
  note: string;
  label: string;
}

export function envLayout(node: SyntaxNode, state: EditorState, set: EnvSet): EnvLayout | null {
  if (node.name !== 'Environment') return null;
  const doc = state.doc;
  const name = envName(node, doc);
  const kind = envKind(set, name);
  if (!kind) return null;
  const begin = node.getChild('BeginEnv');
  const end = node.getChild('EndEnv');
  if (!begin || !end || end.to !== node.to) return null;
  const endName = end.getChild('EnvNameGroup')?.getChild('EnvName');
  if (!endName || doc.sliceString(endName.from, endName.to).trim() !== name) return null;
  const beginLine = ownLine(doc, begin.from, begin.to, true);
  const endLine = ownLine(doc, end.from, end.to);
  if (!beginLine || !endLine || doc.lineAt(endLine.from).number - doc.lineAt(beginLine.from).number < 2) return null;
  let frameTitle: EnvLayout['frameTitle'] = null;
  if (kind.kind === 'frame') {
    const arg = begin.getChild('TextArgument');
    const open = arg?.getChild('OpenBrace');
    const close = arg?.getChild('CloseBrace');
    if (arg && open && close && arg.to === begin.to && open.to < close.from) {
      frameTitle = { from: arg.from, to: arg.to, openEnd: open.to, closeFrom: close.from };
    }
  } else {
    const first = doc.lineAt(beginLine.to + 1).text.trim();
    if (/^\\(?:begin|end)\s*\{|^\\centering(?![A-Za-z])|^\\\[|^\$\$/.test(first)) return null;
  }
  const opt = begin.getChild('OptionalArgument');
  const note = opt ? plainText(doc.sliceString(opt.from + 1, opt.to - 1)) : '';
  const lab = /\\label\s*\{([^{}]*)\}/.exec(doc.sliceString(begin.to, beginLine.to));
  return { kind, name, begin: { from: begin.from, to: begin.to }, end: { from: end.from, to: end.to }, beginLine, endLine, frameTitle, note, label: lab ? lab[1].trim() : '' };
}

/** The structure environment whose \begin or \end is `node` (a BeginEnv or EndEnv), laid out; null otherwise. */
export function layoutOfEdge(node: SyntaxNode, state: EditorState): EnvLayout | null {
  const env = node.parent;
  return env ? envLayout(env, state, envSet(state)) : null;
}

/**
 * A line Visual hides whole and shows as source only while a caret is
 * strictly inside it: a structure environment's \begin (a frame's only
 * without a title) or \end, \end{document}, an own-line \maketitle, and
 * \title, \author or \date in the body.
 */
export function strictLineAt(state: EditorState, tree: Tree, line: { from: number; to: number; text: string }): boolean {
  const start = line.from + (line.text.length - line.text.trimStart().length);
  if (start >= line.to) return false;
  for (let n: SyntaxNode | null = tree.resolveInner(start, 1); n && n.from === start; n = n.parent) {
    if (n.name === 'BeginEnv' || n.name === 'EndEnv') {
      const env = n.parent;
      if (!env) return false;
      if (env.name === 'DocumentEnvironment') return n.name === 'EndEnv' && !!ownLine(state.doc, n.from, n.to) && isFinalDocEnd(state.doc, n);
      const layout = envLayout(env, state, envSet(state));
      if (!layout) return false;
      return !(n.name === 'BeginEnv' && layout.frameTitle);
    }
    if (n.name === 'Maketitle' || (n.name === 'UnknownCommand' && ctrlSeq(n, state.doc) === '\\titlepage')) {
      return !!ownLine(state.doc, n.from, n.to) && titleInfo(state.doc) !== null;
    }
    if (n.name === 'Title' || n.name === 'Author' || n.name === 'Date') {
      // only a finished command hides: one still being typed shows
      const arg = n.getChild('TextArgument') ?? n.getChild('ShortTextArgument');
      if (!arg || arg.to !== n.to || arg.getChild('CloseBrace')?.to !== n.to) return false;
      const pre = preambleInfo(state);
      return (!pre || n.from > pre.to) && !!ownLine(state.doc, n.from, n.to);
    }
  }
  return false;
}

/** Whether `end`, the document environment's \end, is the last \end{document} in the file: an earlier one (a pasted copy) shows as source. */
export function isFinalDocEnd(doc: { sliceString(from: number, to?: number): string; length: number }, end: { to: number }): boolean {
  return !/\\end\s*\{document\}/.test(stripComments(doc.sliceString(end.to, doc.length)));
}

export function ctrlSeq(node: SyntaxNode, doc: { sliceString(from: number, to: number): string }): string {
  const seq = node.getChild('CtrlSeq');
  return seq ? doc.sliceString(seq.from, seq.to) : '';
}

// ---------------------------------------------------------------- numbering

let numberCache = new WeakMap<Text, { set: EnvSet; out: Map<number, string> }>();

/**
 * Theorem numbers by the position of their \begin, counted as LaTeX would
 * from the source: shared counters, numbering within sections, starred
 * variants unnumbered. \appendix and counters set by hand are not followed.
 */
export function theoremNumbers(state: EditorState): Map<number, string> {
  const set = envSet(state);
  const known = numberCache.get(state.doc);
  if (known && known.set === set) return known.out;
  const out = new Map<number, string>();
  const counters = new Map<string, number>();
  const sec: Record<string, number> = { chapter: 0, section: 0, subsection: 0 };
  const text = state.doc.toString();
  const re = /%[^\n]*|\\begin\s*\{\s*([A-Za-z*]+)\s*\}|\\(chapter|section|subsection)(\*?)(?![A-Za-z])/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[0][0] === '%') continue;
    if (m[2]) {
      if (m[3]) continue;
      sec[m[2]]++;
      if (m[2] === 'chapter') { sec.section = 0; sec.subsection = 0; }
      if (m[2] === 'section') sec.subsection = 0;
      for (const [name, k] of set.kinds) {
        if (k.within === m[2] || (m[2] === 'chapter' && k.within === 'section')) counters.set(k.counter ?? name, 0);
      }
      continue;
    }
    const kind = envKind(set, m[1]);
    if (!kind || kind.kind !== 'theorem' || !kind.counter) continue;
    // a shared counter numbers within what its owner numbers within
    const owner = set.kinds.get(kind.counter);
    const within = kind.within ?? owner?.within ?? null;
    const n = (counters.get(kind.counter) ?? 0) + 1;
    counters.set(kind.counter, n);
    const prefix = within === 'section' ? `${sec.chapter ? `${sec.chapter}.` : ''}${sec.section}.` : within === 'chapter' ? `${sec.chapter}.` : within === 'subsection' ? `${sec.section}.${sec.subsection}.` : '';
    out.set(m.index, `${prefix}${n}`);
  }
  numberCache.set(state.doc, { set, out });
  return out;
}

// ---------------------------------------------------------------- paragraph joining

const INLINE_START = new Set([
  'TextBoldCommand', 'TextItalicCommand', 'EmphasisCommand', 'UnderlineCommand', 'TextSmallCapsCommand',
  'Cite', 'Ref', 'UrlCommand', 'ParenMath', 'DollarMath',
]);
/** Commands that begin something other than running text when they start a line. */
const BLOCK_CMDS = new Set([
  'vspace', 'vskip', 'newpage', 'clearpage', 'cleardoublepage', 'pagebreak', 'bigskip', 'medskip', 'smallskip',
  'noindent', 'indent', 'par', 'hline', 'toprule', 'midrule', 'bottomrule', 'centering', 'raggedright', 'raggedleft',
  'tableofcontents', 'listoffigures', 'listoftables', 'appendix', 'pause', 'frametitle', 'framesubtitle', 'titlepage',
  'printbibliography', 'bibliography', 'bibliographystyle', 'newline', 'setlength', 'renewcommand', 'newcommand',
  'def', 'let', 'fi', 'else', 'item', 'includegraphics', 'input', 'include', 'subfile', 'onslide', 'only', 'uncover',
]);
/** Where running text lives: a line break may join only with every ancestor in here. */
const PROSE_NODES = new Set([
  'LaTeX', 'Text', 'Content', 'KnownEnvironment', 'DocumentEnvironment', 'ListEnvironment', 'Item', 'NewLine', 'Normal', 'Whitespace',
  'Book', 'Part', 'Chapter', 'Section', 'SubSection', 'SubSubSection', 'Paragraph', 'SubParagraph',
  'Command', 'KnownCommand', 'TextBoldCommand', 'TextItalicCommand', 'EmphasisCommand', 'UnderlineCommand', 'TextSmallCapsCommand',
  'TextArgument', 'LongArg', 'OpenBrace', 'CloseBrace',
]);
/** Environments whose body is running text. */
const PROSE_ENVS = new Set(['quote', 'quotation', 'center', 'flushleft', 'flushright', 'minipage', 'frame', 'itemize', 'enumerate', 'description']);

function proseContext(state: EditorState, tree: Tree, pos: number, side: -1 | 1): boolean {
  const set = envSet(state);
  for (let n: SyntaxNode | null = tree.resolveInner(pos, side); n; n = n.parent) {
    if (n.name === 'Environment') {
      const name = envName(n, state.doc);
      if (!PROSE_ENVS.has(name) && !envKind(set, name)) return false;
      continue;
    }
    if (!PROSE_NODES.has(n.name)) return false;
  }
  return true;
}

const NO_JOIN = new Set([
  'DollarMath', 'BracketMath', 'ParenMath', 'EquationEnvironment', 'EquationArrayEnvironment', 'VerbatimEnvironment',
  'TabularEnvironment', 'FigureEnvironment', 'TableEnvironment', 'Cite', 'Ref', 'SectioningCommand', 'Comment',
  'UrlCommand', 'Caption', 'BeginEnv', 'EndEnv', 'Title', 'Author', 'Date', 'OptionalArgument',
]);

/** Whether a line starts running text: a letter, inline math, a style or a citation, not markup of its own. */
function proseStart(state: EditorState, tree: Tree, line: { from: number; text: string }, first: boolean): boolean {
  const t = line.text.trimStart();
  if (!t) return false;
  const pos = line.from + line.text.length - t.length;
  const c = t[0];
  if (c === '%' || c === '{' || c === '}' || c === '&' || t.startsWith('$$') || t.startsWith('\\[') || t.startsWith('\\]')) return false;
  if (c !== '\\') return true;
  if (/^\\[^A-Za-z]/.test(t)) return !/^\\[[\]()]/.test(t);
  const word = /^\\([A-Za-z@]+)/.exec(t);
  if (!word) return false;
  const name = word[1];
  if (first && name === 'item') return true;
  if (BLOCK_CMDS.has(name)) return false;
  for (let n: SyntaxNode | null = tree.resolveInner(pos, 1); n && n.from === pos; n = n.parent) {
    if (INLINE_START.has(n.name) || n.name === 'UnknownCommand') return true;
    if (n.name === 'KnownCommand' || n.name === 'Item' || n.name === 'SectioningCommand' || n.name === 'BeginEnv' || n.name === 'EndEnv') return false;
  }
  return false;
}

/**
 * Whether the line break at `pos` falls between two lines of running text
 * that LaTeX sets as one paragraph, so Visual may draw it as a space.
 */
export function joinableBreak(state: EditorState, pos: number): boolean {
  const doc = state.doc;
  if (pos >= doc.length || doc.sliceString(pos, pos + 1) !== '\n') return false;
  const pre = preambleInfo(state);
  if (pre && pos <= pre.to) return false;
  const a = doc.lineAt(pos);
  if (a.to !== pos || a.number >= doc.lines) return false;
  const b = doc.line(a.number + 1);
  if (!a.text.trim() || !b.text.trim()) return false;
  if (/(?:^|[^\\])%/.test(a.text) || /(?:\\\\|\\par|\\newline)\s*(?:\[[^\]]*\])?\s*$/.test(a.text)) return false;
  const tree = syntaxTree(state);
  if (!proseStart(state, tree, a, true) || !proseStart(state, tree, b, false)) return false;
  for (let n: SyntaxNode | null = tree.resolveInner(pos, 1); n; n = n.parent) if (NO_JOIN.has(n.name)) return false;
  for (let n: SyntaxNode | null = tree.resolveInner(pos, -1); n; n = n.parent) if (NO_JOIN.has(n.name)) return false;
  return proseContext(state, tree, pos, -1) && proseContext(state, tree, pos, 1);
}

/** The span a joined break draws as one space: the line break with the spaces around it. */
export function joinSpan(doc: Text, pos: number): { from: number; to: number } {
  const a = doc.lineAt(pos);
  const b = doc.lineAt(pos + 1);
  const trail = a.text.length - a.text.trimEnd().length;
  const lead = b.text.length - b.text.trimStart().length;
  return { from: pos - trail, to: pos + 1 + lead };
}

// ---------------------------------------------------------------- carrying results across edits

/** Forgets every cached reading, so a test's full build reads the document afresh. */
export function resetStructureCaches(): void {
  preambleCache = new WeakMap();
  titleCache = new WeakMap();
  envByDoc = new WeakMap();
  numberCache = new WeakMap();
}

/**
 * After an edit that lies wholly past the front matter (the preamble and
 * the first \maketitle) and writes no `title`, `document` or `theorem`,
 * what was read from the front matter still holds: the title block (its
 * click targets come before the edit) and the declared theorems are taken
 * over instead of read again, so typing in the body costs nothing here.
 */
export function carryStructure(tr: { docChanged: boolean; startState: EditorState; state: EditorState; changes: import('@codemirror/state').ChangeSet }): void {
  if (!tr.docChanged) return;
  const oldDoc = tr.startState.doc;
  const newDoc = tr.state.doc;
  if (titleCache.has(newDoc) && envByDoc.has(newDoc)) return;
  if (!titleCache.has(oldDoc) || !envByDoc.has(oldDoc)) return;
  const info = titleCache.get(oldDoc)!;
  const begin = /\\begin\s*\{document\}/.exec(oldDoc.sliceString(0, Math.min(oldDoc.length, 200_000)));
  let front = begin ? begin.index + 16 : -1;
  // a raw \maketitle (no title yet) still reads everything above it
  const make = maketitleAt(oldDoc);
  if (make >= 0) front = Math.max(front, oldDoc.lineAt(make).to);
  let safe = front >= 0;
  tr.changes.iterChangedRanges((fromA, _toA, fromB, toB) => {
    if (!safe) return;
    if (fromA <= front + 1) { safe = false; return; }
    const text = newDoc.sliceString(newDoc.lineAt(fromB).from, newDoc.lineAt(toB).to);
    if (/title|document|theorem|author|date/.test(text)) safe = false;
  });
  if (!safe) return;
  titleCache.set(newDoc, info);
  envByDoc.set(newDoc, envByDoc.get(oldDoc)!);
}
