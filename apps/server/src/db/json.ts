import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ID_RE } from '../util.js';
import { LINK_UNSUPPORTED, replaceFileDurable, writeFileSynced } from '../durable.js';
import { PRE_RENEWAL_SESSION_MS } from './types.js';
import { isStoredDigest, lookupKeys, storedSecret } from './secrets.js';
import type { DataStore, User, EmailPending, ConfirmEmailResult, SessionRow, ResetRow, TokenRecord, ProjectMeta, ProjectVisit, ProjectOpen, ProjectActivity, LastEdit, CompileMark, Comment, OAuthClient, RefreshTokenRecord, Invitation, SignInLink } from './types.js';

/** The top-level files, beside meta/ and comments/. */
const FLAT_FILES = ['users.json', 'sessions.json', 'resets.json', 'tokens.json', 'usage.json', 'connections.json', 'oauth_clients.json', 'refresh_tokens.json', 'visits.json', 'opens.json', 'activity.json', 'invitations.json', 'sign_in_links.json'];

/** Every record of a JSON datastore, in the DataStore's shapes. */
export interface StoreDump {
  users: User[];
  sessions: Array<{ sid: string } & SessionRow>;
  resets: Array<{ token: string } & ResetRow>;
  tokens: TokenRecord[];
  oauthClients: OAuthClient[];
  refreshTokens: RefreshTokenRecord[];
  meta: ProjectMeta[];
  comments: Array<{ projectId: string; list: Comment[] }>;
  usage: Array<{ userId: string; month: string; seconds: number }>;
  connections: Array<{ userId: string; provider: string; data: Record<string, unknown> }>;
  visits: ProjectVisit[];
  opens: ProjectOpen[];
  activity: ProjectActivity[];
  invitations: Invitation[];
  signInLinks: SignInLink[];
}

/** sessions.json as written before `createdAt` existed, too. */
type StoredSession = Omit<SessionRow, 'createdAt'> & { createdAt?: number };
const sessionRow = (r: StoredSession): SessionRow => ({ userId: r.userId, exp: r.exp, createdAt: r.createdAt ?? r.exp - PRE_RENEWAL_SESSION_MS, ...(r.idToken ? { idToken: r.idToken } : {}) });

/** One row of opens.json; `tags` is absent when there are none. */
type OpenEntry = { at: string | null; branch: string | null; hidden: boolean; tags?: string[] };

const INVITATION_ID_RE = /^[0-9a-f]{32}$/;
const byCreated = (a: Invitation, b: Invitation) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

const errCode = (err: unknown) => (err as NodeJS.ErrnoException)?.code ?? '';

/** A datastore file that exists but does not parse, with no usable last-good
 *  copy beside it. Never answered with an empty default: a later write would
 *  then replace what an admin could still restore. */
export class DamagedStoreFileError extends Error {
  constructor(readonly file: string, message: string) {
    super(message);
    this.name = 'DamagedStoreFileError';
  }
}

/**
 * OAuth-minted (family set) and revoked before `cutoff` (ms epoch). An
 * expired-but-unrevoked record is NOT dead: its family's refresh token may
 * still be live, and that record is the only handle Account settings offers
 * for revoking the grant.
 */
function isDeadOAuthToken(t: TokenRecord, cutoff: number): boolean {
  return !!t.family && t.revokedAt != null && Date.parse(t.revokedAt) < cutoff;
}

/**
 * Flat-JSON DataStore: the default before 1.7, kept for ALDINE_DATASTORE=json
 * and as the source SqliteStore copies from on its first start. Preserves the
 * historical on-disk layout so existing deployments keep working:
 *   <metaRoot>/users.json  sessions.json  resets.json  usage.json
 *   <metaRoot>/oauth_clients.json  refresh_tokens.json  visits.json
 *   <metaRoot>/opens.json  activity.json  invitations.json  sign_in_links.json
 *   <metaRoot>/meta/<id>.json          (project metadata)
 *   <metaRoot>/comments/<id>.json      (review comments)
 * Each file has a `<file>.bak` beside it: the version before the last write,
 * which a file torn by a crash is restored from on read. Writes are atomic
 * and flushed (durable.ts). Node's synchronous fs calls don't interleave, so
 * a single process is race-free; multi-node needs Postgres.
 */
export class JsonStore implements DataStore {
  private usersPath: string;
  private sessionsPath: string;
  private resetsPath: string;
  private tokensPath: string;
  private usagePath: string;
  private connectionsPath: string;
  private oauthClientsPath: string;
  private refreshPath: string;
  private visitsPath: string;
  private opensPath: string;
  private activityPath: string;
  private invitationsPath: string;
  private signInLinksPath: string;
  private metaDir: string;
  private commentsDir: string;
  private flat: Set<string>;

  constructor(private metaRoot: string) {
    this.usersPath = path.join(metaRoot, 'users.json');
    this.sessionsPath = path.join(metaRoot, 'sessions.json');
    this.resetsPath = path.join(metaRoot, 'resets.json');
    this.tokensPath = path.join(metaRoot, 'tokens.json');
    this.usagePath = path.join(metaRoot, 'usage.json');
    this.connectionsPath = path.join(metaRoot, 'connections.json');
    this.oauthClientsPath = path.join(metaRoot, 'oauth_clients.json');
    this.refreshPath = path.join(metaRoot, 'refresh_tokens.json');
    this.visitsPath = path.join(metaRoot, 'visits.json');
    this.opensPath = path.join(metaRoot, 'opens.json');
    this.activityPath = path.join(metaRoot, 'activity.json');
    this.invitationsPath = path.join(metaRoot, 'invitations.json');
    this.signInLinksPath = path.join(metaRoot, 'sign_in_links.json');
    this.metaDir = path.join(metaRoot, 'meta');
    this.commentsDir = path.join(metaRoot, 'comments');
    this.flat = new Set([this.usersPath, this.sessionsPath, this.resetsPath, this.tokensPath, this.usagePath, this.connectionsPath, this.oauthClientsPath, this.refreshPath, this.visitsPath, this.opensPath, this.activityPath, this.invitationsPath, this.signInLinksPath]);
  }

