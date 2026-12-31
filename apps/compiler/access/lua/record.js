/**
 * Writes the shared record (../README.md, "The record") from what marks.lua
 * noted and the finished PDF.
 */
const { Pdf, Stream, Str } = require('../pdf.js');
const { operators, TextState, PATH, PAINT, DRAW } = require('../content.js');
const { Fonts } = require('../fonts.js');
const { weave } = require('./events.js');
const { asDrawn, readTogether, ARABIC_SHAPE } = require('./order.js');
const { follow, match } = require('./align.js');
const { numbersOfRun, numbersOfPdf } = require('./line-numbers.js');
const { Refused } = require('./refused.js');
const { tagOf } = require('../languages.js');
const { append } = require('../lists.js');
const { linesOf } = require('../record.js');
const { rowsOf } = require('./rows.js');

/** Below this share of letters found in both, the two typesets are not the same text. Real papers have 0.998 and more. */
const ENOUGH = 0.995;
/** A short text may lack so many, all of which the author is told of, down to this share. */
const FEW = 10;
const LEAST = 0.97;
const areTheSame = (letters, lost) => letters >= ENOUGH || (letters >= LEAST && lost <= FEW);

const HYPHEN = /^[-\u00ad\u2010]$/;
/** The fonts Xy-pic takes the pieces of its lines and arrows from. */
const XY_LINES = /^(?:[A-Z]{6}\+)?(xy(?:atip|btip|bsql|dash|circ|line|cmat|cmbt|eu[ab]t|lu[ab]t)\d*)(?:-medium)?$/i;
/** Numbers from here on are no font of the marked run. */
const LINE_FONT = 1e6;

const IMAGE = 14;
/** A picture that a font draws for an emoji: this and the number of the emoji. */
const EMOJI = 256;
const FORM = 12;
/** One command of PSTricks. */
const PSTRICKS = 13;
const LITERAL = 7;

/** Words from right to left change their places within so many characters. */
const A_LINE = 300;
/** A formula or a drawing in the list of a formula, by its moment. */
const FORMULA_IN = /("t":"(?:\$|lit)","n":)(\d+)/g;

const INLINE = new Set(['M', 'm', 'X', '.']);

/** More than any paper has: boxes in boxes grow without bound. */
const MOST_MOMENTS = 5e6;

const MOVES = /^(cm|BT|ET|T.)$/;
/** The operators LuaTeX draws a line of its own with, up to the one that paints; behind `|` those of XeTeX's driver. */
const OWN_RULE = /(^| )q (cm (d J w m l S|re f)|w m l S)$/;

/** No pieces: most characters have none before them. */
const NONE = [];

