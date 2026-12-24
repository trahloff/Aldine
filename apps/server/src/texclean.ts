/**
 * The source of a .tex file as a journal or arXiv should see it: without
 * comments, commented-out blocks, notes to the co-authors and whatever
 * follows \end{document}. A text scanner, not a TeX interpreter: it assumes
 * the standard catcodes (% starts a comment, \ starts a control sequence),
 * so a document that changes them (\catcode`\%=12, \makeatletter tricks on
 * %) is cleaned as if it had not. The download recompiles the result and
 * refuses it when that fails, which is what catches such a document.
 *
 * What stays untouched, because % and \ mean something else there:
 * verbatim-like environments (the known ones and those the project defines,
 * projectTex), \verb-like inline arguments, and the URL arguments of \url,
 * \href and \path.
 *
 * A comment that ends a line keeps the line's meaning: TeX drops the end of
 * line after a %, so `foo%` stays `foo%` (removing it would add a space),
 * while `foo %` becomes `foo` (the space before the % and the end of line
 * are one space either way). A line that held nothing but a comment goes.
 */

export interface CleanOptions {
  /** Remove \begin{comment}…\end{comment}: only when the document loads the
   *  comment or verbatim package, the two that define it as "drop this";
   *  an environment of that name the document defines itself is its text. */
  commentEnv?: boolean;
  /** Remove notes: \todo, \todoi, \missingfigure, \listoftodos (todonotes, easy-todo). */
  notes?: boolean;
  /** Verbatim environments the project defines itself (projectTex). */
  verbatimEnvs?: ReadonlySet<string>;
  /** Conditionals the project declares with \newif, e.g. `ifdraft` (projectTex). */
  conditionals?: ReadonlySet<string>;
  /** How the note commands the project defines itself are called (projectTex); others take one argument. */
  noteArgs?: ReadonlyMap<string, NoteShape>;
  /** Filled with where each command and verbatim text of the result starts, ends, and came from: `[start, end, source, …]` (hiddentext.ts). */
  marks?: number[];
}

/** The most a note command takes, over all its definitions. A hint: what is not there is not taken. */
export interface NoteShape {
  /** Braced arguments. 0: it only prints a fixed text, and a group after it is the paper's. */
  args: number;
  /** Optional arguments in other brackets than [ ], e.g. `(` and `)`. */
  brackets: Array<[string, string]>;
  /** An optional argument may follow the last braced one. */
  optionLast: boolean;
}

/** A note command that is still in the cleaned text, by its line in the text that was cleaned. */
export interface NoteLeft { line: number; command: string }

export interface CleanStats {
  comments: number;
  blocks: number;
  notes: number;
  notesLeft: NoteLeft[];
  trailing: boolean;
}

/** Environments whose body TeX reads with other catcodes: nothing in them is a comment. */
export const VERBATIM_ENVS = new Set([
  'verbatim', 'verbatim*', 'Verbatim', 'Verbatim*', 'BVerbatim', 'LVerbatim', 'SaveVerbatim', 'VerbatimOut',
  'lstlisting', 'minted', 'alltt', 'filecontents', 'filecontents*', 'comment*', 'luacode', 'luacode*',
  'tcblisting', 'codebox',
  // pythontex and sagetex: the code is the program's, % included
  ...['py', 'sympy', 'pylab', 'pycon', 'sympycon', 'pylabcon'].flatMap((f) => ['code', 'block', 'verbatim', 'console', 'sub', 'concode', 'conblock', 'converbatim'].map((k) => f + k)),
  'pythontexcustomcode', 'sagesilent', 'sageblock', 'sageverbatim', 'sageexample', 'sagecommandline', 'sagecode',
]);

/** Inline commands whose argument is read verbatim: \verb|…|, \Verb|…|, \lstinline|…|, \mintinline{lang}|…|, \mint{lang}|…|. */
export const INLINE_VERBATIM = new Set(['verb', 'Verb', 'lstinline', 'mintinline', 'mint', 'pyv', 'sagestr']);

