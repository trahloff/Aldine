/**
 * The way back to Overleaf: after a move and some work, one command writes
 * every project as a ZIP that Overleaf's upload takes (its rules for names,
 * skipped files and the main document are in overleaf/back.ts), tells what is
 * as it came from what was changed, and lists what a ZIP cannot carry.
 * Nothing in Aldine changes. Run as an administrator runs it.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';
import { FakeOverleaf, newOid } from './overleaf-fixture.mjs';
import { unzip } from '../src/unzip.ts';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-overleaf-back-')));
const env = { ...process.env, AUTH_ENABLED: '1', DATA_DIR: path.join(tmp, 'data'), META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache'), DATABASE_URL: '', ALDINE_DATASTORE: '', OIDC_ISSUER: '' };
const tsx = fileURLToPath(import.meta.resolve('tsx/cli'));
const run = (what, ...args) => { const r = spawnSync(process.execPath, [tsx, fileURLToPath(new URL(`../src/cli/${what}.ts`, import.meta.url)), ...args], { env, encoding: 'utf8' }); return { code: r.status, out: r.stdout, err: r.stderr }; };
const snapshot = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !/aldine\.db-(shm|wal)$/.test(e.name)).map((e) => { const f = path.join(e.parentPath, e.name); return [path.relative(dir, f), crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex')]; }).sort());

const DOC = '\\documentclass{article}\n\\begin{document}\nHello.\n\\end{document}\n';
const o = new FakeOverleaf(path.join(tmp, 'overleaf'));
const ada = o.user('ada@example.org', 'Ada', 'Lovelace');
const ben = o.user('ben@example.org', 'Ben', 'Bitdiddle');
const same = o.project(ada, 'Same', { docs: { 'main.tex': DOC } });
const work = o.project(ada, 'Paper: one/two', { docs: { 'thesis.tex': DOC, 'a.tex': DOC, 'chapters/b.tex': 'B' }, files: { 'fig/plot.png': Buffer.from([0x89, 0x50, 0, 255]) }, root: 'thesis.tex', more: { compiler: 'xelatex', collaberator_refs: [o.db.users[1]._id] } });
const thread = o.thread(work.id, [[ben, 'Is this right?', '2023-05-01T10:00:00.000Z'], [ada, 'Yes.', '2023-05-01T11:00:00.000Z']]);
work.doc('thesis.tex').ranges = { comments: [{ id: thread.thread_id, op: { c: 'Hello', p: DOC.indexOf('Hello'), t: thread.thread_id } }], changes: [{ id: 'c1', op: { d: 'gone ', p: DOC.indexOf('Hello') }, metadata: { user_id: ada, ts: new Date('2023-05-01T12:00:00Z') } }] };
const bens = o.project(ben, 'Same', { docs: { 'main.tex': 'x' } });
o.project(ben, '论'.repeat(200), { docs: { 'main.tex': 'x' } }); // more bytes than a file name may have
o.db.projectInvites.push({ _id: newOid(), email: 'cleo@example.org', projectId: work.project._id, sendingUserId: work.project.owner_ref, privileges: 'readOnly', createdAt: new Date(), expires: new Date(Date.now() + 864e5) });
o.dump();
eq(run('overleaf-import', 'move', '--from', o.dir).code, 0, 'moved');

const states = path.join(env.META_DIR, 'overleaf-import');
const id = (p) => JSON.parse(fs.readFileSync(path.join(states, fs.readdirSync(states)[0], 'projects', `${p.id}.json`), 'utf8')).id;
const dir = path.join(env.DATA_DIR, 'projects', id(work));
const put = (f, data) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), data); };
put('chapters/b.tex', 'B changed');
put('refs.bbl', 'left out');
put('.gitignore', '*.x');
put('.latexmkrc', '$x = 1;');
put(' odd*name.tex', 'odd');
put('constructor', 'reserved');
put('emoji.tex', 'smile 😀');
put('latin.tex', Buffer.from([0x63, 0x61, 0x66, 0xe9]));

const before = snapshot(tmp);
const out = path.join(tmp, 'out');
fs.mkdirSync(out);
const r = run('overleaf-export', '--to', out);
eq(r.code, 0, r.err);
check(/4 projects,/.test(r.out) && /1 changed or made in Aldine/.test(r.out) && /3 as they came/.test(r.out), r.out);
const after = snapshot(tmp);
eq(Object.fromEntries(Object.entries(after).filter(([f]) => !f.startsWith('out/'))), before, 'nothing in Aldine or in the export of Overleaf changed');

const top = path.join(out, fs.readdirSync(out)[0]);
eq(fs.readdirSync(top, { recursive: true }).filter((f) => !fs.statSync(path.join(top, f)).isDirectory()).sort(), ['changed/ada@example.org/Paper_ one_two.zip', 'comments.csv', 'projects.csv', 'stays-behind.csv', 'unchanged/ada@example.org/Same.zip', 'unchanged/ben@example.org/Same.zip', `unchanged/ben@example.org/${'论'.repeat(50)}.zip`], 'a ZIP for each project, by owner');
const zip = unzip(fs.readFileSync(path.join(top, 'changed/ada@example.org/Paper_ one_two.zip')));
eq(Object.keys(zip).sort(), ['.latexmkrc', '_constructor', '_odd_name.tex', 'a.tex', 'chapters/b.tex', 'emoji.tex', 'fig/plot.png', 'latin.tex', 'thesis.tex'].map((f) => `project/${f}`).sort(), 'the files as Overleaf takes them');
eq([zip['project/chapters/b.tex'].toString(), [...zip['project/fig/plot.png']], [...zip['project/latin.tex']]], ['B changed', [0x89, 0x50, 0, 255], [0x63, 0x61, 0x66, 0xe9]], 'with the work done here, byte for byte');
if (spawnSync('unzip', ['-v']).status === 0) eq(spawnSync('unzip', ['-t', path.join(top, 'changed/ada@example.org/Paper_ one_two.zip')]).status, 0, 'and any other reader takes it');

const csv = (f) => fs.readFileSync(path.join(top, f), 'utf8');
const row = csv('projects.csv').split('\r\n').find((l) => l.includes('Paper: one/two'));
check(row.includes('Set the main document to thesis.tex; Overleaf takes a.tex.') && row.includes('Set the compiler to XeLaTeX.') && row.includes('ben@example.org (edit); cleo@example.org (view, invited)') && row.includes(work.id), `what to set by hand: ${row}`);
for (const s of ['1 file that Overleaf leaves out of an upload: refs.bbl', '2 file names that Overleaf refuses:', '1 text file that Overleaf does not open in its editor: emoji.tex', '1 text file that is not UTF-8: latin.tex', '1 comment', '1 open tracked change', '1 person, 0 links, 1 open invitation']) check(csv('stays-behind.csv').includes(s), `${s} in ${csv('stays-behind.csv')}`);
check(/"thesis\.tex","3","Hello","Ben Bitdiddle","2023-05-01T10:00:00\.000Z","comment","open","Is this right\?"/.test(csv('comments.csv')) && csv('comments.csv').includes('"reply","open","Yes."'), `the comments to read: ${csv('comments.csv')}`);

eq(run('overleaf-export', '--to', out, '--owner', 'Ben@example.org').out.split(' ')[0], '2', 'one person\'s projects only');
put('thesis.tex', '\\documentclass{article}\\title{Done 🎓}');
run('overleaf-export', '--to', out, '--owner', 'ada@example.org');
const last = fs.readdirSync(out).map((d) => path.join(out, d)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
check(fs.readFileSync(path.join(last, 'projects.csv'), 'utf8').includes('Overleaf cannot take thesis.tex as the main document'), 'a main document that Overleaf stores as a file is named');

const large = path.join(env.DATA_DIR, 'projects', id(bens));
fs.writeFileSync(path.join(large, 'noise.bin'), crypto.randomBytes(51 * 1024 * 1024));
for (let n = 0; n < 2000; n++) fs.writeFileSync(path.join(large, `f${n}.tex`), '');
run('overleaf-export', '--to', out, '--owner', 'ben@example.org');
const newest = fs.readdirSync(out).map((d) => path.join(out, d)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
const big = fs.readFileSync(path.join(newest, 'projects.csv'), 'utf8');
check(big.includes('larger than the 50 MB') && big.includes('more than 2000 files'), `what Overleaf would refuse is said: ${big}`);
eq([run('overleaf-export').code, run('overleaf-export', '--nonsense').code], [2, 2], 'without a folder it says how');
void same;
fs.rmSync(tmp, { recursive: true, force: true });
console.log('overleaf-export: ok');
