/**
 * Whatever stands beside whatever: a rule that looks at the next thing in a row
 * must bear a matrix, a cases block, an empty group or nothing at all there.
 * One paper of hundreds lost all its tags to an N_2 with an array behind it.
 * Each kind of thing is told before and behind each other kind, in a line and
 * in every place that a formula has. What is said is not looked at here.
 */
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const require = createRequire(import.meta.url);
const access = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../compiler/access');
const { interpret } = require(path.join(access, 'meaning.js'));
const { clarify } = require(path.join(access, 'clarify.js'));
const { readPaper } = require(path.join(access, 'paper.js'));
const { mathml } = require(path.join(access, 'mathml.js'));
const { speech } = require(path.join(access, 'speech.js'));
const { lettersIn } = require(path.join(access, 'mathlist.js'));

const mi = (text, more) => ({ type: 'mi', text, ...more });
const up = (text) => mi(text, { upright: true });
const mo = (text, more) => ({ type: 'mo', text, ...more });
const mn = (text) => ({ type: 'mn', text });
const mtext = (text) => ({ type: 'mtext', text });
const row = (...kids) => ({ type: 'mrow', kids });
const sub = (base, script) => ({ type: 'msub', base, script });
const sup = (base, script) => ({ type: 'msup', base, script });
const both = (base, low, high) => ({ type: 'msubsup', base, low, high });
const over = (top, bottom, bar = true) => ({ type: 'mfrac', top, bottom, bar });
const table = (rows, more) => ({ type: 'mtable', rows, ...more });

