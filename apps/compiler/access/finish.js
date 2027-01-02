/** What can only be seen in the whole document: title, late headings, notes and their marks, levels, links. */
const { argumentsFrom, asTypeset, plain, letters, uncommented, withoutComment, CAPTION_WORDS } = require('./source.js');
const { inOutput, placeOf, unescape, utf8 } = require('./record.js');
const { serialise, Str, textOfString } = require('./pdf.js');
const { BROKEN, MONOSPACED, option, argumentsInText } = require('./build.js');
const { isBoldPiece, joinPages } = require('./tables.js');
const { applySaid, buildOf, questionAgain, questionOf } = require('./sure.js');
const { settleNames } = require('./score.js');
const { goesOn, NO_LETTER } = require('./place.js');
const { nameHandmade, nameCounted, levelAppendices } = require('./handheads.js');
const { findTypedLists } = require('./typedlists.js');
const { tellAuthorMarks, tellSignsOfNotes } = require('./authormarks.js');
const { findTypedNotes } = require('./tablenotes.js');
const { findNotices, headOfFirstPage } = require('./running.js');
const { indentCode, readKeys, tellIndents } = require('./code.js');
const { lookAlike, signWord, loneShapeName, signColour } = require('./keys.js');
const { readPaper } = require('./paper.js');
const { tellUnits } = require('./unitwords.js');
const { microOf, speech } = require('./speech.js');
const { mathml } = require('./mathml.js');
const { tellNumbersByLook } = require('./advice.js');
const { isText, isImage, isInline, element, block, leaf, piecesOf, textPieces, firstText, lastText, wordsOf, textOf, each, find, remove } = require('./elements.js');
const { boxAround, append, maxOf, minOf, replace } = require('./lists.js');
const { OWN } = require('./tongue.js');
const { attempted, gathered, settle } = require('./guard.js');
const { readAnswers } = require('./open.js');
const { wordsOfDrawing, wordsApart } = require('./drawings.js');

const wordsIn = (tex) => plain(utf8(unescape(tex)));

// ---- headings whose words TeX did not read as an argument at that place

/** The number of a caption alone. */
const LABEL = /^\p{L}+\.?\s*(?:[\d.]+|[IVXL]+)[.:]?$/u;
const REFERENCE = /\$[^$]*\$|\\\([\s\S]*?\\\)|\\(?:ref|eqref|autoref|cref|Cref|cite[a-z]*)\*?\s*(?:\{[^}]*\}|[^\s]*)|\\[A-Za-z]+/g;
const QUOTES = /^["'“”‘’„«»]$/;

/** How many letters and digits may stand before the words of a heading: "Appendix A.12". */
const NUMBERED = 20;

/** A heading's argument as text, its references still as commands. */
function textOfHeading(argument) {
  // the names in references may have blanks, and lose their braces: a blank ends them, or (\ref{a}-\ref{b}) would be one
  return plain(asTypeset(argument).replace(/\\\((.*?)\\\)/gs, '$$$1$$').replace(/(\\(?:ref|eqref|autoref|[cC]ref|cite[a-z]*)\*?)\s*(\[[^\]]*\])*\{[^{}]*\}/g, '$1{x} '));
}
/** The words in it that stand on the page as they are typed: \gls{ab} has none. */
const fragmentsOf = (tex) => tex.split(REFERENCE).map(letters).filter(Boolean);

/**
 * Splits a paragraph that begins with a heading: { head, rest } (kids), by the
 * heading's words with its formulas and references left out; null when the
 * paragraph does not begin with them.
 */
function splitRunIn({ kids }, argument) {
  const tex = textOfHeading(argument);
  const fragments = fragmentsOf(tex);
  const total = fragments.join('').length;
  if (!total) return null;
  const startsWithReference = tex.search(REFERENCE) === 0;
  const limit = 1.6 * total + 40;
  let seen = '';
  let next = 0;
  let from = 0;
  /** Behind the last word: the kid, and in it the piece. */
  let i = 0;
  let k = 0;
  scan: for (; i < kids.length; i++) {
    const x = kids[i];
    if (!x.pieces) {
      seen += letters(textOf(x));
      if (x.role !== 'Note' && seen.length > limit) return null;
      continue;
    }
    for (k = 0; k < x.pieces.length; k++) {
      if (!isText(x.pieces[k])) continue;
      seen += letters(x.pieces[k].text);
      if (seen.length > limit) return null;
      const at = seen.indexOf(fragments[next], from);
      if (at < 0) continue;
      // before a heading's words stands its number; a sentence that has them further on is none
      if (!next && at > NUMBERED && !startsWithReference) return null;
      from = seen.length;
      if (++next === fragments.length) { k++; break scan; }
    }
  }
  if (next < fragments.length) return null;

  const skip = (is) => { while (kids[i]?.pieces && k < kids[i].pieces.length && is.test(kids[i].pieces[k].text)) k++; };
  const goOn = () => { if (k >= kids[i].pieces?.length && i + 1 < kids.length) { i++; k = 0; } };
  // formulas and references at the end have no letters to go by: "the case $i=1$ ($f_1$)"
  const all = [...tex.matchAll(REFERENCE)];
  const ending = all.filter((m) => !letters(tex.slice(m.index).replace(REFERENCE, '')));
  for (const [n, m] of ending.entries()) {
    const isLast = n === ending.length - 1;
    const before = n ? ending[n - 1] : all[all.indexOf(m) - 1];
    goOn();
    // what the author typed in front of it: "of eq.~(\ref{…})"
    for (const c of /[^\p{L}\p{N}]*$/u.exec(tex.slice(before ? before.index + before[0].length : 0, m.index))[0].replace(/[\s~{}]/g, '')) if (kids[i]?.pieces?.[k]?.text === c) { k++; goOn(); }
    // \eqref prints brackets around the number that nobody has typed
    const inBrackets = /^\\(eq|auto|c|C)ref/.test(m[0]) && kids[i]?.pieces?.[k]?.text === '(';
    if (inBrackets) { k++; goOn(); }
    if (kids[i] && !kids[i].pieces) { i++; k = 0; } else if (kids[i]) {
      // the number ends at a blank; behind it the paragraph may begin with a capital
      let to = k;
      while (/^[\d.A-Z]$/.test(kids[i].pieces[to]?.text) && !(to > k && kids[i].pieces[to].space)) to++;
      // the a of (18a)
      if (to > k && /^[a-z]$/.test(kids[i].pieces[to]?.text) && !kids[i].pieces[to].space && /^\d$/.test(kids[i].pieces[to - 1].text) && !/^\p{L}$/u.test(kids[i].pieces[to + 1]?.text || '')) to++;
      // of a reference that another follows, a name may be printed
      if (isLast || kids[i].pieces.slice(k, to).some((p) => /\d/.test(p.text))) k = to;
    }
    if (inBrackets && kids[i]?.pieces) { goOn(); if (kids[i].pieces?.[k]?.text === ')') k++; }
  }
  if (kids[i]?.pieces && kids[i + 1]?.pieces?.length && /^[.:]$/.test(kids[i + 1].pieces[0].text)) goOn();
  // signs that end the argument
  for (const c of /[^\p{L}\p{N}\s$\\{}]*$/u.exec(tex)[0]) {
    if (kids[i]?.pieces && k >= kids[i].pieces.length) goOn();
    // '' is typed for ”
    const text = kids[i]?.pieces?.[k]?.text;
    if (text === c || (QUOTES.test(c) && QUOTES.test(text || ''))) k++;
  }
  skip(/^[.:]$/);

  const head = kids.slice(0, i);
  const rest = kids.slice(i + 1);
  const at = kids[i];
  if (at?.pieces) {
    if (k) head.push(leaf(at.pieces.slice(0, k)));
    if (k < at.pieces.length) rest.unshift(leaf(at.pieces.slice(k)));
  } else if (at) rest.unshift(at);
  return { head, rest, isOpen: ending.some(([m]) => /^(?:\$|\\[A-Za-z]*(?:ref|cite))/i.test(m)) };
}

/** What the author typed behind the argument of a heading, on its line. */
function behindArgument(source, args) {
  if (args?.to === undefined) return '';
  return source.lines(args.file)[Math.floor(args.to / 1048576)]?.slice(args.to % 1048576).replace(/^\s*\}/, '').replace(/^(?:\s*\\label\s*\{[^{}]*\})+/, '') || '';
}

/**
 * The words of a run-in heading all come from the place its paragraph begins
 * at. What a reference or formula at its end prints is known by that: { head,
 * rest } with the rest of them in the head. TeX may have read the first letter
 * behind them, but the words of a command behind them come from there as well.
 */
function withReferences({ head, rest }, typed) {
  const words = head.flatMap(textPieces);
  const [first] = words;
  if (!first || words.some((p) => p.place !== first.place || p.file !== first.file)) return { head, rest };
  const isHere = (p) => p.place === first.place && p.file === first.file;
  const behind = rest.flatMap(textPieces);
  const end = behind.findIndex((p) => !isHere(p));
  if (end < 0) return { head, rest };
  // a formula in the heading may have signs of the text's font
  let to = behind.slice(0, end).findLastIndex((p) => p.font !== behind[end].font) + 1;
  // \paragraph{…}\textbf{Lemma}: the words of the command end it
  if (/^\s*\\[A-Za-z]/.test(typed)) {
    const next = letters(plain(typed)).slice(0, 8);
    let said = '';
    const starts = behind.slice(0, to).map((p) => { const at = said.length; said += letters(p.text || ''); return at; });
    const at = next.length > 2 ? said.indexOf(next) : -1;
    if (at < 0) return { head, rest };
    to = starts.findIndex((n, k) => n >= at && letters(behind[k].text || ''));
  }
  const own = new Set(behind.slice(0, to));
  const isHead = (p) => !isText(p) || own.has(p);
  let i = 0;
  while (rest[i] && rest[i].role !== 'Note' && textPieces(rest[i]).length && piecesOf(rest[i]).every(isHead)) i++;
  const more = rest.slice(0, i);
  const left = rest.slice(i);
  const n = left[0]?.pieces?.findIndex((p) => !isHead(p)) ?? -1;
  if (n > 0) { more.push(leaf(left[0].pieces.slice(0, n))); left[0] = leaf(left[0].pieces.slice(n)); }
  if (!more.some((x) => textPieces(x).length)) return { head, rest };
  // a link that the words were cut in is one
  const joined = head.at(-1).pieces && more[0].pieces ? [...head.slice(0, -1), leaf([...head.at(-1).pieces, ...more[0].pieces]), ...more.slice(1)] : [...head, ...more];
  return { head: joined, rest: left };
}

/** Splits a paragraph whose first words stand in another font than its last, or at the first change when they are `short`: { head, rest } (kids), or null. */
function splitByFont({ kids }, fonts, short = false) {
  // microtype stretches each line's font by itself: name+20, name-12
  const fontOf = (p) => `${(fonts[p.font] || '').replace(/[+-]\d+$/, '')} ${p.size}`;
  const text = kids.flatMap((x) => (x.pieces ? x.pieces.filter(isText) : []));
  const most = text.length ? fontOf(text.at(-1)) : '';
  let n = short ? 0 : text.findIndex((p) => fontOf(p) === most);
  if (n < 1 || n > 150) {
    // the last word may be a number or a sign of another font: then the first change counts
    n = text.findIndex((p) => fontOf(p) !== fontOf(text[0]));
    if (n < 2 || n > 40 || !text[n].space) return null;
  }
  const i = kids.findIndex((x) => x.pieces?.includes(text[n]));
  const k = kids[i].pieces.indexOf(text[n]);
  return { head: [...kids.slice(0, i), ...(k ? [leaf(kids[i].pieces.slice(0, k))] : [])], rest: [leaf(kids[i].pieces.slice(k)), ...kids.slice(i + 1)] };
}

/** Whether what follows the words of a heading comes from the same place in the same font: its macros made more of them. */
function isAllHead({ head, rest }) {
  const last = lastText(head);
  const more = piecesOf({ kids: rest }).filter(isText);
  return !!last && more.length < 200 && more.every((p) => p.font === last.font && p.moment === last.moment && p.file === last.file && p.place === last.place);
}

const NUMBER_OF_HEADING = /^(§ ?)?[\dA-Z]+(\.\d+)*[.)]?$/;
const isOnlyNumber = (x) => NUMBER_OF_HEADING.test(textOf(x).trim());

/** The same for a heading that is only a number. */
function splitNumber({ kids }) {
  const [first] = kids;
  const n = first?.pieces ? first.pieces.findIndex((p, i) => i && p.space) : -1;
  const number = wordsOf(first?.pieces?.slice(0, n) || []);
  if (n < 0 || !NUMBER_OF_HEADING.test(number)) return null;
  // "A ferry leaves" begins with a word
  if (!/\d/.test(number) && first.pieces[0].font === first.pieces[n].font) return null;
  return { head: [leaf(first.pieces.slice(0, n))], rest: [leaf(first.pieces.slice(n)), ...kids.slice(1)] };
}

/** The same for a run-in heading that is `count` formulas and nothing else, behind its number and with its stop. */
function splitFormulas({ kids }, count) {
  const at = kids.flatMap((x, i) => (x.role === 'Formula' ? [i] : []))[count - 1];
  if (at === undefined || !kids.slice(0, at).every((x) => x.role === 'Formula' || !letters(textOf(x)) || isOnlyNumber(x))) return null;
  const [head, rest] = [kids.slice(0, at + 1), kids.slice(at + 1)];
  const next = rest[0]?.pieces;
  const stop = next ? next.findIndex(isText) : -1;
  if (stop >= 0 && next[stop].text === '.' && !next[stop].space) { head.push(leaf(next.slice(0, stop + 1))); rest.splice(0, 1, ...(next.length > stop + 1 ? [leaf(next.slice(stop + 1))] : [])); }
  return rest.length ? { head, rest } : null;
}

const hasWords = (argument) => !!letters(argument.replace(/\\[A-Za-z@]+/g, ''));

const NAME_AND_NUMBER = /^\p{L}[\p{L}. ]{1,20}\s[\dA-Z]{1,4}\.?$/u;

/** Among how many paragraphs made after its call the words of a heading are looked for. */
const NEAR = 8;

/** The code a paragraph is, or null. */
const codeIn = (x) => (x.kids.length === 1 && x.kids[0].role === 'Code' ? x.kids[0] : null);

/** Looks for the headings that are still missing: in the first paragraphs made after the call. */
function findLateHeadings(doc, builder) {
  const paragraphs = [];
  /** The paragraphs of the items of a list. */
  const inItems = new Set();
  /** What stands in floats, which may be typeset between a heading and its text: an algorithm has many paragraphs. */
  const inFloats = new Set();
  each(doc, (x) => { if (x.float) each(x.kids, (y) => inFloats.add(y)); });
  each(doc, (x, siblings) => {
    if (x.role === 'P') paragraphs.push({ x, siblings });
    if (x.role === 'LI') each(x.kids, (y) => inItems.add(y));
  });
  for (const heading of builder.headings) {
    if (heading.found) continue;
    // an argument of commands only (\refname) says nothing about the words
    let argument = asTypeset((heading.args?.braces[0] || '').replace(/\\(?:@mkboth|markboth|markright)\b.*/s, '').replace(/\\(?:text)?color\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}/g, ' '));
    // nor does one of references only: \cref{wind}
    const numbers = argument.replace(/(\\[A-Za-z]*ref\*?)\s*\{[^{}]*\}/g, '$1 ');
    const isReference = numbers !== argument && !hasWords(numbers);
    if (isReference) argument = numbers;
    const isExpanded = !hasWords(argument);
    const after = paragraphs.filter((p) => p.x.role === 'P').map((p) => ({ ...p, moment: firstText(p.x)?.moment }))
      .filter((p) => p.moment >= heading.moment).sort((a, b) => a.moment - b.moment);
    if (isExpanded) {
      const said = builder.source.wordings(argument);
      argument = said.find((w) => hasWords(w) && after.slice(0, NEAR).some((p) => !inItems.has(p.x) && splitRunIn(codeIn(p.x) || p.x, utf8(w)))) ?? said[0];
    }
    // a figure called for between a run-in heading and its text is made before both
    // and a listing in it has a paragraph for each line
    const near = [...after.slice(0, NEAR), ...after.slice(NEAR).filter((p) => !inFloats.has(p.x)).slice(0, NEAR)];
    const first = (hasWords(argument) && near.find((p) => !(isExpanded && inItems.has(p.x)) && splitRunIn(codeIn(p.x) || p.x, utf8(argument)))) || after[0];
    if (!first) continue;
    const { siblings } = first;
    let { x } = first;
    // "Chapter 1" stands in a paragraph of its own above the words when all of it comes from one place
    const under = siblings[siblings.indexOf(x) + 1];
    // \appendix[Proof of \ldots] sets the word and the words below each other
    const told = letters(plain(utf8(argumentsInText(heading.event.text)?.braces[0] || ''))).replace(/^appendixname(nobreakspace)?/, '');
    if (told && under?.role === 'P' && letters(textOf(under)) === told && /^appendix$/i.test(textOf(x))) {
      Object.assign(x, { role: 'H', heading });
      Object.assign(under, { role: 'H', heading });
      heading.found = true;
      continue;
    }
    let label = under?.role === 'P' && NAME_AND_NUMBER.test(textOf(x)) && firstText(x).place === heading.event.place && firstText(under)?.place === heading.event.place ? x : null;
    if (label) x = under;
    // what comes next is a source of the list: a class leaves \refname empty, or it has another meaning here than at the end of the document
    if ((isExpanded || !hasWords(argument)) && inItems.has(x)) { heading.found = true; continue; }
    // "Appendix" on a line above the words, both from one call: \appendix[Proof] of IEEEtran
    const above = siblings[siblings.indexOf(x) - 1];
    if (!label && above?.role === 'P' && textOf(above).length < 40 && firstText(above)?.moment >= heading.moment && [above, x].every((y) => firstText(y).place === heading.event.place)) label = above;
    // \subsection{} numbers a passage without naming it
    const isEmpty = heading.args?.braces.length === 1 && !argument.trim();
    // \chapter*{} only begins a page, \paragraph{} without a number only a passage
    if (isEmpty && (/\*\s*\{?$/.test(builder.source.before(heading.event, 40)) || (!splitNumber(x) && !isOnlyNumber(x)))) { heading.found = true; continue; }
    // words that a command of the author's own stands for are in the text, but not in the argument
    const whole = builder.source.expand(argument);
    // words that are defined where the writer cannot read them stand in a font of their own
    // the words of a run-in heading may begin the first line of a listing
    const line = codeIn(x) || x;
    // \gls{ab} prints words that nobody finds in the source
    const isTold = hasWords(argument) && [argument, whole].some((a) => fragmentsOf(textOfHeading(utf8(a))).length);
    const formulas = /^\s*(?:\\texorpdfstring\s*\{\s*)?((?:\$[^$]+\$[\s,]*)+)(?:\}\s*\{[^{}]*\}\s*)?$/.exec(heading.args?.braces[0] || '')?.[1];
    const ofFormulas = formulas && !isTold ? splitFormulas(line, formulas.match(/\$[^$]+\$/g).length) : null;
    const parts = ofFormulas || (isTold ? (whole !== argument && splitRunIn(line, utf8(whole))) || splitRunIn(line, utf8(argument)) || (isExpanded && splitByFont(line, builder.record.fonts)) : isEmpty ? splitNumber(line) : splitByFont(line, builder.record.fonts, isReference));
    if (parts?.isOpen) Object.assign(parts, withReferences(parts, behindArgument(builder.source, heading.args)));
    if (isTold || parts) {
      if (!parts) continue;
      heading.found = true;
      if (label) Object.assign(label, { role: 'H', heading });
      if (isAllHead(parts)) { Object.assign(x, { role: 'H', heading, listing: undefined, kids: line.kids }); continue; }
      siblings.splice(siblings.indexOf(x), parts.rest.length ? 0 : 1, block('H', parts.head, { heading }));
      line.kids = parts.rest;
    } else if (textOf(x).length < 200) {
      Object.assign(x, { role: 'H', heading });
      heading.found = true;
    } else builder.notes.push({ kind: 'heading', text: 'A heading was not found on the page', event: heading.event });
  }
}

/**
 * Looks for captions of floats a class typesets later and without their
 * environment, as a teaser: they and the pictures beside them become a float.
 */
function findLateCaptions(doc, builder) {
  const known = [];
  const read = new Map();
  const lettersIn = (x) => { if (!read.has(x)) read.set(x, letters(textOf(x))); return read.get(x); };
  each(doc, (x) => { if (x.role === 'Caption') known.push(letters(textOf(x))); });
  /** Makes a float of the caption at `i` and the pictures above it, else below it. */
  const isFree = (x) => x?.role === 'Figure' && !x.float;
  const floatOf = (kids, caption, moment) => {
    Object.assign(caption, { role: 'Caption', caption: moment });
    const figures = kids.filter((x) => x.role === 'Figure');
    const float = { name: 'figure', figures, captions: kids.filter((x) => x.role === 'Caption'), descriptions: builder.source.descriptionsIn(builder.source.floatWithCaption([letters(textOf(caption))]) || '') };
    for (const x of figures) x.float = float;
    return block('Sect', kids, { float });
  };
  const tie = (i, moment) => {
    let [from, to] = [i, i + 1];
    while (isFree(doc[from - 1])) from--;
    if (from === i) while (isFree(doc[to])) to++;
    doc.splice(from, to - from, floatOf(doc.slice(from, to), doc[i], moment));
  };
  // the parts of a teaser, each a picture above "(a) Wheel", all of them above the caption
  const isPart = (x) => /^(P|Caption)$/.test(x?.role) && /^\([\p{L}\d]{1,3}\)/u.test(textOf(x));
  // or its pictures stand in a table, words of the author between them
  const teaserAt = (i) => {
    const source = builder.source.floatWithCaption([lettersIn(doc[i])]);
    if (!source || !/\\begin\s*\{teaserfigure\*?\}/.test(source)) return i;
    const typed = builder.source.lettersOf(source);
    let left = builder.source.picturesIn(source);
    let from = i;
    for (let k = i - 1; left && k >= 0 && (isFree(doc[k]) || (doc[k].role === 'P' && typed.includes(lettersIn(doc[k])))); k--) if (isFree(doc[k])) { left--; from = k; }
    return from;
  };
  const isSub = (x) => x?.role === 'Sect' && /^sub/.test(x.float?.name || '');
  for (let i = 1; i < doc.length; i++) {
    if (!/^(P|Caption)$/.test(doc[i].role) || !CAPTION_WORDS.test(textOf(doc[i]))) continue;
    let from = i;
    while (isSub(doc[from - 1]) || (isPart(doc[from - 1]) && isFree(doc[from - 2]))) {
      from -= isSub(doc[from - 1]) ? 1 : 2;
      while (isFree(doc[from - 1])) from--;
    }
    if (from === i) from = teaserAt(i);
    if (from === i) continue;
    const kids = doc.slice(from, i + 1).flatMap((x) => (isSub(x) ? x.kids : [x]));
    for (const x of kids.slice(0, -1)) if (isPart(x)) Object.assign(x, { role: 'Caption', caption: x.caption ?? firstText(x)?.moment });
    doc.splice(from, i + 1 - from, floatOf(kids, doc[i], doc[i].caption ?? firstText(doc[i])?.moment));
    i = from;
  }
  // the engine side has named the caption, but no float was around it
  const besidePicture = (i) => [doc[i - 1], doc[i + 1]].some((x) => x?.role === 'Figure' && !x.float);
  for (const x of doc.filter((y) => y.role === 'Caption')) { const i = doc.indexOf(x); if (besidePicture(i)) tie(i, x.caption); }
  for (const { moment, args } of builder.captions) {
    const words = builder.source.lettersOf(args?.braces.at(-1) || '').slice(0, 40);
    if (words.length < 6 || known.some((k) => k.includes(words))) continue;
    // its number may be a line by itself
    const isIt = (x, k, all) => x.role === 'P' && firstText(x)?.moment >= moment && lettersIn(x).includes(words)
      && (CAPTION_WORDS.test(textOf(x)) || (all[k - 1]?.role === 'Caption' && LABEL.test(textOf(all[k - 1]))));
    const i = doc.findIndex(isIt);
    // the second one in a figure, typed in the argument of a command
    const sect = i < 0 && doc.find((x) => x.role === 'Sect' && x.float && x.kids.some(isIt));
    if (sect) { const caption = Object.assign(sect.kids.find(isIt), { role: 'Caption', caption: moment }); sect.float.captions.push(caption); }
    if (i >= 0) tie(i, moment);
  }
}

/** A caption by \captionof between paragraphs, and the table or the pictures beside it, become a float. */
function groupCaptions(doc) {
  const isFree = (x) => (x?.role === 'Figure' && x.block && !x.float) || x?.role === 'Table';
  for (let i = 0; i < doc.length; i++) {
    const caption = doc[i];
    if (caption.role !== 'Caption') continue;
    let [from, to] = [i, i + 1];
    const isTable = /^tab/i.test(textOf(caption));
    const [above, below] = [isFree(doc[i - 1]), isFree(doc[i + 1])];
    // a table's caption stands above it, a picture's below; what is of the other kind is another's
    const suits = (x) => (x.role === 'Table') === isTable;
    const isAbove = above && (!below || (suits(doc[i - 1]) && !(isTable && suits(doc[i + 1]))));
    if (!above && !below) continue;
    if (isAbove) do from--; while (doc[from].role === 'Figure' && isFree(doc[from - 1]) && doc[from - 1].role === 'Figure');
    else do to++; while (doc[to - 1].role === 'Figure' && isFree(doc[to]) && doc[to].role === 'Figure');
    const kids = doc.slice(from, to);
    const figures = kids.filter((x) => x.role === 'Figure');
    const float = { name: isTable ? 'table' : 'figure', figures, captions: [caption], descriptions: [] };
    for (const x of figures) x.float = float;
    doc.splice(from, to - from, block('Sect', kids, { float }));
    i = from;
  }
}

/** Joins the parts of a heading, and of a caption: its number and its words may come from different places. */
function joinParts(list) {
  for (let i = 0; i < list.length; i++) {
    const x = list[i];
    if (x.pieces) continue;
    if (x.before && list[i + 1]?.role === 'H' && list[i + 1].heading === x.before) Object.assign(x, { role: 'H', heading: x.before });
    const joins = (y) => (x.role === 'H' && y?.role === 'H' && y.heading === x.heading)
      || (x.role === 'Caption' && y?.role === 'Caption' && (x.caption === y.caption || LABEL.test(textOf(x))));
    while (joins(list[i + 1])) append(x.kids, list.splice(i + 1, 1)[0].kids);
    joinParts(x.kids);
  }
}

// ---- notes

/** How many characters at the start of a note are its mark. */
function markLength(text, own) {
  const most = Math.min(own, 4);
  let n = 0;
  // raised, or smaller than the note's words
  // no letters with an index behind them: RQ₃
  const isIndex = (p, q) => q.size < 0.85 * p.size;
  // nor a letter set as an accent and the letter below it, È
  const isAccented = (p, q) => /\p{L}/u.test(p.text) && !q.text;
  while (n < most && text[n + 1] && !isAccented(text[n], text[n + 1]) && (text.slice(n + 1, most + 1).some((p) => text[n].y > p.y + 0.15 * text[n].size && text[n].y < p.y + text[n].size && !isIndex(text[n], p)) || text[n].size < 0.85 * text[text.length - 1].size)) n++;
  if (n) return /\p{L}{3}/u.test(wordsOf(text.slice(0, n))) ? 0 : n;
  const numbered = /^\d{1,3}\.(?=\s)/.exec(wordsOf(text.slice(0, 5)));
  if (numbered && numbered[0].length <= own && text.length > numbered[0].length) return numbered[0].length;
  return /^(\d|[∗*†‡§¶‖])$/.test(wordsOf(text.slice(0, 1))) && text[1] && text[1].x - text[0].x2 > 0.1 * text[1].size ? 1 : 0;
}

/** Some fonts have the signs of notes raised in the size of the text: those of acmart with LuaLaTeX and XeLaTeX. */
const isRaisedSign = (p, before) => /^[∗*⋆★†‡§¶‖]$/.test(p.text) && p.stream === before.stream && p.y > before.y + 0.2 * before.size && p.y < before.y + before.size;

/** A formula that is only a note's mark, as $^{\ast}$ and the $^{(1)}$ of smfart. */
const isMarkFormula = (x) => {
  if (x?.role !== 'Formula') return false;
  const text = wordsOf(textPieces(x)).trim();
  // a bold 1, the identity, calls no note
  if (/^\d/.test(text) && /^(?!superscript )\p{L}+ /u.test(x.alt || '')) return false;
  // the signs of a class of its own: ^{+}, \sharp
  return /^([∗*⋆★†‡§¶‖∥]{1,3}|\d{1,2}|[+♯])$/.test(text) || (/^\(\d{1,2}\)$/.test(text) && /^superscript /.test(x.alt || ''));
};

/**
 * Where the marks of notes may stand, by page: stream -> [{ list, x, notes }] in
 * the order of the document. `x` is a leaf, or a formula that is only a mark;
 * `list` holds it; `notes` are the ones it stands in. A book has hundreds of
 * notes, and going through all of it for each took longer than all the rest.
 */
class MarkPlaces {
  constructor(doc) {
    this.doc = doc;
    this.byStream = new Map();
    for (const place of this.all()) for (const stream of streamsOf(place.x)) this.on(stream).push(place);
  }

  /** Those of all pages. */
  all() {
    if (this.known) return this.known;
    const found = [];
    const visit = (list, notes, inFormula) => {
      for (const x of list) {
        if (x.role === 'Reference' || x.role === 'Lbl') continue;
        if (x.pieces || isMarkFormula(x)) found.push({ list, x, notes, inFormula });
        else visit(x.kids, x.role === 'Note' ? [...notes, x] : notes, inFormula || x.role === 'Formula');
      }
    };
    visit(this.doc, [], false);
    return this.known = found;
  }

  on(stream) {
    if (!this.byStream.has(stream)) this.byStream.set(stream, []);
    return this.byStream.get(stream);
  }

  /** `leaves` were put in place of `x`. */
  replace(x, leaves) {
    this.known = null;
    for (const stream of streamsOf(x)) {
      const places = this.on(stream);
      const i = places.findIndex((place) => place.x === x);
      const { list, notes, inFormula } = places[i];
      places.splice(i, 1, ...leaves.filter((leaf) => streamsOf(leaf).has(stream)).map((leaf) => ({ list, x: leaf, notes, inFormula })));
    }
  }
}
const streamsOf = (x) => new Set(textPieces(x).map((p) => p.stream));

/** A mark with the star of formulas for that of the text: a class may set one of them in the text and the other below. */
const oneStar = (mark) => mark.replace(/\*/g, '∗');

/** The last place before the note, on its page or an earlier one, where its mark stands raised in the text; with `inFormulas` as a part of a formula, where the 1 of X¹ calls no note. */
function findMark(places, note, mark, before, inFormulas = false, onOther = false) {
  const own = oneStar(mark);
  const isMark = (s) => { const t = s.trim(); return t === own || (t.includes('*') && oneStar(t) === own); };
  const isNear = (p) => p.moment <= before.moment + (onOther ? 0 : 40) && (onOther ? !!p.stream?.page && p.stream !== before.stream : p.stream === before.stream);
  let best = null;
  // the nearest before the note, else the first behind it
  const isBetter = (moment) => !best || (moment > before.moment ? moment < best.moment : best.moment > before.moment || moment >= best.moment);
  for (const { list, x, notes, inFormula } of onOther ? places.all() : places.on(before.stream)) {
    if (notes.includes(note) || inFormula !== inFormulas) continue;
    if (!x.pieces) {
      const [first] = textPieces(x);
      if (first && isNear(first) && isMark(wordsOf(textPieces(x))) && isBetter(first.moment)) best = { list, x, moment: first.moment };
      continue;
    }
    const p = x.pieces;
    for (let from = 0; from < p.length; from++) {
      if (!isText(p[from]) || !isNear(p[from])) continue;
      let to = from;
      let s = '';
      while (to < p.length && s.length < mark.length) s += p[to++].text;
      if (!isMark(s)) continue;
      // the first star of *** is no *
      const isSame = (q) => !!q && q.text === p[from].text && q.y === p[from].y;
      if (/^[∗*⋆★†‡§¶]/.test(mark) && ((isSame(p[to]) && !p[to].space) || (isSame(p[from - 1]) && !p[from].space))) continue;
      // the mark may stand in a part of its own, as a title's
      const i = list.indexOf(x);
      const left = p[from - 1] || p[from].follows || lastText(list.slice(0, i));
      // the first in its line: what goes on behind the note tells its size
      const right = p[to] || firstText({ kids: list.slice(i + 1).filter((y) => y.role !== 'Note') });
      // the 1 of Reed b,1 stands beside other marks: the name before them counts
      let name = from - 1;
      while (p[name]?.y === p[from].y && p[name].size === p[from].size && /^[\da-z,]$/.test(p[name].text)) name--;
      const word = name < from - 1 && p[name + 1].text !== ',' && p[from].y > p[name]?.y && p[name].stream === p[from].stream && /\p{L}/u.test(p[name].text) ? p[name].size : 0;
      const around = Math.max(left && Math.abs(left.y - p[from].y) < left.size ? left.size : 0, right?.size || 0, word);
      // alone it may follow another small sign, as in $m_x$\footnote
      // the 3. of a step is no x³ at the end of a sentence
      // β₁ has an index, no mark
      // an integral behind it hangs from higher up
      const isLowered = !(left?.stream === p[from].stream && p[from].size < 0.85 * left.size && p[from].y > left.y + 0.2 * left.size && p[from].y < left.y + left.size) && [left, right].some((q) => q && q.stream === p[from].stream && p[from].size < 0.85 * q.size && p[from].y < q.y && q.y - p[from].y < 0.6 * q.size);
      const raised = !isLowered && (p.slice(from, to).every((q) => q.size < 0.85 * around) || (!p[from - 1] && !p[to] && p[from].size < 9) || (left && isRaisedSign(p[from], left)));
      if (raised && isBetter(p[from].moment)) best = { list, x, from, to, moment: p[from].moment };
    }
  }
  // a note for which the page had no room stands on the next one
  return best || onOther ? best : findMark(places, note, mark, before, inFormulas, true);
}

/**
 * The notes some classes (revtex, aastex) set as paragraphs while they are at
 * the names, and put at the foot of the page: each begins with a mark that
 * stands in the text before it, and lies below what was set later.
 */
