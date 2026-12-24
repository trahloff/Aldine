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
import { CompilerUnavailableError } from './compile.js';
import { conditionalKind, endInputLine, projectTex } from './texclean.js';

/**
 * "Typeset changes since this version" (#544): a PDF of the branch as it is
 * now, with what changed since an earlier commit marked, the way journals
 * ask for it on resubmission. Each version's main document is flattened
 * (flatten below), the compiler's latexdiff marks up the difference beside
 * the current files (with those only the earlier version had, so a deleted
 * figure can still be shown) in a throwaway directory, and that is typeset. The project, its files and its
 * history are not touched; the PDF lands in the branch's output folder.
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

/**
 * The main document with every \\input and \\include it reaches inlined, from
 * the version's own files only. latexdiff then compares two single files and
 * opens nothing else: its own --flatten would follow paths the document
 * names to anything the compiler can read, and TeX's read restrictions do
 * not bind it. Names resolve against the main file's folder, as TeX's do,
 * with .tex added when the bare name is no file; one the version lacks, a
 * commented-out one, and a file that includes itself stay as written. As in
 * TeX, an included file ends at an \\endinput on a line of its own, unless it
 * stands in a conditional or a verbatim environment, where it may not run: it
 * then stays as written. A comment on the file's last line must not swallow
 * what follows the \\input, and the line end after an \\input adds no blank
 * line to the file's own.
 */
export function flatten(files: Record<string, Buffer>, root: string, maxDepth = 20): string {
  const rootDir = path.posix.dirname(root);
  const resolve = (name: string): string | null => {
    const rel = path.posix.normalize(path.posix.join(rootDir, name.trim()));
    if (rel.startsWith('..')) return null;
    if (/\.tex$/i.test(rel) || !files[`${rel}.tex`]) return files[rel] ? rel : null;
    return `${rel}.tex`;
  };
  const { verbatimEnvs } = projectTex(Object.keys(files).filter((f) => /\.(tex|sty|cls)$/i.test(f)).map((f) => files[f].toString('latin1')), { notes: false });
  const read = (rel: string): string => {
    const text = files[rel].toString('utf8').replace(/\r\n/g, '\n');
    if (rel === root) return text;
    const lines = text.split('\n');
    const stop = endInputLine(lines, verbatimEnvs);
    return stop < 0 ? text : lines.slice(0, stop).join('\n');
  };
  const expand = (rel: string, seen: string[]): string => read(rel).split('\n').map((line) => {
    const pct = /(^|[^\\])(\\\\)*%/.exec(line);
    const code = pct ? line.slice(0, pct.index + pct[0].length - 1) : line;
    const rest = line.slice(code.length);
    return code.replace(/\\(input|include)\s*\{([^{}]+)\}/g, (cmd: string, kind: string, name: string, at: number) => {
      const target = resolve(name);
      if (!target || seen.includes(target) || seen.length >= maxDepth) return cmd;
      const body = expand(target, [...seen, target]);
      if (kind === 'input') {
        const last = !(code.slice(at + cmd.length) + rest).trim();
        if (last) return body.replace(/\n$/, '');
        return /(^|[^\\])(\\\\)*%[^\n]*$/.test(body) ? `${body}\n` : body;
      }
      return `\\clearpage\n${body}\n\\clearpage `;
    }) + rest;
  }).join('\n');
  return expand(root, [root]);
}

/**
 * `text` without its \iffalse … \fi blocks that start and end on lines of
 * their own. latexdiff compares words: around a paragraph that was switched
 * off since, it marks the \iffalse as new and the paragraph as unchanged, so
 * the PDF loses the paragraph without a mark. A block with an \else, and one
 * whose end is not certain (a conditional nobody declared), stays.
 */
