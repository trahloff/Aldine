/**
 * Names for a file written whole (an upload, an AI fix someone applied): the
 * save that holds it names the person, and a file git ignores names nobody.
 * Real routes (Fastify inject) on a throwaway datastore; env is set before
 * any src import.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-upload-names-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS']) delete process.env[k];

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;
const app = Fastify();
await registerRoutes(app);

const person = async (email, name) => {
  const u = await auth.register(email, 'password123', name);
  await db().setEmailPending(u.id, null);
  return { id: u.id, cookie: `aldine_session=${await auth.createSession(u.id)}` };
};
const ada = await person('ada@example.com', 'Ada');
const ben = await person('ben@example.com', 'Ben');
const meta = await store.createProject('Uploads', { '.gitignore': '*.bbl\n', 'a.txt': 'A\n' }, ada.id);
meta.share = { mode: 'private', collaborators: ['ben@example.com'] };
await store.writeMeta(meta);

const put = async (who, file, content) => {
  const res = await app.inject({ method: 'PUT', url: `/api/projects/${meta.id}/file`, headers: { cookie: who.cookie }, payload: { branch: 'main', path: file, content: Buffer.from(content).toString('base64'), encoding: 'base64' } });
  eq(res.statusCode, 200, `${file} is written`);
};
const saved = async () => {
  check((await gitops.autosave(meta.id, 'main')).committed, 'the autosave committed');
  return execFileSync('git', ['log', '-1', '--format=%an|%(trailers:key=Co-authored-by,valueonly)', 'main'], { cwd: store.branchDir(meta.id, 'main'), encoding: 'utf8' }).trim();
};

await put(ben, 'main.bbl', 'refs\n');
eq(gitops.pendingWriters(meta.id, 'main'), [], 'an ignored upload waits for no save');
await put(ada, 'a.txt', 'A2\n');
eq(await saved(), 'Ada|', 'the save names only Ada');

await put(ben, 'data.csv', '1,2\n');
eq(await saved(), 'Ben|', 'a tracked upload is named');

await put(ben, 'data.csv', '3,4\n');
await put(ada, 'a.txt', 'A3\n');
eq(await saved(), 'Ben|Ada <ada@aldine.local>', 'both in one save: both are named');

await put(ben, 'data.csv', '3,4\n');
eq(gitops.pendingWriters(meta.id, 'main'), [], 'the same bytes again name nobody');

await app.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('upload-names: ok');
process.exit(0);
