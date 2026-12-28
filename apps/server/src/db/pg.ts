import { PROJECT_ID_RE } from '../util.js';
import { PRE_RENEWAL_SESSION_MS } from './types.js';
import { isStoredDigest, lookupKeys, storedSecret } from './secrets.js';
import type { DataStore, User, UserEmail, ConfirmEmailResult, EmailPending, SessionRow, TokenRecord, ProjectMeta, ProjectVisit, ProjectOpen, ProjectActivity, LastEdit, CompileMark, Comment, OAuthClient, RefreshTokenRecord, Invitation, SignInLink } from './types.js';

const INVITATION_ID_RE = /^[0-9a-f]{32}$/;

/** The tables, indexes and triggers, created or brought up to date at every start. */
const SCHEMA_DDL = `
      CREATE TABLE IF NOT EXISTS users (
        id text PRIMARY KEY, email text UNIQUE NOT NULL, name text NOT NULL,
        salt text NOT NULL, hash text NOT NULL, created_at text NOT NULL, provider text
      );
      CREATE TABLE IF NOT EXISTS sessions (
        sid text PRIMARY KEY, user_id text NOT NULL, exp bigint NOT NULL
      );
      CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);
      CREATE TABLE IF NOT EXISTS resets (
        token text PRIMARY KEY, user_id text NOT NULL, exp bigint NOT NULL
      );
      CREATE TABLE IF NOT EXISTS tokens (
        id text PRIMARY KEY, user_id text NOT NULL, name text NOT NULL,
        hash text UNIQUE NOT NULL, project_ids jsonb, created_at text NOT NULL,
        last_used_at text, expires_at text, revoked_at text
      );
      CREATE INDEX IF NOT EXISTS tokens_user_idx ON tokens(user_id);
      ALTER TABLE tokens ADD COLUMN IF NOT EXISTS client_name text;
      ALTER TABLE tokens ADD COLUMN IF NOT EXISTS family text;
      CREATE INDEX IF NOT EXISTS tokens_family_idx ON tokens(family);
      CREATE TABLE IF NOT EXISTS oauth_clients (
        id text PRIMARY KEY, name text NOT NULL, redirect_uris jsonb NOT NULL,
        created_at text NOT NULL, last_used_at text NOT NULL
      );
      CREATE TABLE IF NOT EXISTS refresh_tokens (
        id text PRIMARY KEY, hash text UNIQUE NOT NULL, token_id text NOT NULL,
        user_id text NOT NULL, client_id text NOT NULL, family text NOT NULL,
        project_ids jsonb, client_name text NOT NULL, expires_at text NOT NULL,
        used_at text, revoked_at text
      );
      CREATE INDEX IF NOT EXISTS refresh_tokens_family_idx ON refresh_tokens(family);
      CREATE TABLE IF NOT EXISTS project_meta (
        id text PRIMARY KEY, created_at text NOT NULL, data jsonb NOT NULL
      );
      CREATE TABLE IF NOT EXISTS comments (
        project_id text PRIMARY KEY, data jsonb NOT NULL
      );
      CREATE TABLE IF NOT EXISTS usage (
        user_id text NOT NULL, month text NOT NULL, seconds double precision NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, month)
      );
      CREATE TABLE IF NOT EXISTS connections (
        user_id text NOT NULL, provider text NOT NULL, data jsonb NOT NULL,
        PRIMARY KEY (user_id, provider)
      );
      CREATE TABLE IF NOT EXISTS project_visits (
        user_id text NOT NULL, project_id text NOT NULL, branch text NOT NULL,
        head text NOT NULL, seen_at text NOT NULL, prompted_head text,
        PRIMARY KEY (user_id, project_id, branch)
      );
      CREATE INDEX IF NOT EXISTS project_visits_project_idx ON project_visits(project_id);
      -- 0.6: accounts keyed by provider subject may have no email (ORCID).
      -- UNIQUE(email) still holds for non-null values; NULLs never collide.
      ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS subject text;
      CREATE UNIQUE INDEX IF NOT EXISTS users_subject_idx ON users(subject);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at text;
      -- The project list: each person's opens, each project's last edit and typesets.
      CREATE TABLE IF NOT EXISTS project_opens (
        user_id text NOT NULL, project_id text NOT NULL, opened_at text, branch text,
        hidden boolean NOT NULL DEFAULT false,
        PRIMARY KEY (user_id, project_id)
      );
      CREATE INDEX IF NOT EXISTS project_opens_project_idx ON project_opens(project_id);
      CREATE TABLE IF NOT EXISTS project_activity (
        project_id text PRIMARY KEY, last_edit jsonb, compile jsonb NOT NULL DEFAULT '{}'::jsonb
      );
      -- 1.0: NULL = confirmed, so every row from before the column is.
      ALTER TABLE users ADD COLUMN IF NOT EXISTS email_pending jsonb;
      -- 1.3: NULL = enabled, so every row from before the column is.
      ALTER TABLE users ADD COLUMN IF NOT EXISTS disabled_at text;
      -- 1.11: NULL = the derived …@aldine.local commit address.
      ALTER TABLE users ADD COLUMN IF NOT EXISTS commit_email text;
      -- 1.18: what a sign-up that waits for approval wrote for the administrators.
      ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_note text;
      -- 1.20: 'off' when the account wants no mention and assignment emails.
      ALTER TABLE users ADD COLUMN IF NOT EXISTS comment_mail text;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS tour jsonb;
      -- When a directory (LDAP, SAML) last named the person an administrator.
      ALTER TABLE users ADD COLUMN IF NOT EXISTS group_admin text;
      -- Each person's own tags on the projects of their list.
      ALTER TABLE project_opens ADD COLUMN IF NOT EXISTS tags jsonb;
      -- 1.3: invitations, staged before they become share entries.
      CREATE TABLE IF NOT EXISTS invitations (
        id text PRIMARY KEY, project_id text NOT NULL, recipient text NOT NULL,
        invited_by text NOT NULL, created_at text NOT NULL, expires_at text NOT NULL,
        status text NOT NULL, responded_at text, emailed_at text
      );
      CREATE INDEX IF NOT EXISTS invitations_project_idx ON invitations(project_id);
      CREATE INDEX IF NOT EXISTS invitations_recipient_idx ON invitations(recipient);
      -- 1.9: the sign-in each session began with, for the cap on renewals.
      ALTER TABLE sessions ADD COLUMN IF NOT EXISTS created_at bigint;
      UPDATE sessions SET created_at = exp - ${PRE_RENEWAL_SESSION_MS} WHERE created_at IS NULL;
      -- The ID token of an OpenID Connect sign-in, for RP-initiated logout.
      ALTER TABLE sessions ADD COLUMN IF NOT EXISTS id_token text;
      -- Single sign-on identities connected to password accounts (Sign-in methods).
      CREATE TABLE IF NOT EXISTS sign_in_links (
        subject text PRIMARY KEY, user_id text NOT NULL, provider text NOT NULL, created_at text NOT NULL,
        UNIQUE (user_id, provider)
      );
      -- Further addresses of an account (UserEmail). A confirmed one (pending
      -- NULL) is no other account's: the partial index keeps it from another
      -- confirmed further address, the triggers from another account's
      -- address. Both triggers take the same advisory lock per address, so a
      -- sign-up and a confirmation of one address on two nodes run one after
      -- the other, and the second sees the first.
      CREATE TABLE IF NOT EXISTS user_emails (
        user_id text NOT NULL, email text NOT NULL, added_at text NOT NULL, pending jsonb,
        PRIMARY KEY (user_id, email)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS user_emails_confirmed_idx ON user_emails(email) WHERE pending IS NULL;
      CREATE INDEX IF NOT EXISTS user_emails_email_idx ON user_emails(email);
      CREATE OR REPLACE FUNCTION aldine_user_emails_taken() RETURNS trigger LANGUAGE plpgsql AS $fn$
      BEGIN
        IF NEW.pending IS NULL THEN
          PERFORM pg_advisory_xact_lock(hashtext('aldine-address:' || NEW.email));
          IF EXISTS (SELECT 1 FROM users WHERE email = NEW.email AND id <> NEW.user_id) THEN
            RAISE EXCEPTION 'aldine: address taken' USING ERRCODE = 'unique_violation', CONSTRAINT = 'user_emails_taken';
          END IF;
        END IF;
        RETURN NEW;
      END $fn$;
      CREATE OR REPLACE FUNCTION aldine_users_email_taken() RETURNS trigger LANGUAGE plpgsql AS $fn$
      BEGIN
        IF NEW.email IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.email IS DISTINCT FROM OLD.email) THEN
          PERFORM pg_advisory_xact_lock(hashtext('aldine-address:' || NEW.email));
          IF EXISTS (SELECT 1 FROM user_emails WHERE email = NEW.email AND pending IS NULL AND user_id <> NEW.id) THEN
            RAISE EXCEPTION 'aldine: address taken' USING ERRCODE = 'unique_violation', CONSTRAINT = 'users_email_taken';
          END IF;
        END IF;
        RETURN NEW;
      END $fn$;
      DO $do$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'user_emails_taken') THEN
          CREATE TRIGGER user_emails_taken BEFORE INSERT OR UPDATE ON user_emails FOR EACH ROW EXECUTE FUNCTION aldine_user_emails_taken();
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'users_email_taken') THEN
          CREATE TRIGGER users_email_taken BEFORE INSERT OR UPDATE OF email ON users FOR EACH ROW EXECUTE FUNCTION aldine_users_email_taken();
        END IF;
      END $do$;
`;

