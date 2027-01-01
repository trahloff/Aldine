/**
 * The second reading of an accessible PDF (apps/compiler/access/audit.js): it
 * has nothing to say about the made-up papers of fixtures/accessible, and
 * finds faults put into them one at a time. Needs no TeX.
 */
import fs from 'node:fs';
import os from 'node:os';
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
/** Breaks what finish() made before the rest of the writer sees it. */
let harm = null;
finishing.finish = (builder, placed, pdf) => { const made = finish(builder, placed, pdf); harm?.(made); last = { builder, placed, ...made }; return made; };
const { tag, givenAway } = require(path.join(access, 'tag.js'));
const { audit } = require(path.join(access, 'audit.js'));
const { each, block, leaf, piecesOf, textOf, wordsOf } = require(path.join(access, 'elements.js'));

const papers = path.join(here, 'fixtures/accessible');
const made = {};
const write = (name) => tag({ pdf: fs.readFileSync(path.join(papers, name, 'main.pdf')), record: fs.readFileSync(path.join(papers, name, 'main.record')), dir: path.join(papers, name), rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null, told: 'en' });
for (const name of fs.readdirSync(papers).filter((d) => fs.existsSync(path.join(papers, d, 'main.record')))) {
  // the meant-… papers have on purpose what looks like a fault: notes beside the text, columns side by side, verse, code, words said twice
  write(name);
  made[name] = last;
}
const notesOf = (name, aux = null) => {
  const { doc, title, links, placed, builder } = made[name];
  return audit({ doc, title, links, placed, record: builder.record, at: builder.tree.at, aux, dir: aux && path.dirname(aux), wordsOfForm: builder.wordsOfForm, lines: (file) => builder.source.lines(file) });
};
// LaTeX prints nothing for a × typed as itself: its author has to know
const LEFT_OUT = { 'signs-typed-as-they-are': [['unprinted', '×', '\\times'], ['unprinted', '±', '\\pm'], ['unprinted', '°', '^\\circ'], ['unprinted', '÷', '\\div']], 'what-the-author-is-told': [['unprinted', '×', '\\times'], ['unprinted', '±', '\\pm'], ['unprinted', '×', '\\times']] };
for (const name of Object.keys(made)) eq(notesOf(name).map((n) => (n.check === 'unprinted' ? [n.check, n.sign, n.command] : `${n.check}: ${n.text}`)), LEFT_OUT[name] || [], `${name}: nothing to say`);

const find = (name, test) => { let hit = null; each(made[name].doc, (x, siblings) => { if (!hit && test(x)) hit = { x, siblings }; }); check(hit, `${name} has what the test breaks`); return hit; };
/** Changes a paper, asks for the notes, and changes it back. */
function broken(name, checks, change, message, aux = null) {
  const undo = change();
  const notes = notesOf(name, aux);
  undo();
  eq([...new Set(notes.map((n) => n.check))], checks, message);
  check(notes.every((n) => n.text && !/undefined|NaN/.test(n.text) && n.page > 0), `${message}: said in words, with its page`);
}
const put = (object, more) => { const old = Object.fromEntries(Object.keys(more).map((k) => [k, object[k]])); Object.assign(object, more); return () => Object.assign(object, old); };
const list = (kids, change) => { const old = [...kids]; change(kids); return () => { kids.splice(0, kids.length, ...old); }; };

// ---- nothing of a page is left out in silence
const without = (name, test) => () => { const { x, siblings } = find(name, test); return list(siblings, (kids) => kids.splice(kids.indexOf(x), 1)); };
broken('sheets-several', ['lost'], without('sheets-several', (x) => x.role === 'Figure' && / wheels /.test(x.described || x.alt || '')), 'a page of another PDF that no element has, the only one with these words');
eq(notesOf('sheets-several'), [], 'the pages the author made artifacts are left out as asked');
broken('meant-heads', ['lost'], without('meant-heads', (x) => x.notice && /^Sent to the Journal/.test(textOf(x))), 'a sentence at the top of one page');
broken('notice-lines', ['lost'], without('notice-lines', (x) => x.notice && /^This is what the millers/.test(textOf(x))), 'more words at the edge than a head has');

