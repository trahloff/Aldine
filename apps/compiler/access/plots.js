/**
 * The axes of plots typed with pgfplots: which labels of a drawing are the
 * name of an axis, the title, in the legend or the names and numbers along an
 * axis. Told by what the author typed; what is not typed so stays a label.
 */
const { withoutComment, letters } = require('./source.js');
const { isText, wordsOf } = require('./elements.js');
const { boxAround, maxOf, minOf } = require('./lists.js');
const { SIGNS, FUNCTIONS } = require('./typed.js');
const { PLAIN, COLOUR, stylesIn, optionsIn, endOf, tipsIn } = require('./options.js');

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
  if (power && (times || !sign)) return (times ? sign : 1) * 10 ** power;
  const [, above, below] = /^([+−–-]?\d+)\/(\d+)$/.exec(text) || [];
  if (Number(below)) return Number(above.replace(/[−–]/, '-')) / below;
  // 1,000 is a thousand
  return parseFloat(text.replace(/[−–]/g, '-').replace(/^(-?[1-9]\d{0,2})((?:,\d{3})+)$/, (_, first, rest) => first + rest.replace(/,/g, '')).replace(',', '.'));
}

/** Where the numbers of an axis stand: on one line across, or below each other by their ends, begins or middles. */
const PLACES = [[true, (x) => x.box[1]], [false, (x) => x.box[2]], [false, (x) => x.box[0]], [false, (x) => (x.box[0] + x.box[2]) / 2]];

