/**
 * The away-review prompt with accounts: GET /agent-activity answers what
 * Claude committed past the caller's mark, POST …/seen records it per user,
 * and an access token can never clear a person's prompt.
 *
 * Runs against the real route table (Fastify inject) on a throwaway JSON
 * datastore — env must be set before any src import, since AUTH_ENABLED and
 * the data/meta roots are read at module load.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-away-'));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
delete process.env.DATABASE_URL;
delete process.env.REDIS_URL;
delete process.env.ALDINE_PROTECTED_PROJECTS;

const { initDb } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;

const app = Fastify();
await registerRoutes(app);

const ada = await auth.register('ada@example.com', 'password123', 'Ada');
const cookie = `aldine_session=${await auth.createSession(ada.id)}`;

const project = await store.createProject('Away Review', { 'main.tex': 'Original line.\n' }, ada.id);
const id = project.id;

/** Commit straight to the branch dir — no collab debounce in a unit test. */
async function commitAs(author, rel, content, message) {
  fs.writeFileSync(path.join(store.branchDir(id, 'main'), rel), content);
  const res = await gitops.commitPaths(id, 'main', [rel], message, author);
  check(res.committed, `commit "${message}" landed`);
  return res.hash;
}

const activity = async (headers = { cookie }, query = 'branch=main') =>
  (await app.inject({ method: 'GET', url: `/api/projects/${id}/agent-activity?${query}`, headers })).json();

const seen = async (body, headers = { cookie }) =>
  app.inject({ method: 'POST', url: `/api/projects/${id}/agent-activity/seen`, headers, payload: body });

// ---- (1) one Claude commit, no mark ----
const h1 = await commitAs('Claude', 'main.tex', 'Claude wrote this.\n', 'Rewrite the opening line');
let a = await activity();
eq(a.commitCount, 1, 'one Claude commit past an empty mark');
eq(a.fileCount, 1, 'one file touched');
eq(a.commits[0].files, ['main.tex'], 'the commit names its file');
eq(a.commits[0].message, 'Rewrite the opening line', 'the commit carries its message');
check(a.since === null, 'no mark yet');
eq(a.people, [], 'without a mark nobody is news');
eq(a.head, await gitops.headCommit(id), 'head is the branch head');
check(a.truncated === false, 'a single commit is not truncated');

// ---- (2) the caller's own commits never prompt ----
await commitAs('Ada', 'notes.tex', 'A human note.\n', 'Add a note');
a = await activity();
eq(a.commitCount, 1, "a human commit does not raise the count");
check(a.head !== h1, 'though the head moved');

// ---- (3) acknowledging clears it ----
const headAfterHuman = a.head;
let res = await seen({ branch: 'main', head: headAfterHuman, kind: 'acknowledged' });
eq(res.statusCode, 200, 'seen accepted');
eq(res.json(), { ok: true, stored: true, acknowledged: true }, 'the mark was stored as an acknowledgement');
a = await activity();
eq(a.commitCount, 0, 'nothing is reported at or before the acknowledged head');
eq(a.since.head, headAfterHuman, 'the answer names the mark it used');

