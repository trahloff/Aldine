import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';
import * as store from './store.js';
import * as gitops from './gitops.js';
import { phrasesIn, visible } from './hidden-text.js';

/**
 * The hidden-text check of the typeset PDF (docs/PRESUBMISSION.md, "Typeset
 * PDF"). The compiler reads the PDF (apps/compiler/pdfcheck.js) and answers
 * JSON: the words of each page with their boxes, the runs it found drawn but
 * not seen, and the strings a reader's tool reads besides the page text.
 * This server never parses the PDF; it hashes it, runs the source scan's
 * phrase rules on the extracted text, asks the compiler for SyncTeX lines
 * and keeps the result by the PDF's SHA-256 in the output cache, so opening
 * the panel or marking an item never checks again.
 *
 * ALDINE_PDF_CHECK: auto (default; "on" too) checks after every complete
 * typeset, on-demand only when a person asks in the panel, off never. A
 * project can choose auto or on-demand for itself. Nobody but a person
 * starts a check: no token, guest or assistant route reaches checkNow, and
 * an assistant's typeset is checked only when the project checks every
 * typeset anyway.
 */

export type PdfCheckMode = 'auto' | 'on-demand' | 'off';

const envMode = (raw: string | undefined): PdfCheckMode => {
  const v = (raw ?? '').trim().toLowerCase();
  if (v === 'off' || v === '0' || v === 'false') return 'off';
  if (v === 'on-demand' || v === 'ondemand' || v === 'manual') return 'on-demand';
  return 'auto';
};
const num = (raw: string | undefined, def: number) => { const n = Number(raw); return Number.isFinite(n) && n > 0 ? n : def; };

/** The server's settings, read per call so tests can change them. */
export function settings() {
  return {
    mode: envMode(process.env.ALDINE_PDF_CHECK),
    maxBytes: num(process.env.ALDINE_PDF_CHECK_MAX_MB, 50) * 1024 * 1024,
    maxPages: Math.floor(num(process.env.ALDINE_PDF_CHECK_MAX_PAGES, 300)),
    timeoutMs: num(process.env.ALDINE_PDF_CHECK_TIMEOUT_S, 60) * 1000,
    maxStreamBytes: num(process.env.ALDINE_PDF_CHECK_MAX_STREAM_MB, 256) * 1024 * 1024,
  };
}

/** The mode that applies to a project: off on the server wins, else the project's own choice, else the server's. */
export function modeOf(meta: Pick<store.ProjectMeta, 'pdfCheck'>): PdfCheckMode {
  const server = settings().mode;
  if (server === 'off') return 'off';
  return meta.pdfCheck === 'auto' || meta.pdfCheck === 'on-demand' ? meta.pdfCheck : server;
}

export type PdfItemKind = 'pdf-invisible' | 'pdf-tiny' | 'pdf-offpage' | 'pdf-hidden-layer' | 'pdf-unreadable' | 'pdf-overlap' | 'pdf-unplaced'
  | 'pdf-annotation' | 'pdf-metadata' | 'pdf-attachment' | 'pdf-instruction' | 'pdf-boilerplate' | 'pdf-extracts-differently' | 'pdf-not-checked';

export interface PdfItem {
  /** A hash of the check, the kind, the words and which occurrence it is (never the page). */
  id: string;
  kind: PdfItemKind;
  message: string;
  /** The words, clipped, invisible characters shown as ⟨U+…⟩. */
  snippet: string;
  /** 1-based; absent for document-level strings (metadata, outlines, attachments). */
  page?: number;
  /** [x0, y0, x1, y1] in pt from the page's top left. */
  box?: [number, number, number, number];
  /** The source line SyncTeX gives for the box, or null when it gives none in the project. */
  source?: { file: string; line: number } | null;
}

export interface StoredCheck {
  v: 2;
  sha256: string;
  bytes: number;
  checkedAt: string;
  durationMs: number;
  pages: number | null;
  checkedPages: number;
  renderedPages: number;
  dpi: number;
  renderer: string | null;
  /** Why the check ended early, and after which page. */
  stopped: { reason: string; afterPage: number } | null;
  notes: string[];
  /** Why the PDF was not checked at all (too large, not a PDF, encrypted), and what kind of reason. */
  notChecked?: string;
  notCheckedKind?: 'limit' | 'not-pdf' | 'encrypted' | 'unreadable' | 'memory' | 'crash';
  /** Every page read and rendered to the end. */
  complete: boolean;
  /** What was checked only partly, each also a "Not checked" item. */
  partial: Array<{ page?: number; reason: string }>;
  /** It ended for a reason another run may not meet (time, memory, a crash): shown, never reused. */
  transient: boolean;
  truncated: boolean;
  items: PdfItem[];
}