function readMarks(bytes) {
  const events = [null];
  const formulas = new Map();
  /** \usebox at `at`: what happened after `from` until `to` happens again, `deeper` levels further in. */
  const showAgain = (at, from, to, deeper) => {
    if (!(from >= 0 && from <= to && to < at)) throw new Error('damaged notes');
    if (at + to - from > MOST_MOMENTS) throw new RangeError('too many moments');
    const moved = (m) => (m > from && m <= to ? m + at - from : m);
    for (let m = from + 1; m <= to; m++) {
      if (events[m]) events[moved(m)] = { ...events[m], level: events[m].level + deeper };
      if (formulas.has(m)) formulas.set(moved(m), formulas.get(m).replace(FORMULA_IN, (_, k, n) => k + moved(+n)));
    }
    // the copies stand there now
    events[at] = { ...events[at], code: '.', text: '' };
  };
  const names = [];
  const pages = [];
  /** A character of the run; `meaning` to `stretch` are told later. */
  const letter = rowsOf(['moment', 'font', 'char', 'code', 'spoken', 'order', 'file', 'line'], ['soft', 'leader', 'text', 'goesOn', 'meaning', 'language', 'spaced', 'stretch']);
  const lacking = [];
  const links = [];
  const begun = [];
  let letters = 0;                            // on the pages so far
  const meanings = new Map();
  let page = null;
  let leader;
  let leaders = 0;
  let spoken = -1;                            // TeX's number of the language, -1 for the document's
  let [file, typedAt] = [0, 0];               // where the character was typed, 0 when the engine does not tell
  const called = new Map();
  let whole = false;
  let absent = null;                          // the character just told to be on no page
  const lines = linesOf(bytes);
  if (lines.next().value !== 'aldine-marks 1') throw new Error('not the notes of a marked run');
  for (const line of lines) {
    const f = line.split(' ');
    // Page content before any page: forged or corrupt notes, not what marks.lua writes.
    if (page === null && 'g<>()srw'.includes(line[0])) throw new Error('damaged notes');
    switch (line[0]) {
      case 'E': {
        if (+f[1] !== events.length) throw new Error('the notes of the marked run are not complete');
        const e = { code: f[2], arg: +f[3], file: +f[4], line: +f[5], column: +f[6], level: +f[7], text: f.slice(8).join(' ') };
        events.push(e);
        if (e.code === 'U') showAgain(+f[1], e.arg, +f[8], +f[9]);
        break;
      }
      case 'T': formulas.set(+f[1], line.slice(f[1].length + 3)); break;
      case 'U':
        // told by a glyph, not by its font: the PDF may say something else of it
        if (f[4]) { names.push(f.slice(0, 4).join(' ')); break; }
        meanings.set(`${f[1]} ${f[2]}`, unescape(f[3])); names.push(line); break;
      case 'N': case 'F': names.push(line); break;
      case 'B': page = []; pages.push(page); break;
      case 'g':
        letters++;
        // glyph 0 of the font, put there for the character it does not have
        if (absent && f[4] === '0' && +f[2] === absent.font) {
          lacking.pop();
          page.push(letter(absent.moment, absent.font, +f[3], 0, spoken, 0, file, typedAt, false, leader, String.fromCodePoint(absent.code)));
          break;
        }
        page.push(letter(+f[1], +f[2], +f[3], +f[4], spoken, 0, file, typedAt, f[5] === '1', leader, f[6]?.startsWith('=') ? unescape(f[6].slice(1)) : undefined, f[6] === '+')); break;
      case '<': case '>': case '(': case ')': page.push({ kind: line[0] }); break;
      case 's': case 'r': page.push({ kind: line[0].toUpperCase(), moment: +f[1], leader, isTyped: line[0] === 's' && f[2] === '1' }); break;
      case 'm': lacking.push({ moment: +f[1], font: +f[2], code: +f[3] }); break;
      case 'w':
        // the driver draws commands that stand together as one picture, or as a few
        if (+f[2] === PSTRICKS) {
          const last = page.at(-1);
          if (last?.commands && last.moment === +f[1]) last.commands++;
          else page.push({ kind: 'W', moment: +f[1], what: LITERAL, paints: 0, commands: 1, leader });
          break;
        }
        page.push({ kind: 'W', moment: +f[1], what: +f[2], paints: +(f[3] || 1), leader }); break;
      case 'a': begun.push({ from: +f[1], letters }); break;
      case 'z': if (begun.length) { const { from, letters: before } = begun.pop(); links.push({ from, to: +f[1], isBare: letters === before }); } break;
      case 'n': file = +f[1]; typedAt = +f[2]; break;
      case 'l': spoken = +f[1]; break;
      case 'L': called.set(+f[1], [...(called.get(+f[1]) || []), f[2]]); break;
      case 'k': leader = leaders++; break;
      case 'K': leader = undefined; break;
      case 'Z': whole = true; break;
      default:
    }
    if (line[0] !== 'U' && line[0] !== 'n') absent = line[0] === 'm' && +f[3] <= 0x10ffff ? lacking.at(-1) : null;
  }
  if (!whole) throw new Error('the notes of the marked run are not complete');
  // a number may have several names: the first one known
  const language = new Map([...called].map(([n, names]) => [n, names.sort().find(tagOf) || '']));
  for (const p of pages) {
    for (const c of p) {
      if (c.kind !== 'G') continue;
      c.meaning = meanings.get(`${c.font} ${c.char}`);
      c.language = language.get(c.spoken) || '';
    }
  }
  return { events, formulas, names, pages, lacking, links };
}