// ---- (4) only what is new since the mark ----
const h2 = await commitAs('Claude', 'main.tex', 'Claude wrote this again.\n', 'Refine the opening line');
a = await activity();
eq(a.commitCount, 1, 'the new Claude commit is reported');
eq(a.commits.map((c) => c.hash), [h2], 'and only that one');
eq(a.people, [], 'nobody else changed anything since');
await commitAs('Cy Coauthor', 'notes.tex', 'Two people typed.\n', 'aldine: autosave\n\nCo-authored-by: Dee Typist <dee@example.com>\nCo-authored-by: Claude Opus 5.6 <noreply@anthropic.com>');
a = await activity();
eq([a.commitCount, a.people], [1, ['Cy Coauthor', 'Dee Typist']], 'the people who worked in the same time are named, those of one autosave too');
// the caller's own commits: by commit email under any name, else by name and the address made from it
await commitAs('Ada', 'notes.tex', 'By Ada.\n', 'aldine: autosave');
await commitAs({ name: 'Ada Before', email: 'ada@example.org' }, 'notes.tex', 'By Ada before her new name.\n', 'aldine: autosave');
await commitAs('Cy Coauthor', 'notes.tex', 'Typed with Ada.\n', 'aldine: autosave\n\nCo-authored-by: Ada Before <ada@example.org>');
await auth.setCommitEmail(ada.id, 'ada@example.org');
eq((await activity()).people, ['Cy Coauthor', 'Dee Typist'], 'her own work is not someone else\'s, also from before a new name');
await commitAs({ name: 'Ada', email: 'other-ada@example.org' }, 'notes.tex', 'By a namesake.\n', 'aldine: autosave');
a = await activity();
eq(a.people, ['Ada', 'Cy Coauthor', 'Dee Typist'], 'another person of her name is named');
// renamed without a commit email: the commit has only the name of that time
await auth.setCommitEmail(ada.id, '');
await commitAs('Ada', 'notes.tex', 'By Ada under her first name.\n', 'aldine: autosave');
await auth.setName(ada.id, 'Ada Jr.');
await commitAs('Ada Jr.', 'notes.tex', 'By Ada, with a full stop.\n', 'aldine: autosave');
await auth.setName(ada.id, 'Augusta');
await commitAs('Cy Coauthor', 'notes.tex', 'Typed with Ada again.\n', 'aldine: autosave\n\nCo-authored-by: Ada <ada@aldine.local>');
await commitAs('Augusta', 'notes.tex', 'By Ada under her new name.\n', 'aldine: autosave');
const others = ['Ada', 'Ada Before', 'Cy Coauthor', 'Dee Typist'];
a = await activity();
eq(a.people.sort(), others, 'of the two people called Ada only the namesake is left');
check(!fs.readFileSync(path.join(tmp, 'meta', 'meta', 'earlier-names', `${ada.id}.json`), 'utf8').includes('Ada'), 'an old name is not kept in words');
// the name in use by someone else after that: renamed on, without access or a guest, so in no list of people
const { earlierNames } = await import('../src/earliernames.ts');
const mine = earlierNames(ada.id);
const inMin = (n) => new Date(Date.now() + n * 60_000).toISOString();
eq([-60, 1, 10].map((n) => mine('Ada Jr', 'ada.jr.@aldine.local', inMin(n))), [true, true, false], 'an old name is hers up to the rename and an autosave still due');
eq(earlierNames(ada.id, ['Ada Jr.'])('Ada Jr', 'ada.jr.@aldine.local', inMin(-60)), false, 'and not once someone else here has it');
fs.writeFileSync(path.join(store.branchDir(id, 'main'), 'notes.tex'), 'By someone else, later.\n');
execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@example.org', 'commit', '-qam', 'aldine: autosave', '--author', 'Ada Jr. <ada.jr.@aldine.local>', '--date', inMin(10)], { cwd: store.branchDir(id, 'main') });
a = await activity();
check(a.people.some((n) => n.startsWith('Ada Jr')), 'someone who works under her old name later is named');

// ---- (5) the mark is per user: someone new starts at their first open ----
const bob = await auth.register('bob@example.com', 'password123', 'Bob');
const bobCookie = `aldine_session=${await auth.createSession(bob.id)}`;
const meta = await store.readMeta(id);
meta.share = { mode: 'link', collaborators: [] };
await store.writeMeta(meta);
const bobsAnswer = await activity({ cookie: bobCookie });
eq([bobsAnswer.commitCount, bobsAnswer.since?.head], [0, a.head], "Bob's first open puts none of Claude's earlier work to him");
eq((await activity()).commitCount, 1, "and Ada's own mark is untouched by his");

// ---- (6) an ignored prompt is raised twice, then counts as seen ----
const headNow = a.head;
res = await seen({ branch: 'main', head: headNow, kind: 'prompted' });
eq(res.json(), { ok: true, stored: true, acknowledged: false }, 'the first sighting only records that it was prompted');
eq((await activity()).commitCount, 1, 'a prompted-but-ignored batch is still reported');
res = await seen({ branch: 'main', head: headNow, kind: 'prompted' });
eq(res.json(), { ok: true, stored: true, acknowledged: true }, 'the second sighting of the same head acknowledges it');
eq((await activity()).commitCount, 0, 'and it is never reported again');

// ---- (7) a long agent batch reports a count and caps the diffs ----
for (let i = 0; i < 25; i++) await commitAs('Claude', 'main.tex', `Claude pass ${i}.\n`, `Agent pass ${i}`);
a = await activity();
eq(a.commits.length, 20, 'at most 20 commits carry a hash');
eq(a.commitCount, 25, 'the count is the whole batch');
check(a.truncated === false, '25 commits are well inside the scan ceiling');
eq(a.commits[0].message, 'Agent pass 24', 'newest first');

// ---- (8) a mark whose commit is not on the branch falls back to the date ----
await store.setProjectVisit({
  userId: ada.id, projectId: id, branch: 'main',
  head: 'f'.repeat(40), at: new Date(Date.now() - 3600_000).toISOString(), promptedHead: null,
});
// the date bound is an hour back, so every Claude commit on the branch returns
eq((await activity()).commitCount, 27, 'a stale mark hides nothing');

// ---- (9) an access token cannot clear the prompt ----
const before = await store.getProjectVisit(ada.id, id, 'main');
const { token } = await auth.createAccessToken(ada.id, 'Agent', null, null);
res = await seen({ branch: 'main', head: a.head, kind: 'acknowledged' }, { authorization: `Bearer ${token}` });
eq(res.statusCode, 403, 'a bearer token is refused');
check(res.json().error.includes('Access tokens cannot use this route — sign in'), 'and told why');
eq(await store.getProjectVisit(ada.id, id, 'main'), before, 'the stored mark is untouched');

