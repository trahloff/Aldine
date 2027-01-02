/** What the PDF says about itself: title, language, the claim to be PDF/UA-1 where it may be made, and what the author has said besides. */
const { name, dict, textString, textOfString, Str, Stream } = require('./pdf.js');
const { escape } = require('./mathml.js');

/** Properties of the author's metadata that the tagged copy says itself, or that are not true of it. */
const REPLACED = /^(dc:(title|language)|(pdfaid|pdfuaid|pdfxid|pdfvtid|pdfeid):\w+)$/;
const MAX_METADATA = 1 << 20;

/** The tags of some XML: [{ name, from, to, opens, closes }]; null when they do not nest. */
function tagsOf(xml) {
  const out = [];
  const open = [];
  for (const m of xml.matchAll(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|</g)) {
    if (!m[2]) { if (m[0] === '<') return null; continue; }
    const tag = { name: m[2], from: m.index, to: m.index + m[0].length, opens: !m[1], closes: !!m[1] || !!m[4], partner: null };
    if (m[1]) {
      const begin = open.pop();
      if (begin?.name !== tag.name) return null;
      begin.partner = tag;
    } else if (!m[4]) open.push(tag);
    out.push(tag);
  }
  return open.length ? null : out;
}

/** The author's metadata without what is `REPLACED`: { packet, end (where more goes in), about }, or null when there is none to be read. */
function authorsMetadata(pdf) {
  const stream = pdf.get(pdf.root().get('Metadata'));
  if (!(stream instanceof Stream)) return null;
  let xml;
  try { xml = new TextDecoder('utf-8', { fatal: true }).decode(pdf.data(stream)); } catch { return null; }
  // an entity of its own could stand for anything
  if (xml.length > MAX_METADATA || /<!(DOCTYPE|ENTITY)/i.test(xml) || /&(?!(amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/i.test(xml)) return null;
  const tags = tagsOf(xml);
  const rdf = tags?.find((t) => t.name === 'rdf:RDF' && t.partner);
  if (!rdf || !/<\?xpacket end/.test(xml.slice(rdf.partner.to))) return null;
  let packet = '';
  let at = 0;
  let about = '';
  for (const t of tags) {
    if (t.from < at || !t.opens) continue;
    if (REPLACED.test(t.name)) {
      packet += xml.slice(at, t.from);
      at = (t.partner || t).to;
    } else if (t.name === 'rdf:Description') {
      const head = xml.slice(t.from, t.to);
      about ||= /\srdf:about\s*=\s*["']([^"']*)["']/.exec(head)?.[1] || '';
      packet += xml.slice(at, t.from) + head.replace(/\s([\w-]+:[\w-]+)\s*=\s*("[^"]*"|'[^']*')/g, (all, key) => (REPLACED.test(key) ? '' : all));
      at = t.to;
    }
  }
  const before = packet.length + rdf.partner.from - at;
  return { packet: packet + xml.slice(at), end: before, about };
}

/** Text in XML, without what XML cannot hold. */
const xmlText = (s) => escape(s.replace(/[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, ''));
const DC = 'xmlns:dc="http://purl.org/dc/elements/1.1/"';

/** Writes title and language, and keeps what the author's metadata says. `names`: the authors, for a PDF that names none; `isUA`: whether the file says that it is PDF/UA-1. */
function describe(pdf, title, language, { names = [], isUA = false } = {}) {
  const root = pdf.root();
  root.set('Lang', textString(language));
  root.set('ViewerPreferences', new Map(pdf.get(root.get('ViewerPreferences')) || []).set('DisplayDocTitle', true));
  // each choice of layers needs a name, and none may depend on whether the page is seen or printed
  const layers = pdf.get(root.get('OCProperties'));
  if (layers instanceof Map) {
    for (const own of [layers.get('D'), ...(pdf.get(layers.get('Configs')) || [])].map((x) => pdf.get(x)).filter((x) => x instanceof Map)) {
      own.delete('AS');
      const name = pdf.get(own.get('Name'));
      if (!(name instanceof Str) || !textOfString(name).trim()) own.set('Name', textString('Layers'));
    }
  }
  let info = pdf.get(pdf.trailer.get('Info'));
  if (!(info instanceof Map)) pdf.trailer.set('Info', pdf.add(info = new Map()));
  info.set('Title', textString(title));

  const said = (key) => { const s = pdf.get(info.get(key)); return s instanceof Str ? textOfString(s).trim() : ''; };
  const own = (about, more) => `<rdf:Description rdf:about="${about}" ${DC} xmlns:pdfuaid="http://www.aiim.org/pdfua/ns/id/"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlText(title)}</rdf:li></rdf:Alt></dc:title><dc:language><rdf:Bag><rdf:li>${xmlText(language)}</rdf:li></rdf:Bag></dc:language>${more}${isUA ? '<pdfuaid:part>1</pdfuaid:part>' : ''}</rdf:Description>`;
  const creators = (list) => (list.length ? `<dc:creator><rdf:Seq>${list.map((one) => `<rdf:li>${xmlText(one)}</rdf:li>`).join('')}</rdf:Seq></dc:creator>` : '');
  const authors = authorsMetadata(pdf);
  const isNamed = !!said('Author') || /\b(?:creator|Author)\b/.test(authors?.packet || '');
  if (!isNamed && names.length) info.set('Author', textString(names.join(', ')));
  let xmp;
  if (authors) xmp = authors.packet.slice(0, authors.end) + own(authors.about, isNamed ? '' : creators(names)) + authors.packet.slice(authors.end);
  else {
    const [author, subject] = [said('Author'), said('Subject')];
    const more = creators(isNamed ? [author].filter(Boolean) : names)
      + (subject ? `<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${xmlText(subject)}</rdf:li></rdf:Alt></dc:description>` : '');
    xmp = `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">${own('', more)}</rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;
  }
  root.set('Metadata', pdf.addStream({ Type: name('Metadata'), Subtype: name('XML') }, Buffer.from(xmp), true));
}

module.exports = { describe };
