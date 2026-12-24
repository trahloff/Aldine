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
import { codeOnly, endInputLine, projectTex } from './texclean.js';
import { leftOut, placeholder, printedAfterAll, readSwitches, withBlocks, withoutSwitchedOff, type Undecided } from './switchedoff.js';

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
 * line to the file's own. `edit` changes a file's part of the document's body
 * (from line `above` + 1 of the file) before the files it inputs are read.
 */
export function flatten(files: Record<string, Buffer>, root: string, edit?: (text: string, file: string, above: number, expand: (text: string) => string) => string, maxDepth = 20): string {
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
  const bodyAt = Math.max(0, documentStart(files[root].toString('utf8').replace(/\r\n/g, '\n')));
  const expand = (rel: string, seen: string[], inBody: boolean): string => {
    const text = read(rel);
    if (!edit) return inputs(text, seen, inBody);
    const at = rel === root ? bodyAt : inBody ? 0 : text.length;
    const head = text.slice(0, at);
    const body = text.slice(at);
    return inputs(head, seen, false) + (body ? inputs(edit(body, rel, head.split('\n').length - 1, (t) => inputs(t, seen, true, false)), seen, true) : '');
  };
  const inputs = (text: string, seen: string[], inBody: boolean, edited = true): string => text.split('\n').map((line) => {
    const pct = /(^|[^\\])(\\\\)*%/.exec(line);
    const code = pct ? line.slice(0, pct.index + pct[0].length - 1) : line;
    const rest = line.slice(code.length);
    return code.replace(/\\(input|include)\s*\{([^{}]+)\}/g, (cmd: string, kind: string, name: string, at: number) => {
      const target = resolve(name);
      if (!target || seen.includes(target) || seen.length >= maxDepth) return cmd;
      const body = edited ? expand(target, [...seen, target], inBody) : inputs(read(target), [...seen, target], inBody, false);
      if (kind === 'input') {
        const last = !(code.slice(at + cmd.length) + rest).trim();
        if (last) return body.replace(/\n$/, '');
        return /(^|[^\\])(\\\\)*%[^\n]*$/.test(body) ? `${body}\n` : body;
      }
      return `\\clearpage\n${body}\n\\clearpage `;
    }) + rest;
  }).join('\n');
  return expand(root, [root], false);
}

/** Where the main document's body begins, or -1. */
const documentStart = (text: string) => text.search(/^[^%\n]*\\begin\s*\{document\}/m);

