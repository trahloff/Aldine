import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { keepOutOfGit } from './outputdir.js';
import { config } from './config.js';
import * as gitops from './gitops.js';
import { branchDir, readMeta } from './store.js';
import { branchArchive } from './archive.js';
import { unzip } from './unzip.js';
import { isHiddenPath } from './util.js';
import { guessRoot } from './root.js';
import { CompilerUnavailableError, pagesFromLog } from './compile.js';
import { ZipStream } from './zipstream.js';
import { cleanTex, projectTex } from './texclean.js';
import { isPng, pngSize, shrinkPngInWorker, stripImageMetadata, SHRINK_MAX_PIXELS } from './imageclean.js';

/**
 * "Download for submission": the branch's source as a journal or arXiv
 * should get it. Which files the paper needs is not guessed from the text:
 * the source is typeset in a throwaway copy and latexmk's record of every
 * file TeX opened (the .fls) and of the bibliography databases bibtex/biber
 * read (the .fdb_latexmk) decides, so a picture included through a macro
 * stays and a draft chapter nothing \inputs goes. The copy is then cleaned
 * (texclean.ts, imageclean.ts), typeset again, and handed out only when
 * that typeset succeeds. The project, its files and its history are not
 * touched; the ZIP lands in the branch's output folder like a PDF.
 *
 * Two cold typesets can outlast a proxy's timeout, so an export is a job:
 * startSubmission answers at once, submissionJob tells how it is going.
 */

/** Longest side a shrunk picture keeps: sharp at full text width on paper. */
export const SHRINK_MAX_SIDE = 2000;
const TYPESET_TIMEOUT_MS = Number(process.env.ALDINE_SUBMISSION_TIMEOUT_MS || 300_000);
/** How long a finished job's answer stays available. */
/** An agent told "running" collects the finished export only this soon after;
 *  later, edits may have happened and a new export starts. */
const PICKUP_MS = 5 * 60_000;
const JOB_TTL_MS = Number(process.env.ALDINE_SUBMISSION_JOB_TTL_MS || 30 * 60_000);

export interface SubmissionOptions { shrinkImages?: boolean }

export interface SubmissionSummary {
  /** Files in the ZIP. */
  files: string[];
  /** Files of the source left out because the typeset never read them. */
  omitted: string[];
  /** Text files in the ZIP that were not cleaned: packages, bibliographies,
   *  code and data the paper prints or reads, where % may mean something else. */
  uncleaned: string[];
  comments: number;
  /** \iffalse and comment-environment blocks. */
  blocks: number;
  notes: number;
  /** Note commands still in the ZIP: what belongs to them could not be told. By their line in the project's file. */
  notesLeft: Array<{ file: string; line: number; command: string }>;
  /** Pictures whose metadata went. */
  imagesStripped: number;
  /** Pictures made smaller (PNG only). */
  imagesShrunk: number;
  /** PNG pictures too large to shrink here, kept as they were. */
  imagesTooLarge: string[];
  /** The generated bibliography added beside the main file, if any. */
  bbl: string | null;
  pagesBefore: number | null;
  pagesAfter: number | null;
}

/** Something about the document keeps it from being exported; the message is for the person. */
export class SubmissionError extends Error {}

interface Typeset { pages: number | null; outDir: string; base: string; ok: boolean; firstError: string | null; hasPdf: boolean }

const workRoot = () => path.join(config.dataDir, 'submission-work');

/** Removes a throwaway copy; a file still being closed there is retried, and a leftover never fails the export. */
function removeWork(dir: string): void {
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  catch (err) { console.warn(`[aldine] submission: could not remove ${dir}: ${(err as Error).message}`); }
}

