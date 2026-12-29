/**
 * Reads and writes PDF files: enough for what TeX engines produce and for the
 * figures inside. Not a repairing reader: a damaged file throws. An encrypted
 * file is refused.
 *
 * Values: numbers, booleans, null, Name, Str, Ref, arrays, Map (dictionary),
 * Stream. In content streams also Op.
 */
const zlib = require('zlib');
const { append } = require('./lists.js');
const { TooDeep } = require('./depth.js');

/** No stream may inflate to more than this. */
const MAX_STREAM = 256 * 1024 * 1024;
/** Arrays and dictionaries inside each other; the reader recurses. */
const MAX_DEPTH = 200;

class Name { constructor(name) { this.name = name; } }
class Ref { constructor(num, gen) { this.num = num; this.gen = gen; } }
/** A string: its bytes are kept as text, a character for each, which takes a quarter of a Buffer's room. `hex`: how it is written. */
class Str {
  constructor(bytes, hex) { this.bytes = bytes; this.hex = hex; }

  get bytes() { return Buffer.from(this.latin1, 'latin1'); }
  set bytes(bytes) { this.latin1 = bytes.latin1Slice(); }
  get length() { return this.latin1.length; }
  /** The byte at a place; undefined behind the end. */
  at(i) { return i < this.latin1.length ? this.latin1.charCodeAt(i) : undefined; }
}
class Op { constructor(op, from, to) { this.op = op; this.from = from; this.to = to; } }
class Stream { constructor(dict, raw) { this.dict = dict; this.raw = raw; } }

const names = new Map();
function name(s) {
  let n = names.get(s);
  if (!n) names.set(s, n = new Name(s));
  return n;
}
const TENS = Array.from({ length: 16 }, (_, n) => 10 ** n);

/** A dictionary from an object; undefined entries are left out. */
const dict = (o) => new Map(Object.entries(o).filter(([, v]) => v !== undefined));

const SPACE = new Uint8Array(256);
for (const c of [0, 9, 10, 12, 13, 32]) SPACE[c] = 1;
const DELIMITER = new Uint8Array(256);
for (const c of '()<>[]{}/%') DELIMITER[c.charCodeAt(0)] = 1;
const isDigit = (c) => c >= 48 && c <= 57;
const hexValue = (c) => (isDigit(c) ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1);
const ESCAPES = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 };

class Lexer {
  /** `refs`: whether `1 0 R` is a reference; not so in content streams. */
  constructor(bytes, at = 0, refs = true) {
    this.b = bytes;
    this.p = at;
    this.refs = refs;
    this.depth = 0;
  }

  skipSpace() {
    const b = this.b;
    for (;;) {
      while (this.p < b.length && SPACE[b[this.p]]) this.p++;
      if (b[this.p] !== 37) return;
      while (this.p < b.length && b[this.p] !== 10 && b[this.p] !== 13) this.p++;
    }
  }

  wordEnd(p) {
    while (p < this.b.length && !SPACE[this.b[p]] && !DELIMITER[this.b[p]]) p++;
    return p;
  }

  /** The next value, or undefined at the end. */
  next() {
    this.skipSpace();
    const b = this.b;
    const at = this.p;
    if (at >= b.length) return undefined;
    const c = b[at];
    if (c === 47) return this.name();
    if (c === 40) return this.string();
    if (c === 60) return b[at + 1] === 60 ? this.nested(() => this.dict()) : this.hexString();
    if (c === 91) return this.nested(() => this.array());
    if (DELIMITER[c]) { this.p++; return new Op(String.fromCharCode(c), at, at + 1); }
    const plain = this.number(at);
    if (plain !== null) return (this.refs && isDigit(c) && Number.isInteger(plain) && this.refAfter(plain)) || plain;
    this.p = this.wordEnd(at);
    const word = b.latin1Slice(at, this.p);
    if (isDigit(c) || c === 43 || c === 45 || c === 46) {
      const v = Number(word);
      if (!Number.isNaN(v)) return (this.refs && isDigit(c) && Number.isInteger(v) && this.refAfter(v)) || v;
      const loose = parseFloat(word); // "1.2-3", as some drawing programs write
      if (!Number.isNaN(loose)) return loose;
    }
    if (word === 'true') return true;
    if (word === 'false') return false;
    if (word === 'null') return null;
    return new Op(word, at, this.p);
  }

