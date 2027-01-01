/** Writes the elements into the PDF as its structure tree, with what PDF/UA-1 wants beside it. */
const { Str, name, dict, textString, textOfString } = require('./pdf.js');
const { PAGE } = require('./tongue.js');
const { piecesOf, textOf, wordsOf, isText, element, each } = require('./elements.js');

/** Roles that are no standard ones of PDF 1.7, or are written as another. */
const WRITTEN_AS = { Sect: 'Div', Title: 'H1' };
const MAX_SOURCE = 1000;

/** Characters in the name of a link. */
const LONGEST_NAME = 200;

/** What a link is called: its address, or its words. */
function linkName(pdf, link, x, says) {
  const uri = pdf.get(pdf.get(link.annotation.get('A'))?.get('URI'));
  if (uri) return `${says.linkTo} ${uri.bytes.toString('latin1')}`;
  // of a formula or a drawing that holds a link only what the link lies on, in a drawing with the word before it, as nobody hears that
  const holder = x.kids.find((k) => k.role === 'Formula' || k.role === 'Figure');
  let own = '';
  if (holder) {
    const pieces = piecesOf(x).filter(isText);
    const from = pieces.findIndex((p) => p.link === link);
    own = wordsOf(pieces.filter((p) => p.link === link));
    if (own && holder.role === 'Figure') own = (/(?:\p{L}+\.?|§+)\s*$/u.exec(wordsOf(pieces.slice(Math.max(0, from - 40), from)).concat(pieces[from].space ? ' ' : ''))?.[0] || '') + own;
    if (!own && x.links.length > 1) return `${says.link}: ${says.here}`;
  }
  // [3] is a source and ³ a note: "3" alone would be either
  const called = x.callsNote && textOf(x).trim();
  if (called) own = /^[\p{L}\d]{1,3}$/u.test(called) ? says.noteOf(called) : x.kids.length === 1 && x.kids[0].alt ? x.kids[0].alt : own;
  const said = own || textOf(x) || link.said || '';
  // a caption in a list of figures may be a page long
  return `${says.link}: ${(said.length > LONGEST_NAME ? `${said.slice(0, LONGEST_NAME).replace(/\s+\S*$/, '')} …` : said) || says.here}`;
}

/** The rectangle around a figure on the page it begins on. */
function boxOf(pdf, figure) {
  const pieces = piecesOf(figure).filter((p) => p.stream?.page);
  const page = pieces[0]?.stream.page;
  if (!page) return null;
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  const hold = (x, y) => { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); };
  for (const p of pieces) {
    if (p.stream.page !== page) continue;
    if (p.box) { hold(p.box[0], p.box[1]); hold(p.box[2], p.box[3]); }
    if (p.x !== undefined && p.kind === 'G') { hold(p.px, p.py); hold(p.px2, p.py + p.size); }
  }
  const sheet = pdf.get(page.dict.get('MediaBox')).map((v) => pdf.get(v));
  return box.every(Number.isFinite) ? box.map((v, i) => (i < 2 ? Math.max(v, sheet[i]) : Math.min(v, sheet[i]))) : sheet;
}

class StructureWriter {
  /** `says`: the words of links. */
  constructor(pdf, pages, says = PAGE) {
    this.says = says;
    this.pdf = pdf;
    this.pages = pages;
    /** How many elements of each role were written. */
    this.counts = {};
    /** ParentTree entries of annotations: [key, element]. */
    this.annotations = [];
    this.notes = [];
    pages.forEach((page, i) => {
      page.elements = [];
      page.dict.set('StructParents', i);
      if (page.dict.has('Annots')) page.dict.set('Tabs', name('S'));
    });
    this.nextKey = pages.length;
    this.formulas = 0;
  }