/** TeX's own conditionals (pdfTeX, e-TeX, XeTeX, LuaTeX): what \fi and \else count against. */
const PRIMITIVE_CONDITIONALS = new Set([
  'if', 'ifcat', 'ifnum', 'ifdim', 'ifodd', 'ifvmode', 'ifhmode', 'ifmmode', 'ifinner', 'ifvoid', 'ifhbox', 'ifvbox',
  'ifx', 'ifeof', 'iftrue', 'iffalse', 'ifcase', 'ifdefined', 'ifcsname', 'iffontchar', 'ifincsname', 'ifprimitive',
  'ifpdfprimitive', 'ifpdfabsnum', 'ifpdfabsdim', 'ifabsnum', 'ifabsdim', 'ifcondition',
  // \newif conditionals of ifpdf, ifxetex, ifluatex and iftex
  'ifpdf', 'ifxetex', 'ifluatex', 'ifpdftex', 'ifPDFTeX', 'ifXeTeX', 'ifLuaTeX', 'ifvtex', 'ifVTeX', 'iftutex', 'ifptex', 'ifuptex',
]);

/** Package macros named \if… that take their branches as arguments, no \fi: etoolbox, ifthen, xifthen, ifmtarg. */
export const ARGUMENT_IFS = new Set([
  'ifthenelse', 'ifstrequal', 'ifstrempty', 'ifblank', 'ifbool', 'iftoggle', 'ifdef', 'ifundef', 'ifcsdef', 'ifcsundef',
  'ifdefmacro', 'ifdefparam', 'ifdefprefix', 'ifdefprotected', 'ifdefltxprotect', 'ifdefempty', 'ifdefvoid', 'ifdefequal',
  'ifdefstring', 'ifdefstrequal', 'ifcsempty', 'ifcsvoid', 'ifcsequal', 'ifcsstring', 'ifcsstrequal', 'ifnumcomp', 'ifnumequal',
  'ifnumgreater', 'ifnumless', 'ifnumodd', 'ifdimcomp', 'ifdimequal', 'ifdimgreater', 'ifdimless', 'ifcsmacro', 'ifcsparam',
  'ifcsprefix', 'ifcsprotected', 'ifltxcounter', 'iflinklabel', 'ifinlist', 'ifinlistcs', 'xifinlist', 'xifinlistcs',
  'ifrmnum', 'ifstrmatch', 'ifboolexpr', 'ifboolexpe', 'iftogl', 'ifcsltxprotect', 'ifpatchable', 'ifdefcounter', 'ifdefdimen',
  'ifdeflength', 'ifdefskip', 'ifdefmuskip', 'ifcscounter', 'ifcsdimen', 'ifcslength', 'ifmtarg',
]);

/** Commands whose first argument is a URL or a path, where % is a character. */
export const URL_COMMANDS = new Set(['url', 'href', 'path', 'nolinkurl']);

/** Notes for the authors that the submitted paper must not carry. */
export const NOTE_COMMANDS = new Set(['todo', 'todoi', 'missingfigure', 'listoftodos']);

/** Defining commands: a note command right after one of these is being defined, not used. */
export const DEFINERS = /\\(?:(?:re)?newcommandx?|providecommandx?|DeclareRobustCommandx?|(?:New|Renew|Provide|Declare)(?:Expandable)?DocumentCommand|[gex]?def|let|newrobustcmd|renewrobustcmd)\*?\s*\{?\s*$/;
/** `\let\x\todo`, `\let\x=\todo`: the note command is the value being copied. */
export const LET_TARGET = /\\let\s*\\[A-Za-z@]+\s*=?\s*$/;

const isLetter = (c: string | undefined) => !!c && /[A-Za-z@]/.test(c);

/** The control word at `i` (text[i] === '\\'): its name, and where it ends. */
export function controlWord(text: string, i: number): { name: string; end: number } {
  let j = i + 1;
  if (!isLetter(text[j])) return { name: text[j] ?? '', end: Math.min(j + 1, text.length) };
  while (isLetter(text[j])) j++;
  return { name: text.slice(i + 1, j), end: j };
}

/** The end (exclusive) of the balanced group opening at `i` (text[i] === '{'), or -1.
 *  Escaped braces and braces in comments do not count; in a \url a % is a character. */
export function groupEnd(text: string, i: number): number {
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    const c = text[j];
    if (c === '\\') {
      const w = controlWord(text, j);
      const url = URL_COMMANDS.has(w.name) ? skipSpaces(text, w.end) : -1;
      const to = text[url] === '{' ? rawGroupEnd(text, url) : -1;
      j = (to > 0 ? to : w.end) - 1;
      continue;
    }
    if (c === '%') { const nl = text.indexOf('\n', j); if (nl < 0) return -1; j = nl; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return j + 1; }
  }
  return -1;
}