export function withoutSwitchedOff(text: string, verbatimEnvs: ReadonlySet<string>, conditionals: ReadonlySet<string>): string {
  const lines = text.split('\n');
  const envs = new Set([...verbatimEnvs, 'verbatim', 'verbatim*', 'Verbatim', 'lstlisting', 'minted', 'alltt', 'comment', 'filecontents', 'filecontents*']);
  const out: string[] = [];
  let verbatim: string | null = null;
  let from = -1; // where the open block starts in `out`
  let depth = 0;
  for (const line of lines) {
    out.push(line);
    const code = line.replace(/(^|[^\\])((?:\\\\)*)%.*$/, '$1$2');
    if (from < 0) {
      if (verbatim !== null) { if (line.includes(`\\end{${verbatim}}`)) verbatim = null; continue; }
      const begin = [...code.matchAll(/\\begin\s*\{([^}]*)\}/g)].map((m) => m[1]).find((e) => envs.has(e));
      if (begin !== undefined) { if (!code.includes(`\\end{${begin}}`)) verbatim = begin; continue; }
      if (/^\s*\\iffalse\s*$/.test(code)) { from = out.length - 1; depth = 1; }
      continue;
    }
    for (const m of code.matchAll(/\\(if[A-Za-z@]*|else|fi)(?![A-Za-z@])/g)) {
      if (m[1] === 'fi') depth--;
      else if (m[1] === 'else' ? depth === 1 : conditionalKind(m[1], conditionals) === 'unknown') { from = -1; break; }
      else if (m[1] !== 'else' && conditionalKind(m[1], conditionals) === 'yes') depth++;
      if (depth === 0) {
        if (/^\s*\\fi\s*$/.test(code)) out.length = from;
        from = -1;
        break;
      }
    }
  }
  return out.join('\n');
}

