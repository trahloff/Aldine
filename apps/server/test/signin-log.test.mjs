/**
 * The sign-in log (deploy/README.md): one line per sign-in, refusal, sign-out
 * and password change, naming the account by its id and nothing a person
 * typed. Through the real routes, with a stand-in for the identity provider.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from './assert.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-signin-log-'));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.RL_LOGIN_BURST = '50';
process.env.RL_REGISTER_BURST = '50';
for (const k of ['DATABASE_URL', 'REDIS_URL', 'SMTP_HOST', 'SES_FROM', 'ALDINE_SSO_ONLY', 'ALDINE_SIGNUP', 'ALDINE_PUBLIC_URL', 'ALDINE_SIGNIN_LOG_ADDRESS', 'ALDINE_ADMIN_EMAILS']) delete process.env[k];

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const { providers } = await import('../src/oauth.ts');
const { loggedAddress, logSignIn, signInLogWarnings } = await import('../src/signinlog.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;

let lines = [];
const real = console.log;
console.log = (...a) => { const s = a.join(' '); if (s.startsWith('[aldine] sign-in ')) lines.push(s.slice('[aldine] sign-in '.length)); else real(...a); };
const taken = () => { const l = lines; lines = []; return l; };

// ---- the address ----
const at = (ip, v) => loggedAddress(ip, v ? { ALDINE_SIGNIN_LOG_ADDRESS: v } : {});
eq(['198.51.100.77', '::ffff:198.51.100.77', '2001:db8:12:34:5:6:7:8', '2001:db8::1', undefined, 'unix'].map((ip) => at(ip)),
  ['198.51.100.0/24', '198.51.100.0/24', '2001:db8:12::/48', '2001:db8:0::/48', null, null], 'the short form names the network only');
eq([at('198.51.100.77', 'full'), at('2001:db8::1%eth0', ' FULL '), at('198.51.100.77', 'none')], ['198.51.100.77', '2001:db8::1', null], 'full and none do what they say');
eq(at('198.51.100.77', 'of'), '198.51.100.0/24', 'a value it does not know is the short form');
eq([signInLogWarnings({}).length, signInLogWarnings({ ALDINE_SIGNIN_LOG_ADDRESS: '' }).length, signInLogWarnings({ ALDINE_SIGNIN_LOG_ADDRESS: 'none' }).length, signInLogWarnings({ ALDINE_SIGNIN_LOG_ADDRESS: 'of' }).length], [0, 0, 0, 1], 'and is warned about at start');

// ---- a flood of tries ----
for (let i = 0; i < 500; i++) logSignIn({ ip: '203.0.113.9' }, { event: 'refused', reason: 'too-many-tries', method: 'password' }, 1000 + i);
logSignIn({ ip: '203.0.113.10' }, { event: 'refused', reason: 'too-many-tries', method: 'password' }, 1000);
logSignIn({ ip: '203.0.113.9' }, { event: 'refused', reason: 'too-many-tries', method: 'password' }, 62_000);
eq(taken().length, 3, 'held-back tries write one line a minute for each address');

// ---- the routes ----
const app = Fastify();
await registerRoutes(app);
const ip = '198.51.100.77';
const post = (url, payload, headers = {}, from = ip) => app.inject({ method: 'POST', url, payload, headers, remoteAddress: from });
const cookiesOf = (r) => [r.headers['set-cookie'] ?? []].flat().map((c) => c.split(';')[0]).filter((c) => !c.endsWith('=')).join('; ');
const SECRET = 'correct-horse-battery', TYPED = 'my-real-password-by-mistake@example.com';

const up = await post('/api/auth/register', { email: 'ada@example.com', password: SECRET, name: 'Ada Lovelace' });
const ada = up.json().user.id;
eq(taken(), [`signed-up account=${ada} method=password from=198.51.100.0/24`], 'a sign-up');
const signedIn = await post('/api/auth/login', { email: 'Ada@example.com', password: SECRET });
eq(taken(), [`signed-in account=${ada} method=password from=198.51.100.0/24`], 'a sign-in');
await post('/api/auth/login', { email: 'ada@example.com', password: 'not-this-one' });
eq(taken(), [`refused reason=wrong-password account=${ada} method=password from=198.51.100.0/24`], 'a wrong password names the account');
await post('/api/auth/login', { email: TYPED, password: 'x'.repeat(12) });
eq(taken(), ['refused reason=unknown-account account=unknown method=password from=198.51.100.0/24'], 'what was typed for an account nobody has is not written down');

await post('/api/auth/logout', {}, { cookie: cookiesOf(signedIn) });
eq(taken(), [`signed-out account=${ada} from=198.51.100.0/24`], 'a sign-out');
await post('/api/auth/logout', {}, { cookie: cookiesOf(signedIn) });
await post('/api/auth/logout', {});
eq(taken(), [], 'signing out without a session is no sign-out');

const again = await post('/api/auth/login', { email: 'ada@example.com', password: SECRET });
taken();
await post('/api/auth/password', { currentPassword: SECRET, newPassword: `${SECRET}-2` }, { cookie: cookiesOf(again) });
eq(taken(), [`password-changed account=${ada} from=198.51.100.0/24`], 'a changed password');
const { token } = await auth.requestReset('ada@example.com');
const reset = await post('/api/auth/reset', { token, newPassword: `${SECRET}-3` });
eq(reset.json(), { ok: true, revokedTokens: 0 }, 'a reset answers as before');
eq(taken(), [`password-reset account=${ada} from=198.51.100.0/24`], 'a password set with a reset link');

await auth.disableAccount(ada, false);
await post('/api/auth/login', { email: 'ada@example.com', password: `${SECRET}-3` });
eq(taken(), [`refused reason=disabled account=${ada} method=password from=198.51.100.0/24`], 'a disabled account');
await db().setDisabled(ada, (await db().getUser(ada)).createdAt);
await post('/api/auth/login', { email: 'ada@example.com', password: `${SECRET}-3` });
eq(taken(), [`refused reason=awaiting-approval account=${ada} method=password from=198.51.100.0/24`], 'one that waits for approval');
await auth.enableAccount(ada);
for (let i = 0; i < 9; i++) await post('/api/auth/login', { email: 'ada@example.com', password: 'guess-guess' }, {}, `203.0.113.${100 + i}`);
const guesses = taken();
eq(guesses.filter((l) => l.startsWith('refused reason=wrong-password')).length, 5, 'five guesses are looked at');
eq(guesses.filter((l) => l.startsWith(`refused reason=too-many-tries account=${ada}`)).length, 4, 'and those held back name the account, once for each address');

// ---- single sign-on ----
let answer;
providers.push({ id: 'campus', label: 'Campus login', configured: () => true, authorizeUrl: (state) => `https://idp.example/auth?state=${state}`, exchange: async () => answer() });
const callback = async (query = {}) => {
  const start = await app.inject({ url: '/api/auth/oauth/campus', remoteAddress: ip });
  const state = new URL(start.headers.location).searchParams.get('state');
  return app.inject({ url: `/api/auth/oauth/campus/callback?${new URLSearchParams({ state, code: 'c0de', ...query })}`, headers: { cookie: cookiesOf(start) }, remoteAddress: ip });
};
answer = () => ({ email: 'bea@example.edu', name: 'Bea', subject: 'campus:bea' });
eq((await callback()).statusCode, 302, 'single sign-on signs in');
const bea = (await db().findUserBySubject('campus:bea')).id;
eq(taken(), [`signed-in account=${bea} method=campus from=198.51.100.0/24`], 'and is logged with the provider');
answer = () => { throw new Error('bea@example.edu is not in a group that may use this'); };
await callback();
eq(taken(), ['refused reason=provider-answer account=unknown method=campus from=198.51.100.0/24'], "an answer that does not hold, without the provider's text");
await callback({ error: 'access_denied' });
eq(taken(), ['refused reason=provider-refused account=unknown method=campus from=198.51.100.0/24'], 'a cancelled sign-in');
await callback({ state: 'another' });
eq(taken(), ['refused reason=state account=unknown method=campus from=198.51.100.0/24'], 'a callback nobody started');
answer = () => ({ email: 'ada@example.com', name: 'Ada', subject: 'campus:ada' });
await callback();
eq(taken(), [`refused reason=account-conflict account=${ada} method=campus from=198.51.100.0/24`], "an address that is a password account's");
await auth.disableAccount(bea, false);
answer = () => ({ email: 'bea@example.edu', name: 'Bea', subject: 'campus:bea' });
await callback();
eq(taken(), [`refused reason=disabled account=${bea} method=campus from=198.51.100.0/24`], 'a disabled single sign-on account');

console.log = real;
await app.close();
console.log('signin-log: ALL PASSED');
process.exit(0);
