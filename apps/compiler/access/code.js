/** Listings: how far each line of code is indented, which a reader gets as blanks. */

const { each, isText, textPieces } = require('./elements.js');
const { utf8 } = require('./record.js');
const { minOf } = require('./lists.js');

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

/** More blanks than this are no indentation. */
const DEEPEST = 60;
const TAB = 8;

/** The blanks a line of the source begins with. */
function blanksOf(line) {
  let n = 0;
  for (const c of /^[ \t]*/.exec(line)[0]) n = c === '\t' ? n - (n % TAB) + TAB : n + 1;
  return n;
}

/** The number at the begin of a line, as a count of its pieces; 0 without one. */
function numberAt(text) {
  let n = 0;
  while (n < text.length && /^\d+$/.test(text[n].text) && (!n || !text[n].space)) n++;
  return n && (n === text.length || text[n].space || text[n].font !== text[n - 1].font) ? n : 0;
}

/** Which lines begin with a number of the listing: they go up in equal steps. */
function takeNumbers(lines) {
  const numbered = lines.filter((l) => numberAt(l.text));
  const value = (l) => +l.text.slice(0, numberAt(l.text)).map((p) => p.text).join('');
  const steps = numbered.slice(1).map((l, i) => value(l) - value(numbered[i]));
  const isCount = numbered.length > 1 ? steps.every((s) => s > 0 && s === steps[0]) : lines.length === 1 || lines[0] === numbered[0];
  if (!numbered.length || !isCount) return;
  for (const l of numbered) {
    l.text = l.text.slice(numberAt(l.text));
    if (l.text.length) l.text[0].space = true;
  }
}

/** The width of a blank: what the source has for the same gap, or, where that is far off, the step from letter to letter. */
function widthOfBlank(lines) {
  const steps = lines.flatMap(({ text }) => text.slice(1).flatMap((p, i) => (!p.space && !p.newline && p.x > text[i].x ? [p.x - text[i].x] : [])));
  const step = steps.length ? median(steps) : 0.55 * lines[0].text[0].size;
  const told = lines.filter((l) => l.typed > 0 && l.gap > 0).map((l) => l.gap / l.typed);
  const blank = told.length ? median(told) : step;
  return blank > 0.5 * step && blank < 1.6 * step ? blank : step;
}

/** The lines of one listing on one page and in one column begin at one edge. */
function indent(lines, least) {
  const edge = minOf(lines.map((l) => l.text[0].x));
  const known = lines.map((l) => l.typed).filter((n) => n !== null);
  // a part that begins on the next page may have only lines that are indented
  const before = known.length ? minOf(known) - least : 0;
  for (const l of lines) { l.gap = l.text[0].x - edge; if (l.typed !== null) l.typed -= least + before; }
  const blank = widthOfBlank(lines);
  for (const l of lines) {
    const seen = Math.round(l.gap / blank);
    // a wide letter sticks out of its cell; tabs and what \lstset takes off the lines make more of a difference
    const n = (l.typed !== null && Math.abs(l.typed - seen) < 2 ? l.typed : seen) + before;
    if (n > 0 && n <= DEEPEST) l.text[0].indent = n;
  }
  for (const l of lines) keepGaps(l.text);
}

/** The other blanks of a gap in a line set in letters of one width, as |       |-- file: where a tree is drawn they tell what is in what. */
function keepGaps(text) {
  const widths = text.map((p) => p.x2 - p.x);
  const width = median(widths);
  if (text.length < 3 || !(width > 0) || !widths.every((w) => Math.abs(w - width) < 0.02 * width)) return;
  // from letter to letter: listings gives each a cell that is wider than it
  const steps = text.slice(1).flatMap((p, i) => (!p.space && p.x > text[i].x ? [p.x - text[i].x] : []));
  const step = steps.length ? median(steps) : width;
  text.slice(1).forEach((p, i) => {
    const blanks = Math.round((p.x - text[i].x) / step) - 1;
    if (p.space && !p.indent && Math.abs(p.y - text[i].y) < 0.1 * p.size && blanks > 1 && blanks <= DEEPEST) p.indent = blanks - 1;
  });
}

/** What fonts of TeX show for signs of a program that are only on the keyboard: x ^ y is no accent. */
const KEYS = { ˆ: '^', '˜': '~', '’': "'", '‘': '`', '”': '"', '−': '-', '∗': '*' };
/** Gives such signs in code the character that was typed. */
function readKeys(doc) {
  each(doc, (x) => {
    if (x.role !== 'Code') return;
    for (const p of textPieces(x)) if (KEYS[p.text] && !p.reads) Object.assign(p, { text: KEYS[p.text], reads: { text: KEYS[p.text] } });
  });
}

/** The blanks in a line of code are those of the source, where the line is all there: a font that is not for code hides some. */
function blanksAsTyped(text, typed) {
  const signs = [...typed.trim()];
  const wanted = signs.filter((c) => !/\s/.test(c)).join('');
  if (wanted !== text.map((p) => p.text).join('')) {
    // listings shows a blank in a string by a sign, for which some fonts have a stroke
    const isBlank = (p) => /^[\u2423\u0337]$/.test(p.text);
    const signsOfBlanks = text.filter(isBlank);
    text = text.filter((p) => !isBlank(p));
    if (!signsOfBlanks.length || wanted !== text.map((p) => p.text).join('')) return;
    for (const p of signsOfBlanks) Object.assign(p, { text: '', space: false, reads: { text: '' } });
  }
  let i = 0;
  let isBehind = false;
  for (const p of text) {
    while (/\s/.test(signs[i])) { isBehind = true; i++; }
    if (i) p.space = isBehind;
    isBehind = false;
    i += [...p.text].length;
  }
}
/** Gives the first letter of each line of code the blanks before it. */
function indentCode(doc, source) {
  const listings = new Map();
  each(doc, (x) => {
    if (x.role !== 'P' || !x.listing) return;
    const text = textPieces(x).filter((p) => p.text && p.x !== undefined && p.stream?.page);
    if (!text.length) return;
    if (!listings.has(x.listing)) listings.set(x.listing, []);
    listings.get(x.listing).push({ text });
  });
  for (const all of listings.values()) {
    takeNumbers(all);
    const lines = all.filter((l) => l.text.length);
    if (!lines.length) continue;
    for (const l of lines) {
      const [p] = l.text;
      const typed = source.lines(p.file)?.[p.line] || '';
      blanksAsTyped(l.text, utf8(typed));
      // the letters of verbatim have the place of its end
      const begin = l.text.slice(0, 4).map((x) => x.text).join('');
      l.typed = typed.replace(/\s/g, '').startsWith(begin) ? blanksOf(typed) : null;
    }
    const known = lines.map((l) => l.typed).filter((n) => n !== null);
    const least = known.length ? minOf(known) : 0;
    let part = [];
    lines.forEach((l, i) => {
      const before = i && lines[i - 1].text[0];
      if (i && (before.stream !== l.text[0].stream || l.text[0].y > before.y)) { indent(part, least); part = []; }
      part.push(l);
    });
    indent(part, least);
  }
}

module.exports = { indentCode, readKeys };
