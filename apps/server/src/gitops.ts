import type { SimpleGitOptions } from 'simple-git';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { config, projectsDir, worktreesDir } from './config.js';
import { repoDir, branchDir, git, listFiles, readMeta, removeTree, trackedThoughIgnored, BranchGoneError } from './store.js';
import { spawn } from 'node:child_process';
import { BRANCH_RE, hasOtherForms, isHiddenPath, nameKey, safeJoin } from './util.js';
import { noteStorageChanged } from './storage.js';
import { forgetBranchKeptDocs } from './keptDocs.js';
import { forgetBranchMoved } from './movedFiles.js';
import { assertGitSafe, gitHardeningArgs } from './gitguard.js';
import { stripAttestation } from './attestation.js';
import { replaceFileDurable } from './durable.js';
import { gitTransportConfig } from './remote-types.js';
import { PlainError } from './sync-errors.js';
import { SWAP_UNSUPPORTED, pendingDir, pendingFolder, writeProjectFile } from './projectwrite.js';
import { keepOutOfGit } from './outputdir.js';
import { settledOrShut, unlessShut } from './rewriting.js';
import type { Blob, Draft, FileChange, LeftPlace, RevertPlan } from './revertPlan.js';
import { NoTurnError, revertTurns } from './ratelimit.js';
import { planRevertInWorker, RevertLimitError } from './revertWorker.js';
export type { LeftPlace } from './revertPlan.js';

export interface BranchInfo { name: string; current?: boolean; head: string; message: string; date: string }

export async function listBranches(id: string): Promise<BranchInfo[]> {
  const g = git(repoDir(id));
  const raw = await g.raw(['for-each-ref', 'refs/heads', '--format=%(refname:short)%09%(objectname:short)%09%(committerdate:iso8601)%09%(contents:subject)']);
  return raw.trim().split('\n').filter(Boolean).map((line) => {
    const [name, head, date, ...msg] = line.split('\t');
    return { name, head, date, message: msg.join('\t') };
  });
}

/** The most recently committed branch and its commit time; null when the
 *  repository has no commit. Read-only, no lock. */
export async function newestBranchTip(id: string): Promise<{ branch: string; at: string } | null> {
  const raw = await git(repoDir(id)).raw(['for-each-ref', '--sort=-committerdate', '--count=1', '--format=%(committerdate:iso-strict)%09%(refname:short)', 'refs/heads']);
  const [date, branch] = raw.trim().split('\t');
  const t = Date.parse(date);
  return branch && !Number.isNaN(t) ? { branch, at: new Date(t).toISOString() } : null;
}

/** Per-repository write serialisation: every operation that changes an index,
 *  a ref or a worktree of project `id` runs inside this lock, in arrival
 *  order. NOT reentrant — an operation that already holds it calls the `…Held`
 *  variants below. A rejection reaches only that caller and never breaks the
 *  chain for the next one. Per process: two app nodes writing one repo are
 *  outside the supported topology (docs/SCALING.md). Keyed by project, not
 *  branch: worktrees share one `.git`, and `merge` spans two branches.
 *  Whoever waits is refused when the project becomes shut (rewriting.ts), but
 *  for one that is `patient`, with nobody waiting for its answer. */
const repoLocks = new Map<string, Promise<void>>();
export function withRepoLock<T>(id: string, fn: () => Promise<T>, patient = false): Promise<T> {
  const prev = repoLocks.get(id) ?? Promise.resolve();
  // Whatever ran under the lock may have grown or shrunk the repository.
  const run = (patient ? prev : unlessShut(id, prev)).then(() => { const dropped = dropStaleLocks(id); return dropped ? dropped.then(fn) : fn(); }).finally(() => noteStorageChanged(id));
  // A move that was cut off and cannot be taken back yet: whoever comes next would work on half files.
  const tail = Promise.allSettled([prev, run]).then(() => takingBack.get(id));
  repoLocks.set(id, tail);
  void tail.then(() => { if (repoLocks.get(id) === tail) repoLocks.delete(id); });
  return run;
}

/** For each project the end of a take-back that goes on after its operation failed. */
const takingBack = new Map<string, Promise<void>>();
export const takeBackOf = (id: string): Promise<void> | undefined => takingBack.get(id);
type CutOff = (id: string, branch: string, note: string, err: unknown, locks: Lock[]) => Promise<void>;
let cutOff: CutOff | null = null;
/** `fn` shuts the project and resolves, never rejects, once its files are whole. */
export function onCutOff(fn: CutOff): void { cutOff = fn; }

let startedAt = Date.now() - process.uptime() * 1000;
/** Tests make a lock count as one from before the start. */
export function _setStartedAt(ms: number): void { startedAt = ms; locksDropped.clear(); }
/** Projects whose locks were looked at since the start. */
const locksDropped = new Set<string>();

/** The git processes at work in a project's folders; null when this system does not say. */
async function gitAtWork(id: string): Promise<boolean | null> {
  const real = (p: string) => { try { return fs.realpathSync(p); } catch { return p; } };
  const roots = [real(repoDir(id)), real(path.join(worktreesDir, id))];
  const inside = (cwd: string) => roots.some((r) => cwd === r || cwd.startsWith(r + path.sep));
  if (process.platform === 'linux') {
    let pids: string[];
    try { pids = fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p)); } catch { return null; }
    let hidden = false;
    for (const pid of pids) {
      try {
        if (!/^git(-(?!lab)|$)/m.test(fs.readFileSync(`/proc/${pid}/comm`, 'utf8'))) continue; // not gitea, gitlab-runner
        if (inside(fs.readlinkSync(`/proc/${pid}/cwd`))) return true;
      } catch (err: any) { if (err.code === 'EACCES' || err.code === 'EPERM') hidden = true; }
    }
    return hidden ? null : false;
  }
  return new Promise((resolve) => execFile('lsof', ['-a', '-c', 'git', '-d', 'cwd', '-Fn'], { timeout: 10_000 }, (err, out) => {
    if (out.split('\n').some((l) => l.startsWith('n') && inside(l.slice(1)))) resolve(true);
    else resolve(err && err.code !== 1 ? null : false); // 1: it found none
  }));
}

/** Waits for a git that outlived the server it belonged to. False when one is still at work after `ms`. */
export async function gitSettled(id: string, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; await gitAtWork(id); await new Promise((r) => setTimeout(r, 200))) if (Date.now() >= end) return false;
  return true;
}

/**
 * A git process killed with the server leaves its lock files, and every later
 * save to history or pull fails on them. Only locks from before this server
 * started go, by ctime, which nobody can set back: a later one is a git at
 * work. An older one can be too (a git that outlived the server, a person's
 * `git commit` waiting for its message), so none goes while a git runs in the
 * project, and the next caller looks again.
 */
export function dropStaleLocks(id: string): Promise<void> | null {
  if (locksDropped.has(id)) return null;
  const stale = locksIn(id, 0, startedAt);
  if (!stale.length) { locksDropped.add(id); return null; } // whatever comes later is not from before the start
  return removeLocks(id, stale, 'left from before this server started').then((done) => { if (done) locksDropped.add(id); });
}

interface Lock { file: string; ctimeMs: number }
/** Git's lock files in the project that are from `since` or later and older than `until`. */
export function locksIn(id: string, since: number, until: number): Lock[] {
  const gitDir = path.join(repoDir(id), '.git');
  // The compiler can write here: a folder that is a link leads out of the project.
  const entries = (dir: string): fs.Dirent[] => { try { const abs = path.join(gitDir, dir); return fs.lstatSync(abs).isDirectory() ? fs.readdirSync(abs, { withFileTypes: true }) : []; } catch { return []; } };
  // Every ref has a lock of its own, and so have ORIG_HEAD (a merge) and the
  // ref a fetch writes.
  const locks = (dir: string, deep: boolean): string[] => entries(dir).flatMap((e) => {
    const rel = path.posix.join(dir, e.name);
    return e.isDirectory() ? (deep ? locks(rel, true) : []) : e.name.endsWith('.lock') ? [rel] : [];
  });
  const all = [...locks('.', false), ...locks('refs', true), ...entries('worktrees').flatMap((t) => locks(`worktrees/${t.name}`, false))];
  return all.flatMap((file) => {
    try { const { ctimeMs } = fs.lstatSync(path.join(gitDir, file)); return ctimeMs >= since && ctimeMs < until ? [{ file, ctimeMs }] : []; } catch { return []; }
  });
}
/** Removes those that are still the same, unless a git is at work or may be. */
export async function removeLocks(id: string, locks: Lock[], why: string): Promise<boolean> {
  if (!locks.length) return true;
  if (await gitAtWork(id) !== false) return false;
  for (const { file, ctimeMs } of locks) {
    const abs = path.join(repoDir(id), '.git', file);
    try {
      if (fs.lstatSync(abs).ctimeMs !== ctimeMs) continue;
      fs.rmSync(abs);
      console.warn(`[git] ${id}: removed ${file}, ${why}`);
    } catch { /* gone meanwhile */ }
  }
  return true;
}

/** Runs a git operation that rewrites files of a branch, with the repo lock
 *  held: pull.underDocs keeps what people type meanwhile. */
export type Around = <T>(run: () => Promise<T>) => Promise<T>;
const plain: Around = (run) => run();

/** Branch folders git is adding or removing right now. */
const folderWork = new Map<string, Promise<unknown>>();

/**
 * Runs `fn`, which adds or removes the folder of a branch, alone. The repo lock
 * cannot do this: ensureWorktree runs with it and without it. `fn` must neither
 * take that lock nor call ensureWorktree, or both wait for ever. The loop is
 * written out: awaiting a helper would let a second waiter in after the check.
 */
async function onFolder<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  for (let busy = folderWork.get(dir); busy; busy = folderWork.get(dir)) await busy.catch(() => {});
  const run = fn();
  folderWork.set(dir, run);
  try { return await run; } finally { folderWork.delete(dir); }
}

let branchDocsEnd: (id: string, name: string, files: string[]) => void = () => {};
/** collab.ts sits above this file: it drops the documents of `files`, and any
 *  open one, when a branch is deleted and again when one is made under a name. */
export function onBranchReplaced(cb: typeof branchDocsEnd): void { branchDocsEnd = cb; }
const filesIn = (id: string, name: string) => { try { return listFiles(id, name).filter((f) => f.type === 'file').map((f) => f.path); } catch { return []; } };

/** A deleted branch's folder until it is empty; no branch name starts with a dot. */
const GONE = '.gone-';
async function emptyGone(away: string): Promise<void> {
  try {
    // first: finishDeletes puts a folder back by it, and never a half-empty one
    await fs.promises.rm(path.join(away, '.git'), { force: true });
    await removeTree(away);
  } catch (err) { console.error(`[aldine] could not empty the folder of a deleted branch: ${(err as Error).message}`); }
}
/** Fills a branch's folder that git was killed in while it made it: the next
 *  save would commit what is missing as deleted. Git marks the folder until it
 *  is done and writes the index last, so nobody has used one without, and one
 *  with an index only lacks the removal of the mark. Marked, git would never
 *  give the name to a new branch again. */
async function finishAdd(id: string, dir: string): Promise<void> {
  const unfinished = (): 'files' | 'mark' | null => {
    try {
      const own = fs.readFileSync(path.join(dir, '.git'), 'utf8').replace('gitdir:', '').trim();
      if (fs.readFileSync(path.join(own, 'locked'), 'utf8').trim() !== 'initializing') return null;
      return fs.existsSync(path.join(own, 'index')) ? 'mark' : 'files';
    } catch { return null; }
  };
  if (!unfinished()) return;
  try {
    if (!(await gitSettled(id, 10_000)) || !unfinished()) return; // it finishes by itself
    await withRepoLock(id, async () => {
      if (unfinished() === 'files') await git(dir).raw(['reset', '--hard', 'HEAD']);
      await git(repoDir(id)).raw(['worktree', 'unlock', dir]);
    });
  } catch (err) { console.error(`[git] ${id}: could not finish the folder of a branch: ${(err as Error).message}`); }
}
/** For the start, before anything opens a branch: a delete the server was
 *  killed in is undone while its branch is still there, with all that was not
 *  committed, and finished otherwise. */
export async function finishDeletes(): Promise<void> {
  for (const id of await fs.promises.readdir(worktreesDir).catch(() => [])) {
    const parent = path.join(worktreesDir, id);
    for (const e of await fs.promises.readdir(parent).catch(() => [])) {
      if (!e.startsWith(GONE)) { await finishAdd(id, path.join(parent, e)); continue; }
      const away = path.join(parent, e);
      let name = '';
      try {
        const own = fs.readFileSync(path.join(away, '.git'), 'utf8').replace('gitdir:', '').trim();
        name = fs.readFileSync(path.join(own, 'HEAD'), 'utf8').replace('ref: refs/heads/', '').trim();
      } catch { /* the delete had got further than the branch */ }
      try {
        if (name && await isBranch(id, name) && !fs.existsSync(branchDir(id, name))) fs.renameSync(away, branchDir(id, name));
        else void emptyGone(away);
      } catch (err) { console.error(`[aldine] ${id}: left ${e} as it is: ${(err as Error).message}`); }
    }
  }
}

/** Create branch from a base and materialize its worktree. */
export async function createBranch(id: string, name: string, from = 'main'): Promise<void> {
  if (!BRANCH_RE.test(name) || name.includes('..')) throw new Error('bad branch name');
  if (!BRANCH_RE.test(from) || from.includes('..')) throw new Error('bad base branch name');
  if (name === 'main') throw new Error('main already exists');
  return withRepoLock(id, async () => {
    const g = git(repoDir(id));
    // a base is a branch, never a commit: an old commit would bring back marks reopened since (docs/PRESUBMISSION.md)
    if (!(await isBranch(id, from))) throw new Error(`No branch named ${from}`);
    const dir = branchDir(id, name);
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    await onFolder(dir, async () => {
      await g.raw(['worktree', 'add', '-f', '-b', name, dir, `refs/heads/${from}`]);
      branchDocsEnd(id, name, filesIn(id, name));
    });
  });
}

/** Whether `name` is a local branch (refs/heads/<name>), not a tag, a remote ref or a commit.
 *  Throws when git cannot tell: callers take false as "deleted", or even as "pushed". */
export async function isBranch(id: string, name: string): Promise<boolean> {
  if (!BRANCH_RE.test(name) || name.includes('..')) return false;
  return gitPlumb(repoDir(id), ['show-ref', '--verify', '--quiet', `refs/heads/${name}`]).then(() => true, (err) => {
    if ((err as { exitCode?: unknown }).exitCode === 1) return false;
    throw err;
  });
}

/** What to throw when git refused to use the branch: that it is gone only if git says so. */
const branchFailure = (id: string, name: string, err: unknown): Promise<unknown> =>
  isBranch(id, name).then((there) => (there ? err : new BranchGoneError(name)), () => err);

/**
 * Checkpoints on `name` that main does not have, newest first message
 * included: what a delete would throw away. Deleting is `branch -D`, and
 * nothing in the app can bring a commit back after it.
 */
export async function unmergedCommits(id: string, name: string): Promise<{ count: number; newest: string | null }> {
  if (!BRANCH_RE.test(name) || name.includes('..')) throw new Error('bad branch name');
  const g = git(repoDir(id));
  if (!(await isBranch(id, name))) throw new BranchGoneError(name);
  const count = Number((await g.raw(['rev-list', '--count', `main..${name}`])).trim()) || 0;
  if (!count) return { count: 0, newest: null };
  const newest = (await g.raw(['log', '-1', '--format=%s', name])).trim() || null;
  return { count, newest };
}

export async function deleteBranch(id: string, name: string): Promise<void> {
  return withRepoLock(id, () => deleteBranchHeld(id, name));
}

/** deleteBranch for callers inside withRepoLock. */
export async function deleteBranchHeld(id: string, name: string): Promise<void> {
  if (name === 'main') throw new Error('cannot delete main');
  const g = git(repoDir(id));
  const dir = branchDir(id, name);
  const files = filesIn(id, name);
  const away = path.join(path.dirname(dir), `${GONE}${crypto.randomUUID()}`);
  let there = false;
  // Whoever opens the branch meanwhile waits, and is then told that it is gone.
  // The folder leaves its place in one step and is emptied where nothing serves
  // or saves it. Until the branch is gone git keeps its record of the folder,
  // so that it can go back: `branch -D` would want that record removed first.
  await onFolder(dir, async () => {
    there = await isBranch(id, name);
    let moved = true;
    try { fs.renameSync(dir, away); } catch (err) { if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err; moved = false; }
    try { await g.raw(['update-ref', '-d', `refs/heads/${name}`]); }
    catch (err) { if (moved) fs.renameSync(away, dir); throw err; }
    await g.raw(['worktree', 'remove', '--force', dir]).catch(() => {}); // the record; `add -f` replaces one that stays
    await gitPlumb(repoDir(id), ['config', '--local', '--remove-section', `branch.${name}`]).catch(() => {}); // set by hand if at all; `branch -D` would remove it
    branchDocsEnd(id, name, files);
  });
  await emptyGone(away);
  // A deleted branch must not keep a stale attribution: nothing can commit
  // under it, and a later branch of the same name would inherit it.
  pendingAttributed.delete(attributionKey(id, name));
  forgetBranchKeptDocs(id, name);
  forgetBranchMoved(id, name);
  if (!there) throw new BranchGoneError(name);
}

/** Ensure a worktree exists for an already-existing branch (e.g. after container restart). */
export async function ensureWorktree(id: string, name: string): Promise<string> {
  const dir = branchDir(id, name);
  if (name === 'main') return dir;
  for (let busy = folderWork.get(dir); busy; busy = folderWork.get(dir)) await busy.catch(() => {});
  if (fs.existsSync(dir)) return dir;
  await onFolder(dir, async () => {
    if (fs.existsSync(dir)) return; // another request was first
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    // -f, here and wherever a branch gets its folder: a delete cut short can leave a record of it
    try { await git(repoDir(id)).raw(['worktree', 'add', '-f', dir, name]); }
    catch (err) { throw await branchFailure(id, name, err); }
    noteStorageChanged(id);
  });
  return dir;
}

/**
 * Compile output must never enter git history (or get pushed to GitHub). New
 * projects get `.aldine-out/` in their generated .gitignore; this covers ones
 * that brought their own, pre-existing and GitHub-cloned repos via the shared
 * .git/info/exclude (worktrees read the common dir's exclude file, so one
 * write covers all branches).
 * A project's .gitignore outranks this file: see keepOutputOut.
 */
