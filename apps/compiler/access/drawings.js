/**
 * What is said of a drawing typed in TeX that has no description: the words
 * that stand in it, each label whole, its axes by their names, and how many
 * numbers there are. Nothing is said of what it shows.
 */
const { isText, leaf, textOf } = require('./elements.js');
const { boxAround, maxOf, minOf } = require('./lists.js');
const { kept } = require('./brackets.js');
const { axesIn, scalesIn, nodesAbove, bare, worth } = require('./plots.js');
const { treesIn } = require('./trees.js');
const { linksIn } = require('./links.js');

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

/** The words of a label of several lines; two formulas below each other are two things. */
function wordsOfLines(lines, builder) {
  const said = new Set();
  let out = '';
  lines.forEach((line, i) => {
    const words = wordsOfLabel(line, builder, said);
    if (!words) return;
    const before = lines[i - 1];
    const isApart = out && !/[,;:.]$/.test(out) && [before, line].every((l) => isOneFormula(l, builder) || NUMBER.test(bare(l)));
    // a line may end behind the hyphen of a word
    const isWhole = !before?.at(-1).soft && !/\p{L}-$/u.test(out);
    out += `${isApart ? ',' : ''}${out && isWhole ? ' ' : ''}${words}`;
  });
  return out.replace(/\s+/g, ' ').trim();
}

/** What a label is: 'words' with a letter, a 'number', a 'sign' for others that can be told, or null. */
function kindOf(label, builder) {
  const text = bare(label.pieces.flat());
  if (/[⏜-⏡]/.test(text)) return null;
  // fonts have ∆ as the sign of a difference
  if (/[\p{L}∆∇∂]/u.test(text)) return 'words';
  if (NUMBER.test(text)) return 'number';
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
    // a name set aslant below its bar is one by itself
    const isAslant = Math.abs(end.py - first.py) > 0.3 * first.size && Math.abs(end.px - first.px) > 0.3 * first.size;
    // each node is moved to its place by itself
    const areNodes = above && node && nodeOf(above.last, builder) && node !== nodeOf(above.last, builder);
    const goesOn = above && isInCell && !areNodes && !areFormulas && !isAslant && drop > 0.75 * first.size && drop < 1.4 * first.size && first.px < above.x2 && end.px2 > above.x && drawn.get(above.last) === drawn.get(first);
    const isInText = above && !areFormulas && !isAslant && drop > 0.9 * first.size && paragraphOf(first) && paragraphOf(first) === paragraphOf(above.last);
    if (isOne || goesOn || isInText) { above.pieces.push(line); Object.assign(above, { last: end, y: first.py, x: Math.min(above.x, first.px), x2: Math.max(above.x2, end.px2) }); }
    else {
      // the names below an axis hang from their upper ends
      const upper = isAslant && end.py > first.py ? end : first;
      labels.push({ pieces: [line], last: end, top: upper.py, left: upper.px, y: first.py, x: first.px, x2: end.px2, size: first.size });
    }
  }
  // they stand in a list, where a comma at their end would be one too many
  const sayOf = kept((x) => LONE[x.text] || wordsOfLines(x.pieces, builder).replace(/^[-−–](?=[\d.]+$)/, 'minus ').replace(/[,;]+$/, ''));
  for (const x of labels) {
    const own = x.pieces.flat();
    x.words = () => sayOf(x);
    // of two things below each other, a name and its number, the first is what it is called
    x.name = () => (x.pieces.length > 1 && x.pieces.every((l) => isOneFormula(l, builder) || NUMBER.test(bare(l))) ? wordsOfLines(x.pieces.slice(0, 1), builder) || sayOf(x) : sayOf(x));
    x.text = bare(own);
    x.kind = kindOf(x, builder);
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
  const { list, way, count } = inPanels(units, pathsOf(pieces));
  return Object.assign(list.flatMap((u) => inRows(u.own).map((x) => Object.assign(x, { part: u.part }))), { way, count });
}

/** The boxes of what is drawn at once: a line is made of points, each a piece of its own, and painted with the last. */
function pathsOf(pieces) {
  const out = [];
  let points = [];
  const end = () => { if (points.length) out.push(boxAround(points)); points = []; };
  for (const p of pieces) {
    if (isText(p)) end();
    else if (p.box) { points.push(p.box); if (p.shapes?.length) end(); }
  }
  end();
  return out;
}

