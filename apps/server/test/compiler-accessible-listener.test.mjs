// The signs that make MathCAT say what it leaves out of a formula: each case was heard with MathCAT 0.7.8.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const access = path.join(here, '../../compiler/access');
const { forTheEar } = require(path.join(access, 'listener.js'));
const { tag } = require(path.join(access, 'tag.js'));
const { LANGUAGES, forListener } = require(path.join(access, 'tongue.js'));

const leaf = (type, text) => `<m${type}>${text}</m${type}>`;
const held = (inside, [open, close] = '()') => `<mrow>${leaf('o', open)}${inside}${leaf('o', close)}</mrow>`;
const kept = (inside, [open, close] = '()') => `<mrow intent="_($open,$held,$shut)"><mo arg="open">${open}</mo>${inside.replace(/^<[a-z]+/, '$& arg="held"')}<mo arg="shut">${close}</mo></mrow>`;
const row = (...kids) => `<mrow>${kids.join('')}</mrow>`;
const both = (type) => (a, b, marks = '') => `<m${type}${marks}>${a}${b}</m${type}>`;
const [sub, sup, over] = ['sub', 'sup', 'over'].map(both);
const [Z, OF] = ['<mo>\u2063</mo>', '<mo>\u2061</mo>'];
const [n, x, k, f, one, two] = [leaf('i', 'n'), leaf('i', 'x'), leaf('i', 'k'), leaf('i', 'f'), leaf('n', 1), leaf('n', 2)];
const nx = row(n, x);
const pair = row(x, leaf('o', ','), k);
const [equals, minus] = [leaf('o', '='), leaf('o', '−')];
const hat = over(f, leaf('o', '^'));
const ours = ' intent="_($b,_superscript,$h)"';

