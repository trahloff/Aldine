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
 * verbatim-like environments, \verb, \lstinline and \mintinline arguments,
 * and the URL arguments of \url, \href and \path.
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
}

export interface CleanStats {
  comments: number;
  blocks: number;
  notes: number;
  trailing: boolean;
}

/** Environments whose body TeX reads with other catcodes: nothing in them is a comment. */
const VERBATIM_ENVS = new Set([
  'verbatim', 'verbatim*', 'Verbatim', 'Verbatim*', 'BVerbatim', 'LVerbatim', 'SaveVerbatim', 'VerbatimOut',
  'lstlisting', 'minted', 'alltt', 'filecontents', 'filecontents*', 'comment*', 'pythontex', 'pycode', 'luacode', 'luacode*',
  'tcblisting', 'codebox',
]);

/** Commands whose first argument is a URL or a path, where % is a character. */
const URL_COMMANDS = new Set(['url', 'href', 'path', 'nolinkurl']);

/** Notes for the authors that the submitted paper must not carry. */
const NOTE_COMMANDS = new Set(['todo', 'todoi', 'missingfigure', 'listoftodos']);

/** Defining commands: a note command right after one of these is being defined, not used. */
const DEFINERS = /\\(?:(?:re)?newcommand|providecommand|DeclareRobustCommand|(?:New|Renew|Provide|Declare)DocumentCommand|[gex]?def|let|newrobustcmd|renewrobustcmd)\*?\s*\{?\s*$/;
/** `\let\x\todo`, `\let\x=\todo`: the note command is the value being copied. */
const LET_TARGET = /\\let\s*\\[A-Za-z@]+\s*=?\s*$/;

const isLetter = (c: string | undefined) => !!c && /[A-Za-z@]/.test(c);

/** The control word at `i` (text[i] === '\\'): its name, and where it ends. */
function controlWord(text: string, i: number): { name: string; end: number } {
  let j = i + 1;
  if (!isLetter(text[j])) return { name: text[j] ?? '', end: Math.min(j + 1, text.length) };
  while (isLetter(text[j])) j++;
  return { name: text.slice(i + 1, j), end: j };
}

/** The end (exclusive) of the balanced group opening at `i` (text[i] === '{'), or -1.
 *  Escaped braces and braces in comments do not count. */
function groupEnd(text: string, i: number): number {
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    const c = text[j];
    if (c === '\\') { j++; continue; }
    if (c === '%') { const nl = text.indexOf('\n', j); if (nl < 0) return -1; j = nl; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return j + 1; }
  }
  return -1;
}

/** The end of an optional argument opening at `i` (text[i] === '['), braces respected, or -1. */
function optionEnd(text: string, i: number): number {
  let depth = 0;
  for (let j = i + 1; j < text.length; j++) {
    const c = text[j];
    if (c === '\\') { j++; continue; }
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === ']' && depth === 0) return j + 1;
  }
  return -1;
}

const skipSpaces = (text: string, i: number) => { while (text[i] === ' ' || text[i] === '\t') i++; return i; };

/** Where a false conditional's text ends: `end` is just past its \\fi; with an
 *  \\else of the same level, what lies between `keepFrom` and `fiAt` stays. */
interface FalseBranch { end: number; keepFrom: number | null; fiAt: number }

const isConditional = (name: string) => /^if[A-Za-z]*$/.test(name) && name !== 'ifthenelse';

/**
 * The text a false \\if… starting at `from` (just after it) skips: up to its
 * \\fi, or up to an \\else of the same level, whose branch is kept. TeX skips
 * that text without verbatim catcodes, nesting on every \\if…, and so does
 * this. Null: no matching \\fi.
 */
function falseBranch(text: string, from: number): FalseBranch | null {
  let depth = 0;
  let keepFrom: number | null = null;
  for (let j = from; j < text.length; j++) {
    const c = text[j];
    if (c === '%') { const nl = text.indexOf('\n', j); if (nl < 0) return null; j = nl; continue; }
    if (c !== '\\') continue;
    const { name, end } = controlWord(text, j);
    if (isConditional(name)) depth++;
    else if (name === 'fi') {
      if (depth === 0) return { end, keepFrom, fiAt: j };
      depth--;
    } else if (name === 'else' && depth === 0 && keepFrom === null) keepFrom = end;
    j = end - 1;
  }
  return null;
}

