/**
 * What calls with a spread list do, for lists of any length: a call takes
 * about 120,000 arguments, and a paragraph may have more characters.
 */

/** The smallest number of a list; Infinity for none. */
function minOf(list) {
  let found = Infinity;
  for (const n of list) found = Math.min(found, n);
  return found;
}

/** The largest number of a list; -Infinity for none. */
function maxOf(list) {
  let found = -Infinity;
  for (const n of list) found = Math.max(found, n);
  return found;
}

/** The box around some boxes [x0, y0, x1, y1]. */
const boxAround = (boxes) => [0, 1, 2, 3].map((i) => (i < 2 ? minOf : maxOf)(boxes.map((b) => b[i])));

/** Puts `items` at the end of `list`. */
function append(list, items) {
  const own = Array.isArray(items) ? items : [...items];
  // `items` may be the list itself
  for (let i = 0, { length } = own; i < length; i++) list.push(own[i]);
  return list.length;
}

/** Array.splice() with a list: takes `count` out of `list` at `at`, puts `items` there, and returns what it took. */
function replace(list, at, count, items) {
  const own = Array.isArray(items) ? items : [...items];
  if (own.length < 1000) return list.splice(at, count, ...own);
  const start = at < 0 ? Math.max(0, list.length + at) : Math.min(at, list.length);
  const behind = list.slice(start + count);
  const taken = list.slice(start, start + count);
  list.length = start;
  append(list, own);
  append(list, behind);
  return taken;
}

module.exports = { minOf, maxOf, boxAround, append, replace };
