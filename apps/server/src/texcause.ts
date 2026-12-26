import type { CompileError } from './compile.js';
import { documentFiles } from './wordcount.js';

/**
 * What TeX's own words leave out, read from the sources: which of three
 * mistakes "Missing $ inserted" is about, where an argument that never ended
 * began, where a character stands that the font lacks, and text a bare % hides.
 * A hint gives one instruction only where the source rules out the others;
 * everywhere else it names the possibilities. Followed to the letter, a hint
 * must never lead to a run without errors that prints something else than meant.
 *
 * The sources are anyone's text: each file is split once, only the first rows
 * of a kind are looked into, and no pattern may read on from every place it
 * could begin at. explainrun.ts ends what takes long all the same.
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

/** How many rows of a kind are looked up in the sources; the rest get the general hint. */
const MAX_LOOKED_UP = 20;
/** How much of a project is read for one run, in characters. */
const MAX_READ = 6_000_000;
/** A longer paragraph is none that a hint could point into. */
const MAX_PARAGRAPH = 400;

const blank = (line: string | undefined) => line === undefined || line.trim() === '';
const places = (lines: number[]) => (lines.length === 1 ? `line ${lines[0]}` : `lines ${lines.length > 3 ? `${lines.slice(0, 3).join(', ')} and more` : `${lines.slice(0, -1).join(', ')} and ${lines.at(-1)}`}`);

// ---- the sources ----

/** What a document defines to print code: environments, and characters that work as \verb does. */
interface Own { envs: Set<string>; short: string }

interface Source {
  lines: string[];
  /** The lines without comments and text that is left out. */
  code: string[];
  /** The same, with blanks for code and addresses, whose signs mean nothing to TeX. */
  markup: string[];
  /** Whether the line is, in part at least, inside an environment for code. */
  asIs: boolean[];
}

const AS_IS = ['verbatim', 'Verbatim', 'BVerbatim', 'LVerbatim', 'lstlisting', 'minted', 'alltt', 'tcblisting'];
const LEFT_OUT = ['comment', 'filecontents'];
const starred = (names: Iterable<string>) => [...names].flatMap((n) => [n, `${n}*`]);
/** The most text one \verb or \url takes, so that a line full of open ones stays cheap. */
const MAX_INLINE = 2000;

export function ownCode(texts: string[]): Own {
  const envs = new Set<string>();
  let short = '';
  for (const text of texts) {
    for (const m of text.matchAll(/\\(?:lstnewenvironment|(?:Define|Custom|Recustom)VerbatimEnvironment|(?:re)?newtcblisting|(?:New|Declare|Renew)TCBListing)\s*(?:\[[^[\]\n]*\]\s*)?\{([A-Za-z@]+)\*?\}/g)) envs.add(m[1]);
    for (const m of text.matchAll(/\\newminted\s*(?:\[([^[\]\n]+)\]\s*)?\{([^{}\n]+)\}/g)) envs.add(m[1] ?? `${m[2]}code`);
    for (const m of text.matchAll(/\\(?:re)?newenvironment\s*\{([A-Za-z@]+)\*?\}[\s\S]{0,200}?\\(?:verbatim|Verbatim|VerbatimEnvironment|lstlisting|minted)\b/g)) envs.add(m[1]);
    for (const m of text.matchAll(/\\(?:MakeShortVerb|DefineShortVerb|lstMakeShortInline)\*?\s*(?:\[[^[\]\n]*\]\s*)?(?:\{\\?(.)\}|\\(.))/g)) short += m[1] ?? m[2];
  }
  return { envs, short };
}

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const inClass = (s: string) => s.replace(/[\]\\^-]/g, '\\$&');

/** The } of each { in a line, by place: read once for all that stand in it. */
function closings(line: string): Map<number, number> {
  const ends = new Map<number, number>(), open: number[] = [];
  for (const m of line.matchAll(/\\.|[{}]/g)) {
    if (m[0] === '{') open.push(m.index);
    else if (m[0] === '}' && open.length) ends.set(open.pop()!, m.index);
  }
  return ends;
}