  /** Writes an element and those in it; null for one without content. */
  element(x, parent) {
    const { pdf } = this;
    const ref = pdf.add(null);
    const role = WRITTEN_AS[x.role] || x.role;
    const kids = [];
    for (const k of x.kids) {
      if (!k.pieces) { const kid = this.element(k, ref); if (kid) kids.push(kid); continue; }
      for (const { page, id } of k.marks || []) {
        kids.push(dict({ Type: name('MCR'), Pg: page.ref, MCID: id }));
        page.elements[id] = ref;
      }
    }
    for (const link of x.links || []) if (!link.written) kids.push(this.annotation(link, x, ref));
    if (!kids.length && role !== 'TD' && role !== 'TH') return null;
    this.counts[role] = (this.counts[role] || 0) + 1;
    const d = dict({ Type: name('StructElem'), S: name(role), P: parent, K: kids.length === 1 ? kids[0] : kids });
    if (x.alt) d.set('Alt', textString(x.alt));
    if (x.language) d.set('Lang', textString(x.language));
    if (role === 'Note') {
      const id = `note${String(this.notes.length + 1).padStart(5, '0')}`;
      d.set('ID', textString(id));
      this.notes.push([textString(id), ref]);
    }
    const attributes = this.attributes(x, role);
    if (attributes.length) d.set('A', attributes.length === 1 ? attributes[0] : attributes);
    if (x.mathml) this.formula(x, d);
    x.written = { ref, dict: d };
    pdf.set(ref, d);
    return ref;
  }

  attributes(x, role) {
    const out = [];
    if (role === 'TH' || role === 'TD') {
      const a = dict({
        O: name('Table'), ColSpan: x.columns > 1 ? x.columns : undefined, RowSpan: x.rows > 1 ? x.rows : undefined,
        Scope: role === 'TH' && x.scope ? name(x.scope) : undefined,
      });
      if (a.size > 1) out.push(a);
    }
    if (role === 'Table' && x.summary) out.push(dict({ O: name('Table'), Summary: textString(x.summary) }));
    if (role === 'L') out.push(dict({ O: name('List'), ListNumbering: name(x.numbered ? 'Decimal' : 'Disc') }));
    if (role === 'Figure') {
      const box = boxOf(this.pdf, x);
      if (box) out.push(dict({ O: name('Layout'), BBox: box, Placement: name(x.block ? 'Block' : 'Inline') }));
    }
    if (x.display) out.push(dict({ O: name('Layout'), Placement: name('Block') }));
    return out;
  }

  formula(x, d) {
    const file = this.pdf.addStream({ Type: name('EmbeddedFile'), Subtype: name('application/mathml+xml') }, Buffer.from(x.mathml));
    const called = textString(`f${++this.formulas}.mml`);
    d.set('AF', [this.pdf.add(dict({
      Type: name('Filespec'), F: called, UF: called, AFRelationship: name('Supplement'), Desc: textString('MathML'), EF: dict({ F: file, UF: file }),
    }))]);
    if (x.source && x.source.length <= MAX_SOURCE) d.set('T', textString(x.source));
  }

  /** A comment has its words, a field of a form is named by its hint; a link gets its address or its words. */
  nameAnnotation(link, x) {
    const { annotation } = link;
    const has = (key) => { const v = this.pdf.get(annotation.get(key)); return v instanceof Str && !!textOfString(v).trim(); };
    if (x.role === 'Form') { if (!has('TU')) annotation.set('TU', has('T') ? annotation.get('T') : textString(this.says.field)); } else if (x.role !== 'Annot') annotation.set('Contents', textString(linkName(this.pdf, link, x, this.says)));
    else if (!has('Contents')) annotation.set('Contents', textString(`${this.pdf.get(annotation.get('Subtype')).name} without words`));
  }

  annotation(link, x, ref) {
    link.written = true;
    const key = this.nextKey++;
    link.annotation.set('StructParent', key);
    this.nameAnnotation(link, x);
    this.annotations.push([key, ref]);
    return dict({ Type: name('OBJR'), Pg: link.page.ref, Obj: link.ref });
  }

  /** Whether links lead from the head or foot of page after page to one place of the document, and show nothing of their own. */
  isOfEachPage(links) {
    const hasFrame = ({ annotation }) => annotation.has('AP') || annotation.has('BS') || this.pdf.get((this.pdf.get(annotation.get('Border')) || [0, 0, 1])[2]) !== 0;
    return links.length > 2 && !!links[0].target && !/^[a-z][a-z0-9+.-]*:/i.test(links[0].target) && new Set(links.map((link) => link.page)).size === links.length && !links.some(hasFrame);
  }

