/**
 * Slides of beamer in the accessible PDF (apps/compiler/access): fragile
 * frames, whose text beamer writes into one file again and again, the titles of
 * frames, what their themes draw, and frames shown in steps. Needs no TeX.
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
const { readRecord } = require(path.join(access, 'record.js'));
const { Source } = require(path.join(access, 'source.js'));
const { settleRewritten } = require(path.join(access, 'rewritten.js'));
const { Page } = require(path.join(access, 'web.js'));
const { isPageNumber } = require(path.join(access, 'running.js'));
const { isIn, sectionsIn } = require(path.join(access, 'slides.js'));
const { rewrittenFiles } = require(path.join(access, 'index.js'));

const papers = path.join(here, 'fixtures/accessible');
const read = (name, file) => fs.readFileSync(path.join(papers, name, file));
const make = (name, dir = path.join(papers, name), more = {}) => tag({ pdf: read(name, 'main.pdf'), record: read(name, 'main.record'), dir, rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null, ...more });

// ---- the file that beamer writes for every fragile frame ----
{
  const wide = (name) => `\\openout4 = \`${name}'.`;
  const long = `${'chapters/'.repeat(8)}lesson.vrb`;
  const broken = wide(long).replace(/^(.{79})/, '$1\n');
  eq(rewrittenFiles([wide('main.aux'), wide('main.vrb'), 'a word', wide('main.vrb'), broken, broken, ''].join('\n')), ['main.vrb', long], 'the files TeX opened for writing twice, by its log');

  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-slides-')));
  const copy = (name, files) => { const dir = path.join(tmp, name); fs.cpSync(path.join(papers, 'slides-code'), dir, { recursive: true }); for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), text); return dir; };
  /** The places of the letters: { "file line": their text }. */
  const placesIn = (dir, names) => {
    const record = readRecord(read('slides-code', 'main.record'));
    const source = new Source(dir, 'main.tex', record.files);
    settleRewritten(record, source, names);
    const out = {};
    for (const { pieces } of record.streams) for (const p of pieces) if (p.kind === 'G') { const at = `${source.nameOf(p.file)} ${p.line}`; out[at] = (out[at] || '') + String.fromCharCode(p.code); }
    return out;
  };
  const known = placesIn(path.join(papers, 'slides-code'), []);
  eq([known['main.tex 4'], known['main.tex 21']], ['Themillrunsthisloopeachmorning.', 'Themillersignsthelist,andthe'], 'a line beyond the end of the file: each letter is where its frame has it');
  eq([known['main.tex 26'], known['main.tex 29']], ['Onelinesaysit:sieve(rye,2)twice.', 'stop()endstheday.'], 'with the title behind \\begin{frame} and below it');

  const shown = make('slides-code').report.figures;
  eq(shown.map((f) => [f.file, f.line]), [['main.tex', 32]], 'a frame of a picture alone has no words to find it by: the picture has its line');

  // a file as long as the first frame, so that only the log tells that it was written again
  const other = `${Array.from({ length: 30 }, (_, i) => `\\begin{quote}Another frame\\end{quote} \\par ${i}`).join('\n')}\n`;
  const filled = copy('filled', { 'main.vrb': other });
  eq(placesIn(filled, ['main.vrb']), known, 'lines of another frame are not taken for these');
  eq(make('slides-code', filled, { rewritten: ['main.vrb'] }).outline, make('slides-code').outline, 'and nothing is told by them');

  // where the frame is not found, nothing is known of the place
  const gone = copy('gone', { 'main.vrb': other, 'main.tex': read('slides-code', 'main.tex').toString().replace('The mill runs this loop each morning.', '\\input{loop}').replace(/The sacks[^]*?copy of it\./, '') });
  const places = Object.keys(placesIn(gone, ['main.vrb']));
  check(places.includes('null 0') && !places.some((at) => at.startsWith('main.vrb')), 'a place that is not certain is none');
  check(make('slides-code', gone, { rewritten: ['main.vrb'] }).outline.includes('The mill runs this loop each morning.'), 'and the words are told all the same');
  fs.rmSync(tmp, { recursive: true });
}

