/**
 * The thread that reads a run's sources for its errors: it finds the project's
 * files as a typeset does, reads none outside the project, and whatever
 * happens in it the rows come back.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const { explained, EXPLAIN_LIMITS } = await import('../src/explainrun.ts');
const { MISSING_DOLLAR } = await import('../src/texcause.ts');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-explain-'));
const dir = path.join(tmp, 'project');
const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true }); fs.writeFileSync(path.join(tmp, rel), text); };
const missing = (file) => ({ type: 'error', file, line: 1, message: 'Missing $ inserted.', near: { before: 'The stop_', after: 'day' } });
const ended = { type: 'error', file: 'main.tex', line: 3, message: 'File ended while scanning use of \\textbf .', runaway: '{ten years to' };
try {
  write('project/main.tex', '\\begin{document}\n\\input{sections/a}\n\\input{linked}\n\\end{document}\n');
  write('project/sections/a.tex', 'The stop_day.\n\nWe found that 40% of the platform is dark.\n');
  write('project/b.tex', 'They need \\textbf{ten years to grow.\n');
  write('project/.aldine-out/b.tex', 'They need \\textbf{ten years to grow.\n');
  write('outside/linked.tex', 'The stop_day.\n\nWe found that 50% of the platform is dark.\n');
  fs.symlinkSync(path.join(tmp, 'outside/linked.tex'), path.join(dir, 'linked.tex'));

  const rows = await explained(dir, 'main.tex', [missing('sections/a.tex'), ended]);
  check(rows[0].hint.includes('write stop\\_day'), `the source of an input file: ${rows[0].hint}`);
  eq([rows[1].file, rows[1].line], ['b.tex', 1], 'a file nobody named, found in the project and not in its output');
  eq(rows.slice(2).map((r) => [r.file, r.line]), [['sections/a.tex', 3]], 'text behind a %, but none of a file outside');
  for (const out of ['linked.tex', '../outside/linked.tex']) eq((await explained(dir, 'main.tex', [missing(out)]))[0].hint, MISSING_DOLLAR, `${out} is not read`);

  // whatever goes wrong
  const plain = async (what, errors, where = dir) => {
    const got = await explained(where, 'main.tex', errors);
    eq(got.map((r) => Object.keys(r).filter((k) => ['near', 'runaway'].includes(k))), errors.map(() => []), `${what}: no clue is passed on`);
    return got.map((r) => r.hint);
  };
  eq(await plain('an error in it', [{ ...missing('sections/a.tex'), near: {} }]), [MISSING_DOLLAR], 'an error in it');
  const [brace] = await plain('no project', [ended], path.join(tmp, 'nowhere'));
  check(/^A \{ is never closed.* a percent sign is written \\%\.$/.test(brace), `no project: ${brace}`);
  // what cannot be handed to a thread makes its constructor throw, as a system without a free thread does
  eq(await plain('no thread', [{ ...missing('sections/a.tex'), near: () => {} }]), [MISSING_DOLLAR], 'no thread');
  EXPLAIN_LIMITS.startMs = 1;
  eq(await plain('no time to start', [missing('sections/a.tex')]), [MISSING_DOLLAR], 'no time to start');
  EXPLAIN_LIMITS.startMs = 3000;
  EXPLAIN_LIMITS.heapMb = 8;
  write('project/main.tex', `\\begin{document}\n${'x y\n'.repeat(1_000_000)}`);
  eq(await plain('no memory', [missing('main.tex')]), [MISSING_DOLLAR], 'no memory');
  console.log('explain-run: ok');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