export function cleanTex(text: string, opts: CleanOptions = {}): { text: string; stats: CleanStats } {
  const stats: CleanStats = { comments: 0, blocks: 0, notes: 0, trailing: false };
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const src = text.replace(/\r\n?/g, '\n');
  let out = '';
  let i = 0;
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
    const c = src[i];
    if (c === '%') {
      stats.comments++;
      const nl = src.indexOf('\n', i);
      const lineEnd = nl < 0 ? src.length : nl;
      if (lineBlank()) { i = dropLine(i); continue; }
      const kept = lineSoFar();
      if (/[ \t]$/.test(kept)) out = out.slice(0, out.length - kept.length) + kept.replace(/[ \t]+$/, '');
      else out += '%';
      i = lineEnd;
      continue;
    }
    if (c !== '\\') { out += c; i++; continue; }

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
      if (VERBATIM_ENVS.has(env)) {
        const endTag = `\\end{${env}}`;
        const stop = src.indexOf(endTag, close);
        const to = stop < 0 ? src.length : stop + endTag.length;
        out += src.slice(i, to);
        i = to;
        continue;
      }
    }
    if (name === 'end' && src.startsWith('{document}', end)) {
      const to = end + '{document}'.length;
      out += src.slice(i, to);
      const rest = src.slice(to);
      if (rest.trim()) stats.trailing = true;
      out += '\n';
      i = src.length;
      continue;
    }
    // \verb|…| and \verb*|…|; \lstinline and \mintinline with a delimiter or a group
    if (name === 'verb' || name === 'lstinline' || name === 'mintinline') {
      let j = end;
      if (name === 'verb' && src[j] === '*') j++;
      if (name === 'mintinline') { if (src[j] === '[') { const o = optionEnd(src, j); if (o > 0) j = o; } if (src[j] === '{') { const g = groupEnd(src, j); if (g > 0) j = g; } }
      if (name === 'lstinline' && src[j] === '[') { const o = optionEnd(src, j); if (o > 0) j = o; }
      const delim = src[j];
      let to = -1;
      if (delim === '{' && name !== 'verb') { const close = src.indexOf('}', j + 1); to = close < 0 ? -1 : close + 1; }
      else if (delim && delim !== '\n' && !isLetter(delim)) { const close = src.indexOf(delim, j + 1); to = close < 0 ? -1 : close + 1; }
      if (to > 0 && !src.slice(j, to).includes('\n')) { out += src.slice(i, to); i = to; continue; }
    }
    if (URL_COMMANDS.has(name)) {
      const j = skipSpaces(src, end);
      if (src[j] === '{') {
        // the URL argument is read verbatim: no escapes, braces only nest
        let depth = 0, k = j;
        for (; k < src.length; k++) { if (src[k] === '{') depth++; else if (src[k] === '}' && --depth === 0) break; }
        if (k < src.length) { out += src.slice(i, k + 1); i = k + 1; continue; }
      }
    }
    // \iffalse … \fi and \if0 … \fi that begin a line: a block switched off
    if ((name === 'iffalse' || (name === 'if' && src[end] === '0' && /[\s%]/.test(src[end + 1] ?? '\n'))) && lineBlank()) {
      const from = name === 'if' ? end + 1 : end;
      const b = falseBranch(src, from);
      if (b) {
        stats.blocks++;
        if (b.keepFrom === null) { i = afterRemoval(b.end); continue; }
        // keep the \else branch, drop the \fi
        const kept = cleanTex(src.slice(b.keepFrom, b.fiAt), opts);
        stats.comments += kept.stats.comments; stats.blocks += kept.stats.blocks; stats.notes += kept.stats.notes;
        out += kept.text.replace(/^[ \t]*\n/, '');
        i = afterRemoval(b.end);
        continue;
      }
    }
    if (opts.notes && NOTE_COMMANDS.has(name) && !DEFINERS.test(out) && !LET_TARGET.test(out)) {
      let j = skipSpaces(src, end);
      if (src[j] === '[') { const o = optionEnd(src, j); j = o > 0 ? skipSpaces(src, o) : -1; }
      let to = -1;
      if (name === 'listoftodos') to = j;
      else if (j >= 0 && src[j] === '{') to = groupEnd(src, j);
      if (to > 0) {
        stats.notes++;
        i = afterRemoval(to);
        continue;
      }
    }
    // any other control sequence goes as a unit, so \% and \\ are never split
    out += src.slice(i, end);
    i = end;
  }
  return { text: eol === '\n' ? out : out.replace(/\n/g, eol), stats };
}

/** Whether `texts` load a package that makes \begin{comment} a block to drop. */
export function loadsCommentPackage(texts: string[]): boolean {
  const re = /\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g;
  for (const t of texts) {
    for (const m of t.matchAll(re)) {
      if (m[1].split(',').map((s) => s.trim()).some((p) => p === 'comment' || p === 'verbatim')) return true;
    }
  }
  return false;
}
