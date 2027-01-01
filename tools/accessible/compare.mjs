// The formulas that two writers tell in two ways, over a list of papers.
//
//   node tools/accessible/compare.mjs BEFORE AFTER LIST [FROM STEP]
//
// BEFORE and AFTER are two folders `apps`. LIST is that of suspects.mjs: NAME DIR
// ROOT [BUILT] on each line. FROM and STEP take every STEP-th paper from the
// FROM-th on, so that some of these can run side by side.
//
// Run it against the version before and against the last release too: a rule for
// labels takes true powers in papers it was not made for, and only this shows it.
// "COUNT" says that a paper has more or fewer formulas than before.
import fs from 'node:fs';
import { createRequire } from 'node:module';

const [, , before, after, list, from = '0', step = '1'] = process.argv;
if (!list) { console.error('usage: compare.mjs BEFORE AFTER LIST [FROM STEP]'); process.exit(2); }
const lines = fs.readFileSync(list, 'utf8').split('\n').filter(Boolean).filter((_, i) => i % Number(step) === Number(from));
const writers = [before, after].map((apps) => {
  const require = createRequire(`${fs.realpathSync(apps)}/compiler/x.js`);
  return { tag: require('./access/tag.js').tag, each: require('./access/elements.js').each };
});
const FILES = [['P.pdf', 'P.record'], ['main.pdf', 'main.record'], ['pdf', 'record']];

function told({ tag, each }, line) {
  const [, dir, rootFile, built = dir] = line.split(/\s+/);
  const [pdf, record] = FILES.find((files) => files.every((file) => fs.existsSync(`${built}/${file}`))) || [];
  if (!pdf) return null;
  const all = [];
  const { web } = tag({ pdf: fs.readFileSync(`${built}/${pdf}`), record: fs.readFileSync(`${built}/${record}`), dir, rootFile, fonts: process.env.FONTS || '/nonexistent', glyphs: process.env.GLYPHS || null });
  each(web.doc, (x) => { if (x.role === 'Formula') all.push(x.alt); });
  return all;
}

let papers = 0;
for (const line of lines) {
  const name = line.split(/\s+/)[0];
  try {
    const [old, now] = writers.map((writer) => told(writer, line));
    if (!old) { console.log(`${name}: not built`); continue; }
    papers += 1;
    if (old.length !== now.length) { console.log(`${name} COUNT ${old.length} ${now.length}`); continue; }
    const seen = new Map();
    old.forEach((words, i) => { if (words !== now[i]) { const pair = `${words}\n      ${now[i]}`; seen.set(pair, (seen.get(pair) || 0) + 1); } });
    for (const [pair, times] of seen) console.log(`${name} ${times}x ${pair}`);
  } catch (error) { console.log(`${name}: ${error.message}`); }
}
console.log(`${papers} papers`);
