import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { keepOutOfGit } from './outputdir.js';
import { config } from './config.js';
import * as gitops from './gitops.js';
import { branchDir, readMeta } from './store.js';
import { branchArchive } from './archive.js';
import { flushBranchDocs } from './collab.js';
import { decodeText } from './detect.js';
import { unzip } from './unzip.js';
import { guessRoot } from './root.js';
import { safeJoin } from './util.js';
import { CompilerUnavailableError, compilerInfoNow, outputOnDisk, type CompilerInfo } from './compile.js';
import { isVolumeFull } from './diskerror.js';
import { Line, type Place } from './ratelimit.js';

/**
 * "Download accessible PDF": a copy of the branch's PDF that says what is a
 * heading, a table, a figure or a formula, for people who use a screen
 * reader, the same paper as one web page, and a report of what its authors
 * still have to do. The compiler makes all of it in one run from a throwaway
 * copy of the source (apps/compiler/access/README.md has the interface); the
 * project, its files and its history are not touched. PDF and page land in the
 * branch's output folder. A PDF whose pages do not look like the original's is
 * never handed out, only the report on it. A page that fails costs no PDF.
 *
 * It can outlast a proxy's timeout, so it is a job: startAccessible answers
 * at once, accessibleJob tells how it is going. One runs at a time; the others
 * wait in line, and the source is copied when their turn comes.
 */

/** Above the compiler's own limit (ACCESSIBLE_TIMEOUT_MS, 300 s), whose answer says more than a cut connection. */
const TIMEOUT_MS = Number(process.env.ALDINE_ACCESSIBLE_TIMEOUT_MS || 420_000);
const JOB_TTL_MS = Number(process.env.ALDINE_ACCESSIBLE_JOB_TTL_MS || 30 * 60_000);
/** ALDINE_ACCESSIBLE_PDF=0: nobody on this server is offered one, and none is made. */
export const accessibleOff = (): boolean => process.env.ALDINE_ACCESSIBLE_PDF === '0';
export const ACCESSIBLE_OFF = 'Accessible PDFs are switched off on this server.';
export const ACCESSIBLE_WAITS = 'You already have an accessible PDF waiting in line, for another project or branch. Try again when that one has begun, or cancel it where you asked for it. If you closed that tab, wait three minutes.';
/** Without sign-in a person is an address, and another may be behind the same one. */
export const ACCESSIBLE_WAITS_HERE = 'An accessible PDF from your network address is already waiting in line, for another project or branch. Try again when that one has begun, or cancel it where it was asked for. If that tab was closed, wait three minutes.';
/**
 * With which engines the app offers one; null: with none, as it is switched off,
 * the compiler's image is too old or it has not answered yet. While the compiler
 * is away, what it said last holds.
 */
export function accessibleOffer(): CompilerInfo['accessible'] {
  if (accessibleOff()) return null;
  const now = compilerInfoNow();
  if (now?.ok) offer = now.accessible;
  return offer;
}
let offer: CompilerInfo['accessible'] = null;

/** So much of the disk a run leaves free, as the compiler does (ACCESSIBLE_KEEP_FREE_MB): people's own work needs it. */
const keepFree = () => Number(process.env.ALDINE_ACCESSIBLE_KEEP_FREE_MB || 200) * 1024 * 1024;
/** Longest list and text a report is passed on with: it describes a PDF nobody vouches for. */
const MAX_ENTRIES = 500;
const MAX_TEXT = 400;
/** Questions about the notation: open ones, those with an answer, and the choices of each. */
const MAX_QUESTIONS = 20;
const MAX_ANSWERED = 40;
const MAX_OPTIONS = 8;
/** Tables the author can go through, and what is shown of each. */
const MAX_TABLES = 60;
const MAX_ROWS = 8;
const MAX_COLUMNS = 12;
const MAX_CELL = 40;

