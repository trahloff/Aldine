/**
 * How a table is told: which of its rows name the columns and which of its
 * columns name the rows, as numbers from 1, and the comment that says so.
 *
 *   % !header = first row and 2 columns
 *
 * The compiler reads that comment (apps/compiler/access/source.js headerOf):
 * headOf() takes what it takes, and headText() writes nothing else.
 */
import type { AccessibleReport, AccessibleTable, OpenQuestion } from '../api';

/** Rows that name the columns and columns that name the rows, each in order. */
export interface Head { rows: number[]; columns: number[] }

const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const inOrder = (all: number[]) => [...new Set(all)].sort((a, b) => a - b);
const isFirstOnes = (all: number[]) => all.every((n, i) => n === i + 1);
export const sameHead = (a: Head, b: Head): boolean => `${a.rows}|${a.columns}` === `${b.rows}|${b.columns}`;

/** The most numbers of a list, and the longest answer, that the compiler reads. */
const MOST_LISTED = 41;
const MOST_TEXT = 400;
export const TOO_MANY = `This is more than one comment can say. It takes at most ${MOST_LISTED} rows and ${MOST_LISTED} columns.`;
const COUNT = '(first|1|2|3|two|three)';
const LIST = `\\d{1,4}(?:(?: ?, ?(?:and )?| and )\\d{1,4}(?!\\d| column)){0,${MOST_LISTED - 1}}`;
const WHOLE = new RegExp(`^(?:none|(?:${COUNT} rows?|rows? (${LIST}))?(?: ?, ?| and |, and | )?(?:columns? (${LIST})|(?:${COUNT} )?columns?)?)$`);

/** What an answer about a table says, or null when it is none. */
export function headOf(answer: string): Head | null {
  const said = answer.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, MOST_TEXT);
  const parts = said && WHOLE.exec(said);
  if (!parts) return null;
  const number = (word: string | undefined) => ({ first: 1, two: 2, three: 3 }[word ?? ''] ?? Number(word ?? 0));
  const listed = (list: string | undefined) => inOrder((list ?? '').match(/\d+/g)?.map(Number) ?? []).filter(Boolean);
  return {
    rows: parts[2] ? listed(parts[2]) : upTo(number(parts[1])),
    columns: parts[3] ? listed(parts[3]) : said.includes('column') ? upTo(number(parts[4]) || 1) : [],
  };
}

const partText = (all: number[], what: 'row' | 'column'): string => {
  if (!all.length) return '';
  if (isFirstOnes(all) && all.length < 4) return all.length === 1 ? `first ${what}` : `${all.length} ${what}s`;
  return `${what}${all.length === 1 ? '' : 's'} ${all.join(', ')}`;
};
/** The shortest answer that says exactly this, or null when no comment can. */
export function headText({ rows, columns }: Head): string | null {
  const answer = [partText(rows, 'row'), partText(columns, 'column')].filter(Boolean).join(' and ') || 'none';
  return rows.length > MOST_LISTED || columns.length > MOST_LISTED || Math.max(0, ...rows, ...columns) > 9999 || answer.length > MOST_TEXT ? null : answer;
}

