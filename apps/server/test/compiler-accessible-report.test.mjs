/**
 * What the author is told (notes.js): only what is true, each thing once with
 * all its places, and what to do about it. A false note sends people to look
 * for faults that are none. Needs no TeX: the fixtures hold PDF and record.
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
const { tag } = require(path.join(access, 'tag.js'));
const { notesFor, mendOf, isWhole } = require(path.join(access, 'notes.js'));
const { lostNotes, notesOfTypeset } = require(path.join(access, 'index.js'));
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

// ---- the label PDF/UA-1 stands only in a file in which nothing was found that it lacks
{
  const from = path.join(here, 'fixtures/accessible/ieee');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'label-'));
  const typed = fs.readFileSync(path.join(from, 'main.tex'), 'utf8');
  const made = (tex, more = {}) => {
    fs.writeFileSync(path.join(dir, 'main.tex'), tex);
    return tag({ pdf: fs.readFileSync(path.join(from, 'main.pdf')), record: fs.readFileSync(path.join(from, 'main.record')), dir, rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null, ...more });
  };
  const labelOf = ({ pdf, report }) => {
    const file = new Pdf(pdf);
    return [/<pdfuaid:part>1</.test(file.data(file.get(file.root().get('Metadata'))).toString()), report.standard];
  };
  const bare = made(typed);
  eq([bare.report.figures.length, ...labelOf(bare)], [1, false, null], 'a figure without a description: no label');
  const described = typed.replace('{example-image-a}', '[alt={A bird in the morning.}]{example-image-a}').replace('][alt', ',alt');
  const whole = made(described);
  eq([whole.report.figures.length, ...labelOf(whole)], [0, true, 'PDF/UA-1'], 'made again with one: the label is there');
  eq(labelOf(made(described, { hasOpen: true })), [false, null], 'not where the typeset leaves something to do');
  fs.rmSync(dir, { recursive: true });
  const asked = write('answers');
  eq([asked.report.open.ask.length > 0, ...labelOf(asked)], [true, true, 'PDF/UA-1'], 'questions about the notation could make it read better, and do not count');
  const header = write('brackets-in-french');
  eq([header.report.notes.filter((n) => n.open).map((n) => n.kind), ...labelOf(header)], [['table'], false, null], 'a table without a header row does');
  const warned = (what) => `LaTeX Warning: ${what} on page 1 undefined on input line 9.\n`;
  eq([[[], ''], [[{ type: 'error', message: 'Undefined control sequence' }], ''], [[], warned("Citation `rye'")], [[], warned("Reference `fig:mill'")]].map(([errors, log]) => notesOfTypeset(errors, log).map((n) => [n.kind, n.open])), [[], [['errors', true]], [['sources', true]], [['references', true]]], 'an error of TeX, a source and a label that are missing are such');
  const nothing = { figures: [], symbols: [], untagged: [], fonts: [{ name: 'Helvetica', standIn: 'NimbusSanL-Regu' }], notes: [{ kind: 'decoration', open: false }], open: { ask: [{}] }, doubts: [{}] };
  eq(isWhole(nothing), true, 'a font with another in its place, a note for information and a question leave nothing open');
  for (const open of [{ figures: [{}] }, { symbols: [{}] }, { untagged: [{}] }, { fonts: [{ name: 'Odd', standIn: null }] }, { notes: [{ kind: 'unsure', open: true }] }]) eq(isWhole({ ...nothing, ...open }), false, `${Object.keys(open)}: something is open`);
  const badges = write('badges');
  eq([badges.report.fonts.length, badges.report.notes.filter((n) => n.open).length, ...labelOf(badges)], [1, 0, false, null], 'a font that is not in the file, and nothing else');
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
eq(told(...[2, 7].map((n) => at(n, { kind: 'advice', same: 'barely', name: `Figure ${n}`, text: `Figure ${n} is told by little more than its labels: what leads where and what belongs together is not sure enough to be told. Describe it, and a listener hears your words instead` }))), [
  ['Figures 2 and 7 are told by little more than their labels: what leads where and what belongs together is not sure enough to be told. Describe them, and a listener hears your words instead', '', 2],
], 'drawings of which little is sure');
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

{
  const rowsOf = (name) => write(name).outline.split(/^ *TR$/m).slice(1).map((r) => (r.match(/^ *T[HD](?: \[[^\]]*\])?:.*/gm) || []).map((c) => c.trim().replace(/^T/, '')).join(' | '));
  const rows = rowsOf('last-heads-rules-and-parts');
  eq([rows[1], rows[8], rows[16], rows.length], ['H: Orchard | H: Pears | H: Plums | H: Pears | H: Plums | H: Plums', 'D: | H: by day | D: 2 | D: 3', 'H: Rules of the mill', 47], 'Mean over one column; by day below Old mill over two; rules over several pages in one column');
  const journal = write('captions-of-a-journal').outline;
  eq([journal.match(/Caption: .*/g), journal.match(/^ *Table$/gm).length], [['Caption: TABLE 1 Fruit weights per orchard', 'Caption: TABLE 2 Fruit weights per hill'], 2], 'a deluxetable whose class sets the caption as a row, and longtable*');
  const again = rowsOf('heads-again-with-digits');
  eq([again[5], again[6].slice(0, 10), again[11].slice(0, 10)], ['H: Wool ↑ | H: | H: North | H: 4D | H: 4.5D | H: 5D | H: North | H: 4D | H: 4.5D | H: 5D', 'D: | H: 32', 'D: | H: 32'], 'the names again for another first name, though some begin with digits; numbers below each name are names, too');
  const days = rowsOf('heads-again-below-a-name');
  eq([days[1], days[2].slice(0, 10), days[5].slice(0, 25), days[6].slice(0, 10)], ['H: Milk ↓ | H: | H: North | H: 4D | H: 4.5D | H: 5D | H: North | H: 4D | H: 4.5D | H: 5D', 'D: | H: 32', 'H: Wool ↑ | H: | H: North', 'D: | H: 32'], 'the same where Days stands beside the spans, and two lines below each head');
  eq(write('title-parted-behind-a-sign').outline.match(/^H1: .*/m)[0], 'H1: goat360: Uma Ferramenta para Videos 360\u25e6 com Cabras', 'a title of two lines with a sign between them');
  const long = rowsOf('long-tblr-with-indices');
  eq([long.length, long[0], long[60]], [61, 'H: Tree | H: May | H: June', long[60]], 'x_1^2, set as x, 2, 1, is still the cell the source types, and the caption is no row');
}

