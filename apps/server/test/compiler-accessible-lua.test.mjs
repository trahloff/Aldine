/**
 * The engine side of LuaLaTeX and XeLaTeX documents
 * (apps/compiler/access/lua) on small made-up papers:
 * fixtures/accessible-lua holds each with its PDF and the notes of the marked
 * run. What the writer makes of the record is compared with main.outline;
 * UPDATE=1 writes those anew. Needs no TeX.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq, throws } from './assert.mjs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const access = path.resolve(here, '../../compiler/access');
const { tag } = require(path.join(access, 'tag.js'));
const { writeRecord, leftBehind, shares, areTheSame, dropStrays, dropFeet } = require(path.join(access, 'lua/record.js'));
const { follow, match } = require(path.join(access, 'lua/align.js'));
const { weave } = require(path.join(access, 'lua/events.js'));

const papers = path.join(here, 'fixtures/accessible-lua');
const read = (name, file) => fs.readFileSync(path.join(papers, name, file));
const made = {};
for (const engine of fs.readdirSync(papers).filter((name) => fs.existsSync(path.join(papers, name, 'main.pdf')))) {
  const written = writeRecord(read(engine, 'aldine-marks.txt'), read(engine, 'main.pdf'), { sameEngine: !['xelatex', 'xelatex-rules', 'xelatex-dots'].includes(engine) });
  const result = tag({ pdf: read(engine, 'main.pdf'), record: Buffer.from(written.record, 'latin1'), dir: path.join(papers, engine), rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null, tellsFiles: true });
  made[engine] = { ...written, ...result };
  const file = path.join(papers, engine, 'main.outline');
  if (process.env.UPDATE) fs.writeFileSync(file, result.outline);
  eq(result.outline, fs.readFileSync(file, 'utf8'), `${engine}: the elements`);
  eq(result.report.untagged, [], `${engine}: no words outside the tags`);
  eq(result.report.symbols, [], `${engine}: every character has a meaning`);
}
eq(made.lualatex.exact, true, 'the marks move nothing: the same characters one by one');
eq([made['lualatex-parts'].exact, made['lualatex-koma'].exact], [true, true], 'nor behind commands that find their arguments only there: parts with hyperref, KOMA-Script\'s chapters');
eq(made.xelatex.placed, 1, 'every character of the XeLaTeX PDF is found in the second typeset');

// LaTeX calls its language english where nobody chose one
eq(['lualatex-unnamed', 'xelatex-unnamed', 'lualatex-languages'].map((name) => made[name].report.language.from), ['words', 'words', 'document'], 'who says which language it is');
eq(['lualatex-unnamed', 'xelatex-unnamed'].map((name) => made[name].report.decorative), [2, 2], 'a small picture of a class that is all of a link is no decoration');

// ---- a ligature is its letters for a reader's search, also where XeLaTeX has one character for it ----
const { Pdf, Stream } = require(path.join(access, 'pdf.js'));
const { readToUnicode } = require(path.join(access, 'fonts.js'));
/** All that the fonts on the pages of a PDF say their codes mean. */
const meanings = (bytes) => {
  const pdf = new Pdf(bytes);
  return pdf.pages().flatMap((page) => [...(pdf.get(pdf.get(page.dict.get('Resources'))?.get('Font')) || new Map()).values()])
    .map((f) => pdf.get(pdf.get(f).get('ToUnicode'))).filter((m) => m instanceof Stream).flatMap((m) => [...readToUnicode(pdf.data(m)).values()]);
};
// ---- every character stands in a mark, also a blank that is not seen ----
const { operators } = require(path.join(access, 'content.js'));
for (const [name, { pdf: bytes }] of Object.entries(made)) {
  const pdf = new Pdf(bytes);
  const outside = pdf.pages().flatMap((page) => {
    const contents = pdf.get(page.dict.get('Contents'));
    let depth = 0;
    return (Array.isArray(contents) ? contents : [page.dict.get('Contents')]).flatMap((ref) => [...operators(pdf.data(pdf.get(ref)))].filter(({ op }) => {
      if (op === 'BDC' || op === 'BMC') depth++; else if (op === 'EMC') depth--;
      return depth === 0 && (op === 'Tj' || op === 'TJ');
    }));
  });
  eq(outside.length, 0, `${name}: no text outside the marks`);
}
const isLigature = (t) => /[\ufb00-\ufb06]/.test(t);
const withLigature = Object.keys(made).filter((engine) => meanings(read(engine, 'main.pdf')).some(isLigature));
check(withLigature.length > 0, 'a paper here has such a character');
for (const engine of withLigature) {
  const told = meanings(made[engine].pdf);
  check(!told.some(isLigature) && told.some((t) => /^(ff|ff?i|ff?l)$/.test(t)), `${engine}: it means its letters`);
}