/** Each is made anew: the rules write into the trees. */
const THINGS = {
  'a letter': () => mi('x'),
  'a capital': () => mi('K'),
  'a number': () => mn('2'),
  'a word': () => up('Hom'),
  'a function': () => mi('log', { upright: true, operator: true }),
  'the parts of a substance': () => sub(up('BiCu'), mn('2')),
  'N_2 in italics': () => sub(mi('N'), mn('2')),
  'k_B': () => sub(mi('k'), mi('B')),
  'an index': () => sub(mi('a'), mi('i')),
  'an index of a word': () => sub(mi('T'), up('max')),
  'an index of a product': () => sub(mi('a'), row(mi('i'), sub(mi('b'), mi('j')))),
  'an index of infinity': () => sub(mi('a'), mo('∞')),
  'a power': () => sup(mi('e'), mi('a')),
  'v^t': () => sup(mi('v'), mi('t')),
  'v^t upright': () => sup(mi('v'), up('t')),
  'a power of ten': () => sup(mn('10'), row(mo('−'), mn('4'))),
  'a power of a bracket': () => sup(mo(')'), mi('s')),
  'a power that is a division': () => sup(mi('e'), row(mi('λ'), mo('/'), mi('t'))),
  'both scripts': () => both(mi('δ'), mi('b'), mi('a')),
  'a prime and an index': () => both(mi('β'), mi('k'), mo('′')),
  'scripts of nothing': () => sup(row(), mi('i')),
  'an index of nothing': () => sub(row(), mi('i')),
  'an empty script': () => sub(mi('a'), row()),
  'a sum': () => mo('∑', { large: true }),
  'a sum with limits': () => ({ type: 'munderover', base: mo('∑', { large: true }), low: row(mi('i'), mo('='), mn('1')), high: mi('n') }),
  'an integral': () => both(mo('∫', { large: true }), mn('0'), mi('T')),
  'a limit': () => ({ type: 'munder', base: mi('lim', { upright: true, operator: true }), script: row(mi('n'), mo('→'), mi('∞')) }),
  'max': () => mi('max', { upright: true, operator: true }),
  'a fraction': () => over(mi('u'), mi('v')),
  'a fraction of numbers': () => over(mn('1'), mn('2')),
  'a fraction of nothing': () => over(row(), row()),
  'one above the other': () => over(mi('n'), mi('k'), false),
  'a root': () => ({ type: 'msqrt', base: mi('b') }),
  'a third root': () => ({ type: 'mroot', base: mi('b'), script: mn('3') }),
  'a hat': () => ({ type: 'mover', base: mi('x'), script: mo('^'), accent: true }),
  'a brace below': () => ({ type: 'munder', base: row(mi('x'), mo('+'), mi('y')), script: mo('⏟') }),
  'an arrow with a name': () => ({ type: 'mover', base: mo('→'), script: mi('f') }),
  'crossed out': () => ({ type: 'menclose', notation: 'updiagonalstrike', base: mi('x') }),
  'a box': () => ({ type: 'menclose', notation: 'box', base: mi('x') }),
  'an array': () => table([[mn('1'), mi('x')], [mn('0'), mi('y')]]),
  'a column': () => table([[mn('1')], [mn('2')]]),
  'an array with a hole': () => table([[mi('x'), null], [null, row()]]),
  'lines of a display': () => table([[mi('x'), row(mo('='), mi('y'))], [null, row(mo('='), mi('z'))]], { lines: true }),
  'an array of one cell': () => table([[mi('x')]]),
  'an array of nothing': () => table([[null]]),
  'cases': () => row(mo('{'), table([[mi('x'), mtext(' if ')], [mi('y'), mtext(' else')]])),
  'a matrix in brackets': () => ({ type: 'mrow', fenced: true, kids: [mo('('), table([[mn('1')], [mn('2')]]), mo(')')] }),
  'braces around a sum': () => row(mi('x'), mo('+'), mi('y')),
  'braces around an index': () => row(sub(mi('a'), mi('i'))),
  'braces in braces': () => row(row(sup(mi('r'), mi('k')))),
  'an empty group': () => row(),
  'a blank': () => ({ type: 'mspace' }),
  'a word of the text': () => mtext(' for all '),
  'a letter in the text': () => mtext('A'),
  'the number of the formula': () => ({ ...mtext('(1)'), number: '1' }),
  'a slash': () => mo('/'),
  'equals': () => mo('='),
  'a plus': () => mo('+'),
  'an arrow': () => mo('→'),
  'a comma': () => mo(','),
  'an opening bracket': () => mo('('),
  'a closing bracket': () => mo(')'),
  'a bar': () => mo('|'),
  'a prime': () => mo('′'),
  'dots': () => mo('…'),
  'a T above': () => sup(mi('x'), mi('T')),
  'a nought above': () => sup(mi('x'), mn('0')),
  'a T and a nought above': () => sup(mi('x'), row(mi('T'), mn('0'))),
  'a product over a capital': () => sub(mo('∏', { large: true }), mi('Z')),
  'a sum over things': () => ({ type: 'munder', base: mo('∑', { large: true }), script: row(mi('ℓ'), mo('∈'), mi('L')) }),
  'max by an order': () => ({ type: 'munder', base: mi('max', { upright: true, operator: true }), script: mo('≤') }),
  'perpendicular': () => mo('⊥'),
  'the bar of a condition': () => mo('∣', { role: 'rel' }),
  'a cap': () => mo('∩'),
  'much less than': () => mo('≪'),
  'a tilde with a plus above': () => ({ type: 'mover', base: mo('∼'), script: mo('+') }),
  'a ring above a number': () => sup(mn('2'), mo('∘')),
  'a point': () => mo('.'),
  'an I': () => mi('I'),
  'a top above': () => sup(mi('x'), mo('⊤')),
  'a perp above': () => sup(mi('x'), mo('⊥')),
  'the first of a star': () => sup(mi('x'), row(mo('∗'), mn('1'))),
  'the second of a star': () => sup(mi('x'), row(mo('∗'), mn('2'))),
  'numbers at a square bracket': () => both(mo(']'), mn('0'), mn('3')),
  'the number pi': () => mi('π'),
  'a radius': () => sup(mi('r'), mn('2')),
  'the letter of a sign': () => row(mi('s'), mo('∈'), mo('{'), mo('+'), mo(','), mo('−'), mo('}')),
  'the letter of no sign': () => row(mi('s'), mo('='), mo('±')),
  'a bar with a capital above': () => sup(mo('|'), mi('V')),
  'a fraction in brackets': () => row(mo('('), over(mi('a'), mi('p')), mo(')')),
};
const PLACES = {
  'in a line': (a, b) => row(a, b),
  'with a blank between': (a, b) => row(a, { type: 'mspace' }, b),
  'with an empty group between': (a, b) => row(a, row(), b),
  'around a slash': (a, b) => row(a, mo('/'), b),
  'between letters': (a, b) => row(mi('p'), a, b, mi('q')),
  'below a letter': (a, b) => sub(mi('f'), row(a, b)),
  'above a letter': (a, b) => sup(mi('g'), row(a, b)),
  'above a line': (a, b) => over(row(a, b), mi('c')),
  'in two cells': (a, b) => table([[a, b]], { lines: true }),
  'in rows of rows': (a, b) => row(row(row(a)), row(row(b))),
};
/** Words that open rules: a paper about nothing opens few. */
const TEXT = 'Let R be a ring with the Euler class, a frame with components as superscripts and indices, a matrix, a lattice of length n, a manifold, a tensor, a chemical formula, a probability, a polynomial of degree n and powers of ten. By property 2 the cap product of the convex hull and a multi-index is independent of all measures, whose probability measure is a Borel measure. On the tangent plane we write the Legendre symbol';

