/**
 * The tree of a formula, which most passes over the paper walk: a node is
 * { type, text, kids, rows, base, … } by the names of MathML.
 */
const BESIDE = ['base', 'script', 'low', 'high', 'top', 'bottom', 'to'];

/** The nodes right below one, those of its row or its cells first. */
function partsOf(x) {
  const parts = [];
  const add = (y) => { if (y && typeof y === 'object') parts.push(y); };
  if (x.kids) for (const y of x.kids) add(y);
  if (x.rows) for (const row of x.rows) for (const y of row) add(y);
  for (const key of BESIDE) add(x[key]);
  return parts;
}

module.exports = { partsOf };
