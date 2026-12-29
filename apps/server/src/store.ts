import fs from 'node:fs';
import path from 'node:path';
import { isUtf8 } from 'node:buffer';
import { simpleGit, SimpleGit, type SimpleGitOptions } from 'simple-git';
import { projectsDir, worktreesDir } from './config.js';
import { assertGitSafe, GIT_HARDENING, GIT_HARDENING_KEYS } from './gitguard.js';
import { gitErrors } from './gitownership.js';
import { newId, nameKey, hasOtherForms, safeJoin, BRANCH_RE, PROJECT_ID_RE, BINARY_EXT_RE, isTextFile, NotUtf8Error, importPath, isHiddenPath, isHiddenName, latexEscape, invalidRootFile } from './util.js';
import { db } from './db/index.js';
import type { ProjectMeta, ProjectVisit, ProjectOpen, RemoteLink, Invitation } from './db/types.js';
import { normalizeMeta } from './sharelinks.js';
import { forgetProjectStorage, noteStorageChanged } from './storage.js';
import { forgetProjectKeptDocs } from './keptDocs.js';
import { forgetProjectMoved } from './movedFiles.js';
import { writeProjectFile } from './projectwrite.js';
import { assertSettled, giveUpShut } from './rewriting.js';

export type { ProjectMeta, ProjectVisit, ProjectOpen, RemoteLink, Invitation } from './db/types.js';

export function repoDir(id: string): string {
  if (!PROJECT_ID_RE.test(id)) throw new Error('bad project id');
  return path.join(projectsDir, id);
}

/** Directory containing the checkout of a given branch. main lives in the repo dir; others get worktrees. */
export function branchDir(id: string, branch: string): string {
  if (!BRANCH_RE.test(branch) || branch.includes('..')) throw new Error('bad branch name');
  if (branch === 'main') return repoDir(id);
  // Flatten hierarchical names (feature/x) to a single dir segment so a branch
  // named "feature" can't collide with "feature/x"'s worktree parent.
  const safe = branch.replace(/[^A-Za-z0-9._-]/g, '__');
  return path.join(worktreesDir, id, safe);
}

/** core.symlinks=false on every command: a link in a cloned or pulled tree
 *  is checked out as a plain file holding the link's target, never as a link
 *  the server would follow. The tree entry keeps its link mode.
 *  simple-git 4 wants every config key outside its own safe list named in
 *  allowConfig; an unnamed one warns on stderr now and is refused in 5.
 *  Its environment guard also strips ambient GIT_* variables from every
 *  child: GIT_CEILING_DIRECTORIES (config.ts) must be let through, or a
 *  project dir that lost its repo lets git find an enclosing checkout and
 *  commit it as "aldine: autosave".
 *  GIT_HARDENING and assertGitSafe (gitguard.ts): the repository's own
 *  config and hooks are writable from the compiler. `extra`: more
 *  `key=value` settings for every command of this instance. */
export function git(dir: string, extra: string[] = [], opts: Pick<Partial<SimpleGitOptions>, 'abort'> = {}): SimpleGit {
  const g = simpleGit({ ...opts, baseDir: dir, config: ['core.symlinks=false', ...GIT_HARDENING, ...extra], allowConfig: ['core.symlinks', ...GIT_HARDENING_KEYS, ...extra.map((kv) => kv.slice(0, kv.indexOf('=')))], allowEnvironment: ['GIT_CEILING_DIRECTORIES'], errors: gitErrors(dir) });
  // The check runs right before each spawn, not once here: callers reuse one
  // instance for several commands, and the repository can change in between.
  // simple-git has no public per-command hook; its plugin store is what its
  // own options use. A throw there rejects that command only.
  const plugins = (g as unknown as { _plugins?: { append?: (type: string, action: (args: string[]) => string[]) => unknown } })._plugins;
  if (typeof plugins?.append !== 'function') throw new Error('simple-git has no plugin store: the per-command repository check cannot be installed');
  plugins.append('spawn.args', (args) => { assertGitSafe(dir); return args; });
  return g;
}