function ensureOutputExcluded(id: string): void {
  try {
    const info = path.join(repoDir(id), '.git', 'info');
    const file = path.join(info, 'exclude');
    let cur = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    // '.papyr-out/' is the pre-rename output dir — keep excluding it so
    // projects created before the Aldine rename never re-track old output.
    // '.nfs*': an NFS client keeps a replaced file under such a name for as
    // long as another process, a typeset for example, has it open.
    const missing = ['.aldine-out/', '.papyr-out/', '.nfs*'].filter((d) => !cur.split('\n').includes(d));
    if (missing.length) {
      fs.mkdirSync(info, { recursive: true });
      cur += (cur && !cur.endsWith('\n') ? '\n' : '') + missing.join('\n') + '\n';
      fs.writeFileSync(file, cur);
    }
  } catch { /* best-effort; commit path must not fail on this */ }
}

/** Typeset output anywhere in the project: beside each folder's main document. */
const OUTPUT_PATHSPECS = [':(glob)**/.aldine-out/**', ':(glob)**/.papyr-out/**'];
/** Output a save takes out of git where it is tracked: every typeset would
 *  change it. Nothing writes .papyr-out (the pre-rename name) any more, so one
 *  that a repository tracks stays as its people committed it. */
const UNTRACKED_OUTPUT = OUTPUT_PATHSPECS.slice(0, 1);

/**
 * ensureOutputExcluded, plus a .gitignore inside each output directory that a
 * rule of the project's (`!*`, `!*.zip`) lets back in. The compiler and the
 * exports write one too, but an older compiler image does not, and the
 * directory may be older than either. To be called before anything is staged.
 */
async function keepOutputOut(id: string, dir: string): Promise<void> {
  ensureOutputExcluded(id);
  const seen = await git(dir).raw(['ls-files', '--others', '--exclude-standard', '-z', '--', ...OUTPUT_PATHSPECS]).catch(() => '');
  const outDirs = new Set(seen.split('\0').map((f) => /^(?:.*?\/)?\.(?:aldine|papyr)-out(?=\/)/.exec(f)?.[0]).filter((d) => d !== undefined));
  for (const d of outDirs) keepOutOfGit(path.join(dir, d));
}

/** Attributed (agent) work awaiting the debounced auto-commit of a branch:
 *  the touched paths, each under the intent it was scheduled with. Lives
 *  next to the commit primitives because a whole-tree commit must consume it
 *  — after commitAll the tree is clean, so a surviving entry would attribute
 *  whatever a human types into those files NEXT to the agent
 *  (HistoryPanel/session review key on the author string, and "Revert these
 *  changes" would undo the human's work). Intents are per path, not per
 *  window: one message for the window would title an earlier edit_file's
 *  checkpoint with a later write's intent, and a reviewer reading History
 *  could not trust the titles. */
export interface PendingAttributedCommit { projectId: string; branch: string; author: string; paths: Map<string, string> }
const pendingAttributed = new Map<string, PendingAttributedCommit>();
const attributionKey = (id: string, branch: string) => `${id}::${branch}`;

export function registerAttributedPaths(id: string, branch: string, message: string, author: string, paths: string[]): void {
  const key = attributionKey(id, branch);
  const cur = pendingAttributed.get(key) || { projectId: id, branch, author, paths: new Map<string, string>() };
  cur.author = author;
  for (const p of paths) cur.paths.set(p, message); // a re-edit of a pending path carries the newer intent
  pendingAttributed.set(key, cur);
}

/** A signed-in person whose writes are on disk and not yet committed. */
export interface Writer { id: string; name: string; email?: string }
interface WriterMark { writer: Writer; seq: number }
/** project::branch -> path -> account id -> the person and when they first
 *  wrote it. Filled when a write reaches the disk (collab.writeDocToDisk for
 *  typing, the runner for its files), never per keystroke, so a commit that
 *  takes it names exactly the people whose bytes it holds. Per process:
 *  relayed typing (docs/SCALING.md) and a crash lose the names, not the text. */
const writers = new Map<string, Map<string, Map<string, WriterMark>>>();
let writerSeq = 0;

export function noteWriters(id: string, branch: string, paths: string[], writer: Writer): void {
  const name = commitSafeName(writer.name);
  if (!name || !paths.length) return;
  const key = attributionKey(id, branch);
  let byPath = writers.get(key);
  if (!byPath) { byPath = new Map(); writers.set(key, byPath); }
  for (const p of paths) {
    let byId = byPath.get(p);
    if (!byId) { byId = new Map(); byPath.set(p, byId); }
    const had = byId.get(writer.id);
    byId.set(writer.id, { writer: { ...writer, name }, seq: had ? had.seq : ++writerSeq });
  }
}

type TakenWriters = Array<{ path: string; mark: WriterMark }>;

/** Remove and return the writers of `paths` (null: every path). Callers hold
 *  the repo lock and put them back with restoreWriters when the commit fails. */
function takeWriters(id: string, branch: string, paths: string[] | null): TakenWriters {
  const key = attributionKey(id, branch);
  const byPath = writers.get(key);
  if (!byPath) return [];
  const out: TakenWriters = [];
  for (const p of paths ?? [...byPath.keys()]) {
    for (const mark of byPath.get(p)?.values() ?? []) out.push({ path: p, mark });
    byPath.delete(p);
  }
  if (!byPath.size) writers.delete(key);
  return out;
}

function restoreWriters(id: string, branch: string, taken: TakenWriters): void {
  const key = attributionKey(id, branch);
  let byPath = writers.get(key);
  if (!byPath) { byPath = new Map(); writers.set(key, byPath); }
  for (const { path: p, mark } of taken) {
    let byId = byPath.get(p);
    if (!byId) { byId = new Map(); byPath.set(p, byId); }
    const cur = byId.get(mark.writer.id);
    if (!cur || cur.seq > mark.seq) byId.set(mark.writer.id, mark);
  }
}

/** Test hook: who is waiting to be named on a branch, in first-write order. */
export function pendingWriters(id: string, branch: string): string[] {
  const marks = [...(writers.get(attributionKey(id, branch))?.values() ?? [])].flatMap((m) => [...m.values()]);
  return [...new Map(marks.sort((a, b) => a.seq - b.seq).map((m) => [m.writer.id, m.writer.name])).values()];
}

/** A name git can carry as an author or in a trailer: angle brackets would
 *  end the name early, and the names everything here reads as "nobody" and
 *  "the assistant" must not be claimed by a person's save: an account called
 *  Claude signs as "Claude (person)". */
export function commitSafeName(name: string): string {
  const clean = name.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  return isAgentAuthor(clean) || clean === 'Aldine' ? `${clean} (person)` : clean;
}

/** The commit that holds the writers' bytes: with no author of its own, the
 *  first to write signs it; everyone else is a Co-authored-by line. One save
 *  can name several people and cannot say whose line is whose. */
function signedBy(message: string, author: CommitAuthor | undefined, taken: TakenWriters): { message: string; author: CommitAuthor | undefined } {
  const people = [...new Map(taken.sort((a, b) => a.mark.seq - b.mark.seq).map((t) => [t.mark.writer.id, t.mark.writer])).values()];
  if (!people.length || isAgentAuthor(authorName(author))) return { message, author };
  const ident = (w: Writer) => `${w.name} <${w.email || authorEmail(w.name)}>`;
  let by = author;
  if (!authorName(by)) by = people[0].email ? { name: people[0].name, email: people[0].email } : people[0].name;
  const me = authorIdent(by!);
  const others = [...new Set(people.map(ident))].filter((a) => a !== `${me.name} <${me.email}>`);
  return { message: others.length ? `${message}\n\n${others.map((a) => `Co-authored-by: ${a}`).join('\n')}` : message, author: by };
}

/** Branches with agent work registered but not yet committed. The shutdown
 *  flush must cover these as well as the open docs: an agent writing with no
 *  browser tab open has no doc, and the ledger dies with the process — the
 *  next autosave after a restart would sweep its delta anonymously. */
export function pendingAttributionKeys(): Array<{ projectId: string; branch: string }> {
  return [...pendingAttributed.values()].map((e) => ({ projectId: e.projectId, branch: e.branch }));
}

/** Remove and return the pending attribution for a branch (the debounce fire).
 *  Call only while holding the repo lock: taken outside it, an agent write
 *  that registers between the take and the commit is swept anonymously. */
export function takeAttributedPaths(id: string, branch: string): PendingAttributedCommit | undefined {
  const key = attributionKey(id, branch);
  const cur = pendingAttributed.get(key);
  pendingAttributed.delete(key);
  return cur;
}

/** Paths grouped by intent, in first-scheduled order — one commit per group. */
function byIntent(paths: Map<string, string>): Array<{ message: string; paths: string[] }> {
  const groups = new Map<string, string[]>();
  for (const [p, message] of paths) {
    const g = groups.get(message);
    if (g) g.push(p); else groups.set(message, [p]);
  }
  return [...groups].map(([message, ps]) => ({ message, paths: ps }));
}

/** Whether the account `name` signs as `written`: commitSafeName, and git drops brackets and line
 *  breaks, and at both ends spaces and marks ("Ada Jr." is "Ada Jr"). */
export function sameGitName(name: string, written: string): boolean {
  const clean = (s: string) => s.replace(/[<>\n]/g, '').replace(/^[\x00-\x20.,:;"\\']+|[\x00-\x20.,:;"\\']+$/g, '');
  const mine = clean(commitSafeName(name));
  return !!mine && mine === clean(written);
}

/** How Claude Code signs as a co-author, whatever name of a model it gives. */
export const CLAUDE_CODE_ADDRESS = 'noreply@anthropic.com';
export const authorEmail = (author: string) => `${author.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@aldine.local`;

/** Who a commit is by: a display name, or a name with the account's own
 *  commit email (auth.cleanCommitEmail vetted it). History, session review
 *  and the agent checks compare the name only. */
export type CommitAuthor = string | { name: string; email?: string };
export const authorName = (a: CommitAuthor | undefined): string | undefined => (typeof a === 'string' ? a : a?.name);
function authorIdent(a: CommitAuthor): { name: string; email: string } {
  const name = authorName(a)!;
  return { name, email: (typeof a === 'object' && a.email) || authorEmail(name) };
}
/** The author for a git command that takes none as an option. */
function authorEnv(a: CommitAuthor | undefined): Record<string, string> {
  if (!a || !authorName(a)) return {};
  const { name, email } = authorIdent(a);
  return { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email };
}
function authorArg(a: CommitAuthor | undefined): string[] {
  if (!a || !authorName(a)) return [];
  const { name, email } = authorIdent(a);
  return [`--author=${name} <${email}>`];
}

/**
 * `git commit` as one argv with `--` before the pathspec and the author
 * before it: simple-git's commit(message, files, opts) appends options after
 * the files, so a path named `--amend` or `-a` would be read as an option
 * (rewriting the previous commit, or folding every tracked edit in). The
 * boundaries refuse such names too; this holds even if one of them does not.
 * `--` ends option parsing only: the path is still a pathspec, and `*`, `?`,
 * `[` and a leading `:` are legal in a file name — `*.tex` would stage every
 * dirty .tex file into the attributed commit, an all-negative `:!x` the whole
 * tree, `:(icase)MAIN.TEX` main.tex instead of itself. --literal-pathspecs
 * (here and on the add in commitPathsHeld) keeps the name a name; directory
 * prefixes still match. Argv, not GIT_LITERAL_PATHSPECS in the child env:
 * simple-git refuses a supplied env that carries the operator's GIT_EDITOR.
 */
async function commitArgv(g: ReturnType<typeof git>, message: string, author: CommitAuthor | undefined, paths?: string[]): Promise<string> {
  const args = ['--literal-pathspecs', 'commit', '-m', stripAttestation(message), ...authorArg(author)];
  if (paths?.length) args.push('--', ...paths);
  await g.raw(args);
  return (await g.revparse(['HEAD'])).trim();
}

/** Takes the repo lock; callers already inside withRepoLock use the Held variant. */
export function commitAll(id: string, branch: string, message: string, author?: CommitAuthor): Promise<{ committed: boolean; hash?: string }> {
  return withRepoLock(id, () => commitAllHeld(id, branch, message, author));
}

export async function commitAllHeld(id: string, branch: string, message: string, author?: CommitAuthor): Promise<{ committed: boolean; hash?: string }> {
  const dir = await ensureWorktree(id, branch);
  const g = git(dir);
  // Self-heal projects that committed compile output before it was excluded.
  await g.raw(['rm', '-r', '--cached', '--ignore-unmatch', '--quiet', '--', ...UNTRACKED_OUTPUT]).catch(() => {});
  await keepOutputOut(id, dir); // after it: output still tracked is not seen as let in
  const typed = takeWriters(id, branch, null);
  try {
    await g.add(['-A']);
    const status = await g.status();
    // Consumed only once the tree is known clean (or committed below): a failed
    // add/status must leave the attribution for the debounce to retry.
    if (status.staged.length === 0 && status.files.length === 0) {
      pendingAttributed.delete(attributionKey(id, branch));
      return { committed: false };
    }
    // A name noted for a path that is not in the commit (ignored by git, or
    // put back as it was) would sign somebody else's edit.
    // NFC: git on macOS may list a decomposed name composed.
    const held = new Set(status.files.flatMap((f) => (f.from ? [f.path, f.from] : [f.path])).map((p) => p.normalize('NFC')));
    const signed = signedBy(message, author, typed.filter((t) => held.has(t.path.normalize('NFC'))));
    const hash = await commitArgv(g, signed.message, signed.author);
    pendingAttributed.delete(attributionKey(id, branch));
    return { committed: true, hash };
  } catch (err) {
    restoreWriters(id, branch, typed);
    throw err;
  }
}

/**
 * Commit ONLY the given paths (already-written files or their deletions).
 * Used by the debounced auto-commit to keep agent-attributed work out of the
 * anonymous autosave sweep and vice versa — a whole-tree commit here would
 * attribute a human collaborator's concurrent edits to the agent.
 * Paths that are neither changed nor untracked are dropped before the add:
 * a single `git add` with one unmatched pathspec (an agent-created file a
 * human deleted before the debounce fired) stages NOTHING, which would push
 * every other agent path in the window into the anonymous sweep.
 */
export async function commitPathsHeld(id: string, branch: string, paths: string[], message: string, author?: CommitAuthor): Promise<{ committed: boolean; hash?: string; files: string[] }> {
  if (!paths.length) return { committed: false, files: [] };
  const dir = await ensureWorktree(id, branch);
  const g = git(dir);
  await keepOutputOut(id, dir);
  const changed = new Set((await g.status()).files.flatMap((f) => (f.from ? [f.path, f.from] : [f.path])).map(nameKey));
  const present = paths.filter((p) => changed.has(nameKey(p)));
  if (!present.length) return { committed: false, files: [] };
  await g.raw(['--literal-pathspecs', 'add', '--', ...present]);
  const status = await g.status();
  const staged = new Set(status.staged.map(nameKey));
  if (!present.some((p) => staged.has(nameKey(p)))) return { committed: false, files: [] };
  // Committing the explicit pathspec (not the whole index) keeps anything else
  // that happens to be staged out of the attributed commit.
  const hash = await commitArgv(g, message, author, present);
  // `present`, not `paths`: a requested path git saw no change in was never
  // staged, so a caller reporting what landed must not name it.
  return { committed: true, hash, files: present };
}

/** Takes the repo lock; callers already inside withRepoLock use the Held variant. */
export function commitPaths(id: string, branch: string, paths: string[], message: string, author?: CommitAuthor): Promise<{ committed: boolean; hash?: string; files: string[] }> {
  return withRepoLock(id, () => commitPathsHeld(id, branch, paths, message, author));
}

/** The people's own edits to `paths` as an autosave, named after whoever wrote them. */
async function commitTypedPathsHeld(id: string, branch: string, paths: string[]): Promise<void> {
  const taken = takeWriters(id, branch, paths);
  const signed = signedBy('aldine: autosave', undefined, taken);
  try { await commitPathsHeld(id, branch, paths, signed.message, signed.author); }
  catch (err) { restoreWriters(id, branch, taken); throw err; }
}

/** Commit the removal of `rel` — a file, or a folder with everything git
 *  tracked inside it — and nothing else that is dirty on the branch. */
export async function commitRemovalHeld(id: string, branch: string, rel: string, message: string, author?: CommitAuthor): Promise<{ committed: boolean; hash?: string; files: string[] }> {
  const dir = await ensureWorktree(id, branch);
  const at = nameKey(rel);
  const gone = (await git(dir).status()).deleted.filter((p) => nameKey(p) === at || nameKey(p).startsWith(`${at}/`));
  return commitPathsHeld(id, branch, gone, message, author);
}

const nul = (out: string) => out.split('\0').filter(Boolean);

/** Paths git holds at or below `rel`, those keepTrackedHeld registered included. */
export async function trackedPaths(id: string, branch: string, rel: string): Promise<string[]> {
  const dir = await ensureWorktree(id, branch);
  return nul(await git(dir).raw(['--literal-pathspecs', 'ls-files', '--cached', '-z', '--', rel]));
}

/** Files at or below `rel` that a .gitignore keeps git from ever picking up. Tracked files are none of them. */
export async function ignoredPaths(id: string, branch: string, rel: string): Promise<string[]> {
  const dir = await ensureWorktree(id, branch);
  return nul(await git(dir).raw(['--literal-pathspecs', 'ls-files', '--others', '--ignored', '--exclude-standard', '-z', '--', rel])).filter((p) => !isHiddenPath(p));
}

/**
 * Keep git tracking files that moved to `paths`, as `git mv` does: a sweep
 * (`add -A`) passes over a path a .gitignore names unless the index knows it.
 * Registered without content (--intent-to-add), so nothing is staged and the
 * move is committed with whatever commit comes next. Callers hold the repo lock.
 */
export async function keepTrackedHeld(id: string, branch: string, paths: string[]): Promise<void> {
  const dir = await ensureWorktree(id, branch);
  for (let i = 0; i < paths.length; i += 500) await git(dir).raw(['--literal-pathspecs', 'add', '--intent-to-add', '--force', '--', ...paths.slice(i, i + 500)]);
}

/** Whether git ignores `rel` on the branch: its deletion can never be committed, so never reverted. */
export async function isIgnored(id: string, branch: string, rel: string): Promise<boolean> {
  const dir = await ensureWorktree(id, branch);
  return (await git(dir).checkIgnore([rel])).length > 0;
}

/** One git invocation with stdin and extra env — the plumbing below needs
 *  both, which simple-git's raw() does not offer. */
function gitPlumb(dir: string, args: string[], opts: { input?: string | Buffer; env?: Record<string, string> } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    try { assertGitSafe(dir); } catch (err) { reject(err); return; }
    const child = execFile('git', [...gitHardeningArgs(), ...args], { cwd: dir, env: { ...process.env, ...opts.env }, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      // `exitCode` is a string (ENOENT) or null when git did not run to its end
      if (err) reject(Object.assign(new Error(`git ${args[0]} failed: ${String(stderr || err.message).trim()}`), { exitCode: err.code }));
      else resolve(stdout);
    });
    // git may exit before it has read its input (most of the plumbing here
    // reads none). The write then fails with EPIPE on the pipe itself, and an
    // 'error' event with no listener takes the whole process down. The exit
    // status above already reports whether the command worked.
    child.stdin?.on('error', () => {});
    child.stdin?.end(opts.input ?? '');
  });
}