/** Where the text ends that an inline command for code or an address takes, or -1. */
function inlineEnd(line: string, name: string, from: number, ends: () => Map<number, number>): number {
  let p = from;
  const near = line.slice(from, from + MAX_INLINE);
  const option = /^\[[^[\]]*\]/.exec(near);
  if (option && name !== 'verb') p += option[0].length;
  if (name === 'mintinline') { const lang = /^\{[^{}]*\}/.exec(line.slice(p, p + 100)); if (lang) p += lang[0].length; }
  const by = line[p];
  if (by === undefined || /[\sA-Za-z*]/.test(by)) return -1;
  if (by !== '{' || name === 'verb') {
    const end = name === 'href' ? -1 : line.slice(p + 1, p + 1 + MAX_INLINE).indexOf(by);
    return end < 0 ? -1 : p + 1 + end + 1;
  }
  const end = ends().get(p);
  return end === undefined || end - p > MAX_INLINE ? -1 : end + 1;
}

function split(text: string, own: Own): Source {
  const lines = text.split(/\r?\n/);
  const code: string[] = [], markup: string[] = [], asIs: boolean[] = [];
  const envs = new Set(starred([...AS_IS, ...LEFT_OUT, ...own.envs]));
  const sign = new RegExp(`\\\\([A-Za-z]+)\\*?(?:\\{([A-Za-z@]+\\*?)\\})?|\\\\.|%${own.short ? `|[${inClass(own.short)}]` : ''}`, 'g');
  let end: string | null = null, printed = true;
  for (const line of lines) {
    let at = 0, c = '', m = '', inside = false;
    let braces: Map<number, number> | null = null;
    const ends = () => (braces ??= closings(line));
    const first = line.search(/\S/);
    /** Takes the line up to `to`: as it is, or without its signs, or not at all. */
    const take = (to: number, how: 'markup' | 'code' | 'nothing') => {
      const part = line.slice(at, to), gap = how === 'markup' ? part : ' '.repeat(part.length);
      c += how === 'nothing' ? gap : part;
      m += gap;
      at = to;
    };
    while (at < line.length || end) {
      if (end) {
        inside = true;
        const stop = line.indexOf(end, at);
        take(stop < 0 ? line.length : stop, printed ? 'code' : 'nothing');
        if (stop < 0) break;
        take(stop + end.length, 'markup');
        end = null;
        continue;
      }
      sign.lastIndex = at;
      let comment = false;
      for (let t = sign.exec(line); t; t = sign.exec(line)) {
        if (t[0] === '%') { take(t.index, 'markup'); comment = true; break; }
        if (t[1] === 'begin' && t[2] && envs.has(t[2])) {
          take(t.index + t[0].length, 'markup');
          end = `\\end{${t[2]}}`;
          printed = !LEFT_OUT.includes(t[2].replace('*', ''));
          break;
        }
        if (t[1] === 'iffalse' && t.index === first) { take(t.index + t[0].length, 'markup'); end = '\\fi'; printed = false; break; }
        const isShort = t[1] === undefined && t[0].length === 1;
        const name = isShort ? 'verb' : t[1];
        if (!name || !/^(?:verb|Verb|lstinline|mintinline|url|path|nolinkurl|href)$/.test(name)) continue;
        const from = isShort ? t.index : t.index + 1 + name.length + (line[t.index + 1 + name.length] === '*' ? 1 : 0);
        const to = inlineEnd(line, name, from, ends);
        if (to < 0) { sign.lastIndex = Math.max(from, t.index + 1); continue; }
        take(from, 'markup');
        take(to, 'code');
        sign.lastIndex = to;
      }
      if (comment) break;
      if (!end) take(line.length, 'markup');
    }
    code.push(c); markup.push(m); asIs.push(inside);
  }
  return { lines, code, markup, asIs };
}

// ---- Missing $ inserted ----

export const MISSING_DOLLAR = 'A formula starts or ends where TeX did not expect it. Check four things here and just above: an _ in a name needs a backslash (\\_), a dollar sign in an amount of money needs one too (\\$), a formula needs a $ at both ends, and a formula must not contain an empty line.';