// ---- saved boxes are read where they are shown, however often; numbers a line below their formula belong to it
const alts = [...made['lualatex-boxes'].outline.matchAll(/Formula alt=(.*)/g)].map((m) => m[1]);
eq(alts.filter((a) => a === 'a plus b').length, 3, 'a formula in a box shown three times in the text');
eq(alts.slice(-5, -1).map((a) => a.match(/\(\d\)/g)?.join('')), ['(1)', '(7)', '(2)(3)', '(4)'], 'numbers of equation, \\eqno, align and multline');

eq(made['xelatex-signs'].report.notes.filter((n) => n.kind === 'glyph').map((n) => [n.text, n.line]), [['The font t1xb does not have "—", the font t1xr does not have "—", "“", "”" and "–", so they are missing from the page (6 times), first between "mill" and "or"', 7]], 'the signs its fonts lack are one note');
eq(made['lualatex-boxes'].report.notes.filter((n) => n.kind === 'glyph').map((n) => [n.text, n.line]), [['The font TeXGyrePagella-Regular does not have "ඞ", so the page shows an empty box or nothing', 37], ['The font ptmr8t does not have "ṣ", so it is missing from the page (2 times)', 36]], 'characters that are not on the page are reported, with the line that has them');

// ---- a marked run with errors: the ordinary one had none ----
{
  const { markWithLua } = require(path.join(access, 'lua/index.js'));
  const outAbs = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-marks-'));
  const marked = (done, known) => markWithLua({ known, base: 'main', main: 'main.tex', engine: 'lualatex', outAbs, original: path.join(outAbs, 'main.pdf'), run: async () => { fs.writeFileSync(path.join(outAbs, 'aldine-marks.txt'), 'aldine-marks 1\nZ\n'); return done; } });
  eq(await marked({ code: 0, out: '' }), path.join(outAbs, 'aldine-marks.txt'), 'marks without errors are taken');
  await throws(() => marked({ code: 1, out: 'x\n./main.tex:4: Argument of \\hook_use:nnw has an extra }.\ny' }), 'not once more with the marks', 'those of a run with errors are not');
  await throws(() => marked({ code: 1, out: './main.tex:4: Another error.' }, [{ message: 'Missing $ inserted.', line: 2 }]), 'The document typesets, but not once more', 'nor is a document with errors of its own called free of them');
  const at = async (out) => { try { await marked({ code: 1, out }); } catch (err) { return err.at && [err.at.file, err.at.line, err.at.message]; } return 'taken'; };
  eq(await at('x\n./a/main.tex:4: Argument of \\hook_use:nnw has an extra }.\ny'), ['a/main.tex', 4, 'Argument of \\hook_use:nnw has an extra }.'], 'where TeX stopped');
  eq(await at('x\n! Emergency stop.\n'), [null, null, 'Emergency stop.'], 'an error without a place');
  eq(await at(''), null, 'and none');
  const had = [{ message: 'Undefined control sequence. — \\nosuch', file: 'main.tex', line: 4 }];
  const line = (n, message) => `./main.tex:${n}: ${message}\n`;
  eq(await marked({ code: 1, out: line(4, 'Undefined control sequence.') }, had), path.join(outAbs, 'aldine-marks.txt'), 'those with the errors of the ordinary typeset are taken');
  await throws(() => marked({ code: 1, out: line(4, 'Undefined control sequence.') + line(9, 'Undefined control sequence.') }, had), 'not once more', 'but not with one at another place');
  await throws(() => marked({ code: 1, out: line(4, 'Undefined control sequence.') + line(4, 'Missing $ inserted.') }, had), 'not once more', 'or of another kind');
  const generated = [{ message: 'main.aux (generated) line 8: Package natbib Error: Bibliography not compatible with author-year citations.', file: null, line: null }];
  eq(await marked({ code: 1, out: '/data/p/.aldine-out/main.aux:8: Package natbib Error: Bibliography not compatible with author-year citations.\n' }, generated), path.join(outAbs, 'aldine-marks.txt'), 'nor does one in a file TeX made count as new');
  await throws(() => marked({ code: null, out: '' }), 'not once more', 'nor of one that was ended');
  fs.rmSync(outAbs, { recursive: true });
}

