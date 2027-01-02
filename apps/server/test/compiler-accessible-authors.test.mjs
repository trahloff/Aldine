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
  ['Otto Oar$^{1,2}$, Berta Bow$^{2*}$\\\\ $^1$Mill Institute', ['Otto Oar', 'Berta Bow']],
  ['Ann B. Oar\\inst{1}\\orcidID{0000-0000-0000-0000} \\and J.-P. Reed\\inst{2}', ['Ann B. Oar', 'J.-P. Reed']],
  ['\\IEEEauthorblockN{Ada Example}\\IEEEauthorblockA{House of Birds\\\\Kiel}', ['Ada Example']],
  ["J\\\"org M\\\"uller and \\'Eva \\L{}ukasz", ['Jörg Müller', 'Éva Łukasz']],
  ['Ada Example\\\\ University of Mills', ['Ada Example']],
  ['\\fnm{Ada} \\sur{Example}', ['Ada Example']],
  ['Ada \\textsc{Example}', ['Ada Example']],
  ['\\textbf{Ada Example} and \\textbf{Bob Sample}', ['Ada Example', 'Bob Sample']],
  ['Ada Example,$^1$ Bob Sample$^2$', ['Ada Example', 'Bob Sample']],
  ['Ada Example\\inst{1} \\quad Bob Sample\\inst{2}', ['Ada Example', 'Bob Sample']],
  ['Ada Example, PhD', ['Ada Example']],
  // a comma alone does not tell a person from a place
  ['Ada Example, Bob Sample', null],
  ['Ada Example \\quad Bob Sample', null],
  ['Ada Example, ETH Zurich', null],
  ['Ada Example$^1$, ETH Zurich$^1$', null],
  ['Ada Example, New York', null],
  ['Ada Example, Bob Sample and Google Brain', null],
  ['Ada Example and Equal Contribution', null],
  ['New York', null],
  // two persons without a sign between them
  ['Ada Example \\textbf{Bob Sample}', null],
  ['{Ada Example} {Bob Sample}', null],
  ['Ada Example Bob Sample', null],
  ['Ada Example \\dag {Bob Sample}', null],
  // one more author in a line that looks like a place
  ['Ada Example$^1$\\\\ $^1$University of Mills\\\\ $^2$Bob Sample', null],
  ['Ada Example\\\\ University of Mills, Bob Sample', null],
  ['Ada Example\\\\ bob@example.org, Bob Sample', null],
  ['Ada Example \\thanks{Mill', null],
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

// what nobody means as names takes no time either, though it is as long as it may be
for (const [what, tex] of Object.entries({
  initials: `${'A. '.repeat(6000)}x`, 'short initials': `${'A. '.repeat(120)}x`, stars: `Ada Example${'*'.repeat(19_000)}b`, 'per cent signs': '%'.repeat(19_900), 'an argument without an end': '\\thanks{'.repeat(2400), 'an option without an end': '\\thanks['.repeat(2400),
  braces: `${'{'.repeat(9000)}a b${'}'.repeat(9000)}`, blanks: `Ada${' '.repeat(19_000)}x`, hyphens: `${'A-'.repeat(9900)}.`, marks: ', $^1$'.repeat(3000), lines: '\\\\'.repeat(9900), 'more than is read': 'Ada Example and '.repeat(1e5),
})) {
  const from = performance.now();
  namesIn(tex);
  assert.ok(performance.now() - from < 1000, `${what}: ${Math.round(performance.now() - from)} ms`);
}