const DISPLAY = 'equation|displaymath|math|eqnarray|align|alignat|flalign|gather|multline';
/** Environments that belong inside a formula. */
const IN_FORMULA = 'array|[pbBvV]?matrix|smallmatrix|[dr]?cases|split|aligned|alignedat|gathered|multlined|subarray';
/** What does not stand in a formula, so the one before it must have ended. */
const NOT_IN_FORMULA = new RegExp(`\\\\begin\\{(?!(?:${IN_FORMULA})\\*?\\})|\\\\end\\{(?!(?:${IN_FORMULA})\\*?\\})|\\\\[[(]|\\$|\\\\(?:part|chapter|(?:sub)*section|(?:sub)?paragraph|item|caption|footnote|input|include|bibliography)\\b`);
/** Two words in a row, or as much of a script without spaces: prose, which a formula prints as one word. */
const PROSE = /(?<!\p{L})\p{L}{2,}[ ,;]+\p{L}{2,}|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]{3,}/u;
/** The longest name a hint repeats. */
const MAX_NAME = 200;
const wordsOnly = (line: string) => line.replace(/\\(?:inter)?(?:text\w*|mbox|label|tag|ref|eqref|operatorname|mathrm|cite)\*?\{[^{}]*\}/g, '=').replace(/\\[A-Za-z]+/g, '=');
/** Commands that only work in a formula. */
const MATH_ONLY = /^\\(?:alpha|beta|gamma|delta|(?:var)?epsilon|zeta|eta|(?:var)?theta|iota|kappa|lambda|mu|nu|xi|(?:var)?pi|(?:var)?rho|(?:var)?sigma|tau|upsilon|(?:var)?phi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega|leq?|geq?|neq?|approx|equiv|sim|simeq|propto|times|cdot|pm|mp|div|ast|circ|infty|partial|nabla|sum|prod|int|in|notin|subseteq?|cup|cap|forall|exists|(?:left|right|Left|Right|leftright)arrow|to|mapsto|ll|gg|langle|rangle|ell|hbar)$/;

/** An unfinished formula in some lines: what closes it and where it began (0-based), or null. */
function openFormula(markup: string[], from: number, to: number): { by: string; at: number } | null {
  let open: { by: string; at: number } | null = null;
  const token = new RegExp(`\\\\begin\\{((?:${DISPLAY})\\*?)\\}|\\\\end\\{(?:${DISPLAY})\\*?\\}|\\\\.`, 'g');
  for (let i = from; i < to; i++) {
    for (const m of markup[i].matchAll(token)) {
      if (m[1]) open = { by: `\\end{${m[1]}}`, at: i };
      else if (m[0] === '\\[' || m[0] === '\\(') open = { by: m[0] === '\\[' ? '\\]' : '\\)', at: i };
      else if (m[0] === '\\]' || m[0] === '\\)' || m[0].startsWith('\\end')) open = null;
    }
  }
  return open;
}

/** The line (0-based) that ends the open formula, where all between can be part of it; else null. */
function formulaGoesOn(markup: string[], open: { by: string; at: number }, gap: number): number | null {
  for (let i = open.at; i < Math.min(markup.length, gap + 60); i++) {
    const own = i > gap ? markup[i].indexOf(open.by) : -1;
    let part = own < 0 ? markup[i] : markup[i].slice(0, own);
    if (i === open.at) part = part.slice(part.search(/\\begin\{|\\[[(]/)).replace(/^\\(?:begin\{[^{}]*\}|.)/, '');
    if ((i > gap && NOT_IN_FORMULA.test(part)) || PROSE.test(wordsOnly(part))) return null;
    if (own >= 0) return i;
  }
  return null;
}

/** The $ and $$ signs in some lines, as 0-based line numbers. */
function dollars(markup: string[], from: number, to: number): { single: number[]; double: number[] } {
  const single: number[] = [], double: number[] = [];
  for (let i = from; i < to; i++) {
    for (const m of markup[i].matchAll(/\\.|\$\$?/g)) if (m[0] === '$') single.push(i); else if (m[0] === '$$') double.push(i);
  }
  return { single, double };
}

/** A $ before a number with words behind it: an amount of money rather than a formula. */
function amount(markup: string[], from: number, to: number): string | null {
  for (let i = from; i < to; i++) {
    const m = /(?:^|[^\\$])(\$\d[\d.,]*)(?=\s+\p{L}{2}|\s*$|[;:)])/u.exec(markup[i]);
    if (m) return m[1].replace(/[.,]$/, '');
  }
  return null;
}

/** Endings of file names. */
const FILE_END = /^\.(?:csv|tsv|txt|tex|bib|sty|cls|dat|data|json|xml|ya?ml|xlsx?|ods|docx?|pdf|png|jpe?g|svg|eps|tiff?|py|ipynb|[rR]|m|jl|sh|c|cpp|h|js|ts|md|log|zip|gz|nc|h5|shp|geojson)\b/;
/** One letter behind a dot may as well be a sentence without its space. */
const MAYBE_END = /^\.\p{L}$/u;

/** The \) or \] that comes next in a paragraph without an opening one before it, or null. */
function onlyEnd(markup: string[], at: number, stop: number, to: number): string | null {
  for (let i = at; i < to; i++) {
    for (const m of markup[i].slice(i === at ? stop : 0).matchAll(/\\.|\$/g)) if (/^(?:\\[()[\]]|\$)$/.test(m[0])) return /[)\]]/.test(m[0]) ? m[0] : null;
  }
  return null;
}

