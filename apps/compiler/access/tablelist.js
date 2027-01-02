'use strict';
/** All tables of a paper as they are told, for an author who goes through them and says which columns and rows are heads. */
const { textOf } = require('./elements.js');
const { matrixOf } = require('./grid.js');
const { buildOf, toldAs } = require('./sure.js');

const MOST = 60;
const [ROWS, COLUMNS, LETTERS, NAME] = [8, 12, 40, 80];
const short = (text, length) => { const own = text.replace(/\s+/g, ' ').trim(); return own.length > length ? `${own.slice(0, length - 1).trimEnd()}…` : own; };

/** The top of a table: a cell over several rows or columns has its words in the first and null in the others. */
const cellsOf = (grid) => grid.slice(0, ROWS).map((row) => row.slice(0, COLUMNS).map((c, k) => (!c ? '' : c.isFirst && row[k - 1]?.cell !== c.cell ? short(c.words, LETTERS) : null)));

/** The cells among these that reach over others: [[row, column, rows, columns]], counted from 1, no further than what is shown. */
const spansOf = (grid) => grid.slice(0, ROWS).flatMap((row, i) => row.slice(0, COLUMNS).flatMap((c, k) => {
  if (!c?.isFirst || row[k - 1]?.cell === c.cell) return [];
  const rows = Math.min(c.cell.rows || 1, Math.min(ROWS, grid.length) - i);
  const columns = Math.min(c.cell.columns || 1, COLUMNS - k);
  return rows > 1 || columns > 1 ? [[i + 1, k + 1, rows, columns]] : [];
}));

/**
 * { tables, more }, `more` how many there are beyond the first 60:
 * [{ file, line, page, name, cells, spans, rows, columns, head, said, build }] in the order they are read, without those in cells of others.
 * `file` and `line` are those of its question; `head` is { rows, columns }, the numbers of those that are heads. `said`: a comment of the author decides it, the one
 * in `saidAt`.
 */
function listTables(doc, pageOf, placeOf, nameOf) {
  const out = [];
  let beyond = 0;
  const visit = (list, captions) => {
    for (const x of list) {
      if (x.pieces) continue;
      if (x.role !== 'Table') { const own = x.kids.filter((k) => k.role === 'Caption'); visit(x.kids, own.length ? own : captions); continue; }
      const place = placeOf(x);
      const grid = matrixOf(x);
      if (!place.line || !grid.length) continue;
      if (out.length === MOST) { beyond++; continue; }
      const page = pageOf(x);
      const { rows, more, columns, apart } = toldAs(x);
      const from = (n) => Array.from({ length: n }, (_, i) => i + 1);
      out.push({
        ...place, page, name: captions.length ? short(textOf(captions[0]), NAME) : `Table on page ${page}`, cells: cellsOf(grid), spans: spansOf(grid), rows: grid.length, columns: grid.reduce((n, r) => Math.max(n, r.length), 0),
        head: { rows: [...from(rows), ...more], columns: apart || from(columns) }, said: !!x.answer, ...(x.answer && { saidAt: { file: nameOf(x.answer.file), line: x.answer.line } }), build: buildOf(x),
      });
    }
  };
  visit(doc, []);
  return { tables: out, more: beyond };
}

module.exports = { listTables };
