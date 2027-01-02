/**
 * Slides of beamer. It sets each slide of a frame as an environment of its
 * own, beamer@frameslide, in this order: what the frame holds, inside
 * beamer@framepauses, then the title that stands above it. Bullets, boxes and
 * what stands around the frame are drawn by its theme with pgfpicture or shown
 * from a file, and say nothing. A frame that is uncovered step by step is set
 * once for each step, with what is still covered, which nobody sees.
 */
const { isImage, isText, block, piecesOf, textPieces, firstText, textOf } = require('./elements.js');
const { letters, plain, withoutComment } = require('./source.js');
const { utf8 } = require('./record.js');
const { append, maxOf } = require('./lists.js');

const SLIDE = 'beamer@frameslide';
const BODY = 'beamer@framepauses';
/** Several slides of one frame. */
const FRAME = 'beamer@frames';
/** What a theme draws: its words, if any, are text. */
const DRAWN_BY_THEME = 'beamer@drawn';

/** What beamer sets around the words of an overlay, and around an entry of a list that has one. */
const UNCOVERED = /^(?:action|uncover|alt|only|visible|invisible|alert)env$/;

const isEnvironment = (n, name) => n?.kind === 'V' && n.text === name;
const kidsOf = (node) => node.seq.filter((x) => typeof x === 'object' && x.seq);
const DRAWING = /^(?:tikzpicture|pgfpicture)$/;
const LISTS = /^(?:itemize|enumerate|description|thebibliography)$/;
/** Environments made with \list that are no lists to a reader: the \item in them begins no entry. */
const NO_LIST = /^(quote|quotation|verse|abstract|center|flushleft|flushright|proof|.*theorem.*)$/i;
/** A sign without a meaning that stands before an entry. ✓ and ✗ have one. */
const BULLET = /^[•∙⋅·∗⋆★▶▸►▷▹⊳‣➤➢◆◇♦⋄■□▪▫●○◦∘–—-]$/u;

const SECTIONS = ['part', 'section', 'subsection'];
const SECTION = /\\(part|section|subsection)\*?\s*(?:\[[^\]]*\]\s*)?\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}/g;
/** Below parts, sections and subsections, which few slides show. */
const FRAME_LEVEL = 4;

/** Whether every \pgfpicture and \tikz in the project's own files is ruled out, so that all there is of `name` comes from beamer. */
function drawsNever(source, name) {
  const typed = name === 'tikzpicture' ? /\\begin\s*\{tikzpicture\}|\\tikz(?![A-Za-z])|\\tikzpicture/ : /\{pgfpicture\}|\\pgfpicture/;
  return !source.files.some((_, file) => file && !/\.(?:aux|log|nav|snm|out|vrb)$/.test(source.files[file]) && source.lines(file).some((line) => typed.test(line.replace(/(?<!\\)%.*/, ''))));
}

class Slides {
  /** Null when the document has no slides of beamer. */
  static of(builder) { return builder.source.isSlides() && builder.record.events.some((e) => e?.code === 'V' && e.text === SLIDE) ? new Slides(builder) : null; }

  constructor(builder) {
    this.builder = builder;
    /** The names of the sections, which beamer prints where its themes want them. LuaTeX's notes do not tell of the calls. */
    this.sections = builder.source.own().flatMap((file) => [...builder.source.lines(file).map(withoutComment).join('\n').matchAll(SECTION)].map(([, command, words]) => ({ level: SECTIONS.indexOf(command) + 1, words: letters(plain(utf8(words))) })));
    builder.headings = builder.headings.filter((h) => this.isInBody(h.moment));
    this.isOfTheme = new Map(['tikzpicture', 'pgfpicture'].map((name) => [name, drawsNever(builder.source, name)]));
    /** What is shown around the frames -> on how many of them: a picture on one alone is the author's. */
    this.onFrames = new Map();
    this.prepare(builder.tree.root, false);
  }

  under(x) { return typeof x === 'number' ? this.builder.made(x) : x.seq && x.kind !== 'O' ? this.builder.under(x) : []; }

