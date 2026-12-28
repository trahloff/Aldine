/**
 * The image build's mend for thmtools (apps/compiler/thmtools-sibling.sh): it
 * changes the file only while the fault is there, leaves a thmtools that works
 * alone, and fails the build when it cannot help. A stand-in for pdflatex
 * decides from the file whether the fault is there; that the real one typesets
 * such papers is scripts/smoke-compiler.mjs's part.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const script = fileURLToPath(new URL('../../compiler/thmtools-sibling.sh', import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'thmtools-'));
const sty = path.join(root, 'thm-autoref.sty');
const bin = path.join(root, 'bin');
fs.mkdirSync(bin);
const program = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
program('kpsewhich', `echo '${sty}'`);

// thmtools 0.76, the part that matters.
const V76 = String.raw`\NeedsTeXFormat {LaTeX2e}
\ProvidesPackage {thm-autoref}[2023/05/04 v0.76]
\newcommand\thmt@autorefsetup{%
  \ifthmt@hassibling
    \@counteralias{\thmt@envname}{\thmt@sibling}%
    \@xa\def\@xa\thmt@autoreffix\@xa{%
      \@xa\global\@xa\let\csname the\thmt@envname\@xa\endcsname
        \csname the\thmt@sibling\endcsname
      \def\thmt@autoreffix{}%
    }%
    \protected@edef\thmt@sibling{\thmt@envname}%
  \fi
}
`;
const FAULT = "printf '%s\\n' '! LaTeX Error: Command \\c@claim already defined.'; exit 1";

function run(text, pdflatex) {
  fs.writeFileSync(sty, text);
  program('pdflatex', pdflatex);
  const r = spawnSync('sh', [script], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }, encoding: 'utf8' });
  return { status: r.status, said: r.stdout + r.stderr, after: fs.readFileSync(sty, 'utf8') };
}

try {
  const mended = run(V76, `grep -q gobbletwo '${sty}' && exit 0\n${FAULT}`);
  eq(mended.status, 0, 'the fault is mended');
  eq(mended.after, V76
    .replace(String.raw`\ProvidesPackage {thm-autoref}[2023/05/04 v0.76]`, String.raw`%% Changed by Aldine: the lines marked "Aldine" were added, so that theorems
%% sharing a counter work with LaTeX 2026-06-01. The unchanged file:
%% https://ctan.org/pkg/thmtools
\ProvidesPackage {thm-autoref}[2023/05/04 v0.76 (changed by Aldine)]`)
    .replace(String.raw`{\thmt@sibling}%`, String.raw`{\thmt@sibling}%
    \let\thmt@newcounteralias\newcounteralias % Aldine
    \let\newcounteralias\@gobbletwo % Aldine`)
    .replace(String.raw`      \def\thmt@autoreffix{}%`, String.raw`      \let\newcounteralias\thmt@newcounteralias % Aldine
      \def\thmt@autoreffix{}%`), 'only the marked lines are new');

  const upstream = run(V76, 'exit 0');
  eq(upstream.status, 0, 'a thmtools that works passes');
  eq(upstream.after, V76, 'and stays as it is');
  check(/can go from the Dockerfile/.test(upstream.said), 'and the build says that the step is no longer needed');

  const other = run(V76, "echo '! LaTeX Error: File thmtools.sty not found.'; exit 1");
  check(other.status !== 0, 'another error fails the build');
  eq(other.after, V76, 'without a change');

  const rewritten = run('% a thmtools with other lines\n', FAULT);
  check(rewritten.status !== 0, 'a thmtools the change does not fit fails the build');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
console.log('compiler-thmtools: ok');
