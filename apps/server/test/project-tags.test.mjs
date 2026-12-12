/**
 * Project tags: each person's own, on the projects of their list. The server
 * cleans and checks them (projecttags.ts); a collaborator on the same project
 * never sees them; they stay through archive, trash and restore, and a
 * purge takes them with the project. Renaming a tag changes it on every
 * project of the person who has it, and nobody else's.
 *
 * Runs against the real route table (Fastify inject) on a throwaway SQLite
 * datastore.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-project-tags-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_AUTOCOMMIT_MS = '600000';
process.env.COMPILER_URL = 'http://127.0.0.1:9';
for (const k of ['DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN', 'ALDINE_TRASH_DAYS', 'ALDINE_DATASTORE']) delete process.env[k];

const { normalizeTags, renameIn, tagsOf, TAG_MAX_LENGTH, TAGS_MAX_PER_PROJECT } = await import('../src/projecttags.ts');

// ---- normalizing ----
eq(normalizeTags(['  Thesis  ', 'grant\t proposal', '']), { tags: ['Thesis', 'grant proposal'] }, 'trimmed, whitespace collapsed, empty ones dropped');
eq(normalizeTags(['Thesis', 'thesis', 'THESIS', 'Grant']), { tags: ['Thesis', 'Grant'] }, 'a second spelling in any case is dropped, the first kept');
eq(normalizeTags(['thesis', 'new'], ['Thesis', 'Other']), { tags: ['Thesis', 'new'] }, 'a tag the person has elsewhere keeps that spelling');
eq(normalizeTags([]), { tags: [] }, 'no tags is a list too');
eq(normalizeTags(['x'.repeat(TAG_MAX_LENGTH)]).tags?.[0]?.length, TAG_MAX_LENGTH, `${TAG_MAX_LENGTH} characters fit`);
check('error' in normalizeTags(['x'.repeat(TAG_MAX_LENGTH + 1)]), 'one more does not');
eq(normalizeTags(['é'.normalize('NFC').repeat(TAG_MAX_LENGTH)]).tags?.length, 1, 'the length counts characters, not bytes');
eq(normalizeTags(Array.from({ length: TAGS_MAX_PER_PROJECT }, (_, i) => `t${i}`)).tags?.length, TAGS_MAX_PER_PROJECT, `${TAGS_MAX_PER_PROJECT} tags fit`);
check('error' in normalizeTags(Array.from({ length: TAGS_MAX_PER_PROJECT + 1 }, (_, i) => `t${i}`)), 'one more does not');
eq(normalizeTags([...Array.from({ length: TAGS_MAX_PER_PROJECT }, (_, i) => `t${i}`), 'T0']).tags?.length, TAGS_MAX_PER_PROJECT, 'duplicates do not count against the limit');
check('error' in normalizeTags('thesis'), 'a string is not a list');
check('error' in normalizeTags([1]), 'nor is a list of numbers');
check('error' in normalizeTags(['a\u0007b']), 'control characters are refused');
eq(normalizeTags(['a\nb']), { tags: ['a b'] }, 'a line break is whitespace');
eq(tagsOf([{ tags: ['Thesis', 'a'] }, {}, { tags: ['thesis', 'b'] }]), ['Thesis', 'a', 'b'], 'tagsOf: each tag once, first spelling');
eq(renameIn(['a', 'Thesis'], 'thesis', 'PhD'), ['a', 'PhD'], 'renameIn renames in place, in any case');
eq(renameIn(['a', 'b'], 'thesis', 'PhD'), null, 'renameIn: null without the tag');
eq(renameIn(['Thesis', 'phd'], 'thesis', 'PhD'), ['PhD'], 'renameIn onto a tag the row has merges them');
eq(renameIn(['a', 'Thesis'], 'thesis', ''), ['a'], 'renameIn to nothing removes it');

// ---- routes ----
const { initDb, db, closeDb } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;
const app = Fastify();
await registerRoutes(app);

const people = {};
for (const [who, name] of [['ada', 'Ada'], ['bob', 'Bob'], ['carol', 'Carol']]) {
  const u = await auth.register(`${who}@example.com`, 'password123', name);
  await db().setEmailPending(u.id, null);
  people[who] = { user: u, headers: { cookie: `aldine_session=${await auth.createSession(u.id)}` } };
}
const { token } = await auth.createAccessToken(people.ada.user.id, 'agent', null, null);

const send = (method, url, who, payload) => app.inject({ method, url, headers: typeof who === 'string' ? people[who].headers : who, payload });
const list = async (who, archived) => (await send('GET', `/api/projects${archived ? '?archived=1' : ''}`, who)).json();
const tagsOn = async (who, id, archived) => (await list(who, archived)).find((r) => r.id === id)?.tags;
const setTags = (who, id, tags) => send('PUT', `/api/projects/${id}/tags`, who, { tags });
const doc = '\\documentclass{article}\\begin{document}Hi\\end{document}\n';
const create = async (name) => (await send('POST', '/api/projects', 'ada', { name, files: { 'main.tex': doc } })).json();

try {
  const p1 = await create('Thesis draft');
  const p2 = await create('Grant');
  eq(await tagsOn('ada', p1.id), [], 'a project starts with no tags');

  let res = await setTags('ada', p1.id, [' Thesis ', 'chapter  one', 'thesis']);
  eq(res.statusCode, 200, 'Ada tags her project');
  eq(res.json().tags, ['Thesis', 'chapter one'], 'the answer is what was stored');
  eq(await tagsOn('ada', p1.id), ['Thesis', 'chapter one'], 'the list carries them');
  eq((await setTags('ada', p2.id, ['THESIS', 'funding'])).json().tags, ['Thesis', 'funding'], 'her other spelling of a tag she has takes the first one');
  eq((await setTags('ada', p1.id, ['x'.repeat(41)])).statusCode, 400, 'a tag that is too long is refused');
  eq((await setTags('ada', p1.id, 'Thesis')).statusCode, 400, 'tags that are not a list are refused');
  eq(await tagsOn('ada', p1.id), ['Thesis', 'chapter one'], 'and a refusal changes nothing');

  // ---- private: a collaborator sees none of them, and has her own ----
  eq((await send('POST', `/api/projects/${p1.id}/share`, 'ada', { mode: 'private', collaborators: ['bob@example.com'] })).statusCode, 200, 'Ada invites Bob');
  const inv = (await send('GET', '/api/invitations', 'bob')).json().find((i) => i.project.id === p1.id);
  eq((await send('POST', `/api/invitations/${inv.id}/accept`, 'bob')).statusCode, 200, 'Bob accepts');
  eq(await tagsOn('bob', p1.id), [], 'Bob does not see Ada\'s tags');
  eq((await send('GET', `/api/projects/${p1.id}`, 'bob')).json().tags, undefined, 'nor does the project itself carry them');
  eq((await setTags('bob', p1.id, ['review'])).statusCode, 200, 'Bob tags it for himself');
  eq(await tagsOn('bob', p1.id), ['review'], 'Bob sees his tag');
  eq(await tagsOn('ada', p1.id), ['Thesis', 'chapter one'], 'Ada still sees only hers');
  eq((await setTags('carol', p1.id, ['x'])).statusCode, 403, 'someone without access cannot tag it');
  eq((await send('PUT', `/api/projects/${p1.id}/tags`, { authorization: `Bearer ${token}` }, { tags: ['agent'] })).statusCode, 403, 'an access token cannot tag');

  // ---- a link visitor tags only what is on their list ----
  await send('POST', `/api/projects/${p2.id}/share`, 'ada', { mode: 'link', collaborators: [] });
  eq((await setTags('carol', p2.id, ['seen'])).statusCode, 403, 'a project only reachable by link, never opened, is not on Carol\'s list');
  await send('POST', `/api/projects/${p2.id}/opened`, 'carol', { branch: 'main' });
  eq((await setTags('carol', p2.id, ['seen'])).statusCode, 200, 'once she opened it, she can');
  eq(await tagsOn('ada', p2.id), ['Thesis', 'funding'], 'and Ada keeps her own');

  // ---- opens, archive, trash and restore keep them ----
  await send('POST', `/api/projects/${p1.id}/opened`, 'ada', { branch: 'main' });
  eq(await tagsOn('ada', p1.id), ['Thesis', 'chapter one'], 'opening keeps the tags');
  await send('DELETE', `/api/projects/${p1.id}/listing`, 'ada');
  eq(await tagsOn('ada', p1.id, true), ['Thesis', 'chapter one'], 'archived, it keeps them');
  eq((await setTags('ada', p1.id, ['Thesis', 'chapter one', 'done'])).statusCode, 200, 'and can be tagged there');
  await send('PUT', `/api/projects/${p1.id}/listing`, 'ada', { opened: null });
  eq(await tagsOn('ada', p1.id), ['Thesis', 'chapter one', 'done'], 'unarchived, it has them');
  eq((await send('DELETE', `/api/projects/${p1.id}`, 'ada')).statusCode, 200, 'P1 goes to the trash');
  eq((await send('POST', `/api/projects/${p1.id}/restore`, 'ada')).statusCode, 200, 'and comes back');
  eq(await tagsOn('ada', p1.id), ['Thesis', 'chapter one', 'done'], 'with its tags');
  eq(await tagsOn('bob', p1.id), ['review'], 'and Bob with his');

  // ---- rename and delete everywhere, for one person ----
  await setTags('bob', p1.id, ['Thesis']);
  res = await send('POST', '/api/project-tags/rename', 'ada', { from: 'thesis', to: 'PhD' });
  eq([res.statusCode, res.json().changed], [200, 2], 'Ada renames Thesis on both her projects');
  eq(await tagsOn('ada', p1.id), ['PhD', 'chapter one', 'done'], 'P1 has the new name in its place');
  eq(await tagsOn('ada', p2.id), ['PhD', 'funding'], 'and so has P2');
  eq(await tagsOn('bob', p1.id), ['Thesis'], 'Bob\'s tag of the same name is his and stays');
  eq((await send('POST', '/api/project-tags/rename', 'ada', { from: 'funding', to: 'x'.repeat(41) })).statusCode, 400, 'a new name that is too long is refused');
  res = await send('POST', '/api/project-tags/rename', 'ada', { from: 'phd', to: '' });
  eq(res.json().changed, 2, 'an empty new name removes the tag everywhere');
  eq(await tagsOn('ada', p2.id), ['funding'], 'P2 keeps the rest');
  eq((await send('POST', '/api/project-tags/rename', { authorization: `Bearer ${token}` }, { from: 'funding', to: 'x' })).statusCode, 403, 'an access token cannot rename');

  // ---- a purge takes them with the project ----
  await send('DELETE', `/api/projects/${p1.id}?permanent=1`, 'ada');
  check((await db().getProjectOpen(people.ada.user.id, p1.id)) === null, 'Ada\'s row of the purged project is gone');
  check((await db().getProjectOpen(people.bob.user.id, p1.id)) === null, 'and Bob\'s');
  console.log('✓ project tags: normalizing, privacy, archive, trash, rename and purge');
} finally {
  await closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