  /** The newest modification time (ms) of a datastore file under
   *  `metaRoot`, or null when there is none: a fresh install. */
  static lastWrite(metaRoot: string): number | null {
    let last: number | null = null;
    const see = (file: string) => {
      try { last = Math.max(last ?? 0, fs.statSync(file).mtimeMs); } catch { /* absent */ }
    };
    for (const f of FLAT_FILES) see(path.join(metaRoot, f));
    for (const dir of ['meta', 'comments']) {
      let names: string[] = [];
      try { names = fs.readdirSync(path.join(metaRoot, dir)); } catch { /* absent */ }
      for (const f of names) if (f.endsWith('.json')) see(path.join(metaRoot, dir, f));
    }
    return last;
  }

  /** Every record, for copying into another backend. A damaged file is
   *  restored from its .bak or throws DamagedStoreFileError, as on any read:
   *  nothing is skipped. Call after init(). */
  dump(): StoreDump {
    const perProject = <T>(dir: string): Array<[string, T]> => {
      const out: Array<[string, T]> = [];
      for (const f of fs.readdirSync(dir).sort()) {
        if (!f.endsWith('.json')) continue;
        const v = this.load<T>(path.join(dir, f));
        if (v != null) out.push([f.slice(0, -'.json'.length), v]);
      }
      return out;
    };
    const d: StoreDump = {
      users: Object.values(this.users()),
      sessions: Object.entries(this.sessions()).map(([sid, r]) => ({ sid, ...sessionRow(r) })),
      resets: Object.entries(this.resets()).map(([token, r]) => ({ token, ...r })),
      tokens: Object.values(this.tokens()).map((t) => ({ ...t, clientName: t.clientName ?? null, family: t.family ?? null })),
      oauthClients: Object.values(this.oauthClients()),
      refreshTokens: Object.values(this.refreshTokens()),
      meta: perProject<ProjectMeta>(this.metaDir).map(([, m]) => m),
      comments: perProject<Comment[]>(this.commentsDir).map(([projectId, list]) => ({ projectId, list })),
      usage: Object.entries(this.usage()).flatMap(([userId, rec]) => Object.entries(this.userMonths(rec)).map(([month, seconds]) => ({ userId, month, seconds }))),
      connections: Object.entries(this.connections()).flatMap(([userId, rows]) => Object.entries(rows).map(([provider, data]) => ({ userId, provider, data }))),
      visits: Object.entries(this.visits()).flatMap(([userId, rows]) => Object.entries(rows).map(([key, r]) => {
        const at = key.indexOf('::');
        return { userId, projectId: key.slice(0, at), branch: key.slice(at + 2), head: r.head, at: r.at, promptedHead: r.promptedHead ?? null };
      })),
      opens: Object.entries(this.opens()).flatMap(([userId, rows]) => Object.entries(rows).map(([projectId, r]) => this.openRow(userId, projectId, r))),
      activity: Object.entries(this.activity()).map(([projectId, r]) => ({ projectId, lastEdit: r.lastEdit ?? null, compile: r.compile ?? {} })),
      invitations: Object.values(this.invitations()),
      signInLinks: Object.values(this.signInLinks()),
    };
    return this.clone(d);
  }

  async init(): Promise<void> {
    for (const d of [this.metaRoot, this.metaDir, this.commentsDir]) fs.mkdirSync(d, { recursive: true });
    // A damaged file without a usable .bak fails startup, naming the file,
    // instead of every request that reads it.
    await this.check();
  }
  async close(): Promise<void> {}

  /** Throws when a flat file can be neither read nor restored from its .bak.
   *  Cached files cost nothing; one dropped after a failed write is re-read. */
  async check(): Promise<void> {
    for (const p of this.flat) this.read(p, {});
  }

  // Write-through cache of the FLAT JSON files only (users/sessions/resets/usage/
  // connections) — per-id meta/comment files are read straight from disk, so
  // caching their writes would only leak memory. The header guarantees
  // single-process access, so the cache is authoritative for reads. This avoids
  // re-parsing users.json + sessions.json on every authenticated request.
  private cache = new Map<string, unknown>();
  private read<T>(p: string, dflt: T): T {
    if (this.cache.has(p)) return this.cache.get(p) as T;
    // Only a genuinely-absent file means "empty" (a fresh store). A transient
    // read error (EMFILE/EIO/EACCES) or a damaged file must NOT be cached as
    // the empty default — a later write would then persist that default OVER
    // real data. load() throws for both, so the next call retries the disk.
    const v = this.load<T>(p) ?? dflt;
    this.cache.set(p, v);
    return v;
  }

  /** A JSON file's content, or null when it does not exist. A file that does
   *  not parse (a write torn by a crash: empty, cut short, zero-filled) is
   *  restored from its .bak when that parses, else DamagedStoreFileError. */
  private load<T>(p: string): T | null {
    let raw: string;
    try {
      raw = fs.readFileSync(p, 'utf8');
    } catch (err) {
      if (errCode(err) === 'ENOENT') return null;
      throw err;
    }
    try {
      return JSON.parse(raw) as T;
    } catch (err) {
      return this.restore<T>(p, raw.length ? (err as Error).message : 'the file is empty');
    }
  }