function findFootNotes(doc) {
  const reach = (x) => { const own = textPieces(x).filter((p) => p.py !== undefined); return own.length ? { stream: own[0].stream, x0: minOf(own.map((p) => p.px)), x1: maxOf(own.map((p) => p.px2)), y: own[0].py } : null; };
  const reaches = new Map(doc.map((x) => [x, x.role === 'P' || x.role === 'H' ? reach(x) : null]));
  doc.forEach((x, i) => {
    const own = x.role === 'P' && reaches.get(x);
    // a paragraph that begins with the mark of the note called for in it is none
    if (!own?.stream?.page || x.kids.some((k) => k.role === 'Note')) return;
    const [first] = x.kids;
    const text = textPieces(x).filter((p) => p.text);
    const n = isMarkFormula(first) ? textPieces(first).length : first.pieces ? markLength(text, first.pieces.filter(isText).length) : 0;
    if (!n || n === text.length) return;
    const isAbove = (y) => { const r = reaches.get(y); return !!r && r.stream === own.stream && r.y > own.y + 1 && r.x0 < own.x1 && r.x1 > own.x0 && firstText(y).moment > text[0].moment; };
    // or by itself at the foot of a title page
    const others = [...reaches.values()].filter((r) => r && r !== own && r.stream === own.stream);
    const isWhole = textPieces(x).every((p) => !p.stream?.page || p.stream === own.stream);
    const isAlone = isWhole && others.length > 0 && others.every((r) => r.y > own.y + 4 * text[0].size) && own.y < 200;
    if (!(isAlone || doc.slice(i + 1).some(isAbove)) || !findMark(new MarkPlaces(doc.slice(0, i)), x, wordsOf(text.slice(0, n)).trim(), text[0])) return;
    Object.assign(x, { role: 'Note', kids: [block('P', x.kids)], block: undefined });
  });
}

/** Puts a note's mark that a class set as a paragraph of its own, small and raised, back before the words it marks. */
function joinMark(note) {
  const [mark, words] = note.kids;
  if (mark?.role !== 'P' || words?.role !== 'P' || mark.kids.some((k) => !k.pieces)) return;
  const [own, next] = [mark, words].map((x) => textPieces(x).filter((p) => p.text.trim()));
  if (!own.length || !next.length || !/^(\d{1,3}|[*∗†‡§¶‖]+|\p{Ll})$/u.test(own.map((p) => p.text).join('')) || !own.every((p) => p.size < 0.85 * next[0].size && p.stream === next[0].stream && p.y > next[0].y)) return;
  words.kids.unshift(...mark.kids);
  note.kids.shift();
}

/** Takes each note's mark off as its label, and links it with the mark in the text. */
function linkNotes(doc, isCalledAgain) {
  const notes = [];
  const labels = new Map();
  each(doc, (x) => { if (x.role === 'Note') notes.push(x); });
  for (const note of notes) {
    joinMark(note);
    let paragraph = note.kids[0];
    while (paragraph?.kids?.[0]?.kids && paragraph.kids[0].role !== 'Formula') [paragraph] = paragraph.kids;
    const first = paragraph?.kids?.[0];
    let label = null;
    if (isMarkFormula(first)) label = piecesOf(paragraph.kids.shift());
    else if (first?.pieces) {
      const text = textPieces(paragraph);
      const own = first.pieces.filter(isText).length;
      const n = note.collected ? Math.min(own, [...note.collected].length + (text[[...note.collected].length]?.text === '.')) : markLength(text, own);
      if (!n) continue;
      const cut = first.pieces.indexOf(text[n - 1]) + 1;
      label = first.pieces.slice(0, cut);
      first.pieces = first.pieces.slice(cut);
      if (!first.pieces.some(isText)) paragraph.kids.shift();
    } else continue;
    note.kids.unshift(element('Lbl', [leaf(label)]));
    labels.set(note, label.filter(isText));
  }
  const places = new MarkPlaces(doc);
  const link = (note, marks, inFormulas) => {
    const mark = findMark(places, note, wordsOf(marks).trim().replace(/\.$/, ''), marks[0], inFormulas);
    if (!mark) return;
    const { list, x, from, to } = mark;
    if (!x.pieces) { list.splice(list.indexOf(x), 1, element('Reference', [leaf(piecesOf(x))], { note })); places.replace(x, []); return; }
    const reference = element('Reference', [leaf(x.pieces.slice(from, to))], { note });
    const before = from ? [leaf(x.pieces.slice(0, from))] : [];
    const after = to < x.pieces.length ? [leaf(x.pieces.slice(to))] : [];
    list.splice(list.indexOf(x), 1, ...before, reference, ...after);
    places.replace(x, [...before, ...after]);
  };
  for (const [note, marks] of labels) link(note, marks, false);
  linkCells(doc, labels, isCalledAgain);
  const called = new Set();
  each(doc, (x) => { if (x.role === 'Reference') called.add(x.note); });
  for (const [note, marks] of labels) if (!called.has(note)) link(note, marks, true);
  bringToFloats(doc);
}

/** Puts the note called for in a table, a figure or its caption behind that: \tablefootnote sets it on the page the float comes to, sections later. */
function bringToFloats(doc) {
  const homes = new Map();
  const within = new Map();
  const visit = (list, float) => {
    for (const x of list) {
      if (x.pieces) continue;
      const own = x.role === 'Sect' && x.float ? x : float;
      if (x.role === 'Reference' && x.note && !homes.has(x.note)) homes.set(x.note, own);
      if (x.role === 'Note') within.set(x, { list, float: own });
      visit(x.kids, own);
    }
  };
  visit(doc, null);
  for (const [note, float] of homes) {
    // called for in the text before
    if (!float) continue;
    const place = within.get(note);
    if (!place || place.float === float) continue;
    place.list.splice(place.list.indexOf(note), 1);
    float.kids.push(note);
  }
}

/** A citation behind a word, "Reed [3]", has no power. */
const CITED = /\p{L}{2}\d? ?\[[1-9]\d*(?: ?[,–-] ?[1-9]\d*)*\]$/u;
/** The marks of a cell: a letter, a number or a sign, as \\tnote sets them. */
const LISTED_MARK = /^(?:[a-z]|\d{1,2}|[∗*⋆★†‡§¶‖#]{1,3})$/u;
/**
 * Links the marks raised in the cells and the caption of a table with the items of the list
 * right behind it, as threeparttable sets its notes: "14" with note 2 is no 142
 * and no 14 2. A small raised 2 behind a short word or 10 may be a power, km².
 */
function linkListedNotes(doc) {
  const visit = (siblings) => {
    siblings.forEach((x, i) => {
      if (x.pieces || !x.kids) return;
      if (x.role !== 'Table') { visit(x.kids); return; }
      const list = siblings.slice(i + 1).find((y) => !/^(P|Caption)$/.test(y.role));
      if (list?.role !== 'L') return;
      const items = new Map();
      for (const item of list.kids) {
        const label = item.role === 'LI' && item.kids.find((k) => k.role === 'Lbl');
        const mark = label ? textOf(label).trim().replace(/\*/g, '∗') : '';
        if (LISTED_MARK.test(mark)) items.set(mark, item);
      }
      if (items.size) for (const y of [x, ...siblings.filter((k) => k.role === 'Caption')]) linkMarksIn(y, items);
    });
  };
  visit(doc);
}
function linkMarksIn(x, items) {
  if (/^(Reference|Link|Lbl|Code|Figure|Formula|L)$/.test(x.role)) return;
  const itemOf = (text) => items.get(text.trim().replace(/\*/g, '∗'));
  const isPlace = /^(T[HD]|P|Caption)$/.test(x.role);
  let before = '';
  /** The last letter of the line itself. */
  let base = null;
  const goOn = (words) => { before = (before + words).slice(-24); };
  /** What stands before may have a power: km, m, R and 10. */
  const mayBePower = (mark) => /\d/.test(mark) && !CITED.test(before) && (/(?:^|[^\p{L}])\p{L}{0,2}$/u.test(before) && !/[\d)%]$/.test(before) || /(?:^|[^\d.,])10$/.test(before));
  /** The marks of "a, b" and the commas between them. */
  const partsOf = (run) => run.reduce((all, q) => { if (q.text === ',') all.push([q], []); else all.at(-1).push(q); return all; }, [[]]).filter((part) => part.length)
    // \tnote{f}\tnote{g} has nothing between its marks
    .flatMap((part) => (part.length > 1 && !itemOf(wordsOf(part)) && part.every((q) => /^\p{L}$/u.test(q.text) && itemOf(q.text)) ? part.map((q) => [q]) : [part]));
  const isComma = (part) => part[0].text === ',';
  const areMarks = (parts) => parts.every((part) => isComma(part) || itemOf(wordsOf(part)));
  const asMarks = (parts) => {
    const first = parts[0].find(isText);
    if (first) first.space = true;
    parts.forEach((part, i) => { if (i && !isComma(part) && !isComma(parts[i - 1])) part[0].space = true; });
    return parts.map((part) => (isComma(part) ? leaf(part) : element('Reference', [leaf(part)], { note: itemOf(wordsOf(part)) })));
  };
  const kids = [];
  for (const k of x.kids) {
    if (!k.pieces) {
      const own = isPlace && k.role === 'Formula' && /^superscript /.test(k.alt || '') && before.trim() ? partsOf(piecesOf(k)) : [];
      if (own.length && areMarks(own) && !mayBePower(wordsOf(own[0]))) kids.push(...asMarks(own));
      else { linkMarksIn(k, items); kids.push(k); }
      goOn(textOf(k));
      base = textPieces(k).findLast((q) => q.text.trim()) || base;
      continue;
    }
    if (!isPlace) { kids.push(k); continue; }
    let from = 0;
    for (let i = 0; i < k.pieces.length; i++) {
      const p = k.pieces[i];
      const isRaised = (q) => !!q && isText(q) && q.stream === base.stream && ((q.size < 0.85 * base.size && q.y > base.y + 0.15 * base.size && q.y < base.y + base.size) || isRaisedSign(q, base));
      if (base && isRaised(p)) {
        let to = i;
        while (isRaised(k.pieces[to])) to++;
        const run = k.pieces.slice(i, to);
        const parts = partsOf(run);
        if (areMarks(parts) && !mayBePower(run[0].text)) {
          if (i > from) kids.push(leaf(k.pieces.slice(from, i)));
          kids.push(...asMarks(parts));
          from = to;
        }
        goOn(wordsOf(run));
        i = to - 1;
        continue;
      }
      if (!isText(p)) continue;
      goOn((p.space || p.newline ? ' ' : '') + p.text);
      if (p.text.trim()) base = p;
    }
    if (from < k.pieces.length) kids.push(from ? leaf(k.pieces.slice(from)) : k);
  }
  replace(x.kids, 0, x.kids.length, kids);
}

/** Links what is raised at the end of a table's cell with the note it calls for, as "Err" with note 4 in several rows; behind a number it is a power. */
function linkCells(doc, labels, isCalledAgain) {
  // two tables may each have a note 1 of their own: it stands in the table or is the next one behind it
  const order = new Map();
  each(doc, (x) => { if (labels.has(x) || x.role === 'Table') order.set(x, order.size); });
  const byMark = new Map();
  for (const [note, marks] of [...labels].sort(([a], [b]) => order.get(a) - order.get(b))) { const mark = wordsOf(marks).trim(); byMark.set(mark, [...(byMark.get(mark) || []), note]); }
  // the notes of another table are not for this one
  const floats = new Map();
  const inTables = new Set();
  each(doc, (x) => { if (x.role === 'Sect' && x.float) each(x.kids, (y) => floats.set(y, x)); if (/^(?:Table|Caption)$/.test(x.role) || (x.role === 'Sect' && x.float)) each(x.kids, (y) => inTables.add(y)); });
  // nor is one that a sentence calls for: a raised 1 in a head leaves footnote 1 where it is
  const called = new Set();
  if (!isCalledAgain) each(doc, (x) => { if (x.role === 'Reference' && x.note && !inTables.has(x)) called.add(x.note); });
  let table = null;
  // nor are those of the title page: the star of Corresponding author
  const section = doc.findIndex((x, i) => i > 0 && x.role === 'H');
  const float = doc.findIndex((x) => (x.role === 'Sect' && x.float) || x.role === 'Table');
  const ofTitle = new Set();
  each(doc.slice(0, Math.max(0, section < 0 ? float : section)), (x) => ofTitle.add(x));
  const noteFor = (mark) => { const all = (byMark.get(mark) || []).filter((note) => !ofTitle.has(note) && !called.has(note) && (!floats.has(note) || floats.get(note) === floats.get(table))); return all.find((note) => order.get(note) > order.get(table)) || all.at(-1); };
  const visit = (x, isCell) => {
    for (const k of [...x.kids]) if (k.kids && !/^(Reference|Link|Lbl|Formula|Code|Caption|Note)$/.test(k.role)) visit(k, isCell || /^T[HD]$/.test(k.role));
    const inCell = isCell || /^T[HD]$/.test(x.role);
    /** Behind a number a dagger calls for a note as well; a star may say how sure it is. */
    const isCalled = (mark, before) => /^\p{L}$/u.test(before) || (/^[†‡§¶]{1,3}$/.test(mark) && /^[\d%)]$/.test(before));
    // Share$^\dagger$
    const own = inCell && x.kids.at(-1);
    if (own && isMarkFormula(own)) {
      const mark = wordsOf(textPieces(own)).trim();
      const before = textOf({ kids: x.kids.slice(0, -1) }).trim();
      const note = noteFor(mark);
      // m$^2$ has a power
      const isCall = note && isCalled(mark, before.at(-1) || '') && (!/\d/.test(mark) || (/^superscript /.test(own.alt || '') && /\p{L}{3}$/u.test(before)));
      if (isCall) x.kids.splice(-1, 1, element('Reference', [leaf(piecesOf(own))], { note }));
      return;
    }
    const leafs = inCell ? x.kids.filter((k) => k.pieces) : [];
    const last = leafs.at(-1);
    if (!last || x.kids.at(-1) !== last) return;
    const shown = (k) => piecesOf(k).filter((p) => isText(p) && p.text.trim());
    const text = x.kids.flatMap(shown);
    const least = text.length - shown(last).length;
    let n = text.length;
    const word = () => text.slice(0, n).findLast((p) => p.size > 1.15 * text.at(-1).size);
    while (n > Math.max(1, least) && word() && text[n - 1].size < 0.85 * word().size && text[n - 1].y > word().y + 0.15 * word().size) n--;
    const marks = text.slice(n);
    const note = noteFor(marks.map((p) => p.text).join(''));
    if (!marks.length || !n || !note || !isCalled(marks.map((p) => p.text).join(''), (n === least && word() && !/\d/.test(marks[0].text) ? word() : text[n - 1]).text.at(-1)) || !marks.every((p) => last.pieces.includes(p))) return;
    const from = last.pieces.indexOf(marks[0]);
    const before = last.pieces.slice(0, from);
    x.kids.splice(-1, 1, ...(before.length ? [leaf(before)] : []), element('Reference', [leaf(last.pieces.slice(from))], { note }));
  };
  each(doc, (x) => { if (x.role === 'Table') { table = x; visit(x, false); } });
}

/**
 * The notes \\theendnotes sets as paragraphs, each with a raised number before it, and
 * the numbers raised in the text that call for them, in their order: 1984 with note 3
 * is no 19843.
 */
function linkEndnotes(doc) {
  const isRaised = (p, by) => !!p && !!by && p.stream === by.stream && p.size < 0.85 * by.size && p.y > by.y + 0.15 * by.size;
  /** The raised number that begins at `i` of some characters, '' if none does. */
  const numberAt = (text, i, by) => { let n = ''; while (text[i + n.length] && /^\d$/.test(text[i + n.length].text) && isRaised(text[i + n.length], by)) n += text[i + n.length].text; return n; };
  const numberOf = (x) => { const text = x.role === 'P' ? textPieces(x).filter((p) => p.text.trim()) : []; const by = text.slice(0, 5).find((p) => !/^\d$/.test(p.text)); return numberAt(text, 0, by); };
  // the last paragraphs that count up from 1
  let at = -1;
  doc.forEach((x, i) => { if (numberOf(x) === '1') at = i; });
  if (at < 1) return;
  const notes = [];
  for (let i = at; i < doc.length && doc[i].role === 'P'; i++) {
    if (numberOf(doc[i]) === String(notes.length + 1)) notes.push([doc[i]]);
    else if (notes.length && !numberOf(doc[i])) notes.at(-1).push(doc[i]);
    else break;
  }
  const made = notes.map(() => element('Note', []));
  let next = 1;
  const seen = [];
  // the 1 at an author is that of an address
  const section = doc.findIndex((x, i) => i > 0 && x.role === 'H');
  each(doc.slice(section > 0 && section < at - 1 ? section : 0, at), (x) => {
    if (/^(Formula|Code|Figure|Reference|Note|Lbl|TOC)$/.test(x.role)) return;
    let before = null;
    const kids = [];
    for (const k of x.kids || []) {
      if (!k.pieces) {
        const own = textPieces(k).filter((p) => p.text.trim());
        if (k.role === 'Formula' && made[next - 1] && before && wordsOf(own).trim() === String(next) && isRaised(own[0], before)) { const mark = leaf(piecesOf(k)); own[0].space = true; kids.push(element('Reference', [mark], { note: made[next - 1] })); seen.push(next++); continue; }
        kids.push(k);
        before = own.at(-1) || before;
        continue;
      }
      let from = 0;
      const text = k.pieces.filter((p) => isText(p) && p.text.trim());
      for (let i = 0; i < text.length; i++) {
        const number = before && made[next - 1] ? numberAt(text, i, before) : '';
        if (number !== String(next) || !number) { before = text[i]; continue; }
        const [first, last] = [k.pieces.indexOf(text[i]), k.pieces.indexOf(text[i + number.length - 1]) + 1];
        if (first > from) kids.push(leaf(k.pieces.slice(from, first)));
        text[i].space ||= /[\p{L}\p{N}]/u.test(before.text);
        kids.push(element('Reference', [leaf(k.pieces.slice(first, last))], { note: made[next - 1] }));
        from = last;
        i += number.length - 1;
        seen.push(next++);
      }
      if (from < k.pieces.length) kids.push(from ? leaf(k.pieces.slice(from)) : k);
    }
    if (x.kids) replace(x.kids, 0, x.kids.length, kids);
  });
  if (!seen.length) return;
  notes.forEach((own, n) => {
    const [first] = own;
    const count = numberOf(first).length;
    const label = [];
    while (label.length < count) {
      const k = first.kids.find((y) => piecesOf(y).some((p) => isText(p) && p.text.trim()));
      const pieces = piecesOf(k);
      const own = pieces.filter((p) => isText(p) && p.text.trim()).slice(0, count - label.length);
      label.push(...own);
      const cut = pieces.indexOf(own.at(-1)) + 1;
      const rest = pieces.slice(cut);
      first.kids.splice(first.kids.indexOf(k), 1, ...(rest.some((p) => isText(p) && p.text.trim()) ? [leaf(rest)] : []));
    }
    made[n].kids.push(element('Lbl', [leaf(label)]), ...own);
  });
  replace(doc, at, notes.flat().length, made);
}

/** The signs that call for the notes of a title and its authors. */
const NOTE_SIGN = /^[∗*⋆★†‡§¶‖]{1,2}$/;

/**
 * Links the marks of a note that is called for a second time, by \\footref or
 * \\footnotemark[1] (`isCalledAgain`): QSVT¹ is no QSVT1. A sign does so
 * before the first section only, as at the names of two authors who did the
 * same work, also where it is only typed again, Ann Lee$^\\ast$.
 */
function linkMarksAgain(doc, isCalledAgain) {
  const noteOf = new Map();
  const section = doc.findIndex((x, i) => i > 0 && x.role === 'H');
  const front = new Set();
  each(doc.slice(0, section < 0 ? 0 : section), (x) => front.add(x));
  each(doc, (x) => { const label = x.role === 'Note' && x.kids[0]?.role === 'Lbl' ? textOf(x.kids[0]).trim() : ''; if ((isCalledAgain && /^\d{1,3}$/.test(label)) || NOTE_SIGN.test(label)) noteOf.set(label, noteOf.has(label) ? null : x); });
  if (!noteOf.size) return;
  // the 1 at an author is an address, where the note 1 stands in the text
  const noteFor = (text, isFront) => { const note = noteOf.get(text); return note && isFront && /\d/.test(text) && !front.has(note) ? null : note; };
  each(doc, (x) => {
    const isFront = front.has(x);
    if (!/^(P|LBody|Caption)$/.test(x.role)) return;
    x.kids = x.kids.flatMap((leafOf, n, kids) => {
      if (!leafOf.pieces) return [leafOf];
      const out = [];
      let rest = leafOf.pieces;
      const text = rest.filter(isText);
      // the second of two marks stands beside the first, at its height
      const beside = isFront && kids[n - 1]?.role === 'Reference' ? textPieces(kids[n - 1]).at(-1) : null;
      const second = beside && NOTE_SIGN.test(text[0]?.text) && beside.stream === text[0].stream && Math.abs(beside.y - text[0].y) < 0.1 * beside.size ? noteOf.get(text[0].text) : null;
      if (second) {
        const end = rest.indexOf(text[0]) + 1;
        out.push(element('Reference', [leaf(rest.slice(0, end))], { note: second }));
        rest = rest.slice(end);
      }
      // the mark may begin a leaf of its own
      const ahead = isFront && kids[n - 1]?.pieces ? kids[n - 1].pieces.filter(isText).slice(-12) : [];
      text.unshift(...ahead);
      for (let i = Math.max(1, ahead.length); i < text.length; i++) {
        const a = text[i - 1];
        const isMark = (q) => !!q && (/^\d$/.test(q.text) || (isFront && NOTE_SIGN.test(q.text))) && q.stream === a.stream && q.size < 0.85 * a.size && q.y > a.y + 0.2 * a.size && q.y < a.y + a.size;
        let to = i;
        while (isMark(text[to])) to++;
        const called = text.slice(i, to);
        const joined = noteFor(called.map((p) => p.text).join(''), isFront);
        // of two signs each calls for its own note
        const notes = joined ? [joined] : called.every((p) => NOTE_SIGN.test(p.text)) ? called.map((p) => noteOf.get(p.text)) : [];
        const isCall = notes.length && notes.every(Boolean) && to - i < 3 && /^[\p{L})\].,;:?!”’]$/u.test(a.text) && !(text[to] && text[to].y > a.y + 0.2 * a.size && !text[to].space);
        // km², and a source by its number where notes and sources are numbered alike
        const word = /\p{L}+$/u.exec(text.slice(Math.max(0, i - 12), i).map((q) => (q.space ? ' ' : '') + q.text).join(''))?.[0] || '';
        if (isCall && !(/\p{L}/u.test(a.text) && word.length < 3)) {
          text[i].space = true;
          notes.forEach((note, k) => {
            const [from, end] = [rest.indexOf(called[k]), rest.indexOf(k < notes.length - 1 ? called[k] : called.at(-1)) + 1];
            if (from) out.push(leaf(rest.slice(0, from)));
            out.push(element('Reference', [leaf(rest.slice(from, end))], { note }));
            rest = rest.slice(end);
          });
        }
        i = Math.max(i, to - 1);
      }
      if (rest.length) out.push(leaf(rest));
      return out;
    });
  });
}

/**
 * Parts whole addresses that the author sets one below the other in one
 * \\affiliation, with \\\\ between them: "Beijing 100084, China Laboratory for
 * Sources" would be another place. Lines of one address have no commas or few.
 */
function partAffiliations(doc, source) {
  const several = source.own().flatMap((file) => {
    const text = source.bare(file);
    return [...text.matchAll(/\\(?:affiliation|affil|address|institute)\s*(?:\[[^\]]*\]\s*)?(?=\{)/g)].map((m) => (argumentsFrom(text, m.index + m[0].length, 1).braces[0] || '').split(/\\\\(?:\s*\[[^\]]*\])?/).filter((line) => line.trim()))
      .filter((lines) => lines.length > 1 && lines.every((line) => (line.match(/,/g) || []).length > 1 && !/\band\s*$/.test(line)));
  }).map((lines) => lines.map((line) => source.lettersOf(line))).filter((lines) => lines.every((l) => l.length > 10));
  if (!several.length) return;
  const section = doc.findIndex((x, i) => i > 0 && x.role === 'H');
  for (let n = 0; n < (section < 0 ? doc.length : section); n++) {
    const x = doc[n];
    if (x.role !== 'P') continue;
    const all = letters(textOf(x));
    const lines = several.find((l) => all.endsWith(l.join('')));
    if (!lines) continue;
    // how many letters stand before the last line
    const ahead = all.length - lines.at(-1).length;
    let seen = 0;
    for (let k = 0; k < x.kids.length; k++) {
      const kid = x.kids[k];
      if (!kid.pieces) { seen += letters(textOf(kid)).length; continue; }
      const at = kid.pieces.findIndex((p) => { if (seen >= ahead && isText(p) && letters(p.text)) return true; seen += isText(p) ? letters(p.text).length : 0; return false; });
      if (at < 0 || !kid.pieces[at].newline) { if (at >= 0) break; continue; }
      const rest = [leaf(kid.pieces.slice(at)), ...x.kids.slice(k + 1)];
      x.kids.splice(k, Infinity, ...(at ? [leaf(kid.pieces.slice(0, at))] : []));
      doc.splice(n + 1, 0, block('P', rest));
      several.push(lines.slice(0, -1));
      if (lines.length > 2) n--;
      break;
    }
  }
}

/** The raised letters, numbers and signs that lead to an affiliation or a note of a table. */
const RAISED_MARK = /^[\da-z∗*⋆★†‡§¶‖,]$/;

/** Behind how many words the numbers of sources are raised in a paper that numbers them so: one alone may be a power. */
const MIN_RAISED = 3;
/** A word or a short name, as Li or 荆亮, but no unit, whose number is a power. */
const WORD_BEFORE = /(?:\p{L}{3}|(?:^|[^\p{L}])\p{Lu}\p{Ll}|\p{Script=Han})[.,;:)]?$/u;
const UNIT_BEFORE = /(?:min|sec|deg|pix|mas|bar|[kM]pc)$/;

/** Parts the raised numbers of sources in the text from what stands before them: GEANT4 with source 12 is no version 4.12. */
function partSources(doc) {
  const found = [];
  let words = 0;
  each(doc, (x) => {
    if (x.role !== 'P') return;
    const text = x.kids.filter((k) => k.pieces).flatMap((k) => k.pieces.filter(isText));
    for (let i = 1; i < text.length; i++) {
      const [a, p] = [text[i - 1], text[i]];
      const isRaised = (q) => !!q && q.stream === a.stream && q.size < 0.85 * a.size && q.y > a.y + 0.15 * a.size && q.y < a.y + a.size;
      if (p.newline || !/^\d$/.test(p.text) || !isRaised(p)) continue;
      const before = text.slice(Math.max(0, i - 5), i).map((q) => (q.space ? ' ' : '') + q.text).join('');
      while (isRaised(text[i + 1]) && /^[\d,–-]$/.test(text[i + 1].text)) i++;
      if (isRaised(text[i + 1]) || /^[/⁄]$/.test(text[i + 1]?.text)) continue;
      if (UNIT_BEFORE.test(before)) continue;
      if (WORD_BEFORE.test(before)) words++; else if (p.space || !/\d[.,;:)]?$/.test(before)) continue;
      found.push(p);
    }
  });
  if (words >= MIN_RAISED) for (const p of found) p.space = true;
}

/** ABC with a raised T is no word ABCT: the letter names one of several, and is told where it stands. A trade mark and an ending have two letters. */
function tellRaisedLetters(doc) {
  const isRaised = (q, a) => !!q && q.stream === a.stream && q.size < 0.85 * a.size && q.y > a.y + 0.2 * a.size && q.y < a.y + a.size;
  each(doc, (x) => {
    if (!/^(P|Caption|T[HD]|H\d?)$/.test(x.role)) return;
    x.kids = x.kids.flatMap((k) => {
      if (!k.pieces) return [k];
      const out = [];
      let rest = k.pieces;
      const text = rest.filter(isText);
      for (let i = 2; i < text.length; i++) {
        const [first, a, p, next] = [text[i - 2], text[i - 1], text[i], text[i + 1]];
        if (!/^\p{Lu}$/u.test(p.text) || p.space || p.newline || a.space || !isRaised(p, a) || isRaised(next, a) || ![first, a].every((q) => /^\p{Lu}$/u.test(q.text) && q.y === a.y)) continue;
        const at = rest.indexOf(p);
        out.push(leaf(rest.slice(0, at)), element('Span', [leaf([p])], { alt: `superscript capital ${p.text}`, language: 'en-US' }));
        rest = rest.slice(at + 1);
      }
      // others go by the leaf itself
      if (!out.length) return [k];
      return rest.length ? [...out, leaf(rest)] : out;
    });
  });
}

/**
 * Parts a letter run set below a base letter from it: the name Mill with
 * "Lower" below is no MillLower, and a table head "e" with "low" below it is
 * no elow. The boundary goes at the run's start, so it holds even when the
 * base is the cell's first letter (text subscripts, \textsubscript{low}).
 * A run of fewer than two lowered letters stays glued (an index e_t, a digit
 * CO2); two or more could read as a false word, so they get the space.
 */
function partLowered(doc) {
  each(doc, (x) => {
    if (/^(Formula|Code|Figure)$/.test(x.role)) return;
    const text = (x.kids || []).filter((k) => k.pieces).flatMap((k) => k.pieces.filter(isText));
    const below = (q, b) => q && b && q.stream === b.stream && !q.newline && q.y > b.y - b.size
      // small capitals are hardly larger than what stands below them
      && ((q.size < 0.85 * b.size && q.y < b.y - 0.05 * b.size) || (q.size < 0.95 * b.size && q.y < b.y - 0.15 * b.size));
    for (let i = 1; i + 1 < text.length; i++) {
      const [base, p, next] = text.slice(i - 1, i + 2);
      if (p.space || next.space) continue;
      if (!/\p{L}$/u.test(base.text) || !/^\p{L}/u.test(p.text) || !/^\p{L}/u.test(next.text)) continue;
      if (below(base, text[i - 2])) continue; // base is itself in the run: the space already stands at the run's start
      if (below(p, base) && below(next, base)) p.space = true;
    }
  });
}

/** A number set lower and smaller behind a word or another number, next_2 with a 2 below for what it takes: heard on, it is next_22. H₂O and CO₂ are read as they are written. */
function tellLowered(doc) {
  const isLow = (p, base) => isDigitAlone(p.text) && isText(p) && isText(base) && !p.space && !p.newline && p.stream === base.stream && p.size < 0.85 * base.size && p.y < base.y - 0.05 * base.size && p.y > base.y - 0.6 * base.size;
  const visit = (x) => {
    if (!x.kids || /^(?:Formula|Code|Figure|Reference|Lbl|Link)$/.test(x.role)) return;
    x.kids.forEach(visit);
    x.kids = x.kids.flatMap((k) => {
      if (!k.pieces) return [k];
      const out = [];
      let from = 0;
      for (let i = 1; i < k.pieces.length; i++) {
        const base = k.pieces[i - 1];
        if (!isLow(k.pieces[i], base)) continue;
        let to = i;
        while (to < k.pieces.length && isLow(k.pieces[to], base)) to++;
        const word = /\S*$/.exec(wordsOf(k.pieces.slice(Math.max(0, i - 24), i)))[0];
        if (/\p{Ll}{3}$|(?:^|[^\p{L}])\p{Ll}{2}$|[\p{L}_]\d+$/u.test(word)) {
          const number = { type: 'mn', text: k.pieces.slice(i, to).map((p) => p.text).join('') };
          const tree = { type: 'msub', base: { type: 'mrow', kids: [] }, script: number };
          out.push(leaf(k.pieces.slice(from, i)), element('Formula', [leaf(k.pieces.slice(i, to))], { alt: speech(tree), tree, mathml: mathml(tree, false), tex: '', display: false }));
          from = to;
        }
        i = to - 1;
      }
      return from ? [...out, ...(from < k.pieces.length ? [leaf(k.pieces.slice(from))] : [])] : [k];
    });
  };
  doc.forEach(visit);
}

/**
 * Makes a formula of a power that is raised as text, 10\textsuperscript{-5}:
 * without it the listener has "10-5". Raised digits without a sign may be the
 * mark of a note, and are a power only behind × 10, behind a 10 in a table
 * that has no such note, behind a length with its number, 5 m², in R², with
 * nothing but its number in brackets, (3⁶), and beside a × or a +, 16³ × 8.
 */