// ---- formulas
broken('script-of-pslatex', ['faces'], () => { const { x } = find('script-of-pslatex', (y) => y.role === 'Formula' && y.tree?.text === '𝒢'); return put(x.tree, { text: 'G', strangeFont: 'strangescript' }); }, 'a letter in two fonts, one of them with a name nobody knows');
const formula = (name, pattern, by) => () => { const { x } = find(name, (y) => y.role === 'Formula' && pattern.test(y.mathml || '')); return put(x, { mathml: x.mathml.replace(pattern, by) }); };
broken('formulas', ['letters'], () => { const { x } = find('formulas', (y) => y.role === 'Formula' && / over b /.test(y.alt)); return put(x, { mathml: x.mathml.replace('<mi>b</mi>', '<mi></mi>'), alt: x.alt.replace(' over b ', ' over ') }); }, 'a letter of a formula is told in no way');
broken('formulas', ['spoken'], formula('formulas', /<mi>b<\/mi>/, ''), 'the words have a letter the MathML does not have');
broken('formulas', ['spoken'], () => { const { x } = find('formulas', (y) => y.alt === 'x is not equal to y'); return put(x, { alt: 'y is not equal to x' }); }, 'the words have another order than the MathML');
broken('notations', ['scripts'], formula('notations', /^(<math[^>]*>)<msub>(<mi>.<\/mi><m.>.<\/m.>)<\/msub>/u, '$1<msup>$2</msup>'), 'a lowered letter is told as raised');
broken('notations', ['letters'], formula('notations', /<mo[^>]*>≈<\/mo>/, '<mo>≥</mo>'), 'another sign than the page has');
// a name every object of JavaScript has
eq(['constructor'].map((word) => { const { x } = find('formulas', (y) => y.alt === 'x is not equal to y'); const undo = put(x, { alt: `${x.alt} ${word}`, mathml: x.mathml.replace('</mrow></math>', `<mtext>${word}</mtext></mrow></math>`) }); const n = notesOf('formulas'); undo(); return n; }), [[]], 'words of a formula are no keys');
broken('formulas', ['signs'], () => { const { x } = find('formulas', (y) => y.role === 'Formula'); return put(x, { alt: 'x \ufffd y' }); }, 'a sign nobody can name');
broken('formulas', ['unnamed', 'dash'], () => { const { x } = find('formulas', (y) => y.role === 'Formula'); return put(x, { alt: '16 \u02d8 72', tex: '16–72$', mathml: x.mathml.replace(/^(<math[^>]*>).*(<.math>)$/s, '$1<mrow><mn>16</mn><mo>˘</mo><mn>72</mn></mrow>$2') }); }, 'a dash that prints as an accent');

// ---- headings
broken('headings-not-set', ['headless'], () => put(find('headings-not-set', (y) => y.role === 'H2' && textOf(y) === 'Wäter.').x, { role: 'P' }), 'the words of a heading are told as a paragraph; one that LaTeX did not set is none');

// ---- words the second typeset does not have
{
  const stream = { page: {} };
  let i = 0;
  const piece = (text, isLost = false) => ({ i: i++, kind: 'G', text, stream, isLost, width: 1 });
  const page = [...'bake'].map((c) => piece(c)).concat(piece('-', true), piece('r'), piece('s'));
  const away = (...parts) => givenAway(page, new Map(page.map((p) => [p, true])), parts.map((pieces) => block('P', [leaf(pieces)]))).map((x) => x.text);
  eq(away(page), [], 'what is read where the page has it needs no look');
  eq(away([page[4], ...page.slice(0, 4), ...page.slice(5)]), ['-'], 'what is read in another place does');
  eq(away(page.slice(0, 5), page.slice(5)), ['-'], 'and what may belong to the next paragraph');
}

// ---- tables
const table = () => find('tables', (y) => y.role === 'Table').x;
broken('tables', ['cells'], () => list(table().kids[1].kids, (k) => k.push(...k.splice(1, 1))), 'two cells of a row are swapped');
broken('tables', ['cells', 'uneven'], () => list(table().kids, (k) => k.push(...k.splice(2, 1))), 'a row stands in another place');
broken('tables', ['head'], () => { const undo = table().kids.slice(0, 2).flatMap((r) => r.kids).map((c) => put(c, { role: 'TD', scope: undefined })); return () => undo.forEach((u) => u()); }, 'the head is told as cells');

broken('rows-of-crosses', ['marks'], () => {
  const undo = find('rows-of-crosses', (y) => y.role === 'Table').x.kids[1].kids.slice(1).flatMap((c) => [...piecesOf(c).map((p) => put(p, { running: true })), put(c, { kids: [] })]);
  return () => undo.reverse().forEach((u) => u());
}, 'a row of crosses is taken for a line of signs');

// ---- headings, captions, items, notes, words
const words = (x) => textOf(x).split(' ').length;
broken('sections', ['cut', 'cutoff'], () => {
  const { x, siblings } = find('sections', (y) => /^H/.test(y.role) && /\p{L}{4}$/u.test(textOf(y)));
  const { pieces } = x.kids.at(-1);
  const undo = [put(x.kids.at(-1), { pieces: pieces.slice(0, -3) }), list(siblings, (k) => k.splice(k.indexOf(x) + 1, 0, block('P', [leaf(pieces.slice(-3))])))];
  return () => undo.reverse().forEach((u) => u());
}, 'a heading ends in the middle of a word');
broken('sections', ['headless'], () => put(find('sections', (y) => /^H[3-6]$/.test(y.role)).x, { role: 'P' }), 'a heading is told as text');
broken('tables', ['notes'], () => put(find('tables', (y) => !!y.note).x, { note: undefined }), 'a footnote without its mark');
broken('plots-in-arguments', ['drawing'], () => {
  const { x } = find('plots-in-arguments', (y) => y.role === 'Figure');
  const undo = [...piecesOf(x).filter((p) => p.kind === 'W').map((p) => put(p, { running: true })), put(x, { role: 'P', alt: undefined, kids: [leaf(piecesOf(x).filter((p) => p.kind === 'G'))] })];
  return () => undo.reverse().forEach((u) => u());
}, 'a plot is told by its labels');
broken('noted-headings', ['swallowed'], () => {
  const { x: note, siblings } = find('noted-headings', (y) => y.role === 'Note');
  const next = siblings[siblings.indexOf(note) + 1];
  const undo = [put(note, { kids: [...note.kids, ...next.kids] }), list(siblings, (k) => k.splice(k.indexOf(next), 1))];
  return () => undo.reverse().forEach((u) => u());
}, 'the text behind a footnote is told inside it');
broken('sections', ['twice'], () => { const { x, siblings } = find('sections', (y) => y.role === 'P' && words(y) > 4); return list(siblings, (k) => k.push({ ...x })); }, 'a paragraph is read twice');

