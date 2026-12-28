import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { Dump } from './dump.js';
import { SourceError } from './errors.js';
import type { BsonDoc } from './bson.js';

export { SourceError } from './errors.js';

/**
 * One Overleaf as the importer reads it: the database dump and the data
 * folder. Everything here only reads. Names, paths, ids and file contents
 * were written by Overleaf's users, so an id is checked before it becomes
 * part of a path, and a blob counts only when its content has its hash.
 */

/** Never read into this process: password hashes, second factors and tokens of other services. */
export const SECRET_FIELDS: ReadonlySet<string> = new Set([
  'hashedPassword', 'twoFactorAuthentication', 'refProviders', 'overleafTokens', 'thirdPartyIdentifiers', 'samlIdentifiers',
  'accessToken', 'refreshToken', 'splitTests', 'encryptedToken', 'tokenHmac', 'must_reconfirm', 'analyticsId', 'lastLoginIp', 'deleterIpAddress',
]);

export const OBJECT_ID = /^[0-9a-f]{24}$/;
const HASH = /^[0-9a-f]{40}$/;
export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
export const ids = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.map(String).filter((x) => OBJECT_ID.test(x)))] : []);
export const time = (v: unknown): number | null => {
  const n = v instanceof Date ? v.getTime() : typeof v === 'string' || typeof v === 'number' ? new Date(v).getTime() : NaN;
  return Number.isFinite(n) ? n : null;
};
export const iso = (v: unknown): string | null => { const n = time(v); return n === null || Math.abs(n) > 4e13 ? null : new Date(n).toISOString(); };

export interface SourceUser {
  id: string;
  email: string;
  /** Further addresses, and whether Overleaf had them confirmed. */
  further: Array<{ email: string; confirmed: boolean }>;
  /** Whether Overleaf had the main address confirmed. */
  confirmed: boolean;
  name: string;
  signedUp: string | null;
  admin: boolean;
  suspended: boolean;
  /** Deleted in Overleaf; only its name is of use, for what it wrote. */
  deleted: boolean;
}

export interface TreeFile {
  /** With a slash between folders and none in front. */
  path: string;
  kind: 'doc' | 'file';
  id: string;
  hash?: string;
  linked?: string;
}
export interface Tree { files: TreeFile[]; folders: string[]; /** Paths whose names no file system may be given. */ refused: TreeFile[]; /** Entries that are nothing. */ empty: number }

export interface SourceDoc { id: string; lines: string[] | null; ranges: BsonDoc; deleted: boolean; name: string }
export interface Message { id: string; userId: string; content: string; at: string; editedAt: string | null }
/** `threadId` null: the project's chat. */
export interface Room { threadId: string | null; resolved: { userId: string; at: string | null } | null; messages: Message[] }
export interface Label { id: string; text: string; version: number; at: string; userId: string }
export interface Chunk { id: string; startVersion: number; endVersion: number }

/** git's own name for a blob, which Overleaf's history uses too. */
export function blobHash(data: Buffer): string {
  return crypto.createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
}

const reversed = (id: string) => [...id.padStart(9, '0')].reverse().join('');
const keyed = (id: string) => { const r = reversed(id); return path.join(r.slice(0, 3), r.slice(3, 6), r.slice(6)); };

/** One name of a file or folder: Overleaf refuses these too, but its database may be older than the rule. */
export const nameIssue = (name: string): string | null => (!name || name === '.' || name === '..' || /[/\\\u0000-\u001f\u007f]/.test(name) || /\p{Surrogate}/u.test(name) ? 'its name is not one a file can have' : null);

export class OverleafSource {
  readonly users = new Map<string, SourceUser>();
  private globals = new Set<string>();
  private tagsByProject = new Map<string, Array<{ userId: string; name: string }>>();
  readonly deletedProjects: number;
  /** Names what was moved from: the same Overleaf gives the same id in a later dump. */
  id: string;