/** What a git command prints, up to `max` bytes: then it is stopped and `cut` says so. */
export function gitHead(dir: string, args: string[], max: number): Promise<{ out: string; cut: boolean }> {
  return new Promise((resolve, reject) => {
    try { assertGitSafe(dir); } catch (err) { reject(err); return; }
    const child = spawn('git', [...gitHardeningArgs(), ...args], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
    const parts: Buffer[] = [];
    let size = 0;
    let cut = false;
    let problem = '';
    child.stdout.on('data', (b: Buffer) => {
      if (cut) return;
      parts.push(b);
      size += b.length;
      if (size > max) { cut = true; child.kill(); }
    });
    child.stderr.on('data', (b: Buffer) => { if (problem.length < 2000) problem += b; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (!cut && code !== 0) reject(new Error(`git ${args[0]} failed: ${problem.trim()}`));
      else resolve({ out: Buffer.concat(parts).subarray(0, max).toString('utf8'), cut });
    });
  });
}

/** `content` as a Buffer keeps bytes that are not UTF-8 (a Latin-1 .tex, an image) exact. */
export interface FileSnapshot { path: string; content: string | Buffer }

/**
 * Commit exactly `content` for each path — the bytes the caller holds, not
 * whatever the working tree holds by the time git reads it. Built with
 * plumbing (hash-object, a private index, write-tree, commit-tree) so a
 * store of a collaborator's keystrokes, a REST write or a flush landing
 * during the commit can never enter it: `git commit -- path` always reads
 * the working tree, and that window is where a person's typing used to end
 * up under Claude's name. Paths whose blob equals HEAD's are dropped; with
 * none left nothing is committed. The working tree is not touched — later
 * typing simply shows as the uncommitted change it is — and the real index
 * is pointed at the committed blobs so status does not read them as staged
 * reversals. An unborn branch (no HEAD) falls back to a working-tree commit.
 */
/** `attest` adds a trailer bound to the commit's own tree and parent (attestation.ts); every other message has such trailers stripped. */
export interface CommitOptions { attest?: (tree: string, parent: string) => string }

export async function commitSnapshotHeld(id: string, branch: string, files: FileSnapshot[], message: string, author?: CommitAuthor, opts: CommitOptions = {}): Promise<{ committed: boolean; hash?: string; files: string[] }> {
  if (!files.length) return { committed: false, files: [] };
  const dir = await ensureWorktree(id, branch);
  const head = await gitPlumb(dir, ['rev-parse', '--verify', '--quiet', 'HEAD']).then((h) => h.trim(), () => '');
  if (!head) {
    for (const f of files) { const abs = path.join(dir, f.path); fs.mkdirSync(path.dirname(abs), { recursive: true }); writeProjectFile(abs, f.content); }
    return commitPathsHeld(id, branch, files.map((f) => f.path), message, author);
  }
  // Mode and blob per path as HEAD has them: the mode is kept (a 100755 must
  // not silently become 100644), the blob decides whether anything changed.
  const inHead = new Map<string, { mode: string; blob: string }>();
  const listed = await gitPlumb(dir, ['--literal-pathspecs', 'ls-tree', '-z', head, '--', ...files.map((f) => f.path)]);
  for (const rec of listed.split('\0')) {
    const m = /^(\d{6}) blob ([0-9a-f]{40})\t(.*)$/s.exec(rec);
    if (m) inHead.set(nameKey(m[3]), { mode: m[1], blob: m[2] });
  }
  const staged: Array<{ path: string; mode: string; blob: string }> = [];
  for (const f of files) {
    const blob = (await gitPlumb(dir, ['hash-object', '-w', '--stdin', '--path', f.path], { input: f.content })).trim();
    const prev = inHead.get(nameKey(f.path));
    if (prev?.blob === blob) continue;
    staged.push({ path: f.path, mode: prev?.mode ?? '100644', blob });
  }
  if (!staged.length) return { committed: false, files: [] };
  const index = path.join(os.tmpdir(), `aldine-index-${crypto.randomBytes(8).toString('hex')}`);
  const env = { GIT_INDEX_FILE: index };
  try {
    await gitPlumb(dir, ['read-tree', head], { env });
    for (const s of staged) await gitPlumb(dir, ['update-index', '--add', '--cacheinfo', `${s.mode},${s.blob},${s.path}`], { env });
    const tree = (await gitPlumb(dir, ['write-tree'], { env })).trim();
    const body = stripAttestation(message) + (opts.attest ? `\n\n${opts.attest(tree, head)}` : '');
    const hash = (await gitPlumb(dir, ['commit-tree', tree, '-p', head, '-m', body], { env: authorEnv(author) })).trim();
    // The worktree's HEAD is the branch ref; the old value guards against a
    // ref that moved underneath (impossible under the repo lock, fatal if not).
    await gitPlumb(dir, ['update-ref', 'HEAD', hash, head]);
    for (const s of staged) await gitPlumb(dir, ['update-index', '--add', '--cacheinfo', `${s.mode},${s.blob},${s.path}`]);
    return { committed: true, hash, files: staged.map((s) => s.path) };
  } finally {
    fs.rmSync(index, { force: true });
  }
}

/**
 * The commit pair a server-side write makes, from the snapshots the caller
 * held while it applied the edit: first whatever a person had in those files
 * that HEAD does not (typing that landed after the working-tree checkpoint,
 * an out-of-band write), as an anonymous autosave; then the result under
 * `author` and `message`. By construction the named commit's diff is the
 * write's delta and nothing else, whatever lands on disk meanwhile. `before`
 * null = the file did not exist. Callers hold the repo lock.
 */
export async function commitWriteHeld(id: string, branch: string, files: Array<{ path: string; before: string | Buffer | null; after: string }>, message: string, author?: CommitAuthor, opts: CommitOptions = {}): Promise<{ committed: boolean; hash?: string; files: string[] }> {
  const typed = files.filter((f) => f.before !== null).map((f) => ({ path: f.path, content: f.before as string | Buffer }));
  if (typed.length) {
    const taken = takeWriters(id, branch, typed.map((f) => f.path));
    const signed = signedBy('aldine: autosave', undefined, taken);
    await commitSnapshotHeld(id, branch, typed, signed.message, signed.author).catch((err) => { restoreWriters(id, branch, taken); throw err; });
  }
  return commitSnapshotHeld(id, branch, files.map((f) => ({ path: f.path, content: f.after })), message, author, opts);
}

/** commitWriteHeld under Claude: the commit pair every agent write makes. */
export function commitAgentWriteHeld(id: string, branch: string, files: Array<{ path: string; before: string | Buffer | null; after: string }>, message: string): Promise<{ committed: boolean; hash?: string; files: string[] }> {
  return commitWriteHeld(id, branch, files, message, AGENT_COMMIT_AUTHOR);
}

/**
 * Commit the current on-disk state of `paths` BEFORE an agent overwrites
 * them, so the attributed commit that follows carries exactly the agent's
 * delta. Without this the human's uncommitted edits to the same file — up to
 * a whole session's worth, since continuous typing keeps resetting the
 * autosave debounce — would land under author Claude. A path already pending
 * under an agent attribution checkpoints under THAT attribution (an
 * anonymous checkpoint would bury the agent's earlier edit in an autosave);
 * the rest checkpoint as an anonymous autosave. Callers flush open docs
 * first so unflushed keystrokes are part of the checkpoint.
 */
export async function checkpointPathsHeld(id: string, branch: string, paths: string[]): Promise<void> {
  const key = attributionKey(id, branch);
  const pending = pendingAttributed.get(key);
  const attributed = pending ? paths.filter((p) => pending.paths.has(p)) : [];
  const anonymous = pending ? paths.filter((p) => !pending.paths.has(p)) : paths;
  if (pending && attributed.length) {
    // Under the intent each path was scheduled with, never the incoming write's.
    for (const g of byIntent(new Map(attributed.map((p) => [p, pending.paths.get(p)!])))) {
      await commitPathsHeld(id, branch, g.paths, g.message, pending.author);
    }
    for (const p of attributed) pending.paths.delete(p);
    if (!pending.paths.size) pendingAttributed.delete(key);
  }
  if (anonymous.length) await commitTypedPathsHeld(id, branch, anonymous);
}

/** Takes the repo lock; callers already inside withRepoLock use the Held variant. */
export function checkpointPaths(id: string, branch: string, paths: string[]): Promise<void> {
  return withRepoLock(id, () => checkpointPathsHeld(id, branch, paths));
}

/** Title an attributed group retries under after its commit failed: the
 *  original subject is the one input the ledger cannot vouch for, and a
 *  subject that fails git twice would block the branch's sweep for good. */
const RETRY_INTENT = 'aldine: agent edit';

/** The debounced auto-commit, and the shape of every whole-tree commit a
 *  person triggers (checkpoint, revert, merge, GitHub sync): attributed
 *  (agent) paths first under their author + intent, then a sweep of whatever
 *  remains under `sweepMessage`/`sweepAuthor`. The attribution is taken only
 *  once the lock is held: a fire queued behind an agent write sees the
 *  attribution that write registered, a fire that ran before it sees the
 *  tree the checkpoint then finds clean — neither can stage the agent's
 *  delta as an autosave. When an attributed commit fails the remaining groups
 *  are put back (the failed one under RETRY_INTENT) and the sweep is skipped
 *  (sweeping would sign the agent's delta anonymously, or under the person);
 *  the next edit re-arms the debounce. */
export async function autoCommitHeld(id: string, branch: string, sweepMessage = 'aldine: autosave', sweepAuthor?: CommitAuthor, sweep = true): Promise<{ committed: boolean; hash?: string }> {
  const attributed = takeAttributedPaths(id, branch);
  let last: { committed: boolean; hash?: string } = { committed: false };
  if (attributed) {
    // One commit per intent, so History titles name what each commit holds.
    const groups = byIntent(attributed.paths);
    for (let i = 0; i < groups.length; i++) {
      try {
        const r = await commitPathsHeld(id, branch, groups[i].paths, groups[i].message, attributed.author);
        if (r.committed) last = { committed: true, hash: r.hash };
      } catch (err) {
        registerAttributedPaths(id, branch, RETRY_INTENT, attributed.author, groups[i].paths);
        for (const g of groups.slice(i + 1)) registerAttributedPaths(id, branch, g.message, attributed.author, g.paths);
        throw err;
      }
    }
  }
  if (!sweep) return last;
  return commitAllHeld(id, branch, sweepMessage, sweepAuthor);
}

/** The commit nobody asked for: the edit debounce and the shutdown flush. On
 *  a project whose people commit by hand (`manualCommits`) only the agent's
 *  attributed work lands; everything else stays in the working tree for the
 *  person's own commit and message. Unreadable meta falls back to the sweep,
 *  so a broken meta file can never leave edits out of history. */
export async function autosave(id: string, branch: string, message = 'aldine: autosave'): Promise<{ committed: boolean; hash?: string }> {
  const manual = await readMeta(id).then((m) => m.manualCommits === true, () => false);
  return withRepoLock(id, () => autoCommitHeld(id, branch, message, undefined, !manual), true);
}

/** Paths that differ from the branch's last commit (untracked ones included),
 *  build output excluded. Read-only: no lock, no index write. */
export async function uncommittedPaths(id: string, branch: string): Promise<string[]> {
  const dir = await ensureWorktree(id, branch);
  await keepOutputOut(id, dir);
  // A plain status refreshes the index: an autosave at that moment would find it locked and fail.
  // --no-renames lists both names of a renamed file.
  const out = await git(dir).raw(['--no-optional-locks', 'status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']);
  return out.split('\0').filter(Boolean).map((l) => l.slice(3)).filter((p) => !/^\.(aldine|papyr)-out\//.test(p));
}

/** Takes the repo lock; callers already inside withRepoLock use the Held variant. */
export function autoCommit(id: string, branch: string, sweepMessage = 'aldine: autosave', sweepAuthor?: CommitAuthor): Promise<{ committed: boolean; hash?: string }> {
  return withRepoLock(id, () => autoCommitHeld(id, branch, sweepMessage, sweepAuthor));
}

/**
 * A person's named checkpoint (History's Save): autoCommit, then, when the
 * branch still differs from its diff baseline, an empty commit under the
 * message. The autosaves may already hold every edit, leaving the sweep
 * nothing; without the empty commit the checkpoint would never be made and
 * the editor's change marks would never clear. Not with manual commits,
 * where the head is the baseline.
 */
export function checkpoint(id: string, branch: string, message: string, author?: CommitAuthor): Promise<{ committed: boolean; hash?: string }> {
  return withRepoLock(id, async () => {
    const r = await autoCommitHeld(id, branch, message, author);
    // A commit under this title would not be a baseline either (a client
    // that asks for an autosave, or Claude's name): nothing to add.
    if (!mayBeBaseline(authorName(author), message)) return r;
    const manual = await readMeta(id).then((m) => m.manualCommits === true, () => false);
    const base = await diffBaselineCommit(id, branch, manual);
    const head = await branchHead(id, branch);
    if (!base || base === head) return r;
    const g = git(await ensureWorktree(id, branch));
    const tree = (rev: string) => g.revparse([`${rev}^{tree}`]).then((t) => t.trim());
    if ((await tree(base)) === (await tree(head))) return r;
    const args = ['commit', '--allow-empty', '-m', stripAttestation(message), ...authorArg(author)];
    await g.raw(args);
    return { committed: true, hash: (await g.revparse(['HEAD'])).trim() };
  });
}

/**
 * Commit ONLY the agent work the ledger holds for this branch, as one commit
 * under `message`: the named checkpoint the MCP `commit` tool makes. The
 * caller is stating the intent of the checkpoint, so the per-path intents the
 * individual writes registered are replaced, not grouped — byIntent here would
 * title the checkpoint with an earlier write's message. Whatever else is dirty
 * stays for the anonymous sweep: a whole-tree commit would sign a
 * collaborator's flushed typing as the agent (HistoryPanel and the session
 * review key on the author string). No pending work is `committed:false`, not
 * a failure — the debounce may already have committed it.
 * Held-only on purpose: the caller must hold the lock across its own flush, so
 * a lock-taking wrapper would be dead code and an invitation to nest
 * withRepoLock inside that span (the lock is a promise chain: a nested take
 * never resolves).
 */
export async function commitAttributedHeld(id: string, branch: string, message: string): Promise<{ committed: boolean; hash?: string; files: string[] }> {
  const pending = takeAttributedPaths(id, branch);
  if (!pending) return { committed: false, files: [] };
  const paths = [...pending.paths.keys()];
  try {
    // The author comes from the ledger, never from the caller: no call site
    // can sign a commit as somebody else.
    return await commitPathsHeld(id, branch, paths, message, pending.author);
  } catch (err) {
    // Same rule as autoCommitHeld: the subject is the one input the ledger
    // cannot vouch for, and dropping the attribution would let the next sweep
    // sign the agent's delta anonymously.
    registerAttributedPaths(id, branch, RETRY_INTENT, pending.author, paths);
    throw err;
  }
}

/** Short HEAD of a branch — the `{branch, head}` echo every MCP tool result
 *  carries so the agent can narrate what it touched. '' when the ref cannot
 *  be resolved (echo is informational; it must never fail the tool call). */
export async function branchShortHead(id: string, branch: string): Promise<string> {
  try { return (await git(repoDir(id)).revparse(['--short', branch])).trim(); } catch { return ''; }
}

export interface LogEntry {
  hash: string;
  date: string;
  message: string;
  author: string;
  /** With `details`: how many parents (0 for the first commit, 2 for a merge). */
  parents?: number;
  /** With `details`: the paths the commit changed (a merge's against its first
   *  parent), at most LOG_FILES_MAX of them; `fileCount` is the full count. */
  files?: string[];
  fileCount?: number;
  /** For an agent commit, whose token it was made with. */
  onBehalfOf?: string;
  /** For an agent commit, the connected client that made it ("ChatGPT"),
   *  when the token came from Connect. Absent on older commits and on
   *  commits made with a personal access token. */
  client?: string;
  /** Names from Co-authored-by lines (everyone else who typed in an
   *  autosave), without their addresses. */
  coAuthors?: string[];
}

/** Co-authored-by values, one per unit separator (a name cannot hold one). */
export const COAUTHOR_FORMAT = '%(trailers:key=Co-authored-by,valueonly,separator=%x1F)';
function coAuthorsOf(raw: string, author: string): string[] {
  const names = raw.split('\x1f').map((v) => v.replace(/<[^>]*>\s*$/, '').trim()).filter((n) => n && n !== author);
  return [...new Set(names)];
}

const LOG_FILES_MAX = 20;

/** Fields are split on NUL, the one byte no git field can hold: a commit
 *  subject may carry any other byte, including the control characters a
 *  parser might pick as markers, and simple-git's default parser splits on a
 *  printable one, letting a message move itself into the author field — the
 *  field the History panel and the session review key on. %an, not %aN: a
 *  .mailmap committed into the project would otherwise rename authors.
 *  `skip` pages back from the newest commit; `details` adds the parent count
 *  and the changed paths. */
export interface TagEntry { name: string; hash: string; date: string }

/** The repository's tags whose commit is in `branch`'s history, newest first.
 *  A tag elsewhere is left out: no diff of the branch can start from it. */
export async function listTags(id: string, branch: string, limit = 200): Promise<TagEntry[]> {
  if (!BRANCH_RE.test(branch) || branch.includes('..')) throw new Error('bad branch name');
  // *objectname: the commit an annotated tag stands for
  const raw = await git(repoDir(id)).raw(['for-each-ref', `--merged=refs/heads/${branch}`, '--sort=-creatordate', `--count=${limit}`,
    '--format=%(refname:strip=2)%00%(objectname)%00%(*objectname)%00%(creatordate:iso-strict)', 'refs/tags']);
  return raw.split('\n').filter(Boolean).map((line) => {
    const [name, own, peeled, date] = line.split('\0');
    return { name, hash: peeled || own, date };
  });
}

export async function log(id: string, branch: string, limit = 50, { skip = 0, details = false }: { skip?: number; details?: boolean } = {}): Promise<LogEntry[]> {
  if (!BRANCH_RE.test(branch) || branch.includes('..')) throw new Error('bad branch name');
  const paging = [`--max-count=${limit}`, ...(skip > 0 ? [`--skip=${skip}`] : [])];
  const out: LogEntry[] = [];
  if (details) {
    // The record separator LEADS the format, as in agentActivitySince:
    // --name-only prints the paths after the header. quotePath off keeps a
    // non-ASCII name readable instead of octal-escaped.
    const raw = await git(repoDir(id)).raw(['-c', 'core.quotePath=false', 'log', branch, ...paging,
      `--format=%x00%H%x00%aI%x00%an%x00%P%x00${REQUESTER_FORMAT}%x00${COAUTHOR_FORMAT}%x00${CLIENT_FORMAT}%x00%s`, '--name-only', '--diff-merges=first-parent', '--']);
    const f = raw.split('\0');
    for (let i = 1; i + 7 < f.length; i += 8) {
      const hash = f[i].trim();
      if (!/^[0-9a-f]{40}$/.test(hash)) continue;
      const coAuthors = coAuthorsOf(f[i + 5], f[i + 2]);
      const client = clientOf(f[i + 6], f[i + 2]);
      const lines = f[i + 7].split('\n');
      const files = lines.slice(1).map((l) => l.trim()).filter(Boolean);
      const onBehalfOf = isAgentAuthor(f[i + 2]) ? f[i + 4].trim() : '';
      out.push({
        hash, date: f[i + 1], author: f[i + 2], message: lines[0] ?? '',
        parents: f[i + 3].split(' ').filter(Boolean).length,
        files: files.slice(0, LOG_FILES_MAX), fileCount: files.length,
        ...(onBehalfOf ? { onBehalfOf } : {}),
        ...(client ? { client } : {}),
        ...(coAuthors.length ? { coAuthors } : {}),
      });
    }
    return out;
  }
  const raw = await git(repoDir(id)).raw(['log', branch, ...paging, `--format=%H%x00%aI%x00%an%x00%s%x00${REQUESTER_FORMAT}%x00${COAUTHOR_FORMAT}%x00${CLIENT_FORMAT}%x00`, '--']);
  const f = raw.split('\0');
  for (let i = 0; i + 6 < f.length; i += 7) {
    const hash = f[i].trim(); // the newline git prints after each record leads the next hash
    if (!/^[0-9a-f]{40}$/.test(hash)) continue;
    const onBehalfOf = isAgentAuthor(f[i + 2]) ? f[i + 4].trim() : '';
    const coAuthors = coAuthorsOf(f[i + 5], f[i + 2]);
    const client = clientOf(f[i + 6], f[i + 2]);
    out.push({ hash, date: f[i + 1], author: f[i + 2], message: f[i + 3], ...(onBehalfOf ? { onBehalfOf } : {}), ...(client ? { client } : {}), ...(coAuthors.length ? { coAuthors } : {}) });
  }
  return out;
}

/** Who last wrote one line: `committed` false for a line the working tree
 *  has and no commit does yet. */
export interface BlameLine { hash: string; author: string; committed: boolean; onBehalfOf?: string; client?: string }

/**
 * `git blame` of the branch's working-tree file, one entry per line (index
 * 0 is line 1), with the requester and client trailers of agent commits.
 * `ignoreMoves` (-w -M): a line reindented or moved within the file keeps
 * the commit that wrote its text. A file git does not track yet reads as
 * all uncommitted. Read-only, no lock.
 */
export async function blameFile(id: string, branch: string, rel: string, lineCount: number, { ignoreMoves = false }: { ignoreMoves?: boolean } = {}): Promise<BlameLine[]> {
  const uncommitted = (): BlameLine[] => Array.from({ length: lineCount }, () => ({ hash: '', author: '', committed: false }));
  if (!BRANCH_RE.test(branch) || branch.includes('..') || isHiddenPath(rel)) return uncommitted();
  let raw: string;
  try { raw = await git(branchDir(id, branch)).raw(['--literal-pathspecs', 'blame', '--line-porcelain', ...(ignoreMoves ? ['-w', '-M'] : []), '--', rel]); } catch { return uncommitted(); }
  const out: BlameLine[] = [];
  let cur: { hash: string; author: string } | null = null;
  for (const l of raw.split('\n')) {
    const head = /^([0-9a-f]{40}) \d+ \d+/.exec(l);
    if (head) { cur = { hash: head[1], author: '' }; continue; }
    if (cur && l.startsWith('author ')) cur.author = l.slice(7);
    else if (cur && l.startsWith('\t')) {
      const committed = !/^0+$/.test(cur.hash);
      out.push({ hash: committed ? cur.hash : '', author: committed ? cur.author : '', committed });
      cur = null;
    }
  }
  const agentHashes = [...new Set(out.filter((b) => b.committed && isAgentAuthor(b.author)).map((b) => b.hash))];
  if (agentHashes.length) {
    const info = await git(repoDir(id)).raw(['log', '--no-walk=unsorted', `--format=%H%x00%an%x00${REQUESTER_FORMAT}%x00${CLIENT_FORMAT}%x00`, ...agentHashes, '--']).catch(() => '');
    const f = info.split('\0');
    const by = new Map<string, { onBehalfOf: string; client: string }>();
    for (let i = 0; i + 3 < f.length; i += 4) by.set(f[i].trim(), { onBehalfOf: f[i + 2].trim(), client: clientOf(f[i + 3], f[i + 1]) });
    for (const b of out) {
      const t = b.committed ? by.get(b.hash) : undefined;
      if (t?.onBehalfOf) b.onBehalfOf = t.onBehalfOf;
      if (t?.client) b.client = t.client;
    }
  }
  while (out.length < lineCount) out.push({ hash: '', author: '', committed: false });
  return out;
}

/** Who made the newest commit that changed a path. */
export interface PathChange { hash: string; author: string; client?: string }
/** Commits walked back from the head per lastChanges answer; a path untouched in them has no entry. */
export const LAST_CHANGE_SCAN = 5000;
/** Paths per lastChanges answer: each is an argument of one git process. */
export const LAST_CHANGE_PATHS = 500;

/**
 * For each of `paths` (literal, relative to the project), the newest commit
 * among the branch's last LAST_CHANGE_SCAN that changed it (a merge counted
 * by its first parent), with the client trailer of an agent commit. One
 * `git log` for all of them; throws when git fails or there are more than
 * LAST_CHANGE_PATHS paths, so a caller can say the answer is missing.
 * Read-only, no lock.
 */
export async function lastChanges(id: string, branch: string, paths: string[]): Promise<Map<string, PathChange>> {
  const out = new Map<string, PathChange>();
  const want = new Set(paths.filter((p) => p && !isHiddenPath(p)));
  if (!want.size) return out;
  if (!BRANCH_RE.test(branch) || branch.includes('..')) throw new Error('bad branch name');
  if (want.size > LAST_CHANGE_PATHS) throw new Error('too many paths');
  const g = git(repoDir(id));
  // --max-count bounds the matching commits, not the walk: stop at a fixed depth instead
  const floor = (await g.raw(['rev-list', `--skip=${LAST_CHANGE_SCAN}`, '--max-count=1', '--first-parent', `refs/heads/${branch}`])).trim();
  const range = /^[0-9a-f]{40}$/.test(floor) ? `${floor}..refs/heads/${branch}` : `refs/heads/${branch}`;
  const raw = await g.raw(['-c', 'core.quotePath=false', '--literal-pathspecs', 'log', range, '--no-renames', '--diff-merges=first-parent',
    `--format=%x00%H%x00%an%x00${CLIENT_FORMAT}%x00`, '--name-only', '--', ...want]);
  const f = raw.split('\0');
  for (let i = 1; i + 3 < f.length && out.size < want.size; i += 4) {
    const hash = f[i].trim();
    if (!/^[0-9a-f]{40}$/.test(hash)) continue;
    const author = f[i + 1];
    const client = clientOf(f[i + 2], author);
    for (const p of f[i + 3].split('\n').map((l) => l.trim())) {
      if (want.has(p) && !out.has(p)) out.set(p, { hash, author, ...(client ? { client } : {}) });
    }
  }
  return out;
}

/** Whether commit `a` is `b` or an ancestor of it; false for bad hashes. */
export async function isAncestor(id: string, a: string, b: string): Promise<boolean> {
  if (!/^[0-9a-f]{40}$/.test(a) || !/^[0-9a-f]{40}$/.test(b)) return false;
  // Not `merge-base --is-ancestor`: its "no" is exit 1 with an empty stderr,
  // which simple-git resolves like a "yes". Not `rev-list a ^b` either: it
  // stops early when a commit is dated before its parents.
  return git(repoDir(id)).raw(['merge-base', a, b]).then((s) => s.trim() === a, () => false);
}

/** Where two commits' histories part; '' when they share nothing. */
export async function mergeBase(id: string, a: string, b: string): Promise<string> {
  if (!/^[0-9a-f]{40}$/.test(a) || !/^[0-9a-f]{40}$/.test(b)) return '';
  return git(repoDir(id)).raw(['merge-base', a, b]).then((s) => s.trim(), () => '');
}

export interface DatedCommit { hash: string; date: string }
const dated = (raw: string): DatedCommit | null => {
  const [hash, date] = raw.trim().split(' ');
  return /^[0-9a-f]{40}$/.test(hash) && date ? { hash, date } : null;
};

/** The commit a full or shortened hash names; null when there is none, or several. */
export async function findCommit(id: string, hash: string): Promise<DatedCommit | null> {
  if (!/^[0-9a-f]{7,40}$/.test(hash)) return null;
  return git(repoDir(id)).raw(['log', '-1', '--format=%H %cI', `${hash}^{commit}`, '--']).then(dated, () => null);
}

/** The newest commit on `branch` an assistant made through `client` ('' for a
 *  token that names none) for `requester`, among the last LAST_CHANGE_SCAN. */
export async function lastAgentCommit(id: string, branch: string, by: { client: string; requester: string }): Promise<DatedCommit | null> {
  if (!BRANCH_RE.test(branch) || branch.includes('..')) return null;
  const raw = await git(repoDir(id)).raw(['log', `refs/heads/${branch}`, `--max-count=${LAST_CHANGE_SCAN}`, `--format=%H %cI%x00%an%x00${REQUESTER_FORMAT}%x00${CLIENT_FORMAT}%x00`, '--']);
  const f = raw.split('\0');
  for (let i = 0; i + 3 < f.length; i += 4) {
    if (isAgentAuthor(f[i + 1]) && f[i + 2].trim() === by.requester && clientOf(f[i + 3], f[i + 1]) === by.client) return dated(f[i]);
  }
  return null;
}

/** The branch as it was at `iso`: its newest commit then, or its `first` one when it is younger. */
export async function commitBefore(id: string, branch: string, iso: string): Promise<(DatedCommit & { first?: true }) | null> {
  if (!BRANCH_RE.test(branch) || branch.includes('..')) return null;
  const g = git(repoDir(id));
  const then = dated(await g.raw(['log', '-1', '--first-parent', '--format=%H %cI', `--before=${iso}`, `refs/heads/${branch}`, '--']));
  if (then) return then;
  const root = dated((await g.raw(['log', '--first-parent', '--max-parents=0', '--format=%H %cI', `refs/heads/${branch}`, '--'])).trim().split('\n').pop() ?? '');
  return root && { ...root, first: true };
}

/** A commit's first parent, '' for a root commit or a bad hash. */
export async function firstParent(id: string, hash: string): Promise<string> {
  if (!/^[0-9a-f]{40}$/.test(hash)) return '';
  return git(repoDir(id)).raw(['rev-parse', '--verify', '--quiet', `${hash}^1`]).then((h) => (/^[0-9a-f]{40}$/.test(h.trim()) ? h.trim() : ''), () => '');
}

/** The branch's head, or '' when the project or the branch does not exist.
 *  Read-only, no lock. */
export async function branchHead(id: string, branch: string): Promise<string> {
  if (!BRANCH_RE.test(branch) || branch.includes('..')) return '';
  try {
    return await git(repoDir(id)).revparse(['--verify', '--quiet', `refs/heads/${branch}`]).then((h) => h.trim());
  } catch { return ''; }
}

/** The committer time of the branch's head in seconds, or null without one. Read-only, no lock. */
export async function branchHeadTime(id: string, branch: string): Promise<number | null> {
  if (!BRANCH_RE.test(branch) || branch.includes('..')) return null;
  try {
    const t = Number((await git(repoDir(id)).raw(['log', '-1', '--format=%ct', `refs/heads/${branch}`, '--'])).trim());
    return Number.isInteger(t) && t > 0 ? t : null;
  } catch { return null; }
}

/** Author string every agent write commits under. */
export const AGENT_COMMIT_AUTHOR = 'Assistant';
/** The author agent writes carried before 1.25. Commits are never rewritten,
 *  so everything that tells agent commits apart (the History dot, the
 *  session review, the baseline, the trailers) accepts both names. */
export const LEGACY_AGENT_COMMIT_AUTHOR = 'Claude';
export const isAgentAuthor = (author: string | undefined): boolean => author === AGENT_COMMIT_AUTHOR || author === LEGACY_AGENT_COMMIT_AUTHOR;

export const AUTOSAVE_SUBJECT = /^aldine: autosave( on shutdown)?$/;
/** search.ts replaceCommitMessage: commits only the files it changed. */
const REPLACE_SUBJECT = /^(Replace|Delete) (".*"|\/.*\/) (with ".*" )?in .+$/;
/** Commits read per `git log` while looking for the baseline. */
const BASELINE_PAGE = 500;
/** Past this many commits the oldest one read is the baseline: a branch of
 *  nothing but autosaves must not walk its whole history on every request. */
const BASELINE_SCAN_MAX = 20_000;

/** Whether a commit by `author` titled `subject` can be the diff baseline,
 *  short of what its files say (isRemovalCommit). */
function mayBeBaseline(author: string | undefined, subject: string): boolean {
  return !AUTOSAVE_SUBJECT.test(subject) && !isAgentAuthor(author) && !REPLACE_SUBJECT.test(subject);
}

/** The file route's removal commit (`Delete <path>`, `Delete folder <path>`),
 *  which holds only that removal. */
async function isRemovalCommit(id: string, hash: string, subject: string): Promise<boolean> {
  const raw = await git(repoDir(id)).raw(['-c', 'core.quotePath=false', 'show', '--name-only', '--no-renames', '--format=', hash, '--']).catch(() => '');
  const files = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!files.length) return false;
  if (subject.startsWith('Delete folder ')) {
    const dir = subject.slice('Delete folder '.length);
    return files.every((f) => f.startsWith(`${dir}/`));
  }
  return files.length === 1 && subject === `Delete ${files[0]}`;
}

/**
 * The commit the editor's change marks compare against, the same for every
 * collaborator on the branch. With manual commits it is the branch head.
 * Otherwise the head moves on every autosave, so it is the newest commit on
 * the branch's own line (first parents) that a person made of the whole
 * tree: a checkpoint, merge, revert, sync or the save before one. Skipped:
 * autosaves, Claude's commits, and the commits that hold only some paths (a
 * file's removal, a project-wide replace), whose other files are still at
 * the autosave before them — any of those as the baseline would fold typing
 * nobody checkpointed into it. '' when the branch has no commit.
 */
export async function diffBaselineCommit(id: string, branch: string, manual: boolean): Promise<string> {
  const head = await branchHead(id, branch);
  if (!head || manual) return head;
  const g = git(repoDir(id));
  let oldest = head;
  for (let skip = 0; skip < BASELINE_SCAN_MAX; skip += BASELINE_PAGE) {
    const raw = await g.raw(['log', '--first-parent', `--max-count=${BASELINE_PAGE}`, `--skip=${skip}`, '--format=%H%x00%an%x00%s%x00', head, '--']);
    const f = raw.split('\0');
    let n = 0;
    for (let i = 0; i + 2 < f.length; i += 3) {
      const hash = f[i].trim(); // the newline after each record leads the next hash
      if (!/^[0-9a-f]{40}$/.test(hash)) continue;
      n++;
      oldest = hash;
      const author = f[i + 1], subject = f[i + 2];
      if (!mayBeBaseline(author, subject)) continue;
      if (subject.startsWith('Delete ') && await isRemovalCommit(id, hash, subject)) continue;
      return hash;
    }
    if (n < BASELINE_PAGE) break;
  }
  return oldest;
}

/** Past this size a file's baseline is not sent: the editor compares lines
 *  on every pause in typing. */
export const DIFF_BASELINE_MAX_BYTES = 2 * 1024 * 1024;

/** `rel` as it was at `commit`: null when it was not a file there; `large`
 *  past DIFF_BASELINE_MAX_BYTES, or when it is binary. */
export async function fileAtCommit(id: string, commit: string, rel: string): Promise<{ content: string | null; large?: boolean }> {
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('bad commit hash');
  const g = git(repoDir(id));
  // ls-tree, not `show <commit>:<path>`: the path stays a literal name, never
  // revision syntax.
  const raw = await g.raw(['--literal-pathspecs', 'ls-tree', '-z', '--full-tree', commit, '--', rel]);
  const entry = raw.split('\0').find((e) => e.slice(e.indexOf('\t') + 1) === rel);
  if (!entry) return { content: null };
  const [type, oid] = entry.slice(0, entry.indexOf('\t')).split(' ').slice(1);
  if (type !== 'blob' || !/^[0-9a-f]{40,64}$/.test(oid ?? '')) return { content: null };
  const size = Number((await g.raw(['cat-file', '-s', oid])).trim());
  if (!(size <= DIFF_BASELINE_MAX_BYTES)) return { content: null, large: true };
  const content = await g.raw(['cat-file', 'blob', oid]);
  if (content.includes('\0')) return { content: null, large: true };
  return { content };
}

export type BaselineChange = 'added' | 'modified' | 'deleted';

/**
 * The files whose state on disk differs from the diff baseline
 * (diffBaselineCommit), for the file tree's change marks: names and a
 * status only, never contents. Untracked files count as added. Read-only:
 * no repo lock, and no optional index write that could collide with a
 * commit holding it. `commit` is null when the branch has no commit.
 */
export async function changedSinceBaseline(id: string, branch: string, manual: boolean): Promise<{ commit: string | null; files: { path: string; status: BaselineChange }[] }> {
  const commit = await diffBaselineCommit(id, branch, manual);
  if (!commit) return { commit: null, files: [] };
  const dir = await ensureWorktree(id, branch);
  await keepOutputOut(id, dir);
  const g = git(dir);
  const [diff, untracked] = await Promise.all([
    g.raw(['--no-optional-locks', '-c', 'core.quotePath=false', 'diff', '--no-renames', '--no-ext-diff', '--name-status', '-z', commit, '--']),
    g.raw(['--no-optional-locks', '-c', 'core.quotePath=false', 'ls-files', '--others', '--exclude-standard', '-z']),
  ]);
  const byPath = new Map<string, BaselineChange>();
  const f = diff.split('\0');
  for (let i = 0; i + 1 < f.length; i += 2) {
    const code = f[i].trim()[0], rel = f[i + 1];
    if (!rel) continue;
    byPath.set(rel, code === 'A' ? 'added' : code === 'D' ? 'deleted' : 'modified');
  }
  for (const rel of untracked.split('\0')) if (rel) byPath.set(rel, 'added');
  const files = [...byPath].filter(([p]) => !/^\.(aldine|papyr)-out\//.test(p) && !isHiddenPath(p)).map(([path, status]) => ({ path, status }));
  return { commit, files };
}

/** Trailer naming whose access token an agent commit was made with: the
 *  author stays AGENT_COMMIT_AUTHOR, which everything that tells agent
 *  commits apart keys on. */
export const AGENT_REQUESTER_TRAILER = 'On-behalf-of';
/** Git also reads `Key : value`, with blanks before the colon, as a trailer. */
const REQUESTER_LINE = new RegExp(`^${AGENT_REQUESTER_TRAILER}[ \\t]*:.*$`, 'gim');

/** An agent commit message: the intent, then the token owner as a trailer.
 *  A requester line already in the intent is dropped, so a message cannot
 *  name somebody else. */
export function agentCommitMessage(intent: string, requester: string | null | undefined, client?: string | null): string {
  const who = (requester ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 200);
  const via = agentClientName(client);
  const text = intent.replace(REQUESTER_LINE, '').replace(CLIENT_LINE, '').replace(/\n{3,}/g, '\n\n').trim() || 'aldine: agent edit';
  const trailers = [who && `${AGENT_REQUESTER_TRAILER}: ${who}`, via && `${AGENT_CLIENT_TRAILER}: ${via}`].filter(Boolean);
  return trailers.length ? `${text}\n\n${trailers.join('\n')}` : text;
}

/** Trailer naming the connected client an agent commit came through, as the
 *  client registered itself when its person approved it ("ChatGPT", "Claude
 *  Code"). The name is the client's own claim; the author stays
 *  AGENT_COMMIT_AUTHOR. */
export const AGENT_CLIENT_TRAILER = 'Agent-client';
const CLIENT_LINE = new RegExp(`^${AGENT_CLIENT_TRAILER}[ \\t]*:.*$`, 'gim');
const AGENT_CLIENT_MAX = 60;

/** A client name a trailer and a History row can carry: one line, no angle
 *  brackets, and never "Aldine", which History reads as nobody. Parentheses
 *  and commas go too: the row reads "<clients> (for <people>)", and a client
 *  must not be able to write the second half or pass as two clients. */
export function agentClientName(client: string | null | undefined): string {
  const clean = (client ?? '').replace(/[\u0000-\u001f\u007f(),]/g, ' ').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, AGENT_CLIENT_MAX).trim();
  return clean === 'Aldine' ? '' : clean;
}

/** The %(trailers) placeholder that reads the requester back, '' when absent. */
export const REQUESTER_FORMAT = `%(trailers:key=${AGENT_REQUESTER_TRAILER},valueonly,separator=%x2C )`;
/** The client back, '' when absent. A message can end up with two such lines
 *  only by hand; the first is the one Aldine wrote. */
export const CLIENT_FORMAT = `%(trailers:key=${AGENT_CLIENT_TRAILER},valueonly,separator=%x1F)`;
export const clientOf = (raw: string, author: string): string => (isAgentAuthor(author) ? agentClientName(raw.split('\x1f')[0]) : '');
/** Commits walked per answer. Past this the counts are a floor
 *  (`truncated`), which is the honest reading of "Claude wrote 300 commits". */
const AGENT_SCAN_LIMIT = 500;
/** Commits handed back with a hash — the reviewer pays one diff request each. */
const AGENT_REVIEW_LIMIT = 20;

export interface AgentCommit { hash: string; date: string; message: string; files: string[]; onBehalfOf?: string; client?: string }
export interface AgentActivity {
  since: { head: string; at: string } | null;
  head: string;
  /** Newest first, at most AGENT_REVIEW_LIMIT. */
  commits: AgentCommit[];
  /** Claude commits newer than the mark, over the whole scan. */
  commitCount: number;
  /** Distinct paths across those commits. */
  fileCount: number;
  /** Those paths, over the whole scan: the files the editor marks as changed by Claude. */
  paths: string[];
  /** The scan hit its ceiling: the counts are a floor, not a total. */
  truncated: boolean;
  /** Who else changed files in that range, by name, newest first; empty without a mark. Not `me`: known by the commit email, under any name, or by the name with the address made from it. */
  people: string[];
}

/**
 * What Claude committed on `branch` past the caller's mark. Only ever runs
 * revparse / merge-base / log in the repo dir: no flush, no commit, no
 * `withRepoLock` — git reads take no index lock, so this is safe to answer
 * while an autosave holds the write lock.
 */
export async function agentActivitySince(id: string, branch: string, mark: { head: string; at: string } | null, me?: { name: string; email?: string; had?(name: string, address: string, date: string): boolean }): Promise<AgentActivity> {
  if (!BRANCH_RE.test(branch) || branch.includes('..')) throw new Error('bad branch name');
  const head = await branchHead(id, branch);
  if (!head) return { since: mark, head: '', commits: [], commitCount: 0, fileCount: 0, paths: [], truncated: false, people: [] };
  const g = git(repoDir(id));

  // A mark whose commit is no longer on the branch (a reset to the remote, a
  // recreated branch) cannot bound a range; the date bound below is one
  // second early on purpose — re-showing a commit is a smaller failure than
  // hiding one.
  // Counted rather than `merge-base --is-ancestor`, whose "no" (exit 1, empty
  // stderr) simple-git resolves like a "yes".
  let usable = false;
  if (mark?.head && /^[0-9a-f]{4,40}$/.test(mark.head)) {
    usable = await g.raw(['rev-list', '--count', mark.head, `^refs/heads/${branch}`, '--']).then((s) => Number(s.trim()) === 0, () => false);
  }
  // NUL-separated like log(), but the record separator LEADS the format here:
  // --name-only prints the file list after the header, so a trailing one
  // would attach each commit's files to the next record. %an, not %aN: a
  // committed .mailmap must not be able to rename the agent.
  const args = ['log', usable ? `${mark!.head}..${branch}` : branch,
                `--max-count=${AGENT_SCAN_LIMIT}`,
                `--format=%x00%H%x00%aI%x00%an%x1F%ae%x00${REQUESTER_FORMAT}%x00${CLIENT_FORMAT}%x00${COAUTHOR_FORMAT}%x00%s`, '--name-only'];
  if (!usable && mark?.at) {
    const t = Date.parse(mark.at);
    if (!Number.isNaN(t)) args.push(`--since=${new Date(t - 1000).toISOString()}`);
  }
  args.push('--');
  const raw = await g.raw(args).catch(() => '');

  const f = raw.split('\0'); // opens with the text before the first separator: nothing
  const files = new Set<string>();
  const commits: AgentCommit[] = [];
  let records = 0;
  let commitCount = 0;
  const people = new Set<string>();
  for (let i = 1; i + 6 < f.length; i += 7) {
    const hash = f[i].trim();
    if (!/^[0-9a-f]{40}$/.test(hash)) continue;
    records++;
    const [author, email] = f[i + 2].split('\x1f');
    const [date, onBehalfOf, rest] = [f[i + 1], f[i + 3].trim(), f[i + 6]];
    const lines = rest.split('\n');
    const message = lines[0] ?? '';
    const touched = lines.slice(1).map((l) => l.trim()).filter(Boolean);
    // an autosave names everyone who typed: one signs it, the others are co-authors
    if (mark && touched.length) {
      const by = [[author, email], ...f[i + 5].split('\x1f').map((v) => { const m = /^(.*?)\s*<([^>]*)>\s*$/.exec(v.trim()); return m ? [m[1], m[2]] : [v.trim(), '']; })];
      const isMe = (name: string, address: string) => !!me && (me.email && address === me.email || sameGitName(me.name, name) && address === authorEmail(commitSafeName(me.name)) || !!me.had?.(name, address, date));
      for (const [name, address] of by) if (name && name !== 'Aldine' && !isAgentAuthor(name) && address.toLowerCase() !== CLAUDE_CODE_ADDRESS && !isMe(name, address)) people.add(name);
    }
    if (!isAgentAuthor(author)) continue;
    const client = clientOf(f[i + 4], author);
    for (const f of touched) files.add(f);
    if (commits.length < AGENT_REVIEW_LIMIT) commits.push({ hash, date, message, files: touched, ...(onBehalfOf ? { onBehalfOf } : {}), ...(client ? { client } : {}) });
    commitCount++;
  }
  return { since: mark, head, commits, commitCount, fileCount: files.size, paths: [...files], truncated: records >= AGENT_SCAN_LIMIT, people: [...people] };
}

export interface MergeResult { ok: boolean; conflicts?: string[]; message?: string }
/** `changed`: whether the files of `into` differ from before the merge. */
export interface BranchMergeResult extends MergeResult { changed?: boolean }

/** Merge `from` into `into`. On conflict: abort and report conflicting files,
 *  or with `keepConflicts` commit the merge with both versions of each
 *  conflicted file between git's markers, for the person to settle on `into`
 *  (the caller keeps that off main). `checkpoint` titles the commit of edits
 *  still waiting on either branch.
 *  `from` must be a local branch; git gets it fully qualified, so it can be
 *  neither an option nor any other revision. */
const CONFLICT_TRAILER = 'Conflict-kept';
/** The files a merge kept conflicts in, as a commit names them: a line each. */
export const CONFLICT_FORMAT = `%(trailers:key=${CONFLICT_TRAILER},valueonly,separator=%x1F)`;
/** One argument holds 128 KB at most on Linux. */
const CONFLICT_TRAILER_BYTES = 60_000;
function conflictTrailers(paths: string[]): string {
  let out = '';
  for (const p of paths) {
    const line = `\n${CONFLICT_TRAILER}: ${JSON.stringify(p)}`;
    if (Buffer.byteLength(out + line) > CONFLICT_TRAILER_BYTES) break;
    out += line;
  }
  return out && `\n${out}`;
}
export function conflictsKept(field: string): string[] {
  return field.split('\x1F').flatMap((v) => { try { const p: unknown = JSON.parse(v); return typeof p === 'string' ? [p] : []; } catch { return []; } });
}

export async function merge(id: string, from: string, into: string, author?: CommitAuthor, { keepConflicts = false, checkpoint = 'aldine: checkpoint before merge', around = plain }: { keepConflicts?: boolean; checkpoint?: string; around?: Around } = {}): Promise<BranchMergeResult> {
  if (!BRANCH_RE.test(from) || from.includes('..')) throw new Error('bad branch name');
  const fromRef = `refs/heads/${from}`;
  return withRepoLock(id, () => around(async () => {
    const known = await git(repoDir(id)).raw(['rev-parse', '-q', '--verify', fromRef]).then((s) => !!s.trim(), () => false);
    if (!known) return { ok: false, message: `No branch named "${from}"` };
    // commit any pending changes in both branches first so the merge sees latest state
    await autoCommitHeld(id, from, checkpoint, author).catch(() => {});
    await autoCommitHeld(id, into, checkpoint, author).catch(() => {});
    const dir = await ensureWorktree(id, into);
    const g = git(dir);
    // Trees, not heads: the checkpoint commits move heads without changing
    // what `into` holds, and edits checkpointed on an already merged `from`
    // do change it.
    const tree = () => g.raw(['rev-parse', 'HEAD^{tree}']).then((t) => t.trim(), () => '');
    const before = await tree();
    const incoming = (await g.raw(['diff', '--name-only', '--no-renames', '-z', `HEAD...${fromRef}`]).catch(() => '')).split('\0').filter(Boolean);
    const inTheWay = await uncommittedAmong(id, incoming, into);
    if (inTheWay.length) return { ok: false, message: new InTheWayError(inTheWay).message };
    // In the object store first, as planMergeHeld: a kill leaves no markers in a file.
    const head = await branchHead(id, into);
    const theirs = await branchHead(id, from);
    if (!head || !theirs) throw new Error('git did not say where the branches stand, so nothing was merged');
    if ((await g.raw(['merge-base', head, theirs]).catch(() => '')).trim() !== theirs) {
      let conflicts: string[] = [];
      try {
        const [merged, ...paths] = await mergeTree(dir, 'HEAD', fromRef); // names as the markers show them
        conflicts = [...new Set(paths)];
        if (conflicts.length && !keepConflicts) return { ok: false, conflicts };
        await commitTreeHeld(id, into, merged, [head, theirs], `Merge ${from} into ${into}${conflictTrailers(conflicts)}`, author);
      } catch (e) {
        return { ok: false, ...(conflicts.length ? { conflicts } : {}), message: String((e as Error)?.message || e) };
      }
      if (conflicts.length) return { ok: true, changed: true, conflicts };
    }
    return { ok: true, changed: (await tree()) !== before };
  }));
}

/** A revert refused before anything ran: the request named commits that are
 *  not in the branch's history. The message is a sentence for the person. */
export class RevertRefusedError extends Error {}

/** A revert that would change a file `refuse` named: nothing was changed. */
export class RevertTouchesError extends Error {}

/** Later edits are on the words the revert would change. `left`: where. Nothing was changed. */
export class RevertOverlapError extends Error {
  constructor(message: string, readonly left: LeftPlace[]) { super(message); }
}

/** A revert that must be compared with later edits while the server is busy with others. Nothing was changed. */
export class RevertBusyError extends Error {}
/** The right to revert was lost while the revert waited. */
export class RevertDeniedError extends Error { constructor(readonly status: 403 | 404, message: string) { super(message); } }

export interface RevertOptions {
  /** Whose turn a comparison takes, of which each has one at a time. */
  client?: string;
  /** Aborted when the caller left: a revert still waiting is then not carried out. */
  gone?: AbortSignal;
  /** Asked again after a wait for a turn, which can be long enough to lose the right: throws if so. */
  stillMay?: () => Promise<void>;
  /** The one of these paths this caller may not change, if any. */
  refuse?: (paths: string[]) => string | null;
  around?: Around;
  /** Takes back what it can and names the rest; without it a revert that would leave anything changes nothing. */
  partial?: boolean;
  /** Files whose lines mean something only as a whole: never merged word by word. */
  whole?: (path: string) => boolean;
}

/**
 * Revert the given commits as ONE new commit — session "undo" is additive
 * history, never a rewrite. Hashes must arrive newest-first so each revert
 * applies against the state it expects. Where git finds a later edit on the
 * same or the next line, running text is compared word by word and all else
 * by whole units instead
 * (takeback.ts). A merge is undone against its first parent: what it brought
 * into this branch goes, the branch's own line stays.
 */
export async function revertCommits(id: string, branch: string, hashes: string[], message: string, author?: CommitAuthor, options: RevertOptions = {}): Promise<RevertResult> {
  if (!hashes.length || hashes.some((h) => !/^[0-9a-f]{4,40}$/.test(h))) throw new Error('bad commit hash');
  const clean = await revertHeld(id, branch, hashes, message, author, options, false);
  if (clean) return clean;
  // waiting for a turn must not hold the project's lock, so git is asked again once it comes
  return revertTurns.run(options.client ?? id, async () => (await revertHeld(id, branch, hashes, message, author, options, true))!, options.gone).catch((err) => {
    if (!(err instanceof NoTurnError)) throw err;
    throw new RevertBusyError(err.own
      ? `Could not revert yet — another revert ${options.client?.startsWith('u:') ? 'of yours' : 'from your network address'} is still being compared with later edits. Try again when it is done`
      : 'Could not revert yet — the server is busy comparing other reverts with later edits. Try again in a moment');
  });
}

type RevertResult = { ok: boolean; hash?: string; left?: LeftPlace[] };

/** null: later edits are in git's way and `compare` is not set. Nothing was changed. */
async function revertHeld(id: string, branch: string, hashes: string[], message: string, author: CommitAuthor | undefined, { refuse, around = plain, partial = false, whole, gone, stillMay }: RevertOptions, compare: boolean): Promise<RevertResult | null> {
  return withRepoLock(id, () => around(async () => {
    if (compare) { gone?.throwIfAborted(); await stillMay?.(); }
    const dir = await ensureWorktree(id, branch);
    const g = git(dir);
    // Only the branch's own history: reverting another branch's commit here
    // applies the inverse of changes this branch never had. Counted rather
    // than `merge-base --is-ancestor`, whose "no" (exit 1, empty stderr)
    // simple-git resolves like a "yes".
    const foreign: string[] = [];
    for (const h of hashes) {
      const outside = await g.raw(['rev-list', '--count', h, '^HEAD', '--']).then((s) => Number(s.trim()) !== 0, () => true);
      if (outside) foreign.push(h);
    }
    if (foreign.length) {
      const title = await g.raw(['show', '-s', '--format=%s', foreign[0]]).then((s) => s.trim(), () => '');
      const named = `${title ? `"${title}" ` : ''}(${foreign[0].slice(0, 7)})`;
      throw new RevertRefusedError(foreign.length === 1
        ? `Could not revert ${named} — it is not on ${branch}. Open the branch it was made on and revert it there`
        : `Could not revert ${named} and ${foreign.length - 1} more — they are not on ${branch}. Open the branch they were made on and revert them there`);
    }
    const touched = (await Promise.all(hashes.map((h) => pathsOfCommit(id, h)))).flat();
    const inTheWay = await uncommittedAmong(id, [...new Set(touched)], branch);
    if (inTheWay.length) throw new InTheWayError(inTheWay);
    // -m 1 applies to every hash given; git takes it for a non-merge as well.
    const merges = await g.raw(['rev-list', '--no-walk', '--merges', ...hashes, '--']).then((s) => s.trim() !== '', () => false);
    const head = await branchHead(id, branch);
    const { tree, at } = await revertedTree(dir, head, hashes, merges);
    if (!tree) {
      const title = at ? await g.raw(['show', '-s', '--format=%s', at]).then((s) => s.trim(), () => '') : '';
      if (!compare) return null;
      let limit = '';
      const finer = await revertByWords(dir, hashes, whole).catch((err) => { if (err instanceof RevertLimitError) limit = `, and comparing them ${err.message}`; console.error(`[git] ${id}: could not compare a revert word by word: ${String((err as Error)?.message).slice(0, 300)}`); return null; });
      if (finer && (!finer.left.length || (partial && finer.files.size))) {
        const paths = [...finer.files.keys()];
        if (!paths.length) return { ok: false };
        const hit = refuse?.(paths);
        if (hit) throw new RevertTouchesError(hit);
        const inTheWay = await uncommittedAmong(id, paths, branch);
        if (inTheWay.length) throw new InTheWayError(inTheWay);
        const hash = await commitFilesHeld(id, branch, finer.files, message, author);
        return { ok: true, hash, ...(finer.left.length ? { left: finer.left } : {}) };
      }
      throw new RevertOverlapError(at
        ? `Could not revert "${title}" (${at.slice(0, 7)}) — later edits overlap it${limit}. Undo them by hand (History shows both diffs), then revert again`
        : `Could not revert cleanly — later edits overlap these changes${limit}. Undo them by hand (History shows both diffs), then revert again`, finer?.left ?? []);
    }
    // what the revert would change, however the hashes were listed
    const paths = await changedBetween(id, head, tree);
    if (!paths.length) return { ok: false };
    const hit = refuse?.(paths);
    if (hit) throw new RevertTouchesError(hit);
    const changedHere = await uncommittedAmong(id, paths, branch);
    if (changedHere.length) throw new InTheWayError(changedHere);
    return { ok: true, hash: await commitTreeHeld(id, branch, tree, [head], message, author) };
  }));
}

/** A temporary folder's name says whose it is: this computer's, then the process. */
const HOST = crypto.createHash('sha256').update(os.hostname()).digest('hex').slice(0, 8);
const REVERT_DIR = `aldine-revert-${HOST}-`;
const COPIES_DIR = `files-${HOST}-`;
/** Whether the process that made `dir` is gone. */
function leftBehind(dir: string, pid: number): boolean {
  if (!pid) return false;
  // In a container the server has the same number after every start.
  if (pid === process.pid) return fs.lstatSync(dir).ctimeMs < startedAt;
  try { process.kill(pid, 0); return false; } catch (err) { return (err as NodeJS.ErrnoException).code === 'ESRCH'; }
}
/** The copies of a take-back of this project that was killed: a full disk needs their room. */
export function dropCopies(id: string): void {
  let names: string[] = [];
  try { names = fs.readdirSync(pendingDir).filter((n) => n.startsWith(COPIES_DIR)); } catch { return; }
  for (const name of names) {
    const [pid, of] = name.slice(COPIES_DIR.length).split('-');
    const dir = path.join(pendingDir, name);
    try { if (of === id && leftBehind(dir, Number(pid))) fs.rmSync(dir, { recursive: true, force: true }); } catch { /* goes after an hour */ }
  }
}

/** For the start: the folders of reverts whose server was killed. */
export function dropRevertFolders(): void {
  let names: string[] = [];
  try { names = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith(REVERT_DIR)); } catch { return; }
  for (const name of names) {
    const dir = path.join(os.tmpdir(), name);
    const pid = Number(name.slice(REVERT_DIR.length).split('-')[0]);
    try {
      if (!leftBehind(dir, pid)) continue;
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (err) { console.warn(`[git] could not remove ${dir}: ${(err as Error).message}`); }
  }
}

/**
 * The tree `git revert` makes of `head`. It runs in a repository of its own
 * that shares only the objects, with no files but the ones it writes and the
 * .gitattributes, which say how each file merges, so that neither a conflict
 * nor a kill leaves anything in the person's. Without
 * `tree` it did not go through, and `at` is the commit a later edit overlaps.
 */
async function revertedTree(dir: string, head: string, hashes: string[], merges: boolean): Promise<{ tree?: string; at?: string }> {
  const [format, objects, attributes] = (await gitPlumb(dir, ['rev-parse', '--show-object-format', '--git-path', 'objects', '--git-path', 'info/attributes'])).trim().split('\n');
  const own = await fs.promises.mkdtemp(path.join(os.tmpdir(), `${REVERT_DIR}${process.pid}-`));
  const run = (args: string[], input?: string) => gitPlumb(own, ['-c', 'core.symlinks=false', ...args], { env: { GIT_OBJECT_DIRECTORY: path.resolve(dir, objects) }, input });
  try {
    await run(['init', '-q', `--object-format=${format}`]);
    fs.writeFileSync(path.join(own, '.git', 'HEAD'), `${head}\n`);
    await run(['read-tree', head]);
    const local = path.resolve(dir, attributes);
    if (fs.lstatSync(local, { throwIfNoEntry: false })?.isFile()) {
      fs.mkdirSync(path.join(own, '.git', 'info'), { recursive: true });
      fs.copyFileSync(local, path.join(own, '.git', 'info', 'attributes'));
    }
    const listed = await run(['ls-files', '-z', '--', ':(glob)**/.gitattributes']);
    if (listed) await run(['checkout-index', '-f', '-u', '-z', '--stdin'], listed);
    try { await run(['revert', '--no-commit', ...(merges ? ['-m', '1'] : []), ...hashes]); } catch {
      let at = '';
      try { at = fs.readFileSync(path.join(own, '.git', 'REVERT_HEAD'), 'utf8').trim(); } catch { /* it stopped before the first */ }
      return { at };
    }
    return { tree: (await run(['write-tree'])).trim() };
  } finally { await fs.promises.rm(own, { recursive: true, force: true }); }
}

/** Commits `tree` on a branch whose head is `parents[0]`, and brings its files there. */
async function commitTreeHeld(id: string, branch: string, tree: string, parents: string[], message: string, author?: CommitAuthor): Promise<string> {
  const hash = await commitTree(await ensureWorktree(id, branch), tree, parents, message, author);
  await fastForwardHeld(id, hash, await changedBetween(id, parents[0], hash), branch);
  return hash;
}

async function commitTree(dir: string, tree: string, parents: string[], message: string, author?: CommitAuthor): Promise<string> {
  return (await gitPlumb(dir, ['commit-tree', tree, ...parents.flatMap((p) => ['-p', p]), '-m', stripAttestation(message)], { env: authorEnv(author) })).trim();
}

/** Past this a file is taken back whole or not at all. */
const BY_WORDS_MAX = 2 * 1024 * 1024;

/** The files of a commit; none when there is no such commit (the parent of the first one). */
async function filesAt(dir: string, rev: string): Promise<Map<string, Blob>> {
  const files = new Map<string, Blob>();
  const hash = await gitPlumb(dir, ['rev-parse', '-q', '--verify', rev]).then((s) => s.trim(), () => '');
  if (hash) for (const rec of (await gitPlumb(dir, ['ls-tree', '-r', '-z', hash])).split('\0')) {
    const m = /^(\d{6}) \S+ ([0-9a-f]+)\t(.*)$/s.exec(rec);
    if (m) files.set(m[3], { mode: m[1], oid: m[2] });
  }
  return files;
}

/** What each commit changed against its first parent, renames found. */
async function fileChanges(dir: string, hash: string): Promise<FileChange[]> {
  const parent = await gitPlumb(dir, ['rev-parse', '-q', '--verify', `${hash}^1`]).then((s) => s.trim(), () => '');
  const base = parent || (await gitPlumb(dir, ['hash-object', '-t', 'tree', '--stdin'])).trim();
  const f = (await gitPlumb(dir, ['diff-tree', '-r', '-M', '-z', '--raw', '--no-abbrev', base, hash])).split('\0');
  const out: FileChange[] = [];
  for (let i = 0; i + 1 < f.length;) {
    const [m1, m2, o1, o2, status] = f[i].replace(/^:/, '').split(' ');
    const renamed = status[0] === 'R';
    const from = f[i + 1], to = renamed ? f[i + 2] : from;
    i += renamed ? 3 : 2;
    const before = /^0+$/.test(o1) ? null : { mode: m1, oid: o1 }, after = /^0+$/.test(o2) ? null : { mode: m2, oid: o2 };
    out.push({ key: `${hash}\0${to}`, from: before && from, to: after && to, before, after });
  }
  return out;
}

/** What taking `hashes` back, newest first, would do to the files of HEAD. Writes nothing. */
async function revertByWords(dir: string, hashes: string[], whole: (path: string) => boolean = () => false): Promise<RevertPlan> {
  const head = await filesAt(dir, 'HEAD');
  /** null: not text, or too much of it. */
  const textOf = async ({ mode, oid }: Draft): Promise<string | null> => {
    if (!oid || !mode.startsWith('100') || Number(await gitPlumb(dir, ['cat-file', '-s', oid])) > BY_WORDS_MAX) return null;
    const s = await gitPlumb(dir, ['cat-file', 'blob', oid]);
    return /[\0\ufffd]/.test(s) ? null : s;
  };

  const commits: Array<{ hash: string; changes: FileChange[] }> = [];
  for (const hash of hashes) commits.push({ hash, changes: await fileChanges(dir, hash) });
  const renames = new Map<string, Promise<Map<string, string>>>();
  const renamedSince = (hash: string) => {
    let r = renames.get(hash);
    if (!r) {
      r = gitPlumb(dir, ['diff-tree', '-r', '-M', '--diff-filter=R', '--name-status', '-z', hash, 'HEAD'])
        .then((out) => { const f = out.split('\0'), m = new Map<string, string>(); for (let i = 0; i + 2 < f.length; i += 3) m.set(f[i + 1], f[i + 2]); return m; });
      renames.set(hash, r);
    }
    return r;
  };
  const found = await filesAt(dir, `${hashes[hashes.length - 1]}^1`);
  return planRevertInWorker({ head, found, commits, textOf, renamedSince, whole });
}

/** Commits `files` (null: removed) on top of HEAD and brings the checkout there. */
async function commitFilesHeld(id: string, branch: string, files: Map<string, Draft | null>, message: string, author?: CommitAuthor): Promise<string> {
  const dir = await ensureWorktree(id, branch);
  const head = await branchHead(id, branch);
  const removed: string[] = [], put: string[] = [];
  for (const [p, d] of files) {
    if (!d) { removed.push(`0 ${'0'.repeat(head.length)}\t${p}\0`); continue; }
    const oid = d.oid ?? (await gitPlumb(dir, ['hash-object', '-w', '--stdin'], { input: d.text! })).trim();
    put.push(`${d.mode} ${oid}\t${p}\0`);
  }
  const index = path.join(os.tmpdir(), `aldine-index-${crypto.randomBytes(8).toString('hex')}`);
  const env = { GIT_INDEX_FILE: index };
  try {
    await gitPlumb(dir, ['read-tree', head], { env });
    await gitPlumb(dir, ['update-index', '-z', '--index-info'], { env, input: [...removed, ...put].join('') });
    const tree = (await gitPlumb(dir, ['write-tree'], { env })).trim();
    return await commitTreeHeld(id, branch, tree, [head], message, author);
  } finally {
    fs.rmSync(index, { force: true });
  }
}

/** Author name of each commit, in the order given (a hash that does not
 *  resolve is skipped). Used to tell a revert of Claude's work from one of a
 *  human's, which the revert route reports as a success metric. */
export async function commitAuthors(id: string, hashes: string[]): Promise<string[]> {
  if (!hashes.length || hashes.some((h) => !/^[0-9a-f]{4,40}$/.test(h))) throw new Error('bad commit hash');
  const raw = await git(repoDir(id)).raw(['show', '-s', '--format=%an', ...hashes]).catch(() => '');
  return raw.split('\n').map((l) => l.trim()).filter(Boolean);
}

/** Commits on `branch` after `hash`, and the files changed since it other than `ignore`. */
export async function changesSince(id: string, branch: string, hash: string, ignore: string[] = []): Promise<{ commits: number; files: number } | null> {
  if (!/^[0-9a-f]{40}$/.test(hash) || !BRANCH_RE.test(branch) || branch.includes('..')) return null;
  const g = git(repoDir(id));
  try {
    const commits = Number((await g.raw(['rev-list', '--count', `${hash}..refs/heads/${branch}`])).trim()) || 0;
    const names = (await g.raw(['diff', '--name-only', hash, `refs/heads/${branch}`, '--'])).split('\n').map((l) => l.trim()).filter((f) => f && !ignore.includes(f));
    return { commits, files: names.length };
  } catch { return null; }
}

/** The newest commits on `branch` that changed `file` and carry an attestation trailer, with the lines they added there. */
export async function attestedCommits(id: string, branch: string, file: string, limit: number): Promise<Array<{ hash: string; time: number; subject: string; added: string[] }>> {
  if (!BRANCH_RE.test(branch) || branch.includes('..')) return [];
  const g = git(repoDir(id));
  const raw = await g.raw(['--literal-pathspecs', 'log', `-${limit}`, '--format=%H%x1f%ct%x1f%s', '--grep=^Aldine-Attested-by:', `refs/heads/${branch}`, '--', file]).catch(() => '');
  const out: Array<{ hash: string; time: number; subject: string; added: string[] }> = [];
  for (const line of raw.split('\n')) {
    const [hash, time, subject] = line.split('\x1f');
    if (!/^[0-9a-f]{40}$/.test(hash ?? '')) continue;
    const diff = await g.raw(['--literal-pathspecs', 'show', '--format=', '--unified=0', '--no-color', hash, '--', file]).catch(() => '');
    const added = diff.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => l.slice(1).replace(/\r$/, '')).slice(0, 20);
    out.push({ hash, time: Number(time) || 0, subject: subject ?? '', added });
  }
  return out;
}

