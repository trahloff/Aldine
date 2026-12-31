/** Reads the engine side's record (README.md, "The record"). */
const { append } = require('./lists.js');
const { TooDeep, MOST_PARTS, parseList } = require('./depth.js');

const { columns } = require('./letters.js');

const VERSION = 1;

/** `\xHH` back to the bytes. */
const unescape = (s) => s.replace(/\\x([0-9a-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
/** The record and the sources are read byte by byte; what is UTF-8 becomes text here. */
function utf8(s) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(s, 'latin1')); } catch { return older && !/[^\0-\xff]/.test(s) ? older.decode(Buffer.from(s, 'latin1')) : s; }
}

/** A letter that a font draws with its accent beside it is one character, as who searches for it types it: í of ı and an acute. */
const composed = (s) => s.replace(/(\p{Script=Latin})(\p{Mn}+)/gu, (_, letter, marks) => ((/^[\u0300-\u0315]/.test(marks) && { ı: 'i', ȷ: 'j' }[letter]) || letter).concat(marks).normalize('NFC'));

/** The names inputenc has for encodings from before UTF-8. */
const ENCODINGS = {
  cp1251: 'windows-1251', cp1250: 'windows-1250', cp1252: 'windows-1252', cp1257: 'windows-1257', ansinew: 'windows-1252', cp866: 'ibm866', 'koi8-r': 'koi8-r', 'koi8-u': 'koi8-u', 'koi8-ru': 'koi8-u',
  latin2: 'iso-8859-2', latin3: 'iso-8859-3', latin4: 'iso-8859-4', latin9: 'iso-8859-15', latin10: 'iso-8859-16', iso88595: 'iso-8859-5', 'iso-8859-7': 'iso-8859-7', applemac: 'macintosh', maccyr: 'x-mac-cyrillic',
};
/** What reads the document's own bytes where they are no UTF-8. */
let older = null;
/**
 * `name`: the encoding the document says it is written in, as inputenc calls
 * it; `typed`: the letters it gives to bytes itself, by \def, as a Map from the
 * byte's character.
 */
const readAs = (name, typed = new Map()) => {
  older = ENCODINGS[name] ? new TextDecoder(ENCODINGS[name]) : null;
  if (typed.size) { const others = older; older = { decode: (bytes) => [...bytes.toString('latin1')].map((c) => typed.get(c) || (others && c > '\x7f' ? others.decode(Buffer.from(c, 'latin1')) : c)).join('') }; }
};

/** A place in a file as one number that grows with it. */
const placeOf = (line, column) => line * 1048576 + column;

/** The lines of a buffer too large for one string. */
function* linesOf(bytes) {
  for (let from = 0; from < bytes.length;) {
    let to = bytes.indexOf(10, from);
    if (to < 0) to = bytes.length;
    yield bytes.latin1Slice(from, to);
    from = to + 1;
  }
}

/** How many lines tell of a piece. */
function countPieces(bytes) {
  let n = 0;
  for (let at = bytes.indexOf(10); at >= 0; at = bytes.indexOf(10, at + 1)) if (PIECE.has(bytes[at + 1])) n++;
  return n;
}
const PIECE = new Set(Buffer.from('GSRWL'));

/** Moments of a document whose saved boxes hold each other. */
const MOST_MOMENTS = 5e6;

/** What has an end: its code in capitals begins it, the small one ends it; `m` ends a formula's number as well. */
const NESTED = new Set('PMQDARCVIOY');

