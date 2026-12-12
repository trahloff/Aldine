import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { branchDir, readMeta, writeMeta } from './store.js';
import { detectRoot, refusedRootCandidate } from './root.js';
import { invalidRootFile } from './util.js';
import { ensureWorktree, branchHeadTime } from './gitops.js';
import { projectSnapshot } from './presubmission.js';
import * as pdfcheck from './pdfcheck.js';
import { flushBranchDocs, signalAgentTypeset, signalTypesetFinished } from './collab.js';
import { noteCompile } from './activity.js';
import { browserRun, settleBrowserJob, stopBrowserJobs, type BrowserOutput } from './browsertex/jobs.js';
import { browserTexAssets } from './browsertex/build.js';

/** `context`: the source line TeX was reading when it failed (the compiler's
 *  parser reconstructs it from the log's "l.<n>" line). `source`: the tool
 *  that raised the row — set by the Agent API from the message's prefix. */
export interface CompileError { type: 'error' | 'warning' | 'typesetting'; line: number | null; message: string; file?: string; context?: string; source?: string }

export interface CompileResult {
  ok: boolean;
  timedOut?: boolean;
  /** Someone stopped this run (POST …/compile/stop) before it finished. */
  stopped?: boolean;
  exitCode?: number;
  pdf: string | null;      // path relative to branch dir (.aldine-out/main.pdf)
  pdfUrl: string | null;   // URL the client can fetch
  /** This run produced no PDF: pdfUrl is the last one that did, unchanged. */
  pdfStale?: boolean;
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
  /** One engine pass without the bibliography step (auto-typeset). */
  draft?: boolean;
  /** The draft left references, citations or the bibliography behind the
   *  source; a full typeset settles them. */
  needsFullRun?: boolean;
  /** Whether the run loaded the precompiled preamble (compiler preamble.js):
   *  hit, miss (being built), fallback (the format failed, the plain run
   *  stood in), bad, or off. Absent from compilers that predate it. */
  preambleCache?: string;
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
 * newer log, so the previous typeset stays available. The worktree must
 * exist already.
 */
export function outputOnDisk(projectId: string, branch: string, rootFile: string): { pdf: string; typesetAt: string; pages: number | null; partial: boolean } | null {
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
  return { pdf: rel, typesetAt: st.mtime.toISOString(), pages, partial };
}

/** projectDir sent to the compiler is relative to the shared data volume root. */
function relProjectDir(projectId: string, branch: string): string {
  return path.relative(config.dataDir, branchDir(projectId, branch));
}

/** The compile service did not answer, or answered with something that is not
 *  its JSON (a proxy's error page): no fault of the document. */
export class CompilerUnavailableError extends Error {
  constructor() {
    super('The typesetting service isn’t answering. Try again in a moment; if it keeps happening, ask whoever runs this server to check the compiler.');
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
 * A queued request coalesces onto the in-flight one's successor.
 */
const compileChain = new Map<string, Promise<unknown>>();
/** Branches whose typesets are refused, with how many holders closed each. */
const closedBranches = new Map<string, number>();

/**
 * Last successful pdfUrl per project::branch. A failed latexmk run leaves the
 * previous PDF on disk (the compiler reports it by existence, not by `ok`), so
 * minting a fresh cache-buster would present that old PDF as this run's result
 * and misalign SyncTeX with the source. In-memory: after a restart the first
 * failed compile reports no PDF rather than an unknown one.
 */
const lastGoodPdfUrl = new Map<string, { url: string; compileId: number; pdf: string; writtenAt?: number }>();

/** compileId of the run whose SyncTeX file is on disk, per project::branch. */
const lastSynctexId = new Map<string, number>();

/** The last run this node finished per project::branch, and how many are in
 *  flight — what compileStatus reports so a client can adopt a typeset it did
 *  not make instead of rebuilding the same PDF. */
const lastRun = new Map<string, { result: CompileResult; finishedAt: number; agent: boolean }>();
const running = new Map<string, number>();

/** Typeset requests are numbered as they arrive; a stop ends every request
 *  of its branch numbered up to the one it records, queued ones included. */
let lastRequest = 0;
const stoppedUpTo = new Map<string, number>();

let lastCompileId = 0;
/** Strictly increasing even within one millisecond, so two quick runs never share a URL. */
function nextCompileId(): number {
  lastCompileId = Math.max(Date.now(), lastCompileId + 1);
  return lastCompileId;
}

/** Browser mode: ids handed out with a snapshot (browsertex/routes.ts), so a
 *  run typeset in a browser and published later keeps its place among the
 *  branch's runs, and a client can never pick an id of its own. */
const reservedIds = new Map<number, number>();
const RESERVED_ID_MS = 60 * 60_000;
const MAX_RESERVED_IDS = 10_000;
export function reserveRunId(): number {
  const now = Date.now();
  // Oldest first (a Map keeps insertion order), so this stops at the first
  // one still valid; the cap keeps a loop of snapshots from growing it.
  for (const [id, until] of reservedIds) {
    if (until >= now && reservedIds.size < MAX_RESERVED_IDS) break;
    reservedIds.delete(id);
  }
  const id = nextCompileId();
  reservedIds.set(id, now + RESERVED_ID_MS);
  return id;
}
function takeRunId(reserved: number | undefined): number {
  if (reserved !== undefined && reservedIds.delete(reserved)) return reserved;
  return nextCompileId();
}

/**
 * Drop remembered URLs when the files behind them go: deleting a branch
 * removes its worktree (and .aldine-out), so a branch recreated under the
 * same name must not inherit a URL that now 404s. Without `branch`, every
 * branch of the project is forgotten.
 */
export function forgetPdfUrls(projectId: string, branch?: string): void {
  if (branch !== undefined) {
    const key = `${projectId}::${branch}`;
    lastGoodPdfUrl.delete(key); lastSynctexId.delete(key); lastRun.delete(key); running.delete(key); stoppedUpTo.delete(key);
    return;
  }
  for (const key of lastGoodPdfUrl.keys()) if (key.startsWith(`${projectId}::`)) lastGoodPdfUrl.delete(key);
  for (const key of lastSynctexId.keys()) if (key.startsWith(`${projectId}::`)) lastSynctexId.delete(key);
  for (const key of lastRun.keys()) if (key.startsWith(`${projectId}::`)) lastRun.delete(key);
  for (const key of running.keys()) if (key.startsWith(`${projectId}::`)) running.delete(key);
  for (const key of stoppedUpTo.keys()) if (key.startsWith(`${projectId}::`)) stoppedUpTo.delete(key);
}

export interface CompilerInfo {
  /** The compiler answered /health. */
  ok: boolean;
  /** TeX Live release year ("2026") and scheme ("full" | "medium"); "unknown"
   *  when the compiler predates the report or runs outside the image. */
  texlive: { release: string; scheme: string };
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
    if (config.typeset === 'browser') {
      const a = browserTexAssets();
      value = { ok: a.state().state === 'ready', texlive: { release: a.manifest.texlive, scheme: `browser-${a.profile}` } };
    } else try {
      const res = await fetch(`${config.compilerUrl}/health`, { signal: AbortSignal.timeout(5_000) });
      const raw = (await res.json()) as { ok?: boolean; texlive?: { release?: unknown; scheme?: unknown } };
      const str = (v: unknown) => (typeof v === 'string' && v ? v : 'unknown');
      value = { ok: !!raw.ok, texlive: { release: str(raw.texlive?.release), scheme: str(raw.texlive?.scheme) } };
    } catch {
      value = { ok: false, texlive: UNKNOWN_TEXLIVE };
    }
    compilerInfoCache = { until: Date.now() + (value.ok ? COMPILER_INFO_TTL_MS : COMPILER_INFO_RETRY_MS), value };
    return value;
  })().finally(() => { compilerInfoInflight = null; });
  return compilerInfoInflight;
}

/**
 * `clean`: remove the root's generated files (.aldine-out) first and typeset
 * from nothing — the way out of stale aux files that break every later run.
 * It runs in the branch's chain like any typeset, so it never deletes files
 * under a run in progress. A clean run is always a full one, never a draft.
 * `browserOutput` (browser mode): a run a browser already typeset, published;
 * without it the run waits for an open tab to claim and typeset it.
 */
export function compileProject(projectId: string, branch: string, opts: { agent?: boolean; draft?: boolean; clean?: boolean; browserOutput?: BrowserOutput } = {}): Promise<CompileResult> {
  const key = `${projectId}::${branch}`;
  // A typeset recreates a missing worktree, so one started while the branch
  // is deleted would bring its directory back or block `branch -D`.
  if (closedBranches.has(key)) return Promise.reject(new Error('This branch is being deleted'));
  const prev = compileChain.get(key) || Promise.resolve();
  const request = ++lastRequest;
  const result = prev.catch(() => undefined).then(() => runCompile(projectId, branch, !!opts.agent, !opts.clean && !!opts.draft, !!opts.clean, request, opts.browserOutput));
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
  stoppedUpTo.set(`${projectId}::${branch}`, lastRequest);
  if (config.typeset === 'browser') stopBrowserJobs(projectId, branch);
  else await compilerPost('/stop', { projectDir: relProjectDir(projectId, branch) });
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
}

/** The branch's last run as this node remembers it. A pure memory read: it is
 *  reached once per finished run per client and once each time a client
 *  opens a branch, never polled, and must never grow a disk stat, a git call
 *  or a compiler round trip. */
export function compileStatus(projectId: string, branch: string): CompileStatus {
  const key = `${projectId}::${branch}`;
  const last = lastRun.get(key) ?? null;
  return {
    running: (running.get(key) ?? 0) > 0,
    result: last?.result ?? null,
    finishedAt: last?.finishedAt ?? null,
    agent: last?.agent ?? false,
  };
}

async function runCompile(projectId: string, branch: string, agent: boolean, draft: boolean, clean: boolean, request: number, browserOutput?: BrowserOutput): Promise<CompileResult> {
  const key = `${projectId}::${branch}`;
  running.set(key, (running.get(key) ?? 0) + 1);
  let finished = false;
  try {
    const result = await runCompileInner(projectId, branch, agent, draft, clean, request, browserOutput);
    lastRun.set(key, { result, finishedAt: Date.now(), agent });
    noteCompile(projectId, branch, result);
    finished = true;
    if (config.typeset === 'browser') settleBrowserJob(key, result);
    return result;
  } catch (err) {
    if (config.typeset === 'browser') settleBrowserJob(key, err, true);
    throw err;
  } finally {
    const n = (running.get(key) ?? 1) - 1;
    if (n <= 0) running.delete(key); else running.set(key, n);
    // In the finally: a run that throws must still release the clients that
    // cancelled their own typeset when it started.
    if (agent) signalAgentTypeset(projectId, branch, 'done');
    // The branch's other clients adopt the run instead of typesetting again;
    // an agent run is announced by 'done' above.
    else if (finished) signalTypesetFinished(projectId, branch);
  }
}

async function runCompileInner(projectId: string, branch: string, agent: boolean, draft: boolean, clean: boolean, request: number, browserOutput?: BrowserOutput): Promise<CompileResult> {
  const meta = await readMeta(projectId);
  await ensureWorktree(projectId, branch);
  flushBranchDocs(projectId, branch);
  // After the flush, never before: the signal tells clients this run already
  // contains every edit they have seen, which is what makes them cancel their
  // own pending typeset.
  if (agent) signalAgentTypeset(projectId, branch, 'start');
  // A rootless project (blank, or its last .tex deleted) adopts a .tex here as
  // well as on file creation: files also arrive through git (pull, GitHub
  // sync) without passing the file routes.
  if (!meta.rootFile) {
    const root = detectRoot(projectId, branch);
    if (!root) {
      const refused = refusedRootCandidate(projectId, branch);
      if (refused) throw new Error(`Rename the main document: ${refused} cannot be typeset, a main document's name can only use letters, digits, spaces and . _ + @ = , ( ) [ ] ' -`);
      throw new Error('No .tex file to typeset. Create one to start writing.');
    }
    meta.rootFile = root;
    await writeMeta(meta);
  }
  // A main document named before the compiler refused such names.
  const badRoot = invalidRootFile(meta.rootFile);
  if (badRoot) throw new Error(`Rename the main document: ${badRoot.replace(/^Main document name /, 'its name ')}`);

  type Raw = Partial<Omit<CompileResult, 'pdfUrl'>> & { error?: string; pdfFresh?: boolean; synctexFresh?: boolean; pdfComplete?: boolean };
  const stopped = () => (stoppedUpTo.get(`${projectId}::${branch}`) ?? 0) >= request;
  // What the PDF check records as typeset: the files after the flush, hashed while TeX reads them
  // (not awaited here: a first snapshot of a large project must not hold up the typeset).
  const snapshot = pdfcheck.modeOf(meta) !== 'off' ? projectSnapshot(projectId, branch).catch(() => null) : Promise.resolve(null);
  // The engines date the PDF by the branch head's commit, so an unchanged project typesets to the same bytes.
  const sourceDateEpoch = await branchHeadTime(projectId, branch);
  // The SyncTeX file goes with the rest of the output.
  if (clean && !stopped()) lastSynctexId.delete(`${projectId}::${branch}`);
  // A stop that came while this run waited for the one before ends it here.
  const raw: Raw = stopped()
    ? { ok: false, stopped: true, log: '', errors: [], durationMs: 0 }
    : config.typeset === 'browser'
    ? await browserRun({ projectId, branch, rootFile: meta.rootFile, engine: meta.engine, haltOnError: !!meta.stopOnFirstError, draft }, browserOutput) as Raw
    : await compilerPost<Raw>('/compile', {
      projectDir: relProjectDir(projectId, branch),
      rootFile: meta.rootFile,
      engine: meta.engine,
      haltOnError: !!meta.stopOnFirstError,
      ...(sourceDateEpoch ? { sourceDateEpoch } : {}),
      ...(draft ? { draft: true } : {}),
      ...(clean ? { clean: true } : {}),
    });
  // Normalize: the compiler may return a bare {ok:false,error} on a 4xx — always
  // hand the client a well-formed CompileResult so the UI never sees undefined fields.
  const body: Omit<CompileResult, 'pdfUrl' | 'pdfStale' | 'runId'> = {
    ok: !!raw.ok,
    timedOut: raw.timedOut,
    ...(raw.stopped ? { stopped: true } : {}),
    exitCode: raw.exitCode,
    pdf: raw.pdf ?? null,
    synctex: raw.synctex ?? null,
    log: raw.log ?? (raw.error ? `Compiler error: ${raw.error}` : ''),
    errors: Array.isArray(raw.errors) ? raw.errors : [],
    durationMs: raw.durationMs ?? 0,
    error: raw.error,
    ...(raw.draft ? { draft: true, needsFullRun: !!raw.needsFullRun } : {}),
    ...(typeof raw.preambleCache === 'string' ? { preambleCache: raw.preambleCache } : {}),
  };
  const key = `${projectId}::${branch}`;
  const compileId = takeRunId(browserOutput?.runId);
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
  const expectedPdf = body.pdf ?? outputPdfRel(meta.rootFile);
  const previous = remembered && remembered.pdf === expectedPdf ? remembered : null;
  if (!previous && remembered) lastGoodPdfUrl.delete(key);
  const pdfAbs = body.pdf ? path.join(branchDir(projectId, branch), body.pdf) : null;
  const mtime = () => { try { return pdfAbs ? fs.statSync(pdfAbs).mtimeMs : undefined; } catch { return undefined; } };
  const mintUrl = (id: number) => `${config.basePath}/api/projects/${projectId}/output?branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(body.pdf!)}&t=${id}`;
  // The shown file's mtime travels with the URL: a later run can tell whether
  // the file behind a remembered link was rewritten since (the MCP tool hands
  // out no link to a file another node's halted run has replaced).
  const shown = (url: string, id: number) => {
    const writtenAt = mtime();
    lastGoodPdfUrl.set(key, { url, compileId: id, pdf: body.pdf!, writtenAt });
    const pages = pagesFromLog(body.log);
    return { ...body, pdfUrl: url, compileId: id, runId, ...(pages !== null ? { pages } : {}), ...(writtenAt !== undefined ? { pdfWrittenAt: writtenAt } : {}) };
  };
  const cutShort = !!meta.stopOnFirstError || !!body.timedOut || !!body.stopped;
  // A PDF that went to the end of the document; a draft that owes a full run is not one yet.
  // the compiler's word that the file is a finished PDF (older compilers do not say)
  const checkPdf = () => { if (!(body.draft && body.needsFullRun) && raw.pdfComplete !== false) void pdfcheck.afterTypeset(projectId, branch, snapshot); };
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
  // No PDF from this run: whatever a client shows is the last successful
  // typeset, so pdfStale says so whenever one was shown. Its link is offered
  // only while the file is still there — a halted run under stopOnFirstError
  // deletes the output once a page has shipped out, and a URL to a deleted
  // file is worse than no URL (the preview keeps its pages on screen without
  // one). A halted run that got as far as writing the file left a torso
  // behind the previous link: clients that already loaded the previous PDF
  // keep showing it, and pdfTruncated tells everyone else (the MCP tool) not
  // to hand the link out.
  const truncated = !!body.pdf && pdfFresh;
  const kept = previous && fs.existsSync(path.join(branchDir(projectId, branch), previous.pdf)) ? previous : null;
  if (!kept) lastGoodPdfUrl.delete(key);
  return {
    ...body,
    pdfUrl: kept?.url ?? null,
    pdfStale: previous !== null,
    compileId: kept?.compileId,
    runId,
    ...(kept?.writtenAt !== undefined ? { pdfWrittenAt: kept.writtenAt } : {}),
    ...(truncated ? { pdfTruncated: true } : {}),
  };
}

/** `{ stale: true }` when the caller's preview (compileId) is not the run whose SyncTeX is on disk. */
export async function synctexLookup(projectId: string, branch: string, payload: Record<string, unknown>): Promise<{ stale?: boolean; ok?: boolean; error?: string } & Record<string, unknown>> {
  const meta = await readMeta(projectId);
  const { compileId, ...rest } = payload;
  if (typeof compileId === 'number') {
    const current = lastSynctexId.get(`${projectId}::${branch}`);
    if (current !== undefined && current !== compileId) {
      return { ok: false, stale: true, error: 'The preview and the typeset output are from different runs — typeset again to jump accurately' };
    }
  }
  // Only the lookup fields cross to the compiler: projectDir and rootFile are
  // the server's to set, and a body that carried its own would read another
  // project's SyncTeX records.
  const { direction, file, line, column, page, x, y } = rest;
  return compilerPost('/synctex', {
    projectDir: relProjectDir(projectId, branch),
    rootFile: meta.rootFile,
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
