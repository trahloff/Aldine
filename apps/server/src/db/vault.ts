import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { replaceFileDurable } from '../durable.js';
import type { DataStore, ProjectMeta } from './types.js';

/**
 * Keys of outside services at rest: a person's Zotero key and git host
 * tokens, a project's own git token, and the Zotero key a project's link
 * holds. With ALDINE_SECRETS_KEY set, the datastore and so every backup has
 * them encrypted; the setting itself is in neither. The stores know nothing
 * of it: `sealed()` wraps the active one, so the rest of the server reads and
 * writes the plain value.
 *
 * A value reads `enc:v1:<key id>:<base64url of IV, tag, ciphertext>`:
 * AES-256-GCM with the place it belongs to authenticated beside it, so that a
 * value copied to another account or project does not open there. What cannot
 * be opened is handed on as stored and written back as stored, so nothing is
 * lost when the right key returns; isSealed() tells the few places that use
 * a key, and they say so (SecretUnreadableError).
 */
const PREFIX = 'enc:v1:';
const MIN_KEY_CHARS = 32;

export const isSealed = (v: unknown): v is string => typeof v === 'string' && v.startsWith(PREFIX);

/** A stored key the server cannot open: ALDINE_SECRETS_KEY changed or is missing. */
export class SecretUnreadableError extends Error {
  readonly code = 'secret-unreadable';
  constructor(what: string, again: string) {
    super(`This server can no longer read ${what}. ${again}, or ask the administrator: the setting ALDINE_SECRETS_KEY is missing or was changed.`);
  }
}

interface Key { id: string; key: Buffer }
function keyFrom(name: string, secret: string): Key {
  if (secret.length < MIN_KEY_CHARS) throw new Error(`${name} must be at least ${MIN_KEY_CHARS} characters (openssl rand -base64 32 makes one)`);
  const key = Buffer.from(crypto.hkdfSync('sha256', secret, '', 'aldine stored keys v1', 32));
  return { id: crypto.createHash('sha256').update(key).digest('hex').slice(0, 8), key };
}

export class Vault {
  private readonly current: Key | null;
  private readonly byId: Map<string, Key>;
  constructor(env: NodeJS.ProcessEnv = process.env) {
    const now = (env.ALDINE_SECRETS_KEY || '').trim();
    this.current = now ? keyFrom('ALDINE_SECRETS_KEY', now) : null;
    const old = (env.ALDINE_SECRETS_KEY_OLD || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => keyFrom('ALDINE_SECRETS_KEY_OLD', s));
    this.byId = new Map([...old, ...(this.current ? [this.current] : [])].map((k) => [k.id, k]));
  }
  get keySet(): boolean { return !!this.current; }

  /** `v` as it is stored at `place`; a sealed value stays as it is. */
  seal(v: string, place: string): string {
    if (!this.current || isSealed(v)) return v;
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', this.current.key, iv);
    c.setAAD(Buffer.from(place));
    const ct = Buffer.concat([c.update(v, 'utf8'), c.final()]);
    return `${PREFIX}${this.current.id}:${Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64url')}`;
  }

  /** The plain value, or `v` itself when it is not sealed or cannot be opened. */
  open(v: string, place: string): string {
    if (!isSealed(v)) return v;
    const [id, data, extra] = v.slice(PREFIX.length).split(':');
    const key = this.byId.get(id);
    if (!key || !data || extra !== undefined) return v;
    const raw = Buffer.from(data, 'base64url');
    if (raw.length < 28) return v;
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', key.key, raw.subarray(0, 12));
      d.setAAD(Buffer.from(place));
      d.setAuthTag(raw.subarray(12, 28));
      return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
    } catch { return v; }
  }

  /** Stored under the present settings already: sealed with the current key, or plain when there is none. */
  settled(v: string): boolean {
    return this.current ? v.startsWith(`${PREFIX}${this.current.id}:`) : !isSealed(v);
  }
}

// ---------- where the keys are ----------

const CONNECTION_SECRETS = ['token', 'apiKey'] as const;
type Row = Record<string, unknown>;
type Change = (v: string, place: string) => string;

/** `data` of a connection with each key passed through `f`; the same object when nothing changed. */
function inConnection(userId: string, provider: string, data: Row, f: Change): Row {
  let out = data;
  for (const field of CONNECTION_SECRETS) {
    const v = data[field];
    if (typeof v !== 'string' || !v) continue;
    const next = f(v, `connection\n${userId}\n${provider}\n${field}`);
    if (next !== v) out = { ...out, [field]: next };
  }
  return out;
}
function inMeta(meta: ProjectMeta, f: Change): ProjectMeta {
  const v = meta.zotero?.apiKey;
  if (typeof v !== 'string' || !v) return meta;
  const next = f(v, `project\n${meta.id}\nzotero`);
  return next === v ? meta : { ...meta, zotero: { ...meta.zotero!, apiKey: next } };
}

