/** A revert can wait for its turn. Whoever lost the right meanwhile, or whose project went to the trash, gets no revert. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-revert-rights-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['DATABASE_URL', 'REDIS_URL', 'SES_FROM', 'SMTP_HOST', 'ALDINE_PUBLIC_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_BASE_PATH', 'ALDINE_TEST_HOOKS']) delete process.env[k];

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const store = await import('../src/store.ts');
const { revertTurns } = await import('../src/ratelimit.ts');
const { registerRoutes } = await import('../src/routes.ts');
const app = (await import('fastify')).default();
await registerRoutes(app);
await app.ready();

const person = async (email, name) => {
  const user = await auth.register(email, 'password123', name);
  await db().setEmailPending(user.id, null);
  return { id: user.id, email, cookie: `${auth.COOKIE}=${await auth.createSession(user.id)}` };
};
const call = (who, method, url, payload) => app.inject({ method, url, headers: { cookie: who.cookie }, ...(payload ? { payload } : {}) });
const ok = async (...a) => { const res = await call(...a); eq(res.statusCode, 200, `${a[1]} ${a[2]}: ${res.body.slice(0, 200)}`); return res.json(); };
const owner = await person('owner@example.com', 'Olive Owner');
const editor = await person('ed@example.org', 'Ed Editor');

async function waiting(meanwhile) {
  const id = (await ok(owner, 'POST', '/api/projects', { name: 'Draft' })).id;
  const meta = await store.readMeta(id);
  meta.share = { collaborators: [editor.email] };
  await store.writeMeta(meta);
  const at = `/api/projects/${id}`;
  const write = async (content) => { await ok(owner, 'PUT', `${at}/file`, { path: 'main.tex', content }); return (await ok(owner, 'POST', `${at}/commit`, { message: 'step' })).hash; };
  await write('The mast was raised in autumn by a team of nine.\n');
  const hash = await write('The mast was put up in autumn by a team of nine.\n');
  const now = 'The mast was quickly put up in late autumn by a team of nine.\n';
  await write(now);
  let free = () => {};
  const held = revertTurns.run('somebody else', () => new Promise((r) => { free = r; }));
  const revert = call(editor, 'POST', `${at}/revert`, { hashes: [hash], partial: true });
  await new Promise((r) => setTimeout(r, 1500));
  await meanwhile(id, at);
  free();
  await held;
  return { res: await revert, text: fs.readFileSync(path.join(store.repoDir(id), 'main.tex'), 'utf8'), now };
}

let r = await waiting(async () => {});
eq(r.res.statusCode, 200, `with the right kept, the revert that waited is carried out: ${r.res.body.slice(0, 200)}`);
check(r.text.includes('raised') && r.text.includes('late autumn'), `the words are back, the typed ones stay: ${r.text}`);

r = await waiting(async (id) => { const m = await store.readMeta(id); m.share.roles = { [editor.email]: 'view' }; await store.writeMeta(m); });
eq(r.res.statusCode, 403, `rights lowered while it waited: ${r.res.body.slice(0, 200)}`);
check(r.res.json().error.includes('your rights in this project were changed'), 'the answer says why');
eq(r.text, r.now, 'and nothing was changed');

r = await waiting(async (_id, at) => { await ok(owner, 'DELETE', at); });
eq(r.res.statusCode, 404, `project moved to the trash while it waited: ${r.res.body.slice(0, 200)}`);
eq(r.text, r.now, 'and nothing was changed there');

await app.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('revert-rights: ok');
process.exit(0);
