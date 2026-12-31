/**
 * Whether the words are read in the order of the page. TeX puts a page
 * together in the order it is read, whatever its macros made first, so words
 * the tags read earlier or later than the page has them stand in a wrong place.
 */
const { isText, piecesOf, textPieces, wordsOf, textOf } = require('./elements.js');
const { append } = require('./lists.js');

/** Headings of what still belongs to the title page. */
const ABSTRACT = /^(abstract|summary|keywords|key words|zusammenfassung|résumé|resumen)\W*$/i;
/** What begins with the mark of a note. */
const NOTE = /^[∗*†‡§¶⋆]/u;
/** What TeX places by itself, or a \multirow puts beside several rows: read where it belongs, wherever the page has it. */
const isApart = (x) => x.rows > 1 || x.role === 'Note' || x.role === 'Caption' || !!x.float || !!x.marginal || !!x.notice || !!x.isAfloat;

/** The flows of a document: [[unit]], each to be read from top to bottom; a unit is a word or a formula, as its pieces. */
function flowsOf(doc, title) {
  const flows = [];
  const walk = (list, flow) => {
    for (const x of list) {
      if (x.pieces) {
        let word = [];
        // a copy, without the room the list had to grow
        const end = () => { if (word.length) flow.push(word.slice()); word = []; };
        for (const p of x.pieces) {
          if (!isText(p) || p.order === undefined || !p.stream?.page || !p.text || p.isMoved) continue;
          if (p.space || p.newline) end();
          word.push(p);
        }
        end();
      } else if (x.role === 'Formula') {
        const pieces = piecesOf(x).filter((p) => isText(p) && p.order !== undefined && p.stream?.page);
        if (pieces.length) flow.push(pieces);
      } else if (x.role === 'Figure' || x.endsProof) continue; // the square of \qedhere stands in the row of the number, which TeX may set first
      else if (isApart(x) || x === title) { const own = []; flows.push(own); walk(x.kids, own); } else walk(x.kids, flow);
    }
  };
  const main = [];
  flows.push(main);
  walk(doc, main);
  return flows;
}

/** The longest part of `numbers` that only grows: at each place 1 when that is of it. */
function growing(numbers) {
  const ends = [];
  const before = [];
  numbers.forEach((n, i) => {
    let [a, b] = [0, ends.length];
    while (a < b) { const m = (a + b) >> 1; if (numbers[ends[m]] <= n) a = m + 1; else b = m; }
    before[i] = a ? ends[a - 1] : -1;
    ends[a] = i;
  });
  const out = new Uint8Array(numbers.length);
  for (let i = ends.at(-1) ?? -1; i >= 0; i = before[i]) out[i] = 1;
  return out;
}

const NUMBER_ALONE = /^\s*\([A-Z]?\.?\d+(\.\d+)*[a-z′]?\)[\s.,;:]*$/;
/**
 * Words read in another place than the page has them: [{ text, piece }], those
 * that follow each other together. `title`: the title's element, which goes first.
 */
function outOfOrder(doc, title) {
  const out = [];
  for (const flow of flowsOf(doc, title)) {
    const right = growing(flow.map((unit) => unit.reduce((n, p) => Math.min(n, p.order), Infinity)));
    let run = null;
    flow.forEach((unit, i) => {
      if (right[i]) { run = null; return; }
      if (!run) out.push(run = []);
      append(run, unit);
    });
  }
  // a class sets the authors' lines, their addresses and notes on them where it likes
  const body = doc.findIndex((x) => /^H/.test(x.role) && x !== title && !ABSTRACT.test(textOf(x)));
  const misplaced = new Set(out.flat());
  const free = new Set(doc.filter((x, i) => i < body || NOTE.test(textOf(x))).map((x) => textPieces(x).filter((p) => p.text)).filter((own) => own.every((p) => misplaced.has(p))).flat());
  // what stands right behind the title was put there: an abstract typed before the authors, or the authors below the head of a journal
  const second = title && doc[doc.indexOf(title) + 1];
  if (second?.role === 'P') for (const p of textPieces(second)) free.add(p);
  // the number of an equation of pictures, before or behind its stop
  for (const x of doc) if (NUMBER_ALONE.test(textOf(x))) for (const p of textPieces(x)) free.add(p);
  return out.map((pieces) => pieces.filter((p) => !free.has(p))).filter((pieces) => pieces.length).map((pieces) => ({ text: wordsOf(pieces), piece: pieces[0] })).filter(({ text }) => /[\p{L}\p{N}]/u.test(text));
}

/** The characters pdfTeX has turned round, as \beginR asks: they stand in the source the other way. */
function turnedRound(pieces) {
  const out = [];
  let run = [];
  const end = () => { if (run.length > 4) append(out, run); run = []; };
  for (let i = 1; i < pieces.length; i++) {
    const [a, b] = [pieces[i - 1], pieces[i]];
    const back = isText(a) && isText(b) && a.stream === b.stream && a.moment === b.moment && a.file === b.file && a.place > b.place && a.place - b.place < 8;
    if (!back) { end(); continue; }
    if (!run.length) run.push(a);
    run.push(b);
  }
  end();
  return out;
}

module.exports = { outOfOrder, turnedRound };