  /** The number at `at` when it is written plainly in up to 15 digits, with which the division is exact; or null, and nothing is read. */
  number(at) {
    const b = this.b;
    let p = at;
    const isNegative = b[p] === 45;
    if (isNegative || b[p] === 43) p++;
    let v = 0;
    let digits = 0;
    let point = -1;
    for (; ; p++) {
      const c = b[p];
      if (c >= 48 && c <= 57) { v = 10 * v + c - 48; digits++; } else if (c === 46 && point < 0) point = digits; else break;
    }
    if (!digits || digits > 15 || (p < b.length && !SPACE[b[p]] && !DELIMITER[b[p]])) return null;
    this.p = p;
    if (point >= 0) v /= TENS[digits - point];
    return isNegative ? -v : v;
  }

  nested(read) {
    if (++this.depth > MAX_DEPTH) throw new TooDeep();
    const v = read();
    this.depth--;
    return v;
  }

  /** The reference whose object number has just been read, or null. */
  refAfter(num) {
    const b = this.b;
    let p = this.p;
    while (SPACE[b[p]]) p++;
    const from = p;
    let gen = 0;
    while (isDigit(b[p])) gen = gen * 10 + b[p++] - 48;
    if (p === from) return null;
    while (SPACE[b[p]]) p++;
    if (b[p] !== 82 || (p + 1 < b.length && !SPACE[b[p + 1]] && !DELIMITER[b[p + 1]])) return null;
    this.p = p + 1;
    return new Ref(num, gen);
  }

  name() {
    const b = this.b;
    const end = this.wordEnd(this.p + 1);
    let s = '';
    for (let p = this.p + 1; p < end; p++) {
      if (b[p] === 35 && hexValue(b[p + 1]) >= 0 && hexValue(b[p + 2]) >= 0) {
        s += String.fromCharCode(hexValue(b[p + 1]) * 16 + hexValue(b[p + 2]));
        p += 2;
      } else s += String.fromCharCode(b[p]);
    }
    this.p = end;
    return name(s);
  }

  dict() {
    this.p += 2;
    const d = new Map();
    for (;;) {
      this.skipSpace();
      if (this.p >= this.b.length || this.b[this.p] === 62) { this.p += 2; return d; }
      const key = this.next();
      if (!(key instanceof Name)) return d;
      d.set(key.name, this.next());
    }
  }

  array() {
    this.p++;
    const a = [];
    for (;;) {
      this.skipSpace();
      if (this.p >= this.b.length) return a;
      if (this.b[this.p] === 93) { this.p++; return a.slice(); } // without the room it had to grow
      a.push(this.next());
    }
  }

  hexString() {
    const b = this.b;
    const out = [];
    const places = [];
    let high = -1;
    let p = this.p + 1;
    for (; p < b.length && b[p] !== 62; p++) {
      const v = hexValue(b[p]);
      if (v < 0) continue;
      if (high < 0) { high = v; places.push(p); } else { out.push(high * 16 + v); high = -1; }
    }
    if (high >= 0) out.push(high * 16);
    this.p = p + 1;
    const s = new Str(Buffer.from(out), true);
    s.places = places.slice();
    return s;
  }

  /** `places` of a Str: where each of its bytes stands. */
  string() {
    const b = this.b;
    const out = [];
    const places = [];
    let depth = 1;
    let p = this.p + 1;
    while (p < b.length) {
      const c = b[p];
      const at = p++;
      if (c === 92) {
        const e = b[p++];
        if (e >= 48 && e <= 55) {
          let v = e - 48;
          for (let k = 1; k < 3 && b[p] >= 48 && b[p] <= 55; k++) v = v * 8 + b[p++] - 48;
          out.push(v & 255);
          places.push(at);
        } else if (e === 13) { if (b[p] === 10) p++; } else if (e !== 10) { out.push(ESCAPES[e] ?? e); places.push(at); }
        continue;
      }
      if (c === 40) depth++;
      else if (c === 41 && --depth === 0) break;
      out.push(c);
      places.push(at);
    }
    this.p = p;
    const s = new Str(Buffer.from(out), false);
    s.places = places.slice();
    return s;
  }
}

