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
const { expanded, frameOf, placeOf, keyOf } = require('./places.js');
const { PLAIN, COLOUR, endOf, optionsIn, stylesIn, withoutDrawings, tipsIn } = require('./options.js');

/** More links than this are only counted. */
const MOST_LINKS = 16;
const MOST_ARROWS = 4;
/** What is read of one drawing at most. */
const MOST_STATEMENTS = 3000;
const LONGEST = 200000;
const MOST_FRAMES = 400;

const unbraced = (s) => s.trim().replace(/^\{([\s\S]*)\}$/, '$1').trim();

/** Writes the loops over typed lists out; `isWhole` is false where one counts or computes. */
function writeLoopsOut(text, state, depth = 0) {
  let out = '';
  let at = 0;
  for (;;) {
    const m = /\\foreach\s*((?:\\[A-Za-z]+\s*\/?\s*)+)(\[[^\]]*\])?\s*in\s*(?=[{\\])/g;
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
    const items = optionsIn(list);
    if (!isTyped || hit[2] || depth > 3 || !items.length || items.length > 60 || items.some((x) => /^\.\.\.$/.test(x)) || out.length > LONGEST) { state.isWhole = false; continue; }
    for (const item of items) {
      const values = item.split('/').map(unbraced);
      out += writeLoopsOut(names.reduce((t, name, n) => t.replace(new RegExp(`\\\\${name}(?![A-Za-z])`, 'g'), () => values[n] ?? values.at(-1)), body), state, depth + 1);
    }
  }
}

