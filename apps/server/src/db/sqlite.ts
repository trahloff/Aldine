import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { DatabaseSync, SQLInputValue, StatementSync } from 'node:sqlite';
import { PROJECT_ID_RE } from '../util.js';
import { LINK_UNSUPPORTED, fsyncDir } from '../durable.js';
import { DamagedStoreFileError, JsonStore, type StoreDump } from './json.js';
import { PRE_RENEWAL_SESSION_MS } from './types.js';
import { isStoredDigest, lookupKeys, storedSecret } from './secrets.js';
import type { DataStore, User, UserEmail, ConfirmEmailResult, EmailPending, TourRecord, TokenRecord, ProjectMeta, ProjectVisit, ProjectOpen, ProjectActivity, LastEdit, CompileMark, Comment, OAuthClient, RefreshTokenRecord, Invitation, SignInLink } from './types.js';

const INVITATION_ID_RE = /^[0-9a-f]{32}$/;

/** The tables of schema 1 (1.7), which every file starts from. */
const SCHEMA = `
  CREATE TABLE users (
    id text PRIMARY KEY, email text UNIQUE, name text NOT NULL, salt text NOT NULL, hash text NOT NULL,
    created_at text NOT NULL, provider text, subject text UNIQUE, last_seen_at text,
    email_pending text, disabled_at text
  );
  CREATE TABLE sessions (sid text PRIMARY KEY, user_id text NOT NULL, exp integer NOT NULL);
  CREATE INDEX sessions_user_idx ON sessions(user_id);
  CREATE TABLE resets (token text PRIMARY KEY, user_id text NOT NULL, exp integer NOT NULL);
  CREATE TABLE tokens (
    id text PRIMARY KEY, user_id text NOT NULL, name text NOT NULL, hash text UNIQUE NOT NULL,
    project_ids text, created_at text NOT NULL, last_used_at text, expires_at text, revoked_at text,
    client_name text, family text
  );
  CREATE INDEX tokens_user_idx ON tokens(user_id);
  CREATE INDEX tokens_family_idx ON tokens(family);
  CREATE TABLE oauth_clients (
    id text PRIMARY KEY, name text NOT NULL, redirect_uris text NOT NULL,
    created_at text NOT NULL, last_used_at text NOT NULL
  );
  CREATE TABLE refresh_tokens (
    id text PRIMARY KEY, hash text UNIQUE NOT NULL, token_id text NOT NULL, user_id text NOT NULL,
    client_id text NOT NULL, family text NOT NULL, project_ids text, client_name text NOT NULL,
    expires_at text NOT NULL, used_at text, revoked_at text
  );
  CREATE INDEX refresh_tokens_family_idx ON refresh_tokens(family);
  CREATE INDEX refresh_tokens_user_idx ON refresh_tokens(user_id);
  CREATE TABLE project_meta (id text PRIMARY KEY, created_at text NOT NULL, data text NOT NULL);
  CREATE TABLE comments (project_id text PRIMARY KEY, data text NOT NULL);
  CREATE TABLE usage (
    user_id text NOT NULL, month text NOT NULL, seconds real NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, month)
  );
  CREATE TABLE connections (
    user_id text NOT NULL, provider text NOT NULL, data text NOT NULL,
    PRIMARY KEY (user_id, provider)
  );
  CREATE TABLE project_visits (
    user_id text NOT NULL, project_id text NOT NULL, branch text NOT NULL,
    head text NOT NULL, seen_at text NOT NULL, prompted_head text,
    PRIMARY KEY (user_id, project_id, branch)
  );
  CREATE INDEX project_visits_project_idx ON project_visits(project_id);
  CREATE TABLE project_opens (
    user_id text NOT NULL, project_id text NOT NULL, opened_at text, branch text,
    hidden integer NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, project_id)
  );
  CREATE INDEX project_opens_project_idx ON project_opens(project_id);
  CREATE TABLE project_activity (project_id text PRIMARY KEY, last_edit text, compile text NOT NULL DEFAULT '{}');
  CREATE TABLE invitations (
    id text PRIMARY KEY, project_id text NOT NULL, recipient text NOT NULL,
    invited_by text NOT NULL, created_at text NOT NULL, expires_at text NOT NULL,
    status text NOT NULL, responded_at text, emailed_at text
  );
  CREATE INDEX invitations_project_idx ON invitations(project_id);
  CREATE INDEX invitations_recipient_idx ON invitations(recipient);
  -- json_copied_at: when the JSON datastore beside the file was copied in.
  CREATE TABLE aldine_meta (key text PRIMARY KEY, value text NOT NULL);
`;

/** MIGRATIONS[i] takes a file from schema i + 1 to i + 2. One that shipped
 *  is never edited: a change is a new entry. */
const MIGRATIONS = [
  // 1.9: the sign-in each session began with, for the cap on renewals.
  `ALTER TABLE sessions ADD COLUMN created_at integer;
   UPDATE sessions SET created_at = exp - ${PRE_RENEWAL_SESSION_MS};`,
  // Single sign-on identities connected to password accounts (Sign-in methods).
  `CREATE TABLE sign_in_links (
    subject text PRIMARY KEY, user_id text NOT NULL, provider text NOT NULL, created_at text NOT NULL,
    UNIQUE (user_id, provider)
  );`,
  // 1.11: the account's own author email for commits (Account settings).
  `ALTER TABLE users ADD COLUMN commit_email text;`,
  // The ID token of an OpenID Connect sign-in, for RP-initiated logout.
  `ALTER TABLE sessions ADD COLUMN id_token text;`,
  // 1.18: what a sign-up that waits for approval wrote for the administrators.
  `ALTER TABLE users ADD COLUMN signup_note text;`,
  // 1.20: 'off' when the account wants no mention and assignment emails.
  `ALTER TABLE users ADD COLUMN comment_mail text;`,
  // The onboarding tour's seen-state (TourRecord as JSON).
  `ALTER TABLE users ADD COLUMN tour text;`,
  // Each person's own tags on the projects of their list (a JSON array).
  `ALTER TABLE project_opens ADD COLUMN tags text;`,
  // Further addresses of an account (UserEmail). A confirmed one (pending
  // NULL) is no other account's: the partial index keeps it from another
  // confirmed further address, the triggers from another account's address.
  `CREATE TABLE user_emails (
    user_id text NOT NULL, email text NOT NULL, added_at text NOT NULL, pending text,
    PRIMARY KEY (user_id, email)
  );
  CREATE UNIQUE INDEX user_emails_confirmed_idx ON user_emails(email) WHERE pending IS NULL;
  CREATE INDEX user_emails_email_idx ON user_emails(email);
  CREATE TRIGGER user_emails_taken_insert BEFORE INSERT ON user_emails
    WHEN NEW.pending IS NULL AND EXISTS (SELECT 1 FROM users WHERE email = NEW.email AND id <> NEW.user_id)
    BEGIN SELECT RAISE(ABORT, 'aldine: address taken'); END;
  CREATE TRIGGER user_emails_taken_update BEFORE UPDATE ON user_emails
    WHEN NEW.pending IS NULL AND EXISTS (SELECT 1 FROM users WHERE email = NEW.email AND id <> NEW.user_id)
    BEGIN SELECT RAISE(ABORT, 'aldine: address taken'); END;
  CREATE TRIGGER users_email_taken_insert BEFORE INSERT ON users
    WHEN NEW.email IS NOT NULL AND EXISTS (SELECT 1 FROM user_emails WHERE email = NEW.email AND pending IS NULL AND user_id <> NEW.id)
    BEGIN SELECT RAISE(ABORT, 'aldine: address taken'); END;
  CREATE TRIGGER users_email_taken_update BEFORE UPDATE OF email ON users
    WHEN NEW.email IS NOT NULL AND EXISTS (SELECT 1 FROM user_emails WHERE email = NEW.email AND pending IS NULL AND user_id <> NEW.id)
    BEGIN SELECT RAISE(ABORT, 'aldine: address taken'); END;`,
  // When a directory (LDAP, SAML) last named the person an administrator.
  `ALTER TABLE users ADD COLUMN group_admin text;`,
];

