/**
 * What is said of a picture that was put in from a PDF file and has no
 * description: what is written in it. Nothing is said of what it shows.
 */
const { boxAround, maxOf, minOf } = require('./lists.js');
const { boxOf, MOST_IN_ALL, readForm, windowOf } = require('./graphics.js');
const { isSameWay, linesOf, MOST_LINES, numberOf, readLine, withoutBreaks } = require('./lettering.js');
const { CLOSE, edgesOf, isBox, isLevel, isTurned, isWords, legendOf, middleOf, nameThem, plotsOf, spanOf, titleThem } = require('./charts.js');
const { Stream } = require('./pdf.js');
const { OWN } = require('./tongue.js');

/** Lines of words by shapes, which are held against each other: of a picture, and of all of a paper. */
const MOST_WORK = 1.5e7;
const MOST_WORK_IN_ALL = 1e8;
/** More words than these beside its axes and legends tell nothing without the picture. */
const MOST_WORDS = 40;
const MOST_ENTRIES = 12;
const MOST_NAMES = 12;
/** What is told of lettered plots one by one: longer than this only their names. */
const MOST_OF_PLOTS = 100;
/** More plots than these in one picture are not told one by one. */
const MOST_PLOTS = 6;

/** Whether a name would sound like two in a list. */
const hasComma = (name) => name.replace(/\([^()]*\)|\[[^[\]]*\]/g, '').includes(',');
const countOf = (words) => words.split(/\s+/).filter(Boolean).length;
const joined = (own) => plain(withoutBreaks(own.map((l) => l.said()).join(' ')));

/** The words for the number at a mark. */
const sayNumber = (l) => {
  const [, by, sign, power] = /^\s*([-−+]?[\d.]+)e([-+−]?)0*(\d+)$/i.exec(l.text) || [];
  if (by) return `${/^\+?1(?:\.0*)?$/.test(by) ? '' : `${by.replace(/^[-−]/, 'minus ')} times `}10 to the ${/[-−]/.test(sign) ? 'minus ' : ''}${power}`;
  return l.said().replace(/^((?:minus )?10) squared$/, '$1 to the 2').replace(/^((?:minus )?10) cubed$/, '$1 to the 3');
};

/** The words for an axis, behind what it is called. */
/** From one number to another; of powers, "10 to the 1", the next "to" would be one more. */
const rangeOf = (from, to) => `${from} ${/ to the /.test(from + to) ? 'up to' : 'to'} ${to}`;
function sayAxis(scale) {
  if (!scale) return '';
  const { name, names, own, isWhole, by } = scale;
  const said = name ? joined(name) : scale.isLost ? 'name not told' : '';
  if (names) return [said, names.length <= MOST_NAMES && names.every((own) => joined(own) && !hasComma(joined(own))) ? `names ${names.map(joined).join(', ')}` : `${names.length} names`].filter(Boolean).join(', ');
  return [said, isWhole ? `numbers ${rangeOf(sayNumber(own[0]), sayNumber(own.at(-1)))}${by ? `, times ${sayNumber(by).replace(/^times /, '')}` : ''}` : ''].filter(Boolean).join(', ');
}

/** Whether a plot is the bar that tells what its colours stand for: narrow, and full of colour. */
function isColourBar({ box: [x0, y0, x1, y1] }, shapes) {
  const [w, h] = [x1 - x0, y1 - y0];
  if (!(w > 0 && h > 0) || Math.min(w, h) > 0.2 * Math.max(w, h)) return false;
  const inside = shapes.filter((s) => s.op !== 'S' && s.op !== 's' && s.box[0] > x0 - 1 && s.box[2] < x1 + 1 && s.box[1] > y0 - 1 && s.box[3] < y1 + 1);
  return inside.some((s) => s.op === 'Do' || s.op === 'sh') || new Set(inside.map((s) => s.colour?.join())).size > 7;
}

const OF_LETTER = new RegExp(`^title: \\([a-z]${OWN}?\\) ?`, 'i');
/** The letter a plot is called by, "(a)" or "a" at its upper left corner or before its title: { letter, line, rest }. */
function letterOf(p, lines) {
  const [x0, , x1, y1] = p.box;
  const re = /^\(?([a-zA-Z])[).:]?(?=\s|$)/;
  if (p.title) { const m = /^\(([a-z])\)\s*/i.exec(p.title[0].text); if (m) return { letter: m[1], isInTitle: true }; }
  const near = lines.filter((l) => !l.role && isLevel(l) && l.said && re.test(l.text) && (/^\([a-zA-Z]\)/.test(l.text) || /^[a-zA-Z][).:]?$/.test(l.text)) && l.box[0] > x0 - 7 * l.size && l.box[0] < x0 + 0.3 * (x1 - x0) && l.box[1] > y1 - (/^\([a-zA-Z]\)$/.test(l.text) && l.box[0] > x0 ? 5 : 2) * l.size && l.box[1] < y1 + 3 * l.size);
  if (near.length) return near.length === 1 ? { letter: re.exec(near[0].text)[1], line: near[0] } : null;
  // or below all of it, in its middle
  const low = minOf([p.box[1], ...[p.x?.own, p.x?.name].flatMap((own) => own || []).map((l) => l.box[1])]);
  const below = lines.filter((l) => !l.role && isLevel(l) && l.said && /^\([a-z]\)$/.test(l.text) && l.box[3] < low + 0.3 * l.size && l.box[3] > low - 2.5 * l.size && l.box[0] > x0 - 7 * l.size && l.box[2] < x1 + l.size);
  return below.length === 1 ? { letter: below[0].text[1], line: below[0] } : null;
}

