/** Heads, feet and line numbers of pages: what is running though a class made it in a box, and what is not though the output routine made it. */
const { inOutput } = require('./record.js');
const { letters } = require('./source.js');
const { isText, wordsOf } = require('./elements.js');
const { FLOAT } = require('./build.js');
const { append } = require('./lists.js');

/** What may stand on another page than the text around its call: a float, a note. */
const mayMove = (node) => {
  for (let n = node; n; n = n.up) if (n.kind === 'I' || (n.kind === 'V' && FLOAT.test(n.text))) return true;
  return false;
};

const DIGIT = /^\d$/;

/** So many numbers below each other on a page are those of its lines. */
const NUMBERED = 3;

/**
 * The digits of the numbers lineno sets behind each paragraph of a box, as
 * \internallinenumbers of a class does: in the font of those the output
 * routine makes, which has no letter anywhere, and one more or less than another.
 */
function numbersInBoxes(streams, at) {
  const shown = streams.filter((s) => s.page);
  const fonts = new Map();
  for (const s of shown) {
    let last = null;
    for (const p of s.pieces) {
      if (!isText(p) || !DIGIT.test(p.text) || p.px === undefined) continue;
      if (last?.font === p.font && last.size === p.size && last.py === p.py && Math.abs(last.px2 - p.px) < 0.1 * p.size) last.digits.push(p);
      else {
        last = { font: p.font, size: p.size, digits: [p], page: s.page, py: p.py, isOfPage: inOutput(at[p.moment]) };
        const key = `${p.font} ${p.size}`;
        if (!fonts.has(key)) fonts.set(key, []);
        fonts.get(key).push(last);
      }
      last.px2 = p.px2;
    }
  }
  const out = [];
  const valueOf = (x) => Number(x.digits.map((p) => p.text).join(''));
  const goesOn = (a, b) => a.page === b?.page && b.py !== a.py && Math.abs(b.px2 - a.px2) < 1 && valueOf(b) === valueOf(a) + 1;
  for (const numbers of fonts.values()) {
    const ofPage = numbers.filter((x) => x.isOfPage);
    let n = 1;
    if (ofPage.length === numbers.length || !ofPage.some((x, i) => { n = goesOn(x, ofPage[i + 1]) ? n + 1 : 1; return n === NUMBERED; })) continue;
    const [{ font, size }] = numbers;
    if (shown.some((s) => s.pieces.some((p) => isText(p) && p.font === font && p.size === size && p.text?.trim() && !DIGIT.test(p.text)))) continue;
    const values = new Set(numbers.map(valueOf));
    for (const x of numbers) if (!x.isOfPage && (values.has(valueOf(x) - 1) || values.has(valueOf(x) + 1))) append(out, x.digits);
  }
  return out;
}

/**
 * Marks as `running` such line numbers, and the single lines above or below everything else on a
 * page that were made before half of the page before it: a page's own first
 * line is younger. So are those in a box that other pages show again, which
 * the title page may have made at its foot.
 */