/** From above, each row from the left. */
function inRows(list) {
  const rows = [];
  for (const x of [...list].sort((a, b) => b.top - a.top)) { if (rows.length && rows.at(-1)[0].top - x.top < 0.5 * x.size) rows.at(-1).push(x); else rows.push([x]); }
  return rows.flatMap((row) => row.sort((a, b) => a.left - b.left));
}

/** A row with nothing below each other, from the left, however high each stands: the name of a row is lower than what is written above its arrows. */
function inOneRow(units) {
  const sorted = [...units].sort((a, b) => a.box[0] - b.box[0]);
  return sorted.every((u, i) => !i || u.box[0] > sorted[i - 1].box[2]) ? sorted : null;
}

/** A blank between two drawings beside each other, and how much of the whole each of them is at least. */
const CHANNEL = 4;
const PANEL = 0.2;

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
  // rows of small drawings are read as rows
  const rows = blanksIn(inner, 1, (from, to) => holds(1, from, to, 1));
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
  const isHigh = (from, to) => { const own = strokes.filter((s) => s[0] >= from && s[2] <= to); return own.length > 0 && maxOf(own.map((s) => s[3])) - minOf(own.map((s) => s[1])) > 4 * units[0].size; };
  const isPanel = (from, to) => to - from > PANEL * (right - left) && holds(0, from, to, 2) && isHigh(from, to);
  const ends = blanksIn(inner, 0, isPanel);
  // an arrow with its words between two drawings stands in neither
  const cuts = [left, ...blanksIn(inner, 0, () => true), right];
  const isJoined = cuts.slice(1).some((to, n) => holds(0, cuts[n], to, 1) && !isPanel(cuts[n], to));
  if (!ends.length) return whole(inRows(units));
  const panels = [...ends, Infinity].map(() => []);
  const across = [];
  for (const u of units) {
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
  return { list: [...inPart(across.filter((u) => u.box[1] > high), -1), ...panels.flatMap(inPart), ...inPart(across.filter((u) => u.box[1] <= high), Infinity)], way: 'beside', count: areAlike(ends, 0) && !isJoined && !panels.some(isMarkedTwice) ? panels.length : 1 };
}

/** Whether (a) and (b) both stand among these. */
const isMarkedTwice = (units) => new Set(units.flatMap((u) => u.own || [u]).flatMap((x) => /^\s*\(([a-z])\)/.exec(x.words?.() || '')?.[1] || [])).size > 1;

/** More drawings beside or below each other than this are not told apart. */
const MOST_PARTS = 9;
const PLACES = { beside: { 2: ['on the left', 'on the right'], 3: ['on the left', 'in the middle', 'on the right'] }, below: { 2: ['above', 'below'] } };

/** Each word once, with how often it stands there. */
function onceEach(labels) {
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
    const nameOf = (n) => (n < 0 ? 'above all' : n === Infinity ? 'below all' : PLACES[way][count]?.[n] || `${way === 'below' ? 'row' : 'column'} ${n + 1}`);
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

/**
 * The words for what stands in a drawing: its axes, then its labels as they
 * stand on the page if they are few, with the numbers that are no axis's
 * scale; else how many there are. '' for a drawing without words.
 */
function wordsOfDrawing(pieces, builder) {
  const labels = labelsIn(pieces, builder);
  const scales = scalesIn(labels);
  const own = [...axesIn(labels, scales, builder), ...treesIn(labels, builder)];
  const links = own.length ? [] : linksIn(labels, builder);
  const free = labels.filter((x) => x.kind && !x.role);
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
  const rest = grid ? 0 : free.filter((x) => !told.includes(x) && !inLine.has(x) && (list || x.kind !== 'words')).length;
  // those of all parts are not of the last one
  const isApart = /^labels (?:on|in|above)/.test(list);
  const parts = [list || (words ? `${words} different labels` : ''), rest && !scaled.length ? counted(rest, 'number') : ''].filter(Boolean).join(isApart ? '; ' : ' and ');
  return [...own, parts, grid, ...sayScales(scaled), rest && scaled.length ? counted(rest, 'other number') : '', ...links].filter(Boolean).join('; ');
}

/** The words in a picture, those that stand apart each on its own. By where TeX set them, which a turned box does not change. */
const wordsApart = (pieces, builder) => labelled(pieces, builder).map((label) => LONE[bare(label)] || wordsOfLabel(label, builder)).filter(isTold);

module.exports = { wordsOfDrawing, wordsApart };