/** Three numbers are a scale only with the same step, as 2, 4, 6 or 1, 10, 100; the names of three things are not. */
const isEven = ([a, b, c]) => { const [x, y, z] = [a, b, c].map(worth); return Math.abs((z - y) - (y - x)) < 1e-6 * Math.abs(z - x) || (x * z > 0 && Math.abs(y / x - z / y) < 1e-6 * Math.abs(y / x) && /^10*$/.test(String(Math.round(Math.max(y / x, x / y))))); };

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
    const found = runs.filter((r) => r.length > 3 || (r.length === 3 && isEven(r))).sort((a, b) => b.length - a.length).filter((r) => {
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
function entriesOf(list, hasEmpty = false) {
  const out = [''];
  let depth = 0;
  // 4\,GB is one
  for (const c of list.match(/\\[\s\S]|[\s\S]/g) || []) {
    if (c === '{') depth++; else if (c === '}') depth--;
    if (c === ',' && !depth) out.push(''); else out[out.length - 1] += c;
  }
  return out.map((x) => x.trim()).filter((x) => x || hasEmpty);
}

/** The letters TeX makes of what is typed, with those that have a command: { want, isWhole }, not whole where a command is not known. */
function lettersTyped(tex, source) {
  let isWhole = true;
  // TeX sets the upper index first
  // \textcolor{red}{A} has no red in it
  const names = source.operators();
  const typed = source.expand(tex).replace(/\\([A-Za-z]+)/g, (whole, name) => (names.has(name) ? `{${names.get(name)}}` : whole));
  const plain = typed.replace(/\\(?:text)?color\s*(?:(?:\[[^\]]*\])\s*)?\{[^{}]*\}/g, ' ').replace(/\\(?:bm|boldsymbol|pmb|mathbf|mathrm|mathit|mathsf|mathtt|mathcal|mathbb|text|textbf|textit|textrm|textsf|texttt|emph|mbox|operatorname)\s*(?=\{)/g, ' ').replace(/\\([\\!,;:> ])/g, (whole, sign) => (sign === '\\' ? whole : ''));
  const upperFirst = plain.replace(/\\(?:begin|end)\s*\{\s*(?:gathered|aligned|split|cases|[bBpvV]?matrix|smallmatrix|(?:array|tabular)\s*\}\s*\{[^{}]*)\*?\s*\}|\\end\s*\{\s*(?:array|tabular)\s*\}/g, ' ').replace(/\\\\(?:\[[^\]]*\])?/g, ' ').replace(/_(\{[^{}]*\}|[^{}\s\\])\s*\^(\{[^{}]*\}|\\[A-Za-z]+|[^{}\s\\])/g, '^$2_$1');
  const read = upperFirst.replace(/\\([ij])math(?![A-Za-z])/g, '$1 ').replace(/\\([A-Za-z]+)\s*(\{?)/g, (_, name, brace) => {
    if (SIGNS[name]) return `${SIGNS[name]}${brace}`;
    if (FUNCTIONS.test(name)) return `${name}${brace}`;
    if (!brace) isWhole = false;
    return ` ${brace}`;
  });
  return { want: letters(read), isWhole };
}
// a wide hat is a letter to Unicode
const lettersOnPage = (label) => letters(wordsOf(label.pieces.flat()).normalize('NFKC').replace(/∆/g, 'Δ').replace(/[ˆˇ]/g, ''));

/**
 * What stands in the environment `node` of a drawing, as typed, without its
 * comments. In the argument of a macro, as \resizebox, TeX has read past it
 * when it begins: then it is found among those before that place by its number,
 * and has the words of its `labels`; '' when it has not.
 */
function typedIn(node, labels, builder) {
  const { source } = builder;
  const end = builder.event(node.to) || node.event;
  const whole = (text) => text.split('\n').map(withoutComment).join('\n').replace(/^\s*\}/, '');
  const text = whole(source.inEnvironment(node.event, end, node.text));
  const known = labels.map(lettersOnPage);
  // the sets {1, 2} and {3} have no letters, but together they say which drawing it is
  const words = known.some((x) => /\p{L}/u.test(x)) ? known.filter((x) => /\p{L}/u.test(x)) : known.join('').length > 5 ? known.filter(Boolean) : [];
  const has = (t) => { const { want } = lettersTyped(t, source); return words.filter((x) => want.includes(x)).length > 0.8 * words.length; };
  // LuaTeX and XeTeX tell no column
  source.environments ??= builder.record.events.filter((e) => e?.code === 'V');
  const alike = source.environments.filter((e) => ['text', 'file', 'line', 'column'].every((key) => e[key] === node.event[key]));
  if ((/\\/.test(text) && alike.length < 2) || !words.length) return text;
  const before = source.environmentBefore({ ...end, column: end.column || undefined }, node.text, alike.length - 1 - alike.indexOf(node.event));
  return has(before) ? whole(before) : '';
}

const KEYS = [['ylabel', 'y'], ['xlabel', 'x'], ['zlabel', 'z'], ['title', 'title']];

/** What the author typed for a key anywhere, for what a style or a command of theirs gives an axis: the letters of each value -> the value. */
function typedAnywhere(source, key) {
  source.typedForPlots ??= new Map();
  if (!source.typedForPlots.has(key)) {
    const text = source.own().map((file) => source.bare(file)).join('\n');
    source.typedForPlots.set(key, new Map(typedValues(text, key).map((typed) => [lettersTyped(typed, source).want, typed])));
  }
  return source.typedForPlots.get(key);
}

/** Finds the labels among `own` that are typed as the names of the axes, and sets their `role`. */
function nameAxes(own, text, isGroup, source) {
  const isTurned = (x) => Math.abs(x.pieces[0][0].frame?.[1] || 0) > 0.5;
  const free = () => own.filter((x) => !x.role && x.kind && x.kind !== 'number');
  const hasLegend = LEGEND.test(text);
  const find = (typed, role, isOfOthers = false) => {
    const { want, isWhole } = lettersTyped(typed, source);
    if (!want) return false;
    // an entry of the legend is no title that was typed for another plot
    const all = () => (isOfOthers && hasLegend ? free().filter((x) => !x.inTable) : free());
    let like = all().filter((x) => lettersOnPage(x) === want);
    // a name may stand in the legend as well
    if (like.some((x) => !x.inTable)) like = like.filter((x) => !x.inTable);
    if (!like.length && !isWhole && want.length > 2) like = all().filter((x) => lettersOnPage(x).includes(want));
    // they are set when all else is
    const hits = isGroup ? like : [(role === 'y' && like.findLast(isTurned)) || like.at(-1)].filter(Boolean);
    for (const x of hits) x.role = role;
    return hits.length > 0;
  };
  // the colour bar is an axis of its own, with options of its own
  const bars = typedAt(text, 'colorbar style');
  const [ofPlot, inBars] = [bars.reduceRight((t, b) => t.slice(0, b.from) + t.slice(b.to), text), bars.map((b) => b.value).join('\n')];
  for (const key of ['ylabel', 'xlabel', 'title']) for (const typed of typedValues(inBars, key)) find(typed, 'colour bar');
  let all = null;
  const here = () => (all ??= letters(text.replace(/\\([A-Za-z]+)/g, (_, name) => SIGNS[name] || ' ')));
  for (const [key, role] of KEYS) {
    const local = typedValues(ofPlot, key);
    if (local.map((typed) => find(typed, role)).some(Boolean) || local.length) continue;
    const others = KEYS.filter(([k]) => k !== key).map(([k]) => typedAnywhere(source, k));
    // what is typed here for something else, a bar called Rye, is no title because another plot has that one
    for (const [want, typed] of typedAnywhere(source, key)) if (!others.some((o) => o.has(want)) && !(want && here().includes(want))) find(typed, role, true);
  }
  for (const [axis, ...keys] of [['x', 'xticklabels', 'symbolic x coords'], ['y', 'yticklabels', 'symbolic y coords']]) {
    const names = new Set(keys.flatMap((key) => typedValues(ofPlot, key)).flatMap(entriesOf).map((t) => lettersTyped(t, source).want).filter(Boolean));
    // ≈ 200 is a note; of 30, 200, 1k, rest the first two are names like the others, where they stand in line with them
    const hits = free().filter((x) => x.kind !== 'sign' && names.has(lettersOnPage(x)));
    const isInLine = (a, b) => (axis === 'x' ? Math.abs(a.box[1] - b.box[1]) < 0.4 * a.size : Math.abs(a.box[2] - b.box[2]) < 0.4 * a.size);
    const more = own.filter((x) => !x.role && x.kind === 'number' && names.has(lettersOnPage(x)) && hits.some((y) => isInLine(x, y) && Math.abs(x.size - y.size) < 0.1 * x.size));
    for (const x of [...hits, ...more]) x.role = `along ${axis}`;
  }
}

const LEGEND = /\\addlegendentry|\\legend(?![A-Za-z])|legend entries/;

/** Options of a plot that do not change what kind it is. */
const OF_PLOT = /^(?:mark(?: options| size| repeat| phase)?|smooth|tension|domain|y domain|samples(?: y| at)?|name path(?: global)?|forget plot|error bars\/.*|[xyz] (?:dir|explicit|fixed)(?: relative)?|error (?:bar style|mark)|restrict .*|bar (?:width|shift)|pattern(?: color)?|[xy] filter\/.*|const plot(?: mark (?:left|right|mid))?|jump mark (?:left|right|mid)|area legend|no marks|no markers|mark=none|nodes near coords.*|every .*|point meta.*|visualization depends on|shader|colormap.*|unbounded coords|id|variable|legend .*|sharp plot|stack plots|area style|[xyz] ?(?:min|max|label|tick.*)|mesh\/.*|surf\/.*|scatter\/.*|fill between\/.*|on layer|very \w+)$/;

/** What an \addplot draws, or '' for nothing one sees or that is not known; `options`: those of the axis and its own. */
function kindOfPlot(own, ofAxis, isDeep, source) {
  source.stylesOfPlots ??= stylesIn(source.own().map((file) => source.bare(file)).join('\n'));
  const styles = source.stylesOfPlots;
  const wide = (text, depth = 0) => optionsIn(text).flatMap((o) => { const name = o.split('=')[0].trim(); return styles.has(name) && depth < 5 ? wide(styles.get(name), depth + 1) : [o]; });
  const mine = wide(own);
  const has = (re, list = mine) => list.some((o) => re.test(o));
  if (has(/^draw\s*=\s*none$/) || has(/^fill between/) || has(/^draw opacity\s*=\s*0$/)) return '';
  if (has(/^(?:surf|matrix plot|contour|quiver|mesh)\b/)) return has(/^mesh/) ? 'mesh' : has(/^surf|^matrix/) ? 'coloured area' : '';
  if (has(/^only marks$/) || has(/^only marks$/, wide(ofAxis))) return 'points';
  if (has(/^(?:[xy]bar(?: stacked| interval)?|hist)\b/) || (!has(/^(?:sharp plot|line legend)$/) && has(/^[xy]bar(?: stacked| interval)?$/, wide(ofAxis)))) return 'bars';
  const tips = mine.map(tipsIn).findLast(Boolean);
  if (tips && (tips.start || tips.end)) return tips.start && tips.end ? 'two-way arrow' : tips.end ? 'arrow' : 'arrow back';
  const isKnown = mine.every((o) => tipsIn(o) || PLAIN.test(o) || COLOUR.test(o) || OF_PLOT.test(o.split('=')[0].trim()) || styles.colours.has(o.split(/[=!]/)[0].trim()));
  return isKnown ? 'line' : isDeep ? '' : 'plot';
}

/** The options an environment begins with. */
function optionsAtBegin(text) {
  const open = text.search(/\S/);
  const end = text[open] === '[' ? endOf(text, open) : -1;
  return end > 0 ? text.slice(open + 1, end) : '';
}

/** Points written in full: [[x, y], …], or null. */
function pointsIn(text) {
  const out = [];
  const each = /\s*\(([^(),]{1,80}),([^(),]{1,80})\)\s*(?:\[[^\]]*\])?(?:\s*[+-]{1,2}=?\s*\([^()]*\))*/y;
  while (each.lastIndex < text.length) {
    const at = each.lastIndex;
    const m = each.exec(text);
    if (!m) return text.slice(at).trim() ? null : out;
    // a number that is computed
    if (m[1].includes('\\') || m[2].includes('\\')) return null;
    out.push([m[1].trim(), m[2].trim()]);
  }
  return out;
}

