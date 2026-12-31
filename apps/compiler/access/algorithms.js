/**
 * The steps of an algorithm as lists in each other: the steps inside a loop or
 * a condition are a list in the step that begins it, so that a listener hears
 * where it ends also when the page has no "end for". No package tells the
 * writer its blocks; how far a step is indented does.
 */
const { element, block, leaf, isText, textPieces, firstText, wordsOf, textOf } = require('./elements.js');
const { append } = require('./lists.js');

/** A step this much further in, in its own size, is one level deeper. */
const DEEPER = 0.5;
const NUMBER = /^\(?\d{1,4}\)?[.:]?$/;

/** No step is indented by more than this many letters at once. */
const FAR = 5;

/** The first letter of a step on its line: brackets of a big size may come before it in the file. */
function leftmost(body) {
  // the words in a formula, \text{IG}, stand before its signs in the file
  const first = firstText(body);
  const start = first?.order === undefined ? first : textPieces(body).filter((p) => p.stream === first.stream && p.order !== undefined).reduce((a, p) => (p.order < a.order ? p : a), first);
  if (!start || start.x === undefined || !/^[([{⟨|‖⌊⌈)\]}]/.test(start.text)) return start;
  const all = textPieces(body).filter((p) => p.stream === start.stream && p.x !== undefined);
  const letter = all.find((p) => /[\p{L}\p{N}]/u.test(p.text)) || start;
  return all.filter((p) => Math.abs(p.y - letter.y) < 0.3 * letter.size).reduce((a, p) => (p.x < a.x ? p : a), letter);
}

/** Where TeX stood in the source when it set `p`. */
const typedAt = (p) => (p?.file ? `${p.file} ${p.place}` : null);

/** Whether a step says the rest of the one before it: that has an open bracket, which this one closes, and it begins as no step does. */
function goesOnIn(before, body) {
  if (before?.kids.at(-1)?.role !== 'P' || body.kids.length !== 1 || body.kids[0].role !== 'P') return false;
  const [said, rest] = [textOf(before.kids.at(-1)), textOf(body).trim()];
  const open = (words) => [...words].reduce((n, c) => n + (c === '(' ? 1 : c === ')' ? -1 : 0), 0);
  return open(said) === 1 && open(rest) === -1 && /^\p{Ll}/u.test(rest);
}
function joinStep(before, body) {
  const first = leftmost(body);
  if (isText(first)) first.space = true;
  before.kids.at(-1).kids.push(...body.kids[0].kids);
}

/** Puts LI elements into each other by their indentation, seen from their numbers, which all end at one place. */
function nest(items) {
  const top = [];
  /** The lists that are open, the outermost first: { at, kids, head }, `head` where the step was typed that it belongs to. */
  let open = [];
  let edge = null;
  let stream = null;
  /** What the step before says. */
  let before = null;
  for (const item of items) {
    const label = item.kids.find((x) => x.role === 'Lbl');
    const body = item.kids.find((x) => x.role === 'LBody');
    const first = body && leftmost(body);
    const said = label ? textOf(label) : '';
    // "Require:" stands before the steps
    if (!first || first.x === undefined || (said && !NUMBER.test(said))) { top.push(item); open = []; continue; }
    if (said) { edge = textPieces(label).at(-1).x2; stream = first.stream; }
    // "take corn (from the top" and, indented by hand, "or the ground of it)": one step, whose bracket is still open
    else if (!label && goesOnIn(before, body)) { joinStep(before, body); continue; }
    // a step without a number is measured from the ones around it, on another page or in another column by itself
    else if (first.stream !== stream) { edge = edge === null ? 0 : edge; stream = first.stream; }
    // a line with nothing but a comment, which stands at the right margin
    const isRemark = /^\s*(▷|▹|⊳|►|\/\/)/.test(textOf(body)) && open.length > 0;
    // \If{…}{…} is read as a whole: what was typed at another place stands behind it
    if (isRemark && first.file) while (open.length > 1 && open.at(-1).head && typedAt(first) !== open.at(-1).head) open.pop();
    before = body;
    const seen = first.x - (edge ?? 0);
    const at = isRemark && seen > open.at(-1).at + FAR * first.size ? open.at(-1).at : seen;
    const step = DEEPER * first.size;
    if (!open.length) open.push({ at, kids: top });
    while (open.length > 1 && at < open.at(-1).at - step) open.pop();
    const list = open.at(-1);
    if (at < list.at - step) list.at = at;
    const last = list.kids.at(-1);
    if (at > list.at + step && last) {
      const kids = [item];
      last.kids.find((x) => x.role === 'LBody').kids.push(block('L', kids, { numbered: true }));
      const head = typedAt(leftmost(last.kids.find((x) => x.role === 'LBody')));
      open.push({ at, kids, head: head === typedAt(first) ? head : null });
    } else list.kids.push(item);
  }
  return top;
}