/** Throws 'project not found' when absent, preserving the try/catch semantics at call sites. */
export async function readMeta(id: string): Promise<ProjectMeta> {
  const m = await db().readMeta(id);
  if (!m) throw new Error('project not found');
  const meta = normalizeMeta(m);
  // As the file list has it, which this is compared with.
  return meta.rootFile && hasOtherForms(meta.rootFile) ? { ...meta, rootFile: listedName(id, 'main', meta.rootFile) } : meta;
}

/** Read, change and write one project's metadata with no write in between
 *  (DataStore.updateMeta), its share in the 1.17 shape. Throws 'project not
 *  found' when it is absent. */
export async function updateMeta(id: string, change: (meta: ProjectMeta) => ProjectMeta | null): Promise<ProjectMeta> {
  const m = await db().updateMeta(id, (raw) => change(normalizeMeta(raw)));
  if (!m) throw new Error('project not found');
  return normalizeMeta(m);
}

/** Stores a new project's metadata. For one that exists use updateMeta: this
 *  replaces the whole record, and with it whatever was saved since `meta` was read. */
export function writeMeta(meta: ProjectMeta): Promise<void> {
  return db().writeMeta(meta);
}

/** How far `userId` has been shown Claude's commits on one branch. */
export function getProjectVisit(userId: string, id: string, branch: string): Promise<ProjectVisit | null> {
  return db().getProjectVisit(userId, id, branch);
}

export function setProjectVisit(v: ProjectVisit): Promise<void> {
  return db().setProjectVisit(v);
}

/** One person's opens and removals across their project list. */
export function listProjectOpens(userId: string): Promise<ProjectOpen[]> {
  return db().listProjectOpens(userId);
}

export function getProjectOpen(userId: string, id: string): Promise<ProjectOpen | null> {
  return db().getProjectOpen(userId, id);
}

export function addShareEntry(id: string, entry: string): Promise<boolean> {
  return db().addShareEntry(id, entry);
}

export function setInvitation(inv: Invitation): Promise<void> {
  return db().setInvitation(inv);
}

export function getInvitation(id: string): Promise<Invitation | null> {
  return db().getInvitation(id);
}

export function listProjectInvitations(id: string): Promise<Invitation[]> {
  return db().listProjectInvitations(id);
}

export function listInvitationsTo(to: string[]): Promise<Invitation[]> {
  return db().listInvitationsTo(to);
}

export function settleInvitation(id: string, status: 'accepted' | 'declined' | 'withdrawn', at: string): Promise<boolean> {
  return db().settleInvitation(id, status, at);
}

export function updatePendingInvitation(id: string, fields: { expiresAt?: string; emailedAt?: string }): Promise<boolean> {
  return db().updatePendingInvitation(id, fields);
}

export function deleteInvitation(id: string): Promise<void> {
  return db().deleteInvitation(id);
}

export function setProjectOpen(o: ProjectOpen): Promise<void> {
  return db().setProjectOpen(o);
}

export function setProjectTags(userId: string, id: string, tags: string[]): Promise<void> {
  return db().setProjectTags(userId, id, tags);
}

export function deleteProjectOpen(userId: string, id: string): Promise<void> {
  return db().deleteProjectOpen(userId, id);
}

export function resetProjectOpenBranch(id: string, branch: string): Promise<void> {
  return db().resetProjectOpenBranch(id, branch);
}

export function listProjects(): Promise<ProjectMeta[]> {
  return db().listMeta().then((all) => all.map(normalizeMeta));
}

/** The project's remote link, reading the pre-GitLab `github` field as provider 'github'. */
export function remoteLink(meta: ProjectMeta): RemoteLink | null {
  if (meta.remote) return meta.remote;
  if (meta.github) return { provider: 'github', ...meta.github };
  return null;
}

/** Set (or clear, with null) the remote link. Drops the legacy `github` field: the next write migrates. */
export function setRemoteLink(meta: ProjectMeta, link: RemoteLink | null): void {
  if (link) meta.remote = link; else delete meta.remote;
  delete meta.github;
}

/** For a project that brings no .gitignore. Typeset output stays out of
 *  history whatever a project's own says: see ensureOutputExcluded. */
const DEFAULT_GITIGNORE = '.aldine-out/\n*.aux\n*.log\n*.out\n*.toc\n*.bbl\n*.bcf\n*.blg\n*.synctex.gz\n*.fls\n*.fdb_latexmk\n*.run.xml\n';