  /** What is made in this moment, and whether the frame holds it. */
  isInBody(moment) {
    for (let n = this.builder.tree.at[moment]; n; n = n.up) if (isEnvironment(n, BODY)) return true;
    return false;
  }

  silence(pieces) { for (const p of pieces) if (!isText(p)) { p.running = true; p.isDecoration = true; } }

  /** Takes what the theme draws for text, and puts the slides of a frame together. */
  prepare(node, isInBody) {
    for (const x of node.seq) {
      // the entries of a table of contents have words alone
      if (typeof x === 'number' && /\.toc$/.test(this.builder.source.files[this.builder.event(x)?.file] || '')) this.silence(this.builder.made(x).filter((p) => isImage(p) || p.kind === 'R'));
      if (!x.seq) continue;
      if (x.kind === 'V' && DRAWING.test(x.text) && this.isDrawnByTheme(x, isInBody)) this.undraw(x);
      if (x.kind === 'V' && LISTS.test(x.text)) this.clearLabels(x);
      this.prepare(x, isInBody || isEnvironment(x, BODY));
    }
    const { seq } = node;
    for (let i = 0; i < seq.length; i++) {
      const first = seq[i];
      if (!isEnvironment(first, SLIDE)) continue;
      const slides = [first];
      for (let k = i + 1; k < seq.length && !isEnvironment(seq[k], 'frame'); k++) {
        if (!isEnvironment(seq[k], SLIDE)) continue;
        // all slides of a frame are set when TeX has read its end
        if (seq[k].event.file !== first.event.file || seq[k].event.place !== first.event.place) break;
        slides.push(seq[k]);
        seq.splice(k--, 1);
      }
      seq[i] = { ...first, text: FRAME, slides, seq: slides, to: slides.at(-1).to };
      // those of other nodes still know the slides by their own
      for (const s of slides) s.up = seq[i];
      const around = slides.flatMap((s) => s.seq.slice(s.seq.findIndex((x) => isEnvironment(x, BODY)) + 1)).flatMap((x) => this.under(x));
      for (const shown of new Set(around.filter(isImage).map((p) => p.drawn))) if (shown !== undefined) this.onFrames.set(shown, (this.onFrames.get(shown) || 0) + 1);
    }
  }

  /**
   * beamer types \begin{pgfpicture}, in which PGF tells of its picture once
   * more; \tikz in a line has the inner one alone. Outside the frame all is the
   * theme's.
   */
  isDrawnByTheme(node, isInBody) {
    if (!isInBody) return true;
    const isTwice = kidsOf(node).some((x) => isEnvironment(x, 'pgfpicture'));
    return isTwice && !!this.isOfTheme.get(node.text);
  }

  undraw(node) {
    const pieces = this.builder.under(node);
    this.silence(pieces);
    // a number on a ball stands close to what it counts
    const { seq } = node.up || {};
    const next = pieces.some(isText) && seq?.[seq.indexOf(node) + 1];
    const first = next && this.under(next).find(isText);
    if (first) first.space = true;
    const visit = (n) => { if (n.kind === 'V') n.text = DRAWN_BY_THEME; kidsOf(n).forEach(visit); };
    visit(node);
  }