/** Takes the number of a step, or its "Input:", off its paragraph; null when it has none. */
function takeName(paragraph) {
  const [first] = paragraph.kids;
  if (!first?.pieces) return null;
  const text = first.pieces.filter(isText);
  const blank = text.findIndex((p, i) => i && p.space);
  const end = blank < 0 ? text.length : blank;
  let n = 0;
  if (NUMBER.test(wordsOf(text.slice(0, end))) && (!text[end] || text[end].size > 1.1 * text[0].size || text[end].x - text[end - 1].x2 > 0.4 * text[end].size)) n = end;
  else {
    const colon = text.findIndex((p) => p.text === ':');
    // the words algorithm2e sets in front of what goes in and comes out are in another font
    if (colon > 0 && colon < 40 && text.slice(0, colon).every((p) => p.font === text[0].font) && (!text[colon + 1] || (text[colon + 1].font !== text[0].font && text[colon + 1].space))) n = colon + 1;
  }
  if (!n) return null;
  const cut = first.pieces.indexOf(text[n - 1]) + 1;
  const label = element('Lbl', [leaf(first.pieces.slice(0, cut))]);
  if (cut < first.pieces.length) paragraph.kids[0] = leaf(first.pieces.slice(cut)); else paragraph.kids.shift();
  return label;
}

/** What algorithm2e typesets, a paragraph a step, as lists. */
function stepsOf(kids) {
  const out = [];
  let items = [];
  const flush = () => { if (items.length > 1 || items[0]?.kids[0].role === 'Lbl') out.push(block('L', nest(items), { numbered: true })); else for (const x of items) append(out, x.kids[0].kids); items = []; };
  for (const x of kids) {
    const isStep = x.role === 'P' && !/^algorithm[e]?\s?[\d.]*\s?:/i.test(textOf(x));
    if (x.role === 'Formula' && x.display && items.length) { items.at(-1).kids.at(-1).kids.push(x); continue; }
    if (!isStep) { flush(); out.push(x); continue; }
    const last = items.at(-1);
    const [a, b] = [last && last.kids[0].role === 'Lbl' && !last.kids[1].kids.length ? textPieces(last.kids[0]).at(-1) : null, firstText(x)];
    // the name of what goes in may stand in a column of its own
    if (a && b && a.stream === b.stream && Math.abs(a.y - b.y) < 0.3 * b.size) { last.kids[1].kids.push(x); continue; }
    const label = takeName(x);
    items.push(block('LI', [...(label ? [label] : []), block('LBody', x.kids.length ? [x] : [])]));
  }
  flush();
  return out;
}

/** Says of what \\COMMENT of the package algorithmic sets in braces that it is a comment: "k plus 1 {one more}" is no sum of more. `lines`: those of a file of the source. */
function tellBraces(items, lines) {
  for (const item of items) for (const x of item.kids.find((k) => k.role === 'LBody')?.kids || []) {
    if (x.role !== 'P') continue;
    const at = x.kids.findLastIndex((k) => k.pieces?.some((p) => p.text === '{'));
    if (at < 0) continue;
    const { pieces } = x.kids[at];
    const from = pieces.findIndex((p) => p.text === '{');
    const p = pieces[from];
    if (textPieces(x).at(-1).text !== '}' || !/\\COMMENT(?![A-Za-z])/.test(lines(p.file)?.[p.line] || '')) continue;
    x.kids.splice(at, 1, ...(from ? [leaf(pieces.slice(0, from))] : []), element('Span', [leaf([p])], { alt: 'comment:', language: 'en-US', isShown: true }), ...(from + 1 < pieces.length ? [leaf(pieces.slice(from + 1))] : []));
  }
  return items;
}

module.exports = { nest, stepsOf, tellBraces };
