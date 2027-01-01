/**
 * The raised marks behind the names of authors: Ann Oar ¹,² †. Each is one
 * mark, whatever it is typed as, and leads to the affiliations and notes that
 * begin with it; one without such a place is told as "mark 2, 3". Without this
 * a number would belong to the name.
 */
const { element, leaf, isText, piecesOf, textPieces, textOf, each } = require('./elements.js');
const { speech } = require('./speech.js');

const SIGN = /^[∗*⋆★†‡§¶‖∥#♯✉]$/;
const IN_MARK = /^[\p{Ll}\d,;()∗*⋆★†‡§¶‖∥#✉]$/u;
/** One mark of several: 12, a, ab, † or ∗∗. */
const LABEL = /\d{1,3}|\p{Ll}{1,2}|([∗*⋆★†‡§¶‖∥#✉])\1*/gu;
const MOST_IN_MARK = 40;
/** 3rd, IIIe and Prof.ª are words. */
const ENDING = /^(?:st|nd|rd|th|er|re|[eèoaª]|in|me|lle|ra|os|as)$/;
const TITLE_BEFORE = /(?:^|[^\p{L}])(?:Prof|Dr|Dra|Sr|Sra|Mme?|Mlle|D|N|\d+|[IVXLC]+)\.?$/u;
/** Small words in a list of names. */
const BETWEEN = /^(?:and|und|et|y|e|i|en|og|och|&|\||·|•|with|von|vom|van|der|den|dem|de|del|della|di|da|do|dos|das|du|la|le|ter|ten|zu|zur|bin|ibn|al|el|af|av|\p{Ll}{1,4}['’-]?\p{Lu}.*)$/u;
const NO_NAME = /(?:Universi|Institu|Departe?ment|School|Laborator|Cent(?:er|re|ro)\b|Facult|College|Academy|Correspond|Abstract|Keywords|Contents|E-?mail:)/i;

/** Whether a paper has both ⋆ and ∗ before its first section: then they lead to two notes and have two names. */
let areTwoStars = false;
/** The signs alike to a reader: a ∗ typed as * leads to the same note. */
const asOne = (label) => label.replace(areTwoStars ? /[*★]/g : /[*⋆★]/g, '∗').replace(/∥/g, '‖');
/** The text of a run, one letter for each piece: an a of mathematics is an a. */
const lettersOf = (run) => run.map((p) => p.text.normalize('NFKC')[0]).join('');
/** The marks of a run: { label, index }. A blank parts two, 3 1 4 of a class that sets no comma; `isKnown`: what leads somewhere, so that ¹² of a paper with the places 1 and 2 alone is both. */
function marksIn(run, isKnown = null) {
  return [...lettersOf(run).matchAll(LABEL)].flatMap(({ 0: label, index }) => {
    if (label.length < 2 || SIGN.test(label[0])) return [{ label, index }];
    const cuts = [...label].map((_, n) => n).filter((n) => n && (run[index + n].space || run[index + n].x - run[index + n - 1].x2 > 0.15 * run[index + n].size));
    const isPair = isKnown && !cuts.length && /^\d+$/.test(label) && !isKnown(label) && [...label].every((c, n) => isKnown(c) && (!n || c > label[n - 1]));
    return (isPair ? [...label].map((_, n) => n) : [0, ...cuts]).map((n, i, all) => ({ label: label.slice(n, all[i + 1]), index: index + n }));
  });
}
const labelsOf = (run, isKnown) => marksIn(run, isKnown).map(({ label }) => asOne(label));

const isAbove = (p, base) => p.stream === base.stream && p.y > base.y + 0.15 * base.size && p.y < base.y + base.size && (p.size < 0.85 * base.size || SIGN.test(p.text));

/** The runs of marks in the pieces of a line: { from, to, isBefore }, `isBefore` for ¹Mill House, whose mark stands before what it marks. `behindPicture`: what follows a small picture, the ORCID iD of the author before. */
function runsIn(text, behindPicture = new Set()) {
  const runs = [];
  for (let i = 0; i < text.length; i++) {
    const p = text[i];
    if (!IN_MARK.test(p.text) || /^[,;)]$/.test(p.text)) continue;
    const before = text[i - 1];
    const size = (from) => { let to = from; while (to < text.length && to - from < MOST_IN_MARK && IN_MARK.test(text[to].text) && text[to].stream === p.stream && Math.abs(text[to].y - p.y) < 0.35 * p.size && (text[to].size < 1.2 * p.size)) to++; return to; };
    const end = size(i);
    const next = text[end];
    const stands = !!next && /^[\p{L}{]/u.test(next.text) && !next.newline && text.slice(i, end).every((q) => isAbove(q, next));
    // ² [logo] Bakery Hall: the picture is the room behind the mark
    const hasLogo = stands && behindPicture.has(next) && p.space && p.x - before?.x2 > 0.5 * p.size;
    const isBehind = !!before && isAbove(p, before) && !p.newline && !hasLogo && !(stands && !behindPicture.has(p) && next.x - text[end - 1].x2 < 0.6 * (p.x - before.x2));
    if (isBehind) {
      let to = end;
      while (/^[,;]$/.test(text[to - 1].text)) to--;
      runs.push({ from: i, to });
      i = to - 1;
    } else if (stands && (!before || p.space || p.newline)) {
      runs.push({ from: i, to: end, isBefore: true });
      i = end - 1;
    }
  }
  return runs;
}

/** A run without what is part of the name it stands in, or null: McReed with a raised c, 3rd, IIIe. What was parted there is joined again. */
function ownMark(text, { from, to, isBefore }) {
  const wordBefore = (at) => /\S*$/.exec(text.slice(Math.max(0, at - 12), at).map((p) => (p.space ? ' ' : '') + p.text).join(''))[0];
  const runOf = (at) => text.slice(at, to).map((p) => p.text).join('');
  if (/\d$/.test(wordBefore(from)) && /^(?:st|nd|rd|th)/.test(runOf(from))) { from += 2; while (from < to && /^[,;]$/.test(text[from].text)) from++; if (from === to) return null; }
  if (/^\d+(?:st|nd|rd|th)$/.test(runOf(from))) return null;
  if (/^\p{Ll}+$/u.test(runOf(from))) {
    const [word, next, last] = [wordBefore(from), text[to], text[to - 1]];
    if (/^\p{Lu}$/u.test(word) && next && !next.newline && next.stream === last.stream && /^\p{L}$/u.test(next.text) && next.x - last.x2 < 0.12 * next.size) { text[from].space = false; next.space = false; return null; }
    if (ENDING.test(runOf(from)) && TITLE_BEFORE.test(word)) return null;
  }
  return { from, to, isBefore };
}

/** Whether the words beside the marks are names and what stands between names. */
function isOfNames(text, runs) {
  const inRun = new Set(runs.flatMap(({ from, to }) => text.slice(from, to)));
  let words = '';
  text.forEach((p) => { words += inRun.has(p) ? ' ' : (p.space || p.newline ? ' ' : '') + p.text; });
  if (NO_NAME.test(words)) return false;
  // llncs sets the ORCID iD beside the mark
  const all = words.replace(/\[?\d{4}(?:-[\dX]{4}){3}\]?/g, ' ').split(/[\s,;]+/).filter((w) => /[\p{L}\d]/u.test(w) || BETWEEN.test(w));
  const others = all.filter((w) => !/^[("“]?\p{Lu}/u.test(w) && !/^[\p{Lo}·]+$/u.test(w) && !BETWEEN.test(w) && !w.includes('@'));
  return all.length > 0 && others.length <= 0.12 * all.length;
}

/**
 * What a mark leads to, by the mark: a paragraph, a note or an item that
 * begins with it, else one that has it before a word. Of two paragraphs that
 * begin with it the one that stands in the list of them all, 1 Mill House
 * above 2 School of Fields; null where nothing tells which.
 */
function placesOf(doc, front, lines) {
  // of 12 also the 1 and the 2
  const called = new Set([...lines.values()].flatMap(({ text, runs }) => runs.flatMap(({ from, to }) => labelsOf(text.slice(from, to)).flatMap((label) => (/^\d{2,}$/.test(label) ? [label, ...label] : [label])))));
  const [first, inner, plain, listed, later] = Array.from({ length: 5 }, () => new Map());
  const add = (places, label, x) => { const one = asOne(label); if (called.has(one) && !places.get(one)?.includes(x)) places.set(one, [...(places.get(one) || []), x]); };
  const addRuns = (x, text) => { for (const { from, to, isBefore } of runsIn(text)) if (isBefore) for (const label of labelsOf(text.slice(from, to))) add(from ? inner : first, label, x); };
  // amsart sets the addresses at the end
  let last = doc.length;
  while (last > 0 && /^(?:P|Note)$/.test(doc[last - 1].role) && !front.has(doc[last - 1])) last--;
  const paragraphs = [...front, ...doc.slice(last).filter((y) => runsIn(textPieces(y))[0]?.from === 0)].filter((x) => x.role === 'P' && !lines.has(x));
  for (const x of paragraphs) {
    addRuns(x, textPieces(x));
    // ∗ Corresponding author, with a sign as large as the words
    const [sign] = /^(?:[∗*⋆★]{1,3}|[†‡§¶‖∥]{1,2})(?=\s*[\p{L}(])/u.exec(textOf(x).trim()) || [];
    if (sign) add(first, sign, x);
    // a number too, where nothing raised begins so
    const [, label] = (front.has(x) && /^(\d{1,2}|\p{Ll})[.)]?\s*(?=\p{Lu})/u.exec(textOf(x).trim())) || [];
    if (label) add(plain, label, x);
  }
  const inFront = new Set();
  each([...front], (x) => inFront.add(x));
  each(doc, (x) => {
    if (!/^(?:Note|LI)$/.test(x.role)) return;
    const label = x.kids[0]?.role === 'Lbl' ? asOne(textOf(x.kids[0]).trim().replace(/[().]/g, '')) : '';
    // 1 Mill House, 2 School of Fields, all in one note
    if (x.role === 'Note' && inFront.has(x)) addRuns(x, textPieces({ kids: x.kids.filter((k) => k.role !== 'Lbl') }));
    if (label && (inFront.has(x) || x.isOfPlaces)) add(listed, label, x); else if (label && [...label].every((c) => SIGN.test(c))) add(later, label, x);
  });
  // the note 1 one author has is that of the next one too
  for (const x of lines.keys()) for (const k of x.kids) if (k.role === 'Reference') add(later, textOf(k).trim().replace(/[().]/g, ''), k.note);
  const beginning = new Set([...first.values(), ...plain.values()].flat());
  const isInList = (x) => { const at = paragraphs.indexOf(x); return [-1, 1].some((n) => beginning.has(paragraphs[at + n])); };
  const only = (list) => (list?.length > 1 ? list.filter(isInList) : list || []);
  return new Map([...called].map((label) => {
    for (const places of [first, listed, plain, inner, later]) {
      const own = only(places.get(label));
      if (own.length === 1) return [label, own[0]];
      if (places.get(label)?.length > 1) return [label, null];
    }
    return [label, null];
  }));
}

/** "2, 3", "dagger". */
const wordsFor = (labels) => labels.map((label) => (SIGN.test(label[0]) ? [...label].map((c) => (c === '∗' ? 'star' : c === '⋆' ? 'open star' : c === '✉' ? 'envelope' : speech({ type: 'mo', text: c }))).join(' ') : label)).join(', ');

const hasSign = (text) => [...text].some((c) => SIGN.test(c));
/** Tells what a mark holds in words, "mark star": a voice may leave a ⋆ out. What is a link stays one. */
function inWords(kids, isCall = true, isKnown = null) {
  let isFirst = isCall;
  const say = (list) => list.map((k) => {
    if (k.role === 'Link') return Object.assign(k, { kids: say(k.kids) });
    const words = wordsFor(labelsOf(textPieces(k), isKnown));
    if (!words) return k;
    const alt = isFirst ? `mark ${words}` : words;
    isFirst = false;
    return element('Span', [leaf(piecesOf(k))], { alt, isOfMark: true, isShown: !isCall });
  });
  return say(kids);
}

/** The marks of a run by themselves, each with its place, and what stands between them: a web page has a link for each. */
function partsOf(run, placeOf, isKnown = null) {
  const nameOf = (label) => ({ alt: `mark ${wordsFor([asOne(label)])}`, isOfMark: true });
  const out = [];
  let done = 0;
  // each sign is one letter to the page
  for (const m of marksIn(run, isKnown)) {
    if (m.index > done) out.push(leaf(run.slice(done, m.index)));
    done = m.index + m.label.length;
    const own = leaf(run.slice(m.index, done));
    const note = placeOf(m);
    out.push(note ? element('Reference', [own], { note, ...(hasSign(m.label) && nameOf(m.label)) }) : element('Span', [own], nameOf(m.label)));
  }
  return out;
}

/** The kids of a line anew, with one element for each run of marks. `tellsAll`: each is told as a mark, also one that leads to its place. */
function withMarks(x, text, runs, places, tellsAll) {
  const runOf = new Map(runs.flatMap((run) => text.slice(run.from, run.to).map((p) => [p, run])));
  // the notes found before
  const called = new Map();
  const parts = [];
  const put = (k, run) => { if (run && parts.at(-1)?.run === run) parts.at(-1).kids.push(k); else if (run) parts.push({ run, kids: [k] }); else parts.push(k); };
  for (const k of x.kids) {
    const own = textPieces(k);
    if (!k.pieces) {
      const of = own.length && own.every((p) => runOf.get(p) === runOf.get(own[0])) ? runOf.get(own[0]) : null;
      if (of && k.role === 'Reference') for (const p of own) called.set(p, k.note);
      if (of && k.role === 'Link') { of.isLinked = true; k.kids = k.kids.map((y) => (y.role === 'Formula' ? leaf(piecesOf(y)) : y)); }
      // its link stays
      if (of && k.role === 'Reference') k.kids.forEach((y) => put(y.role === 'Formula' ? leaf(piecesOf(y)) : y, of)); else put(of && /^(?:Formula|Span)$/.test(k.role) ? leaf(piecesOf(k)) : k, of);
      continue;
    }
    let piece = [];
    let now = null;
    const flush = () => { if (piece.length) put(leaf(piece), now); piece = []; };
    for (const p of k.pieces) { const run = isText(p) ? runOf.get(p) || null : now; if (run !== now) { flush(); now = run; } piece.push(p); }
    flush();
  }
  return parts.map((part) => {
    if (!part.run) return part;
    const { from, to, isLinked } = part.run;
    const kids = part.kids.reduce((out, k) => { if (k.pieces && out.at(-1)?.pieces) out.at(-1).pieces.push(...k.pieces); else out.push(k.pieces ? leaf([...k.pieces]) : k); return out; }, []);
    text[from].space = true;
    const run = text.slice(from, to);
    const isKnown = (label) => !!places.get(asOne(label));
    const placeOf = (m) => called.get(text[from + m.index]) || places.get(asOne(m.label));
    const marks = marksIn(run, isKnown);
    const notes = [...new Set(marks.map(placeOf).filter(Boolean))];
    // a mark that leads nowhere is told, too
    const isTold = tellsAll || hasSign(lettersOf(run)) || marks.some((m) => !placeOf(m));
    if (notes.length) return element('Reference', isTold ? inWords(kids, true, isKnown) : kids, { note: notes[0], notes, parts: (isTold || notes.length > 1) && partsOf(run, placeOf, isKnown) });
    // a link of the class leads there already
    if (isLinked) return element('Span', kids);
    return element('Span', kids, { alt: `mark ${wordsFor(labelsOf(run))}`, isOfMark: true });
  });
}

const isPicture = (x) => x.role === 'Figure' || (x.role === 'Link' && x.kids.some((y) => y.role === 'Figure'));

/** What follows each of two or more marks that count on, ¹Mill House ²Bakery Hall, each in a new line or behind a wide gap: the pieces they begin with. `label`: the mark set apart before them. */
function countedMarks(x, label) {
  const text = x.kids.filter((k) => !/^(?:Note|Figure)$/.test(k.role)).flatMap(textPieces);
  const behindPicture = new Set(x.kids.flatMap((k, i) => (i && isPicture(x.kids[i - 1]) ? textPieces(k).slice(0, 1) : [])));
  const labelOf = ({ from, to }) => lettersOf(text.slice(from, to));
  const runs = runsIn(text, behindPicture).filter((run) => run.isBefore && /^(?:\d{1,2}|\p{Ll})$/u.test(labelOf(run)));
  const labels = [...(label ? [label] : []), ...runs.map(labelOf)];
  const next = (l) => (/\d/.test(l) ? String(Number(l) + 1) : String.fromCodePoint(l.codePointAt(0) + 1));
  if (labels.length < 2 || !/^[1a]$/.test(labels[0]) || !labels.every((l, i) => !i || l === next(labels[i - 1])) || (!label && runs[0].from)) return [];
  const gapAt = (n) => text[n].x - text[n - 1].x2;
  const starts = new Set(runs.map(({ from }) => from));
  const blanks = text.map((_, n) => n).filter((n) => n && text[n].space && !text[n].newline && !starts.has(n)).map(gapAt).sort((a, b) => a - b);
  const blank = blanks[blanks.length >> 1] || Infinity;
  const isApart = ({ from }) => !from || text[from].newline || gapAt(from) > Math.min(0.9 * text[from - 1].size, Math.max(2.5 * blank, 0.4 * text[from - 1].size));
  // a note set justified has the blank of its words before each: three that count on, each before a capital, are places
  const areListed = labels.length > 2 && /^1$/.test(labels[0]) && runs.every(({ from, to }) => /^\p{Lu}$/u.test(text[to]?.text || '') && (!from || text[from].space || text[from].newline));
  return areListed || runs.every(isApart) ? runs.slice(label ? 0 : 1).map(({ from, to }) => text.slice(from, to)) : [];
}

/** The kids before a piece and those from it on. */
function cutBefore(kids, p) {
  const at = kids.findIndex((k) => piecesOf(k).includes(p));
  const own = kids[at];
  const n = own.pieces ? own.pieces.indexOf(p) : 0;
  return [[...kids.slice(0, at), ...(n ? [leaf(own.pieces.slice(0, n))] : [])], [n ? leaf(own.pieces.slice(n)) : own, ...kids.slice(at + 1)]];
}

/** Parts the places of authors that stand in one paragraph or one note, each with its mark: heard on, the 2 of the next would belong to the one before. */
function partPlaces(doc, front) {
  const end = doc.findIndex((x, i) => i > 0 && /^H\d?$/.test(x.role) && !x.isTitle && !/^\W*(?:abstract|key ?words|index terms|summary|zusammenfassung|r[ée]sum[ée]|resumen|resumo)\b/iu.test(textOf(x)));
  for (let i = 0; i < (end < 0 ? doc.length : end); i++) {
    const x = doc[i];
    if (x.role === 'P' && front.has(x)) {
      const marks = countedMarks(x);
      for (const [p] of marks.reverse()) { const [before, rest] = cutBefore(x.kids, p); x.kids = before; const made = { ...x, kids: rest }; doc.splice(i + 1, 0, made); front.add(made); }
    } else if (x.role === 'Note' && x.kids.length === 2 && x.kids[0].role === 'Lbl' && x.kids[1].role === 'P') {
      const [label, body] = x.kids;
      const marks = countedMarks(body, textOf(label).trim());
      if (marks.length) x.isOfPlaces = true;
      for (const mark of marks.reverse()) {
        const [before, rest] = cutBefore(body.kids, mark[0]);
        body.kids = before;
        const after = cutBefore(rest, mark.at(-1))[1];
        const words = after[0].pieces ? [...(after[0].pieces.length > 1 ? [leaf(after[0].pieces.slice(1))] : []), ...after.slice(1)] : after.slice(1);
        doc.splice(i + 1, 0, { ...x, kids: [{ ...label, kids: [leaf(mark)] }, { ...body, kids: words }] });
      }
    }
  }
}

/** Whether a paragraph is of sentences, and no list of names or of places. */
const isProse = (text) => { const words = text.match(/\p{L}[\p{L}’'-]*/gu) || []; return words.length > 25 && words.filter((w) => /^\p{Ll}{2}/u.test(w)).length > 0.6 * words.length; };

/** Makes every raised mark in the lines of authors one mark. */
function tellAuthorMarks(doc) {
  const begin = Math.max(0, doc.findIndex((x) => x.isTitle || x.role === 'Title' || x.role === 'H1'));
  // a letter to a journal has no headings: there it goes to the first paragraph of sentences
  const [heading, prose] = [doc.findIndex((x, i) => i > begin && /^H\d?$/.test(x.role)), () => doc.findIndex((x, i) => i > begin && x.role === 'P' && isProse(textOf(x)))];
  const end = heading < 0 ? prose() : heading;
  const front = new Set(doc.slice(begin, end < 0 ? begin : end));
  partPlaces(doc, front);
  // of the notes there, for a product may have a ⋆
  const signs = new Set();
  each([...front], (x) => { const label = x.role === 'Reference' ? x : x.role === 'Note' && x.kids[0]?.role === 'Lbl' ? x.kids[0] : null; if (label) for (const p of textPieces(label)) signs.add(p.text); });
  for (const x of front) if (x.role === 'P') { const text = textPieces(x); for (const { from, to } of runsIn(text)) for (const p of text.slice(from, to)) signs.add(p.text); }
  areTwoStars = signs.has('⋆') && (signs.has('∗') || signs.has('*'));
  const lines = new Map();
  for (const x of front) {
    if (x.role !== 'P') continue;
    const text = x.kids.filter((k) => !/^(?:Note|Figure)$/.test(k.role)).flatMap(textPieces);
    const behindPicture = new Set(x.kids.flatMap((k, i) => (i && isPicture(x.kids[i - 1]) ? textPieces(k).slice(0, 1) : [])));
    const runs = runsIn(text, behindPicture).map((run) => (run.isBefore ? run : ownMark(text, run))).filter(Boolean);
    if (runs.length && !runs[0].isBefore && isOfNames(text, runs)) lines.set(x, { text, runs: runs.filter((run) => !run.isBefore) });
  }
  if (!lines.size) return;
  const places = placesOf(doc, front, lines);
  // of 1, 2 and 1 the place of the first may have no mark: "mark 1" beside a bare 2 would be two kinds of things
  const isKnown = (label) => !!places.get(asOne(label));
  const isLost = ([x, { text, runs }]) => { const known = new Set(x.kids.filter((k) => k.role === 'Reference').flatMap((k) => labelsOf(textPieces(k)))); return runs.some(({ from, to }) => labelsOf(text.slice(from, to), isKnown).some((label) => /\d/.test(label) && !places.get(label) && !known.has(label))); };
  // 3 1 4, which nothing but a blank parts, would be one number
  const isClose = ([, { text, runs }]) => runs.some(({ from, to }) => marksIn(text.slice(from, to), isKnown).some((m, i, all) => i > 0 && all[i - 1].index + all[i - 1].label.length === m.index && /\d/.test(m.label)));
  // "mark 1, star" at one author and a bare 1 at the next would be two kinds of things as well
  const isBesideSign = ([, { text, runs }]) => runs.some(({ from, to }) => { const label = lettersOf(text.slice(from, to)); return hasSign(label) && /[\p{L}\d]/u.test(label); });
  const tellsAll = [...lines].some((line) => isLost(line) || isClose(line) || isBesideSign(line));
  for (const [x, { text, runs }] of lines) x.kids = withMarks(x, text, runs, places, tellsAll);
}

/**
 * Tells the sign that calls for a note, a ∗ or †, by its name wherever it
 * stands, and the one the note begins with: "star" without the "mark".
 */
function tellSignsOfNotes(doc) {
  const isOfSigns = (x) => { const text = textPieces(x); return text.length > 0 && text.every((p) => SIGN.test(p.text)); };
  const notes = new Set();
  each(doc, (x) => {
    if (x.role === 'Note') notes.add(x);
    if (x.role !== 'Reference') return;
    for (const note of x.notes || [x.note]) notes.add(note);
    if (x.notes || !isOfSigns(x)) return;
    x.parts = partsOf(textPieces(x), () => x.note);
    x.kids = inWords(x.kids);
  });
  for (const x of notes) {
    const [first] = x.kids;
    if (first?.role === 'Lbl') { if (isOfSigns(first)) first.kids = inWords(first.kids, false); continue; }
    // ∗ Corresponding author, a paragraph
    if (x.role !== 'P' || !first?.pieces) continue;
    const to = first.pieces.findIndex((p) => isText(p) && !SIGN.test(p.text));
    const sign = leaf(to < 0 ? first.pieces : first.pieces.slice(0, to));
    if (isOfSigns(sign)) x.kids.splice(0, 1, ...inWords([sign], false), ...(to < 0 ? [] : [leaf(first.pieces.slice(to))]));
  }
}

module.exports = { tellAuthorMarks, tellSignsOfNotes };