/** The same where the argument is read verbatim: no escapes, braces only nest. */
export function rawGroupEnd(text: string, i: number): number {
  let depth = 0;
  for (let k = i; k < text.length; k++) {
    if (text[k] === '{') depth++;
    else if (text[k] === '}' && --depth === 0) return k + 1;
  }
  return -1;
}

/** The end of an optional argument opening at `i` (text[i] === '['), braces respected, or -1. */
export function optionEnd(text: string, i: number, close = ']'): number {
  let depth = 0;
  for (let j = i + 1; j < text.length; j++) {
    const c = text[j];
    if (c === '\\') { j++; continue; }
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === close && depth === 0) return j + 1;
  }
  return -1;
}

const skipSpaces = (text: string, i: number) => { while (text[i] === ' ' || text[i] === '\t') i++; return i; };

/** Past the blanks, the one line end and the comment lines TeX skips before an argument. */
export function skipArgumentSpace(text: string, i: number): number {
  const re = /[ \t]*(?:\n[ \t]*)?(?:%[^\n]*\n[ \t]*)*/y;
  re.lastIndex = i;
  return i + re.exec(text)![0].length;
}

/**
 * Where a note that begins with the command ending at `i` ends; -1 when
 * nothing of it can be told from the text around it. Its first braced argument
 * always belongs to it, further ones as far as its definitions take them.
 */
function noteEnd(text: string, i: number, shape: NoteShape = { args: 1, brackets: [], optionLast: false }): number {
  if (!shape.args) return -1;
  let to = -1;
  let j = text[i] === '*' ? i + 1 : i;
  const brackets: Array<[string, string]> = [['[', ']'], ...shape.brackets];
  const options = () => {
    for (;;) {
      const k = skipArgumentSpace(text, j);
      const pair = brackets.find(([open]) => text[k] === open);
      const end = pair ? optionEnd(text, k, pair[1]) : -1;
      if (end < 0) return;
      to = j = end;
    }
  };
  for (let n = 1; n <= shape.args; n++) {
    const before = to;
    if (n === 1) options();
    else {
      // brackets after an argument are the paper's unless a braced one follows them
      const at = j;
      options();
      if (text[skipArgumentSpace(text, j)] !== '{') { j = at; to = before; }
    }
    const k = skipArgumentSpace(text, j);
    let end = text[k] === '{' ? groupEnd(text, k) : -1;
    // `\todo A{…}`: an argument of one character or command, when a braced one follows
    if (end < 0 && n < shape.args && /[A-Za-z0-9\\]/.test(text[k] ?? '')) {
      const one = text[k] === '\\' ? controlWord(text, k).end : k + 1;
      if (text[skipArgumentSpace(text, one)] === '{') end = one;
    }
    if (end < 0) break;
    to = j = end;
  }
  if (shape.optionLast) options();
  return to;
}

/** Where a false conditional's text ends: `end` is just past its \fi; with an
 *  \else of the same level, what lies between `keepFrom` and `fiAt` stays. */
interface FalseBranch { end: number; keepFrom: number | null; fiAt: number }

/** Whether `\name` opens a conditional TeX nests on: 'yes', 'no' (not an
 *  \if…, or a package macro such as etoolbox's \ifstrequal), or 'unknown'
 *  for an \if… this cannot tell (a \newif in a file the scan did not see). */
export function conditionalKind(name: string, declared: ReadonlySet<string> | undefined): 'yes' | 'no' | 'unknown' {
  if (!name.startsWith('if') || name === 'iff' || ARGUMENT_IFS.has(name)) return 'no';
  if (PRIMITIVE_CONDITIONALS.has(name) || declared?.has(name) || name.includes('@')) return 'yes';
  return 'unknown';
}

/**
 * The text a false \if… starting at `from` (just after it) skips: up to its
 * \fi, or up to an \else of the same level, whose branch is kept. TeX skips
 * that text without verbatim catcodes, nesting on its conditionals, and so
 * does this. Null: no matching \fi, or an \if… inside whose nesting is unknown.
 */
function falseBranch(text: string, from: number, declared?: ReadonlySet<string>): FalseBranch | null {
  let depth = 0;
  let keepFrom: number | null = null;
  for (let j = from; j < text.length; j++) {
    const c = text[j];
    if (c === '%') { const nl = text.indexOf('\n', j); if (nl < 0) return null; j = nl; continue; }
    if (c !== '\\') continue;
    const { name, end } = controlWord(text, j);
    const kind = conditionalKind(name, declared);
    // nesting that cannot be counted: the block stays as it is
    if (kind === 'unknown') return null;
    if (kind === 'yes') depth++;
    else if (name === 'fi') {
      if (depth === 0) return { end, keepFrom, fiAt: j };
      depth--;
    } else if (name === 'else' && depth === 0 && keepFrom === null) keepFrom = end;
    j = end - 1;
  }
  return null;
}

