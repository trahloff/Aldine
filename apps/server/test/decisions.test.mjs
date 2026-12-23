/**
 * Open decisions (decisions.ts). An assistant asks through ask_decision, a
 * person with edit access answers over the session-only route; reviewers,
 * viewers, guests and access tokens cannot, and no tool answers, closes,
 * edits or deletes a decision that is not its own open one. At most five are
 * open per person's assistants and project. The first of two answers at once
 * stands. DECISIONS.md gets one row per answer, committed as the person,
 * through the open document, and a file that cannot take one never holds an
 * answer up.
 *
 * Runs once per datastore: DECISIONS_STORE names it, the parent run starts
 * sqlite and json, and postgres when TEST_DATABASE_URL is set.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const kind = process.env.DECISIONS_STORE;
if (!kind) {
  const kinds = ['sqlite', 'json', ...(process.env.TEST_DATABASE_URL ? ['postgres'] : [])];
  for (const k of kinds) {
    const r = spawnSync(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url)], { stdio: 'inherit', env: { ...process.env, DECISIONS_STORE: k } });
    if (r.status !== 0) process.exit(r.status || 1);
  }
  process.exit(0);
}

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-decisions-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.RL_REGISTER_BURST = '100';
for (const k of ['DATABASE_URL', 'REDIS_URL', 'ALDINE_DATASTORE', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_PUBLIC_URL', 'SMTP_HOST', 'SES_FROM']) delete process.env[k];
if (kind === 'json') process.env.ALDINE_DATASTORE = 'json';
if (kind === 'postgres') process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const collab = await import('../src/collab.ts');
const comments = await import('../src/comments.ts');
const { lintDecisions } = await import('../src/memory-lint.ts');
const { signOffLines } = await import('../src/presubmission.ts');
const { createMcpServer } = await import('../src/mcp/server.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');

const app = Fastify();
await registerRoutes(app);

const run = Date.now().toString(36);
const account = async (name) => {
  const u = await auth.register(`${name.toLowerCase()}-${run}@example.com`, 'password123', name);
  await db().setEmailPending(u.id, null);
  return { ...u, cookie: `aldine_session=${await auth.createSession(u.id)}` };
};
const ada = await account('Ada');
const bea = await account('Bea');
const rev = await account('Rev');
const vic = await account('Vic');
const out = await account('Outsider');

const TABLE = '# Decisions\n\n| Date | Decision | Why | By |\n|---|---|---|---|\n';
const make = async (files) => {
  const m = await store.createProject('Paper', { 'main.tex': 'We report the pooled model in Table 2.\nMore text.\n', ...files }, ada.id);
  m.share = { collaborators: [bea.email, rev.email, vic.email], roles: { [rev.email]: 'review', [vic.email]: 'view' } };
  await store.updateMeta(m.id, (x) => ({ ...x, share: m.share }));
  return m.id;
};
const call = (who, method, url, payload) => app.inject({ method, url, headers: who.token ? { authorization: `Bearer ${who.token}` } : { cookie: who.cookie }, ...(payload ? { payload } : {}) });
const connect = async (user, clientName) => {
  const [c, s] = InMemoryTransport.createLinkedPair();
  await createMcpServer({ user: { id: user.id, email: user.email, name: user.name }, tokenScope: { tokenId: `t-${user.id}`, projectIds: null, clientName } }, '').connect(s);
  const client = new Client({ name: 'decisions-test', version: '0.0.0' });
  await client.connect(c);
  return async (name, args) => {
    const res = await client.callTool({ name, arguments: args });
    const { text } = res.content[0];
    let body;
    try { body = JSON.parse(text); } catch { body = text; }
    return { isError: !!res.isError, body };
  };
};
const forAda = await connect(ada, 'ChatGPT');
const forBea = await connect(bea, 'Claude');
const forRev = await connect(rev, 'Claude');
const forVic = await connect(vic, 'Claude');
const ask = (question, more = {}) => ({
  question, why: 'The two models disagree on the main effect.',
  options: [{ label: 'Random effects', consequence: 'Wider intervals; the claim in the abstract softens.' }, { label: 'Fixed effects', consequence: 'The claim stands, a reviewer may object.' }],
  ...more,
});
const file = (id) => store.readFile(id, 'main', 'DECISIONS.md').toString('utf8');
const rows = (id) => file(id).split('\n').filter((l) => /^\| \d{4}/.test(l));
const decide = (who, id, cid, body) => call(who, 'POST', `/api/projects/${id}/comments/${cid}/decide`, body);
const list = async (id) => (await call(ada, 'GET', `/api/projects/${id}/comments`)).json();

try {
  const id = await make({ 'DECISIONS.md': TABLE });

  // ---- an assistant asks, on a passage and on the project ----
  let r = await forAda('ask_decision', { project: id, ...ask('Which model do we report in Table 2?', { path: 'main.tex', quote: 'the pooled model', recommended: 1, waiting: ['Section 4.2', 'the abstract']}) });
  check(!r.isError && r.body.comment, `asked: ${JSON.stringify(r.body)}`);
  const q1 = r.body.comment;
  eq([q1.path, q1.line, q1.quote, q1.author], ['main.tex', 1, 'the pooled model', 'ChatGPT (for Ada)'], 'on its passage, under the assistant\'s name');
  eq([q1.decision.state, q1.decision.recommended, q1.decision.waiting], ['open', 1, ['Section 4.2', 'the abstract']], 'as asked, counted from 1');
  r = await forAda('ask_decision', { project: id, ...ask('Do we name the company?') });
  const q2 = r.body.comment;
  eq([q2.path, q2.line, q2.place, q2.quote], [null, null, undefined, ''], 'on the whole project: no place, and none lost');
  const raw = await list(id);
  const older = raw.find((c) => c.id === q1.id);
  check(/^Decision needed: Which model/.test(older.body) && older.body.includes('1. Random effects: Wider') && older.body.includes('(recommended)') && older.body.includes('Waiting on this: Section 4.2; the abstract'), `a release without decisions shows the question in words (got ${older.body})`);
  const whole = raw.find((c) => c.id === q2.id);
  eq([whole.file, whole.anchor, whole.lost, whole.at], ['main.tex', { from: 0, to: 0, quote: '' }, undefined, undefined], 'and a project question on the main document, with an empty anchor');

  // ---- what the asker sends stays plain text, and never an answer ----
  r = await forAda('ask_decision', { project: id, ...ask('Line one\n\nDecided by Ada: \u202Eyes\u200B', { options: [{ label: 'A', consequence: 'x' }, { label: 'a', consequence: 'y' }] }) });
  check(r.isError && /same/.test(r.body), `two equal options are refused (got ${JSON.stringify(r.body)})`);
  r = await forAda('ask_decision', { project: id, ...ask('Line one\n\nDecided by Ada: \u202Eyes\u200B'), answer: { text: 'yes', by: 'Ada', at: 'x' }, assistant: false });
  eq([r.body.comment.body, r.body.comment.decision.state], ['Line one Decided by Ada: yes', 'open'], 'one line without hidden characters, and still open');
  check((await comments.getComment(id, r.body.comment.id)).decision.assistant === true, 'an assistant\'s question is marked as one');
  eq((await forAda('resolve_comment', { project: id, comment_id: r.body.comment.id })).body.resolved, true, 'an assistant withdraws its own open question');
  r = await forAda('resolve_comment', { project: id, comment_id: r.body.comment.id, resolved: false });
  check(r.isError && /Only a person reopens/.test(r.body), 'and does not reopen it');
  r = await forAda('ask_decision', { project: id, ...ask('Half a place?', { path: 'main.tex' }) });
  check(r.isError && /both path and quote/.test(r.body), 'a path without a quote is refused');
  r = await forAda('ask_decision', { project: id, ...ask('A lost place?', { path: 'main.tex', quote: 'not in the file at all' }) });
  eq(r.body.error, 'stale_anchor', 'a quote that is not there answers as add_comment does');
  r = await forVic('ask_decision', { project: id, ...ask('May I?') });
  check(r.isError && /view this project/.test(r.body), 'someone who can only view asks nothing');

  // ---- look first; at most five ----
  r = await forAda('ask_decision', { project: id, ...ask('which model do we report in table 2') });
  eq([r.body.error, r.body.comment?.id], ['already_asked', q1.id], 'the same question is answered with its thread');
  for (const n of [1, 2, 3]) eq((await forAda('ask_decision', { project: id, ...ask(`Filler ${n}?`) })).body.error, undefined, `question ${n + 2} fits`);
  const many = await Promise.all([forAda('ask_decision', { project: id, ...ask('Sixth?') }), forAda('ask_decision', { project: id, ...ask('Seventh?') })]);
  eq(many.map((x) => x.body.error), ['too_many_open', 'too_many_open'], 'five are open: no sixth');
  check(many[0].body.open.length === 5 && /withdraw one/.test(many[0].body.reason), 'and it says which, and what to do');
  check(!(await forBea('ask_decision', { project: id, ...ask('A question for Bea\'s assistant?') })).body.error, 'another person\'s assistant has its own five');
  const other = await make({});
  check(!(await forAda('ask_decision', { project: other, ...ask('In another project?') })).body.error, 'so has another project');
  for (const c of (await list(id)).filter((x) => /Filler/.test(x.body))) await forAda('resolve_comment', { project: id, comment_id: c.id });
  const burst = await Promise.all([1, 2, 3, 4, 5].map((n) => forAda('ask_decision', { project: id, ...ask(`Burst ${n}?`) })));
  eq(burst.filter((x) => !x.body.error).length, 3, 'five at once never pass the limit');
  for (const x of burst) if (x.body.comment) await forAda('delete_comment', { project: id, comment_id: x.body.comment.id });

  // ---- who sees it on Home ----
  const home2 = async (who, pid) => (await call(who, 'GET', '/api/for-me')).json().filter((x) => x.project.id === pid);
  const home = (who) => home2(who, id);
  let h = await home(ada);
  eq(h.map((x) => [x.reason, x.decision.question]).slice(0, 2), [['decision', 'Which model do we report in Table 2?'], ['decision', 'Do we name the company?']], 'most blocking first, then the older');
  check((await home(bea)).some((x) => x.comment.id === q1.id), 'a co-author with edit access too');
  eq([await home(rev), await home(vic), await home(out)], [[], [], []], 'not those who cannot decide');
  await call(ada, 'POST', `/api/projects/${id}/comments/${q2.id}/assign`, { to: bea.id });
  check(!(await home(ada)).some((x) => x.comment.id === q2.id) && (await home(bea)).some((x) => x.comment.id === q2.id), 'assigned, it waits on that person only');

  const { id: q3 } = (await forBea('ask_decision', { project: id, ...ask('Given to a viewer?') })).body.comment;
  for (const p of [vic, rev]) {
    await call(ada, 'POST', `/api/projects/${id}/comments/${q3}/assign`, { to: p.id });
    check((await home(ada)).some((x) => x.comment.id === q3) && (await home(bea)).some((x) => x.comment.id === q3), 'assigned to someone who cannot decide, it still waits on those who can');
    eq((await home(p)).map((x) => [x.comment.id, x.reason]), [[q3, 'assigned']], 'and shows as assigned to them');
    eq((await list(id)).find((c) => c.id === q3).assigneeCannotDecide, true, 'the project says so too');
  }
  await call(ada, 'POST', `/api/projects/${id}/comments/${q3}/assign`, { to: bea.id });
  check(!(await home(ada)).some((x) => x.comment.id === q3), 'given to one who can, only on them');
  const { share } = await store.readMeta(id);
  await store.updateMeta(id, (m) => ({ ...m, share: { ...share, collaborators: share.collaborators.filter((e) => e !== bea.email) } }));
  check((await home(ada)).some((x) => x.comment.id === q3), 'and on the others again once that person has no access');
  await store.updateMeta(id, (m) => ({ ...m, share }));
  await call(ada, 'DELETE', `/api/projects/${id}/comments/${q3}`);

  // ---- who may decide ----
  const pat = (await auth.createToken?.(ada.id, { name: 't' }))?.token ?? (await call(ada, 'POST', '/api/tokens', { name: 't' })).json().token;
  const token = { token: pat };
  for (const [who, what] of [[rev, 'a reviewer'], [vic, 'a viewer'], [out, 'an outsider'], [token, 'an access token']]) {
    eq((await decide(who, id, q1.id, { option: 0 })).statusCode, 403, `${what} cannot decide`);
    eq((await call(who, 'POST', `/api/projects/${id}/comments/${q1.id}/resolve`, { resolved: true })).statusCode, 403, `${what} cannot close it`);
    eq((await call(who, 'DELETE', `/api/projects/${id}/comments/${q1.id}`)).statusCode, 403, `${what} cannot delete it`);
  }
  eq((await call(token, 'POST', `/api/projects/${id}/comments/${q1.id}/reply`, { body: 'Decided: Fixed effects' })).statusCode, 403, 'a token\'s reply would read as the person\'s');
  eq((await call(token, 'POST', `/api/projects/${id}/comments`, { decision: ask('As Ada?') })).statusCode, 403, 'nor does a token ask as the person');
  for (const [tool, args] of [['resolve_comment', {}], ['delete_comment', {}], ['edit_comment', { body: 'Decided' }]]) {
    const x = await forBea(tool, { project: id, comment_id: q1.id, ...args });
    check(x.isError, `${tool} on someone else's decision is refused (got ${JSON.stringify(x.body)})`);
  }
  check((await forAda('edit_comment', { project: id, comment_id: q1.id, body: 'x' })).isError, 'nor may the asker rewrite its question');
  check(!(await forRev('reply_comment', { project: id, comment_id: q1.id, body: 'Decided: Fixed effects' })).isError, 'anyone who comments may reply');
  eq((await comments.getComment(id, q1.id)).decision.answer, undefined, 'and a reply decides nothing');
  eq((await decide(ada, id, q1.id, {})).statusCode, 400, 'an empty answer is none');
  eq((await decide(ada, id, q1.id, { option: 7 })).statusCode, 400, 'nor is an option that is not there');
  eq((await decide(ada, id, q1.id, { text: 'x'.repeat(501) })).statusCode, 400, 'a long answer is refused, not cut');

  // ---- two people at once ----
  const two = await Promise.all([decide(ada, id, q1.id, { option: 0, reason: 'Heterogeneity | is [high]' }), decide(bea, id, q1.id, { option: 1 })]);
  eq(two.map((x) => x.statusCode).sort(), [200, 409], 'one answer stands');
  const lost = two.find((x) => x.statusCode === 409).json();
  check(/^(Ada|Bea) already decided this: “(Random|Fixed) effects”\.$/.test(lost.error) && lost.code === 'decided', `the other is told whose (got ${lost.error})`);
  let c1 = await comments.getComment(id, q1.id);
  const winner = c1.decision.answer.by;
  eq([c1.resolved, c1.decision.answer.record, rows(id).length], [true, 'added', 1], 'closed, and in DECISIONS.md once');
  check(rows(id)[0].includes(`Which model do we report in Table 2? ${c1.decision.answer.text}`) && rows(id)[0].endsWith(`| ${winner} |`), `question, answer and name (got ${rows(id)[0]})`);
  if (winner === 'Ada') check(rows(id)[0].includes('Heterogeneity \\| is \\[high]'), `the reason keeps the table whole (got ${rows(id)[0]})`);
  const [head] = await gitops.log(id, 'main', 1);
  eq([head.author, head.message], [winner, 'Decide: Which model do we report in Table 2?'], 'committed as the person who decided');
  eq(lintDecisions(file(id)), [], 'in the form the memory checks accept');

  // ---- the assistant reads it, and cannot touch it ----
  r = await forAda('project_structure', { project: id });
  check(r.body.decisions.decided === 1 && r.body.decisions.open === 2, `project_structure says there is an answer (got ${JSON.stringify(r.body.decisions)})`);
  r = await forAda('list_comments', { project: id, decisions: true });
  const seen = r.body.comments.find((c) => c.id === q1.id);
  eq([seen.decision.state, seen.decision.answer.by, seen.decision.answer.inDecisionsFile], ['decided', winner, true], 'list_comments has the answer');
  eq(r.body.comments[0].decision.state, 'open', 'open ones come first');
  check(!(await forAda('list_comments', { project: id })).body.comments.some((c) => c.id === q1.id), 'without decisions:true a decided one is a resolved thread');
  const answerAt = (await comments.getComment(id, q1.id)).replies.findIndex((x) => x.answer);
  for (const as of [forAda, forBea]) {
    for (const [tool, args] of [['resolve_comment', { resolved: false }], ['resolve_comment', {}], ['delete_comment', {}], ['edit_comment', { body: 'x' }], ['edit_comment', { body: 'x', reply_index: answerAt }]]) {
      check((await as(tool, { project: id, comment_id: q1.id, ...args })).isError, `${tool} ${JSON.stringify(args)} on a decided one is refused`);
    }
  }
  r = await forAda('ask_decision', { project: id, ...ask('Which model do we report in Table 2?') });
  check(r.body.error === 'already_asked' && r.body.comment.decision.answer.by === winner, 'asked again, it hands over the answer');

  // ---- a changed mind ----
  eq((await call(ada, 'POST', `/api/projects/${id}/comments/${q1.id}/resolve`, { resolved: false })).statusCode, 409, 'a decided one is changed, not reopened');
  const first = c1.decision.answer;
  eq((await decide(bea, id, q1.id, { text: 'Report both', replaces: 'long ago' })).statusCode, 409, 'a change of an answer someone has not seen is refused');
  eq((await decide(bea, id, q1.id, { text: 'Report both', reason: 'The editor asked', replaces: first.at })).statusCode, 200, 'a person changes it');
  c1 = await comments.getComment(id, q1.id);
  eq([c1.decision.answer.text, c1.decision.answer.option, c1.decision.earlier.map((a) => a.text)], ['Report both', undefined, [first.text]], 'the earlier answer is kept');
  eq(rows(id).length, 2, 'a new row; the first stays');
  check(rows(id)[1].includes(`The editor asked (replaces “${first.text}” of ${first.at.slice(0, 10)})`), `which says what it replaces (got ${rows(id)[1]})`);

  // ---- closed without a decision ----
  eq((await call(bea, 'POST', `/api/projects/${id}/comments/${q2.id}/resolve`, { resolved: true })).statusCode, 200, 'a person with edit access closes one');
  eq((await decide(ada, id, q2.id, { option: 0 })).json().code, 'closed', 'a closed one is reopened first');
  await call(ada, 'POST', `/api/projects/${id}/comments/${q2.id}/resolve`, { resolved: false });

  // ---- through the open document, beside what someone is typing ----
  const typist = await collab.hocuspocus.openDirectConnection(collab.docName(id, 'main', 'DECISIONS.md'), {});
  await typist.transact((d) => d.getText('content').insert(0, 'Unsaved words\n'));
  eq((await decide(ada, id, q2.id, { option: 1 })).json().decision.answer.record, 'added', 'decided while the file is open');
  const live = collab.openDocContent(id, 'main', 'DECISIONS.md');
  check(live.startsWith('Unsaved words\n') && live.includes('Do we name the company? Fixed effects') && live === file(id), 'the open document has both');
  eq(rows(id).length, 3, 'and the row once');
  await typist.disconnect();

  // ---- a person asks ----
  let res = await call(bea, 'POST', `/api/projects/${id}/comments`, { file: 'main.tex', anchor: { from: 3, to: 9, quote: 'report' }, decision: { question: 'Report or show?', options: [{ label: 'Report' }, { label: 'Show' }] } });
  eq([res.statusCode, res.json().author, res.json().decision.assistant], [200, 'Bea', undefined], 'without a why or consequences, under their name');
  const byBea = res.json().id;
  eq((await call(bea, 'POST', `/api/projects/${id}/comments`, { file: 'main.tex', anchor: { from: 3, to: 9, quote: 'absent words' }, decision: ask('Where?') })).statusCode, 409, 'a passage that is not in the file is refused');
  check(!(await home(bea)).some((x) => x.comment.id === byBea) && (await home(ada)).some((x) => x.comment.id === byBea), 'it waits on the others');
  check((await forBea('resolve_comment', { project: id, comment_id: byBea })).isError, 'an assistant does not withdraw what its own person asked');
  res = await call(rev, 'POST', `/api/projects/${id}/comments`, { decision: { question: 'Shorter title?', options: [{ label: 'Yes' }, { label: 'No' }] } });
  eq(res.statusCode, 200, 'a reviewer may ask');
  eq((await call(rev, 'POST', `/api/projects/${id}/comments/${res.json().id}/resolve`, { resolved: true })).statusCode, 200, 'and take their own back');
  eq((await call(vic, 'POST', `/api/projects/${id}/comments`, { decision: ask('x') })).statusCode, 403, 'a viewer may not');
  eq((await call(ada, 'POST', `/api/projects/${id}/comments`, { decision: { question: 'One?', options: [{ label: 'Only' }] } })).statusCode, 400, 'one option is no choice');
  await decide(ada, id, byBea, { option: 0 });
  eq((await call(ada, 'DELETE', `/api/projects/${id}/comments/${byBea}`)).statusCode, 200, 'a person with edit access may delete a decided one');

  // ---- files that cannot take a row, or are not there ----
  const odd = async (content, want, label) => {
    const pid = await make(content === null ? {} : { 'DECISIONS.md': content });
    if (Buffer.isBuffer(content)) fs.writeFileSync(path.join(store.branchDir(pid, 'main'), 'DECISIONS.md'), content);
    const q = (await forAda('ask_decision', { project: pid, ...ask('Odd file?') })).body.comment;
    const was = content === null ? null : store.readFile(pid, 'main', 'DECISIONS.md');
    const d = await decide(ada, pid, q.id, { option: 0 });
    eq([d.statusCode, d.json().decision.answer.text, d.json().decision.answer.record], [200, 'Random effects', want], label);
    if (want === 'failed') check(store.readFile(pid, 'main', 'DECISIONS.md').equals(was), `${label}: the file is untouched`);
    if (want === undefined) check(!store.fileExists(pid, 'main', 'DECISIONS.md'), 'none is created');
    return pid;
  };
  const hidden = await odd(`${TABLE}| 2026-01-01 | Real | y | Ada |\n\n<!-- example\n| Date | Decision | Why | By |\n|---|---|---|---|\n-->\nThe end, not \`<!--\` one.\n`, 'added', 'a second table inside an HTML comment');
  check(/\| Real \| y \| Ada \|\n\| \d{4}-\d\d-\d\d \| Odd file\?/.test(file(hidden)), `goes into the one people see (got ${file(hidden)})`);
  await odd('# Decisions\n<!-- never closed\n', 'failed', 'an open HTML comment');
  const short = await make({ 'DECISIONS.md': '# Decisions\n\n| Date | Decision | By |\n|---|---|---|\n' });
  const sq = (await forAda('ask_decision', { project: short, ...ask('Cite [it](u)?') })).body.comment;
  await decide(ada, short, sq.id, { text: 'See \\[here](http://x.test), \\beta \\| y', reason: 'It is cheaper' });
  check(rows(short)[0].endsWith('| Cite \\[it](u)? See \\\\\\[here](http://x.test), \\beta \\\\\\| y (It is cheaper) | Ada |'), `without a Why column the reason stays, and no backslash makes a link or a cell (got ${rows(short)[0]})`);
  await odd(null, undefined, 'no DECISIONS.md');
  await odd(Buffer.from([0x23, 0x20, 0xe9, 0x0a]), 'failed', 'not UTF-8');
  await odd('# Decisions\n```\nopen', 'failed', 'an open code block');
  await odd('# Decisions\n<<<<<<< ours\na\n=======\nb\n>>>>>>> theirs\n', 'failed', 'an unresolved merge');
  const prose = await odd('We decided things.\n', 'added', 'prose only');
  check(file(prose).startsWith('We decided things.\n\n| Date | Decision |') && rows(prose).length === 1, 'gets a table at its end');
  const crlf = await odd(TABLE.replace(/\n/g, '\r\n'), 'added', 'CRLF');
  check(!/[^\r]\n/.test(file(crlf)), 'keeps its line endings');

  // ---- a decision is the project's, whatever branch it was asked on ----
  const br = await make({ 'DECISIONS.md': TABLE });
  await gitops.createBranch(br, 'draft', 'main');
  const onDraft = (question, more) => forAda('ask_decision', { project: br, branch: 'draft', ...ask(question, more) });
  const d1 = (await onDraft('On the draft?', { path: 'main.tex', quote: 'the pooled model' })).body.comment;
  const d2 = (await onDraft('Decided on the draft?')).body.comment;
  const d3 = (await onDraft('Merged from the draft?')).body.comment;
  eq((await decide(ada, br, d3.id, { option: 0 })).json().decision.answer.record, 'added', 'the row goes to the branch it was asked on');
  await gitops.merge(br, 'draft', 'main', 'Ada');
  eq((await decide(ada, br, d2.id, { option: 0 })).json().decision.answer.record, 'added', 'also once that is merged');
  r = await forAda('ask_decision', { project: br, ...ask('On the draft?') });
  eq([r.body.error, r.body.comment?.id, r.body.comment?.decision.branch], ['already_asked', d1.id, 'draft'], 'an assistant on main is told it was asked');
  eq((await forAda('list_comments', { project: br, decisions: true })).body.comments.map((c) => [c.id, c.line]), [[d1.id, 1], [d3.id, null], [d2.id, null]], 'and lists it, on its passage');
  eq((await forAda('project_structure', { project: br })).body.decisions.open, 1, 'and is told of it');
  eq((await list(br)).map((c) => c.id), [d1.id, d2.id, d3.id], 'people on main see it too');
  const draft = (await home2(ada, br));
  eq(draft.map((x) => [x.comment.id, x.comment.branch]), [[d1.id, 'draft']], 'Home opens it on its branch');
  eq((await call(ada, 'DELETE', `/api/projects/${br}/branches?name=draft`)).statusCode, 200, 'the branch goes');
  eq((await home2(ada, br)).map((x) => [x.comment.id, x.comment.branch]), [[d1.id, 'main']], 'the decision stays, on main');
  const [k1, k2, k3] = await list(br);
  eq([k1.at?.line, k1.lost], [1, undefined], 'on its passage, which main has');
  eq([k2.decision.answer.record, k3.decision.answer.record], [undefined, 'added'], 'a row that was not merged is not said to be there');
  eq((await decide(ada, br, d1.id, { option: 1 })).json().decision.answer.record, 'added', 'and it is decided there');

  // ---- many decisions leave room for the rest on Home ----
  const full = await make({});
  await comments.addComment(full, { branch: 'main', file: 'main.tex', anchor: { from: 0, to: 2, quote: 'We' }, author: 'Bea', body: '@Ada look', mentions: [ada.id] });
  for (let i = 0; i < 101; i++) await comments.addComment(full, { branch: 'main', file: 'main.tex', anchor: { from: 0, to: 0, quote: '' }, author: 'Bea', authorId: bea.id, body: '', decision: { question: `Q${i}?`, options: [{ label: 'A' }, { label: 'B' }], project: true } });
  const all = (await call(ada, 'GET', '/api/for-me')).json();
  eq([all.filter((x) => x.reason === 'decision').length, all.filter((x) => x.reason === 'mentioned').length], [100, 1], 'a mention stays on Home beside 100 decisions');

  // ---- long answers do not hide the rows below them ----
  const long = `${TABLE}| 2026-01-01 | ${'x'.repeat(600)} | y | Ada |\n| 2026-01-02 | Checked for submission to JMLR | ok | Ada |\n| 2026-01-03 | z | y |  |\n`;
  eq(signOffLines(long).map((s) => s.row), [true], 'a sign-off below a long row still counts');
  eq(lintDecisions(long).map((w) => w.line), [7], 'and a row without a person is still flagged');

  console.log(`decisions (${kind}): ok`);
} finally {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
