/**
 * Joins the record's pieces to the page content they became: gives every
 * character its text and its place on the page, and every operator the
 * pieces it draws.
 */
const { Ref, Str, Stream, textOfString } = require('./pdf.js');
const { inOutput } = require('./record.js');
const { signsOf, NO_CHARACTER } = require('./mathsigns.js');
const { circled, CIRCLE, ON_LETTER, DOTLESS, STROKES, XY_FONT, mathChar } = require('./mathchars.js');
const { maxOf, minOf } = require('./lists.js');
const { operators, multiply, TextState, PATH, PAINT, DRAW } = require('./content.js');

const isText = (p) => p.kind === 'G';
/** What a hyphen or dash at a line's end is: the word goes on without a blank. */
const GOES_ON = /[-–—/]$/;
/** Words after a hyphen that only stands for the rest of a word: "Vor- und Nachteile", "pre- and postwar". */
const LINKS = /^(und|oder|bzw|sowie|and|or|et|ou)$/i;
/** Whether the source has a blank between two characters that follow each other; undefined when their places do not tell. The place of fi is the letter behind it. */
const blankBetween = (a, b) => (a.file && a.file === b.file && b.place > a.place ? b.place - a.place > (b.text.length > 1 ? b.text.length + 1 : 1) : undefined);

/** Whether a word goes on behind a hyphen or dash at the end of a line; `next`: the characters of the next line. */
function goesOn(last, next) {
  if (!GOES_ON.test(last.text)) return false;
  const blank = blankBetween(last, next[0]);
  if (blank !== undefined) return !blank;
  const end = next.findIndex((p, i) => i && (p.space || !/^\p{L}/u.test(p.text)));
  // hit-and-run
  if (end > 0 && next[end].text === '-') return true;
  return !(/-$/.test(last.text) && LINKS.test(next.slice(0, end < 0 ? next.length : end).map((p) => p.text).join('')));
}

/** The content streams of a page, as references. */
function contentsOf(pdf, page) {
  const contents = page.dict.get('Contents');
  const list = pdf.get(contents);
  return Array.isArray(list) ? list : contents instanceof Ref ? [contents] : [];
}

/**
 * [{ stream, bytes, page, resources, operators, pieces }], in the record's
 * order; `page` is null for a form. A page's streams that the record does not
 * name come along with no pieces.
 */
function openStreams(pdf, pages, record) {
  const pageOf = new Map();
  for (const page of pages) {
    page.contents = contentsOf(pdf, page);
    for (const ref of page.contents) pageOf.set(ref.num, page);
  }
  const recorded = new Set(record.streams.map((s) => s.object));
  const out = [];
  const open = (object, pieces) => {
    const stream = pdf.get(new Ref(object, 0));
    if (!(stream instanceof Stream)) return;
    const page = pageOf.get(object) || null;
    const bytes = pdf.data(stream);
    out.push({ stream, bytes, page, resources: pdf.get(page ? page.dict.get('Resources') : stream.dict.get('Resources')) || new Map(), operators: operators(bytes), pieces });
  };
  const opened = new Set();
  for (const { object, pieces } of record.streams) {
    const siblings = (pageOf.get(object)?.contents || []).map((r) => r.num);
    const silent = (nums) => { for (const n of nums) if (!recorded.has(n) && !opened.has(n)) { opened.add(n); open(n, []); } };
    const i = siblings.indexOf(object);
    silent(siblings.slice(0, i));
    open(object, pieces);
    if (siblings.slice(i + 1).every((n) => !recorded.has(n))) silent(siblings.slice(i + 1));
  }
  // pages without a word of the record: all of them decoration
  for (const page of pages) for (const ref of page.contents) if (!recorded.has(ref.num) && !opened.has(ref.num)) { opened.add(ref.num); open(ref.num, []); }
  return out;
}

/** Where a character begins: page coordinates, and coordinates along its own line for turned text. */
function setStart(piece, m, size, font) {
  const length = Math.hypot(m[0], m[1]) || 1;
  const [ux, uy] = [m[0] / length, m[1] / length];
  piece.px = m[4];
  piece.py = m[5];
  piece.turned = Math.abs(uy) > 0.02 || ux < 0 ? [ux, uy] : null;
  piece.x = piece.turned ? m[4] * ux + m[5] * uy : m[4];
  piece.y = piece.turned ? m[5] * ux - m[4] * uy : m[5];
  piece.size = size * Math.hypot(m[2], m[3]);
  piece.pdfFont = font;
}

function setEnd(piece, m) {
  piece.px2 = m[4];
  piece.x2 = piece.turned ? m[4] * piece.turned[0] + m[5] * piece.turned[1] : m[4];
}

/** Of a drawing with more parts nobody asks what simple shape it has. */
const MOST_PARTS = 40;

/** What pointsDrawn found, for each form; null while it is asked, as a form may show itself. */
const drawnIn = new WeakMap();
/**
 * Points that hold what a form of the size of a sheet of A0 draws, or null for
 * another one: xdvipdfmx gives each drawing of PSTricks such a form. Of its
 * text, as the dots of \psdots, only the places count.
 */
function pointsDrawn(pdf, form, [a, b, c, d]) {
  if (a || b || Math.abs(c - 2384) > 1 || Math.abs(d - 3370) > 1) return null;
  if (drawnIn.has(form)) return drawnIn.get(form);
  drawnIn.set(form, null);
  const inner = { resources: pdf.get(form.dict.get('Resources')) || new Map() };
  const out = [];
  const kept = [];
  let m = [1, 0, 0, 1, 0, 0];
  let clip = [a, b, c, d];
  let path = [];
  let clips = false;
  let line = m;
  let size = 0;
  const within = ([x, y]) => [Math.min(Math.max(x, clip[0]), clip[2]), Math.min(Math.max(y, clip[1]), clip[3])];
  for (const o of operators(pdf.data(form))) {
    if (o.op === 'q') kept.push([m, clip]);
    else if (o.op === 'Q') [m, clip] = kept.pop() || [m, clip];
    else if (o.op === 'cm') m = multiply(o.args, m);
    else if (o.op === 'W' || o.op === 'W*') clips = true;
    else if (o.op === 'BT') line = [1, 0, 0, 1, 0, 0];
    else if (o.op === 'Tf') size = o.args[1];
    else if (o.op === 'Tm') line = o.args;
    else if (o.op === 'Td' || o.op === 'TD') line = multiply([1, 0, 0, 1, ...o.args], line);
    else if (o.op === 'Tj' || o.op === 'TJ') for (const y of [0, size]) out.push(within(multiply([1, 0, 0, 1, y, y], multiply(line, m)).slice(4)));
    else if (PATH.has(o.op)) for (const [x, y] of cornersOf(pdf, inner, o)) path.push(multiply([1, 0, 0, 1, x, y], m).slice(4));
    else if (o.op === 'sh') out.push([clip[0], clip[1]], [clip[2], clip[3]]);
    else if (DRAW.has(o.op)) for (const [x, y] of cornersOf(pdf, inner, o)) out.push(within(multiply([1, 0, 0, 1, x, y], m).slice(4)));
    else if (PAINT.has(o.op) || o.op === 'n') {
      if (o.op !== 'n') for (const p of path) out.push(within(p));
      if (clips && path.length) {
        const [xs, ys] = [path.map((p) => p[0]), path.map((p) => p[1])];
        clip = [...within([minOf(xs), minOf(ys)]), ...within([maxOf(xs), maxOf(ys)])];
      }
      path = [];
      clips = false;
    }
  }
  drawnIn.set(form, out);
  return out;
}

/** Points that hold what a drawing operator draws, before the current matrix. */
function cornersOf(pdf, stream, { op, args }) {
  if (op === 're') return [[args[0], args[1]], [args[0] + args[2], args[1] + args[3]]];
  if (PATH.has(op)) return Array.from({ length: args.length >> 1 }, (_, i) => [args[2 * i], args[2 * i + 1]]);
  if (op === 'BI') return [[0, 0], [1, 0], [0, 1], [1, 1]];
  if (op !== 'Do') return [];
  const x = pdf.get(pdf.get(stream.resources.get('XObject'))?.get(args[0]?.name));
  if (!(x instanceof Stream)) return [];
  if (pdf.get(x.dict.get('Subtype'))?.name === 'Image') return [[0, 0], [1, 0], [0, 1], [1, 1]];
  const [a, b, c, d] = (pdf.get(x.dict.get('BBox')) || [0, 0, 0, 0]).map((v) => pdf.get(v));
  const m = (pdf.get(x.dict.get('Matrix')) || [1, 0, 0, 1, 0, 0]).map((v) => pdf.get(v));
  return (pointsDrawn(pdf, x, [a, b, c, d]) || [[a, b], [c, b], [a, d], [c, d]]).map(([p, q]) => multiply([1, 0, 0, 1, p, q], m).slice(4));
}