// ---- units whose signs are letters and primes elsewhere
{
  const said = (name) => write(name).outline.match(/alt=.*/g).map((l) => l.slice(4));
  const coil = said('ohms-and-strokes-of-units');
  eq([coil.slice(0, 5), coil.slice(6, 8)], [['ohms', 'kilohms', 'megohms', 'megohms', 'capital R equals 0.2 milliohms'], ['ohms per meter', 'rho equals 8 nanoohms per kelvin']], 'Ω of siunitx is a unit');
  eq(coil.slice(8, 15), ['degrees', 'arcminutes', 'arcseconds', 'theta equals 3 degrees 4 arcminutes', 'arcseconds', 'arcminutes over h', 'delta equals 3.10 open paren 2 close paren arcseconds'], 'and so are the strokes of an angle');
  eq(coil.slice(15), ['microohms', 'r equals 9 microohms', 'ohms', 'capital omega', 'f prime open paren x close paren', 'x double prime', 'vertical bar capital omega vertical bar equals 2 capital omega sub 0'], 'but a domain and a derivative stay what they are');
  eq(said('ohms-typed-by-hand'), ['ohms', 'capital R equals 120 ohms', '4.7 kilohms', 'megohms', 'ohms', 'ohms', '6 kilohms', '10 cubed ohms', '8 microohms', 'capital omega', '2 capital omega', 'd capital omega'], 'ohms typed by hand where the text speaks of a resistance');
  eq(said('omegas-and-primes-of-letters').filter((s) => /ohm|arc/.test(s)), [], 'no unit where nothing tells of one');
}

// ---- an aligned behind a brace
eq(write('cases-set-by-aligned').outline.match(/alt=.*/g).map((l) => / cases;/.test(l)), [true, false, false], 'values with their conditions are cases, equations and lines of another kind are none');

