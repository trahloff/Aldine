import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AccessibleReport, FigureGroup, OpenFigure } from '../../api';
import { ACCESSIBLE_FLAG, accessibleOn, askedFor, figureName, groupKey, knownLines, offersAccessible, openLines, pagesText, verdict } from '../report';
import { safeStorage } from '../../util/safeStorage';
import { graphicFile } from '../files';

const report = (r: Partial<AccessibleReport> = {}): AccessibleReport => ({
  passed: false, title: null, language: { tag: 'en-US', from: 'document' }, pages: { total: 12, equal: 12, standIn: [], different: [] },
  figures: [], described: 0, decorative: 0, named: [], fonts: [], symbols: [], untagged: [], notes: [], avoid: [], webError: null, ...r,
});
type Note = AccessibleReport['notes'][number];
const note = (n: Partial<Note>): Note => ({ kind: 'table', text: '', mend: '', open: true, file: null, line: null, page: null, places: [], ...n });
const figure = (f: Partial<OpenFigure> = {}): OpenFigure => ({ file: 'main.tex', line: 8, page: 2, kind: 'includegraphics', graphic: 'plots/a.pdf', label: 'Figure 1', caption: null, part: 1, parts: 1, nth: 1, source: null, ...f });

describe('whether an accessible PDF is offered', () => {
  const all = { pdf: true, lualatex: true, xelatex: true };
  const stored = (value: string | null) => vi.spyOn(safeStorage, 'get').mockImplementation((key) => (key === ACCESSIBLE_FLAG ? value : null));
  afterEach(() => { vi.restoreAllMocks(); });
  it('is on by default, and earlier choices hold', () => {
    stored(null);
    expect(accessibleOn()).toBe(true);
    stored('1');
    expect(accessibleOn()).toBe(true);
    stored('0');
    expect(accessibleOn()).toBe(false);
    expect(offersAccessible(all, {}, false, false)).toBe(false);
    expect(offersAccessible(all, {}, true, true)).toBe(false);
  });
  it('only where this server can make one of this project', () => {
    expect(offersAccessible(all, {}, false, false)).toBe(true);
    expect(offersAccessible(all, null, false, false), 'no project yet').toBe(false);
    expect(offersAccessible(null, { engine: 'pdf' }, false, false), 'an older compiler, or switched off').toBe(false);
    const lua = { ...all, pdf: false };
    expect([undefined, 'pdf', 'lualatex', 'xelatex'].map((engine) => offersAccessible(lua, { engine }, false, false))).toEqual([false, false, true, true]);
  });
  it('to a guest or in a showcase only once there is one to fetch', () => {
    expect(offersAccessible(all, {}, true, false)).toBe(false);
    expect(offersAccessible(all, {}, true, true)).toBe(true);
    expect(offersAccessible(null, {}, true, true), 'switched off').toBe(false);
  });
});

