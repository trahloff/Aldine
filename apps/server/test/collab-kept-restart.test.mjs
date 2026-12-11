/**
 * A deleted file's doc state outlives a server restart (#489). A folder is
 * deleted through the real route while a tab holds one of its docs; a new
 * server process on the same DATA_DIR and META_DIR then gets the file back
 * (as Undo's revert does) and loads its doc. The tab's copy merges into it
 * without doubling the text. Control: with the kept state removed, the same
 * restore reseeds from text and the merge doubles it, which is the bug the
 * kept state exists to prevent.
 *
 * Phase 2 runs in a child process (this file with KEPT_PHASE=restore), so
 * nothing in memory carries over.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as Y from 'yjs';
import { check, eq } from './assert.mjs';

const restoring = process.env.KEPT_PHASE === 'restore';
const tmp = restoring ? process.env.KEPT_TMP : fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-kept-restart-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_AUTOCOMMIT_MS = '600000';
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN', 'REMOTE_PROVIDERS']) delete process.env[k];

const { initDb } = await import('../src/db/index.ts');
await initDb();
const store = await import('../src/store.ts');
const collab = await import('../src/collab.ts');

const FILE = 'chapters/einführung.tex';

if (restoring) {
  // the revert writes the file back and refreshes the branch's docs
  const id = process.env.KEPT_PROJECT;
  store.writeFile(id, 'main', FILE, process.env.KEPT_CONTENT);
  collab.refreshBranchDocsFromDisk(id, 'main', [FILE]);
  const conn = await collab.hocuspocus.openDirectConnection(collab.docName(id, 'main', FILE), {});
  process.stdout.write(`STATE:${Buffer.from(Y.encodeStateAsUpdate(conn.document)).toString('base64')}\n`);
  await conn.disconnect();
  process.exit(0);
}

const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;
const app = Fastify();
await registerRoutes(app);
await app.ready();

const CONTENT = 'Erster Absatz.\n';
const p = await store.createProject('Kept restart', { 'main.tex': '\\documentclass{article}\n', [FILE]: CONTENT, 'chapters/two.tex': 'two\n' });
const id = p.id;
const name = collab.docName(id, 'main', FILE);

/** A server process that has never seen the deletion restores the file and loads its doc. */
function restoreInNewProcess(content) {
  const tsx = fileURLToPath(import.meta.resolve('tsx/cli'));
  const r = spawnSync(process.execPath, [tsx, fileURLToPath(import.meta.url)], {
    env: { ...process.env, KEPT_PHASE: 'restore', KEPT_TMP: tmp, KEPT_PROJECT: id, KEPT_CONTENT: content },
    encoding: 'utf8',
    timeout: 60_000,
  });
  const line = r.stdout.split('\n').find((l) => l.startsWith('STATE:'));
  check(r.status === 0 && line, `the restoring process ran: ${r.stderr}`);
  return Buffer.from(line.slice(6), 'base64');
}
const merged = (tabState, serverState) => {
  const d = new Y.Doc();
  Y.applyUpdate(d, serverState);
  Y.applyUpdate(d, tabState);
  return d.getText('content').toString();
};

try {
  // a tab edits the file: its doc carries operations no text reseed reproduces
  const conn = await collab.hocuspocus.openDirectConnection(name, {});
  await conn.transact((doc) => doc.getText('content').insert(doc.getText('content').length, 'Getippt.\n'));
  collab.flushBranchDocs(id, 'main');
  const tab = Y.encodeStateAsUpdate(conn.document);
  const typed = CONTENT + 'Getippt.\n';

  const del = await app.inject({ method: 'DELETE', url: `/api/projects/${id}/file?branch=main&path=chapters` });
  eq(del.statusCode, 200, 'the folder is deleted');
  await conn.disconnect();
  check(!fs.existsSync(path.join(store.branchDir(id, 'main'), FILE)), 'setup: the file is gone');
  const keptRoot = path.join(process.env.META_DIR, 'kept-docs', id);
  check(fs.existsSync(keptRoot), 'the deleted docs\' states are kept under META_DIR');
  const dataFiles = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) walk(path.join(d, e.name)); else dataFiles.push(e.name); } };
  walk(process.env.DATA_DIR);
  check(!dataFiles.some((f) => f.endsWith('.ybin')), 'and nothing of them under DATA_DIR');

  // ---- after a restart, the restore loads the doc the tab knows ----
  const restored = restoreInNewProcess(typed);
  eq(merged(tab, restored), typed, 'the tab merges into the restored doc without doubling the text');

  // ---- control: without the kept state the reseed doubles it ----
  store.deleteFile(id, 'main', FILE);
  collab.evictDoc(id, 'main', FILE);
  fs.rmSync(keptRoot, { recursive: true, force: true });
  const reseeded = restoreInNewProcess(typed);
  eq(merged(tab, reseeded), typed + typed, 'control: reseeded from text, the same merge doubles it');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('collab-kept-restart: ok');
process.exit(0);