// ---- titles, and what a theme draws ----
{
  const made = make('slides');
  const lines = made.outline.split('\n');
  const headings = lines.filter((l) => /^H\d/.test(l));
  eq(headings, ['H1: Bread from the lower mill', 'H2: What comes', 'H2: Kinds of flour', 'H2: How much water', 'H2: A loaf'], 'the title of each frame is a heading, and the names of its boxes and the date are none');
  const at = (line) => lines.findIndex((l) => l.trim() === line);
  check(at('H2: Kinds of flour') < at('P: Sorted by ash') && at('P: Sorted by ash') < at('P: Flour is named after its ash.'), 'the title first, then the subtitle, then the frame');
  eq(made.report.figures.map((f) => [f.kind, f.graphic || null]), [['includegraphics', 'example-image-a'], ['drawing', null]], 'bullets, balls and boxes of the theme are no pictures, those of the author are');
  check(made.outline.includes('    Lbl: 2\n    LBody\n      P: Add the water.'), 'the number on a ball is the label of its entry');
  eq(made.report.notes.map((n) => [n.kind, n.open]), [['slides', true]], 'nothing is read at another place than the page has it, and nobody but the author can say that slides are right');

  const html = new Page(made.web, new Map()).write(null);
  const text = html.slice(html.indexOf('<div id="text">'));
  check(/<h2[^>]*>What comes<\/h2>\s*<ul>\s*<li>1 <a[^>]*>Flour<\/a><\/li>\s*<li>2 <a/.test(text), 'the frame with the contents names the sections, on the page for the web too');
}

// ---- a frame in steps ----
{
  const made = make('slides-steps');
  const words = made.outline.replace(/\n\s*/g, '\n');
  const times = (text) => words.split(text).length - 1;
  eq(['H2: The morning', 'P: Light the oven.', 'P: Bake it.', 'P: How long does the dough rest?', 'P: The bowl is covered.', 'TD: 4 cm', 'TD: 7 cm'].map(times), [1, 1, 1, 2, 2, 2, 1], 'what grows is told once, and a step that replaces something is told whole');
  eq(['H2: A sum', 'P: The flour weighs f = 500 grams. w = 0.7f = 350 So take 350 grams of water.'].map(times), [1, 1], 'what is still covered stands beside the page, and is no part of its step');
  eq(['In summer one hour.', 'In winter three hours.', 'A cold kitchen needs more.'].map(times), [1, 1, 1], 'what only one step shows is told too');
  check(words.indexOf('In summer one hour.') < words.indexOf('The bowl is covered.') && words.indexOf('The bowl is covered.') < words.indexOf('In winter three hours.'), 'each in its own step');
  eq(made.report.figures.map((f) => f.graphic || f.kind), ['example-image-a', 'drawing', 'example-image-b', 'drawing', 'example-image-c'], 'two pictures in one place are two, a drawing that is another one by then is two as well, and the one in a title stays');
  check(/H2: Long list I\nL\n[^]*P: Flour\n[^]*H2: Long list II\nL\n[^]*P: Mace\nH2: The sign/.test(words), 'a frame that breaks has each title where its page begins');
  check(words.includes('H2: Section 1 Rising'), 'a frame with the name of a section alone is its heading');
}

// ---- a part of a frame that another one replaces ----
{
  const made = make('slides-replaced');
  const frames = made.outline.split(/^(?=H2: )/m).slice(1).map((f) => f.split('\n').map((l) => l.trim()).filter((l) => /^(?:H2|P|Lbl|Figure)/.test(l)).map((l) => l.replace(/^(?:H2|P): /, '')));
  const steps = (title) => frames.filter(([name]) => name === title).map(([, ...told]) => told);
  eq(steps('Which grain'), [['Is rye a grass?', 'Yes, it is.'], ['Is buckwheat a grass?', 'No, it is not.'], ['Is oat a grass?', 'Yes, it is.']], 'each question is told with its own answer');
  eq(steps('Two cases'), [['First case: the river is high.', 'Then the wheel turns.'], ['Second case: the river is low.', 'Then the wheel turns.']], 'what stands behind a replaced part is told with each');
  eq(steps('Two sides'), [['Cause:', 'Rain', 'Effect:', 'Flood'], ['Cause:', 'Sun', 'Effect:', 'Rain']], 'nothing of a column gets into the other one');
  eq(steps('What grows'), [['Barley', 'Spelt', 'Sown in spring.']], 'a list that grows beside a column is told once');
  eq(steps('With notes').map((told) => told.filter((l) => l.startsWith('Lbl'))), [['Lbl: 1', 'Lbl: 2']], 'and so is a frame whose footnotes come one after the other');
  eq(steps('Covered answer'), [['How many blades has the large wheel?'], ['How many blades has the small wheel?'], ['How many blades has the large wheel? Twelve.']], 'an answer is told in the step that shows it');
  eq(steps('One picture').map((told) => told.length), [2, 2], 'a picture is told in each step');
  eq(made.report.figures.map((f) => [f.graphic, f.line]), [['example-image-a', 51]], 'and its description is asked for once');
}