  private restore<T>(p: string, why: string): T {
    const bak = `${p}.bak`;
    let v: T;
    try {
      v = JSON.parse(fs.readFileSync(bak, 'utf8')) as T;
    } catch (err) {
      const bakWhy = errCode(err) === 'ENOENT' ? 'does not exist' : `cannot be read either (${(err as Error).message})`;
      const dir = path.dirname(p);
      let tmps: string[] = [];
      try { tmps = fs.readdirSync(dir).filter((f) => f.startsWith(`${path.basename(p)}.`) && f.endsWith('.tmp')); } catch { /* the message names no candidates */ }
      throw new DamagedStoreFileError(p,
        `Datastore file ${p} cannot be read (${why}), and its last-good copy ${bak} ${bakWhy}. ` +
        'Restore it from a backup (deploy/restore.sh; deploy/README.md, "Restore"); with none, deleting it starts it over empty.' +
        (tmps.length ? ` Interrupted writes left ${tmps.map((f) => path.join(dir, f)).join(', ')}, which may hold a newer copy.` : ''));
    }
    console.error(`[store] ${p} cannot be read (${why}); restoring it from ${bak}. The last change written to it before the damage is lost.`);
    try {
      this.write(p, v, { keepPrevious: false }); // the damaged file must not become the .bak
    } catch (err) {
      throw new DamagedStoreFileError(p, `Datastore file ${p} cannot be read (${why}); ${bak} is good, but restoring ${path.basename(p)} from it failed: ${(err as Error).message}`);
    }
    return v;
  }

  private write(p: string, v: unknown, opts: { keepPrevious?: boolean } = {}): void {
    if (this.flat.has(p)) this.cache.set(p, v); // only flat files are served from cache
    try {
      if (opts.keepPrevious !== false) this.keepPrevious(p);
      replaceFileDurable(p, JSON.stringify(v, null, 2), { mode: 0o600 });
    } catch (err) {
      // The in-memory entry now holds an unpersisted (caller-mutated) value; drop
      // it so the next read re-reads authoritative disk instead of serving it.
      this.cache.delete(p);
      throw err;
    }
  }

  /** Make the current file `<file>.bak` before it is replaced: a hard link,
   *  so it costs no copy and keeps the file's 0600 mode. */
  private keepPrevious(p: string): void {
    // Flat files were parsed (or restored) by read() before any write; a
    // per-project file may be written unread, and a torn one must not
    // replace a good .bak.
    if (!this.flat.has(p)) {
      try { JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return; }
    }
    const bak = `${p}.bak`;
    fs.rmSync(bak, { force: true });
    try {
      fs.linkSync(p, bak);
    } catch (err) {
      if (errCode(err) === 'ENOENT') return; // nothing written yet
      if (!LINK_UNSUPPORTED.has(errCode(err))) throw err;
      writeFileSynced(bak, fs.readFileSync(p), { mode: 0o600 });
    }
  }

  // The flat-file cache holds live objects; returning (or storing) them by
  // reference lets a caller's later mutation silently change the store before
  // any write — the Postgres backend never aliases. Copy at the boundary so
  // both backends behave identically ("mutating a returned row is a no-op").
  private clone<T>(v: T): T { return v == null ? v : structuredClone(v); }

  // ---- users ----
  private users() { return this.read<Record<string, User>>(this.usersPath, {}); }
  async createUser(u: User) {
    const m = this.users();
    // Enforce email-uniqueness like Postgres' UNIQUE(email): this read-check-write
    // is synchronous (no await), so it closes the register() TOCTOU race that two
    // interleaved sign-ups would otherwise slip through on the JSON backend.
    if (u.email && Object.values(m).some((x) => x.id !== u.id && (x.email === u.email || !!x.emails?.some((e) => !e.pending && e.email === u.email)))) {
      throw new Error('An account with that email already exists');
    }
    if (u.subject && Object.values(m).some((x) => x.subject === u.subject && x.id !== u.id)) {
      throw new Error('An account for that identity already exists');
    }
    m[u.id] = this.clone(u);
    this.write(this.usersPath, m);
  }
  // Synchronous from read to write, so no other call runs in between.
  async updateUser(id: string, change: (user: User) => User | null) {
    const m = this.users();
    if (!m[id]) return null;
    const changed = change(this.clone(m[id]));
    if (!changed) return this.clone(m[id]);
    const next = this.clone(changed);
    const { disabledAt, emails, email } = m[id];
    if (disabledAt) next.disabledAt = disabledAt;
    else delete next.disabledAt;
    if (emails?.length) next.emails = emails;
    else delete next.emails;
    // An address is changed here only when nobody else has it confirmed.
    if (next.email && next.email !== email && Object.values(m).some((x) => x.id !== id && !!x.emails?.some((e) => !e.pending && e.email === next.email))) {
      throw new Error('An account with that email already exists');
    }
    m[id] = next;
    this.write(this.usersPath, m);
    return this.clone(next);
  }
  async setDisabled(id: string, disabledAt: string | null) {
    const m = this.users();
    if (!m[id]) return;
    if (disabledAt) m[id].disabledAt = disabledAt;
    else delete m[id].disabledAt;
    this.write(this.usersPath, m);
  }
  async deleteUser(id: string) {
    const drop = <T>(p: string, rows: Record<string, T>, mine: (k: string, v: T) => boolean) => {
      let changed = false;
      for (const [k, v] of Object.entries(rows)) if (mine(k, v)) { delete rows[k]; changed = true; }
      if (changed) this.write(p, rows);
    };
    drop(this.sessionsPath, this.sessions(), (_k, v) => v.userId === id);
    drop(this.resetsPath, this.resets(), (_k, v) => v.userId === id);
    drop(this.tokensPath, this.tokens(), (_k, v) => v.userId === id);
    drop(this.refreshPath, this.refreshTokens(), (_k, v) => v.userId === id);
    drop(this.connectionsPath, this.connections(), (k) => k === id);
    drop(this.opensPath, this.opens(), (k) => k === id);
    drop(this.visitsPath, this.visits(), (k) => k === id);
    drop(this.signInLinksPath, this.signInLinks(), (_k, v) => v.userId === id);
    drop(this.usersPath, this.users(), (k) => k === id);
  }
  async listUsers() { return Object.values(this.users()).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((u) => this.clone(u)); }
  async touchUser(id: string, lastSeenAt: string) {
    const m = this.users();
    if (!m[id]) return;
    m[id].lastSeenAt = lastSeenAt;
    this.write(this.usersPath, m);
  }
  async setEmailPending(id: string, pending: EmailPending | null) {
    const m = this.users();
    if (!m[id]) return;
    if (pending) m[id].emailPending = this.clone(pending);
    else delete m[id].emailPending;
    this.write(this.usersPath, m);
  }
  async addUserEmail(userId: string, email: string, pending: EmailPending, addedAt: string) {
    const m = this.users();
    const u = m[userId];
    if (!u || u.email === email || u.emails?.some((e) => e.email === email)) return false;
    u.emails = [...(u.emails ?? []), { email, addedAt, pending: this.clone(pending) }];
    this.write(this.usersPath, m);
    return true;
  }
  async setUserEmailPending(userId: string, email: string, pending: EmailPending) {
    const m = this.users();
    const e = m[userId]?.emails?.find((x) => x.email === email);
    if (!e?.pending) return false;
    e.pending = this.clone(pending);
    this.write(this.usersPath, m);
    return true;
  }
  async confirmUserEmail(userId: string, email: string): Promise<ConfirmEmailResult> {
    const m = this.users();
    const e = m[userId]?.emails?.find((x) => x.email === email);
    if (!e) return 'missing';
    if (Object.values(m).some((x) => x.id !== userId && (x.email === email || !!x.emails?.some((o) => !o.pending && o.email === email)))) return 'taken';
    if (e.pending) {
      delete e.pending;
      this.write(this.usersPath, m);
    }
    return 'ok';
  }
  async removeUserEmail(userId: string, email: string) {
    const m = this.users();
    const u = m[userId];
    if (!u?.emails?.some((e) => e.email === email)) return false;
    const rest = u.emails.filter((e) => e.email !== email);
    if (rest.length) u.emails = rest;
    else delete u.emails;
    this.write(this.usersPath, m);
    return true;
  }
  async makePrimaryEmail(userId: string, email: string) {
    const m = this.users();
    const u = m[userId];
    const e = u?.emails?.find((x) => x.email === email);
    if (!u || !e || e.pending || !u.email || u.emailPending) return false;
    u.emails = [...u.emails!.filter((x) => x.email !== email), { email: u.email, addedAt: new Date().toISOString() }];
    u.email = email;
    this.write(this.usersPath, m);
    return true;
  }
  async findUserByExtraEmail(email: string) {
    return this.clone(Object.values(this.users()).find((u) => !!u.emails?.some((e) => !e.pending && e.email === email)) || null);
  }
  async getUser(id: string) { return this.clone(this.users()[id] || null); }
  async findUserByEmail(email: string) { return this.clone(Object.values(this.users()).find((u) => u.email === email) || null); }
  async findUserBySubject(subject: string) { return this.clone(Object.values(this.users()).find((u) => u.subject === subject) || null); }