interface Trouble { file: string; from: number; to: number; line: number }

function missingDollar(e: RawError, src: Source | null, earlier: Trouble[]): { hint: string; trouble?: Trouble } {
  if (!src || e.line == null || !e.near || !e.file || e.line > src.lines.length + 1) return { hint: MISSING_DOLLAR };
  const { lines, markup } = src;
  const at = e.line - 1;
  const line = lines[at] ?? '';
  const before = e.near.before.replace(/^\.\.\./, '').trim();
  // The file may have changed since TeX read it.
  let stop = 0;
  if (before) {
    const read = [before, before.slice(-20)].find((t) => line.includes(t));
    if (read === undefined) return { hint: MISSING_DOLLAR };
    stop = line.indexOf(read) + read.length;
  }

  const atEnd = !before && blank(lines[at]);
  let from = at;
  while (from > 0 && at - from < MAX_PARAGRAPH && !blank(lines[from - 1]) && !/\\begin\{document\}/.test(markup[from - 1])) from--;
  let to = at;
  while (to < lines.length && to - at < MAX_PARAGRAPH && !blank(lines[to]) && !/\\end\{document\}/.test(markup[to])) to++;
  const trouble: Trouble = { file: e.file, from, to, line: e.line };
  if (at - from >= MAX_PARAGRAPH || to - at >= MAX_PARAGRAPH) return { hint: MISSING_DOLLAR, trouble };
  const before$ = earlier.find((t) => t.file === e.file && t.from <= at && t.to >= from);

  const script = /[_^]$/.exec(before)?.[0];
  const inBroken = before$ && before$.to > before$.line; // inside a formula that an empty line broke
  if (before$ && (!script || (inBroken && at > before$.line - 1))) {
    return { hint: `This follows from “Missing $ inserted” at line ${before$.line}. Repair that one first.` };
  }

  const { single, double } = dollars(markup, from, to);
  const here = to <= from + 1 ? `line ${from + 1}` : `lines ${from + 1}–${to}`;
  const money = amount(markup, from, to);
  if (atEnd) {
    const open = openFormula(markup, from, at);
    if (open) {
      const end = formulaGoesOn(markup, open, at);
      if (end !== null) {
        const gaps = lines.slice(at, end).filter(blank).length;
        return { hint: `There is an empty line inside the formula that starts in line ${open.at + 1}. Delete ${gaps > 1 ? 'every empty line in it' : 'the empty line'}.`, trouble: { ...trouble, to: end } };
      }
      return { hint: `The formula that starts in line ${open.at + 1} is still open at this empty line. If it ends above, add ${open.by} there. If it goes on below, delete the empty line.`, trouble };
    }
    const odd = double.length % 2 ? '$$' : single.length % 2 ? '$' : null;
    if (odd) {
      let next = at;
      while (next < lines.length && blank(lines[next])) next++;
      let nextEnd = next;
      while (nextEnd < lines.length && nextEnd - next < MAX_PARAGRAPH && !blank(lines[nextEnd])) nextEnd++;
      const below = dollars(markup, next, nextEnd);
      const goesOn = (odd === '$' ? below.single : below.double).length % 2 === 1;
      const signs = odd === '$' ? single : double;
      const what = signs.length === 1 ? `The ${odd} in line ${signs[0] + 1} has no partner before this empty line.` : `There is an odd number of ${odd} signs in ${here}.`;
      const ways = [
        signs.length === 1 ? `If a formula starts or ends there, add ${odd} at its other end.` : `If a formula lacks its ${odd}, add it.`,
        ...(goesOn ? ['If the formula goes on below, delete the empty line.'] : []),
        ...(odd === '$' ? [`If ${money ? `the $ in ${money}` : signs.length === 1 ? 'it' : 'one of them'} is a dollar sign, as in an amount of money, write \\$.`] : []),
      ];
      return { hint: `${what} ${ways.join(' ')}`, trouble: goesOn ? { ...trouble, to: nextEnd } : trouble };
    }
    return { hint: MISSING_DOLLAR, trouble };
  }

  const end = onlyEnd(markup, at, stop, to);
  const start = end === '\\)' ? '\\(' : '\\[';
  const also = [
    ...(single.length % 2 ? [`There is an odd number of $ signs in ${here}: if the formula has a $ at one end already, add only the other.`] : []),
    ...(money ? [`If the $ in ${money} is a dollar sign, write \\$ there.`] : []),
  ].map((t) => ` ${t}`).join('');
  // what to do about a formula, for a sentence that goes on behind it
  const enclose = end ? `If the ${end} behind it ends this formula, add the missing ${start} where the formula begins. If not, put the whole formula in $…$` : 'Put the whole formula in $…$';
  if (script) {
    const left = /(\\?)([\p{L}\d]+(?:(?:\\_|[_-])[\p{L}\d]+)*)[_^]$/u.exec(line.slice(Math.max(0, stop - MAX_NAME), stop));
    const right = /^(?:\{([^{}\s$]+)\}|(\\[A-Za-z]+)|([\p{L}\d]+(?:_[\p{L}\d]+)*))/u.exec(line.slice(stop, stop + MAX_NAME));
    const char = script === '_' ? '\\_' : '\\^{}';
    const low = right && (right[1] ?? right[2] ?? right[3]);
    const formula = left && low && !/[_-]/.test(left[2]) ? `$${left[1]}${left[2]}${script}${[...low].length > 1 && !low.startsWith('\\') ? `{${low}}` : low}$` : null;
    if (left && !left[1] && right?.[3] && /\p{L}{2}\d*$/u.test(left[2]) && /^\p{L}{2}/u.test(right[3])) {
      const ending = FILE_END.exec(line.slice(stop + right[3].length))?.[0] ?? '';
      const fixed = `${left[2].replace(/(\\?)_/g, '\\_')}${char}${right[3].replace(/_/g, '\\_')}${ending}`;
      const name = `“${left[2].replace(/\\_/g, '_')}${script}${right[3]}${ending}”`;
      // TeX takes no second _ in a formula either
      if ((ending && !MAYBE_END.test(ending)) || left[2].includes('_') || right[3].includes('_')) return { hint: `${name} is a name. In text, a name needs a backslash before the ${script}: write ${fixed}.${also}`, trouble };
      return { hint: `${name} reads like a name. In text, a name needs a backslash before the ${script}: write ${fixed}. If it is a formula, ${end ? `it lacks its ${start}: add that where it begins` : `write ${formula ? formula + ending : 'it between two $ signs'} instead`}.${also}`, trouble };
    }
    return { hint: `This ${script} stands outside a formula. ${end ? enclose : 'If it belongs to a formula, put the whole formula in $…$'}${formula && !end ? `, for example ${formula}` : ''}. If it belongs to a name, write ${char} instead of ${script}.${also}`, trouble };
  }
  const command = /\\[A-Za-z]+$/.exec(before)?.[0];
  if (command && MATH_ONLY.test(command)) return { hint: `${command} only works in a formula. ${enclose}.${also}`, trouble };
  if (single.length % 2) {
    return { hint: `There is an odd number of $ signs in ${here}. If a formula lacks its $, add it. If ${money ? `the $ in ${money}` : 'one of them'} is a dollar sign, as in an amount of money, write \\$. If the text here has an _ in a name, write \\_.`, trouble };
  }
  return { hint: MISSING_DOLLAR, trouble };
}

