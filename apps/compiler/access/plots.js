/**
 * The axes of plots typed with pgfplots: which labels of a drawing are the
 * name of an axis, the title, in the legend or the names and numbers along an
 * axis. Told by what the author typed; what is not typed so stays a label.
 */
const { withoutComment, letters } = require('./source.js');
const { isText, wordsOf } = require('./elements.js');
const { maxOf, minOf } = require('./lists.js');
const { SIGNS, FUNCTIONS } = require('./typed.js');

const AXIS = /^((semilog[xy]|loglog|polar|ternary|smith)?axis|groupplot)\*?$/;
/** Axes that go across and upwards. */
const STRAIGHT = /^((semilog[xy]|loglog)?axis|groupplot)\*?$/;
/** More names than this along an axis are only counted. */
const MOST_NAMES = 20;

const nodesAbove = function* (p, builder) { for (let n = builder.tree.at[p.moment]; n; n = n.up) yield n; };
const bare = (pieces) => wordsOf(pieces).normalize('NFKC').replace(/\s/g, '');

/** What a number is worth, to tell whether it goes on from another. */
function worth({ text }) {
  const [, sign, times, power] = /^([+-]?[\d.]*?)([·×]?)10(-\d+|(?<=[·×]10)\d+)$/.exec(text.replace(/[−–]/g, '-')) || [];
  if (power && (times || !sign)) return times ? sign * 10 ** power : Number(power);
  return parseFloat(text.replace(/[−–]/g, '-').replace(',', '.'));
}

/** Where the numbers of an axis stand: on one line across, or below each other by their ends, begins or middles. */
const PLACES = [[true, (x) => x.box[1]], [false, (x) => x.box[2]], [false, (x) => x.box[0]], [false, (x) => (x.box[0] + x.box[2]) / 2]];

/**
 * The numbers of `labels` that stand in a row or below each other and rise or
 * fall, three or more, as at an axis: lists of labels, each with `isAcross`.
 */
function scalesIn(labels) {
  const taken = new Set();
  const scales = [];
  // a number at the corner may belong to either axis: the longer scale has it
  for (let round = 0; round < 3; round++) {
    const numbers = labels.filter((x) => x.kind === 'number' && !taken.has(x));
    const runs = [];
    for (const [isAcross, placeOf] of PLACES) {
      const lines = [];
      for (const x of [...numbers].sort((a, b) => placeOf(a) - placeOf(b))) {
        if (lines.length && placeOf(x) - placeOf(lines.at(-1).at(-1)) < 0.1 * x.size) lines.at(-1).push(x); else lines.push([x]);
      }
      for (const line of lines) {
        line.sort((a, b) => (isAcross ? a.box[0] - b.box[0] : a.box[1] - b.box[1]));
        let run = Object.assign([], { isAcross });
        for (const x of line) {
          const way = run.length ? Math.sign(worth(x) - worth(run.at(-1))) : 0;
          if (run.length && (!way || (run.length > 1 && way !== run.way))) { runs.push(run); run = Object.assign([], { isAcross }); }
          if (run.length) run.way = way;
          run.push(x);
        }
        runs.push(run);
      }
    }
    const found = runs.filter((r) => r.length > 2).sort((a, b) => b.length - a.length).filter((r) => {
      if (r.some((x) => taken.has(x))) return false;
      for (const x of r) taken.add(x);
      return true;
    });
    if (!found.length) break;
    scales.push(...found);
  }
  return scales;
}

/** What stands behind a key: { value, from, to } for each time, `to` behind it. */
function typedAt(text, key) {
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
    const value = text.slice(from, i).trim().replace(/^\{([\s\S]*)\}$/, '$1').trim();
    if (value) out.push({ value, from: m.index, to: i });
  }
  return out;
}
const typedValues = (text, key) => typedAt(text, key).map((x) => x.value);

/** What stands between commas, those in braces left alone. */
function entriesOf(list) {
  const out = [''];
  let depth = 0;
  for (const c of list) {
    if (c === '{') depth++; else if (c === '}') depth--;
    if (c === ',' && !depth) out.push(''); else out[out.length - 1] += c;
  }
  return out.map((x) => x.trim()).filter(Boolean);
}