  // ---- sessions ----
  private sessions() { return this.read<Record<string, StoredSession>>(this.sessionsPath, {}); }
  async createSession(sid: string, userId: string, exp: number, createdAt: number, idToken?: string) {
    const s = this.sessions();
    const now = Date.now();
    for (const [k, v] of Object.entries(s)) if (v.exp < now) delete s[k]; // opportunistic prune
    s[storedSecret(sid)] = { userId, exp, createdAt, ...(idToken ? { idToken } : {}) };
    this.write(this.sessionsPath, s);
  }
  /** The key `sid`'s row is stored under, if there is one (secrets.ts). */
  private sessionKey(s: Record<string, StoredSession>, sid: string): string | null {
    return lookupKeys(sid).find((k) => Object.hasOwn(s, k)) ?? null;
  }
  async getSession(sid: string) { const s = this.sessions(); const k = this.sessionKey(s, sid); return k ? sessionRow(s[k]) : null; }
  async renewSession(sid: string, exp: number) {
    const s = this.sessions();
    const k = this.sessionKey(s, sid);
    if (!k || s[k].exp >= exp) return false;
    s[k] = { ...sessionRow(s[k]), exp };
    this.write(this.sessionsPath, s);
    return true;
  }
  async deleteSession(sid: string) {
    const s = this.sessions(); let changed = false;
    for (const k of lookupKeys(sid)) if (Object.hasOwn(s, k)) { delete s[k]; changed = true; }
    if (changed) this.write(this.sessionsPath, s);
  }
  async deleteSessionsForUser(userId: string) {
    const s = this.sessions(); let changed = false;
    for (const [k, v] of Object.entries(s)) if (v.userId === userId) { delete s[k]; changed = true; }
    if (changed) this.write(this.sessionsPath, s);
  }

  // ---- resets ----
  private resets() { return this.read<Record<string, ResetRow>>(this.resetsPath, {}); }
  async createReset(token: string, userId: string, exp: number) {
    const r = this.resets();
    const now = Date.now();
    for (const [t, v] of Object.entries(r)) if (v.exp < now) delete r[t];
    r[storedSecret(token)] = { userId, exp };
    this.write(this.resetsPath, r);
  }
  async getReset(token: string) {
    const r = this.resets();
    const k = lookupKeys(token).find((key) => Object.hasOwn(r, key));
    return this.clone(k ? r[k] : null);
  }
  async deleteReset(token: string) {
    const r = this.resets(); let changed = false;
    for (const k of lookupKeys(token)) if (Object.hasOwn(r, k)) { delete r[k]; changed = true; }
    if (changed) this.write(this.resetsPath, r);
    return changed;
  }
  async deleteResetsForUser(userId: string) {
    const r = this.resets(); let changed = false;
    for (const [k, v] of Object.entries(r)) if (v.userId === userId) { delete r[k]; changed = true; }
    if (changed) this.write(this.resetsPath, r);
  }

  async sealLegacySecrets(): Promise<number> {
    let sealed = 0;
    for (const file of [this.sessionsPath, this.resetsPath]) {
      const rows = this.read<Record<string, unknown>>(file, {});
      const legacy = Object.keys(rows).filter((k) => !isStoredDigest(k));
      if (!legacy.length) continue;
      for (const k of legacy) { rows[storedSecret(k)] = rows[k]; delete rows[k]; }
      this.write(file, rows);
      sealed += legacy.length;
    }
    return sealed;
  }