/** The @string definitions and entries of a .bib file, as written; one whose braces never close ends the list. */
function bibBlocks(source: string): Array<{ kind: 'string' | 'entry'; name: string; text: string }> {
  const out: Array<{ kind: 'string' | 'entry'; name: string; text: string }> = [];
  const re = /@([a-zA-Z]+)\s*\{\s*([^\s,={}"]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    let depth = 0;
    let i = source.indexOf('{', m.index);
    for (; i < source.length; i++) {
      if (source[i] === '{') depth++;
      else if (source[i] === '}' && --depth === 0) break;
    }
    if (depth > 0) break;
    re.lastIndex = i + 1;
    const type = m[1].toLowerCase();
    if (type === 'comment' || type === 'preamble' || !m[2]) continue;
    out.push({ kind: type === 'string' ? 'string' : 'entry', name: m[2].toLowerCase(), text: source.slice(m.index, i + 1) });
  }
  return out;
}

/**
 * The .bib files of the current version with the entries only the earlier
 * one had added at the end: a citation that was removed is still printed,
 * struck out, and without its entry it would read [?]. Entries both have are
 * the current ones. A .bib that is gone gives its entries to the only one
 * there is now.
 */
export function withEarlierReferences(current: Record<string, Buffer>, earlier: Record<string, Buffer>): Record<string, Buffer> {
  const bibs = (files: Record<string, Buffer>) => Object.keys(files).filter((f) => /\.bib$/i.test(f)).sort();
  const now = bibs(current);
  const have = new Set(now.flatMap((f) => bibBlocks(current[f].toString('latin1'))).map((b) => `${b.kind} ${b.name}`));
  const out: Record<string, Buffer> = {};
  for (const f of bibs(earlier)) {
    const to = current[f] ? f : now.length === 1 ? now[0] : null;
    if (!to || current[f]?.equals(earlier[f])) continue;
    const add = bibBlocks(earlier[f].toString('latin1')).filter((b) => !have.has(`${b.kind} ${b.name}`));
    if (!add.some((b) => b.kind === 'entry')) continue;
    for (const b of add) have.add(`${b.kind} ${b.name}`);
    out[to] = Buffer.concat([out[to] ?? current[to], Buffer.from(`\n${add.map((b) => b.text).join('\n')}\n`, 'latin1')]);
  }
  return out;
}

/** A name beside the main file that the project does not use. */
export function markedName(base: string, taken: (name: string) => boolean): string {
  for (let i = 0; ; i++) {
    const name = `${base}-changes${i ? `-${i}` : ''}.tex`;
    if (!taken(name)) return name;
  }
}

/** Stands for the % of a URL while latexdiff, which takes every % for a comment, compares. */
const URL_PERCENT = 'zzAldinePercentzz';
const hideUrlPercents = (text: string) => text.replace(/\\(?:url|href|nolinkurl|path)\s*\{[^{}\n]*\}/g, (m) => m.replace(/(?<!\\)%/g, URL_PERCENT));

/** The flattened main document without what is switched off, as latexdiff gets it. */
function visible(files: Record<string, Buffer>, root: string): string {
  const { verbatimEnvs, conditionals } = projectTex(Object.keys(files).filter((f) => /\.(tex|sty|cls)$/i.test(f)).map((f) => files[f].toString('latin1')), { notes: false });
  return hideUrlPercents(withoutSwitchedOff(flatten(files, root), verbatimEnvs, conditionals));
}

async function buildChanges(projectId: string, branch: string, since: string, opts: ChangesOptions, jobId: string, author: gitops.CommitAuthor | undefined, progress: (s: string) => void): Promise<{ rel: string; typesetError: string | null }> {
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
    // The current files win; one only the earlier version has is there for a deleted figure.
    // \nocite{*} lists every entry of the .bib: one that is gone would come back into the list.
    const flat = { old: visible(earlier, root), new: visible(current, root) };
    const references = /\\nocite\s*\{\s*\*\s*\}/.test(flat.new) ? {} : withEarlierReferences(current, earlier);
    writeTree(path.join(work, 'new'), { ...earlier, ...current, ...references });
    writeTree(path.join(work, 'flat'), { 'old.tex': Buffer.from(flat.old), 'new.tex': Buffer.from(flat.new) });

    progress('Comparing the two versions');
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
    const markedText = fs.readFileSync(markedAbs, 'utf8');
    if (markedText.includes(URL_PERCENT)) fs.writeFileSync(markedAbs, markedText.replaceAll(URL_PERCENT, '%'));

    progress('Typesetting the marked-up version');
    const c = await post('/compile', { projectDir: path.relative(config.dataDir, path.join(work, 'new')), rootFile: marked, ephemeral: true, ...(meta.engine ? { engine: meta.engine } : {}) });
    const firstError = ((c.errors ?? []) as { type?: string; message?: string }[]).find((e) => e.type === 'error')?.message ?? c.error ?? null;
    const pdf = path.join(work, 'new', rootDir, '.aldine-out', `${path.posix.basename(marked, '.tex')}.pdf`);
    // A marked-up document with a TeX error usually still has every page: the
    // PDF is offered when there is one, and the error only when there is none.
    if (!c.pdf || c.pdfFresh === false || !fs.existsSync(pdf)) {
      throw new ChangesError(`The marked-up version does not typeset${firstError ? ` (${firstError})` : ''}. latexdiff sometimes marks a change inside a command that cannot take it; choosing “Hidden” for deleted text often helps.`);
    }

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
    return { rel: path.posix.join(rootDir === '.' ? '' : rootDir, '.aldine-out', name), typesetError };
  } finally {
    removeWork(work);
  }
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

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
    .then(({ rel, typesetError }) => { job.state = 'done'; job.rel = rel; job.typesetError = typesetError; })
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
    ...(j.state === 'done' && j.rel ? { url: url(j.rel), typesetError: j.typesetError ?? null } : {}),
    ...(j.state === 'failed' ? { error: j.error } : {}),
  };
}

/** How many jobs, newest-job entries and kept files are remembered (tests). */
export function changesMemory(): { jobs: number; latest: number; liveFiles: number } {
  prune();
  return { jobs: jobs.size, latest: latest.size, liveFiles: liveFiles.size };
}
