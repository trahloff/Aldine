/**
 * The list of tables on its whole way: from the compiler (tablelist.js) through
 * the server (readReport) to what the editor draws and writes. What the author
 * ticks must be what the compiler tells next time. Needs no TeX: the fixtures
 * hold PDF and record.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readReport } from '../src/accessible.ts';
import { headFile, headPlan, saidHead } from '../../web/src/access/questions.ts';
import { drawnCells, headInPdf, headOf, heardText, sameHead } from '../../web/src/access/tables.ts';
import { check, eq } from './assert.mjs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const { tag } = require(path.resolve(here, '../../compiler/access/tag.js'));
const fixture = (name) => path.join(here, 'fixtures/accessible', name);

/** The tables of a fixture as the compiler lists them and as the editor gets them, with `tex` for its source. */
const made = (name, tex = fs.readFileSync(path.join(fixture(name), 'main.tex'), 'utf8')) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tables-'));
  try {
    fs.writeFileSync(path.join(dir, 'main.tex'), tex);
    const { report } = tag({ pdf: fs.readFileSync(path.join(fixture(name), 'main.pdf')), record: fs.readFileSync(path.join(fixture(name), 'main.record')), dir, rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
    return { tex, sent: report.tables, tables: readReport(JSON.parse(JSON.stringify(report)), { 'main.tex': Buffer.from(tex) }).tables };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};

// ---- what is drawn is what the compiler found
for (const [name, least] of [['second-rows-of-heads', 20], ['upward', 5], ['spans-over-the-columns-below', 10], ['said-of-a-long-table', 1]]) {
  const { sent, tables } = made(name);
  eq(tables.map((t) => [t.line, t.cells, t.spans]), sent.map((t) => [t.line, t.cells, t.spans]), `${name}: the server drops nothing`);
  check(sent.flatMap((t) => t.spans).length >= least, `${name}: setup: has spans`);
  for (const t of tables) {
    const grid = drawnCells(t);
    const cells = [...new Set(grid.flat())];
    eq(cells.filter((c) => c.rows * c.columns > 1).map((c) => [c.row + 1, c.column + 1, c.rows, c.columns]), [...t.spans].sort((a, b) => a[0] - b[0] || a[1] - b[1]), `${name}, line ${t.line}: each span is drawn`);
    eq(cells.length, t.cells.flat().filter((c) => c !== null).length, `${name}, line ${t.line}: and each cell, once`);
    check(/^(A cell is heard as: |All cells )/.test(heardText(t, headInPdf(t))), `${name}, line ${t.line}: one is told`);
  }
}

// ---- an answer that is there is changed where it stands, and then told
const SAID = { 'table-said': 4, 'said-of-a-long-table': 1 };
for (const [name, count] of Object.entries(SAID)) {
  const { tex, tables } = made(name);
  const comments = (text) => text.split('\n').filter((l) => l.includes('!header')).length;
  const apply = (text, { changes }) => [...changes].sort((a, b) => b.from - a.from).reduce((t, c) => t.slice(0, c.from) + c.insert + t.slice(c.to), text);
  const said = tables.flatMap((t, i) => (t.said ? [i] : []));
  eq(said.length, count, `${name}: setup: tables that are said`);
  check(said.every((i) => tables[i].saidAt.source.includes('!header')), `${name}: each with the comment itself`);
  for (const i of said) {
    const t = tables[i];
    const at = saidHead(t.saidAt, undefined, false);
    eq(headFile(t, at), 'main.tex', `${name}, line ${t.line}: in its file`);
    for (const answer of ['row 2', 'column 2']) {
      const changed = apply(tex, headPlan(tex, t, answer, at));
      eq(changed.split('\n').flatMap((l, n) => (l === tex.split('\n')[n] ? [] : [[n + 1, l.trim()]])), [[t.saidAt.line, `% !header = ${answer}`]], `${name}, line ${t.line}: that line and no other`);
      const next = made(name, changed).tables;
      check(sameHead(headInPdf(next[i]), headOf(answer)), `${name}, line ${t.line}: the next PDF tells ${answer}`);
      eq(next.flatMap((x, n) => (n !== i && !sameHead(headInPdf(x), headInPdf(tables[n])) ? [x.line] : [])), [], `${name}, line ${t.line}: and the others as before`);
      // and once more, with the report from before
      const again = apply(changed, headPlan(changed, t, 'none', saidHead(t.saidAt, answer, false)));
      eq([again.split('\n')[t.saidAt.line - 1].trim(), comments(again)], ['% !header = none', comments(tex)], `${name}, line ${t.line}: changed twice, written once`);
    }
    eq(comments(apply(tex, headPlan(tex, t, null, at))), comments(tex) - 1, `${name}, line ${t.line}: taken out`);
  }
}

console.log('compiler-accessible-tables: ok');
