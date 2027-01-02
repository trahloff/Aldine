/**
 * What is said of a drawing typed in TeX that has no description: the words
 * that stand in it, each label whole, its axes by their names, and how many
 * numbers there are. Nothing is said of what it shows.
 */
const { isText, isImage, leaf, textOf, wordsOf } = require('./elements.js');
const { boxAround, maxOf, minOf } = require('./lists.js');
const { kept } = require('./brackets.js');
const { axesIn, scalesIn, nodesAbove, bare, worth } = require('./plots.js');
const { axesByPlace, entriesOf } = require('./byplace.js');
const { unsaid, hasRounds, closedIn, unseenIn } = require('./seen.js');
const { isBoldPiece } = require('./tables.js');
const { treesIn } = require('./trees.js');
const { linksIn, MOST_PARTS, placeOfPart, PLACES } = require('./links.js');

/** Environments that draw. */
const DRAWN = /^(tikzpicture|mplibcode|pgfpicture|picture|circuitikz|tikzcd|pspicture|forest|[oO]verpic|quantikz|xy)\*?$/;
/** Of these, the ones that do not move each label to its place by itself. */
const PLAIN = /^(picture|pspicture|[oO]verpic|xy)\*?$/;

/** More labels than this tell nothing without the drawing. */
const MOST_LABELS = 20;
/** Up to this many when all of them together are fewer words than these. */
const MOST_SHORT = 30;
const SHORT = 80;

/** Whether words are a label that can be told: braces drawn below or above others are none. */
const isTold = (words) => /[^\s\p{P}]/u.test(words) && !/[⏜-⏡]/.test(words);

/** A sign that is a label by itself: its look, as nothing beside it says what it does. */
const LONE = { '×': 'cross', '+': 'plus sign', '−': 'minus sign', '=': 'equals sign', '∗': 'star', '*': 'star', '⊗': 'circled times', '⊕': 'circled plus', '⊙': 'circled dot', '⊥': 'bottom', '∪': 'cup', '∩': 'cap', '⊂': 'subset sign', '⊃': 'superset sign', '⊆': 'subset or equal sign', '⊇': 'superset or equal sign' };

/** Dots that stand for what goes on: without them the last label sounds like the end. */
const DOTS = { '…': 'dot dot dot', '⋯': 'dot dot dot', '...': 'dot dot dot', '···': 'dot dot dot', '⋅⋅⋅': 'dot dot dot', '⋮': 'vertical dots', '⋱': 'diagonal dots' };

/** A number as an axis or a node has it, its power written behind: 0.5, −3, 10−2, 4*, 32/171, 95%. */
const NUMBER = /^[+\-−–±]?(\d[\d.,]*|\.\d+)([·×]?10)?([\-−–]\d+)?(\/\d+)?[%°*∗]?$/;

/** Of each letter of a drawing the paragraph it stands in there, as in a node of TikZ with a width; null for none. */
function paragraphsIn(pieces, builder) {
  // a paragraph that holds strokes too, or the environment, is the one the drawing stands in
  const around = new Set();
  for (const p of pieces) if (!isText(p) && p.box) for (let n = builder.tree.at[p.moment]; n && !around.has(n); n = n.up) around.add(n);
  return kept((p) => {
    let n = builder.tree.at[p.moment];
    while (n && n.kind !== 'V' && n.kind !== 'P') n = n.up;
    return n?.kind === 'P' && !around.has(n) ? n : null;
  });
}

/** What a node of TikZ is known by: PGF moves each to its place by itself. Null elsewhere. */
function nodeOf(p, builder) {
  for (const n of nodesAbove(p, builder)) if (n.kind === 'V' && DRAWN.test(n.text)) return PLAIN.test(n.text) ? null : p.frame || null;
  return null;
}

/** Environments that are part of a formula. */
const IN_FORMULA = /^([bBpvV]?matrix|smallmatrix|cases|gathered|aligned|split)\*?$/;

/**
 * The formula in a drawing that a piece belongs to, not one that is part of
 * another; in a diagram without an environment, as Xy-pic makes, that of its
 * cell or arrow; or null. A box of text may stand in a formula, as \parbox
 * and minipage make one: that is not the formula of its words.
 */
function formulaOf(p, builder) {
  let inner = null;
  let outer = null;
  let isBox = false;
  for (const n of nodesAbove(p, builder)) {
    if (n.kind === 'V' && DRAWN.test(n.text)) return outer;
    if (n.kind === 'P' || (n.kind === 'V' && !IN_FORMULA.test(n.text))) isBox = true;
    if (!isBox && n.list && (n.kind === 'M' || n.kind === 'D')) outer = n;
    if (!isBox && n.list && n.kind === 'M') inner ??= n;
  }
  return inner;
}

/** The cell of a table with more columns that a piece stands in, within a node; null elsewhere, as in the lines of a node set one below the other. */
function cellOf(p, builder) {
  let cell = null;
  let found = null;
  let first = null;
  for (const n of nodesAbove(p, builder)) {
    if (n.kind === 'V' && DRAWN.test(n.text)) return found;
    // the matrix of a formula, whose cells may be formulas too
    if (n.kind === 'M' && n.list) { cell = null; found = null; continue; }
    if (found) continue;
    if (n.kind === 'A' && !(n.columns ??= maxOf(n.seq.filter((r) => r.kind === 'R').map((r) => r.seq.filter((c) => c.kind === 'C').length)))) continue;
    if (n.kind === 'C') cell ??= n;
    if (n.kind === 'A' && cell && n.columns < 2) cell = null;
    else if (n.kind === 'A' && cell) { found = cell; first ??= cell; }
  }
  // Xy-pic has no environment: there the formula is what the diagram stands in
  return first;
}

/** The letters of a drawing as lists of pieces that stand together in a line; `paragraphOf`: paragraphsIn(). */
function labelled(pieces, builder, paragraphOf = null) {
  const labels = [];
  let last = null;
  // two formulas without a word between them are two labels, as at the marks of an axis
  const areApart = (a, b) => { const [one, other] = [formulaOf(a, builder), formulaOf(b, builder)]; return !!one && !!other && one !== other; };
  // nor are two nodes of TikZ close to each other one, 256 MB and 4 GB below an axis: each is moved to its place by itself. The letters of a word set along a path are, though each is a node: they are typed in one line
  const texts = pieces.filter((p) => isText(p) && p.text && p.x !== undefined);
  const isNumeral = (p) => /^[\d.,]+$/.test(p.text);
  const areNodes = (i) => {
    const [a, b] = [texts[i - 1].frame, texts[i].frame];
    return !!a && !!b && a !== b && [0, 1, 2, 3].every((k) => a[k] === b[k]) && (texts[i - 2]?.frame === a || texts[i + 1]?.frame === b || texts[i - 1].line !== texts[i].line);
  };
  for (const [i, p] of texts.entries()) {
    const size = Math.max(p.size, last?.size || 0);
    const isBeside = last && last.stream === p.stream && p.x > last.x2 - 0.5 * size;
    const isOneNode = isBeside && nodeOf(p, builder) && nodeOf(p, builder) === nodeOf(last, builder);
    const isOneFormula = isBeside && formulaOf(p, builder) && formulaOf(p, builder) === formulaOf(last, builder);
    // the atoms of a molecule touch each other: H, O
    const isTouching = isBeside && nodeOf(p, builder) && formulaOf(p, builder) && formulaOf(last, builder) && Math.abs(labels.at(-1)[0].y - p.y) < 0.05 * size && Math.abs(p.x - last.x2) < 0.08 * size;
    const goesOn = isBeside && cellOf(p, builder) === cellOf(last, builder) && Math.abs(last.y - p.y) < 0.6 * size && (isOneNode || isOneFormula || isTouching || (p.x - last.x2 < 0.65 * size && !areApart(last, p) && !areNodes(i)));
    // 4 4 4 in the cells of a row are three numbers, but not in a line with words
    const isNumber = goesOn && isNumeral(p) && isNumeral(last) && !isOneFormula && p.x - last.x2 > 0.3 * size && !paragraphOf?.(p) && labels.at(-1).every((q) => /^[\d.,+−–-]+$/.test(q.text));
    // a wide blank in a line of a sentence, as behind its dots
    const isInLine = last && !goesOn && paragraphOf?.(p) && paragraphOf(p) === paragraphOf(last) && last.stream === p.stream && Math.abs(last.y - p.y) < 0.1 * size && p.x > last.x2;
    if ((goesOn && !isNumber) || isInLine) labels.at(-1).push(p);
    else labels.push([p]);
    last = p;
  }
  return labels;
}

/** Whether a piece stands in a paragraph within a node. */
function isInParagraph(p, builder) {
  for (const n of nodesAbove(p, builder)) { if (n.kind === 'P') return true; if (n.kind === 'V' && DRAWN.test(n.text)) return false; }
  return false;
}

/** A comma of ours between two things in one label, until the label is whole. */
const PAUSE = '\ue02c';
/** A short label without the commas in its words: in a list each would sound like the end of a label. Those in brackets stay. */
const withoutCommas = (words) => (words.split(/\s+/).length > MOST_IN_LABEL || /\brow \d+: /.test(words) ? words : words.replace(/\([^()]*\)|(?<=[\p{L}”"]), (?=[\p{L}(“"])/gu, (found) => (found === ', ' ? ' ' : found)));
const MOST_IN_LABEL = 8;

/** Words behind others, with a blank unless they stand in brackets or carry a sign of the sentence. */
const joined = (list) => list.reduce((said, x) => (!said || /[([{“‘]$/.test(said) || /^([)\]}”’,;:!?%\ue02c]|[-–.](?!\d))/.test(x) ? said + x : `${said} ${x}`), '');

/** Whether a wide blank parts two pieces in a node; TeX stretches the lines of a paragraph. */
const isFarFrom = (before, p, builder) => p.x - before.x2 > 1.15 * p.size && !/[,;:.]/.test(before.text) && !isInParagraph(p, builder);

/** Formulas with letters nobody sees: what is seen of them is told by its letters. */
const holdsUnseen = new WeakSet();