/** The metadata every new project starts from, however it is made. A project
 *  made elsewhere would lack `agentAccept` and pass for one from before the
 *  setting, in which assistants may accept suggestions. */
export function newProjectMeta(base: Pick<ProjectMeta, 'id' | 'name' | 'rootFile' | 'engine'>, ownerId?: string): ProjectMeta {
  const meta: ProjectMeta = { ...base, createdAt: new Date().toISOString(), agentAccept: false };
  if (ownerId) { meta.ownerId = ownerId; meta.share = { collaborators: [], links: [] }; }
  return meta;
}

/** `files` omitted seeds the default article; `{}` is a blank project (no
 *  files, rootFile '' until the first .tex appears). Keys are normalised like
 *  ZIP entries and may not reach `.git` or `.aldine*`: the initial commit runs
 *  git on the fresh repo, so a seeded `.git/config` would execute on the
 *  server. A rejected key or a failed write leaves no repo dir behind. */
export async function createProject(name: string, files?: Record<string, string | Buffer>, ownerId?: string, opts: { createdVia?: 'agent' } = {}): Promise<ProjectMeta> {
  const id = newId();
  const dir = repoDir(id);
  fs.mkdirSync(dir, { recursive: true });
  const seed = files ?? {
    'main.tex': DEFAULT_MAIN_TEX(name),
    'references.bib': DEFAULT_BIB,
  };
  const written: string[] = [];
  try {
    const g = await initRepo(dir);
    for (const [rel, content] of Object.entries(seed)) {
      const norm = importPath(rel);
      if (norm === null || isHiddenPath(norm)) throw new Error(`file path "${rel}" is not allowed`);
      // Templates seed Buffers (a logo or figure must not go through UTF-8);
      // user-supplied seeds are screened by seedError before they get here.
      if (typeof content !== 'string' && !Buffer.isBuffer(content)) throw new Error(`content of "${rel}" must be text or bytes`);
      const abs = safeJoin(dir, norm);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      writeProjectFile(abs, content);
      written.push(norm);
    }
    if (!written.includes('.gitignore')) writeProjectFile(path.join(dir, '.gitignore'), DEFAULT_GITIGNORE);
    // Forced when the files bring rules of their own, root or nested: whoever
    // wrote them had these files beside them, so one they name (a figure under
    // `*.pdf`, a .bbl) is meant to be there. Left out, it would be missing from
    // history, the ZIP download and other branches, and nothing would say so.
    // Under Aldine's rules alone, what they name is build output.
    const ownRules = written.some((f) => path.basename(f) === '.gitignore');
    await g.raw(['add', '-A', ...(ownRules ? ['-f'] : [])]);
    // A .bbl is build output only beside the .bib it was made from: without
    // one, or read by name, it holds the paper's references.
    const bbls = ownRules ? [] : written.filter((f) => /\.bbl$/i.test(f));
    if (bbls.length && (!written.some((f) => /\.bib$/i.test(f)) || Object.entries(seed).some(([f, c]) => /\.tex$/i.test(f) && /\.bbl\b/i.test(c.toString())))) {
      await g.raw(['--literal-pathspecs', 'add', '-f', '--', ...bbls]);
    }
    await g.commit('Initial commit');
  } catch (err) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw err;
  }

  const rootFile = written.includes('main.tex') ? 'main.tex' : written.find((f) => f.endsWith('.tex') && !invalidRootFile(f)) || '';
  const meta = newProjectMeta({ id, name, rootFile, engine: 'pdf' }, ownerId);
  if (opts.createdVia) meta.createdVia = opts.createdVia;
  await writeMeta(meta);
  return meta;
}

async function initRepo(dir: string): Promise<SimpleGit> {
  const g = git(dir);
  await g.init(['--initial-branch=main']);
  await g.addConfig('user.name', 'Aldine');
  await g.addConfig('user.email', 'aldine@localhost');
  return g;
}

/** Files the checkout `dir` tracks although a .gitignore names them, as far as
 *  they exist in `present`, in batches short enough for a command line. */