/** What happened after the moment `from` until `to` happens again after `at`: a box is shown that was made earlier. */
function repeat({ events, formulas }, at, from, to) {
  if (!(from >= 0 && from <= to && to < at)) throw new Error('damaged record');
  if (at + to - from > MOST_MOMENTS) throw new RangeError('too many moments');
  // what began before the box or ends after it is not shown again; what began last before it may have begun with it
  const open = [];
  const whole = new Set();
  for (let i = from; i <= to; i++) {
    const code = events[i]?.code;
    if (NESTED.has(code)) open.push(i);
    else if (code && NESTED.has(code.toUpperCase())) {
      const k = open.findLastIndex((j) => events[j].code === code.toUpperCase() || (code === 'm' && events[j].code === 'Q'));
      if (k < 0) continue;
      whole.add(i).add(open[k]);
      // environments and paragraphs may end in the order they began (buildTree)
      open.splice(k, code === 'p' || code === 'v' ? 1 : Infinity);
    } else if (i > from) whole.add(i);
  }
  // every moment has its event, also where nothing happens again: what is made then is looked for there
  for (let i = from; i <= to; i++) if (whole.has(i) || !events[at + i - from]) events[at + i - from] = whole.has(i) && events[i] ? { ...events[i] } : { ...events[at], code: '-', text: '' };
  const moved = (key, value) => (value && (value.t === '$' || value.t === 'lit') && value.n >= from && value.n <= to ? { ...value, n: value.n + at - from } : value);
  for (let i = from + 1; i <= to; i++) if (formulas[i]) formulas[at + i - from] = JSON.parse(JSON.stringify(formulas[i], moved));
}

/**
 * Whether the box shown at `at` is the page itself, as one is taken for when a
 * \usebox without its box went before: it holds the call of the output that
 * shows it. Nothing of it happens again.
 */
function isPage({ events }, at, from, to) {
  let depth = 0;
  for (let i = at - 1; i > from; i--) { const { code } = events[i]; if (code === 'o') depth++; else if (code === 'O' && !depth--) return i <= to; }
  return false;
}

const LINK_ENDS = 17; // pdf_end_link_node

/** A link over several lines has an annotation on each; all are from one moment. */
function linksOf(streams) {
  const links = [];
  let open = [];
  for (const { pieces } of streams) {
    for (const p of pieces) {
      if (p.kind === 'L') { open.push({ from: p.moment, to: Infinity, object: p.arg }); links.push(open.at(-1)); }
      if (p.kind !== 'W' || p.arg !== LINK_ENDS || !open.length) continue;
      const { from } = open.at(-1);
      for (const x of open) if (x.from === from) x.to = p.moment;
      open = open.filter((x) => x.from !== from);
    }
  }
  return links;
}

/**
 * {
 *   engine,
 *   files: [name],                       from 1
 *   events: [{ code, arg, file, line, column, place, text }],  by moment, from 1
 *   formulas: [math list],               by moment
 *   literals,                             whether a formula holds what \pdfliteral draws
 *   fonts: { id: name }, meanings: Map "font code" -> text,
 *   emoji: Map number -> text,            what a picture of a font shows, by the `arg` of its piece
 *   lacking: [{ moment, font, code }],    Unicode characters no page shows
 *   links: [{ from, to, object, isBare }], the moments a link was typed between; its annotation, where TeX told it; whether no letter is in it, where the notes of LuaLaTeX told it
 *   streams: [{ page, object, pieces }]
 * }
 * A piece is { kind: G|S|R|W|L, offset, moment } and for G file, place, font,
 * code, soft and, where TeX told it, the language's name if it is not the
 * document's; for W its kind and for L its object in `arg`.
 */
