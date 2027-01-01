/** Listings: how far each line of code is indented, which a reader gets as blanks. */

const { each, element, isText, leaf, textPieces } = require('./elements.js');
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
    listings.get(x.listing).push({ text, x });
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
    for (const l of lines) l.x.begins = { p: l.text[0], blanks: l.text[0].indent || 0, words: l.text.map((p) => (p.space ? ' ' : '') + p.text).join('').trim() };
  }
}

/** Signs that a drawing made of letters begins its lines with: a tree of files, a frame. */
/** But for the case of a function, | S n => n, and the comment of SQL, Lean and Haskell, -- each one. */
const DRAWS = /^(?!\|\s(?=[^|]*$)[^|]*(?:=>|->|=)|--\s+\p{L})(?:[|`\\^~─-╿]|\/(?![/*\p{L}])|[-+=_*.]{2}|[-+=_*]$|<-|>-)/u;
/** More levels than this are no program: words placed by blanks. */
const MOST_LEVELS = 9;
/** The same for what is a program beyond doubt, as the steps of a proof for a machine. */
const MOST_OF_PROGRAM = 16;

/** A line that no text of words has, also one of a language that is all words: a step of a proof, a part of a query. */
const OF_PROGRAM = /:=|=>|->|::|==|\w\(|[;{}]\s*$|^(?:SELECT|FROM|WHERE|(?:(?:LEFT|RIGHT|INNER|OUTER|CROSS|FULL)\s+)*JOIN|ON|AND|OR|GROUP\s+BY|ORDER\s+BY|HAVING|INSERT|UPDATE|CREATE|WITH|UNION|LIMIT)\b|^(?:[-+*{]\s*|·\s*)?(?:Proof|Qed|Defined|Admitted|Theorem|Lemma|Definition|Fixpoint|Inductive|theorem|lemma|intros?|apply|rewrite|rw|simp|exact|destruct|induction|unfold|reflexivity|assumption|constructor|cases|rcases|obtain|refine|have|calc|linarith|omega|auto|eauto|assert|inversion|specialize)\b(?!,)/;
const isProgram = (lines) => lines.filter(({ words }) => OF_PROGRAM.test(words)).length > 0.4 * lines.length;

/** What a sentence has not: a comment, brackets of a program, or the word it begins a block with. */
const OF_CODE = /#|\/\/|=|[;{}[\]<>]\s*$|\w\(|^(?:for|foreach|while|if|elif|else|elseif|elsif|unless|until|def|class|func|function|fn|proc|try|catch|except|with|switch|case|repeat|begin|return|let|var|do)\b/;
/** Whether a line is of words, as those of a letter typed in verbatim are. */
const isOfWords = (words) => { const all = words.split(/\s+/); return all.length > 4 && all.filter((w) => /^["'“(*-]*(?:\p{L}[\p{L}'’/-]*)?["'”).,:;!?*]*$/u.test(w)).length > 0.75 * all.length; };
/** The blanks before each line of a listing. In a text of words the line that a sentence goes on in has those of the line before, however far in it stands: "the indent 2, root cause" would tear it. */
function blanksIn(lines, isOfProgram) {
  const told = [];
  lines.forEach(({ blanks, words }, i) => {
    const before = lines[i - 1];
    const goesOn = !isOfProgram && i > 0 && isOfWords(before.words) && !OF_CODE.test(before.words) && !/[.:;!?]["'”)]*$/.test(before.words) && /^["'“(]*\p{L}/u.test(words) && blanks >= before.blanks;
    told.push(goesOn ? told[i - 1] : blanks);
  });
  return told;
}

/** The level of each line of a listing, 0 for the outermost; null where the blanks before the lines are no levels. */
function levelsOf(lines) {
  const open = [0];
  const isOfProgram = isProgram(lines);
  const levels = blanksIn(lines, isOfProgram).map((blanks) => {
    while (open.length > 1 && open.at(-1) > blanks) open.pop();
    if (blanks > open.at(-1)) open.push(blanks);
    return open.length - 1;
  });
  const drawn = lines.filter(({ words }) => DRAWS.test(words)).length;
  // lines that go back to no level that was open stand where they look well
  const lost = lines.filter(({ blanks }, i) => i && blanks < lines[i - 1].blanks && blanks > 0 && !lines.slice(0, i).some((l) => l.blanks === blanks)).length;
  return drawn > 0.3 * lines.length || lost > 0.1 * lines.length || Math.max(...levels) > (isOfProgram ? MOST_OF_PROGRAM : MOST_LEVELS) ? null : levels;
}

/**
 * Tells the level of a line of code where it is another than that of the line
 * before, "indent 2": the blanks at its begin are not heard. A number each time,
 * and not "deeper" and "back": who misses one has the level again with the next.
 */
function tellIndents(doc) {
  const listings = new Map();
  each(doc, (x) => { if (x.listing && x.begins && x.kids?.length) listings.set(x.listing, [...(listings.get(x.listing) || []), x]); });
  for (const list of listings.values()) {
    const levels = list.some((x) => x.begins.blanks) && levelsOf(list.map((x) => x.begins));
    if (!levels) continue;
    list.forEach((x, i) => {
      if (levels[i] === (levels[i - 1] || 0)) return;
      const { p } = x.begins;
      let owner = null;
      const look = (y) => { for (const k of y.kids || []) if (k.pieces ? k.pieces.includes(p) : (look(k), false)) owner = [y, k]; };
      look(x);
      if (!owner || owner[0].role !== 'Code') return;
      const [code, own] = owner;
      const from = own.pieces.indexOf(p);
      let to = from + 1;
      while (to < own.pieces.length && !(isText(own.pieces[to]) && (own.pieces[to].space || own.pieces[to].newline || own.pieces[to].link))) to++;
      const word = own.pieces.slice(from, to).filter(isText).map((q) => q.reads?.text ?? q.as ?? q.text).join('');
      const span = element('Span', [leaf(own.pieces.slice(from, to))], { alt: `indent ${levels[i]}, ${word}`, indents: { level: levels[i], word } });
      code.kids.splice(code.kids.indexOf(own), 1, ...(from ? [leaf(own.pieces.slice(0, from))] : []), span, ...(to < own.pieces.length ? [leaf(own.pieces.slice(to))] : []));
    });
  }
}

module.exports = { indentCode, readKeys, tellIndents };
