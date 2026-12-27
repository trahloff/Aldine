/**
 * A large revert runs beside everybody's live editing: it must not hold the
 * server up, and ends at a limit. The limits here are generous, for a busy
 * machine; what they catch is seconds, not milliseconds.
 */
import { createHash } from 'node:crypto';
import { check, eq } from './assert.mjs';

const { planRevertInWorker, REVERT_LIMITS, RevertLimitError } = await import('../src/revertWorker.ts');
const { namesIn, scan, sentencesOf, undoParts } = await import('../src/takeback.ts');

const texts = new Map();
const blob = (text) => { const oid = createHash('sha1').update(text).digest('hex'); texts.set(oid, text); return { mode: '100644', oid }; };
/** `versions`: the file before the first commit and after each; `now`: what a person made of the last. */
const source = (versions, now) => ({
  head: new Map([['main.tex', blob(now)]]), found: new Map([['main.tex', blob(versions[0])]]),
  commits: versions.slice(1).map((after, i) => ({ hash: `c${i}`, changes: [{ key: `c${i}`, from: 'main.tex', to: 'main.tex', before: blob(versions[i]), after: blob(after) }] })).reverse(),
  textOf: async (b) => texts.get(b.oid), renamedSince: async () => new Map(), whole: () => false,
});
/** How long it took and the longest time this thread was held up meanwhile. */
const measured = async (run) => {
  let last = performance.now(), held = 0;
  const t = setInterval(() => { const n = performance.now(); held = Math.max(held, n - last - 5); last = n; }, 5);
  const start = performance.now();
  const plan = await run().catch((err) => err);
  await new Promise((r) => setTimeout(r, 20));
  clearInterval(t);
  return { plan, ms: Math.round(performance.now() - start), held: Math.round(held) };
};
const report = (what, r) => { console.log(`revert-limits: ${what}: ${r.ms} ms, this thread held up ${r.held} ms`); check(r.held < 1000, `${what} does not hold the server up: ${r.held} ms`); return r.plan; };
const doc = (lines) => `\\documentclass{article}\n\\begin{document}\n${lines.join('\n')}\n\\end{document}\n`;

{
  const lines = Array.from({ length: 20_000 }, (_, i) => (i % 5 ? `Line ${i} of the text says something about sample ${i}.` : ''));
  const versions = [doc(lines)];
  for (let k = 0; k < 100; k++) { lines[k * 190 + 1] = lines[k * 190 + 1].replace('something', 'nothing new'); versions.push(doc(lines)); }
  const now = versions[100].replace('sample 191.', 'sample 191. Mine.');
  const plan = report('20,000 lines and 100 commits', await measured(() => planRevertInWorker(source(versions, now))));
  eq([plan.left, plan.files?.get('main.tex').text === versions[0].replace('sample 191.', 'sample 191. Mine.')], [[], true], 'and goes in full');
}
{
  // each commit adds a label and a reference to the one before
  const lines = Array.from({ length: 300 }, (_, i) => (i % 2 ? '' : `Line ${i} of the text.`)), versions = [doc(lines)];
  for (let k = 0; k < 60; k++) { lines[k * 4] = `Line ${k * 4} of the text. \\label{l${k}}${k ? ` See \\ref{l${k - 1}}.` : ''}`; versions.push(doc(lines)); }
  const now = versions[60].replace('\\label{l59}', '\\label{l59} Mine');
  const r = await measured(() => planRevertInWorker(source(versions, now)));
  const plan = report('60 commits that need each other', r);
  check(plan.left?.length === 60 && !plan.files.size, `all of them stay: ${plan.left?.length ?? plan}`);
  check(r.ms < 8000, `without starting over for each: ${r.ms} ms`);
}
{
  for (const piece of ['a \\label [ ', '\\cite [', '\\ref [', '\\input[', '\\bibitem[', '\\newtheorem[', '\\label', '\\begin {', '@a{', '\\ref{a}{', '{', '[', '$', ' ', '\n', '\\', '%', 'ref', 'label=', '\\def ', 'a. ', '\\\\', '\\verb|', '\\url{']) {
    const text = piece.repeat(80_000), start = performance.now();
    namesIn(text); scan(text); sentencesOf(text); namesIn(`\\${text}`); namesIn(`\\label${text}x`); undoParts(`${text}a b`, `${text}c`);
    const ms = Math.round(performance.now() - start);
    check(ms < 5000, `${JSON.stringify(piece)} 80,000 times is read in time: ${ms} ms`);
    if (ms > 500) console.log(`revert-limits: ${JSON.stringify(piece)}: ${ms} ms`);
  }
}
{
  const { ms } = REVERT_LIMITS;
  REVERT_LIMITS.ms = 1;
  const before = doc(Array.from({ length: 5000 }, (_, i) => `Line ${i}.`));
  const r = await measured(() => planRevertInWorker(source([before, before.replace('Line 7.', 'Row 7.')], before.replace('Line 7.', 'Row 7. Mine.'))));
  REVERT_LIMITS.ms = ms;
  check(r.plan instanceof RevertLimitError && r.plan.message === 'took too long', `it ends at the limit: ${r.plan}`);
}
console.log('revert-limits: all assertions passed');
process.exit(0);
