/**
 * A .tex whose name the compiler refuses never becomes the main document on
 * its own (project creation, adoption on typeset), and a project whose main
 * document already has such a name, or whose only .tex does, gets an error
 * that says to rename it, before anything is sent to the compiler.
 *
 * Env must be set before any src import.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-root-refused-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
// Nothing listens here: reaching the compiler would fail differently.
process.env.COMPILER_URL = 'http://127.0.0.1:9';
delete process.env.AUTH_ENABLED;
delete process.env.DATABASE_URL;
delete process.env.REDIS_URL;

const DOC = '\\documentclass{article}\n\\begin{document}\nx\n\\end{document}\n';
const error = async (p) => { try { await p; return ''; } catch (e) { return String(e.message); } };

try {
  const { initDb } = await import('../src/db/index.ts');
  await initDb();
  const store = await import('../src/store.ts');
  const { detectRoot } = await import('../src/root.ts');
  const { compileProject } = await import('../src/compile.ts');

  const bad = '`touch pwned`.tex';
  const only = await store.createProject('Only refused', { [bad]: DOC });
  eq(only.rootFile, '', 'creation does not adopt a refused name');
  eq(detectRoot(only.id, 'main'), '', 'detectRoot skips it');
  const err = await error(compileProject(only.id, 'main'));
  check(err.startsWith(`Rename the main document: ${bad} cannot be typeset`), `typesetting says to rename it (got ${JSON.stringify(err)})`);

  const mixed = await store.createProject('Mixed', { [bad]: DOC, 'paper.tex': DOC });
  eq(mixed.rootFile, 'paper.tex', 'creation picks the acceptable .tex');
  eq(detectRoot(mixed.id, 'main'), 'paper.tex', 'detectRoot picks the acceptable .tex');

  // A project whose main document was named before the rule existed.
  const old = await store.createProject('Old', { 'main.tex': DOC, [bad]: DOC });
  await store.writeMeta({ ...(await store.readMeta(old.id)), rootFile: bad });
  const oldErr = await error(compileProject(old.id, 'main'));
  eq(oldErr, 'Rename the main document: its name can only use letters, digits, spaces and . _ + @ = , ( ) [ ] \' -', 'an existing refused main document gets the rename message, not a crash');

  eq(fs.readdirSync(store.repoDir(old.id)).filter((f) => f.startsWith('pwned')), [], 'nothing ran');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('root-refused-name: ok');
process.exit(0);
