/**
 * Which of the author's commands makes a drawing: \wire for a \tikz in its
 * definition. The drawings a stretch of source makes are listed in order and
 * matched with those TeX made there (build.js); they are never guessed.
 */
const { argumentsFrom, lineCounter, groupTeller, withoutComment } = require('./source.js');

/** Nested commands and boxes looked into, and drawings listed. */
const DEEPEST = 6;
const MOST = 2000;
/** Characters a command may stand for; and those that can be nothing but layout. */
const LONGEST = 20000;
const LONGEST_LAYOUT = 500;

/** What only places a drawing: a command of this and one drawing stands for the drawing. */
const LAYOUT = [
  /\\(?:raisebox|scalebox|rotatebox|hspace|vspace)\*?\s*\{[^{}]*\}(?:\s*\[[^\]]*\])*/g,
  /\\resizebox\*?\s*\{[^{}]*\}\s*\{[^{}]*\}/g,
  /\\(?:m?kern|m?skip|hskip|raise|lower)\s*-?[\d.]*\s*(?:\\[a-z]+|[a-z]{2})/g,
  /\\(?:begin|end)\s*\{(?:gathered|aligned|array|center|minipage)\}(?:\s*\[[^\]]*\])?(?:\s*\{[^{}]*\})?/g,
  /\\(?:[hmv]box|vcenter|math(?:bin|rel|ord|op|open|close|punct|inner)|ensuremath|protect|relax|leavevmode|(?:no)?limits|smash|text|makebox|centering|centerline|noindent|xspace|strut|[rl]lap|(?:display|text|script)style|begingroup|endgroup|bgroup|egroup)(?![A-Za-z])/g,
  /\\[,;:! ]|[\s{}$~]|\[[^\]]*\]/g,
];
const isLayout = (text) => text.length < LONGEST_LAYOUT && !LAYOUT.reduce((s, r) => s.replace(r, ''), text);

/** Where what `\tikz` at `at` draws ends: its options and a group, or up to the semicolon. */
function endOfTikz(text, at) {
  const { to, braces } = argumentsFrom(text, at, 1);
  if (braces.length) return to;
  const end = text.indexOf(';', to);
  return end < 0 ? text.length : end + 1;
}

/** Where the environment whose \begin ends at `at` is over: { inner, to }. */
function restOfEnvironment(text, name, at) {
  const mark = new RegExp(`\\\\(begin|end)\\s*\\{${name.replace(/[*+.]/g, '\\$&')}\\}`, 'g');
  mark.lastIndex = at;
  let depth = 1;
  for (let m = mark.exec(text); m; m = mark.exec(text)) {
    depth += m[1] === 'begin' ? 1 : -1;
    if (!depth) return { inner: text.slice(at, m.index), to: mark.lastIndex };
  }
  return { inner: text.slice(at), to: text.length };
}

class DrawnCalls {
  /** `isDrawing(name)`: whether an environment draws. */
  constructor(source, isDrawing) { Object.assign(this, { source, isDrawing }); }

