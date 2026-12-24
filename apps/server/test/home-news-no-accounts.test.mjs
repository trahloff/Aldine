/** Without accounts there is nobody whose last look could be kept: the project list tells of no news, like the line over the editor. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-home-news-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_BASE_PATH', 'ALDINE_DATASTORE']) delete process.env[k];

const { initDb } = await import('../src/db/index.ts');
await initDb();
const { registerRoutes } = await import('../src/routes.ts');
const app = (await import('fastify')).default();
await registerRoutes(app);
await app.ready();

const { id } = (await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Shared', files: { 'main.tex': 'One.\n' } } })).json();
await app.inject({ method: 'POST', url: `/api/projects/${id}/since-visit/seen`, payload: { branch: 'main' } });
const said = await app.inject({ method: 'POST', url: `/api/projects/${id}/comments`, payload: { branch: 'main', file: 'main.tex', anchor: { from: 0, to: 4, quote: 'One.' }, body: 'Why?', author: 'Ben' } });
eq(said.statusCode, 200, said.body);
const res = await app.inject({ method: 'GET', url: '/api/projects' });
eq([res.statusCode, res.json().map((p) => [p.id, p.news])], [200, [[id, null]]], 'the list works and has no news');

await app.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('home-news-no-accounts: ok');
process.exit(0);
