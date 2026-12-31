/**
 * The letters of a picture (graphics.js) as lines of words: which belong together,
 * what is an index, and what a line says. Where that is not certain, nothing.
 */
const { boxOf } = require('./graphics.js');
const { minOf, maxOf } = require('./lists.js');
const { OWN } = require('./tongue.js');

/** In times the size of the letters: how far the next letter may be from the last, and what is a blank between words. */
const FARTHEST = 0.75;
const BLANK = 0.12;
/** How far from its line a letter may stand that is on it. */
const ON_LINE = 0.06;
const MOST_LINES = 1500;

const isSameWay = (a, b) => a.cos * b.cos + a.sin * b.sin > 0.999;
/** Along the line and across it. */
const along = ({ cos, sin }, x, y) => x * cos + y * sin;
const across = ({ cos, sin }, x, y) => y * cos - x * sin;

/** What a label is worth as the number at a mark; undefined for others. */
function numberOf(text) {
  const t = text.replace(/[−–]/g, '-').replace(/\s/g, '');
  const [, sign, power] = /^([-+]?)10(-?\d+)$/.exec(t) || [];
  // 10 with an index: whether 102 is a power, its parts tell
  if (power !== undefined) return { plain: parseFloat(t), power: (sign === '-' ? -1 : 1) * 10 ** power };
  const [, by, exponent] = /^([-+]?[\d.]+)[×·]10(-?\d+)$/.exec(t) || [];
  if (by) return { power: by * 10 ** exponent };
  if (/^[-+]?\d{1,3}(,\d{3})+$/.test(t)) return { plain: parseFloat(t.replace(/,/g, '')) };
  if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return { plain: parseFloat(t) };
  const [, amount, unit] = /^([-+]?[\d.]+)([%kKMB]|°)$/.exec(t) || [];
  if (amount) return { plain: amount * ({ k: 1e3, K: 1e3, M: 1e6, B: 1e9 }[unit] || 1) };
  return null;
}

/** Puts signs into the line they belong to that were drawn after it: Matplotlib writes 0.2 before the minus of it, and a letter of another font after all others. */
function joinLate(lines) {
  if (lines.length > MOST_LINES) return;
  for (let i = lines.length - 1; i >= 0; i--) {
    const own = lines[i];
    if (own.letters.length > 3 || own.letters.every((x) => /^\d$/.test(x.text))) continue;
    const to = lines.find((l) => {
      if (l === own || !isSameWay(l, own) || own.size > 1.02 * l.size || Math.abs(own.level - l.level) > (own.size < 0.9 * l.size ? 0.6 : ON_LINE) * l.size) return false;
      if (own.to < l.from - 0.3 * l.size || own.from > l.to + 0.3 * l.size) return false;
      const isFree = l.letters.every((x) => !x.text?.trim() || Math.min(x.to, own.to) - Math.max(x.from, own.from) < 0.12 * l.size || Math.abs(x.level - own.level) > 0.3 * l.size);
      return isFree && l.letters.some((x) => Math.max(x.from - own.to, own.from - x.to) < 0.3 * l.size);
    });
    if (!to) continue;
    to.letters.push(...own.letters);
    to.letters.sort((a, b) => a.from - b.from);
    to.to = Math.max(to.to, own.to);
    lines.splice(i, 1);
  }
}

