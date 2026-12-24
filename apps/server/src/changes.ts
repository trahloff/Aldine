import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { keepOutOfGit } from './outputdir.js';
import { config } from './config.js';
import * as gitops from './gitops.js';
import { branchDir, readMeta } from './store.js';
import { branchArchive } from './archive.js';
import { unzip } from './unzip.js';
import { guessRoot } from './root.js';
import { CompilerUnavailableError, numbersMayBeOld, outputOnDisk } from './compile.js';
import { changedSinceRun } from './auxfiles.js';
import { COMPARE_LIMITS, CompareLimitError, inWorker, type UnmarkedPlace } from './changescompare.js';
import type { UnknownWords } from './printedwords.js';

/**
 * "Typeset changes since this version" (#544): a PDF of the branch as it is
 * now, with what changed since an earlier commit marked, the way journals
 * ask for it on resubmission. Each version's main document is flattened
 * (flatten in changescompare.ts), the compiler's latexdiff marks up the difference beside
 * the current files (with those only the earlier version had, so a deleted
 * figure can still be shown) in a throwaway directory, and that is typeset. The project, its files and its
 * history are not touched; the PDF lands in the branch's output folder.
 *
 * Reading the source cannot prove that nothing of a switched-off note was
 * printed, so both versions are typeset too and the words of the three PDFs
 * compared (printedwords.ts); the job says what came of it.
 *
 * Comparing and typesetting can outlast a proxy's timeout, so it is a job:
 * startChanges answers at once, changesJob tells how it is going.
 */

const TIMEOUT_MS = Number(process.env.ALDINE_CHANGES_TIMEOUT_MS || 300_000);
const JOB_TTL_MS = Number(process.env.ALDINE_CHANGES_JOB_TTL_MS || 30 * 60_000);

export type AddedStyle = 'underline' | 'bold';
export type DeletedStyle = 'struck' | 'hidden';
export interface ChangesOptions { added: AddedStyle; deleted: DeletedStyle }
export const ADDED_STYLES: readonly AddedStyle[] = ['underline', 'bold'];
export const DELETED_STYLES: readonly DeletedStyle[] = ['struck', 'hidden'];

/** Something about the two versions keeps them from being compared; the message is for the person. */
export class ChangesError extends Error {}

export const CHANGES_FILE_RE = /^changes-[a-f0-9]{16}\.pdf$/;
const changesFileName = (jobId: string) => `changes-${jobId}.pdf`;
/** PDFs of jobs still running or remembered: a newer one does not delete them. */
const liveFiles = new Set<string>();

const workRoot = () => path.join(config.dataDir, 'changes-work');

function removeWork(dir: string): void {
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  catch (err) { console.warn(`[aldine] changes: could not remove ${dir}: ${(err as Error).message}`); }
}

function writeTree(dir: string, files: Record<string, Buffer>): void {
  for (const [rel, bytes] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    if (!abs.startsWith(dir + path.sep)) continue;
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, bytes);
  }
}

