/**
 * What the author is told (notes.js): only what is true, each thing once with
 * all its places, and what to do about it. A false note sends people to look
 * for faults that are none. Needs no TeX: the fixtures hold PDF and record.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const access = path.resolve(here, '../../compiler/access');
const { tag } = require(path.join(access, 'tag.js'));
const { notesFor, mendOf } = require(path.join(access, 'notes.js'));
const { lostNotes } = require(path.join(access, 'index.js'));
const { linksToNothing, safeAddress } = require(path.join(access, 'targets.js'));
const { Pdf, Str, Name } = require(path.join(access, 'pdf.js'));
const { isEnglish } = require(path.join(access, 'languages.js'));

const write = (name, change = (s) => s) => {
  const dir = path.join(here, 'fixtures/accessible', name);
  return tag({ pdf: fs.readFileSync(path.join(dir, 'main.pdf')), record: change(fs.readFileSync(path.join(dir, 'main.record'))), dir, rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
};

// ---- nothing that is not so
eq([write('nothing-to-tell-the-author').report.notes, write('nothing-to-tell-the-author').report.doubts], [[], []],
  '<< read as ≪, a star that the class sets in another font below, a listing that floats, \\section{} in an appendix, a sum in bold and a \\title with a logo are no faults');
for (const name of ['copies', 'meant-columns', 'items-of-tasks', 'code-over-the-page', 'blocks']) {
  const { notes, doubts } = write(name).report;
  eq([notes.filter((n) => n.kind === 'order'), doubts.some((d) => d.check === 'place')], [[], true], `${name}: what is read where it belongs is for those who mend the writer`);
}

// ---- each thing once, with its places and with what to do
{
  const { notes } = write('what-the-author-is-told').report;
  eq(notes.map((n) => [n.kind, n.open, n.text, n.mend, n.places?.map((p) => p.line) ?? n.line]), [
    ['table', true, 'Tables 1 and 2 are pictures, so nobody can go through their rows and columns with a screen reader', 'Type them as tables, or say all that they hold in their descriptions', [8, 9]],
    ['advice', false, 'Tables 4 and 5 have numbers in bold, and nothing says what that means, as the caption of another table does. Say it in each caption: then a listener hears it', '', [17, 19]],
    ['advice', false, 'The captions of Figures 1 and 3 tell parts of the pictures apart by colour. Not everyone sees colours: if nothing else tells them apart, add a pattern, a marker or a label to each', '', [10, 12]],
    ['glyph', true, 'The signs × and ± stand in formulas of the source, but not on the page: LaTeX does not print them there when they are typed directly', 'Write \\times and \\pm instead', 33],
  ], 'tables that are pictures, numbers in bold that nobody explains but not those of a sum, colours alone but not beside "dashed", signs that LaTeX leaves out');
  const { notes: [heads] } = { notes: write('table-said').report.notes };
  eq([heads.text, heads.mend, heads.open], ['2 tables have no header row that was recognised', 'Write in a comment line above each what it has: % !header = first row where that row names the columns, % !header = none where it has none', true], 'tables without a head');
}
const at = (line, more) => ({ kind: 'unsure', file: 'main.tex', line, page: 1, ...more });
const told = (...rows) => notesFor(rows).map((n) => [n.text, n.mend, n.places?.length ?? 1]);
const OURS = 'That is a fault in Aldine, not in your source. Read this place in the PDF before you share it';
eq(told(at(3, { check: 'letters', text: 'A formula shows "b" on the page, but is told without it' }), at(9, { check: 'letters', text: 'A formula shows "c" on the page, but is told without it' }), at(9, { check: 'twice', text: '"rye" is read twice' })), [
  ['A formula shows "b" on the page, but is told without it. Something like it was found at another place', OURS, 2], ['"rye" is read twice', OURS, 1],
], 'doubts of one kind are one');
eq(told(...[4, 5, 6].map((line) => at(line, { same: 'away', text: `"word ${line}" was not found in the second typeset and is read with the words beside it` }))), [
  ['Words at 3 places were not found in the second typeset and are read with the words beside them, the first "word 4"', OURS, 3],
], 'words that the second typeset lacks');
eq(told(...['a.pdf', 'b.pdf', 'a.pdf'].map((name, i) => at(i + 1, { kind: 'glyph', same: 'drawnglyph', name, text: 'A figure shows a character' }))), [
  ['2 figures (a.pdf and b.pdf) show characters that their fonts do not have, so an empty box or nothing stands there', 'Export the pictures again with a font that has them', 3],
], 'a picture that is put in twice is exported once');
eq(told(...[2, 7].map((n) => at(n, { kind: 'advice', same: 'marks caption bold', name: `Table ${n}`, text: `The caption of Table ${n} says that bold marks something. A listener does not hear that` }))), [
  ['The captions of Tables 2 and 7 say that bold marks something. A listener does not hear that', '', 2],
], 'captions that say the same');
eq(notesFor([at(1, { kind: 'language', text: 'One' }), at(2, { kind: 'language', text: 'Two' })]).length, 2, 'notes that have nothing in common stay apart');

// ---- what to do, where the note does not say it
for (const [kind, text, start] of [
  ['title', 'The source has no \\title', 'Name the paper with \\title'], ['title', 'The title was not recognised on the first page', 'Print it with \\maketitle'],
  ['title', 'The source has no \\title, so the PDF is named after the largest text there: "Mills"', 'If that is wrong'],
  ['glyph', 'The font cmr10 does not have "—", so it is missing from the page', 'Write dashes as --'], ['glyph', 'The font cmr10 does not have "ő", so it is missing from the page', 'Use a font that has it'],
  ['errors', 'The document has an error. First error: x', 'Correct it'], ['errors', 'The document has 2 errors. First error: x', 'Correct them'],
  ['drawing', 'Package axodraw draws in PostScript', ''], ['drawing', '3 drawings in the text have no words', 'If one says something'],
  ['unsure', 'Two paragraphs are read as one here', 'If \\\\ stands between them'], ['unsure', 'A formula holds the sign ⟐, for which there are no words here', 'Say in the text'],
  ['unsure', 'A dash typed between dollar signs prints as another sign here. Close the formula before the dash', ''], ['brand new', 'Something else', ''],
]) check(start ? mendOf({ kind, text }).startsWith(start) : mendOf({ kind, text }) === '', `${kind}: what to do about "${text}"`);

// ---- names that LaTeX did not find
{
  const warning = (what, key) => `LaTeX Warning: ${what} \`${key}' on page 1 undefined on input\nline 4.\n`;
  const [source, label] = lostNotes(undefined, ['rye', 'oats', 'rye', 'bran', 'corn', 'hay'].map((k) => warning('Citation', k)).join('') + warning('Reference', 'fig:mill'));
  eq([source.text, label.text], ['5 sources that are cited are not in the list, so the page shows a question mark for them: rye, oats, bran and 2 more', 'A reference leads to nothing, so the page shows question marks for it: fig:mill'], 'citations and references that lead nowhere');
  eq(lostNotes({ message: "BibTeX: I couldn't open style file mill.bst" }, warning('Citation', 'rye')).map((n) => n.text), ['One source that is cited is not in the list, so the page shows a question mark for it. BibTeX could not find mill.bst. Add it to the project or choose another \\bibliographystyle'], 'the error of BibTeX says why');
  eq(lostNotes({ message: 'BibTeX: x' }, ''), [], 'an error that nobody sees is none');
  eq(lostNotes(undefined, "LaTeX Warning: Citation `rye' undefined on input line 9.\n"), [], 'nor is what \\nocite does not find');
}

// ---- a caption typed in the table, and marks told in one way
eq(write('captions-typed-in-tables').outline.match(/^ +Caption: .{0,20}/gm).map((l) => l.trim().slice(9)), ['Table 1: Sacks of ry', 'Table 2: Sacks of ry', 'TABLE III. SACKS OF', 'Table 4: Sacks over', 'Table 2: The true on', 'Table 6: Sacks and g', 'Table 7: What the wo'],
  'a first row over the whole width with the name of a table is its caption, but not in the middle, nor where there is another');
{
  const { outline } = write('authors-marked-in-one-way');
  eq(outline.match(/alt=mark .*/g), ['alt=mark 1, 2, star', 'alt=mark 2', 'alt=mark 1, star'], 'a number is a mark at each author when it is one beside a star; the star in a later table leads to no author');
  check(outline.indexOf('Note: ∗ Corresponding') < outline.indexOf('H2: 1 Rates') && outline.match(/alt=10 to the minus 3/g).length === 2, 'the note of an author stays with the authors; a power of ten in a heading and behind a blank');
}

