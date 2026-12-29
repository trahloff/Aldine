import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';
import { PROJECT_ID_RE, formsOf, nameKey } from './util.js';

/**
 * What a deleted or renamed file's Yjs doc held, kept on disk for a while so
 * the file coming back (Undo, a revert, a pull) loads that doc again, the one
 * open tabs still hold. Seeded from the restored text instead, the doc would
 * be new to them and their reconnect would merge it in, doubling the text.
 *
 * Under META_DIR beside the Yjs snapshots, never under DATA_DIR: the compiler
 * can read DATA_DIR. Files rather than datastore rows whatever the datastore:
 * a kept state becomes a snapshot file again on revival, it is a binary blob
 * of up to megabytes, and a folder delete keeps one per file in one go.
 *
 * Layout: <META_DIR>/kept-docs/<projectId>/<sha1(branch)>/<sha1(path)>.ybin,
 * each file MAGIC, a 4-byte big-endian header length, the JSON header
 * (branch, path, time kept, state length) and the state. Hashed names keep
 * any branch or path (slashes, `..`, unicode, length) from shaping the file
 * name; the header says which path a file is for.
 *
 * A best-effort cache, not data: losing a file only means the restored file
 * loads from its text. Writes are therefore not fsync'd (a folder delete
 * keeps hundreds in one synchronous run on the event loop); a file torn by a
 * crash fails the length check and reads as none.
 */

export const KEPT_TTL_MS = 24 * 60 * 60 * 1000;
/** All kept states together; past it the oldest go first. */
export const KEPT_MAX_BYTES = 128 * 1024 * 1024;
const MAGIC = Buffer.from('AKD1');
const HEADER_MAX = 64 * 1024;
/** A temp file left by a write that died; younger ones may still be renamed into place. */
const STALE_TMP_MS = 60 * 60 * 1000;

interface Header { branch: string; path: string; at: number; n: number }

const root = () => path.join(config.metaRoot, 'kept-docs');
const sha1 = (s: string) => crypto.createHash('sha1').update(s).digest('hex');
const errText = (err: unknown) => (err as Error)?.message ?? String(err);
/** null for an id that is not a project id: it never names a directory. */
function projectDir(projectId: string): string | null {
  return PROJECT_ID_RE.test(projectId) ? path.join(root(), projectId) : null;
}
function branchDirOf(projectId: string, branch: string): string | null {
  const p = projectDir(projectId);
  return p && path.join(p, sha1(branch));
}
function fileOf(projectId: string, branch: string, filePath: string): string | null {
  const b = branchDirOf(projectId, branch);
  return b && path.join(b, `${sha1(nameKey(filePath))}.ybin`);
}
/** Up to 1.29.0 a state was kept under the form its name had. */
const filesOf = (dir: string, filePath: string): string[] => formsOf(filePath).map((p) => path.join(dir, `${sha1(p)}.ybin`));

function parseHeader(json: Buffer): Header | null {
  try {
    const h = JSON.parse(json.toString('utf8')) as Header;
    return typeof h.branch === 'string' && typeof h.path === 'string' && Number.isFinite(h.at) && Number.isInteger(h.n) && h.n >= 0 ? h : null;
  } catch { return null; }
}

/** The header of a whole file; null for one cut short or not a kept state. */
function readHeader(file: string): Header | null {
  let fd: number;
  try { fd = fs.openSync(file, 'r'); } catch { return null; }
  try {
    const head = Buffer.alloc(8);
    if (fs.readSync(fd, head, 0, 8, 0) < 8 || !head.subarray(0, 4).equals(MAGIC)) return null;
    const len = head.readUInt32BE(4);
    if (len > HEADER_MAX) return null;
    const json = Buffer.alloc(len);
    if (fs.readSync(fd, json, 0, len, 8) < len) return null;
    const h = parseHeader(json);
    return h && fs.fstatSync(fd).size === 8 + len + h.n ? h : null;
  } catch { return null; } finally { fs.closeSync(fd); }
}

