// What a formula's signs mean where they stand, and the words for speech engines (apps/compiler/access/meaning.js, mathml.js).
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const access = '../../compiler/access/';
const { interpret, joinThousands, keepNamesWhole, lookForLogic, readBounds, readRange, readScripts, readSpans } = require(`${access}meaning.js`);
const { clarify } = require(`${access}clarify.js`);
const { readPaper } = require(`${access}paper.js`);
const { mathml } = require(`${access}mathml.js`);
const { speech, tellApart } = require(`${access}speech.js`);

const mi = (text, more) => ({ type: 'mi', text, ...more });
const mo = (text, more) => ({ type: 'mo', text, ...more });
const mn = (text) => ({ type: 'mn', text });
const row = (...kids) => ({ type: 'mrow', kids });
const sup = (base, script) => ({ type: 'msup', base, script });

const PARTS = ['bar', 'over', 'base', 'script', 'low', 'high', 'top', 'bottom', 'to', 'index'];
const leaves = (x) => (!x || typeof x !== 'object' ? [] : Array.isArray(x) ? x.flatMap(leaves) : x.type && x.text !== undefined ? [...x.text] : [...PARTS.flatMap((k) => leaves(x[k])), ...leaves(x.kids), ...leaves(x.rows)]);
/** What is made for one speech engine stands in intents and in signs without ink: MathML shows the signs of the formula, all of them and no others. */
function sameSigns(tree, xml) {
  const shown = xml.replace(/<annotation[\s\S]*?<\/annotation>|<[^>]*>|[\u2061-\u2064]/g, '').replace(/&(lt|gt|amp|quot);/g, (_, n) => ({ lt: '<', gt: '>', amp: '&', quot: '"' })[n]);
  const plain = (list) => [...list.join('').normalize('NFKC').replace(/∣/g, '|')].filter((c) => /\S/.test(c)).sort().join('');
  assert.equal(plain([...shown]), plain(leaves(tree)), xml);
}

