/**
 * Reads the PDF a pdfTeX is still writing and takes single pages out of it.
 *
 * pdfTeX writes a page's objects when it ships the page, and the fonts only
 * at the end of the document. live.c gives every run a file of its own that
 * starts where its parent stopped, at the same offsets, so a document is a
 * chain of files, and an object may begin in one and end in the next. Object streams are off in these runs (live.js).
 */
const crypto = require('crypto');
const fs = require('fs');
const zlib = require('zlib');

const REF = /(\d{1,10}) 0 R\b/g;
const OBJ = /^\s*(\d+) 0 obj/;
const STREAM = Buffer.from('\nstream\n');
const ENDOBJ = Buffer.from('endobj');
const ENDSTREAM = Buffer.from('\nendstream');

/** A document that would keep its reader busy for too long. */
class TooLarge extends Error {}

/** One run's part of the PDF: the objects it wrote, found in file order. */
class Part {
  constructor(file, from, parent) {
    this.file = file;
    this.from = from;
    this.parent = parent;
    this.fd = null;
    this.objects = new Map(); // number -> { at, end, head, start, length }
    this.pages = [];
    this.begin(from);
  }

  /** This run's bytes start at `from`; its first object where the parent's last whole one ends. */
  begin(from) {
    this.from = from;
    this.at = this.parent && from ? this.parent.edge(from) : from;
    this.top = this.parent ? this.parent.topBefore(from) : 0;
  }

  /** End of the last whole object before `offset`. */
  edge(offset) {
    let end = this.parent ? this.parent.edge(Math.min(this.from, offset)) : 0;
    for (const o of this.objects.values()) if (o.end <= offset && o.end > end) end = o.end;
    return end;
  }

  /** The file's handle, or null while the engine has not made it: it does at the first page. */
  open() {
    if (this.fd === null) { try { this.fd = fs.openSync(this.file, 'r'); } catch (err) { if (err.code !== 'ENOENT') throw err; } }
    return this.fd;
  }

  close() {
    if (this.fd !== null) fs.closeSync(this.fd);
    this.fd = null;
  }

  read(at, n) {
    if (at < this.from && this.parent) {
      const own = at + n - this.from;
      const before = this.parent.read(at, own > 0 ? this.from - at : n);
      return own > 0 ? Buffer.concat([before, this.read(this.from, own)]) : before;
    }
    if (this.open() === null) return Buffer.alloc(0);
    const b = Buffer.allocUnsafe(n);
    return b.subarray(0, fs.readSync(this.open(), b, 0, n, at));
  }

  /** Where the stream starting at `start` ends, or -1 while the file does not have it whole. */
  endOf(start, size) {
    for (let at = start, n = 65536; at < size && at - start < STREAM_MAX; at += n - ENDSTREAM.length, n = Math.min(4 * n, 1 << 24)) {
      const k = this.read(at, Math.min(n, size - at)).indexOf(ENDSTREAM);
      if (k >= 0) return at + k - start;
    }
    return -1;
  }

  /** Take in what the engine has written since. An object that is not whole yet waits for the next call. */
  scan() {
    if (this.open() === null) return;
    const size = fs.fstatSync(this.fd).size;
    let b = Buffer.alloc(0), base = this.at;
    const need = (at, n) => { // b holds [at, at + n), as far as the file goes
      if (at < base || at + n > base + b.length) { b = this.read(at, Math.max(n, 65536)); base = at; }
    };
    while (this.at < size) {
      let n = 4096, head = null, start = 0, length = -1, end = -1;
      need(this.at, n);
      if (this.at === 0) {
        const skip = /^%PDF-[^\n]*\n(?:%[^\n]*\n)?/.exec(b.toString('latin1', this.at - base, this.at - base + 64));
        if (skip) { this.at += skip[0].length; need(this.at, n); }
      }
      for (;; n *= 4) {
        need(this.at, n);
        const o = this.at - base, seen = b.subarray(o, o + n);
        const s = seen.indexOf(STREAM), e = seen.indexOf(ENDOBJ);
        if (s >= 0 && (e < 0 || s < e)) { head = seen.toString('latin1', 0, s + 1); start = this.at + s + STREAM.length; break; }
        if (e >= 0) { head = seen.toString('latin1', 0, e); end = this.at + e + ENDOBJ.length; break; }
        if (this.at + n >= size) return;
        if (n > HEAD_MAX) throw new TooLarge('an object of the PDF is too large');
      }
      if (head.length > HEAD_MAX) throw new TooLarge('an object of the PDF is too large');
      const m = OBJ.exec(head);
      if (!m) { this.at = size; return; } // the cross-reference table: nothing follows
      if (start) {
        const direct = /\/Length\s+(\d+)(?!\s+\d+\s+R)\b/.exec(head);
        if (direct) length = Number(direct[1]);
        else if (/\/Length\s+\d+\s+\d+\s+R/.test(head)) {
          length = this.endOf(start, size);
          if (length < 0) return;
        } else return; // pdfTeX fills the length in when the stream is complete
        if (length > STREAM_MAX) throw new TooLarge('a stream of the PDF is too large');
        const tail = this.read(start + length, 64);
        const e = tail.indexOf(ENDOBJ);
        if (e < 0) return;
        end = start + length + e + ENDOBJ.length;
      }
      const num = Number(m[1]);
      const obj = { n: num, at: this.at, end, head: head.slice(m[0].length), start, length };
      this.objects.set(num, obj);
      if (this.objects.size > OBJECTS_MAX) throw new TooLarge('the PDF has too many objects');
      if (num > this.top) this.top = num;
      if (/\/Type\s*\/Page\b/.test(obj.head)) this.pages.push(obj);
      this.at = end;
      if (this.at < size) { need(this.at, 1); if (b[this.at - base] === 10) this.at++; }
    }
  }