  constructor(readonly dump: Dump, private dataDir: string | null) {
    for (const key of dump.keys('users')) for (const u of dump.find('users', key, SECRET_FIELDS)) this.addUser(String(u._id), u, false);
    for (const key of dump.keys('deletedUsers')) {
      for (const d of dump.find('deletedUsers', key, SECRET_FIELDS)) {
        const id = String(d.deleterData?.deletedUserId ?? '');
        if (d.user && OBJECT_ID.test(id) && !this.users.has(id)) this.addUser(id, d.user, true);
      }
    }
    for (const h of dump.keys('projectHistoryGlobalBlobs')) if (HASH.test(h)) this.globals.add(h);
    for (const key of dump.keys('tags')) {
      for (const t of dump.find('tags', key)) {
        for (const p of ids(t.project_ids)) {
          const list = this.tagsByProject.get(p) ?? [];
          list.push({ userId: String(t.user_id), name: str(t.name) });
          this.tagsByProject.set(p, list);
        }
      }
    }
    this.deletedProjects = dump.counts.get('deletedProjects') ?? 0;
    // A name for the first run; later ones go on under it (Mover.folder), also when this account is gone.
    this.id = crypto.createHash('sha256').update([...this.users.values()].filter((u) => !u.deleted).map((u) => u.id).sort()[0] ?? 'empty').digest('hex').slice(0, 12);
  }

  private addUser(id: string, u: BsonDoc, deleted: boolean): void {
    if (!OBJECT_ID.test(id)) return;
    const email = str(u.email).trim().toLowerCase();
    const all: SourceUser['further'] = (Array.isArray(u.emails) ? u.emails : [])
      .map((e: BsonDoc) => ({ email: str(e?.email).trim().toLowerCase(), confirmed: !!iso(e?.confirmedAt) }));
    const further = all.filter((e) => e.email && e.email !== email);
    this.users.set(id, {
      id, email, further, deleted, confirmed: all.some((e) => e.email === email && e.confirmed),
      name: `${str(u.first_name)} ${str(u.last_name)}`.replace(/\s+/g, ' ').trim(),
      signedUp: iso(u.signUpDate), admin: u.isAdmin === true, suspended: u.suspended === true,
    });
  }

  projectIds(): string[] { return this.dump.keys('projects').filter((id) => OBJECT_ID.test(id)).sort(); }
  project(id: string): BsonDoc { return this.dump.find('projects', id, SECRET_FIELDS)[0]; }

  tree(project: BsonDoc): Tree {
    const out: Tree = { files: [], folders: [], refused: [], empty: 0 };
    const walk = (folder: BsonDoc | undefined, at: string, ok: boolean, depth: number) => {
      if (!folder || depth > 100) return;
      const add = (kind: 'doc' | 'file', e: BsonDoc | null) => {
        if (!e?._id) { out.empty++; return; }
        const f: TreeFile = { path: at + str(e?.name), kind, id: String(e?._id), ...(HASH.test(str(e?.hash)) ? { hash: e.hash } : {}), ...(e?.linkedFileData ? { linked: str(e.linkedFileData.provider) || 'another place' } : {}) };
        (ok && !nameIssue(str(e?.name)) ? out.files : out.refused).push(f);
      };
      for (const d of folder.docs ?? []) add('doc', d);
      for (const f of folder.fileRefs ?? []) add('file', f);
      for (const sub of folder.folders ?? []) {
        if (!sub) { out.empty++; continue; }
        const good = ok && !nameIssue(str(sub?.name));
        if (good) out.folders.push(at + sub.name);
        walk(sub, `${at}${str(sub?.name)}/`, good, depth + 1);
      }
    };
    walk(project.rootFolder?.[0], '', true, 0);
    return out;
  }

  docs(projectId: string): Map<string, SourceDoc> {
    return new Map(this.dump.find('docs', projectId).map((d): [string, SourceDoc] => [String(d._id), {
      id: String(d._id), lines: Array.isArray(d.lines) ? d.lines.map(str) : null, ranges: d.ranges ?? {}, deleted: d.deleted === true, name: str(d.name),
    }]));
  }

