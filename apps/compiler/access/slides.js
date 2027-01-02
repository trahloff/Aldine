/**
 * Slides of beamer. It sets each slide of a frame as an environment of its
 * own, beamer@frameslide, in this order: what the frame holds, inside
 * beamer@framepauses, then the title that stands above it. Bullets, boxes and
 * what stands around the frame are drawn by its theme with pgfpicture or shown
 * from a file, and say nothing. A frame that is uncovered step by step is set
 * once for each step, with what is still covered, which nobody sees.
 */
const { isImage, isText, block, leaf, piecesOf, textPieces, firstText, textOf } = require('./elements.js');
const { argumentsFrom, letters, plain, withoutComment } = require('./source.js');
const { utf8, inOutput } = require('./record.js');
const { maxOf, minOf } = require('./lists.js');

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
const SECTION = /\\(part|section|subsection)\*?(?=\s*[[{])/g;
/** No name of a section is longer: one that is never closed is not looked for to the end of the file. */
const LONGEST_NAME = 1000;

/** The sections a text of TeX names: [{ level, words }]. */
function sectionsIn(text) {
  return [...text.matchAll(SECTION)].flatMap((m) => {
    const from = m.index + m[0].length;
    const [name] = argumentsFrom(text.slice(from, from + LONGEST_NAME), 0, 1).braces;
    return name === undefined ? [] : [{ level: SECTIONS.indexOf(m[1]) + 1, words: letters(plain(utf8(name))) }];
  });
}
/** Below parts, sections and subsections, which few slides show. */
const FRAME_LEVEL = 4;

/** \beamergotobutton{…}: a frame that is not fragile is one argument, so no place tells which of its drawings a button is. */
const A_BUTTON = /\\(?:beamer[a-z]*button|insert[a-z]*button)(?![a-zA-Z])/;
/** No button is taller than this, in points. */
const BUTTON_HEIGHT = 20;

/** Whether the project's own files hold such a command. */
function types(source, command) {
  return source.files.some((_, file) => file && !/\.(?:aux|log|nav|snm|out|vrb)$/.test(source.files[file]) && source.lines(file).some((line) => command.test(withoutComment(line))));
}

/** The calls of the output routine between this slide and the next. */
function outputBehind(seq, i) {
  const out = [];
  for (let k = i + 1; k < seq.length && !isEnvironment(seq[k], SLIDE); k++) if (seq[k].kind === 'O') out.push(seq[k]);
  return out;
}

/** The elements without the formulas of which this step shows no sign: one is read by its tree, whatever became of its letters. */
function withoutCovered(elements) {
  const isCovered = (x) => x.role === 'Formula' && piecesOf(x).some((p) => p.isUnseen) && piecesOf(x).every((p) => p.isUnseen || !isText(p));
  const visit = (x) => {
    if (!x.kids) return x;
    x.kids = x.kids.filter((k) => !isCovered(k)).map(visit);
    return x;
  };
  return elements.filter((x) => !isCovered(x)).map(visit);
}

/** What is still covered stands beside the page, where beamer moves it. */
function hideCovered(streams, boxOf) {
  for (const { page, pieces } of streams) {
    if (!page) continue;
    const [left, , right] = boxOf(page);
    for (const p of pieces) {
      const isWord = isText(p);
      if (!(isWord ? p.px > right || p.px2 < left : p.box && (p.box[0] > right || p.box[2] < left))) continue;
      p.running = p.isUnseen = true;
      if (!isWord) p.isDecoration = true;
    }
  }
}

class Slides {
  /** Null when the document has no slides of beamer. */
  static of(builder) { return builder.source.isSlides() && builder.record.events.some((e) => e?.code === 'V' && e.text === SLIDE) ? new Slides(builder) : null; }

  constructor(builder) {
    this.builder = builder;
    /** The names of the sections, which beamer prints where its themes want them. LuaTeX's notes do not tell of the calls. */
    this.sections = builder.source.own().flatMap((file) => sectionsIn(builder.source.lines(file).map(withoutComment).join('\n')));
    builder.headings = builder.headings.filter((h) => this.isInBody(h.moment));
    /** Whether the project types \pgfpicture itself: then nothing tells its drawings from those of beamer. */
    this.typesPictures = types(builder.source, /\{pgfpicture\}|\\pgfpicture/);
    this.typesButtons = types(builder.source, A_BUTTON);
    /** A picture around or behind the frames -> the frames that have it. */
    this.onFrames = new Map();
    this.frames = 0;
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
      first.output = outputBehind(seq, i);
      for (let k = i + 1; k < seq.length && !isEnvironment(seq[k], 'frame'); k++) {
        if (!isEnvironment(seq[k], SLIDE)) continue;
        // all slides of a frame are set when TeX has read its end
        if (seq[k].event.file !== first.event.file || seq[k].event.place !== first.event.place) break;
        slides.push(seq[k]);
        seq[k].output = outputBehind(seq, k);
        seq.splice(k--, 1);
      }
      seq[i] = { ...first, text: FRAME, slides, seq: slides, to: slides.at(-1).to };
      // those of other nodes still know the slides by their own
      for (const s of slides) s.up = seq[i];
      this.frames++;
      for (const p of slides.flatMap((x) => this.around(x))) this.onFrames.set(p.drawn, (this.onFrames.get(p.drawn) || new Set()).add(seq[i]));
    }
  }

  /** The pictures around what a slide holds, and those behind it, which are put there when the page goes out. */
  around(slide) {
    const behind = slide.seq.slice(slide.seq.findIndex((x) => isEnvironment(x, BODY)) + 1).flatMap((x) => this.under(x));
    return [...behind, ...slide.output.flatMap((x) => this.builder.under(x))].filter((p) => isImage(p) && p.drawn && p.stream?.page);
  }

  /** Whether the author has put a picture there, and not the theme: it is on one frame, or on fewer than half of them. Those on several are told on the first. */
  isOfAuthor(p, frame) {
    const on = isImage(p) && this.onFrames.get(p.drawn);
    return !!on && (on.size === 1 || on.size < this.frames / 2) && on.values().next().value === frame;
  }

  /**
   * Outside the frame all is the theme's. In it beamer draws the corners and
   * shadows of its boxes, what stands before an entry, and buttons, all with
   * \begin{pgfpicture}, in which PGF tells of its picture once more. Other
   * packages draw as the author does: all else is the author's.
   */
  isDrawnByTheme(node, isInBody) {
    if (!isInBody) return true;
    if (this.isBareLine(node)) return true;
    if (node.text !== 'pgfpicture' || this.typesPictures || !kidsOf(node).some((x) => isEnvironment(x, 'pgfpicture'))) return false;
    const { source } = this.builder;
    return node.isLabel || isEnvironment(node.up, 'beamerboxesrounded') || /\.toc$/.test(source.files[node.event.file] || '') || this.isButton(node);
  }

  isButton(node) {
    const boxes = this.typesButtons ? this.builder.under(node).filter((p) => p.box).map((p) => p.box) : [];
    return boxes.length > 0 && maxOf(boxes.map((b) => b[3])) - minOf(boxes.map((b) => b[1])) < BUTTON_HEIGHT;
  }

  /** A line across the slide, as metropolis has one below the title: it has no more to say than a rule. */
  isBareLine(node) {
    const pieces = this.builder.under(node).filter((p) => p.box || (isText(p) && p.text?.trim()));
    return pieces.length > 0 && pieces.every((p) => !isText(p) && !p.drawn && p.box[3] - p.box[1] < 3 && p.box[2] - p.box[0] > 60);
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
        } else if (x.kind === 'V' && DRAWING.test(x.text) && isLabel && (x.isLabel = true) && !this.isDrawnByTheme(x, true)) isLabel = false;
        else if (x.kind === 'V' && (LISTS.test(x.text) || (DRAWING.test(x.text) && !this.isDrawnByTheme(x, true)))) isLabel = false;
        else if (x.kind === 'V' && DRAWING.test(x.text) && isLabel && builder.under(x).some(isText)) { last.item.hasDrawnNumber = true; isLabel = false; }
        else if (x.kind === 'M' && isLabel) {
          // behind a ball a sign is the first word of its entry
          if (last.hasPicture) { isLabel = false; continue; }
          const pieces = builder.under(x);
          const sign = pieces.filter(isText).map((p) => p.text || '').join('').trim();
          if (!sign) { last.isCovered ||= pieces.some((p) => p.isUnseen); continue; }
          if (BULLET.test(sign)) Object.assign(last, { sign, formula: x, node });
          isLabel = false;
        } else if (x.seq && x.kind !== 'O') visit(x, isInList && !(x.kind === 'V' && NO_LIST.test(x.text)));
      }
    };
    visit(list);
    const shown = items.filter((x) => !x.isCovered);
    if (shown.length && shown.every((x) => x.sign && x.sign === shown[0].sign)) {
      for (const { item, formula, node } of shown) {
        for (const p of builder.under(formula)) { p.running = true; if (!isText(p)) p.isDecoration = true; }
        node.seq.splice(node.seq.indexOf(formula), 1);
        item.hasDrawnMark = true;
      }
    } else for (const { item, hasPicture } of items) if (hasPicture) item.hasDrawnMark = true;
  }

  /** The elements of a frame: its title, then what it holds, each thing once however many steps it has. */
  frame(node) {
    return this.join(node.slides.map((s) => this.slide(s, node)));
  }

  slide(node, frame) {
    const { builder } = this;
    // each step counts the pictures of a line anew
    builder.onLine.clear();
    const at = node.seq.findIndex((x) => isEnvironment(x, BODY));
    if (at < 0) return builder.blocks(builder.parts(node)).filter((x) => !x.item);
    const made = (seq) => withoutCovered(builder.blocks(builder.parts({ ...node, text: DRAWN_BY_THEME, seq })).filter((x) => !x.item));
    const behind = node.seq.slice(at + 1);
    this.silence(behind.flatMap((x) => this.under(x)).filter((p) => !this.isOfAuthor(p, frame)));
    const pictures = this.around(node).filter((p) => inOutput(builder.tree.at[p.moment]) && this.isOfAuthor(p, frame)).flatMap((p) => builder.picture([p], ...builder.imageCall(p)));
    const [before, body, above] = [made(node.seq.slice(0, at)), made([node.seq[at]]), made(behind)];
    for (const x of [...above, ...pictures]) x.isAround = true;
    const told = [...before, ...this.section(this.title(above), body)];
    told.splice(told.findIndex((x) => x.isOfFrame) + 1, 0, ...pictures);
    return told;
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

  /**
   * The steps of a frame. What a step shows is left out when the next one still
   * shows all of it, each letter, line and picture where it was: then the frame
   * has grown. A step that replaces or moves anything is told whole, with its
   * title: which of its parts belong together only the page tells.
   */
  join(steps) {
    const out = [];
    let last = null;
    for (const list of steps) {
      const on = last && !isSameTitle(last.list, list) && goesOn(last.list, list);
      if (on) { last = { list: on, shapes: null }; out[out.length - 1] = last; continue; }
      const next = { list, shapes: shapesOf(list) };
      const shown = last?.shapes || (last && shapesOf(last.list));
      // as it was, or each part moved by itself
      const has = (a, b) => isIn(a.flat(), b.flat(), 1) || a.every((shapes, i) => isIn(shapes, b[i]));
      if (shown && has(next.shapes, shown)) { this.drop(list); continue; }
      if (shown && has(shown, next.shapes)) { this.drop(last.list); out.pop(); }
      out.push(last = next);
    }
    this.markAgain(out.map((x) => x.list));
    return out.flatMap((x) => x.list);
  }

  /** A picture that several steps show is asked about once. */
  markAgain(steps) {
    const seen = new Map();
    for (const list of steps.length > 1 ? steps : []) {
      for (const x of figuresIn(list)) {
        const shapes = shapesOf([x])[1];
        const { graphic, event } = x.picture || {};
        const key = JSON.stringify([graphic, event?.file, event?.line, shapes.map(([what, a, b]) => [what, Math.round(a - shapes[0][1]), Math.round(b - shapes[0][2])])]);
        if (seen.has(key)) x.again = seen.get(key); else seen.set(key, x);
      }
    }
  }
}

