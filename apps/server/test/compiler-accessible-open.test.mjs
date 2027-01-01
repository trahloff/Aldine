/**
 * The list of what the writer told one way although another was possible
 * (apps/compiler/access/open.js), the questions for the author made of it, and
 * the author's answers, % !say m^a = label. Needs no TeX.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const require = createRequire(import.meta.url);
const papers = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/accessible');
const { tag } = require('../../compiler/access/tag.js');
const { each } = require('../../compiler/access/elements.js');
const { notationOf } = require('../../compiler/access/notation.js');
const { Source } = require('../../compiler/access/source.js');
const { answer, byKey, decisionsIn, findOpen, notesOnAnswers, questionsOf, readAnswers } = require('../../compiler/access/open.js');
const made = (name, dir = path.join(papers, name)) => {
  const read = (file) => fs.readFileSync(path.join(papers, name, file));
  const { report, web } = tag({ pdf: read('main.pdf'), record: read('main.record'), dir, rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
  const formulas = [];
  each(web.doc, (x) => { if (x.role === 'Formula') formulas.push(x); });
  return { ...report, formulas };
};
const found = (list, notation) => list.filter((x) => x.notation === notation).map(({ kind, took, basis }) => `${kind} ${took} ${basis}`);

// ---- the list
const { decisions: indices } = made('numbers-that-are-indices');
eq(found(indices, 'σ^m'), ['script label paper'], 'the paper speaks of the matrices of Pauli');
eq(found(indices, 'W_{q,l}^{enc}').concat(found(indices, '𝑾_{q,l}^{enc}'), found(indices, '𝐖_{q,l}^{enc}')), ['script label place'], 'a word above a letter shows what it is');
eq(found(indices, 'c_1^{c_1}'), ['script power place'], 'a letter over itself');

const { decisions: evidence, open: questions } = made('evidence-from-the-text');
for (const list of [indices, evidence]) {
  check(list.length > 3, `decisions: ${list.length}`);
  const doubt = ({ basis, times }) => times * { place: 0, paper: 0.2, nothing: 1 }[basis];
  check(list.every((x, i) => !i || doubt(list[i - 1]) >= doubt(x)), 'what is most in doubt and stands most often is first');
  for (const x of list) {
    check(['script', 'sign', 'name', 'table'].includes(x.kind) && x.readings.length > 0 && x.took && x.times > 0 && x.page > 0, `an entry: ${JSON.stringify(x)}`);
    check([...x.notation].length <= 24, `short enough to be shown: ${x.notation}`);
  }
}
eq([['x ∘ y'], ['x ≺ y']].map(([notation]) => found(evidence, notation)), [['sign circle sign nothing'], ['sign precedes paper']], 'a sign by its name, and one the paper tells the meaning of');

// ---- the questions
check(questions.ask.length > 0 && questions.ask.length <= 5 && questions.more >= 0, `questions: ${questions.ask.length}`);
for (const x of questions.ask) {
  check(x.options.length > 0 && x.options.every((o) => o.answer && o.told) && x.now && x.file === 'main.tex' && x.line > 0 && x.page > 0 && !x.answer, `a question: ${JSON.stringify(x)}`);
  // what is asked can be answered: the comment made of it is read as the same
  eq(readAnswers(x.options.map(({ answer }) => ({ typed: x.tex, answer })), (tex) => tex).filter((own) => own.wrong), [], `an answer to ${x.tex}`);
}

// ---- the answers
const said = made('answers');
const words = said.formulas.map((x) => x.alt);
for (const [told, what] of [
  ['m sub i superscript a', 'a label, whatever m is elsewhere'], ['m superscript a plus 1 end superscript', 'and the next of it'],
  ['rho to the capital N', 'a power'], ['bold v to the k', 'by the command the author made'], ['v superscript k', 'a letter in another style is not meant'],
  ['AGE', 'a name'], ['Ro sub c squared plus Ro', 'a name with an index'],
  ['d divides n', 'a sign'], ['open brace x such that x is greater than 0 close brace', 'not where the formula shows what it means'],
  ['capital X has the distribution capital Y', 'in words of the author'], ['about 5', 'nothing stands before it'], ['f is defined as g', 'against what it is else'],
]) check(words.includes(told), `${what}: ${told}, of ${words.join(' / ')}`);
check(!words.some((x) => /capital A divides capital B/.test(x)), 'nor in P(A | B)');
check(said.formulas.some((x) => x.mathml.includes('intent="_has-the-distribution"')), 'and in the MathML');
eq(said.notes.filter((x) => x.kind === 'answer').map((x) => [x.line, x.text]), [
  [14, 'This answer fits nothing in the paper: % !say z^q = label'],
  [15, 'This answer should be power or label: % !say x^k = maybe'],
  [16, 'This answer is of a notation that is not known here: % !say \\frac{a}{b} = power'],
  [17, 'This answer is too long or no plain words: % !say \\perp = <b>bad</b> \\words'],
  [18, 'This answer is empty: % !say \\prec'],
], 'answers of no use are told');
const open = said.open.ask.filter((x) => !x.answer).map((x) => x.tex);
eq(open, ['w^t, z^t, \\hat{w}^s', '\\star'], 'one question for one letter with what stands above it, and for the same above another; none for u_i^t and K^t, which are no powers, and none for a bar at an end and for what has a clear name');
for (const told of ['q to the b', 'q to the power b sub 1 end power', 'a or b']) check(words.includes(told), `one comment for several, and ∨ as ∧: ${told}`);
eq(said.open.ask.filter((x) => x.answer).map((x) => `${x.tex} = ${x.answer}`).sort(), ['AGE = name', 'Ro = name', '\\equiv = is defined as', '\\wedge = and', 'q^b, q^{b_{1}} = power', '\\mathbf{v}^k = power', '\\rho^N = power', '\\sim = has the distribution', 'm^a = label', '| = divides'].sort(), 'what has been answered is shown with its answer');
check(said.open.ask.findIndex((x) => x.answer) >= open.length, 'behind what is open');

eq(said.open.ask.find((x) => x.tex === '\\mathbf{v}^k').said, { file: 'main.tex', line: 8, tex: '\\vv^k' }, 'and with its comment as it was typed');
check(said.notes.filter((x) => x.kind === 'answer').every((x) => !x.open), 'an answer of no use does not make a paper fail');
// ∧ and ⋀ have two names and one answer
const wedges = ['∧', '⋀', '∧'].map((text) => ({ role: 'Formula', kids: [], tree: { type: 'mrow', kids: [{ type: 'mi', text: 'a' }, { type: 'mo', text, said: text === '∧' ? 'wedge' : 'big wedge' }, { type: 'mi', text: 'b' }] } }));
eq(questionsOf(decisionsIn(wedges, () => 1, () => ({ file: 'main.tex', line: 1 })), (x) => x, () => '').ask.map((x) => [x.tex, x.times]), [['\\wedge', 3]], 'one question for what one answer settles');

const spanish = made('answers-in-spanish');
const enEspanol = spanish.formulas.map((x) => x.alt);
for (const told of ['X mayúscula tiene la distribución Y mayúscula', 'f is given g', 'm superíndice a']) check(enEspanol.includes(told), `${told}: ${enEspanol}`);
check(spanish.open.ask.some((x) => x.tex === 'w^t' && x.options[0].told === 'w a la t'), 'the questions are in the language of the paper');

// ---- what an author's comment may hold
const read = (typed, answer) => readAnswers([{ typed, answer }], (tex) => tex)[0];
for (const [typed, answer] of [
  ['m^a', 'a'.repeat(61)], [`${'m'.repeat(81)}^a`, 'label'], ['\\sim', '<script>'], ['\\sim', 'a\u202eb'], ['\\sim', '\\input{x}'], ['\\sim', ''], ['', 'label'], ['\\sim', 'a\u0000b'],
  ['m^', 'label'], ['^a', 'label'], ['{'.repeat(70), 'label'], ['m^a^b', 'label'], ['__proto__', 'label'], ['\\constructor^a', 'label'], ['m^a', 'constructor'],
]) check(!!read(typed, answer).wrong, `no answer: ${typed.slice(0, 20)} = ${answer.slice(0, 20)}`);
eq(['m^a', '$m^{a}$', 'm_i^a', '\\mathit m^{a+1}'].map((x) => notationOf(x)?.key), Array(4).fill('script it m ^ a'), 'one notation');
eq(new Set(['m^a', '\\mathbf{m}^a', 'm^b', '\\hat m^a', 'M^a', '\\mathrm{m}^a', '\\mathcal{M}^a', '\\epsilon^a', '\\varepsilon^a'].map((x) => notationOf(x)?.key)).size, 9, 'and nine others');

// ---- answers against what the writer takes for sure, and for tables
const against = made('answers-against-a-guess');
const heard = against.formulas.map((x) => x.alt);
for (const [told, what] of [
  ['capital M capital S capital E', 'letters, though they look like a name'], ['capital M capital S capital E sub i squared', 'the last of them has the index'],
  ['AGE', 'a name that looks like one'], ['capital A to the capital T', 'a power, and no transpose'], ['m superscript a', 'the last of two answers'], ["u it's very like v", 'an apostrophe'], ['c is a copy of d', 'a word of one letter'],
  ['q hat to the power beta prime end power', 'a prime above'], ['double vertical bar x double vertical bar is defined as double vertical bar y double vertical bar', 'between norms'], ['capital A equals capital B; glued to capital C', 'at the start of a line'],
  ['r to the a', 'from the style of a lab'], ['s superscript a', 'which the paper knows better'],
]) check(heard.includes(told), `${what}: ${told}, of ${heard.join(' / ')}`);
check(against.formulas.some((x) => x.mathml.includes('intent="_it\u02bcs-very-like"')), 'the apostrophe is a letter in the MathML, where a sign would part the word');
eq(against.notes.filter((x) => x.kind === 'answer').map((x) => [x.line, x.text]), [
  [8, 'Another answer for the same notation counts, in line 9: % !say m^a = power'],
  [12, 'This answer fits nothing in the paper: % !say \\sim = is about'],
  [13, 'This answer is empty: % !say w^t ='],
], 'each answer of no use with what is true of it');
const again = (x) => [x.tex || x.comment, x.answer, x.said];
eq(against.open.ask.filter((x) => x.answer && x.kind !== 'script' && !/^(?:\\equiv|\\oplus|\\circ)$/.test(x.tex)).map(again).sort((a, b) => a[2].line - b[2].line), [
  ['MSE', 'product', { file: 'main.tex', line: 5, tex: 'MSE' }], ['AGE', 'name', { file: 'main.tex', line: 6, tex: 'AGE' }],
  ['|', 'given', { file: 'main.tex', line: 10, tex: '|' }], ['\\perp', "it's very like", { file: 'main.tex', line: 11, tex: '\\perp' }], ['\\star', 'is a copy of', { file: 'main.tex', line: 14, tex: '\\star' }],
  ['% !header', 'none', { file: 'main.tex', line: 35, tex: '!header' }], ['% !header', 'first row and 2 columns', { file: 'main.tex', line: 45, tex: '!header' }],
], 'what is answered can be answered otherwise, tables too');
eq(against.open.ask.find((x) => x.tex === 'r^a').said, { file: 'shared.sty', line: 3, tex: 'r^a' }, 'where it stands');
for (const x of against.open.ask.filter((y) => y.kind === 'table')) check(x.times === 1 && x.options.length > 1 && x.options.some((o) => o.answer === x.answer), `a table, once, with its answer among the others: ${JSON.stringify(x)}`);

// ---- an answer for a sign is for the places that have no more than its name
const barred = (said) => ({ type: 'mrow', kids: [{ type: 'mi', text: 'a' }, { type: 'mo', text: '|', said }, { type: 'mi', text: 'b' }] });
const settled = (...words) => { const trees = words.map(barred); const own = byKey(readAnswers([{ typed: '|', answer: 'restricted to' }], (tex) => tex)); findOpen(trees, own); for (const tree of trees) answer(tree, own); return trees.map((tree) => tree.kids[1].said); };
eq([settled('divides', 'vertical bar'), settled('divides', 'divides')], [['divides', 'restricted to'], ['restricted to', 'restricted to']], 'what the paper tells keeps it, unless it tells all and the author another thing');

// ---- lines that end as Windows and as an old Mac end them
for (const [end, name] of [['\r\n', 'Windows'], ['\r', 'old Mac']]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-ends-'));
  fs.writeFileSync(path.join(dir, 'main.tex'), fs.readFileSync(path.join(papers, 'answers-against-a-guess/main.tex'), 'utf8').replaceAll('\n', end));
  fs.copyFileSync(path.join(papers, 'answers-against-a-guess/shared.sty'), path.join(dir, 'shared.sty'));
  const own = made('answers-against-a-guess', dir);
  fs.rmSync(dir, { recursive: true });
  eq([own.formulas.map((x) => x.alt), own.open, own.notes], [heard, against.open, against.notes], `${name}: nothing else is told`);
}

// ---- more than are read
const manyAnswers = (n) => Source.prototype.answers.call({ files: ['', 'main.tex'], own: () => [1], lines: () => ['', ...Array.from({ length: n }, (_, i) => `% !say q_{${i}}^a = label`)] });
eq([manyAnswers(5000).length, manyAnswers(6000).length], [5000, 5001], 'five thousand');
const told = notesOnAnswers(readAnswers(manyAnswers(6000), (tex) => tex), () => 'main.tex').map((x) => x.text);
eq([told.length, ...told.slice(-2)], [22, '4980 more answers are of no use, the first of them here', 'There are too many answers: this one and those behind it are not read'], 'and no note for each');
// an answer is in the list however many decisions there are
const letters = [...'abcdfghjklmnpqrstuvwxyz'];
const swarm = letters.flatMap((base) => letters.map((high) => ({ type: 'msup', base: { type: 'mi', text: base }, script: { type: 'mi', text: high } }))).map((tree) => ({ role: 'Formula', kids: [], tree }));
swarm[500].tree.answered = { answer: 'label', file: 1, line: 3, typed: 'y^b' };
const cut = decisionsIn(swarm, () => 1, () => ({ file: 'main.tex', line: 1 }));
eq([cut.length, cut.filter((x) => x.basis === 'author').length], [200, 1], 'the list is cut, and not by what is answered');

// ---- what the paper says in its own words is not asked, and neither is what no answer would change
const named = made('signs-in-the-papers-words');
const ofPaper = named.formulas.map((x) => x.alt);
for (const told of [
  'the number of capital S', '2 the number of capital S', 'capital D sub KL open paren capital P relative to capital Q close paren', 'capital D sub JS open paren capital P double vertical bar capital Q close paren',
  'capital H open bracket c relative to d close bracket', 'mu sub capital Y given capital X end sub', 'f vertical bar sub capital X', 'a sub i vertical bar j end sub', 'f convolved with g', 'capital V star capital W',
  'the product over delta divides capital N of eta sub delta', 'x join y', 'x meet y', 'fraktur p sub 1 to the power k sub 1 end power', 'fraktur a superscript e',
]) check(ofPaper.includes(told), `in the paper's words: ${told}, of ${ofPaper.join(' / ')}`);
eq(named.open.ask, [], 'so nothing is asked');
const others = made('signs-with-other-words');
const ofOthers = others.formulas.map((x) => x.alt);
for (const told of [
  'capital X hash capital Y', 'hash capital H', 'open angle bracket capital S subject to capital R close angle bracket', 'open angle bracket x vertical bar y close angle bracket', 'capital G asterisk capital H', 'f asterisk g',
  'alpha wedge beta', 'gamma vee delta', 'fraktur m superscript i',
]) check(ofOthers.includes(told), `and not where it has others: ${told}, of ${ofOthers.join(' / ')}`);
eq(others.open.ask.map((x) => x.tex), ['*', '\\vee', 'v^i, u^j, v^{j+1}, v^{i_{1}}'], 'no matrices, no simplices, no states, no transpose; and ∧ has the name of forms');
// names near the line come first, told as a name or not
const near = [['XY', true], ['QR', false]].map(([name, isName]) => ({ role: 'Formula', kids: [], tree: { type: 'mrow', kids: isName ? [{ type: 'mi', text: name, upright: true }, { type: 'mn', text: '2' }] : [...name].map((text) => ({ type: 'mi', text, face: 'it', upright: false })) } }));
const doubted = questionsOf(decisionsIn([...wedges, ...wedges, ...near], () => 1, () => ({ file: 'main.tex', line: 1 }), [], new Map([['XY', { doubt: 0.5 }], ['QR', { doubt: 1 }]])), (x) => x, () => '').ask;
eq(doubted.map((x) => [x.tex, x.now]), [['QR', 'capital Q capital R'], ['XY', 'XY'], ['\\wedge', 'a wedge b']], 'names first, the most doubtful before the others');

// ---- a square by its own place, whatever labels the letter has elsewhere
const squares = made('squares-beside-labels').formulas.map((x) => x.alt);
for (const told of [
  'capital X to the 4 minus a capital X cubed plus open paren b plus 2 p close paren capital X squared minus 7', 'capital V squared equals capital U cubed plus capital K capital U plus capital L', 'capital N squared equals m sub 0 squared plus capital M sub a squared',
  'capital P squared equals capital P', 'the sum over i is not equal to j of capital A sub i j end sub squared', 'capital C sub capital U squared capital C sub capital V squared capital N', 'tr open paren capital G squared capital T close paren', 'script capital E squared is greater than 0',
  'capital C superscript 2 open paren capital omega close paren', 'f in capital L superscript 2', 'w superscript 1 minus w superscript 2', 'capital F superscript 2 equals capital B union capital C', 'omega sub 34 superscript 2 equals delta',
  'b sub 0 superscript 3 open paren u close paren equals b sub 0 superscript 3 plus 1', 'open brace u superscript 0 comma u superscript 2 comma dot dot dot comma u superscript 2 k end superscript close brace', '1 plus u squared', 'v sub k superscript 1 minus s end superscript',
]) check(squares.includes(told), `squares and labels: ${told}, of ${squares.join(' / ')}`);
const simplex = made('a-simplex-has-dimensions').formulas.map((x) => x.alt);
for (const told of ['capital delta superscript m minus 1 end superscript', 'capital delta squared plus 1', 'open paren 1 plus capital delta close paren to the power m minus 1 end power']) check(simplex.includes(told), `a simplex: ${told}`);

// ---- the limits of the dialog, and one answer against several
const raisedTo = (base, high) => ({ role: 'Formula', kids: [], tree: { type: 'msup', base: { type: 'mi', text: base, face: 'it', upright: false }, script: { type: 'mi', text: high, face: 'it', upright: false } } });
const many = [...'abcdfghjkqruvwxyz'].map((base) => raisedTo(base, 'n'));
const askOf = (doc) => questionsOf(decisionsIn(doc, () => 1, () => ({ file: 'main.tex', line: 1 })), (x) => x, () => 'main.tex').ask;
const [joined] = askOf(many);
check(joined.tex.length <= 80 && joined.tex.split(', ').length > 9, `no longer than the dialog takes: ${joined.tex}`);
const answeredWith = (...lines) => { const own = byKey(readAnswers(lines.map(([typed, answer], i) => ({ typed, answer, file: 1, line: i + 1 })), (tex) => tex)); for (const x of many) { delete x.tree.answered; delete x.tree.script.upper; answer(x.tree, own); } return askOf(many); };
const afterwards = answeredWith(['b^n', 'label'], [joined.tex, 'power']);
eq(afterwards.map((x) => [x.answer, x.said.tex]).sort(), [['label', 'b^n'], ['power', joined.tex]], 'one line beats the joint one for its letter, wherever it stands; the joint one comes back as it was; and what did not fit in is not asked again');
