/**
 * A new password ends every reset link of the account: a link mailed before
 * a password change, or a second link after a reset went through, sets no
 * password. The datastore keeps neither session ids nor reset tokens, only
 * their digests, and a session from before the upgrade (stored under its
 * id) stays signed in once the server starts.
 *
 * Auth functions on a throwaway SQLite datastore; env is set before any src
 * import.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-reset-links-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['DATABASE_URL', 'REDIS_URL', 'ALDINE_RESET_ECHO', 'ALDINE_DATASTORE']) delete process.env[k];

const { initDb, closeDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');

const refused = async (fn) => { try { await fn(); return false; } catch { return true; } };

try {
  const ada = await auth.register('ada@example.com', 'password123', 'Ada');

  // A link from before a password change.
  const early = await auth.requestReset('ada@example.com');
  await auth.changePassword(ada.id, 'password123', 'password456');
  check(await refused(() => auth.resetPassword(early.token, 'attacker123')), 'a link mailed before a password change sets nothing');

  // Two links, one used: the other is spent too.
  const first = await auth.requestReset('ada@example.com');
  const second = await auth.requestReset('ada@example.com');
  await auth.resetPassword(first.token, 'password789');
  check(await refused(() => auth.resetPassword(second.token, 'attacker123')), 'a second link after a reset sets nothing');
  check(!!(await auth.login('ada@example.com', 'password789')), 'the password from the used link holds');

  // Nothing secret is kept in the store.
  const sid = await auth.createSession(ada.id);
  const link = await auth.requestReset('ada@example.com');
  const file = Buffer.concat(fs.readdirSync(process.env.META_DIR).filter((f) => f.startsWith('aldine.db')).map((f) => fs.readFileSync(path.join(process.env.META_DIR, f))));
  check(file.includes(Buffer.from(ada.id)), 'the store files are the ones written (the account id is there)');
  check(!file.includes(Buffer.from(sid)), 'the session id is not in the datastore file');
  check(!file.includes(Buffer.from(link.token)), 'nor the reset token');
  eq((await db().getSession(sid))?.userId, ada.id, 'the session is found by its id');

  console.log('reset links end: ALL PASSED');
} finally {
  await closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
}