// ---- names of rows from below, and what a link to a note is called
{
  const { outline, pdf } = write('names-counted-too-far');
  eq(outline.match(/TH \[1x\d\]: \w+/g), ['TH [1x3]: North', 'TH [1x4]: South', 'TH [1x2]: West', 'TH [1x2]: North', 'TH [1x3]: South'], 'a \\multirow that reaches up too far ends below a line, or below the name of the group above');
  check(outline.includes('alt=10 to the minus 3'), 'what is raised twice in a caption is no line of its own');
  eq(write('one-name-at-the-top').outline.match(/T[HD] \[1x\d\]: \w+/g), ['TH [1x4]: North', 'TH [1x3]: South'], 'the only name of a table, in its first row, is the name of all rows, but not where numbers follow it');
  const { outline: short } = write('a-table-behind-the-title');
  eq([short.match(/^ *Table$/gm).length, /^P: Ada Example/m.test(short), /^P: Cara Oar/m.test(short)], [2, true, true], 'a paper without headings: its tables right behind the title are tables, the people of \\author and below it are not');
  const file = new Pdf(pdf);
  const names = file.pages().flatMap((p) => file.get(p.dict.get('Annots')) || []).map((a) => file.get(file.get(a).get('Contents')).bytes.toString('latin1').replace(/[^ -~]/g, ''));
  check(names.includes('Link: note 1'), 'a note is no source');
}

