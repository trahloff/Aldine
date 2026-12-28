/**
 * DataStore conformance suite: the SAME assertions run against SqliteStore,
 * JsonStore and PgStore, so the backends can't silently diverge (id
 * validation, duplicate-email message, aliasing, ordering, usage math).
 *
 * SqliteStore and JsonStore run always (mkdtemp). PgStore runs only when TEST_DATABASE_URL
 * is set (CI provides a postgres service); otherwise that leg is skipped with
 * a log line, not a failure — local `npm run test:db` stays dependency-free.
 *
 * Data uses unique suffixes and relative assertions, so re-running against a
 * non-empty database is safe (no schema/truncate gymnastics needed).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { Vault, resealStore, sealed } from '../src/db/vault.ts';
import { check, eq, throws } from './assert.mjs';
import { firstExpiry, renewIfDue } from '../src/sessions.ts';

const uniq = () => crypto.randomBytes(6).toString('hex');

/** Reaches past the interface into a backend's own rows, to plant what an
 *  earlier release stored and to see what this one stores. */
function rawRows(store, label) {
  const tables = { sessions: ['sid', 'sessionsPath'], resets: ['token', 'resetsPath'] };
  if (label === 'JsonStore') return {
    keys: async (table) => Object.keys(store.read(store[tables[table][1]], {})),
    plant: async (table, key, row) => { const file = store[tables[table][1]]; const all = store.read(file, {}); all[key] = row; store.write(file, all); },
  };
  if (label === 'SqliteStore') return {
    keys: async (table) => store.db.prepare(`SELECT ${tables[table][0]} AS k FROM ${table}`).all().map((r) => r.k),
    plant: async (table, key, row) => table === 'sessions'
      ? store.db.prepare('INSERT INTO sessions(sid,user_id,exp,created_at) VALUES(?,?,?,?)').run(key, row.userId, row.exp, row.createdAt)
      : store.db.prepare('INSERT INTO resets(token,user_id,exp) VALUES(?,?,?)').run(key, row.userId, row.exp),
  };
  return {
    keys: async (table) => (await store.pool.query(`SELECT ${tables[table][0]} AS k FROM ${table}`)).rows.map((r) => r.k),
    plant: async (table, key, row) => table === 'sessions'
      ? store.pool.query('INSERT INTO sessions(sid,user_id,exp,created_at) VALUES($1,$2,$3,$4)', [key, row.userId, row.exp, row.createdAt])
      : store.pool.query('INSERT INTO resets(token,user_id,exp) VALUES($1,$2,$3)', [key, row.userId, row.exp]),
  };
}

/** Every kind of comment write at once, through comments.ts, on the datastore `env` selects. */
async function runCommentWrites(label, env) {
  const { config } = await import('../src/config.ts');
  const { initDb, closeDb, db } = await import('../src/db/index.ts');
  const c = await import('../src/comments.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-comment-writes-'));
  config.metaRoot = dir;
  for (const k of ['DATABASE_URL', 'ALDINE_DATASTORE']) delete process.env[k];
  Object.assign(process.env, env);
  await initDb();
  const p = `cc${uniq()}`;
  await db().writeMeta({ id: p, name: 'P', rootFile: 'main.tex', engine: 'pdf', createdAt: new Date().toISOString() });
  const make = (body, file = 'a.tex') => c.addComment(p, { branch: 'main', file, anchor: { from: 0, to: 3, quote: 'abc' }, author: 'Ada', body, suggestion: 'x' });
  const all = await Promise.all(['reply', 'resolve', 'assign', 'edit', 'delete', 'accept', 'refused', 'move'].map((b) => make(b, b === 'move' ? 'old.tex' : 'a.tex')));
  eq((await c.listComments(p, 'main')).length, all.length, `${label}: comments added at once all stay`);
  const [reply, resolve, assign, edit, del, accept, refused, move] = all.map((x) => x.id);
  await Promise.all([
    ...Array.from({ length: 10 }, (_, n) => c.replyComment(p, reply, 'Ben', `r${n}`)),
    c.resolveComment(p, resolve, true),
    c.assignComment(p, assign, { id: 'u1', name: 'Ben' }),
    c.editComment(p, edit, { body: 'edited' }),
    c.deleteComment(p, del),
    c.resolvedByApplying(p, accept, async (applied) => applied()),
    c.resolvedByApplying(p, refused, async () => {}),
    c.movePath(p, 'main', 'old.tex', 'new.tex', false),
    ...Array.from({ length: 10 }, (_, n) => make(`more ${n}`)),
  ]);
  const now = await c.listComments(p, 'main');
  const at = (id) => now.find((x) => x.id === id);
  eq([at(reply)?.replies.length, at(resolve)?.resolved, at(assign)?.assignee?.name, at(edit)?.body, at(del), at(accept)?.resolved, at(refused)?.resolved, at(move)?.file, now.length],
    [10, true, 'Ben', 'edited', undefined, true, false, 'new.tex', 17], `${label}: replies, resolve, assign, edit, delete, accept, move and new comments at once: none is lost or undone`);
  await closeDb();
  for (const k of Object.keys(env)) delete process.env[k];
  fs.rmSync(dir, { recursive: true, force: true });
}

/** Settings of one account, and of one project, saved at once by the functions the routes use. */
async function runRecordWrites(label, env) {
  const { config } = await import('../src/config.ts');
  const { initDb, closeDb, db } = await import('../src/db/index.ts');
  const auth = await import('../src/auth.ts');
  const projects = await import('../src/store.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-record-writes-'));
  config.metaRoot = dir;
  for (const k of ['DATABASE_URL', 'ALDINE_DATASTORE']) delete process.env[k];
  Object.assign(process.env, env);
  await initDb();
  // Two rounds of overlap whatever the datastore: every read is answered a moment later.
  const s = db();
  for (const read of ['getUser', 'readMeta']) {
    s[read] = async (...args) => { const v = await Object.getPrototypeOf(s)[read].apply(s, args); await new Promise((r) => setTimeout(r, 20)); return v; };
  }
  const email = `rw-${uniq()}@example.com`;
  const { id } = await auth.register(email, 'password123', 'Ada');
  const { token } = await auth.requestReset(email);
  await Promise.all([
    auth.setName(id, 'Ada L.'),
    auth.setTour(id, { version: 1, home: 'done', editor: null }),
    auth.setCommentMail(id, false),
    auth.setCommitEmail(id, 'ada@example.org'),
    // hashing takes longer than all the others: here it holds the oldest copy when it writes
    auth.resetPassword(token, 'new-password'),
  ]);
  const u = await s.getUser(id);
  eq([u.name, u.tour?.home, u.commentMail, u.commitEmail], ['Ada L.', 'done', 'off', 'ada@example.org'], `${label}: name, tour, emails and password saved at once all stay`);
  const real = Object.getPrototypeOf(s).updateUser;
  s.updateUser = async (...args) => { delete s.updateUser; await auth.changePassword(id, 'new-password', 'newer-password'); return real.apply(s, args); };
  await auth.setName(id, 'Ada King');
  await auth.login(email, 'newer-password');
  await throws(() => auth.login(email, 'new-password'), 'Incorrect email or password', `${label}: a name saved beside a password change does not bring the old password back`);
  eq((await s.getUser(id)).name, 'Ada King', `${label}: and the name is saved`);

  const p = `rw${uniq()}`;
  await s.writeMeta({ id: p, name: 'P', rootFile: 'main.tex', engine: 'pdf', createdAt: new Date().toISOString(), deletedAt: 'x', share: { collaborators: ['a@example.org'], links: [{ id: 'l1', role: 'edit', createdAt: 'x' }] } });
  const revoke = () => projects.updateMeta(p, (m) => ({ ...m, share: { collaborators: [], links: m.share.links.map((l) => ({ ...l, revokedAt: 'now' })) } }));
  await Promise.all([projects.restoreProject(p), revoke()]);
  await Promise.all([projects.softDeleteProject(p), projects.updateMeta(p, (m) => ({ ...m, name: 'Q' }))]);
  const m = await s.readMeta(p);
  eq([m.share.collaborators, m.share.links[0].revokedAt, m.name, typeof m.deletedAt], [[], 'now', 'Q', 'string'], `${label}: a removed member, a revoked link and a new name stay when the project is restored or trashed at once`);
  /** Runs `other` once, right before or after the store's next `method`. */
  const at = (when, method, other) => {
    const own = Object.hasOwn(s, method) ? s[method] : null;
    const back = () => { if (own) s[method] = own; else delete s[method]; };
    s[method] = async (...args) => {
      back();
      if (when === 'before') await other();
      const v = await s[method](...args);
      if (when === 'after') await other();
      return v;
    };
    return back;
  };
  const outcome = (promise) => promise.then(() => 'ok', (err) => err.message);
  const LINK = 'This reset link is invalid or has expired';

  // A sign-in that checked the old password stores its session after the change ended them all.
  {
    let sid;
    const { hash } = await auth.passwordSignIn(email, 'newer-password');
    const create = Object.getPrototypeOf(s).createSession;
    let changed;
    s.createSession = async (...args) => { delete s.createSession; [sid] = args; changed = await auth.changePassword(id, 'newer-password', 'password-3'); return create.apply(s, args); };
    eq(await outcome(auth.createSession(id, undefined, undefined, hash)), 'Incorrect email or password', `${label}: a sign-in with the old password beside a password change is refused`);
    eq(await s.getSession(sid), null, `${label}: and leaves no session`);
    check(await auth.verifyToken(await auth.createSession(id, undefined, undefined, changed.hash)), `${label}: whoever changed it stays signed in`);
  }

  // Reset links beside a password change, and one link used twice.
  {
    const link = async () => (await auth.requestReset(email)).token;
    let token = await link();
    at('after', 'getReset', () => auth.changePassword(id, 'password-3', 'password-4'));
    eq(await outcome(auth.resetPassword(token, 'from-link')), LINK, `${label}: a password changed after the link was looked up stays`);
    token = await link();
    at('before', 'deleteReset', () => auth.changePassword(id, 'password-4', 'password-5'));
    eq(await outcome(auth.resetPassword(token, 'from-link')), LINK, `${label}: one changed while the link's password was hashed stays`);
    token = await link();
    at('before', 'updateUser', () => auth.changePassword(id, 'password-5', 'password-6'));
    eq(await outcome(auth.resetPassword(token, 'from-link')), LINK, `${label}: and one changed right before the link's is stored`);
    await auth.login(email, 'password-6');
    token = await link();
    const twice = await Promise.all(['twice-one', 'twice-two'].map((pw) => outcome(auth.resetPassword(token, pw))));
    eq(twice.sort(), [LINK, 'ok'].sort(), `${label}: a link used twice at once works once`);
    const [a, b] = [await link(), await link()];
    const two = await Promise.all([outcome(auth.resetPassword(a, 'link-one1')), outcome(auth.resetPassword(b, 'link-two2'))]);
    eq(two.filter((r) => r === 'ok').length, 1, `${label}: so do two links used at once`);
  }

  // The address is confirmed while a new link for it is made.
  {
    const mail = `rwc-${uniq()}@example.com`;
    const fresh = await auth.register(mail, 'password123', 'Bea');
    const undo = ['setEmailPending', 'updateUser'].map((m) => at('before', m, async () => { undo.forEach((f) => f()); await s.setEmailPending(fresh.id, null); }));
    eq(await auth.reissueConfirmation(fresh.id), null, `${label}: no new link for an address confirmed meanwhile`);
    undo.forEach((f) => f());
    eq((await s.getUser(fresh.id)).emailPending, undefined, `${label}: and it stays confirmed`);
  }

  // The trash sweep beside a restore: whichever comes first is final.
  {
    const old = { name: 'P', rootFile: 'main.tex', engine: 'pdf', createdAt: '2026-01-01T00:00:00.000Z', deletedAt: '2026-01-02T00:00:00.000Z' };
    const [kept, gone] = [`rk${uniq()}`, `rg${uniq()}`];
    await s.writeMeta({ ...old, id: kept });
    at('after', 'listMeta', () => projects.restoreProject(kept));
    check(!(await projects.purgeExpiredTrash(30)).includes(kept), `${label}: the sweep passes over a project restored since it looked`);
    eq((await s.readMeta(kept))?.deletedAt, undefined, `${label}: which is still there`);
    await s.writeMeta({ ...old, id: gone });
    let restored;
    check((await projects.purgeExpiredTrash(30, async (m) => { if (m.id === gone) restored = await outcome(projects.restoreProject(gone)); })).includes(gone), `${label}: an expired one is removed`);
    eq([restored, await s.readMeta(gone)], ['project not found', null], `${label}: and a restore that comes too late is refused, not answered with ok`);
    await s.writeMeta({ ...old, id: gone });
    await projects.claimForPurge(gone);
    await projects.softDeleteProject(gone);
    check((await projects.purgeExpiredTrash(30)).includes(gone), `${label}: a removal cut short is finished by the next sweep`);
    await s.deleteMeta(kept);
  }
  await closeDb();
  for (const k of Object.keys(env)) delete process.env[k];
  fs.rmSync(dir, { recursive: true, force: true });
}