/** Widens a piece's `box` to hold the origin of a matrix. */
function extend(piece, m) {
  const [x, y] = [m[4], m[5]];
  const b = piece.box ??= [x, y, x, y];
  piece.box = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
}

/**
 * Goes through one stream with its pieces. Sets on a piece `stream`, `order`,
 * `text`, `space` (a blank before it, `behind` what is drawn between) and its place; on a show operator
 * `owners`: for each part of its array the piece of every byte, null for a
 * number, and `at` and `line`, the text matrices it starts with; on a drawing
 * operator `owner`; on what is drawn `shapes`: [{ path: [{ op, points }], op,
 * colour, width, dashes }], `op` the operator that draws it. `keepsWords`: whether
 * what the file's own marks say about the text comes from the author.
 */
function walk(pdf, stream, state, fonts, counter, keepsWords) {
  const { pieces } = stream;
  let i = 0;
  let glyph = null;
  let last = null;
  let space = false;
  /** Whether LuaTeX tells of the blank that it is one between words. */
  let isTyped = false;
  /** What is drawn behind a blank. */
  let drawn = [];
  const advance = (offset) => {
    for (; i < pieces.length && pieces[i].offset <= offset; i++) {
      const p = pieces[i];
      if (p.kind === 'S') { space = true; isTyped = p.arg === 1; drawn = []; continue; }
      if (p.kind === 'L') continue;
      p.stream = stream;
      p.order = counter.n++;
      last = p;
      if (isText(p)) { glyph = p; p.text = ''; p.space = space; if (drawn.length) p.behind = drawn; if (space && isTyped) p.isTyped = true; space = false; drawn = []; } else if (space) drawn.push(p);
    }
  };

  /** What the author has said some text reads as, for each mark open. */
  const said = [];
  const wordsOfMark = ({ op, args }) => {
    if (op !== 'BDC' || !keepsWords) return null;
    const properties = pdf.get(args[1]?.name === undefined ? args[1] : pdf.get(stream.resources.get('Properties'))?.get(args[1].name));
    const words = properties instanceof Map && pdf.get(properties.get('ActualText'));
    if (!(words instanceof Str)) return null;
    const text = textOfString(words);
    // a formula's source is no reading of it
    return text.includes('\\') ? null : { text };
  };

  const show = (o) => {
    const { font } = state;
    const step = font?.twoBytes ? 2 : 1;
    const parts = o.op === 'TJ' ? o.args[0] : [o.args[o.args.length - 1]];
    const all = [];
    o.at = state.text;
    o.line = state.line;
    for (const x of parts) {
      if (!(x instanceof Str)) {
        if (typeof x === 'number') state.move(-x / 1000 * state.size);
        all.push(null);
        continue;
      }
      const owners = new Array(x.length); // there is one for every few letters: no room to grow
      for (let k = 0; k < x.length; k += step) {
        advance(x.places ? x.places[k] : o.from);
        const code = step === 2 ? x.at(k) * 256 + (x.at(k + 1) || 0) : x.at(k);
        for (let n = 0; n < step; n++) owners[k + n] = glyph;
        font?.used.add(code);
        if (font && !code) font.onPage = true;
        const words = said.find(Boolean);
        if (words && glyph) glyph.reads ??= words;
        const text = font ? fonts.meaning(font, code) : undefined;
        // a virtual font's accent before or after its letter: the letter's place counts
        const letter = isAccent(glyph?.text) && /^\p{L}$/u.test(text);
        const mark = isAccent(text) && /^\p{L}$/u.test(glyph?.text);
        // the code in the PDF, another than TeX's where a virtual font draws the character; none of two
        if (glyph) glyph.pdfCode = glyph.pdfCode === undefined ? code : null;
        if (glyph && (glyph.x === undefined || letter)) { setStart(glyph, state.matrix(), state.size, font); glyph.frame = state.page; }
        // the fill a sign is painted in: kept only when it is not plain black, so a coloured mark in a table can be told apart (keys.js, finish.js)
        if (glyph && glyph.ink === undefined && state.fill && Math.max(state.fill[0], state.fill[1], state.fill[2]) > 0) glyph.ink = state.fill;
        if (glyph) {
          if (text === undefined) glyph.unknown = code;
          else glyph.text += text;
          if (code === 0 && step === 2) glyph.empty = true;
        }
        state.move(font ? font.width(code) * state.size + state.spacing : 0);
        if (glyph && !mark) setEnd(glyph, state.matrix());
      }
      x.places = null; // one number a byte, and nobody asks again
      all.push(owners);
    }
    o.owners = all.slice();
  };

  let path = [];
  for (const o of stream.operators) {
    if (o.op === 'Tj' || o.op === 'TJ' || o.op === "'" || o.op === '"') show(o);
    else if (PATH.has(o.op) || PAINT.has(o.op) || DRAW.has(o.op)) {
      advance(o.from);
      o.owner = last;
      if (last && o.op === 'Do') last.drawn = pdf.get(pdf.get(stream.resources.get('XObject'))?.get(o.args[0]?.name));
      const corners = cornersOf(pdf, stream, o).map(([x, y]) => multiply([1, 0, 0, 1, x, y], state.page));
      if (PATH.has(o.op)) { if (path.length < MOST_PARTS) path.push({ op: o.op, points: corners.map((m) => [m[4], m[5]]) }); }
      else if (last && !isText(last)) {
        const isStroke = /^[sS]$/.test(o.op);
        last.shapes ??= [];
        if (last.shapes.length < MOST_PARTS) last.shapes.push(PAINT.has(o.op) ? { path, op: o.op, colour: isStroke ? state.stroke : state.fill, width: state.width, dashes: isStroke ? state.dashes : [] } : { path: [] });
      }
      if (!PATH.has(o.op)) path = [];
      if (last) for (const m of corners) extend(last, m);
    } else if (o.op === 'BDC' || o.op === 'BMC') said.push(wordsOfMark(o));
    else if (o.op === 'EMC') said.pop();
    else { state.apply(o); if (o.op === 'n') path = []; }
  }
  advance(Infinity);
}

const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

/** Files whose words TeX sets as text, and what it wrote itself. Others, as mill.py, are read by \lstinputlisting and its like. */
const TEX_FILE = /(^|\/)[^./]*$|\.(tex|ltx|latex|sty|cls|clo|cfg|def|fd|ldf|bbl|bib|tikz|pgf|pdf_tex|eps_tex|aux|toc|lof|lot|loa|lol|out|ind|gls|acr|nls|txt|md|inp|lyx|dtx|vrb|[mps]tc\d*|brf)$|^\.aldine-out\/(?!.*\.listing$)/i;

/** Whether a character stands in a listing of listings, which gives every letter a cell of its own: gaps say little there. Its caption is set before the first line of code is read, and has no cells. */
function inCells(piece, { at, events }) {
  let n = at[piece.moment];
  while (n && !(n.kind === 'V' && n.text === 'lstlisting')) n = n.up;
  return !!n && !(piece.file === events[n.from + 1]?.file && piece.line <= events[n.from + 1].line);
}

/** Whether a gap of a thin space between two characters parts words: 5\,mg, 28\,(29 %), e.g.\,to, p.\,4; not the thousands of 1\,000. */
const isThinSpace = (a, b) => (/[\d%]$/.test(a) && /^[\p{L}(%‰±°µ<]/u.test(b)) || (/\.$/.test(a) && /^[\p{L}\d]/u.test(b));

const ALPHABETIC = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]$/u;
const between = (a, b) => (b.x - (a.x2 ?? b.x)) / Math.max(a.size, b.size);
/** Whether two characters stand on one line, close enough for what is one number: 1\,000 or 0.125. */
const isBeside = (a, b) => !!a && !!b && a.y === b.y && between(a, b) > -0.1 && between(a, b) < 0.25;

/** Whether two digits with a thin space between them, `least` wide, are of one number that is set in groups of three. */
function isOneNumber(last, p, rest, least = 0.13) {
  let before = '';
  for (let q = last; q && /^[\d.,]$/.test(q.text); q = isBeside(q.follows, q) ? q.follows : null) before = (q.follows && isBeside(q.follows, q) && between(q.follows, q) > least ? ' ' : '') + q.text + before;
  let after = 0;
  for (let q = p, i = 0; q && /^\d$/.test(q.text); i++) { after++; const beside = rest.filter(isText)[i]; q = isBeside(q, beside) && between(q, beside) < 0.1 ? beside : null; }
  return (after === 3 && /^\s*[1-9]\d{0,2}(?: \d{3})*$/.test(before)) || (after < 4 && /[.,]\d{3}(?: \d{3})*$/.test(before));
}

/**
 * Whether a gap of a thin space between two letters, or before a digit, parts
 * them where nothing around is spread: mA\,cm, Table\,3, boat@0\,1.36. Digits in
 * threes are one number, 12\,449 and 0.123\,45.
 */