// ---- an argument that never ended ----

const NEVER_CLOSED = 'A { is never closed, probably in a file that is read just before this line. Look for a missing } there, or for a % that hides one: a percent sign is written \\%.';

/** The text of the file, and where in it TeX's words for an open argument begin, brace included: two at most, as only one place can be named. */
function openings(src: Source, runaway: string): { text: string; words: string; at: number[] } {
  // Words up to the first command: TeX prints those with other spaces, and an empty line as \par.
  const words = runaway.replace(/^\{/, '').replace(/\\ETC\.$/, '').split('\\')[0].trim().split(/\s+/).filter(Boolean);
  // the last word may be cut
  if (words.length > 2) words.pop();
  const text = src.markup.join('\n'), at: number[] = [];
  if (words.join(' ').length >= 6) {
    const re = new RegExp(`\\{\\s*${words.map(escaped).join('\\s+')}`, 'g');
    for (let m = re.exec(text); m && at.length < 2; m = re.exec(text)) at.push(m.index);
  }
  return { text, words: words.slice(0, 3).join(' '), at };
}

/** The { that no } closes; line and column 0-based. */
function unclosed(src: Source): Array<{ line: number; column: number }> {
  const open: Array<{ line: number; column: number }> = [];
  src.markup.forEach((text, line) => {
    for (const m of text.matchAll(/\\.|[{}]/g)) if (m[0] === '{') open.push({ line, column: m.index }); else if (m[0] === '}') open.pop();
  });
  return open;
}

/**
 * What to do where a brace or a % behind an open { may be the cause, or ''. In an
 * argument every bare % begins a comment, also one in an address or in code,
 * which the pages would show without it.
 */
function behindBrace({ lines }: Source, line: number, column: number): string {
  const percent = (text: string, from: number) => { for (const m of text.slice(from).matchAll(/\\.|%/g)) if (m[0] === '%') return from + m.index; return -1; };
  const own = percent(lines[line], column + 1);
  let at = own, i = line;
  if (own < 0 || !lines[line].includes('}', own)) {
    for (let k = line + 1; k < lines.length && k - line < MAX_PARAGRAPH && !blank(lines[k]); k++) {
      const p = percent(lines[k], 0);
      if (p >= 0 && lines[k].includes('}', p)) { at = p; i = k; break; }
    }
  }
  if (at < 0) {
    const signs = lines[line].slice(column + 1).match(/\\[\\{}]/g) ?? [];
    return signs.filter((t) => t === '\\}').length > signs.filter((t) => t === '\\{').length ? ' If the \\} in this line is meant to close it, delete its backslash. If not, add the missing } where its text ends.' : '';
  }
  const inside = /\\(url|nolinkurl|href|path|[vV]erb|lstinline|mintinline)\b[^\s}]*$/.exec(lines[i].slice(Math.max(0, at - MAX_NAME), at))?.[1];
  const sign = !inside || inside === 'href' ? 'If it is a percent sign, write \\% instead.'
    : /url/.test(inside) ? `If it belongs to the address, write \\% there and load the package hyperref: without it the \\ is printed too.`
    : `If it belongs to the text of \\${inside}, write that text in \\texttt{…} with \\% instead: \\${inside} takes no % inside another command.`;
  return ` The % ${i === line ? 'behind it' : `in line ${i + 1}`} hides the rest of its line, and any } there. ${sign} If it begins a comment, add the missing } where the text ends, outside the comment.`;
}

