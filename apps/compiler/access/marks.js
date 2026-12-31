/**
 * Writes the marks into the pages: every piece of content between BDC and
 * EMC, with the number its element knows it by, or as an artifact. Drawing
 * stays as it is: text operators are split, never moved; blanks between words
 * become characters of no width, an underscore that is drawn as a line a
 * character without ink; a hyphen that divides a word at a line's end is an
 * artifact, as in the tagging of LaTeX itself, and stays a hyphen for its font:
 * pdf.js drops a soft one, and its search then misses the word. Letters that stand in
 * cells (a listing), or apart as in \so, are written narrow in a wide space, which looks the same:
 * pdf.js reads a blank at every gap over a tenth of the font's size, and
 * measures the gap in that space.
 */
const { Name, Str, name, dict, number, serialise, textString } = require('./pdf.js');
const { PATH, PAINT, DRAW } = require('./content.js');
const { writeToUnicode } = require('./fonts.js');
const { NO_LETTER } = require('./place.js');

const BLANK = 'AldSp';
const HYPHEN = '-';
const SOFT_HYPHEN = '\u00ad';
/** How much wider the space is. */
const WIDE = 10;

/** A font without ink: a blank and a soft hyphen of no width, and an underscore as wide as the font's size. */
function blankFont(pdf) {
  const drawing = (width) => pdf.addStream({}, Buffer.from(`${width} 0 0 0 0 0 d1`));
  return pdf.add(dict({
    Type: name('Font'), Subtype: name('Type3'), FontBBox: [0, 0, 1, 1], FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
    CharProcs: dict({ space: drawing(0), underscore: drawing(1000), softhyphen: drawing(0) }),
    Encoding: dict({ Type: name('Encoding'), Differences: [1, name('space'), name('underscore'), name('softhyphen')] }),
    FirstChar: 1, LastChar: 3, Widths: [0, 1000, 0], Resources: new Map(),
    ToUnicode: pdf.addStream({}, writeToUnicode(new Map([[1, ' '], [2, '_'], [3, SOFT_HYPHEN]]))),
  }));
}

class Marker {
  constructor(pdf, fonts) {
    this.pdf = pdf;
    this.fonts = fonts;
    this.blank = null;
    /** Font dictionary -> "code text" -> its copy. */
    this.twins = new Map();
  }

  /** A copy of a font in which `code` means `text`. */
  twin(ref, code, text) {
    const info = this.fonts.info(ref);
    if (!this.twins.has(info.dict)) this.twins.set(info.dict, new Map());
    const twins = this.twins.get(info.dict);
    const key = `${code} ${text}`;
    if (!twins.has(key)) {
      const copy = new Map(info.dict);
      copy.set('ToUnicode', this.pdf.addStream({}, writeToUnicode(new Map(info.meaning).set(code, text), info.twoBytes ? 2 : 1)));
      twins.set(key, this.pdf.add(copy));
    }
    return twins.get(key);
  }