// ---- heads of two rows
{
  const rows = write('second-rows-of-heads').outline.split(/^ *Table$/m).slice(1).map((t) => t.split(/^ *TR$/m).slice(1));
  const heads = rows.map((table) => table.map((r) => (/^ *TD/m.test(r) || (r.match(/^ *TH/gm) || []).length < 2 ? 0 : 1)).join(''));
  eq(heads, ['11000', '110000', '01100', '11001100', '1100001100' + '00', '10' + '0000', '1000', '1000'], 'the names below spans are heads with no line under them, also in the middle of a table, but not yes | no nor closed | closed');
  check(/TH: Water/.test(rows[5].join('')), 'a group of one row has its name among groups of two');
  const { outline } = write('long-table-continued');
  eq([outline.match(/Weight/g).length, /ontinued/.test(outline), outline.match(/^ *TR$/gm).length], [2, false, 71], 'the head of the later pages, two rows below "Table 1 (continued)", is told once');
  eq(write('number-above-the-words').outline.match(/Caption: .*/g), ['Caption: TABLE 2 Fruit weights per hill', 'Caption: TABLE 3 Fruit weights per vale', 'Caption: Table 2: With a caption of its own.'], 'a number over the whole table and the words below it are its caption, where it has no other');
}

check(/TH \[2x1\]: Mean of all/.test(write('many-groups-and-a-mean').outline), 'five names in seventeen rows name all of them, four times four by \\multirow');
eq(write('marks-of-notes-in-rows').outline.match(/Formula alt=.*/g).slice(0, 4), ['c equals d, equation (1); e equals f, equation (2)', 'a equals b plus c', 'g equals h', 'k equals l, equation (3); m equals n, equation (4)'].map((w) => `Formula alt=${w}`), 'the mark of a note in align, which is set twice, is no number of the formula');

// ---- names in the second and third column
{
  const rows = write('names-in-three-columns').outline.split(/^ *TR$/m).slice(3).map((r) => (r.match(/^ *TH(?: \[[^\]]*\])?:.*/gm) || []).map((c) => c.replace(/^ *TH(?: \[[^\]]*\])?: /, '')).join(' | '));
  eq(rows, ['Anna | Anna', 'Bert | Bert', 'Anna | Press', 'Bert', 'Both | Press', 'Bert full', 'Bert half', 'Anna sorted', 'All', '/ (none) | Press | All'], 'the same name in each group, and a slash where there is none');
}

