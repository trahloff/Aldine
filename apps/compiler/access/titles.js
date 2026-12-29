/**
 * The TeX of each formula as its author has typed it, for the title of its
 * tag: all of it or none. TeX tells of a formula's begin when it has read what
 * comes next, and of one in an argument only where the argument ends; so what
 * is found there counts when its letters are those of the formula.
 */
const { withoutComment } = require('./source.js');
const { utf8 } = require('./record.js');

/** Commands whose arguments, so many of them, print nothing. */
const SILENT = { label: 1, ref: 1, eqref: 1, cref: 1, Cref: 1, autoref: 1, tag: 1, hspace: 1, vspace: 1, mspace: 1, color: 1, textcolor: 1, colorbox: 1, rule: 2, begin: 1, end: 1, phantom: 1, hphantom: 1, vphantom: 1, raisebox: 1, scalebox: 1, resizebox: 2, fontsize: 2, selectfont: 0, vadjust: 1, cite: 1, citep: 1, citet: 1, nonumber: 0, notag: 0 };
/** A length: 2pt, -0.5\baselineskip. */
const LENGTH = /\\(?:kern|mkern|hskip|mskip|vskip|raise|lower)\s*[-+]?[\d.]+\s*(?:pt|em|ex|mu|cm|mm|in|bp|sp|pc)|\\\\\s*\[[^\]]*\]/g;
/** What a command does that sets no letters: written out, its insides would be taken for some. */
const INNER = /@|\\(?:[gex]?def|let|futurelet|if[A-Za-z]*|If[A-Z][A-Za-z]*|relax|expandafter|(?:re)?newcommand|set(?:to)?(?:width|height|depth)|setlength)(?![A-Za-z])/;
/** The longest argument that is searched for formulas. */
const MOST = 30000;
const WITH_NUMBER = /\\(?:[a-zA-Z]*ref|tag|cite[a-z]*)\b/;

const count = (letters) => { const out = new Map(); for (const c of letters) out.set(c, (out.get(c) || 0) + 1); return out; };
const plainLetters = (text) => [...text.normalize('NFKD').toLowerCase()].filter((c) => /^[a-z0-9]$/.test(c));

/** The letters and digits a formula shows; Greek ones and signs have names of their own. */
function shownIn(x, out = []) {
  if (!x || x.number) return out;
  if (x.text !== undefined) out.push(...plainLetters(x.text));
  for (const part of [x.base, x.script, x.low, x.high, x.top, x.bottom, x.degree, x.to, ...(x.kids || []), ...(x.rows || []).flat()]) if (part) shownIn(part, out);
  return out;
}

/** The letters and digits typed in `tex`, and those in the names of its commands. */
function typedIn(tex) {
  let text = tex.replace(LENGTH, ' ');
  for (const [name, n] of Object.entries(SILENT)) if (text.includes(`\\${name}`)) text = text.replace(new RegExp(`\\\\${name}(?![A-Za-z])\\*?(?:\\s*\\[[^\\]]*\\])?${'\\s*\\{(?:[^{}]|\\{[^{}]*\\})*\\}'.repeat(n)}`, 'g'), ' ');
  const names = [];
  text = text.replace(/\\([A-Za-z@]+)/g, (_, name) => { names.push(name); return ' '; });
  return { letters: count(plainLetters(text)), names: count(plainLetters(names.join(''))), hasNumber: WITH_NUMBER.test(tex) };
}

/** Whether what typedIn tells of a text can be what a formula with the letters `shown` was typed as. */
function fits({ letters, names, hasNumber }, shown) {
  const have = count(shown);
  for (const [c, n] of letters) if (n > (have.get(c) || 0)) return false;
  let more = 0;
  for (const [c, n] of have) if (!hasNumber || !/\d/.test(c)) more += Math.max(0, n - (letters.get(c) || 0) - (names.get(c) || 0));
  return more <= 0.1 * shown.length;
}

/** Whether every brace and every environment that begins in `tex` ends in it. */
function isWhole(tex) {
  let depth = 0;
  for (const [t] of tex.matchAll(/\\[^]|[{}]/g)) { if (t === '{') depth++; else if (t === '}' && --depth < 0) return false; }
  return !depth && (tex.match(/\\begin\s*\{/g) || []).length === (tex.match(/\\end\s*\{/g) || []).length;
}

const tidy = (tex) => utf8(tex.replace(/\s+/g, ' ').trim());
/** Without the signs that end a formula. */
const withoutEnd = (tex) => { const t = tex.trimEnd().replace(/(?:\$\$?|\\\)|\\\]|\\end\s*\{[A-Za-z]+\*?\}\s*)$/, ''); return isWhole(t) || !/\}\s*$/.test(t) ? t : t.replace(/\}\s*$/, ''); };

/** The formulas typed in a text, in their order. */
function formulasIn(text) {
  const out = [];
  if (text.length > 2 * MOST) return out;
  for (const m of text.matchAll(/\\\\|\\\$|\$\$((?:\\[^]|[^$\\])*)\$\$|\$((?:\\[^]|[^$\\])+)\$|\\\(([^]*?)\\\)|\\\[([^]*?)\\\]|\\ensuremath\s*\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}|\\begin\s*\{((?:equation|align|gather|multline|eqnarray|math|displaymath)\*?)\}([^]*?)\\end\s*\{\6\}/g)) {
    const tex = m.slice(1, 6).find((x) => x !== undefined) ?? m[7];
    if (tex !== undefined && tex.trim()) out.push(tex);
  }
  return out;
}

class Typed {
  constructor(source) {
    this.source = source;
    this.typed = new Map();
    this.all = source.definitions();
    this.known = new Map([...this.all].filter(([, { body, end }]) => !INNER.test(body + (end || ''))));
  }

