/**
 * Trees typed as such, with forest, the \child of TikZ or the \Tree of
 * tikz-qtree: what hangs under what, as the author typed it. A tree of single
 * nodes and lines stays a drawing with labels.
 */
const { lettersTyped, lettersOnPage, nodesAbove, typedIn } = require('./plots.js');

/** Trees with more nodes are only counted. */
const MOST_NODES = 20;

/** Deeper ones are no tree of an author's. */
const DEEPEST = 200;

/** Reads a source from left to right; `depth`: how many nodes are open. */
class Reader {
  constructor(text, at = 0, depth = 0) { Object.assign(this, { text, at, depth }); }

  blanks() { while (/\s/.test(this.text[this.at] || '')) this.at++; return this.text[this.at] || ''; }

  /** What `sticky` finds here, behind blanks, or null. */
  take(sticky) {
    this.blanks();
    sticky.lastIndex = this.at;
    const m = sticky.exec(this.text);
    if (m) this.at = sticky.lastIndex;
    return m;
  }

  /** All up to one of the signs `ends` that stands in no braces. */
  until(ends) {
    const from = this.at;
    let depth = 0;
    for (; this.at < this.text.length; this.at++) {
      const c = this.text[this.at];
      if (c === '\\') { this.at++; continue; }
      if (!depth && ends.includes(c)) break;
      if (c === '{') depth++; else if (c === '}') depth--;
    }
    return this.text.slice(from, this.at);
  }

  /** What stands between the bracket that is next and its partner `shut`; null when another sign is next. */
  group(open, shut) {
    if (this.blanks() !== open) return null;
    this.at++;
    const inner = this.until(shut);
    this.at++;
    return inner;
  }
}

const unbraced = (s) => s.trim().replace(/^\{([\s\S]*)\}$/, '$1').trim();

/** What a node on an edge is typed with: `node[left]{yes}` in a piece of source; '' for none. */
function edgeIn(text) {
  const at = text.search(/(?<![A-Za-z\\])node(?![A-Za-z])/);
  if (at < 0) return '';
  const reader = new Reader(text.slice(at + 4));
  while (reader.group('[', ']') !== null || reader.group('(', ')') !== null);
  return reader.group('{', '}') || '';
}

/** [content, options [child] [child]], as forest has it; null when it is not whole. */
function forestNode(reader, isTop = false) {
  if (!reader.take(/\[/y) || ++reader.depth > DEEPEST) return null;
  const node = { typed: unbraced(reader.until(',[]')), kids: [], edge: '' };
  if (reader.text[reader.at] === ',') {
    reader.at++;
    const options = reader.until('[]');
    // an option with brackets of its own, as node[left], stands in braces
    node.isHidden = /(?:^|,)\s*phantom\s*(?:,|$)/.test(options);
    node.edge = edgeIn(/edge label\s*=\s*\{([\s\S]*)$/.exec(options)?.[1] || '');
  }
  while (reader.blanks() === '[') { const kid = forestNode(reader); if (!kid) return null; node.kids.push(...(kid.isHidden ? kid.kids : [kid])); }
  if (!reader.take(/\]/y)) return null;
  reader.depth--;
  return isTop && node.isHidden ? node.kids : isTop ? [node] : node;
}

function treesOfForest(text) {
  // the brace of \begin{forest} may be the first sign of it
  const reader = new Reader(text.replace(/^\s*\}/, ''));
  // what holds for all nodes stands before the first
  reader.until('[');
  return forestNode(reader, true);
}

/** `child {node {A} child {…} edge from parent node {x}}`, any number of them; null when they are made by a loop. */
function childrenOf(reader) {
  const kids = [];
  while (reader.take(/child(?![A-Za-z])/y)) {
    if (reader.take(/foreach(?![A-Za-z])/y)) return null;
    reader.group('[', ']');
    const body = reader.group('{', '}');
    if (body === null) continue;
    const kid = nodeOfTikz(new Reader(body, 0, reader.depth + 1));
    if (!kid) return null;
    kids.push(kid);
  }
  return kids;
}

