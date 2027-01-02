/**
 * The writer of accessible PDFs (apps/compiler/access) on small made-up
 * papers: fixtures/accessible holds each with the PDF and the record of the
 * recording pdfTeX. What the writer makes of one is compared with its
 * main.outline; UPDATE=1 writes those anew. Needs no TeX.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq, throws } from './assert.mjs';
import { spoken } from './spoken.mjs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const access = path.resolve(here, '../../compiler/access');
const { tag } = require(path.join(access, 'tag.js'));
const { Pdf, Lexer, Name, Stream, Str, serialise, number, textOfString } = require(path.join(access, 'pdf.js'));
const { operators } = require(path.join(access, 'content.js'));
const { Fonts, glyphWidths, withWidths, readToUnicode } = require(path.join(access, 'fonts.js'));
const { readRecord } = require(path.join(access, 'record.js'));
const { MathList, row } = require(path.join(access, 'mathlist.js'));
const { mathChar, unicodeChar, faceOf } = require(path.join(access, 'mathchars.js'));
const { signsOf } = require(path.join(access, 'mathsigns.js'));
const { mathml } = require(path.join(access, 'mathml.js'));
const { interpret } = require(path.join(access, 'meaning.js'));
const { speech, tellBold } = require(path.join(access, 'speech.js'));
const { plain } = require(path.join(access, 'source.js'));
const { languageOf, languageByWords, isEnglish } = require(path.join(access, 'languages.js'));
const { describe } = require(path.join(access, 'metadata.js'));
const { arrowsOf } = require(path.join(access, 'diagram.js'));

const papers = path.join(here, 'fixtures/accessible');
const read = (name, file) => fs.readFileSync(path.join(papers, name, file));
const drawing = (pdf, page) => [pdf.get(page.dict.get('Contents'))].flat().map((v) => pdf.data(pdf.get(v)).toString('latin1')).join('\n');
const made = {};
for (const name of fs.readdirSync(papers).filter((d) => fs.existsSync(path.join(papers, d, 'main.record')))) {
  // read-*: what a person expects to hear, written by hand
  const spokenFile = path.join(papers, name, 'spoken.txt');
  const result = tag({ pdf: read(name, 'main.pdf'), record: read(name, 'main.record'), dir: path.join(papers, name), rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null, tellsFiles: true });
  made[name] = result;
  const file = path.join(papers, name, 'main.outline');
  if (fs.existsSync(spokenFile)) eq(spoken(result.pdf), fs.readFileSync(spokenFile, 'utf8').trim().split('\n'), `${name}: the words in the order they are read`);
  else {
    if (process.env.UPDATE) fs.writeFileSync(file, result.outline);
    eq(result.outline, fs.readFileSync(file, 'utf8'), `${name}: the elements`);
  }
  eq(result.report.untagged, [], `${name}: no words outside the tags`);
  eq(result.report.symbols, [], `${name}: every character has a meaning`);

  // the page's drawing is what it was, with marks between
  const [before, after] = [new Pdf(read(name, 'main.pdf')), new Pdf(result.pdf)];
  eq(after.pages().length, before.pages().length, `${name}: as many pages`);
  before.pages().forEach((page, i) => {
    // the writer parts strings, adds blanks in a font without ink and has hyphens at a line's end in a copy of their font
    // letters in cells are written narrow in a wide space, from their own place and back to the line's
    // and draws the frame of a link that it takes off the page
    const text = (s) => s.replace(/\/Artifact BMC\nq [\d. ]+ (?:G|RG|K) [\d.]+ w [\d. ]+ re S Q\nEMC\n/g, '').replace(/10 Tz (-?[\d.]+ ){6}Tm/g, '').replace(/100 Tz\s+(-?[\d.]+ ){6}Tm/g, '').replace(/\s1 0 0 1 [\d.]+ [\d.]+ Tm/g, '').replace(/\/\w+ *(<<(?:[^<>]|<[^<>]*>)*>>)? *BDC|\/\w+ BMC|EMC/g, '').replace(/\/AldSp [\d.]+ Tf\s*\((?:\\00[123])+\)\s*Tj/g, '').replace(/\/AldSp [\d.]+ Tf\[(-?\d+)\(\\003\)-?\d+\]TJ/g, '')
      .replace(/\/\w+ [\d.]+ Tf/g, '').replace(/\\([0-7]{3})/g, (_, n) => String.fromCharCode(parseInt(n, 8))).replace(/TJ|Tj|[\s\\[\]()]/g, '');
    eq(text(drawing(after, after.pages()[i])), text(drawing(before, page)), `${name}: page ${i + 1} draws the same`);
  });
  const root = after.root();
  eq(after.get(root.get('MarkInfo')).get('Marked'), true, `${name}: marked`);
  check(after.get(root.get('StructTreeRoot')) instanceof Map, `${name}: has a structure tree`);
}

// what is written in a picture that is a file of its own is kept back until it is certain what of it is missing
for (const name of ['plots-put-in-from-files', 'plots-that-could-mislead', 'axes-of-plots']) {
  const { outline } = tag({ pdf: read(name, 'main.pdf'), record: read(name, 'main.record'), dir: path.join(papers, name), rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
  eq(outline.includes('picture with'), false, `${name}: nothing is told from a file`);
  eq(outline.split('\n').filter((l) => !l.includes(' alt=Figure')).join('\n'), made[name].outline.split('\n').filter((l) => !l.includes(' alt=Figure')).join('\n'), `${name}: and all else is as it was`);
  eq(outline.includes('drawing with'), made[name].outline.includes('drawing with'), `${name}: what is drawn in the paper is told`);
}

// the names TeX Live's font definitions give to bold fonts and to those of usual weight
for (const name of 'zplmb7m zplmb7t pplb9t pplbo7t zppleb7m futmiib futmib futb8t fncmiib zeurb10 eurb7 mdputbi7m mdputb7m mdbchbi7m mdpgds7m zavmbi7m mi-anttbi mi-iwonabi mi-iwonacbi mi-kurierhi rm-iwonab qx-anttb cs-iwonab pagd8t pbkd8t txbi t1xb jkpbn jkposnbit artemisiab10 Inter-Black-lf-oml NotoSans-CondensedExtraBold-lf-t1 Junicode-SmBoldItalic-osf-sc-t1 cmmib10 cmbx10 lmbx10'.split(' ')) check(/^b[fi]$/.test(faceOf(name)), `${name} is a bold font`);
for (const name of 'zplmr7m zplmr7t pplr9t pplri7t futmii futr8t fncmii zeurm10 eurm7 mdputri7m mdbchr7m zavmri7m mi-anttri mi-iwonari rm-iwonar qx-anttr pagk8t pbkl8t txi t1xr jkpn artemisiarg10 MFBOldstyle-Regular-lf-ot1 ocrb10 linb10 dvnb10 ethb10 Inter-Regular-lf-ot1 cmmi10 cmr10 cmbr10'.split(' ')) check(!/^b[fi]$/.test(faceOf(name)), `${name} is no bold font`);

// ---- letters and signs of the common packages of math fonts ----
// font, family, code, what the PDF says, what it is.
for (const [font, family, code, known, text, face] of [
  // letters each by itself, however the font is called
  ['zptmcm7m', 1, 120, 'x', 'x', 'it'], ['zeurm10', 1, 120, 'x', 'x', 'it'], ['eurm10', 1, 65, 'A', 'A', 'it'], ['mdbchri7m', 1, 97, 'a', 'a', 'it'],
  ['stix2-mathit', 1, 120, '𝑥', 'x', 'it'], ['libertinust1-mathit', 1, 120, '𝑥', 'x', 'it'], ['zavmri7m', 1, 120, '', 'x', 'it'], ['zavmri7m', 1, 102, 'ƒ', 'f', 'it'],
  // script, blackboard, fraktur, bold
  ...['zptmcm7y', 'zplmr7y', 'pxsy', 'txsy', 'jkpsy', 'zeusm10', 'futsy', 'mdbchr7y', 'MnSymbolS10'].map((f) => [f, 2, 76, 'L', 'ℒ', 'cal']),
  ['stix-mathcal', 8, 76, '', 'ℒ', 'cal'], ['ntxsym', 5, 82, 'R', 'ℝ', 'bb'], ['txsyb', 7, 82, 'R', 'ℝ', 'bb'], ['pxsyb', 7, 82, 'R', 'ℝ', 'bb'], ['jkpsyb', 6, 82, 'R', 'ℝ', 'bb'], ['mdbchrma', 7, 82, '', 'ℝ', 'bb'],
  ['txmia', 5, 103, 'g', '𝔤', 'frak'], ['jkpmia', 4, 103, 'g', '𝔤', 'frak'], ['txb', 10, 120, 'x', '𝐱', 'bf'], ['jkpbn7t', 9, 120, 'x', '𝐱', 'bf'],
  // wide accents
  ...['zplexx', 'mdbchr7v', 'zplmr7v', 'zptmcm7v', 'fourier-mex'].map((f) => [f, undefined, 98, '', '^', 'rm']), ...['zplexx', 'mdbchr7v'].map((f) => [f, undefined, 101, '', '~', 'rm']),
  ['stix2-mathit', undefined, 155, '', '~', 'rm'], ['MnSymbolE10', undefined, 199, '', '~', 'rm'], ['FdSymbolE-Book', undefined, 114, '', '^', 'rm'], ['mathx10', undefined, 114, 'r', '~', 'rm'], ['msbm10', undefined, 93, '', '~', 'bb'],
  // signs under the name of another
  ['stix2-mathrm', 0, 95, '∕', '/', 'rm'], ['MnSymbolC10', 8, 88, '○', '∘', 'rm'], ['matha10', 6, 0, '`', '+', 'rm'], ['matha10', 6, 1, '´', '−', 'rm'], ['matha10', 6, 160, 'ă', '<', 'rm'], ['zptmcm7y', 2, 59, '/0', '∅', 'cal'], ['euex10', 8, 33, '→', '→', 'rm'], ['ntxsy', undefined, 164, '¤', '˙', 'rm'],
  ['xccsy10', 2, 0, '', '−', 'cal'], ['ccr10', 0, 0, '', 'Γ', 'rm'], ['ccr10', -1, 92, '', '“', 'rm'], ['cmtt10', -1, 92, '', '\\', 'tt'],
  // the small form of a bracket nobody sees when the page has the large one, and signs whose glyphs have the names of letters
  ['stix-mathrm', 0, 94, '', '{', 'rm'], ['stix-mathrm-bold', 0, 96, '', '}', 'rm'], ['stix2-mathex', 3, 234, '', '⟨', 'rm'], ['libertinust1-mathrm', 0, 46, '', '(', 'rm'],
  ['stix-mathcal', 8, 148, '', '∫', 'rm'], ['MnSymbolF10', 3, 80, 'P', '∑', 'rm'], ['MnSymbolF10', 3, 82, 'R', '∫', 'rm'],
  ['stix-mathit', undefined, 137, '\u030a', '˚', 'ti'], ['stix-mathrm', 0, 92, '∖', '\\', 'rm'], ['stix-mathex', undefined, 220, '', '⟮', 'rm'], ['yhcmex10', undefined, 58, '', '⎩', 'rm'], ['cmex10', undefined, 125, '\ufffd', '⏟', 'rm'],
  // the shape, where the name of the command says something else
  ['txsyc', 8, 68, 'D', ':−', 'rm'], ['txexa', 9, 16, '(', '⨉', 'rm'], ['MnSymbolE10', 3, 116, '', '⟪', 'rm'], ['mdputrma', 6, 120, '', '↷', 'rm'],
  // struck out, one glyph; a sign of two; those no character is for, by a plain name or not at all
  ['jkpsyc', 7, 51, '3', '≪\u0338', 'rm'], ['txsyc', 8, 128, '', '□→', 'rm'], ['SVRsymbols', 4, 97, 'a', 'electron', 'rm'], ['txexa', 9, 64, '', 'anticlockwise surface integral', 'rm'], ['txsyc', 8, 101, 'e', 'dashed left right arrow', 'rm'], ['esrelation', 4, 40, '(', '', 'rm'],
  // a font nobody knows: letters, and what the PDF says; Knuth's order is no answer
  ...[[1, 11], [2, 17], [3, 88], [0, 6], [4, 65]].map(([family, code]) => ['strange10', family, code, '', '', family === 1 ? 'it' : 'rm']),
  ['strange10', 1, 120, '', 'x', 'it'], ['strange10', 0, 49, '', '1', 'rm'], ['strange10', 0, 47, '', '/', 'rm'], ['strange10', 2, 17, '⊕', '⊕', 'rm'],
  // the letters of packages by the names of their fonts: script, bold, sans serif, typewriter
  ...['zpzccmry', 'cmbrsy10', 'cmsssy10', 'fncsy', 'txbsy', 'pxbsy', 'jkpbsyd', 'txuprcal'].map((f) => [f, 2, 71, '', '𝒢', 'cal']), ['cmbrmi10', 1, 71, '', 'G', 'it'], ['cmbrmb10', 1, 71, '', '𝑮', 'bi'],
  ...['txss', 't1xss', 'pxss', 'stix-mathsf'].map((f) => [f, 5, 71, 'G', '𝖦', 'sf']), ...['txtt', 'pxtt', 'cmtl10'].map((f) => [f, 5, 71, 'G', '𝙶', 'tt']),
  // larger forms, pieces, other weights
  ['stix-mathex-bold', 3, 224, '', '⟦', 'rm'], ['stix-mathex', 3, 6, '⟦', '⟦', 'rm'], ['cmex10', 3, 60, '\uf8f2', '⎨', 'rm'], ['FdSymbolC-Medium', 7, 18, '⤡', '⤢', 'rm'], ['ntxbsyc', 8, 72, 'H', '::−', 'rm'],
]) eq(Object.values(mathChar({ font, code, family }, known)).join(' '), `${text} ${face}`, `${font} ${code}`);
eq([...'𝜙𝜑𝜖𝜀𝜗𝜃𝛻𝑎'].map((c) => unicodeChar(c).text).join(''), 'ϕφϵεϑθ∇a', 'an italic letter stays the form it is'); // Unicode's own normal form of ϕ is φ

for (const [font, code, text] of [
  ['tcrm1000', 144, '₲'], ['ptmr8c', 99, '⚮'], ['tipa10', 65, 'ɑ'], ['tipx10', 65, '↊'], ['wasy10', 97, '♎'], ['ifsym10', 3, '🗎'], ['umvs', 100, '€'], ['bbding10', 40, '✜'],
  ['FontAwesome--fontawesometwo', 43, 'circle o'], ['msbm10', 0, undefined], ['psyr', 168, '♦'], ['psyr', 169, '♥'],
]) eq(signsOf(font)?.get(code), text, `${font} ${code}, a sign in text`);

// ---- the arrows of a diagram, by its source ----
{
  const said = (text, isXy) => arrowsOf(text, isXy)?.map((a) => [a.from.row, a.from.column, a.to.row, a.to.column, ...a.labels].join(' '));
  eq(said('A \\arrow[r, "{f,g}" description, bend left] & B % \\arrow[d]\n\\\\ \\rar{h} C & D \\ar["i"\', from=2-2, to=1-1]'), ['0 0 0 1 {f,g}'.replace(/[{}]/g, ''), '1 0 1 1 h', '1 1 0 0 i'], 'tikz-cd');
  eq(said('A \\ar@/^1em/[rr]^-{f}_(.3)\\alpha|\\hole & {B & C} & D \\ar@{=}[dl] \\\\ E', true), ['0 0 0 2 f \\alpha', '0 2 1 1'], 'Xy-pic');
  eq(said('A \\arrow[Rightarrow, from=0, to=1]'), undefined, 'an arrow between arrows nobody named');
  const [f, g] = arrowsOf('A \\arrow["f"{name=0}, r] & B \\arrow[Rightarrow, from=0, to=1-1]');
  check(g.from.arrow === f && g.to.column === 0, 'an arrow from another one');
  eq(said('[column sep=small, ampersand replacement=\\&] A \\arrow[r] \\& B \\arrow[loop left, "t"]'), ['0 0 0 1', '0 1 0 1 t'], 'signs among the options are no cells; a loop');
  eq(said('\\arrow['.repeat(5000)), undefined, 'brackets that never close');
}

// ---- the numbers of displayed formulas ----
{
  const pdf = new Pdf(made.formulas.pdf);
  const alts = [];
  const walk = (v) => {
    const x = pdf.get(v);
    if (Array.isArray(x)) x.forEach(walk);
    else if (x instanceof Map && pdf.get(x.get('S'))?.name === 'Formula') alts.push(pdf.get(x.get('Alt')).bytes.toString('latin1'));
    else if (x instanceof Map && x.has('K')) walk(x.get('K'));
  };
  walk(pdf.root().get('StructTreeRoot'));
  eq(alts.map((s) => s.match(/ \(\d\)(?=;|$)/g)?.join('')).filter(Boolean), [' (1)', ' (2) (3)'], 'each is read with its numbers');
}

// ---- figures ----
const { figures } = made.figures.report;
eq(figures.map((f) => [f.label, f.part, f.parts, f.kind, f.line, f.nth]), [
  ['Figure 1', 2, 2, 'includegraphics', 14, 1], ['Figure 3', 1, 1, 'drawing', 27, 1], ['Figure 4', 2, 3, 'includegraphics', 45, 1], [null, 1, 1, 'includegraphics', 50, 1],
], 'the pictures without a description, and which one of its line each is');
eq([made.figures.report.described, made.figures.report.decorative], [3, 4], 'described and decorative pictures are counted, an empty description says decorative');
eq([made.icons.report.named, made.icons.report.described, made.icons.report.figures.length], [[{ text: 'ORCID', times: 2 }], 0, 2], 'signs that say what they are ask nothing of the author, but are told');
eq(made['table-said'].report.notes.map((n) => [n.kind, n.places?.map((p) => p.line) || [n.line]]), [['table', [14, 46]], ['answer', [47]]], 'a table whose author says what its headers are has no note; words nobody knows change nothing');
eq(made['signs-in-pictures'].report.notes.filter((n) => n.kind === 'drawing').map((n) => [n.text.slice(0, 10), n.line]), [['3 drawings', 13]], 'a circle around one sign is told; a box, an oval and a circle with a line to it are the author\'s to explain');
eq(made['marks-in-tables'].report.notes.length, 0, 'numbers in bold, with a line below and in green or grey cells are heard as such; bold boats on a red river are not');
eq(made['colours-by-name'].report.notes.filter((n) => n.kind === 'advice').map((n) => [n.kind, n.line, n.text.split(' says that ')[1]?.split('.')[0]]), [['advice', 37, 'a colour marks something']], 'a table with grey stripes beside the grey cells of its caption: the author is told that nobody hears which are which');
eq(made['looks-told-elsewhere'].report.notes.filter((n) => n.kind === 'advice').map((n) => [n.line, n.text.split(', and ')[0]]), [[32, 'Table 3 has numbers in bold and with a line below']], 'where a caption of another kind of table explains bold, the author is asked');
eq(made['frames-in-cells'].report.notes.filter((n) => n.kind === 'advice').map((n) => [n.kind, n.line, n.text.split('. ')[0]]), [['advice', 7, 'The text gives a meaning to frames, and a table has words in them']], 'frames that the text gives a meaning to');
eq([made['looks-told-in-the-text'].report.notes.filter((n) => n.kind === 'advice').length, made['looks-told-in-the-text'].outline.match(/alt=underlined \d$/gm)?.length], [0, 4], 'what the running text says of the look of a table is told in it');
{
  const { groups, figures } = made['one-for-all'].report;
  eq([groups.map((g) => [g.group, g.label, g.line, g.parts]), figures.map((f) => [f.label, f.part, f.group ?? null])], [
    [[1, 'Figure 3', 17, 2], [2, 'Figure 6', 30, 2]], [['Figure 3', 2, 1], ['Figure 6', 1, 2], ['Figure 6', 2, 2], ['Figure 7', 1, null], ['Figure 8', 1, null]],
  ], 'figures of several pictures are asked for as one, but not two with numbers of their own');
}
eq(made['no-faults-to-tell'].report.notes, [], 'marks of authors put before their comma, letters \\pmb sets three times and boxes that float are no faults');
eq([made['chapter-as-title'].report.notes, made['chapter-as-title'].report.title.from], [[], 'source'], 'the only \\chapter of a source without \\title is its title');
eq([made['bold-of-libertine'].report.notes, made['bold-of-libertine'].outline.includes('alt=bold 3.4')], [[], true], 'the bold font of a class with a name of its own is heard where the caption gives it a meaning');
eq(made.theorems.report.notes, [], 'the square that ends a proof stands in the row of the number of an equation, and is read behind it');
eq(made['head-with-drawing'].report.notes, [], 'a sign in the head of each page is no drawing without words');
eq(made['calculation-in-array'].report.notes.filter((n) => n.kind === 'table'), [], 'neither the lines of a calculation nor a list of names and what they mean lack a head');
eq([made.drawnparts.report.notes, made.drawnparts.report.figures.map((f) => f.line)], [[], [24, 32, 34]], 'each drawing in a formula or in the text is a figure the author can describe, but an arrow has its name');
eq([made['arrows-drawn-by-hand'].report.figures.length, (made['arrows-drawn-by-hand'].outline.match(/alt=(?:up|down|left|right|left right) arrow/g) || []).length], [1, 22], 'arrows drawn by hand are told by their way; a line without a tip is none');
eq((made['highlighted-best'].outline.match(/alt=bold \d+/g) || []).length, 3, 'what is highlighted is told where the table has one look only, and the caption speaks of the best');
eq((made['ends-of-proofs-in-formulas'].outline.match(/alt=end of proof/g) || []).length, 8, 'the square of \\qedhere ends the proof, a drawn one and a letter');
check(!/wedge|a diagram|Link$|Link: $|et logique/m.test(made['diagram-of-duals'].outline) && made['diagram-of-duals'].outline.includes('B majuscule indice 0 dual; flèche'), 'a diagram with a name of the author and a dual is told in French, and the link of (2) is no empty one');
eq((made['a-dash-at-the-end-of-a-line'].outline.match(/- 2023/g) || []).length, 3, 'a dash with a blank before it keeps the one behind it where the line ends');
eq(['babel-left-in-english', 'boxes-in-another-language'].map((name) => (made[name].outline.match(/lang=en-US: .{12}/g) || [])), [['lang=en-US: This paper t'], ['lang=en-US: I want you t', 'lang=en-US: the board is', 'lang=en-US: stones in a ']], 'the words tell the language where babel was left in another, and in the boxes of a figure');
check(['coma con k distinto', ', si, q', 'abre comillas inagotable cierra comillas', 'm igual a 0 coma 1', 'i igual a 0, coma, 1', 'subíndice V mayúscula, abre'].every((words) => made['small-words-and-places'].outline.includes(words)) && !/P lang=en-US: (?:Ana|Dep|Le)/.test(made['small-words-and-places'].outline), 'small words typed between gaps, a current and an index, two equations, and the names below a title');
check(!/en-US|indice et exposant/.test(made['boxes-by-themselves'].outline) && (made['boxes-by-themselves'].outline.match(/alt=fin de la démonstration/g) || []).length === 2, 'a box in a paragraph of its own is told in the language of the paper, and the et of H_{et} is no "et"');
check(made['ends-of-proofs-in-formulas'].outline.includes('alt=square p to square, equation (2)'), 'and a square of the formula stays in it');
check(made['ends-of-proofs-in-formulas'].outline.includes('g colon capital A to capital B; a maps to a squared'), 'a map set in an array is no table');
eq((made['colour-said-in-the-text'].outline.match(/alt=(?:red|blue) \d/g) || []).length, 6, 'a colour is told that only the text gives a meaning, also of a table without a caption');
eq((made['rows-counted-without-a-head'].outline.match(/TH: (?:Le mur|Ce que)/g) || []), ['TH: Ce que'], 'where the rows count from the first one, R1, that is no head');
eq((made['addresses-with-drawn-underscores'].outline.match(/muro\\_viejo/g) || []).length, 2, 'an underscore drawn as a line behind a backslash is heard');
eq(made['thesis-named-by-a-chapter'].report.title.text, 'Capítulo 1 Los muros del patio', 'a paper is not named after its thanks or its contents');
eq((made['levels-of-code'].outline.match(/alt=indent \d/g) || []).map((x) => x.slice(-1)).join(''), '123210' + '12101' + '10', 'the level of a line of code is told where it changes, and not in a drawing of signs or for words placed by blanks');
eq([/TH: (?:The wheel|Nobody|I go|I know)/, /TD: (?:upper|lower|old) mill/].map((is) => is.test(made['names-beside-blanks'].outline)), [false, false], 'sentences name no rows where one head stands for two columns; the names beside blanks do');
eq(['underlined', 'bold', 'italic'].map((look) => (made['looks-that-captions-explain'].outline.match(new RegExp(`alt=${look} `, 'g')) || []).length), [8, 3, 5], 'a line below a number with what stands beside it, or below a formula, and italics are told where the caption says what they mean');
eq([/TH: (?:9|2\.4|\[)/, /alt=sub 2/].map((is) => is.test(made['rows-alike-without-a-head'].outline)), [false, true], 'a first row like all others is no head, and a small number set lower is told as such');
eq((made['marks-told-alike'].outline.match(/alt=mark \d/g) || []), ['alt=mark 1', 'alt=mark 2', 'alt=mark 1'], 'the marks of one list of authors are told alike, also where only one has its place');
{
  const says = (name, ...parts) => parts.filter((part) => !made[name].outline.includes(part));
  eq(says('steps-and-code-together', 'alt=indent 3, if', 'alt=indent 4, total', 'alt=indent 1, -'), [], 'a line of code with many words is no sentence, and a list of a prompt has levels');
  eq(says('code-of-many-kinds', 'alt=indent 2, <wood/>', 'alt=comment:'), [], 'XML has levels, and what \\COMMENT sets in braces is a comment');
  eq(says('gains-titles-and-turned-pages', 'TH: Name of the mill\n      TD: Upper mill', 'alt=dagger'), [], 'a list of facts has no head');
  eq(says('odd-corners-and-panels', 'TH: (2)', 'TD [2x1]: not measured', 'alt=all blue: script capital L sub all'), [], 'numbers of columns below the title of a panel are heads, a cell that stands for all values is none, and a look comes before the name of its row');
  eq(says('long-and-paired-tables', 'Caption: (a) In spring\n  Table', 'Caption: (b) In autumn\n  Table'), [], 'the name of a part of a table comes before the part');
  eq(says('code-over-the-page', 'TH: Upper mill (Oar)'), [], 'what stands in brackets below a name is of that row');
  eq(says('odd-corners-and-panels', 'TH: North\n      TH: Upper', 'TH: North\n      TH: Lower'), [], 'where the first name comes again the second one names the row too');
  eq(says('cells-in-parts', 'TD: 12.5', 'TD: 3 ± 0.4', 'alt=green circle', 'TH: %'), [], 'numbers in two columns are one, dots that differ by their colour have it, and units name columns');
}
eq((made['names-of-all-rows-or-none'].outline.match(/T[DH]: (?:Wind|Upper|Lower|Old-18|Hill|Dale|Moor|Coast-34|Shore)$/gm) || []).filter((x) => x.startsWith('TD')), [], 'of the rows of a table all have a name as head, or none');
eq([(made['boxes-that-end-proofs'].outline.match(/alt=end of proof/g) || []).length, made['boxes-that-end-proofs'].report.figures.length], [8, 0], 'a box ends a proof typed by hand however it is drawn, and is no picture to describe');
eq([(made['boxes-behind-statements'].outline.match(/alt=end of proof/g) || []).length, (made['boxes-behind-statements'].outline.match(/alt=box$/gm) || []).length], [4, 2], 'a box in a statement or a remark ends no proof and says nothing; one that is spoken of is told, and one behind words that are neither');
eq([(made['boxes-of-a-class'].outline.match(/alt=end of proof/g) || []).length, (made['boxes-of-a-class'].outline.match(/alt=(?:square|box)|Figure/g) || []).length], [4, 1], 'the box of a class kept as a picture ends its proofs, \\qed behind remarks and propositions says nothing, and behind what is neither it is a square');
eq((made['boxes-that-end-proofs-by-hand'].outline.match(/alt=(?:end of proof|square)$/gm) || []), ['alt=end of proof', 'alt=square', 'alt=end of proof', 'alt=end of proof', 'alt=square'], 'a box typed by hand ends what is said to be a proof, also each in a section of proofs, and is a square elsewhere');
eq((made['proofs-inside-statements'].outline.match(/alt=(?:end of proof|square|box)$/gm) || []).length, 4, 'a proof set before the end of what it proves ends with its box, and the remark and the theorem say nothing');
/** The tables of an outline: for each the number of heads in each row. */
const headsOf = (name) => made[name].outline.split(/^ *Table$/m).slice(1).map((t) => t.split(/^ *TR$/m).slice(1).map((r) => (r.match(/^ *TH/gm) || []).length).join(''));
eq(headsOf('heads-by-kind-without-lines'), ['4111', '44111', '411', '311', '311', '4111', '111', '111', '111'], 'without a line the first row is a head where it differs in kind: words over values, years over counts, painted or slanted; closed | closed | closed, words over words and 10 | 100 | 1000 are none');
eq(headsOf('values-that-are-no-heads'), ['111', '111', '4111111', '311', '311', '3111'], 'values with notes or errors are no heads, and the titles of groups of years are');
eq(headsOf('deep-heads-and-names'), ['23511', '4411', '3411', '411411', '5312131', '42121', '42121', '42121', '4111111', '1411'], 'all rows of a head and the names of all groups are heads, whatever sets the table');
/** The first two words of each block at the top of an outline, with its role. */
const topOf = (name) => made[name].outline.split('\n').filter((l) => /^\S/.test(l)).map((l) => l.split(/\s+/).slice(0, 3).join(' '));
eq(topOf('authors-in-a-table').slice(1, 12).map((l) => l.slice(3)), ['Anna Miller', 'School of', 'anna@mill.example', 'Bert Baker', 'Bakers College', 'bert@mill.example', 'Cara Oar', 'Institute of', 'Dora Weir', 'School of', 'Upper Town,'], 'authors beside each other in a tabular are told one by one, each with house and address');
eq(topOf('floats-behind-what-they-part').slice(3), ['P: The program', 'P: def mill(n):', 'P: return 2', 'Sect', 'P: The upper', 'L', 'Sect', 'P: The old', 'BlockQuote', 'Sect', 'P: Theorem 1.', 'P: Proof. It', 'P: The mill', 'Note: A word'], 'a float stands behind the program, the list or the saying that a sentence with a colon leads to, and "A word at the side" has no mark');
eq((made['floats-behind-what-they-part'].outline.match(/end of proof/g) || []).length, 1, 'the box amsart types as a letter ends a proof');
eq(topOf('rows-of-a-float-in-a-paragraph').filter((l) => /^P: The/.test(l)), ['P: The upper', 'P: The new'], 'the rows of a float end no line of the paragraph around it');
eq((made['rows-whose-numbers-are-bold'].outline.match(/alt=all .*|TH: (?:Apples|Pears|Plums|Figs)$/gm) || []).filter((x) => /^alt/.test(x)).map((x) => x.replace(/^alt=/, '')), ['all numbers bold: capital S sub dry', 'all numbers bold: Small', 'all bold: Flat'], 'a row is all bold only with its name');
eq((made['rows-whose-numbers-are-bold'].outline.match(/TD: (?:Apples|Pears|Plums|Figs)$/gm) || []), [], 'a stroke in the last row takes no name its head');
{
  const rows = (name) => made[name].outline.split(/^ *TR$/m).slice(1).map((r) => (r.match(/^ *T[DH].*$/gm) || []).map((c) => c.trim()));
  const broken = rows('rows-broken-by-hand').filter((r) => /Mill 7|Long Hall|Upper Mill/.test(r[0]));
  eq(broken.map((r) => r.length), [3, 3, 3], 'a row broken into lines by hand is one row');
  check(/^TH: Long Hall \(tiles floor\)$/.test(broken[1][0]) && /only in the definition of the mill/.test(broken[1][2]) && /as is well-known/.test(broken[2][2]), `a word cut at the end of a line is whole, and one with a hyphen keeps it: ${broken}`);
  eq(rows('rows-broken-by-hand').filter((r) => /^TD: (?:14|15|16)$/.test(r.at(-1))).length, 3, 'rows that lack a name or have a bracket of their own stay rows');
  eq(rows('rows-broken-by-hand').filter((r) => /^TH: Way \d$/.test(r.at(-3))).length, 4, 'a name below a name begins a row, with a line between them or without');
  eq(rows('notes-in-cells-of-numbers').filter((r) => / kiln$/.test(r[0]) && r.slice(1).some((c) => c.startsWith('TH'))), [], 'the words of a note in a cell make no head of its number');
  check(/^P: Anna Miller 1, ∗ and Ben Oar 2\n {2}Reference\n {4}Span alt=mark 1$/m.test(made['authors-of-a-letter'].outline), 'the marks of authors are told in a paper without headings');
}
eq((made['cases-by-their-sign'].outline.match(/a value in 2 cases; case 1: .*, for plus; case 2: .*, for minus; end cases$/gm) || []).length, 2, 'cases whose condition is a sign alone are told as cases');
eq((made['levels-of-proofs-and-queries'].outline.match(/alt=indent \d+, (?:ON|omega|have|and)$/gm) || []).map((x) => x.slice(4)), ['indent 3, and', 'indent 2, have', 'indent 4, omega', 'indent 2, ON', 'indent 2, ON'], 'steps of proofs and parts of queries have their levels, though they are words');
eq((made['captions-below-their-tables'].outline.match(/^ *(?:Caption: (?:\([ab]\)|Table \d|Figure \d)|Table$|Figure)/gm) || []).map((x) => x.trim().replace(/Caption: /, '')), ['Table 1', 'Table', 'Table 2', 'Table', 'Table 3', '(a)', 'Table', '(b)', 'Table', 'Table 4', 'Table', 'Table 5', 'Table', 'Table 6', 'Table', 'Figure', 'Figure 1'], 'the caption of a table is told before it, wherever it stands, and that of a figure as on the page');
check(made['transpose-and-nought-in-one-power'].outline.includes('w superscript capital T 0'), 'a formula may end in a power T0');
check(/Lower \[2\] 1\n +Link: 2\n +Reference/.test(made['note-behind-citation'].outline), 'a raised 1 behind a citation calls for a note, and is no power');
check(made['mark-drawn-in-a-formula'].outline.includes('Formula alt=n plus red square'), 'a coloured mark drawn in a formula has its name there, and does not stop the writer');
eq([made['drawn-cells'].outline.match(/drawing: (wire|gate)/g).length, /row 1: [^,]*, 1; row 2: 0, [^;]*;/.test(made['drawn-cells'].outline)], [12, true], 'each drawing in the cells of a formula is told once, and so are the cells beside it');
const asked = (name) => made[name].report.figures.map((f) => (f.command ? [f.line, f.command, f.times, f.inFormula] : [f.line]));
eq([asked('drawn-cells'), asked('drawn-kept')], [[[3, 'wire', 8, true], [4, 'gate', 4, true]], [[3, 'kept', 4, true], [4]]], "a command's drawing is asked about once, where it is defined");
eq(asked('drawn-named'), [[9, 'CBcopier', 2, true], [24], [26], [26], [12, 'loopAround', 3, true], [28], [28], [28], [28], [14, 'arrow', 2, true], [36], [38]], 'but at its places with other arguments, in a package, in a group, and in a formula where its definition says decoration');
eq([made['drawn-named'].report.described, made['drawn-named'].report.decorative], [8, 1], 'what is said where a command is defined holds wherever it draws');
eq(made['drawn-copied'].report.notes.map((n) => [n.kind, n.line]), [['copied', 3]], "drawings shown by \\copy, which pdfTeX does not record, are not lost in silence");
eq(made['drawn-rows'].outline.match(/Figure alt/g).length, 8, 'rows and tables of nothing but drawings are kept, a line between rows is none');
{
  // x, a set, fractions, cases, a matrix, align, an equation of its own, aligned, multline
  const { outline, report } = made['drawn-places'];
  eq([outline.match(/drawing: wire/g).length, outline.match(/Figure alt/g).length, report.decorative], [14, 2, 1], 'a drawing is told once wherever it stands in a formula, and is a figure where it is all of one');
  check(['capital Y equals 2; row 2: 4, drawing: wire', 'P: (4)\n  Figure alt', 'capital A arrow with f above capital B, 1; row 2: 2, 3', 'capital A arrow with f above capital B, if x; case 2: 0, else', 'above capital B; capital Y equals 2'].every((x) => outline.includes(x)), 'and takes nothing beside it along, nor does an arrow with a label');
}
// a comment over a word stands behind it, not in it
{
  const { textOf } = require(path.join(access, 'elements.js'));
  const cut = [];
  const look = (x) => (x.kids || []).forEach((k, i) => { if (['Annot', 'Form'].includes(k.role)) cut.push([k.role, textOf({ kids: x.kids.slice(0, i) }).split(' ').at(-1), textOf({ kids: x.kids.slice(i + 1) }).split(' ')[0]]); look(k); });
  made['comments-and-fields'].web.doc.forEach(look);
  eq(cut, [['Annot', 'slowly,', 'and'], ['Annot', 'each', 'autumn.'], ['Annot', 'old.', ''], ['Form', 'mill:', ''], ['Form', 'Sundays', ''], ['Annot', '12', '']], 'each comment and each field stands behind a whole word');
}
eq(['pictures-in-lines', 'pictures-alone', 'clipped-pictures'].map((name) => [made[name].outline.match(/drawing without a description|Figure alt/g).length, made[name].report.figures.length]), [[5, 5], [10, 3], [3, 3]], 'pictures in the lines of a formula, alone in one or in a table, and clipped ones are told, those of one command asked about once');
check(made.figures.outline.includes('alt=Bars: 50 % in May & June'), "a description's escapes are turned back, and it wins over a comment");
check(made.figures.outline.includes('alt=A line that rises, 5 % a day.'), "a drawing's description, as PGF's /.try has it");
check(made.figures.outline.includes('alt=Größe of the \\emph{wheel}, 50 % & more.'), 'a description in a comment is no LaTeX');
eq(made.figures.report.fonts, [{ name: 'Helvetica', standIn: null, pages: [1, 2], graphic: 'plot.pdf' }], "a figure's missing font is reported, once");

