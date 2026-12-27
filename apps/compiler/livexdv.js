/**
 * Reads the XDV a XeTeX writes and takes single pages out of it, for
 * xdvipdfmx to turn into a PDF each. Only the end of a file is new in a run
 * that a sleeping copy started, so pages are read once and kept.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { PAGE_MAX, TooLarge } = require('./livepdf');

const JOB_LIMIT_MS = 10_000; // from when it is begun
/** Its pages stay in memory; one of 170 pages has 4 MB. */
const XDV_MAX = 128 * 1024 * 1024;
const BOP = 139, EOP = 140, POST = 248;

/** Bytes of the command at `i`, its opcode included; NaN when the rest of it is not there. */
function size(b, i) {
  const c = b[i];
  if (c < 128 || c === 138 || (c >= 140 && c <= 142) || c === 147 || c === 152 || c === 161 || c === 166 || (c >= 171 && c <= 234) || c === 250 || c === 251) return 1;
  if (c <= 131) return c - 126;
  if (c === 132 || c === 137) return 9;
  if (c <= 136) return c - 131;
  if (c === BOP) return 45;
  if (c <= 146) return c - 141;
  if (c <= 151) return c - 146;
  if (c <= 156) return c - 151;
  if (c <= 160) return c - 155;
  if (c <= 165) return c - 160;
  if (c <= 170) return c - 165;
  if (c <= 238) return c - 233;
  if (c <= 242) { const n = c - 238; return i + 1 + n > b.length ? NaN : 1 + n + b.readUIntBE(i + 1, n); }
  if (c <= 246) { const n = c - 242; return i + 15 + n > b.length ? NaN : 15 + n + b[i + 13 + n] + b[i + 14 + n]; }
  if (c === 252) {
    if (i + 12 > b.length) return NaN;
    const flags = b.readUInt16BE(i + 9);
    return 16 + b[i + 11] + 4 * [0x200, 0x1000, 0x2000, 0x4000].filter((f) => flags & f).length;
  }
  if (c === 253) return i + 7 > b.length ? NaN : 7 + 10 * b.readUInt16BE(i + 5);
  if (c === 254) {
    const text = i + 3 > b.length ? NaN : 3 + 2 * b.readUInt16BE(i + 1);
    return i + text + 6 > b.length ? NaN : text + 6 + 10 * b.readUInt16BE(i + text + 4);
  }
  if (c === POST) return 29;
  throw new Error(`XDV command ${c} at ${i}`);
}

/** Calls `see(opcode, from, to)` for each whole command from `i` on, until it returns true; where it stopped. */
function walk(b, i, see) {
  while (i < b.length) {
    const n = size(b, i);
    if (!(i + n <= b.length)) return i;
    if (see(b[i], i, i + n)) return i + n;
    i += n;
  }
  return i;
}


/**
 * What a special means for a page cut out: `drop` it (bookmarks lead nowhere
 * there), or what later pages need of it. Links stay, unseen: xdvipdfmx rounds
 * text anew after one, and the page would differ by a hundredth of a point.
 */
function kind(text) {
  const t = text.trimStart();
  if (/^pdf:\s*(?:outline|out|docinfo|docview|names|article|bead|tounicode|encrypt|trailerid)\b/.test(t)) return { drop: true };
  let m = /^pdf:\s*(bxobj|beginxobj|bform|exobj|endxobj|eform|obj|object|put|stream|fstream|close)\s*@?(\S*)/.exec(t);
  if (m) {
    if (/^(?:exobj|endxobj|eform)$/.test(m[1])) return { formEnd: true };
    if (/^(?:bxobj|beginxobj|bform)$/.test(m[1])) return { formStart: m[2] };
    if (/^(?:resources|thispage)$/.test(m[2])) return {};
    return m[2] ? { defines: m[2] } : {};
  }
  if ((m = /^(?:color\s+(push|pop)|pdf:\s*(b(?:egin)?(?:color|c|gcolor))\b|pdf:\s*(e(?:nd)?(?:color|c|gcolor))\b)/.exec(t))) return { color: m[1] === 'push' || m[2] ? 1 : -1 };
  if (/^color\s/.test(t)) return { color: 0 };
  if (/^(?:background\b|papersize|landscape\b|pdf:\s*pagesize\b)/.test(t)) return { sets: /^background/.test(t) ? 'background' : /^landscape/.test(t) ? 'landscape' : 'size' };
  if (/^pdf:\s*(?:b(?:egin)?ann|ann|annotate|annot)\b/.test(t)) return { link: true };
  return {};
}

const NAMES = /@([^\s/<>[\]()%@]+)/g;

/** One run's part of the XDV; the bytes before `from` are its parent's. */
class Xdv {
  constructor(file, from, parent) {
    this.file = file;
    this.parent = parent;
    this.fd = null;
    this.pages = [];
    this.begin(from);
  }

