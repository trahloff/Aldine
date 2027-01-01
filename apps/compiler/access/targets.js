/** Where the links of a document lead: addresses outside that are safe to open, and the elements the inner ones mean. */
const { Name, Ref, Str, Stream } = require('./pdf.js');
const { isText, each, piecesOf, textOf } = require('./elements.js');
const { TooDeep } = require('./depth.js');

const OUTSIDE = new Set(['http:', 'https:', 'mailto:']);
const MAX_ADDRESS = 4000;
const MAX_NAMES = 100_000;
/** A name tree deeper than this is refused rather than left to end the calls where nobody can name the depth. */
const MAX_TREE = 1000;

/** The kinds of element a destination's name speaks of, as hyperref names them. */
const KINDS = [
  ['reference', /^(cite|bib)/i], ['heading', /^(part|chapter|(sub)*section|(sub)?paragraph|appendix|section\*|chapter\*)\b/i],
  ['float', /^(figure|table|sub(figure|table|float)|lstlisting|listing|algo|float|wrap|longtable|video)/i], ['formula', /^(equation|AMS|subequation|align)/i],
  ['note', /^(H?footnote|mpfootnote|H?endnote|thanks|tfn)/i],
];
/** How far above its element a destination may stand, and beside it, in points. */
const ABOVE = 90;
const BESIDE = 200;
const COLUMN = 150;