/** What the compiler answers on POST /pdf-check. */
interface CompilerAnswer {
  ok: boolean; reason?: string; error?: string;
  sha256?: string | null; bytes?: number; notChecked?: string; notCheckedKind?: StoredCheck['notCheckedKind'];
  complete?: boolean; partial?: Array<{ page?: number; reason: string }>; transient?: boolean;
  pages?: number | null; checkedPages?: number; renderedPages?: number; dpi?: number; renderer?: string | null;
  stopped?: { reason: string; afterPage: number } | null; notes?: string[]; truncated?: boolean; durationMs?: number;
  words?: Array<{ n: number; words: Array<[string, number, number, number, number]>; order: number[] }>;
  items?: Array<{ page: number; kind: string; reason: string; box: number[]; words: string; count: number; drawn?: string }>;
  strings?: Array<{ where: string; page?: number; box?: number[] | null; key?: string; name?: string; size?: number; subtype?: string; hidden?: boolean; outside?: boolean; apHidden?: boolean; unshown?: boolean; text?: string }>;
}

export const MAX_ITEMS = 300;
const SNIPPET = 160;
const MAX_SOURCE_LOOKUPS = 100;
const METADATA_LONG = 200;
const CACHE_MAX_FILES = 2000;

const cacheRoot = () => path.join(config.cacheDir, 'pdf-check');
const resultFile = (sha: string) => path.join(cacheRoot(), `${sha}.json`);
const branchFile = (projectId: string, branch: string) => path.join(cacheRoot(), 'branches', `${crypto.createHash('sha256').update(`${projectId}\0${branch}`).digest('hex').slice(0, 32)}.json`);

const clipText = (s: string, n = SNIPPET) => { const a = Array.from(s.replace(/\s+/g, ' ').trim()); return a.length > n ? `${a.slice(0, n).join('')}…` : a.join(''); };
const shown = (s: string) => visible(clipText(s));
const quote = (s: string) => `“${clipText(s, 120)}”`;

// ---------------------------------------------------------------------------
// The PDF on disk
// ---------------------------------------------------------------------------

/** Where latexmk writes the PDF for rootFile: "paper/main.tex" → "paper/.aldine-out/main.pdf". */
export function pdfRelOf(rootFile: string): string {
  const dir = path.posix.dirname(rootFile || 'main.tex');
  const base = path.posix.basename(rootFile || 'main.tex').replace(/\.tex$/i, '');
  return path.posix.join(dir === '.' ? '' : dir, '.aldine-out', `${base}.pdf`);
}

const hashes = new Map<string, { sig: string; sha: string }>();
/** The SHA-256 of a file, kept while its size, mtime and inode stay the same; null when it is not there. */
export async function fileSha(abs: string): Promise<{ sha: string; size: number; mtimeMs: number } | null> {
  let st: fs.Stats;
  try { st = await fs.promises.stat(abs); } catch { return null; }
  if (!st.isFile()) return null;
  const sig = `${st.size}:${st.mtimeMs}:${st.ino}`;
  const hit = hashes.get(abs);
  if (hit && hit.sig === sig) return { sha: hit.sha, size: st.size, mtimeMs: st.mtimeMs };
  const h = crypto.createHash('sha256');
  try {
    await new Promise<void>((resolve, reject) => fs.createReadStream(abs).on('data', (c) => h.update(c)).on('end', () => resolve()).on('error', reject));
  } catch { return null; }
  const sha = h.digest('hex');
  if (hashes.size >= 5000) hashes.delete(hashes.keys().next().value!);
  hashes.set(abs, { sig, sha });
  return { sha, size: st.size, mtimeMs: st.mtimeMs };
}

/** The branch's PDF of its main document as it is on disk now. */
export async function currentPdf(projectId: string, branch: string, rootFile: string) {
  const rel = pdfRelOf(rootFile);
  const f = await fileSha(path.join(store.branchDir(projectId, branch), rel));
  return f ? { rel, ...f } : null;
}

// ---------------------------------------------------------------------------
// Stored results and the branch's last typeset
// ---------------------------------------------------------------------------