const escape = (s) => Buffer.from(s).toString('latin1').replace(/[\0-\x1f\x7f\\]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
const unescape = (s = '') => Buffer.from(s.replace(/\\x([0-9a-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString();

/** The characters and the drawing operators of each page: [{ objects, glyphs, paints, digits }]; `part`: which of the page's streams; `digits`: line-numbers.js. */
function readPages(pdf, fontDir) {
  const fonts = new Fonts(pdf, fontDir);
  const letter = rowsOf(['code', 'offset', 'part', 'step'], ['meaning', 'isLine', 'isCorner', 'line']);
  return pdf.pages().map((page) => {
    const contents = page.dict.get('Contents');
    const inner = pdf.get(contents);
    const refs = Array.isArray(inner) ? inner : [contents];
    const list = pdf.get(pdf.get(page.dict.get('Resources'))?.get('Font'));
    const infos = new Map();
    const fontOf = (name) => {
      if (!infos.has(name)) infos.set(name, list?.has(name) ? fonts.info(list.get(name)) : null);
      return infos.get(name);
    };
    const state = new TextState(fontOf);
    const glyphs = [];
    const paints = [];
    const digits = [];
    let step = 0;                             // operators that are neither text nor a move
    let path;                                 // where the path begins that is painted next
    const latest = [];                        // the last eight operators
    refs.forEach((ref, part) => {
      const stream = pdf.get(ref);
      if (!(stream instanceof Stream)) return;
      for (const o of operators(pdf.data(stream))) {
        state.apply(o);
        if (o.op === 'Tj' || o.op === 'TJ') {
          const size = state.font?.twoBytes ? 2 : 1;
          const line = Math.round(state.matrix()[5]);
          const before = glyphs.length;
          let width = 0;
          for (const s of o.op === 'TJ' ? o.args[0] : o.args) {
            if (!(s instanceof Str)) continue;
            for (let i = 0; i + size <= s.length; i += size) {
              const code = size === 2 ? s.at(i) * 256 + s.at(i + 1) : s.at(i);
              const meaning = state.font?.meaning.get(code);
              if (width >= 0) width = DIGIT.test(meaning) ? width + state.font.width(code) : -1;
              // luaotfload writes U+FFFD for a glyph that only means something with others
              glyphs.push(letter(code, s.places[i], part, step, meaning === '\ufffd' ? undefined : meaning, XY_LINES.exec(state.font?.dict?.get('BaseFont')?.name || '')?.[1].toLowerCase(), isCorner(state.font, code), line));
            }
          }
          if (width > 0) addDigits(digits, state, before, glyphs, width);
        } else {
          if (!MOVES.test(o.op)) step++;
          if (latest.push(o.op) > 8) latest.shift();
          if (PATH.has(o.op)) path ??= o.from;
          if (PAINT.has(o.op) || DRAW.has(o.op)) paints.push({ offset: (PAINT.has(o.op) && path) || o.from, picture: o.op === 'Do', isRule: OWN_RULE.test(latest.join(' ')), after: glyphs.length, part, step });
          if (PAINT.has(o.op) || o.op === 'n') path = undefined;
        }
      }
    });
    return { objects: refs.map((ref) => ref.num), glyphs, paints, digits, steps: step };
  });
}

/** More letters in a row than this are not found by chance. */
const LONGEST_STRAY = 30;
/** Longer than any drawn stroke; without a bound, a page of one repeated sign takes time that grows with its square. */
const STROKE_REACH = 512;

/**
 * Letters found within other words of the run, where the run goes straight on
 * between those before and behind them: it lacks them here, and the others are
 * of words the page does not have.
 */
function dropStrays(to, run) {
  const taken = new Set(to);
  const isRest = (j, of) => run[j]?.moment === run[of].moment && !taken.has(j) && !HYPHEN.test(run[j].meaning);
  for (let i = 1; i < to.length; i++) {
    if (to[i] < 0 || to[i - 1] < 0 || to[i] === to[i - 1] + 1) continue;
    let end = i;
    while (to[end + 1] === to[end] + 1) end++;
    if (to[end + 1] !== to[i - 1] + 1 || end - i >= LONGEST_STRAY) continue;
    const [first, last] = [to[i], to[end]];
    // a letter or a sign alone is no word: the two typesets divide and join some
    if ([1, 2].every((d) => isRest(first - d, first)) || [1, 2].every((d) => isRest(last + d, last))) to.fill(-1, i, end + 1);
  }
}

const DIGIT = /^\d$/;

/** Adds the characters from `first` on, a number of `width` em, to `digits`, or to the number it goes on with. */
function addDigits(digits, state, first, glyphs, width) {
  const [a, , , d, x1, y] = state.matrix();
  const x2 = x1 + width * state.size * a;
  const size = Math.round(state.size * Math.abs(d) * 10);
  const text = glyphs.slice(first).map((g) => g.meaning).join('');
  const last = digits.at(-1);
  if (last && last.from + last.count === first && last.y === y && Math.abs(last.x2 - x1) < 0.5) Object.assign(last, { count: last.count + text.length, value: Number(last.value + text), x2 });
  else digits.push({ from: first, count: text.length, value: Number(text), x1, x2, y, size, font: state.font.dict.get('BaseFont')?.name });
}

/** The blanks hyperref sets at the corners of a picture in a link, for XeTeX's driver to see it: of Dingbats, which has no other use for this character, and of no size. */
const isCorner = (font, code) => code === 32 && /Dingbats$/.test(font?.dict?.get('BaseFont')?.name || '');

/** At the end of a page the hyphen of a divided word may have taken the one of "subject-specific" behind it, which stands between its own letters. */
function takeOwnHyphens(to, pdf, run) {
  const back = new Map();
  to.forEach((j, i) => { if (j >= 0 && HYPHEN.test(run[j].meaning)) back.set(j, i); });
  for (let i = 1; i + 1 < to.length; i++) {
    const j = to[i - 1] + 1;
    if (to[i] >= 0 || to[i - 1] < 0 || to[i + 1] !== j + 1 || !HYPHEN.test(pdf[i].meaning) || !HYPHEN.test(run[j].meaning)) continue;
    if (back.has(j)) to[back.get(j)] = -1;
    to[i] = j;
  }
}

/** Digits within a line of text that were taken for the number of a page: the run lacks them. */
function dropFeet(to, pdf, run, events) {
  const ofPage = [];
  let depth = 0;
  events.forEach((e, moment) => {
    if (e?.code === 'O') depth++;
    ofPage[moment] = depth > 0;
    if (e?.code === 'o') depth--;
  });
  const isFoot = (i) => to[i] >= 0 && ofPage[run[to[i]].moment];
  const isText = (i, line) => to[i] >= 0 && !isFoot(i) && pdf[i].line === line;
  for (let i = 0; i < to.length; i++) {
    if (!isFoot(i)) continue;
    let end = i;
    while (end + 1 < to.length && isFoot(end + 1) && pdf[end + 1].line === pdf[i].line) end++;
    if (isText(i - 1, pdf[i].line) && isText(end + 1, pdf[i].line)) to.fill(-1, i, end + 1);
    i = end;
  }
}

/** Whether a character is one of the dots that lead to a page number. */
const isDot = (pdf, i) => pdf[i].meaning === '.' && [-1, 1].some((d) => [1, 2, 3].every((n) => pdf[i + n * d]?.meaning === '.'));

/**
 * The shares of the PDF's characters that were found in the run: of all, and
 * of the letters alone. XeTeX sets more or fewer dots before a page number, and
 * draws the lines of Xy-pic with characters: these are no letters, and are left
 * out also where they were found, so that a page full of dots hides no letter
 * that is lost. isLost(i): whether the run lacks this character. `beside`:
 * the numbers of lines, a Map from their characters.
 */
function shares(pdf, run, to, beside = new Map()) {
  const ligatures = findLigatures(pdf, run, to);
  // a stroke of a long arrow, of which the one engine repeats more than the other, and a hyphen where only one of them divides a word
  const isStroke = (i) => {
    if (to[i] >= 0 || !/^[-\u2212=\u2010]$/.test(pdf[i].meaning)) return false;
    if (HYPHEN.test(pdf[i].meaning)) {
      let next = i + 1;
      while (beside.has(next)) next++;
      if (pdf[next]?.line !== pdf[i].line) return true;
    }
    return [-1, 1].some((d) => {
      let n = i + d, reach = STROKE_REACH;
      while (to[n] < 0 && pdf[n].meaning === pdf[i].meaning && reach-- > 0) n += d;
      return to[n] >= 0 && pdf[n].line === pdf[i].line && pdf[n].meaning === pdf[i].meaning
        && [0, 1, -1, 2, -2].some((k) => run[to[n] + k]?.leader !== undefined && run[to[n] + k].meaning === pdf[i].meaning);
    });
  };
  // LaTeX's own tagging puts a character for each space between words
  const isSpace = (i) => to[i] < 0 && /^[ \u00a0]$/.test(pdf[i].meaning || '');
  const isDrawn = (i) => pdf[i].isLine || pdf[i].isCorner || isSpace(i) || isDot(pdf, i) || isStroke(i);
  const isFound = (i) => to[i] >= 0 || ligatures.has(i) || beside.has(i);
  const share = (list) => (list.length ? list.filter(isFound).length / list.length : 1);
  const all = [...pdf.keys()];
  const isLost = (i) => !isFound(i) && !isDrawn(i);
  return { placed: share(all), letters: share(all.filter((i) => !isDrawn(i))), lost: all.filter(isLost).length, isLost };
}

/**
 * The letters one sign of the run stands for that the PDF has one by one, as Th
 * and tt of Linux Libertine: two or three between characters that were found,
 * where the run has just that sign. Where it does not tell its letters, they
 * have to be the same ones wherever it stands: a letter that is lost beside it
 * makes others of them.
 */
function findLigatures(pdf, run, to) {
  const plain = (text) => (text || '').normalize('NFKC').replace(/[\ue000-\uf8ff\ufffd]/g, '');
  const found = [];
  const votes = new Map();
  for (let i = 0; i < pdf.length; i++) {
    if (to[i] >= 0) continue;
    let end = i;
    while (end + 1 < pdf.length && to[end + 1] < 0) end++;
    const [before, after] = [i ? to[i - 1] : -1, end + 1 < pdf.length ? to[end + 1] : run.length];
    // with a hyphen in it at the end of a line: ef-fect
    const divides = (k) => HYPHEN.test(pdf[k].meaning) && pdf[k + 1]?.line !== pdf[k].line;
    const sign = after - before === 2 && end > i && end - i < 4 ? run[before + 1] : null;
    if (end === i && plain(pdf[i].meaning).length > 1 && after - before < 6) {
      // or the other way round: the run divides a word there
      const letters = run.slice(before + 1, after).filter((c) => !HYPHEN.test(c.meaning)).map((c) => plain(c.meaning)).join('');
      if (letters === plain(pdf[i].meaning)) found.push({ i, end, told: letters });
    }
    if (sign) {
      const text = pdf.slice(i, end + 1).map((c, k) => (divides(i + k) ? '' : plain(c.meaning))).join('');
      const told = plain(sign.meaning);
      if (/^\p{L}{2,3}$/u.test(text) && (!told || told === text)) {
        const key = `${sign.font} ${sign.code}`;
        if (!votes.has(key)) votes.set(key, new Map());
        votes.get(key).set(text, (votes.get(key).get(text) || 0) + 1);
        found.push({ i, end, key, text, told });
      }
    }
    i = end;
  }
  // sorted once per key: a paper can let thousands of places share one
  const best = new Map();
  for (const [key, texts] of votes) best.set(key, [...texts].sort((x, y) => y[1] - x[1] || x[0].length - y[0].length)[0]);
  const out = new Set();
  for (const { i, end, key, text, told } of found) {
    if (told) { for (let k = i; k <= end; k++) out.add(k); continue; }
    const [winner, times] = best.get(key);
    if (text === winner && (times > 1 || text.length === 2)) for (let k = i; k <= end; k++) out.add(k);
  }
  return out;
}

/** The place in all of the first character of each page, and how many there are. */
const startsOf = (pages) => pages.reduce((all, page) => { all.push(all.at(-1) + page.length); return all; }, [0]);

/** What match() tells, but the numbers of lines are not compared: `beside` in the PDF, `numbers` in the run. */
function matchWithout(pdf, run, beside, numbers, events) {
  const drop = (to, inPdf, inRun) => { dropStrays(to, inRun); dropFeet(to, inPdf, inRun, events); takeOwnHyphens(to, inPdf, inRun); return to; };
  if (!beside.size) return drop(match(pdf, run), pdf.flat(), run.flat());
  const isNumber = new Set(numbers.flatMap(({ from, count }) => Array.from({ length: count }, (_, d) => from + d)));
  const without = (pages, set) => { const at = startsOf(pages); return pages.map((page, p) => page.filter((_, i) => !set.has(at[p] + i))); };
  const [inPdf, inRun] = [without(pdf, beside), without(run, isNumber)];
  const kept = [...Array(startsOf(run).at(-1)).keys()].filter((j) => !isNumber.has(j));
  const to = drop(match(inPdf, inRun), inPdf.flat(), inRun.flat());
  let i = 0;
  return Int32Array.from({ length: to.length + beside.size }, (_, k) => { if (beside.has(k)) return -1; const j = to[i++]; return j < 0 ? -1 : kept[j]; });
}

/**
 * marks, pdf: the bytes of aldine-marks.txt and of the finished PDF.
 * sameEngine: the PDF comes from the engine that made the marks. anyShare:
 * also where they are two texts.
 * Returns { record, exact, placed, letters }: the record's text; whether the two
 * runs agree character by character; the shares of characters that were found.
 */
function writeRecord(marks, pdfBytes, { sameEngine = false, fontDir, anyShare = false } = {}) {
  const run = readMarks(marks);
  let order = 0;
  run.pages = run.pages.map((page) => { order += page.length; return asDrawn(page, !sameEngine, order - page.length); });
  withoutEmptyHeadings(run);
  const pages = readPages(new Pdf(pdfBytes), fontDir);
  const { lines, own, piece } = weave(run.events);
  const out = ['aldine-tags 1 luatex', ...run.names, ...lines];
  for (const [moment, list] of run.formulas) {
    out.push(`T ${own[moment]} ${list.replace(FORMULA_IN, (_, k, n) => k + own[+n])}`);
  }

  for (const { moment, font, code } of run.lacking) out.push(`M ${piece[moment]} ${font} ${code}`);
  for (const { from, to, isBare } of run.links) out.push(`K ${piece[from]} ${piece[to]}${isBare ? ' 1' : ''}`);

  const glyphsOf = (page) => page.filter((x) => x.kind === 'G');
  const inPdf = pages.map((p) => p.glyphs);
  out.push(...emojiAsPictures(run.pages, inPdf));
  const inRun = run.pages.map(glyphsOf);
  const [pdfGlyphs, runGlyphs] = [inPdf.flat(), inRun.flat()];
  let to = follow(inPdf, inRun);
  const exact = to !== null;
  let beside = new Map();
  if (!exact) {
    const numbers = numbersOfRun(run.events, inRun);
    beside = numbersOfPdf(pages.map((p) => p.digits), startsOf(inPdf), numbers);
    to = matchWithout(inPdf, inRun, beside, beside.size ? numbers : [], run.events);
  }
  const total = to.length;
  const { placed, letters, lost, isLost } = shares(pdfGlyphs, runGlyphs, to, beside);
  if (!anyShare && !areTheSame(letters, lost)) {
    throw new Refused(`Only ${Math.floor(letters * 100)} of 100 characters of the PDF could be told apart in a second typeset with LuaLaTeX.`);
  }

  // what stands before each character of the run: spaces, rules, pictures
  const before = [];
  const glyphs = [];
  for (const page of run.pages) {
    let gap = NONE;
    for (const x of page) {
      if (x.kind !== 'G') { if (gap === NONE) gap = []; gap.push(x); continue; }
      before[glyphs.length] = gap;
      glyphs.push(x);
      gap = NONE;
    }
    page.rest = gap;
  }
  const lastOf = [];
  run.pages.forEach((page, p) => { lastOf[p] = (lastOf[p - 1] ?? 0) + inRun[p].length; });

  const starts = startsOf(inPdf);
  const taken = new Uint8Array(glyphs.length + 2);
  for (const j of to) if (j >= 0) taken[j] = 1;
  /** Which character of the PDF one of the run is, or -1. */
  const placeOf = new Int32Array(glyphs.length + 2).fill(-1);
  to.forEach((j, k) => { if (j >= 0 && placeOf[j] < 0) placeOf[j] = k; });
  let at = 0;
  const together = readTogether(glyphs, to, pageOfPdf, (k) => pdfGlyphs[k].meaning);
  // LuaTeX's PDF has the letters already, except where the font draws them in another order than they are read in
  if (sameEngine) {
    for (const [k, { count, text }] of together) {
      const group = Array.from({ length: count }, (_, n) => pdfGlyphs[k + n].meaning);
      if (group.every((m) => m && !ARABIC_SHAPE.test(m)) && group.join('').normalize('NFC') === text.normalize('NFC')) together.delete(k);
    }
  }

  const written = [out.splice(0).join('\n')];
  const shown = new Set();
  const lineFonts = new Map();
  let i = 0;
  /** The characters whose spaces, rules and pictures before them were given. */
  const spent = new Uint8Array(glyphs.length);
  pages.forEach((page, p) => {
    let part = -1;
    // the pieces that follow stand in this stream of the page
    const into = (x) => { while (part < x.part) out.push(`B 1 ${page.objects[++part]}`); };
    into({ part: 0 });
    const first = i;
    let paint = 0;
    let waiting = [];
    let corners = [];
    let previous = -1;
    let step = 0;
    let grouped = 0;                          // up to where characters read together stand
    for (let k = 0; k <= page.glyphs.length; k++, i++) {
      const g = page.glyphs[k];
      const j = g ? to[i] : -2;
      while (paint < page.paints.length && page.paints[paint].after <= k) waiting.push(page.paints[paint++]);
      // the run does not have these corners, and what is drawn between them stands before the next character
      if (g?.isCorner && j < 0) { corners.push({ to: g, line: `G ${g.offset} -1 0 0 0 0 ${g.code} 0` }); continue; }
      if (beside.has(i)) {
        const c = glyphs[beside.get(i)];
        corners.push({ to: g, line: `G ${g.offset} ${piece[c.moment]} ${typed(c, run.events[c.moment])} 0 ${c.font} ${c.char} 0` });
        continue;
      }
      const [drawn, unread] = [waiting, corners];
      [waiting, corners] = [[], []];
      // the run's pieces between this character and the one before it
      let gap = [];
      // the number of a page the run has broken elsewhere is found on another page of it: what follows is behind it
      if (g ? j >= 0 && (j > previous || !spent[j]) : true) {
        if (!g) gap = previous >= 0 && previous === lastOf[pageOf(previous)] - 1 ? run.pages[pageOf(previous)].rest : page.glyphs.length ? [] : run.pages[p]?.rest || [];
        // what stands before a character that the page has elsewhere is there with it
        else if (previous < 0 || j <= previous + 1 || (placeOf[previous + 1] >= 0 && Math.abs(placeOf[previous + 1] - i) > A_LINE)) gap = before[j];
        else gap = [...leftBehind(before[previous + 1], before[j], drawn, shown), ...before[j]];
        if (g) spent[j] = 1;
      }
      const paints = placePaints(drawn, gap.filter((y) => y.kind !== 'S'), piece, step, g?.step ?? page.steps);
      const isSpace = (x) => x.kind === 'S';
      // the blank before a rule or picture, or the one behind it
      const [early, late] = [paints.length && isSpace(gap[0] || {}) ? gap[0] : null, gap.findLast(isSpace)];
      const [firstPaint] = paints;
      // a picture the run does not have here
      const given = new Set(paints.map((x) => x.to));
      for (const d of drawn) if (d.picture && !given.has(d)) paints.push({ to: d, line: `W ${d.offset} -1 ${IMAGE}` });
      for (const shape of [...paints, ...unread].sort((a, b) => a.to.part - b.to.part || a.to.offset - b.to.offset)) {
        into(shape.to);
        if (early && shape === firstPaint) out.push(`S ${drawn[0].offset} ${piece[early.moment]}${early.isTyped ? ' 1' : ''}`);
        out.push(shape.line);
      }
      for (const x of gap) if (isPicture(x)) shown.add(x);
      if (!g) break;
      step = g.step;
      into(g);
      if (late && late !== early) out.push(`S ${g.offset} ${piece[late.moment]}${late.isTyped ? ' 1' : ''}`);
      if (together.has(i)) grouped = i + together.get(i).count;
      if (together.has(i)) out.push(`C ${g.offset} ${together.get(i).count} ${escape(together.get(i).text)}`);
      const stroke = j < 0 && g.isLine ? strokeAt(i) : undefined;
      if (j >= 0) {
        const c = glyphs[j];
        const e = run.events[c.moment];
        // one sign of a virtual font, made of several, has one place in the record: that of the first. A letter and its accent are put together later, and the ff of the run may be divided here: dif-ferent
        const isRest = c.goesOn && c.char < 256 && !/\p{L}/u.test(pdfGlyphs[HYPHEN.test(pdfGlyphs[i - 1]?.meaning || '') ? i - 2 : i - 1]?.meaning || '') && previous === j - 1 && glyphs[j - 1].char === c.char && glyphs[j - 1].font === c.font && i >= grouped;
        if (!isRest) out.push(`G ${g.offset} ${piece[c.moment]} ${typed(c, e)} 0 ${c.font} ${c.char} ${c.soft ? 1 : 0}${c.language && ` ${c.language}`}`);
        previous = j;
      } else if (leaderBeside(i) >= 0) {
        // one more dot than the run has before a page number
        const c = glyphs[leaderBeside(i)];
        const e = run.events[c.moment];
        out.push(`G ${g.offset} ${piece[c.moment]} ${typed(c, e)} 0 ${c.font} ${c.char} 0`);
      } else if (stroke) {
        // what XeTeX sets a line of, LuaTeX draws
        const { moment } = stroke;
        const e = run.events[moment];
        out.push(`G ${g.offset} ${piece[moment]} ${e?.file ?? 0} ${e?.line ?? 0} 0 ${lineFont(g.isLine)} ${g.code} 0`);
      } else if (g.meaning && divided(i) >= 0) {
        // a word divided here and not in the run, or the other way round
        const c = glyphs[divided(i)];
        const e = run.events[c.moment];
        const hyphen = HYPHEN.test(g.meaning);
        out.push(`G ${g.offset} ${piece[c.moment]} ${typed(c, e)} 0 ${c.font} ${hyphen ? 45 : g.meaning.codePointAt(0)} ${hyphen ? 1 : 0}${c.language && ` ${c.language}`}`);
      } else if (/^[ \u00a0]$/.test(g.meaning || '')) {
        // a character for the space between two words: it was made where that space was
        let n = i;
        while (n < total && to[n] < 0) n++;
        const c = (n < total && before[to[n]].findLast((x) => x.kind === 'S')) || (previous >= 0 ? glyphs[previous] : null);
        const e = c && run.events[c.moment];
        out.push(`G ${g.offset} ${c ? piece[c.moment] : -1} ${e?.file ?? 0} ${e?.line ?? 0} 0 0 ${g.code} 0`);
      } else out.push(`G ${g.offset} -1 0 0 0 0 ${g.code} 0`);
      if (isLost(i)) out.push(`A ${g.offset}`);
    }
    i = first + page.glyphs.length;
    // one text a page takes less than one a letter
    written.push(out.splice(0).join('\n'));
  });
  written.push('Z', '');
  return { record: written.join('\n'), exact, placed, letters };

  /** The file and line of a character, or else of the event before it. */
  function typed(c, e) { return c.file ? `${c.file} ${c.line}` : `${e?.file ?? 0} ${e?.line ?? 0}`; }

  /** The dot of the run that a dot without a partner repeats: the nearest in its row, else -1. */
  function leaderBeside(k) {
    if (!isDot(pdfGlyphs, k)) return -1;
    for (const d of [-1, 1]) for (let n = k; pdfGlyphs[n]?.meaning === '.' && pdfGlyphs[n].line === pdfGlyphs[k].line; n += d) if (to[n] >= 0) return to[n];
    return -1;
  }

  /** What the run draws between the characters around one without a partner, or undefined. */
  function strokeAt(k) {
    let last = k;
    while (last > 0 && to[last] < 0) last--;
    let next = k;
    while (next < total && to[next] < 0) next++;
    if (next === total || to[last] < 0) return undefined;
    const strokes = [];
    for (let j = to[last] + 1; j <= to[next]; j++) append(strokes, before[j].filter((x) => x.what === LITERAL || x.kind === 'R'));
    return strokes[Math.floor(((k - last - 1) / (next - last - 1)) * strokes.length)];
  }
  /** The number of a font only the PDF has. */
  function lineFont(name) {
    if (!lineFonts.has(name)) { lineFonts.set(name, LINE_FONT + lineFonts.size); out.push(`F ${lineFonts.get(name)} ${name}`); }
    return lineFonts.get(name);
  }

  function pageOfPdf(k) { while (starts[at + 1] <= k) at++; while (starts[at] > k) at--; return at; }
  function inFormula(moment) {
    let depth = 0;
    for (let m = moment; m > 0; m--) {
      const { code } = run.events[m];
      if (code === 'm' || code === 'd') depth++;
      else if (code === 'M' || code === 'D') { if (!depth--) return true; } else if (code === 'P' || code === 'V') return false;
    }
    return false;
  }
  function pageOf(j) { let p = 0; while (lastOf[p] <= j) p++; return p; }

  /**
   * Characters without a partner that say the same as those of the run in their
   * place, but for a hyphen: the run's character they belong to, else -1. A
   * hyphen the run does not have after a letter it has divides a word. Other
   * words in the same place, as a date or a counter of pages, belong to what
   * the run's words there belong to.
   */
  function divided(k) {
    if (k && to[k - 1] >= 0 && HYPHEN.test(pdfGlyphs[k].meaning) && /\p{L}$/u.test(pdfGlyphs[k - 1].meaning)) return to[k - 1];
    let a = k;
    let e = k;
    while (a >= 0 && to[a] < 0) a--;
    while (e < total && to[e] < 0) e++;
    if (a < 0 || e - a > 13) return -1;
    const left = glyphs[to[a]].moment;
    const right = glyphs[to[e]]?.moment;
    const goesOn = !taken[to[a] + 1] && glyphs[to[a] + 1]?.moment === left;
    const leadsOn = e < total && !taken[to[e] - 1] && glyphs[to[e] - 1]?.moment === right;
    if (goesOn && (!leadsOn || left === right)) return to[a];
    if (leadsOn && !goesOn) return to[e];
    if (e >= total) return -1;
    // the same paragraph on both sides, and only formulas begin or end between them
    if (left < right && run.events.slice(left + 1, right + 1).every((x) => INLINE.has(x.code))) {
      const side = [a, e].find((x) => !inFormula(glyphs[to[x]].moment));
      if (side !== undefined) return to[side];
    }
    if (e - a > 6 || to[e] - to[a] > 6) return -1;
    const say = (list) => list.map((x) => x.meaning ?? '?').join('').normalize('NFKC');
    const pdf = say(pdfGlyphs.slice(a + 1, e).filter((_, n) => !beside.has(a + 1 + n)));
    const other = say(glyphs.slice(to[a] + 1, to[e]));
    const plain = (t) => t.replace(/[-\u00ad\u2010]/g, '');
    if (pdf !== other && plain(pdf) !== plain(other)) return -1;
    return to[e] - to[a] > 1 ? to[a] + 1 : to[a];
  }
}

/**
 * titlesec makes the words of a heading that a paragraph goes on after first,
 * and puts them into the paragraph later: the second place has no words of its own.
 */
function withoutEmptyHeadings({ events, pages }) {
  const words = new Set();
  for (const page of pages) for (const x of page) if (x.kind === 'G') words.add(x.moment);
  let last = null;                            // the heading before, and whether it has words
  let begin = null;
  let some = false;
  events.forEach((e, moment) => {
    if (e?.code === 'Y' && /^H\d$/.test(e.text)) { begin = e; some = false; }
    if (e?.code === 'y' && begin) {
      if (!some && last === begin.text) begin.code = e.code = '.';
      else last = some ? begin.text : null;
      begin = null;
    } else if (words.has(moment)) {
      if (begin) some = true; else last = null;
    }
  });
}

/** What stands in XeLaTeX's PDF as a picture or a form. */
const isPicture = (x) => x.what === IMAGE || x.what === FORM || x.what >= EMOJI || x.commands > 0;

/**
 * Where a page goes on at another place of the run: the pieces behind its last
 * character, without the pictures of a figure that stands elsewhere here.
 * `shown`: the pictures that had their place already.
 */
function leftBehind(pieces, next, drawn, shown) {
  const hasAll = next.filter(isPicture).length >= drawn.filter((d) => d.picture).length;
  return pieces.filter((x) => !isPicture(x) || !(hasAll || shown.has(x)));
}

/**
 * An emoji the PDF has no character of is a picture there: makes it one of the
 * run too. Returns the record's lines that tell each. The fonts of TeX, with
 * 256 characters at most, have no emoji, but arrows and signs Unicode counts
 * among them (\hookrightarrow).
 */
function emojiAsPictures(pages, inPdf) {
  const isEmoji = (x) => x.kind === 'G' && x.char > 255 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(x.text ?? x.meaning ?? '');
  if (!pages.some((page) => page.some(isEmoji))) return [];
  const drawn = new Set(inPdf.flat().map((g) => g.meaning));
  const all = [];
  for (const page of pages) {
    page.forEach((x, i) => {
      const text = isEmoji(x) && (x.text ?? x.meaning);
      if (!text || drawn.has(text)) return;
      if (!all.includes(text)) all.push(text);
      page[i] = { kind: 'W', moment: x.moment, what: EMOJI + all.indexOf(text), leader: x.leader };
    });
  }
  return all.map((text, n) => `J ${EMOJI + n} ${escape(text)}`);
}

/** About how many operators the engine writes for a piece of its own. */
const STEPS = { rule: 4, picture: 3, literal: 1 };

/**
 * Lines for the drawing operators of one gap, in the order the run drew them;
 * the gap has the operators `from` to `to` of the page.
 */
function placePaints(drawn, pieces, moments, from, to) {
  const out = [];
  const write = (d, x) => out.push({ to: d, line: x.kind === 'R' ? `R ${d.offset} ${moments[x.moment]}` : `W ${d.offset} ${moments[x.moment]} ${x.what}` });
  // the commands of PSTricks may have more than one form
  let spare = drawn.filter((d) => d.picture).length - pieces.filter(isPicture).length;
  const pictures = pieces.filter(isPicture).flatMap((x) => {
    const more = Math.max(0, Math.min(spare, (x.commands || 1) - 1));
    spare -= more;
    return Array(more + 1).fill(x);
  });
  const strokes = pieces.filter((x) => x.what === undefined || (x.what === LITERAL && x.paints));

  // TeX's own literals do not tell what they paint: they are found by their place among the operators
  const silent = strokes.some((x) => x.paints < 0);
  const places = [];
  let whole = 0;
  if (silent) {
    for (const x of pieces) {
      const steps = isPicture(x) ? STEPS.picture : x.kind === 'R' ? STEPS.rule : STEPS.literal;
      if (strokes.includes(x)) places.push({ x, middle: whole + steps / 2 });
      whole += steps;
    }
  }
  // but the lines of TeX itself have a form of their own
  const rules = strokes.filter((x) => x.kind === 'R');
  const known = drawn.filter((d) => d.isRule).length === rules.length;
  const others = known && strokes.length > rules.length ? places.filter(({ x }) => x.kind !== 'R') : places;
  const nearest = (d) => {
    if (known && d.isRule) return rules.shift();
    const at = ((d.step - 0.5 - from) / Math.max(1, to - from)) * whole;
    return others.reduce((a, b) => (Math.abs(b.middle - at) < Math.abs(a.middle - at) ? b : a)).x;
  };

  let stroke = 0;
  let left = strokes[0]?.paints ?? 1;
  for (const d of drawn) {
    if (d.picture) {
      if (pictures.length) write(d, pictures.length > 1 ? pictures.shift() : pictures[0]);
    } else if (silent) write(d, nearest(d));
    else if (strokes.length) {
      write(d, strokes[stroke]);
      if (--left <= 0 && stroke < strokes.length - 1) left = strokes[++stroke].paints ?? 1;
    }
  }
  return out;
}

module.exports = { writeRecord, leftBehind, shares, areTheSame, dropStrays, dropFeet, Refused };
