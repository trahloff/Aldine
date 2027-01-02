/**
 * What is told of formulas in the language of the paper (apps/compiler/access/
 * tongue.js): the papers fixtures/accessible/told-in-*, and that no word we can
 * say is without one in the other languages.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const access = path.resolve(here, '../../compiler/access');
const { tag } = require(path.join(access, 'tag.js'));
const { LANGUAGES, PAGE, forListener, inTongue, intentInTongue, tellInTongues } = require(path.join(access, 'tongue.js'));
const papers = path.join(here, 'fixtures/accessible');
const TAGS = Object.keys(LANGUAGES);

const rows = Object.fromEntries(TAGS.map((l) => [l, LANGUAGES[l].words.trim().split('\n').map((line) => line.split('|'))]));

// the same words in every table, each once, and none without its other
for (const l of TAGS) {
  assert.deepEqual(rows[l].map(([english]) => english), rows.de.map(([english]) => english), `${l}: the rows of the German table`);
  assert.equal(new Set(rows[l].map(([english]) => english)).size, rows[l].length, `${l}: no row twice`);
  assert.deepEqual(rows[l].filter((r) => r.length !== 2 || !r[1].trim() || r[1] !== r[1].normalize('NFC')), [], `${l}: a word in each row`);
}

for (const l of TAGS) {
  const { page } = LANGUAGES[l];
  assert.deepEqual(Object.keys(page).sort(), Object.keys(PAGE).sort(), `${l}: every label of the web page`);
  assert.match(page.cited(2, 3), /2 .*3/);
}

// every word of ours has a row. Of the files behind the first three only the lines that tell something are looked at.
const KINDS = 'kinds of elements and roles in the tree and in MathML';
const FORMS = 'forms of Unicode and of numbers';
const PIECES = 'half of what is told, which the code puts together: "sans-serif capital A", "micrometers", "does not divide"';
const LOOKS = 'how an arrow looks, told with "arrow" behind it';
const EVIDENCE = 'names of rules and settings, never told';
const TEX = 'packages and macros of TeX, never told';
const NOT_TOLD = {
  'names of functions, which are the same in all of these languages': 'max min',
  [KINDS]: 'columnlines rowlines solid none open held shut mrow mfrac mtext mspace mover munder munderover msup msub msubsup msqrt mroot mtable menclose mmultiscripts rel bin ord base low high object said alt apart role pair Formula Span Link Figure TOCI var artifact drawing style string comment false kern en-US mod',
  [FORMS]: 'NFC NFD NFKC digits',
  [PIECES]: 'bold mirrored capital script fraktur blackboard sans-serif typewriter upright variant slanted micro range lim cal calligraphic essential supremum infimum scale power light dark Celsius Fahrenheit other cube superior inferior satisfy Zero end',
  [LOOKS]: 'phantom dashed dotted hooked tailed double triple two-way wavy maps-to two-headed line squiggly hook tail',
  [EVIDENCE]: 'composes maps partitions aloud plainly spaces sphere spheres pictures picture badge title legend begin description swap right left link back down equal sup ufffd',
  [TEX]: 'siunitx SIunits siunits units physunits unitsdef sfmath tikzcd',
};
const PHRASES = ['the', 'end', 'the word', 'does not', 'is not', 'equal sign', 'or equal', 'a constant', 'is at least', 'is at most', 'depending on', 'End of the table', 'absolute value', 'blackboard capital', 'fraktur capital', 'superscript capital', 'no head', 'two heads'];
const without = new Set([...Object.values(NOT_TOLD).flatMap((words) => words.split(' ')), ...PHRASES]);
/** The texts of the strings and templates in code, also of those within a template. */
function textsIn(code) {
  const out = [];
  let at = 0;
  const string = (end) => {
    let text = '';
    for (; at < code.length && code[at] !== end; at++) {
      if (code[at] === '\\') text += code[++at];
      else if (end === '`' && code.startsWith('${', at)) { out.push(text); text = ''; at += 2; read('}'); } else text += code[at];
    }
    out.push(text);
  };
  const read = (end) => {
    for (let depth = 0; at < code.length; at++) {
      const c = code[at];
      if (c === "'" || c === '`') { at++; string(c); } else if (c === '{') depth++; else if (c === '}' && end && !depth--) return;
    }
  };
  read(null);
  return out;
}
const uncommented = (code) => code.replace(/\/\*[\s\S]*?\*\/|(?<=\s|^)\/\/[^\n]*/gm, '').replace(/(?<=[(,=:[!&|?{};\n] *)\/(?![*/ ])(?:[^\\/\n[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[gimsuy]*/g, '0');
const literals = (code) => textsIn(uncommented(code))
  .map((text) => text.replace(/^[ ,;:.()]+|[ :.()]+$/g, ''))
  // isModal: the name of a rule
  .filter((text) => text.length > 2 && /^[A-Za-z][A-Za-z',;-]*(?: [A-Za-z][A-Za-z',;-]*)*$/.test(text) && !/^[a-z]+[A-Z]/.test(text));
const seen = new Set();
const missing = [];
const NOTHING_TOLD = {
  tablelist: 'a list for the author in the report',
  audit: 'notes to the author', notes: 'the same', sure: 'questions to the author', guard: 'notes to the author, and lines for the log', signscore: 'names of evidence', compare: 'notes', index: 'notes', pictures: 'errors', languages: 'names of languages', metadata: 'fields of a PDF', place: 'operators of a PDF',
  signnames: 'names of rare signs, as Unicode has them, told in English as names', iconnames: 'names of icons, English as their fonts have them', mathsigns: 'names of fonts, and rare signs of theirs, told in English as names',
  web: 'its labels are in PAGE', structure: 'links: PAGE',
};
for (const file of fs.readdirSync(access).filter((name) => /^(?!tongue).*\.js$/.test(name)).map((name) => name.slice(0, -3)).filter((name) => !NOTHING_TOLD[name])) {
  const code = fs.readFileSync(path.join(access, `${file}.js`), 'utf8');
  const told = ['speech', 'mathml', 'diagram'].includes(file) ? code : code.split('\n').filter((line) => /\bsaid\b|\balt\b|words\(|return `|^const LONE/.test(line) && !/kind: '/.test(line)).join('\n');
  for (const words of new Set(literals(told))) {
    if (without.has(words)) { seen.add(words); continue; }
    for (const l of TAGS) if ([words, `${words},`, `is ${words}`].every((text) => inTongue(text, l) === null)) missing.push(`${l}: ${file}.js says "${words}"`);
  }
}
assert.deepEqual(missing, [], 'every word we say has a row, or stands in NOT_TOLD with a reason');
assert.deepEqual([...without].filter((word) => !seen.has(word)), [], 'NOT_TOLD holds no more than there is');

// what each sign is called, by itself, crossed out, and above and below a letter
const unnamed = new Set();
const { speech, tellBold } = require(path.join(access, 'speech.js'));
for (const [from, to] of [[0x21, 0x17f], [0x370, 0x3ff], [0x2010, 0x2bff], [0x3008, 0x301b], [0x1d400, 0x1d7ff]]) {
  for (let code = from; code <= to; code++) {
    const sign = String.fromCodePoint(code);
    // letters and numbers in a circle, a square, of Rome are told as themselves
    if (!/[\p{L}\p{S}\p{P}\p{N}]/u.test(sign) || (sign.normalize('NFKC').length > 1 && code < 0x1d400)) continue;
    const base = { type: 'mi', text: 'x' };
    const script = { type: 'mo', text: sign };
    for (const x of [script, { type: 'mi', text: sign }, ...(/\bnot\b/.test(speech(script)) || !/\p{L}{2}/u.test(speech(script)) ? [] : [{ type: 'mo', text: `${sign}\u0338` }]), ...['mover', 'munder'].flatMap((type) => [true, false].map((accent) => ({ type, accent, base, script })))]) {
      const words = speech(x);
      // no name in English either
      if (words.normalize('NFC').endsWith(sign)) continue;
      for (const l of TAGS) if (inTongue(words, l) === null) unnamed.add(`${sign} ${words}`);
    }
  }
}
assert.deepEqual([...unnamed], [], 'the name of every sign has a row');

// phrases of several words, their order, and articles that melt with the word before them
const say = (text) => TAGS.map((l) => inTongue(text, l));
assert.deepEqual(TAGS, ['de', 'es', 'fr', 'it', 'pt']);
assert.deepEqual(say('n choose k'), ['n über k', 'n binomial k', 'k parmi n', 'n binomiale k', 'n binomial k']);
assert.deepEqual(say('bold capital A is less than or equal to the integral from 0 to infinity of f'), [
  'fett groß A kleiner oder gleich dem Integral von 0 bis unendlich von f',
  'A mayúscula negrita menor o igual que la integral desde 0 hasta infinito de f',
  "A majuscule gras inférieur ou égal à l'intégrale de 0 à infini de f",
  "A maiuscola grassetto minore o uguale all'integrale da 0 a infinito di f",
  'A maiúsculo negrito menor ou igual à integral de 0 até infinito de f',
]);
assert.deepEqual(say('the limit over n goes to infinity of x sub n')[0], 'der Limes für n gegen unendlich von x Index n');
assert.deepEqual(say('dashed hooked arrow from a to b')[0], 'Pfeil, gestrichelt und mit Haken, von a nach b');
assert.deepEqual(say('n equals 16,384')[4], 'n igual a 16384', 'the comma of thousands would be one of decimals');
// a comma between two numbers is that of decimals in the other languages
const list = (text, ...decimals) => inTongue(text, 'de', { decimals: new Set(decimals) });
assert.equal(list('x in open bracket 0 comma 1 close bracket'), 'x in eckige Klammer auf 0, Komma, 1 eckige Klammer zu');
assert.equal(list('open paren x plus 1 comma 5 close paren', '1 comma 5'), 'Klammer auf x plus 1 Komma 5 Klammer zu');
assert.equal(list('n sub 1 comma 0 end sub equals 1 comma 5'), 'n Index 1, Komma, 0 Ende Index gleich 1 Komma 5');
assert.equal(list('x sub k equals 1 comma 5 y sub i j end sub'), 'x Index k gleich 1 Komma 5 y Index i j Ende Index');
assert.deepEqual(['de', 'es', 'fr', 'it', 'pt'].map((tongue) => inTongue('mark 2, 3, dagger', tongue)), ['Zeichen 2, 3, Dolch', 'marca 2, 3, daga', 'repère 2, 3, dague', 'richiamo 2, 3, dagger', 'marca 2, 3, adaga']);
assert.equal(inTongue('drawing with x axis: numbers 0 to 10; y axis: a to b', 'it'), 'disegno con asse x: numeri da 0 a 10; asse y: a verso b');
assert.equal(inTongue('x equals the max over c of f', 'fr', { names: new Set(['max']) }), 'x égale max sur c de f');
// the endings of 2nd and 1st are no reason to take a word of the author for an ordinal
assert.equal(inTongue('x und y est the 2nd of j-th', 'fr', { names: new Set(['und', 'est']) }), null);
assert.deepEqual(['und', 'est', 'Ind', 'length'].map((word) => inTongue(`x ${word} y`, 'fr', { names: new Set([word]) })), ['x und y', 'x est y', 'x Ind y', 'x length y']);
assert.deepEqual([say('end')[0], say('the j-th of x')[0], say('2nd')[0]], [null, null, '2-te']);
assert.deepEqual(say('x left wave arrow y squared'), ['x Zeichen left wave arrow y Quadrat', 'x signo left wave arrow y al cuadrado', 'x signe left wave arrow y au carré', 'x segno left wave arrow y al quadrato', 'x sinal left wave arrow y ao quadrado'], 'a rare sign has its English name, and the rest is told');
assert.deepEqual(say('x equals frobnicated y'), TAGS.map(() => null), 'one word that is not known, and nothing is told');
assert.equal(inTongue('x equals y', 'nl'), null, 'a language without a table');
assert.equal(intentInTongue('_($b,_sub,$l,_end-sub)', 'de'), '_($b,_Index,$l,_Ende-Index)');
assert.equal(intentInTongue(':literal', 'de'), ':literal');

// whole papers: no formula is told in two languages
const WORD = /\p{L}[\p{L}\p{M}’'-]+/gu;
const formulasOf = (result) => { const out = []; const go = (x) => { if (x.alt) out.push(x); for (const k of x.kids || []) if (k.role) go(k); }; result.web.doc.forEach(go); return out; };
for (const [name, l] of [['german', 'de'], ['french', 'fr'], ['spanish', 'es'], ['portuguese', 'pt'], ['italian', 'it']]) {
  const read = (file) => fs.readFileSync(path.join(papers, `told-in-${name}`, file));
  const make = (more) => tag({ pdf: read('main.pdf'), record: read('main.record'), dir: path.join(papers, `told-in-${name}`), rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null, ...more });
  const missed = [];
  const [english, own] = [formulasOf(make({ told: 'en' })), formulasOf(make({ onMissing: (word, text) => missed.push(`${word} in ${text}`) }))];
  assert.equal(own.length, english.length);
  assert.deepEqual(missed, [], `${name}: nothing stays English`);
  const others = new Set(rows[l].flatMap(([, other]) => other.match(WORD) || []));
  // log, and what the author wrote
  const written = new Set(read('main.tex').toString().match(WORD));
  const ours = new Set(rows[l].flatMap(([word]) => word.match(WORD) || []).filter((word) => !others.has(word) && !written.has(word)));
  const count = { told: 0, english: 0 };
  own.forEach((x, i) => {
    if (x.role !== 'Formula') return;
    // the summary is in English, and so is what is told of its formula
    if (x.alt === english[i].alt && ours.has(x.alt.match(WORD)?.[0])) { count.english++; assert.equal(x.mathml, english[i].mathml); return; }
    count.told++;
    assert.ok(!/^en/.test(x.language || ''), `${name}: ${x.alt}`);
    const heard = [x.alt, ...[...(x.mathml || '').matchAll(/intent="([^"]*)"/g)].map(([, intent]) => intent.replace(/\$\w+|^:.*/g, '').replace(/[-_]/g, ' '))];
    assert.deepEqual(heard.flatMap((text) => text.match(WORD) || []).filter((word) => ours.has(word)), [], `${name}: English words in "${x.alt}"`);
  });
  assert.deepEqual(count, { told: 12, english: 1 }, name);
}

// plots, trees, diagrams and drawings within formulas, as if the paper were in each language
const { mathml } = require(path.join(access, 'mathml.js'));
for (const name of ['axes-of-plots', 'trees-in-drawings', 'plots-of-authors', 'plots-with-images-in-their-legend', 'drawings-among-rows', 'links-in-drawings', 'lines-bars-and-places', 'lines-between-places', 'labels-of-drawings', 'arrows-drawn-by-hand', 'ends-of-proofs-in-formulas', 'levels-of-code']) {
  for (const l of TAGS) {
    const file = (which) => fs.readFileSync(path.join(papers, name, which));
    const { web } = tag({ pdf: file('main.pdf'), record: file('main.record'), dir: path.join(papers, name), rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null, told: 'en' });
    const missed = [];
    const { stays } = tellInTongues(web.doc, l, { speech, mathml }, (word, text) => missed.push(`${word} in ${text}`));
    assert.deepEqual([stays, missed], [0, []], `${name} in ${l}`);
    if (name === 'trees-in-drawings' && l === 'de') assert.ok(formulasOf({ web }).some((x) => x.alt.startsWith('Abbildung 3: Zeichnung mit Baum: S; unter S: NP, VP; unter dem ersten NP: Det, N;')), 'the words of the author stay');
    if (name === 'links-in-drawings' && l === 'de') assert.ok(formulasOf({ web }).some((x) => x.alt.includes('Pfeil von the right line nach salt to taste, beschriftet mit arrow; Linie von salt to taste nach below;')), 'also where they are those we use ourselves');
  }
}

// what MathCAT's rules of these languages leave out, join or turn round
assert.equal(forListener('<mn>1.57</mn><mo>%</mo>', 'de-DE', 'de-DE'), '<mn intent="_1.57">1.57</mn><mo>%</mo>', 'the point of a decimal');
assert.equal(forListener('<mn>1,57</mn>', 'de-DE', 'de-DE'), '<mn>1,57</mn>', 'a comma of its own stays');
assert.equal(forListener('<mn>1</mn><mo>,</mo><mn>2</mn>', null, 'es-ES'), '<mn>1</mn><mo>,</mo><mspace width="0em"/><mn>2</mn>', 'two numbers of a list');
assert.equal(forListener('<mn mathvariant="bold">4</mn>', 'es-ES', 'es-ES'), '<mn intent="_4-negrita">4</mn>', 'a bold digit');
assert.deepEqual(['fr-FR', 'es-ES'].map((tag) => forListener('<mi>K</mi><mo>/</mo><mi>k</mi>', tag, tag)), ['<mi>K</mi><mo intent="_sur">/</mo><mi>k</mi>', '<mi>K</mi><mo>/</mo><mi>k</mi>'], 'an extension is divided by nothing');
assert.equal(forListener('<mn>1</mn><mo>/</mo><mn>2</mn>', 'fr-FR', 'fr-FR'), '<mn>1</mn><mo>/</mo><mn>2</mn>', 'a number is');
{
  const binomial = '<mo>(</mo><mfrac linethickness="0"><mi>n</mi><mi>k</mi></mfrac><mo>)</mo>';
  assert.match(forListener(binomial, 'fr-FR', 'fr-FR'), /^<mrow intent="_\(\$k,_parmi,\$n\)">/, 'k parmi n');
  assert.match(forListener(binomial, null, 'fr-FR'), /^<mrow intent="_\(\$n,_choose,\$k\)">/, 'also in an English passage');
  assert.equal(forListener(binomial, 'de-DE', 'de-DE'), binomial, 'the others have it right');
}
{
  const list = (numbers, brackets = '()') => `<mo>${brackets[0]}</mo><mrow>${numbers.map((n) => `<mn>${n}</mn>`).join('<mo>,</mo>')}</mrow><mo>${brackets[1]}</mo>`;
  assert.equal(forListener(list([1, 2, 3]), 'fr-FR', 'fr-FR'), '<mo>(</mo><mrow><mn>1</mn><mo>,</mo><mspace width="0em"/><mn>2</mn><mo>,</mo><mspace width="0em"/><mn>3</mn></mrow><mo>)</mo>', 'three numbers, and no decimal');
  const nested = '<mrow><mo>(</mo><mrow><mi>r</mi><mrow><mo>(</mo><mi>k</mi><mo>)</mo></mrow></mrow><mo>)</mo></mrow>';
  assert.match(forListener(nested, 'pt-PT', 'pt-PT'), /^<mrow intent="_\(\$open,\$held,\$shut\)">/, 'the brackets of A(r(k)) in Portuguese');
}
{
  const taken = '<mrow><mo>(</mo><mrow><mi>L</mi><mo>,</mo><mi>b</mi></mrow><mo>)</mo></mrow>';
  const name = '<msub><mi>P</mi><mi>s</mi></msub>';
  assert.equal(forListener(name + taken, 'es-ES', 'es-ES'), `${name}<mo>\u2061</mo>${taken}`, 'P_s of two things');
  const power = '<msup><mn>10</mn><mn>2</mn></msup>';
  assert.equal(forListener(power + taken, 'es-ES', 'es-ES'), power + taken, 'a number is no name');
}
{
  const leaf = (type, text) => `<m${type}>${text}</m${type}>`;
  const held = (inside, [open, close] = '()') => `<mrow>${leaf('o', open)}${inside}${leaf('o', close)}</mrow>`;
  const kept = (inside, [open, close] = '()') => `<mrow intent="_($open,$held,$shut)"><mo arg="open">${open}</mo>${inside.replace(/^<[a-z]+/, '$& arg="held"')}<mo arg="shut">${close}</mo></mrow>`;
  const row = (...kids) => `<mrow>${kids.join('')}</mrow>`;
  const [Z, OF] = ['<mo>\u2063</mo>', '<mo>\u2061</mo>'];
  const [n, x, one] = [leaf('i', 'n'), leaf('i', 'x'), leaf('n', 1)];
  const sub = (a, b) => `<msub>${a}${b}</msub>`;
  const nx = row(n, x);
  const minus = row(leaf('o', '−'), one);
  const sum = row(n, leaf('o', '+'), x);
  for (const [xml, told, why] of [
    [n + held(x, '[]'), n + kept(x, '[]'), 'n[x]'],
    [held(nx) + leaf('o', '!'), kept(nx) + leaf('o', '!'), '(nx)!'],
    [n + leaf('o', '=') + held(x), n + leaf('o', '=') + kept(x), 'the ideal n = (x)'],
    [n + held(x) + held(one, '[]'), n + held(x) + Z + kept(one, '[]'), 'n(x)[1]'],
    [`${n}<msup>${held(minus)}${n}</msup>`, `${n}<msup>${kept(minus)}${n}</msup>`, 'n(−1)^n is no product for certain'],
    [n + held(nx) + x, n + kept(nx) + x, 'n(nx)x'],
    [held(sum, '{}') + x, kept(sum, '{}') + x, '{n + x}x is no set'],
    [held(sum, '{}') + leaf('o', '='), held(sum, '{}') + leaf('o', '='), 'a set stays one'],
    [sub(n, x) + held(row(sub(n, one), held(x))), sub(n, x) + OF + held(row(sub(n, one), OF, held(x))), 'what holds itself is a function'],
    [sub(n, x) + held(row(sub(n, x), leaf('o', '−'), one)), sub(n, x) + held(row(sub(n, x), leaf('o', '−'), one)), 'a product of two such'],
    [n + held(row(n, leaf('o', ','), x), '[]'), n + held(row(n, leaf('o', ','), x), '[]'), 'an interval or a list'],
  ]) for (const l of ['de-DE', 'es-ES', 'fr-FR']) assert.equal(forListener(xml, l, l), told, `${why} in ${l}`);
  const place = `${leaf('i', 'μ')}<mrow><mo>(</mo><mrow><mo>.</mo>${Z}<mo>,</mo>${n}</mrow><mo>)</mo></mrow>`;
  assert.equal(inTongue('mu open paren period comma v close paren', 'fr-FR'), 'mu parenthèse gauche point médian virgule v parenthèse droite', 'also in words');
  assert.equal(inTongue('u comma period period comma v', 'fr-FR'), 'u virgule point point virgule v', 'two dots are typed for three');
  assert.match(forListener(place, 'fr-FR', 'fr-FR'), /<mo intent="_point-médian">\.<\/mo>/, 'μ(., v) holds a place');
}
// signs for which MathCAT has the name of another one: its Spanish calls ℒ "h barra L" and ℓ "grados Fahrenheit l"
tellBold(null); // the paper told last has bold letters only, which go without the word
for (const [sign, language, said] of [
  ['<mi>ℒ</mi>', 'es', 'L-mayúscula-caligráfica'], ['<mi>ℓ</mi>', 'es', 'l-caligráfica'], ['<mi>𝛂</mi>', 'es', 'alfa-negrita'], ['<mi>𝛂</mi>', 'de', 'fett-Alpha'], ['<mi>𝐱</mi>', 'de', 'fett-x'], ['<mi>ℋ</mi>', 'de', 'kalligrafisch-groß-H'],
  ['<mo>⇔</mo>', 'es', 'si-y-solo-si'], ['<mo>⌊</mo>', 'es', 'abre-parte-entera'], ['<mo>↦</mo>', 'fr', 'a-pour-image'], ['<mo>⟩</mo>', 'de', 'spitze-Klammer-zu'], ['<mo>¨</mo>', 'pt', 'dois-pontos-acima'],
]) assert.equal(forListener(sign, language, language), sign.replace(/^<m[io]/, `$& intent="_${said}"`), `${sign} in ${language}`);
assert.equal(forListener('<mi>ℒ</mi>', 'fr-FR', 'fr-FR'), '<mi>ℒ</mi>', 'its French has it right');
assert.equal(forListener('<mi arg="b">ℒ</mi>', null, 'es-ES'), '<mi arg="b" intent="_L-mayúscula-caligráfica">ℒ</mi>', 'in the language of the reader, also in an English passage');
assert.equal(forListener('<mi intent="_pérdida">ℒ</mi>', 'es-ES', 'es-ES'), '<mi intent="_pérdida">ℒ</mi>', 'what has words of its own keeps them');
assert.equal(forListener('<mo>∇</mo><mi>f</mi>', 'es-ES', 'es-ES'), '<mrow intent="_nabla"><mo>∇</mo></mrow><mi>f</mi>', 'nabla');
{
  const sum = '<munder><mo>∑</mo><mi>i</mi></munder><mi>x</mi>';
  assert.equal(forListener(sum, 'es-ES', 'es-ES'), '<munder intent="_(_la-suma-sobre,$low,_de)"><mo>∑</mo><mi arg="low">i</mi></munder><mi>x</mi>', 'a sum over i is not divided by i');
  assert.equal(forListener(sum, 'de-DE', 'de-DE'), '<munder intent="_(_die-Summe-über,$low,_von)"><mo>∑</mo><mi arg="low">i</mi></munder><mi>x</mi>');
  assert.equal(forListener(sum, 'fr-FR', 'fr-FR'), sum);
  assert.equal(forListener('<munder><mi>lim</mi><mrow><mi>n</mi><mo>→</mo><mi>∞</mi></mrow></munder>', 'es-ES', 'es-ES'), '<munder><mi>lim</mi><mrow><mi>n</mi><mo intent="_tiende-a">→</mo><mi>∞</mi></mrow></munder>', 'n tiende a infinito');
}
{
  const root = (inside, behind = '<mo>)</mo>') => `<msqrt><mrow>${inside}</mrow></msqrt>${behind}`;
  const taken = '<mi>x</mi><mrow><mo>(</mo><mi>k</mi><mo>)</mo></mrow><mo>+</mo><mi>y</mi>';
  assert.match(forListener(root(taken), 'pt-PT', 'pt-PT'), /^<msqrt intent="_\(_raiz-quadrada-de,\$root,_fim-raiz\)"><mrow arg="root">/, 'where a root ends');
  assert.equal(forListener(root(taken, ''), 'pt-PT', 'pt-PT'), root(taken, ''), 'nothing comes behind it');
  assert.equal(forListener(root('<mi>x</mi><mo>+</mo><mn>1</mn>'), 'pt-PT', 'pt-PT'), root('<mi>x</mi><mo>+</mo><mn>1</mn>'), 'a short one ends with the pause');
  const one = '<msub><mn>1</mn><mi>A</mi></msub>';
  const of = '<mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow>';
  assert.equal(forListener(one + of, 'fr-FR', 'fr-FR'), `${one}<mo>\u2061</mo>${of}`, '1_A(x) is no product');
}
// "point virgule" is the French semicolon: the dot for a thing left open has another name beside a comma
assert.equal(inTongue('mu open paren dot comma v close paren', 'fr'), 'mu parenthèse gauche point médian virgule v parenthèse droite');
assert.equal(inTongue('mu open paren dot close paren', 'fr'), 'mu parenthèse gauche point parenthèse droite');
assert.equal(forListener('<mo intent="_punto">·</mo><mo>\u2063</mo><mo>,</mo>', 'it-IT', 'it-IT'), '<mo intent="_punto-centrale">·</mo><mo>\u2063</mo><mo>,</mo>');
// \\mathscr beside \\mathcal: two words, also where a language uses one for either
{
  const told = (alts) => { const doc = alts.map((alt) => ({ role: 'Formula', alt, text: 'C D', kids: [] })); tellInTongues(doc, 'de-DE', { speech, mathml: () => '' }); return doc.map((x) => x.alt); };
  assert.deepEqual(told(['script capital C', 'calligraphic capital C']), ['groß C in Schreibschrift', 'kalligrafisch groß C']);
  assert.deepEqual(told(['script capital C']), ['kalligrafisch groß C']);
}