function readRecord(bytes) {
  const lines = linesOf(bytes);
  const head = /^aldine-tags (\d+) (\w+)$/.exec(lines.next().value || '');
  if (!head) throw new Error('not a record');
  if (Number(head[1]) !== VERSION) throw new Error(`record of version ${head[1]}`);
  const record = { engine: head[2], files: [''], events: [null], formulas: [], fonts: {}, meanings: new Map(), emoji: new Map(), lacking: [], links: [], streams: [] };
  const all = columns(countPieces(bytes));
  let pieces = null;
  let whole = false;
  let together = null;
  let left = 0;
  // what a page's own moments are counted on from, where it was taken for a box made earlier
  const pages = [];
  const momentOf = (n) => { const page = pages.findLast((x) => n >= x.at && n <= x.end); return page ? n - page.at + page.from : n; };
  for (const line of lines) {
    const f = line.split(' ', 10);
    switch (line[0]) {
      case 'G':
        pieces.push(all.letter(+f[1], momentOf(+f[2]), +f[3], +f[4], placeOf(+f[4], +f[5]), +f[6], +f[7], f[8] === '1', f[9]));
        if (left && left--) pieces.at(-1).reads = together;
        break;
      case 'A': pieces.at(-1).isLost = true; break;
      case 'C': together = { text: composed(utf8(unescape(line.slice(f[1].length + f[2].length + 4)))) }; left = +f[2]; break;
      case 'S': case 'R': case 'W': case 'L':
        pieces.push(all.other(f[0], +f[1], momentOf(+f[2]), f[3] === undefined ? 0 : +f[3]));
        break;
      case 'E': {
        const m = /^E (\d+) (.) (-?\d+) (\d+) (\d+) (\d+) ?(.*)$/.exec(line);
        // a document can write into its own record: a number of its choice would make the list of events huge
        if (!m || +m[1] !== record.events.length) throw new Error('damaged record');
        record.events[+m[1]] = { code: m[2], arg: +m[3], file: +m[4], line: +m[5], column: +m[6], place: placeOf(+m[5], +m[6]), text: m[7].trim() };
        if (m[2] === 'U') {
          const [at, from, to] = [+m[1], +m[3], +m[7]];
          if (from >= 0 && from <= to && to < at && isPage(record, at, from, to)) {
            if (at + to - from > MOST_MOMENTS) throw new RangeError('too many moments');
            pages.push({ at, end: at + to - from, from });
            for (let i = at; i <= at + to - from; i++) record.events[i] = { ...record.events[at], code: '-', text: '' };
          } else repeat(record, at, from, to);
        }
        break;
      }
      case 'T':
        record.formulas[+f[1]] = parseList(line.slice(f[1].length + 3));
        if (line.includes('"t":"lit"')) record.literals = true;
        break;
      case 'B': record.streams.push({ page: f[1] !== '0', object: +f[2], pieces: pieces = [] }); break;
      case 'M': record.lacking.push({ moment: +f[1], font: +f[2], code: +f[3] }); break;
      case 'K': record.links.push({ from: +f[1], to: +f[2], isBare: f[3] === '1' }); break;
      case 'N': record.files[+f[1]] = unescape(line.slice(f[1].length + 3)); break;
      case 'F': record.fonts[+f[1]] = line.slice(f[1].length + 3); break;
      case 'U': record.meanings.set(`${f[1]} ${f[2]}`, composed(utf8(unescape(line.slice(f[1].length + f[2].length + 4))))); break;
      case 'J': record.emoji.set(+f[1], utf8(unescape(line.slice(f[1].length + 3)))); break;
      case 'Z': whole = true; break;
      default:
    }
  }
  if (!whole) throw new Error('the record is not complete');
  if (record.streams.some((s) => s.pieces.some((p) => p.moment >= record.events.length))) throw new Error('damaged record');
  append(record.links, linksOf(record.streams));
  return record;
}

const BEGIN = new Set('OPIMDQARCVY');
/** End code -> the begin codes it closes. */
const END = { o: 'O', p: 'P', i: 'I', m: 'MQ', d: 'D', a: 'A', r: 'R', c: 'C', v: 'V', y: 'Y' };

/** Environments that make a box which stands in a line. */
const BOX = /^(minipage|adjustbox)$/;
/** Lists set in a line of the text. */
const IN_LINE = /^(enumerate\*|itemize\*|description\*|inparaenum|inparaitem|inparadesc)$/;
const hasCaption = (node) => node.seq.some((x) => (x.kind === 'X' ? /^KO?\b/.test(x.event.text) : typeof x === 'object' && hasCaption(x)));

/** Whether only environments lie between `inner` and `outer`. */
function onlyEnvironments(inner, outer) {
  for (let n = inner; n !== outer; n = n.up) if (n.kind !== 'V') return false;
  return true;
}

