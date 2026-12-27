/**
 * A small Overleaf as `mongodump` and its data folder show it, for the tests
 * of the importer. The BSON writer below is only here: the server reads BSON
 * and never writes it.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export class Oid { constructor(hex) { this.hex = hex; } }
export const oid = (hex) => new Oid(hex);
let next = 0;
/** A new ObjectId made at `ms`. */
export const newOid = (ms = Date.UTC(2023, 2, 1)) => oid(Math.floor(ms / 1000).toString(16).padStart(8, '0') + 'abcdefabcd' + (++next).toString(16).padStart(6, '0'));

export function bson(doc) {
  const parts = [];
  const cstr = (s) => Buffer.from(`${s}\0`, 'utf8');
  const i32 = (n) => { const b = Buffer.alloc(4); b.writeInt32LE(n); return b; };
  const put = (type, name, ...rest) => parts.push(Buffer.from([type]), cstr(name), ...rest);
  for (const [k, v] of Object.entries(doc)) {
    if (v === undefined) continue;
    if (v === null) put(0x0a, k);
    else if (v instanceof Oid) put(0x07, k, Buffer.from(v.hex, 'hex'));
    else if (v instanceof Date) { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(v.getTime())); put(0x09, k, b); }
    else if (Buffer.isBuffer(v)) put(0x05, k, i32(v.length), Buffer.from([0]), v);
    else if (Array.isArray(v)) put(0x04, k, bson({ ...v }));
    else if (typeof v === 'string') { const s = cstr(v); put(0x02, k, i32(s.length), s); }
    else if (typeof v === 'boolean') put(0x08, k, Buffer.from([v ? 1 : 0]));
    else if (typeof v === 'number' && Number.isInteger(v) && Math.abs(v) < 2 ** 31) put(0x10, k, i32(v));
    else if (typeof v === 'number') { const b = Buffer.alloc(8); b.writeDoubleLE(v); put(0x01, k, b); }
    else put(0x03, k, bson(v));
  }
  const body = Buffer.concat(parts);
  return Buffer.concat([i32(body.length + 5), body, Buffer.from([0])]);
}

export const blobHash = (data) => crypto.createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
const keyed = (id) => { const r = [...id.padStart(9, '0')].reverse().join(''); return path.join(r.slice(0, 3), r.slice(3, 6), r.slice(6)); };

