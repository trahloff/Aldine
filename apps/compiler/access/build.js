/**
 * From what the engine did (record.js) and what stands on the pages
 * (place.js) to elements: paragraphs, headings, captions, lists, tables,
 * figures, notes and formulas, in the order they were made.
 */
const { asTypeset, argumentsFrom, argumentsInText, plain, letters, withoutComment, CAPTION_WORDS } = require('./source.js');
const { DrawnCalls } = require('./drawncalls.js');
const { LINK_ENDS, IN_LINE, utf8, inOutput, placeOf } = require('./record.js');
const { areLines, drawsBarBelow, drawsDot, drawsSign, holdsSquares, inFrame, isBlankSpace, isEmpty, isUnderscore, MathList, raiseTyped, row, rulesIn } = require('./mathlist.js');
const { isLeaf, partsOf } = require('./nodes.js');
const { mathml } = require('./mathml.js');
const { loneArrow, describeDiagram, arrowsOfCd } = require('./diagram.js');
const { typedFormula } = require('./typed.js');
const { isCite } = require('./citations.js');
/** What diagram() gives for an arrow alone. */
const ARROW = /^[=\u2190-\u21ff]$/;
const { boxOf, derivationsOf } = require('./derivations.js');
const { markFractions, standing } = require('./inference.js');
const { openCases, startsFormula, isOrdinal, isRule, lookForDots, speech, tellApart, tellBold, tellSans, wordOf } = require('./speech.js');
const { accentedLetter, circled, STROKES, XY_FONT } = require('./mathchars.js');
const { tagOf } = require('./languages.js');
const { nameUnits, unitsNamed } = require('./units.js');
const { joinNumbered, interpret, knowIndices, knowNotedNumbers, asMark, joinAccentedWords, joinCedillas, joinIid, joinTyped, joinThousands, keepNamesWhole, lookForLogic, readRange, readScripts, readRootUnits, readSpans } = require('./meaning.js');
const { clarify } = require('./clarify.js');
const { indexIn, indexOf, joinReactions, strokesOf, tellReactions } = require('./reactions.js');
const { isText, isImage, element, block, leaf, isInline, piecesOf, textPieces, firstText, lastText, wordsOf, textOf, find } = require('./elements.js');
const tables = require('./tables.js');
const { Slides, FRAME, UNCOVERED } = require('./slides.js');
const { gathered, making } = require('./guard.js');
const { nameOfKey, dashes, loneShapeName, signColour } = require('./keys.js');
const algorithms = require('./algorithms.js');
const { boxAround, append, maxOf, minOf, replace } = require('./lists.js');
const { labelled, wordsApart, wordsOfDrawing } = require('./drawings.js');

const FLOAT = /^(figure|SCfigure|wrapfigure|teaserfigure|marginfigure|sidewaysfigure|table|sidewaystable|wraptable|SCtable|margintable|floatingfigure|algorithm|breakablealgorithm|algorithm2e|listing|codelisting|program|floatrow|longtable|xltabular|(mp)?supertabular|(mp)?xtabular)\*?$/;
/** Lists whose entries have a bullet unless \item[] takes it away: a bullet that is no character was drawn. */
const OF_BULLETS = /^(?:itemize\*?|compactitem|asparaitem|IEEEitemize)$/;
const LIST = /^(itemize|enumerate|description|compactitem|compactenum|inparaenum|inparaitem|inparadesc|asparaenum|asparaitem|asparadesc|compactdesc|thebibliography|bibitemlist|IEEEitemize|IEEEenumerate|IEEEdescription|tablenotes|references|thenomenclature|itemize\*|enumerate\*|description\*)$/;
/** LaTeX's commands for headings, by level. */
const COMMAND_OF = ['part', 'chapter', 'section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph'];

/** How far apart, in points, the pieces of one drawn ground or line may be. */
const BETWEEN_PIECES = 2;

