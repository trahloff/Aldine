/**
 * The start after a server was killed in a pull that people typed during: git
 * left half files and a note, the typing is put aside, and another document has
 * a save that never got to its file. The pull is taken back first and the
 * typing put in after it. While the git of the killed server still runs, the
 * project stays shut: not opened, not written, and the server starts and stops
 * without waiting for it.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import * as Y from 'yjs';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-take-back-')));
Object.assign(process.env, { DATA_DIR: `${tmp}/data`, META_DIR: `${tmp}/meta`, CACHE_DIR: `${tmp}/cache`, ALDINE_AUTOCOMMIT_MS: '600000' });
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN']) delete process.env[k];
await (await import('../src/db/index.ts')).initDb();
const store = await import('../src/store.ts');
const collab = await import('../src/collab.ts');
const pull = await import('../src/pull.ts');
const { rewriting, branchesSettled } = await import('../src/rewriting.ts');
const { trashProject } = await import('../src/trash.ts');
const { writeSaveRecord } = await import('../src/unfinishedSaves.ts');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 60_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (await fn()) return true; return false; };
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=Kim', '-c', 'user.email=kim@example.org', ...a], { cwd, stdio: 'pipe' }).toString().trim();
const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex');
const paper = Array.from({ length: 20 }, (_, i) => `Line ${i}.`).join('\n') + '\n';
const yjs = path.join(tmp, 'meta', 'yjs'), notes = path.join(tmp, 'meta', 'running-pulls');

/** A project as the kill left it. */
async function killed() {
  const { id } = await store.createProject('Killed', { 'main.tex': paper, 'b.tex': paper });
  const dir = store.repoDir(id);
  const put = (f, s) => fs.writeFileSync(path.join(dir, f), s);
  git(dir, 'add', '-A');
  if (git(dir, 'status', '--porcelain')) git(dir, 'commit', '-qm', 'all');
  const from = git(dir, 'rev-parse', 'main');
  put('main.tex', paper.replace('Line 15.', 'PUSHED.')); put('new.tex', 'New.\n');
  git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'theirs');
  const target = git(dir, 'rev-parse', 'main');
  git(dir, 'reset', '-q', '--hard', from);
  fs.mkdirSync(notes, { recursive: true }); fs.mkdirSync(yjs, { recursive: true });
  fs.writeFileSync(path.join(notes, `${id}.json`), JSON.stringify({ from, target }));
  put('main.tex', 'Line'); put('new.tex', 'Ne');
  const at = (f, ext) => path.join(yjs, `${sha1(collab.docName(id, 'main', f))}.${ext}`);
  const doc = new Y.Doc(); const text = doc.getText('content');
  text.insert(0, paper);
  const before = Y.encodeStateAsUpdate(doc);
  text.insert(0, 'TYPED ');
  const after = Y.encodeStateAsUpdate(doc);
  fs.writeFileSync(at('main.tex', 'ybin'), before);
  fs.writeFileSync(at('main.tex', 'typed'), Buffer.concat([Buffer.from(`${collab.docName(id, 'main', 'main.tex')}\n`), after]));
  fs.writeFileSync(at('b.tex', 'ybin'), after);
  writeSaveRecord(at('b.tex', 'saving'), { name: collab.docName(id, 'main', 'b.tex'), states: [sha1(after)], base: Buffer.from(paper) });
  const read = (f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return null; } };
  return { id, dir, files: () => ['main.tex', 'b.tex', 'new.tex'].map(read), aside: () => fs.readdirSync(yjs).filter((f) => !f.endsWith('.ybin')) };
}
/** As index.ts does it. */
async function start(wait) { await pull.finishPulls(undefined, wait); collab.recoverTyped(); collab.finishSaves(); }
const good = [`TYPED ${paper}`, `TYPED ${paper}`, null];
const index = fs.readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
check(/await finishPulls\([\s\S]*?\nrecoverTyped\(\);\nfinishSaves\(\);\n[\s\S]*app\.listen/.test(index), 'the server starts in this order');

try {
  {
    const p = await killed();
    await start();
    eq(p.files(), good, 'the pull is taken back and all typing is there');
    eq([p.aside(), fs.readdirSync(notes)], [[], []], 'nothing is left to do');
    await start();
    eq(p.files(), good, 'a second start changes nothing');
  }
  {
    const p = await killed(), other = await killed();
    const half = p.files();
    const old = spawn('git', ['hash-object', '--stdin'], { cwd: p.dir, stdio: ['pipe', 'ignore', 'ignore'] });
    await sleep(500);
    await start(300);
    eq(p.files(), half, 'nothing touches the project while the old git runs');
    eq(p.aside().length, 2, 'and the typing stays aside');
    eq(other.files(), good, 'another project is ready');
    check(rewriting(p.id), 'the project counts as in a pull');
    let conn;
    const opening = collab.hocuspocus.openDirectConnection(collab.docName(p.id, 'main', 'main.tex'), {}).then((c) => { conn = c; });
    let refused; try { await store.writeFile(p.id, 'main', 'b.tex', 'x'); } catch (e) { refused = e; }
    eq(refused?.statusCode, 503, 'a write is refused');
    await sleep(700);
    check(!conn, 'a document does not open');
    eq(await Promise.race([branchesSettled().then(() => 'stops'), sleep(2000)]), 'stops', 'a stop of the server does not wait for it');
    old.stdin.end();
    check(await until(() => conn), 'it opens once that git ended');
    await opening;
    eq(conn.document.getText('content').toString(), good[0], 'with the typing');
    eq(p.files(), good, 'and whole files');
    eq([p.aside(), fs.readdirSync(notes)], [[], []], 'nothing is left to do');
  }
  {
    const p = await killed();
    const old = spawn('git', ['hash-object', '--stdin'], { cwd: p.dir, stdio: ['pipe', 'ignore', 'ignore'] });
    await sleep(500);
    await start(300);
    const half = p.files();
    await trashProject(await store.readMeta(p.id));
    eq(p.files(), half, 'moving it to the trash touches none of its files while the old git runs');
    old.stdin.end();
    await branchesSettled(p.id);
    await store.restoreProject(p.id);
    eq(p.files(), good, 'and restored later it is whole, with the typing');
  }
  console.log('take-back-typed: all assertions passed');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
process.exit(0);