describe('what the accessible PDF dialog says', () => {
  it('is ready when a figure is decoration by choice, and says so', () => {
    const chosen = note({ kind: 'decoration', text: 'The only picture is marked as decoration', mend: 'If it shows something, describe it instead', open: false, file: 'main.tex', line: 8 });
    const r = report({ notes: [chosen], decorative: 1 });
    expect(verdict(r, true, 0, 0).state).toBe('ready');
    expect(openLines(r)).toEqual([]);
    expect(knownLines(r)).toContain('The only picture is marked as decoration (main.tex, line 8). If it shows something, describe it instead.');
    expect(verdict(report({ notes: [chosen, note({ text: 'No header row' })] }), true, 0, 0).state).toBe('open');
  });

  it('is ready only when nothing is open', () => {
    expect(verdict(report({ passed: true }), true, 0, 0)).toEqual({ state: 'ready', text: 'Your accessible PDF is made, and Aldine’s check found nothing open. Listen to it before you share it.' });
    expect(verdict(report({ passed: true, notes: [note({ text: 'No header row', page: 1 })] }), true, 0, 0).state).toBe('open');
    expect(verdict(report(), true, 0, 0)).toEqual({ state: 'open', text: 'Your accessible PDF is made, but Aldine’s check did not pass it and could not say why.' });
  });
  it('counts what is open', () => {
    const told = (figures: number, notes: number) => verdict(report({ figures: Array.from({ length: figures }, () => figure()), notes: Array.from({ length: notes }, () => note({ text: 'No header row' })) }), true, figures, 0).text;
    expect([told(1, 0), told(2, 0), told(0, 1), told(0, 2), told(1, 2)]).toEqual(['1 figure still needs a description', '2 figures still need a description', '1 thing needs a look', '2 things need a look', '1 figure still needs a description and 2 other things need a look'].map((s) => `Your accessible PDF is made. ${s}.`));
    const r = report({ figures: [figure(), figure()], untagged: [{ page: 9, text: 'words' }] });
    expect(verdict(r, true, 2, 0).text).toBe('Your accessible PDF is made. 2 figures still need a description and 1 other thing needs a look.');
    expect(verdict(r, true, 1, 1).text).toBe('1 figure is done in the source. 1 figure still needs a description. Make the PDF again to put it in.');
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
    const r = report({ language: { tag: 'en-US', from: 'default' }, notes: [note({ kind: 'language', text })] });
    expect(openLines(r).map((l) => l.text)).toEqual([`${text}.`]);
    expect(verdict(r, true, 0, 0).state).toBe('open');
    // told from the words: the report has a note on it, among what is open
    expect(knownLines(report({ language: { tag: 'de-DE', from: 'words' } })).join(' ')).not.toContain('German');
  });
  it('says what is wrong and then what to do about it, as the compiler gives both', () => {
    const say = (n: Partial<Note>) => openLines(report({ notes: [note(n)] }))[0].text;
    expect(say({ text: 'This table of tabularray could not be read as a table', mend: 'Write it with tabular' })).toBe('This table of tabularray could not be read as a table. Write it with tabular.');
    expect(say({ text: 'Two pictures lack fonts. Export them again' })).toBe('Two pictures lack fonts. Export them again.');
    expect(verdict(report({ notes: [note({ text: 'These are slides' })] }), true, 0, 0).state).toBe('open');
  });
  it('gives all places of what was found at several', () => {
    const places = [{ file: 'main.tex', line: 4, page: 2 }, { file: 'main.tex', line: 9, page: 3 }];
    const [line] = openLines(report({ notes: [note({ text: '2 tables have no header row that was recognised', ...places[0], places })] }));
    expect(line.places).toEqual(places);
    expect(openLines(report({ notes: [note({ text: 'No header row', ...places[0] })] }))[0].places).toBeUndefined();
  });
  it('tells what nobody has to mend apart from what is open', () => {
    const r = report({ passed: true, notes: [note({ kind: 'advice', text: 'Tables 1 and 4 have numbers in bold, and nothing says what that means', open: false, file: 'main.tex', line: 9, places: [{ file: 'main.tex', line: 9, page: 1 }, { file: 'main.tex', line: 40, page: 2 }] })] });
    expect(verdict(r, true, 0, 0).state).toBe('ready');
    expect(openLines(r)).toEqual([]);
    expect(knownLines(r)).toContain('Tables 1 and 4 have numbers in bold, and nothing says what that means.');
  });
  it('names a paper without \\title after its page, and that is no task', () => {
    const r = report({ notes: [note({ kind: 'title', text: 'The source has no \\title, so the PDF is named after the largest text there: "Mills"', mend: 'If that is wrong, name the paper with \\title', open: false, page: 1 })] });
    expect(verdict(r, true, 0, 0).state).toBe('ready');
    expect(knownLines(r)).toContain('The source has no \\title, so the PDF is named after the largest text there: "Mills". If that is wrong, name the paper with \\title.');
  });
  it('says how many errors there are and leaves the place of the first to the link', () => {
    const text = 'The document has 2 errors. The accessible PDF shows what the ordinary PDF shows; something may be missing in both. First error: Undefined control sequence';
    const errors = note({ kind: 'errors', text: `${text} (main.tex, line 4)`, mend: 'Correct them, then make the PDF again', file: 'main.tex', line: 4 });
    expect(openLines(report({ notes: [errors] }))).toEqual([{ text: `${text}. Correct them, then make the PDF again.`, file: 'main.tex', line: 4, page: null }]);
    expect(openLines(report({ notes: [{ ...errors, line: null, text: `${text} (main.tex)` }] }))[0].text).toContain('(main.tex).');
  });
  it('gives the page of a note without a line, unless its words do', () => {
    const at = (text: string) => openLines(report({ notes: [note({ kind: 'unsure', text, page: 7 })] }))[0].page;
    expect([at('A picture was not found in the second typeset, so no tag tells of it'), at('Words at 3 more places are outside every tag, the first on page 7')]).toEqual([7, null]);
  });
  it('names a sign nobody can read once, with its font', () => {
    const sign = note({ kind: 'unsure', text: 'A formula holds a sign that nobody can name, so a screen reader cannot say it', file: 'main.tex', line: 9, page: 2 });
    expect(openLines(report({ notes: [sign] }))).toHaveLength(1);
    expect(openLines(report({ notes: [sign], symbols: [{ font: 'odd10', file: 'main.tex', line: 9, page: 2 }] })).map((l) => l.text)).toEqual(['A sign from the font odd10 on page 2 cannot be read aloud, because the font does not say what it means. Look whether it is on the page at all, and say in the text what it stands for.']);
  });
  it('names a few of many fonts', () => {
    const r = report({ fonts: ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name, standIn: 'Nimbus', pages: [1], graphic: null })) });
    expect(knownLines(r)[1]).toContain('(A, B, C and 2 more)');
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
