/**
 * Writing to a branch that was deleted meanwhile answers that the branch no
 * longer exists, on every route that writes, never git's own text.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-branch-gone-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.COMPILER_URL = 'http://127.0.0.1:9';
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL']) delete process.env[k];

const { default: Fastify } = await import('fastify');
const { initDb } = await import('../src/db/index.ts');
await initDb();
const { registerRoutes } = await import('../src/routes.ts');
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();

try {
  const p = await store.createProject('Gone', { 'main.tex': '\\documentclass{article}\n', 'refs.bib': '@book{a, title={b}}\n' });
  await gitops.createBranch(p.id, 'draft', 'main');
  await gitops.deleteBranch(p.id, 'draft');
  const on = { branch: 'draft' };
  const gone = /^The branch draft no longer exists\./;
  for (const [method, url, payload] of [
    ['PUT', '/file', { ...on, path: 'fig.png', content: 'aGk=', encoding: 'base64' }],
    ['POST', '/file/rename', { ...on, from: 'main.tex', to: 'paper.tex' }],
    ['DELETE', '/file?branch=draft&path=main.tex'],
    ['POST', '/commit', { ...on, message: 'm' }],
    ['POST', '/revert', { ...on, hashes: ['abcdef1'] }],
    ['POST', '/merge', { from: 'main', into: 'draft' }],
    ['POST', '/comments', { ...on, file: 'main.tex', anchor: { from: 0, to: 1, quote: 'x' }, body: 'c' }],
    ['POST', '/compile', on],
    ['DELETE', '/branches?name=draft'],
    ['GET', '/branches/unmerged?name=draft'],
  ]) {
    const res = await app.inject({ method, url: `/api/projects/${p.id}${url}`, payload });
    const body = res.json();
    check(res.statusCode === 404 || res.statusCode === 409, `${method} ${url} is refused (${res.statusCode})`);
    // without the server's error handler Fastify puts the sentence in `message`
    check([body.error, body.message].some((m) => gone.test(m ?? '')), `${method} ${url} says the branch is gone (got ${res.body})`);
    check(!/fatal|error:/.test(res.body), `${method} ${url} shows no git text (got ${res.body})`);
  }
  let late = null;
  try { store.writeFile(p.id, 'draft', 'late.tex', 'x'); } catch (err) { late = err; }
  check(gone.test(late?.message ?? ''), 'a write that was already under way says the same');
  eq(fs.existsSync(store.branchDir(p.id, 'draft')), false, 'and nothing brings its folder back');
  console.log('branch-gone: OK');
} finally {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