/** The paths a commit changed (for a merge, against its first parent). */
export async function pathsOfCommit(id: string, hash: string): Promise<string[]> {
  if (!/^[0-9a-f]{4,40}$/.test(hash)) return [];
  const raw = await git(repoDir(id)).raw(['show', '-m', '--first-parent', '--name-only', '--format=', hash, '--']).catch(() => '');
  return raw.split('\n').map((l) => l.trim()).filter(Boolean);
}

export interface CommitDetails { tree: string; parent: string; time: number; message: string }

/** Tree, first parent, committer time (seconds) and full message of each commit, by hash. */
export async function commitDetails(id: string, hashes: string[]): Promise<Map<string, CommitDetails>> {
  const out = new Map<string, CommitDetails>();
  const want = [...new Set(hashes)].filter((h) => /^[0-9a-f]{40}$/.test(h));
  for (let i = 0; i < want.length; i += 200) {
    const raw = await git(repoDir(id)).raw(['show', '-s', '--no-walk=unsorted', '--format=%H%x1f%T%x1f%P%x1f%ct%x1f%B%x1e', ...want.slice(i, i + 200)]).catch(() => '');
    for (const rec of raw.split('\x1e')) {
      const f = rec.replace(/^\n+/, '').split('\x1f');
      if (f.length < 5 || !/^[0-9a-f]{40}$/.test(f[0])) continue;
      out.set(f[0], { tree: f[1], parent: f[2].split(' ')[0] ?? '', time: Number(f[3]) || 0, message: f.slice(4).join('\x1f') });
    }
  }
  return out;
}

