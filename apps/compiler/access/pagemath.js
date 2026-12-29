/**
 * A formula's tree as MathML for a web page: what mathml.js writes, with what a
 * browser has to be told to set it as TeX does. The page allows no style
 * attributes, so web.css has the gaps as classes.
 */
const { whole, apart, isGap } = require('./mathml.js');

/** Signs a browser makes as tall as the formula, unless told not to. */
const TALL = /^[()[\]{}|‖⌈⌉⌊⌋⟨⟩∥∣]$/;
const TIGHT = 'lspace="0" rspace="0"';
const OPEN = /^[([{⟨⌈⌊,;]$/;
const BOLD_DIGIT = /[\u{1d7ce}-\u{1d7d7}]/u;
const SEPARATOR = '\u2063';

/** The space around the sign `i` of a row where a browser's own differs from TeX's; undefined where it does not. */
function spaceIn(kids, i) {
  const [before, x, after] = [kids[i - 1], kids[i], kids[i + 1]];
  if (x.type !== 'mo') return undefined;
  if (kids.length === 1) return TIGHT;
  if (x.text === ':' && after?.text === '=') return 'lspace=".28em" rspace="0"';
  if (x.text === '=' && before?.text === ':') return 'lspace="0"';
  if (x.role === 'rel' && !x.fence && (!before || !after)) return before ? 'rspace="0"' : 'lspace="0"';
  // nothing before it to join: a sign of the term, as in −1
  if (x.role === 'bin' && (!before || (before.type === 'mo' && (OPEN.test(before.text) || ['rel', 'bin'].includes(before.role))))) return TIGHT;
  return undefined;
}

/** What a browser has to be told of a sign; `alone`: it stands in an index or exponent, where TeX sets no space. */
function look(x, alone, space) {
  if (x.text === SEPARATOR) return 'lspace="0" rspace="1em"';
  const tall = TALL.test(x.text) && !x.fence && !x.accent ? ['stretchy="false"'] : [];
  const spaced = (x.role && !/^(open|close)$/.test(x.role)) || x.fence || x.accent || x.large || /^[…⋯]$/.test(x.text);
  return [...tall, space ?? (alone || !spaced ? TIGHT : '')].filter(Boolean).join(' ');
}

/** Whether a part of a row is the name of a function, as log or max. */
const isName = (x) => (x?.type === 'mi' ? !!x.operator && x.text.length > 1 : !!x?.base && x.type !== 'msqrt' && isName(x.base));
const isWord = (x) => !!x && !['mo', 'mspace', 'mtext'].includes(x.type);

/** How far a sign that is high by itself goes down again as an exponent, as in x′ and 90°; undefined for any other. */
function lowered(x) {
  const signs = x?.type === 'mrow' ? x.kids : [x];
  const all = (text) => signs.length && signs.every((k) => k?.type === 'mo' && k.text.replaceAll(text, '') === '');
  return all('′') ? '-.4em' : all('∘') ? '-.1em' : undefined;
}

/** A tall sign alone, which \Big leaves in a row of its own; null for anything else. */
const fenceIn = (x) => (x?.type === 'mrow' && x.kids.length === 1 ? fenceIn(x.kids[0]) : x?.type === 'mo' && x.fence ? x : null);
/** A row where the exponent of a tall closing sign, as in \Big( … \Big)^n, belongs to all in the brackets: a browser does not stretch what is the base of a script. */
function bracketed(kids) {
  const out = [];
  for (const kid of kids) {
    const x = fenceIn(kid) || kid;
    const close = /^(msup|msub|msubsup)$/.test(x.type) && fenceIn(x.base);
    let from = -1;
    if (close) {
      let closed = 0;
      for (let i = out.length - 1; i >= 0 && from < 0; i--) {
        if (!fenceIn(out[i])) continue;
        if (/^[)\]}⟩⌉⌋]$/.test(out[i].text)) closed++;
        else if (/^[([{⟨⌈⌊|‖∣∥]$/.test(out[i].text) && !closed--) from = i;
      }
    }
    if (from < 0) out.push(x);
    else out.push({ ...x, base: { type: 'mrow', kids: [...out.splice(from), close] } });
  }
  return out;
}

/** The parts of a row, each with the class of the gap before it: a reader would say "empty" for an element that is one. */
function row(kids, alone) {
  const own = new Set(kids);
  const list = apart(kids);
  const gapBefore = (x) => {
    const at = kids.indexOf(x);
    const gaps = kids.slice(kids.slice(0, at).findLastIndex((k) => !isGap(k)) + 1, at);
    return gaps.some((g) => g.type === 'mspace') ? 'quad' : gaps.length ? 'gap' : '';
  };
  return list.map((x, i) => {
    const before = list[i - 1];
    const thin = !alone && ((isName(before) && isWord(x)) || (isWord(before) && isName(x))) ? 'thin' : '';
    // a separator of apart() is the gap itself
    const gap = own.has(x) && (!before || own.has(before)) ? gapBefore(x) || thin : '';
    return prepared(x, alone, spaceIn(list, i), gap);
  });
}

/** A copy of `x` with what mathml.js writes for a browser. */
function prepared(x, alone, space, gap = '') {
  if (!x) return x;
  const inner = (y) => prepared(y, alone);
  const script = (y) => prepared(y, true);
  const high = (y) => { const down = lowered(y); const z = script(y); return z && down ? { ...z, lowered: down } : z; };
  const parts = {
    mrow: () => ({ kids: row(bracketed(x.kids), alone) }),
    mfrac: () => ({ top: inner(x.top), bottom: inner(x.bottom) }),
    msqrt: () => ({ base: inner(x.base) }),
    menclose: () => ({ base: inner(x.base), to: script(x.to) }),
    mtable: () => ({ rows: x.rows.map((r) => r.map(inner)) }),
    mroot: () => ({ base: inner(x.base), script: inner(x.script) }),
    msup: () => ({ base: inner(x.base), script: high(x.script) }),
    msubsup: () => ({ base: inner(x.base), low: script(x.low), high: high(x.high) }),
    munderover: () => ({ base: inner(x.base), low: script(x.low), high: script(x.high) }),
  }[x.type]?.() || (x.base ? { base: inner(x.base), script: script(x.script) } : {});
  const classes = [gap, x.type === 'mn' && (x.isBold || BOLD_DIGIT.test(x.text)) ? 'bold' : ''].filter(Boolean).join(' ');
  const shown = [x.type === 'mo' ? look(x, alone, space) : '', classes && `class="${classes}"`].filter(Boolean).join(' ');
  return { ...x, ...parts, shown };
}

/** `named`: attributes with the formula's words. */
const pageMath = (x, display, named) => `<math${display ? ' display="block"' : ''}${named}>${whole(prepared(x, false, x.type === 'mo' ? TIGHT : undefined))}</math>`;

module.exports = { pageMath };
