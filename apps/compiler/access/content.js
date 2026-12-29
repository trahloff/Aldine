/** Content streams: their operators, and where the text of a page stands. */
const { Lexer, Op } = require('./pdf.js');

const PATH = new Set(['m', 'l', 'c', 'v', 'y', 'h', 're']);
const PAINT = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*']);
/** Operators that draw something by themselves. */
const DRAW = new Set(['Do', 'sh', 'BI']);
const IDENTITY = [1, 0, 0, 1, 0, 0];

/** The matrix that applies `a` first, then `b`. */
const multiply = (a, b) => [
  a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
];

const isSpace = (c) => c === undefined || c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;

/** Behind the picture data of an inline image: `EI` as a word of its own. */
function inlineImageEnd(bytes, from) {
  let p = bytes.indexOf('ID', from, 'latin1');
  do { p = bytes.indexOf('EI', p + 1, 'latin1'); } while (p >= 0 && !(isSpace(bytes[p - 1]) && isSpace(bytes[p + 2])));
  return p < 0 ? bytes.length : p + 2;
}

/** The operators of PDF and how many operands each takes; undefined: any number. */
const OPERANDS = new Map([
  ...'b B b* B* BT BX EI EMC ET EX f F f* h ID n q Q s S T* W W* BI'.split(' ').map((op) => [op, 0]),
  ...'BMC CS cs Do G g gs i j J M MP ri sh Tc Tj TJ TL Tr Ts Tw Tz w \''.split(' ').map((op) => [op, 1]),
  ...'BDC d DP d0 l m Td TD Tf'.split(' ').map((op) => [op, 2]),
  ...'RG rg "'.split(' ').map((op) => [op, 3]), ...'K k re v y'.split(' ').map((op) => [op, 4]),
  ...'c cm d1 Tm'.split(' ').map((op) => [op, 6]), ...'SC sc SCN scn'.split(' ').map((op) => [op, undefined]),
]);

/**
 * [{ op, args, from, to }]: each operator with its operands and the bytes both
 * take. What is no operator of PDF is left out, and so are operands nothing
 * asks for: a package told of the wrong driver writes that driver's commands
 * into the page. Viewers pass over them, other readers lose their way.
 */
function operators(bytes) {
  const lex = new Lexer(bytes, 0, false);
  const out = [];
  let args = [];
  let starts = [];
  lex.skipSpace();
  let from = lex.p;
  for (let v; (v = lex.next()) !== undefined;) {
    if (!(v instanceof Op)) { args.push(v); starts.push(from); lex.skipSpace(); from = lex.p; continue; }
    if (v.op === 'BI') lex.p = inlineImageEnd(bytes, lex.p);
    if (OPERANDS.has(v.op)) {
      const count = OPERANDS.get(v.op) ?? args.length;
      if (args.length > count) { args = count ? args.slice(-count) : []; starts = count ? starts.slice(-count) : []; }
      // copies, without the room the lists had to grow: a book has millions
      out.push({ op: v.op, args: args.slice(), from: starts[0] ?? from, to: lex.p });
    }
    args = [];
    starts = [];
    lex.skipSpace();
    from = lex.p;
  }
  return out;
}

/** Colour operators: how many numbers a colour has, and as red, green and blue; other colour spaces are not told. */
const COLOURS = {
  g: ([w]) => [w, w, w],
  rg: (a) => a.slice(0, 3),
  k: ([c, m, y, k]) => [c, m, y].map((v) => (1 - v) * (1 - k)),
};
COLOURS.sc = COLOURS.scn = (a) => (a.every((v) => typeof v === 'number') && { 1: COLOURS.g, 3: COLOURS.rg, 4: COLOURS.k }[a.length]?.(a)) || null;

/** The spaces whose numbers are light or inks as `COLOURS` takes them. In a spot colour, a Separation, 1 is full ink and no white. */
const isPlainSpace = (name) => /^Device(Gray|RGB|CMYK)$/.test(name || '');

/** The text state of a stream, moved on operator by operator. */
class TextState {
  /** `fontOf(name)`: the font info (fonts.js) of a resource name, or null. */
  constructor(fontOf) {
    this.fontOf = fontOf;
    this.page = IDENTITY;
    this.text = IDENTITY;
    this.line = IDENTITY;
    this.font = null;
    this.size = 1;
    this.spacing = 0;
    /** The colours of areas and of lines: [red, green, blue]; null when nobody can say. */
    this.fill = this.stroke = [0, 0, 0];
    this.isPlainFill = this.isPlainStroke = true;
    /** How lines are drawn: their width, and the lengths of dashes and gaps. */
    this.width = 1;
    this.dashes = [];
    this.leading = 0;
    this.saved = [];
  }

  apply({ op, args: a }) {
    switch (op) {
      case 'q': this.saved.push([this.page, this.font, this.size, this.spacing, this.fill, this.stroke, this.isPlainFill, this.isPlainStroke, this.width, this.dashes, this.leading]); break;
      case 'Q': if (this.saved.length) [this.page, this.font, this.size, this.spacing, this.fill, this.stroke, this.isPlainFill, this.isPlainStroke, this.width, this.dashes, this.leading] = this.saved.pop(); break;
      case 'cm': this.page = multiply(a, this.page); break;
      case 'w': [this.width] = a; break;
      case 'd': this.dashes = Array.isArray(a[0]) && a[0].some((v) => v > 0) ? a[0] : []; break;
      case 'BT': this.text = this.line = IDENTITY; break;
      case 'TL': [this.leading] = a; break;
      case 'T*': case "'": case '"': this.text = this.line = multiply([1, 0, 0, 1, 0, -this.leading], this.line); break;
      case 'Td': case 'TD': if (op === 'TD') this.leading = -a[1]; this.text = this.line = multiply([1, 0, 0, 1, a[0], a[1]], this.line); break;
      case 'Tm': this.text = this.line = a; break;
      case 'Tc': this.spacing = a[0]; break;
      case 'Tf': this.font = this.fontOf(a[0]?.name); this.size = a[1]; break;
      case 'cs': this.isPlainFill = isPlainSpace(a[0]?.name); this.fill = this.isPlainFill ? [0, 0, 0] : null; break;
      case 'CS': this.isPlainStroke = isPlainSpace(a[0]?.name); this.stroke = this.isPlainStroke ? [0, 0, 0] : null; break;
      case 'g': case 'rg': case 'k': this.isPlainFill = true; this.fill = COLOURS[op](a); break;
      case 'G': case 'RG': case 'K': this.isPlainStroke = true; this.stroke = COLOURS[op.toLowerCase()](a); break;
      case 'sc': case 'scn': this.fill = this.isPlainFill ? COLOURS[op](a) : null; break;
      case 'SC': case 'SCN': this.stroke = this.isPlainStroke ? COLOURS[op.toLowerCase()](a) : null; break;
      default:
    }
  }

  move(x) { this.text = multiply([1, 0, 0, 1, x, 0], this.text); }

  /** Text space to page space at the current point. */
  matrix() { return multiply(this.text, this.page); }
}

module.exports = { operators, multiply, TextState, PATH, PAINT, DRAW };