/** The bytes in memory of their own: zlib gives a part of 64 kB, and Node puts small buffers together in one of that size, all of which would stay. */
function kept(bytes) {
  const own = Buffer.allocUnsafeSlow(bytes.length);
  bytes.copy(own);
  return own;
}

function inflate(b) {
  try { return zlib.inflateSync(b, { maxOutputLength: MAX_STREAM }); } catch (err) {
    if (err.code === 'ERR_BUFFER_TOO_LARGE') throw err;
    return zlib.inflateSync(b, { finishFlush: zlib.constants.Z_SYNC_FLUSH, maxOutputLength: MAX_STREAM });
  }
}

/** Undoes the PNG predictors (10 to 15); TIFF's is not used by streams read here. */
function unpredict(b, parms) {
  if ((parms?.get('Predictor') || 1) < 10) return b;
  const bits = (parms.get('Colors') || 1) * (parms.get('BitsPerComponent') || 8);
  const step = Math.max(1, bits >> 3);
  const width = Math.ceil((parms.get('Columns') || 1) * bits / 8);
  const rows = Math.floor(b.length / (width + 1));
  const out = Buffer.alloc(rows * width);
  for (let r = 0; r < rows; r++) {
    const kind = b[r * (width + 1)];
    for (let i = 0; i < width; i++) {
      const at = r * width + i;
      const left = i >= step ? out[at - step] : 0;
      const up = r ? out[at - width] : 0;
      const corner = r && i >= step ? out[at - width - step] : 0;
      let add = 0;
      if (kind === 1) add = left;
      else if (kind === 2) add = up;
      else if (kind === 3) add = (left + up) >> 1;
      else if (kind === 4) {
        const p = left + up - corner;
        const [a, u, c] = [left, up, corner].map((v) => Math.abs(p - v));
        add = a <= u && a <= c ? left : u <= c ? up : corner;
      }
      out[at] = b[r * (width + 1) + 1 + i] + add;
    }
  }
  return out;
}

function ascii85(b) {
  const out = [];
  let group = [];
  const value = () => group.reduce((a, x) => a * 85 + x, 0);
  const bytes = (v) => [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255];
  for (const c of b) {
    if (c === 126) break;
    if (SPACE[c]) continue;
    if (c === 122 && !group.length) { out.push(0, 0, 0, 0); continue; }
    group.push(c - 33);
    if (group.length === 5) { append(out, bytes(value())); group = []; }
  }
  if (group.length > 1) {
    const n = group.length;
    while (group.length < 5) group.push(84);
    append(out, bytes(value()).slice(0, n - 1));
  }
  return Buffer.from(out);
}

class Pdf {
  constructor(bytes) {
    this.b = bytes;
    /** object number -> [1, offset] in the file, [2, object stream, index] in a stream, [3] made here */
    this.places = new Map();
    this.objects = new Map();
    this.trailer = new Map();
    const tail = bytes.latin1Slice(Math.max(0, bytes.length - 2048));
    const start = [...tail.matchAll(/startxref\s+(\d+)/g)].pop();
    if (!start) throw new Error('no startxref');
    const seen = new Set();
    for (let p = Number(start[1]); p !== undefined && !seen.has(p);) { seen.add(p); p = this.readXref(p); }
    if (this.trailer.has('Encrypt')) throw new Error('encrypted');
    this.last = 0;
    for (const n of this.places.keys()) if (n > this.last) this.last = n;
  }

