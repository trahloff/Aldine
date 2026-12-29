/**
 * What is said of a drawing typed in TeX that has no description: the words
 * that stand in it, each label whole, its axes by their names, and how many
 * numbers there are. Nothing is said of what it shows.
 */
const { withoutComment, letters } = require('./source.js');
const { isText, leaf, wordsOf, textOf } = require('./elements.js');
const { boxAround, maxOf, minOf } = require('./lists.js');
const { kept } = require('./brackets.js');

/** Environments that draw. */
const DRAWN = /^(tikzpicture|pgfpicture|picture|circuitikz|tikzcd|pspicture|forest|[oO]verpic|quantikz|xy)\*?$/;
/** Of these, the ones that do not move each label to its place by itself. */
const PLAIN = /^(picture|pspicture|[oO]verpic|xy)\*?$/;
const AXIS = /^((semilog[xy]|loglog|polar|ternary|smith)?axis|groupplot)\*?$/;

/** More labels than this tell nothing without the drawing. */
const MOST_LABELS = 20;

/** Whether words are a label that can be told: braces drawn below or above others are none. */
const isTold = (words) => /[^\s\p{P}]/u.test(words) && !/[⏜-⏡]/.test(words);

/** A sign that is a label by itself: its look, as nothing beside it says what it does. */
const LONE = { '×': 'cross', '+': 'plus sign', '−': 'minus sign', '=': 'equals sign', '∗': 'star', '*': 'star', '⊗': 'circled times', '⊕': 'circled plus', '⊙': 'circled dot', '∪': 'cup', '∩': 'cap', '⊂': 'subset sign', '⊃': 'superset sign', '⊆': 'subset or equal sign', '⊇': 'superset or equal sign' };

/** A number as an axis or a node has it, its power written behind: 0.5, −3, 10−2, 4*, 32/171, 95%. */
const NUMBER = /^[+\-−–±]?(\d[\d.,]*|\.\d+)([·×]?10)?([\-−–]\d+)?(\/\d+)?[%°*∗]?$/;

const nodesAbove = function* (p, builder) { for (let n = builder.tree.at[p.moment]; n; n = n.up) yield n; };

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
    const goesOn = isBeside && cellOf(p, builder) === cellOf(last, builder) && Math.abs(last.y - p.y) < 0.6 * size && (isOneNode || isOneFormula || (p.x - last.x2 < 0.65 * size && !areApart(last, p) && !areNodes(i)));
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
const joined = (list) => list.reduce((said, x) => (!said || /[([{“‘]$/.test(said) || /^([)\]}”’,;:!?]|[-–.](?!\d))/.test(x) ? said + x : `${said} ${x}`), '');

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
    out += `${isApart ? ',' : ''}${out && !before.at(-1).soft ? ' ' : ''}${words}`;
  });
  return out.replace(/\s+/g, ' ').trim();
}

