/**
 * The elements of the tagged document while it is built. An element is
 * { role, kids, block, … }; a leaf is { pieces } and stands for page content.
 * Roles are those of PDF, and `H` for a heading whose level is not set yet.
 */
const { about, atHand, backTo } = require('./guard.js');

const isText = (p) => p.isText ?? (p.kind === 'G' && !p.repeated && !p.running);
/** An image or a form of the page; what lies in a form is part of that one. */
const isImage = (p) => p.kind === 'W' && (p.arg === 14 || p.arg === 12 || p.arg > 255) && !!p.stream?.page;

const element = (role, kids = [], more = {}) => ({ role, kids, ...more });
const block = (role, kids, more) => element(role, kids, { block: true, ...more });
const leaf = (pieces) => ({ pieces });

const INLINE = new Set(['Figure', 'Formula', 'Note', 'Reference', 'Span', 'Link', 'Lbl', 'Code', 'Annot', 'Form']);
const isInline = (x) => !!x.pieces || (!x.block && INLINE.has(x.role));

function gather(x, out) {
  for (const k of x.kids) if (k.pieces) for (const p of k.pieces) out.push(p); else gather(k, out);
  return out;
}
const piecesOf = (x) => x.pieces || gather(x, []);
const textPieces = (x) => piecesOf(x).filter(isText);
function firstText(x) {
  if (x.pieces) return x.pieces.find(isText);
  for (const k of x.kids) { const p = firstText(k); if (p) return p; }
  return undefined;
}
function lastText(list) {
  for (let i = list.length - 1; i >= 0; i--) { const p = list[i].pieces ? list[i].pieces.findLast(isText) : lastText(list[i].kids); if (p) return p; }
  return undefined;
}

/** Blanks other than one between two words. */
const ODD_BLANKS = /[^\S ]| {2}|^ | $/;
/** The words of some pieces. */
function wordsOf(pieces) {
  let s = '';
  for (const p of pieces) {
    if (!isText(p)) continue;
    if (p.space && s) s += ' ';
    if (!p.soft) s += p.text;
  }
  return ODD_BLANKS.test(s) ? s.replace(/\s+/g, ' ').trim() : s;
}
/** The words of the elements met while nothing changes the document; null at other times. */
let texts = null;
/** What `read` returns, which asks for words again and again and changes none: those of an element are put together once. */
function reading(read) {
  if (texts) return read();
  texts = new Map();
  try { return read(); } finally { texts = null; }
}
/** The words of an element. Between blocks stands a blank, between parts of a line only where the page has one. */
function textOf(x) {
  if (!texts) return joinedText(x);
  let s = texts.get(x);
  if (s === undefined) texts.set(x, s = joinedText(x));
  return s;
}
function joinedText(x) {
  if (x.pieces) return wordsOf(x.pieces);
  let s = '';
  x.kids.forEach((k, i) => {
    const words = textOf(k);
    if (s && words && (k.block || x.kids[i - 1].block || firstText(k)?.space)) s += ' ';
    s += words;
  });
  return s;
}

/** Calls `visit(element, siblings)` for every element, parents first. */
function each(list, visit) {
  const before = atHand();
  for (const x of list.slice()) {
    if (x.pieces) continue;
    if (x.guarded) about(x);
    visit(x, list);
    const { kids } = x;
    // most have one leaf
    if (kids.length > 1 || (kids.length && !kids[0].pieces)) each(kids, visit);
  }
  backTo(before);
}
function find(list, test) {
  for (const x of list) {
    if (x.pieces) continue;
    const hit = test(x) ? x : find(x.kids, test);
    if (hit) return hit;
  }
  return null;
}
function remove(list, x) {
  const i = list.indexOf(x);
  if (i >= 0) list.splice(i, 1);
}

/** Characters as the page has them: a macro may make the end of a formula first, \\boldsymbol a box in it. As they are when they do not all stand in one stream. */
function inPageOrder(pieces) {
  const [first] = pieces;
  let isSorted = true;
  for (let i = 0; i < pieces.length; i++) {
    if (pieces[i].order === undefined || pieces[i].stream !== first.stream) return pieces;
    if (i && pieces[i].order < pieces[i - 1].order) isSorted = false;
  }
  return isSorted ? pieces : [...pieces].sort((a, b) => a.order - b.order);
}

module.exports = { inPageOrder, isText, isImage, element, block, leaf, isInline, piecesOf, textPieces, firstText, lastText, wordsOf, textOf, reading, each, find, remove };