  topBefore(offset) {
    let top = this.parent ? this.parent.topBefore(Math.min(this.from, offset)) : 0;
    for (const o of this.objects.values()) if (o.end <= offset && o.n > top) top = o.n;
    return top;
  }

  /** Object `n` as this run sees it: its own, or an ancestor's from before the runs parted. */
  find(n, before = Infinity) {
    const o = this.objects.get(n);
    if (o && o.end <= before) return { obj: o, part: this };
    return this.parent ? this.parent.find(n, Math.min(before, this.from)) : null;
  }

  /**
   * Up to which number this run's objects are those of `other`: pdfTeX hands
   * the numbers out in order, so from where the two parted they differ.
   */
  sharedWith(other) {
    const limits = new Map();
    let b = Infinity;
    for (let p = other; p; b = Math.min(b, p.from), p = p.parent) limits.set(p, b);
    b = Infinity;
    for (let p = this; p; b = Math.min(b, p.from), p = p.parent) if (limits.has(p)) return p.topBefore(Math.min(b, limits.get(p)));
    return 0;
  }

  pageList(before = Infinity) {
    const own = this.pages.filter((p) => p.end <= before);
    return this.parent ? [...this.parent.pageList(Math.min(before, this.from)), ...own] : own;
  }

  stream(o) { return o.start ? this.read(o.start, o.length) : null; }
}

/** A code of a font with two bytes per character, as usedCodes and codesOf count it. */
const WIDE = 0x10000;

/** The character codes a content stream shows, per font name; a <hex> string counts both as single bytes and as pairs. */
function usedCodes(content) {
  const used = new Map();
  let font = null, name = '';
  const n = content.length;
  const add = (c) => { if (font) font.add(c); };
  for (let i = 0; i < n;) {
    const c = content[i];
    if (c === 0x28) { // (string)
      let depth = 1;
      for (i++; i < n && depth; i++) {
        const d = content[i];
        if (d === 0x5c) {
          const e = content[++i];
          if (e >= 0x30 && e <= 0x37) {
            let v = 0, k = 0;
            for (; k < 3 && content[i] >= 0x30 && content[i] <= 0x37; k++, i++) v = v * 8 + content[i] - 0x30;
            i--;
            add(v & 255);
          } else add({ 0x6e: 10, 0x72: 13, 0x74: 9, 0x62: 8, 0x66: 12 }[e] ?? e);
        } else if (d === 0x28) { depth++; add(d); } else if (d === 0x29) { if (--depth) add(d); } else add(d);
      }
    } else if (c === 0x3c && content[i + 1] !== 0x3c) { // <hex>
      const e = content.indexOf(0x3e, i);
      if (e < 0) break;
      const hex = content.toString('latin1', i + 1, e).replace(/\s/g, '');
      for (const h of hex.match(/../g) ?? []) add(parseInt(h, 16));
      for (const h of hex.match(/..../g) ?? []) add(WIDE + parseInt(h, 16));
      i = e + 1;
    } else if (c === 0x2f) { // /Name
      let e = i + 1;
      while (e < n && content[e] > 32 && !'/[]()<>{}%'.includes(String.fromCharCode(content[e]))) e++;
      name = content.toString('latin1', i + 1, e);
      i = e;
    } else if (c === 0x54 && content[i + 1] === 0x66 && content[i + 2] <= 32) { // Tf
      font = used.get(name);
      if (!font) used.set(name, font = new Set());
      i += 2;
    } else if (c === 0x42 && content[i + 1] === 0x49 && content[i + 2] <= 32) { // inline image: nothing to read in it
      const e = content.indexOf('EI', i + 2);
      if (e < 0) break;
      i = e + 2;
    } else i++;
  }
  return used;
}

