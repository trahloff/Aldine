/**
 * What leads to what in a drawing of TikZ, where the author typed it: a path
 * or an edge from one node to another, \draw[->] (a) -- (b), or from a place
 * to another where nodes are typed at the very same places. Nothing is taken
 * from what is near, and a style that is not known makes no arrow and no line,
 * but two things that are joined.
 */
const { withoutComment } = require('./source.js');
const { lettersTyped, lettersOnPage, nodesAbove, typedIn } = require('./plots.js');
const { SIGNS, MARKS } = require('./typed.js');
const { ordinal } = require('./trees.js');
const { expanded, frameOf, placeOf, keyOf, reckon } = require('./places.js');
const { maxOf, minOf } = require('./lists.js');
const { PLAIN, COLOUR, endOf, optionsIn, stylesIn, withoutDrawings, tipsIn } = require('./options.js');

/** More links than this are only counted. */
const MOST_LINKS = 16;
/** A label of more words is not said again in full at each of its lines. */
const LONGEST_NAME = 13;
const LEAST_OF_NAME = 4;
/** Words behind which nobody stops: an index, a bracket that opens, what joins two. */
const UNFINISHED = /(?:^| )(?:sub|superscript|open \S+|open|capital|calligraphic|blackboard|fraktur|script|bold|sans-serif|the|of|to|over|a|an|and|in|for|with|by|from|or|is|are|comma|plus|minus|times|equals|fraction|power|root|end|close)$/;
const MOST_ARROWS = 4;
/** What is read of one drawing at most. */
const MOST_STATEMENTS = 3000;
const LONGEST = 200000;
const MOST_FRAMES = 400;

const unbraced = (s) => s.trim().replace(/^\{([\s\S]*)\}$/, '$1').trim();

/** The items of a loop with those that dots stand for, {0,...,5} or {1,3,...,9}. */
function withDots(items) {
  const at = items.indexOf('...');
  if (at < 1 || at !== items.lastIndexOf('...') || at !== items.length - 2) return items;
  const isLetters = [...items.slice(0, at), items.at(-1)].every((x) => /^[a-z]$/.test(x)) || [...items.slice(0, at), items.at(-1)].every((x) => /^[A-Z]$/.test(x));
  const worth = (x) => (isLetters ? x.charCodeAt(0) : reckon(x));
  const [before, last, end] = [at > 1 ? worth(items[at - 2]) : null, worth(items[at - 1]), worth(items.at(-1))];
  if ([last, end].includes(null) || (at > 1 && before === null)) return items;
  const step = at > 1 ? last - before : end >= last ? 1 : -1;
  if (!step || (end - last) / step > 60) return items;
  const out = items.slice(0, at);
  // as PGF counts: up to the end, which it may miss
  for (let v = last + step; step > 0 ? v <= end + 1e-6 : v >= end - 1e-6; v += step) out.push(isLetters ? String.fromCharCode(v) : String(Math.round(v * 1e6) / 1e6));
  return out;
}

/** What TikZ writes for a sum: 3.0 is no whole number, unless it is cut to one. */
function computed(sum, isCut = /^\s*int\s*\(/.test(sum)) {
  const value = reckon(isCut && !/^\s*int/.test(sum) ? `int(${sum})` : sum);
  if (value === null) return null;
  const rounded = String(Math.round(value * 1e6) / 1e6);
  return !isCut && Number.isInteger(Number(rounded)) ? `${rounded}.0` : rounded;
}

/** What the options of a loop give besides its items, { name, from } each: "count=\i", "evaluate=\n as \k using int(\n+1)", "remember=\n as \last (initially 0)"; null where one is not known. */
function givenBeside(options) {
  const out = [];
  for (const option of optionsIn(options)) {
    const [, key, rest] = /^(count|evaluate|remember)\s*=\s*([\s\S]*)$/.exec(option.trim()) || [];
    const m = { count: /^\\([A-Za-z]+)(?:\s+from\s+\{?(-?\d+)\}?)?$/, evaluate: /^\\([A-Za-z]+)\s+as\s+\\([A-Za-z]+)(?:\s+using\s+([\s\S]+))?$/, remember: /^\\([A-Za-z]+)\s+as\s+\\([A-Za-z]+)(?:\s+\(initially\s+([\s\S]*)\))?$/ }[key]?.exec(unbraced(rest));
    if (!m) return null;
    out.push(key === 'count' ? { key, name: m[1], from: Number(m[2] ?? 1) } : { key, of: m[1], name: m[2], from: m[3] });
  }
  return out;
}

const NUMBERS = /\\(?:def\s*(\\[A-Za-z]+)|pgfmath(?:set|truncate)macro\s*(?:\{\s*)?(\\[A-Za-z]+)\s*\}?)\s*\{([^{}]{1,80})\}/g;
/** Puts in what macros stand for that are typed as numbers in the drawing, \def\K{3.5}, each up to where it is defined anew. `isFirst`: only those that hold for all of it, before a loop. */
function withNumbers(text, isFirst = false) {
  let out = text;
  let from = 0;
  for (let n = 0; n < 200; n++) {
    NUMBERS.lastIndex = from;
    const m = NUMBERS.exec(out);
    if (!m) break;
    const loop = out.indexOf('\\foreach');
    if (isFirst && loop >= 0 && loop < m.index) break;
    const name = m[1] || m[2];
    const again = [...out.matchAll(new RegExp(`\\\\(?:def|pgfmath(?:set|truncate)macro)\\s*(?:\\{\\s*)?\\${name}(?![A-Za-z])`, 'g'))].map((x) => x.index).find((i) => i > m.index) ?? out.length;
    const value = m[1] ? (/^\s*[-+]?[\d.]+\s*$/.test(m[3]) ? m[3].trim() : null) : computed(m[3], m[0].includes('truncate'));
    from = m.index + (value === null || (isFirst && again < out.length) ? m[0].length : 0);
    if (from > m.index) continue;
    const own = out.slice(m.index + m[0].length, again).replace(new RegExp(`\\${name}(?![A-Za-z])`, 'g'), () => (value.startsWith('-') ? `(${value})` : value));
    out = out.slice(0, m.index) + own + out.slice(again);
  }
  return out;
}

/** Decides \ifnum and \ifodd with typed numbers. */
function decided(text) {
  const re = /\\if(num|odd)(?![A-Za-z])\s*([-+]?\d+)\s*(?:([<>=])\s*([-+]?\d+))?(?!\d)/g;
  let out = '';
  let at = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if ((m[1] === 'num') !== (m[3] !== undefined)) return text;
    // up to its \else and \fi, others among them left alone
    const marks = /\\(if[A-Za-z]*|else|fi)(?![A-Za-z])/g;
    marks.lastIndex = re.lastIndex;
    let [depth, other, end] = [0, -1, -1];
    for (let k = marks.exec(text); k && end < 0; k = marks.exec(text)) { if (k[1].startsWith('if')) depth++; else if (k[1] === 'fi') { if (depth--) continue; end = k.index; } else if (!depth) other = k.index; }
    if (end < 0) return text;
    const [a, b] = [Number(m[2]), Number(m[4])];
    const isSo = m[1] === 'odd' ? a % 2 !== 0 : m[3] === '<' ? a < b : m[3] === '>' ? a > b : a === b;
    out += text.slice(at, m.index) + (isSo ? text.slice(re.lastIndex, other < 0 ? end : other) : other < 0 ? '' : text.slice(other + 5, end));
    at = end + 3;
    re.lastIndex = at;
  }
  return out + text.slice(at);
}

/** What stands between marks as \\ and & that are in no braces. */
function partsAt(text, mark) {
  const out = [''];
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (!depth && text.startsWith(mark, i)) { out.push(''); i += mark.length - 1; continue; }
    // the lines of an environment in a cell are none of the matrix
    const [, sign] = /^\\(begin|end)\s*\{/.exec(text.slice(i, i + 12)) || [];
    if (sign) depth += sign === 'begin' ? 1 : -1;
    if (text[i] === '\\') { out[out.length - 1] += text.slice(i, i + 2); i++; continue; }
    if (text[i] === '{') depth++; else if (text[i] === '}') depth--;
    out[out.length - 1] += text[i];
  }
  if (!out.at(-1).trim()) out.pop();
  return out;
}