export class FakeOverleaf {
  constructor(dir) {
    this.dir = dir;
    this.db = { users: [], projects: [], docs: [], rooms: [], messages: [], tags: [], projectInvites: [], projectHistoryChunks: [], projectHistoryLabels: [], deletedUsers: [], projectHistoryGlobalBlobs: [] };
    fs.mkdirSync(path.join(dir, 'data', 'history'), { recursive: true });
  }
  user(email, first, last, more = {}) {
    const _id = newOid();
    this.db.users.push({ _id, email, emails: [{ email }], first_name: first, last_name: last, hashedPassword: '$2a$12$secretsecretsecretsecretsecretsecretsecretsecretsecr', signUpDate: new Date('2022-05-01T10:00:00Z'), isAdmin: false, ...more });
    return _id.hex;
  }
  blob(projectId, content) {
    const data = Buffer.from(content);
    const hash = blobHash(data);
    const file = path.join(this.dir, 'data/history/overleaf-project-blobs', keyed(projectId), hash.slice(0, 2), hash.slice(2));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
    return hash;
  }
  /** `docs`: path to text or {text, ranges}; `files`: path to bytes. Paths may use folders. */
  project(owner, name, { docs = {}, files = {}, root, more = {} } = {}) {
    const _id = newOid(Date.UTC(2023, 3, 1));
    const top = { _id: newOid(), name: 'rootFolder', docs: [], fileRefs: [], folders: [] };
    const folderOf = (p) => { let at = top; for (const seg of p.split('/').slice(0, -1)) { let f = at.folders.find((x) => x.name === seg); if (!f) at.folders.push(f = { _id: newOid(), name: seg, docs: [], fileRefs: [], folders: [] }); at = f; } return at; };
    const ids = {};
    for (const [p, d] of Object.entries(docs)) {
      const doc = newOid();
      ids[p] = doc.hex;
      folderOf(p).docs.push({ _id: doc, name: p.split('/').pop() });
      const { text, ranges } = typeof d === 'string' ? { text: d } : d;
      this.db.docs.push({ _id: doc, project_id: _id, lines: text.split('\n'), rev: 1, version: 1, ...(ranges ? { ranges } : {}) });
    }
    for (const [p, data] of Object.entries(files)) folderOf(p).fileRefs.push({ _id: newOid(), name: p.split('/').pop(), hash: this.blob(_id.hex, data) });
    const project = { _id, name, owner_ref: oid(owner), rootDoc_id: ids[root ?? 'main.tex'] ? oid(ids[root ?? 'main.tex']) : undefined, rootFolder: [top], compiler: 'pdflatex', publicAccesLevel: 'private', lastUpdated: new Date('2023-06-01T12:00:00Z'), lastUpdatedBy: oid(owner), collaberator_refs: [], readOnly_refs: [], reviewer_refs: [], tokens: {}, archived: [], trashed: [], overleaf: { history: { id: _id.hex } }, ...more };
    this.db.projects.push(project);
    return { id: _id.hex, docs: ids, project, doc: (p) => this.db.docs.find((x) => x._id.hex === ids[p]) };
  }
  /** One chunk; `changes` as history-v1 stores them. */
  chunk(projectId, startVersion, snapshotFiles, changes, state = 'active') {
    const _id = newOid();
    const file = path.join(this.dir, 'data/history/overleaf-chunks', keyed(projectId), _id.hex);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, zlib.gzipSync(JSON.stringify({ snapshot: { files: snapshotFiles }, changes })));
    const old = this.db.projectHistoryChunks.find((c) => c.projectId.hex === projectId && c.startVersion === startVersion);
    if (old) old.state = 'deleted';
    this.db.projectHistoryChunks.push({ _id, projectId: oid(projectId), startVersion, endVersion: startVersion + changes.length, state });
    return file;
  }
  thread(projectId, messages, resolvedBy) {
    const thread_id = newOid();
    const room = newOid();
    this.db.rooms.push({ _id: room, project_id: oid(projectId), thread_id, ...(resolvedBy ? { resolved: { user_id: resolvedBy, ts: new Date('2023-05-02T00:00:00Z') } } : {}) });
    for (const [user, content, at] of messages) this.db.messages.push({ _id: newOid(), room_id: room, user_id: oid(user), content, timestamp: Date.parse(at) });
    return { thread_id, room };
  }
  chat(projectId, messages) {
    const room = newOid();
    this.db.rooms.push({ _id: room, project_id: oid(projectId) });
    for (const [user, content, at] of messages) this.db.messages.push({ _id: newOid(), room_id: room, user_id: oid(user), content, timestamp: Date.parse(at) });
  }
  label(projectId, comment, version, user, at) { this.db.projectHistoryLabels.push({ _id: newOid(), project_id: oid(projectId), comment, version, user_id: oid(user), created_at: new Date(at) }); }

  /** Writes the dump the way `mongodump --archive` does, in blocks that take turns. */
  dump(name = 'mongo.archive', { gzip = false, cut = 0 } = {}) {
    const end = Buffer.from([0xff, 0xff, 0xff, 0xff]);
    const magic = Buffer.alloc(4);
    magic.writeUInt32LE(0x8199e26d);
    const parts = [magic, bson({ concurrent_collections: 4, version: '0.1', server_version: '8.0.0', tool_version: '100.10.0' })];
    const all = Object.entries(this.db);
    for (const [c] of all) parts.push(bson({ db: 'sharelatex', collection: c, metadata: '{}', size: 0, type: 'collection' }));
    parts.push(end);
    const head = (c, EOF) => bson({ db: 'sharelatex', collection: c, EOF, CRC: 0 });
    for (let from = 0; all.some(([, d]) => d.length > from); from += 2) for (const [c, d] of all) if (d.length > from) parts.push(head(c, false), ...d.slice(from, from + 2).map(bson), end);
    for (const [c] of all) parts.push(head(c, true), end);
    let out = Buffer.concat(parts);
    if (cut) out = out.subarray(0, out.length - cut);
    fs.writeFileSync(path.join(this.dir, name), gzip ? zlib.gzipSync(out) : out);
    return path.join(this.dir, name);
  }
  dumpFolder(gzip = false) {
    const dir = path.join(this.dir, 'dump', 'sharelatex');
    fs.mkdirSync(dir, { recursive: true });
    for (const [c, d] of Object.entries(this.db)) { const b = Buffer.concat(d.map(bson)); fs.writeFileSync(path.join(dir, `${c}.bson${gzip ? '.gz' : ''}`), gzip ? zlib.gzipSync(b) : b); }
    return path.join(this.dir, 'dump');
  }
}