  /** Reads one cross-reference section; returns where the previous one is. */
  readXref(p) {
    const lex = new Lexer(this.b, p);
    const first = lex.next();
    if (first instanceof Op && first.op === 'xref') return this.readXrefTable(lex);
    const stream = this.objectAt(p);
    if (!(stream instanceof Stream)) throw new Error('no cross-reference section');
    const d = stream.dict;
    const widths = d.get('W');
    const index = d.get('Index') || [0, d.get('Size')];
    const b = this.data(stream);
    let q = 0;
    const read = (n) => { let v = 0; while (n--) v = v * 256 + b[q++]; return v; };
    for (let i = 0; i < index.length; i += 2) {
      for (let k = 0; k < index[i + 1] && q < b.length; k++) {
        const entry = [widths[0] ? read(widths[0]) : 1, read(widths[1]), read(widths[2])];
        if (!this.places.has(index[i] + k)) this.places.set(index[i] + k, entry);
      }
    }
    this.addTrailer(d, ['W', 'Index', 'Filter', 'Length', 'DecodeParms', 'Type']);
    return d.get('Prev');
  }

  readXrefTable(lex) {
    for (;;) {
      const from = lex.next();
      if (from instanceof Op || from === undefined) break;
      const count = lex.next();
      for (let i = 0; i < count; i++) {
        const offset = lex.next();
        lex.next();
        const kind = lex.next();
        if (!(kind instanceof Op)) throw new Error('damaged cross-reference table');
        if (!this.places.has(from + i)) this.places.set(from + i, kind.op === 'n' ? [1, offset] : [0]);
      }
    }
    const d = lex.next();
    if (!(d instanceof Map)) throw new Error('no trailer');
    this.addTrailer(d, []);
    if (d.has('XRefStm')) this.readXref(d.get('XRefStm'));
    return d.get('Prev');
  }

  addTrailer(d, without) {
    for (const [k, v] of d) if (!this.trailer.has(k) && !without.includes(k)) this.trailer.set(k, v);
  }

  /** The object whose `N G obj` stands at offset `p`. */
  objectAt(p) {
    const lex = new Lexer(this.b, p);
    lex.next(); lex.next(); lex.next();
    const v = lex.next();
    if (!(v instanceof Map)) return v;
    lex.skipSpace();
    if (this.b.latin1Slice(lex.p, lex.p + 6) !== 'stream') return v;
    let from = lex.p + 6;
    if (this.b[from] === 13) from++;
    if (this.b[from] === 10) from++;
    let length = this.get(v.get('Length'));
    if (typeof length !== 'number' || !this.b.latin1Slice(from + length, from + length + 20).trimStart().startsWith('endstream')) {
      length = this.b.indexOf('endstream', from, 'latin1') - from;
      if (length < 0) throw new Error('a stream does not end');
    }
    return new Stream(v, this.b.subarray(from, from + length));
  }

  /** `v`, or the object it refers to. */
  get(v) {
    for (let n = 0; v instanceof Ref; n++) {
      if (n > 50) return null;
      v = this.object(v.num);
    }
    return v;
  }

  object(num) {
    if (this.objects.has(num)) return this.objects.get(num);
    this.objects.set(num, null); // what an object that needs itself gets
    const place = this.places.get(num);
    let v = null;
    if (place?.[0] === 1) v = this.objectAt(place[1]);
    else if (place?.[0] === 2) v = this.objectsIn(place[1]).get(num) ?? null;
    this.objects.set(num, v);
    return v;
  }

  objectsIn(num) {
    const s = this.object(num);
    if (!(s instanceof Stream)) return new Map();
    if (s.objects) return s.objects;
    const b = this.data(s);
    const lex = new Lexer(b);
    const first = this.get(s.dict.get('First'));
    const heads = [];
    for (let i = this.get(s.dict.get('N')); i > 0 && lex.p < first; i--) heads.push([lex.next(), lex.next()]);
    s.objects = new Map(heads.map(([n, at]) => [n, new Lexer(b, first + at).next()]));
    return s.objects;
  }

