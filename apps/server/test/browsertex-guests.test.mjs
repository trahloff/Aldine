/**
 * Guests on a server that hands out TeX (ALDINE_TYPESET=browser): a guest's
 * own browser typesets, so they are given the build, on-demand packages and
 * a snapshot of their project, and never a publish or a waiting run: the PDF
 * the branch shows is not theirs to change. Someone with no session and no
 * guest entry gets none of it. With ALDINE_BROWSER_GUEST_TYPESET=0 a guest
 * gets none of it either, and sees the PDFs the others publish.
 *
 * Runs itself a second time with the setting off. Real routes (Fastify
 * inject) on a throwaway datastore.
 */
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from './assert.mjs';

const off = process.env.ALDINE_BROWSER_GUEST_TYPESET === '0';
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-browsertex-guests-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_AUTOCOMMIT_MS = '600000';
process.env.ALDINE_TYPESET = 'browser';
process.env.ALDINE_TEXLIVE_ONDEMAND = '0';
process.env.COMPILER_URL = 'http://127.0.0.1:9';
for (const k of ['DATABASE_URL', 'REDIS_URL', 'SES_FROM', 'SMTP_HOST', 'ALDINE_PUBLIC_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_BASE_PATH', 'ALDINE_TEST_HOOKS', 'ALDINE_MCP_TOKEN']) delete process.env[k];

// A one-file "build", baked, so no download happens.
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const baked = path.join(tmp, 'baked');
fs.mkdirSync(path.join(baked, 't1'), { recursive: true });
const files = { 'busytex_worker.js': 'w', 'busytex.wasm': 'wasm', 'tl.js': 'js', 'tl.data': 'data', 'LICENSE': 'agpl' };
for (const [k, v] of Object.entries(files)) fs.writeFileSync(path.join(baked, 't1', k), v);
fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify({
  version: 't1', texlive: '2026', baseUrl: 'http://127.0.0.1:9/',
  files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, { sha256: sha(v), size: v.length }])),
  core: ['busytex_worker.js', 'busytex.wasm'], profiles: { recommended: ['tl.js', 'tl.data'] }, biber: [], licenses: ['LICENSE'],
}));
process.env.ALDINE_BROWSER_TEX_MANIFEST = path.join(tmp, 'manifest.json');
process.env.ALDINE_BROWSER_TEX_DIR = baked;

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const store = await import('../src/store.ts');
const { GUEST_COOKIE } = await import('../src/guest.ts');
const { browserTexAssets } = await import('../src/browsertex/build.ts');
const { encodeBundle, BUNDLE_TYPE } = await import('../src/browsertex/bundle.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;
await browserTexAssets().ready();
const app = Fastify();
await registerRoutes(app);
await app.ready();

const call = (method, url, cookie, payload, headers = {}) => app.inject({ method, url, headers: { ...(cookie ? { cookie } : {}), ...headers }, ...(payload ? { payload } : {}) });

try {
  const user = await auth.register('alice@example.com', 'password123', 'Alice');
  await db().setEmailPending(user.id, null);
  const alice = `${auth.COOKIE}=${await auth.createSession(user.id)}`;
  const p = await store.createProject('Guests', { 'main.tex': '\\documentclass{article}\\begin{document}x\\end{document}\n' }, user.id);
  const made = await call('POST', `/api/projects/${p.id}/links`, alice, { role: 'edit', guests: true });
  eq(made.statusCode, 200, `the owner makes a link for guests (${made.body.slice(0, 200)})`);
  const joined = await call('POST', '/api/share-links/guest', null, { project: p.id, token: made.json().link.token, name: 'Gwen' });
  eq(joined.statusCode, 200, `a guest joins (${joined.body.slice(0, 200)})`);
  const gwen = [joined.headers['set-cookie']].flat().find((c) => c?.startsWith(`${GUEST_COOKIE}=`)).split(';')[0];
  const status = async (method, url, cookie, payload, headers) => (await call(method, url, cookie, payload, headers)).statusCode;
  const publish = (cookie) => status('POST', `/api/projects/${p.id}/compile/publish`, cookie,
    encodeBundle([['meta', Buffer.from(JSON.stringify({ branch: 'main', rootFile: 'main.tex', exitCode: 0 }))], ['pdf', Buffer.from('%PDF-1.5\n')]]), { 'content-type': BUNDLE_TYPE });

  const tex = off ? 401 : 200;
  eq(await status('GET', '/api/typeset', gwen), tex, 'how the server typesets');
  eq(await status('GET', '/browser-tex/t1/busytex.wasm', gwen), tex, 'the build');
  eq(await status('GET', `/api/projects/${p.id}/compile/snapshot?branch=main`, gwen), off ? 403 : 200, 'a snapshot of their project');
  // Whatever the setting: the branch's PDF is not a guest's to change.
  eq(await publish(gwen), 403, 'a guest publishes nothing');
  eq(await status('POST', `/api/projects/${p.id}/compile/jobs/claim`, gwen, { branch: 'main' }), 403, 'and takes no waiting run');
  eq(await status('POST', `/api/projects/${p.id}/compile`, gwen, { branch: 'main' }), 403, 'nor asks the server for one');
  eq((await call('GET', `/api/projects/${p.id}/compile-status?branch=main`, gwen)).json().result, null, 'the branch shows no run of theirs');
  // Nobody at all is no guest.
  eq(await status('GET', '/api/typeset', null), 401, 'no session, no guest entry: no TeX');
  eq(await status('GET', '/browser-tex/t1/busytex.wasm', null), 401, 'nor the build');
  eq(await status('GET', '/api/typeset', `${GUEST_COOKIE}=d1~${p.id}.x.y.z`), 401, 'nor with a guest cookie nobody signed');
  // The link turned off ends it.
  eq(await status('DELETE', `/api/projects/${p.id}/links/${made.json().link.id}`, alice), 200, 'the owner turns the link off');
  eq(await status('GET', '/browser-tex/t1/busytex.wasm', gwen), 401, 'and the guest gets no more of the build');
  eq(await publish(alice), 200, 'the owner publishes as ever');

  console.log(`browsertex-guests (${off ? 'setting off' : 'default'}): all checks passed`);
} finally {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (!off) {
  const again = spawnSync(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url)], { env: { ...process.env, ALDINE_BROWSER_GUEST_TYPESET: '0' }, stdio: 'inherit' });
  if (again.status !== 0) process.exit(again.status ?? 1);
}
process.exit(0);