const remove = (file: string) => { try { fs.rmSync(file, { force: true }); } catch { /* best effort */ } };
const removeDirIfEmpty = (dir: string) => { try { fs.rmdirSync(dir); } catch { /* not empty or gone */ } };

/** tmp + rename without fsync (see above). */
function writeAtomic(file: string, data: Buffer): void {
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, data, { flag: 'wx', mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch (err) {
    remove(tmp);
    throw err;
  }
}

/**
 * Per branch directory: its paths with their keep times, valid while the
 * directory's mtime is unchanged. Every keep, take and sweep adds or removes
 * an entry and so moves the mtime, on this node or another one sharing
 * META_DIR; refreshes after every write then cost one stat, not a header read
 * per kept state. Local changes also drop the entry, for filesystems with
 * coarse timestamps.
 */
const listCache = new Map<string, { mtimeMs: number; entries: Array<{ path: string; at: number }> }>();

/** Bytes kept since the last sweep ran: a folder delete stops keeping once it alone passes the cap. */
let burstBytes = 0;
let sweepQueued = false;
/** Once per turn of the event loop: a folder delete keeps many states in one synchronous run. */
function queueSweep(): void {
  if (sweepQueued) return;
  sweepQueued = true;
  setImmediate(() => {
    sweepQueued = false;
    burstBytes = 0;
    try { sweepKeptDocs(); } catch (err) { console.error('[collab] kept doc sweep failed', errText(err)); }
  }).unref();
}

/** Keeps a doc's state for its path; replaces one kept earlier for the same path. */
export function keepDocState(projectId: string, branch: string, filePath: string, state: Uint8Array, opts: { now?: number; maxBytes?: number } = {}): void {
  const { now = Date.now(), maxBytes = KEPT_MAX_BYTES } = opts;
  const file = fileOf(projectId, branch, filePath);
  if (!file) return;
  const header = Buffer.from(JSON.stringify({ branch, path: filePath, at: now, n: state.length } satisfies Header), 'utf8');
  const size = 8 + header.length + state.length;
  listCache.delete(path.dirname(file));
  for (const f of filesOf(path.dirname(file), filePath)) if (f !== file) remove(f);
  if (header.length > HEADER_MAX || burstBytes + size > maxBytes) { remove(file); return; }
  const len = Buffer.alloc(4);
  len.writeUInt32BE(header.length);
  const data = Buffer.concat([MAGIC, len, header, state]);
  const write = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeAtomic(file, data);
  };
  try {
    try { write(); } catch (err) {
      // another node's sweep can remove the emptied directory between mkdir and write
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      write();
    }
  } catch (err) {
    console.error('[collab] could not keep the doc state of a removed file', errText(err));
    return;
  }
  burstBytes += size;
  queueSweep();
}

/** Paths of the branch with a kept state still in date. */
export function keptPaths(projectId: string, branch: string, now = Date.now()): string[] {
  const dir = branchDirOf(projectId, branch);
  if (!dir) return [];
  let mtimeMs: number;
  try { mtimeMs = fs.statSync(dir).mtimeMs; } catch { listCache.delete(dir); return []; }
  let cached = listCache.get(dir);
  if (!cached || cached.mtimeMs !== mtimeMs) {
    let names: string[];
    try { names = fs.readdirSync(dir); } catch { return []; }
    const entries: Array<{ path: string; at: number }> = [];
    for (const n of names) {
      if (!n.endsWith('.ybin')) continue;
      const h = readHeader(path.join(dir, n));
      if (h && h.branch === branch && formsOf(h.path).some((p) => `${sha1(p)}.ybin` === n)) entries.push({ path: h.path, at: h.at });
    }
    cached = { mtimeMs, entries };
    listCache.set(dir, cached);
  }
  return cached.entries.filter((e) => now - e.at <= KEPT_TTL_MS).map((e) => e.path);
}