// ---- heads as the author says they are, and tables the writer asks about
{
  const told = write('heads-as-the-author-says').outline.split(/^ *Table$/m).slice(1).map((t) => t.split(/^ *TR$/m).slice(1).map((r) => (r.match(/^ *(?:T[HD](?: \[[^\]]*\])?:)/gm) || []).map((c) => c.trim()[1]).join('')));
  eq(told[1], ['HHH', 'HDD', 'HDD', 'HHH', 'HDD', 'HDD'], 'rows 1, 4 and first column');
  eq(told[3], ['HHHH', 'HHDD', 'HHDD', 'HHDD'], 'first row and 2 columns');
  eq([told[5], told[6]], [['HHH', 'DDD', 'DDD', 'DDD'], ['DDD', 'DDD', 'DDD', 'DDD']], 'first row, and none');

  const { Source } = require(path.join(access, 'source.js'));
  const read = (words) => { const { rows, more, columns } = Source.prototype.headerOf.call({ lines: () => ['', `% !header = ${words}`] }, { file: 'main.tex', line: 1 }) || {}; return [rows, more, columns]; };
  eq(['rows 1, 5 and 2 columns', 'rows 1, 5, and 12', 'rows 1, 2 and 5', '2 rows and first column', 'rows 1, 7 and 13 and 3 columns'].map(read), [[1, [5], 2], [1, [5, 12], 0], [2, [5], 0], [2, [], 1], [1, [7, 13], 3]], 'rows further down, and how many columns');
  const columnsIn = (words) => { const { rows, columns, apart } = Source.prototype.headerOf.call({ lines: () => ['', `% !header = ${words}`] }, { file: 'main.tex', line: 1 }) || {}; return [rows, columns, apart]; };
  eq(['columns 1 and 3', 'first row and columns 1, 3, 5', 'rows 1, 5 and columns 2, 3', 'column 2', 'columns 1, 2', 'columns 1, 2, 3 and 4'].map(columnsIn), [[0, 0, [1, 3]], [1, 0, [1, 3, 5]], [1, 0, [2, 3]], [0, 0, [2]], [0, 2, null], [0, 4, null]], 'columns with others between them');

  const { questionOf, toldAs, answerFor } = require(path.join(access, 'sure.js'));
  /** A table of words: # a head of its column, ^ one of its row, = before a row below a line. */
  const table = (...rows) => ({ role: 'Table', kids: rows.map((r) => ({
    role: 'TR', isBelowLine: r.startsWith('='),
    kids: r.replace(/^=/, '').split(' | ').map((c) => ({ role: /^[#^]/.test(c) ? 'TH' : 'TD', scope: { '#': 'Column', '^': 'Row' }[c[0]], columns: 1, rows: 1, kids: [{ pieces: [{ kind: 'G', text: c.replace(/^[#^]/, '') }] }] })),
  })) });
  const answers = (t) => questionOf(t)?.options.map((o) => o.answer) ?? null;
  eq(answers(table('#Mill | #May | #June', '=^Old | 1.2 | 2.3', '^New | 1.5 | 2.9', '^Hill | 1.9 | 2.1')), null, 'a table like most is asked about by nobody');
  eq(answers(table('#Mill | #May | #June', '^Old | open | closed', '^New | 1.5 | 2.9', '^Hill | 1.9 | 2.1')), ['first row and first column', '2 rows and first column'], 'words over numbers with no line between');
  eq(answers(table('#Mill | #May | #June', '=^Old | 1.2 | 2.3', '^New | 1.5 | 2.9', '=^Cart | Road | Load', '=^Red | 1.9 | 2.1', '^Blue | 1.7 | 2.6')), ['rows 1, 4 and first column', 'first row and first column'], 'names further down');
  eq(answers(table('#Cart | #Load | #Hours', '=^Red | rye | 1.2', '^Red | oats | 1.5', '^Blue | rye | 1.9', '^Blue | oats | 1.8')), ['first row and first column', 'first row and 2 columns', 'first row and column 2', 'first row'], 'a later column that tells rows apart: all readings, the likeliest first');
  eq(answers(table('#Mill | #Upper lamp | #Short road', '#Third sack | #closed | #open', '^Third lamp | 1.96 | 0.61', '^Old yard | 41.95 | 36.93')), ['2 rows and first column', 'first row and first column'], 'a second row that begins as those below it');
  eq(answers(table('#Cart | #Owner | #Load | #Hours', '=^Red | Anna | ^rye | 1.2', '^Red | Anna | ^oats | 1.5', '^Blue | Bert | ^rye | 1.9', '^Blue | Bert | ^oats | 1.8')), ['first row and columns 1, 3', 'first row and 3 columns', 'first row and first column', 'first row and 2 columns'], 'names with another column between them');
  eq(answerFor(toldAs(table('#A | #B', '#C | #D', '=^e | 1', '^f | 2'))), '2 rows and first column', 'what is told, as the comment says it');
}

// ---- the author's word goes before every rule: the head a longtable repeats and names over two rows are heads only where the comment says so
{
  const name = 'said-against-the-rules';
  const from = path.join(here, 'fixtures/accessible', name);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'said-'));
  const tex = fs.readFileSync(path.join(from, 'main.tex'), 'utf8');
  const [long, short] = [['DDDD', 'DDDD', 'DDDD'], ['DDDD', 'DDDD', '-DDD', 'DDDD', '-DDD']].map((all) => (rows, isNamed) => all.map((r, i) => (rows.includes(i + 1) ? r.replace(/D/g, 'H') : isNamed ? r.replace(/^D/, 'H') : r)));
  for (const [said, ...told] of [['none', [], false], ['first row', [1], false], ['row 2', [2], false], ['2 rows', [1, 2], false], ['rows 1, 3', [1, 3], false], ['first column', [], true], ['first row and first column', [1], true]]) {
    fs.writeFileSync(path.join(dir, 'main.tex'), tex.replace(/(!header = ).*/g, `$1${said}`));
    const { outline, report } = tag({ pdf: fs.readFileSync(path.join(from, 'main.pdf')), record: fs.readFileSync(path.join(from, 'main.record')), dir, rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
    const tables = outline.split(/^ *Table$/m).slice(1).map((t) => t.split(/^ *TR$/m).slice(1).map((r) => (r.match(/^ *T[HD]/gm) || []).map((c) => c.trim()[1]).join('')));
    // a name over two rows is one of a head and a cell with nothing in it where the head ends between them
    eq([tables[0].length, tables[0].slice(0, 3), tables[1].map((r, i) => (i % 2 || !i ? r : `-${r.slice(-3)}`))], [71, long(...told), short(...told)], `${said}, over two pages and with names over two rows`);
    eq(report.tables.map((t) => [t.head.rows, t.head.columns]), [[told[0], told[1] ? [1] : []], [told[0], told[1] ? [1] : []]], `${said}: and so it is reported`);
  }
  // these begin a new alignment on each page, with the head once more, and xtab with a line above it
  for (const over of ['said-of-supertabular', 'said-of-xtab']) {
    const own = path.join(here, 'fixtures/accessible', over);
    const typed = fs.readFileSync(path.join(own, 'main.tex'), 'utf8');
    for (const [said, ...told] of [['none', [], false], ['row 2', [2], false], ['2 rows', [1, 2], false], ['rows 1, 3', [1, 3], false], ['first column', [], true], ['first row and first column', [1], true]]) {
      fs.writeFileSync(path.join(dir, 'main.tex'), typed.replace(/(!header = ).*/g, `$1${said}`));
      const { outline } = tag({ pdf: fs.readFileSync(path.join(own, 'main.pdf')), record: fs.readFileSync(path.join(own, 'main.record')), dir, rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
      const rows = outline.split(/^ *TR$/m).slice(1).map((r) => (r.match(/^ *T[HD]/gm) || []).map((c) => c.trim()[1]).join(''));
      eq([rows.length, rows.slice(0, 3), new Set(rows.slice(3)).size, /Goes on/.test(outline)], [71, long(...told), 1, false], `${over}, ${said}: the head of the other pages is no row`);
    }
  }
  fs.rmSync(dir, { recursive: true });
}

// ---- what is said of the thing in the first column is no second name, and the author is asked where enough spoke for one
{
  const { outline, report } = write('what-is-said-of-the-first');
  const told = outline.split(/^ *Table$/m).slice(1).map((t) => t.split(/^ *TR$/m).slice(1).map((r) => (r.match(/^ *T[HD]/gm) || []).map((c) => c.trim()[1]).join('')));
  eq([told[0][1], told[1][1]], ['HDDD', 'HDD'], 'numbers that fall behind a running number, and values of which some have their error');
  eq(told[2].slice(1), ['HDHD', 'HDHD', 'HDHD', 'HDHD', 'HDDD', 'HDDD', 'HDDD', 'HDDD', 'HDDD'], 'a shorter list beside another names its rows as well');
  eq([told[3].length, new Set(told[3].slice(1)).size, told[3][1]], [16, 2, 'HDD'], 'one row of many that is broken over two makes no groups, whose names would stand in the next column');
  eq(report.tables.map((t) => t.head.columns), [[1], [1], [1, 3], [1]], 'and so it is reported');
}

// ---- columns of words that name the rows, and heads in the middle
{
  const rowsOf = (name) => write(name).outline.split(/^ *TR$/m).slice(1).map((r) => (r.match(/^ *T[HD](?: \[[^\]]*\])?:.*/gm) || []).map((c) => c.trim().replace(/^T/, '').replace(/ \[[^\]]*\]/, '')).join(' | '));
  const names = rowsOf('columns-of-names');
  eq([names[1], names[6]].map((r) => r.replace(/ \| D: .*/, '')), ['H: Front garden | H: small | H: spring', 'H: Back garden | H: small | H: autumn'], 'each column of words that tells rows apart names them');
  eq(names.slice(8, 12).map((r) => r.match(/H: /g).length), [1, 1, 1, 1], 'the owner and the river of a mill are what it has');
  eq(names.slice(13).map((r) => r.replace(/ \| D: .*/, '')), ['H: Red cart | H: rye', 'H: oats', 'H: Blue cart | H: rye', 'H: Blue cart | H: oats'], 'with and without cells over several rows');
  const over = rowsOf('spans-over-the-columns-below');
  eq(over.filter((r) => /q|K\d/.test(r)).map((r) => /D: /.test(r)), [false, false, false, false], 'q = 6 over all columns, (K1) and (K2) over two each are heads');
  const kinds = rowsOf('names-of-several-kinds');
  eq(kinds.slice(1, 4).map((r) => r.replace(/ \| D: .*/, '')), ['H: Q | H: 7.8', 'H: 3.6', 'H: 3.5'], 'numbers under Setting, which stands over both columns');
  eq([kinds[7].slice(0, 11), kinds[10].slice(0, 11)], ['H: Ash | H:', 'H: Oak | H:'], 'a name beside the middle of its rows, the column without anything left out');
  eq(kinds[14], 'H: Ash | H: 30% data | H: Joint | H: By hand | D: 3.1', 'what changes between two names is one too');
  const grids = rowsOf('grids-in-floats').map((r) => r.split(' | ').map((c) => c[0]).join(''));
  eq(grids, ['DD', 'DD', 'HHH', 'HDD', 'HDD'], 'a tabular and an array alone in the display of a float for tables are tables; a = 3.1 in each row names no column');
  const wheels = rowsOf('a-head-the-top-does-not-say');
  eq([wheels[2], wheels[7]], ['H: | H: Probe x | H: Probe y | H: Probe z', 'H: closed | D: open | D: open'], 'a head in the middle where the top says nothing of these columns');
  const rising = rowsOf('numbers-that-rise-at-the-left').map((r) => r.split(' | ').map((c) => c[0]).join(''));
  eq(rising, ['HHH', 'HDD', 'HDD', 'HDD', 'HHH', 'HDD', 'HDD', 'HDD', 'HDD', 'HHH', 'HDD', 'HDD', 'HDD', 'HHHH', 'HDDD', 'HDDD', 'HDDD', 'HDDD'], 'numbers at the left say for what their row holds, whether they rise or not: 27 of 32 such columns in papers do');
  const kindsOf = (name) => rowsOf(name).map((r) => r.split(' | ').map((c) => c[0]).join(''));
  eq(kindsOf('heads-of-more-rows'), ['HH', 'HHHH', 'HHHH', 'HDDD', 'HDDD', 'HHH', 'HHH', 'HDD', 'HDD', 'HHH', 'HHH', 'HDD', 'HDD', 'HHH', 'HHH', 'HDD', 'HDD'], 'a third row with two lines below it, (1) | (2) | (3), units, and Up | Down below a blank corner');
  const two = rowsOf('names-on-two-lines');
  eq([two[3], two[6], two[7], two[11].slice(0, 32)], ['H: Trial 4 heated | D: 9 | D: 3', 'H: Blur filter Size=3 | H: Ours | D: 3.1 | D: 4.1', 'H: Foo | D: 3.2 | D: 4.2', 'H: Sharp filter Size=5 | H: Ours'], 'a name typed on two lines is one, above its values and beside the middle of its rows');
  eq(kindsOf('tables-without-a-head'), ['DD', 'DD', 'DD', 'DD', 'DD', 'HD', 'HD', 'HD', 'HD', 'HD', 'HD'], 'pictures and equations have none, and Input names its rows as Output does');
  const alone = kindsOf('groups-alone-and-thousands');
  eq([alone.slice(0, 4), alone.slice(8, 12), alone.slice(12, 14)], [['HD', 'HD', 'HD', 'HD'], ['HD', 'D', 'HD', 'D'], ['HHH', 'HH']], 'a list of signs, and groups of two rows with nothing above them, have no head; units below names are one');
  eq(rowsOf('groups-alone-and-thousands').slice(19), ['H: Old | D: 243 | D: 73,415 | D: 2,038', 'H: New | D: 51 | D: 599,108 | D: 1,207,300', 'H: Pair | D: (3, 415) | D: x1,234 | D: 1, 2'], 'thousands that are all of a cell');
  eq((write('two-marks-at-a-cell').outline.match(/H: QuickSort.*\n *Reference\n *Reference\n/) || []).length, 1, 'two marks of notes behind one name');
  eq(kindsOf('rows-named-by-numbers-and-pairs'), ['HHH', 'HHHH', 'HDDD', 'HDDD', 'HDDD', 'HDDD', 'HHH', 'HDD', 'HDD', 'HDD', 'HHHHHH', 'HHDDDD', 'HHDDDD', 'HHDDDD', 'HHDDDD', 'DHDDDD', 'HHH', 'HDD', 'HDD', 'HDD', 'HHH', 'HDD', 'HDD', 'HDD', 'HHH', 'HDD', 'HDD', 'HDD', 'HHH', 'HHD', 'HHD', 'HHD', 'HHH', 'HDD', 'HDD', 'HDD', 'HHH', 'HDD', 'HDD', 'HDD', 'HDD'], 'years above an average, pairs, and a number that goes on below itself name the rows, as do shares, sets, a count from 0 with the word behind it, and numbers that do not rise');
  eq(kindsOf('heads-wherever-the-lines-are'), ['HHHH', 'HHHH', 'HHHHHH', 'HDDDDD', 'HDDDDD', 'HDDDDD', 'HHH', 'HDD', 'HDD', 'HDD', 'HHH', 'HDD', 'HDD', 'HDD', 'HHHH', 'HHHHHH', 'HDDDDD', 'HDDDDD', 'HDDDDD', 'HHH', 'HDD', 'HDD', 'HDD', 'HHH', 'HDD', 'HDD', 'HDD'], 'a third row, a second table below the first, and a first line that stands below the values');
  eq(kindsOf('numbers-beside-names'), ['HHH', 'HHHHH', 'HDDDD', 'HDDDD', 'HHHH', 'HHDD', 'HHDD', 'HHDD', 'HHDD', 'HHDD', 'HHDD', 'HHHH', 'HHDD', 'HHDD', 'HHDD', 'HHDD', 'HHHH', 'HHDD', 'HHDD', 'HHDD', 'HHH', 'HDDDD', 'HDDDD', 'HDDDD', 'HHH', 'HHHHHH', 'HDDDDDD', 'HDDDDDD', 'HDDDDDD', 'HDDDDDD', 'HDDDDDD', 'HHH', 'HH', 'HHDD', 'HHDD', 'HHDD', 'HHDD'], 'numbers under groups are heads where they rise in each; a number and the word behind it name the row together');
  eq(kindsOf('heads-in-turn'), ['HH', 'DD', 'HH', 'DD', 'HH', 'DD', 'HH', 'DD'], 'every other row names what stands below it');
  eq(kindsOf('heads-said-over-boxes'), ['DDD', 'DDD', 'HHH', 'HDD', 'HDD', 'DDD', 'DDD', 'DDD', 'HHH', 'DDD', 'DDD', 'HHH', 'HD', 'DD', 'DDD', 'DD', 'DD', 'HD', 'DD', 'DDD', 'DD', 'DD'], 'what is said above a table in a box is found, and is said of no array in its cells');
  const listed = write('said-of-a-long-table').report.tables;
  eq(listed.map(({ name, rows, columns, head, said, saidAt }) => [name, rows, columns, head, said, saidAt?.line]), [['Table 1: Turns of a wheel', 65, 4, { rows: [1], columns: [1, 3] }, true, 9], ['Table on page 2', 4, 3, { rows: [1, 2], columns: [1] }, false, undefined]], 'all tables for the author, without the one in a cell; what is said behind the head of the other pages counts');
  eq([listed[0].spans, listed[1].spans, write('said-of-a-long-table').report.tablesMore], [[], [[1, 1, 1, 3]], 0], 'the spans of what is shown');
  eq([listed[0].cells.length, listed[0].cells[0], listed[1].cells[0]], [8, ['Share', 'Turns', 'Wet', 'Dry'], ['A name of more than forty letters over…', null, null]], 'their first rows, and a span in its first cell');
  const marked = write('marks-behind-units').outline;
  eq([/^ *Reference$/gm, /^ *Note: /gm].map((is) => marked.match(is).length), [7, 5], 'a mark behind g/cm³ calls for its note, and so do those below it');
  eq(kindsOf('pairs-side-by-side'), ['HDHD', 'HDHD', 'HDHD', 'HDHD', 'HDHD', 'HDHD', 'HDHD', 'HDHD', 'HDHD', 'HHHH', 'HDHD', 'HDHD', 'HDHD', 'HHHH', 'HDDD', 'HDDD'], 'names and their values beside each other have no head, and each name is one; columns 1 and 3 by the author');
  eq(kindsOf('signs-explained-and-sizes-again'), ['HD', 'HD', 'HD', 'HD', 'HD', 'HD', 'HD', 'HD', 'HD', 'HD', 'HD', 'HD', 'HDD', 'HDD', 'HDD', 'HDD', 'HH', 'HD', 'HD', 'HD', 'HH', 'HD', 'HD', 'HD', 'HHHH', 'HHDD', 'HDD', 'HDD', 'HDD', 'HHDD', 'HDD', 'HDD', 'HDD'], 'the first of several signs or abbreviations that are explained is no head, Sign | Meaning is; sizes that start again below each name are names, too');
  const counts = rowsOf('counts-under-spans');
  eq([counts[1], counts[6].slice(0, 15), counts[10].slice(0, 15)], ['H: Fruit | H: 0 | H: 1 | H: 3 | H: 0 | H: 1 | H: 3', 'H: Anna | D: 1 ', 'H: Anna | D: 1 '], 'numbers that count under each span are heads over values of another kind, and a picker is none');
  eq(over.filter((r) => /not measured/.test(r)), ['D: not measured | D: closed', 'D: not measured | D: closed'], 'what stands for two values is none');
}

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

// ---- what an author has said of a table, told again
{
  const { answerFor, questionAgain } = require(path.join(access, 'sure.js'));
  const { leaf } = require(path.join(access, 'elements.js'));
  eq([[1, []], [3, []], [4, []], [0, [2]], [1, [8]]].map(([rows, more]) => answerFor({ rows, more, columns: 1 })), ['first row', '3 rows', 'rows 1, 2, 3, 4', 'row 2', 'rows 1, 8'].map((said) => `${said} and first column`), 'in the words that the comment is read in');
  const row = (...kids) => ({ role: 'TR', kids });
  const cell = (role, text, scope) => ({ role, scope, rows: 1, columns: 1, kids: [leaf([{ kind: 'G', text, isText: true }])] });
  const table = { role: 'Table', said: true, kids: [row(cell('TD', 'Mills'), cell('TD', 'of old')), row(cell('TH', 'Mill', 'Column'), cell('TH', 'May', 'Column')), row(cell('TH', 'Oak', 'Row'), cell('TD', '3')), row(cell('TH', 'Elm', 'Row'), cell('TD', '4'))] };
  const again = questionAgain(table);
  eq([again.answer, again.options[0].told], ['row 2 and first column', 'Row 2 names the columns. The first column names the rows'], 'also a head that is not the first row');
}

// ---- English in few words
eq(['The mills are compared. We say who turns which of them. Anna Miller, May 2030', 'Haven er stille om vinteren, og fuglene sover ikke i huset. Det er koldt', 'Rye 12 Oats 14', 'Die Mühle steht am Fluss und mahlt'].map(isEnglish), [true, false, false, false], 'a short text says that it is English by two words that only English has');

console.log('compiler-accessible-report: ok');