function raisePowers(doc) {
  const isRaised = (p, a, mayBeApart = false) => p && isText(p) && (!p.space || mayBeApart) && !p.newline && p.stream === a.stream && p.size < 0.85 * a.size && p.y > a.y + 0.15 * a.size && p.y < a.y + a.size;
  /** The raised numbers that mark a note: behind something else in the table, or before the words below it. */
  const marksOf = (table, siblings) => {
    const marks = new Set();
    each([table], (x) => {
      const text = piecesOf({ kids: (x.kids || []).filter((k) => k.pieces) }).filter(isText);
      text.forEach((p, i) => { if (i && /^\d$/.test(p.text) && isRaised(p, text[i - 1]) && !/(^|\D)10$/.test(text.slice(Math.max(0, i - 3), i).map((q) => q.text).join(''))) marks.add(p.text); });
    });
    const at = siblings.indexOf(table);
    for (const x of siblings.slice(at + 1, at + 4)) { const [p, next] = textPieces(x); if (p && next && /^\d$/.test(p.text) && p.size < 0.85 * next.size) marks.add(p.text); }
    return marks;
  };
  const visit = (x, marks = null, siblings = []) => {
    if (x.role === 'Table') marks = marksOf(x, siblings);
    let before = '';
    const kids = [];
    for (const k of x.kids) {
      if (!k.pieces) {
        if (!/^(Reference|Link|Lbl|Formula|Code|Note|Figure)$/.test(k.role)) visit(k, marks, x.kids);
        before += ` ${textOf(k)}`;
        kids.push(k);
        continue;
      }
      let from = 0;
      for (let i = 1; i < k.pieces.length; i++) {
        const a = k.pieces[i - 1];
        // 10 with a blank and a raised -3 is no other number
        const isTenApart = !!k.pieces[i].space && /^[-−–]$/.test(k.pieces[i].text) && a.text === '0' && k.pieces[i - 2]?.text === '1' && !/[\d.,]/.test((!k.pieces[i - 2].space && k.pieces[i - 3]?.text) || '');
        if (!isText(a) || !isRaised(k.pieces[i], a, isTenApart)) continue;
        let to = i + 1;
        while (isRaised(k.pieces[to], a)) to++;
        const above = k.pieces.slice(i, to).map((p) => p.text).join('');
        const base = `${before} ${wordsOf(k.pieces.slice(Math.max(0, i - 12), i))}`;
        const isTen = /(^|[^\d.,])10$/.test(base) && k.pieces[i - 2]?.text === '1' && a.text === '0';
        // 836.69 with a raised +154.08 in a table is no sum
        const isGain = !!marks && /^[+−–-]\d[\d.,]*[kMB%]?$/.test(above) && /\d[kMB%]?$/.test(base) && !isTen;
        if (isGain) {
          const sign = { type: 'mo', text: above[0] === '+' ? '+' : '−' };
          const tree = { type: 'msup', base: { type: 'mrow', kids: [] }, script: { type: 'mrow', kids: [sign, { type: 'mn', text: above.slice(1).replace(/[kMB%]$/, '') }, ...(/[kMB%]$/.test(above) ? [{ type: 'mtext', text: above.at(-1) }] : [])] } };
          kids.push(leaf(k.pieces.slice(from, i)), element('Formula', [leaf(k.pieces.slice(i, to))], { alt: speech(tree), mathml: mathml(tree, false), tex: '', display: false }));
          from = to;
          i = to;
          continue;
        }
        const isOfFit = above === '2' && /(?:^|[^\p{L}])R$/u.test(base);
        const isOfLength = /^[23]$/.test(above) && !marks?.has(above) && /\d\s?(?:[munpfkcdμµ]?m|[kMG]?pc|ft)$/.test(base);
        const inBrackets = /^\d{1,2}$/.test(above) && k.pieces[to]?.text === ')' && /\((\d{1,2})$/.exec(base)?.[1];
        // 16³ × 8 and (1 + 7³): a number that is reckoned with has no note there
        const [, sign, factor] = (/^[23]$/.test(above) && !isTen && /([×⋅·+]?)\s*(\d{1,4})$/.exec(base)) || [];
        const isFactor = !!factor && k.pieces.slice(i - factor.length, i).map((p) => p.text).join('') === factor && (!!sign || /^[×⋅·+]/.test((k.pieces[to] || piecesOf(x.kids[x.kids.indexOf(k) + 1] || { kids: [] }).find(isText))?.text || ''));
        const isPower = !!inBrackets || isFactor || (isOfFit || isOfLength || /^[-−–]\d{1,3}$/.test(above) ? isTen || /(^|[^\p{L}])\p{L}{1,3}$/u.test(base) : /^\d{1,3}$/.test(above) && isTen && (/[×⋅·]\s*10$/.test(base) || (!!marks && !marks.has(above))));
        if (isPower) {
          const digits = { type: 'mn', text: above.replace(/^\D/, '') };
          const script = /^\d/.test(above) ? digits : { type: 'mrow', kids: [{ type: 'mo', text: '−' }, digits] };
          const number = isTen ? '10' : inBrackets || (isFactor && factor) || '';
          const start = i - number.length;
          const tree = { type: 'msup', base: number ? { type: 'mn', text: number } : { type: 'mrow', kids: [] }, script };
          if (start > from) kids.push(leaf(k.pieces.slice(from, start)));
          kids.push(element('Formula', [leaf(k.pieces.slice(start, to))], { alt: speech(tree), mathml: mathml(tree, false), tex: '', display: false, ...(!number && { tree }) }));
          from = to;
        }
        i = to;
      }
      before += ` ${wordsOf(k.pieces)}`;
      kids.push(from ? leaf(k.pieces.slice(from)) : k);
    }
    replace(x.kids, 0, x.kids.length, kids.filter((k) => !k.pieces || k.pieces.length));
  };
  // in a heading only 10⁻³: what else is raised there may be the mark of a note
  doc.forEach((x) => { if (x.kids && !/^(Code|Formula|Figure)$/.test(x.role) && (x.role !== 'H' || /10\s?[-−–]\d/.test(textOf(x)))) visit(x, null, doc); });
}

/** Whether raised letters are the end of a word, 19th, 2nd or TM: marks beyond the first few letters stand alone or have commas. */
const isEnding = (marks) => /(?=[a-z]{2})[a-z]*[l-z]/.test(marks.map((p) => p.text).join(''));

/** Puts the marks of an author before the comma they are raised over: "Ann Oar, 1 Ben Reed, 2" gives the 1 to Ben Reed. */
function marksFirst(x) {
  // ¹Mill House, ²School of Fields and {¹oar, ²reed}@mill.example have them before what they mark
  const signs = textPieces(x);
  const isAbove = (q, next) => !!q && !!next && q.size < 0.85 * next.size && q.y > next.y + 0.15 * next.size;
  const own = signs.findIndex((q, i) => /^(\p{L}{2}|\p{Lu}$)/u.test(q.text + (signs[i + 1]?.text || '')) && !isAbove(q, signs[i + 1]));
  if (isAbove(signs[own - 1], signs[own])) return;
  const isMark = (q, comma) => !!q && isText(q) && q.stream === comma.stream && RAISED_MARK.test(q.text) && (q.size < 0.85 * comma.size || isRaisedSign(q, comma)) && q.y > comma.y + 0.15 * comma.size && q.y < comma.y + comma.size;
  const apart = (pieces) => Object.assign(leaf(pieces), { isApart: true });
  for (let n = 0; n < x.kids.length; n++) {
    const k = x.kids[n];
    if (!k.pieces) { if (!/^(Note|Formula|Reference)$/.test(k.role)) marksFirst(k); continue; }
    const { pieces } = k;
    for (let i = 0; i + 1 < pieces.length; i++) {
      const comma = pieces[i];
      if (!isText(comma) || comma.text !== ',') continue;
      let to = i + 1;
      while (isMark(pieces[to], comma)) to++;
      if (to === i + 1) continue;
      // a star behind the numbers leads to a note
      let after = n + 1;
      if (to === pieces.length) while (/^(Reference|Formula)$/.test(x.kids[after]?.role) && textPieces(x.kids[after]).every((q) => isMark(q, comma))) after++;
      const isLast = after === n + 1;
      while (isLast && to > i + 1 && pieces[to - 1].text === ',') to--;
      const next = isLast && to < pieces.length ? pieces[to] : x.kids[after]?.pieces?.find(isText);
      if (to === i + 1 || (next && !(next.space || next.newline || /^\p{Lu}$/u.test(next.text)))) continue;
      const rest = pieces.splice(to);
      const marks = pieces.splice(i + 1);
      pieces.pop();
      marks[0].space = true;
      comma.space = false;
      comma.isMoved = true;
      if (next) next.space = true;
      x.kids.splice(n + 1, after - n - 1, apart(marks), ...x.kids.slice(n + 1, after), apart([comma]), ...(rest.length ? [apart(rest)] : []));
      n += after - n;
      break;
    }
  }
}

/** Parts the raised mark behind an author's name or in a cell from the word before it: Oar 1, not Oar1. */
function partMarks(doc) {
  const part = (text, isCell) => {
    // 1 River School
    const own = text.findIndex((q) => !RAISED_MARK.test(q.text) || q.size > 0.85 * text.at(-1).size);
    if (own > 0 && own < 4 && /^[\da-z†‡]/.test(text[0].text) && !(own > 1 && isEnding(text.slice(0, own))) && /^[\p{L}{]/u.test(text[own].text) && text[0].y > text[own].y + 0.15 * text[own].size) text[own].space = true;
    // C with the note b, whose letter may be as large
    const mark = text.at(-1);
    if (isCell && text.length > 1 && text.length < 4 && /^[a-z]$/.test(mark.text) && mark.y > text[0].y + 0.15 * text[0].size && /^\p{Lu}\p{Ll}?$/u.test(text.slice(0, -1).map((q) => q.text).join('')) && !mark.newline) mark.space = true;
    for (let i = 1; i < text.length; i++) {
      const [a, p] = [text[i - 1], text[i]];
      const isRaised = (q) => !!q && ((q.size < 0.85 * a.size && q.y > a.y + 0.15 * a.size) || isRaisedSign(q, a));
      if (p.space || p.newline || p.text === ',' || !RAISED_MARK.test(p.text) || !isRaised(p)) continue;
      // km2 in a table is a unit
      const word = (isCell ? /(\p{L}{3,}[,;]?|[\d)%][.)]?)$/u : /(\p{L}{2,}[,;]?|\p{L} \p{Lu}[,;]?|[\d)%][.)]?)$/u).exec(text.slice(Math.max(0, i - 8), i).map((q) => (q.space ? ' ' : '') + q.text).join(''))?.[1];
      const from = i;
      while (isRaised(text[i]) && RAISED_MARK.test(text[i].text)) i++;
      if (isEnding(text.slice(from, i))) continue;
      // no ordinal: 1st, 2nd; a digit above another in a cell is a mark or a power, and never its next digit
      if (word && !(isRaised(text[i]) && /^\p{L}/u.test(text[i].text)) && (/\p{L}/u.test(word) || isCell)) p.space = true;
    }
    // 3 UM4X behind 1 and 2, each before a name in this line
    const followsOn = (p, i, q) => /^[2-9]$/.test(p.text) && /^\p{Lu}/u.test(q.text) && Array.from({ length: p.text - 1 }, (_, n) => String(n + 1)).every((d) => text.slice(0, i).some((k, n) => k.text === d && k.size < 0.85 * q.size && k.y > p.y - 0.2 * p.size && (n === 0 || k.space) && /^\p{Lu}/u.test(text[n + 1]?.text || '')));
    // … 2 Hill Mill in the same line, or Ann Oar a, b Ben Reed a and; 13C and 18FDG are one word
    for (let i = 1; i + 3 < text.length; i++) {
      const p = text[i];
      // {1ann, 2ben}@mill.example
      if (!(p.space || /^[{([]$/.test(text[i - 1].text)) || !/^[\da-z†‡]$/.test(p.text)) continue;
      let next = i + 1;
      while (next < i + 6 && text[next]?.y === p.y && /^[\da-z†‡,]$/.test(text[next].text) && (/^[\d,]$/.test(text[next].text) || text[next - 1].text === ',')) next++;
      const q = text[next];
      if (q && !q.space && p.size < 0.85 * q.size && p.y > q.y + 0.15 * q.size && (followsOn(p, i, q) || /^(\p{Lu}\p{Ll}{2}|and )/u.test(text.slice(next, next + 4).map((k) => (k !== q && k.space ? ' ' : '') + k.text).join('')) || (/^\d$/.test(p.text) && /^[{,(]$/.test(text[i - 1].text) && /^\p{L}{3}/u.test(text.slice(next, next + 3).map((k) => k.text).join(''))))) q.space = true;
    }
  };
  const visit = (x, isCell) => {
    let text = [];
    for (const k of x.kids) {
      if (k.pieces || k.role === 'Reference') { append(text, piecesOf(k).filter(isText)); continue; }
      part(text, isCell);
      text = [];
      if (!/^(Reference|Link|Lbl|Formula|Code|Caption|Note)$/.test(k.role)) visit(k, isCell || /^T[HD]$/.test(k.role));
    }
    part(text, isCell || /^T[HD]$/.test(x.role));
  };
  // the authors stand before the first heading; some classes set the title as one
  const heading = doc.findIndex((x, i) => x.role === 'H' && i > 1);
  for (const x of doc.slice(0, Math.max(heading, 0))) if (x.role === 'P') { visit(x, false); joinLeaves([x]); marksFirst(x); }
  each(doc, (x) => { if (x.role === 'Table') visit(x, false); });
  // BOX with a raised a that leads to no note, but not the 16th century as the French write it, XVI^e
  each(doc, (x) => {
    if (/^(Formula|Figure|Code|Reference)$/.test(x.role)) return;
    const text = (x.kids || []).filter((k) => k.pieces || k.role === 'Reference').flatMap((k) => piecesOf(k)).filter(isText);
    for (let i = 2; i < text.length; i++) {
      const [a, p, next] = [text[i - 1], text[i], text[i + 1]];
      const isRaised = (q) => !!q && q.stream === a.stream && q.size < 0.85 * a.size && q.y > a.y + 0.15 * a.size && q.y < a.y + a.size;
      if (p.space || p.newline || !/^[a-z]$/.test(p.text) || !isRaised(p) || (isRaised(next) && /\p{L}/u.test(next.text)) || a.space || !/^\p{L}$/u.test(a.text)) continue;
      const word = /[\p{L}\p{N}]+$/u.exec(text.slice(Math.max(0, i - 12), i).map((q) => (q.space ? ' ' : '') + q.text).join(''))?.[0] || '';
      if (/^\p{L}{2,}$/u.test(word) && !(/^[IVXLCDM]+$/.test(word) && /^[eo]$/.test(p.text))) p.space = true;
    }
  });
  // SFDIPOT with note a, as a minipage has them, is no SFDIPOTa
  each(doc, (x, siblings) => {
    if (x.role !== 'Reference' || !/^([a-z]|\d{1,3})$/.test(textOf(x).trim())) return;
    const at = siblings.indexOf(x);
    const before = piecesOf(siblings[at - 1] || { kids: [] }).findLast(isText);
    const first = piecesOf(x).find(isText);
    // "in Table 6." with note 10 behind it is no Table 6.10, and 1984 with note 3 no 19843
    if (/^\d/.test(textOf(x).trim())) { if (first && /\d[.,]?$/.test(siblings.slice(Math.max(0, at - 2), at).map(textOf).join(''))) first.space = true; return; }
    if (first && before && /^\p{L}$/u.test(before.text)) first.space = true;
  });
}

// ---- the title

/** Joins the elements between `from` and `to` of `front` into the first of them, as the title. */
function makeTitle(doc, front, from, to) {
  const title = front[from];
  for (const x of front.slice(from + 1, to)) { append(title.kids, x.kids); remove(doc, x); }
  title.role = 'Title';
  // a note to the title comes behind it
  const notes = title.kids.filter((x) => x.role === 'Note');
  title.kids = title.kids.filter((x) => x.role !== 'Note');
  if (notes.length) replace(doc, doc.indexOf(title) + 1, 0, notes);
  return title;
}

/** Parts a paragraph in two: `head` becomes a paragraph of its own before it. */
function partFront(doc, front, i, { head, rest }) {
  const first = block('P', head);
  doc.splice(doc.indexOf(front[i]), 0, first);
  front[i].kids = rest;
  front.splice(i, 0, first);
}

/** The words of a paragraph without its notes and their marks. */
/** An element without its notes and their marks. */
const withoutNotes = (x) => (x.pieces ? x : { ...x, kids: x.kids.filter((k) => k.role !== 'Note' && k.role !== 'Reference').map(withoutNotes) });
const textWithoutNotes = (x) => textOf(withoutNotes(x));

const sizeAt = (p) => p?.size || 0;
/**
 * Lines each put in the middle by \\centerline make no paragraphs for TeX: title,
 * name and places would be read in one breath. They are parted in the head of a
 * paper where the author leaves an empty line or room between two.
 */
function partCentred(doc, source) {
  for (let i = 0; i < doc.length && !(doc[i].role === 'H' && i > 1); i++) {
    const x = doc[i];
    if (x.role !== 'P' || x.pieces) continue;
    const text = textPieces(x);
    const next = text.find((p, n) => {
      const last = text[n - 1];
      if (!n || last.file !== p.file || !(p.line > last.line)) return false;
      const typed = typedFrom(last, p, source);
      return /\\centerline(?![A-Za-z])/.test(typed) && APART.test(typed) && !/,$/.test(last.text);
    });
    if (text[0]?.file !== undefined && /\\centerline(?![A-Za-z])/.test(source.lines(text[0].file)[text[0].line] || '')) x.isCentred = true;
    if (!next) continue;
    const [head, rest] = cutKids(x.kids, next);
    if (!head.length || !rest.length) continue;
    doc.splice(i, 1, { ...x, kids: head }, { ...x, kids: rest });
  }
}

/** The words a paragraph begins with when they are larger than the rest of it: { head, rest } (kids), or null. */
function splitBySize({ kids }) {
  const text = kids.flatMap((x) => (x.pieces ? x.pieces.filter(isText) : []));
  const last = text.findLast((p) => p.size > 0.9 * sizeAt(text[0]));
  if (!last || last === text.at(-1) || sizeAt(text[0]) < 1.1 * sizeAt(text.at(-1))) return null;
  // small capitals made of smaller ones
  const next = text[text.indexOf(last) + 1];
  if (!next.space && !next.newline && /^\p{Lu}/u.test(next.text) && /\p{Lu}$/u.test(last.text)) return null;
  const i = kids.findIndex((x) => x.pieces?.includes(last));
  const k = kids[i].pieces.indexOf(last) + 1;
  const { pieces } = kids[i];
  return { head: [...kids.slice(0, i), leaf(pieces.slice(0, k))], rest: [...(k < pieces.length ? [leaf(pieces.slice(k))] : []), ...kids.slice(i + 1)] };
}

/** The larger words a paragraph ends with when they are those of the title: { head, rest } (kids), or null. */
function splitBefore({ kids }, want) {
  const text = kids.flatMap((x) => (x.pieces ? x.pieces.filter(isText) : []));
  const last = text.findLastIndex((p) => p.size < 0.9 * sizeAt(text.at(-1)));
  if (last < 0 || letters(wordsOf(text.slice(last + 1))) !== want) return null;
  const i = kids.findIndex((x) => x.pieces?.includes(text[last]));
  const k = kids[i].pieces.indexOf(text[last]) + 1;
  const { pieces } = kids[i];
  return { head: [...kids.slice(0, i), leaf(pieces.slice(0, k))], rest: [...(k < pieces.length ? [leaf(pieces.slice(k))] : []), ...kids.slice(i + 1)] };
}

const ABSTRACT = /^(abstract|zusammenfassung|kurzfassung|résumé|resumen|resumo|sommario|riassunto|аннотация|анотація|摘要|概要)[.:]?$/i;

/** The letters of a paragraph without the marks of notes in it. */
const lettersOf = (x) => letters(textWithoutNotes(x));

/** The paragraphs whose words are together those of a title. */
function titleByWords(doc, front, titles, maketitle) {
  const isMade = (x) => { const p = firstText(x); return !!maketitle && !!p && p.file === maketitle.file && p.line >= maketitle.line && p.line < maketitle.line + 4; };
  const sizeOf = (i, j) => textPieces({ kids: front.slice(i, j) }).reduce((most, p) => Math.max(most, p.size), 0);
  const byLength = [...titles].sort((a, b) => letters(plain(b)).length - letters(plain(a)).length);
  for (const tex of byLength) {
    const want = letters(wordsIn(tex));
    if (want.length < 4) continue;
    // a title may stand on sheets in front as well: the largest is it, of several the last, but no abstract comes before it
    let best = null;
    for (let i = 0; i < front.length; i++) {
      const after = front[i].role === 'P' && lettersOf(front[i]) !== want && splitBefore(front[i], want);
      // the author's name stands above in the same paragraph
      if (after) { partFront(doc, front, i, after); continue; }
      let have = '';
      let j = i;
      for (; j < front.length && j < i + 6 && have !== want; j++) {
        const next = lettersOf(front[j]);
        if (next && want.length > 8 && next.length > want.length && (have + next).startsWith(want) && front[j].role === 'P') {
          // title and authors typed as one paragraph
          const parts = splitBySize(front[j]);
          if (parts && have + letters(parts.head.map(textOf).join('')) === want) { partFront(doc, front, j, parts); have = want; j++; }
          break;
        }
        // 360$^\circ$ \\\\ and more: what a formula is typed with is not what it shows, and the lines behind it are of the title all the same
        const at = next.length > 3 && have && !want.startsWith(have + next) && /[$\\]/.test(tex) ? want.indexOf(next, have.length) : -1;
        if (at > 0 && front[j].role === 'P' && Math.abs(sizeOf(j, j + 1) - sizeOf(i, j)) < 0.5) { have = want.slice(0, at + next.length); continue; }
        if (!next || !want.startsWith(have + next)) break;
        have += next;
      }
      if (have.length <= 0.8 * want.length && !(have.length > 20 && have.length > 0.6 * want.length)) continue;
      const size = sizeOf(i, j);
      // the same words set by hand further on are the title of a supplement
      if (best && isMade(front[best.i]) && firstText(front[i])?.place !== firstText(front[best.i]).place) continue;
      if (!best || (have === want && size >= best.size && (size > best.size || !front.slice(best.j, i).some((x) => ABSTRACT.test(textOf(x)))))) best = { i, j, size };
    }
    if (best) return { element: makeTitle(doc, front, best.i, best.j), tex };
  }
  return null;
}

const UNREADABLE = /\$[^$]*\$|\\(?!texttt|textbf|textit|emph|bf|it|Large|LARGE|large|huge|Huge|vspace|thanks|\\|[&%#_])[A-Za-z]+|\\\\/;

/** The same for titles with formulas or commands: the readable parts between them, in order. */
function titleByFragments(doc, front, titles) {
  for (const tex of titles) {
    const fragments = utf8(unescape(tex)).split(UNREADABLE).map((s) => letters(plain(s))).filter((s) => s.length > 1);
    const length = fragments.join('').length;
    if (length < 8) continue;
    const isAll = (words) => { let from = 0; return fragments.every((f) => { const k = words.indexOf(f, from); from = k + f.length; return k >= 0; }); };
    for (let i = 0; i < front.length; i++) {
      let have = '';
      for (let j = i; j < Math.min(front.length, i + 5); j++) {
        have += letters(textOf(front[j]));
        if (length < 0.5 * have.length) break;
        if (!isAll(have)) continue;
        const first = letters(textOf(front[i]));
        if (first && !fragments.some((f) => first.includes(f))) break;
        // the "in" between two formulas stands in "Institute" above the title too
        let start = i;
        while (start < j && isAll(letters(front.slice(start + 1, j + 1).map(textOf).join('')))) start++;
        return { element: makeTitle(doc, front, start, j + 1), tex };
      }
    }
  }
  return null;
}

/** The size most of the text has. */
function usualSize(doc) {
  const sizes = doc.flatMap((x) => textPieces(x).map((p) => p.size)).sort((a, b) => a - b);
  return sizes[sizes.length >> 1] || 0;
}

/** The largest text of the first page, when it is clearly larger than the rest. No table or list, which may be drawn larger to fill the line. */
function titleBySize(doc, front, firstStream, isBold, isSheet, isCentred) {
  const isFirst = (x) => firstText(x)?.stream === firstStream && !x.heading && !/^(?:Table|L)$/.test(x.role) && !CONTENTS.test(textOf(x).trim()) && !/^(?:appendix|anhang|annexe)\s+[A-Z\d]\b/i.test(textOf(x).trim());
  const top = Math.max(0, maxOf(front.filter(isFirst).map((x) => sizeAt(firstText(x)))));
  const mixed = top <= 1.15 * usualSize(doc) ? -1 : front.findIndex((x) => isFirst(x) && x.role === 'P' && sizeAt(firstText(x)) > 0.98 * top);
  const parts = mixed >= 0 && splitBySize(front[mixed]);
  if (parts && letters(parts.head.map(textOf).join('')).length > 5) partFront(doc, front, mixed, parts);
  const onFirst = front.filter(isFirst);
  // the words of a note at the title are smaller, and more than its own
  const size = (whole) => {
    const x = withoutNotes(whole);
    const all = textPieces(x).map((p) => p.size).sort((a, b) => a - b);
    // small capitals made of smaller ones are as large as the first letter
    return (isSheet && !/\p{Ll}/u.test(textOf(x)) ? all.at(-1) : all[all.length >> 1]) || 0;
  };
  const sizes = onFirst.map(size);
  const largest = Math.max(0, maxOf(sizes));
  const from = sizes.findIndex((s) => s > 0.98 * largest);
  let to = from + 1;
  // a name as large as the title stands apart from it, and in other letters
  const isApart = (a, b) => { const [last, first] = [lastText([withoutNotes(a)]), firstText(b)]; return !!last && !!first && last.stream === first.stream && last.y - first.y > 2 * last.size && !textPieces(withoutNotes(a)).some((p) => p.font === first.font); };
  while (to < onFirst.length && sizes[to] > 0.98 * largest && !isApart(onFirst[to - 1], onFirst[to])) to++;
  // each line of the title may be a paragraph
  const others = sizes.filter((s, i) => (isSheet ? s <= 0.98 * largest : i <= from || i >= to)).sort((a, b) => a - b);
  // of two lines on a cover the other one
  const common = Math.max(others[(others.length - 1) >> 1] || 0, usualSize(doc));
  // a little larger is enough for bold words the first page begins with
  const least = from === 0 && isBold(onFirst[0]) ? 1.03 : 1.15;
  if (from < 0 || largest <= least * common || textOf(onFirst[from]).length <= 5) return titleInMiddle(doc, onFirst, isBold, isCentred);
  // names below a larger heading, a chapter in a collection say, are no title
  if (front.slice(0, front.indexOf(onFirst[from])).some((x) => x.heading && firstText(x)?.stream === firstStream && size(x) > largest)) return null;
  return { element: makeTitle(doc, onFirst, from, to), tex: '' };
}

/** What a handout is, by its name: Exercise sheet 3, Final exam. A dedication or a remark in the middle of the line has none of these. */
const NAMES_A_HANDOUT = /(?<!\p{L})(?:exams?|examination|midterm|finals?|quiz(?:zes)?|tests?|homework|assignment|(?:problem|exercise|question|work|tutorial)[ -]?(?:sets?|sheets?)|exercises|syllabus|lectures?|course|tutorial|lab(?:oratory)?|handout|klausur|übungsblatt|übungen|aufgabenblatt|blatt|vorlesung|skript|prüfung|examen|devoir|feuille|travaux|cours|tarea|hoja|práctica|parcial|esame|esercizi|foglio|prova|lista)(?!\p{L})/iu;
/** When something is, or is due, and who somebody is: this names no document. */
const NO_NAME = /(?<!\p{L})(?:due|deadline|submit|hand in|abgabe|rendre|remettre|entrega|consegna|dedicated)(?!\p{L})|^(?:the )?(?:winter|summer|spring|autumn|fall|michaelmas|hilary|trinity|wintersemester|sommersemester|automne|hiver|printemps|été|otoño|primavera|verano|invierno)(?!\p{L})[^\p{L}]*(?:term|semester|quarter|session)?[^\p{L}]*$|^(?:draft|version|revised|entwurf|dr|prof|professor|mr|mrs|ms|name)(?!\p{L})/iu;

/** The bold words a paper begins with in the middle of the line, no larger than its text, with names and a summary or a section below them; or, without a \\title, those above all else that alone stand in the middle (`isCentred`) and say what this is. */
function titleInMiddle(doc, front, isBold, isCentred) {
  const [first, second] = front;
  if (first?.role !== 'P' || second?.role !== 'P' || !(isCentred?.(first) && !isCentred(second) && NAMES_A_HANDOUT.test(textOf(first)) && !NO_NAME.test(textOf(first))) && (!first.isCentred || !isBold(withoutNotes(first)) || (isBold(second) && !second.isCentred))) return null;
  const words = textWithoutNotes(first).trim();
  return words.length > 12 && words.length < 250 && /^[\p{Lu}\p{N}“"]/u.test(words) && /\p{L}{3,}\s.*\p{L}{3,}/u.test(words) && !/[.:;,]$/.test(words) ? { element: makeTitle(doc, front, 0, 1), tex: '', isLine: true } : null;
}

/**
 * Puts the head of the first page before the text, where the source names no
 * title: an exam has its name there, and when it is due. What its pages repeat
 * is told this once.
 */
function tellHead(doc, builder, placed, front) {
  const known = [...builder.headings.flatMap(({ args }) => (args ? [...args.brackets, ...args.braces].map(wordsIn) : [])), ...front.slice(0, 12).map(textOf)];
  const lines = headOfFirstPage(placed, builder.tree.at, known);
  builder.toldHead = new Set(lines.flatMap((x) => x.pieces));
  const head = lines.map(({ pieces }) => block('P', [leaf(pieces)], { notice: true }));
  replace(doc, 0, 0, head);
  return head;
}

/** The line of such a head that names the document: one in larger letters than the others, else one that says what this is, or the first that is no mere name of a person or a course. */
function titleInHead(doc, head) {
  const isName = (x) => textOf(x).length < 150 && /\p{L}{3}/u.test(textOf(x)) && !NO_NAME.test(textOf(x).trim());
  const sizes = head.map((x) => sizeAt(firstText(x)));
  const isLargest = (x, i) => head.length > 1 && sizes.every((s, k) => k === i || sizes[i] > 1.1 * s);
  const saysMore = (x) => /\p{L}.*\d/u.test(textOf(x)) || (textOf(x).match(/\p{L}{2,}/gu) || []).length > 3;
  const at = [isLargest, (x) => NAMES_A_HANDOUT.test(textOf(x)), saysMore].map((is) => head.findIndex((x, i) => isName(x) && is(x, i))).find((i) => i >= 0);
  return at === undefined ? null : { element: makeTitle(doc, head, at, at + 1), tex: '' };
}

/** The bold line the text begins with, where it says what this is: Exercise sheet 3: Rivers. */
function titleInBold(doc, front, isBold) {
  const first = front.find((x) => !x.notice);
  const words = first?.role === 'P' ? textOf(first).trim() : '';
  return words.length > 5 && words.length < 100 && NAMES_A_HANDOUT.test(words) && !NO_NAME.test(words) && !/[.:;,?]$/.test(words) && isBold(first) ? { element: makeTitle(doc, front, front.indexOf(first), front.indexOf(first) + 1), tex: '', isLine: true } : null;
}

/** ²0000-0002: a raised mark right in front of a number is no digit of it. */
function partMarksFromNumbers(doc) {
  each(doc, (x) => {
    if (x.role === 'Formula' || x.role === 'Code') return;
    let last = null;
    for (const k of x.kids || []) for (const p of k.pieces || (k.role === 'Formula' || k.role === 'Reference' || k.role === 'Link' || k.role === 'Span' ? piecesOf(k) : [])) {
      if (!isText(p) || !p.text) continue;
      if (k.pieces && last && /^\d/.test(p.text) && /^\d$/.test(last.text) && !p.space && !p.newline && last.stream === p.stream && last.size < 0.85 * p.size && last.y > p.y + 0.15 * p.size) p.space = true;
      last = p;
    }
  });
}

/** The title the author gave the PDF, by hyperref say; '' without one. */
function titleOfFile(pdf) {
  const title = pdf.get(pdf.get(pdf.trailer.get('Info'))?.get?.('Title'));
  return title instanceof Str ? textOfString(title).replace(/\s+/g, ' ').trim() : '';
}

/** What kind of work a paper is, which some type as its title. */
const KIND_OF_WORK = /^(a )?((ph\W?d|doctoral|master\W?s?|bachelor\W?s?|m\W?sc|b\W?sc|diploma|habilitation)\W? )?(thesis|dissertation|technical report)$/i;
/** Whether the first page has larger words than those typed as the title. */
function isOutshone(tex, front, firstStream) {
  const words = letters(wordsIn(tex));
  const sizes = (isIt) => maxOf(front.filter((x) => firstText(x)?.stream === firstStream && (lettersOf(x) === words) === isIt && lettersOf(x).length > 5).map((x) => sizeAt(firstText(x))));
  return KIND_OF_WORK.test(wordsIn(tex).trim()) && sizes(false) > 1.15 * sizes(true);
}

/** The first 60 characters; 𝑥 is one of them, though two in a string. */
const shortened = (text) => { const all = [...text]; return all.length > 60 ? `${all.slice(0, 60).join('')} …` : text; };
/** Whether most words of a \\title are those of an element, whatever its commands set between them. */
function isTyped(titles, x) {
  const own = new Set(textOf(x).toLowerCase().match(/\p{L}{3,}/gu) || []);
  return titles.some((tex) => {
    // a file with the title in it, and a logo before it
    if (/^[\s{]*(?:\\[A-Za-z]+[\s{]*)*\\input(?![A-Za-z])/.test(tex)) return true;
    const words = tex.replace(/\\\\/g, ' ').toLowerCase().match(/(?<![\\\p{L}])\p{L}{3,}/gu) || [];
    return words.length > 2 && (words.filter((w) => own.has(w)).length > 0.7 * words.length || (own.size > 2 && [...own].every((w) => words.includes(w))));
  });
}

/** { element, text, from }: `from` says how it was found: source, page, or none. `given`: the title in the file itself. */
function findTitle(doc, builder, placed, given) {
  const firstStream = placed.streams.find((s) => s.page && s.pieces.length);
  const typed = [...builder.titles, ...builder.source.titles()].map((tex) => asTypeset(builder.source.expand(tex)));
  const front = [];
  for (const x of doc) {
    if (x.pieces || (x.role === 'H' && !x.heading.args)) continue;
    if (x.role === 'H' && front.length > 60) break;
    front.push(x);
    if (front.length > 80) break;
  }
  // the notes of a talk have its title beside each slide: one below the title of a frame is no title page
  const frame = builder.slides ? doc.findIndex((x) => x.role === 'H' && !x.heading.args) : -1;
  const before = frame < 0 ? front : front.filter((x) => doc.indexOf(x) < frame);
  const titles = typed.filter((tex) => !isOutshone(tex, front, firstStream));
  const named = front.findIndex((x) => x.isTitle);
  const found = (named >= 0 && { element: makeTitle(doc, front, named, named + 1), tex: titles[0] || '' })
    || titleByWords(doc, before, titles, builder.maketitle) || titleByFragments(doc, before, titles)
    || (given.length > 5 && titleByWords(doc, before, [given.replace(/[\\{}$%#&_^~]/g, ' ')]));
  /** Whether \\begin{center} holds a line of the first page. */
  const isCentred = (x) => textPieces(x).every((p) => { for (let n = builder.tree.at[p.moment]; n; n = n.up) if (n.kind === 'V' && n.text === 'center') return true; return false; });
  const head = typed.length || builder.maketitle || builder.slides ? [] : tellHead(doc, builder, placed, front);
  const isBold = (x) => textPieces(x).every((p) => /b[xh]?\d|bold|(?:^|\D)\d?b\d?[a-z]?$/i.test(builder.record.fonts[p.font] || ''));
  const hit = found || titleBySize(doc, before, firstStream, isBold, typed.length > titles.length, typed.length ? null : isCentred)
    || (!typed.length && !builder.maketitle && !builder.slides && titleInBold(doc, front, isBold)) || titleInHead(doc, head);
  // a chapter of a book by many has no \title: \chapter prints its title
  const chapter = typed.length ? [] : builder.source.onlyChapter();
  if (hit && !found && !isTyped([...titles, ...chapter], hit.element)) {
    const [name, why] = [textWithoutNotes(hit.element).replace(/\s+/g, ' ').trim(), typed.length > titles.length ? 'The \\title says only what kind of work this is' : titles.length ? 'The \\title was not found on the first page' : 'The source has no \\title'];
    builder.notes.push({ kind: 'title', text: `${why}, so the PDF is named after ${head.includes(hit.element) ? 'the head of its first page' : hit.isLine ? 'its first line' : 'the largest text there'}: "${shortened(name)}"`, element: hit.element });
  }
  let text = wordsIn(hit?.tex || (found || !hit ? titles[0] || '' : '')) || (hit ? '' : given);
  // \title{short}{long}: the page has the long one
  const onPage = hit && textWithoutNotes(hit.element).replace(/\s+/g, ' ').trim();
  if (text && onPage && letters(onPage).startsWith(letters(text)) && letters(onPage).length > letters(text).length + 3) text = onPage;
  // what is left of commands in it: the page has its words
  if (!text || /[\\${}]/.test(text)) text = hit ? textWithoutNotes(hit.element).replace(/\s+/g, ' ').trim() : text.replace(/\\[A-Za-z]+|\$/g, '').trim();
  if (!hit) {
    const isPart = (x) => [UNNUMBERED, CONTENTS, BEFORE_TEXT].some((names) => names.test(textOf(x).trim()));
    const heading = !text && (find(doc, (x) => x.role === 'H' && !isPart(x)) || find(doc, (x) => x.role === 'H'));
    if (heading) text = textOf(heading).replace(/\s+/g, ' ');
    if (heading && firstText(heading)?.stream === firstStream && isTyped(chapter, heading)) return { element: null, text, from: 'source' };
    const why = typed.length ? 'The title was not recognised on the first page' : 'The source has no \\title';
    builder.notes.push({ kind: 'title', text: `${why}${heading ? `, so the PDF is named after its first heading: "${shortened(text)}"` : ''}` });
  }
  // the comma between two marks of notes behind it
  return { element: hit?.element || null, text: text.replace(/(?:\s*,)+$/, ''), from: found ? 'source' : hit ? 'page' : 'none' };
}

const isDigitAlone = (text) => text?.length === 1 && text >= '0' && text <= '9';
/**
 * 5 200 000 whose thousands stand a little apart, as numprint, siunitx and \,
 * set them: some readers take the gap for a blank and say two numbers. The
 * number is given to them as one.
 */
function joinGroups(doc) {
  const isDigit = (p) => p && isDigitAlone(p.text) && isText(p) && !p.reads && p.px !== undefined;
  const join = (text) => {
    for (let i = 0; i < text.length;) {
      if (!isDigit(text[i])) { i++; continue; }
      let end = i + 1;
      while (isDigit(text[end]) && !text[end].space && !text[end].newline && text[end].stream === text[i].stream && text[end].font === text[i].font) end++;
      const run = text.slice(i, end);
      const isApart = (p, k) => k > 0 && p.px - run[k - 1].px2 > 0.08 * p.size;
      const gaps = run.flatMap((p, k) => (isApart(p, k) ? [k] : []));
      // LP 358 348 is a star, and EUR 358 348 a sum
      const [, name] = /(?:^|[^\p{L}])(\p{Lu}{2,5})[\s\u00a0]?$/u.exec(wordsOf(text.slice(Math.max(0, i - 7), i)) + (text[i].space ? ' ' : '')) || [];
      if (name && !/^(?:EUR|USD|CHF|GBP|JPY|CNY|RMB|INR|AUD|CAD|BRL|MXN|KRW|SEK|NOK|DKK|PLN|CZK|US|FF|DM)$/.test(name) && gaps.length === 1 && gaps[0] === 3 && run.length === 6) run[3].space = true;
      else if (gaps.length && gaps[0] < 4 && [...gaps, run.length].every((k, n, all) => !n || k - all[n - 1] === 3)) { const reads = { text: run.map((p) => p.text).join('') }; for (const p of run) p.reads = reads; }
      i = end;
    }
  };
  each(doc, (x) => { if (x.role !== 'Formula') for (const k of x.kids) if (k.pieces && k.pieces.filter(isDigit).length > 3) join(k.pieces.filter(isText)); });
}

/** Abstract and keywords are boxes in some classes, set in one order and put on the page in the other: ceurart. Each with its heading; the page decides. */
function abstractAsShown(doc) {
  const isFront = (x) => x?.role === 'H' && /^(?:abstract|zusammenfassung|kurzfassung|résumé|resumen|resumo|riassunto|sommario|key\s?words(?: and phrases)?|schlüsselwörter|schlagwörter|mots[- ]clés|palabras clave|palavras[- ]chave|parole chiave)\W*$/i.test(textOf(x).trim().normalize('NFC'));
  // the head may be set when the title is made, after its text, which stands right below it; or both are parted by what stands beside them
  const isLabel = (x) => isFront(x) || (x.role === 'P' && /^article\s+info(?:rmation)?\W*$/i.test(textOf(x).trim()));
  for (const head of doc.filter(isLabel)) {
    const own = firstText(head);
    if (!own?.stream?.page) continue;
    const drop = (x) => { const p = x.role === 'P' && !isLabel(x) && firstText(x); return p && p.stream === own.stream && Math.abs(p.px - own.px) < 3 * own.size ? own.py - p.py : 0; };
    const [below] = doc.filter((x) => drop(x) > 0).sort((a, b) => drop(a) - drop(b));
    if (!below || drop(below) > 4 * own.size) continue;
    const [from, to] = [head, below].map((x) => doc.indexOf(x));
    if (to < from) { doc.splice(from, 1); doc.splice(to, 0, head); } else if (to > from + 1) {
      let end = to + 1;
      while (end < doc.length && drop(doc[end]) > drop(doc[end - 1])) end++;
      doc.splice(from + 1, 0, ...doc.splice(to, end - to));
    }
  }
  const at = doc.findIndex(isFront);
  // each heading with what stands below it: two of them, or four in a paper that has both in two languages
  const parts = [];
  let end = at;
  while (at >= 0 && isFront(doc[end])) {
    const from = end++;
    while (end < doc.length && doc[end].role === 'P' && !doc[end].kids.some((k) => k.role === 'Note')) end++;
    if (end === from + 1) return;
    parts.push(doc.slice(from, end));
  }
  if (parts.length < 2) return;
  const heads = parts.map(([head]) => firstText(head));
  const [one] = heads;
  // beside each other in columns, the left one is read first
  if (!one?.stream?.page || heads.some((p) => p?.stream !== one.stream || Math.abs(p.px - one.px) > 3 * one.size)) return;
  doc.splice(at, end - at, ...parts.map((part, i) => ({ part, y: heads[i].py })).sort((a, b) => b.y - a.y).flatMap(({ part }) => part));
}

/** Puts the title first, with what \maketitle made beside it: some classes make it in a box after the abstract. */
function titleFirst(doc, title, maketitle, pages) {
  const from = doc.indexOf(title);
  // TeX may have read on behind \maketitle, but no further than for the title
  const by = firstText(title);
  const reached = maketitle && by && by.file === maketitle.file && by.line >= maketitle.line && by.line < maketitle.line + 4 ? by.place : maketitle?.place;
  // LuaTeX tells the line alone, on which the abstract may be typed as well: what was made before is not of \maketitle
  const byMaketitle = (x) => { const p = firstText(x); return !!p && !!maketitle && p.file === maketitle.file && Math.abs(p.place - reached) < 4 && (maketitle.place % 1048576 > 0 || p.moment > maketitle.moment); };
  let to = from + 1;
  if (byMaketitle(title)) while (to < doc.length && doc[to].role !== 'H' && !CONTENTS.test(textOf(doc[to])) && (doc[to].role === 'Note' || byMaketitle(doc[to]))) to++;
  if (from <= 0) return;
  // sheets in front of the title's page stay there, but no heading may come before the title
  const pageOf = (x) => pages.indexOf(piecesOf(x).find((p) => p.stream?.page)?.stream.page);
  const own = pageOf(title);
  const head = doc.splice(0, to);
  const isSheet = (x, i) => i < from && pageOf(x) >= 0 && pageOf(x) < own;
  const sheets = head.filter(isSheet);
  each(sheets, (x) => { if (x.role === 'H') { x.role = 'P'; delete x.heading; } });
  // what \maketitle sets above the title, the kind of the thesis say, is not parted from what it sets below
  const isAbove = (x, i) => i < from && !isSheet(x, i) && x.role === 'P' && byMaketitle(title) && byMaketitle(x);
  // an abstract typed before \maketitle stands above what this sets below it: keywords, dates
  const behind = head.slice(from + 1);
  const typed = head.filter((x, i) => i < from && !isSheet(x, i) && !isAbove(x, i));
  const [last] = typed.filter((x) => firstText(x)?.stream?.page).slice(-1).map((x) => textPieces(x).at(-1));
  const beside = last ? behind.map((x) => { const p = x.role === 'P' && !x.kids.some((k) => k.role === 'Note') && firstText(x); return p && p.stream === last.stream && p.px < last.px2 ? Math.sign(p.py - last.py) : 0; }) : [];
  // the address of an author at the foot of the page stands below it too, between authors that stand above
  const at = beside.indexOf(-1, beside.lastIndexOf(1) + 1);
  replace(behind, at < 0 ? behind.length : at, 0, typed);
  replace(doc, 0, 0, [...sheets, title, ...head.filter(isAbove), ...behind]);
}

// ---- order and levels

const UNNUMBERED = new RegExp(`^(?:\\d+\\.?\\s)?(${[
  '(?:graphical )?abstract|highlights|supplement(?:ary|al) materials?|summary|keywords|references|bibliography|acknowledge?ments?|appendix|appendices',
  'anhänge|zusammenfassung|kurzfassung|schlüsselwörter|literatur(verzeichnis|angaben)?|quellen(verzeichnis|angaben)?|referenzen|danksagung(en)?',
  'annexes?|résumé|mots[- ]clés|références|bibliographie|remerciements',
  'apéndices?|resumen|palabras clave|referencias|bibliografía|agradecimientos',
  'apêndices?|resumo|palavras[- ]chave|referências( bibliográficas)?|agradecimentos',
  'appendici|riassunto|sommario|parole chiave|riferimenti bibliografici|bibliografia|ringraziamenti',
  'аннотация|анотація|реферат|ключевые слова|ключові слова|литература|список литературы|література|список літератури|благодарности|подяки?',
  'streszczenie|słowa kluczowe|literatura|podziękowania|samenvatting|dankwoord',
  '摘要|关键词|參考文獻|参考文献|致谢|謝辞|概要',
].join('|')})\\s?[.:—]?$`, 'i');

const CHAPTER_CONTENTS = /\.[mpsl](tc|lf|lt)\d*$/;
const CONTENTS = /^((table of )?contents|inhalt|inhaltsverzeichnis|table des matières|sommaire|índice|indice|sumário|содержание|оглавление|зміст|目录|目次)$/i;

/** What else stands before the text of a book: no name for all of it. */
const BEFORE_TEXT = /^(?:índice|indice|sumário|lists? of|listes? des?|list[ae] de|elenco|abbildungsverzeichnis|tabellenverzeichnis|dedicat|dédicace|widmung|eidesstattliche|declara[ct]i|preface|vorwort|préface|prólogo|prefácio|prefazione)/i;
/** Whether a paragraph was read from the .toc or its like, also those of one chapter by minitoc and titletoc. */
const inContents = (x, source) => {
  // the name of a part, large and bold, is a line of it as well
  if (x.role !== 'P' && !(x.role === 'H' && !x.isTitle)) return false;
  const [, extension] = /\.([a-z]+\d*)$/.exec(source.files[firstText(x)?.file] || '') || [];
  return /^(toc|lo[a-z]|tdo|[mpsl](tc|lf|lt)\d*)$/.test(extension) || source.listFiles().has(extension);
};

const LINE_END = String.raw`\\(?:(?:newline|linebreak|break)(?![A-Za-z])|\\\*?(?:\s*\[[^\]]*\])?)`;
/** Two ends of a line by hand with nothing between them. */
const EMPTY_LINE = new RegExp(`${LINE_END}\\s*(?:~|\\{\\}|\\\\(?:null|leavevmode)(?![A-Za-z])|\\\\mbox\\s*\\{\\s*\\})?\\s*${LINE_END}`);

/** A person's name, with the marks of addresses behind it. */
const PERSON = /^\p{Lu}[\p{L}.'’-]*(?: \p{L}[\p{L}.'’-]*){1,4}[\d,\s∗*⋆†‡§¶]*$/u;
/** Parts the names of authors that only a wide gap keeps apart, \quad: Ann Bea Oar | Ben Reed are two, and no three. */
function partNames(doc) {
  const head = doc.findIndex((x, i) => i > 1 && x.role === 'H');
  for (let i = 0; i < head; i++) {
    const x = doc[i];
    if (x.role !== 'P') continue;
    const text = textPieces(x).filter((p) => p.x !== undefined);
    const begins = text.filter((p, n) => n && p.space && p.y !== undefined && Math.abs(p.y - text[n - 1].y) < 0.6 * p.size && p.x - text[n - 1].x2 > 0.9 * Math.max(p.size, text[n - 1].size));
    if (!begins.length) continue;
    const parts = [[]];
    for (const p of text) { if (begins.includes(p)) parts.push([]); parts.at(-1).push(p); }
    // a comma behind the first is heard
    if (!parts.every((own, n) => PERSON.test(wordsOf(own).trim()) && (n === parts.length - 1 || !/,$/.test(wordsOf(own).trim())))) continue;
    const made = [[]];
    for (const k of x.kids) {
      if (!k.pieces) { made.at(-1).push(k); continue; }
      const cuts = [0, ...begins.map((p) => k.pieces.indexOf(p)).filter((n) => n >= 0), k.pieces.length];
      cuts.slice(1).forEach((to, n) => { if (n) made.push([]); if (to > cuts[n]) made.at(-1).push(leaf(k.pieces.slice(cuts[n], to))); });
    }
    if (made.length !== parts.length || made.some((kids) => !kids.length)) continue;
    doc.splice(i, 1, ...made.map((kids) => ({ ...x, kids })));
    i += made.length - 1;
  }
}

const ENDS_LINE = new RegExp(LINE_END);
/** An end of a line that leaves room below it. */
const ROOM_BELOW = /\\\\\*?\s*\[\s*(?=[\d.]*[1-9])[\d.]+\s*(?:pt|bp|pc|mm|cm|in|ex|em)\s*\]/;
/** The column behind the last `text` of a line, not counting commands: where a character stands that has no column (lua/). */
const behind = (line, text) => {
  const at = line.replace(/\\(?:\\\*?(?:\s*\[[^\]]*\])?|[A-Za-z]+|.)/g, (command) => ' '.repeat(command.length)).lastIndexOf(text);
  return at < 0 ? 0 : at + text.length;
};
/** What the author typed behind one character and before another of the same file. */
function typedFrom(last, p, source) {
  const lines = source.lines(p.file);
  if (!lines[p.line] || lines[last.line] === undefined) return '';
  const [from, to] = [last.place === placeOf(last.line, 0) ? behind(lines[last.line] || '', last.text) : last.place - placeOf(last.line, 0), p.place - placeOf(p.line, 0)];
  return p.line === last.line ? lines[p.line].slice(from, to) : [lines[last.line].slice(from), ...lines.slice(last.line + 1, p.line), lines[p.line].slice(0, to)].map(withoutComment).join('\n');
}
const FLOAT_ENDS = /\\(begin|end)\{((?:figure|table|algorithm|wrapfigure|wraptable)\*?)\}/g;
/** What an author typed without the floats in it, also one that begins before: the \\ in these end the rows of a table and no line. */
function withoutFloats(typed) {
  if (!typed.includes('\\end{')) return typed;
  let out = '';
  let from = 0;
  let open = null;
  for (const m of typed.matchAll(FLOAT_ENDS)) {
    if (m[1] === 'begin') { if (open === null) { out += typed.slice(from, m.index); open = m[2]; } continue; }
    if (open !== null && open !== m[2]) continue;
    from = m.index + m[0].length;
    open = null;
  }
  return open === null ? out + typed.slice(from) : typed;
}
const APART = /\n[ \t]*\n|\\(?:vspace\*?|vskip|(?:small|med|big)skip)(?![A-Za-z])/;
/** "Gate: shut" at the begin of a line, and what no line ends with that goes on. */
const BEGINS_LABELLED = /^\p{Lu}[^.:;,]{1,40}:(?:\s|$)/u;
const GOES_ON = /(?:[,;–-]|(?:^|\s)(?:and|or|of|the|a|an|for|to|in|on|at|with|by|from|as|is|are))$/i;
/** The same of a line that ends by hand, where "Portland, OR" is a place. */
const STAYS_OPEN = /(?:[,;–-]|(?:^|\s)(?:and|or|of|the|a|an|for|to|in|on|at|with|by|from|as|is|are|was|were|be|been|has|have|had|each|every|that|which|whose|its|their|our|than|when|where|while|because|if|into|between))$/;
/** "Fig.\\ 3" and "et al.\\ say", where a blank was meant, end none; nor does "J. Smith". */
const endsSentence = (words) => /(?:[\p{Ll}\d]{2}|[)\]’”"%])(?:[.?!]| ?:)["”’)\]]*$/u.test(words) && !/(?:^|[\s(])(?:figs?|eqs?|eqns?|secs?|sects?|refs?|tabs?|al|cf|vs|resp|approx|no|nos|vol|pp|dr|prof|mr|mrs|st|ca|chap|thm|lem|prop|cor|abb|bzw|etc|ed|eds|jr|inc|ltd|dept|univ)\.$/i.test(words);
/** Whether lines ended by hand, given by their words, are each for itself: a list of names, or lines that begin with a label. */
function areLines(lines) {
  if (lines.length > 3 && lines.every((w) => /^[\p{Lu}\p{N}]/u.test(w) && !/[.,;:]$/.test(w) && w.split(' ').length < 6)) return true;
  return lines.slice(1).some((w) => BEGINS_LABELLED.test(w));
}

/**
 * Parts paragraphs where the author leaves a line empty by hand, with
 * \newline \newline: on the page they are two, and nobody finds their way in
 * a prompt of two pages that is one. The same where each line is for itself
 * (areLines); not in the head of a paper, whose addresses have lines too.
 */
function partAtEmptyLines(list, source, at, isBody = false) {
  // \\ also ends the rows of a small table in a line
  const tableOf = (p) => { let n = at[p.moment]; while (n && n.kind !== 'A') n = n.up; return n; };
  for (let i = 0; i < list.length; i++) {
    const x = list[i];
    if (x.pieces || ['Table', 'Caption', 'Formula', 'TOC', 'Code'].includes(x.role)) continue;
    isBody ||= x.role === 'H' && i > 1;
    if (x.role !== 'P') { partAtEmptyLines(x.kids, source, at, isBody); continue; }
    const text = textPieces(x);
    const steps = text.flatMap((p, n) => (n && p.newline && p.stream === text[n - 1].stream && text[n - 1].y - p.y > 0.8 * p.size ? [text[n - 1].y - p.y] : []));
    const line = Math.min(minOf(steps), 1.4 * (text[0]?.size || 0));
    const isBehindDisplay = new Set(x.kids.flatMap((k, n) => (n && x.kids[n - 1].role === 'Formula' && x.kids[n - 1].display ? [firstText(k)] : [])));
    /** What is typed between two characters, the second in a new line or on a new page. */
    const typedBetween = (last, p) => {
      if (!last || !p || (!p.newline && p.stream === last.stream && !isBehindDisplay.has(p)) || last.file !== p.file || !(p.line >= last.line) || tableOf(p) || (tableOf(last) && !isBehindDisplay.has(p))) return '';
      return withoutFloats(typedFrom(last, p, source));
    };
    const isEnded = (last, p) => ENDS_LINE.test(typedBetween(last, p));
    if (isBody && x.areLines === undefined) {
      const lines = [[]];
      text.forEach((p, n) => { if (n && isEnded(text[n - 1], p)) lines.push([]); lines.at(-1).push(p); });
      x.areLines = lines.length > 1 && areLines(lines.map((own) => wordsOf(own).trim()));
    }
    // "shows that the error\\ $R(m)$ tends to 0": a line as wide as its column that goes on in small letters is broken by hand, in the middle of its sentence
    const isMended = (last, p, typed) => {
      const rest = text.slice(text.indexOf(p));
      const next = rest.find((q) => q.font === last.font && /\p{L}/u.test(q.text));
      // a word in bold begins the next of several entries
      if (/\\(?:textbf|bfseries|bf)(?![A-Za-z])/.test(typed) || /[.:;?!]["”’)\]]*$/.test(last.text)) return false;
      // a formula that ends the sentence, or that small letters follow, is no entry of its own behind a sentence of some words
      const isFormula = /\\\\\*?\s*(?:\$|\\\()/.test(typed);
      if (!/^\p{Ll}/u.test(next?.text || '') && !(isFormula && !next && rest.at(-1).text === '.')) return false;
      if (isFormula && wordsOf(text.slice(0, text.indexOf(last) + 1)).split(/[.:;?!]\s/).at(-1).trim().split(/\s+/).length > 5) return true;
      const own = text.filter((q) => q.stream === last.stream);
      const left = minOf(own.map((q) => q.px));
      const beside = list.slice(Math.max(0, i - 3), i + 4).filter((y) => y.role === 'P' && y !== x).map((y) => textPieces(y).filter((q) => q.stream === last.stream)).filter((line) => line.length && Math.abs(minOf(line.map((q) => q.px)) - left) < 3 * last.size);
      return last.px2 - left > 0.8 * (maxOf([...own, ...beside.flat()].map((q) => q.px2)) - left);
    };
    const isParted = (last, p) => {
      if (!last || !p) return false;
      if (x.areLines && isEnded(last, p)) return /^[\p{Lu}\p{N}]/u.test(p.text) && !STAYS_OPEN.test(wordsOf(text.slice(Math.max(0, text.indexOf(last) - 8), text.indexOf(last) + 1)).trim());
      const typed = typedBetween(last, p);
      // lines put in the middle by \\centerline make no paragraph for TeX: the author parts them by an empty line or by room, and a list of names goes on
      if (isBody && /\\centerline(?![A-Za-z])/.test(typed) && APART.test(typed)) return !/,$/.test(last.text);
      // "won: neither \\[4pt] Attack succeeded", and a name in bold that ends its line: read on they would be one statement
      if (isBody && ENDS_LINE.test(typed) && /^[\p{Lu}\p{N}“"]/u.test(p.text) && !/[,;–-]$/.test(last.text) && (ROOM_BELOW.test(typed) || last.font !== p.font && !isMended(last, p, typed)) && !STAYS_OPEN.test(wordsOf(text.slice(Math.max(0, text.indexOf(last) - 8), text.indexOf(last) + 1)).trim())) return true;
      // a sentence that ends with its line, and one that begins in the next
      if (isBody && ENDS_LINE.test(typed) && /^[\p{Lu}\p{N}“"(–-]/u.test(p.text) && endsSentence(wordsOf(text.slice(Math.max(0, text.indexOf(last) - 24), text.indexOf(last) + 1)).trim())) return true;
      if (last.stream === p.stream && last.y > p.y && last.y - p.y < 1.6 * line) return false;
      return EMPTY_LINE.test(typed);
    };
    let last = null;
    parting: for (const [n, k] of x.kids.entries()) {
      for (const p of k.pieces ? k.pieces.filter(isText) : [firstText(k)]) {
        if (isParted(last, p)) {
          const at = k.pieces ? k.pieces.indexOf(p) : 0;
          const rest = [...(at ? [leaf(k.pieces.slice(at))] : [k]), ...x.kids.slice(n + 1)];
          x.kids = [...x.kids.slice(0, n), ...(at ? [leaf(k.pieces.slice(0, at))] : [])];
          list.splice(i + 1, 0, { ...x, kids: rest });
          break parting;
        }
        last = p || last;
      }
      if (!k.pieces) last = lastText([k]) || last;
    }
  }
}

/** Whether paragraph `a` ends with a raised mark or `b` begins with one: "Ada Oar ᵃ" above "ᵃ School of Mills". */
function endsOrBeginsRaised(a, b) {
  const isRaised = (p, beside) => beside.some((q) => isText(q) && p.size < 0.85 * q.size && p.y > q.y + 0.15 * q.size);
  return isRaised(firstText(b), textPieces(b).slice(0, 6)) || isRaised(lastText([a]), textPieces(a).slice(-8));
}

/** In the middle of a page \\ makes a paragraph of each line: "Does the count lead \\ to a wall without a gate?" is one sentence, names and places below each other are not. */
function joinCentredLines(doc, source) {
  for (let i = 1; i < doc.length; i++) {
    const [a, b] = [doc[i - 1], doc[i]];
    if (a.role !== 'P' || b.role !== 'P' || a.pieces || b.pieces || !a.kids.at(-1)?.pieces || !b.kids[0]) continue;
    const [last, first] = [lastText([a]), firstText(b)];
    if (!last?.file || last.file !== first?.file || last.stream !== first.stream || !(first.line >= last.line) || first.line - last.line > 2) continue;
    if (!source.lines(last.file).slice(last.line, first.line + 1).some((line) => line.includes('\\\\'))) continue;
    const [above, below] = [a, b].map((x) => wordsOf(textPieces(x)).trim());
    // an argument is read at once, and its characters have no place of their own
    const typed = typedFrom(last, first, source) || source.lines(last.file).slice(last.line, first.line + 1).map(withoutComment).join('\n').split(above.match(/\S+$/)?.[0])[1] || '';
    if (!/^\s*\\\\\*?\s*(?:\\(?:textit|textsl|emph|itshape|it|em|small|large|noindent)(?![A-Za-z])\s*(?:\{\s*)?|\$)?[^\s\\]/.test(typed)) continue;
    const count = above.split(/\s+/).length;
    if (/[.:;?!]["”’»)\]]*$/.test(above) || /@/.test(below) || /^\S+(?: \S+)?:/.test(below)) continue;
    // the raised letter in front of a place is no small word that goes on, and "Ada Oar a" no sentence that stays open
    if (endsOrBeginsRaised(a, b)) continue;
    if (!(count > 4 && /^\p{Ll}/u.test(first.text) && /^\P{Ll}/u.test(above)) && !(count > 2 && !/[,;–-]$/.test(above) && STAYS_OPEN.test(above))) continue;
    first.space = true;
    append(a.kids, b.kids);
    doc.splice(i--, 1);
  }
}

/** A paragraph that ends in the middle of its sentence, "is large, and", and the one behind it that the author begins with \\noindent and a small letter are one: a picture was typed between them. */
function joinCutSentences(doc, source) {
  for (let i = doc.length - 1; i > 0; i--) {
    let k = i - 1;
    while (doc[k]?.float) k--;
    // bigfoot sets a note at once and begins the sentence's rest as a paragraph
    if (doc[i].role === 'P' && doc[i - 1].role === 'Note') {
      let n = i - 1;
      while (doc[n]?.role === 'Note') n--;
      const [last, first] = [doc[n]?.role === 'P' ? lastText([doc[n]]) : null, firstText(doc[i])];
      if (last && first?.file && last.stream === first.stream && last.file === first.file && Math.abs(last.y - first.y) < 0.6 * Math.max(last.size, first.size) && first.x > last.x && first.x - last.x2 < 2 * first.size) {
        append(doc[n].kids, doc[i].kids);
        doc.splice(i, 1);
        continue;
      }
    }
    const [a, b] = [doc[k], doc[i]];
    if (a?.role !== 'P' || b.role !== 'P' || !a.kids.at(-1)?.pieces || !b.kids[0]?.pieces) continue;
    const [last, first] = [lastText([a]), firstText(b)];
    if (!first?.file || last?.file !== first.file || !/^\p{Ll}$/u.test(first.text) || !GOES_ON.test(wordsOf(textPieces(a).slice(-12)).trim()) || endsOrBeginsRaised(a, b)) continue;
    const typed = (source.lines(first.file)[first.line] || '').slice(0, Math.max(0, first.place - placeOf(first.line, 0)));
    if (!/^\s*\\noindent\s*\p{Ll}?$/u.test(typed)) continue;
    first.space = true;
    append(a.kids, b.kids);
    doc.splice(i, 1);
  }
}

/** What stands before a character in a paragraph, and the rest from it on; all of it where there is none. */
function cutKids(kids, p) {
  const n = p ? kids.findIndex((k) => (k.pieces || piecesOf(k)).includes(p)) : -1;
  if (n < 0) return [kids, []];
  const at = kids[n].pieces ? kids[n].pieces.indexOf(p) : 0;
  return at > 0 ? [[...kids.slice(0, n), leaf(kids[n].pieces.slice(0, at))], [leaf(kids[n].pieces.slice(at)), ...kids.slice(n + 1)]] : [kids.slice(0, n), kids.slice(n)];
}

/** The characters of a line of a paragraph that is typed as \\centerline and says "Abstract" or the like, with other lines beside it; else null. */
function centredHead(text, source) {
  const isTyped = (p) => !!p.file && /\\centerline(?![A-Za-z])/.test(source.lines(p.file)[p.line] || '');
  const lines = [];
  // TeX may set it into the line above, far to the right
  for (const p of text) { const last = lines.at(-1)?.at(-1); if (!last || p.newline || last.y - p.y > 0.8 * p.size || (p.line !== last.line && (isTyped(p) || isTyped(last)))) lines.push([]); lines.at(-1).push(p); }
  return lines.length < 2 ? null : lines.find((own) => own.length < 40 && isTyped(own[0]) && UNNUMBERED.test(wordsOf(own).trim().normalize('NFC'))) || null;
}

/** Lines that are headings by their word, set by hand, also when the text goes on in the next line. */
function nameHeadings(doc, source, topLevel) {
  for (let i = 0; i < doc.length; i++) {
    const x = doc[i];
    // right under a chapter it is a part of that chapter: the abstract of a paper in a thesis
    const above = doc.slice(Math.max(0, i - 3), i).findLast((y) => y.role === 'H');
    const level = topLevel === 1 && above?.heading.level === 1 && firstText(x)?.size < 0.7 * firstText(above)?.size ? 2 : topLevel;
    if (x.role !== 'P' || inContents(x, source)) continue;
    const text = textPieces(x);
    // \\centerline{\\bf Abstract} right below other words makes no paragraph for TeX
    const centred = x.isTitle ? null : centredHead(text, source);
    if (centred) {
      const [before, rest] = cutKids(x.kids, centred[0]);
      const [own, behind] = cutKids(rest, text[text.indexOf(centred.at(-1)) + 1]);
      const parts = [...(before.length ? [{ ...x, kids: before }] : []), block('H', own, { heading: { level } }), ...(behind.length ? [{ ...x, kids: behind }] : [])];
      doc.splice(i, 1, ...parts);
      i += before.length ? 1 : 0;
      continue;
    }
    const line = text.findIndex((p, k) => k > 0 && p.newline);
    if (line > 0 && line < 30 && !x.isTitle && x.kids[0].pieces?.includes(text[line]) && UNNUMBERED.test(wordsOf(text.slice(0, line)).normalize('NFC'))) {
      const { pieces } = x.kids[0];
      const k = pieces.indexOf(text[line]);
      doc.splice(i, 0, block('H', [leaf(pieces.slice(0, k))], { heading: { level } }));
      x.kids[0] = leaf(pieces.slice(k));
      i++;
    } else if (UNNUMBERED.test(textOf(x).normalize('NFC'))) Object.assign(x, { role: 'H', heading: { level } });
  }
  nameByLook(doc);
}

/** A line by itself behind the first heading that looks as a heading does, larger than the text: a class sets some of its own without a command, \begin{suppinfo}. */
function nameByLook(doc) {
  const lookOf = (x) => { const text = textPieces(x).filter((p) => p.size); const looks = new Set(text.map((p) => `${p.font} ${p.size}`)); return looks.size === 1 ? [...looks][0] : ''; };
  const levels = new Map();
  const count = new Map();
  for (const x of doc) {
    if (x.role === 'P') for (const p of textPieces(x)) count.set(p.size, (count.get(p.size) || 0) + 1);
    const look = x.role === 'H' && x.heading ? lookOf(x) : '';
    if (look) levels.set(look, Math.max(x.heading.level, levels.get(look) ?? -1));
  }
  const body = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  const first = doc.findIndex((x) => x.role === 'H' && !x.isTitle && x.heading);
  doc.forEach((x, i) => {
    if (i <= first || first < 0 || x.role !== 'P' || !x.kids.every((k) => k.pieces)) return;
    const level = levels.get(lookOf(x));
    if (level === undefined || !(textPieces(x)[0].size > 1.1 * body)) return;
    const words = textOf(x).trim();
    if (words.length < 100 && /^[\p{Lu}\p{N}]/u.test(words) && /\p{L}{3}/u.test(words) && !/[-–—.,;:]$/.test(words)) Object.assign(x, { role: 'H', heading: { level } });
  });
}

/** The titles of parts that are set by hand: a line or two by themselves in the middle, larger than the text and behind the first heading. No sentence, no name of an author. */
function nameParts(doc, source, level) {
  const texts = doc.filter((x) => x.role === 'P').map((x) => ({ x, pieces: textPieces(x).filter((p) => p.px !== undefined && p.size) })).filter(({ pieces }) => pieces.length);
  const count = new Map();
  for (const { pieces } of texts) for (const p of pieces) count.set(Math.round(p.size * 10), (count.get(Math.round(p.size * 10)) || 0) + p.text.length);
  const body = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] / 10;
  // where the lines of the text begin and end
  const long = texts.filter(({ pieces }) => pieces.length > 200 && Math.abs(pieces[0].size - body) < 0.1);
  if (!body || long.length < 2) return;
  const [left, right] = [Math.min(...long.slice(0, 50).flatMap(({ pieces }) => pieces.slice(0, 400).map((p) => p.px))), Math.max(...long.slice(0, 50).flatMap(({ pieces }) => pieces.slice(0, 400).map((p) => p.px)))];
  const from = doc.findIndex((x) => x.role === 'H' && x.heading?.level >= level);
  const to = doc.findIndex((x, i) => i > from && x.role === 'H' && /^[\d.\s]*(references|bibliography)\W*$/i.test(textOf(x)));
  if (from < 0) return;
  for (const { x, pieces } of texts) {
    const at = doc.indexOf(x);
    const text = textOf(x).trim();
    if (at < from || (to > 0 && at > to) || x.isTitle || x.kids.some((k) => !k.pieces && k.role !== 'Formula') || inContents(x, source)) continue;
    if (text.length < 4 || text.length > 120 || !/^[\p{Lu}\p{N}]/u.test(text) || /[.,;:]$/.test(text) || !/\p{L}{3}/u.test(text)) continue;
    if (!pieces.every((p) => p.size > 1.15 * body) || new Set(pieces.map((p) => Math.round(p.py ?? p.y))).size > 2) continue;
    const [first, last] = [Math.min(...pieces.map((p) => p.px)), Math.max(...pieces.map((p) => p.px + p.size / 2))];
    if (first - left < 2 * body || Math.abs((first - left) - (right - last)) > 0.12 * (right - left)) continue;
    if (!['P', 'H'].includes(doc[at + 1]?.role)) continue;
    Object.assign(x, { role: 'H', heading: { level } });
  }
}

/** Lines read from the .toc and its like become a table of contents. */
function findContents(doc, source, level) {
  const out = [];
  let contents = null;
  let page = null;
  for (const [i, x] of doc.entries()) {
    if (!inContents(x, source)) { contents = null; out.push(x); continue; }
    // the square in the colour of a note, in the list of todonotes, is a letter nobody sees
    if (/\.tdo$/.test(source.files[firstText(x).file] || '')) {
      const [square, next] = textPieces(x);
      if (square.text === 'o' && next?.space && next.x - square.x2 > 0.5 * square.size) {
        square.running = true;
        for (const k of x.kids) if (k.pieces) k.pieces = k.pieces.filter((p) => p !== square);
      }
    }
    // some classes set the page's number first, at the end of the line, of two the last
    const next = inContents(doc[i + 1] || {}, source) && textPieces(doc[i + 1]).findLast((q) => q.text);
    const p = firstText(x);
    if (next && !page && textOf(x).length < 7 && next.stream === p.stream && Math.abs(next.y - p.y) < 0.3 * p.size && next.x < p.x) { page = x; continue; }
    if (page) { append(x.kids, page.kids); page = null; }
    if (!contents) {
      const above = out.at(-1);
      if (above?.role === 'P' && !above.isTitle && ((textOf(above).length < 60 && firstText(above)?.stream === p.stream && firstText(above).size > 1.1 * p.size) || CONTENTS.test(textOf(above).normalize('NFC')))) {
        const ofChapter = CHAPTER_CONTENTS.test(source.files[p.file]) && out.findLast((y) => y.role === 'H');
        Object.assign(above, { role: 'H', heading: { level: ofChapter ? ofChapter.heading.level + 1 : level } });
      }
      out.push(contents = block('TOC', []));
    }
    contents.kids.push(block('TOCI', [block('P', x.kids)]));
  }
  return out;
}

/** Whether a sentence of one paragraph ends in the other. */
function endsIn(x, y) {
  const [first] = y.kids;
  return /[\p{L},;:]$/u.test(textOf(x).trim()) && (!!(first?.role === 'Formula' && first.display) || /^\p{Ll}/u.test(textOf(y).trim()));
}

/** Whether nothing but environments stands between two characters of one file, and no empty line around these. */
function goesOnInSource(a, b, source) {
  if (!a?.line || a.file !== b?.file || b.line < a.line) return false;
  const lines = source.lines(a.file);
  if (lines[a.line] === undefined || lines[b.line] === undefined) return false;
  // a comment takes the end of its line with it: one with nothing else is not empty
  const text = [lines[a.line].slice(a.place - placeOf(a.line, 0)), ...lines.slice(a.line + 1, b.line), ...(b.line > a.line ? [lines[b.line]] : [])].map((l) => { const s = uncommented(l); return s === l ? `${s}\n` : s; }).join('');
  const rest = text.replace(/\s?\\begin\s*\{([A-Za-z]+\*?)\}[^]*?\\end\s*\{\1\}[ \t]*\n?/g, ' ');
  return rest !== text && !/\n\s*\n|\\par(?![A-Za-z])/.test(rest);
}

/** A display that ends the paragraph it is typed into, as those of breqn do, stands within the sentence for its author. */
function joinDisplays(doc, source) {
  const isShown = (x) => x?.role === 'P' && x.kids.length === 1 && x.kids[0].isApart;
  each(doc, (x, siblings) => {
    if (!isShown(x)) return;
    const i = siblings.indexOf(x);
    const isNext = (a, b) => a?.role === 'P' && b?.role === 'P' && lastText([a])?.file === firstText(b)?.file && !source.hasEmptyLine(lastText([a]), firstText(b));
    if (isNext(x, siblings[i + 1]) && !isShown(siblings[i + 1])) append(x.kids, siblings.splice(i + 1, 1)[0].kids);
    if (i && isNext(siblings[i - 1], x)) append(siblings[i - 1].kids, siblings.splice(i, 1)[0].kids);
  });
}

/** The parts of a table of supertabular that TeX has set in a paragraph which goes on behind the environment. */
function joinPaged(doc, paged = []) {
  for (const { node, float, table } of paged) {
    const parts = [];
    each(doc, (x, siblings) => { const p = x.role === 'Table' && firstText(x); if (p && p.moment > node.from && p.moment < node.to) parts.push({ x, siblings }); });
    if (!parts.length || (table && parts[0].x !== table)) continue;
    joinPages(parts.map(({ x }) => x));
    const sect = !table && find(doc, (x) => x.role === 'Sect' && x.float === float);
    if (sect) { parts[0].siblings.splice(parts[0].siblings.indexOf(parts[0].x), 1); sect.kids.push(parts[0].x); }
    for (const { x, siblings } of parts.slice(1)) siblings.splice(siblings.indexOf(x), 1);
  }
}

/** The sign fvextra sets where it breaks a word of code at the end of a line is none of the word's. */
function dropBreakSigns(doc) {
  each(doc, (x) => {
    for (let i = x.kids.length - 2; i > 0; i--) {
      const k = x.kids[i];
      if (k.role !== 'Formula' || textOf(k) !== '⌋') continue;
      const [before, next] = [lastText([x.kids[i - 1]]), firstText(x.kids[i + 1])];
      if (!before || !next?.newline || next.file !== before.file || next.line !== before.line || before.font !== next.font) continue;
      for (const p of piecesOf(k)) p.running = true;
      next.space = false;
      before.breaks = true; // as in joinAddresses
      x.kids.splice(i, 1);
    }
  });
}

/** stackengine sets the lines of a \\Longstack and its like from below, all read at once: they are read from above. */
function orderStacks(doc, source) {
  if (!source.uses('stackengine')) return;
  const isNamed = (name) => !!name && /(Short|Long|Center)stack(?![A-Za-z])/.test(`${name} ${source.bodyOf(name)}`);
  const linesOf = (pieces) => {
    const lines = [];
    for (const p of pieces) if (lines.length && Math.abs(lines.at(-1)[0].y - p.y) < 0.3 * p.size) lines.at(-1).push(p); else lines.push([p]);
    return lines;
  };
  const isStack = (p) => {
    const text = source.before({ file: p.file, line: p.line, column: p.place - placeOf(p.line, 0) + 1 }, 300);
    // TeX may have looked at the sign behind the argument
    const [, name] = /\\([A-Za-z]+)\s*(?:\[[^\]]*\]\s*)*(?:\{(?:[^{}]|\{[^{}]*\})*\}\s*)+[^{}\\]?$/.exec(text) || [];
    return isNamed(name);
  };
  /** The letters of the stacks typed up to a line, where only the line is known: the piece `from` begins the lines of one of them, which end before the piece returned; else 0. */
  const endOfTyped = (text, from) => {
    const { file, line, place } = text[from];
    if (file === undefined || place !== placeOf(line, 0) || !letters(text[from].text)) return 0;
    const typed = source.lines(file).slice(Math.max(0, line - 2), line + 1).join('\n');
    for (const [, name, words] of typed.matchAll(/\\([A-Za-z]+)\s*(?:\[[^\]]*\]\s*)*\{((?:[^{}]|\{[^{}]*\})*)\}/g)) {
      const whole = letters(plain(utf8(words)));
      if (!whole || !isNamed(name)) continue;
      let to = from;
      for (let n = 0; to < text.length && n < whole.length; to++) n += letters(text[to].text).length;
      if (letters(wordsOf(linesOf(text.slice(from, to)).reverse().flat())) === whole) return to;
    }
    return 0;
  };
  /** The leaf as leaves in the order they are read in; each line is marked by itself. */
  const inOrder = (k) => {
    const out = [];
    const text = k.pieces.filter((p) => isText(p) && p.text && p.y !== undefined);
    let done = 0;
    for (let from = 0; from < text.length; from++) {
      let to = from + 1;
      const typed = endOfTyped(text, from);
      if (typed) to = typed;
      else while (to < text.length && text[to].place === text[from].place && text[to].file === text[from].file) to++;
      const lines = linesOf(text.slice(from, to));
      const rises = lines.length > 1 && lines.every((l, i) => { const up = i ? l[0].y - lines[i - 1][0].y : l[0].size; return up > 0.6 * l[0].size && up < 3 * l[0].size; });
      if (rises && (typed || isStack(text[from]))) {
        const { space } = text[from];
        const starts = lines.map((l) => k.pieces.indexOf(l[0]));
        const end = k.pieces.indexOf(text[to - 1]) + 1;
        if (starts[0] > done) out.push(leaf(k.pieces.slice(done, starts[0])));
        const parts = starts.map((at, i) => k.pieces.slice(at, starts[i + 1] ?? end)).reverse();
        parts.forEach((part, i) => { part[0].space = i ? true : space; out.push(leaf(part)); });
        done = end;
      } else if (text[from].place === placeOf(text[from].line, 0)) continue;
      from = to - 1;
    }
    if (!out.length) return [k];
    if (done < k.pieces.length) out.push(leaf(k.pieces.slice(done)));
    return out;
  };
  each(doc, (x) => {
    if (x.role === 'Formula' || !x.kids.some((k) => k.pieces)) return;
    const joined = [];
    for (const k of x.kids) if (k.pieces && joined.at(-1)?.pieces) joined.push(leaf([...joined.pop().pieces, ...k.pieces])); else joined.push(k);
    const ordered = joined.flatMap((k) => (k.pieces ? inOrder(k) : [k]));
    if (ordered.length !== joined.length) x.kids = ordered;
  });
}

/** "The program is this:" and its lines, a list or a saying stay together: puts the floats between `i` and `j` behind these, if so. */
function goesBehind(doc, i, j) {
  const [x, y] = [doc[i], doc[j]];
  if (!(x.listing ? y?.listing : /:\s*$/.test(textOf(x)) && (y?.listing || /^(?:L|BlockQuote)$/.test(y?.role)))) return false;
  let end = j + 1;
  while (y.listing && doc[end]?.listing) end++;
  const floats = doc.splice(i + 1, j - i - 1);
  doc.splice(end - floats.length, 0, ...floats);
  return true;
}

/** Joins the paragraphs a float was typed into; the float follows. It also follows the sentence it stands in when empty lines part that. */
function freeFloats(doc, at, source) {
  const paragraphOf = (p) => { let n = p && at[p.moment]; while (n && n.kind !== 'P') n = n.up; return n; };
  for (let i = 0; i < doc.length; i++) {
    const x = doc[i];
    if (x.role !== 'P' || x.isNumber) continue;
    let j = i + 1;
    while (doc[j]?.float) j++;
    const y = doc[j];
    if (j > i + 1 && goesBehind(doc, i, j)) continue;
    if (j === i + 1 || y?.role !== 'P' || y.listing) continue;
    const inside = paragraphOf(lastText([x]));
    if (!inside || inside !== paragraphOf(firstText(y))) {
      if (endsIn(x, y)) {
        doc.splice(j, 1);
        // wrapfig ends the paragraph it is typed into; only an empty line does so for the author
        if (goesOnInSource(lastText([x]), firstText(y), source)) { append(x.kids, [...picturesBetween(doc, i, j, y), ...y.kids]); i--; } else doc.splice(i + 1, 0, y);
      }
      continue;
    }
    doc.splice(j, 1);
    append(x.kids, [...picturesBetween(doc, i, j, y), ...y.kids]);
    i--;
  }
}

/** "Let [picture] be a wall": takes the pictures without a caption, set between the parts of a sentence, out of `doc` from `i` to `j`. */
function picturesBetween(doc, i, j, y) {
  const x = doc[i];
  if (/[.!?:]["'”’)]*\s*$/u.test(textOf(x))) return [];
  const isPart = (sect) => {
    if (sect.role !== 'Sect' || !sect.kids.length || !sect.kids.every((k) => k.role === 'Figure')) return false;
    const [before, behind, ...own] = [leaf([lastText([x])]), leaf([firstText(y)]), ...sect.kids].map(placeOnPage);
    return !!before && !!behind && own.every((at) => at && at.page === before.page && at.page === behind.page && at.box[3] < before.box[3] && at.box[1] > behind.box[1]);
  };
  const parts = doc.slice(i + 1, j).filter(isPart);
  for (const sect of parts) doc.splice(doc.indexOf(sect), 1);
  return parts.flatMap((sect) => sect.kids.map((figure) => Object.assign(figure, { block: false })));
}

/** More lines than this at one height of a page strike out no words. */
const MOST_STRIKES = 500;
/** Words with a line drawn through them, as \\sout, \\st and \\deleted do: a listener hears that they no longer count, "struck out rye". A hyphen of a broken line is none of them. */
function tellStruck(doc, pieces) {
  const lines = new Map();
  for (const p of pieces) {
    if (p.kind !== 'R' || !p.box || !p.stream || p.box[3] - p.box[1] > 1.2 || p.box[2] - p.box[0] < 2) continue;
    if (!lines.has(p.stream)) lines.set(p.stream, new Map());
    const byHeight = lines.get(p.stream);
    const y = Math.floor(p.box[1]);
    if (!byHeight.has(y)) byHeight.set(y, []);
    byHeight.get(y).push(p.box);
  }
  if (!lines.size) return;
  const crossing = (p) => {
    const byHeight = isText(p) && p.px !== undefined && lines.get(p.stream);
    if (!byHeight) return null;
    const [low, high, middle] = [p.py + 0.12 * p.size, p.py + 0.42 * p.size, (p.px + p.px2) / 2];
    for (let y = Math.floor(low); y <= high; y++) {
      const own = byHeight.get(y);
      const box = own && own.length < MOST_STRIKES && own.find((line) => line[1] > low && line[3] < high && line[0] < middle && line[2] > middle);
      if (box) return box;
    }
    return null;
  };
  // it begins and ends with the words; one of a table or a frame goes on beyond them
  const reach = new Map();
  each(doc, (x) => { for (const k of x.kids || []) for (const p of k.pieces || []) { const box = p.text?.trim() ? crossing(p) : null; if (!box) continue; const [from, to] = reach.get(box) || [Infinity, -Infinity]; reach.set(box, [Math.min(from, p.px), Math.max(to, p.px2)]); } });
  const isStruck = (p) => { const box = crossing(p); const own = box && reach.get(box); return !!own && own[0] - box[0] < 0.4 * p.size && box[2] - own[1] < 0.4 * p.size; };
  each(doc, (x) => {
    if (!x.kids || x.isStruck || /^(Formula|Code|Figure)$/.test(x.role)) return;
    x.kids = x.kids.flatMap((k) => {
      if (!k.pieces) return [k];
      const parts = [];
      for (const p of k.pieces) {
        const is = isText(p) && p.text.trim() ? isStruck(p) : null;
        if (!parts.length || (is !== null && parts.at(-1).is !== null && is !== parts.at(-1).is)) parts.push({ is, pieces: [] });
        parts.at(-1).is ??= is;
        parts.at(-1).pieces.push(p);
      }
      if (!parts.some((part) => part.is && /[\p{L}\p{N}]/u.test(wordsOf(part.pieces)))) return [k];
      return parts.map((part, i) => {
        if (!part.is || !/[\p{L}\p{N}]/u.test(wordsOf(part.pieces))) return leaf(part.pieces);
        // new words set right behind the old ones are words of their own
        for (const own of [part, parts[i + 1]]) { const first = own?.pieces.find((p) => isText(p) && p.text.trim()); if (first && /^[\p{L}\p{N}]/u.test(first.text)) first.space = true; }
        const words = wordsOf(part.pieces).trim();
        const end = words.split(/\s+/).length > 3 ? ', end struck out' : '';
        return element('Span', [leaf(part.pieces)], { isNumberInLook: true, isStruck: true });
      });
    });
    // \\st draws its line word by word
    for (let i = x.kids.length - 1; i > 0; i--) if (x.kids[i].isStruck && x.kids[i - 1].isStruck) x.kids[i - 1].kids.push(...x.kids.splice(i, 1)[0].kids);
    for (const k of x.kids) {
      if (!k.isStruck) continue;
      joinLeaves([k]);
      const words = textOf(k).trim();
      const end = words.split(/\s+/).length > 3 ? ', end struck out' : '';
      Object.assign(k, { alt: `struck out ${words}${end}`, marked: `struck out ${words.replace(/\p{L}[\p{L}\p{M}]*/gu, (w) => w + OWN)}${end}` });
    }
  });
}
/** Takes out what nobody has to hear: the lines algpseudocodex draws beside the steps of a loop, and the round corners of a box, letters of a font without a meaning. */
function dropMereLines(doc) {
  const drop = (x) => { for (const p of piecesOf(x)) p.running = true; return false; };
  const visit = (list, inSteps) => replace(list, 0, list.length, list.filter((x) => {
    if (x.pieces) return true;
    const own = piecesOf(x);
    if (inSteps && x.role === 'Figure' && x.picture?.kind === 'drawing' && !own.some((p) => isImage(p) || (isText(p) && p.text?.trim()))) return drop(x);
    if (x.role === 'P' && own.length && x.kids.every((k) => k.pieces) && own.every((p) => isText(p) && !p.text && !p.unknown && !p.isLost && !p.reads)) return drop(x);
    if (x.kids && x.role !== 'Figure' && x.role !== 'Formula') visit(x.kids, inSteps || (x.role === 'L' && list.isSteps));
    return true;
  }));
  for (const x of doc) if (x.kids && !x.pieces) { if (x.role === 'Sect' && x.kids.some((k) => k.role === 'L') && (/^algorithm/i.test(x.float?.name || '') || x.kids.some((k) => k.role === 'Caption' && /^\s*Algorithm/i.test(textOf(k))))) x.kids.isSteps = true; }
  visit(doc, false);
}

/** Puts the stop of a sentence that ends with a list in it back to the last item: (a) rye, (b) oats. We bake. */
function joinLoneStops(doc) {
  const visit = (list) => {
    for (let i = list.length - 1; i > 0; i--) {
      const x = list[i];
      if (x.role !== 'P' || list[i - 1].role !== 'L' || !x.kids[0]?.pieces) continue;
      const own = x.kids[0].pieces;
      let end = 0;
      while (end < own.length && (!isText(own[end]) || !own[end].text.trim() || (/^[.,;:!?)]$/.test(own[end].text) && !(end && own[end].space)))) end++;
      // the files of .tex, and … at the beginning of a sentence
      if (!own.slice(0, end).some((p) => isText(p) && p.text.trim()) || (own[end] && !own[end].space && !own[end].newline)) continue;
      let last = list[i - 1];
      while (last && last.role !== 'P' && !last.pieces) last = last.kids?.at(-1);
      if (last?.role !== 'P') continue;
      const stops = own.slice(0, end);
      for (const p of stops) p.space = false;
      last.kids.push(leaf(stops));
      joinLeaves([last]);
      if (end < own.length) x.kids[0] = leaf(own.slice(end)); else x.kids.shift();
      if (!x.kids.length) list.splice(i, 1);
    }
    for (const x of list) if (x.kids && !x.pieces && /^(Sect|L|LI|LBody|Note|T[HDR]|Table|BlockQuote)$/.test(x.role)) visit(x.kids);
  };
  visit(doc);
}

/**
 * Takes the dots between a word and its page number out of the text: TeX sets one again and
 * again to fill the line. Dots side by side, as titletoc sets them, are so only from six on
 * and before a number: "the liver. ... Then" and "ok := ......" keep theirs. In the contents one is enough
 * where a long name leaves no room for more: it stands free, before the number of the page.
 */
function dropDots(doc) {
  const ofContents = new Set();
  each(doc, (x) => { if (x.role === 'TOCI' || ofContents.has(x)) for (const k of x.kids) ofContents.add(k); });
  each(doc, (x) => {
    if (x.role === 'Formula' || x.role === 'Code') return;
    x.kids.forEach((k, at) => {
      if (!k.pieces) return;
      const drop = new Set();
      let run = [];
      let isTight = false;
      let before = at ? lastText([x.kids[at - 1]]) : null;
      const isFree = (after) => ofContents.has(x) && !!before && !!after && /^[\divxlc]$/i.test(after.text || '') && run[0].x - before.x2 > 0.3 * before.size && after.x - run.at(-1).x2 > 0.3 * after.size && Math.abs(before.y - run[0].y) < 1;
      const next = () => x.kids.slice(at + 1).flatMap((other) => piecesOf(other)).find((p) => isText(p) && p.text.trim());
      const end = (after) => {
        // "on an exam. . . . Physics is": what was left out of a quotation, and the sentence goes on behind it
        const goesOn = () => { const own = after ? k.pieces.slice(k.pieces.indexOf(after)).filter(isText) : []; const word = /^\p{L}+/u.exec(wordsOf(own.slice(0, 12)).trim())?.[0] || ''; return word.length > 1 && !/^[ivxlc]+$/i.test(word); };
        if ((run.length && isFree(after || next())) || (run.length > (isTight ? 5 : 3) && (isTight ? /^[\divxlc]$/i.test((after || next())?.text || '') : run.length > 5 || !goesOn()))) for (const p of run) { drop.add(p); p.running = true; }
        run = [];
        isTight = false;
      };
      for (const p of k.pieces) {
        if (!isText(p)) continue;
        const [last] = run.slice(-1);
        const gap = last ? p.x - last.x2 : 0;
        if (!(p.text === '.' && (!last || (p.moment === last.moment && p.place === last.place && Math.abs(p.y - last.y) < 1 && gap > -0.1 * p.size)))) end(p);
        else if (last && gap <= 0.05 * p.size) isTight = true;
        if (p.text === '.') run.push(p); else if (p.text?.trim()) before = p;
      }
      end();
      if (drop.size) k.pieces = k.pieces.filter((p) => !drop.has(p));
    });
  });
}

/**
 * What stands in a quotation becomes one block, which is told as such. Not where
 * the environment only sets in a formula, a list or a picture, nor the one classes
 * set an abstract with, nor what stands before the first section.
 */
function markQuotations(doc, { quotations = [], source, tree }) {
  const isWithin = (node, is) => { for (let n = node.up; n; n = n.up) if (n.kind === 'V' && is(n)) return true; return false; };
  const own = quotations.filter((node) => source.pathOf(node.event.file) && !/\.(?:cls|sty)$/.test(source.files[node.event.file] || '') && !isWithin(node, (n) => /abstract|keyword|theindex|titlepage/i.test(n.text)));
  if (!own.length) return;
  const section = doc.findIndex((x) => /^H\d$/.test(x.role) && x.heading && !/^\W*(?:abstract|summary|zusammenfassung|r[ée]sum[ée]n?|sommario|resumo)\W*$/i.test(textOf(x)));
  // A.1 Rye A.2 Oats A.3 Bran: the contents of a part, typed by hand
  const isContents = (all) => (all.filter((x) => x.role === 'P').map(textOf).join(' ').match(/(?:^|\s)[A-Z]?\d{0,2}\.\d{1,2}\s+\p{Lu}/gu) || []).length > 2;
  const hasWords = (x) => x.role === 'P' && (x.kids.filter((k) => k.role !== 'Formula' && k.role !== 'Code').map(textOf).join(' ').match(/\p{L}{2,}/gu) || []).length > 1;
  const made = new Set();
  const visit = (list, isTop) => {
    for (const node of own) {
      if (made.has(node)) continue;
      const isIn = (x) => { if (x.pieces || x.isTitle || /^(?:H\d?|Note|TOC|Caption|BlockQuote)$/.test(x.role) || x.float) return false; const [first, last] = [firstText(x), lastText([x])]; return !!first && !!last && first.moment >= node.from && last.moment <= node.to; };
      const from = list.findIndex(isIn);
      if (from < 0 || (isTop && from < section)) continue;
      let to = from + 1;
      while (to < list.length && (isIn(list[to]) || (list[to].role === 'Note' && list.slice(to + 1).some(isIn)))) to++;
      const inside = list.slice(from, to);
      made.add(node);
      if (inside.some(hasWords) && !isContents(inside)) replace(list, from, to - from, [block('BlockQuote', inside)]);
    }
    for (const x of list) if (x.kids && !x.pieces && /^(?:Sect|L|LI|LBody|Note|BlockQuote|T[HDR]|Table)$/.test(x.role)) visit(x.kids, false);
  };
  visit(doc, true);
  for (let i = 0; i < doc.length; i++) {
    let j = i + 1;
    while (doc[j]?.float) j++;
    if (j > i + 1 && doc[i].role === 'P' && doc[j]?.role === 'BlockQuote') goesBehind(doc, i, j);
  }
}

/** Heading levels without gaps, below the title. */
function setLevels(doc, title) {
  const open = [];
  const depths = new Map();
  let references = null;
  const isReferences = (x) => /^[\d.\s]*(references|bibliography|literature( cited)?)[.:]?$/i.test(textOf(x).trim());
  // natbib makes a chapter of the bibliography where a class of articles has \chapter, llncs: it holds none of the sections behind it
  const others = [];
  each(doc, (x) => { if (x.role === 'H' && x !== title && !isReferences(x)) others.push(x.heading.level); });
  const top = Math.min(...others);
  each(doc, (x) => {
    if (x.role !== 'H') return;
    if (x.heading.level < top && x !== title && others.length > 1 && isReferences(x)) x.heading = { ...x.heading, level: top };
    // the acknowledgements a class sets as paragraphs behind the references are no part of those
    if (x.heading.level < 4) references = isReferences(x) ? x : null;
    const { level } = (references || x).heading;
    while (open.length && open[open.length - 1] >= level) open.pop();
    open.push(level);
    depths.set(x, open.length);
  });
  // there are six levels: a book with parts needs the title's own for them
  const base = title && Math.max(0, maxOf(depths.values())) < 6 ? 1 : 0;
  for (const [x, depth] of depths) x.role = `H${Math.min(6, base + depth)}`;
  if (title) title.role = 'H1';
}

// ---- listings from files

const INPUT_CODE = /\\(lstinputlisting|verbatiminput|inputminted)\*?\s*(?:(\[(?:[^[\]{}]|\{(?:[^{}]|\{[^{}]*\})*\}|\[[^\]]*\])*\])\s*)?(?:\{([^{}]*)\})?\s*(?:\{([^{}]*)\})?/g;
/** What tcolorbox writes a listing to before it reads it. */
const WRITTEN_CODE = /\.(listing|highlight\.minted|pygtex)$/;

/** The lines of a file set as code, by \lstinputlisting or in a box of tcolorbox: Code, and the caption among the options a Caption. */
function markCodeFiles(doc, { source, record, titleIn }) {
  const names = new Set();
  const titles = [];
  for (const file of source.own()) {
    source.lines(file).forEach((line, n) => {
      if (!line.includes('input')) return;
      if (line.includes('\\tcb')) for (const [, name] of withoutComment(line).matchAll(/listing file\s*=\s*\{?([^,{}\]]+)/g)) names.add(name.trim().replace(/^\.\//, ''));
      for (const [, call, options, first, second] of withoutComment(line).matchAll(INPUT_CODE)) {
        names.add(((call === 'inputminted' ? second : first) || '').trim().replace(/^\.\//, ''));
        const title = source.lettersOf(option((options || '').slice(1, -1), 'caption') || '');
        if (title) titles.push({ file, line: n, title });
      }
    });
  }
  const isCode = (p) => source.namesOf(p.file).some((name) => WRITTEN_CODE.test(name) || names.has(name) || (name.startsWith('/') && names.has(name.split('/').pop())));
  // tcblisting shows what it has written, and also reads it as text: there each letter has a place of its own
  const isListed = (text) => {
    const pairs = text.slice(1).map((p, i) => [text[i], p]).filter(([, p]) => !p.space);
    return !pairs.length || 2 * pairs.filter(([a, b]) => a.place === b.place).length > pairs.length;
  };
  // LuaTeX tells only their lines: the code has the letters of the source, and what it prints stands beside it
  const typed = new Set(record.engine === 'pdftex' ? [] : source.own().flatMap((file) => source.lines(file)).map((l) => l.replace(/\s/g, '')).filter(Boolean));
  const isTyped = (text) => {
    const lines = new Map();
    for (const p of text) lines.set(p.place, (lines.get(p.place) || '') + p.text);
    return [...lines.values()].some((l) => typed.has(l.replace(/\s/g, '')));
  };
  const isPrinted = (x, text, siblings) => {
    if (record.engine === 'pdftex' || !text.every((p) => WRITTEN_CODE.test(source.files[p.file] || '')) || isTyped(text)) return false;
    const at = siblings.indexOf(x);
    return [-1, 1].some((d) => {
      for (let n = at + d; siblings[n]; n += d) {
        const other = textPieces(siblings[n]).filter((p) => p.text);
        if (!other.length || !other.every((p) => p.file === text[0].file)) return false;
        if (other.some((p) => p.place === text[0].place) && isTyped(other)) return true;
      }
      return false;
    });
  };
  // \verbatiminput reads its file by itself: its letters have the place of the call
  const calls = new Map();
  const isRead = (text) => {
    const [first] = text;
    // fancyvrb's BVerbatim sets its box when it has ended
    if (text.every((p) => MONOSPACED.test(record.fonts[p.font])) && source.isInBox(first)) return true;
    if (!text.every((p) => p.place === first.place && p.file === first.file && MONOSPACED.test(record.fonts[p.font]))) return false;
    const key = `${first.file} ${first.place}`;
    if (!calls.has(key)) calls.set(key, source.endsWithFile(first));
    return calls.get(key);
  };
  each(doc, (x, siblings) => {
    const isCell = (x.role === 'TD' || x.role === 'TH') && x.kids.every((y) => y.pieces);
    if ((x.role !== 'P' && !isCell) || x.isLabel || find(x.kids, (y) => y.role === 'Code')) return;
    const text = textPieces(x).filter((p) => p.text);
    if (!text.length) return;
    if ((text.every(isCode) && isListed(text) && !isPrinted(x, text, siblings)) || isRead(text)) {
      if (isCell) { x.kids = [element('P', [element('Code', x.kids)])]; return; }
      Object.assign(x, { kids: [element('Code', x.kids)], listing: `${text[0].file}` });
      return;
    }
    const known = titles.find((t) => !t.used && t.file === text[0].file && Math.abs(t.line - text[0].line) < 2);
    const caption = known && titleIn(x, known.title);
    if (!caption) return;
    known.used = true;
    siblings.splice(siblings.indexOf(x), textPieces(x).length ? 0 : 1, caption);
  });
  // the signs of fvextra where it broke the lines of such a file
  each(doc, (x, siblings) => {
    if (typeof x.listing !== 'string') return;
    for (let next; (next = siblings[siblings.indexOf(x) + 1])?.role === 'P' && next.kids.length && next.kids.every((k) => BROKEN.test(textOf(k).trim()));) {
      for (const p of piecesOf(next)) p.repeated = true;
      siblings.splice(siblings.indexOf(next), 1);
    }
  });
  // from the author's own command around \lstinputlisting
  each(doc, (x, siblings) => {
    if (x.role !== 'P' || x.listing || !/^listing\s*[\d.]+\s*[:.]/i.test(textOf(x))) return;
    const i = siblings.indexOf(x);
    if ([siblings[i - 1], siblings[i + 1]].some((y) => typeof y?.listing === 'string')) Object.assign(x, { role: 'Caption', caption: firstText(x).moment });
  });
}

// ---- figures

/** More characters than this inside a drawing that are not its own: it is the frame around them. Fewer do for a package's drawing. */
const FRAMED = 20;
const FRAMED_BY_PACKAGE = 0;
/** A line across the column: at most this high, and longer than this. */
const THIN = 3;
const ACROSS = 80;

/** Gives a drawing that was laid over a picture, as an arrow by a command of the author's, to that picture's figure. The words over it are told when the paper has been read. */
function joinOverlays(doc, builder) {
  const figures = [];
  each(doc, (x, siblings) => { if (x.role === 'Figure') figures.push({ x, siblings, pieces: piecesOf(x) }); });
  for (const { x, pieces } of figures) if (isMostlyPicture(pieces)) x.words = () => wordsOfDrawing(pieces, builder, true);
  const pictures = figures.flatMap(({ x, pieces }) => pieces.filter((p) => isImage(p) && p.box && p.stream?.page).map((p) => ({ x, box: p.box, page: p.stream.page })));
  if (!pictures.length) return;
  // letters put over a picture may be words of the figure for TeX: "(a)" there is the name of a part
  each(doc, (sect) => {
    if (sect.role !== 'Sect' || !sect.float) return;
    each(sect.kids, (x, siblings) => { if (x.role === 'P' && LETTERS_ON.test(textOf(x)) && !/^\(?[\p{L}\d]{1,3}\)/u.test(textOf(x))) figures.push({ x, siblings, pieces: piecesOf(x), float: sect.float }); });
  });
  for (const { x, siblings, pieces, float = x.float } of figures) {
    const isLetters = x.role === 'P';
    // \begin{picture} with nothing but letters draws nothing
    const boxes = pieces.map((p) => ({ p, box: p.box || (isText(p) && p.px !== undefined && [p.px, p.py, Math.max(p.px, p.px2), p.py + 0.7 * p.size]) })).filter((b) => b.box);
    const page = boxes[0]?.p.stream?.page;
    if (!page || x.described || (!isLetters && x.picture.kind !== 'drawing') || pieces.some(isImage)) continue;
    const box = boxAround(boxes.map((b) => b.box));
    const shared = (b, i) => Math.min(box[i + 2], b[i + 2]) - Math.max(box[i], b[i]);
    const isOn = (b) => [0, 1].every((i) => shared(b, i) > 0.6 * (box[i + 2] - box[i]) || (box[i + 2] - box[i] < THIN && shared(b, i) >= 0));
    // a picture enlarged by the spy of TikZ reaches far beyond its window, into the next float
    const own = pictures.filter((p) => p.page === page && (!float || !p.x.float || p.x.float === float));
    // the letters of the parts, "a" and "b" of a \begin{picture}(0,0) before the pictures they are laid over, are no picture
    const areNames = !isLetters && !!float && pieces.every(isText) && wordsApart(pieces, builder).every((w) => /^\(?\p{L}\)?$/u.test(w));
    const picture = own.find((p) => isOn(p.box)) || (areNames ? own.find((p) => p.x.float === float) : null);
    if (!picture) continue;
    // part 1 and part 2 are a and b
    if (!areNames) (picture.x.labels ??= []).push(() => (isLetters ? x.kids.flatMap((k) => (k.alt ? [k.alt] : wordsApart(piecesOf(k), builder))) : wordsApart(pieces, builder)));
    picture.x.kids.push(leaf(pieces));
    remove(siblings, x);
    if (x.float) remove(x.float.figures, x);
  }
}

/** Whether pieces are pictures that were put in, and no more around them than labels, as overpic sets them: not a drawing with small pictures in it. */
function isMostlyPicture(pieces) {
  const boxes = pieces.filter((p) => isImage(p) && p.box).map((p) => p.box);
  if (!boxes.length || !pieces.some(isText)) return false;
  const all = boxAround([...boxes, ...pieces.filter((p) => !isImage(p) && (p.box || p.px !== undefined)).map((p) => p.box || [p.px, p.py, Math.max(p.px, p.px2), p.py + p.size])]);
  const area = ([x0, y0, x1, y1]) => (x1 - x0) * (y1 - y0);
  return Math.max(...boxes.map(area)) > 0.5 * area(all);
}

/** Single letters and short names, as \put sets them over a picture. */
const LETTERS_ON = /^\S{1,8}(\s+\S{1,8}){0,15}$/;

/** Makes the drawings that are only a frame or ground behind words, as tcolorbox draws them, decoration. */
function dropFrames(doc, placed) {
  const drawings = [];
  const own = new Set();
  each(doc, (x, siblings) => {
    if (x.role !== 'Figure') return;
    const pieces = piecesOf(x);
    for (const p of pieces) own.add(p);
    if (!x.described && x.picture.kind === 'drawing' && !pieces.some((p) => (p.kind === 'G' && /[\p{L}\p{N}]/u.test(p.text || '')) || isImage(p))) drawings.push({ x, siblings, pieces });
  });
  if (!drawings.length) return;
  const words = Map.groupBy(placed.pieces.filter((p) => isText(p) && p.stream?.page && p.x !== undefined && !own.has(p)), (p) => p.stream.page);
  for (const { x, siblings, pieces } of drawings) {
    const boxes = pieces.filter((p) => p.box);
    const [x0, y0, x1, y1] = [minOf(boxes.map((p) => p.box[0])), minOf(boxes.map((p) => p.box[1])), maxOf(boxes.map((p) => p.box[2])), maxOf(boxes.map((p) => p.box[3]))];
    const page = boxes[0]?.stream?.page;
    let inside = 0;
    // a line across the column parts what is above and below it
    const isLine = !x.float && y1 - y0 < THIN && x1 - x0 > ACROSS;
    if (!isLine && !words.get(page)?.some((p) => p.px > x0 && p.px2 < x1 && p.py > y0 && p.py + p.size / 2 < y1 && ++inside > (x.picture.typed ? FRAMED : FRAMED_BY_PACKAGE))) continue;
    for (const p of pieces) p.running = true;
    remove(siblings, x);
    if (x.float) remove(x.float.figures, x);
  }
  const empty = [];
  each(doc, (x, siblings) => { if (x.role === 'P' && !x.kids.length) empty.push([siblings, x]); });
  for (const [siblings, x] of empty) remove(siblings, x);
}

/**
 * A figure that is nothing but words in a box, as a prompt is shown: its words
 * stay words, and the box itself says that a figure begins, or they would be
 * heard as a part of the text around it.
 */
function signBoxes(doc, placed) {
  const sects = [];
  each(doc, (x) => { if (x.role === 'Sect' && /figure/i.test(x.float?.name || '') && x.float.captions.length && !find(x.kids, (y) => /^(Figure|Table|Code|Sect)$/.test(y.role))) sects.push(x); });
  if (!sects.length) return;
  const drawn = Map.groupBy(placed.pieces.filter((p) => !isText(p) && !isImage(p) && p.box && p.stream?.page), (p) => p.stream.page);
  for (const x of sects) {
    const { float } = x;
    // a caption above says so by itself
    if (x.kids[0].role === 'Caption') continue;
    const words = x.kids.filter((k) => k.role !== 'Caption').flatMap(piecesOf).filter((p) => isText(p) && p.px !== undefined && p.text && p.stream?.page);
    const page = words[0]?.stream.page;
    if (!page || words.some((p) => p.stream.page !== page)) continue;
    const box = boxAround(words.map((p) => [Math.min(p.px, p.px2), p.py, Math.max(p.px, p.px2), p.py + 0.5 * p.size]));
    const pieces = (drawn.get(page) || []).filter((p) => p.moment >= float.node.from && p.moment <= float.node.to);
    const around = pieces.length ? boxAround(pieces.map((p) => p.box)) : box;
    if (!around.every((v, i) => (i < 2 ? v < box[i] - 0.5 : v > box[i] + 0.5))) continue;
    for (const p of pieces) p.running = false;
    const figure = block('Figure', [leaf(pieces)], { float, picture: { typed: false, kind: 'drawing' }, isBox: true });
    x.kids.unshift(figure);
    float.figures.push(figure);
  }
}

/** A drawing in the text, as \tikz makes without an environment, belongs to no element: says so, unless it only stands behind or below words. */
function noteDrawings(doc, placed, builder) {
  const own = new Set();
  each(doc, (x) => { if (x.role === 'Figure' || x.role === 'Formula' || x.alt) for (const p of piecesOf(x)) own.add(p); });
  const drawings = [];
  let last = null;
  for (const p of placed.pieces) {
    // a sign in the head of the page is set by the output routine, a float's drawing before it
    if (!p.stream?.page || p.running || own.has(p) || p.kind !== 'W' || !p.box || isImage(p) || inOutput(builder.tree.at[p.moment])) { if (isText(p)) last = null; continue; }
    if (last?.page !== p.stream.page) drawings.push(last = { page: p.stream.page, first: p, box: [...p.box] });
    last.box = [0, 1, 2, 3].map((i) => (i < 2 ? Math.min : Math.max)(last.box[i], p.box[i]));
  }
  if (!drawings.length) return;
  const words = Map.groupBy(placed.pieces.filter((p) => isText(p) && p.stream?.page && p.px !== undefined && p.text), (p) => p.stream.page);
  for (const { page, first, box: [x0, y0, x1, y1] } of drawings) {
    const [wide, high] = [x1 - x0, y1 - y0];
    // too small to be seen, or a line across the column
    if (Math.max(wide, high) < 3 || (high < THIN && wide > ACROSS)) continue;
    const near = (p) => p.px2 > x0 && p.px < x1 && p.py < y1 + 0.4 * p.size && p.py + 0.7 * p.size > y0 - 0.4 * p.size;
    if (!words.get(page)?.some(near)) builder.noteDrawn(builder.event(first.moment));
  }
}

const NUMBERED_CAPTION = /^(fig|abb|table|tab|scheme|algorithm|listing|image)/i;

/** The caption of a figure and the figures under the same one, in a float that may hold several numbered captions. */
function captionOf(x, sect, placed) {
  const { float } = x;
  if (!float) return { caption: '', siblings: [x] };
  const figures = float.figures.filter((y) => placed.has(y));
  // a part may be made after one that is read before it
  const read = new Map();
  if (sect) each([sect], (y) => read.set(y, read.size));
  if (figures.every((y) => read.has(y))) figures.sort((a, b) => read.get(a) - read.get(b));
  const texts = new Map(float.captions.map((c) => [c, textOf(c)]));
  const all = float.captions.filter((c) => NUMBERED_CAPTION.test(texts.get(c)));
  // \captionof{table} above pictures that have a caption of their own: a picture is none of the table's
  const own = all.filter((c) => !/^tab/i.test(texts.get(c)));
  // an algorithm in lines, with the plot of \captionof{figure} beside it
  const inLines = (c) => /^(algorithm|listing)/i.test(texts.get(c)) && !!sect && !!find([sect], (y) => { const k = y.kids?.[y.kids.indexOf(c) + 1]; return y.kids?.includes(c) && !!k?.role && !/^(Figure|Caption)$/.test(k.role); });
  const numbered = own.length && own.length < all.length && sect && find([sect], (y) => y.role === 'Table') ? own : all.some((c) => /^(fig|abb)/i.test(texts.get(c))) ? all.filter((c) => !inLines(c)) : all;
  if (numbered.length < 2 || !sect) return { caption: texts.get(numbered[0] || float.captions[0]) || '', siblings: figures };
  const order = [];
  each([sect], (y) => { if (figures.includes(y) || numbered.includes(y)) order.push(y); });
  // a table and a picture beside each other, each with its own: the first is that of the first, above them or below
  const things = [];
  each([sect], (y) => { if (figures.includes(y) || y.role === 'Table') things.push(y); });
  if (things.length > figures.length && things.length === numbered.length) return { caption: texts.get(order.filter((y) => numbered.includes(y))[things.indexOf(x)]) || '', siblings: [x] };
  const above = numbered.includes(order[0]);
  const mine = (y) => {
    const i = order.indexOf(y);
    const isCaption = (z) => numbered.includes(z);
    return above ? order.slice(0, i).findLast(isCaption) : order.slice(i).find(isCaption) || order.findLast(isCaption);
  };
  const caption = mine(x);
  return { caption: texts.get(caption) || '', siblings: figures.filter((y) => mine(y) === caption) };
}

/** The place of all that is drawn or set of an element, on the one page it stands on; or null. */
function placeOnPage(x) {
  const pieces = piecesOf(x).filter((p) => p.stream?.page && !p.running && (p.box || (isText(p) && p.px !== undefined && p.text)));
  if (!pieces.length || pieces.some((p) => p.stream.page !== pieces[0].stream.page)) return null;
  return { page: pieces[0].stream.page, box: boxAround(pieces.map((p) => p.box || [Math.min(p.px, p.px2), p.py, Math.max(p.px, p.px2), p.py + 0.7 * p.size])) };
}

/**
 * Puts the caption of a table before it where the author set it below, and so the name of each
 * of its parts, (a) In spring: who hears a table wants to know which, and who has just heard one
 * name takes the next for that of what follows. Only where each table has its own; the page stays as it is.
 */
function captionsBeforeTables(doc) {
  each(doc, (x) => {
    if (x.role !== 'Sect' || !x.float || !x.kids) return;
    const kids = x.kids.filter((k) => !k.pieces);
    const tables = kids.filter((k) => k.role === 'Table');
    const captions = kids.filter((k) => k.role === 'Caption');
    if (!tables.length || kids.some((k) => k.role === 'Figure')) return;
    const isPart = (k) => /^\s*\(?[a-z1-9]\)/.test(textOf(k));
    const before = (caption, table) => { x.kids.splice(x.kids.indexOf(caption), 1); x.kids.splice(x.kids.indexOf(table), 0, caption); };
    const [parts, whole] = [captions.filter(isPart), captions.filter((k) => !isPart(k))];
    // of what stands below a table the caption is the first
    const below = (list) => tables.map((t, i) => { const next = tables[i + 1]; const from = kids.indexOf(t) + 1; const own = kids.slice(from, next ? kids.indexOf(next) : undefined).filter((k) => list.includes(k)); return own.length === 1 ? own[0] : null; });
    const under = parts.length === tables.length && tables.length > 1 ? below(parts) : [];
    if (under.length && under.every(Boolean)) under.forEach((c, i) => before(c, tables[i]));
    // a figure or a listing keeps its order
    const own = whole.filter((k) => !/^\s*(?:fig|abb|alg|list)/i.test(textOf(k)));
    if (own.length !== whole.length || !own.length) return;
    const first = [...parts.filter((k) => under.includes(k)), tables[0]].sort((a, b) => x.kids.indexOf(a) - x.kids.indexOf(b))[0];
    if (own.length === 1 && (tables.length === 1 || under.length) && x.kids.indexOf(own[0]) > x.kids.indexOf(tables.at(-1))) before(own[0], first);
    else if (own.length === tables.length && tables.length > 1) { const each = below(own); if (each.every(Boolean)) each.forEach((c, i) => before(c, tables[i])); }
  });
}

/** Tells the raised signs in a table, its caption and what stands below it in words, † as "dagger", as those are that are typed as formulas: the mark at a number and that of its note are one. */
function tellSignsAtTables(doc) {
  const WORDS = { '†': 'dagger', '‡': 'double dagger', '∗': 'star', '⋆': 'star' };
  const isSign = (p) => isText(p) && !!WORDS[p.text];
  const visit = (x) => {
    // $^{*}$ beside $^{**}$, "star star"
    const [, mark] = (x.role === 'Formula' && !x.display && /^superscript (star|dagger|double dagger)$/.exec(x.alt || '')) || [];
    if (mark) { x.alt = mark; if (x.tree) x.tree.said = mark; }
    if (!x.kids || /^(?:Formula|Reference|Lbl|Code|Figure|Link|Note|Span)$/.test(x.role)) return;
    x.kids.forEach(visit);
    x.kids = x.kids.flatMap((k) => {
      if (!k.pieces?.some(isSign)) return [k];
      const out = [];
      for (const p of k.pieces) {
        const last = out.at(-1);
        if (last && last.is === isSign(p)) last.pieces.push(p); else out.push({ is: isSign(p), pieces: [p] });
      }
      return out.map(({ is, pieces }) => (is ? element('Span', [leaf(pieces)], { alt: pieces.map((p) => WORDS[p.text]).join(' '), language: 'en-US', isShown: true }) : leaf(pieces)));
    });
  };
  each(doc, (x) => { if (x.role === 'Sect' && x.float && x.kids?.some((k) => k.role === 'Table')) x.kids.forEach(visit); });
}

/**
 * Puts each picture of a float before the caption that stands below it on the
 * page, where several numbered ones do: pictures side by side in one row and
 * their captions in the next are typed one row after the other. Nothing is
 * moved unless every picture has its caption and every caption its picture.
 */
function pairCaptions(doc) {
  captionsBeforeTables(doc);
  each(doc, (x) => {
    if (x.role !== 'Sect' || !x.float || x.kids.length < 4) return;
    const isNumbered = (k) => k.role === 'Caption' && NUMBERED_CAPTION.test(textOf(k));
    const captions = x.kids.filter(isNumbered);
    const figures = x.kids.filter((k) => k.role === 'Figure');
    if (captions.length < 2 || figures.length < captions.length || !figures.includes(x.kids[0]) || captions.some((c) => !/^\s*(?:fig|abb)/i.test(textOf(c)))) return;
    const places = new Map([...captions, ...figures].map((y) => [y, placeOnPage(y)]));
    if ([...places.values()].some((p) => !p || p.page !== places.get(captions[0]).page)) return;
    const below = (figure) => {
      const { box: [x0, y0, x1] } = places.get(figure);
      const under = captions.filter((c) => { const { box: [a, , b, top] } = places.get(c); return top < y0 + 6 && Math.min(b, x1) - Math.max(a, x0) > 0.5 * Math.min(b - a, x1 - x0); });
      return under.sort((a, b) => places.get(b).box[3] - places.get(a).box[3])[0];
    };
    const groups = new Map(captions.map((c) => [c, []]));
    let group = null;
    for (const k of x.kids) {
      if (groups.has(k)) { group = null; continue; }
      // what stands behind a picture goes with it, the name of a part
      if (k.role === 'Figure') group = groups.get(below(k));
      if (!group) return;
      group.push(k);
    }
    if ([...groups.values()].some((g) => !g.length)) return;
    replace(x.kids, 0, x.kids.length, [...groups].flatMap(([caption, g]) => [...g, caption]));
  });
}

/** Marks what stands in a box that TeX has moved, as a figure: it is read where it was typed. */
function tellBoxesAfloat(doc, { source, tree }) {
  const known = new Map();
  for (const x of doc) {
    for (let n = tree.at[firstText(x)?.moment]; n && !x.isAfloat; n = n.up) {
      if (n.kind !== 'V' || !n.text || n.text === 'document') continue;
      if (!known.has(n)) known.set(n, source.isBoxAfloat(n));
      if (known.get(n)) x.isAfloat = true;
    }
  }
}

/** What a small picture in a line says by itself: the sign of ORCID or of a letter beside an author, or where its link leads; the badge of a licence also in a line of its own; or null. */
function nameIcon({ block: apart, float, picture, kids }) {
  if (float) return null;
  const target = piecesOf({ kids }).find((p) => p.under)?.under.target || '';
  const about = `${picture.graphic || ''} ${target}`;
  // the badge of a licence, as ACM's class sets it
  const licence = /(?:doclicense-CC-|creativecommons\.org\/(?:licenses|publicdomain)\/)([a-z]+(?:-(?:nc|nd|sa))*)/i.exec(about)?.[1];
  if (licence) return `Creative Commons ${/^zero$/i.test(licence) ? 'Zero' : licence.toUpperCase()}`;
  if (apart) return null;
  if (/orcid/i.test(about)) return 'ORCID';
  if (/mailto:|e-?mail|envelope/i.test(about)) return 'E-mail';
  return /^\(?https?:\/\/(?:www\.)?([^/)\s]+)/.exec(target)?.[1] || null;
}

/**
 * The author's descriptions of a float, for its pictures or tables `list` in
 * order: element -> { words, first }, `first` being the one of a group with
 * one description that carries it.
 */
function describedIn(float, list, kind) {
  const said = float?.descriptions || [];
  const out = new Map();
  if (!said.length) return out;
  const parts = said.filter((d) => !d.isWhole);
  if (kind === 'pictures' && parts.length < said.length && parts.every((d) => d.from !== undefined)) {
    const whole = said.filter((d) => d.isWhole).map((d) => d.words).join(' ');
    for (const { words, from, pictures } of parts) { const group = list.slice(from, from + pictures); for (const x of group) out.set(x, { words, first: group[0] }); }
    const first = out.get(list[0]);
    if (first) out.set(list[0], { words: `${whole} ${first.words}`, first: list[0] }); else if (list.length) out.set(list[0], { words: whole, first: list[0] });
    return out;
  }
  const counts = said.map((d) => d[kind]);
  const counted = counts.reduce((a, b) => a + b, 0);
  // pictures that do not stand in the source as such: one each, or all together
  const sizes = counted === list.length && counts.every(Boolean) ? counts : said.length === list.length ? said.map(() => 1) : null;
  let i = 0;
  if (sizes) said.forEach(({ words }, n) => { const group = list.slice(i, i += sizes[n]); for (const x of group) out.set(x, { words, first: group[0] }); });
  else { const words = said.map((d) => d.words).join(' '); for (const x of list) out.set(x, { words, first: list[0] }); }
  return out;
}

/** Keys of one name that look different would be told as the same: they are pictures the author has to describe. */
function partKeys(doc) {
  const keys = new Map();
  each(doc, (x) => { if (x.key?.nth) keys.set(x.alt, [...(keys.get(x.alt) || []), x]); });
  for (const list of keys.values()) {
    if (list.every((x) => lookAlike(piecesOf(list[0]), piecesOf(x)))) continue;
    for (const x of list) Object.assign(x, { role: 'Figure', alt: undefined, described: null, float: null, picture: { typed: false, kind: 'drawing', graphic: null, ...x.key } });
  }
}

/** How a caption names its figure: "Figure 3"; or null. */
const labelOf = (caption) => /^\s*([\p{L}.]{1,60}\s*[\w.]{0,60}\d[\w.]{0,60}?)[.:]?(\s|$)/u.exec(caption)?.[1] || null;

/** What a dot typed as a formula is where dots differ by their colour. */
const DOTS = { bullet: 'circle', circle: 'open circle' };
/**
 * Signs in a table, read together with its legend and its caption (the float).
 * A mark the reader would otherwise drop — a lone drawn shape in a cell, as the
 * "not formally defined" circle of a comparison table — is named by its look, the
 * same name the legend gives it. And where the SAME sign stands in the float in
 * two or more colours (a green check mark for full, an orange one for "somewhat"),
 * each says its colour in front, in the cells and in the legend alike, so that a
 * listener is not told that what is fully there is only "somewhat". A sign of one
 * colour says none: a reader is not told a colour that distinguishes nothing.
 */
function signsInTables(doc) {
  const floats = [];
  const collect = (list) => {
    for (const x of list) {
      if (x.pieces) continue;
      if (x.role === 'Sect' && find(x.kids, (y) => y.role === 'Table')) floats.push(x);
      else collect(x.kids);
    }
  };
  collect(doc);
  for (const sect of floats) {
    const signs = [];
    const gather = (list, parent, inTable) => {
      for (const x of list) {
        // $\bullet$ and $\circ$ typed as formulas
        const dot = x.role === 'Formula' && !x.display && DOTS[x.alt];
        if (dot) { signs.push({ name: dot, colour: signColour(piecesOf(x)), dot: { parent, x } }); continue; }
        if (x.pieces) {
          for (const p of x.pieces) {
            if (!isText(p) || p.signed) continue;
            const name = signWord(p.text);
            if (name) signs.push({ name, colour: signColour([p]), glyph: { parent, leaf: x, piece: p } });
          }
          continue;
        }
        const here = inTable || x.role === 'Table';
        if (here && x.role === 'Figure' && !x.described && !x.sign && x.picture?.kind === 'drawing') {
          const nm = loneShapeName(piecesOf(x));
          if (nm) { signs.push({ name: nm, colour: signColour(piecesOf(x)), fig: x }); continue; }
        }
        if (x.role === 'Span' && x.key) {
          const nm = loneShapeName(piecesOf(x));
          if (nm) { signs.push({ name: nm, colour: signColour(piecesOf(x)), span: x }); continue; }
        }
        gather(x.kids, x, here);
      }
    };
    gather(sect.kids, sect, false);
    const colours = new Map();
    for (const s of signs) { if (!colours.has(s.name)) colours.set(s.name, new Set()); if (s.colour) colours.get(s.name).add(s.colour); }
    const perLeaf = new Map();
    const areDotsColoured = (colours.get('circle')?.size || 0) > 1 && signs.some((s) => s.dot);
    for (const s of signs) {
      const full = colours.get(s.name).size >= 2 && s.colour ? `${s.colour} ${s.name}` : s.name;
      if (s.span && s.name.endsWith('arrow')) s.span.alt = full;
      if (s.dot && areDotsColoured) s.dot.parent.kids.splice(s.dot.parent.kids.indexOf(s.dot.x), 1, element('Span', [leaf(piecesOf(s.dot.x))], { alt: full, language: 'en-US', isShown: true }));
      // a key keeps the name the text calls it by, "red square"; the same sign in a cell is called so too
      if (s.fig) s.fig.sign = signs.find((y) => y.span && y.name === s.name && y.colour === s.colour)?.span.alt || full;
      else if (s.glyph && full !== s.name) {
        if (!perLeaf.has(s.glyph.leaf)) perLeaf.set(s.glyph.leaf, { parent: s.glyph.parent, wraps: new Map() });
        perLeaf.get(s.glyph.leaf).wraps.set(s.glyph.piece, full);
      }
    }
    for (const [lf, { parent, wraps }] of perLeaf) {
      const out = [];
      let run = [];
      const flush = () => { if (run.length) out.push({ pieces: run }); run = []; };
      for (const p of lf.pieces) {
        if (wraps.has(p)) { p.signed = true; flush(); out.push(element('Span', [leaf([p])], { alt: wraps.get(p), language: 'en-US' })); }
        else run.push(p);
      }
      flush();
      const i = parent.kids.indexOf(lf);
      if (i >= 0) parent.kids.splice(i, 1, ...out);
    }
  }
}

/**
 * One description for a figure of several pictures, typed above it or for one
 * of its pictures, which have no names of their own: they become one Figure,
 * heard once. What stands apart, by the name of a part or on another page,
 * stays so and leads to the first one.
 */
function joinPictures(doc) {
  const parents = new Map();
  each(doc, (x, siblings) => { if (x.role === 'Figure' && x.float) parents.set(x, siblings); });
  const pageOf = (x) => piecesOf(x).find((p) => p.stream?.page)?.stream.page;
  const isBlank = (k) => !!k.pieces && !k.pieces.some((p) => p.kind !== 'S');
  for (const float of new Set([...parents.keys()].map((x) => x.float))) {
    const figures = float.figures.filter((x) => parents.has(x) && !x.sign);
    if (!figures.length) continue;
    const isBeside = (x, y) => {
      const list = parents.get(x);
      return parents.get(y) === list && list.slice(list.indexOf(x) + 1, list.indexOf(y)).every((k) => figures.includes(k) || isBlank(k));
    };
    const said = figures.filter((x) => x.described);
    const isUnnamed = figures.slice(1).every((y) => isBeside(figures[0], y));
    if (!float.whole && !(isUnnamed && said.length === 1 && figures.length > 1 && !float.descriptions.length)) continue;
    const [first, ...others] = figures;
    if (float.whole) first.described = [float.whole, first.described].filter(Boolean).join(' ');
    else Object.assign(first, { described: said[0].described });
    for (const x of others) {
      if (x.described && x !== said[0]) continue;
      if (x.described && float.whole) continue;
      if (!isBeside(first, x) || pageOf(x) !== pageOf(first)) { if (!x.described) x.follows = first; continue; }
      first.kids.push(...x.kids);
      parents.get(x).splice(parents.get(x).indexOf(x), 1);
      float.figures.splice(float.figures.indexOf(x), 1);
    }
  }
}

/** The figures of several pictures that one comment above their \begin could describe, by a number: [{ group, label, caption, event, parts }]; each of the entries in `missing` gets its own. */
function groupFigures(missing, source) {
  const groups = [];
  for (const [float, entries] of Map.groupBy(missing.filter((x) => x.parts > 1 && x.element.float), (x) => x.element.float)) {
    const event = float.node?.event;
    const [{ label, caption, parts }] = entries;
    // two figures with numbers of their own in one float are no one figure
    if (!event || parts !== float.figures.length || !/\\begin\s*\{/.test(withoutComment(source.lines(event.file)[event.line] || ''))) continue;
    const group = groups.push({ group: groups.length + 1, label, caption, event, parts });
    for (const x of entries) x.group = group;
  }
  return groups;
}

/** Whether of a drawing with several labels neither a line from one to another, an axis nor a plot is told. */
const isBarelyTold = (words) => /how they belong together|(?:^|; )(?:not told: |the )labels\b.*not told|not told: labels/.test(words) && !/(?:^|; |: )(?:dashed |dotted |two-way )*(?:arrow|line) (?:from|through) |(?:^|; |: )(?:[xyz] axis|tree|panel \d+)\b|between the labels/.test(words);

/** The names of tables above a caption. */
const OF_TABLES = /^(?:table|tab\.|tabelle|tableau|tabla|cuadro|tabela|tabella)(?!\p{L})/iu;
/** Gives every figure its text: the author's, what a sign is or where a small picture leads, or that there is none. Returns those without, and the names given; `inFormulas`: those that formulas tell. */
function describeFigures(doc, inFormulas, builder) {
  const missing = [];
  let described = 0;
  const named = new Map();
  // some were dropped since the float was read
  const placed = new Set();
  const sects = new Map();
  const descriptions = new Map();
  each(doc, (x) => { placed.add(x); if (x.role === 'Sect' && x.float) sects.set(x.float, x); });
  each(doc, (x) => {
    if (x.role !== 'Figure') return;
    const { float } = x;
    const { caption, siblings } = captionOf(x, sects.get(float), placed);
    const label = labelOf(caption);
    const parts = siblings.length;
    const part = siblings.indexOf(x) + 1;
    if (float && !descriptions.has(float)) descriptions.set(float, describedIn(float, float.figures.filter((y) => placed.has(y)), 'pictures'));
    const theirs = descriptions.get(float)?.get(x);
    const said = x.described || theirs ? null : x.sign || nameIcon(x);
    if (said) {
      named.set(said, (named.get(said) || 0) + 1);
      x.alt = said;
      return;
    }
    const called = `${(label || 'Figure').replace(/^(\p{L}{3,})(?=\d)/u, '$1 ')}${parts > 1 ? `, part ${part} of ${parts}` : ''}`;
    if (x.described || theirs || x.follows) {
      described++;
      const carrier = theirs?.first || x.follows;
      const first = siblings.indexOf(carrier) + 1;
      x.alt = x.described || (x === theirs?.first ? theirs.words : `${called}: see the description of ${first ? `part ${first}` : labelOf(captionOf(carrier, sects.get(float), placed).caption) || 'the figure before it'}`);
      return;
    }
    if (x.isBox) { x.alt = `${called}: boxed text`; return; }
    const over = [...new Set((x.labels || []).flatMap((tell) => tell()))];
    const isPutIn = x.words === undefined && x.picture?.kind === 'includegraphics';
    const words = [x.words?.() ?? (!over.length && x.picture?.kind === 'drawing' ? wordsOfDrawing(piecesOf(x), builder) : isPutIn ? piecesOf(x).filter(isImage).map((p) => builder.wordsOfGraphic?.(p)).filter(Boolean).join('; ') : ''), over.length ? `the label${over.length > 1 ? 's' : ''} ${over.join(', ')}` : ''].filter(Boolean).join('; ');
    x.alt = x.named ? `${x.named} (its name in the source, no description by the author yet)` : `${called}: ${words ? `${x.words === undefined && !over.length && !isPutIn ? 'drawing' : 'picture'} with ${words}; ` : ''}no description by the author yet`;
    // what is written in a picture that was put in has marks at the words no language translates
    x.marked = x.alt;
    x.alt = x.alt.replaceAll(OWN, '');
    x.isUndescribed = true;
    if (isBarelyTold(words)) builder.notes.push({ kind: 'advice', same: 'barely', name: label, element: x, event: x.picture?.event, text: `${label || 'A drawing'} is told by little more than its labels: what leads where and what belongs together is not sure enough to be told. Describe it, and a listener hears your words instead` });
    if (isPutIn && parts === 1 && OF_TABLES.test(label || '') && !find(sects.get(float)?.kids || [], (y) => y.role === 'Table')) builder.notes.push({ kind: 'table', same: 'pictured', name: label, element: x, event: x.picture.event, text: `${label} is a picture, so nobody can go through its rows and columns with a screen reader` });
    if (x.again?.isUndescribed) return;
    missing.push({ element: x, label, part, parts, caption: caption ? (label && caption.startsWith(label) ? caption.slice(label.length).replace(/^[\s.:]+/, '') : caption) : null });
  });
  for (const x of inFormulas) {
    if (x.described) described++;
    else if (x.sign) named.set(x.sign, (named.get(x.sign) || 0) + 1);
    else missing.push({ element: x, label: null, part: 1, parts: 1, caption: null });
  }
  const at = (x) => piecesOf(x.element)[0]?.order ?? Infinity;
  if (inFormulas.length) missing.sort((a, b) => at(a) - at(b));
  const asked = askedOnce(missing);
  return { missing: asked, groups: groupFigures(asked, builder.source), described, named };
}

/**
 * Figures without a description, those one of the author's commands draws again
 * and again as one: it is asked about where it is defined (DrawnCalls reads the
 * answer there). Not when its arguments differ, and with them what it draws.
 */
function askedOnce(missing) {
  const by = ({ element: x }) => { const [first] = x.picture.commands || []; return first?.isAskable ? first : null; };
  const all = Map.groupBy(missing.filter(by), (x) => `${by(x).file} ${by(x).line} ${by(x).name}`);
  return missing.flatMap((x) => {
    const command = by(x);
    const list = command && all.get(`${command.file} ${command.line} ${command.name}`);
    if (!list || list.length < 2 || new Set(list.map((y) => by(y).args)).size > 1) return [x];
    return list[0] === x ? [{ element: x.element, label: null, part: 1, parts: 1, caption: null, command, times: list.length, inFormula: list.some((y) => y.element.picture.commands.inFormula) }] : [];
  });
}

const firstLeaf = (x) => (x.pieces ? (x.pieces.some(isText) ? x : null) : x.kids.map(firstLeaf).find(Boolean));

/**
 * Keeps the author's description of a table or a listing beside it, never in
 * place of it: a table's as its summary, any other as words of their own
 * before the first content that is no caption.
 */
function describeOthers(doc) {
  each(doc, (x) => {
    if (!x.float?.descriptions.length || find([x], (y) => y.role === 'Figure')) return;
    const list = [];
    each(x.kids, (y) => { if (y.role === 'Table') list.push(y); });
    for (const [table, { words, first }] of describedIn(x.float, list, 'tables')) if (table === first) table.summary = words;
    if (list.length) return;
    const words = x.float.descriptions.map((d) => d.words).join(' ');
    const before = (list) => list.some((y, i) => {
      if (y.role === 'Caption') return false;
      if (!y.pieces && !/^(Code|L)$/.test(y.role)) return before(y.kids);
      const first = firstLeaf(y);
      if (!first) return false;
      first.aside = leaf([]);
      const span = element('Span', [first.aside], { alt: words });
      list.splice(i, 0, y.role === 'L' ? block('P', [span]) : span);
      return true;
    });
    before(x.kids);
  });
}

// ---- links

/** Where a link leads, as written in the file. */
const targetOf = (pdf, annotation) => {
  const action = pdf.get(annotation.get('A'));
  const target = action ? action.get('D') || action.get('URI') : annotation.get('Dest');
  return target ? serialise(pdf.get(target)).toString('latin1') : '';
};

/** What hyperref adds on each side of a link's words. */
const LINK_MARGIN = 1;
/** Without its place in the source a link's area tells what is in it, and the index of a formula in the line above may hang into it: that is off the link's line, and made with nothing on it. */
function onItsLine(inside) {
  const lines = [...Map.groupBy(inside, (p) => Math.round(p.py)).values()];
  if (lines.length < 2) return inside;
  const line = lines.reduce((a, b) => (b.length > a.length || (b.length === a.length && b[0].size > a[0].size) ? b : a));
  const made = new Set(line.map((p) => p.moment));
  return inside.filter((p) => Math.abs(p.py - line[0].py) < 0.1 * line[0].size || made.has(p.moment));
}

/** The link annotations of the pages, each set as `link` on the characters under it, or on what is drawn there where no characters are. */
function findLinks(pdf, pages, streams, { links: typed, events }) {
  const links = [];
  const own = new Map(typed.filter((x) => x.object).map((x) => [x.object, x]));
  for (const page of pages) {
    const text = streams.filter((s) => s.page === page).flatMap((s) => s.pieces.filter((p) => p.kind === 'G' && p.x !== undefined));
    // where the middle of each is: a page has a hundred links, and asks for each
    const middles = text.map((p) => (p.turned ? null : [(p.px + p.px2) / 2, p.py + 0.2 * p.size]));
    const drawn = streams.filter((s) => s.page === page).flatMap((s) => s.pieces.filter((p) => p.kind !== 'G' && p.box).map((piece) => ({ piece, box: piece.box })));
    for (const ref of pdf.get(page.dict.get('Annots')) || []) {
      const annotation = pdf.get(ref);
      if (!(annotation instanceof Map) || annotation.get('Subtype')?.name !== 'Link') continue;
      const [a, b, c, d] = pdf.get(annotation.get('Rect')).map((v) => pdf.get(v));
      const [x0, x1, y0, y1] = [Math.min(a, c), Math.max(a, c), Math.min(b, d), Math.max(b, d)];
      const link = { ref, annotation, page, area: [x0, x1, y0, y1], middle: (y0 + y1) / 2, target: targetOf(pdf, annotation), typed: own.get(ref.num) };
      links.push(link);
      // pdfTeX lets a link that goes on over the page run over the float at the head of the next one
      // letters of a formula are set at its end
      const isOf = (p, x) => (p.moment >= x.from && p.moment <= x.to) || (p.moment > x.to && p.file && p.file === events[x.to]?.file && p.line === events[x.to].line);
      const isOther = (p) => typed.length > 0 && p.moment >= 0 && !(link.typed ? [link.typed] : typed).some((x) => isOf(p, x));
      // signs in large sizes hang down from the line above; turned by a quarter, a sign has no width here
      const isWithin = (p, i) => {
        if (middles[i]) { const [x, y] = middles[i]; return x >= x0 && x <= x1 && y > y0 && y < y1; }
        // in a table on its side a line goes up or down the page
        const [[ux, uy], wide] = [p.turned, p.x2 - p.x];
        const lifted = [p.px - 0.2 * p.size * uy, p.py + 0.2 * p.size * ux];
        const [from, to] = [0, wide].map((d) => [lifted[0] + d * ux, lifted[1] + d * uy]);
        const isUp = Math.abs(uy) > Math.abs(ux);
        const [low, high, side] = isUp ? [y0, y1, from[0] >= x0 && from[0] <= x1] : [x0, x1, from[1] >= y0 && from[1] <= y1];
        const [a, b] = [from, to].map((q) => q[isUp ? 1 : 0]);
        return side && Math.min(Math.max(a, b), high - LINK_MARGIN) - Math.max(Math.min(a, b), low + LINK_MARGIN) > 0.5 * Math.abs(b - a) - 0.01;
      };
      const within = text.filter((p, i) => isWithin(p, i) && !p.link && !/[\ufe00-\ufe0f]$/.test(p.text));
      let inside = within.filter((p) => !isOther(p));
      // a heading on the line below, set while TeX reads the line the link was typed on: what is surely of the link tells its lines
      const isSure = (p) => !!link.typed && p.moment >= link.typed.from && p.moment <= link.typed.to;
      const sure = inside.filter(isSure);
      if (sure.length) inside = inside.filter((p) => isSure(p) || sure.some((q) => Math.abs(q.py - p.py) < Math.max(p.size, q.size)));
      // of a formula typed over several lines TeX sets the signs at its last one: an index that fills its small area is what was linked
      if (!inside.length && within.length && x1 - x0 < 4 * within[0].size && Math.abs(minOf(within.map((p) => p.px)) - x0 - (x1 - maxOf(within.map((p) => p.px2)))) < 1) inside = within;
      // hyperref leaves a point around the words, xdvipdfmx nothing: a full stop beside them has room in that, and is not of the link
      const starts = inside.map((p) => Math.min(p.px, p.px2)).filter((x) => x > x0 - 0.1);
      const edge = starts.length ? Math.max(0, Math.min(LINK_MARGIN, minOf(starts) - x0)) : 0;
      inside = inside.filter((p) => { if (p.turned) return true; const wide = Math.abs(p.px2 - p.px); return wide < 0.01 || Math.min(Math.max(p.px, p.px2), x1 - edge) - Math.max(Math.min(p.px, p.px2), x0 + edge) > 0.5 * wide; });
      // a strut among the words makes it as high as two lines: those are its own that reach from edge to edge
      const lines = [...Map.groupBy(inside, (p) => Math.round(p.py)).values()];
      const margin = inside.length ? Math.max(0, minOf(inside.map((p) => p.px)) - x0) : 0;
      const fits = (l) => Math.abs(minOf(l.map((p) => p.px)) - margin - x0) < 1 && Math.abs(maxOf(l.map((p) => p.px2)) + margin - x1) < 1;
      if (lines.length > 1 && y1 - y0 > 2.2 * inside[0].size && lines.filter(fits).length === 1) inside = lines.find(fits);
      if (!typed.length) inside = onItsLine(inside);
      // the rest of a link that goes on over the page may lie on a caption there, as on the comma of 8,873
      const isInNumber = (p) => { const i = text.indexOf(p); return /^[.,]$/.test(p.text) && [text[i - 1], text[i + 1]].every((q) => q && /^\d$/.test(q.text) && Math.abs(q.py - p.py) < 0.1 * p.size && Math.min(Math.abs(q.px - p.px2), Math.abs(p.px - q.px2)) < 0.3 * p.size); };
      const isStray = inside.length > 0 && inside.every(isInNumber);
      if (isStray) inside = [];
      for (const p of inside) { p.link = link; link.words = true; if (p.first) link.first = p.first; }
      for (const { piece, box } of drawn) {
        const [x, y] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
        if (piece.under || isOther(piece) || x < x0 || x > x1 || y < y0 || y > y1) continue;
        piece.under = link;
        if (!link.words || piece.kind === 'W') piece.link = link;
      }
      // a reference in a heading is a link within that of the table of contents, a mark of no width has its sign beside it
      if (!link.words && !isStray && !drawn.some(({ piece }) => piece.under === link)) link.over = text.filter((p) => !isOther(p) && p.py + 0.2 * p.size > y0 && p.py + 0.2 * p.size < y1 && Math.min(Math.max(p.px, p.px2), x1) - Math.max(Math.min(p.px, p.px2), x0) > 0.05);
    }
  }
  return links;
}

/** Characters. */
const LONGEST_ADDRESS = 300;

/**
 * An address broken over lines is one word: the next line begins without a blank.
 * A reference whose link leads to an address keeps its blanks. Without a link
 * the source tells whether 10.1000/mill. at a line's end goes on, or, where it
 * has neither, what follows: a number, or anything behind a stroke.
 * A name in a typewriter font goes on where the source has it in one piece.
 */
function joinAddresses(doc, source, fonts) {
  const goesOn = (text, i, before) => {
    if (!/^[([]?(doi:|https?:\/\/|www\.|10\.\d{4,}\/)\S*[./\-_?&=~%#:]$/i.test(before)) return false;
    const end = text.findIndex((p, k) => k > i && (p.space || p.newline));
    const next = wordsOf(text.slice(i, end < 0 ? undefined : end)).trim();
    const { file, line } = text[i];
    const near = file ? source.lines(file).slice(Math.max(0, line - 4), line + 3).join('\n') : '';
    const [last, first] = [before.slice(-12), next.slice(0, 12)];
    if (near.includes(last + first)) return true;
    return !near.split(/\s+/).some((w, k, all) => w.endsWith(last) && all[k + 1]?.startsWith(first)) && (/^\d/.test(next) || /[/_=&]$/.test(before));
  };
  const isName = (text, i, before) => {
    const [last, p] = [text[i - 1], text[i]];
    if (!p.space || p.file !== last.file || !p.file || ![last, p].every((y) => MONOSPACED.test(fonts[y.font] || ''))) return false;
    const end = text.findIndex((y, k) => k > i && (y.space || y.newline));
    const next = wordsOf(text.slice(i, end < 0 ? undefined : end)).trim();
    const joined = before.slice(-12) + next.slice(0, 12);
    if (joined.length < 8) return false;
    const near = source.lines(p.file).slice(Math.max(0, Math.min(last.line, p.line) - 2), p.line + 1).join('\n').replace(/\\(?:discretionary\s*\{\}\s*\{\}\s*\{\}|(?:allowbreak|linebreak)(?![A-Za-z])\s*(?:\{\})?)/g, '').replace(/\\([_#$%&{}])/g, '$1');
    return near.includes(joined) && !near.split(/\s+/).some((w, k, all) => w.endsWith(before.slice(-12)) && all[k + 1]?.startsWith(next.slice(0, 12)));
  };
  const isAddress = (link) => /https?:|www\.|doi/i.test(link?.target || '');
  /** Whether a word goes on behind a hyphen or a dash with braces or another hyphen between, {Navier}-{Stokes} and Navier--Stokes, as the source has it. */
  const isWhole = (last, p) => {
    if (!/[-–—]$/.test(last.text) || !p.file || p.file !== last.file || p.line !== last.line || p.place - last.place > 8 || p.place <= last.place) return false;
    const [from, to] = [last, p].map((y) => y.place - placeOf(y.line, 0));
    // TeX has read what follows a dash before it sets it, also a blank
    return /^\S?[-{}]*(?:\\(?:bf|it|tt|sl|sc|em|(?:bf|it|sl|sc)(?:series|shape)|text[a-z]{2}|emph)(?![A-Za-z])\s*\{?)?(?:\\['`^"~=.]\{?)?\S?$/u.test(utf8((source.lines(p.file)[p.line] || '').slice(Math.max(0, from - 1), to)));
  };
  each(doc, (x) => {
    if (x.role === 'Formula') return;
    for (const { pieces } of x.kids.filter((k) => k.pieces)) {
      const text = pieces.filter((p) => isText(p) && p.text);
      text.forEach((p, i) => {
        const last = text[i - 1];
        if (!last) return;
        // "feira - 2023" with the line's end behind the dash: no -2023. But "Hof- und -flächen", and "= -0.04"
        if (p.newline && !p.space && /^[-–—]$/.test(last.text) && last.space && /^[\p{L}\p{N}]/u.test(p.text) && !(last.text === '-' && /(?:^|\s)(?:und|oder|bzw\.|sowie|en|of|och|eller)$|[=<>≤≥≈[(,]$/u.test(wordsOf(text.slice(Math.max(0, i - 12), i - 1)).trim()))) { p.space = true; return; }
        if (p.newline && p.space && isWhole(last, p)) { p.space = false; return; }
        const next = text[i + 1];
        // the point at the line's end may lie outside the link
        if (!p.link && last.link && isAddress(last.link) && next?.link?.target === last.link.target && !p.space && !next.space && /^[.,\-_/?&=~%#:]$/.test(p.text)) p.link = last.link;
        if (!p.newline && p.stream === last.stream) return;
        const { link } = last;
        const word = () => wordsOf(text.slice(Math.max(0, i - LONGEST_ADDRESS), i)).split(' ').at(-1);
        // package xurl breaks an address anywhere, also in a number: what it leads to has it whole
        const isInTarget = () => link.target.toLowerCase().includes((word().slice(-8) + wordsOf(text.slice(i, i + 5))).toLowerCase());
        const isLinked = isAddress(link) && p.link?.target === link.target && /^(https?:|doi:|www\.|10\.\d)|\//i.test(word()) && (/[./\-_?&=~%#:]$/.test(last.text) || isInTarget());
        if (!(isLinked || (!link && !p.link && p.space && goesOn(text, i, word())) || (link === p.link && isName(text, i, word())))) return;
        p.space = false;
        // readers know by the soft hyphen that a word goes on; an ActualText over two lines would lose its place on the page with some
        last.breaks = true;
      });
    }
  });
}
const isOtherLine = (a, b) => a.page !== b.page || Math.abs(a.middle - b.middle) > 3;

/**
 * The link on the authors of a citation when `pieces` are its year: natbib
 * links each to the one reference, and a list of works would be read as twice
 * as many links.
 */
function isYearOf(out, link, pieces) {
  const [authors, between] = out.slice(-2);
  return authors?.links && between?.pieces && /cite/.test(link.target) && authors.links[0].target === link.target
    && /^,?\s*[([]?$/.test(wordsOf(between.pieces).trim()) && /\p{L}/u.test(textOf(authors)) && /^\s*(?:\d{4}|n\.\s*d)/.test(wordsOf(pieces)) && authors;
}

/** Puts Link elements around linked characters; a link over several lines and a citation's authors and year are one. */
function placeLinks(list) {
  for (let i = 0; i < list.length; i++) {
    const x = list[i];
    if (!x.pieces) {
      if (!['Formula', 'Figure'].includes(x.role)) { placeLinks(x.kids); continue; }
      const links = [...new Set(piecesOf(x).map((p) => p.link).filter(Boolean))];
      const text = piecesOf(x).filter(isText);
      // $(\ref{b})$: the brackets lead nowhere by themselves
      const signs = text.filter((p) => !/^[()[\]]$/.test(p.text || ''));
      // an \eqref in a formula leads somewhere, not all of the formula: its link follows
      if (links.length && x.role === 'Formula' && signs.filter((p) => p.link).length < 0.5 * signs.length) {
        for (const link of links) {
          link.said = wordsOf(text.filter((p) => p.link === link)).trim();
          list.splice(++i, 0, element('Link', [], { links: [link] }));
        }
      } else if (links.length) list[i] = element('Link', [x], { links });
      continue;
    }
    if (!x.pieces.some((p) => p.link)) continue;
    const parts = [];
    for (const p of x.pieces) {
      const last = parts[parts.length - 1];
      if (last && (last.link === p.link || !isText(p))) last.pieces.push(p);
      else parts.push({ link: p.link, pieces: [p] });
    }
    // a hyphen or point at a line's end where a link goes on in the next line may be outside its area
    parts.forEach((part, i) => {
      const [before, after] = [parts[i - 1]?.link, parts[i + 1]?.link];
      if (!part.link && before?.target && before.target === after?.target && isOtherLine(before, after) && /^[-\u2010,.;:_/?&=~%#]$/.test(part.pieces.filter(isText).map((p) => p.text).join(''))) part.link = before;
    });
    for (let i = 1; i < parts.length; i++) if (parts[i].link && parts[i].link === parts[i - 1].link) append(parts[i - 1].pieces, parts.splice(i--, 1)[0].pieces);
    const out = [];
    parts.forEach(({ link, pieces }, n) => {
      if (!pieces.length) return;
      if (!link) { out.push(leaf(pieces)); return; }
      const last = out[out.length - 1];
      const before = last?.links?.[last.links.length - 1];
      // two links to one place side by side on a line are two
      if (before && link.target && before.target === link.target && isOtherLine(before, link)) {
        last.links.push(link);
        last.kids.push(leaf(pieces));
        return;
      }
      const cited = isYearOf(out, link, pieces);
      if (!cited) {
        // the letters in the sign of ORCID, as Interspeech draws it, name no link
        const isSign = /^\(?https?:\/\/(?:www\.)?orcid\.org\//i.test(link.target || '') && /^i\s?d$/i.test(wordsOf(pieces).trim());
        out.push(element('Link', [isSign ? element('Span', [leaf(pieces)], { alt: 'ORCID', language: 'en-US' }) : leaf(pieces)], { links: [link] }));
        return;
      }
      const [between] = out.splice(-1);
      cited.links.push(link);
      cited.kids.push(between, leaf(pieces));
      // the bracket around the year
      const next = parts[n + 1]?.pieces;
      if (/[([]$/.test(wordsOf(between.pieces).trim()) && /^[)\]]$/.test(next?.find(isText)?.text)) cited.kids.push(leaf(next.splice(0, next.findIndex(isText) + 1)));
    });
    replace(list, i, 1, out);
    i += out.length - 1;
  }
  // a sign and the words behind it under one link
  for (let i = list.length - 1; i > 0; i--) {
    const [a, b] = [list[i - 1], list[i]];
    if (a.links?.length && b.links?.length && a.links.at(-1) === b.links[0] && a.role === 'Link' && b.role === 'Link') { append(a.kids, b.kids); append(a.links, b.links.slice(1)); list.splice(i, 1); }
  }
}

/** The links of what is shown again, as in the head of a long table on each page, belong to the one that is read. */
function joinRepeatedLinks(doc, links) {
  const again = links.filter((link) => link.first?.link && link.first.link !== link);
  if (!again.length) return;
  each(doc, (x) => { if (x.links) append(x.links, again.filter((link) => x.links.includes(link.first.link))); });
}

/** Gives an area that no word belongs to, such as the one over a float, to the link it is a part of. */
function gatherLinks(doc, links) {
  const placed = new Map();
  each(doc, (x) => { for (const link of x.links || []) placed.set(link, x); });
  for (const link of links) {
    if (placed.has(link) || !link.target) continue;
    const own = links.find((other) => placed.has(other) && other.typed?.from === link.typed?.from && other.target === link.target);
    if (own) placed.get(own).links.push(link);
  }
}

const addressOf = (link) => (link.target || '').replaceAll('\\', '');
/**
 * The arrow amsrefs, or a \backref of the author's, sets in a list of sources
 * before the links to where a source is cited: no sign of the entry, whatever
 * its language.
 */
function tellBackLinks(doc) {
  const isInside = (x) => x?.role === 'Link' && x.links.some((link) => link.target && !/^[(/]?(?:[a-z][a-z0-9+.-]*:|cite\.)/i.test(link.target));
  each(doc, (item) => {
    if (item.role !== 'LI') return;
    each([item], (x) => x.kids.forEach((k, i) => {
      if (k.role !== 'Formula' || !/^[↑⇑↥⤴]$/.test(textOf(k).trim()) || !isInside(x.kids.slice(i + 1).find((y) => !y.pieces || wordsOf(y.pieces).trim()))) return;
      x.kids[i] = element('Span', k.kids, { alt: 'back to', language: 'en-US', isOfPaper: true });
    }));
  });
}

/** A link that lies on the words of another one, or beside its own, follows what holds them: links cannot be read one within the other. */
function followLinks(doc, links) {
  // only of the words that are asked for: a book has millions of letters
  const wanted = new Set(links.filter((link) => link.over?.length).map((link) => link.over.at(-1)));
  if (!wanted.size) return;
  const placed = new Set();
  const places = placesOfLinks(doc);
  const holders = new Map();
  const walk = (list, at) => list.forEach((x) => {
    if (x.pieces) { for (const p of x.pieces) if (wanted.has(p)) holders.set(p, at || { list, x }); return; }
    for (const link of x.links || []) placed.add(link);
    walk(x.kids, at || (x.block || !['Link', 'Reference', 'Formula', 'Figure'].includes(x.role) ? null : { list, x }));
  });
  walk(doc, null);
  for (const link of links) {
    if (placed.has(link) || !link.over?.length) continue;
    const { list, x } = holders.get(link.over.at(-1)) || {};
    if (!list) continue;
    // \doi sets \href around \url: the same address twice, once with the backslash before its underscore
    if (x.role === 'Link' && x.links?.some((other) => addressOf(other) === addressOf(link))) { x.links.push(link); continue; }
    // on a note's mark, but beside its letters, or on the full stop beside it: the mark is what is linked
    const at = list.indexOf(x);
    const mark = /^\(Hfootnote\./.test(link.target) && [x, ...list.slice(Math.max(0, at - 3), at).reverse(), list[at + 1]].find((y) => y?.role === 'Reference');
    if (mark) {
      const own = mark.kids.find((k) => k.role === 'Link');
      if (own) own.links.push(link); else mark.kids = [element('Link', mark.kids, { links: [link] })];
      continue;
    }
    // the number in a heading's line of the table of contents: who wants to go there has that link in the text
    const read = x.role === 'Link' && link.target ? places.get(link.target) : null;
    if (read) { read.links.push(link); continue; }
    link.said = wordsOf(link.over).trim();
    list.splice(list.indexOf(x) + 1, 0, element('Link', [], { links: [link] }));
  }
}

/** Where each target is first linked to by words: target -> element. */
function placesOfLinks(doc) {
  const places = new Map();
  each(doc, (x) => { if (x.role === 'Link' && x.kids.length) for (const { target } of x.links || []) if (target && !places.has(target)) places.set(target, x); });
  return places;
}

/**
 * The links nobody hears words of, as they stand in the running head or foot,
 * or in the head of a long table that goes on: one that leads where a link of
 * the text leads belongs to that. The others are one at the end, each with a
 * name of its own, as the number of the last page is linked on every page.
 */
function joinMuteLinks(doc, links, pieces) {
  const placed = new Set();
  each(doc, (x) => { for (const link of x.links || []) placed.add(link); });
  const mute = links.filter((link) => !placed.has(link));
  if (!mute.length) return;
  const places = placesOfLinks(doc);
  const pages = new Set(mute.map((link) => link.page));
  const letters = Map.groupBy(pieces.filter((p) => isText(p) && p.text && p.px !== undefined && pages.has(p.stream?.page)), (p) => p.stream.page);
  const wordsUnder = ({ page, area: [x0, x1, y0, y1] }) => wordsOf((letters.get(page) || []).filter((p) => { const [x, y] = [(p.px + p.px2) / 2, p.py + 0.2 * p.size]; return x > x0 && x < x1 && y > y0 && y < y1; })).trim();
  for (const link of mute) link.said = wordsUnder(link);
  // the "of 22" at the foot of each page is left to the writer, which takes it off
  const isCount = (own) => new Set(own.map((link) => link.page)).size > 2 && own.every((link) => /^\d+$/.test(link.said));
  const counts = new Set([...Map.groupBy(mute, (link) => link.target || '')].filter(([target, own]) => target && !places.has(target) && isCount(own)).flatMap(([, own]) => own));
  // "Table 5 (continued)" on the next page of a long table leads to that table: its head is told once, and nothing is left of the link
  const isOwnTable = (link) => !link.said && /^\(?table\./.test(link.target || '');
  for (const link of mute) {
    if (counts.has(link)) continue;
    if (isOwnTable(link)) { link.isLeftOut = true; continue; }
    const target = /https?:|www\.|mailto:/i.test(link.target) ? link.target : '';
    const read = (link.target && places.get(link.target)) || places.get(target);
    if (read) { read.links.push(link); continue; }
    places.set(target, element('Link', [], { links: [link] }));
    doc.push(places.get(target));
  }
}

/** Scripts that set no blank between words. */
const WITHOUT_BLANKS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\u3000-\u303f\uff00-\uffef]/u;

/** The pairs of letters without blanks between words that a file holds beside each other: "女朋" -> [{ line, next, isApart }]; `isApart`: a blank is typed between them. */
function pairsIn(lines) {
  const pairs = new Map();
  lines.forEach((bytes, line) => {
    if (!/[\x80-\xff]/.test(bytes) || /^\s*%/.test(bytes)) return;
    const text = Buffer.from(bytes, 'latin1').toString('utf8');
    let last = null;
    for (const m of text.matchAll(/\p{L}/gu)) {
      if (!WITHOUT_BLANKS.test(m[0])) continue;
      const between = last ? text.slice(last.end, m.index) : '';
      // the name of a colour may stand between them, but no other cell
      const isBeside = !!last && between.length < 80 && !/[&\x80-\uffff]|\\\\/.test(between);
      if (isBeside) {
        const pair = { line, next: '', isApart: /[\s~]/.test(between.replace(/\\[A-Za-z]+\s*/g, '')) };
        const key = last.text + m[0];
        if (!pairs.has(key)) pairs.set(key, []);
        pairs.get(key).push(pair);
        if (last.pair) last.pair.next = m[0];
        last = { text: m[0], end: m.index + m[0].length, pair };
      } else last = { text: m[0], end: m.index + m[0].length };
    }
  });
  return pairs;
}
/** A blank typed between two characters that shows as a gap parts two words, 女 朋友; what stretches a line does not, and the end of a line of the source is none. */
function keepTypedGaps(pieces, source) {
  const files = new Map();
  const next = new Map();
  for (const p of pieces) if (p.follows) next.set(p.follows, p);
  for (const p of pieces) {
    const last = p.follows;
    if (!p.isGap || !last || p.file !== last.file || p.line !== last.line || ![p, last].every((q) => /^\p{L}$/u.test(q.text))) continue;
    // TeX stands behind the character it sets
    const [from, to] = [last, p].map((q) => q.place % 1048576);
    const start = to - Buffer.byteLength(p.text);
    const line = source.lines(p.file)[p.line] || '';
    if (start >= from && line.slice(start, to) === Buffer.from(p.text).toString('latin1')) { p.space = /[\s~]/.test(line.slice(from, start).replace(/\\[A-Za-z]+\s*/g, '')); continue; }
    // of what stands in an argument it knows only the end
    if (!files.has(p.file)) files.set(p.file, pairsIn(source.lines(p.file)));
    const near = (files.get(p.file).get(last.text + p.text) || []).filter((pair) => pair.line <= p.line && pair.line > p.line - 200);
    const own = near.filter((pair) => pair.next === (next.get(p)?.text || ''));
    const same = own.length ? own : near;
    p.space = same.length > 0 && same.every((pair) => pair.isApart);
  }
}

/** A large first letter belongs to the letters beside it, unless the source has a blank between: {B}{irds}, but {A}{} bird. */
function joinFirstLetters(doc, source) {
  each(doc, (x) => {
    if (x.role !== 'P') return;
    const pieces = textPieces(x);
    const [a, b] = pieces.filter((p) => p.text);
    // a command that sets the colour leaves an empty piece
    const between = b ? pieces.slice(pieces.indexOf(a) + 1, pieces.indexOf(b)) : [];
    if (!(b?.space || between.some((p) => p.space)) || !/^\p{Lu}$/u.test(a.text) || a.size < 1.7 * b.size || !/^\p{L}/u.test(b.text) || b.x - a.x2 > b.size) return;
    const near = source.lines(a.file).slice(Math.max(0, a.line - 2), a.line + 1).join('\n');
    b.space = new RegExp(`\\{\\s*${a.text}\\s*\\}\\s*(\\{\\s*\\}\\s|\\{\\s|\\s[^{\\s])`).test(near);
    for (const p of between) p.space = false;
  });
}

/** Comments, marks and fields of a form lie over the page: each gets an element behind the words it lies on, or those next to it. */
function placeRemarks(doc, pdf, pages) {
  const remarks = [];
  for (const page of pages) {
    for (const ref of pdf.get(page.dict.get('Annots')) || []) {
      const annotation = pdf.get(ref);
      const kind = annotation instanceof Map ? pdf.get(annotation.get('Subtype'))?.name : undefined;
      if (!kind || /^(Link|Popup|PrinterMark)$/.test(kind)) continue;
      const [a, b, c, d] = pdf.get(annotation.get('Rect')).map((v) => pdf.get(v));
      remarks.push({ remark: element(kind === 'Widget' ? 'Form' : 'Annot', [], { links: [{ ref, annotation, page }] }), page, area: [Math.min(a, c), Math.max(a, c), Math.min(b, d), Math.max(b, d)] });
    }
  }
  if (!remarks.length) return;
  /** The text of the pages that have any. */
  const text = new Map(remarks.map(({ page }) => [page, []]));
  each(doc, (x) => { for (const k of x.kids) if (k.pieces && x.role !== 'Formula' && x.role !== 'Figure') for (const p of k.pieces) if (isText(p) && p.px !== undefined) text.get(p.stream?.page)?.push({ p, siblings: x.kids }); });
  const placed = remarks.map(({ remark, page, area: [x0, x1, y0, y1] }) => {
    const apart = (from, to, low, high) => Math.max(0, low - to, from - high);
    let best = null;
    for (const t of text.get(page)) {
      // lines count for more than places in the line
      const far = 20 * apart(t.p.py, t.p.py + 0.7 * t.p.size, y0, y1) + apart(t.p.px, t.p.px2, x0, x1);
      if (!best || far <= best.far) best = { ...t, far };
    }
    return { remark, best };
  });
  for (const { remark, best } of placed) {
    if (!best) { doc.push(block('P', [remark])); continue; }
    const { siblings, p } = best;
    const i = siblings.findIndex((k) => k.pieces?.includes(p));
    const { pieces } = siblings[i];
    let cut = pieces.indexOf(p) + 1;
    // behind the word, or it would be read as two
    for (let k = cut; k < pieces.length && !(isText(pieces[k]) && (pieces[k].space || pieces[k].newline)); k++) if (isText(pieces[k])) cut = k + 1;
    replace(siblings, i, 1, [leaf(pieces.slice(0, cut)), remark, ...(cut < pieces.length ? [leaf(pieces.slice(cut))] : [])]);
  }
}

/** Words where a paragraph goes on in another column or on another page: what the page draws in between says nothing about them. */
function joinBreaks(doc) {
  // what is drawn a second time on itself parts nothing
  const before = (p) => { let q = p.follows; while (q?.repeated && q.follows) q = q.follows; return q; };
  const walk = (x) => {
    const own = new Set();
    let last = null;
    const read = (y) => {
      if (y.block || y.role === 'Note') { walk(y); return; }
      // the signs of a formula are drawn in an order of their own
      if (y.role === 'Formula') {
        const signs = piecesOf(y).filter((p) => p.kind === 'G').sort((a, b) => a.order - b.order);
        for (const p of signs.slice(1)) own.add(p);
        if (signs.length) read({ pieces: signs.slice(0, 1) });
        // and the blank in front of it is in front of the sign that is read first
        const [drawn, first] = [signs.find((p) => isText(p) && p.text), firstText(y)];
        if (drawn?.space && first) first.space = true;
        last = lastText([y]) || last;
        return;
      }
      if (!y.pieces) { y.kids.forEach(read); return; }
      for (const [i, p] of y.pieces.entries()) {
        if (p.kind !== 'G') continue;
        if (!isText(p) || !p.text || p.x === undefined) { own.add(p); continue; }
        if (last && (p.stream !== last.stream || (p.follows && !own.has(before(p))))) p.space = !last.soft && !last.breaks && !goesOn(last, y.pieces.slice(i, i + 8).filter(isText)) && !(WITHOUT_BLANKS.test(last.text) && WITHOUT_BLANKS.test(p.text));
        // nor does the end of a line part words that are written without blanks
        else if (last && p.space && p.y !== last.y && WITHOUT_BLANKS.test(last.text) && WITHOUT_BLANKS.test(p.text)) p.space = false;
        own.add(p);
        last = p;
      }
    };
    x.kids.forEach(read);
  };
  walk({ kids: doc });
}

/** Elements that hold blocks. What stands in any other one is read without a stop. */
const HOLDS_BLOCKS = new Set(['Document', 'Part', 'Div', 'Sect', 'BlockQuote', 'L', 'LI', 'LBody', 'TOC', 'TOCI', 'Table', 'THead', 'TBody', 'TR', 'TH', 'TD', 'Note']);
/** Where nothing but the parts of a list or a table, or one block, may stand. */
const HOLDS_PARTS = new Set(['L', 'LI', 'TOC', 'TOCI', 'Table', 'THead', 'TBody', 'TR']);

/** A note follows the paragraph it belongs to: read at its mark, it cuts the sentence in two. */
function notesBehind(doc) {
  const take = (x, out) => {
    if (x.pieces) return;
    if (x.kids.some((k) => k.role === 'Note')) { for (const k of x.kids) if (k.role === 'Note') out.push(k); x.kids = x.kids.filter((k) => k.role !== 'Note'); }
    for (const k of x.kids) take(k, out);
  };
  const walk = (list, parent) => {
    const out = [];
    let ownNotes = [];
    let isOpen = false;
    const end = () => { out.push(...ownNotes); ownNotes = []; isOpen = false; };
    for (const x of list) {
      // words of a cell or an item without a paragraph around them
      if (isInline(x) && x.role !== 'Note') { isOpen = true; out.push(x); if (!x.pieces) take(x, ownNotes); continue; }
      if (x.role === 'Note' && isOpen) { ownNotes.push(x); continue; }
      end();
      out.push(x);
      if (HOLDS_BLOCKS.has(x.role)) { x.kids = walk(x.kids, x); continue; }
      const notes = [];
      take(x, notes);
      // a paragraph of nothing but notes
      if (notes.length && x.role === 'P' && !piecesOf(x).length) { out.pop(); if (HOLDS_PARTS.has(parent?.role)) out.push(x); }
      if (HOLDS_PARTS.has(parent?.role) || x.role === 'Caption') x.kids.push(...notes); else out.push(...notes);
    }
    end();
    return out;
  };
  doc.splice(0, doc.length, ...walk(doc, null));
}

/**
 * Firefox up to 163 puts nothing where a line of text ends and drops a blank
 * that is drawn alone, so that "weighed" at a line's end and "twice" on the
 * next are one word for a screen reader. When nobody reads with such a Firefox
 * any more, this, `endLines` and `ended` can go.
 */
const BLANKS_IN_LAST_LETTERS = true;

/** listings breaks a long line of code anywhere, also in a word and with no hyphen: "alfabé" and "tica" in the next line are one. */
function joinBrokenCode(doc) {
  each(doc, (x) => {
    if (x.role !== 'Code') return;
    // an accent of its own may be drawn behind its letter
    const text = textPieces(x);
    let last = null;
    text.forEach((p, i) => {
      if (!p.text) return;
      if (last && !p.space && p.stream === last.stream && p.file === last.file && p.line === last.line && p.y !== undefined && last.y - p.y > 0.6 * p.size && [last, p].every((q) => /\p{L}$/u.test(q.text))) text[i - 1].breaks = true;
      last = p;
    });
  });
}

/** The blank between two lines goes into the last letter of the first, which means "d " there. */
function endLines(doc) {
  const read = (x, state) => {
    if (x.role === 'Formula' || x.role === 'Code') { state.last = null; return; }
    if (!x.pieces) { for (const k of x.kids) { if (k.block || k.role === 'Note') { read(k, { last: null }); state.last = null; } else read(k, state); } return; }
    for (const p of x.pieces) {
      if (!isText(p) || !p.text) continue;
      const { last } = state;
      const isPlain = last && !(last.soft || last.as || last.reads || last.empty || last.underscores || last.breaks || /\s$/.test(last.text));
      if (isPlain && p.space && !p.indent && (p.newline || p.stream !== last.stream)) { last.as = `${last.text} `; p.ended = true; }
      state.last = p;
    }
  };
  doc.forEach((x) => read(x, { last: null }));
}

/** Puts the notices in heads and feet behind what their page begins, those of the title's page behind the authors. */
function placeNotices(doc, { tree, headings: called, toldHead }, placed, title) {
  // a head may show a short title, or another word before the number than the heading itself
  const headings = called.flatMap(({ args }) => (args ? [...args.brackets, ...args.braces].map(wordsIn) : []));
  each(doc, (x) => { if (/^H/.test(x.role)) headings.push(textOf(x)); });
  const from = title ? doc.indexOf(title) + 1 : 1;
  const section = doc.findIndex((x, i) => i >= from && /^H/.test(x.role));
  const front = doc.slice(0, section < 0 ? 5 : section).map(textOf).join(' ');
  const pageOf = (x) => { const p = x.float ? null : firstText(x); return p?.stream.page ? placed.pages.indexOf(p.stream.page) : -1; };
  const behindAuthors = title && section >= 0 ? [pageOf(title), doc[section]] : [-1];
  for (const { page, pieces } of findNotices(placed, tree.at, headings, front, toldHead)) {
    const next = page === behindAuthors[0] ? doc.indexOf(behindAuthors[1]) : doc.findIndex((x) => pageOf(x) > page);
    doc.splice(next < 0 ? doc.length : next, 0, block('P', [leaf(pieces)], { notice: true }));
  }
}

/** What the files of the usual badges are called: artifacts_available_v1_1.png. */
const BADGE_WORDS = /(?:artifacts?|results?|code|data)(?:[-_ ]+(?:evaluated|available|functional|reusable|reproduced|replicated|validated))+/i;

/** Puts the badges of \\acmBadge, and other pictures with a link in the head of the first page, behind the title: the head is not read, and nothing else leads there. */
function placeBadges(doc, builder, placed, title) {
  const own = new Set();
  each(doc, (x) => { for (const k of x.kids) if (k.pieces) for (const p of k.pieces) own.add(p); });
  const [first] = placed.pages;
  const hasBadges = builder.source.own().some((file) => builder.source.lines(file).some((line) => /\\acmBadge[LR]?(?![A-Za-z])/.test(withoutComment(line))));
  const found = placed.streams.filter((s) => s.page === first).flatMap((s) => s.pieces.filter((p) => isImage(p) && p.box && !own.has(p) && (p.under || hasBadges) && inOutput(builder.tree.at[p.moment])));
  const badges = found.map((p) => {
    const [call] = builder.imageCall(p);
    const args = call ? argumentsInText(call.text) : null;
    const graphic = args?.braces[0] || '';
    const given = option(args?.brackets.join(',') || '', 'alt');
    const target = p.under?.target || '';
    const words = BADGE_WORDS.exec(graphic)?.[0].replace(/[-_ ]+/g, ' ').toLowerCase();
    const host = /^\(?https?:\/\/(?:www\.)?([^/)\s]+)/.exec(target)?.[1];
    const isBadge = words || /badge/i.test(graphic + target) || hasBadges;
    const said = [isBadge ? 'badge' : null, words || host].filter(Boolean).join(': ');
    return block('Figure', [leaf([p])], { described: given ? builder.source.wordsOf(given) : null, sign: said || null, picture: { typed: false, kind: 'includegraphics', graphic, event: call } });
  });
  doc.splice(title ? doc.indexOf(title) + 1 : 0, 0, ...badges);
}

/** Makes neighbouring parts of the same element one: a listing whose lines may break anywhere has a box for every letter, and some readers put a blank between marks. */
function joinLeaves(doc) {
  each(doc, (x) => {
    for (let i = 1; i < x.kids.length; i++) {
      const [a, b] = [x.kids[i - 1], x.kids[i]];
      if (!a.pieces || !b.pieces || b.aside || b.isApart || !a.pieces.length || !b.pieces.length) continue;
      append(a.pieces, b.pieces);
      x.kids.splice(i--, 1);
    }
  });
}

/** What stands side by side in one float, each with a caption of its own, is two things: each gets its group. Parts named (a) and (b) stay together. */
function splitFloats(list) {
  for (let i = 0; i < list.length; i++) {
    const x = list[i];
    if (x.pieces) continue;
    splitFloats(x.kids);
    const captions = x.role === 'Sect' && x.float ? x.kids.filter((k) => k.role === 'Caption') : [];
    const names = new Set(captions.map((c) => /^\s*(\p{L}+[.\s]*[\w.]*\d|\p{L}.*)/u.exec(textOf(c))?.[1]));
    if (captions.length < 2 || names.size < captions.length || names.has(undefined)) continue;
    const isAbove = x.kids[0].role === 'Caption';
    const groups = [[]];
    for (const k of x.kids) {
      if (isAbove && k.role === 'Caption' && groups.at(-1).length) groups.push([]);
      groups.at(-1).push(k);
      if (!isAbove && k.role === 'Caption') groups.push([]);
    }
    if (!groups.at(-1).length) groups.pop();
    if (groups.length !== captions.length || groups.some((g) => g.length < 2)) continue;
    const sects = groups.map((kids) => {
      const figures = x.float.figures.filter((f) => find(kids, (y) => y === f));
      const float = { ...x.float, figures, captions: kids.filter((k) => k.role === 'Caption') };
      for (const f of figures) f.float = float;
      return block('Sect', kids, { float });
    });
    replace(list, i, 1, sects);
    i += sects.length - 1;
  }
}

/** Takes the digits behind a formula that ends in a point with a sign of angles over it: $1\\farcs$5 is 1.5″, no "1 point" and a 5. */
function joinSeconds(doc) {
  each(doc, (x) => {
    for (let i = 0; i + 1 < x.kids.length; i++) {
      const [formula, text] = [x.kids[i], x.kids[i + 1]];
      if (formula.role !== 'Formula' || !text.pieces || !/\d ?\. (double )?prime$/.test(formula.alt || '')) continue;
      const row = formula.tree?.type === 'mrow' ? formula.tree : null;
      const [number, raised] = row ? row.kids.slice(-2) : [];
      if (number?.type !== 'mn' || !/^\d+$/.test(number.text) || raised?.type !== 'msup' || raised.base?.text !== '.') continue;
      const signs = text.pieces.filter(isText);
      let n = 0;
      while (/^\d$/.test(signs[n]?.text) && !signs[n].space && !signs[n].newline) n++;
      if (!n || /^\p{L}/u.test(signs[n]?.space === false ? signs[n].text : '')) continue;
      const digits = text.pieces.splice(0, text.pieces.indexOf(signs[n - 1]) + 1);
      append(formula.kids.at(-1).pieces, digits);
      row.kids.splice(-2, 2, { ...raised, base: { ...number, text: `${number.text}.${signs.slice(0, n).map((p) => p.text).join('')}` } });
      Object.assign(formula, { alt: speech(row), mathml: mathml(row, false) });
      if (!text.pieces.length) x.kids.splice(i + 1, 1);
    }
  });
}

/**
 * Makes one number of digits of the text and the sign of an angle, which alone
 * is set in a formula: 4\\farcm37 is 4.37′, no "prime point", and so is
 * 7.3\\arcmin. Behind a whole number the stroke may be of a label, 2′, but for
 * a paper that has decimals with it.
 */
function joinAngles(doc) {
  const found = [];
  const digitsOf = (signs) => { let n = 0; while (/^\d$/.test(signs[n]?.text || '') && (!n || (!signs[n].space && !signs[n].newline))) n++; return signs.slice(0, n); };
  each(doc, (x) => x.kids.forEach((formula, i) => {
    const [last, next] = [x.kids[i - 1], x.kids[i + 1]];
    const isPoint = /^(?:(?:double )?prime|degrees) point$/.test(formula.alt || '');
    if (formula.role !== 'Formula' || formula.display || !last?.pieces || !(isPoint || /^(?:double )?prime$/.test(formula.alt || '')) || !textPieces(formula).length || textPieces(formula)[0].space) return;
    const raised = formula.tree.type === 'mrow' ? formula.tree.kids.flatMap((k) => (k.type === 'mrow' ? k.kids : [k])).find((k) => k.type === 'msup') : formula.tree;
    if (raised?.type !== 'msup') return;
    const signs = last.pieces.filter(isText);
    let n = 0;
    while (/^[\d.]$/.test(signs.at(-1 - n)?.text || '')) { n++; if (signs.at(-n).space || signs.at(-n).newline) break; }
    const before = signs.slice(signs.length - n);
    const behind = isPoint && next?.pieces ? digitsOf(next.pieces.filter(isText)) : [];
    const words = (list) => list.map((p) => p.text).join('');
    const number = isPoint ? `${words(before)}.${words(behind)}` : words(before);
    if (!/^\d{1,3}(?:\.\d+)?$/.test(number)) return;
    found.push({ x, formula, raised, last, next, before, behind, number });
  }));
  if (!found.some((f) => f.number.includes('.'))) return;
  for (const { x, formula, raised, last, next, before, behind, number } of found) {
    formula.kids.unshift(leaf(last.pieces.splice(last.pieces.indexOf(before[0]))));
    if (behind.length) { formula.kids.push(leaf(next.pieces.splice(0, next.pieces.indexOf(behind.at(-1)) + 1))); if (!next.pieces.length) x.kids.splice(x.kids.indexOf(next), 1); }
    if (!last.pieces.length) x.kids.splice(x.kids.indexOf(last), 1);
    formula.tree = { ...raised, base: { type: 'mn', text: number } };
    Object.assign(formula, { alt: speech(formula.tree), mathml: mathml(formula.tree, false) });
  }
}

/** 42\\textsuperscript{o} is 42°: an o behind a number is said as a letter. In Spanish and its sisters 1o is "primero". */
function tellDegrees(doc) {
  each(doc, (x) => {
    if (x.role === 'Formula') return;
    for (const { pieces } of x.kids.filter((k) => k.pieces)) {
      const text = pieces.filter(isText);
      text.forEach((p, i) => {
        const [before, next] = [text[i - 1], text[i + 1]];
        if (p.text !== 'o' || p.reads || !/^\d$/.test(before?.text || '') || p.space || p.stream !== before.stream || !(p.size < 0.85 * before.size && p.y > before.y + 0.2 * before.size) || (next && !next.space && !next.newline && !/^[CFNSEW\P{L}]$/u.test(next.text))) return;
        Object.assign(p, { text: '°', reads: { text: '°' } });
      });
    }
  });
}

/** Tells the bar over digits of the text: 33.\\={3} is 33.333…, and the \\={3} of a crystal's axis is "3 bar", which some readers leave out as a mark of its own. */
function tellBarredDigits(doc) {
  each(doc, (x) => {
    if (x.role === 'Formula') return;
    for (const { pieces } of x.kids.filter((k) => k.pieces)) {
      const text = pieces.filter((p) => isText(p) && p.x !== undefined);
      const isBarred = (bar, digit) => {
        if (!/^[¯\u0304]$/.test(bar?.text || '') || bar.reads || !/^\d$/.test(digit?.text || '') || digit.reads) return false;
        const middle = (bar.x + bar.x2) / 2;
        return middle > digit.x - 0.1 * digit.size && middle < digit.x2 + 0.1 * digit.size && Math.abs(bar.y - digit.y) < 0.85 * digit.size;
      };
      for (let i = 0; i + 1 < text.length; i++) {
        const run = [];
        for (let k = i; isBarred(text[k], text[k + 1]); k += 2) run.push(text[k], text[k + 1]);
        if (!run.length) continue;
        const digits = run.filter((_, k) => k % 2).map((p) => p.text);
        const isDecimal = /\d\.\d*$/.test(wordsOf(text.slice(Math.max(0, i - 8), i)));
        const reads = { text: isDecimal ? ` with repeating digit${digits.length > 1 ? 's' : ''} ${digits.join(' ')} ` : digits.map((d) => ` ${d} bar `).join('').replace(/ {2}/g, ' ') };
        run.forEach((p, k) => { Object.assign(p, { as: k % 2 ? p.text : NO_LETTER, reads, text: k ? '' : reads.text }); if (k) p.space = false; });
        i += run.length - 1;
      }
    }
  });
}

/**
 * Makes one unit of a µ in a formula and the letter behind it, which is one of
 * the text, 10~$\\mu$m, or of the formula, $5.34\\mu m$: "10 mu, m" would be two
 * quantities. Behind no number an s may make a plural. The 2μg of a block that
 * slides is friction times gravity: a gram is set upright.
 */
function joinMicro(doc) {
  // where μ is a letter of the paper, 2μm in italics is a product
  let isLetter = false;
  let measures = false;
  // 30 µs in the text, whose µ may be a formula
  let isTimed = false;
  each(doc, (x) => { if (!isTimed && /^(?:P|LBody|Caption|TD)$/.test(x.role) && /\d\s*[μµ]\s?s(?!\p{L})|\d\s?[mn]s\b|\bmicroseconds?\b/u.test(textOf(x))) isTimed = true; });
  each(doc, (x) => { if (x.role === 'Formula' && /<mi[^>]*>[μµ]<\/mi>(?!\s*<mi[^>]*>[a-zA-Z])/.test(x.mathml || '') && /[=<>≤≥∼∈]|<msu[bp]/.test(x.mathml)) isLetter = true; if (x.role === 'P' && /\d\s?(?:nm|mm|cm)\b|\bmicro(?:n|met)|\bwavelengths?\b/.test(textOf(x))) measures = true; });
  let hasMicroseconds = false;
  each(doc, (x) => { if (x.role === 'Formula' && /\d<\/mn>(?:<mspace[^>]*\/>)?<mi[^>]*>[μµ](?:<\/mi>(?:<mspace[^>]*\/>)?<mi[^>]*>)?s<\/mi>/.test(x.mathml || '')) hasMicroseconds = true; });
  const isMu = (k) => k?.type === 'mi' && /^[μµ]$/.test(k.text);
  const unit = (letters) => ({ type: 'mi', text: `µ${letters}`, upright: true });
  /** f_{5.8 μm} in a fraction, in brackets and in a table. */
  const below = (all) => all.filter(Boolean).map((x) => (/^m(?:sub|subsup)$/.test(x.type) ? inside(x.script || x.low) : below([x.top, x.bottom, ...(x.rows || []).flat(), ...(x.kids || [])]))).some(Boolean);
  /** 5.34 μm as all of a formula or of what stands below something. */
  const inside = (x, isCounted = false) => {
    const kids = x?.type === 'mrow' ? x.kids.filter((k) => k.type !== 'mspace') : [];
    if (isCounted && kids.length === 2) kids.unshift({ type: 'mn' });
    // w = 0 µs, and 10 − 20 µs
    if (isTimed && kids.length > 3 && kids.at(-1).text === 's' && isMu(kids.at(-2)) && kids.at(-3).type === 'mn' && /^[=≈∼≃<>≤≥−–-]$/.test(kids.at(-4).text || '')) { x.kids.splice(x.kids.indexOf(kids.at(-2)), 2, unit('s')); return true; }
    if (kids.length === 3 && kids[0].type === 'mn' && isMu(kids[1]) && kids[2].type === 'mi' && microOf(kids[2].text) && (kids[2].upright || isCounted || /\.|\d\d/.test(kids[0].text || '') || !isLetter || measures) && (isCounted || kids[2].upright || kids[2].text !== 'g')) { x.kids.splice(x.kids.indexOf(kids[1]), 2, unit(kids[2].text)); return true; }
    // κS = 415 μs ⋅ A, and d = 12 μs: behind a relation, in a paper that measures
    const isSign = (k) => !k || (k.type === 'mo' && /^[=<>≤≥∼≈≃,.;]$/.test(k.text));
    const at = isLetter && !measures ? -1 : kids.findIndex((k, n) => k.type === 'mn' && isMu(kids[n + 1]) && kids[n + 2]?.type === 'mi' && /^[msgWVA]$/.test(kids[n + 2].text) && n > 0 && isSign(kids[n - 1]) && (isSign(kids[n + 3]) || /^[⋅·/]$/.test(kids[n + 3].text || '')));
    if (at > 0) { if (/^[⋅·]$/.test(kids[at + 3]?.text || '') && /^[KAVWT]$/.test(kids[at + 4]?.text || '')) Object.assign(kids[at + 4], { upright: true, isUnit: true }); x.kids.splice(x.kids.indexOf(kids[at + 1]), 2, unit(kids[at + 2].text)); return true; }
    return [x?.script, x?.low].filter(Boolean).map((k) => inside(k)).some(Boolean) || below([x?.top, x?.bottom, ...(x?.rows || []).flat(), ...(x?.kids || []).filter((k) => k.fenced)]) || (x?.kids || []).map((k) => (/^m(sub|subsup)$/.test(k.type) || (k.type === 'mrow' && !k.fenced)) && inside(k)).some(Boolean);
  };
  each(doc, (x) => {
    for (let i = 0; i < x.kids.length; i++) {
      const [last, formula, text] = [x.kids[i - 1], x.kids[i], x.kids[i + 1]];
      if (formula.role !== 'Formula' || !formula.tree || !/[μµ]/.test(formula.mathml || '')) continue;
      if (inside(formula.tree, !!last?.pieces && /\d\s*$/.test(wordsOf(last.pieces)))) { Object.assign(formula, { alt: speech(formula.tree), mathml: mathml(formula.tree, false) }); continue; }
      if (formula.display) continue;
      const kids = (formula.tree.type === 'mrow' ? formula.tree.kids : [formula.tree]).filter((k) => k.type !== 'mspace');
      // much shorter ($\mu s$): all there is, in a paper that has 50 µs too
      if (hasMicroseconds && kids.length === 2 && isMu(kids[0]) && kids[1].text === 's' && kids[1].type === 'mi') { formula.tree = unit('s'); Object.assign(formula, { alt: speech(formula.tree), mathml: mathml(formula.tree, false) }); continue; }
      if (!isMu(kids.at(-1)) || !text?.pieces || formula.tree.fenced) continue;
      const isCounted = kids.length > 1 ? kids.at(-2).type === 'mn' : !!last?.pieces && /\d\s*$/.test(wordsOf(last.pieces));
      if (kids.length > 1 && !isCounted) continue;
      const signs = text.pieces.filter(isText);
      let n = 0;
      while (/^\p{L}$/u.test(signs[n]?.text || '') && !signs[n].space && !signs[n].newline) n++;
      const letters = signs.slice(0, n).map((p) => p.text).join('');
      // μK-stability
      if (!microOf(letters) || (letters === 's' && !isCounted && !(isTimed && /^(?:-|\s(?:to|or|scales?|times?|time ?scales?|range|regime|level|resolution|pulses?)(?!\p{L}))/u.test(wordsOf(signs.slice(n, n + 12)).replace(/^(?=\p{L})/u, ' ')))) || (!isCounted && /^[A-Z]$/.test(letters) && /^[-‐‑]$/.test(signs[n]?.text || ''))) continue;
      append(formula.kids.at(-1).pieces, text.pieces.splice(0, text.pieces.indexOf(signs[n - 1]) + 1));
      if (formula.tree.type === 'mrow') formula.tree.kids.splice(formula.tree.kids.indexOf(kids.at(-1)), 1, unit(letters)); else formula.tree = unit(letters);
      Object.assign(formula, { alt: speech(formula.tree), mathml: mathml(formula.tree, false) });
      if (!text.pieces.length) x.kids.splice(i + 1, 1);
    }
  });
}

/** What has squares and cubes behind a number, and what has negative powers. */
const LENGTHS = /^(?:[munpfkcdμµ]?m|[kMG]?pc|ft|arcmin|arcsec|deg)$/;
const UNITS = /^(?:[munpfkcdhμµ]?m|[munp]?s|[munkμµ]?g|[kMG]?pc|[kMGT]?eV|[kMGT]?Hz|[kMGmunμµ]?(?:W|J|N|V|A|K|T|Pa|C|F|S|M)|[munμµ]?[Ll]|[munμµ]?mol|sr|yr|hr?|min|days?|erg|dyn|cm|ft|Å|arcsec|arcmin|deg|bar|atm|cd|lm|bit|kbit)$/;
/** Others that are counted and only ever have a negative power: 3 mJy beam⁻¹. */
const COUNTED = /^(?:beam|mas|[mµμ]?Jy|degrees?|ph|photons?|counts?|cts|pix(?:els?)?|[kMG]yr|dex|a[uU]|AU|rad|ion|cells?|atoms?|molecules?|nucleons?|electrons?|particles?)$/;
/** "in units of", "per" and "(" stand before a unit that has no number. */
const MEASURED_IN = /(?:(?<!\p{L})(?:units? of|in|per)|[(/])$/u;
/** The letters right before what follows `signs`, up to a blank. An Å is drawn from two characters, one of them without words. */
function lettersAtEnd(signs, most = 10) {
  let n = 0;
  while (n < most) {
    const p = signs.at(-1 - n);
    if (!p || !(p.text === '' || /^[\p{L}μµ]$/u.test(p.text))) break;
    n++;
    if (p.space || p.newline) break;
  }
  return signs.slice(signs.length - n);
}

/** Makes one number of a 10 in the text and its power, 10$^{16}$ cm: by itself it is a "superscript 16". A small one may mark a note, but for a paper that types its powers so. */
function joinTens(doc) {
  const found = [];
  each(doc, (x) => x.kids.forEach((formula, i) => {
    const { type, base, script } = (formula.role === 'Formula' && !formula.display && formula.tree) || {};
    if (!i || type !== 'msup' || base?.type !== 'mrow' || base.kids.length || !x.kids[i - 1].pieces || !textPieces(formula).length || textPieces(formula)[0].space) return;
    const minus = script.type === 'mrow' && script.kids.length === 2 && /^[−-]$/.test(script.kids[0].text) && script.kids[1];
    const number = minus || script;
    if (number.type !== 'mn' || !/^\d{1,2}(?:\.\d+)?$/.test(number.text)) return;
    const signs = x.kids[i - 1].pieces.filter(isText);
    if (signs.at(-2)?.text !== '1' || signs.at(-1).text !== '0' || signs.at(-1).space || (/^[\d.,]$/.test(signs.at(-3)?.text || '') && !signs.at(-2).space && !signs.at(-2).newline)) return;
    found.push({ x, formula, signs, isSure: !!minus || !/^[1-3]$/.test(number.text) });
  }));
  if (!found.some((f) => f.isSure)) return;
  for (const { x, formula, signs } of found) {
    const last = x.kids[x.kids.indexOf(formula) - 1];
    formula.kids.unshift(leaf(last.pieces.splice(last.pieces.indexOf(signs.at(-2)))));
    formula.tree = { ...formula.tree, base: { type: 'mn', text: '10' } };
    Object.assign(formula, { alt: speech(formula.tree), mathml: mathml(formula.tree, false) });
    if (!last.pieces.length) x.kids.splice(x.kids.indexOf(last), 1);
  }
}

/**
 * Joins a power to the unit it is typed behind, µm$^2$ and 5 W m$^{-2}$: by
 * itself it is a "superscript 2", which marks a note as well.
 */
function joinUnitPowers(doc) {
  const powerOf = (x) => {
    const { type, base, script } = (x?.role === 'Formula' && !x.display && x.tree) || {};
    if (type !== 'msup' || base?.type !== 'mrow' || base.kids.length || !textPieces(x).length || textPieces(x)[0].space) return null;
    const isMinus = script.type === 'mrow' && script.kids.length === 2 && /^[−-]$/.test(script.kids[0].text) && script.kids[1].type === 'mn';
    return isMinus && /^[1-6]$/.test(script.kids[1].text) ? { script, is: UNITS } : script.type === 'mn' && /^[23]$/.test(script.text) ? { script, is: LENGTHS } : null;
  };
  const isUnitOf = (x) => x?.type === 'mi' && x.upright;
  // GeV$^2$ once may call for a note, not time and again
  let energies = 0;
  each(doc, (x) => x.kids.forEach((formula, i) => { if (i && powerOf(formula)?.is === LENGTHS && x.kids[i - 1].pieces && /eV$/.test(wordsOf(x.kids[i - 1].pieces))) energies++; }));
  each(doc, (x) => {
    for (let i = 1; i < x.kids.length; i++) {
      const [before, last, formula] = [x.kids[i - 2], x.kids[i - 1], x.kids[i]];
      const power = powerOf(formula);
      if (!power) continue;
      // Q² = 10 GeV$^2$: what is squared before the number has a unit squared behind it
      const isNegative = power.is === UNITS;
      if (power.is === LENGTHS && (energies > 1 || (before?.role === 'Formula' && new RegExp(` (?:${power.script.text === '2' ? 'squared' : 'cubed'}|superscript ${power.script.text})(?= ).* [\\d.]+$`).test(before.alt || '')))) power.is = { test: (unit) => LENGTHS.test(unit) || /^[mkMGT]?eV$/.test(unit) };
      const say = (y) => Object.assign(y, { alt: speech(y.tree), mathml: mathml(y.tree, false) });
      if (last.role === 'Formula' && last.tree && !last.display && last.mathml && !last.tree.fenced) {
        const row = last.tree.type === 'mrow' ? last.tree.kids : null;
        const unit = row ? row.at(-1) : last.tree;
        if (!isUnitOf(unit) || !power.is.test(unit.text)) continue;
        const raised = { type: 'msup', base: unit, script: power.script };
        if (row) row.splice(-1, 1, raised); else last.tree = raised;
        last.kids.push(...formula.kids);
        x.kids.splice(i--, 1);
        say(last);
        continue;
      }
      if (!last.pieces) continue;
      const signs = last.pieces.filter(isText);
      const letters = lettersAtEnd(signs);
      const n = letters.length;
      const name = letters.map((p) => p.text).join('');
      let front = `${before?.pieces ? `${wordsOf(before.pieces)} ` : ''}${wordsOf(signs.slice(0, signs.length - n))}`.trim();
      // (m²) in the head of a table; a bracket may close far from there
      const isInBrackets = /\($/.test(front) && /^\s*[)/]/.test(x.kids[i + 1]?.pieces ? wordsOf(x.kids[i + 1].pieces) : '');
      // other units may stand between it and its number, 5 W m⁻²
      let isBehindUnit = false;
      for (let unit; (unit = /(?:^|[\s\d·⋅./])([\p{L}μµ]{1,6})[\s·⋅./]*$/u.exec(front)?.[1]) && (UNITS.test(unit) || COUNTED.test(unit)); isBehindUnit = true) front = front.replace(/[\p{L}μµ]+[\s·⋅./]*$/u, '').trimEnd();
      const number = before?.role === 'Formula' && before.tree && (before.tree.kids?.at(-1) || before.tree);
      // 5 m³.h⁻¹
      if (before?.isUnitPower && /^[.·⋅]$/.test(front)) front = '';
      const isKnown = isNegative ? (name.length > 1 && name !== 'bar') || name === 'Å' || isBehindUnit || MEASURED_IN.test(front) : name.length > 1 && MEASURED_IN.test(front);
      const isCounted = isInBrackets || isKnown || (front ? /\d$/.test(front) : !!number && ((number.base || number).type === 'mn' || !!before.isUnitPower));
      if (!n || !isCounted || !(power.is.test(name) || (isNegative ? COUNTED.test(name) : /^(?:degrees?|Nm)$/.test(name)))) continue;
      const at = last.pieces.indexOf(letters[0]);
      formula.kids.unshift(leaf(last.pieces.splice(at)));
      formula.tree = { type: 'msup', base: { type: 'mi', text: name, upright: true, isUnit: true }, script: power.script };
      formula.isUnitPower = true;
      say(formula);
      if (!last.pieces.length) x.kids.splice(--i, 1);
    }
  });
}

/** Tables as their authors say they are, and the others the writer is not sure of, for the questions to the author. */
function settleTables(doc, builder) {
  builder.unsureTables = [];
  each(doc, (x) => {
    if (x.role !== 'Table') return;
    if (x.answer) {
      // by how it is told without its answer, as the question it was asked in
      const build = buildOf(x);
      applySaid(x, x.answer);
      const { answer, ...question } = questionAgain(x);
      builder.unsureTables.push({ element: x, event: x.event, build, ...question, said: { answer, file: x.answer.file, line: x.answer.line, typed: '!header' } });
      return;
    }
    settleNames(x);
    const question = x.event && questionOf(x);
    if (question) builder.unsureTables.push({ element: x, event: x.event, build: buildOf(x), ...question });
  });
}

/** Everything above, in the order it has to happen. Returns { doc, title, figures, links }. */
function finish(builder, placed, pdf) {
  keepTypedGaps(placed.pieces, builder.source);
  let doc = builder.document();
  settle();
  // the number of a section in the contents is none of a footnote
  if (builder.slides) {
    doc = findContents(doc, builder.source, builder.topLevel);
    for (const x of doc) if (x.role === 'TOC') x.isSlide = true;
  }
  dropMereLines(doc);
  findLateHeadings(doc, builder);
  findLateCaptions(doc, builder);
  groupCaptions(doc);
  markCodeFiles(doc, builder);
  readKeys(doc);
  indentCode(doc, builder.source);
  joinParts(doc);
  raisePowers(doc);
  findTypedNotes(doc);
  findFootNotes(doc);
  linkListedNotes(doc);
  /** Whether the author calls for one note at several places. */
  const isCalledAgain = /\\(?:footref|(?:foot|author)notemark\s*\[)/.test(builder.source.own().map((file) => builder.source.lines(file).join('\n')).join('\n'));
  linkNotes(doc, isCalledAgain);
  if (builder.source.uses('endnotes')) linkEndnotes(doc);
  linkMarksAgain(doc, isCalledAgain);
  partAffiliations(doc, builder.source);
  partMarks(doc);
  partSources(doc);
  tellLowered(doc);
  partLowered(doc);
  tellRaisedLetters(doc);
  // elsarticle repeats the title, smaller, on the sheets before the head
  const titles = doc.filter((x) => x.isTitle && firstText(x));
  const largest = maxOf(titles.map((x) => firstText(x).size));
  for (const x of titles) if (firstText(x).size < 0.95 * largest) x.isTitle = false;
  partCentred(doc, builder.source);
  const title = findTitle(doc, builder, placed, titleOfFile(pdf));
  joinCutSentences(doc, builder.source);
  // the titles of frames are the headings of slides: what looks like one elsewhere is a date, or the name of a box
  if (!builder.slides) {
    nameHeadings(doc, builder.source, builder.topLevel);
    nameParts(doc, builder.source, builder.topLevel);
    nameHandmade(doc, { inContents: (x) => inContents(x, builder.source), fonts: builder.record.fonts, at: builder.tree.at, isBoldPiece, source: builder.source, level: builder.topLevel });
    nameCounted(doc, { fonts: builder.record.fonts, isBoldPiece });
  }
  levelAppendices(doc);
  // \\keywords{}: a name with nothing behind it is the head of nothing
  doc.forEach((x, i) => { if (x.role === 'H' && !x.isTitle && doc[i + 1]?.role === 'H' && /^\s*(?:key\s?words?|index terms)[.:]?\s*$/i.test(textOf(x))) { x.role = 'P'; delete x.heading; } });
  if (title.element) titleFirst(doc, title.element, builder.maketitle, placed.pages);
  abstractAsShown(doc);
  doc = findContents(doc, builder.source, builder.topLevel);
  dropDots(doc);
  freeFloats(doc, builder.tree.at, builder.source);
  joinPaged(doc, builder.paged);
  joinDisplays(doc, builder.source);
  partNames(doc);
  partAtEmptyLines(doc, builder.source, builder.tree.at);
  // "Abstract \\\\ In this work" below another summary is a line of its own only now
  if (!builder.slides) for (const x of doc.slice(doc.findIndex((y) => y.role === 'H') + 1)) if (x.role === 'P' && !inContents(x, builder.source) && !/^\d/.test(textOf(x)) && UNNUMBERED.test(textOf(x).trim().normalize('NFC'))) Object.assign(x, { role: 'H', heading: { level: builder.topLevel } });
  abstractAsShown(doc);
  joinCentredLines(doc, builder.source);
  findTypedLists(doc);
  setLevels(doc, title.element);
  placeNotices(doc, builder, placed, title.element);
  describeOthers(doc);
  joinOverlays(doc, builder);
  dropFrames(doc, placed);
  signBoxes(doc, placed);
  joinGroups(doc);
  partMarksFromNumbers(doc);
  const links = findLinks(pdf, placed.pages, placed.streams, builder.record);
  noteDrawings(doc, placed, builder);
  partKeys(doc);
  joinSeconds(doc);
  joinAngles(doc);
  if (builder.isInEnglish()) tellDegrees(doc);
  joinMicro(doc);
  joinTens(doc);
  joinUnitPowers(doc);
  tellBarredDigits(doc);
  tellStruck(doc, placed.pieces);
  joinLoneStops(doc);
  tellNumbersByLook(doc, builder.record.fonts, placed.pieces, builder.source);
  const { source } = builder;
  builder.answers = gathered('answers', () => readAnswers(source.answers(), (tex) => source.writeOut(tex, source.definitions())), () => []);
  builder.weighs = readPaper(doc, builder.inDiagrams, (p) => isBoldPiece(p, builder.record.fonts), (p) => builder.standsIn(p), builder.answers);
  signsInTables(doc);
  tellIndents(doc);
  placeBadges(doc, builder, placed, title.element);
  pairCaptions(doc);
  tellBoxesAfloat(doc, builder);
  joinPictures(doc);
  const figures = describeFigures(doc, builder.inFormulas, builder);
  joinAddresses(doc, builder.source, builder.record.fonts);
  placeLinks(doc);
  tellBackLinks(doc);
  joinRepeatedLinks(doc, links);
  gatherLinks(doc, links);
  joinBreaks(doc);
  joinFirstLetters(doc, builder.source);
  joinLeaves(doc);
  dropBreakSigns(doc);
  orderStacks(doc, builder.source);
  splitFloats(doc);
  followLinks(doc, links);
  placeRemarks(doc, pdf, placed.pages);
  notesBehind(doc);
  joinBrokenCode(doc);
  if (BLANKS_IN_LAST_LETTERS) endLines(doc);
  markQuotations(doc, builder);
  joinMuteLinks(doc, links, placed.pieces);
  attempted('tellUnits', () => tellUnits(doc, (name) => source.uses(name)));
  attempted('tellAuthorMarks', () => tellAuthorMarks(doc));
  attempted('tellSignsOfNotes', () => tellSignsOfNotes(doc));
  attempted('tellSignsAtTables', () => tellSignsAtTables(doc));
  attempted('settleTables', () => settleTables(doc, builder));
  return { doc, title, figures, links };
}

module.exports = { finish, shortened, splitRunIn };
