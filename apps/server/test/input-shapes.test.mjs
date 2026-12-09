/**
 * Values that end up in a URL path, a browser window or an operator's log
 * are checked for shape first: Zotero library and collection, a git host's
 * change-request address, and a sign-up address with a control character.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-input-shapes-'));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['DATABASE_URL', 'REDIS_URL']) delete process.env[k];
process.env.AUTH_ENABLED = '1';

const zotero = await import('../src/zotero.ts');
for (const ok of ['users/7', 'groups/123456']) check(zotero.isLibraryPrefix(ok), `${ok} is a library`);
for (const bad of ['users/7/../keys/x', 'users/', 'keys/abc', 'users/7?x=1', '', 7]) check(!zotero.isLibraryPrefix(bad), `${JSON.stringify(bad)} is not a library`);
for (const ok of ['COLL1', 'B', 'ABCD2345']) check(zotero.isCollectionKey(ok), `${ok} is a collection key`);
for (const bad of ['A/B', '../x', 'A?b', '']) check(!zotero.isCollectionKey(bad), `${JSON.stringify(bad)} is not a collection key`);

const { initDb, closeDb } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
let err = null;
try { await auth.signUp('ann\u001b[31m@example.com', 'long enough password'); } catch (e) { err = e; }
eq(err?.message, 'Enter a valid email address', 'an address with an escape character is refused');
const ok = await auth.signUp('ann@example.com', 'long enough password');
eq(ok.user.email, 'ann@example.com', 'a plain address signs up');
const { webUrlOrEmpty } = await import('../src/routes.ts');
eq(webUrlOrEmpty('https://github.com/a/b/pull/1'), 'https://github.com/a/b/pull/1', 'a host\'s web address passes');
eq(webUrlOrEmpty('javascript:alert(1)'), '', 'anything else does not');
eq(webUrlOrEmpty(undefined), '', 'nor a missing one');
await closeDb?.();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('input-shapes: ok');