/** The first line that is only \endinput and that TeX is sure to reach: with no
 *  conditional and no verbatim environment open there. -1: none. */
export function endInputLine(lines: string[], verbatimEnvs: ReadonlySet<string>): number {
  let open = 0;
  let verbatim: string | null = null;
  for (let n = 0; n < lines.length; n++) {
    let line = lines[n];
    if (verbatim === null && open <= 0 && /^\s*\\endinput(?![A-Za-z@])\s*(%.*)?$/.test(line)) return n;
    for (;;) {
      if (verbatim !== null) {
        const tag = `\\end{${verbatim}}`;
        const at = line.indexOf(tag);
        if (at < 0) break;
        line = line.slice(at + tag.length);
        verbatim = null;
      }
      // declared or copied, a conditional does not open
      const code = line.replace(/(^|[^\\])((?:\\\\)*)%.*$/, '$1$2').replace(/\\newif\s*\\[A-Za-z@]+|\\let\s*\\[A-Za-z@]+\s*=?\s*\\[A-Za-z@]+/g, (m) => ' '.repeat(m.length));
      const begin = [...code.matchAll(/\\begin\s*\{([^}]*)\}/g)].find((m) => m[1] === 'comment' || VERBATIM_ENVS.has(m[1]) || verbatimEnvs.has(m[1]));
      for (const m of (begin ? code.slice(0, begin.index) : code).matchAll(/\\(if[A-Za-z@]*|fi)(?![A-Za-z@])/g)) {
        if (m[1] === 'fi') open--;
        else if (!ARGUMENT_IFS.has(m[1])) open++;
      }
      if (!begin) break;
      verbatim = begin[1];
      line = line.slice(begin.index + begin[0].length);
    }
  }
  return -1;
}

/** The 1-based line of an offset in `text`. */
export function lineFinder(text: string): (at: number) => number {
  const ends: number[] = [];
  for (let nl = text.indexOf('\n'); nl >= 0; nl = text.indexOf('\n', nl + 1)) ends.push(nl);
  return (at) => {
    let lo = 0;
    let hi = ends.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (ends[mid] < at) lo = mid + 1; else hi = mid; }
    return lo + 1;
  };
}

export function cleanTex(text: string, opts: CleanOptions = {}): { text: string; stats: CleanStats } {
  const src = text.replace(/\r\n?/g, '\n');
  const r = cleaned(src, opts);
  const lineOf = lineFinder(src);
  r.left.forEach((at, k) => { r.stats.notesLeft[k].line = lineOf(at); });
  return { text: text.includes('\r\n') ? r.text.replace(/\n/g, '\r\n') : r.text, stats: r.stats };
}

