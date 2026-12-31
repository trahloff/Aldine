/**
 * Which brackets and bars of a row belong together, each found in one pass: a
 * row may be as wide as its author likes.
 */

const CLOSES = { ')': '(', ']': '[', '}': '{' };
/** What brackets hold is read up to so many signs. In nested ones all of it would be read once for each. */
const WIDEST = 300;

/** Brackets in more brackets than these are not looked into. */
const DEEPEST = 30;

/** What stands before the place `i` of a row, or behind it up to `to`; gaps do not count. */
const before = (kids, i) => { let k = i - 1; while (kids[k]?.type === 'mspace') k--; return kids[k]; };
const behind = (kids, i, to = kids.length) => { let k = i + 1; while (k < to && kids[k].type === 'mspace') k++; return k < to ? kids[k] : undefined; };
/** The nearest place before `i` with what `isIt` is true of, within WIDEST signs; else -1. */
const lastBefore = (kids, i, isIt) => { for (let k = i - 1; k >= 0 && i - k <= WIDEST; k--) if (isIt(kids[k])) return k; return -1; };

/** { to, from }: where the bracket that begins at a place closes, or -1, and where the one that closes there began. `opens`, `closes`: the sign of a kid when it begins and when it ends one. */
function bracketsIn(kids, opens, closes) {
  const to = new Array(kids.length).fill(-1);
  const from = new Array(kids.length).fill(-1);
  const open = { '(': [], '[': [], '{': [] };
  kids.forEach((k, i) => {
    const sign = opens(k);
    if (Object.hasOwn(open, sign ?? '')) { open[sign].push(i); return; }
    const at = open[CLOSES[closes(k)]]?.pop();
    if (at !== undefined) { to[at] = i; from[i] = at; }
  });
  return { to, from };
}

/** Where the last sign of each pair stands. */
const endsOfPairs = (kids) => new Map(kids.flatMap((k, i) => (k?.pair ? [[k.pair, i]] : [])));

/** `find` with its answers kept for each row. For as long as no row changes. */
function kept(find) {
  const known = new WeakMap();
  return (kids) => { if (!known.has(kids)) known.set(kids, find(kids)); return known.get(kids); };
}

/** How many equal bars stand before each place of a row; that of ‖x‖_T counts too. */
function barsBefore(kids) {
  const seen = {};
  return kids.map((k) => { const text = /^m(sub|sup|subsup)$/.test(k?.type) && k.base?.type === 'mo' ? k.base.text : k?.text; return /^[|∣‖∥⦀]$/.test(text) ? (seen[text] = (seen[text] || 0) + 1) - 1 : 0; });
}

module.exports = { WIDEST, DEEPEST, before, behind, lastBefore, barsBefore, bracketsIn, endsOfPairs, kept };
