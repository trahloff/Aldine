'use strict';
/** A finished table by rows and columns, and what its cells hold; for what looks at it as it is told (sure.js, score.js). */
const { textOf } = require('./elements.js');

const isNumber = (w) => /\d/.test(w) && !/[@=]/.test(w) && /^[^\p{L}]*(?:[eE][\u2212+-]?\d+)?[^\p{L}]*[kKMGTBxs%]?$/u.test(w);
const isBlank = (w) => /^[\s/\u2212–—-]*$/.test(w);
const isMark = (w) => /^[✓✔✗✘×√•●◦○∘⋆★☆]+$/.test(w) || /^(?:yes|no|true|false|check|cross)$/i.test(w);
const isWord = (w) => /\p{L}/u.test(w) && !isNumber(w) && !isMark(w);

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

/** The rows at the top that are heads. */
const headsOf = (rows) => { const n = rows.findIndex((r) => !isHead(r)); return n < 0 ? rows : rows.slice(0, n); };

module.exports = { filled, headsOf, isBlank, isHead, isMark, isNumber, isWord, matrixOf };
