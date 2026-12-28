/**
 * A compiler that cannot keep projects apart, as an administrator reads it:
 * with COMPILE_SANDBOX=auto the projects lie open, with `require` nothing is
 * typeset. The log at start, GET /health and /api/admin/stats say the right
 * one of the two. The real compiler script, on a machine whose kernel check
 * finds no Landlock (a `perl` on PATH that answers 0).
 */
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const compilerJs = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../compiler/server.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-unconfined-words-'));
const bin = path.join(tmp, 'bin');
fs.mkdirSync(bin);
fs.writeFileSync(path.join(bin, 'perl'), '#!/bin/sh\necho 0\n', { mode: 0o755 });
const children = [];
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

async function compiler(mode) {
  const port = await freePort();
  const child = spawn(process.execPath, [compilerJs], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, PORT: String(port), DATA_DIR: path.join(tmp, 'data'), COMPILE_SANDBOX: mode }, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  let log = '';
  child.stderr.on('data', (d) => { log += d; });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
    child.on('exit', (code) => reject(new Error(`the compiler exited early: ${code}\n${log}`)));
    setTimeout(() => reject(new Error(`the compiler did not start\n${log}`)), 60_000).unref();
  });
  return { url: `http://127.0.0.1:${port}`, said: log.split('\n').find((l) => l.includes('keep projects apart') || l.includes('unconfined')) ?? '' };
}

fs.mkdirSync(path.join(tmp, 'data'));
let code = 0;
try {
  if (process.platform !== 'linux') { console.log('unconfined-words: SKIPPED (the check of the kernel is for Linux)'); process.exit(0); }
  const auto = await compiler('auto');
  check(/typesets run unconfined, so a document can read every project/.test(auto.said) && /no Landlock/.test(auto.said), `auto: the log says that projects lie open (${auto.said})`);
  const require_ = await compiler('require');
  check(/nothing is typeset/.test(require_.said) && /no Landlock/.test(require_.said) && !/can read every project/.test(require_.said), `require: the log says that nothing is typeset, and why (${require_.said})`);

  Object.assign(process.env, { DATA_DIR: path.join(tmp, 'app'), META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache'), COMPILER_URL: require_.url });
  for (const k of ['DATABASE_URL', 'REDIS_URL']) delete process.env[k];
  const { initDb } = await import('../src/db/index.ts');
  await initDb();
  const { config } = await import('../src/config.ts');
  const { compilerInfo } = await import('../src/compile.ts');
  const { adminStats } = await import('../src/admin.ts');
  const pick = ({ unconfined, typesetsNothing }) => ({ unconfined, typesetsNothing });
  eq(pick(await adminStats()), { unconfined: 'no Landlock in this kernel or container', typesetsNothing: true }, 'require: administrators are told that nothing is typeset');
  config.compilerUrl = auto.url;
  const now = Date.now;
  Date.now = () => now() + 24 * 3600_000; // past what is remembered of the other one
  eq(pick(await compilerInfo()), { unconfined: 'no Landlock in this kernel or container', typesetsNothing: false }, 'auto: that projects lie open');
  Date.now = now;
  console.log('unconfined-words: ALL PASSED');
} catch (err) { console.error(err); code = 1; } finally {
  for (const c of children) { c.removeAllListeners('exit'); c.kill(); }
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(code);