// ---- captions without a float ----
eq(made.pictures.report.figures.map((f) => [f.label, f.part, f.parts, f.caption]), [[null, 1, 1, null], [null, 1, 1, null], ['Figure 1', 1, 1, 'Left wheel.'], ['Figure 2', 1, 1, 'Right wheel.'], ['Figure 3', 1, 1, 'Above.']], 'a float with several captions gives each picture its own');
eq(made.pictures.report.notes.map((n) => [n.kind, n.line]), [['decoration', 47], ['title', null]], 'the only picture of a captioned figure without words is asked about');
eq(made.pictures.report.title, { text: '1 Grain (rye) [and wheat] in Table 2', from: 'none' }, 'without a title the first heading names the PDF');

// ---- a name that no \title tells ----
eq(['exam-named-in-its-head', 'name-in-the-middle', 'name-on-a-cover'].map((name) => made[name].report.title), ['Exam 1', 'Baking Course II Sample Final', 'Syllabus of Baking'].map((text) => ({ text, from: 'page' })), 'an exam is named by its head, its first line or its cover');
eq(made['exam-named-in-its-head'].outline.split('Due: Monday').length, 2, 'what the head of every page says is told once, before the questions');
eq(made['exam-named-in-its-head'].report.notes.map((n) => n.text), ['The source has no \\title, so the PDF is named after the head of its first page: "Exam 1"'], 'and the author is told where the name is from');
eq(made.boxes.report.figures.map((f) => [f.label, f.caption]), [['Figure 1', 'The wheel.']], 'the caption of \\captionof belongs to the picture in its box');

