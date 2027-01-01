/**
 * Puts the author's answer to a question about the notation into the source,
 * as a comment line of its own that TeX skips.
 *
 *   % !say m^a = label        directly above \begin{document}, in the main file
 *   % !header = first row     directly above the line of a table, or where one
 *                             for that table stands already
 *
 * The notation is compared to the letter and ends at the last ` = `. The
 * compiler reads these forms (apps/compiler/access/README.md): `% !say` in any
 * line of the paper, where the last one for a notation counts. An answer may
 * name it in another way than the question does, `\vv^k` for `\mathbf{v}^k`:
 * the report then says how, and where (OpenQuestion `said`).
 */
import type { AccessibleReport, OpenQuestion } from '../api';
import { linesOf, skipped, type TextChange } from './describe';

export type AnswerPlan =
  | { changes: TextChange[] }
  /** nowhere: the file has no \begin{document}. gone: the table's line is no longer there. elsewhere: the answer there is does not stand in this file, or for the notation typed another way. */
  | { refused: 'nowhere' | 'gone' | 'elsewhere' };

/** The longest answer in the author's own words. */
export const OWN_MAX = 60;
/** What the compiler takes as an author's words for a sign. */
const OWN_WORDS = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ,.'’()-]*$/u;
/** The author's words as they go into the source. */
export const ownWords = (words: string): string => words.normalize('NFC').replace(/\s+/g, ' ').trim();
/** What is wrong with them, or null. */
export function ownProblem(words: string): string | null {
  const said = ownWords(words);
  if (!said) return 'Write how it should be read first.';
  if (!OWN_WORDS.test(said)) return 'Write plain words: letters, digits, spaces, commas, full stops, hyphens, apostrophes and round brackets.';
  return [...said].length > OWN_MAX ? `Use at most ${OWN_MAX} characters.` : null;
}

interface Line { from: number; to: number; /** Where its answer begins. */ value: number }
const SAY = /^%+\s*!say\s/;
/** The comment lines of a file that answer for one of `texs`, and where the line of \begin{document} begins, or -1. */
function answersIn(text: string, texs: string[]): { lines: Line[]; begin: number } {
  const lines: Line[] = [];
  let begin = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '\\' && text[i] !== '%') continue;
    if (begin < 0 && /^\\begin\s*\{document\}/.test(text.slice(i, i + 40))) begin = text.lastIndexOf('\n', i) + 1;
    const past = skipped(text, i);
    if (past < 0) { i++; continue; }
    const from = text.lastIndexOf('\n', i - 1) + 1;
    const head = text[i] === '%' && !text.slice(from, i).trim() ? SAY.exec(text.slice(i, past)) : null;
    if (head) {
      const start = i + head[0].length;
      const at = text.slice(start, past).trimEnd().lastIndexOf(' = ');
      if (at > 0 && texs.includes(text.slice(start, start + at).trim())) lines.push({ from, to: past, value: start + at + 2 });
    }
    i = past - 1;
  }
  return { lines, begin };
}

/** A line with its end; the last one of a file that has none with the end before it, unless that goes with a line of `found`. */
function wholeLine(text: string, { from, to }: Line, found: Line[]): { from: number; to: number } {
  if (to < text.length) return { from, to: to + 1 };
  if (found.some((l) => l.to + 1 === from)) return { from, to };
  return { from: from - (text[from - 2] === '\r' ? 2 : from ? 1 : 0), to };
}

/**
 * The changes that leave of `found` its last line, with `value`, or none
 * (null); `at`: where a new one begins. Each puts in or takes out whole lines
 * with their ends, however little differs: Undo takes back what its author
 * wrote and nothing else, and of a line that two people wrote it would leave
 * words without their `%`.
 */
function oneLine(text: string, found: Line[], value: string | null, at: number, comment: string): TextChange[] {
  const takenOut = (l: Line): TextChange => ({ ...wholeLine(text, l, found), insert: '' });
  const last = found.at(-1);
  if (value === null || !last) {
    if (value === null) return found.map(takenOut);
    const end = text.indexOf('\n', at);
    return [{ from: at, to: at, insert: `${/^[ \t]*/.exec(text.slice(at, at + 200))![0]}% ${comment} = ${value}${end > 0 && text[end - 1] === '\r' ? '\r' : ''}\n` }];
  }
  const older = found.slice(0, -1).map(takenOut);
  if (text.slice(last.value, last.to).trim() === value) return older;
  const whole = wholeLine(text, last, found);
  const end = last.to < text.length ? text.slice(text[last.to - 1] === '\r' ? last.to - 1 : last.to, whole.to) : '';
  return [...older, { ...whole, insert: `${text.slice(whole.from, last.value)} ${value}${end}` }];
}

/** The line nearest to `said.line` that still is this answer, where TeX reads no comment but the compiler does, as in a verbatim passage. */
function rawAnswer(text: string, said: { line: number; tex: string }): Line[] {
  let best: Line & { far: number } | null = null;
  let from = 0;
  for (const [i, l] of text.split('\n').entries()) {
    const indent = l.length - l.trimStart().length;
    const head = SAY.exec(l.slice(indent));
    const at = head ? l.trimEnd().lastIndexOf(' = ') : -1;
    const far = Math.abs(i + 1 - said.line);
    if (head && at > 0 && l.slice(indent + head[0].length, at).trim() === said.tex && (!best || far < best.far)) best = { from, to: from + l.length, value: from + at + 2, far };
    from += l.length + 1;
  }
  return best ? [best] : [];
}

/**
 * What to change in a file so that `tex` is read as `value`; null takes the
 * answer out. `isAnswered`: the paper says something already, and no second
 * line is written. `said`: how that answer is typed, and where it stood.
 */