/** cleanTex on a text with \n line ends; `left`: where in it each of `notesLeft` is. */
function cleaned(src: string, opts: CleanOptions): { text: string; stats: CleanStats; left: number[] } {
  const stats: CleanStats = { comments: 0, blocks: 0, notes: 0, notesLeft: [], trailing: false };
  /** What is written. Its end is looked at over and over, so all but the last lines move to `done`. */
  let out = '';
  let done = '';
  const mark = (from: number, to: number) => { opts.marks?.push(done.length + out.length, done.length + out.length + to - from, from); };
  const left: number[] = [];
  let i = 0;
  /** Open braces around the scan: \end{document} inside a group is part of a definition, not the end. */
  let depth = 0;
  /** The current output line so far (from its last newline). */
  const lineSoFar = () => out.slice(out.lastIndexOf('\n') + 1);
  /** The current output line holds nothing yet but blanks. */
  const lineBlank = () => /^[ \t]*$/.test(lineSoFar());
  /** Drop the current output line's blanks and skip the rest of the input
   *  line with its newline: the line held only what was removed. */
  const dropLine = (from: number): number => {
    out = out.slice(0, out.lastIndexOf('\n') + 1);
    const nl = src.indexOf('\n', from);
    let next = nl < 0 ? src.length : nl + 1;
    // a blank line after one already written would leave two where the removed line stood
    if (/(^|\n)[ \t]*\n$/.test(out) || out === '') {
      const m = /^[ \t]*\n/.exec(src.slice(next));
      if (m) next += m[0].length;
    }
    return next;
  };
  /** After removing something: when the input line has nothing more and the
   *  output line is blank, the line goes; else continue at `from`. */
  const afterRemoval = (from: number): number => {
    const k = skipSpaces(src, from);
    // `a \todo{x} b`: one space stays between a and b, not two
    if (k > from && /[ \t]$/.test(out) && k < src.length && src[k] !== '\n' && src[k] !== '%') return k;
    if (lineBlank() && (k >= src.length || src[k] === '\n' || src[k] === '%')) {
      if (src[k] === '%') stats.comments++;
      return dropLine(k);
    }
    return from;
  };

  while (i < src.length) {
    if (out.length > 16_384) {
      const cut = out.lastIndexOf('\n', out.length - 2048) + 1;
      if (cut > 0) { done += out.slice(0, cut); out = out.slice(cut); }
    }
    const c = src[i];
    if (c === '%') {
      stats.comments++;
      const nl = src.indexOf('\n', i);
      const lineEnd = nl < 0 ? src.length : nl;
      if (lineBlank()) { i = dropLine(i); continue; }
      const kept = lineSoFar();
      // `x\ %`: the space is a control space, which a line end would not replace
      const controlSpace = /(^|[^\\])(\\\\)*\\[ \t]+$/.test(kept);
      if (/[ \t]$/.test(kept) && !controlSpace) out = out.slice(0, out.length - kept.length) + kept.replace(/[ \t]+$/, '');
      else out += '%';
      i = lineEnd;
      continue;
    }
    if (c !== '\\') {
      if (c === '{') depth++;
      else if (c === '}' && depth > 0) depth--;
      out += c; i++; continue;
    }

    const { name, end } = controlWord(src, i);
    // \begin{…}: verbatim-like bodies are copied, comment bodies dropped
    if (name === 'begin' && src[end] === '{') {
      const close = src.indexOf('}', end);
      const env = close > 0 ? src.slice(end + 1, close) : '';
      if (opts.commentEnv && env === 'comment') {
        const stop = src.indexOf('\\end{comment}', close);
        if (stop >= 0) {
          stats.blocks++;
          // the comment package ignores the rest of the \end{comment} line
          const after = src.indexOf('\n', stop);
          if (lineBlank()) { out = out.slice(0, out.lastIndexOf('\n') + 1); i = after < 0 ? src.length : after + 1; }
          else i = after < 0 ? src.length : after;
          continue;
        }
      }
      if (VERBATIM_ENVS.has(env) || opts.verbatimEnvs?.has(env)) {
        const endTag = `\\end{${env}}`;
        const stop = src.indexOf(endTag, close);
        const to = stop < 0 ? src.length : stop + endTag.length;
        mark(i, to);
        out += src.slice(i, to);
        i = to;
        continue;
      }
    }
    if (name === 'end' && src.startsWith('{document}', end) && depth === 0) {
      const to = end + '{document}'.length;
      out += src.slice(i, to);
      const rest = src.slice(to);
      if (rest.trim()) stats.trailing = true;
      out += '\n';
      i = src.length;
      continue;
    }
    // \verb|…|, \verb*|…|, \Verb[opts]|…|, \lstinline[opts]|…| or {…}, \mintinline[opts]{lang}|…|
    if (INLINE_VERBATIM.has(name)) {
      let j = end;
      if (src[j] === '*') j++;
      if (src[j] === '[') { const o = optionEnd(src, j); if (o > 0) j = o; }
      if ((name === 'mintinline' || name === 'mint') && src[j] === '{') { const g = groupEnd(src, j); if (g > 0) j = g; }
      const delim = src[j];
      let to = -1;
      if (delim === '{' && name !== 'verb' && name !== 'Verb') { const close = src.indexOf('}', j + 1); to = close < 0 ? -1 : close + 1; }
      else if (delim && delim !== '\n' && !isLetter(delim)) { const close = src.indexOf(delim, j + 1); to = close < 0 ? -1 : close + 1; }
      if (to > 0 && !src.slice(j, to).includes('\n')) { mark(i, to); out += src.slice(i, to); i = to; continue; }
    }
    if (URL_COMMANDS.has(name)) {
      const j = skipSpaces(src, end);
      if (src[j] === '{') {
        const to = rawGroupEnd(src, j);
        if (to > 0) { mark(i, to); out += src.slice(i, to); i = to; continue; }
      }
    }
    // \iffalse … \fi and \if0 … \fi that begin a line: a block switched off
    if ((name === 'iffalse' || (name === 'if' && src[end] === '0' && /[\s%]/.test(src[end + 1] ?? '\n'))) && lineBlank()) {
      const from = name === 'if' ? end + 1 : end;
      const b = falseBranch(src, from, opts.conditionals);
      if (b) {
        stats.blocks++;
        if (b.keepFrom === null) { i = afterRemoval(b.end); continue; }
        // keep the \else branch, drop the \fi
        const marks: number[] = [];
        const kept = cleaned(src.slice(b.keepFrom, b.fiAt), { ...opts, marks });
        stats.comments += kept.stats.comments; stats.blocks += kept.stats.blocks; stats.notes += kept.stats.notes;
        const above = b.keepFrom;
        for (const at of kept.left) left.push(above + at);
        stats.notesLeft.push(...kept.stats.notesLeft);
        const cut = /^[ \t]*\n/.exec(kept.text)?.[0].length ?? 0;
        for (let k = 0; k < marks.length; k += 3) opts.marks?.push(done.length + out.length + marks[k] - cut, done.length + out.length + marks[k + 1] - cut, marks[k + 2] + b.keepFrom);
        out += kept.text.slice(cut);
        i = afterRemoval(b.end);
        continue;
      }
    }
    if (opts.notes && NOTE_COMMANDS.has(name) && !DEFINERS.test(out) && !LET_TARGET.test(out)) {
      let to: number;
      if (name === 'listoftodos') {
        const o = src[skipSpaces(src, end)] === '[' ? optionEnd(src, skipSpaces(src, end)) : -1;
        to = o > 0 ? o : skipSpaces(src, end);
      } else to = noteEnd(src, end, opts.noteArgs?.get(name));
      if (to > 0) {
        stats.notes++;
        i = afterRemoval(to);
        continue;
      }
      left.push(i);
      stats.notesLeft.push({ line: 0, command: `\\${name}` });
    }
    // any other control sequence goes as a unit, so \% and \\ are never split
    mark(i, end);
    out += src.slice(i, end);
    i = end;
  }
  return { text: done + out, stats, left };
}