// ---- what one step shows of another ----
{
  const one = [['a', 0, 0], ['(', 50, 0], ['l', 60, 0]];
  const moved = (by, ...more) => [['a', 7, 9], ['(', 57 + by, 9], ['l', 67, 9], ...more];
  eq([isIn(one, moved(0, ['b', 0, 40])), isIn(one, moved(2)), isIn(one, moved(5)), isIn(moved(0), one.slice(1))], [true, true, false, false], 'all of it moved as a whole, or the number of a formula a little');
  eq(isIn([['l', 60, 0], ['l', 62.5, 0]], [['l', 60, 0], ['i', 62.5, 0]]), false, 'two narrow letters are not one');
}

// ---- drawings that are not the theme's ----
{
  const made = make('slides-by-packages');
  eq(made.report.figures.map((f) => [f.graphic || f.kind, f.line]), [['drawing', 17], ['drawing', 21], ['example-image-b', 28]], 'a chart or a diagram of a package is a picture, one behind a single frame too; a button is none');
  check(/H2: The harbour\nFigure/.test(made.outline), 'the picture behind a frame is told after its title, once for all steps');
  eq(made.outline.split('Formula alt=circle').length - 1, 2, 'a sign that an entry begins with is told beside the ball of the theme');
}

// ---- descriptions in fragile frames ----
{
  const made = make('slides-code-described');
  eq([...made.outline.matchAll(/^Figure alt=(.*)/gm)].map((m) => m[1]), ['A red mill', 'A blue boat'], 'a picture below a verbatim is described by the comment or the option the frame has');
  eq(make('slides-code-once').report.figures.map((f) => [f.file, f.line]), [['main.tex', 12]], 'a picture in the only fragile frame has the place where the author typed it');
}

// ---- texts on which a pattern would try every way ----
{
  const times = [
    () => isPageNumber(`${'0'.repeat(300000)}x`), () => isPageNumber(`${'1 '.repeat(150000)}x`), () => isPageNumber(`${'i'.repeat(300000)}!`),
    () => sectionsIn('\\section['.repeat(20000)), () => sectionsIn('\\section{'.repeat(20000)),
  ].map((run) => { const from = performance.now(); run(); return performance.now() - from; });
  check(times.every((ms) => ms < 3000), `a page number and the names of sections are looked for in little time: ${times.map(Math.round)} ms`);
  eq(['7', '2 / 31', 'Page 3 of 9', 'xii', 'Chapter 3', 'May 2026'].map((text) => !!isPageNumber(text)), [true, true, true, true, false, false], 'and found');
}

const named = make('slides-named-by-sections').outline.split('\n');
eq(named.filter((l) => /^(?:H|P)/.test(l)).slice(0, 4), ['H1: Two mills', 'P: Ada Miller', 'P: 1 March 2026', 'H2: The upper mill'], 'the date of the title page names no contents');
eq(named.filter((l) => /^(?:H|P)/.test(l)).slice(3), ['H2: The upper mill', 'H3: Its wheel', 'P: The wheel has twelve blades.', 'H2: The lower mill', 'H3: Its stones', 'P: The stones are turned each spring.', 'H3: Its rules'], 'a frame that has the name of its section as its title and in the middle says it once');

eq(named.slice(named.indexOf('H3: Its rules') + 1).map((l) => l.trim()).filter((l) => /^(?:P|Lbl|Formula)/.test(l)), ['P: Clean the stones.', 'P: Oil the axle:', 'P: each Monday'], 'a bullet is silent too where an entry holds a centred line');

console.log('compiler-accessible-slides: ok');