  // ---- personal access tokens ----
  private tokens() { return this.read<Record<string, TokenRecord>>(this.tokensPath, {}); }
  async createToken(t: TokenRecord) {
    const m = this.tokens();
    // Every refresh rotation leaves a revoked record behind; prune the
    // OAuth-minted ones a week after they were revoked.
    const cutoff = Date.now() - 7 * 864e5;
    for (const [k, v] of Object.entries(m)) if (isDeadOAuthToken(v, cutoff)) delete m[k];
    m[t.id] = this.clone(t);
    this.write(this.tokensPath, m);
  }
  async getToken(id: string) { return this.clone(this.tokens()[id] || null); }
  async getTokenByHash(hash: string) { return this.clone(Object.values(this.tokens()).find((t) => t.hash === hash) || null); }
  async listTokensForUser(userId: string) {
    return this.clone(Object.values(this.tokens()).filter((t) => t.userId === userId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async updateToken(t: TokenRecord) { const m = this.tokens(); m[t.id] = this.clone(t); this.write(this.tokensPath, m); }
  async touchToken(id: string, lastUsedAt: string) {
    const m = this.tokens();
    if (m[id]) { m[id].lastUsedAt = lastUsedAt; this.write(this.tokensPath, m); }
  }
  async revokeTokensInFamily(family: string, revokedAt: string) {
    const m = this.tokens(); let changed = false;
    for (const t of Object.values(m)) if (t.family === family && !t.revokedAt) { t.revokedAt = revokedAt; changed = true; }
    if (changed) this.write(this.tokensPath, m);
  }

  // ---- OAuth clients ----
  private oauthClients() { return this.read<Record<string, OAuthClient>>(this.oauthClientsPath, {}); }
  async createOAuthClient(c: OAuthClient) { const m = this.oauthClients(); m[c.id] = this.clone(c); this.write(this.oauthClientsPath, m); }
  async getOAuthClient(id: string) { return this.clone(this.oauthClients()[id] || null); }
  async touchOAuthClient(id: string, lastUsedAt: string) {
    const m = this.oauthClients();
    if (m[id]) { m[id].lastUsedAt = lastUsedAt; this.write(this.oauthClientsPath, m); }
  }
  async countOAuthClients() { return Object.keys(this.oauthClients()).length; }
  async evictOldestOAuthClients(n: number) {
    if (n <= 0) return 0;
    const m = this.oauthClients();
    const victims = Object.values(m).sort((a, b) => a.lastUsedAt.localeCompare(b.lastUsedAt)).slice(0, n);
    for (const v of victims) delete m[v.id];
    if (victims.length) this.write(this.oauthClientsPath, m);
    return victims.length;
  }

  async listOAuthClients() {
    const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    return this.clone(Object.values(this.oauthClients()).sort((a, b) => order(b.lastUsedAt, a.lastUsedAt) || order(a.id, b.id)));
  }
  async deleteOAuthClient(id: string) {
    const m = this.oauthClients();
    if (!m[id]) return false;
    delete m[id];
    this.write(this.oauthClientsPath, m);
    return true;
  }

  // ---- OAuth refresh tokens ----
  private refreshTokens() { return this.read<Record<string, RefreshTokenRecord>>(this.refreshPath, {}); }
  async createRefresh(r: RefreshTokenRecord) {
    const m = this.refreshTokens();
    // Opportunistic prune, like sessions: a rotated-every-24h connector would
    // otherwise grow this file by one dead record per day forever.
    const cutoff = Date.now() - 7 * 864e5;
    for (const [k, v] of Object.entries(m)) if (Date.parse(v.expiresAt) < cutoff) delete m[k];
    m[r.id] = this.clone(r);
    this.write(this.refreshPath, m);
  }
  async getRefreshByHash(hash: string) { return this.clone(Object.values(this.refreshTokens()).find((r) => r.hash === hash) || null); }
  async markRefreshUsed(id: string, usedAt: string) {
    const m = this.refreshTokens();
    if (!m[id] || m[id].usedAt || m[id].revokedAt) return false;
    m[id].usedAt = usedAt;
    this.write(this.refreshPath, m);
    return true;
  }
  async revokeRefreshFamily(family: string, revokedAt: string) {
    const m = this.refreshTokens(); let changed = false;
    for (const r of Object.values(m)) if (r.family === family && !r.revokedAt) { r.revokedAt = revokedAt; changed = true; }
    if (changed) this.write(this.refreshPath, m);
  }
  async revokeCredentialsForUser(userId: string, revokedAt: string) {
    const tokens = this.tokens(); let changed = false;
    for (const t of Object.values(tokens)) if (t.userId === userId && !t.revokedAt) { t.revokedAt = revokedAt; changed = true; }
    if (changed) this.write(this.tokensPath, tokens);
    const refresh = this.refreshTokens(); changed = false;
    for (const r of Object.values(refresh)) if (r.userId === userId && !r.revokedAt) { r.revokedAt = revokedAt; changed = true; }
    if (changed) this.write(this.refreshPath, refresh);
  }
  async listOAuthConnections(now: string) {
    const by = new Map<string, { clientName: string; families: Set<string> }>();
    for (const r of Object.values(this.refreshTokens())) {
      if (r.revokedAt || r.expiresAt <= now) continue;
      const hit = by.get(r.clientId) ?? { clientName: r.clientName, families: new Set<string>() };
      if (r.clientName > hit.clientName) hit.clientName = r.clientName;
      hit.families.add(r.family);
      by.set(r.clientId, hit);
    }
    return [...by].map(([clientId, v]) => ({ clientId, clientName: v.clientName, connections: v.families.size })).sort((a, b) => (a.clientId < b.clientId ? -1 : a.clientId > b.clientId ? 1 : 0));
  }
  async revokeCredentialsForClient(clientId: string, revokedAt: string) {
    const refresh = this.refreshTokens();
    const mine = Object.values(refresh).filter((r) => r.clientId === clientId);
    const ended = new Set(mine.filter((r) => !r.revokedAt).map((r) => r.family));
    if (!ended.size) return 0;
    for (const r of mine) if (!r.revokedAt) r.revokedAt = revokedAt;
    this.write(this.refreshPath, refresh);
    const tokens = this.tokens(); let changed = false;
    for (const t of Object.values(tokens)) if (t.family && ended.has(t.family) && !t.revokedAt) { t.revokedAt = revokedAt; changed = true; }
    if (changed) this.write(this.tokensPath, tokens);
    return ended.size;
  }

  // ---- project meta ----
  private metaPath(id: string) { if (!PROJECT_ID_RE.test(id)) throw new Error('bad project id'); return path.join(this.metaDir, `${id}.json`); }
  // A damaged file without a usable .bak throws (it reads as "not found" to
  // callers that catch), and so does one that cannot be read, or a missing one
  // while the folder is away: a held document is dropped when its project is
  // gone (collab.ts, deletedElsewhere). A malformed id reads as absent.
  async readMeta(id: string) {
    if (!PROJECT_ID_RE.test(id)) return null;
    try {
      const meta = this.load<ProjectMeta>(this.metaPath(id));
      if (!meta) fs.accessSync(this.metaDir, fs.constants.R_OK | fs.constants.X_OK);
      return meta;
    } catch (err) {
      if (err instanceof DamagedStoreFileError) throw err;
      throw new Error('the project data cannot be read', { cause: err });
    }
  }
  async writeMeta(meta: ProjectMeta) { this.write(this.metaPath(meta.id), meta); }
  async deleteMeta(id: string) {
    const p = this.metaPath(id);
    fs.rmSync(p, { force: true });
    fs.rmSync(`${p}.bak`, { force: true });
  }
  async addShareEntry(projectId: string, entry: string) {
    const file = this.metaPath(projectId);
    const meta = this.load<ProjectMeta>(file);
    if (!meta) return false;
    const share = meta.share ?? { mode: 'private' as const, collaborators: [] };
    if (meta.share && share.collaborators.includes(entry)) return true;
    meta.share = { ...share, collaborators: [...share.collaborators, entry] };
    this.write(file, meta);
    return true;
  }
  // Synchronous from load to write, so no other call runs in between.
  async updateMeta(id: string, change: (meta: ProjectMeta) => ProjectMeta | null) {
    const file = this.metaPath(id);
    const meta = this.load<ProjectMeta>(file);
    if (!meta) return null;
    const next = change(meta);
    if (!next) return meta;
    this.write(file, next);
    return next;
  }
  async listMeta() {
    if (!fs.existsSync(this.metaDir)) return [];
    const out: ProjectMeta[] = [];
    for (const f of fs.readdirSync(this.metaDir)) {
      if (!f.endsWith('.json')) continue;
      // Skip an unreadable/damaged file rather than failing the whole listing
      // (one bad project ≠ dead dashboard).
      try {
        const m = this.load<ProjectMeta>(path.join(this.metaDir, f));
        if (m) out.push(m);
      } catch (err) { console.error(`[store] skipping unreadable meta ${f}:`, (err as Error).message); }
    }
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // ---- comments ----
  private commentPath(id: string) { if (!PROJECT_ID_RE.test(id)) throw new Error('bad project id'); return path.join(this.commentsDir, `${id}.json`); }
  // A damaged file without a usable .bak throws: an empty list here would be
  // saved over it with the next comment.
  async loadComments(projectId: string) {
    try { return this.load<Comment[]>(this.commentPath(projectId)) ?? []; }
    catch (err) { if (err instanceof DamagedStoreFileError) throw err; return []; }
  }
  async saveComments(projectId: string, list: Comment[]) { this.write(this.commentPath(projectId), list); }
  // Synchronous from load to write, so no other call runs in between.
  async updateComments(projectId: string, change: (list: Comment[]) => Comment[] | null) {
    const file = this.commentPath(projectId);
    if (!this.load<ProjectMeta>(this.metaPath(projectId))) return false;
    const next = change(this.load<Comment[]>(file) ?? []);
    if (next) this.write(file, next);
    return true;
  }
  async deleteComments(projectId: string) {
    const p = this.commentPath(projectId);
    fs.rmSync(p, { force: true });
    fs.rmSync(`${p}.bak`, { force: true });
  }

  // ---- agent-review marks ----
  // Keyed `{ [userId]: { "<projectId>::<branch>": row } }`. PROJECT_ID_RE is
  // [a-z0-9]{4,20}, so the `::` join can never be ambiguous.
  private visits() { return this.read<Record<string, Record<string, { head: string; at: string; promptedHead: string | null }>>>(this.visitsPath, {}); }
  private visitKey(projectId: string, branch: string) {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    return `${projectId}::${branch}`;
  }
  async getProjectVisit(userId: string, projectId: string, branch: string): Promise<ProjectVisit | null> {
    // A malformed id reads as absent, like readMeta — never a 500 on a probe.
    if (!PROJECT_ID_RE.test(projectId)) return null;
    const row = this.visits()[userId]?.[this.visitKey(projectId, branch)];
    return row ? this.clone({ userId, projectId, branch, ...row }) : null;
  }
  async listProjectVisitsOf(userId: string): Promise<ProjectVisit[]> {
    return Object.entries(this.visits()[userId] ?? {}).map(([k, row]) => {
      const cut = k.indexOf('::');
      return { userId, projectId: k.slice(0, cut), branch: k.slice(cut + 2), ...row };
    });
  }
  async setProjectVisit(v: ProjectVisit): Promise<void> {
    const m = this.visits();
    (m[v.userId] ||= {})[this.visitKey(v.projectId, v.branch)] = { head: v.head, at: v.at, promptedHead: v.promptedHead };
    this.write(this.visitsPath, m);
  }
  async deleteProjectVisits(projectId: string): Promise<void> {
    const prefix = `${this.visitKey(projectId, '')}`;
    const m = this.visits();
    let changed = false;
    for (const rows of Object.values(m)) {
      for (const k of Object.keys(rows)) if (k.startsWith(prefix)) { delete rows[k]; changed = true; }
    }
    if (changed) this.write(this.visitsPath, m);
  }
  async listProjectVisitors(projectId: string): Promise<string[]> {
    if (!PROJECT_ID_RE.test(projectId)) return [];
    const prefix = this.visitKey(projectId, '');
    return Object.entries(this.visits()).filter(([, rows]) => Object.keys(rows).some((k) => k.startsWith(prefix))).map(([userId]) => userId);
  }
  async deleteProjectVisitsOf(userId: string, projectId: string): Promise<void> {
    const prefix = this.visitKey(projectId, '');
    this.dropVisits((u, k) => u === userId && k.startsWith(prefix));
  }
  async deleteProjectVisitsAt(projectId: string, branch: string): Promise<void> {
    const key = this.visitKey(projectId, branch);
    this.dropVisits((_, k) => k === key);
  }
  private dropVisits(gone: (userId: string, key: string) => boolean): void {
    const m = this.visits();
    let changed = false;
    for (const [userId, rows] of Object.entries(m)) {
      for (const k of Object.keys(rows)) if (gone(userId, k)) { delete rows[k]; changed = true; }
    }
    if (changed) this.write(this.visitsPath, m);
  }

  // ---- project list: opens ----
  // Keyed `{ [userId]: { [projectId]: row } }`.
  private opens() { return this.read<Record<string, Record<string, OpenEntry>>>(this.opensPath, {}); }
  private openRow(userId: string, projectId: string, r: OpenEntry): ProjectOpen {
    return { userId, projectId, at: r.at ?? null, branch: r.branch ?? null, hidden: !!r.hidden, ...(r.tags?.length ? { tags: [...r.tags] } : {}) };
  }
  async listProjectOpens(userId: string): Promise<ProjectOpen[]> {
    return Object.entries(this.opens()[userId] ?? {}).map(([projectId, r]) => this.openRow(userId, projectId, r));
  }
  async getProjectOpen(userId: string, projectId: string): Promise<ProjectOpen | null> {
    if (!PROJECT_ID_RE.test(projectId)) return null;
    const r = this.opens()[userId]?.[projectId];
    return r ? this.openRow(userId, projectId, r) : null;
  }
  async lastProjectOpens(): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (const rows of Object.values(this.opens())) {
      for (const [id, r] of Object.entries(rows)) if (r.at && r.at > (out.get(id) ?? '')) out.set(id, r.at);
    }
    return out;
  }
  async setProjectOpen(o: ProjectOpen): Promise<void> {
    if (!PROJECT_ID_RE.test(o.projectId)) throw new Error('bad project id');
    const m = this.opens();
    const tags = m[o.userId]?.[o.projectId]?.tags;
    (m[o.userId] ||= {})[o.projectId] = { at: o.at, branch: o.branch, hidden: o.hidden, ...(tags?.length ? { tags } : {}) };
    this.write(this.opensPath, m);
  }
  async setProjectTags(userId: string, projectId: string, tags: string[]): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    const m = this.opens();
    const { tags: _old, ...row } = m[userId]?.[projectId] ?? { at: null, branch: null, hidden: false };
    (m[userId] ||= {})[projectId] = tags.length ? { ...row, tags: [...tags] } : row;
    this.write(this.opensPath, m);
  }
  async deleteProjectOpen(userId: string, projectId: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    const m = this.opens();
    if (!m[userId]?.[projectId]) return;
    delete m[userId][projectId];
    this.write(this.opensPath, m);
  }
  async resetProjectOpenBranch(projectId: string, branch: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    const m = this.opens();
    let changed = false;
    for (const rows of Object.values(m)) {
      const r = rows[projectId];
      if (r && r.branch === branch) { r.branch = 'main'; changed = true; }
    }
    if (changed) this.write(this.opensPath, m);
  }
  async deleteProjectOpens(projectId: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    const m = this.opens();
    let changed = false;
    for (const rows of Object.values(m)) if (rows[projectId]) { delete rows[projectId]; changed = true; }
    if (changed) this.write(this.opensPath, m);
  }

  // ---- project list: activity ----
  // Keyed `{ [projectId]: { lastEdit, compile: { [branch]: mark } } }`.
  private activity() { return this.read<Record<string, { lastEdit: LastEdit | null; compile: Record<string, CompileMark> }>>(this.activityPath, {}); }
  async listProjectActivity(): Promise<ProjectActivity[]> {
    return Object.entries(this.activity()).map(([projectId, r]) => this.clone({ projectId, lastEdit: r.lastEdit ?? null, compile: r.compile ?? {} }));
  }
  async setLastEdit(projectId: string, lastEdit: LastEdit): Promise<void> {
    return this.setLastEdits([{ projectId, lastEdit }]);
  }
  // One rewrite of activity.json for the whole batch: the file holds every
  // project, so a write per project would be quadratic in the project count.
  async setLastEdits(entries: Array<{ projectId: string; lastEdit: LastEdit }>): Promise<void> {
    for (const { projectId } of entries) if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    const m = this.activity();
    let changed = false;
    for (const { projectId, lastEdit } of entries) {
      const row = (m[projectId] ||= { lastEdit: null, compile: {} });
      if (row.lastEdit && row.lastEdit.at >= lastEdit.at) continue;
      row.lastEdit = this.clone(lastEdit);
      changed = true;
    }
    if (changed) this.write(this.activityPath, m);
  }
  async setCompileMark(projectId: string, branch: string, mark: CompileMark | null): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    const m = this.activity();
    if (!mark) {
      if (!m[projectId]?.compile?.[branch]) return;
      delete m[projectId].compile[branch];
    } else {
      const row = (m[projectId] ||= { lastEdit: null, compile: {} });
      (row.compile ||= {})[branch] = this.clone(mark);
    }
    this.write(this.activityPath, m);
  }
  async deleteProjectActivity(projectId: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    const m = this.activity();
    if (!m[projectId]) return;
    delete m[projectId];
    this.write(this.activityPath, m);
  }

  // ---- invitations ----
  // Keyed `{ [id]: row }`.
  private invitations() { return this.read<Record<string, Invitation>>(this.invitationsPath, {}); }
  async setInvitation(inv: Invitation): Promise<void> {
    if (!INVITATION_ID_RE.test(inv.id)) throw new Error('bad invitation id');
    if (!PROJECT_ID_RE.test(inv.projectId)) throw new Error('bad project id');
    const m = this.invitations();
    m[inv.id] = this.clone(inv);
    this.write(this.invitationsPath, m);
  }
  async getInvitation(id: string): Promise<Invitation | null> {
    if (!INVITATION_ID_RE.test(id)) return null;
    return this.clone(this.invitations()[id] ?? null);
  }
  async listProjectInvitations(projectId: string): Promise<Invitation[]> {
    return Object.values(this.invitations()).filter((i) => i.projectId === projectId).sort(byCreated).map((i) => this.clone(i));
  }
  async listInvitationsTo(to: string[]): Promise<Invitation[]> {
    const want = new Set(to);
    return Object.values(this.invitations()).filter((i) => want.has(i.to)).sort(byCreated).map((i) => this.clone(i));
  }
  async settleInvitation(id: string, status: 'accepted' | 'declined' | 'withdrawn', at: string): Promise<boolean> {
    const m = this.invitations();
    const inv = INVITATION_ID_RE.test(id) ? m[id] : undefined;
    if (!inv || inv.status !== 'pending') return false;
    inv.status = status;
    inv.respondedAt = at;
    this.write(this.invitationsPath, m);
    return true;
  }
  async updatePendingInvitation(id: string, fields: { expiresAt?: string; emailedAt?: string }): Promise<boolean> {
    const m = this.invitations();
    const inv = INVITATION_ID_RE.test(id) ? m[id] : undefined;
    if (!inv || inv.status !== 'pending') return false;
    if (fields.expiresAt !== undefined) inv.expiresAt = fields.expiresAt;
    if (fields.emailedAt !== undefined) inv.emailedAt = fields.emailedAt;
    this.write(this.invitationsPath, m);
    return true;
  }
  async deleteInvitation(id: string): Promise<void> {
    const m = this.invitations();
    if (!INVITATION_ID_RE.test(id) || !m[id]) return;
    delete m[id];
    this.write(this.invitationsPath, m);
  }
  async deleteProjectInvitations(projectId: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    const m = this.invitations();
    let changed = false;
    for (const [k, v] of Object.entries(m)) if (v.projectId === projectId) { delete m[k]; changed = true; }
    if (changed) this.write(this.invitationsPath, m);
  }

  // ---- sign-in links (keyed by subject) ----
  private signInLinks() { return this.read<Record<string, SignInLink>>(this.signInLinksPath, {}); }
  async createSignInLink(l: SignInLink) {
    const m = this.signInLinks();
    if (m[l.subject] || Object.values(m).some((x) => x.userId === l.userId && x.provider === l.provider)) return false;
    m[l.subject] = this.clone(l);
    this.write(this.signInLinksPath, m);
    return true;
  }
  async findSignInLink(subject: string) { return this.clone(this.signInLinks()[subject] ?? null); }
  async listSignInLinks(userId: string) {
    return Object.values(this.signInLinks()).filter((l) => l.userId === userId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.provider.localeCompare(b.provider)).map((l) => this.clone(l));
  }
  async deleteSignInLink(userId: string, provider: string) {
    const m = this.signInLinks();
    const hit = Object.values(m).find((l) => l.userId === userId && l.provider === provider);
    if (!hit) return false;
    delete m[hit.subject];
    this.write(this.signInLinksPath, m);
    return true;
  }

  // ---- connections ----
  private connections() { return this.read<Record<string, Record<string, Record<string, unknown>>>>(this.connectionsPath, {}); }
  async getConnection(userId: string, provider: string) { return this.clone(this.connections()[userId]?.[provider] || null); }
  async setConnection(userId: string, provider: string, data: Record<string, unknown>) {
    const c = this.connections();
    (c[userId] ||= {})[provider] = this.clone(data);
    this.write(this.connectionsPath, c);
  }
  async deleteConnection(userId: string, provider: string) {
    const c = this.connections();
    if (c[userId]?.[provider]) { delete c[userId][provider]; this.write(this.connectionsPath, c); }
  }
  async listConnections() {
    return Object.entries(this.connections()).flatMap(([userId, rows]) => Object.entries(rows).map(([provider, data]) => ({ userId, provider, data: this.clone(data) })));
  }
  // The files and their .bak are rewritten before the store opens them (vault.ts, resealJsonFiles).
  async dropFreed() { /* nothing is left in a file that was replaced */ }

  // ---- usage ----
  // Keyed per (user, month) like PgStore, so a new month doesn't wipe the prior
  // month's total and past-month reads don't return 0.
  private usage() { return this.read<Record<string, Record<string, number>>>(this.usagePath, {}); }
  // Migrate the pre-2026-07 shape {userId:{month,seconds}} to {userId:{[month]:seconds}}
  // on read, so upgrading a JSON-backed self-host doesn't silently reset quotas.
  private userMonths(rec: Record<string, number> | undefined): Record<string, number> {
    if (rec && typeof (rec as any).month === 'string' && typeof (rec as any).seconds === 'number') {
      return { [(rec as any).month]: (rec as any).seconds };
    }
    return rec || {};
  }
  async getUsageSeconds(userId: string, month: string) { return this.userMonths(this.usage()[userId])[month] ?? 0; }
  async addUsageSeconds(userId: string, month: string, seconds: number) {
    const u = this.usage();
    u[userId] = this.userMonths(u[userId]);
    u[userId][month] = (u[userId][month] || 0) + seconds;
    this.write(this.usagePath, u);
  }
  async totalUsageSeconds(month: string) {
    let total = 0;
    for (const rec of Object.values(this.usage())) total += this.userMonths(rec)[month] ?? 0;
    return total;
  }
}
