/**
 * Notes an author sets by hand: a raised mark in a cell, or in a sentence,
 * and right behind it a paragraph that begins with the same one. As loose
 * words "1 August was too wet" is a day.
 */
const { block, each, isText, leaf, piecesOf, textOf, wordsOf } = require('./elements.js');
const { replace } = require('./lists.js');

/** Letters of a cell: fewer than this. */
const SHORT = 24;
const MARK = /^(?:\d{1,2}|[a-z]|[∗*⋆★†‡§¶‖#]{1,3})$/;
/** Whether `p` is smaller than `q` beside it and stands higher. */
const isAbove = (p, q) => !!q && p.stream === q.stream && p.size < 0.85 * q.size && p.y > q.y + 0.15 * q.size;
/** The mark that a formula of nothing else is, $^a$; '' for others. */
const markOfFormula = (x) => { const own = x?.role === 'Formula' && !x.display && /^superscript \S+(?: \S+)?$/.test(x.alt || '') ? wordsOf(piecesOf(x).filter((p) => isText(p))).trim() : ''; return MARK.test(own) ? own : ''; };

/** The parts of a line: { mark, kid, from, to } for each raised mark, in their order; `isFirst`: nothing stands before it. */
function marksIn(kids) {
  const out = [];
  // most paragraphs have one size, and no mark
  let [small, large, letters] = [Infinity, 0, 0];
  const measure = (k) => { for (const p of piecesOf(k)) if (isText(p) && p.text) { const { size } = p; letters++; if (size < small) small = size; if (size > large) large = size; } };
  for (const k of kids) if (k.pieces || k.role !== 'Formula') measure(k);
  // in g/cm³ with note e the mark is all that stands beside the formula; no other paragraph needs a look into its formulas, which takes long
  if (!(small < 0.85 * large) && letters && letters < SHORT) for (const k of kids) if (!k.pieces && k.role === 'Formula') measure(k);
  if (!(small < 0.85 * large) && !kids.some(markOfFormula)) return out;
  let last = null;
  // behind g/cm³ the mark stands above the line of the formula, not above its power
  let formula = null;
  const settle = () => {
    if (!formula) return;
    const own = piecesOf(formula).filter((p) => isText(p) && p.text);
    const most = own.reduce((n, p) => Math.max(n, p.size), 0);
    last = own.findLast((p) => p.size === most) || last;
    formula = null;
  };
  kids.forEach((k, n) => {
    if (!k.pieces) {
      const mark = markOfFormula(k);
      if (mark) { settle(); out.push({ mark, n, isFirst: !last, before: last, isApart: !!piecesOf(k).find((p) => isText(p) && p.text)?.space }); }
      // of two formulas beside each other the first may be the only one with letters
      if (formula) settle();
      formula = k;
      return;
    }
    const text = k.pieces.filter((p) => isText(p) && p.text);
    if (text.length) settle();
    // where the next letter of another size stands
    const other = new Uint32Array(text.length);
    for (let i = text.length - 1; i >= 0; i--) other[i] = text[i + 1]?.size === text[i].size ? other[i + 1] : i + 1;
    for (let i = 0; i < text.length; i++) {
      const next = text[other[i]];
      const beside = last && isAbove(text[i], last) ? last : (!last || text[i].newline || text[i].space) && isAbove(text[i], next) ? next : null;
      if (!beside) { last = text[i]; continue; }
      let to = i;
      while (text[to + 1] && text[to + 1].size === text[i].size && Math.abs(text[to + 1].y - text[i].y) < 0.05 * text[i].size) to++;
      const said = wordsOf(text.slice(i, to + 1)).trim();
      for (const mark of said.split(/\s*,\s*/)) if (MARK.test(mark)) out.push({ mark, n, from: k.pieces.indexOf(text[i]), to: k.pieces.indexOf(text[to]) + 1, isFirst: !last, before: last, isAlone: mark === said, isApart: !!text[i].space || !!text[i].newline });
      i = to;
    }
  });
  return out;
}

/** Parts a paragraph at the marks in `known` that begin it or follow a sentence, or a blank where a sign as ‡ calls for no note but begins one: [paragraph], or null where it does not begin with one. */
function notesIn(x, known) {
  if (x?.role !== 'P' || x.isTitle || x.kids.some((k) => k.role === 'Note')) return null;
  const starts = marksIn(x.kids).filter((m) => known.has(m.mark) && m.isAlone !== false && (m.isFirst || /[.;)\]]$/.test(m.before?.text || '') || (m.isApart && (/,$/.test(m.before?.text || '') || !/[\da-z]/.test(m.mark)))));
  if (!starts[0]?.isFirst || !/\p{L}{2}/u.test(textOf(x))) return null;
  const seen = new Set();
  const cuts = starts.filter((m) => !seen.has(m.mark) && seen.add(m.mark));
  return cuts.map((m, i) => {
    const end = cuts[i + 1];
    const kids = [];
    x.kids.forEach((k, n) => {
      if (n < m.n || (end && n > end.n)) return;
      if (!k.pieces) { if (!(end && n === end.n)) kids.push(n === m.n ? leaf(piecesOf(k)) : k); return; }
      const own = k.pieces.slice(n === m.n ? m.from : 0, end && n === end.n && end.from !== undefined ? end.from : undefined);
      if (own.length) kids.push(leaf(own));
    });
    // the mark of a formula and the words behind it are one text
    if (kids[1]?.pieces && kids[0].pieces) kids.splice(0, 2, leaf([...kids[0].pieces, ...kids[1].pieces]));
    return block('Note', [block('P', kids)], { block: undefined, isByHand: true });
  });
}

/** Finds them behind tables and sentences. */
function findTypedNotes(doc) {
  const lists = [doc];
  each(doc, (x) => { if (x.role === 'Sect') lists.push(x.kids); });
  // before the first heading the marks are those of the authors' houses
  const first = doc.findIndex((x) => x.role === 'H' && x.heading);
  for (const list of lists) {
    for (let i = 0; i < list.length - 1; i++) {
      const x = list[i];
      const known = new Set();
      if (x.role === 'Table') each([x], (c) => { if (/^T[DH]$/.test(c.role)) for (const m of marksIn(c.kids.flatMap((k) => (k.role === 'P' ? k.kids : [k])))) if (!m.isFirst) known.add(m.mark); });
      else if (x.role === 'P' && list === doc && first >= 0 && i > first) for (const m of marksIn(x.kids)) if (!m.isFirst && /^\d$|^[^\da-z]/.test(m.mark)) known.add(m.mark);
      if (!known.size) continue;
      for (let k = i + 1; k < list.length && k < i + 12; k++) {
        // several marks in one paragraph of the text are those of addresses
        const notes = x.role === 'P' && marksIn(list[k].kids || []).length > 1 ? null : notesIn(list[k], known);
        if (!notes) { if (list[k].role === 'Caption' && x.role === 'Table') continue; break; }
        replace(list, k, 1, notes);
        k += notes.length - 1;
      }
    }
  }
}

module.exports = { findTypedNotes };
