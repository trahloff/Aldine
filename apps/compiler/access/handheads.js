/**
 * Headings an author sets by hand: a line in bold or large letters that has a
 * paragraph to itself, or its first line, with the text of a passage below
 * it. Without them a listener who goes from heading to heading passes it by.
 * A sentence in bold is none, nor is a label, a name or the head of a box.
 */
const { block, isText, leaf, textOf, textPieces, wordsOf } = require('./elements.js');

/** What may be open around such a line: anything else gives its words another meaning. */
const PLAIN = /^(?:document|center|flushleft|flushright|raggedright|spacing|singlespace|onehalfspace|doublespace|appendices|appendix|subappendices|multicols\*?|sloppypar|CJK\*?|landscape|supplement|main|refsection|adjustwidth\*?|small|normalsize|large|otherlanguage\*?|german|ngerman|english|french|spanish|portuguese|italian)$/i;
/** A line that says itself that it begins a part. */
const BEGINS = /^(?:(?:part|step|phase|stage|appendix|supplement(?:ary|al)?|chapter|section|case|study|experiment|scenario|level|tier|teil|anhang|partie|annexe|parte|apêndice|anexo|apéndice)\b|\d{1,2}(?:\.\d{1,2})*[.)]?\s|[A-Z]\.(?:\d+\.)*\d*\s|[IVX]{1,4}\.\s|\([a-z\d]{1,3}\)\s)/i;
/** Bold lines that name no passage: what a theorem, a form or a letter begins with. */
const LABEL = /^(?:theorem|lemma|proof|proposition|corollary|definition|remarks?|note|notation|example|claim|assumption|conjecture|input|output|require|ensure|keywords?|key words|figure|fig|table|algorithm|abstract|q\d*|a\d*|question|answer|yes|no|doi|email|e-mail|received|accepted)\b[\s\d.:]*$|^(?:figure|fig\.|table|algorithm|listing|theorem|lemma|definition|proposition|corollary|assumption|example)\s*[\dA-Z]/i;
const LONGEST = 100;