  /**
   * What stands between \item and its first word is the label: a picture in it
   * is the theme's bullet, and so is a sign that begins every entry of the list.
   */
  clearLabels(list) {
    const { builder } = this;
    const items = [];
    let isLabel = false;
    const visit = (node, isInList = true) => {
      for (const x of node.seq) {
        if (x.kind === 'X') {
          if (isInList && /^I\b/.test(x.event.text)) { items.push({ item: x, sign: '', hasPicture: false }); isLabel = true; }
          // a picture the author puts there
          if (/^G\b/.test(x.event.text)) isLabel = false;
          continue;
        }
        const last = items.at(-1);
        if (typeof x === 'number') {
          if (!isLabel) continue;
          const pieces = builder.made(x);
          const word = pieces.findIndex((p) => isText(p) && p.text?.trim());
          const before = pieces.slice(0, word < 0 ? pieces.length : word).filter((p) => isImage(p) || (p.kind === 'R' && p.box));
          if (before.length) last.hasPicture = true;
          this.silence(before);
          isLabel = word < 0;
        } else if (x.kind === 'V' && (LISTS.test(x.text) || (DRAWING.test(x.text) && !this.isDrawnByTheme(x, true)))) isLabel = false;
        else if (x.kind === 'V' && DRAWING.test(x.text) && isLabel && builder.under(x).some(isText)) { last.item.hasDrawnNumber = true; isLabel = false; }
        else if (x.kind === 'M' && isLabel) {
          const sign = builder.under(x).filter(isText).map((p) => p.text || '').join('').trim();
          if (!sign) continue;
          if (BULLET.test(sign)) Object.assign(last, { sign, formula: x, node });
          isLabel = false;
        } else if (x.seq && x.kind !== 'O') visit(x, isInList && !(x.kind === 'V' && NO_LIST.test(x.text)));
      }
    };
    visit(list);
    if (items.length && items.every((x) => x.sign && x.sign === items[0].sign)) {
      for (const { item, formula, node } of items) {
        for (const p of builder.under(formula)) { p.running = true; if (!isText(p)) p.isDecoration = true; }
        node.seq.splice(node.seq.indexOf(formula), 1);
        item.hasDrawnMark = true;
      }
    } else for (const { item, hasPicture } of items) if (hasPicture) item.hasDrawnMark = true;
  }

  /** The elements of a frame: its title, then what it holds, each thing once however many steps it has. */
  frame(node) {
    return node.slides.map((s) => this.slide(s)).reduce((done, next) => this.join(done, next));
  }

  slide(node) {
    const { builder } = this;
    const at = node.seq.findIndex((x) => isEnvironment(x, BODY));
    if (at < 0) return builder.blocks(builder.parts(node)).filter((x) => !x.item);
    const made = (seq) => builder.blocks(builder.parts({ ...node, text: DRAWN_BY_THEME, seq })).filter((x) => !x.item);
    const behind = node.seq.slice(at + 1);
    this.silence(behind.flatMap((x) => this.under(x)).filter((p) => !(isImage(p) && this.onFrames.get(p.drawn) === 1)));
    const [before, body, above] = [made(node.seq.slice(0, at)), made([node.seq[at]]), made(behind)];
    return [...before, ...this.section(this.title(above), body)];
  }

  /**
   * A slide that shows nothing but the name of a section is its heading. A
   * frame may have the name as its title too, and again in the middle.
   */
  section(title, body) {
    const own = body.filter((x) => textOf(x).trim());
    const shown = letters(own.map(textOf).join(' '));
    const named = shown && own.length < 4 && own.every((x) => x.role === 'P' || x.role === 'H') && body.every((x) => own.includes(x) || !piecesOf(x).some((p) => p.stream?.page && !p.running && isImage(p)))
      && this.sections.find(({ words }) => words && shown.endsWith(words) && /^(?:part|section|subsection|teil|abschnitt|unterabschnitt|partie|sous-section|parte|sección|subsección)?[\divx]*$/i.test(shown.slice(0, -words.length)));
    if (!named) return [...title, ...body];
    const heading = { level: Math.min(named.level, FRAME_LEVEL - 1) };
    const [first] = title;
    if (first?.isOfFrame && letters(textOf(first)) === named.words) {
      this.drop(body);
      return [{ ...first, heading }, ...title.slice(1)];
    }
    // the record may have made it the heading of its section already
    if (first || own.some((x) => x.role === 'H')) return [...title, ...body];
    return [block('H', own.flatMap((x) => x.kids), { heading, isOfFrame: true }), ...body.filter((x) => !own.includes(x))];
  }

  /** The title as a heading, and the subtitle below it: what the theme sets in smaller letters is none of the title. */
  title(above) {
    const named = above.filter((x) => textOf(x).trim());
    if (!named.length) return above;
    const sizeOf = (x) => maxOf(textPieces(x).map((p) => p.size || 0));
    const size = maxOf(named.map(sizeOf));
    const first = named.find((x) => sizeOf(x) === size);
    const title = { ...first, role: 'H', block: true, heading: { level: FRAME_LEVEL }, isOfFrame: true };
    // a frame that goes on over several slides has its title on each of them
    const again = letters(textOf(first));
    const rest = above.filter((x) => x !== first && !(sizeOf(x) === size && letters(textOf(x)).replace(/[ivx]+$/, '') === again.replace(/[ivx]+$/, '') && this.drop([x])));
    return [title, ...rest];
  }

