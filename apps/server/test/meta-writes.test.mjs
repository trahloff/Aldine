/**
 * Saving one thing about a project changes that thing only. Each request
 * below reads the project, and just before it writes, the owner revokes a
 * share link, removes a member and gives another one a narrower role: none
 * of that may come back.
 *
 * Real route table (Fastify inject) on a throwaway datastore; Zotero is a stub.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-meta-writes-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_AUTOCOMMIT_MS = '600000';
for (const k of ['DATABASE_URL', 'REDIS_URL', 'SES_FROM', 'SMTP_HOST', 'ALDINE_PUBLIC_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_BASE_PATH', 'ALDINE_TEST_HOOKS', 'GITLAB_TOKEN']) delete process.env[k];

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const store = await import('../src/store.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;
const app = Fastify();
await registerRoutes(app);
await app.ready();

const user = await auth.register('owner@example.com', 'password123', 'Olive');
await db().setEmailPending(user.id, null);
const cookie = `${auth.COOKIE}=${await auth.createSession(user.id)}`;
const call = (method, url, payload) => app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });

const s = db();
const proto = Object.getPrototypeOf(s);
/** Runs `other` once, right before the next write of a project's metadata. */
const beforeNextWrite = (other) => {
  for (const w of ['writeMeta', 'updateMeta']) {
    s[w] = async (...args) => { delete s.writeMeta; delete s.updateMeta; await other(); return proto[w].apply(s, args); };
  }
};
const zotero = { apiKey: 'key', userId: 1, libraryPrefix: 'users/1', bibFile: 'zotero.bib' };
const link = { provider: 'github', fullName: 'o/r', owner: 'o', repo: 'r', remoteBranch: 'main', cloneUrl: 'https://github.com/o/r.git' };
let n = 0;
async function project(extra = {}, files = { 'main.tex': '\\documentclass{article}\n\\begin{document}x\\end{document}\n', 'other.tex': '\\documentclass{article}\n' }) {
  const meta = await store.createProject(`P${n++}`, files, user.id);
  await store.updateMeta(meta.id, (m) => ({ ...m, ...extra, share: { collaborators: ['gone@example.org', 'stays@example.org'], links: [{ id: 'l1', tokenHash: 'x', role: 'edit', createdAt: m.createdAt }] } }));
  return meta.id;
}
const narrow = (id) => store.updateMeta(id, (m) => ({ ...m, share: { collaborators: ['stays@example.org'], roles: { 'stays@example.org': 'view' }, links: m.share.links.map((l) => ({ ...l, revokedAt: '2026-12-01T00:00:00.000Z' })) } }));

async function saves(what, { extra, files, request, holds }) {
  const id = await project(extra, files);
  let raced = false;
  beforeNextWrite(async () => { raced = true; await narrow(id); });
  const res = await request(id);
  eq([res.statusCode, raced], [200, true], `${what}: saved, with the other change before it (${res.body.slice(0, 200)})`);
  const m = await store.readMeta(id);
  eq([m.share.collaborators, m.share.roles, !!m.share.links[0].revokedAt], [['stays@example.org'], { 'stays@example.org': 'view' }, true], `${what}: the member stays removed, the role narrow and the link revoked`);
  eq(holds(m), true, `${what}: and it is saved`);
}

const api = (id, tail) => `/api/projects/${id}${tail}`;
await saves('project settings', { request: (id) => call('PATCH', api(id, ''), { name: 'New', engine: 'lualatex' }), holds: (m) => m.name === 'New' && m.engine === 'lualatex' });
await saves('autopush', { extra: { remote: link, autopushFailure: { since: 'x', message: 'y' } }, request: (id) => call('POST', api(id, '/remote/autopush'), { enabled: false }), holds: (m) => m.autopush === false && !m.autopushFailure });
await saves('unlinking Zotero', { extra: { zotero }, request: (id) => call('DELETE', api(id, '/zotero')), holds: (m) => !m.zotero });
await saves('reference check consent', { request: (id) => call('POST', api(id, '/references/check/consent'), { consent: true }), holds: (m) => !!m.referenceCheck?.consentedAt });
await saves('renaming the main file', { request: (id) => call('POST', api(id, '/file/rename'), { branch: 'main', from: 'main.tex', to: 'paper.tex' }), holds: (m) => m.rootFile === 'paper.tex' });
await saves('deleting the main file', { request: (id) => call('DELETE', api(id, '/file?branch=main&path=main.tex')), holds: (m) => m.rootFile === 'other.tex' });
await saves('the first .tex of a blank project', { files: {}, request: (id) => call('PUT', api(id, '/file'), { branch: 'main', path: 'first.tex', content: '\\documentclass{article}\n' }), holds: (m) => m.rootFile === 'first.tex' });
await saves('moving to the trash', { request: (id) => call('DELETE', api(id, '')), holds: (m) => !!m.deletedAt });
await saves('restoring', { extra: { deletedAt: '2026-12-01T00:00:00.000Z' }, request: (id) => call('POST', api(id, '/restore'), {}), holds: (m) => !m.deletedAt });
await saves('the share dialog', {
  request: (id) => call('POST', api(id, '/share'), { collaborators: ['gone@example.org', 'stays@example.org'], previous: ['gone@example.org', 'stays@example.org'] }),
  holds: () => true,
});

