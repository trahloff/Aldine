/**
 * The move from Overleaf, run as an administrator runs it: the command line,
 * against a small Overleaf made by overleaf-fixture.mjs. On SQLite and JSON;
 * with TEST_DATABASE_URL set, on Postgres too, in a database of its own.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';
import { FakeOverleaf, newOid, oid } from './overleaf-fixture.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-overleaf-move-')));
const cli = fileURLToPath(new URL('../src/cli/overleaf-import.ts', import.meta.url));
const tsx = fileURLToPath(import.meta.resolve('tsx/cli'));
const at = (s) => `2023-05-01T${s}.000Z`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 0xff, 0xfe, 13, 10]);

/** Every file under `dir` with its bytes, to show that nothing changed. */
const snapshot = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !/aldine\.db-(shm|wal)$/.test(e.name)).map((e) => { const f = path.join(e.parentPath, e.name); return [path.relative(dir, f), crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex')]; }).sort());

function world(dir) {
  const o = new FakeOverleaf(dir);
  const ada = o.user('Ada@Example.org', 'Ada', 'Lovelace', { isAdmin: true });
  const ben = o.user('ben@example.org', 'Ben', 'Bitdiddle');
  const cyd = o.user('cyd@example.org', 'Cyd', '<script>', { suspended: true });
  const dan = o.user('dan@example.org', '', '');
  const eve = o.user('eve@example.org', 'Eve', 'Squatted');
  const bad = o.user('admin', 'No', 'Address');
  const former = newOid();
  o.db.deletedUsers.push({ _id: newOid(), deleterData: { deletedUserId: former }, user: { _id: former, email: 'gone@example.org', first_name: 'Fay', last_name: 'Gone', hashedPassword: 'x' } });

  const text = 'Intro is here.\nSecond line with new words end.\nLast (kept) line.';
  const t1 = oid('aaaaaaaaaaaaaaaaaaaaaaa1');
  const paper = o.project(ada, 'Paper "one"', {
    docs: { 'main.tex': { text }, 'sections/a.tex': 'A', '.gitattributes': '*.tex text eol=crlf\n' },
    files: { 'fig/plot.png': PNG },
    more: { compiler: 'xelatex', collaberator_refs: [oid(ben)], readOnly_refs: [oid(cyd), oid(bad)], reviewer_refs: [oid(dan)], publicAccesLevel: 'tokenBased', tokens: { readOnly: 'abcdefghijkl', readAndWrite: '1234567890abcdef' }, tokenAccessReadOnly_refs: [oid(eve)], tokenAccessReadAndWrite_refs: [], archived: [oid(ben)], trashed: [oid(dan)] },
  });
  const open = o.thread(paper.id, [[ben, 'Is this right?', at('10:00:00')], [ada, 'Yes.', at('11:00:00')], [former.hex, 'Fine.', at('12:00:00')]]);
  const done = o.thread(paper.id, [[ada, 'Fix this', at('09:00:00')]], ben);
  const orphan = o.thread(paper.id, [[ada, 'on deleted text', at('08:00:00')]]);
  o.chat(paper.id, [[ada, 'hello chat', at('07:00:00')]]);
  const change = (op, user, s) => ({ id: newOid(), op, metadata: { user_id: oid(user), ts: new Date(at(s)) } });
  paper.doc('main.tex').ranges = {
    comments: [
      { id: open.thread_id, op: { c: 'Intro', p: 0, t: open.thread_id } },
      { id: done.thread_id, op: { c: '', p: 14, t: done.thread_id } },
    ],
    changes: [change({ i: 'new words ', p: text.indexOf('new words') }, ben, '13:00:00'), change({ d: 'old stuff ', p: text.indexOf('(kept)') }, ada, '14:00:00')],
  };
  void t1;
  const main = o.blob(paper.id, 'Intro.\n');
  const png = o.blob(paper.id, PNG);
  const attr = o.blob(paper.id, '*.tex text eol=crlf\n');
  const a = o.blob(paper.id, 'A');
  const file = (pathname, hash) => ({ pathname, file: { hash } });
  const ch = (operations, who, time, more = {}) => ({ operations, timestamp: time, authors: [], v2Authors: who, ...more });
  const tracking = (type, user) => ({ type, userId: user, ts: at('13:00:00') });
  o.chunk(paper.id, 0, {}, [
    ch([file('main.tex', main)], [ada], at('06:00:00')),
    ch([file('sections/b.tex', a)], [ada], at('06:01:00')),
    ch([{ pathname: 'main.tex', textOperation: [5, ' is here', 2] }], [ben], at('06:02:00')),
    ch([{ pathname: 'sections/b.tex', newPathname: 'sections/a.tex' }, file('fig/plot.png', png)], [ben], at('08:00:00')),
    ch([{ pathname: 'main.tex', textOperation: [15, 'Second line with end.\nLast old stuff (kept) line.'] }], [former.hex], at('09:00:00')),
    ch([{ pathname: 'main.tex', textOperation: [32, { i: 'new words ', tracking: tracking('insert', ben) }, 10, { r: 10, tracking: tracking('delete', ada) }, 12] }], [ben, ada], at('10:00:00')),
    ch([file('.gitattributes', attr)], [null], at('11:00:00'), { origin: { kind: 'upload' } }),
  ]);
  o.label(paper.id, 'Sent to Journal', 4, ada, at('08:30:00'));
  o.label(paper.id, 'Beyond', 99, ada, at('12:30:00'));
  o.db.tags.push({ _id: newOid(), user_id: ben, name: 'Work', color: '#f00', project_ids: [paper.id] });
  o.db.projectInvites.push({ _id: newOid(), email: 'Guest@Example.org', projectId: oid(paper.id), sendingUserId: oid(ada), privileges: 'review', createdAt: new Date(), expires: new Date(Date.now() + 864e5) });

  const evil = o.project(ben, '=cmd()\u0007', { docs: { 'main.tex': 'x', '../../../escape.tex': 'out', '.git/config': '[core]\n\tfsmonitor = touch /tmp/pwned\n', '.git/hooks/post-checkout': '#!/bin/sh\n' }, files: { 'lost.pdf': Buffer.from('will be damaged'), 'links/a.txt': Buffer.from('ok') } });
  o.db.projectInvites.push({ _id: newOid(), projectId: oid(evil.id), reusable: true, privileges: 'readOnly', encryptedToken: 'x' });
  evil.project.linkSharingMember_refs = [oid(ada)];
  o.db.projectHistoryFailures = [{ _id: newOid(), project_id: evil.id, queueSize: 3 }];
  const lost = o.db.projects[1].rootFolder[0].fileRefs[0].hash;
  const damaged = fs.readdirSync(path.join(dir, 'data/history/overleaf-project-blobs'), { recursive: true }).find((f) => f.endsWith(lost.slice(2)));
  fs.writeFileSync(path.join(dir, 'data/history/overleaf-project-blobs', damaged), 'other bytes');
  const squatted = o.project(eve, 'Of a squatted address', { docs: { 'main.tex': 'secret' } });
  return { o, ada, ben, cyd, dan, eve, former: former.hex, paper, evil, squatted, open, orphan };
}

function run(env, ...args) {
  const r = spawnSync(process.execPath, [tsx, cli, ...args], { env: { ...process.env, ...env }, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const git = (dir, ...args) => { const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' }); check(r.status === 0, `git ${args.join(' ')}: ${r.stderr}`); return r.stdout; };

/** One datastore, opened as the server opens it, in a process of its own. */
function ask(env, code) {
  const file = path.join(tmp, `ask-${crypto.randomBytes(4).toString('hex')}.mts`);
  fs.writeFileSync(file, `console.log = console.error;\nconst { initDb, db, closeDb } = await import(${JSON.stringify(new URL('../src/db/index.ts', import.meta.url).href)});\nawait initDb();\nconst out = await (async () => { ${code} })();\nprocess.stdout.write(JSON.stringify(out ?? null));\nawait closeDb();\nprocess.exit(0);\n`);
  const r = spawnSync(process.execPath, [tsx, file], { env: { ...process.env, ...env }, encoding: 'utf8' });
  check(r.status === 0, `ask: ${r.stderr}`);
  return JSON.parse(r.stdout);
}

const pgUrl = process.env.TEST_DATABASE_URL;
const pgName = `overleaf_import_${crypto.randomBytes(4).toString('hex')}`;
async function admin(sql) {
  const pg = (await import('pg')).default;
  const c = new pg.Client({ connectionString: pgUrl });
  await c.connect();
  try { await c.query(sql); } finally { await c.end(); }
}
if (pgUrl) await admin(`CREATE DATABASE ${pgName}`);

for (const kind of ['sqlite', 'json', ...(pgUrl ? ['postgres'] : [])]) {
  const base = path.join(tmp, kind);
  const exp = path.join(base, 'export');
  const env = { AUTH_ENABLED: '1', ALDINE_PUBLIC_URL: 'https://tex.example.org', DATA_DIR: path.join(base, 'data'), META_DIR: path.join(base, 'meta'), CACHE_DIR: path.join(base, 'cache'), OIDC_ISSUER: '', DATABASE_URL: kind === 'postgres' ? Object.assign(new URL(pgUrl), { pathname: `/${pgName}` }).href : '', ALDINE_DATASTORE: kind === 'json' ? 'json' : '' };
  const w = world(exp);
  w.o.dump();
  const stopped = kind === 'json' ? ['--app-stopped'] : [];

  // Eve's address was typed at sign-up by somebody who never confirmed it; Ben is here already.
  ask(env, `
    const u = { salt: 's', hash: 'h', createdAt: '2024-01-01T00:00:00.000Z' };
    await db().createUser({ ...u, id: 'squatter', email: 'eve@example.org', name: 'Not Eve', emailPending: { hash: 'x', expiresAt: '2030-01-01T00:00:00.000Z' } });
    await db().createUser({ ...u, id: 'ben-here', email: 'ben@example.org', name: 'Benjamin B.' });
  `);

  // ---- the dry run ----
  const before = [snapshot(base)];
  const plan = run(env, 'plan', '--from', exp);
  eq(plan.code, 3, `${kind}: the dry run says that something cannot move: ${plan.err}`);
  check(/2 of 3 projects would move/.test(plan.out), `${kind}: ${plan.out}`);
  check(/lost\.pdf.*damaged/.test(plan.out), `${kind}: the damaged file is named`);
  check(/never confirmed/.test(plan.out), `${kind}: the squatted address is named`);
  eq(snapshot(base), before[0], `${kind}: the dry run changed nothing`);

  // ---- the move ----
  if (kind === 'json') eq(run(env, 'move', '--from', exp).code, 1, 'json: refused while the server may run');
  eq(run({ ...env, AUTH_ENABLED: '' }, 'move', '--from', exp, ...stopped).code, 1, `${kind}: refused without accounts`);
  const first = run(env, 'move', '--from', exp, ...stopped);
  eq(first.code, 3, `${kind}: ${first.err}${first.out}`);
  check(/2 projects moved/.test(first.out), `${kind}: ${first.out}`);
  const state = (id) => { const root = path.join(env.META_DIR, 'overleaf-import'); return JSON.parse(fs.readFileSync(path.join(root, fs.readdirSync(root)[0], 'projects', `${id}.json`), 'utf8')); };
  const s = state(w.paper.id);
  const dir = path.join(env.DATA_DIR, 'projects', s.id);
  const all = () => ask(env, `const users = await db().listUsers(); const meta = await db().readMeta('${s.id}'); return { users, meta, comments: await db().loadComments('${s.id}'), invites: await db().listProjectInvitations('${s.id}'), opens: (await Promise.all(users.map((u) => db().getProjectOpen(u.id, '${s.id}')))).filter(Boolean), metas: await db().listMeta() };`);
  let now = all();
  const byEmail = (e) => now.users.find((u) => u.email === e);

  // people
  eq(byEmail('ben@example.org').id, 'ben-here', `${kind}: a confirmed address is the same person`);
  const ada = byEmail('ada@example.org');
  eq([ada.hash, !!ada.emailPending, ada.provider ?? null], ['', true, null], `${kind}: a new account opens by a reset link only`);
  check(!!byEmail('cyd@example.org').disabledAt, `${kind}: a suspended account stays shut`);
  eq(byEmail('dan@example.org').name, 'dan', `${kind}: without a name, the start of the address`);
  check(!JSON.stringify(now.users).includes('$2a$') && !now.users.some((u) => u.email === 'admin'), `${kind}: no old hash, no account without an address`);

  // rights
  eq(now.meta.ownerId, ada.id, `${kind}: the owner`);
  eq([...now.meta.share.collaborators].sort(), ['ben@example.org', 'cyd@example.org', 'dan@example.org'], `${kind}: who it is shared with`);
  eq(now.meta.share.roles, { 'cyd@example.org': 'view', 'dan@example.org': 'review', 'guest@example.org': 'review' }, `${kind}: with which rights`);
  eq(now.meta.share.links.map((l) => [l.role, l.members?.length ?? 0, l.token.length]), [['edit', 0, 43], ['view', 0, 43]], `${kind}: new share links; the squatter did not come in by one`);
  eq(now.invites.map((i) => [i.to, i.status]), [['guest@example.org', 'pending']], `${kind}: the open invitation`);
  eq(now.meta.engine, 'xelatex', `${kind}: the engine`);
  eq([now.meta.rootFile, now.meta.agentAccept, now.meta.name], ['main.tex', false, 'Paper "one"'], `${kind}: the main document and the settings of a new project`);
  eq(now.opens.map((x) => [x.userId === 'ben-here' ? 'ben' : 'dan', x.hidden, x.at, x.tags ?? []]).sort(), [['ben', true, null, ['Work']], ['dan', true, null, ['Overleaf trash']]], `${kind}: archived, trashed and tagged for each person`);

  // files
  const text = w.paper.doc('main.tex').lines.join('\n');
  eq(fs.readFileSync(path.join(dir, 'main.tex'), 'utf8'), text, `${kind}: the text, byte for byte, whatever .gitattributes asks for`);
  check(fs.readFileSync(path.join(dir, 'fig/plot.png')).equals(PNG), `${kind}: the picture`);
  eq(git(dir, 'show', 'HEAD:main.tex'), text, `${kind}: and in git`);
  git(dir, 'fsck', '--strict');

  // history
  const log = git(dir, 'log', '--reverse', '--format=%an|%aI|%s').trim().split('\n').map((l) => l.split('|'));
  eq(log.slice(0, 5).map((l) => [l[0], l[2]]), [
    ['Ada Lovelace', 'Add main.tex, sections/b.tex'],
    ['Benjamin B.', 'Edit main.tex'],
    ['Benjamin B.', 'Add fig/plot.png, rename sections/b.tex to sections/a.tex'],
    ['Fay Gone', 'Edit main.tex'],
    ['Benjamin B.', 'Edit main.tex'],
  ], `${kind}: who did what: ${JSON.stringify(log)}`);
  eq(log[0][1].slice(0, 19), '2023-05-01T06:01:00', `${kind}: when`);
  eq(log[5].slice(0, 1).concat(log[5][2]), ['Anonymous', 'Add .gitattributes'], `${kind}: somebody without an account`);
  eq(log.length, 6, `${kind}: the history ends in the files as they are, so no commit is added`);
  eq(git(dir, 'show', 'HEAD~2:main.tex'), 'Intro is here.\nSecond line with end.\nLast old stuff (kept) line.', `${kind}: an older version`);
  check(!git(dir, 'show', 'HEAD~1:main.tex').includes('old stuff'), `${kind}: what is marked as deleted is not in the text`);
  check(git(dir, 'log', '-1', '--format=%b', 'HEAD~1').includes('Co-authored-by: Ada Lovelace'), `${kind}: two authors of one version`);
  eq(git(dir, 'tag').trim().split('\n'), ['Beyond', 'Sent-to-Journal'], `${kind}: version labels`);
  eq(git(dir, 'rev-parse', 'Sent-to-Journal^{commit}'), git(dir, 'rev-parse', 'HEAD~3'), `${kind}: a label is on its version`);

  // comments and tracked changes
  const threads = now.comments;
  eq(threads.length, 4, `${kind}: two comments, two tracked changes`);
  const open = threads.find((c) => c.body === 'Is this right?');
  eq([open.author, open.authorId, open.createdAt, open.resolved, open.anchor.quote, open.anchor.from], ['Benjamin B.', 'ben-here', at('10:00:00'), false, 'Intro', 0], `${kind}: a comment in its place`);
  eq(open.replies.map((x) => [x.author, x.body, x.createdAt]), [['Ada Lovelace', 'Yes.', at('11:00:00')], ['Fay Gone', 'Fine.', at('12:00:00')]], `${kind}: with its replies`);
  check(threads.find((c) => c.body === 'Fix this').resolved, `${kind}: a resolved one`);
  const accept = (c) => text.slice(0, c.anchor.from) + c.suggestion + text.slice(c.anchor.to);
  const ins = threads.find((c) => c.tracked?.kind === 'insert');
  const del = threads.find((c) => c.tracked?.kind === 'delete');
  eq(accept(ins), text.replace('new words ', ''), `${kind}: undoing takes the insertion out`);
  eq(accept(del), text.replace('(kept)', 'old stuff (kept)'), `${kind}: undoing puts the deletion back`);
  const root = path.join(env.META_DIR, 'overleaf-import', fs.readdirSync(path.join(env.META_DIR, 'overleaf-import'))[0]);
  const kept = fs.readFileSync(path.join(root, 'kept', `${w.paper.id}.json`), 'utf8');
  check(kept.includes('hello chat') && kept.includes('on deleted text'), `${kind}: the chat and a thread without text are kept aside`);

  // what is hostile stays inside
  const evil = path.join(env.DATA_DIR, 'projects', state(w.evil.id).id);
  eq(fs.readdirSync(evil).sort(), ['.git', '_.git', '__', 'links', 'main.tex'], `${kind}: no file left its folder`);
  check(!fs.readFileSync(path.join(evil, '.git/config'), 'utf8').includes('fsmonitor') && !fs.existsSync(path.join(evil, '.git/hooks/post-checkout')), `${kind}: git's own folder is untouched`);
  eq(fs.readdirSync(env.DATA_DIR).sort(), ['projects', 'worktrees'], `${kind}: nothing else beside the projects`);
  eq(now.metas.find((m) => m.id === state(w.evil.id).id).share.links.map((l) => l.role), ['view'], `${kind}: a sharing link from before the end of 2026`);
  eq(ask(env, `return db().getProjectOpen('${ada.id}', '${state(w.evil.id).id}');`), { userId: ada.id, projectId: state(w.evil.id).id, at: null, branch: null, hidden: false }, `${kind}: who came in by a link has the project on their list`);
  check(state(w.evil.id).notes.some((n) => /trouble storing/.test(n.text)), `${kind}: a history Overleaf could not write is named`);
  const reports = path.join(root, 'reports');
  const report = path.join(reports, fs.readdirSync(reports)[0]);
  const html = fs.readFileSync(path.join(report, 'report.html'), 'utf8');
  check(!html.includes('<script>') && html.includes('&#34;one&#34;'), `${kind}: names in the report are text`);
  check(fs.readFileSync(path.join(report, 'projects.csv'), 'utf8').includes(`"'=cmd()`), `${kind}: and no formula in a spreadsheet`);
  check(fs.readFileSync(path.join(report, 'links.csv'), 'utf8').includes(`https://tex.example.org/p/${s.id}#link=`), `${kind}: the new link for the old one`);
  check(!now.metas.some((m) => m.name === 'Of a squatted address'), `${kind}: the project of the squatted address waits`);

  // ---- again: nothing new ----
  const kindOf = snapshot(env.DATA_DIR);
  const second = run(env, 'move', '--from', exp, ...stopped);
  check(/0 projects moved, 0 brought up to date, 2 did not change/.test(second.out), `${kind}: ${second.out}${second.err}`);
  eq(snapshot(env.DATA_DIR), kindOf, `${kind}: a second run changes no file`);

  // ---- a run that was killed ----
  const file = path.join(root, 'projects', `${w.evil.id}.json`);
  const half = JSON.parse(fs.readFileSync(file, 'utf8'));
  ask(env, `await db().deleteMeta('${half.id}');`);
  fs.writeFileSync(file, JSON.stringify({ ...half, stage: 'files' }));
  fs.rmSync(path.join(evil, 'main.tex'));
  const known = JSON.parse(fs.readFileSync(path.join(root, 'people.json'), 'utf8'));
  fs.writeFileSync(path.join(root, 'people.json'), JSON.stringify({ ...known, [w.ada]: { id: ada.id, planned: true, made: true } }));
  const dan = byEmail('dan@example.org');
  ask(env, `await db().deleteUser('${dan.id}');`);
  const third = run(env, 'move', '--from', exp, ...stopped);
  check(/1 project moved/.test(third.out) && fs.existsSync(path.join(evil, 'main.tex')), `${kind}: what was half done is done again: ${third.out}${third.err}`);
  check(!ask(env, `return db().findUserByEmail('dan@example.org');`), `${kind}: an account deleted here is not made again`);

  // ---- new work in Overleaf, none here ----
  const later = `${text}\nMore.`;
  const doc = w.paper.doc('main.tex');
  const edit = (from, to, when) => w.o.chunk(w.paper.id, from, { 'main.tex': { hash: w.o.blob(w.paper.id, doc.lines.join('\n')) }, 'sections/a.tex': { hash: w.o.blob(w.paper.id, 'A') }, 'fig/plot.png': { hash: w.o.blob(w.paper.id, PNG) }, '.gitattributes': { hash: w.o.blob(w.paper.id, '*.tex text eol=crlf\n') } }, [{ operations: [{ pathname: 'main.tex', textOperation: [doc.lines.join('\n').length, to.slice(doc.lines.join('\n').length)] }], timestamp: when, authors: [], v2Authors: [w.ada] }]);
  edit(7, later, '2023-07-01T10:00:00.000Z');
  doc.lines = later.split('\n');
  w.o.db.messages.push({ _id: newOid(), room_id: w.open.room, user_id: oid(w.ada), content: 'One more thing', timestamp: Date.parse('2023-07-01T11:00:00Z') });
  w.paper.project.readOnly_refs = [];
  const grown = doc.ranges.changes.find((c) => c.op.d);
  grown.op.d = 'very old stuff ';
  grown.metadata = { user_id: w.ben, ts: new Date('2023-07-01T10:05:00Z') };
  w.o.db.projects[2].owner_ref = oid(w.ada);
  w.o.dump();
  const head = git(dir, 'rev-parse', 'main').trim();
  const fourth = run(env, 'move', '--from', exp, ...stopped);
  check(/1 project moved, 1 brought up to date/.test(fourth.out), `${kind}: ${fourth.out}${fourth.err}`);
  eq([git(dir, 'rev-parse', 'main~1').trim(), fs.readFileSync(path.join(dir, 'main.tex'), 'utf8'), git(dir, 'log', '-1', '--format=%an')], [head, later, 'Ada Lovelace\n'], `${kind}: untouched here, main goes on`);
  now = all();
  eq(now.comments.find((c) => c.id === open.id).replies.map((x) => x.body), ['Yes.', 'Fine.', 'One more thing'], `${kind}: the new reply once`);
  eq(now.comments.filter((c) => c.id === del.id).map((c) => [c.author, c.createdAt, c.tracked.kind, c.suggestion.includes('very old stuff')]), [['Benjamin B.', '2023-07-01T10:05:00.000Z', 'delete', true]], `${kind}: a tracked change that grew has its new author, time and text`);
  eq(now.meta.share.collaborators.includes('cyd@example.org'), false, `${kind}: who was taken off in Overleaf is off here`);

  // ---- work on both sides ----
  fs.writeFileSync(path.join(dir, 'main.tex'), 'Written in Aldine.');
  git(dir, '-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-qam', 'here');
  const mine = git(dir, 'rev-parse', 'main').trim();
  ask(env, `await db().updateComments('${s.id}', (l) => l.filter((c) => c.id !== '${open.id}'));`);
  edit(8, `${later} Again.`, '2023-08-01T10:00:00.000Z');
  doc.lines = `${later} Again.`.split('\n');
  w.paper.project.publicAccesLevel = 'private';
  w.paper.project.owner_ref = oid(w.ben);
  w.paper.project.collaberator_refs = [oid(w.ada)];
  w.o.db.projectInvites = [];
  w.o.dump();
  const fifth = run(env, 'move', '--from', exp, ...stopped);
  eq([git(dir, 'rev-parse', 'main').trim(), fs.readFileSync(path.join(dir, 'main.tex'), 'utf8')], [mine, 'Written in Aldine.'], `${kind}: work done here stays: ${fifth.err}`);
  const branch = git(dir, 'branch', '--format=%(refname:short)').trim().split('\n').find((b) => b.startsWith('overleaf-'));
  eq(git(dir, 'show', `${branch}:main.tex`), `${later} Again.`, `${kind}: Overleaf's newer version is on a branch`);
  check(fifth.out.includes(branch), `${kind}: and the report says so`);
  now = all();
  check(now.meta.share.links.every((l) => l.revokedAt), `${kind}: link sharing turned off in Overleaf ends here`);
  eq([now.meta.ownerId, now.meta.share.collaborators.includes('ada@example.org'), now.meta.share.collaborators.includes('ben@example.org')], ['ben-here', true, false], `${kind}: a new owner in Overleaf`);
  eq(now.invites.filter((i) => i.status === 'pending'), [], `${kind}: an invitation taken back`);
  check(!now.comments.some((c) => c.id === open.id), `${kind}: a comment deleted here stays deleted`);

  // ---- a new account's first sign-in ----
  const reset = ask(env, `
    const auth = await import(${JSON.stringify(new URL('../src/auth.ts', import.meta.url).href)});
    const r = await auth.requestReset('ada@example.org');
    await auth.resetPassword(r.token, 'a new password');
    const u = await db().findUserByEmail('ada@example.org');
    return { id: u.id, pending: !!u.emailPending, hash: !!u.hash };
  `);
  eq(reset, { id: ada.id, pending: false, hash: true }, `${kind}: the reset link opens the account that owns the projects`);
  console.log(`overleaf-import, ${kind}: ok`);
}
// ---- passages that read alike: each thread keeps its own through later work ----
{
  const base = path.join(tmp, 'alike');
  const exp = path.join(base, 'export');
  const env = { AUTH_ENABLED: '1', DATA_DIR: path.join(base, 'data'), META_DIR: path.join(base, 'meta'), CACHE_DIR: path.join(base, 'cache'), OIDC_ISSUER: '', DATABASE_URL: '', ALDINE_DATASTORE: '' };
  const o = new FakeOverleaf(exp);
  const ada = o.user('ada@example.org', 'Ada', 'Lovelace');
  const entry = (n) => `\n@article{ref${n},\n  author = {Lovelace, Ada},\n  title = {Notes on the engine},\n  journal = {Memoirs},\n  volume = {3},\n  pages = {666--731},\n  publisher = {Taylor},\n  note = {Translated with notes},\n  year = {1843},\n}\n`;
  const bib = Array.from({ length: 12 }, (_, n) => entry(n)).join('');
  const p = o.project(ada, 'Alike', { docs: { 'main.tex': 'x', 'refs.bib': bib } });
  const marked = [3, 4, 7, 10];
  const mark = () => { p.doc('refs.bib').ranges = { changes: marked.map((n) => ({ id: `c${n}`, op: { i: entry(n), p: p.doc('refs.bib').lines.join('\n').indexOf(entry(n)) }, metadata: { user_id: oid(ada), ts: new Date(at('10:00:00')) } })) }; };
  mark();
  o.chunk(p.id, 0, {}, [{ operations: [{ pathname: 'main.tex', file: { hash: o.blob(p.id, 'x') } }, { pathname: 'refs.bib', file: { hash: o.blob(p.id, bib) } }], timestamp: at('06:00:00'), authors: [], v2Authors: [ada] }]);
  o.dump();
  const first = run(env, 'move', '--from', exp);
  eq(first.code, 0, `alike: moved: ${first.out}${first.err}`);
  const root = path.join(env.META_DIR, 'overleaf-import', fs.readdirSync(path.join(env.META_DIR, 'overleaf-import'))[0]);
  const { id } = JSON.parse(fs.readFileSync(path.join(root, 'projects', `${p.id}.json`), 'utf8'));
  const file = path.join(env.DATA_DIR, 'projects', id, 'refs.bib');
  /** The entries the threads stand on after a line above: pulled into the file, and typed by somebody who opened it. Leaves all as it was. */
  const stand = () => {
    const yjs = path.join(env.META_DIR, 'yjs');
    fs.cpSync(yjs, `${yjs}-was`, { recursive: true });
    const was = fs.readFileSync(file, 'utf8');
    const out = ask(env, `
      const { withPlaces } = await import(${JSON.stringify(new URL('../src/commentPlaces.ts', import.meta.url).href)});
      const { hocuspocus } = await import(${JSON.stringify(new URL('../src/collab.ts', import.meta.url).href)});
      const fs = await import('node:fs');
      const file = ${JSON.stringify(file)}, was = fs.readFileSync(file, 'utf8'), line = '% a line above\\n';
      const on = async () => (await withPlaces('${id}', await db().loadComments('${id}'))).map((c) => (c.at ? Number(/ref(\\d+)/.exec((line + was).slice(c.at.from))[1]) : c.lost)).sort((a, b) => a - b);
      fs.writeFileSync(file, line + was);
      const pulled = await on();
      fs.writeFileSync(file, was);
      const c = await hocuspocus.openDirectConnection('${id}::main::refs.bib', {});
      await c.transact((d) => { d.getText('content').insert(0, line); });
      return { pulled, typed: await on() };
    `);
    fs.writeFileSync(file, was);
    fs.rmSync(yjs, { recursive: true });
    fs.renameSync(`${yjs}-was`, yjs);
    return out;
  };
  eq(stand(), { pulled: marked, typed: marked }, 'alike: after an edit elsewhere');
  const next = `% from Overleaf\n${bib}`;
  o.chunk(p.id, 1, { 'main.tex': { hash: o.blob(p.id, 'x') }, 'refs.bib': { hash: o.blob(p.id, bib) } }, [{ operations: [{ pathname: 'refs.bib', textOperation: ['% from Overleaf\n', bib.length] }], timestamp: '2023-07-01T10:00:00.000Z', authors: [], v2Authors: [ada] }]);
  p.doc('refs.bib').lines = next.split('\n');
  mark();
  o.dump();
  const again = run(env, 'move', '--from', exp);
  eq([again.code, fs.readFileSync(file, 'utf8')], [0, next], `alike: a later run: ${again.out}${again.err}`);
  eq(stand(), { pulled: marked, typed: marked }, 'alike: and after a later run');
  console.log('overleaf-import, passages that read alike: ok');
}

// ---- a later run that is killed after each of its steps ----
{
  const steps = ['git', 'updateMeta', 'updateComments', 'setInvitation', 'setLastEdit'];
  const world2 = (base) => {
    const exp = path.join(base, 'export');
    const w = world(exp);
    w.o.dump();
    const env = { AUTH_ENABLED: '1', ALDINE_PUBLIC_URL: 'https://tex.example.org', DATA_DIR: path.join(base, 'data'), META_DIR: path.join(base, 'meta'), CACHE_DIR: path.join(base, 'cache'), OIDC_ISSUER: '', DATABASE_URL: '', ALDINE_DATASTORE: '' };
    run(env, 'move', '--from', exp);
    const doc = w.paper.doc('main.tex');
    const text = doc.lines.join('\n');
    w.o.chunk(w.paper.id, 7, { 'main.tex': { hash: w.o.blob(w.paper.id, text) }, 'sections/a.tex': { hash: w.o.blob(w.paper.id, 'A') }, 'fig/plot.png': { hash: w.o.blob(w.paper.id, PNG) }, '.gitattributes': { hash: w.o.blob(w.paper.id, '*.tex text eol=crlf\n') } }, [{ operations: [{ pathname: 'main.tex', textOperation: [text.length, '\nMore.'] }], timestamp: '2023-07-01T10:00:00.000Z', authors: [], v2Authors: [w.ada] }]);
    doc.lines = `${text}\nMore.`.split('\n');
    w.o.db.projectHistoryLabels.push({ _id: newOid(), project_id: oid(w.paper.id), user_id: oid(w.ada), comment: 'Second round', version: 8, created_at: new Date('2023-07-01T10:01:00Z') });
    w.o.db.messages.push({ _id: newOid(), room_id: w.open.room, user_id: oid(w.ada), content: 'One more thing', timestamp: Date.parse('2023-07-01T11:00:00Z') });
    w.o.db.projectInvites.push({ ...w.o.db.projectInvites[0], _id: newOid(), email: 'second@example.org' });
    w.paper.project.tokens = { ...w.paper.project.tokens, readOnly: 'zyxwvutsrqpo' };
    w.o.dump();
    const root = path.join(env.META_DIR, 'overleaf-import', fs.readdirSync(path.join(env.META_DIR, 'overleaf-import'))[0]);
    const file = path.join(root, 'projects', `${w.paper.id}.json`);
    const id = JSON.parse(fs.readFileSync(file, 'utf8')).id;
    const dir = path.join(env.DATA_DIR, 'projects', id);
    const seen = () => ({
      head: git(dir, 'rev-parse', 'main'), branches: git(dir, 'branch', '--format=%(refname:short)'), status: git(dir, 'status', '--porcelain'), tags: git(dir, 'tag'),
      ...ask(env, `const m = await db().readMeta('${id}'); const c = await db().loadComments('${id}'); return { links: m.share.links.map((l) => [l.role, !!l.revokedAt]), who: m.share.collaborators.length, roles: Object.values(m.share.roles).sort(), comments: c.map((x) => [x.body, x.replies.map((y) => y.body)]), invites: (await db().listProjectInvitations('${id}')).map((i) => [i.to, i.status]).sort() };`),
    });
    return { env, exp, file, seen };
  };
  const whole = world2(path.join(tmp, 'whole'));
  run(whole.env, 'move', '--from', whole.exp);
  const { head: _h, ...want } = whole.seen();
  eq([want.branches, want.tags, want.links.length, want.invites.length], ['main\n', 'Beyond\nSecond-round\nSent-to-Journal\n', 3, 2], `later run, not killed: ${JSON.stringify(want)}`);
  for (const step of steps) {
    const c = world2(path.join(tmp, `cut-${step}`));
    const before = fs.readFileSync(c.file, 'utf8');
    const cut = path.join(tmp, `cut-${step}.mts`);
    const at = step === 'git' ? 'updateMeta' : step;
    fs.writeFileSync(cut, `const { initDb, db } = await import(${JSON.stringify(new URL('../src/db/index.ts', import.meta.url).href)});
      await initDb(); const d = db() as any; const real = d.${at}.bind(d);
      d.${at} = async (...a: unknown[]) => { ${step === 'git' ? '' : 'await real(...a);'} process.kill(process.pid, 'SIGKILL'); await new Promise(() => {}); };
      process.argv = [process.argv[0], 'x', 'move', '--from', ${JSON.stringify(c.exp)}];
      await import(${JSON.stringify(new URL('../src/cli/overleaf-import.ts', import.meta.url).href)});`);
    const killed = spawnSync(process.execPath, [tsx, cut], { env: { ...process.env, ...c.env }, encoding: 'utf8' });
    check(killed.signal === 'SIGKILL' || killed.status === 137, `${step}: killed: ${killed.status} ${killed.stderr}`);
    // The worst case after git: the state was not written either.
    if (step === 'git') { const s = JSON.parse(before); fs.writeFileSync(c.file, JSON.stringify({ ...s, stage: 'update', under: { tags: ['Beyond', 'Sent-to-Journal'], links: {} } })); }
    fs.rmSync(path.join(path.dirname(c.file), '..', 'lock'), { force: true });
    const again = run(c.env, 'move', '--from', c.exp);
    const { head: _x, ...got } = c.seen();
    eq(got, want, `a later run killed after ${step} ends as if it had not been: ${again.out}${again.err}`);
  }
  console.log('overleaf-import, killed later runs: ok');
}
if (pgUrl) await admin(`DROP DATABASE ${pgName}`);

// ---- a trial with one person's projects, and the university's sign-on ----
{
  const base = path.join(tmp, 'trial');
  const exp = path.join(base, 'export');
  const env = { AUTH_ENABLED: '1', DATA_DIR: path.join(base, 'data'), META_DIR: path.join(base, 'meta'), CACHE_DIR: path.join(base, 'cache'), OIDC_ISSUER: 'https://sso.example.org', OIDC_CLIENT_ID: 'aldine', DATABASE_URL: '', ALDINE_DATASTORE: '' };
  const w = world(exp);
  w.o.dumpFolder(true);
  const r = run(env, 'move', '--from', exp, '--owner', 'ada@example.org');
  eq(r.code, 0, `trial: ${r.err}${r.out}`);
  const got = ask(env, `
    const auth = await import(${JSON.stringify(new URL('../src/auth.ts', import.meta.url).href)});
    const users = await db().listUsers();
    const ada = users.find((u) => u.email === 'ada@example.org');
    const signedIn = await auth.findOrCreateOAuth({ email: 'Ada@example.org', name: 'Ada K.', subject: 'oidc:https://sso.example.org#42' }, 'oidc');
    const other = await auth.findOrCreateOAuth({ email: 'ada@example.org', name: 'X', subject: 'oidc:https://sso.example.org#43' }, 'oidc').then(() => 'in', () => 'refused');
    return { emails: users.map((u) => u.email).sort(), same: signedIn.id === ada.id, provider: ada.provider, other, reset: await auth.requestReset('ada@example.org'), projects: (await db().listMeta()).map((m) => [m.name, m.ownerId === ada.id]) };
  `);
  eq(got, { emails: ['ada@example.org', 'ben@example.org', 'cyd@example.org', 'dan@example.org', 'eve@example.org'], same: true, provider: 'oidc', other: 'refused', reset: null, projects: [['Paper "one"', true]] }, 'trial: only the people of the chosen projects, and the first sign-on opens the right account');
  const none = run(env, 'move', '--from', exp, '--owner', 'nobody@example.org');
  check(none.code === 1 && none.err.includes('no account with the address'), 'trial: a mistyped address is said');
  console.log('overleaf-import, trial: ok');
}
fs.rmSync(tmp, { recursive: true, force: true });