/** The letters TeX makes of what is typed, with those that have a command: { want, isWhole }, not whole where a command is not known. */
function lettersTyped(tex, source) {
  let isWhole = true;
  // TeX sets the upper index first
  const upperFirst = source.expand(tex).replace(/_(\{[^{}]*\}|[^{}\s\\])\s*\^(\{[^{}]*\}|\\[A-Za-z]+|[^{}\s\\])/g, '^$2_$1');
  const read = upperFirst.replace(/\\([A-Za-z]+)\s*(\{?)/g, (_, name, brace) => {
    if (SIGNS[name]) return `${SIGNS[name]}${brace}`;
    if (FUNCTIONS.test(name)) return `${name}${brace}`;
    if (!brace) isWhole = false;
    return ` ${brace}`;
  });
  return { want: letters(read), isWhole };
}
const lettersOnPage = (label) => letters(wordsOf(label.pieces.flat()).replace(/∆/g, 'Δ'));

const KEYS = [['ylabel', 'y'], ['xlabel', 'x'], ['zlabel', 'z'], ['title', 'title']];

/** What the author typed for a key anywhere, for what a style or a command of theirs gives an axis: the letters of each value -> the value. */
function typedAnywhere(source, key) {
  source.typedForPlots ??= new Map();
  if (!source.typedForPlots.has(key)) {
    const text = source.own().map((file) => source.lines(file).map(withoutComment).join('\n')).join('\n');
    source.typedForPlots.set(key, new Map(typedValues(text, key).map((typed) => [lettersTyped(typed, source).want, typed])));
  }
  return source.typedForPlots.get(key);
}

/** Finds the labels among `own` that are typed as the names of the axes, and sets their `role`. */
function nameAxes(own, text, isGroup, source) {
  const isTurned = (x) => Math.abs(x.pieces[0][0].frame?.[1] || 0) > 0.5;
  const free = () => own.filter((x) => !x.role && x.kind && x.kind !== 'number');
  const find = (typed, role) => {
    const { want, isWhole } = lettersTyped(typed, source);
    if (!want) return false;
    let like = free().filter((x) => lettersOnPage(x) === want);
    // a name may stand in the legend as well
    if (like.some((x) => !x.inTable)) like = like.filter((x) => !x.inTable);
    if (!like.length && !isWhole && want.length > 2) like = free().filter((x) => lettersOnPage(x).includes(want));
    // they are set when all else is
    const hits = isGroup ? like : [(role === 'y' && like.findLast(isTurned)) || like.at(-1)].filter(Boolean);
    for (const x of hits) x.role = role;
    return hits.length > 0;
  };
  // the colour bar is an axis of its own, with options of its own
  const bars = typedAt(text, 'colorbar style');
  const [ofPlot, inBars] = [bars.reduceRight((t, b) => t.slice(0, b.from) + t.slice(b.to), text), bars.map((b) => b.value).join('\n')];
  for (const key of ['ylabel', 'xlabel', 'title']) for (const typed of typedValues(inBars, key)) find(typed, 'colour bar');
  for (const [key, role] of KEYS) {
    const local = typedValues(ofPlot, key);
    if (local.map((typed) => find(typed, role)).some(Boolean) || local.length) continue;
    const others = KEYS.filter(([k]) => k !== key).map(([k]) => typedAnywhere(source, k));
    for (const [want, typed] of typedAnywhere(source, key)) if (!others.some((o) => o.has(want))) find(typed, role);
  }
  for (const [axis, ...keys] of [['x', 'xticklabels', 'symbolic x coords'], ['y', 'yticklabels', 'symbolic y coords']]) {
    const names = new Set(keys.flatMap((key) => typedValues(ofPlot, key)).flatMap(entriesOf).map((t) => lettersTyped(t, source).want).filter(Boolean));
    for (const x of free()) if (names.has(lettersOnPage(x))) x.role = `along ${axis}`;
  }
}

/**
 * The axes in a drawing: takes the labels that belong to them out of `labels`
 * (sets `role`), and gives a line of words for each plot.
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
    const text = builder.source.inEnvironment(axis.event, builder.event(axis.to) || axis.event, axis.text).split('\n').map(withoutComment).join('\n');
    const isGroup = axis.text.startsWith('group');
    // the height of each bar is written at it
    const atAxis = new Set(scales.flat());
    if (/nodes near coords/.test(text)) for (const x of own) if (x.kind === 'number' && !x.role && !atAxis.has(x)) x.isValue = true;
    nameAxes(own, text, isGroup, builder.source);
    if (/\\addlegendentry|\\legend(?![A-Za-z])|legend entries/.test(text)) for (const x of own) if (x.inTable && x.kind && !x.role) x.role = 'legend';
    for (const plot of isGroup ? plotsIn(own) : [own]) {
      const said = (role) => [...new Set(plot.filter((x) => x.role === role).map((x) => x.words()))].join(', ');
      const names = Object.fromEntries(['title', 'x', 'y', 'z', 'colour bar', 'legend'].map((role) => [role, said(role)]));
      for (const name of ['x', 'y']) {
        const along = plot.filter((x) => x.role === `along ${name}`).sort((a, b) => (name === 'x' ? a.left - b.left : b.top - a.top));
        if (along.length) names[name] = [names[name], along.length > MOST_NAMES ? `${along.length} names` : `name${along.length > 1 ? 's' : ''} ${along.map((x) => x.words()).join(', ')}`].filter(Boolean).join(', ');
      }
      if (STRAIGHT.test(axis.text)) giveScales(plot, scales, names, text);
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
    const isName = !!x.role && !x.role.startsWith('along');
    if (isNamed && !isName) plots.push([]);
    isNamed = isName;
    plots.at(-1).push(x);
  }
  return plots;
}

/** The words for the power of ten at a mark, "10 to the 2" as those beside it. */
const powerOf = (words) => words.replace(/^10 squared$/, '10 to the 2').replace(/^10 cubed$/, '10 to the 3');

/** Adds to the `names` of a plot's axes from which number to which each goes, where it has one scale across and one upwards. */
function giveScales(plot, scales, names, text) {
  const factors = plot.filter((x) => /^[·×⋅]10/.test(x.text));
  const mine = [true, false].map((isAcross) => scales.filter((s) => s.isAcross === isAcross && plot.includes(s[0]) && !s.some((x) => x.role)));
  const give = (name, scale) => {
    // the power all of them are to be multiplied by stands above an axis upwards, below one across
    const own = factors.filter((x) => !x.role && (x.box[1] > maxOf(scale.map((y) => y.box[1]))) !== scale.isAcross);
    if (own.length > 1) return;
    const by = own.map((x) => `, times ${x.words().replace(/^(dot|times) /, '')}`).join('');
    names[name] = [names[name], `numbers ${powerOf(scale[0].words())} to ${powerOf(scale.at(-1).words())}${by}`].filter(Boolean).join(', ');
    for (const x of [...scale, ...own]) x.role = 'scale';
  };
  if (/(?<![A-Za-z])colorbar(?![A-Za-z ]*style)(?!\s*=\s*false)/.test(text)) {
    const isBelow = /colorbar horizontal/.test(text);
    const list = mine[isBelow ? 0 : 1];
    const far = (s) => (isBelow ? -minOf(s.map((x) => x.box[1])) : maxOf(s.map((x) => x.box[0])));
    const bar = list.length === 2 && list.reduce((a, b) => (far(b) > far(a) ? b : a));
    if (bar) { list.splice(list.indexOf(bar), 1); give('colour bar', bar); } else list.length = 0;
  }
  // what goes upwards in a view from the side is the third axis; the two others go aslant
  const isDeep = /\\addplot3|(?<![A-Za-z])zlabel/.test(text) && !/view\s*=\s*\{\s*0\s*\}\s*\{\s*90\s*\}/.test(text);
  if (mine[0].length === 1 && !isDeep) give('x', mine[0][0]);
  if (mine[1].length === 1) give(isDeep ? 'z' : 'y', mine[1][0]);
}

module.exports = { axesIn, scalesIn, nodesAbove, bare, lettersTyped, lettersOnPage };