const bare = (pieces) => wordsOf(pieces).normalize('NFKC').replace(/\s/g, '');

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
    const goesOn = above && isInCell && !areFormulas && !isAslant && drop > 0.75 * first.size && drop < 1.4 * first.size && first.px < above.x2 && end.px2 > above.x && drawn.get(above.last) === drawn.get(first);
    const isInText = above && !areFormulas && !isAslant && drop > 0.9 * first.size && paragraphOf(first) && paragraphOf(first) === paragraphOf(above.last);
    if (isOne || goesOn || isInText) { above.pieces.push(line); Object.assign(above, { last: end, y: first.py, x: Math.min(above.x, first.px), x2: Math.max(above.x2, end.px2) }); }
    else {
      // the names below an axis hang from their upper ends
      const upper = isAslant && end.py > first.py ? end : first;
      labels.push({ pieces: [line], last: end, top: upper.py, left: upper.px, y: first.py, x: first.px, x2: end.px2, size: first.size });
    }
  }
  const sayOf = kept((x) => LONE[bare(x.pieces.flat())] || wordsOfLines(x.pieces, builder));
  for (const x of labels) {
    const own = x.pieces.flat();
    x.words = () => sayOf(x);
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
  return inPanels(units, pathsOf(pieces)).flatMap((u) => inRows(u.own));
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

/** A blank between two drawings beside each other, and how much of the whole each of them is at least. */
const CHANNEL = 4;
const PANEL = 0.2;

/**
 * Where a blank goes through all `boxes` from one side to the other: the
 * places between parts of which isPart(from, to) is true. `i`: 0 for parts
 * beside each other, 1 for those above each other.
 */
function blanksIn(boxes, i, isPart) {
  const sorted = [...boxes].sort((a, b) => a[i] - b[i]);
  const to = maxOf(sorted.map((b) => b[i + 2]));
  const ends = [];
  let start = sorted[0][i];
  let reach = start;
  for (const b of sorted) {
    if (b[i] - reach > CHANNEL && isPart(start, reach) && isPart(b[i], to)) { ends.push((reach + b[i]) / 2); start = b[i]; }
    reach = Math.max(reach, b[i + 2]);
  }
  return ends;
}

/** In rows, and of several drawings beside each other one after the other. `strokes`: the boxes of what is drawn. */
function inPanels(units, strokes) {
  if (!strokes.length || units.length < 4) return inRows(units);
  const [, low, , high] = boxAround(strokes);
  // a line above or below all of it may go across
  const isOutside = (u) => u.box[1] > high || u.box[3] < low;
  const inner = [...strokes, ...units.filter((u) => !isOutside(u)).map((u) => u.box)];
  const [left, , right] = boxAround(inner);
  const holds = (i, from, to, least) => strokes.some((s) => s[i] >= from && s[i + 2] <= to) && units.filter((u) => !isOutside(u) && u.box[i] >= from && u.box[i + 2] <= to).length >= least;
  // rows of small drawings are read as rows
  const rows = blanksIn(inner, 1, (from, to) => holds(1, from, to, 2));
  if (rows.length) {
    const at = (y) => rows.filter((e) => e < y).length;
    const parts = Map.groupBy(units, (u) => at(u.box[1]));
    const drawn = Map.groupBy(strokes, (s) => at(s[1]));
    return [...parts].sort(([a], [b]) => b - a).flatMap(([n, part]) => inPanels(part, drawn.get(n) || []));
  }
  // the marks of a legend in two rows are no drawings
  const isHigh = (from, to) => { const own = strokes.filter((s) => s[0] >= from && s[2] <= to); return own.length > 0 && maxOf(own.map((s) => s[3])) - minOf(own.map((s) => s[1])) > 4 * units[0].size; };
  const ends = blanksIn(inner, 0, (from, to) => to - from > PANEL * (right - left) && holds(0, from, to, 2) && isHigh(from, to));
  if (!ends.length) return inRows(units);
  const panels = [...ends, Infinity].map(() => []);
  const across = [];
  for (const u of units) {
    const at = (x) => ends.filter((e) => e < x).length;
    if (at(u.box[0]) === at(u.box[2])) panels[at(u.box[0])].push(u); else across.push(u);
  }
  return [...inRows(across.filter((u) => u.box[1] > high)), ...panels.flatMap(inRows), ...inRows(across.filter((u) => u.box[1] <= high))];
}

/** What a number is worth, to tell whether it goes on from another. */
function worth(label) {
  const text = bare(label.pieces.flat()).replace(/[−–]/g, '-').replace(',', '.');
  const power = /^10-(\d+)$/.exec(text);
  return power ? -power[1] : parseFloat(text);
}

/**
 * The numbers of `labels` that stand in a row or below each other and rise or
 * fall, three or more, as at an axis: lists of labels, each with `isAcross`.
 */
function scalesIn(labels) {
  const numbers = labels.filter((x) => x.kind === 'number');
  const taken = new Set();
  const scales = [];
  for (const isAcross of [true, false]) {
    const places = isAcross ? [(x) => x.box[1]] : [(x) => x.box[2], (x) => x.box[0], (x) => (x.box[0] + x.box[2]) / 2];
    for (const placeOf of places) {
      const lines = [];
      for (const x of numbers.filter((y) => !taken.has(y)).sort((a, b) => placeOf(a) - placeOf(b))) {
        if (lines.length && placeOf(x) - placeOf(lines.at(-1).at(-1)) < 0.1 * x.size) lines.at(-1).push(x); else lines.push([x]);
      }
      for (const line of lines) {
        line.sort((a, b) => (isAcross ? a.box[0] - b.box[0] : a.box[1] - b.box[1]));
        let run = [];
        const end = () => { if (run.length > 2) { scales.push(Object.assign(run, { isAcross })); for (const x of run) taken.add(x); } };
        for (const x of line) {
          const way = run.length ? Math.sign(worth(x) - worth(run.at(-1))) : 0;
          if (run.length && way && (run.length < 2 || way === run.way)) { run.push(x); run.way = way; } else { end(); run = [x]; }
        }
        end();
      }
    }
  }
  return scales;
}

/** The values of a key in the options and the body of an axis, as typed. */
function typedValues(text, key) {
  const out = [];
  for (const m of text.matchAll(new RegExp(`(?<![A-Za-z])${key}\\s*=\\s*`, 'g'))) {
    let depth = 0;
    let i = m.index + m[0].length;
    const from = i;
    for (; i < text.length; i++) {
      if (text[i] === '\\') { i++; continue; }
      if (text[i] === '{') depth++;
      else if (text[i] === '}' && --depth < 0) break;
      else if (!depth && /[,\]\n]/.test(text[i])) break;
    }
    out.push(text.slice(from, i).trim().replace(/^\{([\s\S]*)\}$/, '$1'));
  }
  return out.filter(Boolean);
}

