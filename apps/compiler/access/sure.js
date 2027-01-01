'use strict';
/**
 * How sure it is which rows of a table are its head and which columns name its rows. It looks at the table as it is told and at the
 * lines in it, and not at the rules that have decided: a rule that is wrong is sure of itself.
 */
const { piecesOf, textOf } = require('./elements.js');

const isNumber = (w) => /\d/.test(w) && !/[@=]/.test(w) && /^[^\p{L}]*(?:[eE][\u2212+-]?\d+)?[^\p{L}]*[kKMGTBxs%]?$/u.test(w);
const isBlank = (w) => /^[\s/\u2212–—-]*$/.test(w);
const isMark = (w) => /^[✓✔✗✘×√•●◦○∘⋆★☆]+$/.test(w) || /^(?:yes|no|true|false)$/i.test(w);
const isWord = (w) => /\p{L}/u.test(w) && !isNumber(w) && !isMark(w);
const MANY = 60;

/** The cells of a table by row and column, a cell over several rows in each of them: [[{ cell, words, isFirst }]]. */
function matrixOf(table) {
  const reach = [];
  return table.kids.filter((r) => r.role === 'TR').map((r, i) => {
    const row = [];
    let at = 0;
    for (const cell of r.kids) {
      while (reach[at]?.until > i) at++;
      const words = textOf(cell).replace(/\s+/g, ' ').trim();
      for (let k = 0; k < (cell.columns || 1); k++) reach[at + k] = { cell, words, until: i + (cell.rows || 1), from: i };
      at += cell.columns || 1;
    }
    for (let k = 0; k < reach.length; k++) row[k] = reach[k]?.until > i ? { ...reach[k], isFirst: reach[k].from === i } : null;
    return row;
  });
}

const isHead = (row) => { const own = row.filter((c) => c?.isFirst && c.words); return own.length > 0 && own.every((c) => c.cell.role === 'TH' && c.cell.scope === 'Column'); };
const filled = (row) => row.filter((c, k) => c && c.words && (!k || row[k - 1]?.cell !== c.cell));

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