/** A node with its children. `isBehind`: the word `node` has been read. */
function nodeOfTikz(reader, isBehind = false) {
  if (reader.depth > DEEPEST) return null;
  const node = { typed: '', kids: [], edge: '' };
  if (isBehind || reader.take(/node(?![A-Za-z])/y)) {
    while (reader.group('[', ']') !== null || reader.group('(', ')') !== null || (reader.take(/at(?![A-Za-z])/y) && reader.group('(', ')') !== null));
    node.typed = unbraced(reader.group('{', '}') || '');
  } else reader.take(/coordinate(?![A-Za-z])\s*(?:\[[^\]]*\]|\([^)]*\)|\s)*/y);
  const kids = childrenOf(reader);
  if (!kids) return null;
  node.kids = kids;
  if (reader.take(/edge\s+from\s+parent/y)) node.edge = edgeIn(reader.text.slice(reader.at));
  return node;
}

function treesOfTikz(text) {
  const out = [];
  for (const m of text.matchAll(/\\(?:node|(?:path|draw)\s*(?:(?:\[[^\]]*\])\s*)?(?:\([^)]*\))?\s*node)(?![A-Za-z])/g)) {
    const node = nodeOfTikz(new Reader(text, m.index + m[0].length), true);
    if (!node) return null;
    if (node.kids.length) out.push(node);
  }
  return out;
}

/** [.S [.NP Ann ] {two words} ], as tikz-qtree has it. */
function qtreeNode(reader) {
  if (!reader.take(/\[\s*\./y) || ++reader.depth > DEEPEST) return null;
  const word = () => (reader.blanks() === '{' ? reader.group('{', '}') : reader.take(/[^\s[\]{}]+(?:\{[^{}]*\})*[^\s[\]{}]*/y)?.[0]);
  const node = { typed: unbraced(word() || ''), kids: [], edge: '' };
  for (let c = reader.blanks(); c !== ']'; c = reader.blanks()) {
    if (!c) return null;
    if (c === '[') { const kid = qtreeNode(reader); if (!kid) return null; node.kids.push(kid); continue; }
    if (reader.take(/\\edge(?![A-Za-z])/y)) { reader.until(';'); reader.at++; continue; }
    const leaf = word();
    if (!leaf || /^\\node/.test(leaf)) return null;
    node.kids.push({ typed: unbraced(leaf), kids: [], edge: '' });
  }
  reader.at++;
  reader.depth--;
  return node;
}

function treesOfQtree(text) {
  const all = [...text.matchAll(/\\Tree(?![A-Za-z])/g)].map((m) => qtreeNode(new Reader(text, m.index + m[0].length)));
  return all.every(Boolean) ? all : null;
}

/** A node and all below it. */
const nodesOf = (node) => [node, ...node.kids.flatMap(nodesOf)];
const depthOf = (node) => 1 + Math.max(0, ...node.kids.map(depthOf));
const ordinal = (i) => ORDINALS[i] || `${i + 1}th`;
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

/** A tree in words: what is under each node that has others. */
function wordsOfTree(tree) {
  const nodes = nodesOf(tree);
  if (nodes.length > MOST_NODES) return `a tree of ${nodes.length} nodes in ${depthOf(tree)} levels; the labels are not told`;
  const same = Map.groupBy(nodes, (x) => x.words);
  const called = (x) => { const all = same.get(x.words); return all.length > 1 ? `the ${ordinal(all.indexOf(x))} ${x.words}` : x.words; };
  // "Flour, fine" is one
  const countOf = (kids) => (kids.some((k) => k.words.includes(',')) ? `, ${kids.length} node${kids.length > 1 ? 's' : ''}` : '');
  return [`tree: ${tree.words}`, ...nodes.filter((x) => x.kids.length).map((x) => `under ${called(x)}${countOf(x.kids)}: ${x.kids.map((k) => `${k.words}${k.edgeWords ? ` (edge ${k.edgeWords})` : ''}`).join(', ')}`)].join('; ');
}

/** Options of a line that say nothing of an arrow. */
const OF_LINE = /^(?:draw|(?:very |ultra |semi)?(?:thin|thick)|(?:densely |loosely )?(?:dashed|dotted)|red|green|blue|gray|black|(?:color|draw|line width)\s*=[\w!.\s]+|bend (?:left|right)(?:\s*=[\d.]+)?)?$/;

/** Whether the author draws from node to node besides the tree: what leads where may then be another thing than what hangs under what. Lines without heads do no harm. */
function hasOwnArrows(text) {
  // what holds for all lines, or for those of a scope
  const areArrows = [/^\s*\[([^\]]*)\]/.exec(text)?.[1] || '', ...[...text.matchAll(/\\begin\s*\{scope\}\s*\[([^\]]*)\]/g)].map((m) => m[1])].some((o) => /[<>]\s*(?:,|$)|(?:^|,)\s*(?:<|-\s*[A-Za-z{])|every (?:path|edge)/.test(o));
  return [...text.matchAll(/\\(?:draw|path|filldraw)(?![A-Za-z])([^;]*)/g)].some(([, path]) => {
    const ends = path.replace(/(?:circle|ellipse)\s*\([^)]*\)/g, '').match(/\(\s*[A-Za-z][^(),]*\)/g) || [];
    // a frame around some of them
    if (/\)\s*rectangle\s*[($+]/.test(path) && !/--|\bto\b|\bedge\b/.test(path)) return false;
    if (ends.length < 2 || /(?<![A-Za-z\\])child(?![A-Za-z])/.test(path)) return false;
    return areArrows || [...path.matchAll(/\[([^\]]*)\]/g)].some(([, options]) => !options.split(',').every((o) => OF_LINE.test(o.trim()))) || !/^\s*(?:\[|\()/.test(path);
  });
}