/** The @string definitions and entries of a .bib file, as written; one whose braces never close ends the list. */
function bibBlocks(source: string): Array<{ kind: 'string' | 'entry'; name: string; text: string }> {
  const out: Array<{ kind: 'string' | 'entry'; name: string; text: string }> = [];
  const re = /@([a-zA-Z]+)\s*([{(])\s*([^\s,={}()"]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    // @article(…) ends at the first ) outside braces
    const paren = m[2] === '(';
    let depth = paren ? 1 : 0;
    let i = source.indexOf(m[2], m.index) + (paren ? 1 : 0);
    for (; i < source.length; i++) {
      if (source[i] === '{') depth++;
      else if (paren ? source[i] === ')' && depth === 1 : source[i] === '}' && depth === 1) { depth = 0; break; }
      else if (source[i] === '}' && depth > (paren ? 1 : 0)) depth--;
    }
    if (depth > 0) break;
    re.lastIndex = i + 1;
    const type = m[1].toLowerCase();
    if (type === 'comment' || type === 'preamble' || !m[3]) continue;
    out.push({ kind: type === 'string' ? 'string' : 'entry', name: m[3].toLowerCase(), text: source.slice(m.index, i + 1) });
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

const NOCITE_ALL = /\\nocite\s*\{\s*\*\s*\}/g;

/** A place of which the source does not say what is printed, and the version it is in. */
export interface UnmarkedPlace { file: string; line: number; command: string; version: 'now' | 'earlier' }

interface Unprinted { file: string; line: number; text: string }

/**
 * Both versions' main document as latexdiff gets them, without what is not
 * printed (switchedoff.ts). `blocks` go back into its answer (withBlocks).
 */
export function comparable(current: Record<string, Buffer>, earlier: Record<string, Buffer>, root: string): { old: string; new: string; blocks: string[]; unmarked: UnmarkedPlace[]; unprinted: Unprinted[] } {
  type Block = Undecided & { file: string; key: string };
  const version = (files: Record<string, Buffer>, stands: (b: Block) => string) => {
    const plain = flatten(files, root);
    const at = Math.max(0, documentStart(plain));
    const packages = Object.keys(files).filter((f) => /\.(sty|cls)$/i.test(f)).map((f) => files[f].toString('latin1'));
    const switches = readSwitches(plain.slice(0, at), plain.slice(at), packages);
    const unprinted: Unprinted[] = [];
    const text = flatten(files, root, (part, file, above, expand) => withoutSwitchedOff(
      part,
      switches,
      // the same block in both versions is the same with the files it inputs
      (b) => stands({ ...b, file, line: b.line + above, key: expand(b.text).replace(/\s+/g, ' ').trim() }),
      (t, line) => unprinted.push({ file, line: line + above, text: t }),
    ));
    return { text, unprinted };
  };
  const place = (b: Block, v: UnmarkedPlace['version']): UnmarkedPlace => ({ file: b.file, line: b.line, command: b.command, version: v });

  const before: Block[] = [];
  version(earlier, (b) => { before.push(b); return ''; });
  const had = new Set(before.map((b) => b.key));
  const blocks: string[] = [];
  const numbers = new Map<string, number>();
  const unmarked: UnmarkedPlace[] = [];
  const now = version(current, (b) => {
    if (!had.has(b.key)) unmarked.push(place(b, 'now'));
    if (leftOut(b)) return b.text; // a placeholder would leave latexdiff an open brace
    let n = numbers.get(b.key);
    if (n === undefined) { n = blocks.push(b.text) - 1; numbers.set(b.key, n); }
    return placeholder(n);
  });
  const uncertain: Unprinted[] = [];
  const old = version(earlier, (b) => {
    const n = numbers.get(b.key);
    if (n !== undefined) return placeholder(n);
    unmarked.push(place(b, 'earlier'));
    uncertain.push({ file: b.file, line: b.line, text: b.text });
    return leftOut(b);
  });

  // \nocite{*} that is gone would list every entry of today's .bib as well
  if (!now.text.match(NOCITE_ALL)) old.text = old.text.replace(NOCITE_ALL, '');
  return {
    old: hideUrlPercents(withPlainUrls(old.text, now.text)),
    new: hideUrlPercents(now.text),
    blocks,
    unmarked,
    unprinted: [...old.unprinted, ...uncertain],
  };
}

const URL_COMMAND = /\\(?:url|nolinkurl)\s*\{([^{}\n]*)\}/g;
/**
 * The earlier version with the URLs the current one no longer has as plain
 * text: latexdiff takes \url{…} for a command, and leaves a deleted one out.
 */
export function withPlainUrls(earlier: string, current: string): string {
  const kept = new Set([...current.matchAll(URL_COMMAND)].map((m) => m[1]));
  const at = Math.max(0, documentStart(earlier));
  return earlier.slice(0, at) + earlier.slice(at).replace(URL_COMMAND, (all, url: string) => (kept.has(url) ? all
    : url.replace(/\\([%#&_~])|[\\%#&_$~^]/g, (c, escaped?: string) => {
      const ch = escaped ?? c;
      return ch === '\\' ? '\\textbackslash{}' : ch === '~' ? '\\textasciitilde{}' : ch === '^' ? '\\textasciicircum{}' : `\\${ch}`;
    })));
}

async function buildChanges(projectId: string, branch: string, since: string, opts: ChangesOptions, jobId: string, author: gitops.CommitAuthor | undefined, progress: (s: string) => void): Promise<Pick<ChangesJob, 'rel' | 'typesetError' | 'unmarked' | 'maybeNotes'>> {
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
    const flat = comparable(current, earlier, root);
    const references = codeOnly(flat.new, new Set()).match(NOCITE_ALL) ? {} : withEarlierReferences(current, earlier);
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
    // the % of a URL comes back last: until then it would read as a comment
    const markedText = withBlocks(fs.readFileSync(markedAbs, 'utf8'), flat.blocks);
    fs.writeFileSync(markedAbs, markedText.replaceAll(URL_PERCENT, '%'));
    const maybeNotes = printedAfterAll(markedText, flat.unprinted, flat.old).map(({ file, line }) => ({ file, line }));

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
    return { rel: path.posix.join(rootDir === '.' ? '' : rootDir, '.aldine-out', name), typesetError, unmarked: flat.unmarked, maybeNotes };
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
  /** done: places whose changes the PDF does not mark, because the source does not say what is printed there. */
  unmarked?: UnmarkedPlace[];
  /** done: text the earlier version did not print, of which words are marked as deleted. */
  maybeNotes?: Array<{ file: string; line: number }>;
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
    ...(j.state === 'done' && j.rel ? { url: url(j.rel), typesetError: j.typesetError ?? null, unmarked: j.unmarked ?? [], maybeNotes: j.maybeNotes ?? [] } : {}),
    ...(j.state === 'failed' ? { error: j.error } : {}),
  };
}

/** How many jobs, newest-job entries and kept files are remembered (tests). */
export function changesMemory(): { jobs: number; latest: number; liveFiles: number } {
  prune();
  return { jobs: jobs.size, latest: latest.size, liveFiles: liveFiles.size };
}