  /**
   * Marks one stream of a page. `owner(piece)`: the leaf a piece belongs to,
   * or null. Adds { page, id } to the leaf's `marks`.
   */
  mark(stream, owner) {
    const { page, bytes, operators, resources } = stream;
    const out = [];
    const write = (x) => out.push(typeof x === 'string' ? Buffer.from(x, 'latin1') : x);
    const named = this.pdf.get(resources.get('Font')) || new Map();
    const added = new Map();
    /** undefined: nothing is open; null: an artifact; else a leaf. */
    let open;
    let openedInText = false;
    let inText = false;
    let font = null;
    const saved = [];
    /** Whether the place where the text goes on is lost, as ours is the line's start. */
    let moved = false;
    let path = null;
    /** For each mark of the file's own that is open: whether it is a layer. */
    const layers = [];

    /** What the characters being written read as together, when that is not what the font says. */
    let reads = null;
    const endReads = () => { if (reads) write('EMC\n'); reads = null; };
    const close = () => { endReads(); if (open !== undefined) write('EMC\n'); open = undefined; };
    const begin = (leaf) => {
      if (open === leaf) return;
      close();
      if (leaf) {
        page.marked = page.marked || 0;
        const id = page.marked++;
        (leaf.marks ??= []).push({ page, id });
        write(`/${leaf.tag} <</MCID ${id}>> BDC\n`);
      } else write('/Artifact BMC\n');
      open = leaf;
      openedInText = inText;
    };
    /** Outside text a mark ends before the graphics state changes; a figure's goes on, or it would be cut into thousands. */
    const interrupt = () => { if (!inText && open !== undefined && open?.tag !== 'Figure') close(); };
    const ownerOf = (piece) => (piece && !piece.soft && owner(piece)) || null;

    /** Writes characters without ink and goes back to the font of the text. */
    const unseen = (codes, size = 1) => {
      this.blank ??= blankFont(this.pdf);
      added.set(BLANK, this.blank);
      write(`/${BLANK} ${number(size)} Tf(${codes})Tj ${font.text}\n`);
    };
    const blank = (count = 1) => unseen('\\001'.repeat(count));
    /** The font that shows glyph 0 by another code. */
    const emptyOf = (piece) => {
      const other = piece?.empty && this.fonts.withFirstElsewhere(named.get(font.name));
      if (other) this.fonts.info(named.get(font.name)).used.delete(0);
      return other || null;
    };
    let isOwed = false;
    let wasSoft = false;
    const show = (parts) => {
      for (const part of parts) {
        if (part.owner === undefined) { write(serialise(part.items)); write('TJ\n'); continue; }
        if (part.reads !== reads) {
          if (isOwed && reads && part.as !== NO_LETTER) blank();
          endReads();
        }
        isOwed = false;
        // a hyphen at the end of a page is an artifact by itself, not one with the number below it
        if (wasSoft !== !!part.soft && open === null) close();
        wasSoft = !!part.soft;
        if (part.owner?.aside && !part.owner.aside.marks) { begin(part.owner.aside); blank(); }
        begin(part.owner);
        if (part.space) blank(part.space);
        // the cedilla of ç stands behind its letter
        const isBehind = !!part.reads && part.reads === reads;
        if (part.reads && !reads) {
          write(`/Span <</ActualText ${serialise(textString(part.reads.written ? '' : part.reads.text))}>> BDC\n`);
          reads = part.reads;
          reads.written = true;
        }
        // where its letter begins, without a sound: the gap before the accent of a capital is no blank
        if (part.back && part.reads) {
          this.blank ??= blankFont(this.pdf);
          added.set(BLANK, this.blank);
          const step = Math.round(part.back * 1000);
          write(`/${BLANK} ${number(font.size)} Tf[${step}(\\003)${-step}]TJ ${font.text}\n`);
        }
        const text = part.as && part.items.find((x) => x instanceof Str);
        if (text) {
          const code = part.empty?.code ?? text.bytes.reduce((a, c) => a * 256 + c, 0);
          const twin = `${font.name}${part.empty ? 'empty' : 'as'}${code}${Buffer.from(part.as).toString('hex')}`;
          added.set(twin, this.twin(part.empty?.font ?? named.get(font.name), code, part.as));
          write(`${serialise(name(twin))} ${number(font.size)} Tf `);
          if (part.empty) text.bytes = Buffer.from([code >> 8, code & 255]);
        }
        write(serialise(part.items));
        write('TJ\n');
        if (text) write(`${font.text}\n`);
        // the line is drawn outside the text, which begins anew behind it
        for (const width of part.underscores || []) unseen('\\002', width);
        // behind an accent and its letter, which are read as one: within them nobody hears it
        if (part.breaks) { endReads(); unseen('\\003'); }
        // a reader that finds blanks by the gaps takes one blank sign for a blank where the gap is exactly nothing, but not two;
        // behind the cedilla of ção there would be four with those of the tilde, which are a blank to all
        if (part.as === NO_LETTER && isBehind) isOwed = true; else if (part.as === NO_LETTER) blank();
      }
    };

    operators.forEach((o, i) => {
      const raw = bytes.subarray(o.from, o.to);
      const keep = () => { write(raw); write('\n'); };
      // the file's own marks would stand across ours, and what they say wins with some readers
      if (o.op === 'BDC' || o.op === 'BMC') {
        layers.push(o.args[0]?.name === 'OC');
        if (!layers[layers.length - 1]) return;
      } else if (o.op === 'EMC' && layers.pop() === false) return;
      if (o.op === 'BT') {
        if (open !== undefined && !sameOwner(operators, i, open, ownerOf)) close();
        inText = true;
        moved = false;
        keep();
      } else if (o.op === 'ET') {
        // within the marks: what comes next may be another element
        if (isOwed && reads) blank();
        isOwed = false;
        endReads();
        if (openedInText) close();
        openedInText = false;
        inText = false;
        keep();
      } else if (o.op === 'TJ' || o.op === 'Tj') {
        const pieces = o.owners.flat().filter(Boolean);
        const wide = o.at && (pieces.every((p) => p.cell) || pieces.some((p) => p.apart)) && (moved || pieces.some((p) => !p.space && p.follows && p.x - p.follows.x2 > 0.09 * p.size));
        const [a, b, ...rest] = o.at || [];
        if (wide) write(`${100 / WIDE} Tz ${[a * WIDE, b * WIDE, ...rest].map(number).join(' ')} Tm\n`);
        else if (moved) write(`${o.at.map(number).join(' ')} Tm\n`);
        show(splitText(o, ownerOf, emptyOf));
        moved ||= wide;
        if (wide) write('100 Tz\n');
        if (moved) write(`${o.line.map(number).join(' ')} Tm\n`);
      }
      else if (o.owners) { begin(ownerOf(o.owners.flat().find(Boolean))); keep(); } else if (PATH.has(o.op) || (path && (o.op === 'W' || o.op === 'W*'))) (path ??= []).push(o);
      else if (path) {
        if (PAINT.has(o.op)) begin(ownerOf(path[0].owner)); else interrupt();
        write(bytes.subarray(path[0].from, path[path.length - 1].to));
        write('\n');
        path = null;
        keep();
      } else if (DRAW.has(o.op) || PAINT.has(o.op)) { begin(ownerOf(o.owner)); keep(); } else {
        if (o.op === 'Tf' && o.args[0] instanceof Name) font = { text: raw.toString('latin1'), name: o.args[0].name, size: o.args[1] };
        else if (o.op === 'Td' || o.op === 'TD' || o.op === 'Tm') moved = false;
        else if (o.op === 'q') saved.push(font);
        else if (o.op === 'Q') font = saved.pop() ?? font;
        interrupt();
        keep();
      }
    });
    if (path) write(bytes.subarray(path[0].from, path[path.length - 1].to));
    close();
    this.pdf.setData(stream.stream, Buffer.concat(out));
    if (added.size) {
      const now = this.pdf.get(page.dict.get('Resources'));
      const all = new Map(this.pdf.get(now.get('Font')));
      for (const [k, v] of added) all.set(k, v);
      page.dict.set('Resources', new Map(now).set('Font', all));
    }
  }
}