/** Reads options: { start, end } of a path, whether it has a head there, null where that is not known; its look; whether it is drawn at all. */
function readOptions(text, styles, into, depth = 0) {
  for (const option of optionsIn(text)) {
    // styles that call each other
    if ((into.count = (into.count || 0) + 1) > 200) { into.isKnown = false; return into; }
    if (/^"/.test(option)) { into.quoted?.push(option); continue; }
    if (/\/\.(?!try)[a-z ]+(?:=|$)/.test(option)) continue;
    const tips = tipsIn(option);
    if (tips) { Object.assign(into, tips); continue; }
    if (/^(?:draw\s*=\s*none|opacity\s*=\s*0|draw opacity\s*=\s*0|transparent|white|draw\s*=\s*white|color\s*=\s*white)$/.test(option)) { into.isHidden = true; continue; }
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
/** Its place is not that where it is typed. */
const MOVED = /^(?:[xy]?shift|at)\s*=|\bof\b|^(?:above|below|left|right)[a-z ]*=\s*\{?(?:\d*[1-9]\d*(?:\.\d+)?|0?\.(?:[6-9]\d*|5\d*[1-9]\d*))\s*(?:cm)?\s*\}?$/;
const isMark = (typed) => /^\$?\s*(?:\\(?:bullet|circ|cdot|ast|star|times|textbullet)|[•·*])\s*\$?$/.test(typed);
const isNumber = (typed) => /^\$?\s*[-−]?[\d.,]+\s*\$?$/.test(typed);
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

/** The drawing as typed: { nodes: name -> { typed, label, at, key, isBeside }, links, arrows, isWhole }. */
class Reading {
  constructor(styles) { Object.assign(this, { styles, nodes: new Map(), strokes: [], links: [], arrows: [], others: 0, isWhole: true, count: 0, frames: new Map() }); }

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
      if (/^(?:def|let|newcommand|pgf|graph|pic)/.test(hit[1])) { if (!/^pgf(?:math|deco|key)/.test(hit[1])) this.isWhole = false; if (/^pgf(?:transform|low|set[xyz]vec)/.test(hit[1])) options += `,cm=${at}`; continue; }
      let end = at;
      for (let open = 0; end < text.length && !(text[end] === ';' && !open); end++) { if (text[end] === '\\') end++; else if (text[end] === '{') open++; else if (text[end] === '}') open--; }
      this.path(hit[1], text.slice(at, end), options);
      at = end + 1;
    }
  }

  endOfScope(text, at) {
    const marks = /\\(begin|end)\s*\{scope\}/g;
    marks.lastIndex = at;
    let depth = 1;
    for (let m = marks.exec(text); m; m = marks.exec(text)) { depth += m[1] === 'begin' ? 1 : -1; if (!depth) return m.index; }
    return text.length;
  }

  /** What holds for a path or an edge with its own options. */
  look(options, own, isEdge = false) {
    const name = isEdge ? 'every edge' : 'every path';
    let every = this.styles.get(name) || '';
    for (const option of optionsIn(options)) {
      const [, key, append, value] = /^(every \w+)\s*\/\.(append )?style\s*=\s*([\s\S]*)$/.exec(option) || [];
      if (key === name) every = append ? `${every},${unbraced(value)}` : unbraced(value);
    }
    return readOptions([options, every, own].filter(Boolean).join(','), this.styles, { start: false, end: false, look: '', isKnown: true, isDrawn: isEdge, isHidden: false, isDecorated: false, quoted: isEdge ? [] : null });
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
    let isLastDrawn = false;
    let sign = '';
    const nowhere = { name: null, place: null, key: null };
    const frame = () => this.frame(`${options},${own}`);
    const skip = () => { while (/\s/.test(text[at] || '')) at++; };
    const group = (open) => { skip(); if (text[at] !== open) return null; const end = endOf(text, at); if (end < 0) { at = text.length; return null; } const inner = text.slice(at + 1, end); at = end + 1; return inner; };
    const word = (re) => { skip(); re.lastIndex = at; const m = re.exec(text); if (m) at = re.lastIndex; return m; };
    /** The point typed in brackets, behind `sign`, + or ++. */
    const pointOf = (inner, sign = '') => {
      const typed = inner.trim();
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
      const told = { typed, label: label ? unbraced(optionsIn(label)[0].replace(/\}+$/, (b) => ((label.match(/\{/g) || []).length < (label.match(/\}/g) || []).length ? b.slice(1) : b))) : '', at: set?.name ?? null, place, key: keyOf(place), isBeside: all.some((o) => BESIDE.test(o)) };
      if (name === null && typed) told.on = hungOn(opts);
      if (name && this.nodes.has(name)) Object.assign(this.nodes.get(name), { typed: '', label: '', place: null, key: null, isTwice: true }); else if (name && !/[\\#]/.test(name)) this.nodes.set(name, told); else this.nodes.set(`\u0000${this.nodes.size}`, told);
      return { opts, typed };
    };
    // a node that is typed without a place stands at the origin
    if (command === 'node' || command === 'coordinate') node(command === 'coordinate', { name: null, place: placeOf('0,0', frame()), key: null });
    if (command === 'matrix') { this.isWhole = false; return; }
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
      if (word(/to(?![A-Za-z])/y)) { step = 'bent'; const o = group('['); if (o !== null) own += `,${o}`; continue; }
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
        if (step && line) { line.points.push(line.points[0]); line.steps.push(labels); line.kinds.push(step); line.isClosed = true; here = line.points[0]; } else this.others++;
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
        this.others++;
        if (/^(?:let|pic|foreach|svg)$/.test(shape)) { this.isWhole = false; break; }
        step = null; line = null; labels = []; isLastDrawn = false; here = nowhere;
        group('['); while (word(/\+/y)); group('(');
        continue;
      }
      if (c === '{') { group('{'); continue; }
      at++;
    }
    if (!lines.length) return;
    const look = this.look(options, own);
    if (!(/^(?:draw|filldraw|shadedraw)$/.test(command) || look.isDrawn)) return;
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
    this.found.set(of, there.length === 1 ? there[0] : null);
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

  /** What a line goes through on its way from one of its points to another; nothing where that is not all. */
  allBetween(s, from, to, ends) {
    const parts = s.kinds.slice(from, to).map((kind, k) => ({ kind, a: s.points[from + k], b: s.points[from + k + 1] })).filter((x) => x.kind === '--');
    const on = parts.flatMap(({ a, b }) => this.through(a, b, ends));
    const own = [...on, ...s.points.slice(from, to + 1).map((p) => this.nodeAt(p))];
    return on.length && parts.some(({ a, b }) => this.passesOthers(a, b, own)) ? [] : on;
  }

  /** Whether words stand on a straight line from one place to the next that are not among `told`: a list of the others would sound complete. */
  passesOthers(a, b, told) {
    if (!a.place || !b.place || a.place.id !== b.place.id) return true;
    const [dx, dy] = [b.place.x - a.place.x, b.place.y - a.place.y];
    const far = dx * dx + dy * dy;
    return [...this.nodes].some(([id, x]) => {
      if (told.includes(id) || !x.place || !(x.typed || x.label) || x.place.id !== a.place.id) return false;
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
    this.strokes.forEach((s, n) => {
      if (s.look.isHidden) return;
      if (s.look.isDecorated) { this.others++; return; }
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
        if (last >= 0 && (id !== known[last] || (i === last + 1 && s.kinds[last] !== '--'))) { this.links.push({ from: known[last], to: id, through: this.allBetween(s, last, i, ends), labels: on.filter(Boolean), look: s.look.look, start: s.start && last === 0, end: s.end && i === known.length - 1, isKnown: s.look.isKnown }); isTold = true; }
        last = i;
      });
      // with loose ends it is only told through what it goes
      if (!isTold && s.points.length === 2 && s.kinds[0] === '--') {
        const on = [...known.slice(0, 1), ...this.through(...s.points, ends), known[1]].filter((id) => id !== null);
        if (on.length > 1 && !this.passesOthers(...s.points, on)) { this.links.push({ from: null, to: null, through: on, labels: s.steps[0].filter(Boolean), look: s.look.look, start: false, end: false, isKnown: true }); if (!s.start && !s.end) return; }
      }
      // an end that is loose
      if (!isTold || isCut || known[0] === null || known.at(-1) === null) this.others++;
    });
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
  let body = writeLoopsOut(text.slice(0, LONGEST), state);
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

/** What a node is called: its own words, or those of its label. */
const typedNameOf = (name, nodes) => nodes.get(name).typed || nodes.get(name).label;

/**
 * What leads to what in a drawing, in words, a line for each kind; takes the
 * labels of the links out of `labels` (sets `role`).
 */
function linksIn(labels, builder) {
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
    source.stylesForAll ??= stylesForAll(source.own().map((file) => source.lines(file).map(withoutComment).join('\n')).join('\n'));
    const reading = readLinks(text, source.stylesForAll);
    if (!reading || !(reading.links.length + reading.arrows.length)) continue;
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
    const nameOf = (name) => {
      if (!names.has(name)) {
        const typed = typedNameOf(name, reading.nodes);
        const there = (typed && find(typed)) || [];
        // c and \tilde c have the same letters: they are set in the order they are typed
        const alike = isOne(there) ? [name] : [...reading.nodes.keys()].filter((n) => { const t = typedNameOf(n, reading.nodes); return t && find(t) === there; });
        names.set(name, isOne(there) || alike.length === there.length ? there[alike.indexOf(name)]?.name() || '' : '');
      }
      return names.get(name);
    };
    // two nodes of the same words are told apart
    const used = [...new Set(reading.links.flatMap((l) => [l.from, l.to, ...l.through].filter((id) => id !== null)))];
    const same = Map.groupBy(used.filter(nameOf), nameOf);
    const called = (name) => { const all = same.get(nameOf(name)); return all.length > 1 ? `the ${ordinal(all.indexOf(name))} ${nameOf(name)}` : nameOf(name); };
    const told = reading.links.filter((l) => (l.from === null ? reading.isWhole && l.through.every(nameOf) : nameOf(l.from) && nameOf(l.to)));
    let others = reading.others + reading.links.length - told.length;
    const kindOf = (l) => (l.start && l.end ? 'two-way arrow' : l.start || l.end ? 'arrow' : l.isKnown ? 'line' : '');
    if (told.length > MOST_LINKS) {
      const counts = Map.groupBy(told, (l) => (kindOf(l) || 'line').replace('two-way ', ''));
      out.push(`${[...counts].map(([kind, list]) => `${list.length} ${kind}${list.length > 1 ? 's' : ''}`).join(' and ')} between the labels`);
    } else {
      const lines = told.map((l) => {
        const on = l.labels.map((typed) => { const list = find(typed) || []; if (!isOne(list)) return ''; const label = list.find((x) => !x.role) || list[0]; if (label) label.role = 'link'; return label?.words() || ''; }).filter(Boolean);
        const [from, to] = l.start && !l.end ? [l.to, l.from] : [l.from, l.to];
        const kind = kindOf(l);
        const between = l.through.every(nameOf) ? l.through.map(called) : [];
        if (from !== l.from) between.reverse();
        const words = l.from === null ? `${l.look}line through ${between.join(', ')}` : !kind ? `${called(from)} joined to ${called(to)}` : `${l.look}${kind} from ${called(from)} to ${from === to ? 'itself' : called(to)}${between.length ? ` through ${between.join(', ')}` : ''}`;
        return `${words}${on.length ? `, labelled ${on.join(' and labelled ')}` : ''}`;
      });
      out.push(...lines);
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
      if (label) { label.role = 'link'; out.push(`arrow ${way}, with ${label.words()} at its end`); } else others++;
    }
    if ((told.length || out.length) && (others || !reading.isWhole)) out.push('other lines are not told');
  }
  return out;
}

module.exports = { linksIn, readLinks };