/**
 * The tree of what was open when. A node is { kind (begin code), from, to
 * (moments), event, text, up, seq }; seq holds its parts in order: moments
 * (numbers), nodes, and calls { kind: 'X', event, from }.
 *
 * Returns { root, at }: at[moment] is the innermost node open then.
 */
function buildTree(events, formulas) {
  const root = { kind: 'root', from: 0, seq: [0], depth: 0 };
  const at = [root];
  let node = root;

  const move = (part, from, to) => {
    from.seq.splice(from.seq.indexOf(part), 1);
    to.seq.push(part);
    part.up = to;
  };
  /** A minipage, or a list in the line, begins the paragraph it stands in, and TeX tells so inside it: what was made till now is the box's. */
  const enclose = (box, paragraph) => {
    move(paragraph, box, box.up);
    box.up.seq.splice(box.up.seq.indexOf(box), 1);
    for (const x of paragraph.seq) if (typeof x === 'object') x.up = box;
    for (let t = paragraph.from; t < at.length; t++) if (at[t] === paragraph) at[t] = box;
    append(box.seq, paragraph.seq);
    paragraph.seq = [box];
    box.up = paragraph;
  };
  const open = (code, event, t) => {
    // in a number's group, the number's own formula is no formula of its own
    if (code === 'M' && node.kind === 'Q' && !node.hasMath) { node.hasMath = true; return; }
    const n = { kind: code, from: t, event, text: event.text, seq: [], up: node, depth: node.depth + 1 };
    if (n.depth > MOST_PARTS) throw new TooDeep();
    // calls read while TeX looked for the next cell belong to that cell
    if (node.ahead) {
      if (code === 'R') n.ahead = node.ahead;
      else append(n.seq, node.ahead);
      node.ahead = null;
    }
    node.seq.push(n);
    node = n;
  };
  const close = (code, t) => {
    let n = node;
    while (n && !END[code].includes(n.kind) && !'OI'.includes(n.kind)) n = n.up;
    if (!n || !END[code].includes(n.kind)) return;
    n.to = t;
    let top = null;
    for (let c = node; c !== n; c = c.up) top = c;
    // a list or block begun inside a paragraph outlives it
    if (top && code === 'p' && node.kind === 'V' && onlyEnvironments(node, n)) move(top, n, n.up);
    // a paragraph begun in an environment goes on after it
    else if (top && code === 'v' && node.kind === 'P' && node === top) {
      const isListInLine = IN_LINE.test(n.text) && !n.seq.some((x) => x !== top && x.kind === 'P' && x.to > x.from + 1);
      if (n.text === 'BVerbatim' || isListInLine || (BOX.test(n.text) && hasCaption(top))) enclose(n, top);
      else move(top, n, n.up);
    }
    else {
      node = n.up;
      // a region ends inside a paragraph begun in it: the words after it are another's
      if (top && code === 'y' && top.kind === 'P') open('P', top.event, t);
    }
  };

  for (let t = 1; t < events.length; t++) {
    const e = events[t];
    if (e) {
      if (BEGIN.has(e.code)) open(e.code, e, t);
      else if (END[e.code]) close(e.code, t);
      else if (e.code === 'X') {
        const call = { kind: 'X', event: e, from: t };
        if (node.kind === 'A' || node.kind === 'R') (node.ahead ??= []).push(call);
        else node.seq.push(call);
      } else if (e.code === 's') node.columns = (node.columns || 1) + 1;
      node.seq.push(t);
    }
    at[t] = node;
  }
  formulas.forEach((list, t) => {
    let n = at[t];
    while (n && !'MQD'.includes(n.kind)) n = n.up;
    if (n) n.list = list;
  });
  return { root, at };
}

/** Whether `node` lies in the output routine: running heads, page numbers. */
function inOutput(node) {
  for (let n = node; n; n = n.up) if (n.kind === 'O') return true;
  return false;
}

module.exports = { LINK_ENDS, IN_LINE, linesOf, readRecord, buildTree, inOutput, placeOf, readAs, unescape, utf8, VERSION };