/** Plots with more points than this tell only how many; more values than these in one plot tell nothing. */
const MOST_POINTS = 12;
const MOST_VALUES = 48;
const MOST_PLOTS = 8;

/** 1,...,4 and 0,5,...,20 written out. */
function inSteps(marks) {
  const at = marks.findIndex((m) => /^(?:\.\.\.|\\[lc]?dots)$/.test(m));
  if (at < 1 || at !== marks.length - 2) return marks;
  const [first, end] = [Number(marks[at - 1]), Number(marks[at + 1])];
  const step = at > 1 ? first - Number(marks[at - 2]) : Math.sign(end - first);
  const more = Math.round((end - first) / step);
  return more > 0 && more < 100 ? [...marks.slice(0, at), ...Array.from({ length: more }, (_, i) => String(Number((first + (i + 1) * step).toPrecision(12))))] : marks;
}
const placeOf = (m) => (m.trim() && Number.isFinite(Number(m)) ? Number(m) : m.trim());
/** The number that the name of a mark is only another way to write: $10^{3}$, 20k. NaN for other names. */
function worthOfMark(name) {
  const [, value, power, thousands] = /^([-+]?[\d.]*)(?:(?:\\(?:cdot|times))?10\^([-+]?\d+))?([kKM]?)$/.exec(name.replace(/[$\s{}]|\\[,;! ]|(?<=\d),(?=\d{3})/g, '').replace(/^10\^/, '110^').replace(/^110\^/, '1\\cdot10^')) || [];
  return value ? Number(value) * (power ? 10 ** Number(power) : 1) * ({ k: 1e3, K: 1e3, M: 1e6 }[thousands] || 1) : NaN;
}

/** Whether all points of a plot lie beyond one end of an axis that is typed in numbers, where nobody sees them. */
function isOutside(points, options) {
  const limit = (key) => Number(typedValues(options, key).at(-1)?.trim() || NaN);
  return !!points?.length && ['x', 'y'].some((axis, n) => { const at = points.map((p) => Number(p[n])); return at.every((v) => v < limit(`${axis}min`)) || at.every((v) => v > limit(`${axis}max`)); });
}

/** What may be typed in an axis beside its plots and is none itself: only then is the number of its plots what one sees. */
const NO_PLOT = /^(?:begin|end|addplot|addlegendentry|addlegendentryexpanded|addlegendimage|legend|node|closedcycle|pgfplotsset|label|small|tiny|footnotesize|scriptsize|large|centering|color|linewidth|textwidth|columnwidth|relax)$/;
/** Whether an axis holds nothing that draws but the plots that are told; what stands in braces and brackets are words and options. */
function isAllOf(text) {
  let depth = 0;
  for (const m of text.matchAll(/\\([A-Za-z@]+|[^A-Za-z@])|[{}[\]]/g)) {
    if (/^[{[]$/.test(m[0])) depth++;
    else if (/^[}\]]$/.test(m[0])) depth--;
    else if (!depth && /^[A-Za-z@]/.test(m[1]) && !NO_PLOT.test(m[1])) return false;
  }
  return true;
}