/** Unified patch for a single commit (handles root commits, which have no parent).
 *  A merge shows what it brought into its branch, against the first parent:
 *  git's default combined diff is empty for a merge without conflicts. */
export async function commitDiff(id: string, hash: string): Promise<{ patch: string; stat: string }> {
  if (!/^[0-9a-f]{4,40}$/.test(hash)) throw new Error('bad commit hash');
  const g = git(repoDir(id));
  const patch = await g.raw(['show', '-m', '--first-parent', hash, '--no-color', '--pretty=format:', '--']);
  const stat = await g.raw(['show', '-m', '--first-parent', hash, '--no-color', '--stat', '--pretty=format:', '--']);
  return { patch: patch.replace(/^\n+/, ''), stat: stat.replace(/^\n+/, '') };
}

// ---------- remote sync (GitHub, GitLab) ----------
// SECURITY: the projects dir is shared with the compiler, so the auth token must
// never land in .git/config. We pass a tokenized URL inline per network op and
// keep only a credential-free URL as `origin`.

/** Strip any `user:token@` credentials from an http(s) URL (or from every URL in a message). */
export function stripCreds(url: string): string {
  return url.replace(/(https?:\/\/)[^@/\s]+@/gi, '$1');
}

/**
 * git echoes the URL it was given, token included, in transport and auth
 * failures. Every network op below rethrows through this so no caller can
 * forward a credential in an error message, a toast or a log line.
 */