const figuresIn = (list) => list.flatMap((x) => (x.pieces ? [] : x.role === 'Figure' ? [x] : figuresIn(x.kids)));

/** What a list of entries is taken apart for where a page begins. */
const PARTED = new Set(['L', 'LI', 'LBody', 'TOC', 'TOCI']);

const titleOf = (list) => list.find((x) => x.isOfFrame);
const isSameTitle = (a, b) => textOf(titleOf(a) || { kids: [] }) === textOf(titleOf(b) || { kids: [] });

/** Tells the files and forms of the page apart. */
const numbers = new WeakMap();
let count = 0;
const numberOf = (drawn) => { if (!numbers.has(drawn)) numbers.set(drawn, count++); return numbers.get(drawn); };

/** The letters and pictures of a slide, and the lines of its drawings: [what it is, x, y]. The title stays where it is when the rest moves, and footnotes make room upwards: each is a list of its own. */
function shapesOf(list) {
  const [title, text, notes] = [[], [], []];
  const visit = (x, described, out) => {
    if (!x.pieces) { for (const k of x.kids) visit(k, x.role === 'Figure' ? x.described || '' : described, x.role === 'Note' ? notes : out); return; }
    for (const p of x.pieces) {
      if (p.isUnseen) continue;
      if (described !== undefined) {
        for (const { path, op, colour } of p.shapes || []) {
          const points = path.flatMap((part) => part.points);
          if (points.length) out.push([`${op} ${colour} ${path.map((part) => part.op)} ${points.map(([a, b]) => `${Math.round(a - points[0][0])} ${Math.round(b - points[0][1])}`)}`, ...points[0]]);
        }
      }
      if (p.text && p.px !== undefined) { if (p.text.trim()) out.push([p.text, p.px, p.py]); }
      else if (p.box && (isImage(p) || (described !== undefined && !p.shapes))) out.push([`${p.kind} ${p.drawn ? numberOf(p.drawn) : ''} ${Math.round(p.box[2] - p.box[0])} ${Math.round(p.box[3] - p.box[1])} ${described || ''}`, p.box[0], p.box[1]]);
    }
  };
  for (const x of list) visit(x, undefined, x.isOfFrame || x.isAround ? title : text);
  return [title, text, notes];
}

