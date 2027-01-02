/**
 * The accessible web page (apps/compiler/access/web.js) from the made-up
 * papers of fixtures/accessible, and from hostile ones made here. Needs no
 * TeX and no Ghostscript: pictures are given.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const access = path.resolve(here, '../../compiler/access');
const { tag } = require(path.join(access, 'tag.js'));
const { Page } = require(path.join(access, 'web.js'));
const { Pdf, dict, name } = require(path.join(access, 'pdf.js'));
const { svgOf } = require(path.join(access, 'svg.js'));
const { safeAddress } = require(path.join(access, 'targets.js'));
const { Passages, byScript } = require(path.join(access, 'passages.js'));
const { pageMath } = require(path.join(access, 'pagemath.js'));
const { Source } = require(path.join(access, 'source.js'));
const { placeOf } = require(path.join(access, 'record.js'));
const { block, element, leaf, find } = require(path.join(access, 'elements.js'));

const papers = path.join(here, 'fixtures/accessible');
const read = (paper, file) => fs.readFileSync(path.join(papers, paper, file));
const madeOf = (paper) => tag({ pdf: read(paper, 'main.pdf'), record: read(paper, 'main.record'), dir: path.join(papers, paper), rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null }).web;
const pageOf = (made, pictures = new Map()) => new Page(made, pictures).write(null);
const count = (html, what) => html.split(what).length - 1;

// ---- a coloured key in a line is a word of its sentence
check(pageOf(madeOf('keys')).includes('the left mill is <span class="desc">red square</span>, the right mill'), 'a key has its blank before it, and none before the comma');

// ---- what is bold is so in the page, in cells too
{
  const html = pageOf(madeOf('bold-of-libertine'));
  check(html.includes('The <strong>barge</strong> is slow, the <i>canoe</i>') && html.includes('<strong>3.4</strong>'), 'bold and italics of a font with a name of its own');
}

// ---- the marks 1,2 of an author have a link each, to the affiliation that begins so
{
  const html = pageOf(madeOf('marks-by-authblk'));
  const [, first, second] = /Ann Oar <a href="#([^"]*)"[^>]* aria-label="Mark 1"><sup>1<\/sup><\/a><sup>,<\/sup><a href="#([^"]*)"[^>]* aria-label="Mark 2">/.exec(html) || [];
  check(first && html.includes(`<p id="${first}"><sup>1</sup> Mill House`) && html.includes(`<p id="${second}"><sup>2</sup> School of Fields`), 'each mark of an author leads to its affiliation');
  check(html.includes('Cleo van der Mill <span class="desc">mark 3</span>'), 'a mark without a place is told as one');
  check(/ aria-label="mark star"><sup>\*<\/sup><\/a>/.test(html), 'a sign is shown and called by its name');
  check(html.includes('<span role="img" aria-label="star"><sup>*</sup></span> Corresponding author'), 'and so is the one its note begins with');
}

// ---- what a look says is for the ear too, and for the eye where the page does not show it
{
  const html = pageOf(madeOf('odd-corners-and-panels'));
  check(html.includes('<span class="words">bold\u00a0</span><strong>0.9</strong>'), 'bold where the caption gives it a meaning is said');
  check(html.includes('<span class="words">underlined\u00a0</span><u>1.3</u>'), 'a line below is drawn and said');
  check(html.includes('<span class="desc">all blue: </span>'), 'a colour the page does not have is written');
  check(/<span class="words">struck out\u00a0<\/span><del>/.test(pageOf(madeOf('words-struck-out'))), 'words struck out are said to be');
}

// ---- what may be wider than a phone is reached by the keyboard, also where its letters do not say how wide it is
{
  const wide = /<span class="(?:eq|wide)" role="group" tabindex="0" aria-label="Formula[^"]*"><math[^>]* alttext="[^"]*(?:drawing|diagram)/;
  check(wide.test(pageOf(madeOf('diagrams'))) && wide.test(pageOf(madeOf('pictures-in-lines'))), 'a drawing in a formula');
}

// ---- an affiliation leads back to all its marks, also to those further down
{
  const html = pageOf(madeOf('notes-in-a-box'));
  const marks = [...html.matchAll(/<a href="#(note\d+)" id="(mark\d+)"/g)];
  check(marks.length > 9 && marks.every(([, , id]) => html.includes(`<a href="#${id}"`)), 'each mark has its way back');
  check(html.includes('aria-label="Back to the text (2)"') && !html.includes('\x01'), 'and each way a name of its own');
}

// ---- no way leads back to a citation the page does not show
{
  const made = madeOf('contents-cites');
  const page = new Page(made, new Map());
  const [item, from] = [...page.cited][0];
  page.cited.set(item, [...from, 'nowhere']);
  check(!page.write(null).includes('#nowhere'), 'only places of the page are linked');
}

// ---- a mark is called by its name in the language of the paper
check(/ role="doc-noteref"[^>]* aria-label="repère étoile"/.test(pageOf(madeOf('french-by-its-words'))), 'the mark of a French note is French');
check(pageOf(madeOf('marks-in-one-note')).includes('Cleo Mill <span class="desc">mark 3</span>'), 'and stands apart from the name before it');

// ---- every paper: whole, and nothing in it can run or load
for (const paper of fs.readdirSync(papers).filter((d) => fs.existsSync(path.join(papers, d, 'main.record')))) {
  const html = pageOf(madeOf(paper));
  eq(count(html, '<h1'), 1, `${paper}: one title`);
  check(!/<script|<iframe|<object|<embed|<link|<base|<form|\son\w+=|javascript:|style="/i.test(html), `${paper}: nothing that runs`);
  const ids = [...html.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]);
  eq(new Set(ids).size, ids.length, `${paper}: no id twice`);
  for (const [, to] of html.matchAll(/href="#([^"]*)"/g)) check(ids.includes(to), `${paper}: #${to} is there`);
  const style = /<style>([^]*?)<\/style>/.exec(html)[1];
  check(html.includes(`style-src 'sha256-${crypto.createHash('sha256').update(style).digest('base64')}'`), `${paper}: the policy names the style`);
  check(html.includes("default-src 'none'"), `${paper}: the policy forbids the rest`);
}

// ---- a diagram has words and no MathML: its picture, called so
{
  const made = madeOf('diagrams');
  const diagram = find(made.doc, (x) => x.role === 'Formula' && x.display && !x.tree && !/[<>&"]/.test(x.alt));
  const html = pageOf(made, new Map([[diagram, { type: 'image/png', data: Buffer.from('x'), width: 30, height: 20 }]]));
  check(html.includes(`<img src="data:image/png;base64,eA==" width="30" height="20" alt="${diagram.alt}">`), 'a diagram is a picture with its words');
}
{
  const made = madeOf('pictures-in-equations');
  const { drawings } = find(made.doc, (x) => x.role === 'Formula' && x.display && x.drawings.length === 2);
  const html = pageOf(made, new Map(drawings.map((x, i) => [x, { type: 'image/png', data: Buffer.from('xy'[i]), width: 30, height: 20 }])));
  check(/S<\/mi>[^]*<\/math>[^]{0,60}<span class="eq" role="group" tabindex="0" aria-label="Formula"><img src="data:image\/png;base64,eA==" width="30" height="20" alt=""><img src="data:image\/png;base64,eQ=="/.test(html), 'the pictures in an equation are seen below it');
}
{
  const kinds = (paper) => [...pageOf(madeOf(paper)).matchAll(/<mtable class="([^"]*)"/g)].map((m) => m[1]).join();
  eq(kinds('notations'), 'lines signs,lines signs', 'the signs of an eqnarray have a column of their own');
  eq(kinds('pictures-in-equations'), 'lines', 'those of an align stand with what follows them');
}
{
  const html = pageOf(madeOf('levels-of-code'));
  check(html.includes('\n 4            <span class="words">indent 2, </span>if sack.wet:'), 'a line of code whose level changes says it, behind its number and its blanks');
  check(/code \.words\{user-select:none/.test(html), 'and the level is not copied with the code');
}
check(/<h2[^>]*>Part I Water/.test(pageOf(madeOf('book'))), 'the parts of a book, as high as its title in the PDF, stand below it');

// ---- what the elements become
{
  const html = pageOf(madeOf('tables'));
  check(/<th scope="col"/.test(html) && /<thead>/.test(html), 'a table has its heads');
  check(/colspan="\d/.test(html), 'cells over several columns stay so');
  const lists = pageOf(madeOf('lists'));
  check(/<ol class="labelled" role="list">/.test(lists) && lists.includes('<li><span class="lbl" role="img" aria-label="plus">+</span> a miller</li>'), 'lists with labels of their own, also one among bullets');
  check(/<ul>\s*<li>/.test(pageOf(madeOf('filenames'))), 'a list with bullets alone is the one of every reader');
  const formulas = pageOf(madeOf('formulas'));
  check(/<math display="block" alttext="/.test(formulas) && /<span class="no">\(\d/.test(formulas), 'formulas with their words, the number beside them');
  const german = pageOf(madeOf('german'));
  check(/<html lang="de-DE">/.test(german) && /class="skip" href="#text">Zum Text springen</.test(german) && !/ lang="en"/.test(german), 'the language of the paper, and of our own words');
  const told = pageOf(madeOf('told-in-german'));
  check(/<p lang="en-US">In this paper[^]*?alttext="n is less than or equal to 40"/.test(told) && told.includes('alttext="a Index i j Ende Index"') && !/<math[^>]* lang="en/.test(told), 'formulas are told in the language of their passage');
  const russian = pageOf(madeOf('signs-in-russian'));
  check(/class="skip" href="#text" lang="en">Skip to the text</.test(russian) && /<math[^>]* lang="en-US"[^>]* alttext="alpha composed with beta/.test(russian), 'a language without a table: our words are English, and say so');
  const figures = madeOf('figures');
  const list = [];
  const walk = (x) => { if (x.role === 'Figure') list.push(x); for (const k of x.kids || []) walk(k); };
  figures.doc.forEach(walk);
  const picture = { type: 'image/svg+xml', data: '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>', width: 10, height: 10 };
  const shown = pageOf(figures, new Map(list.map((x) => [x, picture])));
  eq(count(shown, '<img '), list.length, 'every figure is a picture');
  check(shown.includes('src="data:image/svg+xml,%3csvg xmlns=%22http://www.w3.org/2000/svg%22%3e') && shown.includes('alt="Bars: 50 % in May &amp; June"'), 'a picture with its description');
}

// ---- words of the document stay words
{
  const text = (s) => leaf([...s].map((c) => ({ kind: 'G', text: c })));
  const pdf = new Pdf(read('lists', 'main.pdf'));
  const link = (action) => ({ annotation: dict({ A: dict(action) }) });
  const bad = '</title></p><script>alert(1)</script><img src=x onerror=alert(1)>&#x3c;"\u202e\u0000\'';
  const uri = (s) => ({ S: name('URI'), URI: new (pdf.get(pdf.trailer.get('ID'))?.[0]?.constructor || Object)(Buffer.from(s), false) });
  const made = {
    title: { text: bad, element: null }, language: 'en"><script>', pdf, pages: [],
    doc: [
      block('H1', [text(bad)]), block('P', [text(bad), element('Link', [text('go')], { links: [link(uri('javascript:alert(1)'))] }), element('Link', [text('on')], { links: [link(uri('https://example.org/"><script>'))] })]),
      block('Figure', [leaf([])], { alt: bad }), block('P', [element('Code', [text(bad)])]),
      block('P', [element('Formula', [leaf([])], { alt: bad, tree: { type: 'mi', text: bad }, mathml: 'x' })]),
      block('Table', [block('TR', [block('TD', [text(bad)], { columns: 1, rows: 1 })])], { summary: bad }),
    ],
  };
  const html = pageOf(made);
  check(!/<script|<img|javascript:/i.test(html), 'no tag of the document is a tag of the page');
  check(!/[\u202e\u0000]/.test(html), 'no control characters');
  check(html.includes('href="https://example.org/%22%3E%3Cscript%3E"') && !html.includes('>go</a>'), 'a link is followed only where it is safe');
}
for (const [address, safe] of [
  ['https://example.org/a b', 'https://example.org/a%20b'], ['www.example.org', 'https://www.example.org/'], ['mailto:a@example.org', 'mailto:a@example.org'], ['HTTP://example.org', 'http://example.org/'],
  ['javascript:alert(1)', null], [' java\nscript:alert(1)', null], ['data:text/html,x', null], ['file:///etc/passwd', null], ['ftp://example.org', null], ['main.pdf', null], ['https://user:word@example.org', null], ['', null],
]) eq(safeAddress(address), safe, `address ${JSON.stringify(address)}`);

// ---- parts crossed out
{
  const mi = (text) => ({ type: 'mi', text });
  const html = pageMath({ type: 'mrow', kids: [{ type: 'menclose', notation: 'updiagonalstrike', base: { type: 'mrow', kids: [{ type: 'mo', text: '−', role: 'bin' }, mi('x')] }, to: mi('y') }] }, false, '');
  check(/<menclose[^>]*><mrow[^>]*><mo lspace="0" rspace="0">−<\/mo><mi>x<\/mi>/.test(html), 'what is crossed out keeps the spacing of the page');
  const tall = (text) => ({ type: 'mrow', kids: [{ type: 'mo', text, fence: true }], fenced: true });
  const power = pageMath({ type: 'mrow', kids: [mi('a'), tall('('), mi('b'), { type: 'msup', base: tall(')'), script: mi('n') }] }, true, '');
  check(power.replace('<mo>\u2063</mo>', '').includes('<mi>a</mi><msup><mrow><mo>(</mo><mi>b</mi><mo>)</mo></mrow><mi>n</mi></msup>'), `both brackets grow with what they hold (got ${power})`);
  const pair = {};
  const bar = { type: 'mo', text: '|', pair };
  const absolute = pageMath({ type: 'mrow', kids: [mi('a'), bar, mi('b'), { type: 'msup', base: { type: 'mo', text: '|' }, script: mi('n'), pair }] }, true, '').replace(/ (stretchy|lspace|rspace)="[^"]*"/g, '');
  check(absolute.includes('<mi>a</mi><msup><mrow><mo>|</mo><mi>b</mi><mo>|</mo></mrow><mi>n</mi></msup>'), `two bars are one absolute value (got ${absolute})`);
  const gaps = pageMath({ type: 'mrow', kids: [mi('a'), { type: 'mspace' }, mi('b'), { type: 'mtext', text: ' ' }, mi('c'), { type: 'mspace' }, { type: 'mtext', text: 'if' }] }, true, '');
  eq(gaps.replace(/^<math[^>]*>|<\/math>$/g, ''), '<mrow><mi>a</mi><mo lspace="0" rspace="1em">\u2063</mo><mi>b</mi><mi class="gap">c</mi><mtext class="quad">if</mtext></mrow>', 'gaps are seen, and none is an element of its own');
}

// ---- the marks of a list: each heard once and seen, and none where the paper has none
{
  const html = pageOf(madeOf('marks-of-entries'));
  const entry = (words) => /<li[^>]*>(.*)$/.exec(html.split('\n').find((line) => line.includes(words)))[1].replace(/<math.*<\/math>/, (math) => math.replace(/<[^>]*>/g, ''));
  eq(entry('short way'), '<span class="lbl">⇒</span> The short way is wet.</li>', 'an arrow typed as the mark');
  eq(entry('long way'), '<span class="lbl">⇐</span> The long way is dry.</li>', 'and the other way');
  eq(entry('Pears come'), '<span class="lbl">(ii)</span> Pears come last.</li>', 'a number typed as the mark');
  eq(['third shelf', 'first shelf', 'next shelf'].map((words) => /lbl">(.*?)</.exec(entry(words))[1]).join(' '), '3. 1. 1.', 'numbers as the paper has them, in whatever order');
  eq(entry('No mark'), 'No mark is here.</li>', 'an empty mark is none');
  eq(entry('A bullet is'), '<span class="lbl" aria-hidden="true">•</span> A bullet is here.</li>', 'a bullet beside it is for the eye');
  eq(/<(\w+ class="[^"]*") role="list">\n<li>Bare straw/.exec(html)?.[1], 'ul class="labelled"', 'a list without marks shows none');
  check(/<span class="lbl" aria-hidden="true">(?:<i>)?⋆(?:<\/i>)?<\/span> A star for rye/.test(html), 'bullets of another look are seen, and say nothing');
  eq(entry('gate is'), '<span class="lbl" role="img" aria-label="check mark">✓</span> The gate is shut.</li>', 'a sign by its name');
  eq(entry('roof is'), '<span class="lbl" role="img" aria-label="cross">✗</span> The roof is open.</li>', 'and its opposite');
  eq(entry('loud pear'), '<span class="lbl" role="img" aria-label="exclamation mark">!</span> A loud pear.</li>', '! is no factorial there');
  eq(entry('is far'), '<span class="lbl" role="img" aria-label="minus">–</span> It is far.</li>', 'what is against has a minus beside a plus');
  const drawn = pageOf(madeOf('box-bullets'));
  check(/<ul>\s*<li>we rub it/.test(drawn) && drawn.includes('<span class="lbl" aria-hidden="true">•</span> We grind'), 'a bullet that is drawn is one');
  check(/<li>\(a\) Rest/.test(drawn), 'and \\item[] beside it has none');
  const words = (text) => leaf([{ kind: 'G', text, space: false }]);
  const item = (mark, text) => block('LI', [element('Lbl', [words(mark)]), block('LBody', [block('P', [words(text)])])]);
  const inTongue = (language) => pageOf({ title: { text: 'T', element: null }, language, pdf: new Pdf(read('lists', 'main.pdf')), pages: [], doc: [block('L', [item('•', 'a'), item('✗', 'b')])] });
  check(inTongue('de-DE').includes('aria-label="Kreuz">✗') && inTongue('fr-FR').includes('aria-label="croix">✗'), 'in the language of the page');
  check(inTongue('pl-PL').includes('aria-label="cross" lang="en">✗'), 'or in English, and marked as such');
}

// ---- words in another script
{
  const words = (s) => leaf([...s.matchAll(/( ?)([^ ]+)/g)].map(([, space, text]) => ({ kind: 'G', text, space: !!space })));
  const html = pageOf({ title: { text: 'T', element: null }, language: 'en-US', pdf: new Pdf(read('lists', 'main.pdf')), pages: [], doc: [block('P', [words('200 سؤال، 18 و29؟')]), block('P', [words('The 3 слова 4 are 5.')])] });
  check(html.includes('<span lang="und-Arab" dir="rtl">200 سؤال، 18 و29؟</span>') && html.includes('The 3 <span lang="und-Cyrl">слова</span> 4 are 5.'), 'numbers go with the words around them');
  const said = pageOf({ title: { text: 'T', element: null }, language: 'en-US', pdf: new Pdf(read('lists', 'main.pdf')), pages: [], doc: [
    block('L', [block('LI', [block('LBody', [words('ما هي السورة 18')])])], { language: 'ar' }), block('P', [words('The'), element('Span', [words(' alte Baum')], { language: 'de-DE' }), words(' stands.')])] });
  check(said.includes('<li lang="ar" dir="rtl">ما هي السورة 18</li>') && said.includes('<p>The <span lang="de-DE">alte Baum</span> stands.</p>'), "the tree's languages");
}

// ---- one number for several lines
{
  const mi = (text) => ({ type: 'mi', text });
  const line = (...kids) => [{ type: 'mrow', kids }];
  const formula = (...rows) => element('Formula', [leaf([])], { alt: 'x', mathml: 'x', display: true, tree: { type: 'mtable', rows } });
  const no = (n) => ({ type: 'mtext', text: ` (${n})`, number: String(n) });
  const html = pageOf({ title: { text: 'T', element: null }, language: 'en-US', pdf: new Pdf(read('lists', 'main.pdf')), pages: [], doc: [block('P', [formula(line(mi('a')), line(mi('b'), no(4)))]), block('P', [formula(line(mi('a'), no(5)), line(mi('b'), no(6)))])] });
  eq([html.match(/<span class="no">[^<]*/g), html.match(/<mtext[^>]*>[^<]*/g).length], [['<span class="no">(4)'], 2], 'the number of multline stands beside it, those of single lines in their lines');
}