/** An account's row with its further addresses, in one round trip. */
const USER_COLUMNS = `users.*, (SELECT jsonb_agg(jsonb_build_object('email', e.email, 'addedAt', e.added_at, 'pending', e.pending) ORDER BY e.added_at, e.email) FROM user_emails e WHERE e.user_id = users.id) AS emails`;

/**
 * Postgres DataStore — the horizontally-scalable backend. Multiple app nodes
 * share one database, so this (unlike the JSON backend) is safe across
 * processes and machines. Enabled by setting DATABASE_URL.
 *
 * `pg` is an optionalDependency loaded dynamically: the SQLite default never
 * needs it installed. Users/sessions/resets are typed columns (indexed,
 * unique-constrained); project metadata and comments are JSONB (read/written
 * wholesale); usage is an upsert with an atomic increment.
 */
interface PgClient {
  query(text: string, params?: unknown[]): Promise<{ rows: any[] }>;
  release(): void;
}
interface PgPool {
  query(text: string, params?: unknown[]): Promise<{ rows: any[] }>;
  connect(): Promise<PgClient>;
  end(): Promise<void>;
}

// Postgres rejects the U+0000 (NUL) character in both jsonb and text, and in
// jsonb half a surrogate pair, which the context of a comment can begin or end
// with. Strip the one and put U+FFFD for the other, as text columns get it,
// in string VALUES during serialization (a replacer, not a regex over the
// escaped output — the latter corrupts values containing the literal text
// "\u0000"). Text columns are handled by stripNul at the query boundary below.
function jsonb(v: unknown): string {
  return JSON.stringify(v, (_k, val) => (typeof val === 'string' ? val.replace(/\u0000/g, '').replace(/\p{Surrogate}/gu, '\ufffd') : val));
}

/** Strip raw NUL from string query params so text columns (name/email/…) can't 500. */
function stripNulParams(params?: unknown[]): unknown[] | undefined {
  return params?.map((p) => (typeof p === 'string' ? p.replace(/\u0000/g, '') : p));
}

export class PgStore implements DataStore {
  private pool!: PgPool;
  private Client: any;

  constructor(private connectionString: string) {}