const broken = new Map();
const attempt = (what, work) => { try { return work(); } catch (error) { const line = /access[\\/](\w+\.js:\d+)/.exec(error.stack || '')?.[1] || ''; const key = `${line} ${error.message}`; if (!broken.has(key)) broken.set(key, what); return null; } };

let told = 0;
const names = Object.keys(THINGS);
for (const [place, make] of Object.entries(PLACES)) {
  const formulas = [];
  for (const one of names) for (const other of names) {
    const what = `${one}, ${other} ${place}`;
    const formula = attempt(what, () => {
      const tree = clarify(interpret(make(THINGS[one](), THINGS[other]())));
      return { role: 'Formula', kids: [], tree, alt: speech(tree), mathml: mathml(tree, false), display: false, what };
    });
    if (formula) formulas.push(formula);
  }
  // a few formulas in one paper, so that a paper that breaks names its formula
  for (let i = 0; i < formulas.length; i += names.length) {
    const some = formulas.slice(i, i + names.length);
    attempt(`a paper with ${some[0].what} and the like`, () => readPaper([{ role: 'P', kids: [{ pieces: [{ kind: 'G', text: TEXT }] }, ...some] }]));
    for (const x of some) attempt(`${x.what}, told again`, () => { check(typeof speech(x.tree) === 'string' && !/\bundefined\b|\[object|\bNaN\b/.test(`${x.alt} ${x.mathml}`), 'words that are none'); mathml(x.tree, false); told++; });
  }
}
/** The same for the lists of TeX, before they are trees: what the letters of a paper stand for is read off them. */
const char = (c) => ({ c: c.codePointAt(0), f: 1, k: 1 });
const atom = (n, u, b) => ({ t: 'ord', s: 0, n: n && (n.length > 1 ? { m: [...n].map((c) => atom(c)) } : char(n)), u: u && (u.length > 1 ? { m: [...u].map((c) => atom(c)) } : char(u)), b: b && char(b) });
const ATOMS = [atom('x'), atom('x', 'T'), atom('x', '0'), atom('x', '1'), atom('x', 'T0'), atom('x', '0T'), atom('x', 'T', 'n'), atom('x', 't'), atom('x', '|T|'), atom('+'), atom('−'), atom('='), atom('('), atom(')', 'T'), atom('|'), atom(''), { t: 'sp', s: 0, w: 0 }, { t: 'op', s: 0, n: char('∑'), u: char('T'), b: null }];
const charOf = ({ c }) => ({ text: String.fromCodePoint(c), face: 'it', k: 1 });
for (const a of ATOMS) for (const b of [null, ...ATOMS]) for (const c of [null, ...ATOMS]) {
  const list = [a, b, c].filter(Boolean);
  attempt(`the list ${JSON.stringify(list)}`, () => { lettersIn([structuredClone(list)], charOf); told++; });
}
eq([...broken].map(([error, what]) => `${what}: ${error}`), [], 'things that cannot stand side by side');
check(told >= names.length ** 2 * Object.keys(PLACES).length * 0.99, `all were told: ${told}`);
