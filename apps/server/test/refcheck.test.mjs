/**
 * Reference check, pure half (refcheck.ts): the .bib parser with biblatex
 * fields and inheritance, the citation scan, normalisation and comparison,
 * classification, the local checks, the "verified by hand" rules and the
 * replacement entry.
 */
import { check, eq } from './assert.mjs';
const rc = await import('../src/refcheck.ts');

// ---- parser ----
{
  const src = `@string{jacm = {Journal of the ACM}}
Some text between entries is a comment.
@article{knuth1974,
  author = {Knuth, Donald E.},
  title = "Structured Programming with {go to} Statements",
  journal = jacm # { (online)},
  year = 1974,
  month = dec,
}
@inproceedings(child,
  author = {Doe, Jane},
  title = {A Paper},
  crossref = {proc2020}
)
@proceedings{proc2020, title = {Proceedings of Things}, year = {2020}, publisher = {ACM}}
@online{web1, title = {A Page}, date = {2021-03-04}}
@comment{ @article{ignored, title = {x}} }
`;
  const { entries, errors } = rc.parseBibliography(src, 'refs.bib');
  eq(errors, [], 'a well-formed file has no errors');
  eq(entries.map((e) => e.key), ['knuth1974', 'child', 'proc2020', 'web1'], 'every entry, @comment skipped, () delimiters read');
  const k = entries[0];
  eq(k.own.journal, 'Journal of the ACM (online)', '@string macro and # concatenation');
  eq(k.own.year, '1974', 'a bare number');
  eq(k.own.month, 'December', 'month macros are predefined');
  eq(k.line, 3, 'line of the head');
  check(src.slice(k.start, k.end).startsWith('@article{knuth1974') && src.slice(k.start, k.end).endsWith('}'), 'offsets span the entry');
  eq(k.raw.journal, 'jacm # { (online)}', 'raw keeps the source text');
  rc.inheritFields(entries);
  eq(entries[1].fields.booktitle, 'Proceedings of Things', 'crossref: a proceedings title becomes the booktitle');
  eq(entries[1].fields.year, '2020', 'crossref: missing fields come from the parent');
  eq(entries[1].fields.title, 'A Paper', 'crossref: the child keeps its own title');
  check(!('year' in entries[1].own), 'own fields are only the entry\'s');
  eq(rc.entryView(entries[3]).year, 2021, 'biblatex date gives the year');

  const x = rc.parseBibliography(`@xdata{pub, publisher = {Springer}, location = {Berlin}}
@book{b, title = {T}, xdata = {pub}}`, 'x.bib');
  rc.inheritFields(x.entries);
  eq(x.entries[1].fields.publisher, 'Springer', 'xdata fields are inherited');

  const bl = rc.parseBibliography('@article{a, title = {T}, journaltitle = {Nature}, date = {2019}}', 'b.bib');
  eq(rc.entryView(bl.entries[0]).venue, 'Nature', 'journaltitle is the venue');
}

// ---- parse errors: reported, recovered, key kept ----
{
  const src = `@article{broken,
  title = {Missing brace,
  year = {2020}

@article{fine, title = {Fine}}
@article{nocomma, title = {A} year = {2}}
@article{, title = {no key}}
@article{last, title = {Last}}`;
  const { entries, errors } = rc.parseBibliography(src, 'e.bib');
  eq(entries.map((e) => e.key), ['fine', 'last'], 'the parser recovers at the next entry');
  eq(errors.map((e) => e.key ?? null), ['broken', 'nocomma', null], 'each broken entry is an error, with its key when it had one');
  eq(errors[0].line, 4, 'the runaway value is reported where it runs into the next entry');
  check(/not closed/.test(errors[0].message), 'the message says what is wrong');
}

