/**
 * Characters by the million, kept in columns as those of the writer are
 * (../letters.js): an object holds its number only, and the fields it is asked
 * for come from arrays. `{ ...row }` copies none of them.
 */
const { Shared } = require('../letters.js');

const EMPTY = 1 << 12;

/**
 * `whole`: fields that are whole numbers. `others`: fields of any other value,
 * of which few are different. Returns make(…values), in the order of both lists.
 */
function rowsOf(whole, others) {
  const names = [...whole, ...others];
  const columns = names.map(() => new Int32Array(EMPTY));
  const values = others.map(() => new Shared());
  let count = 0;
  class Row { constructor(i) { this.i = i; } }
  Object.defineProperty(Row.prototype, 'kind', { value: 'G' });
  const write = names.map((_, c) => (c < whole.length
    ? (i, v) => { columns[c][i] = v; if (columns[c][i] !== v) throw new Error('damaged notes'); }
    : (i, v) => { columns[c][i] = values[c - whole.length].numberOf(v); }));
  names.forEach((name, c) => {
    const shared = values[c - whole.length];
    Object.defineProperty(Row.prototype, name, {
      get: shared ? function get() { return shared.values[columns[c][this.i]]; } : function get() { return columns[c][this.i]; },
      set(v) { write[c](this.i, v); },
    });
  });
  return (...given) => {
    if (count === columns[0].length) columns.forEach((old, c) => { columns[c] = new Int32Array(2 * count); columns[c].set(old); });
    const i = count++;
    for (let c = 0; c < given.length; c++) write[c](i, given[c]);
    return new Row(i);
  };
}

module.exports = { rowsOf };
