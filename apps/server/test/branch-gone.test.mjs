/**
 * Writing to a branch that was deleted meanwhile answers that the branch no
 * longer exists, on every route that writes, never git's own text. A branch
 * that is there is never called gone because git failed for another reason.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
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
const { latePush } = await import('../src/pull.ts');
const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();

try {
  const p = await store.createProject('Gone', { 'main.tex': '\\documentclass{article}\n', 'refs.bib': '@book{a, title={b}}\n' });
  await gitops.createBranch(p.id, 'draft', 'main');
  const config = (...args) => execFileSync('git', ['config', '--local', ...args], { cwd: store.repoDir(p.id), encoding: 'utf8' });
  for (const b of ['draft', 'draft2']) config(`branch.${b}.description`, 'Set by hand');
  await gitops.deleteBranch(p.id, 'draft');
  // simple-git warns of config keys it does not know, with their names, and refuses some
  const said = [];
  const hear = (w) => { if (/config/i.test(`${w.code} ${w.message}`)) said.push(w.message); };
  process.on('warning', hear);
  for (const b of ['plain', 'core.sshCommand']) {
    await gitops.createBranch(p.id, b, 'main');
    config(`branch.${b}.description`, 'Set by hand');
    await gitops.deleteBranch(p.id, b);
  }
  await new Promise((r) => setImmediate(r));
  process.off('warning', hear);
  eq(said, [], 'no name of a branch is logged with a warning');
  check(!/branch\.(plain|core)/.test(config('--list')), 'whatever the branch is called, its section goes');
  eq(config('--name-only', '--get-regexp', '^branch\\.draft').trim(), 'branch.draft2.description', 'what someone set for the branch in git goes with it, and nothing else does');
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

  // ---- the branch is there, its worktree is not, and git fails ----
  const gitDir = path.join(store.repoDir(p.id), '.git');
  const broken = {
    'a broken config': () => { const f = path.join(gitDir, 'config'), was = fs.readFileSync(f); fs.appendFileSync(f, '\n[broken'); return () => fs.writeFileSync(f, was); },
    'no access': () => { fs.chmodSync(gitDir, 0); return () => fs.chmodSync(gitDir, 0o755); },
    'git that cannot start': () => { const was = process.env.PATH; process.env.PATH = '/nonexistent'; return () => { process.env.PATH = was; }; },
  };
  if (process.getuid?.() === 0) delete broken['no access']; // root reads everything
  await gitops.createBranch(p.id, 'side', 'main');
  fs.rmSync(store.branchDir(p.id, 'side'), { recursive: true });
  await store.git(store.repoDir(p.id)).raw(['worktree', 'prune']);
  const put = () => app.inject({ method: 'PUT', url: `/api/projects/${p.id}/file`, payload: { branch: 'side', path: 'u.tex', content: 'x' } });
  const failure = (promise) => promise.then((v) => `answered ${JSON.stringify(v)}`, (err) => err);
  for (const [what, breakIt] of Object.entries(broken)) {
    const repair = breakIt();
    let res, asked;
    try {
      res = [await put(), await app.inject({ method: 'GET', url: `/api/projects/${p.id}/branches/unmerged?name=side` })];
      asked = [await failure(gitops.isBranch(p.id, 'side')), await failure(latePush(p.id, 'side'))];
    } finally { repair(); }
    for (const r of res) {
      eq(r.statusCode, 500, `${what} is a failure (${r.body})`);
      check(!/no longer exists|No such branch/.test(r.body), `${what} does not make the branch gone (got ${r.body})`);
    }
    check(asked[0] instanceof Error, `${what}: whether there is a branch stays open (${asked[0]})`);
    check(asked[1] instanceof Error, `${what}: a late push is not reported as done (${asked[1]})`);
  }
  eq(await latePush(p.id, 'side'), 'failed', 'a branch that is there was not pushed');
  eq(await latePush(p.id, 'draft'), 'pushed', 'one that went was');
  const again = await put();
  eq(again.statusCode, 200, `and the branch works again once git does (${again.body})`);
  console.log('branch-gone: OK');
} finally {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