  /** Leaves out elements that are told elsewhere. */
  drop(list) {
    for (const x of list) for (const p of x.pieces || piecesOf(x)) { p.running = true; if (!isText(p)) p.isDecoration = true; }
    return true;
  }

  /** What two slides of one frame hold, what is on both once; what differs stands one behind the other. */
  join(a, b) {
    const titles = [a, b].map((list) => list.find((x) => x.isOfFrame));
    if (titles[0] !== titles[1] && textOf(titles[0] || { kids: [] }) !== textOf(titles[1] || { kids: [] })) return goesOn(a, b) || [...a, ...b];
    if (a.length * b.length > MOST_PAIRS) return [...a, ...b];
    const [left, right] = [a, b].map((list) => list.map((x) => ({ x, told: toldIn(x) })));
    const shared = left.map((x) => right.map((y) => whichHasAll(x, y)));
    // the longest run of parts that both have, in order
    const most = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--) for (let k = b.length - 1; k >= 0; k--) most[i][k] = Math.max(shared[i][k] ? most[i + 1][k + 1] + 1 : 0, most[i + 1][k], most[i][k + 1]);
    const out = [];
    let [i, k] = [0, 0];
    for (;;) {
      const from = [i, k];
      while (i < a.length && k < b.length && !(shared[i][k] && most[i][k] === most[i + 1][k + 1] + 1)) if (most[i + 1][k] >= most[i][k + 1]) i++; else k++;
      const isEnd = i === a.length || k === b.length;
      if (isEnd) [i, k] = [a.length, b.length];
      append(out, this.joinDifferent(a.slice(from[0], i), b.slice(from[1], k)));
      if (isEnd) return out;
      const isLater = shared[i][k] === LATER;
      this.drop([isLater ? a[i] : b[k]]);
      out.push(isLater ? b[k] : a[i]);
      i++;
      k++;
    }
  }

  /** What only one of two slides has: lists that share an entry become one. */
  joinDifferent(a, b) {
    const out = [];
    let from = 0;
    for (const x of a) {
      const k = b.findIndex((y, n) => n >= from && isAkin(x, y));
      if (k < 0) { out.push(x); continue; }
      append(out, b.slice(from, k));
      out.push({ ...b[k], kids: this.join(x.kids, b[k].kids) });
      from = k + 1;
    }
    append(out, b.slice(from));
    return out;
  }
}

/** Parts of slides that are compared with each other at most. */
const MOST_PAIRS = 1e6;
/** What is taken apart when two slides have it, and not alike. */
const PARTED = new Set(['L', 'LI', 'LBody', 'TOC', 'TOCI']);

/** All that is told of an element, and of a picture what it shows. */
function toldIn(x) {
  if (x.pieces) return textOf(x);
  const words = [x.role[0]];
  const visit = (y) => {
    if (y.pieces) words.push(textOf(y));
    else if (y.role === 'Figure') {
      const shapes = shapesOf(y).map(([what, ...at]) => `${what} ${at.map(Math.round)}`).join(' ');
      // nobody knows whether two are the same of which nothing is known
      words.push(`[${y.picture?.graphic || ''} ${y.described || ''} ${shapes || `unknown ${count++}`}]`);
    }
    else if (y.alt !== undefined) words.push(`(${y.alt})`);
    else y.kids.forEach(visit);
  };
  visit(x);
  return words.join(' ').replace(/\s+/g, ' ').trim();
}

/** Tells the files and forms of the page apart. */
const numbers = new WeakMap();
let count = 0;
const numberOf = (drawn) => { if (!numbers.has(drawn)) numbers.set(drawn, count++); return numbers.get(drawn); };