// ---- a document with errors of its own, as one whose class is not made for XeLaTeX ----
{
  const { withErrors } = require(path.join(access, 'index.js'));
  const why = 'Only 60 of 100 characters of the PDF could be told apart in a second typeset with LuaLaTeX.';
  eq(withErrors(why, []), why, 'without an error nothing is added');
  eq(withErrors(why, [{ message: 'Undefined control sequence.', file: 'journal.cls', line: 4 }, { message: 'x' }]), `${why} The document has 2 errors, which may be the reason: fix them, then try again. First error: Undefined control sequence. (journal.cls, line 4)`, 'the refusal tells its first error');
  eq(withErrors('The document changed.', [{ message: 'x' }]), 'The document changed.', 'but not where that is no reason');
}

// ---- another document's marks ----
await throws(async () => writeRecord(read('lualatex', 'aldine-marks.txt'), read('xelatex', 'main.pdf')), 'of 100 characters', 'two different texts are refused, not guessed');
await throws(async () => writeRecord(read('lualatex', 'aldine-marks.txt').subarray(0, 9000), read('lualatex', 'main.pdf')), 'not complete', 'notes cut off');
await throws(async () => writeRecord(Buffer.from('hello\n'), read('lualatex', 'main.pdf')), 'not the notes', 'another file');

/** The marks of a paper without some of its letters: `word`, blanks left out, or as many as `count` from its begin; or without the line `skip` finds. */
const twin = (name, { word, count = word?.length, skip }) => {
  const marks = read(name, 'aldine-marks.txt').toString('latin1').split('\n');
  if (skip) return Buffer.from(marks.filter((l) => !skip(l)).join('\n'), 'latin1');
  const meanings = new Map(marks.filter((l) => l[0] === 'U').map((l) => l.split(' ')).map(([, font, char, text]) => [`${font} ${char}`, text]));
  const letters = marks.flatMap((l, i) => { const f = l.split(' '); const text = f[0] === 'g' && meanings.get(`${f[2]} ${f[3]}`); return /^[A-Za-z]/.test(text || '') ? [{ i, text }] : []; });
  const at = letters.map((x) => x.text[0]).join('').indexOf(word);
  check(at >= 0, `"${word}" stands in the paper`);
  const gone = new Set(letters.slice(at, at + count).map((x) => x.i));
  return Buffer.from(marks.filter((_, i) => !gone.has(i)).join('\n'), 'latin1');
};

