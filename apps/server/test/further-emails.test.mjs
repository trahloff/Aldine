/**
 * Further email addresses on one account (#456). An address added in
 * Account settings counts for nothing until the link mailed to it is
 * followed: no sign-in, no share entry, no invitation, no single sign-on
 * match. Once confirmed it belongs to that account alone: sign-up, another
 * account's Add and single sign-on are refused it in sign-up's words, it
 * signs in with the password, gets reset links, and shares and invitations
 * naming it are the account's. Adding one asks who is at the keyboard. A
 * confirmed one can become the primary address; removing one ends what it
 * granted. Single sign-on never links an account through a further address.
 *
 * Real route table (Fastify inject), real SMTP backend against a local
 * listener; env is set before any src import.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';
import { startSmtp, readable, decoded } from './smtp-mock.mjs';

const smtp = await startSmtp();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-further-'));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_PUBLIC_URL = 'https://aldine.test';
process.env.ALDINE_ADMIN_EMAILS = 'root@example.org';
process.env.RL_REGISTER_BURST = '200';
process.env.RL_LOGIN_BURST = '200';
process.env.SMTP_HOST = '127.0.0.1';
process.env.SMTP_PORT = String(smtp.port);
for (const k of ['DATABASE_URL', 'REDIS_URL', 'SES_FROM', 'SMTP_USER', 'SMTP_SECURE', 'ALDINE_SSO_ONLY', 'ALDINE_RESET_ECHO', 'ALDINE_TEST_HOOKS', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_SIGNUP']) delete process.env[k];

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const { adminUsers } = await import('../src/admin.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;
const app = Fastify();
await registerRoutes(app);
await app.ready();

const sessionOf = (res) => [].concat(res.headers['set-cookie'] || []).map((c) => c.split(';')[0]).find((c) => c.startsWith(`${auth.COOKIE}=`));
const call = (method, url, cookie, payload) => app.inject({ method, url, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });
/** The next mail to `to` after the first `from` mails. */
async function mailTo(to, from) {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const found = smtp.mails.slice(from).find((m) => readable(m).includes(`To: ${to}`));
    if (found) return found;
    if (Date.now() > deadline) throw new Error(`no mail to ${to}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}
const linkToken = (mail, param = 'confirm_email') => {
  const m = new RegExp(`https://aldine\\.test/\\?${param}=([A-Za-z0-9_-]+)`).exec(decoded(mail));
  check(m, `the mail carries a ${param} link`);
  return m[1];
};
async function account(email, name) {
  const from = smtp.mails.length;
  const res = await call('POST', '/api/auth/register', null, { email, password: 'password123', name });
  eq(res.statusCode, 200, `register ${email}`);
  const cookie = sessionOf(res);
  const token = linkToken(await mailTo(email, from));
  return { cookie, id: res.json().user.id, token };
}
async function confirmed(email, name) {
  const a = await account(email, name);
  eq((await call('POST', '/api/auth/confirm-email', a.cookie, { token: a.token })).statusCode, 200, `confirm ${email}`);
  return a;
}
/** Add `email` to the account and return the link's secret from the mail. */
async function add(who, email, extra = {}) {
  const from = smtp.mails.length;
  const res = await call('POST', '/api/auth/emails', who.cookie, { email, ...extra });
  eq(res.statusCode, 200, `add ${email}: ${res.body}`);
  eq(res.json().sent, true, 'the link is mailed');
  const mail = await mailTo(email.toLowerCase(), from);
  check(readable(mail).includes('asked to add this address'), 'the mail says an address is being added');
  return linkToken(mail);
}
/** The session made `minutes` older, past the recent sign-in window. */
async function age(cookie, minutes) {
  const sid = cookie.slice(`${auth.COOKIE}=`.length);
  const s = await db().getSession(sid);
  await db().deleteSession(sid);
  await db().createSession(sid, s.userId, s.exp, s.createdAt - minutes * 60_000);
}
const login = (email, password = 'password123') => call('POST', '/api/auth/login', null, { email, password });

const alice = await confirmed('alice@example.com', 'Alice');
const bob = await confirmed('bob@example.com', 'Bob');
const carol = await account('carol@example.com', 'Carol'); // stays pending

eq((await call('GET', '/api/auth/emails', alice.cookie)).json(), { addresses: [{ email: 'alice@example.com', primary: true, confirmed: true }], max: auth.MAX_EXTRA_EMAILS }, 'the list starts with the primary address');
eq((await call('GET', '/api/auth/emails', null)).statusCode, 401, 'the list needs a session');

// ---- adding asks who is at the keyboard ----
await age(alice.cookie, 30);
const asked = await call('POST', '/api/auth/emails', alice.cookie, { email: 'alice@work.example' });
eq([asked.statusCode, asked.json().code], [403, 'reauth-required'], 'an older session must give the password');
eq((await call('POST', '/api/auth/emails', alice.cookie, { email: 'alice@work.example', password: 'wrong-password' })).statusCode, 403, 'a wrong password adds nothing');
eq((await db().getUser(alice.id)).emails, undefined, 'nothing was added');
const workToken = await add(alice, 'Alice@Work.example', { password: 'password123' });

// ---- an unconfirmed further address counts for nothing ----
const listedNow = (await call('GET', '/api/auth/emails', alice.cookie)).json().addresses;
eq(listedNow.map((a) => [a.email, a.primary, a.confirmed]), [['alice@example.com', true, true], ['alice@work.example', false, false]], 'the new address is listed, lowercased and unconfirmed');
eq((await call('GET', '/api/auth/me', alice.cookie)).json().user.emails, undefined, 'the session carries no unconfirmed address');
eq((await login('alice@work.example')).statusCode, 401, 'an unconfirmed address does not sign in');
eq(await auth.requestReset('alice@work.example'), null, 'nor gets a reset link');
const paper = (await call('POST', '/api/projects', bob.cookie, { name: 'Shared paper' })).json();
const shared = await call('POST', `/api/projects/${paper.id}/share`, bob.cookie, { mode: 'private', collaborators: ['alice@work.example'] });
eq(shared.statusCode, 200, 'bob invites the further address');
const invite = shared.json().invitations.find((i) => i.to === 'alice@work.example');
check(invite, 'the invitation is staged');
eq((await call('GET', '/api/invitations', alice.cookie)).json(), [], 'an unconfirmed address shows no invitation');
eq((await call('POST', `/api/invitations/${invite.id}/accept`, alice.cookie)).statusCode, 403, 'nor accepts one');
const direct = (await call('POST', '/api/projects', bob.cookie, { name: 'Direct entry' })).json();
const meta = await db().readMeta(direct.id);
meta.share = { ...(meta.share ?? { links: [] }), collaborators: ['alice@work.example'] };
await db().writeMeta(meta);
eq((await call('GET', `/api/projects/${direct.id}`, alice.cookie)).statusCode, 403, 'nor opens a project whose share entry names it');
const stranger = await auth.findOrCreateOAuth({ subject: 'gh-unconfirmed', email: 'alice@work.example', name: 'Stranger' }, 'github');
check(stranger.id !== alice.id, 'single sign-on with that address never reaches the account: it makes an account of its own');

// ---- the link sent to it confirms it, unless another account took it meanwhile ----
const taken = await call('POST', '/api/auth/confirm-email', alice.cookie, { token: workToken });
eq(taken.statusCode, 400, 'a link for an address another account has by now confirms nothing');
check(/Another account has alice@work\.example/.test(taken.json().error), 'and says why');
await auth.deleteAccount(stranger.id);
eq((await call('POST', '/api/auth/confirm-email', bob.cookie, { token: workToken })).json().address, null, "another account's session confirms nothing with the link");
eq((await db().getUser(alice.id)).emails.map((e) => !!e.pending), [true], 'the address stays unconfirmed after that');
const ok = await call('POST', '/api/auth/confirm-email', alice.cookie, { token: workToken });
eq(ok.statusCode, 200, 'the account that added it confirms it');
eq([ok.json().address, ok.json().user.emails], ['alice@work.example', ['alice@work.example']], 'the answer names the address confirmed');
eq((await call('POST', '/api/auth/confirm-email', alice.cookie, { token: workToken })).json().address, null, 'confirming again is not an error');

// ---- a confirmed further address is the account's ----
eq((await call('GET', '/api/invitations', alice.cookie)).json().map((i) => i.id), [invite.id], 'the pending invitation to it is offered');
const info = (await call('GET', `/api/invitations/${invite.id}`, alice.cookie)).json();
eq([info.relation, info.project?.id], ['match', paper.id], 'the invitation page sees the match');
eq((await call('POST', `/api/invitations/${invite.id}/accept`, alice.cookie)).statusCode, 200, 'and accepts it');
eq((await call('GET', `/api/projects/${paper.id}`, alice.cookie)).statusCode, 200, 'the invited project opens');
eq((await call('GET', `/api/projects/${direct.id}`, alice.cookie)).statusCode, 200, 'so does one whose share entry names the address');
check((await call('GET', '/api/projects', alice.cookie)).json().some((p) => p.id === direct.id), 'and it is listed');
const viaWork = await login('alice@work.example');
eq([viaWork.statusCode, viaWork.json().user?.id], [200, alice.id], 'the password signs in with it');
const resetFrom = smtp.mails.length;
eq((await call('POST', '/api/auth/reset-request', null, { email: 'alice@work.example' })).statusCode, 200, 'a reset can be asked for it');
const resetMail = await mailTo('alice@work.example', resetFrom);
const resetToken = linkToken(resetMail, 'reset_token');
eq((await call('POST', '/api/auth/reset', null, { token: resetToken, newPassword: 'password123' })).statusCode, 200, 'and the link mailed there resets the password');
const again = sessionOf(await login('alice@example.com'));
check(again, 'the primary address signs in as before');
alice.cookie = again;
eq((await call('POST', '/api/projects/' + paper.id + '/invitations', bob.cookie, { to: 'alice@work.example' })).statusCode, 409, 'inviting it again says it has access');

// ---- an address belongs to one account ----
const refusal = 'An account with that email already exists';
eq((await call('POST', '/api/auth/emails', bob.cookie, { email: 'alice@example.com' })).json().error, refusal, "another account's address is refused in sign-up's words");
eq((await call('POST', '/api/auth/emails', bob.cookie, { email: 'alice@work.example' })).json().error, refusal, "so is another account's confirmed further address");
eq((await call('POST', '/api/auth/emails', alice.cookie, { email: 'carol@example.com' })).json().error, refusal, "and another account's unconfirmed address, as sign-up refuses it");
eq((await call('POST', '/api/auth/register', null, { email: 'alice@work.example', password: 'password123' })).json().error, refusal, 'sign-up is refused a confirmed further address');
eq((await call('POST', '/api/auth/emails', alice.cookie, { email: 'alice@work.example' })).json().error, 'That address is on your account already.', 'an address the account has is refused');
eq((await call('POST', '/api/auth/emails', carol.cookie, { email: 'carol@else.example' })).statusCode, 400, 'an account whose own address waits for confirmation adds none');
const bobRace = await add(bob, 'lab@example.com');
const aliceRace = await add(alice, 'lab@example.com');
eq((await call('POST', '/api/auth/confirm-email', alice.cookie, { token: aliceRace })).statusCode, 200, 'two accounts may wait on one address; the first to confirm has it');
eq((await call('POST', '/api/auth/confirm-email', bob.cookie, { token: bobRace })).statusCode, 400, 'the second cannot confirm it');
eq((await auth.findAccountByAddress('lab@example.com'))?.id, alice.id, 'it is the first account’s');
eq((await call('DELETE', `/api/auth/emails/${encodeURIComponent('lab@example.com')}`, bob.cookie)).statusCode, 200, 'the loser removes it');

// ---- resend, limits ----
const homeToken = await add(alice, 'alice@home.example');
const resendFrom = smtp.mails.length;
eq((await call('POST', '/api/auth/emails/resend', alice.cookie, { email: 'alice@home.example' })).json(), { ok: true, sent: true }, 'a new link can be sent');
const newHome = linkToken(await mailTo('alice@home.example', resendFrom));
check(newHome !== homeToken, 'a different one');
eq((await call('POST', '/api/auth/confirm-email', alice.cookie, { token: homeToken })).statusCode, 400, 'the replaced link no longer works');
eq((await call('POST', '/api/auth/emails/resend', alice.cookie, { email: 'alice@work.example' })).json(), { ok: true, confirmed: true }, 'a confirmed address gets no new link');
eq((await call('POST', '/api/auth/emails/resend', alice.cookie, { email: 'nobody@example.com' })).statusCode, 400, 'an address not on the account gets none');

// ---- single sign-on never links through a further address ----
let ssoError = '';
try { await auth.findOrCreateOAuth({ subject: 'gh-alice', email: 'alice@work.example', name: 'Alice' }, 'github'); } catch (err) { ssoError = err.message; }
check(/An account with this email already exists — sign in with your password instead/.test(ssoError), `a provider reporting a confirmed further address is refused (${ssoError})`);
eq(await db().findUserBySubject('gh-alice'), null, 'and neither links nor creates an account');
await db().createUser({ id: 'orc-1', email: null, name: 'Orc', salt: 's', hash: '', createdAt: new Date().toISOString(), provider: 'orcid', subject: 'orcid:0000-0002-1825-0097' });
await auth.findOrCreateOAuth({ subject: 'orcid:0000-0002-1825-0097', email: 'alice@work.example', name: 'Orc' }, 'orcid');
eq((await db().getUser('orc-1')).email, null, 'an account without an address does not take a further address of another');

// ---- making a confirmed address primary ----
eq((await call('POST', '/api/auth/emails/primary', alice.cookie, { email: 'alice@home.example' })).statusCode, 400, 'an unconfirmed address cannot be primary');
const primary = await call('POST', '/api/auth/emails/primary', alice.cookie, { email: 'alice@work.example' });
eq(primary.statusCode, 200, 'a confirmed one can');
eq(primary.json().user.email, 'alice@work.example', 'it is the account address now');
eq(primary.json().addresses.map((a) => [a.email, a.primary, a.confirmed]), [['alice@work.example', true, true], ['lab@example.com', false, true], ['alice@home.example', false, false], ['alice@example.com', false, true]], 'the old one stays, confirmed');
eq((await login('alice@example.com')).statusCode, 200, 'the old address still signs in');
eq((await call('DELETE', `/api/auth/emails/${encodeURIComponent('alice@work.example')}`, alice.cookie)).statusCode, 400, 'the primary address cannot be removed');
const gina = await auth.register('gina@example.com', '', 'Gina', 'github', 'github:42');
const ginaCookie = `${auth.COOKIE}=${await auth.createSession(gina.id)}`;
const ginaToken = await add({ cookie: ginaCookie }, 'gina@lab.example');
eq((await call('POST', '/api/auth/confirm-email', ginaCookie, { token: ginaToken })).statusCode, 200, 'a single sign-on account adds and confirms further addresses');
eq((await call('POST', '/api/auth/emails/primary', ginaCookie, { email: 'gina@lab.example' })).statusCode, 400, 'but keeps the primary address its provider gave');

// ---- the admin page lists further addresses ----
const row = (await adminUsers()).find((u) => u.id === alice.id);
eq(row.emails, [{ email: 'lab@example.com', confirmed: true }, { email: 'alice@home.example', confirmed: false }, { email: 'alice@example.com', confirmed: true }], 'the admin row carries further addresses and their state');

// ---- removing an address ends what it granted ----
const old = await db().readMeta(direct.id);
old.share.collaborators = ['alice@example.com'];
await db().writeMeta(old);
eq((await call('GET', `/api/projects/${direct.id}`, alice.cookie)).statusCode, 200, 'a share entry naming the old address still lets in');
const removed = await call('DELETE', `/api/auth/emails/${encodeURIComponent('alice@example.com')}`, alice.cookie);
eq(removed.statusCode, 200, 'it can be removed');
eq(removed.json().user.emails, ['lab@example.com'], 'the account no longer carries it');
eq((await call('GET', `/api/projects/${direct.id}`, alice.cookie)).statusCode, 403, 'and the share entry naming it no longer lets in');
eq((await login('alice@example.com')).statusCode, 401, 'nor does it sign in');
eq((await call('POST', '/api/auth/emails', bob.cookie, { email: 'alice@example.com' })).statusCode, 200, 'another account may add it now');

// ---- reset links end with the address they may have gone to ----
const resetFor = async (email) => (await auth.requestReset(email))?.token;
const beforePrimary = await resetFor('lab@example.com');
check(beforePrimary, 'a further address gets a reset link');
eq((await call('POST', '/api/auth/emails/primary', alice.cookie, { email: 'lab@example.com' })).statusCode, 200, 'another address becomes primary');
eq((await call('POST', '/api/auth/reset', null, { token: beforePrimary, newPassword: 'password999' })).statusCode, 400, 'a reset link from before the change no longer works');
const beforeRemoval = await resetFor('alice@work.example');
eq((await call('DELETE', `/api/auth/emails/${encodeURIComponent('alice@work.example')}`, alice.cookie)).statusCode, 200, 'a confirmed further address is removed');
eq((await call('POST', '/api/auth/reset', null, { token: beforeRemoval, newPassword: 'password999' })).statusCode, 400, 'the reset link mailed to it no longer works');
eq((await login('lab@example.com')).statusCode, 200, 'the password is unchanged');

// ---- the failed sign-in budget is the account's, whichever address is typed ----
const dave = await confirmed('dave@example.com', 'Dave');
const daveWork = await add(dave, 'dave@work.example');
eq((await call('POST', '/api/auth/confirm-email', dave.cookie, { token: daveWork })).statusCode, 200, 'dave confirms a further address');
for (let i = 0; i < 5; i++) {
  eq((await login(i % 2 ? 'dave@work.example' : 'DAVE@example.com', 'wrong-password')).statusCode, 401, `failed sign-in ${i + 1}, alternating addresses`);
}
eq((await login('dave@work.example', 'wrong-password')).statusCode, 429, 'the sixth waits, though neither address had six');
eq((await login('dave@example.com')).statusCode, 429, 'the primary address waits too');
for (let i = 0; i < 5; i++) eq((await login('nobody@nowhere.example', 'wrong-password')).statusCode, 401, `unknown address, failure ${i + 1}`);
eq((await login('nobody@nowhere.example', 'wrong-password')).statusCode, 429, 'an unknown address waits after as many failures as an account');

// ---- a sign-up nobody confirmed holds an address until it is reclaimed ----
const erin = await confirmed('erin@example.com', 'Erin');
const erinLab = await add(erin, 'erin@lab.example');
const squatter = await account('erin@lab.example', 'Squatter');
const blocked = await call('POST', '/api/auth/confirm-email', erin.cookie, { token: erinLab });
eq(blocked.statusCode, 400, 'the link confirms nothing while a sign-up holds the address');
check(/never confirmed it\. If the address is yours, use “Forgot password” on the sign-in page with erin@lab\.example/.test(blocked.json().error), `and says how to reclaim it (${blocked.json().error})`);
const reclaimFrom = smtp.mails.length;
eq((await call('POST', '/api/auth/reset-request', null, { email: 'erin@lab.example' })).statusCode, 200, 'a reset to the address is asked for');
const reclaim = linkToken(await mailTo('erin@lab.example', reclaimFrom), 'reset_token');
const reclaimed = await call('POST', '/api/auth/reset', null, { token: reclaim, newPassword: 'password123' });
eq(reclaimed.statusCode, 200, 'the reset link works');
eq((await db().getUser(squatter.id)).emailPending, undefined, 'following it proved the address and opened the sign-up');
const squatterSession = sessionOf(await login('erin@lab.example'));
check(squatterSession, 'and signs in to it');
eq((await call('POST', '/api/account/delete', squatterSession, { confirm: 'erin@lab.example' })).statusCode, 200, 'that account is deleted from its settings');
const againFrom = smtp.mails.length;
eq((await call('POST', '/api/auth/emails/resend', erin.cookie, { email: 'erin@lab.example' })).json().sent, true, 'a new link is sent');
const erinAgain = linkToken(await mailTo('erin@lab.example', againFrom));
eq((await call('POST', '/api/auth/confirm-email', erin.cookie, { token: erinAgain })).json().address, 'erin@lab.example', 'and confirms the address for Erin');
const ginaHub = await add({ cookie: ginaCookie }, 'gh@lab.example');
const gh = await auth.register('gh@lab.example', '', 'Hub', 'github', 'github:77');
await db().updateUser({ ...(await db().getUser(gh.id)), emailPending: { hash: 'x', expiresAt: new Date(Date.now() + 60_000).toISOString() } });
const ssoTaken = await call('POST', '/api/auth/confirm-email', ginaCookie, { token: ginaHub });
check(/Another account has gh@lab\.example/.test(ssoTaken.json().error), 'an address held by an account without a password gets no reset advice');

await app.close();
smtp.close();
console.log('further-emails: all assertions passed');
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