export async function trackedThoughIgnored(dir: string, present = dir): Promise<string[][]> {
  const all = (await git(dir).raw(['ls-files', '-z', '--cached', '--ignored', '--exclude-standard'])).split('\0')
    .filter((f) => f && !isHiddenPath(f) && fs.existsSync(path.join(present, f)));
  const batches: string[][] = [];
  for (let i = 0; i < all.length; i += 500) batches.push(all.slice(i, i + 500));
  return batches;
}

/** Largest source, in bytes of copied files, that Duplicate accepts. */
export const COPY_MAX_BYTES = Number(process.env.COPY_MAX_BYTES) > 0 ? Number(process.env.COPY_MAX_BYTES) : 256 * 1024 * 1024;
export class CopyTooLargeError extends Error {
  constructor() { super(`project is larger than ${Math.round(COPY_MAX_BYTES / (1024 * 1024))} MB`); }
}

/** Bytes of the files `keep` admits under `dir`; stops counting once past `limit`. */
function copySize(dir: string, keep: (abs: string) => boolean, limit: number): number {
  let total = 0;
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (total > limit) return;
      const abs = path.join(d, e.name);
      if (!keep(abs)) continue;
      if (e.isDirectory()) walk(abs);
      else if (e.isFile()) total += fs.statSync(abs).size;
    }
  };
  walk(dir);
  return total;
}

/**
 * A new project with the files of `source`'s main working tree, uncommitted
 * edits included, in one first commit: no history, remote, share settings,
 * Zotero link or build output. The typesetting settings come along, so the
 * copy builds the way the original does. What the source's owner lets
 * assistants do stays behind: the copy can have another owner. The tree is copied before the first
 * await: callers flush open documents and hold the source's repo lock, and
 * then the copy is one consistent state of it. Links are not copied.
 */
export async function copyProject(source: ProjectMeta, name: string, ownerId?: string): Promise<ProjectMeta> {
  const from = repoDir(source.id);
  const copied = (src: string) => {
    const rel = path.relative(from, src);
    return !rel || (!isHiddenPath(rel) && !fs.lstatSync(src).isSymbolicLink());
  };
  // The copy runs synchronously on the event loop; the cap bounds that stall.
  if (copySize(from, copied, COPY_MAX_BYTES) > COPY_MAX_BYTES) throw new CopyTooLargeError();
  const id = newId();
  const dir = repoDir(id);
  try {
    fs.cpSync(from, dir, { recursive: true, filter: copied });
    const g = await initRepo(dir);
    await g.add(['-A']);
    for (const batch of await trackedThoughIgnored(from, dir)) await g.raw(['--literal-pathspecs', 'add', '-f', '--', ...batch]);
    await g.raw(['commit', '--allow-empty', '-m', 'Initial commit']);
  } catch (err) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw err;
  }
  const meta = newProjectMeta({ id, name, rootFile: source.rootFile, engine: source.engine }, ownerId);
  if (source.stopOnFirstError !== undefined) meta.stopOnFirstError = source.stopOnFirstError;
  if (source.manualCommits !== undefined) meta.manualCommits = source.manualCommits;
  await writeMeta(meta);
  return meta;
}

/**
 * Recursively remove a project or worktree directory. The compiler renders the
 * page-1 thumbnail into .aldine-out after the typeset answered, so a file can
 * appear while the tree is being removed (ENOTEMPTY); a retry removes it. The
 * renderer never recreates the directory, so once it is gone it stays gone.
 */
export async function removeTree(dir: string): Promise<void> {
  // The sync variant sleeps between retries on the event loop.
  await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}

/** Permanently remove a project — repo, worktrees, and metadata. */
const deleted = new Set<string>();
/** Whether this server has begun to remove the project for good. A folder that
 *  is not there says no such thing: its volume can be away for a moment. */
export const projectDeleted = (id: string): boolean => deleted.has(id);

export async function deleteProject(id: string): Promise<void> {
  deleted.add(id);
  await giveUpShut(id);
  try { await removeProject(id); } catch (err) {
    // One claimed for the purge never comes back, however far this got.
    if (!(await readMeta(id).then(beingPurged, (e) => (e as Error).message === 'project not found'))) deleted.delete(id);
    throw err;
  }
}

