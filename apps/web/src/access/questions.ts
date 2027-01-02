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
import { headOf, headTold, isForSeveral, optionFor } from './tables';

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

/** A line that was written, and that of its table then, null in another file. */
export interface Wrote { line: number; row: number | null }
/** The comment line that answers for a table: where it was when the PDF was made, or `wrote` when it was changed since, and what it says now, if that is known. */
export interface SaidHead { file?: string; line: number; source?: string | null; twin?: OpenQuestion['twin']; now?: string; wrote?: Wrote }
/** That of a table whose comment the report has `at` a line, `given` what was written since; null when nothing is said, or when it stands above the table like any new one. */
export const saidHead = (at: SaidHead | null | undefined, given: string | null | undefined, isTakenOut: boolean, wrote?: Wrote): SaidHead | null =>
  (!at || isTakenOut || given === null ? null : { ...at, ...(given !== undefined && { now: given }), ...(wrote && { wrote }) });

/**
 * The lines of `said`, or null when it cannot be told from others. `own`: where
 * it is by the lines around it; `heads`: those found at the table. Another
 * table's line must never be taken for it, and where it is lost none is added.
 */
function saidLines(lines: string[], said: SaidHead, own: number, heads: number[]): number[] | null {
  const words = (line: string | null | undefined) => { const m = HEADER.exec(line ?? ''); return m && line!.slice(m[0].length).trim().replace(/\s+/g, ' ').toLowerCase(); };
  const says = said.now?.toLowerCase() ?? words(said.source);
  const isIt = (i: number) => { const w = words(lines[i]); return w !== null && (says === null || w === says); };
  const only = (i: number) => (heads.includes(i) ? heads : [i]);
  if (isIt(own)) return only(own);
  if (heads.some(isIt)) return heads;
  if (said.source && said.twin && said.now === undefined) {
    const alike = linesOf(lines, { source: said.source });
    if (alike.length === said.twin.of) return only(alike[said.twin.nth - 1]);
  }
  return heads.length ? heads : lines.some((l) => HEADER.test(l)) ? null : [];
}

/** A line of the report: that of a table, or of its comment alone when `source` is null. */
type HeadPlace = Pick<OpenQuestion, 'source' | 'twin' | 'line'> & { file?: string | null };
/** Which line that of a table is now. */
const rowOf = (lines: string[], place: HeadPlace, line: number): number | null =>
  linesOf(lines, place).reduce<number | null>((x, y) => (x === null || Math.abs(y + 1 - line) < Math.abs(x + 1 - line) ? y : x), null);

/** `at`: where the comment stands or comes to stand; `row`: the line of the table. */
function planOne(text: string, place: HeadPlace, value: string | null, said: SaidHead | null): { changes: TextChange[]; at: number; row: number | null; isThere: boolean } | { refused: 'gone' | 'elsewhere' } {
  const lines = text.split('\n');
  const isHere = !said?.file || !place.file || said.file === place.file;
  const line = place.line ?? said?.line ?? 1;
  const row = isHere ? rowOf(lines, place, line) : null;
  const near = row === null ? -1 : beginOf(lines, row);
  const starts = [0];
  for (const l of lines) starts.push(starts[starts.length - 1] + l.length + 1);
  // the compiler takes the first it finds in this order: the last one here
  const heads = row === null ? [] : headersAt(lines, near).reverse();
  // as far from the table as it was
  const was = said?.wrote ?? { line: said?.line ?? 1, row: line };
  const found = said ? saidLines(lines, said, was.line - 1 + (row === null || was.row === null ? 0 : row + 1 - was.row), heads) : heads;
  if (row === null && (!said || (isHere && place.source !== null))) return { refused: 'gone' };
  if (!found || (row === null && !found.length)) return { refused: isHere && row === null ? 'gone' : 'elsewhere' };
  const changes = oneLine(text, found.map((i): Line => ({ from: starts[i], to: starts[i] + lines[i].length, value: starts[i] + HEADER.exec(lines[i])![0].length })), value, starts[Math.max(near, 0)], '!header');
  return { changes, at: starts[found.at(-1) ?? Math.max(near, 0)], row, isThere: found.length > 0 };
}
/** What to change so that the head of the table at `place` is `value`; null takes the answer out. `said`: the comment line that answers for it, in this file, which need not be that of the table. */
export function headPlan(text: string, place: HeadPlace, value: string | null, said: SaidHead | null = null): AnswerPlan {
  const p = planOne(text, place, value, said);
  return 'refused' in p ? p : { changes: p.changes };
}