/** A git instance for network ops to `url`: redirects and addresses held
 *  as for the host's API (gitTransportConfig). */
async function remoteGit(dir: string, url: string, opts: Pick<Partial<SimpleGitOptions>, 'abort' | 'timeout'> = {}, stall = stallSeconds()) {
  return git(dir, [...await gitTransportConfig(url), 'http.lowSpeedLimit=1', `http.lowSpeedTime=${stall}`], opts);
}

/** How long a git host may send nothing before a transfer counts as dead. A
 *  large repository that keeps coming takes as long as it needs. */
export function stallSeconds(): number {
  const n = Number(process.env.GIT_STALL_SECONDS || 30);
  return Number.isInteger(n) && n > 0 ? n : 30;
}

/** `git fetch`. --progress makes git report while it transfers, so silence
 *  for twice the stall time means there is no connection: curl's own speed
 *  limit starts only once there is one. */
async function remoteFetch(id: string, url: string, args: string[]): Promise<void> {
  await scrubbed(async () => (await remoteGit(repoDir(id), url, { timeout: { block: stallSeconds() * 2000 } })).raw(['fetch', '--progress', ...args]));
}

async function scrubbed<T>(op: () => Promise<T>): Promise<T> {
  try { return await op(); }
  catch (err: any) {
    if (err && typeof err.message === 'string') {
      const clean = stripCreds(err.message);
      if (clean !== err.message) {
        const e = new Error(clean); e.name = err.name; throw e;
      }
    }
    throw err;
  }
}

/**
 * Put `user:token@` into an http(s) clone URL for one git network op. The
 * user name is what the host expects (`x-access-token` on GitHub, `oauth2` on
 * GitLab). Non-http URLs pass through unchanged: the tests clone `file://`.
 * The result is used inline and never written to .git/config.
 */