/** The letters of a picture in lines: [{ letters, cos, sin, size, from, to, level, box }], in the order they are drawn; `lost`: those that nobody sees. */
function linesOf(letters) {
  const lines = [];
  // drawn once more, a little beside it, to look bold
  const near = new Map();
  const isAgain = (x) => {
    const key = `${x.text} ${Math.round(x.size)}`;
    const list = near.get(key) || near.set(key, []).get(key);
    const is = x.text !== null && x.text.trim() && list.slice(-60).some((o) => Math.hypot(o.x - x.x, o.y - x.y) < 0.09 * x.size && o.cos === x.cos && Math.hypot(o.x2 - o.x, o.y2 - o.y) > 0.2 * x.size);
    list.push(x);
    return is;
  };
  for (const x of letters) {
    if (isAgain(x)) continue;
    const last = lines.at(-1);
    const [from, to, level] = [along(x, x.x, x.y), along(x, x.x2, x.y2), across(x, x.x, x.y)];
    const own = { ...x, from, to, level };
    const isBlank = x.text !== null && !x.text.trim();
    if (last && isSameWay(last, x)) {
      const size = Math.max(last.size, x.size);
      const end = last.to;
      // the lower index stands below the upper one, not behind it
      // two numbers at an axis may stand close to each other, and its name behind the last of them
      const before = last.letters.at(-1);
      const gap = from - end;
      const areDigits = /\d$/.test(before.text || '') && /^[\d−-]/.test(x.text || '') && Math.abs(level - last.level) < ON_LINE * size;
      const isNext = x.shown !== before.shown && ((areDigits && (gap > BLANK * size || gap < -0.1 * size || (x.inText !== before.inText && Math.abs(gap) > 0.02 * size)))
        || (x.inText !== before.inText && gap > 0.1 * size && !isBlank && x.size > 0.9 * last.size && !!numberOf(last.letters.map((y) => y.text ?? '?').join(''))));
      const isBelow = from < end - 0.2 * size && last.letters.some((y) => y.size > 1.1 * x.size && Math.abs(y.to - from) < 0.25 * y.size);
      if (!isNext && Math.abs(level - last.level) < 0.7 * size && (isBelow || (from > end - 0.25 * size && from < end + FARTHEST * size))) {
        if (x.size > last.size * 1.02 && !isBlank) Object.assign(last, { size: x.size, level });
        last.letters.push(own);
        last.to = Math.max(end, to);
        continue;
      }
    }
    if (!isBlank) lines.push({ letters: [own], cos: x.cos, sin: x.sin, size: x.size, from, to, level });
  }
  joinLate(lines);
  // of what is cut off or covered in part nobody knows the words
  const lost = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    const seen = lines[i].letters.filter((x) => !x.isHidden && x.text?.trim() !== '');
    if (!seen.length) lost.push(...lines.splice(i, 1));
    else if (lines[i].letters.some((x) => x.isHidden && x.text?.trim() !== '')) seen[0].text = null;
  }
  for (const l of lines) {
    while (l.letters.length > 1 && l.letters.at(-1).text !== null && !l.letters.at(-1).text.trim()) { l.letters.pop(); l.endsInBlank = true; }
    l.from = minOf(l.letters.map((x) => x.from));
    l.to = maxOf(l.letters.map((x) => x.to));
    // the level of the first of the largest letters, as one of another line may be larger
    l.level = l.letters.find((x) => x.size > 0.98 * l.size).level;
    const point = (u, v) => [u * l.cos - v * l.sin, u * l.sin + v * l.cos];
    l.box = boxOf([point(l.from, l.level), point(l.to, l.level), point(l.from, l.level + 0.7 * l.size), point(l.to, l.level + 0.7 * l.size)]);
    l.n = l.letters[0].n;
    l.last = l.letters.at(-1).n;
  }
  return Object.assign(lines, { lost });
}

const MATHS = /^[\p{Script=Greek}∂∇∆ℓℏ∞∑∏∫√∈∉⊂⊆∪∩∀∃]$/u;
const NUMERAL = /^\d+(?:[.,]\d+)*°?$/;

/** The letters of a line as [{ text, isMath, from, to, low, high }]: each with what stands lower and higher behind it; null when they do not stand as in a line of words with indices. */
function partsOf(line) {
  const parts = [];
  for (const x of line.letters) {
    if (x.text === null) return null;
    if (/\p{M}/u.test(x.text) || /^[\u02c6\u02dc\u00af\u02d9\u00a8\u02c7]$/.test(x.text)) return null;
    const before = parts.at(-1);
    const by = (x.level - line.level) / line.size;
    if (!x.text.trim()) { if (before) before.hasBlank = true; continue; }
    const isSmall = x.size < 0.9 * line.size;
    if (Math.abs(by) < ON_LINE) {
      if (before && x.from < before.end - 0.3 * line.size) return null;
      parts.push({ text: x.text, isSlanted: x.isSlanted, from: x.from, end: x.to, low: [], high: [], hasBlank: false, isApart: !!before && x.from - before.end > BLANK * line.size });
      continue;
    }
    // 43 with a small ring behind it are degrees
    if (isSmall && by > 0.1 && /^[◦∘°]$/.test(x.text) && before && /\d/.test(before.text) && !before.high.length) { before.text += '°'; before.end = Math.max(before.end, x.to); continue; }
    if (!isSmall || !before || before.hasBlank || (by > 0 && by < 0.2) || Math.abs(by) > 0.75) return null;
    const list = by > 0 ? before.high : before.low;
    const start = list.length ? list.at(-1) : { to: before.to ?? before.end, level: x.level };
    before.to ??= before.end;
    // one above the other are a fraction, and what is far from its letter is no index of it
    if (Math.abs(start.level - x.level) > ON_LINE * line.size || x.from < start.to - 0.2 * line.size || x.from > start.to + 0.3 * line.size) return null;
    list.push(x);
    before.end = Math.max(before.end, x.to);
  }
  return parts;
}