/** So many places are tried for what has moved. */
const MOST_SHIFTS = 200;
/** Between two steps the number of a formula may move by this much, in points. */
const SAME_PLACE = 3;

/** Whether one slide shows all that another one does, which may have moved as a whole: beamer centres what a frame holds. */
function isIn(few, many, most = MOST_SHIFTS) {
  if (!few.length) return true;
  if (few.length > many.length) return false;
  const cell = (v) => Math.round(v / SAME_PLACE);
  const places = new Map();
  for (const [what, x, y] of many) {
    const key = `${what} ${cell(x)} ${cell(y)}`;
    places.set(key, [...(places.get(key) || []), [x, y]]);
  }
  const has = ([what, x, y]) => {
    for (const a of [0, -1, 1]) for (const b of [0, -1, 1]) if (places.get(`${what} ${cell(x) + a} ${cell(y) + b}`)?.some(([m, n]) => Math.abs(m - x) < SAME_PLACE && Math.abs(n - y) < SAME_PLACE)) return true;
    return false;
  };
  const counts = Map.groupBy(many, ([what]) => what);
  // two narrow letters may stand where the other one has one of them
  if ([...Map.groupBy(few, ([what]) => what)].some(([what, all]) => all.length > (counts.get(what)?.length || 0))) return false;
  // what the other one has least of leaves the fewest places to try
  const rare = few.reduce((a, b) => ((counts.get(b[0])?.length || 0) < (counts.get(a[0])?.length || 0) ? b : a));
  const shifts = [[0, 0], ...(counts.get(rare[0]) || []).map(([, x, y]) => [x - rare[1], y - rare[2]])].slice(0, most);
  return shifts.some(([right, up]) => few.every(([what, x, y]) => has([what, x + right, y + up])));
}

