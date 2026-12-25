import type { CompileError } from './compile.js';
import { documentFiles } from './wordcount.js';

/**
 * What TeX's own words leave out, read from the sources: which of three
 * mistakes "Missing $ inserted" is about, where an argument that never ended
 * began, where a character stands that the font lacks, and text a bare % hides.
 * A hint is only as sure as the source makes it: where it does not decide, the
 * hint names the possibilities.
 */

/** A row as the compiler sends it, with clues that are not passed on. */
export type RawError = CompileError & {
  /** The source on both sides of the point where TeX stopped, each cut to its near end. */
  near?: { before: string; after: string };
  /** The text of the argument that never ended, as TeX prints it. */
  runaway?: string;
  /** The file that ended inside the argument. */
  ended?: string;
  /** The file TeX was reading, for a row that has no line. */
  read?: string;
};

type Read = (path: string) => string | null;

/** The line without its comment. */
const code = (line: string) => line.replace(/^((?:[^\\%]|\\.)*)%.*$/, '$1');
const blank = (line: string | undefined) => line === undefined || line.trim() === '';
const places = (lines: number[]) => (lines.length === 1 ? `line ${lines[0]}` : `lines ${lines.length > 3 ? `${lines.slice(0, 3).join(', ')} and more` : `${lines.slice(0, -1).join(', ')} and ${lines.at(-1)}`}`);

// ---- Missing $ inserted ----

export const MISSING_DOLLAR = 'A formula starts or ends where TeX did not expect it. Check three things here and just above: an _ in a name needs a backslash (\\_), a formula needs a $ at both ends, and a formula must not contain an empty line.';

const DISPLAY = 'equation|displaymath|math|eqnarray|align|alignat|flalign|gather|multline';
/** Commands that only work in a formula. */
const MATH_ONLY = /^\\(?:alpha|beta|gamma|delta|(?:var)?epsilon|zeta|eta|(?:var)?theta|iota|kappa|lambda|mu|nu|xi|(?:var)?pi|(?:var)?rho|(?:var)?sigma|tau|upsilon|(?:var)?phi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega|leq?|geq?|neq?|approx|equiv|sim|simeq|propto|times|cdot|pm|mp|div|ast|circ|infty|partial|nabla|sum|prod|int|in|notin|subseteq?|cup|cap|forall|exists|(?:left|right|Left|Right|leftright)arrow|to|mapsto|ll|gg|langle|rangle|ell|hbar)$/;

/** An unfinished formula in some lines: what opened it and where (0-based), or null. */
function openFormula(lines: string[], from: number, to: number): { by: string; close: RegExp; at: number } | null {
  let open: { by: string; close: RegExp; at: number } | null = null;
  const token = new RegExp(`\\\\begin\\{(${DISPLAY})(\\*?)\\}|\\\\end\\{(?:${DISPLAY})\\*?\\}|\\\\[[\\]]|\\\\.`, 'g');
  for (let i = from; i < to; i++) {
    for (const m of code(lines[i]).matchAll(token)) {
      if (m[1]) open = { by: `\\end{${m[1]}${m[2]}}`, close: new RegExp(`\\\\end\\{${m[1]}${m[2] ? '\\*' : ''}\\}`), at: i };
      else if (m[0] === '\\[') open = { by: '\\]', close: /(?:^|[^\\])\\\]/, at: i };
      else if (m[0] === '\\]' || m[0].startsWith('\\end')) open = null;
    }
  }
  return open;
}

/** The $ and $$ signs in some lines, as 0-based line numbers. */
function dollars(lines: string[], from: number, to: number): { single: number[]; double: number[] } {
  const single: number[] = [], double: number[] = [];
  for (let i = from; i < to; i++) {
    for (const m of code(lines[i]).matchAll(/\\.|\$\$?/g)) if (m[0] === '$') single.push(i); else if (m[0] === '$$') double.push(i);
  }
  return { single, double };
}

interface Trouble { file: string; from: number; to: number; line: number }