/** Writes the loops over typed lists out; `isWhole` is false where one counts in a way that is not known. */
function writeLoopsOut(text, state, depth = 0) {
  let out = '';
  let at = 0;
  for (;;) {
    const m = /\\foreach\s*((?:\\[A-Za-z]+\s*(?:\/\s*)?)+)(\[[^\]]*\])?\s*in\s*(?=[{\\])/g;
    m.lastIndex = at;
    const hit = m.exec(text);
    if (!hit) return out + text.slice(at);
    out += text.slice(at, hit.index);
    let i = hit.index + hit[0].length;
    const isTyped = text[i] === '{';
    const listEnd = isTyped ? endOf(text, i) : i;
    if (listEnd < 0) { state.isWhole = false; return out; }
    const list = isTyped ? text.slice(i + 1, listEnd) : '';
    i = isTyped ? listEnd + 1 : i + (/^\\[A-Za-z]+/.exec(text.slice(i)) || [''])[0].length;
    while (/\s/.test(text[i] || '')) i++;
    let body;
    if (text[i] === '{') { const end = endOf(text, i); if (end < 0) { state.isWhole = false; return out; } body = text.slice(i + 1, end); at = end + 1; }
    else { let k = i; let open = 0; while (k < text.length && !(text[k] === ';' && !open)) { if (text[k] === '\\') k++; else if (text[k] === '{') open++; else if (text[k] === '}') open--; k++; } body = text.slice(i, k + 1); at = k + 1; }
    const names = [...hit[1].matchAll(/\\([A-Za-z]+)/g)].map((x) => x[1]);
    const items = withDots(optionsIn(list));
    const beside = hit[2] ? givenBeside(hit[2].slice(1, -1)) : [];
    if (!isTyped || !beside || beside.length > 6 || depth > 3 || !items.length || items.length > 60 || items.some((x) => /\.\.\./.test(x)) || out.length > LONGEST) { state.isWhole = false; continue; }
    const put = (t, name, value) => (value === null || value === undefined ? t : t.replace(new RegExp(`\\\\${name}(?![A-Za-z])`, 'g'), () => value));
    let last = null;
    items.forEach((item, nth) => {
      // loops in loops
      state.written = (state.written || 0) + body.length + 100;
      if (state.written > 5 * LONGEST) { state.isWhole = false; return; }
      const values = item.split('/').map(unbraced);
      const own = names.map((name, n) => [name, values[n] ?? values.at(-1)]);
      const all = [...own];
      for (const { key, of, name, from } of beside) {
        const inner = () => all.reduce((t, [n, value]) => put(t, n, value), from ?? `\\${of}`);
        all.push([name, key === 'count' ? String(from + nth) : key === 'evaluate' ? computed(inner()) : last ? last.find(([n]) => n === of)?.[1] : from]);
      }
      last = all;
      out += writeLoopsOut(all.reduce((t, [name, value]) => put(t, name, value), body), state, depth + 1);
    });
  }
}

