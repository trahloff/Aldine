// told.js ACCESS OUT [PART OF] < LIST: what the writer in the folder ACCESS tells of each paper of LIST ("folder root.tex"
// a line): its tables, lists, notes and captions, as JSON in OUT.PART.json. The folder of a paper holds its source, main.pdf and main.record.
const fs = require('fs');
const path = require('path');

const [access, out, part = '0', of = '1'] = process.argv.slice(2);
const from = (name) => require(path.resolve(access, name));

// the elements as the audit gets them, before they become a PDF
let last = null;
const audit = from('audit.js');
const real = audit.audit;
audit.audit = (given) => { last = given; return real(given); };
const { tag } = from('tag.js');
const { textOf, piecesOf, wordsOf, find } = from('elements.js');

const text = (x) => textOf(x).replace(/\s+/g, ' ').trim();
const labels = (x, are) => ({ kids: x.kids.filter((k) => (k.role === 'Lbl') === are) });

/** What stands in `doc`; `nameOf` tells the path of a file by its number. */
function told(doc, nameOf) {
  const all = { tabs: [], lists: [], notes: [], caps: [], refs: [], flat: '' };
  const place = (x) => { const p = piecesOf(x).find((q) => q.file && q.line); return p ? [nameOf(p.file), p.line] : null; };
  const words = (list) => { for (const x of list) { if (x.pieces) all.flat += `${wordsOf(x.pieces)} `; else words(x.kids || []); } };
  words(doc);

  const cell = (q) => ({ r: q.role, s: q.scope || null, w: q.columns || 1, h: q.rows || 1, t: text(q), l: place(q), inner: !!find([q], (z) => z.role === 'Table') });
  const rowsOf = (x) => (x.kids || []).flatMap((k) => (k.role === 'TR' ? [k.kids.filter((q) => /^T[HD]$/.test(q.role)).map(cell)] : k.role === 'Table' || k.pieces ? [] : rowsOf(k)));
  const item = (k) => ({ lbl: text(labels(k, true)), t: text(labels(k, false)).slice(0, 200), l: place(k) });

  const visit = (list, around) => {
    for (const x of list) {
      if (!x.kids) continue;
      let here = around;
      if (x.role === 'Sect' && x.float) here = { ...here, float: x.kids.map((k) => k.role).join(' ') };
      if (x.role === 'Table') {
        all.tabs.push({ ev: x.event ? [nameOf(x.event.file), x.event.line] : null, rows: rowsOf(x), at: place(x), nested: !!around.inTable });
        here = { ...here, inTable: true };
      }
      if (x.role === 'Caption') all.caps.push({ t: text(x), l: place(x), with: around.float || null });
      if (x.role === 'Note') all.notes.push({ t: text(labels(x, false)), lbl: text(labels(x, true)), l: place(x) });
      if (x.role === 'L') {
        all.lists.push({ l: place(x), depth: around.depth || 0, refs: !!x.isReferences, items: x.kids.filter((k) => k.role === 'LI').map(item) });
        here = { ...here, depth: (around.depth || 0) + 1 };
      }
      x.kids.forEach((k, i) => {
        if (k.role !== 'Reference') return;
        for (const n of k.notes || (k.note ? [k.note] : [])) all.refs.push({ b: text({ kids: x.kids.slice(0, i) }).slice(-60), m: text(k), n: text(labels(n, false)).slice(0, 80) });
      });
      visit(x.kids, here);
    }
  };
  visit(doc, {});

  // each paragraph, heading and note by itself, as front.py reads them
  const INLINE = ['Reference', 'Link', 'Span', 'Formula', 'Em', 'Strong', 'Lbl'];
  const alts = (x) => [...(x.alt === undefined || x.alt === null ? [] : [[text(x), x.alt]]), ...(x.kids || []).flatMap(alts)];
  const blocks = (list) => list.filter((x) => x.kids).flatMap((x) => {
    if (x.role !== 'Note' && x.role[0] !== 'H' && !x.kids.some((k) => k.pieces || INLINE.includes(k.role))) return blocks(x.kids);
    return [{ role: x.role, t: text(x), alts: alts(x), refs: x.kids.filter((k) => k.role === 'Reference').map((k) => ({ t: text(k), notes: (k.notes || (k.note ? [k.note] : [])).map(text) })) }];
  });
  all.blocks = blocks(doc);

  // the formulas: words, MathML, and where their first and last characters are typed
  const ends = (list) => (list.length > 12 ? [...list.slice(0, 6), ...list.slice(-6)] : list);
  const formulas = (list) => list.filter((x) => x.kids).flatMap((x) => (x.role !== 'Formula' ? formulas(x.kids) : [{ alt: x.alt, m: x.mathml || null, p: ends(piecesOf(x).filter((p) => p.file && p.line)).map((p) => [nameOf(p.file), p.line, p.place % 1048576]) }]));
  all.F = formulas(doc);
  return all;
}

const papers = fs.readFileSync(0, 'utf8').trim().split('\n').filter((_, i) => i % of === Number(part));
const results = papers.map((line) => {
  const [d, root = 'main.tex'] = line.split(' ');
  try {
    last = null;
    const read = (name) => fs.readFileSync(path.join(d, name));
    tag({ pdf: read(fs.existsSync(path.join(d, 'main.out.pdf')) ? 'main.out.pdf' : 'main.pdf'), record: read('main.record'), dir: d, rootFile: root, fonts: '/nonexistent', glyphs: null, tellsFiles: true });
    const files = last.record.files;
    const nameOf = (file) => { const n = files?.[file]; return typeof n === 'string' ? n : n?.name || file; };
    return { d, root, ...told(last.doc, nameOf) };
  } catch (e) {
    return { d, root, err: e.message };
  }
});
fs.writeFileSync(`${out}.${part}.json`, JSON.stringify(results));