function missingDollar(e: RawError, text: string | null, earlier: Trouble[]): { hint: string; trouble?: Trouble } {
  const lines = text?.split(/\r?\n/);
  if (!lines || e.line == null || !e.near || !e.file || e.line > lines.length + 1) return { hint: MISSING_DOLLAR };
  const at = e.line - 1;
  const { before, after } = e.near;
  // The file may have changed since TeX read it.
  const tail = before.replace(/^\.\.\./, '').trim().slice(-20);
  if (tail && !(lines[at] ?? '').includes(tail)) return { hint: MISSING_DOLLAR };

  const atEnd = !tail && blank(lines[at]);
  let from = at;
  while (from > 0 && !blank(lines[from - 1]) && !/\\begin\{document\}/.test(code(lines[from - 1]))) from--;
  let to = at;
  while (to < lines.length && !blank(lines[to]) && !/\\end\{document\}/.test(code(lines[to]))) to++;
  const trouble: Trouble = { file: e.file, from, to, line: e.line };
  const after$ = (line: number) => ({ hint: `This follows from “Missing $ inserted” at line ${line}. Repair that one first.` });
  const before$ = earlier.find((t) => t.file === e.file && t.from <= at && t.to >= from);

  const script = /([_^])$/.exec(tail)?.[1];
  const inBroken = before$ && before$.to > before$.line; // inside a formula that an empty line broke
  if (before$ && (!script || (inBroken && at > before$.line - 1))) return after$(before$.line);

  const { single, double } = dollars(lines, from, to);
  if (atEnd) {
    const open = openFormula(lines, from, at);
    if (open) {
      let end = at;
      while (end < lines.length && end < at + 60 && !open.close.test(code(lines[end]))) end++;
      if (end < lines.length && end < at + 60) {
        return { hint: `There is an empty line inside the formula that starts in line ${open.at + 1}. Delete the empty line.`, trouble: { ...trouble, to: end } };
      }
      return { hint: `The formula that starts in line ${open.at + 1} is still open at this empty line. Add ${open.by} where it ends, or delete the empty line if the formula goes on below.`, trouble };
    }
    let next = at;
    while (next < lines.length && blank(lines[next])) next++;
    let nextEnd = next;
    while (nextEnd < lines.length && !blank(lines[nextEnd])) nextEnd++;
    const below = dollars(lines, next, nextEnd);
    const odd = double.length % 2 ? '$$' : single.length % 2 ? '$' : null;
    if (odd) {
      const signs = odd === '$' ? single : double;
      const start = signs.length === 1 ? `The formula that starts in line ${signs[0] + 1}` : `One of the formulas in ${from + 1 === at ? `line ${at}` : `lines ${from + 1}–${at}`}`;
      if ((odd === '$' ? below.single : below.double).length % 2) {
        return { hint: `${start} has no closing ${odd} before this empty line. If it goes on below, delete the empty line. If it ends above, add the missing ${odd} there.`, trouble: { ...trouble, to: nextEnd } };
      }
      return { hint: `${start} lacks a ${odd}. Add the ${odd} where the formula ${signs.length === 1 ? 'ends' : 'starts or ends'}.`, trouble };
    }
    return { hint: MISSING_DOLLAR, trouble };
  }

  if (single.length % 2) {
    return { hint: `A formula in this paragraph (${from + 1 === to ? `line ${to}` : `lines ${from + 1}–${to}`}) lacks its $: the paragraph has an odd number of $ signs. Add the missing one.`, trouble };
  }
  if (script) {
    // \alpha_ is a formula; a_{…} may be either
    const left = /(\\?)([A-Za-z0-9]+(?:\\?[_-][A-Za-z0-9]+)*)[_^]$/.exec(tail);
    const right = /^(?:\{([^{}\s$]+)\}|(\\[A-Za-z]+)|([A-Za-z0-9]+(?:_[A-Za-z0-9]+)*))/.exec(after);
    const char = script === '_' ? '\\_' : '\\^{}';
    if (left && !left[1] && right?.[3] && /[A-Za-z]{2}[0-9]*$/.test(left[2]) && /^[A-Za-z]{2}/.test(right[3])) {
      const fixed = `${left[2]}${char}${right[3].replace(/_/g, '\\_')}`;
      return { hint: `“${left[2]}${script}${right[3]}” reads like a name. In text, a name needs a backslash before the ${script}: write ${fixed}.`, trouble };
    }
    const low = right && (right[1] ?? right[2] ?? right[3]);
    const formula = left && low && !/[_-]/.test(left[2]) ? `$${left[1]}${left[2]}${script}${low.length > 1 && !low.startsWith('\\') ? `{${low}}` : low}$` : null;
    return { hint: `This ${script} stands outside a formula. If it belongs to a formula, put the whole formula in $…$${formula ? `, for example ${formula}` : ''}. If it belongs to a name, write ${char} instead of ${script}.`, trouble };
  }
  const command = /\\[A-Za-z]+$/.exec(tail)?.[0];
  if (command && MATH_ONLY.test(command)) return { hint: `${command} only works in a formula. Put the whole formula in $…$.`, trouble };
  return { hint: MISSING_DOLLAR, trouble };
}