export function injectToken(cloneUrl: string, user: string, token: string): string {
  if (!/^https?:\/\//i.test(cloneUrl)) return cloneUrl;
  return stripCreds(cloneUrl).replace(/^(https?:\/\/)/i, `$1${encodeURIComponent(user)}:${encodeURIComponent(token)}@`);
}

/** The remote has no commit to start a project from. */
export class EmptyRepositoryError extends Error {
  constructor() { super('the repository has no commits'); }
}

/**
 * Clone a remote into a (new) project's repo dir. Aldine is main-centric, so the
 * checked-out default branch is renamed to `main` locally; the original name is
 * returned as `remoteBranch` for push/pull mapping. The token is scrubbed from origin.
 */
export async function cloneRepo(id: string, tokenUrl: string, opts: { signal?: AbortSignal } = {}): Promise<{ remoteBranch: string }> {
  const dir = repoDir(id);
  if (fs.existsSync(dir)) throw new Error('project already exists');
  fs.mkdirSync(projectsDir, { recursive: true });
  await scrubbed(async () => (await remoteGit(projectsDir, tokenUrl, opts.signal ? { abort: opts.signal } : {})).clone(tokenUrl, dir, ['--no-single-branch']));
  const g = git(dir);
  await g.remote(['set-url', 'origin', stripCreds(tokenUrl)]); // never persist the token
  await g.addConfig('user.name', 'Aldine');
  await g.addConfig('user.email', 'aldine@localhost');
  // git clones a repository without commits with a warning, not an error
  if (!(await g.raw(['rev-parse', '-q', '--verify', 'HEAD']).then((h) => h.trim(), () => ''))) throw new EmptyRepositoryError();
  const remoteBranch = (await g.raw(['rev-parse', '--abbrev-ref', 'HEAD'])).trim() || 'main';
  if (remoteBranch !== 'main') await g.raw(['branch', '-m', 'main']);
  ensureOutputExcluded(id); // cloned repos have no Aldine .gitignore; keep compile output out of their history
  return { remoteBranch };
}

/** Push local `main` (or `branch`) to the remote branch. Assumes commits already made.
 *  A refused push forgets the cached fetch too: the refusal is usually the
 *  host having moved on, which the next status poll must see. */
export async function pushToRemote(id: string, remoteBranch: string, tokenUrl: string, branch = 'main'): Promise<void> {
  if (!BRANCH_RE.test(remoteBranch)) throw new Error('bad branch name');
  // Four times as patient: the host says nothing while its hooks check the commits.
  try { await scrubbed(async () => (await remoteGit(repoDir(id), tokenUrl, {}, stallSeconds() * 4)).raw(['push', tokenUrl, `refs/heads/${branch}:refs/heads/${remoteBranch}`])); }
  finally { forgetRemoteStatus(id); }
}

/** Current HEAD commit hash of the project's main branch (cheap, local). */
export async function headCommit(id: string): Promise<string> {
  return (await git(repoDir(id)).revparse(['HEAD'])).trim();
}

// remoteStatus fetches into a ref per remote branch, never FETCH_HEAD, so a status
// poll needs no repo lock and cannot change what a concurrent pull or reset
// merges. Editors poll it, so one fetch per project, branch and credential
// serves everyone for REMOTE_STATUS_TTL_MS; the counts are recomputed locally
// on every call, so a local commit shows at once.
const statusRef = (remoteBranch: string) => `refs/aldine/status-${crypto.createHash('sha1').update(remoteBranch).digest('hex').slice(0, 16)}`;
/** A status is not worth a longer wait: the last known counts serve instead. */
const STATUS_WAIT_MS = 4000;
const REMOTE_STATUS_TTL_MS = Number(process.env.REMOTE_STATUS_TTL_MS ?? 30_000);
const statusFetches = new Map<string, { at: number; done: Promise<void>; ok?: true }>();

/** Drop cached fetches for a project: its remote moved under us (push, pull, reset). */
export function forgetRemoteStatus(id: string): void {
  for (const k of statusFetches.keys()) if (k.startsWith(`${id}\0`)) statusFetches.delete(k);
}

/** How many commits local `main` is ahead/behind the remote branch (fetches at most once per TTL).
 *  `sharedMs`: a fetch that worked within that time serves, whoever's token it used.
 *  `stale`: the host has not answered yet, and the counts are from the last time it did. */
export async function remoteStatus(id: string, remoteBranch: string, tokenUrl: string, { sharedMs = 0 }: { sharedMs?: number } = {}): Promise<{ ahead: number; behind: number; stale?: true }> {
  if (!BRANCH_RE.test(remoteBranch)) throw new Error('bad branch name');
  const shared = sharedMs > 0 && [...statusFetches].some(([k, f]) => k.startsWith(`${id}\0${remoteBranch}\0`) && f.ok && Date.now() - f.at <= sharedMs);
  if (shared) return countStatus(id, remoteBranch);
  const f = fetchStatus(id, remoteBranch, tokenUrl, REMOTE_STATUS_TTL_MS);
  let timer: NodeJS.Timeout | undefined;
  // Counted from the start of the fetch: who asks later while it hangs is answered at once.
  const late = new Promise<true>((r) => { timer = setTimeout(() => r(true), Math.max(0, f.at + STATUS_WAIT_MS - Date.now())); });
  try {
    if (!(await Promise.race([f.done.then(() => false), late]))) return await countStatus(id, remoteBranch);
  } finally { clearTimeout(timer); }
  const known = await git(repoDir(id)).raw(['rev-parse', '-q', '--verify', statusRef(remoteBranch)]).then((o) => !!o.trim(), () => false);
  if (!known) throw new Error('no answer in time');
  return { ...(await countStatus(id, remoteBranch)), stale: true };
}

/** Fetch now, whatever is cached, and say where both sides stand. `tip` is
 *  the remote branch's commit, in this repository from here on. */
export async function pollRemote(id: string, remoteBranch: string, tokenUrl: string): Promise<{ ahead: number; behind: number; tip: string; head: string }> {
  if (!BRANCH_RE.test(remoteBranch)) throw new Error('bad branch name');
  const tip = await fetchTip(id, remoteBranch, tokenUrl);
  return { ...(await countStatus(id, remoteBranch)), tip, head: await branchHead(id, 'main') };
}

/** Fetch the remote branch and return its commit. Needs no repo lock, so a
 *  host that takes its time keeps nobody else waiting. */
export async function fetchTip(id: string, remoteBranch: string, tokenUrl: string): Promise<string> {
  if (!BRANCH_RE.test(remoteBranch)) throw new Error('bad branch name');
  await fetchStatus(id, remoteBranch, tokenUrl, 0).done;
  return (await git(repoDir(id)).revparse([statusRef(remoteBranch)])).trim();
}

/** The commit the remote branch is at, asked without fetching anything: one
 *  request and one process. */
export async function remoteTip(id: string, remoteBranch: string, tokenUrl: string): Promise<string> {
  if (!BRANCH_RE.test(remoteBranch)) throw new Error('bad branch name');
  const ref = `refs/heads/${remoteBranch}`;
  let out = '';
  await scrubbed(async () => { out = await (await remoteGit(repoDir(id), tokenUrl, { timeout: { block: stallSeconds() * 2000 } })).raw(['ls-remote', tokenUrl, ref]); });
  const tip = out.split('\n').map((l) => l.split('\t')).find(([, name]) => name?.trim() === ref)?.[0] ?? '';
  if (!/^[0-9a-f]{40}$/.test(tip)) throw new Error(`couldn't find remote ref ${ref}`); // as fetch words it
  return tip;
}

async function countStatus(id: string, remoteBranch: string): Promise<{ ahead: number; behind: number }> {
  const g = git(repoDir(id));
  const ref = statusRef(remoteBranch);
  const ahead = Number((await g.raw(['rev-list', '--count', `${ref}..refs/heads/main`])).trim()) || 0;
  const behind = Number((await g.raw(['rev-list', '--count', `refs/heads/main..${ref}`])).trim()) || 0;
  return { ahead, behind };
}

function fetchStatus(id: string, remoteBranch: string, tokenUrl: string, maxAgeMs: number): { at: number; done: Promise<void> } {
  const key = `${id}\0${remoteBranch}\0${tokenUrl}`;
  let f = statusFetches.get(key);
  if (!f || Date.now() - f.at > maxAgeMs) {
    const fetch = async () => { await dropStaleLocks(id); return remoteFetch(id, tokenUrl, ['--no-write-fetch-head', tokenUrl, `+refs/heads/${remoteBranch}:${statusRef(remoteBranch)}`]); };
    // Another fetch may move the ref under this one, which then refuses to.
    f = { at: Date.now(), done: fetch().catch((err) => { if (/cannot lock ref|unable to update local ref/i.test(String(err?.message))) return fetch(); throw err; }) };
    const mine = f;
    statusFetches.set(key, mine);
    mine.done.then(() => { mine.ok = true; }, () => { if (statusFetches.get(key) === mine) statusFetches.delete(key); });
  }
  return f;
}

/** `base`, else `base-2`, `base-3`…: the first name neither a branch nor a
 *  leftover worktree directory uses. Read-only. */
export async function freeBranchName(id: string, base: string): Promise<string> {
  const taken = new Set((await git(repoDir(id)).raw(['for-each-ref', '--format=%(refname:short)', 'refs/heads'])).split('\n').map((l) => l.trim()));
  let name = base;
  for (let n = 2; taken.has(name) || fs.existsSync(branchDir(id, name)); n++) name = `${base}-${n}`;
  return name;
}

/**
 * Reset main to `tip`, first saving it as a local branch named `keepAs`
 * (`keepAs-2`, `keepAs-3`… when taken) when it holds commits `tip` lacks. The
 * branch is never pushed: it stays on this server, where the branch menu
 * lists it. `kept` is null when there was nothing to keep. Uncommitted edits
 * are not kept: commit them first.
 */
export async function resetMainHeld(id: string, tip: string, keepAs: string | null): Promise<{ changed: boolean; kept: string | null }> {
  if (keepAs !== null && (!BRANCH_RE.test(keepAs) || keepAs.includes('..') || keepAs === 'main')) throw new Error('bad branch name');
  const g = git(repoDir(id));
  const head = () => g.raw(['rev-parse', '-q', '--verify', 'HEAD']).then((h) => h.trim(), () => '');
  const before = await head();
  const lost = before ? await untrackedAmong(id, await changedBetween(id, before, tip)) : [];
  if (lost.length) throw new InTheWayError(lost);
  let kept: string | null = null;
  if (keepAs && before) {
    const own = Number((await g.raw(['rev-list', '--count', `${tip}..refs/heads/main`])).trim()) || 0;
    if (own > 0) {
      kept = await freeBranchName(id, keepAs);
      // With its worktree, like createBranch: file routes read the worktree and never add one.
      const dir = branchDir(id, kept);
      fs.mkdirSync(path.dirname(dir), { recursive: true });
      await g.raw(['worktree', 'add', '-f', '-b', kept, dir, 'refs/heads/main']);
    }
  }
  const dirty = (await g.raw(['status', '--porcelain', '--untracked-files=no'])).trim() !== '';
  await noted(id, 'main', before, tip, async () => {
    await g.raw(['reset', '--hard', tip]);
    await fillForms(repoDir(id), before, tip);
  });
  return { changed: dirty || (await head()) !== before, kept };
}

/**
 * Fold every commit of `main` the remote branch lacks into one commit on top
 * of the remote's head, with the files as they are now. A host whose hooks
 * check each pushed commit (file types, sizes, secrets) refuses a history
 * that ever held a refused file, even after the file is deleted; the single
 * commit no longer holds it. When the files match the remote's, main simply
 * becomes the remote's head. The old history is first saved as the local
 * branch `keepAs` (never pushed). `null` from `combined` when there was
 * nothing to combine. Needs the remote head to be an ancestor of main:
 * newer commits on the host are pulled first. Commit edits first; others'
 * authorship goes into Co-authored-by trailers, an assistant's as
 * "ChatGPT (for Ada)" so the combined commit still says which assistant
 * wrote for whom.
 */
export async function combineUnpushed(id: string, remoteBranch: string, tokenUrl: string, keepAs: string, message: string, author?: CommitAuthor): Promise<{ combined: number; kept: string | null; hash: string | null; forked: string[]; diverged?: true }> {
  if (!BRANCH_RE.test(remoteBranch)) throw new Error('bad branch name');
  if (!BRANCH_RE.test(keepAs) || keepAs.includes('..') || keepAs === 'main') throw new Error('bad branch name');
  forgetRemoteStatus(id);
  return withRepoLock(id, async () => {
    const g = git(repoDir(id));
    await remoteFetch(id, tokenUrl, [tokenUrl, remoteBranch]);
    const remote = (await g.raw(['rev-parse', 'FETCH_HEAD'])).trim();
    // Exit codes are not read here: simple-git's raw() resolves a failing command that prints nothing.
    const onRemote = (await g.raw(['merge-base', remote, 'refs/heads/main']).catch(() => '')).trim() === remote;
    if (!onRemote) return { combined: 0, kept: null, hash: null, forked: [], diverged: true };
    const range = `${remote}..refs/heads/main`;
    const commits = (await g.raw(['rev-list', '--reverse', range])).split('\n').map((l) => l.trim()).filter(Boolean);
    const combined = commits.length;
    const old = (await g.raw(['rev-parse', 'refs/heads/main'])).trim();
    const same = (await g.raw(['diff', '--name-only', remote, old])).trim() === '';
    // One commit is already one: push it as it is, without a copy to keep.
    if (combined === 0 || (combined === 1 && !same)) return { combined, kept: null, hash: combined ? old : null, forked: [] };
    // Local branches started inside the range still carry its commits; merging one into main brings them back.
    const forked = (await g.raw(['for-each-ref', '--format=%(refname:short)', '--contains', commits[0], 'refs/heads']))
      .split('\n').map((l) => l.trim()).filter((b) => b && b !== 'main');
    const authors = combinedAuthors(await g.raw(['log', `--format=%x1E%an%x1F%ae%x1F${REQUESTER_FORMAT}%x1F${COMBINE_CLIENT_FORMAT}%x1F${COMBINE_COAUTHOR_FORMAT}`, range]));
    const kept = await freeBranchName(id, keepAs);
    const dir = branchDir(id, kept);
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    await g.raw(['worktree', 'add', '-f', '-b', kept, dir, old]);
    try {
      let hash: string | null = null;
      if (!same) {
        const me = author && authorName(author) ? authorIdent(author) : null;
        const others = [...new Set(authors)].filter((a) => !/^Aldine </.test(a) && (!me || a !== `${me.name} <${me.email}>`));
        const trailers = others.length ? `\n\n${others.map((a) => `Co-authored-by: ${a}`).join('\n')}` : '';
        hash = await commitTree(repoDir(id), `${old}^{tree}`, [remote], `${message}${trailers}`, author);
      }
      // The files are the same before and after, so the branch moves in one step.
      await gitPlumb(repoDir(id), ['update-ref', '-m', 'combine', 'refs/heads/main', hash ?? remote, old]);
      return { combined, kept, hash, forked };
    } catch (err) {
      await g.raw(['worktree', 'remove', '--force', dir]).catch(() => {});
      await g.raw(['branch', '-D', kept]).catch(() => {});
      throw err;
    }
  });
}

const COMBINE_CLIENT_FORMAT = `%(trailers:key=${AGENT_CLIENT_TRAILER},valueonly,separator=%x2C )`;
const COMBINE_COAUTHOR_FORMAT = '%(trailers:key=Co-authored-by,valueonly,separator=%x1D)';

/** Everyone who wrote in `git log` records of the combine format, as
 *  Co-authored-by values. The combined commit has one author, so an
 *  assistant commit's On-behalf-of and Agent-client move into its
 *  co-author name: "ChatGPT (for Ada) <assistant@aldine.local>". */
export function combinedAuthors(raw: string): string[] {
  const out: string[] = [];
  for (const rec of raw.split('\x1e')) {
    const [name = '', email = '', onBehalfOf = '', client = '', coAuthors = ''] = rec.split('\x1f').map((v) => v.trim());
    if (!name) continue;
    if (isAgentAuthor(name)) {
      const label = `${agentClientName(client) || AGENT_COMMIT_AUTHOR}${onBehalfOf ? ` (for ${onBehalfOf.replace(/[<>]/g, '')})` : ''}`;
      out.push(`${label} <${email}>`);
    } else out.push(`${name} <${email}>`);
    out.push(...coAuthors.split('\x1d').map((v) => v.trim()).filter(Boolean));
  }
  return out;
}

/** What taking `tip` into main comes to: nothing to do, conflicts, or the
 *  commit main would move to and the paths that differ there. */
export type MergePlan =
  | { kind: 'current' }
  | { kind: 'conflict'; conflicts: string[] }
  | { kind: 'merge'; from: string; target: string; changed: string[] };

/**
 * Merge `tip` into main in the object store only. Neither a conflict nor a
 * process killed half-way leaves markers in a file, where the next autosave
 * would commit them. `from` names the source in the merge commit's title,
 * `author` the person who asked for it, if one did.
 */
export async function planMergeHeld(id: string, tip: string, from: string, author?: CommitAuthor): Promise<MergePlan> {
  const dir = repoDir(id);
  const g = git(dir);
  const main = (await g.revparse(['refs/heads/main'])).trim();
  const base = (await g.raw(['merge-base', main, tip]).catch(() => '')).trim();
  if (base === tip) return { kind: 'current' };
  let target = tip;
  if (base !== main) {
    const [tree, ...conflicts] = await mergeTree(dir, main, tip);
    if (conflicts.length) return { kind: 'conflict', conflicts: [...new Set(conflicts)] };
    target = (await gitPlumb(dir, ['commit-tree', tree, '-p', main, '-p', tip, '-m', `Merge ${from}`], { env: authorEnv(author) })).trim();
  }
  return { kind: 'merge', from: main, target, changed: await changedBetween(id, main, target) };
}

/** Paths that differ between two commits, both names of a renamed file. */
export async function changedBetween(id: string, a: string, b: string): Promise<string[]> {
  return (await git(repoDir(id)).raw(['diff', '--name-only', '--no-renames', '-z', a, b])).split('\0').filter(Boolean);
}

/** The name a file that is no longer on the branch has now, by git's own
 *  rename detection; null when git shows none or `ok` refuses it. */
export async function renamedTo(id: string, branch: string, rel: string, ok: (path: string) => boolean): Promise<string | null> {
  const dir = repoDir(id);
  try {
    for (let name = rel, steps = 0; steps < 10; steps++) {
      const commit = (await gitPlumb(dir, ['--literal-pathspecs', 'log', '-1', '--format=%H', '--diff-filter=D', '--no-renames', `refs/heads/${branch}`, '--', name])).trim();
      if (!commit) return null;
      const out = (await gitPlumb(dir, ['diff-tree', '-r', '-M', '--diff-filter=R', '--name-status', '-z', `${commit}^`, commit])).split('\0');
      const at = out.findIndex((f, i) => i % 3 === 1 && f === name);
      if (at < 0) return null;
      name = out[at + 1];
      if (ok(name)) return name;
    }
  } catch { /* no history to read it from */ }
  return null;
}

/** `git merge-tree`: the merged tree, then the paths in conflict (exit status 1), if any. */
function mergeTree(dir: string, ours: string, theirs: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    try { assertGitSafe(dir); } catch (err) { reject(err); return; }
    execFile('git', [...gitHardeningArgs(), 'merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', ours, theirs], { cwd: dir, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      const out = stdout.split('\0').filter(Boolean);
      if (err && !(err.code === 1 && out.length > 1)) reject(new Error(String(stderr || err.message).trim()));
      else resolve(out);
    });
  });
}

/** Git would replace files no commit holds. The message says what to do. */
export class InTheWayError extends PlainError {
  constructor(readonly files: string[]) {
    super(`${files.slice(0, 3).join(', ')}${files.length > 3 ? ` and ${files.length - 3} more` : ''} ${files.length > 1 ? 'are' : 'is'} not in this project's history and would be replaced, so nothing was changed. Rename or delete ${files.length > 1 ? 'them' : 'it'} first.`);
  }
}

const OUTPUT_RE = /(^|\/)\.(aldine|papyr)-out(\/|$)/;

/** Files of a branch with a version no commit holds (edited, untracked or
 *  ignored; typeset output aside) that git would have to replace to change
 *  `paths`: the same path, a file where a path needs a folder, or what lies
 *  in a folder where a path needs a file. */
