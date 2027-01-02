import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { branchDir, fileExists, listFiles, readFile, readMeta, updateMeta, type ProjectMeta } from './store.js';
import { detectRoot, isDocument, refusedRootCandidate } from './root.js';
import { invalidRootFile, isHiddenPath, nameKey, safeJoin } from './util.js';
import { betweenRewrites, FilesBusyError, isRewriting, outlivedRewrite, rewriteCount, rewriting, rewritingSince, settledOrShut } from './rewriting.js';
import { externalDocuments, MAX_EXTERNAL_DOCUMENTS } from './externaldocs.js';
import { changedSinceRun, documentsRead, labelsHash, readsOldLabels } from './auxfiles.js';
import { ensureWorktree, branchHeadTime, renamedTo } from './gitops.js';
import { writeProjectFile } from './projectwrite.js';
import { projectSnapshot } from './presubmission.js';
import * as pdfcheck from './pdfcheck.js';
import { flushBranchDocs, signalAgentTypeset, signalTypesetFinished, signalTypesetWaiting, textRev } from './collab.js';
import { endLive, liveAfterTypeset } from './live.js';
import { noteCompile } from './activity.js';
import { foldSignOffs } from './signoffs.js';
import { explained } from './explainrun.js';
import { unexplained, type RawError } from './texcause.js';

/** `context`: the source line TeX was reading when it failed (the compiler's
 *  parser reconstructs it from the log's "l.<n>" line). `source`: the tool
 *  that raised the row — set by the Agent API from the message's prefix. */
export interface CompileError { type: 'error' | 'warning' | 'typesetting'; line: number | null; message: string; file?: string; context?: string; source?: string;
  /** TeX gave up at this error, with or without saying that there is no PDF (signoffs.ts). */
  stopped?: 'here' | 'no-pdf';
  /** A warning the list opens for: it says why what the PDF shows may be wrong. */
  open?: true;
  /** What to do, where the sources say more than TeX's message (texcause.ts). */
  hint?: string }

export interface CompileResult {
  ok: boolean;
  /** Stopped before it reached the compiler: nothing on disk changed. Not sent. */
  neverRan?: boolean;
  /** The document this run typeset: the project's main document, or the one the request named. */
  rootFile?: string;
  timedOut?: boolean;
  /** Someone stopped this run (POST …/compile/stop) before it finished. */
  stopped?: boolean;
  exitCode?: number;
  pdf: string | null;      // path relative to branch dir (.aldine-out/main.pdf)
  pdfUrl: string | null;   // URL the client can fetch
  /** This run took the PDF away and the compiler put the last one back: pdfUrl
   *  is null, since the run has none, and the editor shows this one as old. */
  earlierPdfUrl?: string;
  /** This run produced no PDF: pdfUrl is the last one that did, unchanged. */
  pdfStale?: boolean;
  /** The PDF behind pdfUrl is of a run that reported errors: with pdfStale of
   *  an earlier one, without it of this one or of these same sources. Null
   *  when nobody knows. */
  pdfErrors?: boolean | null;
  /** Page count of this run's PDF (from the engine's log); absent when unknown or stale. */
  pages?: number;
  /** mtime (ms) of the file behind pdfUrl when it was last shown. With pdfStale
   *  a newer file on disk means that PDF was overwritten (a halt-on-error run
   *  truncates it), so the "previous" one no longer exists to link to. */
  pdfWrittenAt?: number;
  /** This run halted on an error after it had started writing the PDF: the
   *  file on disk is its partial output, and the previous typeset's PDF no
   *  longer exists anywhere but in clients that already loaded it. */
  pdfTruncated?: boolean;
  /** Identifies the run whose PDF pdfUrl serves; SyncTeX lookups pass it back
   *  so a jump is refused instead of resolving against a different run. */
  compileId?: number;
  /** Identifies THIS run; unlike compileId it is never reused (an unchanged
   *  document recompiled keeps its compileId and URL), so it is the only safe
   *  ordering key for "is a newer typeset already on the branch?". */
  runId: number;
  synctex: string | null;  // path relative to branch dir; informational
  log: string;
  errors: CompileError[];
  durationMs: number;
  error?: string;
  /** Paths in the source count from the project's top folder (topfolder.ts). */
  fromTop?: true;
  /** One engine pass without the bibliography step (auto-typeset). */
  draft?: boolean;
  /** The draft left references, citations or the bibliography behind the
   *  source; a full typeset settles them. */
  needsFullRun?: boolean;
  /** Whether the run loaded the precompiled preamble (compiler preamble.js):
   *  hit, miss (being built), fallback (the format failed, the plain run
   *  stood in), bad, or off. Absent from compilers that predate it. */
  preambleCache?: string;
  /** The PDF behind pdfUrl holds every change of the text up to this revision
   *  (textRev in collab.ts): live pages up to it have served. Absent when the
   *  run made no PDF of its own. */
  liveRev?: number;
}

/** The engine's "Output written on x.pdf (N pages, …)" line — the last one
 *  wins (a rerun for cross-references logs several). Only the log tail is
 *  scanned: a 200 KB log with the line at the end must not cost a full pass.
 *  TeX wraps log lines at max_print_line (79 unless the compiler raises it),
 *  so a long output path may push "(N pages" onto the next line. */
export function pagesFromLog(log: string): number | null {
  const tail = log.length > 65_536 ? log.slice(-65_536) : log;
  let pages: number | null = null;
  for (const m of tail.matchAll(/Output written on [^\n]*?(?:\n[^\n]*?)?\(\n?(\d+)[ \n]pages?/g)) pages = Number(m[1]);
  return pages;
}

/** Where latexmk writes the PDF for rootFile (the compiler's `pdf` field): "paper/main.tex" → "paper/.aldine-out/main.pdf". */
export function outputPdfRel(rootFile: string): string {
  const dir = path.posix.dirname(rootFile || 'main.tex');
  const base = path.posix.basename(rootFile || 'main.tex').replace(/\.tex$/i, '');
  return path.posix.join(dir === '.' ? '' : dir, '.aldine-out', `${base}.pdf`);
}

/**
 * The PDF currently on disk for a branch, whichever run wrote it — what the
 * MCP get_pdf_url tool hands out without recompiling. `pages` comes from the
 * .log beside it and is null when that log belongs to a later failed run
 * ("No pages of output"). `partial` is set when that log records a run that
 * stopped on an error AND wrote this very file (mtimes within a second):
 * a halt-on-error run's truncated output, which is nobody's to hand out.
 * A run that halted before touching the PDF leaves an older PDF beside a
 * newer log, so the previous typeset stays available. `earlier` is set when
 * the compiler recorded that a later run left no PDF: the file is whole then,
 * and the log is not its own. The worktree must exist already.
 */
export function outputOnDisk(projectId: string, branch: string, rootFile: string): { pdf: string; typesetAt: string; pages: number | null; partial: boolean; earlier: boolean } | null {
  const rel = outputPdfRel(rootFile);
  const abs = path.join(branchDir(projectId, branch), rel);
  let st: fs.Stats;
  try { st = fs.statSync(abs); } catch { return null; }
  let pages: number | null = null;
  let partial = false;
  try {
    const logPath = abs.replace(/\.pdf$/, '.log');
    const logSt = fs.statSync(logPath);
    const fd = fs.openSync(logPath, 'r');
    try {
      const len = Math.min(logSt.size, 65_536);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, logSt.size - len);
      const tail = buf.toString('utf8');
      pages = pagesFromLog(tail);
      // "! " lines are fatal only under -halt-on-error; without it TeX runs on
      // and the caller (which knows the project's setting) ignores this flag.
      partial = st.mtimeMs >= logSt.mtimeMs - 1000 && /^(?:! |==> Fatal error occurred)/m.test(tail);
    } finally { fs.closeSync(fd); }
  } catch { /* no log — page count unknown */ }
  // The compiler's record of the PDF (writeShown in apps/compiler/server.js), named by the PDF's date.
  let earlier = false;
  try {
    const mark = JSON.parse(fs.readFileSync(path.join(path.dirname(abs), `.${path.basename(abs, '.pdf')}.shown`), 'utf8')) as { mtimeMs: number; current?: boolean; stopped?: boolean };
    earlier = Math.abs(mark.mtimeMs - st.mtimeMs) < 2 && (!mark.current || !!mark.stopped);
  } catch { /* an older compiler, or no run since */ }
  return { pdf: rel, typesetAt: st.mtime.toISOString(), pages: earlier ? null : pages, partial: partial && !earlier, earlier };
}