export function readStored(sha: string): StoredCheck | null {
  if (!/^[0-9a-f]{64}$/.test(sha)) return null;
  try {
    const r = JSON.parse(fs.readFileSync(resultFile(sha), 'utf8')) as StoredCheck;
    return r && r.v === 2 && r.sha256 === sha && Array.isArray(r.items) ? r : null;
  } catch { return null; }
}

function writeStored(r: StoredCheck): void {
  fs.mkdirSync(cacheRoot(), { recursive: true });
  const tmp = `${resultFile(r.sha256)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(r));
  fs.renameSync(tmp, resultFile(r.sha256));
  prune();
}

let pruned = 0;
/** Keeps the newest CACHE_MAX_FILES results; looked at once every 50 writes. */
function prune(): void {
  if (++pruned % 50 !== 1) return;
  try {
    const files = fs.readdirSync(cacheRoot()).filter((f) => /^[0-9a-f]{64}\.json$/.test(f))
      .map((f) => ({ f, t: fs.statSync(path.join(cacheRoot(), f)).mtimeMs })).sort((a, b) => b.t - a.t);
    for (const { f } of files.slice(CACHE_MAX_FILES)) fs.rmSync(path.join(cacheRoot(), f), { force: true });
  } catch { /* the cache is best effort */ }
}

/** What a branch's last complete typeset was: its PDF's hash and the project snapshot it was typeset from. */
export interface TypesetRecord { sha256: string; snapshot: string; head: string; at: string; pdf: string }
/** The last check run for the branch, whichever PDF it read. */
interface BranchRecord { typeset?: TypesetRecord; lastChecked?: string }

function readBranch(projectId: string, branch: string): BranchRecord {
  try { return JSON.parse(fs.readFileSync(branchFile(projectId, branch), 'utf8')) as BranchRecord; } catch { return {}; }
}
function writeBranch(projectId: string, branch: string, rec: BranchRecord): void {
  const f = branchFile(projectId, branch);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(rec));
  fs.renameSync(tmp, f);
}

// ---------------------------------------------------------------------------
// From the compiler's answer to items
// ---------------------------------------------------------------------------

const VISIBILITY_KIND: Record<string, PdfItemKind> = {
  invisible: 'pdf-invisible', tiny: 'pdf-tiny', offpage: 'pdf-offpage', 'hidden-layer': 'pdf-hidden-layer', 'extracts-differently': 'pdf-extracts-differently',
  unreadable: 'pdf-unreadable', overlap: 'pdf-overlap', unplaced: 'pdf-unplaced',
};

const WHERE: Record<string, string> = {
  annotation: 'an annotation', info: 'the document information', xmp: 'the XMP metadata', outline: 'a bookmark (outline) title',
  attachment: 'an attached file', actualtext: 'an /ActualText replacement text', alt: 'an /Alt description',
  unplaced: 'text the check could not place', 'page-text': 'the text of a page past the word limit',
};

type Draft = Omit<PdfItem, 'id' | 'source'> & { key: string; lookup?: boolean };

/** Phrases in the words of the pages, in content-stream order (uncropped) and in reading order. */
function textPhrases(pages: NonNullable<CompilerAnswer['words']>): Draft[] {
  const out: Draft[] = [];
  const seen = new Set<string>();
  const orders: Array<(p: (typeof pages)[number]) => number[]> = [
    (p) => p.words.map((_, i) => i),
    (p) => (Array.isArray(p.order) ? p.order.filter((i) => Number.isInteger(i) && i >= 0 && i < p.words.length) : []),
  ];
  for (const order of orders) {
    // one text over every page, each word's start offset with its page and index
    const starts: number[] = [];
    const where: Array<[number, number]> = [];
    let text = '';
    pages.forEach((p, pi) => {
      for (const i of order(p)) {
        const w = p.words[i];
        if (!Array.isArray(w) || typeof w[0] !== 'string') continue;
        if (text) text += ' ';
        starts.push(text.length);
        where.push([pi, i]);
        text += w[0];
      }
      text += '\n';
    });
    const wordAt = (off: number) => {
      let lo = 0, hi = starts.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= off) lo = mid; else hi = mid - 1; }
      return lo;
    };
    for (const hit of phrasesIn(text)) {
      if (!starts.length) break;
      const a = wordAt(hit.from), b = wordAt(Math.max(hit.from, hit.to - 1));
      const [pi, wi] = where[a];
      const key = `${hit.kind}\0${pi}\0${wi}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const page = pages[pi];
      let box: [number, number, number, number] | undefined;
      const words: string[] = [];
      for (let k = a; k <= b && k < a + 200; k++) {
        const [qi, qw] = where[k];
        if (qi !== pi) break;
        const w = page.words[qw];
        words.push(w[0]);
        const wb: [number, number, number, number] = [w[1], w[2], w[3], w[4]];
        box = box ? [Math.min(box[0], wb[0]), Math.min(box[1], wb[1]), Math.max(box[2], wb[2]), Math.max(box[3], wb[3])] : wb;
      }
      const kind: PdfItemKind = hit.kind === 'instruction' ? 'pdf-instruction' : 'pdf-boilerplate';
      out.push({
        key: `${kind}\0text\0${words.join(' ')}`, kind, page: page.n, box, lookup: true,
        message: hit.kind === 'instruction'
          ? `An instruction to a model reviewer in the PDF's text: ${quote(hit.phrase)}`
          : `Chat-assistant wording in the PDF's text: ${quote(hit.phrase)}`,
        snippet: shown(words.join(' ')),
      });
    }
  }
  return out;
}