  begin(from) {
    this.from = from;
    this.at = 0;
    this.old = this.parent ? this.parent.pageList(from) : [];
    if (this.old.length) this.at = this.old.at(-1).end;
  }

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
    return b.subarray(0, fs.readSync(this.fd, b, 0, n, at));
  }

  /** Take in the pages written since. */
  scan() {
    if (this.open() === null) return;
    const end = fs.fstatSync(this.fd).size;
    if (end <= this.at) return;
    if (end > XDV_MAX) throw new TooLarge('the pages take too much memory');
    const b = this.read(this.at, end - this.at);
    let i = 0;
    if (this.at === 0) { if (b.length < 15 || b.length < 15 + b[14]) return; i = 15 + b[14]; }
    const base = this.at;
    let last = this.pages.at(-1) ?? this.old.at(-1) ?? null, page = null, form = null;
    walk(b, i, (c, from, to) => {
      if (c === POST) return true;
      if (c === BOP) { page = { at: base + from, end: 0, bytes: null, fonts: [], defines: [], stack: last ? last.after : [], after: last ? [...last.after] : [], sets: last ? last.setsAfter : {}, setsAfter: { ...last?.setsAfter }, before: last }; return false; }
      if (!page) return false;
      if (c === EOP) {
        page.end = base + to;
        page.bytes = Buffer.from(b.subarray(page.at - base, to));
        this.pages.push(page);
        last = page;
        this.at = page.end;
        page = null;
      } else if (c === 252 || (c >= 243 && c <= 246)) page.fonts.push([fontNumber(b, from), Buffer.from(b.subarray(from, to))]);
      else if (c >= 239 && c <= 242) {
        const text = b.toString('latin1', from + 1 + c - 238, to);
        const k = kind(text);
        if (k.formStart) form = { name: k.formStart, from, needs: [] };
        if (form) for (const m of text.matchAll(NAMES)) form.needs.push(m[1]);
        if (k.formEnd && form) { page.defines.push({ name: form.name, needs: form.needs, bytes: Buffer.from(b.subarray(form.from, to)) }); form = null; }
        if (form) return false;
        if (k.defines) page.defines.push({ name: k.defines, needs: [...text.matchAll(NAMES)].map((m) => m[1]), bytes: Buffer.from(b.subarray(from, to)) });
        else if (k.color > 0) page.after.push(b.toString('latin1', from, to));
        else if (k.color < 0) page.after.pop();
        else if (k.color === 0) page.after = [b.toString('latin1', from, to)];
        else if (k.sets) page.setsAfter[k.sets] = b.toString('latin1', from, to);
      }
      return false;
    });
  }

  pageList(before = Infinity) {
    const own = this.pages.filter((p) => p.end <= before);
    return this.old.length ? [...this.old.filter((p) => p.end <= before), ...own] : own;
  }
}

function fontNumber(b, i) { return b[i] === 252 ? b.readUInt32BE(i + 1) : b.readUIntBE(i + 1, b[i] - 242); }

function special(text) {
  const b = Buffer.alloc(5 + text.length);
  b[0] = 242;
  b.writeUInt32BE(text.length, 1);
  b.write(text, 5, 'latin1');
  return b;
}

/** One page as an XDV of its own: { xdv, hash }. */
function cut(page) {
  const { bytes } = page;
  const body = [], fonts = new Map(), wanted = new Set(), own = new Set(page.defines.map((d) => d.name));
  let from = 45;
  walk(bytes, 45, (c, i, to) => {
    let drop = false, instead = null;
    if (c >= 171 && c <= 238) fonts.set(c <= 234 ? c - 171 : bytes.readUIntBE(i + 1, c - 234), null);
    else if (c === 252 || (c >= 243 && c <= 246)) drop = true;
    else if (c >= 239 && c <= 242) {
      const text = bytes.toString('latin1', i + 1 + c - 238, to);
      const k = kind(text);
      drop = k.drop || k.link;
      if (k.link) instead = special(text.replace('<<', '<</F 2')); // hidden
      if (!k.drop) for (const m of text.matchAll(NAMES)) wanted.add(m[1]);
    }
    if (drop) { body.push(bytes.subarray(from, i), ...(instead ? [instead] : [])); from = to; }
    return c === EOP;
  });
  body.push(bytes.subarray(from));
  const defs = [], names = new Set(wanted);
  const need = new Map([...fonts.keys()].map((n) => [n, null]));
  const use = (buf) => walk(buf, 0, (c, i) => { if (c >= 171 && c <= 238) { const n = c <= 234 ? c - 171 : buf.readUIntBE(i + 1, c - 234); if (!need.has(n)) need.set(n, null); } });
  for (let p = page.before; p; p = p.before) for (const d of [...p.defines].reverse()) if (names.has(d.name)) { defs.unshift(d.bytes); use(d.bytes); for (const n of d.needs) names.add(n); }
  for (let p = page; p; p = p.before) for (const [n, def] of p.fonts) if (need.has(n) && !need.get(n)) need.set(n, def);
  const fontDefs = Buffer.concat([...need.values()].filter(Boolean));
  const state = Buffer.concat([...Object.values(page.sets), ...page.stack].map((t) => Buffer.from(t, 'latin1')));
  const bop = Buffer.from(bytes.subarray(0, 45));
  bop.writeInt32BE(-1, 41);
  const pre = Buffer.concat([PRE, Buffer.alloc(0)]);
  const push = Buffer.from([141]), pop = Buffer.from([142]);
  const content = Buffer.concat([bop, fontDefs, state, ...defs.flatMap((d) => [push, d, pop]), ...body]);
  const post = Buffer.alloc(29);
  post[0] = POST;
  post.writeInt32BE(pre.length, 1);
  pre.copy(post, 5, 2, 14); // num, den, mag
  post.writeInt32BE(0x7fffffff, 17);
  post.writeInt32BE(0x7fffffff, 21);
  post.writeUInt16BE(100, 25);
  post.writeUInt16BE(1, 27);
  const end = Buffer.alloc(6 + 7, 223);
  end[0] = 249;
  end.writeInt32BE(pre.length + content.length, 1);
  end[5] = pre[1];
  const xdv = Buffer.concat([pre, content, post, fontDefs, end]);
  return { xdv: xdv.subarray(0, xdv.length - (xdv.length % 4)), hash: crypto.createHash('sha1').update(content.subarray(45)).digest('hex') };
}
/** Preamble: format 7, TeX's units, magnification 1000. */
const PRE = Buffer.from([247, 7, 0x01, 0x83, 0x92, 0xc0, 0x1c, 0x3b, 0, 0, 0, 0, 3, 0xe8, 0]);

