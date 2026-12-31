/**
 * The rules of the paper ask for the words and the MathML of a formula before
 * and after each change, and nine times in ten nothing has changed since the
 * last time. What was said of a tree is kept with a print of all that was in
 * it, which takes a small part of the time to take again, and holds as long as
 * the tree has that print.
 */

/** A number for each string met. */
const numbers = new Map();
/** Two sums, since one of 32 bits would be the same for two trees sooner or later. */
let [a, b] = [0, 0];
/** Whether something is in the tree of which no print can be taken, it goes deeper than DEEPEST or holds itself. */
let isOdd = false;
const DEEPEST = 1000;
let root = null;

function add(n) {
  a = Math.imul(a ^ n, 0x01000193);
  a ^= a >>> 15;
  b = Math.imul(b + n | 0, 0x5bd1e995);
  b ^= b >>> 13;
}
function addText(s) {
  let n = numbers.get(s);
  if (n === undefined) numbers.set(s, n = numbers.size);
  add(n);
}
function take(v, depth) {
  switch (typeof v) {
    case 'string': add(1); addText(v); return;
    case 'number': add(2); if ((v | 0) === v) add(v); else addText(String(v)); return;
    case 'boolean': add(v ? 3 : 4); return;
    case 'undefined': add(5); return;
    case 'object': break;
    default: isOdd = true; return;
  }
  if (v === null) { add(6); return; }
  if (depth > DEEPEST || (v === root && depth)) isOdd = true;
  if (isOdd) return;
  if (Array.isArray(v)) {
    add(7);
    add(v.length);
    for (const y of v) take(y, depth + 1);
    return;
  }
  if (Object.getPrototypeOf(v) !== Object.prototype) { isOdd = true; return; }
  add(8);
  for (const key in v) { addText(key); take(v[key], depth + 1); }
  add(9);
}
/** The print of a tree, or NaN. */
function printOf(tree) {
  [a, b, isOdd] = [1, 2, false];
  root = tree;
  take(tree, 0);
  root = null;
  return isOdd ? NaN : (a >>> 0) * 0x100000 + (b >>> 12);
}

/** All that is kept, by what was asked; whoever changes how things are said in a document forgets it. */
let kept = [];
function forget() {
  kept = kept.map(() => new WeakMap());
  numbers.clear();
}

/** `say(tree, how)`, which goes by the tree and by whether `how` holds, asked once as long as the tree is the same. */
function remembered(say) {
  const n = kept.push(new WeakMap()) - 1;
  return (tree, how) => {
    if (!tree || typeof tree !== 'object') return say(tree, how);
    const print = printOf(tree);
    const last = kept[n].get(tree);
    if (last?.print === print && last.how === !!how) return last.said;
    const said = say(tree, how);
    kept[n].set(tree, { print, how: !!how, said });
    return said;
  };
}

module.exports = { forget, remembered };