  rooms(projectId: string): Room[] {
    return this.dump.find('rooms', projectId).map((r) => ({
      threadId: r.thread_id ? String(r.thread_id) : null,
      resolved: r.resolved ? { userId: String(r.resolved.user_id ?? ''), at: iso(r.resolved.ts) } : null,
      messages: this.dump.find('messages', String(r._id))
        .map((m) => ({ id: String(m._id), userId: String(m.user_id ?? ''), content: str(m.content), at: iso(m.timestamp) ?? new Date(0).toISOString(), editedAt: iso(m.edited_at) }))
        .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)),
    }));
  }

  labels(projectId: string): Label[] {
    return this.dump.find('projectHistoryLabels', projectId)
      .map((l) => ({ id: String(l._id), text: str(l.comment), version: Number(l.version), at: iso(l.created_at) ?? new Date(0).toISOString(), userId: String(l.user_id ?? '') }))
      .sort((a, b) => a.version - b.version || a.at.localeCompare(b.at));
  }

  /** The sharing link of versions before the end of 2026, kept among the invitations. */
  oldSharingLink(projectId: string): string | null {
    const i = this.dump.find('projectInvites', projectId, SECRET_FIELDS).find((x) => x.reusable === true);
    return i ? str(i.privileges) : null;
  }

  /** Overleaf could not write part of this project's history. */
  historyFailed(projectId: string): boolean { return this.dump.find('projectHistoryFailures', projectId).length > 0; }

  invites(projectId: string): Array<{ email: string; role: string; from: string; createdAt: string | null; expires: string | null }> {
    return this.dump.find('projectInvites', projectId, SECRET_FIELDS).filter((i) => i.reusable !== true).map((i) => ({
      email: str(i.email).trim().toLowerCase(), role: str(i.privileges), from: String(i.sendingUserId ?? ''), createdAt: iso(i.createdAt), expires: iso(i.expires),
    }));
  }

  tags(projectId: string): Array<{ userId: string; name: string }> { return this.tagsByProject.get(projectId) ?? []; }

  /** The id Overleaf's history keeps this project under. */
  historyId(project: BsonDoc): string | null {
    const h = String(project.overleaf?.history?.id ?? '');
    return OBJECT_ID.test(h) || /^[1-9][0-9]{0,9}$/.test(h) ? h : null;
  }

  /** Whether the project's history is only there in the form of before version 3.5, which is not read. */
  olderHistory(project: BsonDoc): boolean {
    const id = String(project._id), history = this.historyId(project);
    // Recent edits may still have been outside the database, so without an id the lack of older records says nothing.
    if (!history) return true;
    return (this.dump.has('docHistory', id) || this.dump.has('docHistoryIndex', id)) && !this.chunks(history).some((c) => c.endVersion > 0);
  }

  chunks(historyId: string): Chunk[] {
    return this.dump.find('projectHistoryChunks', historyId)
      .filter((c) => c.state === 'active' || c.state === 'closed')
      .map((c) => ({ id: String(c._id), startVersion: Number(c.startVersion), endVersion: Number(c.endVersion) }))
      .sort((a, b) => a.startVersion - b.startVersion);
  }

  /** What changed since an earlier dump shows in these bytes. */
  fingerprint(projectId: string, project: BsonDoc): string {
    const h = crypto.createHash('sha256');
    const { lastOpened: _o, active: _a, deferredTpdsFlushCounter: _d, ...rest } = project;
    h.update(JSON.stringify(rest));
    for (const c of ['docs', 'projectInvites', 'projectHistoryLabels']) for (const b of this.dump.raw(c, projectId)) h.update(b);
    for (const b of this.dump.raw('rooms', projectId)) h.update(b);
    for (const r of this.dump.find('rooms', projectId)) for (const b of this.dump.raw('messages', String(r._id))) h.update(b);
    const history = this.historyId(project);
    if (history) for (const c of this.chunks(history)) h.update(`${c.id} ${c.endVersion}\n`);
    h.update(JSON.stringify(this.tags(projectId)));
    return h.digest('hex');
  }

  private read(rel: string, what: string): Buffer {
    if (!this.dataDir) throw new SourceError(`${what} is not in the database, and no data folder was given.`);
    // O_NOFOLLOW: a link in the folder must not lead to another file of this server.
    let fd: number | undefined;
    try {
      fd = fs.openSync(path.join(this.dataDir, rel), fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
      if (!fs.fstatSync(fd).isFile()) throw new Error('it is not a file');
      return fs.readFileSync(fd);
    } catch (err: any) {
      if (!err?.code) throw err;
      throw Object.assign(new Error(err.code === 'ENOENT' ? 'it is missing from Overleaf\'s data folder'
        : err.code === 'EACCES' ? 'the importer may not read it in Overleaf\'s data folder' : `it cannot be read in Overleaf's data folder (${err.code})`), { code: err.code });
    } finally { if (fd !== undefined) fs.closeSync(fd); }
  }

  /** The blob `hash` of a project's history, checked against its hash. */
  blob(historyId: string, hash: string): Buffer {
    if (!HASH.test(hash)) throw new Error('it has no valid hash');
    if (hash === 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391') return Buffer.alloc(0);
    const own = path.join('history', 'overleaf-project-blobs', keyed(historyId), hash.slice(0, 2), hash.slice(2));
    const shared = path.join('history', 'overleaf-global-blobs', hash.slice(0, 2), hash.slice(2, 4), hash.slice(4));
    const get = (rel: string) => {
      const data = this.read(rel, 'A file');
      if (blobHash(data) !== hash) throw new Error('its content in Overleaf\'s data folder is damaged');
      return data;
    };
    const [first, second] = this.globals.has(hash) ? [shared, own] : [own, shared];
    try { return get(first); } catch (err) {
      if (err instanceof SourceError) throw err;
      try { return get(second); } catch { throw err; }
    }
  }

  /** An upload: by its hash, or from the folder older versions of Overleaf kept uploads in. */
  upload(projectId: string, historyId: string | null, f: TreeFile): Buffer {
    let why: unknown = null;
    if (f.hash && historyId) try { return this.blob(historyId, f.hash); } catch (err) { why = err; }
    if (OBJECT_ID.test(f.id)) {
      // The second is how a bucket of a cloud storage has them.
      for (const name of [`${projectId}_${f.id}`, path.join(projectId, f.id)]) try {
        const data = this.read(path.join('user_files', name), 'A file');
        if (f.hash && blobHash(data) !== f.hash) throw new Error('its content in Overleaf\'s data folder is damaged');
        return data;
      } catch (err: any) { if (err?.code !== 'ENOENT' && err?.code !== 'ENOTDIR') throw err; }
    }
    throw why ?? new Error('it is missing from Overleaf\'s data folder');
  }

  /** Whether the file of a part of the history is there and may be read. */
  hasChunk(historyId: string, chunkId: string): 'yes' | 'missing' | 'refused' {
    if (!this.dataDir || !OBJECT_ID.test(chunkId)) return 'missing';
    const file = path.join(this.dataDir, 'history', 'overleaf-chunks', keyed(historyId), chunkId);
    try { fs.accessSync(file, fs.constants.R_OK); return 'yes'; } catch (err: any) { return err?.code === 'EACCES' ? 'refused' : 'missing'; }
  }

  /** One stretch of history: a snapshot and the changes after it. */
  chunk(historyId: string, chunkId: string): BsonDoc {
    if (!OBJECT_ID.test(chunkId)) throw new Error('the history names a part with a bad id');
    try {
      const packed = this.read(path.join('history', 'overleaf-chunks', keyed(historyId), chunkId), 'The history');
      return JSON.parse(zlib.gunzipSync(packed, { maxOutputLength: 512 * 1024 * 1024 }).toString('utf8'));
    } catch (err: any) {
      if (err instanceof SourceError) throw err;
      throw new Error(/^it /.test(err.message) ? err.message.replace(/^it /, 'their file ') : 'their file in Overleaf\'s data folder is damaged or cut off');
    }
  }
}

/** The folder with `history/` in it: the data folder itself, or the volume around it. */
export function findDataDir(from: string): string | null {
  for (const rel of ['', 'data', 'overleaf/data', 'sharelatex/data', 'var/lib/overleaf/data']) {
    const dir = path.join(from, rel);
    if (['history', 'user_files'].some((d) => fs.existsSync(path.join(dir, d)))) return dir;
  }
  return null;
}

/** The dump inside the folder an administrator gives with --from. */
export function findDump(from: string): string | null {
  for (const name of ['mongo.archive', 'mongo.archive.gz', 'dump', 'mongo']) if (fs.existsSync(path.join(from, name))) return path.join(from, name);
  return null;
}
