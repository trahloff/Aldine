import { describe, expect, it } from 'vitest';
import type { AccessibleReport, AccessibleTable, OpenQuestion } from '../../api';
import { questionKeys, toldOf } from '../questions';
import { verdict } from '../report';
import { drawnCells, headOf, headText, headTold, heardText, hiddenTold, isName, optionFor, partShown, sameHead, sameNames, tableKeys, tablesAsked, toldNow, withHidden, type Head } from '../tables';

const head = (rows: number[] = [], columns: number[] = []): Head => ({ rows, columns });
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const table = (t: Partial<AccessibleTable> = {}): AccessibleTable => ({
  file: 'main.tex', line: 4, page: 2, name: 'Loaves sold', cells: [['Bakery', '2024', '2025'], ['North', '3.9', '4.1'], ['South', '2.2', '2.8']],
  rows: 3, columns: 3, head: { rows: 1, columns: [1] }, said: false, build: '', source: '\\begin{tabular}{lrr}', twin: null, ...t,
});
/** Rain at two weather stations, with two rows of names. */
const rain = table({ cells: [['Station', 'Rain', null, 'Wind'], [null, 'May', 'June', 'May'], ['Hill', '12', '9', '4.0'], ['Harbour', '15', '11', '6.2']], rows: 4, columns: 4, head: { rows: 2, columns: [1] } });
/** Bricks in a kiln: the name of a clay stands for two rows. */
const bricks = table({ cells: [['Clay', 'Size', 'Load'], ['Red', 'small', '31'], [null, 'large', '28'], ['Grey', 'small', '35']], rows: 4, columns: 3, head: { rows: 1, columns: [1, 2] } });

describe('the answer about a table', () => {
  it('is the shortest that says exactly the ticks', () => {
    expect([head([1]), head([1, 2]), head([1, 2, 3]), head([], [1]), head([], [1, 2, 3]), head([1], [1]), head([1, 2], [1, 2])].map(headText))
      .toEqual(['first row', '2 rows', '3 rows', 'first column', '3 columns', 'first row and first column', '2 rows and 2 columns']);
    expect([head([1], [1, 3]), head([1, 5], [2, 3]), head([2]), head([], [2]), head([4], [3]), head([1, 2, 3, 4], [1, 2, 3, 4]), head([1, 2, 7])].map(headText))
      .toEqual(['first row and columns 1, 3', 'rows 1, 5 and columns 2, 3', 'row 2', 'column 2', 'row 4 and column 3', 'rows 1, 2, 3, 4 and columns 1, 2, 3, 4', 'rows 1, 2, 7']);
    expect(headText(head())).toBe('none');
  });
  it('comes back as the same ticks', () => {
    const some = [[], [1], [2], [1, 2], [1, 2, 3], [1, 2, 3, 4], [1, 3], [2, 3], [8], [1, 5, 12], [3, 21, 140]];
    for (const rows of some) for (const columns of some) expect(headOf(headText(head(rows, columns))!), `${rows} | ${columns}`).toEqual(head(rows, columns));
    expect(headOf(headText(head(upTo(41), [1]))!)).toEqual(head(upTo(41), [1]));
    expect([headText(head(upTo(42))), headText(head([1], upTo(42))), headText(head([10000]))]).toEqual([null, null, null]);
  });
  it('is read in every form the compiler takes', () => {
    const forms: Array<[string, Head]> = [['none', head()], ['First  Row', head([1])], ['two rows', head([1, 2])], ['rows 1, 7 and 13', head([1, 7, 13])], ['rows 1 and 2 columns', head([1], [1, 2])], ['first row, first column', head([1], [1])], ['column', head([], [1])], ['columns 3, 1', head([], [1, 3])], ['row 1 and column 2', head([1], [2])]];
    for (const [text, is] of forms) expect(headOf(text), text).toEqual(is);
    for (const text of ['', 'the first row', 'rows', '4 rows', 'first row or column']) expect(headOf(text), text).toBeNull();
  });
  it('is told in a sentence', () => {
    expect([head([1], [1]), head([1, 2, 3]), head([], [1, 3]), head([5], [2]), head([1, 5, 9]), head()].map(headTold)).toEqual([
      'The first row names the columns. The first column names the rows', 'The first three rows name the columns', 'Columns 1 and 3 name the rows', 'Row 5 names the columns. Column 2 names the rows', 'Rows 1, 5 and 9 name the columns', 'No row and no column holds names',
    ]);
  });
});