/** Whether a bitmap, or outlines as large as letters and as many as in a word, may hold more words. */
function mayHaveMore(shapes, lines) {
  const [a, b, c, d] = boxAround(shapes.concat(lines).map((x) => x.box));
  const area = (box) => (box[2] - box[0]) * (box[3] - box[1]);
  if (shapes.some((s) => s.op === 'Do' && area(s.box) > 0.005 * (c - a) * (d - b))) return true;
  const { size } = lines[0];
  const marks = marksIn(shapes);
  const glyphs = shapes.filter((s) => !/^[sS]$/.test(s.op) && !marks.has(s) && s.path?.length > 5 && s.box[3] - s.box[1] > 0.3 * size && s.box[3] - s.box[1] < 1.6 * size && s.box[2] - s.box[0] < 1.6 * size);
  // beside each other in a line
  return glyphs.some((g) => glyphs.filter((o) => Math.abs(o.box[1] - g.box[1]) < 0.3 * size && Math.abs(o.box[0] - g.box[0]) < 6 * size).length > 3);
}

/** Words as one entry of a list: a ; parts what is told. '' for those with a bracket that is not closed, as some of them are missing. */
function plain(words) {
  const depth = (open, close) => words.split(open).length - words.split(close).length;
  return depth('(', ')') || depth('[', ']') ? '' : words.replace(/;/g, ',').replace(/\s+/g, ' ').trim();
}

/** A picture that is stored lying on its side, turned so that most of its words are level. */
function upright({ letters, shapes }) {
  const count = (cos, sin) => letters.filter((x) => x.cos * cos + x.sin * sin > 0.99).length;
  // the names and numbers of an axis upwards alone lie so in one that stands
  const way = count(1, 0) > 0.02 * letters.length ? [1, 0] : [[0, 1], [0, -1], [-1, 0]].find((w) => count(...w) > 0.5 * letters.length) || [1, 0];
  const [cos, sin] = way;
  if (cos === 1) return { letters, shapes };
  const turn = ([x, y]) => [x * cos + y * sin, y * cos - x * sin];
  return {
    letters: letters.map((l) => { const [[x, y], [x2, y2], [c, s]] = [turn([l.x, l.y]), turn([l.x2, l.y2]), turn([l.cos, l.sin])]; return { ...l, x, y, x2, y2, cos: c, sin: s }; }),
    shapes: shapes.map((s) => ({ ...s, box: boxOf([turn(s.box.slice(0, 2)), turn(s.box.slice(2))]), path: s.path?.map(({ op, points }) => ({ op: op === 're' ? 're' : op, points: points.map(turn) })) ?? null })),
  };
}

/** Whether a line is numbers and nothing else; `unknown`: what a letter without a meaning counts as. */
const isNumbers = (l, unknown = '') => !!l.value || /^[\s\d.,+\-−–%°×()]*\d[\s\d.,+\-−–%°×()]*$/.test(l.letters.map((x) => x.text ?? unknown).join(''));
/** That numbers can be read which are told nowhere: values above bars, distances, the numbers of tiles. */
function tellLeftNumbers(out, lines) {
  const isLoose = (l) => !l.role && isNumbers(l);
  if (!out.length || !lines.some(isLoose)) return;
  out.push(/\bnumbers \S/.test(out.join('; ')) ? 'other numbers are not told' : 'the numbers are not told');
}

/**
 * What is written in a picture: its axes and legends where their places tell
 * what they are, and its other words as they stand when these are few; ''
 * for none. Nothing is said of what is drawn.
 */