/** [words of the alternate text, the intents of the MathML in order] */
const read = (tree) => {
  interpret(tree);
  const xml = mathml(tree, false);
  sameSigns(tree, xml);
  return [speech(tree), [...xml.matchAll(/intent="([^"]*)"/g)].map((m) => m[1])];
};
const eq = (tree, words, intents, what) => assert.deepEqual(read(tree), [words, intents], what);

// \phi and \varphi in one paper: the variant is TeX's, however often each is there
for (const [plain, variant] of [[1, 3], [3, 1]]) {
  tellApart((c) => ({ ϕ: plain, φ: variant })[c] || 0);
  assert.equal(speech(row(mi('φ'), mo('='), mi('ϕ'))), 'variant phi equals phi');
}
// a bold form is a variant too, and tells of a plain one beside it
tellApart((c) => ({ ϕ: 1, '𝛗': 1 })[c] || 0);
assert.equal(speech(row(mi('𝛗'), mo('='), mi('ϕ'))), 'bold variant phi equals phi');
assert.equal(speech(row(mi('𝛟'), mo('='), mi('φ'))), 'bold phi equals variant phi');
tellApart((c) => ({ '𝛆': 1, '𝛜': 1 })[c] || 0);
assert.equal(speech(row(mi('𝛆'), mo('='), mi('𝛜'))), 'bold variant epsilon equals bold epsilon');
tellApart(() => 0);
assert.equal(speech(row(mi('φ'), mo('='), mn('1'))), 'phi equals 1', 'a paper with one form');

{
  const joined = () => row(mi('S'), mo('∧'), mo('…'), mo('∧'), mi('T'));
  const said = (tree) => read(tree)[0];
  lookForLogic(new Set(['∀', '∧']));
  assert.match(said(joined()), /^capital S wedge .* wedge capital T$/, 'a paper that says ∀ somewhere is none about logic');
  assert.match(said(row(mo('∀'), mi('x'), mo(':'), mi('p'), mo('∧'), mi('q'))), /p and q$/, 'a formula with ∀ is a statement');
  const signs = (tree) => said(tree).match(/\b(and|wedge)\b/g).join(' ');
  const [w, dots, is] = [() => mo('∧'), () => mo('…'), (c = '=') => mo(c)];
  assert.deepEqual([
    row(mi('a'), is(), mi('u'), w(), mi('v')), row(mi('u'), w(), dots(), w(), mi('v'), is('≠'), mn('0')), row(mi('x'), w(), mi('y'), is(), mo('−'), mi('y'), w(), mi('x')),
    row(mi('x'), is('>'), mn('0'), w(), mi('y'), is('>'), mn('0')), row(mi('a'), is(), mi('b'), w(), dots(), w(), mi('c'), is(), mi('d')), row(mi('p'), w(), mo('¬'), mi('q')),
    row(mi('x'), is(), mn('1'), w(), mi('y'), is(), mn('2')), row(mi('α'), { type: 'msup', base: w(), script: mi('B') }, mi('β')),
    row(mi('a'), is('≈'), mo('('), mi('u'), w(), mi('v'), mo(')'), is(), mi('b')), row(mo('('), mi('x'), is('>'), mn('0'), w(), mi('y'), is('>'), mn('0'), mo(')')),
  ].map(signs), ['wedge', 'wedge wedge', 'wedge wedge', 'and', 'wedge wedge', 'and', 'and', 'wedge', 'wedge', 'and'], 'forms are no statements for the relation beside them');
  lookForLogic(new Set(['∧', '∨']));
  const v = () => mo('∨');
  assert.deepEqual([
    row(mi('k'), is(), mi('N'), v(), mi('q')), row(mi('u'), v(), mi('v')), row(mi('x'), is('>'), mn('0'), v(), mi('y'), is('>'), mn('0')), row(mi('p'), w(), mi('q'), is('⇒'), mi('p')), row(mi('p'), is('⇒'), mi('p'), v(), mi('q')),
    row(mi('α'), w(), mi('β'), is(), mn('0'), is('⇒'), mi('α'), is(), mn('0')),
  ].map((x) => said(x).match(/\b(and|or|wedge|vee)\b/g).join(' ')), ['vee', 'vee', 'or', 'and', 'or', 'wedge'], 'the greater of two numbers is no statement, and what implies something is one');
  lookForLogic(new Set(['¬', '∧']));
  assert.match(said(joined()), /^capital S and .* and capital T$/, 'a paper about logic');
  lookForLogic(new Set());
}

eq(row(mi('P'), mo('('), mi('t'), mo('∣'), mi('s'), mo(')')), 'capital P open paren t given s close paren', ['_given'], 'a bar in a probability');
eq(row(mo('('), mi('t'), mo('|'), mi('s'), mo(')')), 'open paren t vertical bar s close paren', ['_vertical-bar'], 'a bar in parentheses of nothing');
eq(row(mo('{'), mi('x'), mo('∣'), mi('x'), mo('>'), mn('0'), mo('}')), 'open brace x such that x is greater than 0 close brace', ['_such-that'], 'a bar in a set');
{
  const set = (...kids) => read(row(mo('{'), ...kids, mo('}')))[0];
  const bar = () => mo('|');
  assert.doesNotMatch(set(mi('h'), bar(), mi('u'), sup(bar(), mi('p')), mo(','), mi('h')), /such that/, 'a factor before an absolute value in braces');
  assert.doesNotMatch(set(mi('h'), bar(), mi('u'), bar(), mo(','), mi('k'), bar(), mi('v'), bar()), /such that/, 'two of them');
  assert.match(set(mi('x'), bar(), bar(), mi('x'), bar(), mo('<'), mn('1')), /^open brace x such that vertical bar x vertical bar is less than 1/, 'a bar before an absolute value');
  assert.match(set(mi('h'), mo('∣', { role: 'rel' }), mi('f'), { type: 'msub', base: bar(), script: mi('A') }, mo('='), mn('0')), /^open brace h such that f/, '\\mid is no bar of a value');
}
eq(row(mo('{'), mi('x'), mo(':'), mo('|'), mi('x'), mo('|'), mo('<'), mn('1'), mo('}')), 'open brace x such that vertical bar x vertical bar is less than 1 close brace', ['_such-that'], 'a colon in a set, before an absolute value');
eq(row(mi('a'), mo('⋠', { role: 'rel' }), mi('b')), 'a does not precede or equal b', [], 'a struck relation that is a verb');
eq(row(mi('x'), { type: 'munder', base: { type: 'mover', base: mo('≶', { role: 'rel' }), script: mi('p') }, script: mi('q') }, mi('t')), 'x is less than or greater than with p above and q below t', [], 'a relation with something above and below');
eq(row(mi('𝔼'), mo('{'), mi('x'), mo('|'), mi('y'), mo('}')), 'blackboard capital E open brace x given y close brace', ['_given'], 'a mean in braces');
// what MathCAT would take for a set, a word or a function
{
  const signs = (s) => [...s].map((c) => (/\p{L}/u.test(c) ? mi(c) : /\d/.test(c) ? mn(c) : mo(c)));
  const xml = (...kids) => mathml(row(...kids), false).replace(/^<math[^>]*>|<\/math>$/g, '');
  const PLAIN = '<mrow><mo>\u2063</mo>';
  for (const [text, isPlain] of [['v{4}', true], ['v{a,b}', true], ['{x,y}', false], ['u={x,y}', false]]) assert.equal(mathml(interpret(row(...signs(text))), false).includes(PLAIN), isPlain, text);
  assert.ok(xml(...signs('dxdy')).includes('<mi>d</mi><mo>\u2062</mo><mi>x</mi><mo>\u2062</mo><mi>d</mi>'), 'four letters in a row are no word');
  assert.ok(xml(...signs('abc')).includes('<mi>a</mi><mi>b</mi>'), 'three are read as letters');
  assert.match(xml(mi('V'), mi('tan', { upright: true })), /<mi intent="_tan">/, 'no tangent');
  // what MathCAT takes for permutations, units, decimals and powers, and what it leaves out
  const sub = (base, script) => ({ type: 'msub', base, script });
  assert.ok(xml(...signs('imφ')).includes('<mi>i</mi><mo>\u2062</mo><mi>m</mi>'), 'i times m, not the imaginary part');
  assert.ok(xml(mi('i'), sub(mi('m'), mi('l')), mi('φ')).includes('<mi>i</mi><mo>\u2062</mo><msub>'), 'and with an index');
  const both = (base, low, high) => ({ type: 'msubsup', base, low, high });
  const over = (top, bottom) => ({ type: 'mfrac', bar: true, top, bottom });
  const said = (x) => [...xml(interpret(x)).matchAll(/intent="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(said(both(mi('P'), mi('n'), mi('m'))), ['_($b,_sub,$l,_superscript,$h)'], 'no permutations of m things');
  // what brackets hold is lost where only the closing one has the scripts
  for (const [open, close] of ['⟦⟧', '⟪⟫', '⦃⦄', '⦇⦈', '⌜⌝', '⟨⟩']) assert.match(xml(interpret(row(mo(open), mi('x'), both(mo(close), mi('S'), mi('Z'))))), /<msubsup[^>]*><mrow[^>]*><mo[^>]*>.<\/mo><mi[^>]*>x<\/mi><mo/, `${open}x${close} is one thing`);
  assert.deepEqual(said(sub(mi('C'), row(...signs('D,k')))), ['_($b,_sub,$l,_end-sub)'], 'no D that chooses k');
  assert.deepEqual(said(sub(mi('F'), row(mn('1'), mi('PN', { upright: true })))), ['_PN'], 'no peta-newton');
  assert.match(xml(row(mo('('), sub(mi('PO', { upright: true }), mn('4')), sub(mo(')'), mn('3')))), />P<\/mi><msub><mi[^>]*>O<\/mi><mn>4<\/mn><\/msub>/, 'both elements of (PO4)3');
  const sup = (base, script) => ({ type: 'msup', base, script });
  assert.deepEqual(said(sup(mi('x'), row(...signs('(t+1)')))), ['_($b,_superscript,$h)'], 'one of many, as x^{(t)} is');
  assert.deepEqual(said(sup(mi('e'), row(...signs('(t+1)')))), [], 'a power');
  assert.deepEqual([said(sub(mi('T'), row(...signs('eff')))), said(sub(mi('x'), row(...signs('abc'))))], [['_eff'], []], 'the name typed as three letters');
  assert.deepEqual(said(sub(mi('F'), row(mn('1'), mi('keV', { upright: true })))), [], 'a unit stays one');
  assert.deepEqual(said(sub(mi('T'), row(...signs('[ab]')))), ['_(_open-bracket,$a,_close-bracket)'], 'brackets around indices tell what is meant');
  assert.deepEqual(said(row(...signs('(pm'), sub(mo(')'), mi('k')))), ['_(_open-paren,$a,_close-paren)'], 'and those before one');
  assert.deepEqual(said(row(sup(mi('p'), mn('0')), ...signs('(q)'))), ['_($b,_superscript,$h)'], 'no zeroth power');
  assert.deepEqual(said(both(mi('w'), mi('b'), mi('a'))), ['_($b,_sub,$l,_superscript,$h)'], 'nothing shows that this is a power');
  assert.deepEqual([said(sup(mi('e'), mi('a'))), said(both(mi('e'), mi('b'), mi('a'))), said(both(mi('e'), mi('b'), mn('2')))], [[], ['_($b,_sub,$l,_superscript,$h)'], []], 'the base of a power has no index');
  assert.deepEqual([said(sup(mi('w'), { ...mi('a'), raises: 'number' })), said(both(mi('w'), mi('b'), { ...mi('a'), raises: 'number' }))], [[], ['_($b,_sub,$l,_superscript,$h)']], 'but where w is raised to numbers too it is one, if it has no index');
  assert.deepEqual(said(row(both(mi('w'), mi('b'), mi('a')), ...signs('(p)'))), ['_($b,_sub,$l,_superscript,$h)'], 'nor before what it is applied to');
  assert.deepEqual(said(row(mn('12.3'), mo('('), mn('4'), sup(mo(')'), mo('°')))), ['_(_open-paren,$a,_close-paren)'], 'an uncertainty before a degree');
  assert.deepEqual(said(row(mi('C', { upright: true }), ...signs('(a,b'), sup(mo(')'), mn('16')), mi('O', { upright: true }))), ['_($b,_superscript,$h)'], 'a reaction of two nuclei');
  assert.match(xml(row(mo('['), mn('11'), { type: 'mover', accent: true, base: mn('2'), script: mo('¯') }, mo(']'))), /<mn>11<\/mn><mo>\u2063<\/mo><mover/, 'a direction in a crystal is no decimal that repeats');
  assert.deepEqual(said(row(mi('K'), ...signs('(K−1)'))), ['_minus'], 'no single bond');
  assert.deepEqual(said(row(mi('H'), sub(mi('X'), mn('2')), mo('−'), mi('H'), mi('V'))), ['_minus'], 'nor where the letter before the minus is no element');
  assert.deepEqual(said(row(mi('C'), mo('='), mi('O'))), ['_equals'], 'nor a double one');
  assert.deepEqual(said(row(mi('U', { upright: true }), mo('−'), mi('V', { upright: true }))), ['_minus'], 'a colour of stars is a difference');
  assert.deepEqual(said(row(mi('C', { upright: true }), mo('−'), mi('H', { upright: true }))), [], 'what may be a bond is left to the reader');
  assert.deepEqual(said(row(mi('H'), mo('='), mo('−'), mi('V'))), [], 'a sign in front stays "negative"');
  assert.deepEqual(said(row(...signs('2H−1=2α−1'))), ['_minus', '_minus'], 'nor after a letter that is no element, where another one is');
  assert.deepEqual([said(row({ type: 'mtext', text: 'BS' }, mo('−'), { type: 'mtext', text: 'WS' })), said(row(...signs('−x−1')))], [['_minus'], []], 'nor between names; without any the sign needs no words');
  assert.match(xml(row(mi('i'), mi('m'), mi('ϕ'))), /<mi>i<\/mi><mo>\u2062<\/mo><mi>m<\/mi>/, 'i times m is no imaginary part');
  assert.deepEqual(said(interpret(sup(mi('T'), mn('00')))), ['_($b,_superscript,_0-0)'], 'two indices are no zeroth power');
  assert.ok(said(interpret(row(mo('{'), sub(mi('O'), mi('t')), both(mo('}'), row(...signs('t=1')), mn('9'))))).includes('_($b,_for,$v,_from,$s,_to,$h)'), 'the end of what is counted is no power');
  assert.match(xml(sup(row(), mn('3')), sub(mi('P'), mn('1'))), /<mmultiscripts>/, 'a term of an atom is no permutation');
  assert.deepEqual([said(row(...signs('V=V(g)'))), said(row(...signs('V(g)')))], [['_equals', '_(_open-paren,$a,_close-paren)'], []], 'no gas, and V of g alone needs no words');
  assert.deepEqual(said(row(mi('NO', { upright: true }), ...signs('(g)'))), [], 'one');
  assert.deepEqual(said(row(mn('𝟏𝟐𝟏'), mo(','), mn('𝟗𝟖𝟎'))), ['_bold-121980'], 'a bold number with a comma is one');
  assert.equal(said(row(mn('𝟒𝟎'), mo(','), mn('𝟒𝟔𝟐'), mo(','), mn('𝟕𝟖'))).length, 3, 'those of a list are three');
  assert.ok(!xml(interpret(sub(mi('N'), row(...signs('elite'))))).includes('\u2062'), 'a word typed in an index stays one');
  assert.ok(xml(interpret(sub(mi('N'), row(...signs('ijkl'))))).includes('\u2062'), 'four indices do not');
  assert.match(xml(mi('a'), { type: 'mtext', text: ' (4)', number: '4' }), /intent="_equation-4"/, 'the number of a formula');
  assert.match(xml({ type: 'mtext', text: '␣' }), /intent="_visible-space"/, 'the blank that is shown');
  assert.equal(speech({ type: 'mtext', text: 'open == false' }), 'open equals false', 'words of a program');
  assert.equal(speech(mi('μm', { upright: true })), 'micrometers', 'a unit');
  eq(mi('𝐒𝐚𝐜𝐤'), 'bold Sack', ['_bold-Sack'], 'a word in bold letters is not spelled');
  const cut = ['_($b,_to-the-power,$h,_end-power)'];
  assert.deepEqual(said(sup(mi('e'), row(mo('−'), over(sup(mi('x'), mn('2')), mi('s'))))), cut, 'the minus of a Gaussian');
  assert.deepEqual(said(sup(mi('e'), row(...signs('a−|x|')))).slice(0, 1), cut, 'what stands before an absolute value');
  assert.deepEqual(said(sup(mi('e'), row(mo('−'), over(mn('1'), mn('2'))))), [], 'one half needs no words');
  assert.match(xml(mn('12.3'), { type: 'mtext', text: '(4)' }), /<mtext intent="_open-paren-4-close-paren">/, 'an uncertainty');
  // in a cell MathCAT says only the first of several things in brackets
  const INNER = '<mrow><mi>p</mi><mo>+</mo><mi>q</mi></mrow>';
  assert.ok(xml(mi('Z'), ...signs('[p+q]')).includes(`<mrow><mo>[</mo>${INNER}<mo>]</mo></mrow>`), 'what brackets hold is a row');
  assert.ok(xml(mi('Z'), ...signs('(p+q'), sup(mo(')'), mn('2'))).includes(`<msup><mrow><mo>(</mo>${INNER}<mo>)</mo></mrow><mn>2</mn></msup>`), 'and has the script at the closing one');
  assert.ok(xml(...signs('[p+q)')).startsWith(`<mrow><mo>[</mo>${INNER}`), 'a half-open interval has two kinds');
  assert.equal(xml(...signs('p+q)')), '<mrow><mi>p</mi><mo>+</mo><mi>q</mi><mo>)</mo></mrow>', 'a bracket alone stays where it is');
}
eq(row(mi('p'), mo('∣'), mi('n')), 'p vertical bar n', ['_vertical-bar'], 'a bar in no brackets');
eq(row(mo('|'), mi('x'), mo('|')), 'vertical bar x vertical bar', [], 'an absolute value is known');
eq(row(mo('|'), mi('Y'), mo('|')), 'vertical bar capital Y vertical bar', ['_vertical-bar', '_vertical-bar'], 'no determinant');
eq(row(mi('P'), mo('('), mi('x'), mo('∣'), mo('|'), mi('y'), mo('|'), mo(')')), 'capital P open paren x given vertical bar y vertical bar close paren', ['_given'], 'a condition with an absolute value');
eq(row(mi('f'), mo('('), mi('x'), { type: 'msup', base: mo(')'), script: mi('r') }, mi('d'), mo('|'), mi('μ'), mo('|')), 'f open paren x close paren to the r d vertical bar mu vertical bar', [], 'a bracket with a power ends too');
eq(row(mo('⟨'), mi('a'), mo('|'), mi('H'), mo('|'), mi('b'), mo('⟩')), 'open angle bracket a vertical bar capital H vertical bar b close angle bracket', ['_vertical-bar', '_vertical-bar'], 'a bra and a ket');
eq(row(mi('s'), mo('='), mo('<'), mi('v'), mo('>'), mi('t')), 's equals open angle bracket v close angle bracket t', [], 'a mean typed with signs of comparison');
eq(row(mo('<'), mi('f'), mo(','), mi('g'), mo('>'), mo('='), mn('0')), 'open angle bracket f comma g close angle bracket equals 0', [], 'a product typed so');
eq(row(mi('a'), mo('<'), mi('b'), mo('>'), mi('c')), 'a is less than b is greater than c', [], 'comparisons');
eq(row(mn('2'), mo('<'), mi('u'), mo(','), mi('v'), mo('>')), '2 open angle bracket u comma v close angle bracket', [], 'a product typed so, behind a number');
eq(row(mi('a'), mo('<'), mi('b'), mo(','), mi('c'), mo('>'), mi('d')), 'a is less than b comma c is greater than d', [], 'two comparisons');
eq(row(mo('<'), mn('5'), mo(','), mi('x'), mo('>'), mn('3')), 'is less than 5 comma x is greater than 3', [], 'two bounds');
eq(row(mo('⟨'), mi('v'), mo(','), mo('|'), mi('k'), mo('|'), mo('='), mn('1'), mo('⟩')), 'open angle bracket v comma vertical bar k vertical bar equals 1 close angle bracket', ['_vertical-bar', '_vertical-bar'], 'a span of vectors with a condition');
eq(row(mo('|'), mi('a'), mo('⟩')), 'ket a', ['_(_ket,$x)'], 'a ket');
eq(row(mo('⟨'), mi('a'), mo('|'), mi('H'), mo('|'), mi('b'), mo('⟩'), mo('⟨'), mi('c'), mo('|')), 'open angle bracket a vertical bar capital H vertical bar b close angle bracket bra c', ['_vertical-bar', '_vertical-bar', '_(_bra,$x)'], 'a bra behind a bracket');
eq(row(mi('F'), mo('('), mo('|'), mi('a'), mo('⟩'), mo('⟨'), mi('b'), mo('|'), mo(')'), mo('='), mo('|'), mi('c'), mo('⟩'), mo('⟨'), mi('d'), mo('|')), 'capital F open paren ket a bra b close paren equals ket c bra d', ['_(_ket,$x)', '_(_bra,$x)', '_(_ket,$x)', '_(_bra,$x)'], 'products of kets and bras');
{
  const said = mathml(interpret(row(mo('|'), mi('a'), mo('|'), mo('<'), mi('b'), { type: 'mtext', text: ' whenever ' }, mo('|'), mi('x'), mo('−'), mi('y'), mo('|'), mo('<'), mi('c'))), false);
  assert.ok(said.includes('<mrow><mo>|</mo><mi>a</mi><mo>|</mo></mrow>') && said.includes('<mrow><mo>|</mo><mrow><mi>x</mi><mo>−</mo><mi>y</mi></mrow><mo>|</mo></mrow>'), `bars are pairs: ${said}`);
}
{
  const said = mathml(interpret(row(mo('('), mo('−'), mo('|'), mi('a'), { type: 'msup', base: mo('|'), script: mn('2') }, mo('−'), mo('|'), mi('b'), mo('|'), mo(')'))), false);
  assert.ok(said.includes('<msup><mrow><mo>|</mo><mi>a</mi><mo>|</mo></mrow><mn>2</mn></msup>') && said.includes('<mrow><mo>|</mo><mi>b</mi><mo>|</mo></mrow>'), `a bar with a power ends a pair: ${said}`);
}
{
  const said = mathml(interpret(row(mo('|'), mi('a'), mo('|'), mo('|'), mi('b'), mo('|'), mo('<'), mi('c'))), false);
  assert.equal(said.match(/<mrow><mo>\|<\/mo><mi>[ab]<\/mi><mo>\|<\/mo><\/mrow>/g)?.length, 2, `two values side by side: ${said}`);
}
{
  const said = mathml(interpret(row(mo('{'), { type: 'munder', base: mo('∑'), script: mi('i') }, mo('|'), mi('a'), { type: 'msup', base: mo('|'), script: mn('2') }, mo('}'))), false);
  assert.ok(said.includes('<msup><mrow><mo>|</mo><mi>a</mi><mo>|</mo></mrow>'), `a bar behind a sum begins a pair: ${said}`);
}
{
  const isNoInterval = (before, open, a, b, close) => mathml(interpret(row(...before, mo(open), a, mo(','), b, mo(close))), false).includes('<mo>\u2063</mo><mo>,</mo>');
  assert.deepEqual([isNoInterval([mi('X'), mo('⊆')], '(', mi('ℝ'), mi('d'), ')'), isNoInterval([mi('x'), mo('∈')], '(', mi('a'), mi('b'), ')')], [true, false], 'a set with a distance is a pair, a and b may be ends');
  const [a, b] = [mi('a'), mi('b')];
  assert.ok(isNoInterval([mi('μ'), mo('=')], '(', a, b, ')') && isNoInterval([mi('𝔼')], '[', a, b, ']') && isNoInterval([], '[', a, b, ']') && isNoInterval([mi('J')], '(', a, mi('∞'), ')'), 'a vector, a mean, a commutator and what a function takes');
  assert.ok(!isNoInterval([mi('x'), mo('∈')], '(', a, b, ')') && !isNoInterval([], '[', mn('0'), mn('1'), ']') && !isNoInterval([], '(', a, mi('∞'), ')') && !isNoInterval([], '[', mn('0'), b, ')'), 'intervals');
}
eq(row(mo('{'), row(mo('('), mi('a'), mo(')'), mo('∣'), mi('a'), mo('>'), mn('0')), mo('}')), 'open brace open paren a close paren such that a is greater than 0 close brace', ['_such-that'], 'a set whose braces hold a group');
assert.equal(mathml(interpret(row(mi('𝔼'), mo('|'), mi('a'), { type: 'msup', base: mo('|'), script: mi('p') }, mo('+'), mo('|'), mi('b'), mo('|'))), false).match(/<mrow><mo>\|/g).length, 2, 'the mean of a value');
{
  const size = (x) => [mo('|'), mi(x), mo('|')];
  const words = 'O open paren vertical bar x vertical bar log vertical bar x vertical bar plus n close paren';
  eq(row(mi('O'), mo('('), ...size('x'), mi('log', { upright: true }), ...size('x'), mo('+'), mi('n'), mo(')')), words.replace('O', 'capital O'), [], 'the bar behind log opens');
  eq(row(mi('f'), mo('('), ...size('x'), ...size('y'), mo(')')), 'f open paren vertical bar x vertical bar vertical bar y vertical bar close paren', [], 'two sizes beside each other');
  eq(row(mi('P'), mo('('), ...size('x'), mo('∣'), mi('y'), mo(')')), 'capital P open paren vertical bar x vertical bar given y close paren', ['_given'], 'a size under a condition');
}
eq(sup(mn('4'), mi('th', { upright: true })), '4th', ['_($b,_th)'], 'an ordinal');
assert.ok(mathml(interpret(row(mi('P'), mo('('), mi('t'), mo('|'), mi('s'), mo(')'))), false).includes('>∣<'), 'a bar with words of its own is none of a pair');

eq(sup(mi('x'), mo('∗')), 'x star', ['_($b,_star)', '_star'], 'a star is no product');
eq(sup(mi('A'), mi('⊤')), 'capital A transpose', ['_($b,_transpose)'], 'a transposed matrix');
eq(sup(mn('0.1'), row(mo('∗'), mo('∗'))), '0.1 star star', ['_($b,_star-star)', '_star', '_star'], 'marks of significance');
eq(sup(mi('x'), row(mo('('), mi('k'), mo(')'))), 'x superscript open paren k close paren', ['_($b,_superscript,$h)'], 'an index in parentheses');
eq(sup(mi('x'), mi('nom', { upright: true })), 'x superscript nom', ['_($b,_superscript,$h)'], 'a word above');
eq(sup(mi('T'), row(mi('μ'), mi('ν'))), 'capital T superscript mu nu end superscript', ['_($b,_superscript,$h,_end-superscript)'], 'the indices of a tensor');
for (const [sign, name] of [['∼', 'tilde'], ['≅', 'isomorphism sign'], ['≃', 'equivalence sign']]) assert.equal(speech(interpret(row(mi('a'), { type: 'mover', base: mo('⟶'), script: mo(sign) }, mi('b')))), `a arrow with ${name} above b`, 'a relation at an arrow is a sign');
eq(sup(mi('x'), mn('2')), 'x squared', [], 'a power');
eq({ type: 'msubsup', base: mn('1.2'), low: row(mo('−'), mn('0.2')), high: row(mo('+'), mn('0.3')) }, '1.2 with plus 0.3 above and minus 0.2 below', ['_($b,_with-plus,$h,_above-and-minus,$l,_below)'], 'the errors of a number');
eq(row(mn('5.1'), mo('±'), mn('0.3'), mo('('), { type: 'mtext', text: 'stat' }, mo(')')), '5.1 plus or minus 0.3 open paren stat close paren', [], 'which error it is');
assert.ok(mathml(interpret(row(mn('0.3'), mo('('), { type: 'mtext', text: 'stat' }, mo(')'))), false).includes('\u2063'), 'no product of a number and a word in brackets');
eq(row(mi('f'), mo('('), mo('·'), mo(')')), 'f open paren dot close paren', ['_dot'], 'the place of an argument');
eq(row(mi('x'), mo('='), mo('⊥')), 'x equals bottom', ['_bottom'], 'the least element');
eq(row(mo('∼'), mn('5')), 'about 5', ['_about'], 'about a number');
eq(row(mi('x'), mo('∼'), mi('Uniform', { upright: true })), 'x is distributed as Uniform', ['_is-distributed-as'], 'a distribution');
assert.ok(!mathml(interpret(row(mi('T'), mo('|'), mi('M'), mo('['), mi('t'), mo('⟩'))), false).includes('ket'), 'the bar before M[t⟩, a step of a Petri net, begins no ket');
eq(mn('𝟎.𝟒𝟑'), 'bold 0.43', ['_bold-0.43'], 'a bold number');
eq({ type: 'menclose', notation: 'updiagonalstrike', base: mi('x') }, 'crossed out x', ['_(_crossed-out,$b)'], 'something crossed out');
eq(row(sup(mi('ρ'), row(mi('Q'), mi('LS', { upright: true }))), mo('('), mi('p'), mo(')')), 'rho superscript capital Q LS end superscript open paren p close paren', ['_($b,_superscript,$h,_end-superscript)'], 'a label above a function is no power');
eq(sup(mi('x'), row(mn('2'), mi('rank', { upright: true }))), 'x to the power 2 rank end power', [], 'a number of times a word is one');
eq(row(sup(row(), mn('13')), mi('C', { upright: true })), 'superscript 13 capital C', [], 'an isotope');
const before = (x) => mathml(interpret(x), false).replace(/<math[^>]*>|<\/math>/g, '');
assert.equal(before(row(sup(row(), row(mi('k'), mo('+'), mn('1'))), { type: 'msub', base: { type: 'mover', accent: true, base: mi('y'), script: mo('~') }, script: mi('i') })),
  '<mrow><mmultiscripts><mover accent="true"><mi>y</mi><mo>~</mo></mover><mi>i</mi><mrow></mrow><mprescripts/><mrow></mrow><mrow><mi>k</mi><mo>+</mo><mn>1</mn></mrow></mmultiscripts></mrow>', 'a step before its letter');
assert.match(before(row(sup(row(), mn('3')), { type: 'msub', base: mi('P'), script: mn('0') })), /<mmultiscripts><msub intent="_\(\$b,_sub,\$l\)">/, 'a term of an atom, no permutations');
assert.ok(!before(row(mo('∏'), { type: 'msubsup', base: row(), low: mi('k'), high: mi('m') }, { type: 'msub', base: mi('x'), script: mi('k') })).includes('mmultiscripts'), 'the limits of a product that stand beside it');
assert.match(before({ type: 'msub', base: mi('x'), script: row(mn('21'), mi('R', { upright: true })) }), /<mn>21<\/mn><mo>\u2063<\/mo><mi/, 'a letter behind a number in an index, no unit');
assert.match(before(sup(mi('e'), row(mi('μ'), { type: 'msub', base: mo('⋃'), script: mi('i') }, mi('B')))), /_to-the-power/, 'all of an exponent with a union');
assert.ok(mathml(interpret(row(mi('x'), mo('='), mo('('), mi('a'), mo(','), mi('b'), { type: 'msup', base: mo(')'), script: mi('⊤') })), false).includes('intent="_($b,_transpose)"><mrow arg="b"><mo>(</mo><mrow><mi>a</mi>'), 'the brackets and what they hold are the base');

{
  const range = (...kids) => { const tree = row(...kids); interpret(tree); readRange(tree); return speech(tree); };
  assert.deepEqual([range(mn('300'), mo('−'), mn('306')), range(mn('5'), mo('−'), mn('3')), range(mn('2'), mo('−'), mn('5'), mo('='), mi('x'))], ['300 to 306', '5 minus 3', '2 minus 5 equals x'], 'a range of numbers and differences');
}

// what MathCAT leaves out or gives up on when it stands flat
{
  const xml = (tree) => mathml(interpret(tree), false).replace(/<\/?math[^>]*>/g, '');
  const sub = (base, script) => ({ type: 'msub', base, script });
  assert.equal(xml(row(mo('('), mi('Z'), mo('+'), mi('P'), mo(')'))), '<mrow><mo>(</mo><mrow><mi>Z</mi><mo>+</mo><mi>P</mi></mrow><mo>)</mo></mrow>', 'brackets alone in a row hold one thing');
  assert.ok(xml(row(mo('('), mi('P'), mi('Q'), mo(')'), sub(row(), row(mi('j'), mi('k'))), mo('='), mi('c'))).includes('<msub><mrow></mrow>') === false, 'an index with nothing below it stands at the bracket before it, not at what follows');
  assert.ok(xml(row(mi('J'), mo('('), mi('a'), sub(mo('|'), mi('D')), mo(')'))).includes('<mo>(</mo><mrow><mi>a</mi><msub>'), 'a single bar between brackets');
  assert.ok(xml(row(mi('φ'), mi('μ'), mi('ν'))).includes('<mi>φ</mi><mo>\u2062</mo><mi>μ</mi><mo>\u2062</mo><mi>ν</mi>'), 'Greek letters in a row are no word');
  assert.ok(xml(row(mi('x'), mo('='), mo('|'), mi('A'), mo('|'), mo('−'), mn('1'))).includes('</mo></mrow><mo>−</mo>'), 'one less than |A|, not |A| times -1');
}
eq(row(mi('k'), mo('('), mo('∘'), mo('→'), mo('∘'), mo(')')), 'k open paren circle to circle close paren', ['_circle', '_circle'], 'a circle between nothing composes nothing');
eq(row(mi('f'), mo('∘'), mi('g')), 'f composed with g', [], 'between two functions it does');
eq(row(mi('f'), mo('∘'), mo('⋯'), mo('∘'), mi('g')), 'f composed with dot dot dot composed with g', [], 'and before dots');
eq(row(mn('2'), { type: 'mtext', text: '-' }, mi('silt', { upright: true })), '2 silt', ['_silt'], 'the hyphen of a name');
const over = (base, script) => ({ type: 'mover', base, script: mo(script), accent: true });
eq(row(mi('x'), mo('⊗'), over(mi('y'), '¯')), 'x tensor y bar', [], 'a bar over one letter');
eq(over(row(mi('x'), mo('⊗'), mi('y')), '¯'), 'quantity x tensor y end quantity bar', ['_(_quantity,$b,_with-a-bar)'], 'a bar over a product says where it begins and ends');
eq(over(mi('ϱ'), '¯'), 'rho bar', ['_($b,_bar)', '_rho'], 'a letter with words of its own');
eq(over(over(mi('x'), '¯'), '¯'), 'x bar bar', [], 'two bars over one letter');

{
  const third = { type: 'mfrac', top: mn('1'), bottom: mn('3'), bar: true };
  const root = { type: 'msqrt', base: mn('2') };
  assert.deepEqual([[root, mi('x')], [root, mo(','), mi('x')]].map((kids) => speech(interpret(row(...kids)))), ['the square root of 2 end root x', 'the square root of 2 comma x'], 'x is behind the root, not below it');
  const told = (...kids) => speech(interpret(row(...kids)));
  const over = (top, bottom) => ({ type: 'mfrac', top: mi(top), bottom: mi(bottom), bar: true });
  assert.ok(mathml(row(over('a', 'b'), mi('c')), false).includes('<mfrac intent="_(_the-fraction,$n,_over,$d,_end-fraction)">'), 'MathCAT says "a over b c" of this and of a over the product of b and c');
  assert.ok(!mathml(row(over('a', 'b'), mo('+'), mi('c')), false).includes('intent'), 'and nothing is in doubt here');
  // told alike, each would be right for the other
  const up = (base, script) => ({ type: 'msup', base, script }); const down = (base, script) => ({ type: 'msub', base, script });
  const ket = row(mo('|'), mi('α'), mo('⟩'));
  assert.deepEqual([told(down(ket, mo('−'))), told(down(row(ket), mo('−'))), told(mo('|'), down(mi('α'), mo('−')), mo('⟩')), told(mo('|'), mi('a'), mo(','), mi('b'), mo('⟩')), told(mo('|'), row(mi('a'), mo(','), mi('b')), mo('⟩'))], ['ket alpha end ket sub minus', 'ket alpha end ket sub minus', 'ket alpha sub minus', 'ket a comma b end ket', 'ket a comma b end ket'], 'what a ket holds');
  assert.deepEqual([told(up(mi('K'), row(mo('−'), mn('2')))), told(up(mi('z'), mo('∗')), mi('w')), told(mi('f'), mo('∗'), mi('g')), told(up(down(mi('M'), mi('B')), mo('∗'))), told(down(mi('M'), up(mi('B'), mo('∗')))), told(up(down(mi('α'), mo('+')), mo('∗'))), told(mi('𝝁'), mi('μ')), told(mi('a'), mo('/'), mi('b'), mi('c')), told(mi('a'), mo('/'), mi('b'), mo('+'), mi('c'))],
    ['capital K to the minus 2', 'z star w', 'f asterisk g', 'capital M star sub capital B', 'capital M sub capital B star end sub', 'alpha sub plus star', 'bold mu mu', 'a slash b c', 'a slash b plus c'], 'two formulas have two names');
  assert.deepEqual([told(third, mi('x')), told(third, mo('('), mi('x'), mo(')')), told(third, mo('‖'), mi('x'), mo('‖')), told(third, mo('+'), mi('x')), told(mi('x'), third), told(mo('‖'), third, mo('‖'))],
    ['the fraction 1 over 3 end fraction x', 'the fraction 1 over 3 end fraction open paren x close paren', 'the fraction 1 over 3 end fraction double vertical bar x double vertical bar', 'the fraction 1 over 3 end fraction plus x', 'x 1 over 3', 'double vertical bar 1 over 3 double vertical bar'], 'x is behind the third, not below it');
}

{
  // 0.4 RA is no current of ronna-amps, unless a package writes the units
  const told = (name, hasUnits) => { const word = { type: 'mi', text: name, upright: true }; keepNamesWhole(row(mn('2'), word), false, hasUnits); return !!word.whole; };
  assert.deepEqual([told('RA'), told('MC'), told('MW'), told('GV'), told('ms'), told('MC', true)], [true, true, false, false, false, false], 'short names behind a number');
}

{
  // 1,200 and 1, 200 look alike to TeX
  const listed = (...groups) => groups.flatMap((g, i) => (i ? [mo(','), mn(g)] : [mn(g)]));
  const told = (...kids) => { const tree = row(...kids); joinThousands(tree); return speech(interpret(tree)); };
  assert.deepEqual([told(...listed('1', '200')), told(mi('N'), mo('='), ...listed('12', '000')), told(mi('N'), mo('='), ...listed('10', '000', '000'), mo(',')), told({ type: 'mfrac', top: mn('1'), bottom: row(...listed('10', '000')), bar: true })],
    ['1,200', 'capital N equals 12,000', 'capital N equals 10,000,000,', '1 over 10,000'], 'thousands');
  assert.deepEqual([told(...listed('50', '100')), told(...listed('100', '200', '300')), told(mo('['), ...listed('1', '200'), mo(']')), told(...listed('1', '200'), mo(','), mo('…')), told(...listed('0', '100'))],
    ['50 comma 100', '100 comma 200 comma 300', 'open bracket 1 comma 200 close bracket', '1 comma 200 comma dot dot dot', '0 comma 100'], 'lists of numbers');
}

{
  // S = Z[p+q] in a table is a chemical equation for MathCAT, unless something stands behind the table
  const lines = () => ({ type: 'mtable', rows: [[mi('S'), row(mo('='), mi('Z'), mo('['), mi('p'), mo('+'), mi('q'), mo(']'))], [mi('T'), mi('U')]] });
  for (const x of [lines(), row(mo('{'), lines()), row(row(lines()))]) assert.ok(mathml(x, false).endsWith('<mo>\u2063</mo></mrow></math>'), 'a separator behind the table');
  assert.ok(!mathml(row(lines(), mo(',')), false).endsWith('<mo>\u2063</mo></mrow></math>'), 'only where nothing stands behind it');
}

{
  // C‖f‖^k(1+t): the closing bar carries the script, and MathCAT keeps f to itself
  const xml = (...kids) => { const x = row(...kids); return mathml(interpret(x) ?? x, false); };
  const last = { type: 'msubsup', base: mo('‖'), low: mi('H'), high: mi('k') };
  assert.match(xml(mo('≤'), mi('C'), mo('‖'), mi('f'), last, mo('('), mn('1'), mo('+'), mi('t'), mo(')')), /<msubsup[^>]*><mrow[^>]*_double-vertical-bar,\$a,_double-vertical-bar[^>]*><mo[^>]*>‖<\/mo><mi arg="a">f<\/mi>/, 'a norm behind a factor is one thing');
  // the t of ᵗS, with scripts that have words
  const upperLeft = () => sup(row(), mi('t'));
  const scripts = { type: 'msubsup', base: mi('S'), low: row(mi('a'), mo(','), mi('B')), high: row(mi('ρ'), mi('τ')) };
  assert.match(xml(upperLeft(), scripts), /<mmultiscripts><msubsup intent=/, 'an upper left index stands before the letter with them');
  assert.ok(!xml(upperLeft(), mi('S')).includes('\u2063'), 'and nothing parts the two');
}
{
  // MathCAT would say "X of 1", "times 1" and "member of n"
  const isSquare = (...kids) => { const x = row(...kids); sameSigns(x, mathml(x, false)); return mathml(x, false).includes('_(_open-bracket,$a,_close-bracket)'); };
  const square = (...kids) => [mo('['), ...kids, mo(']')];
  assert.ok(isSquare(mi('X'), ...square(mn('1'))) && isSquare(mo('('), mi('S'), mo('/'), mi('U'), mo(')'), ...square(mn('1'))) && isSquare(mi('i'), mo('∈'), ...square(mi('n'))), 'square brackets with one thing in them are said');
  assert.ok(!isSquare(mi('E'), ...square(mi('X'))), 'but the mean value stays "E of X"');
  assert.match(mathml(row(mi('A'), mo('⊠'), mi('B')), false), /intent="_boxed-times"/, 'no square');
}
{
  // signs MathCAT takes for the begin of something large, has no words for, or cannot part from their stroke
  const xml = (...kids) => { const x = row(...kids); return mathml(interpret(x) ?? x, false); };
  for (const [sign, words] of [['⋒', 'double-intersection'], ['∁', 'complement'], ['⩽̸', 'is-not-less-than-or-equal-to'], ['⏦', 'alternating-current']]) assert.ok(xml(mi('a'), mo(sign), mi('b')).includes(` intent="_${words}">`), `${sign} is said by its words`);
  assert.ok(!xml(mi('a'), mo('≮'), mi('b')).includes('intent'), 'one with a character of its own needs none');
  // an exponent it would cut short, though it is a script itself
  assert.match(xml(sup(mi('e'), sup(mi('e'), row(mo('−'), mo('∬'), mi('f'))))), /^<math[^>]*><mrow><msup intent=/, 'e^{e^{−∬f}} is said whole');
  assert.ok(!xml(sup(mi('x'), sup(mi('y'), mn('2')))).includes('intent'), 'x^{y^2} is by itself');
  assert.match(xml(mi('a'), { type: 'mi', text: 'mod', upright: true, operator: true }, mi('b')), /<mo>mod<\/mo>/, 'what follows mod is not lost');
  // H¹(X) is no first power of H of X
  assert.match(xml(sup(mi('H'), mn('1')), mo('('), mi('X'), mo(')')), /_superscript/, 'H¹(X)');
  assert.ok(!xml(sup(mi('f'), mn('2')), mo('('), mi('x'), mo(')')).includes('_superscript'), 'f²(x) stays a square');
  assert.match(xml(mn('7'), { type: 'mi', text: 'pH', upright: true }), /intent="_pH"/, 'no picohenries');
  assert.match(xml(mo('('), { type: 'msub', base: mo('|'), script: row(mi('t'), mo('='), mn('0')) }, mo(')')), /<mo intent="_vertical-bar">∣<\/mo>/, 'a bar with an index and nothing before it');
  const inside = row(mo('('), mi('f'), mo(')'));
  assert.ok(!xml(inside, { type: 'msub', base: mo('|'), script: row(mi('t'), mo('='), mn('0')) }).includes('vertical-bar'), 'behind a bracket it says where the value is taken');
  assert.ok(!xml({ type: 'msubsup', base: mo('∫'), low: mn('0'), high: mn('1') }, mo('('), mi('x'), mo(')')).includes('_superscript'), 'limits are no marks');
  assert.ok(!xml({ type: 'msubsup', base: mo('∫'), low: mi('c'), high: sup({ type: 'mover', base: mi('g'), script: mo('¯'), accent: true }, mo('∨')) }, mi('f')).includes('power'), 'nor a power, whatever stands in them');
}
{
  // MathCAT says "the imaginary part of" for each im and Im, also for an image
  eq(row(mi('im', { upright: true }), mi('f')), 'im f', ['_im'], 'an image');
  eq(row({ type: 'mtext', text: 'im' }, mi('f')), 'im f', ['_im'], 'typed as text');
  eq(row(mi('Im', { upright: true }), mi('g')), 'Im g', ['_Im'], 'what may be either');
}
{
  // words that would be right for another formula
  const told = (...kids) => { const tree = interpret(row(...kids)); return [speech(tree), mathml(tree, false).replace(/<\/?math[^>]*>/g, '')]; };
  const [list, exists, calls, both] = [
    told(mo('['), mi('a'), mo('|'), mo('…'), mo('|'), mi('b'), mo(']')),
    told(mo('{'), mi('C'), mo('|'), mo('∃'), mi('A'), mo('}')),
    told(mi('S'), mo('('), mi('t'), { type: 'msup', base: mo(')'), script: mi('n') }),
    told(mi('V'), mo('|'), mi('a'), mo('='), mi('b'), mo('≤'), mi('W'), mo('|'), mi('c')),
  ];
  assert.equal(list[1].match(/intent="_vertical-bar"/g).length, 2, 'the bars of a list are no pair');
  assert.match(exists[0], /capital C such that there exists/, 'such that, also before a quantifier');
  assert.match(exists[1], /intent="_such-that"/);
  assert.match(calls[1], /<mi>S<\/mi><mo>\u2063<\/mo><msup>/, 'S(t)^n is not S times something');
  assert.match(both[1], /intent="_(vertical-bar|given)"[\s\S]*intent="_(vertical-bar|given)"/, 'what has a relation in it is no absolute value');
  const marked = told({ type: 'msup', base: row(mo('['), mi('a'), mo(']')), script: row(mo('†'), mo(','), mo('‡')) });
  assert.deepEqual([/dagger double dagger$/.test(marked[0]), /power/.test(marked[0]), /_dagger-double-dagger/.test(marked[1])], [true, false, true], 'marks are no power');
}

{
  // MathCAT leaves out what double brackets with a script hold, and says "s evaluated at 2 minus the same expression evaluated at ω" of [s]_ω^2: brackets have bounds only where there is an integral
  const xml = (...kids) => { const x = row(...kids); return mathml(interpret(x) ?? x, false); };
  const scripts = (sign, low, high) => ({ type: 'msubsup', base: mo(sign), low, high });
  assert.match(xml(mo('⟦'), mi('E'), sup(mo('⟧'), row(mo('['), mn('1'), mo(']')))), /<msup[^>]*><mrow[^>]*><mo>⟦<\/mo>/, 'double brackets are one thing');
  assert.match(xml(mo('['), mi('s'), scripts(']', mi('ω'), mn('2'))), /intent="_\(\$b,_sub,\$l,_squared\)"/, 'two scripts are no limits');
  const from = (letter, n) => row(mi(letter), mo('='), mn(n));
  assert.match(xml(mo('['), mi('G'), scripts(']', row(mi('m'), mo(','), mi('k')), mo('†'))), /_end-sub,_dagger\)"/, 'an entry of a matrix');
  assert.match(xml(mo('['), mi('h'), scripts(']', from('k', '1'), mi('K'))), /_from,\$s,_to,\$h\)"/, 'a list');
  assert.ok(![[from('x', '0'), from('x', '1')], [mn('0'), mn('1')], [mn('0'), mi('T')], [mi('a'), mi('b')], [row(mn('21'), mo('/'), mn('32')), { type: 'mfrac', top: mn('3'), bottom: mn('4') }]].some(([low, high]) => xml(mo('∫'), mi('f'), mo('='), mo('['), mi('F'), scripts(']', low, high)).match(/_sub|_for/)), 'and limits stay limits');
  assert.ok(!xml(mo('∫'), mi('v'), mo('='), mo('['), mi('u'), scripts(']', mi('c'), mn('2'))).match(/_sub|_for/), 'any two');
  assert.ok(xml(mo('∫'), mi('f'), mo('='), mo('['), mi('h'), scripts(']', from('k', '1'), mi('K'))).includes('_for'), 'nor there is a list');
  const at = (index) => ({ type: 'msub', base: mi('τ'), script: mi(index) });
  assert.ok(!xml(mo('∫'), mi('f'), mo('='), mo('['), mi('F'), scripts(']', at('e'), at('s'))).includes('_sub,$l'), 'ends with an index');
  assert.deepEqual(['a b', '0 k', '0 1'].map((ends) => { const [low, high] = ends.split(' ').map((c) => (/\d/.test(c) ? mn(c) : mi(c))); return xml(mo('['), mi('N'), scripts(']', low, high)).includes('_sub'); }), [true, true, false], 'without an integral only numbers are bounds');
}

{
  // what the formula shows to be an index is no power, also for a letter that the paper raises to numbers; all else keeps "to the"
  const sup = (base, script) => ({ type: 'msup', base, script: { ...script, raises: 'number' } });
  const said = (...kids) => { const x = row(...kids); return speech(interpret(x) ?? x); };
  const low = (base, ...script) => ({ type: 'msub', base, script: script.length > 1 ? row(...script) : script[0] });
  const applied = [mo('('), mi('X'), mo(')')];
  assert.deepEqual([said(sup(mi('H'), mn('0')), ...applied), said(sup(mi('H'), mi('i')), ...applied), said(sup(mi('y'), mi('j')), low(mi('g'), mi('j'), mi('k'))), said({ type: 'msubsup', base: mi('x'), low: mi('i'), high: mi('j') }, low(mi('k'), mi('j')))],
    ['capital H superscript 0 open paren capital X close paren', 'capital H superscript i open paren capital X close paren', 'y superscript j g sub j k end sub', 'x sub i superscript j k sub j'], 'indices');
  const pair = (between) => [mo('('), mn('0'), mo(between), mi('x'), mo(','), mo('−'), mi('P'), mo(')')];
  assert.deepEqual([',', '≤'].map((sign) => said(sup(mi('H'), mi('i')), ...pair(sign)).includes('superscript')), [true, false], 'arguments apart by a comma, but not the bounds of numbers');
  assert.deepEqual([said(sup(mi('H'), mn('2')), ...applied), said(low(mi('a'), mi('j')), sup(mi('y'), mi('j'))), said(low(mi('𝔽'), sup(mi('p'), mi('k'))), low(mi('a'), mi('k'))), said(sup(mi('ℝ'), mi('n')), ...applied), said({ type: 'munder', base: mo('∑'), script: mi('k') }, low(mi('a'), mi('k'), mi('l')), sup(mi('x'), mi('k'))), said(low(mi('X'), mi('k'), mi('l')), mo('='), mo('∫'), sup(mi('r'), mi('k')), sup(mi('s'), mi('l')), mi('d'), mi('r')), said(sup(mi('H'), mi('k')), mo('('), mi('ε'), mo('+'), mi('M'), mo(')'))].filter((x) => x.includes('superscript')), [], 'powers');
}

// MathCAT says "1.3 bytes"; mathlist.js marks a letter that stands right behind a number
eq(row(mn('1.3'), mi('B', { upright: true, isNoUnit: true })), '1.3 capital B', ['_B'], 'the name of a size');
eq(row(mn('5'), mi('m', { upright: true })), '5 m', [], 'a unit stays one');

{
  // ({\\bf u, I}): the comma stands in a group, and a reader takes u and I for the ends of an interval where it is not set apart
  const pair = (before, ...behind) => mathml(interpret(row(...before, mo('('), row(mi('u'), mo(','), mi('I')), mo(')'), ...behind)), false).includes('<mo>\u2063</mo><mo>,</mo>');
  assert.deepEqual([pair([], mo('='), mn('1')), pair([mi('g'), mo('=')]), pair([mi('x'), mo('∈')])], [true, true, false], 'a pair in a group');
}

{
  const name = (text, type = 'mtext', hasChemistry = false) => { const x = { type, text, upright: true }; keepNamesWhole(x, hasChemistry); return mathml(x, false).replace(/<[^>]*>/g, ''); };
  assert.deepEqual([name('InPP'), name('PIS', 'mi'), name('mix'), name('GHz'), name('min'), name('PIS rate')], ['InPP\u2063', 'PIS\u2063', 'mix\u2063', 'GHz', 'min', 'PIS rate'], 'a name in capitals is not taken apart, a unit stays one');
  assert.deepEqual(['RBF', 'NPR', 'NaCl', 'CNN'].map((text) => name(text, 'mi', true).endsWith('\u2063')), [true, true, false, false], 'in a paper with chemistry only what no elements spell');
}

// what only the whole formula tells
const told = (...kids) => { const x = clarify(interpret(row(...kids))); const xml = mathml(x, false); sameSigns(x, xml); return [speech(x), xml]; };
const signsOf = (s) => [...s].map((c) => (/\p{L}/u.test(c) ? mi(c) : /\d/.test(c) ? mn(c) : mo(c)));
const at = (base, low, high) => ({ type: high ? 'msubsup' : 'msub', base, ...(high ? { low, high } : { script: low }) });
// ([q])ᵥ and ‖[q]‖ᵥ hold the inner brackets, not the sign that parts these from the outer ones
for (const [open, close] of ['()', '‖‖']) assert.match(told(mo(open), ...signsOf('[q]'), at(mo(close), mi('V')))[1], /<mrow arg="a"><mo>\u2063<\/mo><mrow [^>]*><mo>\[<\/mo><mi arg="a">q/, 'brackets right in others');
{
  const isUpper = (...kids) => { const [words, xml] = told(...kids); assert.equal(/superscript/.test(words), /_superscript/.test(xml), words); return /superscript/.test(words); };
  const g = at(mi('g'), row(mi('i'), mi('j')));
  // of a letter that the paper raises to numbers too
  const raised = (base, script) => sup(base, { ...script, raises: 'number' });
  assert.ok(isUpper(g, mi('d'), sup(mi('x'), mi('i'))) && isUpper(sup(mi('γ'), mi('μ')), at(mi('D'), mi('μ'))), 'the indices of tensors');
  assert.ok(!isUpper(raised(mi('x'), mi('i')), mo('+'), at(mi('a'), mi('i'))) && !isUpper(at(mo('∑'), mi('μ')), raised(mi('x'), mi('μ')), at(mi('a'), mi('μ'))) && !isUpper(sup(mi('e'), mi('i')), g), 'powers stay');
  assert.ok(isUpper(at(mi('Σ'), mn('1'), mn('0'))) && isUpper(sup(mi('ℙ'), mn('1'))) && isUpper(at(mi('Σ'), mn('2'), mi('p'))) && isUpper(at(mi('π'), mi('t'), mi('e'))) && isUpper(sup(mi('φ'), mi('ℳ'))), 'names above');
  assert.match(told(mi('A'), at(mo('≤'), mi('m'), mi('p')), mi('B'))[1], /_superscript/, 'a relation');
  assert.ok(!isUpper(at(mi('R'), row(mi('i'), mi('j')), mn('2'))) && !isUpper(at(mo('⋃'), row(mi('i'), mo('='), mn('1')), mi('n')), at(mi('A'), mi('i'))), 'squares and bounds');
  const inverse = row(mo('−'), mn('1'));
  assert.match(told(sup(mi('f'), inverse), ...signsOf('(U)'))[1], /_superscript/, 'f⁻¹(U)');
  assert.ok(!told(sup(mi('sin', { upright: true, operator: true }), inverse), ...signsOf('(x)'))[1].includes('_superscript'), 'the inverse sine is known');
}
{
  const [words, xml] = told(sup(row(), mn('2')), at(mi('P'), mn('1')));
  assert.ok(words === 'superscript 2 capital P sub 1' && xml.includes('<mmultiscripts><msub intent="_($b,_sub,$l)">'), 'a term symbol');
  assert.equal(told(at(row(), mn('92'), mn('238')), mi('U', { upright: true }))[0], 'sub 92 superscript 238 capital U', 'a nuclide');
}
{
  const d = mo('∂');
  assert.ok(told(d, mi('M'))[1].includes('<mo intent="_partial">'), 'a boundary');
  assert.ok(![told(mo('∂'), mi('u'), mo('/'), mo('∂'), mi('t')), told({ type: 'mfrac', bar: true, top: row(mo('∂'), mi('u')), bottom: row(mo('∂'), mi('t')) }), told(at(mo('∂'), mi('t')), mi('u'))].some(([, xml]) => xml.includes('_partial')), 'derivatives');
}
assert.deepEqual(['p·x', '2·3', '2·x'].map((s) => told(...signsOf(s))[1].includes('_dot')), [true, false, false], 'the dot of vectors');
assert.ok(!told(mi('∇'), mo('·'), mi('u'))[1].includes('intent'), 'a divergence');
assert.deepEqual(['L/K', 'ℤ/n', 'k/m', '1/2'].map((s) => told(...signsOf(s))[1].includes('_over')), [true, true, false, false], 'extensions and quotients');
{
  const isSaid = (...kids) => told(...kids)[1].includes('<mo>\u2063</mo><mrow intent="_(_open-bracket,$a,_close-bracket)">');
  const A = mi('A', { upright: true });
  assert.ok(isSaid(mi('k'), mo('['), A, mo(']')) && isSaid(...signsOf('V[S]+[S]')), 'amounts');
  assert.ok(!isSaid(...signsOf('F[ρ]')) && !isSaid(mi('E'), mo('['), A, mo(']')), 'arguments');
  assert.ok(told(mi('𝔼'), mo('['), mi('X'), sup(mo(']'), mn('2')))[1].includes('<mo>\u2061</mo>'), 'the square of a mean');
}
{
  const isNamed = (s) => told(...signsOf(s))[1].includes('_open-brace');
  assert.deepEqual(['{H,q}=r', '{x}=x'].map(isNamed), [true, true], 'brackets and fractional parts');
  assert.deepEqual(['x∈{a,b}', '{x|x>0}', '{1,2}', '{a,b,c}', 'A∖{x}', 'B∪{b}'].map(isNamed), Array(6).fill(false), 'sets');
}
{
  const PARTED = [/<mi>y<\/mi><mo>\u2063<\/mo><mrow><mo>\(/, /<\/mrow><mo>\u2063<\/mo><mi>N<\/mi>/, /<\/mrow><mo>\u2063<\/mo><mi>Z<\/mi>/];
  ['∃y(x<y)', '(λx.M)N', 'R(X,Y)Z'].forEach((s, i) => assert.match(told(...signsOf(s))[1], PARTED[i], s));
  assert.match(told(mi('n'), mo('≡'), mn('1'), mo('('), mi('mod', { upright: true, operator: true }), mn('4'), mo(')'))[1], /<mn>1<\/mn><mo>\u2063<\/mo>/, '1 (mod 4)');
  for (const s of ['a(b+c)', '(a+b)N', 'f(x,y)z']) assert.ok(!told(...signsOf(s))[1].includes('\u2063</mo><mrow><mo>(') && !told(...signsOf(s))[1].endsWith('\u2063</mo><mi>N</mi></mrow></math>'), s);
}
{
  const norm = (last) => told(mo('‖'), mi('x'), last)[1];
  assert.match(norm(at(mo('‖'), mn('2'))), /_double-vertical-bar,\$a,_double-vertical-bar/, 'a norm with an index');
  assert.match(norm(at(mo('‖'), mn('2'), mn('2'))), /_squared/, 'and its square');
  assert.ok(!norm(mo('‖')).includes('_double-vertical-bar,'), 'one without');
}
assert.ok(told(...signsOf('◇p'))[1].includes('_diamond') && told(...signsOf('ℂℙ'))[1].includes('_blackboard-capital-C') && !told(...signsOf('ℂ'))[1].includes('intent'), 'diamond and projective space');
assert.ok(told(mi('IL', { upright: true }), { type: 'mtext', text: '-' }, mn('6'))[1].includes('intent="_hyphen"'), 'a hyphen before a number');
{
  assert.deepEqual([told(...signsOf('△A≅△B'))[0], told(...signsOf('X≅Y'))[0]], ['triangle capital A is congruent to triangle capital B', 'capital X is isomorphic to capital Y'], '≅');
  assert.ok(told(...signsOf('X≅Y'))[1].includes('_is-isomorphic-to'), 'in both voices');
  assert.ok(told(...signsOf('a≡b('), mi('mod', { upright: true, operator: true }), mi('n'), mo(')'))[1].includes('_is-equivalent-to'), '≡ with a modulus');
}
assert.ok(told(...signsOf('{a,b}'))[1].includes('_open-brace'), 'braces alone');
{
  const words = (base, ...script) => { const tree = interpret(sup(base, script.length > 1 ? row(...script) : script[0])); readSpans(tree); return speech(tree); };
  const from = (a, b, stroke = mo('−')) => [mn(a), stroke, mn(b)];
  assert.deepEqual([words(mi('I'), ...from('2020', '2024')), words(mi('I'), ...from('2020', '2024', { type: 'mtext', text: '–' })), words(mi('x'), ...from('12', '10')), words(mn('2'), ...from('10', '12')), words(mi('I'), { type: 'mtext', text: '2020-2024' })],
    ['capital I superscript 2020 to 2024 end superscript', 'capital I superscript 2020 to 2024 end superscript', 'x to the power 12 minus 10 end power', '2 to the power 10 minus 12 end power', 'capital I superscript 2020-2024'], 'years above a letter');
  assert.deepEqual([words(row(), ...from('8', '10')), words(row(), ...from('10', '8'))], ['superscript 8 to 10 end superscript', 'superscript 10 minus 8 end superscript'], 'from one power of the 10 in the text to the other');
}
// what the other formulas of the paper tell
const paper = (...formulas) => {
  const doc = formulas.map((kids) => { const tree = clarify(interpret(row(...kids))); return { role: 'Formula', kids: [], tree, alt: speech(tree), mathml: mathml(tree, false), display: false }; });
  readPaper(doc);
  for (const x of doc) sameSigns(x.tree, x.mathml);
  return doc;
};
{
  const ring = () => [mi('x'), mo('∘'), mi('y')];
  const entry = (n) => [at(mi('x'), mn(n)), at(mi('y'), mn(n))];
  const words = (...others) => paper(ring(), ...others)[0].alt;
  assert.deepEqual([words(), words([...ring(), mo('='), mo('('), ...entry('1'), mo(','), mo('…'), mo(','), ...entry('9'), mo(')')]), words([...ring(), mo('='), mo('('), mi('x'), mo('('), mi('y'), mo(')'), mo(')')])],
    ['x composed with y', 'x circle y', 'x composed with y'], 'a product of entries composes nothing');
}
{
  const ring = (...others) => paper([sup(mi('θ'), mo('∘'))], ...others.map((x) => [sup(x, mo('∘'))]))[0].alt;
  assert.deepEqual([ring(), ring(mi('b')), paper([sup(mn('30'), mo('∘'))])[0].alt], ['theta circle', 'theta circle', '30 degrees'], 'a letter no word calls an angle, and a number');
}
{
  const square = (n) => paper([sup(mi('w'), row(mo('∗'), mn('2')))], [sup(mi('w'), row(mo('∗'), mi(n)))])[0].alt;
  assert.deepEqual([square('n'), square('T')], ['w superscript star 2 end superscript', 'w star squared'], 'a square beside a transpose, and one of many beside w∗w∗…∗w');
}
{
  const steps = (...all) => paper(...['−1', '0', ...all].map((s) => [sup(mi('U'), s.length > 1 ? row(...signsOf(s)) : mn(s))]))[0].alt;
  assert.deepEqual([steps('n+1'), steps('n+1', 'n−1')], ['capital U to the minus 1', 'capital U superscript minus 1'], 'an inverse, and the step before the first');
  const other = paper([sup(mi('V'), row(...signsOf('−1')))], ...['−1', 'n+1', 'n−1'].map((s) => [sup(mi('U'), row(...signsOf(s)))]), [sup(mi('U'), mn('0'))]);
  assert.equal(other[0].alt, 'capital V superscript minus 1', 'another letter at that step');
}
{
  const cases = (...laws) => [mi('m'), mo('∼'), mo('{'), { type: 'mtable', rows: laws.map((s) => [row(...signsOf(s)), row(...signsOf('c=1'))]) }];
  assert.deepEqual([cases('q(·|a)', 'r(·|a)'), cases('q(a)', 'r(a)')].map((kids) => /distributed as|tilde/.exec(paper(kids)[0].alt)[0]), ['distributed as', 'tilde'], 'one law in each case');
}
{
  const list = (low, ...high) => told(mo('{'), mi('x'), at(mo('}'), low, row(...high)))[0];
  assert.deepEqual([list(mn('1'), ...signsOf('W(i)')), list(mi('L'), mn('2'), mi('k'))].map((s) => / superscript | to the power /.exec(s)[0].trim()), ['superscript', 'to the power'], 'the last of a list, and a power of a norm');
}
{
  const family = (...more) => told(mo('{'), at(mi('x'), mi('n')), at(mo('}'), row(...signsOf('n∈ℕ'))), ...more)[0].replace(/^.*?, /, '');
  assert.deepEqual([family(), family(mo('⊂'), mi('S'))], ['for n in blackboard capital N', 'for n in blackboard capital N end range is a subset of capital S'], 'all of them are in S, and not ℕ');
}
{
  const part = (...more) => told({ type: 'mi', text: 'ℑ', isPartOf: 'the imaginary part of' }, ...more)[0];
  assert.deepEqual([part({ type: 'munder', base: mo('∫'), script: mi('C') }, mi('f')), part(mo('∮'), mi('f'))].map((s) => /^the imaginary part of (the )?(contour )?integral/.test(s)), [true, true], 'the part of an integral, whose limits stand below it');
}
{
  const entry = (...low) => told(mo('('), mi('B'), at(mo(')'), low.length > 1 ? row(...low) : low[0], row(...signsOf('−1'))))[0].replace(/^.*?close paren /, '');
  assert.deepEqual([entry(mi('i'), mi('j')), entry(mi('i'))], ['to the minus 1 sub i j end sub', 'sub i to the minus 1'], 'an entry of an inverse, and the inverse of the i-th');
}
{
  const isBar = (s, ...others) => paper(s, ...others)[0].mathml.includes('_vertical-bar');
  const [V, x, norm] = [() => signsOf('|V(G)|'), () => signsOf('|x|'), () => [mo('|'), at(mi('x'), mi('i')), mo('|')]];
  const inSpace = (letter, high) => [mi('x'), mo('∈'), sup(mi(letter), high)];
  assert.deepEqual([isBar(V()), isBar(V(), signsOf('v∈V(G)')), isBar(V(), signsOf('v∈V'))], [false, true, false], 'the size of V(G) where something is in it');
  assert.deepEqual([isBar(x()), isBar(x(), inSpace('ℝ', mi('n'))), isBar(x(), signsOf('x∈ℝ')), isBar(x(), inSpace('ℂ', mo('∗')))], [false, true, false, false], 'vectors');
  assert.ok(!isBar(norm(), inSpace('ℝ', mi('n'))) && isBar(signsOf('|x−y|'), inSpace('ℝ', mi('n'))), 'a part of one, and their difference');
  assert.ok(isBar(signsOf('|S∩T|')) && isBar(signsOf('|G:H|')) && isBar(signsOf('|𝐱−𝐲|')) && !isBar(signsOf('|a−b|')) && !isBar(signsOf('|f(x)|'), inSpace('ℝ', mi('n'))), 'what the bars hold tells it');
  const path = (to) => [mi('γ'), mo(':'), ...signsOf('[0,1]→'), mi(to)];
  assert.deepEqual([isBar(signsOf('|γ|'), path('M')), isBar(signsOf('|γ|'), path('ℝ'))], [true, false], 'a path, and a function');
  assert.match(paper([mo('|'), mi('A'), sup(mo('|'), mn('2'))])[0].mathml, /_vertical-bar,\$a,_vertical-bar/, 'no determinant');
}
{
  // x¹, x² are the places of a vector; a sum with r⁻⁴ is reckoned
  const r = (high) => sup(mi('r'), high);
  const words = (...first) => paper([r(mn('2'))], first).map((x) => x.alt);
  assert.deepEqual([words(r(mn('1')), mo(','), r(mn('2')))[0], words(r(row(mo('−'), mn('4'))), mo('+'), r(mn('1')))[0]], ['r superscript 2', 'r squared'], 'places and powers');
}
{
  const words = (...formulas) => paper(...formulas)[0].alt;
  const mean = () => [at(mi('𝔼'), row(...signsOf('x∼D'))), ...signsOf('[x]')];
  assert.deepEqual([words(signsOf('y∼D')), words(signsOf('y∼D'), mean()), words(signsOf('y∼z'), mean()), words(signsOf('X∼N(0,1)'))].map((s) => /tilde|distributed/.exec(s)[0]), ['tilde', 'distributed', 'tilde', 'distributed'], 'laws');
  const edges = [at(mi('E'), row(...signsOf('i∼j')))];
  assert.ok(/tilde/.test(words(edges)) && /tilde/.test(words(signsOf('(a+b)∼N(x,y)'))), 'edges and counts are none');
}
assert.deepEqual(['X/∼', '(X/∼,d)'].map((s) => { const [x] = paper(signsOf(s)); return [/distributed/.test(x.alt), x.mathml.includes('_tilde')]; }), [[false, true], [false, true]], 'a quotient');
assert.deepEqual([[...signsOf('g(m)⟶'), { type: 'mfrac', top: mn('1'), bottom: mi('m'), bar: true }], signsOf('h⟶0'), signsOf('p⟶−p'), signsOf('f:A⟶B')].map((kids) => told(...kids)[0]),
  ['g open paren m close paren goes to 1 over m', 'h goes to 0', 'p goes to minus p', 'f colon capital A to capital B'], 'a long arrow tells a limit as the short one does');
assert.deepEqual([[at(mi('Q'), mi('α')), ...signsOf('{g(x)|D}')], [mi('S'), ...signsOf('{x|x>0}')], [mi('y'), mo('∈'), ...signsOf('{g(x)|D}')]].map((kids) => /such that|given/.exec(told(...kids)[0])?.[0]),
  ['given', 'such that', 'such that'], 'the quantile of something where something is known, and a set');
{
  const [closure, V] = [(base) => read(sup(base, row(sup(mi('H'), mi('s')), mo('('), mi('Ω'), mo(')'))))[0].replace(/^.*?(?=to the power|superscript)/, ''), (...kids) => ({ type: 'mover', base: row(...kids), script: mo('¯'), accent: true })];
  const isSpace = (s) => /^superscript capital H .* end superscript$/.test(s);
  assert.deepEqual([closure(V(mi('V'))), closure(V(at(mi('V'), mn('0')), ...signsOf('(Ω)'))), closure(mi('e'))].map(isSpace), [true, true, false], 'the space a closure is taken in');
}
eq(row(mo('('), mi('P'), mi('u'), sup(mo(')'), { type: 'mover', base: row(), script: mo('^'), accent: true })), 'open paren capital P u close paren hat', ['_($b,_hat)'], 'a hat behind the brackets it is meant for');
// ---- a cell that is one letter with a sign above it, and formulas of every shape: none may end the PDF ----
{
  const cell = () => sup(mi('x'), mi('i'));
  const [words] = read({ type: 'mtable', rows: [[cell(), mi('y')], [null, cell()]] });
  assert.match(words, /x/);

  let seed = 7;
  const below = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor(seed / 65536) % n; };
  const one = (list) => list[below(list.length)];
  const leaf = () => one([
    () => mi(one([...'abijkmnxtTRGSαβμνθφℝ𝔼'])), () => mo(one([...'=+−×,;:|‖()[]{}∑∏∫∈→∼≔∧†*<>≤∂⟨⟩\u2061\u2062\u2063'])), () => mn(String(below(30))), () => mi(one(['im', 'max', 'off', 'th'])),
  ])();
  const tree = (depth) => {
    if (!depth || !below(4)) return leaf();
    const part = () => tree(depth - 1);
    return one([
      () => row(...Array.from({ length: below(6) }, part)), () => sup(part(), part()), () => ({ type: 'msub', base: part(), script: part() }),
      () => ({ type: 'msubsup', base: part(), low: part(), high: part() }), () => ({ type: 'mfrac', top: part(), bottom: part(), bar: !!below(4) }),
      () => ({ type: 'munderover', base: part(), low: part(), high: part() }), () => ({ type: 'mover', base: part(), script: part() }),
      () => ({ type: 'mtable', rows: Array.from({ length: 1 + below(3) }, () => Array.from({ length: 1 + below(3) }, () => (below(5) ? part() : null))) }),
    ])();
  };
  const letters = { own: new Set(['rm']), steps: new Set(['x']), tensor: new Set(['α', 'β']), wedge: true };
  let doc = [];
  for (let i = 0; i < 5000; i++) {
    const made = tree(1 + below(4));
    const shown = JSON.stringify(made);
    assert.doesNotThrow(() => {
      joinThousands(made); keepNamesWhole(made); readScripts(made, letters); clarify(interpret(made)); readBounds(made); readRange(made);
      doc.push({ role: 'Formula', kids: [], tree: made, alt: speech(made), mathml: mathml(made, false), display: false });
    }, shown);
    if (doc.length === 5) { assert.doesNotThrow(() => readPaper(doc), JSON.stringify(doc.map((x) => x.tree))); doc = []; }
  }
}

{
  const [, xml] = told(mo('‖'), mi('f'), at(mo('‖'), sup(mi('L'), mn('2')), mn('2')));
  assert.match(xml, /_sub,\$l,_end-sub,_squared/, 'the square of an L² norm');
  assert.ok(!told(mo('‖'), mi('f'), at(mo('‖'), mn('2'), mn('2')))[1].includes('_end-sub'), 'a digit needs no end');
}
{
  const isNamed = (s) => told(...signsOf(s))[1].includes('_open-brace');
  assert.deepEqual(['{X∈A}', '{S<a}', '{p,q}∈F', '{a}∪B', '{i}×B'].map(isNamed), [false, false, false, true, true], 'events, and where a set ends');
}
{
  const isNamed = (held, ...power) => told(mo('{'), ...signsOf(held), sup(mo('}'), row(...power)))[1].includes('_open-brace');
  const [half, inverse, rest] = [signsOf('1/2'), signsOf('−1'), signsOf('n−1')];
  assert.deepEqual([isNamed('1+x', ...half), isNamed('1+x', ...inverse), isNamed('1−x', ...rest)], [true, true, true], 'the power of a number');
  assert.deepEqual([isNamed('0,1', ...rest), isNamed('1,…,m', ...inverse), isNamed('x|x>0', ...rest)], [true, true, true], 'the power of a set, which would be heard on its last number');
}
assert.ok(!told(mi('n'), mo('·'), { type: 'mfrac', top: mi('a'), bottom: mi('b'), bar: true })[1].includes('_dot'), 'a product of numbers');
assert.ok(!told(...signsOf('L(t,a)P'))[1].includes('</mrow><mo>\u2063</mo><mi>P</mi>'), 'a loss times a law');
{
  const isUpper = (...kids) => /superscript/.test(told(...kids)[0]);
  assert.ok(!isUpper(at(mi('x'), row(mi('i'), mi('m'))), mo('∈'), sup(mi('ℝ'), mi('m'))), 'a space');
  const alpha = () => [at(mi('D'), mi('α')), mo('='), sup(mi('p'), { ...mi('α'), raises: 'number' })];
  assert.ok(isUpper(...alpha()) && !isUpper(...alpha(), sup(mi('q'), row(mn('1'), mo('−'), mi('α')))), 'a power beside its rest');
}
{
  const group = (s) => ({ type: 'mrow', fenced: true, kids: signsOf(s) });
  assert.ok(paper([mo('|'), mi('V'), group('(G)'), mo('|')], [mi('v'), mo('∈'), mi('V'), group('(G)')])[0].mathml.includes('_vertical-bar'), 'V(G)');
  assert.ok(!/similar/.test(paper([mi('X'), mo('∼'), mi('N'), group('(0,1)')])[0].alt), 'N(0,1)');
  assert.ok(paper([mo('|'), at(mi('𝒯'), mi('j')), mo('|')])[0].mathml.includes('_vertical-bar'), '𝒯ⱼ');
}
{
  const words = (...kids) => paper(kids)[0].alt;
  const over = { type: 'mover', base: mo('∼'), script: { type: 'mtext', text: 'i.i.d.' } };
  assert.equal(words(mi('x'), over, mi('P')), 'x is distributed as with i.i.d. above capital P', 'i.i.d.');
  assert.equal(words(mi('x'), mo('∣'), mi('y'), mo('∼'), { type: 'mtext', text: 'Dirichlet' }, ...signsOf('(a)')), 'x given y is distributed as Dirichlet open paren a close paren', 'a law with a name');
  assert.ok(!/given/.test(words(...signsOf('x∣y∼z'))), 'no law, no condition');
}
assert.deepEqual([...'𝛍𝝁μ𝜇𝚪Γ𝛁∇𝗔'].map((c) => speech(mi(c))), ['bold mu', 'bold mu', 'mu', 'mu', 'bold capital gamma', 'capital gamma', 'bold nabla', 'nabla', 'bold capital A'], 'bold Greek is told as bold Latin is');
// ---- what MathCAT has a power for and is none ----
{
  const xml = (x) => mathml(x, false);
  const count = (close, high) => ({ type: 'msubsup', base: row(mo({ ')': '(', '}': '{', '⟩': '⟨' }[close]), { type: 'msub', base: mi('x'), script: mi('i') }, mo(close)), low: row(mi('i'), mo('='), mn('1')), high });
  for (const close of [')', '⟩', '}']) assert.match(xml(count(close, mi('N'))), /_for,\$v,_from,\$s,_to,\$h\)/, 'up to where a list is counted');
  const bars = () => { const pair = {}; return row({ ...mo('|'), pair }, mi('a'), { type: 'msubsup', base: mo('|'), low: row(mi('i'), mo('='), mn('1')), high: mi('n'), pair }); };
  assert.match(xml(bars()), /_to,\$h\)"><mrow arg="b"[^>]*>.*<mi[^>]*>a<\/mi>/, 'bars keep what they hold');
  assert.match(xml(count(')', mn('2'))), /_from,\$s,_to,\$h\)/, 'two of them are no square');
  assert.deepEqual([told(at(mi('m'), row(...signsOf('a/b'))))[0], told(sup(mi('m'), row(...signsOf('a/b'))))[0]], ['m sub a slash b end sub', 'm to the power a over b end power'], 'an index of a or of b is no quotient');
  const kth = (k, high) => told(at(mi('w'), row(at(mi('i'), mn(k)), mo('='), mn('1')), mn(high)))[0];
  assert.deepEqual([kth('2', '2'), kth('1', '1'), kth('2', '7')], ['w sub i sub 2 equals 1 end sub superscript 2', 'w sub i sub 1 equals 1 end sub superscript 1', 'w, for i sub 2 from 1 to 7'], 'the second of its kind, where the second index is 1');
  assert.match(xml(sup(mi('x'), sup(mi('f'), mo('′')))), /_to-the-power,\$h,_end-power/, 'a prime above');
  const above = (...kids) => { const [words, xml] = told(sup(mi('x'), kids.length > 1 ? row(...kids) : kids[0])); assert.equal(/superscript/.test(words), /_superscript/.test(xml), words); return /superscript/.test(words); };
  assert.deepEqual([signsOf('i,j'), signsOf('1:t'), signsOf('t|s'), signsOf('i→j'), [mo('↑')], [mo('×')], signsOf('T−t'), signsOf('c(d'), signsOf('a]'), signsOf('2[t−1]'), signsOf('2(t)'), [sup(mi('a'), mo('′'))], [...signsOf('(2'), sup(mo(')'), mo('′'))]].map((kids) => above(...kids)), Array(13).fill(true), 'what is not reckoned is no power');
  assert.deepEqual([signsOf('2n'), signsOf('2(n−1)'), signsOf('D(D−1)'), signsOf('n/2'), signsOf('−n'), signsOf('2'), signsOf('′′')].map((kids) => above(...kids)), Array(7).fill(false), 'what is reckoned is one');
  const onWord = (word, high, more) => /superscript/.test(told(sup(mi(word, { upright: true, ...more }), high))[0]);
  assert.deepEqual([onWord('net', row(...signsOf('⟨p⟩'))), onWord('data', row(...signsOf('k,l'))), onWord('log', mi('k'), { operator: true }), onWord('cm', mn('2'))], [true, true, false, false], 'a word has indices as a letter has');
  // bounds are no index and power, and the bar of \left.\right| has them by itself
  const bounded = (base) => ({ type: 'msubsup', base, low: mn('0'), high: mn('1') });
  assert.deepEqual([[mo('∫'), mi('f'), mo('='), mo('['), mi('g'), bounded(mo(']'))], [bounded(row(mi('g'), { ...mo('|'), fence: true }))], [mo('|'), mi('g'), bounded(mo('|'))]].map((kids) => told(...kids)[0]),
    ['integral f equals open bracket g close bracket evaluated from 0 to 1', 'g vertical bar evaluated from 0 to 1', 'vertical bar g vertical bar sub 0 to the 1'], 'bounds');
  assert.match(told(bounded(row(mi('g'), { ...mo('|'), fence: true })))[1], /<mi>g<\/mi><msubsup><mo>\|/, 'the bar with its bounds');
  assert.equal(told(mo('∫'), mo('['), mi('u'), { ...bounded(mo(']')), low: mi('s'), high: mn('2') })[0], 'integral open bracket u close bracket sub s squared', 'the square of a seminorm');
  const entry = (low, high) => told(mo('['), mi('A'), { type: 'msubsup', base: mo(']'), low, high });
  assert.deepEqual([[mi('i'), mi('j')], [mi('i'), mn('2')], [mn('0'), mi('∞')]].map((ends) => entry(...ends)[0].replace(/.*bracket /, '')), ['sub i superscript j', 'sub i squared', 'evaluated from 0 to infinity'], 'an entry of a matrix, a square, and bounds without an integral');
  const held = (low, high) => told(mo('('), mi('A'), { type: 'msubsup', base: mo(')'), low, high })[0].replace(/.*paren /, '');
  assert.deepEqual([held(mi('i'), mi('M')), held(mi('i'), mn('2')), held(row(mi('i'), mo('='), mn('1')), mi('M'))], ['sub i superscript capital M', 'sub i squared', 'capital A close paren, for i from 1 to capital M'], 'the same in round brackets, but for a list');
  assert.equal(told(sup(mi('ℤ'), mo('×')))[0], 'blackboard capital Z superscript times', 'the units of a ring');
  assert.match(entry(mi('i'), mi('j'))[1], /_sub,\$l,_superscript,\$h/, 'and in MathML');
  assert.match(xml(sup(row(), mn('14'))), /_superscript,\$h/, 'the number of an isotope whose letter stands in the text');
  assert.match(xml({ ...sup(row(mo('['), { type: 'mtable', rows: [[mi('a'), mi('b')]] }, mo(']')), mo('⊤')) }), /<mrow arg="b"><mo>\u2063<\/mo><mrow><mo>\[/, 'a matrix keeps its name');

  assert.match(xml(sup(row(mo('('), mn('0'), mo(')')), mo('⊤'))), /_open-paren,\$a,_close-paren/, 'and x(0)^⊤ its brackets');

  const letters = (more) => ({ own: new Set(), steps: new Set(), tensor: new Set(), wedge: false, ...more });
  const said = (x, more) => { readScripts(x, letters(more)); return [speech(x), xml(x)]; };
  const T = (face = 'it') => ({ type: 'mi', text: 'T', face });
  const own = { own: new Set(['it']) };
  assert.equal(said(sup(mi('x'), T()))[0], 'x transpose');
  assert.deepEqual(said(sup(mi('x'), T()), own).map((s) => /superscript/.test(s)), [true, true], 'transpose or power: what is true of both, in words and in MathML');
  assert.equal(said(sup(mi('𝐱'), T()), own)[0], 'bold x transpose', 'a vector');
  assert.equal(said(sup({ type: 'mtext', text: 'A' }, T()), own)[0], 'capital A superscript capital T', 'a letter set as text');
  assert.equal(said(sup(mi('𝐱'), T()), { ...own, steps: new Set(['x']) })[0], 'bold x superscript capital T', 'the last of its steps');
  assert.deepEqual(said(sup(mi('A'), row(mo('−'), T()))).map((s) => /inverse[ -]transpose/.test(s)), [true, true]);
  assert.match(said(sup(mi('ℝ'), T()), own)[1], /_to-the,\$h/, 'the dimension of a space');
}
{
  const word = (s) => ({ type: 'mtext', text: s });
  const behind = (...kids) => /is about|is similar to|is distributed as(, or similar to)?/.exec(told(mi('x'), mo('∼'), ...kids)[0])[0];
  const [LAW, ANY, SIMILAR, ABOUT] = ['is distributed as', 'is distributed as, or similar to', 'is similar to', 'is about'];
  assert.deepEqual([behind(...signsOf('𝒪(ε)')), behind(...signsOf('O(1)')), behind(word('constant')), behind(mi('log', { upright: true, operator: true }), mi('s'))], Array(4).fill(SIMILAR), 'no laws');
  assert.deepEqual([behind(mi('Q')), behind(mi('P')), behind(mi('𝒟')), behind(mi('exp', { upright: true, operator: true }), ...signsOf('(λ)'))], Array(4).fill(ANY), 'what may be one');
  assert.deepEqual([behind(...signsOf('𝒩(0,1)')), behind(sup(mi('χ'), mn('2'))), behind(word('Uniform'))], Array(3).fill(LAW), 'laws');
  assert.deepEqual([behind(mn('5'), mi('km', { upright: true })), behind(mn('2'), mi('n')), behind(mn('1'), mo('/'), sup(mi('r'), mn('2')))], [ABOUT, ABOUT, SIMILAR], 'numbers, and the law of a force');
  assert.equal(told(mn('10'), mo('∼'), mn('20'))[0], '10 is similar to 20', 'two numbers');
  // in an aligned display ∼ is the first sign of its cell
  const aligned = (...kids) => speech(interpret({ type: 'mtable', lines: true, rows: [[mi('θ'), row(row(mo('∼'), ...kids))]] }));
  assert.deepEqual([[at(mi('p'), mi('t')), ...signsOf('(θ)')], [sup(mi('x'), row(mo('−'), mn('3')))], [mi('ρ'), mi('T')]].map((x) => /distributed/.test(aligned(...x))), [true, false, false], 'behind what the cell before it holds');
  const cases = (...cells) => row(mo('{'), { type: 'mtable', rows: cells.map((x) => [x, mi('a')]) });
  assert.deepEqual([[row(mi('𝒢'), mi('𝒫')), ...signsOf('(0,k)')], signsOf('IG(a+n,b)'), signsOf('δ(y)'), [at(mi('δ'), mn('0'))], signsOf('μP'), [cases(at(mi('δ'), mn('0')), row(...signsOf('N(0,1)')))]].map((x) => behind(...x).startsWith('is distributed as')), Array(6).fill(true), 'laws by their names, a point, a step of a chain and one for each case');
  assert.deepEqual([[mi('δ')], [at(mi('δ'), mi('c'))], signsOf('AB'), signsOf('ρT'), [sup(mi('k'), mn('3'))], [mi('C'), sup(mi('k'), mn('3'))], [cases(sup(mi('x'), mn('2')), mi('x'))]].map((x) => behind(...x)), Array(7).fill('is similar to'), 'and none: scales and laws of growth');
  assert.deepEqual([[sup(mi('d'), mi('π'))], [at(mi('d'), mi('h'), mi('π'))], [sup(mi('d'), mi('k'))], [at(mi('d'), mi('π'))]].map((x) => behind(...x)), [ANY, ANY, SIMILAR, SIMILAR], 'how often a policy visits a state');
  const words = (...formulas) => paper(...formulas)[0].alt;
  assert.equal(words(signsOf('E∼Q')), 'capital E tilde capital Q', 'nothing is random');
  assert.equal(words(signsOf('p∼q'), signsOf('p≿r'), signsOf('𝔼[x]')), 'p tilde q', 'liked as well');
  assert.equal(words(signsOf('J∼q'), signsOf('y∼q(·|x)')), 'J is distributed as q'.replace('J', 'capital J'), 'a law of what the dot stands for');
}
{
  const third = (letter, low) => (low ? at(mi(letter), mi(low), mn('3')) : sup(mi(letter), mn('3')));
  const isNumber = (x, ...others) => { const words = paper([x], ...others)[0].alt; assert.ok(/superscript 3|cubed/.test(words), words); return /superscript/.test(words); };
  assert.deepEqual([isNumber(third('S')), isNumber(third('S'), [sup(mi('S'), mn('1'))]), isNumber(third('S'), [sup(mi('S'), row(mi('n'), mo('−'), mn('1')))]), isNumber(third('S'), [mi('y'), mo('∈'), third('S')]), isNumber(third('𝕋')), isNumber(third('ℝ'), [mi('y'), mo('∈'), third('ℝ')])], [false, true, true, true, true, false], 'spheres and tori');
  assert.deepEqual([isNumber(third('W', 'μ')), isNumber(third('W', 'μ'), [at(mi('W'), mi('μ'), mo('±'))]), isNumber(third('A', 'μ'), [at(mi('A'), mi('μ'), mi('a'))])], [false, true, true], 'fields');
  assert.deepEqual([isNumber(third('L'), [sup(mi('L'), mn('2')), ...signsOf('(ℝ)')]), isNumber(third('H'), [sup(mi('H'), mn('2')), ...signsOf('(t)')])], [true, false], 'spaces, and the rate H²(t)');
  assert.deepEqual([isNumber(third('k'), [sup(mi('k'), mn('1'))]), isNumber(third('x'), [sup(mi('x'), mn('1')), mo(','), sup(mi('x'), mn('2'))])], [false, true], 'coordinates');
}
assert.deepEqual([told(sup(mi('Γ'), mo('≠')))[0], told(at(mi('X'), mo('≤')))[0], told(sup(mi('x'), mo('∗')))[0]], ['capital gamma superscript not equal to', 'capital X sub less than or equal to end sub', 'x star'], 'a relation as an index');
{
  assert.deepEqual(['(a,b)⊆(c,d)', 'A⊆(c,d)', 'x∈(c,d)'].map((s) => told(...signsOf(s))[1].split('<mo>\u2063</mo><mo>,</mo>').length - 1), [2, 0, 0], 'pairs that are parts of pairs, and intervals');
}
assert.deepEqual([told(...signsOf('x⊕y'))[0], told(...signsOf('V⊕W'))[0]], ['x circled plus y', 'capital V direct sum capital W'], '⊕');
{
  const s = () => mi('s', { upright: true });
  assert.deepEqual([[mn('0.02'), mo('∼'), mn('1')], [mn('1'), s(), mo('∼'), mn('5'), s()], [sup(mn('10'), row(mo('−'), mn('3'))), mo('∼'), sup(mn('10'), row(mo('−'), mn('2')))], [mn('1'), mo('∼'), mn('2')], [mn('0.9'), mo('∼'), mn('0.1')]].map((x) => / to (1|5 s|10)/.test(told(...x)[0])), [true, true, true, false, false], 'ranges');
}
{
  // the words for the number above each letter that has one, in the first formula of a paper
  const numbers = (row, ...others) => [...paper(row, ...others)[0].alt.matchAll(/superscript \d|squared|cubed/g)].map(([w]) => (w.startsWith('superscript') ? 'superscript' : 'power'));
  const to = (letter, n) => sup(mi(letter), /^\d$/.test(n) ? mn(n) : /^\p{L}$/u.test(n) ? mi(n) : mo(n));
  const [first, all] = [[to('L', '1')], (kind, n) => Array(n).fill(kind)];
  assert.deepEqual([numbers([to('C', '2')], [{ ...to('C', '1'), script: mi('∞') }]), numbers([to('H', '2'), ...signsOf('(M)')], [to('H', '•')]), numbers([mi('u'), mo('∈'), to('L', '2')], first), numbers([to('L', '2'), mo('+'), { ...to('L', '1'), script: mi('∞') }], first)], all(['superscript'], 4), 'beside ∞, a dot and 1');
  assert.deepEqual([numbers([to('S', '2'), mo('×'), to('S', '3')], [to('S', '1')]), numbers([to('S', '3'), mo('/'), mi('Γ')], [to('S', '1')])], [all('superscript', 2), ['superscript']], 'a product of spheres and a quotient of one');
  assert.deepEqual([numbers([mi('H'), mo('·'), to('L', '2')], first), numbers([mi('N'), mo('/'), to('L', '2')], first), numbers([to('L', '2'), mo('+'), mn('1')], first), numbers([{ type: 'mfrac', top: mn('1'), bottom: to('L', '2'), bar: true }], first)], all(['power'], 4), 'the size of a grid in a paper with a space of the same letter');
  const low = (letter, l, n) => at(mi(letter), mi(l), n === '∞' ? mi(n) : mn(n));
  assert.deepEqual([numbers([low('C', 'κ', '2')], [{ ...to('C', '1'), script: mi('∞') }]), numbers([low('C', 'b', '2')], [to('C', '1')]), numbers([low('C', 'i', '2')], [low('C', 'i', '1')])], [['power'], ['superscript'], ['superscript']], 'a constant in a paper with the space of the same letter');
  assert.deepEqual([numbers([to('x', '2'), mo('+'), to('m', '2')]), numbers([to('ℝ', '2')], [to('ℝ', 'n')]), numbers([to('B', '3')], [to('B', 'k')]), numbers([to('K', '2')], [to('K', 'q')]), numbers([to('P', '2')], [{ ...to('P', '1'), script: mi('∞') }])], [all('power', 2), ...all(['power'], 4)], 'powers beside other powers');
}
assert.deepEqual([told(sup(row(mo('{'), mn('0'), mo(','), mn('1'), mo('}')), mi('H')))[0], told(at(mo('∑'), row(mi('i'), mo('='), mn('1')), mi('G')), mi('x'))[0].replace(/^the /, ''), told(sup(mi('V'), mi('G')))[0]], ['open brace 0 comma 1 close brace to the capital H', 'sum from i equals 1 to capital G of x', 'capital V superscript capital G'], 'words of length H, a sum up to G, and what G leaves as it is');
assert.deepEqual([mi('f'), mi('S'), mi('θ'), mn('45')].map((x) => told(sup(x, mo('∘')))[0]), ['f circle', 'capital S circle', 'theta degrees', '45 degrees'], 'a dual and an interior are no angles');
// a value and what stands beside it, and signs above that are no powers
{
  const apart = (...kids) => /\u2063/.test(told(...kids)[1]);
  const pair = (open, a, b, close) => [mo(open), mn(a), mo(','), mn(b), mo(close)];
  assert.deepEqual([
    apart(mo('+'), mn('6.63'), ...pair('[', '0.31', '14.19', ']')), apart(mn('0.81'), ...pair('(', '0.68', '0.89', ')')),
    apart(mn('1'), mo('['), mi('x'), mo('>'), mn('0'), mo(']')), apart(mi('p'), mo('@'), mn('1'), mo('('), mi('θ'), mo(')')),
    apart(mn('2'), mo('['), mi('a'), mo('+'), mi('b'), mo(']')), apart(mn('1'), mo('['), mi('a'), mo('+'), mi('b'), mo(']')),
  ], [true, true, true, true, false, false], 'an interval behind its value and the condition of an indicator are no factors');
  assert.match(told(mo('≤'), mo('$'), mn('1.5'), mo('/'))[1], /<mrow><mo>\$<\/mo><mn>1\.5<\/mn><\/mrow><mo>\/<\/mo>/, 'a price is one thing');
  assert.deepEqual([sup(mn('0.0088'), mn('1')), sup(mi('C'), mo('$')), sup(mn('1.5'), mn('2')), sup(mn('10'), mn('1'))].map((x) => told(x)[0]), ['0.0088 superscript 1', 'capital C superscript $', '1.5 squared', '10 to the 1'], 'the mark of a note, and a power');
}

{
  const said = (...kids) => paper(kids)[0].alt;
  assert.deepEqual([said(sup(mi('A'), mo('•'))), said(at(mi('e'), mi('μ'), mi('a'))), said(sup(mi('e'), mi('a')))], ['capital A superscript bullet', 'e sub mu superscript a', 'e to the a'], 'a place held open, a frame, and a power');
  assert.equal(said(at(mi('D'), row(mo('⊥'), mo('!')))), 'capital D sub bottom exclamation mark end sub');
  assert.match(said(mo('|'), mi('g'), mo('|'), mo('!')), / factorial$/, 'the factorial of a size');
  assert.equal(said(at(mi('F'), mi('s'), row(mi('θ'), mo('('), mi('τ'), mo(')')))), 'capital F sub s superscript theta open paren tau close paren end superscript', 'the time a flow runs to');
  const frame = [at(mi('e'), mi('i'), mi('a')), mo('='), at(mi('E'), mi('j'), mi('b'))];
  const [inverse, lift] = [() => at(row(mo('('), mi('L'), mo(')')), mi('j'), mi('a')), () => sup(mi('e'), row(mi('b'), mi('j')))];
  assert.deepEqual([paper([inverse()])[0].alt, paper([lift()], frame)[0].alt, paper([lift()])[0].alt, paper([sup(mi('e'), row(mi('x'), mi('t')))], frame)[0].alt].map((w) => / superscript /.test(w)), [true, true, false, false], 'places above and below in a paper with a frame');
  assert.equal(paper([at(mi('e'), mn('0'), mn('0'))], frame)[0].alt, 'e sub 0 superscript 0');
  const cube = () => [sup(mi('Λ'), mn('3')), mi('H')];
  assert.deepEqual([paper(cube())[0].alt, paper(cube(), [mi('Λ'), mo('='), mn('1')])[0].alt], ['capital lambda superscript 3 capital H', 'capital lambda cubed capital H'], 'an exterior power, and a number');
  const marked = (mark, n) => row(mo(mark), { type: 'mspace' }, mn(n));
  assert.deepEqual([said(sup(mi('a'), marked('†', '2'))), said(sup(mi('t'), marked('∗', '3'))), said(at(mi('n'), mi('b'), marked('∗', '4'))), speech(interpret(sup(row(), marked('∗', '2'))))], ['a dagger squared', 't star cubed', 'n sub b star to the 4', 'superscript star, 2'], 'a mark and a power in one script, and the marks of an author');
  const order = (from, to) => { const tree = interpret(row(mi('𝒪'), mo('('), mn(from), mo('−'), mn(to), mo(')'))); readRange(tree); return speech(tree); };
  assert.deepEqual([order('0.01', '1'), order('5', '1')].map((w) => / to /.test(w)), [true, false], 'from one order to another');
  const powers = interpret(row(mi('𝒪'), mo('('), sup(mn('10'), row(mo('−'), mn('1'))), mo('−'), mn('1'), mo(')')));
  readRange(powers);
  assert.equal(speech(powers), 'script capital O open paren 10 to the minus 1 to 1 close paren', 'a power of ten as well');
}
{
  const relation = (text, ...others) => { const doc = paper(signsOf(text), ...others); return /is (equivalent or isomorphic|equivalent|asymptotically equal|approximately equal) to|tilde equals|is much less than|is absolutely continuous with respect to|implies|converges weakly to/.exec(doc[0].alt)?.[0]; };
  const [SPACES, NUMBERS, SIGN, NEAR] = ['is equivalent or isomorphic to', 'is approximately equal to', 'tilde equals', 'is approximately equal to'];
  assert.deepEqual(['ℤ≃H', 'G≃A×B', 'P≃8', 'P≃−8', 'P≃8n', 'E≃m+1', 'G≃H'].map((s) => relation(s)), [SPACES, SPACES, NEAR, NEAR, NUMBERS, NUMBERS, SIGN], 'an equivalence, a size, and what the formula does not tell');
  assert.deepEqual([relation('G≃H', signsOf('ℤ≃K')), relation('G≃H', signsOf('N≃8')), relation('G≃H', signsOf('ℤ≃K'), signsOf('N≃8'))], [SPACES, SIGN, SIGN], 'the rest of the paper tells');
  assert.equal(paper([mi('w'), mo('≃'), mn('36.5'), mi('M')])[0].alt, 'w is approximately equal to 36.5 capital M', 'a rounded number is no limit');
  assert.equal(relation('f(G≃A×B)+1'), SPACES, 'what stands outside the brackets is on no side');
  // the words of a paper, and formulas in it
  const inPaper = (words, ...formulas) => {
    const doc = [{ role: 'P', kids: [{ pieces: [{ kind: 'G', text: words }] }] }, ...formulas.map((kids) => { const tree = clarify(interpret(row(...kids))); return { role: 'Formula', kids: [], tree, alt: speech(tree), mathml: mathml(tree, false), display: false }; })];
    readPaper(doc);
    return doc.slice(1).map((x) => x.alt);
  };
  const limit = () => [at(mi('P'), mi('n')), mo('⇒'), mi('P')];
  assert.deepEqual(inPaper('Here the crumbs are absolutely continuous and converge weakly.', signsOf('μ≪ν'), signsOf('t≪1'), limit(), signsOf('x>1⇒y>1'), [mi('G'), mo('→'), mi('L'), mo('⇒'), at(mi('G'), mi('n')), mo('→'), mi('K')]), ['mu is absolutely continuous with respect to nu', 't is much less than 1', 'capital P sub n converges weakly to capital P', 'x is greater than 1 implies y is greater than 1', 'capital G to capital L implies capital G sub n to capital K'], 'measures and limits where the paper speaks of them');
  assert.deepEqual(inPaper('Here the crumbs are small.', signsOf('μ≪ν'), limit()), ['mu is much less than nu', 'capital P sub n double arrow capital P']);
}
{
  // a diagram is told in words alone; the paper tells what is a power in it
  const cell = [sup(mi('Λ'), mn('3')), mi('H')];
  const [tree, inCell] = [clarify(interpret(row(...structuredClone(cell)))), clarify(interpret(row(...structuredClone(cell))))];
  const words = speech(inCell);
  const formula = { role: 'Formula', kids: [], tree, alt: speech(tree), mathml: mathml(tree, false), display: false };
  const diagram = { role: 'Formula', kids: [], alt: `a diagram of 1 row; row 1: capital K, ${words}; arrow from capital K to ${words}, labelled twice ${words}; end diagram` };
  readPaper([formula, diagram], new Map([[words, inCell]]));
  const now = 'capital lambda superscript 3 capital H';
  assert.equal(diagram.alt, `a diagram of 1 row; row 1: capital K, ${now}; arrow from capital K to ${now}, labelled twice ${words}; end diagram`);
}
{
  // a paragraph of formulas and the words between them
  const inLine = (...parts) => {
    const kids = parts.map((part) => { if (typeof part === 'string') return { pieces: [{ kind: 'G', text: part }] }; const tree = clarify(interpret(row(...part))); return { role: 'Formula', kids: [], tree, alt: speech(tree), mathml: mathml(tree, false), display: false }; });
    readPaper([{ role: 'P', kids }]);
    return kids.filter((k) => k.role).map((k) => k.alt);
  };
  const mod = () => [...signsOf('d≡n('), mi('mod', { upright: true, operator: true }), mi('q'), mo(')')];
  assert.deepEqual([inLine(signsOf('a≡4'), ' and ', mod())[0], inLine(signsOf('a≡0'), ' everywhere, and for ', mod())[0]], ['a is congruent to 4', 'a is identical to 0'], 'the number behind the last congruence');
  assert.deepEqual([inLine(signsOf('G≃H'), ' in this category')[0], inLine(signsOf('G≃H'), ' in this oven')[0], inLine(signsOf('G≃8'), ' in this category')[0]], ['capital G is equivalent to capital H', 'capital G tilde equals capital H', 'capital G is approximately equal to 8'], 'categories');
}
{
  const over = (top, bottom) => ({ type: 'mfrac', top: row(...signsOf(top)), bottom: row(...signsOf(bottom)), bar: true });
  const isIn = (word, ...kids) => told(...kids)[1].includes(word);
  assert.deepEqual([isIn('_end-fraction', over('2ab', 'a+b'), mo('+'), mn('1')), isIn('_end-fraction', over('2ab', 'a+b'))], [true, false], 'a fraction something is added to');
  assert.deepEqual([isIn('_end-absolute-value', ...signsOf('|a−b|+1')), isIn('_end-absolute-value', ...signsOf('|a−b|'))], [true, false], 'bars something is added to');
  assert.ok(isIn('_open-bracket', mo('['), ...signsOf('0,L'), sup(mo(']'), mi('d'))), 'the power of an interval');
  assert.ok(isIn('_end-power', mo('['), ...signsOf('0,1'), sup(mo(']'), at(mi('n'), mi('b')))), 'and where it ends');
  assert.ok(isIn('_open-bracket', mo('['), mn('3'), mo(','), mn('224'), mo(','), mn('224'), mo(']')), 'sizes are no interval');
  const applies = (...kids) => isIn('\u2061', ...kids);
  const hat = (base) => ({ type: 'mover', base, script: mo('^'), accent: true });
  assert.deepEqual([applies(at(mn('𝟏'), mi('A')), ...signsOf('(x)')), applies(...signsOf('(Sμ)(A)')), applies(hat(row(mi('P'), mi('I'))), ...signsOf('(s)')), applies(...signsOf('(a+b)(c+d)'))], [true, true, true, false], 'what stands before an argument');
  assert.ok(isIn('form="infix"', at(mo('∂'), mi('t')), mo('−'), mi('A')), 'a minus behind a derivative');
  assert.ok(isIn('_open-paren', mn('2.664'), mo('('), mn('0.015'), mo(')')), 'an error in brackets');
  assert.deepEqual([told(...signsOf('0/1'))[0], told(...signsOf('1/2'))[0]], ['0 slash 1', '1 over 2']);
}
{
  // a − at the end of a row, with nothing behind it to close what is open
  const said = (s) => speech(interpret(row(...signsOf(s))));
  assert.deepEqual([said('(+,−)'), said('+,−'), said('(+,−'), said('S(A,−')], ['open paren plus comma minus close paren', 'plus comma minus', 'open paren plus comma minus', 'capital S open paren capital A comma minus']);
}
console.log('compiler-accessible-meaning: ok');
