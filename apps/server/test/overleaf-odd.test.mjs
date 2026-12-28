/**
 * The move from Overleaf where something is not as it should be: a data folder
 * that is not complete, odd names and records, people and projects that go
 * between two runs. Run as an administrator runs it, like overleaf-import.test.mjs.
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';
import { FakeOverleaf, newOid, oid } from './overleaf-fixture.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-overleaf-odd-')));
const cli = fileURLToPath(new URL('../src/cli/overleaf-import.ts', import.meta.url));
const tsx = fileURLToPath(import.meta.resolve('tsx/cli'));
const src = (m) => JSON.stringify(new URL(`../src/${m}`, import.meta.url).href);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 0xff]);

/** An Overleaf and an Aldine of their own. */
function lab(name, more = {}) {
  const base = path.join(tmp, name);
  const exp = path.join(base, 'export');
  const env = { ...process.env, AUTH_ENABLED: '1', ALDINE_PUBLIC_URL: 'https://tex.example.org', DATA_DIR: path.join(base, 'data'), META_DIR: path.join(base, 'meta'), CACHE_DIR: path.join(base, 'cache'), OIDC_ISSUER: '', SMTP_HOST: '', SES_FROM: '', ALDINE_ADMIN_EMAILS: '', DATABASE_URL: '', ALDINE_DATASTORE: '', ...more };
  const o = new FakeOverleaf(exp);
  const run = (...args) => { const r = spawnSync(process.execPath, [tsx, cli, ...args, '--from', exp], { env, encoding: 'utf8' }); return { code: r.status, out: r.stdout, err: r.stderr, all: `${r.stdout}${r.stderr}` }; };
  const ask = (code) => {
    const file = path.join(base, `ask-${crypto.randomBytes(4).toString('hex')}.mts`);
    fs.writeFileSync(file, `console.log = console.error;\nconst { initDb, db, closeDb } = await import(${src('db/index.ts')});\nconst auth = await import(${src('auth.ts')});\nawait initDb();\nconst out = await (async () => { ${code} })();\nprocess.stdout.write(JSON.stringify(out ?? null));\nawait closeDb();\nprocess.exit(0);\n`);
    const r = spawnSync(process.execPath, [tsx, file], { env, encoding: 'utf8' });
    check(r.status === 0, `${name}: ${r.stderr}`);
    return JSON.parse(r.stdout);
  };
  const root = () => { const d = path.join(env.META_DIR, 'overleaf-import'); return path.join(d, fs.readdirSync(d)[0]); };
  const state = (id) => JSON.parse(fs.readFileSync(path.join(root(), 'projects', `${id}.json`), 'utf8'));
  const dir = (id) => path.join(env.DATA_DIR, 'projects', state(id).id);
  const lastReport = () => { const d = path.join(root(), 'reports'); return path.join(d, fs.readdirSync(d).sort().pop()); };
  return { base, exp, env, o, run, ask, root, state, dir, lastReport };
}
const git = (dir, ...args) => { const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' }); check(r.status === 0, `git ${args.join(' ')}: ${r.stderr}`); return r.stdout.trim(); };
const when = (n) => `2023-05-0${n}T06:00:00.000Z`;

// ---- the copy of the data folder was not complete, and is completed ----
for (const missing of ['overleaf-project-blobs', 'overleaf-chunks']) for (const worked of [false, true]) {
  const what = `without ${missing}${worked ? ', worked on here' : ''}`;
  const L = lab(`part-${missing}-${worked}`);
  const a = L.o.user('ada@example.org', 'Ada', 'Lovelace');
  const P = L.o.project(a, 'Thesis', { docs: { 'main.tex': 'one two' }, files: { 'fig.png': PNG } });
  const file = (pathname, content) => ({ pathname, file: { hash: L.o.blob(P.id, content) } });
  L.o.chunk(P.id, 0, {}, [
    { operations: [file('main.tex', 'one two'), file('old.png', Buffer.from('another picture'))], timestamp: when(1), authors: [], v2Authors: [a] },
    { operations: [file('fig.png', PNG), { pathname: 'old.png', newPathname: '' }], timestamp: when(2), authors: [], v2Authors: [a] },
  ]);
  L.o.label(P.id, 'Sent', 1, a, when(1));
  L.o.dump();
  const history = path.join(L.exp, 'data/history');
  fs.renameSync(path.join(history, missing), path.join(L.base, 'aside'));
  const first = L.run('move');
  eq(first.code, 3, `${what}: the run does not say that all is well: ${first.all}`);
  check(/could not be read/.test(first.out) && !/Both sides agree/.test(first.out), `${what}: ${first.out}`);
  const dir = L.dir(P.id);
  eq(fs.readFileSync(path.join(dir, 'main.tex'), 'utf8'), 'one two', `${what}: a text comes from the database dump`);
  if (missing === 'overleaf-project-blobs') eq(git(dir, 'show', 'HEAD:main.tex'), 'one two', `${what}: also in the history`);
  const same = L.run('move');
  check(/1 did not change/.test(same.out) && same.code === 3, `${what}: nothing new to read, nothing done, and still not all well: ${same.all}`);
  if (worked) { fs.writeFileSync(path.join(dir, 'main.tex'), 'written here'); git(dir, '-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-qam', 'here'); }
  fs.rmSync(path.join(history, missing), { recursive: true, force: true });
  fs.renameSync(path.join(L.base, 'aside'), path.join(history, missing));
  const then = L.run('move');
  check(/1 brought up to date/.test(then.out), `${what}: completed, the same command brings the rest: ${then.all}`);
  const branch = worked ? L.state(P.id).branch : 'main';
  eq(branch.startsWith('overleaf-'), worked, `${what}: on ${branch}`);
  eq(git(dir, 'log', '--reverse', '--format=%s', branch).split('\n'), ['Add main.tex, old.png', 'Add fig.png, delete old.png'], `${what}: the whole history`);
  eq(git(dir, 'show', `${branch}~1:old.png`), 'another picture', `${what}: with the file that was missing`);
  if (worked) eq(fs.readFileSync(path.join(dir, 'main.tex'), 'utf8'), 'written here', `${what}: work done here stays`);
  else {
    check(fs.readFileSync(path.join(dir, 'fig.png')).equals(PNG), `${what}: the picture is there`);
    eq([git(dir, 'status', '--porcelain'), git(dir, 'rev-parse', 'Sent^{commit}'), then.code], ['', git(dir, 'rev-parse', 'main~1'), 0], `${what}: nothing left over, the label on its version, both sides agree: ${then.all}`);
  }
  const last = L.run('move');
  check(/1 did not change/.test(last.out), `${what}: and once: ${last.all}`);
}
{
  const L = lab('no-history');
  const a = L.o.user('ada@example.org', 'Ada', 'Lovelace');
  const all = [1, 2, 3].map((n) => { const P = L.o.project(a, `P${n}`, { docs: { 'main.tex': 'x' } }); L.o.chunk(P.id, 0, {}, [{ operations: [{ pathname: 'main.tex', file: { hash: L.o.blob(P.id, 'x') } }], timestamp: when(1), authors: [], v2Authors: [a] }]); return P; });
  L.o.dump();
  fs.rmSync(path.join(L.exp, 'data/history/overleaf-chunks'), { recursive: true });
  for (const cmd of ['plan', 'move']) { const r = L.run(cmd); check(r.code === 1 && /history of none of 3 projects/.test(r.err), `the wrong data folder stops the ${cmd} before it begins: ${r.all}`); }
  eq(L.ask('return (await db().listUsers()).length'), 0, 'and nothing was made');
  const r = L.run('move', '--history-lost');
  check(/3 projects moved/.test(r.out) && fs.existsSync(path.join(L.dir(all[0].id), 'main.tex')), `asked for, the files come alone: ${r.all}`);
}

// ---- two accounts with one address, one address here with another name, a suspended one without a sign-up date ----
for (const [how, here] of [['password', false], ['password', true], ['sso', false]]) {
  const what = `two with one address, ${how}${here ? ', and the account was here' : ''}`;
  const L = lab(`twins-${how}-${here}`, how === 'sso' ? { OIDC_ISSUER: 'https://sso.example.org' } : {});
  const a = L.o.user('ada@example.org', 'Ada', 'First');
  const b = L.o.user('ADA@example.org', 'Ada', 'Second');
  const A = L.o.project(a, 'Of the first', { docs: { 'main.tex': 'x' } });
  L.o.project(b, 'Of the second', { docs: { 'main.tex': 'x' } });
  L.o.dump();
  if (here) L.ask(`await db().createUser({ id: 'ada', email: 'ada@example.org', name: 'Ada First', salt: 's', hash: 'h', createdAt: '2024-01-01T00:00:00.000Z' })`);
  for (const n of [1, 2]) {
    const r = L.run('move', '--sign-in', how);
    check(r.code === 3 && /Another account in Overleaf has this address/.test(r.out) && !/never confirmed/.test(r.out), `${what}, run ${n}: the second one is told what to do: ${r.all}`);
    eq(L.ask('return (await db().listMeta()).map((m) => m.name)'), ['Of the first'], `${what}, run ${n}: and gets nothing of the other`);
  }
  check(!!L.dir(A.id), what);
}
{
  const L = lab('names');
  L.ask(`for (const [id, email, name] of [['dean', 'dean@example.org', 'The Dean'], ['ada', 'ada@example.org', 'Lovelace, Ada']]) await db().createUser({ id, email, name, salt: 's', hash: 'h', createdAt: '2024-01-01T00:00:00.000Z' })`);
  const a = L.o.user('ada@example.org', 'Ada', 'Lovelace');
  const m = L.o.user('dean@example.org', 'Mal', 'Lory');
  const s = L.o.user('sus@example.org', 'Sus', 'P', { suspended: true, signUpDate: undefined });
  const P = L.o.project(a, 'Joint', { docs: { 'main.tex': 'x' }, more: { collaberator_refs: [oid(m)] } });
  L.o.db.projectInvites.push({ _id: newOid(), email: 'sus@example.org', projectId: oid(P.id), sendingUserId: oid(a), privileges: 'readAndWrite', createdAt: new Date(), expires: new Date(Date.now() + 864e5) });
  void s;
  L.o.dump();
  for (const cmd of ['plan', 'move']) {
    const r = L.run(cmd);
    check(/dean@example\.org: “Mal Lory” in Overleaf, “The Dean” here; Overleaf never confirmed the address/.test(r.out) && !/ada@example\.org: “/.test(r.out), `${cmd}: an address that may be somebody else's is named, a name written the other way round is not: ${r.out}`);
    check(/no email \(SMTP_HOST\)/.test(r.out), `${cmd}: nobody could sign in, and it says so`);
  }
  check(fs.readFileSync(path.join(L.lastReport(), 'people.csv'), 'utf8').includes('“Mal Lory” in Overleaf'), 'and in people.csv');
  check(/What does not come over.*Passwords/s.test(L.run('plan').out), 'the dry run says what stays behind');
  eq(L.ask(`const r = await auth.requestReset('sus@example.org'); if (r) await auth.resetPassword(r.token, 'a new password'); return auth.passwordSignIn('sus@example.org', 'a new password').then(() => 'in', () => 'refused');`), 'refused', 'a suspended account without a sign-up date is not opened by an invitation');
}

// ---- names git, the disk or a branch would take for something else; records of the wrong kind ----
{
  const L = lab('odd');
  const a = L.o.user('ada@example.org', 'Ada', 'Lovelace');
  const names = ['git~1', 'GIT~12', '.git::$INDEX_ALLOCATION', '.g\u200cit', '.git ', '.git. .'];
  const all = names.map((n) => L.o.project(a, 'P', { docs: { 'main.tex': 'm', [`${n}/config`]: 'x' } }));
  const P = L.o.project(a, 'Labels', { docs: { 'main.tex': 'b' } });
  L.o.chunk(P.id, 0, {}, ['a', 'b'].map((t, n) => ({ operations: [{ pathname: 'main.tex', file: { hash: L.o.blob(P.id, t) } }], timestamp: when(n + 1), authors: [], v2Authors: [a] })));
  for (const text of ['main', 'HEAD', 'overleaf-2026-12-28']) L.o.label(P.id, text, 1, a, when(1));
  // a history that begins with files in it, and a label on what came after
  const S = L.o.project(a, 'From before', { docs: { 'main.tex': 'ab' } });
  L.o.chunk(S.id, 0, { 'main.tex': { hash: L.o.blob(S.id, 'a') } }, [{ operations: [{ pathname: 'main.tex', textOperation: [1, 'b'] }], timestamp: when(2), authors: [], v2Authors: [a] }]);
  L.o.label(S.id, 'After', 1, a, when(2));
  const Q = L.o.project(a, 'Odd', { docs: { 'main.tex': 'x' } });
  Q.project.name = { a: 1 };
  Q.project.rootFolder[0].docs[0].name = { toString: 'x' };
  const R = L.o.project(a, 'Left out', { docs: { 'main.tex': 'x' } });
  L.o.db.tags.push({ _id: newOid(), user_id: a, name: 'T', project_ids: [{ a: 1 }, P.id] });
  L.o.dump();
  const r = L.run('move', '--without', R.id);
  check(new RegExp(`${names.length + 3} projects moved`).test(r.out) && !/Left out/.test(r.out), `one odd record stops nothing else: ${r.all}`);
  for (const [k, p] of all.entries()) {
    eq(fs.readdirSync(L.dir(p.id)).filter((f) => f !== '.git' && f !== 'main.tex').map((f) => f[0]), ['_'], `${JSON.stringify(names[k])}: has a name git takes`);
    git(L.dir(p.id), 'fsck', '--strict');
    check(!/hasDotgit/.test(spawnSync('git', ['fsck'], { cwd: L.dir(p.id), encoding: 'utf8' }).stderr), names[k]);
  }
  eq(git(L.dir(P.id), 'show', 'main:main.tex'), 'b', 'a label called main does not stand in for the branch');
  eq(git(L.dir(P.id), 'tag').split('\n'), ['version-HEAD', 'version-main', 'version-overleaf-2026-12-28'], 'and has a name of its own');
  eq(git(L.dir(S.id), 'show', 'After:main.tex'), 'ab', 'a label stands on its version, not on the files the history began with');
}

// ---- between a trial run and the last one ----
const pgUrl = process.env.TEST_DATABASE_URL;
const pgName = `overleaf_odd_${crypto.randomBytes(4).toString('hex')}`;
async function admin(sql) {
  const c = new (await import('pg')).default.Client({ connectionString: pgUrl });
  await c.connect();
  try { await c.query(sql); } finally { await c.end(); }
}
if (pgUrl) await admin(`CREATE DATABASE ${pgName}`);
for (const kind of ['sqlite', 'json', ...(pgUrl ? ['postgres'] : [])]) {
  const L = lab(`between-${kind}`, kind === 'json' ? { ALDINE_DATASTORE: 'json' } : kind === 'postgres' ? { DATABASE_URL: Object.assign(new URL(pgUrl), { pathname: `/${pgName}` }).href } : {});
  const move = () => L.run('move', ...(kind === 'json' ? ['--app-stopped'] : []));
  const [a, b, c, d] = ['ada', 'ben', 'cyd', 'dan'].map((n) => L.o.user(`${n}@example.org`, n, 'X'));
  const P = L.o.project(a, 'Secret', { docs: { 'main.tex': 'x' }, more: { collaberator_refs: [oid(b), oid(c)], publicAccesLevel: 'tokenBased', tokens: { readAndWrite: '1234567890abcdef' }, tokenAccessReadAndWrite_refs: [oid(d)] } });
  const Q = L.o.project(a, 'Deleted later', { docs: { 'main.tex': 'x' } });
  L.o.dump();
  eq(move().code, 0, `${kind}: the trial run`);
  L.o.db.users = L.o.db.users.filter((u) => { if (u._id.hex !== b && u._id.hex !== d) return true; L.o.db.deletedUsers.push({ _id: newOid(), deleterData: { deletedUserId: u._id }, user: u }); return false; });
  L.o.db.users.find((u) => u._id.hex === c).suspended = true;
  P.project.collaberator_refs = [oid(c)];
  P.project.tokenAccessReadAndWrite_refs = [];
  L.o.db.projects = L.o.db.projects.filter((p) => p !== Q.project);
  L.o.dump();
  const r = move();
  eq(r.code, 0, `${kind}: the last run: ${r.all}`);
  check(/ben X \(ben@example\.org\) was deleted/.test(r.out) && /cyd X .* was suspended/.test(r.out), `${kind}: who lost their account is named: ${r.out}`);
  check(new RegExp(`1 project is not in Overleaf any more and still here: “Deleted later” \\(${L.state(Q.id).id}\\)`).test(r.out), `${kind}: and what was deleted there: ${r.out}`);
  const now = L.ask(`const m = await db().readMeta('${L.state(P.id).id}'); return { shut: (await db().listUsers()).filter((u) => u.disabledAt).map((u) => u.email).sort(), who: m.share.collaborators, link: m.share.links[0].members ?? [] };`);
  eq(now, { shut: ['ben@example.org', 'cyd@example.org', 'dan@example.org'], who: ['cyd@example.org'], link: [] }, `${kind}: rights that Overleaf took away are gone here`);
  const enabled = L.ask(`const u = await db().findUserByEmail('cyd@example.org'); await auth.enableAccount(u.id); return true;`);
  move();
  eq([enabled, L.ask(`return !!(await db().findUserByEmail('cyd@example.org')).disabledAt`)], [true, false], `${kind}: an account an administrator opened again stays open`);
}
if (pgUrl) await admin(`DROP DATABASE ${pgName}`);

// ---- more people behind a link than a link here lists ----
{
  const L = lab('many');
  const a = L.o.user('ada@example.org', 'Ada', 'X');
  const crowd = Array.from({ length: 503 }, (_, n) => L.o.user(`p${n}@example.org`, 'P', String(n)));
  const P = L.o.project(a, 'Lecture', { docs: { 'main.tex': 'x' }, more: { publicAccesLevel: 'tokenBased', tokens: { readOnly: 'abcdefghijkl' }, tokenAccessReadOnly_refs: crowd.map(oid) } });
  L.o.dump();
  const first = L.run('move');
  P.project.name = 'Lecture 2';
  L.o.dump();
  const then = L.run('move');
  eq([first.code, then.code, L.ask(`const m = (await db().listMeta())[0]; return [m.name, m.share.links[0].members.length, m.share.collaborators.length, Object.values(m.share.roles)];`)], [0, 0, ['Lecture 2', 500, 3, ['view', 'view', 'view']]], `everybody keeps the way in: ${then.all}`);
}

// ---- a text made to be slow: a second Ctrl-C ends the run at once ----
{
  const L = lab('slow');
  const a = L.o.user('ada@example.org', 'Ada', 'X');
  const text = `${'word '.repeat(8)}x\n`.repeat(40_000);
  const changes = Array.from({ length: 60 }, (_, n) => ({ id: newOid(), op: { i: 'word', p: 42 * 500 * n }, metadata: { user_id: oid(n % 2 ? a : newOid().hex), ts: new Date(when(1)) } }));
  L.o.project(a, 'Slow', { docs: { 'main.tex': { text, ranges: { changes } } } });
  L.o.dump();
  // not by tsx's own command, which ends by itself when its child is slow to take a signal
  const child = spawn(process.execPath, ['--import', import.meta.resolve('tsx'), cli, 'move', '--from', L.exp], { env: L.env, stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  child.stderr.on('data', (s) => { err += s; });
  const ended = new Promise((r) => { child.on('exit', (code) => r(code)); });
  const yjs = path.join(L.env.DATA_DIR, 'projects');
  while (!fs.existsSync(yjs) || !fs.readdirSync(yjs).length) { check(child.exitCode === null, err); await new Promise((r) => setTimeout(r, 50)); }
  child.kill('SIGINT');
  while (!/Press again/.test(err)) { check(child.exitCode === null, `it ended before it was asked to: ${err}`); await new Promise((r) => setTimeout(r, 20)); }
  const asked = Date.now();
  child.kill('SIGINT');
  eq([await ended, Date.now() - asked < 5_000], [130, true], `in the middle of a project: ${err}`);
}

// ---- a long report says that it is cut ----
{
  const file = path.join(tmp, 'report.mts');
  fs.writeFileSync(file, `import { writeReport } from ${src('overleaf/report.ts')};
    const lines = Array.from({ length: 2100 }, (_, i) => ({ overleafId: String(i), name: 'P' + i, owner: 'a@b.c', result: { overleafId: String(i), name: '', outcome: 'not moved', why: 'because' } }));
    writeReport(${JSON.stringify(path.join(tmp, 'long'))}, { title: 't', at: '', dry: false, source: { id: 'x', dump: { files: [], counts: new Map() } }, people: { accounts: new Map() }, signIn: 'sso', lines, seconds: 1, summary: [] } as never);`);
  const r = spawnSync(process.execPath, [tsx, file], { encoding: 'utf8' });
  check(r.status === 0, r.stderr);
  check(fs.readFileSync(path.join(tmp, 'long/report.html'), 'utf8').includes('And 100 more projects'), 'what is not on the page is counted');
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log('overleaf-odd: ok');