export interface ProjectTex {
  /** The comment or verbatim package is loaded: \begin{comment} is a block to drop. */
  commentEnv: boolean;
  /** Verbatim environments the project defines (listings, minted, fancyvrb, tcolorbox). */
  verbatimEnvs: Set<string>;
  /** \newif conditionals, without the backslash. */
  conditionals: Set<string>;
  /** The note commands the project defines itself, e.g. \todo{who}{what}. */
  noteArgs: Map<string, NoteShape>;
  /** Arguments of \lstinputlisting, \inputminted, \verbatiminput and the like:
   *  files the paper prints as they are, which must never be cleaned. */
  verbatimInputs: string[];
}

/** A macro definition in the project, as far as calling it goes. `args`: braced ones. */
export interface MacroDef { args: number; brackets: Array<[string, string]>; options: boolean; optionLast: boolean; body: string }

/** The text without comments and without what verbatim environments show; a
 *  package written out by filecontents stays, its definitions apply. */
export function codeOnly(text: string, verbatimEnvs: ReadonlySet<string>): string {
  let out = '';
  for (let i = 0; i < text.length;) {
    if (text[i] === '%') { const nl = text.indexOf('\n', i); i = nl < 0 ? text.length : nl; continue; }
    if (text[i] !== '\\') { out += text[i++]; continue; }
    const env = text.startsWith('\\begin{', i) ? text.slice(i + 7, Math.max(i + 7, text.indexOf('}', i))) : '';
    if (env && !env.startsWith('filecontents') && (VERBATIM_ENVS.has(env) || verbatimEnvs.has(env))) {
      const stop = text.indexOf(`\\end{${env}}`, i);
      i = stop < 0 ? text.length : stop;
      out += ' ';
      if (stop >= 0) i += `\\end{${env}}`.length;
      continue;
    }
    const { end } = controlWord(text, i);
    out += text.slice(i, end);
    i = end;
  }
  return out;
}

const MACRO_DEF = /\\((?:re)?newcommandx?|providecommandx?|DeclareRobustCommandx?|(?:re)?newrobustcmd|(?:New|Renew|Provide|Declare)(?:Expandable)?DocumentCommand|[gex]?def|let)\*?\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))/g;