// ---- French blanks
{
  const words = (s) => leaf([...s.matchAll(/( ?)([^ ]+)/g)].map(([, space, text]) => ({ kind: 'G', text, space: !!space })));
  const html = pageOf({ title: { text: 'T', element: null }, language: 'fr-FR', pdf: new Pdf(read('lists', 'main.pdf')), pages: [], doc: [block('P', [words('On dit : « oui » et non')])] });
  check(html.includes('On dit\u00a0: «\u00a0oui\u00a0» et non'), 'no line begins with a colon');
}

// ---- drawings
{
  const drawing = (content, resources = {}) => {
    const pdf = new Pdf(read('lists', 'main.pdf'));
    const page = { dict: dict({ MediaBox: [0, 0, 100, 50], Resources: dict(resources), Contents: pdf.addStream({}, Buffer.from(content)) }) };
    return svgOf(pdf, page);
  };
  const line = drawing('q 2 0 0 2 0 0 cm 1 0 0 RG 1 w 0 0 m 10 10 l S Q');
  check(line.includes('stroke="#ff0000" stroke-width="2"') && line.includes('<path d="M0 50l20 -20"/>'), 'a line at its place, the page upside down');
  check(/<clipPath id="c1">.*clip-path="url\(#c1\)"/.test(drawing('0 0 10 10 re W n 0 0 50 50 re f')), 'a clip');
  eq(drawing('/P sh'), null, 'a shading is none');
  eq(drawing('/X Do'), null, 'an image is none');
  eq(drawing('BT /F 1 Tf (<script>) Tj ET'), null, 'words are none');
  eq(drawing('/G gs 0 0 9 9 re f', { ExtGState: dict({ G: dict({ BM: name('Multiply') }) }) }), null, 'blending is none');
  eq(drawing('q '.repeat(10) + '1e999 0 m 1 1 l S'), null, 'numbers out of bounds are none');
}