/**
 * The axes of pgfplots in a drawing by what their author typed: takes the
 * labels that are the name of an axis, the title or in the legend out of
 * `labels` (sets `role`), and gives a line of words for each axis.
 */
function axesIn(labels, scales, builder) {
  const axes = new Map();
  for (const x of labels) {
    let table = false;
    let axis = null;
    for (const n of nodesAbove(x.last, builder)) {
      if (n.kind === 'V' && AXIS.test(n.text)) { axis = n; break; }
      if (n.kind === 'A') table = true;
    }
    if (!axis) continue;
    x.inTable = table;
    if (!axes.has(axis)) axes.set(axis, []);
    axes.get(axis).push(x);
  }
  const out = [];
  for (const [axis, own] of axes) {
    const text = builder.source.between(axis.event, builder.event(axis.to) || axis.event).split('\n').map(withoutComment).join('\n');
    const isGroup = axis.text.startsWith('group');
    const greek = (s) => s.replace(/\p{Script=Greek}/gu, '');
    const isTurned = (x) => Math.abs(x.pieces[0][0].frame?.[1] || 0) > 0.5;
    if (/\\addlegendentry|\\legend(?![A-Za-z])|legend entries/.test(text)) for (const x of own) if (x.inTable && x.kind) x.role = 'legend';
    for (const [key, name] of [['ylabel', 'y'], ['xlabel', 'x'], ['zlabel', 'z'], ['title', 'title']]) {
      for (const typed of typedValues(text, key)) {
        const want = builder.source.lettersOf(typed);
        // they are set when all else is
        const like = own.filter((x) => !x.role && x.kind && x.kind !== 'number' && greek(letters(textOf(leaf(x.pieces.flat())))) === greek(want) && (want || /\\[A-Za-z]/.test(typed)));
        for (const hit of isGroup ? like : [(key === 'ylabel' && like.findLast(isTurned)) || like.at(-1)]) if (hit) hit.role = name;
      }
    }
    for (const plot of isGroup ? plotsIn(own) : [own]) {
      const said = (role) => [...new Set(plot.filter((x) => x.role === role).map((x) => x.words()))].join(', ');
      const names = Object.fromEntries(['title', 'x', 'y', 'z', 'legend'].map((role) => [role, said(role)]));
      if (/^(semilog|loglog|group)?([xy]?axis|plot)/.test(axis.text)) giveScales(plot, scales, names);
      const line = Object.entries(names).filter(([, words]) => words).map(([role, words]) => `${role.length > 1 ? role : `${role} axis`}: ${words}`).join('; ');
      if (line) out.push(line);
    }
  }
  return [...new Set(out)];
}

