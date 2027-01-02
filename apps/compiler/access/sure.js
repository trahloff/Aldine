'use strict';
/**
 * How sure it is which rows of a table are its head and which columns name its rows. It looks at the table as it is told and at the
 * lines in it, and not at the rules that have decided: a rule that is wrong is sure of itself.
 */
const { piecesOf } = require('./elements.js');
const { filled, isBlank, isHead, isMark, isNumber, isWord, matrixOf } = require('./grid.js');
const { readingsOf, scoreColumns } = require('./score.js');


/** What speaks against the head of `rows` rows, or null: { why, readings } with the numbers of rows it may have. */
function doubtOfHead(grid, head, lines, isBold, isNone) {
  const body = grid.slice(head).filter((r) => filled(r).length > 1);
  if (body.length < 2 || grid[0].length < 2) return null;
  const others = body.slice(1);
  const columns = Array.from({ length: grid[0].length - 1 }, (_, k) => k + 1);
  const ofNumbers = columns.filter((k) => { const own = others.map((r) => r[k]).filter((c) => c && !isBlank(c.words)); return own.length > 0 && own.filter((c) => isNumber(c.words)).length > 0.6 * own.length; });
  const at = (row) => ofNumbers.map((k) => row?.[k]).filter((c) => c && !isBlank(c.words));
  if (!head) return isNone ? { why: 'no row looks like a head', readings: [1, 0], isNone: true } : null;
  const next = grid[head];
  if (ofNumbers.length) {
    const under = at(next);
    // words over numbers: closed | open may be names or values; between the line of the head and the values they are values
    // but a row that says nothing of itself may name them all the same
    const isNamed = !!next[0]?.words;
    if (!(isNamed && lines[head] && !lines[head + 1]) && under.length > 1 && under.every((c) => isWord(c.words) || isMark(c.words)) && filled(next).length > 1) return { why: 'the row below the head has words over numbers', readings: [head, head + 1] };
    // 1 | 2 | 3 | 1 | 2 | 3 below two spans
    const own = under.map((c) => c.words);
    const half = own.length / 2;
    if (head < 3 && own.length > 3 && own.every((w) => /^\d{1,5}$/.test(w)) && Number.isInteger(half) && own.slice(0, half).join() === own.slice(half).join() && grid[head - 1].some((c) => c?.cell.columns > 1)) return { why: 'the row below the head counts', readings: [head, head + 1] };
    const last = at(grid[head - 1]);
    // 0.04 | 0.16 | 0.36 rise, as what columns are named by
    const values = last.filter((c) => isNumber(c.words)).map((c) => parseFloat(c.words.replace(/[^\d.]/g, '')));
    const rises = values.every((v, k) => !k || v > values[k - 1]) || values.every((v, k) => !k || v < values[k - 1]);
    if (!rises && last.length > 1 && last.filter((c) => /\d[.,]\d/.test(c.words) && isNumber(c.words)).length > 0.5 * last.length) return { why: 'the last row of the head has values', readings: [head - 1, head] };
    // Third sack | closed | open below two spans, and Third lamp | 1.96 | 0.61: a row like the others, or names
    const [corner, first] = [grid[head - 1][0], next[0]];
    if (head > 1 && !lines[head] && corner?.isFirst && isWord(corner.words) && /\s/.test(corner.words) && first && isWord(first.words) && /\s/.test(first.words) && !isBold) return { why: 'the last row of the head begins as the rows below it do', readings: [head, head - 1] };
    return null;
  }
  // nothing but words: only a line or the type sets the head off
  if (!lines[head] && !isBold) return { why: 'words above words, and no line between them', readings: [head, 0], isLikely: true };
  return null;
}

/** Whether a row further down has words where the others have numbers, and is told as one of them: { why, rows }, the numbers of such rows, or null. */
function doubtOfMiddle(grid, head, lines) {
  const body = grid.slice(head);
  if (body.length < 4 || !head) return null;
  const columns = Array.from({ length: grid[0].length - 1 }, (_, k) => k + 1);
  const ofNumbers = columns.filter((k) => { const own = body.map((r) => r[k]).filter((c) => c && !isBlank(c.words)); return own.length > 2 && own.filter((c) => isNumber(c.words)).length > 0.5 * own.length; });
  if (ofNumbers.length < 2) return null;
  const rows = [];
  body.forEach((r, i) => {
    if (!i || isHead(r)) return;
    const own = filled(r.map((c, k) => (ofNumbers.includes(k) ? c : null))).filter((c) => c.isFirst && !isBlank(c.words));
    // Optimiser | Adam | Adam in the midst of the numbers of a list says what is used: a line, or the words of the head again, set a head off
    const isAgain = grid.slice(0, head).some((h) => own.every((c) => filled(h).some((d) => d.words === c.words)));
    if (!isAgain && !lines[head + i] && !lines[head + i + 1]) return;
    if (own.length > 1 && own.filter((c) => /\p{L}/u.test(c.words) && !isMark(c.words)).length > 0.5 * own.length) rows.push(head + i + 1);
  });
  return rows.length && rows.length < 0.4 * body.length ? { why: 'a row further down has words over numbers', rows } : null;
}

