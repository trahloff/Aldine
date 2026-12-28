/**
 * The agent's review comments and git sync tools: add_comment anchors by
 * quote and shows under "Assistant (for …)", list/reply/resolve work on the same
 * threads the editor shows, assign_comment picks a person by name, a "Can view" person may not comment; push and pull
 * go through the project's linked repository (a file:// bare repo here) with
 * the same membership rule as the Sync menu, a conflicting pull changes
 * nothing, and an unlinked project says so.
 *
 * In-memory MCP transport against real stores; env is set before any src import.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-mcp-comments-sync-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_PUBLIC_URL', 'REMOTE_PROVIDERS']) delete process.env[k];

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const store = await import('../src/store.ts');
const collab = await import('../src/collab.ts');
const gitops = await import('../src/gitops.ts');
const remotes = await import('../src/remotes.ts');
const comments = await import('../src/comments.ts');
const { createMcpServer } = await import('../src/mcp/server.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');

const ada = await auth.register('ada@example.com', 'password123', 'Ada');
const vic = await auth.register('vic@example.com', 'password123', 'Vic');
await db().setEmailPending(vic.id, null);
const nora = await auth.register('nora@example.com', 'password123', 'Nora');

const connect = async (user) => {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createMcpServer({ user: { id: user.id, email: user.email, name: user.name }, tokenScope: { tokenId: `t-${user.id}`, projectIds: null } }, '').connect(serverSide);
  const client = new Client({ name: 'comments-sync-test', version: '0.0.0' });
  await client.connect(clientSide);
  return async (name, args) => {
    const res = await client.callTool({ name, arguments: args });
    const text = res.content[0].text;
    let body;
    try { body = JSON.parse(text); } catch { body = text; }
    return { isError: !!res.isError, body };
  };
};
// without ALDINE_MCP_SYNC the sync tools do not exist
{
  const [c, sv] = InMemoryTransport.createLinkedPair();
  await createMcpServer({ user: { id: ada.id, email: ada.email, name: ada.name }, tokenScope: { tokenId: 't0', projectIds: null } }, '').connect(sv);
  const client = new Client({ name: 'no-sync', version: '0.0.0' });
  await client.connect(c);
  const names = (await client.listTools()).tools.map((t) => t.name);
  check(!names.includes('push') && !names.includes('pull') && !names.includes('sync_status'), `no sync tools unless the instance opts in (got ${names.join(', ')})`);
  check(['list_comments', 'add_comment', 'reply_comment', 'resolve_comment', 'assign_comment', 'edit_comment', 'delete_comment', 'accept_suggestion', 'list_people'].every((n) => names.includes(n)), 'the comment tools are always there');
  await client.close();
}
process.env.ALDINE_MCP_SYNC = '1';
const asAda = await connect(ada);
const asVic = await connect(vic);
const asNora = await connect(nora);

// ---- a host repository and a project linked to it ----
const bare = path.join(tmp, 'host.git');
execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
const seed = path.join(tmp, 'seed');
execFileSync('git', ['init', '-q', '-b', 'main', seed]);
const MAIN = '\\documentclass{article}\n\\begin{document}\nThe first claim needs a citation here.\nA second sentence follows.\n\\end{document}\n';
fs.writeFileSync(path.join(seed, 'main.tex'), MAIN);
const sg = (...a) => execFileSync('git', ['-c', 'user.name=u', '-c', 'user.email=u@u', ...a], { cwd: seed, stdio: 'pipe' }).toString();
sg('add', '-A'); sg('commit', '-qm', 'seed'); sg('push', '-q', bare, 'main');
const url = `file://${bare}`;
const hostLog = () => execFileSync('git', ['--git-dir', bare, 'log', '--format=%s', 'main']).toString().trim().split('\n');

const id = 'commentsync1';
await gitops.cloneRepo(id, url);
const meta = { id, name: 'Linked', rootFile: 'main.tex', engine: 'pdf', createdAt: new Date().toISOString(), ownerId: ada.id, share: { mode: 'private', collaborators: ['vic@example.com'], roles: { 'vic@example.com': 'view' }, links: [] } };
store.setRemoteLink(meta, { provider: 'github', fullName: 'ada/paper', owner: 'ada', repo: 'paper', remoteBranch: 'main', cloneUrl: url, connectedBy: ada.id });
await store.writeMeta(meta);
await remotes.setConnection(ada.id, 'github', { token: 'ada-token', login: 'ada' });

// ---- comments ----
let r = await asAda('add_comment', { project: id, path: 'main.tex', quote: 'needs a citation', body: 'Which source backs this?', suggestion: 'needs a citation \\cite{doe2020}' });
check(!r.isError, `add_comment answers (got ${JSON.stringify(r.body)})`);
const added = r.body.comment;
eq([added.path, added.line, added.quote, added.author, added.resolved], ['main.tex', 3, 'needs a citation', 'Assistant (for Ada)', false], 'the comment is anchored by its quote and signed as the agent for Ada');
const stored = (await comments.listComments(id, 'main')).find((c) => c.id === added.id);
eq(MAIN.slice(stored.anchor.from, stored.anchor.to), 'needs a citation', 'the stored anchor spans the quote in the editor text');
eq(stored.suggestion, 'needs a citation \\cite{doe2020}', 'the suggestion is kept for one-click accept');

r = await asAda('add_comment', { project: id, path: 'main.tex', quote: 'not in the file at all', body: 'x' });
eq(r.body.error, 'stale_anchor', 'a quote that is not there answers stale_anchor, as edit_file does');
r = await asAda('add_comment', { project: id, path: 'main.tex', quote: 'second', body: 'x' });
check(r.isError && /8 characters|at least/i.test(r.body), `a too-short quote is refused (got ${JSON.stringify(r.body)})`);

r = await asAda('reply_comment', { project: id, comment_id: added.id, body: 'Added the citation.' });
eq(r.body.comment.replies.map((x) => [x.author, x.body]), [['Assistant (for Ada)', 'Added the citation.']], 'a reply lands on the thread under the agent\'s name');
r = await asAda('resolve_comment', { project: id, comment_id: added.id });
eq(r.body.resolved, true, 'resolve_comment closes the thread');
r = await asAda('list_comments', { project: id });
eq(r.body.total, 0, 'open threads only by default');
r = await asAda('list_comments', { project: id, include_resolved: true, path: 'main.tex' });
eq([r.body.total, r.body.comments[0].id, r.body.comments[0].replies.length], [1, added.id, 1], 'include_resolved and path show it with its reply');
r = await asAda('resolve_comment', { project: id, comment_id: 'nope' });
check(r.isError && /No comment nope/.test(r.body), 'an unknown thread is named');

r = await asAda('assign_comment', { project: id, comment_id: added.id, to: 'vic' });
eq([r.isError, r.body.assignee], [false, 'Vic'], `assign_comment finds a person by name, any case (got ${JSON.stringify(r.body)})`);
eq((await comments.listComments(id, 'main')).find((c) => c.id === added.id).assignee?.id, vic.id, 'the thread is stored as assigned to that account');
r = await asAda('list_comments', { project: id, include_resolved: true });
eq(r.body.comments[0].assignee, 'Vic', 'list_comments names the assignee');
r = await asAda('assign_comment', { project: id, comment_id: added.id, to: 'me' });
eq(r.body.assignee, 'Ada', '"me" is the user the agent works for');
r = await asAda('assign_comment', { project: id, comment_id: added.id, to: 'Nora' });
check(r.isError && /Nobody called "Nora"/.test(r.body) && /Ada/.test(r.body) && /Vic/.test(r.body), `someone outside the project is refused, with the names to pick from (got ${JSON.stringify(r.body)})`);
r = await asAda('assign_comment', { project: id, comment_id: added.id, to: null });
eq(r.body.assignee, null, 'to:null clears the assignee');
r = await asAda('assign_comment', { project: id, comment_id: 'nope', to: 'me' });
check(r.isError && /No comment nope/.test(r.body), 'an unknown thread is named when assigning');
r = await asVic('assign_comment', { project: id, comment_id: added.id, to: 'me' });
check(r.isError && /not comment on it/.test(r.body), 'a "Can view" person cannot assign through the agent');

r = await asVic('add_comment', { project: id, path: 'main.tex', quote: 'needs a citation', body: 'mine' });
check(r.isError && /not comment on it/.test(r.body), `a "Can view" person cannot comment through the agent (got ${JSON.stringify(r.body)})`);
r = await asVic('list_comments', { project: id, include_resolved: true });
eq(r.body.total, 1, 'but can read the threads');

// ---- sync ----
r = await asAda('sync_status', { project: id });
eq([r.body.linked, r.body.repository, r.body.ahead, r.body.behind, r.body.agentSyncAllowed], [true, 'ada/paper', 0, 0, false], 'sync_status names the repository, level with it, and that push and pull are not allowed yet');
r = await asAda('push', { project: id });
check(r.isError && /owner has not let assistants push and pull/.test(r.body) && /Project settings/.test(r.body), `push is refused until the owner allows it, and says where (got ${JSON.stringify(r.body)})`);
r = await asAda('pull', { project: id });
check(r.isError && /owner has not let assistants push and pull/.test(r.body), 'and so is pull');

// the switch: the owner's alone
const app = Fastify();
await registerRoutes(app);
await app.ready();
const patch = async (u, payload) => app.inject({ method: 'PATCH', url: `/api/projects/${id}`, headers: { cookie: `${auth.COOKIE}=${await auth.createSession(u.id)}` }, payload });
let res = await patch(vic, { agentSync: true });
eq(res.statusCode, 403, 'a collaborator cannot let Claude push and pull');
eq((await store.readMeta(id)).agentSync, undefined, 'and nothing changed');
eq((await patch(ada, { agentSync: 'yes' })).statusCode, 400, 'the value is a boolean');
{
  // The owner's own access token cannot grant itself push and pull: only a person, signed in, can.
  const { token } = await auth.createAccessToken(ada.id, 'assistant', null, null);
  res = await app.inject({ method: 'PATCH', url: `/api/projects/${id}`, headers: { authorization: `Bearer ${token}` }, payload: { agentSync: true } });
  eq(res.statusCode, 403, `the owner's access token cannot turn agentSync on (${res.body})`);
  eq((await store.readMeta(id)).agentSync, undefined, 'and nothing changed');
  res = await app.inject({ method: 'PATCH', url: `/api/projects/${id}`, headers: { authorization: `Bearer ${token}` }, payload: { name: 'Renamed by token' } });
  eq(res.statusCode, 200, 'the same token still renames the project');
}
res = await patch(ada, { agentSync: true });
eq([res.statusCode, res.json().agentSync], [200, true], 'the owner turns it on, and the project says so');
r = await asAda('sync_status', { project: id });
eq(r.body.agentSyncAllowed, true, 'sync_status reports it');

fs.writeFileSync(path.join(store.branchDir(id, 'main'), 'notes.tex'), 'typed by a person, not yet committed\n');
r = await asAda('push', { project: id });
check(!r.isError && r.body.pushed === true, `push answers (got ${JSON.stringify(r.body)})`);
const lastPushed = execFileSync('git', ['--git-dir', bare, 'log', '-1', '--format=%an|%s', 'main']).toString().trim();
check(!lastPushed.startsWith('Claude|'), `a person's unsaved work is pushed as an autosave, never signed as Claude (got ${lastPushed})`);
check(execFileSync('git', ['--git-dir', bare, 'show', 'main:notes.tex']).toString().includes('typed by a person'), 'and it reached the repository');

sg('pull', '-q', bare, 'main');
fs.writeFileSync(path.join(seed, 'upstream.tex'), 'from the repository\n');
sg('add', '-A'); sg('commit', '-qm', 'Upstream change'); sg('push', '-q', bare, 'main');
r = await asAda('sync_status', { project: id });
eq(r.body.behind, 1, 'one commit to pull');
r = await asAda('pull', { project: id });
check(!r.isError && r.body.pulled === true && r.body.changed === true, `pull brings it (got ${JSON.stringify(r.body)})`);
check(store.fileExists(id, 'main', 'upstream.tex'), 'the remote file is here');

// a person who may only read or review moves nothing between the project and its repository, whatever the owner allows assistants
for (const role of ['view', 'review']) {
  const m = await store.readMeta(id);
  await store.writeMeta({ ...m, share: { ...m.share, roles: { 'vic@example.com': role } } });
  const heads = () => [sg('ls-remote', bare, 'main').toString(), execFileSync('git', ['rev-parse', 'main'], { cwd: store.branchDir(id, 'main') }).toString()];
  const before = heads();
  for (const tool of ['push', 'pull']) {
    r = await asVic(tool, { project: id });
    check(r.isError && /can view this project, not change it/.test(r.body), `a "${role}" collaborator cannot ${tool} (got ${JSON.stringify(r.body)})`);
  }
  eq(heads(), before, `neither side moved for "${role}"`);
  eq((await asVic('sync_status', { project: id })).isError, false, `a "${role}" collaborator still reads the status`);
}

// a conflicting pull changes nothing and lists the files
fs.writeFileSync(path.join(seed, 'main.tex'), MAIN.replace('A second sentence follows.', 'The repository rewrote this line.'));
sg('commit', '-qam', 'Remote rewrite'); sg('push', '-q', bare, 'main');
fs.writeFileSync(path.join(store.branchDir(id, 'main'), 'main.tex'), MAIN.replace('A second sentence follows.', 'Aldine rewrote this line.'));
const before = await gitops.branchHead(id, 'main');
r = await asAda('pull', { project: id });
eq([r.body.error, r.body.conflicts], ['merge_conflict', ['main.tex']], 'a conflicting pull is merge_conflict with the files');
check(/user resolves it in Aldine/.test(r.body.reason), 'and hands the merge to the user');
check(store.readFile(id, 'main', 'main.tex').toString().includes('Aldine rewrote this line.'), 'the local text is untouched');
check((await gitops.branchHead(id, 'main')) !== null && before !== null, 'main still has its head');

// members only; unlinked projects say so
r = await asNora('push', { project: id });
check(r.isError && /do not have access/.test(r.body), `someone the project is not shared with cannot push (got ${JSON.stringify(r.body)})`);
const plain = 'plainproj1';
const plainMeta = { id: plain, name: 'Plain', rootFile: 'main.tex', engine: 'pdf', createdAt: new Date().toISOString(), ownerId: ada.id, share: { collaborators: [], links: [] } };
await store.writeMeta(plainMeta);
r = await asAda('sync_status', { project: plain });
check(r.isError && /not linked to a git repository/.test(r.body), `an unlinked project says so and points at Aldine (got ${JSON.stringify(r.body)})`);
check(hostLog().includes('Upstream change'), 'the host keeps its history');

// ---- people, mentions, edit, delete, accept ----
const REVIEW = 'The first claim stands.\nA second sentence follows.\n';
r = await asAda('write_file', { project: id, path: 'review.tex', content: REVIEW });
check(!r.isError, 'a file to review');
r = await asAda('list_people', { project: id });
eq(r.body.people, [{ name: 'Ada', you: true }, { name: 'Vic' }], 'list_people names who can open the project, never addresses');
r = await asAda('add_comment', { project: id, path: 'review.tex', quote: 'A second sentence', body: 'Is this needed?', mentions: ['Vic'] });
check(r.isError && /must contain "@Vic"/.test(r.body), `a mention needs its @Name in the text (got ${JSON.stringify(r.body)})`);
r = await asAda('add_comment', { project: id, path: 'review.tex', quote: 'A second sentence', body: '@Vic is this needed?', mentions: ['vic'], suggestion: 'A shorter sentence' });
check(!r.isError, `add_comment with a mention answers (got ${JSON.stringify(r.body)})`);
const sug = r.body.comment;
let st = await comments.getComment(id, sug.id);
eq([st.mentions, st.agentFor], [[vic.id], ada.id], 'the mention is stored by account, and the thread is Claude\'s for Ada');
r = await asAda('reply_comment', { project: id, comment_id: sug.id, body: 'Ping @Nora', mentions: ['Nora'] });
check(r.isError && /Nobody called "Nora"/.test(r.body), 'mentioning someone outside the project is refused');
r = await asAda('reply_comment', { project: id, comment_id: sug.id, body: 'Thoughts, @Vic?', mentions: ['Vic'] });
eq((await comments.getComment(id, sug.id)).replies[0].mentions, [vic.id], 'a reply carries its mention');

r = await asAda('edit_comment', { project: id, comment_id: sug.id, body: '@Vic is this sentence needed?' });
eq([r.body.comment.body, r.body.comment.edited], ['@Vic is this sentence needed?', true], 'edit_comment rewrites Claude\'s own thread and marks it edited');
r = await asAda('edit_comment', { project: id, comment_id: sug.id, reply_index: 0, body: 'Any thoughts, @Vic?' });
eq([r.body.comment.replies[0].body, r.body.comment.replies[0].edited], ['Any thoughts, @Vic?', true], 'and one of its replies');
r = await asAda('edit_comment', { project: id, comment_id: sug.id, reply_index: 5, body: 'x' });
check(r.isError && /has 1 replies/.test(r.body), 'a reply index past the end is named');
const human = await comments.addComment(id, { branch: 'main', file: 'review.tex', anchor: { from: REVIEW.indexOf('first claim'), to: REVIEW.indexOf('first claim') + 11, quote: 'first claim' }, author: 'Vic', authorId: vic.id, body: 'Vic wrote this' });
r = await asAda('edit_comment', { project: id, comment_id: human.id, body: 'changed' });
check(r.isError && /Vic wrote that/.test(r.body), 'someone else\'s comment is not Claude\'s to edit');
const legacy = await comments.addComment(id, { branch: 'main', file: 'review.tex', anchor: { from: REVIEW.indexOf('first claim'), to: REVIEW.indexOf('first claim') + 11, quote: 'first claim' }, author: 'Claude (for Ada)', body: 'written before agentFor existed' });
r = await asAda('edit_comment', { project: id, comment_id: legacy.id, body: 'rewritten' });
eq([r.isError, r.body.comment?.body], [false, 'rewritten'], `an agent comment from before agentFor is Claude's for the person its signature names (got ${JSON.stringify(r.body)})`);
const forVic = await comments.addComment(id, { branch: 'main', file: 'review.tex', anchor: legacy.anchor, author: 'Claude (for Vic)', body: 'Vic\'s agent' });
r = await asAda('edit_comment', { project: id, comment_id: forVic.id, body: 'changed' });
check(r.isError && /Claude \(for Vic\) wrote that/.test(r.body), 'but not one signed for someone else');
await comments.deleteComment(id, legacy.id); await comments.deleteComment(id, forVic.id);
// names that begin alike: the longest one at each place, also after an edit
const lovelace = await auth.register('lovelace@example.com', 'password123', 'Ada Lovelace');
await db().setEmailPending(lovelace.id, null);
const alike = await store.createProject('Alike', { 'main.tex': 'x\n', 'review.tex': REVIEW }, ada.id);
await store.writeMeta({ ...alike, share: { collaborators: ['lovelace@example.com'], links: [] } });
const inAlike = { project: alike.id, path: 'review.tex', quote: 'A second sentence' };
r = await asAda('add_comment', { ...inAlike, body: '@Ada Lovelace please', mentions: ['Ada'] });
check(r.isError && /"@Ada" to mention them, not only as part of a longer name/.test(r.body), `the longer name does not name Ada (got ${JSON.stringify(r.body)})`);
r = await asAda('add_comment', { ...inAlike, body: '@Ada Lovelace please, and @Ada', mentions: ['Ada', 'Ada Lovelace'] });
const pair = r.body.comment.id;
eq((await comments.getComment(alike.id, pair)).mentions, [ada.id, lovelace.id], 'both, where the text names both');
await asAda('edit_comment', { project: alike.id, comment_id: pair, body: '@Ada Lovelace, please look' });
eq((await comments.getComment(alike.id, pair)).mentions, [lovelace.id], 'an edited comment no longer mentions whom it no longer names');
r = await asAda('reply_comment', { project: alike.id, comment_id: pair, body: '@Ada Lovelace?', mentions: ['Ada Lovelace'] });
await db().updateUser(lovelace.id, (u) => ({ ...u, name: 'Ada King' }));
await asAda('edit_comment', { project: alike.id, comment_id: pair, reply_index: 0, body: '@Ada Lovelace, is it?' });
eq((await comments.getComment(alike.id, pair)).replies[0].mentions, [lovelace.id], 'someone renamed since stays mentioned');
// renamed to how a longer name begins: the longer one in the old text is not them
const bea = await auth.register('bea@example.com', 'password123', 'Bea');
await db().setEmailPending(bea.id, null);
await store.writeMeta({ ...(await store.readMeta(alike.id)), share: { collaborators: ['lovelace@example.com', 'bea@example.com'], links: [] } });
r = await asAda('reply_comment', { project: alike.id, comment_id: pair, body: '@Bea and @Ada King?', mentions: ['Bea', 'Ada King'] });
check(!r.isError, `a reply that mentions both (got ${JSON.stringify(r.body)})`);
await db().updateUser(ada.id, (u) => ({ ...u, name: 'Zoe' }));
await db().updateUser(bea.id, (u) => ({ ...u, name: 'Ada' }));
await asAda('edit_comment', { project: alike.id, comment_id: pair, reply_index: 1, body: '@Bea and @Ada King, is it?' });
eq((await comments.getComment(alike.id, pair)).replies[1].mentions, [bea.id, lovelace.id], 'and someone renamed to how a longer name begins');
await db().updateUser(ada.id, (u) => ({ ...u, name: 'Ada' }));

r = await asVic('delete_comment', { project: id, comment_id: sug.id });
check(r.isError, 'a "Can view" person cannot delete through the agent');

r = await asAda('accept_suggestion', { project: id, comment_id: human.id });
check(r.isError && /no suggestion/.test(r.body), 'a thread without a suggestion cannot be accepted');
r = await asAda('accept_suggestion', { project: id, comment_id: sug.id });
check(!r.isError && r.body.accepted && r.body.commit, `accept_suggestion applies and commits (got ${JSON.stringify(r.body)})`);
const after = store.readFile(id, 'main', 'review.tex').toString('utf8');
check(after.includes('A shorter sentence follows.') && !after.includes('A second sentence'), 'the file holds the suggestion');
eq((await comments.getComment(id, sug.id)).resolved, true, 'and the thread is resolved');
r = await asAda('accept_suggestion', { project: id, comment_id: sug.id });
check(r.isError && /already applied/.test(r.body), `accepting twice is refused (got ${JSON.stringify(r.body)})`);

// ---- where a comment is: the tools follow the same rule as Accept ----
const MOVED = 'The results are new.\nOur results hold.\n';
const asFile = (name, text) => { store.writeFile(id, 'main', name, text); collab.refreshBranchDocsFromDisk(id, 'main', [name]); };
asFile('moved.tex', MOVED);
r = await asAda('add_comment', { project: id, path: 'moved.tex', quote: ' results ', occurrence: 2, body: 'Word', suggestion: ' findings ' });
const moved = r.body.comment;
eq(moved.line, 2, 'add_comment names the line of the occurrence asked for');
asFile('moved.tex', `A new first line.\n${MOVED}`);
const seen = async () => (await asAda('list_comments', { project: id, path: 'moved.tex' })).body.comments[0];
eq([(await seen()).line, (await seen()).place], [3, undefined], 'list_comments follows it when text is added above');
r = await asAda('accept_suggestion', { project: id, comment_id: moved.id });
eq([r.body.accepted, store.readFile(id, 'main', 'moved.tex').toString('utf8')], [true, 'A new first line.\nThe results are new.\nOur findings hold.\n'], 'accept_suggestion changes that occurrence');
const again = (await asAda('add_comment', { project: id, path: 'moved.tex', quote: 'A new first line', body: 'Word', suggestion: 'A new first line (see X)' })).body.comment;
const both = await Promise.all([asAda('accept_suggestion', { project: id, comment_id: again.id }), asAda('accept_suggestion', { project: id, comment_id: again.id })]);
eq(both.map((x) => !!x.body.accepted).sort(), [false, true], 'two assistants at once: one of them applies it');
check(store.readFile(id, 'main', 'moved.tex').toString('utf8').startsWith('A new first line (see X).'), 'once');
asFile('rows.tex', '0 & 0 & 0\n'.repeat(3));
const row = (await asAda('add_comment', { project: id, path: 'rows.tex', quote: '0 & 0 & 0', occurrence: 2, body: 'Fill in', suggestion: '1 & 0 & 0' })).body.comment;
asFile('rows.tex', '0 & 0 & 0\n'.repeat(2));
r = await asAda('list_comments', { project: id, path: 'rows.tex' });
eq([r.body.comments[0].line, r.body.comments[0].place], [null, 'ambiguous'], 'one of several equal rows deleted: no line is named');
r = await asAda('accept_suggestion', { project: id, comment_id: row.id });
eq([r.body.error, store.readFile(id, 'main', 'rows.tex').toString('utf8')], ['ambiguous_anchor', '0 & 0 & 0\n'.repeat(2)], 'and nothing is applied');
asFile('rows.tex', 'All new.\n');
r = await asAda('list_comments', { project: id, path: 'rows.tex' });
eq([r.body.comments[0].line, r.body.comments[0].place], [null, 'text_changed'], 'its text gone: said so');
{
  // words of the commented sentence changed: still a line, and how it reads now
  const file = path.join(store.branchDir(id, 'main'), 'changed.tex');
  fs.writeFileSync(file, 'Top.\nThe wells in the north are deep.\n');
  const made = await asAda('add_comment', { project: id, path: 'changed.tex', quote: 'The wells in the north are deep.', body: 'All?', suggestion: 'Most wells are deep.' });
  fs.writeFileSync(file, 'Top.\nThe wells in the east are deep.\n');
  const [c] = (await asAda('list_comments', { project: id, path: 'changed.tex' })).body.comments;
  eq([c.line, c.place, c.quote, c.text_now], [2, 'changed', 'The wells in the north are deep.', 'The wells in the east are deep.'], 'words of its text changed: the line, the text then and the text now');
  const no = await asAda('accept_suggestion', { project: id, comment_id: made.body.comment.id });
  eq([no.body.error, /was changed since/.test(no.body.reason), fs.readFileSync(file, 'utf8')], ['stale_anchor', true, 'Top.\nThe wells in the east are deep.\n'], 'and its suggestion is not applied');
  eq([c.suggestion, 'suggestion_for_original_quote' in c, 'original_quote' in c], ['Most wells are deep.', false, false], 'a comment nobody attached elsewhere answers as it always did');
  fs.writeFileSync(file, 'Something else entirely.\n');
  const cid = made.body.comment.id;
  const { anchorFrom } = await import('../src/commentPlaces.ts');
  await (await import('../src/comments.ts')).attachComment(id, cid, 'changed.tex', anchorFrom(id, 'main', 'changed.tex', { from: 0, to: 14, quote: 'Something else' }), () => {});
  const [d] = (await asAda('list_comments', { project: id, path: 'changed.tex' })).body.comments;
  eq([d.quote, 'suggestion' in d, d.suggestion_for_original_quote, d.original_quote], ['Something else', false, 'Most wells are deep.', 'The wells in the north are deep.'], 'attached to other words: its suggestion is not given as one for them');
  const other = await asAda('accept_suggestion', { project: id, comment_id: cid });
  eq([other.body.error, /other words/.test(other.body.reason), fs.readFileSync(file, 'utf8')], ['stale_anchor', true, 'Something else entirely.\n'], 'nor applied to them');
}

asFile('done.tex', MOVED);
const done = (await asAda('add_comment', { project: id, path: 'done.tex', quote: 'results hold', body: 'Fine' })).body.comment;
await asAda('resolve_comment', { project: id, comment_id: done.id });
asFile('done.tex', 'A new first line.\nThe results are new.\nAll the results hold.\n');
const resolved = async () => { const [c] = (await asAda('list_comments', { project: id, path: 'done.tex', include_resolved: true })).body.comments; return [c.resolved, c.line, c.place]; };
eq(await resolved(), [true, 3, undefined], 'a resolved thread whose text still stands has its line, although the words beside it changed');
asFile('done.tex', 'A new first line.\nThe results are new.\n');
eq(await resolved(), [true, null, 'text_changed'], 'and none once that text is gone');

r = await asAda('delete_comment', { project: id, comment_id: human.id });
eq(r.body.deleted, true, 'the owner may delete anyone\'s thread');
eq(await comments.getComment(id, human.id), null, 'and it is gone');
r = await asAda('delete_comment', { project: id, comment_id: sug.id });
eq(r.body.deleted, true, 'and Claude\'s own');

await app.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('MCP comments and sync: ALL PASSED');
process.exit(0);
