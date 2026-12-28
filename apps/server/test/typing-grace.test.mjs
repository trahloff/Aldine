/**
 * ALDINE_MCP_TYPING_GRACE_MS: 0 turns off the guard that holds an agent's edit
 * back where a person types. Compose passes a blank for a setting nobody made,
 * which has to stay the default. The setting is read at import, so each value
 * gets a process of its own with a person typing in an open document.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const self = fileURLToPath(import.meta.url);

if (process.argv[2] === 'run') {
  const Y = await import('yjs');
  const { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } = await import('y-protocols/awareness');
  const { initDb } = await import('../src/db/index.ts');
  await initDb();
  const store = await import('../src/store.ts');
  const collab = await import('../src/collab.ts');
  const p = await store.createProject('P');
  const conn = await collab.hocuspocus.openDirectConnection(collab.docName(p.id, 'main', 'main.tex'), {});
  const doc = conn.document;
  const ben = new Y.Doc();
  Y.applyUpdate(ben, Y.encodeStateAsUpdate(doc));
  ben.getText('content').insert(0, 'typed');
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(ben, Y.encodeStateVector(doc)), { from: 'Ben' });
  const pane = new Awareness(ben);
  const caret = Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(doc.getText('content'), 5));
  pane.setLocalState({ user: { name: 'Ben' }, cursor: { anchor: caret, head: caret } });
  applyAwarenessUpdate(doc.awareness, encodeAwarenessUpdate(pane, [pane.clientID]), 'test');
  await new Promise((r) => setTimeout(r, 30));
  console.log(`OUT ${JSON.stringify([collab.TYPING_GRACE_MS, collab.peopleEditingRanges(p.id, 'main', 'main.tex', [{ from: 0, to: 5 }]).map((b) => b.names)])}`);
  process.exit(0);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-typing-grace-'));
const run = (value) => {
  const dir = fs.mkdtempSync(path.join(root, 'run-'));
  const env = { ...process.env, DATA_DIR: path.join(dir, 'data'), META_DIR: path.join(dir, 'meta'), CACHE_DIR: path.join(dir, 'cache'), ALDINE_MCP_TYPING_GRACE_MS: value };
  for (const k of ['DATABASE_URL', 'REDIS_URL', 'AUTH_ENABLED']) delete env[k];
  const r = spawnSync(process.execPath, [...process.execArgv, self, 'run'], { encoding: 'utf8', env });
  const line = r.stdout.split('\n').find((l) => l.startsWith('OUT '));
  check(line, `${JSON.stringify(value)}: the run answered\n${(r.stdout + r.stderr).slice(-2000)}`);
  return JSON.parse(line.slice(4));
};
eq(run(''), [8000, [['Ben']]], 'blank is the default, and typing holds an edit back');
eq(run('0'), [0, []], '0 turns the guard off: typing holds nothing back');

const { typingGraceMs } = await import('../src/collab.ts');
eq([undefined, ' ', '0', ' 0 ', '2500', '-1', 'soon'].map((v) => typingGraceMs(v ?? '')), [8000, 8000, 0, 0, 2500, 0, 8000], 'what a value means');

fs.rmSync(root, { recursive: true, force: true });
console.log('typing grace: ALL PASSED');
process.exit(0);
