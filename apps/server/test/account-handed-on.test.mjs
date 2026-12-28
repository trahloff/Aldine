/**
 * Deleting an account does not take shared work with it: each project goes
 * on with the first person on its share list who can edit, else with whoever
 * came in first through a link that gives edit rights. The person sees that
 * before confirming, and a deletion whose outcome changed meanwhile is
 * refused. Projects nobody else can edit, and trashed ones, are deleted. No
 * invitation keeps the address of an account that is gone.
 *
 * Accounts on, a throwaway datastore, the real routes through Fastify inject.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-handed-on-')));
process.env.AUTH_ENABLED = '1';
process.env.ALDINE_ADMIN_EMAILS = 'root@example.org';
process.env.RL_REGISTER_BURST = '200';
process.env.RL_LOGIN_BURST = '200';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['DATABASE_URL', 'REDIS_URL', 'SMTP_HOST', 'SES_FROM', 'ALDINE_PUBLIC_URL', 'ALDINE_SSO_ONLY', 'ALDINE_SIGNUP', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_BASE_PATH']) delete process.env[k];

const { initDb, closeDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const store = await import('../src/store.ts');
const { removeAccount, successorOf, sweepAnsweredInvitations } = await import('../src/account.ts');
const remotes = await import('../src/remotes.ts');
const { handedOnMail } = await import('../src/email.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;

const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();

const cookieOf = (res) => [].concat(res.headers['set-cookie'] || []).map((c) => c.split(';')[0]).find((c) => c.startsWith(`${auth.COOKIE}=`));
const call = (method, url, who, payload) => app.inject({ method, url, headers: who ? { cookie: who.cookie } : {}, ...(payload !== undefined ? { payload } : {}) });
const ok = async (...a) => { const r = await call(...a); eq(r.statusCode, 200, `${a[0]} ${a[1]} (${r.body.slice(0, 200)})`); return r.json(); };
async function signUp(name) {
  const email = `${name.toLowerCase()}@example.org`;
  const res = await call('POST', '/api/auth/register', null, { email, password: 'password123', name });
  await db().setEmailPending(res.json().user.id, null);
  return { cookie: cookieOf(res), id: res.json().user.id, email, name };
}
const project = async (who, name) => (await ok('POST', '/api/projects', who, { name })).id;
const share = (id, collaborators, roles = {}) => store.updateMeta(id, (m) => ({ ...m, share: { ...m.share, collaborators, roles, links: m.share?.links ?? [] } }));
const preview = (who) => ok('GET', '/api/account/deletion', who);
const goes = (p) => Object.fromEntries(p.projects.map((x) => [x.name, x.goesTo?.name ?? null]));
const remove = (who, body = {}) => call('POST', '/api/account/delete', who, { confirm: who.email, ...body });

try {
  const [root, ada, ben, cat, dan, eve] = [await signUp('Root'), await signUp('Ada'), await signUp('Ben'), await signUp('Cat'), await signUp('Dan'), await signUp('Eve')];
  const orcid = '0000-0002-1825-0097';
  const oli = await auth.register(null, '', 'Oli', 'orcid', `orcid:${orcid}`);

  // ---- who it goes on with ----
  const byName = await project(ada, 'By name');
  await share(byName, ['ben@example.org', 'cat@example.org', 'dan@example.org'], { 'ben@example.org': 'review' });
  const byIid = await project(ada, 'By iD');
  await share(byIid, ['stranger@example.org', orcid]);
  const readers = await project(ada, 'Readers only');
  await share(readers, ['ben@example.org', 'cat@example.org'], { 'ben@example.org': 'review', 'cat@example.org': 'view' });
  const alone = await project(ada, 'Alone');
  const binned = await project(ada, 'Binned');
  await share(binned, ['ben@example.org']);
  await ok('DELETE', `/api/projects/${binned}`, ada);
  const byLink = await project(ada, 'By link');
  const link = async (role) => (await ok('POST', `/api/projects/${byLink}/links`, ada, { role })).link;
  const [viewLink, editLink, oldLink] = [await link('view'), await link('edit'), await link('edit')];
  const join = (who, l) => ok('POST', '/api/share-links/join', who, { project: byLink, token: l.token });
  await join(cat, oldLink); await join(ben, viewLink); await join(eve, editLink); await join(dan, editLink);
  eq((await successorOf(await store.readMeta(byLink))).name, 'Cat', 'through links, whoever came in first');
  await store.updateMeta(byLink, (m) => ({ ...m, share: { ...m.share, links: m.share.links.map((l) => (l.id === oldLink.id ? { ...l, revokedAt: new Date().toISOString() } : l)) } }));

  let p = await preview(ada);
  eq(goes(p), { 'By name': 'Cat', 'By iD': 'Oli', 'Readers only': null, Alone: null, Binned: null, 'By link': 'Eve' }, 'the summary names each new owner: the first who can edit, by address, by iD or by a link that still works');
  eq((await preview(ben)).projects, [], 'nobody else is told anything');

  // somebody disabled, or with an address nobody confirmed, takes nothing over
  await auth.disableAccount(cat.id, false);
  eq(goes(await preview(ada))['By name'], 'Dan', 'a disabled account is passed over');
  await db().setEmailPending(dan.id, { hash: 'x', expiresAt: new Date(Date.now() + 1e9).toISOString() });
  eq(goes(await preview(ada))['By name'], null, 'and so is an address nobody confirmed');
  await db().setEmailPending(dan.id, null);

  // ---- the outcome shown is the outcome ----
  const stale = await remove(ada, { plan: p.plan });
  eq([stale.statusCode, stale.json().code], [409, 'plan-changed'], 'a deletion for another outcome is refused');
  check(await db().getUser(ada.id), 'and nothing happened');

  // ---- invitations ----
  const bens = await project(ben, "Ben's");
  const invited = async (who, to, id) => (await ok('POST', `/api/projects/${id}/invitations`, who, { to })).invitations.find((i) => i.to === to);
  const accepted = await invited(ben, 'ada@example.org', bens);
  await ok('POST', `/api/invitations/${accepted.id}/accept`, ada, {});
  const bens2 = await project(ben, "Ben's other");
  const declined = await invited(ben, 'ada@example.org', bens2);
  await ok('POST', `/api/invitations/${declined.id}/decline`, ada, {});
  const open = await invited(ada, 'someone@example.org', byName);

  // ---- the deletion ----
  await ok('PUT', `/api/projects/${byName}/file`, ada, { path: 'main.tex', content: 'By Ada\n' });
  await store.updateMeta(byName, (m) => ({ ...m, zotero: { apiKey: 'k', userId: 1, libraryPrefix: 'users/1', bibFile: 'z.bib' } }));
  await remotes.setProjectConnection(byName, 'github', { token: 'adas-token', login: 'ada' });
  p = await preview(ada);
  const gone = await remove(ada, { plan: p.plan });
  eq([gone.statusCode, gone.json()], [200, { ok: true, deleted: 3, transferred: 3, sharesRemoved: 1 }], 'three projects go on, three are deleted');
  eq(await db().getUser(ada.id), null, 'the account is gone');
  for (const id of [readers, alone, binned]) eq(await db().readMeta(id), null, 'what nobody else could edit, and the trash, are deleted');
  const now = await store.readMeta(byName);
  eq([now.ownerId, now.share.collaborators, now.share.roles, now.zotero, now.deletedAt], [dan.id, ['ben@example.org', 'cat@example.org'], { 'ben@example.org': 'review' }, undefined, undefined], 'the new owner has it whole, the others keep their place and role, the old Zotero key is off');
  eq(await remotes.getProjectConnection(byName, 'github'), null, 'and so is the git token she had stored on the project');
  eq((await call('GET', `/api/projects/${byName}/file?branch=main&path=main.tex`, dan)).body, 'By Ada\n', 'with its text');
  eq((await ok('GET', '/api/projects', dan)).find((x) => x.id === byName).access, 'owner', 'and it is theirs on Home');
  eq((await call('GET', `/api/projects/${byName}`, ben)).statusCode, 200, 'a reviewer still opens it');
  eq((await store.readMeta(byIid)).ownerId, oli.id, 'the one by iD');
  eq((await store.readMeta(byLink)).ownerId, eve.id, 'the one by link');
  eq((await db().getInvitation(open.id)).status, 'withdrawn', 'what Ada had offered others is withdrawn');
  eq([await db().getInvitation(accepted.id), await db().getInvitation(declined.id)], [null, null], 'answered invitations to her are gone');
  check(!JSON.stringify([await db().listProjectInvitations(bens), await store.listProjects()]).includes('ada@example.org'), 'her address is nowhere in projects and invitations');

  // ---- the new owner leaves too ----
  eq(goes(await preview(dan)), { 'By name': null }, 'with a disabled co-author and a reviewer left, nobody takes it over');
  await auth.enableAccount(cat.id);
  const last = await remove(dan, {});
  eq(last.json().transferred, 1, 'a client that sends no plan gets the same rule');
  eq((await store.readMeta(byName)).ownerId, cat.id, 'enabled again, Cat is next');

  // ---- a co-author who leaves in the same moment is passed over ----
  const race = await project(eve, 'Race');
  await share(race, ['cat@example.org', 'ben@example.org']);
  const real = db().updateMeta.bind(db());
  let once = true;
  db().updateMeta = async (id, fn) => { const r = await real(id, fn); if (id === race && once) { once = false; await db().setDisabled(cat.id, new Date().toISOString()); } return r; };
  await removeAccount(await db().getUser(eve.id), 'delete', true);
  db().updateMeta = real;
  eq((await store.readMeta(race)).ownerId, ben.id, 'it ends with someone who is still there');

  // ---- two people leave at the same moment: the removals settle each project once ----
  for (const [stays, title] of [[['Gil'], 'the last co-author who stays keeps it'], [['Hal', 'Ida'], 'the first who stays keeps it, and nobody takes it from them']]) {
    const [amy, bob] = [await signUp(`Amy${stays[0]}`), await signUp(`Bob${stays[0]}`)];
    const left = [];
    for (const n of stays) left.push(await signUp(n));
    const joint = await project(amy, 'Joint');
    await share(joint, [bob, ...left].map((u) => u.email));
    const leaves = async (u) => removeAccount(await db().getUser(u.id), 'delete', true);
    // Bob leaves right after Amy's removal has made him the owner.
    db().updateMeta = async (id, fn) => { const r = await real(id, fn); if (id === joint) { db().updateMeta = real; await leaves(bob); } return r; };
    await leaves(amy);
    db().updateMeta = real;
    const m = await db().readMeta(joint);
    eq([m?.ownerId, m?.share.collaborators, m?.deletedAt], [left[0].id, left.slice(1).map((u) => u.email), undefined], title);
    eq([await db().getUser(amy.id), await db().getUser(bob.id)], [null, null], 'both accounts are gone');
  }

  // ---- someone who can edit joins while the removal is at another project ----
  const [jan, kim] = [await signUp('Jan'), await signUp('Kim')];
  const joined = await project(jan, 'Joined late');
  const late = await invited(jan, 'kim@example.org', joined);
  await project(jan, 'Worked on first');
  const purge = db().deleteMeta.bind(db());
  db().deleteMeta = async (id) => { db().deleteMeta = purge; await ok('POST', `/api/invitations/${late.id}/accept`, kim, {}); return purge(id); };
  await removeAccount(await db().getUser(jan.id), 'delete', true);
  db().deleteMeta = purge;
  eq((await db().readMeta(joined))?.ownerId, kim.id, 'an invitation accepted meanwhile counts');

  // ---- an error in the middle: an administrator repeats it, and nothing Lea offered stays open ----
  const [lea, max] = [await signUp('Lea'), await signUp('Max')];
  const halfway = await project(lea, 'Halfway');
  const offered = await invited(lea, 'stranger@example.org', halfway);
  await share(halfway, [max.email]);
  const settle = db().settleInvitation.bind(db());
  db().settleInvitation = async () => { throw new Error('disk full'); };
  const failed = await removeAccount(await db().getUser(lea.id), 'delete', true).then(() => null, (err) => err.message);
  db().settleInvitation = settle;
  eq(failed, 'disk full', 'the error is reported');
  check(await db().getUser(lea.id), 'and the account is there to repeat it on');
  await removeAccount(await db().getUser(lea.id), 'trash', true);
  eq([(await db().readMeta(halfway)).ownerId, (await db().getInvitation(offered.id)).status], [max.id, 'withdrawn'], 'repeated, it is whole');

  // ---- shared before 1.17 by its plain address: who edits it that way is recorded nowhere ----
  const [ned, pam, visitor] = [await signUp('Ned'), await signUp('Pam'), await signUp('Visitor')];
  const byAddress = async (name, extra = {}) => {
    const id = await project(ned, name);
    await store.updateMeta(id, (m) => ({ ...m, share: { collaborators: [], mode: 'link', linkRole: 'edit', ...extra } }));
    return id;
  };
  const openStill = await byAddress('Open');
  await byAddress('Readers', { linkRole: 'view' });
  await byAddress('Pam has it', { collaborators: [pam.email] });
  const shut = await byAddress('Turned off');
  await ok('POST', `/api/projects/${shut}/share`, ned, { mode: 'private' });
  await ok('DELETE', `/api/projects/${await byAddress('Thrown away')}`, ned);
  await ok('PUT', `/api/projects/${openStill}/file`, visitor, { path: 'main.tex', content: 'By a visitor\n' });
  const told = (await preview(ned)).projects;
  eq(told.filter((x) => x.byAddress).map((x) => [x.name, x.goesTo, x.others]), [['Open', null, 0]], 'the summary marks what people who have the address can edit and nobody takes over');
  eq(told.find((x) => x.name === 'Pam has it').goesTo.name, 'Pam', 'and guesses no owner');
  root.cookie = cookieOf(await call('POST', '/api/auth/login', null, { email: root.email, password: 'password123' }));
  eq((await ok('GET', '/api/admin/users', root)).find((u) => u.id === ned.id).projectsByAddress, 1, 'an administrator sees how many, without their names');

  // ---- the administrator's choice ----
  const fay = await signUp('Fay');
  const [shared, own] = [await project(fay, 'Shared'), await project(fay, 'Own')];
  await share(shared, ['ben@example.org']);
  root.cookie = cookieOf(await call('POST', '/api/auth/login', null, { email: root.email, password: 'password123' }));
  const byRoot = await ok('POST', `/api/admin/users/${fay.id}/delete`, root, { projects: 'coauthors', confirm: fay.email });
  eq([byRoot.transferred, byRoot.trashed], [1, 1], 'an administrator can choose the same rule');
  eq([(await store.readMeta(shared)).ownerId, !!(await store.readMeta(own)).deletedAt], [ben.id, true], 'the rest goes to the trash, not away at once');

  // ---- addresses left by releases before this one ----
  const row = (id, to, status, expiresIn = 1e9) => db().setInvitation({ id: id.repeat(32), projectId: bens, to, invitedBy: ben.id, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + expiresIn).toISOString(), status, respondedAt: null, emailedAt: null });
  await row('1', 'left@example.org', 'accepted'); await row('2', 'left@example.org', 'declined'); await row('3', 'never@example.org', 'withdrawn', -1);
  await row('4', 'never@example.org', 'withdrawn'); await row('5', 'never@example.org', 'pending', -1); await row('6', 'cat@example.org', 'accepted'); await row('7', orcid, 'accepted');
  eq(await sweepAnsweredInvitations(), 3, 'answered invitations to addresses without an account go');
  eq((await db().listProjectInvitations(bens)).map((i) => i.id[0]).sort(), ['4', '5', '6', '7'], 'open ones, a fresh withdrawal and those of accounts stay');
  eq(await sweepAnsweredInvitations(), 0, 'a second run finds nothing');

  // ---- the mail ----
  const m = handedOnMail('ben@example.org', 'Ada\nBcc: x', ['A <b>', 'Two'], 'https://aldine.test/');
  check(!/\n/.test(m.subject) && m.text.includes('The account of Ada Bcc: x on Aldine was deleted.') && /<li>A &[^<]+b&[^<]+<\/li>/.test(m.html) && !m.html.includes('A <b>'), 'names are one line and escaped, and it does not say who deleted the account: it can be an administrator');
  eq(handedOnMail('b@example.org', 'Ada', ['A\r\nX'], 'x').subject, '“A X” is your project now', 'also in the subject');

  console.log('✓ account handed on: rule, summary, plan, deletion, race, administrator, invitations, mail');
} finally {
  await app.close();
  await closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