  /** The bytes of a stream without its filters. Throws for a picture's (DCT, JPX …). */
  data(s) {
    if (s.plain) return s.plain;
    const list = (v) => { const x = this.get(v); return x === null || x === undefined ? [] : Array.isArray(x) ? x : [x]; };
    const parms = list(s.dict.get('DecodeParms'));
    let b = s.raw;
    list(s.dict.get('Filter')).forEach((f, i) => {
      const filter = this.get(f).name;
      if (filter === 'FlateDecode' || filter === 'Fl') b = unpredict(inflate(b), this.get(parms[i]));
      else if (filter === 'ASCIIHexDecode') b = Buffer.from(b.latin1Slice().replace(/[^0-9a-fA-F]/g, ''), 'hex');
      else if (filter === 'ASCII85Decode') b = ascii85(b);
      else throw new Error(`filter ${filter}`);
    });
    return (s.plain = b === s.raw ? b : kept(b));
  }

  setData(s, bytes) {
    s.plain = kept(bytes);
    s.raw = kept(zlib.deflateSync(bytes));
    s.dict.set('Filter', name('FlateDecode'));
    s.dict.delete('DecodeParms');
    s.dict.set('Length', s.raw.length);
  }

  /** Adds an object; returns its reference. */
  add(v) {
    this.objects.set(++this.last, v);
    this.places.set(this.last, [3]);
    return new Ref(this.last, 0);
  }

  set(ref, v) { this.objects.set(ref.num, v); }

  /** Adds a stream. `readable`: uncompressed, as XMP metadata has to be. */
  addStream(entries, bytes, readable = false) {
    const s = new Stream(dict(entries), bytes);
    if (readable) s.dict.set('Length', bytes.length);
    else this.setData(s, bytes);
    return this.add(s);
  }

  /** The pages in order: [{ ref, dict }], with what they inherit written into each. */
  pages() {
    const out = [];
    const seen = new Set();
    const walk = (ref, inherited) => {
      const d = this.get(ref);
      if (!(d instanceof Map) || seen.has(d)) return;
      seen.add(d);
      const own = { ...inherited };
      for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) if (d.has(k)) own[k] = d.get(k);
      if (d.has('Kids')) { for (const kid of this.get(d.get('Kids'))) walk(kid, own); return; }
      for (const k in own) if (!d.has(k)) d.set(k, own[k]);
      out.push({ ref, dict: d });
    };
    walk(this.root().get('Pages'), {});
    return out;
  }

  root() {
    const root = this.get(this.trailer.get('Root'));
    if (!(root instanceof Map)) throw new Error('no document catalog');
    return root;
  }

  /** The file with everything the catalog reaches, and nothing else. */
  save(version) {
    const reached = new Set();
    const queue = [this.trailer.get('Root'), this.trailer.get('Info')];
    const visit = (v) => {
      if (v instanceof Ref) {
        if (!reached.has(v.num)) { reached.add(v.num); queue.push(this.object(v.num)); }
      } else if (Array.isArray(v)) v.forEach(visit);
      else if (v instanceof Map) v.forEach(visit);
      else if (v instanceof Stream) visit(v.dict);
    };
    while (queue.length) visit(queue.pop());

    const out = [Buffer.from(`%PDF-${version}\n%\xe2\xe3\xcf\xd3\n`, 'latin1')];
    let at = out[0].length;
    const put = (...parts) => { for (const b of parts) { out.push(b); at += b.length; } };
    const ascii = (s) => Buffer.from(s, 'latin1');
    const entries = new Map();
    let small = [];
    const putSmall = () => {
      if (!small.length) return;
      const num = ++this.last;
      let head = '';
      let offset = 0;
      const bodies = [];
      small.forEach(([n, b], i) => {
        head += `${n} ${offset} `;
        entries.set(n, [2, num, i]);
        bodies.push(b, ascii('\n'));
        offset += b.length + 1;
      });
      const raw = zlib.deflateSync(Buffer.concat([ascii(`${head}\n`), ...bodies]));
      entries.set(num, [1, at, 0]);
      put(ascii(`${num} 0 obj\n<</Type/ObjStm/N ${small.length}/First ${head.length + 1}/Filter/FlateDecode/Length ${raw.length}>>\nstream\n`), raw, ascii('\nendstream\nendobj\n'));
      small = [];
    };
    for (const n of [...reached].sort((a, b) => a - b)) {
      const v = this.object(n);
      if (v instanceof Stream) {
        v.dict.set('Length', v.raw.length);
        entries.set(n, [1, at, 0]);
        put(ascii(`${n} 0 obj\n`), serialise(v.dict), ascii('\nstream\n'), v.raw, ascii('\nendstream\nendobj\n'));
      } else {
        small.push([n, serialise(v)]);
        if (small.length === 200) putSmall();
      }
    }
    putSmall();

    const num = ++this.last;
    entries.set(num, [1, at, 0]);
    const index = [0, 1];
    const rows = [Buffer.from([0, 0, 0, 0, 0, 0, 255])];
    for (const n of [...entries.keys()].sort((a, b) => a - b)) {
      const [kind, where, i] = entries.get(n);
      if (index[index.length - 2] + index[index.length - 1] === n) index[index.length - 1]++;
      else index.push(n, 1);
      const row = Buffer.alloc(7);
      row[0] = kind;
      row.writeUInt32BE(where, 1);
      row.writeUInt16BE(i, 5);
      rows.push(row);
    }
    const raw = zlib.deflateSync(Buffer.concat(rows));
    const d = dict({
      Type: name('XRef'), Size: num + 1, W: [1, 4, 2], Index: index,
      Root: this.trailer.get('Root'), Info: this.trailer.get('Info'), ID: this.trailer.get('ID'),
      Filter: name('FlateDecode'), Length: raw.length,
    });
    const startxref = at;
    put(ascii(`${num} 0 obj\n`), serialise(d), ascii('\nstream\n'), raw, ascii(`\nendstream\nendobj\nstartxref\n${startxref}\n%%EOF\n`));
    return Buffer.concat(out);
  }
}

