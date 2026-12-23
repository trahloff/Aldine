/**
 * Deleting a branch that pages have open. Every read makes sure the branch has
 * its worktree, so one that comes in while the worktree is removed used to put
 * it back, and git refused to delete the branch (409).
 *
 * - Each delete succeeds, whatever is read meanwhile.
 * - Each read answers with the branch or that it is gone, nothing else.
 * - Neither the branch nor a folder of it is left, and the name is free again.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-delete-race-')));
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
  const files = { 'main.tex': '\\documentclass{article}\n' };
  for (let i = 0; i < 40; i++) files[`sections/s${i}.tex`] = `Section ${i}\n`;
  const p = await store.createProject('Race', files);
  const url = `/api/projects/${p.id}`;
  const list = () => app.inject({ method: 'GET', url: `${url}/files?branch=draft` });
  const names = (r) => r.json().files.filter((f) => f.type === 'file').length;
  const whole = names(await app.inject({ method: 'GET', url: `${url}/files?branch=main` }));

  for (let round = 0; round < 12; round++) {
    const made = await app.inject({ method: 'POST', url: `${url}/branches`, payload: { name: 'draft', from: 'main' } });
    eq(made.statusCode, 200, `round ${round}: the name is free (${made.body})`);
    // every other round the pages find no worktree, as after a move to another machine
    if (round % 2) {
      fs.rmSync(store.branchDir(p.id, 'draft'), { recursive: true });
      await store.git(store.repoDir(p.id)).raw(['worktree', 'prune']);
    }
    let deleting = true;
    const seen = [];
    const pages = Array.from({ length: 4 }, async () => { while (deleting) { seen.push(await list()); await new Promise((r) => setTimeout(r, 1)); } });
    await new Promise((r) => setTimeout(r, round));
    const res = await app.inject({ method: 'DELETE', url: `${url}/branches?name=draft` });
    deleting = false;
    await Promise.all(pages);
    eq(res.statusCode, 200, `round ${round}: the branch is deleted (${res.body})`);
    for (const r of seen) check(r.statusCode === 404 || (r.statusCode === 200 && names(r) === whole), `round ${round}: a page gets the whole branch or that it is gone (${r.statusCode} ${r.body.slice(0, 200)})`);
    eq((await list()).statusCode, 404, `round ${round}: the branch is gone afterwards`);
    eq(await gitops.isBranch(p.id, 'draft'), false, `round ${round}: in git too`);
    eq(fs.existsSync(store.branchDir(p.id, 'draft')), false, `round ${round}: and no folder of it is left`);
  }
  console.log('branch-delete-race: OK');
} finally {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