const listOf = (all: number[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
const FIRST = ['', 'The first', 'The first two', 'The first three'];
const partTold = (all: number[], what: string, others: string): string => {
  const verb = all.length > 1 ? `${what}s name` : `${what} names`;
  if (isFirstOnes(all) && all.length < 4) return `${FIRST[all.length]} ${verb} the ${others}`;
  return `${what[0].toUpperCase()}${what.slice(1)}${all.length > 1 ? 's' : ''} ${listOf(all)} ${all.length > 1 ? 'name' : 'names'} the ${others}`;
};
/** The same for people. */
export function headTold({ rows, columns }: Head): string {
  return [...(rows.length ? [partTold(rows, 'row', 'columns')] : []), ...(columns.length ? [partTold(columns, 'column', 'rows')] : [])].join('. ') || 'No row and no column holds names';
}

/** The option that means the same as `answer`, however that is worded. */
export function optionFor(q: OpenQuestion, answer: string): OpenQuestion['options'][number] | undefined {
  const head = q.kind === 'table' ? headOf(answer) : null;
  return q.options.find((o) => o.answer === answer) ?? q.options.find((o) => { const own = head && headOf(o.answer); return !!own && !!head && sameHead(own, head); });
}

/** How the table is told in the PDF there is. */
export const headInPdf = (t: AccessibleTable): Head => ({ rows: typeof t.head.rows === 'number' ? upTo(t.head.rows) : inOrder(t.head.rows), columns: inOrder(t.head.columns) });
/** How many of its columns the picture has. */
export const widthOf = (t: AccessibleTable): number => Math.max(0, ...t.cells.map((r) => r.length));
/** Of a head what the picture shows. */
export const shownOf = (t: AccessibleTable, { rows, columns }: Head): Head => ({ rows: rows.filter((n) => n <= t.cells.length), columns: columns.filter((n) => n <= widthOf(t)) });
/** Of a head what lies beyond the picture. */
export const hiddenOf = (t: AccessibleTable, { rows, columns }: Head): Head => ({ rows: rows.filter((n) => n > t.cells.length && n <= t.rows), columns: columns.filter((n) => n > widthOf(t) && n <= t.columns) });
/** The ticks of the picture, and of `now` what it does not show. */
export function withHidden(t: AccessibleTable, ticks: Head, now: Head): Head {
  const [shown, hidden] = [shownOf(t, ticks), hiddenOf(t, now)];
  return { rows: inOrder([...shown.rows, ...hidden.rows]), columns: inOrder([...shown.columns, ...hidden.columns]) };
}

/** A cell of the picture that is drawn, and over how many rows and columns. */
export interface Drawn { text: string; row: number; column: number; rows: number; columns: number }
/**
 * Which cell stands at each place, from 0. Without `spans` the report says that
 * a place is covered and not by which cell: where both can be, it is the one at
 * its left. A span over a place that is not covered, or is another's, is none.
 */
export function drawnCells({ cells, spans }: Pick<AccessibleTable, 'cells' | 'spans'>): Drawn[][] {
  const width = Math.max(0, ...cells.map((r) => r.length));
  const at: Array<Array<Drawn | undefined>> = cells.map(() => Array<Drawn | undefined>(width).fill(undefined));
  const isFree = (r: number, c: number) => cells[r][c] === null && !at[r][c];
  for (const [row, column, rows, columns] of spans ?? []) {
    const [r, c] = [row - 1, column - 1];
    const text = cells[r]?.[c];
    if (typeof text !== 'string' || at[r][c] || !(Math.min(rows, columns) > 0 && r + rows <= cells.length && c + columns <= width)) continue;
    const places = upTo(rows).flatMap((n) => upTo(columns).map((k) => [r + n - 1, c + k - 1])).slice(1);
    if (!places.every(([y, x]) => isFree(y, x))) continue;
    const own: Drawn = { text, row: r, column: c, rows, columns };
    for (const [y, x] of [[r, c], ...places]) at[y][x] = own;
  }
  for (let r = 0; r < cells.length; r++) {
    for (let c = 0; c < width; c++) {
      if (at[r][c]) continue;
      const own: Drawn = { text: cells[r][c] ?? '', row: r, column: c, rows: 1, columns: 1 };
      at[r][c] = own;
      if (cells[r][c] === null || spans) continue;
      while (c + own.columns < width && isFree(r, c + own.columns)) at[r][c + own.columns++] = own;
      const isBelow = (b: number) => b < cells.length && (c === 0 || !!at[b][c - 1]) && upTo(own.columns).every((n) => isFree(b, c + n - 1));
      for (; isBelow(r + own.rows); own.rows++) for (let n = 0; n < own.columns; n++) at[r + own.rows][c + n] = own;
    }
  }
  return at as Drawn[][];
}

/** Whether a cell is told as a name. A row with one cell alone, such as the title of a group, has no name of its own. */
export function isName(grid: Drawn[][], cell: Drawn, head: Head): 'column' | 'row' | null {
  if (!cell.text) return null;
  if (head.rows.includes(cell.row + 1)) return 'column';
  return head.columns.includes(cell.column + 1) && new Set(grid[cell.row].filter((x) => x.text)).size > 1 ? 'row' : null;
}

/**
 * The names a listener hears before a cell: those of its row, then those of
 * its column. As screen readers look for them: from the cell to the left and
 * up to the nearest names, and on until a cell that is none. An empty cell in
 * a row of names is one of them, without words.
 */
export function namesBy(grid: Drawn[][], cell: Drawn, kindOf: KindOf, isNameRow: (row: number) => boolean): { ofRow: string[]; ofColumn: string[] } {
  return { ofRow: nearest(cell.column, (i) => grid[cell.row][i], 'row', kindOf, isNameRow), ofColumn: nearest(cell.row, (i) => grid[i][cell.column], 'column', kindOf, isNameRow) };
}
type KindOf = (x: Drawn) => 'column' | 'row' | null;
export function nearest(length: number, at: (i: number) => Drawn, kind: 'row' | 'column', kindOf: KindOf, isNameRow: (row: number) => boolean): string[] {
  const found = new Set<Drawn>();
  for (let i = length - 1; i >= 0; i--) {
    const x = at(i);
    if (kindOf(x) === kind) found.add(x); else if (found.size && (x.text || !isNameRow(x.row))) break;
  }
  return [...found].reverse().map((x) => x.text);
}
const namesOf = (grid: Drawn[][], cell: Drawn, head: Head) => namesBy(grid, cell, (x) => isName(grid, x, head), (row) => head.rows.includes(row + 1));
/** The cells with something in them that stand in no row and no column of names, row by row. */
const valuesOf = (grid: Drawn[][], head: Head): Drawn[] => [...new Set(grid.flat())].filter((c) => c.text && !head.rows.includes(c.row + 1) && !head.columns.includes(c.column + 1));

/**
 * One cell as it is heard: the last of the first row that has values, as the
 * names missing there are those between it and the left. A row whose last cell
 * has names of both kinds goes before one without.
 */
export function heardAs(t: AccessibleTable, head: Head): { names: string[]; text: string; row: number; column: number } | null {
  const grid = drawnCells(t);
  let best: { cell: Drawn; names: string[]; has: number } | null = null;
  for (const cell of new Map(valuesOf(grid, head).map((c) => [c.row, c])).values()) {
    const { ofRow, ofColumn } = namesOf(grid, cell, head);
    const has = Number(ofRow.length > 0) + Number(ofColumn.length > 0);
    if (!best || has > best.has) best = { cell, names: [...ofRow, ...ofColumn], has };
  }
  return best && { names: best.names, text: best.cell.text, row: best.cell.row, column: best.cell.column };
}
/** The same as a sentence. */
export function heardText(t: AccessibleTable, head: Head): string {
  const heard = heardAs(t, head);
  if (!heard) return 'All cells shown here are names.';
  return heard.names.length ? `A cell is heard as: ${heard.names.join(', ')}: ${heard.text}` : `A cell is heard as: ${heard.text}. Nothing names it.`;
}

/** B1 and red, and not 35 kg. */
const isWord = (text: string) => /^\P{N}*\p{L}/u.test(text);
const isDash = (text: string) => /^[\s\p{Pd}\u2212.\u2026]*$/u.test(text);
const most = (cells: Drawn[], is: (text: string) => boolean) => cells.filter((c) => is(c.text)).length > cells.length / 2;

/**
 * Values of one column that are heard with the same names although one more
 * tick would tell them apart, in a sentence; '' without any. Any column of
 * numbers would do that, so only words count, and whole numbers in the first
 * column. Of rows only one with words over values, as a head that comes again:
 * the title of a group would take the place of the names above it.
 */
export function sameNames(t: AccessibleTable, head: Head): string {
  const grid = drawnCells(t);
  const values = valuesOf(grid, head).filter((c) => !isDash(c.text));
  const keyOf = (c: Drawn, h: Head) => { const { ofRow, ofColumn } = namesOf(grid, c, h); return JSON.stringify([ofRow, ofColumn]); };
  const groups = new Map<string, Drawn[]>();
  for (const c of values) {
    const key = keyOf(c, head);
    if (key !== '[[],[]]') groups.set(`${c.column} ${key}`, [...(groups.get(`${c.column} ${key}`) ?? []), c]);
  }
  const shown = heardAs(t, head);
  const isShown = (own: Drawn[]) => own.some((c) => c.row === shown?.row && c.column === shown.column);
  const columns = (grid[0] ?? []).flatMap((_, k) => {
    const own = values.filter((c) => c.column === k);
    return own.length && (most(own, isWord) || (k === 0 && most(own, (x) => /^\d+$/.test(x)))) ? [k] : [];
  });
  for (const own of [...groups.values()].filter((g) => g.length > 1).sort((a, b) => Number(isShown(b)) - Number(isShown(a)) || b.length - a.length)) {
    const column = own[0].column;
    const rows = grid.flatMap((r, i) => {
      const over = r[column];
      const below = own.filter((c) => c.row > i);
      return !head.rows.includes(i + 1) && over.row === i && isWord(over.text) && new Set(r.filter((x) => x.text)).size > 1 && below.length > 0 && !below.some((c) => isWord(c.text)) && own.some((c) => c.row < i && !isWord(c.text)) ? [i] : [];
    });
    const ways = [
      ...columns.filter((k) => k !== column).map((k) => ({ what: 'column', n: k + 1, words: grid.map((r) => r[k]), next: { ...head, columns: inOrder([...head.columns, k + 1]) } })),
      ...rows.map((i) => ({ what: 'row', n: i + 1, words: grid[i], next: { ...head, rows: inOrder([...head.rows, i + 1]) } })),
    ];
    let best: { way: typeof ways[number]; apart: Map<string, Drawn> } | null = null;
    for (const way of ways) {
      const apart = new Map<string, Drawn>();
      for (const c of own) if (way.what === 'column' || c.row !== way.n - 1) { const key = keyOf(c, way.next); if (!apart.has(key)) apart.set(key, c); }
      if (apart.size > Math.max(1, best?.apart.size ?? 0)) best = { way, apart };
    }
    if (!best) continue;
    const { way } = best;
    const two = [...new Set([...best.apart.values()].map((c) => c.text))].slice(0, 2);
    const name = way.words.find((x) => x.text)?.text;
    return `${own.length} cells are heard with the same names${two.length < 2 ? '' : `${own.length > 2 ? ', for example ' : ': '}${two.join(' and ')}`}. Tick ${way.what} ${way.n}${name ? `, ${name},` : ''} to tell them apart.`;
  }
  return '';
}

/** The table a question is about, in the order of the questions; -1 without one. */
export const tablesAsked = (r: AccessibleReport | null): number[] =>
  (r?.open?.ask ?? []).map((q) => (q.kind === 'table' && q.file && q.line ? (r?.tables ?? []).findIndex((t) => t.file === q.file && t.line === q.line) : -1));

/** One answer stands for several tables, each with a comment of its own. */
export const isForSeveral = (q: OpenQuestion): boolean => q.kind === 'table' && !!(q.also?.length || q.said?.also?.length);
/**
 * Two names for each table, and the question about it (`ask`, -1 without one).
 * `id` is its own, and the next report gives it too. Its answer is kept under
 * `answer`, which it shares with a question about it alone (`asks`:
 * questions.ts questionKeys) and with others on its line, as one comment
 * answers for all of them.
 */
export function tableKeys(r: AccessibleReport | null, asks: string[]): Array<{ id: string; answer: string; ask: number }> {
  const tables = r?.tables ?? [];
  const questions = r?.open?.ask ?? [];
  const seen = new Map<string, number>();
  const ids = tables.map((t) => {
    const name = JSON.stringify(['read', t.file, t.name, t.source]);
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return `${name}#${n}`;
  });
  return tables.map((t, i) => {
    const isIt = (x: { file: string | null; line: number | null }) => x.file === t.file && x.line === t.line;
    const isPlaced = !!t.file && !!t.line;
    const ask = isPlaced ? questions.findIndex((q) => q.kind === 'table' && [q, ...q.also ?? []].some(isIt)) : -1;
    return { id: ids[i], ask, answer: ask >= 0 && !isForSeveral(questions[ask]) ? asks[ask] : ids[isPlaced ? tables.findIndex(isIt) : i] };
  });
}

/** What is said of a table now, `given` what was written since the report: `isKnown` is false once an older answer is taken out: how it is told then shows in the next PDF. */
export function toldNow(t: AccessibleTable, given: string | null | undefined): { head: Head; isSaid: boolean; isKnown: boolean } {
  const head = given ? headOf(given) : null;
  return { head: head ?? headInPdf(t), isSaid: given === undefined ? t.said : given !== null, isKnown: !(given === null && t.said) };
}

/** "First 8 of 40 rows", where the picture is not the whole table. */
export function partShown(t: AccessibleTable): string {
  const parts = ([[t.cells.length, t.rows, 'rows'], [widthOf(t), t.columns, 'columns']] as const).flatMap(([n, all, what]) => (all > n ? [`first ${n} of ${all.toLocaleString('en-US')} ${what}`] : []));
  const text = parts.join(', ');
  return text && `${text[0].toUpperCase()}${text.slice(1)}`;
}
/** What is told of the part that is not shown. */
export function hiddenTold(t: AccessibleTable, now: Head): string {
  const { rows, columns } = hiddenOf(t, now);
  const few = (all: number[]) => (all.length > 6 ? [...all.slice(0, 5), `${all.length - 5} more`].join(', ').replace(/, (?=[^,]*$)/, ' and ') : listOf(all));
  const part = (all: number[], what: string, others: string) => (all.length ? [`${what}${all.length > 1 ? 's' : ''} ${few(all)}, not shown, ${all.length > 1 ? 'name' : 'names'} the ${others} too`] : []);
  const text = [...part(rows, 'Row', 'columns'), ...part(columns, 'Column', 'rows')].join('. ');
  return text && `${text}.`;
}