/** What `PRAGMA user_version` holds once every migration ran. A file with
 *  a higher number was written by a newer Aldine. */
const SCHEMA_VERSION = 1 + MIGRATIONS.length;

type Row = Record<string, any>;
type Sqlite = typeof import('node:sqlite');

/** node:sqlite, without the ExperimentalWarning Node 22 prints for it at
 *  every start: the module is pinned with the image's Node, and the
 *  conformance suite runs against it. Other warnings pass. */
export async function loadSqlite(): Promise<Sqlite> {
  const emit = process.emitWarning;
  process.emitWarning = function (warning: string | Error, ...rest: unknown[]) {
    const text = typeof warning === 'string' ? warning : warning?.message;
    if (String(text).startsWith('SQLite is an experimental feature')) return;
    return (emit as (...args: unknown[]) => void).call(process, warning, ...rest);
  } as typeof process.emitWarning;
  try {
    return await import('node:sqlite');
  } catch (err) {
    throw new Error(`The SQLite datastore needs Node 22.13 or newer, this is ${process.version} (${(err as Error).message}). Upgrade Node, or set ALDINE_DATASTORE=json.`, { cause: err });
  } finally {
    process.emitWarning = emit;
  }
}

/** An empty file only the server can read. SQLite gives aldine.db-wal and
 *  aldine.db-shm the mode of the database file, so they stay private too. */
function createPrivate(file: string): void {
  try {
    fs.closeSync(fs.openSync(file, 'wx', 0o600));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
  }
}

const json = (v: unknown) => JSON.stringify(v);
const parse = <T>(v: unknown): T => JSON.parse(String(v)) as T;

/**
 * SQLite DataStore: the default for a single node. One file in META_DIR,
 * `aldine.db`, written in transactions that SQLite makes durable, so a crash
 * or a volume going read-only keeps every write that returned. Typed columns
 * mirror PgStore's tables; project metadata, comments and other nested
 * values are JSON text.
 *
 * When the file does not exist yet and a JSON datastore sits beside it, its
 * records are copied in first, in one transaction, and the JSON files are
 * left as they were.
 *
 * Statements run synchronously, so a read-modify-write within one method
 * cannot interleave with another call in this process; one that spans
 * statements runs in BEGIN IMMEDIATE, which another process sharing the
 * file (the MCP stdio server) waits for.
 */
export class SqliteStore implements DataStore {
  private db!: DatabaseSync;
  private statements = new Map<string, StatementSync>();
  private depth = 0;

  /** `jsonRoot`: the META_DIR whose JSON datastore is copied in when `file` does not exist yet. */
  constructor(readonly file: string, private jsonRoot?: string) {}

  async init(): Promise<void> {
    const sqlite = await loadSqlite();
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const size = fs.statSync(this.file, { throwIfNoEntry: false })?.size;
    if (!size) {
      // SQLite applies a log it finds beside a new file to it: one left from
      // an earlier aldine.db would be written into this one.
      for (const f of [`${this.file}-wal`, `${this.file}-shm`]) fs.rmSync(f, { force: true });
    }
    if (!size && this.jsonRoot && JsonStore.lastWrite(this.jsonRoot) !== null) {
      // An empty file is a new database to SQLite: copying must not be skipped for one.
      if (size === 0) fs.rmSync(this.file, { force: true });
      await this.copyJson(sqlite, this.jsonRoot);
    } else if (size === undefined) {
      createPrivate(this.file);
    }
    this.db = open(sqlite, this.file);
    if (this.jsonRoot) this.warnIfJsonChanged(this.jsonRoot);
  }

  async close(): Promise<void> {
    this.statements.clear();
    try { this.db?.close(); } catch { /* closed already */ }
  }

  async check(): Promise<void> {
    this.get(`SELECT 1 FROM users LIMIT 1`);
  }