/** The letters, lines and pictures of a figure: [what it is, x, y]. */
function shapesOf(figure) {
  const out = [];
  for (const p of piecesOf(figure)) {
    for (const { path, op, colour } of p.shapes || []) {
      const points = path.flatMap((part) => part.points);
      if (points.length) out.push([`${op} ${colour} ${path.map((part) => part.op)} ${points.map(([x, y]) => `${Math.round(x - points[0][0])} ${Math.round(y - points[0][1])}`)}`, ...points[0]]);
    }
    if (p.text && p.px !== undefined) out.push([p.text, p.px, p.py]);
    else if (p.box && (isImage(p) || !p.shapes)) out.push([`${p.kind} ${p.drawn ? numberOf(p.drawn) : ''} ${Math.round(p.box[2] - p.box[0])} ${Math.round(p.box[3] - p.box[1])}`, p.box[0], p.box[1]]);
  }
  return out;
}

/** A drawing of more parts, and one that may stand at more places, is told again. */
const [MOST_SHAPES, MOST_SHIFTS] = [600, 20];
/** Whether all of one drawing is in another: a drawing that grows may move on its slide. */
function isIn(few, many) {
  if (!few.length || few.length > many.length || many.length > MOST_SHAPES) return false;
  const [[what, x, y]] = few;
  return many.filter((s) => s[0] === what).slice(0, MOST_SHIFTS)
    .some(([, toX, toY]) => few.every((a) => many.some((b) => a[0] === b[0] && Math.abs(a[1] - x - b[1] + toX) < 1 && Math.abs(a[2] - y - b[2] + toY) < 1)));
}

const [EARLIER, LATER] = [1, 2];
/** Which of two parts of slides says all that the other one says; 0 when neither does. A paragraph or a drawing may have gone on. */
function whichHasAll({ x, told }, { x: y, told: later }) {
  if (x.pieces || y.pieces ? !!x.pieces !== !!y.pieces : x.role !== y.role) return 0;
  if (told === later) return LATER;
  if (x.role === 'P') return later.startsWith(`${told} `) ? LATER : told.startsWith(`${later} `) ? EARLIER : 0;
  if (x.role === 'Table') return fills(x, y) ? LATER : fills(y, x) ? EARLIER : 0;
  if (x.role !== 'Figure' || x.described !== y.described || x.picture?.graphic || y.picture?.graphic) return 0;
  const [before, after] = [x, y].map(shapesOf);
  return isIn(before, after) ? LATER : isIn(after, before) ? EARLIER : 0;
}

/** Whether the second of two tables has the cells of the first and fills empty ones. */
function fills(x, y) {
  const rows = (table) => table.kids.flatMap((k) => (k.role === 'TR' ? [k.kids.map(toldIn)] : k.kids ? rows(k) : []));
  const [before, after] = [rows(x), rows(y)];
  return before.length === after.length && before.every((row, i) => row.length === after[i].length && row.every((cell, k) => cell === after[i][k] || cell.length < 2));
}

/** Whether two lists, or two entries, have a part in common: numbers alone are none. */
function isAkin(x, y) {
  if (x.role !== y.role || !PARTED.has(x.role)) return false;
  return x.kids.some((a) => a.role !== 'Lbl' && y.kids.some((b) => b.role !== 'Lbl' && (isAkin(a, b) || whichHasAll({ x: a, told: toldIn(a) }, { x: b, told: toldIn(b) }))));
}

/**
 * A frame that breaks over several slides (allowframebreaks) is set at once,
 * and its later slides have a title alone: each where its page begins. Null
 * when `b` is no such slide.
 */
function goesOn(a, b) {
  const page = firstText(b[0] || { kids: [] })?.stream;
  if (!b[0]?.isOfFrame || !page) return null;
  const isOn = (x) => firstText(x)?.stream === page;
  const part = (list) => {
    for (let i = 0; i < list.length; i++) {
      const x = list[i];
      if (isOn(x)) return [list.slice(0, i), list.slice(i)];
      const parts = PARTED.has(x.role) && part(x.kids);
      if (parts) return [[...list.slice(0, i), { ...x, kids: parts[0] }], [{ ...x, kids: parts[1] }, ...list.slice(i + 1)]];
    }
    return null;
  };
  const parts = part(a);
  return parts && [...parts[0], ...b, ...parts[1]];
}

module.exports = { Slides, FRAME, NO_LIST, UNCOVERED };