/** An xdvipdfmx with live.c in it, asleep where it opens its input. */
class Maker {
  constructor(dir, child) {
    this.dir = dir;
    this.child = child;
    this.pid = 0;
    this.seq = 0;
    this.jobs = new Map(); // id -> what to call with the PDF, or with null
    this.queue = [];
    let rest = '';
    child.stdio[3].setEncoding('utf8');
    child.stdio[3].on('data', (d) => {
      rest += d;
      let i;
      while ((i = rest.indexOf('\n')) >= 0) {
        const [what, id, pid] = rest.slice(0, i).split(' ');
        rest = rest.slice(i + 1);
        if (what === 'serve') { this.pid = Number(id); this.next(); } else if (what === 'made') this.made(id);
        else if (what === 'work') this.begun(id, Number(pid));
      }
    });
    child.stdio[3].on('error', () => {});
    child.on('error', () => {});
  }

  /** `wanted` is asked before the page is begun; `done` gets undefined for one that is not wanted any more. */
  make(xdv, done, wanted, first) {
    const id = String(this.seq++);
    fs.writeFileSync(path.join(this.dir, `j.${id}.xdv`), xdv);
    this.jobs.set(id, { done, wanted });
    if (first) this.queue.unshift(id);
    else this.queue.push(id);
    this.next();
  }

  /** One command at a time: the file that holds it is gone once it is taken. */
  next() {
    if (!this.pid || this.now) return;
    while (this.queue.length && !this.jobs.get(this.queue[0]).wanted()) {
      const id = this.queue.shift(), { done } = this.jobs.get(id);
      this.jobs.delete(id);
      fs.rm(path.join(this.dir, `j.${id}.xdv`), { force: true }, () => {});
      done(undefined);
      if (this.now) return;
    }
    if (!this.queue.length) return;
    this.now = this.queue.shift();
    const to = path.join(this.dir, 'c.serve');
    fs.writeFileSync(`${to}.new`, `${this.now}\n`);
    fs.renameSync(`${to}.new`, to);
    try { process.kill(this.pid, 'SIGUSR1'); } catch { /* gone */ }
  }

  /** One page that takes too long is given up, and what it converted so far with it. */
  begun(id, pid) {
    const job = this.jobs.get(id);
    if (!job) return;
    job.timer = setTimeout(() => {
      try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ }
      // A picture half converted would pass for a whole one.
      const tmp = path.join(this.dir, 'tmp');
      for (const f of fs.readdirSync(tmp)) if (f.startsWith('dvipdfm')) fs.rmSync(path.join(tmp, f), { force: true });
      this.made(id);
    }, JOB_LIMIT_MS);
  }

  made(id) {
    const job = this.jobs.get(id);
    if (!job) return;
    this.jobs.delete(id);
    clearTimeout(job.timer);
    if (this.now === id) this.now = null;
    let pdf = null;
    try {
      const at = path.join(this.dir, `j.${id}.pdf`);
      if (fs.statSync(at).size <= PAGE_MAX) pdf = fs.readFileSync(at);
    } catch { /* it failed */ }
    for (const k of ['xdv', 'pdf']) fs.rm(path.join(this.dir, `j.${id}.${k}`), { force: true }, () => {});
    this.next();
    job.done(pdf?.includes('%%EOF') ? pdf : null);
  }

  stop() {
    for (const j of this.jobs.values()) clearTimeout(j.timer);
    this.jobs.clear();
    this.kill();
  }

  /** Whoever started it hears that it is gone. */
  kill() { try { process.kill(-this.child.pid, 'SIGKILL'); } catch { /* gone */ } }
}

module.exports = { Xdv, Maker, cut };