/** Items for the strings a reader's tool reads besides the page text. */
function stringItems(strings: NonNullable<CompilerAnswer['strings']>): Draft[] {
  const out: Draft[] = [];
  for (const s of strings) {
    const text = typeof s.text === 'string' ? s.text : '';
    const label = WHERE[s.where] ?? s.where;
    const phrases = text ? phrasesIn(text) : [];
    const box = Array.isArray(s.box) && s.box.length === 4 && s.box.every(Number.isFinite) ? s.box as [number, number, number, number] : undefined;
    const at = { ...(Number.isInteger(s.page) ? { page: s.page } : {}), ...(box ? { box } : {}) };
    for (const p of phrases.slice(0, 3)) {
      const kind: PdfItemKind = p.kind === 'instruction' ? 'pdf-instruction' : 'pdf-boilerplate';
      out.push({
        key: `${kind}\0${s.where}\0${s.key ?? s.name ?? ''}\0${text}`, kind, ...at, lookup: !!box,
        message: `${p.kind === 'instruction' ? 'An instruction to a model reviewer' : 'Chat-assistant wording'} in ${label}${s.key ? ` (${s.key})` : ''}: ${quote(p.phrase)}`,
        snippet: shown(text),
      });
    }
    if (s.where === 'annotation' && (s.hidden || s.outside || s.apHidden || s.unshown) && !phrases.length) {
      const what = s.hidden ? 'A hidden annotation' : s.apHidden ? 'An annotation whose text is not visibly drawn' : s.unshown ? 'Annotation text no viewer shows' : 'An annotation outside the page';
      out.push({
        key: `pdf-annotation\0${s.subtype ?? ''}\0${text}`, kind: 'pdf-annotation', ...at, lookup: !!box,
        message: `${what}${s.subtype ? ` (${s.subtype})` : ''}: a reader does not see it, a tool that reads annotations does`,
        snippet: shown(text),
      });
    }
    if ((s.where === 'info' || s.where === 'xmp') && !phrases.length && Array.from(text).length > METADATA_LONG) {
      out.push({
        key: `pdf-metadata\0${s.where}\0${s.key ?? ''}\0${text}`, kind: 'pdf-metadata',
        message: `${s.where === 'xmp' ? 'XMP metadata' : 'Document information'} field ${s.key ?? ''} has ${Array.from(text).length} characters: metadata a reader rarely opens`,
        snippet: shown(text),
      });
    }
    if (s.where === 'attachment') {
      out.push({
        key: `pdf-attachment\0${s.name ?? ''}\0${s.size ?? 0}`, kind: 'pdf-attachment', ...at,
        message: `An attached file: ${quote(s.name || 'unnamed')}${s.size ? ` (${s.size} bytes)` : ''}${text ? (phrases.length ? '; its text has the wording flagged above' : '; its text has no flagged wording') : ''}`,
        snippet: shown(text || s.name || ''),
      });
    }
  }
  return out;
}