/** The kids of a paragraph before and from the first piece that is on a page, or null. */
function partParagraph({ kids }, isOfPage) {
  for (let i = 0; i < kids.length; i++) {
    const k = kids[i].pieces ? kids[i].pieces.findIndex(isOfPage) : piecesOf(kids[i]).some(isOfPage) ? 0 : -1;
    if (k < 0) continue;
    return k ? [[...kids.slice(0, i), leaf(kids[i].pieces.slice(0, k))], [leaf(kids[i].pieces.slice(k)), ...kids.slice(i + 1)]] : i ? [kids.slice(0, i), kids.slice(i)] : null;
  }
  return null;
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
  const isOfPage = (p) => p.stream === page;
  const part = (list) => {
    for (let i = 0; i < list.length; i++) {
      const x = list[i];
      if (isOn(x)) return [list.slice(0, i), list.slice(i)];
      const parts = x.role === 'P' ? partParagraph(x, isOfPage) : PARTED.has(x.role) && part(x.kids);
      if (parts) return [[...list.slice(0, i), { ...x, kids: parts[0] }], [{ ...x, kids: parts[1] }, ...list.slice(i + 1)]];
    }
    return null;
  };
  const parts = part(a);
  return parts && [...parts[0], ...b, ...parts[1]];
}

module.exports = { Slides, isIn, sectionsIn, hideCovered, FRAME, NO_LIST, UNCOVERED };