function findRunningHeads(streams, at) {
  // the package lineno sets the numbers of these lines behind their paragraph, the others in the output routine
  const isLineNumber = (p) => isText(p) && DIGIT.test(p.text) && /^internallinenumbers/.test((at[p.moment]?.kind === 'V' && at[p.moment].text) || '');
  for (const s of streams) for (const p of s.pieces) if (isLineNumber(p)) p.running = true;
  for (const p of numbersInBoxes(streams, at)) p.running = true;
  const pages = streams.filter((s) => s.page && s.pieces.length)
    .map((s) => s.pieces.filter((p) => isText(p) && p.y !== undefined && !inOutput(at[p.moment])));
  const middle = pages.map((text) => {
    // a float may stand on a page before the text it was made after, a note on the one after
    const moments = text.filter((p) => !mayMove(at[p.moment])).map((p) => p.moment).sort((a, b) => a - b);
    return moments[moments.length >> 1] || 0;
  });
  const copies = new Map();
  for (const s of streams) for (const p of s.page ? s.pieces : []) if (p.kind === 'G' && p.repeated) copies.set(p.moment, (copies.get(p.moment) || new Set()).add(s.page));
  pages.forEach((text, i) => {
    if (!i) return;
    const old = new Set(text.filter((p) => (p.moment < middle[i - 1] || copies.get(p.moment)?.size > 1) && !mayMove(at[p.moment])));
    const rest = text.filter((p) => !old.has(p));
    if (!old.size || !rest.length) return;
    let top = -Infinity;
    let bottom = Infinity;
    for (const p of rest) { top = Math.max(top, p.py); bottom = Math.min(bottom, p.py); }
    const above = [...old].filter((p) => p.py > top + p.size);
    const below = [...old].filter((p) => p.py < bottom - p.size);
    for (const line of [above, below]) {
      if (line.length && line.length < 150 && line.every((p) => Math.abs(p.py - line[0].py) < Math.max(3, 0.6 * line[0].size))) for (const p of line) p.running = true;
    }
  });
}

/**
 * Takes the number of the page off a line it stands close to, as at the foot
 * of a first page behind the authors' addresses. The pages where a number
 * stands alone tell which one a page has.
 */
function dropPageNumbers(lines) {
  const alone = new Set(lines.filter(({ pieces }) => /^\d{1,4}$/.test(wordsOf(pieces).trim())).map(({ page, pieces }) => Number(wordsOf(pieces)) - page));
  for (const x of lines) {
    let from = x.pieces.length;
    while (from > 0 && /^\d$/.test(x.pieces[from - 1].text)) from--;
    const [before, first] = [x.pieces[from - 1], x.pieces[from]];
    const gap = before && first ? (first.px - before.px2) / first.size : 0;
    if ((gap > 0.6 || (gap > 0.15 && before.font !== first.font)) && alone.has(Number(wordsOf(x.pieces.slice(from))) - x.page)) x.pieces.splice(from);
  }
}

/** May 2030; 4 May 2030; May 4th, 2030. */
const A_DATE = /^(\d{1,2}(st|nd|rd|th|\.)? )?\p{L}{3,}\.?( \d{1,2}(st|nd|rd|th)?)?,? (19|20)\d\d$/u;

/** The number of a report: ABC-TH-26-012, XY/26/41. Its letters may be those of the authors' institute. */
const A_REPORT = /^\p{Lu}[\p{Lu}\d]+(?:[-–/:. ]{1,2}[\p{Lu}\d]+)*[-–/]\d{2,}(?:[-–/][\p{Lu}\d]+)*$/u;

/** The lines the output routine makes on each page, those of one paragraph as one: [{ page, pieces, beside }], `page` counted from 0. */
function linesOfOutput({ streams, pages }, at) {
  const lines = [];
  for (const s of streams) {
    const last = new Map();
    for (const p of s.page ? s.pieces : []) {
      if (!isText(p) || p.y === undefined || !inOutput(at[p.moment])) continue;
      const y = [...last.keys()].find((v) => Math.abs(v - p.py) < 0.6 * p.size) ?? p.py;
      // what stands left and right in a head are two things
      const before = last.get(y)?.pieces.at(-1);
      const gap = before ? Math.abs(p.px - before.px2) / Math.min(p.size, before.size) : Infinity;
      if (gap > 3 || (gap > 1 && Math.max(p.size, before.size) > 1.15 * Math.min(p.size, before.size))) { last.set(y, { page: pages.indexOf(s.page), pieces: [], beside: last.get(y) }); lines.push(last.get(y)); }
      last.get(y).pieces.push(p);
    }
  }
  dropPageNumbers(lines);
  // the lines of one paragraph are one notice; the head and the foot of a page may come from one as well
  const paragraphOf = ({ pieces: [p] }) => { let n = at[p.moment]; while (n && n.kind !== 'P') n = n.up; return n || null; };
  // LuaTeX tells of no paragraph in the output routine: lines of one place, one right below the other
  const isBelow = ({ pieces: [a] }, { pieces: [b] }, step) => a.moment === b.moment && step < 1.7 && Math.abs(a.size - b.size) < 0.1 && Math.abs(a.px - b.px) < 1;
  for (let i = lines.length - 1; i > 0; i--) {
    const [a, b] = [lines[i - 1], lines[i]];
    const step = Math.abs(a.pieces[0].py - b.pieces[0].py) / b.pieces[0].size;
    if (a.page !== b.page || step < 0.6 || step > 3 || paragraphOf(a) !== paragraphOf(b) || !(paragraphOf(b) || isBelow(a, b, step))) continue;
    append(a.pieces, b.pieces);
    lines.splice(i, 1);
  }
  return lines;
}

