/**
 * What is said of a drawing typed in TeX that has no description: the words
 * that stand in it, each label whole, its axes by their names, and how many
 * numbers there are. Nothing is said of what it shows.
 */
const { isText, leaf, textOf, wordsOf } = require('./elements.js');
const { boxAround, maxOf, minOf } = require('./lists.js');
const { kept } = require('./brackets.js');
const { axesIn, scalesIn, nodesAbove, bare, worth } = require('./plots.js');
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
const LONE = { '×': 'cross', '+': 'plus sign', '−': 'minus sign', '=': 'equals sign', '∗': 'star', '*': 'star', '⊗': 'circled times', '⊕': 'circled plus', '⊙': 'circled dot', '∪': 'cup', '∩': 'cap', '⊂': 'subset sign', '⊃': 'superset sign', '⊆': 'subset or equal sign', '⊇': 'superset or equal sign' };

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
const IN_FORMULA = /^([bBpvV]?matrix|smallmatrix|cases)\*?$/;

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
  for (const n of nodesAbove(p, builder)) {
    if (n.kind === 'V' && DRAWN.test(n.text)) break;
    // the matrix of a formula
    if (n.kind === 'M' && n.list) { cell = null; continue; }
    if (n.kind === 'A' && !(n.columns ??= maxOf(n.seq.filter((r) => r.kind === 'R').map((r) => r.seq.filter((c) => c.kind === 'C').length)))) continue;
    if (n.kind === 'C') cell ??= n;
    if (n.kind === 'A' && cell && n.columns < 2) cell = null;
    else if (n.kind === 'A' && cell) return cell;
  }
  return null;
}