async function removeProject(id: string): Promise<void> {
  // remotes.ts sits above store.ts in the import graph. The token goes first:
  // a later step that fails must not leave a secret behind for a gone project.
  const { clearProjectConnections } = await import('./remotes.js');
  await clearProjectConnections(id);
  const { forgetResults } = await import('./refcheck-run.js');
  forgetResults(id);
  await removeTree(repoDir(id));
  await removeTree(path.join(worktreesDir, id));
  forgetProjectKeptDocs(id);
  forgetProjectMoved(id);
  forgetProjectStorage(id);
  await db().deleteMeta(id);
  await db().deleteComments(id);
  await db().deleteProjectVisits(id);
  await db().deleteProjectOpens(id);
  await db().deleteProjectActivity(id);
  await db().deleteProjectInvitations(id);
}

/** Move a project to trash: data stays on disk, listings hide it, purge collects it later. */
export async function softDeleteProject(id: string): Promise<void> {
  await updateMeta(id, (m) => (beingPurged(m) ? null : { ...m, deletedAt: new Date().toISOString() }));
}

/** Throws 'project not found' once its removal has begun (claimForPurge). */
export async function restoreProject(id: string): Promise<ProjectMeta> {
  return updateMeta(id, (m) => {
    if (beingPurged(m)) throw new Error('project not found');
    const { deletedAt: _, ...rest } = m;
    return rest;
  });
}

/** The `deletedAt` of a project whose removal has begun: files may be gone,
 *  so it can no longer be restored. Older than any trash period, so the next
 *  sweep, on whichever server, finishes a removal that was cut short. */
const PURGING = new Date(0).toISOString();
export const beingPurged = (m: Pick<ProjectMeta, 'deletedAt'>): boolean => m.deletedAt === PURGING;

/** Ends the chance to restore a trashed project, in one step with the check
 *  that it is still in the trash (and `due`): a restore came before, and the
 *  project stays, or it is refused. Null when the project stays. */
export async function claimForPurge(id: string, due: (deletedAt: string) => boolean = () => true): Promise<ProjectMeta | null> {
  let claimed = false;
  const m = await db().updateMeta(id, (raw) => {
    claimed = !!raw.deletedAt && due(raw.deletedAt);
    return claimed ? { ...raw, deletedAt: PURGING } : null;
  });
  return m && claimed ? normalizeMeta(m) : null;
}

/** Hard-delete trashed projects older than `days`. Returns the ids purged.
 *  `beforeDelete` runs per project first (remote clean-up); its failure is logged, not fatal. */
export async function purgeExpiredTrash(days: number, beforeDelete?: (meta: ProjectMeta) => Promise<void>): Promise<string[]> {
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const purged: string[] = [];
  for (const m of await listProjects()) {
    const due = (deletedAt: string) => Date.parse(deletedAt) < cutoff;
    if (m.deletedAt && due(m.deletedAt)) {
      const claimed = await claimForPurge(m.id, due);
      if (!claimed) continue;
      if (beforeDelete) await beforeDelete(claimed).catch((err) => console.error(`[aldine] trash purge: remote clean-up of ${m.id} failed`, err?.message || err));
      // one that cannot be removed must not keep the later ones: the next sweep tries it again
      try { await deleteProject(m.id); } catch (err) { console.error(`[aldine] trash purge: ${m.id} could not be removed`, (err as Error)?.message || err); continue; }
      purged.push(m.id);
    }
  }
  return purged;
}

/** `mtime` (ms) is what a client keys a cached copy of the bytes on: a replaced file gets a new one. */
export interface TreeEntry {
  path: string; type: 'file' | 'dir'; size?: number; mtime?: number; binary?: boolean;
  /** A text file in another encoding: it opens read-only (NotUtf8Error). */
  notUtf8?: true;
}

/** What a file's bytes said, until it changes: listings are frequent. By
 *  branch folder, each listing replacing its branch's: files that are gone
 *  leave with it, and one large project never pushes out its own entries. */
type Seen = { mtimeMs: number; size: number; utf8: boolean; nul: boolean };
const seenFiles = new Map<string, Map<string, Seen>>();
/** Entries kept for all other branches together. */
const SEEN_MAX = 50_000;

function rememberSeen(base: string, seen: Map<string, Seen>): void {
  seenFiles.delete(base);
  let n = 0;
  for (const m of seenFiles.values()) n += m.size;
  for (const [k, m] of seenFiles) {
    if (n <= SEEN_MAX) break;
    seenFiles.delete(k);
    n -= m.size;
  }
  seenFiles.set(base, seen);
}

