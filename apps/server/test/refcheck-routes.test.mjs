/**
 * Reference check routes with accounts on (Fastify inject): a run needs the
 * project's consent; access tokens, viewers, reviewers, guests and anonymous
 * callers cannot run, consent, mark or suggest; no token writes
 * references.verified by any route, its owner's included.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-refcheck-routes-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_REFERENCE_CHECK = 'off';
delete process.env.DATABASE_URL;
delete process.env.REDIS_URL;

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const store = await import('../src/store.ts');
const run = await import('../src/refcheck-run.ts');
const { GUEST_COOKIE } = await import('../src/guest.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;

const app = Fastify();
await registerRoutes(app);
await app.ready();

let ipN = 0;
const nextIp = () => `10.1.${Math.floor(++ipN / 250)}.${ipN % 250 + 1}`;
const call = (method, url, headers = {}, payload) => app.inject({ method, url, remoteAddress: nextIp(), headers, ...(payload ? { payload } : {}) });
async function person(email, name) {
  const user = await auth.register(email, 'password123', name);
  await db().setEmailPending(user.id, null);
  return { id: user.id, name, email, headers: { cookie: `${auth.COOKIE}=${await auth.createSession(user.id)}` } };
}

const ada = await person('ada@example.com', 'Ada Lovelace');
const vic = await person('vic@example.com', 'Vic Viewer');
const rae = await person('rae@example.com', 'Rae Reviewer');
const P = (await call('POST', '/api/projects', ada.headers, { name: 'Paper' })).json().id;
const base = `/api/projects/${P}/references/check`;
const put = (rel, content, headers = ada.headers) => call('PUT', `/api/projects/${P}/file`, headers, { branch: 'main', path: rel, content });
eq((await put('main.tex', '\\documentclass{article}\\usepackage{biblatex}\\addbibresource{refs.bib}\\begin{document}\\cite{a}\\end{document}\n')).statusCode, 200, 'seed main.tex');
eq((await put('refs.bib', '@article{a, author = {Doe, J.}, title = {A paper}, year = {2020}}\n')).statusCode, 200, 'seed refs.bib');

const meta = await store.readMeta(P);
meta.share = { collaborators: [vic.email, rae.email], roles: { [vic.email]: 'view', [rae.email]: 'review' }, links: [] };
await store.writeMeta(meta);

// ---- consent: lookups on, no consent yet → 409 ----
process.env.ALDINE_REFERENCE_CHECK = 'on';
let res = await call('POST', base, ada.headers, { branch: 'main' });
eq([res.statusCode, res.json().code], [409, 'consent'], 'a run before the project\'s consent is refused');

// ---- nothing to send (the only \cite is in a comment): the local checks run without consent ----
const Q = (await call('POST', '/api/projects', ada.headers, { name: 'Draft' })).json().id;
await call('PUT', `/api/projects/${Q}/file`, ada.headers, { branch: 'main', path: 'main.tex', content: '\\documentclass{article}\\begin{document}\n% \\cite{a}\n\\bibliography{refs}\\end{document}\n' });
await call('PUT', `/api/projects/${Q}/file`, ada.headers, { branch: 'main', path: 'refs.bib', content: '@article{a, author = {Doe, J.}, title = {A paper}, year = {2020}}\n' });
eq((await call('GET', `/api/projects/${Q}/references/check?branch=main`, ada.headers)).json().pending, 0, 'an entry cited only in a comment is not sent');
eq((await call('POST', `/api/projects/${Q}/references/check`, ada.headers, { branch: 'main' })).statusCode, 202, 'with nothing to send a run needs no consent');
await run.idle();
const qv = (await call('GET', `/api/projects/${Q}/references/check?branch=main`, ada.headers)).json();
eq([qv.result?.lookups?.state, qv.project?.consented], ['off', false], 'it made no lookups and recorded no consent');
process.env.ALDINE_REFERENCE_CHECK = 'off';

// ---- access tokens: read the result, never run, consent, mark or suggest ----
const { token } = await auth.createAccessToken(ada.id, 'Agent', null, null);
const bearer = { authorization: `Bearer ${token}` };
eq((await call('GET', `${base}?branch=main`, bearer)).statusCode, 200, 'a token reads the last result');
for (const [url, body] of [[base, { branch: 'main' }], [`${base}/consent`, { consent: true }], [`${base}/verify`, { branch: 'main', key: 'a' }], [`${base}/suggest`, { branch: 'main', key: 'a' }]]) {
  eq((await call('POST', url, bearer, body)).statusCode, 403, `a token is refused at POST ${url.slice(base.length) || '/'}`);
}

// ---- viewers and reviewers read, and are refused every action ----
for (const who of [vic, rae]) {
  eq((await call('GET', `${base}?branch=main`, who.headers)).statusCode, 200, `${who.name} reads the result`);
  for (const [url, body] of [[base, { branch: 'main' }], [`${base}/consent`, { off: true }], [`${base}/verify`, { branch: 'main', key: 'a' }], [`${base}/suggest`, { branch: 'main', key: 'a' }]]) {
    eq((await call('POST', url, who.headers, body)).statusCode, 403, `${who.name} is refused at POST ${url.slice(base.length) || '/'}`);
  }
}

// ---- anonymous: 401; a guest (even on an edit link): 403, reads included ----
eq((await call('POST', base, {}, { branch: 'main' })).statusCode, 401, 'anonymous run → 401');
eq((await call('GET', `${base}?branch=main`)).statusCode, 401, 'anonymous read → 401');
const link = (await call('POST', `/api/projects/${P}/links`, ada.headers, { role: 'edit', guests: true })).json().link;
const joined = await call('POST', '/api/share-links/guest', {}, { project: P, token: link.token, name: 'Gus' });
const guestCookie = [joined.headers['set-cookie']].flat().find((c) => c?.startsWith(`${GUEST_COOKIE}=`)).split(';')[0];
eq((await call('POST', base, { cookie: guestCookie }, { branch: 'main' })).statusCode, 403, 'a guest cannot run a check');
eq((await call('POST', `${base}/verify`, { cookie: guestCookie }, { branch: 'main', key: 'a' })).statusCode, 403, 'nor mark an entry');
eq((await call('GET', `${base}?branch=main`, { cookie: guestCookie })).statusCode, 403, 'nor read the result');

// ---- the owner's session: a local-only run, then a mark committed as her ----
res = await call('POST', base, ada.headers, { branch: 'main' });
eq(res.statusCode, 202, 'with lookups off a run needs no consent');
await run.idle();
res = await call('POST', `${base}/verify`, ada.headers, { branch: 'main', key: 'a' });
eq(res.statusCode, 200, 'the owner marks an entry');
const log = (await call('GET', `/api/projects/${P}/log?branch=main`, ada.headers)).json();
eq([log[0].author, log[0].message], ['Ada Lovelace', 'Mark a as verified by hand'], 'committed as the person');
const { attestedLines } = await import('../src/attestation-read.ts');
const markWitness = async () => {
  const text = (await call('GET', `/api/projects/${P}/file?branch=main&path=references.verified`, ada.headers)).body;
  const n = text.split('\n').findIndex((l) => l.startsWith('a\t')) + 1;
  return n ? (await attestedLines(P, 'main', 'references.verified', text, [n]))(n) : undefined;
};
eq((await markWitness())?.attester?.name, 'Ada Lovelace', 'it is attested, under her account');

// ---- reverting a removal: refused to a token; a person's revert brings the line back, not its attestation ----
{
  const { execFileSync } = await import('node:child_process');
  const gitops = await import('../src/gitops.ts');
  const wt = await gitops.ensureWorktree(P, 'main');
  eq((await call('POST', `/api/projects/${P}/commit`, ada.headers, { branch: 'main', message: 'Seed' })).statusCode, 200, 'the seed files are committed first');
  const before = execFileSync('git', ['show', 'HEAD:references.verified'], { cwd: wt, encoding: 'utf8' });
  eq((await put('references.verified', before.split('\n').filter((l) => !l.startsWith('a\t')).join('\n'))).statusCode, 200, 'the owner removes the line');
  eq((await call('POST', `/api/projects/${P}/commit`, ada.headers, { branch: 'main', message: 'Remove the mark' })).statusCode, 200, 'and commits');
  const removal = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: wt, encoding: 'utf8' }).trim();
  eq((await call('POST', `/api/projects/${P}/revert`, bearer, { branch: 'main', hashes: [removal] })).statusCode, 403, 'a token cannot revert a commit that touched references.verified');
  eq((await call('POST', `/api/projects/${P}/revert`, ada.headers, { branch: 'main', hashes: [removal] })).statusCode, 200, 'the owner can');
  const w = await markWitness();
  check(w?.committed && !w.attester, `the restored line is not attested (got ${JSON.stringify(w)})`);
  res = await call('POST', `${base}/verify`, ada.headers, { branch: 'main', key: 'a' });
  eq(res.statusCode, 200, `the owner marks it again (got ${res.body})`);
}

// ---- no token writes references.verified, by any route, however spelled ----
const marks = (await call('GET', `/api/projects/${P}/file?branch=main&path=references.verified`, ada.headers)).body;
for (const spelling of ['references.verified', './references.verified', 'References.Verified', './/references.verified', './././references.verified', 'references.verified/.']) {
  eq((await put(spelling, `${marks}a\t0000000000000000\tAda Lovelace\t2026-11-29\n`, bearer)).statusCode, 403, `a token cannot PUT ${spelling}`);
}
eq((await call('POST', `/api/projects/${P}/file/rename`, bearer, { branch: 'main', from: 'refs.bib', to: 'references.verified' })).statusCode, 403, 'nor rename a file onto it');
eq((await call('DELETE', `/api/projects/${P}/file?branch=main&path=references.verified`, bearer)).statusCode, 403, 'nor delete it');
eq((await call('POST', `/api/projects/${P}/comments`, bearer, { branch: 'main', file: 'references.verified', anchor: { from: 0, to: 5, quote: marks.slice(0, 5) }, body: 'x', suggestion: 'y' })).statusCode, 403, 'nor suggest a change to it');
const c = (await call('POST', `/api/projects/${P}/comments`, ada.headers, { branch: 'main', file: 'references.verified', anchor: { from: 0, to: 5, quote: marks.slice(0, 5) }, body: 'x', suggestion: 'y' })).json();
eq((await call('POST', `/api/projects/${P}/comments/${c.id}/accept`, bearer, { branch: 'main' })).statusCode, 403, 'nor accept a suggestion on it');
eq((await call('GET', `/api/projects/${P}/file?branch=main&path=references.verified`, ada.headers)).body, marks, 'the file is as the person left it');
eq((await put('notes.txt', 'fine\n', bearer)).statusCode, 200, 'a token still writes other files');

console.log('refcheck routes: ALL PASSED');
process.exit(0);