/** Typeset `files` in a fresh directory and hand the result to `use` before the directory goes. */
async function typesetCopy<T>(files: Record<string, Buffer>, root: string, engine: string | undefined, use: (t: Typeset) => T): Promise<T> {
  const work = path.join(workRoot(), crypto.randomBytes(8).toString('hex'));
  try {
    for (const [rel, bytes] of Object.entries(files)) {
      const abs = path.join(work, rel);
      if (!abs.startsWith(work + path.sep)) continue;
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, bytes);
    }
    let res: Response;
    try {
      res = await fetch(`${config.compilerUrl}/compile`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // ephemeral: no preamble format build and no thumbnail in a folder about to go
        body: JSON.stringify({ projectDir: path.relative(config.dataDir, work), rootFile: root, ephemeral: true, ...(engine ? { engine } : {}) }),
        signal: AbortSignal.timeout(TYPESET_TIMEOUT_MS),
      });
    } catch { throw new CompilerUnavailableError(); }
    if (res.status >= 500) throw new CompilerUnavailableError();
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; pdf?: string | null; pdfFresh?: boolean; log?: string; error?: string; errors?: { type?: string; message?: string }[] };
    const firstError = (body.errors ?? []).find((e) => e.type === 'error')?.message ?? body.error ?? null;
    const rootDir = path.posix.dirname(root);
    return use({
      pages: pagesFromLog(body.log ?? ''),
      outDir: path.join(work, rootDir, '.aldine-out'),
      base: path.posix.basename(root).replace(/\.tex$/i, ''),
      ok: body.ok === true && !firstError,
      firstError,
      hasPdf: !!body.pdf && body.pdfFresh !== false,
    });
  } finally {
    removeWork(work);
  }
}

/**
 * Project-relative paths in latexmk's records. Paths there are relative to
 * the main file's folder (latexmk -cd) or absolute in the compiler's view of
 * the volume, which the .fls names on its PWD line; TeX's own files are
 * absolute elsewhere and drop out, as does anything in the output folder.
 */
export function readRecords(fls: string, fdb: string, rootDir: string): Set<string> {
  const pwd = /^PWD (.*)$/m.exec(fls)?.[1]?.trim() ?? null;
  const projectRoot = pwd === null ? null
    : rootDir === '.' ? pwd
      : pwd.endsWith(`/${rootDir}`) ? pwd.slice(0, -(rootDir.length + 1)) : null;
  const out = new Set<string>();
  const add = (p: string) => {
    let rel: string;
    if (p.startsWith('/')) {
      if (!projectRoot || !p.startsWith(projectRoot + '/')) return;
      rel = path.posix.normalize(p.slice(projectRoot.length + 1));
    } else rel = path.posix.normalize(path.posix.join(rootDir, p));
    if (rel.startsWith('..') || rel.split('/').includes('.aldine-out')) return;
    out.add(rel);
  };
  for (const m of fls.matchAll(/^INPUT (.+)$/gm)) add(m[1].trim());
  // .fdb_latexmk: per rule, its source files, then "(generated)" and the files it wrote
  let sources = false;
  for (const line of fdb.split('\n')) {
    if (line.startsWith('[')) { sources = true; continue; }
    if (/^\s*\((generated|rewritten before read)\)/.test(line)) { sources = false; continue; }
    const m = sources ? /^\s+"([^"]+)"/.exec(line) : null;
    if (m) add(m[1]);
  }
  return out;
}

/** Files TeX reads as TeX, which are cleaned: .tex and its kin, and names without an extension. */
const TEX_SOURCE = /(^|\/)[^./]+$|\.(tex|ltx|latex|tikz|pgf|inc)$/i;
/** Pictures and other formats that are not text. */
const NOT_TEXT = /\.(png|jpe?g|pdf|eps|ps|gif|bmp|tiff?|svg|webp|zip|gz)$/i;
/** Binary: a NUL byte in the first 8 KB. */
const isBinary = (buf: Buffer) => buf.subarray(0, 8192).includes(0);

/**
 * Cleans the kept TeX sources (exported for tests). Bytes go through
 * latin1, which maps each byte to one character and back: what the cleaner
 * acts on is ASCII, and no byte of a UTF-8 sequence or of a Latin-1 or
 * Windows-1252 character is, so every other byte stays as it was, whatever
 * the file's encoding. Packages, bibliographies, code and data keep their
 * bytes: % is not a comment in all of them. A file the paper prints
 * verbatim (\lstinputlisting and the like) is never cleaned.
 */