  /**
   * The frame of a link as lines of the page, '' where nothing of it is seen, or null for a look that they do not have
   * in every program: an appearance of its own, a line below it (which Ghostscript draws as a frame), a raised edge.
   */
  frameOf({ annotation }) {
    const numbers = (value) => (this.pdf.get(value) || []).map((v) => this.pdf.get(v));
    if (annotation.has('AP')) return null;
    const style = this.pdf.get(annotation.get('BS'));
    const [round = 0, high = 0, thick = 1, parts] = numbers(annotation.get('Border'));
    const kind = style ? this.pdf.get(style.get('S'))?.name || 'S' : round || high ? '' : parts ? 'D' : 'S';
    const wide = style ? this.pdf.get(style.get('W')) ?? 1 : thick;
    const colour = annotation.has('C') ? numbers(annotation.get('C')) : [0];
    if (wide === 0 || !colour.length) return '';
    const dashes = kind !== 'D' ? [] : style ? (style.has('D') ? numbers(style.get('D')) : [3]) : numbers(parts);
    const paint = { 1: 'G', 3: 'RG', 4: 'K' }[colour.length];
    const rect = numbers(annotation.get('Rect'));
    if (!/^[SD]$/.test(kind) || !paint || rect.length !== 4 || ![wide, ...rect, ...colour, ...dashes].every((v) => Number.isFinite(v)) || wide < 0 || dashes.some((v) => v < 0)) return null;
    const [x0, x1, y0, y1] = [Math.min(rect[0], rect[2]), Math.max(rect[0], rect[2]), Math.min(rect[1], rect[3]), Math.max(rect[1], rect[3])];
    const n = (v) => +v.toFixed(4);
    return `/Artifact BMC\nq ${colour.map(n).join(' ')} ${paint} ${n(wide)} w ${dashes.some((v) => v > 0) ? `[${dashes.map(n).join(' ')}] 0 d ` : ''}${n(x0 + wide / 2)} ${n(y0 + wide / 2)} ${n(Math.max(0, x1 - x0 - wide))} ${n(Math.max(0, y1 - y0 - wide))} re S Q\nEMC\n`;
  }

  /** Takes a link off its page: what is on a page has to be told, and there is nothing to tell. The page keeps its frame, or it would not look the same; a link whose look cannot be kept stays and is told. */
  leaveOut(link) {
    const frame = this.frameOf(link);
    if (frame === null) return;
    link.written = true;
    if (frame) {
      const contents = link.page.dict.get('Contents');
      const own = this.pdf.get(contents);
      link.page.dict.set('Contents', [...(Array.isArray(own) ? own : [contents]), this.pdf.addStream({}, Buffer.from(frame, 'latin1'))]);
    }
    const all = this.pdf.get(link.page.dict.get('Annots')) || [];
    link.page.dict.set('Annots', all.filter((ref) => ref.num !== link.ref.num));
  }

  /** Writes the document: `doc` its elements, `links` its link annotations. */
  document(doc, links) {
    const { pdf } = this;
    const root = pdf.add(null);
    const top = pdf.add(null);
    each(doc, (x) => { if (x.role === 'Reference' && x.note) each(x.kids, (k) => { if (k.role === 'Link') k.callsNote = true; }); });
    const kids = doc.map((x) => this.element(x, top)).filter(Boolean);
    // links over nothing that is told: the "of 22" at the foot of each page
    const rest = links.filter((link) => !link.written);
    for (const own of Map.groupBy(rest, (link) => link.target || '').values()) if (this.isOfEachPage(own)) own.forEach((link) => this.leaveOut(link));
    for (const link of rest) if (link.isLeftOut && !link.written) this.leaveOut(link);
    for (const link of rest) if (!link.written) kids.push(this.element(element('Link', [], { links: [link] }), top));
    each(doc, (x) => {
      if (x.role !== 'Reference' || !x.written) return;
      const notes = (x.notes || [x.note]).filter((note) => note.written);
      if (notes.length) x.written.dict.set('Ref', notes.map((note) => note.written.ref));
      // a note may be called for at several places
      for (const note of notes) note.written.dict.set('Ref', [...(note.written.dict.get('Ref') || []), x.written.ref]);
    });
    pdf.set(top, dict({ Type: name('StructElem'), S: name('Document'), P: root, K: kids }));
    const parents = this.pages.flatMap((page, i) => [i, pdf.add(Array.from(page.elements, (r) => r ?? null))]);
    for (const [key, ref] of this.annotations) parents.push(key, ref);
    pdf.set(root, dict({
      Type: name('StructTreeRoot'), K: [top], ParentTree: pdf.add(dict({ Nums: parents })), ParentTreeNextKey: this.nextKey,
      IDTree: this.notes.length ? pdf.add(dict({ Names: this.notes.flat() })) : undefined,
    }));
    pdf.root().set('StructTreeRoot', root);
    pdf.root().set('MarkInfo', dict({ Marked: true }));
  }
}

module.exports = { StructureWriter, boxOf };
