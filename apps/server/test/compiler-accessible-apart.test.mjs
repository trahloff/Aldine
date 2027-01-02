/**
 * Two formulas that differ must not be told with the same words: each formula
 * of the made-up papers (fixtures/accessible) is changed a little, a neighbour
 * is pulled into a fraction, a script, a root or under an accent, and its words
 * and its MathML have to change with it. Needs no TeX.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const access = path.resolve(here, '../../compiler/access');
const finishing = require(path.join(access, 'finish.js'));
const { finish } = finishing;
let last = null;
finishing.finish = (builder, placed, pdf) => { last = finish(builder, placed, pdf); return last; };
const { tag } = require(path.join(access, 'tag.js'));
const { each } = require(path.join(access, 'elements.js'));
const { speech } = require(path.join(access, 'speech.js'));
const { mathml } = require(path.join(access, 'mathml.js'));
const { readPaper } = require(path.join(access, 'paper.js'));

const isSign = (x) => !x || /^(mo|mspace|mtext)$/.test(x.type);
const row = (kids) => (kids.length === 1 ? kids[0] : { type: 'mrow', kids });
const partsOf = (x) => (x.type === 'mrow' && !x.said ? x.kids : [x]);
const with_ = (x, more) => row([...partsOf(x), ...more]);
const isAbove = (x) => /^m(sup|subsup)$/.test(x.type);
const raise = (x, more) => (x.type === 'msup' ? { ...x, script: with_(x.script, more) } : { ...x, high: with_(x.high, more) });
/** What may be changed at `x`, between `before` and what follows: [what stands there then, how many before and behind it takes]. */
const CHANGES = {
  'the next one into the denominator': (x, before, [next]) => x.type === 'mfrac' && !isSign(next) && [{ ...x, bottom: with_(x.bottom, [next]) }, 0, 1],
  'a sum into the denominator': (x, before, [sign, next]) => x.type === 'mfrac' && /^[+−]$/.test(sign?.text) && !isSign(next) && [{ ...x, bottom: with_(x.bottom, [sign, next]) }, 0, 2],
  'the one before into the numerator': (x, before) => x.type === 'mfrac' && !isSign(before) && [{ ...x, top: row([before, ...partsOf(x.top)]) }, 1, 0],
  'the next one into what is above': (x, before, [next]) => isAbove(x) && !isSign(next) && [raise(x, [next]), 0, 1],
  'a sum into what is above': (x, before, [sign, next]) => isAbove(x) && /^[+−]$/.test(sign?.text) && !isSign(next) && [raise(x, [sign, next]), 0, 2],
  'the next one into what is below': (x, before, [next]) => x.type === 'msub' && !isSign(next) && [{ ...x, script: with_(x.script, [next]) }, 0, 1],
  'a sum into what is below': (x, before, [sign, next]) => x.type === 'msub' && /^[+−=,]$/.test(sign?.text) && !isSign(next) && [{ ...x, script: with_(x.script, [sign, next]) }, 0, 2],
  'a power into the index': (x) => x.type === 'msubsup' && [{ type: 'msub', base: x.base, script: { type: 'msup', base: x.low, script: x.high } }, 0, 0],
  'the next one under the root': (x, before, [next]) => /^m(sqrt|root)$/.test(x.type) && !isSign(next) && [{ ...x, base: with_(x.base, [next]) }, 0, 1],
  'the one before under the accent': (x, before) => x.type === 'mover' && x.accent && !isSign(before) && [{ ...x, base: row([before, ...partsOf(x.base)]) }, 1, 0],
};

/** All trees that differ from `tree` by one of the changes: [what, tree]. */
function changed(tree) {
  const out = [];
  const visit = (x, put) => {
    if (!x) return;
    const kids = x.type === 'mrow' ? x.kids : [x];
    // units are told from their parts (unitwords.js): with other parts the words do not hold
    const { said: _, isUnits, ...rest } = x;
    const place = x.type === 'mrow' ? (list) => put({ ...(isUnits ? rest : x), kids: list }) : (list) => put(row(list));
    kids.forEach((k, i) => {
      for (const [what, change] of Object.entries(CHANGES)) {
        const made = change(k, kids[i - 1], kids.slice(i + 1));
        if (made) out.push([what, place([...kids.slice(0, i - made[1]), made[0], ...kids.slice(i + 1 + made[2])])]);
      }
      if (k !== x) visit(k, (y) => place([...kids.slice(0, i), y, ...kids.slice(i + 1)]));
    });
    for (const key of ['base', 'script', 'low', 'high', 'top', 'bottom']) if (x[key]) visit(x[key], (y) => put({ ...x, [key]: y }));
    x.rows?.forEach((cells, r) => cells.forEach((cell, c) => visit(cell, (y) => put({ ...x, rows: x.rows.map((list, i) => (i === r ? list.map((z, j) => (j === c ? y : z)) : list)) }))));
  };
  visit(tree, (y) => y);
  return out;
}

/** Whether two trees sound alike in a paper that has both: b_{-t} is told with an end where b_- stands, too. */
function areAlikeTogether(...trees) {
  const doc = trees.map((x) => { const tree = structuredClone(x); return { role: 'Formula', kids: [], tree, alt: speech(tree), mathml: mathml(tree, false), display: false }; });
  readPaper(doc);
  return doc[0].alt === doc[1].alt;
}

const papers = path.join(here, 'fixtures/accessible');
const counts = Object.fromEntries(Object.keys(CHANGES).map((what) => [what, 0]));
const alike = [];
const seen = new Set();
for (const name of fs.readdirSync(papers).filter((d) => fs.existsSync(path.join(papers, d, 'main.record')))) {
  tag({ pdf: fs.readFileSync(path.join(papers, name, 'main.pdf')), record: fs.readFileSync(path.join(papers, name, 'main.record')), dir: path.join(papers, name), rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
  each(last.doc, (x) => {
    if (x.role !== 'Formula' || !x.tree) return;
    // the words and the MathML of a tree leave notes in it
    const words = speech(structuredClone(x.tree));
    if (seen.has(words)) return;
    seen.add(words);
    const xml = mathml(structuredClone(x.tree), !!x.display);
    for (const [what, tree] of changed(x.tree)) {
      counts[what]++;
      if (speech(structuredClone(tree)) === words && areAlikeTogether(x.tree, tree)) alike.push(`${name}: ${what}: ${words}`);
      if (mathml(structuredClone(tree), !!x.display) === xml) alike.push(`${name}, MathML: ${what}: ${words}`);
    }
  });
}
eq(alike, [], 'formulas that are told alike and are not');
for (const [what, n] of Object.entries(counts)) check(n > 0, `there are formulas to try with: ${what}`);