// ---- places called by raised letters
eq(['places-by-raised-letters', 'places-in-one-line'].map((name) => write(name).outline.match(/^P: .*/gm).slice(0, 4)), [
  ['P: Jonas Fuller a,c,\u2217, Nils Kameson b', 'P: a Department of Mills', 'P: b Rope Laboratory', 'P: c School of Lamps, Norland'],
  ['P: Ada Oar a, Bert Weir b, and Cara Reed a', 'P: a Laboratory of Mills, Vale, USA, b School of Rope, France', 'P: November 14, 2023', 'P: Abstract. The well stands by the sack and is closed.'],
], 'the letter in front of a place is no word that goes on, the one behind a name no article, and the comma stays before the next place');

// ---- links that open nothing
{
  const pdf = new Pdf(fs.readFileSync(path.join(here, 'fixtures/accessible/lists/main.pdf')));
  const link = (address) => ({ role: 'Link', kids: [], links: [{ annotation: new Map([['A', new Map([['S', new Name('URI')], ['URI', new Str(Buffer.from(address), false)]])]]) }] });
  const typed = new Map([['ada@example.org', 3], ['mills.example.org/rye', 4], ['example.org/oats', 5], ['https://example.org', 6], ['main.pdf', 7]]);
  const notes = notesFor(linksToNothing([...typed.keys(), 'bert@example.org'].map(link), pdf, (a) => (typed.has(a) ? { line: typed.get(a) } : null)).map((n) => ({ ...n, file: 'main.tex', line: n.event.line, page: 1 })));
  eq(notes.map((n) => [n.open, n.text, n.mend, n.places.map((p) => p.line)]), [[false, '3 links may open nothing in the PDF, because their addresses lack mailto: or https://', 'Write \\href{mailto:name@example.org}{…} and \\url{https://…}', [3, 4, 5]]], 'an address without its kind, but not a file, nor what a class made of an \\email');
  eq(['ada@example.org', 'example.org/oats', 'main.pdf', 'user:word@example.org'].map(safeAddress), ['mailto:ada@example.org', 'https://example.org/oats', null, null], 'the web page puts them right');
}

// ---- a page keeps its look without the link that stands on it
{
  const pdf = new Pdf(write('links-without-words').pdf);
  const drawn = pdf.pages().flatMap((p) => { const all = pdf.get(p.dict.get('Contents')); return (Array.isArray(all) ? all : [all]).map((s) => pdf.data(pdf.get(s)).toString('latin1')); }).join('\n');
  eq(drawn.match(/\/Artifact BMC\nq 1 0 0 RG 1 w [\d. ]+ re S Q\nEMC/g)?.length, 1, 'the red frame of a link in the repeated head of a table is drawn, or the whole paper would be refused');
  const { StructureWriter } = require(path.join(access, 'structure.js'));
  const frame = (more) => StructureWriter.prototype.frameOf.call({ pdf: { get: (v) => v } }, { annotation: new Map(Object.entries({ Rect: [10, 20, 30, 40], C: [1, 0, 0], ...more })) });
  const style = (S, more = {}) => ({ BS: new Map(Object.entries({ S: new Name(S), W: 1, ...more })) });
  eq([frame({ Border: [0, 0, 2, [3, 2]] }), frame(style('D', { D: [3, 2], W: 2 }))].map((s) => s.split('\n')[1]), Array(2).fill('q 1 0 0 RG 2 w [3 2] 0 d 11 21 18 18 re S Q'), 'a frame of dashes, by both ways to ask for one');
  eq([frame({ Border: [0, 0, 0] }), frame({ C: [] }), frame(style('S', { W: 0 }))], ['', '', ''], 'no frame, nothing to draw');
  eq([frame(style('U')), frame(style('B')), frame({ Border: [5, 5, 1] }), frame({ AP: new Map() })], [null, null, null, null], 'a line below, a raised edge, round corners and a look of its own differ from program to program: the link stays');
}

// ---- English in few words
eq(['The mills are compared. We say who turns which of them. Anna Miller, May 2030', 'Haven er stille om vinteren, og fuglene sover ikke i huset. Det er koldt', 'Rye 12 Oats 14', 'Die Mühle steht am Fluss und mahlt'].map(isEnglish), [true, false, false, false], 'a short text says that it is English by two words that only English has');

console.log('compiler-accessible-report: ok');