// ---- an argument that never ended ----

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The lines (1-based) where the text TeX prints for an open argument begins, brace included. */
function openings(text: string, runaway: string): number[] {
  // Words up to the first command: TeX prints those with other spaces, and an empty line as \par.
  const words = runaway.replace(/^\{/, '').replace(/\\ETC\.$/, '').split('\\')[0].trim().split(/\s+/).filter(Boolean);
  // the last word may be cut
  if (words.length > 2) words.pop();
  if (words.join(' ').length < 6) return [];
  const re = new RegExp(`\\{\\s*${words.map(escaped).join('(?:\\s|%[^\\n]*\\n)+')}`, 'g');
  return [...text.matchAll(re)].map((m) => text.slice(0, m.index).split('\n').length);
}

/** The lines (1-based) of the { that no } closes. */
function unclosed(text: string): number[] {
  const open: number[] = [];
  text.split('\n').forEach((line, i) => {
    for (const m of code(line).matchAll(/\\.|[{}]/g)) if (m[0] === '{') open.push(i + 1); else if (m[0] === '}') open.pop();
  });
  return open;
}

function openArgument(e: RawError, read: Read, files: () => string[]): RawError {
  const noticed = e.file && e.line != null ? `${e.file}, line ${e.line}` : 'the end of the file';
  const at = (file: string, line: number, sure: boolean): RawError => {
    const source = (read(file) ?? '').split(/\r?\n/)[line - 1] ?? '';
    const words = e.runaway?.replace(/^\{/, '').trim().split(/\s+/)[0] ?? '';
    const command = [...source.matchAll(/(\\[A-Za-z]+\*?)(?:\[[^\]]*\])?\{\s*(\S*)/g)].filter((m) => !words || m[2].startsWith(words)).pop()?.[1];
    return {
      ...e, file, line, context: source.trim() || undefined,
      hint: sure
        ? `The { ${command ? `after ${command} ` : ''}in this line is never closed. Add the missing } where its text ends. TeX only noticed at ${noticed}.`
        : `Probably a { in this line is never closed: add the missing }. TeX only noticed at ${noticed}.`,
    };
  };
  const candidates = e.ended && read(e.ended) !== null ? [e.ended] : files();
  const found = e.runaway ? candidates.flatMap((file) => openings(read(file) ?? '', e.runaway!).map((line) => ({ file, line }))) : [];
  if (found.length === 1) return at(found[0].file, found[0].line, true);
  if (candidates.length === 1) {
    const open = unclosed(read(candidates[0])!);
    if (open.length === 1) return at(candidates[0], open[0], false);
    return { ...e, hint: `A { is never closed, probably in ${candidates[0]}. Look for a missing } there.` };
  }
  return { ...e, hint: 'A { is never closed, probably in a file that is read just before this line. Look for a missing } there.' };
}

// ---- characters the font lacks ----

/** Characters with nothing to see: a PDF without them has lost nothing. */
const INVISIBLE = /^[\p{Cc}\p{Cf}\p{Zs}\p{Zl}\p{Zp}\u{FE00}-\u{FE0F}]*$/u;

function missingCharacter(e: RawError, read: Read, document: () => string[], files: () => string[]): RawError {
  const char = /There is no (\S+) \(U\+/.exec(e.message)?.[1];
  if (!char) return { ...e, open: true, hint: 'The PDF leaves this character out. TeX does not say where it stands: look for a sign that is missing in the PDF.' };
  if (INVISIBLE.test(char)) return e;
  const where = (list: string[]) => list.flatMap((file) => {
    const lines = (read(file) ?? '').split('\n').flatMap((line, i) => (code(line).includes(char) ? [i + 1] : []));
    return lines.length ? [{ file, lines }] : [];
  });
  const first = where([...new Set([...(e.read ? [e.read] : []), ...document()])]);
  const found = first.length ? first : where(files());
  const text = found.slice(0, 3).map((f) => `${f.file}, ${places(f.lines)}`).join('; ') + (found.length > 3 ? '; and other files' : '');
  return {
    ...e, open: true,
    ...(found.length ? { file: found[0].file, line: found[0].lines[0] } : {}),
    hint: `The font has no “${char}”, so the PDF leaves it out${text ? ` (${text})` : ''}. Write it as a LaTeX command, or choose a font that has it with \\setmainfont (fontspec).`,
  };
}

// ---- a bare % after a number ----

/** Words that go on with a sentence after a percentage and do not begin a remark. */
const GOES_ON = /^ (?:of|in|to|and|or|from|for|with|at|by|on|than|more|less|higher|lower|larger|smaller|fewer|increase|decrease|reduction|were|was|are|had|have|did|confidence|CI)\b[ ,]/;
/** What a number names rather than counts; a comment may follow it. */
const NAMED = /(?:section|sections|table|tables|figure|figures|fig|figs|chapter|equation|eq|page|pages|line|lines|step|version|part|appendix|no|item|line)\.?[\s~]+$/i;
const AS_IS = /\\begin\{(verbatim|Verbatim|lstlisting|minted|comment|alltt|filecontents)(\*?)\}/;
const MAX_NOTES = 20;

/** Text a bare % after a number hides, only where the sentence plainly goes on behind it. */
export function hiddenByPercent(file: string, text: string): CompileError[] {
  const out: CompileError[] = [];
  const lines = text.split(/\r?\n/);
  let body = !lines.some((l) => /\\documentclass\b/.test(code(l)));
  let skipTo: string | null = null;
  for (let i = 0; i < lines.length && out.length < MAX_NOTES; i++) {
    const line = lines[i];
    if (skipTo) { if (line.includes(skipTo)) skipTo = null; continue; }
    if (!body) { body = /\\begin\{document\}/.test(code(line)); continue; }
    const seen = code(line);
    const env = AS_IS.exec(seen);
    if (env) { skipTo = `\\end{${env[1]}${env[2]}}`; continue; }
    if (/^\s*\\iffalse\b/.test(seen)) { skipTo = '\\fi'; continue; }
    if (/\\end\{document\}/.test(seen)) break;
    if (seen.length === line.length || /\\(?:verb|url|href|path|nolinkurl|lstinline|mintinline)\b/.test(seen)) continue;
    const m = /(^|[\s~(\-–—])(\d{1,3}(?:[.,]\d+)?)$/.exec(seen);
    const hidden = line.slice(seen.length + 1);
    if (!m || !GOES_ON.test(hidden)) continue;
    const lead = seen.slice(0, m.index + m[1].length);
    // running text: words before the number, on this line or the one above
    const words = `${blank(lines[i - 1]) ? '' : code(lines[i - 1])} ${lead}`.replace(/\\[A-Za-z]+/g, ' ').match(/[A-Za-z]{2,}/g) ?? [];
    if (words.length < 2 || NAMED.test(lead) || /[&=]/.test(lead)) continue;
    const rest = hidden.trim();
    out.push({
      type: 'warning', file, line: i + 1,
      message: `The PDF leaves out the rest of this line after “${m[2]}”: “${rest.length > 60 ? `${rest.slice(0, 60).trimEnd()}…` : rest}”`,
      hint: `A bare % hides everything after it. For a percent sign, write ${m[2]}\\%. If it is a comment, press Ignore.`,
    });
  }
  return out;
}

// ---- a run's rows ----

/** The rows of a run with what the sources say about them; `files` lists the project's .tex and .bib files. */
export function explain(raw: RawError[], rootFile: string, reader: Read, files: () => string[]): CompileError[] {
  const cache = new Map<string, string | null>();
  const read: Read = (p) => { if (!cache.has(p)) cache.set(p, reader(p)); return cache.get(p)!; };
  let document: string[] | null = null;
  const inDocument = () => (document ??= documentFiles(rootFile, read));
  const troubles: Trouble[] = [];
  const rows = raw.map((row): CompileError => {
    let e = row;
    if (e.type === 'error' && /^Missing \$ inserted/.test(e.message)) {
      const { hint, trouble } = missingDollar(e, e.file ? read(e.file) : null, troubles);
      if (trouble) troubles.push(trouble);
      e = { ...e, hint };
    } else if (e.type === 'error' && /^File ended while scanning (?:use|text)/.test(e.message)) e = openArgument(e, read, files);
    else if (e.type === 'warning' && e.message.startsWith('Missing character: ')) e = missingCharacter(e, read, inDocument, files);
    const { near: _near, runaway: _runaway, ended: _ended, read: _read, ...rest } = e;
    return rest;
  });
  for (const file of inDocument()) rows.push(...hiddenByPercent(file, read(file) ?? ''));
  return rows;
}
