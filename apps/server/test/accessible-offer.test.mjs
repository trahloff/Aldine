/**
 * Whether the app offers an accessible PDF (GET /api/auth/me, `accessible`):
 * by what the connected compiler says of itself on /health, without waiting
 * for it, and not at all with ALDINE_ACCESSIBLE_PDF=0.
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-accessible-offer-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_BASE_PATH', 'ALDINE_ACCESSIBLE_PDF']) delete process.env[k];

let health = null;
let held = [];
let asked = 0;
const posts = [];
const compiler = http.createServer((req, res) => {
  if (req.method === 'POST') { posts.push(req.url); res.end('{}'); return; }
  if (req.url !== '/health') { res.statusCode = 404; res.end(); return; }
  asked++;
  const answer = () => { res.statusCode = health ? 200 : 503; res.end(JSON.stringify(health)); };
  if (held) held.push(answer); else answer();
});
await new Promise((r) => compiler.listen(0, '127.0.0.1', r));
process.env.COMPILER_URL = `http://127.0.0.1:${compiler.address().port}`;

const { initDb } = await import('../src/db/index.ts');
await initDb();
const { registerRoutes } = await import('../src/routes.ts');
const { compilerInfo } = await import('../src/compile.ts');
const app = (await import('fastify')).default();
await registerRoutes(app);
await app.ready();
const offered = async () => (await app.inject({ method: 'GET', url: '/api/auth/me' })).json().accessible;

const ALL = { pdf: true, lualatex: true, xelatex: true };
const began = Date.now();
eq(await offered(), null, 'not offered before the compiler has said that it can');
check(Date.now() - began < 2000, 'and the page does not wait for the compiler');
await offered();
for (let i = 0; i < 100 && !held.length; i++) await new Promise((f) => setTimeout(f, 10));
eq(asked, 1, 'which is asked once');

const now = Date.now;
let later = 0;
Date.now = () => now() + later;
/** The next answer of the compiler, ten minutes later. */
async function says(h) {
  health = h;
  later += 10 * 60_000;
  await compilerInfo();
  return offered();
}
health = { ok: true, accessible: ALL };
for (const answer of held) answer();
held = null;
await compilerInfo();
eq(await offered(), ALL, 'an image that can do all of it');
eq(await says({ ok: true }), null, 'an older image knows nothing of it: not offered');
eq(await says({ ok: true, accessible: { pdf: false, lualatex: true, xelatex: true } }), { pdf: false, lualatex: true, xelatex: true }, 'without the pdfTeX that records: LuaLaTeX and XeLaTeX only');
eq(await says({ ok: true, accessible: { pdf: 'yes' } }), { pdf: false, lualatex: false, xelatex: false }, 'anything but true is no');
await says({ ok: true, accessible: ALL });
eq(await says(null), ALL, 'while the compiler is away, what it said last holds');

const { id } = (await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Kettles' } })).json();
const before = asked;
later += 10 * 60_000;
process.env.ALDINE_ACCESSIBLE_PDF = '0';
eq(await offered(), null, 'switched off for the server');
const refused = await app.inject({ method: 'POST', url: `/api/projects/${id}/accessible`, payload: { branch: 'main' } });
eq([refused.statusCode, refused.json().error], [409, 'Accessible PDFs are switched off on this server.'], 'and refused in words');
eq([asked, posts], [before, []], 'without a word to the compiler');
process.env.ALDINE_ACCESSIBLE_PDF = '';
check(await offered(), 'an empty value, as compose passes it, leaves it on');

await app.close();
compiler.close();
compiler.closeAllConnections();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('accessible PDF, offered or not: ok');
process.exit(0);