/** A title set in two lines, each a paragraph for TeX, is one: the second begins right below the first, in its letters, and is none by itself. */
function joinTitleLines(doc, first, { shown, headOf }) {
  for (let i = first + 2; i + 1 < doc.length; i++) {
    const [x, y] = [doc[i], doc[i + 1]];
    if (x.role !== 'P' || y.role !== 'P' || !y.kids[0]?.pieces || !headOf(x, true)) continue;
    const [a, b] = [shown(x), shown(y)];
    if (headOf(x, true) !== a.length || !b.length || headOf(y)) continue;
    const [last, next] = [a.at(-1), b[0]];
    // with \\\\ between them, however far the lines stand apart
    const isTogether = last.file === next.file && next.line - last.line >= 0 && next.line - last.line < 2;
    const isBelow = last.stream === next.stream && last.py > next.py && last.py - next.py < (isTogether ? 3 : 1.6) * last.size;
    if (!isBelow || b.length > LONGEST || !b.every((p) => p.font === last.font && p.size === last.size) || !/^[\p{Ll}(]/u.test(next.text)) continue;
    next.space = true;
    x.kids.push(...y.kids);
    doc.splice(i + 1, 1);
  }
}

/** Finds them; `fonts`: the names of the fonts, `at`: what was open when, `level`: that of the document's sections. */
function nameHandmade(doc, { inContents, fonts, at, isBoldPiece, source, level }) {
  const isShown = (p) => p.text && p.py !== undefined && p.size;
  const shown = (x) => textPieces(x).filter(isShown);
  const firstShown = (x) => {
    if (x.pieces) return x.pieces.find((p) => isText(p) && isShown(p));
    for (const k of x.kids) { const p = firstShown(k); if (p) return p; }
    return undefined;
  };
  // asked of every letter of the paper: the answer is the font's
  const bold = new Map();
  const isBold = (p) => {
    let own = bold.get(p.pdfFont);
    if (!own) bold.set(p.pdfFont, own = new Map());
    if (!own.has(p.font)) own.set(p.font, isBoldPiece(p, fonts));
    return own.get(p.font);
  };
  const paragraphs = doc.filter((x) => x.role === 'P').map(shown);
  const count = new Map();
  for (const own of paragraphs) for (const p of own) if (!isBold(p)) count.set(Math.round(p.size * 10), (count.get(Math.round(p.size * 10)) || 0) + 1);
  const body = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] / 10;
  if (!body) return;
  const isPlainPlace = (p) => { for (let n = at[p.moment]; n; n = n.up) if (n.kind === 'V' ? !PLAIN.test(n.text) : !'PD'.includes(n.kind) && n.up) return false; return true; };
  const isTyped = (x) => x.role === 'H' && x.heading;
  const first = doc.findIndex(isTyped);
  if (first < 0) return;
  // whoever signs a declaration stands on the title page as well
  const names = new Set(doc.slice(0, first).filter((x) => x.role === 'P').map((x) => textOf(x).trim()));
  const isHead = (p) => (isBold(p) || p.size > 1.3 * body) && p.size > 0.95 * body;
  const isOther = (p) => !isHead(p) && /[\p{L}\p{N}]/u.test(p.text);
  /** How many letters from the start make a heading: all of them, those of the first line, or 0. */
  const headOf = (x, isLoose = false) => { // isLoose: whatever sign it ends with, as the first line of a longer title may
    // most paragraphs begin with a letter like all others
    const begin = firstShown(x);
    if (!begin || isOther(begin)) return 0;
    if (x.isTitle || inContents(x) || names.has(textOf(x).trim()) || x.float || x.notice || x.isAfloat || x.kids.some((k) => !k.pieces && !['Formula', 'Link', 'Span', 'Reference', 'Note'].includes(k.role))) return 0;
    const own = shown(x);
    if (!isPlainPlace(own[0]) || own.some((p) => p.cell)) return 0;
    const end = own.findIndex(isOther);
    const n = end < 0 ? own.length : end;
    if (!n || !own[0].text.trim()) return 0;
    const lines = new Set(own.slice(0, n).map((p) => Math.round(p.py)));
    if (lines.size > 2) return 0;
    if (end >= 0) {
      // the author ends the line behind it
      const [last, next] = [own[n - 1], own[n]];
      if (lines.size > 1 || !next.newline || !x.kids[0].pieces?.includes(next) || !/\\\\|\\newline|\\par\b|\\smallskip|\\medskip|\\vspace|^\s*(?:\}\s*)?$/.test(source.lines(last.file)?.[last.line]?.slice(last.place % 1048576) || '')) return 0;
      if (own.length - n < 60) return 0;
    }
    const text = wordsOf(own.slice(0, n)).trim();
    if (text.length < 3 || text.length > LONGEST || !/^[\p{Lu}\p{N}(“"]/u.test(text) || (!isLoose && /[-–—.,;:]$/.test(text.replace(/^\S{1,8}\.$/, ''))) || !/\p{L}{3}/u.test(text) || LABEL.test(text)) return 0;
    return n;
  };
  const isPassage = (x) => x?.role === 'P' && shown(x).filter((p) => !isBold(p)).length > 60;
  const isCode = (x) => x?.role === 'Code' || (x?.role === 'P' && x.kids.length === 1 && x.kids[0].role === 'Code');
  const found = [];
  joinTitleLines(doc, first, { shown, headOf });
  doc.forEach((x, i) => {
    if (i <= first || x.role !== 'P') return;
    const n = headOf(x);
    if (!n) return;
    const own = shown(x);
    // right behind the first one may stand who wrote it, and a word as short as "End" may be anything
    found.push({ x, n, own, isWeak: i === first + 1 || wordsOf(own.slice(0, n)).trim().length < 5 });
  });
  const isInMiddle = (p) => { for (let n = at[p.moment]; n; n = n.up) if (n.kind === 'V' && /^center$/.test(n.text)) return true; return false; };
  const look = ({ own }) => `${fonts[own[0].font].replace(/[+-]\d+$/, '')} ${Math.round(own[0].size * 10)} ${isInMiddle(own[0])}`;
  // beside two of the same look, one of them a sure one, they are what those are
  for (const all of Map.groupBy(found, look).values()) if (all.length < 3 || all.every((one) => one.isWeak)) for (const one of all) if (one.isWeak) found.splice(found.indexOf(one), 1);
  const heads = new Set(found.map(({ x }) => x));
  const looks = Map.groupBy(found, look);
  /** The size of the letters of each level that TeX knows. */
  const sizes = new Map();
  for (const x of doc) if (isTyped(x) && x.heading.level && shown(x).length) sizes.set(x.heading.level, Math.max(sizes.get(x.heading.level) || 0, shown(x)[0].size));
  /** Whether a line in the middle, larger or bolder than the text, begins a part of its own: "Supplementary material" before section S1, or on a new page. */
  const beginsPart = ({ own }, next) => {
    if (!isInMiddle(own[0]) || !own.every((p) => isHead(p)) || !(own.every(isBold) || own[0].size > 1.1 * body)) return false;
    const typed = source.lines(own[0].file)?.slice(Math.max(0, own[0].line - 5), own[0].line + 1).join('\n') || '';
    return (isTyped(next) && /^(?:[A-Z]?\d|[A-Z][.\d]?\s|[IVX]+[.\s])/.test(textOf(next).trim())) || /\\(?:clear(?:double)?page|newpage|pagebreak)(?![A-Za-z])/.test(typed);
  };
  for (const one of found) {
    const { x, n, own } = one;
    const i = doc.indexOf(x);
    const next = doc[i + 1];
    const isWhole = n === own.length;
    // behind it stands the text it is the head of, or a head of a part of that
    if (isWhole && !(isPassage(next) || (heads.has(next) && isPassage(doc[i + 2])) || (next?.role === 'L' && textOf(next).length > 60) || isCode(next) || (next?.role === 'H' && own[0].size > 1.3 * body) || beginsPart(one, next))) continue;
    const before = doc[i - 1];
    // nor does a sentence stop before it
    if (before?.role === 'P' && !beginsPart(one, next) && !isCode(before) && !heads.has(before) && !/[.!?:)”"\]]\s*$/.test(textOf(before)) && !before.isNumber) continue;
    if (own[0].size < 1.15 * body && looks.get(look(one)).length < 2 && !BEGINS.test(wordsOf(own.slice(0, n)).trim())) continue;
    // a supplement and its numbered sections stand side by side
    if (isWhole && next?.role === 'H' && beginsPart(one, next)) { one.depth = next.heading.level; continue; }
    const above = doc.slice(0, i).findLast(isTyped);
    const same = [...sizes].filter(([, size]) => size < own[0].size + 0.3).map(([l]) => l);
    const depth = own[0].size > 1.15 * body && same.length ? Math.min(...same) : Math.min(6, (above?.heading.level || level) + 1);
    one.depth = depth;
  }
  // a listener takes a line of the same look for a part of the one that is a heading: all of them are, or none is
  for (const all of looks.values()) {
    const named = all.filter((one) => one.depth);
    if (!named.length || named.length === all.length || named[0].own[0].size > 1.3 * body) continue;
    const isMost = 2 * named.length >= all.length;
    for (const one of all) one.depth = isMost ? one.depth || (named.findLast((y) => doc.indexOf(y.x) < doc.indexOf(one.x)) || named[0]).depth : 0;
  }
  for (const { x, n, own, depth } of found) {
    if (!depth) continue;
    if (n === own.length) { x.role = 'H'; x.heading = { level: depth, isHandmade: true }; continue; }
    const { pieces } = x.kids[0];
    const k = pieces.indexOf(own[n]);
    doc.splice(doc.indexOf(x), 0, block('H', [leaf(pieces.slice(0, k))], { heading: { level: depth, isHandmade: true } }));
    x.kids[0] = leaf(pieces.slice(k));
  }
}

/**
 * "3.1. Cats and dogs." in bold before the words of its paragraph, in a section
 * with a number and with 3.2 behind it: sections the author counts by hand. One alone may be
 * anything, and so may a number that goes on with no other.
 */
function nameCounted(doc, { fonts, isBoldPiece }) {
  let section = null;
  const runs = [];
  doc.forEach((x) => {
    if (x.role === 'H' && !x.isTitle && x.heading) { const n = /^\s*(\d{1,2})[.\s]/.exec(textOf(x)); section = n ? { number: n[1], level: x.heading.level } : x.heading.level > (section?.level ?? 99) ? section : null; if (section && n) runs.push([]); return; }
    if (x.role !== 'P' || !section || !x.kids[0]?.pieces) return;
    const own = x.kids[0].pieces.filter((p) => isText(p) && p.text.trim());
    if (!/^\d/.test(own[0]?.text || '') || !isBoldPiece(own[0], fonts)) return;
    const end = own.findIndex((p) => !isBoldPiece(p, fonts) && /[\p{L}\p{N}]/u.test(p.text));
    if (end < 0) return;
    const m = /^(\d{1,2})\.(\d{1,2})\.?\s+(?!(?:theorem|lemma|proof|proposition|corollary|definition|remark|example|claim|assumption|conjecture|notation|problem|exercise|question|satz|bemerkung|beispiel|théorème|lemme|corollaire|définition|remarque|exemple|teorema|lema|corolario|definición)s?\b)(?=[\p{Lu}(])(?:[^()]|\([^()]*\)){3,90}[.:?!]$/iu.exec(wordsOf(own.slice(0, end)).trim());
    // some count on from a section that has another number by now
    const run = runs.at(-1);
    if (m && m[1] === (run[0]?.number ?? m[1]) && +m[2] === run.length + 1) run.push({ x, next: own[end], level: section.level + 1, number: m[1] });
  });
  for (const run of runs) if (run.length > 1) for (const { x, next, level } of run) {
    const { pieces } = x.kids[0];
    const k = pieces.indexOf(next);
    doc.splice(doc.indexOf(x), 0, block('H', [leaf(pieces.slice(0, k))], { heading: { level, isHandmade: true } }));
    x.kids[0] = leaf(pieces.slice(k));
  }
}

/** Appendix A, B and C set by hand in letters of two sizes: the same series has the same level. */
function levelAppendices(doc) {
  const own = doc.filter((x) => x.role === 'H' && x.heading && !x.heading.args && !x.isTitle && /^\s*(?:appendix|anhang|annexe|apéndice|apêndice|appendice)\s+[A-Z\d]\b(?!\.\d)/i.test(textOf(x)));
  const level = Math.min(...own.map((x) => x.heading.level));
  for (const x of own) x.heading.level = level;
}

module.exports = { nameHandmade, nameCounted, levelAppendices };