/** A file with an unknown ending past this is a download. */
const UNKNOWN_TEXT_MAX = 2 * 1024 * 1024;

/** How the editor opens a file. A known ending decides, else (.cff, .csl,
 *  .bst.bak) all of the content: the first lines of a data file can be text. */
function fileKind(abs: string, st: fs.Stats, before: Map<string, Seen> | undefined, seen: Map<string, Seen>): { binary: boolean; notUtf8?: true } {
  const known = isTextFile(abs);
  if (!st.isFile()) return { binary: !known };
  if (!known && (BINARY_EXT_RE.test(abs) || st.size > UNKNOWN_TEXT_MAX)) return { binary: true };
  let is = before?.get(abs);
  if (!is || is.mtimeMs !== st.mtimeMs || is.size !== st.size) {
    try {
      const fd = fs.openSync(abs, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
      try {
        const data = fs.readFileSync(fd);
        is = { mtimeMs: st.mtimeMs, size: st.size, utf8: isUtf8(data), nul: data.includes(0) };
      } finally { fs.closeSync(fd); }
    } catch { return { binary: !known }; }
  }
  seen.set(abs, is);
  if (known) return { binary: false, ...(is.utf8 ? {} : { notUtf8: true as const }) };
  return { binary: !is.utf8 || is.nul };
}

/** Whether a project file is there and its bytes are not UTF-8: it is shown, and never written as text. */
export function isNotUtf8(id: string, branch: string, rel: string): boolean {
  try {
    const abs = safeJoin(branchDir(id, branch), rel);
    return fs.lstatSync(abs).isFile() && !isUtf8(fs.readFileSync(abs));
  } catch { return false; }
}
/** For a change to an open document, before it is made: its file could not take it. */
export function assertUtf8(id: string, branch: string, rel: string): void {
  if (isNotUtf8(id, branch, rel)) throw new NotUtf8Error(rel);
}

export function listFiles(id: string, branch: string): TreeEntry[] {
  const base = branchDir(id, branch);
  const out: TreeEntry[] = [];
  const before = seenFiles.get(base);
  const seen = new Map<string, Seen>();
  const walk = (rel: string) => {
    const abs = path.join(base, rel);
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      // safeJoin refuses a path through a link, so a link is no project file
      if (isHiddenName(e.name) || e.isSymbolicLink()) continue;
      const relPath = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        out.push({ path: relPath, type: 'dir' });
        walk(relPath);
      } else {
        const file = path.join(base, relPath);
        const st = fs.statSync(file);
        out.push({ path: relPath, type: 'file', size: st.size, mtime: Math.floor(st.mtimeMs), ...fileKind(file, st, before, seen) });
      }
    }
  };
  walk('');
  rememberSeen(base, seen);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

export function readFile(id: string, branch: string, rel: string): Buffer {
  return fs.readFileSync(safeJoin(branchDir(id, branch), rel));
}

/** `rel` as the disk spells it, which listFiles shows and documents are named
 *  after; what is not there keeps its spelling. `folders`, for many names at
 *  once: what was read of each folder, by nameKey. */
export function listedName(id: string, branch: string, rel: string, folders = new Map<string, Map<string, string[]>>()): string {
  const norm = hasOtherForms(rel) ? importPath(rel) : null;
  if (!norm) return rel;
  const out: string[] = [];
  for (const seg of norm.split('/')) {
    const key = [branch, ...out].join('\0');
    let there = folders.get(key);
    if (!there) {
      folders.set(key, there = new Map());
      try {
        for (const e of fs.readdirSync(path.join(branchDir(id, branch), ...out))) there.set(nameKey(e), [...there.get(nameKey(e)) ?? [], e]);
      } catch { /* new from here on */ }
    }
    const same = there.get(nameKey(seg)) ?? [];
    out.push(same.includes(seg) ? seg : same[0] ?? seg);
  }
  return out.join('/');
}

export function fileExists(id: string, branch: string, rel: string): boolean {
  try { return fs.existsSync(safeJoin(branchDir(id, branch), rel)); } catch { return false; }
}

