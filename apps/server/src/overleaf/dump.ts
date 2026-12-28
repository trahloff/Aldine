import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { SourceError } from './errors.js';
import { BsonError, MAX_DOC_BYTES, decode, peek, type BsonDoc } from './bson.js';

/**
 * What `mongodump` wrote of an Overleaf database: one archive
 * (`mongodump --archive`) or a folder (`mongodump --out`), either also with
 * `--gzip`. The files are read once from start to end, which gives an index
 * of where each document is; a document is read again when it is needed. The
 * index is in memory, a few dozen bytes for each document.
 */

/** The field a collection is looked up by. Collections not named here are counted and not read. */
const KEYS: Record<string, string> = {
  users: '_id', deletedUsers: '_id', projects: '_id', deletedProjects: '_id', tags: 'user_id',
  docs: 'project_id', rooms: 'project_id', messages: 'room_id', projectInvites: 'projectId',
  projectHistoryLabels: 'project_id', projectHistoryChunks: 'projectId',
  projectHistoryGlobalBlobs: '_id', projectHistoryFailures: 'project_id',
  // The history of before version 3.5: only whether a project has any.
  docHistory: 'project_id', docHistoryIndex: 'project_id',
};

const ARCHIVE_MAGIC = 0x8199e26d;
const TERMINATOR = -1;

interface Spot { file: number; at: number; len: number }

/** Reads a file front to back in large pieces. */
class Reader {
  private buf: Buffer = Buffer.alloc(0);
  private at = 0;
  /** Offset in the file of the next byte. */
  pos = 0;
  private hash = crypto.createHash('sha256');
  constructor(private fd: number) {}
  /** `n` bytes, valid until the next call; null at the end of the file. */
  take(n: number): Buffer | null {
    if (this.buf.length - this.at < n) {
      const rest = this.buf.subarray(this.at);
      const next = Buffer.allocUnsafe(Math.max(n, 4 * 1024 * 1024));
      rest.copy(next);
      let have = rest.length;
      while (have < n) {
        const got = fs.readSync(this.fd, next, have, next.length - have, null);
        if (!got) break;
        this.hash.update(next.subarray(have, have + got));
        have += got;
      }
      this.buf = next.subarray(0, have);
      this.at = 0;
      if (have === 0) return null;
      if (have < n) throw new BsonError('the database dump is cut off');
    }
    const out = this.buf.subarray(this.at, this.at + n);
    this.at += n;
    this.pos += n;
    return out;
  }
  digest(): string { return this.hash.digest('hex'); }
}

export class Dump {
  private fds: number[] = [];
  private index = new Map<string, Map<string, Spot[]>>();
  readonly counts = new Map<string, number>();
  readonly files: Array<{ name: string; bytes: number; sha256: string }> = [];
  private constructor() {}

  static async open(input: string, workDir: string, dbName?: string): Promise<Dump> {
    const dump = new Dump();
    try {
      if (fs.statSync(input).isDirectory()) await dump.readFolder(input, workDir, dbName);
      else await dump.readArchive(input, workDir, dbName);
      for (const need of ['users', 'projects', 'docs']) {
        if (!dump.counts.has(need)) throw new SourceError(`There is no collection "${need}" in the dump at ${input}. It must be a dump of the whole Overleaf database (its name is usually sharelatex).`);
      }
      if (!dump.counts.get('users')) throw new SourceError(`The dump at ${input} holds no accounts. Was it made of the right database?`);
      return dump;
    } catch (err) {
      dump.close();
      throw err instanceof BsonError ? new SourceError(`${input}: ${err.message}. Make the dump again, and check that mongodump ended without an error.`) : err;
    }
  }

  close(): void { for (const fd of this.fds.splice(0)) fs.closeSync(fd); }

  /** The file itself, or its unpacked copy in `workDir` when it is gzip. */
  private async plain(file: string, workDir: string): Promise<string> {
    const fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(2);
    try { fs.readSync(fd, head, 0, 2, 0); } finally { fs.closeSync(fd); }
    if (head[0] !== 0x1f || head[1] !== 0x8b) return file;
    fs.mkdirSync(workDir, { recursive: true });
    const out = path.join(workDir, `dump-${crypto.createHash('sha1').update(file).digest('hex').slice(0, 12)}`);
    const room = fs.statfsSync(workDir);
    const free = room.bavail * room.bsize;
    let written = 0;
    // The unpacked size is not known beforehand: stop before the disk is full.
    const guard = async function* (src: AsyncIterable<Buffer>) {
      for await (const c of src) {
        written += c.length;
        if (written > free * 0.9) throw new SourceError(`Unpacking ${file} needs more room than ${workDir} has. Free some space, or give another folder with --work.`);
        yield c;
      }
    };
    try {
      await pipeline(fs.createReadStream(file), zlib.createGunzip(), guard, fs.createWriteStream(out, { mode: 0o600 }));
    } catch (err) {
      fs.rmSync(out, { force: true });
      if (err instanceof SourceError) throw err;
      throw new BsonError(`the database dump cannot be unpacked (${(err as Error).message})`);
    }
    return out;
  }

  private start(file: string): { fd: number; reader: Reader; done(name: string): void } {
    const fd = fs.openSync(file, 'r');
    this.fds.push(fd);
    // An unpacked copy lives as long as it is open.
    const reader = new Reader(fd);
    return { fd, reader, done: (name) => { this.files.push({ name, bytes: reader.pos, sha256: reader.digest() }); } };
  }