const STAYS = 'as it is';
const CASES = [
  // [what, formula, with an English MathCAT, with another one if that differs]
  ['f(x), "f of x"', f + held(x), STAYS],
  ['f(x, k)', f + held(pair), STAYS],
  ['n(x − 1), a product', n + held(row(x, minus, one)), STAYS],
  ['(nx)!, "n x factorial"', held(nx) + leaf('o', '!'), kept(nx) + leaf('o', '!')],
  ['1/(nx), "1 divided by n x"', one + leaf('o', '/') + held(nx), one + leaf('o', '/') + kept(nx)],
  ['(nx)^k, "n x to the k"', sup(held(nx), k), sup(kept(nx), k)],
  ['(nx)² keeps them', sup(held(nx), two), STAYS],
  ['n = (x), "n is equal to x"', n + equals + held(x), n + equals + kept(x)],
  ['n[x], "n of x"', n + held(x, '[]'), n + kept(x, '[]')],
  ['E[x], "E of x"', leaf('i', '𝔼') + held(x, '[]'), STAYS, leaf('i', '𝔼') + kept(x, '[]')],
  ['n[x, k], an interval or a list', n + held(pair, '[]'), STAYS],
  ['x^{(k)}, "x superscript k"', sup(x, held(k), ours), sup(x, kept(k), ours)],
  ['x^{(nx)}: no third part of a script', sup(x, held(nx), ours), sup(x, kept(nx), ours)],
  ['x_n^{(x, k)}: none either', sup(sub(x, n), held(pair), ours), STAYS],
  ['x^{(k)} without words of ours', sup(x, held(k)), STAYS, sup(x, kept(k))],
  ['1_n(x), "1 sub n times x"', sub(one, n) + held(x), sub(one, n) + OF + held(x)],
  ['the hat of f, of x and k, "times"', hat + held(pair), hat + OF + held(pair)],
  ['f_n(f_k, x), "times"', sub(f, n) + held(row(sub(f, k), leaf('o', ','), x)), sub(f, n) + OF + held(row(sub(f, k), leaf('o', ','), x))],
  ['f_n(f_k(x))', sub(f, n) + held(row(sub(f, k), held(x))), sub(f, n) + OF + held(row(sub(f, k), held(x))), sub(f, n) + OF + held(row(sub(f, k), OF, held(x)))],
  ['x_n(x_n − 1), a product', sub(x, n) + held(row(sub(x, n), minus, one)), STAYS],
  ['(kn)(x, k), "times"', held(nx) + held(pair), kept(nx) + OF + held(pair)],
  ['(x, k)(x, k), a product', held(pair) + held(pair), STAYS],
  ['n(x, k)², "n times"', n + sup(held(pair), two), n + sup(kept(pair), two)],
  ['n[x]², "n times"', n + sup(held(x, '[]'), two), n + sup(kept(x, '[]'), two)],
  ['1_n(x²)', sub(one, n) + held(sup(x, two)), sub(one, n) + OF + held(sup(x, two))],
  ['n(−1)^k, which may be a product', n + sup(held(row(minus, one)), k), STAYS, n + sup(kept(row(minus, one)), k)],
  ['f(nx)k, "f of n x k"', f + held(nx) + k, f + kept(nx) + k],
  ['n(nx)k, "n times n x times k"', n + held(nx) + k, n + kept(nx) + k],
  ['1_n(nx)k', sub(one, n) + held(nx) + k, sub(one, n) + OF + kept(nx) + k],
  ['sgn(nx)k, "sgn of n x k"', leaf('i', 'sgn') + held(nx) + k, leaf('i', 'sgn') + kept(nx) + k],
  ['f(nx)', f + held(nx), STAYS, f + kept(nx)],
  ['n(x)[1], "times"', n + held(x) + held(one, '[]'), n + held(x) + kept(one, '[]'), n + held(x) + Z + kept(one, '[]')],
  ['{n + x}k, a set for others', held(row(n, leaf('o', '+'), x), '{}') + k, STAYS, kept(row(n, leaf('o', '+'), x), '{}') + k],
  ['a set', held(row(n, leaf('o', '+'), x), '{}') + equals, STAYS],
  ['a binomial', n + equals + held(`<mfrac linethickness="0">${n}${k}</mfrac>`), STAYS],
  ['a matrix', n + equals + held(`<mtable><mtr><mtd>${n}</mtd></mtr></mtable>`), STAYS],
  ['what has its sign', n + equals + held(Z + x), STAYS],
  ['n(x, k)² in a script', sup(n, row(k, sup(held(pair), two))), sup(n, row(k, sup(kept(pair), two)))],
  ['[x²n]', n + held(row(sup(x, two), n), '[]'), STAYS, n + kept(row(sup(x, two), n), '[]')],
  ['a separator before brackets with words, in a script', sup(n, row(k, Z + kept(x))), sup(n, row(k, kept(x)))],
  ['several parts in brackets that are no row', n + equals + held(n + x), n + equals + kept(nx)],
];
const PARTS = { msup: 2, msub: 2, mover: 2, munder: 2, mfrac: 2, mroot: 2, msubsup: 3, munderover: 3 };
/** Elements that have more or fewer parts than they may. */
function misbuilt(xml) {
  const [open, out] = [[], []];
  for (const [, end, tag, isEmpty] of xml.matchAll(/<(\/)?(m[a-z]+)[^>]*?(\/)?>/g)) {
    if (!end) { if (open.length) open.at(-1).parts++; if (!isEmpty) open.push({ tag, parts: 0 }); continue; }
    const x = open.pop();
    if (x.tag !== tag || (PARTS[tag] && PARTS[tag] !== x.parts)) out.push(tag);
  }
  return [...out, ...open.map((x) => x.tag)];
}
for (const [what, xml, english, other = english] of CASES) for (const [isForeign, told] of [[false, english], [true, other]]) {
  const [before, behind] = ['<math><mrow>', '</mrow></math>'];
  const heard = forTheEar(before + xml + behind, isForeign);
  assert.equal(heard, before + (told === STAYS ? xml : told) + behind, `${what}${isForeign ? ', in another language' : ''}`);
  assert.deepEqual(misbuilt(heard), [], `the parts of ${what}`);
  assert.equal(forTheEar(heard, isForeign), heard, `${what} twice`);
  assert.ok(!/\u2062/.test(heard) && (isForeign || xml.includes('\u2063') || !heard.includes('\u2063')), `no unseen sign but that of application: ${what}`);
}
{
  const many = `<math><mrow>${(n + held(nx) + x).repeat(20000)}</mrow></math>`;
  const start = Date.now();
  forTheEar(many, false);
  assert.ok(Date.now() - start < 3000, 'a wide formula in no time');
}
const papers = path.join(here, 'fixtures/accessible');
/** The formulas of a paper; told: 'en' leaves out what is done for the ear. */
function formulasOf(name, told) {
  const read = (which) => fs.readFileSync(path.join(papers, name, which));
  const { web } = tag({ pdf: read('main.pdf'), record: read('main.record'), dir: path.join(papers, name), rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null, told });
  const formulas = [];
  const visit = (x) => { if (x.role === 'Formula' && x.mathml) formulas.push(x); for (const y of x.kids || []) if (y.role) visit(y); };
  web.doc.forEach(visit);
  return formulas;
}
{
  const formulas = formulasOf('brackets-for-the-ear');
  const signs = (words) => { const x = formulas.find(({ alt }) => alt === words); return x && [...x.mathml.matchAll(/\$held|\u2061/g)].map(([sign]) => (sign === '\u2061' ? 'of' : 'kept')).join(' '); };
  assert.deepEqual(['open paren n m close paren factorial', '1 over open paren n m close paren', 'w superscript open paren k close paren', 'blackboard capital Z open bracket u close bracket', '1 sub capital D open paren x close paren', 'f open paren x close paren'].map(signs), ['kept', 'kept', 'kept', 'kept', 'of', ''], 'the formulas of an English paper');
}
// every element of every formula here has the parts it may have, whatever language the paper has
let count = 0;
const without = new Set();
/**
 * Unseen separators where they are no longer unseen: in a script MathCAT's Nemeth braille shows each as a comma, and before
 * a comma it takes the row for no list. The engine of MathJax and ChromeVox says "comma" for each, so there should be few.
 */
