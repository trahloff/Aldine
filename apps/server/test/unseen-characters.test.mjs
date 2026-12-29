/**
 * A name with characters nobody sees, which some disks leave out when they
 * compare names, is checked like the name it looks like, on every system.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-unseen-')));
Object.assign(process.env, { DATA_DIR: path.join(tmp, 'data'), META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache') });
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS']) delete process.env[k];
const { default: Fastify } = await import('fastify');
await (await import('../src/db/index.ts')).initDb();
const store = await import('../src/store.ts');
const { registerRoutes } = await import('../src/routes.ts');
const { isHiddenPath } = await import('../src/util.ts');
const { isMarksPath } = await import('../src/presubmission-marks.ts');
const app = Fastify();
await registerRoutes(app);
await app.ready();

for (const c of ['\u200c', '\u200d', '\u200e', '\u202a', '\u206f', '\ufeff']) {
  check(isHiddenPath(`a/.g${c}it/config`) && isHiddenPath(`${c}.git${c}/config`) && isHiddenPath(`.aldine${c}-out/x`), 'a folder of the server');
  check(isMarksPath(`submission${c}.checked`), 'a protected file');
  check(!isHiddenPath(`fami${c}ly.tex`) && !isHiddenPath(`.git${c}ignore`), 'other names stay allowed');
}
const { id } = await store.createProject('Names', { 'main.tex': 'x\n' });
const put = (p) => app.inject({ method: 'PUT', url: `/api/projects/${id}/file`, payload: { branch: 'main', path: p, content: 'x' } });
eq((await put('.git\u200c/config')).statusCode, 403, 'a write is refused');
eq((await put('fami\u200cly.tex')).statusCode, 200, 'and an ordinary one is not');

console.log('unseen-characters: all assertions passed');
await app.close();
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