export interface AccessiblePlace { file: string | null; line: number | null; page: number | null }
export interface OpenFigure extends AccessiblePlace {
  /** drawing: made in the source (TikZ and the like). */
  kind: 'includegraphics' | 'drawing' | 'other';
  /** The argument of \includegraphics as written. */
  graphic: string | null;
  label: string | null;
  caption: string | null;
  /** One of several pictures under one caption. */
  part: number;
  parts: number;
  /** Which picture of its line in the source, from 1. */
  nth: number;
  /** That line as it was typeset, to find it again after edits. */
  source: string | null;
  /** Which of the lines that read the same it is. */
  twin: { nth: number; of: number } | null;
  /** The author's command that makes the same drawing at each of `times` places: the place is its definition. Else null and 1. */
  command: string | null;
  times: number;
  /** Some of them stand in formulas, where a sign is no decoration. */
  inFormula: boolean;
  /** The number of its FigureGroup; null when it is asked for by itself. */
  group: number | null;
}
/** Several pictures of one figure without a description: one for all of them will do, above the line where the figure begins. */
export interface FigureGroup extends AccessiblePlace {
  group: number;
  label: string | null;
  caption: string | null;
  parts: number;
  source: string | null;
  twin: OpenFigure['twin'];
}
/** A line about a table, as it was typeset (OpenFigure `source`). */
export interface TableLine { file: string; line: number; source: string | null; twin: OpenFigure['twin'] }
/** Something a formula or a table alone does not tell, and its author can. */
export interface OpenQuestion extends AccessiblePlace {
  kind: 'script' | 'sign' | 'name' | 'table';
  /** '' for a table. */
  notation: string;
  /** As typed in the source, to the letter: the answer names it. '' for a table. */
  tex: string;
  /** `answer` goes into the source, `told` is how it would be read. */
  options: Array<{ answer: string; told: string }>;
  /** How it is read now; '' when unknown. */
  now: string;
  times: number;
  /** What the source says already; null: the question is open. */
  answer: string | null;
  /** The comment line of that answer, `tex` as typed there, '' for a table; null when open or not known. `also`: those of the other tables. */
  said: { file: string; line: number; tex: string; also?: TableLine[] } | null;
  /** The other tables one answer stands for. Absent for other kinds, and from older compilers. */
  also?: TableLine[];
  /** The line as it was typeset, as for OpenFigure. */
  source: string | null;
  twin: OpenFigure['twin'];
}
/** A table as the PDF tells it, by its first rows. */
export interface AccessibleTable extends AccessiblePlace {
  name: string;
  /** '' an empty cell, null a place another cell covers. Every row is as long as the others. */
  cells: Array<Array<string | null>>;
  /** The cells over more than one place, [row, column, rows, columns], counted from 1. Absent from older compilers, which do not say which cell covers a place. */
  spans?: Array<[number, number, number, number]>;
  /** How many it has in all. */
  rows: number;
  columns: number;
  /** From 1. `rows`: how many at the top name the columns, or which; `columns`: those that name the rows. */
  head: { rows: number | number[]; columns: number[] };
  /** A comment of the author decides it. */
  said: boolean;
  /** That comment, its line as it was typeset; null without one or when not known. */
  saidAt: ({ file: string; line: number } & Pick<OpenFigure, 'source' | 'twin'>) | null;
  /** The same for tables built alike; '' when not known. */
  build: string;
  /** The line as it was typeset, as for OpenFigure. */
  source: string | null;
  twin: OpenFigure['twin'];
}
export interface AccessibleReport {
  /** The compiler's own check found nothing open. */
  passed: boolean;
  /** Null: the PDF has no title of its own. */
  title: { text: string; from: string } | null;
  language: { tag: string; from: string } | null;
  pages: { total: number; equal: number; standIn: number[]; different: number[] };
  /** Figures without a description. */
  figures: OpenFigure[];
  groups: FigureGroup[];
  described: number;
  decorative: number;
  /** Small pictures that say what they are without a description, such as an ORCID sign. */
  named: Array<{ text: string; times: number }>;
  /** Fonts a figure uses and does not contain; standIn null: nothing could take their place. */
  fonts: Array<{ name: string; standIn: string | null; pages: number[]; graphic: string | null }>;
  /** Signs nobody can tell the meaning of. */
  symbols: Array<AccessiblePlace & { font: string }>;
  /** Words of a page that no part of the document's structure holds. */
  untagged: Array<{ page: number | null; text: string }>;
  /** `mend`: what to do about it; `open`: whether something is left to do; `places`: all of them, when there is more than one. */
  notes: Array<AccessiblePlace & { kind: string; text: string; mend: string; open: boolean; places: AccessiblePlace[] }>;
  /** Options that would stop this paper from typesetting, so a description goes into a comment instead: see avoidIn. */
  avoid: Array<'graphicx' | 'tikz'>;
  /** Why there is no web page: too large or too slow, or a fault. Null when there is one, or this compiler makes none. */
  webError: 'limit' | 'failed' | null;
  /** An offer to its authors: nothing here makes the PDF less ready. `ask`: the open ones, the most important first, then those with an answer. `more`: how many open ones are not listed. */
  open: { ask: OpenQuestion[]; more: number };
  /** In reading order. Absent when the compiler lists none of them. */
  tables?: AccessibleTable[];
  /** How many more there are. */
  tablesMore?: number;
}