/** The author is asked about the columns where the reading told is right in fewer than four of five such tables. */
const SURE = 0.8;

/** The columns that name the rows, where others may as well (score.js), or null: { why, readings, doubt }, the numbers of the columns in each reading, that told now first, and the chance that it is wrong. */
function doubtOfNames(table, grid) {
  const all = table.readings || readingsOf(scoreColumns(table).scored);
  const { columns, apart } = toldAs(grid);
  const told = apart || Array.from({ length: columns }, (_, k) => k + 1);
  const isTold = (r) => String(r.named) === String(told);
  const chance = all.find(isTold)?.chance || 0;
  const others = all.filter((r) => !isTold(r));
  if (!others.length || chance >= SURE) return null;
  return { why: 'as much speaks for a column of names as against it', readings: [told, ...others.map((r) => r.named)], doubt: 1 - chance };
}

/** The doubts about a table: { head, middle, names, size }, each { why, readings } or null; none about one the author has answered for. */
function doubtsOf(table) {
  const grid = matrixOf(table);
  const size = piecesOf(table).length;
  if (table.said || grid.length < 3) return { head: null, middle: null, names: null, size };
  let head = 0;
  while (head < grid.length && isHead(grid[head])) head++;
  const lines = table.kids.filter((r) => r.role === 'TR').map((r) => !!r.isBelowLine);
  return { head: doubtOfHead(grid, head, lines, !!table.hasBoldHead, !!table.isWithoutHead), middle: doubtOfMiddle(grid, head, lines), names: doubtOfNames(table, grid), size, rows: head };
}

/** The numbers of all rows that are heads: `rows` from the first on, and `more` further down. */
const headsOf = ({ rows, more = [] }) => [...Array.from({ length: rows }, (_, i) => i + 1), ...more];

/** What stands behind "% !header = " for these rows and columns. */
function answerFor({ rows, more = [], columns, apart = null }) {
  const all = headsOf({ rows, more });
  // it reads "3 rows", and no more in a word
  const ofRows = more.length || rows > 3 ? `row${all.length > 1 ? 's' : ''} ${all.join(', ')}` : !rows ? '' : rows === 1 ? 'first row' : `${rows} rows`;
  const ofColumns = apart ? `${apart.length > 1 ? 'columns' : 'column'} ${apart.join(', ')}` : !columns ? '' : columns === 1 ? 'first column' : columns < 4 ? `${columns} columns` : `columns ${Array.from({ length: columns }, (_, k) => k + 1).join(', ')}`;
  return [ofRows, ofColumns].filter(Boolean).join(' and ') || 'none';
}

const COUNTS = ['No', 'The first', 'The first two', 'The first three'];
const ofRow = (n) => (n < 2 ? `${COUNTS[n]} row names the columns` : `${COUNTS[n]} rows name the columns`);
const ofColumn = (n) => (n < 2 ? `${COUNTS[n]} column names the rows` : `${COUNTS[n]} columns name the rows`);
/** The same for the numbers of the rows. */
const ofRows = (own) => (own.length < 4 && own.every((n, i) => n === i + 1) ? ofRow(own.length) : own.length < 2 ? `Row ${own[0]} names the columns` : `Rows ${own.slice(0, -1).join(', ')} and ${own.at(-1)} name the columns`);
/** The same for the numbers of the columns. */
const ofColumns = (own) => (own.length < 4 && own.every((n, i) => n === i + 1) ? ofColumn(own.length) : own.length < 2 ? `Column ${own[0]} names the rows` : `Columns ${own.slice(0, -1).join(', ')} and ${own.at(-1)} name the rows`);

/** { columns, apart } for the numbers of columns that name rows: how many from the first on, or, with others between them, which. */
const asColumns = (named) => (named.every((n, i) => n === i + 1) ? { columns: named.length, apart: null } : { columns: 0, apart: named });

/** How a table is told: { rows, more, columns, apart }, the rows at its top that are heads, the numbers of those further down, and the columns that name rows. */
function toldAs(grid) {
  let rows = 0;
  while (rows < grid.length && isHead(grid[rows])) rows++;
  const more = grid.flatMap((r, i) => (i > rows && isHead(r) ? [i + 1] : []));
  const body = grid.slice(rows).filter((r) => !isHead(r) && filled(r).length > 1);
  const names = (k) => { const own = body.map((r) => r[k]).filter((c) => c?.isFirst && !isBlank(c.words)); return own.length > 0 && own.filter((c) => c.cell.role === 'TH').length > 0.5 * own.length; };
  return { rows, more, ...asColumns((grid[0] || []).flatMap((_, k) => (names(k) ? [k + 1] : []))) };
}