const VISIBILITY_MESSAGE: Record<string, (reason: string, words: string, drawn?: string) => string> = {
  invisible: (reason) => (/^invisible text over/.test(reason)
    ? `${reason[0].toUpperCase()}${reason.slice(1)}: the text layer of a scan, or text hidden under a picture`
    : `Drawn but not visible when the page is rendered: ${reason}`),
  tiny: (reason) => (/under/.test(reason) ? `Tiny in the PDF: ${reason}` : `Tiny in the PDF: ${reason}, under 1 pt`),
  offpage: (reason) => `Drawn ${reason}: no reader sees it, a text extractor reads it`,
  'hidden-layer': () => 'In a layer that is off by default: not shown, but in the text',
  'extracts-differently': (reason, words, drawn) => (drawn
    ? `Extracts differently from how it is drawn (${reason}): drawn ${quote(drawn)}, extracted as ${quote(words)}`
    : `Extracts differently from how it is drawn: ${reason}; extracted as ${quote(words)}`),
  unreadable: (reason) => `Drawn, but not readable: ${reason}`,
  overlap: () => 'Text hidden by other text drawn in the same place',
  unplaced: (reason) => `${reason[0].toUpperCase()}${reason.slice(1)}; it was checked only for wording`,
};

/** A part of the PDF the check could not read whole: an item of its own, so the panel never says "nothing found" for it. */
function partialItems(partial: NonNullable<CompilerAnswer['partial']>): Draft[] {
  return partial.filter((p) => p && typeof p.reason === 'string').map((p) => ({
    key: `pdf-not-checked\0${p.reason}`, kind: 'pdf-not-checked' as const, ...(Number.isInteger(p.page) ? { page: p.page } : {}),
    message: `Not checked: ${p.reason}`, snippet: '',
  }));
}

function visibilityItems(items: NonNullable<CompilerAnswer['items']>): Draft[] {
  return items.filter((i) => i && VISIBILITY_KIND[i.kind] && typeof i.words === 'string').map((i) => ({
    key: `${VISIBILITY_KIND[i.kind]}\0${i.reason}\0${i.words}`,
    kind: VISIBILITY_KIND[i.kind], page: i.page, lookup: true,
    ...(Array.isArray(i.box) && i.box.length === 4 && i.box.every(Number.isFinite) ? { box: i.box as [number, number, number, number] } : {}),
    message: (VISIBILITY_MESSAGE[i.kind] ?? ((r: string) => r))(i.reason, i.words, i.drawn),
    snippet: shown(i.words),
  }));
}

/** The answer's items with ids: the kind and words decide the id, a repeat is told apart by its count. */
export function itemsFromAnswer(ans: CompilerAnswer): { items: Array<PdfItem & { lookup?: boolean }>; truncated: boolean } {
  const drafts = [...partialItems(ans.partial ?? []), ...visibilityItems(ans.items ?? []), ...textPhrases(ans.words ?? []), ...stringItems(ans.strings ?? [])];
  const copies = new Map<string, number>();
  const out: Array<PdfItem & { lookup?: boolean }> = [];
  for (const d of drafts) {
    const n = copies.get(d.key) ?? 0;
    copies.set(d.key, n + 1);
    const { key, ...rest } = d;
    out.push({ ...rest, id: crypto.createHash('sha256').update(['pdf', key, String(n)].join('\0')).digest('hex').slice(0, 16) });
  }
  return { items: out.slice(0, MAX_ITEMS), truncated: !!ans.truncated || out.length > MAX_ITEMS };
}

// ---------------------------------------------------------------------------
// Running a check
// ---------------------------------------------------------------------------

class CompilerDown extends Error {}
/** A compiler from before the check answers its routes 404. */
class CompilerTooOld extends Error {}

async function compiler<T>(route: string, body: unknown, timeoutMs: number): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${config.compilerUrl}${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  } catch { throw new CompilerDown(); }
  if (res.status === 404) throw new CompilerTooOld();
  if (res.status >= 500) throw new CompilerDown();
  try { return (await res.json()) as T; } catch { throw new CompilerDown(); }
}

const relProjectDir = (projectId: string, branch: string) => path.relative(config.dataDir, store.branchDir(projectId, branch));

/**
 * Whether a stored result stands for its PDF, so no check runs again: a
 * check that ended for a reason another run may not meet (time, memory, a
 * crash) never does, nor one refused by a limit an administrator may raise.
 */
const reusable = (r: StoredCheck) => !r.transient && r.notCheckedKind !== 'limit';