export interface HeadJob { place: HeadPlace; value: string | null; said: SaidHead | null }
/** `isThere`: there was a comment. */
export type HeadDone = { wrote: Wrote; isThere: boolean } | { refused: 'gone' | 'elsewhere' };
/** The same for several tables of one file in one edit, and of each what became of it. */
export function headsPlan(text: string, jobs: HeadJob[]): { changes: TextChange[]; done: HeadDone[] } {
  const plans = jobs.map((j) => planOne(text, j.place, j.value, j.said));
  const far = (k: number, row: number) => Math.abs(row + 1 - (jobs[k].place.line ?? row + 1));
  // where one of several lines alike is gone, another would be taken for it
  const isOther = (k: number) => {
    const p = plans[k];
    return !('refused' in p) && p.row !== null && plans.some((x, n) => n !== k && !('refused' in x) && x.row === p.row && jobs[n].place.line !== jobs[k].place.line && (far(n, x.row!) < far(k, p.row!) || (far(n, x.row!) === far(k, p.row!) && n < k)));
  };
  // one comment may answer for two of them
  const changes: TextChange[] = [];
  plans.forEach((p, k) => { if (!('refused' in p) && !isOther(k)) for (const c of p.changes) if (!changes.some((x) => x.from === c.from)) changes.push(c); });
  changes.sort((a, b) => a.from - b.from);
  const lineAt = (at: number) => {
    const moved = changes.filter((c) => c.from < at).reduce((n, c) => n + c.insert.split('\n').length - text.slice(c.from, c.to).split('\n').length, 0);
    return text.slice(0, at).split('\n').length + moved;
  };
  const starts = (row: number) => text.split('\n').slice(0, row).reduce((n, l) => n + l.length + 1, 0);
  const done = plans.map((p, k): HeadDone => {
    if ('refused' in p) return p;
    if (isOther(k)) return { refused: 'gone' };
    // what is put in at the line of the table moves it
    const row = p.row === null ? null : lineAt(starts(p.row) + 1);
    return { wrote: { line: lineAt(p.at), row }, isThere: p.isThere };
  });
  return { changes, done };
}