/** What begins with the name of a host, and an e-mail address, typed without what says that they are one. */
const HOST_ALONE = /^(?:www\.[a-z\d]|(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+(?:com|org|net|edu|gov|io|eu|ai|dev|info|app|int|co|uk|de|fr|jp|ch|it|es|nl|at|be|se|dk|no|fi|pl|pt|cz|ca|cn|kr|in|br|au)(?=[/?#]|$))/i;
const MAIL_ALONE = /^[\w.+-]+@(?:[a-z\d-]+\.)+[a-z]{2,}$/i;
/** An address with "https://" or "mailto:" where it lacks that: a program that shows the PDF takes it for a file, and the link opens nothing. */
const wholeAddress = (address) => (MAIL_ALONE.test(address) ? `mailto:${address}` : HOST_ALONE.test(address) ? `https://${address}` : address);

/** An address as it goes into a link, or null when it is none that may be opened. */
function safeAddress(text) {
  const address = text.trim();
  if (address.length > MAX_ADDRESS) return null;
  let url;
  try { url = new URL(wholeAddress(address)); } catch { return null; }
  if (!OUTSIDE.has(url.protocol) || url.username || url.password) return null;
  return url.href;
}

/** The rectangle of an element on the page it begins on: { page, x0, x1, top, bottom }, or null. */
function placeOf(x) {
  const pieces = piecesOf(x).filter((p) => p.stream?.page && (p.box || (isText(p) && p.px !== undefined)));
  const page = pieces[0]?.stream.page;
  if (!page) return null;
  const out = { page, x0: Infinity, x1: -Infinity, top: -Infinity, bottom: Infinity };
  for (const p of pieces) {
    if (p.stream.page !== page) continue;
    const [x0, y0, x1, y1] = p.box || [Math.min(p.px, p.px2 ?? p.px), p.py, Math.max(p.px, p.px2 ?? p.px), p.py + 0.8 * p.size];
    out.x0 = Math.min(out.x0, x0);
    out.x1 = Math.max(out.x1, x1);
    out.top = Math.max(out.top, y1);
    out.bottom = Math.min(out.bottom, y0);
  }
  return out;
}

class Targets {
  constructor(pdf, pages, doc) {
    this.pdf = pdf;
    this.pageOf = new Map(pages.map((p) => [p.ref instanceof Ref ? p.ref.num : -1, p]));
    this.names = null;
    /** Page -> [{ x, kind, place }] in the order of the document. */
    this.elements = new Map();
    const add = (x, kind, at = x) => {
      const place = placeOf(at);
      if (!place) return;
      if (!this.elements.has(place.page)) this.elements.set(place.page, []);
      this.elements.get(place.page).push({ x, kind, place });
    };
    const inFloat = new Set();
    each(doc, (x) => {
      const isFloat = x.role === 'Sect' && !!x.float;
      if (isFloat || inFloat.has(x)) for (const k of x.kids) inFloat.add(k);
      if (isFloat) for (const c of x.float.captions) add(x, 'caption', c);
      if (/^H\d$/.test(x.role)) add(x, 'heading');
      else if (x.role === 'LI') add(x, 'reference');
      else if (isFloat || (['Table', 'Figure'].includes(x.role) && !inFloat.has(x))) add(x, 'float');
      else if (x.role === 'Formula' && x.display) add(x, 'formula');
      else if (x.role === 'Note') add(x, 'note');
      else if (x.role === 'P') add(x, /^\s*(\[[^\]]{1,30}\]|\d+\.)/.test(textOf(x)) ? 'entry' : 'text');
    });
    // references set as paragraphs
    const items = [...this.elements.values()].flat();
    if (items.some((e) => e.kind === 'entry')) for (const e of items) if (e.kind === 'entry') e.kind = items.some((r) => r.kind === 'reference' && r.x.kids.some((k) => k === e.x || k.kids?.includes(e.x))) ? 'text' : 'reference';
  }

  /** The destinations with names: name -> destination. */
  destinations() {
    if (this.names) return this.names;
    const { pdf } = this;
    this.names = new Map();
    const old = pdf.get(pdf.root().get('Dests'));
    if (old instanceof Map) for (const [k, v] of old) this.names.set(k, v);
    const seen = new Set();
    const walk = (ref, depth) => {
      const node = pdf.get(ref);
      if (!(node instanceof Map) || seen.has(node) || this.names.size > MAX_NAMES) return;
      if (depth > MAX_TREE) throw new TooDeep();
      seen.add(node);
      const list = pdf.get(node.get('Names')) || [];
      for (let i = 0; i + 1 < list.length; i += 2) {
        const key = pdf.get(list[i]);
        if (key instanceof Str) this.names.set(key.bytes.toString('latin1'), list[i + 1]);
      }
      for (const kid of pdf.get(node.get('Kids')) || []) walk(kid, depth + 1);
    };
    walk(pdf.get(pdf.root().get('Names'))?.get?.('Dests'), 0);
    return this.names;
  }

  /** The address of a link annotation as the author typed it, or null when it leads elsewhere. */
  static typed(pdf, annotation) {
    const action = pdf.get(annotation.get('A'));
    const uri = action instanceof Map && pdf.get(action.get('S'))?.name === 'URI' ? pdf.get(action.get('URI')) : null;
    return uri instanceof Str ? uri.bytes.toString('utf8').trim() : null;
  }

  /** { address }, { element, cites } or null for a link annotation; `cites`: whether it leads to an entry of the references. */
  of(annotation) {
    const { pdf } = this;
    const action = pdf.get(annotation.get('A'));
    const kind = action instanceof Map ? pdf.get(action.get('S'))?.name : null;
    if (kind === 'URI') {
      const uri = pdf.get(action.get('URI'));
      const address = uri instanceof Str ? safeAddress(uri.bytes.toString('utf8')) : null;
      return address && { address };
    }
    if (kind && kind !== 'GoTo') return null;
    let to = pdf.get(kind ? action.get('D') : annotation.get('Dest'));
    let called = '';
    if (to instanceof Str || to instanceof Name) {
      called = to instanceof Str ? to.bytes.toString('latin1') : to.name;
      to = pdf.get(this.destinations().get(called));
    }
    if (to instanceof Map) to = pdf.get(to.get('D'));
    if (to instanceof Stream || !Array.isArray(to) || !(to[0] instanceof Ref)) return null;
    const page = this.pageOf.get(to[0].num);
    if (!page) return null;
    const how = pdf.get(to[1])?.name;
    const n = (i) => { const v = pdf.get(to[i]); return typeof v === 'number' ? v : null; };
    const [left, top] = how === 'XYZ' ? [n(2), n(3)] : how === 'FitR' ? [n(2), n(5)] : /^FitB?H$/.test(how) ? [null, n(2)] : [null, null];
    const element = this.nearest(page, left, top, called);
    return element && { element, cites: KINDS[0][1].test(called) };
  }

  nearest(page, left, top, called) {
    const here = this.elements.get(page) || [];
    if (top === null || /^(page|Doc-Start)/.test(called)) return here.find((e) => e.kind !== 'caption')?.x || null;
    const wanted = KINDS.find(([, is]) => is.test(called))?.[0];
    const best = (list) => {
      let found = null;
      for (const { x, place } of list) {
        const down = top - place.top;
        let far = down >= -4 ? down : top > place.bottom + 8 ? 12 : Infinity;
        if (left !== null) far += left > place.x1 + 2 || left < place.x0 - BESIDE ? 1000 : Math.abs(left - place.x0) / 10;
        if (far < ABOVE && far < (found?.far ?? Infinity)) found = { x, far };
      }
      return found?.x || null;
    };
    const of = (list) => (wanted ? list.filter((e) => e.kind === wanted) : list.filter((e) => !['reference', 'caption'].includes(e.kind)));
    // at the end of a column or page TeX may leave the destination there and take the words along
    const after = () => {
      const next = [...this.pageOf.values()];
      const first = (list) => list.sort((a, b) => (Math.abs(a.place.x0 - b.place.x0) > COLUMN ? a.place.x0 - b.place.x0 : b.place.top - a.place.top))[0]?.x || null;
      return first(of(here).filter((e) => left !== null && e.place.x0 > left + COLUMN && e.place.top > top)) || first(of(this.elements.get(next[next.indexOf(page) + 1]) || []));
    };
    const others = here.filter((e) => !['reference', 'caption'].includes(e.kind));
    const captions = here.filter((e) => e.kind === 'caption');
    // without the caption package the destination stands at the caption, not at the float
    return (/^(figure|table)\*?\.(?!caption)/.test(called) && best(captions)) || best(of(here)) || (wanted && (wanted !== 'reference' || others.length + captions.length === here.length) && best(others)) || after();
  }
}

/** Notes on links that open nothing in the PDF, as their addresses lack "https://" or "mailto:": [{ kind, text, element, event }]. `typedAt(address)`: where the author typed one in \url or \href; a class may make a link of \email. */
function linksToNothing(doc, pdf, typedAt) {
  const notes = [];
  const seen = new Set();
  each(doc, (x) => {
    const address = x.role === 'Link' && x.links?.[0]?.annotation ? Targets.typed(pdf, x.links[0].annotation) : null;
    if (!address || address.length > MAX_ADDRESS || seen.has(address) || wholeAddress(address) === address) return;
    seen.add(address);
    const event = typedAt(address);
    if (!event) return;
    const isMail = MAIL_ALONE.test(address);
    notes.push({ kind: 'link', same: 'nowhere', isMail, element: x, event, text: `The link to "${address.length > 60 ? `${address.slice(0, 60)}…` : address}" may open nothing in the PDF, because its address lacks ${isMail ? 'mailto:' : 'https://'}` });
  });
  return notes;
}

module.exports = { Targets, safeAddress, linksToNothing };
