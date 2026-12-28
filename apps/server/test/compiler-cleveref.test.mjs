/**
 * The image build's mend for cleveref (apps/compiler/cleveref-names.sh), tested
 * as compiler-thmtools.test.mjs tests the one for thmtools: a stand-in for
 * pdflatex decides from the file whether the fault is there.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const script = fileURLToPath(new URL('../../compiler/cleveref-names.sh', import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cleveref-'));
const sty = path.join(root, 'cleveref.sty');
const bin = path.join(root, 'bin');
fs.mkdirSync(bin);
const program = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
program('kpsewhich', `echo '${sty}'`);

// cleveref 0.21.4, the lines the change goes by.
const V0214 = String.raw`\ProvidesPackage{cleveref}
 [\packagedate\space v\packageversion\space Intelligent cross-referencing]
\@ifpackageloaded{amsthm}{%
  \let\@xnthm\cref@old@xnthm%
}{}%  end of \@ifpackageloaded{amsthm}
`;
// Only a warning: pdflatex itself ends well.
const FAULT = "echo \"LaTeX Warning: cref reference format for label type \\`claim' undefined\"";

function run(text, pdflatex) {
  fs.writeFileSync(sty, text);
  program('pdflatex', pdflatex);
  const r = spawnSync('sh', [script], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }, encoding: 'utf8' });
  return { status: r.status, said: r.stdout + r.stderr, after: fs.readFileSync(sty, 'utf8') };
}

try {
  const mended = run(V0214, `grep -q AddToHookNext '${sty}' && exit 0\n${FAULT}`);
  eq(mended.status, 0, 'the fault is mended');
  const added = mended.after.split('\n').filter((line) => /% Aldine$|^%% /.test(line));
  eq(mended.after.split('\n').filter((line) => !added.includes(line)).join('\n'), V0214, 'every line that was there stays, the version firstaid compares included');
  check(added.some((line) => line.includes('Changed by Aldine')) && added.some((line) => line.includes(String.raw`\PackageInfo`)), 'the file and the log say that it was changed');

  const upstream = run(V0214, 'exit 0');
  eq(upstream.status, 0, 'a cleveref that works passes');
  eq(upstream.after, V0214, 'and stays as it is');
  check(/can go from the Dockerfile/.test(upstream.said), 'and the build says that the step is no longer needed');

  const other = run(V0214, "echo '! LaTeX Error: File cleveref.sty not found.'; exit 1");
  check(other.status !== 0, 'another error fails the build');
  eq(other.after, V0214, 'without a change');

  const rewritten = run('% a cleveref with other lines\n', FAULT);
  check(rewritten.status !== 0, 'a cleveref the change does not fit fails the build');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
console.log('compiler-cleveref: ok');
