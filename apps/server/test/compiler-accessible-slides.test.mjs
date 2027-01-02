/**
 * Slides of beamer in the accessible PDF (apps/compiler/access): fragile
 * frames, whose text beamer writes into one file again and again. Needs no TeX.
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

console.log('compiler-accessible-slides: ok');
