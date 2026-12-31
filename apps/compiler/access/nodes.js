/**
 * The tree of a formula, which most passes over the paper walk: a node is
 * { type, text, kids, rows, base, … } by the names of MathML. A paper has these
 * walks by the million and three nodes in four are letters, signs and numbers:
 * what is here is written for speed.
 */

/** Whether a node of this type has none below it. */
const isLeaf = (type) => type === 'mi' || type === 'mo' || type === 'mn' || type === 'mtext' || type === 'mspace';
const NONE = Object.freeze([]);

/** The nodes right below one, those of its row or its cells first. The list is for reading only. */
function partsOf(x) {
  if (isLeaf(x.type)) return NONE;
  const parts = [];
  const { kids, rows, base, script, low, high, top, bottom, to } = x;
  if (kids) for (const y of kids) if (y && typeof y === 'object') parts.push(y);
  if (rows) for (const row of rows) for (const y of row) if (y && typeof y === 'object') parts.push(y);
  if (base && typeof base === 'object') parts.push(base);
  if (script && typeof script === 'object') parts.push(script);
  if (low && typeof low === 'object') parts.push(low);
  if (high && typeof high === 'object') parts.push(high);
  if (top && typeof top === 'object') parts.push(top);
  if (bottom && typeof bottom === 'object') parts.push(bottom);
  if (to && typeof to === 'object') parts.push(to);
  return parts;
}

/** Calls `visit` for each node of these trees, a node before those below it. */
function eachNode(list, visit) {
  for (const x of list) {
    visit(x);
    if (!isLeaf(x.type)) eachNode(partsOf(x), visit);
  }
}

/** The nodes of `kids` with those of its rows, which `isOpen` tells, in their place, without gaps. */
function flatRow(kids, isOpen) {
  const all = [];
  const take = (list) => { for (const k of list) if (k.type !== 'mspace') { if (k.type === 'mrow' && isOpen(k)) take(k.kids); else all.push(k); } };
  take(kids);
  return all;
}

module.exports = { isLeaf, partsOf, eachNode, flatRow };