/** `sources` of the files the argument can have begun in. */
function openArgument(e: RawError, source: (file: string) => Source | null, files: () => string[]): RawError {
  const noticed = e.file && e.line != null ? `${e.file}, line ${e.line}` : 'the end of the file';
  const moved = (file: string, line: number) => ({ ...e, file, line: line + 1, context: source(file)?.lines[line]?.trim() || undefined });
  const candidates = e.ended && source(e.ended) ? [e.ended] : files();
  const found: Array<{ file: string; text: string; words: string; at: number }> = [];
  for (const file of e.runaway ? candidates : []) {
    const src = source(file);
    if (!src) continue;
    const { at, ...rest } = openings(src, e.runaway!);
    found.push(...at.map((p) => ({ file, ...rest, at: p })));
    if (found.length > 1) break;
  }
  if (found.length === 1) {
    const [{ file, text, words, at }] = found;
    const line = text.slice(0, at).split('\n').length - 1, column = at - (text.lastIndexOf('\n', at - 1) + 1);
    const command = /(\\[A-Za-z]+\*?)(?:\[[^\]\n]*\])?$/.exec(text.slice(Math.max(0, at - 200), at))?.[1];
    const other = behindBrace(source(file)!, line, column);
    const inner = !other && /(?:^|[^\\])\{/.test(text.slice(at + 1, at + 1 + 5000).split(/\n[ \t]*\n/)[0]);
    return {
      ...moved(file, line),
      hint: `The { ${command ? `after ${command}` : `before “${words}”`} in this line is never closed.${other || ' Add the missing } where its text ends.'}${inner ? ' If a } stands there already, another { inside the text lacks its own.' : ''} TeX only noticed at ${noticed}.`,
    };
  }
  // The row's place is only likely, which every reader of the message must see.
  const guess = `${e.message} (probably opened here; TeX noticed at ${noticed})`;
  if (candidates.length === 1) {
    const src = source(candidates[0])!;
    const open = unclosed(src);
    if (open.length === 1) {
      const [{ line, column }] = open;
      const other = behindBrace(src, line, column);
      return { ...moved(candidates[0], line), message: guess, hint: `Probably a { in this line is never closed${other ? `.${other}` : ': add the missing } where its text ends.'} TeX only noticed at ${noticed}.` };
    }
    return { ...e, hint: `A { is never closed, probably in ${candidates[0]}. Look for a missing } there, or for a % that hides one: a percent sign is written \\%.` };
  }
  return { ...e, hint: NEVER_CLOSED };
}