/** The letters of a drawing as lists of pieces that stand together in a line; `paragraphOf`: paragraphsIn(). */
function labelled(pieces, builder, paragraphOf = null) {
  const labels = [];
  let last = null;
  // two formulas without a word between them are two labels, as at the marks of an axis
  const areApart = (a, b) => { const [one, other] = [formulaOf(a, builder), formulaOf(b, builder)]; return !!one && !!other && one !== other; };
  // nor are two nodes of TikZ close to each other one, 256 MB and 4 GB below an axis: each is moved to its place by itself. The letters of a word set along a path are, though each is a node
  const texts = pieces.filter((p) => isText(p) && p.text && p.x !== undefined);
  const areNodes = (i) => {
    const [a, b] = [texts[i - 1].frame, texts[i].frame];
    return !!a && !!b && a !== b && [0, 1, 2, 3].every((k) => a[k] === b[k]) && (texts[i - 2]?.frame === a || texts[i + 1]?.frame === b);
  };
  for (const [i, p] of texts.entries()) {
    const size = Math.max(p.size, last?.size || 0);
    const isBeside = last && last.stream === p.stream && p.x > last.x2 - 0.5 * size;
    const isOneNode = isBeside && nodeOf(p, builder) && nodeOf(p, builder) === nodeOf(last, builder);
    const isOneFormula = isBeside && formulaOf(p, builder) && formulaOf(p, builder) === formulaOf(last, builder);
    // the atoms of a molecule touch each other: H, O
    const isTouching = isBeside && nodeOf(p, builder) && formulaOf(p, builder) && formulaOf(last, builder) && Math.abs(labels.at(-1)[0].y - p.y) < 0.05 * size && Math.abs(p.x - last.x2) < 0.08 * size;
    const goesOn = isBeside && cellOf(p, builder) === cellOf(last, builder) && Math.abs(last.y - p.y) < 0.6 * size && (isOneNode || isOneFormula || isTouching || (p.x - last.x2 < 0.65 * size && !areApart(last, p) && !areNodes(i)));
    // a wide blank in a line of a sentence, as behind its dots
    const isInLine = last && !goesOn && paragraphOf?.(p) && paragraphOf(p) === paragraphOf(last) && last.stream === p.stream && Math.abs(last.y - p.y) < 0.1 * size && p.x > last.x2;
    if (goesOn || isInLine) labels.at(-1).push(p);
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

/** Words behind others, with a blank unless they stand in brackets or carry a sign of the sentence. */
const joined = (list) => list.reduce((said, x) => (!said || /[([{“‘]$/.test(said) || /^([)\]}”’,;:!?%]|[-–.](?!\d))/.test(x) ? said + x : `${said} ${x}`), '');

/** The words of a line of a label, its formulas as they are told in the text. `said`: those told in the lines above, of which this one has the rest. */
function wordsOfLabel(label, builder, said = new Set()) {
  const parts = [];
  for (const p of label) {
    const formula = formulaOf(p, builder);
    const before = parts.at(-1)?.pieces.at(-1);
    // what a wide blank parts in a node; TeX stretches the lines of a paragraph
    const isFar = !!before && p.x - before.x2 > 1.5 * p.size && !/[,;:.]/.test(before.text) && !isInParagraph(p, builder);
    if (before && parts.at(-1).formula === formula && !(isFar && !formula)) parts.at(-1).pieces.push(p);
    else parts.push({ formula, pieces: [p], isFar });
  }
  const texts = parts.map(({ pieces }) => textOf(leaf(pieces)).trim());
  // ∼ typed by itself before 1.08 s, or between the ends of a range
  const similar = (i) => {
    if (!/^[∼~]$/.test(texts[i]) || !/^[\p{Sc}+−-]?[\d.]/u.test(texts[i + 1] || '')) return null;
    return /[\d)]$/.test(texts[i - 1] || '') ? 'to' : 'about';
  };
  return joined(parts.flatMap(({ formula, isFar }, i) => {
    if (formula && said.has(formula)) return [];
    if (formula) said.add(formula);
    const words = (formula && (similar(i) || builder.sayList(formula.list))) || texts[i];
    return words ? [...(isFar ? [','] : []), words] : [];
  }));
}

/** Whether a line of a drawing is one formula and no more; words set in one, as in the cells of tikz-cd, go on in the next line. */
function isOneFormula(line, builder) {
  const formula = formulaOf(line[0], builder);
  return !!formula && line.every((p) => formulaOf(p, builder) === formula) && !/\p{L}{4}/u.test(textOf(leaf(line)));
}

/** Whether a line is a formula that says something, x = 3, below one that ends with a formula: neither goes on with the other. */
function isStatement(before, line, builder) {
  const formula = formulaOf(line[0], builder);
  return !!formula && line.every((p) => formulaOf(p, builder) === formula) && !!formulaOf(before.at(-1), builder) && /^[^=<>≤≥∈⊂⊆≈∼≡+−-].*[=<>≤≥∈⊂⊆≈≡]/u.test(bare(line));
}

/** The words of a label of several lines; two formulas below each other are two things. */
function wordsOfLines(lines, builder) {
  const said = new Set();
  let out = '';
  lines.forEach((line, i) => {
    const words = wordsOfLabel(line, builder, said);
    if (!words) return;
    const before = lines[i - 1];
    const isApart = out && !/[,;:.]$/.test(out) && ([before, line].every((l) => isOneFormula(l, builder) || NUMBER.test(bare(l))) || isStatement(before, line, builder));
    // G and below it 86184 is one thing with its number
    const isNumbered = isApart && lines.length === 2 && NUMBER.test(bare(line)) && !NUMBER.test(bare(before));
    // a line may end behind the hyphen of a word
    const isWhole = !before?.at(-1).soft && !/\p{L}-$/u.test(out);
    out += `${isNumbered ? ':' : isApart ? ',' : ''}${out && isWhole ? ' ' : ''}${words}`;
  });
  return out.replace(/\s+/g, ' ').trim();
}

/** Whether a label is dots that stand for what goes on: one sign, or three set in one node or formula. Points of a drawing that are typed as "." each are none. */
function isDots(label, builder) {
  const pieces = label.pieces.flat();
  if (!DOTS[bare(pieces)]) return false;
  const [formula, node] = [formulaOf(pieces[0], builder), nodeOf(pieces[0], builder)];
  return pieces.length === 1 || (!!formula && pieces.every((p) => formulaOf(p, builder) === formula)) || (!!node && pieces.every((p) => nodeOf(p, builder) === node));
}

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

/** The labels of a drawing: { pieces: lines, last, top, left, …, box, words, kind }. */
function labelsIn(pieces, builder) {
  const paragraphOf = paragraphsIn(pieces, builder);
  // of each piece, how many strokes were drawn before it
  const drawn = new Map();
  let strokes = 0;
  for (const p of pieces) { if (!isText(p) && p.box) strokes++; drawn.set(p, strokes); }
  const labels = [];
  for (const line of labelled(pieces, builder, paragraphOf)) {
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
  // they stand in a list, where a comma at their end would be one too many
  const sayOf = kept((x) => LONE[x.text] || (x.isDots && wayOfDots(x)) || wordsOfLines(x.pieces, builder).replace(/^[-−–](?=[\d.]+$)/, 'minus ').replace(/[,;]+$/, ''));
  for (const x of labels) {
    const own = x.pieces.flat();
    x.words = () => sayOf(x);
    // of two things below each other, a name and its number, the first is what it is called
    x.name = () => (x.pieces.length > 1 && x.pieces.every((l) => isOneFormula(l, builder) || NUMBER.test(bare(l))) ? wordsOfLines(x.pieces.slice(0, 1), builder) || sayOf(x) : sayOf(x));
    x.text = bare(own);
    x.kind = kindOf(x, builder);
    x.isDots = x.kind === 'sign' && !!DOTS[x.text];
    x.box = boxAround(own.map((p) => [Math.min(p.px, p.px2), p.py, Math.max(p.px, p.px2), p.py + 0.7 * p.size]));
  }
  // the paragraphs of one box are read together, whatever stands beside it
  const units = [];
  let before = null;
  for (const x of labels) {
    const goesOn = before && paragraphOf(x.last) && paragraphOf(before.last) && drawn.get(x.last) === drawn.get(before.last) && Math.abs(x.left - before.left) < 0.5 * x.size && before.y > x.top && before.y - x.top < 3 * x.size;
    if (goesOn) units.at(-1).own.push(x); else units.push({ own: [x] });
    before = x;
  }
  for (const u of units) Object.assign(u, { top: maxOf(u.own.map((x) => x.top)), left: minOf(u.own.map((x) => x.left)), size: u.own[0].size, box: boxAround(u.own.map((x) => x.box)) });
  // and so are the cells of one node, and what stands in one frame
  const inFrame = framesOf(pieces, units.map((u) => u.box));
  for (const [key, group] of Map.groupBy(units, (u, i) => inFrame.get(i) || nodeOf(u.own[0].last, builder))) if (key && group.length > 1 && group.length < units.length && group.length <= MOST_IN_FRAME) for (const u of group) u.frame = key;
  const { list, way, count } = inPanels(units, pathsOf(pieces));
  return Object.assign(list.flatMap((u) => inRows(u.own).map((x) => Object.assign(x, { part: u.part, frame: u.frame }))), { way, count });
}

/** More labels than these in one frame are a drawing of their own. */
const MOST_IN_FRAME = 12;

/** For each of `boxes` that stands in a closed path with others, by its number, that path: the smallest around it, where no smaller one lies in it with labels of its own. */
function framesOf(pieces, boxes) {
  const out = new Map();
  const frames = [];
  for (const { path } of pieces.flatMap((p) => p.shapes || [])) {
    let points = [];
    for (const { op, points: own = [] } of path || []) {
      if (op === 'm' || op === 're') points = [];
      points.push(...own);
      if ((op === 're' || op === 'h') && points.length > 1) frames.push(boxAround(points.map(([x, y]) => [x, y, x, y])));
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
  const rows = blanksIn(inner, 1, (from, to) => holds(1, from, to, 1) && strokes.some((s) => s[1] >= from && s[3] <= to && s[3] - s[1] > 8 && s[2] - s[0] > 8 && !isFrame(s)));
  // a row without a label would be missing in their number
  const isEach = blanksIn(inner, 1, () => true).length === rows.length;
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
  const isJoined = cuts.slice(1).some((to, n) => holds(0, cuts[n], to, 1) && !isPanel(cuts[n], to)) || strokes.some(isLoose);
  if (!ends.length) return whole(inRows(units));
  const panels = [...ends, Infinity].map(() => []);
  const across = [];
  const between = new Map();
  // the entries of one legend below all of them, each with its sample before it
  const lowest = minOf(units.map((u) => u.box[1]));
  const last = units.filter((u) => u.box[1] - lowest < 0.4 * u.size);
  const hasSample = (u) => strokes.some((s) => s[2] < u.box[0] + 1 && s[2] > u.box[0] - 2 * u.size && s[2] - s[0] > 0.9 * u.size && s[2] - s[0] < 5 * u.size && s[3] - s[1] < 1.5 * u.size && s[1] < u.box[3] && s[3] > u.box[1] - 1);
  const isLegend = last.length > 1 && last.every(hasSample) && new Set(last.map((u) => ends.filter((e) => e < u.box[0]).length)).size > 1;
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
    if (at(u.box[0]) === at(u.box[2]) || isOverOne) panels[n].push(u); else across.push(u);
  }
  const inPart = (list, part) => inRows(list).map((u) => Object.assign(u, { part }));
  return { list: [...inPart(across.filter((u) => u.box[1] > high && !(isLegend && last.includes(u))), -1), ...panels.flatMap((own, n) => [...inPart(between.get(n) || [], n), ...inPart(own, n)]), ...inPart(across.filter((u) => u.box[1] <= high || (isLegend && last.includes(u))), Infinity)], way: 'beside', count: areAlike(ends, 0) && !isJoined && !panels.some(isMarkedTwice) ? panels.length : 1 };
}

/** Whether (a) and (b) both stand among these. */
const isMarkedTwice = (units) => new Set(units.flatMap((u) => u.own || [u]).flatMap((x) => /^\s*\(([a-z])\)/.exec(x.words?.() || '')?.[1] || [])).size > 1;

/** Each word once, with how often it stands there. */
function onceEach(labels) {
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
  return [...times].map(([words, n]) => (n > 1 ? `${words} (${n} times)` : words));
}

/** The labels in words, as they stand: "the labels A, B", or for several drawings those of each. */
function sayLabels(told, { way, count }) {
  const list = onceEach(told);
  if (!list.length) return '';
  const parts = Map.groupBy(told, (x) => x.part);
  const inner = [...Array(count || 0).keys()];
  if (count > 1 && count <= MOST_PARTS && inner.every((n) => parts.has(n)) && list.length > count) {
    const nameOf = (n) => (n < 0 ? 'above all' : n === Infinity ? 'below all' : placeOfPart(n, way, count));
    return `labels ${PLACES[way][count] ? '' : `in ${count} ${way === 'below' ? 'rows' : 'columns'}; `}${[-1, ...inner, Infinity].filter((n) => parts.has(n)).map((n) => `${nameOf(n)}: ${onceEach(parts.get(n)).join(', ')}`).join('; ')}`;
  }
  // "Flour, fine" is one of them
  const isMany = list.some((words) => words.includes(', '));
  if (isMany && list.length > 1) return `${list.length} labels: ${list.join(', ')}`;
  return `the label${list.length > 1 ? 's' : ''} ${list.join(', ')}`;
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
  const lines = scales.map((s) => {
    const isDown = !s.isAcross && s.way < 0;
    const [first, end] = isDown ? [s.at(-1), s[0]] : [s[0], s.at(-1)];
    const all = isDown ? [...s].reverse() : [...s];
    // 5, 6, 7 are those from 5 to 7; what leaves some out, as 1, 5, 6, 7, is told one by one
    const isWhole = all.every((x, n) => !n || Math.abs(Math.abs(worth(x) - worth(all[n - 1])) - 1) < 1e-9 || (/10[-−–]?\d+$/.test(x.text) && isTenfold(worth(x) / worth(all[n - 1])))) || all.length > MOST_IN_LINE;
    return `numbers ${isWhole ? `${first.words()} to ${end.words()}` : all.map((x) => x.words()).join(', ')} ${s.isAcross ? 'from left to right' : isDown ? 'from top to bottom' : 'from bottom to top'}`;
  });
  const times = new Map();
  for (const l of lines) times.set(l, (times.get(l) || 0) + 1);
  return [...times].map(([l, n]) => (n > 1 ? `${l} (${n} times)` : l));
}
/** More such lines than this are only counted as numbers. */
const MOST_SCALES = 4;

const counted = (n, what) => `${n} ${what}${n > 1 ? 's' : ''}`;

/** Whether lines are drawn that go from one place to another, and not only round something or as the bar of a fraction in a label, which may be a little wider than it. */
function hasLines(pieces, labels) {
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

/** The places of the tips of arrows: small areas that are no circles or boxes, or small open strokes, each at the end of a line or upon it. */
function tipsOn(pieces, builder) {
  const lines = [];
  const small = [];
  const ways = [];
  const out = [];
  for (const p of pieces) {
    // Xy-pic has its tips in a font
    if (isText(p) && /^xy[a-z]*tip/i.test(builder.record.fonts[p.font] || '')) out.push([p.px, p.py, p.px, p.py]);
    for (const { op, path, width = 1 } of p.shapes || []) {
      if (!path?.length) continue;
      const points = path.flatMap((x) => x.points || []);
      if (points.length < 2) continue;
      const box = boxAround(points.map(([x, y]) => [x, y, x, y]));
      const [wide, high] = [box[2] - box[0], box[3] - box[1]];
      const curves = path.filter((x) => x.op === 'c').length;
      const isRound = curves > 3 && Math.abs(wide - high) < 0.3;
      const isOpen = /^[sS]$/.test(op) && !path.some((x) => x.op === 'h' || x.op === 're');
      if (Math.max(wide, high) < (isOpen ? Math.min(Math.max(9, 10 * width), 25) : 15) && Math.max(wide, high) > 1 && Math.min(wide, high) > 0.5 && path.length > 2 && path.length < 9 && path.filter((x) => x.op === 'm').length === 1 && !isRound && (isOpen || !/^[sSn]$/.test(op)) && !isUpright(points)) small.push(Object.assign(box, { points }));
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

/**
 * The words for what stands in a drawing: its axes, then its labels as they
 * stand on the page if they are few, with the numbers that are no axis's
 * scale; else how many there are. '' for a drawing without words.
 */
function wordsOfDrawing(pieces, builder) {
  const labels = labelsIn(pieces, builder);
  const scales = scalesIn(labels);
  const own = [...axesIn(labels, scales, builder), ...treesIn(labels, builder)];
  const tips = tipsOn(pieces, builder);
  const links = own.length ? [] : linksIn(labels, builder, tips);
  // a drawing whose source is not known, as that of a macro
  if (!own.length && !links.length && labels.length && hasLines(pieces, labels)) links.push(tips.length ? 'the lines and arrows are not told' : 'the lines are not told');
  const named = labels.filter((x) => x.kind && !x.role);
  const free = named.some((x) => !x.isDots) ? named : [];
  // by their letters: a large drawing has thousands, and nobody hears them
  const different = (list) => new Set(list.map((x) => x.text)).size;
  const words = different(free.filter((x) => x.kind === 'words'));
  const areFewLabels = (list) => {
    const n = different(list);
    return n <= MOST_LABELS || (n <= MOST_SHORT && onceEach(list).join(' ').split(/\s+/).length < SHORT);
  };
  // numbers in a line are told by the first and the last; others are labels, but not the same again and again with nothing else
  const numbers = free.filter((x) => x.kind === 'number');
  const grid = !free.some((x) => x.kind !== 'number') && sayGrid(free);
  const alone = numbers.filter((x) => !scales.some((s) => s.includes(x)));
  // 14, 24, 34, 44 among 11, 12, 22, 33 are names like these
  const isOfMany = (s) => { const [least, most] = [minOf(s.map(worth)), maxOf(s.map(worth))]; const step = (most - least) / (s.length - 1); return alone.filter((x) => worth(x) >= least - step && worth(x) <= most + step).length > s.length; };
  const inLines = scales.filter((s) => s.every((x) => !x.role) && (s.length <= MOST_IN_LINE || isEven(s)));
  const hasFewLines = !grid && inLines.length <= MOST_SCALES;
  const scaled = hasFewLines ? inLines.filter((s) => !isOfMany(s)) : [];
  const inLine = new Set(scaled.flat());
  // the same few again and again, as the heights of a staircase, are no names
  const areFew = numbers.length < 7 || different(numbers) > 0.6 * numbers.length;
  const areLabels = areFew && !grid && (hasFewLines || !inLines.length) && !numbers.some((x) => x.isValue) && (words > 0 || different(numbers) === numbers.length);
  const told = [...(areLabels ? [free.filter((x) => !inLine.has(x))] : []), free.filter((x) => x.kind !== 'number'), free.filter((x) => x.kind === 'words')].find(areFewLabels) || [];
  const list = sayLabels(told, labels);
  const rest = grid ? 0 : free.filter((x) => !told.includes(x) && !x.isDots && !inLine.has(x) && (list || x.kind !== 'words')).length;
  // those of all parts are not of the last one
  const isApart = /^labels (?:on|in|above)/.test(list);
  const parts = [list || (words ? `${words} different labels` : ''), rest && !scaled.length ? counted(rest, 'number') : ''].filter(Boolean).join(isApart ? '; ' : ' and ');
  // @ and → by themselves in a list that sounds complete
  const hasSigns = list && labels.some((x) => !x.kind && !x.role && /[^\s\p{P}⏜-⏡○●◦∘•·∙]|@|&|%|#/u.test(x.text));
  const said = [...own, parts, grid, ...sayScales(scaled), rest && scaled.length ? counted(rest, 'other number') : ''].filter(Boolean);
  // "drawing with the lines are not told" is no sentence
  return said.length || links.some((l) => !/ not told$/.test(l)) ? [...said, ...links, hasSigns ? 'other signs are not told' : ''].filter(Boolean).join('; ') : '';
}

/** The words in a picture, those that stand apart each on its own. By where TeX set them, which a turned box does not change. */
const wordsApart = (pieces, builder) => labelled(pieces, builder).map((label) => LONE[bare(label)] || wordsOfLabel(label, builder)).filter(isTold);

module.exports = { wordsOfDrawing, wordsApart };
