/** The options of TikZ and pgfplots as authors type them. */

const unbraced = (s) => s.trim().replace(/^\{([\s\S]*)\}$/, '$1').trim();

/** Where the bracket that opens at `at` is shut, or -1. */
function endOf(text, at) {
  const shut = { '{': '}', '[': ']', '(': ')' }[text[at]];
  let depth = 0;
  for (let i = at + 1; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') { i++; continue; }
    if (c === shut && !depth) return i;
    // (…) stands in itself: ($(a)!.5!(b)$)
    if (c === '{' || (c === '(' && shut === ')')) depth++;
    else if (c === ')' && shut === ')') depth--;
    else if (c === '}') depth--;
    if (depth < 0) return -1;
  }
  return -1;
}

/** What stands between commas outside braces and brackets. */
function optionsIn(text) {
  const out = [''];
  let depth = 0;
  for (const c of text) {
    if ('{['.includes(c)) depth++; else if ('}]'.includes(c)) depth--;
    if (c === ',' && depth <= 0) out.push(''); else out[out.length - 1] += c;
  }
  return out.map((x) => x.trim()).filter(Boolean);
}

/** Options that say nothing of heads. */
const PLAIN = /^(?:draw|fill|solid|thin|thick|semithick|(?:ultra|very) (?:thin|thick)|(?:densely |loosely )?(?:dashed|dotted|dash dot)|dash pattern\s*=.*|bend (?:left|right)(?:\s*=.*)?|(?:in|out|looseness|relative|distance|min distance|max distance|shorten [<>]|line width|line cap|line join|rounded corners|sharp corners|color|draw|fill|text|opacity|draw opacity|fill opacity|text opacity|font|scale|every node\/\.(?:append )?style|node distance|inner sep|outer sep|minimum (?:size|width|height)|[xy]?shift|auto|swap|>|near start|near end|midway|above|below|left|right|sloped|preaction|double|double distance|baseline|on grid|align|remember picture|overlay|x|y|z|rotate|xscale|yscale|transform shape|clip|cap|join|miter limit|on background layer|local bounding box|name|anchor|pos|loop(?: (?:above|below|left|right))?)(?:\s*=[\s\S]*)?)$/;
const COLOUR = /^(?:red|green|blue|cyan|magenta|yellow|black|gray|grey|darkgray|lightgray|brown|lime|olive|orange|pink|purple|teal|violet|white)(?:![\w!.-]*)?$/;

/** The styles and colours a source defines: name -> options; `before`: those that hold already. */
function stylesIn(text, before = null) {
  const out = new Map(before);
  out.colours = new Set([...(before?.colours || []), ...[...text.matchAll(/\\(?:definecolor|colorlet|providecolor)\s*\{([^{}]+)\}/g)].map((m) => m[1].trim())]);
  for (const m of text.matchAll(/(?<![\w-])([A-Za-z][\w \-]{0,60}?)\s{0,20}\/\.(append )?style( args)?\s*=\s*(\{)?/g)) {
    let value;
    const from = m.index + m[0].length;
    if (m[4]) {
      const end = endOf(text, from - 1);
      if (end < 0) continue;
      value = text.slice(from, end);
      // "way/.style args={#1}{-#1}": the first group says how its value is typed, and only #1 alone is read
      if (m[3]) { const next = /^\s*\{/.exec(text.slice(end + 1, end + 100)); const last = next && endOf(text, end + next[0].length); value = next && last > 0 && value.trim() === '#1' ? text.slice(end + next[0].length + 1, last) : 'style args'; }
    } else value = /^[^,\]\n}]*/.exec(text.slice(from, from + 200))[0];
    const name = m[1].trim();
    out.set(name, m[2] && out.has(name) ? `${out.get(name)},${value}` : value);
  }
  for (const m of text.matchAll(/\\tikzstyle\s*\{?([^{}=[]{1,60}?)\}?\s{0,20}\+?=\s*\[/g)) {
    const end = endOf(text, m.index + m[0].length - 1);
    if (end > 0) out.set(m[1].trim(), text.slice(m.index + m[0].length, end));
  }
  return out;
}

/** A source without its drawings and what is set for one: `every path` in the options of another says nothing here. */
function withoutDrawings(text) {
  let out = '';
  let at = 0;
  const marks = /\\(?:begin\s*\{(tikzpicture|tikzcd|circuitikz|forest|scope|[a-z]*axis|groupplot)\*?\}|tikz\s*(?=\[))/g;
  for (let m = marks.exec(text); m; m = marks.exec(text)) {
    out += text.slice(at, m.index);
    const end = m[1] ? text.indexOf(`\\end{${m[1]}`, marks.lastIndex) : endOf(text, marks.lastIndex);
    if (end < 0) return out;
    marks.lastIndex = at = end + 1;
  }
  return out + text.slice(at);
}

/** Heads of arrows by the names of TikZ. */
const HEAD = /^(?:[<>]{1,2}|(?:stealth|latex|to|Stealth|Latex|LaTeX|To|Triangle|Computer Modern Rightarrow|Straight Barb|Kite|triangle \d+|angle \d+|implies|Implies)'?(?:\s*reversed)?(?:\s*\[[^\]]*\])?)$/;
const isHead = (s) => HEAD.test(unbraced(s)) || HEAD.test(unbraced(s).replace(/\[[\s\S]*\]$/, '').trim());

/** Whether an option sets the ends of a line, and which of them has a head: { start, end }, or null: ->, stealth-stealth, -{Latex[length=2mm]}. */
function tipsIn(option) {
  if (option.length > 200) return null;
  const [, typed] = /^arrows\s*=\s*([\s\S]*)$/.exec(option) || [];
  const m = /^((?:\{[^{}]*\}|[^-={}])*)-((?:\{[^{}]*\}|[^-={}])*)$/.exec(typed ? unbraced(typed) : option);
  if (!m || ![m[1], m[2]].every((t) => !t.trim() || isHead(t) || /^(?:\||o|\*|\[|\]|\(|\)|Bar|Circle|Square)$/.test(unbraced(t)) || /^[|<>]+$/.test(t.trim()))) return null;
  const has = (t) => !!t.trim() && isHead(t.replace(/\|/g, ''));
  return { start: has(m[1]), end: has(m[2]) };
}

module.exports = { PLAIN, COLOUR, endOf, optionsIn, stylesIn, withoutDrawings, tipsIn };