// ---- characters the font lacks ----

/** Characters with nothing to see: a PDF without them has lost nothing. */
const INVISIBLE = /^[\p{Cc}\p{Cf}\p{Zs}\p{Zl}\p{Zp}\u{FE00}-\u{FE0F}]*$/u;

const lost = (message: string) => /There is no (\S+) \(U\+/.exec(message)?.[1];
type Places = Map<string, Array<{ file: string; lines: number[] }>>;

/** Where characters stand: in the files of the document, and those not found there in the others. */
function placesOf(chars: Set<string>, source: (file: string) => Source | null, document: string[], files: () => string[]): Places {
  const found: Places = new Map();
  const look = (list: Iterable<string>, wanted: string[]) => {
    if (!wanted.length) return;
    const re = new RegExp(wanted.map(escaped).join('|'), 'gu');
    for (const file of list) {
      source(file)?.code.forEach((line, i) => {
        for (const [char] of line.matchAll(re)) {
          let at = found.get(char);
          if (!at) found.set(char, at = []);
          if (at.at(-1)?.file !== file) at.push({ file, lines: [] });
          const { lines } = at.at(-1)!;
          if (lines.length < 4 && lines.at(-1) !== i + 1) lines.push(i + 1);
        }
      });
    }
  };
  look(document, [...chars]);
  const rest = [...chars].filter((c) => !found.has(c));
  if (rest.length) look(files().filter((f) => !document.includes(f)), rest);
  return found;
}

function missingCharacter(e: RawError, where: Places): RawError {
  const char = lost(e.message);
  if (!char) return { ...e, open: true, hint: 'The PDF leaves this character out. TeX does not say where it stands: look for a sign that is missing in the PDF.' };
  if (INVISIBLE.test(char)) return e;
  const found = where.get(char) ?? [];
  const text = found.slice(0, 3).map((f) => `${f.file}, ${places(f.lines)}`).join('; ') + (found.length > 3 ? '; and other files' : '');
  const one = found.length === 1 && found[0].lines.length === 1;
  return {
    ...e, open: true,
    // another font may have the character, so not each of its places is one where it is lost
    ...(found.length ? { file: found[0].file, line: found[0].lines[0], ...(one ? {} : { message: `${e.message} (TeX names no line; this is the first of the places where it stands)` }) } : {}),
    hint: `The font has no “${char}”, so the PDF leaves it out.${text ? ` It stands in ${text}.${one ? '' : ' Where another font is in use, it may be printed.'}` : ''} Write it as a LaTeX command, or choose a font that has it with \\setmainfont (fontspec).`,
  };
}

// ---- a bare % after a number ----

/** Words that go on with a sentence after a percentage and do not begin a remark. */
const GOES_ON = /^ (?:of|in|to|and|or|from|for|with|at|by|on|than|more|less|higher|lower|larger|smaller|fewer|increase|decrease|reduction|were|was|are|had|have|did|confidence|CI)\b[ ,]/;
/** What a number names rather than counts; a comment may follow it. */
const NAMED = /(?:section|sections|table|tables|figure|figures|fig|figs|chapter|equation|eq|page|pages|line|lines|step|version|part|appendix|no|item|line)\.?[\s~]+$/i;
const MAX_NOTES = 20;

/** Text a bare % after a number hides, only where the sentence plainly goes on behind it. */
export function hiddenByPercent(file: string, text: string, src: Source = split(text, ownCode([text]))): CompileError[] {
  const out: CompileError[] = [];
  const { lines, code, asIs } = src;
  let body = !code.some((l) => /\\documentclass\b/.test(l));
  for (let i = 0; i < lines.length && out.length < MAX_NOTES; i++) {
    const line = lines[i];
    if (!body) { body = /\\begin\{document\}/.test(code[i]); continue; }
    if (/\\end\{document\}/.test(code[i]) && !asIs[i]) break;
    if (code[i].length === line.length || asIs[i]) continue;
    const seen = code[i].slice(-400);
    if (/\\(?:verb|url|href|path|nolinkurl|lstinline|mintinline)\b/.test(seen)) continue;
    const m = /(^|[\s~(\-–—])(\d{1,3}(?:[.,]\d+)?)$/.exec(seen);
    const hidden = line.slice(code[i].length + 1);
    if (!m || !GOES_ON.test(hidden)) continue;
    const lead = seen.slice(0, m.index + m[1].length);
    // running text: words before the number, on this line or the one above
    const words = `${blank(lines[i - 1]) ? '' : code[i - 1].slice(-400)} ${lead}`.replace(/\\[A-Za-z]+/g, ' ').match(/[A-Za-z]{2,}/g) ?? [];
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

/** A row without the clues, which are for this server alone. */
const forClients = ({ near: _near, runaway: _runaway, ended: _ended, read: _read, ...rest }: RawError): CompileError => rest;
/** The rows of a run whose sources are not looked at. */
export const unexplained = (raw: RawError[]): CompileError[] => raw.map(forClients);

const isDollar = (e: RawError) => e.type === 'error' && /^Missing \$ inserted/.test(e.message);
const isEnded = (e: RawError) => e.type === 'error' && /^File ended while scanning (?:use|text)/.test(e.message);
const isLost = (e: RawError) => e.type === 'warning' && e.message.startsWith('Missing character: ');

/** The rows with the hints that hold whatever the sources say, for when those could not be read. */
export const generalHints = (raw: RawError[]): CompileError[] => raw.map((e) => forClients(
  isDollar(e) ? { ...e, hint: MISSING_DOLLAR } : isEnded(e) ? { ...e, hint: NEVER_CLOSED } : isLost(e) ? missingCharacter(e, new Map()) : e));

/** The document's own packages and classes, which may define environments for code. */
function ownPackages(rootFile: string, texts: string[]): string[] {
  const dir = rootFile.includes('/') ? rootFile.slice(0, rootFile.lastIndexOf('/') + 1) : '';
  return texts.flatMap((t) => [...t.matchAll(/\\(usepackage|RequirePackage|documentclass)\s*(?:\[[^[\]]*\]\s*)?\{([^{}]+)\}/g)])
    .flatMap((m) => m[2].split(',').map((n) => `${dir}${n.trim()}.${m[1] === 'documentclass' ? 'cls' : 'sty'}`)).filter((p) => !/\\|\.\./.test(p)).slice(0, 100);
}

/** The rows of a run with what the sources say about them; `files` lists the project's .tex and .bib files. */
export function explain(raw: RawError[], rootFile: string, reader: Read, files: () => string[]): CompileError[] {
  const texts = new Map<string, string | null>();
  let left = MAX_READ;
  const read: Read = (p) => {
    if (!texts.has(p)) {
      const text = left > 0 ? reader(p) : null;
      texts.set(p, text !== null && text.length <= left ? text : null);
      left -= text?.length ?? 0;
    }
    return texts.get(p)!;
  };
  const document = documentFiles(rootFile, read);
  const docTexts = document.map((f) => read(f)!);
  const own = ownCode([...docTexts, ...ownPackages(rootFile, docTexts).map((p) => read(p) ?? '')]);
  const sources = new Map<string, Source | null>();
  const source = (p: string) => {
    if (!sources.has(p)) { const text = read(p); sources.set(p, text === null ? null : split(text, own)); }
    return sources.get(p)!;
  };

  const lostOnes = raw.filter(isLost).slice(0, MAX_LOOKED_UP);
  const chars = new Set(lostOnes.flatMap((e) => { const c = lost(e.message); return c && !INVISIBLE.test(c) ? [c] : []; }));
  const where = chars.size ? placesOf(chars, source, [...new Set([...lostOnes.flatMap((e) => e.read ?? []), ...document])], files) : new Map();

  const troubles: Trouble[] = [];
  let braces = 0, signs = 0;
  const rows = raw.map((e): CompileError => {
    if (isDollar(e)) {
      const { hint, trouble } = missingDollar(e, e.file && signs++ < MAX_LOOKED_UP ? source(e.file) : null, troubles);
      if (trouble) troubles.push(trouble);
      return forClients({ ...e, hint });
    }
    // One is all there is as a rule: TeX reads to the end of the file for it.
    if (isEnded(e) && braces++ < 3) return forClients(openArgument(e, source, files));
    return forClients(isLost(e) ? missingCharacter(e, where) : e);
  });
  for (const file of document) if (/\d%/.test(read(file)!)) rows.push(...hiddenByPercent(file, read(file)!, source(file)!));
  return rows;
}