function isTypedGap(last, p, rest) {
  // a sixth of a quad, which small fonts have wider: up\kern2pt right is one word
  if (last.y !== p.y || between(last, p) < 0.155 || between(last, p) > (p.size > 8.5 ? 0.176 : p.size > 6.5 ? 0.195 : 0.235)) return false;
  const next = rest.find((q) => isText(q) && q.y !== undefined);
  if (ALPHABETIC.test(last.text) && (ALPHABETIC.test(p.text) || /^\d$/.test(p.text))) {
    const isClose = (a, b) => !a || !b || a.y !== b.y || Math.abs(between(a, b)) < 0.1 || between(a, b) > 0.25;
    // the blanks around Sec.~I\,A are nearly as narrow as this gap in a tight line
    return last.font === p.font && (!!last.space || isClose(last.follows, last)) && (!!next?.space || isClose(p, next));
  }
  return /^\d$/.test(last.text) && /^\d$/.test(p.text) && !isOneNumber(last, p, rest);
}

/** H\,\textsc{i} and Fe\,\textsc{xv}: an element and how far it is ionised, two words. */
function isIonised(last, next, inFormula) {
  const end = next.findIndex((p, k) => k && (p.font !== next[0].font || p.space || !/^[ivx]$/i.test(p.text)));
  const stage = next.slice(0, end < 0 ? undefined : end).map((p) => p.text).join('');
  const before = last.follows && last.follows.font === last.font && !last.space ? last.follows : null;
  const element = (before && /^\p{L}$/u.test(before.text) ? before.text : '') + last.text;
  return /^(ix|iv|v?i{0,3}|x{1,2}(ix|iv|v?i{0,3}))$/i.test(stage) && !/^\p{L}$/u.test(next[end]?.space === false && next[end].font === next[0].font ? next[end].text : '') && (/^(H|He|C|N|O|Ne|Na|Mg|Al|Si|S|Cl|Ar|K|Ca|Ti|Cr|Mn|Fe|Co|Ni|Zn|Sr|Ba)$/.test(element) || (stage && !inFormula && /^(H|He|Li|Be|B|C|N|O|F|Ne|Na|Mg|Al|Si|P|S|Cl|Ar|K|Ca|Sc|Ti|V|Cr|Mn|Fe|Co|Ni|Cu|Zn|Ga|Ge|As|Se|Br|Kr|Rb|Sr|Y|Zr|Nb|Mo|Tc|Ru|Rh|Pd|Ag|Cd|In|Sn|Sb|Te|I|Xe|Cs|Ba|La|Ce|Pr|Nd|Sm|Eu|Gd|Tb|Dy|Ho|Er|Tm|Yb|Lu|Hf|Ta|W|Re|Os|Ir|Pt|Au|Hg|Tl|Pb|Bi|Th|U)$/.test(element)));
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3001-\u303f\uff01-\uff60]/u;
/** The moments within a formula, also behind one in another: siunitx measures its brackets before it sets the first number. */
function momentsInFormulas(events) {
  const within = new Set();
  let depth = 0;
  events.forEach((event, moment) => {
    if (event?.code === 'M') depth++;
    else if (event?.code !== 'm') return;
    else if (depth) depth--;
    if (depth) within.add(moment);
  });
  return within;
}

/** Whether one of two characters is small and stands high beside the other, as 10\textsuperscript{\textsuperscript{-3}} sets it, higher than most lines are apart. */
function isRaisedTwice(a, b) {
  if (a.size === b.size) return false;
  const [large, small] = a.size > b.size ? [a, b] : [b, a];
  if (small.size >= 0.75 * large.size || !/^[-−–\d]$/.test(small.text)) return false;
  const [up, gap] = [small.y - large.y, a.x2 === undefined ? Infinity : (b.x - a.x2) / large.size];
  return up > 0.6 * large.size && up < 0.9 * large.size && gap > -0.1 && gap < (small === a ? 0.6 : 0.12);
}

/**
 * Decides from the places where words end; the record's own spaces hold in
 * between, in a listing's cells wherever the gap is not very wide.
 */
function findBlanks(pieces, isInFormula) {
  const isUnknown = (p) => p.isLost || p.isAdopted || p.moment < 0;
  let last = null;
  let lead = true; // whether these letters of one size begin a line or stand behind a blank
  for (const [i, p] of pieces.entries()) {
    if (!isText(p) || p.y === undefined || p.running) continue;
    // a mark stands over or under the letter before it, whose end counts; the ones of math come before their sign
    p.follows = last;
    if (last && /^(?![\u0338\u20d0-\u20ff])\p{Mn}/u.test(p.text)) { p.space = false; continue; }
    // from right to left, and where the direction changes, the record alone tells
    if (last && !((RIGHT_TO_LEFT.test(p.reads?.text ?? p.text) || RIGHT_TO_LEFT.test(last.reads?.text ?? last.text)) && Math.abs(p.y - last.y) < 0.2 * p.size)) {
      const size = Math.max(p.size, last.size);
      if (last.soft) p.space = false;
      else if (isRaisedTwice(last, p) && ![last, p].some((q) => isInFormula(q.moment))) p.space = (p.x - last.x2) / size > 0.2;
      else if (Math.abs(p.y - last.y) > 0.6 * size) { p.newline = true; p.space = !goesOn(last, pieces.slice(i, i + 8).filter(isText)); } else if (Math.abs(p.y - last.y) < 0.2 * p.size) {
        const gap = (p.x - (last.x2 ?? p.x)) / size;
        if (p.cell && last.cell) p.space ||= gap > 1;
        // for a character without a place in the record no blank is told either; the source tells whether a gap was typed
        else if (gap < 1.2 && CJK.test(p.text) && CJK.test(last.text)) { p.isGap = p.space && gap > 0.15 && !isUnknown(p) && !isUnknown(last); p.space = false; }
        else if (gap > (isUnknown(p) || isUnknown(last) ? 0.15 : 0.25) || (gap > 0.13 && (isThinSpace(last.text, p.text) || (!p.cell && isTypedGap(last, p, pieces.slice(i + 1, i + 12)))))) p.space = true;
        else if (gap < 0.1 && gap > -1) p.space = false;
        // 0.001\,70 as siunitx groups it, with a blank of its own: heard as two numbers. In a formula no blank parts words, and in a tight line that of "class 3 100" is as narrow; the \, of a formula in Times is a ninth of a quad
        else if (p.space && p.moment === last.moment && isInFormula(p.moment) && gap < 0.2 && last.y === p.y && last.font === p.font && /^\d$/.test(last.text) && /^\d$/.test(p.text) && isOneNumber(last, p, pieces.slice(i + 1, i + 12), 0.1)) p.space = false;
        // 3\,m is no 3m, which some say as three million
        else if (gap > 0.12 && /^\d$/.test(last.text) && /^[\p{L}°%‰]/u.test(p.text)) p.space = true;
        else if (gap > 0.12 && isIonised(last, pieces.slice(i, i + 8).filter(isText), isInFormula(p.moment))) p.space = true;
      }
      // a raised word and what follows it: the box around it is no blank, but behind the mark a line begins with, as an affiliation's
      else if (p.size !== last.size && !p.cell && !(lead && last.size < p.size && /^\p{L}/u.test(p.text)) && p.x - last.x2 < 0.1 * size && p.x - last.x2 > -size) p.space = false;
      // the mark of an affiliation in the middle of its line, right before its name; 13 before C is none, nor 18 before FDG
      else if (lead && last.size < 0.85 * p.size && last.y > p.y + 0.2 * p.size && Math.abs(p.x - last.x2) < 0.1 * size && !p.cell
        && (/\d/.test(last.text) && /\d/.test(last.follows?.text ?? '') && last.follows.size === last.size && !last.space ? /^\p{Lu}\p{Ll}\p{L}/u : /^\p{Lu}\p{L}{2}/u).test(pieces.slice(i, i + 4).filter((q) => isText(q) && q.size === p.size && (q === p || !q.space)).map((q) => q.text).join(''))) p.space = true;
      // ²6127 Hill Lab: nobody raises the first digit of a number
      if (!p.newline && /^\d$/.test(p.text) && /^\d$/.test(last.text) && last.size < 0.85 * p.size && last.y > p.y + 0.2 * p.size && (last.newline || !last.follows)) p.space = true;
      // 3\nicefrac{3}{4}: the fraction begins with a small raised digit
      if (!p.newline && /^\d$/.test(p.text) && /^\d$/.test(last.text) && p.size < 0.85 * last.size && p.y > last.y + 0.2 * last.size && /^\d*[/⁄]/.test(pieces.slice(i, i + 8).filter(isText).map((q) => q.text).join(''))) p.space = true;
      // a number set at the far end of the line before its words, or much larger than they are
      if (!p.newline && !last.soft && (p.x - last.x2 < -3 * size || (last.size > 2 * p.size && /\d$/.test(last.text) && /^\p{L}/u.test(p.text)))) p.space = true;
    }
    lead = !last || p.newline || (p.size === last.size ? lead : p.space);
    last = p;
  }
}