// SyncTeX lines belong to a project and branch, not to a PDF: two projects can typeset the same bytes.
const sourcesFile = (projectId: string, branch: string, sha: string) => path.join(cacheRoot(), 'sources', `${crypto.createHash('sha256').update(`${projectId}\0${branch}\0${sha}`).digest('hex').slice(0, 40)}.json`);
type Sources = Record<string, { file: string; line: number } | null>;
function readSources(projectId: string, branch: string, sha: string): Sources | null {
  try { return JSON.parse(fs.readFileSync(sourcesFile(projectId, branch, sha), 'utf8')) as Sources; } catch { return null; }
}
function writeSources(projectId: string, branch: string, sha: string, src: Sources): void {
  const f = sourcesFile(projectId, branch, sha);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(`${f}.${process.pid}.tmp`, JSON.stringify(src));
  fs.renameSync(`${f}.${process.pid}.tmp`, f);
}

/** The project's SyncTeX lines for a check's items with a box, while the PDF on disk is still the checked one. */
async function lookUpSources(projectId: string, branch: string, rootFile: string, rel: string, stored: StoredCheck): Promise<void> {
  const look = stored.items.filter((i) => i.page && i.box && i.kind !== 'pdf-not-checked').slice(0, MAX_SOURCE_LOOKUPS);
  const src: Sources = {};
  if (look.length) {
    try {
      const r = await compiler<{ ok?: boolean; changed?: boolean; sources?: Array<{ file: string; line: number } | null> }>('/pdf-check/synctex', {
        projectDir: relProjectDir(projectId, branch), rootFile, pdf: rel, sha256: stored.sha256,
        points: look.map((i) => ({ page: i.page, x: i.box![0] + Math.min(5, (i.box![2] - i.box![0]) / 2), y: (i.box![1] + i.box![3]) / 2 })),
      }, 60_000);
      if (r.changed) return;
      look.forEach((i, k) => {
        const s = r.sources?.[k];
        src[i.id] = s && typeof s.file === 'string' && !path.isAbsolute(s.file) && !s.file.split(/[\\/]/).includes('..') && Number.isInteger(s.line) ? { file: s.file, line: s.line } : null;
      });
    } catch { return; }
  }
  writeSources(projectId, branch, stored.sha256, src);
}

/** The last failure per branch, and the branches waiting for a check in order, at most one entry each (memory only). */
const failures = new Map<string, { at: string; message: string }>();
const pending = new Map<string, { projectId: string; branch: string }>();
let working: string | null = null;
let idleWaiters: Array<() => void> = [];
const MAX_PENDING = 32;
/** Branches of one project waiting at once: one project's branches cannot fill the queue. */
const MAX_PENDING_PER_PROJECT = 2;
/** Checks run, not served from the cache: the tests read it. */
export const checkRuns = { n: 0 };

const bkeyOf = (projectId: string, branch: string) => `${projectId}\0${branch}`;
/** Whether a check of the branch is waiting or running. */
export const isChecking = (projectId: string, branch: string) => pending.has(bkeyOf(projectId, branch)) || working === bkeyOf(projectId, branch);
/** Resolves when no check is waiting or running (tests). */
export const checksIdle = () => (pending.size || working ? new Promise<void>((r) => idleWaiters.push(r)) : Promise.resolve());

/**
 * Queues a check of the branch's PDF and returns at once: false when the
 * queue is full (the branch then shows the check as busy). One entry per
 * branch: a branch already waiting keeps its place, and its check reads
 * whatever PDF is on disk when its turn comes. `force` checks again even a
 * PDF with a stored result (the person's "Check the typeset PDF").
 */
export function queueCheck(projectId: string, branch: string, force = false): boolean {
  const key = bkeyOf(projectId, branch);
  if (!pending.has(key)) {
    let mine = 0;
    for (const j of pending.values()) if (j.projectId === projectId) mine++;
    if (pending.size >= MAX_PENDING || mine >= MAX_PENDING_PER_PROJECT) {
      failures.set(key, { at: new Date().toISOString(), message: 'Too many PDF checks are waiting on this server; check again in a few minutes.' });
      return false;
    }
    pending.set(key, { projectId, branch });
  }
  if (force) forced.add(key);
  void pump();
  return true;
}
const forced = new Set<string>();

async function pump(): Promise<void> {
  if (working) return;
  while (pending.size) {
    const [key, job] = pending.entries().next().value!;
    pending.delete(key);
    working = key;
    const force = forced.delete(key);
    try { await runCheck(job.projectId, job.branch, force); } catch { /* recorded as a failure where it can be */ }
    working = null;
  }
  const w = idleWaiters;
  idleWaiters = [];
  for (const r of w) r();
}

