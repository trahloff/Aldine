/**
 * The authors in the metadata of an accessible PDF (apps/compiler/access/
 * authors.js, metadata.js): all of them by name, or none where any is in doubt.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const access = path.resolve(here, '../../compiler/access');
const { authorsOf, namesIn } = require(path.join(access, 'authors.js'));
const { tag } = require(path.join(access, 'tag.js'));
const { Pdf, Str, textOfString } = require(path.join(access, 'pdf.js'));
const { describe } = require(path.join(access, 'metadata.js'));
const papers = path.join(here, 'fixtures/accessible');
const eq = assert.deepEqual;

// what one \author may hold
for (const [tex, names] of [
  ['Ada Example', ['Ada Example']],
  ['Ada Example \\and Bob Sample\\thanks{Mill, Oldtown}', ['Ada Example', 'Bob Sample']],
  ['Ada Example, Bob Sample, and Cleo van der Mill', ['Ada Example', 'Bob Sample', 'Cleo van der Mill']],
  ['Otto Oar$^{1,2}$, Berta Bow$^{2*}$\\\\ $^1$Mill House', ['Otto Oar', 'Berta Bow']],
  ['Ann B. Oar\\inst{1}\\orcidID{0000-0000-0000-0000} \\and J.-P. Reed\\inst{2}', ['Ann B. Oar', 'J.-P. Reed']],
  ['\\IEEEauthorblockN{Ada Example}\\IEEEauthorblockA{House of Birds\\\\Kiel}', ['Ada Example']],
  ["J\\\"org M\\\"uller and \\'Eva \\L{}ukasz", ['Jörg Müller', 'Éva Łukasz']],
  ['Ada Example\\\\ University of Mills', ['Ada Example']],
  ['\\fnm{Ada} \\sur{Example}', ['Ada Example']],
  // any doubt, and nobody is named
  ['Ada Example$^1$ Bob Sample$^2$', null],
  ['Ada Example \\\\ Bob Sample', null],
  ['Ada Example\\\\ University of Mills\\\\ Bob Sample', null],
  ['Ada Example, University of Mills', null],
  ['The Mill Collaboration', null],
  ['Anonymous Author(s)', null],
  ['First Author', null],
  ['Ana Paz y Luis Muro', null],
  ['Ada', null],
  ['Ada Example \\unknown{Bob}', null],
  ['\\begin{tabular}{cc}Ada Example & Bob Sample\\end{tabular}', null],
]) eq(namesIn(tex), names, tex);

// every name has to stand on the page before the text begins
{
  const source = (...files) => ({ files: files.map((_, i) => `${i}.tex`), own: () => files.map((_, i) => i), bare: (i) => files[i], expand: (tex) => tex });
  const page = (front) => [{ role: 'H1', isTitle: true, text: 'Mills' }, { role: 'P', text: front }, { role: 'H1', text: 'Introduction' }, { role: 'P', text: 'Bob Sample built it.' }].map(({ text, ...x }) => ({ ...x, kids: [{ role: 'Span', kids: [], pieces: [{ kind: 'G', text, size: 10 }] }] }));
  eq(authorsOf(source('\\author{Ada Example}\\author[2]{Bob Sample}'), page('Ada Example, BOB SAMPLE')), ['Ada Example', 'Bob Sample']);
  eq(authorsOf(source('\\author{Ada Example}'), page('Anonymous Author(s)')), [], 'a blind review');
  eq(authorsOf(source('\\author{Ada Example}\\author{Bob Sample}'), page('Ada Example')), [], 'one who is not shown');
  eq(authorsOf(source('\\author{Ada Example}\\newauthor Bob Sample'), page('Ada Example Bob Sample')), [], 'another way to add one');
  eq(authorsOf(source('\\title{Mills}'), page('Ada Example')), [], 'nobody in the source');
}

// what the PDF says already stays
const metadata = (pdf) => ({ author: textOfString(pdf.get(pdf.get(pdf.trailer.get('Info')).get('Author')) ?? new Str(Buffer.alloc(0))), xmp: pdf.data(pdf.get(pdf.root().get('Metadata'))).toString().match(/<dc:creator>.*<\/dc:creator>/)?.[0] ?? null });
const written = (own, names) => {
  const pdf = new Pdf(fs.readFileSync(path.join(papers, 'details/main.pdf')));
  const info = pdf.get(pdf.trailer.get('Info'));
  info.delete('Author');
  if (own) info.set('Author', new Str(Buffer.from(own)));
  describe(pdf, 'Mills', 'en-US', { names });
  return metadata(new Pdf(pdf.save('1.7')));
};
const seq = (...names) => `<dc:creator><rdf:Seq>${names.map((n) => `<rdf:li>${n}</rdf:li>`).join('')}</rdf:Seq></dc:creator>`;
eq(written('', ['Ada Example', 'Bob Sample']), { author: 'Ada Example, Bob Sample', xmp: seq('Ada Example', 'Bob Sample') });
eq(written('A. Example', ['Ada Example']), { author: 'A. Example', xmp: seq('A. Example') });
eq(written('', []), { author: '', xmp: null });

// a whole paper, with accents
const made = (dir) => metadata(new Pdf(tag({ pdf: fs.readFileSync(path.join(dir, 'main.pdf')), record: fs.readFileSync(path.join(dir, 'main.record')), dir, rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null }).pdf));
eq(made(path.join(papers, 'details')), { author: 'Jörg Müller', xmp: seq('Jörg Müller') });
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'authors-'));
  try {
    fs.cpSync(path.join(papers, 'details'), dir, { recursive: true });
    const main = path.join(dir, 'main.tex');
    fs.writeFileSync(main, fs.readFileSync(main, 'latin1').replace(/\\author\{[^\n]*?\}(?=\\date)/, '\\author{Ada Example}'), 'latin1');
    eq(made(dir), { author: '', xmp: null }, 'a name the page does not show');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
console.log('authors: ok');