/** `store` with the keys sealed on the way in and opened on the way out. */
export function sealed(store: DataStore, vault: Vault): DataStore {
  const seal: Change = (v, p) => vault.seal(v, p);
  const open: Change = (v, p) => vault.open(v, p);
  const overrides: Partial<DataStore> = {
    async getConnection(userId, provider) {
      const data = await store.getConnection(userId, provider);
      return data && inConnection(userId, provider, data, open);
    },
    setConnection: (userId, provider, data) => store.setConnection(userId, provider, inConnection(userId, provider, data, seal)),
    async readMeta(id) {
      const meta = await store.readMeta(id);
      return meta && inMeta(meta, open);
    },
    writeMeta: (meta) => store.writeMeta(inMeta(meta, seal)),
    listMeta: async () => (await store.listMeta()).map((m) => inMeta(m, open)),
    async updateMeta(id, change) {
      const meta = await store.updateMeta(id, (m) => {
        const next = change(inMeta(m, open));
        return next && inMeta(next, seal);
      });
      return meta && inMeta(meta, open);
    },
  };
  // What is set on the store stays above the sealed methods: put into the store
  // itself, a wrapper around readMeta would be called by the readMeta it wraps.
  const put: Partial<DataStore> = {};
  return new Proxy(store, {
    get(target, prop) {
      if (Object.hasOwn(put, prop)) return Reflect.get(put, prop);
      if (Object.hasOwn(overrides, prop)) return Reflect.get(overrides, prop);
      const v = Reflect.get(target, prop, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
    set: (target, prop, value) => Reflect.set(Object.hasOwn(overrides, prop) ? put : target, prop, value),
    deleteProperty: (target, prop) => Reflect.deleteProperty(Object.hasOwn(overrides, prop) ? put : target, prop),
  });
}

// ---------- existing keys, at start ----------

/** Rows and files changed, and keys no setting opens. */
export interface Resealed { changed: number; unreadable: number }

const reseal = (vault: Vault, count: Resealed): Change => (v, place) => {
  if (vault.settled(v)) return v;
  const plain = vault.open(v, place);
  if (isSealed(plain)) { count.unreadable++; return v; }
  return vault.seal(plain, place);
};

/**
 * Brings every stored key to the present settings: readable ones are sealed,
 * ones sealed with an old key are sealed with the new one, and without
 * ALDINE_SECRETS_KEY what ALDINE_SECRETS_KEY_OLD opens is stored readable
 * again. One row at a time, each a whole write, so a crash leaves some rows
 * done and the rest for the next start; a second run changes nothing.
 */
export async function resealStore(store: DataStore, vault: Vault): Promise<Resealed> {
  const count: Resealed = { changed: 0, unreadable: 0 };
  const f = reseal(vault, count);
  for (const c of await store.listConnections()) {
    const next = inConnection(c.userId, c.provider, c.data, f);
    if (next === c.data) continue;
    await store.setConnection(c.userId, c.provider, next);
    count.changed++;
  }
  // The key that is not opened is counted once, by the read.
  const again: Resealed = { changed: 0, unreadable: 0 };
  for (const m of await store.listMeta()) {
    if (inMeta(m, f) === m) continue;
    await store.updateMeta(m.id, (now) => { const next = inMeta(now, reseal(vault, again)); return next === now ? null : next; });
    count.changed++;
  }
  if (count.changed && vault.keySet) await store.dropFreed();
  return count;
}

/**
 * The same for the JSON datastore's files, each with its `.bak`: the ones in
 * use, or the ones a move to SQLite or Postgres left behind, which hold the
 * keys of that day. A damaged file is left to the store. The modification
 * time stays: SqliteStore reads from it whether the files changed after the move.
 */
export function resealJsonFiles(root: string, vault: Vault): Resealed {
  const count: Resealed = { changed: 0, unreadable: 0 };
  const f = reseal(vault, count);
  const each = (file: string, change: (v: any) => unknown) => {
    let st: fs.Stats, v: unknown;
    try { st = fs.statSync(file); v = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return; }
    if (!v || typeof v !== 'object') return;
    const next = change(v);
    if (next === v) return;
    replaceFileDurable(file, JSON.stringify(next, null, 2), { mode: st.mode & 0o777 });
    fs.utimesSync(file, st.atime, st.mtime);
    count.changed++;
  };
  const connections = (all: Record<string, Record<string, Row>>) => {
    let out = all;
    for (const [userId, rows] of Object.entries(all)) {
      for (const [provider, data] of Object.entries(rows ?? {})) {
        const next = data && typeof data === 'object' ? inConnection(userId, provider, data, f) : data;
        if (next !== data) out = { ...out, [userId]: { ...out[userId], [provider]: next } };
      }
    }
    return out;
  };
  for (const file of ['connections.json', 'connections.json.bak']) each(path.join(root, file), connections);
  let names: string[] = [];
  try { names = fs.readdirSync(path.join(root, 'meta')); } catch { /* no JSON files here */ }
  for (const n of names) if (/\.json(\.bak)?$/.test(n)) each(path.join(root, 'meta', n), (m: ProjectMeta) => (typeof m.id === 'string' ? inMeta(m, f) : m));
  return count;
}

/** How the keys are stored now, for the administrator: readable, and not to be opened. */
export async function keysAtRest(store: DataStore): Promise<{ readable: number; unreadable: number }> {
  const out = { readable: 0, unreadable: 0 };
  // Through the wrapper a sealed value here is one it could not open.
  const see: Change = (v) => { if (isSealed(v)) out.unreadable++; else out.readable++; return v; };
  for (const c of await store.listConnections()) {
    const data = await store.getConnection(c.userId, c.provider);
    if (data) inConnection(c.userId, c.provider, data, see);
  }
  for (const m of await store.listMeta()) inMeta(m, see);
  return out;
}