export function cleanFiles(files: Record<string, Buffer>, keep: string[], rootDir: string): { cleaned: Record<string, Buffer>; stats: Pick<SubmissionSummary, 'comments' | 'blocks' | 'notes' | 'notesLeft' | 'uncleaned'> } {
  const texNames = keep.filter((f) => TEX_SOURCE.test(f) && !isBinary(files[f]));
  // The paper's own packages and classes are not cleaned, but what they define counts.
  const defining = keep.filter((f) => /\.(sty|cls|clo|def|cfg)$/i.test(f) && !isBinary(files[f]));
  const info = projectTex([...texNames, ...defining].map((f) => files[f].toString('latin1')));
  const printed = new Set(info.verbatimInputs.flatMap((a) => [path.posix.normalize(path.posix.join(rootDir, a)), path.posix.normalize(a)]));
  const stats = { comments: 0, blocks: 0, notes: 0, notesLeft: [] as SubmissionSummary['notesLeft'], uncleaned: [] as string[] };
  const cleaned: Record<string, Buffer> = {};
  for (const f of keep) {
    let data = files[f];
    if (texNames.includes(f) && !printed.has(f)) {
      const r = cleanTex(data.toString('latin1'), { commentEnv: info.commentEnv, notes: true, verbatimEnvs: info.verbatimEnvs, conditionals: info.conditionals, noteArgs: info.noteArgs });
      stats.comments += r.stats.comments; stats.blocks += r.stats.blocks; stats.notes += r.stats.notes;
      stats.notesLeft.push(...r.stats.notesLeft.map((n) => ({ file: f, ...n })));
      data = Buffer.from(r.text, 'latin1');
    } else if (!NOT_TEXT.test(f) && !isBinary(data)) stats.uncleaned.push(f);
    cleaned[f] = data;
  }
  return { cleaned, stats };
}

export const SUBMISSION_FILE_RE = /^submission-[a-f0-9]{16}\.zip$/;
const submissionFileName = (jobId: string) => `submission-${jobId}.zip`;
/** Files of jobs still running or recently finished: a newer export does not delete them. */
const liveFiles = new Set<string>();