describe('the picture of a table', () => {
  it('knows which cell covers a place', () => {
    const spans = (t: AccessibleTable) => [...new Set(drawnCells(t).flat())].filter((c) => c.rows > 1 || c.columns > 1).map((c) => [c.text, c.rows, c.columns]);
    expect(spans(rain)).toEqual([['Station', 2, 1], ['Rain', 1, 2]]);
    expect(spans(bricks)).toEqual([['Red', 2, 1]]);
    expect(spans(table({ cells: [['Oven', 'Flour', 'Heat', null], [null, null, 'top', 'base'], ['A', null, '1', '2']] }))).toEqual([['Oven', 2, 1], ['Flour', 2, 1], ['Heat', 1, 2], ['A', 1, 2]]);
    expect(spans(table({ cells: [['Kiln', null], [null, null], ['1', '2']] }))).toEqual([['Kiln', 2, 2]]);
    // a place nothing covers is an empty cell
    expect(drawnCells({ cells: [[null, 'A'], ['B', '1']] })[0][0]).toEqual({ text: '', row: 0, column: 0, rows: 1, columns: 1 });
  });
  it('draws every cell once, whatever is covered', () => {
    for (let n = 0; n < 512; n++) {
      const cells = [0, 1, 2].map((r) => [0, 1, 2].map((c) => ((n >> (3 * r + c)) & 1 ? null : `${r}${c}`)));
      const grid = drawnCells({ cells });
      for (const c of new Set(grid.flat())) for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) expect(grid[r][k] === c, `${n} ${r} ${k}`).toBe(r >= c.row && r < c.row + c.rows && k >= c.column && k < c.column + c.columns);
    }
  });
  it('goes by the spans of the report, not by a guess', () => {
    // a yard of bricks: nothing says that 'Wet' stands over two columns, and Red does not stand for a third row
    const cells = [['Yard', 'Wet', null, 'Dry'], [null, 'Mon', 'Tue', 'Mon'], ['Red', '3', null, '5']];
    const drawn = (spans?: AccessibleTable['spans']) => [...new Set(drawnCells({ cells, spans }).flat())].filter((c) => c.rows > 1 || c.columns > 1).map((c) => [c.row + 1, c.column + 1, c.rows, c.columns]);
    expect(drawn([[1, 1, 2, 1], [1, 2, 1, 2]])).toEqual([[1, 1, 2, 1], [1, 2, 1, 2]]);
    expect(drawn([])).toEqual([]);
    expect(drawn()).toEqual([[1, 1, 2, 1], [1, 2, 1, 2], [3, 2, 1, 2]]);
    // where the guess takes the left one, the cell above has it
    const oven = { cells: [['Oven', 'Heat'], ['A', null]] };
    expect([drawnCells(oven)[1][1].text, drawnCells({ ...oven, spans: [[1, 2, 2, 1]] })[1][1].text]).toEqual(['A', 'Heat']);
    expect(heardText(table({ cells: [['Clay', 'Kiln', 'Load'], ['Red', 'east', '31'], ['Grey', null, '28']], spans: [[2, 2, 2, 1]] }), head([1], [1, 2]))).toBe('A cell is heard as: Red, east, Load: 31');
  });
  it('loses no cell to spans that overlap or are broken', () => {
    expect(drawnCells({ cells: [['Kiln', null]], spans: [[-1, 1, 1, 2], [1, 1, -1, 2], [1, 1, 1, 1e9], [1, 1, 1, 2]] })[0][1].text).toBe('Kiln');
    const sizes = [0, 1, 2, 4, NaN];
    const spans = sizes.flatMap((r) => sizes.flatMap((c) => sizes.flatMap((h) => sizes.map((w): [number, number, number, number] => [r, c, h, w]))));
    for (let n = 0; n < 512; n += 17) {
      const cells = [0, 1, 2].map((r) => [0, 1, 2].map((c) => ((n >> (3 * r + c)) & 1 ? null : `${r}${c}`)));
      for (const some of [spans, [...spans].reverse()]) {
        const grid = drawnCells({ cells, spans: some });
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) if (cells[r][c] !== null) expect(grid[r][c], `${n}`).toMatchObject({ text: cells[r][c], row: r, column: c });
        for (const c of new Set(grid.flat())) for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) expect(grid[r][k] === c, `${n} ${r} ${k}`).toBe(r >= c.row && r < c.row + c.rows && k >= c.column && k < c.column + c.columns);
      }
    }
  });
  /** With two kinds of a loaf, told apart by their flour. */
  const flour = table({ cells: [['Loaf', 'Flour', '2024', '2025'], ['Dark', 'rye', '31', '35'], [null, 'spelt', '12', '18'], ['Light', 'wheat', '54', '49']], rows: 4, columns: 4 });
  it('says what the last cell of the first row of values is heard as', () => {
    expect(heardText(table(), head([1], [1]))).toBe('A cell is heard as: North, 2025: 4.1');
    expect(heardText(table(), head([1]))).toBe('A cell is heard as: 2025: 4.1');
    expect(heardText(table(), head([], [1]))).toBe('A cell is heard as: Bakery: 2025');
    expect(heardText(table(), head())).toBe('A cell is heard as: 2025. Nothing names it.');
    expect(heardText(table(), head([1, 2, 3]))).toBe('All cells shown here are names.');
    expect(heardText(rain, head([1, 2], [1]))).toBe('A cell is heard as: Hill, Wind, May: 4.0');
    expect(heardText(rain, head([2], [1]))).toBe('A cell is heard as: Hill, May: 4.0');
    expect(heardText(flour, head([1], [1]))).toBe('A cell is heard as: Dark, 2025: 35');
    expect(heardText(flour, head([1], [1, 2]))).toBe('A cell is heard as: Dark, rye, 2025: 35');
  });
  it('goes left from an empty cell, and past the title of a group', () => {
    expect(heardText(table({ cells: [['Bakery', '2024', '2025'], ['North', '3.9', ''], ['South', '2.2', '2.8']] }), head([1], [1]))).toBe('A cell is heard as: North, 2024: 3.9');
    expect(heardText(table({ cells: [['Loaf', 'Weight'], ['Dark', null], ['Rye', '900']] }), head([1], [1]))).toBe('A cell is heard as: Rye, Weight: 900');
  });
  it('takes the nearest names, and none beyond a value', () => {
    expect(heardText(bricks, head([1], [1, 2]))).toBe('A cell is heard as: Red, small, Load: 31');
    const again = table({ cells: [['Oven', 'Heat'], ['A', ''], ['Oven', 'Time'], ['B', '40']] });
    expect(heardText(again, head([1, 3], [1]))).toBe('A cell is heard as: B, Time: 40');
    const apart = table({ cells: [['Mill', 'Sails', 'Town', 'Age'], ['Old', '', 'Ahl', '90']] });
    expect(heardText(apart, head([1], [1, 3]))).toBe('A cell is heard as: Ahl, Age: 90');
    const three = table({ cells: [['', 'Sun'], ['', ''], ['Hour', 'May'], ['6', '40']] });
    expect(heardText(three, head([1, 2, 3], [1]))).toBe('A cell is heard as: 6, Sun, May: 40');
  });
  it('names the column that tells cells with the same names apart', () => {
    expect(sameNames(flour, head([1], [1]))).toBe('2 cells are heard with the same names: 35 and 18. Tick column 2, Flour, to tell them apart.');
    expect(sameNames(flour, head([1], [1, 2]))).toBe('');
    expect(sameNames(flour, head([1]))).toBe('3 cells are heard with the same names, for example 35 and 18. Tick column 2, Flour, to tell them apart.');
    // the first column tells them apart too, where it has whole numbers
    const years = (first: string[]) => table({ cells: [['Year', 'Rain'], ...first.map((y, i) => [y, `${i + 4}.5`])] });
    expect(sameNames(years(['2024', '2025']), head([1]))).toBe('2 cells are heard with the same names: 4.5 and 5.5. Tick column 1, Year, to tell them apart.');
    expect(sameNames(table({ cells: [['Mill', 'Sails'], ['Old', '4'], ['New', '4']] }), head([1]))).toBe('2 cells are heard with the same names. Tick column 1, Mill, to tell them apart.');
  });
  it('names a head that comes again further down', () => {
    const again = table({ cells: [['Oven', 'Heat'], ['A', '210'], ['Oven', 'Time'], ['A', '40']] });
    expect(sameNames(again, head([1], [1]))).toBe('2 cells are heard with the same names: 210 and 40. Tick row 3, Oven, to tell them apart.');
    expect(sameNames(again, head([1, 3], [1]))).toBe('');
  });
  it('gives no hint where no tick would help', () => {
    const silent: Array<[AccessibleTable['cells'], Head]> = [
      // values alone, and values at the left that are no names
      [[['Height', 'Width'], ['1.5', '2.5'], ['3.5', '4.5']], head([1])],
      [[['Loaf', '2024', '2025'], ['Rye', '31', '35'], ['Rye', '12', '18']], head([1], [1])],
      // empty cells and dashes
      [[['Loaf', 'Flour', '2025'], ['Dark', 'rye', '35'], ['Dark', 'spelt', '–'], ['Dark', 'oat', ''], ['Dark', 'corn', '---']], head([1], [1])],
      // the title of a group would take the place of the year
      [[['Loaf', '2025'], ['Spring', null], ['Rye', '35'], ['Autumn', null], ['Rye', '18']], head([1], [1])],
      [[['Loaf', 'Flour'], ['Dark', 'rye'], ['Light', 'wheat']], head()],
    ];
    for (const [cells, h] of silent) expect(sameNames(table({ cells }), h), JSON.stringify(cells)).toBe('');
  });
  it('gives the title of a group no name', () => {
    const grouped = drawnCells({ cells: [['Loaf', 'Weight'], ['Dark', null], ['Rye', '900']] });
    expect([grouped[1][0], grouped[2][0], grouped[0][0]].map((c) => isName(grouped, c, head([1], [1])))).toEqual([null, 'row', 'column']);
  });
  it('keeps what it does not show', () => {
    const long = table({ rows: 40, columns: 14, cells: Array.from({ length: 8 }, () => Array(12).fill('1')), head: { rows: [1, 21, 33], columns: [1, 13] } });
    const now = toldNow(long, undefined).head;
    expect(withHidden(long, head([1, 2], [1]), now)).toEqual(head([1, 2, 21, 33], [1, 13]));
    expect(withHidden(long, head(), now)).toEqual(head([21, 33], [13]));
    expect(partShown(long)).toBe('First 8 of 40 rows, first 12 of 14 columns');
    expect(hiddenTold(long, now)).toBe('Rows 21 and 33, not shown, name the columns too. Column 13, not shown, names the rows too.');
    expect([partShown(table()), hiddenTold(table(), head([1], [1]))]).toEqual(['', '']);
    expect(hiddenTold(long, head(upTo(16)))).toBe('Rows 9, 10, 11, 12, 13 and 3 more, not shown, name the columns too.');
  });
  it('follows an answer written since', () => {
    expect(toldNow(table(), undefined)).toEqual({ head: head([1], [1]), isSaid: false, isKnown: true });
    expect(toldNow(table(), '2 rows')).toEqual({ head: head([1, 2]), isSaid: true, isKnown: true });
    expect(toldNow(table(), null)).toEqual({ head: head([1], [1]), isSaid: false, isKnown: true });
    expect(toldNow(table({ said: true }), null)).toMatchObject({ isSaid: false, isKnown: false });
  });
});

