/**
 * Rows of signs at random, cut off anywhere, go through all that reads
 * formulas: whatever TeX leaves unclosed or empty, no formula may stop a paper.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const access = new URL('../../compiler/access/', import.meta.url).pathname;
const require = createRequire(import.meta.url);
const { interpret, lookForLogic } = require(`${access}meaning.js`);
const { clarify } = require(`${access}clarify.js`);
const { speech } = require(`${access}speech.js`);
const { mathml } = require(`${access}mathml.js`);
const { readPaper } = require(`${access}paper.js`);

/** mulberry32: a power of two as the module would leave the lowest bits in a short circle. */
let seed = 12345;
const random = (n) => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (((t ^ (t >>> 14)) >>> 0) / 2 ** 32 * n) | 0;
};
const pick = (list) => list[random(list.length)];

const SIGNS = [...'()[]{}⟨⟩|∣‖,;:+−-=<≤∈≡≢≪⇒⟹⇔→∧∨¬∀⋀⋁⊕⊗∘⊥⊤/∼≃≻⪯⊩×·!′°∂∇∑'];
const LETTERS = [...'xyabcfghpqLCHWGNKRSTEPXA𝒪𝒞ℝℂ𝔼φψπσμνλω'];
const NAMES = ['Ind', 'c', 'Hom', 'Var', 'spt', 'SO'];
/** Few signs that have to do with each other meet more often than many. */
const FEW = ['()+−,;', '(−⊗∘,)', '{|:∈<x}', '⟨a|b=⟩', 'x∧(≤y)∨', 'P(x|y)⇒', '⊕{⊥}', '{x:→|=}', '[a,b]^L', '⊥∼≡≢=,', '/∼≃(,)', '∼≻⪯⊩x,'];
const sign = (text) => ({ type: 'mo', text });
const leaf = () => pick([
  () => ({ type: 'mi', text: pick(LETTERS), upright: !random(6), face: 'it' }),
  () => ({ type: 'mi', text: pick(LETTERS), face: 'it' }),
  () => ({ type: 'mn', text: String(random(12)) }),
  () => ({ type: 'mi', text: pick(NAMES), upright: true }),
  () => ({ type: 'mspace' }),
  () => sign(pick(SIGNS)),
  () => sign(pick(SIGNS)),
])();
const tree = (deep) => (!deep || random(2) ? leaf() : pick([
  () => ({ type: 'msup', base: tree(deep - 1), script: tree(deep - 1) }),
  () => ({ type: 'msub', base: tree(deep - 1), script: tree(deep - 1) }),
  () => ({ type: 'msubsup', base: tree(deep - 1), low: tree(deep - 1), high: tree(deep - 1) }),
  () => ({ type: 'mfrac', top: tree(deep - 1), bottom: tree(deep - 1) }),
  () => ({ type: 'mover', accent: true, base: tree(deep - 1), script: sign(pick(['¯', '⃗', '^'])) }),
  () => row(deep - 1),
])());
const row = (deep) => ({ type: 'mrow', kids: Array.from({ length: random(9) }, () => tree(deep)) });
const flat = () => {
  const few = [...pick(FEW)];
  return { type: 'mrow', kids: Array.from({ length: 1 + random(9) }, () => { const text = pick(few); const k = /\p{L}/u.test(text) ? { type: 'mi', text } : sign(text); return random(8) ? k : { type: 'msub', base: k, script: { type: 'mi', text: 'i' } }; }) };
};
const words = (text) => ({ pieces: [{ kind: 'G', text }] });
const TEXTS = ['of class ', ' norm that converges weakly, is absolutely continuous and way below', ' prefers a partial order, forces a direct sum of vectors and a tensor', ' scales as a random law of a field extension with a least element'];

let read = 0;
for (const until = Date.now() + 2500; (Date.now() < until || read <= 400) && read < 12000;) {
  lookForLogic(new Set(random(2) ? ['¬'] : []));
  const kids = [words(pick(TEXTS))];
  const typed = [];
  for (let n = 0; n < 4; n++) {
    const formula = random(2) ? flat() : row(2);
    typed.push(JSON.stringify(formula));
    try {
      const x = clarify(interpret(formula));
      kids.push({ role: 'Formula', kids: [], tree: x, alt: speech(x), mathml: mathml(x, false), display: false }, words(pick(TEXTS)));
    } catch (e) { assert.fail(`${e.message} ${e.stack.split('\n')[1].trim()}: ${typed.at(-1)}`); }
    read++;
  }
  try { readPaper([{ role: 'P', kids }]); } catch (e) { assert.fail(`${e.message} ${e.stack.split('\n')[1].trim()}: ${typed.join(' and ')}`); }
}
assert.ok(read > 400, `only ${read} rows were read`);

// a row of nothing but one sign and a letter, as long as a paper can make it: a sign that looks at the whole row takes minutes
{
  const { reasonsIn, weigh } = require(`${access}evidence.js`);
  const says = reasonsIn(['It scales as a random law. We write a ≲ b up to a constant, for modules, bits and matrices.']);
  for (const text of '∼≃≻⪯⊩⊕⊗×≲∘⋆⊥∥!⇒⋈⊎↠≍⊴') {
    const long = { type: 'mrow', kids: Array.from({ length: 20000 }, (_, i) => (i % 2 ? { type: 'mo', text } : { type: 'mi', text: 'a' })) };
    const begun = Date.now();
    weigh(long, says);
    assert.ok(Date.now() - begun < 3000, `a row of ${text} took ${Date.now() - begun} ms`);
  }
}
console.log('compiler-accessible-cut-rows: ok');