/** The words of a line of a label, its formulas as they are told in the text. `said`: those told in the lines above, of which this one has the rest. */
function wordsOfLabel(label, builder, said = new Set(), column = null) {
  const parts = [];
  for (const p of label) {
    const formula = formulaOf(p, builder);
    const before = parts.at(-1)?.pieces.at(-1);
    const isFar = !!before && (column === null ? isFarFrom(before, p, builder) : Math.abs(p.x - column) < 1);
    if (before && parts.at(-1).formula === formula && !(isFar && !formula)) parts.at(-1).pieces.push(p);
    else parts.push({ formula, pieces: [p], isFar });
  }
  const texts = parts.map(({ pieces, formula }) => (formula ? textOf(leaf(pieces)).trim() : withLow(pieces)));
  // ∼ typed by itself before 1.08 s, or between the ends of a range
  const similar = (i) => {
    if (!/^[∼~]$/.test(texts[i]) || !/^[\p{Sc}+−-]?[\d.]/u.test(texts[i + 1] || '')) return null;
    return /[\d)]$/.test(texts[i - 1] || '') ? 'to' : 'about';
  };
  return joined(parts.flatMap(({ formula, isFar }, i) => {
    if (formula && said.has(formula)) return [];
    if (formula) said.add(formula);
    // of a brace over an empty place its name alone is left
    const words = (formula && !holdsUnseen.has(formula) && (similar(i) || builder.sayList(formula.list)?.replace(/^(?:(?:top|bottom) brace )+with (.*) (?:above|below)$/, '$1'))) || texts[i];
    // × before words, as ✗ beside a ✓, multiplies nothing
    const isCross = !i && /^[×✕]$/.test(texts[0]) && /^\s*\p{L}{2,}/u.test(texts[1] || '') && !parts[1].formula;
    return words ? [...(isFar ? [column === null ? PAUSE : ':'] : []), isCross ? 'cross' : words] : [];
  }));
}

/** The words of a label with what \\textsubscript sets below its line: U sub a. */
function withLow(pieces) {
  const isLow = pieces.map((p, i) => { const base = pieces.slice(0, i).findLast((q) => q.size > 1.2 * p.size); return !!base && !p.space && base.stream === p.stream && base.py - p.py > 0.05 * base.size && base.py - p.py < 0.5 * base.size && Math.abs(p.py - (pieces[i - 1].size > 1.2 * p.size ? p.py : pieces[i - 1].py)) < 0.05 * base.size; });
  if (!isLow.some(Boolean)) return textOf(leaf(pieces)).trim();
  const runs = [];
  pieces.forEach((p, i) => { if (i && isLow[i] === isLow[i - 1]) runs.at(-1).push(p); else runs.push([p]); });
  return runs.map((run) => `${isLow[pieces.indexOf(run[0])] ? 'sub ' : ''}${textOf(leaf(run)).trim()}`).join(' ').replace(/ (?=[).,;:\]])/g, '');
}

/** Whether a line of a drawing is one formula and no more; words set in one, as in the cells of tikz-cd, go on in the next line. */
function isOneFormula(line, builder) {
  const formula = formulaOf(line[0], builder);
  return !!formula && line.every((p) => formulaOf(p, builder) === formula) && !/\p{L}{4}/u.test(textOf(leaf(line)));
}

/** Whether a line is a formula that says something, x = 3, below one that ends with a formula: neither goes on with the other. */
function isStatement(before, line, builder) {
  const formula = formulaOf(line[0], builder);
  // with words behind it too: q < 3, the least cost
  return !!formula && !!formulaOf(before.at(-1), builder) && /^[^=<>≤≥∈⊂⊆≈∼≡+−-].*[=<>≤≥∈⊂⊆≈≡]/u.test(bare(line.filter((p) => formulaOf(p, builder) === formula)));
}