// ---- a formula that lost a value is told to the author, not only to those who mend the writer
harm = ({ doc }) => each(doc, (x) => { if (x.role === 'Formula' && / over b /.test(x.alt)) Object.assign(x, { alt: x.alt.replace(' over b ', ' over '), mathml: x.mathml.replace('<mi>b</mi>', '') }); });
{
  const { report } = write('formulas');
  harm = null;
  check(report.notes.some((n) => /^A formula shows "b" on the page, but is told without it$/.test(n.text) && n.page > 0), 'the author reads what the formula lost');
  write('formulas');
  made.formulas = last;
}

broken('todonotes', ['drawing'], () => {
  const { x, siblings } = find('todonotes', (y) => y.role === 'Figure' && /elm/.test(wordsOf(piecesOf(y).filter((p) => p.text))));
  return list(siblings, (k) => k.splice(k.indexOf(x), 1, block('P', [leaf(piecesOf(x).filter((p) => p.kind === 'G'))])));
}, 'a drawing is told as text');

// pages of another PDF, put in
const noSheet = without('sheets', (y) => y.role === 'Figure' && /^A page/.test(y.alt));
broken('sheets', ['lost'], noSheet, 'a page put in is not told');
broken('sheets', ['page'], () => { const undo = [noSheet(), put(made.sheets.builder, { wordsOfForm: () => '' })]; return () => undo.forEach((u) => u()); }, 'a page put in that has no words, as a scan');
broken('margin', ['lost'], () => {
  const { x, siblings } = find('margin', (y) => y.role === 'P' && /^Blades are many/.test(textOf(y)));
  const { pieces } = made.margin.placed;
  const undo = [list(siblings, (k) => k.splice(k.indexOf(x), 1)), ...pieces.filter((p) => piecesOf(x).includes(p)).map((p) => put(p, { repeated: true }))];
  return () => undo.reverse().forEach((u) => u());
}, 'a line of words is left out as if it were a head');
broken('notice-lines', ['lost'], () => {
  const { x, siblings } = find('notice-lines', (y) => /^This is what the millers/.test(textOf(y)) && y.role === 'P');
  const undo = [list(siblings, (k) => k.splice(k.indexOf(x), 1)), ...piecesOf(x).map((p) => put(p, { running: true }))];
  return () => undo.reverse().forEach((u) => u());
}, 'a notice at the foot of one page is taken for a foot');

// ---- what LaTeX has noted
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-audit-'));
const aux = path.join(folder, 'main.aux');
const { x: caption } = find('tables', (y) => y.role === 'Caption');
eq(textOf(caption), 'Table 1: Sacks by month', 'the caption the test breaks');
fs.writeFileSync(aux, '\\relax \n\\@writefile{lot}{\\contentsline {table}{\\numberline {1}{\\ignorespaces Sacks by month}}{1}{}\\protected@file@percent }\n\\@writefile{lot}{\\contentsline {table}{\\numberline {2}{\\ignorespaces A short form nobody reads}}{1}{}}\n\\newlabel{a}{{1');
eq(notesOf('tables', aux), [], 'a list that agrees, a line that is cut off and a short form say nothing');
{
  const toc = path.join(folder, 'toc.aux');
  const line = (kind, number, words) => `\\@writefile{toc}{\\contentsline {${kind}}{${number && `\\numberline {${number}}`}${words}}{1}{}\\protected@file@percent }\n`;
  fs.writeFileSync(toc, `\\relax \n${line('subsection', '1.1', 'Wheels')}${line('paragraph', '', 'Water.')}${line('paragraph', '', 'Funding')}${line('paragraph', '', 'Interests')}`);
  eq(notesOf('authors-marked-in-one-way', toc), [], 'a \\paragraph below \\section*{Declarations}, which no list has, stands on another level than one below a \\subsection');
  const { x } = find('authors-marked-in-one-way', (y) => /^H/.test(y.role) && /^Interests/.test(textOf(y)));
  broken('authors-marked-in-one-way', ['levels'], () => put(x, { role: 'H4' }), 'but two there are on the same', toc);
}
broken('tables', ['caption'], () => put(caption, { role: 'P' }), 'a caption is told as ordinary text', aux);
fs.rmSync(folder, { recursive: true });
eq(piecesOf(caption).length > 5, true, 'the paper is as it was');
console.log('compiler-accessible-audit: ok');