export function sayPlan(text: string, tex: string, value: string | null, isAnswered = false, said: { line: number; tex: string } | null = null): AnswerPlan {
  const { lines: found, begin } = answersIn(text, said ? [tex, said.tex] : [tex]);
  const lines = found.length || !said ? found : rawAnswer(text, said);
  if (!lines.length && isAnswered) return { refused: 'elsewhere' };
  return begin < 0 && !lines.length && value !== null ? { refused: 'nowhere' } : { changes: oneLine(text, lines, value, begin, `!say ${tex}`) };
}

const HEADER = /^\s*%+\s*!header\s*=/i;
/** As far as the compiler looks for one: in the table, and above it (source.js headerOf). */
const MOST_ROWS = 500;
const MOST_ABOVE = 11;
/** An environment whose lines are rows, and no float around one. */
const isTable = (name: string) => /tab|tblr/i.test(name) && (!/table/i.test(name) || /^longtable/.test(name));
/** The line that begins the table around line `at`, which may be one of its rows or its end; else `at`. */
function beginOf(lines: string[], at: number): number {
  let depth = 0;
  for (let i = at; i >= 0 && i >= at - MOST_ROWS; i--) {
    for (const [, which, name] of [...codeOf(lines[i]).matchAll(/\\(begin|end)\s*\{([^{}]+)\}/g)].reverse()) {
      if (!isTable(name)) continue;
      if (which === 'end') depth += i === at ? 0 : 1;
      else if (depth-- === 0) return i;
    }
  }
  return at;
}
const codeOf = (line: string) => line.replace(/(^|[^\\])%.*/, '$1');
/** The comment lines about the head of the table at line `at`, the one that counts first. */
function headersAt(lines: string[], at: number): number[] {
  const out: number[] = [];
  const add = (i: number) => { if (HEADER.test(lines[i])) out.push(i); };
  const env = /\\begin\s*\{([^{}]+)\}/.exec(codeOf(lines[at]))?.[1];
  let depth = 0;
  for (let i = at; env && i < lines.length && i <= at + MOST_ROWS; i++) {
    add(i);
    for (const m of codeOf(lines[i]).matchAll(/\\(begin|end)\s*\{([^{}]+)\}/g)) if (m[2] === env) depth += m[1] === 'begin' ? 1 : -1;
    if (depth <= 0) break;
  }
  // some packages are reported with the line that ends the table
  const isEnd = /\\end\s*\{/.test(lines[at]);
  let above = false;
  for (let i = at - 1; i >= 0 && i >= at - (isEnd ? MOST_ROWS : MOST_ABOVE); i--) {
    if (HEADER.test(lines[i])) { add(i); continue; }
    if (above ? !/^\s*%/.test(lines[i]) : /^[^%]*\\end\s*\{(\w*table|tab|tblr|longtab|xltab)/.test(lines[i])) break;
    if (/^[^%]*\\begin\s*\{\w*table/.test(lines[i])) above = true;
  }
  return out;
}

/** What to change so that the head of the table at `place` is `value`; null takes the answer out. `said`: where the comment line stood that answers for it. */
export function headPlan(text: string, place: Pick<OpenQuestion, 'source' | 'twin' | 'line'>, value: string | null, said: { line: number } | null = null): AnswerPlan {
  const lines = text.split('\n');
  const line = place.line ?? said?.line ?? 1;
  const row = linesOf(lines, place).reduce<number | null>((x, y) => (x === null || Math.abs(y + 1 - line) < Math.abs(x + 1 - line) ? y : x), null);
  // as far from the table as it was
  const own = said ? said.line - 1 + (row === null ? 0 : row + 1 - line) : -1;
  const isThere = HEADER.test(lines[own] ?? '');
  if (row === null && (place.source !== null || !isThere)) return { refused: 'gone' };
  const near = row === null ? own : beginOf(lines, row);
  const starts = [0];
  for (const l of lines) starts.push(starts[starts.length - 1] + l.length + 1);
  // the compiler takes the first it finds in this order: the last one here
  const heads = row === null ? [] : headersAt(lines, near).reverse();
  const found = (heads.length || !isThere ? heads : [own]).map((i): Line => ({ from: starts[i], to: starts[i] + lines[i].length, value: starts[i] + HEADER.exec(lines[i])![0].length }));
  return { changes: oneLine(text, found, value, starts[near], '!header') };
}

/** The line someone can write by hand for the answer `value`. */
export const byHand = (q: OpenQuestion, value: string): string => (q.kind === 'table' ? `% !header = ${value}` : `% !say ${q.tex} = ${value}`);

/** What a question is about, for people and in the names of its buttons. */
export const nameOf = (q: OpenQuestion): string => q.tex || q.notation || (q.page ? `Table on page ${q.page}` : 'Table');

/** One name per question that the next report gives it too. */
export function questionKeys(r: AccessibleReport | null): string[] {
  const seen = new Map<string, number>();
  return (r?.open?.ask ?? []).map((q) => {
    const name = JSON.stringify(q.kind === 'table' ? ['table', q.file, q.notation, q.source] : ['say', q.tex]);
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return `${name}#${n}`;
  });
}

/** How `answer` is read, for people. */
export const toldOf = (q: OpenQuestion, answer: string): string => q.options.find((x) => x.answer === answer)?.told ?? answer;

/** How often it is there and where first. The line is the link behind it. */
export function usedText(q: OpenQuestion): string {
  const page = q.page ? `page ${q.page}` : '';
  if (q.kind === 'table') return q.times > 1 ? `${q.times.toLocaleString('en-US')} tables like this` : '';
  if (q.times < 2) return page ? `Used once, on ${page}` : 'Used once';
  return `Used ${q.times.toLocaleString('en-US')} times${page ? `, first on ${page}` : ''}`;
}