// ---- dots before page numbers and the lines of Xy-pic, which the two typesets do not share, hide no lost letter ----
check(made['xelatex-dots'].placed < 0.97, 'dots and lines are what this paper does not share');
for (const [word, where] of [['bridges', 'before the dots of the contents'], ['Frogs', 'between two rows of dots'], ['short', 'above a diagram of Xy-pic'], ['CThe', 'at its end'], ['Thepath', 'below it']]) {
  const { letters, record } = writeRecord(twin('xelatex-dots', { word }), read('xelatex-dots', 'main.pdf'));
  check(letters < 1 && (record.match(/^A /gm) || []).length === word.length, `a word lost ${where} is told`);
}

// ---- nor are the strokes of a long arrow, and a hyphen where a word is divided; a minus and a hyphen in a line are ----
{
  // a row of the page is a string; ~ before a sign: the run repeats it
  const signs = (rows) => rows.flatMap((row, line) => [...row.matchAll(/(~?)(.)/gu)].map(([, repeats, c]) => ({ code: c.codePointAt(0), meaning: c, line, leader: repeats ? line : undefined })));
  const share = (pdf, run) => shares(signs(pdf), signs(run), match([signs(pdf)], [signs(run)])).letters;
  const [above, below] = ['the pipes of the upper tank are drawn as', 'and those of the lower one beside them'];
  eq(share([above, 'A\u2212\u2212\u2212\u2212\u2212\u2192B', below], [above, 'A\u2212~\u2212\u2192B', below]), 1, 'an arrow with more strokes');
  check(share([above, 'A\u2212\u2212\u2212\u2212\u2212\u2192BC', below], [above, 'A\u2212~\u2212\u2192B', below]) < 1, 'a letter behind it');
  check(share([above, 'A\u2212B', below], [above, 'AB', below]) < 1, 'a minus between two letters');
  eq(share([above, 'it rains dur-', `ing the night ${below}`], [above, `it rains during the night ${below}`]), 1, 'a hyphen at the end of a line');
  eq(share([above, 'it has the ef-', `fect of ${below}`], [above, `it has the e\ufb00ect of ${below}`]), 1, 'also within a ligature');
  eq(share([above, `it has the e\ufb00ect of ${below}`], [above, 'it has the ef-', `fect of ${below}`]), 1, 'and the other way round');
  check(share([above, 'a well-known pipe', below], [above, 'a wellknown pipe', below]) < 1, 'a hyphen in it');
}

// ---- a page more than in the run ----
{
  const signs = (rows) => rows.flatMap((text, line) => [...text].map((c) => ({ code: c.codePointAt(0), meaning: c, line })));
  const share = (pdf, run) => shares(pdf.flatMap(signs), run.flatMap(signs), match(pdf.map(signs), run.map(signs))).letters;
  const head = (n) => `Version of May 2030, handed in to the Journal of Corn, ${n} of 3`;
  const [first, second, third] = ['a mill grinds the rye', 'by the quiet river', 'until dusk falls, vexed'];
  eq(share([[head(1), first], [head(2), second], [head(3), third]], [[head(1), first], [head(2), second, third]]), 1, 'the head of a page the run does not have is that of the page before');
  check(share([[head(1), first], [head(2), second], ['Another head, which no other page has', third]], [[head(1), first], [head(2), second, third]]) < 1, 'but not another one');
}

// ---- a ligature the PDF has letter by letter is no loss, a letter beside it is ----
{
  const share = (change) => writeRecord(change ? twin('xelatex-rules', change) : read('xelatex-rules', 'aldine-marks.txt'), read('xelatex-rules', 'main.pdf'), { anyShare: true }).letters;
  eq(share(), 1, 'Th, tt and fi of Linux Libertine');
  for (const [word, where] of [['srst', 'before fi'], ['rstand', 'behind fi'], ['temiller', 'before a point and Th'], ['emillerreads', 'behind Th'], ['ienthem', 'before tt'], ['enthem', 'behind tt']]) {
    check(share({ word, count: 1 }) < 1, `a letter lost ${where} is one`);
  }
}

