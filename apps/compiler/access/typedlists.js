/**
 * Lists typed without an environment: paragraphs, or lines ended by hand,
 * that begin with the same sign. They become a list, so that a listener is
 * told how long it is and can pass it over.
 */
const { block, each, element, isInline, isText, leaf, piecesOf, textOf, wordsOf } = require('./elements.js');
const { replace } = require('./lists.js');

const BULLET = /^[•◦▪▸‣▶►●■∙]$/;
/** A dash begins a list, but also what somebody says: it takes three. */
const DASH = /^[–—]$/;

/** Theorems and the like as heads name them. */
const STATEMENT = /^(?:theorems?|lemm[ae]s?|propositions?|corollar(?:y|ies)|definitions?|remarks?|examples?|claims?|conjectures?|assumptions?|problems?|exercises?|questions?|notations?|observations?|facts?|hypothes[ie]s|propert(?:y|ies)|satz|sätze|korollar|bemerkung|beispiele?|behauptung|aufgabe|vermutung|annahme|théorème|lemme|corollaire|définition|remarque|exemple|exercice|teorema|proposición|corolario|definición|observación|ejemplo|ejercicio|proposizione|definizione|osservazione|esempio|esercizio|proposição|definição|observação|exemplo|exercício)\s+(?:\d|[A-Z]\.?\d)/iu;
/** Whether what stands behind the sign is the head of a theorem, set in another font than its words: a class puts ▶ before "Example 3.1." */
function isStatement(x, sign) {
  const text = piecesOf(x).filter((p) => isText(p) && p.text);
  const rest = text.slice(text.indexOf(sign) + 1);
  const words = wordsOf(rest);
  return STATEMENT.test(words) && (rest.at(-1).font !== rest[0].font || /^\p{L}+\s+[\dA-Z.]+[.:]?$/u.test(words));
}

/** The sign a paragraph begins with and how many of its first kid's pieces it takes; null for others. */
function signOf(x) {
  if (x?.role !== 'P' || x.isTitle) return null;
  const [first, second] = x.kids;
  // $\bullet$
  if (first?.role === 'Formula' && !first.display) { const own = textOf(first).trim(); return (BULLET.test(own) || own === '⋅' || own === '·') && second && !isStatement(x, piecesOf(first).filter((p) => isText(p) && p.text).at(-1)) ? { sign: '•', kid: first } : null; }
  if (!first?.pieces) return null;
  const own = first.pieces.filter(isText).filter((p) => p.text);
  const [sign, next] = own;
  if (!sign || !(BULLET.test(sign.text) || DASH.test(sign.text)) || !(next ? next.space || next.newline || next.x - sign.x2 > 0.15 * sign.size : second) || isStatement(x, sign)) return null;
  return { sign: sign.text, end: first.pieces.indexOf(sign) + 1 };
}

/**
 * Parts a paragraph at the bullets its lines begin with: [paragraph], one
 * alone where there are none. A bullet within a line parts words, and then
 * the one that begins the next line does too.
 */
function linesOf(x) {
  const text = x?.role === 'P' && !x.isTitle ? x.kids.flatMap((k) => (k.pieces ? k.pieces.filter((p) => isText(p) && p.text) : [])) : [];
  const bullets = text.filter((p) => BULLET.test(p.text));
  const begins = (p) => p.newline || p === text[0];
  if (!bullets.some((p) => p.newline) || !bullets.every((p) => begins(p) && p.text === bullets[0].text)) return [x];
  const out = [{ ...x, kids: [] }];
  for (const k of x.kids) {
    if (!k.pieces) { out.at(-1).kids.push(k); continue; }
    let part = [];
    for (const p of k.pieces) {
      if (isText(p) && p.newline && p.text === bullets[0].text && p !== text[0]) {
        if (part.length) out.at(-1).kids.push(leaf(part));
        out.push({ ...x, kids: [] });
        part = [];
      }
      part.push(p);
    }
    if (part.length) out.at(-1).kids.push(leaf(part));
  }
  return out;
}

function itemOf(x) {
  const { kid, end } = signOf(x);
  const label = kid ? piecesOf(kid) : x.kids[0].pieces.slice(0, end);
  const rest = kid ? x.kids.slice(1) : [leaf(x.kids[0].pieces.slice(end)), ...x.kids.slice(1)];
  return block('LI', [element('Lbl', [leaf(label)]), block('LBody', [{ ...x, kids: rest.filter((k) => !k.pieces || k.pieces.length) }])]);
}

/** Makes lists of them, in all of the document but in notes and lists. */
function findTypedLists(doc) {
  const holders = [doc];
  each(doc, (x) => { if (/^(?:TD|TH|Sect|BlockQuote|Aside)$/.test(x.role)) holders.push(x.kids); });
  for (const list of holders) {
    // a cell without a paragraph
    if (list !== doc && list.length && list.every(isInline)) { const lines = linesOf(block('P', list)); if (lines.length > 1) replace(list, 0, list.length, lines); }
    for (let i = 0; i < list.length; i++) {
      const lines = linesOf(list[i]);
      if (lines.length > 1) replace(list, i, 1, lines);
      const sign = signOf(list[i])?.sign;
      if (!sign) continue;
      let end = i + 1;
      // a table or a figure that floats between two of them stands behind the list
      const floats = [];
      let before = null;
      for (; end < list.length; end++) {
        let n = end;
        while (list[n]?.float) n++;
        if (n > end && signOf(list[n])?.sign === sign) { before ??= [...list]; floats.push(...list.slice(end, n)); replace(list, end, n - end, []); }
        const more = linesOf(list[end]);
        if (more.length > 1) replace(list, end, 1, more);
        if (signOf(list[end])?.sign !== sign) break;
      }
      if (end - i < (DASH.test(sign) ? 3 : 2)) { if (before) replace(list, 0, list.length, before); continue; }
      replace(list, i, end - i, [block('L', list.slice(i, end).map(itemOf)), ...floats]);
    }
  }
}

module.exports = { findTypedLists };
