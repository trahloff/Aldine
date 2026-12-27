import fs from 'node:fs';
import path from 'node:path';
import type { User } from '../db/types.js';
import { loadSqlite } from '../db/sqlite.js';
import type { ExistingUser } from './people.js';

export const toExisting = (u: User): ExistingUser => ({
  id: u.id, email: u.email?.toLowerCase() ?? null, name: u.name, pending: !!u.emailPending, provider: u.provider ?? null, disabled: !!u.disabledAt,
  commitEmail: u.commitEmail ?? null, further: (u.emails ?? []).filter((e) => !e.pending).map((e) => e.email.toLowerCase()),
});

/** The accounts of an Aldine as they are stored, for a dry run: opening the
 *  datastore the usual way would bring its schema up to date, which is a change. */
export async function readAccounts(kind: 'sqlite' | 'json' | 'postgres', metaRoot: string): Promise<ExistingUser[]> {
  const row = (r: any, further: any[]): ExistingUser => ({
    id: r.id, email: r.email?.toLowerCase() ?? null, name: r.name, pending: !!r.email_pending, provider: r.provider ?? null, disabled: !!r.disabled_at,
    commitEmail: r.commit_email ?? null, further: further.filter((e) => e.user_id === r.id && !e.pending).map((e) => String(e.email).toLowerCase()),
  });
  if (kind === 'json') {
    const file = path.join(metaRoot, 'users.json');
    if (!fs.existsSync(file)) return [];
    const list = JSON.parse(fs.readFileSync(file, 'utf8'));
    return (Array.isArray(list) ? list : Object.values(list)).map((u) => toExisting(u as User));
  }
  if (kind === 'sqlite') {
    const file = path.join(metaRoot, 'aldine.db');
    if (!fs.existsSync(file)) return readAccounts('json', metaRoot);
    const { DatabaseSync } = await loadSqlite();
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      let further: any[] = [];
      try { further = db.prepare('SELECT user_id, email, pending FROM user_emails').all(); } catch { /* an older release */ }
      return db.prepare('SELECT * FROM users').all().map((r) => row(r, further));
    } finally { db.close(); }
  }
  const pg: any = await import('pg');
  const client = new (pg.default?.Client ?? pg.Client)({ connectionString: process.env.DATABASE_URL, options: '-c default_transaction_read_only=on' });
  await client.connect();
  try {
    const has = async (t: string) => !!(await client.query('SELECT to_regclass($1) AS t', [t])).rows[0].t;
    if (!(await has('users'))) return [];
    const further = (await has('user_emails')) ? (await client.query('SELECT user_id, email, pending FROM user_emails')).rows : [];
    return (await client.query('SELECT * FROM users')).rows.map((r: any) => row(r, further));
  } finally { await client.end(); }
}