  /** Fill a new file from the JSON datastore in `root` and put it in place.
   *  A damaged JSON file without a usable .bak stops it before anything is
   *  written, naming the file. */
  private async copyJson(sqlite: Sqlite, root: string): Promise<void> {
    const failed = (err: unknown) => new Error(`Copying the JSON datastore in ${root} into ${this.file} failed: ${String((err as Error).message).replace(/\.?$/, '.')} Nothing was changed, the JSON files are as they were. To keep running on them meanwhile, set ALDINE_DATASTORE=json.`, { cause: err });
    let dump: StoreDump;
    try {
      const from = new JsonStore(root);
      await from.init();
      dump = from.dump();
    } catch (err) {
      throw failed(err);
    }
    const tmp = `${this.file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    createPrivate(tmp);
    try {
      const into = new SqliteStore(tmp);
      into.db = open(sqlite, tmp);
      try {
        await into.load(dump);
        // Only the main file is linked into place: every page must be in it.
        const cp = into.get('PRAGMA wal_checkpoint(TRUNCATE)');
        if (!cp || Number(cp.busy) !== 0 || Number(cp.log) !== Number(cp.checkpointed)) throw new Error('the copy could not be written into the database file in full');
      } finally {
        await into.close();
      }
      if (fs.statSync(`${tmp}-wal`, { throwIfNoEntry: false })?.size) throw new Error('the copy could not be written into the database file in full');
      const fd = fs.openSync(tmp, 'r+');
      try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      // link() refuses an existing name: a second process that copied at the
      // same time keeps the first one's file.
      try {
        fs.linkSync(tmp, this.file);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code ?? '';
        if (code === 'EEXIST') return;
        if (!LINK_UNSUPPORTED.has(code)) throw err;
        if (!fs.existsSync(this.file)) fs.renameSync(tmp, this.file);
      }
      fsyncDir(path.dirname(this.file));
    } catch (err) {
      throw failed(err);
    } finally {
      for (const f of [tmp, `${tmp}-wal`, `${tmp}-shm`, `${tmp}-journal`]) fs.rmSync(f, { force: true });
    }
    console.log(`[aldine] datastore: copied ${dump.users.length} account(s) and ${dump.meta.length} project(s) from the JSON files in ${root} into ${this.file}. The JSON files are left as they were and are no longer written.`);
  }

  /** Every record of `d`, through the same methods as live writes, in one transaction. */
  private async load(d: StoreDump): Promise<void> {
    this.db.exec('BEGIN IMMEDIATE');
    this.depth++;
    // The file a record came from, for an error a hand-edited one can cause (a duplicate address, a bad id).
    const copy = async <T>(from: (item: T) => string, items: T[], write: (item: T) => Promise<unknown>) => {
      for (const item of items) {
        try { await write(item); } catch (err) { throw new Error(`${from(item)}: ${(err as Error).message}`, { cause: err }); }
      }
    };
    try {
      await copy(() => 'users.json', d.users, (u) => this.createUser(u));
      await copy(() => 'sessions.json', d.sessions, async (s) => this.insertSession(s.sid, s.userId, s.exp, s.createdAt, s.idToken));
      await copy(() => 'resets.json', d.resets, async (r) => this.insertReset(r.token, r.userId, r.exp));
      await copy(() => 'tokens.json', d.tokens, (t) => this.createToken(t));
      await copy(() => 'oauth_clients.json', d.oauthClients, (c) => this.createOAuthClient(c));
      await copy(() => 'refresh_tokens.json', d.refreshTokens, (r) => this.createRefresh(r));
      await copy((m) => `meta/${m.id}.json`, d.meta, (m) => this.writeMeta(m));
      await copy((c) => `comments/${c.projectId}.json`, d.comments, (c) => this.saveComments(c.projectId, c.list));
      await copy(() => 'usage.json', d.usage, (u) => this.addUsageSeconds(u.userId, u.month, u.seconds));
      await copy(() => 'connections.json', d.connections, (c) => this.setConnection(c.userId, c.provider, c.data));
      await copy(() => 'visits.json', d.visits, (v) => this.setProjectVisit(v));
      await copy(() => 'opens.json', d.opens, async (o) => {
        await this.setProjectOpen(o);
        if (o.tags?.length) await this.setProjectTags(o.userId, o.projectId, o.tags);
      });
      await copy(() => 'activity.json', d.activity, async (a) => {
        if (a.lastEdit) await this.setLastEdit(a.projectId, a.lastEdit);
        for (const [branch, mark] of Object.entries(a.compile)) await this.setCompileMark(a.projectId, branch, mark);
      });
      await copy(() => 'invitations.json', d.invitations, (i) => this.setInvitation(i));
      await copy(() => 'sign_in_links.json', d.signInLinks, async (l) => {
        if (!(await this.createSignInLink(l))) throw new Error(`a second link for ${l.subject}`);
      });
      const count = (table: string) => Number(this.get(`SELECT count(*) AS n FROM ${table}`)!.n);
      if (count('users') !== d.users.length) throw new Error(`${d.users.length} accounts read, ${count('users')} written`);
      if (count('project_meta') !== d.meta.length) throw new Error(`${d.meta.length} projects read, ${count('project_meta')} written`);
      this.run(`INSERT INTO aldine_meta(key,value) VALUES('json_copied_at',?1)`, new Date().toISOString());
      this.db.exec('COMMIT');
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch { /* SQLite rolled back already */ }
      throw err;
    } finally {
      this.depth--;
    }
  }

  /** Switching to ALDINE_DATASTORE=json and back again leaves this file without the JSON-side changes. */
  private warnIfJsonChanged(root: string): void {
    const copied = this.get(`SELECT value FROM aldine_meta WHERE key='json_copied_at'`)?.value;
    const last = JsonStore.lastWrite(root);
    if (!copied || last === null || last <= Date.parse(copied) + 1000) return;
    console.warn(`[aldine] datastore: the JSON files in ${root} changed after they were copied into ${this.file} on ${copied}, so those changes are not here. To copy them over instead, stop Aldine, move ${path.basename(this.file)} aside (with ${path.basename(this.file)}-wal and -shm, if they are there) and start it again.`);
  }

  // ---- statements ----
  private stmt(sql: string): StatementSync {
    let s = this.statements.get(sql);
    if (!s) { s = this.db.prepare(sql); this.statements.set(sql, s); }
    return s;
  }
  private all(sql: string, ...params: SQLInputValue[]): Row[] { return this.stmt(sql).all(...params) as Row[]; }
  private get(sql: string, ...params: SQLInputValue[]): Row | undefined { return this.stmt(sql).get(...params) as Row | undefined; }
  private run(sql: string, ...params: SQLInputValue[]): number { return Number(this.stmt(sql).run(...params).changes); }
  /** One write transaction; a call inside another joins it. */
  private tx<T>(fn: () => T): T {
    if (this.depth > 0) return fn();
    this.db.exec('BEGIN IMMEDIATE');
    this.depth++;
    try {
      const v = fn();
      this.db.exec('COMMIT');
      return v;
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch { /* SQLite rolled back already */ }
      throw err;
    } finally {
      this.depth--;
    }
  }

  // ---- users ----
  private rowToUser(r: Row): User {
    const emails = this.all(`SELECT email, added_at, pending FROM user_emails WHERE user_id=?1 ORDER BY added_at, email`, r.id).map((e) => this.rowToEmail(e));
    return { ...this.rowToUserOnly(r), ...(emails.length ? { emails } : {}) };
  }
  private rowToEmail(e: Row): UserEmail {
    return { email: e.email, addedAt: e.added_at, ...(e.pending ? { pending: parse<EmailPending>(e.pending) } : {}) };
  }
  private rowToUserOnly(r: Row): User {
    return { id: r.id, email: r.email, name: r.name, salt: r.salt, hash: r.hash, createdAt: r.created_at, provider: r.provider ?? undefined, subject: r.subject ?? undefined, lastSeenAt: r.last_seen_at ?? undefined, ...(r.email_pending ? { emailPending: parse<EmailPending>(r.email_pending) } : {}), ...(r.disabled_at ? { disabledAt: r.disabled_at } : {}), ...(r.commit_email ? { commitEmail: r.commit_email } : {}), ...(r.signup_note ? { signupNote: r.signup_note } : {}), ...(r.comment_mail === 'off' ? { commentMail: 'off' as const } : {}), ...(r.tour ? { tour: parse<TourRecord>(r.tour) } : {}), ...(r.group_admin ? { groupAdmin: r.group_admin } : {}) };
  }
  async createUser(u: User) {
    try {
      this.tx(() => {
        this.run(
          `INSERT INTO users(id,email,name,salt,hash,created_at,provider,subject,last_seen_at,email_pending,disabled_at,commit_email,signup_note,comment_mail,tour,group_admin) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)`,
          u.id, u.email ?? null, u.name, u.salt, u.hash, u.createdAt, u.provider ?? null, u.subject ?? null, u.lastSeenAt ?? null, u.emailPending ? json(u.emailPending) : null, u.disabledAt ?? null, u.commitEmail ?? null, u.signupNote ?? null, u.commentMail ?? null, u.tour ? json(u.tour) : null, u.groupAdmin ?? null,
        );
        for (const e of u.emails ?? []) {
          this.run(`INSERT INTO user_emails(user_id,email,added_at,pending) VALUES(?1,?2,?3,?4)`, u.id, e.email, e.addedAt, e.pending ? json(e.pending) : null);
        }
      });
    } catch (err) {
      // The other backends' messages, so register() shows one error whatever the datastore.
      const msg = String((err as Error)?.message);
      if (msg.includes('UNIQUE constraint failed: users.subject')) throw new Error('An account for that identity already exists');
      if (msg.includes('UNIQUE constraint failed: users.email') || msg.includes('aldine: address taken') || msg.includes('UNIQUE constraint failed: user_emails')) throw new Error('An account with that email already exists');
      throw err;
    }
  }
  async updateUser(id: string, change: (user: User) => User | null) {
    try {
      return this.tx(() => {
        const r = this.get(`SELECT * FROM users WHERE id=?1`, id);
        if (!r) return null;
        const u = change(this.rowToUser(r));
        if (u) this.writeUser({ ...u, id });
        return this.rowToUser(this.get(`SELECT * FROM users WHERE id=?1`, id)!);
      });
    } catch (err) {
      const msg = String((err as Error)?.message);
      if (msg.includes('UNIQUE constraint failed: users.email') || msg.includes('aldine: address taken')) throw new Error('An account with that email already exists');
      throw err;
    }
  }
  private writeUser(u: User) {
    this.run(
      `UPDATE users SET email=?2,name=?3,salt=?4,hash=?5,created_at=?6,provider=?7,subject=?8,last_seen_at=?9,email_pending=?10,commit_email=?11,signup_note=?12,comment_mail=?13,tour=?14,group_admin=?15 WHERE id=?1`,
      u.id, u.email ?? null, u.name, u.salt, u.hash, u.createdAt, u.provider ?? null, u.subject ?? null, u.lastSeenAt ?? null, u.emailPending ? json(u.emailPending) : null, u.commitEmail ?? null, u.signupNote ?? null, u.commentMail ?? null, u.tour ? json(u.tour) : null, u.groupAdmin ?? null,
    );
  }
  async listUsers() {
    const emails = new Map<string, UserEmail[]>();
    for (const e of this.all(`SELECT user_id, email, added_at, pending FROM user_emails ORDER BY added_at, email`)) {
      const list = emails.get(e.user_id) ?? [];
      list.push(this.rowToEmail(e));
      emails.set(e.user_id, list);
    }
    return this.all(`SELECT * FROM users ORDER BY created_at, id`).map((r) => {
      const list = emails.get(r.id);
      return { ...this.rowToUserOnly(r), ...(list ? { emails: list } : {}) };
    });
  }
  async touchUser(id: string, lastSeenAt: string) { this.run(`UPDATE users SET last_seen_at=?2 WHERE id=?1`, id, lastSeenAt); }
  async setDisabled(id: string, disabledAt: string | null) { this.run(`UPDATE users SET disabled_at=?2 WHERE id=?1`, id, disabledAt); }
  async deleteUser(id: string) {
    this.tx(() => {
      for (const table of ['user_emails', 'sessions', 'resets', 'tokens', 'refresh_tokens', 'connections', 'project_opens', 'project_visits', 'sign_in_links']) {
        this.run(`DELETE FROM ${table} WHERE user_id=?1`, id);
      }
      this.run(`DELETE FROM users WHERE id=?1`, id);
    });
  }
  async setEmailPending(id: string, pending: EmailPending | null) {
    this.run(`UPDATE users SET email_pending=?2 WHERE id=?1`, id, pending ? json(pending) : null);
  }
  async addUserEmail(userId: string, email: string, pending: EmailPending, addedAt: string) {
    return this.tx(() => {
      const u = this.get(`SELECT email FROM users WHERE id=?1`, userId);
      if (!u || u.email === email || this.get(`SELECT 1 FROM user_emails WHERE user_id=?1 AND email=?2`, userId, email)) return false;
      this.run(`INSERT INTO user_emails(user_id,email,added_at,pending) VALUES(?1,?2,?3,?4)`, userId, email, addedAt, json(pending));
      return true;
    });
  }
  async setUserEmailPending(userId: string, email: string, pending: EmailPending) {
    return this.run(`UPDATE user_emails SET pending=?3 WHERE user_id=?1 AND email=?2 AND pending IS NOT NULL`, userId, email, json(pending)) > 0;
  }
  async confirmUserEmail(userId: string, email: string): Promise<ConfirmEmailResult> {
    try {
      return this.run(`UPDATE user_emails SET pending=NULL WHERE user_id=?1 AND email=?2`, userId, email) > 0 ? 'ok' : 'missing';
    } catch (err) {
      const msg = String((err as Error)?.message);
      if (msg.includes('aldine: address taken') || msg.includes('UNIQUE constraint failed: user_emails')) return 'taken';
      throw err;
    }
  }
  async removeUserEmail(userId: string, email: string) {
    return this.run(`DELETE FROM user_emails WHERE user_id=?1 AND email=?2`, userId, email) > 0;
  }
  async makePrimaryEmail(userId: string, email: string) {
    return this.tx(() => {
      const u = this.get(`SELECT email, email_pending FROM users WHERE id=?1`, userId);
      const e = this.get(`SELECT 1 FROM user_emails WHERE user_id=?1 AND email=?2 AND pending IS NULL`, userId, email);
      if (!u?.email || u.email_pending || !e) return false;
      this.run(`DELETE FROM user_emails WHERE user_id=?1 AND email=?2`, userId, email);
      this.run(`UPDATE users SET email=?2 WHERE id=?1`, userId, email);
      this.run(`INSERT INTO user_emails(user_id,email,added_at,pending) VALUES(?1,?2,?3,NULL)`, userId, u.email, new Date().toISOString());
      return true;
    });
  }
  async findUserByExtraEmail(email: string) {
    const r = this.get(`SELECT u.* FROM users u JOIN user_emails e ON e.user_id = u.id WHERE e.email=?1 AND e.pending IS NULL`, email);
    return r ? this.rowToUser(r) : null;
  }
  async getUser(id: string) { const r = this.get(`SELECT * FROM users WHERE id=?1`, id); return r ? this.rowToUser(r) : null; }
  async findUserByEmail(email: string) { const r = this.get(`SELECT * FROM users WHERE email=?1`, email); return r ? this.rowToUser(r) : null; }
  async findUserBySubject(subject: string) { const r = this.get(`SELECT * FROM users WHERE subject=?1`, subject); return r ? this.rowToUser(r) : null; }

  // ---- sessions (keys are digests: secrets.ts) ----
  async createSession(sid: string, userId: string, exp: number, createdAt: number, idToken?: string) {
    this.insertSession(storedSecret(sid), userId, exp, createdAt, idToken);
  }
  /** A session row under `key` as given: a copied store's keys are stored already. */
  private insertSession(key: string, userId: string, exp: number, createdAt: number, idToken?: string) {
    this.tx(() => {
      this.run(`DELETE FROM sessions WHERE exp < ?1`, Date.now());
      this.run(`INSERT INTO sessions(sid,user_id,exp,created_at,id_token) VALUES(?1,?2,?3,?4,?5)`, key, userId, exp, createdAt, idToken ?? null);
    });
  }
  async getSession(sid: string) {
    for (const key of lookupKeys(sid)) {
      const r = this.get(`SELECT user_id, exp, created_at, id_token FROM sessions WHERE sid=?1`, key);
      if (r) return { userId: r.user_id as string, exp: Number(r.exp), createdAt: Number(r.created_at), ...(r.id_token ? { idToken: r.id_token as string } : {}) };
    }
    return null;
  }
  async renewSession(sid: string, exp: number) {
    return lookupKeys(sid).some((key) => this.run(`UPDATE sessions SET exp=?2 WHERE sid=?1 AND exp < ?2`, key, exp) > 0);
  }
  async deleteSession(sid: string) { for (const key of lookupKeys(sid)) this.run(`DELETE FROM sessions WHERE sid=?1`, key); }
  async deleteSessionsForUser(userId: string) { this.run(`DELETE FROM sessions WHERE user_id=?1`, userId); }

  // ---- resets (keys are digests, like sessions) ----
  async createReset(token: string, userId: string, exp: number) { this.insertReset(storedSecret(token), userId, exp); }
  private insertReset(key: string, userId: string, exp: number) {
    this.tx(() => {
      this.run(`DELETE FROM resets WHERE exp < ?1`, Date.now());
      this.run(`INSERT INTO resets(token,user_id,exp) VALUES(?1,?2,?3)`, key, userId, exp);
    });
  }
  async getReset(token: string) {
    for (const key of lookupKeys(token)) {
      const r = this.get(`SELECT user_id, exp FROM resets WHERE token=?1`, key);
      if (r) return { userId: r.user_id as string, exp: Number(r.exp) };
    }
    return null;
  }
  async deleteReset(token: string) { return lookupKeys(token).filter((key) => this.run(`DELETE FROM resets WHERE token=?1`, key) > 0).length > 0; }
  async deleteResetsForUser(userId: string) { this.run(`DELETE FROM resets WHERE user_id=?1`, userId); }

  async sealLegacySecrets(): Promise<number> {
    let sealed = 0;
    this.tx(() => {
      for (const [table, col] of [['sessions', 'sid'], ['resets', 'token']] as const) {
        for (const r of this.all(`SELECT ${col} AS k FROM ${table}`)) {
          const key = String(r.k);
          if (isStoredDigest(key)) continue;
          this.run(`UPDATE ${table} SET ${col}=?2 WHERE ${col}=?1`, key, storedSecret(key));
          sealed++;
        }
      }
    });
    return sealed;
  }

  // ---- personal access tokens ----
  private rowToToken(r: Row): TokenRecord {
    return {
      id: r.id, userId: r.user_id, name: r.name, hash: r.hash,
      projectIds: r.project_ids == null ? null : parse<string[]>(r.project_ids), createdAt: r.created_at,
      lastUsedAt: r.last_used_at ?? null, expiresAt: r.expires_at ?? null, revokedAt: r.revoked_at ?? null,
      clientName: r.client_name ?? null, family: r.family ?? null,
    };
  }
  async createToken(t: TokenRecord) {
    this.tx(() => {
      // Every refresh rotation leaves a revoked record behind; prune the
      // OAuth-minted ones a week after they were revoked. Expired-but-unrevoked
      // ones stay: their refresh token may be live and the record is the
      // user's only revoke handle in Account settings.
      this.run(`DELETE FROM tokens WHERE family IS NOT NULL AND revoked_at IS NOT NULL AND revoked_at < ?1`, new Date(Date.now() - 7 * 864e5).toISOString());
      this.run(
        `INSERT INTO tokens(id,user_id,name,hash,project_ids,created_at,last_used_at,expires_at,revoked_at,client_name,family) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)`,
        t.id, t.userId, t.name, t.hash, t.projectIds ? json(t.projectIds) : null, t.createdAt, t.lastUsedAt ?? null, t.expiresAt ?? null, t.revokedAt ?? null, t.clientName ?? null, t.family ?? null,
      );
    });
  }
  async getToken(id: string) { const r = this.get(`SELECT * FROM tokens WHERE id=?1`, id); return r ? this.rowToToken(r) : null; }
  async getTokenByHash(hash: string) { const r = this.get(`SELECT * FROM tokens WHERE hash=?1`, hash); return r ? this.rowToToken(r) : null; }
  async listTokensForUser(userId: string) {
    return this.all(`SELECT * FROM tokens WHERE user_id=?1 ORDER BY created_at DESC`, userId).map((r) => this.rowToToken(r));
  }
  async updateToken(t: TokenRecord) {
    this.run(
      `UPDATE tokens SET user_id=?2,name=?3,hash=?4,project_ids=?5,created_at=?6,last_used_at=?7,expires_at=?8,revoked_at=?9,client_name=?10,family=?11 WHERE id=?1`,
      t.id, t.userId, t.name, t.hash, t.projectIds ? json(t.projectIds) : null, t.createdAt, t.lastUsedAt ?? null, t.expiresAt ?? null, t.revokedAt ?? null, t.clientName ?? null, t.family ?? null,
    );
  }
  async touchToken(id: string, lastUsedAt: string) { this.run(`UPDATE tokens SET last_used_at=?2 WHERE id=?1`, id, lastUsedAt); }
  async revokeTokensInFamily(family: string, revokedAt: string) {
    this.run(`UPDATE tokens SET revoked_at=?2 WHERE family=?1 AND revoked_at IS NULL`, family, revokedAt);
  }

  // ---- OAuth clients ----
  private rowToClient(r: Row): OAuthClient {
    return { id: r.id, name: r.name, redirectUris: parse<string[]>(r.redirect_uris), createdAt: r.created_at, lastUsedAt: r.last_used_at };
  }
  async createOAuthClient(c: OAuthClient) {
    this.run(`INSERT INTO oauth_clients(id,name,redirect_uris,created_at,last_used_at) VALUES(?1,?2,?3,?4,?5)`, c.id, c.name, json(c.redirectUris), c.createdAt, c.lastUsedAt);
  }
  async getOAuthClient(id: string) { const r = this.get(`SELECT * FROM oauth_clients WHERE id=?1`, id); return r ? this.rowToClient(r) : null; }
  async touchOAuthClient(id: string, lastUsedAt: string) { this.run(`UPDATE oauth_clients SET last_used_at=?2 WHERE id=?1`, id, lastUsedAt); }
  async countOAuthClients() { return Number(this.get(`SELECT count(*) AS n FROM oauth_clients`)?.n ?? 0); }
  async evictOldestOAuthClients(n: number) {
    if (n <= 0) return 0;
    return this.run(`DELETE FROM oauth_clients WHERE id IN (SELECT id FROM oauth_clients ORDER BY last_used_at ASC, id ASC LIMIT ?1)`, n);
  }
  async listOAuthClients() { return this.all(`SELECT * FROM oauth_clients ORDER BY last_used_at DESC, id ASC`).map((r) => this.rowToClient(r)); }
  async deleteOAuthClient(id: string) { return this.run(`DELETE FROM oauth_clients WHERE id=?1`, id) === 1; }

  // ---- OAuth refresh tokens ----
  private rowToRefresh(r: Row): RefreshTokenRecord {
    return {
      id: r.id, hash: r.hash, tokenId: r.token_id, userId: r.user_id, clientId: r.client_id, family: r.family,
      projectIds: r.project_ids == null ? null : parse<string[]>(r.project_ids), clientName: r.client_name, expiresAt: r.expires_at,
      usedAt: r.used_at ?? null, revokedAt: r.revoked_at ?? null,
    };
  }
  async createRefresh(r: RefreshTokenRecord) {
    this.tx(() => {
      this.run(`DELETE FROM refresh_tokens WHERE expires_at < ?1`, new Date(Date.now() - 7 * 864e5).toISOString());
      this.run(
        `INSERT INTO refresh_tokens(id,hash,token_id,user_id,client_id,family,project_ids,client_name,expires_at,used_at,revoked_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)`,
        r.id, r.hash, r.tokenId, r.userId, r.clientId, r.family, r.projectIds ? json(r.projectIds) : null, r.clientName, r.expiresAt, r.usedAt ?? null, r.revokedAt ?? null,
      );
    });
  }
  async getRefreshByHash(hash: string) { const r = this.get(`SELECT * FROM refresh_tokens WHERE hash=?1`, hash); return r ? this.rowToRefresh(r) : null; }
  async markRefreshUsed(id: string, usedAt: string) {
    return this.run(`UPDATE refresh_tokens SET used_at=?2 WHERE id=?1 AND used_at IS NULL AND revoked_at IS NULL`, id, usedAt) === 1;
  }
  async revokeRefreshFamily(family: string, revokedAt: string) {
    this.run(`UPDATE refresh_tokens SET revoked_at=?2 WHERE family=?1 AND revoked_at IS NULL`, family, revokedAt);
  }
  async revokeCredentialsForUser(userId: string, revokedAt: string) {
    this.tx(() => {
      this.run(`UPDATE tokens SET revoked_at=?2 WHERE user_id=?1 AND revoked_at IS NULL`, userId, revokedAt);
      this.run(`UPDATE refresh_tokens SET revoked_at=?2 WHERE user_id=?1 AND revoked_at IS NULL`, userId, revokedAt);
    });
  }
  async listOAuthConnections(now: string) {
    return this.all(
      `SELECT client_id, max(client_name) AS client_name, count(DISTINCT family) AS n FROM refresh_tokens
       WHERE revoked_at IS NULL AND expires_at > ?1 GROUP BY client_id ORDER BY client_id ASC`, now,
    ).map((r) => ({ clientId: String(r.client_id), clientName: String(r.client_name), connections: Number(r.n) }));
  }
  async revokeCredentialsForClient(clientId: string, revokedAt: string) {
    return this.tx(() => {
      const families = this.all(`SELECT DISTINCT family FROM refresh_tokens WHERE client_id=?1 AND revoked_at IS NULL`, clientId).map((r) => String(r.family));
      for (const family of families) this.run(`UPDATE tokens SET revoked_at=?2 WHERE family=?1 AND revoked_at IS NULL`, family, revokedAt);
      this.run(`UPDATE refresh_tokens SET revoked_at=?2 WHERE client_id=?1 AND revoked_at IS NULL`, clientId, revokedAt);
      return families.length;
    });
  }

  // ---- project meta ----
  // Same id discipline as the other backends: reads treat a malformed id as
  // absent, writes and deletes refuse it.
  async readMeta(id: string) {
    if (!PROJECT_ID_RE.test(id)) return null;
    const r = this.get(`SELECT data FROM project_meta WHERE id=?1`, id);
    return r ? parse<ProjectMeta>(r.data) : null;
  }
  async writeMeta(meta: ProjectMeta) {
    if (!PROJECT_ID_RE.test(meta.id)) throw new Error('bad project id');
    this.run(
      `INSERT INTO project_meta(id,created_at,data) VALUES(?1,?2,?3) ON CONFLICT(id) DO UPDATE SET data=excluded.data, created_at=excluded.created_at`,
      meta.id, meta.createdAt, json(meta),
    );
  }
  async deleteMeta(id: string) {
    if (!PROJECT_ID_RE.test(id)) throw new Error('bad project id');
    this.run(`DELETE FROM project_meta WHERE id=?1`, id);
  }
  async addShareEntry(projectId: string, entry: string) {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    return this.tx(() => {
      const r = this.get(`SELECT data FROM project_meta WHERE id=?1`, projectId);
      if (!r) return false;
      const meta = parse<ProjectMeta>(r.data);
      const collaborators = meta.share?.collaborators ?? [];
      meta.share = { ...meta.share, mode: meta.share?.mode ?? 'private', collaborators: collaborators.includes(entry) ? collaborators : [...collaborators, entry] };
      this.run(`UPDATE project_meta SET data=?2 WHERE id=?1`, projectId, json(meta));
      return true;
    });
  }
  async updateMeta(id: string, change: (meta: ProjectMeta) => ProjectMeta | null) {
    if (!PROJECT_ID_RE.test(id)) throw new Error('bad project id');
    return this.tx(() => {
      const r = this.get(`SELECT data FROM project_meta WHERE id=?1`, id);
      if (!r) return null;
      const meta = parse<ProjectMeta>(r.data);
      const next = change(meta);
      if (!next) return meta;
      this.run(`UPDATE project_meta SET data=?2 WHERE id=?1`, id, json(next));
      return next;
    });
  }
  async listMeta() {
    return this.all(`SELECT data FROM project_meta ORDER BY created_at DESC, id`).map((r) => parse<ProjectMeta>(r.data));
  }

  // ---- comments ----
  async loadComments(projectId: string) {
    if (!PROJECT_ID_RE.test(projectId)) return [];
    const r = this.get(`SELECT data FROM comments WHERE project_id=?1`, projectId);
    return r ? parse<Comment[]>(r.data) : [];
  }
  async saveComments(projectId: string, list: Comment[]) {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    this.run(`INSERT INTO comments(project_id,data) VALUES(?1,?2) ON CONFLICT(project_id) DO UPDATE SET data=excluded.data`, projectId, json(list));
  }
  async updateComments(projectId: string, change: (list: Comment[]) => Comment[] | null) {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    return this.tx(() => {
      if (!this.get(`SELECT 1 FROM project_meta WHERE id=?1`, projectId)) return false;
      const r = this.get(`SELECT data FROM comments WHERE project_id=?1`, projectId);
      const next = change(r ? parse<Comment[]>(r.data) : []);
      if (next) this.run(`INSERT INTO comments(project_id,data) VALUES(?1,?2) ON CONFLICT(project_id) DO UPDATE SET data=excluded.data`, projectId, json(next));
      return true;
    });
  }
  async deleteComments(projectId: string) {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    this.run(`DELETE FROM comments WHERE project_id=?1`, projectId);
  }

  // ---- usage ----
  async getUsageSeconds(userId: string, month: string) {
    return Number(this.get(`SELECT seconds FROM usage WHERE user_id=?1 AND month=?2`, userId, month)?.seconds ?? 0);
  }
  async addUsageSeconds(userId: string, month: string, seconds: number) {
    this.run(
      `INSERT INTO usage(user_id,month,seconds) VALUES(?1,?2,?3) ON CONFLICT(user_id,month) DO UPDATE SET seconds = usage.seconds + excluded.seconds`,
      userId, month, seconds,
    );
  }
  async totalUsageSeconds(month: string) {
    return Number(this.get(`SELECT COALESCE(SUM(seconds),0) AS total FROM usage WHERE month=?1`, month)?.total ?? 0);
  }

  // ---- agent-review marks ----
  async getProjectVisit(userId: string, projectId: string, branch: string): Promise<ProjectVisit | null> {
    if (!PROJECT_ID_RE.test(projectId)) return null;
    const r = this.get(`SELECT head, seen_at, prompted_head FROM project_visits WHERE user_id=?1 AND project_id=?2 AND branch=?3`, userId, projectId, branch);
    return r ? { userId, projectId, branch, head: r.head, at: r.seen_at, promptedHead: r.prompted_head ?? null } : null;
  }
  async listProjectVisitsOf(userId: string): Promise<ProjectVisit[]> {
    return this.all(`SELECT project_id, branch, head, seen_at, prompted_head FROM project_visits WHERE user_id=?1`, userId)
      .map((r) => ({ userId, projectId: r.project_id, branch: r.branch, head: r.head, at: r.seen_at, promptedHead: r.prompted_head ?? null }));
  }
  async setProjectVisit(v: ProjectVisit): Promise<void> {
    if (!PROJECT_ID_RE.test(v.projectId)) throw new Error('bad project id');
    this.run(
      `INSERT INTO project_visits(user_id,project_id,branch,head,seen_at,prompted_head) VALUES(?1,?2,?3,?4,?5,?6)
       ON CONFLICT(user_id,project_id,branch) DO UPDATE SET head=excluded.head, seen_at=excluded.seen_at, prompted_head=excluded.prompted_head`,
      v.userId, v.projectId, v.branch, v.head, v.at, v.promptedHead ?? null,
    );
  }
  async deleteProjectVisits(projectId: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    this.run(`DELETE FROM project_visits WHERE project_id=?1`, projectId);
  }
  async listProjectVisitors(projectId: string): Promise<string[]> {
    if (!PROJECT_ID_RE.test(projectId)) return [];
    return this.all(`SELECT DISTINCT user_id FROM project_visits WHERE project_id=?1`, projectId).map((r) => r.user_id);
  }
  async deleteProjectVisitsOf(userId: string, projectId: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    this.run(`DELETE FROM project_visits WHERE user_id=?1 AND project_id=?2`, userId, projectId);
  }
  async deleteProjectVisitsAt(projectId: string, branch: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    this.run(`DELETE FROM project_visits WHERE project_id=?1 AND branch=?2`, projectId, branch);
  }

  // ---- project list: opens ----
  private rowToOpen(r: Row): ProjectOpen {
    const tags = r.tags ? parse<string[]>(r.tags) : [];
    return { userId: r.user_id, projectId: r.project_id, at: r.opened_at ?? null, branch: r.branch ?? null, hidden: !!r.hidden, ...(tags.length ? { tags } : {}) };
  }
  async listProjectOpens(userId: string): Promise<ProjectOpen[]> {
    return this.all(`SELECT * FROM project_opens WHERE user_id=?1`, userId).map((r) => this.rowToOpen(r));
  }
  async getProjectOpen(userId: string, projectId: string): Promise<ProjectOpen | null> {
    if (!PROJECT_ID_RE.test(projectId)) return null;
    const r = this.get(`SELECT * FROM project_opens WHERE user_id=?1 AND project_id=?2`, userId, projectId);
    return r ? this.rowToOpen(r) : null;
  }
  async lastProjectOpens(): Promise<Map<string, string>> {
    return new Map(this.all(`SELECT project_id, MAX(opened_at) AS at FROM project_opens WHERE opened_at IS NOT NULL GROUP BY project_id`).map((r) => [r.project_id, r.at]));
  }
  async setProjectOpen(o: ProjectOpen): Promise<void> {
    if (!PROJECT_ID_RE.test(o.projectId)) throw new Error('bad project id');
    this.run(
      `INSERT INTO project_opens(user_id,project_id,opened_at,branch,hidden) VALUES(?1,?2,?3,?4,?5)
       ON CONFLICT(user_id,project_id) DO UPDATE SET opened_at=excluded.opened_at, branch=excluded.branch, hidden=excluded.hidden`,
      o.userId, o.projectId, o.at ?? null, o.branch ?? null, o.hidden ? 1 : 0,
    );
  }
  async setProjectTags(userId: string, projectId: string, tags: string[]): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    this.run(
      `INSERT INTO project_opens(user_id,project_id,hidden,tags) VALUES(?1,?2,0,?3)
       ON CONFLICT(user_id,project_id) DO UPDATE SET tags=excluded.tags`,
      userId, projectId, tags.length ? json(tags) : null,
    );
  }
  async deleteProjectOpen(userId: string, projectId: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    this.run(`DELETE FROM project_opens WHERE user_id=?1 AND project_id=?2`, userId, projectId);
  }
  async resetProjectOpenBranch(projectId: string, branch: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    this.run(`UPDATE project_opens SET branch='main' WHERE project_id=?1 AND branch=?2`, projectId, branch);
  }
  async deleteProjectOpens(projectId: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    this.run(`DELETE FROM project_opens WHERE project_id=?1`, projectId);
  }

  // ---- project list: activity ----
  async listProjectActivity(): Promise<ProjectActivity[]> {
    return this.all(`SELECT project_id, last_edit, compile FROM project_activity`).map((r) => ({
      projectId: r.project_id,
      lastEdit: r.last_edit == null ? null : parse<LastEdit>(r.last_edit),
      compile: parse<Record<string, CompileMark>>(r.compile ?? '{}'),
    }));
  }
  async setLastEdit(projectId: string, lastEdit: LastEdit): Promise<void> {
    return this.setLastEdits([{ projectId, lastEdit }]);
  }
  async setLastEdits(entries: Array<{ projectId: string; lastEdit: LastEdit }>): Promise<void> {
    for (const { projectId } of entries) if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    this.tx(() => { for (const { projectId, lastEdit } of entries) this.keepNewerEdit(projectId, lastEdit); });
  }
  private keepNewerEdit(projectId: string, lastEdit: LastEdit): void {
    this.run(
      `INSERT INTO project_activity(project_id,last_edit) VALUES(?1,?2)
       ON CONFLICT(project_id) DO UPDATE SET last_edit=excluded.last_edit
       WHERE project_activity.last_edit IS NULL OR json_extract(project_activity.last_edit,'$.at') < json_extract(excluded.last_edit,'$.at')`,
      projectId, json(lastEdit),
    );
  }
  async setCompileMark(projectId: string, branch: string, mark: CompileMark | null): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    // One key changed in place: two branches typesetting at once must not
    // overwrite each other's mark.
    this.tx(() => {
      const r = this.get(`SELECT compile FROM project_activity WHERE project_id=?1`, projectId);
      if (!r) {
        if (mark) this.run(`INSERT INTO project_activity(project_id,compile) VALUES(?1,?2)`, projectId, json({ [branch]: mark }));
        return;
      }
      const compile = parse<Record<string, CompileMark>>(r.compile ?? '{}');
      if (mark) compile[branch] = mark;
      else if (branch in compile) delete compile[branch];
      else return;
      this.run(`UPDATE project_activity SET compile=?2 WHERE project_id=?1`, projectId, json(compile));
    });
  }
  async deleteProjectActivity(projectId: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    this.run(`DELETE FROM project_activity WHERE project_id=?1`, projectId);
  }

  // ---- invitations ----
  private rowToInvitation(r: Row): Invitation {
    return {
      id: r.id, projectId: r.project_id, to: r.recipient, invitedBy: r.invited_by, createdAt: r.created_at,
      expiresAt: r.expires_at, status: r.status, respondedAt: r.responded_at ?? null, emailedAt: r.emailed_at ?? null,
    };
  }
  async setInvitation(inv: Invitation): Promise<void> {
    if (!INVITATION_ID_RE.test(inv.id)) throw new Error('bad invitation id');
    if (!PROJECT_ID_RE.test(inv.projectId)) throw new Error('bad project id');
    this.run(
      `INSERT INTO invitations(id,project_id,recipient,invited_by,created_at,expires_at,status,responded_at,emailed_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)
       ON CONFLICT(id) DO UPDATE SET project_id=excluded.project_id, recipient=excluded.recipient, invited_by=excluded.invited_by,
         created_at=excluded.created_at, expires_at=excluded.expires_at, status=excluded.status, responded_at=excluded.responded_at, emailed_at=excluded.emailed_at`,
      inv.id, inv.projectId, inv.to, inv.invitedBy, inv.createdAt, inv.expiresAt, inv.status, inv.respondedAt ?? null, inv.emailedAt ?? null,
    );
  }
  async getInvitation(id: string): Promise<Invitation | null> {
    if (!INVITATION_ID_RE.test(id)) return null;
    const r = this.get(`SELECT * FROM invitations WHERE id=?1`, id);
    return r ? this.rowToInvitation(r) : null;
  }
  async listProjectInvitations(projectId: string): Promise<Invitation[]> {
    return this.all(`SELECT * FROM invitations WHERE project_id=?1 ORDER BY created_at, id`, projectId).map((r) => this.rowToInvitation(r));
  }
  async listInvitationsTo(to: string[]): Promise<Invitation[]> {
    if (!to.length) return [];
    return this.all(`SELECT * FROM invitations WHERE recipient IN (SELECT value FROM json_each(?1)) ORDER BY created_at, id`, json(to)).map((r) => this.rowToInvitation(r));
  }
  async settleInvitation(id: string, status: 'accepted' | 'declined' | 'withdrawn', at: string): Promise<boolean> {
    if (!INVITATION_ID_RE.test(id)) return false;
    return this.run(`UPDATE invitations SET status=?2, responded_at=?3 WHERE id=?1 AND status='pending'`, id, status, at) === 1;
  }
  async updatePendingInvitation(id: string, fields: { expiresAt?: string; emailedAt?: string }): Promise<boolean> {
    if (!INVITATION_ID_RE.test(id)) return false;
    return this.run(
      `UPDATE invitations SET expires_at=COALESCE(?2, expires_at), emailed_at=COALESCE(?3, emailed_at) WHERE id=?1 AND status='pending'`,
      id, fields.expiresAt ?? null, fields.emailedAt ?? null,
    ) === 1;
  }
  async deleteInvitation(id: string): Promise<void> {
    if (!INVITATION_ID_RE.test(id)) return;
    this.run(`DELETE FROM invitations WHERE id=?1`, id);
  }
  async deleteProjectInvitations(projectId: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    this.run(`DELETE FROM invitations WHERE project_id=?1`, projectId);
  }

  // ---- sign-in links ----
  private rowToLink(r: Row): SignInLink {
    return { subject: r.subject, userId: r.user_id, provider: r.provider, createdAt: r.created_at };
  }
  async createSignInLink(l: SignInLink) {
    return this.run(`INSERT INTO sign_in_links(subject,user_id,provider,created_at) VALUES(?1,?2,?3,?4) ON CONFLICT DO NOTHING`, l.subject, l.userId, l.provider, l.createdAt) === 1;
  }
  async findSignInLink(subject: string) {
    const r = this.get(`SELECT * FROM sign_in_links WHERE subject=?1`, subject);
    return r ? this.rowToLink(r) : null;
  }
  async listSignInLinks(userId: string) {
    return this.all(`SELECT * FROM sign_in_links WHERE user_id=?1 ORDER BY created_at, provider`, userId).map((r) => this.rowToLink(r));
  }
  async deleteSignInLink(userId: string, provider: string) {
    return this.run(`DELETE FROM sign_in_links WHERE user_id=?1 AND provider=?2`, userId, provider) === 1;
  }

  // ---- connections ----
  async getConnection(userId: string, provider: string) {
    const r = this.get(`SELECT data FROM connections WHERE user_id=?1 AND provider=?2`, userId, provider);
    return r ? parse<Record<string, unknown>>(r.data) : null;
  }
  async setConnection(userId: string, provider: string, data: Record<string, unknown>) {
    this.run(`INSERT INTO connections(user_id,provider,data) VALUES(?1,?2,?3) ON CONFLICT(user_id,provider) DO UPDATE SET data=excluded.data`, userId, provider, json(data));
  }
  async deleteConnection(userId: string, provider: string) {
    this.run(`DELETE FROM connections WHERE user_id=?1 AND provider=?2`, userId, provider);
  }
  async listConnections() {
    return this.all(`SELECT user_id, provider, data FROM connections`).map((r) => ({ userId: String(r.user_id), provider: String(r.provider), data: parse<Record<string, unknown>>(r.data) }));
  }
  // VACUUM leaves out the free space where old rows still stand; the log holds older pages until it is cut.
  async dropFreed() {
    try {
      this.db.exec('VACUUM');
      this.get('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch (err) {
      console.warn(`[aldine] datastore: ${this.file} could not be rewritten, so earlier readable keys may stand in its free space until it is: ${(err as Error).message}`);
    }
  }
}

/** Open `file` for the store: WAL, a sync at every commit, the tables created
 *  on a new file. A file that is not a readable database fails here, naming
 *  it, rather than at the first request. */
function open(sqlite: Sqlite, file: string): DatabaseSync {
  let db: DatabaseSync | undefined;
  try {
    db = new sqlite.DatabaseSync(file);
    // Wait for another process's write (the MCP stdio server, a backup)
    // rather than failing at once. A pragma: the `timeout` option needs 22.16.
    db.exec('PRAGMA busy_timeout=5000');
    // WAL lets a reader run beside a write; FULL syncs the log at every
    // commit, not only at checkpoints.
    db.exec('PRAGMA journal_mode=WAL');
    db.exec('PRAGMA synchronous=FULL');
    const problems = (db.prepare('PRAGMA quick_check').all() as Row[]).map((r) => String(r.quick_check));
    if (problems.join() !== 'ok') throw new Error(`quick_check: ${problems.slice(0, 3).join('; ')}`);
  } catch (err) {
    try { db?.close(); } catch { /* never opened */ }
    // SQLITE_CORRUPT, SQLITE_NOTADB, or a failed check: the file itself is
    // damaged. Anything else (no permission, locked) is not, and says so.
    const msg = (err as Error).message;
    const code = Number((err as { errcode?: number }).errcode) & 0xff;
    if (code === 11 || code === 26 || msg.startsWith('quick_check:')) {
      throw new DamagedStoreFileError(file, `Datastore file ${file} cannot be read (${msg}). Restore it from a backup (deploy/restore.sh; deploy/README.md, "Restore").`);
    }
    throw new Error(`Datastore file ${file} cannot be opened: ${msg}`, { cause: err });
  }
  try {
    migrate(db, file);
  } catch (err) {
    db.close();
    throw err;
  }
  try { fs.chmodSync(file, 0o600); } catch { /* a volume without modes */ }
  return db;
}

function migrate(db: DatabaseSync, file: string): void {
  db.exec('BEGIN IMMEDIATE');
  try {
    const version = Number((db.prepare('PRAGMA user_version').get() as Row).user_version);
    if (version > SCHEMA_VERSION) {
      throw new Error(`Datastore file ${file} was written by a newer Aldine (schema ${version}; this one knows ${SCHEMA_VERSION}). Run that release again, or restore the backup taken before the upgrade.`);
    }
    if (version === 0) db.exec(SCHEMA);
    for (let v = Math.max(version, 1); v < SCHEMA_VERSION; v++) db.exec(MIGRATIONS[v - 1]);
    if (version !== SCHEMA_VERSION) db.exec(`PRAGMA user_version=${SCHEMA_VERSION}`);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
