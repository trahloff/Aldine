import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';
import { PROJECT_ID_RE, below, nameKey } from './util.js';

/**
 * Which files and folders were renamed, moved or deleted here, and by whom,
 * so that a tab that still has one open can follow it or say what became of
 * it, also after it was offline for days. Only what goes through the file
 * routes is known: a rename inside a git pull or a revert is not in here.
 *
 * Under META_DIR, one JSON file per project, oldest entry first. A cache, not
 * data: without it a tab says that the file is gone and offers its edits.
 */

export const MOVED_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MOVED_MAX = 500;

/** An account by its id only; `name` for someone without one. */
export interface MovedBy { id?: string; name?: string; /** Through an access token. */ token?: true }
export interface Moved { branch: string; from: string; /** null: deleted. */ to: string | null; dir?: true; at: number; by?: MovedBy; /** Of a deletion: another file has the name since. */ reused?: true }

const root = () => path.join(config.metaRoot, 'moved-files');
const fileOf = (projectId: string) => (PROJECT_ID_RE.test(projectId) ? path.join(root(), `${projectId}.json`) : null);

function read(projectId: string, now: number): Moved[] {
  const file = fileOf(projectId);
  if (!file) return [];
  try {
    const list = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    return Array.isArray(list) ? list.filter((e): e is Moved => !!e && typeof e.branch === 'string' && typeof e.from === 'string'
      && (e.to === null || typeof e.to === 'string') && typeof e.at === 'number' && now - e.at <= MOVED_TTL_MS) : [];
  } catch { return []; }
}

function write(projectId: string, list: Moved[]): void {
  const file = fileOf(projectId);
  if (!file) return;
  if (!list.length) { fs.rmSync(file, { force: true }); return; }
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.mkdirSync(root(), { recursive: true, mode: 0o700 });
    fs.writeFileSync(tmp, JSON.stringify(list), { mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

/** Synchronous, so that no file list shows the change before this does. */
export function noteMoved(projectId: string, entry: Omit<Moved, 'at'>, now = Date.now()): void {
  try { write(projectId, [...read(projectId, now), { ...entry, at: now }].slice(-MOVED_MAX)); } catch (err) {
    console.error('[aldine] could not note a renamed or deleted file', (err as Error).message);
  }
}

/** A deletion whose path is there again was undone: what happens to the file
 *  next is not that person's doing. Not one of `reused`, where another file
 *  took the name: whoever has the deleted one open can still ask about it. */
export function forgetUndoneDeletions(projectId: string, branch: string, exists: (path: string) => boolean, reused: readonly string[] = []): void {
  try {
    const all = read(projectId, Date.now());
    let changed = false;
    const rest = all.flatMap((e) => {
      if (e.to !== null || e.branch !== branch || e.reused) return [e];
      const other = reused.some((p) => inside(p, e) !== null);
      if (!other && !exists(e.from)) return [e];
      changed = true;
      return other ? [{ ...e, reused: true as const }] : [];
    });
    if (changed) write(projectId, rest);
  } catch (err) { console.error('[aldine] could not forget an undone deletion', (err as Error).message); }
}

const inside = (p: string, e: Moved): string | null => (nameKey(p) === nameKey(e.from) ? '' : e.dir ? below(p, e.from) : null);

/**
 * What became of `filePath`, latest first. A path can have been several files
 * after one another; each has its own trail, and only the document can tell
 * which of them the asker has. `itself`: the trail begins with the file's own
 * rename or deletion; one that begins with its folder's may be of no file, as
 * the file can have left the folder before.
 */
export function trailsOf(projectId: string, branch: string, filePath: string, now = Date.now()): Array<{ path: string | null; by?: MovedBy; itself: boolean }> {
  const log = read(projectId, now).filter((e) => e.branch === branch);
  const out: ReturnType<typeof trailsOf> = [];
  for (let i = log.length - 1; i >= 0; i--) {
    if (inside(filePath, log[i]) === null) continue;
    let at: string | null = filePath;
    let by: MovedBy | undefined;
    for (const e of log.slice(i)) {
      const rest = inside(at, e);
      if (rest === null) continue;
      by = e.by;
      at = e.to === null ? null : e.to + rest;
      if (at === null) break;
    }
    out.push({ path: at, itself: nameKey(log[i].from) === nameKey(filePath), ...(by ? { by } : {}) });
  }
  return out;
}

/** A deleted branch: a new one of its name has other files. */
export function forgetBranchMoved(projectId: string, branch: string): void {
  try {
    const all = read(projectId, Date.now());
    const rest = all.filter((e) => e.branch !== branch);
    if (rest.length < all.length) write(projectId, rest);
  } catch (err) { console.error('[aldine] could not forget renamed files', (err as Error).message); }
}

export function forgetProjectMoved(projectId: string): void {
  const file = fileOf(projectId);
  if (file) try { fs.rmSync(file, { force: true }); } catch { /* swept later */ }
}

/** Removes the lists nothing was added to for MOVED_TTL_MS. */
export function sweepMoved(now = Date.now()): void {
  let names: string[];
  try { names = fs.readdirSync(root()); } catch { return; }
  for (const n of names) {
    const file = path.join(root(), n);
    try { if (now - fs.statSync(file).mtimeMs > MOVED_TTL_MS) fs.rmSync(file, { force: true }); } catch { /* gone already */ }
  }
}