/** Reads an xparse argument specification such as `s O{} m`. */
function readSpec(spec: string, d: MacroDef): void {
  const option = (open: string, close: string) => { d.options = d.optionLast = true; if (open !== '[') d.brackets.push([open, close]); };
  for (let i = 0; i < spec.length; i++) {
    const c = spec[i];
    if (/[mvgG]/.test(c)) { d.args++; d.optionLast = false; }
    else if (c === 'o' || c === 'O') option('[', ']');
    else if (/[dDrR]/.test(c)) { const [open, close] = spec.slice(i + 1).trimStart(); if (open && close) option(open, close); i = spec.indexOf(close ?? '', i + 2); if (i < 0) return; }
    else if (c === 't') i++;
    if (/[>GODRE]/.test(c)) { const k = skipSpaces(spec, i + 1); const end = spec[k] === '{' ? groupEnd(spec, k) : -1; if (end > 0) i = end - 1; }
  }
}

export function macroDefs(code: string, into: Map<string, MacroDef[]>): void {
  const space = (i: number) => { while (/\s/.test(code[i] ?? '')) i++; return i; };
  for (const m of code.matchAll(MACRO_DEF)) {
    const d: MacroDef = { args: 0, brackets: [], options: false, optionLast: false, body: '' };
    let i = space(m.index + m[0].length);
    if (m[1] === 'let') { if (code[i] === '=') i = space(i + 1); }
    else if (m[1].endsWith('DocumentCommand')) {
      const end = code[i] === '{' ? groupEnd(code, i) : -1;
      if (end < 0) continue;
      readSpec(code.slice(i + 1, end - 1), d);
      i = space(end);
    } else if (m[1].endsWith('def')) {
      const open = code.indexOf('{', i);
      if (open < 0) continue;
      // `[#1]#2`: what stands in brackets is no braced argument
      const plain = code.slice(i, open).replace(/([^\sA-Za-z0-9#])#\d([^\sA-Za-z0-9#])/g, (_, a: string, b: string) => { d.options = true; if (a !== '[') d.brackets.push([a, b]); return ''; });
      d.args = (plain.match(/#\d/g) ?? []).length;
      i = open;
    } else {
      const n = /^\[\s*(\d)\s*\]/.exec(code.slice(i, i + 20));
      if (n) { d.args = Number(n[1]); i = space(i + n[0].length); }
      const end = n && code[i] === '[' ? optionEnd(code, i) : -1;
      if (end > 0) {
        // xargs names the optional ones, [1=…,3=…]; else it is the first
        const optional = m[1].endsWith('x') ? (code.slice(i, end).match(/[[,]\s*\d\s*=/g) ?? []).length : 1;
        d.args = Math.max(0, d.args - optional);
        d.options = true;
        d.optionLast = m[1].endsWith('x');
        i = space(end);
      }
    }
    if (code[i] === '{') { const end = groupEnd(code, i); d.body = end < 0 ? '' : code.slice(i + 1, end - 1); }
    else if (code[i] === '\\') d.body = code.slice(i, controlWord(code, i).end);
    const name = m[2] ?? m[3];
    const all = into.get(name);
    if (all) all.push(d); else into.set(name, [d]);
  }
}

/** Arguments of the commands a note is commonly made of. */
const KNOWN_ARGS: Record<string, number> = {
  textcolor: 2, colorbox: 2, fcolorbox: 3, parbox: 2, marginpar: 1, marginnote: 1, footnote: 1, textbf: 1, textit: 1, textsl: 1, textsf: 1,
  texttt: 1, textsc: 1, emph: 1, underline: 1, mbox: 1, fbox: 1, hl: 1, text: 1, color: 1, '@gobble': 1, '@gobbletwo': 2, '@gobblefour': 4,
  '@firstofone': 1, '@firstoftwo': 2, '@secondoftwo': 2,
};
const LOOKS_AHEAD = /\\(?:kernel@|new@)?(?:@?ifnextchar|@ifstar|@testopt|@dblarg|futurelet|@ifnextchar)(?![A-Za-z@])/;

/** The braced arguments a call of the macro takes in all: its own, and those a
 *  command its body ends in takes from the text after it (`\textcolor{red}`). */
function argsOf(d: MacroDef, defs: ReadonlyMap<string, MacroDef[]>, known: Map<string, number>): number {
  // each command is worked out once; one that comes back to itself adds nothing
  const total = (name: string) => {
    const before = known.get(name);
    if (before !== undefined || known.size > 500) return before ?? 0;
    known.set(name, 0);
    const n = Math.max(0, ...(defs.get(name) ?? []).map((x) => argsOf(x, defs, known)));
    known.set(name, n);
    return n;
  };
  let more = 0;
  if (LOOKS_AHEAD.test(d.body)) {
    more = Math.max(...[...d.body.matchAll(/\\([A-Za-z@]+)/g)].map((m) => total(m[1])));
  } else {
    let last = '';
    let given = 0;
    for (let i = 0; i < d.body.length;) {
      const c = d.body[i];
      if (c === '\\') { const w = controlWord(d.body, i); last = w.name; given = 0; i = w.end; continue; }
      const end = c === '{' ? groupEnd(d.body, i) : c === '[' && last ? optionEnd(d.body, i) : -1;
      if (end > 0) { if (c === '{') given++; i = end; continue; }
      if (!/\s/.test(c)) last = '';
      i++;
    }
    if (last) more = Math.max(0, (KNOWN_ARGS[last] ?? total(last)) - given);
  }
  return d.args + more;
}

function noteShape(all: MacroDef[], name: string, defs: ReadonlyMap<string, MacroDef[]>): NoteShape {
  const fixedText = all.every((d) => !d.args && !d.options && !/[\\#]/.test(d.body));
  return {
    args: fixedText ? 0 : Math.max(1, ...all.map((d) => argsOf(d, defs, new Map([[name, 0]])))),
    brackets: all.flatMap((d) => d.brackets),
    optionLast: all.some((d) => d.optionLast),
  };
}

const OPT = String.raw`\s*(?:\[[^\]]*\])?\s*`;

/** What the project's TeX files, its own packages included, declare that changes what cleaning may touch. `notes: false`: without `noteArgs`. */
export function projectTex(texts: string[], opts: { notes?: boolean } = {}): ProjectTex {
  const info: ProjectTex = { commentEnv: false, verbatimEnvs: new Set(), conditionals: new Set(), noteArgs: new Map(), verbatimInputs: [] };
  const all = (re: RegExp, t: string) => [...t.matchAll(re)];
  for (const t of texts) {
    for (const m of all(/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g, t)) {
      if (m[1].split(',').map((x) => x.trim()).some((p) => p === 'comment' || p === 'verbatim')) info.commentEnv = true;
    }
    for (const m of all(/\\(?:lstnewenvironment|DefineVerbatimEnvironment|(?:re)?newtcblisting|(?:New|Renew|Declare|Provide)TCBListing)\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/g, t)) info.verbatimEnvs.add(m[1].trim());
    // \newminted{python}{…} defines pythoncode; \newminted[name]{python}{…} defines name
    for (const m of all(/\\newminted\s*(?:\[([^\]]+)\])?\s*\{([^}]+)\}/g, t)) info.verbatimEnvs.add((m[1] ?? `${m[2]}code`).trim());
    // an environment built on fancyvrb's \VerbatimEnvironment
    // its begin code must start with \VerbatimEnvironment, after blanks or `%` line ends: `{name}[n][default]{%⏎\VerbatimEnvironment…`
    for (const m of all(/\\(?:re)?newenvironment\*?\s*\{([^}]+)\}\s*(?:\[[^\]]*\]\s*)*\{(?:\s|%[^\n]*\n)*\\VerbatimEnvironment/g, t)) info.verbatimEnvs.add(m[1].trim());
    for (const m of all(/\\newif\s*\\(if[A-Za-z@]+)/g, t)) info.conditionals.add(m[1]);
    for (const m of all(new RegExp(String.raw`\\(?:lstinputlisting|verbatiminput|VerbatimInput|LVerbatimInput|BVerbatimInput)${OPT}\{([^}]+)\}`, 'g'), t)) info.verbatimInputs.push(m[1].trim());
    for (const m of all(new RegExp(String.raw`\\inputminted${OPT}\{[^}]*\}\s*\{([^}]+)\}`, 'g'), t)) info.verbatimInputs.push(m[1].trim());
  }
  if (opts.notes === false) return info;
  const defs = new Map<string, MacroDef[]>();
  for (const t of texts) macroDefs(codeOnly(t.replace(/\r\n?/g, '\n'), info.verbatimEnvs), defs);
  for (const name of NOTE_COMMANDS) { const own = defs.get(name); if (own) info.noteArgs.set(name, noteShape(own, name, defs)); }
  return info;
}
