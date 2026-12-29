/**
 * LuaTeX tells the line of a formula and not its column. Where a line of the
 * source has as many formulas typed as TeX has made of it, one after the
 * other, each is given the column pdfTeX would tell: behind the first token,
 * which TeX has read by then, and behind the sign that ends it. A line where
 * they do not agree stays as it is, and so does a formula in an argument.
 */
const { inOutput, placeOf } = require('../record.js');

const VERBATIM = /^(?:verbatim|lstlisting|minted|Verbatim|BVerbatim|LVerbatim|alltt|comment|filecontents)\*?$/;
/** Commands that take no argument: a group behind one is only a group. */
const ALONE = /^\\(?:tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge|bf|it|rm|sf|tt|sl|sc|em|bfseries|mdseries|itshape|slshape|scshape|upshape|rmfamily|sffamily|ttfamily|normalfont|centering|raggedright|raggedleft|noindent|indent|par|item|hfill|quad|qquad|[hv]box|vtop|\\|,|;|!| )$/;
/** What of a formula's source is no letter on the page. */
const UNSEEN = /\\(?:begin|end)\s*\{[^{}]*\}(?:\s*\{[^{}]*\})?|\\(?:label|hspace|vspace|color|phantom|hphantom|vphantom|mbox|operatorname)\*?\s*\{[^{}]*\}|\\[A-Za-z]+|\\./g;

/** The formulas typed in a file, outside others: [{ kind, line, column, endLine, endColumn, text, isArgument }]; `lines` from 1. */
function typedFormulas(lines) {
  const out = [];
  const open = [];                      // the groups around: whether each is an argument
  let last = '';                        // the token before: a command, or 'arg' for the end of an argument
  let math = null;
  let verbatim = '';
  for (let line = 1; line < lines.length; line++) {
    const text = lines[line] || '';
    for (let i = 0; i < text.length;) {
      if (verbatim) {
        const end = text.indexOf(`\\end{${verbatim}}`, i);
        if (end < 0) break;
        i = end + verbatim.length + 6;
        verbatim = '';
        continue;
      }
      const c = text[i];
      if (c === '%') break;
      const token = c === '\\' ? /^\\(?:[A-Za-z@]+\*?|[^]?)/.exec(text.slice(i))[0] : c;
      const to = i + token.length;
      const begins = !math && (token === '$' ? (text[to] === '$' ? '$$' : '$') : token === '\\(' || token === '\\[' ? token : '');
      if (begins) {
        const from = i + begins.length;
        const first = begins.length > 1 && begins !== '\\(' ? '' : /^(?:\\(?:[A-Za-z@]+|[^]?)|[^%])/.exec(text.slice(from))?.[0];
        math = { kind: begins === '$' || begins === '\\(' ? 'M' : 'D', ends: { '$': '$', '$$': '$$', '\\(': '\\)', '\\[': '\\]' }[begins], depth: open.length, line, from, column: first === undefined ? 0 : from + first.length, isArgument: open.some(Boolean) };
        i = from;
        continue;
      }
      if (math && open.length === math.depth && text.startsWith(math.ends, i)) {
        const endColumn = i + math.ends.length;
        const typed = line === math.line ? text.slice(math.from, i) : [lines[math.line].slice(math.from), ...lines.slice(math.line + 1, line), text.slice(0, i)].join('\n');
        out.push({ ...math, endLine: line, endColumn, text: typed });
        math = null;
        last = '';
        i = endColumn;
        continue;
      }
      if (!math && /^\\verb\*?$/.test(token)) { const end = text.indexOf(text[to], to + 1); i = end < 0 ? text.length : end + 1; continue; }
      if (token === '\\begin' && !math) {
        const name = /^\s*\{([^{}]*)\}/.exec(text.slice(to));
        if (name && VERBATIM.test(name[1])) { verbatim = name[1]; i = to + name[0].length; continue; }
      }
      if (c === '{') { open.push(last !== '' && !ALONE.test(last)); last = ''; }
      else if (c === '}') { while (open.at(-1) === '[') open.pop(); last = open.pop() ? 'arg' : ''; if (math && open.length < math.depth) math = null; }
      else if (c === '[' && !math && last && last !== '\\\\') { open.push('['); last = ''; }
      else if (c === ']' && open.at(-1) === '[') { open.pop(); last = 'arg'; }
      else if (c === '\\') last = token.replace('*', '');
      else if (!/\s/.test(c)) last = '';
      i = to;
    }
    // a formula goes over no empty line, and nobody closes a brace that late
    if (!text.trim()) { math = null; if (open.length > 40) open.length = 0; last = ''; }
  }
  return out;
}

const countOf = (text) => { const count = new Map(); for (const c of text.normalize('NFKC')) if (/[A-Za-z0-9]/.test(c)) count.set(c, (count.get(c) || 0) + 1); return count; };
/** Whether the letters and digits typed in a formula all stand in it on the page. */
function agree(typed, printed) {
  const have = countOf(printed);
  return [...countOf(typed.replace(UNSEEN, ' '))].every(([c, n]) => (have.get(c) || 0) >= n);
}

/** Gives the formulas of `record` their columns; `pieces`: what stands on the pages. */
function tellColumns(record, source, tree, pieces) {
  const printed = [];
  for (const p of pieces) if (p.moment > 0) printed[p.moment] = (printed[p.moment] || '') + (p.text || ' ');
  const own = new Set(source.own());
  const onLine = new Map();
  const visit = (n) => {
    for (const x of n.seq) {
      if (!x.seq) continue;
      if (!'MD'.includes(x.kind)) { visit(x); continue; }
      const end = record.events[x.to];
      const { file, line, column } = x.event;
      if (column || !end || end.file !== file || !own.has(file) || inOutput(x)) continue;
      let text = '';
      let isShown = false;
      for (let t = x.from; t <= x.to; t++) if (printed[t]) { text += printed[t]; isShown = true; }
      if (!isShown) continue;
      const key = `${file} ${line}`;
      if (!onLine.has(key)) onLine.set(key, []);
      onLine.get(key).push({ node: x, end, text });
    }
  };
  visit(tree.root);
  const typed = new Map();
  for (const [key, made] of onLine) {
    const [file, line] = key.split(' ').map(Number);
    if (!typed.has(file)) typed.set(file, Map.groupBy(typedFormulas(source.lines(file)), (x) => x.line));
    const there = typed.get(file).get(line) || [];
    if (there.length !== made.length || !there.every((x, i) => x.kind === made[i].node.kind && x.endLine === made[i].end.line && agree(x.text, made[i].text))) continue;
    there.forEach((x, i) => {
      if (x.isArgument || !x.column) return;
      const { node: { event }, end } = made[i];
      Object.assign(event, { column: x.column, place: placeOf(event.line, x.column) });
      Object.assign(end, { column: x.endColumn, place: placeOf(end.line, x.endColumn) });
    });
  }
}

module.exports = { tellColumns, typedFormulas };
