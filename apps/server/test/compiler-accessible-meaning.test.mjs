// What a formula's signs mean where they stand, and the words for speech engines (apps/compiler/access/meaning.js, mathml.js).
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const access = '../../compiler/access/';
const { interpret, joinThousands, keepNamesWhole, lookForLogic, readRange, readScripts, readSpans } = require(`${access}meaning.js`);
const { clarify } = require(`${access}clarify.js`);
const { readPaper } = require(`${access}paper.js`);
const { mathml } = require(`${access}mathml.js`);
const { speech, tellApart, tellSans } = require(`${access}speech.js`);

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
  // the parts of a pair of brackets are no words
  return [speech(tree), [...xml.matchAll(/intent="(?!_\(\$open,)([^"]*)"/g)].map((m) => m[1])];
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
eq(row(mi('a'), mo('⋠', { role: 'rel' }), mi('b')), 'a not curly less than or equal to b', ['_not-curly-less-than-or-equal-to'], 'a struck relation that is a verb');
eq(row(mi('x'), { type: 'munder', base: { type: 'mover', base: mo('≶', { role: 'rel' }), script: mi('p') }, script: mi('q') }, mi('t')), 'x is less than or greater than with p above and q below, t', [], 'a relation with something above and below');
eq(row(mi('𝔼'), mo('{'), mi('x'), mo('|'), mi('y'), mo('}')), 'blackboard capital E open brace x given y close brace', ['_given'], 'a mean in braces');
// what MathCAT would take for a set, a word or a function
{
  const signs = (s) => [...s].map((c) => (/\p{L}/u.test(c) ? mi(c) : /\d/.test(c) ? mn(c) : mo(c)));
  const xml = (...kids) => mathml(row(...kids), false).replace(/^<math[^>]*>|<\/math>$/g, '');
  const PLAIN = ' intent="_($open,$held,$shut)"';
  for (const [text, isPlain] of [['v{4}', true], ['v{a,b}', true], ['{x,y}', false], ['u={x,y}', false]]) assert.equal(mathml(interpret(row(...signs(text))), false).includes(PLAIN), isPlain, text);
  assert.ok(xml(...signs('dxdy')).includes('<mi>d</mi><mo>\u2062</mo><mi>x</mi><mo>\u2062</mo><mi>d</mi>'), 'four letters in a row are no word');
  assert.ok(xml(...signs('abc')).includes('<mi>a</mi><mi>b</mi>'), 'three are read as letters');
  assert.match(xml(mi('V'), mi('tan', { upright: true })), /<mi intent="_tan">/, 'no tangent');
  assert.match(xml({ type: 'mn', text: '4' }, mi('µb', { upright: true })), /<mi[^>]* intent="_microbarns">/, 'no micro-bits');
  // what MathCAT takes for permutations, units, decimals and powers, and what it leaves out
  const sub = (base, script) => ({ type: 'msub', base, script });
  assert.ok(xml(...signs('imφ')).includes('<mi>i</mi><mo>\u2062</mo><mi>m</mi>'), 'i times m, not the imaginary part');
  assert.ok(xml(mi('i'), sub(mi('m'), mi('l')), mi('φ')).includes('<mi>i</mi><mo>\u2062</mo><msub>'), 'and with an index');
  const both = (base, low, high) => ({ type: 'msubsup', base, low, high });
  const over = (top, bottom) => ({ type: 'mfrac', bar: true, top, bottom });
  const said = (x) => [...xml(interpret(x)).matchAll(/intent="(?!_\(\$open,)([^"]*)"/g)].map((m) => m[1]);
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
eq(row(mi('f'), mo('('), mi('x'), { type: 'msup', base: mo(')'), script: mi('r') }, mi('d'), mo('|'), mi('μ'), mo('|')), 'f open paren x close paren to the power r end power d vertical bar mu vertical bar', [], 'a bracket with a power ends too');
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
  const isNoInterval = (before, open, a, b, close) => mathml(interpret(row(...before, mo(open), a, mo(','), b, mo(close))), false).includes('$held');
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
for (const [sign, name] of [['∼', 'tilde'], ['≅', 'isomorphism sign'], ['≃', 'equivalence sign']]) assert.equal(speech(interpret(row(mi('a'), { type: 'mover', base: mo('⟶'), script: mo(sign) }, mi('b')))), `a arrow with ${name} above, b`, 'a relation at an arrow is a sign');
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
assert.match(mathml(interpret(row(mi('x'), mo('='), mo('('), mi('a'), mo(','), mi('b'), { type: 'msup', base: mo(')'), script: mi('⊤') })), false), /intent="_\(\$b,_transpose\)"><mrow arg="b"[^>]*><mo[^>]*>\(<\/mo><mrow[^>]*><mi>a<\/mi>/, 'the brackets and what they hold are the base');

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
    ['the fraction 1 over 3 end fraction x', 'the fraction 1 over 3 end fraction open paren x close paren', 'the fraction 1 over 3 end fraction double vertical bar x double vertical bar', 'the fraction 1 over 3 end fraction plus x', 'x the fraction 1 over 3 end fraction', 'double vertical bar 1 over 3 double vertical bar'], 'x is behind the third, not below it');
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
  assert.ok(!xml(mo('∫'), mi('v'), mo('='), mo('['), mi('u'), scripts(']', mi('c'), mn('3'))).match(/_sub|_for/), 'any two');
  assert.match(xml(mo('∫'), mi('v'), mo('='), mo('['), mi('u'), scripts(']', mi('s'), mn('2'))), /_sub/, 'but [u]_s² may be the square of a norm');
  assert.ok(xml(mo('∫'), mi('f'), mo('='), mo('['), mi('h'), scripts(']', from('k', '1'), mi('K'))).includes('_for'), 'nor there is a list');
  const at = (index) => ({ type: 'msub', base: mi('τ'), script: mi(index) });
  assert.ok(!xml(mo('∫'), mi('f'), mo('='), mo('['), mi('F'), scripts(']', at('e'), at('s'))).includes('_sub,$l'), 'ends with an index');
  assert.deepEqual(['a b', '0 k', '0 1'].map((ends) => { const [low, high] = ends.split(' ').map((c) => (/\d/.test(c) ? mn(c) : mi(c))); return xml(mo('['), mi('N'), scripts(']', low, high)).includes('_sub'); }), [true, true, true], 'without an integral nothing is a bound: [x]_0^1 may be cut off at 0 and 1');
}

{
  // what the formula shows to be an index is no power, also for a letter that the paper raises to numbers; all else keeps "to the"
  const sup = (base, script) => ({ type: 'msup', base, script: { ...script, raises: 'number' } });
  const said = (...kids) => { const x = row(...kids); return speech(interpret(x) ?? x); };
  const low = (base, ...script) => ({ type: 'msub', base, script: script.length > 1 ? row(...script) : script[0] });
  const applied = [mo('('), mi('X'), mo(')')];
  assert.deepEqual([said(sup(mi('H'), mn('0')), ...applied), said(sup(mi('H'), mi('i')), ...applied), said(sup(mi('y'), mi('j')), low(mi('g'), mi('j'), mi('k'))), said({ type: 'msubsup', base: mi('x'), low: mi('i'), high: mi('j') }, low(mi('k'), mi('j')))],
    ['capital H superscript 0 open paren capital X close paren', 'capital H superscript i open paren capital X close paren', 'y superscript j end superscript g sub j k end sub', 'x sub i superscript j end superscript k sub j'], 'indices');
  const pair = (between) => [mo('('), mn('0'), mo(between), mi('x'), mo(','), mo('−'), mi('P'), mo(')')];
  assert.deepEqual([',', '≤'].map((sign) => said(sup(mi('H'), mi('i')), ...pair(sign)).includes('superscript')), [true, false], 'arguments apart by a comma, but not the bounds of numbers');
  assert.deepEqual([said(sup(mi('H'), mn('2')), ...applied), said(low(mi('a'), mi('j')), sup(mi('y'), mi('j'))), said(low(mi('𝔽'), sup(mi('p'), mi('k'))), low(mi('a'), mi('k'))), said(sup(mi('ℝ'), mi('n')), ...applied), said({ type: 'munder', base: mo('∑'), script: mi('k') }, low(mi('a'), mi('k'), mi('l')), sup(mi('x'), mi('k'))), said(low(mi('X'), mi('k'), mi('l')), mo('='), mo('∫'), sup(mi('r'), mi('k')), sup(mi('s'), mi('l')), mi('d'), mi('r')), said(sup(mi('H'), mi('k')), mo('('), mi('ε'), mo('+'), mi('M'), mo(')'))].filter((x) => x.includes('superscript')), [], 'powers');
}

// MathCAT says "1.3 bytes"; mathlist.js marks a letter that stands right behind a number
eq(row(mn('1.3'), mi('B', { upright: true, isNoUnit: true })), '1.3 B', ['_B'], 'the name of a size');
eq(row(mn('2'), mi('M', { upright: true, isNoUnit: true }), mi('x')), '2 capital M x', ['_M'], 'a matrix is none');
eq(row(mn('5'), mi('m', { upright: true })), '5 m', [], 'a unit stays one');

{
  // ({\\bf u, I}): the comma stands in a group, and a reader takes u and I for the ends of an interval where it is not set apart
  const pair = (before, ...behind) => mathml(interpret(row(...before, mo('('), row(mi('u'), mo(','), mi('I')), mo(')'), ...behind)), false).includes('$held');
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
  assert.equal(told(at(row(), mn('92'), mn('238')), mi('U', { upright: true }))[0], 'presuperscript 238 presubscript 92 capital U', 'a nuclide');
}
{
  const parts = [[mo('∂'), mi('M')], [at(mo('∂'), mi('C')), mi('f')], [{ type: 'mfrac', bar: true, top: row(mo('∂'), mi('u')), bottom: row(mo('∂'), mi('t')) }]];
  assert.deepEqual(parts.map((x) => told(...x)[1].split(' intent="_partial">').length - 1), [1, 1, 2], 'a boundary, a subdifferential and a derivative as they are written');
}
assert.deepEqual(['p·x', '2·3', '2·x'].map((s) => told(...signsOf(s))[1].includes('_dot')), [true, false, false], 'the dot of vectors');
assert.ok(!told(mi('∇'), mo('·'), mi('u'))[1].includes('intent'), 'a divergence');
assert.deepEqual(['L/K', 'ℤ/n', '(J+K)/K', 'M/xM', 'k/m', '1/2', '(a+b)/c'].map((s) => /_over|_slash/.exec(told(...signsOf(s))[1])?.[0]), ['_over', '_slash', '_slash', '_slash', undefined, undefined, undefined], 'extensions and quotients');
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
  const ring = () => [mi('f'), mo('∘'), mi('g')];
  const entry = (n) => [at(mi('f'), mn(n)), at(mi('g'), mn(n))];
  const words = (...others) => paper(ring(), ...others)[0].alt;
  assert.deepEqual([words(), words([...ring(), mo('='), mo('('), ...entry('1'), mo(','), mo('…'), mo(','), ...entry('9'), mo(')')]), words([...ring(), mo('='), mo('('), mi('f'), mo('('), mi('g'), mo(')'), mo(')')])],
    ['f composed with g', 'f circle sign g', 'f composed with g'], 'a product of entries composes nothing');
  assert.deepEqual([paper([mi('x'), mo('∘'), mi('y')])[0].alt, paper([mi('p'), mo('∘'), mi('q')])[0].alt], ['x circle sign y', 'p circle sign q'], 'nor does it of what nobody calls a map');
}
{
  const ring = (...others) => paper([sup(mi('θ'), mo('∘'))], ...others.map((x) => [sup(x, mo('∘'))]))[0].alt;
  assert.deepEqual([ring(), ring(mi('b')), paper([sup(mn('30'), mo('∘'))])[0].alt], ['theta superscript circle', 'theta superscript circle', '30 degrees'], 'a letter no word calls an angle, and a number');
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
  // a part along something and another λ, no powers; an index in the same place
  const alone = (sign) => [at(mi('χ'), mn('1'), mo(sign)), at(mi('χ'), mo(sign))].map((x) => paper([x])[0].alt);
  assert.deepEqual([alone('∥'), alone('⊕')], [['chi sub 1 superscript parallel', 'chi sub parallel'], ['chi sub 1 superscript circled plus', 'chi sub circled plus']], 'a sign alone above');
  assert.match(told(at(mi('χ'), mn('1'), mo('∥')))[1], /_superscript,\$h.*_parallel/);
}
{
  const log = { type: 'mi', text: 'log', operator: true };
  assert.deepEqual([log, sup(log, mn('2')), at(log, mn('2'))].map((f) => told(f, { type: 'mfrac', top: mi('m'), bottom: mi('n'), bar: true })[0]), ['log', 'log squared', 'log sub 2'].map((f) => `${f} the fraction m over n end fraction`), 'of the whole fraction');
}
for (const [sign, end] of [['.', '.'], [',', ',']]) assert.equal(speech(interpret(row(mi('x'), mo('='), mn('0'), mo(sign), { type: 'mspace' }))), `x equals 0${end}`, 'a stop with room behind it is one all the same');
{
  const dotted = () => ({ type: 'mover', base: mi('w'), script: mo('˙'), accent: true });
  const loads = (...more) => paper([dotted(), mo('='), mi('x')], more)[0].alt;
  assert.deepEqual([loads(mi('w'), mo('⋅'), ...signsOf('(r,s)')), loads(...signsOf('f(⋅)'))], ['w with dot above equals x', 'w dot equals x'], 'a dot above beside one that multiplies');
}
{
  const max = { type: 'mi', text: 'max', upright: true };
  assert.deepEqual([told(at(mi('x'), row(mi('t'), mo('≤'), at(mi('T'), max))))[0], told(at(mi('x'), at(mi('T'), max)))[0], told(at(mi('T'), max))[0]], ['x sub quantity t is less than or equal to capital T sub max end sub end quantity', 'x sub capital T sub max end sub end sub', 'capital T sub max'], 'a word below in an index has an end of its own');
}
{
  const load = (...before) => told(...before, mo('{'), { type: 'mtable', rows: [[mn('1'), row(...signsOf('x>0'))], [mn('0'), { type: 'mtext', text: 'otherwise' }]] })[0];
  const words = 'a value in 2 cases; case 1: 1, if x is greater than 0; case 2: 0, otherwise; end cases';
  assert.deepEqual([load(mi('f'), mo('=')), load(mi('f')), load(mi('f'), mo('='), mn('2')), load(mo('−'))], [`f equals ${words}`, `f times ${words}`, `f equals 2 times ${words}`, `minus ${words}`], 'values of f, and what they are multiplied with');
  const gaps = told(mi('f'), mo('='), mo('{'), { type: 'mtable', rows: [[mn('1'), row({ type: 'mtext', text: 'if' }, { type: 'mspace' }, ...signsOf('x>0'))], [row({ type: 'mspace' }, mn('0')), { type: 'mtext', text: 'otherwise' }]] })[0];
  assert.equal(gaps, `f equals ${words}`, 'gaps are no commas there');
}
assert.deepEqual([told(sup(mi('b'), { ...mi('s'), upper: true }), mo('−'), mn('1')), told(sup(mi('b'), { ...mi('s'), upper: true }), mo('='), mn('1'))].map(([words, xml]) => [words, xml.includes('_end-superscript')]), [['b superscript s end superscript minus 1', true], ['b superscript s equals 1', false]], 'an index is over before a minus');
{
  const isOfTwo = [mi('a'), mo('∈'), mo('{'), mn('0'), mo(','), mn('1'), mo('}')];
  const other = (letter, ...more) => paper([sup(mi('b'), { ...mi('a'), upper: true })], [sup(mi(letter), row(mn('1'), mo('−'), mi('a')))], ...more)[1].alt;
  assert.deepEqual([other('b', isOfTwo), other('c', isOfTwo), other('b')], ['b superscript 1 minus a end superscript', 'c to the power 1 minus a end power', 'b to the power 1 minus a end power'], 'one of two groups and the other, and powers');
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
assert.deepEqual(['X/∼', '(X/∼,d)'].map((s) => { const [x] = paper(signsOf(s)); return [/distributed/.test(x.alt), x.mathml.includes('_equivalence')]; }), [[false, true], [false, true]], 'a quotient');
assert.deepEqual([[...signsOf('g(m)⟶'), { type: 'mfrac', top: mn('1'), bottom: mi('m'), bar: true }], signsOf('h⟶0'), signsOf('p⟶−p'), signsOf('f:A⟶B')].map((kids) => told(...kids)[0]),
  ['g open paren m close paren goes to 1 over m', 'h goes to 0', 'p to minus p', 'f colon capital A to capital B'], 'a long arrow tells a limit as the short one does');
assert.deepEqual([[mi('𝔼'), ...signsOf('(x)→'), mi('c')], [mi('I'), mo(':'), mi('𝔼'), ...signsOf('(x)→'), mi('C')], [mi('q'), mo(':'), mi('ℙ'), ...signsOf('(E)→X')]].map((kids) => /goes to| to /.exec(told(...kids)[0])[0]),
  [' to ', ' to ', ' to '], 'a letter behind an arrow is no limit by its look, behind a mean neither');
assert.deepEqual([[mi('Δ'), mi('χ')], [mi('N'), mi('C')]].map((name) => /squared|superscript 2/.exec(paper([sup(row(...name), mn('2')), mo('+'), mi('x')])[0].alt)[0]), ['squared', 'superscript 2'], 'a change of χ and a name');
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
      joinThousands(made); keepNamesWhole(made); readScripts(made, letters); clarify(interpret(made)); readRange(made);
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
  assert.equal(words(mi('x'), over, mi('P')), 'x is distributed as with i.i.d. above, capital P', 'i.i.d.');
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
  assert.deepEqual([told(at(mi('m'), row(...signsOf('a/b'))))[0], told(sup(mi('m'), row(...signsOf('a/b'))))[0]], ['m sub quantity a slash b end quantity', 'm to the power quantity a over b end quantity'], 'an index of a or of b is no quotient');
  const kth = (k, high) => told(at(mi('w'), row(at(mi('i'), mn(k)), mo('='), mn('1')), mn(high)))[0];
  assert.deepEqual([kth('2', '2'), kth('1', '1'), kth('2', '7')], ['w sub quantity i sub 2 equals 1 end quantity superscript 2', 'w sub quantity i sub 1 equals 1 end quantity superscript 1', 'w, for i sub 2 from 1 to 7'], 'the second of its kind, where the second index is 1');
  assert.match(xml(sup(mi('x'), sup(mi('f'), mo('′')))), /_to-the-power,\$h,_end-power/, 'a prime above');
  const above = (...kids) => { const [words, xml] = told(sup(mi('x'), kids.length > 1 ? row(...kids) : kids[0])); assert.equal(/superscript/.test(words), /_superscript/.test(xml), words); return /superscript/.test(words); };
  assert.deepEqual([signsOf('i,j'), signsOf('1:t'), signsOf('t|s'), signsOf('i→j'), [mo('↑')], [mo('×')], signsOf('T−t'), signsOf('c(d'), signsOf('a]'), signsOf('2[t−1]'), signsOf('2(t)'), [sup(mi('a'), mo('′'))], [...signsOf('(2'), sup(mo(')'), mo('′'))]].map((kids) => above(...kids)), Array(13).fill(true), 'what is not reckoned is no power');
  assert.deepEqual([signsOf('2n'), signsOf('2(n−1)'), signsOf('D(D−1)'), signsOf('n/2'), signsOf('−n'), signsOf('2'), signsOf('′′')].map((kids) => above(...kids)), Array(7).fill(false), 'what is reckoned is one');
  const onWord = (word, high, more) => /superscript/.test(told(sup(mi(word, { upright: true, ...more }), high))[0]);
  assert.deepEqual([onWord('net', row(...signsOf('⟨p⟩'))), onWord('data', row(...signsOf('k,l'))), onWord('log', mi('k'), { operator: true }), onWord('cm', mn('2'))], [true, true, false, false], 'a word has indices as a letter has');
  // bounds are no index and power, and the bar of \left.\right| has them by itself
  const bounded = (base) => ({ type: 'msubsup', base, low: mn('0'), high: mn('1') });
  assert.deepEqual([[mo('∫'), mi('f'), mo('='), mo('['), mi('g'), bounded(mo(']'))], [bounded(row(mi('g'), { ...mo('|'), fence: true }))], [mo('|'), mi('g'), bounded(mo('|'))]].map((kids) => told(...kids)[0]),
    ['integral f equals open bracket g close bracket evaluated from 0 to 1', 'g vertical bar sub 0 superscript 1', 'vertical bar g vertical bar sub 0 to the 1'], 'bounds');
  assert.match(told(mo('∫'), mi('f'), mo('='), bounded(row(mi('g'), { ...mo('|'), fence: true })))[1], /<mi>g<\/mi><msubsup><mo>\|/, 'the bar with its bounds');
  assert.equal(told(mo('∫'), mo('['), mi('u'), { ...bounded(mo(']')), low: mi('s'), high: mn('2') })[0], 'integral open bracket u close bracket sub s squared', 'the square of a seminorm');
  const entry = (low, high) => told(mo('['), mi('A'), { type: 'msubsup', base: mo(']'), low, high });
  assert.deepEqual([[mi('i'), mi('j')], [mi('i'), mn('2')], [mn('0'), mi('∞')]].map((ends) => entry(...ends)[0].replace(/.*bracket /, '')), ['sub i superscript j', 'sub i squared', 'sub 0 superscript infinity'], 'an entry of a matrix, a square, and no bounds without an integral');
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
  assert.equal(words(signsOf('E∼Q')), 'capital E tilde sign capital Q', 'nothing is random');
  assert.equal(words(signsOf('p∼q'), signsOf('p≿r'), signsOf('𝔼[x]')), 'p tilde sign q', 'liked as well');
  assert.equal(words(signsOf('J∼q'), signsOf('y∼q(·|x)')), 'J is distributed as q'.replace('J', 'capital J'), 'a law of what the dot stands for');
}
{
  const third = (letter, low) => (low ? at(mi(letter), mi(low), mn('3')) : sup(mi(letter), mn('3')));
  const isNumber = (x, ...others) => { const words = paper([x], ...others)[0].alt; assert.ok(/superscript 3|cubed/.test(words), words); return /superscript/.test(words); };
  // that a capital is a number the paper has to tell
  const isOne = (letter) => signsOf(`${letter}>1`);
  assert.deepEqual([isNumber(third('S'), isOne('S')), isNumber(third('S'), [sup(mi('S'), mn('1'))]), isNumber(third('S'), [sup(mi('S'), row(mi('n'), mo('−'), mn('1')))]), isNumber(third('S'), [mi('y'), mo('∈'), third('S')]), isNumber(third('𝕋')), isNumber(third('ℝ'), [mi('y'), mo('∈'), third('ℝ')])], [false, true, true, true, true, false], 'spheres and tori');
  assert.deepEqual([isNumber(third('W', 'μ'), isOne('W')), isNumber(third('W', 'μ'), [at(mi('W'), mi('μ'), mo('±'))]), isNumber(third('A', 'μ'), [at(mi('A'), mi('μ'), mi('a'))])], [false, true, true], 'fields');
  assert.deepEqual([isNumber(third('L'), [sup(mi('L'), mn('2')), ...signsOf('(ℝ)')]), isNumber(third('H'), [sup(mi('H'), mn('2')), ...signsOf('(t)')], isOne('H'))], [true, false], 'spaces, and the rate H²(t)');
  assert.deepEqual([isNumber(third('k'), [sup(mi('k'), mn('1'))]), isNumber(third('x'), [sup(mi('x'), mn('1')), mo(','), sup(mi('x'), mn('2'))])], [true, true], 'coordinates, and the third of what has a first: nobody writes a first power');
}
assert.deepEqual([told(sup(mi('Γ'), mo('≠')))[0], told(at(mi('X'), mo('≤')))[0], told(sup(mi('x'), mo('∗')))[0]], ['capital gamma superscript not equal to', 'capital X sub less than or equal to end sub', 'x star'], 'a relation as an index');
{
  assert.deepEqual(['(a,b)⊆(c,d)', 'A⊆(c,d)', 'x∈(c,d)'].map((s) => told(...signsOf(s))[1].split('$held').length - 1), [2, 0, 0], 'pairs that are parts of pairs, and intervals');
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
  assert.deepEqual([numbers([low('C', 'κ', '2')], [{ ...to('C', '1'), script: mi('∞') }], signsOf('C>1')), numbers([low('C', 'b', '2')], [to('C', '1')]), numbers([low('C', 'i', '2')], [low('C', 'i', '1')])], [['power'], ['superscript'], ['superscript']], 'a constant in a paper with the space of the same letter');
  assert.deepEqual([numbers([to('x', '2'), mo('+'), to('m', '2')]), numbers([to('ℝ', '2')], [to('ℝ', 'n')]), numbers([to('B', '3')], [to('B', 'k')], signsOf('B>1')), numbers([to('K', '2')], [to('K', 'q')], signsOf('K>1')), numbers([to('P', '2')], [{ ...to('P', '1'), script: mi('∞') }], signsOf('P>1'))], [all('power', 2), ...all(['power'], 4)], 'powers beside other powers');
}
assert.deepEqual([told(sup(row(mo('{'), mn('0'), mo(','), mn('1'), mo('}')), mi('H')))[0], told(at(mo('∑'), row(mi('i'), mo('='), mn('1')), mi('G')), mi('x'))[0].replace(/^the /, ''), told(sup(mi('V'), mi('G')))[0]], ['open brace 0 comma 1 close brace to the capital H', 'sum from i equals 1 to capital G of x', 'capital V superscript capital G'], 'words of length H, a sum up to G, and what G leaves as it is');
assert.deepEqual([mi('f'), mi('S'), mi('θ'), mn('45')].map((x) => told(sup(x, mo('∘')))[0]), ['f superscript circle', 'capital S superscript circle', 'theta degrees', '45 degrees'], 'a dual and an interior are no angles');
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
  assert.equal(said(at(mi('D'), row(mo('⊥'), mo('!')))), 'capital D sub perp exclamation mark end sub');
  assert.match(said(mo('|'), mi('g'), mo('|'), mo('!')), / factorial$/, 'the factorial of a size');
  assert.equal(said(at(mi('F'), mi('s'), row(mi('θ'), mo('('), mi('τ'), mo(')')))), 'capital F sub s superscript theta open paren tau close paren end superscript', 'the time a flow runs to');
  const frame = [at(mi('e'), mi('i'), mi('a')), mo('='), at(mi('E'), mi('j'), mi('b'))];
  const [inverse, lift] = [() => at(row(mo('('), mi('L'), mo(')')), mi('j'), mi('a')), () => sup(mi('e'), row(mi('b'), mi('j')))];
  assert.deepEqual([paper([inverse()])[0].alt, paper([lift()], frame)[0].alt, paper([lift()])[0].alt, paper([sup(mi('e'), row(mi('x'), mi('t')))], frame)[0].alt].map((w) => / superscript /.test(w)), [true, true, false, false], 'places above and below in a paper with a frame');
  assert.equal(paper([at(mi('e'), mn('0'), mn('0'))], frame)[0].alt, 'e sub 0 superscript 0');
  const [ofE, others] = [(name) => [sup(mi('e'), mi(name))], ['x', 'y', 'w'].map((name) => [sup(mi(name), mi('j'))])];
  assert.deepEqual([paper(ofE('j'), ...others)[0].alt, paper(ofE('M'), ofE('i'))[0].alt, paper(ofE('z'), [sup(mi('e'), row(mi('i'), { type: 'mfrac', top: mi('θ'), bottom: mn('2'), bar: true }))])[0].alt], ['e to the j', 'e to the capital M', 'e to the z'], 'e is the number, whatever else has the same letter above');
  const cube = () => [sup(mi('Λ'), mn('3')), mi('H')];
  assert.deepEqual([paper(cube())[0].alt, paper(cube(), [mi('Λ'), mo('='), mn('1')])[0].alt], ['capital lambda superscript 3 end superscript capital H', 'capital lambda cubed capital H'], 'an exterior power, and a number');
  const marked = (mark, n) => row(mo(mark), { type: 'mspace' }, mn(n));
  assert.deepEqual([said(sup(mi('a'), marked('†', '2'))), said(sup(mi('t'), marked('∗', '3'))), said(at(mi('n'), mi('b'), marked('∗', '4'))), speech(interpret(sup(row(), marked('∗', '2'))))], ['a dagger squared', 't star cubed', 'n sub b star to the 4', 'superscript star, 2'], 'a mark and a power in one script, and the marks of an author');
  const order = (from, to) => { const tree = interpret(row(mi('𝒪'), mo('('), mn(from), mo('−'), mn(to), mo(')'))); readRange(tree); return speech(tree); };
  assert.deepEqual([order('0.01', '1'), order('5', '1')].map((w) => / to /.test(w)), [true, false], 'from one order to another');
  const powers = interpret(row(mi('𝒪'), mo('('), sup(mn('10'), row(mo('−'), mn('1'))), mo('−'), mn('1'), mo(')')));
  readRange(powers);
  assert.equal(speech(powers), 'script capital O open paren 10 to the minus 1 to 1 close paren', 'a power of ten as well');
}
{
  const relation = (text, ...others) => { const doc = paper(signsOf(text), ...others); return /is (equivalent or isomorphic|equivalent|asymptotically equal|approximately equal) to|similar-or-equal sign|is much less than|is absolutely continuous with respect to|implies|converges weakly to/.exec(doc[0].alt)?.[0]; };
  const [SPACES, NUMBERS, SIGN, NEAR] = ['is equivalent or isomorphic to', 'is approximately equal to', 'similar-or-equal sign', 'is approximately equal to'];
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
  const power = () => [sup(mi('t'), mi('c')), { ...mo('∥'), role: 'rel' }, mi('q'), mo('−'), mn('1')];
  assert.deepEqual(['No crumb divides another.', 'Two shelves are parallel, and none divides the room.', 'Hay is dry.'].map((words) => inPaper(words, power())[0]), ['t superscript c exactly divides q minus 1', 't superscript c is parallel to q minus 1', 't superscript c parallel sign q minus 1'], 'crumbs and shelves');
  const partition = (words) => inPaper(words, signsOf('λ⊢n'), signsOf('λ⊢2'), signsOf('Γ⊢A'));
  assert.deepEqual(partition('Each partition of n is a heap of crumbs.'), ['lambda is a partition of n', 'lambda is a partition of 2', 'capital gamma proves capital A'], 'heaps');
  assert.deepEqual([partition('A sequent is a partition of its formulas.')[0], partition('Hay is dry.')[0]], ['lambda proves n', 'lambda turnstile n'], 'logic, and hay');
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
  const now = 'capital lambda superscript 3 end superscript capital H';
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
  assert.deepEqual([inLine(signsOf('G≃H'), ' in this category')[0], inLine(signsOf('G≃H'), ' in this oven')[0], inLine(signsOf('G≃8'), ' in this category')[0]], ['capital G is equivalent to capital H', 'capital G similar-or-equal sign capital H', 'capital G is approximately equal to 8'], 'categories');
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
  assert.ok(applies(mi('φ'), mo('('), mi('A'), mo('∩'), mi('U'), mo(')')) && applies(mo('('), mi('f'), mo('∘'), mi('g'), mo(')'), mo('('), mi('φ'), mo('('), mi('x'), mo(')'), mo(')')), 'a map of a part of a set, and two maps of a value, are no products');
  assert.ok(applies(mo('('), mi('g'), { type: 'msup', base: mo(')'), script: mo('∗') }, mo('('), mi('f'), mo(')')) && applies({ type: 'mfrac', top: row(mo('∂'), mi('f')), bottom: row(mo('∂'), mi('x')), bar: true }, mo('('), mi('x'), mo(')')), 'nor what is pulled back, nor a derivative at a point');
  // ]a, f(x)[ as a whole row was made a row of its own again and again
  const interval = [mo(']'), mi('a'), mo(','), mi('f'), mo('('), mi('x'), mo(')'), mo('[')];
  for (const kids of [interval, [mo('{'), ...interval, mo('}')], [mi('t'), mo('∈'), ...interval], [...interval.slice(0, -1), { type: 'msup', base: mo('['), script: mn('2') }], [mo('['), ...interval.slice(1)]]) assert.ok(told(...kids)[1].includes('<mi>a</mi>'), 'an interval that is all of a row');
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
{
  // "to the power" needs a reason in the paper; without one what stands above is told by its place
  const isPower = (formula, ...others) => { const [{ alt }] = paper(formula, ...others); assert.ok(/superscript|squared|cubed|to the/.test(alt), alt); return !/superscript/.test(alt); };
  const all = (is, n) => Array(n).fill(is);
  const inSet = [signsOf('B∈ℬ'), signsOf('V⊂G')];
  const bracket = (inside, high) => [mo('('), ...inside, sup(mo(')'), high)];
  const minus = (...kids) => row(mo('−'), ...kids);
  const inverse = (letter) => sup(mi(letter), minus(mn('1')));
  assert.deepEqual([
    isPower([sup(mi('𝕌'), mi('c'))]), isPower([sup(mi('𝕌'), row(...signsOf('c(x)')))]), isPower([sup(mi('T'), row(...signsOf('c/χ(u)')))], [sup(mi('T'), mi('c'))]), isPower([sup(mi('ℳ'), mo('◇'))]),
    isPower(bracket([at(mi('V'), mi('p'))], mi('B')), ...inSet), isPower(bracket(signsOf('gVh'), mi('B')), ...inSet), isPower(bracket([at(mi('V'), mi('p'))], mi('h')), [inverse('h'), mi('V'), mi('h')]),
  ], all(false, 7), 'labels, what is restricted to a block, and what is turned by h');
  assert.deepEqual([[sup(mi('w'), mi('α'))], [at(mi('C'), mi('ℓ'), row(...signsOf('1/2')))]].map((x) => isPower(x, [at(mi('C'), mi('ℓ'), mi('α'))])), [false, false], 'one of a family');
  assert.deepEqual([
    isPower([mi('w'), mo('∈'), sup(mi('H'), row(...signsOf('1/2')))]), isPower([mo('‖'), mi('f'), { type: 'msub', base: mo('‖'), script: sup(mi('ℓ'), mn('2')) }]), isPower([sup(mi('A'), row(...signsOf('π(k)')))], signsOf('A>1')), isPower([sup(mi('D'), mn('2'))]),
  ], all(false, 4), 'spaces, a policy, and a D nothing is told of');
  assert.deepEqual([
    isPower([sup(mn('2'), mi('n'))]), isPower([sup(mi('x'), mn('2'))]), isPower([sup(mi('e'), minus(mi('x')))]), isPower([sup(mi('ℝ'), mi('n'))]), isPower([sup(mi('n'), minus(mi('ξ'), mo('/'), mn('2')))]), isPower([sup(mi('x'), sup(mn('2'), mi('k')))]),
    isPower(bracket(signsOf('1−p'), row(...signsOf('n−k')))), isPower(bracket(signsOf('1+z'), mi('m'))), isPower([mi('𝔼'), mo('['), sup(mi('X'), mn('2')), mo(']')]), isPower([sup(mi('D'), mn('2'))], signsOf('D>1')), isPower([mo('|'), mi('x'), sup(mo('|'), mi('p'))]),
  ], all(true, 11), 'powers with a reason');
  assert.deepEqual([isPower([sup(mi('p'), mi('k'))], signsOf('1−p'), signsOf('k≥1')), isPower([sup(mi('p'), mi('k'))], signsOf('k≥1'))], [true, false], 'the k-th power of a chance');
  const [N, X] = [(high) => sup(mi('N'), high), (high) => sup(mi('X'), high)];
  assert.deepEqual([isPower([X(row(...signsOf('17/30')))]), isPower([N(minus(mi('α')))]), isPower([mn('2'), sup(mi('C'), minus(mn('1'), mo('/'), mi('α')))]), isPower([sup(mi('H'), minus(mi('s')))])], [true, true, true, false], 'a fraction or a minus above, and a space');
  assert.deepEqual([isPower([X(mn('5')), mo('+'), mn('2'), X(mn('4')), mo('+'), X(mn('2'))]), isPower([mi('ρ'), sup(mi('R'), mn('3'))], signsOf('ρ>1')), isPower([N(mn('2')), mo('+'), mn('2'), mi('N')]), isPower([X(mn('2'))], [mn('3'), X(mn('2'))])], all(true, 4), 'a polynomial, and what is reckoned with');
  assert.deepEqual([isPower([sup(mi('λ'), row(mi('ml', { upright: true }), ...signsOf('(π)')))]), isPower([sup(mi('t'), sup(mi('p'), row(...signsOf('O(c)'))))])], [true, true], 'a function above, and what has a power itself');
  assert.deepEqual([isPower([sup(mo('⊢'), mn('0'))]), isPower([sup(mi('NC', { upright: true }), row(mn('2'), mo('+')))]), isPower([at(mn('1'), minus(mn('3')), minus(mn('1')))])], all(false, 3), 'a level, a class and a genus');
  const D = (high) => sup(mi('D'), high);
  assert.deepEqual([isPower([D(mn('0'))]), isPower([bracket([mo('·')], mn('0'))].flat()), isPower([sup(mn('10'), mn('0'))]), isPower([sup(mn('4'), mn('1'))]), isPower([sup(mi('a'), sup(mn('2'), mn('1')))])], [false, false, true, false, true], 'what stands at 0, and a 1 nobody raises to');
  const T = (high) => sup(mi('T'), high);
  assert.deepEqual([isPower([T(minus(mn('1')))], [T(mn('0'))], [T(mn('1'))]), isPower([T(minus(mn('1')))]), isPower([inverse('g')], [sup(mi('g'), mn('0'))], [sup(mi('g'), mn('1'))])], [false, true, true], 'a level below 0, and two inverses');
  const a = (n) => ({ type: 'msub', base: mi('a'), script: n });
  assert.deepEqual([isPower([a(mn('2')), X(mn('2')), mo('+'), mo('⋯'), mo('+'), a(mi('m')), X(mi('m'))]), isPower([T(row(...signsOf('q/(q+1)')))]), isPower([sup(mi('B'), row(...signsOf('1/2')))]), isPower([D(mn('2')), mi('f')]), isPower([X(mn('2')), mo('/'), mn('8')]), isPower([mi('𝔼'), mo('['), sup(mi('W'), mn('2')), mo(']')])], all(true, 6), 'a polynomial, roots, a second derivative and a moment');
  const p = (n) => sup(mi('p'), n);
  // words and formulas of one paragraph; the words of the formula `n`
  const inText = (n, ...parts) => {
    const kids = parts.map((part) => { if (typeof part === 'string') return { pieces: [{ kind: 'G', text: part }] }; const tree = clarify(interpret(row(...part))); return { role: 'Formula', kids: [], tree, alt: speech(tree), mathml: mathml(tree, false), display: false }; });
    readPaper([{ role: 'P', kids }]);
    return !/superscript/.test(kids[n].alt);
  };
  const marks = () => [[p(mn('1'))], ', ', [p(mn('2'))], ' and ', [p(mn('3'))]];
  assert.deepEqual([
    inText(2, ...marks()), inText(6, ...marks(), ' with ', [mn('2'), p(mn('2')), mo('+'), mn('1')]), inText(6, ...marks(), ' with ', [at(mi('p'), mn('1'), mn('2'))]),
    inText(2, [p(mn('2'))], ', ', [p(mn('3'))], ', ', [p(mn('4'))]), inText(4, [p(mn('1'))], ' is less than ', [p(mn('3'))], ' and ', [p(mn('2'))]),
  ], [false, true, true, true, false], 'marks in one list, powers of the same letter, and what stands beside a first');
  assert.deepEqual([isPower([sup(mi('𝒞'), mn('2'))]), isPower([mo('['), sup(mn('1'), mn('1')), sup(mn('2'), minus(mn('1'))), mo(']')]), isPower([mi('τ'), mo('∝'), sup(mi('L'), mn('2'))])], [false, false, true], 'a class, a symbol and a scale');
  const y = (l, n) => at(mi('y'), mn(l), mn(n));
  const parts = (letter) => ['1', '3'].map((n) => [sup(mi(letter), mn(n))]);
  assert.deepEqual([isPower([mi('Q'), mo('='), mn('3'), y('1', '2'), mo('−'), mn('5'), y('2', '2')], ...parts('y'), [y('1', '1')]), isPower([mi('h'), y('2', '2')], ...parts('y')), isPower([mi('O'), mo('('), sup(mi('s'), mn('2')), mo(')')], ...parts('s'))], all(true, 3), 'a form, a weight and an order, whatever else the letter has above');
  const order = (n) => ({ type: 'msub', base: mi('A'), script: sup(mi('ν'), mn(n)) });
  assert.deepEqual([isPower([sup(mi('ν'), mn('4'))], [order('0')], [order('1')]), isPower([order('2')], [order('0')], [order('1')]), isPower([{ type: 'msub', base: mi('A'), script: row(mi('j'), mo(','), sup(mi('ν'), mn('2'))) }], [order('0')], [order('1')])], [true, false, false], 'a power, and the name of an order');
  const again = (letter) => [1, 2, 3].map(() => [sup(mi(letter), mn('0'))]);
  assert.deepEqual([isPower([inverse('T')], ...again('T'), ...again('S'), [inverse('S')]), isPower([inverse('A')], ...again('T'), ...again('S'), [inverse('S')], [inverse('T')]), isPower([inverse('T')], ...again('T')), isPower([inverse('C')], ...again('C')), isPower([inverse('T')], ...again('T'), [sup(mi('T'), mn('0')), mo('='), mn('1')]), isPower([inverse('g')], ...again('T'), ...again('S'), [inverse('S')], [inverse('T')])], [false, false, false, true, true, true], 'levels of types, a space or a constant, what is 1 at 0, and an element');
  assert.deepEqual([isPower([at(mn('1'), mn('3'), minus(mn('1'))), at(mi('t'), mn('5'), minus(mn('1')))]), isPower([sup(mi('𝒞', { operator: true }), mn('2'))])], [false, false], 'a genus and a class typed as an operator');
  // ω_t² beside ω_t¹: of a number it is a square, of a map its second part
  const part = (letter, n) => at(mi(letter), mi('t'), mn(n));
  assert.deepEqual([isPower([part('ω', '2')], [part('ω', '1')], signsOf('ω>0')), isPower([part('ψ', '2')], [part('ψ', '1')])], [true, false], 'a square and a second part');
  const typed = (s) => signsOf(s).map((k) => (/^[a-z]$/.test(k.text) ? { ...k, text: String.fromCodePoint(0x1d68a + k.text.codePointAt(0) - 97) } : k));
  tellSans(typed('abcdefghijklmnopqrstuvwxyz').map((k) => k.text));
  assert.deepEqual([paper(typed('doi:10.2514/z'))[0].alt.includes('typewriter'), paper(typed('c=1'))[0].alt.includes('typewriter')], [false, true], 'an address, and a letter by itself');
  const sum = (from) => [{ type: 'munderover', base: mo('∑'), low: row(mi('k'), mo('='), mn(from)), high: mi('n') }];
  assert.deepEqual([isPower([...sum('0'), sup(mi('x'), mi('k', { raises: 'number' }))], [sup(mi('x'), mn('2'))]), isPower([sup(mi('x'), mi('y')), mo('='), inverse('x')], [sup(mi('x'), mn('5')), mo('='), sup(mi('y'), mn('4'))])], [true, false], 'a series, and x turned by y');
}
{
  const dots = mo('⋯');
  const said = told(mi('f'), mo('∗'), mi('g'), mo('∗'), { ...dots }, mo('∗'), mi('h'))[0];
  assert.deepEqual([said.match(/asterisk/g)?.length, /star/.test(said)], [3, false], 'all signs of a convolution have one name');
  const word = (text) => ({ type: 'mtext', text });
  assert.deepEqual([told(mn('0'), mo('−'), word('dimensional faces'))[0], told(mi('a'), mo('−'), word('const'))[0]].map((s) => /minus/.test(s)), [false, true], 'a hyphen typed as a minus');
}
{
  const power = (n) => sup(mo('|'), n);
  const kernel = () => [mi('ρ'), mo('∗'), mo('|'), mi('x'), power(row(mo('−'), mn('1')))];
  assert.equal(told(...kernel(), mo('+'), ...kernel())[0].match(/asterisk/g)?.length, 2, 'a convolution with what stands between bars');
  const knot = (high) => (high ? at(mn('3'), mn('1'), high) : at(mn('3'), mn('1')));
  assert.equal(paper([knot(), mo('/'), knot(mi('m'))])[0].alt, '3 sub 1 end sub slash 3 sub 1 superscript m', 'two knots');
  assert.match(told(mo('{'), mi('Y'), mo(':'), mi('Ω'), mo('↦'), mi('ℝ'), mo(','), mi('Y'), mo('>'), mn('0'), mo('}'))[0], /capital Y colon/, 'a map in a set');
  assert.doesNotMatch(told(mi('ℙ'), mo('−'), mi('a'), mo('.'), mi('s'), mo('.'))[0], /minus|period/, 'almost surely');
}
{
  // the symbols of a genus have indices above, the forms of the same paper squares
  const minus = (...kids) => row(mo('−'), ...kids);
  const formula = (kids) => { const tree = clarify(interpret(row(...kids))); return { role: 'Formula', kids: [], tree, alt: speech(tree), mathml: mathml(tree, false), display: false }; };
  const isPower = (kids, ...words) => { const x = formula(kids); readPaper([{ role: 'P', kids: [...words.map((text) => ({ pieces: [{ kind: 'G', text }] })), x] }]); return !/superscript/.test(x.alt); };
  const onGenera = (kids) => isPower(kids, 'The genus of a lattice has a symbol, ');
  const v = (n, high) => at(mi('v'), mn(n), high);
  assert.deepEqual([
    onGenera([v('1', mn('2')), mo('+'), mn('7'), v('2', mn('2'))]), onGenera([sup(mn('2'), mi('m')), sup(mn('2'), row(...signsOf('f(m)')))]),
    onGenera([at(mn('1'), mn('4'), mn('2')), v('7', mn('3'))]), onGenera([v('1', mn('1')), at(mi('w'), minus(mn('5')), minus(mn('1')))]),
    onGenera([mo('['), sup(mn('1'), mn('2')), { type: 'msub', base: mo(']'), script: mn('6') }, v('3', minus(mn('1')))]), onGenera([mo('['), sup(mi('v'), mn('1')), sup(mi('w'), minus(mn('1'))), mo(']')]),
    onGenera([{ type: 'msub', base: row(mo('['), sup(mn('1'), mn('3')), sup(mn('2'), minus(mn('1'))), mo(']')), script: mn('8') }, v('5', minus(mn('1')))]),
  ], [true, true, false, false, false, false, false], 'the squares of a form, and the symbols of a genus');
  const script = (n) => sup(mi('𝒞'), mn(n));
  assert.deepEqual([isPower([mn('5'), script('3'), mo('−'), mn('1')]), isPower([mn('5'), script('2'), ...signsOf('(U)')]), isPower([mi('x'), script('2')]), isPower([sup(row(mi('𝒟'), mi('ℰ')), mn('2')), ...signsOf('(n)')]), isPower([sup(row(mi('d'), mi('Φ')), mn('2'))])], [true, false, false, false, true], 'a script letter with a number before it, a space, a name of two letters and a square of a difference');
}
{
  // where a binomial, a step and a map are over, and names typed as products
  const frac = (top, bottom) => ({ type: 'mfrac', top, bottom, bar: false });
  const choose = (n, k, open = '(', close = ')') => ({ type: 'mrow', fenced: true, kids: [mo(open), frac(n, k), mo(close)] });
  const inPaper = (words, ...formulas) => {
    const kids = formulas.map((f) => { const tree = clarify(interpret(row(...f))); return { role: 'Formula', kids: [], tree, alt: speech(tree), mathml: mathml(tree, false), display: false }; });
    readPaper([{ role: 'P', kids: [{ pieces: [{ kind: 'G', text: words }] }, ...kids] }]);
    return kids.map((x) => x.alt);
  };
  const say = (...kids) => inPaper('', kids)[0];
  assert.equal(say(choose(mi('m'), mi('s')), choose(mi('n'), mi('t'))), 'quantity m choose s end quantity quantity n choose t end quantity');
  assert.equal(say(choose(row(choose(mi('m'), mi('s')), mo('−'), mi('a')), mi('t'))), 'quantity quantity m choose s end quantity minus a end quantity choose t');
  assert.equal(say(choose(mi('m'), mi('s'))), 'm choose s');
  const again = () => [choose(mi('m'), mi('s'), '((', '))')];
  assert.deepEqual([inPaper('A multiset of sacks', again())[0], inPaper('Two sacks', again())[0]], ['m multichoose s', 'double paren m over s close double paren']);
  assert.equal(mathml(clarify(interpret(row(...again()))), false).match(/intent="([^"]*)"/)[1], '_(_double-paren,$n,_over,$k,_close-double-paren)');
  assert.deepEqual([inPaper('A modal logic is', signsOf('□◇p→◇□p'))[0], inPaper('The mill is', signsOf('□p'))[0]], ['box diamond p to diamond box p', 'square p'], 'what is necessary, and a square');
  assert.deepEqual(['P≪Q', 'μ≫ν', 'R≪S', 'σ≪π'].map((x) => /sign/.test(inPaper('Let two probability distributions be given.', signsOf(x)).join(' '))), [true, true, false, false]);
  assert.deepEqual(['p≪q', 'γ(s)≪γ(t)', '|a|≪1', 'd(p,q)≪R'].map((x) => /sign/.test(inPaper('A timelike curve from one place to another.', signsOf(x)).join(' '))), [true, true, false, false]);
  assert.deepEqual(['a∧b→y=z', 'γx→x=y', 'n=3→n=2', 'H<0→H=0', 'β:A→B=C', 'm=∫q→∫q=m'].map((x) => /right arrow/.test(say(...signsOf(x)))), [true, true, false, false, false, false]);
  assert.deepEqual([say(...signsOf('(5→4)')), say(...signsOf('x→0')), say(mi('𝒜'), mo('→'), mi('𝒜'), mo('/'), mi('𝔭'))].map((x) => /goes to/.test(x)), [false, true, false], 'a step, a limit and a quotient');
  // what types a map in a set, and what is said of its letter
  assert.deepEqual([say(...signsOf('{τ:A≅B}')), say(...signsOf('{A,τ:A↠B}')), say(...signsOf('{τ:(A→C)≅B|τ∈N}')), say(...signsOf('{A:A≅B}')), say(...signsOf('{n:a=n}'))].map((x) => /such that/.test(x.split('vertical')[0].replace(/such that tau in/, ''))), [false, false, false, true, true], 'a map between two sides that do not hold it');
  const Pic = () => [mi('𝒫'), mi('i'), { type: 'msub', base: mi('c'), script: mi('X') }];
  assert.deepEqual([say(...Pic()), say(mi('𝒫'), mi('i'), mi('b'))], ['Pic sub capital X', 'script capital P i b'], 'the name of a functor');
  assert.deepEqual([say(...signsOf('V/∼=V/N')), say(...signsOf('V/N'))].map((x) => x.match(/modulo|slash/g).join()), ['modulo,modulo', 'slash'], 'two quotients of one formula');
  const left = (...high) => sup({ type: 'mrow', kids: [] }, high.length > 1 ? row(...high) : high[0]);
  assert.deepEqual([
    inPaper('A family of connections', [left(mi('t')), mi('∇')])[0], inPaper('A family of maps', [left(mi('t')), mi('A')], [left(mi('t'), mo('+'), mn('1')), mi('A')])[0], inPaper('The transpose of A', [left(mi('t')), mi('A')])[0],
  ].map((x) => /transpose/.test(x)), [false, false, true], 'one for each time, and a transpose');
  assert.equal(say(mi('a'), mo('╌'), mi('b')), 'a minus b', 'a short minus');
  assert.equal(say({ type: 'mfrac', top: { type: 'mtext', text: 'such that' }, bottom: row(...signsOf('a>0')), bar: false }), 'such that a is greater than 0', 'a line of words, broken');
  const angle = (...kids) => say(...kids, mo('≅'), mi('B'));
  assert.deepEqual([angle(mo('∠'), mi('A')), angle({ type: 'msub', base: mi('A'), script: mo('∠') })].map((x) => /congruent/.test(x)), [true, false], 'an angle, and what is named by one');
  assert.match(say(...signsOf('{f(z):A→B|m∈N}')), /colon capital A to capital B such that m/, 'a family of maps');
  const typed = (text) => [...signsOf(text)];
  assert.deepEqual([inPaper('The real part is', typed('Re(z)'))[0], inPaper('The rate is', typed('Re(z)'))[0], inPaper('The Reynolds number and the real part', typed('Re(z)'))[0]].map((x) => x.startsWith('Re ')), [true, false, false], 'the real part');
  assert.doesNotMatch(inPaper('The real part is', typed('Re(t)'), typed('L=e(t)'))[0], /^Re /, 'a resistance times a voltage');
  assert.equal(inPaper('The identity is', typed('n=id'))[0], 'n equals i d', 'a place');
  assert.deepEqual([inPaper('The identity is', typed('τ=id'))[0], inPaper('The identity is', typed('τ=idx'))[0], inPaper('The mill is', typed('τ=id'))[0]], ['tau equals id', 'tau equals i d x', 'tau equals i d']);
}
{
  // a letter whose power the paper shows somewhere has powers elsewhere too
  const inPaper = (words, ...formulas) => {
    const kids = formulas.flatMap((f) => { const tree = clarify(interpret(row(...f))); return [{ role: 'Formula', kids: [], tree, alt: speech(tree), mathml: mathml(tree, false), display: false }, { pieces: [{ kind: 'G', text: ' and ' }] }]; });
    readPaper([{ role: 'P', kids: [{ pieces: [{ kind: 'G', text: words }] }, ...kids] }]);
    return !/superscript/.test(kids[0].alt);
  };
  const [z, m, a] = ['z', 'm', 'a'].map((c) => mi(c));
  const over = (top, bottom) => ({ type: 'mfrac', top, bottom, bar: true });
  const power = (base, ...high) => sup(mi(base), high.length > 1 ? row(...high) : high[0]);
  const isSum = (k) => power('z', m, mo('−'), mi(k));
  assert.deepEqual([
    inPaper('', [power('z', m)], [over(power('z', mi('k')), row(mi('k'), mo('!')))]),
    inPaper('', [power('z', m)], [over(isSum('k'), row(mo('('), m, mo('−'), mi('k'), mo(')'), mo('!')))]),
    inPaper('', [power('z', m)], [over(power('z', mi('k')), row(m, mo('!')))]),
  ], [true, true, false], 'z^k over k factorial');
  const size = [mo('|'), mi('x'), sup(mo('|'), mi('p'))];
  const isOne = (letter) => [mi(letter), mo('>'), mn('1')];
  assert.deepEqual([
    inPaper('', [power('z', mi('p'), mo('−'), mn('1'))], isOne('z'), size), inPaper('', [power('z', mi('p'))], isOne('z')), inPaper('', [power('ℓ', mi('p'))], isOne('ℓ'), size), inPaper('', [power('z', mi('p'))], isOne('z'), size, [power('z', mo('('), mi('k'), mo(')'))]),
    inPaper('', [power('q', m)], [{ type: 'msub', base: mi('𝔽'), script: mi('q') }]),
  ], [true, false, false, false, true], 'an exponent of the paper, a space, a letter that is numbered, and the order of a field');
  assert.deepEqual([inPaper('', [power('z', mi('p')), ...signsOf('(t)')], isOne('z'), size), inPaper('', [power('z', mi('p')), ...signsOf('(t+1)')], isOne('z'), size)], [false, true], 'a function with its parameter, and a product');
  // what the paper shows of this very power
  const eq = (left, ...right) => [left, mo('='), ...right];
  assert.deepEqual([
    inPaper('', eq(power('J', mn('2')), mo('−'), mi('I'))), inPaper('', eq(power('A', mn('3')), mo('−'), mi('A'))), inPaper('', eq(power('H', mn('2')), mn('0'))), inPaper('', [power('J', mn('2'))]),
  ], [true, true, false, false], 'a power against itself or a number, and a space');
  const second = (words, ...more) => {
    const kids = [[mi('L')], ...more].map((f) => { const tree = clarify(interpret(row(...f))); return { role: 'Formula', kids: [], tree, alt: speech(tree), mathml: mathml(tree, false), display: false }; });
    readPaper([{ role: 'P', kids: [{ pieces: [{ kind: 'G', text: words }] }, kids[0], { pieces: [{ kind: 'G', text: ' and ' }] }, ...kids.slice(1)] }]);
    return !/superscript/.test(kids[1].alt);
  };
  assert.deepEqual([second('with a constant ', [power('L', mn('2')), mi('T')]), second('with a graph ', [power('L', mn('2')), mi('T')]), second('with a constant ', [power('L', mn('2')), ...signsOf('(Ω)')])], [true, false, false], 'the square of a constant, and a space');
  assert.deepEqual([inPaper('a Kähler form ', [power('ω', mi('n'))]), inPaper('a form ', [power('ω', mi('n'))]), inPaper('a Kähler form ', [power('Ω', mi('k'))])], [true, false, false], 'a volume, and the forms of degree k');
  const theta = () => ({ type: 'msub', base: mi('θ'), script: mn('1') });
  assert.deepEqual([
    inPaper('', [at(mi('x'), mi('s'), theta())], [power('y', theta(), mo('−'), mn('1'), mo('−'), mi('r'))]), inPaper('', [at(mi('x'), mi('s'), theta())]), inPaper('', [sup(mi('L'), theta())], [power('y', theta(), mo('−'), mn('1'), mo('−'), mi('r'))]),
    inPaper('', [at(mi('m'), mn('0'), row(mi('r'), mo('+'), mn('1'), mo('−'), mi('θ')))]),
  ], [true, false, false, true], 'an exponent with its index');
  assert.deepEqual([inPaper('', [mi('d'), power('d', mi('c')), mi('u')], [mi('c'), mo('>'), mn('0')], [power('d', mo('−'), mi('a'))], [power('d', mn('1'), mo('−'), mi('a'))]), inPaper('', [mi('R'), mo('('), mi('T'), sup(mo(')'), mi('W'))])], [false, false], 'dd^c, and what a group leaves as it is');
  const nth = () => [power('Q', mi('n', { raises: 'number' }))];
  const goes = (c, n) => [sup(mi(c), mi(n)), mo('→'), mi(c)];
  assert.deepEqual([inPaper('', nth(), isOne('Q'), isOne('n')), inPaper('', nth(), isOne('Q'), isOne('n'), goes('Q', 'n')), inPaper('', [sup(mi('ℝ'), mi('n'))], [mi('f'), mo(':'), ...goes('ℝ', 'n')])], [true, false, true], 'a power, one of a sequence and a map');
  const next = (letter) => [[power(letter, mi('k'), mo('+'), mn('1'))], [power(letter, over(mn('1'), mn('2')))], [power(letter, mo('−'), mi('a'))], isOne(letter)];
  assert.deepEqual([
    inPaper('', [power('η', mi('k'))], ...next('η')), inPaper('', [power('n', mi('k'))], ...next('n')),
    inPaper('', [power('z', mi('p'))], isOne('z'), size, [{ type: 'msub', base: z, script: mi('p') }]), inPaper('Take a prime ', [power('p', mi('μ'))]),
  ], [false, true, false, false], 'the size of a step, a power, a part and a momentum');
  assert.deepEqual([inPaper('Take a prime ', [mi('q'), mo('≠'), mn('2')], [mi('q')]), inPaper('Take a prime ', [power('q', m)]), inPaper('Take a number ', [power('q', m)])], [true, true, false], 'the power of a prime');
  // what the form of a formula shows by itself
  const log = mi('log', { upright: true, operator: true });
  const angles = (...kids) => [mo('⟨'), ...kids, mo('⟩')];
  assert.deepEqual([
    inPaper('', [over(power('ℳ', mn('2')), mn('3'))]), inPaper('', [over(at(mi('𝖬'), mn('1'), mn('2')), power('ρ', mn('2')))]), inPaper('', [power('Λ', ...signsOf('2/9')), mo('→'), mn('0')]), inPaper('', [power('k', mn('3'), log, mi('h'))]),
    inPaper('', [power('𝒟', mn('2')), mi('u')]), inPaper('', [...signsOf('g(Y)='), power('Y', mi('d')), mo('−'), mi('c')]), inPaper('', angles(power('Y', mi('m')))), inPaper('', [...signsOf('O('), power('Y', mi('m')), mo(')')]),
  ], Array(8).fill(true), 'fractions, a logarithm above, a derivative, a polynomial, a moment and an order');
  assert.deepEqual([
    inPaper('', [over(power('ℳ', mn('2')), mn('3'))], [power('ℳ', mn('1'))]), inPaper('', [power('H', ...signsOf('1/2'))]), inPaper('', [power('τ', log, mi('r'))]),
    inPaper('', [power('Y', mn('2')), mo('/'), mi('G')]), inPaper('', angles(power('Y', mi('m')), mo(','), mi('Z'))),
  ], Array(5).fill(false), 'one of two, spaces, a name and a quotient');
  const half = over(mn('1'), row(mn('3'), mi('q')));
  assert.deepEqual([
    inPaper('', [mi('K'), at(mi('𝑵'), mi('min'), half)]), inPaper('', [power('Y', mo('−'), mi('r'))], [mi('Y'), mo('∈'), mi('G')], [mi('I'), mo('−'), power('Y', mi('m'))]), inPaper('', [power('Y', mi('r'))], [mi('I'), mo('−'), power('Y', mi('m'))]), inPaper('', [power('Y', mi('r'))], signsOf('I−Y')),
    inPaper('', [power('Y', mo('('), mi('r'), mo(')'))], [mi('I'), mo('−'), power('Y', mi('m'))]),
  ], [true, true, true, false, false], 'a part of one above, and what is taken from the unit');
  const low = (base, below, ...high) => at(mi(base), below, high.length > 1 ? row(...high) : high[0]);
  const after = (...high) => sup(mo(')'), high.length > 1 ? row(...high) : high[0]);
  const over1 = signsOf('h/(h+1)');
  assert.deepEqual([
    inPaper('', [low('R', mi('T'), ...over1)]), inPaper('', [low('R', mi('T'), over(mi('h'), row(...signsOf('h+1'))))]), inPaper('', [low('GAP', mi('T'), ...over1)]), inPaper('', [low('W', mi('T'), ...over1)]),
    inPaper('', [low('P', m, ...signsOf('1/2')), ...signsOf('(z)')]), inPaper('', [low('P', mi('ζ'), ...signsOf('1/2')), ...signsOf('(z,k)')]), inPaper('', [low('L', m, ...signsOf('h/2'))]),
  ], [true, true, true, false, false, true, false], 'a letter over itself and more, a polynomial by its degree, the root of a spectrum and a space');
  assert.deepEqual([
    inPaper('', [mo('⟨'), power('Y', mn('2'), m), mo('⟩')]), inPaper('', [mo('⟨'), power('Y', mn('2'), m), mo(','), z, mo('⟩')]),
    inPaper('', [mo('⟨'), z, sup(mo('⟩'), mi('b'))], [mo('⟨'), z, sup(mo('⟩'), row(mo('−'), mn('3')))]), inPaper('', [mo('⟨'), z, sup(mo('⟩'), mi('b'))]),
    inPaper('', [mo('('), z, power('z', mo('∗')), after({ type: 'msub', base: mi('h'), script: mn('1') })]), inPaper('', [mo('('), z, power('y', mo('∗')), after({ type: 'msub', base: mi('h'), script: mn('1') })]),
    inPaper('', [low('z', mi('l'), m, mo('+'), a, mo('−'), mn('1'))]), inPaper('', [low('z', mi('l'), m, mo('+'), a, mo('−'), mn('1'))], [low('z', mi('l'), m)]), inPaper('', [low('z', row(m, mo('+'), mn('1')), m, mo('+'), a, mo('+'), mn('1'))]),
    inPaper('', [mo('('), mi('g'), mo('∘'), mi('h'), after(mn('2')), ...signsOf('=0')]), inPaper('', [mo('('), mi('g'), mo('∘'), mi('h'), after(mn('2')), ...signsOf('=G')]),
  ], [true, false, true, false, true, false, true, false, false, true, true], 'moments, weights and what brackets hold');
  assert.deepEqual([inPaper('', [low('b', mi('i'), ...signsOf('n+m−1'))]), inPaper('', [low('b', mi('i'), ...signsOf('t+τ−1'))]), inPaper('', [low('ℙ', mi('i'), ...signsOf('n+m−1'))])], [true, false, false], 'a time and a map above an index');
  assert.deepEqual([
    inPaper('', [mo('⟨'), power('Y', mi('b')), mo('⟩')]), inPaper('', [mo('⟨'), low('Y', mi('l'), mi('b')), mo('⟩')]), inPaper('', [{ type: 'munder', base: mo('∑'), script: mi('b') }, mo('⟨'), power('Y', mi('b')), mo('⟩')]),
    inPaper('', [low('C', m, ...signsOf('3/2')), ...signsOf('(2z−1)')]),
  ], [true, false, false, false], 'a moment, one of several and one that is summed over');
  const lastOf = (...formula) => { const kids = [formula, [z, mo('>'), mn('1')], [power('z', mo('−'), a)], [power('z', mn('1'), mo('−'), a)]].map((f) => { const tree = clarify(interpret(row(...f))); return { role: 'Formula', kids: [], tree, alt: speech(tree), mathml: mathml(tree, false), display: false }; }); readPaper([{ role: 'P', kids }]); return kids[0].alt.match(/z (superscript|to the) m$/)?.[1]; };
  assert.deepEqual([lastOf(power('w', mi('b')), power('z', m)), lastOf(power('f', ...signsOf('abm')), power('w', mi('b')), power('z', m))], ['to the', 'superscript'], 'a power, and one of three places');
  const places = (...bound) => [{ type: 'munder', base: mo('∑'), script: row(...bound) }, { type: 'msub', base: mi('b'), script: row(mi('i'), mi('j')) }, power('z', mi('i')), power('y', mi('j'))];
  assert.deepEqual([
    inPaper('', places(...signsOf('i+j≤n'))), inPaper('', places(...signsOf('i,j'))),
    inPaper('', [power('Z', mi('d')), mo('−'), mn('1')], signsOf('k[Z]')), inPaper('', [power('Z', mi('d')), mo('−'), mn('1')], signsOf('E[Z]')),
    inPaper('', [low('C', mi('F'), mn('2'))], [low('C', mi('A'), mn('2'))]), inPaper('', [low('C', mi('F'), mn('2'))], [low('C', mi('B'), mn('2'))]),
    inPaper('', [mo('('), power('𝐊', mn('2')), z, ...signsOf(')(t)')]), inPaper('', [power('𝐊', mn('2')), z, ...signsOf('(t)')]),
    inPaper('', [low('𝖭', mn('3'), mn('2'))], [over(power('z', mn('2')), row(z, mo('+'), low('𝖭', mn('3'), mn('2'))))]), inPaper('', [low('𝖭', mn('3'), mn('2'))], [over(power('z', mn('2')), row(z, mo('+'), low('𝖭', mn('4'), mn('2'))))]),
  ], [true, false, true, false, true, false, true, false, true, false], 'polynomials, factors, what is applied twice and one that is shown elsewhere');
  const said = (...formulas) => { const kids = formulas.map((f) => { const tree = clarify(interpret(row(...f))); return { role: 'Formula', kids: [], tree, alt: speech(tree), mathml: mathml(tree, false), display: false }; }); readPaper([{ role: 'P', kids }]); return kids.map((k) => k.alt.replaceAll('open paren', '(').replaceAll('close paren', ')')); };
  const isPower = (...formulas) => !/superscript/.test(said(...formulas)[0]);
  const behind = (sign, ...high) => sup(mo(sign), high.length > 1 ? row(...high) : high[0]);
  // what is numbered: vectors, degrees, the parts of a map, a sequence
  assert.deepEqual([
    isPower([power('δ', mi('k'))], [power('δ', mi('k')), mo('≔'), ...signsOf('(a,b)')]), isPower([power('δ', mn('2')), mo(','), mo('…'), mo(','), power('δ', mi('ℓ'))], [power('δ', mi('k')), mo('≔'), ...signsOf('(a,b)')]),
    isPower([...signsOf('V[k'), behind(']', mi('n'))]), isPower([mi('Hom'), ...signsOf('(V,W'), behind(')', mi('k'))]), isPower([mi('Der'), ...signsOf('(V'), behind(')', mo('−'), mn('1'))]),
    isPower([mo('('), mi('ι'), mi('σ'), behind(')', mi('k')), mo(':')]),
    isPower([power('b', mi('n')), ...signsOf('(z)')], [mo('('), power('b', mi('n')), ...signsOf('(z)'), { type: 'msub', base: mo(')'), script: row(...signsOf('n∈ℕ')) }], signsOf('b>1'), signsOf('n=2')),
    isPower([sup({ ...mi('𝔥'), face: 'frak' }, row(mo('−'), mn('1')))], [{ ...mi('𝔥'), face: 'frak' }, mo('⋉'), mi('V')]), isPower([sup({ ...mi('𝔥'), face: 'frak' }, row(mo('−'), mn('1')))], [{ ...mi('𝔥'), face: 'frak' }, mo('⊕'), mi('V')]),
  ], [false, false, false, false, false, false, false, false, true], 'numbered, and an ideal');
  const sizeOf = [mo('|'), z, behind('|', mi('p'))];
  assert.deepEqual([
    isPower([power('M', mn('2')), ...signsOf('−[M]')]), isPower([power('M', mn('2')), ...signsOf('−[N]')]), isPower([power('ε', ...signsOf('#{v∈D}'))]), isPower([low('ad', mi('x'), mi('k'))], signsOf('k=2')),
    isPower([low('𝐰', mi('l'), ...signsOf('−1/2'))], [low('𝐰', mi('l'), ...signsOf('1/2'))]), isPower([low('H', mi('l'), ...signsOf('−1/2'))], [low('H', mi('l'), ...signsOf('1/2'))]),
    isPower([low('b', mi('x'), mi('p'))], sizeOf), isPower([low('b', mi('x'), mi('p'))], sizeOf, [{ type: 'msub', base: mi('c'), script: mi('p') }]), isPower([mo('('), mo('∑'), mi('G'), behind(')', mi('p'))], sizeOf),
    isPower([low('Q', mi('l'), mn('2')), ...signsOf('=0')]), isPower([low('H', mi('l'), mn('2')), ...signsOf('=0')]),
    isPower([power('Λ', m), power('z', m)], [z, mo('>'), mn('1')], [power('z', mo('−'), a)], [power('z', mn('1'), mo('−'), a)]), isPower([power('Λ', m), power('y', m)]),
  ], [true, false, true, true, true, false, true, false, true, true, false, true, false], 'shown by what stands beside');
  const orderIn = (...low) => !/superscript/.test(said([{ type: 'msub', base: mi('Λ'), script: row(...low) }], [power('ω', mn('2')), mo('+'), mn('1')])[0]);
  assert.deepEqual([orderIn(mi('r'), mo(','), power('ω', mn('2'))), orderIn(mi('r'), mo(','), power('n', mn('2'))), isPower([mo('⟨'), low('B', mi('γ'), mi('k')), mo('⟩')]), isPower([mo('⟨'), low('n', mi('i'), mi('k')), mo('⟩')])], [false, true, true, false], 'the order in a letter, and what one element makes');
  const tilde = (text, base) => { const tree = clarify(interpret(row({ type: 'mover', base: mi(base), script: { type: 'mo', text: '~', accent: true }, accent: true }, mo('∼'), mi('ℙ')))); const x = { role: 'Formula', kids: [], tree, alt: speech(tree), mathml: mathml(tree, false), display: false }; readPaper([{ role: 'P', kids: [{ pieces: [{ kind: 'G', text }] }, x] }]); return x.alt.match(/tilde (.*) black/)?.[1]; };
  assert.deepEqual([tilde('By the theorem of Girsanov, under a new measure', 'ℙ'), tilde('A random mill', 'ℙ'), tilde('A random mill', 'X')], ['is equivalent to', 'tilde sign', 'is distributed as'], 'two measures, and a law');
  // \operatorname{C}^2(Ω), + and − as names beside places, and what stands under an ∫
  assert.deepEqual(['C', 'L', 'H'].map((c) => isPower([sup({ type: 'mi', text: c, upright: true, operator: true }, mn('2')), ...signsOf('(Ω)')])), [false, false, false], 'spaces typed as operators');
  const minus = (...formulas) => said(...formulas.map(signsOf))[0].match(/minus|dash/)?.[0];
  assert.deepEqual([minus('χ(−)', 'χ(+)'), minus('{1,−}', '{+,−}'), minus('χ(−)', '(ℤ,+)'), minus('G(−)', '{+,−}', 'F(−,X)'), minus('χ(−)', 'χ(+)', 'F(−,X)')], ['minus', 'minus', 'dash', 'dash', 'minus'], 'names and places');
  const met = (text, ...formulas) => { const kids = formulas.map((f) => { const tree = clarify(interpret(row(...signsOf(f)))); return { role: 'Formula', kids: [], tree, alt: speech(tree), mathml: mathml(tree, false), display: false }; }); readPaper([{ role: 'P', kids: [{ pieces: [{ kind: 'G', text }] }, ...kids] }]); return kids[0].alt.match(/wedge|and/)?.[0]; };
  assert.deepEqual([met('A mill', 'a≤∫α∧β≤b'), met('Two differential forms', 'a≤α∧β≤b', 'dα=0', 'dβ=0'), met('A mill', 'x≤y∧y≤x'), met('A conjunction', 'a≤∫α∧β≤b')], ['wedge', 'wedge', 'and', 'wedge'], 'a relation on both sides makes an and of it, the integral of a form does not');
  // what the words beside it say of ⊕, one word for all ∥, and where an exponent ends
  const told = (text, ...formulas) => { const kids = formulas.map((f) => { const tree = clarify(interpret(row(...f))); return { role: 'Formula', kids: [], tree, alt: speech(tree), mathml: mathml(tree, false), display: false }; }); readPaper([{ role: 'P', kids: [{ pieces: [{ kind: 'G', text }] }, ...kids] }]); return kids.map((k) => k.alt); };
  const large = (c, script) => ({ type: 'munder', base: mo(c), script });
  assert.deepEqual(['The tropical semiring', 'A max-plus sum', 'The ⊕-convolution', 'A graph convolution on a vector space', 'A vector space'].map((text) => told(text, [large('⨁', mi('i')), ...signsOf('A⊕B')])[0]), [...Array(3).fill('the circled plus over i of capital A circled plus capital B'), ...Array(2).fill('the direct sum over i of capital A direct sum capital B')], 'another sum');
  assert.deepEqual([told('A mill', signsOf('G→G'))[0], told('The sequence converges for g:', signsOf('G→G'))[0], told('It converges', signsOf('u→v'))[0]], ['capital G to capital G', 'capital G to capital G', 'u goes to v'], 'a map behind a colon');
  assert.deepEqual([told('If the clause', signsOf('p∨q'))[0], told('The meet, a condition,', signsOf('p∧q'))[0], told('A mill', signsOf('f(x=a∧b)=c'))[0], told('A mill', signsOf('x>0∧y>0'))[0]].map((x) => x.match(/wedge|vee|and|or/)[0]), ['or', 'wedge', 'wedge', 'and'], 'statements');
  assert.deepEqual(['A binary operation on a mask of 256 bits', 'The XOR of two bits', 'The bits are added modulo 2 by'].map((text) => told(text, signsOf('a⊕b'))[0]), ['a circled plus b', 'a exclusive or b', 'a exclusive or b'], 'among bits');
  const beside = (c) => ({ ...mo(c), role: 'rel' });
  const lines = [[mi('l'), beside('∥'), mi('m')], [...signsOf('D(p'), beside('∥'), mi('q'), mo(')')]];
  assert.deepEqual([told('Two mills', ...lines), told('Two parallel lines', ...lines), told('Two mills', lines[0])].map((all) => all[0]), ['l double vertical bar m', 'l is parallel to m', 'l parallel sign m'], 'one word for the bars');
  assert.deepEqual([said([mo('('), mn('4'), m, behind(')', mi('n')), power('n', mo('−'), mn('3'))], signsOf('n>2'))[0], said([power('z', mi('r')), mi('x')])[0], said([power('z', mi('n')), mn('2')])[0], said([low('z', mi('i'), mi('j')), low('k', mi('j'), mi('i'))])[0]], ['( 4 m ) to the power n end power n to the minus 3', 'z superscript r end superscript x', 'z superscript n end superscript 2', 'z sub i superscript j end superscript k sub j superscript i'], 'where it ends');
  // {g ∈ G : p | g_i, p | g_j}, 𝕂[z]_{i ∈ I}^{1 ≤ r ≤ m}, a pair in a column, the place of ι_−, ∞-mill, 1 ∨ (pq)
  assert.match(said([...signsOf('N(E/F)=V/∼')])[0], /E slash capital F .* modulo equivalence/, 'a field over a field, and a quotient');
  const divides = { ...mo('|'), role: 'rel' };
  assert.match(said([...signsOf('{g∈G:p'), divides, mi('b'), mo(','), mi('p'), divides, mi('c'), mo('}')])[0], /such that p vertical bar b comma p vertical bar c/);
  assert.match(said([...signsOf('k[z'), { type: 'msubsup', base: mo(']'), low: row(...signsOf('i∈I')), high: row(...signsOf('1≤r≤m')) }])[0], /, for i in capital I and 1 is less than or equal to r is less than or equal to m end range$/);
  assert.match(said(signsOf('{x∈V:‖x‖<1}'))[0], /capital V such that double vertical bar x/);
  const pair = (top, bottom) => ({ type: 'mrow', fenced: true, kids: [{ type: 'mo', text: '(', fence: true }, { type: 'mfrac', top, bottom, bar: false }, { type: 'mo', text: ')', fence: true }] });
  assert.deepEqual([said([mi('ρ'), pair(z, a)], [pair(row(...signsOf('[z,y]')), a)]), said([mi('ρ'), pair(z, a)], [pair(z, a), mo('∈'), mi('V')]), said([mi('ρ'), pair(z, a)], [pair(z, a), mo('∈'), mi('ℕ')]), said([mi('ρ'), pair(z, a)])].map(([x]) => (/choose/.test(x) ? 'choose' : x.match(/table of 2 rows/)?.[0])), ['table of 2 rows', 'table of 2 rows', 'choose', 'choose'], 'a pair in a column');
  const placed = [mo('['), mo('−'), mo(','), mo('−'), mo(']')];
  const under = (c) => ({ type: 'msub', base: mi('ι'), script: c });
  assert.deepEqual([said([under(mo('−')), mi('σ')], placed, [under(z), mi('σ')]), said([under(mo('−')), mi('σ')], placed, [under(z), mi('σ')], [under(mo('+'))]), said([under(mo('−')), mi('σ')], [under(z), mi('σ')])].map(([x]) => /dash/.test(x)), [true, false, false], 'a place below');
  const upright = (text) => ({ type: 'mi', text, upright: true });
  assert.deepEqual([said([{ type: 'msub', base: upright('Hom'), script: row(mi('∞'), mo('−'), upright('mill')) }])[0], said([mi('n'), mo('∨'), z, mo('+'), z], [mn('1'), mo('∨'), ...signsOf('(pq)≤p')])[1]].map((x) => /dash|vee/.exec(x)?.[0]), ['dash', 'vee'], 'a hyphen in a name, and the greater of two');
  const shown = [[z, mo('>'), mn('1')], [power('z', mo('−'), a)], [power('z', mn('1'), mo('−'), a)]];
  assert.deepEqual([inPaper('', [power('z', m)], ...shown), inPaper('', [power('z', m)], ...shown.slice(0, 2)), inPaper('', [power('z', m)], ...shown, [power('z', mo('('), m, mo(')'))])], [true, false, false], 'a number with exponents, and one that is also numbered');
  // labels: what a hat makes an operator, a field, places, a mode beside the first, a layer, a space called by itself, a degree
  const hat = (base) => ({ type: 'mover', base, script: { type: 'mo', text: '^', accent: true }, accent: true });
  const isLabel = (...formulas) => !isPower(...formulas);
  assert.deepEqual([
    isLabel([low('b', mi('i'), hat(mi('𝒬')))]), isLabel([low('b', mi('i'), { type: 'msup', base: hat(mi('q')), script: mn('2') })], [low('b', mi('i'), hat(mi('q')))]),
    isLabel([low('λ', mi('c'), power('ϕ', mn('2')))]), isLabel([low('λ', mi('c'), power('n', mn('2')))]),
    isLabel([power('ϵ', ...signsOf('ABC'))]), isLabel([power('ϵ', mn('2'))]),
    isLabel([low('b', mn('1'), mo('−'), mn('1'))], [low('b', mn('1'), mn('1'))]), isLabel([low('b', mn('1'), mo('−'), mn('1'))], [low('b', mn('2'), mn('1'))]),
    isLabel([low('σ', row(...signsOf('xy')), mn('2'), mi('D'))]), isLabel([power('L', over(mn('18'), mn('7')))]),
    isLabel([mi('gr'), ...signsOf('(A'), behind(')', mi('i'))]),
  ], [true, true, true, false, true, false, true, false, true, true, true], 'labels above');
  const ordinal = (...held) => said([mo('('), ...held, behind(')', mi('t'), mi('h'))])[0];
  assert.deepEqual([ordinal(mn('2'), mo('+'), mi('δ')), ordinal(mi('z'), mo('+'), mi('δ'))].map((s) => / th$/.test(s)), [true, false], 'the (2+δ)-th moment');
  // signs: how something behaves at a limit, a thing and its multiple, a maximum by name, an entry, a range, places of an index, amounts
  const limit = { type: 'mover', base: { ...mo('∼'), role: 'rel' }, script: row(...signsOf('z→0')) };
  const maximum = (high) => ({ type: high ? 'msubsup' : 'msub', base: { type: 'mi', text: 'max', upright: true }, ...(high ? { low: mi('t'), high } : { script: mi('t') }) });
  const entry = (of, below, above) => [mo('['), ...of, { type: 'msubsup', base: mo(']'), low: below, high: mn(above) }];
  const root = (c) => ({ type: 'msqrt', base: mi(c) });
  const words = (...f) => told('A mill', f)[0];
  assert.match(words(mi('u'), limit, power('z', mn('3'))), /^u tilde sign with z goes to 0 above, z/);
  assert.match(words(...signsOf('P∼λP')), /tilde sign/);
  assert.match(words({ type: 'mfrac', top: mn('1'), bottom: maximum(mn('3')), bar: true }), /max sub t cubed/);
  assert.match(words(maximum(), mo('≡'), mi('b')), /^max sub t is/);
  assert.match(words(maximum(), mi('b')), /^the max over t of b/);
  assert.deepEqual([words(mo('∫'), mi('v'), mo('='), mi('b'), ...entry([mi('σ')], mi('k'), '2')), words(mo('∫'), mi('v'), mo('='), ...entry([...signsOf('z+b')], mn('0'), '1'))].map((s) => /evaluated/.test(s)), [false, true], 'an entry and an integral that is solved');
  assert.deepEqual([words(...signsOf('f∈[5−9]')), words(...signsOf('f∈[9−5]'))].map((s) => /5 to 9|9 to 5/.test(s)), [true, false], 'a range');
  assert.match(words({ type: 'msub', base: mi('P'), script: row({ type: 'mtext', text: 'in, ' }, mi('r'), mo('/'), mi('m')) }), /r slash m/);
  assert.match(words({ type: 'msub', base: mi('P'), script: row({ type: 'mtext', text: 'in, ' }, mo('∘'), { type: 'mtext', text: ', out' }) }), /in, circle, out/);
  assert.deepEqual([words(root('z'), mo('⇔'), root('b')), words(...signsOf('z=1⇔b=2'))].map((s) => /double arrow/.test(s)), [true, false], 'two amounts');
  assert.match(words(mo('⊓'), mo('⊔')), /^square$/);
  const force = () => [mo('('), { ...mi('𝐯'), face: 'bf' }, mo('+'), { ...mi('𝐮'), face: 'bf' }, mo(')'), mo('×'), { ...mi('𝐁'), face: 'bf' }];
  assert.deepEqual([told('The torque on two vectors', force())[0], told('Two mills', force())[0]].map((s) => /cross/.test(s)), [true, false], 'a product of vectors');
  // a maximum the paper gives a value, before a bracket too, and vectors made of factors
  assert.deepEqual([told('A mill', [maximum(), mo('≡'), mi('b')], [maximum(mn('3')), ...signsOf('(b)')])[1], told('A mill', [maximum(mn('3')), ...signsOf('(b)')])[0]].map((s) => /^max sub t cubed/.test(s)), [true, false], 'a maximum by name');
  const bold = (c) => ({ ...mi(c), face: 'bf' });
  assert.deepEqual([[over(bold('𝐯'), mi('b')), mo('×'), bold('𝐁')], [mo('∇'), mi('Ψ'), mo('×'), bold('𝐁')], [mi('n'), mo('×'), bold('𝐁')]].map((f) => /cross/.test(told('The torque on two vectors', f)[0])), [true, true, false], 'vectors made of factors');
  // 2 ↦ 31^k: a word of letters that are digits
  const words31 = () => [[mn('1'), mo('↦'), mn('3')], [mn('3'), mo('↦'), { type: 'msup', base: mn('31'), script: mi('k') }], [{ type: 'msup', base: mn('32'), script: mi('k') }]];
  assert.deepEqual([told('A substitution on an alphabet', ...words31()), told('A mill', ...words31())].map((all) => all.slice(1)), [['3 maps to 3 1 superscript k', '32 to the k'], ['3 maps to 31 to the k', '32 to the k']], 'words of digits');
  // L^{1/2} by itself is a space beside the word norm, a length has its root; 1 ⇔ 2 are statements
  const near = (before, behind, ...f) => { const make = (l) => { const tree = clarify(interpret(row(...l))); return { role: 'Formula', kids: [], tree, alt: speech(tree), mathml: mathml(tree, false), display: false }; }; const x = make(f); readPaper([{ role: 'P', kids: [{ pieces: [{ kind: 'G', text: before }] }, x, { pieces: [{ kind: 'G', text: behind }] }, make(signsOf('L>1')), make([over(mn('1'), row(power('L', over(mn('1'), mn('2')))))])] }]); return x.alt; };
  const halfOf = () => power('L', over(mn('1'), mn('2')));
  assert.deepEqual([near('It has the ', ' norm of the flow.', halfOf()), near('The lattice grows by ', ' in length.', halfOf()), near('It has the ', ' norm.', over(mn('1'), row(halfOf())))].map((s) => /superscript/.test(s)), [true, false, false], 'a space and a length');
  assert.deepEqual([[mn('1'), mo('⇔'), mn('2')], [root('z'), mo('⇔'), mn('2')]].map((f) => /if and only if/.test(told('A mill', f)[0])), [true, false], 'the numbers of two statements');
  // \hat z × 𝐪, |\hat p × \hat n|, 𝐧 × (𝐮|_Γ × 𝐧) and ∇_y × ∇_x × φ, but no sizes n × \hat S
  const crossesIn = (f) => (told('The torque on two vectors', f)[0].match(/cross/g) || []).length;
  const vec = (c) => hat(mi(c));
  assert.deepEqual([[vec('z'), mo('×'), bold('𝐪')], [mo('|'), vec('p'), mo('×'), vec('n'), mo('|')], [bold('𝐧'), mo('×'), mo('('), bold('𝐮'), { type: 'msub', base: mo('|'), script: mi('Γ') }, mo('×'), bold('𝐧'), mo(')')],
    [{ type: 'msub', base: mo('∇'), script: mi('y') }, mo('×'), { type: 'msub', base: mo('∇'), script: mi('x') }, mo('×'), mi('ϕ')], [mi('n'), mo('×'), vec('S')], [vec('X'), mo('×'), vec('Y')]].map(crossesIn), [1, 1, 2, 2, 0, 0], 'vectors with a hat, and two products in a line');
}
{
  // what MathCAT would guess: the absolute value of a word, and h of a product
  const mathmlOf = (n, ...parts) => {
    const kids = parts.map((part) => { if (typeof part === 'string') return { pieces: [{ kind: 'G', text: part }] }; const tree = clarify(interpret(row(...part))); return { role: 'Formula', kids: [], tree, alt: speech(tree), mathml: mathml(tree, false), display: false }; });
    readPaper([{ role: 'P', kids }]);
    return kids[n].mathml;
  };
  const size = () => [mo('|'), mi('w'), mo('|')];
  const isSize = (...parts) => /_vertical-bar/.test(mathmlOf(1, ...parts));
  assert.deepEqual([isSize('a number ', size()), isSize('a word over the alphabet, ', size()), isSize('the order of it is ', size()), isSize('a word of length ', size()), isSize('a multi-index ', size())], [false, true, false, true, false], 'the size of a word');
  assert.deepEqual([isSize('the order ', size()), isSize('a strip of a height of order ', size())], [true, false], 'the order of an element, and of the order of a number');
  const squared = mathmlOf(0, [mo('|'), mo('⟨'), mi('a'), mo('|'), mi('b'), mo('+'), mi('d'), mo('|'), mi('c'), mo('⟩'), sup(mo('|'), mn('2'))]);
  assert.match(squared, /end-absolute-value/, 'the bars around a matrix element');
  const below = (low) => [mi('f'), { type: 'msub', base: mo('|'), script: low }];
  assert.deepEqual([below(mi('A')), below(row(mi('x'), mo('='), mn('0'))), [mi('a'), mo('•'), mi('b')]].map((x) => /_vertical-bar|_bullet/.test(mathmlOf(0, x))), [true, false, true], 'f on A, the value at 0, and a bullet');
  const { asConnection } = require(`${access}mathml.js`);
  const nabla = mi('∇');
  assert.deepEqual([[nabla, mi('s')], [sup(nabla, mi('h')), mi('s')], [nabla, mo('·'), mi('v')]].map((x) => { const xml = asConnection(mathmlOf(0, x)); return [/<mrow intent="_nabla">/.test(xml), /_dot/.test(xml)]; }), [[true, false], [false, false], [true, true]], 'a connection by itself, with a name above, and before a dot');
  const xmlOf = (...parts) => mathmlOf(0, parts);
  const [name, set] = [mi('CY'), (letter, n) => sup(mi(letter), mn(n))];
  assert.deepEqual([xmlOf(mi('t'), mi('R'), mo('+'), mi('r')), xmlOf(mi('x'), mi('y'), { type: 'msub', base: name, script: mi('d') })].map((x) => x.split('<mo>\u2062</mo>').length - 1), [1, 1], 'two letters that are no name, and letters before a name');
  assert.deepEqual([/_squared/.test(xmlOf(set('ℝ', '2'))), /_cubed/.test(xmlOf(set('ℤ', '3'))), /_to-the/.test(xmlOf(set('ℂ', '4')))], [true, true, true], 'the powers of a set of numbers');
  assert.deepEqual([[mi('Re'), mo('−'), mn('1')], [mi('Ra'), mo('−'), { type: 'msub', base: mi('Ra'), script: mi('c') }], [mi('Ca'), mo('−'), mi('Cl')]].map((x) => /_minus/.test(xmlOf(...x))), [true, true, false], 'numbers of a flow, and a bond');
  assert.match(xmlOf(mo('}'), mo(')'), mo('/'), mi('K')), /<mo>}<\/mo><mo>\u2063<\/mo><mo>\)<\/mo>/, 'the end of a set and of what is around it');
  assert.match(xmlOf({ type: 'mover', accent: true, base: at(mi('g'), mi('x')), script: mo('~') }, mo('('), mi('b'), mo(')')), /_end-quantity,_tilde/, 'a tilde over a letter with its index');
  assert.equal(xmlOf(mn('0'), mo('→'), mi('K'), mo('→'), mi('N'), mo('→'), mn('0')).split('_to').length - 1, 3, 'an exact sequence, and no reaction');
  assert.match(xmlOf(mo('|'), mi('FI'), mo('|')), /_vertical-bar/, 'no determinant of a name');
  const held = [mo('('), mi('x')];
  assert.deepEqual([xmlOf(mi('f'), ...held, sup(mo(')'), mn('2'))), xmlOf(mi('tr', { operator: true, upright: true }), ...held, sup(mo(')'), mn('2'))), xmlOf(mi('f'), ...held, mo(')'))].map((x) => x.includes('<mo>\u2063</mo><msup>')), [true, true, false], 'the square of a value, and a value');
  const image = [mo('('), mi('T'), mi('f'), mo(')'), mo('('), mi('x')];
  assert.deepEqual([[...image, sup(mo(')'), mn('2'))], [mo('('), mo('|'), mi('w'), sup(mo('|'), mn('2')), mo(')'), mo('('), mi('x'), mo(')')]].map((x) => /\)<\/mo><\/mrow><mo>\u2063<\/mo>/.test(xmlOf(...x))), [true, true], 'where a function in brackets is taken');
  assert.match(xmlOf(mo('‖'), mi('y'), sup(mo('‖'), mo('′'))), /_end-norm\)[^]*_prime|_prime[^]*_end-norm/, 'a prime behind a norm');
  assert.match(xmlOf(mn('1'), mo('='), mo('|'), mo('|'), mi('A'), sup(mo('|'), mi('c')), mo('−'), mi('g'), mo('|')), /A<\/mi><mo>\|<\/mo><\/mrow><mi arg="h">c/, 'bars within bars');
  const uneven = mathml({ type: 'mtable', rows: [[mi('a')], [mi('b'), mi('c')]] }, false);
  assert.equal(uneven.split('<mtd>').length - 1, 4, 'a matrix with a short first row');
  assert.deepEqual([',', ';', '.'].map((stop) => xmlOf(mi('x'), mo('='), mn('1'), mo(stop)).includes(`<mo intent="_">${stop}</mo>`)), [true, true, true], 'what ends the sentence is heard by nobody');
  const written = (text) => ({ type: 'mtext', text });
  assert.deepEqual([xmlOf(at(row(), written('90'), written('227')), written('Th')), xmlOf(sup(written('e'), written('–')))].map((x) => /_superscript|<mo>−<\/mo>/.test(x)), [true, true], 'the number of a nuclide and a charge typed in text');
  const side = (role) => mo('|', { role, fence: true });
  const outer = xmlOf(mi('a'), mo('≤'), side('open'), mo('|'), mi('b'), sup(mo('|'), mi('c')), mo('−'), mi('g'), side('close'), mo('+'), mi('h'));
  assert.ok(!outer.includes('_vertical-bar') && /_the-absolute-value-of[^]*<mi>g<\/mi><\/mrow><mo>\|/.test(outer), 'large bars around a value with a power');
  const call = (...held) => [mi('h'), mo('('), ...held, mo(')')];
  const beside = (first, second) => /\)<\/mo><\/mrow><mo>\u2063<\/mo>/.test(mathmlOf(0, [mo('('), ...first, mo(')'), ...second]));
  const sub = (x, n) => ({ type: 'msub', base: mi(x), script: mn(n) });
  assert.deepEqual([beside([sub('f', '1'), mo('+'), sub('f', '2')], [mo('('), sub('x', '0'), mo(')')]), beside([mi('u'), mo('·'), mo('∇')], [mi('u')]), beside([mi('n'), mo('+'), mn('1')], [mo('('), mi('n'), mo('+'), mn('2'), mo(')')]), beside([mi('f'), mo('+'), mi('g')], [mo('('), mi('x'), mo(')')])], [true, true, false, false], 'a sum of functions and an operator are called, two sums of numbers multiplied');
  const isParted = (...more) => /<mi>h<\/mi><mo>\u2063<\/mo>/.test(mathmlOf(0, call(mi('k'), mo('−'), mn('1')), ...more));
  assert.deepEqual([isParted(), isParted(' with ', [mi('h'), mo('>'), mn('0')]), isParted(' with ', [mi('h'), mo('>'), mn('0')], ' and ', call(mi('k')))], [false, true, false], 'a width before a bracket, and a function');
}
console.log('compiler-accessible-meaning: ok');