/** Reads options: { start, end } of a path, whether it has a head there, null where that is not known; its look; whether it is drawn at all. */
const WIDTHS = { 'ultra thin': 0.1, 'very thin': 0.2, thin: 0.4, semithick: 0.6, thick: 0.8, 'very thick': 1.2, 'ultra thick': 1.6 };
function readOptions(text, styles, into, depth = 0) {
  for (const option of optionsIn(text)) {
    // styles that call each other
    if ((into.count = (into.count || 0) + 1) > 200) { into.isKnown = false; return into; }
    if (/^"/.test(option)) { into.quoted?.push(option); continue; }
    if (/\/\.(?!try)[a-z ]+(?:=|$)/.test(option)) continue;
    const tips = tipsIn(option);
    if (tips) { Object.assign(into, tips); continue; }
    if (/^(?:draw\s*=\s*none|opacity\s*=\s*0|draw opacity\s*=\s*0|transparent|white|draw\s*=\s*white|color\s*=\s*white)$/.test(option)) { into.isHidden = true; continue; }
    const [, far, unit] = /^line width\s*=\s*([\d.]+)\s*(mm|pt|cm|em|ex)?$/.exec(option) || [];
    if (far) into.wide = far * (UNITS[unit] || 1);
    if (WIDTHS[option]) into.wide = WIDTHS[option];
    const [, clear] = /^(?:draw )?opacity\s*=\s*([\d.]+)$/.exec(option) || [];
    if (clear) into.clear = Number(clear);
    if (/^draw(?:\s*=|$)/.test(option)) into.isDrawn = true;
    if (/^(?:densely |loosely )?dashed$|^dash pattern/.test(option)) into.look = 'dashed ';
    if (/^(?:densely |loosely )?dotted$/.test(option)) into.look = 'dotted ';
    if (/^(?:decorate|decoration|postaction|mark)\b/.test(option)) { into.isDecorated = true; continue; }
    const name = option.split('=')[0].replace(/\/\.try$/, '').trim();
    if (styles.has(name) && depth < 6) {
      const value = option.includes('=') ? unbraced(option.slice(option.indexOf('=') + 1)) : '';
      readOptions(styles.get(name).replace(/#1/g, () => value), styles, into, depth + 1);
    } else if (!PLAIN.test(option) && !COLOUR.test(option) && !styles.colours.has(name.split('!')[0])) into.isKnown = false;
  }
  return into;
}

/** Where an arrow goes that is typed in numbers; '' for one that goes aslant, or in a frame that is turned. */
function wayOf(a, b) {
  if (!a || !b || a.id !== b.id || a.isTurned) return '';
  const [x, y] = [b.x - a.x, b.y - a.y];
  if (!x === !y) return '';
  return x ? (x > 0 ? 'to the right' : 'to the left') : y > 0 ? 'upwards' : 'downwards';
}

/** A node that is set beside its place, not on it. */
const BESIDE = /^(?:above|below|left|right|anchor|north|south|east|west)\b/;
/** Its place is not that where it is typed; a box around others, fit=(a)(b), stands where they do and is none of them. */
const MOVED = /^(?:[xy]?shift|at|fit)\s*=|\bof\b|^(?:above|below|left|right)[a-z ]*=\s*\{?(?:\d*[1-9]\d*(?:\.\d+)?|0?\.(?:[6-9]\d*|5\d*[1-9]\d*))\s*(?:(?:cm)\s*)?\}?$/;
const isMark = (typed) => /^\$?\s*(?:\\(?:bullet|circ|cdot|ast|star|times|textbullet)|[•·*])\s*\$?$/.test(typed);
const isNumber = (typed) => /^(?:\s*\\(?:tiny|scriptsize|footnotesize|small)(?![A-Za-z]))?\s*\$?\s*[-−]?[\d.,]+\s*\$?$/.test(typed);
const isOrigin = (typed) => isNumber(typed) || /^\$?\s*[Oo]\s*\$?$/.test(typed);

const NAME = /^([A-Za-z\d][\w \-':+*/=]*?)(?:\.[A-Za-z\d][\w ]*)?$/;
/** Whether what is typed in brackets is a name, and no place: of a node this reader has not seen, in a loop or by a macro. */
const isName = (typed) => /[A-Za-z\\]/.test(typed) && !/[,:$|]/.test(typed);

const UNITS = { mm: 2.85, pt: 1, cm: 28.5, em: 10, ex: 4.3 };
/** The node that a node without a name hangs on, right at one of its corners or sides, "above right=0mm and 1mm of fetch.north west"; else null: what a box has on it says something of that box. */
function hungOn(opts) {
  const [, , far, unit, node] = /(?:^|,)\s*(above|below|left|right)(?: (?:left|right))?\s*=\s*(?:([\d.]+)\s*(mm|pt|cm|em|ex)(?:\s+and\s+[\d.]+\s*(?:mm|pt|cm|em|ex))?\s+)?of\s+\{?([^,.}]+)\.[a-z][a-z ]*\}?\s*(?=,|$)/.exec(opts) || [];
  return node && (far || 0) * (UNITS[unit] || 1) < 6 ? node.trim() : null;
}

/** Commands between the statements of a drawing that draw nothing. */
const QUIET = /^(?:begin|end|tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge|bf|it|rm|sf|tt|bfseries|mdseries|itshape|upshape|rmfamily|sffamily|ttfamily|normalfont|centering|color|colorlet|definecolor|providecolor|providecommand|renewcommand|setlength|addtolength|newlength|newdimen|newcount|setcounter|usetikzlibrary|usepgflibrary|label|caption|[vh]space|hfill|noindent|par|quad|qquad|relax|scalefont|selectfont|fontsize|boldmath|unboldmath|mathversion|else|fi|unskip|ignorespaces|protect|textwidth|linewidth|columnwidth|tikzmath|tdplotsetmaincoords|foreach|sisetup)$/;

/** The drawing as typed: { nodes: name -> { typed, label, at, key, isBeside }, links, arrows, isWhole }. */
class Reading {
  constructor(styles) { Object.assign(this, { styles, nodes: new Map(), strokes: [], links: [], arrows: [], others: 0, untold: 0, isUncounted: false, isWhole: true, count: 0, frames: new Map(), unknown: new Set() }); }

  frame(options) {
    if (!this.frames.has(options)) this.frames.set(options, this.frames.size < MOST_FRAMES ? frameOf(options, this.styles) : null);
    return this.frames.get(options);
  }

  /** Reads the statements of a body with the options that hold for it. */
  body(text, options, depth = 0) {
    let at = 0;
    while (at < text.length && this.count++ < MOST_STATEMENTS) {
      const m = /\\(begin\s*\{scope\}|draw|path|filldraw|fill|shade|shadedraw|clip|node|coordinate|matrix|graph|pic|useasboundingbox|tikzset|tikzstyle|pgf[A-Za-z@]+|def|let|newcommand|if[A-Za-z]*|only|visible|uncover|onslide|alt)(?![A-Za-z])/g;
      m.lastIndex = at;
      const hit = m.exec(text);
      this.note(text.slice(at, hit?.index));
      if (!hit) return;
      at = hit.index + hit[0].length;
      if (hit[1].startsWith('begin')) {
        const end = this.endOfScope(text, at);
        let own = options;
        const open = at + /^\s*/.exec(text.slice(at, at + 50))[0].length;
        if (text[open] === '[') { const shut = endOf(text, open); if (shut < 0) break; own = `${options},${text.slice(open + 1, shut)}`; at = shut + 1; }
        if (depth < 20) this.body(text.slice(at, end), own, depth + 1);
        at = end;
        continue;
      }
      if (/^(?:tikzset|tikzstyle)$/.test(hit[1])) continue;
      // what follows may not be drawn
      if (/^(?:if|only|visible|uncover|onslide|alt)/.test(hit[1])) { this.isVoid = true; return; }
      if (/^(?:def|let|newcommand|pgf|graph|pic)/.test(hit[1])) { if (!/^pgf(?:math|deco|key)/.test(hit[1])) this.isWhole = false; if (/^pgf(?:transform|low|set[xyz]vec)/.test(hit[1])) options += `,cm=${at}`; at += /^\s*(?:\\[A-Za-z]+)?/.exec(text.slice(at, at + 80))[0].length; continue; }
      let end = at;
      for (let open = 0; end < text.length && !(text[end] === ';' && !open); end++) { if (text[end] === '\\') end++; else if (text[end] === '{') open++; else if (text[end] === '}') open--; }
      this.path(hit[1], text.slice(at, end), options);
      at = end + 1;
    }
  }

  /** Notes the commands between two statements that this reader does not know: they may draw. */
  note(text) {
    if (text.length > 20000) { this.isWhole = false; return; }
    let depth = 0;
    for (const m of text.matchAll(/\\([A-Za-z]+|.)|[{}]/gs)) {
      if (m[0] === '{') depth++; else if (m[0] === '}') depth--; else if (depth < 1 && /^[A-Za-z]/.test(m[1] || '') && !QUIET.test(m[1])) this.unknown.add(m[1]);
    }
  }

  endOfScope(text, at) {
    const marks = /\\(begin|end)\s*\{scope\}/g;
    marks.lastIndex = at;
    let depth = 1;
    for (let m = marks.exec(text); m; m = marks.exec(text)) { depth += m[1] === 'begin' ? 1 : -1; if (!depth) return m.index; }
    return text.length;
  }

  /** The cells of a matrix of nodes, each called by its row and column, m-1-2; where they stand is computed. Of another matrix the nodes in its cells. */
  matrix(text, options) {
    let at = 0;
    let opts = '';
    let name = null;
    let cells = null;
    while (cells === null) {
      while (/\s/.test(text[at] || '')) at++;
      if (/^at(?![A-Za-z])/.test(text.slice(at, at + 3))) { at = text.indexOf(')', at) + 1; if (!at) break; continue; }
      const end = /[[({]/.test(text[at] || '') ? endOf(text, at) : -1;
      if (end < 0) break;
      const inner = text.slice(at + 1, end);
      if (text[at] === '[') opts += `,${inner}`; else if (text[at] === '(') name = inner.trim(); else cells = inner;
      at = end + 1;
    }
    if (cells === null) { this.isWhole = false; return; }
    const all = expanded(opts, this.styles);
    const has = (re) => all.find((o) => re.test(o));
    name ??= has(/^name\s*=/)?.split('=')[1].trim() ?? null;
    const isMath = !!has(/^matrix of math nodes$/);
    const isOfNodes = isMath || !!has(/^matrix of nodes$/);
    // what is drawn in each cell or between them
    if (has(/\\(?:draw|path)(?![A-Za-z])/)) this.isWhole = false;
    partsAt(cells, '\\\\').forEach((row, r) => partsAt(r ? row.replace(/^\s*\[[^\]]*\]/, '') : row, has(/^ampersand replacement\s*=/) ? '\\&' : '&').forEach((cell, c) => {
      let typed = cell.trim().replace(/^\[[-\d.]+\s*(?:cm|mm|pt|em|ex)\]/, '').trim();
      const own = /^\|([^|]*)\|/.exec(typed);
      if (own) typed = typed.slice(own[0].length).trim();
      if (!isOfNodes || /^\\(?:node|draw|path)(?![A-Za-z])/.test(typed)) { this.body(`${typed};`, `${options},cm=cell${this.count++}`); return; }
      if (!typed || this.nodes.size > MOST_STATEMENTS) return;
      const called = /\(([^()]+)\)/.exec(own?.[1] || '')?.[1].trim();
      if (name === null && !called) return;
      // a name of its own takes the place of m-1-2
      this.nodes.set(called || `${name}-${r + 1}-${c + 1}`, { typed: isMath ? `$${typed}$` : typed, label: '', at: null, place: null, key: null, isBeside: false, isDrawn: false });
    }));
  }

  /** What holds for a path or an edge with its own options. */
  look(options, own, isEdge = false) {
    const name = isEdge ? 'every edge' : 'every path';
    let every = this.styles.get(name) || '';
    for (const option of optionsIn(options)) {
      const [, key, append, value] = /^(every \w+)\s*\/\.(append )?style\s*=\s*([\s\S]*)$/.exec(option) || [];
      if (key === name) every = append ? `${every},${unbraced(value)}` : unbraced(value);
    }
    const look = readOptions([options, every, own].filter(Boolean).join(','), this.styles, { start: false, end: false, look: '', isKnown: true, isDrawn: isEdge, isHidden: false, isDecorated: false, wide: 0.4, clear: 1, quoted: isEdge ? [] : null });
    // the stroke of a marker behind words, and no line
    if (!look.start && !look.end && (look.wide > 5.9 || (look.clear < 0.36 && look.wide > 1.9))) look.isHidden = true;
    return look;
  }

  /** Reads one path: its nodes, and its lines from point to point, each a named node or a place. */
  path(command, text, options, depth = 0) {
    let at = 0;
    let own = '';
    /** Where the path is: { name, place, key }. */
    let here = null;
    /** The part of the path that is being drawn; only the last one has heads. */
    let line = null;
    let step = null;
    let labels = [];
    const lines = [];
    let shapes = 0;
    let isLastDrawn = false;
    let sign = '';
    const nowhere = { name: null, place: null, key: null };
    const frame = () => this.frame(`${options},${own}`);
    const skip = () => { while (/\s/.test(text[at] || '')) at++; };
    const group = (open) => { skip(); if (text[at] !== open) return null; const end = endOf(text, at); if (end < 0) { at = text.length; return null; } const inner = text.slice(at + 1, end); at = end + 1; return inner; };
    const word = (re) => { skip(); re.lastIndex = at; const m = re.exec(text); if (m) at = re.lastIndex; return m; };
    /** The point typed in brackets, behind `sign`, + or ++. */
    const pointOf = (inner, sign = '') => {
      // [xshift=4mm]a.south is a place at a
      const typed = inner.trim().replace(/^\[\s*[xy]shift\s*=\s*-?[\d.]+\s*(?:(?:pt|mm|cm|em|ex)\s*)?(?:,\s*[xy]shift\s*=\s*-?[\d.]+\s*(?:(?:pt|mm|cm|em|ex)\s*)?)?\]\s*(?=[A-Za-z])/, '');
      const name = NAME.exec(typed)?.[1];
      if (!sign && name !== undefined && this.nodes.has(name)) return { name, place: name === typed ? this.nodes.get(name).place : null, key: null };
      // a line to a node that is not known ends there, and another begins
      if (!sign && isName(typed)) { this.isWhole = false; return { ...nowhere, isUnknown: true }; }
      const place = placeOf(typed, frame(), sign ? (here?.place ?? null) : undefined);
      return { name: null, place, key: keyOf(place) };
    };
    const goTo = (point) => {
      if (step) {
        if (!line) lines.push(line = { points: [here || nowhere], steps: [], kinds: [] });
        line.points.push(point); line.steps.push(labels); line.kinds.push(step);
        isLastDrawn = true;
      } else line = null;
      step = null; labels = [];
    };
    const node = (isCoordinate, point) => {
      let opts = '';
      let name = null;
      let set = point;
      for (;;) {
        const o = group('[');
        if (o !== null) { opts += `,${o}`; continue; }
        const n = group('(');
        if (n !== null) { name = n.trim(); continue; }
        if (word(/at(?![A-Za-z])/y)) { const p = group('('); set = p === null ? nowhere : { ...pointOf(p), name: NAME.exec(p.trim())?.[1] ?? null }; continue; }
        break;
      }
      const typed = isCoordinate ? '' : unbraced(group('{') || '');
      name ??= /(?:^|,)\s*name\s*=\s*([^,]+)/.exec(opts)?.[1].trim() ?? null;
      const [, label] = /(?:^|,)\s*label\s*=\s*(?:\{?\s*(?:\[[^\]]*\]\s*)?(?:[a-z\d. ]+:)?\s*)([\s\S]*)$/.exec(opts) || [];
      const all = expanded(opts, this.styles);
      const place = set && !all.some((o) => MOVED.test(o)) ? set.place : null;
      const told = { typed, label: label ? unbraced(optionsIn(label)[0].replace(/\}+$/, (b) => ((label.match(/\{/g) || []).length < (label.match(/\}/g) || []).length ? b.slice(1) : b))) : '', at: set?.name ?? null, place, key: keyOf(place), isBeside: all.some((o) => BESIDE.test(o)), isDrawn: !isCoordinate && all.some((o) => /^(?:draw|fill)(?:\s*=|$)/.test(o)) };
      if (name === null && typed) told.on = hungOn(opts);
      // white behind its words: it stands on something
      told.isOnWhite = name === null && !!typed && !all.some((o) => /^draw(?:\s*=|$)/.test(o)) && !told.isBeside && all.some((o) => /^fill\s*=\s*white$/.test(o));
      if (name && this.nodes.has(name)) Object.assign(this.nodes.get(name), { typed: '', label: '', place: null, key: null, isTwice: true }); else if (name && !/[\\#]/.test(name)) this.nodes.set(name, told); else this.nodes.set(`\u0000${this.nodes.size}`, told);
      // of an automaton: `accepting`, or a border that is double, which the words of the paper have to explain
      const isOne = (re) => [...optionsIn(opts), ...all].some((o) => re.test(o.trim()));
      if (isOne(/^accepting(?:$|\s+by\s)/)) told.isAccepting = true; else if (isOne(/^double(?:$|\s*=)/)) told.isDouble = true;
      const start = isCoordinate ? undefined : all.findLast((o) => /^initial(?!\s*(?:distance|by diamond|by circle))/.test(o));
      if (start !== undefined) {
        // the library writes "start" and draws an arrow from there
        const words = all.map((o) => /^initial text\s*=\s*([\s\S]*)$/.exec(o)).findLast(Boolean);
        const from = `\u0000start ${this.nodes.size}`;
        this.nodes.set(from, { typed: words ? unbraced(words[1]) : 'start', label: '', at: null, place: null, key: null, isBeside: false, isDrawn: false });
        this.strokes.push({ points: [{ name: from, place: null, key: null }, { name, place: null, key: null }], steps: [[]], kinds: ['bent'], look: this.look(options, '->', true), start: false, end: true });
      }
      return { opts, typed };
    };
    // a node that is typed without a place stands at the origin
    if (command === 'node' || command === 'coordinate') node(command === 'coordinate', { name: null, place: placeOf('0,0', frame()), key: null });
    if (command === 'matrix') { this.matrix(text, options); return; }
    while (at < text.length) {
      skip();
      if (at >= text.length) break;
      const c = text[at];
      if (c === '[') { own += `,${group('[') || ''}`; continue; }
      if (c === '+') { at++; sign += '+'; continue; }
      if (c === '(') {
        const inner = group('(');
        if (inner === null) break;
        const point = pointOf(inner, sign);
        goTo(point);
        // behind a single + the next place is counted from the same as this one
        here = sign === '+' ? { ...point, place: here?.place ?? null } : point;
        if (sign === '+') here.shown = point;
        sign = '';
        continue;
      }
      if (word(/--|\|-|-\|/y)) { step = text.startsWith('--', at - 2) ? '--' : 'bent'; continue; }
      if (word(/\.\./y)) {
        if (word(/controls(?![A-Za-z])/y)) {
          for (let n = 0; n < 2; n++) { while (word(/\+/y)); group('('); if (n || !word(/and(?![A-Za-z])/y)) break; }
          word(/\.\./y);
        }
        step = 'bent';
        continue;
      }
      if (word(/to(?![A-Za-z])/y)) { step = 'bent'; const o = group('['); if (o !== null) own += `,${o}`; if (/^\s*open\s*(?:,|$)/.test(o || '')) { step = null; labels = []; } continue; }
      if (word(/edge(?![A-Za-z])/y)) {
        if (word(/from\s+parent/y)) { this.isWhole = false; return; }
        const o = group('[') || '';
        const on = [];
        while (word(/node(?![A-Za-z])/y)) on.push(node(false, null).typed);
        const plus = word(/\++/y)?.[0] || '';
        const goal = group('(');
        while (word(/node(?![A-Za-z])/y)) on.push(node(false, null).typed);
        const look = this.look(`${options},${own}`, o, true);
        for (const q of look.quoted) on.push(unbraced(/^"([\s\S]*?)"/.exec(q)?.[1] || ''));
        if (here && goal !== null) this.strokes.push({ points: [here, goal.trim() ? pointOf(goal, plus) : here], steps: [on], kinds: ['bent'], look, start: look.start, end: look.end }); else this.others++;
        continue;
      }
      if (word(/node(?![A-Za-z])/y)) {
        const isOnLine = !!step || /^\s*(?:\[[^\]]*(?:midway|near |pos\s*=))/.test(text.slice(at, at + 300));
        const { opts, typed } = node(false, isOnLine ? null : here?.shown || here);
        if (!typed) continue;
        if (step) labels.push(typed);
        else if (isOnLine && line && /(?:^|,)\s*(?:midway|near (?:start|end)|very near (?:start|end)|at start|pos\s*=)/.test(opts)) line.steps.at(-1).push(typed);
        continue;
      }
      if (word(/coordinate(?![A-Za-z])/y)) { node(true, step ? null : here?.shown || here); continue; }
      if (word(/cycle(?![A-Za-z])/y)) {
        if (step && line) { line.points.push(line.points[0]); line.steps.push(labels); line.kinds.push(step); line.isClosed = true; here = line.points[0]; } else shapes++;
        step = null; labels = []; line = null;
        continue;
      }
      // the nodes of a tree; its lines are told by trees.js
      if (word(/child(?![A-Za-z])/y)) {
        this.isWhole = false;
        if (word(/foreach(?![A-Za-z])/y)) break;
        group('[');
        const body = group('{');
        // where a child stands is computed
        if (body !== null && depth < 50) this.path('path', body, `${options},cm=${this.count++}`, depth + 1);
        continue;
      }
      // a shape at this place
      if (word(/(?:circle|ellipse)(?![A-Za-z])/y)) { if (group('[') === null) group('('); continue; }
      const shape = word(/(?:rectangle|grid|arc|plot|parabola|sin|cos|bend|let|pic|foreach|decorate|svg)(?![A-Za-z])/y)?.[0];
      if (shape) {
        // a frame is no line that anybody misses
        if (shape !== 'rectangle') shapes++;
        if (/^(?:let|pic|foreach|svg)$/.test(shape)) { this.isWhole = false; break; }
        step = null; line = null; labels = []; isLastDrawn = false; here = nowhere;
        group('['); while (word(/\+/y)); group('(');
        continue;
      }
      if (c === '{') { group('{'); continue; }
      at++;
    }
    if (!lines.length && !shapes) return;
    const look = this.look(options, own);
    if (!(/^(?:draw|filldraw|shadedraw)$/.test(command) || look.isDrawn)) return;
    this.others += shapes;
    lines.forEach((l, n) => {
      const hasHeads = isLastDrawn && n === lines.length - 1 && !l.isClosed;
      this.strokes.push({ ...l, look, start: hasHeads && look.start, end: hasHeads && look.end });
    });
  }

  /** The node with words that a point is: itself, or the one that is set at its place; null where there are none or several. */
  nodeAt(point) {
    const { nodes } = this;
    const own = point.name !== null ? nodes.get(point.name) : null;
    if (own?.typed || own?.label) return point.name;
    if (!this.atPlaces) {
      this.atPlaces = new Map();
      for (const [id, x] of nodes) if (x.typed || x.label) for (const key of [x.key, x.at !== null && `at ${x.at}`]) if (key) this.atPlaces.set(key, [...(this.atPlaces.get(key) || []), id]);
    }
    const of = own ? `at ${point.name}` : point.key;
    if (of === null) return null;
    this.found ??= new Map();
    if (this.found.has(of)) return this.found.get(of);
    const keys = [own && `at ${point.name}`, own ? own.key : point.key].filter(Boolean);
    const all = [...new Set(keys.flatMap((key) => this.atPlaces.get(key) || []))];
    const named = all.filter((id) => !isMark(nodes.get(id).typed || nodes.get(id).label));
    const there = named.length ? named : all;
    // a box in the middle of a larger one is not that one
    const isInner = own?.isDrawn && there.some((id) => nodes.get(id).isDrawn && !nodes.get(id).isBeside);
    this.found.set(of, there.length === 1 && !isInner ? there[0] : null);
    return this.found.get(of);
  }

  /** The nodes that stand exactly on a straight line from one place to the next, where another line has a point too: a branch, and no words above the line. */
  through(a, b, ends) {
    if (!a.place || !b.place || a.place.id !== b.place.id) return [];
    const [dx, dy] = [b.place.x - a.place.x, b.place.y - a.place.y];
    const far = dx * dx + dy * dy;
    this.placed ??= [...this.nodes].filter(([, x]) => x.place && (x.typed || x.label) && !isNumber(x.typed || x.label));
    return this.placed.map(([id, x]) => {
      const [px, py] = [x.place.x - a.place.x, x.place.y - a.place.y];
      return { id, isOn: x.place.id === a.place.id && Math.abs(px * dy - py * dx) < 1e-9 * far && ends.has(x.key), share: (px * dx + py * dy) / far };
    }).filter((x) => x.isOn && x.share > 1e-6 && x.share < 1 - 1e-6 && this.nodeAt({ name: null, key: this.nodes.get(x.id).key }) === x.id).sort((one, other) => one.share - other.share).map((x) => x.id);
  }

  /** The places with words that straight lines of two directions go through: where they cross, and no words above a line. */
  crossings() {
    const ways = new Map();
    const lines = this.strokes.filter((s) => !s.look.isHidden).flatMap((s) => s.kinds.flatMap((kind, i) => (kind === '--' ? [[s.points[i].place, s.points[i + 1].place]] : []))).filter(([a, b]) => a && b && a.id === b.id);
    // words on white lie over both lines
    const places = [...this.nodes.values()].filter((x) => x.place && (x.typed || x.label) && !x.isOnWhite);
    if (lines.length * places.length > MOST_PAIRS) return [];
    for (const { key, place } of places) for (const [a, b] of lines) {
      const [dx, dy, px, py] = [b.x - a.x, b.y - a.y, place.x - a.x, place.y - a.y];
      const far = dx * dx + dy * dy;
      const share = (px * dx + py * dy) / far;
      if (place.id !== a.id || !far || Math.abs(px * dy - py * dx) > 1e-9 * far || share < 1e-6 || share > 1 - 1e-6) continue;
      const way = ((Math.atan2(dy, dx) * 180 / Math.PI + 180.05) % 180).toFixed(0);
      ways.set(key, (ways.get(key) || new Set()).add(way));
    }
    return [...ways].filter(([, all]) => all.size > 1).map(([key]) => key);
  }

  /** What a line goes through on its way from one of its points to another; nothing where that is not all. */
  allBetween(s, from, to, ends) {
    const parts = s.kinds.slice(from, to).map((kind, k) => ({ kind, a: s.points[from + k], b: s.points[from + k + 1] })).filter((x) => x.kind === '--');
    const on = parts.flatMap(({ a, b }) => this.through(a, b, ends));
    const own = [...on, ...s.points.slice(from, to + 1).map((p) => this.nodeAt(p))];
    return on.length && parts.some(({ a, b }) => this.passesOthers(a, b, own)) ? [] : on;
  }

  /** Whether words stand on a straight line from one place to the next that are not among `told`: a list of the others would sound complete. */
  passesOthers(a, b, told, isBox = false) {
    if (!a.place || !b.place || a.place.id !== b.place.id) return true;
    const [dx, dy] = [b.place.x - a.place.x, b.place.y - a.place.y];
    const far = dx * dx + dy * dy;
    return [...this.nodes].some(([id, x]) => {
      if (told.includes(id) || (isBox && !x.isDrawn) || x.isAtLine || !x.place || !(x.typed || x.label) || x.place.id !== a.place.id) return false;
      const [px, py] = [x.place.x - a.place.x, x.place.y - a.place.y];
      const share = (px * dx + py * dy) / far;
      return Math.abs(px * dy - py * dx) < 1e-6 * far && share > -1e-6 && share < 1 + 1e-6;
    });
  }

  /** What is joined to what, once all is read: a line may be typed before the words at its ends. */
  join() {
    const typedOf = (id) => this.nodes.get(id).typed || this.nodes.get(id).label;
    // the number beside the end of a line is one of an axis
    const isScale = (point, id) => id !== null && point.name === null && isNumber(typedOf(id)) && (this.nodes.get(id).isBeside || !this.nodes.get(id).typed);
    const straight = (s) => s.points.length === 2 && s.kinds[0] === '--' && s.end && !s.start && s.points.every((p) => p.name === null) && wayOf(s.points[0].place, s.points[1].place);
    const isAcross = (way) => /right|left/.test(way);
    const ways = this.strokes.map(straight);
    const starts = Map.groupBy(this.strokes.keys().filter((n) => ways[n]).toArray(), (n) => this.strokes[n].points[0].key);
    const ends = new Set(this.strokes.flatMap((s) => s.points.map((p) => keyOf(p.place))));
    for (const key of this.crossings()) ends.add(key);
    /** One that is not told; the same drawn twice, with a halo, is one. */
    const seen = new Set();
    // words on white in the middle of one line are written at it
    for (const x of this.nodes.values()) {
      if (!x.isOnWhite || !x.place || ends.has(x.key)) continue;
      const at = this.strokes.flatMap((s) => s.kinds.map((kind, i) => ({ s, i, kind }))).filter(({ s, i, kind }) => {
        const [a, b] = [s.points[i].place, s.points[i + 1].place];
        if (kind !== '--' || !a || !b || a.id !== x.place.id || b.id !== a.id) return false;
        const [dx, dy, px, py] = [b.x - a.x, b.y - a.y, x.place.x - a.x, x.place.y - a.y];
        const far = dx * dx + dy * dy;
        return far > 0 && Math.abs(px * dy - py * dx) < 1e-6 * far && px * dx + py * dy > 0.02 * far && px * dx + py * dy < 0.98 * far;
      });
      if (at.length !== 1) continue;
      x.isAtLine = true;
      at[0].s.steps[at[0].i].push(x.typed);
    }
    const leaveOut = (s) => {
      const isStraight = s.kinds.every((kind) => kind === '--');
      const key = s.points.every((p) => p.place) ? `${isStraight ? '' : 'bent '}${s.points.map((p) => keyOf(p.place)).join(' ')}` : `${seen.size}`;
      // two bent ones with the same ends may be the same or may not
      if (seen.has(key)) { if (!isStraight) this.isUncounted = true; return; }
      seen.add(key);
      this.others++;
      // a style that is not known, or marks along a line, may have heads too
      if (s.look.isDecorated || !s.look.isKnown) this.isUncounted = true;
      if (s.start || s.end) this.untold++;
    };
    /** Whether a line between two places runs over boxes that would not be told: 12, 7, 3 in a row, joined by one line. */
    const isOverOthers = (s, from, to, told) => to === from + 1 && s.kinds[from] === '--' && s.points[from].name === null && s.points[to].name === null && this.passesOthers(s.points[from], s.points[to], [...told, ...this.allBetween(s, from, to, ends)], true);
    const placeOf = (p) => p.name ?? keyOf(p.place);
    const corners = new Map();
    for (const s of this.strokes) if (!s.look.isHidden) for (const p of new Set([s.points[0], s.points.at(-1)].map(placeOf))) if (p) corners.set(p, (corners.get(p) || new Set()).add(s));
    /** Whether another line begins or ends at the corner of this one, which has no head: lines that meet, and none from one box to the other. */
    const isMerge = (s) => !s.start && !s.end && s.points.slice(1, -1).some((p) => this.nodeAt(p) === null && [...(corners.get(placeOf(p)) || [])].some((o) => o !== s));
    this.strokes.forEach((s, n) => {
      if (s.look.isHidden) return;
      if (s.look.isDecorated || isMerge(s)) { leaveOut(s); return; }
      const ids = s.points.map((p) => this.nodeAt(p));
      const way = ways[n];
      // an axis by hand: from nowhere, from its zero, or two of them from one place
      if (way && ids[1] !== null && !isNumber(typedOf(ids[1])) && (ids[0] === null || isOrigin(typedOf(ids[0])) || starts.get(s.points[0].key).some((k) => isAcross(ways[k]) !== isAcross(way)))) {
        this.arrows.push({ way, typed: typedOf(ids[1]) });
        return;
      }
      const known = ids.map((id, i) => (isScale(s.points[i], id) ? null : id));
      let last = -1;
      let isTold = false;
      let isCut = false;
      known.forEach((id, i) => {
        if (s.points[i].isUnknown) { last = -1; isCut = true; }
        if (id === null) return;
        const on = last < 0 ? [] : s.steps.slice(last, i).flat();
        if (last >= 0 && (id !== known[last] || (i === last + 1 && s.kinds[last] !== '--')) && !isOverOthers(s, last, i, [known[last], id])) { this.links.push({ from: known[last], to: id, through: this.allBetween(s, last, i, ends), labels: on.filter(Boolean), look: s.look.look, wide: s.look.wide, start: s.start && last === 0, end: s.end && i === known.length - 1, isKnown: s.look.isKnown, isStraight: i === last + 1 && s.kinds[last] === '--', at: [s.points[last], s.points[i]] }); isTold = true; }
        last = i;
      });
      // with loose ends it is only told through what it goes
      if (!isTold && s.points.length === 2 && s.kinds[0] === '--') {
        const on = [...known.slice(0, 1), ...this.through(...s.points, ends), known[1]].filter((id) => id !== null);
        if (on.length > 1 && !this.passesOthers(...s.points, on)) { this.links.push({ from: null, to: null, through: on, labels: s.steps[0].filter(Boolean), look: s.look.look, start: false, end: false, isKnown: true }); if (!s.start && !s.end) return; }
      }
      // an end that is loose
      if (!isTold || isCut || known[0] === null || known.at(-1) === null) leaveOut(s);
    });
    // a line drawn once more over itself, in thick or with its head, is one; what begins at a side of a box may lie beside it
    const isWhole = (l) => l.isStraight && l.at.every((p) => p.place) && !l.labels.length;
    const drawn = Map.groupBy(this.links.filter(isWhole), (l) => l.at.map((p) => `${keyOf(p.place)}`).sort().join(' '));
    const again = new Set([...drawn.values()].flatMap((all) => {
      const headed = all.filter((l) => l.start || l.end);
      const wayOf = (l) => `${l.start && l.end ? 'both' : l.end ? keyOf(l.at[1].place) : keyOf(l.at[0].place)}`;
      return headed.length ? [...all.filter((l) => !headed.includes(l)), ...headed.filter((l, i) => headed.findIndex((o) => wayOf(o) === wayOf(l)) < i)] : all.slice(1);
    }));
    // what stays is as wide as the widest of them
    for (const all of drawn.values()) for (const l of all) l.wide = maxOf(all.map((o) => o.wide || 0));
    this.links = this.links.filter((l) => !again.has(l));
    // of lines without a name between the same two the ones with a corner would sound like the straight one once more
    const isBare = (l) => l.isStraight !== undefined && !l.start && !l.end && !l.labels.length && !l.through.length;
    const pairOf = (l) => [l.from, l.to].sort().join(' ');
    const more = this.links.filter((l) => isBare(l) && !l.isStraight && this.links.some((o) => o !== l && isBare(o) && pairOf(o) === pairOf(l)));
    if (more.length) { this.links = this.links.filter((l) => !more.includes(l)); this.others += more.length; }
  }
}

/** What the author typed for all drawings: a style of this name in the options of another drawing says nothing where there is one for all, and `every path` never. */
function stylesForAll(defined) {
  const forAll = withoutDrawings(defined);
  const styles = stylesIn(forAll, stylesIn(defined));
  for (const name of [...styles.keys()]) if (name.startsWith('every ')) styles.delete(name);
  for (const [name, value] of stylesIn(forAll)) if (name.startsWith('every ')) styles.set(name, value);
  return styles;
}

/** Reads the source of a drawing; `defined`: the styles that are typed for all, or the source that has them. */
function readLinks(text, defined) {
  const forAll = typeof defined === 'string' ? stylesForAll(defined) : defined;
  const state = { isWhole: true };
  let body = decided(withNumbers(writeLoopsOut(withNumbers(text.slice(0, LONGEST), true), state)));
  let options = '';
  const open = body.search(/\S/);
  if (body[open] === '[') { const end = endOf(body, open); if (end < 0) return null; options = body.slice(open + 1, end); body = body.slice(end + 1); }
  const styles = stylesIn(`${options}\n${body}`, forAll);
  // those of a scope hold in it alone, see look()
  for (const name of [...styles.keys()]) if (name.startsWith('every ')) { if (forAll.has(name)) styles.set(name, forAll.get(name)); else styles.delete(name); }
  for (const m of body.matchAll(/\\tikzset\s*(?=\{)/g)) for (const [name, value] of stylesIn(body.slice(m.index, endOf(body, m.index + m[0].length) + 1 || undefined))) if (name.startsWith('every ')) styles.set(name, value);
  const reading = new Reading(styles);
  reading.body(body, options);
  reading.isWhole &&= state.isWhole && reading.count < MOST_STATEMENTS;
  if (reading.isVoid) return null;
  reading.join();
  return reading;
}

/** More pairs of a line and a label than these are not looked at. */
const MOST_PAIRS = 20000;

/** More drawings beside or below each other than this are not told apart. */
const MOST_PARTS = 9;
const PLACES = { beside: { 2: ['on the left', 'on the right'], 3: ['on the left', 'in the middle', 'on the right'] }, below: { 2: ['above', 'below'] } };
/** Where the drawing number `n` of `count` stands that are beside or below each other. */
const placeOfPart = (n, way, count) => PLACES[way][count]?.[n] || `${way === 'below' ? 'row' : 'column'} ${n + 1}`;

/** What a node is called: its own words, or those of its label. */
const typedNameOf = (name, nodes) => nodes.get(name).typed || nodes.get(name).label;

/** The author's own commands that draw, or that are a number: those that are defined once and take their arguments as they are. */
function commandsThatDraw(source) {
  const isNumber = (body) => /^\s*[-+]?(?:\d+\.?\d*|\.\d+)\s*$/.test(body);
  const draws = (body) => /\\(?:draw|path|node|coordinate|fill|filldraw|foreach)(?![A-Za-z])/.test(body);
  const isPlain = (body) => !/@|\\begin\s*\{tikzpicture|\\(?:tikz|[gex]?def|let|(?:re)?newcommand|if(?!num|odd)[a-z]*)(?![A-Za-z])/.test(body);
  const hasOwn = (body, count) => [...body.matchAll(/#(#?)(\d)/g)].every((m) => !m[1] && m[2] <= count);
  return new Map([...source.definitions()].filter(([name, { body, count, all }]) => !name.startsWith('begin ') && all.length === 1 && (isNumber(body) || draws(body)) && isPlain(body) && hasOwn(body, count)));
}

/** Commands for the size of letters, which a class may define anew with an @ in them, and those of TeX: they draw nothing. */
const NO_DRAWING = /^(?:tiny|scriptsize|footnotesize|small|normalsize|[lL]arge|LARGE|[hH]uge|def|let|vdots|dots|ldots|cdots)$/;
/** What an arrow is typed with; -| and |- are lines with a corner. */
const HEADS = /->|<-|-\s*\{|\}\s*-|>\s*=|=\s*[|<>]|-\s*[|>]+(?=\s*[,\]])|-\s*(?:Kite|Triangle|To|Implies|Straight Barb|Computer Modern|Classical TikZ|triangle|angle|to|implies)\b|arrow|latex|stealth|\bto\s*path|decorat|\btip/i;

/** The names of all commands of the author that draw, themselves or by another one, or that may, as their inner workings are not known. */
function allThatDraw(source) {
  const uses = new Map([...source.definitions()].filter(([name]) => !name.startsWith('begin ')).map(([name, { all }]) => [name, all.map((x) => x.body).join('\n')]));
  const out = new Set([...uses].filter(([name, body]) => !NO_DRAWING.test(name) && /\\(?:draw|path|filldraw)(?![A-Za-z])|\\[A-Za-z]*@/.test(body)).map(([name]) => name));
  for (let n = 0, size = -1; n < 5 && size < out.size; n++) {
    size = out.size;
    for (const [name, body] of uses) if (!out.has(name) && !NO_DRAWING.test(name) && [...body.matchAll(/\\([A-Za-z@]+)/g)].some((m) => out.has(m[1]))) out.add(name);
  }
  return out;
}

/** A head drawn as a path of its own, as Mathcha writes it: \draw [shift={(256,79)}, rotate = 180] … (10.93,-3.29) .. controls (6.95,-1.4) … */
const OWN_HEAD = /\[\s*shift\s*=\s*\{\([^()]*\)\}\s*,?\s*rotate[\s\S]{0,300}?\.\.\s*controls/;

/** Whether a small area has a notch, as the head of an arrow does and no other mark: it says so whatever is typed. */
function isNotched({ points = [] }) {
  if (points.length !== 4) return false;
  const turns = points.map((a, i) => { const [b, c] = [points[(i + 1) % 4], points[(i + 2) % 4]]; return Math.sign((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])); });
  return turns.filter((t) => t > 0).length === 1 || turns.filter((t) => t < 0).length === 1;
}

/** Whether neither a drawing nor a style that it names has an arrow. */
function typesNoHead(text, source) {
  const used = [...source.stylesForAll].filter(([name]) => name.startsWith('every ') || text.includes(name)).map(([, value]) => String(value));
  return ![text, ...used].some((t) => HEADS.test(t)) && !OWN_HEAD.test(text) && ![...headedStyles(source)].some((name) => text.includes(name));
}
/** The styles that have a head where they are made anywhere: another drawing may make one of the same name without. */
function headedStyles(source) {
  if (source.headedStyles) return source.headedStyles;
  source.headedStyles = new Set();
  for (const file of source.own()) {
    const text = source.bare(file);
    for (const m of text.matchAll(/([A-Za-z][\w -]{0,40})\/\.(?:append )?style(?: \w+ args)?\s*=\s*(?=\{)/g)) {
      const end = endOf(text, m.index + m[0].length);
      if (end > 0 && end - m.index < 2000 && HEADS.test(text.slice(m.index + m[0].length, end))) source.headedStyles.add(m[1].trim());
    }
  }
  return source.headedStyles;
}

/** The text of a drawing with such commands written out, but for those that it defines or counts itself. */
function withDrawn(text, source) {
  // \edge {a, b} {c} of tikz-bayesnet
  if (!source.definitions().has('edge')) text = text.replace(/\\edge\s*(?:(?:\[([^\][]*)\])\s*)?\{([^{}]{1,300})\}\s*\{([^{}]{1,300})\}\s*;?/g, (_, options = '', from, to) => from.split(',').slice(0, 30).flatMap((a) => to.split(',').slice(0, 30).map((b) => `\\draw[->,${options}] (${a.trim()}) -- (${b.trim()});`)).join(' '));
  source.drawnBy ??= commandsThatDraw(source);
  source.drawing ??= allThatDraw(source);
  if (!source.drawnBy.size || text.length > LONGEST) return text;
  const own = new Set([...text.matchAll(/\\(?:def|let|(?:re)?newcommand\*?|pgfmath[a-z]+macro)\s*(?:\{\s*)?\\([A-Za-z]+)/g)].map((m) => m[1]));
  for (const m of text.matchAll(/\\foreach([^{]{1,300})/g)) for (const [, name] of m[1].matchAll(/\\([A-Za-z]+)/g)) own.add(name);
  return source.writeOut(text, new Map([...source.drawnBy].filter(([name]) => !own.has(name))));
}

/**
 * What leads to what in a drawing, in words, a line for each kind; takes the
 * labels of the links out of `labels` (sets `role`).
 */
function linksIn(labels, builder, tips = []) {
  const drawings = new Map();
  for (const x of labels) {
    let own = null;
    for (const n of nodesAbove(x.last, builder)) if (n.kind === 'V' && /^(tikzpicture|circuitikz)$/.test(n.text)) own = n;
    if (own) drawings.set(own, [...(drawings.get(own) || []), x]);
  }
  const { source } = builder;
  const out = [];
  for (const [drawing, own] of drawings) {
    const text = typedIn(drawing, own, builder);
    if (!text || /\\begin\s*\{(?:semilog|loglog|polar|ternary|smith)?[xy]?axis|\{groupplot\}/.test(text)) continue;
    source.stylesForAll ??= stylesForAll(source.own().map((file) => source.bare(file)).join('\n'));
    const written = withDrawn(text, source);
    if (drawings.size === 1) labels.isWithoutHeads = typesNoHead(written, source) && !tips.some(isNotched);
    const reading = readLinks(written, source.stylesForAll);
    if (!reading) continue;
    // what a command draws that could not be written out is missing
    const isOwn = (name) => source.definitions().has(name);
    if ([...written.matchAll(/\\([A-Za-z]+)(?=\s*[[{\\;]|\s*$)/gm)].some((m) => !/^(?:begin|end)$/.test(m[1]) && source.drawing.has(m[1])) || [...reading.unknown].some((name) => !isOwn(name))) reading.isWhole = false;
    const free = Map.groupBy(own.filter((x) => (!x.role || x.role === 'tree') && x.kind).sort((a, b) => a.last.moment - b.last.moment), lettersOnPage);
    const find = (typed) => {
      const { want } = lettersTyped(typed, source);
      if (want) return free.get(want);
      // a sign by itself
      const sign = typed.replace(/[\s${}]/g, '').replace(/^\\([A-Za-z]+)$/, (_, name) => SIGNS[name] || MARKS[name] || '');
      return sign ? (free.get('') || []).filter((x) => x.text === sign) : null;
    };
    const isOne = (list) => new Set(list.map((x) => x.words())).size < 2;
    const names = new Map();
    /** The label of each node, where it is certain which one it is. */
    const labelOf = new Map();
    const nameOf = (name) => {
      if (!names.has(name)) {
        const typed = typedNameOf(name, reading.nodes);
        const there = (typed && find(typed)) || [];
        // c and \tilde c have the same letters: they are set in the order they are typed
        const alike = isOne(there) ? [name] : [...reading.nodes.keys()].filter((n) => { const t = typedNameOf(n, reading.nodes); return t && find(t) === there; });
        const all = isOne(there) ? [...reading.nodes.keys()].filter((n) => { const t = typedNameOf(n, reading.nodes); return t && find(t) === there; }) : alike;
        if (all.length === there.length) labelOf.set(name, there[all.indexOf(name)]);
        // what a command draws again and again is typed once: of which of them a line is, nobody knows
        const isDrawnAgain = all.length > 0 && there.length > 2 && there.length > all.length;
        names.set(name, !isDrawnAgain && (isOne(there) || alike.length === there.length) ? there[alike.indexOf(name)]?.name() || '' : '');
      }
      return names.get(name);
    };
    // two nodes of the same words are told apart
    const isAutomaton = () => (source.speaksOfAccepting ??= source.own().some((file) => source.lines(file).some((line) => /\b(?:accepting|final)\s+states?\b/i.test(withoutComment(line)))));
    const accepting = [...reading.nodes].filter(([, x]) => x.isAccepting || (x.isDouble && isAutomaton())).map(([id]) => id);
    const used = [...new Set([...reading.links.flatMap((l) => [l.from, l.to, ...l.through].filter((id) => id !== null)), ...accepting])];
    const same = Map.groupBy(used.filter(nameOf), nameOf);
    const partOf = (l) => { const parts = new Set([l.from, l.to, ...l.through].filter((id) => id !== null).map((id) => labelOf.get(id)?.part)); return parts.size === 1 ? [...parts][0] : undefined; };
    let inPart = null;
    /** A long label is told once in full; at its lines only so much of it as no other label begins with. */
    const startOf = (full) => {
      const all = full.split(' ');
      if (all.length <= LONGEST_NAME) return full;
      const heard = new Set(own.filter((x) => x.kind).map((x) => x.words()));
      // one that is called otherwise than it is read, or has parts of its own, is no help to find
      if (!heard.has(full) || full.includes(';')) return full;
      const others = [...new Set([...heard, ...own.filter((x) => x.kind).map((x) => x.name())])].filter((w) => w && w !== full);
      for (let n = LEAST_OF_NAME; n <= LONGEST_NAME - 3; n++) {
        const start = all.slice(0, n).join(' ').replace(/[,;:.]$/, '');
        if (!UNFINISHED.test(start) && !others.some((w) => w.startsWith(start))) return `the label beginning ${start}`;
      }
      return full;
    };
    const called = (name) => { const all = same.get(nameOf(name)).filter((n) => inPart === null || labelOf.get(n)?.part === inPart); return all.length > 1 ? `the ${ordinal(all.indexOf(name))} ${nameOf(name)}` : startOf(nameOf(name)); };
    // of 12, 7, 3, or of two a's, that stand there more often than lines are told from them nobody knows which are joined
    const isDoubtful = (id) => { const x = labelOf.get(id); return !!x && own.filter((y) => y.kind === x.kind && !y.role && y.text === x.text && y.words() === x.words()).length > used.filter((o) => nameOf(o) === nameOf(id)).length; };
    const told = reading.links.filter((l) => ![l.from, l.to].some((id) => id !== null && nameOf(id) && isDoubtful(id))).filter((l) => (l.from === null ? reading.isWhole && l.through.every(nameOf) : nameOf(l.from) && nameOf(l.to)));
    let others = reading.others + reading.links.length - told.length;
    const isPart = (n) => n >= 0 && n < labels.count;
    const hasTwins = (all) => all.length > 1 && new Set(all).size > 1;
    // two drawings beside each other with the same labels: what is said of each stands together
    const ends = reading.arrows.map(({ typed }) => find(typed) || []);
    const isByPart = labels.count > 1 && labels.count <= MOST_PARTS && told.every((l) => isPart(partOf(l))) && ends.every((list) => list.every((x) => isPart(x.part)))
      && [...[...same.values()].map((all) => all.map((n) => labelOf.get(n)?.part)), ...ends.map((list) => (isOne(list) ? list.map((x) => x.part) : []))].some(hasTwins);
    const said = [];
    const kindOf = (l) => (l.start && l.end ? 'two-way arrow' : l.start || l.end ? 'arrow' : l.isKnown ? 'line' : '');
    if (told.length > MOST_LINKS) {
      const loops = told.filter((l) => l.from === l.to).length;
      const counts = Map.groupBy(told.filter((l) => l.from !== l.to), (l) => (kindOf(l) || 'line').replace('two-way ', ''));
      if (counts.size) out.push(`${labels.count > 1 ? 'in all ' : ''}${[...counts].map(([kind, list]) => `${list.length} ${kind}${list.length > 1 ? 's' : ''}`).join(' and ')} between the labels, not told one by one`);
      if (loops) out.push(`${loops} ${loops > 1 ? 'loops' : 'loop'} from a label to itself`);
    } else {
      /** Of labels with the same words the one in the middle between both ends. */
      const nearest = (l, list) => {
        const ends = [l.from, l.to].map((id) => labelOf.get(id)?.box);
        if (list.length < 2 || !ends[0] || !ends[1]) return list[0];
        const middle = (box, i) => (box[i] + box[i + 2]) / 2;
        const far = (x) => Math.hypot(...[0, 1].map((i) => middle(x.box, i) - (middle(ends[0], i) + middle(ends[1], i)) / 2));
        return list.reduce((a, b) => (far(b) < far(a) ? b : a));
      };
      // a way that is drawn twice as wide as the others is meant to be seen
      const widths = told.filter((l) => l.from !== null).map((l) => l.wide);
      const isThick = (l) => l.from !== null && widths.every((w) => w > 0) && told.every((o) => o.isKnown) && l.wide >= 0.8 && l.wide > 1.9 * minOf(widths);
      const lines = told.map((l) => {
        inPart = isByPart ? partOf(l) : null;
        const on = l.labels.map((typed) => { const list = find(typed) || []; if (!isOne(list)) return ''; const label = nearest(l, list.filter((x) => !x.role)) || list[0]; if (label) label.role = 'link'; return label?.words() || ''; }).filter(Boolean);
        const [from, to] = l.start && !l.end ? [l.to, l.from] : [l.from, l.to];
        const kind = kindOf(l);
        const between = l.through.every(nameOf) ? l.through.map(called) : [];
        if (from !== l.from) between.reverse();
        const words = l.from === null ? `${l.look}line through ${between.join(', ')}` : !kind ? `${called(from)} joined to ${called(to)}` : `${isThick(l) ? 'thick ' : ''}${l.look}${kind} from ${called(from)} to ${from === to ? 'itself' : called(to)}${between.length ? ` through ${between.join(', ')}` : ''}`;
        return `${words}${on.length ? `, labelled ${on.join(' and labelled ')}` : ''}`;
      });
      for (const id of new Set(told.flatMap((l) => [l.from, l.to, ...l.through]))) { const all = (id !== null && find(typedNameOf(id, reading.nodes) || '')) || []; const one = labelOf.get(id); for (const x of all) if (!one || x.words() === one.words()) x.isNamed = true; }
      // two lines or more from one part to another: these are one drawing; of names that stand there twice nobody knows which is meant
      const isOnlyOne = (x) => !labels.some((y) => y !== x && y.text === x.text);
      const ends = told.filter((l) => l.from !== null).map((l) => [l.from, l.to].map((id) => labelOf.get(id)));
      labels.isJoined = ends.filter(([a, b]) => a && b && a.part !== b.part && isOnlyOne(a) && isOnlyOne(b)).length > 1;
      lines.forEach((words, i) => said.push({ words, part: partOf(told[i]) }));
    }
    for (const x of reading.nodes.values()) {
      const [label, node] = x.on && reading.nodes.has(x.on) ? [find(x.typed), find(typedNameOf(x.on, reading.nodes))].map((list) => (list?.length === 1 && !list[0].role ? list[0] : null)) : [];
      if (!label || !node || label === node) continue;
      label.role = 'link';
      const [mark, words] = [label.words, node.words];
      node.words = () => `${mark()}: ${words()}`;
    }
    if (reading.arrows.length > MOST_ARROWS) others += reading.arrows.length;
    else for (const { way, typed } of reading.arrows) {
      const list = find(typed) || [];
      const label = isOne(list) && list.find((x) => !x.role);
      if (label) { label.role = 'link'; label.isAtEnd = true; said.push({ words: `arrow ${way}, with ${label.words()} at its end`, part: label.part }); } else others++;
    }
    // some of them alone would sound like all
    if (accepting.length && accepting.every(nameOf)) {
      const parts = isByPart ? Map.groupBy(accepting, (id) => labelOf.get(id)?.part) : new Map([[undefined, accepting]]);
      for (const [part, list] of parts) { inPart = isByPart ? part : null; said.push({ words: `accepting: ${list.map(called).join(', ')}`, part }); }
    }
    if (isByPart) for (const [n, list] of [...Map.groupBy(said, (x) => x.part)].sort(([a], [b]) => a - b)) out.push(`${placeOfPart(n, labels.way, labels.count)}: ${list.map((x) => x.words).join('; ')}`);
    else out.push(...said.map((x) => x.words));
    // what is missing is said, the arrows with their number where that is certain
    const hasHeads = !labels.isWithoutHeads;
    const lost = others + (reading.isWhole ? 0 : 1);
    const { untold } = reading;
    if (!lost) continue;
    const other = told.length || reading.arrows.length ? 'other ' : '';
    const word = `${told.some((l) => l.start || l.end) || reading.arrows.length ? 'other ' : ''}arrow`;
    // as many heads are drawn as are typed, and all that is missing is a path without its ends
    const heads = reading.strokes.filter((s) => !s.look.isHidden).reduce((n, s) => n + !!s.start + !!s.end, 0);
    const isLeft = reading.links.some((l) => (l.start || l.end || !l.isKnown) && !told.includes(l)) || others > reading.others + reading.links.length - told.length;
    const isCounted = reading.isWhole && !reading.isUncounted && !isLeft && (tips.length === heads || drawings.size > 1);
    if (!untold && hasHeads && (isLeft || (tips.length && !told.some((l) => l.start || l.end) && !reading.arrows.length))) out.push(`${other ? 'other' : 'the'} lines and arrows are not told`);
    else if (untold) out.push(`${isCounted ? `${untold} ` : ''}${word}${isCounted && untold === 1 ? '' : 's'}${others > untold ? ' and other lines' : ''} ${isCounted && untold === 1 && others === untold ? 'is' : 'are'} not told`);
    else if (reading.strokes.length || other) out.push(`${other ? 'other' : 'the'} lines are not told`);
  }
  return out;
}

module.exports = { linksIn, MOST_PARTS, placeOfPart, PLACES, readLinks };
