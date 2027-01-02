/**
 * The pieces of a record (record.js), kept in columns. A book has millions of
 * letters, and an object with its fields for each took some 600 bytes. Here a
 * piece is an object that holds its number only; what it is asked for comes
 * from typed arrays. To the rest of the writer it is an object as any other:
 * itself in a Set, with fields to read and to set. What few pieces have
 * (`box`, `reads`, `unknown` …) is a property of the object as it always was.
 * One thing is different: `{ ...piece }` copies none of the columns.
 */

const KINDS = ['G', 'S', 'R', 'W', 'L'];
/** Bit of a flag that is set, and of one that is true. */
const FLAGS = ['soft', 'space', 'newline', 'cell', 'repeated', 'running', 'empty', 'shown'];
const [START, END, TURNED] = [0, 1, 2].map((n) => 1 << 2 * FLAGS.length + n);
/** The flags of a character that is told elsewhere or not at all. */
const UNTOLD = ['repeated', 'running'].reduce((all, name) => all | 2 << 2 * FLAGS.indexOf(name), 0);

/** Values that many pieces share, by number; 0 is undefined. */
class Shared {
  constructor() { Object.assign(this, { values: [undefined], numbers: new Map([[undefined, 0]]), last: undefined, number: 0 }); }

  numberOf(value) {
    if (value === this.last) return this.number;
    let n = this.numbers.get(value);
    if (n === undefined) this.numbers.set(value, n = this.values.push(value) - 1);
    this.last = value;
    this.number = n;
    return n;
  }
}

/** The column for small numbers when this one goes in too, else one with room for it. */
const fit = (column, n) => ((n >= 0 && n <= 0xffff) || column instanceof Int32Array ? column : Int32Array.from(column));

/**
 * { letter(…), other(…) }: make a piece of a character, and one of anything
 * else. Each record has columns, and with them a class, of its own. `expected`:
 * how many pieces there will be.
 */