  /** The boxes the author keeps, by name, as definitions(). */
  boxes() {
    if (this.kept) return this.kept;
    this.kept = new Map();
    for (const file of this.source.own()) {
      const text = this.source.lines(file).map(withoutComment).join('\n');
      const lineAt = lineCounter(text);
      const isInGroup = groupTeller(text);
      for (const m of text.matchAll(/\\(?:savebox|sbox|begin\s*\{lrbox\})\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))|\\setbox\s*\\([A-Za-z@]+)\s*=?\s*\\hbox/g)) {
        const name = m[1] || m[2] || m[3];
        const at = m.index + m[0].length;
        const body = m[0].includes('lrbox') ? restOfEnvironment(text, 'lrbox', at).inner : argumentsFrom(text, at, 1).braces[0];
        const made = { file, line: lineAt(m.index), body, isLocal: isInGroup(m.index), isNew: true };
        made.all = this.kept.get(name)?.all || [];
        made.all.push(made);
        this.kept.set(name, made);
      }
    }
    return this.kept;
  }

  /**
   * The drawings `text` at a place, { file, from, to }, makes, in order; null
   * when nobody can tell what one of its commands stands for there. For each
   * the commands and boxes of the author's that stand for it, the outermost
   * first, as { name, typed, args, file, line, body, isAskable }; none for one
   * that is typed there.
   */
  in(text, place) {
    this.most = MOST;
    this.isUnclear = false;
    const { list } = this.read(text, 0, place);
    return this.isUnclear || this.most <= 0 ? null : list;
  }

  /**
   * The definition in force at a place; undefined when nobody can tell. One in
   * a group holds only there, before one that is no \newcommand another may
   * hold, and of several files the source does not say which is read first.
   */
  inForce({ all }, name, { file, from, to }) {
    const [first] = all;
    if (this.source.redefined.has(name) || all.some((x) => x.isProvided || x.body === undefined)) return undefined;
    if (all.length === 1 && (first.isNew || (first.file !== file && !first.isLocal))) return first;
    if (all.some((x) => x.isLocal || x.file !== file || (x.line >= from && x.line <= to))) return undefined;
    return all.findLast((x) => x.line < from);
  }

  /** Whether a command or a box may draw, whatever it stands for. */
  mayDraw({ all }) { return all.some(({ body }) => body === undefined || this.read(body, 1, null).list.length > 0); }

  /** { list, rest }: as in(), and what of `text` is no drawing. */
  read(text, depth, place) {
    const list = [];
    let rest = '';
    let at = 0;
    if (depth > DEEPEST) return { list, rest: text };
    const { source } = this;
    const known = source.definitions();
    /** What a command, an environment or a box of the author's stands for. */
    const within = (made, by, where = place) => {
      if (made.length > LONGEST) { rest += made; this.most = 0; return; }
      by.isAskable = this.isAskable(by);
      const inner = this.read(made, depth + 1, where);
      if (inner.list.length === 1 && isLayout(inner.rest)) { inner.list[0].unshift(by); rest += inner.rest; } else rest += made;
      list.push(...inner.list);
    };
    /** What stands for a name here; without a place the last one, to see whether it draws. */
    const resolve = (x, name) => {
      const found = place ? this.inForce(x, name, place) : x.body !== undefined && x;
      if (!found && this.mayDraw(x)) this.isUnclear = true;
      return found;
    };
    for (const m of text.matchAll(/\\(?:begin\s*\{([A-Za-z@]+\*?)\}|([A-Za-z@]+))/g)) {
      if (m.index < at || this.most <= 0) continue;
      const after = m.index + m[0].length;
      const cut = (to) => { rest += text.slice(at, m.index); at = to; this.most--; };
      const box = /^(usebox|copy)$/.test(m[2]) && /^\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))/.exec(text.slice(after, after + 80));
      if (m[1] && this.isDrawing(m[1])) {
        cut(restOfEnvironment(text, m[1], after).to);
        list.push([]);
      } else if (m[2] === 'tikz' && !known.has('tikz')) {
        cut(endOfTikz(text, after));
        list.push([]);
      } else if (m[2] === 'mathchoice') {
        // the same in four sizes, of which TeX shows one
        const { to, braces } = argumentsFrom(text, after, 4);
        if (braces.length < 4) continue;
        const sizes = braces.map((size) => this.read(size, depth + 1, place));
        if (new Set(sizes.map((x) => x.list.length)).size > 1) { this.isUnclear = true; continue; }
        cut(to);
        rest += sizes[0].rest;
        list.push(...sizes[0].list);
      } else if (box) {
        const name = box[1] || box[2];
        const filled = this.boxes().get(name);
        if (!filled) continue;
        const kept = resolve(filled, name);
        if (!kept) continue;
        cut(after + box[0].length);
        // its commands meant what they did when it was filled
        within(kept.body, { ...kept, name, typed: name, args: '' }, { file: kept.file, from: kept.line, to: kept.line });
      } else if (known.has(m[1] ? `begin ${m[1]}` : m[2])) {
        const own = resolve(known.get(m[1] ? `begin ${m[1]}` : m[2]), m[1] || m[2]);
        if (!own) continue;
        const { to, options, braces } = own.count ? argumentsFrom(text, after, own.count - (own.first === undefined ? 0 : 1)) : { to: after, options: [], braces: [] };
        const args = own.count ? [...(own.first === undefined ? [] : [options[0] ?? own.first]), ...braces] : [];
        const { inner, to: end } = m[1] ? restOfEnvironment(text, m[1], to) : { inner: '', to };
        cut(end);
        const made = own.body.replace(/#(\d)/g, (_, n) => args[n - 1] ?? '');
        within(m[1] ? `${made}${inner}${own.end || ''}` : made, { ...own, name: m[1] || m[2], typed: m[1] ? `begin{${m[1]}}` : m[2], args: JSON.stringify([...args, inner]) });
      }
    }
    return { list, rest: rest + text.slice(at) };
  }

  /** Whether the author can be asked at a definition: in a file of their own, no class or package, and in a line without another one. */
  isAskable({ file, line }) { return this.isAlone(file, line) && !/\.(sty|cls|clo|def|cfg|ldf|fd|dtx)$/i.test(this.source.files[file] || ''); }

  /** Whether one definition stands in a line: a comment above it is about that. */
  isAlone(file, line) {
    this.definedOn ??= Map.groupBy([...this.source.definitions().values(), ...this.boxes().values()].flatMap((x) => x.all), (x) => `${x.file} ${x.line}`);
    return this.definedOn.get(`${file} ${line}`)?.length === 1;
  }

  /** Whether the name of a command says what it draws: not of one that is handed the drawing, or is called after the package. */
  isName({ name, args }) { return !/tikz|pict|xymat|pgf/i.test(name) && !/\\(?:draw|node|path|fill|filldraw|coordinate|pic|clip|shade|begin|tikz|put|line)(?![A-Za-z])/.test(args ? JSON.parse(args).join(' ') : ''); }

  /** The name of a command as words, where it is one: \Andgate, \CB_copier; '' for \ea or \sq. Capitals within are parted where they surely part words. */
  wordsOf(name) {
    if (name.replace(/[^A-Za-z]/g, '').length < 3 || !/[aeiou]/i.test(name)) return '';
    return name.replace(/[@*_]+/g, ' ').replace(/([a-z])(?=[A-Z])/g, '$1 ')
      .replace(/([A-Z]+)([A-Z])([a-z]{2,})/g, (all, first, last, rest) => (this.source.isWord(rest) && !this.source.isWord(last + rest) ? `${first}${last} ${rest}` : this.source.isWord(last + rest) ? `${first} ${last}${rest}` : all))
      .replace(/\s+/g, ' ').trim();
  }

  /**
   * What the author says of a drawing where its command is defined: among the
   * options of the drawing, else in a comment above a definition; '' for one
   * that only decorates, undefined for nothing.
   */
  describedBy(commands, optionIn) {
    for (const { body } of commands || []) { const said = optionIn(body); if (said !== undefined) return said; }
    for (const { file, line } of commands || []) {
      const said = this.isAlone(file, line) ? this.source.describedAbove({ file, line }, 1) : undefined;
      if (said !== undefined) return said;
    }
    return undefined;
  }
}

module.exports = { DrawnCalls };