// ---- letters typed as a product that a word of the text begins with
{
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'aldine-words-'));
  try {
    fs.writeFileSync(path.join(dir, 'main.tex'), 'One threshold, two thresholds, a third threshold; the median, the medians, no median. Bricks of kindness. $thr_1 < thr_2$, $x_{Med}$, $x_{ijk}$, $y_{jkm} z_m$, $u_{kin}$, $fxp + fxp$. Two situations with ICT, a situation without ICT, one situation of ICT: $y_{ict} = y_{it}$, $y_{sit} + z_s + w_c$\n');
    const source = new Source(dir, 'main.tex', ['', 'main.tex']);
    eq(['thr', 'Med', 'ijk', 'jkm', 'kin', 'fxp', 'ict', 'sit'].map((word) => source.isWord(word)), [true, true, false, false, false, false, false, false], 'three such words make one of the letters, unless each of them counts something');
    // what is given a value, names of two parts, the four kinds of a test, an index that begins another, and places that spell a word
    const paper = (name, text) => { fs.writeFileSync(path.join(dir, name), `${text}\n`); return new Source(dir, name, ['', name]); };
    const names = paper('names.tex', 'Bricks. $Zamo \\gets 1$, $abcd = 2$, $totalFlour$, $\\frac{TP}{TP + FN}$, $PQ = R$, $E_{fin} = E_{final}$ with a final force, $C_{ilm} = C_{lim} x_{im} x_i x_l x_m$');
    eq(['Zamo', 'abcd', 'totalFlour', 'TP', 'FN', 'PQ', 'fin'].map((word) => names.isWord(word)), [true, false, true, true, true, false, true], 'names in the italics of formulas');
    eq(['lim', 'fin'].map((word) => names.isOfPlaces(word)), [true, false], 'an index of three places');
    // two letters are a name where the paper calls something so, has them as an abbreviation or upright, or never has one of them apart
    const called = paper('called.tex', 'The dark mill (DM) turns with the whole grain $m_{wg}$; the slow turning rate ($STR$) is told, $DM = 2D$, $STR = 3$.');
    eq(['DM', 'wg', 'STR'].map((word) => [called.isWord(word), called.namesGiven().get(word)]), [[true, 'called'], [true, 'called'], [true, 'called']], 'called so');
    const shown = paper('shown.tex', 'QX and more QX. $QX_i = Q$, $\\mathrm{Re} = 1$, $Re = R$, $H_{zo} = 2$, $pk + sk = pk$, $pk = sk$, $sk$.');
    eq(['QX', 'Re', 'zo', 'pk', 'sk'].map((word) => shown.namesGiven().get(word)), ['prose', 'set', 'label', 'key', 'key'], 'shown elsewhere');
    // the short form of one word or two in the same sentence or beside it, a pair, and a word that is an index
    const near = paper('near.tex', 'The photodetector is dark. The photodetector has $I_{pd}$. The social planner is told, a social planner it is, by the social planner $W_{hx}$ and $W_{sp}$ is it. $uq = (a, b)$, $C_{mid}$, the mid of a mill. We take $the\\;first\\;mill$.');
    eq(['pd', 'sp', 'hx', 'uq', 'mid', 'mill'].map((word) => near.namesGiven().get(word)), ['called', 'called', undefined, 'given', 'label', 'given'], 'near their words');
    // a name of an index is none on the line, and axes, siblings and a coset are none at all
    const places = paper('places.tex', 'General rotation (GR), general rotation (GR). $\\phi_{GR}$, $|GR|$, $G + R$, $f_{xy} = f_{xz}$, $J_V + J_{VA} + J_{AVV}$, $Hg$, $g \\in H$, $k_BT$, one BT, two BT.');
    eq([places.isNameBelow('GR') === 'words', ...['xy', 'xz', 'VA', 'Hg', 'BT'].map((word) => places.namesGiven().has(word))], [true, false, false, false, false, false], 'by their place');
    // a constant and a number that grows make no name; a name of the words is one with an index of its own, too
    const again = paper('again.tex', 'For some constant $C > 0$ and $N \\to \\infty$ let $B_{CN}$ be a ball, $C$, $N$, the cold number, the cold number, $N(u) \\leq CN$. The Grain number (\\(Gr\\)) is $G r$, and $Gr_{tr}$. By tile painting (TP) we have $TP_2 = T + P$. It is $\\mathrm{Sq}^2$ and $Sq^2$ with $S$, $q$. With $\\rho_{DE}$ the dark energy, and dark energy it is. Here $SC$ denotes the number of scales, $S$, $C$. The round key $RK_r$ is $R + K$. We have $NH = 3$.');
    eq(['CN', 'Gr', 'TP', 'Sq', 'DE', 'SC', 'RK', 'NH'].map((word) => [again.isWord(word), again.isNameBelow(word)]), [[false, false], [true, false], [true, 'words'], [true, false], [true, false], [true, false], [true, false], [true, false]], 'names lost and won');
    // a word with an accent, the second part of an index, a transaction, and a word two sentences off
    const later = paper('later.tex', 'The Mor\\\'enas mean is new. We take the Mor\\\'enas mean $Mo(X, Y)$ and $M$, $o$. The double tile is one. Let the double tile have $d_{q,DT}$. A transaction is sent. The transaction $tx_1$ is $t + x$. The critical length is told, a critical one. It is long. So is the wheel. Here $L_{cr}$ is it, and critical again.');
    eq(['Mo', 'DT', 'tx', 'cr'].map((word) => later.isWord(word)), [true, true, true, true], 'names of the next round');
    const wave = paper('wave.tex', 'The transmission of the wave is $f(tx_1)$. The transmission is good.');
    eq(wave.isWord('tx'), false, 'the product of t and x beside a transmission');
    const both = paper('both.tex', 'A transaction at the time $t$ costs $x$. The transaction costs $tx_1 + t x$.');
    eq(both.isWord('tx'), false, 'the product of t and x in one formula with them');
    const own = (source, ...words) => words.map((word) => source.isWord(word) && (source.isNameBelow(word) || true));
    const energy = paper('energy.tex', 'Dark ember is new. So the dark ember glows. The dark ember density is $\\rho_{DE}$, the growth $D(z)$ and the rate $E(z)$. We take $P_{DE}$, $\\rho_{DE,0}$ and $\\rho^{(DE)}$ with $D_A$ and $H_E$.');
    eq(own(energy, 'DE'), ['index'], 'D(z) and E(z) on the line do not make D times E of an index');
    const matter = paper('matter.tex', 'Dark ember is new, and dark mortar is old. Dark ember glows. Dark mortar is grey. Let us go on.\n\nWe have $\\rho_{DE}$ and $\\rho_{DM}$ with $E(z)$ and $M$.');
    eq(own(matter, 'DE', 'DM'), ['index', 'index'], 'two indices with one word of theirs in common');
    const zone = paper('zone.tex', 'The new-zinc is small. The new-zinc is new. The new-zinc is old. The new zinc turns. A new zinc ends.\n\nA mill is here. It is green. It turns.\n\nWe have $S_{NZ}$ and $\\delta^{NZ}$ with a constant $N$ and $Z$.');
    eq(own(zone, 'NZ'), ['index'], 'words told again and again, far from the index');
    const bands = paper('bands.tex', 'The hue $k$ and $b$ are told. The $kb$-band turns by $\\Delta kb$ each day. The gap $kb-ks$ falls with $ks$, and the $mg$-like force.');
    eq(own(bands, 'kb', 'ks', 'mg'), [true, true, false], 'the letters of a band, and those taken from them');
    const table = paper('table.tex', 'The size $a$ and $m$ of $g$.\n\\begin{tabular}{ll}\n$au$ & Upper board of the mill \\\\ $ao$ & Outer board of the mill \\\\\n$mg$ & Weight of the mill here \\\\ $mv$ & Drive of the mill here \\\\\n\\end{tabular}');
    eq(own(table, 'au', 'ao', 'mg', 'mv'), [true, true, false, false], 'names a table explains');
    const value = paper('value.tex', '\\newcommand{\\ERR}{\\mathrm{ERR}}\n$UL_{\\rm old}=\\ERR_{\\rm old}^{k}-\\ERR_{\\rm new}$, $PV_{\\rm in}=n R T$ with $U$, $L$, $P$, $V$.');
    eq(own(value, 'UL', 'PV'), [true, false], 'a value of names alone');
    const quay = paper('quay.tex', 'The quarling weight $\\mathcal{W}_{{qal}}$ with $q$, $a$ and $l$. The identity $T_{ide}$ and $T_{idk}$ with $x_i$, $d$, $e$, $k$.');
    eq(own(quay, 'qal', 'ide'), ['index', false], 'three letters of one word, in braces of their own; not three places');
    const average = paper('average.tex', 'The mean $Z_{av}$ of $a$, $Y_{\\mathrm{av}}$, $V_{av}$ and $X_{av}$. The mass $M$ has $2GM/r$, $GM$ and $GM$, and the axis $T_{xz}$, $T_{xz}$, $T_{xz}$ with $z$.');
    eq(own(average, 'av', 'GM', 'xz'), ['index', false, false], 'an index of which one letter is nowhere by itself; on the line it proves nothing');
    const regions = paper('regions.tex', 'For each region $j$ we have $Q_{jt}$, $H_{jt}$, $m_{jt}$ and $\\beta_{0j}$. The heat $a$ has $Q_{aw}$, $H_{aw}$, $m_{aw}$ and $\\beta_{1a}$; at the hour $g$ we have $R_{gb}$, $R_{gb}$, $R_{gb}$. The hill $H$ has $T_{HS}$, $T_{HS}$, $T_{HS}$, and of each kiln $K$ we have $T_{KU}$, $T_{KU}$, $T_{KU}$.');
    eq(own(regions, 'jt', 'aw', 'gb', 'HS', 'KU'), [false, false, false, 'index', false], 'the region j at the time t');
    const wheels = paper('wheels.tex', 'For each $n$ let $DW_n$ denote a \\emph{double-wheel tile} of $D$ and $W$. We take $dk1$ and $dk1$, and $\\int f dk$.');
    eq(own(wheels, 'DW', 'dk1', 'dk'), [true, true, false], 'words in italics, and a name with a number');
    const orders = paper('orders.tex', '\\newcommand{\\PB}{PB}\n\\newcommand{\\rateHA}[1]{\\Gamma_{#1}^{HA}}\n\\newcommand{\\id}[1]{id_{#1}}\nWe have $\\PB$, $P$ and $B$, and $\\rateHA{k}$ of a happy ant (HA) and an old HA, $\\id{A}$ with $i$, $d$, $H$ and $A$.');
    eq([...own(orders, 'PB', 'id'), ...orders.namesInCalls('\\rateHA{k}')], [true, true, 'HA'], 'what the author has a command for, and a name typed in a command');
    const halls = paper('halls.tex', 'We denote by $BC(X)$ the bright-coal mill of $X$ with $B$ and $C$. The Hall homology $HH_*(A)$ has $H$. The rank $rk(M)$ is $r k$. The plane is $PG(2,q)$ with $P$ and $G$. Denote by $ABS$ the function $ABS(x)$ of $A$, $B$ and $S$. We denote by $TM_i$ the tangent bundle of $M$ and by $FGH$ the product, with $BG(x)$.');
    eq(own(halls, 'BC', 'HH', 'rk', 'PG', 'ABS', 'TM', 'FGH', 'BG'), [true, true, 'words', 'words', true, false, false, false], 'names by the words right beside them; bundles and products are none');
    const means = paper('means.tex', 'All are equal to their average $Z_{av}$ with $a$, $x_v$ and $v$. Here $Y_{sm}$ is the smooth half with $s$ and $m$. At the time $x_{ti}$ it is $t$ and $i$. The bread $B_{cc}$, $B_{cc}$, $B_{cc}$, $B_{cc}$, $B_{cc}$ and $R_{oo}$. The calculus $LK$ has $LK$ and $LK$ with $L$; the bundle $TM$, $TM$, $TM$ has $M$ and $T$.');
    eq(own(means, 'av', 'sm', 'cc', 'ti', 'oo', 'LK', 'TM'), ['index', 'index', 'index', false, false, true, false], 'indices of one word beside them, twice the same letter, and what stands alone');
    const kiln = paper('kiln.tex', 'The KA rate is small. A KA rate is $\\mathrm{KA}(P)$. The KA falls, and $KA < 2$ with $K$ and $A$. The MB rate $\\mathrm{MB}$ falls. An MB, an MB and $MB = M \\cdot B$.');
    eq(['KA', 'MB'].map((word) => kiln.namesGiven().has(word)), [true, false], 'upright elsewhere and in the text again and again');
    const rate = paper('rate.tex', 'The rate is $x_{tr}$ and the time $t$ is $r$. The rate is $y_{tr}$.');
    eq(own(rate, 'tr'), [false], 'the first letters of The rate are none of a name');
    const points = paper('points.tex', 'Angular beams turn. Angular beams, angular beams, angular beams, angular beams. The force $F_{AB}$ and $F_A$, $F_B$.');
    eq(own(points, 'AB'), [false], 'points that are indices by themselves');
    const colour = paper('colour.tex', 'The mill has $SU(3)$ and $\\mathrm{SL}(2,\\mathbb{R})$ with $S$, $U$, and $SO(x)$ with $O$.');
    eq(own(colour, 'SU', 'SO'), ['words', false], 'SU(3) without a word on groups');
    const alone = paper('alone.tex', 'The cold count \\text{\\( CC \\)} is new, and the Karl-Lars distance \\text{\\( KL \\)}. We have $C$, $K$ and $L$. The mill $PQ$ is $2 PQ$, and the pale quilt $PQ$.');
    eq(own(alone, 'CC', 'KL'), [true, true], 'capitals that stand by themselves wherever they are, behind their words');
    const products = paper('products.tex', 'One UV, two UV. $UV = VU$, $U = V$, $g_{ab} = 1$, $T_{kq} = v_k$, $xz = 1$, $x = z$, $h_{mo} = h_{om}$, $f\\,dt = 0$, $dt = 1$, $dt$, $wq = qw$, $wq$, $wq$, $e^{ru}$');
    eq(['UV', 'ab', 'kq', 'xz', 'mo', 'om', 'dt', 'wq', 'ru'].filter((word) => products.namesGiven().has(word)), [], 'products and places stay letters');
    // the same evidence in the words of four languages, with accents typed as they are and as commands
    for (const [name, ...texts] of [
      ['EN', 'The endless night (EN) is new. $EN = 3$ with $E$, $N$.',"L'\u00e9nergie noire (EN) est là. $EN = 3$ avec $E$, $N$.",'La energía nueva (EN) es. $EN = 3$ con $E$, $N$.','Die endlose Nacht (EN) ist neu. $EN = 3$ mit $E$, $N$.'],
      ['CV', 'The coefficient of variation (CV). $CV = s/m$ with $C$, $V$.','Le coefficient de variation (CV). $CV = s/m$ avec $C$, $V$.','El coeficiente de variación (CV). $CV = s/m$ con $C$, $V$.','Der Koeffizient der Variation (KV). $KV = s/m$ mit $K$, $V$.'],
      ['tr', 'The trace is $tr(x)$, $t$, $r$.','La trace est $tr(x)$, $t$, $r$.','La traza es $tr(x)$, $t$, $r$.','Die Spur ist $tr(x)$, $t$, $r$.'],
      ['rk', 'The rank is $rk(M)$, $r$, $k$.','Le rang est $rk(M)$, $r$, $k$.','El rango es $rk(M)$, $r$, $k$.','Der Rang ist $rk(M)$, $r$, $k$.'],
      ['rg', '','Le rang est $rg(M)$, $r$, $g$.','El rango es $rg(M)$, $r$, $g$.','Der Rang ist $rg(M)$, $r$, $g$.'],
      ['ad', 'The adjoint map $ad(X)$, $a$, $d$.',"L'application adjointe $ad(X)$, $a$, $d$.",'La aplicación adjunta $ad(X)$, $a$, $d$.','Die adjungierte Abbildung $ad(X)$, $a$, $d$.'],
      ['ind', 'The index $ind(D)$ with $i$, $n$, $d$.',"L'indice $ind(D)$ avec $i$, $n$, $d$.",'El índice $ind(D)$ con $i$, $n$, $d$.','Der Index $ind(D)$ mit $i$, $n$, $d$.'],
      ['supp', 'The support $supp(f)$, $s$, $u$, $p$.','Le support $supp(f)$, $s$, $u$, $p$.','El soporte $supp(f)$, $s$, $u$, $p$.','Der Tr\u00e4ger $supp(f)$, $s$, $u$, $p$.'],
      ['vol', 'The volume $vol(M)$, $v$, $o$, $l$.','Le volume $vol(M)$, $v$, $o$, $l$.','El volumen $vol(M)$, $v$, $o$, $l$.','Das Volumen $vol(M)$, $v$, $o$, $l$.'],
      ['do', 'A causal effect $P(Y | do(X=1))$, $d$, $o$.','Un effet causal $P(Y | do(X=1))$, $d$, $o$.','Un efecto causal $P(Y | do(X=1))$, $d$, $o$.','Ein kausaler Effekt $P(Y | do(X=1))$, $d$, $o$.'],
      ['HH', 'The Hochschild homology $HH_*(A)$, $H$.',"L'homologie de Hochschild $HH_*(A)$, $H$.",'La homología de Hochschild $HH_*(A)$, $H$.','Die Hochschild-Homologie $HH_*(A)$, $H$.'],
      ['HP', 'Periodic homology $HP_*(A)$, $H$, $P$.','Homologie p\u00e9riodique $HP_*(A)$, $H$, $P$.','Homología peri\u00f3dica $HP_*(A)$, $H$, $P$.','Periodische Homologie $HP_*(A)$, $H$, $P$.'],
      ['CH', 'The Chow group $CH^2(X)$, $C$, $H$.','Le groupe de Chow $CH^2(X)$, $C$, $H$.','El grupo de Chow $CH^2(X)$, $C$, $H$.','Die Chow-Gruppe $CH^2(X)$, $C$, $H$.'],
      ['CH', 'The hull $CH\\{x : y\\}$, $C$, $H$.',"L'enveloppe convexe $CH\\{x : y\\}$, $C$, $H$.",'La envolvente convexa $CH\\{x : y\\}$, $C$, $H$.','Die konvexe H\u00fclle $CH\\{x : y\\}$, $C$, $H$.'],
      ['SP', 'We write $SP(w)$ for the disc, $S$, $P$.','On \u00e9crit $SP(w)$ pour le disque, $S$, $P$.','Escribimos $SP(w)$ para el disco, $S$, $P$.','Wir schreiben $SP(w)$ f\u00fcr die Scheibe, $S$, $P$.'],
      ['BC', 'We denote by $BC(X)$ the baked crust of $X$, $B$, $C$.','On note $BC(X)$ la bonne croûte de $X$, $B$, $C$.','Denotamos por $BC(X)$ la buena corteza de $X$, $B$, $C$.','Wir bezeichnen mit $BC(X)$ die braune Cruste von $X$, $B$, $C$.'],
      ['SU', 'The group $SU(M)$, $S$, $U$.','Le groupe $SU(M)$, $S$, $U$.','El grupo $SU(M)$, $S$, $U$.','Die Gruppe $SU(M)$, $S$, $U$.'],
      ['pk', 'Encryption by the public key $pk + k p$, the key.','Le chiffrement par la clef publique $pk + k p$, la clef.','El cifrado con la clave p\u00fablica $pk + k p$, la clave.','Die Verschl\u00fcsselung mit dem Schl\u00fcssel $pk + k p$, dem Schl\u00fcssel.'],
      ['kb', 'The $kb$-band and the $kb$ band, $k$, $b$.','La bande $kb$ et la bande $kb$, $k$, $b$.','La banda $kb$ y la banda $kb$, $k$, $b$.','Das $kb$-Band und das $kb$-Band, $k$, $b$.'],
      ['BK', 'A $BK$-metric is a $BK$-metric, $B$, $K$.','Une m\u00e9trique $BK$ est une $BK$-m\u00e9trique, $B$, $K$.','Una m\u00e9trica $BK$ es una $BK$-m\u00e9trica, $B$, $K$.','Eine $BK$-Metrik ist eine $BK$-Metrik, $B$, $K$.'],
      ['dSt', 'Derived stacks, more stacks, $dSt_K$, $d$, $S$, $t$.','Champs d\u00e9riv\u00e9s, stacks, stacks $dSt_K$, $d$, $S$, $t$.','Stacks derivados, stacks, $dSt_K$, $d$, $S$, $t$.','Derivierte Stacks, Stacks, $dSt_K$, $d$, $S$, $t$.'],
      ['Grp', 'A groupoid in $Grp_\\infty$, $G$, $r$, $p$.','Un groupo\u00efde dans $Grp_\\infty$, $G$, $r$, $p$.','Un grupoide en $Grp_\\infty$, $G$, $r$, $p$.','Ein Gruppoid in $Grp_\\infty$, $G$, $r$, $p$.'],
      ['AC', 'Absolutely continuous, $AC_{loc}(R)$, $A$, $C$.','Absolument continue, $AC_{loc}(R)$, $A$, $C$.','Absolutamente continua, $AC_{loc}(R)$, $A$, $C$.','Absolut stetig, $AC_{loc}(R)$, $A$, $C$.'],
      ['ct', 'The counterterm $V_{ct}$, $c$.','Le contre-terme $V_{ct}$, $c$.','El contrat\u00e9rmino $V_{ct}$, $c$.','Der Gegenterm $V_{ct}$, $c$.'],
      ['th', 'The theory $Q_{th}$ and $Q_{seen}$, $t$.','La th\u00e9orie $Q_{th}$ et $Q_{vue}$, $t$.','La teor\u00eda $Q_{th}$ y $Q_{vista}$, $t$.','Die Theorie $Q_{th}$ und $Q_{gemessen}$, $t$.'],
      ['ph', 'Photon, photon, photon, photon $r_{ph}$, $p$.','Photon, photon, photon, photon $r_{ph}$, $p$.','Fot\u00f3n, fot\u00f3n, fot\u00f3n, fotones $r_{ph}$, $p$.','Photon, Photon, Photon, Photonen $r_{ph}$, $p$.'],
      ['pd', 'The photodetector is dark. The photodetector has $I_{pd}$.','Le photodiode est noir. Le photodiode a $I_{pd}$.','El photodiode es negro. El photodiode tiene $I_{pd}$.','Der Photodetektor ist dunkel. Der Photodetektor hat $I_{pd}$.'],
    ]) texts.forEach((text, i) => { if (text) eq(paper(`language${i}.tex`, text).isWord(name === 'CV' && i === 3 ? 'KV' : name), true, `${name} in ${['English', 'French', 'Spanish', 'German'][i]}`); });
    for (const [name, italian, portuguese] of [
      ['tr', 'La traccia \u00e8 $tr(x)$, $t$, $r$.', 'O tra\u00e7o \u00e9 $tr(x)$, $t$, $r$.'],
      ['supp', 'Il supporto $supp(f)$, $s$, $u$, $p$.', 'O suporte $supp(f)$, $s$, $u$, $p$.'],
      ['HP', "L'omologia periodica $HP_*(A)$, $H$, $P$.", 'A homologia peri\u00f3dica $HP_*(A)$, $H$, $P$.'],
      ['SP', 'Scriviamo $SP(w)$ per il disco, $S$, $P$.', 'Escrevemos $SP(w)$ para o disco, $S$, $P$.'],
      ['EN', "L'energia nuova (EN) \u00e8. $EN = 3$ con $E$, $N$.", 'A energia nova (EN) \u00e9. $EN = 3$ com $E$, $N$.'],
    ]) eq([paper('it.tex', italian).isWord(name), paper('pt.tex', portuguese).isWord(name)], [true, true], `${name} in Italian and Portuguese`);
    // what a sentence of any of them calls a product, a bundle or a triangle stays letters
    for (const [name, ...texts] of [
      ['AB', 'We denote by $AB$ the product of $A$ and $B$. $AB = C$', 'On note $AB$ le produit de $A$ et $B$. $AB = C$', 'Denotamos por $AB$ el producto de $A$ y $B$. $AB = C$', 'Wir bezeichnen mit $AB$ das Produkt von $A$ und $B$. $AB = C$', 'Denotiamo con $AB$ il prodotto di $A$ e $B$. $AB = C$', 'Denotamos por $AB$ o produto de $A$ e $B$. $AB = C$'],
      ['PXR', 'Denote by $PXR$ the triangle, $P$, $X$, $R$.', 'On note $PXR$ le triangle, $P$, $X$, $R$.', 'Denotamos por $PXR$ el tri\u00e1ngulo, $P$, $X$, $R$.', 'Wir bezeichnen mit $PXR$ das Dreieck, $P$, $X$, $R$.', 'Denotiamo con $PXR$ il triangolo, $P$, $X$, $R$.', 'Denotamos por $PXR$ o tri\u00e2ngulo, $P$, $X$, $R$.'],
    ]) texts.forEach((text, i) => eq(paper(`letters${i}.tex`, text).isWord(name), false, `${name} stays letters in language ${i}`));
    // a small word of a heading in capitals is no short name, a town is
    eq([['OF', 'The edge $OF$, $O$, $F$. ART OF WAR OF'], ['LA', 'La longueur $LA$ et $L$, $A$. LA BASE DE LA MAISON'], ['ES', 'La recta $ES$, $E$, $S$. ES LA CASA ES'], ['LA', 'The length $LA$, $L$, $A$. LA is a town, LA is big, LA.']].map(([name, text]) => paper('heading.tex', text).isWord(name)), [false, false, false, true], 'small words in capitals');
    // \mathcal{H}om begins in script; \mathcal{L}u is what an operator does to u, however often
    eq([['Hom', '$\\mathcal{H}om(A, B)$'], ['Ext', '\\newcommand{\\cE}{\\mathcal{E}} $\\cE xt^1(A, B)$'], ['Bk', '$\\mathscr Bk$ '.repeat(4)], ['Bk', '$\\mathscr Bk$ '.repeat(4) + '$\\mathscr B$'], ['Lu', '$\\mathcal{L}u$ '.repeat(5)], ['Lu', '$\\mathcal Lu$ '.repeat(5)], ['Hub', '$\\mathcal{H}ub$']].map(([name, text]) => paper('script.tex', text).isBegunInScript(name)), [true, true, true, false, false, false, false], 'names begun in script');
    // T_{PQ} beside M_{PQ} and M_{QP}: places
    eq(['$T_{\\rm PQ}$, $M_{PQ} - M_{QP}$', '$T_{\\rm PQ}$, $M_{PQ}$'].map((text) => paper('turned.tex', text).namesGiven().has('PQ')), [false, true], 'a pair that is turned round has places');
    // Q_{brw} beside Q_{ven} of a vent, and h_{dlk} beside h_{s,ven}; Q_{abk} beside Q_{abl} has places
    const sisters = paper('sisters.tex', 'The rate of ventilation: the ventilation of a wall, a ventilation. $Q_{brw}$, $Q_{ven}$, $h_{dlk}$, $h_{s,ven}$, $Q_{abk} + Q_{abl}$, $Q_{qzi}$, $Q_{q}$, $Q_{z}$.');
    eq(['ven', 'brw', 'dlk', 'abk', 'abl', 'qzi'].map((run) => sisters.namesGiven().has(run)), [true, true, true, false, false, false], 'sisters of a name');
    // \mathbf{QRSR} of the matrices Q, R and S; an MLP of the text is one name though M stands in bold too
    eq(['$\\mathbf{QRSR}$, $\\mathbf{Q}$, $\\mathbf{R}$, $\\mathbf{S}$', 'An MLP, the MLP. $\\mathbf{MLP}$, $\\mathbf{M}$, $\\mathbf{L}$, $\\mathbf{P}$', '$\\mathbf{QRSR}$'].map((text) => { const p = paper('bold.tex', text); return ['QRSR', 'MLP'].some((run) => p.isBoldProduct(run)); }), [true, false, false], 'products in bold');
    eq(paper('homology.tex', 'The Hochschild homology $HH_p(A)$, $HH_*(A)$ and $H_p(A)$, $H$.').isFactorWith('HH', 'p'), false, 'HH_p beside H_p');
    // TE beside TM is no small word of a line in capitals, and pr_j of a projection stays one thing beside r_j
    const beside = paper('beside.tex', 'The wind of the shed is small, and so is the tall (tall-edged/tall-middled or TE-TM) gap of its ladders. The mean height is $h=3h_{TM}h_{TE}/(h_{TE}-h_{TM})$, and $\\eta$ is the TE-TM gap. The projections $pr_j : X \\to Y$ and the rates $r_j$, $p$, $r$.');
    eq(['TE', 'TM', 'pr'].map((w) => beside.namesGiven().has(w)), [true, true, true], 'names beside their like');
    eq(paper('products.tex', 'The prices $p$ and the rates $r_j$ give $pr_j$, and no projection is meant.').namesGiven().has('pr'), false, 'a product');
    // one \text{ij} makes no name of two places; b and w of a width are one, and so is the kl of a KL divergence
    eq([['ij', 'Each path $a_{ij}$ leads from bed $b_i$ to bed $b_j$, and its length is $c_{ij}$. In winter all paths $a_{\\text{ij}}$ with $i<j$ are closed, where $i,j=1,\\dots,9$.'], ['kl', 'The blocks $B_{kl}$ and $B_{\\text{kl}}$.'], ['bw', 'The width $L_{bw}$ and $L_{\\mathrm{bw}}$, with $b$ and $w$.'], ['kl', 'The loss is $L + \\lambda_{kl} D$, with $\\lambda_{\\text{kl}}$ before the KL divergence.']].map(([run, text], i) => paper(`places${i}.tex`, text).namesGiven().has(run)), [false, false, true, true], 'places set upright once');
    // a name beside its like at one letter, one that begins through a word of the text, and one that can be spoken; but three indices of a face
    eq([['CMR', 'The SMR is a wall, an SMR. Take $x_{CMR}$ beside $x_{SMR}$, and $C$, $M$, $R$.'], ['ctr', 'The central brick $x_{ctr}$ and the regular $x_{reg}$, with $c$, $t$, $r$.'], ['spring', 'The stiffness $k_{spring}$ beside $k_{obs}$, observed, with $s$, $p$.'], ['cadd', 'The price of an addition, $c_{cadd}$, and of a multiplication, $c_{cmul}$.'], ['hkl', 'The energy $E_{(hkl)}$ of a face beside $E_{obs}$, observed.'], ['mgz', 'The observed $x_{obs}$, and $mgz$, $U_{mgz}$.']].map(([run, text], i) => paper(`siblings${i}.tex`, text).namesGiven().has(run)), [true, true, true, true, false, false], 'names beside their siblings');
    const board = paper('board.tex', '\\DeclareMathOperator{\\GK}{\\mathbb{GK}} The wall $\\GK(x)$, and $\\mathbb{RP}^n$.');
    eq([board.isBoardName('GK'), board.isBoardName('RP')], [true, false], 'an operator of the blackboard');
    // all evidence together: what the words beside the letters say, against what makes them a product
    for (const [run, isName, text] of [
      ['Pu', true, 'The Puddle number $Pu = 4w/q$ of a path grows when it pours.'],
      ['un', true, 'Here $\\kappa_{un}$ belongs to the unlit corner and $\\kappa_{li}$ to the lit corner.'],
      ['rb', true, 'Each rain barrel keeps its level $w_{rb}$ until Friday.'],
      ['dr', true, 'The drying time is $s_{dr}=3a$, and we add up $\\int_0^4 r\\,dr$.'],
      ['eq', true, 'The beds have the equal load factor $S_{eq}$, with $e$ and $q$.'],
      ['cadd', true, 'We add and mul the bricks. The costs are $c_{add}$, $c_{mul}$ and $c_{cadd}$, with $c$, $a$, $d$.'],
      ['CO', false, 'The cold ox walks by the gate $CO_{2}$, and the coal by $C$.'],
      ['th', true, 'The thatched roof keeps the warmth $Q_{th}$ all night. Here $t$ is a day and $h$ an hour, $\\sum_h x_h$, $\\sum_t x_t$.'],
      ['st', true, 'A white line follows $K_{st}$, the stacked crates of the yard. Here $s$ is a step, $x_s$, $y_t$.'],
      ['pl', true, 'Each porch lantern map is $m_k^{(pl)}$, where $p$ and $l$ are two lamps, $x_p$, $x_l$.'],
      ['krb', false, 'The orchard gives $c_{orc}$ baskets. Let $c_{krb}$ be the baskets that hold $b$ berries at the spot $(k,r)$, where $k$ is the garden and $r$ is the row. We add up $\\sum_{kr} c_{krb}$. A kerbstone lies beside the path.'],
      ['BL', false, 'We compute $BL + CK$ with a long list for the brown loam, where $B$, $L$, $C$, $K$ are four tables.'],
      ['in', true, 'The in- and outflow of loaves is $W_{in}$ and $w_{de}$.'],
      ['in', false, 'The input is $x_{(i-1)n+1}, \\dots, x_{in}$.'],
      ['li', false, 'Here $\\kappa_{un}$ belongs to the unlit corner and $\\kappa_{li}$ to the lit corner.'],
      ['ma', false, 'A pot of mass $m$ rolls with speed-up $a$. The push on this mass is $ma$.'],
      ['gL', false, 'The green ladder gives $p + gL$, where $g$ and $L$ were measured.'],
      ['WR', false, 'A wet rope is not the same as a rope that gets wet: $WR - RW \\neq 0$.'],
      ['dr', false, 'Over the drying range we add up $\\int_0^4 r\\,dr$.'],
      // words, units and functions typed as letters
      ['al', true, 'So says A. Baker $et$ $al.$, 1999.'],
      ['al', false, 'The rod has the weight $al$, with $a$ and $l$; so says A. Baker $et$ $al.$, 1999.'],
      ['cr', true, 'We look at the critical slope $\\Bold{\\psi}_0^{cr}(t)$, with $c$ and $r$ alone in $c = 2r$.'],
      ['cr', false, 'The critical slope is $2^{cr} + (x)^{cr}$, with $c$ and $r$ alone in $c = 2r$.'],
      ['nm', false, 'The nested matrix $M_{nm}$ is small. The slit is 300 $\\mathrm{nm}$ wide, or $20nm$.'],
      ['ns', false, 'Each of the $n$ shelves holds $s$ jars, so a cook finds $\\frac{ns}{k}$ of them with $\\sum_{i=1}^{n} x_i$. The lid opens for 20 ns, 30 ns or $3\\,\\mathrm{ns}$.'],
      ['ms', false, 'The $m$ shelves with $s$ jars hold $ms$ jars. The lid opens for 4 ms, 5 ms, 6 ms and $3\\,\\mathrm{ms}$.'],
      ['ij', false, 'The inner joints have the width $w_{ij}$, and $3ij$.'],
      ['diag', true, 'The bed is $B = diag(b_1, b_2)$, with $d$, $i$, $a$ and $g$.'],
      ['Re', true, 'The tide is $b\\, Re \\oint f(w)\\, dw$ with a radius $R$ and $e = 3$, and $Im \\{ w \\}$.'],
      ['Re', false, 'The cost is $3 Re$ with a radius $R$ and $e = 3$.'],
      ['fo', true, 'We use the folding map $fo: A \\to B$, with $f$ and $o = 2$.'],
      ['II', true, 'The yards $I$ and $II$ are wide.'],
      ['II', false, 'The square is $3II_2$.'],
      ['fp', true, 'A false alarm is $x_{fp}$ and a positive one is $x_{tp}$, with $f$ and $p$.'],
      ['ir', true, 'The irrelevant part has $n_{ir}$ terms. An irrelevant one is small, and irrelevant ones are many, with $\\sum_i b_i$ and $r$.'],
      ['ir', false, 'The row has $n_{ir}$ terms, with $\\sum_i b_i$ and $r$.'],
      ['df', true, 'The degrees of freedom are $\\mathrm{df}_\\lambda$, and here $df = 4$.'],
      ['qs', true, 'The lawn has $\\mathbf{W}_{lawn}$, the gate has $\\mathbf{W}_{gate}$ and the rest $\\mathbf{W}_{qs}$.'],
      ['qs', false, 'The force $F_{eff}$ is effective, $F_{out}$ goes out, and $F_{\\mu\\nu}$ and $F_{qs}$ are of two places.'],
      ['TxtPool', true, 'The pooling stage $TxtPool$ feeds $g$.'],
      ['id', false, 'The row is $(z_{i1}, \\dots, z_{id})$, and each has the identity of a gate.'],
      ['cos', true, 'The height is $3(cos u_x + 2)$.'],
      ['mn', false, 'The mean is $M_{\\mathrm{mn}}$, and $K_{mn}$.'],
      ['ab', true, 'We write $x_{ab}$ for the apple basket (ab) of the day, with $ab$.'],
      // everyday words as an index, and what "the sign function" is
      ['or', true, 'The outer ring has the radius $r_{or}$ and the inner ring $r_{ir}$. Here $o$ is small.'],
      ['or', false, 'The product $x_{or} = x_o x_r$, where $o$ and $r$ are two rows.'],
      ['int', true, 'Let $W_{int}$ be the inside, with int the interior of a wall. Here $i$, $n$ and $t$ count, $x_i$, $x_n$, $x_t$.'],
      ['int', false, 'The places $x_{int}$ and $x_{ijt}$ are interesting.'],
      ['sng', true, 'We put $h = sng(x) |x|$, with $sng$ the sign function.'],
      ['sng', false, 'The number $sng$ is $s$ times $n$ times $g$.'],
      ['sm', true, 'The small bricks have the weight $w_{sm}$, with $s$ and $m$.'],
      ['fm', true, 'The stone weighs 3 GeV/$fm^{3}$.'],
      ['fm', false, 'The push is $fm^{3}$, with $f$ and $m$.'],
      ['th', false, 'The thermal part is $x_{th}$ beside $x_{ht}$, with $t$ and $h$.'],
      ['id', true, 'Of the identity we take $N^{id}(B)$, with $i$ and $d$.'],
      ['id', false, 'The identity holds: $e^{id} + 3id$, with $i$ and $d$.'],
      ['RH', true, 'This is the relative heat: \\begin{equation} RH = 3w, \\end{equation} where $R$ and $H$ are two rooms.'],
      ['CL', true, 'We leave out $m < 4$ at $95\\%CL$, with $C$ and $L$.'],
      ['CL', false, 'The rope costs $CL$, with $C$ and $L$.'],
    ]) eq(paper('evidence.tex', text).namesGiven().has(run), isName, `${run}: ${text}`);
    // what stays open is a question for the author: near the line, with words close by, and never what the text settles
    for (const [run, isOpen, text] of [
      ['LT', true, 'The Loaf-Tray group $LT_K(A)$ is large, where $L$ and $T$ are two rows, $L T L$, and $AT$, $LB$.'],
      ['WQ', false, 'The weight is $WQ_J(B)$, where $W$ and $Q$ are two rows.'],
      ['rb', false, 'Each rain barrel keeps its level $w_{rb}$ until Friday. The level $w_{\\mathrm{rb}}$ is high.'],
      ['ij', false, 'The inner joint is $x_{ij}$.'],
    ]) eq(paper('open.tex', text).namesInDoubt().has(run), isOpen, `open, ${run}: ${text}`);
    // in a text of some pages every other run is weighed: told, asked or left as letters; in a short one none is told by that alone
    const long = `${'The bakers weigh the dough and carry every loaf to the oven before the guests arrive. '.repeat(120)}\n\n${'We write $a$, $b$, $c$, $k_i$, $t$, $x$, $y_j$, $s$, $r_i$, $A$, $B$, $F_n$, $T$, $R$ and $S_k$; again $a+b$, $x+c$, $t-s$, $A+B$, $k+r$, $T-R$, $a b$, $x\\,t$. '.repeat(4)}\n\n`;
    const howTold = (source, run) => (source.namesGiven().has(run) ? 'name' : source.namesInDoubt().has(run) ? 'asked' : 'letters');
    for (const [run, how, text] of [
      ['LQ', 'name', 'The loaf quota $LQ_i$ is high, as the loaf quota $LQ_j$ of the LQ list is. The loaf quota $LQ_k$ falls.'],
      ['NN', 'asked', 'A neural network with $NN^\\theta$ tells the crust.'],
      ['Rd', 'asked', 'The reward $Rd(S,A)$ of a tray $S$ and an oven $A$.'],
      ['lk', 'asked', 'Its linking number is $lk(\\alpha,\\beta)$, and $lk(\\beta,\\gamma)=0$.'],
      ['th', 'name', 'The $n^{th}$ loaf and the $k^{th}$ oven.'],
      ['df', 'name', 'The test has $df=3$ degrees of freedom.'],
      ['zr', 'letters', 'The crumb grows with $zr^2$, where $z$ is the depth and $r$ the width; $r$ and $z$ are small.'],
      ['TX', 'letters', 'The tangent bundle $TX$ and $TY$ of $X$ and $Y$.'],
      ['Ax', 'letters', 'We have $Ax=b$ with $A$ and $x$.'],
      ['DEF', 'letters', 'The triangle $\\triangle DEF$ is a slice.'],
    ]) eq(howTold(paper('long.tex', `\\documentclass{article}\n\\begin{document}\n${long}${text}\n\\end{document}`), run), how, `weighed, ${run}: ${text}`);
    eq(howTold(paper('short.tex', 'The loaf quota $LQ_i$ is high.'), 'LQ') === 'name', true, 'a rule still tells it');
    // names whose letters all stand alone as well: a root system, a chain of spins, a pair in one \mathfrak
    for (const [run, isName, text] of [
      ['BC', true, 'The root systems $B_n$ and $BC_n$ have many roots, with $B$ and $C$.'],
      ['BC', false, 'The product $BC_n$ of $B$ and $C_n$.'],
      ['XXZ', true, 'The spins of the $XXZ$ chain with $X$ and $Z$ turn.'],
      ['XY', false, 'The spin turns. The $XY$ product of $X$ and $Y$.'],
      ['NN', true, 'The energy is $\\sqrt{s_{NN}} = 5$ GeV with $N$.'],
      ['NN', false, 'The entry $a_{NN}$ is the last, with $N$.'],
      ['dg', true, 'A dg category and dg algebras, all dg modules over $A$ form $D_{dg}(A)$ with $d$ and $g$.'],
      ['dg', false, 'The index $x_{dg}$ of day $d$ and gate $g$.'],
      ['iii', true, 'By point $iii)$ we are done.'],
      ['iii', false, 'The cube $iii$ of $i$.'],
      ['TMTSF', true, 'The salt $(TMTSF)_2PF_6$ with $T$.'],
      ['ABCDE', false, 'The word $ABCDE$ of five.'],
    ]) eq(paper('known.tex', text).namesGiven().has(run), isName, `known, ${run}: ${text}`);
    eq(['We take $\\mathfrak{ce}(x)$ and $d_{\\mathfrak{ce}}$.', 'We take $\\mathfrak{ce}$ and $\\mathfrak{ce}$ of two ideals $\\mathfrak{c}$, $\\mathfrak{e}$.'].map((text) => paper('frak.tex', text).isFacedName('frak', 'ce')), [true, false], 'a pair in fraktur');
    eq(['The space $\\mathbb{CP}^3$ and $\\mathbb{CP}^2$.', 'The space $\\mathbb{WB}$ of bakers, $\\mathbb{WB}_2$.', 'The ring $\\mathbb{ZQ}$.'].map((text, i) => paper('board.tex', text).isBoardPair(['CP', 'WB', 'ZQ'][i])), [false, true, false], 'capitals of one blackboard group');
    eq(paper('mixed.tex', 'We get $QxP(\\log x, \\log Q)$ with $Q$, $x$.').isWord('QxP'), false, 'three factors before a bracket of two');
    eq(paper('mixed.tex', 'The IoQ of two loaves is $IoQ(b_i, y_k) = \\frac{b_i}{y_k}$, and $IoQ$ is small, with $I$, $o$ and $Q$.').isWord('IoQ'), true, 'a name of the text before a bracket of two');
    // two places below a letter, whatever they spell
    for (const [run, isTwo, text] of [
      ['uv', true, 'The load $S_{uv}$ and $S_{\\mathrm{uu}}$ of a loaf, with $x_u$ and $x_v$.'],
      ['Ne', true, 'The cost $C_{Ne}$ and $C_{Ni}$ of a north oven, $C_N$, with $x_e$ and $x_i$.'],
      ['Ne', false, 'The neon $C_{Ne}$ and the nickel $C_{Ni}$ are rare.'],
      ['kr', true, 'The step is $W_{\\mathrm{kr}} = h_{\\mathrm{k}} - h_{\\mathrm{r}}$.'],
      ['kr', false, 'The crust is $W_{\\mathrm{kr}} = h_1 - h_2$.'],
      ['id', false, 'The load $S_{\\mathrm{id}}$ and $S_{ii}$ of a loaf, with $x_i$ and $x_d$.'],
    ]) eq(paper('two.tex', text).arePlaces(run), isTwo, `two places, ${run}: ${text}`);
    // a text made to be slow: three thousand different runs, each of which would be held against all others
    { const letter = (i) => 'abcdefghijklmnopqrstuvwxyz'[i % 26]; const many = Array.from({ length: 3000 }, (_, i) => `a loaf $${letter(i)}${letter(Math.floor(i / 26))}${letter(Math.floor(i / 676))}$ is`).join(' '); const slow = paper('slow.tex', `${long}${many}`); const from = Date.now(); slow.namesGiven(); eq(Date.now() - from < 2000, true, 'many runs are not weighed for a minute'); }
    // an old lone CR ends a line for TeX too
    { const own = paper('ends.tex', 'one\rtwo\r\nthree'); eq(own.lines(1).slice(1).map((l) => l.trim()).filter(Boolean).slice(-3).join('|').includes('two'), true, 'lines end at a lone CR'); }
    // the same in a paper where each of their letters stands alone too
    const apart = ' Here $a$, $b$, $r$, $u$, $n$, $W$, $T$, $h$, $o$ and $w$ are letters.';
    // a unit set upright behind a number names no product of the same two letters
    eq(['and $n + s = 9$', ''].map((more) => paper('shelves.tex', `There are $ns$ jars on the shelves ${more}. The lid opens for $3\\,\\mathrm{ns}$.`).isShortName('ns')), [false, true], 'n shelves with s jars');
    for (const [run, text] of [['rb', 'Each rain barrel keeps its level $w_{rb}$ until Friday.'], ['un', 'Here $\\kappa_{un}$ belongs to the unlit corner.'], ['WT', 'For a wooden trellis group we write $WT(k)$.'], ['ho', 'In the half-open greenhouse the warmth is $z_{ho}^{3}$.']]) eq(paper('apart.tex', text + apart).namesGiven().has(run), true, `${run} among its letters`);
    // names by their use: tr_l is t times r_l, and pr_j the projection
    const used = paper('used.tex', 'The trace $tr(A)$, $\\exp(tr_l)$, the time $t$, $r_l$. The projection $pr_j$. The standard deviation, $3 \\pm std$. For the unit $i$ and the day $d$, $q_{id}$, $x_i$, $y_d$, and the identity $id(x)$.');
    eq([used.isFactorWith('tr', 'l'), used.countsBoth('id'), used.isWord('pr'), used.isWord('std')], [true, true, true, true], 'names by their use');
    eq(['mossy', 'abbab'].map((run) => paper('brackets.tex', `If $has(${run})$ then we wait.`).isWord(run)), [true, false], 'a word in brackets that the text has not');
    // what an index is by its text: a word begun by it, first letters in its own sentence, or names beside it
    for (const [yes, no, text] of [
      ['st', '', 'The ring $R_{cris}$ is crystalline, crystalline indeed. A semistable brick, semistable walls. The ring $R_{st}$ is in $R_{cris}$.'],
      ['eq neq', '', 'The equilibrium. In equilibrium, out of equilibrium. $s_{eq}$, $s_{neq}$ and $s_{eq}(x)$.'],
      ['bh wt', '', 'The heat of the bottom hole is $P_{bh}$. The heat of the bottom hole grows with $P_{bh}$. The heat of the wall top is $P_{wt}$, near the wall top.'],
      ['bp', '', 'Take $C_{per} + C_{bp} + C_{sem}$. Here $C_{per}$, $C_{bp}$ and $C_{sem}$ are the perceptual, brick placing and semantic costs.'],
      ['', 'st', 'The points $s$, $t$ stand. $x_{st} = x_{ts}$, statistical, statistical, statistical $y_{st}$.'],
      ['', 'fp', 'For the first part take $x_{fp}$, $x_{fq}$ and $x_{pf}$.'],
      ['', 'sit', 'A situation, situations, the situation: $y_{sit} = y_{it}$ of $z_s$.'],
    ]) { const names = paper('below.tex', text).namesGiven(); eq([yes, no].map((all) => all.split(' ').filter((run) => run && names.has(run)).join(' ')), [yes, ''], `below by the text: ${text.slice(0, 40)}`); }
    eq([...paper('accents.tex', 'Der Schl\u00fcssel und der Schl\\"ussel, \u00e9nergie.').words()].join(' '), 'der,2 schlussel,2 und,1 energie,1', 'a word with an accent is one');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// ---- languages of passages
{
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'aldine-passages-'));
  try {
    fs.writeFileSync(path.join(dir, 'main.tex'), 'An \\foreignlanguage{ngerman}{alter {B}aum} and\n\\begin{french}\nun arbre\n\\end{french}\n% \\selectlanguage{spanish}\n\\textit{tree} \\selectlanguage{italian} albero\n');
    const passages = new Passages(new Source(dir, 'main.tex', ['', 'main.tex']), 'en-US', { streams: [] });
    const at = (line, column) => passages.languageOf({ file: 1, place: placeOf(line, column) });
    eq([at(1, 2), at(1, 32), at(1, 45), at(3, 3), at(6, 12), at(6, 45)], [null, 'de-DE', null, 'fr-FR', null, 'it-IT'], 'what the source says');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  eq([byScript('ไทย', 'en-US'), byScript('α', 'en-US'), byScript('λόγος', 'en-US'), byScript('λόγος', 'el-GR'), byScript('слово', 'en-US'), byScript('слово', 'ru-RU'), byScript('word', 'en-US')], ['th', null, 'el', null, 'und-Cyrl', null, null], 'what the letters say');
}