export async function uncommittedAmong(id: string, paths: string[], branch = 'main', only: 'all' | 'untracked' = 'all'): Promise<string[]> {
  if (!paths.length) return [];
  const out = await git(await ensureWorktree(id, branch)).raw(['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all', '--ignored']);
  const wanted = new Set(paths.map(nameKey));
  const folders = new Set<string>();
  for (const p of wanted) for (let i = p.lastIndexOf('/'); i > 0; i = p.lastIndexOf('/', i - 1)) folders.add(p.slice(0, i));
  const hits = out.split('\0').filter((l) => l && (only === 'all' || /^(\?\?|!!)/.test(l))).map((l) => l.slice(3).replace(/\/$/, '')).filter((listed) => {
    const d = nameKey(listed);
    if (OUTPUT_RE.test(d)) return false;
    if (wanted.has(d) || folders.has(d)) return true;
    for (let i = d.lastIndexOf('/'); i > 0; i = d.lastIndexOf('/', i - 1)) if (wanted.has(d.slice(0, i))) return true;
    return false;
  });
  const odd = hits.filter(hasOtherForms);
  if (!odd.length) return hits;
  const dir = await ensureWorktree(id, branch);
  const committed = await committedAs(dir, 'HEAD', odd);
  return hits.filter((p) => !committed.has(p));
}

/** The blob of every file of a commit, by path. */
async function blobsAt(dir: string, commit: string): Promise<Map<string, string>> {
  return new Map((await gitPlumb(dir, ['ls-tree', '-r', '-z', commit])).split('\0').filter(Boolean).map((l) => [l.slice(l.indexOf('\t') + 1), l.split(/[ \t]/, 3)[2]]));
}
/** The paths by nameKey. */
function byKey(paths: Iterable<string>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const p of paths) out.set(nameKey(p), [...(out.get(nameKey(p)) ?? []), p]);
  return out;
}

/** The blob each existing file would be. */
async function hashesOf(dir: string, files: string[]): Promise<Map<string, string>> {
  // hash-object reads a name per line, and one that starts with a quote as quoted.
  const line = (p: string) => (/^"|\n/.test(p) ? `"${p.replace(/["\\]/g, '\\$&').replace(/\n/g, '\\n')}"` : p);
  const hashes = files.length ? (await gitPlumb(dir, ['hash-object', '--stdin-paths'], { input: `${files.map(line).join('\n')}\n` })).trim().split('\n') : [];
  if (hashes.length !== files.length) throw new Error('git did not say what the files hold');
  return new Map(files.map((p, i) => [p, hashes[i]]));
}

/** Those of `paths` whose text `commit` holds under some form of their name. Git
 *  on macOS lists a file that a commit names decomposed as untracked, or as
 *  changed when the commit has both forms, with nothing edited. */
async function committedAs(dir: string, commit: string, paths: string[]): Promise<Set<string>> {
  const blobs = await blobsAt(dir, commit).catch(() => new Map<string, string>()); // no commit yet
  const forms = byKey(blobs.keys());
  const files = paths.filter((p) => forms.has(nameKey(p)) && fs.lstatSync(path.join(dir, p), { throwIfNoEntry: false })?.isFile());
  const hashes = await hashesOf(dir, files);
  return new Set(files.filter((p) => forms.get(nameKey(p))!.some((n) => blobs.get(n) === hashes.get(p))));
}
const untrackedAmong = (id: string, paths: string[]) => uncommittedAmong(id, paths, 'main', 'untracked');

/** Moves of a branch's files git is making right now, one file a project, for
 *  pull.finishPulls. In META_DIR: the compiler can write a project's .git, and
 *  this names commits the server checks out. */
export const runningDir = path.join(config.metaRoot, 'running-pulls');
/** Git changed nothing: an uncommitted file is where one has to go. */
export const IN_THE_WAY_RE = /would be overwritten|would lose untracked files/i;
/** Nor when another git holds the index. */
const LOCKED_RE = /Unable to create '[^\n]*\.lock'/;

/** The note says from here on that old versions are written straight into the
 *  project. One that is cut short then is not a text somebody shortened. */
function noteInPlace(id: string): void {
  const file = path.join(runningDir, `${id}.json`);
  replaceFileDurable(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), inPlace: true }));
}
function wroteInPlace(id: string): boolean {
  try { return JSON.parse(fs.readFileSync(path.join(runningDir, `${id}.json`), 'utf8')).inPlace === true; } catch { return false; }
}

export const KILLED = 'left by a git of this server that was killed';
/** The locks a take-back that failed with `err` left behind. */
export const locksOfTry = (id: string, since: number, err: unknown): Lock[] => (LOCKED_RE.test(String((err as Error)?.message)) ? [] : locksIn(id, since, Date.now() + 1));

/** Runs `move`, which brings `branch` and its files from one commit to another. */
async function noted<T>(id: string, branch: string, from: string, target: string, move: () => Promise<T>): Promise<T> {
  if (!from) return move(); // no commit to go back to
  const file = path.join(runningDir, `${id}.json`);
  fs.mkdirSync(runningDir, { recursive: true });
  replaceFileDurable(file, JSON.stringify({ from, target, branch }));
  const since = Date.now();
  try {
    const r = await move();
    fs.rmSync(file, { force: true });
    return r;
  } catch (err) {
    // Git can have been killed alone, or found no room.
    const said = String((err as Error)?.message);
    let failed: unknown;
    // Another git's lock would have been in the way of the move, so one from its time is its own.
    let locks = LOCKED_RE.test(said) ? [] : locksIn(id, since, Date.now() + 1);
    if (locks.length && await removeLocks(id, locks, KILLED)) locks = [];
    const tried = Date.now();
    const whole = IN_THE_WAY_RE.test(said) || LOCKED_RE.test(said) || await undoFastForwardHeld(id, from, target, branch).then(() => true, (e) => { failed = e; return false; });
    if (whole) fs.rmSync(file, { force: true });
    else if (cutOff) {
      const over = cutOff(id, branch, file, failed, [...locks, ...locksOfTry(id, tried, failed)]).finally(() => takingBack.delete(id));
      takingBack.set(id, over);
      await settledOrShut(id, 0);
    }
    throw err;
  }
}

/** One file on macOS that `from` and `target` name in two forms is in git's own
 *  way. It goes before the move, if `from` holds its text; the move, or taking
 *  it back after a kill, writes it again. Returns what puts it back when git
 *  refuses the move, which is not taken back. */
async function clearForms(dir: string, from: string, target: string, changed: string[]): Promise<() => void> {
  const forms = byKey(new Set([...(await blobsAt(dir, from)).keys(), ...(await blobsAt(dir, target)).keys()]));
  const twice = changed.filter((p) => hasOtherForms(p) && (forms.get(nameKey(p))?.length ?? 0) > 1);
  const gone: { abs: string; data: Buffer; mode: number }[] = [];
  if (twice.length) for (const p of await committedAs(dir, from, twice)) {
    const abs = safeJoin(dir, p);
    if (!fs.existsSync(abs)) continue; // went as its other form
    gone.push({ abs, data: fs.readFileSync(abs), mode: fs.statSync(abs).mode });
    fs.rmSync(abs);
  }
  return () => {
    for (const f of gone) if (!fs.existsSync(f.abs)) {
      fs.mkdirSync(path.dirname(f.abs), { recursive: true });
      writeProjectFile(f.abs, f.data);
      fs.chmodSync(f.abs, f.mode);
    }
  };
}
/** Writes the files of `target` that went from the disk with another form of their name. */
async function fillForms(dir: string, from: string, target: string): Promise<void> {
  if (!from) return;
  const changed = (await gitPlumb(dir, ['diff', '--name-only', '--no-renames', '-z', from, target])).split('\0').filter(hasOtherForms);
  if (!changed.length) return;
  const now = byKey((await blobsAt(dir, target)).keys()), before = byKey((await blobsAt(dir, from)).keys());
  const touched = new Set(changed.map(nameKey));
  const missing = [...touched].filter((k) => new Set([...(now.get(k) ?? []), ...(before.get(k) ?? [])]).size > 1)
    .flatMap((k) => now.get(k) ?? []).filter((p) => !fs.existsSync(path.join(dir, p)));
  if (missing.length) await checkoutFiles(dir, target, missing);
}
async function checkoutFiles(dir: string, commit: string, paths: string[]): Promise<void> {
  await gitPlumb(dir, ['-c', 'core.symlinks=false', '--literal-pathspecs', 'checkout', '-f', commit, '--pathspec-from-file=-', '--pathspec-file-nul'], { input: paths.join('\0') });
}

/** Move a branch and its files to `target`, a descendant of it. git refuses, and
 *  changes nothing, when that would overwrite an uncommitted file. */
export async function fastForwardHeld(id: string, target: string, changed: string[], branch = 'main'): Promise<void> {
  // Ignored files too, unless the host tracks typeset output, which is ours to replace.
  const keep = changed.some((p) => OUTPUT_RE.test(p)) ? [] : ['--no-overwrite-ignore'];
  const g = git(await ensureWorktree(id, branch));
  const from = await branchHead(id, branch);
  await noted(id, branch, from, target, async () => {
    const putBack = from && changed.some(hasOtherForms) ? await clearForms(await ensureWorktree(id, branch), from, target, changed) : null;
    try { await g.raw(['merge', '--ff-only', ...keep, target]); } catch (err) { putBack?.(); throw err; }
    if ((await branchHead(id, branch)) !== target) throw new Error(`${branch} could not be moved to the new version`);
    if (changed.some(hasOtherForms)) await fillForms(await ensureWorktree(id, branch), from, target);
  });
}

/** Whether the project has none of this name. Throws when git cannot tell. */
export async function noSuchCommit(id: string, hash: string): Promise<boolean> {
  return / missing$/.test((await gitPlumb(repoDir(id), ['cat-file', '--batch-check'], { input: `${hash}\n` })).trim());
}

/**
 * Undo a move from `from` to `target` that git was killed in: the branch has
 * not moved, but some of its files are the new version, are gone or are half
 * written, and the next save would commit that as somebody's edit. A file that
 * is none of these was written since, and stays, as does whatever lies where an
 * old file would have to go back. False when the branch moved, which git does last:
 * then the files are all there, but for one that went with another form of its name.
 */
export async function undoFastForwardHeld(id: string, from: string, target: string, branch = 'main'): Promise<boolean> {
  const head = await branchHead(id, branch);
  if (!head && await isBranch(id, branch)) throw new Error(`git did not say where ${branch} stands`);
  if (head !== from && head !== target) return false;
  const dir = await ensureWorktree(id, branch);
  if (head === target && head !== from) {
    await fillForms(dir, from, target);
    return false;
  }
  const [before, after] = await Promise.all([blobsAt(dir, from), blobsAt(dir, target)]);
  const olds = byKey(before.keys()), news = byKey(after.keys());
  // With each file all forms of its name that `from` has: they are one file on macOS.
  const theirs = [...new Set((await changedBetween(id, from, target)).filter((p) => !OUTPUT_RE.test(p)).flatMap((p) => [p, ...(olds.get(nameKey(p)) ?? [])]))];
  const isFile = (p: string) => { try { return fs.lstatSync(safeJoin(dir, p)).isFile(); } catch { return false; } };
  const present = theirs.filter(isFile);
  const onDisk = await hashesOf(dir, present);
  /** Whether the file is that version, or the beginning of it. */
  const isOf = async (names: Map<string, string[]>, blobs: Map<string, string>, p: string, now: string): Promise<boolean> => {
    for (const n of names.get(nameKey(p)) ?? []) {
      if (now === blobs.get(n)) return true;
      const file = fs.readFileSync(safeJoin(dir, p));
      if ((await blobAsWritten(dir, blobs.get(n)!, p)).subarray(0, file.length).equals(file)) return true;
    }
    return false;
  };
  const inPlace = wroteInPlace(id);
  const undo: string[] = [];
  for (const p of theirs) {
    const now = onDisk.get(p);
    if (now === before.get(p)) continue;
    if (now && !(await isOf(news, after, p, now)) && !(inPlace && await isOf(olds, before, p, now))) {
      console.warn(`[sync] ${id}: ${p} was changed since git was stopped, so it stays as it is`);
      continue;
    }
    undo.push(p);
  }
  for (const p of undo) if (!olds.has(nameKey(p)) && onDisk.has(p)) await fs.promises.rm(safeJoin(dir, p), { force: true });
  const stat = (p: string) => { try { return fs.lstatSync(path.join(dir, p)); } catch { return null; } };
  const holdsFiles = (p: string): boolean => fs.readdirSync(path.join(dir, p), { withFileTypes: true }).some((e) => !e.isDirectory() || holdsFiles(`${p}/${e.name}`));
  /** `checkout -f` would remove what is in the way of `p`, folders with all they hold. */
  const inTheWay = (p: string): boolean => {
    for (let i = p.indexOf('/'); i > 0; i = p.indexOf('/', i + 1)) { const s = stat(p.slice(0, i)); if (s && !s.isDirectory()) return true; }
    const s = stat(p);
    return !!s && (s.isDirectory() ? holdsFiles(p) : !onDisk.has(p));
  };
  const list = theirs.join('\0');
  if (list) await gitPlumb(dir, ['--literal-pathspecs', 'reset', '-q', from, '--pathspec-from-file=-', '--pathspec-file-nul'], { input: list });
  const broken = undo.filter((p) => before.has(p) && !inTheWay(p));
  if (broken.length) await swapInFiles(id, dir, from, broken);
  return true;
}

/** Writes files of `from`, which the index holds, each in one step: a kill in
 *  the middle would leave a beginning of the old version, and nothing could
 *  tell that from a text somebody shortened. */
async function swapInFiles(id: string, dir: string, from: string, paths: string[]): Promise<void> {
  const own = pendingFolder(`${COPIES_DIR}${process.pid}-${id}-`);
  const left = new Set(paths);
  try {
    const attributes = (p: string) => path.posix.basename(p) === '.gitattributes';
    // These first: they say how the others are written.
    for (const batch of [paths.filter(attributes), paths.filter((p) => !attributes(p))]) {
      if (!batch.length) continue;
      await gitPlumb(dir, ['-c', 'core.symlinks=false', 'checkout-index', '-f', `--prefix=${own}/`, '-z', '--stdin'], { input: `${batch.join('\0')}\0` });
      for (const p of batch) {
        const made = path.join(own, p), abs = safeJoin(dir, p);
        const st = fs.lstatSync(made, { throwIfNoEntry: false });
        if (st?.isDirectory()) fs.mkdirSync(abs, { recursive: true }); // a submodule
        else if (st) { // else it went as another form of its name
          fs.mkdirSync(path.dirname(abs), { recursive: true });
          if (fs.lstatSync(abs, { throwIfNoEntry: false })?.isDirectory()) fs.rmSync(abs, { recursive: true }); // holds no file
          fs.renameSync(made, abs);
        }
        left.delete(p);
      }
    }
  } catch (err) {
    // On a nearly full disk the old files do not fit beside the new ones they replace.
    if (!SWAP_UNSUPPORTED.has((err as NodeJS.ErrnoException)?.code ?? '') && !/unable to write file/i.test(String((err as Error)?.message))) throw err;
    await fs.promises.rm(own, { recursive: true, force: true });
    noteInPlace(id);
    await checkoutFiles(dir, from, [...left]);
  } finally { await fs.promises.rm(own, { recursive: true, force: true }); }
  await gitPlumb(dir, ['update-index', '-q', '--refresh']).catch(() => {}); // it says so when other files differ
}

/** A blob as a checkout writes it to `rel`, line endings included. By its id: git
 *  on macOS composes a name it is given, and the commit may hold it decomposed. */
function blobAsWritten(dir: string, blob: string, rel: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try { assertGitSafe(dir); } catch (err) { reject(err); return; }
    execFile('git', [...gitHardeningArgs(), 'cat-file', '--filters', `--path=${rel}`, blob], { cwd: dir, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 }, (err, out) => (err ? reject(err) : resolve(out)));
  });
}

/** As git words it; History recognises a merge by it. */
export const mergeSource = (remoteBranch: string, url: string) => `branch '${remoteBranch}' of ${stripCreds(url).replace(/\.git$/, '')}`;

/**
 * The branch's committed tree as a ZIP, straight from git: only tracked
 * files travel, never .git, build output or an editor's unflushed state —
 * callers flush and commit first so the archive matches what people see.
 * Flat, without a top folder: that is the shape Overleaf downloads have and
 * the shape the ZIP import expects back.
 */
export function archiveZip(id: string, branch: string, treeish: string = branch): Promise<Buffer> {
  if (!BRANCH_RE.test(branch)) return Promise.reject(new Error('bad branch name'));
  return new Promise((resolve, reject) => {
    try { assertGitSafe(repoDir(id)); } catch (err) { reject(err); return; }
    const child = spawn('git', [...gitHardeningArgs(), 'archive', '--format=zip', treeish], { cwd: repoDir(id) });
    const chunks: Buffer[] = [];
    let err = '';
    child.stdout.on('data', (c: Buffer) => chunks.push(c));
    child.stderr.on('data', (c: Buffer) => { err += c.toString(); });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(err.trim() || `git archive exited ${code}`))));
  });
}

/**
 * The branch's working tree as a tree object, for archiving a project whose
 * edits wait for a hand-made commit: written through a throwaway index, so
 * the branch's own index, refs and history stay untouched. Same file set as
 * a commit would take (.gitignore and the output exclude apply).
 */
export async function workingTreeId(id: string, branch: string): Promise<string> {
  const dir = await ensureWorktree(id, branch);
  await keepOutputOut(id, dir);
  const index = path.join(os.tmpdir(), `aldine-index-${crypto.randomUUID()}`);
  // core.symlinks=false as in store.git(): a link checked out as a plain file
  // keeps its link entry, as a commit records it.
  const run = (args: string[]) => new Promise<string>((resolve, reject) => {
    try { assertGitSafe(dir); } catch (err) { reject(err); return; }
    execFile('git', ['-c', 'core.symlinks=false', ...gitHardeningArgs(), ...args], { cwd: dir, env: { ...process.env, GIT_INDEX_FILE: index } }, (err, out, errOut) => (err ? reject(new Error(String(errOut).trim() || err.message)) : resolve(String(out).trim())));
  });
  try {
    await run(['read-tree', 'HEAD']);
    await run(['add', '-A']);
    for (const batch of await trackedThoughIgnored(dir)) await run(['--literal-pathspecs', 'add', '-f', '--', ...batch]);
    await run(['rm', '-r', '--cached', '--ignore-unmatch', '--quiet', '--', ...UNTRACKED_OUTPUT]);
    return await run(['write-tree']);
  } finally {
    fs.rmSync(index, { force: true });
  }
}