/** A document can put any bytes into its PDF: nothing here may take its word for a size. */
const STREAM_MAX = 256 * 1024 * 1024;
const CONTENT_MAX = 64 * 1024 * 1024;
const HEAD_MAX = 4 * 1024 * 1024;
const OBJECTS_MAX = 400_000;
/** A larger page is left to the full typeset; the app takes 16 MB with what holds the page together. */
const PAGE_MAX = 15 * 1024 * 1024;
/** Fonts kept of the last finished run; a page with others waits until the engine has written them. */
const FONTS_MAX = 48 * 1024 * 1024;
const inflate = (o, raw) => (/\/FlateDecode/.test(o.head) ? zlib.inflateSync(raw, { maxOutputLength: CONTENT_MAX }) : raw);

/** Objects reachable from `n`, in an order that starts with it; null when they are too much to send with a page. `read`: those read already. */
function closure(find, n, read) {
  const out = new Map();
  const todo = [n];
  let sum = 0;
  while (todo.length) {
    const k = todo.pop();
    if (out.has(k)) continue;
    const at = find(k);
    if (!at) continue;
    if ((sum += at.obj.head.length + (at.obj.start ? at.obj.length : 0)) > PAGE_MAX) return null;
    if (!read.has(k)) read.set(k, { head: at.obj.head, stream: at.part.stream(at.obj) });
    out.set(k, read.get(k));
    for (const m of at.obj.head.matchAll(REF)) todo.push(Number(m[1]));
  }
  return out;
}

/** The glyphs of a font with two-byte codes (LuaTeX): it has a width for each one it holds. */
function wideCodes(objects, dict) {
  const cid = [...objects.values()].find((o) => /\/Subtype\s*\/CIDFontType/.test(o.head))?.head ?? '';
  const at = /\/W (\d+) 0 R/.exec(cid);
  if (!at || !/\/Encoding\s*\/Identity-H\b/.test(dict)) return null;
  const codes = new Set();
  for (const m of (objects.get(Number(at[1]))?.head ?? '').matchAll(/(\d+)\s*\[([^\]]*)\]/g)) {
    const n = m[2].trim().split(/\s+/).length;
    for (let i = 0; i < n; i++) codes.add(WIDE + Number(m[1]) + i);
  }
  return codes;
}

const isWide = (objects, n) => /\/Subtype\s*\/Type0\b/.test(objects.get(n).head);

/** The codes a finished font has shapes for, or null when that cannot be told. */
function codesOf(objects, n) {
  if (isWide(objects, n)) return wideCodes(objects, objects.get(n).head);
  const dict = objects.get(n).head;
  const names = new Set();
  let builtIn = null;
  for (const { head, stream } of objects.values()) {
    const set = /\/CharSet\s*\(([^)]*)\)/.exec(head);
    if (set) for (const g of set[1].split(/[\s/]+/)) if (g) names.add(g);
    if (stream && /\/Length1\b/.test(head)) {
      const program = inflate({ head }, stream);
      const e = program.indexOf('eexec');
      builtIn = new Map();
      for (const m of program.toString('latin1', 0, e < 0 ? 0 : e).matchAll(/dup\s+(\d+)\s*\/(\S+)\s+put/g)) builtIn.set(Number(m[1]), m[2]);
    }
  }
  if (!names.size || !/\/Subtype\s*\/Type1\b/.test(dict)) return null;
  const enc = /\/Encoding (\d+) 0 R/.exec(dict);
  const codes = new Set();
  if (enc) {
    let c = 0;
    for (const m of (/\/Differences\s*\[([\s\S]*?)\]/.exec(objects.get(Number(enc[1]))?.head ?? '')?.[1] ?? '').matchAll(/(\d+)|\/([^\s/\]]+)/g)) {
      if (m[1] !== undefined) c = Number(m[1]);
      else { if (names.has(m[2])) codes.add(c); c++; }
    }
  } else if (builtIn) for (const [c, g] of builtIn) if (names.has(g)) codes.add(c);
  return codes;
}