const asNode = (text, isSlanted) => {
  if (NUMERAL.test(text)) return { type: 'mn', text };
  if (/^\p{L}+$/u.test(text) || /^[∞∅ℏ∂∇]$/u.test(text)) return { type: 'mi', text, upright: !isSlanted || text.length > 1 };
  return { type: 'mo', text: text === '-' ? '−' : text };
};

/** Letters as numbers, names and signs. */
function nodesOf(list) {
  const out = [];
  let run = null;
  // three slanted letters in a row are a word: the index "sub"
  const isWord = (i) => { let [from, to] = [i, i]; const is = (p) => p && p.isSlanted && /^\p{L}$/u.test(p.text) && !MATHS.test(p.text); while (is(list[from - 1]) && !hasIndex(list[from - 1]) && !list[from].isApart) from--; while (is(list[to + 1]) && !hasIndex(list[to]) && !list[to + 1].isApart) to++; return is(list[i]) && to - from > 1; };
  list.forEach((x, i) => {
    const kind = /^\d°?$/.test(x.text) ? 'number' : /^\p{L}+$/u.test(x.text) && !MATHS.test(x.text) && (!x.isSlanted || isWord(i)) ? 'name' : null;
    const isIn = run && !hasIndex(run.own) && !x.isApart && ((kind && run.kind === kind) || (run.kind === 'number' && x.text === '.'));
    if (isIn) { run.text += x.text; run.own = x; } else out.push(run = { kind, text: x.text, own: x });
  });
  return out.map(({ text, own }) => {
    const base = asNode(text, own.isSlanted);
    const [low, high] = [own.low, own.high].map((l) => (l?.length ? row(nodesOf(l)) : null));
    return low && high ? { type: 'msubsup', base, low, high } : low ? { type: 'msub', base, script: low } : high ? { type: 'msup', base, script: high } : base;
  });
}
const row = (kids) => (kids.length === 1 ? kids[0] : { type: 'mrow', kids });
const hasIndex = (p) => !!p && (p.low?.length > 0 || p.high?.length > 0);