function shown(xml) {
  const [open, out] = [[], []];
  for (const m of xml.matchAll(/<(\/)?(m[a-z]+)[^>]*?(\/)?>/g)) {
    if (m[1]) { open.pop(); continue; }
    const parent = open.at(-1);
    if (parent) parent.parts++;
    const x = { parts: 0, tag: m[2], isInScript: !!parent && (parent.isInScript || (/^m(?:sub|sup|subsup)$/.test(parent.tag) && parent.parts > 1)) };
    if (!m[3]) open.push(x);
    const behind = xml.slice(m.index + m[0].length);
    if (m[2] === 'mo' && behind.startsWith('\u2063<') && (x.isInScript || /^\u2063<\/mo><mo[^>]*>,/.test(behind))) out.push(xml.slice(Math.max(0, m.index - 60), m.index + 60));
  }
  return out;
}
assert.equal(shown('<math><msup><mi>x</mi><mrow><mo>\u2063</mo><mi>k</mi></mrow></msup><mo>\u2063</mo><mo>,</mo><mo>\u2063</mo></math>').length, 2);
for (const name of fs.readdirSync(papers)) {
  if (!['main.pdf', 'main.record', 'main.tex'].every((which) => fs.existsSync(path.join(papers, name, which)))) continue;
  let formulas;
  try { formulas = formulasOf(name, 'en'); } catch (error) { if (error.name !== 'Refused') throw error; continue; }
  for (const { mathml, alt } of formulas) {
    count++;
    assert.deepEqual(misbuilt(mathml), [], `${name}: ${alt}`);
    for (const l of [null, ...Object.keys(LANGUAGES)]) {
      const heard = l ? forListener(mathml, l, l) : forTheEar(mathml, false);
      assert.deepEqual(misbuilt(heard), [], `${name} in ${l || 'English'}: ${alt}`);
      if (shown(heard).length) without.add(name);
    }
  }
}
// where MathCAT would say something else: 1 times (mod 2), 1 with repeating digits, and a size, 3 x 3
assert.deepEqual([...without], ['meant-relations', 'normal-order-and-entries', 'results-above-and-names'], 'separators that braille shows');
assert.ok(count > 3000, `${count} formulas`);
console.log('ok', count);
