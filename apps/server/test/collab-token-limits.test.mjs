/**
 * An access token on the collab socket has the limits it has over REST and
 * MCP: its project scope, and no writes to the files that record a person's
 * own marks (references.verified, submission.checked). Such a socket opens
 * those documents read-only; a session opens them as usual. Real hooks on a
 * throwaway datastore.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-collab-token-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS']) delete process.env[k];

const { initDb, closeDb } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const store = await import('../src/store.ts');
const collab = await import('../src/collab.ts');
const { VERIFIED_FILE } = await import('../src/refcheck.ts');
const { MARKS_FILE } = await import('../src/presubmission-marks.ts');

try {
  const owner = await auth.register('owner@example.com', 'password123', 'Owner');
  const meta = await store.createProject('Paper', { 'main.tex': 'x\n', [VERIFIED_FILE]: '', [MARKS_FILE]: '' }, owner.id);
  const other = await store.createProject('Other', { 'main.tex': 'y\n' }, owner.id);
  const { token } = await auth.createAccessToken(owner.id, 'agent', null, null);
  const { token: scoped } = await auth.createAccessToken(owner.id, 'scoped', [other.id], null);
  const cookie = `${auth.COOKIE}=${await auth.createSession(owner.id)}`;

  const open = async (headers, file, projectId = meta.id) => {
    const connection = { readOnly: false };
    await collab.hocuspocus.configuration.onAuthenticate({ documentName: collab.docName(projectId, 'main', file), requestHeaders: headers, connection });
    return connection.readOnly;
  };
  const bearer = { authorization: `Bearer ${token}` };

  eq(await open(bearer, 'main.tex'), false, 'a token edits an ordinary file');
  eq(await open(bearer, VERIFIED_FILE), true, `a token opens ${VERIFIED_FILE} read-only`);
  eq(await open(bearer, MARKS_FILE), true, `a token opens ${MARKS_FILE} read-only`);
  eq(await open(bearer, `sub/${VERIFIED_FILE}`), false, 'only the project-root marks files are marks');
  eq(await open({ cookie }, VERIFIED_FILE), false, `a person's session edits ${VERIFIED_FILE}`);
  eq(await open({ cookie }, MARKS_FILE), false, `and ${MARKS_FILE}`);

  let refused = false;
  try { await open({ authorization: `Bearer ${scoped}` }, 'main.tex'); } catch { refused = true; }
  check(refused, 'a token scoped to another project is refused');
  eq(await open({ authorization: `Bearer ${scoped}` }, 'main.tex', other.id), false, 'and connects to its own project');

  console.log('collab token limits: ALL PASSED');
} finally {
  await closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
}
