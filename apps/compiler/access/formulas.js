/**
 * Where the formulas of a source stand. As one pattern, \begin{…} … \end{…} or
 * $$ … $$ or \[ … \] and so on, this took a second for each thousand formulas
 * that nothing closes, as every one of them was followed to the end of the
 * text: here it is known, once the end of one kind is not found, that no other
 * of that kind has one.
 */

/**
 * `names`: the environments, by \begin, `isOnlyNames`: and no others;
 * `isInParagraph`: a $ ends with its paragraph; `isAnyDollar`: \$ is one as
 * well. Returns [[from, to], …], none in another.
 */
function formulasIn(text, { names = '', isOnlyNames = false, isInParagraph = false, isAnyDollar = false } = {}) {
  const found = [];
  const opens = new RegExp([...(names ? [`\\\\begin\\s*\\{(${names})\\*?\\}`] : ['(?!)()']), ...(isOnlyNames ? [] : ['\\\\\\[', '\\\\\\(', '\\$'])].join('|'), 'g');
  /** The ends that are not there behind any place looked at so far. */
  const lost = new Set();
  const behind = (sign, from) => {
    if (lost.has(sign)) return -1;
    const at = text.indexOf(sign, from);
    if (at < 0) lost.add(sign);
    return at < 0 ? -1 : at + sign.length;
  };
  const ends = new Map();
  const endOf = (name, from) => {
    if (lost.has(name)) return -1;
    if (!ends.has(name)) ends.set(name, new RegExp(`\\\\end\\s*\\{${name}\\*?\\}`, 'g'));
    const end = ends.get(name);
    end.lastIndex = from;
    if (end.test(text)) return end.lastIndex;
    lost.add(name);
    return -1;
  };
  for (let m = opens.exec(text); m; m = opens.exec(text)) {
    const { 0: open, 1: name, index } = m;
    const from = index + open.length;
    let to = -1;
    if (name) to = endOf(name, from);
    else if (open === '\\[') to = behind('\\]', from);
    else if (open === '\\(') to = behind('\\)', from);
    else {
      if (text[from] === '$') to = behind('$$', from + 1);
      if (to < 0 && (isAnyDollar || text[index - 1] !== '\\')) to = behind('$', from);
      if (to >= 0 && isInParagraph && text[from] !== '$' && /\n[ \t]*\n/.test(text.slice(from, to))) to = -1;
    }
    if (to >= 0) found.push([index, to]);
    opens.lastIndex = to >= 0 ? to : index + 1;
  }
  return found;
}

/** The text with `by(formula)` for each formula. */
function withoutFormulas(text, by, how) {
  let out = '';
  let done = 0;
  for (const [from, to] of formulasIn(text, how)) { out += text.slice(done, from) + by(text.slice(from, to)); done = to; }
  return done ? out + text.slice(done) : text;
}

module.exports = { formulasIn, withoutFormulas };
