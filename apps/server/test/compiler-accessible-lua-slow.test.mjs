/**
 * A hostile paper must not make lua/record.js spend time that grows with the
 * square of its length. See tools/accessible/sanitize.md.
 */
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const { shares } = require(path.resolve(here, '../../compiler/access/lua/record.js'));
const { readRaised } = require(path.resolve(here, '../../compiler/access/place.js'));

// Computing time, not the clock: other tests run beside this one.
const timed = (fn) => { const t = process.cpuUsage(); const r = fn(); return [Math.round(process.cpuUsage(t).user / 1000), r]; };
// About a second at these sizes; without the bounds 45 and 18.
const BUDGET_MS = 4000;

// A page that is one long run of the same sign, none of which the marks have.
{
  const N = 60000;
  const pdf = Array.from({ length: N }, (_, i) => ({ meaning: '=', line: 0, part: 0, offset: i, code: 61, font: 0 }));
  const to = new Array(N).fill(-1);
  const [ms, r] = timed(() => shares(pdf, [], to));
  check(ms < BUDGET_MS, `isStroke on ${N} identical unmatched signs took ${ms} ms (budget ${BUDGET_MS})`);
  eq([r.placed, r.lost], [0, N], 'none of the strays is found or drawn');
}

// One sign of one font that stands for other letters in each of its places.
{
  const M = 17000;
  const pdf = [];
  const run = [];
  const to = [];
  const letter = (n) => String.fromCharCode(97 + (n % 26));
  for (let g = 0; g < M; g++) {
    const r0 = run.length;
    run.push({ meaning: 'x', moment: g, font: 0, code: 0 });
    pdf.push({ meaning: 'x', line: 0, part: 0, offset: pdf.length, code: 0, font: 0 }); to.push(r0);
    run.push({ meaning: '', moment: g, font: 7, code: 7 });
    const a = letter(g), b = letter(Math.floor(g / 26)), c = letter(Math.floor(g / 676));
    pdf.push({ meaning: a, line: 0, part: 0, offset: pdf.length, code: 1, font: 0 }); to.push(-1);
    pdf.push({ meaning: b, line: 0, part: 0, offset: pdf.length, code: 2, font: 0 }); to.push(-1);
    pdf.push({ meaning: c, line: 0, part: 0, offset: pdf.length, code: 2, font: 0 }); to.push(-1);
    run.push({ meaning: 'y', moment: g, font: 0, code: 0 });
    pdf.push({ meaning: 'y', line: 0, part: 0, offset: pdf.length, code: 3, font: 0 }); to.push(r0 + 2);
  }
  const [ms] = timed(() => shares(pdf, run, to));
  check(ms < BUDGET_MS, `findLigatures over ${M} one-key gaps took ${ms} ms (budget ${BUDGET_MS})`);
}

// a run of raised phonetic letters, each of which stands above the same one before them
{
  const N = 80000;
  const raised = Array.from({ length: N + 1 }, (_, i) => ({ kind: 'G', font: 0, text: 'h', x: i, size: i ? 7 : 10, y: i ? 4 : 0 }));
  const [ms] = timed(() => readRaised(raised, () => true));
  check(raised.filter((p) => p.text === 'ʰ').length === N, 'all of them are read as raised');
  check(ms < BUDGET_MS, `readRaised over ${N} letters took ${ms} ms (budget ${BUDGET_MS})`);
}

console.log('compiler-accessible-lua-slow: ok');