/** What is plotted in an axis, as typed: lines, bars or points, with their values where they are few. */
function plotted(text, ofGroup, own, builder) {
  const legend = own.filter((x) => x.role === 'legend');
  // the words of what is typed as they are on the page; Mill^* and Mill^+ have the same letters, and are not told apart
  const wordsOn = (labels, typed) => {
    const { want } = lettersTyped(typed, source);
    const all = new Set(want ? labels.filter((x) => lettersOnPage(x) === want).map((x) => x.words()) : []);
    return all.size === 1 ? [...all][0] : null;
  };
  if (/\\(?:foreach|pgfplotsinvokeforeach|pgfplotsforeachungrouped)(?![A-Za-z])/.test(text)) return '';
  const { source } = builder;
  const open = text.search(/\S/);
  const start = text[open] === '[' ? endOf(text, open) : -1;
  const ofAxis = `${ofGroup},${start > 0 ? text.slice(open + 1, start) : ''}`;
  const plots = [];
  const seen = new Set();
  let isAll = isAllOf(text);
  // a line drawn into the plot is no bar
  let areAllBars = isAll || isAllOf(text.replace(/\\(?:draw|path)(?![A-Za-z])[^;]*;/g, ' '));
  // what the entries of the legend are for, in their order: each plot that is not forgotten, and each image typed for them alone
  const items = [...text.matchAll(/\\addlegendimage(?![A-Za-z])/g)].map((m) => ({ index: m.index }));
  for (const m of text.matchAll(/\\addplot(3)?\s*(?:\+\s*)?/g)) {
    let at = m.index + m[0].length;
    let options = '';
    if (text[at] === '[') { const end = endOf(text, at); if (end < 0) return ''; options = text.slice(at + 1, end); at = end + 1; }
    let kind = kindOfPlot(options, ofAxis, !!m[1], source);
    const next = text.indexOf('\\addplot', at);
    const rest = text.slice(at, next < 0 ? undefined : next);
    const isOther = /^\s*(?:\+\s*)?(?:fill between|graphics)/.test(rest);
    const coordinates = /^\s*(?:\+\s*)?coordinates\s*(?=\{)/.exec(rest);
    const end = coordinates && endOf(rest, coordinates[0].length);
    const points = !m[1] && end > 0 ? pointsIn(rest.slice(coordinates[0].length + 1, end)) : null;
    // how many it has: also of a table that is typed in it, a line for each
    const table = !points && /^\s*(?:\+\s*)?table\s*(?=[[{])/.exec(rest);
    const body = table && (rest[table[0].length] === '[' ? endOf(rest, table[0].length) + 1 : table[0].length);
    const lines = table && body > 0 && /^\s*\{/.test(rest.slice(body, body + 80)) ? rest.slice(body, endOf(rest, rest.indexOf('{', body))).split('\n').filter((l) => /(?:^|[\s,])[-+]?\.?\d/.test(l)).length : 0;
    if (kind === 'arrow back') { kind = 'arrow'; points?.reverse(); }
    const plot = { index: m.index };
    if (!/(?:^|,)\s*forget plot\s*(?:=\s*true\s*)?(?:,|$)/.test(options)) items.push(plot);
    // what is drawn twice in one place is seen once; of one line in two pieces the number is not told
    const same = `${options}${rest.replace(/\\addlegendentry[\s\S]*/, '')}`.replace(/[\s;]+/g, '');
    if (seen.has(same)) continue;
    seen.add(same);
    // the colour of a bar and, in front of it, its pattern
    const isForgotten = /(?:^|,)\s*forget plot\s*(?:=\s*true\s*)?(?:,|$)/.test(options);
    const data = points?.length ? JSON.stringify(points) : rest.replace(/\\addlegendentry[\s\S]*/, '').replace(/[\s;]+/g, '');
    const under = plots.findIndex((p) => p.kind === kind && (p.isForgotten || isForgotten || (kind !== 'bars' && points?.length)) && p.data === data);
    if (under >= 0 && plots[under].isForgotten) plots.splice(under, 1);
    else if (under >= 0 && isForgotten) continue;
    const look = options.replace(/(?:^|,)\s*(?:domain|samples|forget plot)\b(?:\s*=[^,]*)?/g, '').replace(/\s/g, '');
    const isPiece = !points && plots.some((p) => !p.points && p.look === look && p.isPart && options !== p.options);
    // what is not known is seen all the same
    if (!kind && !/draw\s*=\s*none|draw opacity\s*=\s*0(?![.\d])/.test(options)) isAll = areAllBars = false;
    if (isOther && /graphics/.test(rest.slice(0, 40))) isAll = areAllBars = false;
    if (kind && !isOther && !isOutside(points, ofAxis)) plots.push(Object.assign(plot, { look, data, options, isForgotten, count: points?.length || lines, isPiece, isPart: /(?:^|,)\s*domain\s*=/.test(options), kind, points }));
  }
  if (!plots.length) return '';
  const within = (m) => text.slice(m.index + m[0].length + 1, endOf(text, m.index + m[0].length));
  const entries = [...text.matchAll(/\\addlegendentry(expanded)?\s*(?:\[[^\]]*\]\s*)?(?=\{)/g)].map((m) => (m[1] ? '' : within(m)));
  const typed = /\\legend\s*(?=\{)/.exec(text);
  if (!entries.length) entries.push(...entriesOf(typed ? within(typed) : typedValues(ofAxis, 'legend entries')[0] || '', true));
  items.sort((a, b) => a.index - b.index).forEach((p, i) => { p.name = entries[i] || ''; });
  // null for a name that is typed in a way that is not known
  const number = (s) => {
    const [, sign, value, power] = /^([-+]?)([\d.]+)(?:[eE]([-+]?\d+))?$/.exec(s) || [];
    if (value === undefined) return /^[\w .-]+$/.test(s) ? s : wordsOn(own, s);
    if (power && Math.abs(power) < 5) return number(String(Number(s)));
    const said = value.length > 7 && Number(value) ? String(Number(Number(value).toPrecision(4))) : value.replace(/^\./, '0.');
    const times = power ? `10 to the ${String(Number(power)).replace('-', 'minus ')}` : '';
    return `${sign === '-' ? 'minus ' : ''}${!times ? said : Number(value) === 1 ? times : `${said} times ${times}`}`;
  };
  // the marks of an axis may have names: xtick={1,2}, xticklabels={Jan,Feb}
  // and where a point stands at none of them, or nobody knows at which, its number is not what one reads there
  const named = ['x', 'y'].map((axis, n) => {
    const names = entriesOf(typedValues(ofAxis, `${axis}ticklabels`)[0] || '').map((name) => name.trim());
    if (!names.some(Boolean)) return null;
    const marks = typedValues(ofAxis, `${axis}tick`)[0]?.trim() || '';
    const at = marks === 'data' ? (plots[0].points || []).map((q) => q[n]) : inSteps(entriesOf(marks).map((m) => m.trim()));
    if (at.length !== names.length) return new Map();
    const isNumber = names.map((name, i) => { const worth = worthOfMark(name); return Math.abs(worth - Number(at[i])) <= 1e-9 * Math.abs(worth); });
    // 30, 200, 1k and "rest" along one scale: what stands between them is read by the numbers
    return Object.assign(new Map(at.map((m, i) => [placeOf(m), names[i]])), { areNumbers: isNumber.every(Boolean), hasScale: isNumber.filter(Boolean).length > 1 && names.every((name, i) => isNumber[i] || Number.isNaN(worthOfMark(name))) });
  });
  // 5000 between 1k and 10k: none of them by its name then
  const told = (p, q, n) => (!named[n] || (named[n].areNumbers && !p.points.every((o) => named[n].has(placeOf(o[n])))) ? number(q[n]) : named[n].has(placeOf(q[n])) ? number(named[n].get(placeOf(q[n]))) : named[n].hasScale ? number(q[n]) : null);
  const hasNames = (n) => !!named[n] && !named[n].areNumbers;
  const isAcross = /(?:^|,)\s*xbar/.test(ofAxis) || (hasNames(1) && !hasNames(0) && plots.every((p) => p.kind === 'points'));
  // what is added to the one below it, or changed on its way to the page, stands at another number than the typed one
  const isStacked = /(?:^|,)\s*(?:stack plots\s*=\s*[+-]?[xy]|[xy]bar stacked)/.test(ofAxis);
  const isMoved = (p) => /(?<![A-Za-z])filter\s*[/=]/.test(`${ofAxis},${p.options}`) || optionsIn(p.options).some((o) => /^(?:[xy]?shift|[xy]scale)\s*=/.test(o)) || (isStacked && p.kind !== 'bars');
  const isFew = plots.reduce((n, p) => n + (p.points && p.points.length <= MOST_POINTS ? p.points.length : 0), 0) <= MOST_VALUES;
  const said = plots.map((p) => {
    const name = p.name ? wordsOn(legend, p.name) : null;
    const what = `${p.kind}${name ? ` ${name}` : ''}`;
    if (!p.points?.length) return { kind: p.kind, isPiece: p.isPiece };
    const { kind } = p;
    const count = { kind, text: /s$/.test(kind) ? `${p.points.length} ${what}` : `${what} through ${p.points.length} points` };
    if (p.points.length > MOST_POINTS || !isFew || isMoved(p)) return count;
    const [places, values] = [0, 1].map((n) => p.points.map((q) => told(p, q, isAcross ? 1 - n : n)));
    if (/arrow$/.test(kind) && values.length === 2 && ![...places, ...values].includes(null)) return { kind, text: `${what} from ${p.points.map((q) => `x ${told(p, q, 0)}, y ${told(p, q, 1)}`).join(' to ')}` };
    // a line straight up or across, as one at a limit
    const level = kind === 'line' && values.length > 1 && [0, 1].find((n) => p.points.every((q) => Number(q[n]) === Number(p.points[0][n])));
    if (level === 0 || level === 1) { const at = told(p, p.points[0], level); return at === null ? count : { kind, text: `${level ? 'horizontal' : 'vertical'} ${what} at ${at}` }; }
    if ([...places, ...values].includes(null)) return count;
    return { kind, text: `${what}, value${values.length > 1 ? 's' : ''} ${values.join(', ')} at ${places.join(', ')}` };
  });
  // many of one kind, as the arrows of a field, only by their number
  if (said.filter((x) => x.text).length > MOST_PLOTS) for (const x of said) delete x.text;
  const others = Map.groupBy(said.filter((x) => !x.text), (x) => x.kind);
  // a number of points or lines sounds like all there is to say
  const hasValues = (x) => /, values? | from x | at /.test(x.text || '');
  const hasErrors = /error bars/.test(ofAxis + plots.map((p) => p.options).join());
  const areOthers = said.some(hasValues);
  const missing = said.every(hasValues) ? (hasErrors ? 'error bars are not told' : '') : hasErrors ? (areOthers ? 'other values and error bars are not told' : 'the values and error bars are not told') : areOthers ? 'other values are not told' : 'the values are not told';
  // a bar with a colour of its own is a plot of its own
  const areStacked = isStacked && said.filter((x) => x.kind === 'bars').length > 1;
  // nor are two of one colour two series to whoever looks at them
  const coloursOf = (p) => optionsIn(p.options).filter((o) => /^(?:fill|color|pattern(?: color)?)\s*=/.test(o) || COLOUR.test(o)).join();
  const bars = plots.filter((p) => p.kind === 'bars').map(coloursOf).filter(Boolean);
  const areSeries = plots.every((p) => p.kind !== 'bars' || p.count > 1) && new Set(bars).size === bars.length;
  const many = (kind, n, isSure) => (kind === 'bars' && areAllBars && n > 1 && areSeries ? `bars in ${n} series` : /s$|area$|mesh$/.test(kind) ? kind : !isSure ? `${said.some((x) => x.text?.startsWith(kind)) ? 'other ' : ''}${kind}s` : `${n} ${said.some((x) => x.text?.startsWith(kind)) ? 'other ' : ''}${kind}${n > 1 ? 's' : ''}`);
  // a plot of no known kind beside others is none that one could count, nor are they all
  const hasMore = others.size > 1 && others.delete('plot');
  const isSure = isAll && !hasMore;
  // "points and 4 lines": 4 lines and points are heard as 4 of both
  const list = [...others].map(([kind, l]) => many(kind, l.length, isSure && !l.some((x) => x.isPiece))).sort((a, b) => /^\d/.test(a) - /^\d/.test(b));
  const texts = new Map();
  for (const { text } of said) if (text) texts.set(text, (texts.get(text) || 0) + 1);
  return [...[...texts].map(([text, n]) => (n > 1 ? `${text} (${n} times)` : text)), list.join(' and '), areStacked ? 'the bars stand one on another' : '', missing, hasMore ? 'other parts are not told' : ''].filter(Boolean).join('; ');
}

/** What is drawn into a plot with no \addplot and is no line, as whole sentences. */
function byHand(drawn) {
  const found = new Set();
  for (const [own, name] of drawn.matchAll(/\\(draw|path|fill|filldraw|shade|shadedraw)(?![A-Za-z])[^;]*;/g)) {
    const isSolid = !/^(?:draw|path)$/.test(name) || /(?<![A-Za-z])fill(?!\s*=\s*none)/.test(own);
    const width = Number(/line width\s*=\s*([\d.]+)\s*(?:pt|$|[,\]])/.exec(own)?.[1] || 0);
    if (/(?<![A-Za-z])circle(?![A-Za-z])/.test(own)) found.add(isSolid ? 'marked points are not told' : 'other parts are not told');
    else if (isSolid) found.add('coloured areas are not told');
    // a line as thick as that is a bar
    else if (width > 5) found.add('other parts are not told');
  }
  return [...found];
}

/** The numbers of the axes of a plot whose cells hold numbers too: the row below all of them, and the column at its left. The others get `isValue`. */
function outerScales(plot) {
  const numbers = plot.core.filter((x) => x.kind === 'number' && !x.role);
  const low = minOf(numbers.map((x) => x.box[1]));
  const row = numbers.filter((x) => x.box[1] - low < 0.35 * x.size).sort((a, b) => a.box[0] - b.box[0]);
  if (row.length < 2 || row.length === numbers.length) return [];
  const column = numbers.filter((x) => x.box[2] < row[0].box[0]).sort((a, b) => a.box[1] - b.box[1]);
  const out = [[row, true], [column, false]].flatMap(([line, isAcross]) => {
    const steps = line.slice(1).map((x, n) => Math.sign(worth(x) - worth(line[n])));
    return line.length > 1 && steps.every((w) => w && w === steps[0]) ? [Object.assign([...line], { isAcross, way: steps[0] })] : [];
  });
  if (out[0]?.isAcross) for (const x of numbers) if (!out.some((s) => s.includes(x))) x.isValue = true;
  return out[0]?.isAcross ? out : [];
}

/** Whether two boxes stand beside or above each other, a little of one in the other at most. */
const areBeside = (a, b) => [0, 1].some((i) => Math.max(a[i] - b[i + 2], b[i] - a[i + 2]) > -0.25 * Math.min(a[i + 2] - a[i], b[i + 2] - b[i]));

/**
 * The labels of each plot of a group by where they stand: `count` titles in
 * rows, each over the middle of its plot. Null where the titles are not so
 * many, or a plot would have two names of one kind. `hasBar`: whether a colour
 * bar lies below them all, which is told with the last; `core` of a plot is
 * what stands at the plot itself. `inOrder`: the same by the order they are set in.
 */
function plotsByPlace(labels, count, hasBar, inOrder) {
  const titles = labels.filter((x) => x.role === 'title').sort((a, b) => b.box[1] - a.box[1]);
  if (titles.length !== count || count < 2) return null;
  const rows = [];
  for (const t of titles) if (rows.length && rows.at(-1)[0].box[1] - t.box[1] < t.size) rows.at(-1).push(t); else rows.push([t]);
  const middle = (x) => (x.box[0] + x.box[2]) / 2;
  for (const row of rows) row.sort((a, b) => middle(a) - middle(b));
  // the lowest numbers are those of the bar
  const lines = [...new Set(labels.filter((x) => x.kind === 'number').map((x) => Math.round(x.box[1])))].sort((a, b) => a - b);
  const above = hasBar && lines.length > 1 ? lines.find((y) => y > lines[0] + 2) : -Infinity;
  const plots = new Map(rows.flat().map((t) => [t, Object.assign([], { core: [] })]));
  for (const x of labels) {
    if (x.box[3] < above - 1.5 * x.size) { plots.get(rows.at(-1).at(-1)).push(x); continue; }
    const row = rows.findLast((r) => r[0].box[3] >= x.box[3] - 0.5 * x.size) || rows[0];
    const isTurned = Math.abs(x.pieces[0][0].frame?.[1] || 0) > 0.5;
    // a name that stands turned is that of the plot at its right
    const at = isTurned ? row.findIndex((t) => middle(t) > middle(x)) : row.findIndex((t, i) => i === row.length - 1 || middle(x) < (middle(t) + middle(row[i + 1])) / 2);
    const plot = plots.get(row[at < 0 ? row.length - 1 : at]);
    plot.push(x);
    plot.core.push(x);
  }
  const out = [...plots.values()];
  marksWithTheirPlot(labels, out, inOrder);
  return out.some((p) => ['title', 'x', 'y'].some((role) => p.filter((x) => x.role === role).length > 1)) ? null : out;
}

/**
 * Puts the marks of both axes of a plot into that plot: they are set one after
 * the other, and those upwards may stand nearer to the title of the plot at
 * their left. Which plot it is, the marks below it tell; where there are none,
 * the place and the order together. What is not certain is left out.
 */
function marksWithTheirPlot(labels, plots, inOrder) {
  const runs = [[]];
  for (const x of [...labels].sort((a, b) => a.last.moment - b.last.moment)) {
    if (RANKS.has(x.role)) { if (runs.at(-1).length) runs.push([]); } else if (x.role?.startsWith('along') || (x.kind === 'number' && !x.role)) runs.at(-1).push(x);
  }
  for (const all of runs) {
    const at = (x) => plots.findIndex((p) => p.core.includes(x));
    const run = all.filter((x) => at(x) >= 0);
    if (!run.length) continue;
    const low = minOf(run.map((x) => x.box[1]));
    const below = run.filter((x) => x.role === 'along x' || (x.kind === 'number' && !x.isValue && x.box[1] - low < 0.35 * x.size));
    const places = new Set(below.map(at));
    const order = inOrder.length === plots.length ? inOrder.findIndex((p) => run.every((x) => p.includes(x))) : -1;
    const isSure = places.size === 1 && (below.length > 1 || below[0].role === 'along x');
    const own = isSure ? [...places][0] : order >= 0 && run.some((x) => at(x) === order) ? order : -1;
    for (const x of run) {
      const here = plots[at(x)];
      if (here === plots[own]) continue;
      here.splice(here.indexOf(x), 1);
      here.core.splice(here.core.indexOf(x), 1);
      if (own < 0) x.role = 'left out'; else { plots[own].push(x); plots[own].core.push(x); }
    }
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
  const all = [];
  let untold = false;
  for (const [axis, own] of axes) {
    const panels = [];
    const at = [];
    const text = typedIn(axis, own, builder);
    let isUntold = false;
    const isGroup = axis.text.startsWith('group');
    // the height of each bar is written at it
    const atAxis = new Set(scales.flat());
    if (/nodes near coords/.test(text)) for (const x of own) if (x.kind === 'number' && !x.role && !atAxis.has(x)) x.isValue = true;
    nameAxes(own, text, isGroup, builder.source);
    if (LEGEND.test(text)) for (const x of own) if (x.inTable && x.kind && !x.role) x.role = 'legend';
    // the numbers of two plots above each other are no one scale; where one plot of a group ends is only known when each has a name
    const [ofGroup, ...bodies] = isGroup ? text.split(/\\nextgroupplot(?![A-Za-z])/) : ['', text];
    // the names of a plot are set from the title to the one below it, or the other way round, as `compat` has it
    const inOrder = !isGroup ? [own] : [inTurn(own), plotsIn(own, 1), plotsIn(own, -1)].find((g) => g.length === bodies.length) || plotsIn(own, 1);
    // the titles over them tell best which is which; else the order
    const areApart = (g) => { const boxes = g.filter((x) => x.length).map((x) => boxAround((x.core || x).map((y) => y.box))); return boxes.every((a, i) => boxes.every((b, k) => k <= i || areBeside(a, b))); };
    const inPlace = isGroup ? plotsByPlace(own, bodies.length, /colorbar horizontal/.test(text), inOrder) : null;
    const groups = inPlace && areApart(inPlace) ? inPlace : inOrder;
    const areParted = !isGroup || groups.length === bodies.length;
    for (const s of scales.filter((s) => s.some((x) => own.includes(x)))) scales.splice(scales.indexOf(s), 1);
    if (groups === inPlace) scales.push(...groups.flatMap(outerScales));
    if (areParted) scales.push(...groups.flatMap((plot) => scalesIn(plot.filter((x) => !x.isValue && !scales.some((s) => s.includes(x)))))); else for (const x of own) if (x.kind === 'number') x.isValue = true;
    groups.forEach((plot, n) => {
      const said = (role) => [...new Set(plot.filter((x) => x.role === role).map((x) => x.words()))].join(', ');
      const names = Object.fromEntries(['title', 'x', 'y', 'z', 'colour bar', 'legend'].map((role) => [role, said(role)]));
      for (const name of ['x', 'y']) {
        const along = plot.filter((x) => x.role === `along ${name}`).sort((a, b) => (name === 'x' ? a.left - b.left : b.top - a.top));
        if (along.length) names[name] = [names[name], along.length > MOST_NAMES ? `${along.length} names` : `name${along.length > 1 ? 's' : ''} ${along.map((x) => x.words()).join(', ')}`].filter(Boolean).join(', ');
      }
      if (STRAIGHT.test(axis.text) && areParted) giveScales(plot, scales, names, text);
      // a number of one plot that no axis has is no label of all
      if (groups === inPlace) for (const x of plot) if (/^[-−–]?[\d.,]+$/.test(x.text) && !x.role && !x.isValue) x.role = 'left out';
      const line = Object.entries(names).filter(([, words]) => words).map(([role, words]) => `${role.length > 1 ? role : `${role} axis`}: ${words}`).join('; ');
      const what = bodies.length === groups.length ? plotted(bodies[n], optionsAtBegin(ofGroup), own, builder) : '';
      const drawn = bodies.length === groups.length ? bodies[n] : text;
      // a line at a value, typed by itself
      const lines = !/\\(?:draw|path)(?![A-Za-z])/.test(drawn) || !what ? '' : /->|<-|arrow|latex|stealth/i.test(drawn) ? 'other lines and arrows are not told' : 'other lines are not told';
      const left = [lines, ...(what ? byHand(drawn) : [])].filter(Boolean).join('; ');
      if (line || what) { panels.push([line, what, left].filter(Boolean).join('; ')); at.push(n); }
      if (!what) isUntold = true;
    });
    if (isGroup && bodies.length > 1 && !areParted) all.push({ words: [`${bodies.length} panels, not told apart`, ...panels].join('; '), box: null });
    else panels.forEach((words, n) => all.push({ words, box: boxAround(isGroup ? (groups[at[n]].core || groups[at[n]]).map((x) => x.box) : [...own.map((x) => x.box), ...builder.under(axis).filter((p) => p.box && p.stream === own[0].last.stream).map((p) => p.box)]) }));
    if (isUntold) untold = true;
  }
  const plots = all.filter((x, i) => all.findIndex((y) => y.words === x.words && JSON.stringify(y.box) === JSON.stringify(x.box)) === i);
  // a second axis at the right of the same plot is no panel
  const arePanels = plots.length > 1 && plots.every((a, i) => plots.every((b, k) => k <= i || (a.box && b.box && areBeside(a.box, b.box))));
  const out = [...new Set(plots.map((x, n) => `${arePanels ? `panel ${n + 1}: ` : ''}${x.words}`))];
  if (labels.some((x) => x.role === 'left out')) out.push(`${labels.some((x) => x.role === 'scale') ? 'other' : 'the'} numbers are not told`);
  return untold ? [...out, 'what is plotted is not told'] : out;
}

/** The same by what comes back: each plot has one title and one name for each axis, and all are set in one order. */
function inTurn(labels) {
  const all = [...labels].sort((a, b) => a.last.moment - b.last.moment);
  const isMark = (x) => x.kind === 'number' ? !x.role : !!x.role?.startsWith('along');
  // words of the author's own in the plot say nothing about the order
  const beginsWithMarks = isMark(all.find((x) => isMark(x) || RANKS.has(x.role)) || {});
  const starts = [0];
  let seen = new Set();
  all.forEach((x, i) => {
    if (!RANKS.has(x.role)) return;
    if (seen.has(x.role)) {
      let from = i;
      while (beginsWithMarks && from - 1 > starts.at(-1) && !RANKS.has(all[from - 1].role) && all[from - 1].role !== 'legend') from--;
      starts.push(from);
      seen = new Set();
    }
    seen.add(x.role);
  });
  return starts.map((from, n) => all.slice(from, starts[n + 1]));
}

const RANKS = new Map([['title', 0], ['y', 1], ['x', 2]]);

/** The labels of each plot of a group: it sets its numbers first and its names last. */
function plotsIn(labels, way) {
  const plots = [[]];
  let isNamed = false;
  for (const x of [...labels].sort((a, b) => a.last.moment - b.last.moment)) {
    const isName = !!x.role && !x.role.startsWith('along');
    // the title is set first, then the name upwards, then the one across; a plot without numbers has only names
    const ranks = isName && isNamed ? plots.at(-1).filter((o) => RANKS.has(o.role)) : [];
    const isNext = RANKS.has(x.role) && ranks.some((o) => way * (RANKS.get(o.role) - RANKS.get(x.role)) > 0 || (o.role === x.role && Math.max(...[0, 1].map((k) => Math.max(o.box[k] - x.box[k + 2], x.box[k] - o.box[k + 2]))) > x.size));
    if (isNamed && (!isName || isNext)) plots.push([]);
    isNamed = isName;
    plots.at(-1).push(x);
  }
  return plots;
}

/** The words for the power of ten at a mark, "10 to the 2" as those beside it. */
const powerOf = (words) => words.replace(/^10 squared$/, '10 to the 2').replace(/^10 cubed$/, '10 to the 3');

/** Of two numbers that nearly touch and are one label, 0.2 0.5, the outer one. */
const endOfScale = (x, i) => { const words = x.words(); return /^-?[\d.]+(?: -?[\d.]+)+$/.test(words) ? words.split(' ').at(i) : words; };

/** Adds to the `names` of a plot's axes from which number to which each goes, where it has one scale across and one upwards. */
function giveScales(plot, scales, names, text) {
  const factors = plot.filter((x) => /^[·×⋅]10/.test(x.text));
  const mine = [true, false].map((isAcross) => scales.filter((s) => s.isAcross === isAcross && plot.includes(s[0]) && !s.some((x) => x.role)));
  // an axis may have two numbers only
  const left = plot.filter((x) => x.kind === 'number' && !x.role && !x.isValue && !scales.some((s) => s.includes(x))).sort((a, b) => a.box[0] + a.box[1] - b.box[0] - b.box[1]);
  if (left.length === 2 && worth(left[1]) > worth(left[0])) for (const [i, isAcross] of [true, false].entries()) if (!mine[i].length && (mine[1 - i].length || (!isAcross && plot.some((x) => x.role === 'along x'))) && Math.abs(isAcross ? left[0].box[1] - left[1].box[1] : left[0].box[2] - left[1].box[2]) < 0.1 * left[0].size) mine[i].push(Object.assign([...left], { isAcross, way: 1 }));
  // nor from where to where, when one more stands in its line: two numbers that touch each other are read as one
  const isInLine = (x, s) => Math.abs(x.box[1] - s[0].box[1]) < 0.35 * x.size && Math.abs(x.size - s[0].size) < 0.1 * x.size;
  if (scales.some((s) => s.isAcross && s.every((x) => plot.includes(x)) && plot.some((x) => !x.role && !s.includes(x) && /^[\d.,\-−–+·×]+$/.test(x.text) && isInLine(x, s)))) return;
  // a name that a style gives stands in the middle below the numbers, or turned beside them
  const nameOf = (scale) => {
    const i = scale.isAcross ? 0 : 1;
    const middle = (x) => (x.box[i] + x.box[i + 2]) / 2;
    const [from, to] = [middle(scale[0]), middle(scale.at(-1))].sort((a, b) => a - b);
    const near = plot.filter((x) => x.kind === 'words' && !x.role && !x.inTable && (Math.abs(x.pieces[0][0].frame?.[1] || 0) > 0.5) === !scale.isAcross && Math.abs(middle(x) - (from + to) / 2) < 0.12 * (to - from) && (scale.isAcross ? x.box[3] < minOf(scale.map((y) => y.box[1])) && x.box[3] > scale[0].box[1] - 2 * x.size : x.box[2] < minOf(scale.map((y) => y.box[0])) && x.box[2] > minOf(scale.map((y) => y.box[0])) - 3 * x.size));
    return near.length === 1 ? near[0] : null;
  };
  const give = (name, scale) => {
    const typed = !names[name] && /^[xy]$/.test(name) && nameOf(scale);
    if (typed) { typed.role = name; names[name] = typed.words(); }
    // the power all of them are to be multiplied by stands above an axis upwards, below one across
    const own = factors.filter((x) => !x.role && (x.box[1] > maxOf(scale.map((y) => y.box[1]))) !== scale.isAcross);
    if (own.length > 1) return;
    const by = own.map((x) => `, times ${x.words().replace(/^(dot|times) /, '')}`).join('');
    names[name] = [names[name], `numbers ${powerOf(endOfScale(scale[0], 0))} to ${powerOf(endOfScale(scale.at(-1), -1))}${by}`].filter(Boolean).join(', ');
    for (const x of [...scale, ...own]) x.role = 'scale';
  };
  // of plots told by their places only one has the bar
  const hasBar = !plot.core || plot.length > plot.core.length;
  if (hasBar && /(?<![A-Za-z])colorbar(?![A-Za-z ]*style)(?!\s*=\s*false)/.test(text)) {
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

module.exports = { axesIn, scalesIn, nodesAbove, bare, worth, lettersTyped, lettersOnPage, typedIn };