async function runSuite(store, label) {
  await store.init();
  /** Stores `u` whole, whatever is stored. */
  const put = (u) => store.updateUser(u.id, () => u);
  const t = uniq();

  // ---- users ----
  const user = { id: `u1-${t}`, email: `a-${t}@example.com`, name: 'Ada', salt: 's', hash: 'h', createdAt: new Date().toISOString() };
  await store.createUser(user);
  eq(await store.getUser(user.id), user, `${label}: getUser roundtrip`);
  eq(await store.findUserByEmail(user.email), user, `${label}: findUserByEmail`);
  check((await store.getUser(`missing-${t}`)) === null, `${label}: getUser missing → null`);

  await throws(
    () => store.createUser({ ...user, id: `u2-${t}` }),
    'An account with that email already exists',
    `${label}: duplicate email message`,
  );

  // Mutating a returned row must not change the store (no aliasing).
  const alias = await store.getUser(user.id);
  alias.hash = 'TAMPERED';
  eq((await store.getUser(user.id)).hash, 'h', `${label}: getUser result is a copy`);

  // Mutating the object we passed in must not change the store either.
  user.name = 'TAMPERED';
  eq((await store.getUser(user.id)).name, 'Ada', `${label}: createUser stored a copy`);
  user.name = 'Ada';

  await put({ ...user, name: 'Ada L.' });
  eq((await store.getUser(user.id)).name, 'Ada L.', `${label}: updateUser`);

  // read-change-write with nothing in between
  const first = await store.getUser(user.id);
  await Promise.all(Array.from({ length: 10 }, (_, n) => store.updateUser(user.id, (u) => ({ ...u, name: `${u.name}${n}` }))));
  eq([...(await store.getUser(user.id)).name].sort().join(''), [...`${first.name}0123456789`].sort().join(''), `${label}: ten updateUser at once each see the one before`);
  await throws(() => store.updateUser(user.id, () => { throw new Error('not this one'); }), 'not this one', `${label}: a change that throws is the caller's error`);
  check((await store.updateUser(user.id, () => null)).name.endsWith((await store.getUser(user.id)).name), `${label}: updateUser writing nothing answers what is stored`);
  check((await store.updateUser(`missing-${t}`, (u) => u)) === null, `${label}: updateUser of a missing account is null`);
  eq((await put(first)).name, first.name, `${label}: updateUser answers what it stored`);

  // ---- signupNote: what a sign-up that waits for approval wrote ----
  check((await store.getUser(user.id)).signupNote === undefined, `${label}: signupNote absent by default`);
  await put({ ...(await store.getUser(user.id)), signupNote: 'Thesis group, Example University' });
  eq((await store.getUser(user.id)).signupNote, 'Thesis group, Example University', `${label}: updateUser writes signupNote`);
  eq((await store.listUsers()).find((u) => u.id === user.id).signupNote, 'Thesis group, Example University', `${label}: listUsers carries signupNote`);
  const { signupNote: _noNote, ...withoutNote } = await store.getUser(user.id);
  await put(withoutNote);
  check((await store.getUser(user.id)).signupNote === undefined, `${label}: updateUser without it clears signupNote`);
  const noted = { id: `un-${t}`, email: `n-${t}@example.com`, name: 'Noa', salt: 's', hash: 'h', createdAt: new Date().toISOString(), signupNote: 'Lab of Example' };
  await store.createUser(noted);
  eq(await store.getUser(noted.id), noted, `${label}: signupNote roundtrips through createUser/getUser`);

  // ---- commentMail: mention and assignment emails turned off ----
  check((await store.getUser(user.id)).commentMail === undefined, `${label}: commentMail absent by default`);
  await put({ ...(await store.getUser(user.id)), commentMail: 'off' });
  eq((await store.getUser(user.id)).commentMail, 'off', `${label}: updateUser writes commentMail`);
  const { commentMail: _noMail, ...withoutMail } = await store.getUser(user.id);
  await put(withoutMail);
  check((await store.getUser(user.id)).commentMail === undefined, `${label}: updateUser without it clears commentMail`);

  // ---- tour: how far the person got through the onboarding tour ----
  check((await store.getUser(user.id)).tour === undefined, `${label}: tour absent by default`);
  const tour = { version: 1, home: 'done', editor: null, at: '2026-12-10T09:00:00.000Z' };
  await put({ ...(await store.getUser(user.id)), tour });
  eq((await store.getUser(user.id)).tour, tour, `${label}: updateUser writes tour`);
  eq((await store.listUsers()).find((u) => u.id === user.id).tour, tour, `${label}: listUsers carries tour`);
  const { tour: _noTour, ...withoutTour } = await store.getUser(user.id);
  await put(withoutTour);
  check((await store.getUser(user.id)).tour === undefined, `${label}: updateUser without it clears tour`);
  const toured = { id: `ut-${t}`, email: `t-${t}@example.com`, name: 'Tia', salt: 's', hash: 'h', createdAt: new Date().toISOString(), tour: { version: 1, home: 'skipped', editor: 'skipped', at: '2026-12-10T09:00:00.000Z' } };
  await store.createUser(toured);
  eq(await store.getUser(toured.id), toured, `${label}: tour roundtrips through createUser/getUser`);

  // ---- groupAdmin: when a directory last named the person an administrator ----
  await put({ ...(await store.getUser(user.id)), groupAdmin: '2026-12-28T09:00:00.000Z' });
  eq((await store.getUser(user.id)).groupAdmin, '2026-12-28T09:00:00.000Z', `${label}: updateUser writes groupAdmin`);
  const { groupAdmin: _noAdmin, ...withoutAdmin } = await store.getUser(user.id);
  await put(withoutAdmin);
  check((await store.getUser(user.id)).groupAdmin === undefined, `${label}: updateUser without it clears groupAdmin`);
  const directed = { id: `ugus-${t}`, email: `gus-${t}@example.com`, name: 'Gus', salt: 's', hash: '', createdAt: new Date().toISOString(), provider: 'ldap', subject: `ldap:entryuuid:${t}`, groupAdmin: '2026-12-28T09:00:00.000Z' };
  await store.createUser(directed);
  eq(await store.getUser(directed.id), directed, `${label}: groupAdmin roundtrips through createUser/getUser`);

  // ---- commitEmail: the account's own author address for commits ----
  check((await store.getUser(user.id)).commitEmail === undefined, `${label}: commitEmail absent by default`);
  await put({ ...(await store.getUser(user.id)), commitEmail: 'ada@users.noreply.github.com' });
  eq((await store.getUser(user.id)).commitEmail, 'ada@users.noreply.github.com', `${label}: updateUser writes commitEmail`);
  eq((await store.findUserByEmail(user.email)).commitEmail, 'ada@users.noreply.github.com', `${label}: findUserByEmail carries commitEmail`);
  const { commitEmail: _cleared, ...withoutCommitEmail } = await store.getUser(user.id);
  await put(withoutCommitEmail);
  check((await store.getUser(user.id)).commitEmail === undefined, `${label}: updateUser without it clears commitEmail`);
  const committer = { id: `uc-${t}`, email: `c-${t}@example.com`, name: 'Cy', salt: 's', hash: 'h', createdAt: new Date().toISOString(), commitEmail: 'cy@example.org' };
  await store.createUser(committer);
  eq(await store.getUser(committer.id), committer, `${label}: commitEmail roundtrips through createUser/getUser`);

  // touchUser writes only lastSeenAt: a concurrent password change must survive.
  check((await store.getUser(user.id)).lastSeenAt === undefined, `${label}: lastSeenAt absent by default`);
  await put({ ...user, name: 'Ada L.', hash: 'h2' });
  await store.touchUser(user.id, '2026-09-10T10:00:00.000Z');
  const touched = await store.getUser(user.id);
  eq(touched.lastSeenAt, '2026-09-10T10:00:00.000Z', `${label}: touchUser sets lastSeenAt`);
  eq(touched.hash, 'h2', `${label}: touchUser leaves the rest of the row alone`);
  await store.touchUser(`missing-${t}`, '2026-09-10T10:00:00.000Z'); // no throw, no row
  check((await store.getUser(`missing-${t}`)) === null, `${label}: touchUser of a missing user creates nothing`);
  const listed = (await store.listUsers()).filter((u) => u.id === user.id);
  eq(listed, [touched], `${label}: listUsers includes lastSeenAt`);

  // ---- emailPending: a password sign-up's unconfirmed address ----
  check(touched.emailPending === undefined, `${label}: a user without the marker reads back without it (confirmed)`);
  const pending = { hash: 'a'.repeat(64), expiresAt: '2026-11-01T00:00:00.000Z' };
  const signup = { id: `u6-${t}`, email: `p-${t}@example.com`, name: 'Pat', salt: 's', hash: 'h', createdAt: new Date().toISOString(), emailPending: pending };
  await store.createUser(signup);
  eq(await store.getUser(signup.id), signup, `${label}: emailPending roundtrips through createUser/getUser`);
  eq((await store.findUserByEmail(signup.email)).emailPending, pending, `${label}: findUserByEmail carries emailPending`);
  eq((await store.listUsers()).find((u) => u.id === signup.id).emailPending, pending, `${label}: listUsers carries emailPending`);
  const next = { hash: 'b'.repeat(64), expiresAt: '2026-11-08T00:00:00.000Z' };
  await put({ ...signup, hash: 'h2' });
  await store.setEmailPending(signup.id, next);
  const replaced = await store.getUser(signup.id);
  eq(replaced.emailPending, next, `${label}: setEmailPending replaces the link`);
  eq(replaced.hash, 'h2', `${label}: setEmailPending leaves the rest of the row alone`);
  await store.setEmailPending(signup.id, null);
  check((await store.getUser(signup.id)).emailPending === undefined, `${label}: setEmailPending(null) clears the marker`);
  await put({ ...signup, emailPending: pending });
  eq((await store.getUser(signup.id)).emailPending, pending, `${label}: updateUser writes the marker`);
  const { emailPending: _drop, ...confirmed } = signup;
  await put(confirmed);
  check((await store.getUser(signup.id)).emailPending === undefined, `${label}: updateUser without it clears the marker`);
  const withEarlier = { hash: 'c'.repeat(64), expiresAt: '2026-11-03T00:00:00.000Z', earlier: [pending, next] };
  await store.setEmailPending(signup.id, withEarlier);
  eq((await store.getUser(signup.id)).emailPending, withEarlier, `${label}: setEmailPending keeps the earlier links`);
  await store.setEmailPending(`missing-${t}`, pending); // no throw, no row
  check((await store.getUser(`missing-${t}`)) === null, `${label}: setEmailPending of a missing user creates nothing`);

  // ---- disabledAt: an administrator disabled the account ----
  const member = { id: `u8-${t}`, email: `m-${t}@example.com`, name: 'Mel', salt: 's', hash: 'h', createdAt: new Date().toISOString() };
  await store.createUser(member);
  check((await store.getUser(member.id)).disabledAt === undefined, `${label}: an account without the marker reads back enabled`);
  const offAt = '2026-10-29T10:00:00.000Z';
  await store.setDisabled(member.id, offAt);
  eq((await store.getUser(member.id)).disabledAt, offAt, `${label}: setDisabled sets disabledAt`);
  eq((await store.findUserByEmail(member.email)).disabledAt, offAt, `${label}: findUserByEmail carries disabledAt`);
  eq((await store.listUsers()).find((u) => u.id === member.id).disabledAt, offAt, `${label}: listUsers carries disabledAt`);
  // A copy read before the account was disabled, written back by a sign-in.
  await put({ ...member, name: 'Mel B.', hash: 'h2' });
  const kept = await store.getUser(member.id);
  eq(kept.disabledAt, offAt, `${label}: updateUser of a stale copy keeps the account disabled`);
  eq([kept.name, kept.hash], ['Mel B.', 'h2'], `${label}: updateUser still writes the other fields`);
  await store.setDisabled(member.id, null);
  check((await store.getUser(member.id)).disabledAt === undefined, `${label}: setDisabled(null) enables`);
  eq((await store.getUser(member.id)).hash, 'h2', `${label}: setDisabled leaves the rest of the row alone`);
  await put({ ...kept, disabledAt: offAt });
  check((await store.getUser(member.id)).disabledAt === undefined, `${label}: updateUser cannot disable an account either`);
  await store.setDisabled(`missing-${t}`, offAt); // no throw, no row
  check((await store.getUser(`missing-${t}`)) === null, `${label}: setDisabled of a missing user creates nothing`);
  const createdOff = { id: `u9-${t}`, email: `o-${t}@example.com`, name: 'Odo', salt: 's', hash: 'h', createdAt: new Date().toISOString(), disabledAt: offAt };
  await store.createUser(createdOff);
  eq(await store.getUser(createdOff.id), createdOff, `${label}: disabledAt roundtrips through createUser/getUser`);

  // ---- waiting for approval: disabledAt is exactly createdAt (auth.awaitingApproval) ----
  const at = new Date().toISOString();
  const waiting = { id: `uw-${t}`, email: `w-${t}@example.com`, name: 'Wen', salt: 's', hash: 'h', createdAt: at, disabledAt: at };
  await store.createUser(waiting);
  const sameString = (u, how) => check(u.createdAt === at && u.disabledAt === at, `${label}: ${how} keeps createdAt and disabledAt the same string (got ${u.createdAt} / ${u.disabledAt})`);
  sameString(await store.getUser(waiting.id), 'getUser');
  sameString(await store.findUserByEmail(waiting.email), 'findUserByEmail');
  sameString((await store.listUsers()).find((u) => u.id === waiting.id), 'listUsers');
  await put({ ...waiting, name: 'Wen L.' });
  sameString(await store.getUser(waiting.id), 'updateUser');

  // ---- accounts keyed by provider subject, with no email (ORCID) ----
  const orcidUser = { id: `u3-${t}`, email: null, name: 'Josiah', salt: 's', hash: '', createdAt: new Date().toISOString(), provider: 'orcid', subject: `orcid:${t}` };
  await store.createUser(orcidUser);
  eq(await store.getUser(orcidUser.id), orcidUser, `${label}: null-email user roundtrip`);
  eq(await store.findUserBySubject(orcidUser.subject), orcidUser, `${label}: findUserBySubject`);
  check((await store.findUserBySubject(`orcid:missing-${t}`)) === null, `${label}: findUserBySubject missing → null`);
  // Two email-less accounts must not collide on the (nullable) unique email.
  await store.createUser({ ...orcidUser, id: `u4-${t}`, subject: `orcid:other-${t}` });
  await throws(
    () => store.createUser({ ...orcidUser, id: `u5-${t}` }),
    'An account for that identity already exists',
    `${label}: duplicate subject message`,
  );
  // Binding a subject to an existing email account (first sign-in after the
  // provider started reporting one) is an update, not a new row.
  await put({ ...user, name: 'Ada L.', subject: `github:${t}` });
  eq((await store.findUserBySubject(`github:${t}`)).id, user.id, `${label}: updateUser binds a subject`);

  // ---- sessions ----
  const sid = `sid-${t}`;
  const signedIn = Date.now();
  const exp = signedIn + 60_000;
  await store.createSession(sid, user.id, exp, signedIn);
  eq(await store.getSession(sid), { userId: user.id, exp, createdAt: signedIn }, `${label}: getSession`);
  await store.createSession(`sid2-${t}`, user.id, exp, signedIn);
  await store.deleteSessionsForUser(user.id);
  check((await store.getSession(sid)) === null, `${label}: deleteSessionsForUser`);
  await store.createSession(sid, user.id, exp, signedIn);
  await store.deleteSession(sid);
  check((await store.getSession(sid)) === null, `${label}: deleteSession`);

  // renewSession writes exp alone, only forward, and never into an ended session.
  await store.createSession(sid, user.id, exp, signedIn);
  check(await store.renewSession(sid, exp + 1000), `${label}: renewSession reports the move`);
  eq(await store.getSession(sid), { userId: user.id, exp: exp + 1000, createdAt: signedIn }, `${label}: renewSession moves exp and keeps the sign-in time`);
  check(!(await store.renewSession(sid, exp + 1000)), `${label}: renewSession to the same exp writes nothing`);
  check(!(await store.renewSession(sid, exp)), `${label}: renewSession never moves exp back`);
  eq((await store.getSession(sid)).exp, exp + 1000, `${label}: an earlier exp is kept out`);
  await store.deleteSession(sid);
  check(!(await store.renewSession(sid, exp + 5000)), `${label}: renewSession of a deleted session reports nothing`);
  check((await store.getSession(sid)) === null, `${label}: and does not bring it back`);
  check(!(await store.renewSession(`missing-${t}`, exp)), `${label}: renewSession of an unknown session reports nothing`);

  // An OpenID Connect session keeps its ID token through a renewal; the token goes with the session.
  const oidcSid = `oidc-${t}`;
  await store.createSession(oidcSid, user.id, exp, signedIn, 'header.payload.signature');
  eq(await store.getSession(oidcSid), { userId: user.id, exp, createdAt: signedIn, idToken: 'header.payload.signature' }, `${label}: getSession returns the ID token`);
  check(await store.renewSession(oidcSid, exp + 1000), `${label}: an OIDC session renews`);
  eq((await store.getSession(oidcSid)).idToken, 'header.payload.signature', `${label}: renewSession keeps the ID token`);
  await store.deleteSession(oidcSid);
  check((await store.getSession(oidcSid)) === null, `${label}: deleteSession drops the ID token with the session`);

  // ---- renewal with use (sessions.ts), on a fake clock ----
  {
    const DAY = 864e5;
    const t0 = Date.now();
    const rid = `renew-${t}`;
    let writes = 0;
    const counting = new Proxy(store, {
      get(target, key) {
        const v = target[key];
        if (key === 'renewSession') return (...a) => { writes++; return v.apply(target, a); };
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
    /** A request on `id` at `at`, as auth.ts serves it: the session's expiry after it, null when signed out. */
    const use = async (at, id = rid) => {
      const s = await store.getSession(id);
      if (!s || s.exp < at) return null;
      return (await renewIfDue(counting, id, s, at)) ?? s.exp;
    };
    await store.createSession(rid, user.id, firstExpiry(t0), t0);
    eq(await use(t0 + DAY / 2), t0 + 30 * DAY, `${label}: a session used within its first day keeps its expiry`);
    eq(writes, 0, `${label}: and is not written`);
    // Uses a day and a minute apart.
    const at = (k) => t0 + k * (DAY + 60_000);
    eq(await use(at(1)), at(1) + 30 * DAY, `${label}: used more than a day after the sign-in, it lasts 30 days from then`);
    eq(writes, 1, `${label}: one write`);
    for (let m = 1; m <= 100; m++) await use(at(1) + m * 10 * 60_000);
    eq(writes, 1, `${label}: a hundred more uses that day write nothing`);
    eq((await store.getSession(rid)).exp, at(1) + 30 * DAY, `${label}: and leave the expiry`);
    for (let k = 2; k <= 89; k++) await use(at(k));
    eq(writes, 60, `${label}: used daily, it is renewed daily until the cap`);
    const capped = await store.getSession(rid);
    eq([capped.exp, capped.createdAt], [t0 + 90 * DAY, t0], `${label}: the cap is 90 days from the sign-in, which renewals keep`);
    eq(await use(t0 + 90 * DAY - 1), t0 + 90 * DAY, `${label}: in use until the cap`);
    eq(await use(t0 + 90 * DAY + 1), null, `${label}: and signed out after it`);
    eq(writes, 60, `${label}: nothing written at the cap`);

    // A sign-out, password change or disable that lands while a request
    // holds the session it read: the renewal writes nothing, the session stays ended.
    for (const [why, end] of [['signed out', (id) => store.deleteSession(id)], ['revoked', () => store.deleteSessionsForUser(user.id)]]) {
      const vid = `${why}-${t}`;
      await store.createSession(vid, user.id, firstExpiry(t0), t0);
      const read = await store.getSession(vid);
      await end(vid);
      eq(await renewIfDue(counting, vid, read, t0 + 2 * DAY), null, `${label}: a renewal of a session ${why} meanwhile writes nothing`);
      check((await store.getSession(vid)) === null, `${label}: and it stays ${why}`);
      eq(await use(t0 + 2 * DAY, vid), null, `${label}: its next request is signed out`);
    }
  }

  // ---- resets ----
  const token = `tok-${t}`;
  await store.createReset(token, user.id, exp);
  eq(await store.getReset(token), { userId: user.id, exp }, `${label}: getReset`);
  eq(await Promise.all([store.deleteReset(token), store.deleteReset(token)]).then((r) => r.sort()), [false, true], `${label}: deleteReset is true once`);
  check((await store.getReset(token)) === null, `${label}: deleteReset`);
  await store.createReset(`tokA-${t}`, user.id, exp);
  await store.createReset(`tokB-${t}`, user.id, exp);
  await store.createReset(`tokC-${t}`, `other-${t}`, exp);
  await store.deleteResetsForUser(user.id);
  check((await store.getReset(`tokA-${t}`)) === null && (await store.getReset(`tokB-${t}`)) === null, `${label}: deleteResetsForUser ends the account's links`);
  eq(await store.getReset(`tokC-${t}`), { userId: `other-${t}`, exp }, `${label}: and leaves another account's`);
  await store.deleteReset(`tokC-${t}`);

  // ---- session ids and reset tokens are stored as digests (secrets.ts) ----
  {
    const { storedSecret } = await import('../src/db/secrets.ts');
    const raw = rawRows(store, label);
    const live = `live-${t}`;
    await store.createSession(live, user.id, exp, signedIn);
    await store.createReset(`reset-${t}`, user.id, exp);
    const sessionKeys = await raw.keys('sessions');
    check(!sessionKeys.includes(live) && sessionKeys.includes(storedSecret(live)), `${label}: a session is stored under its digest, not its id`);
    const resetKeys = await raw.keys('resets');
    check(!resetKeys.includes(`reset-${t}`) && resetKeys.includes(storedSecret(`reset-${t}`)), `${label}: a reset link is stored under its digest`);
    check((await store.getSession(storedSecret(live))) === null, `${label}: a stored key read out of the store does not work as a session id`);
    check((await store.getReset(storedSecret(`reset-${t}`))) === null, `${label}: nor as a reset token`);
    await store.deleteSession(live);
    await store.deleteReset(`reset-${t}`);

    // Rows an earlier release wrote under the secret itself still work, and the start-up pass seals them.
    const old = `legacy-${t}`;
    await raw.plant('sessions', old, { userId: user.id, exp, createdAt: signedIn });
    await raw.plant('resets', `legacyreset-${t}`, { userId: user.id, exp });
    eq(await store.getSession(old), { userId: user.id, exp, createdAt: signedIn }, `${label}: a session stored under its id is still found`);
    check(await store.renewSession(old, exp + 10), `${label}: and renews`);
    eq(await store.getReset(`legacyreset-${t}`), { userId: user.id, exp }, `${label}: a reset link stored under its token is still found`);
    check((await store.sealLegacySecrets()) >= 2, `${label}: sealLegacySecrets rewrites them`);
    check(!(await raw.keys('sessions')).includes(old) && !(await raw.keys('resets')).includes(`legacyreset-${t}`), `${label}: no secret is left as a key`);
    eq((await store.getSession(old))?.exp, exp + 10, `${label}: the sealed session stays signed in`);
    eq(await store.getReset(`legacyreset-${t}`), { userId: user.id, exp }, `${label}: the sealed reset link still works`);
    eq(await store.sealLegacySecrets(), 0, `${label}: a second pass finds nothing`);
    await raw.plant('sessions', `legacy2-${t}`, { userId: user.id, exp, createdAt: signedIn });
    await store.deleteSession(`legacy2-${t}`);
    check((await store.getSession(`legacy2-${t}`)) === null, `${label}: deleteSession ends an unsealed session too`);
    await store.deleteSession(old);
    await store.deleteReset(`legacyreset-${t}`);
    check((await store.getSession(old)) === null && (await store.getReset(`legacyreset-${t}`)) === null, `${label}: delete ends sealed rows`);
  }

  // ---- personal access tokens ----
  const tok = { id: `pat1-${t}`, userId: user.id, name: 'Agent', hash: `digest-${t}`, projectIds: null, createdAt: '2026-01-01T00:00:00.000Z', lastUsedAt: null, expiresAt: null, revokedAt: null, clientName: null, family: null };
  const tok2 = { id: `pat2-${t}`, userId: user.id, name: 'Scoped', hash: `digest2-${t}`, projectIds: [`p1${t}`], createdAt: '2026-06-01T00:00:00.000Z', lastUsedAt: null, expiresAt: '2027-01-01T00:00:00.000Z', revokedAt: null, clientName: null, family: null };
  await store.createToken(tok);
  await store.createToken(tok2);
  eq(await store.getToken(tok.id), tok, `${label}: getToken roundtrip`);
  check((await store.getToken(`missing-${t}`)) === null, `${label}: getToken missing → null`);
  eq(await store.getTokenByHash(tok.hash), tok, `${label}: getTokenByHash`);
  eq(await store.getTokenByHash(tok2.hash), tok2, `${label}: getTokenByHash keeps projectIds/expiresAt`);
  check((await store.getTokenByHash(`missing-${t}`)) === null, `${label}: getTokenByHash missing → null`);

  const mine = (await store.listTokensForUser(user.id)).filter((x) => [tok.id, tok2.id].includes(x.id));
  eq(mine.map((x) => x.id), [tok2.id, tok.id], `${label}: listTokensForUser newest-first`);
  eq(await store.listTokensForUser(`nobody-${t}`), [], `${label}: listTokensForUser unknown user → []`);

  const tAlias = await store.getToken(tok.id);
  tAlias.hash = 'TAMPERED';
  eq((await store.getToken(tok.id)).hash, tok.hash, `${label}: getToken result is a copy`);

  await store.updateToken({ ...tok, lastUsedAt: '2026-07-01T00:00:00.000Z', revokedAt: '2026-07-02T00:00:00.000Z' });
  const revoked = await store.getToken(tok.id);
  eq(revoked.lastUsedAt, '2026-07-01T00:00:00.000Z', `${label}: updateToken lastUsedAt`);
  eq(revoked.revokedAt, '2026-07-02T00:00:00.000Z', `${label}: updateToken revokedAt`);

  await store.touchToken(tok.id, '2026-07-03T00:00:00.000Z');
  const touchedTok = await store.getToken(tok.id);
  eq(touchedTok.lastUsedAt, '2026-07-03T00:00:00.000Z', `${label}: touchToken sets lastUsedAt`);
  eq(touchedTok.revokedAt, '2026-07-02T00:00:00.000Z', `${label}: touchToken leaves revokedAt intact`);
  await store.touchToken(`missing-${t}`, '2026-07-03T00:00:00.000Z');
  check((await store.getToken(`missing-${t}`)) === null, `${label}: touchToken on a missing id is a no-op`);

  // ---- OAuth-minted tokens: clientName/family roundtrip + family revocation ----
  const fam = `fam-${t}`;
  const oa1 = { ...tok, id: `oa1-${t}`, name: 'Claude', hash: `digest-oa1-${t}`, clientName: 'Claude', family: fam, expiresAt: '2027-01-01T00:00:00.000Z', revokedAt: null };
  const oa2 = { ...oa1, id: `oa2-${t}`, hash: `digest-oa2-${t}`, createdAt: '2026-06-02T00:00:00.000Z' };
  const oa3 = { ...oa1, id: `oa3-${t}`, hash: `digest-oa3-${t}`, family: `other-${t}` };
  const oaDone = { ...oa1, id: `oa4-${t}`, hash: `digest-oa4-${t}`, revokedAt: '2026-06-03T00:00:00.000Z' };
  for (const r of [oa1, oa2, oa3, oaDone]) await store.createToken(r);
  eq(await store.getToken(oa1.id), oa1, `${label}: getToken keeps clientName and family`);
  eq((await store.getTokenByHash(oa1.hash)).family, fam, `${label}: getTokenByHash keeps family`);
  await store.revokeTokensInFamily(fam, '2026-07-04T00:00:00.000Z');
  eq((await store.getToken(oa1.id)).revokedAt, '2026-07-04T00:00:00.000Z', `${label}: revokeTokensInFamily revokes the first member`);
  eq((await store.getToken(oa2.id)).revokedAt, '2026-07-04T00:00:00.000Z', `${label}: revokeTokensInFamily revokes every member`);
  eq((await store.getToken(oa3.id)).revokedAt, null, `${label}: revokeTokensInFamily leaves other families alone`);
  eq((await store.getToken(tok2.id)).revokedAt, null, `${label}: revokeTokensInFamily leaves hand-made tokens alone`);
  eq((await store.getToken(oaDone.id)).revokedAt, '2026-06-03T00:00:00.000Z', `${label}: revokeTokensInFamily keeps an earlier revokedAt`);
  await store.revokeTokensInFamily(`missing-${t}`, '2026-07-04T00:00:00.000Z');
  check(true, `${label}: revokeTokensInFamily on an unknown family is a no-op`);
  // createToken prunes OAuth-minted records revoked for over a week (every
  // rotation leaves one behind); hand-made tokens keep their audit trail, and
  // an expired-but-unrevoked OAuth record stays: its refresh token may be
  // live and the record is the user's only revoke handle.
  const oaOldRevoked = { ...oa1, id: `oa5-${t}`, hash: `digest-oa5-${t}`, revokedAt: '2020-01-02T00:00:00.000Z' };
  const oaOldExpired = { ...oa1, id: `oa6-${t}`, hash: `digest-oa6-${t}`, expiresAt: '2020-01-01T00:00:00.000Z', revokedAt: null };
  const patOldRevoked = { ...tok, id: `pat3-${t}`, hash: `digest3-${t}`, revokedAt: '2020-01-02T00:00:00.000Z' };
  for (const r of [oaOldRevoked, oaOldExpired, patOldRevoked]) await store.createToken(r);
  await store.createToken({ ...oa1, id: `oa7-${t}`, hash: `digest-oa7-${t}` });
  check((await store.getToken(oaOldRevoked.id)) === null, `${label}: createToken prunes OAuth tokens revoked for over a week`);
  eq((await store.getToken(oaOldExpired.id)).revokedAt, null, `${label}: createToken keeps expired-but-unrevoked OAuth tokens`);
  check((await store.listTokensForUser(oaOldExpired.userId)).some((r) => r.id === oaOldExpired.id), `${label}: an expired-but-unrevoked OAuth token stays listed for the user`);
  eq((await store.getToken(patOldRevoked.id)).revokedAt, '2020-01-02T00:00:00.000Z', `${label}: createToken keeps revoked hand-made tokens`);
  check((await store.getToken(oa3.id)) !== null, `${label}: createToken keeps live OAuth tokens`);

  // ---- OAuth clients (dynamic registration) ----
  const baseline = await store.countOAuthClients();
  const cl = (n, lastUsedAt) => ({ id: `aldc_${n}-${t}`, name: `Client ${n}`, redirectUris: [`https://c${n}.example/cb`, 'http://127.0.0.1/cb'], createdAt: '2026-01-01T00:00:00.000Z', lastUsedAt });
  const c1 = cl(1, '2026-01-03T00:00:00.000Z');
  const c2 = cl(2, '2026-01-01T00:00:00.000Z');
  const c3 = cl(3, '2026-01-02T00:00:00.000Z');
  for (const c of [c1, c2, c3]) await store.createOAuthClient(c);
  eq(await store.getOAuthClient(c1.id), c1, `${label}: getOAuthClient roundtrip`);
  check((await store.getOAuthClient(`aldc_missing-${t}`)) === null, `${label}: getOAuthClient missing → null`);
  eq(await store.countOAuthClients(), baseline + 3, `${label}: countOAuthClients`);
  const clAlias = await store.getOAuthClient(c1.id);
  clAlias.redirectUris.push('https://evil.example/cb');
  eq((await store.getOAuthClient(c1.id)).redirectUris, c1.redirectUris, `${label}: getOAuthClient result is a copy`);
  c1.name = 'TAMPERED';
  eq((await store.getOAuthClient(c1.id)).name, 'Client 1', `${label}: createOAuthClient stored a copy`);
  c1.name = 'Client 1';
  await store.touchOAuthClient(c2.id, '2026-01-04T00:00:00.000Z');
  eq((await store.getOAuthClient(c2.id)).lastUsedAt, '2026-01-04T00:00:00.000Z', `${label}: touchOAuthClient sets lastUsedAt`);
  eq((await store.getOAuthClient(c2.id)).redirectUris, c2.redirectUris, `${label}: touchOAuthClient leaves the rest intact`);
  await store.touchOAuthClient(`aldc_missing-${t}`, '2026-01-04T00:00:00.000Z');
  check((await store.getOAuthClient(`aldc_missing-${t}`)) === null, `${label}: touchOAuthClient on a missing id is a no-op`);
  // Eviction order is lastUsedAt ascending: c3 (01-02) then c1 (01-03); c2 was just touched (01-04).
  // Clients left by earlier runs are older still, so evict them first and only then assert on ours.
  const stale = await store.countOAuthClients() - 3;
  if (stale > 0) eq(await store.evictOldestOAuthClients(stale), stale, `${label}: evictOldestOAuthClients reports the removed count`);
  eq(await store.evictOldestOAuthClients(0), 0, `${label}: evictOldestOAuthClients(0) is a no-op`);
  eq(await store.evictOldestOAuthClients(1), 1, `${label}: evictOldestOAuthClients(1) removes one`);
  check((await store.getOAuthClient(c3.id)) === null, `${label}: the least recently used client went first`);
  check((await store.getOAuthClient(c1.id)) !== null && (await store.getOAuthClient(c2.id)) !== null, `${label}: newer clients survive`);
  eq(await store.evictOldestOAuthClients(5), 2, `${label}: evictOldestOAuthClients caps at what exists`);
  eq(await store.countOAuthClients(), 0, `${label}: the client table is empty after eviction`);
  // list (most recently used first, then id) and delete
  for (const c of [c1, c2, c3]) await store.createOAuthClient(c);
  eq((await store.listOAuthClients()).map((c) => c.id), [c1.id, c3.id, c2.id], `${label}: listOAuthClients is most recently used first`);
  eq((await store.listOAuthClients())[0], c1, `${label}: listOAuthClients hands back whole records`);
  const listAlias = await store.listOAuthClients();
  listAlias[0].redirectUris.push('https://evil.example/cb');
  eq((await store.getOAuthClient(c1.id)).redirectUris, c1.redirectUris, `${label}: listOAuthClients result is a copy`);
  eq(await store.deleteOAuthClient(c3.id), true, `${label}: deleteOAuthClient reports the removal`);
  check((await store.getOAuthClient(c3.id)) === null, `${label}: the deleted client is gone`);
  eq(await store.deleteOAuthClient(c3.id), false, `${label}: deleteOAuthClient on a missing id reports nothing removed`);
  eq((await store.listOAuthClients()).map((c) => c.id), [c1.id, c2.id], `${label}: the other clients stay`);
  eq(await store.evictOldestOAuthClients(5), 2, `${label}: the table is empty again`);

  // ---- OAuth refresh tokens ----
  const rf = (n, over = {}) => ({ id: `rf${n}-${t}`, hash: `rhash${n}-${t}`, tokenId: `oa${n}-${t}`, userId: user.id, clientId: `aldc_1-${t}`, family: fam, projectIds: null, clientName: 'Claude', expiresAt: '2099-01-01T00:00:00.000Z', usedAt: null, revokedAt: null, ...over });
  const r1 = rf(1, { projectIds: [`p1${t}`] });
  const r2 = rf(2);
  const r3 = rf(3, { family: `other-${t}` });
  const rDone = rf(4, { revokedAt: '2026-06-03T00:00:00.000Z' });
  for (const r of [r1, r2, r3, rDone]) await store.createRefresh(r);
  eq(await store.getRefreshByHash(r1.hash), r1, `${label}: getRefreshByHash roundtrip (projectIds kept)`);
  eq(await store.getRefreshByHash(r2.hash), r2, `${label}: getRefreshByHash roundtrip (projectIds null)`);
  check((await store.getRefreshByHash(`missing-${t}`)) === null, `${label}: getRefreshByHash missing → null`);
  const rAlias = await store.getRefreshByHash(r1.hash);
  rAlias.projectIds.push('TAMPERED');
  eq((await store.getRefreshByHash(r1.hash)).projectIds, [`p1${t}`], `${label}: getRefreshByHash result is a copy`);
  eq(await store.markRefreshUsed(r1.id, '2026-07-05T00:00:00.000Z'), true, `${label}: markRefreshUsed wins on an unused record`);
  eq((await store.getRefreshByHash(r1.hash)).usedAt, '2026-07-05T00:00:00.000Z', `${label}: markRefreshUsed sets usedAt`);
  eq((await store.getRefreshByHash(r1.hash)).revokedAt, null, `${label}: markRefreshUsed leaves revokedAt alone`);
  // Compare-and-set: the second mark of one record loses and leaves the first timestamp.
  eq(await store.markRefreshUsed(r1.id, '2026-07-05T00:00:01.000Z'), false, `${label}: markRefreshUsed on a used record reports the loss`);
  eq((await store.getRefreshByHash(r1.hash)).usedAt, '2026-07-05T00:00:00.000Z', `${label}: a losing markRefreshUsed leaves usedAt alone`);
  eq(await store.markRefreshUsed(rDone.id, '2026-07-05T00:00:00.000Z'), false, `${label}: markRefreshUsed on a revoked record loses`);
  eq((await store.getRefreshByHash(rDone.hash)).usedAt, null, `${label}: a revoked record stays unused`);
  eq(await store.markRefreshUsed(`missing-${t}`, '2026-07-05T00:00:00.000Z'), false, `${label}: markRefreshUsed on a missing id loses`);
  await store.revokeRefreshFamily(fam, '2026-07-06T00:00:00.000Z');
  eq((await store.getRefreshByHash(r1.hash)).revokedAt, '2026-07-06T00:00:00.000Z', `${label}: revokeRefreshFamily revokes a used member`);
  eq((await store.getRefreshByHash(r2.hash)).revokedAt, '2026-07-06T00:00:00.000Z', `${label}: revokeRefreshFamily revokes an unused member`);
  eq((await store.getRefreshByHash(r3.hash)).revokedAt, null, `${label}: revokeRefreshFamily leaves other families alone`);
  eq((await store.getRefreshByHash(rDone.hash)).revokedAt, '2026-06-03T00:00:00.000Z', `${label}: revokeRefreshFamily keeps an earlier revokedAt`);
  // Long-expired refresh records are pruned opportunistically on create (7 days past expiry).
  const ancient = rf(9, { expiresAt: '2020-01-01T00:00:00.000Z' });
  await store.createRefresh(ancient);
  await store.createRefresh(rf(10, { family: `other-${t}` }));
  check((await store.getRefreshByHash(ancient.hash)) === null, `${label}: createRefresh prunes records expired for over a week`);
  check((await store.getRefreshByHash(r3.hash)) !== null, `${label}: createRefresh keeps unexpired records`);

  // ---- every credential of one user (password reset/change) ----
  const owner = `owner-${t}`, bystander = `bystander-${t}`;
  const uPat = { ...tok, id: `upat-${t}`, hash: `digest-upat-${t}`, userId: owner };
  const uOa = { ...oa1, id: `uoa-${t}`, hash: `digest-uoa-${t}`, userId: owner, family: `ufam-${t}` };
  const uDone = { ...tok, id: `udone-${t}`, hash: `digest-udone-${t}`, userId: owner, revokedAt: '2026-06-03T00:00:00.000Z' };
  const bPat = { ...tok, id: `bpat-${t}`, hash: `digest-bpat-${t}`, userId: bystander };
  for (const r of [uPat, uOa, uDone, bPat]) await store.createToken(r);
  const uRf = rf(20, { userId: owner, family: `ufam-${t}` });
  const uRfOrphan = rf(21, { userId: owner, family: `ufam2-${t}`, usedAt: '2026-07-05T00:00:00.000Z' });
  const bRf = rf(22, { userId: bystander, family: `bfam-${t}` });
  for (const r of [uRf, uRfOrphan, bRf]) await store.createRefresh(r);
  await store.revokeCredentialsForUser(owner, '2026-07-07T00:00:00.000Z');
  eq((await store.getToken(uPat.id)).revokedAt, '2026-07-07T00:00:00.000Z', `${label}: revokeCredentialsForUser revokes a hand-made token`);
  eq((await store.getToken(uOa.id)).revokedAt, '2026-07-07T00:00:00.000Z', `${label}: revokeCredentialsForUser revokes an OAuth token`);
  eq((await store.getToken(uDone.id)).revokedAt, '2026-06-03T00:00:00.000Z', `${label}: revokeCredentialsForUser keeps an earlier revokedAt`);
  eq((await store.getRefreshByHash(uRf.hash)).revokedAt, '2026-07-07T00:00:00.000Z', `${label}: revokeCredentialsForUser revokes a refresh token`);
  eq((await store.getRefreshByHash(uRfOrphan.hash)).revokedAt, '2026-07-07T00:00:00.000Z', `${label}: revokeCredentialsForUser revokes a refresh token with no listed access token`);
  eq((await store.getToken(bPat.id)).revokedAt, null, `${label}: revokeCredentialsForUser leaves another user's tokens alone`);
  eq((await store.getRefreshByHash(bRf.hash)).revokedAt, null, `${label}: revokeCredentialsForUser leaves another user's refresh tokens alone`);

  // ---- every credential of one client (an administrator removes it) ----
  const kId = `aldc_k-${t}`, mId = `https://m.example/${t}/client.json`;
  const kRf = (n, over) => rf(n, { clientId: kId, clientName: 'Client K', ...over });
  const kA = kRf(40, { family: `ka-${t}`, usedAt: '2026-07-05T00:00:00.000Z' });
  const kA2 = kRf(41, { family: `ka-${t}` });
  const kB = kRf(42, { family: `kb-${t}`, userId: bystander });
  // createRefresh prunes by today's date, so "expires soon" is relative to it
  const inDays = (d) => new Date(Date.now() + d * 864e5).toISOString();
  const kOld = kRf(43, { family: `kc-${t}`, expiresAt: inDays(1) });
  const kDone = kRf(44, { family: `kd-${t}`, revokedAt: '2026-06-03T00:00:00.000Z' });
  const mLive = rf(45, { clientId: mId, clientName: 'Client M', family: `mx-${t}` });
  // ids that differ in case only, and one client under two names: every backend orders and names them alike
  const zUp = rf(46, { clientId: `aldc_Z-${t}`, clientName: 'beta', family: `zu-${t}` });
  const zUp2 = rf(47, { clientId: `aldc_Z-${t}`, clientName: 'Alpha', family: `zu2-${t}` });
  const zLow = rf(48, { clientId: `aldc_a-${t}`, clientName: 'Lower', family: `zl-${t}` });
  for (const r of [kA, kA2, kB, kOld, kDone, mLive, zUp, zUp2, zLow]) await store.createRefresh(r);
  eq((await store.listOAuthConnections(inDays(0))).filter((c) => c.clientId === zUp.clientId || c.clientId === zLow.clientId),
    [{ clientId: zUp.clientId, clientName: 'beta', connections: 2 }, { clientId: zLow.clientId, clientName: 'Lower', connections: 1 }],
    `${label}: listOAuthConnections sorts ids in code-unit order (upper case first) and names a client by its greatest name`);
  const kTok = (n, over) => ({ ...oa1, id: `ktok${n}-${t}`, hash: `digest-ktok${n}-${t}`, ...over });
  const tKa = kTok(1, { family: `ka-${t}` });
  const tKb = kTok(2, { family: `kb-${t}`, userId: bystander });
  // createToken prunes OAuth tokens revoked over a week ago: "earlier" is yesterday
  const yesterday = inDays(-1);
  const tKd = kTok(3, { family: `kd-${t}`, revokedAt: yesterday });
  const tMx = kTok(4, { family: `mx-${t}` });
  const tPat = { ...tok, id: `kpat-${t}`, hash: `digest-kpat-${t}` };
  for (const r of [tKa, tKb, tKd, tMx, tPat]) await store.createToken(r);
  const clientConns = async (now) => (await store.listOAuthConnections(now)).filter((c) => c.clientId === kId || c.clientId === mId);
  eq(await clientConns(inDays(2)), [{ clientId: kId, clientName: 'Client K', connections: 2 }, { clientId: mId, clientName: 'Client M', connections: 1 }],
    `${label}: listOAuthConnections counts live families per client, a rotated family once, without expired or revoked ones`);
  eq(await clientConns(inDays(0)), [{ clientId: kId, clientName: 'Client K', connections: 3 }, { clientId: mId, clientName: 'Client M', connections: 1 }],
    `${label}: listOAuthConnections reads expiry against the given time`);
  eq(await store.revokeCredentialsForClient(kId, '2026-08-02T00:00:00.000Z'), 3, `${label}: revokeCredentialsForClient reports the families it ended`);
  for (const r of [kA, kA2, kB, kOld]) eq((await store.getRefreshByHash(r.hash)).revokedAt, '2026-08-02T00:00:00.000Z', `${label}: revokeCredentialsForClient revokes refresh token ${r.id}`);
  eq((await store.getRefreshByHash(kDone.hash)).revokedAt, '2026-06-03T00:00:00.000Z', `${label}: revokeCredentialsForClient keeps an earlier refresh revokedAt`);
  eq((await store.getToken(tKa.id)).revokedAt, '2026-08-02T00:00:00.000Z', `${label}: revokeCredentialsForClient revokes the family's access token`);
  eq((await store.getToken(tKb.id)).revokedAt, '2026-08-02T00:00:00.000Z', `${label}: revokeCredentialsForClient reaches every user`);
  eq((await store.getToken(tKd.id)).revokedAt, yesterday, `${label}: revokeCredentialsForClient keeps an earlier access revokedAt`);
  eq((await store.getToken(tMx.id)).revokedAt, null, `${label}: revokeCredentialsForClient leaves another client's access token alone`);
  eq((await store.getRefreshByHash(mLive.hash)).revokedAt, null, `${label}: revokeCredentialsForClient leaves another client's refresh token alone`);
  eq((await store.getToken(tPat.id)).revokedAt, null, `${label}: revokeCredentialsForClient leaves hand-made tokens alone`);
  eq(await clientConns(inDays(2)), [{ clientId: mId, clientName: 'Client M', connections: 1 }], `${label}: the revoked client has no connections left`);
  eq(await store.revokeCredentialsForClient(kId, '2026-08-03T00:00:00.000Z'), 0, `${label}: revokeCredentialsForClient twice ends nothing more`);
  eq(await store.revokeCredentialsForClient(`aldc_none-${t}`, '2026-08-03T00:00:00.000Z'), 0, `${label}: revokeCredentialsForClient on an unknown client ends nothing`);
  await store.revokeCredentialsForUser(`nobody-${t}`, '2026-07-07T00:00:00.000Z');
  check(true, `${label}: revokeCredentialsForUser for a user with no credentials is a no-op`);

  // ---- project meta ----
  const older = { id: `p1${t}`, name: 'Older', rootFile: 'main.tex', engine: 'pdf', createdAt: '2026-01-01T00:00:00.000Z' };
  const newer = { id: `p2${t}`, name: 'Newer', rootFile: 'main.tex', engine: 'pdf', createdAt: '2026-06-01T00:00:00.000Z' };
  await store.writeMeta(older);
  await store.writeMeta(newer);
  eq(await store.readMeta(older.id), older, `${label}: readMeta roundtrip`);
  const list = await store.listMeta();
  const iNew = list.findIndex((m) => m.id === newer.id);
  const iOld = list.findIndex((m) => m.id === older.id);
  check(iNew !== -1 && iOld !== -1 && iNew < iOld, `${label}: listMeta newest-first`);

  // false and absent stay apart, also through a change of something else: absent is a project from before the setting
  await store.writeMeta({ ...newer, agentAccept: false });
  await store.updateMeta(newer.id, (m) => ({ ...m, name: 'Newer' }));
  await store.updateMeta(older.id, (m) => ({ ...m, name: 'Older' }));
  eq([(await store.readMeta(newer.id)).agentAccept, 'agentAccept' in (await store.readMeta(older.id))], [false, false], `${label}: agentAccept false is kept, absent stays absent`);

  // upsert
  await store.writeMeta({ ...older, name: 'Renamed' });
  eq((await store.readMeta(older.id)).name, 'Renamed', `${label}: writeMeta upserts`);

  // id discipline: reads treat malformed ids as absent, writes refuse them
  check((await store.readMeta('../evil')) === null, `${label}: readMeta bad id → null`);
  await throws(() => store.writeMeta({ ...older, id: '../evil' }), 'bad project id', `${label}: writeMeta bad id throws`);
  await throws(() => store.deleteMeta('../evil'), 'bad project id', `${label}: deleteMeta bad id throws`);

  // one share entry added in place, the rest of the metadata kept
  check(await store.addShareEntry(older.id, 'ada@example.org'), `${label}: addShareEntry on a project`);
  eq((await store.readMeta(older.id)).share, { mode: 'private', collaborators: ['ada@example.org'] }, `${label}: addShareEntry starts a share list where there was none`);
  await store.writeMeta({ ...(await store.readMeta(older.id)), share: { mode: 'link', collaborators: ['ada@example.org'] } });
  await Promise.all([store.addShareEntry(older.id, 'bob@example.org'), store.addShareEntry(older.id, '0000-0002-1825-0097')]);
  const shared = await store.readMeta(older.id);
  eq([shared.share.mode, [...shared.share.collaborators].sort()], ['link', ['0000-0002-1825-0097', 'ada@example.org', 'bob@example.org']], `${label}: two entries added at once both stay, the mode with them`);
  eq(shared.name, 'Renamed', `${label}: and the rest of the metadata is untouched`);
  await store.addShareEntry(older.id, 'bob@example.org');
  eq((await store.readMeta(older.id)).share.collaborators.length, 3, `${label}: adding an entry twice keeps one`);
  await store.writeMeta({ ...(await store.readMeta(older.id)), share: { ...(await store.readMeta(older.id)).share, viewers: ['carol@example.org'], linkRole: 'view' } });
  await store.addShareEntry(older.id, 'carol@example.org');
  const roles = (await store.readMeta(older.id)).share;
  eq([roles.viewers, roles.linkRole, roles.collaborators.includes('carol@example.org')], [['carol@example.org'], 'view', true], `${label}: addShareEntry keeps the share's roles`);
  check(!(await store.addShareEntry(`zz${t}`, 'ada@example.org')), `${label}: addShareEntry of a missing project is false`);
  check((await store.readMeta(`zz${t}`)) === null, `${label}: and creates nothing`);
  await throws(() => store.addShareEntry('../evil', 'ada@example.org'), 'bad project id', `${label}: addShareEntry bad id throws`);

  // read-change-write with nothing in between
  const bump = (m) => ({ ...m, share: { ...m.share, links: [...(m.share.links ?? []), { id: `l${(m.share.links ?? []).length}`, role: 'view', createdAt: 'x' }] } });
  await Promise.all([store.updateMeta(older.id, bump), store.updateMeta(older.id, bump), store.updateMeta(older.id, bump)]);
  eq((await store.readMeta(older.id)).share.links.map((l) => l.id), ['l0', 'l1', 'l2'], `${label}: three updateMeta at once each see the one before`);
  eq((await store.updateMeta(older.id, () => null)).share.links.length, 3, `${label}: updateMeta writing nothing answers what is stored`);
  eq((await store.readMeta(older.id)).name, 'Renamed', `${label}: and updateMeta keeps the rest`);
  check((await store.updateMeta(`zz${t}`, bump)) === null, `${label}: updateMeta of a missing project is null`);
  check((await store.readMeta(`zz${t}`)) === null, `${label}: and creates nothing`);
  await throws(() => store.updateMeta('../evil', bump), 'bad project id', `${label}: updateMeta bad id throws`);

  await store.deleteMeta(older.id);
  check((await store.readMeta(older.id)) === null, `${label}: deleteMeta`);

  // ---- comments ----
  eq(await store.loadComments(newer.id), [], `${label}: loadComments default []`);
  eq(await store.loadComments('../evil'), [], `${label}: loadComments bad id → []`);
  const comments = [{ id: `c-${t}`, branch: 'main', file: 'main.tex', anchor: { from: 0, to: 3, quote: 'abc' }, author: 'Ada', body: 'hi', resolved: false, createdAt: new Date().toISOString(), replies: [] }, {
    id: `d-${t}`, branch: 'main', file: 'main.tex', anchor: { from: 0, to: 0, quote: '' }, author: 'Claude (for Ada)', agentFor: 'u1', body: 'Decision needed: which?', resolved: true, createdAt: new Date().toISOString(),
    replies: [{ author: 'Ada', body: 'Decided: A', createdAt: new Date().toISOString(), answer: true }],
    decision: { question: 'which?', options: [{ label: 'A', consequence: 'x' }, { label: 'B' }], recommended: 1, waiting: ['§4'], project: true, assistant: true, answer: { option: 0, text: 'A', by: 'Ada', at: new Date().toISOString(), record: 'added' }, earlier: [{ text: 'B', by: 'Bea', at: new Date().toISOString() }] },
  }];
  await store.saveComments(newer.id, comments);
  eq(await store.loadComments(newer.id), comments, `${label}: comments roundtrip`);
  await throws(() => store.saveComments('../evil', []), 'bad project id', `${label}: saveComments bad id throws`);

  // read-change-write with nothing in between, also when there was no list yet
  const fresh = `cw${t}`;
  const bare = (id) => ({ id, name: 'P', rootFile: 'main.tex', engine: 'pdf', createdAt: new Date().toISOString() });
  check(!(await store.updateComments(fresh, () => { throw new Error('not called'); })), `${label}: updateComments of a missing project is false`);
  await store.writeMeta(bare(fresh));
  const add = (n) => (list) => [...list, { ...comments[0], id: `n${n}` }];
  await Promise.all(Array.from({ length: 20 }, (_, n) => store.updateComments(fresh, add(n))));
  eq((await store.loadComments(fresh)).map((c) => c.id).sort(), Array.from({ length: 20 }, (_, n) => `n${n}`).sort(), `${label}: twenty updateComments at once all stay`);
  const [threw, , behind] = await Promise.allSettled([
    store.updateComments(fresh, () => { throw new Error('not this one'); }),
    store.updateComments(fresh, (list) => { list.length = 0; return null; }),
    store.updateComments(fresh, add('next')),
  ]);
  eq([threw.reason?.message, behind.status], ['not this one', 'fulfilled'], `${label}: a change that throws reaches its caller and holds up no other`);
  eq((await store.loadComments(fresh)).length, 21, `${label}: and it stored nothing, nor did one that answers null`);
  await throws(() => store.updateComments('../evil', add(0)), 'bad project id', `${label}: updateComments bad id throws`);
  await Promise.all([store.updateComments(fresh, add('late')), store.deleteMeta(fresh).then(() => store.deleteComments(fresh)), store.updateComments(fresh, add('later'))]);
  eq(await store.loadComments(fresh), [], `${label}: deleteComments after deleteMeta leaves none, also of a write at the same moment`);
  await throws(() => store.deleteComments('../evil'), 'bad project id', `${label}: deleteComments bad id throws`);

  // ---- project visits (agent-review marks) ----
  const pv1 = `v1${t}`;
  const pv2 = `v2${t}`;
  const other = `u9-${t}`;
  check((await store.getProjectVisit(user.id, pv1, 'main')) === null, `${label}: unknown visit → null`);

  const visit = { userId: user.id, projectId: pv1, branch: 'main', head: 'a'.repeat(40), at: '2026-09-01T00:00:00.000Z', promptedHead: null };
  await store.setProjectVisit(visit);
  eq(await store.getProjectVisit(user.id, pv1, 'main'), visit, `${label}: visit roundtrip (promptedHead null)`);

  const prompted = { ...visit, head: 'b'.repeat(40), at: '2026-09-02T00:00:00.000Z', promptedHead: 'c'.repeat(40) };
  await store.setProjectVisit(prompted);
  eq(await store.getProjectVisit(user.id, pv1, 'main'), prompted, `${label}: setProjectVisit upserts in place`);

  // isolation: another user, another project, another branch each stand alone
  await store.setProjectVisit({ ...visit, userId: other });
  await store.setProjectVisit({ ...visit, projectId: pv2 });
  await store.setProjectVisit({ ...visit, branch: 'draft' });
  eq((await store.getProjectVisit(user.id, pv1, 'main')).head, prompted.head, `${label}: visit unaffected by neighbours`);
  eq((await store.getProjectVisit(other, pv1, 'main')).head, visit.head, `${label}: visit is per user`);
  eq((await store.getProjectVisit(user.id, pv2, 'main')).head, visit.head, `${label}: visit is per project`);
  eq((await store.getProjectVisit(user.id, pv1, 'draft')).head, visit.head, `${label}: visit is per branch`);

  const byKey = (a, b) => `${a.projectId} ${a.branch}`.localeCompare(`${b.projectId} ${b.branch}`);
  await store.setProjectVisit({ ...visit, branch: 'since:a/b' });
  eq((await store.listProjectVisitsOf(user.id)).sort(byKey), [prompted, { ...visit, projectId: pv2 }, { ...visit, branch: 'draft' }, { ...visit, branch: 'since:a/b' }].sort(byKey), `${label}: listProjectVisitsOf gives one person's marks in all projects, whole`);
  eq(await store.listProjectVisitsOf(`nobody-${t}`), [], `${label}: listProjectVisitsOf without marks → none`);

  const vAlias = await store.getProjectVisit(user.id, pv1, 'main');
  vAlias.head = 'TAMPERED';
  eq((await store.getProjectVisit(user.id, pv1, 'main')).head, prompted.head, `${label}: getProjectVisit result is a copy`);

  // id discipline: reads treat malformed ids as absent, writes refuse them
  check((await store.getProjectVisit(user.id, '../evil', 'main')) === null, `${label}: getProjectVisit bad id → null`);
  await throws(() => store.setProjectVisit({ ...visit, projectId: '../evil' }), 'bad project id', `${label}: setProjectVisit bad id throws`);
  await throws(() => store.deleteProjectVisits('../evil'), 'bad project id', `${label}: deleteProjectVisits bad id throws`);

  // marks go by person when access ends, by branch when it is deleted
  eq((await store.listProjectVisitors(pv1)).sort(), [user.id, other].sort(), `${label}: listProjectVisitors names each person once`);
  eq(await store.listProjectVisitors('../evil'), [], `${label}: listProjectVisitors bad id → none`);
  const leaver = `u8-${t}`;
  await store.setProjectVisit({ ...visit, userId: leaver });
  await store.setProjectVisit({ ...visit, userId: leaver, branch: 'since:main' });
  await store.setProjectVisit({ ...visit, userId: leaver, projectId: pv2 });
  await store.deleteProjectVisitsOf(leaver, pv1);
  check(!(await store.getProjectVisit(leaver, pv1, 'main')) && !(await store.getProjectVisit(leaver, pv1, 'since:main')), `${label}: deleteProjectVisitsOf clears each branch of that person`);
  check(!!(await store.getProjectVisit(leaver, pv2, 'main')) && !!(await store.getProjectVisit(other, pv1, 'main')), `${label}: deleteProjectVisitsOf leaves other projects and people`);
  await store.setProjectVisit({ ...visit, userId: other, branch: 'since:draft' });
  await store.setProjectVisit({ ...visit, branch: 'since:draft' });
  await store.deleteProjectVisitsAt(pv1, 'since:draft');
  check(!(await store.getProjectVisit(other, pv1, 'since:draft')) && !(await store.getProjectVisit(user.id, pv1, 'since:draft')), `${label}: deleteProjectVisitsAt clears everyone's row`);
  check(!!(await store.getProjectVisit(user.id, pv1, 'draft')), `${label}: deleteProjectVisitsAt leaves the other key`);

  // purging a project takes every branch row of every user with it
  await store.deleteProjectVisits(pv1);
  check((await store.getProjectVisit(user.id, pv1, 'main')) === null, `${label}: deleteProjectVisits clears the owner's row`);
  check((await store.getProjectVisit(user.id, pv1, 'draft')) === null, `${label}: deleteProjectVisits clears every branch`);
  check((await store.getProjectVisit(other, pv1, 'main')) === null, `${label}: deleteProjectVisits clears every user`);
  check((await store.getProjectVisit(user.id, pv2, 'main')) !== null, `${label}: deleteProjectVisits leaves another project standing`);

  // ---- project list: opens ----
  const po1 = `o1${t}`;
  const po2 = `o2${t}`;
  eq(await store.listProjectOpens(user.id), [], `${label}: no opens → []`);
  check((await store.getProjectOpen(user.id, po1)) === null, `${label}: unknown open → null`);
  const opened = { userId: user.id, projectId: po1, at: '2026-10-01T00:00:00.000Z', branch: 'draft', hidden: false };
  await store.setProjectOpen(opened);
  eq(await store.getProjectOpen(user.id, po1), opened, `${label}: open roundtrip`);
  const hiddenOnly = { userId: user.id, projectId: po2, at: null, branch: null, hidden: true };
  await store.setProjectOpen(hiddenOnly);
  eq(await store.getProjectOpen(user.id, po2), hiddenOnly, `${label}: a removal without an open keeps at and branch null`);
  eq((await store.listProjectOpens(user.id)).sort((a, b) => a.projectId.localeCompare(b.projectId)), [opened, hiddenOnly], `${label}: listProjectOpens returns the user's rows`);
  await store.setProjectOpen({ ...opened, at: '2026-10-02T00:00:00.000Z', branch: 'main' });
  eq(await store.getProjectOpen(user.id, po1), { ...opened, at: '2026-10-02T00:00:00.000Z', branch: 'main' }, `${label}: setProjectOpen upserts in place`);
  await store.setProjectOpen(opened);

  await store.setProjectOpen({ ...opened, userId: other });
  eq(await store.listProjectOpens(other), [{ ...opened, userId: other }], `${label}: opens are per user`);
  await store.setProjectOpen({ ...opened, userId: other, at: '2026-10-03T00:00:00.000Z' });
  const lastOpens = await store.lastProjectOpens();
  eq([lastOpens.get(po1), lastOpens.has(po2)], ['2026-10-03T00:00:00.000Z', false], `${label}: lastProjectOpens has whoever came last, and nobody for a project never opened`);
  await store.setProjectOpen({ ...opened, userId: other });
  const oAlias = await store.getProjectOpen(user.id, po1);
  oAlias.branch = 'TAMPERED';
  eq((await store.getProjectOpen(user.id, po1)).branch, 'draft', `${label}: getProjectOpen result is a copy`);

  await store.resetProjectOpenBranch(po1, 'draft');
  eq((await store.getProjectOpen(user.id, po1)).branch, 'main', `${label}: resetProjectOpenBranch moves an open of the deleted branch to main`);
  eq((await store.getProjectOpen(other, po1)).branch, 'main', `${label}: for every user`);
  eq((await store.getProjectOpen(user.id, po1)).at, opened.at, `${label}: and keeps when it was opened`);
  await store.setProjectOpen({ ...opened, branch: 'keep' });
  await store.resetProjectOpenBranch(po1, 'draft');
  eq((await store.getProjectOpen(user.id, po1)).branch, 'keep', `${label}: resetProjectOpenBranch leaves other branches alone`);

  // tags: the person's own, written alone and kept by every other write
  await store.setProjectTags(user.id, po1, ['Thesis', 'grant']);
  eq((await store.getProjectOpen(user.id, po1)).tags, ['Thesis', 'grant'], `${label}: setProjectTags roundtrip`);
  eq((await store.getProjectOpen(user.id, po1)).branch, 'keep', `${label}: setProjectTags leaves the open as it was`);
  check((await store.getProjectOpen(other, po1)).tags === undefined, `${label}: tags are per user`);
  await store.setProjectOpen({ userId: user.id, projectId: po1, at: '2026-10-05T00:00:00.000Z', branch: 'main', hidden: true });
  eq(await store.getProjectOpen(user.id, po1), { userId: user.id, projectId: po1, at: '2026-10-05T00:00:00.000Z', branch: 'main', hidden: true, tags: ['Thesis', 'grant'] }, `${label}: setProjectOpen keeps the tags`);
  const tagAlias = await store.getProjectOpen(user.id, po1);
  tagAlias.tags.push('TAMPERED');
  eq((await store.getProjectOpen(user.id, po1)).tags, ['Thesis', 'grant'], `${label}: the tags read are a copy`);
  await store.resetProjectOpenBranch(po1, 'main');
  eq((await store.getProjectOpen(user.id, po1)).tags, ['Thesis', 'grant'], `${label}: resetProjectOpenBranch keeps the tags`);
  const po3 = `o3${t}`;
  await store.setProjectTags(user.id, po3, ['solo']);
  eq(await store.getProjectOpen(user.id, po3), { userId: user.id, projectId: po3, at: null, branch: null, hidden: false, tags: ['solo'] }, `${label}: setProjectTags without a row makes one, never opened and not hidden`);
  await store.setProjectTags(user.id, po3, []);
  eq(await store.getProjectOpen(user.id, po3), { userId: user.id, projectId: po3, at: null, branch: null, hidden: false }, `${label}: an empty list stores no tags`);
  await store.deleteProjectOpen(user.id, po3);
  await throws(() => store.setProjectTags(user.id, '../evil', ['x']), 'bad project id', `${label}: setProjectTags bad id throws`);
  await store.setProjectOpen(opened);
  eq((await store.getProjectOpen(user.id, po1)).tags, ['Thesis', 'grant'], `${label}: and the tags stay through the next open`);
  await store.setProjectTags(user.id, po1, []);
  eq(await store.getProjectOpen(user.id, po1), opened, `${label}: cleared tags leave the row as it was`);
  await store.setProjectTags(user.id, po1, ['kept']);

  check((await store.getProjectOpen(user.id, '../evil')) === null, `${label}: getProjectOpen bad id → null`);
  await throws(() => store.setProjectOpen({ ...opened, projectId: '../evil' }), 'bad project id', `${label}: setProjectOpen bad id throws`);
  await throws(() => store.deleteProjectOpens('../evil'), 'bad project id', `${label}: deleteProjectOpens bad id throws`);

  await store.deleteProjectOpen(user.id, po2);
  check((await store.getProjectOpen(user.id, po2)) === null, `${label}: deleteProjectOpen`);
  await store.deleteProjectOpen(user.id, po2); // no throw on a missing row
  await store.deleteProjectOpens(po1);
  check((await store.getProjectOpen(user.id, po1)) === null && (await store.getProjectOpen(other, po1)) === null, `${label}: deleteProjectOpens clears every user's row, tags too`);
  eq(await store.listProjectOpens(user.id), [], `${label}: nothing left for the user`);

  // ---- project list: activity ----
  const pa = `a1${t}`;
  const pb = `a2${t}`;
  const ours = (rows) => rows.filter((r) => r.projectId === pa || r.projectId === pb).sort((a, b) => a.projectId.localeCompare(b.projectId));
  eq(ours(await store.listProjectActivity()), [], `${label}: no activity yet`);
  const edit = { at: '2026-10-03T10:00:00.000Z', byId: user.id, byName: 'Ada', branch: 'main' };
  await store.setLastEdit(pa, edit);
  eq(ours(await store.listProjectActivity()), [{ projectId: pa, lastEdit: edit, compile: {} }], `${label}: setLastEdit creates the row`);
  await store.setLastEdit(pa, { ...edit, at: '2026-10-03T09:00:00.000Z', byName: 'Older' });
  eq(ours(await store.listProjectActivity())[0].lastEdit, edit, `${label}: an older last edit never replaces a newer one`);
  const newerEdit = { at: '2026-10-03T11:00:00.000Z', byId: null, byName: 'Claude', branch: 'draft' };
  await store.setLastEdit(pa, newerEdit);
  eq(ours(await store.listProjectActivity())[0].lastEdit, newerEdit, `${label}: a newer last edit replaces it, null id included`);

  const okMark = { status: 'ok', errors: 0, at: '2026-10-03T12:00:00.000Z' };
  const errMark = { status: 'error', errors: 3, at: '2026-10-03T12:05:00.000Z' };
  await store.setCompileMark(pa, 'main', okMark);
  await store.setCompileMark(pa, 'feature/x', errMark);
  eq(ours(await store.listProjectActivity())[0], { projectId: pa, lastEdit: newerEdit, compile: { main: okMark, 'feature/x': errMark } }, `${label}: compile marks per branch, beside the last edit`);
  await store.setCompileMark(pa, 'main', errMark);
  eq(ours(await store.listProjectActivity())[0].compile.main, errMark, `${label}: setCompileMark replaces the branch's mark`);
  await store.setCompileMark(pa, 'feature/x', null);
  eq(ours(await store.listProjectActivity())[0].compile, { main: errMark }, `${label}: null forgets one branch's mark`);
  await store.setCompileMark(pb, 'main', okMark);
  eq(ours(await store.listProjectActivity())[1], { projectId: pb, lastEdit: null, compile: { main: okMark } }, `${label}: a mark alone creates the row with no last edit`);
  await store.setCompileMark(`a3${t}`, 'main', null); // forgetting on a project with no row is a no-op
  check(!(await store.listProjectActivity()).some((r) => r.projectId === `a3${t}`), `${label}: forgetting creates no row`);
  const aAlias = ours(await store.listProjectActivity())[0];
  aAlias.compile.main.errors = 99;
  eq(ours(await store.listProjectActivity())[0].compile.main.errors, 3, `${label}: listProjectActivity result is a copy`);

  // Many at once, same rule per row: pa keeps its newer edit, pb gains one.
  const histEdit = { at: '2026-10-01T08:00:00.000Z', byId: null, byName: null, branch: 'main' };
  await store.setLastEdits([{ projectId: pa, lastEdit: histEdit }, { projectId: pb, lastEdit: histEdit }]);
  eq(ours(await store.listProjectActivity()).map((r) => r.lastEdit), [newerEdit, histEdit], `${label}: setLastEdits keeps the newer edit of each row`);
  eq(ours(await store.listProjectActivity())[1].compile, { main: okMark }, `${label}: setLastEdits leaves compile marks alone`);
  await throws(() => store.setLastEdits([{ projectId: pa, lastEdit: newerEdit }, { projectId: '../evil', lastEdit: edit }]), 'bad project id', `${label}: setLastEdits bad id throws`);
  await throws(() => store.setLastEdit('../evil', edit), 'bad project id', `${label}: setLastEdit bad id throws`);
  await throws(() => store.setCompileMark('../evil', 'main', okMark), 'bad project id', `${label}: setCompileMark bad id throws`);
  await throws(() => store.deleteProjectActivity('../evil'), 'bad project id', `${label}: deleteProjectActivity bad id throws`);
  await store.deleteProjectActivity(pa);
  eq(ours(await store.listProjectActivity()).map((r) => r.projectId), [pb], `${label}: deleteProjectActivity removes one project's row`);
  await store.deleteProjectActivity(pb);

  // ---- invitations ----
  const pi = `i1${t}`;
  const pj = `i2${t}`;
  const iid = (n) => crypto.createHash('sha256').update(`${t}-${n}`).digest('hex').slice(0, 32);
  const to = `inv-${t}@example.org`;
  const orcid = `0000-0002-${t.slice(0, 4).replace(/\D/g, '1').padEnd(4, '1')}-000X`;
  check((await store.getInvitation(iid(1))) === null, `${label}: unknown invitation → null`);
  eq(await store.listProjectInvitations(pi), [], `${label}: no invitations → []`);
  const inv = { id: iid(1), projectId: pi, to, invitedBy: user.id, createdAt: '2026-10-29T08:00:00.000Z', expiresAt: '2026-11-12T08:00:00.000Z', status: 'pending', respondedAt: null, emailedAt: null };
  await store.setInvitation(inv);
  eq(await store.getInvitation(inv.id), inv, `${label}: invitation roundtrip`);
  const mailed = { ...inv, emailedAt: '2026-10-29T08:00:01.000Z', expiresAt: '2026-11-13T08:00:00.000Z' };
  await store.setInvitation(mailed);
  eq(await store.getInvitation(inv.id), mailed, `${label}: setInvitation replaces by id`);
  const second = { ...inv, id: iid(2), to: orcid, createdAt: '2026-10-29T09:00:00.000Z' };
  const elsewhere = { ...inv, id: iid(3), projectId: pj, createdAt: '2026-10-29T07:00:00.000Z' };
  await store.setInvitation(second);
  await store.setInvitation(elsewhere);
  eq((await store.listProjectInvitations(pi)).map((i) => i.id), [inv.id, second.id], `${label}: listProjectInvitations is per project, oldest first`);
  eq((await store.listInvitationsTo([to])).map((i) => i.id), [elsewhere.id, inv.id], `${label}: listInvitationsTo finds an address across projects, oldest first`);
  eq((await store.listInvitationsTo([to, orcid])).map((i) => i.id), [elsewhere.id, inv.id, second.id], `${label}: and several recipients at once`);
  eq(await store.listInvitationsTo([`nobody-${t}@example.org`]), [], `${label}: listInvitationsTo of nobody → []`);
  eq(await store.listInvitationsTo([]), [], `${label}: listInvitationsTo of no recipients → []`);
  const iAlias = await store.getInvitation(inv.id);
  iAlias.status = 'accepted';
  eq((await store.getInvitation(inv.id)).status, 'pending', `${label}: getInvitation result is a copy`);

  check(await store.updatePendingInvitation(inv.id, { emailedAt: '2026-10-30T08:00:00.000Z' }), `${label}: updatePendingInvitation on a pending invitation`);
  eq(await store.getInvitation(inv.id), { ...mailed, emailedAt: '2026-10-30T08:00:00.000Z' }, `${label}: sets only the field given`);
  check(await store.updatePendingInvitation(inv.id, { expiresAt: '2026-11-14T08:00:00.000Z' }), `${label}: and the expiry`);
  const renewedRow = { ...mailed, emailedAt: '2026-10-30T08:00:00.000Z', expiresAt: '2026-11-14T08:00:00.000Z' };
  eq(await store.getInvitation(inv.id), renewedRow, `${label}: keeping the other fields`);
  check(await store.settleInvitation(inv.id, 'accepted', '2026-10-29T10:00:00.000Z'), `${label}: settling a pending invitation wins`);
  eq(await store.getInvitation(inv.id), { ...renewedRow, status: 'accepted', respondedAt: '2026-10-29T10:00:00.000Z' }, `${label}: and records status and time`);
  check(!(await store.updatePendingInvitation(inv.id, { expiresAt: '2027-01-01T00:00:00.000Z', emailedAt: '2027-01-01T00:00:00.000Z' })), `${label}: updatePendingInvitation leaves a settled invitation alone`);
  eq((await store.getInvitation(inv.id)).expiresAt, renewedRow.expiresAt, `${label}: unchanged`);
  check(!(await store.updatePendingInvitation(iid(9), { emailedAt: '2027-01-01T00:00:00.000Z' })), `${label}: updatePendingInvitation of an unknown id is false`);
  check(!(await store.settleInvitation(inv.id, 'declined', '2026-10-29T10:00:01.000Z')), `${label}: a settled invitation cannot be settled again`);
  eq((await store.getInvitation(inv.id)).status, 'accepted', `${label}: the first answer stands`);
  const race = await Promise.all([store.settleInvitation(second.id, 'accepted', '2026-10-29T11:00:00.000Z'), store.settleInvitation(second.id, 'withdrawn', '2026-10-29T11:00:00.000Z')]);
  eq(race.filter(Boolean).length, 1, `${label}: two concurrent answers, one winner`);
  check(!(await store.settleInvitation(iid(9), 'accepted', '2026-10-29T11:00:00.000Z')), `${label}: settling an unknown invitation is false`);
  check(!(await store.settleInvitation('../evil', 'accepted', '2026-10-29T11:00:00.000Z')), `${label}: settling a malformed id is false`);

  check((await store.getInvitation('../evil')) === null, `${label}: getInvitation bad id → null`);
  await throws(() => store.setInvitation({ ...inv, id: 'not-hex' }), 'bad invitation id', `${label}: setInvitation bad id throws`);
  await throws(() => store.setInvitation({ ...inv, id: iid(4), projectId: '../evil' }), 'bad project id', `${label}: setInvitation bad project id throws`);
  await throws(() => store.deleteProjectInvitations('../evil'), 'bad project id', `${label}: deleteProjectInvitations bad id throws`);

  await store.deleteInvitation(second.id);
  check((await store.getInvitation(second.id)) === null, `${label}: deleteInvitation`);
  await store.deleteInvitation(second.id); // no throw on a missing row
  await store.deleteInvitation('../evil'); // nor on a malformed id
  await store.setInvitation(second);
  await store.deleteProjectInvitations(pi);
  eq(await store.listProjectInvitations(pi), [], `${label}: deleteProjectInvitations clears the project`);
  eq((await store.listProjectInvitations(pj)).map((i) => i.id), [elsewhere.id], `${label}: and leaves another project's alone`);
  await store.deleteProjectInvitations(pj);

  // ---- usage ----
  const month = '2026-08';
  eq(await store.getUsageSeconds(user.id, month), 0, `${label}: usage default 0`);
  await store.addUsageSeconds(user.id, month, 12.5);
  await store.addUsageSeconds(user.id, month, 7.5);
  eq(await store.getUsageSeconds(user.id, month), 20, `${label}: usage accumulates`);
  eq(await store.getUsageSeconds(user.id, '2026-09'), 0, `${label}: usage months isolated`);
  const before = await store.totalUsageSeconds(month);
  await store.addUsageSeconds(orcidUser.id, month, 5);
  eq((await store.totalUsageSeconds(month)) - before, 5, `${label}: totalUsageSeconds sums across users`);

  // ---- connections ----
  check((await store.getConnection(user.id, 'github')) === null, `${label}: connection default null`);
  const conn = { token: 'secret', login: 'ada' };
  await store.setConnection(user.id, 'github', conn);
  eq(await store.getConnection(user.id, 'github'), conn, `${label}: connection roundtrip`);
  const cAlias = await store.getConnection(user.id, 'github');
  cAlias.token = 'TAMPERED';
  eq((await store.getConnection(user.id, 'github')).token, 'secret', `${label}: getConnection result is a copy`);
  eq((await store.listConnections()).filter((c) => c.userId === user.id), [{ userId: user.id, provider: 'github', data: conn }], `${label}: listConnections`);
  // Keys at rest (vault.ts): through the wrapper as before, sealed underneath.
  const vault = new Vault({ ALDINE_SECRETS_KEY: 'k'.repeat(40) });
  const wrapped = sealed(store, vault);
  await resealStore(store, vault);
  check((await store.getConnection(user.id, 'github')).token.startsWith('enc:v1:'), `${label}: resealStore seals what was readable`);
  eq(await wrapped.getConnection(user.id, 'github'), conn, `${label}: and the wrapper opens it`);
  eq((await resealStore(store, vault)).changed, 0, `${label}: once`);
  const zid = `z${Date.now().toString(36)}`;
  await wrapped.writeMeta({ id: zid, name: 'Z', rootFile: 'main.tex', engine: 'pdf', createdAt: new Date().toISOString(), zotero: { apiKey: 'zkey', userId: 1, libraryPrefix: 'users/1', bibFile: 'z.bib' } });
  await wrapped.updateMeta(zid, (m) => ({ ...m, name: `${m.name}-${m.zotero.apiKey}` }));
  eq([(await wrapped.readMeta(zid)).name, (await wrapped.readMeta(zid)).zotero.apiKey, (await store.readMeta(zid)).zotero.apiKey.startsWith('enc:v1:')], ['Z-zkey', 'zkey', true], `${label}: a project's Zotero key likewise, inside an update too`);
  check((await wrapped.listMeta()).some((m) => m.id === zid && m.zotero.apiKey === 'zkey'), `${label}: and in the list`);
  await wrapped.deleteMeta(zid);
  await store.dropFreed();
  await store.setConnection(user.id, 'github', conn);
  await store.deleteConnection(user.id, 'github');
  check((await store.getConnection(user.id, 'github')) === null, `${label}: deleteConnection`);

  // ---- further addresses (UserEmail): pending ones count for nothing,
  //      a confirmed one belongs to one account across addresses and further addresses ----
  {
    const at = '2026-01-01T00:00:00.000Z';
    const link = (hash) => ({ hash, expiresAt: '2099-01-01T00:00:00.000Z' });
    const a = { id: `ea-${t}`, email: `ea-${t}@example.com`, name: 'A', salt: 's', hash: 'h', createdAt: new Date().toISOString() };
    const b = { id: `eb-${t}`, email: `eb-${t}@example.com`, name: 'B', salt: 's', hash: 'h', createdAt: new Date().toISOString() };
    await store.createUser(a);
    await store.createUser(b);
    const x = `ex-${t}@example.com`;
    check(await store.addUserEmail(a.id, x, link('1'), at), `${label}: addUserEmail`);
    check(!(await store.addUserEmail(a.id, x, link('2'), at)), `${label}: addUserEmail refuses an address the account has`);
    check(!(await store.addUserEmail(a.id, a.email, link('2'), at)), `${label}: addUserEmail refuses the account's own address`);
    check(!(await store.addUserEmail(`missing-${t}`, `em-${t}@example.com`, link('2'), at)), `${label}: addUserEmail refuses a missing account`);
    eq((await store.getUser(a.id)).emails, [{ email: x, addedAt: at, pending: link('1') }], `${label}: getUser carries further addresses`);
    eq((await store.findUserByEmail(a.email)).emails?.length, 1, `${label}: findUserByEmail carries further addresses`);
    check((await store.findUserByExtraEmail(x)) === null, `${label}: a pending further address finds nobody`);
    check(await store.addUserEmail(b.id, x, link('3'), at), `${label}: two accounts may wait on one address`);
    check(await store.setUserEmailPending(a.id, x, link('4')), `${label}: setUserEmailPending`);
    eq((await store.getUser(a.id)).emails[0].pending, link('4'), `${label}: setUserEmailPending writes the new link`);
    eq(await store.confirmUserEmail(a.id, x), 'ok', `${label}: confirmUserEmail`);
    check(!(await store.setUserEmailPending(a.id, x, link('5'))), `${label}: no new link for a confirmed address`);
    eq((await store.getUser(a.id)).emails, [{ email: x, addedAt: at }], `${label}: a confirmed further address has no link`);
    eq((await store.findUserByExtraEmail(x))?.id, a.id, `${label}: findUserByExtraEmail`);
    eq(await store.confirmUserEmail(b.id, x), 'taken', `${label}: another account's confirmed further address is taken`);
    eq(await store.confirmUserEmail(b.id, `nope-${t}@example.com`), 'missing', `${label}: confirmUserEmail of an address not on the account`);
    await throws(() => store.createUser({ ...b, id: `ec-${t}`, email: x }), 'An account with that email already exists', `${label}: createUser refuses another account's confirmed further address`);
    await throws(async () => put({ ...(await store.getUser(b.id)), email: x }), 'An account with that email already exists', `${label}: updateUser refuses another account's confirmed further address`);
    eq((await store.getUser(b.id)).email, b.email, `${label}: the refused updateUser changed nothing`);
    check(await store.addUserEmail(b.id, a.email, link('6'), at), `${label}: another account's address may wait`);
    eq(await store.confirmUserEmail(b.id, a.email), 'taken', `${label}: another account's address is taken`);
    eq((await store.listUsers()).find((u) => u.id === a.id).emails.map((e) => e.email), [x], `${label}: listUsers carries further addresses`);
    await put({ ...(await store.getUser(a.id)), emails: undefined, name: 'A2' });
    eq((await store.getUser(a.id)).emails?.length, 1, `${label}: updateUser leaves further addresses as stored`);
    check(!(await store.makePrimaryEmail(b.id, a.email)), `${label}: makePrimaryEmail refuses a pending address`);
    check(await store.makePrimaryEmail(a.id, x), `${label}: makePrimaryEmail`);
    const swapped = await store.getUser(a.id);
    eq([swapped.email, swapped.emails.map((e) => [e.email, !!e.pending])], [x, [[a.email, false]]], `${label}: makePrimaryEmail swaps the addresses`);
    eq((await store.findUserByEmail(x))?.id, a.id, `${label}: the new address finds the account`);
    eq((await store.findUserByExtraEmail(a.email))?.id, a.id, `${label}: the old address stays the account's`);
    eq(await store.confirmUserEmail(b.id, a.email), 'taken', `${label}: the old address is still taken`);
    check(await store.removeUserEmail(b.id, a.email), `${label}: removeUserEmail`);
    check(!(await store.removeUserEmail(b.id, a.email)), `${label}: removeUserEmail of an address not there`);
    await store.deleteUser(a.id);
    check((await store.findUserByExtraEmail(a.email)) === null, `${label}: deleteUser removes further addresses`);
    eq(await store.confirmUserEmail(b.id, x), 'ok', `${label}: a deleted account's addresses are free`);
    const c = { id: `ec2-${t}`, email: `ec2-${t}@example.com`, name: 'C', salt: 's', hash: 'h', createdAt: new Date().toISOString(), emails: [{ email: `ec3-${t}@example.com`, addedAt: at }, { email: `ec4-${t}@example.com`, addedAt: at, pending: link('7') }] };
    await store.createUser(c);
    eq(await store.getUser(c.id), c, `${label}: createUser stores the further addresses given`);
    await store.deleteUser(b.id);
    await store.deleteUser(c.id);
  }

  // ---- sign-in links: single sign-on identities connected to an account ----
  const linkSub = `oidc:abc:${t}`;
  eq(await store.listSignInLinks(user.id), [], `${label}: no sign-in links by default`);
  check((await store.findSignInLink(linkSub)) === null, `${label}: findSignInLink missing → null`);
  const oidcLink = { subject: linkSub, userId: user.id, provider: 'oidc', createdAt: '2026-11-06T10:00:00.000Z' };
  eq(await store.createSignInLink(oidcLink), true, `${label}: createSignInLink inserts`);
  eq(await store.findSignInLink(linkSub), oidcLink, `${label}: findSignInLink roundtrip`);
  eq(await store.createSignInLink({ ...oidcLink, userId: signup.id }), false, `${label}: a subject links one account only`);
  eq((await store.findSignInLink(linkSub)).userId, user.id, `${label}: a refused link changes nothing`);
  eq(await store.createSignInLink({ ...oidcLink, subject: `oidc:abc:other-${t}` }), false, `${label}: one link per account and provider`);
  check((await store.findSignInLink(`oidc:abc:other-${t}`)) === null, `${label}: and the refused one is not stored`);
  const orcidLink = { subject: `orcid:${t}`, userId: user.id, provider: 'orcid', createdAt: '2026-11-06T09:00:00.000Z' };
  eq(await store.createSignInLink(orcidLink), true, `${label}: another provider links the same account`);
  eq(await store.listSignInLinks(user.id), [orcidLink, oidcLink], `${label}: listSignInLinks, oldest first`);
  eq(await store.listSignInLinks(signup.id), [], `${label}: listSignInLinks is per account`);
  const linkAlias = await store.findSignInLink(linkSub);
  linkAlias.userId = 'TAMPERED';
  eq((await store.findSignInLink(linkSub)).userId, user.id, `${label}: findSignInLink result is a copy`);
  eq(await store.deleteSignInLink(user.id, 'oidc'), true, `${label}: deleteSignInLink removes the link`);
  eq(await store.deleteSignInLink(user.id, 'oidc'), false, `${label}: deleteSignInLink of a missing link → false`);
  eq(await store.deleteSignInLink(signup.id, 'orcid'), false, `${label}: deleteSignInLink only removes the account's own link`);
  check((await store.findSignInLink(linkSub)) === null, `${label}: a removed link is not found`);
  eq(await store.listSignInLinks(user.id), [orcidLink], `${label}: the other link stays`);
  eq(await store.createSignInLink({ ...oidcLink, userId: signup.id }), true, `${label}: a removed subject can link again`);
  await store.deleteSignInLink(signup.id, 'oidc');
  await store.deleteSignInLink(user.id, 'orcid');

  // ---- deleteUser: the account and every row that exists only for it ----
  const gone = { id: `u10-${t}`, email: `g-${t}@example.com`, name: 'Gus', salt: 's', hash: 'h', createdAt: new Date().toISOString() };
  await store.createUser(gone);
  const gp = `pg${t}`;
  const later = Date.now() + 60_000;
  await store.createSession(`gs-${t}`, gone.id, later, Date.now());
  await store.createSession(`ks-${t}`, user.id, later, Date.now());
  await store.createReset(`gr-${t}`, gone.id, later);
  const gTok = { ...tok, id: `gpat-${t}`, hash: `digest-gpat-${t}`, userId: gone.id };
  await store.createToken(gTok);
  const gRf = rf(30, { userId: gone.id, family: `gfam-${t}`, tokenId: gTok.id });
  await store.createRefresh(gRf);
  await store.setConnection(gone.id, 'github', { token: 'secret' });
  await store.setProjectOpen({ userId: gone.id, projectId: gp, at: '2026-10-01T00:00:00.000Z', branch: 'main', hidden: false });
  await store.setProjectOpen({ userId: user.id, projectId: gp, at: '2026-10-01T00:00:00.000Z', branch: 'main', hidden: false });
  await store.setProjectVisit({ userId: gone.id, projectId: gp, branch: 'main', head: 'abc', at: '2026-10-01T00:00:00.000Z', promptedHead: null });
  await store.addUsageSeconds(gone.id, month, 7);
  await store.createSignInLink({ subject: `orcid:gone-${t}`, userId: gone.id, provider: 'orcid', createdAt: '2026-11-06T10:00:00.000Z' });
  await store.deleteUser(gone.id);
  check((await store.getUser(gone.id)) === null, `${label}: deleteUser removes the account`);
  check((await store.findUserByEmail(gone.email)) === null, `${label}: deleteUser frees the address`);
  check((await store.getSession(`gs-${t}`)) === null, `${label}: deleteUser removes its sessions`);
  check((await store.getSession(`ks-${t}`)) !== null, `${label}: deleteUser leaves another account's session`);
  check((await store.getReset(`gr-${t}`)) === null, `${label}: deleteUser removes its reset links`);
  check((await store.getToken(gTok.id)) === null, `${label}: deleteUser removes its access tokens`);
  check((await store.getRefreshByHash(gRf.hash)) === null, `${label}: deleteUser removes its refresh tokens`);
  check((await store.getConnection(gone.id, 'github')) === null, `${label}: deleteUser removes its connections`);
  eq(await store.listProjectOpens(gone.id), [], `${label}: deleteUser removes its project list rows`);
  check((await store.getProjectOpen(user.id, gp)) !== null, `${label}: deleteUser leaves another account's project list row`);
  check((await store.getProjectVisit(gone.id, gp, 'main')) === null, `${label}: deleteUser removes its review marks`);
  check((await store.findSignInLink(`orcid:gone-${t}`)) === null, `${label}: deleteUser removes its sign-in links`);
  eq(await store.getUsageSeconds(gone.id, month), 7, `${label}: deleteUser keeps the usage seconds (instance totals)`);
  await put(gone); // a password reset that finished after the delete
  check((await store.getUser(gone.id)) === null, `${label}: updateUser does not bring a deleted account back`);
  await store.deleteUser(`missing-${t}`); // no throw
  await store.createUser({ ...gone, id: `u11-${t}` });
  eq((await store.findUserByEmail(gone.email)).id, `u11-${t}`, `${label}: a new account may take a deleted account's address`);
  await store.deleteProjectOpens(gp);

  await store.close();
  console.log(`✓ ${label}: conformance suite passed`);
}

// ---- SQLite leg (always) ----
const tmpSqlite = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-db-'));
const { SqliteStore } = await import('../src/db/sqlite.ts');
await runSuite(new SqliteStore(path.join(tmpSqlite, 'aldine.db')), 'SqliteStore');
fs.rmSync(tmpSqlite, { recursive: true, force: true });

// ---- JSON leg (always) ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-db-'));
const { JsonStore } = await import('../src/db/json.ts');
await runSuite(new JsonStore(tmp), 'JsonStore');
await runCommentWrites('SqliteStore', { ALDINE_DATASTORE: 'sqlite' });
await runRecordWrites('SqliteStore', { ALDINE_DATASTORE: 'sqlite' });
await runCommentWrites('JsonStore', { ALDINE_DATASTORE: 'json' });
await runRecordWrites('JsonStore', { ALDINE_DATASTORE: 'json' });
fs.rmSync(tmp, { recursive: true, force: true });

// ---- Postgres leg (only with TEST_DATABASE_URL) ----
if (process.env.TEST_DATABASE_URL) {
  const { PgStore } = await import('../src/db/pg.ts');
  // Nodes booting together create the schema one at a time (advisory lock):
  // concurrent CREATE OR REPLACE FUNCTION otherwise fails "tuple concurrently updated".
  const nodes = Array.from({ length: 4 }, () => new PgStore(process.env.TEST_DATABASE_URL));
  await Promise.all(nodes.map((n) => n.init()));
  const pg = nodes.shift();
  await Promise.all(nodes.map((n) => n.close()));
  // An account and its addresses are written together or not at all.
  const t = uniq();
  await pg.createUser({ id: `pga-${t}`, email: `pga-${t}@example.com`, name: 'A', salt: 's', hash: 'h', createdAt: new Date().toISOString(), emails: [{ email: `shared-${t}@example.com`, addedAt: new Date().toISOString() }] });
  let refused = '';
  try {
    await pg.createUser({ id: `pgb-${t}`, email: `pgb-${t}@example.com`, name: 'B', salt: 's', hash: 'h', createdAt: new Date().toISOString(), emails: [{ email: `shared-${t}@example.com`, addedAt: new Date().toISOString() }] });
  } catch (err) { refused = err.message; }
  eq(refused, 'An account with that email already exists', 'PgStore: an account whose further address is taken is refused');
  eq(await pg.getUser(`pgb-${t}`), null, 'PgStore: and leaves no account behind');
  const [one, two] = [0, 1].map(() => new PgStore(process.env.TEST_DATABASE_URL));
  await Promise.all([one.init(), two.init()]);
  const shared = `cs${t}`;
  await one.writeMeta({ id: shared, name: 'P', rootFile: 'main.tex', engine: 'pdf', createdAt: new Date().toISOString() });
  await Promise.all(Array.from({ length: 30 }, (_, n) => (n % 2 ? one : two).updateComments(shared, (list) => [...list, { id: `n${n}` }])));
  eq((await one.loadComments(shared)).length, 30, 'PgStore: two servers writing comments at once lose none');
  // One server at a time works on a project by itself; a server that is gone holds nothing.
  {
    eq(await Promise.all([one.claimProject(shared), one.claimProject(shared)]), [true, true], 'PgStore: a server has its own claim, however often it asks');
    eq([await two.claimProject(shared), await two.claimProject(`${shared}x`)], [false, true], 'PgStore: another server does not get it, and gets another project');
    await one.releaseProject(shared);
    eq(await two.claimProject(shared), true, 'PgStore: released once, it is free');
    const pid = (await two.claims.client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    await one.pool.query(`SELECT pg_terminate_backend($1)`, [pid]);
    await new Promise((r) => setTimeout(r, 200));
    eq(await one.claimProject(shared), true, 'PgStore: a lost connection gives its claims up');
    eq([await two.claimProject(shared), await two.claimProject(`${shared}x`)], [false, true], 'PgStore: and the server that lost it knows, and can claim again');
    await one.releaseProject(shared);
  }
  // Connections ended by the database, while a write waits for a row lock and while idle.
  {
    const uid = `lost-${t}`;
    await one.createUser({ id: uid, email: `${uid}@example.com`, name: 'L', salt: 's', hash: 'h', createdAt: new Date().toISOString() });
    const waiting = async () => (await two.pool.query(`SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND pid<>pg_backend_pid()`)).rows.map((r) => r.pid);
    const writes = {
      comments: [`SELECT 1 FROM comments WHERE project_id=$1 FOR UPDATE`, shared, () => one.updateComments(shared, (list) => list)],
      project: [`SELECT 1 FROM project_meta WHERE id=$1 FOR UPDATE`, shared, () => one.updateMeta(shared, (m) => m)],
      account: [`SELECT 1 FROM users WHERE id=$1 FOR UPDATE`, uid, () => one.updateUser(uid, (u) => u)],
    };
    for (const [what, [lock, id, write]] of Object.entries(writes)) {
      const holder = await two.pool.connect();
      await holder.query('BEGIN');
      await holder.query(lock, [id]);
      const failed = write().then(() => null, (err) => err);
      let pids = [];
      for (let i = 0; i < 200 && !pids.length; i++) { pids = await waiting(); if (!pids.length) await new Promise((r) => setTimeout(r, 20)); }
      for (const pid of pids) await two.pool.query(`SELECT pg_terminate_backend($1)`, [pid]);
      check((await failed) instanceof Error, `PgStore: a ${what} write whose connection is lost fails`);
      await holder.query('ROLLBACK');
      holder.release();
      await write();
    }
    await one.pool.query('SELECT 1'); // leaves an idle connection to end
    await two.pool.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=current_database() AND state='idle' AND pid<>pg_backend_pid()`);
    await new Promise((r) => setTimeout(r, 200));
    eq((await one.loadComments(shared)).length, 30, 'PgStore: idle connections that are ended do not stop the server, and the next query works');
  }
  await Promise.all([one.close(), two.close()]);
  await runCommentWrites('PgStore', { DATABASE_URL: process.env.TEST_DATABASE_URL });
  await runRecordWrites('PgStore', { DATABASE_URL: process.env.TEST_DATABASE_URL });
  await runSuite(pg, 'PgStore');
} else {
  console.log('- PgStore: skipped (set TEST_DATABASE_URL to run the postgres leg)');
}

console.log('Datastore conformance: ALL PASSED');