/** Size in bytes of a project file, 0 when there is none. */
export function fileSize(id: string, branch: string, rel: string): number {
  try { const st = fs.statSync(safeJoin(branchDir(id, branch), rel)); return st.isFile() ? st.size : 0; } catch { return 0; }
}

export function isDirectory(id: string, branch: string, rel: string): boolean {
  try { return fs.statSync(safeJoin(branchDir(id, branch), rel)).isDirectory(); } catch { return false; }
}

/** The checkout path of a project file or folder the store may write, rename
 *  or delete: never the branch directory itself (on main that is the whole
 *  repository, .git included), never git internals or compile output. */
function entryPath(base: string, rel: string): string {
  const abs = safeJoin(base, rel);
  if (abs === base || isHiddenPath(rel)) throw new Error(`not a project file: ${rel}`);
  return abs;
}

/** Says so in plain words: it reaches people through every route that opens a branch. */
export class BranchGoneError extends Error {
  readonly statusCode = 404;
  constructor(name: string) { super(`The branch ${name.slice(0, 100)} no longer exists. It may have been deleted meanwhile.`); }
}

export function writeFile(id: string, branch: string, rel: string, content: string | Buffer): void {
  assertSettled(id, branch);
  const abs = entryPath(branchDir(id, branch), rel);
  // The branch can be removed while a caller waits; a new folder in its place is in no branch.
  if (!fs.existsSync(branchDir(id, branch))) throw new BranchGoneError(branch);
  inFolder(path.dirname(abs), () => writeProjectFile(abs, content));
  noteStorageChanged(id);
}

/** Runs `put` with `folder` there; the folders made for it go again when it fails. */
function inFolder(folder: string, put: () => void): void {
  const made: string[] = [];
  for (let d = folder; !fs.existsSync(d); d = path.dirname(d)) made.push(d);
  try {
    fs.mkdirSync(folder, { recursive: true });
    put();
  } catch (err) {
    for (const d of made) try { fs.rmdirSync(d); } catch { /* never made, or in use */ }
    throw err;
  }
}

/** Why nothing can be moved to `to`, for the person, or null: a file is where
 *  one of its folders would be, or that folder is `from` itself, which on a
 *  disk that ignores case can be spelled in several ways. */
export function noPlaceFor(id: string, branch: string, from: string, to: string): { code: 400 | 409; error: string } | null {
  const base = branchDir(id, branch);
  const moved = fs.statSync(path.join(base, from), { throwIfNoEntry: false });
  const segs = (importPath(to) ?? '').split('/');
  for (let i = 1; i < segs.length; i++) {
    const folder = segs.slice(0, i).join('/');
    let st: fs.Stats | undefined;
    try { st = fs.statSync(path.join(base, folder), { throwIfNoEntry: false }); } catch { return null; } // a name too long: the rename says so
    if (!st) return null;
    if (!st.isDirectory()) return { code: 409, error: `"${folder}" is a file, so nothing can be put inside it` };
    if (moved && st.ino === moved.ino && st.dev === moved.dev) return { code: 400, error: `"${from}" cannot move into a folder inside itself` };
  }
  return null;
}

export function deleteFile(id: string, branch: string, rel: string): void {
  assertSettled(id, branch);
  fs.rmSync(entryPath(branchDir(id, branch), rel), { recursive: true, force: true });
  noteStorageChanged(id);
}

export function renameFile(id: string, branch: string, from: string, to: string): void {
  assertSettled(id, branch);
  const base = branchDir(id, branch);
  const absFrom = entryPath(base, from);
  const absTo = entryPath(base, to);
  inFolder(path.dirname(absTo), () => fs.renameSync(absFrom, absTo));
}

const DEFAULT_MAIN_TEX = (title: string) => `\\documentclass{article}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath}
\\usepackage[backend=biber]{biblatex}
\\addbibresource{references.bib}

\\title{${latexEscape(title)}}
\\author{}
\\date{\\today}

\\begin{document}
\\maketitle

\\section{Introduction}
Start writing here\\ldots

\\printbibliography
\\end{document}
`;

const DEFAULT_BIB = `@article{knuth1984,
  author  = {Knuth, Donald E.},
  title   = {Literate Programming},
  journal = {The Computer Journal},
  year    = {1984},
  volume  = {27},
  number  = {2},
  pages   = {97--111},
}
`;