/** What stands in for a float when its caption comes from \captionof. */
const BOX = /^(minipage|center|flushleft|flushright|adjustbox|tcolorbox)$/;
const DRAWING = /^(tikzpicture|mplibcode|pgfpicture|picture|circuitikz|tikzcd|pspicture|axis|forest|[oO]verpic|quantikz|xy)\*?$/;
const ORCID = /^\[?(\d{4}[−-]){3}\d{3}[\dX]\]?$/;
/** Drawings that take alt and artifact among their options. */
const WITH_KEYS = /^(tikzpicture|mplibcode|circuitikz)$/;
/** The sign a package sets where it breaks a line of code that is too long. */
const BROKEN = /^[↪↩⤷↳➥]\s*→?$/;
const CODE = /^(verbatim|Verbatim|lstlisting|minted|BVerbatim|LVerbatim|alltt|semiverbatim|verbatimtab|boxedverbatim)\*?$/;
/** The environment around the whole text; pdfTeX's record closes it at once, LuaTeX's holds the text in it. */
const isDocument = (node) => node.kind === 'V' && node.text === 'document';
/** Environments made with \list that are no lists to a reader. */
/** The environments for what somebody else has said. */
const QUOTATION = /^(?:quote|quotation|verse|(?:foreign|hyphen)?display(?:c|text|textc)?quote|quoting)\*?$/;
const NO_LIST = /^(quote|quotation|verse|abstract|center|flushleft|flushright|proof|.*theorem.*)$/i;
const NUMBERED = /enum|bibl/;
/** The matrices of nicematrix. */
/** Environments of amsmath and mathtools for a formula of several lines. */
const IS_LINES = /^(aligned|alignedat|split|gathered|lgathered|rgathered|multlined)\*?$/;
const IS_NICE = /Nice(Matrix|Array)\*?$/;
/** Their \SubMatrix: a bracket, the first and the last cell, a bracket. */
const SUB_MATRIX = /\\SubMatrix\s*(?:\{(?:\\.|[^{}\\])*\}|\\[A-Za-z]+|\\?[^\sA-Za-z{}])\s*\{(\w+)-(\w+)\}\s*\{(\w+)-(\w+)\}/g;
/** A formula is told as it is typed up to this many characters. */
const MOST_TYPED = 1000;
/** The source before a drawing that the author has typed. */
const DRAWN_BY_HAND = /\\(begin\s*\{[^{}]*(picture|tikz|axis|forest|diagram|graph|chart|plot|sequence|timing|circuit|xy|cd)[^{}]*\}|tikz|pgf)[^\\]*$/i;
/** The same anywhere in an argument. */
const TYPED = /\\(begin\s*\{[^{}]*(picture|tikz|axis|forest|diagram|graph|chart|plot|sequence|timing|circuit|xy|cd)[^{}]*\}|tikz|pgf)/i;
const MONOSPACED = /tt|lmtk|ecst|ecit\d|mono|courier|consol|code|^pcr[rb]|zi4|^fvm[mb]/i;
/** A caption with its number, "Listing 3: Milling". */
const NUMBERED_LABEL = /^\p{L}[\p{L} ]*\s\d[\d.]*\s?[:.]?\s+\S/u;
/** The number before the words of a caption: "Figure 3:", "(a)". */
const LABEL = /^\s*(?:(?:\([\p{L}\d]{1,4}\)|\p{L}+\.?\s*[\p{L}]?[\d.]*\d[\p{L}]?)\s*)?[.:–—]?\s*/u;
/** Formulas that are only a sign in front of a list item. */
const BULLET_WORDS = /^(bullet|star|dot|minus|composed with|circle|triangle|(black |white )?square|diamond|dagger|double dagger|section|paragraph)/;
/** A sign between the two sides of an equation. */
const RELATION_ALONE = /^[:=≔≕≤≥<>≈∼≃≅≡∝→⇒⇔↔≠⩽⩾≲≳⊂⊃⊆⊇⊊⊋∈∋⊢⊨≺≻≼≽⪯⪰≪≫↦⟶⟹⟸⟺⊑⊒≍]{1,3}$/;
/** The end of a length or an angle whose square or cube is meant: cm, arcmin. */
const LENGTH = /(?:^|[^\p{L}])(?:[munpfkcdμµ]?m|[kMG]?pc|Å|arcmin|arcsec|deg|inch|in|ft|km|au|AU)$/u;
const NOTE_MARK = /^[\da-z*∗⋆†‡§¶‖]$/;
/** Whether pieces draw something that can be seen: a picture, or paths, whose parts may be pieces of their own. */
function isDrawn(pieces, size) {
  const boxes = pieces.filter((p) => p.kind === 'W' && p.box).map((p) => p.box);
  const reach = (i) => maxOf(boxes.map((b) => b[i + 2])) - minOf(boxes.map((b) => b[i]));
  return pieces.some(isImage) || (boxes.length > 0 && Math.max(reach(0), reach(1)) > 0.2 * size);
}
/** Whether pieces draw more than a box, a circle or a ground around letters or a line across them: a gate, a wire, a stroke through. */
function hasLinesOfItsOwn(pieces) {
  const letters = pieces.filter((p) => isText(p) && p.text && p.px !== undefined);
  const isOwn = ({ path }) => {
    if (!path?.length || path.every((x) => x.op === 're')) return false;
    const points = path.flatMap((x) => (x.op === 'h' ? [] : [x.points?.at(-1)])).filter(Boolean);
    let at = null;
    let first = null;
    const isAslant = path.some((x) => {
      const to = x.op === 'h' ? first : x.points?.at(-1);
      if (x.op === 'm') first = to;
      const is = 'lh'.includes(x.op) && at && to && Math.abs(to[0] - at[0]) > 0.3 && Math.abs(to[1] - at[1]) > 0.3;
      if (to) at = to;
      return is;
    });
    const curves = path.filter((x) => 'cvy'.includes(x.op)).length;
    const isClosed = path.some((x) => x.op === 'h') || (points.length > 3 && Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]) < 0.3);
    // a line under or over the letters
    const isLevel = points.every((q) => Math.abs(q[1] - points[0][1]) < 0.3) && letters.some((p) => minOf(points.map((q) => q[0])) < (p.px + p.px2) / 2 && maxOf(points.map((q) => q[0])) > (p.px + p.px2) / 2);
    return isAslant || (curves > 0 && curves < 4) || (!isClosed && !isLevel);
  };
  return pieces.some((p) => !isText(p) && (p.shapes || []).some(isOwn));
}
/** The sign of a drawing that is a circle around one number or letter, as \textcircled sets it: ①. Else null: what other lines mean nobody can say. */
function circledIn(pieces, fonts) {
  const signs = pieces.filter((p) => isText(p) && p.text && p.px !== undefined);
  const whole = circled(signs.map((p) => p.text).join(''));
  const lines = pieces.filter((p) => !signs.includes(p) && (p.kind === 'R' || p.box || STROKES.test(fonts[p.font])));
  if (!whole || !lines.length) return null;
  let circle = null;
  // \circle: one character of its font, drawn around its place
  if (lines.length === 1 && lines[0].kind === 'G') {
    const [{ code, px, px2, py }] = lines;
    if (code > 95 && code < 112) circle = { x: px, y: py, r: (px2 - px) / 2 };
  } else if (lines.every((p) => p.kind === 'W')) {
    const ops = pieces.filter((p) => p.kind === 'W').flatMap((p) => (p.stream?.operators || []).filter((o) => o.owner === p).map((o) => o.op));
    const [x0, y0, x1, y1] = boxAround(lines.map((p) => p.box));
    if (ops.filter((op) => op === 'c').length === 4 && ops.filter((op) => op === 'm').length < 3 && !ops.some((op) => /^(l|re|v|y)$/.test(op)) && Math.abs(x1 - x0 - y1 + y0) < 0.1 * (x1 - x0)) circle = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, r: (x1 - x0) / 2 };
  }
  const [from, to] = [signs[0].px, signs.at(-1).px2];
  const isAround = circle && from > circle.x - circle.r && to < circle.x + circle.r && Math.abs((from + to) / 2 - circle.x) < 0.4 * circle.r && Math.abs(signs[0].py + 0.35 * signs[0].size - circle.y) < 0.5 * circle.r;
  return isAround ? whole : null;
}
/** What algorithms set before a comment. */
const COMMENT_SIGN = /^[▷▹⊳]$/;
const NOT_DESCRIBED = 'drawing without a description';
const AUTHOR_MARKS = /^[\p{L}\d*∗⋆†‡§¶‖#⊥✉♣♠♡♢♥♦,;.()[\]\s]*$/u;
/** Anything that only spaces a formula. */
const SPACING = new Set(['sp', 'kern', 'style', 'disc', 'lit']);

/** A call's name: the first word of its text. */
const callOf = (x) => (x.kind === 'X' ? x.event.text.split(' ')[0] : '');

/** What separates the options of a call: commas outside braces. */
function* optionsIn(text) {
  let depth = 0;
  let from = 0;
  for (let i = 0; i <= text.length; i++) {
    if (text[i] === '\\') { i++; continue; }
    if (text[i] === '{') depth++;
    else if (text[i] === '}') depth--;
    else if (i === text.length || (text[i] === ',' && depth <= 0)) { yield text.slice(from, i); from = i + 1; }
  }
}

/** The value of a key, also with PGF's /.try: '' for one without a value, undefined when it is not there. */
function option(options, key) {
  let value;
  // handed on as one group: \includegraphics[{alt=…,width=…}]
  const parts = optionsIn(options).flatMap((x) => (/^\s*\{[\s\S]*\}\s*$/.test(x) ? optionsIn(x.trim().slice(1, -1)) : [x]));
  for (const part of parts) {
    const [name, ...rest] = part.split('=');
    if (name.trim() !== key && name.trim() !== `${key}/.try`) continue;
    const v = rest.join('=').trim();
    value = /^\{[\s\S]*\}$/.test(v) ? v.slice(1, -1).trim() : v;
  }
  return value;
}

/** What the options of the drawing in an author's command say of it; '' for one that only decorates, undefined for nothing. */
function descriptionIn(body, source) {
  const m = /\\(?:begin\s*\{(?:tikzpicture|circuitikz)\}|tikz(?![A-Za-z]))/.exec(body);
  if (!m) return undefined;
  const options = argumentsFrom(body, m.index + m[0].length, 1).options.join(',');
  if (![undefined, 'false'].includes(option(options, 'artifact'))) return '';
  const said = option(options, 'alt');
  return said === undefined ? undefined : source.wordsOf(said);
}

/** The number of a displayed formula: amsmath sets it inside its environment. */
function numberIn(node) {
  for (const x of node.seq) {
    if (x.kind === 'Q') return x;
    const inner = x.kind === 'V' && numberIn(x);
    if (inner) return inner;
  }
  return null;
}

/** More letters than this in an array of words, and nobody follows it as one formula. */
const MOST_IN_ARRAY = 150;
const NUMBER = /^(\([A-Z]?\.?\d+(\.\d+)*[a-z′]?\)|\[\d+(\.\d+)*\])$/;
/** The numbers a box holds, each on a line of its own: { text, y, size }. */
function numbersIn(pieces) {
  const lines = [];
  for (const p of pieces.filter(isText)) {
    if (lines.length && Math.abs(lines.at(-1).y - p.y) < 0.5 * p.size) lines.at(-1).text += p.text.trim(); else lines.push({ text: p.text.trim(), y: p.y, size: p.size });
  }
  return lines;
}
/** The numbers at the edges of a displayed formula's lines, by a gap wider than any inside: { text, y, size }. */
function numbersAtEdge(pieces) {
  const text = pieces.filter((p) => isText(p) && p.stream?.page && p.x !== undefined && p.text);
  const out = [];
  for (const [i, p] of text.entries()) {
    if (!'(['.includes(p.text[0])) continue;
    let j = i;
    let s = p.text;
    while (!/[)\]]$/.test(s) && s.length < 12 && text[j + 1] && Math.abs(text[j + 1].y - p.y) < 0.1 * p.size && Math.abs(text[j + 1].x - text[j].x2) < 0.4 * p.size) s += text[++j].text;
    if (!NUMBER.test(s)) continue;
    const line = text.filter((q, k) => (k < i || k > j) && q.stream === p.stream && Math.abs(q.y - p.y) < 3 * p.size);
    const before = line.filter((q) => q.x < p.x).map((q) => p.x - q.x2);
    const after = line.filter((q) => q.x >= p.x).map((q) => q.x - text[j].x2);
    if (line.length && ((!after.length && minOf(before) > 0.8 * p.size) || (!before.length && minOf(after) > 0.8 * p.size))) out.push({ text: s, y: p.y, size: p.size });
  }
  return out;
}
/** The letters that end a proof. */
const ENDS_PROOF = /^[□■∎◻◼]$/;
/** Takes the last sign of a tree out of it where it is `sign`, also in the last cell of its lines. */
function withoutLast(x, sign) {
  const isBlank = (y) => !y || y.type === 'mspace' || (y.type === 'mtext' && !y.text.trim());
  const cells = x.type === 'mtable' ? x.rows.flat().filter(Boolean) : x.type === 'mrow' ? x.kids : [];
  const last = cells.findLast((y) => !isBlank(y));
  if (!last) return;
  if (last.text?.trim() !== sign) { withoutLast(last, sign); return; }
  if (x.type === 'mrow') x.kids.splice(x.kids.lastIndexOf(last)); else Object.assign(last, { type: 'mrow', text: undefined, kids: [] });
}
/** The number of a formula in its tree: no factor. The square of \qedhere stands there too, and is none; other words of \tag* are read as they are. */
const numbered = (text) => {
  const number = /^(?:[□■∎◻] ?)?(?:\((.*[\p{L}\p{N}*].*)\)|\[([A-Z]?\.?\d[\d.]*[a-z′]?)\]|([\p{L}\p{N}*.′-]{1,6}))$/u.exec(text);
  return { type: 'mtext', text: ` ${text}`, ...(number && { number: number[1] ?? number[2] ?? number[3] }) };
};
/** Tells of a display by its source which of its numbers name what is used in a line, \text{(A\ref{key})}: all where the lines have none, else those with such a letter. */
function namesTyped(tex) {
  const letters = /\\tag\b/.test(tex) ? [] : [...tex.matchAll(/\\(?:text|textrm|textup|mbox|hbox)\s*\{\s*\(([A-Z]?)(?=\d|\\ref\b)/g)].map((m) => m[1]);
  const isBare = letters.length > 0 && /\*\}\s*$/.test(tex);
  return (number) => isBare || letters.some((c) => c && number.startsWith(`(${c}`));
}
/** A display whose lists hold its number, as with split and multline: the number at the end of it, or of its last cells, told as one. */
function numberMarked(x) {
  if (x?.type === 'mtext' && !x.number && !x.isTyped && NUMBER.test(x.text.trim())) return numbered(x.text.trim());
  if (x?.type === 'mrow' && x.kids.length) return { ...x, kids: [...x.kids.slice(0, -1), numberMarked(x.kids.at(-1))] };
  if (x?.type === 'mtable') return { ...x, rows: numberBehind(x.rows).map((r) => (r.length ? [...r.slice(0, -1), numberMarked(r.at(-1))] : r)) };
  return x;
}
/** The lines of a multline, one cell each: a number on the left stands before the first, but is said behind the last. */
function numberBehind(rows) {
  let number = '';
  const without = (x) => {
    const [first, ...more] = x?.type === 'mrow' ? x.kids : [];
    if (!first) return x;
    if (!more.length || first.type !== 'mtext' || !NUMBER.test(first.text.trim())) return { ...x, kids: [without(first), ...more] };
    number = first.text.trim();
    return { ...x, kids: more[0].type === 'mspace' ? more.slice(1) : more };
  };
  if (rows.length < 2 || rows.some((r) => r.length !== 1)) return rows;
  const first = without(rows[0][0]);
  return number ? [[first], ...rows.slice(1, -1), [{ type: 'mrow', kids: [rows.at(-1)[0], numbered(number)].filter(Boolean) }]] : rows;
}
/** \textbf{r'} in a formula: a letter and the apostrophe of a text, which is its prime there. */
function tellTypedPrimes(x) {
  if (!x) return;
  const [, letter, primes] = (x.type === 'mtext' && /^\s*(\p{L})([’']{1,3})\s*$/u.exec(x.text)) || [];
  if (letter) {
    const said = x.isInBold && { said: `bold ${/\p{Lu}/u.test(letter) ? 'capital ' : ''}${letter}` };
    Object.assign(x, { type: 'msup', base: { type: 'mi', text: letter, upright: true, ...said }, script: { type: 'mo', text: '′″‴'[primes.length - 1] } });
    delete x.text;
    delete x.isInBold;
    return;
  }
  if (!isLeaf(x.type)) for (const y of [...['base', 'script', 'low', 'high', 'top', 'bottom', 'to'].map((k) => x[k]), ...(x.kids || []), ...(x.rows || []).flat()]) tellTypedPrimes(y);
}
/** Two systems or tables beside each other: between them is more than a comma, or c = d and e = f are one. */
function partTables(x) {
  const isTable = (y) => y?.type === 'mtable' || (y?.type === 'mrow' && !y.fenced && !y.named && y.kids.filter((k) => k.type !== 'mspace').length === 1 && isTable(y.kids.find((k) => k.type !== 'mspace')));
  if (x.type === 'mrow') {
    for (let i = x.kids.length - 1; i > 0; i--) {
      if (!isTable(x.kids[i])) continue;
      let before = i - 1;
      while (before >= 0 && (x.kids[before].type === 'mspace' || (x.kids[before].type === 'mtext' && !x.kids[before].text.trim()))) before--;
      if (isTable(x.kids[before])) x.kids.splice(before + 1, i - before - 1, { type: 'mspace', said: '; next,' });
    }
  }
  for (const y of [...(x.kids || []), ...(x.rows || []).flat(), x.base, x.top, x.bottom]) if (y) partTables(y);
}
/** Says of `names` that they are bold where they are. */
function tellBoldNames(x, names) {
  if (!x) return;
  if (x.isInBold && names.has(x.text.trim())) Object.assign(x, { type: 'mi', text: x.text.trim(), upright: true, said: `bold ${x.text.trim()}` });
  for (const y of [...['base', 'script', 'low', 'high', 'top', 'bottom', 'to'].map((k) => x[k]), ...(x.kids || []), ...(x.rows || []).flat()]) tellBoldNames(y, names);
}
const wordsIn = (x) => (x ? (x.text || '') + (isLeaf(x.type) ? '' : ['base', 'script', 'low', 'high', 'top', 'bottom', 'to'].map((k) => wordsIn(x[k])).join('') + (x.kids || (x.rows || []).flat()).map(wordsIn).join('')) : '');

/** Whether a formula is only a number. */
const isPlainNumber = (x) => /^[\u2212+]?[\d.,]*\d[\d.,]*$/.test(wordsIn(x)) && [x, ...(x.kids || [])].every((k) => ['mrow', 'mn', 'mo'].includes(k.type)) && !(x.kids || []).some((k) => k.kids);

/** Whether a formula is only a number in words, 43^{rd}, or the end of one whose digits stand before it. */
const isPlainOrdinal = (x) => { const [one, more] = x?.kids || [x]; return !more && one?.type === 'msup' && (one.base?.type === 'mn' || !wordsIn(one.base)) && isOrdinal(one.base, one.script, true); };

/** The same in brackets, as a standard error stands under its estimate. */
const isBracketed = (x) => /^[([][\u2212+]?[\d.,]*\d[\d.,]*[)\]]$/.test(wordsIn(x)) && x.kids.every((k) => ['mn', 'mo'].includes(k.type));

/** Whether what a call sets, as a caption with LuaTeX, stands inside a node, but in no environment within it. */
const hasRegion = (node, text) => node.seq.some((x) => typeof x !== 'number' && x.kind !== 'X' && x.kind !== 'V' && ((x.kind === 'Y' && x.text === text) || hasRegion(x, text)));
/** The calls inside a node, but in those of the kind `but`. */
const within = (node, but) => node.seq.flatMap((x) => (typeof x === 'number' || x.kind === but ? [] : x.kind === 'X' ? [x] : within(x, but)));

/** Characters in a sign the author draws; a picture with letters has more. */
const MOST_IN_SIGN = 8;
/** What is said before the letters of such a sign when lines are drawn at them. */
const SIGN_WITH = 'drawing with';

/** Signs whose character a screen reader may keep to itself. */
const SIGN_NAMES = [['check mark', [0x2705, 0x2713, 0x2714, 0x1f5f8]], ['cross', [0x2613, 0x2715, 0x2716, 0x2717, 0x2718, 0x274c, 0x1f5d9, 0x1f5f4]]];

/** So many times as wide as what stands in the margin is something that does not. */
const TITLE_WIDTH = 2;

/** What ∼ alone stands before in a sentence where it says "about": a number, also in words, or a unit as in "the first ∼ Myr". */
/** What no number counts. */
const LINKING = /^(and|or|for|to|in|of|on|at|by|as|is|are|was|were|with|from|than|the|a|an|respectively|when|where|while|which|that|if|but|has|have|gives?|yields?|et|und|y|e)$/;
const ABOUT = /^(\d|(a few|few|half|one|two|three|four|five|six|seven|eight|nine|ten|twenty|hundreds?|thousands?|millions?|[kMGTmμµn]?(yr|pc|eV|Hz|Pa|Jy|m|s|W|K)|cm|au|AU|days?|hours?|years?|minutes?|percent)(?![\p{L}\d]))/u;

/** How many characters a box holds. */
const charsIn = (x) => (!x || typeof x !== 'object' ? 0 : x.c !== undefined ? 1 : Object.values(x).reduce((n, y) => n + charsIn(y), 0));
/** A formula's list with the numbers of its `count` diagrams in the place of their boxes, and between them the lists of the rest; null when the boxes are others. */
function partedAtBoxes(list, count) {
  const out = [];
  let n = 0;
  for (const x of list) {
    // \Bigl( is a box too, with one sign in it
    if ((x.t === 'vc' || x.n?.x) && !x.u && !x.b && charsIn(x) > 1) out.push(n++);
    else if (Array.isArray(out.at(-1))) out.at(-1).push(x); else out.push([x]);
  }
  return n === count ? out : null;
}
/** By how many degrees to the left a character is turned on the page; signs are turned in whole eighths. */
const angleOf = (p) => (p?.frame ? (Math.round((Math.atan2(p.frame[1], p.frame[0]) * 180) / Math.PI / 45) * 45 + 360) % 360 : 0);
/**
 * The characters of a formula's list that \rotatebox turned, with their angles:
 * the n-th of a font and code in the list is the n-th of them on the page. In a
 * table that stands sideways nothing is turned against what stands before it.
 */
function turnedIn(list, text, listAt) {
  if (!list || !text.some(angleOf)) return null;
  const all = text.map(angleOf);
  const own = text[0].follows?.frame && !text.includes(text[0].follows) ? angleOf(text[0].follows) : all.includes(0) ? 0 : all[0];
  // where letters are turned with the signs all of it is, \rotatebox{90}{$a \to b$}
  const letters = new Set(text.flatMap((p, i) => (/[\p{L}\p{N}]/u.test(p.text || '') ? [all[i]] : [])));
  return onPageIn(list, text, listAt, (p, i) => (letters.has(all[i]) ? 0 : (all[i] - own + 360) % 360));
}
/** The letters of a list that \reflectbox mirrors, one or a few of them: a paper that does so has the plain letter, too. */
function mirroredIn(list, text, listAt) {
  const isLetter = (p) => /^\p{L}$/u.test(p.text || '') && !/\p{Lm}/u.test(p.text);
  const isMirrored = (p) => isLetter(p) && p.frame[0] < 0 && p.frame[3] > 0 && Math.abs(p.frame[1]) < 0.1 * p.frame[3];
  const before = text[0]?.follows;
  return list && text.some(isMirrored) && !(before?.frame && !text.includes(before) && isMirrored(before)) && text.filter(isMirrored).length < Math.max(4, text.filter(isLetter).length) ? onPageIn(list, text, listAt, (p) => (isMirrored(p) ? 1 : 0)) : null;
}
/** Whether a character is a hat or a check, by its text: that of a small one has its letter with it. */
const markOf = (text) => /[\^ˆˇ\u0302\u030c]/.exec((text || '').normalize('NFD'))?.[0].replace(/[ˆ\u0302]/, '^').replace('\u030c', 'ˇ');
/**
 * The characters of a list that stand upside down where no letter does, the hat of a \widecheck made with \scalebox{1}[-1], with
 * how many letters each has below it. `accentOf` tells the accent of a list, which the page has in another size.
 */
function upendedIn(list, text, listAt, accentOf) {
  const isUpended = (p) => p.frame[3] < 0 && Math.abs(p.frame[1]) < 0.1 * Math.abs(p.frame[3]);
  return list && text.some(isUpended) && !text.some((p) => /(?!\p{Lm})\p{L}/u.test(p.text || '') && !markOf(p.text) && isUpended(p)) ? onPageIn(list, text, listAt, (p) => {
    if (!isUpended(p)) return 0;
    const [left, right] = [Math.min(p.px, p.px2), Math.max(p.px, p.px2)];
    const isBelow = (q) => /(?!\p{Lm})\p{L}/u.test(q.text || '') && Math.abs(q.py - p.py) < 2 * p.size && (q.px + q.px2) / 2 > left && (q.px + q.px2) / 2 < right;
    return Math.max(1, text.filter(isBelow).length);
  }, accentOf) : null;
}
/** Sets such an accent, which stands over an empty box behind its letters, over these: `below` of them. */
function setAccents(x) {
  if (!x || typeof x !== 'object') return;
  const kids = x.kids || [];
  for (let i = 0; i < kids.length; i++) {
    const holder = /^m(sub|sup|subsup)$/.test(kids[i].type) ? kids[i] : null;
    let mark = holder ? holder.base : kids[i];
    while (mark?.type === 'mrow' && mark.kids.length === 1) [mark] = mark.kids;
    if (!mark?.below || !isEmpty(mark.base) || i < mark.below || !kids.slice(i - mark.below, i).every((k) => k.type === 'mi')) continue;
    const letters = kids.splice(i - mark.below, mark.below);
    i -= mark.below;
    mark.base = letters.length > 1 ? row(letters) : letters[0];
    if (holder) holder.base = mark; else kids[i] = mark;
  }
  partsOf(x).forEach(setAccents);
}
/**
 * What `valueOf(piece, i)` finds for the characters of a list, by the n-th of each on the page; without those it finds nothing for.
 * A box in a formula, \reflectbox{$P$}, comes to the page before the rest of its line: what stands in a formula of its own is
 * counted within that one, whose moment its characters have. With `accentOf` hats and checks are counted by themselves.
 */
function onPageIn(list, text, listAt, valueOf, accentOf = null) {
  const inner = new Map(); // moment -> the list of the formula made then
  const find = (x) => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) for (const y of x) if (y?.t === '$' && y.s % 2 === 0 && !inner.has(y.n) && listAt(y.n)) { inner.set(y.n, listAt(y.n)); find(inner.get(y.n)); }
    Object.values(x).forEach(find);
  };
  find(list);
  const charsOf = (x) => (!x || typeof x !== 'object' ? [] : x.c !== undefined && x.f !== undefined ? [x] : Object.values(x).flatMap(charsOf));
  const onPage = new Map();
  text.forEach((p, i) => { const key = `${inner.has(p.moment) ? p.moment : ''} ${(accentOf && markOf(p.text)) || `${p.font} ${p.code}`}`; if (!onPage.has(key)) onPage.set(key, []); onPage.get(key).push(valueOf(p, i)); });
  const out = new Map();
  const done = new Set(); // the lists of an alignment have those in its cells once more
  const visit = (x, moment = '') => {
    if (!x || typeof x !== 'object') return;
    const take = (char, key) => { const own = onPage.get(`${moment} ${key}`); const value = (own?.length ? own : onPage.get(` ${key}`))?.shift(); if (value) out.set(char, value); };
    if (x.c !== undefined && x.f !== undefined) { take(x, `${x.f} ${x.c}`); return; }
    const mark = accentOf && x.t === 'acc' && x.a && markOf(accentOf(x.a));
    if (mark) { take(x.a, mark); visit({ ...x, a: null }, moment); return; }
    if (!Array.isArray(x)) { Object.values(x).forEach((y) => visit(y, moment)); return; }
    if (done.has(x)) return;
    done.add(x);
    // what stands between the signs of a formula in a box is told by its own list
    for (let i = 0; i < x.length; i++) {
      const own = x[i]?.t === '$' && x[i].s % 2 === 0 && inner.get(x[i].n);
      if (!own) { visit(x[i], moment); continue; }
      visit(own, x[i].n);
      // the box has the same characters once more
      const twins = charsOf(own);
      while (i + 1 < x.length && x[i + 1]?.t !== '$') for (const char of charsOf(x[++i])) { const n = twins.findIndex((y) => y.f === char.f && y.c === char.c); const [twin] = n < 0 ? [] : twins.splice(n, 1); if (out.has(twin)) out.set(char, out.get(twin)); }
    }
  };
  visit(list);
  return out.size ? out : null;
}

/** "TABLE I" and the title below it, which IEEEtran sets as two paragraphs and threeparttable parts from each other, are one caption. */
function joinCaptionParts(kids) {
  const isLabel = (x) => /^\s*\p{L}+\.?\s*(?:[A-Z]?[\d.]+|[IVXLC]+)\s*(?:[.:]\s*)?$/u.test(textOf(x));
  const captions = kids.filter((x) => x.role === 'Caption');
  for (const x of captions) {
    if (!kids.includes(x) || !isLabel(x)) continue;
    const a = firstText(x);
    const title = captions.find((y) => {
      const b = firstText(y);
      return y !== x && kids.includes(y) && !isLabel(y) && a?.stream === b?.stream && a.y > b.y && a.y - b.y < 2.5 * a.size;
    });
    if (!title) continue;
    const first = firstText(title);
    first.space = true;
    append(x.kids, title.kids);
    kids.splice(kids.indexOf(title), 1);
  }
}

/** The corner drawn for the restriction of a measure, μ⌞A. */
const RESTRICTED = { type: 'mo', text: '⌞', role: 'rel', said: 'restricted to' };

/** Whether lines are a corner as high as a letter and open to the upper right: one line up, and one to the right from its foot. */
function isCorner(pieces) {
  const lines = [];
  for (const p of pieces) {
    if (isText(p) || isImage(p)) return false;
    if (p.kind === 'R' && p.box) { const [x0, y0, x1, y1] = p.box; const isUp = y1 - y0 > x1 - x0; lines.push(isUp ? [[(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1]] : [[x0, (y0 + y1) / 2], [x1, (y0 + y1) / 2]]); continue; }
    for (const { path, op } of p.shapes || []) {
      if (!path || !/^[Ss]$/.test(op) || path.some((o) => !/^[ml]$/.test(o.op))) return false;
      path.forEach((o, i) => { if (o.op === 'l' && i) lines.push([path[i - 1].points.at(-1), o.points[0]]); });
    }
  }
  if (lines.length !== 2) return false;
  const [up, along] = Math.abs(lines[0][0][0] - lines[0][1][0]) < 0.3 ? lines : [lines[1], lines[0]];
  const [height, width] = [Math.abs(up[0][1] - up[1][1]), Math.abs(along[0][0] - along[1][0])];
  const isStraight = Math.abs(up[0][0] - up[1][0]) < 0.3 && Math.abs(along[0][1] - along[1][1]) < 0.3;
  const isAtFoot = Math.abs(up[0][0] - Math.min(along[0][0], along[1][0])) < 0.8 && Math.abs(Math.min(up[0][1], up[1][1]) - along[0][1]) < 0.8;
  return isStraight && isAtFoot && height > 2 && height < 14 && width > 0.5 * height && width < 2 * height;
}

/** Of more pictures than this in one float the names are not looked for beside others. */
const MOST_PICTURES = 40;

/** More drawings than this in one formula are not looked for one by one. */
const MOST_XY = 60;
/** The title of a theorem-like environment that is one for proofs. */
const IS_PROOF = /^\s*(?:\\\w+\s*)*(?:proof|beweis|preuve|démonstration|demostraci|dimostrazione|demonstraç)/i;

class Builder {
  constructor({ record, tree, placed, source, notes, wordsOfForm }) {
    knowIndices(source.indexed());
    knowNotedNumbers(source.hasNotedNumbers());
    /** Whether the formula before the next one has an integral. */
    Object.assign(this, { record, tree, placed, source, notes, wordsOfForm });
    this.calls = new DrawnCalls(source, (name) => DRAWING.test(name));
    /** The events of drawings shown where they were not made. */
    this.copied = new Set();
    this.math = new MathList({ isWord: (word) => source.isWord(word), hasWord: (word) => source.words().has(word), isShortName: (word, isAmount) => source.isShortName(word, isAmount), isOfPlaces: (word) => source.isOfPlaces(word), isNameBelow: (word) => source.isNameBelow(word), isBoldName: (word) => source.isBoldName(word), isScriptName: (word) => source.isScriptName(word), isBoardName: (word) => source.isBoardName(word), isBoardPair: (word) => source.isBoardPair(word), isFacedName: (face, word) => source.isFacedName(face, word), isBegunInScript: (word) => source.isBegunInScript(word), isCalled: (word) => source.isCalled(word), isSquareInBold: (run) => source.isSquareInBold(run), isElement: (run) => source.isElement(run), isBoldProduct: (word) => source.isBoldProduct(word), isBehindLetter: (word) => source.isBehindLetter(word), isFactorWith: (word, index) => source.isFactorWith(word, index), countsBoth: (word) => source.countsBoth(word), arePlaces: (word) => source.arePlaces(word), isAbroad: () => source.isAbroad(), isOrdinal: () => source.countsWithTh(), isGiven: (word) => source.namesGiven().get(word) === 'given', typesPart: (name) => source.types(name), setsApart: (one, other) => source.setsApart(one, other), hasSpheres: ['sphere', 'spheres'].some((word) => source.words().has(word)), hasUnits: ['siunitx', 'SIunits', 'siunits', 'units', 'physunits', 'unitsdef'].some((name) => source.uses(name)), isSans: source.uses('sfmath'), fonts: record.fonts, told: (f, c) => record.meanings.get(`${f} ${c}`), meaning: placed.meaning, formula: (t) => this.nestedFormula(t), formulas: record.formulas });
    const letters = new Map();
    for (const p of placed.pieces) if (isText(p)) for (const c of p.text) letters.set(c, (letters.get(c) || 0) + 1);
    tellApart((c) => letters.get(c) || 0);
    this.math.typedPhrases = source.phrasesInFormulas();
    // what amsmath sets to measure an accent, the plain letter alone, nobody sees
    const printed = new Set(placed.pieces.map((p) => p.moment));
    const formulas = record.formulas.filter((list, moment) => printed.has(moment) || !(list?.length === 1 && list[0].n?.c !== undefined && !list[0].u && !list[0].b));
    const sans = this.math.inTwoFaces(formulas);
    tellSans(sans);
    this.math.twoFaces = new Set(sans);
    tellBold(source.saysBold() ? { has: () => true } : this.math.notInBold(formulas));
    const signs = this.math.signsOf(formulas);
    this.math.twoScripts = this.math.inTwoScripts(signs);
    this.math.twoWeights = this.math.inTwoWeights(signs);
    lookForLogic(letters);
    lookForDots([...letters.keys()].some((c) => /[˙\u0307]/.test(c.normalize('NFD'))) && (letters.has('·') || letters.has('⋅')));
    /** Characters of formulas nobody can name: "font code" -> where the last one is. */
    this.unknown = new Map();
    /** The float being built. */
    this.float = null;
    /** "file line" of the source -> how many pictures it has put in. */
    this.onLine = new Map();
    /** Drawings in formulas: their figures, which stand in the formula's words. */
    this.inFormulas = [];
    this.readCalls();
    /** What makes slides of beamer, null for other documents. */
    this.slides = Slides.of(this);
  }

  event(moment) { return this.record.events[moment]; }
  made(moment) { return this.placed.byMoment[moment] || []; }

  /** Everything made while `node` was open, inner nodes included, without what the output routine made. */
  under(node) {
    const out = [];
    const visit = (n) => {
      for (const x of n.seq) {
        if (typeof x === 'number') append(out, this.made(x));
        else if (x.kind !== 'X' && x.kind !== 'O') visit(x);
      }
    };
    visit(node);
    return out;
  }

  /** Whether a moment lies in a formula itself: a table and a box in one hold text. */
  isInFormula(moment) {
    for (let n = this.tree.at[moment]; n; n = n.up) {
      if ('MQD'.includes(n.kind)) return true;
      if ('PC'.includes(n.kind) || (n.kind === 'V' && /^(minipage|adjustbox)$/.test(n.text))) return false;
    }
    return false;
  }

  /** Finds the headings and captions called for, and where in the source their words stand. */
  readCalls() {
    /** [{ level, moment, event, args, found }] */
    this.headings = [];
    this.pictures = [];
    this.inDiagrams = new Map();
    this.captions = [];
    /** The calls of \subfloat and its like, whose words are options or the first argument. */
    this.partCalls = [];
    this.titles = [];
    const languages = [];
    let entitled = true;
    /** The first \maketitle. */
    this.maketitle = null;
    this.ranges = new Map();
    const span = (args, more) => {
      if (args?.from === undefined) return;
      if (!this.ranges.has(args.file)) this.ranges.set(args.file, []);
      this.ranges.get(args.file).push({ from: args.from, to: args.to, ...more });
    };
    const begin = this.record.events.findIndex((e) => e?.code === 'V' && e.text === 'document');
    const readCall = (event, moment) => {
      if (event?.code === 'Y' && /^H\d$/.test(event.text)) {
        // the author's own \section that calls LaTeX's is one with it
        const outer = this.headings.at(-1);
        const isSame = outer?.event.code === 'X' && outer.event.file === event.file && outer.event.line === event.line && !this.anythingMade(outer.moment, moment);
        event.heading = isSame ? outer : { level: Number(event.text[1]), moment, event, args: null };
        if (!isSame) this.headings.push(event.heading);
        return;
      }
      if (event?.code !== 'X') return;
      const call = event.text.split(' ')[0];
      // packages look at the commands before the document begins
      if (moment < begin && /^(H\d|KO?|GI?)$/.test(call)) return;
      // and some, as placeins, expand one there to add to it: nothing of an argument follows
      if (/^H\d \}/.test(event.text)) return;
      // class exam has a \part for the parts of a question
      if (call === 'H0' && this.source.uses('exam')) return;
      // \part may be a sign of the author's own: \partial
      if (/^(H\d|KO?|SF|T|title)$/.test(call) && this.isInFormula(moment)) return;
      if (/^H\d$/.test(call) && /^\s*(\\ensuremath|\$)/.test(this.source.bodyOf(COMMAND_OF[call[1]]))) return;
      if (/^H\d$/.test(call)) {
        const heading = { level: Number(call[1]), moment, event, args: this.source.argumentsOf(event) };
        // a class's command for a heading calls another one: \addchap calls \chapter*
        const outer = this.headings.at(-1);
        if (outer?.args?.braces[0] && outer.event.code === 'X' && outer.event.file === event.file && !this.anythingMade(outer.moment, moment) && (event.text.includes(outer.args.braces[0]) || (outer.args.to && heading.args?.to === outer.args.to))) return;
        const isHere = outer?.event.code === 'X' && outer.event.file === event.file && outer.event.line === event.line;
        // IEEEtran's reads the star of \section* itself and calls the next with it
        if (/^H\d \*$/.test(event.text.trim()) && isHere && !this.anythingMade(outer.moment, moment)) return;
        // and for \section{} in an appendix one with its own words, "Appendix A"
        if (/^H\d \*\{\s*\\appendixname\b/.test(event.text) && isHere && outer.args?.braces[0] === '') return;
        this.headings.push(heading);
        span(heading.args, { heading });
      } else if (call === 'K' || call === 'KO') {
        const args = this.source.argumentsOf(event, call === 'KO' ? 2 : 1);
        this.captions.push({ moment, args });
        span(args, { caption: moment });
      } else if (call === 'SF') this.partCalls.push({ moment, args: this.source.argumentsAt(event, 1) });
      else if (call === 'G' || call === 'GI') this.pictures.push({ event: call === 'G' ? event : this.source.asPicture(event), moment });
      else if (call === 'T') { if (entitled) this.maketitle ??= Object.assign(event, { moment }); }
      else if (call === 'title') {
        // a class may put commands of its own behind it
        const title = event.text.slice(6).replace(/\\global\b[\s\S]*/, '').trim();
        // REVTeX calls \maketitle when the document begins, with a warning for a title
        entitled = !/^\\class@warn/.test(title);
        // a second work in the same volume has a title too: the PDF bears the first
        if (title && entitled && !/latex@|Error/.test(title)) this.titles[this.maketitle && this.titles.length ? 'push' : 'unshift'](title);
      } else if (call === 'lang') languages.push({ moment, event, name: event.text.slice(5).trim() });
    };
    // one that throws costs its own heading, caption or picture
    this.record.events.forEach((event, moment) => { if (event?.code === 'X' || event?.code === 'Y') gathered(`call ${moment}`, () => readCall(event, moment), () => {}, event); });
    // babel chooses the main language where the document begins; classes name others while they load
    const start = this.record.events[begin];
    const later = languages.filter((l) => l.moment > begin);
    // packages try other languages there first, as csquotes does; what babel chooses is the last before TeX reads on
    const main = later.findLast(({ event: e }) => e.file === start?.file && e.place === start.place)
      || later.find(({ event: e }) => (e.file === start?.file && e.line === start.line) || /\.aux$/.test(this.source.files[e.file] || ''));
    /** What babel was told where the text goes on, by \selectlanguage and its like. */
    this.selected = [...new Set(later.map((l) => l.name))];
    this.language = (main || languages.findLast((l) => l.moment < begin) || languages[0])?.name || '';
    // \usepackage{babel} without a language
    if (this.language === 'nil') this.language = '';
    /** The level of what stands beside a book's chapters, else beside an article's sections. */
    this.settleDescriptions();
    this.topLevel = this.headings.some((h) => h.level === 1) ? 1 : 2;
    this.firstHeading = Math.min(Infinity, minOf(this.headings.map((h) => h.moment)));
  }

  /** Whether characters came between two moments. */
  anythingMade(from, to) {
    for (let t = from; t < to; t++) if (this.made(t).length) return true;
    return false;
  }

  /** The ranges a character stands in, in the order they were found. Looked up once for all characters between two ends of ranges. */
  rangesAt({ file, place }) {
    const ranges = this.ranges.get(file);
    if (!ranges) return [];
    this.between ??= new Map();
    if (!this.between.has(file)) this.between.set(file, { ends: [...new Set(ranges.flatMap((r) => [r.from, r.to]))].sort((a, b) => a - b), found: [] });
    const { ends, found } = this.between.get(file);
    // the first end that is not before the character
    let i = 0;
    for (let to = ends.length; i < to;) { const middle = (i + to) >> 1; if (ends[middle] < place) i = middle + 1; else to = middle; }
    return found[i] ??= ranges.filter((r) => place > r.from && place <= r.to);
  }

  /** The heading, else the caption, in whose argument a character stands in the source. */
  rangeOf(piece) {
    if (this.inNote) return null;
    let heading = null;
    let caption = null;
    for (const r of this.rangesAt(piece)) {
      // before the call TeX may have read ahead to it
      if (r.heading && piece.moment >= r.heading.moment && !(heading?.from >= r.from)) heading = r;
      if (r.caption && !(caption?.from >= r.from)) caption = r;
    }
    return heading || caption;
  }

  document() {
    const out = [];
    let list = null;
    // \thebibliography{99} with no \begin before it: nothing tells of an environment
    const isBare = (event) => /^[^%]*(?<!\\begin\s*\{)\\thebibliography(?![A-Za-z])/.test(this.source.lines(event.file)?.[event.line] || '');
    const close = () => { if (list) append(out, this.list(list.kids, 'thebibliography')); list = null; };
    for (const x of this.blocks(this.parts(this.tree.root))) {
      if (x.list) { close(); list = { event: x.list, kids: [], isBare: isBare(x.list) }; continue; }
      const by = list && !x.item && firstText(x);
      // biblatex begins its list without an environment; all of it comes from the place of \printbibliography
      if (by && !list.isBare && (by.file !== list.event.file || Math.abs(by.place - list.event.place) > 3)) close();
      // what follows on the same line of the source is a heading, or stands in larger letters
      const entry = list && firstText(list.kids.find((k) => !k.item) || { kids: [] });
      if (entry && (x.role === 'H' || by?.size > 1.2 * entry.size)) close();
      if (list) list.kids.push(x);
      else if (!x.item) out.push(x);
    }
    close();
    this.noteCopied();
    return out;
  }

  /** Words set in a box that is unpacked at the beginning of a paragraph stand before it in the record: they are its first ones. */
  beginParagraphs(node) {
    if (node.kind === 'P') return;
    const { seq } = node;
    for (let k = 0; k < seq.length; k++) {
      const last = typeof seq[k] === 'number' && this.made(seq[k]).findLast(isText);
      if (!last) continue;
      const next = seq.find((x, n) => n > k && (typeof x === 'number' ? this.made(x) : x.seq ? this.under(x) : []).some(isText));
      const first = next?.kind === 'P' && this.under(next).find(isText);
      if (!first || first.stream !== last.stream || Math.abs(first.y - last.y) > 0.1 * last.size || first.x < last.x2 || first.x - last.x2 > 0.5 * last.size) continue;
      replace(next.seq, 0, 0, seq.splice(k--, 1));
    }
  }

  /** \tcbox sets its words before its frame, and in that the title above them: the two in the order they are read in. */
  belowTitles(node) {
    if (node.kind === 'P' || !node.seq.some((x) => x.kind === 'V' && x.text === 'tcb@savebox')) return;
    const { seq } = node;
    for (let k = 0; k < seq.length - 1; k++) {
      if (typeof seq[k] !== 'number') continue;
      const words = this.made(seq[k]).filter(isText);
      if (!words.length) continue;
      // LuaTeX's words have the place of the event before them
      const before = this.event(seq[k]);
      const isHere = (at) => at && words.every((p) => p.file === at.file && (p.place === at.place || p.place === before?.place));
      let last = k;
      let isBox = false;
      for (let n = k + 1; n < seq.length; n++) {
        const x = seq[n];
        if (typeof x === 'number') { if (this.made(x).some(isText)) break; continue; }
        if (x.kind === 'V' && x.text === 'tcb@savebox') isBox = true;
        // LuaTeX tells of the title's paragraph without the box
        else if (!isBox || x.kind !== 'P') break;
        if (isHere(x.event) && this.under(x).some(isText)) last = n;
      }
      if (last > k) replace(seq, last, 0, seq.splice(k, 1));
    }
  }

  /** What a node holds: leaves and elements, in order, and { item } where an \item was called. */
  parts(node) {
    const derived = making('derivation', node, () => this.derivations(node), () => null, () => this.under(node));
    if (derived) return derived;
    const out = [];
    const margin = this.marginal(node);
    if (node.kind === 'C') this.joinDecimals(node);
    this.beginParagraphs(node);
    this.belowTitles(node);
    const notes = this.collected(node);
    for (const x of this.withXy(node.seq)) {
      if (typeof x === 'number') append(out, this.loose(this.made(x)));
      else if (margin.has(x)) {
        const kids = this.blocks(this.parts(x)).filter((k) => !k.item);
        const last = out.at(-1);
        if (last?.marginal && last.marginal === margin.get(x)) append(last.kids, kids);
        else if (kids.length) out.push(element('Note', kids, { marginal: margin.get(x) }));
      } else if (notes.has(x)) {
        this.inNote = true;
        const kids = this.blocks(this.parts(x)).filter((k) => !k.item);
        this.inNote = false;
        if (kids.length) out.push(element('Note', kids, { collected: notes.get(x) }));
      } else {
        switch (x.kind) {
          case 'X':
            if (callOf(x) === 'I' || (callOf(x) === 'B' && this.isItem(x.from))) out.push({ item: true, hasDrawnMark: x.hasDrawnMark, hasDrawnNumber: x.hasDrawnNumber, isBare: /^\s*\[\s*\]/.test((this.source.lines(x.event.file)[x.event.line] || '').slice(x.event.column)) });
            // biblatex names the publishers of a source with \list{publisher}
            else if (callOf(x) === 'L' && !(/\.bbl$/.test(x.event.file || '') && /^\s*\\list\{/.test(this.source.lines(x.event.file)[x.event.line] || ''))) {
              // an \item before the list begins is one of its heading, which memoir sets with \flushright
              if (!node.isList) for (let i = out.length - 1; i >= 0; i--) if (out[i].item) out.splice(i, 1);
              node.isList = true;
              if (node === this.tree.root || isDocument(node)) out.push({ list: x.event, item: true });
            }
            break;
          case 'XY': append(out, [...this.loose(x.before || []), ...making('drawing', x, () => this.xyDiagram(x), () => this.wordless(x.pieces, x.event)), ...this.loose(x.rest)]); break;
          case 'O': append(out, this.sheet(x)); break;
          case 'M': case 'Q': {
            const typed = x.kind === 'M' && this.onlyAlignment(x);
            const rule = typed && this.ruleInRows(typed);
            if (rule) { append(out, rule); break; }
            append(out, x.kind === 'M' && isBlankSpace(x.list) && !/\$$/.test(this.source.before(x.event, 1)) && this.isInWords(this.under(x)[0] || {}, node) ? [this.blank(this.under(x))] : x.kind === 'M' && this.isAddress(x) ? [leaf(this.under(x).sort((a, b) => a.order - b.order))] : this.isTransparent(x) ? this.parts(x) : (x.kind === 'M' && this.isAloneInParagraph(x) && (this.isGrid(x) ? this.parts(x) : this.rulesOf(x))) || this.formula(x));
            joinSquare(out);
            joinLogo(out);
            break;
          }
          case 'D': append(out, (this.isTransparent(x) && !x.seq.some((y) => y.kind === 'A')) ? this.parts(x) : this.isPictures(x) ? this.numberLast(this.picturesOf(x)) : this.isGrid(x) ? this.numberLast(this.parts(x)).map((k) => (NUMBER.test((k.pieces ? wordsOf(k.pieces.filter(isText)) : textOf(k)).trim()) ? block('P', k.pieces ? [k] : k.kids, { isNumber: true }) : k)) : this.rulesOf(x) || this.formula(x)); break;
          case 'I': append(out, this.insertion(x)); break;
          case 'P': append(out, this.diagramAlone(x) || this.blocks(this.parts(x))); break;
          case 'A': append(out, making('table', x, () => this.boxes(x) || this.ruleInRows(x) || tables.table(this, x), () => this.blocks(this.parts(x)))); break;
          case 'V': append(out, isDocument(x) ? this.parts(x) : DRAWING.test(x.text) ? making('drawing', x, () => this.environment(x), () => this.wordless(this.under(x), x.event)) : this.environment(x)); break;
          case 'Y': append(out, this.region(x)); break;
          default: append(out, this.parts(x));
        }
      }
    }
    return out;
  }

  /** Makes one formula of a number whose two parts dcolumn sets apart, to put the decimal points of a column under each other. */
  joinDecimals(cell) {
    const shown = cell.seq.filter((x) => x.kind !== 'X' && (typeof x === 'number' ? this.made(x) : x.seq ? this.under(x) : []).some(isText));
    const [a, b] = shown;
    if (shown.length !== 2 || ![a, b].every((x) => x.kind === 'M' && x.list)) return;
    const [left, right] = [a, b].map((x) => wordsOf(this.under(x)).replace(/\s/g, ''));
    if (!/^[^\p{L}\d]{0,3}[\d,.]*$/u.test(left) || !/^[.,·:±]\d/.test(right)) return;
    cell.seq.splice(cell.seq.indexOf(b), 1);
    cell.seq[cell.seq.indexOf(a)] = { ...a, list: [...a.list, ...b.list], seq: [...a.seq, ...b.seq], to: b.to, isDecimal: true };
  }

  /** Whether a node comes from the same call as a \marginpar near it. */
  inMargin({ from, event }) {
    const near = this.record.events.slice(Math.max(0, from - 200), from + 200);
    return near.some((e) => e?.code === 'X' && e.text === 'MP' && e.file === event.file && e.line === event.line && e.column === event.column);
  }

  /** The nodes of a list that \marginpar has made, with their call: what follows the call and comes from one argument, thus from one place. */
  marginal(node) {
    const out = new Map();
    // a footnote that goes into the margin is one note
    if (node.kind === 'I') return out;
    let place = null;
    let call = null;
    let hasParagraph = false;
    let widest = 0;
    let reach = null;
    for (const x of node.seq) {
      if (x.kind === 'X') { if (callOf(x) === 'MP') { place = -1; call = x; hasParagraph = false; widest = 0; } continue; }
      if (place === null) continue;
      const text = (typeof x === 'number' ? this.made(x) : this.under(x)).filter(isText);
      if (!text.length) continue;
      if (place === -1) ({ place } = text[0]);
      // the first letter of the paragraph behind a note was read ahead with its argument
      // LuaTeX tells only the line: a formula beside the note's paragraphs is of the text again
      if (typeof x === 'number' || (x.kind === 'M' && hasParagraph) || text.some((p) => p.place !== place)) { place = null; continue; }
      hasParagraph ||= x.kind === 'P';
      // a class sets the margin and the title behind it from one place, \maketitle: the title is wider than any margin
      const [left, right] = [minOf(text.map((p) => p.px ?? Infinity)), maxOf(text.map((p) => p.px2 ?? 0))];
      // and an abstract typed in an environment of the class stands beside what that has put into the margin
      const isBeside = widest && text[0].stream?.page && text[0].stream === reach.stream && (left > reach.right || right < reach.left);
      if (isBeside || (widest && place === call.event?.place && right - left > TITLE_WIDTH * widest)) { place = null; continue; }
      reach = { stream: text[0].stream, left: widest ? Math.min(reach.left, left) : left, right: widest ? Math.max(reach.right, right) : right };
      widest = Math.max(widest, right - left);
      out.set(x, call);
    }
    return out;
  }

  /** The notes of a minipage or a table: paragraphs TeX sets where they are typed and puts at the end of the box. Each begins with the mark just set in the text, its value here. */
  collected(node) {
    const out = new Map();
    let mark = null;
    for (const x of node.seq) {
      if (x.kind === 'X') { if (callOf(x) === 'FN') mark = ''; continue; }
      if (mark === null) continue;
      const text = wordsOf((typeof x === 'number' ? this.made(x) : this.under(x)).filter(isText)).trim();
      if (!text) continue;
      if (mark && x.kind === 'P') { if (text.startsWith(mark)) out.set(x, mark); mark = null; } else if (mark || text.length > 4) mark = null;
      else mark = text;
    }
    return out;
  }

  /**
   * adjustbox reads the keys of a picture when it is done with it: LuaTeX's
   * notes then have its description at the next one. Back to where it is typed.
   */
  settleDescriptions() {
    if (this.record.engine === 'pdftex' || !this.source.uses('adjustbox')) return;
    const groups = [];
    for (const g of this.pictures) {
      const [last] = groups.slice(-1);
      if (last && last[0].event.file === g.event.file && last[0].event.line === g.event.line) last.push(g); else groups.push([g]);
    }
    const typed = ({ event }) => this.source.lines(event.file)[event.line] || '';
    const describe = (group, alt) => { for (const g of group) g.event = { ...g.event, text: `G ${alt === undefined ? '' : `[alt={${alt}}]`}{${argumentsInText(g.event.text)?.braces[0] || ''}}` }; };
    const altOf = (g) => option(argumentsInText(g.event.text)?.brackets.join(',') || '', 'alt');
    groups.forEach((group, i) => {
      const alt = altOf(group[0]);
      const line = typed(group[0]);
      if (alt && !line.includes(alt)) {
        const before = groups[i - 1];
        if (before && altOf(before[0]) === undefined && typed(before[0]).includes(alt)) describe(before, alt);
        describe(group);
      }
      const own = this.source.adjustedImage({ ...group[0].event, column: Infinity }, true);
      if (own) describe(group, option(own.options, 'alt'));
    });
  }

  /**
   * The \includegraphics that made an image, and what it is called: [call, kind,
   * where]. A call makes one image; the next one without a call of its own comes
   * from a command that puts pictures in by itself, as those of adjustbox.
   */
  imageCall(image) {
    const called = this.pictures.findLast((g) => g.moment <= image.moment);
    this.imageOf ??= new Map();
    if (!called) return [undefined, 'includegraphics'];
    const used = this.imageOf.get(called);
    if (used === undefined || used === image.moment) { this.imageOf.set(called, image.moment); return [called.event, 'includegraphics']; }
    const where = this.event(image.moment);
    const args = this.source.adjustedImage(where);
    return args ? [{ ...where, code: 'X', text: `G [${args.options}]{${args.file}}` }, 'includegraphics'] : [null, 'other', where];
  }

  /** The letter that \qedhere sets at the end of a display where the square is one, \square or \blacksquare: [it], or []. */
  signOfProof(node) {
    if (node.kind !== 'D') return [];
    const isSign = (p) => isText(p) && !p.repeated && ENDS_PROOF.test(p.text || '');
    const number = numberIn(node);
    const all = this.under(node);
    const square = all.findLast((q) => q.kind === 'R' && isFilledBox(q, all));
    // = b + c. and a \\rule{2mm}{2mm} behind the full stop
    if (square && (this.isInProof(square) || this.provesByHand()) && /^[.!]$/.test(all.slice(0, all.indexOf(square)).findLast((q) => isText(q) && q.text?.trim())?.text || '')) return [Object.assign(square, { endsProof: true })];
    const p = (number ? this.under(number) : []).find(isSign) || (/\\qed(?:here|symbol)?(?![A-Za-z])/.test(this.source.between(node.event, this.event(node.to) || node.event)) && this.under(node).findLast(isSign));
    return p && this.isInProof(p) ? [p] : [];
  }

  /** The square that \qedhere sets at the end of a display. */
  endOfProof(node, told) {
    if (node.kind !== 'D' || !told.length) return [];
    // it is set as the number of the display, before or behind it
    const pieces = this.under(node);
    const boxAt = (i) => openBox(pieces, i) || (isFilledBox(pieces[i], pieces) ? [pieces[i]] : null);
    const at = pieces.findIndex((p, i) => p.kind === 'R' && boxAt(i));
    const box = at < 0 ? null : boxAt(at);
    if (!box || !this.isInProof(box[0])) return [];
    const without = (x) => { if (x.pieces) x.pieces = x.pieces.filter((p) => !box.includes(p)); else (x.kids || []).forEach(without); };
    told.forEach(without);
    return [element('Span', [leaf(box)], { alt: 'end of proof', language: 'en-US' })];
  }

  /** Whether the author types proofs by hand, {\\em Proof.} and a box at the end. */
  provesByHand() {
    this.typesProofs ??= this.source.own().some((file) => this.source.lines(file).some((line) => /\\(?:em|emph|it|itshape|textit|bf|bfseries|textbf|noindent|sc|textsc|sl|textsl|underline)(?![a-z])[^%]{0,40}\b(?:Proof|Beweis|Preuve|D[ée]monstration|Demostraci|Dimostrazione|Demonstra)/.test(line) || /^\s*(?:Proof|Beweis|Preuve)\b/.test(line)));
    return this.typesProofs;
  }

  /** What a piece stands in, 'statement' for a theorem, a remark and their like, 'proof', or '': the one right around it, for some type the proof before the end of what it proves. */
  standsIn(p) {
    this.statements ??= new Set([...'theorem thm lemma lem proposition prop corollary cor definition defn defi remark rem rmk example exm claim fact conjecture conj solution answer'.split(' '), ...this.source.own().flatMap((file) => this.source.lines(file).flatMap((line) => [...line.matchAll(/\\(?:(?:re)?newtheorem|spnewtheorem|declaretheorem)\s*(?:\*\s*)?(?:\[[^\]]*\]\s*)?\{([^{}]+)\}\s*(?:\[[^\]]*\]\s*)?(?:\{([^{}]*))?/g)].flatMap(([, names, title]) => (IS_PROOF.test((title || '').trim()) ? [] : names.split(',').map((name) => name.trim())))))]);
    for (let n = p && this.tree.at[p.moment]; n; n = n.up) if (n.kind === 'V') { const name = n.text.replace(/\*$/, ''); if (/proof/i.test(name)) return this.isInProof(p) ? 'proof' : ''; if (this.statements.has(name)) return 'statement'; }
    return '';
  }

  /** Whether a piece stands in a proof. */
  isInProof(p) {
    for (let n = this.tree.at[p.moment]; n; n = n.up) {
      // the frame around an entry of a diagram ends nothing
      if (n.kind === 'V' && /^ytableau/.test(n.text)) return false;
      // nor does a small diagram of one box that is typed there
      if (n.kind === 'V' && /proof/i.test(n.text)) return !/\\(?:ydiagram|yng|young|ytableaushort)(?![A-Za-z])/.test(this.source.lines(this.event(p.moment)?.file)?.slice(this.event(p.moment).line, (this.event(p.moment + 1)?.line ?? this.event(p.moment).line) + 1).join(' ') || '');
    }
    return false;
  }

  /** A line to write on, for what was left out. */
  blank(pieces) {
    for (const p of pieces) p.key = true;
    return element('Span', [leaf(pieces)], { alt: 'blank', language: 'en-US' });
  }
  /** Whether a line stands beside words of its paragraph. */
  isInWords(line, node) {
    const { stream, box } = line.kind === 'R' ? line : {};
    let around = node || this.tree.at[line.moment];
    while (around && around.kind !== 'P') around = around.up;
    return !!around && !!box && this.under(around).some((p) => isText(p) && /[\p{L}\p{N}]/u.test(p.text) && p.stream === stream && p.py > box[1] - 0.2 * p.size && p.py < box[1] + 0.5 * p.size);
  }
  /** The lines from `i` on that are one to write on, \rule{2cm}{0.4pt} or \_\_\_\_ in a sentence; else null. */
  blankAt(pieces, i) {
    const isFlat = (p) => p?.kind === 'R' && !p.key && !!p.box && p.box[3] - p.box[1] < 1.2;
    const [one] = pieces.slice(i);
    if (!isFlat(one) || !this.isInWords(one)) return null;
    const line = [one];
    while (isFlat(pieces[i + line.length]) && pieces[i + line.length].stream === one.stream && Math.abs(pieces[i + line.length].box[1] - one.box[1]) < 0.1 && pieces[i + line.length].box[0] - line.at(-1).box[2] < 2) line.push(pieces[i + line.length]);
    const width = line.at(-1).box[2] - one.box[0];
    if (width < (line.length > 1 ? 12 : 20) || width > 300 || line.length === 2) return null;
    // nor is it the line below a word, or a side of a frame
    const isOver = (p) => (isText(p) && p.text ? p.stream === one.stream && p.px < line.at(-1).box[2] - 1 && p.px2 > one.box[0] + 1 && p.py > one.box[1] - 1 && p.py < one.box[1] + p.size
      : p.kind === 'R' && !line.includes(p) && !!p.box && p.stream === one.stream && p.box[3] - p.box[1] > 2 && p.box[0] < line.at(-1).box[2] + 1 && p.box[2] > one.box[0] - 1 && p.box[1] < one.box[1] + 1 && p.box[3] > one.box[1] - 1);
    if (this.under(this.tree.at[one.moment]).some(isOver)) return null;
    const { file, line: at } = this.event(one.moment) || {};
    const { line: to } = this.event(one.moment + 1) || {};
    const typed = (this.source.lines(file) || []).slice(at, (to ?? at) + 1).join('\n');
    return (line.length === 1 ? /\\rule\s*\{|\\hrulefill/ : /(?:\\_\s*(?:\{\})?){3}/).test(typed) ? line : null;
  }

  /** Pieces that belong to no inner node: text, and images. */
  loose(pieces) {
    const out = [];
    let text = [];
    const flush = () => { if (text.length) out.push(leaf(text)); text = []; };
    for (const p of pieces) {
      // the blank before a key is not that of what follows it, but the end of the line behind a key is one
      if (isText(p) && p.behind?.some((q) => q.key) && !(p.newline && p.behind.some((q) => q.key && q.box && q.box[1] > p.py + 0.5 * p.size))) p.space = false;
      // nor does a word go on behind an address that ends in a stroke at the line's end
      if (isText(p) && p.newline && p.follows?.endsAddress && /^\p{L}/u.test(p.text)) p.space = true;
      if (isText(p)) text.push(p);
      const box = p.kind === 'R' && !p.key && (openBox(pieces, pieces.indexOf(p)) || (isFilledBox(p, pieces) ? [p] : null));
      // elsewhere it may be the frame around a letter; behind a sentence it is a sign
      // or alone behind a display
      if (box && (this.isInProof(p) || /[.!?)\]]$/.test(text.at(-1)?.text || '') || (!out.length && !pieces.some((q) => isText(q) && q.text?.trim()) && this.provesByHand()))) {
        for (const q of box) q.key = true;
        flush();
        out.push(element('Span', [leaf(box)], { alt: this.isInProof(p) ? 'end of proof' : 'square', language: 'en-US', isSquare: true }));
      }
      const line = p.kind === 'R' && !p.key && this.blankAt(pieces, pieces.indexOf(p));
      if (line) { flush(); out.push(this.blank(line)); }
      if (p.kind === 'R' && p.box && !p.key && !p.isUnderscore) {
        const strokes = dashes(pieces, pieces.indexOf(p));
        const key = nameOfKey(strokes, this.wordsBeside(p));
        if (key && !this.isPartOfGround(strokes)) { for (const q of strokes) q.key = true; flush(); out.push(element('Span', [leaf(strokes)], { alt: key, key: { event: null, nth: 1 } })); }
      }
      if (!isImage(p) || (p.isDecoration && this.slides)) continue;
      flush();
      const emoji = this.record.emoji.get(p.arg);
      if (emoji) { out.push(element('Span', [leaf([p])], { alt: emoji, isEmoji: true })); continue; }
      append(out, this.picture([p], ...this.imageCall(p)));
    }
    flush();
    return out;
  }

  /** A page of another PDF that the output routine puts in (\includepdf): a picture that is all there is on its page. */
  sheet(node) {
    const { at } = this.tree;
    const found = [];
    const visit = (n) => {
      for (const x of n.seq) {
        if (typeof x === 'number') append(found, this.made(x).filter((p) => isImage(p) && p.box));
        else if (x.kind !== 'X') visit(x);
      }
    };
    visit(node);
    return found.flatMap((p) => {
      const [x0, y0, x1, y1] = p.box;
      const call = this.pictures.findLast((g) => g.moment <= p.moment)?.event;
      // pdfpages asks for each page by its number; several may share a sheet
      const isPage = /[,[]\s*page=\d/.test(call?.text || '');
      if ((x1 - x0) * (y1 - y0) < (isPage ? 5000 : 150000) || p.stream.pieces.some((q) => isText(q) && q.text && !inOutput(at[q.moment]))) return [];
      const options = call ? argumentsInText(call.text)?.brackets.join(',') || '' : '';
      const given = option(options, 'alt');
      const file = /^File ([^{}]+)$/.exec(given || '')?.[1] || (isPage && argumentsInText(call.text).braces[0]?.trim()) || null;
      if (given === '' || (![undefined, 'false'].includes(option(options, 'artifact')) && !this.isLaterSheet(call, options))) {
        p.running = true;
        // pdfpages asks for artifacts by itself too: only what the author typed is a wish
        p.isDecoration = !isPage || /\bartifact\b|\\Artifact(?![A-Za-z])|\balt\s*=\s*\{\s*\}/.test(this.typedSheet(call));
        return [];
      }
      const own = given && !/^File [^{}]+$/.test(given) ? this.source.wordsOf(given) : '';
      const words = own || this.wordsOfForm(p.drawn);
      if (words === null) return [];
      // its fractions and scripts come one sign after the other
      const hasFormulas = !own && /[=∫∑∏√≤≥≈∂∇×±∞]/.test(words);
      return [block('Figure', [leaf([p])], {
        picture: { typed: false, kind: 'includegraphics', graphic: file, event: call, nth: 1 },
        float: null,
        described: own || (words ? `A page${file ? ` of ${utf8(file)}` : ''}${hasFormulas ? ' as plain text, in which its formulas are not told right' : ''}: ${words}${words.endsWith(' …') ? ' The rest of this page is not told.' : ''}` : null),
      })];
    });
  }

  /**
   * Whether a page is an artifact by pdfpages' own choice: it describes the
   * first page of an \includepdf and leaves the others out. An author's
   * `artifact` counts for the first page as well; \Artifact names one page.
   */
  isLaterSheet(call, options) {
    const { file, line, column } = call;
    const isFirstTold = this.pictures.some(({ event: e }) => e.line === line && e.column === column && e.file === file && option(argumentsInText(e.text)?.brackets.join(',') || '', 'alt'));
    return isFirstTold && !new RegExp(`\\b${option(options, 'page')}\\s*,\\s*(?:\\{\\s*)?\\\\Artifact`).test(this.typedSheet(call));
  }

  /** The \includepdf of a page as it is typed; the record has the command pdfpages makes of it. */
  typedSheet({ file, line }) {
    return this.source.lines(file).slice(Math.max(0, line - 20), line + 1).map(withoutComment).join('\n').split('\\includepdf').pop();
  }

  /** Whether the \bibitem of a moment begins its entry itself: some packages call a copy of \item, which tells nothing. */
  isItem(moment) {
    const { events } = this.record;
    for (let i = moment + 1; i < events.length; i++) {
      const call = events[i].code === 'X' ? events[i].text.split(' ')[0] : '';
      if (call === 'I') return false;
      if (call === 'B' || (events[i].code === 'v' && events[i].line)) break;
    }
    return true;
  }

  /** Makes the pictures of a paragraph that stand in a line of its text part of the text. */
  inLine(parts) {
    parts.forEach((x, i) => {
      // a float's picture may stand in a line of its caption
      const [left, right] = [parts[i - 1], parts[i + 1]].map((y) => y?.pieces && firstText(y));
      const isBeside = x.float && x.picture?.kind === 'drawing' && ((left && right) || (left && !right && !!this.rangeOf(left)));
      const boxes = x.role === 'Figure' && (!x.float || isBeside) ? piecesOf(x).map((p) => p.box).filter(Boolean) : [];
      if (!boxes.length) return;
      const box = boxAround(boxes);
      const near = [lastText(parts.slice(0, i).filter((y) => y.pieces || y.kids)), parts.slice(i + 1).map((y) => (y.item ? null : firstText(y))).find(Boolean)];
      const isBetween = near.every(Boolean) && near[0].stream === near[1].stream && Math.abs(near[0].y - near[1].y) < 0.1 * near[0].size && near[0].x2 <= box[0] + 1 && near[1].x >= box[2] - 0.5 * near[1].size;
      // a name drawn before a title's words, which go on beside it
      const opens = !near[0] && !!near[1] && near[1].stream === piecesOf(x)[0].stream && box[3] - box[1] < 6 * near[1].size && Math.abs(near[1].x - box[2]) < 0.7 * near[1].size && near[1].y > box[1] && near[1].y < box[3];
      if (opens || (isBetween && box[3] - box[1] < 10 * near[0].size && Math.max(box[1] - near[0].y, near[0].y - box[3]) < near[0].size) || near.some((t) => t && box[3] - box[1] < 3 * t.size && t.y > box[1] - 0.5 * t.size && t.y < box[3])) {
        x.block = false;
        if (x.float) { x.float.figures.splice(x.float.figures.indexOf(x), 1); x.float = null; }
      }
    });
    return parts;
  }

  insertion(node) {
    if (node.event.arg === 255) return this.parts(node); // \vadjust: no note, only out of its line
    // a note to a heading or a caption has its words in their argument, and is none of them
    this.inNote = true;
    const kids = this.blocks(this.parts(node)).filter((x) => !x.item);
    this.inNote = false;
    return kids.length ? [element('Note', kids)] : [];
  }

  /** What the engine side has named itself. */
  region(node) {
    const kids = this.blocks(this.parts(node)).flatMap((x) => (x.role === 'P' ? x.kids : [x])).filter((x) => !x.item);
    if (!kids.length) return [];
    if (/^H\d$/.test(node.text)) { node.event.heading.found = true; return [block('H', kids, { heading: node.event.heading })]; }
    if (/^KO?$/.test(node.text)) return [block('Caption', kids, { caption: node.from })];
    if (node.text === 'title' && kids.every(isInline) && this.isInSentence(node)) return kids;
    return [block('P', kids, node.text === 'title' ? { isTitle: true } : {})];
  }

  /** Whether other words of its paragraph stand in the first or last line of a title: how to cite the paper. */
  isInSentence(node) {
    let around = node.up;
    while (around && around.kind !== 'P') around = around.up;
    const own = this.under(node).filter((p) => isText(p) && p.text && p.y !== undefined);
    if (!around || !own.length) return false;
    const mine = new Set(own);
    const beside = this.under(around).filter((p) => isText(p) && p.text && !mine.has(p) && [own[0], own.at(-1)].some((q) => p.stream === q.stream && Math.abs(p.y - q.y) < 0.1 * q.size && Math.abs(p.size - q.size) < 0.1));
    return (wordsOf(beside).match(/\p{L}/gu) || []).length > 8;
  }

  // ---- paragraphs

  /** Consecutive inline parts become paragraphs; headings and captions are cut out of them. */
  blocks(parts) {
    const out = [];
    let run = [];
    const flush = () => { if (run.length) append(out, this.split(run)); run = []; };
    for (const x of this.inLine(parts)) {
      if (x.item) { flush(); out.push(x); } else if (isInline(x)) run.push(x);
      else {
        if (x.role === 'P' && x.kids.length && run.length && this.goesOn(run, x)) { replace(x.kids, 0, 0, run); run = []; }
        flush();
        out.push(x);
      }
    }
    flush();
    return out;
  }

  /** Whether a paragraph goes on what TeX had put down before it began: a label, a run-in head. */
  goesOn(run, paragraph) {
    const b = firstText(paragraph);
    // a formula at the end may close with an index far below the line
    const a = b && run.at(-1).role === 'Formula' ? textPieces(run.at(-1)).findLast((p) => p.size > 0.85 * b.size) || lastText(run) : lastText(run);
    if (!a || !b || a.stream !== b.stream) return false;
    if (Math.abs(a.y - b.y) < 0.6 * a.size && a.x <= b.x + 1) return true;
    const around = this.tree.at[a.moment];
    return around?.kind === 'V' && a.y > b.y && a.y - b.y < 1.7 * a.size && !/^(center|figure|table|abstract|title)/.test(around.text);
  }

  /** The items of tasks, side by side in columns: the words of each are set first, then its label at the left of them. Null when they are not found so. */
  tasks(node) {
    const parts = this.blocks(this.parts(node)).flatMap((x) => (x.item ? [] : x.role === 'P' ? x.kids : [x]));
    const items = [];
    let own = [];
    /** The first character of the item's words. */
    let start = null;
    const take = (x) => { start ||= firstText(x); own.push(x); };
    for (const x of parts) {
      if (!x.pieces) { take(x); continue; }
      let run = [];
      const end = () => {
        const text = run.filter((p) => isText(p) && p.text.trim());
        if (start && text.length && text.length < 7 && Math.abs(text[0].y - start.y) < 0.4 * start.size && text.at(-1).x2 <= start.x + 0.2 * start.size) { items.push({ label: leaf(run), kids: own }); own = []; start = null; } else if (run.length) take(leaf(run));
        run = [];
      };
      let last = null;
      for (const p of x.pieces) {
        if (isText(p) && p.text.trim() && p.x !== undefined) {
          if (last && (Math.abs(p.y - last.y) > 0.4 * p.size || p.x < last.x2 - p.size || p.x > last.x2 + 2 * p.size)) end();
          last = p;
        }
        run.push(p);
      }
      end();
    }
    if (!items.length || own.some((x) => firstText(x))) return null;
    return [block('L', items.map(({ label, kids }) => {
      const body = [];
      for (const x of kids) { if (!isInline(x)) body.push(x); else if (body.at(-1)?.role === 'P') body.at(-1).kids.push(x); else body.push(block('P', [x])); }
      return block('LI', [block('Lbl', [label]), block('LBody', body)]);
    }))];
  }

  /** One run of inline parts as paragraphs, headings and captions, by the source its characters come from. */
  split(run) {
    // a note in the margin does not interrupt the sentence beside it
    const margin = run.filter((x) => x.marginal);
    if (margin.length && margin.length < run.length) {
      const before = run.slice(0, run.findIndex((x) => !x.marginal));
      return [...before, ...this.split(run.filter((x) => !x.marginal)), ...margin.slice(before.length)];
    }
    if (!run.some((x) => x.role !== 'Note' && firstText(x))) {
      // the square at the end of a proof may have a line to itself, and an emoji a cell
      const ends = run.filter((x) => x.isSquare || x.isEmoji);
      return run.some((x) => x.role === 'Note' || x.role === 'Figure') ? run : ends.length ? [block('P', ends)] : [];
    }
    const out = [];
    let current = null;
    let range = null;
    const add = (x, r) => {
      if (!current || r !== range) {
        range = r;
        current = !r ? block('P', []) : r.heading ? block('H', [], { heading: r.heading }) : block('Caption', [], { caption: r.caption });
        out.push(current);
      }
      current.kids.push(x);
    };
    for (const x of run) {
      if (!x.pieces) {
        const first = x.role !== 'Note' && firstText(x);
        add(x, first ? this.rangeOf(first) : range);
        continue;
      }
      let part = [];
      let of = null;
      for (const p of x.pieces) {
        // the empty boxes of pdfsync stand nowhere in the source, and end no caption
        const r = p.file === undefined && !p.box ? (part.length ? of : range) : this.rangeOf(p);
        if (part.length && r !== of) { add(leaf(part), of); part = []; }
        of = r;
        part.push(p);
      }
      if (part.length) add(leaf(part), of);
    }
    for (const x of out) {
      if (x.role !== 'H') continue;
      // `before`: they may be the class's own words in front of the author's: "Appendix A"
      if (isAnothers(x)) { x.role = 'P'; x.before = x.heading; delete x.heading; } else x.heading.found = true;
    }
    return out;
  }

  // ---- environments

  /** Whether a drawing is only a frame or ground close around a few words of a line, as a number in a circle: these are read, the frame says nothing. */
  isFramedWord(node, pieces = this.under(node)) {
    const text = pieces.filter((p) => isText(p) && p.text && p.stream?.page && p.x !== undefined).sort((a, b) => a.x - b.x);
    const [first] = text;
    if (!first || node.text.startsWith('tikzcd') || pieces.some(isImage) || this.source.describedAbove(node.event, 1) !== undefined || option(this.source.optionsOf(node.event).join(','), 'alt')) return false;
    const { size, y } = first;
    if (text.some((p, i) => p.turned || Math.abs(p.y - y) > 0.3 * size || (i && p.x - text[i - 1].x2 > 0.8 * size))) return false;
    const boxes = pieces.map((p) => p.box).filter(Boolean);
    const [x0, y0, x1, y1] = boxAround(boxes);
    if (boxes.length && (y1 - y0 > 3 * size || first.x - x0 > 1.5 * size || x1 - text.at(-1).x2 > 1.5 * size)) return false;
    // an arrow over letters is no frame around them; a line under a word is
    if (boxes.length && (y0 > y + 0.5 * size || y1 < y - 0.25 * size) && y1 - y0 > 1) return false;
    if (!/fig/i.test(this.float?.name)) return true;
    // in a figure only beside other words: a picture may be no more than this
    let around = node.up;
    while (around && around.kind !== 'P') around = around.up;
    const isDrawing = (p) => { for (let n = this.tree.at[p.moment]; n && n !== around; n = n.up) if (n.kind === 'V' && DRAWING.test(n.text)) return true; return false; };
    return !!around && this.under(around).some((p) => isText(p) && p.stream === first.stream && Math.abs(p.y - y) < 0.6 * size && !pieces.includes(p) && !isDrawing(p));
  }

  /** Whether a drawing is a sign of the author's own, made for the line: a few letters with an arrow or a mark over them. Its letters are read. */
  isSign(node, pieces = this.under(node)) {
    const text = pieces.filter((p) => isText(p) && p.text && p.stream?.page && p.px !== undefined);
    if (!text.length || pieces.some(isImage) || node.text.startsWith('tikzcd') || [...wordsOf(text).replace(/\s/g, '')].length > MOST_IN_SIGN) return false;
    if (this.source.describedAbove(node.event, 1) !== undefined || option(this.source.optionsOf(node.event).join(','), 'alt')) return false;
    const size = maxOf(text.map((p) => p.size));
    const lines = pieces.filter((p) => p.kind === 'W' && p.box).map((p) => p.box);
    const [left, , right] = boxAround(lines);
    // what stands beside the lines is a name in a diagram
    if (lines.length && text.some((p) => (p.px + p.px2) / 2 < left - 0.5 * size || (p.px + p.px2) / 2 > right + 0.5 * size)) return false;
    const [x0, y0, x1, y1] = boxAround([...text.map((p) => [Math.min(p.px, p.px2), p.py, Math.max(p.px, p.px2), p.py + 0.7 * p.size]), ...lines]);
    return y1 - y0 < 3 * size && x1 - x0 < 5 * size;
  }

  /** Whether a drawing is only a frame around one block of running text: a remark set in a node. */
  isFramedText(pieces) {
    const text = pieces.filter((p) => isText(p) && p.text && p.x !== undefined);
    const lines = [[]];
    for (const p of text) { if (lines.at(-1).length && Math.abs(p.y - lines.at(-1)[0].y) > 0.6 * p.size) lines.push([]); lines.at(-1).push(p); }
    if (lines.length < 2 || wordsOf(text).split(' ').length < 8) return false;
    return this.besideWords(pieces) === 'frame' && lines.every((l, i) => l.every((p, k) => !p.turned && (!k || p.x - l[k - 1].x2 < 1.5 * p.size)) && (!i || (lines[i - 1][0].y - l[0].y > 0 && lines[i - 1][0].y - l[0].y < 2 * l[0].size)));
  }

  /** Whether a drawing in a float is only a frame around the picture or the words in it: mdframed, tcolorbox. */
  isFrameOfPicture(pieces) {
    if (!this.float?.node || pieces.some((p) => isImage(p) || (isText(p) && p.text))) return false;
    const lines = pieces.filter((p) => p.kind === 'W' && p.box);
    if (!lines.length) return false;
    const [x0, y0, x1, y1] = boxAround(lines.map((p) => p.box));
    const own = new Set(pieces);
    const others = this.under(this.float.node).filter((p) => !own.has(p) && p.stream === lines[0].stream && (isImage(p) ? p.box : isText(p) && p.text));
    return others.some((p) => { const [a, b, c, d] = p.box || [p.px, p.py, p.px2, p.py + 0.5 * p.size]; return a >= x0 - 1 && c <= x1 + 1 && b >= y0 - 1 && d <= y1 + 1; });
  }

  /** Whether the author typed the environment of a drawing, so that no command of a package has made it. */
  isTyped({ event }) { return DRAWN_BY_HAND.test(this.source.before(event, 400)) || TYPED.test(this.source.argumentEnding(event)); }

  /** Whether a drawing is one that tcolorbox makes of its frame. */
  isFrameOfBox(node) {
    if (this.isTyped(node)) return false;
    for (let up = node.up; up; up = up.up) if (up.kind === 'V' && up.text === 'tcb@drawing') return true;
    return false;
  }

  /** Whether a drawing is the frame that todonotes sets around a note. */
  isTodo(node, pieces) {
    this.hasTodos ??= this.source.uses('todonotes');
    if (!this.hasTodos || pieces.some(isImage) || !pieces.some((p) => isText(p) && /\p{L}/u.test(p.text))) return false;
    return this.source.isNoteOfAuthor(node.event, wordsOf(pieces.filter(isText)));
  }

  /** The text of a picture in a cell or a float: without the names it puts beside another picture there, with those the others put beside it. */
  piecesOfPicture(node) {
    this.strays ??= this.strayNames();
    const own = this.under(node);
    const { from = null, to = [] } = this.strays.get(node) || {};
    return from || to.length ? [...own.filter((p) => !from?.has(p)), ...to] : own;
  }

  /**
   * The names that LaTeX pictures one below the other put beside each other:
   * the first of them may hold those of all. picture -> { from: its pieces that
   * belong to another, to: those it gets }.
   */
  strayNames() {
    const out = new Map();
    const groups = new Map(); // table, figure or tabular -> its pictures
    const visit = (n, around) => {
      for (const x of n.seq) {
        if (!x.seq) continue;
        if (x.kind === 'V' && /^picture\*?$/.test(x.text)) { if (around) groups.set(around, [...(groups.get(around) || []), x]); continue; }
        visit(x, x.kind === 'V' && (FLOAT.test(x.text) || (!around && x.text === 'tabular')) ? x : around);
      }
    };
    visit(this.tree.root, null);
    for (const pictures of groups.values()) {
      if (pictures.length < 2 || pictures.length > MOST_PICTURES) continue;
      const all = pictures.map((node) => {
        const pieces = this.under(node);
        const isStroke = (p) => (!isText(p) && !!p.box) || (p.kind === 'G' && STROKES.test(this.record.fonts[p.font]) && p.py !== undefined);
        const strokes = pieces.filter(isStroke);
        if (!strokes.length) return null;
        const [bottom, top] = [minOf(strokes.map((p) => (p.box ? p.box[1] : p.py))), maxOf(strokes.map((p) => (p.box ? p.box[3] : p.py)))];
        return { node, stream: strokes[0].stream, bottom, top, names: labelled(pieces.filter((p) => isText(p) && !isStroke(p)), this) };
      }).filter(Boolean);
      const far = (x, name) => { const y = name[0].py + 0.35 * name[0].size; return Math.max(0, x.bottom - y, y - x.top); };
      for (const x of all) for (const name of x.names) {
        const [{ size }] = name;
        if (name[0].py === undefined || far(x, name) < size) continue;
        const beside = all.filter((y) => y !== x && y.stream === name[0].stream && far(y, name) < 0.5 * size);
        if (beside.length !== 1) continue;
        const [mine, theirs] = [x.node, beside[0].node].map((n) => { if (!out.has(n)) out.set(n, { from: new Set(), to: [] }); return out.get(n); });
        for (const p of name) mine.from.add(p);
        append(theirs.to, name);
      }
    }
    return out;
  }

  /** Whether a picture in a cell is only a line between words. */
  isCutCell(node, pieces) {
    // a circle, a line that is level or many lines are a drawing
    if (pieces.some((p) => (p.kind === 'G' && /^lcircle/.test(this.record.fonts[p.font] || '')) || (p.kind === 'R' && p.box && p.box[2] - p.box[0] > 5)) || pieces.filter((p) => p.kind === 'W' && p.box).length > 2) return false;
    let n = node.up;
    while (n && !'CO'.includes(n.kind)) n = n.up;
    const text = pieces.filter((p) => isText(p) && p.text);
    return n?.kind === 'C' && !pieces.some(isImage) && text.filter((p) => /\p{L}/u.test(p.text)).length > 1 && this.under(n).every((p) => !isText(p) || pieces.includes(p));
  }

  /** The names in such a corner, from left to right. */
  wordsOfCorner(pieces) {
    const words = [];
    for (const p of pieces.filter(isText)) {
      const last = words.at(-1)?.at(-1);
      if (last && Math.abs(last.y - p.y) < 0.1 && p.x >= last.x2 - 0.2 * p.size && p.x - last.x2 < p.size) words.at(-1).push(p);
      else words.push([p]);
    }
    words.sort((a, b) => a[0].x - b[0].x);
    for (const [first] of words) first.space = true;
    return words.map(leaf);
  }

  /** Whether words stand before or behind a drawing in its paragraph or cell. */
  isInLine(node, pieces) {
    let n = node.up;
    while (n && !'PCOI'.includes(n.kind)) n = n.up;
    if (n?.kind === 'C') return true;
    const own = new Set(pieces);
    const boxes = pieces.filter((p) => p.y !== undefined || p.box).map((p) => (p.box ? [p.box[1], p.box[3]] : [p.y, p.y + p.size]));
    const [bottom, top] = [minOf(boxes.map((b) => b[0])), maxOf(boxes.map((b) => b[1]))];
    // another drawing beside it is no line of words
    const isDrawing = (p) => { for (let m = this.tree.at[p.moment]; m && m !== n; m = m.up) if (m.kind === 'V' && DRAWING.test(m.text)) return true; return false; };
    return n?.kind === 'P' && this.under(n).some((p) => isText(p) && /\p{L}/u.test(p.text) && !own.has(p) && !isDrawing(p) && p.stream === pieces[0]?.stream && p.y + p.size > bottom && p.y < top);
  }

  /** Marks what is drawn in the rows of a table that hold nothing else: more than a line, or the row would be left out as an empty one. */
  findSketches(table) {
    const visit = (n) => {
      for (const x of n.seq) {
        if (!x.seq) continue;
        if (x.kind !== 'V' || !DRAWING.test(x.text)) { visit(x); continue; }
        const pieces = this.under(x);
        const boxes = pieces.filter((p) => p.box && p.stream?.page).map((p) => p.box);
        if (!boxes.length) continue;
        const [x0, y0, x1, y1] = boxAround(boxes);
        if (x1 - x0 > 3 && y1 - y0 > 3) for (const p of pieces) if (p.box) p.isSketch = true;
      }
    };
    for (const r of table.seq) if (r.kind === 'R' && !this.under(r).some((p) => isImage(p) || (isText(p) && p.text))) visit(r);
  }

  /** Whether a drawing is all a cell of a table holds. */
  isAloneInCell(node) {
    let n = node.up;
    while (n && !'CO'.includes(n.kind)) n = n.up;
    return n?.kind === 'C' && !this.under(n).some((p) => isText(p) && p.text);
  }

  /** Whether rules go on in others of their colour and height: soul and ulem draw the ground or the line of some words piece by piece, a blank between them as a piece of its own. */
  isPartOfGround(line) {
    this.rulesOn ??= Map.groupBy(this.placed.pieces.filter((p) => p.kind === 'R' && p.box && p.stream), (p) => p.stream);
    const colourOf = (p) => (p.shapes || []).map((x) => x.colour).join();
    return this.rulesOn.get(line[0].stream).some((q) => !line.includes(q) && line.some((p) => Math.abs(p.box[1] - q.box[1]) < 0.1 && Math.abs(p.box[3] - q.box[3]) < 0.1
      && q.box[0] < p.box[2] + BETWEEN_PIECES && q.box[2] > p.box[0] - BETWEEN_PIECES && colourOf(p) === colourOf(q)));
  }

  /** The words on the page of a piece. */
  wordsBeside({ stream }) {
    this.wordsOn ??= Map.groupBy(this.placed.pieces.filter((p) => isText(p) && p.text && p.px !== undefined && p.stream), (p) => p.stream);
    return this.wordsOn.get(stream) || [];
  }

  /** What a drawing without an environment is to words: 'frame', a box around its own; 'behind', lines and colour behind or below those of others; '' a picture. */
  besideWords(pieces) {
    const lines = pieces.filter((p) => p.kind === 'W' && p.box);
    if (!lines.length || pieces.some(isImage)) return '';
    const hull = boxAround(lines.map((l) => l.box));
    const own = pieces.filter((p) => isText(p) && p.text && p.px !== undefined);
    if (own.length) {
      const [x0, y0, x1, y1] = [minOf(own.map((p) => p.px)), minOf(own.map((p) => p.py)), maxOf(own.map((p) => p.px2)), maxOf(own.map((p) => p.py + 0.5 * p.size))];
      const isAround = (b) => b[0] <= x0 && b[2] >= x1 && b[1] <= y0 && b[3] >= y1;
      // an edge of the frame may be a piece of its own
      const isEdge = (b) => b[3] <= y0 || b[1] >= y1 || ((b[2] <= x0 || b[0] >= x1) && b[2] - b[0] < 0.5 * own[0].size);
      return own.some((p) => /\p{L}/u.test(p.text)) && isAround(hull) && lines.every((l) => isAround(l.box) || isEdge(l.box)) ? 'frame' : '';
    }
    // the next character begins where the drawing ends, give or take a rounding; a line under or through words is near them, the ground of words covers them: a small drawing may reach up to the line above its own
    const near = (p) => (hull[3] - hull[1] < 0.4 * p.size ? 0.4 : -0.1) * p.size;
    return this.wordsBeside(lines[0]).some((p) => p.px2 - 0.2 * p.size > hull[0] && p.px + 0.2 * p.size < hull[2] && p.py < hull[3] + near(p) && p.py + 0.7 * p.size > hull[1]) ? 'behind' : '';
  }

  /** The letters in a drawing that belongs to its line, whatever pictures and layers they lie in. */
  lettersOf(node) {
    this.inSign = true;
    const letters = this.parts(node).filter((x) => !x.item);
    this.inSign = false;
    return letters;
  }

  environment(node) {
    const name = node.text;
    if (name === FRAME) return this.slides.frame(node);
    // \item<2-> opens one before it calls the next item
    if (this.slides && UNCOVERED.test(name)) return this.blocks(this.parts(node));
    if (QUOTATION.test(name)) (this.quotations ??= []).push(node);
    // \newtheorem{comment}: what is on the page is no comment
    if (name === 'comment' && !this.under(node).some((p) => isText(p) && p.text)) return [];
    // package program, which Springer's class loads, makes \(x\) a box of a program in one line
    if (/^program(box)?$/.test(name) && this.source.before(node.event, 2) === '\\(') {
      const formulas = (n) => n.seq.flatMap((x) => (!x.seq ? [] : x.kind === 'M' ? [x] : formulas(x)));
      const made = formulas(node);
      if (made.length) return made.flatMap((x) => this.formula(x));
    }
    // the picture of PGF inside that of TikZ, and its layers
    if (this.inSign) return this.parts(node).filter((x) => !x.item);
    if (DRAWING.test(name)) {
      const pieces = name.startsWith('picture') ? this.piecesOfPicture(node) : this.under(node);
      const reaction = this.drawnInReaction(node);
      if (reaction) { const tree = clarify(interpret(reaction.tree)); tellReactions(tree, true); return [element('Formula', [leaf(reaction.pieces)], { alt: speech(tree), tree, mathml: mathml(tree, false), tex: '', display: false })]; }
      // the corner of a table cut by a line has two names in it: \diagbox, \diaghead
      if (name === 'picture' && !pieces.some((p) => isImage(p) || (isText(p) && p.text)) && this.isAloneInCell(node)) { for (const p of pieces) p.running = true; return []; }
      if (name === 'picture' && this.isCutCell(node, pieces)) { for (const p of pieces) if (!isText(p)) p.running = true; return this.wordsOfCorner(pieces); }
      // the frame and the line \todo draws from its place in the text to the note
      if (!this.float && this.inMargin(node) && !pieces.some((p) => isImage(p) || (isText(p) && p.text))) { for (const p of pieces) p.running = true; return []; }
      // in a float too: its cells and arrows say all of it
      const said = name.startsWith('tikzcd') && this.diagramInWords(node);
      if (said) return [element('Formula', [leaf(pieces)], { alt: said, display: !this.isInLine(node, pieces) })];
      if (this.float && !this.isTyped(node) && this.isFrameOfPicture(pieces)) { for (const p of pieces) p.running = true; return []; }
      if (this.isTodo(node, pieces)) {
        for (const p of pieces) { p.repeated = false; if (!isText(p)) p.running = true; }
        const words = this.blocks(this.parts(node)).filter((x) => !x.item);
        if (!this.isInLine(node, pieces) && !this.inNote || words.some((x) => x.role !== 'P')) return words;
        const own = words.flatMap((x) => x.kids);
        const first = firstText({ kids: own });
        if (first) first.space = true;
        return own;
      }
      if (!this.isFramedWord(node, pieces) && this.isSign(node, pieces) && this.isInLine(node, pieces)) {
        const lines = pieces.filter((p) => !isText(p));
        for (const p of pieces) p.repeated = false;
        const letters = this.lettersOf(node);
        if (!lines.some((p) => p.kind === 'W' && p.box)) return letters;
        this.noteDrawn(node.event);
        return [element('Span', [leaf(lines)], { alt: SIGN_WITH }), ...letters];
      }
      if (this.isFramedWord(node, pieces)) {
        // a number in a disc is no count: "various 5 tasks"
        const isCircled = !!circledIn(pieces, this.record.fonts);
        for (const p of pieces) { p.repeated = false; if (!isText(p)) p.running = true; }
        const letters = this.lettersOf(node);
        return isCircled && letters.every((x) => x.pieces) ? [element('Span', letters, { alt: `circled ${wordsOf(letters.flatMap((x) => x.pieces)).trim()}`, language: 'en-US' })] : letters;
      }
      if (!this.float && this.source.describedAbove(node.event, 1) === undefined && !option(this.source.optionsOf(node.event).join(','), 'alt') && this.isFramedText(pieces)) {
        for (const p of pieces) if (p.kind === 'W') p.running = true;
        return this.blocks(this.parts(node));
      }
      if ((name === 'pgfpicture' || this.inMargin(node)) && !this.float) {
        const kind = this.besideWords(pieces);
        if (kind === 'frame') { for (const p of pieces) if (p.kind === 'W') p.running = true; return this.blocks(this.parts(node)); }
        if (kind === 'behind' && !this.isAloneInCell(node)) { for (const p of pieces) p.running = true; return []; }
      }
      for (const p of pieces) p.repeated = false;
      // a place for other drawings to lead to: nothing is drawn
      if (pieces.every((p) => p.kind === 'S' || (p.kind === 'W' && !p.box))) { for (const p of pieces) p.running = true; return []; }
      // the frame of a tcolorbox with its corners and tabs, by its own drawing or in an `overlay`: what is written on it is text
      if (this.isFrameOfBox(node) && !pieces.some(isImage) && (pieces.some((p) => isText(p) && /\p{L}/u.test(p.text)) || !pieces.some((p) => isText(p) && p.text))) {
        for (const p of pieces) { p.repeated = false; if (!isText(p)) p.running = true; }
        return this.blocks(this.parts(node)).filter((x) => !x.item);
      }
      const under = /^overpic/i.test(name) && within(node).find((x) => callOf(x) === 'G');
      if (under) return this.picture(pieces, under.event, 'includegraphics');
      return pieces.length ? this.picture(pieces, null, 'drawing', node.event) : [];
    }
    if (name === 'tabular' && this.source.uses('chemformula')) {
      const next = node.up.seq.slice(node.up.seq.indexOf(node) + 1).filter((x) => typeof x === 'object').slice(0, 2).find((x) => x.kind === 'V' && x.text === 'pgfpicture');
      if (next && this.labelsOfReaction(next).includes(node) && this.drawnInReaction(next)) return [];
    }
    if (!CODE.test(name) && this.source.codeEnvironments().has(name)) return this.code(node);
    // ltablex makes a longtable of each tabularx
    if (name === 'tabularx' && !this.float && /\\end(?:first)?head\b/.test(this.source.between(node.event, this.event(node.to) || node.event))) return this.floated(node, 'longtable');
    if (FLOAT.test(name) && !this.float) return this.floated(node, name);
    // a kind of float the author or a class has made: \DeclareFloatingEnvironment, \newfloat
    if (!this.float && name !== 'document' && !LIST.test(name) && !node.isList) {
      const calls = within(node, 'V').map(callOf);
      if ((calls.includes('K') || (!CODE.test(name) && !this.source.codeEnvironments().has(name) && hasRegion(node, 'K'))) && !calls.some((c) => /^H\d$/.test(c))) return this.floated(node, name);
    }
    if (BOX.test(name) && !this.float) {
      const call = within(node, 'V').find((x) => callOf(x) === 'KO');
      if (call) return this.floated(node, this.source.argumentsOf(call.event, 2)?.braces[0]?.trim() || 'figure');
    }
    if (tables.isTabularray(node, this.source)) {
      // the paragraph its cells stand in may go on after it (record.js)
      const next = node.up?.seq[node.up.seq.indexOf(node) + 1];
      const beginning = (y) => (typeof y === 'number' ? y : y.from);
      if (next?.kind === 'P' && next.from < node.to) {
        append(node.seq, next.seq.filter((y) => beginning(y) <= node.to));
        next.seq = next.seq.filter((y) => beginning(y) > node.to);
      }
      const made = making('table', node, () => tables.typedTable(this, node), () => null, () => this.under(node));
      if (made) return made;
      this.notes.push({ kind: 'table', text: 'This table of tabularray could not be read as a table', event: node.event });
    }
    if (name === 'tasks' && this.source.uses('tasks')) { const made = this.tasks(node); if (made) return made; }
    if (name === 'theindex') return this.index(node);
    if (CODE.test(name)) return this.code(node);
    // LuaTeX's notes have the line of the \par itself
    const isParagraph = (last, p) => p.file === last.file && p.line > last.line && /^\s*(\\par\s*)?$/.test(this.source.lines(p.file)[p.line] ?? '-');
    // in a list of symbols set with tabbing each line is an entry; IEEEtran's biography has no paragraphs for TeX, only for its author
    const begins = name === 'tabbing' ? () => true : /^IEEEbiography/.test(name) ? (p, last) => this.source.hasEmptyLine(last, p) || isParagraph(last, p) : null;
    if (begins) return this.blocks(this.parts(node)).flatMap((x) => (x.role === 'P' ? partAtLines(x, begins) : x.item ? [] : [x]));
    const parts = this.parts(node);
    // memoir's holds its heading, and the list in an environment of its own
    if (name === 'thebibliography' && !node.isList && parts.some((x) => x.role === 'L')) return this.blocks(parts.filter((x) => !x.item));
    // a caption or heading is one line of words, whatever is counted in it
    if (IN_LINE.test(name) && (this.isNamed(node) || this.rangeOf(this.under(node).find(isText) || {}))) return parts.filter((x) => !x.item);
    // columns begun behind the list's own begin hold its items
    if (!node.isList && !LIST.test(name) && parts.some((x) => x.item) && this.listAround(node)) return this.blocks(parts);
    if (LIST.test(name) || (node.isList && parts.some((x) => x.item) && !NO_LIST.test(name))) return this.list(this.blocks(parts), name === 'list' && this.isInAlgorithm(node) ? 'algorithmic' : name);
    const rest = this.titleFirst(node, parts.filter((x) => !x.item));
    // picinpar's window has its caption among its options
    if (/^(fig|tab)window$/.test(name)) for (const x of rest) if (x.role === 'P' && CAPTION_WORDS.test(textOf(x))) Object.assign(x, { role: 'Caption', caption: firstText(x).moment });
    if (this.isOfAlgorithm2e(name)) return algorithms.stepsOf(this.blocks(rest));
    if (/^(dmath|dseries|dgroup)\*?$/.test(name)) return this.ofBreqn(node, this.blocks(rest));
    let around = node.up;
    while (around?.kind === 'V') around = around.up;
    if (name === 'varwidth' && around?.kind === 'P' && rest.length === 1 && rest[0].role === 'P' && this.isInLine(node, this.under(node))) {
      const first = firstText(rest[0]);
      if (first) first.space = true;
      return rest[0].kids;
    }
    return around?.kind === 'P' && rest.every(isInline) ? rest : this.blocks(rest);
  }

  /** Whether a node lies in a caption or heading that the engine side has named. */
  isNamed(node) {
    for (let n = node.up; n; n = n.up) if (n.kind === 'Y' && /^(KO?|H\d)$/.test(n.text)) return true;
    return false;
  }

  /** Whether a node lies in a list that has begun and had no item of its own before it. */
  listAround(node) {
    let n = node.up;
    while (n && !n.isList && 'VP'.includes(n.kind) && !(n.kind === 'V' && LIST.test(n.text))) n = n.up;
    // an environment of the author's own that begins with an \item
    const opening = node.seq.find((x) => typeof x === 'object' || this.made(x).some(isText));
    if (n?.isList && opening?.kind === 'X' && callOf(opening) === 'I' && this.source.own().some((file) => this.source.lines(file).some((l) => l.includes(`environment{${node.text}}`)))) return true;
    if (!n?.isList) return false;
    const before = n.seq.slice(0, n.seq.findIndex((x) => x.from >= node.from));
    // \list without its environment ends where nobody tells: no text stands between it and its first \item
    const since = before.slice(before.findLastIndex((x) => x.kind === 'X' && callOf(x) === 'L') + 1);
    const isItem = (x) => x.kind === 'X' && callOf(x) === 'I';
    // an output routine that runs there, as that of lineno does at every paragraph, sets what came before
    const holdsText = (x) => (typeof x === 'number' ? this.made(x) : x.seq && x.kind !== 'O' ? this.under(x) : []).some(isText);
    if (!before.some(isItem) && !since.some(holdsText)) return true;
    // two minipages beside each other, right behind the list's own begin or an empty \item[]: the items of the second go on after those of the first
    const first = since.findIndex((x) => x.kind === 'V' && x.text === node.text && x !== node);
    return first >= 0 && /^(minipage|column)$/.test(node.text) && !since.slice(0, first).some(holdsText) && before.slice(0, before.length - since.length + first).filter(isItem).length < 2 && !since.slice(first).some(isItem);
  }

  /**
   * A listing, a paragraph for each line of the source, with its caption: that
   * among the options of \\lstlisting, or what the author's own environment sets
   * from its arguments, which has the place of \\begin or \\end.
   */
  code(node) {
    const { event } = node;
    const end = this.event(node.to) || event;
    const [options] = this.source.optionsOf(event);
    const title = this.source.lettersOf(option(options || '', 'caption') || option(options || '', 'title') || '');

    // the letters of a formula are others in the source than on the page, and a number has none there
    const written = utf8(option(options || '', 'caption') || option(options || '', 'title') || '');
    const other = written.search(/\$|\\\(|\\[A-Za-z]*ref(?![A-Za-z])/);
    const start = other >= 0 ? this.source.lettersOf(written.slice(0, other)) : '';
    const lines = [];
    const out = [];
    let behindSign = false;
    const isBeside = (p) => p.file === event.file && (p.line === event.line || p.line === end.line);
    const begins = (p) => { const x = block('P', [element('Code', [])], { listing: node }); lines.push(x); x.first = p; return x.kids[0].kids; };
    for (const x of this.blocks(this.parts(node)).filter((y) => !y.item)) {
      if (x.role === 'Caption' && !out.length) { out.push(x); continue; } // named by the engine side
      if (x.role !== 'P') { lines.push(x); continue; }
      const caption = title && !out.length && this.titleIn(x, title);
      if (caption) out.push(caption);
      else if (start.length > 5 && !out.length && CAPTION_WORDS.test(textOf(x)) && letters(textOf(x)).slice(0, start.length + 20).includes(start)) {
        Object.assign(x, { role: 'Caption', caption: firstText(x).moment });
        out.push(x);
        continue;
      }
      let line = null;
      let last = null;
      for (const kid of x.kids) {
        if (BROKEN.test(textOf(kid).trim())) { for (const p of piecesOf(kid)) p.repeated = true; behindSign = true; continue; }
        let from = 0;
        (kid.pieces || [firstText(kid)]).forEach((p, i) => {
          if (!p || !isText(p)) return;
          // the blank behind the sign is the package's, unless the author typed one there
          if (behindSign && last?.line === p.line) Object.assign(p, { follows: last, space: !(this.source.lines(p.file)[p.line] || '').includes(last.text + p.text) });
          behindSign = false;
          if (p.text === '␣') Object.assign(p, { text: ' ', as: ' ' });
          const isNext = last && Math.abs(p.y - last.y) > 0.5 * p.size && (p.line !== last.line || p.file !== last.file || (p.font !== last.font && /^\d$/.test(p.text) && isBeside(p) && NUMBERED_LABEL.test(wordsOf(line.flatMap(piecesOf)))));
          if (isNext) {
            if (kid.pieces && i > from) line.push(leaf(kid.pieces.slice(from, i)));
            from = i;
            line = null;
          }
          line ??= begins(p);
          if (lines.at(-1).first === null) lines.at(-1).first = p; // a drawing began it
          last = p;
        });
        line ??= begins(null);
        line.push(kid.pieces ? leaf(kid.pieces.slice(from)) : kid);
      }
    }
    // the signs of fvextra where a line was broken: \\begin{Verbatim}[breaksymbolleft=…]
    if (/^[BL]?Verbatim/.test(node.text)) {
      const text = lines.flatMap((x) => (x.first ? textPieces(x) : [])).filter((p) => p.text);
      const isTyped = (p) => { const line = utf8(this.source.lines(p.file)[p.line] || ''); return !line || line.includes(p.text) || line.includes('\\'); };
      const [size, isSign] = [text[0]?.size, (p) => /^[^\p{L}\p{N}\x00-\x7f]+$/u.test(p.text) && !(MONOSPACED.test(this.record.fonts[p.font]) && isTyped(p))];
      const isBroken = (p, q) => q && !isSign(q) && q.line === p.line && Math.abs(q.y - p.y) > 0.5 * size && Math.abs(q.y - p.y) < 3 * size;
      for (const p of text) if (isSign(p) && text.some((q) => isBroken(p, q))) p.running = true;
      for (let i = lines.length - 1; i >= 0; i--) if (lines[i].first && text.length && textPieces(lines[i]).every((p) => p.running)) lines.splice(i, 1);
    }
    const isOfListings = node.text === 'lstlisting' || !CODE.test(node.text);
    const code = lines.filter((x) => {
      if (!x.first || !isOfListings || !isBeside(x.first) || !textPieces(x).every(isBeside)) return true;
      if (!out.length && NUMBERED_LABEL.test(textOf(x))) { out.push(Object.assign(x, { role: 'Caption', kids: x.kids[0].kids, caption: x.first.moment })); return false; }
      return true;
    });
    // what the author's environment sets above the code is no code; fancyvrb's lines have the place of \\begin too, up to the end of a page
    const typed = letters(this.source.lines(event.file).slice(event.line + 1, end.line).map((l) => this.source.lettersOf(l.replace(/(\\[A-Za-z]+)\{\}/g, '$1 '))).join(''));
    const isAbove = (x) => x.first?.line === event.line && x.first.file === event.file && !/^\d+$/.test(textOf(x)) && !typed.startsWith(letters(textOf(x)).slice(0, 20));
    if (!CODE.test(node.text) && lines.some((x) => x.first && x.first.line !== event.line)) for (const x of code) if (isAbove(x)) { x.kids = x.kids[0].kids; delete x.listing; }
    // the words \\begin{Verbatim}[label=…] has in its frame
    const label = /^([BL]?Verbatim|minted)/.test(node.text) && this.source.lettersOf(option(options || '', 'label') || '');
    if (label) partLabels(code, label);
    if (label) for (const x of code) if ((x.first?.line === event.line || x.first?.line === end.line || (node.text.startsWith('minted') && letters(textOf(x)) === label)) && label.includes(letters(textOf(x))) && letters(textOf(x))) { while (x.kids[0]?.role === 'Code') x.kids = x.kids[0].kids; delete x.listing; x.isLabel = true; }
    if (!out.length) return code;
    const [caption] = out;
    const below = code.length && firstText(code[0])?.moment < firstText(caption).moment;
    return [block('Sect', below ? [...code, caption] : [caption, ...code], { float: { name: 'listing', figures: [], captions: [caption], descriptions: [] } })];
  }

  /** Takes a caption off the begin of a paragraph: a label and the words `title` (letters()); null when it has none. */
  titleIn(paragraph, title) {
    const text = textPieces(paragraph);
    let s = '';
    let n = 0;
    while (n < text.length && s.length < title.length + 40 && !s.includes(title)) s += letters(text[n++].text);
    if (!s.includes(title)) return null;
    // signs that end it: a point, a bracket
    while (text[n] && /^[^\p{L}\p{N}]$/u.test(text[n].text) && Math.abs(text[n].y - text[n - 1].y) < 0.3 * text[n].size) n++;
    const taken = new Set(text.slice(0, n));
    const part = (kids, is) => kids.map((x) => (x.pieces ? leaf(x.pieces.filter((p) => taken.has(p) === is)) : taken.has(firstText(x)) === is ? x : leaf([]))).filter((x) => !x.pieces || x.pieces.length);
    const caption = block('Caption', part(paragraph.kids, true), { caption: text[0].moment });
    paragraph.kids = part(paragraph.kids, false);
    return caption;
  }

  /** An index: its name is a heading that often no call tells. */
  index(node) {
    const kids = this.blocks(this.parts(node)).filter((x) => !x.item);
    const [first] = kids;
    if (first?.role === 'P' && kids.length > 1 && !/\d/.test(textOf(first)) && textOf(first).length < 40 && firstText(first).size > 1.1 * (firstText(kids[1])?.size || Infinity)) {
      const called = this.headings.find((h) => h.moment >= node.from && h.moment <= node.to && !h.found);
      Object.assign(first, { role: 'H', heading: called || { level: this.topLevel } });
      if (called) called.found = true;
    }
    return kids;
  }

  /** The words of the captions called for in a node, as far as they are known. */
  captionsIn(node) {
    const isIn = (c) => c.moment > node.from && c.moment < (node.to ?? Infinity);
    const said = [...this.captions.filter(isIn).map((c) => c.args?.braces.at(-1)), ...this.partCalls.filter(isIn).map((c) => c.args?.brackets.at(-1) || c.args?.braces[0])];
    // \subtable of package subfigure is no call the record has
    if (FLOAT.test(node.text || '')) for (const [, words] of this.source.between(node.event, this.event(node.to) || node.event).matchAll(/\\subtable\s*\[([^\]]*)\]/g)) said.push(words);
    return said.map((tex) => this.source.lettersOf(tex || ''));
  }

  /** Whether a paragraph is a caption called for in a node, by its words. */
  isCaptionOf(node, x) {
    const words = letters(textOf(x));
    const own = letters(textOf(x).replace(LABEL, ''));
    return this.captionsIn(node).some((w) => w && (own === w || words === w || (w.length > 5 && words.includes(w) && words.length < 2 * w.length + 60)));
  }

  /**
   * The parts of a frame of mdframed or tcolorbox. Their title is made when the
   * text is done, and stands above it; where the frame goes on it may be set
   * again. A box that counts as a figure has its caption for a title.
   */
  titleFirst(node, parts) {
    this.hasFrames ??= ['mdframed', 'tcolorbox', 'framed'].some((p) => this.source.uses(p));
    const isBox = node.seq.some((x) => x.kind === 'V' && x.text === 'tcb@savebox');
    if (!this.hasFrames || parts.length < 2) return parts;
    const first = parts.map(firstText).find(Boolean);
    // where the first part has lines, what begins right of them all is the next column: a theorem goes on there, above its beginning
    const begins = parts.findIndex((x) => !isInline(x));
    const words = parts.slice(0, Math.min(begins < 0 ? 1 : begins + 1, parts.length - 1)).flatMap(piecesOf).filter((p) => isText(p) && p.text && p.stream === first.stream);
    const edge = words.some((p) => p.y < first.y - 0.8 * first.size) ? maxOf(words.map((p) => p.x2 ?? p.x)) : Infinity;
    const isAbove = (x) => {
      const p = firstText(x);
      if (p && p.x > edge) return false;
      return !p || (p.stream === first.stream && p.y > first.y + 0.8 * p.size && p.x < first.x + 40 * p.size);
    };
    let from = parts.length;
    while (from > 1 && isAbove(parts[from - 1])) from--;
    // a title is a line or two; the frame itself is a drawing without words
    let title = parts.slice(from).filter(firstText);
    if (title.length > 2 || wordsOf(title.flatMap(piecesOf)).length > 200) title = [];
    if (!title.length && isBox && (parts[0].pieces || parts[0].role === 'P') && parts.slice(1).some((x) => x.role)) title = [parts[0]];
    if (!title.length) return parts;
    const heading = letters(textOf(title[0]));
    // a title set again is made behind all the text, and stands above that of its page: a line that merely begins with the same words, or the next } of a listing, does not
    const lowest = new Map();
    const isAgain = (x) => {
      const p = firstText(x);
      if (!p) return false;
      const isAboveOthers = lowest.has(p.stream) && lowest.get(p.stream) < p.y - 0.5 * p.size;
      lowest.set(p.stream, Math.min(p.y, lowest.get(p.stream) ?? Infinity));
      return isAboveOthers && !title.includes(x) && x.role === 'P' && p.stream !== first.stream && heading.length > 1 && letters(textOf(x)).startsWith(heading) && textOf(x).length < textOf(title[0]).length + 30;
    };
    const again = isBox ? parts.filter(isAgain) : [];
    for (const p of again.flatMap(piecesOf)) p.repeated = true;
    const rest = parts.filter((x) => !title.includes(x) && !again.includes(x));
    title = title.map((x) => (x.pieces ? block('P', [x]) : x));
    if (!isBox || !CAPTION_WORDS.test(textOf(title[0])) || !rest.some((x) => x.role === 'Figure' || x.role === 'Table')) return [...title, ...rest];
    Object.assign(title[0], { role: 'Caption', caption: firstText(title[0]).moment });
    return [block('Sect', [...title, ...rest])];
  }

  /** The display of an environment of breqn, which sets formulas of the line in boxes of its own, the number as text beside them: one formula. */
  ofBreqn(node, kids) {
    const isFormula = (x) => x.role === 'Formula' && x.tree;
    const shown = (x) => (isFormula(x) ? [x] : (x.kids || []).flatMap(shown));
    const isPart = (x) => shown(x).length > 0 || NUMBER.test(textOf(x).trim()) || !firstText(x);
    const out = [];
    let run = [];
    const flush = () => {
      const formulas = run.flatMap(shown);
      if (!formulas.length) { append(out, run); run = []; return; }
      const inFormulas = new Set(formulas.flatMap(piecesOf));
      const pieces = run.flatMap(piecesOf);
      const beside = wordsOf(pieces.filter((p) => isText(p) && !inFormulas.has(p))).trim();
      const number = NUMBER.test(beside) ? beside : '';
      const trees = formulas.map((x) => x.tree);
      let tree = trees[0];
      // \\begin{math} a=1 \\end{math}, \\begin{math} b=2 \\end{math}
      if (/^dseries/.test(node.text)) tree = { type: 'mrow', kids: trees.flatMap((t, i) => (i && beside.includes(',') ? [{ type: 'mo', text: ',' }, t] : [t])) };
      else if (trees.length > 1) tree = { type: 'mtable', rows: trees.map((t) => [t]), lines: true };
      if (number) tree = { type: 'mrow', kids: [tree, numbered(number)] };
      out.push(element('Formula', [leaf(pieces)], { alt: speech(tree), tree, mathml: mathml(tree, true), tex: formulas.map((x) => x.tex).join(' '), display: true, isApart: true, guarded: formulas[0].guarded }));
      run = [];
    };
    for (const x of kids) { if (isPart(x)) run.push(x); else { flush(); out.push(x); } }
    flush();
    return out;
  }

  /** Whether an environment is one of package algorithm2e, which sets each step as a paragraph. */
  isOfAlgorithm2e(name) {
    this.has2e ??= this.source.uses('algorithm2e');
    return this.has2e && /^(algorithm|algorithm2e|algocf|procedure|function|algo|algocf@[A-Za-z]+)\*?$/i.test(name);
  }

  isInAlgorithm2e(node) {
    for (let n = node.up; n; n = n.up) if (n.kind === 'V' && this.isOfAlgorithm2e(n.text)) return true;
    return false;
  }

  /** Whether all tables of a float are the parts of one longtable, typed in it to have a number. */
  holdsLong(node, kids) {
    const inside = (n) => (n.seq || []).flatMap((x) => (x.kind === 'V' && tables.isLong(x.text) ? [x] : inside(x)));
    const long = kids.filter((x) => x.role === 'Table').length > 1 ? inside(node) : [];
    if (long.length !== 1) return false;
    const own = new Set(this.under(long[0]));
    return kids.every((x) => x.role !== 'Table' || piecesOf(x).filter(isText).every((p) => own.has(p)));
  }

  floated(node, name) {
    const float = { name, node, figures: [], captions: [], descriptions: [] };
    this.float = float;
    const kids = this.blocks(this.parts(node)).filter((x) => !x.item);
    this.float = null;
    if (!kids.length) return [];
    // the ruled styles set all of it in a box of their own
    if (this.isOfAlgorithm2e(name) || (name === 'lrbox' && this.isInAlgorithm2e(node))) replace(kids, 0, kids.length, algorithms.stepsOf(kids));
    if (tables.isLong(name) || this.holdsLong(node, kids)) tables.joinLongTable(kids);
    this.joinOverlaid(kids, float);

    if (/^(mp)?(super|x)tabular/.test(name)) { tables.joinPages(kids); (this.paged ??= []).push({ node, float, table: kids.find((x) => x.role === 'Table') }); }

    const words = [];
    // what a call typesets does not always come from the place of its argument: there its words tell
    const called = this.captionsIn(node);
    const has = (list) => list.reduce((n, x) => n + (x.pieces ? 0 : x.role === 'Caption' ? 1 : has(x.kids)), 0);
    const isTyped = (x) => has(kids) < Math.max(1, called.length) && CAPTION_WORDS.test(textOf(x));
    const nameCaptions = (list) => {
      for (const x of list) {
        if (x.pieces || ['Table', 'L', 'Note', 'Caption'].includes(x.role)) continue;
        if (x.role !== 'P') { nameCaptions(x.kids); continue; }
        const byCall = this.isCaptionOf(node, x);
        if (!byCall && !isTyped(x)) continue;
        Object.assign(x, { role: 'Caption', caption: firstText(x)?.moment });
        words.push(letters(textOf(x)));
      }
    };
    nameCaptions(kids);
    joinCaptionParts(kids);
    dropSquares(kids);
    // its picture stands in the figure right before it, both together on the page
    const before = this.lastFloat;
    const alone = kids.every((x) => x.role === 'Caption');
    if (alone && before && before.float.figures.length && !before.float.captions.length && /figure/i.test(name) && /figure/i.test(before.float.name)
      && /^(?:[^\\\s]*|\s*\\end\s*\{[a-z]*figure\*?\})\s*\\begin\s*\{[a-z]*figure\*?\}?$/i.test(this.source.between(before.end, node.event).split('\n').map(withoutComment).join('\n'))) {
      append(before.sect.kids, kids);
      append(before.float.captions, kids);
      return [];
    }
    // Xy-pic draws with characters of its fonts, and has no environment around \\xygraph and \\xypolygon
    if (/figure/i.test(name) && !float.figures.length && !find(kids, (x) => x.role === 'Table' || (x.role === 'Formula' && !x.mathml))) {
      const inCaption = new Set(kids.filter((x) => x.role === 'Caption').flatMap(piecesOf));
      const drawn = this.under(node).filter((p) => !inCaption.has(p));
      if (drawn.some((p) => p.kind === 'G' && XY_FONT.test(this.record.fonts[p.font]))) {
        this.float = float;
        const at = kids.findIndex((x) => x.role !== 'Caption');
        const captions = kids.filter((x) => x.role === 'Caption');
        replace(kids, 0, kids.length, captions);
        replace(kids, Math.max(0, Math.min(at, captions.length)), 0, this.picture(drawn, null, 'drawing', node.event));
        this.float = null;
      }
    }
    // a picture made of rules only, or by \tikz without an environment
    if (/figure/i.test(name) && !float.decorated && alone) {
      this.float = float;
      let drawn = this.under(node).filter((p) => 'RW'.includes(p.kind) && p.box);
      // each part with a caption of its own has its picture
      const parts = this.partsOfFloat(node).flatMap((part) => kids.filter((x) => part.holds(firstText(x)?.moment)).map((caption) => ({ caption, part })));
      if (parts.length > 1) {
        for (const { caption, part } of parts) {
          const own = drawn.filter((p) => part.holds(p.moment));
          if (own.length) replace(kids, kids.indexOf(caption), 0, this.picture(own, null, 'drawing', part.event));
          drawn = drawn.filter((p) => !own.includes(p));
        }
      }
      if (drawn.length) replace(kids, 0, 0, this.picture(drawn, null, 'drawing', node.event));
      this.float = null;
    }
    tables.takeTitle(kids);
    // some packages set the caption when the table is done, and put it above
    const shown = kids.filter((x) => x.role === 'Table' || x.role === 'Figure');
    const under = kids.findIndex((x) => x.role === 'Caption');
    if (shown.length === 1 && under > kids.indexOf(shown[0])) {
      const [a, b] = [firstText(kids[under]), piecesOf(shown[0]).find((p) => p.stream?.page && p.y !== undefined)];
      if (a && b && a.stream === b.stream && a.y > b.y && piecesOf(shown[0]).every((p) => p.y === undefined || p.y < a.y)) replace(kids, 0, 0, kids.splice(under, 1));
    }
    const captions = (list) => list.flatMap((x) => (x.pieces ? [] : x.role === 'Caption' ? [x] : captions(x.kids)));
    float.captions = captions(kids);
    // \subfloat sets the caption of a part without a call of \caption
    if (within(node).some((x) => callOf(x) === 'SF')) for (const x of kids) if (x.role === 'P' && /^\([\p{L}\d]{1,3}\)/u.test(textOf(x))) Object.assign(x, { role: 'Caption', caption: firstText(x).moment });
    const source = (words.length && this.source.floatWithCaption(words, /^sub/.test(name))) || this.source.lines(node.event.file).slice(node.event.line, (this.event(node.to)?.line || node.event.line) + 1).map(withoutComment).join('\n');
    if (float.decorated && !float.figures.length && float.captions.length && /figure/i.test(name)) {
      this.notes.push({ kind: 'decoration', text: 'The only picture of a figure with a caption is marked as decoration, so a screen reader says nothing about it', event: node.event });
    }
    float.whole = this.source.figureDescribedAbove(node.event);
    float.descriptions = this.source.descriptionsIn(source);
    // a call over several lines, of a command that makes the float: TeX has read them all before it begins
    if (!float.descriptions.length && this.source.hasDescriptions()) {
      for (const { text } of this.source.callsEndingAt(node.event)) {
        if (!text.includes('\n')) continue;
        float.descriptions = this.source.descriptionsIn(text);
        if (float.descriptions.length) break;
      }
    }
    const sect = block('Sect', kids, { float });
    this.lastFloat = { sect, float, end: this.event(node.to) || node.event };
    return [sect];
  }

  /** Arrows drawn one after the other over a figure's boxes are one picture, for which the author writes one description. */
  joinOverlaid(kids, float) {
    for (let i = 0; i < kids.length; i++) {
      while (kids[i].over && kids[i + 1]?.over) {
        const [next] = kids.splice(i + 1, 1);
        append(kids[i].kids[0].pieces, next.kids[0].pieces);
        float.figures.splice(float.figures.indexOf(next), 1);
      }
      if (!kids[i].pieces) this.joinOverlaid(kids[i].kids, float);
    }
  }

  /** The subfigures of a float. The first one begins before its paragraph does, so that the tree does not have it. */
  partsOfFloat(node) {
    const { events } = this.record;
    const out = [];
    const open = [];
    for (let i = node.from + 1; i < (node.to ?? events.length); i++) {
      if (events[i]?.code === 'V') open.push(i);
      if (events[i]?.code !== 'v') continue;
      const from = open.pop();
      if (/^(sub|minipage$)/.test(events[from]?.text)) out.push({ event: events[from], holds: (moment) => moment > from && moment < i });
    }
    return out;
  }

  /** Says what the line stands for that a bibliography has in place of an author it has just named (\bysame). */
  sameAuthor([paragraph]) {
    const first = paragraph?.role === 'P' && firstText(paragraph);
    if (!first || !/^[,.:]$/.test(first.text)) return;
    const lines = [first.moment, first.moment - 1].flatMap((moment) => this.made(moment)).filter((p) => p.kind === 'R' && p.box && p.stream === first.stream);
    const line = lines.find(({ box: [x0, y0, x1, y1] }) => x1 <= first.x + 0.2 * first.size && first.x - x1 < first.size && x1 - x0 > 1.5 * first.size && y1 - y0 < 0.15 * first.size && Math.abs(y0 - first.y) < 0.6 * first.size);
    // typed there without a command, the line was one to write on
    if (line) paragraph.kids = paragraph.kids.filter((k) => k.alt !== 'blank' || !piecesOf(k).includes(line));
    if (line) paragraph.kids.unshift(element('Span', [leaf([line])], { alt: 'the same author or authors', language: 'en-US', isOfPaper: true }));
  }

  list(kids, name) {
    // the contents of one chapter, by minitoc
    if (name === 'mtc@verse') return kids.filter((x) => !x.item);
    const before = [];
    const items = [];
    const bare = new Set();
    /** What the theme of slides draws before an entry: a bullet, or a number on a ball. */
    const drawn = new Set();
    const numbered = new Set();
    for (const x of kids) {
      if (x.item) { items.push([]); if (x.isBare) bare.add(items.at(-1)); if (x.hasDrawnMark) drawn.add(items.at(-1)); if (x.hasDrawnNumber) numbered.add(items.at(-1)); } else (items[items.length - 1] || before).push(x);
    }
    const full = items.filter((i) => i.length);
    if (IN_LINE.test(name)) giveBackJoins(full);
    const labels = full.map((item) => (drawn.has(item) && OF_BULLETS.test(name) ? null : numbered.has(item) && item.length > 1 && item[0].role === 'P' && item[0].kids.length === 1 && item[0].kids[0].pieces && textOf(item[0]).length < 6 ? item.shift().kids[0] : takeLabel(item, this, name)));
    if (/^(thebibliography|biblist)\*?$/.test(name)) for (const item of full) this.sameAuthor(item);
    // LaTeX makes its indented passages (abstract, quotation) as a list of one nameless item
    if (full.length === 1 && !labels[0] && !LIST.test(name)) return [...before, ...full[0]];
    // and passages with a name: Key words: …
    if (full.length === 1 && !LIST.test(name) && full[0][0]?.role === 'P' && /\p{L}{4}/u.test(textOf(labels[0]))) {
      full[0][0].kids.unshift(labels[0]);
      return [...before, ...full[0]];
    }
    const out = full.map((item, i) => {
      const label = labels[i];
      return block('LI', [...(label ? [element('Lbl', [label])] : []), block('LBody', item)], OF_BULLETS.test(name) && !label && !bare.has(item) ? { isMarkDrawn: true } : undefined);
    });
    return out.length ? [...before, block('L', name === 'algorithmic' ? algorithms.nest(algorithms.tellBraces(out, (file) => this.source.lines(file))) : out, { numbered: NUMBERED.test(name) })] : before;
  }

  // ---- figures

  /** What a sign is that a package draws or takes from a picture of its own: \usym{2713}, \twemoji{smile}; or null. */
  signOf(where) {
    if (!where) return null;
    const code = parseInt(/\busym([\da-f]{4,5})\.tikz$/i.exec(this.source.files[where.file])?.[1], 16);
    if (code) return SIGN_NAMES.find(([, codes]) => codes.includes(code))?.[0] || String.fromCodePoint(code);
    if (/\\orcid[a-z]*\s*(\{[^{}]*\}\s*)*$/i.test(this.source.before(where, 200))) return 'ORCID';
    const emoji = /-twemojis\.pdf\}/.test(where.text) && /\\(?:text)?twemoji\s*(?:(?:\[[^\]]*\])\s*)?\{([^{}]+)\}?\s*$/.exec(this.source.before(where, 200));
    return emoji ? emoji[1].replace(/_/g, ' ') : null;
  }

  /**
   * A figure made of `pieces`. `call`: the \includegraphics that made it;
   * `where`: the event whose place in the source is reported without one.
   */
  picture(pieces, call, kind, where = call) {
    const args = call && this.source.argumentsOf(call);
    const options = (args ? args.brackets : where && WITH_KEYS.test(where.text) ? this.source.optionsOf(where) : []).join(',');
    const place = `${where?.file} ${where?.line}`;
    const nth = where ? (this.onLine.get(place) || 0) + 1 : 1;
    this.onLine.set(place, nth);
    const key = [undefined, 'false'].includes(option(options, 'artifact')) ? option(options, 'alt') : '';
    const commands = kind === 'drawing' && where ? this.commandsBehind(where) : null;
    let described = key === undefined ? where && this.source.describedAbove(where, nth) : key && (this.source.wordsOf(key) || null);
    if (described === undefined && commands) {
      described = this.calls.describedBy(commands, (body) => descriptionIn(body, this.source));
      // a sign in a formula is no decoration, whatever its definition says for the others
      if (described === '' && commands.inFormula) { described = null; if (commands[0]) commands[0].isAskable = false; }
    }
    const sign = described ? null : this.signOf(where);
    const [x0, y0, x1, y1] = boxAround(pieces.map((p) => p.box).filter(Boolean));
    if (described === undefined && !sign && !this.float && kind === 'includegraphics' && args?.braces[0] && x1 - x0 < 20 && y1 - y0 < 20 && this.source.isOfClass(args.braces[0].trim()) && !this.isAllOfLink(pieces)) described = '';
    if (described === '') {
      this.decorative = (this.decorative || 0) + 1;
      if (this.float) this.float.decorated = true;
      for (const p of pieces) { p.running = true; p.isDecoration = true; }
      return [];
    }
    // a small box drawn by hand is a sign, and no picture that somebody has to describe; one that has a name by its command is asked for there
    if (!described && !sign && kind === 'drawing' && !this.float && !this.isDrawnInFormula && !(commands || []).some((c) => this.calls.isName(c) && !/qed|proof|box|square|end|cvd|beweis|preuve|dem/i.test(c.name)) && x1 - x0 < 14 && y1 - y0 < 14 && y1 - y0 > 3 && !signColour(pieces) && (/^(?:open )?square$/.test(loneShapeName(pieces) || '') || (!pieces.some((p) => isText(p) || isImage(p)) && pieces.filter((p) => p.kind === 'R' && p.box).length === 4 && openBox(pieces.filter((p) => p.kind === 'R' && p.box), 0)))) {
      for (const p of pieces) p.key = true;
      return [element('Span', [leaf(pieces)], { alt: 'square', language: 'en-US', isSquare: true })];
    }
    const named = !described && !sign && kind === 'drawing' && !pieces.some(isText) && nameOfKey(pieces, this.wordsBeside(pieces.find((p) => p.stream) || {}));
    if (named) for (const p of pieces) p.key = true;
    if (named) return [element('Span', [leaf(pieces)], { alt: named, key: { event: where, nth } })];
    const figure = block('Figure', [leaf(pieces)], {
      picture: { typed: !!where && DRAWN_BY_HAND.test(this.source.before(where, 400)), kind: call || kind === 'drawing' ? kind : 'other', graphic: args?.braces[0] && !/\\\w*@/.test(args.braces[0]) ? utf8(args.braces[0].trim()) : null, event: where, nth, commands },
      float: this.float,
      described: described || null,
      sign,
    });
    if (kind === 'drawing' && !described && where && this.source.drawsOver(where, this.commandsBehind(where)?.[0]?.name)) figure.over = true;
    if (this.float) this.float.figures.push(figure);
    return [figure];
  }

  /** Whether a link has nothing to show but this picture: left out, it would leave the link without a place. */
  isAllOfLink([piece]) {
    if (this.record.links.some((l) => l.isBare && l.from < piece.moment && piece.moment <= l.to)) return true;
    const { pieces } = piece.stream || {};
    if (!pieces) return false;
    const at = pieces.indexOf(piece);
    const ends = (p) => p.kind === 'W' && p.arg === LINK_ENDS;
    let from = at;
    while (from >= 0 && !(isText(pieces[from]) || ends(pieces[from]) || pieces[from].kind === 'L')) from--;
    let to = at;
    while (to < pieces.length && !(isText(pieces[to]) || ends(pieces[to]) || pieces[to].kind === 'L')) to++;
    return pieces[from]?.kind === 'L' && !!pieces[to] && ends(pieces[to]);
  }

  // ---- formulas

  /** What is said of a formula's list. `cells`: where to keep its tree, for what only the whole paper tells (readPaper). */
  sayList(list, cells) {
    const { display, typed } = this.math;
    // SPI above a letter in a drawing is the name it is in the text, and no power
    Object.assign(this.math, { display: false, typed: this.source.wordsInDiagrams() });
    const tree = row(this.math.list(list));
    Object.assign(this.math, { display, typed });
    this.keepWhole(tree);
    clarify(interpret(tree));
    // once the paper has been read (readPaper), by its reasons as in the text
    this.weighs?.(tree);
    const words = speech(tree);
    cells?.set(words, tree);
    return words;
  }

  /** Whether the numbers are typed as in English; [french,english]{babel} and a text in French: as in French. */
  isInEnglish() { return (this.inEnglish ??= /^en/.test(tagOf(this.language) || 'en') && !this.source.isSurelyAbroad()); }

  /** Puts together what TeX has in pieces: numbers, names and the marks of letters. */
  keepWhole(tree) {
    this.hasDecimalComma ??= !this.isInEnglish() && this.source.hasDecimalComma();
    this.decimals ??= this.isInEnglish() ? new Set() : this.source.decimals();
    joinCedillas(tree);
    joinAccentedWords(tree, !this.isInEnglish());
    joinTyped(tree, this.hasDecimalComma, this.decimals, this.source.measured());
    joinThousands(tree, this.hasDecimalComma);
    joinIid(tree);
    this.hasChemistry ??= ['mhchem', 'chemformula', 'chemmacros'].some((name) => this.source.uses(name));
    joinNumbered(tree, this.source.namesEndingInDigits());
    keepNamesWhole(tree, this.hasChemistry, this.math.hasUnits);
    tellTypedPrimes(tree);
    if (this.source.namesInBold().size) tellBoldNames(tree, this.source.namesInBold());
    readScripts(tree, this.math.letters);
    readRootUnits(tree);
    if (tree) markFractions(tree);
    if (tree) partTables(tree);
  }

  /** The same for what stands at an arrow of a diagram. */
  sayLabel(list) {
    Object.assign(this.math, { display: false, typed: this.source.wordsInDiagrams() });
    return this.sayMark(row(this.math.list(list)), this.inDiagrams);
  }

  /** `cells`: where the tree of these words is kept, to be said anew once the paper has been read. */
  sayMark(tree, cells) {
    clarify(interpret(tree));
    const mark = tree.type === 'mrow' && tree.kids.length === 1 ? asMark(tree.kids[0]) : asMark(tree);
    const words = speech(mark);
    cells?.set(words, mark);
    return words;
  }

  /** The words for a label the record does not tell, as it is typed. */
  sayTyped(tex, cells) {
    // \scalebox{0.5}{$S$} says no more than S, and a command of the author's own is no word
    const written = this.source.writeOut(tex, this.source.definitions()).replace(/\\(?:scalebox|raisebox|resizebox\s*\{[^{}]*\})\s*\{[^{}]*\}\s*(?:\[[^\]]*\]\s*)*\{\s*\$([^$]*)\$\s*\}/g, '{$1}').replace(/\\(?:text|mbox)\s*\{\s*\\texttildelow\s*\}/g, '\\sim ');
    const tree = typedFormula(written);
    return tree ? this.sayMark(tree, cells) : plain(utf8(tex).replace(/\\(?:math|text|oper)[a-z]*(?![A-Za-z])/g, '').replace(/\^/g, ' to the ').replace(/_/g, ' sub ').replace(/\\([A-Za-z]+)/g, ' $1 '));
  }

  /**
   * A list of nodes with what Xy-pic makes of an \xymatrix as one of the kind
   * XY: { pieces, rest, measured, cells }. It sets its cells twice to measure
   * them, showing nothing, then each cell and arrow, all of it from the place
   * where the argument ends. A cell with a shape of its own, *+<8pt>{A}, is
   * empty the second time. `rest`: what came after it at the same moment.
   */
  withXy(nodes) {
    const seq = this.withXyByHand(nodes.flatMap((x) => (this.isMatrixInXy(x) ? x.seq : [x])));
    if (!seq.some((x) => x.kind === 'A' && !x.isPlain)) return seq;
    const out = [];
    for (let i = 0; i < seq.length; i++) {
      const x = seq[i];
      const end = x.kind === 'A' && !x.isPlain ? this.endOfXy(seq, i) : null;
      if (!end) { if (x.kind === 'A') x.isPlain = true; out.push(x); continue; }
      out.push(end.node);
      i = end.last;
    }
    return out;
  }

  /** Whether a node is \\begin{xy} … \\end{xy} around an \\xymatrix and nothing else. */
  isMatrixInXy(node) {
    if (node.kind !== 'V' || node.text !== 'xy' || !node.seq.some((x) => x.kind === 'A')) return false;
    const typed = this.source.inEnvironment(node.event, this.event(node.to) || node.event, 'xy').split('\n').map(withoutComment).join('\n').replace(/^\s*\\begin\s*\{xy\}|\\end\s*\{xy\}?\s*$/g, '').replace(/^\s*\}?/, '').trim();
    const [head] = /^\\xymatrix(?![A-Za-z])[^{\\]*(?=\{)/.exec(typed) || [];
    return !!head && argumentsFrom(typed, head.length, 1).braces[0]?.length === typed.length - head.length - 2;
  }

  /** Whether a piece is one of what Xy-pic draws its lines and tips of. */
  isOfXy(p) { return p.kind === 'G' && XY_FONT.test(this.record.fonts[p.font]); }

  /** The same for the lines its PDF driver draws, which only their place in the source gives away. */
  isDrawnByXy(p) {
    if (p.kind !== 'W' || !p.box || !this.drawsXy) return this.isOfXy(p);
    const at = this.event(p.moment);
    return !!at?.file && !!this.source.xyAround(at.file, at.place);
  }

  /**
   * A list of nodes with each \\xy … \\endxy and \\xygraph in a line of text
   * as one of the kind XY, without `cells`. TeX tells nothing of where one
   * begins: it is what is typed from there to its end, or what stands at the
   * place of its lines where a command of the author holds it all.
   */
  withXyByHand(seq) {
    this.drawsXy ??= Object.values(this.record.fonts).some((f) => XY_FONT.test(f || ''));
    if (!this.drawsXy || seq.some((x) => x.kind === 'A')) return seq;
    const out = [];
    let taken = -1;
    seq.forEach((x, i) => {
      if (i <= taken) return;
      const drawn = typeof x === 'number' && this.made(x).find((p) => this.isDrawnByXy(p));
      if (!drawn) { out.push(x); return; }
      const tip = drawn.file ? drawn : this.event(x);
      const [from, to] = this.source.xyAround(tip.file, tip.place) || [tip.place, tip.place];
      // LuaTeX tells the line alone
      if (tip.place === placeOf(Math.floor(tip.place / placeOf(1, 0)), 0)) {
        out.push(this.xyInItsLine(x));
        return;
      }
      const isIn = (y) => { const at = typeof y === 'number' ? this.event(y) : y.event; return at?.file === tip.file && at.place >= from && at.place <= to; };
      const node = { kind: 'XY', event: this.event(x), from: x, up: null, seq: [], pieces: [], rest: [], measured: null, cells: null };
      while (out.length && out.at(-1).kind !== 'P' && isIn(out.at(-1)) && !(typeof out.at(-1) === 'number' && this.made(out.at(-1)).some((p) => isText(p) && !(p.place >= from && p.place <= to)))) node.seq.unshift(out.pop());
      for (let k = i; k < seq.length && !node.rest.length && (k === i || isIn(seq[k])); k++) {
        const made = typeof seq[k] === 'number' ? this.made(seq[k]) : [];
        const isOther = (p) => isText(p) && !this.isOfXy(p) && (p.file !== tip.file || p.place < from || p.place > to);
        const first = k === i ? made.slice(0, made.indexOf(drawn)).findLastIndex(isOther) + 1 : 0;
        const after = made.findIndex((p, n) => n >= first && isOther(p));
        if (first) node.before = made.slice(0, first);
        node.seq.push(seq[k]);
        if (after >= 0) append(node.rest, made.slice(after));
        taken = k;
      }
      const rest = new Set([...(node.before || []), ...node.rest]);
      node.pieces = node.seq.flatMap((y) => (typeof y === 'number' ? this.made(y) : y.kind === 'X' ? [] : this.under(y))).filter((p) => !rest.has(p));
      const first = node.seq[0];
      node.from = typeof first === 'number' ? first : first.from;
      out.push(node);
    });
    return out;
  }

  /** The same where no more than the line is known: from the first of its lines to the last, so that no word of the sentence is taken for a label. */
  xyInItsLine(x) {
    const made = this.made(x);
    const [first, last] = [made.findIndex((p) => this.isOfXy(p)), made.findLastIndex((p) => this.isOfXy(p))];
    return first < 0 ? x : { kind: 'XY', event: this.event(x), from: x, up: null, seq: [x], pieces: made.slice(first, last + 1), before: made.slice(0, first), rest: made.slice(last + 1), measured: null, cells: null };
  }

  endOfXy(seq, i) {
    // LuaTeX tells of an alignment when its first cell is done: that the cells have the place of its end
    const lastIn = (n) => { const inner = n.seq.findLast((x) => typeof x === 'object' && x.event?.file); return inner ? (inner.seq && lastIn(inner)) || inner.event : null; };
    const event = lastIn(seq[i]) || seq[i].event;
    const { file, place } = event;
    const node = { kind: 'XY', event, from: seq[i].from, up: seq[i].up, seq: [], pieces: [], rest: [], measured: null, cells: null };
    let last = i;
    for (let k = i; k < seq.length && !node.rest.length; k++) {
      const x = seq[k];
      const own = typeof x === 'number' ? this.event(x) : x.kind === 'A' ? lastIn(x) : x.event;
      if (own && (own.file !== file || own.place !== place)) break;
      const made = typeof x === 'number' ? this.made(x) : x.kind === 'X' ? [] : this.under(x);
      if (x.kind === 'A') {
        // the next one's; what is measured may leave lines without a letter
        if (node.pieces.some((p) => p.kind === 'G') || made.some(isText)) break;
        node.measured ??= x;
        node.cells = x;
      }
      const after = typeof x === 'number' ? made.findIndex((p) => isText(p) && (p.file !== file || p.place !== place)) : -1;
      append(node.pieces, after < 0 ? made : made.slice(0, after));
      if (after >= 0) append(node.rest, made.slice(after));
      node.seq.push(x);
      last = k;
    }
    const isDrawn = node.pieces.some((p) => p.kind === 'G' && XY_FONT.test(this.record.fonts[p.font]));
    // ∼ above = is \cong, which stands at the same place when an argument, as of \footnote, holds it and a diagram
    const isSign = !isDrawn && !!node.cells && this.isPiledSign(node.cells);
    if (!node.cells || isSign || !node.pieces.length || !(isDrawn || this.sourceOfDrawn(node))) return null;
    return { node, last };
  }

  /** Whether an alignment is one sign made of two, ∼ above =. */
  isPiledSign(node) {
    const formulasIn = (n) => n.seq.flatMap((x) => (typeof x !== 'object' || x.kind === 'X' ? [] : x.kind === 'M' && x.list ? [x] : formulasIn(x)));
    const rows = node.seq.filter((x) => x.kind === 'R').map(formulasIn);
    const isSign = (x) => { const tree = row(this.math.list(x.list)); return /^[∼≃=−]$/.test(tree?.text ?? (tree?.kids?.length === 1 ? tree.kids[0].text : '')); };
    return rows.length === 2 && rows.every((r) => r.length === 1 && isSign(r[0]));
  }

  /**
   * The source of a diagram of tikz-cd or Xy-pic, its body alone. Several
   * stand at one place when an argument holds them; they are counted.
   */
  sourceOfDrawn(node) {
    const isXy = node.kind === 'XY';
    const end = isXy ? node.event : this.event(node.to) || node.event;
    if (!isXy) {
      const typed = this.source.inEnvironment(node.event, end, node.text) || this.source.between(node.event, end);
      if (/\\end\s*\{tikzcd\*?\}?$/.test(typed)) return typed;
      // begun and ended by the author's own commands or environment
      const isCut = !end.column && /\\ar(row)?(?![A-Za-z])/.test(this.source.lines(end.file)[end.line] || '');
      if (/\\ar(row)?(?![A-Za-z])/.test(typed) && !isCut) return typed;
    }
    const what = isXy ? /\\xymatrix(?![A-Za-z])/ : /\\begin\s*\{tikzcd\*?\}/;
    const at = `${isXy} ${node.event.file} ${node.event.place}`;
    this.drawnAt ??= new Map();
    if (!this.drawnAt.has(at)) {
      // begun and ended on one line, of which LuaTeX tells no more, by the author's own commands perhaps: R \into X
      const line = end.line === node.event.line && !end.column && (this.source.lines(node.event.file)[end.line] || '');
      const text = [line, line && this.source.writeOut(line, this.source.drawingCommands())].find((x) => x && what.test(x)) || this.source.readAsOne(node.event, what);
      const bodies = isXy ? [...text.matchAll(/\\xymatrix(?![A-Za-z])[^{\\]*(?=\{)/g)].map((m) => argumentsFrom(text, m.index + m[0].length, 1).braces[0])
        : [...text.matchAll(/\\begin\s*\{(tikzcd\*?)\}([\s\S]*?)\\end\s*\{\1\}/g)].map((m) => m[2]);
      this.drawnAt.set(at, { bodies, nth: new Map() });
    }
    const { bodies, nth } = this.drawnAt.get(at);
    if (!nth.has(node.from)) nth.set(node.from, nth.size);
    return bodies[nth.get(node.from)] || '';
  }

  /** A diagram of Xy-pic: a formula in words, or a drawing only the author can describe. */
  xyDiagram(node, display = false) {
    const said = this.diagram(node);
    return said ? [element('Formula', [leaf(node.pieces)], { alt: said, display })] : this.picture(node.pieces, null, 'drawing', node.event);
  }

  /** A paragraph of nothing but diagrams of Xy-pic; null for others. */
  diagramAlone(node) {
    const parts = this.withXy(node.seq);
    const drawn = parts.filter((x) => x.kind === 'XY');
    if (!drawn.length || parts.some((x) => (x.kind === 'XY' ? [...(x.before || []), ...x.rest] : typeof x === 'number' ? this.made(x) : x.kind === 'X' ? [] : this.under(x)).some((p) => isText(p) || isImage(p)) && (x.kind !== 'XY' || x.before?.length || x.rest.length))) return null;
    return drawn.flatMap((x) => this.xyDiagram(x, true));
  }

  /** The words for a diagram of amscd, which is an alignment of cells and arrows; null when a command stands for a row of it. */
  diagramOfCd(node) {
    if (node.said !== undefined) return node.said;
    const end = this.event(node.to) || node.event;
    const typed = this.source.writeOut(this.source.inEnvironment(node.event, end, 'CD') || this.source.between(node.event, end), this.source.drawingCommands()).replace(/\\begin\s*\{CD\}|\\end\s*\{CD\}?/g, '');
    const read = arrowsOfCd(/@/.test(typed) ? typed : /\\begin\s*\{CD\}[^]*?\\end\s*\{CD\}/.exec(this.source.readAsOne(node.event, /\\begin\s*\{CD\}/))?.[0] || '');
    const inside = [];
    const visit = (n) => { for (const x of n.seq) if (typeof x === 'object' && x.kind !== 'X') { inside.push(x); if (x.kind !== 'A') visit(x); } };
    visit(node);
    const rows = inside.findLast((x) => x.kind === 'A' && this.under(x).some(isText))?.seq.filter((x) => x.kind === 'R' && x.seq.some((c) => c.kind === 'C')) || [];
    const say = (kids) => { if (!kids.length) return ''; const tree = row(kids); clarify(interpret(tree)); const words = speech(tree); this.inDiagrams.set(words, tree); return words; };
    const cells = rows.filter((_, i) => !read?.isBetween[i]).map((r) => r.seq.filter((x) => x.kind === 'C').filter((_, i) => i % 2 === 0).map((c) => say(this.partsOfFormula(c))));
    node.said = read && rows.length === read.isBetween.length ? describeDiagram({ cells, arrows: read.arrows, labels: [], words: (tex) => this.sayTyped(tex, this.inDiagrams) }) : null;
    return node.said;
  }

  isReadableCd(node) { return !!this.diagramOfCd(node); }

  /** diagram() with the words for an arrow alone. */
  diagramInWords(node) { const said = this.diagram(node); return said?.type ? speech(said) : ARROW.test(said) ? wordOf(said) : said; }

  /** The words for a diagram of tikz-cd (`node`: its environment) or Xy-pic (withXy()); null when they cannot be told; for an arrow between empty cells its sign alone, or its tree if it has labels. */
  diagram(node) {
    const isXy = node.kind === 'XY';
    const text = this.source.withArrows(this.sourceOfDrawn(node));
    const inside = [];
    // LuaTeX tells of a matrix in a label before the label
    const isPart = (x) => x.kind === 'V' && /matrix\*?$|^(array|subarray|cases|aligned|gathered|split)\*?$/.test(x.text);
    const visit = (n) => { for (const x of n.seq) if (typeof x === 'object' && x.kind !== 'X' && !isPart(x)) { inside.push(x); if (!'AM'.includes(x.kind)) visit(x); } };
    visit(node);
    const alignment = isXy ? node.cells : inside.findLast((x) => x.kind === 'A');
    if (!text || !alignment) return null;
    const formulasIn = (n) => n.seq.flatMap((x) => (typeof x !== 'object' || x.kind === 'X' ? [] : x.kind === 'M' && x.list ? [x] : formulasIn(x)));
    // tikz-cd's cells have an empty one between
    const cellsOf = (node) => node.seq.filter((x) => x.kind === 'R').map((r) => r.seq.filter((x) => x.kind === 'C').filter((_, i) => isXy || i % 2 === 0)
      .map((c) => formulasIn(c).map((m) => this.sayList(m.list, this.inDiagrams)).filter(Boolean).join(' ') || wordsOf(this.under(c))));
    const measured = isXy ? cellsOf(node.measured) : [];
    // a small picture in a place has no words, and is there all the same
    const typed = /\\(includegraphics|tikz|begin\s*\{(tikz)?picture\})/.test(text) ? tables.typedCells(text.replace(/^\s*(\\begin\s*\{tikzcd\*?)?\}?\s*(\[[^\]]*\])?/, '').replace(/\\end\s*\{tikzcd\*?\}?\s*$/, '')) : [];
    const isPicture = (i, k) => /\\(includegraphics|tikz|begin\s*\{(tikz)?picture\})/.test(typed[i]?.[k]?.words || '');
    const cells = cellsOf(alignment).map((r, i) => r.map((c, k) => c || measured[i]?.[k] || (isPicture(i, k) ? 'a picture' : '')));
    // between them stand the cells once more, and the tips of arrows, larger than these
    const alone = !isXy && loneArrow(cells, text);
    if (alone && !(alone.above.length && this.under(node).some((p) => isText(p) && p.text))) return alone.sign;
    const said = inside.filter((x) => x.kind === 'M' && x.list).map((x) => ({ list: x.list, isScript: x.list[0]?.t === 'style' && x.list[0].s >= 2, isInner: isXy && x.list.length === 2 && x.list[1].n?.m?.[0]?.t === 'style' && x.list[1].n.m[0].s >= 2, words: this.sayLabel(x.list) })).filter((x) => x.words);
    // all that tikz-cd sets behind its cells are labels, in whatever size; Xy-pic's 2cell sets its own as small groups
    const labels = [said.filter((x) => x.isScript), isXy ? said.filter((x) => x.isScript || x.isInner) : said].map((l) => l.map((x) => x.words));
    const set = alone && [said.filter((x) => x.isScript), said].find((l) => l.length === alone.above.length);
    if (set) {
      const at = (isAbove) => { const label = set[alone.above.indexOf(isAbove)]; this.math.display = false; return label && row(this.math.list(label.list)); };
      const [high, low, base] = [at(true), at(false), { type: 'mo', text: alone.sign, role: 'rel' }];
      return high && low ? { type: 'munderover', base, low, high } : { type: high ? 'mover' : 'munder', base, script: high || low };
    }
    return describeDiagram({ cells, text, isXy, labels, words: (tex) => this.sayTyped(tex, this.inDiagrams) });
  }

  /** A formula that is a diagram, in words, or one with another drawing in it, which only the author can describe; null for others. */
  drawnFormula(node, pieces) {
    const drawings = [];
    // several diagrams beside each other stand in the cells of a matrix, each in a formula there
    const visit = (n, inCell = false) => {
      for (const x of this.withXy(n.seq)) {
        if (x.kind === 'XY' || (x.kind === 'V' && (x.text === 'CD' ? this.isReadableCd(x) : DRAWING.test(x.text) && !this.isFramedWord(x)))) drawings.push(x);
        else if (typeof x === 'object' && x.kind !== 'X' && (x.kind !== 'M' || inCell)) visit(x, inCell || x.kind === 'C');
      }
    };
    visit(node);
    const piecesIn = (x) => (x.kind === 'XY' ? x.pieces : this.under(x));
    const withWords = drawings.filter((x) => piecesIn(x).some(isText));
    const own = new Map(withWords.flatMap((x, i) => piecesIn(x).map((p) => [p, i])));
    const lost = pieces.some((p) => !own.has(p) && this.isOfXy(p)) || drawings.some((x) => x.kind === 'XY' && !x.cells);
    if (!lost && !withWords.length) return null;
    if (lost && this.sayXyInside(node, drawings, pieces)) return null;
    // the letters of a sign are read, and the sentence goes on
    if (!lost && node.kind !== 'D' && withWords.every((x) => x.kind === 'V' && this.isSign(x))) return null;
    const said = lost ? [null] : withWords.map((x) => (x.text === 'CD' ? this.diagramOfCd(x) : x.kind === 'XY' || x.text.startsWith('tikzcd') ? this.diagramInWords(x) : null));
    // what stands beside a drawing is no part of it (sayDrawings)
    if ((!said.every(Boolean) || withWords.every((x) => x.kind === 'V' && x.text.startsWith('tikzcd'))) && !lost && pieces.some((p) => p.kind === 'G' && !own.has(p))) return null;
    if (!said.every(Boolean)) return this.picture(pieces, null, 'drawing', (withWords[0] || node).event);
    const isBeside = pieces.some((p) => p.kind === 'G' && isText(p) && !own.has(p));
    const parts = isBeside && node.list && partedAtBoxes(node.list, said.length);
    const number = node.kind === 'D' && numberIn(node);
    const numbered = (told) => { const words = told.replace(/end diagram (?=a diagram)/g, 'end diagram; '); const text = number ? wordsOf(this.under(number)).trim() : /(?<=end diagram )\([^()]+\)$/.exec(words)?.[0]; return text ? `${words.replace(` ${text}`, '')}, equation ${text}` : words; };
    if (parts && parts.some((x) => charsIn(x))) return [element('Formula', [leaf(pieces)], { alt: numbered(parts.map((x) => (typeof x === 'number' ? said[x] : this.sayList(x).replace(/(?:[.,;:]|^(?:comma|semicolon|colon|period))$/, ''))).filter(Boolean).join(' ')), display: node.kind === 'D' })];
    // what stands between the diagrams is said there
    const words = [];
    let last = null;
    for (const p of pieces) {
      const drawing = own.get(p);
      if (!words.length || drawing !== last) words.push(said[drawing] || []);
      if (drawing === undefined) words.at(-1).push(p);
      last = drawing;
    }
    return [element('Formula', [leaf(pieces)], { alt: numbered(words.map((x) => (typeof x === 'string' ? x : wordsOf(x))).filter(Boolean).join(' ')), display: node.kind === 'D' })];
  }

  /**
   * Puts the words of what Xy-pic draws between the signs of a formula where
   * its boxes stand in the formula's lists; whether it did. Which pieces are of
   * a box is known by its characters, one after the other: the lines of align
   * have one place in the source.
   */
  sayXyInside(node, drawings, pieces) {
    if (drawings.some((x) => x.kind !== 'XY')) return false;
    const whole = (!node.list && this.alignmentOf(node)) || node;
    const shown = new Set(pieces);
    const all = this.under(whole).filter((p) => shown.has(p)).sort((a, b) => a.order - b.order);
    const text = all.filter(isText);
    const holdsXy = (x) => !!x && typeof x === 'object' && (x.c !== undefined ? XY_FONT.test(this.record.fonts[x.f] || '') : Object.values(x).some(holdsXy));
    const charsOf = (x) => (!x || typeof x !== 'object' ? [] : x.c !== undefined ? [x] : Object.values(x).flatMap(charsOf));
    const boxes = [];
    const visited = new Set();
    const visit = (list) => {
      if (visited.has(list)) return;
      visited.add(list);
      for (const x of list) {
        if (x.l && holdsXy(x.l)) take(x, 'l');
        for (const f of [x.n, x.u, x.b, x.d, x.g]) {
          if (f?.m) visit(f.m);
          if (f?.x && holdsXy(f.x)) take(f, 'x');
        }
      }
    };
    /** A box, or the formulas in it that hold drawings: the cells of an array. */
    const take = (box, key) => {
      const formulas = (list) => list.flatMap((x) => (x.t === '$' && x.s % 2 === 0 && holdsXy(this.listAt(x.n)) ? [this.listAt(x.n)] : x.l ? formulas(x.l) : []));
      const inner = formulas(box[key]);
      if (inner.length) inner.forEach(visit); else boxes.push([box, key]);
    };
    const lists = (n) => { if (n.list) visit(n.list); for (const x of n.seq) if (typeof x === 'object' && x.kind !== 'X') lists(x); };
    lists(whole);
    if (!boxes.length || boxes.length > MOST_XY) return false;
    const own = new Set();
    const told = [];
    for (const [box, key] of boxes) {
      const chars = charsOf(box[key]);
      const at = text.findIndex((p, i) => i + chars.length <= text.length && chars.every((c, k) => text[i + k].code === c.c && text[i + k].font === c.f && !own.has(text[i + k])));
      if (at < 0) return false;
      // its first and its last line come before and behind its letters
      let [first, last] = [all.indexOf(text[at]), all.indexOf(text[at + chars.length - 1])];
      while (all[first - 1]?.kind === 'W' && !own.has(all[first - 1])) first--;
      while (all[last + 1]?.kind === 'W') last++;
      const mine = all.slice(first, last + 1);
      told.push(mine);
      for (const p of mine) own.add(p);
    }
    if (all.some((p) => !own.has(p) && this.isDrawnByXy(p)) || !text.some((p) => !own.has(p) && /[^\s\p{P}]/u.test(p.text || ''))) return false;
    const diagrams = told.map((mine) => { const d = drawings.find((x) => x.cells && mine.some((p) => x.pieces.includes(p))); return d && this.diagramInWords(d); });
    boxes.forEach(([box, key], i) => {
      const words = diagrams[i];
      box[key] = [words?.type ? { t: 'said', tree: words } : { t: 'said', text: ` ${words || this.tellDrawing(told[i], this.event(told[i][0].moment) || node.event, null, true)} ` }];
    });
    this.xySaid = own;
    return true;
  }

  /** The call right before a formula. Between them may come the paragraph it begins, and the ( that amsmath measures at the first formula of a size. */
  callBefore(node) {
    let t = node.from - 1;
    while (/^[PpMm]$/.test(this.event(t)?.code) && !this.made(t).some(isText)) t--;
    return this.event(t)?.code === 'X' ? this.event(t).text : '';
  }

  /** Whether dollars hold no formula: a box of text, a table, a mark raised for a note. */
  /** Whether the array a formula is made of holds the lines of a calculation: = and its like fill a column between two others. */
  isCalculation(node) {
    const rows = find(node, 'A')?.seq.filter((r) => r.kind === 'R').map((r) => r.seq.filter((c) => c.kind === 'C').map((c) => wordsOf(this.under(c)).trim())).filter((r) => r.some(Boolean)) || [];
    const signs = (j) => rows.map((r) => r[j] || '').filter(Boolean);
    // A ⇒ B over ⇓ and ⇓ is a square of arrows, whose lines go on downwards
    if (rows.some((r) => { const own = r.filter(Boolean); return own.length > 1 && own.every((s) => /^[↓↑⇓⇑↕⇕]$/.test(s)); })) return false;
    return rows.length > 1 && rows[0].some((_, j) => j > 0 && signs(j).length > 1 && signs(j).length > 0.6 * rows.length && signs(j).every((s) => RELATION_ALONE.test(s)) && signs(j + 1).length > 1);

    function find(n, kind) { for (const x of n.seq) if (x.seq) { if (x.kind === kind) return x; const y = find(x, kind); if (y) return y; } return null; }
  }

  /** The parts of a paragraph or a cell in which bussproofs or semantic have drawn derivations: these as formulas, and what stands beside them; null for others. */
  derivations(node) {
    // the first of a line is made before the paragraph begins
    const isAround = node.kind === 'V' && /^(?:center|prooftree|flushleft|flushright|quote|minipage)$/.test(node.text);
    if (!(isAround || 'PC'.includes(node.kind)) || !(this.source.uses('bussproofs') || this.source.uses('semantic')) || !node.event) return null;
    const isLine = (p) => p.kind === 'R' && !!p.box && p.box[3] - p.box[1] < 1.5 && p.box[2] - p.box[0] > 3;
    const holdsTable = (n) => n.seq.some((x) => x.seq && ((x.kind === 'A' && x.seq.flatMap((r) => (r.seq || []).filter((c) => c.kind === 'C' && this.under(c).some(isText))).length > 1) || holdsTable(x)));
    if (!(isAround ? node.seq.flatMap((x) => (typeof x === 'number' ? this.made(x) : [])) : this.under(node)).some(isLine) || holdsTable(node)) return null;
    const first = (node.up?.kind === 'V' && this.event(node.up.from)) || node.event;
    const typed = this.source.lines(first.file).slice(first.line, (this.event(node.to)?.line ?? first.line) + 1).join('\n');
    if (!/\\(?:DisplayProof|(?:Unary|Binary|Trinary|Quaternary|Quinary)Inf|[UBT]IC|inference)(?![a-z])|\{prooftree\}/.test(typed)) return null;
    // the formulas, and the words between them
    const units = [];
    const lines = [];
    const isShown = (p) => isText(p) && !!p.text;
    const holdsFormula = (y) => y.seq.some((z) => z.seq && ((z.kind === 'M' && this.under(z).some(isShown)) || holdsFormula(z)));
    const visit = (n) => {
      let words = [];
      const end = () => { const box = boxOf(words); if (box) units.push({ ...box, pieces: words, tree: { type: 'mtext', text: wordsOf(words).trim() } }); words = []; };
      for (const x of n.seq) {
        if (typeof x === 'number') {
          append(lines, this.made(x).filter(isLine));
          for (const p of this.made(x).filter(isShown)) {
            const last = words.at(-1);
            if (last && (Math.abs(last.py - p.py) > 2 || p.px - last.px2 > 0.8 * p.size)) end();
            words.push(p);
          }
        } else if (x.seq) {
          end();
          const own = this.under(x).filter(isShown);
          if (x.kind !== 'M' || !own.length || holdsFormula(x)) { visit(x); continue; }
          const [formula] = this.formula(x);
          units.push({ ...boxOf(own), pieces: own, tree: formula?.tree || { type: 'mtext', text: wordsOf(own).trim() }, element: formula });
        }
      }
      end();
    };
    visit(node);
    if (!lines.length) return null;
    const [{ stream }] = lines;
    const found = derivationsOf(units.filter((u) => u.stream === stream), lines.filter((p) => p.stream === stream).map((p) => ({ x0: p.box[0], x1: p.box[2], y: p.box[1], piece: p })));
    if (!found.length) return null;
    const inside = new Map(found.flatMap((d) => d.units.map((u) => [u, d])));
    const told = new Set();
    const out = [];
    for (const u of units) {
      const d = inside.get(u);
      if (!d) { out.push(u.element?.tree ? u.element : leaf(u.pieces)); continue; }
      if (told.has(d)) continue;
      told.add(d);
      const own = [...d.units.flatMap((y) => y.pieces), ...d.lines.map((y) => y.piece)].sort((a, b) => a.order - b.order);
      out.push(element('Formula', [leaf(own)], { alt: speech(d.tree), mathml: mathml(d.tree, false), tree: d.tree, tex: '', figure: node }));
    }
    return out;
  }

  /** Whether a formula is a rule of inference that \infer or \inference draws. */
  drawsRule(node) {
    if (!/"t":"rule"/.test(JSON.stringify(node.list)) || !/\\(?:infer|deduce|inference|prftree|prfsummary)(?![A-Za-z])/.test(this.source.lines(node.event.file).slice(node.event.line, (this.event(node.to)?.line ?? node.event.line) + 1).join('\n'))) return false;
    const rules = (x) => !!x && typeof x === 'object' && ((x.type === 'mfrac' && !!x.isInference) || Object.values(x).some((y) => (Array.isArray(y) ? y.flat().some(rules) : rules(y))));
    return rules(row(this.math.list(node.list)));
  }

  /** Whether a formula is one thing with an arrow over or under it, drawn as two lines of a box, or plain TeX's \angle, drawn so too. */
  isUnderArrow(node) {
    this.math.display = false;
    const tree = row(this.math.list(node.list));
    const one = tree?.kids?.length === 1 ? tree.kids[0] : tree;
    return one?.text === '∠' || (/^m(over|under)$/.test(one?.type) && one.script?.type === 'mo' && /^[→←↔⟶⟵⟷]$/.test(one.script.text));
  }

  /** Whether a raised digit stands within a name of letters and digits that the paper types so: B6$^2$-Y. */
  isRaisedInWord(pieces) {
    const signs = pieces.filter(isText);
    if (signs.length !== 1 || !/^\d$/.test(signs[0].text)) return false;
    const [last, next] = [this.placed.pieces[signs[0].order - 1], this.placed.pieces[signs[0].order + 1]];
    if (![last, next].every((p) => p && isText(p) && p.stream === signs[0].stream) || signs[0].space || next.space || next.newline || !/[\p{L}\d]$/u.test(last.text) || !/^[-‐\p{L}]/u.test(next.text)) return false;
    this.raisedInWords ??= new Set(this.source.own().flatMap((file) => [...this.source.bare(file).matchAll(/([A-Za-z\d])\$\s*\^\s*(?:\{\s*)?(\d)\s*(?:\}\s*)?\$(?=-?[A-Za-z])/g)].map((m) => `${m[1]}^${m[2]}`)));
    return this.raisedInWords.has(`${last.text.at(-1)}^${signs[0].text}`);
  }

  isTransparent(node) {
    if (!node.list) return node.kind === 'M';
    const atoms = node.list.filter((x) => !SPACING.has(x.t));
    if (!atoms.length) return true;
    const [one] = atoms;
    if (this.isBoxes(node) || holdsSquares(node.list)) return false;
    // \mbox{1\hskip-7pt1}, the sign of the identity by hand
    if (atoms.length === 1 && one.n?.x?.length === 1 && this.math.isDoubledOne(one.n.x[0].t === 'hb' ? one.n.x[0].l : one.n.x)) return false;
    // $\xy … \endxy$
    if (this.under(node).some((p) => this.isDrawnByXy(p)) && !node.seq.some((x) => x.kind === 'A')) return false;
    // \boxed
    if (atoms.length === 1 && one.n?.x && inFrame(one.n.x) && JSON.stringify(one).includes('"$"')) return false;
    // $\infer{A}{B}$: the line parts what is given from what follows
    if (atoms.length === 1 && this.drawsRule(node)) return false;
    // LaTeX's own $\overrightarrow{AB}$, a box with two lines
    if (atoms.length === 1 && one.n?.x && this.isUnderArrow(node)) return false;
    // $\begin{matrix} … \end{matrix}$
    if (atoms.length === 1 && (one.t === 'vc' || one.n?.x) && this.isCalculation(node)) return false;
    // a matrix of letters in a line of words is no table with a head
    if (atoms.length === 1 && node.seq.some((x) => x.kind === 'V' && /^matrix\*?$/.test(x.text)) && !/\p{L}{3}/u.test(wordsOf(this.under(node)))) return false;
    if (one.t === 'vc' && node.seq.some((x) => x.kind === 'V' && /matrix\*?$|^(aligned|gathered|alignedat|split)$/.test(x.text))) return false;
    // \underline outside a formula sets its words in a formula
    // the words may have formulas between them: \underline{Game $G$}
    // LuaTeX tells only the line; what is raised as a sign and not as a box is then typed when the line has such a formula
    const typed = node.event.column ? /[$({]$/.test(this.source.before(node.event, 1)) || /\$/.test(this.source.before(node.event, 2))
      : atoms.some((x) => x.u && !x.u.x) && /(\$|\\\()\s*(\{\s*\})?\^/.test(outsideArguments(this.source.lines(node.event.file)[node.event.line] || ''));
    if (atoms.length === 1 && one.t === 'under' && !one.u && !one.b && one.n?.x && node.kind !== 'D' && (this.callBefore(node) === 'UL' || !JSON.stringify(one).includes('"$"'))) return true;
    if (atoms.length === 1 && !one.u && !one.b && (one.t === 'vc' || (one.n?.x && !['acc', 'rad', 'over', 'under', 'op'].includes(one.t)))) {
      return node.kind !== 'D' || (one.n?.x && !JSON.stringify(one).includes('"$"'));
    }
    const onlyScripts = atoms.every((x) => (!x.n && (x.u || x.b)) || (x.n?.m && !x.n.m.length));
    // \textsuperscript raises a box of text; a note's mark may be math
    // but not the 2 of a name, the B6$^2$-Y of a caption
    if (atoms.length === 1 && onlyScripts && !one.b && !one.u?.x && this.isRaisedInWord(this.under(node))) return false;
    const raised = (f) => !f || f.x || (atoms.length === 1 && NOTE_MARK.test(textOf(leaf(this.under(node)))) && !this.isMassNumber(node, atoms));
    // 1$^{\mathrm{st}}$
    if (atoms.length === 1 && onlyScripts && !one.b && /^(st|nd|rd|th)$/.test(wordsOf(this.under(node))) && /\d\s*$/.test(this.source.before(node.event, 1 + node.event.column).replace(/\$[^$]*$/, ''))) return true;
    const isText = atoms.every((x) => (x.b ? !!x.b.x : true) && raised(x.u));
    // \emph{n\({}_{\mbox{s}}\)-fold}: of a formula in an argument TeX tells where the argument ends
    const isIndex = () => atoms.length === 1 && !!one.b && !one.u && ((line) => /(\$|\\\()\s*(?:(\{\s*\})\s*)?_/.test(line) && !/\\textsubscript/.test(line))(this.source.lines(node.event.file)[node.event.line] || '');
    if (onlyScripts && isText && !typed && isIndex()) return false;
    return onlyScripts && !(atoms.length === 1 && (this.isPower(node) || this.isTypedBehindWord(node))) && ((isText && !typed) || this.isAuthorMark(node, atoms));
  }

  /** Whether a raised digit is that of a nucleus, ³He, where no names of authors stand. */
  isMassNumber(node, atoms) {
    const [digit] = this.under(node).filter(isText);
    if (!/^[2-9]$/.test(digit?.text || '') || (!this.float && node.from < this.firstHeading && this.isAuthorMark(node, atoms))) return false;
    const next = this.placed.pieces.slice(digit.order + 1, digit.order + 4).filter(isText);
    // a line may begin with it, where a mark is parted from the name behind it
    return next.length > 0 && !next[0].newline && next[0].x - digit.x2 < 0.15 * next[0].size && /^(H|He|Li|Be)(?!\p{L})/u.test(wordsOf(next));
  }

  /** Whether the raised digit is typed as a formula behind a word, AS$^2$, below the authors: in an argument TeX tells only its end, and AS2 would be another name. */
  isTypedBehindWord(node) {
    const [digit, ...more] = this.under(node).filter(isText);
    if (more.length || !/^[02-9]$/.test(digit?.text || '') || (!this.float && node.from < this.firstHeading)) return false;
    // S$^2$F goes on behind it: a name in one
    const next = this.placed.pieces[digit.order + 1];
    if (next && isText(next) && !next.space && !next.newline && /^\p{L}/u.test(next.text)) return false;
    let word = '';
    for (let p = this.placed.pieces[digit.order - 1]; p && isText(p) && /^(?:\p{L}+|\d+)$/u.test(p.text) && word.length < 24; p = this.placed.pieces[p.order - 1]) { word = p.text + word; if (p.space || p.newline) break; }
    return !!word && this.source.namesWithDigit().has(`${word}^${digit.text}`);
  }

  /** Whether a raised number is the power of the unit or the 10 before it, no mark of an author or a note: 1000 arcmin$^2$ in a title or a caption, 10$^5$ km in the head of a table. */
  isPower(node) {
    const signs = this.under(node).filter(isText);
    const [digit] = signs;
    const raised = signs.map((p) => p.text).join('');
    // 12 m\cite{b} with a style that raises it is no area
    if (!/^([2-9]|[1-9]\d)$/.test(raised) || isCite(digit, this.source)) return false;
    let before = '';
    for (let p = this.placed.pieces[digit.order - 1]; p && before.length < 12; p = this.placed.pieces[p.order - 1]) { if (!isText(p)) break; before = p.text + before; }
    return /(^|[^\d.,])10$/.test(before) || (/^[23]$/.test(raised) && LENGTH.test(before.trimEnd()));
  }

  /** Whether scripts are the marks of an author above the first heading, no power or error of a number in an abstract or a table there. */
  isAuthorMark(node, atoms) {
    if (!this.headings.length || node.from >= this.firstHeading || this.float || atoms.some((x) => x.b)) return false;
    for (let n = node.up; n; n = n.up) if (n.kind === 'V' && /^abstract/i.test(n.text)) return false;
    return AUTHOR_MARKS.test(wordsOf(this.under(node).filter(isText)));
  }

  /** An alignment of nothing but boxes with frames, as ytableau sets a Young diagram outside a formula, with or without entries; else null. */
  boxes(node) {
    const pieces = this.under(node);
    if (pieces.filter((p) => p.kind === 'R').length < 4) return null;
    let up = node.up;
    while (up && up.kind !== 'V') up = up.up;
    const isTableau = /^ytableau/.test(up?.text || '');
    if (!isTableau && pieces.some((p) => p.kind !== 'R' && p.kind !== 'S')) return null;
    const isFramed = (c) => this.under(c).filter((p) => p.kind === 'R').length > 3;
    const lists = (n) => [...(n.list ? [n.list] : []), ...(n.list ? [] : (n.seq || []).flatMap((x) => (x.seq ? lists(x) : [])))];
    const entryOf = (c) => {
      const words = wordsOf(this.under(c).filter(isText)).trim();
      if (!words) return isFramed(c) ? { type: 'mo', text: '□' } : null;
      const tree = row(lists(c).map((list) => row(this.math.list(list))).filter((x) => wordsIn(x)));
      return wordsIn(tree) ? tree : { type: 'mtext', text: words };
    };
    this.math.display = false;
    const rows = node.seq.filter((x) => x.kind === 'R').map((r) => r.seq.filter((x) => x.kind === 'C').map(entryOf));
    if (!rows.flat().some(Boolean)) return null;
    const tree = { type: 'mtable', rows, ...(pieces.some((p) => isText(p) && p.text) && { boxed: true }) };
    return [element('Formula', [leaf(pieces)], { alt: speech(tree), mathml: mathml(tree, false), tex: '', tree, display: false })];
  }

  /** A rule of inference typed as rows with one line between them, where something is proved above and below it; null for others. */
  ruleInRows(node) {
    const pieces = this.under(node);
    const lines = pieces.filter((p) => p.kind === 'R' && p.box);
    if (lines.length !== 1 || !lines[0].box || lines[0].box[2] - lines[0].box[0] < 3 * (lines[0].box[3] - lines[0].box[1])) return null;
    const rows = node.seq.filter((x) => x.kind === 'R').map((r) => r.seq.filter((c) => c.kind === 'C' && this.under(c).some((p) => isText(p) && p.text)));
    const placed = (r) => r.flatMap((c) => this.under(c)).filter((p) => isText(p) && p.text && p.py !== undefined);
    const full = rows.filter((r) => r.length && placed(r).length);
    if (full.length < 2 || full.some((r) => r.length > 1)) return null;
    const y = lines[0].box[1];
    const [above, below] = [full.filter((r) => minOf(placed(r).map((p) => p.py)) > y), full.filter((r) => maxOf(placed(r).map((p) => p.py)) < y)];
    if (!above.length || below.length !== 1 || above.length + 1 !== full.length || ![above, below].every((part) => part.some((r) => /[⊢⊨⊩]/.test(wordsOf(placed(r)))))) return null;
    const lists = (n) => [...(n.list ? [n.list] : []), ...(n.list ? [] : (n.seq || []).flatMap((x) => (x.seq ? lists(x) : [])))];
    const treeOf = (r) => { const own = lists(r[0]); return own.length ? row(own.map((list) => row(this.math.list(list)))) : { type: 'mtext', text: wordsOf(placed(r)).trim() }; };
    this.math.display = false;
    const top = above.flatMap((r, i) => [...(i ? [{ type: 'mspace' }] : []), treeOf(r)]);
    const tree = { type: 'mfrac', top: row(top), bottom: treeOf(below[0]), bar: true, isInference: true };
    this.keepWhole(tree);
    return [element('Formula', [leaf(pieces)], { alt: speech(tree), mathml: mathml(tree, false), tex: '', tree, display: false })];
  }

  /** Whether nothing but empty boxes with frames is in a formula: a Young diagram. */
  isBoxes(node) {
    const rules = (list) => list.reduce((n, x) => n + (x.l ? rulesIn(x.l) : 0) + (x.n?.x ? rulesIn(x.n.x) : 0) + (x.n?.m ? rules(x.n.m) : 0), 0);
    if (!node.list || rules(node.list) < 4 || this.under(node).some(isText)) return false;
    this.math.display = false;
    return wordsIn(row(this.math.list(node.list))).includes('□');
  }

  /** Whether a formula is what \url, \path or a command like them makes of a name or an address. */
  isAddress(node) {
    const text = this.under(node).filter((p) => p.kind === 'G');
    // the ORCID iD of an author, which llncs sets as a raised formula
    if (ORCID.test(text.map((p) => p.text).join(''))) {
      for (const p of text) { p.space = p === text[0] && p.space; if (p.text === '−') { p.text = '-'; p.reads = { text: '-' }; } }
      return true;
    }
    // .../$\sim$ann typed by hand
    if (text.length === 1 && text[0].text === '∼' && !text[0].space && text[0].follows?.text === '/' && Math.abs(text[0].x - text[0].follows.x2) < 0.1 * text[0].size) {
      text[0].text = '~';
      text[0].reads = { text: '~' };
      return true;
    }
    if (this.callBefore(node) !== 'URL') return false;
    // with its option obeyspaces, package url keeps the blanks; a stretched line parts the signs a little
    text.forEach((p, i) => { if (i && (p.newline || p.x - text[i - 1].x2 < 0.25 * p.size)) p.space = false; if (i && p.newline) text[i - 1].breaks = true; });
    if (text.length) text.at(-1).endsAddress = true;
    for (const p of text) if (/^[∼˜]$/.test(p.text)) { p.text = '~'; p.reads = { text: '~' }; }
    return true;
  }

  /** Puts the letters that package ushort has drawn a short line below, each before them in a formula of its own, under that line. */
  readUnderlines(list, pieces) {
    const lineAt = (x) => { const box = x.t === 'ch' && x.l.length === 1 && x.l[0].n?.x?.length === 1 && x.l[0].n.x[0]; const inner = box?.t === 'hb' && box.l.filter((y) => y.t !== 'sp'); return inner?.length === 3 && inner[0].t === '$' && inner[1].t === 'vb' ? { at: inner[0].n, box: inner[1] } : null; };
    const linesIn = (box) => (box?.t === 'vb' && box.l.length === 3 && box.l[1].t === 'kern' && box.l[2].t === 'rule' ? 1 + linesIn(box.l[0]) : box?.t === 'hb' && !box.l.length ? 0 : NaN);
    for (let i = 0; i < (list?.length || 0); i++) {
      const found = lineAt(list[i]);
      const count = found && linesIn(found.box);
      const rule = count && pieces.find((p) => p.kind === 'R' && p.box && p.moment === found.at);
      if (rule) {
        const isBelow = (p) => p.kind === 'G' && p.stream === rule.stream && p.order > rule.order && p.order < rule.order + 40 && p.py > rule.box[1] - 0.1 * p.size && (p.px + p.px2) / 2 > rule.box[0] - 0.2 * p.size && (p.px + p.px2) / 2 < rule.box[2] + 0.2 * p.size;
        let to = i + 1;
        for (let left = pieces.filter(isBelow).length; left > 0 && list[to]?.t === 'ord' && list[to].n?.c !== undefined; left--) to++;
        const of = list.slice(i + 1, to);
        const last = of.at(-1);
        if (!last) continue;
        const scripts = { u: last.u, b: last.b };
        let line = { t: 'under', s: 0, n: of.length === 1 ? last.n : { m: [...of.slice(0, -1), { ...last, u: null, b: null }] }, u: null, b: null };
        for (let n = 1; n < count; n++) line = { t: 'under', s: 0, n: { m: [line] }, u: null, b: null };
        list.splice(i, to - i, { ...line, ...scripts });
        continue;
      }
      for (const f of [list[i].n, list[i].u, list[i].b, list[i].d, list[i].g]) if (f?.m) this.readUnderlines(f.m, pieces);
    }
  }

  /** The index that a formula of chemformula alone is, as a tree without what it stands at; null for any other. */
  indexAt(node) {
    const pieces = indexIn(node?.list) && this.under(node);
    const at = pieces?.find(isText)?.order;
    if (at === undefined) return null;
    const near = [...this.placed.pieces.slice(Math.max(0, at - 12), at).reverse(), ...this.placed.pieces.slice(at + 1, at + 12)];
    return indexOf(pieces, near);
  }

  /** Puts the indices that chemformula sets, each a formula in a box of its own, as scripts into a formula's list. */
  readIndices(list, node = null) {
    if (!list) return;
    const alone = node && this.indexAt(node);
    if (alone) { list.splice(0, list.length, { t: 'said', tree: alone }); return; }
    for (const x of list) {
      const at = x.t === 'hb' && x.l[0]?.t === '$' && x.l.at(-1).t === '$' && x.l[0].n === x.l.at(-1).n ? x.l[0].n : null;
      const isAlone = !list.some((y) => y !== x && !SPACING.has(y.t) && !['$', 'style'].includes(y.t));
      const tree = at !== null && !isAlone && this.indexAt(this.innermostFormula(at));
      if (tree) { Object.assign(x, { t: 'said', tree }); delete x.l; continue; }
      if (x.l) this.readIndices(x.l);
      for (const f of [x.n, x.u, x.b, x.d, x.g]) for (const inner of [f?.m, f?.x]) if (inner) this.readIndices(inner);
    }
  }

  /** The two tables, often empty, in which chemformula sets what stands above and below the arrow it draws next. */
  labelsOfReaction(node) {
    const before = node.up.seq.slice(0, node.up.seq.indexOf(node)).filter((x) => typeof x === 'object').slice(-2);
    return before.length === 2 && before.every((x) => x.kind === 'V' && x.text === 'tabular') ? before : [];
  }

  /**
   * The arrow, bond or dot that chemformula has drawn, with what stands above
   * and below an arrow: { tree, pieces }; null for any other drawing.
   */
  drawnInReaction(node) {
    if (node.text !== 'pgfpicture' || !this.source.uses('chemformula')) return null;
    this.reactions ??= new Map();
    if (this.reactions.has(node)) return this.reactions.get(node);
    const own = this.under(node);
    const strokes = own.some((p) => isImage(p) || (isText(p) && p.text?.trim())) || this.isTyped(node) ? null : strokesOf(own);
    const labels = strokes?.sign ? this.labelsOfReaction(node) : [];
    const treeOfLabel = (label) => {
      const kids = [];
      const last = {};
      for (const p of label ? this.under(label).filter((q) => isText(q) && q.text) : []) {
        let formula = null;
        for (let n = this.tree.at[p.moment]; n && n !== label; n = n.up) if ('MQ'.includes(n.kind)) formula = n;
        if (formula && formula === last.formula) continue;
        if (formula) kids.push(this.indexAt(formula) || row(this.math.list(formula.list)));
        else if (last.text) last.text.text += `${p.space ? ' ' : ''}${p.text}`;
        else kids.push({ type: 'mtext', text: `${p.space && kids.length ? ' ' : ''}${p.text}` });
        Object.assign(last, { formula, text: formula ? null : kids.at(-1) });
      }
      const tree = kids.length ? row(kids) : null;
      joinReactions(tree);
      return tree;
    };
    let tree = null;
    if (strokes?.said) tree = { type: 'mtext', text: strokes.said, isReaction: true };
    else if (strokes) {
      const [high, low] = [0, 1].map((i) => treeOfLabel(labels[i]));
      const base = { type: 'mo', text: strokes.sign, role: 'rel', isReaction: true };
      tree = high || low ? { type: high && low ? 'munderover' : high ? 'mover' : 'munder', base, ...(high && low ? { low, high } : { script: high || low }), isReaction: true } : base;
    }
    const told = tree && { tree, pieces: [...labels.flatMap((x) => this.under(x)), ...own] };
    this.reactions.set(node, told);
    return told;
  }

  /** One arrow to the right or to the left and no more, with a formula above it or one above and one below, as authors draw a longer one in a formula: its tree; null for others. */
  arrowDrawn(node, pieces) {
    if (!/^(?:tikz|pgf)picture$/.test(node.text) || pieces.some(isImage)) return null;
    const own = pieces.filter((p) => !(isText(p) && p.text?.trim()));
    const shapes = own.flatMap((p) => p.shapes || []).filter((s) => s.op !== 'n' && s.path?.some((o) => o.op !== 'm')).map((s) => ({ s, box: boxAround(s.path.flatMap((o) => o.points || []).map(([x, y]) => [x, y, x, y])) }));
    const isShaft = ({ s, box }) => box[3] - box[1] < 0.5 && box[2] - box[0] > 6 && !s.path.some((o) => o.op === 'c') && !s.dashes?.length;
    const [shaft, ...others] = shapes.filter(isShaft);
    if (!shaft || others.length) return null;
    const heads = shapes.filter((x) => !isShaft(x)).map(({ box }) => (box[2] - box[0] > 12 || box[3] - box[1] > 12 || Math.abs((box[1] + box[3]) / 2 - shaft.box[1]) > 0.5 ? '' : Math.abs(box[2] - shaft.box[2]) < 3 ? '>' : Math.abs(box[0] - shaft.box[0]) < 3 ? '<' : '')).sort().join('');
    const sign = { '>': '⟶', '<': '⟵', '<>': '⟷' }[heads];
    if (!sign) return null;
    const labels = labelled(pieces, this);
    if (!labels.length || labels.length > 2) return null;
    const [, low, , high] = boxAround(own.filter((p) => p.box).map((p) => p.box));
    const at = labels.map((l) => (l[0].py > (low + high) / 2 - 0.1 ? 'high' : 'low'));
    const trees = labels.map((l) => { const formula = this.innermostFormula(l[0].moment); return formula?.list && this.under(formula).filter(isText).length === l.length ? row(this.math.list(formula.list)) : null; });
    // a letter below an arrow is one with an arrow over it
    if (new Set(at).size < at.length || !at.includes('high') || trees.includes(null)) return null;
    const base = { type: 'mo', text: sign, role: 'rel' };
    const [above, below] = ['high', 'low'].map((side) => trees[at.indexOf(side)]);
    return below ? { type: 'munderover', base, low: below, high: above } : { type: 'mover', base, script: above };
  }

  /** The formula that begins at a moment inside another's box. */
  listAt(moment) { return this.record.formulas[moment] || this.innermostFormula(moment)?.list; }

  nestedFormula(moment) {
    const list = this.listAt(moment);
    if (!list) return null;
    const { display } = this.math;
    this.math.display = false;
    const tree = row(this.math.list(list));
    this.math.display = display;
    return tree;
  }

  innermostFormula(moment) {
    let n = this.tree.at[moment];
    if (!n) return null;
    const inside = n.seq.findLast((x) => typeof x === 'object' && x.kind !== 'X' && x.from <= moment && (x.to ?? Infinity) >= moment);
    if (inside && 'MQ'.includes(inside.kind)) return inside;
    while (n && !'MQD'.includes(n.kind)) n = n.up;
    return n && 'MQ'.includes(n.kind) ? n : inside;
  }

  /** A display with words between its lines (\intertext): the lines before and after them as formulas, the words as paragraphs; null for others. */
  interrupted(node) {
    const alignment = node.kind === 'D' && this.alignmentOf(node);
    const isWords = (x) => x.kind === 'P' && this.under(x).some(isText);
    if (!alignment || !alignment.seq.some(isWords)) return null;
    const out = [];
    let lines = [];
    const flush = () => {
      const part = { ...node, list: null, seq: [{ ...alignment, seq: lines }] };
      append(out, this.formula(part));
      lines = [];
    };
    for (const x of alignment.seq) {
      if (!isWords(x)) { lines.push(x); continue; }
      flush();
      append(out, this.blocks(this.parts(x)));
    }
    flush();
    for (const x of out) if (x.role === 'Formula') Object.assign(x, { tex: '', typed: null });
    return out;
  }

  /** The alignment of a display; amsmath sets it twice, first to measure it. */
  alignmentOf(node) {
    const alignments = node.seq.filter((x) => x.kind === 'A');
    return alignments.findLast((x) => this.under(x).some(isText)) || alignments[0];
  }

  /**
   * Whether a displayed formula only shows pictures: drawings and its number at
   * most, or pictures that were put in, with their labels: no sign of a formula
   * stands beside one.
   */
  isPictures(node) {
    const pieces = this.under(node);
    const letters = pieces.filter((p) => isText(p) && p.text);
    const words = wordsOf(letters).replace(/\s/g, '');
    if (!words || NUMBER.test(words)) return this.shows(pieces);
    const images = pieces.filter((p) => isImage(p) && p.box);
    const drawingOf = (n) => (!n || n === node ? null : (n.kind === 'V' && DRAWING.test(n.text) && n) || drawingOf(n.up));
    // a shaded ball is as an image is, and the drawing around it reaches further
    const boxOf = (p) => { const drawing = drawingOf(this.tree.at[p.moment]); return drawing ? boxAround(this.under(drawing).filter((q) => q.box && q.stream === p.stream).map((q) => q.box)) : p.box; };
    const boxes = images.map((p) => ({ stream: p.stream, box: boxOf(p) }));
    return images.length > 0 && !letters.some((p) => /\p{Sm}/u.test(p.text) && boxes.some(({ stream, box }) => p.stream === stream && p.py > box[1] - p.size && p.py < box[3]) && !drawingOf(this.tree.at[p.moment]));
  }
  /** The parts of a display that shows only pictures: each cell of its alignment is one by itself, not one of a table. */
  picturesOf(node) {
    const alignment = node.seq.find((x) => x.kind === 'A' && this.under(x).length === this.under(node).length);
    if (!alignment) return this.parts(node);
    return alignment.seq.filter((r) => r.kind === 'R').flatMap((r) => r.seq.filter((c) => c.kind === 'C')).filter((c) => this.under(c).length).flatMap((c) => this.parts(c));
  }
  /** Whether a formula has a paragraph to itself, as a display that was typed as $…$ in the middle of a line. */
  isAloneInParagraph(node) {
    let around = node.up;
    while (around && around.kind !== 'P') around = around.up;
    const count = (n) => this.under(n).filter((p) => isText(p) && p.text).length;
    return !!around && count(around) === count(node);
  }
  /** The alignment of a display that holds nothing else but its number. */
  onlyAlignment(node) {
    const alignment = node.seq.find((x) => x.kind === 'A' && this.under(x).some(isText)) || node.seq.flatMap((x) => (x.seq && 'VMD'.includes(x.kind) ? [this.onlyAlignment(x)] : [])).find(Boolean);
    if (!alignment) return null;
    const own = new Set(this.under(alignment));
    const others = wordsOf(this.under(node).filter((p) => isText(p) && !own.has(p))).replace(/\s/g, '');
    return !others || NUMBER.test(others) ? alignment : null;
  }
  /**
   * Whether a display is a table that was typed as an array: rows of values
   * under a head with a line below it. In one breath nobody can follow it.
   */
  isGrid(node) {
    const alignment = this.onlyAlignment(node);
    // lines set below each other at a sign, which the author says are lines
    const isOfLines = (n) => n?.kind === 'V' && /^(?:align|alignat|flalign|aligned|alignedat|eqnarray|gather|gathered|split|multline|IEEEeqnarray)\*?$/.test(n.text);
    for (let n = alignment; n && n.kind !== 'P'; n = n.up) if (isOfLines(n)) return false;
    const rows = (alignment?.seq || []).filter((r) => r.kind === 'R').map((r) => r.seq.filter((c) => c.kind === 'C').map((c) => this.under(c).filter((p) => isText(p) && p.text)));
    const full = rows.filter((r) => r.filter((c) => c.length).length > 1);
    // in a float for tables, and with lines of its own, it is one however short
    if (/table/.test(this.float?.name || '') && full.length > 1 && this.under(alignment).filter((p) => p.kind === 'R' && p.box).length > 1) return true;
    if (full.length < 4 || full.length < rows.filter((r) => r.some((c) => c.length)).length - 1) return false;
    const placed = (r) => r.flat().filter((p) => p.y !== undefined);
    const [head, first] = full.map(placed);
    if (!head.length || !first.length) return false;
    const lines = this.under(alignment).filter((p) => p.kind === 'R' && p.box && p.box[2] - p.box[0] > 3 * (p.box[3] - p.box[1]));
    const [low, high] = [maxOf(first.map((p) => p.py)), minOf(head.map((p) => p.py))];
    // = in front of a cell continues what the cell before it says: a system of equations, where the bar of a root is no line
    if (full.filter((r) => r.some((c) => /^[=<>≤≥≈∼:≔→↦⟶⟼⇒⟹⇔←∈⊂⊆]/.test(wordsOf(c).trim()))).length > full.length / 2) return false;
    const between = lines.filter((p) => p.stream === head[0].stream && p.box[1] > low && p.box[3] < high + 1);
    const texts = full.flatMap(placed).filter((p) => p.px !== undefined);
    const width = maxOf(texts.map((p) => p.px2 ?? p.px)) - minOf(texts.map((p) => p.px));
    if (between.reduce((sum, p) => sum + p.box[2] - p.box[0], 0) > 0.6 * width) return true;
    // without a line only a large one, whose cells are values and no parts of a calculation
    const cells = full.flat().filter((c) => c.length).map((c) => wordsOf(c).replace(/\s/g, ''));
    if (full.length > 7 && full.every((r) => r.length > 3) && cells.filter((c) => c.length < 7 && !/[=<>≤≥+]/.test(c)).length > 0.9 * cells.length) return true;
    // or one of words, as long as a paragraph
    return cells.join('').length > MOST_IN_ARRAY && cells.filter((c) => /\p{L}{4}/u.test(c) && !/[=<>≤≥+]/.test(c)).length > 0.7 * cells.length;
  }
  /** The rules of inference of a display, each by itself in the order of the page, with its name; null for other displays. */
  rulesOf(node) {
    const textOfPart = (x) => (typeof x === 'number' ? this.made(x) : x.seq ? this.under(x) : []).filter((p) => isText(p) && p.text);
    const lists = (n) => [...(n.list ? [n.list] : []), ...(n.list ? [] : (n.seq || []).flatMap((x) => (x.seq ? lists(x) : [])))];
    const isLine = (n) => lists(n).some((list) => /"t":"(?:frac|rule)"/.test(JSON.stringify(list)));
    let around = this.onlyAlignment(node) || node;
    for (let own; (own = around.seq.filter((x) => textOfPart(x).length)).length === 1 && own[0].seq && 'PMV'.includes(own[0].kind);) [around] = own;
    // LuaTeX tells what is in the boxes of a rule before the rule itself, beside it: back into it
    const whole = [];
    if (around.kind !== 'A') for (const x of around.seq) {
      const inner = x.kind === 'M' && isLine(x) ? [...JSON.stringify(x.list).matchAll(/"t":"\$"[^{}]*"n":(\d+)/g)].map((m) => +m[1]) : [];
      const from = whole.findIndex((y) => y.kind === 'M' && inner.includes(y.from));
      const own = from < 0 ? [] : whole.splice(from);
      whole.push(own.length ? { ...x, seq: [...own, ...x.seq] } : x);
    }
    const number = numberIn(node);
    const parts = (around.kind === 'A' ? around.seq.filter((r) => r.kind === 'R').flatMap((r) => r.seq.filter((c) => c.kind === 'C')) : whole).filter((x) => x !== number && textOfPart(x).length);
    const rules = parts.filter((x) => x.seq && 'CM'.includes(x.kind) && isLine(x));
    if (rules.length < 2 || rules.length < 0.4 * parts.length) return null;
    if (!rules.flatMap(lists).flatMap((list) => standing(row(this.math.list(list)))).some(isRule)) return null;
    // a name stands beside its rule or above it, wherever TeX has made it
    const boxes = new Map(parts.map((x) => { const own = textOfPart(x).filter((p) => p.py !== undefined); return [x, own.length ? { stream: own[0].stream, x0: minOf(own.map((p) => p.px)), x1: maxOf(own.map((p) => p.px2 ?? p.px)), y0: minOf(own.map((p) => p.py)), y1: maxOf(own.map((p) => p.py)) } : null]; }));
    const far = (x, y) => { const [a, b] = [boxes.get(x), boxes.get(y)]; return !a || !b || a.stream !== b.stream ? Infinity : Math.max(0, a.x0 - b.x1, b.x0 - a.x1) + Math.max(0, a.y0 - b.y1, b.y0 - a.y1); };
    const named = new Map(rules.map((x) => [x, []]));
    for (const x of parts) if (!named.has(x)) named.get(rules.reduce((a, b) => (far(x, b) < far(x, a) ? b : a))).push(x);
    const kidsOf = (x) => (typeof x === 'number' ? this.loose(this.made(x)) : x.kind === 'M' ? this.formula(x) : this.parts(x));
    const told = rules.map((x) => {
      const inside = [...JSON.stringify(lists(x)).matchAll(/"t":"\$"[^{}]*"n":(\d+)/g)].map((m) => +m[1]);
      // of a formula that holds text alone, $\textsc{R}$, the list has its end only
      const isSaid = (y) => typeof y !== 'number' && y.kind === 'M' && inside.some((n) => n >= y.from && n <= (y.to ?? y.from));
      const names = named.get(x).filter((y) => !isSaid(y)).flatMap(kidsOf);
      // a cell that holds one rule: the name is in its list, and no formula by itself
      const holdsOne = (y) => y?.kind === 'M' && isLine(y) && lists(y).flatMap((list) => standing(row(this.math.list(list)))).length === 1;
      const [only, ...others] = x.kind === 'C' ? x.seq.filter((y) => textOfPart(y).length) : [];
      const kids = kidsOf(!others.length && holdsOne(only) ? only : x);
      const own = kids.find((k) => k.role === 'Formula');
      for (const k of kids) if (k.role === 'Formula') k.figure = node;
      // a name that is part of the rule's own list was said with it
      if (own) for (const y of named.get(x).filter(isSaid)) own.kids.push(leaf(this.under(y)));
      const isAbove = named.get(x).every((y) => boxes.get(y)?.y0 > boxes.get(x)?.y1 - 1);
      return block('P', isAbove ? [...names, ...kids] : [...kids, ...names], { isAfloat: true });
    });
    const inside = new Set(this.under(around));
    const beside = node.kind !== 'D' ? [] : number ? this.under(number) : this.under(node).filter((p) => isText(p) && p.text && !inside.has(p));
    return NUMBER.test(wordsOf(beside).trim()) ? [...told, block('P', [leaf(beside)], { isNumber: true })] : told;
  }
  /** Whether a formula's pieces show something that is no letter. */
  shows(pieces) { return pieces.some(isImage) || isDrawn(pieces.filter((p) => p.kind === 'W'), pieces.find((p) => p.kind === 'G')?.size || 10); }
  /** The parts of a display with its number behind them, as on the page. */
  numberLast(parts) {
    const isNumber = (x) => !!x.pieces && NUMBER.test(wordsOf(x.pieces.filter(isText)).trim());
    return [...parts.filter((x) => !isNumber(x)), ...parts.filter(isNumber)];
  }

  formula(node) { return making('formula', node, () => this.formulaAndNotes(node), () => this.unread(node)); }

  /** A formula that no rule is to read: as it is typed, where that is known, else by its letters. */
  unread(node) {
    const pieces = this.under(node).filter((p) => !p.repeated);
    const end = this.event(node.to) || node.event;
    const typed = utf8(this.source.between(node.event, end)).replace(/^\s*\$+|\$+\s*$/g, '').replace(/\s+/g, ' ').trim();
    const alt = typed && typed.length < MOST_TYPED ? typed : wordsOf(pieces);
    return [alt ? element('Formula', [leaf(pieces)], { alt, tex: '', display: node.kind === 'D' }) : leaf(pieces)];
  }

  /** A drawing of which nothing is said but that it is there. */
  wordless(pieces, event) { return this.picture(pieces, null, 'drawing', event).map((x) => (x.role === 'Figure' ? Object.assign(x, { words: () => '' }) : x)); }

  formulaAndNotes(node) {
    const noted = this.notesIn(node);
    const sign = this.signOfProof(node);
    const told = [...this.formulaWithout(node, new Set([...noted.flatMap((x) => piecesOf(x)), ...sign])), ...noted];
    return [...told, ...(sign.length ? [element('Span', [leaf(sign)], { alt: 'end of proof', language: 'en-US', endsProof: true })] : this.endOfProof(node, told))];
  }

  /** What \footnote leaves in a formula and is no part of it: each raised mark, taken out of the formula's list, and each note. */
  notesIn(node) {
    const inner = (n, test) => n.seq.flatMap((x) => (!x.seq ? [] : test(x) ? [x] : inner(x, test)));
    const notes = inner(node, (x) => x.kind === 'I' && x.event.arg !== 255);
    const source = () => this.source.between(node.event, this.event(node.to) || node.event);
    if (!notes.length && !within(node).some((x) => callOf(x) === 'FN') && !/\\footnotemark(?![a-z])/i.test(source())) return [];
    const inNote = new Set(notes.flatMap((x) => this.under(x)));
    const signs = this.under(node).filter((p) => isText(p) && !inNote.has(p) && !p.repeated);
    const marks = [];
    const isMark = (x) => x?.t === 'hb' && x.l?.[0]?.t === 'hb' && x.l[0].l.length > 0 && x.l[0].l.every((c) => c.c && c.f === x.l[0].l[0].f) && x.l.slice(1).every((y) => y.t === 'sp' || y.t === 'kern');
    // some classes raise the mark without a box of its own: \mbox{1} looks the same but for its place
    const isPlainMark = (x) => x?.t === 'hb' && x.l?.length > 0 && x.l.length < 4 && x.l.every((c) => c.c && c.f === x.l[0].f);
    const isRaised = (at) => {
      const size = maxOf(signs.map((p) => p.size || 0));
      const beside = signs.findLast((p, i) => i < at && p.size === size) || signs.find((p, i) => i > at && p.size === size);
      return !!beside && signs[at].size < size && signs[at].y > beside.y + 0.15 * size;
    };
    // align is typeset twice, first to be measured: its mark is in two lists and once on the page
    const taken = new Set();
    const take = (mark, isPlain) => {
      const codes = isPlain ? mark.l : mark.l[0].l;
      const key = codes.map((c) => `${c.c} ${c.f}`).join();
      const at = signs.findIndex((_, i) => codes.every((c, k) => signs[i + k]?.code === c.c && signs[i + k].font === c.f) && (!isPlain || isRaised(i)));
      if (at < 0) return !isPlain && taken.has(key);
      taken.add(key);
      marks.push(leaf(signs.splice(at, codes.length)));
      return true;
    };
    /** The list without its marks; what held nothing else goes too. */
    const without = (list) => list.filter((x) => {
      if (!x || typeof x !== 'object') return true;
      if (isMark(x)) return !take(x);
      if (isPlainMark(x) && take(x, true)) return false;
      for (const [key, value] of Object.entries(x)) {
        if (Array.isArray(value) && value.length) { x[key] = without(value); if (!x[key].length && key === 'x') return false; } else if (value && typeof value === 'object' && !Array.isArray(value) && !without([value]).length) return false;
      }
      return true;
    });
    for (const x of [node, ...inner(node, (y) => !!y.list)]) if (x.list) x.list = without(x.list);
    return [...marks, ...notes.flatMap((x) => this.insertion(x))];
  }

  formulaWithout(node, notes = new Set()) {
    const interrupted = this.interrupted(node);
    if (interrupted) return interrupted;
    const pieces = this.under(node).filter((p) => !p.repeated && !notes.has(p));
    // $\_$, a line and no letter
    let alone = node.list;
    while (alone?.length === 1 && !alone[0].n?.x) alone = alone[0].n?.m || (alone[0].t === 'ch' ? alone[0].l : null);
    const isBlank = isBlankSpace(node.list);
    // its line was taken for a \\_ of the word before
    const line = isBlank && pieces.find((p) => p.kind === 'R' && p.isUnderscore);
    const joined = line && this.placed.pieces.slice(Math.max(0, line.order - 5), line.order).findLast(isText);
    if (joined?.underscores) { joined.text = joined.text.replace(/_$/, ''); line.isUnderscore = false; }
    const isLowLine = isBlank || (alone?.length === 1 && isUnderscore(alone[0].n.x));
    // stone$\_$size: the line is the word's as it is, and once is enough
    if (isLowLine && !isBlank) {
      const drawn = pieces.find((p) => p.kind === 'R' && p.isUnderscore);
      if (drawn && this.placed.pieces.slice(Math.max(0, drawn.order - 5), drawn.order).findLast(isText)?.underscores) return [];
    }
    if (!pieces.some((p) => p.kind === 'G') && !isLowLine && !this.isBoxes(node)) return this.shows(pieces) ? this.parts(node) : [];
    const display = node.kind === 'D';
    this.math.isCd = this.source.uses('amscd');
    this.math.display = display;
    const alignment = this.alignmentOf(node);
    this.math.unknown.clear();
    this.math.typed = this.source.wordsInDiagrams();
    const drawn = this.drawnFormula(node, pieces);
    if (drawn) return drawn;
    if (this.source.uses('chemformula')) this.readIndices(node.list, node);
    if (this.source.uses('ushort')) this.readUnderlines(node.list, pieces);
    const before = this.inFormulas.length;
    this.framed = false;
    const own = this.sayDrawings(node, pieces);
    const rest = own.size ? pieces.filter((p) => !own.has(p)) : pieces;
    // align and its like are typeset twice, first to be measured
    this.math.shown = this.shownIn(alignment || node, rest);
    this.math.amount = null;
    this.math.crossed = 0;
    const end = this.event(node.to) || node.event;
    const tex = utf8(this.source.between(node.event, end));
    // \ForAll{$x \in new\_s}$ is closed behind the argument
    const inArgument = end.file === node.event.file && end.line === node.event.line && (end.column === node.event.column || /^\s*\}\s*\$?$/.test(tex));
    // LuaTeX and XeTeX tell lines alone: of the last one, all is taken
    const toItsEnd = !end.column && end.line > node.event.line && end.file === node.event.file ? `${tex}\n${utf8(this.source.lines(end.file)[end.line] || '')}` : tex;
    this.math.typed = inArgument ? this.source.wordsInFormulas() : toItsEnd.replace(/\\[A-Za-z@]+/g, ' ').replace(/(?<=\(\s*mod)(?=[A-Z])/g, ' ').match(/[A-Za-z]{3,}|(?<=_\s*\{\s*)th(?=\s*\})/g) || []; // (modF_i), K_{th}
    // 186\ ms, but not 3ms
    if (/\d\s*(?:\\[ ,;:]|~)\s*ms(?![A-Za-z])/.test(toItsEnd)) this.math.typed.push('ms');
    this.math.amount = (/[\d.]\s*(?:~|\\[ ,])*\s*(?:\$|\\\()\s*[a-zA-Z]?$/.test(this.source.before(node.event, 12)) && /^\s*([munpfkc]m|[munp]s|[munk]g|[mk][VAW]|[kMG]Hz|[kMGT]?eV|[kMG]?pc|[kM]yr|[hkMG]Pa)\s*(?:\$|\\\)|$)/.exec(toItsEnd)?.[1]) || null;
    const energy = /\d\s*(?:\\[ ,;:]|~|\\text\s*\{\s*\})*\s*([kMGTm]?eV)(?![A-Za-z])/.exec(toItsEnd)?.[1];
    if (energy) this.math.typed.push(energy);
    // DR_{all}, a name where the paper has it upright elsewhere
    this.math.typed = [...this.math.typed, ...(inArgument ? this.source.namesWithIndex() : [toItsEnd]).flatMap((x) => x.match(/(?<![A-Za-z\\])[A-Z]{2}(?=\s*[_^(])/g) || []).filter((name) => this.source.isWord(name))];
    // TP / (TP + FP), \rho_{DE}: names of two letters, where the paper shows that they are some
    const given = this.source.namesGiven();
    if (given.size) this.math.typed = [...this.math.typed, ...(inArgument ? [...given.keys()] : toItsEnd.replace(/\\[A-Za-z@]+/g, ' ').match(/(?<![A-Za-z])[A-Za-z]{2}(?![A-Za-z])/g) || []).filter((name) => name.length === 2 && given.has(name))];
    if (given.size) this.math.typed = [...this.math.typed, ...[...given.keys()].filter((name) => /^[A-Z][a-z]{2,}$/.test(name) && new RegExp(`[_^][a-z]${name}(?![a-z])`).test(toItsEnd))]; // ^pRic
    if (given.size) this.math.typed = [...this.math.typed, ...(toItsEnd.match(/(?<![A-Za-z\\])[A-Za-z]{2,4}\d{1,2}(?!\d)/g) || []).filter((name) => given.has(name))]; // $dk1$
    // \sqrt{PrRa} of a Prandtl and a Rayleigh number
    this.math.pairs = new Map(given.size ? [...new Set(toItsEnd.match(/(?<![A-Za-z\\])(?:[A-Z][a-z]){2}(?![A-Za-z])/g) || [])].map((run) => [run, [run.slice(0, 2), run.slice(2)]]).filter(([run, both]) => !given.has(run) && both.every((name) => given.has(name) && this.source.isNameBelow(name) !== 'index')) : []);
    this.math.typed = [...this.math.typed, ...[...this.math.pairs.values()].flat()];
    // ln(P), typed without the stroke before it; not the sum over ln ≤ L
    if (/(?<![A-Za-z\\])ln(?:\s*(?:\\left\s*)?[(|\d]|\s+[A-Za-z])/.test(toItsEnd) && this.source.typesLogarithm()) this.math.typed.push('ln');
    // \newcommand{\rateHA}{\Gamma^{HA}}: the name is typed in the command
    if (given.size && !inArgument) {
      // $\rateHA{k}$ begins behind its first command for TeX
      const [, opened = ''] = /(?:\$|\\\(|\\\[)(\s*\\[A-Za-z][^$]*)$/.exec(this.source.before(node.event, 200)) || [];
      this.math.typed = [...this.math.typed, ...this.source.namesInCalls(`${opened} ${toItsEnd}`)];
    }
    // of $\Normi$ TeX tells only what stands behind the command
    if (!inArgument) this.math.typed = [...this.math.typed, ...this.source.wordsInDefinitions()];
    // a stroke typed by mistake, for which the font has no sign, prints nothing; of a letter or a unit that is missing on the page the listener must know. Told only by a font that has signs here
    let codes = null;
    if (/[´`¨¸˙ˇ]/.test(tex)) this.math.isPrinted = ({ f, c }) => {
      if (!codes) { codes = new Map(); for (const p of pieces) if (p.kind === 'G') { if (!codes.has(p.font)) codes.set(p.font, new Set()); codes.get(p.font).add(p.code); } }
      return !codes.has(f) || codes.get(f).has(c);
    };
    // the cells of an alignment have lists of their own
    const listsIn = (x) => [...(x.list ? [x.list] : []), ...(x.seq || []).flatMap(listsIn)];
    const lists = [node.list, ...(alignment ? listsIn(alignment) : [])];
    const placed = pieces.filter((p) => p.kind === 'G' && p.frame);
    this.math.turned = turnedIn(lists, placed, (n) => this.listAt(n));
    this.math.upended = upendedIn(lists, placed, (n) => this.listAt(n), (a) => this.math.accent(a));
    this.math.mirrored = mirroredIn(lists, placed, (n) => this.listAt(n));
    let tree = node.list ? row(this.math.list(node.list)) : null;
    this.math.isPrinted = null;
    if (!tree || (alignment && tree.type === 'mrow' && !tree.kids.length)) tree = (alignment && this.alignedFormula(alignment, namesTyped(tex))) || tree;
    this.math.turned = this.math.mirrored = null;
    this.fillDots(tree, node);
    if (this.math.upended) setAccents(tree);
    this.math.upended = null;
    if (tree && /\\textsuperscript/.test(tex)) raiseTyped(tree, new Set([...tex.matchAll(/\\textsuperscript\s*\{\s*((?:[-−–]|\\textminus\s*(?:\{\})?)?\d{1,3})\s*\}/g)].map((m) => m[1].replace(/^(?:[−–]|\\textminus\s*(?:\{\})?)/, '-'))));
    if (this.source.uses('blkarray')) fencesAround(tree);
    // LuaTeX tells only the line
    const around = inArgument && end.place === placeOf(end.line, 0) ? this.source.lines(end.file)[end.line] || '' : tex;
    if (/Vectorstack/.test(around) && this.source.uses('stackengine')) columnsFromBelow(tree, [...around.matchAll(/\\[a-z]*Vectorstack\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)\}/gi)].map((m) => m[1].trim().split(/\s+/).length));
    // a display beside whose formula no room is left for its number: both stand in it by themselves
    if (!tree && display) { const kids = this.partsOfFormula(node); if (kids.length) tree = row(kids); }
    // the sign that ends the proof is in the last line of an alignment; beside a formula it is with its number
    const [ending] = display && tree ? [...notes].filter((p) => p.endsProof || ENDS_PROOF.test(p.text || '')) : [];
    if (ending && !(numberIn(node) && this.under(numberIn(node)).includes(ending))) withoutLast(tree, ending.text || '■');
    this.nameLines(tree, node);
    const whole = tree?.kids?.length === 1 ? tree.kids[0] : tree;
    if (whole?.type === 'mtable' && !whole.lines && (this.isCalculation(node) || areLines(whole.rows))) whole.lines = true;
    if (this.source.uses('chemformula')) joinReactions(tree);
    this.keepWhole(tree);
    openCases(tree);
    if (/[Ω′″]|\d\s*h\s*\d+\s*m|\d\s*\p{L}*(?:pc|eV|Hz|[nµμcmk]m|kg|yr|Pa|s)(?!\p{L})/u.test(wordsIn(tree))) {
      const first = pieces.find(isText);
      // 5 Ω, 0.3 m$\Omega$ and 50-$\Omega$
      const [last, before] = first ? [1, 2].map((n) => this.placed.pieces[first.order - n]) : [];
      const number = last && isText(last) && /^[kMmnµμ‐-]$/.test(last.text) ? before : last;
      const isBehindNumber = !!number && isText(number) && /^\d$/.test(number.text) && this.isBeside(number, first);
      // of \qty{5}{\ohm} TeX tells where it ends
      const typed = inArgument && end.column ? /\\(?:SI|si|qty|unit|ang)[a-z]*(?![A-Za-z])(?!.*\\(?:SI|si|qty|unit|ang)[a-z]*(?![A-Za-z])).*$/s.exec((this.source.lines(end.file)[end.line] || '').slice(0, end.column))?.[0] || '' : tex;
      nameUnits(tree, this.units ??= unitsNamed(this.source), { isBehindNumber, typed });
    }
    // $27,279$ typed without a blank, and nothing else in the formula, is one number where it counts something: $27,279$~km, but not "$100,140$ for the others"
    const [thousands] = !display && /^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?(?=\s*(?:\$|\\\)))/.exec(tex.replace(/^\(?\s*/, '')) || [];
    const counts = () => { const { file, line, column } = end; const L = this.source.lines(file); const [, word] = /^(?:[\s~$]|\\[,;: )])*(\p{Ll}\p{L}*|[kMG]?[A-Z]\p{L}{0,2}(?!\p{L}))/u.exec(`${(L[line] || '').slice(column)} ${withoutComment(L[line + 1] || '')}`) || []; return !!word && !LINKING.test(word); };
    // and where it is all that a cell of a table holds
    const isAloneInCell = () => { let n = node.up; while (n && !'CPI'.includes(n.kind)) n = n.up; while (n && n.kind !== 'C') n = n.up; return n?.kind === 'C' && this.under(n).filter((p) => isText(p) && p.text.trim()).length === pieces.filter((p) => isText(p) && p.text.trim()).length; };
    if (thousands && wordsIn(tree) === thousands && (counts() || isAloneInCell())) tree = { type: 'mn', text: thousands };
    // \qty{15} and: without its second argument siunitx takes the a, or a comma, for the unit
    if (!display && this.isUnitOfText(tree, pieces)) {
      const [unit] = tree.kids || [tree];
      // siunitx says that it is one: a T or an L by itself sounds like a quantity
      const name = this.source.uses('siunitx') && { T: 'teslas', L: 'liters' }[unit.text];
      if (!name) return [leaf(pieces)];
      unit.said = name;
    }
    if (!display && this.isOfText(tree, pieces)) return [leaf(pieces)];
    // digits read the same without being a formula, and a number set in two parts stays one
    if (!display && (isPlainNumber(tree) || isPlainOrdinal(tree) || (node.isDecimal && isBracketed(tree)))) {
      const signs = pieces.sort((a, b) => a.order - b.order);
      // $11,439$ in a Portuguese text: what follows the comma are decimals
      const typed = inArgument ? signs.filter(isText).map((p) => p.text).join('') : tex.trim();
      const hasDecimals = /^\$?\s*(?:[-+]\s*)?\d+,\d+\s*\$?$/.test(typed) && (!inArgument || [...this.source.partsInFormulas()].includes(`$${typed}$`)) && !this.isInEnglish();
      if (hasDecimals || [tree, ...(tree.kids || [])].some((k) => k.type === 'mn' && k.text.includes(','))) signs.filter(isText).forEach((p, i) => { if (i && !p.newline) p.space = false; });
      // the comma has a thin space behind it, which some readers take for a blank
      const digits = signs.filter(isText);
      // 0.001 023, as siunitx parts its digits, would be two numbers
      const isGrouped = digits.some((p, i) => i && /^\d/.test(p.text) && /\d$/.test(digits[i - 1].text) && p.x - digits[i - 1].x2 > 0.1 * p.size && p.x - digits[i - 1].x2 < 0.35 * p.size) && digits.every((p, i) => !i || /\.\d/.test(digits[i - 1].text) || digits.slice(0, i).some((q) => /\./.test(q.text)) || /^\d{3}(?!\d)/.test(p.text) || !/^\d/.test(p.text) || p.x - digits[i - 1].x2 <= 0.1 * p.size);
      // $16^{th}$ in the letters of the text around it
      if (isPlainOrdinal(tree)) for (const p of digits) if (!p.reads && /^[\u{1d400}-\u{1d7ff}ℎ]$/u.test(p.text)) { p.text = p.text.normalize('NFKC'); p.reads = { text: p.text }; }
      if ((hasDecimals || isGrouped) && digits.every((p, i) => !p.reads && (!i || (!p.newline && p.stream === digits[0].stream)))) { const reads = { text: digits.map((p) => p.text).join('') }; for (const p of digits) p.reads = reads; }
      return [leaf(signs)];
    }
    const number = display && numberIn(node);
    let numberText = number && wordsOf(this.under(number).filter((p) => !notes.has(p)));
    const tag = number && this.formulaIn(number);
    // empheq sets the numbers of all lines in one box
    const inBox = numberText ? numbersIn(this.under(number)) : [];
    if (inBox.length > 1 && inBox.map((n) => n.text).join('') === numberText.replace(/\s/g, '') && this.numberRows(node, tree, inBox)) numberText = '';
    else if (display && !numberText) {
      const known = wordsIn(tree).replace(/\s/g, '');
      const numbers = numbersAtEdge(rest).filter((n) => !known.includes(n.text));
      if (!this.numberRows(node, tree, numbers)) numberText = numbers.map((n) => n.text).join(' ');
    }
    // empheq sets a display once for its number and once for what it says: here only the number stands on the page
    const seen = (text) => text.replace(/\s/g, '');
    if (display && !own.size && NUMBER.test(seen(wordsOf(rest))) && /\p{L}/u.test(wordsIn(tree))) { numberText = seen(wordsOf(rest)); tree = null; }
    if (numberText) tree = { type: 'mrow', kids: [tree || { type: 'mrow', kids: [] }, ...(tag ? [{ ...numbered(numberText), number: speech(tag), tag }] : numberText.split(/(?<=[)\]]) (?=[([])/).map(numbered))] };
    if (display) tree = numberMarked(tree);
    // a drawing around or over the letters
    if (this.framed || (this.math.shown.lines && !this.math.crossed && this.shownIn(node, pieces.filter((p) => !own.has(p))).lines)) this.noteDrawn(node.event);
    // $\tau.$ In the sentence: its comma or full stop is that of the text, and no voice says it at the end of a formula
    const stop = !display && !drawn && /^[,.;]$/.test(tree?.kids?.at(-1)?.text || '') && tree.type === 'mrow' && !tree.fenced && tree.kids.length > 1 && tree.kids.at(-1).type === 'mo' ? pieces.findLast(isText) : null;
    const isApart = !!stop && stop.text === tree.kids.at(-1).text;
    if (isApart) tree = { ...tree, kids: tree.kids.slice(0, -1) };
    // \reflectbox{$\vec{…}$}: the arrow runs to the left on the page
    if (this.math.shown?.isTurned) (function turn(x) { if (!x || typeof x !== 'object') return; if (x.accent && /^[→⟶\u20d7⃗]$/.test(x.script?.text || '')) x.script.text = '←'; for (const y of [x.base, x.script, x.low, x.high, x.top, x.bottom, ...(x.kids || []), ...(x.rows || []).flat()]) turn(y); })(tree);
    joinCases(tree);
    clarify(interpret(tree));
    if (this.hasChemistry) tellReactions(tree, !display && !/\\(?:long)?rightarrow(?![A-Za-z])/i.test(tex));
    readSpans(tree);
    if (!display) readRange(tree);
    if (!display && this.isPairOfAxes(tree, pieces)) for (const k of tree.kids) if (k.text === '−') k.said = 'dash';
    const about = this.isBeforeNumber(tree, pieces);
    if (about) about.said = about !== tree ? 'is about' : this.isRange(pieces, node.event) ? 'to' : 'about';
    else if (!display && this.formOf(tree, pieces)) Object.assign(tree.kids?.[0] || tree, { type: 'mi', upright: true, said: undefined }, this.formOf(tree, pieces));
    else if (!display && this.isBetweenValues(tree, pieces)) (tree.kids?.[0] || tree).said = 'to';
    // \ce{A + B <=> C} is a formula for each of its parts
    else if (this.hasChemistry && wordsIn(tree) === '⇌' && (tree.kids?.[0] || tree).type === 'mo') (tree.kids?.[0] || tree).said = 'in equilibrium with';
    else if (tree?.type === 'mo' && COMMENT_SIGN.test(tree.text) && this.isInAlgorithm(node)) tree.said = 'comment:';
    for (const key of this.math.unknown) this.unknown.set(key, { event: node.event, piece: pieces.find((p) => p.stream?.page) });
    // $^{,}$ parts two marks of an author
    if (!display && tree?.type === 'msup' && tree.script?.text === ',' && tree.base?.type === 'mrow' && !tree.base.kids.length) return [leaf(pieces)];
    const alt = (tree && speech(tree)) || wordsOf(rest);
    if (!alt) return [leaf(pieces)];
    // a diagram with its number is words alone, as one without
    const isDiagram = tree?.kids?.length === 2 && tree.kids[1].number && /^a diagram of .* end diagram$/.test(wordsIn(tree.kids[0]).trim());
    const formula = element('Formula', [leaf(isApart ? pieces.filter((p) => p !== stop) : pieces)], { alt, tree, mathml: tree && !isDiagram && mathml(tree, display), tex, typed: { from: node.event, to: end, at: node.from }, display, drawings: this.inFormulas.slice(before) });
    return isApart ? [formula, leaf([stop])] : [formula];
  }

  /** \tag{$P_\lambda$}: the formula that is the number of another one, without its brackets; null for others. */
  formulaIn(number) {
    let kids = this.partsOfFormula(number).flatMap((k) => (k.type === 'mrow' && !k.fenced ? k.kids : [k])).filter((k) => !/^\s*$/.test(k.text ?? '-'));
    // "(Luzin " may be one word
    const cut = (k, edge) => ({ ...k, text: k.text.replace(edge, '') });
    if (/^\s*\(/.test(kids[0]?.text || '') && /\)\s*$/.test(kids.at(-1).text || '')) kids = [cut(kids[0], /^\s*\(/), ...kids.slice(1, -1), cut(kids.at(-1), /\)\s*$/)].filter((k) => k.text !== '');
    const tree = row(kids);
    const holdsPlaces = (x) => /^m(sub|sup|subsup|over|under)$/.test(x?.type) || (x?.kids || []).some(holdsPlaces);
    return holdsPlaces(tree) ? clarify(interpret(tree)) : null;
  }

  /** Puts numbers that stand beside the lines of a table in a display into these lines; false when they fit none. */
  numberRows(node, tree, numbers) {
    const tableIn = (x) => (!x || x.type === 'mtable' ? x : (x.kids || [x.base]).map(tableIn).find(Boolean));
    const table = numbers.length && tableIn(tree);
    if (!table || table.rows.length < 2) return false;
    const alignments = (n) => n.seq.flatMap((x) => (x.kind === 'A' ? [x] : x.seq ? alignments(x) : []));
    const heights = alignments(node).map((a) => a.seq.filter((x) => x.kind === 'R').map((r) => this.under(r).filter((p) => isText(p) && !p.repeated && p.y !== undefined).map((p) => p.y)).filter((ys) => ys.length))
      .find((rows) => rows.length === table.rows.length);
    if (!heights) return false;
    const at = numbers.map(({ y, size }) => heights.findIndex((ys) => minOf(ys) - 0.3 * size < y && y < maxOf(ys) + 0.3 * size));
    if (at.includes(-1) || new Set(at).size < at.length) return false;
    numbers.forEach(({ text }, i) => { const line = table.rows[at[i]]; line[line.length - 1] = row([...(line.at(-1) ? [line.at(-1)] : []), numbered(text)]); });
    return true;
  }

  isInNice(moment, node) {
    for (let n = this.tree.at[moment]; n && n !== node; n = n.up) if (n.kind === 'V' && IS_NICE.test(n.text)) return true;
    return false;
  }

  /** Whether the author drew something with TikZ in a cell of nicematrix, whose own lines come behind all cells. */
  isDrawnInCell(drawing) {
    if (drawing?.text !== 'tikzpicture') return false;
    for (let n = drawing.up; n && !(n.kind === 'V' && IS_NICE.test(n.text)); n = n.up) if (n.kind === 'A') return true;
    return false;
  }

  /** Rows typed in aligned, split or gathered are lines of a formula, whatever they look like; those of an array or a matrix may be a table. */
  nameLines(tree, node) {
    const typed = [];
    const look = (n, name) => { for (const x of n.seq || []) { if (x.kind === 'A') typed.push({ name, rows: x.seq.filter((r) => r.kind === 'R').length }); look(x, x.kind === 'V' ? x.text : name); } };
    look(node, '');
    if (!typed.some(({ name }) => IS_LINES.test(name))) return;
    const visit = (x) => {
      if (x.type === 'mtable') {
        const at = typed.findIndex(({ rows }) => rows === x.rows.length);
        if (at >= 0 && IS_LINES.test(typed.splice(at, 1)[0].name) && x.rows.length > 1) x.lines = true;
      }
      for (const y of [...(x.kids || []), ...(x.rows || []).flat(), ...['base', 'script', 'low', 'high', 'top', 'bottom', 'to'].map((k) => x[k])]) if (y && typeof y === 'object') visit(y);
    };
    if (tree) visit(tree);
  }

  /** nicematrix draws \\Cdots and its like as lines over empty cells: puts the signs into these, by the source. */
  fillDots(tree, node) {
    const inner = (n) => n.seq.flatMap((x) => (!x.seq ? [] : x.kind === 'V' && IS_NICE.test(x.text) ? [x] : inner(x)));
    const typed = inner(node);
    if (!typed.length) return;
    const made = [];
    const around = new Map();
    const brackets = [];
    const isBlank = (x) => !x || (!x.fence && !wordsIn(x).trim());
    const visit = (x) => { if (!x) return; if (x.type === 'mtable') made.push(x); if (made.length && x.type === 'mrow' && x.kids.some((k) => k?.fence) && x.kids.every((k) => k?.fence || isBlank(k))) brackets.push(x); for (const k of x.kids || []) if (k?.type === 'mtable') around.set(k, x.kids); for (const k of ['base', 'script', 'low', 'high', 'top', 'bottom', 'to']) visit(x[k]); for (const y of x.kids || (x.rows || []).flat()) visit(y); };
    const unwrap = (x, own, table) => {
      x?.kids?.forEach((k, i) => { if (k?.type === 'mrow' && k.kids === own) x.kids[i] = table; });
      for (const k of x?.kids || []) if (k !== table) unwrap(k, own, table);
    };
    // the blanks of [margin] stand round it in a group of its own
    const hoist = (x) => { x?.kids?.forEach((k, i) => { hoist(k); const own = k?.type === 'mrow' ? k.kids.filter((y) => !isBlank(y) || y.type === 'mtable') : []; if (own.length === 1 && own[0].type === 'mtable') x.kids[i] = own[0]; }); };
    hoist(tree);
    visit(tree);
    for (const x of typed) {
      const whole = this.source.between(x.event, this.event(x.to) || x.event).split('\n').map(withoutComment).join('\n');
      const text = whole.replace(/^\}?\s*(\[[^\]]*\]\s*)?/, '').replace(x.text.includes('Array') ? /^\{[^{}]*\}\s*(\[[^\]]*\]\s*)?/ : '', '').replace(/\\CodeAfter[^]*/, '');
      const grid = tables.typedCells(text);
      const DOTS = /^\\(?:([CLVDI])dots(?![A-Za-z])|(H)dotsfor)/;
      // a row of nothing but such dots is empty for TeX: \Vdots & \Ddots & \Vdots
      const isFree = (cell) => !cell || !cell.words.trim() || DOTS.test(cell.words.trim());
      const isEmptyRow = (cells) => cells.every(isFree);
      const isLike = (rows, t) => rows.length === t.rows.length && rows.every((cells, i) => cells.filter((c) => !isFree(c) && !/^\\Block/.test(c.words)).length === t.rows[i].filter((c) => wordsIn(c).trim()).length);
      const table = made.find((t) => isLike(grid, t)) || made.find((t) => t.rows.length === grid.length) || made.find((t) => isLike(grid.filter((cells) => !isEmptyRow(cells)), t));
      if (!table) continue;
      if (table.rows.length < grid.length) {
        // a line stands behind the last of the rows put in before the \hline
        const own = [...grid.keys()].filter((i) => !isEmptyRow(grid[i]));
        const behind = (n) => { let i = own[n]; while (i + 1 < (own[n + 1] ?? grid.length) && !grid[i + 1].hasLine) i++; return grid[i + 1]?.hasLine ? i : own[n]; };
        if (table.rowLines) table.rowLines = table.rowLines.map(behind);
        grid.forEach((cells, i) => { if (isEmptyRow(cells)) table.rows.splice(i, 0, []); });
      }
      // [hvlines] draws one behind each row
      if (table.rowLines && /^[^\\&]*\bhv?lines\b(?!\s*=)/.test(whole)) table.rowLines = grid.slice(1).map((_, i) => i);
      // and so is such a column: a_1 & \Cdots & a_n
      const width = maxOf(grid.map((cells) => cells.length));
      for (let j = 0; j < width && maxOf(table.rows.map((r) => r.length)) < width; j++) if (grid.every((cells) => isFree(cells[j])) && grid.some((cells) => cells[j]?.words.trim())) {
        for (const r of table.rows) if (r.length >= j) r.splice(j, 0, null);
        if (table.columnLines) table.columnLines = table.columnLines.map((n) => (n >= j ? n + 1 : n));
      }
      made.splice(made.indexOf(table), 1);
      grid.forEach((cells, i) => cells.forEach(({ words }, j) => {
        const [, one, many] = DOTS.exec(words) || [];
        const sign = { C: '⋯', L: '…', V: '⋮', D: '⋱', I: '⋰', H: '⋯' }[one || many];
        const row = table.rows[i];
        const isOpen = row && !wordsIn(row[j]).trim();
        if (isOpen) while (row.length <= j) row.push(null);
        if (sign && isOpen) row[j] = { type: 'mo', text: sign };
        // what a \\Block holds is set when the matrix is done
        const beside = /^\\Block/.test(words) && isOpen && around.get(table);
        const at = beside ? beside.findIndex((k, m) => m > beside.indexOf(table) && !k.fence && wordsIn(k).trim()) : -1;
        if (at >= 0) [row[j]] = beside.splice(at, 1);
      }));
      // alone in its group again, it stands between its brackets like any matrix
      const own = around.get(table);
      if (own?.filter((k) => !isBlank(k)).length === 1 && own.includes(table)) unwrap(tree, own, table);
      // the brackets of a \SubMatrix are drawn when the matrix is done: those of all of it go round it
      for (const [, i, j, k, l] of (/\\CodeAfter[^]*/.exec(whole)?.[0] || '').matchAll(SUB_MATRIX)) {
        const pair = brackets.shift();
        const fences = pair?.kids.filter((y) => y?.fence) || [];
        const beside = around.get(table);
        const isAll = i === '1' && j === '1' && [`${table.rows.length}`, 'last'].includes(k) && [`${maxOf(table.rows.map((r) => r.length))}`, 'last'].includes(l);
        if (!isAll || fences.length !== 2 || !beside?.includes(table)) continue;
        beside.splice(beside.indexOf(table), 1, { type: 'mrow', kids: [fences[0], table, fences[1]] });
        pair.kids = [];
      }
    }
  }

  /**
   * The author's commands that stand for each drawing (DrawnCalls), by the
   * event that begins it. Only where the source of a formula or of a line
   * makes as many drawings as stand there; TeX tells no more, and LuaTeX only
   * the line.
   */
  commandsBehind(event) {
    if (this.behind) return this.behind.get(event);
    this.behind = new Map();
    const drawn = [];
    const visit = (n, formula, line) => {
      let now = line;
      for (const x of n.seq) {
        if (!x.seq || x.kind === 'O') continue;
        // what \usebox shows has the place where the box was filled
        if (x.event?.line > 0 && !(x.event.file === now?.file && x.event.line < now.line)) now = { file: x.event.file, line: x.event.line };
        if (x.kind !== 'V' || !DRAWING.test(x.text)) visit(x, formula || ('MQD'.includes(x.kind) ? x : null), now);
        else if (this.under(x).some((p) => p.box || isText(p))) drawn.push({ event: x.event, formula, at: formula ? { file: formula.event.file, line: formula.event.line } : now });
      }
    };
    visit(this.tree.root, null, null);
    if (!drawn.length) return undefined;
    const match = (list, text, place) => {
      const calls = this.calls.in(text.split('\n').map(withoutComment).join('\n'), place);
      const fits = calls?.length === list.length;
      if (fits) list.forEach((x, i) => { this.behind.set(x.event, Object.assign(calls[i], { inFormula: !!x.formula })); });
      return fits;
    };
    const rest = [];
    for (const [formula, list] of Map.groupBy(drawn, (x) => x.formula)) {
      const end = formula && (this.event(formula.to) || formula.event);
      if (!formula || !match(list, this.source.formulaBetween(formula.event, end, formula.kind !== 'D'), { file: formula.event.file, from: formula.event.line, to: end.line })) rest.push(...list);
    }
    const left = new Set(rest);
    for (const list of Map.groupBy(drawn, (x) => `${x.at?.file} ${x.at?.line}`).values()) {
      if (!list.some((x) => left.has(x)) || !list[0].at) continue;
      const { file, line } = list[0].at;
      const to = Math.max(line, ...list.map(({ formula }) => { const end = formula && this.event(formula.to); return end?.file === file ? end.line : 0; }));
      match(list, this.source.lines(file).slice(line, to + 1).join('\n'), { file, from: line, to });
    }
    return this.behind.get(event);
  }

  /** Lists a drawing in a formula, made of `pieces`; returns its words. `isBefore`: the formula is not being read yet, so that those in the drawing can be. */
  tellDrawing(pieces, event, call = null, isBefore = false) {
    const { float } = this;
    this.float = null;
    this.isDrawnInFormula = true;
    const [figure] = this.picture(pieces, call, call ? 'includegraphics' : 'drawing', event);
    this.isDrawnInFormula = false;
    this.float = float;
    if (!figure) return '';
    // an arrow or a coloured mark beside words has its name
    if (figure.role === 'Span') return figure.alt;
    this.inFormulas.push(figure);
    const by = (figure.picture.commands || []).find((c) => this.calls.isName(c));
    const name = by && this.calls.wordsOf(by.name);
    if (figure.described || figure.sign) return figure.described || figure.sign;
    const words = isBefore && !call && pieces.some((p) => isText(p) && p.text) ? wordsOfDrawing(pieces, this) : '';
    if (name) {
      // a sign has lines, which nobody has to be told each time
      const labels = words.replace(/(?:^|; )the lines(?: and arrows)? are not told$/, '').replace(/(?<=; not told: )lines(?: and arrows)?, /, '');
      if (!labels) return `drawing: ${name}`;
      // \\ineminus is no word; but of two such signs with the same labels it tells which is which
      this.signsTold ??= new Map();
      if (!this.signsTold.has(labels)) this.signsTold.set(labels, by.name);
      const isTold = this.signsTold.get(labels) !== by.name || name.split(' ').some((part) => part.length > 3 && this.source.words().has(part.toLowerCase()));
      return `drawing${isTold ? `: ${name},` : ''} with ${labels}; end drawing`;
    }
    return words ? `${NOT_DESCRIBED}, with ${words}; end drawing` : NOT_DESCRIBED;
  }

  /** Puts "restricted to" where a formula has two rules that make a corner, one behind the other in its lists; `own` gets them. */
  sayCorners(node, pieces, own) {
    if (!node.list) return;
    const rules = pieces.filter((p) => p.kind === 'R' && p.box);
    const corners = rules.flatMap((p, i) => (rules[i + 1] && isCorner([p, rules[i + 1]]) ? [[p, rules[i + 1]]] : []));
    if (!corners.length) return;
    const holdsChars = (x) => charsIn(x) > 0;
    const rulesIn = (x) => (!x || typeof x !== 'object' ? 0 : x.t === 'rule' ? 1 : Object.values(x).reduce((n, y) => n + rulesIn(y), 0));
    const found = [];
    const visit = (list) => {
      for (let i = 0; i < list.length; i++) {
        const x = list[i];
        if (x.t === 'ord' || x.t === 'bin' || x.t === 'rel') {
          const isBare = !x.u && !x.b && !holdsChars(x);
          if (isBare && rulesIn(x) === 2) { found.push([list, i, 1]); continue; }
          const next = list[i + 1];
          if (isBare && rulesIn(x) === 1 && next?.t === x.t && !next.u && !next.b && !holdsChars(next) && rulesIn(next) === 1) { found.push([list, i, 2]); i++; continue; }
        }
        for (const f of [x.n, x.u, x.b, x.d, x.g]) if (f?.m) visit(f.m);
      }
    };
    visit(node.list);
    if (found.length !== corners.length) return;
    for (const [list, i, n] of found.reverse()) list.splice(i, n, { t: 'said', tree: { ...RESTRICTED } });
    for (const p of corners.flat()) own.add(p);
  }

  /** Puts the words of the drawings in a formula where their boxes stand in its lists; returns their pieces. */
  sayDrawings(node, pieces) {
    const own = new Set(this.xySaid);
    this.xySaid = null;
    this.sayCorners(node, pieces, own);
    const chars = pieces.filter((p) => isText(p) && p.px !== undefined);
    const size = chars[0]?.size || 10;
    const outermost = (moment) => {
      let found = null;
      for (let n = this.tree.at[moment]; n && n !== node; n = n.up) if (n.kind === 'V' && DRAWING.test(n.text)) found = n;
      return found;
    };
    const told = new Map();
    /** { words } of the drawing a moment belongs to; none for a frame around letters or a stroke through them. */
    const drawingAt = (moment) => {
      const around = outermost(moment);
      const mine = around ? this.under(around) : this.made(moment);
      if (around && (around.from < node.from || around.from > (node.to ?? Infinity))) this.copied.add(around.event);
      const drawn = mine.filter((p) => p.kind === 'W' && p.box);
      // what a clipped picture holds has its place in that picture, not on the page
      const onPage = drawn.filter((p) => p.stream?.page);
      const lines = onPage.length ? onPage : drawn;
      const key = around || lines[0];
      if (!key || told.has(key)) return told.get(key);
      // the lines of nicematrix between and over its cells
      if (!mine.some((p) => isImage(p) || (isText(p) && p.text)) && this.isInNice(moment, node) && !this.isDrawnInCell(around)) { told.set(key, null); for (const p of mine) own.add(p); return null; }
      const reaction = around && this.drawnInReaction(around);
      if (reaction) { for (const p of reaction.pieces) own.add(p); told.set(key, { words: reaction.tree }); return told.get(key); }
      // of a gate and its mirror image with a 1 in each, "1 equals 1" would be told
      const hasOwn = !!around && around.text !== 'tcb@drawing' && !this.isFrameOfBox(around) && hasLinesOfItsOwn(mine);
      if (around && !hasOwn && this.isFramedWord(around, mine)) {
        const sign = circledIn(mine, this.record.fonts);
        if (sign) for (const p of mine) own.add(p);
        else if (mine.some((p) => p.box || STROKES.test(this.record.fonts[p.font]))) this.framed = true;
        told.set(key, sign ? { words: sign } : null);
        return told.get(key);
      }
      const arrow = around && this.arrowDrawn(around, mine);
      if (arrow) { for (const p of mine) own.add(p); this.noteDrawn(around.event); told.set(key, { words: arrow }); return told.get(key); }
      if (around && !(hasOwn && this.isFramedWord(around, mine)) && this.isSign(around, mine)) {
        const drawn = lines.length > 0 && { words: SIGN_WITH, holds: true, isList: mine.some((p) => isText(p) && /,/.test(p.text || '')) };
        if (drawn) { for (const p of mine) if (!isText(p)) own.add(p); this.noteDrawn(around.event); }
        told.set(key, drawn || null);
        return drawn || null;
      }
      const [x0, y0, x1, y1] = boxAround(lines.map((p) => p.box));
      // the pieces of a large bracket hang from their line: the one of the row below is not on the picture
      const hangs = (p) => /^[\u239b-\u23ae]$/.test(p.text);
      const isOver = (p) => p.stream === lines[0].stream && !(around && mine.includes(p)) && (p.px + p.px2) / 2 > x0 && (p.px + p.px2) / 2 < x1 && p.py + (hangs(p) ? 0 : p.size / 2) > y0 && p.py - (hangs(p) ? p.size : 0) < y1;
      let drawing;
      // a picture that was put in is no frame, though the sign before it may stand on its white edge
      const image = lines.find(isImage);
      // letters at places of their own are no product, though no line is drawn; the cells of a matrix are read as one
      const areApart = !!around && !lines.length && !mine.some((p) => { for (let n = this.tree.at[p.moment]; n && n !== around; n = n.up) if (n.kind === 'A') return true; return false; }) && wordsApart(mine, this).length > 1;
      if (image || areApart || (isDrawn(lines, size) && !chars.some(isOver))) {
        const words = (around?.text.startsWith('tikzcd') && this.diagram(around)) || this.tellDrawing(mine, around?.event || node.event, image && !around ? this.pictures.findLast((g) => g.moment <= image.moment)?.event : null, true);
        for (const p of mine) own.add(p);
        // a short line drawn into the sign behind it makes a sign of its own of it: a second arm of ∨
        const isIntoNext = words === NOT_DESCRIBED && !image && !mine.some((p) => isText(p) && p.text) && y1 - y0 < 1.3 * size && x1 - x0 < size
          && chars.some((p) => p.stream === lines[0].stream && p.px > x0 && p.px < x1 && p.px2 > x1 && Math.abs(p.py + p.size / 3 - (y0 + y1) / 2) < p.size / 2 && !/[\p{L}\p{N}]/u.test(p.text));
        if (isIntoNext) { this.inFormulas.pop(); this.noteDrawn(around?.event || node.event); }
        const isRestricted = words === NOT_DESCRIBED && !image && !mine.some((p) => isText(p) && p.text) && isCorner(mine);
        if (isRestricted) { this.inFormulas.pop(); this.noteDrawn(around?.event || node.event); }
        drawing = { words: isIntoNext ? 'stroked' : isRestricted ? RESTRICTED : words };
      }
      told.set(key, drawing);
      return drawing;
    };
    const momentsIn = (list) => list.flatMap((x) => (x.t === 'lit' ? [x.n] : x.l ? momentsIn(x.l) : []));
    /** Whether a box holds formulas or characters that are not the drawing's: other cells of its row. */
    const holdsMore = (list, drawing) => {
      let chars = this.under(drawing).filter(isText).length;
      const isOther = (x) => (x.t === '$' ? outermost(x.n) !== drawing : x.c !== undefined ? --chars < 0 : !!x.l && x.l.some(isOther));
      return list.some(isOther);
    };
    /** The drawing a box shows, if nothing else is in it. */
    const shownBy = (list) => {
      const moments = momentsIn(list);
      if (!moments.length) return null;
      const inner = list.filter((x) => !SPACING.has(x.t));
      const around = new Set(moments.map(outermost));
      const isWhole = around.size === 1 && !around.has(null) && inner.length > 1 && inner.every((x) => x.l) && !holdsMore(list, [...around][0]);
      return (isWhole ? moments : list.filter((x) => x.t === 'lit').map((x) => x.n)).map(drawingAt).find(Boolean) || null;
    };
    const said = new Set();
    const visited = new Set();
    // the lines of LaTeX's picture are characters and rules in a box, which is known by what is in it
    const circles = [];
    const pictures = (n) => {
      for (const x of n.seq) {
        if (!x.seq) continue;
        if (x.kind !== 'V' || !/^picture\*?$/.test(x.text)) { pictures(x); continue; }
        const mine = this.under(x);
        if (!mine.some((p) => isText(p) && p.text)) continue;
        const sign = this.isFramedWord(x, mine) && circledIn(mine, this.record.fonts);
        if (sign) circles.push({ sign, mine, codes: mine.filter((p) => p.kind === 'G').map((p) => p.code).join() });
        else if (mine.some((p) => p.box || STROKES.test(this.record.fonts[p.font]))) this.framed = true;
      }
    };
    pictures(node);
    const codesIn = (list) => list.flatMap((x) => (x.c !== undefined ? [x.c] : x.l ? codesIn(x.l) : []));
    /** The items that stand for a box: the words of its drawing, once; null for a box that is none. */
    const wordsFor = (list) => {
      const codes = circles.length && codesIn(list).join();
      const i = codes ? circles.findIndex((x) => x.codes === codes) : -1;
      if (i >= 0) {
        const [{ sign, mine: pieces }] = circles.splice(i, 1);
        for (const p of pieces) own.add(p);
        return [{ t: 'said', text: ` ${sign} ` }];
      }
      const drawing = shownBy(list);
      if (!drawing) return null;
      const isFirst = !said.has(drawing) && drawing.words;
      said.add(drawing);
      // its commas would be those of the list it stands in
      if (drawing.holds) return isFirst ? [{ t: 'said', text: ` ${drawing.words} ` }, ...list, ...(drawing.isList ? [{ t: 'said', text: ' end drawing ' }] : [])] : null;
      return isFirst ? [drawing.words.type ? { t: 'said', tree: drawing.words } : ARROW.test(drawing.words) ? { t: 'said', sign: drawing.words } : { t: 'said', text: ` ${drawing.words} ` }] : [];
    };
    const visit = (list) => {
      visited.add(list);
      // of a formula in a box its own list is read (nestedFormula): words put between its signs would be lost
      let isInFormula = false;
      for (const x of list.splice(0)) {
        const inner = x.t === '$' && this.listAt(x.n);
        if (inner && !visited.has(inner)) visit(inner);
        if (x.t === '$') isInFormula = x.s % 2 === 0 && !!inner;
        if (isInFormula) { list.push(x); continue; }
        if (x.t === 'lit') continue;
        const words = (x.t === 'hb' || x.t === 'vb') && wordsFor(x.l);
        if (words) { append(list, words); continue; }
        list.push(x);
        if (x.l) visit(x.l);
        for (const f of [x.n, x.u, x.b, x.d, x.g]) {
          if (f?.m) visit(f.m);
          if (f?.x) { const inside = wordsFor(f.x); if (inside) f.x = inside; else visit(f.x); }
        }
      }
    };
    const all = (n) => { if (n.list && !visited.has(n.list)) visit(n.list); for (const x of n.seq) if (typeof x === 'object' && x.kind !== 'X') all(x); };
    // align sets its lines once more before, to measure them: a circle belongs to those on the page
    if (circles.length) all(this.alignmentOf(node) || node);
    if (this.record.literals || circles.length) all(node);
    // a circle that no box of the lists is
    if (circles.length) this.framed = true;
    // drawings of characters and rules
    const left = [];
    const find = (n) => { for (const x of n.seq) if (x.seq) { if (x.kind === 'V' && DRAWING.test(x.text)) { if (!told.has(x)) left.push(x); } else find(x); } };
    find(node);
    this.math.sayDrawing = (rules) => {
      const drawing = rules ? null : left.shift();
      const mine = rules || (drawing ? this.under(drawing) : []);
      if (!mine.length) return '';
      for (const p of mine) own.add(p);
      return this.tellDrawing(mine, drawing?.event || node.event);
    };
    return own;
  }

  /** What a formula shows beside its characters: whether something is drawn, and the rules that no fraction, root, bar or frame explains. */
  shownIn(node, pieces) {
    const size = pieces.find((p) => p.kind === 'G')?.size || 10;
    const lines = isDrawn(pieces, size) || pieces.some((p) => p.kind === 'G' && STROKES.test(this.record.fonts[p.font]));
    const sides = ({ box }) => [box[2] - box[0], box[3] - box[1]].sort((a, b) => a - b);
    // the ground of a \colorbox lies behind what it holds
    const isGround = ({ box, stream }) => pieces.some((p) => p.kind === 'G' && p.stream === stream && p.px > box[0] && p.px2 < box[2] && p.py > box[1] && p.py + 0.4 * p.size < box[3]);
    const formulas = this.record.formulas.slice(node.from, (node.to ?? node.from) + 1);
    // a rule between two letters of a line, where the formula has one for a sign
    const holds = (x, is) => !!x && typeof x === 'object' && (is(x) || Object.values(x).some((y) => holds(y, is)));
    const inOrder = pieces.filter((p) => p.kind === 'G' || (p.kind === 'R' && p.box)).sort((a, b) => a.order - b.order);
    const isSign = (p, i) => {
      const [before, after] = [inOrder[i - 1], inOrder[i + 1]];
      return p.kind === 'R' && before?.kind === 'G' && after?.kind === 'G' && before.stream === p.stream && after.stream === p.stream && before.px2 < p.box[0] + 0.1 * before.size && after.px > p.box[2] - 0.1 * after.size && p.box[1] > before.py - (sides(p)[1] < 2 ? 0.1 : 0) && p.box[1] < before.py + 0.5 * before.size;
    };
    const isDot = (p) => sides(p)[1] < 2 && sides(p)[0] > 0.8 * sides(p)[1];
    const signs = formulas.some((x) => holds(x, drawsSign)) ? inOrder.filter(isSign) : formulas.some((x) => holds(x, drawsDot)) ? inOrder.filter((p, i) => isSign(p, i) && isDot(p)) : [];
    // the thin upright rule an index begins with; a strut of no width is not drawn
    const isBarBelow = ({ kind, box }, i) => kind === 'R' && !!box && box[2] - box[0] < 1.5 && box[3] - box[1] > 0.4 * size && inOrder[i - 1]?.kind === 'G' && inOrder[i + 1]?.kind === 'G' && inOrder[i - 1].px2 < box[2] && inOrder[i + 1].px > box[0];
    const hasBarBelow = formulas.some((x) => holds(x, drawsBarBelow)) && inOrder.some(isBarBelow);
    // the joints of a brace are smaller
    const seen = pieces.filter((p) => p.kind === 'R' && p.box && !signs.includes(p) && !isGround(p) && (sides(p)[1] > 0.4 * size || sides(p)[0] > 0.25 * size)).sort((a, b) => sides(b)[0] - sides(a)[0]);
    // a bar set before its letter: where one line is not above the letter behind it, none is taken for such a bar
    const before = inOrder.flatMap((p, i) => { const g = inOrder[i + 1]; return p.kind === 'R' && g?.kind === 'G' && g.stream === p.stream && g.px < p.box[2] && g.px2 > p.box[0] ? [{ p, isAbove: p.box[1] > g.py + 0.3 * g.size && p.box[1] < g.py + 1.5 * g.size }] : []; });
    const bars = before.every((x) => x.isAbove) ? before.map((x) => x.p) : [];
    // a glyph that ends to the left of where it begins is turned over
    const arrows = pieces.filter((p) => p.kind === 'G' && /^[→⟶\u20d7]$/.test(p.text || '') && p.px !== undefined);
    const isTurned = arrows.length > 0 && arrows.every((p) => p.px2 < p.px);
    if (!seen.length) return { lines, rules: [], signs, bars, isTurned, hasBarBelow };
    let known = 0;
    let alone = 0;
    const visit = (x) => {
      if (!x || typeof x !== 'object') return;
      if (/^(frac|rad|over|under)$/.test(x.t) && x.s !== null) known++;
      if (x.x) { const json = JSON.stringify(x.x); const rules = (json.match(/"t":"rule"/g) || []).length; if (json.includes('"c":')) known += rules; else alone += rules; return; }
      for (const y of Object.values(x)) visit(y);
    };
    visit(formulas);
    const rules = seen.slice(0, Math.max(0, seen.length - known));
    // one more than is seen is a strut, and nobody can say which
    return { lines, rules: rules.length < alone ? [] : rules.map((p) => ({ piece: p, box: p.box, size })), signs, bars, isTurned, hasBarBelow };
  }

  /**
   * Tells the author of drawings kept in a box and shown by \\copy or \\box
   * instead of \\usebox: they are read where the box was filled, or not at all.
   * One shows in a formula it was not made in (sayDrawings), was made before
   * the document began, or stands right behind words that are younger.
   */
  noteCopied() {
    const { pieces } = this.placed;
    const isBehindYounger = (p, x) => {
      let k = p.order - 1;
      while (pieces[k]?.stream === p.stream && !isText(pieces[k])) k--;
      const word = pieces[k];
      return word?.stream === p.stream && word.moment > (x.to ?? x.from) && word.py < p.box[3] && word.py + word.size > p.box[1] && p.box[0] - word.px2 > -1 && p.box[0] - word.px2 < 2 * word.size;
    };
    const visit = (n, isBefore) => {
      for (const x of n.seq) {
        if (!x.seq || 'IO'.includes(x.kind)) continue;
        if (isDocument(x)) { visit(x, false); isBefore = false; continue; }
        if (x.kind === 'V' && DRAWING.test(x.text)) {
          const own = this.under(x);
          const shown = own.filter((p) => p.box && p.stream?.page);
          if (shown.length && !own.some(isText) && (isBefore || shown.some((p) => isBehindYounger(p, x)))) this.copied.add(x.event);
        } else if (!'MQD'.includes(x.kind)) visit(x, isBefore);
      }
    };
    visit(this.tree.root, true);
    const [event] = this.copied;
    if (event) this.notes.push({ kind: 'copied', event, text: `${this.copied.size === 1 ? 'A drawing is' : `${this.copied.size} drawings are`} kept in a box and shown by \\copy or \\box, so a screen reader may miss ${this.copied.size === 1 ? 'it' : 'them'} there or say ${this.copied.size === 1 ? 'it' : 'them'} at another place. Show the box by \\usebox` });
  }

  /** Says, once for the document, that a drawing is lost to those who listen. */
  noteDrawn(event) {
    this.lost ??= { kind: 'drawing', count: 0, event };
    if (!this.lost.count++) this.notes.push(this.lost);
    this.lost.text = `${this.lost.count === 1 ? 'A drawing in the text or a formula has' : `${this.lost.count} drawings in the text or in formulas have`} no words: a screen reader says at most ${this.lost.count === 1 ? 'its' : 'their'} letters`;
  }

  isInAlgorithm(node) {
    for (let n = node; n; n = n.up) if (n.kind === 'V' && /^algo/i.test(n.text)) return true;
    return false;
  }

  /** Whether the page has made a character and not the text: the number of a line, by package lineno. */
  isAside({ moment }) { const at = this.tree.at[moment]; return !!at && ((at.kind === 'V' && at.text.startsWith('internallinenumbers')) || inOutput(at)); }

  /** The next pieces behind one, without the numbers of lines among them. */
  piecesBehind(piece, count) {
    const out = [];
    for (let i = piece.order + 1; i < this.placed.pieces.length && i <= piece.order + 2 * count && out.length < count; i++) if (!this.isAside(this.placed.pieces[i])) out.push(this.placed.pieces[i]);
    return out;
  }

  /** The ∼ a formula consists of or ends with where a number is typed behind it: $\sim$5 mg, $T\sim$ 100 K. */
  isBeforeNumber(tree, pieces) {
    const sign = tree?.type === 'mrow' && !tree.fenced ? tree.kids.findLast((k) => k.type !== 'mspace') : tree;
    if (sign?.type !== 'mo' || sign.text !== '∼') return null;
    const last = pieces.findLast(isText);
    const from = last ? this.piecesBehind(last, 7).find((p) => p.follows === last || (p.follows && this.isAside(p.follows))) : null;
    if (!from) return null;
    // its first sign alone may be the s of "suffices"
    return /^\d/.test(from.text) || (sign === tree && ABOUT.test(wordsOf([from, ...this.piecesBehind(from, 11)].filter(isText)).trim())) ? sign : null;
  }

  /** What a sign looks like that the text names a form by, $\\cup$-shaped: a letter; null for others. */
  formOf(tree, pieces) {
    const sign = tree?.type === 'mrow' && tree.kids.length === 1 ? tree.kids[0] : tree;
    const form = sign?.type === 'mo' && { '∪': 'U', '∩': 'U', '∨': 'V', '∧': 'V', '⊂': 'C', '⊥': 'T', '⊤': 'T' }[sign.text];
    const last = form && pieces.findLast(isText);
    return last && (/^[∪∩]$/.test(sign.text) ? /^\s*(?:[-\u2010]\s*)?(?:shaped?|forms?|curves?)(?!\p{L})/iu : /^\s*(?:[-\u2010]\s*)?shaped?(?!\p{L})/iu).test(wordsOf(this.piecesBehind(last, 9).filter((p) => isText(p) && this.isBeside(p, last)))) ? { text: form, ...({ '∩': { said: 'inverted capital U' }, '∧': { said: 'inverted capital V' }, '⊥': { said: 'inverted capital T' } }[sign.text]) } : null;
  }

  /** Whether two quantities are named side by side and none is taken from the other: the $x-y$ plane, the $M-\\sigma$ relation. */
  isPairOfAxes(tree, pieces) {
    const stem = (x) => (/^m(sub|sup|subsup|over)$/.test(x?.type) ? stem(x.base) : x);
    const kids = tree?.type === 'mrow' ? tree.kids.filter((k) => k.type !== 'mspace') : [];
    const isMinus = (k) => k.type === 'mo' && k.text === '−';
    // x, M_1 or log L
    const isAxis = (k, i) => /^m(i|text)$/.test(stem(k)?.type) && (!i || isMinus(kids[i - 1]) || !!kids[i - 1].operator);
    if (kids.length > 11 || !kids.some(isMinus) || !kids.every((k, i) => (isMinus(k) ? i > 0 && i < kids.length - 1 && !isMinus(kids[i - 1]) : isAxis(k, i)))) return false;
    const last = pieces.findLast(isText);
    const next = last ? wordsOf(this.piecesBehind(last, 29).filter((p) => isText(p) && this.isBeside(p, last))) : '';
    return /^\s*\)?[-\u2010]?\s*(parameter |phase |colou?r )?(planes?|diagrams?|space|relations?|relationships?|correlations?|area|plots?|curves?|axes|trends?|regimes?|behaviou?r)(?!\p{L})/iu.test(next);
  }

  /** Whether two characters stand in one cell or paragraph: the 2% of the cell before is no end of a range. */
  isBeside(p, q) {
    const [a, b] = [p, q].map(({ moment }) => { let n = this.tree.at[moment]; while (n && !'CPI'.includes(n.kind)) n = n.up; return n; });
    return a === b;
  }

  /** Whether a minus alone stands between two values in a line of the text, with blanks around it: 5 GeV $-$ 10 TeV. */
  isBetweenValues(tree, pieces) {
    const sign = tree?.type === 'mrow' && tree.kids.length === 1 ? tree.kids[0] : tree;
    if (sign?.type !== 'mo' || sign.text !== '−') return false;
    const [first, last] = [pieces.find(isText), pieces.findLast(isText)];
    const next = last && this.piecesBehind(last, 7).find(isText);
    // a sign that stands close to its number is that of the number
    if (!first || !next || first.newline || next.newline || !!first.space !== !!next.space) return false;
    const around = (from, to) => wordsOf(this.placed.pieces.slice(Math.max(0, from), to).filter((p) => isText(p) && this.isBeside(p, first)));
    if (!first.space) {
      // 0.75$-$5.00 and D1$-$D4, but not the declination of J0003$-$1631, nor of a name over two lines, 2981$-$2310077
      const [, letter, low] = /(?<![\p{L}\d.,−–-])([A-Z]?)(\d[\d.]*)$/u.exec(around(first.order - 14, first.order)) || [];
      const [, other, high] = /^([A-Z]?)(\d+(?:\.\d+)?)(?!\d|[−–-])/u.exec(around(last.order + 1, last.order + 14)) || [];
      return letter !== undefined && letter === other && Number(low) < Number(high) && (!letter || low.length + high.length < 5) && !(/^\d{6,}$/.test(high) && low.length < high.length);
    }
    const from = /(?<![\p{L}\d.])(\d[\d.,]*)\s?([\p{L}%°]{1,4})\s*$/u.exec(around(first.order - 14, first.order));
    const to = /^\s*(\d[\d.,]*)\s?([\p{L}%°]+)/u.exec(around(last.order + 1, last.order + 14));
    // 9 kg - 4 kg is reckoned
    return !!from && !!to && !(from[2] === to[2] && parseFloat(from[1].replace(/,/g, '')) >= parseFloat(to[1].replace(/,/g, '')));
  }

  /** Whether a formula is the letter of a unit behind a number of the text, as \\SI{1.2}{T} has it: "capital T" would be a quantity. */
  isUnitOfText(tree, pieces) {
    const x = tree?.type === 'mrow' && tree.kids.length === 1 ? tree.kids[0] : tree;
    if (x?.type !== 'mi' || !x.upright || !/^[AFGHJKLNTVW]$/.test(x.text)) return false;
    const first = pieces.find(isText);
    const last = first && this.placed.pieces[first.order - 1];
    return !!last && isText(last) && /^\d$/.test(last.text) && this.isBeside(last, first);
  }

  /** Whether a formula is no more than a comma, or an upright letter with which a word of the text begins. */
  isOfText(tree, pieces) {
    const x = tree?.type === 'mrow' && tree.kids.length === 1 ? tree.kids[0] : tree;
    if (x?.type === 'mo' && x.text === ',') return true;
    // Gel$'$fand: the prime stands for the soft sign, which others write as an apostrophe
    const sign = x?.type === 'msup' && x.base?.type === 'mrow' && !x.base.kids.length ? x.script : x;
    if (sign?.type === 'mo' && sign.text === '′') {
      const own = pieces.filter(isText);
      const [last, next] = own.length === 1 ? [this.placed.pieces[own[0].order - 1], this.placed.pieces[own[0].order + 1]] : [];
      if (![last, next].every((p) => p && isText(p) && p.stream === own[0].stream) || own[0].space || next.space || next.newline || !/\p{Ll}$/u.test(last.text) || !/^\p{Ll}/u.test(next.text)) return false;
      Object.assign(own[0], { text: '’', reads: { text: '’' } });
      return true;
    }
    // J$\ddot{o}$rgensen: the accent a word of the text carries was typed in a formula
    const under = x?.base?.type === 'mrow' && x.base.kids.length === 1 ? x.base.kids[0] : x?.base; // \check{\text{c}}
    const accented = x?.type === 'mover' && x.accent && (under?.type === 'mi' || (under?.type === 'mtext' && /^\p{L}$/u.test(under.text))) ? accentedLetter(x.script?.text === '^' ? 'ˆ' : x.script?.text, under.text.normalize('NFKC')) : '';
    if (accented) {
      const own = pieces.filter(isText).sort((p, q) => p.order - q.order);
      const at = (n) => { const q = this.placed.pieces[n]; return q && isText(q) && q.stream === own[0].stream && /\p{L}$/u.test(q.text) ? q : null; };
      const [last, next] = own.length === 2 ? [at(own[0].order - 1), at(own[1].order + 1)] : [];
      if (!last || !next || own[0].space || own[0].newline || next.space || next.newline) return false;
      const reads = { text: accented };
      Object.assign(own[0], { text: accented, reads });
      Object.assign(own[1], { text: '', space: false, reads });
      return true;
    }
    // Miller typed Mille$\mathrm{r}^*$: the end of the name with its mark
    const isMarked = x?.type === 'msup' && x.base?.type === 'mi' && x.base.upright && /^\p{Ll}$/u.test(x.base.text) && x.script?.type === 'mo' && /^[*∗†‡§]$/.test(x.script.text);
    if (isMarked) {
      const first = pieces.find(isText);
      const before = first && this.placed.pieces.slice(Math.max(0, first.order - 3), first.order).findLast(isText);
      return !!before && before.stream === first.stream && !first.space && !first.newline && /\p{L}$/u.test(before.text) && first.x - before.x2 < 0.1 * first.size;
    }
    if (x?.type !== 'mi' || !x.upright || !/^[a-z]$/.test(x.text)) return false;
    const last = pieces.findLast(isText);
    const next = last && this.placed.pieces[last.order + 1];
    return !!next && isText(next) && next.stream === last.stream && !next.space && !next.newline && next.moment !== last.moment && /^\p{Ll}/u.test(next.text) && next.x - last.x2 < 0.1 * last.size;
  }

  /** Whether a number stands right before ∼ as well, 200∼800 or 24h∼72h: then it is a range. */
  isRange(pieces, event) {
    // 1k$~\sim$2k: the gap before the sign is one of the formula, and the number stands right before it
    const isTied = /[\d%]\p{L}{0,3}(?:\$|\\\()\s*(?:~|\\[ ,;:]|\\sim)*\s*$/u.test(this.source.before(event, 30));
    const first = pieces.find(isText);
    if (!first) return false;
    let p = first;
    let text = '';
    for (let i = 0; i < 12 && p.follows && p.follows.stream === first.stream && this.isBeside(p.follows, first); i++) {
      const { follows } = p;
      if (p.space && (text || !isTied) && (text || !this.placed.pieces[pieces.findLast(isText).order + 1]?.space)) break;
      text = follows.text + text;
      p = follows;
    }
    return /^[^\p{L}\d]?\d[\d.,]*(?:%|°|\p{L}{1,3})?$/u.test(text);
  }

  /** The formulas and words in a node, one after the other. */
  partsOfFormula(node) {
    const kids = [];
    const visit = (n) => {
      for (const x of n.seq) {
        if (typeof x === 'number') {
          const text = wordsOf(this.made(x));
          if (text) kids.push({ type: 'mtext', text });
        } else if (x.kind === 'M' && x.list) {
          // set only to be measured, as the letter under \hat is; one that holds others has its signs in those
          if (!this.under(x).length && !JSON.stringify(x.list).includes('"$"')) continue;
          this.math.display = false;
          const list = this.math.list(x.list);
          if (list.length) kids.push(row(list));
        } else if (!'AXO'.includes(x.kind)) visit(x);
      }
    };
    visit(node);
    return kids;
  }

  /** The formulas of an alignment (align, gather, …), a row each. */
  alignedFormula(alignment, isTyped) {
    const rows = [];
    for (const r of alignment.seq) {
      if (r.kind !== 'R') continue;
      const cells = r.seq.filter((x) => x.kind === 'C').map((cell, i, all) => {
        const number = wordsOf(this.under(cell));
        // (C2) &= …: a term of that name
        const isTerm = !!all[i + 1] && /^\s*[=<>≤≥⩽⩾≈≡∼≲≳≪≫]/.test(wordsOf(this.under(all[i + 1])));
        if (NUMBER.test(number) && !isTerm) return isTyped(number) ? { type: 'mtext', text: ` ${number}`, isTyped: true } : numbered(number);
        const kids = this.partsOfFormula(cell);
        return kids.length ? { type: 'mrow', kids } : null;
      });
      while (cells.length && !cells[cells.length - 1]) cells.pop();
      if (cells.length) rows.push(cells);
    }
    if (!rows.length) return null;
    // a &= b & c &= d: two equations with a gap between them
    return rows.length === 1 ? { type: 'mrow', kids: rows[0].flatMap((x, i) => [...(startsFormula(rows[0], i) ? [{ type: 'mspace' }] : []), ...(x ? [x] : [])]) } : { type: 'mtable', rows, lines: true };
  }
}

/** One case typed over two lines: a bracket opened by \left in the first closes in the next, and no condition stands behind the first. */
function joinCases(x) {
  if (!x || typeof x !== 'object' || isLeaf(x.type)) return;
  for (const y of [...(x.kids || []), ...(x.rows || []).flat(), x.base, x.script, x.top, x.bottom]) joinCases(y);
  const [brace, table] = x.fenced ? x.kids : [];
  if (brace?.text !== '{' || table?.type !== 'mtable') return;
  const isBlank = (k) => !k || k.type === 'mspace' || (k.type === 'mrow' && k.kids.every(isBlank));
  const ends = (k, at) => (isBlank(k) ? null : k.type === 'mrow' ? ends(k.kids.filter((y) => !isBlank(y)).at(at), at) : k);
  const lastGroup = (k) => (k?.type !== 'mrow' || k.fenced ? k : lastGroup(k.kids.findLast((y) => !isBlank(y))));
  const isLeftOpen = (k) => { const group = lastGroup(k); return !!group?.fenced && !!group.kids[0]?.fence && !ends(group, -1)?.fence; };
  table.rows = table.rows.reduce((rows, r) => {
    const last = rows.at(-1);
    if (last && isLeftOpen(last[0]) && last.slice(1).every(isBlank)) rows[rows.length - 1] = [{ type: 'mrow', kids: [last[0], r[0]] }, ...r.slice(1)]; else rows.push(r);
    return rows;
  }, []);
}

/** \Vectorstack{p q r} is set from below, each entry in the box with those under it: the columns it means; `lengths`: how many entries each has. */
function columnsFromBelow(tree, lengths) {
  const isBlank = (k) => k?.type === 'mtext' && !k.text.trim();
  const entries = (x) => x.kids.filter((k) => !isBlank(k)).flatMap((k, i, all) => (k.type === 'mrow' && i === all.length - 1 && isBlank(k.kids[0]) ? entries(k) : [k]));
  const visit = (x) => {
    if (!x || !lengths.length) return;
    if (x.type === 'mrow' && isBlank(x.kids[0])) {
      const found = entries(x);
      if (found.length === lengths[0]) { lengths.shift(); Object.assign(x, { type: 'mtable', rows: found.reverse().map((k) => [k]) }); delete x.kids; return; }
    }
    for (const y of [...(x.kids || []), ...(x.rows || []).flat(), x.base, x.script]) visit(y);
  };
  visit(tree);
}

/** blkarray sets the brackets of a block, and the words at its right one, before its rows: those are read between them. */
function fencesAround(x) {
  if (!x) return;
  for (const y of [...(x.kids || []), ...(x.rows || []).flat(), x.base, x.script]) fencesAround(y);
  const at = x.type === 'mrow' ? x.kids.findIndex((k) => k?.type === 'mtable') : -1;
  if (at < 1 || !x.kids.slice(0, at).some((k) => k.fence || k.kids?.[0]?.fence)) return;
  const before = x.kids.slice(0, at).flatMap((k) => (k.type === 'mrow' ? k.kids : [k]));
  let k = before.findIndex((y, i) => y.fence && (/^[)\]}⟩⌉⌋]$/.test(y.text) || (i > 0 && y.text === before[0].text)));
  if (k < 0) k = at;
  x.kids = [...before.slice(0, k), x.kids[at], ...before.slice(k), ...x.kids.slice(at + 1)];
}

/** Whether a heading holds other words than its argument: TeX was reading there for another reason. */
function isAnothers({ heading, kids }) {
  const argument = asTypeset(heading.args?.braces[0] || '');
  const want = letters(plain(utf8(argument)));
  const have = letters(kids.map(textOf).join(' '));
  if (want.length <= 5 || have.length <= 3 || /[$]|\\/.test(argument.slice(0, 12))) return false;
  // the number a class sets before the words: Appendix A.
  if (have.length < 30 && piecesOf({ kids }).filter(isText).every((p) => p.moment === heading.moment)) return false;
  return !have.includes(want.slice(0, 5)) && !want.includes(have.slice(0, 5));
}

/** A paragraph parted before each character at the begin of a line for which `begins(it, the one before)`. */
function partAtLines({ kids }, begins) {
  const parts = [[]];
  let last = null;
  for (const x of kids) {
    let from = 0;
    (x.pieces || [firstText(x)]).forEach((p, i) => {
      if (!p || !isText(p)) return;
      if (last && p.newline && begins(p, last)) {
        if (x.pieces && i > from) parts.at(-1).push(leaf(x.pieces.slice(from, i)));
        from = i;
        parts.push([]);
      }
      last = p;
    });
    parts.at(-1).push(x.pieces ? leaf(x.pieces.slice(from)) : x);
  }
  return parts.filter((l) => l.some((x) => firstText(x))).map((l) => block('P', l));
}

/** Parts the words a frame bears above and below code from it, where all of it has one place: they stand on lines of their own. */
function partLabels(code, label) {
  for (const isLast of [false, true]) {
    const x = code.at(isLast ? -1 : 0);
    const inner = x?.kids[0]?.role === 'Code' && x.kids.length === 1 ? x.kids[0] : null;
    const text = inner && inner.kids.every((k) => k.pieces) ? textPieces(inner).filter((p) => p.text) : [];
    if (!text.length) continue;
    const { y, size } = isLast ? text.at(-1) : text[0];
    const isOwn = (p) => Math.abs(p.y - y) < 0.3 * size;
    const own = text.filter(isOwn);
    const words = letters(own.map((p) => p.text).join(''));
    if (own.length === text.length || !words || !label.includes(words) || new Set(own.map((p) => p.stream)).size > 1) continue;
    const taken = new Set(own);
    const part = block('P', [leaf(piecesOf(inner).filter((p) => taken.has(p)))], { isLabel: true });
    inner.kids = [leaf(piecesOf(inner).filter((p) => !taken.has(p)))];
    if (isLast) code.push(part); else code.unshift(part);
  }
}

/** Whether TeX's words `tex` are the letters `have` on the page; the number a \ref in them brings may be a letter, as an appendix has. */
function isTextOf(tex, have) {
  const [words, ...behind] = tex.split(/\\[A-Za-z]*ref\*?\s*\{[^{}]*\}/);
  const first = letters(plain(utf8(words)));
  return behind.length ? first.length > 3 && have.startsWith(first) && have.length - first.length < 3 : first === have;
}

/** Whether an item's first words are typed as a command's argument, all read at once: \textsc{Adams, A.} is no label. */
function isArgument(pieces, source) {
  const { file, line, place } = pieces[0];
  if (file === undefined) return false;
  // LuaTeX tells only the line
  if (place === placeOf(line, 0)) {
    const LABEL = /\\item\s*\[((?:[^[\]{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\]/g;
    const written = source.lines(file)[line] || '';
    const typed = written.replace(LABEL, '');
    const own = letters(wordsOf(pieces));
    const [sign] = /^[^\p{L}\p{N}\s]/u.exec(wordsOf(pieces).trim()) || [];
    if (own && [...written.matchAll(LABEL)].some(([, label]) => isTextOf(label, own))) return false; // \item[Hay:] beside \emph{hay}
    // apacite types the authors of an entry on a line of their own
    if (own && !/\\(bib)?item/.test(typed) && letters(plain(utf8(typed)).replace(/\\[A-Za-z]+/g, '')) === own) return true;
    return [...typed.matchAll(/(\\[A-Za-z]+)\s*\{((?:[^{}]|\{[^{}]*\})*)\}(?!\s*\{)/g)].some(([, call, words]) => !/item$/.test(call) && isTextOf(words, own) && (!sign || utf8(words).includes(sign))); // \name{} holds no bullet, \textbf{2} no [2]
  }
  const [, before, words] = /^(.*?\\[A-Za-z]+)\s*\{((?:[^{}]|\{[^{}]*\})*)\}$/.exec(source.before({ file, line, column: place - placeOf(line, 0) }, 200)) || [];
  return !!words && !/item$/.test(before) && isTextOf(words, letters(wordsOf(pieces)));
}

/**
 * A line without what stands in the arguments of commands, which pdfTeX has read as one before it comes to a formula there; one may go on in the next line.
 * An argument that ends in a formula stays: pdfTeX sees that one before the brace.
 */
const outsideArguments = (line) => line.replace(/\\[A-Za-z]+\*?\s*(?:\[[^\]]*\]\s*)?(?:\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}\s*)*(?:\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*(?:\}|$))/g, (given) => (given.endsWith('$}') ? given : ' '));

const ARGUMENT_OF_ITEM = /\\item\s*\[(?:[^[\]{}]|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})+\]\s*$/;
/** Whether all of `x` is made where \item is read, or its label behind it. */
function isOfItem(x, source) {
  const pieces = (x.pieces || piecesOf(x)).filter((p) => isText(p) && p.place !== undefined);
  return pieces.length > 0 && pieces.every(({ file, line, place }) => {
    const before = source.before({ file, line, column: place - placeOf(line, 0) }, 300);
    return ARGUMENT_OF_ITEM.test(before) || /\\item\s*[^\s\\]?$/.test(before);
  });
}

/** Whether a formula in front of an item is its label, where only the line is known: it stands in the brackets of \item, or is not typed behind it. */
function isLabelOfLine(x, source) {
  const first = firstText(x);
  if (!first || first.file === undefined || first.place !== placeOf(first.line, 0)) return false;
  return [...(source.lines(first.file)[first.line] || '').matchAll(/\\item(?![A-Za-z])\s*(?:(?:\[((?:[^[\]{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\])\s*)?(.?)/g)]
    .some(([, label, next]) => (label === undefined ? /[\p{L}\p{N}]/u.test(next) : /\$|\\\(/.test(label)));
}

/** The four lines from `i` on that draw the square at the end of a proof (\openbox of amsthm), in whatever order. Null when they are none. */
function openBox(pieces, i) {
  const four = pieces.slice(i, i + 4);
  if (four.length < 4 || !four.every((p) => p.kind === 'R' && p.box && p.stream === four[0].stream)) return null;
  const [x0, y0, x1, y1] = boxAround(four.map((p) => p.box));
  const [width, height] = [x1 - x0, y1 - y0];
  if (!(height > 3 && height < 20 && width > 0.6 * height && width < 1.5 * height)) return null;
  const isNear = (a, b) => Math.abs(a - b) < 0.12 * height;
  const sides = four.map(({ box: [a, b, c, d] }) => {
    if (c - a < 0.12 * height && isNear(b, y0) && isNear(d, y1)) return isNear(a, x0) ? 'left' : isNear(c, x1) ? 'right' : '';
    if (d - b < 0.12 * height && isNear(a, x0) && isNear(c, x1)) return isNear(b, y0) ? 'foot' : isNear(d, y1) ? 'top' : '';
    return '';
  });
  return new Set(sides.filter(Boolean)).size === 4 ? four : null;
}

/** Whether a line is as high as wide, the black square of IEEEtran, and the last of what is set there. */
function isFilledBox(p, pieces) {
  if (!p?.box || pieces.slice(pieces.indexOf(p) + 1).some((q) => isText(q) || q.kind === 'R')) return false;
  const [width, height] = [p.box[2] - p.box[0], p.box[3] - p.box[1]];
  return height > 3 && height < 14 && width > 0.6 * height && width < 1.5 * height;
}

/** Takes the small square off that a class sets before each caption, on its line: it only decorates. */
function dropSquares(list) {
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].pieces) continue;
    const text = list[i + 1]?.role === 'Caption' && firstText(list[i + 1]);
    const drawn = text && list[i].role === 'P' ? piecesOf(list[i]) : [];
    const isOnLine = ({ kind, box, stream }) => kind === 'R' && box && stream === text.stream && box[3] - box[1] < 1.2 * text.size && box[2] - box[0] < 1.2 * text.size && box[1] > text.y - 0.5 * text.size && box[3] < text.y + 1.2 * text.size && box[2] <= text.x;
    if (!drawn.length || !drawn.every(isOnLine)) { dropSquares(list[i].kids); continue; }
    for (const p of drawn) { p.running = true; p.isDecoration = true; }
    list.splice(i, 1);
  }
}

/** The square at the end of a proof, which Springer's classes print as ⊓ with ⊔ over it. */
function joinSquare(list) {
  const [a, b] = list.slice(-2);
  if (b?.alt !== 'square union' || a?.alt !== 'square intersection') return;
  const [first, second] = [a, b].map((x) => piecesOf(x).find(isText));
  if (!first || !second || Math.abs(first.x - second.x) > 0.1 * first.size || Math.abs(first.y - second.y) > 0.1 * first.size) return;
  const square = { type: 'mo', text: '□' };
  list.splice(-2, 2, element('Formula', [leaf([...piecesOf(a), ...piecesOf(b)])], { alt: speech(square), tree: square, mathml: mathml(square, false), tex: b.tex, typed: b.typed, display: false, guarded: b.guarded }));
}

/** The small A over the foot of the L in the name LaTeX, which aastex sets as a formula. */
function joinLogo(list) {
  const [before, a] = list.slice(-2);
  if (a?.alt !== 'capital A' || !before?.pieces || a.tree?.type !== 'mi') return;
  const [l, small] = [before.pieces.findLast(isText), piecesOf(a).find(isText)];
  if (l?.text !== 'L' || !small || small.size > 0.9 * l.size || small.y - l.y < 0.1 * l.size || small.x - l.x > 0.55 * l.size || small.x < l.x) return;
  list.splice(-1, 1, leaf(piecesOf(a)));
}

/** What enumitem sets between the items of a list in the line, "; and", comes with the call of the next one: it belongs to the one before. */
function giveBackJoins(items) {
  items.forEach(([paragraph], i) => {
    const [first] = i && paragraph?.role === 'P' ? paragraph.kids : [];
    const last = items[i - 1]?.at(-1);
    if (!first?.pieces || last?.role !== 'P') return;
    const [join] = /^[;,.:–—/]+\s?(?:(?:and|or|und|oder|et|ou|y|o|e)(?= ))?/.exec(wordsOf(first.pieces.slice(0, 20))) || [''];
    let n = 0;
    while (n < first.pieces.length && wordsOf(first.pieces.slice(0, n)).length < join.trim().length) n++;
    if (!n || !first.pieces[n]?.space) return;
    last.kids.push(leaf(first.pieces.splice(0, n)));
  });
}

/** How many characters of an item are what stands in the brackets of \item on its line: LuaTeX tells no more of a place than the line. */
function labelTyped(pieces, source) {
  const have = letters(wordsOf(pieces.slice(0, 80)));
  for (const [, label] of (source.lines(pieces[0].file)[pieces[0].line] || '').matchAll(/\\item\s*\[((?:[^[\]{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\]/g)) {
    const want = letters(plain(utf8(label)).replace(/\\[A-Za-z]+/g, ''));
    if (!want || !have.startsWith(want)) continue;
    let n = 0;
    while (n < pieces.length && letters(wordsOf(pieces.slice(0, n))) !== want) n++;
    while (n < pieces.length && !pieces[n].space && /^\p{P}$/u.test(pieces[n].text)) n++;
    return n;
  }
  return 0;
}

/** Takes the label of a source off that has a raised sign in it, as [KLM+20] of the style alpha. */
function labelOfParts(kids) {
  if (!kids[0].pieces || !/^\[[^\]\s]{1,20}$/.test(wordsOf(kids[0].pieces).trim())) return null;
  const at = kids.findIndex((x, i) => i && x.pieces && x.pieces.some((p) => p.text === ']'));
  if (at < 1 || at > 4) return null;
  const { pieces } = kids[at];
  const n = pieces.findIndex((p) => p.text === ']') + 1;
  const label = element('Span', [...kids.slice(0, at), leaf(pieces.slice(0, n))]);
  if (/\s/.test(textOf(label).trim()) || textOf(label).length > 30) return null;
  replace(kids, 0, at + 1, n < pieces.length ? [leaf(pieces.slice(n))] : []);
  return label;
}

/** Whether an item's first words are typed behind \item, or behind \item[] (`isEmpty`): its label is then drawn, or empty. */
function isTypedBehindItem(pieces, source, isEmpty) {
  const have = letters(wordsOf(pieces));
  const { file, line } = pieces[0];
  const lines = have && file !== undefined ? source.lines(file) : [];
  const ITEM = isEmpty ? /\\item\s*\[\s*\](.*)/g : /\\item(?![A-Za-z])\s*(?:\[\s*\]\s*)?(?!\s*\[)(.*)/g;
  const begins = (text) => {
    let typed = '';
    for (const word of plain(utf8(text)).replace(/\\[A-Za-z]+/g, '').split(/\s+|\$|\\\(/)) if ((typed += letters(word)).length >= have.length) break;
    return typed === have;
  };
  // LuaTeX tells the line alone; a passage set as a list of one item, as quoting is, has its first words behind \begin{quoting}
  const BEGIN = /\\begin\s*\{[^{}]*\}\s*(?:\[[^\]]*\]\s*)?(?![\s{]|\\item(?![A-Za-z]))([^]*)/g;
  if (have && pieces[0].place === placeOf(line, 0) && [...(lines[line] || '').matchAll(BEGIN)].some(([, text]) => begins(`${text}\n${lines.slice(line + 1, line + 3).join('\n')}`))) return true;
  return [...`${lines[line - 1] || ''}\n${lines[line] || ''}`.matchAll(ITEM)].some(([, text]) => begins(text));
}

/** Whether a formula is a script at nothing: it belongs to the text before it. */
const isIndexAlone = (x) => x.role === 'Formula' && /^m(sub|sup|subsup)$/.test(x.tree?.type) && x.tree.base?.type === 'mrow' && !x.tree.base.kids.length;

/** Takes the number or bullet off an item's first paragraph: what was made at one place, before a gap. */
function takeLabel(item, { source }, name) {
  const [paragraph] = item;
  const first = paragraph.role === 'P' && paragraph.kids[0];
  if (!first) return null;
  let label = null;
  const raised = name === 'thebibliography' && labelOfParts(paragraph.kids);
  if (raised) return raised;
  if (first.pieces) {
    const { pieces } = first;
    let n = 0;
    while (n < pieces.length && pieces[n].moment === pieces[0].moment && pieces[n].place === pieces[0].place && pieces[n].file === pieces[0].file) n++;
    // the label in the text is made when the next letter is read: "a" of "(i) a bird" has its place
    // unless the letter behind has that place: then the 3 of "Stage 3" is the label's own
    const behind = pieces[n] || firstText({ kids: paragraph.kids.slice(1) });
    if (n > 1 && pieces[n - 1].space && /[\p{L}\p{N}]/u.test(pieces[n - 1].text) && pieces[n - 1].place === pieces[0].place && behind?.place !== pieces[0].place && (!behind || behind.newline || pieces[n - 1].x - pieces[n - 2].x2 > behind.x - pieces[n - 1].x2)) n--;
    const isTyped = (k) => /^[([]?[\da-z]{1,4}([-–][\da-z]{1,4})?[.):\]]{1,2}$|^[•·∗–]$/iu.test(wordsOf(pieces.slice(0, k)).trim());
    // "1." and "(a)" typed there are labels all the same, "P1:" where no \item[] says that there is none
    const isBegun = (k) => !/^[([]?(\d{1,3}|[a-z]|[ivx]{1,5})[.):\]]{1,2}$|^[•·∗–]$/i.test(wordsOf(pieces.slice(0, k)).trim()) && isTypedBehindItem(pieces.slice(0, k), source, isTyped(k));
    // all of the item was read at once: a small raised letter in front is the mark of a note in a table
    if (n === pieces.length) { const k = pieces.findIndex((p) => p.size > 1.15 * pieces[0].size && p.y < pieces[0].y - 0.15 * p.size); if (k > 0 && k < 4) n = k; }
    // in the argument of a macro the first word has the label's place too
    const blank = pieces.findIndex((p, i) => i && i < n && p.space);
    const gapAt = (p, before) => (p.newline ? Infinity : p.x - before.x2);
    // (2) is one for certain, "No." and "–" may go on
    const isWhole = blank > 0 && /^([([][\da-z]{1,4}[)\]]|(\d{1,3}|[a-z]|[ivx]{1,5})[.):]|[•·∗])$/i.test(wordsOf(pieces.slice(0, blank)).trim());
    // \item Note: hay, where LuaTeX tells the line alone
    const isOwnWord = blank > 2 && pieces[0].place === placeOf(pieces[0].line, 0) && /\p{L}{2}/u.test(wordsOf(pieces.slice(0, blank))) && isTypedBehindItem(pieces.slice(0, blank), source, false);
    if (blank > 0 && !isOwnWord && isTyped(blank) && !(!isWhole && behind && gapAt(behind, pieces[n - 1]) > gapAt(pieces[blank], pieces[blank - 1]))) n = blank;
    if (n === pieces.length || pieces[0].file === undefined || !pieces[n - 1].place) n = labelTyped(pieces, source) || (isBegun(n) ? 0 : n);
    const next = pieces[n];
    const typed = next?.space && isTyped(n);
    // the mark of a note in a table
    const isRaised = !!next && n < 4 && pieces.slice(0, n).every((p) => p.size < 0.85 * next.size && p.y > next.y + 0.15 * next.size);
    const touches = !next && behind && !behind.space && !behind.newline && behind.stream === pieces[n - 1].stream && Math.abs(behind.x - pieces[n - 1].x2) < 0.05 * behind.size;
    // a label with an index, A_2, which is a formula of its own
    const index = touches && isIndexAlone(paragraph.kids[1]) ? paragraph.kids[1] : null;
    const apart = next ? typed || isRaised || next.x - pieces[n - 1].x2 > 0.15 * next.size || next.newline : (paragraph.kids.length > 1 && (!touches || !!index)) || item.length > 1;
    // an item without a label that begins with a word of one letter
    const isWord = n === 1 && next && next.file === pieces[0].file && next.place - pieces[0].place === 2;
    // the steps of an algorithm have numbers or "Require:"; "for all" begins a step
    const isStep = /^algorithmic/.test(name) && !/[\d.:)]\s*$/.test(wordsOf(pieces.slice(0, n)));
    // an entry without a number begins with a name: Yu. Miller
    const isInitial = name === 'thebibliography' && /^\p{Lu}(\p{L}{0,3}|[^[\]\d]*,[^[\]\d]*)\.$/u.test(wordsOf(pieces.slice(0, n)).trim());
    // and where names and years are the keys, with a year or with several words
    // or with the initials of the first author behind the name: Oaken T, Elmer M.
    const isSurname = () => /^\p{Lu}[\p{L}’'-]{2,}$/u.test(wordsOf(pieces.slice(0, n)).trim()) && /^\s*\p{Lu}(?:\.?-?\p{Lu}){0,3}(?:[,.]|\s+and\s)/u.test(wordsOf(pieces.slice(n, n + 12)));
    // and the dash or the comma behind a line, where the author is the one of the entry before
    const isKeyless = name === 'thebibliography' && (/^[\s,.:;–—-]+$/.test(wordsOf(pieces.slice(0, n))) || /^\((1[5-9]|20)\d\d[a-z]?\)$|^[^[\s]+\s+\S/.test(wordsOf(pieces.slice(0, n)).trim()) || isSurname());
    // of a description it may be a sentence, set in the font of labels
    const isLong = /^description/.test(name) && !!(next || behind)?.font && (next || behind).font !== pieces[0].font && wordsOf(pieces.slice(0, n)).length < 300 && pieces.slice(0, n).every((p) => p.font === pieces[0].font);
    if (n && apart && ((!isWord && !isBegun(n)) || isRaised) && !isStep && !isInitial && !isKeyless && !isArgument(pieces.slice(0, n), source) && (wordsOf(pieces.slice(0, n)).length < 40 || isLong)) {
      label = index ? element('Span', [first, index]) : leaf(pieces.slice(0, n));
      replace(paragraph.kids, 0, index ? 2 : 1, next ? [leaf(pieces.slice(n))] : []);
    }
  } else if (first.role === 'Formula' && BULLET_WORDS.test(first.alt)) {
    label = leaf(piecesOf(first));
    paragraph.kids.shift();
  } else if (first.role === 'Formula') {
    let n = isLabelOfLine(first, source) ? 1 : 0;
    // the colon of $H_1$: is the label's too where the text behind it was made later
    const sign = paragraph.kids[1]?.pieces;
    if (sign?.length === 1 && /^[:.)\]]$/.test(sign[0].text || '') && !sign[0].space && sign[0].place === placeOf(sign[0].line, 0) && firstText({ kids: paragraph.kids.slice(2) })?.space) n = 2;
    while (n < paragraph.kids.length && isOfItem(paragraph.kids[n], source)) n++;
    if (n) label = n > 1 ? element('Span', paragraph.kids.slice(0, n)) : first;
    paragraph.kids.splice(0, n);
  }
  if (!paragraph.kids.length) item.shift();
  return label;
}

module.exports = { BROKEN, MONOSPACED, option, Builder, FLOAT, argumentsInText, textPieces };
