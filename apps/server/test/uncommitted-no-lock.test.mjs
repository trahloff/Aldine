/** Asking what is uncommitted, as an open menu does, never locks the index an autosave needs. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-nolock-')));
Object.assign(process.env, { DATA_DIR: path.join(tmp, 'data'), META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache') });
for (const k of ['DATABASE_URL', 'REDIS_URL', 'AUTH_ENABLED']) delete process.env[k];
await (await import('../src/db/index.ts')).initDb();
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');

const { id } = await store.createProject('Index', { 'main.tex': 'One.\n', 'old name.tex': 'Two lines\nof text.\n' });
const dir = store.repoDir(id);
await gitops.commitAll(id, 'main', 'all');
eq(await gitops.uncommittedPaths(id, 'main'), [], 'nothing is uncommitted');
// touched but unchanged: what makes a plain status write the index
const later = new Date(Date.now() + 5000);
fs.utimesSync(path.join(dir, 'main.tex'), later, later);
const index = () => fs.statSync(path.join(dir, '.git', 'index'), { bigint: true }).mtimeNs;
const before = index();
eq(await gitops.uncommittedPaths(id, 'main'), [], 'a touched file is not a change');
check(index() === before, 'the index is not written');

fs.writeFileSync(path.join(dir, 'main.tex'), 'Changed.\n');
fs.writeFileSync(path.join(dir, 'über uns.tex'), 'New.\n');
execFileSync('git', ['mv', 'old name.tex', 'new name.tex'], { cwd: dir });
eq((await gitops.uncommittedPaths(id, 'main')).sort(), ['main.tex', 'new name.tex', 'old name.tex', 'über uns.tex'].sort(), 'changed, new and both names of a renamed file');

console.log('uncommitted-no-lock: all assertions passed');
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