/**
 * Fonts by the name pdfTeX gives them in a page's resources, as the last
 * finished PDF had them. The name is the font's place in the order of
 * loading, so it holds only for a run that loaded the same ones (`loaded`,
 * their metric files in order) as far as both got.
 */
class Fonts {
  constructor() { this.byName = new Map(); this.checked = new Map(); this.of = null; }

  /** The font `name` for a run that loaded `loaded`; `k`, its object there, is the same one up to `shared`. */
  get(name, k, loaded, shared) {
    const f = this.byName.get(name);
    if (!f || (k === f.n && k <= shared)) return f;
    const key = `${loaded.length} ${loaded.at(-1)}`;
    if (this.of !== loaded || this.key !== key) { this.of = loaded; this.key = key; this.checked.clear(); }
    let same = this.checked.get(f.loaded);
    if (same === undefined) {
      const n = Math.min(loaded.length, f.loaded.length);
      same = true;
      for (let i = 0; i < n && same; i++) same = loaded[i] === f.loaded[i];
      this.checked.set(f.loaded, same);
    }
    return same ? f : undefined;
  }

  /** Learn every font the page or form `n` names, from a document that was finished. */
  learn(find, heads, loaded) {
    const seen = new Map();
    const read = new Map();
    let bytes = 0;
    const get = (k) => {
      const at = find(k);
      if (at && !read.has(k)) bytes += at.obj.head.length + (at.obj.start ? at.obj.length : 0);
      return at;
    };
    const then = loaded.slice();
    for (const head of heads) {
      for (const [name, n] of fontEntries(head)) {
        if (seen.has(name) || !find(n)) continue;
        if (bytes > FONTS_MAX) break;
        const objects = closure(get, n, read);
        if (!objects) continue;
        seen.set(name, { n, objects, codes: codesOf(objects, n), wide: isWide(objects, n), loaded: then });
      }
    }
    for (const [name, f] of seen) { this.byName.delete(name); this.byName.set(name, f); }
    this.trim();
  }

  /** Forget the oldest that do not fit in FONTS_MAX. */
  trim() {
    const counted = new Set();
    let sum = 0;
    for (const [name, f] of [...this.byName].reverse()) {
      for (const o of f.objects.values()) if (!counted.has(o)) { counted.add(o); sum += o.head.length + (o.stream?.length ?? 0); }
      if (sum > FONTS_MAX) this.byName.delete(name);
    }
  }
}

function fontEntries(head) {
  const out = [];
  for (const d of head.matchAll(/\/Font\s*<<([^<>]*)>>/g)) for (const m of d[1].matchAll(/\/(\S+)\s+(\d+) 0 R/g)) out.push([m[1], Number(m[2])]);
  return out;
}

/**
 * One page as a PDF of its own: { pdf, hash }, or { missing: [font name] }
 * when a font is not known or has no shape for one of its letters yet.
 * `partial`: something it names is not written yet, fonts aside.
 * `{ large: true }` when it is too much to send.
 * `tail`: the last finished run, for what is only written at the end of a
 * document (graphics states).
 */