/** The labels of each plot of a group: it sets its numbers first and its names last. */
function plotsIn(labels) {
  const plots = [[]];
  let isNamed = false;
  for (const x of [...labels].sort((a, b) => a.last.moment - b.last.moment)) {
    const isName = !!x.role;
    if (isNamed && !isName) plots.push([]);
    isNamed = isName;
    plots.at(-1).push(x);
  }
  return plots;
}

/** Adds to the `names` of a plot's axes from which number to which each goes, where it has one scale across and one upwards. */
function giveScales(plot, scales, names) {
  const factors = plot.filter((x) => /^[·×⋅]10/.test(bare(x.pieces.flat())));
  for (const [name, isAcross] of [['x', true], ['y', false]]) {
    const mine = scales.filter((s) => s.isAcross === isAcross && plot.includes(s[0]) && !s.some((x) => x.role));
    if (mine.length !== 1) continue;
    const [scale] = mine;
    // the power all of them are to be multiplied by stands above an axis upwards, below one across
    const own = factors.filter((x) => (x.box[1] > maxOf(scale.map((y) => y.box[1]))) !== isAcross);
    if (own.length > 1) continue;
    const by = own.map((x) => `, times ${x.words().replace(/^(dot|times) /, '')}`).join('');
    names[name] = [names[name], `numbers ${scale[0].words()} to ${scale.at(-1).words()}${by}`].filter(Boolean).join(', ');
    for (const x of [...scale, ...own]) x.role = 'scale';
  }
}

const counted = (n, what) => `${n} ${what}${n > 1 ? 's' : ''}`;

/**
 * The words for what stands in a drawing: its axes, then its labels as they
 * stand on the page if they are few, with the numbers that are no axis's
 * scale; else how many there are. '' for a drawing without words.
 */
function wordsOfDrawing(pieces, builder) {
  const labels = labelsIn(pieces, builder);
  const scales = scalesIn(labels);
  const axes = axesIn(labels, scales, builder);
  const free = labels.filter((x) => x.kind && !x.role);
  // by their letters: a large drawing has thousands, and nobody hears them
  const different = (list) => new Set(list.map((x) => bare(x.pieces.flat()))).size;
  const words = different(free.filter((x) => x.kind === 'words'));
  // numbers are told as labels where none of them stand as at an axis, nor the same again and again with nothing else
  const numbers = free.filter((x) => x.kind === 'number');
  const areLabels = !scales.flat().some((x) => !x.role) && (words > 0 || different(numbers) === numbers.length);
  const told = [...(areLabels ? [free] : []), free.filter((x) => x.kind !== 'number'), free.filter((x) => x.kind === 'words')].find((list) => different(list) <= MOST_LABELS) || [];
  const list = [...new Set(told.map((x) => x.words()))].filter(Boolean);
  const rest = free.filter((x) => !told.includes(x) && (list.length || x.kind !== 'words')).length;
  const parts = [list.length ? `the label${list.length > 1 ? 's' : ''} ${list.join(', ')}` : words ? `${words} different labels` : '', rest ? counted(rest, 'number') : ''].filter(Boolean).join(' and ');
  return [...axes, parts].filter(Boolean).join('; ');
}

/** The words in a picture, those that stand apart each on its own. By where TeX set them, which a turned box does not change. */
const wordsApart = (pieces, builder) => labelled(pieces, builder).map((label) => LONE[bare(label)] || wordsOfLabel(label, builder)).filter(isTold);

module.exports = { wordsOfDrawing, wordsApart };