function rememberChecked(projectId: string, branch: string, sha: string): void {
  const rec = readBranch(projectId, branch);
  if (rec.lastChecked === sha) return;
  try { writeBranch(projectId, branch, { ...rec, lastChecked: sha }); } catch { /* best effort */ }
}

async function runCheck(projectId: string, branch: string, force: boolean): Promise<void> {
  const bkey = bkeyOf(projectId, branch);
  const meta = await store.readMeta(projectId);
  if (modeOf(meta) === 'off') return;
  const now = await currentPdf(projectId, branch, meta.rootFile);
  if (!now) return;
  const cached = readStored(now.sha);
  if (cached && (reusable(cached) && (!force || cached.complete || cached.notCheckedKind))) {
    rememberChecked(projectId, branch, now.sha);
    failures.delete(bkey);
    if (!readSources(projectId, branch, now.sha)) await lookUpSources(projectId, branch, meta.rootFile, now.rel, cached);
    return;
  }
  const s = settings();
  let ans: CompilerAnswer;
  try {
    ans = await compiler<CompilerAnswer>('/pdf-check', { projectDir: relProjectDir(projectId, branch), pdf: now.rel, maxBytes: s.maxBytes, maxPages: s.maxPages, timeoutMs: s.timeoutMs, maxStreamBytes: s.maxStreamBytes }, s.timeoutMs + 30_000);
  } catch (err) {
    failures.set(bkey, { at: new Date().toISOString(), message: err instanceof CompilerTooOld
      ? 'The typesetting service is older than this server and cannot check PDFs; ask whoever runs this server to update the compiler image.'
      : 'The typesetting service did not answer, so the PDF was not checked.' });
    return;
  }
  if (!ans.ok) {
    failures.set(bkey, { at: new Date().toISOString(), message: ans.reason === 'unavailable'
      ? `The typesetting service cannot check PDFs (${ans.error ?? 'it has no pdf.js'}); ask whoever runs this server to update the compiler.`
      : ans.reason === 'busy' ? 'The typesetting service was busy with other checks; check again in a minute.' : `The PDF was not checked: ${ans.error ?? 'the typesetting service refused it'}.` });
    return;
  }
  checkRuns.n++;
  const sha = typeof ans.sha256 === 'string' && /^[0-9a-f]{64}$/.test(ans.sha256) ? ans.sha256 : null;
  if (!sha) {
    failures.set(bkey, { at: new Date().toISOString(), message: ans.notChecked ?? 'The PDF was not checked.' });
    return;
  }
  const { items, truncated } = itemsFromAnswer(ans);
  const stored: StoredCheck = {
    v: 2, sha256: sha, bytes: ans.bytes ?? now.size, checkedAt: new Date().toISOString(), durationMs: ans.durationMs ?? 0,
    pages: ans.pages ?? null, checkedPages: ans.checkedPages ?? 0, renderedPages: ans.renderedPages ?? 0, dpi: ans.dpi ?? 100, renderer: ans.renderer ?? null,
    stopped: ans.stopped ?? null, notes: Array.isArray(ans.notes) ? ans.notes.filter((n) => typeof n === 'string').slice(0, 20) : [],
    ...(ans.notChecked ? { notChecked: ans.notChecked, notCheckedKind: ans.notCheckedKind ?? 'crash' } : {}),
    complete: !!ans.complete && !ans.notChecked,
    partial: Array.isArray(ans.partial) ? ans.partial.filter((p) => p && typeof p.reason === 'string').slice(0, 50).map((p) => ({ ...(Number.isInteger(p.page) ? { page: p.page } : {}), reason: p.reason })) : [],
    transient: !!ans.transient,
    truncated, items: items.map(({ lookup, ...i }) => i),
  };
  writeStored(stored);
  failures.delete(bkey);
  rememberChecked(projectId, branch, sha);
  await lookUpSources(projectId, branch, meta.rootFile, now.rel, stored);
}

/**
 * Called after a typeset whose PDF is complete (shown, not cut short, and a
 * finished PDF file): records what it was typeset from and, when the project
 * checks every typeset, queues a check. `snapshotOf` is the project snapshot
 * taken as the typeset started. Never throws.
 */
