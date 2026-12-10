/**
 * Importing from a git host is bounded like a ZIP import (repoimport.ts):
 *  - a repository within the limit clones and reports its size
 *  - one over the limit stops with ImportTooLargeError, also when git is
 *    still writing, and the route's cleanup leaves no directory behind
 *  - a remote that never answers stops at the deadline, git killed
 *  - the default limit is the ZIP import's unpacked allowance
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-import-repo-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_IMPORT_MAX_MB']) delete process.env[k];
// The stalled remote below listens on loopback, which the git-host guard refuses.
process.env.ALDINE_PRIVATE_GIT_HOSTS = '127.0.0.1';
const store = await import('../src/store.ts');
const { cloneWithinLimits, ImportTooLargeError, ImportTimeoutError, IMPORT_CLONE_TIMEOUT_MS } = await import('../src/repoimport.ts');
const { IMPORT_LIMIT } = await import('../src/importlimit.ts');

const MB = 1024 * 1024;
const sh = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });
function bareRepo(name, files) {
  const work = path.join(tmp, `${name}-work`);
  fs.mkdirSync(work);
  sh(work, 'init', '-q', '-b', 'main');
  for (const [f, c] of Object.entries(files)) fs.writeFileSync(path.join(work, f), c);
  sh(work, 'add', '.');
  sh(work, '-c', 'user.name=T', '-c', 'user.email=t@x', 'commit', '-qm', 'init');
  const bare = path.join(tmp, `${name}.git`);
  sh(tmp, 'clone', '-q', '--bare', work, bare);
  return `file://${bare}`;
}

try {
  eq(IMPORT_LIMIT.unpackedBytes, 200 * MB, 'the default cap is the ZIP import unpacked allowance');
  check(IMPORT_CLONE_TIMEOUT_MS >= 60_000, 'the default deadline leaves a slow host time');

  // ---- within the limit ----
  const small = bareRepo('small', { 'main.tex': '\\documentclass{article}\\begin{document}Hi\\end{document}\n' });
  const ok = await cloneWithinLimits('imp00001', small, { maxBytes: 5 * MB });
  eq(ok.remoteBranch, 'main', 'the clone reports its branch');
  check(ok.bytes > 0 && ok.bytes < 5 * MB, `the clone reports its size (${ok.bytes})`);
  check(fs.existsSync(path.join(store.repoDir('imp00001'), 'main.tex')), 'the files are there');

  // ---- over the limit: 3 MB of incompressible data against a 1 MB cap ----
  const big = bareRepo('big', { 'main.tex': 'x\n', 'noise.bin': crypto.randomBytes(3 * MB) });
  let err = null;
  try { await cloneWithinLimits('imp00002', big, { maxBytes: 1 * MB, pollMs: 20 }); } catch (e) { err = e; }
  check(err instanceof ImportTooLargeError, `an oversized repository is refused (got ${err?.message})`);
  check(/1 MB/.test(err.message), 'the message names the limit');
  fs.rmSync(store.repoDir('imp00002'), { recursive: true, force: true }); // what the import route does
  check(!fs.existsSync(store.repoDir('imp00002')), 'nothing is left behind');

  // ---- a remote that never answers ----
  const sockets = new Set();
  const stall = http.createServer(() => { /* never answers */ });
  stall.on('connection', (s) => sockets.add(s));
  await new Promise((r) => stall.listen(0, '127.0.0.1', r));
  const started = Date.now();
  err = null;
  try { await cloneWithinLimits('imp00003', `http://127.0.0.1:${stall.address().port}/stall.git`, { timeoutMs: 1500 }); } catch (e) { err = e; }
  const took = Date.now() - started;
  check(err instanceof ImportTimeoutError, `a stalled remote stops at the deadline (got ${err?.message})`);
  check(took < 10_000, `and promptly (${took} ms)`);
  for (const s of sockets) s.destroy();
  stall.close();
  fs.rmSync(store.repoDir('imp00003'), { recursive: true, force: true });
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('import-repo-limits: ok');
