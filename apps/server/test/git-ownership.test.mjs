/**
 * git's "dubious ownership" refusal (gitownership.ts):
 *  - is logged once per repository, naming the fix
 *  - still fails the command, as every other git error does
 *  - a real git failure through store.git still rejects with git's message
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-git-ownership-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL']) delete process.env[k];
const { gitErrors } = await import('../src/gitownership.ts');
const store = await import('../src/store.ts');

const refusal = {
  exitCode: 128,
  stdOut: [],
  stdErr: [Buffer.from("fatal: detected dubious ownership in repository at '/data/projects/p'\n")],
};
const lines = [];
const handler = gitErrors('/data/projects/p', (l) => lines.push(l));
const out = handler(undefined, refusal);
check(Buffer.isBuffer(out) && out.toString().includes('dubious ownership'), 'the refusal still fails the command');
eq(lines.length, 1, 'and is logged');
check(/chown -R \d+:0 /.test(lines[0]) && lines[0].includes('Unprivileged containers'), `the log line names the fix (${lines[0]})`);
handler(undefined, refusal);
eq(lines.length, 1, 'once per repository');
const lines2 = [];
const given = new Error('fatal: detected dubious ownership');
eq(gitErrors('/data/projects/q', (l) => lines2.push(l))(given, refusal), given, 'a failure simple-git already made is passed on');
eq(lines2.length, 1, 'and logged as well');
eq(handler(undefined, { exitCode: 0, stdOut: [], stdErr: [Buffer.from('warning: x')] }), undefined, 'a success with stderr output is a success');
eq(handler(undefined, { exitCode: 1, stdOut: [], stdErr: [] }), undefined, 'a nonzero exit without stderr is a success, as simple-git has it');

const dir = path.join(tmp, 'notarepo');
fs.mkdirSync(dir);
fs.writeFileSync(path.join(dir, '.git'), 'gitdir: /nonexistent\n');
let err;
try { await store.git(dir).raw(['status']); } catch (e) { err = e; }
check(err && /not a git repository|gitdir|gitfile|valid repository/i.test(err.message), `an ordinary git failure still rejects with git's message (got ${err?.message})`);

fs.rmSync(tmp, { recursive: true, force: true });
console.log('git-ownership: ok');