/** What speaks against the columns that name the rows, or null: { why, readings } with the numbers of columns. */
function doubtOfNames(grid, head) {
  const body = grid.slice(head).filter((r) => filled(r).length > 1 && !isHead(r));
  const width = grid[0].length;
  if (body.length < 3 || width < 3) return null;
  const own = (k) => body.map((r) => r[k]).filter((c) => c && c.words);
  const share = (k, is) => { const all = own(k); return all.length ? all.filter((c) => is(c.words)).length / all.length : 0; };
  const names = (k) => { const all = own(k).filter((c) => !isBlank(c.words)); return all.length > 0 && all.filter((c) => c.cell.role === 'TH').length > 0.5 * all.length; };
  const ofWords = [];
  for (let k = 0; k < width && own(k).length > 0.4 * body.length && share(k, (w) => isWord(w) && w.length < MANY) > 0.7; k++) ofWords.push(k);
  const numbersBehind = Array.from({ length: width }, (_, k) => k).filter((k) => k >= ofWords.length && share(k, isNumber) > 0.5).length;
  if (!ofWords.length) {
    // numbers that do not rise, and signs: 3 | 1 | 2 or (a, b) under a name may say for what a row is, if no two are alike
    const first = own(0);
    const isNamedColumn = grid.slice(0, head).some((r) => /[\p{L}#]/u.test(r[0]?.words || ''));
    if (names(0) || !isNamedColumn || first.length < body.length || new Set(first.map((c) => c.words)).size < first.length || !numbersBehind) return null;
    return { why: 'a first column with no two alike', readings: [0, 1], isOfNumbers: share(0, isNumber) > 0.7 };
  }
  if (!names(0)) return numbersBehind ? { why: 'words at the left that are no names', readings: [0, 1] } : null;
  if (!numbersBehind) return null;
  const [unnamed, named] = [[], []];
  for (const k of ofWords.slice(1)) {
    const twins = new Set();
    let [alike, apart] = [0, 0];
    body.forEach((r, i) => body.slice(0, i).forEach((y, n) => {
      if (!ofWords.every((m) => m === k || (r[m]?.words || '') === (y[m]?.words || ''))) return;
      alike++;
      if ((r[k]?.words || '') !== (y[k]?.words || '')) { apart++; twins.add(i); twins.add(n); }
    }));
    const part = twins.size / body.length;
    if (!names(k) && part > 0.2) unnamed.push(k);
    if (names(k) && part < 0.3 && own(k).some((c) => c.isFirst)) named.push(k);
  }
  const upTo = (from, last) => Array.from({ length: last - from + 2 }, (_, i) => from + i);
  if (unnamed.length) return { why: 'a later column tells some rows apart', readings: upTo(unnamed[0], unnamed.at(-1)) };
  if (named.length) return { why: 'a later column tells few rows apart', readings: upTo(named[0], named.at(-1)).reverse() };
  return null;
}

/** The doubts about a table: { head, middle, names, size }, each { why, readings } or null; none about one the author has answered for. */
function doubtsOf(table) {
  const grid = matrixOf(table);
  const size = piecesOf(table).length;
  if (table.said || grid.length < 3) return { head: null, middle: null, names: null, size };
  let head = 0;
  while (head < grid.length && isHead(grid[head])) head++;
  const lines = table.kids.filter((r) => r.role === 'TR').map((r) => !!r.isBelowLine);
  return { head: doubtOfHead(grid, head, lines, !!table.hasBoldHead, !!table.isWithoutHead), middle: doubtOfMiddle(grid, head, lines), names: doubtOfNames(grid, head), size, rows: head };
}

/** What stands behind "% !header = " for these rows and columns. */
function answerFor({ rows, more = [], columns }) {
  const ofRows = more.length ? `rows ${[...Array.from({ length: rows }, (_, i) => i + 1), ...more].join(', ')}` : !rows ? '' : rows === 1 ? 'first row' : `${rows} rows`;
  const ofColumns = !columns ? '' : columns === 1 ? 'first column' : `${columns} columns`;
  return [ofRows, ofColumns].filter(Boolean).join(' and ') || 'none';
}

const COUNTS = ['No', 'The first', 'The first two', 'The first three'];
const ofRow = (n) => (n < 2 ? `${COUNTS[n]} row names the columns` : `${COUNTS[n]} rows name the columns`);
const ofColumn = (n) => (n < 2 ? `${COUNTS[n]} column names the rows` : `${COUNTS[n]} columns name the rows`);

/** How a table is told: { rows, more, columns }, the rows at its top that are heads, the numbers of those further down, and the columns that name rows. */
function toldAs(grid) {
  let rows = 0;
  while (rows < grid.length && isHead(grid[rows])) rows++;
  const more = grid.flatMap((r, i) => (i > rows && isHead(r) ? [i + 1] : []));
  const body = grid.slice(rows).filter((r) => !isHead(r) && filled(r).length > 1);
  const names = (k) => { const own = body.map((r) => r[k]).filter((c) => c?.isFirst && !isBlank(c.words)); return own.length > 0 && own.filter((c) => c.cell.role === 'TH').length > 0.5 * own.length; };
  let columns = 0;
  while (columns < (grid[0]?.length || 0) && names(columns)) columns++;
  // Cart | Owner | Load, where the first and the third name the rows
  const isApart = (grid[0] || []).some((_, k) => k > columns && names(k));
  return { rows, more, columns, isApart };
}

/**
 * The question to the author about a table of which the writer is not sure, or null:
 * { times, doubt, now, options: [{ answer, told }] }, an answer being what stands behind "% !header = ".
 */
function questionOf(table) {
  const { head, middle, names } = doubtsOf(table);
  const grid = matrixOf(table);
  const now = toldAs(grid);
  // names the comment cannot say, more heads than an author would count, or more rows at the top than the comment can say
  if (now.isApart || now.more.length > 20 || now.rows > 3 || now.columns > 3) return null;
  const times = grid.reduce((n, r) => n + r.filter((c) => c?.isFirst && c.cell.role === 'TD' && c.words).length, 0);
  const asked = (doubt, ways) => {
    const options = ways.map(([told, change]) => ({ answer: answerFor({ ...now, ...change }), told }));
    return { times, doubt, now: answerFor(now), options: options.filter((o, i) => options.findIndex((y) => y.answer === o.answer) === i) };
  };
  if (head) return asked(head.isNone ? 1 : head.isLikely ? 0.2 : 0.8, head.readings.map((n) => [ofRow(n), { rows: n }]));
  if (middle && middle.rows.length < 6) {
    const which = middle.rows.length === 1 ? `row ${middle.rows[0]} names` : `rows ${middle.rows.slice(0, -1).join(', ')} and ${middle.rows.at(-1)} name`;
    const all = [...now.more, ...middle.rows].sort((a, b) => a - b);
    return asked(0.7, [[`Further down ${which} columns too`, { more: all }], [`Further down ${which.replace(' names', ' has').replace(' name', ' have')} values only`, {}]]);
  }
  if (names) return asked(names.isOfNumbers ? 0.3 : 0.5, names.readings.map((n) => [ofColumn(n), { columns: n }]));
  return null;
}

/** The same of a table whose author has answered: what else could be said of it, and `answer`, what is said now. */
function questionAgain(table) {
  const now = toldAs(matrixOf(table));
  const again = questionOf({ ...table, said: false });
  const other = (rows) => ({ answer: answerFor({ ...now, more: [], rows }), told: ofRow(rows) });
  const answer = answerFor(now);
  const told = [ofRow(Math.min(now.rows, 3)), ...(now.columns ? [ofColumn(Math.min(now.columns, 3))] : [])].join('. ');
  const options = [{ answer, told }, ...(again ? again.options : [0, 1, 2].filter((rows) => rows < table.kids.length).map(other))];
  return { times: again?.times || 1, doubt: 0, now: answer, answer, options: options.filter((o, i) => options.findIndex((y) => y.answer === o.answer) === i) };
}

/** Gives the heads of a table as its author says they are, `said` of headerOf() in source.js: the rows further down, and as many columns as it says. */
function applySaid(table, said) {
  const grid = matrixOf(table);
  const isOver = (r) => filled(r).length > 1;
  for (const n of said.more) for (const c of grid[n - 1] || []) if (c?.isFirst && c.cell.kids.length) Object.assign(c.cell, { role: 'TH', scope: 'Column' });
  if (!said.columns) return;
  for (const r of grid) {
    if (isHead(r) || !isOver(r)) continue;
    r.forEach((c, k) => {
      if (!c?.isFirst || !c.cell.kids.length || (k && r[k - 1]?.cell === c.cell)) return;
      if (k < said.columns) Object.assign(c.cell, { role: 'TH', scope: 'Row' });
      else if (c.cell.role === 'TH' && c.cell.scope === 'Row') Object.assign(c.cell, { role: 'TD', scope: undefined });
    });
  }
}

module.exports = { answerFor, applySaid, doubtsOf, questionAgain, questionOf, toldAs: (table) => toldAs(matrixOf(table)) };