async function buildSubmission(projectId: string, branch: string, opts: SubmissionOptions, jobId: string, author: gitops.CommitAuthor | undefined, progress: (s: string) => void): Promise<{ rel: string; summary: SubmissionSummary }> {
  const meta = await readMeta(projectId);
  await gitops.ensureWorktree(projectId, branch);
  const files = unzip(await branchArchive(meta, branch, author));
  const root = meta.rootFile && files[meta.rootFile] ? meta.rootFile : guessRoot(files);
  if (!root) throw new SubmissionError('There is no main .tex file to typeset. Pick the main document first.');
  const rootDir = path.posix.dirname(root);

  progress('Typesetting the project');
  const first = await typesetCopy(files, root, meta.engine, (t) => {
    if (!t.ok || !t.hasPdf) return { error: t.firstError } as const;
    const read = (ext: string) => { try { return fs.readFileSync(path.join(t.outDir, t.base + ext)); } catch { return null; } };
    return { pages: t.pages, fls: read('.fls')?.toString('utf8') ?? '', fdb: read('.fdb_latexmk')?.toString('utf8') ?? '', bbl: read('.bbl'), base: t.base } as const;
  });
  if ('error' in first) {
    throw new SubmissionError(`The document does not typeset without errors${first.error ? ` (${first.error})` : ''}. Fix that first: a journal or arXiv would stop at the same error.`);
  }
  if (!first.fls) throw new SubmissionError('The typesetting service did not record which files the document reads, so the export cannot tell what to keep.');

  progress('Cleaning the copy');
  const used = readRecords(first.fls, first.fdb, rootDir);
  // epstopdf converts a picture before TeX opens it; TeX's record names the PDF it made.
  for (const u of [...used]) { const m = /^(.*)-eps-converted-to\.pdf$/.exec(u); if (m) used.add(`${m[1]}.eps`); }
  used.add(root);
  const keep = Object.keys(files).filter((f) => used.has(f)).sort();
  const omitted = Object.keys(files).filter((f) => !used.has(f) && !isHiddenPath(f)).sort();

  const { cleaned, stats } = cleanFiles(files, keep, rootDir);
  const summary: SubmissionSummary = { files: [], omitted, ...stats, imagesStripped: 0, imagesShrunk: 0, imagesTooLarge: [], bbl: null, pagesBefore: first.pages, pagesAfter: null };
  for (const f of keep) {
    if (!/\.(png|jpe?g)$/i.test(f)) continue;
    let data = cleaned[f];
    if (opts.shrinkImages && isPng(data)) {
      const size = pngSize(data);
      if (size && Math.max(size.width, size.height) > SHRINK_MAX_SIDE) {
        if (size.width * size.height > SHRINK_MAX_PIXELS) summary.imagesTooLarge.push(f);
        else {
          const small = await shrinkPngInWorker(data, SHRINK_MAX_SIDE);
          if (small && small.length < data.length) { data = small; summary.imagesShrunk++; }
        }
      }
    }
    const s = stripImageMetadata(data);
    if (s.changed) summary.imagesStripped++;
    cleaned[f] = s.data;
  }
  if (first.bbl) {
    const bblRel = path.posix.join(rootDir, `${first.base}.bbl`).replace(/^\.\//, '');
    cleaned[bblRel] = first.bbl;
    summary.bbl = bblRel;
    summary.uncleaned = summary.uncleaned.filter((f) => f !== bblRel);
  }

  progress('Typesetting the cleaned copy');
  const second = await typesetCopy(cleaned, root, meta.engine, (t) => t);
  if (!second.ok || !second.hasPdf) {
    throw new SubmissionError(`The cleaned copy does not typeset${second.firstError ? ` (${second.firstError})` : ''}, so it is not offered. The source itself is fine; please report this, with the main file if you can share it.`);
  }
  summary.pagesAfter = second.pages;
  summary.files = Object.keys(cleaned).sort();

  const zip = new ZipStream();
  const chunks: Buffer[] = [];
  zip.stream.on('data', (c: Buffer) => chunks.push(c));
  const ended = new Promise<void>((resolve, reject) => { zip.stream.once('end', resolve); zip.stream.once('error', reject); });
  for (const f of summary.files) await zip.add(f, cleaned[f]);
  await zip.finish();
  await ended;

  // One file per export, so two exports never hand out each other's ZIP; older ones go.
  const outDir = path.join(branchDir(projectId, branch), rootDir, '.aldine-out');
  fs.mkdirSync(outDir, { recursive: true });
  keepOutOfGit(outDir);
  const name = submissionFileName(jobId);
  const tmp = path.join(outDir, `${name}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, Buffer.concat(chunks));
  fs.renameSync(tmp, path.join(outDir, name));
  for (const f of fs.readdirSync(outDir)) {
    if (SUBMISSION_FILE_RE.test(f) && f !== name && !liveFiles.has(f)) fs.rmSync(path.join(outDir, f), { force: true });
  }
  return { rel: path.posix.join(rootDir === '.' ? '' : rootDir, '.aldine-out', name), summary };
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

export interface SubmissionJob {
  id: string;
  /** Who started it (user id or client key): only they see it. */
  owner: string;
  projectId: string;
  branch: string;
  state: 'running' | 'done' | 'failed';
  /** What it is doing now, while running. */
  step: string;
  startedAt: number;
  finishedAt?: number;
  /** done: the ZIP's output path and what went into it. */
  rel?: string;
  summary?: SubmissionSummary;
  /** failed: the message for the person, and the HTTP status it maps to. */
  error?: string;
  status?: number;
  /** Settles when the job ends, whichever way; never rejects. */
  done: Promise<void>;
  /** An agent was told it is still running and to call again: its next call gets this job's end. */
  awaitingPickup?: boolean;
}

const jobs = new Map<string, SubmissionJob>();
/** The newest job per owner, project, branch and options. */
const latest = new Map<string, string>();

function prune(now = Date.now()): void {
  for (const [id, j] of jobs) {
    if (j.state !== 'running' && now - (j.finishedAt ?? now) > JOB_TTL_MS) {
      jobs.delete(id);
      liveFiles.delete(submissionFileName(id));
      for (const [k, v] of latest) if (v === id) latest.delete(k);
    }
  }
}

const latestKey = (owner: string, projectId: string, branch: string, opts: SubmissionOptions) => [owner, projectId, branch, opts.shrinkImages ? 1 : 0].join('\n');

/**
 * The export already running for the same owner, project, branch and
 * options, if any. With `pickup`, also a finished one an agent was told to
 * call again for (awaitingPickup), handed out once: any other finished
 * export may predate edits since, so a new request starts a new one.
 */
export function currentSubmission(owner: string, projectId: string, branch: string, opts: SubmissionOptions, pickup = false): SubmissionJob | null {
  prune();
  const id = latest.get(latestKey(owner, projectId, branch, opts));
  const j = id ? jobs.get(id) : undefined;
  if (!j) return null;
  if (j.state === 'running') return j;
  if (pickup && j.awaitingPickup && Date.now() - (j.finishedAt ?? Date.now()) <= PICKUP_MS) { j.awaitingPickup = false; return j; }
  return null;
}

/** Starts an export; `onSettled` runs once when it ends, whichever way. Admission (quota, gates) is the caller's. */
export function startSubmission(projectId: string, branch: string, opts: SubmissionOptions, owner: string, author?: gitops.CommitAuthor, onSettled?: () => void): SubmissionJob {
  prune();
  const id = crypto.randomBytes(8).toString('hex');
  const job = { id, owner, projectId, branch, state: 'running', step: 'Starting', startedAt: Date.now() } as SubmissionJob;
  liveFiles.add(submissionFileName(id));
  job.done = buildSubmission(projectId, branch, opts, id, author, (s) => { job.step = s; })
    .then(({ rel, summary }) => { job.state = 'done'; job.rel = rel; job.summary = summary; })
    .catch((err: unknown) => {
      job.state = 'failed';
      liveFiles.delete(submissionFileName(id));
      if (err instanceof SubmissionError) { job.error = err.message; job.status = 422; }
      else if (err instanceof CompilerUnavailableError) { job.error = err.message; job.status = 503; }
      else if (/not found|bad branch/i.test(String((err as Error)?.message))) { job.error = 'Project or branch not found'; job.status = 404; }
      else { console.warn(`[aldine] submission export failed: ${(err as Error)?.message ?? err}`); job.error = 'The export failed on the server'; job.status = 500; }
    })
    .finally(() => { job.finishedAt = Date.now(); job.step = ''; onSettled?.(); });
  jobs.set(id, job);
  latest.set(latestKey(owner, projectId, branch, opts), id);
  return job;
}

/** The job, if it is this owner's, for this project, and still remembered. */
export function submissionJob(projectId: string, id: string, owner: string): SubmissionJob | null {
  prune();
  const j = jobs.get(id);
  return j && j.projectId === projectId && j.owner === owner ? j : null;
}

/** What a client sees of a job; `url` is where the ZIP is once it is done. */
export function jobView(j: SubmissionJob, url: (rel: string) => string): Record<string, unknown> {
  return {
    job: j.id,
    state: j.state,
    step: j.step,
    elapsedMs: (j.finishedAt ?? Date.now()) - j.startedAt,
    ...(j.state === 'done' && j.rel ? { url: url(j.rel), ...j.summary } : {}),
    ...(j.state === 'failed' ? { error: j.error } : {}),
  };
}

/** How many jobs and newest-job entries are remembered (tests: nothing outlives its job). */
export function submissionMemory(): { jobs: number; latest: number; liveFiles: number } {
  prune();
  return { jobs: jobs.size, latest: latest.size, liveFiles: liveFiles.size };
}