/** projectDir sent to the compiler is relative to the shared data volume root. */
export function relProjectDir(projectId: string, branch: string): string {
  return path.relative(config.dataDir, branchDir(projectId, branch));
}

/** The compile service did not answer, or answered with something that is not
 *  its JSON (a proxy's error page): no fault of the document. */
export class CompilerUnavailableError extends Error {
  constructor() {
    super('The typesetting service isn’t answering. Try again in a moment; if it keeps happening, ask whoever runs this server to check the compiler.');
  }
}

export class MainDocumentGoneError extends Error {
  constructor(rootFile: string) { super(`${rootFile} is no longer in this project. Choose another main document.`); }
}

/** The compiler's own limit (COMPILE_TIMEOUT_MS), for one that does not report it, and what it gives the last run of a request at least. */
const COMPILER_LIMIT_MS = 120_000;
const COMPILER_LEAST_MS = 15_000;

/** Larger output is not kept in memory, and then not risked either. */
const KEEP_MAX_BYTES = 100 * 1024 * 1024;
type KeptOutput = Array<{ abs: string; data: Buffer }>;

/** What a run wrote, to put back when the next one is cut short; null when that is not possible. */
async function keepOutput(projectId: string, branch: string, files: Array<string | null | undefined>): Promise<KeptOutput | null> {
  const kept: KeptOutput = [];
  for (const rel of files) {
    if (!rel) continue;
    try {
      const abs = safeJoin(branchDir(projectId, branch), rel);
      // the compiler can write to this folder: never through a link
      const file = await fs.promises.open(abs, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
      try {
        const st = await file.stat();
        if (!st.isFile() || st.size > KEEP_MAX_BYTES) return null;
        kept.push({ abs, data: await file.readFile() });
      } finally { await file.close(); }
    } catch (err) { if ((err as NodeJS.ErrnoException).code !== 'ENOENT') return null; }
  }
  return kept;
}

/** latexmk notes the files as they are after TeX, not as TeX read them: a file
 *  that changed in between passes for typeset, in this run and every later one.
 *  Without its notes it typesets again. */
function forgetSources(projectId: string, branch: string, rootFile: string): void {
  const notes = outputPdfRel(rootFile).replace(/pdf$/, 'fdb_latexmk');
  try { fs.rmSync(safeJoin(branchDir(projectId, branch), notes), { force: true }); } catch (err) { console.error(`[compile] could not remove ${notes}: ${(err as Error).message}`); }
}

function restoreOutput(kept: KeptOutput): void {
  for (const { abs, data } of kept) {
    try { writeProjectFile(abs, data); } catch (err) { console.error(`[compile] could not put ${path.basename(abs)} back: ${(err as Error).message}`); }
  }
}

/** POST to the compiler, mapping "no answer" to CompilerUnavailableError. */
async function compilerPost<T>(route: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${config.compilerUrl}${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new CompilerUnavailableError();
  }
  // The compiler answers its own refusals as 400 JSON; a 5xx is whatever
  // stands in front of it.
  if (res.status >= 500) throw new CompilerUnavailableError();
  try { return (await res.json()) as T; } catch { throw new CompilerUnavailableError(); }
}

/**
 * Serialize compiles per project::branch so two clients can't run latexmk in
 * the same .aldine-out dir concurrently (which corrupts aux files / the PDF).
 * A queued request coalesces onto the in-flight one's successor. Documents
 * of one branch share the chain as they share the directory.
 */
const compileChain = new Map<string, Promise<unknown>>();
/** Branches whose typesets are refused, with how many holders closed each. */
const closedBranches = new Map<string, number>();

/**
 * What is remembered per run is kept per document: under project::branch for
 * the main document, whichever file that is, and under
 * project::branch::<path> for any other one a request named.
 */
const runKey = (projectId: string, branch: string, root: string | null) => `${projectId}::${branch}${root === null ? '' : `::${root}`}`;

/**
 * Last successful pdfUrl per runKey. A failed latexmk run leaves the
 * previous PDF on disk (the compiler reports it by existence, not by `ok`), so
 * minting a fresh cache-buster would present that old PDF as this run's result
 * and misalign SyncTeX with the source. In-memory: after a restart a failed
 * compile offers the PDF on disk only when the compiler says what run it is of
 * (pdfShown).
 */
const lastGoodPdfUrl = new Map<string, { url: string; compileId: number; pdf: string; writtenAt?: number; errors: boolean | null }>();

/** compileId of the run whose SyncTeX file is on disk, per runKey. */
const lastSynctexId = new Map<string, number>();

/** The last run this node finished per runKey, and how many are in
 *  flight — what compileStatus reports so a client can adopt a typeset it did
 *  not make instead of rebuilding the same PDF. */
const lastRun = new Map<string, { result: CompileResult; finishedAt: number; agent: boolean }>();
/** Per project::branch::path, the main document's too: labelsHash after its
 *  last run, and those of the documents that run read from. */
const labels = new Map<string, string>();
const readLabels = new Map<string, Array<[doc: string, labels: string]>>();
const running = new Map<string, number>();

/** Typeset requests are numbered as they arrive; a stop ends every request
 *  of its branch numbered up to the one it records, queued ones included. */
let lastRequest = 0;
/** Numbers a request that has checks to wait for before compileProject, so that a stop during them counts. */
export const typesetRequest = () => ++lastRequest;
const stoppedUpTo = new Map<string, number>();
const wasStopped = (projectId: string, branch: string, request: number) => (stoppedUpTo.get(`${projectId}::${branch}`) ?? 0) >= request;
/** Called by a stop, per project::branch: runs that wait before they reach the compiler. */
const stopWaits = new Map<string, Set<() => void>>();

/** `work`, or null as soon as the request is stopped. Only for work that may
 *  go on unattended: it is not cancelled. */
async function untilStopped<T>(projectId: string, branch: string, request: number, work: Promise<T>): Promise<T | null> {
  if (wasStopped(projectId, branch, request)) { work.catch(() => {}); return null; }
  const key = `${projectId}::${branch}`;
  const waits = stopWaits.get(key) ?? new Set();
  stopWaits.set(key, waits);
  let wake = () => {};
  const stop = new Promise<null>((r) => { wake = () => r(null); });
  waits.add(wake);
  try { return await Promise.race([work, stop]); } finally {
    waits.delete(wake);
    if (!waits.size && stopWaits.get(key) === waits) stopWaits.delete(key);
  }
}

/** Shorter than the minute a proxy commonly waits for an answer. Ending the
 *  wait is safe: the typeset is refused, never started on half of a pull.
 *  Counted from when the request came or the pull began, whichever was later:
 *  typesets queued one behind the other would each wait it out in turn. */
let pullWaitMs = 50_000;
export function _setPullWait(ms: number): void { pullWaitMs = ms; }
/** A pull is mostly over before anyone could read that it is waited for. */
const SHOW_WAIT_AFTER_MS = 500;

/** Runs `fn` in one tick between pulls (rewriting.betweenRewrites); false when
 *  the request was stopped first, and `fn` never runs then. */
async function betweenPulls(projectId: string, branch: string, { request, askedAt }: Pick<Run, 'request' | 'askedAt'>, fn: () => void): Promise<boolean> {
  if (outlivedRewrite(projectId)) await settledOrShut(projectId);
  const since = rewritingSince(projectId);
  if (since !== null) {
    let shown = false;
    let late = false;
    const show = setTimeout(() => { shown = true; signalTypesetWaiting(projectId, branch, 1); }, SHOW_WAIT_AFTER_MS);
    let giveUp: NodeJS.Timeout | undefined;
    const limit = new Promise<void>((r) => { giveUp = setTimeout(() => { late = true; r(); }, Math.max(0, Math.max(since, askedAt) + pullWaitMs - Date.now())); });
    try {
      while (rewriting(projectId) && !late && !wasStopped(projectId, branch, request)) {
        await untilStopped(projectId, branch, request, Promise.race([settledOrShut(projectId), limit]));
      }
    } finally {
      clearTimeout(show);
      clearTimeout(giveUp);
      if (shown) signalTypesetWaiting(projectId, branch, -1);
    }
    if (!wasStopped(projectId, branch, request) && rewriting(projectId)) throw new FilesBusyError('New commits are still coming into this project, so it was not typeset. Try again in a moment.');
  }
  if (wasStopped(projectId, branch, request)) return false;
  fn();
  return true;
}

let lastCompileId = 0;
/** Strictly increasing even within one millisecond, so two quick runs never share a URL. */
function nextCompileId(): number {
  lastCompileId = Math.max(Date.now(), lastCompileId + 1);
  return lastCompileId;
}

/**
 * Drop remembered URLs when the files behind them go: deleting a branch
 * removes its worktree (and .aldine-out), so a branch recreated under the
 * same name must not inherit a URL that now 404s. Without `branch`, every
 * branch of the project is forgotten.
 */
export function forgetPdfUrls(projectId: string, branch?: string): void {
  const own = branch === undefined ? null : `${projectId}::${branch}`;
  const prefix = own === null ? `${projectId}::` : `${own}::`;
  for (const map of [lastGoodPdfUrl, lastSynctexId, lastRun, labels, readLabels, running, stoppedUpTo]) {
    for (const key of [...map.keys()]) if (key === own || key.startsWith(prefix)) map.delete(key);
  }
}

export interface CompilerInfo {
  /** The compiler answered /health. */
  ok: boolean;
  /** TeX Live release year ("2026") and scheme ("full" | "medium"); "unknown"
   *  when the compiler predates the report or runs outside the image. */
  texlive: { release: string; scheme: string };
  /** Why typesets are not confined to their project (apps/compiler/sandbox.js); null when they are, or the compiler does not say. */
  unconfined: string | null;
  /** COMPILE_SANDBOX=require on a server that cannot confine: the compiler refuses every typeset, for the reason in `unconfined`. */
  typesetsNothing: boolean;
  /** Whether it typesets pages while someone types (apps/compiler/live.js); null when it does not say. */
  live: { available: boolean } | null;
  /** With which engines it makes accessible PDFs (apps/compiler/access/index.js); null when it does not say: an older image, or no answer. */
  accessible: Record<'pdf' | 'lualatex' | 'xelatex', boolean> | null;
}

const UNKNOWN_TEXLIVE = { release: 'unknown', scheme: 'unknown' };
// A reachable compiler's TeX Live does not change while it runs; an
// unreachable one is retried soon so the settings panel recovers with it.
const COMPILER_INFO_TTL_MS = 5 * 60_000;
const COMPILER_INFO_RETRY_MS = 5_000;
let compilerInfoCache: { until: number; value: CompilerInfo } | null = null;
let compilerInfoInflight: Promise<CompilerInfo> | null = null;

/** Release and scheme of the connected compiler's TeX Live, cached. */
export function compilerInfo(): Promise<CompilerInfo> {
  const now = Date.now();
  if (compilerInfoCache && compilerInfoCache.until > now) return Promise.resolve(compilerInfoCache.value);
  if (compilerInfoInflight) return compilerInfoInflight;
  compilerInfoInflight = (async () => {
    let value: CompilerInfo;
    try {
      const res = await fetch(`${config.compilerUrl}/health`, { signal: AbortSignal.timeout(5_000) });
      const raw = (await res.json()) as { ok?: boolean; texlive?: { release?: unknown; scheme?: unknown }; sandbox?: { mode?: unknown; available?: unknown; error?: unknown }; live?: { available?: unknown }; accessible?: Record<string, unknown> };
      const str = (v: unknown) => (typeof v === 'string' && v ? v : 'unknown');
      value = { ok: !!raw.ok, texlive: { release: str(raw.texlive?.release), scheme: str(raw.texlive?.scheme) }, unconfined: raw.sandbox?.available === false ? str(raw.sandbox.error) : null, typesetsNothing: raw.sandbox?.available === false && raw.sandbox.mode === 'require', live: raw.live ? { available: raw.live.available === true } : null,
        accessible: raw.accessible ? { pdf: raw.accessible.pdf === true, lualatex: raw.accessible.lualatex === true, xelatex: raw.accessible.xelatex === true } : null };
    } catch {
      value = { ok: false, texlive: UNKNOWN_TEXLIVE, unconfined: null, typesetsNothing: false, live: null, accessible: null };
    }
    compilerInfoCache = { until: Date.now() + (value.ok ? COMPILER_INFO_TTL_MS : COMPILER_INFO_RETRY_MS), value };
    return value;
  })().finally(() => { compilerInfoInflight = null; });
  return compilerInfoInflight;
}

/** The same without waiting for the compiler: the last answer, null before the first. An old one is asked for again meanwhile. */
export function compilerInfoNow(): CompilerInfo | null {
  void compilerInfo();
  return compilerInfoCache?.value ?? null;
}

/**
 * `clean`: remove the root's generated files (.aldine-out) first and typeset
 * from nothing — the way out of stale aux files that break every later run.
 * It runs in the branch's chain like any typeset, so it never deletes files
 * under a run in progress. A clean run is always a full one, never a draft.
 *
 * `rootFile`: typeset this document instead of the main one, which stays the
 * main one. It comes from a client: documentProblem decides whether it may be typeset.
 */
export function compileProject(projectId: string, branch: string, opts: { agent?: boolean; draft?: boolean; clean?: boolean; rootFile?: string; request?: number } = {}): Promise<CompileResult> {
  const key = `${projectId}::${branch}`;
  // A typeset recreates a missing worktree, so one started while the branch
  // is deleted would bring its directory back or block `branch -D`.
  if (closedBranches.has(key)) return Promise.reject(new Error('This branch is being deleted'));
  const prev = compileChain.get(key) || Promise.resolve();
  const request = opts.request ?? typesetRequest();
  const askedAt = Date.now();
  const result = prev.catch(() => undefined).then(() => {
    const run: Run = { agent: !!opts.agent, draft: !opts.clean && !!opts.draft, clean: !!opts.clean, request, askedAt, root: null };
    return opts.rootFile === undefined ? runCompile(projectId, branch, run) : runDocument(projectId, branch, opts.rootFile, run);
  });
  // The chain tail must never reject (would surface as an unhandled rejection);
  // the caller gets `result` (which may reject and is awaited/handled by the route).
  const tail = result.catch(() => undefined).then(() => {
    if (compileChain.get(key) === tail) compileChain.delete(key);
  });
  compileChain.set(key, tail);
  return result;
}

/**
 * Stop the branch's typesets: the one the compiler is running, and every one
 * asked for so far that has not reached the compiler yet. Typesets of other
 * branches and projects go on; a typeset asked for after this runs normally.
 */
export async function stopTypeset(projectId: string, branch: string): Promise<void> {
  const key = `${projectId}::${branch}`;
  stoppedUpTo.set(key, lastRequest);
  for (const wake of [...(stopWaits.get(key) ?? [])]) wake();
  await compilerPost('/stop', { projectDir: relProjectDir(projectId, branch) });
}

/** Whether typesets of the branch are refused because it is being deleted. */
export function isBranchClosed(projectId: string, branch: string): boolean {
  return closedBranches.has(`${projectId}::${branch}`);
}

async function settled(match: (key: string) => boolean): Promise<void> {
  for (;;) {
    const tails = [...compileChain].filter(([k]) => match(k)).map(([, t]) => t);
    if (!tails.length) return;
    await Promise.all(tails);
  }
}

/**
 * Resolves once no typeset of the project is queued or running on this node.
 * The compiler writes into the project directory until it answers, so removing
 * that directory under a running typeset fails (ENOTEMPTY) or leaves files
 * behind. Callers must already refuse new typesets for the project (trash
 * does), or this can wait as long as people keep typesetting.
 */
export async function typesetsSettled(projectId: string): Promise<void> {
  const prefix = `${projectId}::`;
  endLive(projectId);
  await settled((k) => k.startsWith(prefix));
}

/**
 * Runs `fn` once no typeset of the branch is queued or running on this node,
 * refusing new ones until it returns: deleting a branch removes the worktree
 * the compiler writes into. Typesets on other nodes are not seen.
 */
export async function withBranchTypesetsClosed<T>(projectId: string, branch: string, fn: () => Promise<T>): Promise<T> {
  const key = `${projectId}::${branch}`;
  closedBranches.set(key, (closedBranches.get(key) ?? 0) + 1);
  endLive(projectId, branch);
  try {
    await settled((k) => k === key);
    return await fn();
  } finally {
    const n = (closedBranches.get(key) ?? 1) - 1;
    if (n <= 0) closedBranches.delete(key); else closedBranches.set(key, n);
  }
}

export interface CompileStatus {
  /** A typeset for this branch is in flight on this node. */
  running: boolean;
  /** The last run this node completed, or null (restart, or another node). */
  result: CompileResult | null;
  finishedAt: number | null;
  /** The last run was agent-caused (an MCP compile, or a client typeset that
   *  followed agent edits). */
  agent: boolean;
  /** A document it reads page and line numbers from has other ones since. */
  numbersOld?: boolean;
  /** The main document as of its last run: a client that has another one on screen may not know it changed. */
  mainDocument?: string;
  /** Only without a `result`: the finished PDF an earlier run left on disk (lastPdfOnDisk). */
  lastPdf?: LastPdf;
}

/** A PDF whose run this node does not remember; the fields mean what they do in CompileResult. */
export interface LastPdf {
  rootFile: string;
  pdf: string;
  pdfUrl: string;
  pdfStale: boolean;
  pdfErrors: boolean | null;
  /** The file's own date: the same for every client that asks, and never that of a later run. */
  compileId: number;
}

/**
 * The document's PDF as the compiler left it, for a node that has restarted
 * since and remembers no run. Only what the compiler recorded as shown
 * (writeShown in apps/compiler/server.js) counts: the record names the PDF's
 * date, so a file that a run is writing, or left half-written, has none.
 */
export async function lastPdfOnDisk(projectId: string, branch: string, rootFile?: string): Promise<LastPdf | null> {
  try {
    const root = rootFile ?? (await readMeta(projectId)).rootFile;
    if (documentPathProblem(root) || !fileExists(projectId, branch, root)) return null;
    const pdf = outputPdfRel(root);
    const abs = safeJoin(branchDir(projectId, branch), pdf);
    const markPath = path.join(path.dirname(abs), `.${path.basename(abs, '.pdf')}.shown`);
    // A document can make files of any name and kind in there: a pipe would never answer.
    const markStat = fs.lstatSync(markPath);
    const st = fs.lstatSync(abs);
    if (!markStat.isFile() || markStat.size > 4096 || !st.isFile()) return null;
    const mark = JSON.parse(fs.readFileSync(markPath, 'utf8')) as { mtimeMs: number; errors: boolean | null; current?: boolean; stopped?: boolean; kept?: boolean };
    if (!(Math.abs(mark.mtimeMs - st.mtimeMs) < 2) || !endsAsPdf(abs)) return null;
    const compileId = Math.round(st.mtimeMs);
    return {
      rootFile: root,
      pdf,
      pdfUrl: outputUrl(projectId, branch, pdf, compileId),
      pdfStale: !mark.current || !!mark.stopped || !!mark.kept,
      pdfErrors: mark.errors === null ? null : !!mark.errors,
      compileId,
    };
  } catch { return null; }
}

/** The header, and the end that a run which died while writing never reached. */
function endsAsPdf(abs: string): boolean {
  const fd = fs.openSync(abs, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    const head = Buffer.alloc(5);
    const tail = Buffer.alloc(Math.min(size, 1024));
    fs.readSync(fd, head, 0, head.length, 0);
    fs.readSync(fd, tail, 0, tail.length, size - tail.length);
    return head.toString('latin1') === '%PDF-' && tail.includes('%%EOF');
  } finally { fs.closeSync(fd); }
}

const outputUrl = (projectId: string, branch: string, pdf: string, id: number) =>
  `${config.basePath}/api/projects/${projectId}/output?branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(pdf)}&t=${id}`;

/** The branch's last run as this node remembers it. A pure memory read: it is
 *  reached once per finished run per client and once each time a client
 *  opens a branch, never polled, and must never grow a disk stat, a git call
 *  or a compiler round trip. */
export function compileStatus(projectId: string, branch: string, rootFile?: string): CompileStatus {
  const key = runKey(projectId, branch, rootFile ?? null);
  let last = lastRun.get(key) ?? null;
  const main = lastRun.get(runKey(projectId, branch, null));
  if (rootFile !== undefined) {
    // The document may have become the main one since the client asked for it by name.
    if (main?.result.rootFile === rootFile && main.result.runId > (last?.result.runId ?? 0)) last = main;
  }
  return {
    running: (running.get(key) ?? 0) > 0,
    result: last?.result ?? null,
    finishedAt: last?.finishedAt ?? null,
    agent: last?.agent ?? false,
    ...(last?.result.rootFile && readsOldNumbers(projectId, branch, last.result.rootFile) ? { numbersOld: true } : {}),
    ...(main?.result.rootFile ? { mainDocument: main.result.rootFile } : {}),
  };
}

interface Run {
  agent: boolean; draft: boolean; clean: boolean; request: number;
  /** When the request came. */
  askedAt: number;
  /** The document to typeset, or null for the main one. */
  root: string | null;
  /** One of several runs of a request, which announces them together. */
  silent?: boolean;
  /** What the request's runs before this one took: they share one time limit. */
  spentMs?: number;
}

/** Why a path a client sent cannot name a document to typeset, or null. Says nothing about whether the file is there. */
export function documentPathProblem(rootFile: unknown): string | null {
  const bad = invalidRootFile(rootFile);
  if (bad) return `This file cannot be typeset: ${bad.replace(/^Main document name /, 'its name ').replace(/^Main document /, 'it ')}`;
  const p = rootFile as string;
  if (!/\.tex$/i.test(p) || isHiddenPath(p) || path.posix.normalize(p) !== p) return 'Only a .tex file of the project can be typeset';
  return null;
}

const textOf = (projectId: string, branch: string) => (p: string) => { try { return readFile(projectId, branch, p).toString('utf8'); } catch { return null; } };

/** Why a file a client named cannot be typeset on its own, or null: judged by its text as the editor has it. */
export async function documentProblem(projectId: string, branch: string, rootFile: unknown): Promise<string | null> {
  const bad = documentPathProblem(rootFile);
  if (bad) return bad;
  await ensureWorktree(projectId, branch);
  const text = await betweenRewrites(projectId, () => {
    flushBranchDocs(projectId, branch);
    return textOf(projectId, branch)(rootFile as string);
  });
  if (text === null) return `${rootFile} is not in this project`;
  return isDocument(text) ? null : `${rootFile} has no \\documentclass, so it cannot be typeset on its own`;
}

/** Typesetting other documents first ends here, so that one request stays within the time a proxy waits for it. */
const TYPESET_FIRST_MS = 90_000;

/**
 * Typeset a document other than the main one. Documents it reads labels from
 * are typeset first, and those they read from before them: page and line
 * numbers come from the .aux files of their last run, and TeX says nothing
 * when those are older than the text. latexmk answers at once for one that did
 * not change. Such a run counts as a typeset of that document like any other.
 * A document that only a run shows (named in a macro or a package) is typeset
 * then, and the one that reads it again. Each is brought up to date once per
 * request; what may be old after that is a warning (noteNumbers).
 */
async function runDocument(projectId: string, branch: string, rootFile: string, run: Run): Promise<CompileResult> {
  const main = (await readMeta(projectId)).rootFile;
  if (rootFile === main) return runCompile(projectId, branch, run);
  if (!(await betweenPulls(projectId, branch, run, () => {}))) return runCompile(projectId, branch, { ...run, root: rootFile });
  const problem = await documentProblem(projectId, branch, rootFile);
  if (problem) throw new Error(problem);

  const dir = branchDir(projectId, branch);
  const text = textOf(projectId, branch);
  const warnings: CompileError[] = [];
  const warn = (message: string, at: Partial<CompileError> = {}) => warnings.push({ type: 'warning', line: null, message, ...at });
  const seen = new Set([rootFile]);
  let left = MAX_EXTERNAL_DOCUMENTS;
  let spentMs = 0;
  const bring = async (doc: string): Promise<CompileResult> => {
    const own = doc === rootFile;
    const near = (d: string) => path.posix.dirname(d) === path.posix.dirname(doc);
    const named = externalDocuments(doc, text);
    const typesettable = async (log?: string) => (await documentsRead(dir, doc, log)).reads.filter((d) => d.is === 'document').map((d) => d.doc);
    let reads = [...named.here, ...named.elsewhere, ...await typesettable()];
    let result: CompileResult | null = null;
    for (;;) {
      let ran = false;
      for (const d of reads) {
        if (seen.has(d)) continue;
        seen.add(d);
        if (!near(d)) {
          if (own) warn(`Page and line numbers from ${d} cannot be read: \\externaldocument only reaches a document in the same folder. Move ${doc} next to it.`);
          continue;
        }
        if (left <= 0 || spentMs > TYPESET_FIRST_MS || documentPathProblem(d)) continue;
        left--;
        ran = true;
        const r = await bring(d);
        if (r.ok || r.stopped) continue;
        const errs = r.errors.filter((e) => e.type === 'error');
        const doubt = `Page and line numbers from ${d} may be wrong or old: typesetting it`;
        if (r.timedOut) warn(`${doubt} took too long. Typeset ${d} to see where.`, { open: true });
        else if (!errs.length) warn(`${doubt} failed. Typeset ${d} to see why.`, { open: true });
        else {
          const [e] = errs;
          warn(`${doubt} reported ${errs.length === 1 ? 'an error' : `${errs.length} errors, first`}: ${e.message}`, { open: true, file: e.file ?? d, line: e.line });
        }
      }
      if (result && !ran) return result;
      result = await runCompile(projectId, branch, own
        ? { ...run, clean: run.clean && !result, root: doc, silent: true, spentMs }
        : { agent: run.agent, draft: false, clean: false, request: run.request, askedAt: run.askedAt, root: doc === main ? null : doc, silent: true, spentMs });
      spentMs += result.durationMs;
      if (result.stopped) return result;
      reads = await typesettable(result.log);
    }
  };
  try {
    const result = await bring(rootFile);
    result.errors.unshift(...warnings);
    result.durationMs = spentMs;
    return result;
  } finally {
    signalTypesetFinished(projectId, branch);
  }
}

/** Documents one run is checked against. */
const MAX_COMPARED = 20;

/** Whether what `doc` reads from other documents changed since its last run, or they read something that did. */
function readsOldNumbers(projectId: string, branch: string, doc: string, seen = new Set([doc])): boolean {
  for (const [d, hash] of readLabels.get(runKey(projectId, branch, doc)) ?? []) {
    if ((labels.get(runKey(projectId, branch, d)) ?? hash) !== hash) return true;
    if (seen.has(d)) continue;
    seen.add(d);
    if (readsOldNumbers(projectId, branch, d, seen)) return true;
  }
  return false;
}

/** The same for a document this server may not remember a run of. */
export async function numbersMayBeOld(projectId: string, branch: string, doc: string): Promise<boolean> {
  if (readLabels.has(runKey(projectId, branch, doc))) return readsOldNumbers(projectId, branch, doc);
  return readsOldLabels(branchDir(projectId, branch), doc);
}

/** Whether `doc`, or a document it reads from, has other sources or numbers than at its last run; true unless the files prove otherwise. */
async function needsTypeset(projectId: string, branch: string, doc: string, seen: Set<string>): Promise<boolean> {
  const dir = branchDir(projectId, branch);
  if (await changedSinceRun(dir, doc) || await numbersMayBeOld(projectId, branch, doc)) return true;
  const { reads, complete } = await documentsRead(dir, doc);
  if (!complete) return true;
  for (const { doc: d, is } of reads) {
    if (is !== 'document') return true;
    if (seen.has(d)) continue;
    if (seen.size > MAX_COMPARED) return true;
    seen.add(d);
    if (await needsTypeset(projectId, branch, d, seen)) return true;
  }
  return false;
}

/** Remembers the numbers a run wrote and those it read. Each .aux file of
 *  another document that it read gets a warning unless it is known to be current. */
async function noteNumbers(projectId: string, branch: string, result: CompileResult): Promise<void> {
  const dir = branchDir(projectId, branch);
  const doc = result.rootFile!;
  // too much to compare: never the same as another run's
  const hash = async (d: string) => await labelsHash(dir, d) ?? `? ${result.runId}`;
  labels.set(runKey(projectId, branch, doc), await hash(doc));
  const read: Array<[string, string]> = [];
  readLabels.set(runKey(projectId, branch, doc), read);
  const warn = (message: string) => { if (!result.stopped) result.errors.push({ type: 'warning', line: null, message }); };
  const { reads, complete } = await documentsRead(dir, doc, result.log);
  if (!complete || reads.length > MAX_COMPARED) warn(`Page and line numbers from other documents may be old: ${doc} reads more files through \\externaldocument than Aldine checks. Typeset those documents, then ${doc} again.`);
  for (const { doc: d, aux, is, shared } of reads.slice(0, MAX_COMPARED)) {
    const now = await hash(d);
    // Never typeset: TeX says so itself and prints ??. Its first typeset is news.
    if (aux === null) { read.push([d, now]); continue; }
    const its = labels.get(runKey(projectId, branch, d)) ?? now;
    read.push([d, its]);
    if (is === 'gone') warn(`Page and line numbers from ${d} are old: the file is gone, and ${doc} still reads the numbers of its last typeset. Name the file it is now in \\externaldocument.`);
    else if (is === 'part') warn(`Page and line numbers from ${d} may be old: it is not typeset on its own. Name the document that includes it in \\externaldocument.`);
    else if (now.startsWith('?')) warn(`Page and line numbers from ${d} may be old: it has more .aux files than Aldine compares. Typeset ${d}, then ${doc} again, and check them.`);
    else if (its !== now && shared.length) warn(`Page and line numbers from ${d} may be wrong in ${shared.map((f) => `${path.posix.basename(f, '.aux')}.tex`).join(', ')}: ${doc} includes it too, and both write its numbers to one file. In ${doc}, use \\input instead of \\include for it.`);
    else if (its !== now || await needsTypeset(projectId, branch, d, new Set([doc, d]))) warn(`Page and line numbers from ${d} may be old: it, or a document it reads from, changed after it was last typeset. Typeset ${d}, then ${doc} again.`);
  }
}

async function runCompile(projectId: string, branch: string, run: Run): Promise<CompileResult> {
  const key = runKey(projectId, branch, run.root);
  // The agent signals speak of the main document: a client showing it waits
  // for the run they announce instead of making its own.
  const agentSignals = run.agent && run.root === null && !run.silent;
  running.set(key, (running.get(key) ?? 0) + 1);
  let finished = false;
  try {
    const result = await runCompileInner(projectId, branch, run, agentSignals);
    if (!result.neverRan) { await noteNumbers(projectId, branch, result); liveAfterTypeset(projectId, branch); }
    delete result.neverRan;
    lastRun.set(key, { result, finishedAt: Date.now(), agent: run.agent });
    // Home shows the state of the main document.
    if (run.root === null) noteCompile(projectId, branch, result);
    finished = true;
    return result;
  } finally {
    const n = (running.get(key) ?? 1) - 1;
    if (n <= 0) running.delete(key); else running.set(key, n);
    // In the finally: a run that throws must still release the clients that
    // cancelled their own typeset when it started.
    if (agentSignals) signalAgentTypeset(projectId, branch, 'done');
    // The branch's other clients adopt the run instead of typesetting again;
    // an agent run is announced by 'done' above.
    else if (finished && !run.silent) signalTypesetFinished(projectId, branch);
  }
}

async function runCompileInner(projectId: string, branch: string, { draft, clean, request, askedAt, root, spentMs = 0 }: Run, agentSignals: boolean): Promise<CompileResult> {
  const key = runKey(projectId, branch, root);
  const meta: ProjectMeta = await readMeta(projectId);
  await ensureWorktree(projectId, branch);
  // A run that waited for the one before starts long after its request was let in.
  let filesAt = 0;
  let liveRev = 0;
  // The .tex files when the main document is not among them. Looked at in the
  // same tick as the flush: git takes files away for a moment while it rewrites them.
  let without: { tex: Set<string>; best: string } | null = null;
  const flush = () => {
    flushBranchDocs(projectId, branch);
    filesAt = rewriteCount(projectId, branch);
    liveRev = textRev(projectId, branch);
    without = null;
    if (root !== null || !meta.rootFile || fileExists(projectId, branch, meta.rootFile)) return;
    without = { tex: new Set(listFiles(projectId, branch).filter((f) => f.type === 'file' && /\.tex$/i.test(f.path)).map((f) => f.path)), best: detectRoot(projectId, branch) };
  };
  const free = await betweenPulls(projectId, branch, { request, askedAt }, flush);
  // After the flush, never before: the signal tells clients this run already
  // contains every edit they have seen, which is what makes them cancel their
  // own pending typeset.
  if (free && agentSignals) signalAgentTypeset(projectId, branch, 'start');
  // A rootless project (blank, or its last .tex deleted) adopts a .tex here as
  // well as on file creation: files also arrive through git (pull, GitHub
  // sync) without passing the file routes.
  if (free && root === null && !meta.rootFile) {
    const found = detectRoot(projectId, branch);
    if (!found) {
      const refused = refusedRootCandidate(projectId, branch);
      if (refused) throw new Error(`Rename the main document: ${refused} cannot be typeset, a main document's name can only use letters, digits, spaces and . _ + @ = , ( ) [ ] ' -`);
      throw new Error('No .tex file to typeset. Create one to start writing.');
    }
    meta.rootFile = (await updateMeta(projectId, (m) => (m.rootFile ? null : { ...m, rootFile: found }))).rootFile;
  }
  const { tex, best } = without ?? {} as { tex?: Set<string>; best?: string };
  if (free && tex) {
    const gone = meta.rootFile;
    // git also shows a rename to the chapter most of the text went to
    const standsAlone = (p: string) => isDocument(textOf(projectId, branch)(p) ?? '');
    const renamed = await renamedTo(projectId, branch, gone, (p) => tex.has(p) && !invalidRootFile(p) && standsAlone(p));
    const next = renamed ?? (best && standsAlone(best) ? best : null);
    if (!next) throw new MainDocumentGoneError(gone);
    // The main document is one for all branches: a draft that lacks it changes it for nobody.
    meta.rootFile = branch !== 'main' ? next : (await updateMeta(projectId, (m) => (nameKey(m.rootFile ?? '') !== nameKey(gone) ? null : { ...m, rootFile: next }))).rootFile;
  }
  // A main document named before the compiler refused such names.
  const rootFile = root ?? meta.rootFile;
  const badRoot = invalidRootFile(rootFile);
  if (free && badRoot) throw new Error(`Rename the main document: ${badRoot.replace(/^Main document name /, 'its name ')}`);

  type Raw = Partial<Omit<CompileResult, 'pdfUrl'>> & { error?: string; pdfFresh?: boolean; synctexFresh?: boolean; pdfComplete?: boolean; limitMs?: number; pdfShown?: { errors: boolean | null; current: boolean; kept?: boolean } };
  const stopped = () => wasStopped(projectId, branch, request);
  // The PDF check is about the main document.
  const checked = free && root === null && pdfcheck.modeOf(meta) !== 'off';
  // What the PDF check records as typeset: the files after the flush, hashed while TeX reads them
  // (not awaited here: a first snapshot of a large project must not hold up the typeset).
  const takeSnapshot = () => (checked ? projectSnapshot(projectId, branch).catch(() => null) : Promise.resolve(null));
  let snapshot = takeSnapshot();
  // The engines date the PDF by the branch head's commit, so an unchanged project typesets to the same bytes.
  const sourceDateEpoch = await untilStopped(projectId, branch, request, branchHeadTime(projectId, branch));
  // The SyncTeX file goes with the rest of the output.
  if (clean && !stopped()) lastSynctexId.delete(key);
  // A stop that came while this run waited for the one before ends it here.
  const neverRan = stopped();
  const typeset = (epoch: number | null, spent: number, fromScratch: boolean) => compilerPost<Raw>('/compile', {
    projectDir: relProjectDir(projectId, branch),
    rootFile,
    engine: meta.engine,
    haltOnError: !!meta.stopOnFirstError,
    ...(epoch ? { sourceDateEpoch: epoch } : {}),
    ...(draft ? { draft: true } : {}),
    ...(spent > 0 ? { spentMs: spent } : {}),
    ...(fromScratch ? { clean: true, ...(root !== null ? { keepOthers: true } : {}) } : {}),
  });
  let raw: Raw = neverRan
    ? { ok: false, stopped: true, log: '', errors: [], durationMs: 0 }
    : await typeset(sourceDateEpoch, spentMs, clean);
  // Commits that came in since the flush: TeX may have read some files as they
  // were and some as they are. Nothing can hold a pull back until TeX is done,
  // so the document is typeset once more. Once: with commits coming in all the
  // time the request must still end. The PDF of the first run is the better
  // answer whenever the second cannot finish.
  const newCommits = async (): Promise<boolean> => {
    const were = filesAt;
    if (isRewriting(projectId, branch)) {
      try { await betweenPulls(projectId, branch, { request, askedAt }, () => {}); }
      catch (err) { if (err instanceof FilesBusyError) return true; throw err; }
    }
    return rewriteCount(projectId, branch) !== were;
  };
  if (!neverRan && !raw.stopped && !raw.timedOut && !stopped() && await newCommits()) {
    forgetSources(projectId, branch, rootFile);
    const first = raw;
    const firstRev = liveRev;
    const took = first.durationMs ?? 0;
    const spent = spentMs + took;
    const limit = first.limitMs ?? COMPILER_LIMIT_MS;
    let finished = false;
    let kept: KeptOutput | null = null;
    if (!stopped() && Math.min(limit, Math.max(limit - spent, COMPILER_LEAST_MS)) >= took
      && (kept = await keepOutput(projectId, branch, [first.pdf, first.synctex]))
      && await betweenPulls(projectId, branch, { request, askedAt }, flush).catch((err) => { if (err instanceof FilesBusyError) return false; throw err; })) {
      const files = takeSnapshot();
      const epoch = await untilStopped(projectId, branch, request, branchHeadTime(projectId, branch));
      if (!stopped()) {
        const again = await typeset(epoch, spent, false).catch((err): Raw => { if (err instanceof CompilerUnavailableError) return { error: err.message }; throw err; });
        finished = !again.error && !again.timedOut && !again.stopped && !stopped();
        if (finished) {
          snapshot = files;
          // a second run with nothing to redo leaves the first one's files, which are new too
          raw = {
            ...again,
            pdfFresh: again.pdfFresh || (!!again.ok && first.pdfFresh),
            synctexFresh: again.synctexFresh || (!!again.ok && first.synctexFresh),
            needsFullRun: again.needsFullRun || (!again.pdfFresh && first.needsFullRun),
            durationMs: took + (again.durationMs ?? 0),
          };
        } else {
          restoreOutput(kept);
          liveRev = firstRev;
          raw = { ...first, durationMs: took + (again.durationMs ?? 0) };
        }
      }
    }
    const mixed = !finished || await newCommits();
    if (mixed) forgetSources(projectId, branch, rootFile);
    // What is on disk is the whole PDF of the first run, not a torso.
    if (stopped()) raw = { ...raw, ok: false, stopped: true, ...(first.ok ? { pdfFresh: false } : {}) };
    else if (mixed) {
      raw = { ...raw, errors: [...(raw.errors ?? []), { type: 'warning', line: null, message: 'New commits came in while this was typeset, so the PDF may mix old and new files. Typeset again.' }] };
    }
  }
  const rows = !Array.isArray(raw.errors) ? [] : neverRan || raw.stopped ? unexplained(raw.errors) : await explained(branchDir(projectId, branch), rootFile, raw.errors);
  // Normalize: the compiler may return a bare {ok:false,error} on a 4xx — always
  // hand the client a well-formed CompileResult so the UI never sees undefined fields.
  const body: Omit<CompileResult, 'pdfUrl' | 'pdfStale' | 'runId'> = {
    ok: !!raw.ok,
    rootFile,
    timedOut: raw.timedOut,
    ...(raw.stopped ? { stopped: true } : {}),
    ...(neverRan ? { neverRan } : {}),
    exitCode: raw.exitCode,
    pdf: raw.pdf ?? null,
    synctex: raw.synctex ?? null,
    log: raw.log ?? (raw.error ? `Compiler error: ${raw.error}` : ''),
    errors: foldSignOffs(rows),
    durationMs: raw.durationMs ?? 0,
    error: raw.error,
    ...(raw.draft ? { draft: true, needsFullRun: !!raw.needsFullRun } : {}),
    ...(raw.fromTop ? { fromTop: true } : {}),
    ...(typeof raw.preambleCache === 'string' ? { preambleCache: raw.preambleCache } : {}),
  };
  const compileId = nextCompileId();
  const runId = compileId;
  // Older compilers report only `ok`; treat their successful output as fresh.
  // The engine's own "no output PDF file produced" / "No pages of output"
  // overrides the compiler's mtime check: on a shared volume the previous
  // run's file can pass as this run's.
  const pdfFresh = (raw.pdfFresh ?? body.ok) && !(!body.ok && /no output PDF file produced|No pages of output/i.test(body.log));
  const synctexFresh = raw.synctexFresh ?? body.ok;
  if (synctexFresh && body.synctex) lastSynctexId.set(key, compileId);
  // A run that wrote a PDF is shown even when it logged errors: TeX ran to the
  // end, so the document is complete and the errors sit in the list beside
  // it. With stopOnFirstError the PDF on disk is truncated at the first error,
  // and a run that was stopped or timed out was killed wherever it was, so
  // only an error-free run is shown then and the previous one stays on screen.
  // The remembered URL names a PDF path. It stands for this run only when
  // that path is the one this root produces: switching the main document and
  // back would otherwise serve the other document as a clean success.
  const remembered = lastGoodPdfUrl.get(key) ?? null;
  const expectedPdf = body.pdf ?? outputPdfRel(rootFile);
  const previous = remembered && remembered.pdf === expectedPdf ? remembered : null;
  if (!previous && remembered) lastGoodPdfUrl.delete(key);
  const pdfAbs = body.pdf ? path.join(branchDir(projectId, branch), body.pdf) : null;
  const mtime = () => { try { return pdfAbs ? fs.statSync(pdfAbs).mtimeMs : undefined; } catch { return undefined; } };
  const mintUrl = (id: number) => outputUrl(projectId, branch, body.pdf!, id);
  // The shown file's mtime travels with the URL: a later run can tell whether
  // the file behind a remembered link was rewritten since (the MCP tool hands
  // out no link to a file another node's halted run has replaced).
  const shown = (url: string, id: number) => {
    const writtenAt = mtime();
    const errors = !body.ok;
    lastGoodPdfUrl.set(key, { url, compileId: id, pdf: body.pdf!, writtenAt, errors });
    const pages = pagesFromLog(body.log);
    return { ...body, pdfUrl: url, compileId: id, runId, liveRev, ...(errors ? { pdfErrors: true } : {}), ...(pages !== null ? { pages } : {}), ...(writtenAt !== undefined ? { pdfWrittenAt: writtenAt } : {}) };
  };
  const cutShort = !!meta.stopOnFirstError || !!body.timedOut || !!body.stopped;
  // A PDF that went to the end of the document; a draft that owes a full run is not one yet.
  // the compiler's word that the file is a finished PDF (older compilers do not say)
  const checkPdf = () => { if (checked && !(body.draft && body.needsFullRun) && raw.pdfComplete !== false) void pdfcheck.afterTypeset(projectId, branch, snapshot); };
  if (body.pdf && pdfFresh && (body.ok || !cutShort)) { checkPdf(); return shown(mintUrl(compileId), compileId); }
  // latexmk found nothing to redo: the PDF on disk is this run's result even
  // though nothing was rewritten. It keeps its URL and compileId — a fresh
  // cache-buster would refetch identical bytes and unbind SyncTeX, and
  // calling it stale would flag every typeset of an unchanged document.
  if (body.ok && body.pdf) {
    checkPdf();
    const id = previous?.compileId ?? compileId;
    if (!lastSynctexId.has(key) && body.synctex) lastSynctexId.set(key, id);
    return shown(previous?.url ?? mintUrl(id), id);
  }
  // The compiler knows which run the PDF on disk is of, also after a restart
  // of this server and when it put the file back after TeX had deleted it.
  const onDisk = body.pdf && !pdfFresh ? raw.pdfShown : undefined;
  // latexmk repeated an error it knows without running TeX: the pages are
  // those of these sources, errors and all, so they are not old.
  if (onDisk?.current && onDisk.errors && !cutShort) {
    const id = previous?.compileId ?? compileId;
    if (!lastSynctexId.has(key) && body.synctex) lastSynctexId.set(key, id);
    return shown(previous?.url ?? mintUrl(id), id);
  }
  // No PDF from this run: whatever a client shows is of an earlier typeset, so
  // pdfStale says so whenever one was shown, and pdfErrors whether that one had
  // errors. Its link is offered only while the file is still there: a compiler
  // that keeps no copy leaves none after a halted run, and a URL to a deleted
  // file is worse than no URL (the preview keeps its pages on screen without
  // one). A halted run that got as far as writing the file left a torso
  // behind the previous link: clients that already loaded the previous PDF
  // keep showing it, and pdfTruncated tells everyone else (the MCP tool) not
  // to hand the link out.
  const truncated = !!body.pdf && pdfFresh;
  const last = previous ?? (onDisk ? { url: mintUrl(compileId), compileId, pdf: body.pdf!, writtenAt: mtime(), errors: onDisk.errors } : null);
  // No record of the file (null): a run the compiler did not live to finish may have
  // written it, so what is remembered counts only while the file has the same date.
  const sameFile = previous?.writtenAt !== undefined && Math.abs(previous.writtenAt - (mtime() ?? 0)) < 2;
  const hadErrors = onDisk && (onDisk.errors !== null || !sameFile) ? onDisk.errors : last?.errors;
  const kept = last && hadErrors !== undefined && fs.existsSync(path.join(branchDir(projectId, branch), last.pdf)) ? { ...last, errors: hadErrors } : null;
  if (kept) lastGoodPdfUrl.set(key, kept); else lastGoodPdfUrl.delete(key);
  return {
    ...body,
    ...(onDisk?.kept && kept ? { pdfUrl: null, earlierPdfUrl: kept.url } : { pdfUrl: kept?.url ?? null }),
    pdfStale: last !== null,
    ...(hadErrors || hadErrors === null ? { pdfErrors: hadErrors } : {}),
    compileId: kept?.compileId,
    runId,
    ...(kept?.writtenAt !== undefined ? { pdfWrittenAt: kept.writtenAt } : {}),
    ...(truncated ? { pdfTruncated: true } : {}),
  };
}

/** `{ stale: true }` when the caller's preview (compileId) is not the run whose SyncTeX is on disk. */
export async function synctexLookup(projectId: string, branch: string, payload: Record<string, unknown>): Promise<{ stale?: boolean; ok?: boolean; error?: string } & Record<string, unknown>> {
  const meta = await readMeta(projectId);
  const { compileId, rootFile, ...rest } = payload;
  // Checked by the route (documentPathProblem).
  const root = typeof rootFile === 'string' && rootFile !== meta.rootFile ? rootFile : null;
  if (typeof compileId === 'number') {
    const current = lastSynctexId.get(runKey(projectId, branch, root));
    if (current !== undefined && current !== compileId) {
      return { ok: false, stale: true, error: 'The preview and the typeset output are from different runs — typeset again to jump accurately' };
    }
  }
  // Only the lookup fields cross to the compiler: projectDir is the server's
  // to set, and a body that carried its own would read another project's
  // SyncTeX records.
  const { direction, file, line, column, page, x, y } = rest;
  return compilerPost('/synctex', {
    projectDir: relProjectDir(projectId, branch),
    rootFile: root ?? (fileExists(projectId, branch, meta.rootFile) ? null : lastRun.get(runKey(projectId, branch, null))?.result.rootFile) ?? meta.rootFile,
    direction, file, line, column, page, x, y,
  });
}

/** Why Format document left the text as it was, as the compiler reports it. */
export type FormatRefusal = 'unavailable' | 'too-large' | 'timeout' | 'busy' | 'failed' | 'changed-text' | 'invalid';

const FORMAT_MESSAGES: Record<FormatRefusal, (detail: string) => string> = {
  unavailable: () => 'latexindent isn’t available on this server, so documents can’t be formatted here.',
  'too-large': (detail) => `This file is too large to format${detail ? ` (${detail})` : ''}.`,
  timeout: () => 'Formatting took too long and was stopped. Nothing changed.',
  busy: () => 'The formatter is busy with other files. Try again in a moment.',
  failed: (detail) => `latexindent couldn’t format this file${detail ? `: ${detail}` : '.'}`,
  'changed-text': () => 'latexindent changed more than indentation, so nothing was applied.',
  invalid: (detail) => detail || 'This file can’t be formatted.',
};

/**
 * The text as latexindent indents it, computed by the compile service: the
 * app server runs no TeX tool itself. `text` is the editor's copy, which
 * is newer than the file on disk.
 */
export async function formatText(text: string, indent: string, ext: string): Promise<{ ok: true; text: string } | { ok: false; reason: FormatRefusal; error: string }> {
  const res = await compilerPost<{ ok?: boolean; text?: unknown; reason?: unknown; error?: unknown }>('/format', { text, indent, ext });
  if (res.ok && typeof res.text === 'string') return { ok: true, text: res.text };
  // A compiler from before /format answers 404 "not found".
  const reason: FormatRefusal = typeof res.reason === 'string' && res.reason in FORMAT_MESSAGES ? res.reason as FormatRefusal : 'unavailable';
  return { ok: false, reason, error: FORMAT_MESSAGES[reason](typeof res.error === 'string' ? res.error : '') };
}