function single(part, page, fonts, tail, loaded, exact) {
  const objects = new Map(); // old number -> { head, stream }
  const wanted = new Map(); // font name -> { n, codes }
  // The same page must hash alike whether its fonts are in this file or come
  // from another, so of a font only the name counts.
  const names = new Set();
  const named = (head) => names.add(/\/BaseFont\s*\/(?:[A-Z]{6}\+)?([^\s/>]+)/.exec(head)?.[1] ?? '');
  const isFont = (head) => /\/Type\s*\/Font\b/.test(head);
  const todo = [page.n];
  const quiet = [];
  const absent = [];
  const fontRefs = new Set();
  const hash = crypto.createHash('sha1');
  const shared = tail ? part.sharedWith(tail) : 0;
  let sum = 0;
  while (todo.length || quiet.length) {
    const loud = todo.length > 0;
    const n = loud ? todo.pop() : quiet.pop();
    if (objects.has(n)) continue;
    let at = part.find(n);
    if (!at && tail && n <= part.top) {
      at = tail.find(n);
      // Fonts: below. Of numbers that may mean something else by now only pgf's lists of graphics states,
      // which it reserves at the start and writes at the end.
      if (at && (isFont(at.obj.head) || (n > shared && !/^\s*<<\s*\/pgf/.test(at.obj.head)))) at = null;
    }
    if (!at) { absent.push(n); continue; }
    let { head } = at.obj;
    if (n === page.n) head = head.replace(/\/Parent \d+ 0 R/, '/Parent @').replace(/\/Annots\s*\[[^\]]*\]/, '');
    const stream = at.part.stream(at.obj);
    objects.set(n, { head, stream });
    if ((sum += head.length + (stream?.length ?? 0)) > PAGE_MAX) return { large: true };
    const font = isFont(head);
    for (const [, k] of fontEntries(head)) fontRefs.add(k);
    if (font) named(head);
    else if (loud) { hash.update(head.replace(REF, 'R')); if (stream) hash.update(stream); }
    for (const m of head.matchAll(REF)) (font || !loud ? quiet : todo).push(Number(m[1]));
  }
  const missing = [];
  // whose fonts: the page's, and those of the forms on it
  for (const [n, o] of objects) {
    let res = o.head;
    const own = /\/Resources (\d+) 0 R/.exec(o.head);
    if (own) res = objects.get(Number(own[1]))?.head ?? '';
    const entries = fontEntries(res).filter(([, k]) => !objects.has(k));
    if (!entries.length) continue;
    let content = n === page.n ? null : o;
    if (n === page.n) content = objects.get(Number(/\/Contents (\d+) 0 R/.exec(o.head)?.[1]));
    if (!content?.stream) continue;
    const used = usedCodes(inflate(content, content.stream));
    for (const [name, k] of entries) {
      const f = fonts.get(name, k, loaded, shared);
      if (f) named(f.objects.get(f.n).head);
      const codes = used.get(name);
      if (!codes) continue;
      if (!f || (!exact && (!f.codes || [...codes].some((c) => (c >= WIDE) === f.wide && !f.codes.has(c))))) missing.push(name);
      else wanted.set(k, f);
    }
  }
  if (missing.length) return { missing, hash: hash.digest('hex') };

  for (const f of new Set(wanted.values())) for (const o of f.objects.values()) sum += o.head.length + (o.stream?.length ?? 0);
  if (sum > PAGE_MAX) return { large: true };
  hash.update([...names].sort().join(' '));
  // New numbers throughout: a font may come from another run, whose numbers mean something else here.
  let next = 1;
  const chunks = [Buffer.from('%PDF-1.7\n')];
  const offsets = [];
  let pos = chunks[0].length;
  const put = (n, head, stream) => {
    offsets[n] = pos;
    const parts = stream ? [Buffer.from(`${n} 0 obj${head}stream\n`, 'latin1'), stream, Buffer.from('\nendstream\nendobj\n')] : [Buffer.from(`${n} 0 obj${head}endobj\n`, 'latin1')];
    for (const p of parts) { chunks.push(p); pos += p.length; }
  };
  const mine = new Map();
  for (const n of objects.keys()) mine.set(n, next++);
  const groups = [];
  const done = new Map(); // two numbers may stand for one font
  for (const [k, f] of wanted) {
    if (!done.has(f)) {
      const map = new Map();
      for (const n of f.objects.keys()) map.set(n, next++);
      done.set(f, map);
      groups.push([f.objects, map]);
    }
    mine.set(k, done.get(f).get(f.n));
  }
  const root = next++, pages = next++;
  const renumber = (head, map) => head.replace(REF, (_, n) => (map.has(Number(n)) ? `${map.get(Number(n))} 0 R` : 'null'));
  const length = (o) => (o.stream ? o.head.replace(/\/Length\s+\d+\s+\d+\s+R/, `/Length ${o.stream.length}`) : o.head);
  for (const [n, o] of objects) put(mine.get(n), renumber(length(o), mine).replace('/Parent @', `/Parent ${pages} 0 R`), o.stream);
  for (const [objs, map] of groups) for (const [n, o] of objs) put(map.get(n), renumber(length(o), map), o.stream);
  put(root, `\n<< /Type /Catalog /Pages ${pages} 0 R >>\n`);
  put(pages, `\n<< /Type /Pages /Count 1 /Kids [${mine.get(page.n)} 0 R] >>\n`);
  let table = `xref\n0 ${next}\n0000000000 65535 f \n`;
  for (let n = 1; n < next; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  chunks.push(Buffer.from(`${table}trailer\n<< /Size ${next} /Root ${root} 0 R >>\nstartxref\n${pos}\n%%EOF\n`));
  return { pdf: Buffer.concat(chunks), hash: hash.digest('hex'), partial: absent.some((n) => !fontRefs.has(n)) };
}

module.exports = { PAGE_MAX, TooLarge, Part, Fonts, single, usedCodes };