/** Whether all text from the BT at `i` to its ET belongs to `leaf`. */
function sameOwner(operators, i, leaf, ownerOf) {
  for (let j = i + 1; j < operators.length && operators[j].op !== 'ET'; j++) {
    for (const owners of operators[j].owners || []) if (owners?.some((p) => ownerOf(p) !== leaf)) return false;
  }
  return true;
}

/**
 * The array of a show operator cut where the owner changes, before a blank,
 * around a character that needs another meaning (`as`) and around characters
 * that together read as something else (`reads`): [{ owner, items, space, as,
 * reads }]. `owner` is
 * undefined for a part that only moves.
 */
function splitText(o, ownerOf, emptyOf) {
  const parts = [];
  let part = null;
  (o.op === 'TJ' ? o.args[0] : o.args).forEach((x, k) => {
    if (!(x instanceof Str)) {
      if (typeof x !== 'number') return;
      if (!part) parts.push(part = { owner: undefined, items: [] });
      part.items.push(x);
      return;
    }
    const owners = o.owners[k];
    let from = 0;
    const { bytes } = x;
    const take = (to) => { if (to > from) part.items.push(new Str(bytes.subarray(from, to), x.hex)); from = to; };
    for (let i = 0; i < bytes.length; i++) {
      const piece = owners[i];
      if (i && piece === owners[i - 1] && !Array.isArray(piece?.as)) continue; // a code of two bytes is not cut
      const owner = ownerOf(piece);
      const space = piece && !piece.shown && owner ? (piece.space && !piece.ended ? 1 : 0) + (piece.indent || 0) : 0;
      // the ff of a virtual font is two letters of the file, shown one by one: the first says both
      const said = Array.isArray(piece?.as) ? piece.as[piece.shown ? 1 : 0] : piece?.as && piece.shown ? NO_LETTER : piece?.as;
      const empty = emptyOf(piece);
      const as = (piece?.soft ? piece.text !== HYPHEN && HYPHEN : owner && said) || (empty && (/^\ufffd*$/.test(piece.text) ? empty.text : piece.text)) || null;
      if (piece) piece.shown = true;
      const reads = owner ? piece.reads : undefined;
      const { underscores, breaks, back } = (owner && piece) || {};
      if (part && !space && !as && !part.as && !underscores && !breaks && !part.underscores && !part.breaks && (reads === part.reads || (part.owner === undefined && !reads)) && (part.owner === undefined || part.owner === owner)) { part.owner = owner; continue; }
      if (part) take(i);
      parts.push(part = { owner, items: [], space, as, reads, empty, underscores, breaks, back, soft: piece?.soft });
    }
    take(bytes.length);
  });
  return parts;
}

module.exports = { Marker, splitText };