  /** The text of the lines `from` to `to` of a file without comments, as long as before. */
  text(file, from, to) {
    return this.source.lines(file).slice(Math.max(0, from), to + 1).map((l) => withoutComment(l || '').padEnd((l || '').length)).join('\n');
  }

  /** A name may be defined more than once, and be another command here. */
  fits(tex, shown) {
    if (!this.typed.has(tex)) this.typed.set(tex, tex.length > MOST || !isWhole(tex) ? [] : [this.source.writeOut(tex, this.known), tex].map(typedIn));
    return this.typed.get(tex).some((x) => fits(x, shown));
  }

  /** A formula of which TeX tells begin and end, or ''. */
  between(from, to, shown) {
    const first = Math.max(0, from.line - 2);
    const text = this.text(from.file, first, to.line);
    const start = text.split('\n').slice(0, from.line - first).reduce((n, l) => n + l.length + 1, 0);
    let i = start + from.column - 1;
    const command = /\\[A-Za-z@]*$/.exec(text.slice(0, i));
    if (command && (/[A-Za-z@]/.test(text[i]) || command[0] === '\\')) i -= command[0].length;
    // \begin{align} and its like: TeX has read their name
    const isNamed = text[i] === '}';
    if (isNamed) i += 1 + (/^\s*(?:\{\d+\}|\[[^\]]*\])/.exec(text.slice(i + 1))?.[0].length || 0);
    i += /^\s*(?:\$\$?|\\\(|\\\[)?/.exec(text.slice(i))[0].length;
    const end = text.length - (text.split('\n').at(-1).length - to.column);
    if (!isNamed && !/(?:\$|\\\(|\\\[|\{)\s*$/.test(text.slice(Math.max(0, i - 200), i))) {
      // \be … \ee, the author's own
      const typed = text[i] === '\\' ? formulasIn(this.source.writeOut(text.slice(i, end), this.known)) : [];
      return typed.length === 1 && this.fits(typed[0], shown) ? typed[0] : '';
    }
    const tex = withoutEnd(text.slice(i, end));
    return this.fits(tex, shown) ? tex : '';
  }

  /** The call that ends at a place, with its arguments, or the environment that does. */
  callAt({ file, line, column }) {
    const text = this.text(file, line - 400, line);
    let at = text.length - (text.split('\n').at(-1).length - column);
    const all = text.slice(0, at);
    const name = /\\end\s*\{([A-Za-z]+\*?)\}?$/.exec(all)?.[1];
    if (name) return all.slice(Math.max(0, all.length - MOST, all.lastIndexOf(`\\begin{${name}}`)));
    const last = at;
    while (at > 0 && last - at < MOST) {
      const end = /[}\]]\s*$/.exec(text.slice(Math.max(0, at - 80), at));
      if (!end) break;
      const [open, close] = end[0][0] === '}' ? ['{', '}'] : ['[', ']'];
      let depth = 0;
      let i = at - end[0].length;
      for (; i >= 0; i--) {
        if (text[i - 1] === '\\' && text[i - 2] !== '\\') continue;
        if (text[i] === close) depth++;
        else if (text[i] === open && !--depth) break;
      }
      if (i < 0) break;
      at = i;
    }
    return text.slice(at - (/\\[A-Za-z@]+\*?\s*$/.exec(text.slice(Math.max(0, at - 80), at))?.[0].length || 0), last);
  }

  /**
   * Which of the formulas typed in `text` each of `list` is, from its first on
   * and from its last back: where both ways do not agree nobody can say.
   */
  inOrder(text, list) {
    const typed = formulasIn(text);
    if (!typed.length || typed.length * list.length > 200000) return [];
    const match = (formulas, tex) => { let j = 0; return formulas.map((x) => { for (let k = j; k < tex.length; k++) if (this.fits(tex[k], x.shown)) { j = k + 1; return tex[k]; } return ''; }); };
    const there = match(list, typed);
    const back = match([...list].reverse(), [...typed].reverse()).reverse();
    return list.map((_, i) => (tidy(there[i]) === tidy(back[i]) ? there[i] : ''));
  }

  /** Sets `source`, their TeX, on formulas whose `typed` tells where TeX was: { from, to, at }, `at` a number that grows. */
  tell(formulas) {
    const apart = new Map();
    for (const x of formulas) {
      const { from, to, at } = x.typed || {};
      if (!from || from.file !== to.file || !this.source.lines(from.file)[from.line]) continue;
      const shown = shownIn(x.tree);
      const isOne = from.line === to.line && from.column === to.column;
      if (from.column && to.column && !isOne) { x.source = tidy(this.between(from, to, shown)); continue; }
      // LuaTeX and XeTeX tell the line alone
      const key = from.column ? `${from.file} ${from.line} ${from.column}` : `${from.file} ${from.line} to ${to.line}`;
      if (!apart.has(key)) apart.set(key, []);
      apart.get(key).push({ x, shown, from, to, at });
    }
    for (const list of apart.values()) {
      const [{ from, to }] = list.sort((a, b) => a.at - b.at);
      const text = from.column ? this.callAt(from) : this.text(from.file, from.line, to.line);
      this.inOrder(text, list).forEach((tex, i) => { list[i].x.source = tidy(tex); });
      // a command of the author's own that holds the formula
      for (const known of [this.known, this.all]) if (list.some(({ x }) => !x.source)) this.inOrder(this.source.writeOut(text, known), list).forEach((tex, i) => { list[i].x.source ||= tidy(tex); });
    }
  }
}

module.exports = { Typed };
