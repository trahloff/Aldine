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
  eq(made.report.notes.map((n) => n.kind), ['slides'], 'nothing is read at another place than the page has it');

  const html = new Page(made.web, new Map()).write(null);
  const text = html.slice(html.indexOf('<div id="text">'));
  check(/<h2[^>]*>What comes<\/h2>\s*<ul>\s*<li>1 <a[^>]*>Flour<\/a><\/li>\s*<li>2 <a/.test(text), 'the frame with the contents names the sections, on the page for the web too');
}

// ---- a frame in steps ----
{
  const made = make('slides-steps');
  const words = made.outline.replace(/\n\s*/g, '\n');
  const times = (text) => words.split(text).length - 1;
  eq(['H2: The morning', 'P: Light the oven.', 'P: Bake it.', 'P: How long does the dough rest?', 'P: The bowl is covered.', 'TD: 4 cm', 'TD: 7 cm'].map(times), [1, 1, 1, 1, 1, 1, 1], 'what several steps show is told once');
  eq(['In summer one hour.', 'In winter three hours.', 'A cold kitchen needs more.'].map(times), [1, 1, 1], 'what only one step shows is told too');
  check(words.indexOf('In summer one hour.') < words.indexOf('In winter three hours.') && words.indexOf('In winter three hours.') < words.indexOf('The bowl is covered.'), 'in its place');
  eq(made.report.figures.map((f) => f.graphic || f.kind), ['example-image-a', 'example-image-b', 'drawing', 'example-image-c'], 'two pictures in one place are two, a drawing that grows is one, and the one in a title stays');
  check(/H2: Long list I\nL\n[^]*P: Flour\n[^]*H2: Long list II\nL\n[^]*P: Mace\nH2: The sign/.test(words), 'a frame that breaks has each title where its page begins');
  check(words.includes('H2: Section 1 Rising'), 'a frame with the name of a section alone is its heading');
}

const named = make('slides-named-by-sections').outline.split('\n');
eq(named.filter((l) => /^(?:H|P)/.test(l)).slice(0, 4), ['H1: Two mills', 'P: Ada Miller', 'P: 1 March 2026', 'H2: The upper mill'], 'the date of the title page names no contents');
eq(named.filter((l) => /^(?:H|P)/.test(l)).slice(3), ['H2: The upper mill', 'H3: Its wheel', 'P: The wheel has twelve blades.', 'H2: The lower mill', 'H3: Its stones', 'P: The stones are turned each spring.', 'H3: Its rules'], 'a frame that has the name of its section as its title and in the middle says it once');

eq(named.slice(named.indexOf('H3: Its rules') + 1).map((l) => l.trim()).filter((l) => /^(?:P|Lbl|Formula)/.test(l)), ['P: Clean the stones.', 'P: Oil the axle:', 'P: each Monday'], 'a bullet is silent too where an entry holds a centred line');

console.log('compiler-accessible-slides: ok');
