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
  for (const cmd of ['plan', 'move']) { const r = L.run(cmd); check(r.code === 1 && /history of none of 3 projects.*S3 or another cloud storage.*Only if .*--history-lost/.test(r.err), `the wrong data folder stops the ${cmd} before it begins: ${r.all}`); }
  eq(L.ask('return (await db().listUsers()).length'), 0, 'and nothing was made');
  const r = L.run('move', '--history-lost');
  check(/3 projects moved/.test(r.out) && fs.existsSync(path.join(L.dir(all[0].id), 'main.tex')), `asked for, the files come alone: ${r.all}`);
}

// ---- LDAP and SAML: the default when set up, and a question when two are ----
{
  const ldap = { LDAP_URL: 'ldaps://ldap.example.org', LDAP_SEARCH_BASE: 'ou=people,dc=example,dc=org' };
  const saml = { SAML_IDP_METADATA: 'https://idp.example.org/metadata', ALDINE_PUBLIC_URL: 'https://aldine.example.org' };
  for (const [name, env] of [['ldap', ldap], ['saml', saml]]) {
    const L = lab(`sign-on-${name}`, env);
    L.o.project(L.o.user('ada@example.org', 'Ada', 'Lovelace'), 'Paper', { docs: { 'main.tex': 'x' } });
    L.o.dump();
    const r = L.run('move');
    eq(r.code, 0, `${name}: ${r.all}`);
    const how = (provider, subject) => `await auth.findOrCreateOAuth({ email: 'ada@example.org', name: 'Ada', subject: '${provider}:${subject}' }, '${provider}').then((u) => u.id === ada.id, () => 'refused')`;
    const other = name === 'ldap' ? 'saml' : 'ldap';
    eq(L.ask(`const ada = await db().findUserByEmail('ada@example.org'); return [ada.provider, ${how(other, 'x')}, ${how(name, '42')}, ${how(name, '43')}]`), [name, 'refused', true, 'refused'], `${name}: the account opens with that sign-on, for the first person who comes with the address`);
  }
  const L = lab('sign-on-two', { ...ldap, OIDC_ISSUER: 'https://sso.example.org' });
  L.o.project(L.o.user('ada@example.org', 'Ada', 'Lovelace'), 'Paper', { docs: { 'main.tex': 'x' } });
  L.o.dump();
  const r = L.run('move');
  check(r.code === 2 && /--sign-in sso or ldap/.test(r.all), `two sign-ons: it asks: ${r.all}`);
  eq(L.run('move', '--sign-in', 'ldap').code, 0, 'two sign-ons: told which');
  const none = lab('sign-on-none');
  none.o.project(none.o.user('ada@example.org', 'Ada', 'Lovelace'), 'Paper', { docs: { 'main.tex': 'x' } });
  none.o.dump();
  check(/LDAP sign-in is not set up here/.test(none.run('plan', '--sign-in', 'ldap').all), 'asked for but not set up: it says so');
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

// ---- what stops a run, and what one run says of another ----
{
  const L = lab('guards');
  const a = L.o.user('ada@example.org', 'Ada', 'X');
  const b = L.o.user('ben@example.org', 'Ben', 'X');
  const P = L.o.project(a, 'Paper', { docs: { 'main.tex': 'one' }, files: { 'fig.png': PNG, 'other.png': Buffer.from('other') }, more: { publicAccesLevel: 'tokenBased', tokens: { readOnly: 'abcdefghijkl', readAndWrite: '1234567890abcdef' }, tokenAccessReadOnly_refs: [oid(b)] } });
  const file = (pathname, content) => ({ pathname, file: { hash: L.o.blob(P.id, content) } });
  const change = (at, op, origin) => ({ operations: [op], timestamp: at, authors: [], v2Authors: [a], ...(origin ? { origin: { kind: origin } } : {}) });
  const day = '2023-05-01T';
  L.o.chunk(P.id, 0, {}, [
    change(`${day}06:00:00.000Z`, file('main.tex', '0')),
    ...Array.from({ length: 16 }, (_, n) => change(new Date(Date.parse(`${day}06:05:00.000Z`) + n * 5 * 60_000).toISOString(), file('main.tex', `v${n}`))),
    change(`${day}07:21:00.000Z`, file('main.tex', '0'), 'file-restore'),
    change(`${day}07:22:00.000Z`, file('main.tex', 'one')),
  ]);
  const open = L.o.thread(P.id, [[b, 'Why?', when(2)]]);
  P.doc('main.tex').ranges = { comments: [{ id: open.thread_id, op: { c: 'one', p: 0, t: open.thread_id } }] };
  for (const [email, ms] of [['late@example.org', -1000], ['soon@example.org', 864e5]]) L.o.db.projectInvites.push({ _id: newOid(), email, projectId: oid(P.id), sendingUserId: oid(a), privileges: 'readOnly', createdAt: new Date(when(1)), expires: new Date(Date.now() + ms) });
  L.o.dump();
  // a link in the data folder, to a file with the very content that is looked for
  const blobs = path.join(L.exp, 'data/history/overleaf-project-blobs');
  const blob = path.join(blobs, fs.readdirSync(blobs, { recursive: true }).find((f) => fs.statSync(path.join(blobs, f)).isFile() && fs.readFileSync(path.join(blobs, f)).equals(PNG)));
  fs.renameSync(blob, path.join(L.base, 'elsewhere.png'));
  fs.symlinkSync(path.join(L.base, 'elsewhere.png'), blob);

  const full = L.run('move', '--keep-free', '999999999');
  check(full.code === 4 && /MB left\. The move stopped before the disk is full/.test(full.all), `too little room stops it: ${full.code} ${full.all}`);
  eq(L.ask('return (await db().listMeta()).length'), 0, 'before a project is made');

  const first = L.run('move');
  check(first.code === 3 && !fs.existsSync(path.join(L.dir(P.id), 'fig.png')) && /“fig\.png” could not be read/.test(first.out), `a link in the data folder is not followed: ${first.all}`);
  fs.rmSync(blob);
  fs.renameSync(path.join(L.base, 'elsewhere.png'), blob);
  eq(L.run('move').code, 0, 'the file itself is taken');
  const dir = L.dir(P.id);
  eq(git(dir, 'log', '--reverse', '--format=%b').match(/Overleaf-versions: \S+/g).map((l) => l.slice(19)), ['1-13', '14-17', '18-18', '19-19'], 'a commit covers an hour at most, and a restore is one of its own');
  eq(L.ask(`return (await db().listProjectInvitations('${L.state(P.id).id}')).map((i) => i.to)`), ['soon@example.org'], 'an invitation that ran out is not made again');

  // another run at work: its lock is fresh again and again
  const lock = path.join(L.root(), 'lock');
  const other = spawn(process.execPath, ['-e', `const fs = require('fs'); const f = ${JSON.stringify(lock)}; const w = () => fs.writeFileSync(f, 'x'); w(); setInterval(w, 500);`], { stdio: 'ignore' });
  while (!fs.existsSync(lock)) await new Promise((r) => setTimeout(r, 50));
  const second = L.run('move');
  other.kill();
  await new Promise((r) => { if (other.signalCode) r(); else other.on('exit', r); });
  check(second.code === 1 && /Another run of the move is at work/.test(second.err), `two at once: ${second.all}`);
  fs.rmSync(lock, { force: true });

  // a link turned off in Overleaf, and what differs here is found
  P.project.tokens = { readAndWrite: '1234567890abcdef' };
  P.project.tokenAccessReadOnly_refs = [];
  L.o.dump();
  eq(L.run('move').code, 0, 'a link was turned off');
  const id = L.state(P.id).id;
  eq(L.ask(`return (await db().readMeta('${id}')).share.links.map((l) => [l.role, !!l.revokedAt]).sort()`), [['edit', false], ['view', true]], 'and is off here, the other is not');
  L.ask(`await db().updateComments('${id}', (l) => l.map((c) => ({ ...c, resolved: true })))`);
  fs.writeFileSync(path.join(dir, 'other.png'), 'changed');
  git(dir, '-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-qam', 'here');
  // as if the move itself had brought this commit
  fs.writeFileSync(path.join(L.root(), 'projects', `${P.id}.json`), JSON.stringify({ ...L.state(P.id), head: git(dir, 'rev-parse', 'HEAD') }));
  const compared = L.run('compare');
  check(compared.code === 3 && /open in Overleaf, not here/.test(compared.out) && /files: other\.png/.test(compared.out), `both are named: ${compared.all}`);
}

// ---- the first administrator leaves, the oldest account of all ----
for (const how of ['gone', 'in deletedUsers']) {
  const admin = how === 'gone';
  const L = lab(`oldest-${how}`, admin ? { ALDINE_ADMIN_EMAILS: 'admin@example.org' } : {});
  const first = L.o.user('admin@example.org', 'First', 'Admin');
  const a = L.o.user('ada@example.org', 'Ada', 'X');
  const P = L.o.project(a, 'Paper', { docs: { 'main.tex': 'one' } });
  const T = L.o.thread(P.id, [[first, 'Good.', when(2)]]);
  P.doc('main.tex').ranges = { comments: [{ id: T.thread_id, op: { c: 'one', p: 0, t: T.thread_id } }] };
  L.o.dump();
  eq(L.run('move').code, 0, `${how}: the trial run`);
  const root = L.root();
  const [user] = L.o.db.users.splice(0, 1);
  if (how !== 'gone') L.o.db.deletedUsers.push({ _id: newOid(), deleterData: { deletedUserId: user._id }, user });
  L.o.dump();
  check(/0 of 1 projects would move, 1 are here already/.test(L.run('plan').out), `${how}: the dry run knows what is here`);
  const r = L.run('move');
  check(r.code === 0 && /0 projects moved, [01] brought up to date/.test(r.out) && /First Admin \(admin@example\.org\) was deleted/.test(r.out), `${how}: the runs go on: ${r.all}`);
  eq([/administrator's and stays open/.test(r.out), L.ask(`return !(await db().findUserByEmail('admin@example.org')).disabledAt`)], [admin, admin], `${how}: an administrator here is not shut out`);
  eq([fs.readdirSync(path.dirname(root)), L.ask('return [(await db().listMeta()).length, (await db().loadComments((await db().listMeta())[0].id)).length]')], [[path.basename(root)], [1, 1]], `${how}: with one record of them, and nothing twice`);
}

// ---- a history in the form of before version 3.5, and the same Overleaf after its own migration ----
for (const worked of [false, true]) {
  const what = `an older history${worked ? ', worked on here' : ''}`;
  const L = lab(`older-${worked}`);
  const a = L.o.user('ada@example.org', 'Ada', 'X');
  const P = L.o.project(a, 'Thesis', { docs: { 'main.tex': 'one two' }, files: { 'fig.png': PNG } });
  const picture = P.project.rootFolder[0].fileRefs[0];
  const blobs = path.join(L.exp, 'data/history');
  delete picture.hash; // uploads had no hash, and a folder of their own; in a bucket, one for each project
  fs.rmSync(blobs, { recursive: true });
  fs.mkdirSync(path.join(L.exp, 'data/user_files', P.id), { recursive: true });
  fs.writeFileSync(path.join(L.exp, 'data/user_files', ...(worked ? [P.id, picture._id.hex] : [`${P.id}_${picture._id.hex}`])), PNG);
  const { overleaf } = P.project;
  delete P.project.overleaf;
  // without a record of it too: before 3.5, recent edits were not in the database yet
  L.o.db.docHistory = worked ? [] : [{ _id: newOid(), project_id: oid(P.id), doc_id: oid(P.docs['main.tex']), pack: [{ op: [{ i: 'one', p: 0 }], meta: { start_ts: 1, end_ts: 2, user_id: oid(a) }, v: 0 }], n: 1, v: 0, v_end: 0 }];
  L.o.dump();
  for (const cmd of ['plan', 'move', 'move']) {
    const r = L.run(cmd);
    check(/Of 1 project only the current files.*Do not delete that Overleaf/.test(r.out) && !/history of this project is empty|If Overleaf was running/.test(r.out) && (cmd === 'plan' || (r.code === 3 && !/Both sides agree/.test(r.out))), `${what}: ${cmd} says that versions are missing: ${r.all}`);
  }
  const dir = L.dir(P.id);
  check(fs.readFileSync(path.join(dir, 'fig.png')).equals(PNG), `${what}: an upload without a hash`);
  if (worked) { fs.writeFileSync(path.join(dir, 'main.tex'), 'written here'); git(dir, '-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-qam', 'here'); }
  P.project.overleaf = overleaf ?? { history: { id: oid(P.id) } };
  picture.hash = L.o.blob(P.id, PNG);
  const file = (pathname, content) => ({ pathname, file: { hash: L.o.blob(P.id, content) } });
  L.o.chunk(P.id, 0, {}, [
    { operations: [file('main.tex', 'one')], timestamp: when(1), authors: [], v2Authors: [a] },
    { operations: [file('main.tex', 'one two'), file('fig.png', PNG)], timestamp: when(2), authors: [], v2Authors: [a] },
  ]);
  L.o.dump();
  const r = L.run('move');
  const branch = L.state(P.id).branch;
  eq([r.code, branch.startsWith('overleaf-')], [0, worked], `${what}: after the migration: ${r.all}`);
  eq(git(dir, 'log', '--reverse', '--format=%s', branch).split('\n'), ['Add main.tex', 'Add main.tex, fig.png'], `${what}: the versions are here`);
  eq(fs.readFileSync(path.join(dir, 'main.tex'), 'utf8'), worked ? 'written here' : 'one two', `${what}: the files`);
  check(/1 did not change/.test(L.run('move').out), `${what}: and once`);
}

// ---- a version without a change at the end of one run is named by the next one ----
{
  const L = lab('empty-end');
  const [a, b] = [L.o.user('ada@example.org', 'Ada', 'X'), L.o.user('ben@example.org', 'Ben', 'Y')];
  const P = L.o.project(a, 'Paper', { docs: { 'main.tex': 'one' } });
  const file = (content) => ({ pathname: 'main.tex', file: { hash: L.o.blob(P.id, content) } });
  const changes = [
    { operations: [file('one')], timestamp: when(1), authors: [], v2Authors: [a] },
    { operations: [], timestamp: when(2), authors: [], v2Authors: [b] },
  ];
  L.o.chunk(P.id, 0, {}, changes);
  L.o.dump();
  eq([L.run('move').code, L.state(P.id).history.changes], [0, 2], 'the first run ends in a version that changes nothing');
  L.o.chunk(P.id, 0, {}, [...changes, { operations: [file('one two')], timestamp: when(3), authors: [], v2Authors: [a] }]);
  P.doc('main.tex').lines = ['one two'];
  L.o.dump();
  eq([L.run('move').code, L.state(P.id).history.changes], [0, 3], 'each version is counted once');
  eq(git(L.dir(P.id), 'log', '--reverse', '--format=%(trailers:unfold)').split('\n').filter(Boolean), ['Overleaf-versions: 1-1', 'Overleaf-versions: 2-3', 'Co-authored-by: Ben Y <ben.y@aldine.local>'], 'the later run names it, with its author');
}

// ---- a run that waited for another one takes the accounts that one made ----
{
  const L = lab('waited');
  const a = L.o.user('ada@example.org', 'Ada', 'X');
  L.o.project(a, 'Paper', { docs: { 'main.tex': 'x' } });
  L.o.dump();
  eq(L.run('move').code, 0, 'the first run');
  const people = path.join(L.root(), 'people.json');
  const lock = path.join(L.root(), 'lock');
  const known = fs.readFileSync(people, 'utf8');
  L.ask(`for (const m of await db().listMeta()) await db().deleteMeta(m.id); for (const u of await db().listUsers()) await db().deleteUser(u.id);`);
  fs.rmSync(people);
  fs.writeFileSync(lock, 'x');
  const child = spawn(process.execPath, ['--import', import.meta.resolve('tsx'), cli, 'move', '--from', L.exp], { env: L.env, stdio: ['ignore', 'pipe', 'pipe'] });
  let said = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', (x) => { said += x; });
  const ended = new Promise((r) => { child.on('exit', r); });
  while (!/Another run is at work/.test(said)) { check(child.exitCode === null, said); await new Promise((r) => setTimeout(r, 20)); }
  // the other run ends: its account is made and written down
  const id = JSON.parse(known)[a].id;
  L.ask(`await db().createUser({ id: '${id}', email: 'ada@example.org', name: 'Ada X', salt: 's', hash: '', createdAt: '2024-01-01T00:00:00.000Z', emailPending: { hash: 'x', expiresAt: '1970-01-01T00:00:00.000Z' } })`);
  fs.writeFileSync(people, known);
  fs.rmSync(lock);
  await ended;
  eq([/0 accounts made/.test(said), JSON.parse(fs.readFileSync(people, 'utf8'))], [true, JSON.parse(known)], `what it wrote down stays: ${said}`);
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
  // What is kept of the text around a comment ends in the middle of an emoji, and so do the kept start of a long one and a long name.
  const words = `😀${'a'.repeat(398)} here ${'b'.repeat(398)}😀 ${'c'.repeat(1998)}😀 end`;
  const T = [1, 2].map((n) => L.o.thread(P.id, [[a, `Note ${n}`, when(n)]]));
  const E = L.o.project(a, `${'n'.repeat(199)}😀`, { docs: { 'main.tex': words } });
  for (const [k, [p, s]] of [[words.indexOf('here'), 'here'], [words.indexOf(' ccc'), words.slice(words.indexOf(' ccc'))]].entries()) {
    L.o.db.rooms.find((x) => x._id === T[k].room).project_id = oid(E.id);
    (E.doc('main.tex').ranges ??= { comments: [] }).comments.push({ id: T[k].thread_id, op: { c: s, p, t: T[k].thread_id } });
  }
  L.o.dump();
  const trial = move();
  eq(trial.code, 0, `${kind}: the trial run: ${trial.all}`);
  eq(L.ask(`const { withPlaces } = await import(${src('commentPlaces.ts')}); const id = '${L.state(E.id).id}'; return (await withPlaces(id, await db().loadComments(id))).map((c) => [c.body, c.at?.line ?? c.lost ?? 'nowhere']).sort()`), [['Note 1', 1], ['Note 2', 1]], `${kind}: comments beside an emoji stand where they stood`);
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
  // Ben signed up in Overleaf again, Dan too with a paper of his own; Ada's address went to somebody else.
  const [ben2, dan2] = ['ben', 'dan'].map((n) => L.o.user(`${n}@example.org`, n, 'X'));
  L.o.project(ben2, 'After a new start', { docs: { 'main.tex': 'y' } });
  void dan2;
  L.o.db.users.find((u) => u._id.hex === a).email = 'ada@new.example.org';
  L.o.project(L.o.user('ada@example.org', 'Adam', 'Y'), 'Of Adam', { docs: { 'main.tex': 'z' } });
  L.o.dump();
  const back = move();
  check(back.code === 3 && /1 project moved/.test(back.out) && /The account here with this address is that of ada X, who has another address in Overleaf now/.test(back.out), `${kind}: an address that changed hands: ${back.all}`);
  check(/ben X \(ben@example\.org\) was suspended or deleted in Overleaf and is not any more/.test(back.out) && !/cyd X \(/.test(back.out), `${kind}: who is back in Overleaf is named: ${back.out}`);
  eq(L.ask(`const m = (await db().listMeta()).find((x) => x.name === 'After a new start'); return (await db().getUser(m.ownerId)).email;`), 'ben@example.org', `${kind}: and has the account they had`);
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

// ---- names with control characters, a file deleted here and a tag made here before the data folder was completed ----
{
  const L = lab('names-and-tags');
  const a = L.o.user('mal@example.org', '=1+1\x1b[31m\nMal', 'X');
  const two = ['Deleted', 'Tagged'].map((name) => {
    const P = L.o.project(a, `${name}\x1b]0;owned\x07\x1b[2J\n- Both sides agree in everything`, { docs: { 'main.tex': 'one', 'b\x1b[2J.tex': 'b' } });
    L.o.chunk(P.id, 0, {}, [{ operations: [['main.tex', 'one'], ['b\x1b[2J.tex', 'b']].map(([pathname, t]) => ({ pathname, file: { hash: L.o.blob(P.id, t) } })), timestamp: when(1), authors: [], v2Authors: [a] }]);
    return P;
  });
  L.o.dump();
  const blobs = path.join(L.exp, 'data/history/overleaf-project-blobs');
  fs.renameSync(blobs, path.join(L.base, 'aside'));
  const clean = (r) => check(!/[\x00-\x09\x0b-\x1f\x7f-\x9f]/.test(r.all.replaceAll('\t', '')) && !/^- Both sides agree in everything$/m.test(r.out), `names do not steer the terminal: ${JSON.stringify(r.all)}`);
  clean(L.run('plan'));
  clean(L.run('move'));
  const [deleted, tagged] = two.map((P) => L.dir(P.id));
  git(deleted, 'rm', '-q', 'main.tex');
  git(deleted, '-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-qm', 'gone');
  const head = git(deleted, 'rev-parse', 'main');
  git(tagged, 'tag', 'mine');
  const at = git(tagged, 'rev-parse', 'mine');
  fs.renameSync(path.join(L.base, 'aside'), blobs);
  clean(L.run('move'));
  eq([git(deleted, 'rev-parse', 'main'), fs.existsSync(path.join(deleted, 'main.tex'))], [head, false], 'a file deleted here stays deleted when the history comes');
  eq(git(tagged, 'rev-parse', 'mine'), at, 'and a tag made here stays where it is');
  const again = L.run('move');
  clean(again);
  check(/2 did not change/.test(again.out), `and once: ${again.all}`);
}

// ---- a latexmkrc is a program, and is not run here: the dry run and the move say so ----
{
  const L = lab('latexmkrc');
  const a = L.o.user('ada@example.org', 'Ada', 'X');
  L.o.project(a, 'With', { docs: { 'main.tex': 'x', latexmkrc: '$pdf_mode = 1;' } });
  L.o.project(a, 'Without', { docs: { 'main.tex': 'x' } });
  L.o.dump();
  for (const cmd of ['plan', 'move']) {
    const r = L.run(cmd);
    check(r.code === 0 && /“With”: “latexmkrc” came over and has no effect here/.test(r.out) && !/“Without”: “latexmkrc”/.test(r.out), `${cmd} names the project with a latexmkrc: ${r.all}`);
  }
}

// ---- the room a dry run asks for is there to move in, and not much more; a later run does not judge new projects by those it only compares ----
{
  const L = lab('estimate');
  const a = L.o.user('ada@example.org', 'Ada', 'X');
  const line = 'The quick brown fox jumps over the lazy dog. ';
  const make = (n) => {
    const text = `${n} ${line.repeat(40 + n * 20)}`;
    const P = L.o.project(a, `P${n}`, { docs: { 'main.tex': text }, files: n % 4 ? {} : { 'photo.jpg': crypto.randomBytes(300_000) } });
    L.o.chunk(P.id, 0, {}, Array.from({ length: 20 }, (_, k) => ({ operations: [{ pathname: 'main.tex', file: { hash: L.o.blob(P.id, k === 19 ? text : text.slice(0, 100 * (k + 1))) } }], timestamp: `2023-05-${String(k + 1).padStart(2, '0')}T06:00:00.000Z`, authors: [], v2Authors: [a] })));
  };
  for (let n = 0; n < 40; n++) make(n);
  L.o.dump();
  const said = L.run('plan');
  const [, much, unit] = /and ([\d.]+) (kB|MB) of disk/.exec(said.out);
  eq(L.run('move').code, 0, 'the move');
  const used = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).reduce((n, e) => n + fs.lstatSync(path.join(e.parentPath, e.name)).blocks * 512, 0);
  const real = used(L.env.DATA_DIR) + used(path.join(L.env.META_DIR, 'overleaf-import'));
  const promised = Number(much) * (unit === 'kB' ? 1e3 : 1e6);
  check(promised >= real && promised < real * 1.6, `the dry run says ${promised} bytes, the move took ${real}`);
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