/** Six decimals, and seven digits of a small number: the matrix of a pattern may have .00283329 for a cell of 7200 units. */
function number(v) {
  if (Number.isInteger(v)) return String(v);
  const decimals = v ? Math.min(20, Math.max(6, 6 - Math.floor(Math.log10(Math.abs(v))))) : 0;
  const s = v.toFixed(decimals).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
}

function literal(bytes) {
  let s = '(';
  for (const c of bytes) {
    if (c === 40 || c === 41 || c === 92) s += `\\${String.fromCharCode(c)}`;
    else if (c < 32 || c > 126) s += `\\${c.toString(8).padStart(3, '0')}`;
    else s += String.fromCharCode(c);
  }
  return `${s})`;
}

function write(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number') return number(v);
  if (typeof v === 'boolean') return String(v);
  if (v instanceof Name) return `/${v.name.replace(/[^!-~]|[()<>[\]{}/%#]/g, (c) => `#${c.charCodeAt(0).toString(16).padStart(2, '0')}`)}`;
  if (v instanceof Ref) return `${v.num} ${v.gen} R`;
  if (v instanceof Str) return v.hex ? `<${v.bytes.toString('hex')}>` : literal(v.bytes);
  if (Array.isArray(v)) return `[${v.map(write).join(' ')}]`;
  if (v instanceof Op) return v.op;
  if (v instanceof Map) {
    let s = '<<';
    for (const [k, x] of v) {
      const t = write(x);
      s += write(name(k)) + (/^[\w.+-]/.test(t) ? ' ' : '') + t;
    }
    return `${s}>>`;
  }
  throw new Error('not a PDF value');
}
const serialise = (v) => Buffer.from(write(v), 'latin1');

/** A text string: plain when ASCII, else UTF-16 with its mark. A private code has no words and is left out. */
function textString(text) {
  const s = text.replace(/[\ue000-\uf8ff]/g, '');
  if (/^[\x20-\x7e]*$/.test(s)) return new Str(Buffer.from(s, 'latin1'), false);
  return new Str(Buffer.from(`\ufeff${s}`, 'utf16le').swap16(), true);
}

/** The words of a text string. */
function textOfString({ bytes }) {
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return Buffer.from(bytes.subarray(2, bytes.length & ~1)).swap16().toString('utf16le');
  return bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3).toString('utf8') : Buffer.from(bytes).toString('latin1');
}

module.exports = { Pdf, Lexer, Name, Ref, Str, Op, Stream, name, dict, number, serialise, textString, textOfString, MAX_STREAM };