/**
 * The lines of heads and feet that only one page has: a notice, a remark on
 * the first page. Nothing repeats them, so a reader has to be told.
 * `headings`: the words of the headings, `front` of what stands before the
 * first section: a head that names a heading or the authors is no news. `told`:
 * letters that are told already. A
 * short line counts where it is the date or a report's number on the first page.
 * Returns [{ page, pieces }], `page` counted from 0.
 */
function findNotices({ streams, pages }, at, headings, front, told = new Set()) {
  const plain = (s) => letters(s.trim().replace(/^[\dA-Z]{1,3}(\.[\dA-Z]{1,3})*\.?\s/, '')).replace(/\p{N}/gu, '');
  const known = headings.map(plain).filter((h) => h.length > 3);
  const wordsIn = (s) => s.split(/[^\p{L}\p{M}]+/u).map(plain).filter((w) => w.length > 2 && w !== 'and');
  const names = wordsIn(front);
  // left and right pages have heads of their own: in so short a paper none of them comes again
  const isShortPaper = pages.length < 4;
  // the mark of an affiliation may stand right behind a name
  const isName = (w) => names.some((n) => n === w || (n.startsWith(w) && n.length < w.length + 3));
  const lines = linesOfOutput({ streams, pages }, at).filter((x) => !x.pieces.some((p) => told.has(p)));
  const same = new Map();
  for (const x of lines) {
    x.words = plain(wordsOf(x.pieces));
    same.set(x.words, (same.get(x.words) || 0) + 1);
  }
  const notices = new Set(lines.filter(({ page, words, pieces }) => (words.length > 5 || (page === 0 && A_DATE.test(wordsOf(pieces).trim())) || /©|\d{3}-\d-\d{3,}/.test(wordsOf(pieces))) && !(page > 0 && isShortPaper) && same.get(words) === 1 && !/^(pages?|seiten?|sheet)(of|von)?$/.test(words)
    && !known.some((h) => h.includes(words) || (words.includes(h) && h.length > 0.6 * words.length) || ((words.startsWith(h) || words.endsWith(h)) && h.length > 0.3 * words.length)) && !wordsIn(wordsOf(pieces)).every(isName) && !/^\W*[ivxlc\d]+\W*$/i.test(wordsOf(pieces))));
  const typed = lines.map((x) => wordsOf(x.pieces).trim());
  lines.forEach((x, i) => { if (x.page === 0 && A_REPORT.test(typed[i]) && typed.indexOf(typed[i]) === typed.lastIndexOf(typed[i])) notices.add(x); });
  // the short half of a line that is news is news too: the name of the meeting beside that of the proceedings
  const isShort = ({ words, pieces }) => words.length > 1 && words.length < 6 && same.get(words) === 1 && !/^(pages?|seiten?|sheet)(of|von)?$/.test(words) && !/^\W*[ivxlc\d]+\W*$/i.test(wordsOf(pieces));
  for (const x of lines) {
    // one that belongs to a paragraph above has no words of its own
    if (notices.has(x.beside) && isShort(x)) notices.add(x);
    else if (x.beside?.words && notices.has(x) && isShort(x.beside)) notices.add(x.beside);
  }
  // a short line above or below one of them, a report's number say, belongs to it
  const isNext = (a, b) => a.page === b.page && Math.abs(a.pieces[0].size - b.pieces[0].size) < 0.1 && Math.abs(a.pieces[0].py - b.pieces[0].py) < 1.7 * a.pieces[0].size && a.pieces[0].px < b.pieces.at(-1).px2 && b.pieces[0].px < a.pieces.at(-1).px2;
  const said = [...notices];
  for (const x of lines) if (x.words.length > 2 && same.get(x.words) === 1 && said.some((y) => isNext(x, y))) notices.add(x);
  // the lines of one notice
  return lines.filter((x) => notices.has(x)).reduce((out, x) => {
    const above = out.at(-1);
    const [a, b] = [above?.pieces.at(-1), x.pieces[0]];
    const goesOn = above?.page === x.page && Math.abs(a.size - b.size) < 0.1 && a.py > b.py && a.py - b.py < 1.7 * b.size && b.px < a.px2;
    if (goesOn) append(above.pieces, x.pieces); else out.push(x);
    return out;
  }, []);
}