/** How many letters a word set with wide gaps has at least; fewer when the gaps are too small for blanks. */
const MIN_SPACED = 4;
const MIN_CLOSE = 3;
const LETTER = /^\p{L}$/u;
/** What a word may have beside letters: left-hand, 3–7. */
const IN_WORD = /^[\p{L}\p{N}\p{Pd}/’']$/u;

/** Takes the blanks out of words whose letters stand apart, as soul's \so sets them: they are words, not letters to be spelled. */
function joinSpaced(pieces) {
  const text = pieces.filter((p) => isText(p) && p.y !== undefined && !p.running);
  const gap = (i) => (text[i].x - text[i - 1].x2) / text[i].size;
  const goesWith = (i) => {
    const [a, b] = [text[i - 1], text[i]];
    return b.space && !b.newline && !b.cell && b.font === a.font && b.y === a.y && IN_WORD.test(b.text) && gap(i) < 1.5;
  };
  // \ul in \textls: no blank is as narrow as the gap between two letters of the same word
  for (let i = 1; i < text.length; i++) {
    const isInLine = (n) => !!text[n] && n > 0 && !text[n].newline && text[n].y === text[i].y && text[n].font === text[i].font && text[n].font === text[n - 1].font && LETTER.test(text[n].text) && LETTER.test(text[n - 1].text);
    if (text[i].space && !text[i].cell && !text[i].isTyped && isInLine(i) && [i - 1, i + 1].some((n) => isInLine(n) && !text[n].space && gap(n) > 0.15 && gap(i) < gap(n) + 0.02)) text[i].space = false;
  }
  for (let from = 0; from < text.length; from++) {
    const begins = !from || text[from].space || text[from].newline || !IN_WORD.test(text[from - 1].text);
    if (!LETTER.test(text[from].text) || text[from].cell) continue;
    let to = from + 1;
    while (to < text.length && goesWith(to)) to++;
    // the last one found begins a word of the usual kind
    if (text[to] && !text[to].space && !text[to].newline && /^[\p{L}\p{N}\p{Pd}]/u.test(text[to].text)) to--;
    const run = text.slice(from, to);
    const isOne = run.every((p) => p.place === run[0].place && p.file === run[0].file);
    // behind letters that stand close only a long one goes on: {sch}lafen
    if (!begins && !(isOne && run.length > MIN_SPACED)) continue;
    // single letters with a blank typed between any two are no word: p t k f s
    if (run.length > 1 && run.every((p, i) => !i || p.isTyped || (p.file === run[i - 1].file && p.line === run[i - 1].line && p.place - run[i - 1].place === 2))) { from = to - 1; continue; }
    // {C B B C G} is a set, whose letters stand for themselves
    if (from && !text[from].space && text[from - 1].text === '{' && text[to]?.text === '}' && !text[to].space) { from = to - 1; continue; }
    const isClose = isOne && run.length > 1 && run.every((p, i) => !i || gap(from + i) < 0.3);
    if (run.length < (isClose ? MIN_CLOSE : MIN_SPACED) || run.filter((p) => LETTER.test(p.text)).length < 0.5 * run.length) { from = Math.max(from, to - 1); continue; }
    const gaps = run.slice(1).map((_, i) => gap(from + 1 + i));
    const usual = gaps.toSorted((a, b) => a - b)[gaps.length >> 2];
    const isWide = (g) => g > 1.4 * usual;
    const around = [from, to].some((i) => i > 0 && text[i] && !text[i].newline && text[i].y === run[0].y && isWide(gap(i)));
    // letters typed one by one have the blanks of any words around them
    if (around || gaps.some(isWide) || isClose || (run.length > MIN_SPACED && isOne)) {
      // a number and its unit are two words
      const isMixed = (a, b) => (LETTER.test(a.text) && /\p{N}/u.test(b.text)) || (/\p{N}/u.test(a.text) && LETTER.test(b.text));
      run.slice(1).forEach((p, i) => { if (!isWide(gaps[i]) && !isMixed(run[i], p)) p.space = false; });
    }
    from = to - 1;
  }
}

/** Whether a character stands in a formula. */
function inFormula(piece, at) {
  for (let n = at[piece.moment]; n && !'PCI'.includes(n.kind); n = n.up) if ('MDQ'.includes(n.kind)) return true;
  return false;
}

/**
 * Words with a gap between all their letters, by \so or \textls: readers that go by
 * gaps would spell them, so the word is said as one (`reads`), and `apart` has
 * the marks set it as a listing's cells.
 */
function holdTogether(pieces, at) {
  // a letter in each of several narrow columns is no word
  const cellOf = (p) => { let n = at[p.moment]; while (n && n.kind !== 'C') n = n.up; return n; };
  let word = [];
  const end = () => {
    const gaps = word.slice(1).filter((p, i) => p.x - word[i].x2 > 0.15 * p.size).length;
    // a line of Chinese is stretched between all its characters
    if (gaps > (word.at(-1)?.soft ? 0 : 1) && !word.some((p) => CJK.test(p.text)) && word.some((p) => /^\p{L}/u.test(p.text)) && gaps > 0.5 * (word.length - 1) && !word.some((p) => p.reads || inFormula(p, at))) {
      const reads = { text: word.map((p) => (p.soft ? '' : p.text)).join('') };
      for (const p of word) Object.assign(p, { reads, apart: true });
    }
    word = [];
  };
  for (const p of pieces) {
    if (!isText(p) || p.y === undefined || p.running) continue;
    if (p.space || p.newline || p.cell || (word.length && (p.y !== word[0].y || (p.moment !== word.at(-1).moment && cellOf(p) !== cellOf(word.at(-1)))))) end();
    if (!p.cell) word.push(p);
    if (p.soft) end();
  }
  end();
}

/** Signs that TeX sets one after the other to fill a line or to draw one: \\dotfill, \\dingfill, the waves and strokes of package ulem. */
const SIGN = /^[^\p{L}\p{N}\s]*$/u;
const MIN_FILLING = 4;

/**
 * Marks as `running` what fills a gap or draws a line under or through words
 * with signs: one sign again and again from one place, with room between or
 * over the words.
 */
function findFillings(streams, at) {
  const cellOf = (p) => { let n = at[p.moment]; while (n && n.kind !== 'C') n = n.up; return n || null; };
  // signs in cells have one place too where the table stands in an argument
  const same = (a, b) => a.font === b.font && a.code === b.code && a.place === b.place && a.file === b.file && Math.abs(a.y - b.y) < 0.01 * a.size && cellOf(a) === cellOf(b);
  const key = (p) => `${p.font} ${p.code}`;
  /** Signs that have drawn a line somewhere: one under a short word is made of one or two. */
  const drawing = new Set();
  /** Moments at which one was drawn. */
  const drawn = new Set();
  const runs = [];
  for (const { pieces } of streams) {
    const text = pieces.filter((p) => isText(p) && p.x !== undefined);
    const lines = Map.groupBy(text, (p) => Math.round(p.y));
    const letters = (p) => Array.from({ length: Math.ceil(0.7 * p.size) + 2 }, (_, k) => lines.get(Math.round(p.y) - 1 + k) || []).flat();
    const isOver = (p) => { const middle = (p.x + p.x2) / 2; return letters(p).some((q) => q.code !== p.code && /^[\p{L}\p{N}]/u.test(q.text) && q.x < middle && q.x2 > middle); };
    for (let i = 0; i < text.length;) {
      if (!SIGN.test(text[i].text)) { i++; continue; }
      let to = i + 1;
      while (to < text.length && same(text[to - 1], text[to]) && text[to].x > text[to - 1].x) to++;
      const run = text.slice(i, to);
      const before = text[i - 1];
      i = to;
      // the full stop of what stands before the dots
      if (run.length > 1 && before && Math.abs(before.y - run[0].y) < 0.1 && Math.abs(run[0].x - before.x2) < 0.05 * run[0].size && run[1].x - run[0].x2 > 0.05 * run[0].size) run.shift();
      const [p, next] = run;
      if (p.cell || inFormula(p, at)) continue;
      const over = run.filter(isOver).length;
      const isRegular = run.every((q, k) => !k || Math.abs(q.x - run[k - 1].x - next.x + p.x) < 0.05 * p.size);
      const isDrawn = over > 0.5 * run.length;
      // stars with blanks between them that no line is made of: \grade{* * * *}
      const isTyped = !isDrawn && run.slice(1).some((q) => q.space);
      if (run.length < MIN_FILLING || !isRegular || isTyped || !(isDrawn || next.x - p.x2 > 0.05 * p.size)) { runs.push({ run, over }); continue; }
      for (const q of run) q.running = true;
      if (isDrawn) { drawing.add(key(p)); drawn.add(p.moment); }
    }
  }
  for (const { run, over } of runs) if (drawing.has(key(run[0])) && (over || (drawn.has(run[0].moment) && run.length > 1))) for (const p of run) p.running = true;
}

/** A ligature in what \beginR has turned round bears the place of a later line: with a character of its word beside it, it goes where the text around it is. */
function adoptTurned(pieces, isHebrew) {
  const text = pieces.filter(isText);
  text.forEach((p, i) => {
    const before = text[i - 1];
    if (!isHebrew(p) || !before || p.moment <= before.moment) return;
    let j = i + 1;
    while (text[j] && isHebrew(text[j]) && text[j].moment !== before.moment) j++;
    if (text[j]?.moment === before.moment && (before.font === p.font || text[j].font === p.font)) Object.assign(p, { moment: before.moment, file: before.file, place: before.place, isAdopted: true });
  });
}

/**
 * Hebrew that pdfTeX has set from right to left stands in the page from left
 * to right: the letters of a line change places, with the blanks between
 * them. The font's character for the end of a word is none.
 */
function turnHebrew(pieces, isHebrew) {
  const all = pieces.filter((p) => isText(p) && p.x !== undefined);
  for (let i = 0; i < all.length; i++) {
    let to = i;
    while (isHebrew(all[to]) && !all[to].reads && (to === i || (all[to].moment === all[i].moment && Math.abs(all[to].y - all[i].y) < 0.1 && all[to].x >= all[to - 1].x - 0.1 * all[to].size))) to++;
    if (to === i) continue;
    const run = all.slice(i, to);
    // the blank before a word may stand before its end, which is no character
    let text = '';
    let isApart = false;
    run.forEach((p, k) => {
      isApart ||= k > 0 && !!p.space;
      if (p.code === END_OF_WORD) { delete p.unknown; return; }
      text = p.text + (isApart && text ? ' ' : '') + text;
      isApart = false;
    });
    const reads = { text: text.normalize('NFC') };
    run.forEach((p, k) => { p.text = k ? '' : reads.text; p.space &&= !k; p.reads = reads; p.isTurned = true; });
    i = to - 1;
  }
}

/** A letter smaller than this, in points, is not seen. */
const NO_SIZE = 0.01;

/** Gives a character the engine side could not place (moment -1) to its neighbours when both are of one moment. */
function adopt(pieces) {
  const text = pieces.filter(isText);
  text.forEach((p, i) => {
    if (p.moment >= 0) return;
    const before = text[i - 1];
    let j = i + 1;
    while (text[j]?.moment < 0) j++;
    if (before && before.moment >= 0 && before.moment === text[j]?.moment) Object.assign(p, { moment: before.moment, file: before.file, place: before.place, isAdopted: true });
  });
}

/** The code of what package cjhebrew sets behind each word. */
const END_OF_WORD = 33;

/** The comma below a letter; Unicode's Latvian letters have it as a cedilla. */
const comma = (letter) => (/[ST]/i.test(letter) ? '\u0326' : /[GKLNR]/i.test(letter) ? '\u0327' : undefined);
const isAccent = (c) => c === ',' || !!ON_LETTER[c];
/** A character Unicode leaves to each font. */
const PRIVATE = /^[\ue000-\uf8ff]$/;
/**
 * What an accent says to readers that take the characters one by one and find
 * blanks by the gaps: with no character at all, or one of no width, they lose
 * their place on the line.
 */
const NO_LETTER = ' ';
const BELOW = {
  '.': '\u0323', '¯': '\u0331', '-': '\u0331', 'ˆ': '\u032d', '˜': '\u0330', '¨': '\u0324', '˚': '\u0325', 'ˇ': '\u032c', '˙': '\u0323', '\u0311': '\u032f', 'ˈ': '\u0329',
  ...Object.fromEntries([...'\u0318\u0319\u031c\u031d\u031e\u031f\u032a\u032b\u0339\u033a\u033b\u033c\u035c'].map((c) => [c, c])),
};
/** Marks of phonetic fonts over a letter. */
const ABOVE = /^[\u030f\u0311\u033d\u0361]$/;

/** Gives the text the record has for some characters together to the first of them. */
function readTogether(pieces) {
  // small capitals draw the ﬁ of VERIFICATION as F and I, and so it is read
  for (const group of Map.groupBy(pieces.filter((p) => p.reads && /^f[fil]{1,2}$/.test(p.reads.text)), (p) => p.reads).values()) {
    if (group.map((p) => p.text).join('') === group[0].reads.text.toUpperCase()) for (const p of group) delete p.reads;
  }
  let last = null;
  for (const p of pieces) {
    if (!p.reads) continue;
    if (p.reads !== last) { p.text = p.reads.text; last = p.reads; } else { p.text = ''; p.space = false; }
    delete p.unknown;
  }
}

/** Letters: what is said between quotation marks is no longer. */
const LONGEST_QUOTED = 600;

/** Makes an accent drawn over or under a letter one character with it: `reads` on both, { text }. */
function joinAccents(pieces) {
  const text = pieces.filter((p) => isText(p) && p.x !== undefined);
  const over = (a, b) => {
    // the full stop below the raised mark of a note is no dot of its letter
    if (a.text === '.' && b && b.size < 0.85 * a.size) return false;
    if (!b || a.reads || b.reads || !/^\p{L}$/u.test(b.text) || ON_LETTER[b.text] || Math.abs(a.y - b.y) > 0.85 * b.size) return false;
    const middle = (a.x + a.x2) / 2;
    return middle > b.x - 0.1 * b.size && middle < b.x2 + 0.1 * b.size && a.x < b.x2 && b.x < a.x2;
  };
  text.forEach((p, i) => {
    // one character for TeX that its virtual font draws from two
    const [a, b, more] = p.text;
    const [letter, own] = b && !more ? (isAccent(a) ? [b, a] : [a, b]) : [];
    const drawn = isAccent(own) && /^\p{L}$/u.test(letter) && !p.reads && (ON_LETTER[own] || comma(letter));
    if (drawn) {
      p.text = ((DOTLESS[letter] || letter) + drawn).normalize('NFC');
      p.reads = { text: p.text };
      p.as = letter === b ? [NO_LETTER, p.text] : [p.text, NO_LETTER];
      return;
    }
    // the virtual fonts ae draw the ł of T1 from the two characters of Knuth's
    if (p.unknown === 32 && /^[lL]$/.test(p.text) && !p.reads) {
      p.text = p.text === 'l' ? 'ł' : 'Ł';
      p.reads = { text: p.text };
      delete p.unknown;
      return;
    }
    // Knuth's fonts have the stroke of ł as a character of its own
    if (p.text === '\u0337' && /^[lL]$/.test(text[i + 1]?.text) && !text[i + 1].reads) {
      const l = text[i + 1];
      const whole = l.text === 'l' ? 'ł' : 'Ł';
      p.reads = l.reads = { text: whole };
      p.text = whole;
      l.text = '';
      l.space = false;
      return;
    }
    const [before, beside] = [text[i - 1], text[i + 1]];
    // \glqq of babel: the closing quotes, set as low as a comma
    if (/^[”’]$/.test(p.text) && !p.reads && /^[\p{L}\p{N}]/u.test(beside?.text || '') && (!beside.space || beside.x - p.x2 < 0.05 * p.size) && beside.size > 0.9 * p.size && beside.y - p.y > 0.3 * p.size && beside.y - p.y < 0.8 * p.size && Math.abs(beside.x - p.x2) < 0.3 * p.size) {
      p.text = p.text === '”' ? '„' : '‚';
      p.reads = { text: p.text };
      // csquotes has a blank of no width there
      beside.space = false;
      return;
    }
    // ,,rund`` as many type it, which an old font leaves two commas
    if (p.text === ',' && beside?.text === ',' && !p.reads && !beside.space && beside.y === p.y && (!before || p.space || p.newline || before.text === '(') && /^\p{L}/u.test(text[i + 2]?.text || '') && !text[i + 2].space && text.slice(i + 3, i + LONGEST_QUOTED).some((q) => /^[“”]$/.test(q.text))) {
      p.reads = beside.reads = { text: '„' };
      p.text = p.as = '„';
      beside.text = '';
      beside.as = NO_LETTER;
      return;
    }
    const join = (letter, whole) => {
      letter.reads = p.reads = { text: whole };
      letter.text = letter.as = whole;
      p.as = NO_LETTER;
      p.text = '';
    };
    // the caron of Ľ, ľ, ď and ť is an apostrophe, in a virtual font under the code of the letter
    if (/^[’']$/.test(p.text) && /^[Lldt]$/.test(before?.text) && !before.reads && before.code === p.code && before.font === p.font && before.moment === p.moment) {
      join(before, `${before.text}\u030c`.normalize('NFC'));
      p.space = false;
      return;
    }
    // \v{C} of a font without the letter may stand beside it, not over it
    if (/^[ˇ˘˝]$/.test(p.text) && !p.reads && beside && !beside.reads && !beside.space && /^\p{L}$/u.test(beside.text) && Math.abs(beside.x - p.x2) < 0.05 * p.size && Math.abs(beside.y - p.y) < 0.1 * p.size) {
      const whole = (beside.text + ON_LETTER[p.text]).normalize('NFC');
      if ([...whole].length === 1) { join(beside, whole); return; }
    }
    const above = ON_LETTER[p.text] || (ABOVE.test(p.text) && p.text);
    const below = BELOW[p.text] || p.text === ',';
    if (!above && !below) return;
    const base = [text[i + 1], text[i - 1]].find((b) => over(p, b));
    if (!base) {
      // \~{} is how people type the tilde of an address
      if (p.text === '˜' && text[i - 1]?.text === '/' && !p.space) { p.text = '~'; p.reads = { text: '~' }; }
      return;
    }
    const mark = below && (p.y < base.y - 0.1 * base.size || below === p.text) ? (p.text === ',' ? comma(base.text) : below) : above;
    if (!mark) return;
    const whole = ((DOTLESS[base.text] || base.text) + mark).normalize('NFC');
    const [first, second] = base === text[i + 1] ? [p, base] : [base, p];
    first.reads = second.reads = { text: whole };
    // some readers take the characters as they are: the letter is all of it, the accent nothing
    base.as = whole;
    p.as = NO_LETTER;
    first.text = whole;
    second.text = '';
    // what follows was measured from the accent, and so was the accent itself where it stands far from the line
    const at = text.indexOf(first);
    const last = text[at - 1];
    if (first === p && last && Math.abs(last.y - base.y) < 0.2 * base.size) {
      // the letter of Ç ends behind its cedilla
      const end = last.reads && text[at - 2]?.reads === last.reads ? Math.max(last.x2, text[at - 2].x2) : last.x2;
      const gap = (Math.min(p.x, base.x) - end) / base.size;
      if (p.newline) { p.newline = false; p.space = gap > 0.25; } else if (p.space && gap < 0.1) p.space = false;
      // the accent of a capital begins far behind the letter before it
      if (!p.space && gap < 0.1 && p.x - end > 0.03 * Math.min(p.size, base.size)) p.back = (p.x - base.x) / p.size;
    }
    if (second.newline) second.space = second.newline = false;
    const next = text[at + 2];
    if (next?.newline && Math.abs(next.y - base.y) < 0.2 * next.size) {
      next.newline = false;
      next.space = next.x - Math.max(p.x2, base.x2) > 0.25 * next.size;
    } else if (next?.space && !next.newline && second === p && Math.abs(next.y - base.y) < 0.2 * next.size && next.x - base.x2 < 0.1 * next.size) next.space = false;
  });
}

const TONE_STEM = 191;
/** The height of the pole beside a tone, a quarter of which is from one level to the next, for a font of size 1. */
const TONE_POLE = 0.694;
const TONES = ['˩˨˧˦˥', '꜖꜕꜔꜓꜒'];
/** The levels a stroke of a phonetic font goes through beside the pole, which begins at the lowest one: 128 is level, the next four fall, four more rise; the same again shorter. */
function levelsOf(code, lowest) {
  if (!(code >= 128 && code < 146)) return null;
  const n = (code - 128) % 9;
  if (!n) return [lowest];
  return n < 5 ? [lowest + n, lowest] : [lowest, lowest + n - 4];
}

/** Makes the strokes and the pole that draw a tone one text, as \tone{51} sets them: ˥˩. `isPhonetic`: whether a font is of tipa. */
function joinTones(pieces, isPhonetic) {
  const text = pieces.filter((p) => isText(p) && p.x !== undefined);
  text.forEach((pole, i) => {
    if (pole.code !== TONE_STEM || pole.reads || !isPhonetic(pole.font)) return;
    const strokes = (step) => {
      const out = [];
      for (let k = i + step; text[k] && isPhonetic(text[k].font) && !text[k].reads && Math.abs(text[k].x - pole.x) < pole.size; k += step) {
        const levels = levelsOf(text[k].code, 1 + Math.round((text[k].y - pole.y) / (0.25 * TONE_POLE * pole.size)));
        if (!levels || levels.some((l) => l < 1 || l > 5)) break;
        out.push({ p: text[k], levels });
      }
      return step < 0 ? out.reverse() : out;
    };
    const before = strokes(-1);
    const found = before.length ? before : strokes(1);
    if (!found.length) return;
    const levels = found.flatMap((x) => x.levels).filter((l, k, all) => l !== all[k - 1]);
    const all = before.length ? [...found.map((x) => x.p), pole] : [pole, ...found.map((x) => x.p)];
    const reads = { text: levels.map((l) => TONES[before.length ? 0 : 1][l - 1]).join('') };
    const last = text[text.indexOf(all[0]) - 1];
    for (const p of all) Object.assign(p, { reads, as: NO_LETTER, text: '', newline: p === all[0] && p.newline && !!last && Math.abs(last.y - pole.y) > 0.6 * pole.size });
    Object.assign(all[0], { text: reads.text, as: reads.text });
    for (const p of all.slice(1)) p.space = false;
    if (last && !all[0].newline) all[0].space = !!all[0].isTyped || all[0].x - last.x2 > 0.4 * pole.size;
  });
}

/** Phonetic letters set small and high, as \super sets them, are letters of their own. */
const RAISED = new Map(Object.entries({
  a: 'ᵃ', b: 'ᵇ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', i: 'ⁱ', j: 'ʲ', k: 'ᵏ', l: 'ˡ', m: 'ᵐ', n: 'ⁿ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ', z: 'ᶻ',
  ɑ: 'ᵅ', ɕ: 'ᶝ', ð: 'ᶞ', ə: 'ᵊ', ɛ: 'ᵋ', ɡ: 'ᶢ', ɣ: 'ˠ', ɦ: 'ʱ', ɪ: 'ᶦ', ɥ: 'ᶣ', ɲ: 'ᶮ', ŋ: 'ᵑ', ɔ: 'ᵓ', ɹ: 'ʴ', ʁ: 'ʶ', ʃ: 'ᶴ', ʊ: 'ᶷ', ʋ: 'ᶹ', ʒ: 'ᶾ', ʔ: 'ˀ', ʕ: 'ˤ', β: 'ᵝ', θ: 'ᶿ', χ: 'ᵡ',
}));
function readRaised(pieces, isPhonetic) {
  const text = pieces.filter((p) => isText(p) && p.x !== undefined);
  let below; // the last letter before here that is not raised
  text.forEach((p, i) => {
    const raised = !p.reads && isPhonetic(p.font) && RAISED.get(p.text);
    const isBase = (b) => b && isPhonetic(b.font) && p.size < 0.9 * b.size && p.y > b.y + 0.2 * b.size && p.y < b.y + 0.7 * b.size;
    if (raised && (isBase(below) || isBase(text[i + 1]))) Object.assign(p, { reads: { text: raised }, text: raised, as: raised, raised: true });
    if (!p.raised) below = p;
  });
}

/** Makes a circle drawn around the number or letter before it one character with it, as \textcircled sets it: ①. */
function joinCircles(pieces) {
  const text = pieces.filter((p) => isText(p) && p.x !== undefined);
  text.forEach((circle, i) => {
    if (!CIRCLE.test(circle.text) || circle.reads) return;
    const isInside = (p) => p && !p.reads && p.x > circle.x - 0.1 * circle.size && p.x2 < circle.x2 + 0.1 * circle.size && Math.abs(p.y - circle.y) < 0.5 * circle.size;
    let from = i;
    while (i - from < 2 && isInside(text[from - 1])) from--;
    const inside = text.slice(from, i);
    const whole = circled(inside.map((p) => p.text).join(''));
    if (!whole) return;
    const all = [...inside, circle];
    const reads = { text: whole };
    for (const p of all) Object.assign(p, { reads, as: NO_LETTER, text: '' });
    Object.assign(all[0], { text: whole, as: whole });
    for (const p of all.slice(1)) p.space = false;
    // what follows was measured from the circle, and so was the circle itself
    if (inside[0].newline && text[from - 1] && Math.abs(text[from - 1].y - inside[0].y) < 0.2 * circle.size) inside[0].newline = false;
    const next = text[i + 1];
    if (next && Math.abs(next.y - inside[0].y) < 0.2 * next.size) next.space ||= next.x - circle.x2 > 0.25 * next.size;
  });
}

/** Dashes set one above the other are one sign: the double and triple bonds of mhchem. */
function joinDashes(pieces) {
  let run = [];
  const end = () => {
    if (run.length === 2 || run.length === 3) run.forEach((p, i) => { p.text = i ? '' : ['=', '≡'][run.length - 2]; if (i) p.space = false; p.reads = { text: p.text }; });
    run = [];
  };
  for (const p of pieces) {
    if (!isText(p) || p.x === undefined) continue;
    const [first] = run;
    if (first && p.moment === first.moment && p.font === first.font && p.text === first.text && Math.abs(p.x - first.x) < 0.01 * p.size && Math.abs(p.y - run.at(-1).y) > 0.05 * p.size && Math.abs(p.y - first.y) < 0.5 * p.size) { run.push(p); continue; }
    end();
    if (/^[–−-]$/.test(p.text)) run = [p];
  }
  end();
}

/** What follows a character for the space between words, as LaTeX's own tagging sets them, begins a word, also where another element begins with it. */
function partAtBlanks(pieces) {
  let isBehind = false;
  for (const p of pieces) {
    if (!isText(p) || !p.text) continue;
    const isBlank = /^[ \u00a0]+$/.test(p.text);
    if (isBehind || isBlank) p.space = true;
    isBehind = isBlank;
  }
}

/** « and » of Spanish in the oldest encoding: twice the tip of an arrow of LaTeX's font of signs. */
function joinTips(pieces, isOfSigns) {
  const text = pieces.filter((p) => isText(p) && p.x !== undefined);
  for (let i = 0; i + 1 < text.length; i++) {
    const [p, q] = [text[i], text[i + 1]];
    if (!isOfSigns(p.font) || (p.code !== 40 && p.code !== 41) || q.font !== p.font || q.code !== p.code) continue;
    const reads = { text: p.code === 40 ? '«' : '»' };
    Object.assign(p, { text: reads.text, reads });
    Object.assign(q, { text: '', space: false, reads: { text: '' } });
    delete p.unknown;
    delete q.unknown;
    i++;
  }
}

/** Reads a short rule at the foot of a line, which is how TeX's older fonts draw \_, with the character before it; `underscores`: how far each reaches, from the sign before. */
function joinUnderscores(pieces) {
  /** The box of a rule along the line of the text before it, which a turned page or table sets up or down. */
  const boxes = new Map();
  const isQuarter = (turned) => Math.abs(turned[0]) < 0.02 || Math.abs(turned[1]) < 0.02;
  const along = ([x0, y0, x1, y1], turned) => {
    if (!turned || !isQuarter(turned)) return [x0, y0, x1, y1];
    const [ux, uy] = turned;
    const [a, b, c, d] = [x0 * ux + y0 * uy, x1 * ux + y1 * uy, y0 * ux - x0 * uy, y1 * ux - x1 * uy];
    return [Math.min(a, b), Math.min(c, d), Math.max(a, b), Math.max(c, d)];
  };
  let turned = null;
  for (const p of pieces) { if (isText(p)) turned = p.turned; else if (p.kind === 'R' && p.box) boxes.set(p, turned ? along(p.box, turned) : p.box); }
  let last = null;
  /** Where the underscore just before ends. */
  let after = null;
  /** The rule just before, in case it belongs to what follows. */
  let loose = null;
  const isAtFoot = ([x0, y0, x1, y1], { size, y }) => y1 - y0 < 0.06 * size && x1 - x0 > 0.2 * size && x1 - x0 < 0.7 * size && y0 < y + 0.05 * size && y0 > y - 0.25 * size;
  /** Whether \textvisiblespace stood there: a rule with an end turned up on both sides. */
  let isBlank = false;
  const rules = pieces.filter((p) => boxes.has(p)).map((p) => ({ p, box: boxes.get(p) }));
  const upright = new Set(rules.flatMap(({ p, box }, i) => {
    const [a, b] = [rules[i - 1], rules[i + 1]];
    const isEnd = (q, x) => q && q.box[3] - q.box[1] > 1.5 * (q.box[2] - q.box[0]) && Math.abs((q.box[0] + q.box[2]) / 2 - x) < 1 && Math.abs(q.box[1] - box[1]) < 1;
    return isEnd(a, box[0]) && isEnd(b, box[2]) ? [p] : [];
  }));
  /** Rules that go on without a gap, or a little over each other as ulem has them, or lie close one above the other, are a line under words. */
  const inLine = new Set(rules.flatMap(({ p, box }, i) => { const q = rules[i + 1]; return q && ((q.box[0] - box[2] < 0.1 && q.box[0] - box[2] > -1 && q.box[0] > box[0] && Math.abs(box[1] - q.box[1]) < 0.1) || (Math.abs(box[0] - q.box[0]) < 0.1 && Math.abs(box[2] - q.box[2]) < 0.1 && Math.abs(box[1] - q.box[1]) < 3)) ? [p, q.p] : []; }));
  for (const p of pieces) {
    if (isText(p)) {
      if (after !== null && (p.newline || p.x - after < 0.15 * p.size)) p.space = false;
      if (isBlank) p.space = true;
      isBlank = false;
      // one that begins a word: _first
      const before = loose && (p.turned ? isQuarter(p.turned) && along(loose.box, p.turned) : loose.box);
      if (before && p.x !== undefined && isAtFoot(before, p) && Math.abs(p.x - before[2]) < 0.15 * p.size) {
        loose.isUnderscore = true;
        // the line of an angle lies under its stroke
        const isApart = !last || Math.abs(last.y - p.y) > 0.6 * p.size || before[0] > last.x2 + 0.15 * p.size;
        if (isApart && !p.reads && /^[\p{L}\p{N}]$/u.test(p.text)) { p.text = `_${p.text}`; p.reads = { text: p.text }; }
      }
      after = loose = null;
      if (p.x !== undefined) last = p;
      continue;
    }
    if (p.kind !== 'R' || !p.box || inLine.has(p)) continue;
    loose = p;
    if (!last || (last.turned && !isQuarter(last.turned)) || !/[\p{L}\p{N}_()[\]{<"“:*∗./\\=&?-]$/u.test(last.text)) continue;
    const box = boxes.get(p);
    const [x0, , x1] = box;
    const em = last.size;
    if (!isAtFoot(box, last) || x0 < last.x2 - 0.05 * em || x0 > last.x2 + 0.25 * em) continue;
    if (upright.has(p)) { isBlank = true; continue; }
    loose = null;
    p.isUnderscore = true;
    last.text += '_';
    last.underscores = [...(last.underscores || []), x1 - Math.max(last.x2, after ?? 0)];
    after = x1;
  }
}

/** Marks what was made once and shipped again with the same text, as a table's head on each page: read once. `again`: the others of a character, `first`: the one that is read. */
function findRepeats(byMoment) {
  for (const pieces of byMoment) {
    if (!pieces) continue;
    const byStream = new Map();
    for (const p of pieces) {
      if (!isText(p) || !p.stream.page) continue;
      if (!byStream.has(p.stream)) byStream.set(p.stream, []);
      byStream.get(p.stream).push(p);
    }
    if (byStream.size < 2) continue;
    const seen = new Map();
    for (const group of byStream.values()) {
      const key = group.map((p) => `${p.place},${p.font},${p.code}`).join(' ');
      if (seen.has(key)) group.forEach((p, i) => { p.repeated = true; p.first = seen.get(key)[i]; (seen.get(key)[i].again ??= []).push(p); });
      else seen.set(key, group);
    }
  }
}

/** How many characters back the same one is looked for: a word \pmb sets again has no more. */
const OVERPRINTED = 40;

/** Marks a character drawn again almost on itself, which is how CJK and \pmb make their bold: read once. A letter and its accent have one code where a virtual font draws both. */
function findOverprints(pieces) {
  const last = [];
  for (const p of pieces) {
    if (!isText(p) || p.x === undefined) continue;
    const near = 0.12 * p.size;
    const { code, font, moment, x, y } = p;
    if (last.some((q) => q.code === code && q.font === font && q.moment === moment && Math.abs(q.x - x) < near && Math.abs(q.y - y) < near && !(q.p.reads && p.reads && q.p.text !== p.text))) p.repeated = p.isOverprint = true;
    else if (last.push({ p, code, font, moment, x, y }) > OVERPRINTED) last.shift();
  }
}

/** The innermost node around a moment that is no environment: what its words are part of. */
function partAt(at, moment) {
  let n = at[moment];
  while (n && (n.kind === 'V' || n.kind === 'Y')) n = n.up;
  return n;
}

/**
 * Words of a box that is made in one place and shown in another (\setbox,
 * \copy) get the moment of the words they stand between, to be read there.
 */
function settle(pieces, at) {
  const text = pieces.filter((p) => isText(p) && p.stream.page && p.y !== undefined && p.moment >= 0);
  const shown = [];
  for (const p of text) shown[p.moment] ??= p.order;
  const beside = (a, b) => {
    const size = Math.max(a.size, b.size);
    const gap = b.x - a.x2;
    return a.stream === b.stream && Math.abs(a.y - b.y) < 0.6 * size && gap < 0.7 * size && gap > -0.3 * size;
  };
  const isWords = (n) => n?.kind === 'P' || n?.kind === 'root';
  for (let i = 1; i < text.length; i++) {
    const before = text[i - 1];
    const p = text[i];
    if (p.moment >= before.moment) continue;
    let to = i;
    while (text[to + 1]?.moment >= p.moment && text[to + 1].moment < before.moment && beside(text[to], text[to + 1]) && partAt(at, text[to + 1].moment) === partAt(at, p.moment)) to++;
    const part = partAt(at, p.moment);
    const after = text[to + 1];
    let goal = null;
    if (beside(before, p) && partAt(at, before.moment)?.kind === 'P') goal = before;
    else if (after && beside(text[to], after) && partAt(at, after.moment)?.kind === 'P' && partAt(at, after.moment) !== part) {
      // a label is made right before its words; more came between these and theirs
      for (let m = p.moment + 1; m < after.moment && !goal; m++) if (shown[m] < p.order && !inOutput(at[m])) goal = after;
    }
    if (goal && isWords(part)) for (let k = i; k <= to; k++) text[k].moment = goal.moment;
    i = to;
  }
}

/** Takes away the words of forms that no page shows, as those of the buttons hyperref prepares for every paper with a form. */
function dropUnseen(pdf, streams) {
  const forms = new Map(streams.filter((s) => !s.page).map((s) => [s.stream, s]));
  if (!forms.size) return;
  const seen = new Set();
  const queue = streams.filter((s) => s.page);
  for (const s of queue) {
    const named = pdf.get(s.resources.get('XObject'));
    for (const { op, args } of named ? s.operators : []) {
      const form = op === 'Do' && forms.get(pdf.get(named.get(args[0]?.name)));
      if (form && !seen.has(form)) { seen.add(form); queue.push(form); }
    }
  }
  for (const s of forms.values()) if (!seen.has(s)) for (const p of s.pieces) if (p.kind === 'G') p.running = true;
}

/**
 * { pages, streams, pieces, byMoment, meaning(font, code) }; `pieces` in the
 * order of the pages, `meaning` the text the PDF gives a record's character.
 */
function place(pdf, fonts, record, at) {
  const pages = pdf.pages();
  const streams = openStreams(pdf, pages, record);
  /** Whether `test` holds of the name of a font, by its number: each character asks. */
  const ofFont = (test) => { const known = []; return (font) => (known[font] ??= test.test(record.fonts[font] || '')); };
  const [isStrokeFont, isXyFont] = [ofFont(STROKES), ofFont(XY_FONT)];
  const counter = { n: 0 };
  const states = new Map();
  const isHebrew = (p) => !!p && isText(p) && /^r?cjhe?b/.test(record.fonts[p.font] || '');
  for (const s of streams) {
    const named = pdf.get(s.resources.get('Font')) || new Map();
    const fontOf = (n) => (named.has(n) ? fonts.info(named.get(n)) : null);
    // the streams of one page are one text to a reader
    const state = (s.page && states.get(s.page)) || new TextState(fontOf);
    if (s.page) states.set(s.page, state);
    adopt(s.pieces);
    if (record.engine === 'pdftex') adoptTurned(s.pieces, isHebrew);
    walk(pdf, s, state, fonts, counter, record.engine === 'pdftex');
    // the blanks of no size that hyperref sets at the corners of a picture in a link, for XeTeX
    for (const p of s.pieces) if (isText(p) && p.moment < 0 && p.size < NO_SIZE) p.running = true;
    if (record.engine === 'pdftex') for (const p of s.pieces) if (isText(p) && (inCells(p, { at, events: record.events }) || !TEX_FILE.test(record.files[p.file] || ''))) p.cell = true;
  }
  dropUnseen(pdf, streams);
  findFillings(streams, at);
  const inFormulas = momentsInFormulas(record.events);
  for (const s of streams) {
    // the lines that strike a word out are characters of a font, but none of the word's
    const isStroke = (p) => isText(p) && isStrokeFont(p.font);
    for (const p of s.pieces) if (isStroke(p)) p.space = false;
    findBlanks(s.pieces.filter((p) => !isStroke(p)), (moment) => inFormulas.has(moment));
    joinSpaced(s.pieces);
    holdTogether(s.pieces, at);
  }
  settle(streams.flatMap((s) => s.pieces.filter((p) => p.order !== undefined)), at);
  const pieces = [];
  const byMoment = [];
  const meanings = new Map(record.meanings);
  /** The characters of fonts that have their meaning. */
  const met = new Set();
  const signFonts = {};
  const signs = (font) => { if (!(font in signFonts)) signFonts[font] = signsOf(record.fonts[font] || ''); return signFonts[font]; };
  // microtype prints a formula's font a little wider or narrower, as a font of its own: name+30, name-12
  const plainName = (font, code) => record.fonts[font] && `${record.fonts[font].replace(/[+-]\d+$/, '')} ${code}`;
  for (const s of streams) {
    for (const p of s.pieces) {
      if (p.order === undefined) continue;
      pieces.push(p);
      if (p.moment >= 0) (byMoment[p.moment] ??= []).push(p);
      if (!isText(p)) continue;
      // what Xy-pic draws its lines and tips of is no letter, whatever its font calls it
      if (p.text && isXyFont(p.font)) { p.text = ''; if (p.pdfFont && p.pdfCode !== null) (p.pdfFont.wrong ??= new Map()).set(p.pdfCode, ' '); continue; }
      // the names of this font's glyphs, and with them the PDF, tell something else
      const sign = signs(p.font)?.get(p.code);
      if (sign && p.pdfFont && !p.pdfFont.twoBytes && p.text !== sign) {
        // Times has no euro of its own: textcomp prints = over its C, and the C of every other word is still a C
        if (p.pdfCode !== null && p.pdfCode !== p.code && /[\p{L}\p{N}]/u.test(p.pdfFont.meaning.get(p.pdfCode) || '')) p.as = sign;
        else if (p.pdfCode !== null) (p.pdfFont.wrong ??= new Map()).set(p.pdfCode, sign);
        if (sign === NO_CHARACTER) { p.text = ''; p.unknown = p.pdfCode ?? p.code; continue; }
        p.text = sign;
        delete p.unknown;
      }
      // the larger forms of OpenType math fonts, which the PDF gives a character of the private area
      const isPrivate = PRIVATE.test(p.text);
      const of = p.font * 0x100000000 + p.code;
      if (!isPrivate && p.unknown === undefined && met.has(of)) continue;
      const key = `${p.font} ${p.code}`;
      if (isPrivate && record.meanings.has(key) && !PRIVATE.test(record.meanings.get(key)) && p.pdfFont) {
        p.text = record.meanings.get(key);
        if (p.pdfCode !== null) (p.pdfFont.wrong ??= new Map()).set(p.pdfCode, p.text);
      }
      if (p.text && !meanings.has(key)) meanings.set(key, p.text);
      const named = p.text && plainName(p.font, p.code);
      if (named && !meanings.has(named)) meanings.set(named, p.text);
      if (p.text) met.add(of);
      if (record.meanings.has(key) && p.unknown !== undefined) {
        p.text ||= record.meanings.get(key);
        if (p.pdfFont && !p.reads) (p.pdfFont.told ??= new Map()).set(p.unknown, p.text);
      }
      // a letter of formulas whose glyph the font keeps in the private area (arev)
      if (PRIVATE.test(p.text) && !record.meanings.has(key) && p.pdfFont && p.pdfCode !== null) {
        const letter = mathChar({ font: record.fonts[p.font] || '', code: p.code, family: -1 }).text;
        if (letter && !PRIVATE.test(letter)) { p.text = letter; (p.pdfFont.wrong ??= new Map()).set(p.pdfCode, letter); }
      }
      if (p.unknown !== undefined && !p.text && p.pdfFont) {
        p.text = mathChar({ font: record.fonts[p.font] || '', code: p.code, family: -1 }).text;
        // what Xy-pic draws its lines and arrows of is no letter
        const isLine = XY_FONT.test(record.fonts[p.font] || '');
        if (isLine) p.text = '';
        const strokes = isLine || STROKES.test(record.fonts[p.font]);
        if (p.text || strokes) { (p.pdfFont.told ??= new Map()).set(p.unknown, p.text || ' '); delete p.unknown; }
      }
    }
  }
  const isPhonetic = (font) => /^[tx]ipa/.test(record.fonts[font] || '');
  if (record.engine === 'pdftex') for (const s of streams) turnHebrew(s.pieces, isHebrew);
  for (const s of streams) { partAtBlanks(s.pieces); readTogether(s.pieces); joinTones(s.pieces, isPhonetic); readRaised(s.pieces, isPhonetic); joinAccents(s.pieces); joinCircles(s.pieces); joinDashes(s.pieces); joinTips(s.pieces, (font) => /^lasy/.test(record.fonts[font] || '')); joinUnderscores(s.pieces); findOverprints(s.pieces); }
  findRepeats(byMoment);
  return { pages, streams, pieces, byMoment, meaning: (font, code) => meanings.get(`${font} ${code}`) || meanings.get(plainName(font, code)) };
}

module.exports = { goesOn, place, isText, multiply, readRaised, NO_LETTER };