// ---- Zotero answers slowly: what happened to the project meanwhile stays ----
{
  const realFetch = globalThis.fetch;
  let during = async () => {};
  globalThis.fetch = async (url, init) => {
    if (!String(url).includes('api.zotero.org')) return realFetch(url, init);
    if (String(url).includes('/keys/')) return Response.json({ userID: 1, access: {} });
    if (String(url).endsWith('/groups')) return Response.json([]);
    await during();
    during = async () => {};
    return new Response('@article{a, title={A}}\n', { status: 200, headers: { 'Last-Modified-Version': '7', 'Total-Results': '1' } });
  };
  const sync = (id) => call('POST', api(id, '/zotero/sync'), { branch: 'main', force: true });
  const id = await project({ zotero });
  during = () => narrow(id);
  eq((await sync(id)).statusCode, 200, 'a Zotero sync');
  let m = await store.readMeta(id);
  eq([m.share.collaborators, !!m.share.links[0].revokedAt, m.zotero.lastVersion], [['stays@example.org'], true, 7], 'a Zotero sync keeps the sharing as it was changed meanwhile');
  during = () => store.updateMeta(id, ({ zotero: _, ...rest }) => rest);
  await sync(id);
  m = await store.readMeta(id);
  eq(m.zotero, undefined, 'and a library unlinked meanwhile stays unlinked');

  // Linked to another library while the old one's answer was on its way.
  const old = await project({ zotero: { ...zotero, format: 'biblatex' } });
  const bib = () => fs.readFileSync(path.join(store.repoDir(old), 'zotero.bib'), 'utf8');
  during = async () => {
    during = async () => {};
    const res = await call('POST', api(old, '/zotero/link'), { apiKey: 'key', libraryPrefix: 'groups/2' });
    eq(res.statusCode, 200, `the new library is linked (${res.body})`);
  };
  eq((await sync(old)).json().synced, false, 'the old library is not written any more');
  eq((await store.readMeta(old)).zotero.libraryPrefix, 'groups/2', 'the new link stays');
  check(bib().includes('groups/2'), `and the file holds its library (${bib().slice(0, 80)})`);
  globalThis.fetch = realFetch;
}

// ---- a share save about the links only: whoever accepts meanwhile stays ----
{
  const id = await project();
  beforeNextWrite(() => store.addShareEntry(id, 'new@example.org'));
  eq((await call('POST', api(id, '/share'), { mode: 'private' })).statusCode, 200, 'the links are revoked');
  const m = await store.readMeta(id);
  eq([m.share.collaborators.includes('new@example.org'), m.share.collaborators.length, !!m.share.links[0].revokedAt], [true, 3, true], 'and nobody is dropped');
}

// ---- "Delete forever" beside a restore: a restored project stays ----
for (const [what, extra] of [['in the trash', { deletedAt: '2026-12-01T00:00:00.000Z' }], ['not yet in the trash', {}]]) {
  const id = await project(extra);
  const updateMeta = async (...args) => {
    // In the trash: before anything is written. Otherwise: right after the move there.
    if (extra.deletedAt) { delete s.updateMeta; await store.restoreProject(id); return s.updateMeta(...args); }
    const v = await proto.updateMeta.apply(s, args);
    if (v?.deletedAt) { delete s.updateMeta; await store.restoreProject(id); }
    return v;
  };
  s.updateMeta = updateMeta;
  const res = await call('DELETE', api(id, '?permanent=1'));
  eq(res.statusCode, 409, `${what}: not deleted (${res.body})`);
  const m = await store.readMeta(id);
  eq([m.deletedAt, fs.existsSync(path.join(store.repoDir(id), 'main.tex'))], [undefined, true], `${what}: the project and its files are still there`);
  eq((await call('DELETE', api(id, '?permanent=1'))).statusCode, 200, `${what}: deleting it again works`);
  eq([await db().readMeta(id), fs.existsSync(store.repoDir(id))], [null, false], `${what}: and removes it`);
}
// ---- beside another delete the project is gone, not restored ----
for (const [what, extra, when] of [
  ['in the trash', { deletedAt: '2026-12-01T00:00:00.000Z' }, 'before'],
  ['before the move to the trash', {}, 'before'],
  ['after the move to the trash', {}, 'after'],
]) {
  const id = await project(extra);
  s.updateMeta = async (...args) => {
    delete s.updateMeta;
    if (when === 'before') await store.deleteProject(id);
    const v = await s.updateMeta(...args);
    if (when === 'after') await store.deleteProject(id);
    return v;
  };
  const res = await call('DELETE', api(id, '?permanent=1'));
  eq([res.statusCode, res.json().ok], [200, true], `${what}: deleted by someone else meanwhile (${res.body})`);
}
{
  const id = await project({ deletedAt: '2026-12-01T00:00:00.000Z' });
  await store.claimForPurge(id);
  eq((await call('POST', api(id, '/restore'), {})).statusCode, 404, 'a project being removed cannot be restored');
  check(!(await call('GET', '/api/projects/trash')).json().some((p) => p.id === id), 'and the trash does not offer it');
}

await app.close();
console.log('meta-writes: all assertions passed');
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