async function post(route: string, body: unknown): Promise<Record<string, any>> {
  let res: Response;
  try {
    res = await fetch(`${config.compilerUrl}${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    if ((err as Error)?.name === 'TimeoutError') throw new ChangesError(`Comparing and typesetting took longer than ${Math.round(TIMEOUT_MS / 60_000)} minutes. Try again later, or compare with a newer version.`);
    throw new CompilerUnavailableError();
  }
  // a compiler older than the app has no /latexdiff
  if (res.status === 404) return { ok: false, reason: 'outdated' };
  if (res.status >= 500) throw new CompilerUnavailableError();
  return (await res.json().catch(() => ({}))) as Record<string, any>;
}

/** A name beside the main file that the project does not use. */
export function markedName(base: string, taken: (name: string) => boolean): string {
  for (let i = 0; ; i++) {
    const name = `${base}-changes${i ? `-${i}` : ''}.tex`;
    if (!taken(name)) return name;
  }
}

/** Not compared: images and archives, which can be large. */
const NOT_TEXT = /\.(?:pdf|png|jpe?g|gif|tiff?|webp|svg|eps|ps|zip|gz|ttf|otf|woff2?|mp[34]|mov|xlsx?|docx?|pptx?)$/i;
const textOf = (files: Record<string, Buffer>) => Object.fromEntries(Object.entries(files).filter(([f]) => !NOT_TEXT.test(f)));

async function compare<T>(step: Promise<T>): Promise<T> {
  try { return await step; } catch (err) {
    if (!(err instanceof CompareLimitError)) throw err;
    throw new ChangesError(`Comparing the two versions took longer than ${Math.round(COMPARE_LIMITS.ms / 1000)} seconds, so no PDF was made. This happens when a .tex file is very large or opens a great many conditionals such as \\iftrue without \\fi. Try again later, or compare with a newer version.`);
  }
}

/** The text of a PDF in `dir`, by page; null when it could not all be read. */
async function pdfPages(dir: string, pdf: string): Promise<string[] | null> {
  for (let tries = 0; ; tries++) {
    const r = await post('/pdf-check', { projectDir: path.relative(config.dataDir, dir), pdf, text: true, maxPages: 2000 });
    if (r.reason === 'busy' && tries < 10) { await new Promise((next) => setTimeout(next, 3000)); continue; }
    // a compiler older than the app checks the PDF instead, and answers without `text`
    if (r.ok !== true || r.complete !== true || !Array.isArray(r.text)) return null;
    return (r.text as Array<{ text: string }>).map((p) => p.text);
  }
}

/**
 * Whether every word of the marked-up PDF is in the PDF of one of the two
 * versions. `now` finds the branch's own PDF, when it was typeset from these
 * files. It is asked around the copy: that PDF can be replaced at any time.
 */
async function checkWords(work: string, marked: string, versions: { earlier: Record<string, Buffer>; current: Record<string, Buffer> }, now: () => Promise<string | null>, root: string, engine: string | undefined): Promise<ResultCheck> {
  const pdfOf = (file: string) => path.posix.join(path.posix.dirname(file), '.aldine-out', `${path.posix.basename(file).replace(/\.tex$/i, '')}.pdf`);
  const typeset = async (name: 'earlier' | 'current'): Promise<string[] | null> => {
    const dir = path.join(work, name);
    writeTree(dir, versions[name]);
    const c = await post('/compile', { projectDir: path.relative(config.dataDir, dir), rootFile: root, ephemeral: true, ...(engine ? { engine } : {}) });
    if (!c.pdf || c.pdfFresh === false || c.pdfComplete === false || c.timedOut || !fs.existsSync(path.join(dir, pdfOf(root)))) return null;
    return pdfPages(dir, pdfOf(root));
  };
  const compareWith = async (others: string[][]) => (await inWorker('words', { marked: pages!, others })).unknown;
  const pages = await pdfPages(path.join(work, 'new'), pdfOf(marked));
  if (!pages) return { state: 'not-made', why: 'text' };
  const earlier = await typeset('earlier');
  if (!earlier) return { state: 'not-made', why: 'earlier' };
  const atHand = await now();
  if (atHand) {
    const dir = path.join(work, 'at-hand');
    fs.mkdirSync(path.join(dir, '.aldine-out'), { recursive: true });
    fs.copyFileSync(atHand, path.join(dir, '.aldine-out', 'now.pdf'));
    const own = await now() === atHand ? await pdfPages(dir, '.aldine-out/now.pdf') : null;
    if (own && (await compareWith([earlier, own]))?.length === 0) return { state: 'clean' };
  }
  const current = await typeset('current');
  if (!current) return { state: 'not-made', why: 'current' };
  const unknown = await compareWith([earlier, current]);
  if (!unknown) return { state: 'not-made', why: 'text' };
  return unknown.length ? { state: 'unknown-words', pages: unknown.slice(0, 50).map((p) => ({ page: p.page, words: p.words.slice(0, 20), more: Math.max(0, p.words.length - 20) })) } : { state: 'clean' };
}

/**
 * The branch's PDF of `root`, if it was typeset from the files being compared.
 * People go on writing and typesetting while a job runs, so its files are
 * compared, not the commit. A file put in place after the run began (the
 * compiler's .aldine-run) may be one it looked for and did not find, or one
 * edited and put back: a run going on has written a PDF of the edit before
 * latexmk's record says so.
 */
async function currentPdf(projectId: string, branch: string, files: Record<string, Buffer>, root: string): Promise<string | null> {
  try {
    const dir = branchDir(projectId, branch);
    const out = outputOnDisk(projectId, branch, root);
    if (!out || out.partial || await changedSinceRun(dir, root) || await numbersMayBeOld(projectId, branch, root)) return null;
    const { mtimeMs: began } = await fs.promises.stat(path.join(dir, path.posix.dirname(out.pdf), '.aldine-run'));
    if (Date.parse(out.typesetAt) < Math.floor(began)) return null;
    for (const [f, bytes] of Object.entries(files)) {
      const abs = path.join(dir, f);
      const st = await fs.promises.stat(abs);
      if (st.size !== bytes.length || st.ctimeMs > began || !bytes.equals(await fs.promises.readFile(abs))) return null;
    }
    return path.join(dir, out.pdf);
  } catch { return null; }
}

async function buildChanges(projectId: string, branch: string, since: string, opts: ChangesOptions, jobId: string, author: gitops.CommitAuthor | undefined, progress: (s: string) => void): Promise<Pick<ChangesJob, 'rel' | 'typesetError' | 'unmarked' | 'maybeNotes' | 'check'>> {
  const meta = await readMeta(projectId);
  await gitops.ensureWorktree(projectId, branch);
  const current = unzip(await branchArchive(meta, branch, author));
  const head = await gitops.branchHead(projectId, branch);
  if (!head || !(await gitops.isAncestor(projectId, since, head))) throw new ChangesError('That version is not in this branch’s history.');
  if (since === head) throw new ChangesError('This is the newest version: nothing has changed since it.');
  const earlier = unzip(await gitops.archiveZip(projectId, branch, since));

  const root = meta.rootFile && current[meta.rootFile] ? meta.rootFile : guessRoot(current);
  if (!root) throw new ChangesError('There is no main .tex file to typeset. Pick the main document first.');
  if (!earlier[root]) throw new ChangesError(`${root} did not exist in that version, so there is nothing to compare it with.`);
  const rootDir = path.posix.dirname(root);
  const base = path.posix.basename(root).replace(/\.tex$/i, '');
  const marked = path.posix.join(rootDir, markedName(base, (n) => !!current[path.posix.join(rootDir, n)] || !!earlier[path.posix.join(rootDir, n)]));

  const work = path.join(workRoot(), crypto.randomBytes(8).toString('hex'));
  try {
    progress('Comparing the two versions');
    const flat = await compare(inWorker('versions', { current: textOf(current), earlier: textOf(earlier), root }));
    // The current files win; one only the earlier version has is there for a deleted figure.
    writeTree(path.join(work, 'new'), { ...earlier, ...current, ...flat.references });
    writeTree(path.join(work, 'flat'), { 'old.tex': Buffer.from(flat.old), 'new.tex': Buffer.from(flat.new) });
    const d = await post('/latexdiff', {
      projectDir: path.relative(config.dataDir, work),
      old: 'flat/old.tex',
      new: 'flat/new.tex',
      out: path.posix.join('new', marked),
      added: opts.added,
      deleted: opts.deleted,
    });
    if (d.ok !== true) {
      if (d.reason === 'outdated') throw new ChangesError('This server’s typesetting service is older than Aldine itself and cannot mark changes. Ask whoever runs it to update the compiler image.');
      if (d.reason === 'unavailable') throw new ChangesError('This server’s typesetting service has no latexdiff, which marks the changes. Ask whoever runs it to update the compiler image.');
      if (d.reason === 'busy') throw new ChangesError('The typesetting service is comparing other documents right now. Try again in a minute.');
      throw new ChangesError(`latexdiff could not compare the two versions${d.error ? ` (${d.error})` : ''}.`);
    }

    const markedAbs = path.join(work, 'new', marked);
    const { marked: markedText, maybeNotes } = await compare(inWorker('marks', { marked: fs.readFileSync(markedAbs, 'utf8'), blocks: flat.blocks, unprinted: flat.unprinted, printed: flat.old }));
    fs.writeFileSync(markedAbs, markedText);

    progress('Typesetting the marked-up version');
    const c = await post('/compile', { projectDir: path.relative(config.dataDir, path.join(work, 'new')), rootFile: marked, ephemeral: true, ...(meta.engine ? { engine: meta.engine } : {}) });
    const firstError = ((c.errors ?? []) as { type?: string; message?: string }[]).find((e) => e.type === 'error')?.message ?? c.error ?? null;
    const pdf = path.join(work, 'new', rootDir, '.aldine-out', `${path.posix.basename(marked, '.tex')}.pdf`);
    // A marked-up document with a TeX error usually still has every page: the
    // PDF is offered when there is one, and the error only when there is none.
    if (!c.pdf || c.pdfFresh === false || !fs.existsSync(pdf)) {
      throw new ChangesError(`The marked-up version does not typeset${firstError ? ` (${firstError})` : ''}. latexdiff sometimes marks a change inside a command that cannot take it; choosing “Hidden” for deleted text often helps.`);
    }

    progress('Typesetting both versions to check the words in the PDF');
    const check = await checkWords(work, marked, { earlier, current }, () => currentPdf(projectId, branch, current, root), root, meta.engine).catch((err: unknown): ResultCheck => {
      console.warn(`[aldine] changes PDF: its words were not checked: ${(err as Error)?.message ?? err}`);
      return { state: 'not-made', why: 'text' };
    });

    const outDir = path.join(branchDir(projectId, branch), rootDir, '.aldine-out');
    fs.mkdirSync(outDir, { recursive: true });
    keepOutOfGit(outDir);
    const name = changesFileName(jobId);
    const tmp = path.join(outDir, `${name}.${process.pid}.tmp`);
    fs.copyFileSync(pdf, tmp);
    fs.renameSync(tmp, path.join(outDir, name));
    for (const f of fs.readdirSync(outDir)) {
      if (CHANGES_FILE_RE.test(f) && f !== name && !liveFiles.has(f)) fs.rmSync(path.join(outDir, f), { force: true });
    }
    const typesetError = c.ok === true && !firstError ? null : String(firstError ?? 'TeX reported an error');
    return { rel: path.posix.join(rootDir === '.' ? '' : rootDir, '.aldine-out', name), typesetError, unmarked: flat.unmarked, maybeNotes, check };
  } finally {
    removeWork(work);
  }
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

/** What comparing the words of the marked-up PDF with both versions' PDFs showed. `why`: which PDF there is none of, or that a text could not be read. */
export type ResultCheck =
  | { state: 'clean' }
  | { state: 'unknown-words'; pages: Array<UnknownWords & { more: number }> }
  | { state: 'not-made'; why: 'earlier' | 'current' | 'text' };

export interface ChangesJob {
  id: string;
  /** Who started it (user id or client key): only they see it. */
  owner: string;
  projectId: string;
  branch: string;
  since: string;
  state: 'running' | 'done' | 'failed';
  step: string;
  startedAt: number;
  finishedAt?: number;
  /** done: the PDF's output path, and TeX's first error if it typeset with one. */
  rel?: string;
  typesetError?: string | null;
  /** done: places whose changes the PDF does not mark, because the source does not say what is printed there. */
  unmarked?: UnmarkedPlace[];
  /** done: text the earlier version did not print, of which words are marked as deleted. */
  maybeNotes?: Array<{ file: string; line: number }>;
  /** done: whether it prints words that neither version does. */
  check?: ResultCheck;
  /** failed: the message for the person, and the HTTP status it maps to. */
  error?: string;
  status?: number;
  done: Promise<void>;
}

const jobs = new Map<string, ChangesJob>();
/** The newest job per owner, project, branch, version and styles. */
const latest = new Map<string, string>();

function prune(now = Date.now()): void {
  for (const [id, j] of jobs) {
    if (j.state !== 'running' && now - (j.finishedAt ?? now) > JOB_TTL_MS) {
      jobs.delete(id);
      liveFiles.delete(changesFileName(id));
      for (const [k, v] of latest) if (v === id) latest.delete(k);
    }
  }
}

const latestKey = (owner: string, projectId: string, branch: string, since: string, o: ChangesOptions) => [owner, projectId, branch, since, o.added, o.deleted].join('\n');

/** The job already running for the same owner, project, branch, version and styles, if any. */
export function currentChanges(owner: string, projectId: string, branch: string, since: string, opts: ChangesOptions): ChangesJob | null {
  prune();
  const id = latest.get(latestKey(owner, projectId, branch, since, opts));
  const j = id ? jobs.get(id) : undefined;
  return j && j.state === 'running' ? j : null;
}

/** Starts one; `onSettled` runs once when it ends. Admission (quota, gates) is the caller's. */
export function startChanges(projectId: string, branch: string, since: string, opts: ChangesOptions, owner: string, author?: gitops.CommitAuthor, onSettled?: () => void): ChangesJob {
  prune();
  const id = crypto.randomBytes(8).toString('hex');
  const job = { id, owner, projectId, branch, since, state: 'running', step: 'Starting', startedAt: Date.now() } as ChangesJob;
  liveFiles.add(changesFileName(id));
  job.done = buildChanges(projectId, branch, since, opts, id, author, (s) => { job.step = s; })
    .then((result) => { Object.assign(job, result); job.state = 'done'; })
    .catch((err: unknown) => {
      job.state = 'failed';
      liveFiles.delete(changesFileName(id));
      if (err instanceof ChangesError) { job.error = err.message; job.status = 422; }
      else if (err instanceof CompilerUnavailableError) { job.error = err.message; job.status = 503; }
      else if (/not found|bad branch/i.test(String((err as Error)?.message))) { job.error = 'Project or branch not found'; job.status = 404; }
      else { console.warn(`[aldine] changes PDF failed: ${(err as Error)?.message ?? err}`); job.error = 'Typesetting the changes failed on the server'; job.status = 500; }
    })
    .finally(() => { job.finishedAt = Date.now(); job.step = ''; onSettled?.(); });
  jobs.set(id, job);
  latest.set(latestKey(owner, projectId, branch, since, opts), id);
  return job;
}

/** The job, if it is this owner's, for this project, and still remembered. */
export function changesJob(projectId: string, id: string, owner: string): ChangesJob | null {
  prune();
  const j = jobs.get(id);
  return j && j.projectId === projectId && j.owner === owner ? j : null;
}

/** What a client sees of a job; `url` is where the PDF is once it is done. */
export function changesView(j: ChangesJob, url: (rel: string) => string): Record<string, unknown> {
  return {
    job: j.id,
    state: j.state,
    step: j.step,
    elapsedMs: (j.finishedAt ?? Date.now()) - j.startedAt,
    ...(j.state === 'done' && j.rel ? { url: url(j.rel), typesetError: j.typesetError ?? null, unmarked: j.unmarked ?? [], maybeNotes: j.maybeNotes ?? [], check: j.check ?? { state: 'not-made', why: 'text' } } : {}),
    ...(j.state === 'failed' ? { error: j.error } : {}),
  };
}

/** How many jobs, newest-job entries and kept files are remembered (tests). */
export function changesMemory(): { jobs: number; latest: number; liveFiles: number } {
  prune();
  return { jobs: jobs.size, latest: latest.size, liveFiles: liveFiles.size };
}