const isLetter = (p) => !!p && /^\p{L}$/u.test(p.text);
/** A sign between two values. */
const BETWEEN = /^[=<>≤≥≈≠∼~±×·+−∈→←↔⇒]$/;
/** Of these, the ones that mean the same between words. */
const BETWEEN_WORDS = /^[=<>≤≥≈≠±×+−]$/;
/** What only a file whose letters have wrong meanings has as an index. */
const ODD = /["#$%&@?!¡¹»¿]|^[)\]}*+,;].+/;
/** The signs → and − of TeX's fonts, read as letters of others. */
const ODD_WORD = /[¡¿]|^[!?]$/;

/** Whether the letters of a word are mathematics; `isAllSlanted`: all of the line is. */
const isMath = (list, isAllSlanted) => list.some((p, i) => hasIndex(p)
  // μm is a unit
  || (MATHS.test(p.text) && !(p.text === 'μ' && !p.isSlanted && /^[mgsAVWFLlJNKM]$/.test(list[i + 1]?.text || '')))
  || (p.isSlanted && isLetter(p) && !isLetter(list[i - 1]) && !isLetter(list[i + 1]) && (!isAllSlanted || list.filter(isLetter).length === 1)));

const lettersOf = (list) => list.map((p) => p.text + p.high.map((x) => x.text).join('') + p.low.map((x) => x.text).join('')).join('');
const depthOf = (list) => list.reduce((n, p) => n + (/^[([{⟨]$/.test(p.text) ? 1 : /^[)\]}⟩]$/.test(p.text) ? -1 : 0), 0);

/** Words that no language has to translate. */
const ofAuthor = (words) => words.replace(/\p{L}[\p{L}\p{M}]*/gu, (w) => w + OWN);
/** A word in two lines, parted by a hyphen, as one, with its hyphen: it may be its own. */
const withoutBreaks = (words) => words.replace(new RegExp(`(\\p{L}${OWN}-) (?=\\p{Ll})`, 'gu'), '$1');

/** What a line says: { text, said() }, null when that is not certain, or false when the file's letters have wrong meanings. */
function readLine(line, say) {
  const parts = partsOf(line);
  if (!parts?.length) return null;
  // a question mark that ends no word is a sign of a font whose codes are misread
  const isOdd = (p, i) => {
    const before = parts[i - 1];
    if (p.text === '?') return !before || before.hasBlank || p.isApart || hasIndex(p) || !/[\p{L}\d)”’"]/u.test(before.text) || (parts[i + 1] && !p.hasBlank && !parts[i + 1].isApart && !/[)”’"!?]/.test(parts[i + 1].text));
    return ODD_WORD.test(p.text) && (p.text !== '!' || (p.isApart && !/\p{L}|\d|\)/u.test(before?.text || '')) || before?.hasBlank);
  };
  if (parts.some(isOdd) || parts.some((p) => [p.low, p.high].some((l) => l.length && ODD.test(l.map((x) => x.text).join(''))))) return false;
  // a point read as a colon, 6:2, and bars read as the letter that has their code
  if (/(?:^|\D)(?:\d+:\d(?!\d)|\d{3,}:\d|0:\d)|jj/.test(parts.map((p) => p.text).join(''))) return null;
  // letters are lost behind it
  if (parts.some((p) => [p.low, p.high].some((l) => /[,(=]$/.test(l.map((x) => x.text).join(''))))) return null;
  const isAllSlanted = parts.filter((p) => /\p{L}/u.test(p.text)).every((p) => p.isSlanted);
  const words = [[]];
  parts.forEach((p, i) => {
    if (p.text === '∆') p.text = 'Δ';
    if (p.text === 'ℎ') p.text = 'h';
    const isApart = i && (parts[i - 1].hasBlank || p.isApart);
    // the hyphen of ν-core
    const isHyphen = i > 1 && parts[i - 1].text === '-' && isLetter(p) && !isApart && (isLetter(parts[i + 1]) || (isLetter(parts[i - 2]) && isLetter(parts[i - 3]) && !parts[i - 2].isSlanted));
    if (isApart || isHyphen) words.push(Object.assign([], { isClose: isHyphen }));
    words.at(-1).push(p);
  });
  const text = words.map((w) => (w.isClose ? '' : ' ') + lettersOf(w)).join('').trim();
  const said = () => {
    const groups = [];
    for (const w of words) {
      const last = groups.at(-1);
      const math = isMath(w, isAllSlanted);
      const isOpen = last?.isMath && depthOf(last.list) - (last.opens ? 1 : 0) > 0;
      const isSign = w.length === 1 && BETWEEN.test(w[0].text);
      const isValue = math || /^[-−+]?[\d.,]+[;,)\]%]*$/.test(lettersOf(w));
      if (last?.isMath && !w.isClose && (isOpen || (last.sign && isValue))) { last.list.push(...w); last.sign = null; last.at = null; continue; }
      if (last?.isMath && isSign) { last.at ??= last.list.length; last.list.push(...w); last.sign = true; continue; }
      groups.push({ list: [...w], isMath: math, isClose: w.isClose, opens: /^[([]$/.test(w[0].text) && w.length > 1 });
    }
    return groups.map(({ list, isMath: math, isClose, opens }) => {
      const before = isClose ? '' : ' ';
      if (!math) return before + (list.length === 1 && BETWEEN_WORDS.test(list[0].text) ? say(asNode(list[0].text)) : ofAuthor(lettersOf(list)).replace(/^[-−–](?=[\d.]+\)?$)/, 'minus '));
      let [from, to] = [0, list.length];
      let [start, end] = ['', ''];
      const isPlain = (p) => !hasIndex(p);
      if (list.length > 1 && isPlain(list[to - 1]) && /^[,;:-]$/.test(list[to - 1].text)) end = list[--to].text;
      // a bracket around all of it belongs to the sentence
      const depth = depthOf(list);
      if (opens && (depth > 0 || (/^[)\]]$/.test(list[to - 1].text) && depthOf(list.slice(1, to - 1)) === 0))) start = list[from++].text;
      while (to - from > 1 && isPlain(list[to - 1]) && /^[)\]]$/.test(list[to - 1].text) && depthOf(list.slice(from, to)) < 0) end = list[--to].text + end;
      return before + start + say(row(nodesOf(list.slice(from, to)))) + end;
    }).join('').replace(/\s+/g, ' ').trim();
  };
  return { text, said };
}

module.exports = { MOST_LINES, isSameWay, linesOf, numberOf, readLine, withoutBreaks };