// ---- LuaLaTeX has the limit of XeLaTeX ----
await throws(async () => writeRecord(twin('lualatex', { word: 'thewellin', count: 100 }), read('lualatex', 'main.pdf'), { sameEngine: true }), 'of 100 characters', 'a passage lost with LuaLaTeX');
{
  const short = writeRecord(twin('lualatex', { word: 'village', count: 2 }), read('lualatex', 'main.pdf'), { sameEngine: true });
  check(!short.exact && short.letters < 0.997, 'a short text that lacks two letters is not refused');
  // a letter in 167 is 0.6 %
  const lacking = (letters, every) => { const text = Array.from({ length: letters }, (_, i) => ({ code: 97, meaning: 'a', line: i })); const { letters: found, lost } = shares(text, text, text.map((_, i) => (i % every === 1 ? -1 : i))); return areTheSame(found, lost); };
  eq([lacking(200, 100), lacking(1600, 167), lacking(2000, 167), lacking(200, 25), lacking(60000, 250)], [true, true, false, false, true], '10 letters may be missing down to 97 of 100, else 99.5 of 100 have to be there');
}

// ---- where a few are lost and the paper passes, the author is told which and where ----
{
  const told = (name, change) => {
    const pdf = read(name, 'main.pdf');
    const { record } = writeRecord(twin(name, change), pdf, { sameEngine: true, anyShare: true });
    return tag({ pdf, record: Buffer.from(record, 'latin1'), dir: path.join(papers, name), rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
  };
  const word = told('lualatex', { word: 'thewellin' });
  check(word.outline.includes('and the well in the village'), 'a few words between others are read there, with their blanks');
  const unsure = ({ report }) => report.notes.filter((n) => n.kind === 'unsure').map((n) => [n.text.match(/^"(.*?)"/)[1], n.page]);
  eq(unsure(word), [], 'and nobody has to look there');
  eq(unsure(told('lualatex', { word: 'Measured' })), [['Measured', 1]], 'the author is told of one at the begin of a note, which may belong to what stands before it');
  const letter = told('lualatex', { word: 'village', count: 1 });
  eq(letter.report.notes.filter((n) => n.kind === 'unsure'), [], 'but not of a letter in a word');
  check(letter.outline.includes('village'), 'which stays there');
  const part = told('lualatex', { word: 'thewellin', count: 400 });
  const { page, text } = part.report.untagged[0];
  check(page === 1 && text.startsWith('the well in the village of'), 'half a page is named with its page, its words apart');
  const long = told('xelatex-rules', { word: 'whatisabovetheline'.slice(1), count: 400 }).report.untagged[0].text;
  check(/^hat is above the line comes first, .* … \(\d+ characters more\)$/.test(long), 'of a longer text its begin, and how much more there is');
  let pictures = 0;
  const picture = told('xelatex-pictures', { skip: (l) => /^w \d+ (14|12)\b/.test(l) && !pictures++ });
  eq(pictures > 0, true, 'the paper has pictures');
  eq(picture.report.notes.filter((n) => /A picture was not found/.test(n.text)).length, 1, 'a picture the second typeset does not have');
}

// ---- matching ----
const page = (text) => [...text].map((c) => ({ code: c.codePointAt(0), meaning: c }));
const words = 'the river leaves the hills here and turns to the south before the old bridge';
eq(follow([page(words)], [page(words)])?.length, words.length, 'the same characters are followed');
eq(follow([page(words)], [page(`${words}s`)]), null, 'one more is another text');
const placed = match([page(words.slice(0, 40)), page(words.slice(40))], [page(words.replace('hills', 'hi11s'))]);
eq(placed.map((j, i) => (j === i ? 1 : 0)).reduce((a, b) => a + b), words.length - 2, 'a page break and two other signs do not disturb the rest');

// one page more than the run: its number is a number all the same, no word of the text
const many = [page(`${words} 1`), page(`${words.replaceAll('the', 'a')} 2`), page('and so on 3')];
const fewer = [many[0], page(`${words.replaceAll('the', 'a')}and so on 2`)];
eq(match(many, fewer).at(-1), fewer[0].length + fewer[1].length - 1, 'the number of a page the run does not have');
// figures on pages of their own before the last text in one typeset, behind it in the other
const last = 'whoever walks along the shore in the evening meets nobody but the keeper of the light';
const figures = Array.from({ length: 6 }, (_, n) => page(`${'abcdef'[n]}`.repeat(9)));
eq(match([page(words), ...figures, page(last)], [page(words), page(last), ...figures]).at(-1), words.length + last.length - 1, 'a long text is found however many pages of figures stand before it');
// the exponent of a table's last cell stands on a line of its own and is no head repeated from the page before
{
  const onLine = (text, line) => page(text).map((c) => ({ ...c, line }));
  const [text, table, on] = [`${words} by 5 cm`, 'rye and oats and other corn weighs 7 g cm', 'and so the river goes on through the town'];
  const run = [page(`${table}-1${text}-1${on}`)];
  const found = match([[...onLine(text, 1), ...onLine('-1', 2)], [...onLine(table, 3), ...onLine('-1', 4), ...onLine(on, 5)]], run);
  eq(Array.from(found.slice(text.length + 2 + table.length, text.length + 4 + table.length)), [table.length, table.length + 1], 'it is that of its own table');
}
// two captions that begin alike, their figures in another order
{
  const piece = (text, moment) => page(text).map((c) => ({ ...c, moment }));
  const [text, first, second] = [`${words} and stops`, 'Fig. 1: mills in the wind of May', 'Fig. 2: bakers at night'];
  const run = [[...piece(text, 1), ...piece(second, 3), ...piece(first, 2)]];
  const found = match([page(text + first), page(second)], run);
  const said = (from, to) => [...found.slice(from, to)].map((j) => run[0][j]?.moment).join('');
  eq([said(text.length, text.length + first.length), said(text.length + first.length)], ['2'.repeat(first.length), '3'.repeat(second.length)], 'each caption has its own beginning');
}
// pieces that begin with the same letter, in another order: each letter goes with its own word
{
  const said = ['the river leaves the hills here', 'Table 1: mills by month', 'and so the river goes on. 0.4', 'The boats lie at the quay', 'Table 2: oars by length', 'nobody walks along the shore', 'The wind blows from there'];
  const pieces = said.map((text, moment) => page(text).map((c) => ({ ...c, moment })));
  const order = [0, 1, 2, 6, 3, 4, 5];
  const found = match([order.flatMap((k) => pieces[k])], [pieces.flat()]);
  eq(Array.from(found, (j) => pieces.flat()[j]?.moment), order.flatMap((k) => Array(said[k].length).fill(k)), 'no first letter is taken from another piece');
}
// one sign for ff in the one typeset, two letters and the end of a line in the other, and the other way round on the next page
{
  const [a, b] = [`${words} the sca\ufb00old carries`, `${words.replaceAll('the', 'a')} the scaf-fold forces`];
  const found = match([page(a), page(b)], [page(a.replace('\ufb00', 'f-f')), page(b.replace('f-f', '\ufb00'))]);
  eq([found[words.length + 8], found[a.length + b.indexOf('f-f')]], [words.length + 8, a.length + 2 + b.indexOf('f-f')], 'each is found on its own page');
}

// the running head stands above "the" on two pages of the PDF and on another one of the run
{
  const piece = (text, moment) => page(text).map((c) => ({ ...c, moment }));
  const head = 'Annals of the mills in the valley, second series, by the millers';
  const [first, second] = ['nobody could tell whether the wind of that autumn was strong enough', 'the wheel turned backwards when the water came from below'];
  const at = first.indexOf('the wind');
  const run = [piece(first, 1), [...piece(head, 9), ...piece(second, 2)]];
  const found = match([page(first.slice(0, at)), page(head + first.slice(at) + second)], run);
  const moments = [...found].map((j) => run.flat()[j]?.moment).join('');
  eq(moments, '1'.repeat(at) + '9'.repeat(head.length) + '1'.repeat(first.length - at) + '2'.repeat(second.length), 'the word belongs to the line it stands in');
}
// the text above a caption goes on with its first letter, on another page of the PDF
{
  const piece = (text, moment, line) => page(text).map((c) => ({ ...c, moment, line }));
  const [text, caption, on] = [`${words}. `, 'Fig. 1: what the wind did to the mill in May', 'For a year nobody went there, and grass grew on the road'];
  const run = [[...piece(text + on, 1), ...piece(caption, 2)]];
  const found = match([[...piece(text, 0, 1), ...piece(caption, 0, 2)], piece(on, 0, 3)], run);
  const moments = [...found].map((j) => run[0][j]?.moment).join('');
  eq(moments, '1'.repeat(text.length) + '2'.repeat(caption.length) + '1'.repeat(on.length), 'the caption keeps its first letter, and the text its own');
}
// a word the finished PDF divides at the end of a column, with a note after it
const torn = match([page(`${words} fail-1 a note of the author, ures are few in the long years`)], [page(`${words} 1 a note of the author, failures are few in the long years`)]);
eq(Array.from(torn.slice(words.length + 1, words.length + 5), (j) => j - words.length), [25, 26, 27, 28], 'the first half is found with the second');

// ---- letters found in words the page does not have, while the run goes straight on, are lost ----
{
  const run = [...'thecranelifts'].map((c) => ({ moment: 1, c })).concat([...'awhitecraneflies'].map((c) => ({ moment: 2, c })));
  const at = (from, n) => Array.from({ length: n }, (_, k) => from + k);
  const to = [...at(0, 8), ...at(19, 5), ...at(8, 5)];
  dropStrays(to, run);
  eq(to.slice(6, 15), [6, 7, -1, -1, -1, -1, -1, 8, 9], 'the rest of those words stands nowhere');
  const whole = [...at(0, 8), ...at(13, 16), ...at(8, 5)];
  dropStrays(whole, run);
  check(!whole.includes(-1), 'a note between two lines is whole');
  // the last words of a column, which the run has on the page before and divides once more
  const column = [...at(0, 9)].map((k) => ({ moment: 1, meaning: `${k}` })).concat(at(0, 41).map((k) => ({ moment: 2, meaning: k === 40 ? '-' : 'x' })));
  const moved = [...at(0, 4), ...at(9, 40), ...at(4, 5)];
  dropStrays(moved, column);
  check(!moved.includes(-1), 'a passage whose place is another one');
}

// ---- a digit that is missing in a line is not the number of a page that is left over ----
{
  const events = [undefined, { code: 'P' }, { code: 'O' }, { code: 'o' }, { code: 'P' }];
  const pdf = [...'of7mills'].map((meaning) => ({ meaning, line: 0 })).concat([{ meaning: '7', line: 1 }]);
  const run = [...'of'].map((meaning) => ({ meaning, moment: 1 })).concat([{ meaning: '7', moment: 2 }], [...'mills'].map((meaning) => ({ meaning, moment: 4 })), [{ meaning: '7', moment: 2 }]);
  const to = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  dropFeet(to, pdf, run, events);
  eq(to, [0, 1, -1, 3, 4, 5, 6, 7, 8], 'the one in the line is lost, the one at the foot is found');
}

// ---- pictures of figures that stand on another page than in the run ----
const [river, mill, word] = [{ kind: 'W', what: 14 }, { kind: 'W', what: 14 }, { kind: 'R' }];
const picture = { picture: true };
eq(leftBehind([river, word], [mill], [picture], new Set()), [word], 'the picture before the next words is theirs, not the one of the figure above');
eq(leftBehind([river], [word], [picture], new Set()), [river], 'without one there, it is the picture behind the last words');
eq(leftBehind([river], [word], [picture], new Set([river])), [], 'but not a second time');

// paragraphs that begin alike, in two orders: each has its own beginning, also where a third one had it
{
  const text = {
    a: 'the mill at the river has two wheels of old oak.', c: 'Fig. 5: The gain of a wheel with more blades.', d: 'Fig. 4: The time a wheel needs for one sack.',
    t: 'Fig. 4 shows how much rye both of them grind.', m: 'Nobody has weighed the flour of the lower mill since the flood came down.', e: 'After that the river was low for a year.',
  };
  const inOrder = (order) => [...order].flatMap((name, n) => page(text[name]).map((x, i) => ({ ...x, moment: n, line: n, is: `${name}${i}` })));
  for (const [pdf, run] of [['acdtme', 'adectm'], ['acdtme', 'ctadme'], ['acdtem', 'admcte']]) {
    const [a, b] = [inOrder(pdf), inOrder(run)];
    eq(Array.from(match([a], [b]), (k) => b[k]?.is), a.map((x) => x.is), `${pdf} and ${run}`);
  }
}

// ---- alignments ----
const event = (code, level) => ({ code, level, arg: 0, file: 1, line: 1, text: '' });
const codes = (events) => weave([undefined, ...events]).lines.map((l) => l.split(' ')[2]).join('');
eq(codes([event('P', 1), event('c', 4), event('c', 4), event('r', 3), event('-', 2), event('c', 4), event('r', 3), event('p', 1)]), 'PARCcCcrRCcrap', 'rows and cells from the ends the engine tells');
eq(codes([event('P', 1), event('c', 4), event('r', 3), event('-', 1), event('c', 4), event('r', 3), event('-', 1), event('p', 1)]), 'PARCcraARCcrap', 'two boxes in a row are two alignments');
check(made.lualatex.record.startsWith('aldine-tags 1 luatex\n'), 'the shared record');

// ---- two tables of one kind, and the page ends in the first one here and in the second one there ----
{
  let line = 0;
  const page = (...rows) => rows.flatMap((row) => { line++; return [...row.replace(/ /g, '')].map((c) => ({ code: c.codePointAt(0), meaning: c, line })); });
  const [head, value] = ['Field Entry', 'Case 60-314/2024-15'];
  const [first, second] = [[...'The first of the two lists of the mill'.split('|')], ['Another list of the same mill below']];
  const pdf = [page('A mill on the river, and what was written there', '49'), page(...first, head, value, '50'), page(head, 'Date of the letter', ...second, head, value, 'Words about the wheel', '51')];
  const run = [page('A mill on the river, and what was written there', '49'), page(...first, head, value, 'Date of the letter', ...second, head, value, '50'), page(head, 'Words about the wheel', '51')];
  const to = match(pdf, run);
  const where = (pages, p, text, from = 0) => { const before = pages.slice(0, p).flat().length; return before + pages[p].map((c) => c.meaning).join('').indexOf(text.replace(/ /g, ''), from); };
  eq(to[where(pdf, 1, '15')], where(run, 1, '15'), 'the end of a cell before the page number is no part of it');
  eq(to[where(pdf, 2, head)], where(run, 1, head), 'a head repeated on the next page is that of its own table');
  const [sides, below, end] = ['on the bank (left) and on the hill (right)', 'The road goes on behind the last house', 'and nobody knows where it ends in winter'];
  const figures = [page('Letters on the mill', 'Figure 1 Wheels', sides, below, '61'), page('Letters on the mill', 'Figure 2 Sacks of rye', sides, end, '62')];
  const later = [page('Letters on the mill', below, end, '61'), page('Letters on the mill', 'Figure 1 Wheels', sides, '62'), page('Letters on the mill', 'Figure 2 Sacks of rye', sides, '63')];
  eq(match(figures, later)[where(figures, 1, sides)], where(later, 2, sides), 'the second line of a caption is no head, though the caption before it has the same words');
}
console.log('compiler-accessible-lua: ok');
