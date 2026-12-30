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
  check(/S<\/mi>[^]*<\/math>[^]{0,60}<span class="eq"><img src="data:image\/png;base64,eA==" width="30" height="20" alt=""><img src="data:image\/png;base64,eQ=="/.test(html), 'the pictures in an equation are seen below it');
}
{
  const kinds = (paper) => [...pageOf(madeOf(paper)).matchAll(/<mtable class="([^"]*)"/g)].map((m) => m[1]).join();
  eq(kinds('notations'), 'lines signs,lines signs', 'the signs of an eqnarray have a column of their own');
  eq(kinds('pictures-in-equations'), 'lines', 'those of an align stand with what follows them');
}
check(/<h2[^>]*>Part I Water/.test(pageOf(madeOf('book'))), 'the parts of a book, as high as its title in the PDF, stand below it');

// ---- what the elements become
{
  const html = pageOf(madeOf('tables'));
  check(/<th scope="col"/.test(html) && /<thead>/.test(html), 'a table has its heads');
  check(/colspan="\d/.test(html), 'cells over several columns stay so');
  const lists = pageOf(madeOf('lists'));
  check(/<ul>\s*<li>/.test(lists) && /<ol class="labelled" role="list">/.test(lists), 'lists with bullets, and with labels of their own');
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
    const products = paper('products.tex', 'One UV, two UV. $UV = VU$, $U = V$, $g_{ab} = 1$, $T_{kq} = v_k$, $xz = 1$, $x = z$, $h_{mo} = h_{om}$, $f\\,dt = 0$, $dt = 1$, $dt$, $wq = qw$, $wq$, $wq$, $e^{ru}$');
    eq(['UV', 'ab', 'kq', 'xz', 'mo', 'om', 'dt', 'wq', 'ru'].filter((word) => products.namesGiven().has(word)), [], 'products and places stay letters');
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