/** The words the author writes small somewhere. */
const smallWords = ({ source }) => (source.smallWords ??= new Set(source.own().flatMap((file) => source.bare(file).match(/(?<![\\\p{L}{])\p{Ll}{4,}/gu) || [])));
/** What no thing ends with: the next line goes on. */
const GOES_ON = /^(?:from|with|into|over|under|between|through|using|towards?|about|given|each|than|that|when|where|which|while|this|these|those|their|only|both|after|before|without|within|across|against|among|based|upon|onto|versus|like|such|every|some|more|less|most)$/;

/** Whether a line is another thing than the one above it in the same box: small words above, and it begins with a capital though its first word is no name; or words above and a formula with a relation. */
function beginsAnew(before, line, builder) {
  const [above, own] = [before, line].map((l) => textOf(leaf(l)).trim());
  const [, last] = /(?:^|\s)(\p{Ll}[\p{Ll}-]{3,})$/u.exec(above) || [];
  if (!last || GOES_ON.test(last) || before.at(-1).soft) return false;
  const [first] = /^\p{Lu}\p{Ll}{3,}(?![\p{L}'’])/u.exec(own) || [];
  if (first) return /\s/.test(above) && smallWords(builder).has(first.toLowerCase());
  return isOneFormula(line, builder) && !formulaOf(before.at(-1), builder) && !above.split(/\s+/).some((word) => GOES_ON.test(word) || /^(?:an?|the|of|in|on|at|by|for|to|is|are|has|have|if)$/i.test(word)) && /^[^=<>≤≥]+[=<>≤≥]./u.test(bare(line));
}

/** Whether a line is the bold title of the line below it, or, of two, the name of what stands bold below it.  */
function isTitleOf(before, line, builder, isOfTwo) {
  const weights = [before, line].map((l) => new Set(l.filter((p) => /[\p{L}\p{N}]/u.test(p.text)).map((p) => isBoldPiece(p, builder.record.fonts))));
  if (!weights.every((w) => w.size === 1) || weights[0].has(true) === weights[1].has(true)) return false;
  return weights[0].has(true) || isOfTwo;
}

/** Where a blank as wide as between two columns stands in a line: the place behind it, or null. */
function columnIn(line, builder) {
  const i = line.findIndex((p, n) => n > 0 && isFarFrom(line[n - 1], p, builder));
  return i > 0 && !line.slice(i + 1).some((p, n) => isFarFrom(line[i + n], p, builder)) ? line[i].x : null;
}

/** How far a line of words stands below another, by their size; 0 where a formula may have moved it. */
const dropOf = (before, line) => (before.at(-1).size === line[0].size && [before, line].every((l) => l.every((p) => p.size === l[0].size && !/[^\p{L}\p{N}\p{P}\s]/u.test(p.text || ''))) ? (before[0].py - line[0].py) / line[0].size : 0);

/** The words of a label of several lines, `tight` the distance of lines that belong together; two formulas below each other are two things. */
function wordsOfLines(lines, builder, tight = Infinity) {
  const said = new Set();
  let out = '';
  // names and what stands behind each in a second column, set with blanks
  const own = lines.map((line) => columnIn(line, builder)).filter((x) => x !== null);
  const column = own.length > 1 && own.every((x) => Math.abs(x - own[0]) < 1) ? own[0] : null;
  // where the next word would have found room in every line, each is a thing of its own
  const widths = lines.map((line) => line.at(-1).px2 - line[0].px);
  const wordAt = (line) => { const end = line.findIndex((p, n) => n > 0 && p.x - line[n - 1].x2 > 0.15 * p.size); return end < 0 ? null : { width: line[end - 1].px2 - line[0].px, text: textOf(leaf(line.slice(0, end))).trim() }; };
  const areThings = lines.length > 2 && lines.slice(1).every((line, i) => { const word = wordAt(line); return !!word && /^\p{L}{4,}$/u.test(word.text) && widths[i] + 0.33 * line[0].size + word.width < maxOf(widths) - 1 && /\p{L}{3}$/u.test(bare(lines[i])); });
  const isLoose = lines.length > 2 && lines.every((line, i) => /\p{L}\s+\S*\p{L}/u.test(textOf(leaf(line))) && (!i || dropOf(lines[i - 1], line) > Math.max(1.3, 1.12 * tight)));
  const isInColumns = (line) => column !== null && line.slice(1).some((p) => Math.abs(p.x - column) < 1);
  lines.forEach((line, i) => {
    const words = wordsOfLabel(line, builder, said, isInColumns(line) ? column : null);
    if (!words) return;
    const before = lines[i - 1];
    // a relation at the beginning of a line goes on with the formula above it
    const isRest = before && /^[=<>≤≥≈≡]/u.test(bare(line)) && !!formulaOf(line[0], builder) && !!formulaOf(before.at(-1), builder);
    const isApart = out && !isRest && !/[,;:.]$/.test(out) && ([before, line].every((l) => isOneFormula(l, builder) || NUMBER.test(bare(l))) || areThings || isLoose || isStatement(before, line, builder) || beginsAnew(before, line, builder)
      // the arrows that say where an axis goes stand below its name
      || /^[←→↑↓⇐⇒]/u.test(bare(line))
      // F_{B|C} and below it what that is
      || (isOneFormula(before, builder) && bare(before).length > 2 && !formulaOf(line[0], builder) && /^\p{L}{2}/u.test(bare(line))));
    // G and below it 86184 is one thing with its number
    const isNumbered = isApart && lines.length === 2 && NUMBER.test(bare(line)) && !NUMBER.test(bare(before));
    // a line may end behind the hyphen of a word
    const isWhole = !before?.at(-1).soft && !/\p{L}-$/u.test(out);
    const isTitle = out && !/[,;:.?!–—-]$/.test(out) && isTitleOf(before, line, builder, lines.length === 2);
    const isList = isTitle && /:/.test(words);
    // 4,099,520 and below it 7,459 tokens
    const areCounts = out && !isRest && !/[,;:.–-]$/.test(out) && [before, line].every((l) => /^\d/.test(bare(l)) && !formulaOf(l[0], builder));
    out += `${isNumbered || (isTitle && !isList) ? ':' : isApart || isList || areCounts || (out && isInColumns(line) && !/[,;:.]$/.test(out)) ? PAUSE : ''}${out && isWhole ? ' ' : ''}${words}`;
  });
  return withoutCommas(out.replace(/\s+/g, ' ').trim()).replaceAll(PAUSE, ',');
}

/** Whether a label is dots that stand for what goes on: one sign, or three set in one node or formula. Points of a drawing that are typed as "." each are none. */
function isDots(label, builder) {
  const pieces = label.pieces.flat();
  if (!DOTS[bare(pieces)]) return false;
  const [formula, node] = [formulaOf(pieces[0], builder), nodeOf(pieces[0], builder)];
  return pieces.length === 1 || (!!formula && pieces.every((p) => formulaOf(p, builder) === formula)) || (!!node && pieces.every((p) => nodeOf(p, builder) === node));
}

/** Braces behind a name with nothing between them but commas: what stands there is drawn, as points are. */
const HOLLOW = /(?<=[^\s,]),? open brace (?:comma )*close brace$/;

/** The words for dots: TeX sets those that go down as three full stops. */
function wayOfDots({ text, pieces, size }) {
  const [first, last] = [pieces.flat()[0], pieces.flat().at(-1)];
  if (first === last || Math.abs(first.py - last.py) < 0.3 * size) return DOTS[text];
  return Math.abs(first.px - last.px) < 0.3 * size ? 'vertical dots' : 'diagonal dots';
}

/** What a label is: 'words' with a letter, a 'number', a 'sign' for others that can be told, or null. */
function kindOf(label, builder) {
  const text = bare(label.pieces.flat());
  if (/[⏜-⏡]/.test(text)) return null;
  // fonts have ∆ as the sign of a difference
  if (/[\p{L}∆∇∂]/u.test(text)) return 'words';
  if (NUMBER.test(text)) return 'number';
  if (isDots(label, builder)) return 'sign';
  return (/\d/.test(text) || ((LONE[text] || /[∞∅]/.test(text)) && formulaOf(label.last, builder))) ? 'sign' : null;
}

/** Words in lines one below the other, as one: where a line ends is said once, in the list of labels. */
const inOneLine = (words) => {
  const [, rows] = /^(?:open brace )?a table of \d+ rows; (row 1: (?:(?!table|, ).)*); end table(?: close brace)?$/.exec(words) || [];
  return rows ? rows.replace(/(?:^|; )row \d+: /g, ' ').trim() : words;
};

/** The labels of a drawing: { pieces: lines, last, top, left, …, box, words, kind }. */
function labelsIn(pieces, builder) {
  const paragraphOf = paragraphsIn(pieces, builder);
  // of each piece, how many strokes were drawn before it
  const drawn = new Map();
  let strokes = 0;
  for (const p of pieces) { if (!isText(p) && p.box) strokes++; drawn.set(p, strokes); }
  const labels = [];
  // what a brace is called by is a label, not the brace
  for (const line of labelled(pieces.filter((p) => !/^[⏜-⏡]$/.test(p.text || '')), builder, paragraphOf)) {
    const [first, end] = [line[0], line.at(-1)];
    const above = labels.at(-1);
    const drop = above ? above.y - first.py : 0;
    const [node, formula] = [nodeOf(first, builder), formulaOf(first, builder)];
    // the paragraphs of a node with a width are parts of their own; the lines of others stand in a table
    const isNext = above && paragraphOf(first) && paragraphOf(above.last) && paragraphOf(first) !== paragraphOf(above.last) && paragraphOf(first).up?.kind !== 'C';
    const isInCell = !above || cellOf(first, builder) === cellOf(above.last, builder);
    const isOne = above && isInCell && !isNext && ((node && node === nodeOf(above.last, builder)) || (formula && formula === formulaOf(above.last, builder)));
    // two entries of a legend have their marks between them
    const areFormulas = above && [above.pieces.at(-1), line].every((x) => isOneFormula(x, builder)) && formulaOf(above.last, builder) !== formula;
    // a name set aslant below its bar is one by itself; a line that ends with an index is not aslant
    const far = line.findLast((p) => p.size > 0.85 * first.size);
    const isAslant = Math.abs(far.py - first.py) > 0.3 * first.size && Math.abs(far.px - first.px) > 0.3 * first.size;
    // each node is moved to its place by itself
    const areNodes = above && node && nodeOf(above.last, builder) && node !== nodeOf(above.last, builder);
    const goesOn = above && isInCell && !areNodes && !areFormulas && !isAslant && drop > 0.75 * first.size && drop < 1.4 * first.size && first.px < above.x2 && end.px2 > above.x && drawn.get(above.last) === drawn.get(first);
    const isInText = above && !areFormulas && !isAslant && drop > 0.9 * first.size && paragraphOf(first) && paragraphOf(first) === paragraphOf(above.last);
    // a sentence whose second line is a node by itself: "…, giving more"
    const isSentence = areNodes && /\p{L}{2}\s*,$/u.test(wordsOf(above.pieces.at(-1)).trim()) && /^\s*\p{Ll}{3}/u.test(wordsOf(line)) && Math.abs(above.left - first.px) < 0.3 * first.size && drop > 0.75 * first.size && drop < 2 * first.size;
    if (isOne || goesOn || isInText || isSentence) { above.pieces.push(line); Object.assign(above, { last: end, y: first.py, x: Math.min(above.x, first.px), x2: Math.max(above.x2, end.px2) }); }
    else {
      // the names below an axis hang from their upper ends
      const upper = isAslant && end.py > first.py ? end : first;
      labels.push({ pieces: [line], last: end, top: upper.py, left: upper.px, y: first.py, x: first.px, x2: end.px2, size: first.size });
    }
  }
  // two lines that fill one box, farther from each other than lines are, are one label: a name and what it says
  for (let i = labels.length - 1; i > 0; i--) {
    const [above, x] = [labels[i - 1], labels[i]];
    const drop = above.y - x.top;
    const areCentred = Math.abs(above.x + above.x2 - x.x - x.x2) < 0.4 * x.size || Math.abs(above.x - x.x) < 0.1 * x.size;
    const isBelow = drop > 1.3 * x.size && drop < 2.2 * x.size && areCentred && drawn.get(above.last) === drawn.get(x.last) && [above, x].every((l) => /\p{L}{3}/u.test(bare(l.pieces.flat())));
    if (!isBelow || !isTitleOf(above.pieces.at(-1), x.pieces[0], builder, false)) continue;
    const boxes = [above, x].map((l) => [l.x, Math.min(...l.pieces.map((p) => p[0].py)), l.x2, l.top + 0.7 * l.size]);
    const around = boxAround(boxes);
    const high = around[3] - around[1];
    if (!closedIn(pieces).some((f) => f[0] < around[0] && f[2] > around[2] && f[1] < around[1] && f[3] > around[3] && f[3] - f[1] < high + 3 * x.size && !labels.some((o) => o !== x && o !== above && o.x > f[0] && o.x2 < f[2] && o.top > f[1] && o.top < f[3]))) continue;
    above.pieces.push(...x.pieces);
    Object.assign(above, { last: x.last, y: x.y, x: Math.min(above.x, x.x), x2: Math.max(above.x2, x.x2) });
    labels.splice(i, 1);
  }
  // where the author has put more room between the lines of one box than elsewhere, each is a thing of its own
  const drops = labels.flatMap((x) => x.pieces.slice(1).map((l, i) => dropOf(x.pieces[i], l))).filter((d) => d > 1);
  const tight = drops.length > 2 ? minOf(drops) : Infinity;
  // they stand in a list, where a comma at their end would be one too many, and a semicolon in them would end the list
  // an arrow behind words leads nowhere: v_b →
  const sayOf = kept((x) => LONE[x.text] || (x.isDots && wayOfDots(x)) || wordsOfLines(x.pieces, builder, tight).replace(/(?<=\S) to$/, (words) => (/→$/.test(x.text) ? ' right arrow' : words)).replace(/^[-−–](?=[\d.]+$)/, 'minus ').replace(/[,;]+$/, '').replace(/; /g, (pause, _, words) => (/;/.test(x.text) && !/\brow 1: /.test(words) ? ', ' : pause)).replace(/, (?=(?:sub|superscript|to the) )/g, ' ').replace(HOLLOW, ''));
  // on the page an arrow in words that are turned upwards goes down or up
  const sayTurned = kept((x) => sayOf(x).replace(/\b(left|right) arrow\b(?! (?:with|from|turning|over|under))/g, (_, way) => (way === 'left' ? 'down arrow' : 'up arrow')));
  for (const x of labels) {
    const own = x.pieces.flat();
    const { frame } = own[0];
    x.words = () => (frame && Math.abs(frame[0]) < 0.01 && frame[1] > 0.5 ? sayTurned(x) : sayOf(x));
    // of two things below each other, a name and its number, the first is what it is called
    x.name = () => inOneLine(x.pieces.length > 1 && x.pieces.every((l) => isOneFormula(l, builder) || NUMBER.test(bare(l))) ? wordsOfLines(x.pieces.slice(0, 1), builder) || sayOf(x) : sayOf(x));
    x.text = bare(own);
    x.kind = kindOf(x, builder);
    x.isDots = x.kind === 'sign' && !!DOTS[x.text];
    x.isHollow = /[^{},]\{[,\s]*\}$/.test(x.text);
    x.box = boxAround(own.map((p) => [Math.min(p.px, p.px2), p.py, Math.max(p.px, p.px2), p.py + 0.7 * p.size]));
  }
  // the paragraphs of one box are read together, whatever stands beside it
  const units = [];
  let before = null;
  for (const x of labels) {
    const goesOn = before && paragraphOf(x.last) && paragraphOf(before.last) && drawn.get(x.last) === drawn.get(before.last) && Math.abs(x.left - before.left) < 0.5 * x.size && before.y > x.top && before.y - x.top < 3 * x.size;
    // "Real line gap" and close below its middle "closes", each a node: one label or two, they stand together
    const drop = before ? before.y - x.top : 0;
    const isBelow = before && x.pieces.length === 1 && before.pieces.length === 1 && drop > x.size && drop < 1.45 * x.size && x.pieces[0][0].font === before.pieces[0][0].font && Math.abs(x.size - before.size) < 0.1 && Math.abs(x.x + x.x2 - before.x - before.x2) < 0.3 * x.size && /^\s*\p{Lu}.*\p{L}\s*$/u.test(wordsOf(before.pieces[0])) && /^\s*\p{Ll}{3}/u.test(wordsOf(x.pieces[0]));
    // "such that each A", close below it "has water": the lines of one sentence, each set by itself
    const isNextLine = before && x.pieces.length === 1 && drop > 0.9 * x.size && drop < 1.45 * x.size && drawn.get(x.last) === drawn.get(before.last) && Math.abs(x.size - before.size) < 0.1 && Math.abs(x.x + x.x2 - before.x - before.x2) < 0.5 * x.size && /^\s*\p{Ll}(?:\p{Ll}{2}|\.\p{Ll}\.)/u.test(wordsOf(x.pieces[0])) && (units.at(-1).own.length > 1 || [before, x].some((l) => l.words().split(' ').length > 2));
    if (goesOn || isBelow || isNextLine) units.at(-1).own.push(x); else units.push({ own: [x] });
    before = x;
  }
  for (const u of units) Object.assign(u, { top: maxOf(u.own.map((x) => x.top)), left: minOf(u.own.map((x) => x.left)), size: u.own[0].size, box: boxAround(u.own.map((x) => x.box)) });
  // and so are the cells of one node, and what stands in one frame
  const inFrame = framesOf(pieces, units.map((u) => u.box));
  for (const [key, group] of Map.groupBy(units, (u, i) => inFrame.get(i) || nodeOf(u.own[0].last, builder))) if (key && group.length > 1 && group.length < units.length && group.length <= MOST_IN_FRAME) for (const u of group) u.frame = key;
  const { list, way, count, isGrid = false } = inGrid(units, inPanels(units, pathsOf(pieces)));
  return Object.assign(list.flatMap((u) => inRows(u.own).map((x) => Object.assign(x, { part: u.part, frame: u.frame }))), { way, count, isGrid });
}

/** More labels than these in one frame are a drawing of their own. */
const MOST_IN_FRAME = 12;

/** For each of `boxes` that stands in a closed path with others, by its number, that path: the smallest around it, where no smaller one lies in it with labels of its own. */
function framesOf(pieces, boxes) {
  const out = new Map();
  const frames = [];
  for (const { path } of pieces.flatMap((p) => p.shapes || [])) {
    let points = [];
    let isAslant = false;
    for (const { op, points: own = [] } of path || []) {
      if (op === 'm' || op === 're') { points = []; isAslant = false; }
      const before = points.at(-1);
      points.push(...own);
      // the box around a triangle holds what stands beside it
      const [from, to] = op === 'h' ? [before, points[0]] : [before, own[0]];
      if ((op === 'l' || op === 'h') && from && to && Math.min(Math.abs(from[0] - to[0]), Math.abs(from[1] - to[1])) > 1) isAslant = true;
      if ((op === 're' || op === 'h') && points.length > 1 && !isAslant) frames.push(boxAround(points.map(([x, y]) => [x, y, x, y])));
    }
  }
  if (frames.length > MOST_FRAMES) return out;
  const isIn = (b, f) => b[0] > f[0] - 1 && b[2] < f[2] + 1 && b[1] > f[1] - 1 && b[3] < f[3] + 1;
  const area = (f) => (f[2] - f[0]) * (f[3] - f[1]);
  frames.sort((a, b) => area(a) - area(b));
  const held = frames.map(() => []);
  boxes.forEach((b, i) => { const n = frames.findIndex((f) => isIn(b, f)); if (n >= 0) held[n].push(i); });
  held.forEach((own, n) => {
    if (own.length < 2 || held.some((o, k) => k < n && o.length && isIn(frames[k], frames[n]))) return;
    for (const i of own) out.set(i, frames[n]);
  });
  return out;
}
const MOST_FRAMES = 300;

/** The boxes of what is drawn at once: a line is made of points, each a piece of its own, and painted with the last. */
function pathsOf(pieces) {
  const out = [];
  let points = [];
  const end = () => { if (points.length) out.push(boxAround(points)); points = []; };
  for (const p of pieces) {
    if (isText(p)) end();
    else { if (p.box) points.push(p.box); if (p.shapes?.length) end(); }
  }
  end();
  return out;
}

/** From above, each row from the left; those of one `frame` together. */
function inRows(list) {
  const groups = [...Map.groupBy(list, (x) => x.frame || x).values()].map((own) => (own.length > 1 ? { own, frame: true, top: maxOf(own.map((x) => x.top)), left: minOf(own.map((x) => x.left)), size: own[0].size, box: boxAround(own.map((x) => x.box)) } : own[0]));
  const rows = rowsOf(groups).flatMap((row) => row.sort((a, b) => a.left - b.left));
  return groups.length === list.length ? rows : rows.flatMap((x) => (x.frame === true ? rowsOf(x.own).flatMap((row) => row.sort((a, b) => a.left - b.left)) : [x]));
}

/** Words that stand turned beside several rows are in none of them: at the left they come first, at the right last. */
function turnedAside(list) {
  const isTurned = (x) => { const f = x.pieces[0][0].frame; return !!f && Math.abs(f[0]) < 0.01 && Math.abs(f[1]) > 0.5; };
  const aside = list.filter((x) => !x.frame && isTurned(x) && list.filter((o) => o !== x && o.box[1] < x.box[3] && o.box[3] > x.box[1]).length > 1);
  if (!aside.length || aside.length === list.length) return list;
  const others = list.filter((x) => !aside.includes(x));
  const [from, to] = [minOf(others.map((x) => x.box[0])), maxOf(others.map((x) => x.box[2]))];
  const [before, behind] = [aside.filter((x) => x.box[2] <= from + 1), aside.filter((x) => x.box[0] >= to - 1)];
  return [...before, ...list.filter((x) => !before.includes(x) && !behind.includes(x)), ...behind];
}

function rowsOf(list) {
  const rows = [];
  const middle = (x) => (x.box[1] + x.box[3]) / 2;
  for (const x of [...list].sort((a, b) => b.top - a.top)) {
    const last = rows.at(-1);
    // a box with a fraction stands a little higher, one without a power a little lower
    const isBeside = last && last.at(-1).top - x.top < Math.max(0.5 * x.size, 3.2) && last[0].top - x.top < Math.max(0.8 * x.size, 3.2);
    // one line stands in the middle of a box beside it that has three
    const row = isBeside ? last : rows.find((r) => Math.abs(middle(r[0]) - middle(x)) < 0.3 * x.size && !r.some((o) => o.box[0] < x.box[2] && o.box[2] > x.box[0]));
    if (row) row.push(x); else rows.push([x]);
  }
  return rows;
}

/** A row with nothing below each other, from the left, however high each stands: the name of a row is lower than what is written above its arrows. */
function inOneRow(units) {
  const sorted = [...units].sort((a, b) => a.box[0] - b.box[0]);
  return sorted.every((u, i) => !i || u.box[0] > sorted[i - 1].box[2]) ? sorted : null;
}

/** A blank between two drawings beside each other, and how much of the whole each of them is at least. */
const CHANNEL = 4;
const PANEL = 0.1;

/**
 * Where a blank goes through all `boxes` from one side to the other: the
 * places between parts of which isPart(from, to) is true. `i`: 0 for parts
 * beside each other, 1 for those above each other.
 */
function blanksIn(boxes, i, isPart) {
  const parts = [];
  for (const b of [...boxes].sort((a, b) => a[i] - b[i])) {
    const last = parts.at(-1);
    if (last && b[i] - last.to <= CHANNEL) last.to = Math.max(last.to, b[i + 2]); else parts.push({ from: b[i], to: b[i + 2] });
  }
  // what is no drawing by itself, a name at the end of an axis, belongs to what is nearer
  for (let n = parts.findIndex((p) => !isPart(p.from, p.to)); n >= 0 && parts.length > 1; n = parts.findIndex((p) => !isPart(p.from, p.to))) {
    const [before, behind] = [n ? parts[n].from - parts[n - 1].to : Infinity, n + 1 < parts.length ? parts[n + 1].from - parts[n].to : Infinity];
    const at = before <= behind ? n - 1 : n;
    parts.splice(at, 2, { from: parts[at].from, to: parts[at + 1].to });
  }
  return parts.slice(1).map((p, n) => (parts[n].to + p.from) / 2);
}

/** Labels that stand in three rows or more of as many each, one below the other, with or without names above the columns: `panels` with these rows instead, unless each column is a drawing. */
function inGrid(units, panels) {
  if (units.length < 9 || units.length > 80) return panels;
  const middle = (u) => (u.box[0] + u.box[2]) / 2;
  const rows = rowsOf(units).map((row) => [...row].sort((a, b) => middle(a) - middle(b)));
  const body = rows.at(-1).length === rows[0].length ? rows : rows.slice(1);
  const wide = body[0]?.length;
  if (body.length < 3 || body.length > MOST_PARTS || wide < 3 || body.some((r) => r.length !== wide || r.some((u, i) => Math.abs(middle(u) - middle(body[0][i])) > 0.8 * u.size))) return panels;
  if (body.flat().every((u) => NUMBER.test(u.own[0].text)) || body[0].every((u) => /^\([a-z]\)/.test(u.own[0].text)) || (panels.way === 'beside' && panels.count === wide)) return panels;
  // the columns of two drawings beside each other have more between them
  const gaps = body[0].slice(1).map((u, i) => middle(u) - middle(body[0][i])).sort((a, b) => a - b);
  if (gaps.at(-1) > 2 * gaps[0]) return panels;
  const head = body === rows ? [] : rows[0].map((u) => Object.assign(u, { part: -1 }));
  return { list: [...head, ...body.flatMap((r, n) => r.map((u) => Object.assign(u, { part: n })))], way: 'below', count: body.length, isGrid: true };
}

/**
 * In rows, and of several drawings beside each other one after the other: a
 * `list` of the units, each with the number of its `part` (-1 above and
 * Infinity below all of them), and how many there are which `way`. `strokes`:
 * the boxes of what is drawn.
 */
function inPanels(units, strokes) {
  const whole = (list) => ({ list, count: 1 });
  if (!strokes.length || units.length < 4) return whole(inRows(units));
  const [, low, , high] = boxAround(strokes);
  // a line above or below all of it may go across
  const isOutside = (u) => u.box[1] > high || u.box[3] < low;
  const inner = [...strokes, ...units.filter((u) => !isOutside(u)).map((u) => u.box)];
  const [left, , right] = boxAround(inner);
  const holds = (i, from, to, least) => strokes.some((s) => s[i] >= from && s[i + 2] <= to) && units.filter((u) => !isOutside(u) && u.box[i] >= from && u.box[i + 2] <= to).length >= least;
  // the frame of a label of one line is no drawing
  const isFrame = (s) => units.some((u) => u.box[3] - u.box[1] < 1.2 * u.size && [0, 1].every((k) => u.box[k] >= s[k] - 1 && u.box[k + 2] <= s[k + 2] + 1 && u.box[k] - s[k] < 1.5 * u.size && s[k + 2] - u.box[k + 2] < 1.5 * u.size));
  // rows of small drawings are read as rows
  const hasName = (from, to) => units.some((u) => u.box[3] > from - 1.5 * u.size && u.box[1] < to + 1.5 * u.size);
  const isDrawing = (from, to) => strokes.some((s) => s[1] >= from && s[3] <= to && s[3] - s[1] > 8 && s[2] - s[0] > 8 && !isFrame(s));
  const rows = blanksIn(inner, 1, (from, to) => hasName(from, to) && isDrawing(from, to));
  // a row without a label would be missing in their number
  // and one whose only name hangs below it may be the last part of the one above
  const isEach = blanksIn(inner, 1, () => true).length === rows.length && blanksIn(inner, 1, (from, to) => holds(1, from, to, 1) && isDrawing(from, to)).length === rows.length;
  // a drawing and its legend are no two drawings, nor is one beside two that an arrow joins
  const areAlike = (cuts, i) => {
    const at = [minOf(inner.map((b) => b[i])), ...cuts, maxOf(inner.map((b) => b[i + 2]))];
    const wide = cuts.map((c, k) => c - at[k]).concat(at.at(-1) - at.at(-2));
    return maxOf(wide) < 1.7 * minOf(wide);
  };
  if (rows.length) {
    const at = (y) => rows.filter((e) => e < y).length;
    const parts = Map.groupBy(units, (u) => at(u.box[1]));
    const drawn = Map.groupBy(strokes, (s) => at(s[1]));
    const list = [...parts].sort(([a], [b]) => b - a).flatMap(([n, part], i) => (inOneRow(part) || inPanels(part, drawn.get(n) || []).list).map((u) => Object.assign(u, { part: i })));
    return { list, way: 'below', count: isEach && areAlike(rows, 1) ? parts.size : 1 };
  }
  // the marks of a legend in two rows are no drawings
  const isHigh = (from, to) => { const own = strokes.filter((s) => s[0] >= from && s[2] <= to); return own.length > 0 && maxOf(own.map((s) => s[3])) - minOf(own.map((s) => s[1])) > 2.8 * units[0].size; };
  // the names of its corners stand around what is drawn
  const isNamed = (from, to) => units.filter((u) => u.box[0] >= from && u.box[2] <= to).length > 1;
  const cuts = [left, ...blanksIn(inner, 0, () => true), right];
  // a drawing is about as wide as those beside it, however long the arrows between them are
  const widest = maxOf(cuts.slice(1).map((to, n) => (isNamed(cuts[n], to) ? to - cuts[n] : 0)));
  const isPanel = (from, to) => to - from > Math.max(PANEL * (right - left), Math.min(4 * units[0].size, widest)) && to - from > 0.35 * widest && strokes.some((s) => s[0] >= from && s[2] <= to) && isNamed(from, to) && isHigh(from, to);
  // drawings that nearly touch, with the same names at the same places in each
  const again = placesAgain(units).filter((x) => !inner.some((b) => b[0] < x - 8 && b[2] > x + 8));
  if (again.length) {
    const all = [...cuts.slice(1, -1).filter((c) => !again.some((x) => Math.abs(c - x) < 8)), ...again].sort((a, b) => a - b);
    const parts = [left, ...all, right].slice(1).map((to, n) => ({ from: [left, ...all][n], to }));
    if (parts.every(({ from, to }) => isHigh(from, to) && units.some((u) => u.box[0] >= from - 1 && u.box[2] <= to + 1)) && areAlike(all, 0) && units.every((u) => parts.some(({ from, to }) => u.box[0] >= from - 1 && u.box[2] <= to + 1))) {
      return { list: parts.flatMap(({ from, to }, n) => inRows(units.filter((u) => u.box[0] >= from - 1 && u.box[2] <= to + 1)).map((u) => Object.assign(u, { part: n }))), way: 'beside', count: parts.length };
    }
  }
  const ends = blanksIn(inner, 0, isPanel);
  // an arrow with its words between two drawings stands in neither
  // or lies there by itself and touches one of them: its words are that one's no more than the other's
  const isLoose = (s) => {
    const n = ends.filter((e) => e < (s[0] + s[2]) / 2).length;
    const own = strokes.filter((o) => o !== s && o[3] - o[1] > 6 && ends.filter((e) => e < (o[0] + o[2]) / 2).length === n);
    // an axis begins where the other one does
    const isAxis = own.some((o) => o[2] - o[0] < 6 && [s[0], s[2]].some((x) => Math.abs(x - (o[0] + o[2]) / 2) < 4) && s[1] > o[1] - 4 && s[3] < o[3] + 4);
    return !isAxis && s[3] - s[1] < 6 && s[2] - s[0] > 12 && own.length > 0 && (s[0] < minOf(own.map((o) => o[0])) - 8 || s[2] > maxOf(own.map((o) => o[2])) + 8);
  };
  const isBetween = cuts.slice(1).map((to, n) => !isPanel(cuts[n], to));
  // the arrow from one to the other has a place of its own, and its words with it
  const isClear = isBetween.length === 3 && isBetween.join() === 'false,true,false' && ends.length === 1 && !strokes.some((s) => isLoose(s) && !(s[0] >= cuts[1] - 1 && s[2] <= cuts[2] + 1));
  const isJoined = cuts.slice(1).some((to, n) => holds(0, cuts[n], to, 1) && isBetween[n]) || strokes.some(isLoose);
  if (!ends.length) return whole(inRows(units));
  // the root of a tree, from which a line goes to each half, is a joint and no blank between two drawings
  const isJoint = (u) => { const near = 1.2 * u.size; const isAt = (s) => s[3] > u.box[1] - near && s[1] < u.box[3] + near; return strokes.some((s) => s[2] <= u.box[0] + 1 && s[2] > u.box[0] - near && isAt(s)) && strokes.some((s) => s[0] >= u.box[2] - 1 && s[0] < u.box[2] + near && isAt(s)); };
  if (ends.length === 1 && units.some((u) => units.every((o) => o === u || o.box[3] < u.box[1]) && isJoint(u))) return whole(inRows(units));
  const panels = [...ends, Infinity].map(() => []);
  const across = [];
  const between = new Map();
  // the entries of one legend below all of them, each with its sample before it
  const lowest = minOf(units.map((u) => u.box[1]));
  const last = units.filter((u) => u.box[1] - lowest < 0.4 * u.size);
  const hasSample = (u) => strokes.some((s) => s[2] < u.box[0] + 1 && s[2] > u.box[0] - 2 * u.size && s[2] - s[0] > 0.9 * u.size && s[2] - s[0] < 5 * u.size && s[3] - s[1] < 1.5 * u.size && s[1] < u.box[3] && s[3] > u.box[1] - 1);
  const isLegend = last.length > 1 && last.every(hasSample) && new Set(last.map((u) => ends.filter((e) => e < u.box[0]).length)).size > 1;
  // headings in one row over more columns than there are parts: what seemed one drawing is more, and nobody knows where each begins
  const heads = rowsOf(units)[0];
  const spans = (u) => ends.some((e) => u.box[0] < e && u.box[2] > e);
  if (heads.length === ends.length + 2 && heads.filter(spans).length === 1 && heads.every((u) => u.own.length === 1 && u.own[0].kind === 'words')) return whole(inRows(units));
  for (const u of units) {
    if (isLegend && last.includes(u)) { across.push(u); continue; }
    // the words at an arrow from one drawing to the next
    const way = cuts.slice(1).findIndex((to, n) => u.box[0] >= cuts[n] && u.box[2] <= to);
    if (way > 0 && way < cuts.length - 2 && isJoined && !isOutside(u) && !isPanel(cuts[way], cuts[way + 1])) {
      const n = ends.filter((e) => e < (u.box[0] + u.box[2]) / 2 || (e >= cuts[way] && e <= cuts[way + 1])).length;
      if (!between.has(n)) between.set(n, []);
      between.get(n).push(u);
      continue;
    }
    const at = (x) => ends.filter((e) => e < x).length;
    // a name that is wider than its drawing is no name of all
    const sides = [left, ...ends, right];
    const middle = (u.box[0] + u.box[2]) / 2;
    const n = at(middle);
    const width = sides[n + 1] - sides[n];
    const isOverOne = Math.abs(middle - (sides[n] + sides[n + 1]) / 2) < 0.15 * width && u.box[2] - u.box[0] < 1.3 * width;
    // nor is the heading of one part, beside that of another: (b) may begin before what it names
    const peers = units.filter((v) => v !== u && Math.abs(v.top - u.top) < 0.5 * u.size && at(v.box[0]) === at(v.box[2])).map((v) => at(v.box[0]));
    const mine = isMarked(u.own[0]) ? at(u.box[2]) : !peers.length ? null : !peers.includes(n) ? n : !peers.includes(at(u.box[2])) ? at(u.box[2]) : null;
    if (at(u.box[0]) === at(u.box[2]) || isOverOne) panels[n].push(u); else if (mine !== null) panels[mine].push(u); else across.push(u);
  }
  // one of (a), (b) … in each says what is a part, whatever lies between them
  const isEachMarked = panels.length > 1 && !between.size && panels.every((own) => own.filter((u) => isMarked(u.own[0])).length === 1) && !isMarkedTwice(panels[0].concat(across)) && new Set(panels.map((own) => own.find((u) => isMarked(u.own[0])).own[0].words().trim().slice(0, 3))).size === panels.length;
  // (a) is heard before what it names, also where it stands below
  const inPart = (list, part) => { const rows = inRows(list); const mark = isEachMarked && rows.find((u) => isMarked(u.own[0])); return (mark ? [mark, ...rows.filter((u) => u !== mark)] : rows).map((u) => Object.assign(u, { part })); };
  const count = (isEachMarked || (isClear ? Math.max(cuts[1] - left, right - cuts[2]) < 1.7 * Math.min(cuts[1] - left, right - cuts[2]) : areAlike(ends, 0) && !isJoined)) && !panels.some(isMarkedTwice) ? panels.length : 1;
  // more than the words at an arrow are part of a drawing, and nobody knows of which
  if (count > 1 && [...between.values()].some((own) => own.length > 2)) return whole(inRows(units));
  // (a) and (b) over three parts: one of these has a title that stands over two
  const marks = panels.map((own) => own.some((u) => isMarked(u.own[0])));
  if (marks.filter(Boolean).length > 1 && marks.includes(false)) return whole(inRows(units));
  return { list: [...inPart(across.filter((u) => u.box[1] > high && !(isLegend && last.includes(u))), -1), ...panels.flatMap((own, n) => [...inPart(between.get(n) || [], n - 0.5), ...inPart(own, n)]), ...inPart(across.filter((u) => u.box[1] <= high || (isLegend && last.includes(u))), Infinity)], way: 'beside', count };
}

/** The places between drawings beside each other that have the same names in the same rows, as far from each other in each: 1 and 2 at the corners of three circles. */
function placesAgain(units) {
  const rows = [];
  for (const own of Map.groupBy(units.filter((u) => u.own.length === 1), (u) => u.own[0].text).values()) {
    for (const u of own) { const row = rows.find((r) => r[0].own[0].text === u.own[0].text && Math.abs(r[0].box[1] - u.box[1]) < 0.6 * u.size); if (row) row.push(u); else rows.push([u]); }
  }
  for (const r of rows) r.sort((a, b) => a.box[0] - b.box[0]);
  const alike = [...Map.groupBy(rows.filter((r) => r.length > 1), (r) => r.length)].sort(([a], [b]) => b - a).find(([n, list]) => list.length >= (n > 2 ? 2 : 3));
  if (!alike) return [];
  const list = alike[1].sort((a, b) => a[0].box[0] - b[0].box[0]);
  const [first, last] = [list[0], list.at(-1)];
  const isSame = list.every((r) => r.every((u, i) => Math.abs((u.box[0] - first[i].box[0]) - (r[0].box[0] - first[0].box[0])) < 4));
  if (!isSame || last[0].box[0] - first[0].box[2] < 3 * first[0].size) return [];
  return first.slice(1).map((u, i) => (Math.max(...list.map((r) => r[i].box[2])) + Math.min(...list.map((r) => r[i + 1].box[0]))) / 2).filter((x, i) => x > last[i].box[2] && x < first[i + 1].box[0]);
}

/** Whether a label begins with (a), as the title of a part does. */
const isMarked = (x) => /^\s*\([a-z]\)/.test(x.words?.() || '');
/** Whether (a) and (b) both stand among these. */
const isMarkedTwice = (units) => new Set(units.flatMap((u) => u.own || [u]).flatMap((x) => /^\s*\(([a-z])\)/.exec(x.words?.() || '')?.[1] || [])).size > 1;

/** Each word once, with how often it stands there. */
function onceEach(labels, all = labels) {
  // in rows of as many, one above the other, the second of each stand together: none is left out
  const rows = labels.length < 60 && labels.every((x) => x.top !== undefined) ? rowsOf(labels) : [];
  if (rows.length > 1 && rows[0].length > 1 && rows.every((r) => r.length === rows[0].length)) return labels.map((x) => x.words()).filter(Boolean);
  // the same in two frames, or in two drawings beside each other, are not two of one
  const frames = new Map();
  for (const x of labels) if (x.frame || x.part !== undefined) frames.set(x.text, (frames.get(x.text) || new Set()).add(x.frame || x.part));
  // nor are the dots of two rows
  if (labels.length < 40 && ([...frames.values()].some((f) => f.size > 1) || labels.filter((x) => x.isDots).length > 1)) return labels.map((x) => x.words()).filter(Boolean);
  const times = new Map();
  for (const x of labels) { const words = x.words(); if (words) times.set(words, (times.get(words) || 0) + 1); }
  // a Yes that is told with its arrow is one of them too
  for (const x of all) if (x.role === 'link' && !labels.includes(x) && times.has(x.words())) times.set(x.words(), times.get(x.words()) + 1);
  return [...times].map(([words, n]) => (n > 1 ? `${words} (${n} times)` : words));
}

/** The labels in words, as they stand: "the labels A, B", or for several drawings those of each. */
function sayLabels(told, labels, placed, numbersOf = new Map()) {
  const { way, count, isGrid } = labels;
  const list = isGrid ? told.map((x) => x.words()).filter(Boolean) : onceEach(told, labels);
  if (!list.length) return '';
  const parts = Map.groupBy(told, (x) => x.part);
  const inner = [...Array(count || 0).keys()];
  if (count > 1 && count <= MOST_PARTS && inner.every((n) => parts.has(n)) && list.length > count) {
    const nameOf = (n) => (n === -1 ? 'above all' : n === 0.5 ? 'between them' : n === Infinity ? 'below all' : placeOfPart(n, way, count));
    return `labels ${PLACES[way][count] ? '' : `in ${count} ${way === 'below' ? 'rows' : 'columns'}; `}${[-1, 0, 0.5, ...inner.slice(1), Infinity].filter((n) => parts.has(n)).map((n) => `${nameOf(n)}: ${[(isGrid ? parts.get(n).map((x) => x.words()) : onceEach(parts.get(n))).join(', ') + (numbersOf.has(n) ? ` and ${numbersIn(numbersOf.get(n))}` : ''), placed.get(n)].filter(Boolean).join('; ')}`).join('; ')}`;
  }
  return `the label${list.length > 1 ? 's' : ''} ${list.join(', ').replace(/:, /g, ', ')}`;
}

/** Numbers that fill the places of a grid, a row after the other; '' for others. */
function sayGrid(numbers) {
  if (numbers.length < 4 || numbers.length > 30) return '';
  const rows = [];
  for (const x of [...numbers].sort((a, b) => b.box[1] - a.box[1])) { if (rows.length && Math.abs(rows.at(-1)[0].box[1] - x.box[1]) < 0.3 * x.size) rows.at(-1).push(x); else rows.push([x]); }
  for (const row of rows) row.sort((a, b) => a.box[0] - b.box[0]);
  const middle = (x) => (x.box[0] + x.box[2]) / 2;
  if (rows.length < 2 || rows[0].length < 2 || rows.some((r) => r.length !== rows[0].length || r.some((x, i) => Math.abs(middle(x) - middle(rows[0][i])) > 0.3 * x.size))) return '';
  return `numbers in ${rows.length} rows: ${rows.map((r) => r.map((x) => x.words()).join(', ')).join('; ')}`;
}

/** Of more numbers in a line only the first and the last are told, where they have the same steps. */
const MOST_IN_LINE = 8;
const isTenfold = (ratio) => Math.abs(ratio - 10) < 1e-6 || Math.abs(ratio - 0.1) < 1e-8;
const isEven = (line) => { if (line.slice(1).every((x, n) => isTenfold(worth(x) / worth(line[n])))) return true; const steps = line.slice(1).map((x, n) => worth(x) - worth(line[n])); return steps.every((step) => Math.abs(step - steps[0]) < 1e-6 * Math.abs(steps[0])); };

/** Numbers that rise or fall in a line, from which to which and in what direction. */
function sayScales(scales) {
  // rows of numbers from the top
  const across = scales.filter((s) => s.isAcross).sort((a, b) => b[0].box[1] - a[0].box[1]);
  const lines = [...across, ...scales.filter((s) => !s.isAcross)].map((s) => {
    const isDown = !s.isAcross && s.way < 0;
    const [first, end] = isDown ? [s.at(-1), s[0]] : [s[0], s.at(-1)];
    const all = isDown ? [...s].reverse() : [...s];
    // 5, 6, 7 are those from 5 to 7; what leaves some out, as 1, 5, 6, 7, is told one by one
    const isWhole = all.every((x, n) => !n || Math.abs(Math.abs(worth(x) - worth(all[n - 1])) - 1) < 1e-9 || (/10[-−–]?\d+$/.test(x.text) && isTenfold(worth(x) / worth(all[n - 1])))) || all.length > MOST_IN_LINE;
    const [before, behind] = [s.before, s.behind].map((x) => (x ? x.words() : ''));
    return `numbers ${before ? `${before}, ` : ''}${isWhole ? `${first.words()} to ${end.words()}` : all.map((x) => x.words()).join(', ')}${behind ? `, ${behind}` : ''} ${s.isAcross ? 'from left to right' : isDown ? 'from top to bottom' : 'from bottom to top'}`;
  });
  const times = new Map();
  for (const l of lines) times.set(l, (times.get(l) || 0) + 1);
  return [...times].map(([l, n]) => (n > 1 ? `${l} (${n} times)` : l));
}
/** More such lines than this are only counted as numbers. */
const MOST_SCALES = 4;

/** Numbers that are not told one by one, without how many: what TeX runs together would be counted as one. */
const numbersIn = (list, other = '') => (list.length > 1 ? `${other}numbers` : `the ${other}number ${list[0].words()}`);

/** Whether lines are drawn that go from one place to another, and not only round something or as the bar of a fraction in a label, which may be a little wider than it. */
function hasLines(pieces, labels, fonts) {
  // those of LaTeX's picture that go aslant are characters
  if (pieces.some((p) => isText(p) && /^linew?\d/.test(fonts[p.font] || ''))) return true;
  const isIn = ([x, y], [x0, y0, x1, y1]) => x > x0 - 12 && x < x1 + 12 && y > y0 && y < y1;
  return pieces.some((p) => p.shapes?.some(({ op, path }) => {
    if (!/^[sS]$/.test(op) || !path?.length || path.some((x) => x.op === 'h' || x.op === 're')) return false;
    const points = path.flatMap((x) => x.points);
    const [first, last] = [points[0], points.at(-1)];
    return points.length > 1 && Math.hypot(first[0] - last[0], first[1] - last[1]) > 10 && !labels.some((x) => x.box && isIn(first, x.box) && isIn(last, x.box));
  }));
}

const MOST_TIPS = 400;
/** Whether the corners are those of a square that stands level. */
const isUpright = (points) => new Set(points.map(([x]) => x.toFixed(1))).size < 3 && new Set(points.map(([, y]) => y.toFixed(1))).size < 3;
/** Whether a small shape is a tip upon a line it does not end, as the arrows of momenta have: along the line it is pointed, not alike on both sides. */
function isTipOn(points, box, [a, b]) {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (long < 1) return false;
  const [cos, sin] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  const [x, y] = [(box[0] + box[2]) / 2 - a[0], (box[1] + box[3]) / 2 - a[1]];
  if (Math.abs(y * cos - x * sin) > 0.8 || x * cos + y * sin < 0 || x * cos + y * sin > long) return false;
  const along = points.map(([u, v]) => (u - a[0]) * cos + (v - a[1]) * sin);
  const across = points.map(([u, v]) => (v - a[1]) * cos - (u - a[0]) * sin);
  const [from, to] = [minOf(along), maxOf(along)];
  const wide = (at) => { const near = across.filter((_, i) => Math.abs(along[i] - at) < 0.2 * (to - from)); return near.length ? maxOf(near) - minOf(near) : 0; };
  const [one, other] = [wide(from), wide(to)].sort((p, q) => p - q);
  return to - from > 1 && other > 1.5 && one < 0.4 * other;
}

/** The fonts Xy-pic takes its tips from. */
const XY_TIP = /^xy(?:[ab]tip|(?:cm|eu|lu)[ab]t)/i;

/** Whether a drawing is a file that Matplotlib wrote, without an arrow: its triangles are the marks of a curve. */
function isOfMarks(labels, builder) {
  const file = builder.event(labels[0].last.moment)?.file;
  if (!/\.pgf$/.test(builder.source.files[file] || '')) return false;
  return !builder.source.lines(file).some((line) => /arrow/i.test(line.replace(/%.*/, '')));
}

/** The places of the tips of arrows: small areas that are no circles or boxes, or small open strokes, each at the end of a line or upon it. */
function tipsOn(pieces, builder) {
  const lines = [];
  const small = [];
  const ways = [];
  const out = [];
  for (const p of pieces) {
    // Xy-pic has its tips in a font
    if (isText(p) && XY_TIP.test(builder.record.fonts[p.font] || '')) out.push([p.px, p.py, p.px, p.py]);
    for (const { op, path, width = 1 } of p.shapes || []) {
      if (!path?.length) continue;
      const points = path.flatMap((x) => x.points || []);
      if (points.length < 2) continue;
      const box = boxAround(points.map(([x, y]) => [x, y, x, y]));
      const [wide, high] = [box[2] - box[0], box[3] - box[1]];
      const curves = path.filter((x) => x.op === 'c').length;
      const isRound = curves > 3 && Math.abs(wide - high) < 0.3;
      const isOpen = /^[sS]$/.test(op) && !path.some((x) => x.op === 'h' || x.op === 're');
      if (Math.max(wide, high) < (isOpen ? Math.min(Math.max(11.5, 10 * width), 25) : 15) && Math.max(wide, high) > 1 && Math.min(wide, high) > 0.5 && path.length > 2 && path.length < 9 && path.filter((x) => x.op === 'm').length === 1 && !isRound && (isOpen || !/^[sSn]$/.test(op)) && !isUpright(points)) small.push(Object.assign(box, { points }));
      else if (isOpen) {
        for (const at of [points[0], points.at(-1)]) lines.push(at);
        for (const [i, x] of path.entries()) {
          const [a, own] = [path[i - 1]?.points?.at(-1), x.points || []];
          if (a && x.op === 'l') ways.push([a, own[0]]);
          // a curve as short lines
          if (a && x.op === 'c' && own.length === 3) {
            const at = (t) => [0, 1].map((k) => (1 - t) ** 3 * a[k] + 3 * (1 - t) ** 2 * t * own[0][k] + 3 * (1 - t) * t * t * own[1][k] + t ** 3 * own[2][k]);
            for (let n = 0; n < 12; n++) ways.push([at(n / 12), at((n + 1) / 12)]);
          }
        }
      }
    }
  }
  if (small.length > MOST_TIPS || lines.length > 4 * MOST_TIPS || ways.length > 40 * MOST_TIPS) return out;
  for (const box of small) if ((lines.some(([x, y]) => x > box[0] - 2 && x < box[2] + 2 && y > box[1] - 2 && y < box[3] + 2) || ways.some((w) => isTipOn(box.points, box, w))) && !out.some((o) => o.every((v, i) => Math.abs(v - box[i]) < 0.5))) out.push(box);
  return out;
}

/** Whether what is said of a line names labels: where lines are told from one to the other, these name them; the name of an axis is none of them. */
const namesLabels = (l) => / (?:from|through) /.test(` ${l}`) && !/ at its end$| a label to itself$| not told$/.test(l);

/**
 * The words for what stands in a drawing: its axes, then its labels as they
 * stand on the page if they are few, with the numbers that are no axis's
 * scale; else how many there are. '' for a drawing without words.
 */
function wordsOfDrawing(pieces, builder, isPicture = false) {
  const unseen = new Set(unseenIn(pieces));
  if (unseen.size) {
    for (const p of unseen) { const formula = formulaOf(p, builder); if (formula) holdsUnseen.add(formula); }
    pieces = pieces.filter((p) => !unseen.has(p));
  }
  const labels = labelsIn(pieces, builder);
  const scales = scalesIn(labels);
  const own = [...axesIn(labels, scales, builder), ...treesIn(labels, builder)];
  // the plots above are told by the order of their labels
  if (!own.length) labels.splice(0, labels.length, ...[...Map.groupBy(labels, (x) => x.part).values()].flatMap(turnedAside));
  const tips = tipsOn(pieces, builder);
  const links = own.length ? [] : linksIn(labels, builder, tips);
  // parts that lines join are no drawings beside each other
  if (labels.isJoined && labels.count > 1) {
    for (const x of labels) x.part = undefined;
    labels.splice(0, labels.length, ...inRows(labels));
    labels.count = 1;
  }
  // a drawing whose source is not known, as that of a macro
  if (!own.length && !links.length && labels.length && (hasLines(pieces, labels, builder.record.fonts) || hasRounds(pieces, labels))) links.push(tips.length && !labels.isWithoutHeads && !isOfMarks(labels, builder) ? 'the lines and arrows are not told' : 'the lines are not told');
  // what is told of lines is certain, but where most labels have no place in it, it would sound like the whole
  const isSure = (x) => !!(x.isNamed || x.role || isBoxed(x, labels, closedIn(pieces)));
  const ofPage = labels.filter((x) => (x.kind === 'words' || x.kind === 'number') && !x.isDots);
  if (links.some(namesLabels) && 2 * ofPage.filter(isSure).length < ofPage.length) {
    for (const x of labels) { if (x.role === 'link' && !x.isAtEnd) x.role = undefined; x.isNamed = false; }
    const arrows = links.filter((l) => / at its end$/.test(l));
    links.splice(0, links.length, ...arrows, `${arrows.length ? 'other' : 'the'} ${tips.length && !labels.isWithoutHeads ? 'lines and arrows' : 'lines'} are not told`);
  }
  const placed = own.length ? new Map() : axesByPlace(labels, scales, pathsOf(pieces));
  // a legend drawn by hand beside the plots an author typed
  const hung = own.some((w) => w.startsWith('panel ')) && !own.some((w) => /legend: /.test(w)) ? entriesOf(labels.filter((x) => !x.isNamed), pathsOf(pieces)) : [];
  if (hung.length) own.splice(own.findLastIndex((w) => w.startsWith('panel ')) + 1, 0, `legend for all panels: ${hung.map((x) => x.words()).join(', ')}`);
  for (const x of hung) x.role = 'legend';
  const named = labels.filter((x) => x.kind && !x.role);
  // dots in a plot say that more of its lines follow
  const free = named.some((x) => !x.isDots) || (own.length && named.length < 3) ? named : [];
  // by their letters: a large drawing has thousands, and nobody hears them
  const different = (list) => new Set(list.map((x) => x.text)).size;
  const words = different(free.filter((x) => x.kind === 'words'));
  const areFewLabels = (list) => {
    const n = different(list);
    return n <= MOST_LABELS || (n <= MOST_SHORT && onceEach(list).join(' ').split(/\s+/).length < SHORT);
  };
  // numbers in a line are told by the first and the last; others are labels, but not the same again and again with nothing else
  const numbers = free.filter((x) => x.kind === 'number');
  const grid = !free.some((x) => x.kind !== 'number' || x.isValue) && sayGrid(free);
  const alone = numbers.filter((x) => !scales.some((s) => s.includes(x)));
  // 14, 24, 34, 44 among 11, 12, 22, 33 are names like these
  const isOfMany = (s) => { const [least, most] = [minOf(s.map(worth)), maxOf(s.map(worth))]; const step = (most - least) / (s.length - 1); return alone.filter((x) => worth(x) >= least - step && worth(x) <= most + step).length > s.length; };
  const hasMore = (s) => s.isAcross && free.some((x) => x.kind === 'number' && !s.includes(x) && Math.abs(x.box[1] - s[0].box[1]) < 0.35 * x.size && Math.abs(x.size - s[0].size) < 0.1 * x.size && x.box[0] > s[0].box[2] && x.box[2] < s.at(-1).box[0]);
  const inLines = scales.filter((s) => s.every((x) => !x.role) && !hasMore(s) && (s.length <= MOST_IN_LINE || isEven(s)));
  const hasFewLines = !grid && inLines.length <= MOST_SCALES;
  const scaled = hasFewLines ? inLines.filter((s) => !isOfMany(s)) : [];
  const inLine = new Set(scaled.flat());
  // a row of numbers that goes on at one end or both
  for (const s of scaled.filter((x) => x.isAcross)) {
    for (const x of free.filter((d) => d.isDots && !inLine.has(d) && d.pieces.length === 1 && Math.abs(d.box[1] - s[0].box[1]) < 0.6 * d.size)) {
      const [isBefore, isBehind] = [x.box[2] < s[0].box[0] && x.box[0] > s[0].box[0] - 8 * x.size && !s.before, x.box[0] > s.at(-1).box[2] && x.box[2] < s.at(-1).box[2] + 8 * x.size && !s.behind];
      if (!isBefore && !isBehind) continue;
      s[isBefore ? 'before' : 'behind'] = x;
      inLine.add(x);
    }
  }
  // the same few again and again, as the heights of a staircase, are no names
  const areFew = numbers.length < 7 || different(numbers) > 0.6 * numbers.length;
  const areLabels = areFew && !grid && (hasFewLines || !inLines.length) && !numbers.some((x) => x.isValue) && (words > 0 || different(numbers) === numbers.length);
  const told = [...(areLabels ? [free.filter((x) => !inLine.has(x))] : []), free.filter((x) => x.kind !== 'number' && !inLine.has(x)), free.filter((x) => x.kind === 'words')].find(areFewLabels) || [];
  let list = sayLabels(told, labels, placed);
  // what no line has and no box of its own may be the name of a line, a frame or a box: it stands apart
  const loose = links.some(namesLabels) && !labels.isGrid && /^the labels? /.test(list) ? told.filter((x) => !x.isDots && !isSure(x))
    // the titles of parts that are not told apart come first, and no label sounds like one of the part before it
    : /^the labels /.test(list) && !labels.isGrid && isMarkedTwice(told) ? told.filter((x) => !isMarked(x)) : [];
  const looseWords = loose.length < told.length ? onceEach(loose) : [];
  if (looseWords.length) list = sayLabels(told.filter((x) => !loose.includes(x)), labels, placed);
  const aside = looseWords.length ? `${looseWords.length > 1 ? 'other labels' : 'another label'}: ${looseWords.join(', ').replace(/:, /g, ', ')}` : '';
  const left = grid ? [] : free.filter((x) => !told.includes(x) && !x.isDots && !inLine.has(x) && (list || x.kind !== 'words'));
  // a plus sign in a circle, or ≥ 1 at an arrow, is no number
  const others = left.filter((x) => x.kind !== 'sign');
  let rest = others.length;
  // those of all parts are not of the last one
  const isApart = /^labels (?:on|in|above)/.test(list);
  const numbersOf = isApart && !scaled.length ? Map.groupBy(left.filter((x) => x.kind !== 'sign'), (x) => x.part) : new Map();
  if (numbersOf.size && [...numbersOf.keys()].every((n) => told.some((x) => x.part === n))) { list = sayLabels(told, labels, placed, numbersOf); rest = 0; }
  // of many labels those that no line names, as the notes beside a chart
  const joins = links.some(namesLabels);
  // or, where no line tells any, those that are whole sentences
  const isSentence = (x) => /^\P{L}*\p{Lu}.*\s.*[.!?]$/u.test(x.pieces.map(wordsOf).join(' ').trim()) && (x.words().match(/(?<!\p{L})\p{Ll}{2,}(?!\p{L})/gu) || []).length > 4;
  const unnamed = !list && words ? free.filter((x) => (x.kind === 'words' || (joins && x.isDots)) && (joins ? !x.isNamed : isSentence(x))) : [];
  const areTold = unnamed.length > 0 && areFewLabels(unnamed);
  const parts = [list || (words ? `many different labels${areTold ? `, among them: ${onceEach(unnamed).join(', ')}` : ''}` : ''), rest && !scaled.length ? numbersIn(others) : ''].filter(Boolean).join(isApart ? '; ' : ' and ');
  // @ and → by themselves in a list that sounds complete
  // a dot in a cell stands for something
  const hasSigns = left.some((x) => x.kind === 'sign') || told.some((x) => x.isHollow) || labels.filter((x) => !x.role && /^[·⋅.]$/.test(x.text)).length > 3 || ((list || rest) && labels.some((x) => !x.kind && !x.role && /[^\s\p{P}⏜-⏡○●◦∘•·∙]|@|&|%|#/u.test(x.text)));
  // of two drawings that are not told apart one alone may have axes
  const inAll = Math.max(...labels.map((x) => x.part).filter(Number.isInteger)) + 1;
  const said = [...own, ...(isApart ? [] : [...placed].flatMap(([n, words]) => words.split('; ').map((w) => (inAll > 1 ? `${placeOfPart(n, labels.way, inAll)}: ${w}` : w)))), placed.legend && (inAll > 1 && placed.legendOf !== null ? `${placeOfPart(placed.legendOf, labels.way, inAll)}: ${placed.legend}` : inAll > 1 ? placed.legend.replace('legend:', 'legend for all panels:') : placed.legend), parts, aside, grid, ...sayScales(scaled), rest && scaled.length ? numbersIn(others, 'other ') : ''].filter(Boolean);
  // "drawing with the lines are not told" is no sentence
  if (!list && words && !joins) links.unshift(areTold ? 'other labels are not told' : 'the labels are not told');
  else if (unnamed.length && !areTold) links.push('other labels are not told');
  if (!said.length && !own.length && pieces.some((p) => isText(p) && XY_TIP.test(builder.record.fonts[p.font] || ''))) return 'arrows';
  // / over an arrow strikes it, and ? is a question about it
  const hasStroke = labels.some((x) => /^[/?∕]$/.test(x.text));
  // of a picture with words on it that is said already
  const pictures = !isPicture && pieces.some((p) => isImage(p) && p.box && Math.min(p.box[2] - p.box[0], p.box[3] - p.box[1]) > PICTURE);
  const missing = [hasSigns || hasStroke ? 'other signs are not told' : '', ...unsaid(pieces, labels, own.length > 0), pictures ? 'pictures are not told' : '', (list && !/^labels in \d+ rows; .*row 1: /.test(labels.isGrid ? list : '')) || areTold ? sayDoubt(list ? told : unnamed, list || !labels.isGrid ? labels : {}, pieces, loose.some((x) => !isMarked(x)) && looseWords.length > 0) : ''];
  return said.length || links.some((l) => !/ not told$/.test(l)) ? gathered([...said, ...links, ...missing].filter(Boolean).join('; ')) : '';
}

/** A picture put into a drawing that is smaller than this, in points, is a sign in it. */
const PICTURE = 12;
/** So many labels that no line names, in more than one row and column, are heard as if those said together belonged together. */
const MOST_UNTIED = 3;
/** The same where they are letters at points and areas, as in a sketch of geometry: nobody expects a few of these in groups. */
const MOST_LETTERS = 6;

/** Whether a label fills a box by itself: what it is called, and nothing else's name. */
function isBoxed(x, labels, closed) {
  const [x0, y0, x1, y1] = x.box;
  return closed.some((f) => f[0] < x0 + 1 && f[1] < y0 + 1 && f[2] > x1 - 1 && f[3] > y1 - 1 && f[2] - f[0] < x1 - x0 + 12 * x.size && f[3] - f[1] < y1 - y0 + 5 * x.size
    && !labels.some((o) => o !== x && o.kind && (o.box[0] + o.box[2]) / 2 > f[0] && (o.box[0] + o.box[2]) / 2 < f[2] && (o.box[1] + o.box[3]) / 2 > f[1] && (o.box[1] + o.box[3]) / 2 < f[3]));
}

/** That it is not told how the labels belong together, where only the page shows it. */
function sayDoubt(told, labels, pieces, hasOthers = false) {
  const isAlong = (list, i) => { const at = list.map((x) => (x.box[i] + x.box[i + 2]) / 2); const from = list.map((x) => x.box[i]); return [at, from].some((v) => maxOf(v) - minOf(v) < 1.2 * list[0].size); };
  const free = told.filter((x) => !x.isNamed && !x.isDots && !x.role);
  const untied = [...Map.groupBy(free, (x) => (labels.count > 1 ? x.part : 0)).values()];
  const isLetter = (x) => /^[\p{L}\p{M}\p{N}'′*∗()]{1,6}$/u.test(x.text) && !/\p{L}{4}/u.test(x.text);
  const mostOf = (list) => (list.filter((x) => !isLetter(x)).length < 2 ? MOST_LETTERS : MOST_UNTIED);
  // dots stand for what goes on between two of them
  const hasDots = told.some((x) => x.isDots) && told.length > 3 && !isAlong(told, 0) && !isAlong(told, 1);
  const isApart = (list) => !isAlong(list, 0) && !isAlong(list, 1);
  // the same number or name twice, each at another place
  const hasTwins = (list) => list.length > 2 && new Set(list.map((x) => x.text)).size < list.length && isApart(list);
  // where lines are told from one box to another, a name that no line has and that fills no box is that of a line, a frame or a box
  const isOfOther = (x) => !isMarked(x) && x.part !== -1 && x.part !== Infinity && !isBoxed(x, labels, closedIn(pieces));
  const hasLoose = told.length > 2 && told.some((x) => x.isNamed) && Array.isArray(labels) && free.some(isOfOther);
  return hasOthers || hasDots || hasLoose || untied.some((list) => (list.length > mostOf(list) && isApart(list)) || hasTwins(list)) ? 'how they belong together is not told' : '';
}

const LEFT_OUT = /^(?:the )?((?:other )?(?:labels|lines|lines and arrows|arrows|arrows and other lines|signs|values|values and error bars|parts)|error bars|pictures|coloured areas|bars|marked points|a marked point|a circle|what is plotted|how they belong together) (?:is|are) not told$/;
/** All that is left out in one sentence at the end, where it would be several. */
function gathered(words) {
  // those of one panel are told and those of another not
  const parts = (/, values? |(?:horizontal|vertical) line.* at /.test(words) ? words.replace(/(^|; )the (values(?: and error bars)? are not told)/g, '$1other $2') : words).split('; ');
  const missing = [...new Set(parts.filter((p) => LEFT_OUT.test(p)))];
  return [...parts.filter((p) => !LEFT_OUT.test(p)), missing.length > 1 ? `not told: ${missing.map((p) => LEFT_OUT.exec(p)[1]).join(', ')}` : missing[0] || ''].filter(Boolean).join('; ');
}

/** The words in a picture, those that stand apart each on its own. By where TeX set them, which a turned box does not change. */
const wordsApart = (pieces, builder) => labelled(pieces, builder).map((label) => LONE[bare(label)] || wordsOfLabel(label, builder).replaceAll(PAUSE, ',')).filter(isTold);

module.exports = { wordsOfDrawing, wordsApart, labelled };