function wordsIn(read, say, budget = {}) {
  const { letters, shapes } = upright(read);
  const lines = linesOf(letters);
  const work = lines.length * (shapes.length + lines.length);
  budget.work = (budget.work || 0) + work;
  if (!lines.length || lines.length > MOST_LINES || work > MOST_WORK || budget.work > MOST_WORK_IN_ALL) return '';
  // letters without a meaning, or with a wrong one, make all of them doubtful
  if (letters.filter((x) => x.text === null).length > 0.1 * letters.length) return '';
  const edges = edgesOf(shapes);
  for (const l of lines) {
    const read = readLine(l, say);
    if (read === false) return '';
    if (!read || isUnderRule(l, shapes)) continue;
    // a name of signs alone, or one that begins behind something, has lost a letter
    if (/^[=<>≤≥≈≠∼~/*·×,;:)\]}_^]/u.test(read.text) || /[,;]$/.test(read.text) || (/[^\s.\-−–]/u.test(read.text) && !/[\p{L}\d∞%°]/u.test(read.text))) continue;
    Object.assign(l, read);
    const value = (isLevel(l) || isTurned(l)) && numberOf(read.text);
    if (value && !(isLevel(l) && hasMinusDrawn(l, shapes, edges))) l.value = value;
  }
  const all = plotsOf(lines, shapes);
  // 12 beside 8 may be 128, and what stands right beside a line, or in a gap of it, belongs to it: neither tells the whole
  const inScale = new Set(all.flatMap((p) => [p.x, p.y, p.right].flatMap((s) => s?.own || [])));
  const doubtful = new Set();
  for (const [i, l] of lines.entries()) {
    for (const o of lines.slice(i + 1)) {
      const size = Math.max(l.size, o.size);
      if (!isSameWay(o, l) || Math.abs(o.level - l.level) > 0.6 * size || o.from - l.to > size || l.from - o.to > size) continue;
      // two names beside each other stand in the middle of their marks; of others nobody knows
      if (l.value && o.value && Math.max(o.from - l.to, l.from - o.to) > 0.25 * size) continue;
      for (const x of [l, o]) if (!inScale.has(x)) doubtful.add(x);
    }
  }
  for (const l of linesWithDrawn(lines, shapes)) if (!l.value) doubtful.add(l);
  for (const x of doubtful) { x.said = null; x.value = undefined; }
  for (const p of all) p.isBar = isColourBar(p, shapes);
  nameThem(all, lines, shapes);
  const legends = legendOf(lines, shapes, edgesOf(shapes), all);
  titleThem(all, lines, shapes);
  const bars = all.filter((p) => p.isBar);
  // what has numbers in a row and no name, no other axis and no legend may be anything
  const isPlot = (p) => (p.x && p.y) || p.x?.name || p.y?.name || p.right?.name;
  const plots = all.filter((p) => !p.isBar && isPlot(p));
  const out = [];
  let isLegendLost = !!legends.isSeen;
  const parts = (list) => list.map(([key, words]) => [key, words.replace(/;/g, ',')]).filter(([, words]) => words).map(([key, words]) => `${key}: ${words}`);
  const sayBar = (p) => sayAxis(p.right || p.y || p.x);
  const release = (own) => { for (const l of own || []) l.role = null; };
  const sayLegend = (groups) => {
    const list = groups.flat().map((e) => ({ name: joined([e.line]), look: e.look.words }));
    // "PDS, MMIS" beside one line would be two of them, and of a name that stands there twice nobody knows which is which
    if (!list.length || list.length > MOST_ENTRIES || new Set(list.map((e) => e.name)).size < list.length || list.some(({ name }) => !name || hasComma(name))) { if (list.length) isLegendLost = true; for (const e of groups.flat()) e.line.role = null; return ''; }
    // of one without its colour among others nobody hears that it is missing
    const isEven = new Set(groups.flat().map((e) => e.look.hue === null)).size < 2;
    const looks = list.map((e) => (isEven ? e.look : ''));
    // "Rye, Oats (red line)" sounds like one name: each has a look of its own, or none is told
    const areKnown = looks.every(Boolean) && new Set(looks).size === looks.length;
    return list.map(({ name, look }) => (areKnown ? `${name} (${look})` : name)).join(', ');
  };
  const sayPlot = (p, own) => parts([['title', p.title ? joined(p.title) : ''], ['x axis', sayAxis(p.x)], ['y axis', sayAxis(p.y)], ['y axis on the right', sayAxis(p.right)], ...own]);
  const around = (p, box) => middleOf(box, 0) > p.box[0] && middleOf(box, 0) < p.box[2] && middleOf(box, 1) > p.box[1] && middleOf(box, 1) < p.box[3];
  // numbers, or what may be such, in a row or below each other beside no plot: there is one more
  const outer = lines.filter((l) => (l.value || !l.said) && isLevel(l) && !l.role && !plots.some((p) => around(p, l.box)));
  const isInLine = (l) => [0, 1, 2].some((k) => outer.filter((o) => Math.abs(o.box[k] - l.box[k]) < 0.15 * l.size).length > 2);
  const isAll = plots.length === all.length - bars.length && outer.filter((l) => l.value).length < 2 && !outer.some(isInLine) && isAllMadeOut(plots, bars, legends, lines, shapes);
  if (plots.length === 1 && isAll) {
    out.push(...sayPlot(plots[0], [['colour bar', bars.length === 1 ? sayBar(bars[0]) : ''], ['legend', sayLegend(legends)]]));
  } else if (plots.length && isAll) {
    const named = plots.map((p) => letterOf(p, lines));
    const signs = named.map((x) => x?.letter.toLowerCase());
    const order = [...signs].sort();
    for (const x of named) if (x?.line) x.line.role = 'letter';
    // a name of one plot that was not made out is missed by who hears those of the others
    const isOfLegend = (l) => (legends.others || []).some((q) => middleOf(l.box, 0) > q[0] && middleOf(l.box, 0) < q[2] && middleOf(l.box, 1) > q[1] && middleOf(l.box, 1) < q[3]);
    const isLeft = lines.some((l) => !l.role && !l.value && !plots.some((p) => around(p, l.box)) && !isOfLegend(l));
    const places = !isLeft && named.every((x) => !x) && !lines.some((l) => /^\([a-z]\)$/i.test(l.text || '')) ? placesOf(plots) : null;
    const areLettered = !isLeft && !named.includes(null) && order.every((c, i) => c === String.fromCharCode(97 + i));
    const areInside = legends.every((g) => plots.includes(all[g.plot]));
    // one legend, or one title, of two would be taken for all there are
    const ofPlots = new Map(plots.map((p) => [p, legends.filter((g) => all[g.plot] === p)]));
    const said = new Map(plots.map((p) => [p, sayLegend(ofPlots.get(p))]));
    const legendIn = (p) => (areInside && plots.every((o) => said.get(o) || !ofPlots.get(o).length) ? said.get(p) : '');
    if (named.some((x) => x?.line && !/^\(?[a-z][).:]?$/i.test(x.line.text))) for (const p of plots) p.title = null;
    // what all of them share is true of each
    const shared = (key) => {
      const names = new Set(plots.map((p) => (p[key]?.name ? joined(p[key].name) : '')));
      if (names.size > 1 || names.has('')) return '';
      const said = new Set(plots.map((p) => sayAxis(p[key])));
      return [...(said.size === 1 ? said : names)][0];
    };
    if ((areLettered || places) && plots.length <= MOST_PLOTS) {
      out.push(...parts([['colour bar', bars.length === 1 ? sayBar(bars[0]) : '']]));
      const each = (places || order).map((c) => {
        const [p, own] = places ? [c.p, {}] : [plots[signs.indexOf(c)], named[signs.indexOf(c)]];
        return { p, letter: places ? `${c.place}: ` : `(${c}${OWN}): `, title: parts([['title', p.title ? joined(p.title) : '']]).map((x) => (own.isInTitle ? x.replace(OF_LETTER, 'title: ') : x)).filter((x) => x !== 'title: '), legend: parts([['legend', legendIn(p)]]) };
      });
      const whole = each.map(({ p, letter, title, legend }) => letter + [...title, ...sayPlot({ ...p, title: null }, []), ...legend].join('; '));
      if (countOf(whole.join(' ')) <= MOST_OF_PLOTS) out.push(...whole);
      else {
        // names that all have are told once, and numbers only where they are few
        const [x, y] = ['x', 'y'].map((key) => (shared(key) && plots[0][key].name ? joined(plots[0][key].name) : ''));
        const told = ({ p, letter, title, legend }) => { const list = [...title, ...parts([['x axis', !x && p.x?.name ? joined(p.x.name) : ''], ['y axis', !y && p.y?.name ? joined(p.y.name) : '']]), ...legend]; return list.length ? [letter + list.join('; ')] : []; };
        out.push(...parts([['x axis', x], ['y axis', y]]), ...each.flatMap(told));
      }
    }
    if (out.length && (isLegendLost || (legends.length && !out.some((x) => x.includes('legend: '))))) out.push('the legend is not told');
    tellLeftNumbers(out, lines);
    return out.join('; ');
  } else if (all.length) return '';
  else {
    // a legend that is a file of its own
    const isOnly = legends.length === 1 && lines.every((l) => l.role === 'legend') && isAllMadeOut([], [], legends, lines, shapes);
    out.push(...parts([['legend', isOnly ? sayLegend(legends) : '']]));
    if (!isOnly) for (const g of legends) release([...g.map((e) => e.line), ...(g.head ? [g.head] : [])]);
  }
  // names of a legend that was not made out may be those of one, or of two
  if (plots.length && isLegendLost && out.length) out.push('the legend is not told');
  if (plots.length && legends.others) { tellLeftNumbers(out, lines); return out.join('; '); }
  const rest = inOrder(lines.filter((l) => !l.role && isWords(l)));
  // a word that is missing, or one that may belong to the next, makes all of them a riddle
  // and so does one that something was drawn over: maybe only its ground, in a file that is read in another order than it is seen
  const isWhole = lines.every((l) => l.said || l.role) && !lines.lost.some((l) => l.letters.some((x) => x.isCovered)) && !rest.some((l) => /[\u239b-\u23b3]|[:=−+-]$/.test(l.text));
  const words = isWhole && !isPartOfList(rest, lines, shapes, (l) => plots.some((p) => around(p, l.box))) ? texts(rest, shapes) : null;
  // 1°05' and other marks that are not told count as well
  const others = lines.filter((l) => !l.role && !l.value && !isWords(l)).length;
  // the letters of its parts alone say nothing of a picture
  const isOfParts = words?.every((w) => /^\(?(?:[a-z]|[ivx]{1,4})[).]?$/i.test(w.replaceAll(OWN, ''))) && !plots.length;
  if (words?.length && !isOfParts && countOf(words.join(' ')) + others <= MOST_WORDS) {
    out.push(`the word${words.length > 1 || /\s/.test(words[0]) ? 's' : ''} ${words.join(', ')}`);
    if (mayHaveMore(shapes, rest)) out.push('there may be more words');
  }
  tellLeftNumbers(out, lines);
  return out.join('; ');
}

const PLACES = { '1 2': ['on the left', 'on the right'], '1 3': ['on the left', 'in the middle', 'on the right'], '2 1': ['above', 'below'], '3 1': ['above', 'in the middle', 'below'], '2 2': ['at the top left', 'at the top right', 'at the bottom left', 'at the bottom right'] };
/** Plots that stand in even rows and columns, in the order they are read, each with its place: [{ p, place }]; null where they do not. */
function placesOf(plots) {
  const near = (a, b, k) => Math.abs(a.box[k] - b.box[k]) < 2;
  const sorted = [...plots].sort((a, b) => (near(a, b, 3) && near(a, b, 1) ? a.box[0] - b.box[0] : b.box[3] - a.box[3]));
  const rows = [];
  for (const p of sorted) if (rows.length && near(rows.at(-1)[0], p, 3) && near(rows.at(-1)[0], p, 1)) rows.at(-1).push(p); else rows.push([p]);
  const isGrid = rows.every((r) => r.length === rows[0].length && r.every((p, k) => near(p, rows[0][k], 0) && near(p, rows[0][k], 2))) && rows.every((r, i) => !i || r[0].box[3] < rows[i - 1][0].box[1]) && rows[0].every((p, k) => !k || p.box[0] > rows[0][k - 1].box[2]);
  const names = isGrid && PLACES[`${rows.length} ${rows[0].length}`];
  return names ? rows.flat().map((p, k) => ({ p, place: names[k] })) : null;
}

/** Whether nothing is drawn or written beside these plots that may be one more, or an axis of theirs. */
function isAllMadeOut(plots, bars, legends, lines, shapes) {
  if (plots.some((p) => p.isUnclear)) return false;
  const size = maxOf([...plots.flatMap((p) => [p.x, p.y, p.right]).filter(Boolean).flatMap((s) => s.own), ...legends.flat().map((e) => e.line)].map((l) => l.size));
  const wider = ([a, b, c, d], by) => [a - by, b - by, c + by, d + by];
  const linesOf = (s) => (s ? [...s.own, ...(s.name || []), ...(s.by ? [s.by] : [])] : []);
  const around = [...plots, ...bars].map((p) => wider(boxAround([p.box, ...[...linesOf(p.x), ...linesOf(p.y), ...linesOf(p.right), ...(p.title || [])].map((l) => l.box)]), 1.5 * size)).concat([...legends.map((g) => g.box), ...(legends.others || [])].map((box) => wider(box, 1.5 * size)));
  const isIn = (box) => around.some((q) => box[0] >= q[0] && box[1] >= q[1] && box[2] <= q[2] && box[3] <= q[3]);
  const all = boxAround([...shapes.map((s) => s.box), ...lines.map((l) => l.box)]);
  const isGround = ({ box, op }) => !/^[sS]$/.test(op) && op !== 'Do' && box[2] - box[0] > 0.9 * (all[2] - all[0]) && box[3] - box[1] > 0.9 * (all[3] - all[1]);
  const isSeen = ({ box, op, colour }) => (op === 'Do' || op === 'sh' || !colour || minOf(colour) < 0.98) && Math.max(box[2] - box[0], box[3] - box[1]) > size;
  if (shapes.some((s) => isSeen(s) && !isGround(s) && !isIn(s.box))) return false;
  const inner = plots.map((p) => p.box);
  const isInside = (l) => inner.some((q) => middleOf(l.box, 0) > q[0] && middleOf(l.box, 0) < q[2] && middleOf(l.box, 1) > q[1] && middleOf(l.box, 1) < q[3]);
  return lines.every((l) => l.role || isInside(l) || (isLevel(l) && isIn(wider(l.box, -3.5 * size))));
}

/** Whether some of these words are names in a row or a column of which others are none that is told: bins "under 5", "5–10", "over 10", or the names of all rows of pictures but one. */
function isPartOfList(rest, lines, shapes, isInPlot) {
  const inLine = (a, b, k) => Math.abs(a[k] - b[k]) < 0.15 || Math.abs(a[k + 2] - b[k + 2]) < 0.15 || Math.abs(middleOf(a, k) - middleOf(b, k)) < 0.15;
  const byLetters = (l, by) => l.box.map((v) => v / by);
  // of numbers it is said that they are not told; "5–10" beside "over 10" is one of the names
  const others = lines.filter((l) => !rest.includes(l) && (l.value || !isWords(l)) && !(isNumbers(l, '?') && !/\d\s*[-−–]\s*\d/.test(l.letters.map((x) => x.text ?? '').join(''))));
  const isWithNumber = rest.some((l) => others.some((o) => isSameWay(l, o) && !(o.role && isInPlot(l)) && Math.abs(l.size - o.size) < 0.05 * l.size && [0, 1].some((k) => inLine(byLetters(l, l.size), byLetters(o, l.size), k) && Math.max(l.box[1 - k] - o.box[3 - k], o.box[1 - k] - l.box[3 - k]) < 8 * l.size)));
  if (isWithNumber) return true;
  // a bitmap about as high as a line of words, in one row or column with them, may be one of them: a formula that was pasted in
  const isLabel = ({ box }) => rest.some((l) => {
    const k = isLevel(l) ? 1 : 0;
    const across = box[k + 2] - box[k];
    const isInRow = Math.abs(middleOf(box, k) - middleOf(l.box, k)) < l.size;
    const isInColumn = box[1 - k] < l.box[3 - k] + 0.5 * l.size && box[3 - k] > l.box[1 - k] - 0.5 * l.size;
    const far = Math.max(...[0, 1].map((i) => Math.max(box[i] - l.box[i + 2], l.box[i] - box[i + 2])));
    return across > 0.5 * l.size && across < 2.2 * l.size && box[3 - k] - box[1 - k] > 0.5 * l.size && far < 15 * l.size && (isInRow || isInColumn);
  });
  if (shapes.some((s) => s.op === 'Do' && isLabel(s))) return true;
  // or a longer one, where a row or a column of names goes on
  const goesOn = ({ box }) => [0, 1].some((k) => {
    const row = rest.filter((l) => middleOf(l.box, k) > box[k] && middleOf(l.box, k) < box[k + 2]).sort((a, b) => a.box[1 - k] - b.box[1 - k]);
    if (row.length < 3 || box[k + 2] - box[k] > 6 * maxOf(row.map((l) => Math.min(l.box[2] - l.box[0], l.box[3] - l.box[1])))) return false;
    const step = maxOf(row.slice(1).map((l, i) => middleOf(l.box, 1 - k) - middleOf(row[i].box, 1 - k)));
    const [before, behind] = [middleOf(row[0].box, 1 - k) - middleOf(box, 1 - k), middleOf(box, 1 - k) - middleOf(row.at(-1).box, 1 - k)];
    return Math.max(before, behind) > 0 && Math.max(before, behind) < 1.6 * step;
  });
  if (shapes.some((s) => s.op === 'Do' && goesOn(s))) return true;
  // rows and columns of pictures
  const pictures = shapes.filter((s) => s.op === 'Do' && s.box[2] - s.box[0] > 12 && s.box[3] - s.box[1] > 12).map((s) => s.box);
  if (pictures.length < 3 || pictures.length > 400) return false;
  return [0, 1].some((k) => {
    const places = [];
    for (const box of pictures) if (!places.some((p) => Math.abs(p.at - middleOf(box, k)) < 0.2 * p.wide)) places.push({ at: middleOf(box, k), wide: box[k + 2] - box[k] });
    if (places.length < 3) return false;
    const isNamed = (p) => rest.some((l) => Math.abs(middleOf(l.box, k) - p.at) < 0.2 * p.wide && !pictures.some((q) => q[0] < l.box[0] && q[2] > l.box[2] && q[1] < l.box[1] && q[3] > l.box[3]));
    const n = places.filter(isNamed).length;
    return n > 1 && n < places.length;
  });
}

/** The words of lines, those of one text together; null when it is not certain which these are. */
function texts(lines, shapes) {
  // names below each other with a sample before each are no text of two lines
  const hasSample = ({ size, box }) => shapes.some((s) => s.box[2] <= box[0] + 0.1 * size && s.box[2] > box[0] - 3 * size && s.box[3] - s.box[1] < 2 * size && s.box[2] - s.box[0] < 8 * size && s.box[1] < box[3] && s.box[3] > box[1]);
  const out = [];
  const taken = new Set();
  for (const l of lines) {
    if (taken.has(l)) continue;
    let words = l.said();
    for (let last = l; ;) {
      const { size } = last;
      const below = lines.filter((o) => !taken.has(o) && o !== last && isSameWay(o, last) && last.level - o.level > 0.7 * size && last.level - o.level < 1.75 * size && o.from < last.to && o.to > last.from);
      if (below.length && (hasSample(last) || below.some(hasSample))) return null;
      const next = below.find((o) => last.level - o.level < CLOSE * size && Math.abs(o.size - size) < 0.03 * size && o.n > last.last && o.n - last.last < 3 && Math.abs(o.from + o.to - last.from - last.to) < 0.2 * size);
      if (below.some((o) => o !== next && (last.level - o.level < 1.6 * size || /^[\p{Ll}(]/u.test(o.text)))) return null;
      if (!next) break;
      taken.add(next);
      words += ` ${next.said()}`;
      last = next;
    }
    out.push(plain(withoutBreaks(words)));
  }
  // of "a, b" beside others nobody knows whether it is one
  if (out.includes('') || (out.length > 1 && out.some(hasComma))) return null;
  // labels of two drawings beside each other are read across both
  if (out.length > 2 && new Set(out.filter((w) => /^\(?[a-z]\)$/i.test(w.replaceAll(OWN, '')))).size > 1 && !out.every((w) => /^\(?[a-z]\)$/i.test(w.replaceAll(OWN, '')))) return null;
  const times = new Map();
  for (const w of out) times.set(w, (times.get(w) || 0) + 1);
  return [...times].map(([w, n]) => (n > 1 ? `${w} (${n} times)` : w));
}

/** Lines as they are read: in rows from above, each from the left. */
function inOrder(lines) {
  const rows = [];
  for (const l of [...lines].sort((a, b) => b.box[3] - a.box[3])) { if (rows.length && rows.at(-1)[0].box[3] - l.box[3] < 0.5 * l.size) rows.at(-1).push(l); else rows.push([l]); }
  return rows.flatMap((r) => r.sort((a, b) => a.box[0] - b.box[0]));
}

/** Whether a rule lies over some of the letters of a line, or among them: a root, a bar, a fraction. */
function isUnderRule(l, shapes) {
  const { size, box } = l;
  if (!isLevel(l) && !isTurned(l)) return false;
  const i = isLevel(l) ? 0 : 1;
  const j = 1 - i;
  // above its letters, in the direction they are read
  const height = (s) => (isLevel(l) ? middleOf(s.box, 1) - l.level : (l.sin > 0 ? -1 : 1) * middleOf(s.box, 0) - l.level);
  return shapes.some((s) => {
    const [a, b] = spanOf(s, i);
    // a slash is a line of its own in R
    const isAmong = /^[sS]$/.test(s.op) && a > box[i] && b < box[i + 2] && s.box[j] > box[j] - 0.4 * size && s.box[j + 2] < box[j + 2] + 0.4 * size && s.box[j + 2] - s.box[j] > 0.3 * size;
    if (isAmong && l.letters.every((x) => { const [from, to] = isLevel(l) ? [x.x, x.x2] : [x.y, x.y2].sort((p, q) => p - q); return Math.min(to, b) - Math.max(from, a) < 0.3 * size; })) return true;
    if (b - a < 0.3 * size || a < box[i] - 0.8 * size || b > box[i + 2] + 0.8 * size || b < box[i] + 0.2 * size || a > box[i + 2] - 0.2 * size) return false;
    const isThin = s.box[j + 2] - s.box[j] < 0.12 * size;
    if (isThin) return height(s) > -0.5 * size && height(s) < 1.4 * size;
    // the sign of a root is one path with its bar, and shuts in nothing
    return !!s.path && !s.path.some((p) => p.op === 'h') && /^[sS]$/.test(s.op) && s.path.length > 2 && s.box[j + 2] - s.box[j] < 2 * size && Math.abs(height(s) - 0.4 * size) < 0.5 * size && !isBox(s.path, s.box);
  });
}

/** Shapes that stand in a picture again and again and have few corners: the marks of points. */
function marksIn(shapes) {
  const keyOf = (s) => `${s.op} ${(s.box[2] - s.box[0]).toFixed(1)} ${(s.box[3] - s.box[1]).toFixed(1)}`;
  const count = new Map();
  for (const s of shapes) count.set(keyOf(s), (count.get(keyOf(s)) || 0) + 1);
  return new Set(shapes.filter((s) => count.get(keyOf(s)) > 2 && (s.path || []).length < 11 && s.op !== 'Do'));
}

/** The tips of arrows: small areas of few corners, or curved ones, where a line ends. */
function tipsIn(shapes) {
  const ends = [];
  const small = [];
  for (const s of shapes) {
    const list = s.path || [];
    const far = Math.max(s.box[2] - s.box[0], s.box[3] - s.box[1]);
    if (list.filter((p) => p.op === 'm').length !== 1 || list.some((p) => p.op === 're')) continue;
    if (/^[sS]$/.test(s.op) && far > 12 && !list.some((p) => p.op === 'h')) ends.push(list[0].points[0], list.at(-1).points.at(-1));
    else if (far < 15 && list.length < 8) small.push(s);
  }
  if (ends.length > 2000 || small.length > 2000) return [];
  return small.filter(({ box: [a, b, c, d] }) => ends.some((p) => p && p[0] > a - 1 && p[0] < c + 1 && p[1] > b - 1 && p[1] < d + 1));
}

/**
 * The lines of words beside which, or in a gap of which, something stands that may be
 * one more letter: signs that a program draws as outlines or puts in as a bitmap,
 * the Δ of "Dough Δ".
 */
function linesWithDrawn(lines, shapes) {
  const marks = marksIn(shapes);
  for (const tip of tipsIn(shapes)) marks.add(tip);
  const out = new Set();
  for (const l of lines) {
    if (!isLevel(l) && !isTurned(l)) continue;
    const { size, box } = l;
    const i = isLevel(l) ? 0 : 1;
    const j = 1 - i;
    // from the lowest to the highest place of a letter, across the line
    const foot = isLevel(l) ? l.level : (l.sin > 0 ? -l.level : l.level);
    const up = isLevel(l) || l.sin < 0 ? 1 : -1;
    const band = [foot - 0.3 * size * up, foot + 0.95 * size * up].sort((a, b) => a - b);
    const near = (l.endsInBlank ? 0.75 : 0.5) * size;
    if (shapes.some((s) => {
      const [high, wide] = [s.box[j + 2] - s.box[j], s.box[i + 2] - s.box[i]];
      const middle = middleOf(s.box, j);
      if (high < 0.2 * size || high > (s.op === 'Do' ? 2.2 : 1.5) * size || wide < 0.08 * size || (s.path && isBox(s.path, s.box)) || middle < band[0] || middle > band[1] || marks.has(s)) return false;
      if (s.box[i] > box[i + 2] + near || s.box[i + 2] < box[i] - near) return false;
      const over = l.letters.reduce((n, x) => { const [from, to] = (i ? [x.y, x.y2] : [x.x, x.x2]).sort((a, b) => a - b); return n + (x.text?.trim() === '' ? 0 : Math.max(0, Math.min(to, s.box[i + 2]) - Math.max(from, s.box[i]))); }, 0);
      return over < 0.3 * wide;
    })) out.add(l);
  }
  return out;
}

/** Whether the minus of a number is drawn as a line before it, and is no mark on the edge of a plot whose numbers stand at the right. */
const hasMinusDrawn = ({ size, box, level }, shapes, edges) => shapes.some((s) => s.box[3] - s.box[1] < 0.16 * size && s.box[2] - s.box[0] > 0.3 * size && s.box[2] - s.box[0] < 1.1 * size && s.box[2] < box[0] + 0.1 * size && s.box[2] > box[0] - 0.4 * size && Math.abs((s.box[1] + s.box[3]) / 2 - level - 0.3 * size) < 0.2 * size && !edges.some((e) => !e.isAcross && Math.abs(e.at - s.box[0]) < 0.6 && e.from < s.box[1] + 1 && e.to > s.box[3] - 1));

/** Whether words can be seen in a picture of which `told` says nothing: letters without a meaning are some as well. */
function hasOthers({ letters }, told) {
  // words stand without their blanks in some files, and Greek letters have names
  const LATIN = /(?:(?!\p{Script=Greek})[\p{L}\p{M}])+/gu;
  const lettersIn = (text) => text.normalize('NFKC').toLowerCase().match(LATIN) || [];
  const known = lettersIn(told.replaceAll(OWN, '').replace(/\b(?:capital|sub|prime|to the) /g, '')).join('');
  const lines = linesOf(letters);
  return lines.some((l) => {
    const text = l.letters.map((x) => x.text ?? '?').join('');
    if (/\?{3}/.test(text)) return true;
    return lettersIn(text).some((w) => w.length > 2 && !known.includes(w));
  });
}

/** `told`, what wordsIn() says of a picture, and whether there are more words. Of one of which nothing is told, nobody is helped by that. */
function withRest(read, told) {
  if (!told || /(?:^|; )other words are not told$/.test(told) || !hasOthers(read, told)) return told;
  return `${told}; other words are not told`;
}

/** What is written in the picture of a piece, or ''. `budget`: what the pictures of the paper have taken so far; a broken file is told as one without words. */
function wordsOfGraphic(pdf, fonts, p, say, budget) {
  const form = p.drawn;
  if (!(form instanceof Stream) || pdf.get(form.dict.get('Subtype'))?.name !== 'Form' || budget.bytes > MOST_IN_ALL) return '';
  try {
    const view = windowOf(p);
    const read = view && readForm(pdf, fonts, form, view, budget);
    return read ? withRest(read, wordsIn(read, say, budget)) : '';
  } catch (err) {
    if (err instanceof TypeError || err instanceof ReferenceError) budget.failed = err;
    return '';
  }
}

module.exports = { wordsIn, withRest, wordsOfGraphic };