// ---- the writer's answer: the last whole one
{
  const { lastAnswer } = require(path.join(access, 'index.js'));
  eq(lastAnswer('\n{"ok":true,"n":1}\n\n{"ok":true,"n":2}\n').n, 2, 'the last one');
  eq(lastAnswer('\n{"ok":true,"n":1}\n\n{"ok":tr').n, 1, 'one cut off does not count');
  eq(lastAnswer('Killed\n'), null, 'none');
}

// ---- LuaTeX's font cache goes with a copy of the project and comes back
{
  const sandbox = require(path.join(access, '../sandbox.js'));
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'aldine-fonts-'));
  try {
    const [home, copy] = ['home', 'copy'].map((d) => path.join(tmp, d));
    const at = (dir, file) => path.join(dir, '.texmf-var-texlive', file);
    const put = (dir, file, text) => { fs.mkdirSync(path.dirname(at(dir, file)), { recursive: true }); fs.writeFileSync(at(dir, file), text); };
    const tex = { root: '/usr/local/texlive' };
    put(home, 'luatex-cache/a.lua', 'home');
    put(copy, 'luatex-cache/b.lua', 'copy');
    put(copy, 'luatex-cache/seed.1/c.lua', 'half');
    fs.writeFileSync(path.join(tmp, 'secret'), 'secret');
    fs.symlinkSync(path.join(tmp, 'secret'), at(copy, 'luatex-cache/link.lua'));
    fs.symlinkSync(tmp, at(copy, 'luatex-cache/folder'));
    sandbox.adopt({ state: { available: false }, tex, systemReads: [] });
    sandbox.carryFonts(copy, home);
    check(!fs.existsSync(at(home, 'luatex-cache/b.lua')), 'without the sandbox there is no cache of a project');
    sandbox.adopt({ state: { available: true }, tex, systemReads: [] });
    sandbox.carryFonts(home, copy);
    put(copy, 'luatex-cache/a.lua', 'changed');
    sandbox.carryFonts(copy, home);
    eq(fs.readdirSync(at(home, 'luatex-cache')).sort(), ['a.lua', 'b.lua'], 'what is new comes back; links and unfinished files stay');
    eq(fs.readFileSync(at(home, 'luatex-cache/a.lua'), 'utf8'), 'home', 'what is there stays');
    sandbox.carryFonts(path.join(tmp, 'nowhere'), home);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
console.log('compiler-accessible-web: ok');