eq(['name-after-a-dedication', 'name-below-the-head', 'name-not-when-due'].map((name) => made[name].report.title), [{ text: 'Notes on the mill', from: 'none' }, { text: 'Exercise sheet 3: Rivers', from: 'page' }, { text: 'Exercise 1', from: 'none' }], 'a dedication, a term or a day when something is due names no document');
eq(['For my mother', 'Winter term 2026', 'Solutions due by Friday at noon'].map((words, i) => made[['name-after-a-dedication', 'name-below-the-head', 'name-not-when-due'][i]].outline.split(`P: ${words}`).length), [2, 2, 2], 'and is told all the same');
eq(made['shares-below-a-head'].outline.split(/^Table$/m).slice(1).map((table) => [...table.matchAll(/TH: (.*)/g)].map((m) => m[1]).slice(0, 2)), [['Level', '95%'], ['Group', '100%'], ['Share at level', '95%'], ['Homework', 'Exam']], 'a first row in letters or on a ground of its own is the head of the shares below it');

check(['exam-named-in-its-head', 'name-below-the-head'].every((name) => made[name].report.notes.some((n) => n.kind === 'title' && n.open)), 'a name taken from a head or a first line is for the author to confirm');

// ---- a character the font does not have ----
{
  // two-byte fonts show glyph 0; this one-letter page is typed by hand
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 99 99]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    '<</Length 34>>stream\nBT /F1 10 Tf 9 9 Td <00410000>Tj ET\nendstream', '<</Type/Font/Subtype/Type0/BaseFont/Rye/Encoding/Identity-H/DescendantFonts[6 0 R]>>',
    '<</Type/Font/Subtype/CIDFontType2/BaseFont/Rye/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/DW 500/FontDescriptor 7 0 R>>',
    '<</Type/FontDescriptor/FontName/Rye/Flags 4/FontBBox[0 0 1 1]/ItalicAngle 0/Ascent 1/Descent 0/CapHeight 1/StemV 1>>'];
  const pdf = pdfOf(objects);
  const at = pdf.indexOf('<00410000>');
  const from = pdf.indexOf('BT /F1');
  const record = `aldine-tags 1 luatex\nN 1 ./main.tex\nE 1 P 0 1 4 1\nB 1 4\nG ${at - from + 1} 1 1 4 1 1 65 0\nG ${at - from + 5} 1 1 4 2 1 0 0\nF 1 Rye\nU 1 65 A\nU 1 0 −\nZ\n`;
  const { report } = tag({ pdf, record: Buffer.from(record), dir: path.join(papers, 'boxes'), rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
  eq(report.notes.filter((n) => n.kind === 'glyph').map((n) => [n.text, n.line, n.page]), [['The font Rye does not have "−", so the page shows an empty box or nothing', 4, 1]], 'is reported with its place');
}
eq(['english-by-babel-only', 'polish-by-polski', 'written-in-koi8-r'].map((name) => made[name].report.language.tag), ['zh-CN', 'pl-PL', 'ru-RU'], 'the letters tell the language where babel names another, and package polski names one');
eq(['signs-in-german', 'signs-in-russian'].map((name) => /(?:composed with|verknüpft mit)[\s\S]*(?:direct|direkte) [sS]um[\s\S]*[tT]ensor/.test(made[name].outline)), [true, true], 'the words of other languages are reasons for the meaning of a sign');
eq(['passages-by-their-words', 'summary-in-danish'].map((name) => [...made[name].outline.matchAll(/^\s*(\w+) lang=(\S+?):?(?= )/gm)].map((m) => `${m[1]} ${m[2]}`)), [['P fr-FR', 'P en-US', 'P en-US', 'P fr-FR'], ['H2 da-DK', 'P da-DK']], 'passages nobody marked have the language of their words');
eq(made['french-by-its-words'].report.language.tag, 'fr-FR', 'a text in French throughout is French, whatever babel names last');
eq([...made['english-half-of-a-french-paper'].outline.matchAll(/^\s*(H\d|Sect) lang=en-US/gm)].map((m) => m[1]), ['H2', 'H3', 'Sect'], 'the headings and tables of an English half have its language');
eq(made['hundred-notes-and-more'].outline.match(/^ +Lbl: \d+/gm)?.map((l) => l.trim()), ['Lbl: 99', 'Lbl: 100', 'Lbl: 101'], 'marks of three digits lead to their notes');
eq(['superscript perp perp', 's superscript 4 minus d', 'e superscript k', 'superscript capital C union'].map((words) => made['indices-and-complements'].outline.includes(words)), [true, true, true, true], 'what stands above is no power');
eq(['1 virgule 482', 'n indice 1, virgule, 0 fin indice'].map((words) => made['comma-of-the-decimals'].outline.includes(words)), [true, true], 'the comma of decimals and the one of indices');
eq(['Span lang=en-US: THE HAY OF THE BARNS', 'P lang=en-US: 1 The weight', 'Caption: Table 1.', 'Span lang=en-US: The weight of the hay in both', 'P lang=en-US: Department of Barns', 'P lang=en-US: Email address', 'point médian virgule v', 'u virgule point médian', 'asymptotiquement équivalent à x rhô', 'point-virgule p divise n', 'indice p exposant n r', '0, virgule, 0, virgule, 1.00001', 'ou si n est pair', 'équation (B)'].filter((words) => !made['hay-between-two-languages'].outline.includes(words)), [], 'English parts of a French paper, and its formulas');
eq(['p divides n implies p is less than', 'chevron gauche D majuscule chevron droit', 'mu parenthèse gauche point médian virgule v', 'crochet droit 0, virgule, 1 crochet gauche intersection', 'alt=crochet droit a virgule f parenthèse gauche x parenthèse droite crochet gauche\n'].filter((words) => !made['brackets-in-french'].outline.includes(words)), [], 'brackets, dots and arrows of a French paper');
eq(['  P lang=en-US: The hay of this summer', '  P lang=la: Foenum siccum', 'x Gedankenstrich y', 'alt=y Strich'].filter((words) => !made['quotations-in-other-languages'].outline.includes(words)), [], 'quotations have their language, and y′ is no y-z');
eq(['suit la loi', 'Formula lang=en-US'].filter((words) => made['hay-between-two-languages'].outline.includes(words)), [], 'no law, and nothing left in English');
eq(['P lang=la: Horreorum', 'P lang=la: Pars altera', 'P: Avena sativa', '−3,39 gradi', '6 virgola 62', 'graffa aperta 0, virgola, 1', 'i uguale a 1, virgola, 2'].filter((words) => !made['hay-in-latin'].outline.includes(words)), [], 'Latin, plants, one decimal and the lists beside it');
eq([...made['letters-by-their-bytes'].outline.matchAll(/^H3.*?: (.*)$/gm)].map((m) => m[1]), ['1.1. Pierres à partir du mur.', '1.2. Étoiles du jardin.', '1.3. Les pierres qui tombent sur les fleurs légères.'], 'headings whose letters the paper makes of single bytes itself');
eq(['alt=2 exposant e\n', 'alt=3 exposant ème', 'alt=2 puissance e\n', 'm égale 0 virgule 40', 'environ égale 1 virgule 738', '0 virgule 40 sur 0 virgule 59', 'égale 0 virgule 2 min', 'gauche 1, virgule, 2 acc', 'i égale 1, virgule, 2', 'encadré a sur b fin encadré plus v', 'encadré x plus y fin encadré', 'alt=13\n', 'alt=1 sur 60, virgule, 1 sur 3600', 'fraction a sur 2 fin fraction point', 'un livre de Gel’fand', 'moins 0.5, virgule, 0'].filter((words) => !made['marks-of-ordinals'].outline.includes(words)), [], 'ordinals, decimals whose comma has no blank behind it, and the frames of xcolor');
{
  const { web } = tag({ pdf: read('marks-of-ordinals', 'main.pdf'), record: read('marks-of-ordinals', 'main.record'), dir: path.join(papers, 'marks-of-ordinals'), rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
  const said = new Set();
  (function visit(list) { for (const x of list) { if (x.pieces) for (const p of x.pieces) if (/^\d+$/.test(p.reads?.text || '')) said.add(p.reads.text); visit(x.kids || []); } })(web.doc);
  eq([...said], ['5200000', '174000'], 'numbers whose thousands stand a little apart are one for every reader');
}
eq([...made['english-around-portuguese'].outline.matchAll(/^\s*(\w+) lang=(\S+): (\S+ \S+)/gm)].map((m) => m.slice(1).join(' ')), ['P en-US Old Stones', 'P en-US A PREPRINT', 'Span en-US That which'], 'a second title behind the dates of the journal, a line of the template, and a quotation');
eq(made['english-around-portuguese'].outline.includes('P: 1 {ana,rui}@jardim'), true, 'a mark before an address is no part of it');
eq([made['german-named-english'].report.language.tag, /^\s+P lang=en-US: A\. Gardener/m.test(made['german-named-english'].outline), made['german-named-english'].outline.includes('m gleich a durch b')], ['de-DE', true, true], 'German that babel calls English, with a list of references in English');
eq([...made['summary-in-a-line'].outline.matchAll(/^\s*(\w+) lang=(\S+): (\S+ \S+)/gm)].map((m) => m.slice(1).join(' ')), ['Span en-US The Stones', 'Span en-US Abstract: In'], 'a second summary in the paragraph of the first, and a second title');
eq([/lang=en-US: 2020 Math/.test(made['classes-in-spanish'].outline), made['classes-in-spanish'].outline.includes('Primario: 11G05')], [false, true], 'Spanish behind a label of amsart');
{
  const { outline } = made['words-with-accents-in-formulas'];
  const told = ['igual a número de piedras con k manchas', 'es una gráfica de G mayúscula y es un árbol', 'alt=Fläche abre', 'alt=Fläche\n', 'k igual a min abre llave', 'a acento agudo más b acento agudo', 'igual a 6 coma 711 por', 'menos 1 coma 913 mu', 'que 2, coma, 0 menor que p', 'en cierra corchete 0, coma, 1 abre corchete', 'cierra paréntesis, si f abre', 'x subíndice final igual a y subíndice bold igual a 2', 'psi subíndice final barra vertical mayor', 'final igual a sigma\n', '=sigma final igual a 1', 'fracción 1 sobre 4 fin fracción abre paréntesis x', 'menos el conjunto la unión de B mayúscula', '2 coma 59 superíndice más 0 coma 08', 'flecha doble hacia la derecha T', 'g barra vertical superíndice W mayúscula subíndice k fin superíndice', 'f subíndice barra vertical I mayúscula subíndice j', 'f subíndice k\n', 'micrómetros', 'j distinto de 0', 'H2: 3. Los casos del muro', 'superíndice 2\n', 'dibujo sin descripción', 'P: Consultado en', 'P: The Garden Society of London. (2014)', 'P lang=en-US: The Garden Society of London. (2015)', 'P: The Open Garden University'];
  eq([told.filter((words) => !outline.includes(words)), outline.match(/si si |Formula lang/g)], [[], null], 'words with an accent, decimals and conditions of a Spanish paper');
}
eq(made['written-in-koi8-r'].report.title.text, 'Мельницы у реки', 'a title typed in an old encoding');
eq(made['brazilian-by-words'].report.language.tag, 'pt-BR', 'Portuguese by its words is that of Brazil where they say so');
eq(made['drawn-in-postscript'].report.notes.filter((n) => n.kind === 'drawing').length, 1, 'drawings pdfTeX leaves out are reported');
eq(made['hebrew-words'].report.notes.filter((n) => n.kind === 'order').length, 0, 'Hebrew that is turned back is not read backwards');

// ---- a paragraph with more characters than a call takes arguments ----
{
  const words = 'the mill stands where the river turns and nobody comes along it '.repeat(6000).trim().split(' ');
  const record = ['aldine-tags 1 pdftex', 'N 1 ./main.tex', 'E 1 P 0 1 4 1', 'B 1 5'];
  const content = [];
  let at = 0;
  const put = (text) => { content.push(text); at += text.length; };
  words.forEach((word, i) => {
    put(`BT /F1 1 Tf 1 0 0 1 ${20 + (i % 12) * 5} ${14000 - 2 * Math.floor(i / 12)} Tm (`);
    for (const c of word) { record.push(`G ${at} 1 1 4 1 1 ${c.charCodeAt(0)} 0`); put(c); }
    put(') Tj ET\n');
  });
  record.push('F 1 Rye', 'Z', '');
  const pdf = pdfOf(['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[4 0 R]/Count 1>>',
    `<</Type/Font/Subtype/Type1/BaseFont/Rye/Encoding/WinAnsiEncoding/FirstChar 97/LastChar 122/Widths[${'500 '.repeat(26)}]/FontDescriptor<</Type/FontDescriptor/FontName/Rye/Flags 32/FontBBox[0 0 1 1]/ItalicAngle 0/Ascent 1/Descent 0/CapHeight 1/StemV 1>>>>`,
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 100 14400]/Contents 5 0 R/Resources<</Font<</F1 3 0 R>>>>>>', `<</Length ${at}>>stream\n${content.join('')}\nendstream`]);
  const { outline } = tag({ pdf, record: Buffer.from(record.join('\n')), dir: path.join(papers, 'boxes'), rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
  check(record.length > 300_000 && /^P: the mill stands where the river turns/.test(outline) && outline.trim().split('\n').length === 1, 'is one paragraph');
}

// ---- a product is no function ----
{
  const letter = (text, upright = false) => ({ type: 'mi', text, upright });
  const said = (...kids) => mathml({ type: 'mrow', kids }).replace(/^<math[^>]*>|<\/math>$/g, '').replace(/<\/?mrow>/g, '');
  eq(said(letter('h'), letter('ν')), '<mi>h</mi><mo>\u2062</mo><mi>ν</mi>', 'h nu, not h of nu');
  eq(said(letter('f'), { type: 'mo', text: '(' }, letter('x')), '<mi>f</mi><mo>(</mo><mi>x</mi>', 'f of x');
  eq(said(letter('Ω', true), letter('d', true)), '<mi mathvariant="normal" intent="_capital-omega">Ω</mi><mi mathvariant="normal">d</mi>', 'omega, not ohms');
  // MathCAT leaves an element alone that has this mark, and else reads C, I, F
  const curve = { type: 'msub', base: { ...letter('CIF', true), whole: true }, script: letter('k') };
  eq(said(curve), '<msub><mi>CIF\u2063</mi><mi>k</mi></msub>', 'a name in capitals, no carbon, iodine and fluorine');
}

// ---- commands of another driver in the page ----
{
  const bytes = Buffer.from('q put @resources << /ExtGState << /none 5 0 R >> >> 1 0 0 1 5 5 cm 9 (a) Tj Q');
  eq(operators(bytes).map((o) => bytes.subarray(o.from, o.to).toString()), ['q', '1 0 0 1 5 5 cm', '(a) Tj', 'Q'], 'what is no operator and what belongs to none is left out');
}

// ---- a range of codes that goes past the last byte ----
{
  const range = '1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfrange <00fe> <0101> <0030> endbfrange';
  const pdf = pdfOf(['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 99 99]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    '<</Length 34>>stream\nBT /F1 10 Tf 9 9 Td <00fe0101>Tj ET\nendstream', '<</Type/Font/Subtype/Type0/BaseFont/Rye/Encoding/Identity-H/DescendantFonts[6 0 R]/ToUnicode 8 0 R>>',
    '<</Type/Font/Subtype/CIDFontType2/BaseFont/Rye/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/DW 500/FontDescriptor 7 0 R>>',
    '<</Type/FontDescriptor/FontName/Rye/Flags 4/FontBBox[0 0 1 1]/ItalicAngle 0/Ascent 1/Descent 0/CapHeight 1/StemV 1>>', `<</Length ${range.length}>>stream\n${range}\nendstream`]);
  const at = pdf.indexOf('<00fe0101>');
  const record = `aldine-tags 1 luatex\nN 1 ./main.tex\nE 1 P 0 1 4 1\nB 1 4\nG ${at - pdf.indexOf('BT /F1') + 1} 1 1 4 1 1 254 0\nG ${at - pdf.indexOf('BT /F1') + 5} 1 1 4 2 1 257 0\nF 1 Rye\nZ\n`;
  const after = new Pdf(tag({ pdf, record: Buffer.from(record), dir: path.join(papers, 'boxes'), rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null }).pdf);
  const font = after.get(after.get(after.get(after.pages()[0].dict.get('Resources')).get('Font')).get('F1'));
  const map = after.data(after.get(font.get('ToUnicode'))).toString('latin1');
  eq(map.match(/<[0-9a-f]{4}> <[0-9a-f]{4}>/g), ['<00fe> <0030>', '<0101> <0033>'], 'is written code by code, as readers want it');
}

// ---- forms without resources of their own ----
{
  const forms = ['0 0 9 9 re f', '/G Do', 'BT /F1 9 Tf (a) Tj ET'].map((c) => `<</Type/XObject/Subtype/Form/BBox[0 0 9 9]/Length ${c.length}>>stream\n${c}\nendstream`);
  const pdf = new Pdf(pdfOf(['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 99 99]/Contents 4 0 R/Resources<</Font<</F1 5 0 R/F2 5 0 R>>/XObject<</P 6 0 R/Q 7 0 R/G 8 0 R>>>>>>', '<</Length 11>>stream\n/P Do /Q Do\nendstream',
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>', ...forms]));
  const { clean } = require(path.join(access, 'hygiene.js'));
  clean(pdf, new Fonts(pdf, '/nonexistent', null), pdf.pages(), () => null);
  const [paths, outer, words] = ['P', 'Q', 'G'].map((n) => pdf.get(pdf.get(pdf.get(pdf.pages()[0].dict.get('Resources')).get('XObject')).get(n)).dict.get('Resources'));
  eq([paths, [...outer.keys()], [...outer.get('XObject').keys()], [...words.keys()], [...words.get('Font').keys()]], [undefined, ['XObject'], ['G'], ['Font'], ['F1']], 'have what they name of those around them, and not themselves');
}

// ---- a figure names the font of signs readers used to bring along: the order of the free one is its own ----
{
  const cipher = (bytes, key) => Buffer.from(bytes.map((b) => { const c = b ^ (key >> 8); key = ((c + key) * 52845 + 22719) & 65535; return c; }));
  const glyph = (called, width) => Buffer.concat([Buffer.from(`/${called} 6 -| `), cipher([139, 247 + ((width - 108) >> 8), (width - 108) & 255, 13, 14, 14], 4330), Buffer.from(' |-\n')]);
  const body = cipher(Buffer.concat([Buffer.from('\0\0\0\0/lenIV 0 def /CharStrings 2 dict\n'), glyph('beta', 549), glyph('b', 300), Buffer.from('end')]), 55665);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'signs-'));
  fs.writeFileSync(path.join(folder, 'StandardSymbolsPS.t1'), Buffer.concat([Buffer.from('%!\n/FontName /StandardSymbolsPS def\n/FontBBox {0 0 1000 1000} def\n/Encoding 256 array\ndup 98 /beta put\ncurrentfile eexec\n'), body, Buffer.from(`\n${'0'.repeat(512)}\ncleartomark\n`)]));
  const pdf = new Pdf(pdfOf(['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 99 99]/Resources<</Font<</F1 4 0 R>>>>>>', '<</Type/Font/Subtype/Type1/BaseFont/Symbol>>']));
  const font = pdf.get(pdf.get(pdf.get(pdf.pages()[0].dict.get('Resources')).get('Font')).get('F1'));
  fs.writeFileSync(path.join(folder, 'glyphs.tex'), '\\pdfglyphtounicode{beta}{03B2}\n');
  const own = new Fonts(pdf, folder, path.join(folder, 'glyphs.tex'));
  const reads = () => own.meaning(own.info(font), 98);
  eq(new Fonts(pdf, '/nonexistent', null).meaning({ dict: new Map(font), meaning: new Map() }, 98), undefined, 'without the free font nobody knows what b is');
  eq(reads(), 'β', 'who reads a picture before the free font stands in hears a beta');
  eq(own.standIn(font), { name: 'Symbol', standIn: 'StandardSymbolsPS' }, 'the free font of signs');
  eq([reads(), new Fonts(pdf, folder, path.join(folder, 'glyphs.tex')).meaning(own.info(font), 98)], ['β', 'β'], 'and so does who reads it afterwards');
  eq(pdf.get(font.get('Widths'))[98], 549, 'b is a beta there, as wide as one');
  fs.rmSync(folder, { recursive: true });
}

// ---- a font whose glyphs have other widths than its dictionary says ----
{
  const pdf = new Pdf(read('boxes', 'main.pdf'));
  const fonts = new Fonts(pdf, '/nonexistent', null);
  const font = [...pdf.get(pdf.get(pdf.pages()[0].dict.get('Resources')).get('Font')).values()].map((f) => pdf.get(f)).find((f) => pdf.get(f.get('Widths'))?.length > 40);
  const widths = pdf.get(font.get('Widths'));
  const file = pdf.get(pdf.get(font.get('FontDescriptor')).get('FontFile'));
  const programs = () => { const from = pdf.get(file.dict.get('Length1')); return glyphWidths(pdf.data(file).subarray(from, from + pdf.get(file.dict.get('Length2')))); };
  const all = programs();
  const letter = [...all.keys()].find((n) => /^[a-z]$/.test(n));
  const code = letter.charCodeAt(0);
  const at = code - pdf.get(font.get('FirstChar'));
  const before = pdf.get(widths[at]);
  widths[at] = before - 30;
  fonts.agreeWidths(font, new Set([code]));
  const now = programs();
  eq(now.get(letter), Math.round(before - 30), 'the glyph says what the dictionary says');
  all.delete(letter); now.delete(letter);
  eq([...now], [...all], 'the other glyphs stay');
  // a font made small: the glyph's program begins in a subroutine
  const cipher = (bytes, key) => Buffer.from(bytes.map((b) => { const c = b ^ (key >> 8); key = ((c + key) * 52845 + 22719) & 65535; return c; }));
  const [side, wide, zero] = [[139], [248, 136], [139]];
  const small = cipher(Buffer.concat([Buffer.from('\0\0\0\0/lenIV 0 def /Subrs 1 array\ndup 0 4 -| '), cipher([13, 149, 5, 11], 4330), Buffer.from(' |\n/CharStrings 1 dict\n/a 6 -| '),
    cipher([...side, ...wide, ...zero, 10, 14], 4330), Buffer.from(' |-\n')]), 55665);
  const inner = new Set();
  eq([...glyphWidths(small, inner), ...inner], [['a', 500], 'a'], 'a width set in a subroutine');
  inner.clear();
  eq([...glyphWidths(withWidths(small, new Map([['a', 300]])), inner), ...inner], [['a', 300]], 'and after the repair in the glyph itself');
  // a Type 3 font of a drawing program: widths in thousandths, glyphs in 2048ths
  const drawing = pdf.addStream({}, Buffer.from('1139 0 0 0 900 1500 d1\n0 0 9 9 re f'));
  const drawn = new Map(Object.entries({ Subtype: new Name('Type3'), FirstChar: 1, Widths: [556], CharProcs: new Map([['s49', drawing]]), Encoding: new Map([['Differences', [1, new Name('s49')]]]) }));
  fonts.agreeWidths(drawn, new Set([1]));
  eq([pdf.data(pdf.get(drawn.get('CharProcs').get('s49'))).toString(), pdf.data(pdf.get(drawing)).toString().slice(0, 4)], ['556 0 0 0 900 1500 d1\n0 0 9 9 re f', '1139'], 'the drawing says what the dictionary says');
  // a font cut off or made of anything
  for (const bytes of [Buffer.alloc(0), Buffer.alloc(500, 255), pdf.data(file).subarray(900, 1400)]) glyphWidths(bytes);
}

// ---- glyphs named by the number of their character ----
{
  const fonts = new Fonts(new Pdf(read('boxes', 'main.pdf')), '/nonexistent', null);
  const read3 = (differences, codes) => {
    const dict = new Map([['Subtype', new Name('Type3')], ['Encoding', new Map([['Differences', differences.map((x) => (typeof x === 'string' ? new Name(x) : x))]])]]);
    const info = { meaning: new Map(), dict };
    return codes.map((c) => fonts.meaning(info, c));
  };
  eq(read3([0, 's956', 40, 's40', 's41', 97, 's97'], [0, 40, 97]), ['μ', '(', 'a'], 'the number is the character');
  eq(read3([40, 's41', 's42'], [40, 41]), [undefined, undefined], 'only where the codes say the same');
  const { byNumber } = require(path.join(access, 'hygiene.js'));
  const bitmap = { dict: new Map([['Subtype', new Name('Type3')]]), names: { 36: 'a36', 37: 'a41', 12: 'a12' } };
  eq([36, 37, 12].map((c) => byNumber(bitmap, c)), ['$', '', ''], 'the $ of a bitmap font in a picture, as readers take it without a word of ours');
}

// ---- title and language ----
eq(made.headings.report.title, { text: 'Mills of the lower river', from: 'source' }, 'the title without its note');
eq(made.german.report.title.text, 'Mühlen im Österreich', 'a title with accents');
eq(made.german.report.language, { tag: 'de-DE', from: 'document' }, "babel's language");
eq(made['language-of-the-class'].report.language, { tag: 'fr-FR', from: 'words' }, 'a class says that all papers are in English');
eq(made['language-chosen-later'].report.language, { tag: 'es-ES', from: 'document' }, 'most of the paper is behind \\selectlanguage');
eq(made.headings.report.language, { tag: 'en-US', from: 'default' }, 'English when nothing says otherwise');
{
  const record = Buffer.from(String(read('german', 'main.record').toString('latin1')).replace(/ lang \S+/g, ' lang elvish'), 'latin1');
  const { report } = tag({ pdf: read('german', 'main.pdf'), record, dir: path.join(papers, 'german'), rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
  eq([report.language.tag, report.notes.filter((n) => n.kind === 'language').length], ['en-US', 1], 'a language nobody knows here is reported');
}
eq(made.typed.report.title, { text: 'La mouture de la farine en hiver', from: 'source' }, "a title typed by hand above the authors, with the author's own command");
eq(languageOf('ngerman').tag, 'de-DE', 'new German spelling');

// ---- a listing's description stands beside the code and does not replace it ----
check(!/Figure.*turn/.test(made.lists.outline) && made.lists.outline.includes('Code: turn(stone)'), 'the code of a listing is read as it stands');

// ---- the indentation of code ----
{
  // as characters of the line, for readers that take these; pdf.js, MuPDF and Chromium give no blanks at the begin of a line
  const pdf = new Pdf(made.indented.pdf);
  const lines = drawing(pdf, pdf.pages()[0]).split(/\/(?:Code|Span) <</).slice(1).map((s) => [...s.matchAll(/\((\\001)+\)Tj/g)].slice(0, 2).map((m) => (m[0].length - 4) / 4));
  eq(lines[1][0], 5, 'the second line begins with a blank for the new line and four of its own');
  // the first word of a line on another level is an element of its own, with the blanks before it
  eq([lines[9][0], lines[10][0]], [1, 5], 'behind the number of a line too');
}

// ---- addresses over two lines, and underscores that are drawn as lines ----
{
  const pdf = new Pdf(made['addresses-parted'].pdf);
  const text = pdf.pages().map((page) => drawing(pdf, page)).join('');
  eq((text.match(/\/AldSp [\d.]+ Tf\(\\002\)Tj/g) || []).length, 12, 'every drawn underscore between two characters is a character too');
  eq((text.match(/\(\\003\)Tj/g) || []).length, 3, 'an address over two lines is one word: a soft hyphen stands where its line ends');
}

{
  const pdf = new Pdf(made['links-in-feet'].pdf);
  const names = pdf.pages().flatMap((page) => pdf.get(page.dict.get('Annots')) || []).map((x) => textOfString(pdf.get(pdf.get(x).get('Contents'))));
  eq(names, ['Link: 1'], 'the link in the foot of each page, which nothing tells of, is left out');
}
{
  const pdf = new Pdf(made['links-in-formulas'].pdf);
  const names = pdf.pages().flatMap((page) => pdf.get(page.dict.get('Annots')).map((x) => pdf.get(pdf.get(x).get('Contents')).bytes.toString('latin1')));
  eq(names, ['Link: 1', 'Link: w', 'Link: 1', 'Link: M'], 'a link in a formula has the name of what is linked');
}
{
  const pdf = new Pdf(made['long-names'].pdf);
  const name = pdf.pages().flatMap((page) => pdf.get(page.dict.get('Annots')) || []).map((x) => pdf.get(pdf.get(x).get('Contents')).bytes)[0];
  const words = Buffer.from(name.subarray(2)).swap16().toString('utf16le');
  check(words.length < 210 && words.endsWith(' the shadow of the …'), 'a long name of a link ends between two words, and says that it goes on');
}

eq(made['read-chapter-first'].report.title.text, 'Chapter 1 Mills of the Upper Valley', 'bold names below a chapter are no title');
{
  const pdf = new Pdf(made['linked-drawing'].pdf);
  const names = pdf.pages().flatMap((page) => pdf.get(page.dict.get('Annots')).map((x) => textOfString(pdf.get(pdf.get(x).get('Contents')))));
  eq(names.slice(-3), ['Link: Sec. 1', 'Link: \xa72', 'Link: Table 1'], 'a link in a drawing has the name of what is linked, with the word before it');
}

// the € of Times is its C with = over it: a copy of the font says so for that letter alone
const euro = new Pdf(made['euro-over-a-c'].pdf);
const ofC = euro.pages().flatMap((page) => [...euro.get(euro.get(page.dict.get('Resources')).get('Font'))].filter(([n, f]) => /^F\d+$/.test(n) && /NimbusRomNo9L-Regu$/.test(euro.get(f).get('BaseFont')?.name)).map(([, f]) => readToUnicode(euro.data(euro.get(euro.get(f).get('ToUnicode')))).get(67)));
eq(ofC, ['C'], 'the C of a text in Times is a C, though its euro is drawn with one');

// listings breaks a line behind the é of alfabética: the soft hyphen stands behind the accent and its letter, which are read as one, and not within
const broken = new Pdf(made['code-broken-in-a-word'].pdf);
eq(drawing(broken, broken.pages()[0]).match(/EMC\n\/AldSp [\d.]+ Tf\(\\003\)Tj|\(\\003\)Tj/g)?.map((x) => x.startsWith('EMC')), [true], 'a word that goes on in the next line of code is one word');

// « and » of a paper without T1 fonts are the signs of "much less than", also around one letter
{
  const said = [];
  const look = (x) => { if (x.pieces) said.push(x.pieces.map((p) => (p.space || p.newline ? ' ' : '') + (p.text || '')).join('')); else for (const k of x.kids || []) look(k); };
  made['quotes-without-t1'].web.doc.forEach(look);
  const all = said.join('');
  check(all.includes('en «k» grupos') && all.includes('llama «grupos de piedras» en'), 'marks of a quotation set as signs of mathematics are read as such');
}

// \text{Hauteur' }(H'): MathCAT takes a word before brackets for a function, and says "of"
{
  const found = [];
  const look = (x) => { if (x.role === 'Formula' && /Hauteur/.test(x.mathml || '')) found.push(x.mathml); for (const k of x.kids || []) if (k.role) look(k); };
  made['words-in-french-formulas'].web.doc.forEach(look);
  check(found.length === 1 && found[0].includes('</mtext><mo>\u2063</mo>'), 'a name and its sign in brackets are parted in MathML');
}

// the rules on formulas ask for English words: those of the other languages stand beside them, and no word that has other meanings
{
  const { glossOf } = require('../../compiler/access/glosses.js');
  eq(['La matrice transposée du fibré en droites est définie positive.', 'Paarweise disjunkte Mengen einer Lie-Gruppe.', 'El operador adjunto y la suma directa.', 'A convergência fraca no espaço vetorial.', 'Il prodotto cartesiano di due gruppi abeliani.'].map(glossOf),
    ['matrix. positive definite. line bundle. the transpose of. ', 'Lie group. pairwise disjoint. disjoint. ', 'the adjoint. direct sum. ', 'converges weakly. vector space. ', 'abelian group. Cartesian product. '], 'terms of five languages in English');
  const { speaksOf } = require('../../compiler/access/foreign.js');
  eq(['linear unabhängig', 'zeitunabhängige Probleme', 'les variables indépendantes x et t', 'linealmente independientes', 'unabhängige Zufallsvariablen', 'variables aléatoires indépendantes', 'variáveis aleatórias independentes', 'variabili casuali indipendenti'].map((t) => speaksOf('isIndependent', t)), [false, false, false, false, true, true, true, true], 'what is independent by chance, and no other');
  eq(['Le réseau de la compagnie électronique et le genre du corps.', 'La comunidad autónoma y el profesor adjunto.', 'Der Verband der Gärtner und seine Ringe.'].map(glossOf), ['', '', ''], 'words with other meanings tell nothing');
  eq(['La restricción de presupuesto y el subgrupo de pacientes.', 'Le faisceau de lumière et le graphe de la fonction.', 'Die Untergruppe der Befragten.', 'Une variété de blé.'].map(glossOf), ['', '', '', ''], 'nor do a budget, patients, light and wheat');
  eq(['La restriction de f à S.', 'Uma variedade diferenciável.', 'El haz coherente de un grafo.', 'Eine endliche Untergruppe.'].map(glossOf), ['restricted to. ', 'manifolds. ', 'a simple graph. a sheaf. ', 'a finite group. '], 'what they are beside the words of mathematics');
}

// ---- where a line of text ends ----
const ends = new Pdf(made['read-line-ends'].pdf);
const endings = new Map();
for (const page of ends.pages()) for (const [n, f] of ends.get(ends.get(page.dict.get('Resources')).get('Font'))) endings.set(n, readToUnicode(ends.data(ends.get(ends.get(f).get('ToUnicode')))));
const endsDrawn = ends.pages().map((page) => drawing(ends, page)).join('');
// Firefox up to 163 takes no blank that is drawn alone there: it is in the last letter, also when that has an accent or is two letters
for (const last of ['n ', 'l ', 'é ', 'ff ']) check([...endings.values()].some((m) => [...m.values()].includes(last)), `a line's last letter "${last}" holds the blank`);

// a hyphen that divides a word is outside the tags and stays a hyphen: pdf.js drops a soft one, and its search then misses the word
const parted = [...endsDrawn.matchAll(/\/Artifact BMC\n(?:\/(\w+) [\d.]+ Tf )?\[(?:\((-|\\177|\x7f)\)|<(2d|7f)>)\]TJ/gi)];
eq(parted.length, 14, 'hyphens that TeX put in are artifacts: automatic ones and \\-, in cells, links, headings and over a page');
check(parted.every(([, twin]) => !twin || [...endings.get(twin).values()].includes('-')), 'and hyphens for their font');
check([...endings.values()].every((m) => !/\u00ad/.test([...m].filter(([code]) => code !== 3).map(([, t]) => t).join(''))), 'and never soft ones');

// ---- what a reader that knows no ActualText and one that does are told ----
const details = new Pdf(made.details.pdf);
const drawn = details.pages().map((page) => drawing(details, page)).join('');
const actual = [...drawn.matchAll(/ActualText <FEFF([0-9A-F]*)>/gi)].map((m) => Buffer.from(m[1], 'hex').swap16().toString('utf16le'));
for (const c of 'öüéÉñçí') check(actual.includes(c), `${c} is one character`);
check(/\/\w+as16c3ad /.test(drawn), 'an i without its dot, under an accent, is the whole letter');
check(/BDC\n\/\w+as1920 [\d.]+ Tf \[[^\n]*\]TJ\n[^\n]*\n\/AldSp 1 Tf\(\\001\)Tj /.test(drawn), 'and its accent is no letter of its own, for readers that go by the gaps');
const elements = [];
check(/\/Span <<\/ActualText \(seven\)>> BDC/.test(drawn) && !/\/Span ?<<\/ActualText ?<FEFF0073/i.test(drawn), "what the author has said a text reads as is kept, in a mark of ours");
const collect = (v) => { const x = details.get(v); if (Array.isArray(x)) x.forEach(collect); else if (x instanceof Map && x.has('S')) { elements.push(x); collect(x.get('K')); } };
collect(details.root().get('StructTreeRoot') && details.get(details.root().get('StructTreeRoot')).get('K'));
const tables = elements.filter((x) => x.get('S').name === 'Table').map((x) => String(serialise(x.get('A'))));
check(tables.length === 2 && tables[0].includes('/Summary'), "a table's description is its summary");

// ---- numbers ----
eq([0.00283329, 0.5, 1.23456789, -1e-30, 0.1 + 0.2, 100, -0.000012].map(number), ['0.00283329', '0.5', '1.234568', '0', '0.3', '100', '-0.000012'], 'small numbers keep their digits, none has an exponent');

// ---- plain text of LaTeX ----
eq(plain('50\\,\\% of \\emph{M\\"uller} \\& Co.~\\{x\\} --- ``so\'\''), '50 % of Müller & Co. {x} — "so"', 'LaTeX as plain text');

// ---- formulas TeX's fonts alone do not tell ----
const math = (list, { told = {}, fonts = { 1: 'cmmi10', 2: 'cmsy10', 3: 'cmex10', 4: 'cmr10', 5: 'nobodysfont' }, display = false } = {}) => {
  const m = new MathList({ fonts, told: (f, c) => told[`${f} ${c}`], meaning: (f, c) => told[`${f} ${c}`], formula: () => null });
  m.display = display;
  return { tree: row(m.list(list)), unknown: [...m.unknown] };
};
const ord = (c, f, k, more = {}) => ({ t: 'ord', n: { c, f, k }, u: null, b: null, ...more });
eq(speech(math([ord(120, 1, 1, { u: { c: 50, f: 4, k: 0 } })]).tree), 'x squared', 'a power');
const T = { t: 'ord', n: { c: 84, f: 1, k: 1 } };
const copy = { t: 'ord', n: { x: [{ t: 'hb', l: [{ c: 120, f: 1 }] }] }, u: null, b: null };
eq(speech(math([copy, { t: 'kern', w: -374556 }, { t: 'kern', w: 26214 }, copy, { t: 'kern', w: -374556 }, copy]).tree), speech(math([copy]).tree), 'copies drawn over each other for boldness are one');
eq(speech(math([copy, { t: 'kern', w: 26214 }, copy]).tree).length, 2 * speech(math([copy]).tree).length + 1, 'and side by side they are two');
const numbered = (n) => ({ t: 'ord', n: { x: [{ t: 'hb', l: [{ t: '$', s: 0, n }, { c: 120, f: 1 }, { t: '$', s: 1, n }] }] }, u: null, b: null });
const withFormula = (list) => { const m = new MathList({ fonts: { 1: 'cmmi10' }, told: () => null, meaning: () => null, formula: () => ({ type: 'mi', text: 'x' }) }); return speech(row(m.list(list))); };
const hair = { t: 'kern', w: 14562 };
tellBold(new Set('x'));
eq(withFormula([numbered(7), hair, numbered(7), hair, numbered(7)]), 'bold x', '\\bm without a bold font: one box three times, a hair apart');
tellBold(new Set());
eq(withFormula([numbered(7), hair, numbered(7)]), 'x', 'a letter that is bold wherever it stands is called by its name alone');
eq(withFormula([numbered(7), hair, numbered(8)]), 'x x', 'two boxes are two letters');
eq(withFormula([{ t: 'rad', s: null, n: { m: [numbered(7)] }, u: null, b: null }]), 'x', 'a root without a sign only cramps');
eq(withFormula([{ t: 'rad', s: { c: 112, f: 1, k: 2 }, n: { m: [numbered(7)] }, u: null, b: null }]), 'the square root of x', 'a root with one is a root');
const e = { t: 'ord', n: { c: 101, f: 1, k: 1 } };
eq(speech(math([{ t: 'ord', n: { m: [T, { t: 'sp', w: -196608 }, e, e] } }]).tree), 'Tee', 'letters pulled together are a word');
eq(speech(math([{ t: 'ord', n: { m: [T, e, e] } }]).tree), 'capital T e e', 'and a product otherwise');
eq(speech({ type: 'mo', text: 'product integral' }), 'product integral', 'a sign with a name and no character');
const signFonts = { 1: 'cmmi10', 2: 'cmsy10', 6: 'esint10', 7: 'matha10', 8: 'txbsyc' };
eq(mathml(math([{ t: 'op', n: { c: 1, f: 6, k: 8 } }, { t: 'rel', n: { c: 221, f: 7 } }, { t: 'rel', n: { c: 209, f: 7, k: 9 } }, { t: 'rel', n: { c: 44, f: 8 } }], { fonts: signFonts, told: { '6 1': '´', '7 209': '→' } }).tree, false).replace(/<[^>]*>/g, ''), '∫⟶≠', 'signs of fonts whose glyphs have misleading names');
eq(speech(math([{ t: 'rel', n: { c: 63, f: 2, k: 2 } }, { t: 'rel', n: { c: 63, f: 2, k: 2 } }]).tree), 'is independent of', 'two perpendicular signs pulled together');
eq(speech(math([{ t: 'rel', n: { c: 32, f: 2, k: 2 } }, { t: 'bin', n: { c: 0, f: 2, k: 2 } }, { t: 'ord', n: { c: 49, f: 2, k: 2 } }]).tree), 'left arrow minus infinity', 'a minus after an arrow is no part of it');
eq(speech(math([{ t: 'rel', n: { c: 32, f: 2, k: 2 }, u: { c: 50, f: 4, k: 0 } }]).tree), 'left arrow superscript 2', 'an arrow has no powers');
eq(speech(math([{ t: 'ord', n: { m: [] }, u: { c: 121, f: 2, k: 2 } }]).tree), 'superscript dagger', 'a mark with nothing under it');
{
  // Z_v^{'}, R_2{^T}
  const nothing = (more) => ({ t: 'ord', n: { m: [] }, u: null, b: null, ...more });
  const prime = { c: 48, f: 2, k: 2 };
  eq(mathml(math([ord(90, 1, 1, { b: { c: 118, f: 1, k: 1 }, u: { m: [nothing({ u: prime })] } })]).tree, false).replace(/^<math[^>]*>/, ''), '<msubsup><mi>Z</mi><mi>v</mi><mo>′</mo></msubsup></math>', 'a prime in a group is a prime');
  const inGroup = { t: 'ord', n: { m: [nothing({ u: { c: 84, f: 1, k: 1 } })] }, u: null, b: null };
  eq(mathml(math([ord(82, 1, 1, { b: { c: 50, f: 4, k: 0 } }), inGroup]).tree, false).replace(/^<math[^>]*>/, ''), '<msup intent="_($b,_to-the,$h)"><msub arg="b"><mi>R</mi><mn>2</mn></msub><mi arg="h">T</mi></msup></math>', 'a script in a group belongs to what stands before it');
  eq(speech(math([ord(43, 4, 0, { t: 'bin' }), inGroup]).tree), 'plus superscript capital T', 'but not to a sign');
  const step = { t: 'ord', n: { m: [nothing({ u: { c: 107, f: 1, k: 1 } })] }, u: null, b: null };
  eq(speech(math([ord(97, 1, 1), step, ord(100, 1, 1)]).tree), 'a superscript k d', 'nor a small letter that may be that of the next one');
  const [i, n] = [{ c: 105, f: 1, k: 1 }, { c: 110, f: 1, k: 1 }];
  const sum = { t: 'op', s: 2, n: { c: 80, f: 3, k: 3 }, u: n, b: i };
  check(mathml(math([sum, nothing({ b: n }), ord(67, 1, 1, { b: i })], { told: { '3 80': '∑' } }).tree, false).includes('</msubsup><mmultiscripts><mi>C</mi><mi>i</mi><mrow></mrow><mprescripts/><mi>n</mi>'), 'nor to a sum with its limits: \\sum_i^n {}_nC_i');
}
{
  // w^{11}, w^{10} and w^{00} are three things, x^{10} and x^{20} powers
  const digit = (d) => ({ t: 'ord', n: { c: 48 + Number(d), f: 4, k: 0 }, u: null, b: null });
  const raised = (letter, numbers) => numbers.map((number) => ord(letter.charCodeAt(0), 1, 1, { u: { m: [...number].map(digit) } }));
  const told = (formulas) => { const m = new MathList({ fonts: { 1: 'cmmi10', 4: 'cmr10' }, told: () => null, meaning: () => null, formula: () => null, formulas }); return formulas.map((list) => speech(row(m.list(list)))).join('; '); };
  eq(told([raised('w', ['11', '10']), raised('w', ['00'])]), 'w superscript 1 1 end superscript w superscript 1 0; w superscript 0 0', 'pairs of 0 and 1 above a letter are indices where one is 00');
  eq(told([raised('x', ['10', '11'])]), 'x to the power 10 end power x to the 11', 'and powers otherwise');
  eq(told([raised('w', ['00', '11']), raised('x', ['10', '20'])]), 'w superscript 0 0 end superscript w superscript 1 1; x to the power 10 end power x to the 20', 'also of another letter');
}
{
  // \text{no C$_i$}, and q$_i = 3$
  const index = { type: 'msub', base: { type: 'mrow', kids: [] }, script: { type: 'mi', text: 'i' } };
  const inText = (words, formula) => {
    const m = new MathList({ fonts: { 4: 'cmr10' }, told: () => null, meaning: () => null, formula: () => structuredClone(formula) });
    return mathml(row(m.list([{ t: 'ord', n: { x: [{ t: 'hb', l: [...[...words].map((c) => ({ c: c.charCodeAt(0), f: 4 })), { t: '$', s: 0, n: 1 }, { t: '$', s: 1, n: 1 }] }] }, u: null, b: null }])), false).replace(/^<math[^>]*>/, '');
  };
  eq(inText('(a-C', index), '<mrow><mtext>\u00a0(</mtext><msub><mtext>a-C</mtext><mi>i</mi></msub></mrow></math>', 'an index after a word in a formula is that of the word');
  const carbon = row([{ ...index, type: 'msup' }, { type: 'mi', text: 'C' }]);
  check(inText('a', carbon).startsWith('<mrow><mtext>a</mtext><mrow><mmultiscripts><mi>C</mi>'), 'one before a letter is not');
  check(mathml(row([index, { type: 'mo', text: '=' }, { type: 'mn', text: '3' }]), false).includes('<msub><mo>\u2063</mo><mi>i</mi></msub><mo>=</mo>'), 'an index whose letter stands in the text is not given to the sign after it');
}
const unknown = math([ord(120, 1, 1), ord(99, 5, 7)]);
eq([speech(unknown.tree), unknown.unknown], ['x unknown symbol', ['5 99']], 'a character nobody can name is said to be unknown, and reported');
const squared = (a, b) => speech(math([...a].map((c) => ord(c.charCodeAt(0), 4, 0)).concat(ord(b.charCodeAt(0), 4, 0, { u: { c: 50, f: 4, k: 0 } }))).tree);
eq([squared('c', 'm'), squared('Ge', 'V'), squared('A', 'B')], ['cm squared', 'GeV squared', 'capital A capital B squared'], 'a unit whose last letter has the power is one word');
eq(speech(math([54, 46, 50].map((c) => ord(c, 6, 0)), { fonts: { 6: 'cmtt10' } }).tree), '6.2', 'a number in typewriter type is a number');
const circle = math([{ t: 'ord', n: null, u: { c: 14, f: 2, k: 2 }, b: null }]).tree;
eq([speech(circle), mathml(circle).includes('°')], ['degrees', true], 'a degree sign whose number stands in the text');
const accent = (c, f) => speech(math([{ t: 'acc', a: { c, f }, n: { c: 120, f: 1, k: 1 }, u: null, b: null }], { fonts: { 1: 'cmmi10', 4: 'cmr10', 5: 'nobodysfont', 6: 'ntxsy', 7: 'zplbsy', 8: 'mathb10', 9: 'stix-mathit' }, told: { '6 168': '¨', '9 138': '\u030c' } }).tree);
eq([[94, 4], [168, 6], [165, 7], [57, 8], [138, 9], [9, 5]].map((a) => accent(...a)), ['x hat', 'x triple dot', 'x double dot', 'x dot', 'x check', 'x unknown symbol'], "accents of other fonts than Knuth's; one nobody knows is no hat");
const words = (t) => ({ t: 'ord', n: { x: [{ t: 'hb', l: [...t].map((c) => ({ c: c.charCodeAt(0), f: 4 })) }] }, u: null, b: null });
const thin = { t: 'sp', w: 196608 };
eq(mathml(math([ord(121, 1, 1), thin, words('as'), thin, ord(110, 1, 1)]).tree, false).replace(/<[^>]*>/g, ''), 'y\u00a0as\u00a0n', 'thin spaces around words part them from the formula');
const periods = (n) => ({ x: [{ t: 'vb', l: [{ t: 'hb', l: Array(n).fill({ c: 46, f: 4 }) }] }] });
eq(speech(math([{ t: 'op', s: 1, n: { c: 120, f: 1, k: 1 }, u: periods(3), b: null }]).tree), 'x triple dot', 'three periods above a letter');
const sum = { t: 'op', s: 0, n: { c: 80, f: 3, k: 3 }, u: { c: 110, f: 1, k: 1 }, b: { c: 105, f: 1, k: 1 } };
check(mathml(math([sum]).tree, false).includes('<msubsup>'), "a sum's limits stand beside it in the text");
check(mathml(math([{ t: 'style', s: 0 }, sum]).tree, false).includes('<munderover>'), '\\displaystyle puts them above and below');
check(mathml(math([{ t: 'frac', w: 1, n: { m: [sum] }, d: { m: [sum] }, L: null, R: null }], { display: true }).tree, true).includes('<msubsup>'), 'and a fraction puts them beside it again');
eq(speech(math([{ t: 'rad', n: { c: 120, f: 1, k: 1 }, g: { c: 51, f: 4, k: 0 }, u: null, b: null }]).tree), 'the cube root of x', 'a root with a degree');
eq(speech(math([ord(0x1d465, 1), { t: 'rel', n: { c: 0x2264, f: 1 }, u: null, b: null }, ord(0x211d, 1)], { told: { '1 119909': '𝑥', '1 8804': '≤', '1 8477': 'ℝ' } }).tree), 'x is less than or equal to blackboard capital R', "characters a Unicode font's engine has told");

// ---- what the writer finds in the PDF and the source beside the record ----
eq([made.copies.report.notes, made.copies.report.doubts.map((d) => d.check)], [[], ['place']], 'a formula in a box made elsewhere is read where the box is shown');
{
  const pdf = new Pdf(made['links-without-words'].pdf);
  const drawn = pdf.pages().flatMap((p) => { const all = pdf.get(p.dict.get('Contents')); return (Array.isArray(all) ? all : [all]).map((s) => pdf.data(pdf.get(s)).toString('latin1')); }).join('\n');
  eq(drawn.match(/\/Artifact BMC\nq 1 0 0 RG 1 w [\d. ]+ re S Q\nEMC/g)?.length, 1, 'the red frame of a link in the repeated head of a table is drawn, or the pages would not look the same');
  const { StructureWriter } = require(path.join(access, 'structure.js'));
  const frame = (more) => StructureWriter.prototype.frameOf.call({ pdf: { get: (v) => v } }, { annotation: new Map(Object.entries({ Rect: [10, 20, 30, 40], C: [1, 0, 0], ...more })) });
  const style = (S, more = {}) => ({ BS: new Map(Object.entries({ S: new Name(S), W: 1, ...more })) });
  eq([frame({ Border: [0, 0, 2, [3, 2]] }), frame(style('D', { D: [3, 2], W: 2 }))].map((s) => s.split('\n')[1]), Array(2).fill('q 1 0 0 RG 2 w [3 2] 0 d 11 21 18 18 re S Q'), 'a frame of dashes, by both ways to ask for one');
  eq([frame({ Border: [0, 0, 0] }), frame({ C: [] }), frame(style('S', { W: 0 }))], ['', '', ''], 'no frame, nothing to draw');
  eq([frame(style('U')), frame(style('B')), frame({ Border: [5, 5, 1] }), frame({ AP: new Map() })], [null, null, null, null], 'a line below, a raised edge, round corners and a look of its own differ from program to program: the link stays');
}
{
  const pdf = new Pdf(made.theorems.pdf);
  const links = pdf.pages().flatMap((p) => pdf.get(p.dict.get('Annots')) || []).map((v) => pdf.get(v)).filter((a) => pdf.get(a.get('Subtype')).name === 'Link');
  check(links.length > 0 && links.every((a) => pdf.get(a.get('Contents')) instanceof Str && a.has('StructParent')), 'every link says where it leads and belongs to an element');

  const again = (change, source) => {
    const own = new Pdf(read('lists', 'main.pdf'));
    change(own);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'access-'));
    try {
      fs.writeFileSync(path.join(dir, 'main.tex'), source(read('lists', 'main.tex').toString()));
      return tag({ pdf: own.save('1.7'), record: read('lists', 'main.record'), dir, rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
    } finally { fs.rmSync(dir, { recursive: true }); }
  };
  const same = (x) => x;
  eq(again((pdf) => pdf.root().set('Lang', new Str(Buffer.from('nl'))), same).report.language, { tag: 'nl', from: 'document' }, "the PDF's own language stays");
  eq(again(same, (s) => s.replace(/\\documentclass(\[[^\]]*\])?\{\w+\}/, '\\documentclass{beamer}')).report.notes.map((n) => n.kind).filter((k) => k === 'slides'), ['slides'], 'slides are said to be out of scope');
}

// ---- code 0 in a figure's font ----
{
  /** The figure's font and whether the figure shows its code 0. */
  const figureOf = (bytes) => {
    const pdf = new Pdf(bytes);
    const [form] = [...pdf.get(pdf.get(pdf.pages()[0].dict.get('Resources')).get('XObject')).values()].map((v) => pdf.get(v));
    const [font] = [...pdf.get(pdf.get(form.dict.get('Resources')).get('Font')).values()].map((v) => pdf.get(v));
    const strings = operators(pdf.data(form)).flatMap((o) => o.args.flat()).filter((x) => x instanceof Str);
    return { pdf, font: pdf.get(pdf.get(font.get('DescendantFonts'))[0]), zero: strings.some((s) => { for (let i = 0; i + 1 < s.bytes.length; i += 2) if (!s.bytes[i] && !s.bytes[i + 1]) return true; return false; }) };
  };
  eq([figureOf(read('glyphs', 'main.pdf')).zero, figureOf(made.glyphs.pdf).zero], [true, false], 'the empty box of a font is shown as a sign of its own');
  eq(made.glyphs.report.notes.map((n) => n.kind), ['glyph'], 'and the author is told');

  // some programs give code 0 to a character of the font
  const { pdf, font } = figureOf(read('glyphs', 'main.pdf'));
  const glyphs = Buffer.alloc(200);
  for (let i = 0; i < 100; i++) glyphs.writeUInt16BE(i || 54, 2 * i);
  font.set('CIDToGIDMap', pdf.addStream({}, glyphs));
  const result = tag({ pdf: pdf.save('1.7'), record: read('glyphs', 'main.record'), dir: path.join(papers, 'glyphs'), rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
  const after = figureOf(result.pdf);
  const map = after.pdf.data(after.pdf.get(after.font.get('CIDToGIDMap')));
  eq([after.zero, map.readUInt16BE(map.length - 2), result.report.notes.filter((n) => n.kind !== 'language')], [false, 54, []], 'a character with code 0 gets another code, and nothing is wrong with it');
}

// ---- right to left with pdfTeX ----
{
  const { turnedRound, outOfOrder } = require(path.join(access, 'order.js'));
  const { element, leaf } = require(path.join(access, 'elements.js'));
  const says = (role, ...words) => element(role, [leaf(words.map(([text, order]) => ({ kind: 'G', text, order, space: true, stream: { page: {} } })))]);
  const title = says('H1', ['Mills', 1]);
  const misplaced = (...rest) => outOfOrder([title, ...rest], title).map((x) => x.text.trim());
  eq(misplaced(says('P', ['The', 8], ['wheels', 9]), says('P', ['Miller', 2], ['Weaver', 3], ['Smith', 4]), says('P', ['turn', 10])), [], 'an abstract put before the authors, behind the title');
  eq(misplaced(says('P', ['Miller', 2]), says('P', ['turns', 3], ['.', 9]), says('P', ['The', 5], ['wheel', 6], ['and', 7])), [], 'a dot of the contents says nothing');
  eq(misplaced(says('P', ['Miller', 2]), says('P', ['turns', 8]), says('P', ['The', 5], ['wheel', 6], ['and', 7])), ['turns'], 'words further on that the page has elsewhere');
  const stream = {};
  const letters = (places) => places.map((place) => ({ kind: 'G', stream, moment: 1, file: 1, place }));
  eq(turnedRound(letters([1, 2, 3, 9, 8, 7, 6, 5, 20])).length, 5, 'letters against the order of the source');
  eq(turnedRound(letters([1, 2, 3, 2, 4, 3, 5, 6])).length, 0, 'two letters that changed places are none');
}

{
  // \raisebox{1.4ex}{$\sim$}\hspace{-0.9em}C
  const tilde = { t: 'ord', n: { x: [{ t: 'hb', l: [{ t: 'hb', l: [{ c: 24, f: 2 }] }] }] }, u: null, b: null };
  const told = (w, letter) => speech(math([tilde, { t: 'sp', w, s: 0 }, letter], { told: { '2 24': '∼' } }).tree);
  eq(told(-589820, ord(67, 1, 1, { b: { c: 73, f: 1, k: 1 } })), 'capital C tilde sub capital I', 'a tilde in a box, set back over the letter behind it, is its accent');
  eq([told(-110000, ord(67, 1, 1)), told(-589820, ord(49, 4, 0))].map((x) => / tilde/.test(x)), [false, false], 'and a relation where it only stands near, or before a number');
}

{
  // $input\, width$ with package sfmath, and \mathsf{D}
  const sans = (k) => (c) => ({ t: 'ord', n: { c: c.charCodeAt(0), f: 9, k }, u: null, b: null });
  const formulas = [[...'inputwidth'].map(sans(5)), [sans(7)('D')]];
  const m = new MathList({ fonts: { 9: 'cmssi10' }, told: () => null, meaning: () => null, formula: () => null, formulas, isSans: true, isWord: (w) => /^(input|width)$/.test(w) });
  m.typed = ['input', 'width'];
  eq(speech(row(m.list([...[...'input'].map(sans(5)), { t: 'sp', w: 109227, s: 0 }, ...[...'width'].map(sans(5))]))), 'input width', 'words in formulas whose letters are all sans serif');
  eq([5, 7].map((k) => mathml(row(m.list([sans(k)('D')])), false).replace(/<[^>]*>/g, '')), ['D', '\u{1d5a3}'], 'a variable has no face there, \\mathsf has');
}

{
  // poly(dn) = poly(dn) is no sentence, though "poly" is a word of the text; good dn wall is one
  const letters = (run) => [...run].map((text) => ({ type: 'mi', text, face: 'it' }));
  const word = (text) => ({ type: 'mi', text, upright: true });
  const [open, close] = ['(', ')'].map((text) => ({ type: 'mo', text }));
  const typed = (out) => { MathList.prototype.typedSentence.call({ hasWord: (w) => /^(poly|good|wall)$/.test(w), isAbroad: () => false }, out); return out.map((x) => x.text).join(' '); };
  const steps = () => [word('poly'), open, ...letters('dn'), close];
  eq(typed([...steps(), { type: 'mo', text: '=' }, ...steps()]), 'poly ( d n ) = poly ( d n )', 'an operator is no word of a sentence');
  eq(typed([word('good'), { type: 'mspace' }, ...letters('dn'), { type: 'mspace' }, word('wall')]), 'good  dn  wall', 'a sentence in a formula');
  // poly(op(3, x)) + good(fg(x, y)) f g: a command by the comma behind it, and no product of letters that stand there too
  const call = (run, ...inside) => [...letters(run), open, ...inside, close];
  const comma = { type: 'mo', text: ',' };
  eq(typed([word('poly'), open, ...call('op', { type: 'mn', text: '3' }, comma, ...letters('x')), close, { type: 'mo', text: '+' }, word('good'), open, ...call('fg', ...letters('x'), comma, ...letters('y')), close, { type: 'mo', text: '+' }, ...letters('f'), { type: 'mo', text: '+' }, ...letters('g')]), 'poly ( op ( 3 , x ) ) + good ( f g ( x , y ) ) + f + g', 'a line of commands');
}
{
  // what the paper shows to be a power is one, everything else above a letter is a superscript
  const c = (s) => (/\d/.test(s) ? { c: s.charCodeAt(0), f: 4, k: 0 } : { c: s.charCodeAt(0), f: 1, k: 1 });
  const above = (...signs) => ({ m: signs.map((s) => (s === '+' ? { t: 'bin', n: { c: 43, f: 4, k: 0 } } : s === ',' ? { t: 'punct', n: { c: 59, f: 1, k: 1 } } : { t: 'ord', n: c(s), u: null, b: null })) });
  const at = (letter, up, low = null) => ({ t: 'ord', n: c(letter), u: up, b: low && c(low) });
  const formulas = [[at('x', c('2'))], [at('x', c('n'))], [at('x', c('n'), 'i')], [at('w', c('s'))], [at('w', c('s'), 'j')], [at('u', c('1'))], [at('u', c('n'))], [at('y', above('n', '+', '1'))], [at('x', above('n', '+', '1'))], [at('w', above('s', ',', 't'))], [at('v', above('t', '+', '1'), 'i')]];
  const m = new MathList({ fonts: { 1: 'cmmi10', 2: 'cmsy10', 4: 'cmr10' }, told: () => null, meaning: () => null, formula: () => null, formulas });
  eq(formulas.map((list) => speech(interpret(row(m.list(list))))), ['x squared', 'x to the n', 'x sub i superscript n', 'w superscript s', 'w sub j superscript s', 'u superscript 1', 'u superscript n', 'y superscript n plus 1 end superscript', 'x to the power n plus 1 end power', 'w superscript s comma t end superscript', 'v sub i superscript t plus 1 end superscript'], 'powers and superscripts');
}

// ---- records and PDFs that are not whole ----
await throws(async () => readRecord(Buffer.from('hello\n')), 'not a record', 'another file');
await throws(async () => readRecord(Buffer.from('aldine-tags 9 pdftex\nZ\n')), 'version 9', 'a record of another version');
await throws(async () => readRecord(Buffer.from('aldine-tags 1 pdftex\nB 1 4\n')), 'not complete', 'a record cut off');
await throws(async () => readRecord(Buffer.from('aldine-tags 1 pdftex\nE 90000000 P 0 1 1 1\nZ\n')), 'damaged', 'a number of an event far behind the last one');
await throws(async () => readRecord(Buffer.from(`aldine-tags 1 pdftex\n${'E 1 P 0 1 1 1\nE 2 p 0 1 1 1\n'}E 3 U 9 1 1 1 2\nZ\n`)), 'damaged', 'a box from the future');
await throws(async () => readRecord(Buffer.from('aldine-tags 1 pdftex\nE 1 P 0 1 1 1\nB 1 4\nG 0 90000000 1 1 1 1 65 0\nZ\n')), 'damaged', 'a character of a moment that never was');
await throws(async () => new Pdf(Buffer.from('%PDF-1.4\nnothing')).pages(), '', 'no PDF');

/** A PDF of `objects` with a table of where they are. */
function pdfOf(objects) {
  let out = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const n = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return n; });
  const start = out.length;
  out += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${at.length + 1}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
const loop = new Pdf(pdfOf(['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[2 0 R 3 0 R]/Count 2>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 9 9]/Contents 4 0 R>>', '<</Length 5>>stream\nq Q q\nendstream']));
eq(loop.pages().length, 1, 'a page tree that holds itself ends');
const itself = new Pdf(pdfOf(['<</Type/Catalog/Pages 2 0 R>>', '2 0 R']));
await throws(async () => { itself.get(itself.root().get('Pages')); itself.pages()[0].dict.get('x'); }, '', 'a reference to itself ends');
const again = new Pdf(loop.save('1.7'));
eq(again.data(again.get(again.pages()[0].dict.get('Contents'))).toString(), 'q Q q', 'a saved file is read again');
check(again.pages()[0].dict.get('Type') instanceof Name && again.get(again.pages()[0].dict.get('Contents')) instanceof Stream && Str, 'names and streams stay what they are');

// ---- a saved box is read where it is shown ----
{
  const record = readRecord(Buffer.from(`aldine-tags 1 pdftex
N 1 main.tex
E 1 P 0 1 1 0
E 2 M 0 1 2 0
T 2 [{"c":97,"f":1}]
E 3 m 0 1 3 0
E 4 p 0 1 4 0
E 5 P 0 2 1 0
E 6 U 1 2 9 0 4
E 10 p 0 2 12 0
Z
`));
  eq(record.events.slice(5).map((e) => e.code).join(''), 'PPMmpp', 'what happened in the box happens again');
  eq(record.formulas[7], record.formulas[2], 'and its formula is there again');
  await throws(async () => readRecord(Buffer.from('aldine-tags 1 pdftex\nE 1 U 0 1 1 0 4\nZ\n')), 'damaged', 'a box from later moments is refused');
}

// ---- the file's own language and metadata ----
{
  eq(languageOf('ngerman', 'de-CH'), { tag: 'de-CH', from: 'document' }, 'the language the author has written into the PDF goes first');
  eq(languageOf('ngerman', 'no language').tag, 'de-DE', 'what is no language tag does not');
  eq(languageByWords('In the song of the birds is loud and it is heard in the morning. '.repeat(20)), { tag: 'en-US', name: undefined }, 'English by its small words');
  eq(languageByWords('Der Gesang der Vögel ist laut, und man hört ihn auf dem Feld. '.repeat(20)).tag, 'de-DE', 'German by its small words');
  eq(languageByWords('El molino es de las aldeas y se mueve con el viento que viene del mar por los valles. '.repeat(20)).tag, 'es-ES', 'Spanish');
  eq(languageByWords('Le moulin est dans la vallée et les meules tournent avec le vent qui vient du large. '.repeat(20)).tag, 'fr-FR', 'French');
  eq(languageByWords('Mlýn stojí na kopci nad řekou, kde fouká silný vítr. '.repeat(20)), { tag: null }, 'a language not known here stays open');
  eq(languageByWords('Ein Satz.'), null, 'a few words tell nothing');
  eq(['The wheel turns.', 'Ein Satz.', 'Mlýn stojí na kopci.', ''].map(isEnglish), [true, false, false, false], 'but English ones are known by one small word');
  const xmpAfter = (xmp, info = {}, more = {}) => {
    const pdf = new Pdf(read('details', 'main.pdf'));
    if (xmp) pdf.root().set('Metadata', pdf.addStream({}, Buffer.from(xmp), true));
    const own = pdf.get(pdf.trailer.get('Info'));
    for (const [k, v] of Object.entries(info)) own.set(k, new Str(Buffer.from(v, 'latin1')));
    describe(pdf, 'Birds & songs', 'en-US', more);
    const after = new Pdf(pdf.save('1.7'));
    return after.data(after.get(after.root().get('Metadata'))).toString();
  };
  const authors = (inner) => `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">${inner}</rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
  const kept = xmpAfter(authors('<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" pdfaid:part="2"><dc:title><rdf:Alt><rdf:li>Old</rdf:li></rdf:Alt></dc:title><dc:rights><rdf:Alt><rdf:li>CC BY</rdf:li></rdf:Alt></dc:rights><pdfaid:conformance>B</pdfaid:conformance></rdf:Description>'), {}, { isUA: true });
  check(kept.includes('CC BY') && kept.includes('Birds &amp; songs') && kept.includes('<pdfuaid:part>1<'), 'the licence in the metadata stays');
  check(!kept.includes('Old') && !/pdfaid:(part|conformance)/.test(kept), 'the title is said once, and the copy claims no PDF/A');
  check(!xmpAfter(authors('<rdf:Description rdf:about="" xmlns:pdfuaid="http://www.aiim.org/pdfua/ns/id/" pdfuaid:part="1"/>')).includes('pdfuaid:part'), 'a claim of the author to be PDF/UA does not pass for the copy');
  const broken = xmpAfter(authors('<rdf:Description><dc:rights>CC BY</rdf:Description>'), { Author: 'Ada Example' });
  check(!broken.includes('CC BY') && broken.includes('<dc:creator><rdf:Seq><rdf:li>Ada Example<'), 'metadata that is no XML is made anew, with the author');
}

{
  const written = ['12', '-.5', '+3.', '.25', '-0', '0.1', '99999.99999', '123456789012345678', '0.12345678901234567', '1e3'];
  eq(operators(Buffer.from(`${written.join(' ')} SCN 1.2-3 7(a)Tj`)).map((o) => o.args.map((v) => v.bytes?.toString() ?? v)), [written.map(Number), ['a']], 'numbers of a page, plain and odd ones');
}

// ---- what stands in itself very often ends in a refusal, before a walk through it ends the process ----
{
  const { buildTree } = require(path.join(access, 'record.js'));
  const { MOST_PARTS } = require(path.join(access, 'depth.js'));
  const { clean } = require(path.join(access, 'hygiene.js'));
  const recordOf = (...lines) => Buffer.from(['aldine-tags 1 pdftex', ...lines, 'Z', ''].join('\n'));
  const events = (n, begin, end) => [...Array(n).fill(begin), ...Array(n).fill(end)].map((e, i) => `E ${i + 1} ${e[0]} 0 0 0 0${e.slice(1)}`);
  const treeOf = (n, begin, end) => { const { events: list, formulas } = readRecord(recordOf(...events(n, begin, end))); return buildTree(list, formulas); };
  for (const [begin, end] of [['V quote', 'v'], ['A', 'a'], ['D', 'd'], ['I', 'i'], ['Y H2', 'y']]) {
    await throws(async () => treeOf(5000, begin, end), 'nested too deeply', `${begin} 5,000 deep`);
    check(treeOf(MOST_PARTS - 1, begin, end).root, `${begin} below the limit`);
  }
  const boxes = (n) => recordOf('E 1 M 0 0 0 0', 'E 2 m 0 0 0 0', `T 1 ${'[{"t":"ord","s":0,"n":{"x":'.repeat(n)}[]${'},"u":null,"b":null}]'.repeat(n)}`);
  await throws(async () => readRecord(boxes(5000)), 'nested too deeply', 'a formula in boxes');
  eq(readRecord(boxes(60)).formulas.length, 2, 'one as deep as in papers is read');
  // what the service reads of it: a depth nobody can wait for or make shorter by parts is told as one
  const kept = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-nested-'));
  fs.writeFileSync(path.join(kept, 'record'), boxes(5000));
  const pdfs = path.join(papers, 'details/main.pdf');
  const run = spawnSync(process.execPath, [path.join(access, 'child.js'), JSON.stringify({ dir: kept, rootFile: 'main.tex', runIn: '.', engine: 'pdf', original: pdfs, recorded: pdfs, record: path.join(kept, 'record'), out: path.join(kept, 'out.pdf'), fonts: '/nonexistent' })], { encoding: 'utf8' });
  const { ok, reason, nested } = JSON.parse(run.stdout.trim().split('\n').at(-1));
  eq([ok, reason, nested, fs.existsSync(path.join(kept, 'out.pdf'))], [false, 'limit', true, false], 'and the answer says that it is the depth');
  fs.rmSync(kept, { recursive: true });
  eq(readRecord(recordOf('E 1 M 0 0 0 0', 'E 2 m 0 0 0 0', `T 1 [{"t":"said","text":"${'[{\\"'.repeat(2000)}"}]`)).formulas[1][0].text.length, 6000, 'brackets in words are none');
  await throws(async () => new Lexer(Buffer.from('['.repeat(5000))).next(), 'nested too deeply', 'arrays of a PDF');
  const forms = (n) => {
    const pdf = new Pdf(read('details', 'main.pdf'));
    const pages = pdf.pages();
    let inner = null;
    for (let i = 0; i < n; i++) inner = pdf.addStream({ Type: new Name('XObject'), Subtype: new Name('Form'), Resources: new Map(inner ? [['XObject', new Map([['X', inner]])]] : []) }, Buffer.from(inner ? '/X Do' : ''));
    pages[0].dict.set('Resources', new Map([['XObject', new Map([['X', inner]])]]));
    return clean(pdf, new Fonts(pdf, '/nonexistent'), pages, () => null);
  };
  await throws(async () => forms(5000), 'nested too deeply', 'forms that show forms');
  check(forms(50), 'fifty of them are fine');
  // each level said and written once: with twice, 60 would take longer than the universe is old
  let tower = { type: 'mi', text: 'x' };
  for (let i = 0; i < 60; i++) tower = i % 3 ? { type: 'msup', base: { type: 'mi', text: 'x' }, script: tower } : { type: 'mover', base: tower, script: { type: 'mo', text: '¯' }, accent: true };
  check(speech(tower).length > 60, 'a tower of exponents is said');
  check(mathml(tower, false).split('<msup').length === 41, 'and written');
}

// a collection of fonts in the place of one, as a drawing program puts it into a figure
{
  const { firstOfCollection } = require(path.join(access, 'truetype.js'));
  const NAMES = ['glyf', 'loca', 'hmtx', 'maxp', 'name'];
  /** Two fonts with the same tables but for the last one; `own`: the second has glyphs of its own. */
  const collection = (own) => {
    const body = 20 + 2 * (12 + 16 * NAMES.length);
    const file = Buffer.alloc(body + 6 * 8);
    file.write('ttcf');
    file.writeUInt32BE(2, 8);
    [0, 1].forEach((n) => {
      const at = 20 + n * (12 + 16 * NAMES.length);
      file.writeUInt32BE(at, 12 + 4 * n);
      file.writeUInt32BE(0x10000, at);
      file.writeUInt16BE(NAMES.length, at + 4);
      NAMES.forEach((name, i) => {
        file.write(name, at + 12 + 16 * i);
        file.writeUInt32BE(body + 8 * (n && (name === 'name' || (own && !i)) ? 5 : i), at + 20 + 16 * i);
        file.writeUInt32BE(8, at + 24 + 16 * i);
      });
    });
    for (let i = 0; i < 6; i++) file.write(`table ${i} `, body + 8 * i);
    return file;
  };
  const alone = firstOfCollection(collection(false));
  eq([alone.readUInt32BE(0), alone.readUInt16BE(4)], [0x10000, NAMES.length], 'one font, with its tables');
  eq(NAMES.map((_, i) => alone.latin1Slice(alone.readUInt32BE(20 + 16 * i), alone.readUInt32BE(20 + 16 * i) + 8)), NAMES.map((_, i) => `table ${i} `), 'each in its place');
  eq([firstOfCollection(collection(true)), firstOfCollection(alone), firstOfCollection(Buffer.from('ttcf'))], [null, null, null], 'not where the fonts have other glyphs, no single font, no broken one');
}

// the ff at the end of a line, two letters of the file with a virtual font: "off ff" was in the PDF, which no outline shows
{
  const { splitText } = require(path.join(access, 'marks.js'));
  const { NO_LETTER } = require(path.join(access, 'place.js'));
  const { Str } = require(path.join(access, 'pdf.js'));
  const said = (...strings) => { const p = { text: 'ff', as: 'ff ' }; const o = { op: 'TJ', args: [strings.map((x) => new Str(Buffer.from(x)))], owners: strings.map((x) => [...x].map(() => p)) }; return splitText(o, () => ({}), () => null).map((x) => x.as); };
  eq([said('f', 'f'), said('\u001b')], [['ff ', NO_LETTER], ['ff ']], 'a ligature shown in parts is said once');
}

console.log('compiler-accessible-writer: ok');