const OF_PAGES = /^(?:pages?|pg|p|sheet|seiten?|blatt|página|pagina|of|von|de|sur|di)$/iu;
const A_COUNT = /^(?:\d+|x{0,3}(?:ix|iv|v?i{0,3}))$/i;
/** Page 2 of 7; Seite 2; 2/7; iv. */
const isPageNumber = (text) => text.split(/[^\p{L}\p{M}\p{N}]+/u).every((word) => OF_PAGES.test(word) || A_COUNT.test(word));

/**
 * The head of the first page: lines above all of its text. In an exam or an
 * exercise sheet without a \title it may be the only place that says what this
 * is and when it is due. `known`: words that are told elsewhere.
 */
function headOfFirstPage({ streams, pages }, at, known) {
  const first = streams.find((s) => s.page && s.pieces.some((p) => isText(p) && p.py !== undefined && !inOutput(at[p.moment])));
  if (!first) return [];
  const top = first.pieces.reduce((y, p) => (isText(p) && p.py !== undefined && !inOutput(at[p.moment]) ? Math.max(y, p.py) : y), -Infinity);
  const page = pages.indexOf(first.page);
  const said = known.map(letters).filter((h) => h.length > 3);
  return linesOfOutput({ streams: [first], pages }, at).filter((x) => {
    const words = letters(wordsOf(x.pieces));
    return x.page === page && x.pieces.every((p) => p.py > top) && /\p{L}{2}/u.test(words) && !isPageNumber(wordsOf(x.pieces)) && !said.some((h) => h.includes(words));
  });
}

/** Less than half of what an l takes: the two of "balls" are no copies of each other. */
const NARROW = 0.13;
/** Whether the letter is drawn in the colour of the paper. */
const isPaper = (p) => p.ink?.length === 3 && p.ink.every((v) => v > 0.995);
/**
 * Package contour draws a word many times in white and then once in black over
 * it, or the other way round, all from one box. The first copies were taken for
 * words: here the last one is it, and the others are its halo, which the audit
 * misses nowhere (`isUnseen`).
 */
function readInked(streams) {
  for (const { pieces } of streams) {
    const letters = pieces.filter((p) => p.kind === 'G' && p.text && p.x !== undefined && p.y !== undefined);
    if (!letters.some(isPaper)) continue;
    const copies = Map.groupBy(letters, (p) => `${p.moment} ${p.text}`);
    for (const p of letters) {
      const over = (copies.get(`${p.moment} ${p.text}`) || []).filter((q) => Math.abs(q.x - p.x) < NARROW * p.size && Math.abs(q.y - p.y) < 0.3 * p.size);
      const last = over.at(-1);
      if (over.length < 4 || last === p || !over.some(isPaper) || over.every(isPaper)) continue;
      if (!p.repeated && !p.running) { last.repeated = false; last.space ||= p.space; }
      p.running = p.isUnseen = true;
    }
  }
}

module.exports = { findRunningHeads, findNotices, headOfFirstPage, isPageNumber, readInked };