/** One of the tables an answer stands for, and under which name that is kept in the session. */
export interface Spot extends HeadPlace { file: string | null; key: string; /** In the report; -1: not listed. */ table: number; /** Its comment in the report. */ said: SaidHead | null }
/** Those of each question, the one it asks about first; of other kinds the question alone. `asks`: questionKeys, `keys`: tables.ts tableKeys. */
export function spotsOf(r: AccessibleReport | null, asks: string[], keys: Array<{ answer: string }>): Spot[][] {
  return (r?.open?.ask ?? []).map((q, i) => {
    if (q.kind !== 'table') return [{ file: q.file, line: q.line, source: q.source, twin: q.twin, key: asks[i], table: -1, said: q.said ?? null }];
    const [also, notes] = [q.also ?? [], q.said?.also ?? []];
    const spots = [q, ...also].map((p, k): Spot => {
      const table = p.file && p.line ? (r?.tables ?? []).findIndex((t) => t.file === p.file && t.line === p.line) : -1;
      return {
        file: p.file, line: p.line, source: p.source, twin: p.twin, table,
        key: !isForSeveral(q) ? asks[i] : keys[table]?.answer ?? JSON.stringify(['at', p.file, p.line]),
        said: r?.tables?.[table]?.saidAt ?? (k === 0 ? q.said : notes.length === also.length ? notes[k - 1] : null) ?? null,
      };
    });
    // a comment whose table is not known changes with the others
    const rest = notes.filter((n) => !spots.some((s) => s.said?.file === n.file && s.said.line === n.line));
    return [...spots, ...(notes.length === also.length ? [] : rest).map((n): Spot => ({ file: null, line: null, source: null, twin: null, key: JSON.stringify(['at', n.file, n.line]), table: -1, said: n }))];
  });
}
/** What is said for the tables of a question: `given` what was written since the report, undefined when nothing was or not for all; `has`: how many have an answer; `one`: an answer that one of them has. */
export function answersOf(q: OpenQuestion, spots: Spot[], answers: Record<string, string | null>): { given: string | null | undefined; has: number; isPart: boolean; one: string | null } {
  const all = spots.map((s) => (s.key in answers ? answers[s.key] : q.answer));
  const has = all.filter((a) => a !== null).length;
  const isPart = has > 0 && has < all.length;
  return { given: isPart || !spots.some((s) => s.key in answers) ? undefined : all[0], has, isPart, one: all.find((a) => a !== null) ?? null };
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
export function toldOf(q: OpenQuestion, answer: string): string {
  const head = q.kind === 'table' ? headOf(answer) : null;
  return optionFor(q, answer)?.told ?? (head ? headTold(head) : answer);
}

const SOURCE = /\.(tex|ltx|sty|cls)$/i;
const TEX = /\.(tex|ltx)$/i;
/** The file where the answer about a table is written: that of the one there is, else that of the table; null when nobody knows the line. */
export const headFile = (place: Pick<OpenQuestion, 'file' | 'line' | 'source'>, said: SaidHead | null): string | null =>
  (said?.file ? (SOURCE.test(said.file) ? said.file : null) : place.source !== null && place.file && place.line && TEX.test(place.file) ? place.file : null);

export const notOpened = (file: string): string => `${file} did not open for editing, so nothing was changed. Try again.`;
export const headLost = (file: string): string => `Nothing was changed: the line % !header that answers for this table is not where it was in ${file}. Look for it there, or make the PDF again to renew the list.`;
export const tableGone = (file: string): string => `This table is no longer in ${file}. Make the PDF again to renew the list.`;
const noPlace = (value: string | null): string => (value === null ? 'Aldine does not know where its comment stands. Take it out by hand.' : `Aldine does not know where to write the answer. Write this above it yourself: % !header = ${value}`);

/** Writes the heads of several tables, one edit for each file; of each what became of it, or null once the dialog is closed. */
export async function writeHeads(jobs: Array<HeadJob & { place: { file: string | null } }>, edit: (file: string, change: (text: string) => TextChange[] | null) => Promise<boolean>, isOpen: () => boolean): Promise<Array<{ problem: string } | Extract<HeadDone, { wrote: Wrote }>> | null> {
  const files = jobs.map((j) => headFile(j.place, j.said));
  const out = jobs.map((j): { problem: string } | Extract<HeadDone, { wrote: Wrote }> => ({ problem: noPlace(j.value) }));
  for (const file of new Set(files)) {
    if (file === null) continue;
    const own = files.flatMap((f, k) => (f === file ? [k] : []));
    let done: HeadDone[] | null = null;
    const opened = await edit(file, (text) => {
      const plan = headsPlan(text, own.map((k) => jobs[k]));
      done = plan.done;
      return plan.changes.length ? plan.changes : null;
    });
    if (!isOpen()) return null;
    own.forEach((k, n) => {
      const d = (done as HeadDone[] | null)?.[n];
      out[k] = !opened || !d ? { problem: notOpened(file) } : 'wrote' in d ? d : { problem: d.refused === 'elsewhere' || jobs[k].place.source === null ? headLost(file) : tableGone(file) };
    });
  }
  return out;
}

/** How often it is there and where first. The line is the link behind it. */
export function usedText(q: OpenQuestion): string {
  const page = q.page ? `page ${q.page}` : '';
  if (q.kind === 'table' && isForSeveral(q)) return `${Math.max(q.also?.length ?? 0, q.said?.also?.length ?? 0) + 1} tables like this, and one answer for all of them`;
  if (q.kind === 'table') return q.times > 1 ? `${q.times.toLocaleString('en-US')} tables like this` : '';
  if (q.times < 2) return page ? `Used once, on ${page}` : 'Used once';
  return `Used ${q.times.toLocaleString('en-US')} times${page ? `, first on ${page}` : ''}`;
}