export class AccessibleError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.slice(0, MAX_ENTRIES).map(obj) : []);
const text = (v: unknown): string | null => {
  // eslint-disable-next-line no-control-regex
  const s = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() : '';
  return s ? (s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}…` : s) : null;
};
/** Text that goes into the source as it is, or null: cut or cleaned it would say something else. */
const exact = (v: unknown, most: number): string | null => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s && [...s].length <= most && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(s) ? s : null;
};
const count = (v: unknown): number => (Number.isSafeInteger(v) && (v as number) > 0 ? v as number : 0);
const pageList = (v: unknown): number[] => (Array.isArray(v) ? v.slice(0, MAX_ENTRIES).map(count).filter(Boolean) : []);
/** A path in the project, or null: anything else is a file of TeX's own. */
const projectFile = (v: unknown): string | null => {
  if (typeof v !== 'string' || !v || v.length > MAX_TEXT || v.startsWith('/')) return null;
  const rel = path.posix.normalize(v);
  return rel === '.' || rel === '..' || rel.startsWith('../') ? null : rel;
};
const place = (o: Obj): AccessiblePlace => {
  const file = projectFile(o.file);
  return { file, line: (file && count(o.line)) || null, page: count(o.page) || null };
};

type Files = Record<string, Uint8Array>;
const uncommented = (tex: string) => tex.replace(/(^|[^\\])%[^\n]*/g, '$1');

/**
 * graphicx: nothing here says that the paper loads it, and the older graphics
 * package stops at an option. tikz: something here gives TikZ an `alt` of its
 * own (the library overlay-beamer-styles does), which takes other arguments.
 */
export function avoidIn(files: Files): AccessibleReport['avoid'] {
  let graphicx = false;
  let tikz = false;
  for (const [name, bytes] of Object.entries(files)) {
    if (!/\.(tex|ltx|sty|cls|def|cfg)$/i.test(name)) continue;
    const tex = uncommented(decodeText(Buffer.from(bytes)).text);
    // no run passes the next bracket of its kind: openings that never close would make it quadratic, for everyone on the server
    graphicx ||= /\bgraphicx\b|\\includegraphics\*?\s*\[[^\][]*=|\\(?:usepackage|RequirePackage)\s*(?:\[(?:[^\][]|\[[^\][]*\])*\])?\s*\{[^{}]*\b(?:tikz|pgfplots|circuitikz|epsfig|adjustbox|overpic)\b/.test(tex);
    tikz ||= /overlay-beamer-styles|aobs-tikz|(?:^|[^\w-])alt\s*\/\.(?!try\b)/.test(tex);
  }
  return [...(graphicx ? [] : ['graphicx' as const]), ...(tikz ? ['tikz' as const] : [])];
}

/** As the browser compares lines (web access/describe.ts): without the keys it writes. */
const bareLine = (line: string) => line
  .replace(/(?:\balt(?:\/\.try)?=\{(?:[^{}\\]|\\.|\{[^{}]*\})*\}|\bartifact\/\.try)(?:,[ \t]*)?/g, '')
  .replace(/\[\s*\]/g, '').replace(/\s+/g, '');

/** A compiler from before `open` and `mend` does not say that the author's own choice, or a name taken from the page, leaves nothing to do. */
const isChosen = (n: Obj): boolean => n.kind === 'decoration' || (n.kind === 'title' && /named after the largest text/.test(String(n.text)));

/** Where an answer stands, or null: an edit needs all of it. */
function saidAt(v: unknown, kind: OpenQuestion['kind']): OpenQuestion['said'] {
  const o = obj(v);
  const { file, line } = place(o);
  const tex = kind === 'table' ? '' : exact(o.tex, 200);
  return file && line && tex !== null ? { file, line, tex } : null;
}
const isKind = (v: unknown): v is OpenQuestion['kind'] => v === 'script' || v === 'sign' || v === 'name' || v === 'table';
/** A question that can be asked and answered, or none. */
function question(q: Obj): Omit<OpenQuestion, 'source' | 'twin'> | null {
  const { kind } = q;
  const tex = exact(q.tex, 80) ?? '';
  const notation = text(q.notation) ?? tex;
  if (!isKind(kind) || (!tex && kind !== 'table')) return null;
  const options = (Array.isArray(q.options) ? q.options.slice(0, MAX_OPTIONS).map(obj) : []).flatMap((o) => {
    // heads further down a table are listed by number
    const answer = exact(o.answer, kind === 'table' ? MAX_TEXT : 60);
    return answer ? [{ answer, told: text(o.told) ?? answer }] : [];
  }).filter((o, i, all) => all.findIndex((x) => x.answer === o.answer) === i);
  const answer = text(q.answer);
  // of a sign the author can say it in words of their own, and an answer can be taken out
  if (!options.length && kind !== 'sign' && answer === null) return null;
  return { ...place(q), kind, notation, tex, options, now: text(q.now) ?? '', times: count(q.times) || 1, answer, said: answer === null ? null : saidAt(q.said, kind) };
}

/** Numbers of rows or columns, from 1, in order. */
const numbers = (v: unknown, most: number): number[] => [...new Set(pageList(v))].filter((n) => n <= most).sort((a, b) => a - b);
/** A table with something to show, or none. */
function tableOf(t: Obj): Omit<AccessibleTable, 'source' | 'twin' | 'saidAt'> | null {
  const sent = (Array.isArray(t.cells) ? t.cells.slice(0, MAX_ROWS) : []).map((r) => (Array.isArray(r) ? r.slice(0, MAX_COLUMNS) : []));
  const width = Math.max(0, ...sent.map((r) => r.length));
  if (!width) return null;
  const short = (v: unknown) => { const s = [...(text(v) ?? '')]; return s.length > MAX_CELL ? `${s.slice(0, MAX_CELL - 1).join('')}…` : s.join(''); };
  const at = place(t);
  const head = obj(t.head);
  const rows = Math.max(count(t.rows), sent.length);
  const columns = Math.max(count(t.columns), width);
  const spans = (Array.isArray(t.spans) ? t.spans.slice(0, MAX_ROWS * MAX_COLUMNS) : []).flatMap((s): Array<[number, number, number, number]> => {
    const [row, column, down, across] = Array.isArray(s) && s.length === 4 ? s.map(count) : [];
    return row && column && down && across && down * across > 1 && row + down - 1 <= sent.length && column + across - 1 <= width ? [[row, column, down, across]] : [];
  });
  const build = typeof t.build === 'string' ? t.build : '';
  return {
    ...at, name: text(t.name) ?? (at.page ? `Table on page ${at.page}` : 'Table'),
    cells: sent.map((r) => Array.from({ length: width }, (_, i) => (r[i] === null ? null : short(r[i])))),
    ...(Array.isArray(t.spans) && { spans }),
    rows, columns,
    head: { rows: Array.isArray(head.rows) ? numbers(head.rows, rows) : Math.min(count(head.rows), rows), columns: numbers(head.columns, columns) },
    said: t.said === true,
    // only compared: cut, two that differ would be the same
    build: build.length > MAX_TEXT ? crypto.createHash('sha256').update(build).digest('hex') : build,
  };
}

/** The compiler's report in the shape the browser relies on, whatever it sent. `files`: the source it is about. */
export function readReport(raw: unknown, files: Files = {}): AccessibleReport {
  const lines = new Map<string, string[]>();
  const lineOf = ({ file, line }: AccessiblePlace): string | null => {
    if (!file || !line || !Object.hasOwn(files, file)) return null;
    let all = lines.get(file);
    if (!all) lines.set(file, all = decodeText(Buffer.from(files[file])).text.split('\n'));
    const s = all[line - 1]?.trim();
    // a longer line is no line someone typed, and would not be found again when cut
    return s && s.length <= 5000 ? s : null;
  };
  const bare = new Map<string, string[]>();
  const lineIn = (at: AccessiblePlace): Pick<OpenFigure, 'source' | 'twin'> => {
    const source = lineOf(at);
    if (source === null) return { source, twin: null };
    let all = bare.get(at.file!);
    if (!all) bare.set(at.file!, all = lines.get(at.file!)!.map((l) => (l.length <= 5000 ? bareLine(l) : '')));
    const same = all.flatMap((l, i) => (l === all![at.line! - 1] ? [i + 1] : []));
    return { source, twin: { nth: same.indexOf(at.line!) + 1, of: same.length } };
  };
  /** Other tables or their comments: each line once, and not that of `own`. */
  const linesOf = (v: unknown, own: AccessiblePlace | null): TableLine[] => {
    const seen = new Set([`${own?.file}:${own?.line}`]);
    return list(v).map(place).flatMap(({ file, line }) => {
      if (!file || !line || seen.has(`${file}:${line}`)) return [];
      seen.add(`${file}:${line}`);
      return [{ file, line, ...lineIn({ file, line, page: null }) }];
    }).slice(0, MAX_TABLES);
  };
  const alsoOf = (q: Obj, asked: Omit<OpenQuestion, 'source' | 'twin'>) => {
    if (asked.kind !== 'table') return asked;
    const notes = obj(q.said).also;
    return { ...asked, ...(Array.isArray(q.also) && { also: linesOf(q.also, asked) }), said: asked.said && { ...asked.said, ...(Array.isArray(notes) && { also: linesOf(notes, { ...asked.said, page: null }) }) } };
  };
  const r = obj(raw);
  const pages = obj(r.pages);
  const webError = obj(r.web).error;
  const all = list(obj(r.open).ask).flatMap((o) => { const q = question(o); return q ? [alsoOf(o, q)] : []; });
  // one comment answers for a notation: it is asked about once, and not when it has an answer
  const asked = all.filter((q) => !q.tex || q === (all.find((x) => x.tex === q.tex && x.answer !== null) ?? all.find((x) => x.tex === q.tex)));
  const said = (v: unknown, key: string) => { const o = obj(v); const t = text(o[key]); return t ? { [key]: t, from: text(o.from) ?? '' } : null; };
  return {
    passed: r.passed === true,
    title: said(r.title, 'text') as AccessibleReport['title'],
    language: said(r.language, 'tag') as AccessibleReport['language'],
    pages: { total: count(pages.total), equal: count(pages.equal), standIn: pageList(pages.standIn), different: pageList(pages.different) },
    figures: list(r.figures).map((f) => ({
      ...place(f),
      ...lineIn(place(f)), nth: count(f.nth) || 1,
      kind: f.kind === 'includegraphics' || f.kind === 'drawing' ? f.kind : 'other',
      graphic: text(f.graphic), label: text(f.label), caption: text(f.caption),
      part: count(f.part) || 1, parts: count(f.parts) || 1,
      command: text(f.command), times: count(f.times) || 1, inFormula: f.inFormula === true,
      group: count(f.group) || null,
    })),
    groups: list(r.groups).flatMap((g) => (count(g.group) ? [{ ...place(g), group: count(g.group), ...lineIn(place(g)), label: text(g.label), caption: text(g.caption), parts: count(g.parts) || 1 }] : [])),
    described: count(r.described),
    decorative: count(r.decorative),
    named: list(r.named).flatMap((n) => { const t = text(n.text); return t ? [{ text: t, times: count(n.times) || 1 }] : []; }),
    fonts: list(r.fonts).map((f) => ({ name: text(f.name) ?? 'unnamed', standIn: text(f.standIn), pages: pageList(f.pages), graphic: text(f.graphic) })),
    symbols: list(r.symbols).map((s) => ({ ...place(s), font: text(s.font) ?? 'unnamed' })),
    untagged: list(r.untagged).map((u) => ({ page: count(u.page) || null, text: text(u.text) ?? '' })),
    notes: list(r.notes).flatMap((n) => { const t = text(n.text); return t ? [{ ...place(n), kind: text(n.kind) ?? '', text: t, mend: text(n.mend) ?? '', open: typeof n.open === 'boolean' ? n.open : !isChosen(n), places: list(n.places).map(place) }] : []; }),
    avoid: avoidIn(files),
    webError: webError === 'limit' ? 'limit' : webError ? 'failed' : null,
    open: {
      ask: [asked.filter((q) => q.answer === null).slice(0, MAX_QUESTIONS), asked.filter((q) => q.answer !== null).slice(0, MAX_ANSWERED)].flat().map((q) => ({ ...q, ...lineIn(q) })),
      more: count(obj(r.open).more),
    },
    ...(Array.isArray(r.tables) && { tables: list(r.tables).slice(0, MAX_TABLES).flatMap((o) => { const t = tableOf(o); const at = place(obj(o.saidAt)); return t ? [{ ...t, saidAt: t.said && at.file && at.line ? { file: at.file, line: at.line, ...lineIn(at) } : null, ...lineIn(t) }] : []; }), tablesMore: count(r.tablesMore) + Math.max(0, r.tables.length - MAX_TABLES) }),
  };
}

/** The job's id and the tree (gitops.workingTreeId) of the source it was made from. */
export const ACCESSIBLE_FILE_RE = /^accessible-([a-f0-9]{16})-([a-f0-9]{40,64})\.(pdf|html)$/;
/** Jobs still running or recently finished: a newer one does not delete their files. */
const liveFiles = new Set<string>();

/** The branch's source as it is now, edits not saved yet included. */
async function treeNow(projectId: string, branch: string): Promise<string> {
  await gitops.ensureWorktree(projectId, branch);
  flushBranchDocs(projectId, branch);
  return gitops.workingTreeId(projectId, branch);
}
/** Whether the project changed since the PDF at `rel` was made. */
export async function olderThanSource(projectId: string, branch: string, rel: string): Promise<boolean> {
  const made = ACCESSIBLE_FILE_RE.exec(rel.slice(rel.lastIndexOf('/') + 1))?.[2];
  return !!made && made !== await treeNow(projectId, branch);
}

const workRoot = () => path.join(config.dataDir, 'accessible-work');
const shortOfDisk = () => new AccessibleError('The server is short of disk space, so no accessible PDF was made. Tell whoever runs the server.', 507);
/** Copies of runs of this process. */
const liveWork = new Set<string>();

/**
 * Removes the copies a server that was killed left behind. At its start all of
 * them: the runs ended with it (the compiler stops when nobody waits). `old`:
 * only those no run can still need, for later and for servers that share the folder.
 */
export function sweepAccessibleWork({ old }: { old: boolean }, now = Date.now()): number {
  let names: string[] = [];
  try { names = fs.readdirSync(workRoot()); } catch { return 0; }
  let removed = 0;
  for (const name of names) {
    const dir = path.join(workRoot(), name);
    const st = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (!st || liveWork.has(name) || (old && now - st.mtimeMs < TIMEOUT_MS + 60_000)) continue;
    removeWork(dir);
    removed++;
  }
  return removed;
}

function removeWork(dir: string): void {
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  catch (err) { console.warn(`[aldine] accessible PDF: could not remove ${dir}: ${(err as Error).message}`); }
}

/** Pages from which a paper is called long before the run, and the most full ones the compiler has memory for (README.md there). */
const LONG_PAPER = 300;
const MOST_PAGES = 1200;
const grouped = (n: number): string => n.toLocaleString('en-US');
/** `pages`: 0 when it was not the size; `fit`: how many pages like these can be done, 0 when unknown. */
const tooLarge = (pages: number, fit: number): string => (!pages
  ? 'Making the accessible PDF took too long, so it was given up. Try again when fewer people typeset, or make it of one part of the document at a time.'
  : !fit && pages <= LONG_PAPER
    ? `This document takes too much memory for an accessible PDF, although it has only ${pages} ${pages === 1 ? 'page' : 'pages'}. A very large page or drawing can be the reason. Take it out, or put it in as a picture.`
  : `This document is too large for an accessible PDF: it has ${grouped(pages)} pages, and about ${grouped(fit ? Math.floor(fit / 10) * 10 || fit : MOST_PAGES)} like these can be done at once. Make one of each part, for example with \\includeonly.`);

/**
 * What the compiler's container needs for a paper, in GB, as measured with full
 * pages: the service, the writer and the comparison of the pages. 600 went in
 * with 0.9 and 1000 with 1.3, 800 did not with 0.9 nor 1200 with 1.3.
 */
const memoryFor = (pages: number): string => (0.4 + (0.8 * pages) / 1000).toFixed(1);
/** `pages`: 0 when they are not known. A short paper needs little: then it was the others. */
const outOfMemory = (pages: number): string => `The server ran out of memory, so the accessible PDF was given up. ${pages > LONG_PAPER
  ? `A paper of ${grouped(pages)} pages needs about ${memoryFor(pages)} GB. Try again when nobody else is typesetting, or make one part of the paper at a time with \\includeonly.`
  : 'Try again when nobody else is typesetting.'}`;

/** Why TeX made no whole PDF: how many errors, and the first with its place. */
function noPdf(errors: Obj[]): string {
  const [first] = errors;
  const { file, line } = place(first ?? {});
  const at = [file, line && `line ${line}`].filter(Boolean).join(', ');
  const why = [at, text(first?.message)].filter(Boolean).join(': ');
  return errors.length > 1
    ? `The document gives no complete PDF. It has ${errors.length} errors: fix the first one${why ? ` (${why})` : ''}, then try again.`
    : `The document gives no complete PDF${why ? ` (${why})` : ''}. Fix that first.`;
}

const NOT_HERE = 'This server cannot make accessible PDFs yet: its typesetting service has to be updated first.';

interface Answer { pages?: unknown; fit?: unknown; nested?: unknown; ok?: unknown; reason?: unknown; error?: unknown; pdf?: unknown; web?: unknown; report?: unknown; errors?: unknown }

async function ask(projectDir: string, fontsOf: string, rootFile: string, engine: string | undefined): Promise<Answer> {
  let res: Response;
  let body: string;
  try {
    res = await fetch(`${config.compilerUrl}/accessible`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // This PDF is read by people, so \today in it is today; the clock only has to be the same in both runs.
      body: JSON.stringify({ projectDir, fontsOf, rootFile, web: true, sourceDateEpoch: Math.floor(Date.now() / 1000), fixedClock: true, ...(engine ? { engine } : {}) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // A long run is answered with blanks first, so the limit or a cut connection may come here.
    body = await res.text();
  } catch (err) {
    if ((err as Error)?.name === 'TimeoutError') throw new AccessibleError('Making the accessible PDF took too long, so it was given up.', 422);
    throw new CompilerUnavailableError();
  }
  if (res.status === 404) throw new AccessibleError(NOT_HERE, 501);
  if (!res.ok) throw new CompilerUnavailableError();
  try { return obj(JSON.parse(body)) as Answer; } catch { return {}; }
}

/** A file the compiler says it made. It writes that folder, so a path out of it, or a link, is refused. */
function made(work: string, rel: unknown, start: RegExp): Buffer {
  const bytes = fs.readFileSync(safeJoin(work, String(rel)));
  if (!start.test(bytes.subarray(0, 32).toString('latin1'))) throw new Error('not the kind of file it should be');
  return bytes;
}

interface Built { rel: string | null; web: string | null; report: AccessibleReport }

async function build(projectId: string, branch: string, jobId: string, author: gitops.CommitAuthor | undefined, progress: (s: string) => void): Promise<Built> {
  const meta = await readMeta(projectId);
  // before the copy: an edit between the two makes the PDF count as older, never as newer
  const tree = await treeNow(projectId, branch);
  const files = unzip(await branchArchive(meta, branch, author));
  const root = meta.rootFile && files[meta.rootFile] ? meta.rootFile : guessRoot(files);
  if (!root) throw new AccessibleError('There is no main .tex file to typeset. Pick the main document first.', 422);

  const work = path.join(workRoot(), jobId);
  liveWork.add(jobId);
  try {
    fs.mkdirSync(work, { recursive: true });
    const { bavail, bsize } = fs.statfsSync(work);
    if (bavail * bsize - Object.values(files).reduce((sum, bytes) => sum + bytes.length, 0) < keepFree()) throw shortOfDisk();
    for (const [rel, bytes] of Object.entries(files)) {
      const abs = path.join(work, rel);
      if (!abs.startsWith(work + path.sep)) continue;
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, bytes);
    }
    // as many as the last typeset counted: said now, not after the minutes it takes to find out
    const long = outputOnDisk(projectId, branch, root)?.pages ?? 0;
    progress(`Typesetting a copy and marking its parts${long > LONG_PAPER ? `. ${grouped(long)} pages take several minutes, and about ${grouped(MOST_PAGES)} full pages are the most this can do` : ''}`);
    const answer = await ask(path.relative(config.dataDir, work), path.relative(config.dataDir, branchDir(projectId, branch)), root, meta.engine);
    const report = readReport(answer.report, files);
    if (answer.ok !== true) {
      const errors = (Array.isArray(answer.errors) ? answer.errors.map(obj) : []).filter((e) => e.type === 'error');
      const [first] = errors;
      const why = text(first?.message) ?? text(answer.error);
      if (answer.reason === 'changed') return { rel: null, web: null, report };
      if (answer.reason === 'typeset') throw new AccessibleError(noPdf(errors), 422);
      if (answer.reason === 'marks') {
        const at = [first?.file && path.basename(String(first.file)), Number.isInteger(first?.line) && `line ${first?.line}`].filter(Boolean).join(', ');
        if (why) console.warn(`[aldine] accessible PDF: the marked run stopped at ${at}: ${why}`);
        throw new AccessibleError(`The document typesets, but not with the marks an accessible PDF needs${text(first?.message) ? ` (${at ? `${at}: ` : ''}${text(first?.message)})` : ''}. This is a fault in Aldine, not in your document; please report it. Until then, leave out the package or command it stops at, or typeset with pdfLaTeX if the document allows it.`, 422);
      }
      if (answer.reason === 'unavailable') {
        const other = meta.engine === 'lualatex' ? 'LuaLaTeX' : meta.engine === 'xelatex' ? 'XeLaTeX' : null;
        throw new AccessibleError(other ? `This server cannot make accessible PDFs of papers typeset with ${other} yet.` : NOT_HERE, 501);
      }
      if (answer.reason === 'busy') throw new AccessibleError('Another accessible PDF is being made on this server. Try again in a minute.', 503);
      if (answer.reason === 'disk') throw shortOfDisk();
      if (answer.reason === 'memory') throw new AccessibleError(outOfMemory(count(answer.pages)), 503);
      if (answer.reason === 'stopped') throw new AccessibleError('It was stopped before the PDF was ready.', 422);
      if (answer.reason === 'direction') throw new AccessibleError('The document sets text from right to left, and with pdfLaTeX that would be read backwards. Choose LuaLaTeX or XeLaTeX under Compiler in the project settings.', 422);
      if (answer.reason === 'limit' && answer.nested === true) throw new AccessibleError('Boxes, tables or formulas stand in each other too deeply for an accessible PDF. Look for a command that puts itself into itself, and take some levels out.', 422);
      if (answer.reason === 'limit') throw new AccessibleError(tooLarge(count(answer.pages), count(answer.fit)), 422);
      if (why) console.warn(`[aldine] accessible PDF failed: ${why}`);
      throw new AccessibleError('The accessible PDF could not be made. This is a fault in Aldine, not in your document; please report it.', 500);
    }
    let pdf: Buffer;
    try { pdf = made(work, answer.pdf, /^%PDF-/); } catch (err) {
      console.warn(`[aldine] accessible PDF: ${(err as Error).message}`);
      throw new AccessibleError('The typesetting service named no PDF that can be read.', 500);
    }
    let web: Buffer | null = null;
    if (answer.web) {
      try { web = made(work, answer.web, /^<!doctype html/i); } catch (err) {
        console.warn(`[aldine] accessible web page: ${(err as Error).message}`);
        report.webError = 'failed';
      }
    }

    const rootDir = path.posix.dirname(root);
    const outDir = path.join(branchDir(projectId, branch), rootDir, '.aldine-out');
    fs.mkdirSync(outDir, { recursive: true });
    keepOutOfGit(outDir);
    const save = (bytes: Buffer, ext: 'pdf' | 'html'): string => {
      const name = `accessible-${jobId}-${tree}.${ext}`;
      const tmp = path.join(outDir, `${name}.${process.pid}.tmp`);
      fs.writeFileSync(tmp, bytes);
      fs.renameSync(tmp, path.join(outDir, name));
      return path.posix.join(rootDir === '.' ? '' : rootDir, '.aldine-out', name);
    };
    // the page first: whoever finds the PDF finds its page beside it
    const page = web && save(web, 'html');
    const rel = save(pdf, 'pdf');
    for (const f of fs.readdirSync(outDir)) {
      const of = ACCESSIBLE_FILE_RE.exec(f)?.[1];
      // written and renamed in one go, so a half one is a killed server's
      const half = /^accessible-[a-f0-9]{16}-.*\.tmp$/.test(f);
      if (half || (of && of !== jobId && !liveFiles.has(of))) fs.rmSync(path.join(outDir, f), { force: true });
    }
    return { rel, web: page, report };
  } finally {
    removeWork(work);
    liveWork.delete(jobId);
  }
}

/** The accessible PDF made last on this branch, and its web page, for those who may read it and not have one made (guests); null when there is none. */
export async function latestAccessible(projectId: string, branch: string): Promise<{ rel: string; web: string | null; madeAt: number } | null> {
  const meta = await readMeta(projectId);
  const rootDir = meta.rootFile ? path.posix.dirname(meta.rootFile) : '.';
  const outDir = path.join(branchDir(projectId, branch), rootDir, '.aldine-out');
  let best: { name: string; madeAt: number } | null = null;
  let names: string[] = [];
  try { names = fs.readdirSync(outDir); } catch { /* nothing typeset yet */ }
  for (const f of names) {
    if (ACCESSIBLE_FILE_RE.exec(f)?.[3] !== 'pdf') continue;
    const st = fs.lstatSync(path.join(outDir, f), { throwIfNoEntry: false });
    if (st?.isFile() && (!best || st.mtimeMs > best.madeAt)) best = { name: f, madeAt: st.mtimeMs };
  }
  if (!best) return null;
  const rel = (f: string) => path.posix.join(rootDir === '.' ? '' : rootDir, '.aldine-out', f);
  const web = best.name.replace(/pdf$/, 'html');
  return { rel: rel(best.name), web: names.includes(web) ? rel(web) : null, madeAt: best.madeAt };
}

export interface AccessibleJob {
  id: string;
  /** Who started it (user id or client key): only they see it. */
  owner: string;
  projectId: string;
  branch: string;
  /** running: in line too, see `waiting`. */
  state: 'running' | 'done' | 'failed';
  waiting: boolean;
  step: string;
  /** When it was asked for; once it has begun, when that was. */
  startedAt: number;
  finishedAt?: number;
  /** done: the PDF's output path, null when its pages did not look the same. */
  rel?: string | null;
  /** done: the web page's output path, null when there is none. */
  web?: string | null;
  report?: AccessibleReport;
  error?: string;
  status?: number;
  /** The dialogs that follow it, each with when it last asked how it is going. */
  askers: Map<string, number>;
  place: Place;
}

const jobs = new Map<string, AccessibleJob>();
/** The compiler makes one at a time too, but turns away whoever waits there for long. */
const line = new Line();
/** A place in line nobody has asked about for so long is given up. A browser lets a tab in the background ask once a minute. */
const AWAY_MS = 180_000;

function prune(now = Date.now()): void {
  for (const [id, j] of jobs) {
    if (j.state !== 'running' && now - (j.finishedAt ?? now) > JOB_TTL_MS) { jobs.delete(id); liveFiles.delete(id); }
  }
}

/** The one already waiting or running for the same person and branch, if any. */
export function currentAccessible(owner: string, projectId: string, branch: string): AccessibleJob | null {
  prune();
  for (const j of jobs.values()) if (j.state === 'running' && j.owner === owner && j.projectId === projectId && j.branch === branch) return j;
  return null;
}

/**
 * Whether this person has one waiting already, whatever it is of: each has one
 * place in line. One that runs is none, and a place nobody has asked about for
 * AWAY_MS is given up here, as it would be at its turn.
 */
export function waitsForAccessible(owner: string): boolean {
  for (const j of jobs.values()) {
    if (!j.waiting || j.owner !== owner) continue;
    if (isFollowed(j)) return true;
    forget(j);
  }
  return false;
}

/** Pages from before askers had names send none. They count one by one, and no name of a page looks like these. */
const OLD = 'old ';
const MAX_ASKERS = 50;
let olds = 0;
const askerOf = (asker: unknown): string | null => (typeof asker === 'string' && /^[\w-]{8,64}$/.test(asker) ? asker : null);
/** Whether one of its dialogs is still there. */
const isFollowed = (job: AccessibleJob): boolean => [...job.askers.values()].some((seen) => Date.now() - seen <= AWAY_MS);

/** Whoever asks for the one there is (currentAccessible): it stays in line until each of them has left. `asker`: the name the dialog gave itself. */
export function joinAccessible(job: AccessibleJob, asker?: unknown): AccessibleJob {
  const name = askerOf(asker) ?? `${OLD}${olds++}`;
  job.askers.set(name, Date.now());
  // the one not heard of for longest makes room
  if (job.askers.size > MAX_ASKERS) job.askers.delete([...job.askers].reduce((a, b) => (b[1] < a[1] ? b : a))[0]);
  return job;
}

/** A dialog has asked how it is going. One that never joined, or left, does not join by that. */
export function followAccessible(job: AccessibleJob, asker?: unknown): void {
  const name = askerOf(asker);
  if (name) { if (job.askers.has(name)) job.askers.set(name, Date.now()); return; }
  for (const own of job.askers.keys()) if (own.startsWith(OLD)) job.askers.set(own, Date.now());
}

/**
 * Takes a place in line, or starts at once when nobody is in front. The caller
 * has checked who may ask, and that the owner has no other place (waitsForAccessible). `begin`, asked when its turn comes, takes what the
 * run needs of its owner's share: until it says true the job waits and holds
 * nothing. `end` runs once after a job that began, whichever way it ended.
 */
export function startAccessible(projectId: string, branch: string, owner: string, author?: gitops.CommitAuthor, begin: () => boolean = () => true, end?: () => void, asker?: unknown): AccessibleJob {
  prune();
  const id = crypto.randomBytes(8).toString('hex');
  const job: AccessibleJob = { id, owner, projectId, branch, state: 'running', waiting: true, step: 'Starting', startedAt: Date.now(), askers: new Map(), place: {
    ready: () => {
      if (!isFollowed(job)) { forget(job); return false; }
      return begin();
    },
    run: () => {
      job.waiting = false;
      job.startedAt = Date.now();
      return work(job, author).finally(end);
    },
  } };
  joinAccessible(job, asker);
  liveFiles.add(id);
  jobs.set(id, job);
  line.join(job.place);
  return job;
}

function work(job: AccessibleJob, author: gitops.CommitAuthor | undefined): Promise<void> {
  return build(job.projectId, job.branch, job.id, author, (s) => { job.step = s; })
    .then(({ rel, web, report }) => { job.state = 'done'; job.rel = rel; job.web = web; job.report = report; if (!rel) liveFiles.delete(job.id); })
    .catch((cause: unknown) => {
      job.state = 'failed';
      liveFiles.delete(job.id);
      const err = isVolumeFull(cause) ? shortOfDisk() : cause;
      if (err instanceof AccessibleError) { job.error = err.message; job.status = err.status; }
      else if (err instanceof CompilerUnavailableError) { job.error = err.message; job.status = 503; }
      else if (/not found|bad branch/i.test(String((err as Error)?.message))) { job.error = 'Project or branch not found'; job.status = 404; }
      else { console.warn(`[aldine] accessible PDF failed: ${(err as Error)?.message ?? err}`); job.error = 'The accessible PDF could not be made on the server'; job.status = 500; }
    })
    .finally(() => { job.finishedAt = Date.now(); job.step = ''; });
}

/** One of those who asked is gone, and no other. The last one's leaving gives up the place in line; a job that has begun goes on. */
export function leaveAccessible(job: AccessibleJob, asker?: unknown): void {
  const name = askerOf(asker) ?? [...job.askers.keys()].find((own) => own.startsWith(OLD));
  if (name) job.askers.delete(name);
  if (job.waiting && !isFollowed(job)) forget(job);
}

function forget(job: AccessibleJob): void {
  line.leave(job.place);
  jobs.delete(job.id);
  liveFiles.delete(job.id);
}

/** The job, if it is this owner's, for this project, and still remembered. */
export function accessibleJob(projectId: string, id: string, owner: string): AccessibleJob | null {
  prune();
  const j = jobs.get(id);
  if (!j || j.projectId !== projectId || j.owner !== owner) return null;
  return j;
}

/** What a client sees of a job; `url` and `web` are where PDF and page are once it is done. */
export function accessibleView(j: AccessibleJob, url: (rel: string) => string): Record<string, unknown> {
  return {
    job: j.id,
    state: j.state,
    // when nothing runs and one waits all the same, its owner's own typesets hold it back
    step: !j.waiting ? j.step : line.busy ? 'Waiting for another accessible PDF on this server' : 'Waiting for your other typesets',
    ...(j.waiting ? { waiting: true } : {}),
    elapsedMs: (j.finishedAt ?? Date.now()) - j.startedAt,
    ...(j.state === 'done' ? { url: j.rel ? url(j.rel) : null, web: j.web ? url(j.web) : null, report: j.report } : {}),
    ...(j.state === 'failed' ? { error: j.error } : {}),
  };
}

/** How much is remembered (tests: nothing outlives its job). */
export function accessibleMemory(): { jobs: number; liveFiles: number } {
  prune();
  return { jobs: jobs.size, liveFiles: liveFiles.size };
}