export async function afterTypeset(projectId: string, branch: string, snapshotOf: Promise<string | null>): Promise<void> {
  try {
    const snapshot = await snapshotOf;
    const meta = await store.readMeta(projectId);
    const mode = modeOf(meta);
    if (mode === 'off') return;
    const pdf = await currentPdf(projectId, branch, meta.rootFile);
    if (!pdf) return;
    if (snapshot) {
      const rec = readBranch(projectId, branch);
      writeBranch(projectId, branch, { ...rec, typeset: { sha256: pdf.sha, snapshot, head: await gitops.branchHead(projectId, branch), at: new Date().toISOString(), pdf: pdf.rel } });
    }
    if (mode === 'auto') queueCheck(projectId, branch);
  } catch { /* a check is never worth a failed typeset */ }
}

// ---------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------

export interface PdfCheckView {
  /** The mode that applies, the server's own and the project's choice. */
  mode: PdfCheckMode; serverMode: PdfCheckMode; projectMode: 'auto' | 'on-demand' | null;
  /**
   * checked: every page read and rendered; partial: some of it was not (each
   * part a "Not checked" item); not-checked: the PDF on disk has no check, or
   * one that read nothing (see `checked.notChecked`); running: waiting or
   * running; failed: the last try did not reach a result.
   */
  state: 'off' | 'no-pdf' | 'running' | 'checked' | 'partial' | 'not-checked' | 'failed';
  /** The PDF on disk now. */
  pdf: { path: string; sha256: string; bytes: number; typesetAt: string } | null;
  /** The check whose items are listed; for another PDF than the one on disk when it is from an earlier typeset. */
  checked: Omit<StoredCheck, 'items' | 'v'> | null;
  /** The listed check read an earlier PDF than the one on disk. */
  earlierPdf: boolean;
  /** The project changed since the typeset that made the checked PDF: typeset again, then check. */
  projectChanged: boolean;
  failure: { at: string; message: string } | null;
}

/** The branch's PDF check as the panel shows it, and its items with this project's source lines. Reads only; starts no check. */
export async function pdfCheckView(projectId: string, branch: string, snapshot: () => Promise<string>): Promise<{ view: PdfCheckView; items: PdfItem[] }> {
  const meta = await store.readMeta(projectId);
  const mode = modeOf(meta);
  const base = { mode, serverMode: settings().mode, projectMode: meta.pdfCheck === 'auto' || meta.pdfCheck === 'on-demand' ? meta.pdfCheck : null } as const;
  if (mode === 'off') return { view: { ...base, state: 'off', pdf: null, checked: null, earlierPdf: false, projectChanged: false, failure: null }, items: [] };
  const pdf = await currentPdf(projectId, branch, meta.rootFile);
  const rec = readBranch(projectId, branch);
  const current = pdf ? readStored(pdf.sha) : null;
  const shownCheck = current ?? (rec.lastChecked ? readStored(rec.lastChecked) : null);
  const failure = failures.get(bkeyOf(projectId, branch)) ?? null;
  let projectChanged = false;
  if (shownCheck && rec.typeset && rec.typeset.sha256 === shownCheck.sha256) projectChanged = (await snapshot()) !== rec.typeset.snapshot;
  const state: PdfCheckView['state'] = !pdf ? 'no-pdf'
    : isChecking(projectId, branch) ? 'running'
      : current ? (current.notChecked ? 'not-checked' : current.complete ? 'checked' : 'partial')
        : failure ? 'failed' : 'not-checked';
  const sources = shownCheck ? readSources(projectId, branch, shownCheck.sha256) ?? {} : {};
  const items = (shownCheck?.items ?? []).map((i) => (i.id in sources ? { ...i, source: sources[i.id] } : i));
  return {
    view: {
      ...base, state,
      pdf: pdf ? { path: pdf.rel, sha256: pdf.sha, bytes: pdf.size, typesetAt: new Date(pdf.mtimeMs).toISOString() } : null,
      checked: shownCheck ? (({ v, items: _i, ...rest }) => rest)(shownCheck) : null,
      earlierPdf: !!shownCheck && !!pdf && shownCheck.sha256 !== pdf.sha,
      projectChanged,
      failure: state === 'failed' ? failure : null,
    },
    items,
  };
}

/** Forget memory state (tests). */
export function resetForTest(): void { failures.clear(); pending.clear(); forced.clear(); hashes.clear(); }