/** The kept state of a path, removed as it is read; null when none is in date. */
export function takeDocState(projectId: string, branch: string, filePath: string, now = Date.now()): Uint8Array | null {
  const dir = branchDirOf(projectId, branch);
  if (!dir) return null;
  listCache.delete(dir);
  let kept: { at: number; state: Uint8Array } | null = null;
  for (const file of filesOf(dir, filePath)) {
    let bytes: Buffer;
    try { bytes = fs.readFileSync(file); } catch { continue; }
    remove(file);
    if (bytes.length < 8 || !bytes.subarray(0, 4).equals(MAGIC)) continue;
    const len = bytes.readUInt32BE(4);
    if (len > HEADER_MAX || 8 + len > bytes.length) continue;
    const h = parseHeader(bytes.subarray(8, 8 + len));
    if (!h || bytes.length !== 8 + len + h.n) continue;
    if (h.branch !== branch || nameKey(h.path) !== nameKey(filePath) || !(now - h.at <= KEPT_TTL_MS)) continue;
    if (!kept || h.at > kept.at) kept = { at: h.at, state: new Uint8Array(bytes.subarray(8 + len)) };
  }
  removeDirIfEmpty(dir);
  return kept && kept.state;
}

/**
 * Removes expired and unreadable kept states, stale temp files and empty
 * directories, then the oldest states until all fit in `maxBytes`. Runs on
 * start, on a timer and after each keep; several nodes on one META_DIR may
 * sweep at once (every removal tolerates a file already gone).
 */
export function sweepKeptDocs(now = Date.now(), maxBytes = KEPT_MAX_BYTES): void {
  listCache.clear();
  let projects: string[];
  try { projects = fs.readdirSync(root()); } catch { return; }
  const live: Array<{ file: string; at: number; size: number }> = [];
  for (const p of projects) {
    const pdir = path.join(root(), p);
    if (!PROJECT_ID_RE.test(p)) continue;
    let branches: string[];
    try { branches = fs.readdirSync(pdir); } catch { continue; }
    for (const b of branches) {
      const bdir = path.join(pdir, b);
      let names: string[];
      try { names = fs.readdirSync(bdir); } catch { continue; }
      for (const n of names) {
        const file = path.join(bdir, n);
        let st: fs.Stats;
        try { st = fs.statSync(file); } catch { continue; }
        if (!n.endsWith('.ybin')) {
          if (now - st.mtimeMs > STALE_TMP_MS) remove(file);
          continue;
        }
        const h = readHeader(file);
        if (!h || now - h.at > KEPT_TTL_MS) { remove(file); continue; }
        live.push({ file, at: h.at, size: st.size });
      }
      removeDirIfEmpty(bdir);
    }
    removeDirIfEmpty(pdir);
  }
  let total = live.reduce((n, f) => n + f.size, 0);
  live.sort((a, b) => a.at - b.at);
  for (const f of live) {
    if (total <= maxBytes) break;
    remove(f.file);
    removeDirIfEmpty(path.dirname(f.file));
    total -= f.size;
  }
}

/** A deleted branch: nothing can come back on it, and a new branch of the name must not inherit its states. */
export function forgetBranchKeptDocs(projectId: string, branch: string): void {
  const dir = branchDirOf(projectId, branch);
  if (!dir) return;
  listCache.delete(dir);
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (err) {
    console.error('[collab] could not remove kept doc states', errText(err));
    return;
  }
  const p = projectDir(projectId);
  if (p) removeDirIfEmpty(p);
}

/** A project purged for good. */
export function forgetProjectKeptDocs(projectId: string): void {
  const dir = projectDir(projectId);
  if (!dir) return;
  for (const k of listCache.keys()) if (k.startsWith(dir + path.sep)) listCache.delete(k);
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (err) {
    console.error('[collab] could not remove kept doc states', errText(err));
  }
}