// ---- (10) branch names are validated on both routes ----
eq((await app.inject({ method: 'GET', url: `/api/projects/${id}/agent-activity?branch=..`, headers: { cookie } })).statusCode, 400, 'GET rejects a bad branch name');
eq((await seen({ branch: '..', head: a.head, kind: 'prompted' })).statusCode, 400, 'POST rejects a bad branch name');
eq((await seen({ branch: 'main', head: 'nope' })).statusCode, 400, 'POST requires a commit-shaped head');

// ---- (11) a project Claude never touched ----
const quiet = await store.createProject('Quiet', { 'main.tex': 'Nothing agentic here.\n' }, ada.id);
const quietAnswer = (await app.inject({ method: 'GET', url: `/api/projects/${quiet.id}/agent-activity?branch=main`, headers: { cookie } })).json();
eq(quietAnswer.commitCount, 0, 'no Claude commits, no prompt');
check(/^[0-9a-f]{40}$/.test(quietAnswer.head), 'and the head is still reported');

// ---- (12) an owner with no mark at all: the first prompt hides nothing ----
// The defect this pins: a first sighting stamped "now" bounded the next
// answer to commits newer than the prompt, so an ignored prompt never
// returned and the batch counted as seen without anyone looking. (Someone
// else's first open starts at the head instead: see (5).)
const { db } = await import('../src/db/index.ts');
await db().deleteProjectVisits(id);
let fresh = await activity({ cookie });
check(fresh.since === null && fresh.commitCount === 27, 'an owner with no mark sees every Claude commit');
res = await seen({ branch: 'main', head: fresh.head, kind: 'prompted' }, { cookie });
eq(res.json(), { ok: true, stored: true, acknowledged: false }, 'the first sighting is recorded as a prompt');
eq((await store.getProjectVisit(ada.id, id, 'main')).at, '', 'and carries no time');
fresh = await activity({ cookie });
eq(fresh.commitCount, 27, 'the batch is still reported on the next open');
check(fresh.since && fresh.since.head === '', 'against an empty mark');
res = await seen({ branch: 'main', head: fresh.head, kind: 'prompted' }, { cookie });
eq(res.json(), { ok: true, stored: true, acknowledged: true }, 'the second sighting acknowledges');
eq((await activity({ cookie })).commitCount, 0, 'and the batch is seen');

// ---- (13) a mark is only ever keyed on a branch that exists ----
res = await seen({ branch: 'no-such-branch', head: a.head, kind: 'prompted' });
eq(res.statusCode, 404, 'a branch the project does not have is refused');
eq(await store.getProjectVisit(ada.id, id, 'no-such-branch'), null, 'and no row was written');

// ---- (14) a live agent session is reported, so a page that just loaded
// leaves the prompt to the session's own toast instead of raising it ----
check(a.sessionActive === false, 'no session is live before any agent write');
const collab = await import('../src/collab.ts');
collab.markAgentPresence(id, 'main', 'main.tex'); // no doc is loaded: the session is server-side
eq((await activity()).sessionActive, true, 'a running session is reported on the branch');
eq((await activity({ cookie }, 'branch=other')).sessionActive ?? false, false, 'and not on another branch');

// ---- (15) control characters in a subject cannot shift the fields ----
const odd = 'Odd\x1fsubject\x1ewith markers';
const hOdd = await commitAs('Claude', 'main.tex', 'Odd subject.\n', odd);
const logged = (await gitops.log(id, 'main')).find((c) => c.hash === hOdd);
eq(logged.author, 'Claude', 'the author field survives a subject full of separators');
eq(logged.message, odd, 'and the subject is intact');
a = await activity();
check(a.commits[0].hash === hOdd && a.commits[0].message === logged.message && a.commits[0].files.length === 1, 'the activity answer parses it the same way');

// ---- (16) a revert that overlaps a later edit names the commit it stopped on ----
const hSharp = await commitAs('Claude', 'main.tex', 'Claude sharpened this line.\n', 'Sharpen the abstract');
await commitAs('Ada', 'main.tex', 'Ada then rewrote the same line.\n', 'Ada checkpoint right after Claude');
res = await app.inject({ method: 'POST', url: `/api/projects/${id}/revert`, headers: { cookie }, payload: { branch: 'main', hashes: [hSharp] } });
eq(res.statusCode, 409, 'an overlapping revert is refused');
const conflict = res.json().error;
check(conflict.startsWith(`Could not revert "Sharpen the abstract" (${hSharp.slice(0, 7)})`), `the message names the commit: ${conflict}`);
check(/then revert again$/.test(conflict), 'and says what to do next');
eq(fs.readFileSync(path.join(store.branchDir(id, 'main'), 'main.tex'), 'utf8'), 'Ada then rewrote the same line.\n', 'the abort left the branch as it was');
eq((await gitops.log(id, 'main'))[0].message, 'Ada checkpoint right after Claude', 'and nothing was committed');

await app.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('agent-review: ALL PASSED');