// ---- citation scan ----
{
  const tex = String.raw`\documentclass{article}
\cite{a} \citep[p.~3]{b,c} \citet*{d}
\parencite[see][12]{e} \textcite{f} \autocite{g} \footcite{h}
\Textcite{i} \citeauthor{j} \cites[1]{k}[2]{l} \nocite{m}
% \cite{commented}
\citestyle{authoryear} \bibliographystyle{plain}
\bibitem[X]{manual}
\autocites(pre)(post)[1]{n}{o}`;
  const s = rc.scanCitations([{ path: 'main.tex', text: tex }]);
  eq([...s.cited.keys()].sort(), ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o'], 'every citation form, multi-keys and multicites; comments and \\citestyle skipped');
  eq(s.cited.get('b'), { file: 'main.tex', line: 2 }, 'where a key is first cited');
  check(!s.nociteAll, 'no \\nocite{*}');
  check(s.bibitems.has('manual'), '\\bibitem keys are collected');
  check(rc.scanCitations([{ path: 'x.tex', text: '\\nocite{*}' }]).nociteAll, '\\nocite{*} is noticed');
  const hidden = String.raw`\citetext{see also} \verb|\cite{inverb}| \footcitetext{ft}
\begin{verbatim}
\cite{inverbatim}
\end{verbatim}
\begin{lstlisting}
\cite{inlisting}
\end{lstlisting}
\begin{minted}{latex}
\cite{inminted}
\end{minted}
\begin{comment}
\cite{incomment}
\end{comment}
\iffalse \cite{iniffalse} \fi
\cite{after}`;
  const h = rc.scanCitations([{ path: 'm.tex', text: hidden }]);
  eq([...h.cited.keys()].sort(), ['after', 'ft'], '\\citetext is no key list; verbatim, listings, minted, comment, \\iffalse and \\verb are not read');
  eq(h.cited.get('after').line, 15, 'line numbers survive the masking');
}

// ---- braced values: only \{ and \} are escapes for the depth, as in biber ----
{
  const { entries, errors } = rc.parseBibliography('@article{a, title = {Ends in a backslash \\\\}, year = {2020}}\n@article{b, title = {T}}', 'x.bib');
  eq(errors, [], 'a value ending in \\\\ is read');
  eq(entries.map((e) => e.key), ['a', 'b'], 'and the next entry too');
  eq(entries[0].own.year, '2020', 'the field after it is intact');
  const lit = rc.parseBibliography('@article{c, title = {A \\{ brace}}', 'y.bib');
  eq(lit.entries[0]?.own.title, 'A \\{ brace', 'an escaped brace does not count');
}

// ---- normalisation and comparison ----
{
  eq(rc.normTex('{\\"U}ber die {E}lektrodynamik bewegter K\\"orper'), 'uber die elektrodynamik bewegter korper', 'TeX accents, braces, case');
  eq(rc.normPlain('Über die <i>Elektrodynamik</i> bewegter Körper'), 'uber die elektrodynamik bewegter korper', 'HTML tags and Unicode accents give the same text');
  eq(rc.normTex('Stra{\\ss}e --- \\emph{fast}!'), 'strasse fast', 'ß folds, punctuation goes');
  check(rc.similarity('attention is all you need', 'attention is all you need') === 1, 'equal is 1');
  check(rc.titleSimilarity('deep learning', 'deep learning a review', 'Deep learning', 'Deep learning: a review') >= rc.TITLE_SAME, 'a missing subtitle is forgiven');
  check(rc.similarity('deep learning', 'quantum chromodynamics on the lattice') < 0.5, 'different titles are far apart');
  eq(rc.familyName('van der Berg, Anna'), 'van der berg', 'comma form keeps the whole family part');
  eq(rc.familyName('Anna van der Berg'), 'berg', 'given-first form takes the last word');
  eq(rc.familyName('{Open Science Collaboration}'), 'open science collaboration', 'a literal name stays whole');
  eq(rc.firstName('M{\\"u}ller, J. and Smith, K.'), 'M{\\"u}ller, J.', 'first of an and-list');
  eq(rc.firstName('{Barnes and Noble} and Smith, K.'), '{Barnes and Noble}', 'an "and" inside braces is not a separator');
  check(rc.surnameMatches('berg', { family: 'van der Berg' }), 'particles are forgiven');
  check(rc.surnameMatches('muller', { family: 'Müller' }), 'accents are forgiven');
  check(!rc.surnameMatches('smith', { family: 'Jones' }), 'a different surname does not match');
  check(rc.venueMatches('phys rev lett', 'physical review letters'), 'an abbreviation matches');
  check(!rc.venueMatches('nature', 'journal of chemical physics'), 'a different venue does not');
  eq(rc.normDoi('https://doi.org/10.1145/ABC.123'), '10.1145/abc.123', 'DOI: resolver prefix off, lowercase');
  eq(rc.normDoi('doi:10.1000/x\\_y'), '10.1000/x_y', 'DOI: an escaped underscore');
  eq(rc.arxivOf({ eprint: 'hep-th/9901001', archiveprefix: 'arXiv' }), 'hep-th/9901001', 'old-style arXiv id');
  eq(rc.arxivOf({ eprint: '2401.01234v2', eprinttype: 'arxiv' }), '2401.01234', 'new-style arXiv id, version dropped');
  eq(rc.arxivOf({ journal: 'arXiv preprint arXiv:1706.03762' }), '1706.03762', 'arXiv id in the journal field');
  eq(rc.arxivOf({ url: 'https://arxiv.org/abs/math.GT/0309136' }), 'math.GT/0309136', 'old-style id with a subject class in a URL');
}

const entry = (src) => { const { entries } = rc.parseBibliography(src, 'r.bib'); rc.inheritFields(entries); return entries[0]; };
const view = (src) => rc.entryView(entry(src));
const record = (o) => ({ source: 'Crossref', url: 'https://doi.org/10.1/x', title: 'Attention Is All You Need', authors: [{ family: 'Vaswani', given: 'Ashish' }], years: [2017], venues: ['Advances in Neural Information Processing Systems'], ...o });

// ---- classification ----
{
  const v = view('@inproceedings{v, author = {Vaswani, Ashish and others}, title = {Attention is All you Need}, booktitle = {Advances in Neural Information Processing Systems}, year = {2017}}');
  eq(rc.compareEntry(v, record({})).cls, 'ok', 'the same paper is ok');
  eq(rc.compareEntry(v, record({ authors: [{ family: 'Smith' }] })).cls, 'author mismatch', 'another first author');
  eq(rc.compareEntry(v, record({ title: 'Something Else Entirely About Graphs' })).cls, 'title mismatch', 'another title');
  eq(rc.compareEntry(v, record({ years: [2015] })).cls, 'year or venue differs', 'two years off');
  eq(rc.compareEntry(v, record({ years: [2018] })).cls, 'year or venue differs', 'one year off without a preprint');
  eq(rc.compareEntry(v, record({ years: [2018], source: 'arXiv', venues: [] })).cls, 'ok', 'one year off for a preprint');
  eq(rc.compareEntry(v, record({ venues: ['Journal of Chemical Physics'] })).cls, 'year or venue differs', 'another venue');
  eq(rc.compareEntry(v, record({ retracted: true })).cls, 'retracted', 'retracted');
  check(rc.compareEntry(v, record({ authors: [{ family: 'Smith' }] })).reasons[0].includes('Smith'), 'the reason names the record\'s author');

  const accented = view('@article{a, author = {Erd{\\H{o}}s, P{\\\'a}l}, title = {{\\"U}ber eine Eigenschaft}, year = {1950}, journal = {Math.}}');
  eq(accented.titleNorm, 'uber eine eigenschaft', 'an accented title normalises');
  eq(accented.family, 'erdos', 'an accented surname normalises');
  eq(rc.compareEntry(accented, record({ title: 'Über eine Eigenschaft', authors: [{ family: 'Erdős', given: 'Pál' }], years: [1950], venues: ['Math.'] })).cls, 'ok', 'accents on either side match');
  const de = view('@article{d, author = {M{\\"u}ller, J.}, title = {{\\"U}ber Elektrodynamik}, langid = {german}, year = {1905}}');
  check(de.identifierOnly, 'a non-English entry is checked by identifier only');
  eq(rc.compareEntry(de, record({ title: 'On Electrodynamics', authors: [{ family: 'Müller' }], years: [1905], venues: [] })).cls, 'ok', 'identifier-only: a translated title is not a mismatch');
  check(/not in English/.test(rc.cannotCheck(de) ?? ''), 'identifier-only without an identifier cannot be checked');

  check(/not covered/.test(rc.cannotCheck(view('@online{w, title = {A web page}, url = {https://x.org}}')) ?? ''), '@online without identifier cannot be checked');
  eq(rc.cannotCheck(view('@misc{m, title = {A preprint}, eprint = {2401.01234}, archiveprefix = {arXiv}}')), null, '@misc with an arXiv id is checked');
  check(/no title/.test(rc.cannotCheck(view('@article{t, author = {A, B}}')) ?? ''), 'no title, no id');
  eq(rc.cannotCheck(view('@article{t, title = {Some article}}')), null, 'an article without id is searched by title');
  check(rc.looksLikeComputerScience(view('@inproceedings{c, title = {X}, booktitle = {Proc. of ICML}}')), 'a conference paper goes to DBLP');
  check(!rc.looksLikeComputerScience(view('@article{c, title = {X}, journal = {Nature}}')), 'a Nature paper does not');

  const hits = [record({ title: 'Unrelated Paper on Fish' }), record({ title: 'Attention is all you need.' })];
  eq(rc.bestHit(v, hits)?.title, 'Attention is all you need.', 'the closest hit');
  eq(rc.bestHit(v, [record({ title: 'Unrelated Paper on Fish' })]), null, 'no hit close enough');
}

// ---- local checks: duplicates ----
{
  const { entries } = rc.parseBibliography(`@article{a, title = {Deep Residual Learning for Image Recognition}, doi = {10.1109/CVPR.2016.90}}
@article{b, title = {Something else}, doi = {https://doi.org/10.1109/cvpr.2016.90}}
@article{c, title = {Generative Adversarial Nets}}
@article{d, title = {Generative adversarial nets.}}
@article{c, title = {Dup key}}
@inproceedings{e, title = {Generative Adversarial Nets in Practice}}`, 'd.bib');
  rc.inheritFields(entries);
  const groups = rc.findDuplicates(entries);
  eq(groups.map((g) => [g.reason, g.keys]), [['same key', ['c']], ['same DOI', ['a', 'b']], ['near-identical title', ['c', 'd']]], 'same key, same DOI, near-identical title');
}

// ---- entry hash ----
{
  const a = entry('@article{k, title = {T}, year = {2020}}');
  const b = entry('@article{k,\n   year   = {2020},\n  title = {T}\n}');
  const c = entry('@article{k, title = {T2}, year = {2020}}');
  eq(rc.entryHash(a), rc.entryHash(b), 'layout and order do not change the hash');
  check(rc.entryHash(a) !== rc.entryHash(c), 'an edited field does');
  check(/^[0-9a-f]{16}$/.test(rc.entryHash(a)), '16 hex digits');
}

// ---- verified-by-hand lines and the rules for counting them ----
{
  let text = rc.withVerifiedLine(null, { key: 'a', hash: '0123456789abcdef', person: 'Ada\tLovelace', date: '2026-11-29' });
  check(text.startsWith('# '), 'a new file starts with its header');
  text = rc.withVerifiedLine(text, { key: 'b', hash: 'fedcba9876543210', person: 'Ada', date: '2026-11-29' });
  text = rc.withVerifiedLine(text, { key: 'a', hash: '1111111111111111', person: 'Bob', date: '2026-11-30' });
  const lines = rc.parseVerified(text);
  eq(lines.map((l) => [l.key, l.hash, l.person]), [['a', '1111111111111111', 'Bob'], ['b', 'fedcba9876543210', 'Ada']], 'one line per key, replaced in place, tabs out of the name');
  const hashes = (k) => ({ a: '1111111111111111', b: 'fedcba9876543210' })[k];
  const by = { [lines[0].line]: { committed: true, author: 'Assistant', agent: true }, [lines[1].line]: { committed: true, author: 'Ada', agent: false } };
  eq([...rc.countingMarks(lines, (n) => by[n], hashes).keys()], ['b'], 'a line an assistant committed does not count');
  eq(rc.countingMarks(lines, (n) => ({ committed: true, author: lines.find((l) => l.line === n).person, agent: false }), () => 'ffffffffffffffff').size, 0, 'an edited entry voids its mark');
  eq(rc.countingMarks(lines, () => ({ committed: false, author: '', agent: false }), hashes).size, 0, 'an uncommitted line does not count yet');
  eq(rc.countingMarks(lines, () => ({ committed: true, author: 'Aldine', agent: false }), hashes).size, 0, 'the anonymous "Aldine" autosave vouches for nothing');
  eq(rc.countingMarks(lines, () => ({ committed: true, author: '', agent: false }), hashes).size, 0, 'nor does a commit without an author');
  eq([...rc.countingMarks(lines, () => ({ committed: true, author: 'Ada', agent: false }), hashes).keys()], ['b'], 'a line counts only when its committer is the person it names');
  eq(rc.countingMarks(lines, () => ({ committed: true, author: 'Ada', agent: false }), hashes).get('b').by, 'Ada', 'the verifier shown is the committer');

  // every other line keeps its bytes and line ending, so blame keeps naming its writer
  const crlf = '# header\r\nx\t0000000000000000\tAssistant\t2026-01-01\r\ny\t1111111111111111\tAda\t2026-01-02';
  const added = rc.withVerifiedLine(crlf, { key: 'z', hash: '2222222222222222', person: 'Ada', date: '2026-11-29' });
  eq(added, '# header\r\nx\t0000000000000000\tAssistant\t2026-01-01\r\nz\t2222222222222222\tAda\t2026-11-29\r\ny\t1111111111111111\tAda\t2026-01-02', 'a last line without a newline is left as it is; the new line goes before it, CRLF kept');
  const replaced = rc.withVerifiedLine(crlf, { key: 'x', hash: '3333333333333333', person: 'Ada', date: '2026-11-29' });
  eq(replaced, '# header\r\nx\t3333333333333333\tAda\t2026-11-29\r\ny\t1111111111111111\tAda\t2026-01-02', 'a replaced line keeps its own ending, the others theirs');
  check(rc.isVerifiedPath('./References.Verified') && rc.isVerifiedPath('references.verified') && !rc.isVerifiedPath('notes/references.verified'), 'the marks file, however a case-insensitive disk spells it');
}

// ---- replacement entry ----
{
  const e = entry(`@article{fake2020,
  author = {Nobody, Real},
  title = {A {GPU} Paper That Does Not Exist},
  date = {2020},
  journaltitle = {Fake Journal},
  keywords = {mine},
}`);
  const v = rc.entryView(e);
  const r = record({ title: 'A GPU Paper &amp; More', authors: [{ family: 'Real', given: 'Some' }, { family: 'Second', given: 'A.' }], years: [2019], venues: ['Real Journal'], doi: '10.1/real', volume: '7' });
  const { reasons } = rc.compareEntry(v, r);
  const out = rc.replacementEntry(e, r, 'biblatex', reasons);
  check(out.startsWith('@article{fake2020,\n'), 'same type and key');
  check(out.includes('{A GPU Paper \\& More}'), 'the record\'s title, escaped for TeX');
  check(out.includes('{Real, Some and Second, A.}'), 'the record\'s authors');
  check(/date\s+= \{2019\}/.test(out) && !/\byear\b/.test(out), 'the year goes into the entry\'s own date field');
  check(/journaltitle\s+= \{Real Journal\}/.test(out), 'the venue into its own journaltitle field');
  check(/doi\s+= \{10\.1\/real\}/.test(out) && /volume\s+= \{7\}/.test(out), 'identifiers and missing details are added');
  check(/keywords\s+= \{mine\}/.test(out), 'fields the record has nothing on stay');
  const same = entry('@article{ok, author = {Vaswani, A.}, title = {Attention is {All} you Need}, year = {2017}, journal = {Advances in Neural Information Processing Systems}}');
  const kept = rc.replacementEntry(same, record({ doi: '10.1/x' }), 'bibtex', []);
  check(kept.includes('{Attention is {All} you Need}'), 'a matching title keeps its brace protection');
}

// ---- 5,000 entries: parse, inheritance and duplicates stay linear-ish ----
{
  const words = 'deep learning graph neural network survey of methods for robust estimation quantum field theory large scale analysis'.split(' ');
  let src = '';
  for (let i = 0; i < 5000; i++) {
    const t = Array.from({ length: 10 }, (_, j) => words[(i * 7 + j * 13 + (i >> 3)) % words.length]).join(' ');
    src += `@article{k${i},\n  author = {Author${i}, First and Other, Second},\n  title = {A survey of ${t} ${i}},\n  journal = {Journal of Things},\n  year = {${1990 + (i % 30)}},\n  abstract = {${'x '.repeat(250)}},\n}\n\n`;
  }
  const t0 = performance.now();
  const { entries } = rc.parseBibliography(src, 'big.bib');
  rc.inheritFields(entries);
  rc.findDuplicates(entries);
  rc.scanCitations([{ path: 'main.tex', text: entries.map((e) => `\\cite{${e.key}}`).join('\n') }]);
  const ms = performance.now() - t0;
  eq(entries.length, 5000, 'every entry parsed');
  check(ms < 1500, `a 3.6 MB, 5,000-entry bibliography takes ${Math.round(ms)} ms (the quadratic version took over a minute)`);
}

console.log('refcheck: ALL PASSED');