  private note(collection: string, file: number, at: number, bytes: Buffer): void {
    this.counts.set(collection, (this.counts.get(collection) ?? 0) + 1);
    const key = KEYS[collection];
    if (!key) return;
    const found = peek(bytes, [key])[key];
    const k = Buffer.isBuffer(found) ? found.toString('hex') : String(found);
    let byKey = this.index.get(collection);
    if (!byKey) this.index.set(collection, byKey = new Map());
    const at1 = byKey.get(k);
    const spot = { file, at, len: bytes.length };
    if (at1) at1.push(spot); else byKey.set(k, [spot]);
  }

  /** The next document, or null at a terminator or the end of the file. */
  private static next(r: Reader): { bytes: Buffer; at: number } | 'end' | 'terminator' {
    const at = r.pos;
    const head = r.take(4);
    if (!head) return 'end';
    const len = head.readInt32LE(0);
    if (len === TERMINATOR) return 'terminator';
    if (len < 5 || len > MAX_DOC_BYTES) throw new BsonError(`the database dump is damaged: a document claims ${len} bytes`);
    const size = Buffer.from(head);
    const rest = r.take(len - 4);
    if (!rest) throw new BsonError('the database dump is cut off');
    return { bytes: Buffer.concat([size, rest]), at };
  }

  private async readFolder(dir: string, workDir: string, dbName?: string): Promise<void> {
    const has = (d: string) => ['users.bson', 'users.bson.gz'].some((f) => fs.existsSync(path.join(d, f)));
    let from = dir;
    if (!has(dir)) {
      const inside = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && (!dbName || e.name === dbName) && has(path.join(dir, e.name)));
      if (inside.length !== 1) throw new SourceError(inside.length
        ? `${dir} holds more than one database with accounts (${inside.map((e) => e.name).join(', ')}). Name Overleaf's with --db.`
        : `${dir} holds no dump of an Overleaf database: there is no users.bson in it.`);
      from = path.join(dir, inside[0].name);
    }
    for (const name of fs.readdirSync(from).sort()) {
      const m = /^(.+)\.bson(\.gz)?$/.exec(name);
      if (!m) continue;
      const src = path.join(from, name);
      const s = this.start(await this.plain(src, workDir));
      this.counts.set(m[1], 0);
      for (;;) {
        const doc = Dump.next(s.reader);
        if (doc === 'end') break;
        if (doc === 'terminator') throw new BsonError('the database dump is damaged');
        this.note(m[1], s.fd, doc.at, doc.bytes);
      }
      s.done(name);
    }
  }

  private async readArchive(file: string, workDir: string, dbName?: string): Promise<void> {
    const s = this.start(await this.plain(file, workDir));
    const r = s.reader;
    const magic = r.take(4);
    if (!magic || magic.readUInt32LE(0) !== ARCHIVE_MAGIC) throw new SourceError(`${file} is not an archive that mongodump wrote. Make it with: mongodump --archive`);
    const open = new Set<string>();
    const dbs = new Set<string>();
    for (let first = true; ; first = false) {
      const doc = Dump.next(r);
      if (doc === 'end') throw new BsonError('the database dump is cut off');
      if (doc === 'terminator') break;
      if (first) continue; // the versions of the server and the tool
      const c = decode(doc.bytes);
      open.add(`${c.db}\0${c.collection}`);
      if (c.collection === 'projects') dbs.add(String(c.db));
    }
    const wanted = dbName ?? (dbs.size === 1 ? [...dbs][0] : undefined);
    if (!wanted) throw new SourceError(dbs.size ? `${file} holds more than one database with projects (${[...dbs].join(', ')}). Name Overleaf's with --db.` : `${file} holds no Overleaf database: there is no collection "projects" in it.`);
    for (const name of open) { const [db, c] = name.split('\0'); if (db === wanted) this.counts.set(c, 0); }
    for (;;) {
      const head = Dump.next(r);
      if (head === 'end') break;
      if (head === 'terminator') throw new BsonError('the database dump is damaged');
      const ns = decode(head.bytes);
      for (;;) {
        const doc = Dump.next(r);
        if (doc === 'end') throw new BsonError('the database dump is cut off');
        if (doc === 'terminator') break;
        if (ns.db === wanted) this.note(String(ns.collection), s.fd, doc.at, doc.bytes);
      }
      if (ns.EOF) open.delete(`${ns.db}\0${ns.collection}`);
    }
    const unfinished = [...open].filter((n) => n.startsWith(`${wanted}\0`)).map((n) => n.split('\0')[1]);
    if (unfinished.length) throw new BsonError(`the database dump is cut off: ${unfinished.slice(0, 5).join(', ')} did not end`);
    s.done(path.basename(file));
  }

  keys(collection: string): string[] { return [...(this.index.get(collection)?.keys() ?? [])]; }

  has(collection: string, key: string): boolean { return !!this.index.get(collection)?.has(key); }

  /** The raw bytes of every document of `collection` under `key`. */
  raw(collection: string, key: string): Buffer[] {
    return (this.index.get(collection)?.get(key) ?? []).map(({ file, at, len }) => {
      const b = Buffer.allocUnsafe(len);
      let have = 0;
      while (have < len) {
        const got = fs.readSync(file, b, have, len - have, at + have);
        if (!got) throw new SourceError('The database dump became shorter while it was read. Do not write to it during the move.');
        have += got;
      }
      return b;
    });
  }

  find(collection: string, key: string, drop?: ReadonlySet<string>): BsonDoc[] {
    return this.raw(collection, key).map((b) => decode(b, drop));
  }
}