// every name has to stand on the page before the text begins
{
  const source = (...files) => ({ files: files.map((_, i) => `${i}.tex`), own: () => files.map((_, i) => i), bare: (i) => files[i], expand: (tex) => tex });
  const page = (front) => [{ role: 'H1', isTitle: true, text: 'Mills' }, { role: 'P', text: front }, { role: 'H1', text: 'Introduction' }, { role: 'P', text: 'Bob Sample built it.' }].map(({ text, ...x }) => ({ ...x, kids: [{ role: 'Span', kids: [], pieces: [{ kind: 'G', text, size: 10 }] }] }));
  eq(authorsOf(source('\\author{Ada Example}\\author[2]{Bob Sample}'), page('Ada Example, BOB SAMPLE')), ['Ada Example', 'Bob Sample']);
  eq(authorsOf(source('\\author{Ada Example}'), page('Anonymous Author(s)')), [], 'a blind review');
  eq(authorsOf(source('\\author{Ada Example}\\author{Bob Sample}'), page('Ada Example')), [], 'one who is not shown');
  eq(authorsOf(source('\\author{Ada Example}\\newauthor Bob Sample'), page('Ada Example Bob Sample')), [], 'another way to add one');
  const under = (title, ...rest) => [[title, { role: 'H1', isTitle: true }], ...rest.map((t) => [t, { role: 'P' }]), ['Introduction', { role: 'H1' }]].map(([t, x]) => ({ ...x, kids: [{ role: 'Span', kids: [], pieces: [{ kind: 'G', text: t, size: 10 }] }] }));
  const shown = (name, ...doc) => authorsOf(source(`\\author{${name}}`), under(...doc));
  eq(shown('Bo Li', 'Symbolic Mills'), [], 'letters within a word of the title');
  eq(shown('Bo Li', 'The Mills of Bo Li', 'Kiel'), [], 'a name in the title');
  eq(shown('Bo Li', 'Mills', 'Symbolic mills'), [], 'letters within a word');
  eq(shown('Bo Li', 'Mills', 'Abstract. Bo Li built a mill.'), [], 'a name in an abstract that begins in its line');
  eq(shown('Bo Li', 'Mills', 'Bo Li showed that mills turn.'), [], 'a name in the text');
  eq(shown('Bo Li', 'Mills', 'In this text we follow Bo Li.'), [], 'nor behind other words');
  eq(shown('Bo Li', 'Mills', 'Anonymous authors', 'Bo Li'), [], 'whoever says that nobody is named');
  eq(shown('Bo Li', 'Mills', 'Draft of 3 May', 'Bo Li 1', 'Abstract'), ['Bo Li'], 'below a line of the class');
  for (const line of ['Paper ID 1234', 'Paper ID: 12', 'Submission 1234', 'Submission #17', 'ICXX 2026 Submission ID 9']) eq(shown('Bo Li', 'Mills', line, 'Bo Li'), [], line);
  for (const line of ['Bo Li (2019)', 'Bo Li 2019', 'Bo Li [12]', 'Bo Li [3, 4]', 'Bo Li et al.']) {
    eq(shown('Bo Li', 'Mills', line), [], `${line}: a source`);
    eq(shown('Bo Li', 'Mills', line, 'Bo Li 1'), ['Bo Li'], `${line}: and the author below it`);
  }
  eq(shown('Bo Li', 'Mills', 'Bo Li 12'), ['Bo Li'], 'the mark of a place is no source');
  // as IEEEtran's own sample has it
  const member = 'Ada~Example,~\\IEEEmembership{Member,~IEEE,} Bob~Sample,~\\IEEEmembership{Fellow,~OSA,} and~Cleo~Mill,~\\IEEEmembership{Life~Fellow,~IEEE}%\n\\thanks{Kiel}';
  eq(shown(member, 'Mills', 'Ada Example, Member, IEEE, Bob Sample, Fellow, OSA, and Cleo Mill, Life Fellow, IEEE'), ['Ada Example', 'Bob Sample', 'Cleo Mill']);
  eq(shown('Ada Example,~\\IEEEmembership{Student Member,~IEEE,} and Bob Sample,~\\IEEEmembership{Senior~Member,~IEEE}', 'Mills', 'Ada Example, Student Member, IEEE, and Bob Sample, Senior Member, IEEE'), ['Ada Example', 'Bob Sample']);
  eq(authorsOf(source('\\author{Bo Li}'), under('Mills', 'Bo Li').slice(1)), [], 'no title, no place to look at');
  eq(authorsOf(source('\\title{Mills}'), page('Ada Example')), [], 'nobody in the source');
  const headed = (...rest) => { const [title, head, ...text] = under('Mills', ...rest); return [title, { ...head, notice: true }, ...text]; };
  eq(authorsOf(source('\\author{Bo Li}'), headed('Bo Li', 'Answer each question.')), [], 'a name in the head of the page alone');
  eq(authorsOf(source('\\author{Bo Li}'), headed('Under review', 'Bo Li')), [], 'a head that says nobody is to be named');
  eq(authorsOf(source('\\author{Bo Li}'), headed('Winter term', 'Bo Li')), ['Bo Li'], 'the author below a head');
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
eq(made(path.join(papers, 'slides-replaced')), { author: 'Ada Miller', xmp: seq('Ada Miller') }, 'the title page of slides');
for (const name of ['exam-named-in-its-head', 'name-not-when-due']) eq(made(path.join(papers, name)), { author: '', xmp: null }, `${name}: whoever is named in a head is no author`);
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
