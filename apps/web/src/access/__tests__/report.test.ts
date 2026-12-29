import { describe, expect, it } from 'vitest';
import type { AccessibleReport, FigureGroup, OpenFigure } from '../../api';
import { askedFor, figureName, groupKey, knownLines, openLines, pagesText, verdict } from '../report';
import { graphicFile } from '../files';

const report = (r: Partial<AccessibleReport> = {}): AccessibleReport => ({
  passed: false, title: null, language: { tag: 'en-US', from: 'document' }, pages: { total: 12, equal: 12, standIn: [], different: [] },
  figures: [], described: 0, decorative: 0, named: [], fonts: [], symbols: [], untagged: [], notes: [], avoid: [], webError: null, ...r,
});
const figure = (f: Partial<OpenFigure> = {}): OpenFigure => ({ file: 'main.tex', line: 8, page: 2, kind: 'includegraphics', graphic: 'plots/a.pdf', label: 'Figure 1', caption: null, part: 1, parts: 1, nth: 1, source: null, ...f });

describe('what the accessible PDF dialog says', () => {
  it('is ready when a figure is decoration by choice, and says so', () => {
    const note = { kind: 'decoration', text: 'The only picture is marked as decoration', file: 'main.tex', line: 8, page: null };
    const r = report({ notes: [note], decorative: 1 });
    expect(verdict(r, true, 0, 0).state).toBe('ready');
    expect(openLines(r)).toEqual([]);
    expect(knownLines(r)).toContain('The only picture is marked as decoration (main.tex, line 8). If it shows something, describe it instead.');
    expect(verdict(report({ notes: [note, { ...note, kind: 'table' }] }), true, 0, 0).state).toBe('open');
  });

  it('is ready only when nothing is open', () => {
    expect(verdict(report({ passed: true }), true, 0, 0).state).toBe('ready');
    expect(verdict(report({ passed: true, notes: [{ kind: 'table', text: 'No header row', file: null, line: null, page: 1 }] }), true, 0, 0).state).toBe('open');
    expect(verdict(report(), true, 0, 0).text).toContain('could not say why');
  });
  it('counts what is open', () => {
    const r = report({ figures: [figure(), figure()], untagged: [{ page: 9, text: 'words' }] });
    expect(verdict(r, true, 2, 0).text).toBe('You can download the PDF, but it is not ready yet: 2 figures have no description and 1 other thing needs a look.');
    expect(verdict(r, true, 1, 1).text).toBe('1 figure is done in the source. 1 figure has no description yet. Make the PDF again to put it in.');
  });
  it('asks once about a figure with several pictures, or once for each', () => {
    const group: FigureGroup = { group: 1, file: 'main.tex', line: 4, page: 2, label: 'Figure 2', caption: 'Both', parts: 3, source: '\\begin{figure}', twin: { nth: 2, of: 5 } };
    const r = report({ groups: [group], figures: [figure(), figure({ label: 'Figure 2', part: 1, parts: 3, group: 1 }), figure({ label: 'Figure 2', part: 3, parts: 3, group: 1 }), figure({ label: 'Figure 3' })] });
    const asked = askedFor(r);
    expect(asked.map((a) => figureName(a.figure))).toEqual(['Figure 1', 'Figure 2, 2 pictures', 'Figure 3']);
    expect(asked[1].figure).toMatchObject({ line: 4, nth: 0, kind: 'other', graphic: null, source: '\\begin{figure}', twin: { nth: 2, of: 5 }, caption: 'Both' });
    expect(asked[1].pictures).toHaveLength(2);
    expect(askedFor(r, [groupKey(group)])).toHaveLength(4);
    expect(askedFor(report({ groups: [{ ...group, source: null }], figures: r.figures })), 'its line is unknown').toHaveLength(4);
  });
  it('gives no PDF whose pages changed', () => {
    expect(verdict(report({ pages: { total: 9, equal: 7, standIn: [], different: [3, 4] } }), false, 0, 0)).toEqual({ state: 'none', text: 'There is no accessible PDF of this paper yet: pages 3 and 4 would not look like your usual PDF. The fault is in Aldine, not in your source.' });
  });
  it('names a figure by its number, else its file', () => {
    expect(figureName(figure({ part: 2, parts: 3 }))).toBe('Figure 1, picture 2 of 3');
    expect(figureName(figure({ label: null }))).toBe('a.pdf');
    expect(figureName(figure({ label: null, kind: 'drawing', graphic: null }))).toBe('Drawing');
    expect(figureName(figure({ label: null, kind: 'drawing', graphic: null, command: 'wire', times: 8 }))).toBe('\\wire, drawn 8 times');
  });
  it('asks for fonts only where none could take their place', () => {
    const r = report({ fonts: [{ name: 'Helvetica', standIn: 'Nimbus', pages: [4], graphic: null }, { name: 'Odd', standIn: null, pages: [5], graphic: 'b.pdf' }], pages: { total: 12, equal: 11, standIn: [4], different: [] } });
    expect(openLines(r).map((l) => l.text)).toEqual(['The picture b.pdf on page 5 uses the font Odd but does not contain it. Export it again with its fonts embedded.']);
    expect(knownLines(r)[0]).toBe('11 of 12 pages look exactly like your usual PDF.');
    expect(knownLines(r)[1]).toContain('(Helvetica). A similar one is in its place, so page 4 may look slightly different.');
  });
  it('says when only the web page is missing, and that is no task', () => {
    const r = report({ passed: true, webError: 'limit' });
    expect(verdict(r, true, 0, 0).state).toBe('ready');
    expect(knownLines(r).at(-1)).toContain('There is no web page this time');
    expect(knownLines(report()).join(' ')).not.toContain('web page');
  });
  it('speaks of the language only when it may be wrong', () => {
    // the writer looked at the words: English ones need no line, for any others there is a note
    expect(knownLines(report({ language: { tag: 'en-US', from: 'default' } })).join(' ')).not.toContain('English');
    const text = 'The PDF says it is in American English, because the source does not name a language. If that is wrong, load babel with the language of the paper';
    const r = report({ language: { tag: 'en-US', from: 'default' }, notes: [{ kind: 'language', text, file: null, line: null, page: null }] });
    expect(openLines(r).map((l) => l.text)).toEqual([`${text}.`]);
    expect(verdict(r, true, 0, 0).state).toBe('open');
    // told from the words: the report has a note on it, among what is open
    expect(knownLines(report({ language: { tag: 'de-DE', from: 'words' } })).join(' ')).not.toContain('German');
  });
  it('does not say that no language is named when the paper names one unknown here', () => {
    const r = report({ language: { tag: 'en-US', from: 'default' }, notes: [{ kind: 'language', text: 'The language "klingon" is not known here, so the PDF says English', file: null, line: null, page: null }] });
    expect(openLines(r)[0].text).toBe('The language "klingon" is not known here, so the PDF says English. Name it for hyperref too, for example with \\hypersetup{pdflang=de-DE}.');
  });
  it('says once what to do when the words of the note say it', () => {
    const text = 'The document does not say its language. Its words are German, so the PDF says that. Name the language with babel, polyglossia or hyperref\'s pdflang';
    expect(openLines(report({ notes: [{ kind: 'language', text, file: null, line: null, page: null }] }))[0].text).toBe(`${text}.`);
  });
  it('says what to do about slides', () => {
    const r = report({ notes: [{ kind: 'slides', text: 'These are slides', file: null, line: null, page: null }] });
    expect(openLines(r)[0].text).toBe('These are slides. Listen to the PDF before you share it. Beamer slides also typeset as a paper, with the package beamerarticle, and that works better here.');
    expect(verdict(r, true, 0, 0).state).toBe('open');
  });
  it('says what to do about words read in another place, or backwards', () => {
    const note = { kind: 'order', file: 'main.tex', line: 4, page: 2 };
    const [moved, back] = openLines(report({ notes: [{ ...note, text: '"Draft" is read in another place than the page has it' }, { ...note, text: 'Text set from right to left is read backwards here. LuaLaTeX and XeLaTeX tell its order' }] }));
    expect(moved.text).toContain('move the command that prints it to where it should be read.');
    expect(back.text).toBe('Text set from right to left is read backwards here. LuaLaTeX and XeLaTeX tell its order. Choose one of them under Compiler in the project settings.');
  });
  it('says what to do about a table, a title and a sign the font lacks', () => {
    const say = (kind: string, text: string) => openLines(report({ notes: [{ kind, text, file: null, line: null, page: 1 }] }))[0].text;
    expect(say('table', 'No header row was recognised in this table. If it has none, write the comment line % !header = none above it')).toBe('No header row was recognised in this table. If it has none, write the comment line % !header = none above it. If its first row names the columns, write % !header = first row there.');
    expect(say('table', 'This table of tabularray could not be read as a table')).toBe('This table of tabularray could not be read as a table. It is read as ordinary text. Written with tabular instead, it is read as a table.');
    expect(say('heading', 'A heading was not found on the page')).toContain('Look whether the page shows it.');
    expect(say('title', 'The title was not recognised on the first page')).toContain('print it with \\maketitle.');
    expect(say('glyph', 'The font t1xr does not have "—", "“" and "”", so they are missing from the page (8 times)')).toContain('Write dashes as -- or ---');
    expect(say('glyph', 'The font CMR10 does not have "ő", so it is missing from the page')).toContain('Use a font that has it, or another sign.');
  });
  it('names a paper without \\title after its page, and that is no task', () => {
    const r = report({ notes: [{ kind: 'title', text: 'The source has no \\title, so the PDF is named after the largest text there: "Mills"', file: null, line: null, page: 1 }] });
    expect(verdict(r, true, 0, 0).state).toBe('ready');
    expect(knownLines(r)).toContain('The source has no \\title, so the PDF is named after the largest text there: "Mills". If that is wrong, name the paper with \\title.');
  });
  it('says how many errors there are and leaves the place of the first to the link', () => {
    const text = 'The document has 2 errors. The accessible PDF shows what the ordinary PDF shows; something may be missing in both. First error: Undefined control sequence';
    const note = { kind: 'errors', text: `${text} (main.tex, line 4)`, file: 'main.tex', line: 4, page: null };
    expect(openLines(report({ notes: [note] }))).toEqual([{ text: `${text}. Correct it, then make the PDF again.`, file: 'main.tex', line: 4, page: null }]);
    expect(openLines(report({ notes: [{ ...note, line: null, text: `${text} (main.tex)` }] }))[0].text).toContain('(main.tex).');
  });
  it('adds nothing to notes that say what to do', () => {
    const say = (kind: string, text: string) => openLines(report({ notes: [{ kind, text, file: 'main.tex', line: 9, page: 2 }] }))[0].text;
    for (const [kind, text] of [
      ['advice', 'The caption of Table 1 says that bold marks the best values. A listener does not hear that: say it in the text, or mark them with a sign'],
      ['copied', 'A drawing is kept in a box and shown by \\copy or \\box, so a screen reader may miss it there or say it at another place. Show the box by \\usebox'],
      ['sources', 'One source that is cited is not in the list, so the page shows a question mark for it. BibTeX could not find refs.bib. Add it to the project'],
      ['unsure', 'In a table "Speed" is bold as its head is, but is not told as part of the head. Say how many rows the head has in a comment line above the table: % !header = 2 rows'],
      ['unsure', 'A dash typed between dollar signs prints as another sign here. Close the formula before the dash, or write \\text{–}'],
    ]) expect(say(kind, text)).toBe(`${text}.`);
  });
  it('gives the page of a note without a line, unless its words do', () => {
    const at = (text: string) => openLines(report({ notes: [{ kind: 'unsure', text, file: null, line: null, page: 7 }] }))[0].page;
    expect([at('A picture was not found in the second typeset, so no tag tells of it'), at('Words at 3 more places are outside every tag, the first on page 7')]).toEqual([7, null]);
  });
  it('says of its own doubts whose fault they are', () => {
    const say = (text: string, more: Partial<AccessibleReport> = {}) => openLines(report({ notes: [{ kind: 'unsure', text, file: 'main.tex', line: 9, page: 2 }], ...more })).map((l) => l.text);
    expect(say('"Mills" is read twice')).toEqual(['"Mills" is read twice. That is a fault in Aldine, not in your source. Read this place in the PDF before you share it.']);
    expect(say('Two paragraphs are read as one here')[0]).toContain('leave an empty line there instead.');
    expect(say('A formula holds the sign ⟐, for which there are no words here. Many screen readers leave it out')[0]).toContain('Say in the text what it stands for');
    const sign = 'A formula holds a sign that nobody can name, so a screen reader cannot say it';
    expect(say(sign)[0]).toContain('Say in the text what it stands for');
    // once, with its font
    expect(say(sign, { symbols: [{ font: 'odd10', file: 'main.tex', line: 9, page: 2 }] })).toEqual(['A sign from the font odd10 on page 2 cannot be read aloud, because the font does not say what it means. Look whether it is on the page at all, and say in the text what it stands for.']);
  });
  it('names a few of many fonts', () => {
    const r = report({ fonts: ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name, standIn: 'Nimbus', pages: [1], graphic: null })) });
    expect(knownLines(r)[1]).toContain('(A, B, C and 2 more)');
  });
  it('says what to do about drawings without words, and shows a note of a kind it does not know', () => {
    const r = report({ notes: [{ kind: 'drawing', text: '3 drawings in the text have no words', file: 'main.tex', line: 9, page: 2 }, { kind: 'brand new', text: 'Something else', file: null, line: null, page: 1 }] });
    expect(openLines(r)).toEqual([
      { text: '3 drawings in the text have no words. If one says something the words around it do not, say it in the text.', file: 'main.tex', line: 9, page: 2 },
      { text: 'Something else.', file: null, line: null, page: 1 },
    ]);
    expect(verdict(r, true, 0, 0).state).toBe('open');
  });
  it('tells which small pictures are read by name', () => {
    expect(knownLines(report({ named: [{ text: 'ORCID', times: 3 }, { text: 'E-mail', times: 1 }] }))).toContain('3 small pictures are read as “ORCID” and 1 as “E-mail”.');
    expect(knownLines(report({ named: [{ text: 'ORCID', times: 1 }] }))).toContain('1 small picture is read as “ORCID”.');
    expect(verdict(report({ passed: true, named: [{ text: 'ORCID', times: 1 }] }), true, 0, 0).state).toBe('ready');
  });
  it('shortens long lists of pages', () => {
    expect(pagesText([9, 1, 1])).toBe('pages 1 and 9');
    expect(pagesText([1, 2, 3, 4, 5, 6, 7, 8])).toBe('pages 1, 2, 3, 4, 5 and 3 more');
  });
  it('finds the picture to show', () => {
    const files = ['paper/figs/a.png', 'paper/b.pdf', 'img/c.jpg'].map((path) => ({ path, type: 'file' as const }));
    const find = (g: string) => graphicFile(files as never, 'paper/main.tex', g)?.path ?? null;
    expect([find('figs/a'), find('./b.pdf'), find('../img/c'), find('a'), find('#1')]).toEqual(['paper/figs/a.png', 'paper/b.pdf', 'img/c.jpg', 'paper/figs/a.png', null]);
  });
});