describe('a table and the question about it', () => {
  const question = (q: Partial<OpenQuestion> = {}): OpenQuestion => ({ kind: 'table', notation: '', tex: '', options: [{ answer: 'first row', told: 'The first row names the columns' }, { answer: 'rows 2', told: 'The second one does' }], now: 'none', times: 1, file: 'main.tex', line: 9, page: 2, answer: null, source: 'x', twin: null, ...q });
  const report = (r: Partial<AccessibleReport>) => ({ passed: true, pages: { total: 1, equal: 1, standIn: [], different: [] }, figures: [], notes: [], fonts: [], symbols: [], untagged: [], ...r }) as unknown as AccessibleReport;
  it('share one answer', () => {
    const r = report({ open: { ask: [question({ kind: 'sign', tex: '\\sim' }), question()], more: 0 }, tables: [table(), table({ line: 9 }), table({ line: 9, name: 'Beside it' }), table({ line: 20 })] });
    const asks = questionKeys(r);
    const keys = tableKeys(r, asks);
    expect(tablesAsked(r)).toEqual([-1, 1]);
    expect(keys.map((k) => k.answer)).toEqual([keys[0].id, asks[1], asks[1], keys[3].id]);
    expect(new Set(keys.map((k) => k.id)).size).toBe(4);
    expect([tableKeys(null, []), tableKeys(report({}), []), tablesAsked(report({ open: { ask: [question()], more: 0 } }))]).toEqual([[], [], [-1]]);
  });
  it('name an answer in the words of its option, however it is typed', () => {
    const q = question();
    expect([optionFor(q, 'row 1')?.answer, optionFor(q, 'row 2')?.answer, optionFor(q, 'none')]).toEqual(['first row', 'rows 2', undefined]);
    expect([toldOf(q, 'row 2'), toldOf(q, 'first row and column 3'), toldOf(q, 'odd')]).toEqual(['The second one does', 'The first row names the columns. Column 3 names the rows', 'odd']);
    expect(sameHead(head([1]), head([], [1]))).toBe(false);
  });
  it('counts tables answered without a question', () => {
    expect(verdict(report({}), true, 0, 0, 0, 0, 2).text).toBe('Your accessible PDF is made. 2 tables are done in the source. Make the PDF again to use the answers.');
    expect(verdict(report({}), true, 0, 0, 1, 1, 1).text).toBe('Your accessible PDF is made. 1 question and 1 table are done in the source. Make the PDF again to use the answers. 1 question could make it read better.');
    expect(verdict(report({}), true, 0, 1, 0, 0, 1).text).toBe('1 figure and 1 table are done in the source. Make the PDF again to put them in.');
  });
});