function columns(expected) {
  let room = Math.max(expected, 16);
  let count = 0;
  const all = [];
  /** What the characters say: few different words. */
  const texts = new Shared();
  const sizes = new Shared();
  const streams = new Shared();
  const pdfFonts = new Shared();
  const languages = new Shared();
  /** The page's matrix a character was drawn under; the same one for most of a page. */
  const frames = new Shared();
  /** Of text that is turned: { turned, x, y, x2 }, along its own line. */
  const turns = new Map();
  let kind = new Uint8Array(room);
  let flags = new Uint32Array(room);
  let [offset, moment, order, pdfCode, follows] = Array.from({ length: 5 }, () => new Int32Array(room));
  let [file, line, font, code, stream, pdfFont, language, frame, text, size] = Array.from({ length: 10 }, () => new Uint16Array(room));
  let [place, px, py, px2] = Array.from({ length: 4 }, () => new Float64Array(room));

  const grown = (from) => { const to = new from.constructor(room); to.set(from); return to; };
  const grow = () => {
    room *= 2;
    [kind, flags, offset, moment, file, line, font, code, order, pdfCode, follows, stream, pdfFont, language, frame, text] = [kind, flags, offset, moment, file, line, font, code, order, pdfCode, follows, stream, pdfFont, language, frame, text].map(grown);
    [size, place, px, py, px2] = [size, place, px, py, px2].map(grown);
  };

  /** A length or a place: a page with one that is no number would be read in any order. */
  const finite = (v) => { if (!Number.isFinite(v)) throw new Error('damaged record'); return v; };

  class Piece {
    constructor(i) { this.i = i; }

    get kind() { return KINDS[kind[this.i]]; }
    /** Whether it is a character of the text (elements.js), which is asked oftener than all else. */
    get isText() { return kind[this.i] === 0 && (flags[this.i] & UNTOLD) === 0; }
    get offset() { return offset[this.i]; }
    get moment() { return moment[this.i]; }
    set moment(v) { moment[this.i] = v; }
    /** What a record says of a piece that is no character. */
    get arg() { return kind[this.i] ? code[this.i] : undefined; }

    get file() { return kind[this.i] ? undefined : file[this.i]; }
    set file(v) { (file = fit(file, v))[this.i] = v; }
    get line() { return kind[this.i] ? undefined : line[this.i]; }
    set line(v) { (line = fit(line, v))[this.i] = v; }
    get place() { return kind[this.i] ? undefined : place[this.i]; }
    set place(v) { place[this.i] = finite(v); }
    get font() { return kind[this.i] ? undefined : font[this.i]; }
    get code() { return kind[this.i] ? undefined : code[this.i]; }
    get language() { return languages.values[language[this.i]]; }

    get stream() { return streams.values[stream[this.i]]; }
    set stream(v) { const n = streams.numberOf(v); (stream = fit(stream, n))[this.i] = n; }
    get order() { return order[this.i] < 0 ? undefined : order[this.i]; }
    set order(v) { order[this.i] = v; }
    get text() { return texts.values[text[this.i]]; }
    set text(v) { const n = texts.numberOf(v); (text = fit(text, n))[this.i] = n; }

    /** The code in the PDF; null when there are several. */
    get pdfCode() { return pdfCode[this.i] === -1 ? undefined : pdfCode[this.i] === -2 ? null : pdfCode[this.i]; }
    set pdfCode(v) { pdfCode[this.i] = v ?? -2; }
    get follows() { return follows[this.i] === -1 ? undefined : follows[this.i] === -2 ? null : all[follows[this.i]]; }
    set follows(v) { follows[this.i] = v ? v.i : -2; }
    get pdfFont() { return pdfFonts.values[pdfFont[this.i]]; }
    set pdfFont(v) { const n = pdfFonts.numberOf(v); (pdfFont = fit(pdfFont, n))[this.i] = n; }
    get frame() { return frames.values[frame[this.i]]; }
    set frame(v) { const n = frames.numberOf(v); (frame = fit(frame, n))[this.i] = n; }

    get px() { return flags[this.i] & START ? px[this.i] : undefined; }
    set px(v) { px[this.i] = finite(v); flags[this.i] |= START; }
    get py() { return flags[this.i] & START ? py[this.i] : undefined; }
    set py(v) { py[this.i] = finite(v); }
    get size() { return flags[this.i] & START ? sizes.values[size[this.i]] : undefined; }
    set size(v) { const n = sizes.numberOf(finite(v)); (size = fit(size, n))[this.i] = n; }
    get px2() { return flags[this.i] & END ? px2[this.i] : undefined; }
    set px2(v) { px2[this.i] = finite(v); flags[this.i] |= END; }

    // text that is not turned has its line along the page: there these say what the ones above do
    get turned() { return flags[this.i] & TURNED ? turns.get(this.i).turned : flags[this.i] & START ? null : undefined; }
    set turned(v) {
      if (v) { turns.set(this.i, { turned: v, x: undefined, y: undefined, x2: this.x2 }); flags[this.i] |= TURNED; } else if (flags[this.i] & TURNED) { turns.delete(this.i); flags[this.i] &= ~TURNED; }
    }
    get x() { return flags[this.i] & TURNED ? turns.get(this.i).x : this.px; }
    set x(v) { if (flags[this.i] & TURNED) turns.get(this.i).x = v; }
    get y() { return flags[this.i] & TURNED ? turns.get(this.i).y : this.py; }
    set y(v) { if (flags[this.i] & TURNED) turns.get(this.i).y = v; }
    get x2() { return flags[this.i] & TURNED ? turns.get(this.i).x2 : this.px2; }
    set x2(v) { if (flags[this.i] & TURNED) turns.get(this.i).x2 = v; }
  }
  FLAGS.forEach((name, n) => {
    const [known, yes] = [1 << 2 * n, 2 << 2 * n];
    Object.defineProperty(Piece.prototype, name, {
      get() { const f = flags[this.i]; return f & known ? (f & yes) !== 0 : undefined; },
      set(v) { flags[this.i] = v ? flags[this.i] | known | yes : (flags[this.i] | known) & ~yes; },
    });
  });

  const add = (of, at, when) => {
    if (count === room) grow();
    const i = count++;
    kind[i] = KINDS.indexOf(of);
    offset[i] = at;
    moment[i] = when;
    // a number no column holds is no number of an engine
    if (offset[i] !== at || moment[i] !== when) throw new Error('damaged record');
    order[i] = pdfCode[i] = follows[i] = -1;
    const piece = new Piece(i);
    all.push(piece);
    return piece;
  };
  return {
    letter(at, when, inFile, onLine, where, ofFont, character, isSoft, itsLanguage) {
      const piece = add('G', at, when);
      const { i } = piece;
      (file = fit(file, inFile))[i] = inFile;
      (line = fit(line, onLine))[i] = onLine;
      (font = fit(font, ofFont))[i] = ofFont;
      (code = fit(code, character))[i] = character;
      if (file[i] !== inFile || line[i] !== onLine || font[i] !== ofFont || code[i] !== character) throw new Error('damaged record');
      place[i] = finite(where);
      piece.soft = isSoft;
      const n = languages.numberOf(itsLanguage);
      (language = fit(language, n))[i] = n;
      return piece;
    },
    other(of, at, when, arg) {
      const piece = add(of, at, when);
      (code = fit(code, arg))[piece.i] = arg;
      if (code[piece.i] !== arg) throw new Error('damaged record');
      return piece;
    },
  };
}

/** Something said of each of many pieces: a Map from pieces, by their number, in a fifth of the room. */
class ByPiece {
  /** `expected`: how many pieces there are. */
  constructor(expected) { this.all = new Array(expected); }

  has(piece) { return this.get(piece) !== undefined; }

  get(piece) { return this.all[piece?.i]; }

  set(piece, value) { this.all[piece.i] = value; }
}

module.exports = { columns, ByPiece, Shared };