/**
 * The question to the author about a table of which the writer is not sure, or null:
 * { times, doubt, now, options: [{ answer, told }] }, an answer being what stands behind "% !header = ".
 */
function questionOf(table) {
  const { head, middle, names } = doubtsOf(table);
  const grid = matrixOf(table);
  const now = toldAs(grid);
  // more heads than an author would count, or more rows at the top than the comment can say
  if (now.more.length > 20 || now.rows > 3) return null;
  const times = grid.reduce((n, r) => n + r.filter((c) => c?.isFirst && c.cell.role === 'TD' && c.words).length, 0);
  const asked = (doubt, ways) => {
    const options = ways.map(([told, change]) => ({ answer: answerFor({ ...now, ...change }), told }));
    return { times, doubt, now: answerFor(now), options: options.filter((o, i) => options.findIndex((y) => y.answer === o.answer) === i) };
  };
  // how often what is told was wrong, in the tables that were read: few for the heads, so these are round
  const questions = [];
  if (head) questions.push(asked(head.isNone ? 0.4 : head.isLikely ? 0.2 : 0.5, head.readings.map((n) => [ofRow(n), { rows: n }])));
  if (middle && middle.rows.length < 6) {
    const which = middle.rows.length === 1 ? `row ${middle.rows[0]} names` : `rows ${middle.rows.slice(0, -1).join(', ')} and ${middle.rows.at(-1)} name`;
    const all = [...now.more, ...middle.rows].sort((a, b) => a - b);
    questions.push(asked(0.6, [[`Further down ${which} columns too`, { more: all }], [`Further down ${which.replace(' names', ' has').replace(' name', ' have')} values only`, {}]]));
  }
  if (names) questions.push(asked(names.doubt, names.readings.filter((own) => own.length < 7).map((own) => [ofColumns(own), asColumns(own)])));
  return questions.reduce((most, q) => (most && most.doubt >= q.doubt ? most : q), null);
}

/** The same of a table whose author has answered: what else could be said of it, and `answer`, what is said now. */
function questionAgain(table) {
  const now = toldAs(matrixOf(table));
  const again = questionOf({ ...table, said: false });
  const other = (rows) => ({ answer: answerFor({ ...now, more: [], rows }), told: ofRow(rows) });
  const answer = answerFor(now);
  const own = now.apart || Array.from({ length: now.columns }, (_, k) => k + 1);
  const told = [ofRows(headsOf(now)), ...(own.length ? [ofColumns(own)] : [])].join('. ');
  const options = [{ answer, told }, ...(again ? again.options : [0, 1, 2].filter((rows) => rows < table.kids.length).map(other))];
  return { times: again?.times || 1, doubt: 0, now: answer, answer, options: options.filter((o, i) => options.findIndex((y) => y.answer === o.answer) === i) };
}

/** Gives the heads of a table as its author says they are, `said` of headerOf() in source.js, and no others, whatever \endhead or a name over several rows would make one. */
function applySaid(table, said) {
  const grid = matrixOf(table);
  const heads = new Set([...Array.from({ length: said.rows }, (_, i) => i + 1), ...said.more]);
  const isNamed = (k) => said.column && (said.apart ? said.apart.includes(k + 1) : k < said.columns);
  grid.forEach((r, i) => {
    const isOver = filled(r).length > 1;
    r.forEach((c, k) => {
      if (!c?.isFirst || (k && r[k - 1]?.cell === c.cell)) return;
      const scope = heads.has(i + 1) ? 'Column' : isNamed(k) && (isOver || c.cell.scope === 'Row') ? 'Row' : undefined;
      if (!scope) Object.assign(c.cell, { role: 'TD', scope });
      else if (c.cell.kids.length) Object.assign(c.cell, { role: 'TH', scope });
    });
  });
}

/** What tables of one build share, as five with Method | Task | Gain in one paper: the names of their columns and how they are told. An answer for one holds for all. */
function buildOf(table) {
  const grid = matrixOf(table);
  const { rows, columns, apart } = toldAs(grid);
  const names = grid.slice(0, rows).map((r) => filled(r).map((c) => c.words).join(' | '));
  return rows ? [...names, answerFor({ rows, columns, apart })].join('\n') : null;
}

module.exports = { answerFor, applySaid, buildOf, doubtsOf, questionAgain, questionOf, toldAs: (table) => toldAs(matrixOf(table)) };
