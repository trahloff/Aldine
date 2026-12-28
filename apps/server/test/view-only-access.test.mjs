/**
 * "Can edit", "Can review" and "Can view", per person and for the address
 * link (link sharing as clients before 1.17 turn it on). The matrix: the
 * owner, an editor, a reviewer, a viewer, a link visitor while the link can
 * edit, one while it can only review, and a stranger. A reviewer reads,
 * typesets, comments and replies; a viewer reads and typesets; neither
 * changes anything else: not over REST, not over the collab socket
 * (read-only, like a showcase), not through the Agent API.
 * A role is set when inviting, changed later per person, and kept by Invite
 * again; changing it drops the project's sockets so it applies at once.
 *
 * Real route table (Fastify inject) on a throwaway JSON datastore.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-view-only-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.RL_INVITE_BURST = '100';
for (const k of ['DATABASE_URL', 'REDIS_URL', 'SES_FROM', 'SMTP_HOST', 'ALDINE_PUBLIC_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_BASE_PATH', 'ALDINE_TEST_HOOKS']) delete process.env[k];

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const store = await import('../src/store.ts');
const collab = await import('../src/collab.ts');
const { canAccess, canEdit } = await import('../src/authz.ts');
const { assertWritableProject } = await import('../src/mcp/guards.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;
const app = Fastify();
await registerRoutes(app);
await app.ready();

const call = (method, url, who, payload) => app.inject({ method, url, headers: who ? { cookie: who.cookie } : {}, ...(payload ? { payload } : {}) });
const json = async (method, url, who, payload, code = 200) => {
  const res = await call(method, url, who, payload);
  eq(res.statusCode, code, `${method} ${url} as ${who?.name ?? 'nobody'}: ${res.body.slice(0, 200)}`);
  return res.json();
};
async function person(email, name) {
  const user = await auth.register(email, 'password123', name);
  await db().setEmailPending(user.id, null);
  return { id: user.id, name, email, user: await auth.getUser(user.id), cookie: `${auth.COOKIE}=${await auth.createSession(user.id)}` };
}
const owner = await person('owner@example.com', 'Olive Owner');
const editor = await person('ed@example.org', 'Ed Editor');
const viewer = await person('vi@example.org', 'Vi Viewer');
const looker = await person('lo@example.org', 'Lo Looker');
const stranger = await person('st@example.org', 'Stan Stranger');
const dave = await person('dave@example.org', 'Dave');

const P = (await json('POST', '/api/projects', owner, { name: 'Draft' })).id;
const meta = () => store.readMeta(P);
const accept = async (who) => {
  const inv = (await json('GET', '/api/invitations', who)).find((i) => i.project.id === P);
  await json('POST', `/api/invitations/${inv.id}/accept`, who);
};
const pub = (who) => json('GET', `/api/projects/${P}`, who);
const write = (who, code) => call('PUT', `/api/projects/${P}/file`, who, { path: `by-${who.name.split(' ')[0].toLowerCase()}.tex`, content: 'x' }).then((r) => {
  eq(r.statusCode, code, `${who.name} writes a file: ${r.statusCode} ${r.body.slice(0, 120)}`);
  return r;
});
const socket = async (who) => {
  const connection = { readOnly: false };
  await collab.hocuspocus.configuration.onAuthenticate({ documentName: collab.docName(P, 'main', 'main.tex'), requestHeaders: { cookie: who.cookie }, connection });
  return connection.readOnly ? 'read-only' : 'read-write';
};

// ---- roles are set when inviting, and hold once accepted ----
await json('POST', `/api/projects/${P}/share`, owner, { mode: 'private', collaborators: [editor.email], previous: [] });
await json('POST', `/api/projects/${P}/invitations`, owner, { to: viewer.email, role: 'review' });
await json('POST', `/api/projects/${P}/invitations`, owner, { to: looker.email, role: 'view' });
await accept(editor);
await accept(viewer);
await accept(looker);
let m = await meta();
eq([...m.share.collaborators].sort(), [editor.email, looker.email, viewer.email], 'all accepted');
eq(m.share.roles, { [viewer.email]: 'review', [looker.email]: 'view' }, 'the reviewer and the viewer have their roles, the editor none');
eq(m.share.links, [], 'a share without links stores none');

// ---- the matrix, as authz decides it ----
const row = async (who) => [canAccess(await meta(), who.user), canEdit(await meta(), who.user)];
eq(await row(owner), [true, true], 'owner: opens and edits');
eq(await row(editor), [true, true], 'editor: opens and edits');
eq(await row(viewer), [true, false], 'reviewer: opens, does not edit');
eq(await row(looker), [true, false], 'viewer: opens, does not edit');
eq(await row(stranger), [false, false], 'stranger: nothing while the project is invite-only');

// ---- the project says what the caller may do ----
eq((await pub(owner)).canEdit, true, 'the owner is told they can edit');
eq((await pub(editor)).canEdit, true, 'the editor is told they can edit');
const seen = await pub(viewer);
eq([seen.canEdit, seen.role, seen.readOnly], [false, 'review', false], 'the reviewer is told they can review, and the project is no showcase');
eq((await pub(looker)).role, 'view', 'the viewer is told they can view');
eq(seen.share, { mode: 'private', collaborators: [] }, 'the viewer sees no roster and no roles');
eq((await json('GET', '/api/projects', viewer)).find((p) => p.id === P)?.canEdit, false, 'the project list says so too');

// ---- REST writes ----
await write(owner, 200);
await write(editor, 200);
let r = await write(viewer, 403);
check(/review this project/.test(r.json().error), `the refusal says why (got ${r.body})`);
r = await write(looker, 403);
check(/view this project, not change it/.test(r.json().error), `the refusal says why (got ${r.body})`);
eq((await call('PATCH', `/api/projects/${P}`, viewer, { name: 'Mine now' })).statusCode, 403, 'a viewer cannot rename');
eq((await call('POST', `/api/projects/${P}/branches`, viewer, { name: 'fork', from: 'main' })).statusCode, 403, 'a viewer cannot start a branch');
eq((await call('POST', `/api/projects/${P}/commit`, viewer, { branch: 'main', message: 'x' })).statusCode, 403, 'a viewer cannot commit');
eq((await call('POST', `/api/projects/${P}/revert`, viewer, { branch: 'main', commits: [] })).statusCode, 403, 'a viewer cannot revert');
eq((await call('POST', `/api/projects/${P}/replace`, viewer, { branch: 'main', query: 'x', replacement: 'y' })).statusCode, 403, 'a viewer cannot replace across files');
eq((await call('GET', `/api/projects/${P}/zotero/search?q=x`, viewer)).statusCode, 403, "a viewer cannot search the owner's Zotero library");
eq((await call('GET', `/api/projects/${P}/files`, viewer)).statusCode, 200, 'a viewer reads the file list');
eq((await call('GET', `/api/projects/${P}/file?path=main.tex`, viewer)).statusCode, 200, 'a viewer reads a file');
eq((await call('POST', `/api/projects/${P}/opened`, viewer, { branch: 'main' })).statusCode, 200, 'a viewer keeps their own project list');

// ---- comments are open to reviewers, not to viewers ----
const anchor = { from: 0, to: 4, quote: '\\doc' };
const ownersNote = await json('POST', `/api/projects/${P}/comments`, owner, { file: 'main.tex', anchor, body: 'owner note' });
const viewersNote = await json('POST', `/api/projects/${P}/comments`, viewer, { file: 'main.tex', anchor, body: 'viewer note', suggestion: 'better' });
await json('POST', `/api/projects/${P}/comments/${ownersNote.id}/reply`, viewer, { body: 'a reply' });
await json('POST', `/api/projects/${P}/comments/${viewersNote.id}/resolve`, viewer, { resolved: true });
eq((await call('POST', `/api/projects/${P}/comments/${viewersNote.id}/accept`, viewer, { branch: 'main' })).statusCode, 403, 'a viewer cannot apply a suggestion');
eq((await call('POST', `/api/projects/${P}/comments/${viewersNote.id}/accept/undo`, viewer, { token: 'x' })).statusCode, 403, 'nor take one back');
r = await call('POST', `/api/projects/${P}/comments/${ownersNote.id}/attach`, viewer, { file: 'main.tex', anchor });
eq([r.statusCode, r.json().reason], [409, 'attached'], 'a reviewer may attach a comment that lost its text; this one has it');
eq((await call('POST', `/api/projects/${P}/comments/${ownersNote.id}/attach`, looker, { file: 'main.tex', anchor })).statusCode, 403, 'a viewer may not');
eq((await call('DELETE', `/api/projects/${P}/comments/${ownersNote.id}`, viewer)).statusCode, 403, "a viewer cannot delete someone else's thread");
eq((await call('DELETE', `/api/projects/${P}/comments/${viewersNote.id}`, viewer)).statusCode, 200, 'a viewer deletes their own');
eq((await call('POST', `/api/projects/${P}/comments`, looker, { file: 'main.tex', anchor, body: 'looker note' })).statusCode, 403, 'a viewer cannot comment');
eq((await call('POST', `/api/projects/${P}/comments/${ownersNote.id}/reply`, looker, { body: 'x' })).statusCode, 403, 'a viewer cannot reply');
eq((await call('GET', `/api/projects/${P}/comments`, looker)).statusCode, 200, 'a viewer reads the comments');

// ---- an accepted suggestion is taken back by who accepted it ----
{
  const N = `/api/projects/${P}/comments`;
  await call('PUT', `/api/projects/${P}/file`, owner, { path: 'undo.tex', content: 'The wells in the north are deep.\n' });
  const quoted = { from: 17, to: 22, quote: 'north' };
  const made = await json('POST', N, viewer, { file: 'undo.tex', anchor: quoted, body: 'x', suggestion: 'east' });
  const { undo } = await json('POST', `${N}/${made.id}/accept`, owner, { branch: 'main' });
  eq(typeof undo, 'string', 'the person who accepted gets the way back');
  const answers = [
    await call('POST', `${N}/${made.id}/reply`, editor, { body: 'hm' }),
    await call('POST', `${N}/${made.id}/assign`, editor, { to: null }),
    await call('POST', `${N}/${made.id}/resolve`, editor, { resolved: true }),
    await call('GET', `${N}?branch=main`, editor),
  ];
  for (const a of answers) eq([a.statusCode, a.body.includes(undo), a.body.includes('"applied"')], [200, false, false], `no answer about the thread hands the way back out: ${a.body.slice(0, 80)}`);
  const text = async () => (await call('GET', `/api/projects/${P}/file?path=undo.tex`, owner)).body;
  r = await call('POST', `${N}/${made.id}/accept/undo`, editor, { token: undo });
  eq([r.statusCode, r.json().reason, (await text()).includes('east')], [403, 'not-yours', true], 'nobody else can use it, even with the token');
  eq((await call('POST', `${N}/${made.id}/accept/undo`, owner, { token: undo })).statusCode, 200, 'who accepted it can');
  check((await text()).includes('north'), 'and the text is back');
}

// ---- the collab socket ----
eq(await socket(owner), 'read-write', 'the owner edits live');
eq(await socket(editor), 'read-write', 'the editor edits live');
eq(await socket(viewer), 'read-only', 'the reviewer connects read-only');
eq(await socket(looker), 'read-only', 'the viewer connects read-only');

// ---- the Agent API ----
const mcpWrite = async (who) => { try { assertWritableProject(await meta(), { user: who.user, tokenScope: null }); return 'writes'; } catch (err) { return err.message; } };
eq(await mcpWrite(editor), 'writes', "an editor's agent writes");
check(/can view this project, not change it/.test(await mcpWrite(viewer)), "a reviewer's agent is told it can only read");

// ---- changing a role ----
eq((await call('PUT', `/api/projects/${P}/collaborators/${encodeURIComponent(viewer.email)}`, editor, { role: 'edit' })).statusCode, 403, 'only the owner changes roles');
eq((await call('PUT', `/api/projects/${P}/collaborators/${encodeURIComponent(viewer.email)}`, owner, { role: 'admin' })).statusCode, 400, 'a role is edit, review or view');
eq((await call('PUT', `/api/projects/${P}/collaborators/nobody%40example.org`, owner, { role: 'view' })).statusCode, 404, 'a role needs someone to have it');
r = await json('PUT', `/api/projects/${P}/collaborators/${encodeURIComponent('VI@example.org')}`, owner, { role: 'edit' });
eq(r.share.roles, { [looker.email]: 'view' }, 'promoted: the reviewer has no role left');
await write(viewer, 200);
eq(await socket(viewer), 'read-write', 'and the socket edits again');
await json('PUT', `/api/projects/${P}/collaborators/${encodeURIComponent(editor.email)}`, owner, { role: 'view' });
await write(editor, 403);
await json('PUT', `/api/projects/${P}/collaborators/${encodeURIComponent(editor.email)}`, owner, { role: 'edit' });
await json('PUT', `/api/projects/${P}/collaborators/${encodeURIComponent(viewer.email)}`, owner, { role: 'view' });

// ---- the address link, as clients before 1.17 turn it on ----
r = await json('POST', `/api/projects/${P}/share`, owner, { mode: 'link', linkRole: 'view' });
eq([r.share.mode, r.share.links.map((l) => [l.id, l.role, l.token])], ['link', [['address', 'review', undefined]]], "the old link's 'view' is the review it was");
eq(await row(stranger), [true, false], 'link-review: a link visitor opens and does not edit');
eq([(await pub(stranger)).share, (await pub(stranger)).role], [{ mode: 'link', collaborators: [] }, 'review'], 'a visitor sees no links, and is told their role');
await write(stranger, 403);
eq(await socket(stranger), 'read-only', 'a link visitor connects read-only');
await json('POST', `/api/projects/${P}/comments`, stranger, { file: 'main.tex', anchor, body: 'visitor note' });
eq((await json('POST', `/api/projects/${P}/share`, owner, { mode: 'link' })).share.links[0].role, 'review', 'a save that names no link role keeps it');
r = await json('POST', `/api/projects/${P}/share`, owner, { mode: 'link', linkRole: 'edit' });
eq(r.share.links[0].role, 'edit', 'and one that names it changes it');
eq(await row(stranger), [true, true], 'link-edit: a link visitor opens and edits');
await write(stranger, 200);
eq(await row(viewer), [true, true], 'a viewer with an editing link gets the wider of the two');
await json('POST', `/api/projects/${P}/share`, owner, { mode: 'private' });
eq(await row(stranger), [false, false], 'invite-only again: the visitor is out');
eq(await row(viewer), [true, false], 'and the viewer is back to viewing');

// ---- a role travels with its invitation ----
await json('POST', `/api/projects/${P}/invitations`, owner, { to: dave.email, role: 'view' });
const inv = (await json('GET', '/api/invitations', dave)).find((i) => i.project.id === P);
await json('POST', `/api/invitations/${inv.id}/decline`, dave);
await json('POST', `/api/projects/${P}/share`, owner, { mode: 'private', collaborators: [...(await meta()).share.collaborators, 'erin@example.org'], previous: (await meta()).share.collaborators, role: 'view' });
eq((await meta()).share.roles['dave@example.org'], 'view', "a save keeps a declined invitation's role, for Invite again");
eq((await meta()).share.roles['erin@example.org'], 'view', 'a save gives its new entries the role it names');
await json('POST', `/api/projects/${P}/invitations`, owner, { to: dave.email });
await accept(dave);
eq(await row(dave), [true, false], 'invited again without a role: the one he had');
r = await json('DELETE', `/api/projects/${P}/collaborators/${encodeURIComponent(dave.email)}`, owner);
eq(r.share.roles['dave@example.org'], undefined, 'removing a person removes their role');

await app.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('view-only access: ok');
process.exit(0);
