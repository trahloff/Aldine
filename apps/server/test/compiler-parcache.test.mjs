/**
 * biber's extraction cache (apps/compiler/parcache.js): each typeset gets a
 * fresh private directory linked to the image's read-only copy, never one
 * another typeset or user left behind, and it is gone once the typeset ends.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const require = createRequire(import.meta.url);
const { open, close, probe } = require('../../compiler/parcache.js');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'parcache-'));
const shared = path.join(root, 'shared');
const base = path.join(root, 'tmp');
fs.mkdirSync(path.join(shared, 'inc'), { recursive: true });
fs.mkdirSync(base);
fs.writeFileSync(path.join(shared, '_CANARY_.txt'), 'x');
fs.writeFileSync(path.join(shared, 'abc.so'), 'so');
fs.writeFileSync(path.join(shared, 'inc.lock'), '');
fs.chmodSync(path.join(shared, 'inc.lock'), 0o444);
fs.chmodSync(shared, 0o555);

// What another typeset or user may have left under the names open() uses.
const planted = path.join(root, 'planted');
fs.mkdirSync(planted, { mode: 0o777 });
for (const name of ['aldine-par-', 'aldine-par-aaaaaa', 'aldine-par-000000']) fs.symlinkSync(planted, path.join(base, name));

try {
  const a = open(shared, base);
  const b = open(shared, base);
  check(a !== b, 'each typeset gets its own directory');
  for (const dir of [a, b]) {
    const st = fs.lstatSync(dir);
    check(st.isDirectory() && !st.isSymbolicLink(), `${dir} is a real directory, not a planted link`);
    check(path.dirname(dir) === base && !fs.readdirSync(base).filter((n) => fs.lstatSync(path.join(base, n)).isSymbolicLink()).includes(path.basename(dir)), 'and not one of the planted names');
    eq(st.mode & 0o777, 0o700, 'private to this user');
  }
  eq(fs.readlinkSync(path.join(a, 'abc.so')), path.join(shared, 'abc.so'), 'extracted files are links to the image copy');
  check(fs.statSync(path.join(a, 'inc')).isDirectory(), 'inc resolves to the extracted tree');
  check(!fs.existsSync(path.join(a, 'inc.lock')), 'inc.lock is not linked: biber creates its own');
  fs.writeFileSync(path.join(a, 'left-behind.so'), 'x');
  check(!fs.existsSync(path.join(b, 'left-behind.so')), 'what one typeset writes, the other does not see');

  close(a);
  close(b);
  check(!fs.existsSync(a) && !fs.existsSync(b), 'the directories are removed when the typesets end');
  eq(fs.readdirSync(shared).sort(), ['_CANARY_.txt', 'abc.so', 'inc', 'inc.lock'], 'the image copy is untouched');
  eq(fs.readdirSync(planted), [], 'nothing was written through a planted link');

  eq(probe(shared, base).available, true, '/health reports biber usable');
  const empty = path.join(root, 'empty');
  fs.mkdirSync(empty);
  const bad = probe(empty, base);
  check(!bad.available && /no extracted biber/.test(bad.error), `a copy without biber is reported: ${bad.error}`);
  check(!probe(shared, path.join(root, 'no-such-dir')).available, 'so is a temp dir that cannot be written');
  eq(probe('', base).available, true, 'no PAR_GLOBAL_TEMP (a checkout): biber keeps its own per-user cache');
  console.log('compiler-parcache: ok');
} finally {
  fs.chmodSync(shared, 0o755);
  fs.rmSync(root, { recursive: true, force: true });
}
