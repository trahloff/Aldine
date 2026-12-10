/**
 * The onboarding tour's seen-state on the account (User.tour): what a
 * browser may record, and that it comes back with the person's own profile.
 *
 * Env must be set before any src import.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

process.on('unhandledRejection', (e) => { console.error(e); process.exit(1); });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-tour-'));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
delete process.env.DATABASE_URL;
delete process.env.REDIS_URL;

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');

const refused = (v, why) => {
  let msg = null;
  try { auth.cleanTour(v); } catch (err) { msg = err.message; }
  check(msg !== null, `refused: ${why}`);
};
refused(null, 'no record');
refused([], 'an array');
refused({ version: 0, home: 'done', editor: null }, 'version 0');
refused({ version: 1.5, home: 'done', editor: null }, 'a fractional version');
refused({ version: 5000, home: 'done', editor: null }, 'a version from far ahead');
refused({ version: 1, home: 'seen', editor: null }, 'an answer that is not done or skipped');

const ok = auth.cleanTour({ version: 1, home: 'done', at: '1999-01-01T00:00:00.000Z', extra: 'x' });
eq([ok.version, ok.home, ok.editor], [1, 'done', null], 'a missing part is null');
check(ok.at !== '1999-01-01T00:00:00.000Z' && !Number.isNaN(Date.parse(ok.at)), 'the server stamps the time');
check(!('extra' in ok), 'nothing else is stored');

await db().createUser({ id: 'u-tour', email: 'tour@example.com', name: 'Tia', salt: 's', hash: 'h', createdAt: new Date().toISOString() });
check(auth.pub(await db().getUser('u-tour')).tour === undefined, 'a new account has no tour record');
const out = await auth.setTour('u-tour', { version: 1, home: 'skipped', editor: 'skipped' });
eq([out.tour.home, out.tour.editor], ['skipped', 'skipped'], 'setTour returns the profile with the record');
eq((await db().getUser('u-tour')).tour.home, 'skipped', 'the record is stored on the account');

fs.rmSync(tmp, { recursive: true, force: true });
console.log('tour-state: ok');