/** Whether each node stands lower on the page than the one it hangs under. */
function hangs(node) {
  const middle = (x) => (x.box[1] + x.box[3]) / 2;
  return node.kids.every((kid) => (!node.label || !kid.label || middle(kid.label) < middle(node.label) - 0.5 * kid.label.size) && hangs(kid));
}

/** The trees of a drawing in words, a line for each; takes their labels out of `labels` (sets `role`). None where a node that is typed is not found on the page, or stands beside or above the one it hangs under: a map of thoughts, a tree that grows to the right. */
function treesIn(labels, builder) {
  const drawings = new Map();
  for (const x of labels) {
    let own = null;
    for (const n of nodesAbove(x.last, builder)) if (n.kind === 'V' && /^(forest|tikzpicture)$/.test(n.text)) own = n;
    if (own) drawings.set(own, [...(drawings.get(own) || []), x]);
  }
  const out = [];
  for (const [drawing, own] of drawings) {
    const text = typedIn(drawing, own, builder);
    const trees = drawing.text === 'forest' ? treesOfForest(text) : /\\Tree(?![A-Za-z])/.test(text) ? treesOfQtree(text) : /(?<![A-Za-z\\])child(?![A-Za-z])/.test(text) ? treesOfTikz(text) : null;
    if (!trees?.length || /(?<![A-Za-z])(?:mindmap|concept)(?![A-Za-z])/.test(text) || hasOwnArrows(text)) continue;
    const free = Map.groupBy([...own].filter((x) => !x.role && x.kind).sort((a, b) => a.last.moment - b.last.moment), lettersOnPage);
    const taken = [];
    const dotted = [...own].filter((x) => x.isDots && !x.role).sort((a, b) => a.last.moment - b.last.moment);
    const find = (typed, node = {}) => {
      if (!typed) return '';
      const { want } = lettersTyped(typed, builder.source);
      const label = want && free.get(want)?.shift();
      if (label) { taken.push(label); node.label = label; return label.words(); }
      // dots stand on the page as a label of their own
      const [isDots, way] = /^\$?\s*\\([cldv]|dd|)dots\s*\$?$/.exec(typed.trim()) || [];
      if (isDots) {
        const words = way === 'v' ? 'vertical dots' : way[0] === 'd' ? 'diagonal dots' : 'dot dot dot';
        const dots = dotted.find((x) => !taken.includes(x) && x.words() === words);
        if (dots) taken.push(dots);
        return words;
      }
      // a sign without a letter
      return want ? null : builder.sayTyped(typed.trim().replace(/^\$([^$]*)\$$/, '$1'));
    };
    const isFound = trees.flatMap(nodesOf).every((x) => {
      x.words = find(x.typed, x);
      x.edgeWords = find(x.edge);
      if (x.words === '') x.words = 'a node without words';
      return x.words && x.edgeWords !== null;
    });
    if (!isFound || !taken.length || !trees.every(hangs)) continue;
    for (const x of taken) x.role = 'tree';
    out.push(...trees.map(wordsOfTree));
  }
  return out;
}

module.exports = { treesIn, ordinal };