  async init(): Promise<void> {
    let Pg: any;
    try { Pg = await import('pg'); }
    catch { throw new Error('DATABASE_URL is set but the "pg" package is not installed. Run: npm i pg'); }
    const Pool = Pg.default?.Pool || Pg.Pool;
    this.Client = Pg.default?.Client || Pg.Client;
    const pool = new Pool({ connectionString: this.connectionString, max: Number(process.env.PG_POOL_MAX || 10) });
    // Route every query through a NUL-stripping wrapper so text columns (name,
    // email, …) can't 500 on a pasted U+0000 — jsonb() already guards jsonb columns.
    // Postgres restarting, or an administrator ending a connection: an 'error'
    // event nobody listens to would end the server with it.
    const connectionLost = (err: Error) => console.error(`[aldine] datastore: a connection to Postgres was lost (${err.message}); the next query opens a new one`);
    pool.on('error', connectionLost);
    this.pool = {
      query: (text, params) => pool.query(text, stripNulParams(params)),
      connect: async () => {
        const client = await pool.connect();
        // The query under way is rejected too, so the caller learns of it.
        let lost: Error | undefined;
        const onError = (err: Error) => { lost = err; connectionLost(err); };
        client.on('error', onError);
        return {
          query: (text: string, params?: unknown[]) => client.query(text, stripNulParams(params)),
          release: () => { client.removeListener('error', onError); client.release(lost); }, // a lost one leaves the pool
        };
      },
      end: () => pool.end(),
    };
    // Postgres may still be starting when we come up (compose starts both at once).
    // Retry the first connection with backoff instead of crash-looping.
    for (let attempt = 1; ; attempt++) {
      try { await this.pool.query('SELECT 1'); break; }
      catch (err) {
        if (attempt >= 30) throw err;
        console.log(`[aldine] waiting for postgres (attempt ${attempt})…`);
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    // One node at a time: two nodes booting together would otherwise race on
    // CREATE OR REPLACE FUNCTION and the trigger check ("tuple concurrently
    // updated", a duplicate trigger). A session lock: unlocked here, or by
    // Postgres when the connection ends.
    const ddl = await this.pool.connect();
    try {
      await ddl.query(`SELECT pg_advisory_lock(hashtext('aldine-schema'))`);
      await ddl.query(SCHEMA_DDL);
    } finally {
      await ddl.query(`SELECT pg_advisory_unlock(hashtext('aldine-schema'))`).catch(() => {});
      ddl.release();
    }
  }
  async close(): Promise<void> {
    this.claims?.client.end().catch(() => {});
    this.claims = null;
    await this.pool?.end();
  }

  // ---- which server works on a project by itself ----
  // Session locks on a connection of their own, outside the pool: Postgres
  // drops them when this server dies, and a lost connection loses them all.
  private claims: { client: any; ready: Promise<void>; held: Set<string>; last: Promise<unknown> } | null = null;
  private claimConnection() {
    if (this.claims) return this.claims;
    // It is idle for minutes at a time: one the network forgot must fail, not wait for ever.
    const client = new this.Client({ connectionString: this.connectionString, keepAlive: true, connectionTimeoutMillis: 10_000, query_timeout: 10_000 });
    const mine = { client, ready: client.connect() as Promise<void>, held: new Set<string>(), last: Promise.resolve() as Promise<unknown> };
    const lost = () => { if (this.claims === mine) this.claims = null; };
    client.on('error', lost);
    client.on('end', lost);
    mine.ready.catch(lost);
    return (this.claims = mine);
  }
  /** One question at a time. After a failure nobody knows what the connection holds, so it goes, and all its claims with it. */
  private askClaims(c: NonNullable<PgStore['claims']>, sql: string, id: string): Promise<any> {
    const run = c.last.catch(() => {}).then(() => c.ready).then(() => {
      if (this.claims !== c) throw new Error('the connection for claims was lost');
      return c.client.query(sql, [id]);
    });
    c.last = run;
    return run.catch((err: Error) => {
      if (this.claims === c) this.claims = null;
      c.client.connection?.stream?.destroy();
      throw err;
    });
  }
  async claimProject(id: string): Promise<boolean> {
    const c = this.claimConnection();
    if (c.held.has(id)) return true;
    const { rows } = await this.askClaims(c, `SELECT pg_try_advisory_lock(hashtextextended('aldine-project:' || $1, 0)) AS got`, id);
    if (!rows[0].got || this.claims !== c) return false;
    // Asked twice at once: the lock counts, and one release has to end it.
    if (c.held.has(id)) await this.askClaims(c, `SELECT pg_advisory_unlock(hashtextextended('aldine-project:' || $1, 0))`, id);
    c.held.add(id);
    return true;
  }
  async releaseProject(id: string): Promise<void> {
    const c = this.claims;
    if (!c?.held.delete(id)) return;
    await this.askClaims(c, `SELECT pg_advisory_unlock(hashtextextended('aldine-project:' || $1, 0))`, id);
  }

  // ---- users ----
  private rowToUser(r: any): User {
    const emails: UserEmail[] = (r.emails ?? []).map((e: any) => ({ email: e.email, addedAt: e.addedAt, ...(e.pending ? { pending: e.pending } : {}) }));
    return { ...this.rowToUserOnly(r), ...(emails.length ? { emails } : {}) };
  }
  private rowToUserOnly(r: any): User {
    return { id: r.id, email: r.email, name: r.name, salt: r.salt, hash: r.hash, createdAt: r.created_at, provider: r.provider ?? undefined, subject: r.subject ?? undefined, lastSeenAt: r.last_seen_at ?? undefined, ...(r.email_pending ? { emailPending: r.email_pending } : {}), ...(r.disabled_at ? { disabledAt: r.disabled_at } : {}), ...(r.commit_email ? { commitEmail: r.commit_email } : {}), ...(r.signup_note ? { signupNote: r.signup_note } : {}), ...(r.comment_mail === 'off' ? { commentMail: 'off' as const } : {}), ...(r.tour ? { tour: r.tour } : {}), ...(r.group_admin ? { groupAdmin: r.group_admin } : {}) };
  }
  // The account and its further addresses together or not at all.
  async createUser(u: User) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO users(id,email,name,salt,hash,created_at,provider,subject,last_seen_at,email_pending,disabled_at,commit_email,signup_note,comment_mail,tour,group_admin) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [u.id, u.email, u.name, u.salt, u.hash, u.createdAt, u.provider ?? null, u.subject ?? null, u.lastSeenAt ?? null, u.emailPending ? jsonb(u.emailPending) : null, u.disabledAt ?? null, u.commitEmail ?? null, u.signupNote ?? null, u.commentMail ?? null, u.tour ? jsonb(u.tour) : null, u.groupAdmin ?? null],
      );
      for (const e of u.emails ?? []) {
        await client.query(`INSERT INTO user_emails(user_id,email,added_at,pending) VALUES($1,$2,$3,$4)`, [u.id, e.email, e.addedAt, e.pending ? jsonb(e.pending) : null]);
      }
      await client.query('COMMIT');
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      // Same messages as the JSON backend, so register() surfaces one
      // user-facing error regardless of datastore (unique_violation on
      // users.email, users_subject_idx or an address trigger).
      if (err?.code === '23505') {
        throw new Error(String(err.constraint).includes('subject') ? 'An account for that identity already exists' : 'An account with that email already exists');
      }
      throw err;
    } finally {
      client.release();
    }
  }
  async updateUser(id: string, change: (user: User) => User | null) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // The lock first and the read second: a statement that waited for the
      // lock reads the account anew, but its further addresses as they were.
      await client.query(`SELECT 1 FROM users WHERE id=$1 FOR UPDATE`, [id]);
      const read = async () => (await client.query(`SELECT ${USER_COLUMNS} FROM users WHERE id=$1`, [id])).rows[0];
      const row = await read();
      if (!row) { await client.query('ROLLBACK'); return null; }
      const u = change(this.rowToUser(row));
      if (!u) { await client.query('ROLLBACK'); return this.rowToUser(row); }
      await client.query(
        `UPDATE users SET email=$2,name=$3,salt=$4,hash=$5,created_at=$6,provider=$7,subject=$8,last_seen_at=$9,email_pending=$10,commit_email=$11,signup_note=$12,comment_mail=$13,tour=$14,group_admin=$15 WHERE id=$1`,
        [id, u.email, u.name, u.salt, u.hash, u.createdAt, u.provider ?? null, u.subject ?? null, u.lastSeenAt ?? null, u.emailPending ? jsonb(u.emailPending) : null, u.commitEmail ?? null, u.signupNote ?? null, u.commentMail ?? null, u.tour ? jsonb(u.tour) : null, u.groupAdmin ?? null],
      );
      const stored = await read();
      await client.query('COMMIT');
      return this.rowToUser(stored);
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      if (err?.code === '23505' && !String(err.constraint).includes('subject')) throw new Error('An account with that email already exists');
      throw err;
    } finally {
      client.release();
    }
  }
  async listUsers() {
    const { rows } = await this.pool.query(`SELECT ${USER_COLUMNS} FROM users ORDER BY created_at, id`);
    return rows.map((r: any) => this.rowToUser(r));
  }
  async touchUser(id: string, lastSeenAt: string) {
    await this.pool.query(`UPDATE users SET last_seen_at=$2 WHERE id=$1`, [id, lastSeenAt]);
  }
  async setDisabled(id: string, disabledAt: string | null) {
    await this.pool.query(`UPDATE users SET disabled_at=$2 WHERE id=$1`, [id, disabledAt]);
  }
  // One statement, so the account and its rows go together or not at all.
  async deleteUser(id: string) {
    await this.pool.query(
      `WITH e AS (DELETE FROM user_emails WHERE user_id=$1),
            s AS (DELETE FROM sessions WHERE user_id=$1),
            r AS (DELETE FROM resets WHERE user_id=$1),
            t AS (DELETE FROM tokens WHERE user_id=$1),
            f AS (DELETE FROM refresh_tokens WHERE user_id=$1),
            c AS (DELETE FROM connections WHERE user_id=$1),
            o AS (DELETE FROM project_opens WHERE user_id=$1),
            v AS (DELETE FROM project_visits WHERE user_id=$1),
            l AS (DELETE FROM sign_in_links WHERE user_id=$1)
       DELETE FROM users WHERE id=$1`,
      [id],
    );
  }
  async setEmailPending(id: string, pending: EmailPending | null) {
    await this.pool.query(`UPDATE users SET email_pending=$2 WHERE id=$1`, [id, pending ? jsonb(pending) : null]);
  }
  async addUserEmail(userId: string, email: string, pending: EmailPending, addedAt: string) {
    const { rows } = await this.pool.query(
      `INSERT INTO user_emails(user_id,email,added_at,pending)
       SELECT id, $2::text, $3::text, $4::jsonb FROM users WHERE id=$1 AND email IS DISTINCT FROM $2::text
       ON CONFLICT (user_id, email) DO NOTHING RETURNING email`,
      [userId, email, addedAt, jsonb(pending)],
    );
    return rows.length === 1;
  }
  async setUserEmailPending(userId: string, email: string, pending: EmailPending) {
    const { rows } = await this.pool.query(`UPDATE user_emails SET pending=$3 WHERE user_id=$1 AND email=$2 AND pending IS NOT NULL RETURNING email`, [userId, email, jsonb(pending)]);
    return rows.length === 1;
  }
  async confirmUserEmail(userId: string, email: string): Promise<ConfirmEmailResult> {
    try {
      const { rows } = await this.pool.query(`UPDATE user_emails SET pending=NULL WHERE user_id=$1 AND email=$2 RETURNING email`, [userId, email]);
      return rows.length === 1 ? 'ok' : 'missing';
    } catch (err: any) {
      if (err?.code === '23505') return 'taken';
      throw err;
    }
  }
  async removeUserEmail(userId: string, email: string) {
    const { rows } = await this.pool.query(`DELETE FROM user_emails WHERE user_id=$1 AND email=$2 RETURNING email`, [userId, email]);
    return rows.length === 1;
  }
  async makePrimaryEmail(userId: string, email: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(`SELECT email, email_pending FROM users WHERE id=$1 FOR UPDATE`, [userId]);
      const old = rows[0];
      const { rows: extra } = await client.query(`SELECT 1 FROM user_emails WHERE user_id=$1 AND email=$2 AND pending IS NULL`, [userId, email]);
      if (!old?.email || old.email_pending || !extra.length) { await client.query('ROLLBACK'); return false; }
      await client.query(`DELETE FROM user_emails WHERE user_id=$1 AND email=$2`, [userId, email]);
      await client.query(`UPDATE users SET email=$2 WHERE id=$1`, [userId, email]);
      await client.query(`INSERT INTO user_emails(user_id,email,added_at,pending) VALUES($1,$2,$3,NULL)`, [userId, old.email, new Date().toISOString()]);
      await client.query('COMMIT');
      return true;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
  async findUserByExtraEmail(email: string) {
    const { rows } = await this.pool.query(`SELECT ${USER_COLUMNS} FROM users WHERE id = (SELECT user_id FROM user_emails WHERE email=$1 AND pending IS NULL)`, [email]);
    return rows[0] ? this.rowToUser(rows[0]) : null;
  }
  async getUser(id: string) {
    const { rows } = await this.pool.query(`SELECT ${USER_COLUMNS} FROM users WHERE id=$1`, [id]);
    return rows[0] ? this.rowToUser(rows[0]) : null;
  }
  async findUserByEmail(email: string) {
    const { rows } = await this.pool.query(`SELECT ${USER_COLUMNS} FROM users WHERE email=$1`, [email]);
    return rows[0] ? this.rowToUser(rows[0]) : null;
  }
  async findUserBySubject(subject: string) {
    const { rows } = await this.pool.query(`SELECT ${USER_COLUMNS} FROM users WHERE subject=$1`, [subject]);
    return rows[0] ? this.rowToUser(rows[0]) : null;
  }

  // ---- sessions (keys are digests: secrets.ts) ----
  async createSession(sid: string, userId: string, exp: number, createdAt: number, idToken?: string) {
    await this.pool.query(`DELETE FROM sessions WHERE exp < $1`, [Date.now()]);
    await this.pool.query(`INSERT INTO sessions(sid,user_id,exp,created_at,id_token) VALUES($1,$2,$3,$4,$5)`, [storedSecret(sid), userId, exp, createdAt, idToken ?? null]);
  }
  // A node still on an earlier release inserts rows without created_at.
  async getSession(sid: string): Promise<SessionRow | null> {
    const { rows } = await this.pool.query(`SELECT user_id, exp, COALESCE(created_at, exp - ${PRE_RENEWAL_SESSION_MS}) AS created_at, id_token FROM sessions WHERE sid = ANY($1::text[]) ORDER BY sid = $2 DESC LIMIT 1`, [lookupKeys(sid), storedSecret(sid)]);
    return rows[0] ? { userId: rows[0].user_id, exp: Number(rows[0].exp), createdAt: Number(rows[0].created_at), ...(rows[0].id_token ? { idToken: rows[0].id_token as string } : {}) } : null;
  }
  async renewSession(sid: string, exp: number) {
    const { rows } = await this.pool.query(
      `UPDATE sessions SET exp=$2, created_at=COALESCE(created_at, exp - ${PRE_RENEWAL_SESSION_MS}) WHERE sid = ANY($1::text[]) AND exp < $2 RETURNING sid`,
      [lookupKeys(sid), exp],
    );
    return rows.length > 0;
  }
  async deleteSession(sid: string) { await this.pool.query(`DELETE FROM sessions WHERE sid = ANY($1::text[])`, [lookupKeys(sid)]); }
  async deleteSessionsForUser(userId: string) { await this.pool.query(`DELETE FROM sessions WHERE user_id=$1`, [userId]); }

  // ---- resets (keys are digests, like sessions) ----
  async createReset(token: string, userId: string, exp: number) {
    await this.pool.query(`DELETE FROM resets WHERE exp < $1`, [Date.now()]);
    await this.pool.query(`INSERT INTO resets(token,user_id,exp) VALUES($1,$2,$3)`, [storedSecret(token), userId, exp]);
  }
  async getReset(token: string) {
    const { rows } = await this.pool.query(`SELECT user_id, exp FROM resets WHERE token = ANY($1::text[]) ORDER BY token = $2 DESC LIMIT 1`, [lookupKeys(token), storedSecret(token)]);
    return rows[0] ? { userId: rows[0].user_id as string, exp: Number(rows[0].exp) } : null;
  }
  async deleteReset(token: string) { return (await this.pool.query(`DELETE FROM resets WHERE token = ANY($1::text[]) RETURNING token`, [lookupKeys(token)])).rows.length > 0; }
  async deleteResetsForUser(userId: string) { await this.pool.query(`DELETE FROM resets WHERE user_id=$1`, [userId]); }

  async sealLegacySecrets(): Promise<number> {
    let sealed = 0;
    for (const [table, col] of [['sessions', 'sid'], ['resets', 'token']] as const) {
      const { rows } = await this.pool.query(`SELECT ${col} AS k FROM ${table} WHERE ${col} !~ '^[0-9a-f]{64}$'`);
      for (const r of rows) {
        const key = String(r.k);
        if (isStoredDigest(key)) continue;
        await this.pool.query(`UPDATE ${table} SET ${col}=$2 WHERE ${col}=$1`, [key, storedSecret(key)]);
        sealed++;
      }
    }
    return sealed;
  }

  // ---- personal access tokens ----
  private rowToToken(r: any): TokenRecord {
    return {
      id: r.id, userId: r.user_id, name: r.name, hash: r.hash,
      projectIds: r.project_ids ?? null, createdAt: r.created_at,
      lastUsedAt: r.last_used_at ?? null, expiresAt: r.expires_at ?? null, revokedAt: r.revoked_at ?? null,
      clientName: r.client_name ?? null, family: r.family ?? null,
    };
  }
  async createToken(t: TokenRecord) {
    // Every refresh rotation leaves a revoked record behind; prune the
    // OAuth-minted ones a week after they were revoked. Expired-but-unrevoked
    // ones stay: their refresh token may be live and the record is the
    // user's only revoke handle in Account settings.
    await this.pool.query(
      `DELETE FROM tokens WHERE family IS NOT NULL AND revoked_at IS NOT NULL AND revoked_at < $1`,
      [new Date(Date.now() - 7 * 864e5).toISOString()],
    );
    await this.pool.query(
      `INSERT INTO tokens(id,user_id,name,hash,project_ids,created_at,last_used_at,expires_at,revoked_at,client_name,family)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [t.id, t.userId, t.name, t.hash, t.projectIds ? jsonb(t.projectIds) : null, t.createdAt, t.lastUsedAt, t.expiresAt, t.revokedAt, t.clientName ?? null, t.family ?? null],
    );
  }
  async getToken(id: string) {
    const { rows } = await this.pool.query(`SELECT * FROM tokens WHERE id=$1`, [id]);
    return rows[0] ? this.rowToToken(rows[0]) : null;
  }
  async getTokenByHash(hash: string) {
    const { rows } = await this.pool.query(`SELECT * FROM tokens WHERE hash=$1`, [hash]);
    return rows[0] ? this.rowToToken(rows[0]) : null;
  }
  async listTokensForUser(userId: string) {
    const { rows } = await this.pool.query(`SELECT * FROM tokens WHERE user_id=$1 ORDER BY created_at DESC`, [userId]);
    return rows.map((r) => this.rowToToken(r));
  }
  async updateToken(t: TokenRecord) {
    await this.pool.query(
      `UPDATE tokens SET user_id=$2,name=$3,hash=$4,project_ids=$5,created_at=$6,last_used_at=$7,expires_at=$8,revoked_at=$9,client_name=$10,family=$11 WHERE id=$1`,
      [t.id, t.userId, t.name, t.hash, t.projectIds ? jsonb(t.projectIds) : null, t.createdAt, t.lastUsedAt, t.expiresAt, t.revokedAt, t.clientName ?? null, t.family ?? null],
    );
  }
  async touchToken(id: string, lastUsedAt: string) {
    await this.pool.query(`UPDATE tokens SET last_used_at=$2 WHERE id=$1`, [id, lastUsedAt]);
  }
  async revokeTokensInFamily(family: string, revokedAt: string) {
    await this.pool.query(`UPDATE tokens SET revoked_at=$2 WHERE family=$1 AND revoked_at IS NULL`, [family, revokedAt]);
  }

  // ---- OAuth clients ----
  private rowToClient(r: any): OAuthClient {
    return { id: r.id, name: r.name, redirectUris: r.redirect_uris, createdAt: r.created_at, lastUsedAt: r.last_used_at };
  }
  async createOAuthClient(c: OAuthClient) {
    await this.pool.query(
      `INSERT INTO oauth_clients(id,name,redirect_uris,created_at,last_used_at) VALUES($1,$2,$3,$4,$5)`,
      [c.id, c.name, jsonb(c.redirectUris), c.createdAt, c.lastUsedAt],
    );
  }
  async getOAuthClient(id: string) {
    const { rows } = await this.pool.query(`SELECT * FROM oauth_clients WHERE id=$1`, [id]);
    return rows[0] ? this.rowToClient(rows[0]) : null;
  }
  async touchOAuthClient(id: string, lastUsedAt: string) {
    await this.pool.query(`UPDATE oauth_clients SET last_used_at=$2 WHERE id=$1`, [id, lastUsedAt]);
  }
  async countOAuthClients() {
    const { rows } = await this.pool.query(`SELECT count(*)::int AS n FROM oauth_clients`);
    return Number(rows[0]?.n ?? 0);
  }
  async evictOldestOAuthClients(n: number) {
    if (n <= 0) return 0;
    const { rows } = await this.pool.query(
      `DELETE FROM oauth_clients WHERE id IN (SELECT id FROM oauth_clients ORDER BY last_used_at ASC, id ASC LIMIT $1) RETURNING id`,
      [n],
    );
    return rows.length;
  }
  async listOAuthClients() {
    const { rows } = await this.pool.query(`SELECT * FROM oauth_clients ORDER BY last_used_at COLLATE "C" DESC, id COLLATE "C" ASC`);
    return rows.map((r) => this.rowToClient(r));
  }
  async deleteOAuthClient(id: string) {
    const { rows } = await this.pool.query(`DELETE FROM oauth_clients WHERE id=$1 RETURNING id`, [id]);
    return rows.length === 1;
  }

  // ---- OAuth refresh tokens ----
  private rowToRefresh(r: any): RefreshTokenRecord {
    return {
      id: r.id, hash: r.hash, tokenId: r.token_id, userId: r.user_id, clientId: r.client_id, family: r.family,
      projectIds: r.project_ids ?? null, clientName: r.client_name, expiresAt: r.expires_at,
      usedAt: r.used_at ?? null, revokedAt: r.revoked_at ?? null,
    };
  }
  async createRefresh(r: RefreshTokenRecord) {
    await this.pool.query(`DELETE FROM refresh_tokens WHERE expires_at < $1`, [new Date(Date.now() - 7 * 864e5).toISOString()]);
    await this.pool.query(
      `INSERT INTO refresh_tokens(id,hash,token_id,user_id,client_id,family,project_ids,client_name,expires_at,used_at,revoked_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [r.id, r.hash, r.tokenId, r.userId, r.clientId, r.family, r.projectIds ? jsonb(r.projectIds) : null, r.clientName, r.expiresAt, r.usedAt, r.revokedAt],
    );
  }
  async getRefreshByHash(hash: string) {
    const { rows } = await this.pool.query(`SELECT * FROM refresh_tokens WHERE hash=$1`, [hash]);
    return rows[0] ? this.rowToRefresh(rows[0]) : null;
  }
  async markRefreshUsed(id: string, usedAt: string) {
    const { rows } = await this.pool.query(
      `UPDATE refresh_tokens SET used_at=$2 WHERE id=$1 AND used_at IS NULL AND revoked_at IS NULL RETURNING id`,
      [id, usedAt],
    );
    return rows.length === 1;
  }
  async revokeRefreshFamily(family: string, revokedAt: string) {
    await this.pool.query(`UPDATE refresh_tokens SET revoked_at=$2 WHERE family=$1 AND revoked_at IS NULL`, [family, revokedAt]);
  }
  async revokeCredentialsForUser(userId: string, revokedAt: string) {
    await this.pool.query(`UPDATE tokens SET revoked_at=$2 WHERE user_id=$1 AND revoked_at IS NULL`, [userId, revokedAt]);
    await this.pool.query(`UPDATE refresh_tokens SET revoked_at=$2 WHERE user_id=$1 AND revoked_at IS NULL`, [userId, revokedAt]);
  }
  async listOAuthConnections(now: string) {
    const { rows } = await this.pool.query(
      `SELECT client_id, max(client_name COLLATE "C") AS client_name, count(DISTINCT family)::int AS n FROM refresh_tokens
       WHERE revoked_at IS NULL AND expires_at > $1 GROUP BY client_id ORDER BY client_id COLLATE "C" ASC`, [now],
    );
    return rows.map((r) => ({ clientId: String(r.client_id), clientName: String(r.client_name), connections: Number(r.n) }));
  }
  async revokeCredentialsForClient(clientId: string, revokedAt: string) {
    // One statement: the families are read and both tables written in a single
    // snapshot. A data-modifying WITH runs whether or not the SELECT reads it.
    const { rows } = await this.pool.query(
      `WITH ended AS (
         UPDATE refresh_tokens SET revoked_at=$2 WHERE client_id=$1 AND revoked_at IS NULL RETURNING family
       ), cut AS (
         UPDATE tokens SET revoked_at=$2 WHERE family IN (SELECT family FROM ended) AND revoked_at IS NULL RETURNING id
       )
       SELECT count(DISTINCT family)::int AS n FROM ended`,
      [clientId, revokedAt],
    );
    return Number(rows[0]?.n ?? 0);
  }

  // ---- project meta ----
  // Same id discipline as the JSON backend: reads treat a malformed id as
  // absent, writes/deletes refuse it (matches JsonStore.metaPath semantics).
  async readMeta(id: string) {
    if (!PROJECT_ID_RE.test(id)) return null;
    const { rows } = await this.pool.query(`SELECT data FROM project_meta WHERE id=$1`, [id]);
    return rows[0] ? (rows[0].data as ProjectMeta) : null;
  }
  async writeMeta(meta: ProjectMeta) {
    if (!PROJECT_ID_RE.test(meta.id)) throw new Error('bad project id');
    await this.pool.query(
      `INSERT INTO project_meta(id,created_at,data) VALUES($1,$2,$3)
       ON CONFLICT(id) DO UPDATE SET data=EXCLUDED.data, created_at=EXCLUDED.created_at`,
      [meta.id, meta.createdAt, jsonb(meta)],
    );
  }
  async deleteMeta(id: string) {
    if (!PROJECT_ID_RE.test(id)) throw new Error('bad project id');
    await this.pool.query(`DELETE FROM project_meta WHERE id=$1`, [id]);
  }
  // One statement: concurrent updates of the row queue on its lock and each
  // sees the list the one before it wrote.
  async addShareEntry(projectId: string, entry: string) {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    const { rows } = await this.pool.query(
      `UPDATE project_meta SET data = jsonb_set(data, '{share}', COALESCE(data->'share', '{}'::jsonb) || jsonb_build_object(
         'mode', COALESCE(data#>>'{share,mode}', 'private'),
         'collaborators', CASE WHEN COALESCE(data#>'{share,collaborators}', '[]'::jsonb) @> jsonb_build_array($2::text)
           THEN COALESCE(data#>'{share,collaborators}', '[]'::jsonb)
           ELSE COALESCE(data#>'{share,collaborators}', '[]'::jsonb) || jsonb_build_array($2::text) END))
       WHERE id=$1 RETURNING id`,
      [projectId, entry],
    );
    return rows.length === 1;
  }
  async updateMeta(id: string, change: (meta: ProjectMeta) => ProjectMeta | null) {
    if (!PROJECT_ID_RE.test(id)) throw new Error('bad project id');
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(`SELECT data FROM project_meta WHERE id=$1 FOR UPDATE`, [id]);
      if (!rows[0]) { await client.query('ROLLBACK'); return null; }
      const next = change(rows[0].data as ProjectMeta);
      if (next) await client.query(`UPDATE project_meta SET data=$2 WHERE id=$1`, [id, jsonb(next)]);
      await client.query('COMMIT');
      return next ?? (rows[0].data as ProjectMeta);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
  async listMeta() {
    const { rows } = await this.pool.query(`SELECT data FROM project_meta ORDER BY created_at DESC`);
    return rows.map((r) => r.data as ProjectMeta);
  }

  // ---- comments ----
  async loadComments(projectId: string) {
    if (!PROJECT_ID_RE.test(projectId)) return [];
    const { rows } = await this.pool.query(`SELECT data FROM comments WHERE project_id=$1`, [projectId]);
    return rows[0] ? (rows[0].data as Comment[]) : [];
  }
  async saveComments(projectId: string, list: Comment[]) {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    await this.pool.query(
      `INSERT INTO comments(project_id,data) VALUES($1,$2)
       ON CONFLICT(project_id) DO UPDATE SET data=EXCLUDED.data`,
      [projectId, jsonb(list)],
    );
  }
  // The row is made first when there is none: FOR UPDATE locks only a row that exists.
  async updateComments(projectId: string, change: (list: Comment[]) => Comment[] | null) {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Held to the end, so a purge waits and then removes what is written here.
      const { rows: project } = await client.query(`SELECT 1 FROM project_meta WHERE id=$1 FOR KEY SHARE`, [projectId]);
      if (!project.length) { await client.query('ROLLBACK'); return false; }
      await client.query(`INSERT INTO comments(project_id,data) VALUES($1,'[]'::jsonb) ON CONFLICT(project_id) DO NOTHING`, [projectId]);
      const { rows } = await client.query(`SELECT data FROM comments WHERE project_id=$1 FOR UPDATE`, [projectId]);
      const next = change(rows[0].data as Comment[]);
      if (!next) { await client.query('ROLLBACK'); return true; }
      await client.query(`UPDATE comments SET data=$2 WHERE project_id=$1`, [projectId, jsonb(next)]);
      await client.query('COMMIT');
      return true;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
  async deleteComments(projectId: string) {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    await this.pool.query(`DELETE FROM comments WHERE project_id=$1`, [projectId]);
  }

  // ---- usage ----
  async getUsageSeconds(userId: string, month: string) {
    const { rows } = await this.pool.query(`SELECT seconds FROM usage WHERE user_id=$1 AND month=$2`, [userId, month]);
    return rows[0] ? Number(rows[0].seconds) : 0;
  }
  async addUsageSeconds(userId: string, month: string, seconds: number) {
    await this.pool.query(
      `INSERT INTO usage(user_id,month,seconds) VALUES($1,$2,$3)
       ON CONFLICT(user_id,month) DO UPDATE SET seconds = usage.seconds + EXCLUDED.seconds`,
      [userId, month, seconds],
    );
  }
  async totalUsageSeconds(month: string) {
    const { rows } = await this.pool.query(`SELECT COALESCE(SUM(seconds),0) AS total FROM usage WHERE month=$1`, [month]);
    return Number(rows[0]?.total ?? 0);
  }

  // ---- agent-review marks ----
  // Same id discipline as project meta: a read treats a malformed id as
  // absent, a write or delete refuses it.
  async getProjectVisit(userId: string, projectId: string, branch: string): Promise<ProjectVisit | null> {
    if (!PROJECT_ID_RE.test(projectId)) return null;
    const { rows } = await this.pool.query(
      `SELECT head, seen_at, prompted_head FROM project_visits WHERE user_id=$1 AND project_id=$2 AND branch=$3`,
      [userId, projectId, branch],
    );
    return rows[0] ? { userId, projectId, branch, head: rows[0].head, at: rows[0].seen_at, promptedHead: rows[0].prompted_head ?? null } : null;
  }
  async listProjectVisitsOf(userId: string): Promise<ProjectVisit[]> {
    const { rows } = await this.pool.query(`SELECT project_id, branch, head, seen_at, prompted_head FROM project_visits WHERE user_id=$1`, [userId]);
    return rows.map((r) => ({ userId, projectId: r.project_id, branch: r.branch, head: r.head, at: r.seen_at, promptedHead: r.prompted_head ?? null }));
  }
  async setProjectVisit(v: ProjectVisit): Promise<void> {
    if (!PROJECT_ID_RE.test(v.projectId)) throw new Error('bad project id');
    await this.pool.query(
      `INSERT INTO project_visits(user_id,project_id,branch,head,seen_at,prompted_head) VALUES($1,$2,$3,$4,$5,$6)
       ON CONFLICT(user_id,project_id,branch) DO UPDATE SET head=EXCLUDED.head, seen_at=EXCLUDED.seen_at, prompted_head=EXCLUDED.prompted_head`,
      [v.userId, v.projectId, v.branch, v.head, v.at, v.promptedHead],
    );
  }
  async deleteProjectVisits(projectId: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    await this.pool.query(`DELETE FROM project_visits WHERE project_id=$1`, [projectId]);
  }
  async listProjectVisitors(projectId: string): Promise<string[]> {
    if (!PROJECT_ID_RE.test(projectId)) return [];
    const { rows } = await this.pool.query(`SELECT DISTINCT user_id FROM project_visits WHERE project_id=$1`, [projectId]);
    return rows.map((r) => r.user_id);
  }
  async deleteProjectVisitsOf(userId: string, projectId: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    await this.pool.query(`DELETE FROM project_visits WHERE user_id=$1 AND project_id=$2`, [userId, projectId]);
  }
  async deleteProjectVisitsAt(projectId: string, branch: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    await this.pool.query(`DELETE FROM project_visits WHERE project_id=$1 AND branch=$2`, [projectId, branch]);
  }

  // ---- project list: opens ----
  // Same id discipline as project meta: a read treats a malformed id as
  // absent, a write or delete refuses it.
  private rowToOpen(r: any): ProjectOpen {
    const tags: string[] = Array.isArray(r.tags) ? r.tags : [];
    return { userId: r.user_id, projectId: r.project_id, at: r.opened_at ?? null, branch: r.branch ?? null, hidden: !!r.hidden, ...(tags.length ? { tags } : {}) };
  }
  async listProjectOpens(userId: string): Promise<ProjectOpen[]> {
    const { rows } = await this.pool.query(`SELECT * FROM project_opens WHERE user_id=$1`, [userId]);
    return rows.map((r) => this.rowToOpen(r));
  }
  async getProjectOpen(userId: string, projectId: string): Promise<ProjectOpen | null> {
    if (!PROJECT_ID_RE.test(projectId)) return null;
    const { rows } = await this.pool.query(`SELECT * FROM project_opens WHERE user_id=$1 AND project_id=$2`, [userId, projectId]);
    return rows[0] ? this.rowToOpen(rows[0]) : null;
  }
  async lastProjectOpens(): Promise<Map<string, string>> {
    const { rows } = await this.pool.query(`SELECT project_id, MAX(opened_at) AS at FROM project_opens WHERE opened_at IS NOT NULL GROUP BY project_id`);
    return new Map(rows.map((r) => [r.project_id, r.at]));
  }
  async setProjectOpen(o: ProjectOpen): Promise<void> {
    if (!PROJECT_ID_RE.test(o.projectId)) throw new Error('bad project id');
    await this.pool.query(
      `INSERT INTO project_opens(user_id,project_id,opened_at,branch,hidden) VALUES($1,$2,$3,$4,$5)
       ON CONFLICT(user_id,project_id) DO UPDATE SET opened_at=EXCLUDED.opened_at, branch=EXCLUDED.branch, hidden=EXCLUDED.hidden`,
      [o.userId, o.projectId, o.at, o.branch, o.hidden],
    );
  }
  async setProjectTags(userId: string, projectId: string, tags: string[]): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    await this.pool.query(
      `INSERT INTO project_opens(user_id,project_id,hidden,tags) VALUES($1,$2,false,$3)
       ON CONFLICT(user_id,project_id) DO UPDATE SET tags=EXCLUDED.tags`,
      [userId, projectId, tags.length ? jsonb(tags) : null],
    );
  }
  async deleteProjectOpen(userId: string, projectId: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    await this.pool.query(`DELETE FROM project_opens WHERE user_id=$1 AND project_id=$2`, [userId, projectId]);
  }
  async resetProjectOpenBranch(projectId: string, branch: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    await this.pool.query(`UPDATE project_opens SET branch='main' WHERE project_id=$1 AND branch=$2`, [projectId, branch]);
  }
  async deleteProjectOpens(projectId: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    await this.pool.query(`DELETE FROM project_opens WHERE project_id=$1`, [projectId]);
  }

  // ---- project list: activity ----
  async listProjectActivity(): Promise<ProjectActivity[]> {
    const { rows } = await this.pool.query(`SELECT project_id, last_edit, compile FROM project_activity`);
    return rows.map((r) => ({ projectId: r.project_id, lastEdit: (r.last_edit as LastEdit | null) ?? null, compile: (r.compile as Record<string, CompileMark>) ?? {} }));
  }
  async setLastEdit(projectId: string, lastEdit: LastEdit): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    await this.pool.query(
      `INSERT INTO project_activity(project_id,last_edit) VALUES($1,$2::jsonb)
       ON CONFLICT(project_id) DO UPDATE SET last_edit=EXCLUDED.last_edit
       WHERE project_activity.last_edit IS NULL OR project_activity.last_edit->>'at' < EXCLUDED.last_edit->>'at'`,
      [projectId, jsonb(lastEdit)],
    );
  }
  async setLastEdits(entries: Array<{ projectId: string; lastEdit: LastEdit }>): Promise<void> {
    for (const { projectId } of entries) if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    for (const { projectId, lastEdit } of entries) await this.setLastEdit(projectId, lastEdit);
  }
  async setCompileMark(projectId: string, branch: string, mark: CompileMark | null): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    if (!mark) {
      await this.pool.query(`UPDATE project_activity SET compile = compile - $2::text WHERE project_id=$1`, [projectId, branch]);
      return;
    }
    // One key merged in place: two branches typesetting at once must not
    // overwrite each other's mark.
    await this.pool.query(
      `INSERT INTO project_activity(project_id,compile) VALUES($1, jsonb_build_object($2::text, $3::jsonb))
       ON CONFLICT(project_id) DO UPDATE SET compile = project_activity.compile || EXCLUDED.compile`,
      [projectId, branch, jsonb(mark)],
    );
  }
  async deleteProjectActivity(projectId: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    await this.pool.query(`DELETE FROM project_activity WHERE project_id=$1`, [projectId]);
  }

  // ---- invitations ----
  private rowToInvitation(r: any): Invitation {
    return {
      id: r.id, projectId: r.project_id, to: r.recipient, invitedBy: r.invited_by, createdAt: r.created_at,
      expiresAt: r.expires_at, status: r.status, respondedAt: r.responded_at ?? null, emailedAt: r.emailed_at ?? null,
    };
  }
  async setInvitation(inv: Invitation): Promise<void> {
    if (!INVITATION_ID_RE.test(inv.id)) throw new Error('bad invitation id');
    if (!PROJECT_ID_RE.test(inv.projectId)) throw new Error('bad project id');
    await this.pool.query(
      `INSERT INTO invitations(id,project_id,recipient,invited_by,created_at,expires_at,status,responded_at,emailed_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT(id) DO UPDATE SET project_id=EXCLUDED.project_id, recipient=EXCLUDED.recipient, invited_by=EXCLUDED.invited_by,
         created_at=EXCLUDED.created_at, expires_at=EXCLUDED.expires_at, status=EXCLUDED.status, responded_at=EXCLUDED.responded_at, emailed_at=EXCLUDED.emailed_at`,
      [inv.id, inv.projectId, inv.to, inv.invitedBy, inv.createdAt, inv.expiresAt, inv.status, inv.respondedAt, inv.emailedAt],
    );
  }
  async getInvitation(id: string): Promise<Invitation | null> {
    if (!INVITATION_ID_RE.test(id)) return null;
    const { rows } = await this.pool.query(`SELECT * FROM invitations WHERE id=$1`, [id]);
    return rows[0] ? this.rowToInvitation(rows[0]) : null;
  }
  async listProjectInvitations(projectId: string): Promise<Invitation[]> {
    const { rows } = await this.pool.query(`SELECT * FROM invitations WHERE project_id=$1 ORDER BY created_at, id`, [projectId]);
    return rows.map((r) => this.rowToInvitation(r));
  }
  async listInvitationsTo(to: string[]): Promise<Invitation[]> {
    if (!to.length) return [];
    const { rows } = await this.pool.query(`SELECT * FROM invitations WHERE recipient = ANY($1::text[]) ORDER BY created_at, id`, [to]);
    return rows.map((r) => this.rowToInvitation(r));
  }
  async settleInvitation(id: string, status: 'accepted' | 'declined' | 'withdrawn', at: string): Promise<boolean> {
    if (!INVITATION_ID_RE.test(id)) return false;
    const { rows } = await this.pool.query(
      `UPDATE invitations SET status=$2, responded_at=$3 WHERE id=$1 AND status='pending' RETURNING id`,
      [id, status, at],
    );
    return rows.length === 1;
  }
  async updatePendingInvitation(id: string, fields: { expiresAt?: string; emailedAt?: string }): Promise<boolean> {
    if (!INVITATION_ID_RE.test(id)) return false;
    const { rows } = await this.pool.query(
      `UPDATE invitations SET expires_at=COALESCE($2, expires_at), emailed_at=COALESCE($3, emailed_at) WHERE id=$1 AND status='pending' RETURNING id`,
      [id, fields.expiresAt ?? null, fields.emailedAt ?? null],
    );
    return rows.length === 1;
  }
  async deleteInvitation(id: string): Promise<void> {
    if (!INVITATION_ID_RE.test(id)) return;
    await this.pool.query(`DELETE FROM invitations WHERE id=$1`, [id]);
  }
  async deleteProjectInvitations(projectId: string): Promise<void> {
    if (!PROJECT_ID_RE.test(projectId)) throw new Error('bad project id');
    await this.pool.query(`DELETE FROM invitations WHERE project_id=$1`, [projectId]);
  }

  // ---- sign-in links ----
  private rowToLink(r: any): SignInLink {
    return { subject: r.subject, userId: r.user_id, provider: r.provider, createdAt: r.created_at };
  }
  async createSignInLink(l: SignInLink) {
    const { rows } = await this.pool.query(
      `INSERT INTO sign_in_links(subject,user_id,provider,created_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING subject`,
      [l.subject, l.userId, l.provider, l.createdAt],
    );
    return rows.length === 1;
  }
  async findSignInLink(subject: string) {
    const { rows } = await this.pool.query(`SELECT * FROM sign_in_links WHERE subject=$1`, [subject]);
    return rows[0] ? this.rowToLink(rows[0]) : null;
  }
  async listSignInLinks(userId: string) {
    const { rows } = await this.pool.query(`SELECT * FROM sign_in_links WHERE user_id=$1 ORDER BY created_at, provider`, [userId]);
    return rows.map((r: any) => this.rowToLink(r));
  }
  async deleteSignInLink(userId: string, provider: string) {
    const { rows } = await this.pool.query(`DELETE FROM sign_in_links WHERE user_id=$1 AND provider=$2 RETURNING subject`, [userId, provider]);
    return rows.length === 1;
  }

  // ---- connections ----
  async getConnection(userId: string, provider: string) {
    const { rows } = await this.pool.query(`SELECT data FROM connections WHERE user_id=$1 AND provider=$2`, [userId, provider]);
    return rows[0] ? (rows[0].data as Record<string, unknown>) : null;
  }
  async setConnection(userId: string, provider: string, data: Record<string, unknown>) {
    await this.pool.query(
      `INSERT INTO connections(user_id,provider,data) VALUES($1,$2,$3)
       ON CONFLICT(user_id,provider) DO UPDATE SET data=EXCLUDED.data`,
      [userId, provider, jsonb(data)],
    );
  }
  async deleteConnection(userId: string, provider: string) {
    await this.pool.query(`DELETE FROM connections WHERE user_id=$1 AND provider=$2`, [userId, provider]);
  }
  async listConnections() {
    const { rows } = await this.pool.query(`SELECT user_id, provider, data FROM connections`);
    return rows.map((r) => ({ userId: String(r.user_id), provider: String(r.provider), data: r.data as Record<string, unknown> }));
  }
  async dropFreed() {
    for (const table of ['connections', 'project_meta']) {
      try { await this.pool.query(`VACUUM FULL ${table}`); } catch (err) {
        console.warn(`[aldine] datastore: the table ${table} could not be rewritten, so earlier readable keys may stand in its free space until it is: ${(err as Error).message}`);
      }
    }
  }
}
