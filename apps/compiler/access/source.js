/** The author's source: the arguments of calls, and LaTeX text as plain text. */
const fs = require('fs');
const path = require('path');
const { placeOf, readAs, unescape, utf8 } = require('./record.js');
const { typedFormula } = require('./typedmath.js');
const { isAbroad, hasWordsAbroad } = require('./glosses.js');
const { weighRest, namesIn, withoutAccents, withoutMarks } = require('./names.js');
const { gathers } = require('./guard.js');
const { formulasIn, withoutFormulas } = require('./formulas.js');

/** Files TeX or a class author wrote, where nobody looks for a paper's own title or captions. */
const GENERATED = /\.(aux|toc|bbl|out|cls|sty|lof|lot)$/;
/** An argument longer than this is a brace that was never closed. */
const MAX_ARGUMENT = 200000;

const ACCENTS = { "'": '\u0301', '`': '\u0300', '^': '\u0302', '"': '\u0308', '~': '\u0303', '=': '\u0304', '.': '\u0307', c: '\u0327', v: '\u030c', u: '\u0306', H: '\u030b', k: '\u0328', r: '\u030a', d: '\u0323', b: '\u0331' };
const LETTERS = { ss: 'ß', o: 'ø', O: 'Ø', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', aa: 'å', AA: 'Å', l: 'ł', L: 'Ł', i: 'ı', j: 'ȷ', textbackslash: '\\', textasciitilde: '~', textasciicircum: '^', textendash: '–', textemdash: '—', LaTeX: 'LaTeX', TeX: 'TeX', dots: '…', ldots: '…', textellipsis: '…' };
/** Commands whose argument is no part of the words around it. */
const ASIDE = /\\(?:thanks|footnote|footnotemark|tnoteref|titlenote|fnref|corref|inst|label|vspace|hspace|textsuperscript)\*?\s*(\[[^\]]*\])?(?=\{)/g;

/** The braced arguments from a place in a text on. */
function groupsAt(text, from, most) {
  const out = [];
  let i = from;
  while (out.length < most) {
    while (text[i] === ' ') i++;
    if (text[i] !== '{') break;
    let depth = 0;
    let to = i;
    for (; to < text.length; to++) {
      if (text[to] === '\\') { to++; continue; }
      if (text[to] === '{') depth++;
      else if (text[to] === '}' && !--depth) break;
    }
    out.push(text.slice(i + 1, to));
    i = to + 1;
  }
  return out;
}

/** LaTeX without what stands aside of its words, as the notes to a title, however deep the braces in it are. */
function withoutAsides(tex) {
  let out = '';
  let at = 0;
  for (const m of tex.matchAll(ASIDE)) {
    if (m.index < at) continue;
    const from = m.index + m[0].length;
    out += `${tex.slice(at, m.index)} `;
    at = from + groupsAt(tex, from, 1)[0].length + 2;
  }
  return out + tex.slice(at);
}

/** Commands that only say how the text looks. */
const LOOK = /\\(?:strut|lstinline|mbox|hbox|underline|uline|textup|textsl|textmd|texttt|textbf|textit|emph|text|mathbf|mathrm|textsc|textsf|bf|it|Large|LARGE|large|huge|Huge|bfseries|normalfont|protect|relax|par|newline|centering|boldmath|unboldmath|small|normalsize|sffamily|rmfamily|xspace)(?![A-Za-z])\s*/g;

/** LaTeX text without its commands, as far as they are known; unknown ones stay. */
function plain(tex) {
  // signs that must outlive the removal of braces and ties
  const kept = [];
  const keep = (s) => { kept.push(s); return String.fromCharCode(0xe000 + kept.length - 1); };
  return withoutAsides(tex)
    .replace(/\\(?:textcolor|color|colorbox|fcolorbox\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\})\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}/g, ' ')
    .replace(/\\\\(\[[^\]]*\])?/g, ' ')
    .replace(/\\([{}])/g, (_, c) => keep(c))
    .replace(/\\[,:;> ]/g, ' ')
    .replace(/\\[-!/]/g, '')
    .replace(/\\xspace(?![A-Za-z])\s*(?=[\p{P}])(?!\p{Ps})/gu, '')
    .replace(/\\(?:(['`^"~=.])\s*|([cvuHkrdb])(?:\s+|(?=\{)))(?:\{\s*\\?([A-Za-z])\s*\}|\\?([A-Za-z]))/g, (_, sign, word, a, b) => `${a || b}${ACCENTS[sign || word]}`.normalize('NFC'))
    .replace(/\\(ss|o|O|ae|AE|oe|OE|aa|AA|l|L|i|j|textbackslash|textasciitilde|textasciicircum|textendash|textemdash|LaTeX|TeX|dots|ldots|textellipsis)(?![A-Za-z])(?:\{\}|\s+)?/g, (_, w) => (LETTERS[w].length > 1 ? LETTERS[w] : keep(LETTERS[w])))
    .replace(LOOK, ' ')
    .replace(/\\([&%#_$])/g, '$1')
    .replace(/---/g, '—')
    .replace(/--/g, '–')
    .replace(/``|''/g, '"')
    .replace(/[{}]/g, '')
    .replace(/~/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[\ue000-\uf8ff]/g, (c) => kept[c.charCodeAt(0) - 0xe000] ?? '')
    .trim();
}

/** Letters and digits only, in lower case: what two spellings of the same words share. */
const letters = (s) => s.normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

/** What begins a caption typed by hand. */
const CAPTION_WORDS = /^(fig|table|tab\b|abb|algorithm|listing|scheme|extended data)[\p{L}.]*\s*(?:[\w.]*\d|[ivxl]+\b)/iu;

/** What begins and ends a group or a condition. */
const GROUPS = /\\newif\s*\\if[A-Za-z@]+|\\(if(?!f(?![A-Za-z@])|thenelse)[A-Za-z@]*|fi|begin(?:group)?|end(?:group)?|[be]group)(?![A-Za-z@])(?:\s*\{([^{}]*)\})?|\\[^A-Za-z]|[{}]/g;
/** Tells for places in a text, asked for one after the other, whether they stand in a group, an environment or a condition. */
function groupTeller(text) {
  const marks = text.matchAll(GROUPS);
  let depth = 0;
  let next = marks.next();
  return (to) => {
    for (; !next.done && next.value.index < to; next = marks.next()) {
      const [sign, name = sign, environment] = next.value;
      if (environment === 'document' || sign.startsWith('\\newif')) continue;
      if (/^(if.*|begin|begingroup|bgroup|\{)$/.test(name)) depth++;
      else if (/^(fi|end|endgroup|egroup|\})$/.test(name)) depth--;
    }
    return depth !== 0;
  };
}

/** Tells the line of places in a text, asked for one after the other. */
function lineCounter(text) {
  let line = 0;
  let at = 0;
  return (to) => { for (let i = text.indexOf('\n', at); i >= 0 && i < to; i = text.indexOf('\n', at)) { line++; at = i + 1; } return line; };
}

/** The environments of a display. */
const DISPLAYS = 'equation|align|gather|multline|eqnarray|displaymath|math|flalign|alignat';
/** An \xygraph longer than this is none that ends. */
const LONGEST_XY = 20000;
/** More blanks than this in a row are as many to every pattern, each of which would try them all. */
const MOST_BLANKS = 100;
/** A line without its comment, each blank in its place. */
const uncommented = (line) => (line.includes('%') ? line.replace(/(^|[^\\])%.*/, '$1') : line);
const withoutComment = (line) => {
  const text = uncommented(line);
  return text.length > MOST_BLANKS ? text.replace(LONG_BLANKS, (run) => run.slice(0, MOST_BLANKS)) : text;
};
const LONG_BLANKS = new RegExp(`(?<!\\s)\\s{${MOST_BLANKS + 1},}`, 'g');

/** Whether a run of 600 letters made of one part of 2 to 12 may be in a line: it would hold one of these places, and the letters there come again at once. */
function mayRepeat(line) {
  for (let i = 0; i < line.length; i += 300) {
    const own = line.slice(i, i + 24);
    for (let n = 2; n <= 12; n++) if (line.startsWith(own, i + n)) return true;
  }
  return false;
}

/**
 * A line of a file without what no author types: the same sign, or the same few,
 * hundreds of times in a row, and words of more letters than a page has. The
 * patterns for what authors do type would try each of them with each other. The
 * places behind such a run are no longer those TeX counts; nothing is there.
 */
const LONG_LINE = 1000;
function tamed(line) {
  if (line.length < LONG_LINE) return line;
  const short = line
    .replace(/(\S)\1{500,}/g, (run) => run.slice(0, 500))
    .replace(/(?<!\s)\s{1000,}/g, (run) => run.slice(0, 1000))
    .replace(/(?<![A-Za-z\x80-\xff])[A-Za-z\x80-\xff]{2000,}/g, (run) => run.slice(0, 2000))
    .replace(/(?<!\d)\d{1000,}/g, (run) => run.slice(0, 1000));
  return !mayRepeat(short) ? short : short.replace(/(.{2,12}?)\1{300,}/g, (run, part) => (run.length > 3000 ? run.slice(0, 3000 - (3000 % part.length)) : run));
}

/**
 * The arguments in an event's text (`H2 *{Results}`), or null when it has none.
 */
function argumentsInText(text) {
  const s = text.replace(/^\S+\s*/, '');
  const out = { braces: [], brackets: [] };
  for (let i = s[0] === '*' ? 1 : 0; i < s.length;) {
    if (s[i] === ' ') { i++; continue; }
    const square = s[i] === '[';
    if (!square && s[i] !== '{') {
      if (!out.braces.length && !out.brackets.length) break;
      out.braces.push(s[i++]); // an argument of one character without braces
      continue;
    }
    let depth = 0;
    let j = i;
    for (; j < s.length; j++) {
      if (s[j] === '\\' && !/[a-z@]/i.test(s[j + 1] || '')) { j++; continue; }
      if (s[j] === '{' || (square && s[j] === '[' && !depth)) depth++;
      else if (s[j] === '}' || (square && s[j] === ']' && depth === 1)) { if (!--depth) break; }
    }
    (square ? out.brackets : out.braces).push(unescape(s.slice(i + 1, j)));
    i = j + 1;
  }
  return out.braces.length || out.brackets.length ? out : null;
}

/** Where a part of a figure begins and ends. */
const PART_BEGINS = /\\begin\s*\{(?:sub(?:figure|table)|minipage|subcaptionblock)\*?\}/g;
const PART_ENDS = /\\end\s*\{(?:sub(?:figure|table)|minipage|subcaptionblock)\*?\}/g;
/** What a \Description may be about, and itself. */
const DESCRIBED = /\\(?:(Description)(?![A-Za-z])|(includegraphics|includesvg|begin\s*\{(?:tikzpicture|picture|axis)\})|begin\s*\{(?:tabular[xy*]?|tblr|longtable|NiceTabular)\})/g;
/** Signs in a description whose names say less than they do; the names of others are words. */
const SIGNS = { times: '×', cdot: '·', pm: '±', approx: '≈', sim: '∼', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', to: '→', rightarrow: '→', infty: '∞' };

/**
 * `file` when it is there and lies in `dir`, else null. A document chooses the
 * names, and a link in its folder may lead out of it: the real path counts.
 */
function within(dir, file) {
  if (!file.startsWith(dir + path.sep)) return null;
  try { return fs.realpathSync(file).startsWith(fs.realpathSync(dir) + path.sep) ? file : null; } catch { return null; }
}

/** At most so many answers of an author are read. */
const MOST_ANSWERS = 5000;
/** How many lines of a table are looked through for the author's comment. */
const MOST_ROWS = 500;

/** Ways to give a command a meaning that definitions() does not read. */
const REDEFINED = /\\(?:let|futurelet)\s*\\([A-Za-z@]+)|\\(?:New|Renew|Provide|Declare)(?:Expandable)?DocumentCommand\s*(?:\{\s*)?\\([A-Za-z@]+)/g;
/** Six small letters and more, a quarter of them vowels and not in the order of the alphabet, as softmax: nobody multiplies so many, but the text need not have the word. */
function isLikeAWord(word) {
  const rises = [...word].filter((c, i) => i && c.charCodeAt() - word.charCodeAt(i - 1) === 1).length;
  return /^[a-z]{6,}$/.test(word) && word.match(/[aeiouy]/g)?.length >= word.length / 4 && new Set(word).size > 3 && rises < word.length / 3;
}

/** Words of three letters that stand below a letter, θ_{old} and I_{src}. */
const NAMES_OF_THINGS = /^(src|dst|tgt|ref|img|obs|env|est|avg|pos|neg|enc|dec|emb|cls|seg|val|idx|len|num|tok|ctx)$/;
const SHORT_NAMES = /^(old|new|off|out|cut|src|dst|tgt|ref|img|obs|env|est|avg|pos|neg|gen|enc|dec|emb|rec|reg|cls|seg|det|adv|cur|pre|acc|val)$/;
/** The usual short names an index spells even when the paper's prose never writes them out: max, opt, eff and their like. in/out count only inside \text or \mathrm. */
const INDEX_WORDS = /^(fix|thr|cpl|cutoff|max|min|opt|ref|eff|tot|avg|loc|obs|pred|init|train|test|src|tgt|net|app|ext|crit|total|norm|mean|exp|err|const|best|new|old|next|prev|last|start|stop|end|true|low|high|full|pot|rad|rot|vib|mag|grav)$/;

/** What \def makes of single bytes, \def<8E>{\'e}, in a text from before UTF-8 that names no encoding: Map from the byte's character to its letter. */
const MARKS = { "'": '\u0301', '`': '\u0300', '^': '\u0302', '"': '\u0308', '~': '\u0303', c: '\u0327', '=': '\u0304', '.': '\u0307', v: '\u030c', u: '\u0306', H: '\u030b', r: '\u030a', k: '\u0328' };
const WHOLE = { oe: 'œ', OE: 'Œ', ae: 'æ', AE: 'Æ', ss: 'ß', o: 'ø', O: 'Ø', l: 'ł', L: 'Ł', aa: 'å', AA: 'Å' };
/** Where a line ends for TeX: also at a lone CR, which some editors leave within a file of other lines. */
const LINE_END = /\r\n?|\n/;

const lettersOfBytes = (typed) => new Map([...typed.matchAll(/\\def\s*([\x80-\xff])\s*\{\s*\\(?:(['`^"~=.]|[cvuHrk](?![A-Za-z]))\s*(?:\{\s*)?(\\?[A-Za-z])\s*\}?|(oe|OE|ae|AE|ss|aa|AA|[oOlL])(?![A-Za-z])\s*)\s*(?:\{\})?\}/g)]
  .map(([, byte, mark, letter, whole]) => [byte, whole ? WHOLE[whole] : (letter.replace('\\', '') + MARKS[mark]).normalize('NFC')]));

class Source {
  /** `dir`: the project; `rootFile`: the main file in it; `files`: the record's, whose paths count from `runIn`, the folder TeX ran in. */
  constructor(dir, rootFile, files, runIn = path.dirname(rootFile)) {
    this.dir = path.resolve(dir);
    this.base = path.resolve(dir, runIn);
    this.home = path.resolve(dir, path.dirname(rootFile));
    this.files = files;
    this.root = files.findIndex((f) => f && path.resolve(this.base, f) === path.resolve(dir, rootFile));
    this.texts = [];
    const typed = this.root > 0 ? this.lines(this.root).map(withoutComment).join('\n') : '';
    const [, options, chosen] = /\\(?:usepackage|RequirePackage)\s*\[([^\]]*)\]\s*\{inputen[cx]\}|\\inputencoding\s*\{([\w-]+)\}/.exec(typed) || [];
    readAs((options || chosen || '').split(',').at(-1).trim(), lettersOfBytes(typed));
  }

  /** The names of the environments for code that the document defines for itself: Set. */
  codeEnvironments() {
    const DEFINED = /\\(?:DefineVerbatimEnvironment|lstnewenvironment|newminted\s*\[(\w+)\])\s*\{([A-Za-z]+\*?)\}/g;
    const OWN = /\\(?:re)?newenvironment\*?\s*\{([A-Za-z]+\*?)\}\s*(?:\[[^\]]*\]\s*)*(?=\{)/g;
    this.code ??= new Set(this.own().flatMap((file) => {
      const text = this.bare(file);
      // \begin{verbatim} cannot be typed in a definition, but \verbatim can
      const own = [...text.matchAll(OWN)].filter((m) => /\\(?:[BL]?[Vv]erbatim|alltt|lstlisting)(?![A-Za-z@])/.test(argumentsFrom(text, m.index + m[0].length, 1).braces[0] || ''));
      return [...[...text.matchAll(DEFINED)].map((m) => m[1] || m[2]), ...own.map((m) => m[1])];
    }).concat(this.uses('moreverb') ? ['listing', 'listingcont'] : [], this.uses('spverbatim') ? ['spverbatim'] : []));
    return this.code;
  }

  /** Whether TeX moves the listing or the box of tcolorbox that begins at an event to another place: `float` among its options, or among those its environment was made with. */
  isBoxAfloat({ event, text: name }) {
    const HAS = /(?:^|[,{])\s*float\*?\s*(?:[=,}]|$)/;
    this.boxesAfloat ??= new Set(!this.uses('tcolorbox') ? [] : this.own().flatMap((file) => {
      const text = this.bare(file);
      return [...text.matchAll(/\\(?:(?:re)?newtcolorbox|(?:New|Renew|Provide|Declare)TColorBox)\s*(?:\[[^\]]*\]\s*)?\{([A-Za-z]+\*?)\}/g)]
        .filter((m) => HAS.test(argumentsFrom(text, m.index + m[0].length, 2).braces.at(-1) || '')).map((m) => m[1]);
    }));
    return this.boxesAfloat.has(name) || ((this.uses('tcolorbox') || name === 'lstlisting') && (this.argumentsOf(event, 0)?.brackets || []).some((b) => HAS.test(b)));
  }

  /** Whether a \verbatiminput or \VerbatimInput, or a command of the author's own with one in it, ends at a character's place. */
  endsWithFile({ file, line, place }) {
    const column = place - placeOf(line, 0);
    // with LuaTeX what begins no paragraph has the place of what ended before it, where the call is not yet: no letter is of an empty line
    if (!column) for (let i = 0; i < 3 && this.lines(file)[line] !== undefined && !this.lines(file)[line].trim(); i++) line++;
    // LuaTeX tells the line alone: the call is the last in it
    const typed = this.before({ file, line, column: column ? column + 1 : (this.lines(file)[line] || '').replace(/[^}]*$/, '').length }, 400);
    // a box that may break sets what it holds at its end
    const before = typed.replace(/\\end\s*\{tcolorbox\}\s*$/, '');
    const [, ended] = /\\end\s*\{([^{}]+)\}\s*$/.exec(before) || [];
    if (/\\VerbatimInsertBuffer\s*(?:(\[[^\]]*\])\s*)?$/.test(before)) return true;
    if (ended) return ended === 'tcblisting' || this.own().some((file) => this.lines(file).some((l) => /TCBListing|\\newtcblisting/.test(l) && l.includes(`{${ended}}`)) || /\\verbatiminput/.test(this.lines(file).join('\n').split(`environment{${ended}}`)[1]?.slice(0, 800).split(/\\newenvironment|\\begin\{document/)[0]));
    const [, name] = /\\([A-Za-z@]+)\*?\s*(?:\[[^\]]*\]\s*)*(?:\{[^{}]*\}\s*)*\{[^{}]*\}[}\s]*$/.exec(before) || [];
    if (!name) return false;
    // fancyvrb sets again what it has kept, and makes commands of the author's own
    this.readers ??= new Set(this.own().flatMap((file) => [...this.bare(file).matchAll(/\\CustomVerbatimCommand\s*\{?\\([A-Za-z@]+)\}?\s*\{[BL]?VerbatimInput\}/g)].map((m) => m[1])));
    return this.readers.has(name) || /^([BL]?[Vv]erbatim[iI]nput|[BL]?UseVerbatim)$/.test(name) || /\\([BL]?[Vv]erbatim[iI]nput|[BL]?UseVerbatim)(?![A-Za-z])/.test(this.bodyOf(name));
  }

  /** Whether a character was typed in a BVerbatim. */
  isInBox({ file, line }) {
    const lines = this.own().includes(file) ? this.lines(file) : [];
    for (let i = line - 1; i >= Math.max(0, line - 200); i--) {
      if (/\\end\s*\{BVerbatim\*?\}/.test(lines[i]) && i < line - 1) return false;
      if (/\\begin\s*\{BVerbatim\*?\}/.test(lines[i])) return true;
    }
    return false;
  }

  /** The endings of the files in which the author's own lists of things are kept: \newlistof{recipe}{rec}{Recipes}. */
  listFiles() {
    if (!this.lists) {
      this.lists = new Set();
      for (const file of this.own()) for (const [, , a, b] of this.bare(file).matchAll(/\\(newlistof(?:\s*\[[^\]]*\])?\s*\{[^{}]*\}\s*\{([^{}]+)\}|@starttoc\s*\{([^{}]+)\})/g)) this.lists.add((a || b).trim());
    }
    return this.lists;
  }

  /** Whether a package or class is there: by the files TeX has read, or as the author asks for it. */
  uses(name) {
    this.used ??= new Map();
    if (!this.used.has(name)) {
      this.asked ??= this.own().flatMap((file) => [...this.bare(file).matchAll(/\\(?:usepackage|RequirePackage|documentclass|LoadClass)\s*(?:\[[^\]]{0,9999}\]\s*)?\{([^{}]*)\}/g)].map((m) => m[1]));
      const own = new RegExp(`(?<![A-Za-z-])${name}(?![A-Za-z\\d-])`);
      this.used.set(name, this.files.some((f) => new RegExp(`(^|/)${name}\\.(sty|cls)$`).test(f || '')) || this.asked.some((names) => own.test(names)));
    }
    return this.used.get(name);
  }

  /** The words of the text outside formulas, in small letters, with how often each is there: Map. */
  words() {
    if (this.prose) return this.prose;
    this.prose = new Map();
    // \be … \ee, which many define for an equation
    const MATH = '(?:equation|align|gather|multline|eqnarray|displaymath|math|flalign|alignat)\\*?\\}';
    const calls = (what) => [...this.definitions()].filter(([name, { body }]) => /^[A-Za-z]+$/.test(name) && new RegExp(`^\\s*\\\\${what}\\s*\\{${MATH}`).test(body || '')).map(([name]) => name).join('|');
    const [begins, ends] = [calls('begin'), calls('end')];
    const isCalled = begins && ends ? new RegExp(`\\\\(?:${begins})(?![A-Za-z]).*?\\\\(?:${ends})(?![A-Za-z])`, 'gs') : null;
    for (const file of this.own()) {
      // Schlüssel and Schl\"ussel are one word, kept by its letters without their accents
      const text = withoutFormulas(withoutFormulas(withoutMarks(withoutAccents(utf8(this.bare(file)))).replace(isCalled || /(?!)/, ' '), () => ' ', { names: `${DISPLAYS}|tikzpicture`, isOnlyNames: true }), () => ' ')
        .replace(/\\(?:[a-zA-Z]*(?:ref|cite)[a-zA-Z]*|label|input|include|includegraphics|usepackage|begin|end)\*?\s*(?:\[[^\]]*\]\s*)*\{[^{}]*\}|\\[A-Za-z@]+/g, ' ');
      for (const [word] of text.matchAll(/[A-Za-z]{3,}/g)) { const w = word.toLowerCase(); this.prose.set(w, (this.prose.get(w) || 0) + 1); }
    }
    this.inOrder = [...this.prose.keys()].sort();
    return this.prose;
  }

  /** What is typed in the formulas of the paper and, unless `isAll` is false, in its definitions, one after the other. */
  * partsInFormulas(isAll = true, isOfText = false) {
    // a formula ends with its paragraph: one $ too few, as behind a % the author forgot to escape, must not turn the rest of the paper inside out
    // `isOfText`: without the sources a paper names
    for (const file of this.own()) {
      if (isOfText && /\.bbl$/i.test(this.files[file] || '')) continue;
      const text = isOfText ? this.bare(file).replace(/\\begin\s*\{thebibliography\}.*/s, '') : this.bare(file);
      for (const [from, to] of formulasIn(text, { names: DISPLAYS, isInParagraph: true })) yield text.slice(from, to);
    }
    if (isAll) for (const { body, end = '' } of this.definitions().values()) { yield body; yield end; }
  }

  /** Whether the paper asks for the fonts of pdfTeX, by [T1]{fontenc} or [T1]{polski}. */
  asksForT1() { return this.own().some((file) => this.lines(file).some((line) => /\\usepackage\s*\[(?=[^\]]{0,999}\b(?:T1|T2A|OT4|QX)\b)[^\]]{0,9999}\]\s*\{(?:fontenc|polski)\}/.test(withoutComment(line)))); }

  /** Whether the paper draws with package axodraw, which writes PostScript. */
  usesAxodraw() {
    const DRAWS = /\\(?:Line|ArrowLine|DashLine|DashArrowLine|Vertex|Photon|Gluon|ArrowArc|CArc|BCirc|GCirc)\s*\(/;
    return this.uses('axodraw') && this.own().some((file) => /\.(?:tex|ltx|latex)$/i.test(this.files[file] || '') && this.lines(file).some((line) => DRAWS.test(withoutComment(line))));
  }

  /** The names the paper sets both in bold and in an upright face, \\mathbf{GL} and \\operatorname{GL}: they are two things. */
  namesInBold() {
    if (this.inBold) return this.inBold;
    const text = [...this.partsInFormulas(), ...this.own().map((file) => (this.bare(file).match(/\\DeclareMathOperator\*?\s*(?:\{\s*)?\\[A-Za-z]+\s*(?:\}\s*)?\{[^{}]*\}/g) || []).join('\n'))].join('\n');
    const named = (calls) => new Set([...text.matchAll(new RegExp(`\\\\(?:${calls})\\s*\\{\\s*([A-Za-z]{2,})\\s*\\}`, 'g'))].map((m) => m[1]));
    const plain = named('operatorname\\*?|mathrm|text|textrm|textup|DeclareMathOperator\\*?\\s*(?:\\{\\s*)?\\\\[A-Za-z]+\\s*\\}?');
    this.inBold = new Set([...named('mathbf|textbf|bm|boldsymbol|pmb')].filter((name) => plain.has(name)));
    return this.inBold;
  }

  /**
   * The decimals typed with a comma and no braces, 14,2135: far more than with
   * a point, and three, or fewer of which one can be nothing else. The pairs
   * in brackets are lists, and so are the values of a counter, i=1,2.
   */
  decimals() {
    const parts = [...this.partsInFormulas(false)].join('\n').replace(/[([{]\s*-?\d+(?:,\d+)+\s*(?:\\(?:right|[bB]igg?r?)\s*)?\\?[)\]}]/g, ' ').replace(/_\s*\{[^{}]*\}/g, ' ');
    // {2p-1,2q-1} in a paper that has 2q by itself: a list, whose second part begins with a factor
    const factors = new Set([...parts.matchAll(/(?<![\d.,])(\d+)\s*([A-Za-z]|\\[A-Za-z]+)/g)].map((m) => m[1] + m[2]));
    const isFactor = ({ 0: number, index }) => { const behind = /^\s*([A-Za-z]|\\[A-Za-z]+)/.exec(parts.slice(index + number.length, index + number.length + 40)); return !!behind && factors.has(number.split(',')[1] + behind[1]); };
    const found = [...parts.matchAll(/(?<![\d,.}]|(?<![A-Za-z])[i-nrs]\s*(?:=|\\neq?)\s*)\d+,\d+(?![\d.]|\s*,\s*\d|,\S)/g)].filter((m) => !isFactor(m));
    // 6,62 and 0,05, a number with its power of ten or its error, and one that is all of the formula but its sign
    const isSure = ({ 0: number, index }) => /^(?:0,\d\d+|\d,\d*[1-9])$/.test(number) && number.length > 3
      || /^\s*(?:(?:\\,|~)\s*)?(?:\\times|\\cdot|\\pm|\\%)/.test(parts.slice(index + number.length))
      || (/(?:^|\n)\$?\s*(?:[-+]|\\pm|\\approx|\\sim)\s*$/.test(parts.slice(0, index)) && /^\s*\$?(?:\n|$)/.test(parts.slice(index + number.length)));
    const isEnough = found.length > 2 || found.some(isSure);
    const measured = [...this.measured()].map((name) => name.slice(2));
    // 0,9 and 0,989 beside one or two 0.9: no thousands begin with 0
    const points = (parts.match(/(?<![\d.])\d+\.\d/g) || []).length;
    const sure = found.filter(([number]) => number.startsWith('0,')).length;
    return new Set(isEnough && (found.length > 3 * points || (sure > 1 && sure >= points)) ? [...found.map((m) => m[0]), ...measured] : measured);
  }

  /**
   * Whether the comma of a number is said: the paper types it for the decimal
   * point, 0{,}084 or 2{,}5, and hardly ever 0.5 or 1{,}250{,}000. Of 6{,}711
   * in a paper that shows neither nobody knows, and the comma is right for both.
   */
  hasDecimalComma() {
    const parts = [...this.partsInFormulas(false)].join('\n').replace(/(?<=\d),\s*\\!\s*(?=\d)/g, '{,}');
    const count = (is) => (parts.match(is) || []).length;
    const commas = count(/(?<![\d,.}])(?:0\{,\}\d|\d+\{,\}\d{1,2}(?!\d|\{,\}))/g);
    if (commas > 0 && 10 * count(/(?<![\d.])0\.\d|\d\{,\}\d{3}\{,\}\d{3}/g) <= commas) return true;
    const thousands = count(/\d\{?,\}?\d{3}\{?,\}?\d{3}(?!\d)|\d\{?,\}?000(?!\d)/g);
    return !thousands && (commas > 0 || this.printsPointsAsCommas() || !count(/(?<![\d.])(?:0\.\d|\d+\.(?:\d{1,2}|\d{4,})(?![\d.]))/g));
  }

  /** Whether the points of numbers in formulas are printed as commas, as babel does in Spanish but for Mexico and where it is told not to. */
  printsPointsAsCommas() {
    const text = this.own().map((file) => this.bare(file)).join('\n');
    return /\\(?:usepackage|documentclass|RequirePackage)\s*\[[^\]]*\bspanish\b/.test(text) && !/\bmexico\b|\bes-(?:nodecimaldot|minimal)\b|\\decimalpoint\b|\\spanishdecimal\s*\{\s*\./.test(text);
  }

  /** The runs of letters typed in any formula or definition of the paper: all that is known of a formula in an argument, whose place TeX gives as the argument's end. */
  wordsInFormulas() {
    if (this.inFormulas) return this.inFormulas;
    const found = new Set();
    for (const part of this.partsInFormulas()) for (const [word] of part.replace(/\\[A-Za-z@]+/g, ' ').matchAll(/[A-Za-z]{3,}/g)) found.add(word);
    this.inFormulas = [...found];
    return this.inFormulas;
  }

  /** The runs of letters in formulas and diagrams: TeX sets the labels of arrows when all cells are read, and does not tell where each was typed. */
  wordsInDiagrams() { return (this.inDiagrams ??= [...new Set([...this.wordsInFormulas(), ...this.runsInDiagrams().filter((word) => word.length > 2 || this.isWord(word))])]); }

  /** The runs of letters in the diagrams alone. */
  runsInDiagrams() {
    if (this.runsDrawn) return this.runsDrawn;
    const found = new Set();
    for (const file of this.own()) for (const [diagram] of this.plainLines(file).join('\n').matchAll(/\\begin\s*\{(tikzcd|CD)\}.*?\\end\s*\{\1\}|\\xymatrix(?![A-Za-z]).*?(?:\$|\\\]|\\end\s*\{(?:equation|align|gather|displaymath|center))/gs)) for (const [word] of diagram.replace(/\\[A-Za-z@]+/g, ' ').matchAll(/(?<![A-Za-z])[A-Za-z]{2,}(?![A-Za-z])/g)) found.add(word);
    this.runsDrawn = [...found];
    return this.runsDrawn;
  }

  /**
   * Letters with an index above them, "Y n", as a row (Y^n)_n in the source
   * shows. x, z, t and their like have powers in such rows.
   */
  indexed() {
    const ROW = /(?:\\\{|\()\s*(?:\\(?:math(?:bf|cal|scr|sf)|bm|boldsymbol|bar|tilde|hat|widetilde|widehat|overline)\s*(?:\{\s*)?)?([A-Za-z])\s*(?:\}\s*)?(?:_(?:\{[^{}]{1,12}\}|[^\s{}]))?\s*\^\{?\s*([a-zA-Z])\s*(?:\}\s*)?(?:_(?:\{[^{}]{1,12}\}|[^\s{}]))?\s*(?:(?:\([^()]{1,20}\))\s*)?(?:\\right\s*)?(?:\\\}|\))\s*_\s*(?:\{\s*)?\2(?![A-Za-z])/g;
    return new Set(this.own().flatMap((file) => [...this.lines(file).map(withoutComment).join(' ').replace(/\s+/g, ' ').matchAll(ROW)]).filter(([, letter]) => !/[qrtxz]/.test(letter)).map(([, letter, index]) => `${letter} ${index}`));
  }

  /** Whether a number with decimals has a raised 1 somewhere, which is the mark of a note: 0.0088^{1}. */
  /** Whether the author has the command \name anywhere. */
  types(name) { return ((this.typed ??= new Map()).has(name) ? this.typed : this.typed.set(name, this.own().some((file) => this.lines(file).some((line) => new RegExp(`\\\\${name}(?![A-Za-z])`).test(withoutComment(line)))))).get(name); }

  hasNotedNumbers() { return this.own().some((file) => this.lines(file).some((line) => /\d\.\d+\s*\^\s*(?:1(?!\d)|\{\s*1\s*\})/.test(withoutComment(line)))); }

  /** The letters typed before a pair of arguments somewhere in a formula, sim(u, v): a product has no pair behind it. */
  namesOfFunctions() {
    if (this.functions) return this.functions;
    this.functions = new Set();
    const SCRIPTS = '(?:\\s*[_^]\\s*(?:\\{(?:[^{}]|\\{[^{}]*\\})*\\}|\\\\[A-Za-z]+|[^\\s\\\\{}]))*';
    const CALL = new RegExp(`(?<![A-Za-z\\\\])([A-Za-z]{3,})${SCRIPTS}\\s*(?:\\\\(?:left|[bB]igg?l?)\\s*)?\\(`, 'g');
    // del(h) beside add(h), again and again with one argument
    const calls = new Map();
    for (const part of this.partsInFormulas()) {
      for (const m of part.matchAll(CALL)) {
        if (/^(?=.*[aeiou])(?=.*[^aeiou])[a-z]{3,}$/.test(m[1]) && calls.set(m[1], (calls.get(m[1]) || 0) + 1).get(m[1]) > 3) this.functions.add(m[1]);
        let depth = 1;
        const end = Math.min(part.length, m.index + m[0].length + 400);
        for (let i = m.index + m[0].length; i < end && depth > 0; i++) {
          if ('([{'.includes(part[i])) depth++;
          else if (')]}'.includes(part[i])) depth--;
          else if (part[i] === ',' && depth === 1) { if (!/^[a-z][A-Z]+$/.test(m[1]) && !(/^[A-Z][a-z][A-Z]$/.test(m[1]) && !this.words().has(m[1].toLowerCase()))) this.functions.add(m[1]); break; }
        }
      }
    }
    return this.functions;
  }

  /**
   * Letters below or above something that are a word, though the text does not
   * have them: they stand in \\text elsewhere, or other indices of the same
   * letter are words, as imp in R_{imp} beside R_{total} and R_{cost},
   * and are not all indices elsewhere, as those of R_{ikl} beside x_{ik} and x_l;
   * or a word of the text begins with them.
   */
  wordsInIndices() {
    if (this.indices) return this.indices;
    this.indices = new Set();
    const parts = [...this.partsInFormulas()].join('\n');
    // a name set upright, split where a comma, hyphen or slash joins two: \mathrm{mode,NoTT} is "mode" then "NoTT", \text{in,out} is "in" then "out"
    for (const [, body] of parts.matchAll(/\\(?:text|textrm|textnormal|mathrm|mathit|mathsf|mbox|operatorname)\*?\s*\{\s*([^{}]*?)\s*\}/g)) for (const piece of body.split(/[,\u2010-\u2015/-]/)) { const w = piece.trim(); if (/^[A-Za-z]{3,}$/.test(w) || /^(in|out)$/.test(w)) this.indices.add(w); }
    // \underbrace{…}_{inner-part}: nobody takes one product of three letters from another below a sign
    for (const [, body] of parts.matchAll(/[_^]\s*\{\s*([A-Za-z]{3,}(?:\s*-{1,2}\s*[A-Za-z]{3,})+)\s*\}/g)) for (const w of body.split(/[\s-]+/)) if (/[aeiouy]/i.test(w)) this.indices.add(w);
    // a threshold, K_{th} beside K_{\rm th}; above a letter it is an ordinal
    if (/_\s*(?:\{\s*)?(?:\\rm\s+|\\(?:text|textrm|mathrm)\s*\{\s*)th\s*\}/.test(parts)) this.indices.add('th');
    // Q_{th} beside Q_{seen}, of what theory says, a threshold or heat; no h at the time t
    if (!['t', 'h'].every((c) => new RegExp(`(?:\\$|\\\\\\()\\s*${c}\\s*(?:\\$|\\\\\\)|[=,<])`).test(parts)) && [...this.words().keys()].some((w) => /^(?:theor|teor|thresh|therm|term)/.test(w) && w.length > 5) && /(?<![A-Za-z\\])([A-Za-z])\s*_\s*\{\s*(?:\\(?:rm|text|mathrm)\s*(?:\{\s*)?)?[a-z]{3,}[\s}]*\}[^]*(?<![A-Za-z\\])\1\s*_\s*\{\s*th\s*\}|(?<![A-Za-z\\])([A-Za-z])\s*_\s*\{\s*th\s*\}[^]*(?<![A-Za-z\\])\2\s*_\s*\{\s*(?:\\(?:rm|text|mathrm)\s*(?:\{\s*)?)?[a-z]{3,}[\s}]*\}/.test(parts)) this.indices.add('th');
    // an index that spells a word of the paper, the start of one, or a usual short name: S_{opt}, b_{mode}, c_{loc}, even when o, p, t count other things in the same paper
    const typed = new Set([...parts.matchAll(/[_^]\s*\{\s*([A-Za-z]{3,})\s*\}/g)].map((m) => m[1]));
    // Ω_{ide} beside Ω_{idk} and Ω_{kde} is not the start of "identity": all but one of the same letters stand in another index, which is none itself as the int of E_{int} beside E_{kin}; the k and i of e^{ikx} are factors
    const places = new Set([...parts.matchAll(/[_^](?<!(?<!\\[A-Za-z]*)e\s*[_^]|\{\s*e\s*\}\s*[_^])\s*\{\s*([A-Za-z]{3,})\s*\}/g)].map((m) => m[1]));
    const isOneOfMany = (word) => typed.size < 1000 && new Set(word).size === word.length && [...places].some((other) => other !== word && other.length === word.length && !this.isWord(other) && !INDEX_WORDS.test(other) && !this.beginsWords(other.toLowerCase()) && [...word].filter((c) => !other.includes(c)).length < 2);
    for (const word of typed) if (INDEX_WORDS.test(word) || this.isWord(word) || (this.beginsWords(word.toLowerCase()) && !isOneOfMany(word) && !this.countsByLetters(word))) this.indices.add(word);
    // what programs call things by, too short for the text to tell
    for (const [, word] of parts.matchAll(/[_^]\s*\{\s*([a-z]{3})\s*\}/g)) if (SHORT_NAMES.test(word)) this.indices.add(word);
    // and those with an index of their own: pos_r is no p times o times s_r
    for (const [, word] of parts.matchAll(/(?<![A-Za-z\\{])([a-z]{3})\s*_/g)) if (NAMES_OF_THINGS.test(word)) this.indices.add(word);
    // Imp_i(x) again and again
    const called = new Map();
    for (const [, word] of parts.matchAll(/(?<![A-Za-z\\{])([A-Z][a-z]{2})(?=\s*[_(])/g)) called.set(word, (called.get(word) || 0) + 1);
    for (const [word, n] of called) if (n > 2) this.indices.add(word);
    const beside = new Map();
    for (const [, letter, word] of parts.matchAll(/(\\[A-Za-z]+|[A-Za-z]|\})\s*[_^]\s*\{\s*([A-Za-z]{3,})\s*\}/g)) if (letter !== '}') beside.set(letter, (beside.get(letter) || new Set()).add(word));
    const { counts } = this.counters();
    // the beginning of a word of the text, typed again and again or as an index: thr_1 where it has "threshold"
    const runs = new Map();
    for (const [, sign, word] of parts.matchAll(/(?:([_^]\s*\{\s*)|(?<![A-Za-z\\{]))([A-Za-z][a-z]{2})(?![A-Za-z])/g)) runs.set(word, (runs.get(word) || 0) + (sign ? 2 : 1));
    for (const [word, n] of runs) if (n > 1 && [...word].some((c) => !counts.has(c)) && this.beginsWords(word.toLowerCase()) && !isOneOfMany(word)) this.indices.add(word);
    for (const words of beside.values()) if ([...words].filter((w) => w.length > 3 && this.isWord(w)).length > 1) for (const w of words) if ([...w].some((c) => !counts.has(c))) this.indices.add(w);
    // E_{fin} beside E_{final}
    for (const word of typed) if (!this.indices.has(word) && [...typed].some((w) => w.length > word.length + 1 && w.startsWith(word) && this.indices.has(w) && w.length > 4)) this.indices.add(word);
    return this.indices;
  }

  /** The letters that count something by themselves or in pairs, i and j in x_{ij}, and those pairs; v_{in} and \nabla_{ad} have words, and take none from E_{kin} and \nabla_{rad}. */
  counters() {
    if (this.counted) return this.counted;
    const found = [...[...this.partsInFormulas()].join('\n').matchAll(/[_^]\s*(?:\{\s*([A-Za-z])\s*(?:,\s*)?([A-Za-z]?)\s*\}|([A-Za-z]))/g)];
    this.counted = { counts: new Set(found.flatMap((m) => m.slice(1).filter(Boolean))), pairs: new Set(found.filter((m) => m[2] && !/\{\s*(in|ad)\s*\}/.test(m[0])).map((m) => m[1] + m[2])) };
    return this.counted;
  }

  /** Whether an index is its letters one by one although it is a word too: y_{ict} beside y_{it}, in a paper on ICT. */
  countsByLetters(word) {
    const { counts, pairs } = this.counters();
    return [...word].every((c) => counts.has(c)) && [...word].some((c, i) => [...word.slice(i + 1)].some((d) => pairs.has(c + d)));
  }

  /** Whether words of five letters or more that begin so stand in the text three times. The first letters of the alphabet are places: f_{ade} beside "adequate". */
  beginsWords(start) {
    if (/^[a-h]+$/.test(start)) return false;
    const words = this.words();
    let n = 0;
    for (let i = this.firstFrom(start); this.inOrder[i]?.startsWith(start); i++) if (this.inOrder[i].length > 4) n += words.get(this.inOrder[i]);
    return n > 2;
  }

  /** Where the first word of the text stands that is not before `word`. */
  firstFrom(word) {
    let [from, to] = [0, this.inOrder.length];
    while (from < to) { const middle = (from + to) >> 1; if (this.inOrder[middle] < word) from = middle + 1; else to = middle; }
    return from;
  }

  /** "AS^2" for each AS$^2$ of the paper. */
  namesWithDigit() {
    return (this.digitsBehind ??= new Set(this.own().flatMap((file) => [...this.bare(file).matchAll(/(\p{L}+|\d+)\$\s*(?:\{\s*\})?\^\s*(?:\{\s*)?([02-9])\s*(?:\}\s*)?\$/gu)].map((m) => `${m[1]}^${m[2]}`))));
  }

  /** F1, mAP50 and P@5 typed as one: \\mathrm{F1} is a name, \\mathrm{F}1 may be a product, and \\mathrm{km2} or \\mathrm{ln2} is none. */
  namesEndingInDigits() {
    return (this.numbered ??= new Set(this.own().flatMap((file) => [...this.bare(file).matchAll(/(?:\\(?:mathrm|operatorname\*?|DeclareMathOperator\*?\s*(?:\{\s*)?\\[A-Za-z]+\s*\}?)\s*\{|\{\s*\\rm\s)\s*(([A-Za-z]+)@?\d[A-Za-z\d]*)\s*\}/g)].filter(([, , letters]) => /[A-Z]/.test(letters) || (letters.length > 3 && !/^(?:sinh|cosh|tanh|coth|arcsin|arccos|arctan)$/.test(letters))).map((m) => m[1]))));
  }

  /** Two capitals with an index, DR_, wherever the paper types them in a formula. */
  namesWithIndex() {
    return (this.namesIndexed ??= [...new Set([...this.partsInFormulas()].join('\n').match(/(?<![A-Za-z\\])[A-Z]{2}\s*[_^]/g) || [])]);
  }

  /** loc and switch of Place(obj, loc) and Toggle(switch): what a function with a name of its own is given has a name as well, with its index box_{big}. */
  argumentsOfNames() {
    return (this.namedArguments ??= new Set([...[...this.partsInFormulas()].join('\n').matchAll(/(?<![A-Za-z\\])[A-Z][a-z]{2,}[A-Za-z]*\s*\(([^()=+*\\$]{3,60})\)/g)].flatMap((m) => m[1].split(',')).flatMap((x) => /^\s*([a-z]{3,})\s*(?:(?:_\s*(?:\{\s*)?([a-z]{3,})\s*\}?)\s*)?$/.exec(x)?.slice(1).filter(Boolean) || []).filter((w) => /[aeiou]/.test(w) && /[^aeiou]/.test(w))));
  }

  /** Whether letters typed in a formula are a word: they are the name of a function, the text knows it or a longer one that begins with it (const), or it is written LikeThis. */
  isWord(word) {
    if (word === 'th') return (this.indices ?? this.wordsInIndices()).has(word) || this.namesGiven().has(word);
    // DR_{x} and Q^{def}, which the paper has as \\text{DR} and \\mathrm{def} too; by themselves they are D times R, and the places d, e and f
    const isUpright = () => this.isSetApart(word);
    // an upright IX is a Roman number, whatever the paper has I times X for
    if (this.namesGiven().has(word)) return true;
    if (word.length > 3 && this.arePlaces(word)) return false; // T_{abcd}
    if (/^[A-Z]{2}$/.test(word)) return !/^[IVX]+$/.test(word) && isUpright();
    if (word.length < 3 || ([...word].every((c, i) => !i || c.charCodeAt() === word.charCodeAt(i - 1) + 1) && !isUpright())) return false;
    // tDu(x, y) is t times Du(x, y)
    const isOneLetterMore = (w) => /^[a-z]D[a-z]$/.test(w) && !this.wordsAsTyped().has(w);
    if (/^(arg(max|min)|tfidf)$/.test(word) || this.argumentsOfNames().has(word) || isLikeAWord(word) || (this.namesOfFunctions().has(word) && !isOneLetterMore(word)) || (this.indices ?? this.wordsInIndices()).has(word)) return true;
    const words = this.words();
    if (word === 'sum' && words.has(word)) return true;
    // 2iGM beside the IGM of the text is a product
    if (/^[a-z]+[A-Z]/.test(word) && word.length === 3 && !this.wordsAsTyped().has(word)) return false;
    if (word.length === 3) return (words.get(word.toLowerCase()) || 0) > 2 && !this.countsByLetters(word);
    const knows = (w) => words.has(w) || (w.length > 3 && !!this.inOrder[this.firstFrom(w)]?.startsWith(w));
    if (knows(word.toLowerCase())) return true;
    const parts = word.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+/g);
    // totalScore, of whatever words
    if (/^[a-z]{4,}([A-Z][a-z]{3,})+$/.test(word)) return true;
    return /^[A-Z]/.test(word) && parts.length > 1 && (parts.every((p) => /^[A-Z][a-z]{2,}$/.test(p)) || parts.some((p) => p.length > 3 && knows(p.toLowerCase())));
  }

  /** The lines of a file without the author's comments. */
  plainLines(file) { return this.lines(file).map(withoutComment); }

  /** Letters typed as a product that are one name, by what shows it: see names.js. */
  namesGiven() {
    // the last step asks for the names there are so far
    if (!this.given) { this.given = namesIn(this); weighRest(this, this.given); }
    return this.given.names;
  }

  /** Short runs of letters of which the paper does not settle whether they are a name or a product: name -> { points, times, doubt }, doubt 1 for the closest. */
  namesInDoubt() { this.namesGiven(); return this.given?.doubts || new Map(); }

  /** Whether letters in bold are one name, \\mathbf{Tb}. */
  isBoldName(name) { return this.namesGiven().size >= 0 && !!this.given?.bold?.has(name); }
  /** Whether capitals of one group in bold are a product of matrices, \\mathbf{QRSR}. */
  /** Whether WW in \textbf is a letter twice, which stands in bold by itself too. */
  isSquareInBold(run) { const typed = [...this.partsInFormulas()].join('\n'); return new RegExp(`\\\\(?:textbf|mathbf|bm|boldsymbol)\\s*\\{\\s*${run[0]}\\s*\\}`).test(typed); }
  /** Whether the paper has Si in formulas of elements, NaFe$_3$Si$_2$. */
  isElement(run) {
    if (this.arePlaces(run)) return false;
    this.elements ??= new Map();
    if (!this.elements.has(run)) this.elements.set(run, this.own().some((file) => new RegExp(`(?<![A-Za-z\\\\])(?:[A-Z][a-z]?[$_{}\\d.(]*)+${run}(?=[$_{}\\d)(A-Z.,;\\s-])(?!\\$)|(?<![A-Za-z\\\\$])${run}[$\\s]*_[{\\d][^a-z]{0,8}[A-Z]`).test(this.bare(file))));
    return this.elements.get(run);
  }
  isBoldProduct(run) { return this.namesGiven().size >= 0 && !!this.boldProducts?.has(run); }
  /** Whether capitals in script are one name, \\mathcal{BT}_n. */
  isScriptName(name) { return this.namesGiven().size >= 0 && !!this.given?.script?.has(name); }

  /** Whether capitals of the blackboard are one operator of the paper. */
  isFacedName(face, name) { return this.namesGiven().size >= 0 && !!this.given?.faced?.has(`${face} ${name}`); }
  isBoardName(name) { return this.namesGiven().size >= 0 && !!this.given?.board?.has(name); }
  /** Whether they are a name of the paper that is no operator, \\mathbb{AW}_2. */
  isBoardPair(name) { return this.namesGiven().size >= 0 && !!this.given?.onBoard?.has(name); }

  /** Whether a run is a capital and then a name, KHH_*. */
  isBehindLetter(run) { return this.namesGiven().size > 0 && !!this.given.behindLetter?.has(run); }
  /** Whether tr_l is t times the r_l that stands by itself elsewhere. */
  isFactorWith(name, index) { return this.namesGiven().size > 0 && !!this.given.factors?.has(`${name} ${index}`); }
  /** Whether letters set upright once below or above are places like the same ones in italics: w_\\text{ij} beside w_{ij}. */
  arePlaces(run) { return this.namesGiven().size >= 0 && !!this.given?.places?.has(run); }
  /** Whether both letters of a name count in indices: q_{id} of a unit i. */
  countsBoth(name) { return this.namesGiven().size > 0 && !!this.given.counted?.has(name); }
  /** Whether a name of the paper is what a function or a thing is called, rk(M). */
  isCalled(name) { return this.namesGiven().get(name) === 'called'; }
  /** Whether a name begins with a capital in script and goes on in italics, \\mathcal{H}om. */
  isBegunInScript(name) { return this.namesGiven().size >= 0 && !!this.given?.begun?.has(name); }
  /** The "i 0,1" of $i = 0,1$ A, a current and no list of two. */
  measured() {
    if (this.amounts) return this.amounts; // every formula asks
    const UNIT = String.raw`(?:m?A|[mk]?V|[kM]?W|[mk]?N|[mkµ]?J|[kcm]?m|m?s|k?g|[kMG]?Hz|[kM]?Pa|K|mol|rad)`;
    const typed = new RegExp(String.raw`(?<![A-Za-z\\])([i-nrs])\s*=\s*(\d+,\d+)\s*(?:\$|\\\))(?:\s|~|\\[,;])*(?:\\(?:text|mathrm|si)\s*\{\s*)?${UNIT}(?![A-Za-zÀ-ž])`, 'g');
    return (this.amounts = new Set(this.own().flatMap((file) => [...this.bare(file).matchAll(typed)].map(([, letter, number]) => `${letter} ${number}`))));
  }
  /** Whether the paper has $n^{th}$ for the n-th. */
  countsWithTh() { return this.namesGiven().get('th') === 'ordinal'; }
  /** Whether the text is in another language than English. */
  isAbroad() { return (this.abroad ??= isAbroad(this.words())); }
  /** The same, and not for want of words. */
  isSurelyAbroad() { return this.isAbroad() && hasWordsAbroad(this.words()); }

  /** Where such a name is one: false for everywhere, 'index' for
   * an index alone, 'words' also with an index or an argument of its own: \phi_{GR} is one, and |GR| is G times R. */
  isNameBelow(name) { return (this.namesGiven().has(name) && this.given.below.get(name)) || false; }

  /** Whether letters are set upright or as one word somewhere in a formula. */
  isSetApart(word) {
    this.upright ??= new Set([...[...this.partsInFormulas()].join('\n').matchAll(/\\(?:text|textrm|textnormal|mathrm|operatorname)\*?\s*\{\s*([A-Za-z]{2,})\s*\}/g)].map((m) => m[1]));
    return this.upright.has(word);
  }

  /** Whether an index is letters that count though they spell a word: C_{lim} beside C_{ilm}. */
  isOfPlaces(word) {
    this.placed ??= new Map();
    if (!this.placed.has(word)) {
      const same = (w) => [...w].sort().join('');
      this.others ??= new Set([...[...this.partsInFormulas()].join('\n').matchAll(/[_^]\s*\{\s*([a-z]{3,5})\s*\}/g)].map((m) => m[1]));
      this.placed.set(word, new Set(word).size === word.length && [...this.others].some((w) => w !== word && same(w) === same(word) && !this.isWord(w)) && this.countsByLetters(word));
    }
    return this.placed.get(word);
  }

  /** Whether two small letters are a name the paper sets as a word elsewhere, \mathit{op}; not dx, and not i and j. */
  isShortName(word, isAmount = false) {
    if (!/^[a-z]{2}$/.test(word) || /^d|^[i-n]{2}$/.test(word)) return false;
    this.shortNames ??= new Set([...[...this.partsInFormulas()].join('\n').matchAll(/\\(?:text|textit|textrm|mathrm|mathit|mathsf|mathtt|operatorname)\*?\s*\{\s*([a-z]{2})\s*\}/g)].map((m) => m[1]).filter((w) => !/^(?:if|in|is|as|at|by|or|on|of|to|th|st|nd|rd)$/.test(w)));
    return this.shortNames.has(word) && (isAmount || !(this.namesGiven() && this.given.products?.has(word))); // \frac{ns}{k} beside 3~ns
  }

  /** The words of the author's files with their capitals. */
  wordsAsTyped() {
    if (!this.typedWords) this.typedWords = new Set(this.own().flatMap((file) => withoutFormulas(this.bare(file), () => ' ', { names: DISPLAYS, isAnyDollar: true }).match(/(?<![A-Za-z\\{])[a-z]+[A-Z][A-Za-z]*/g) || []));
    return this.typedWords;
  }

  /** Whether an empty line stands between two characters of one file. */
  hasEmptyLine(a, b) {
    return a.file === b.file && b.line > a.line + 1 && this.lines(a.file).slice(a.line + 1, b.line).some((line) => !line.trim());
  }

  /** The absolute path of a file of the project, or null for TeX's own. */
  pathOf(file) {
    const p = this.files[file];
    if (!p) return null;
    return within(this.dir, path.resolve(this.base, p));
  }

  /** The names by which a source may ask for a file: as TeX has read it, and as it is from the main file's folder, where TeX looks first. */
  namesOf(file) {
    const name = (this.files[file] || '').replace(/^\.\//, '');
    const abs = this.home !== this.base && this.pathOf(file);
    return abs ? [name, path.relative(this.home, abs)] : [name];
  }

  /** The file as the project knows it, or null. */
  nameOf(file) {
    this.names ??= new Map();
    if (!this.names.has(file)) { const abs = this.pathOf(file); this.names.set(file, abs && path.relative(this.dir, abs)); }
    return this.names.get(file);
  }

  /**
   * The words on either side of the first place a character is typed, outside
   * comments, in the author's own files: { before, after, file, line } with the
   * file as its index, or null. The lines are read a byte each, so the needle
   * is the character's own bytes; neighbours are read as the text's encoding.
   */
  typedBeside(sign) {
    for (const file of this.own()) {
      const lines = this.lines(file);
      for (let i = 1; i < lines.length; i++) {
        if (!lines[i].includes(Buffer.from(sign, 'utf8').toString('latin1'))) continue;
        const u = withoutComment(Buffer.from(lines[i], 'latin1').toString('utf8'));
        const col = u.indexOf(sign);
        if (col < 0) continue;
        const before = (u.slice(0, col).match(/[\p{L}\p{N}]+$/u) || [''])[0];
        const after = (u.slice(col + sign.length).match(/^[\p{L}\p{N}]+/u) || [''])[0];
        if (before || after) return { before, after, file, line: i };
      }
    }
    return null;
  }

  /** Where an address stands in a \url or \href of the author's, as { file, line }, or null. */
  addressAt(address) {
    const typed = new RegExp(String.raw`\\(?:url|href)\*?\s*(?:\[[^\]]*\]\s*)?\{\s*${address.replace(/[^\w\s]/g, '\\\\?\\$&')}\s*\}`);
    for (const file of this.own()) {
      const line = this.lines(file).findIndex((l) => typed.test(withoutComment(l)));
      if (line > 0) return { file, line };
    }
    return null;
  }

  /** The line nearest to an event that has `sign` typed as it is, as { file, line }: LuaTeX tells only where a paragraph or a display ends. The event where none has it nearby. */
  typedNear(sign, event) {
    if (!sign || !event) return event;
    const lines = this.lines(event.file);
    const bytes = Buffer.from(sign, 'utf8').toString('latin1');
    for (let far = 0; far < 60; far++) for (const line of [event.line - far, event.line + far]) if (line > 0 && lines[line]?.includes(bytes) && withoutComment(lines[line]).includes(bytes)) return { file: event.file, line };
    return event;
  }

  /** The file that has \UseRawInputEncoding, after which the bytes of a letter reach the font one by one; or null. */
  rawInput() {
    const file = this.own().find((one) => this.lines(one).some((line) => /\UseRawInputEncoding(?![A-Za-z])/.test(withoutComment(line))));
    return file === undefined ? null : this.nameOf(file);
  }

  /** Whether the document's class is one for slides. */
  isSlides() { return this.root > 0 && /\\documentclass\s*(?:(\[[^\]]*\])\s*)?\{(beamer|powerdot|seminar|ltx-talk)\}/.test(this.lines(this.root).map(withoutComment).join('\n')); }

  /** The lines of a file from 1 on, one character a byte; empty when it is not of the project. */
  lines(file) {
    if (!this.texts[file]) {
      let text = [];
      const abs = this.pathOf(file);
      if (abs) { try { text = ['', ...fs.readFileSync(abs, 'latin1').split(LINE_END).map(tamed)]; } catch { /* gone since */ } }
      this.texts[file] = text;
    }
    return this.texts[file];
  }

  /** Takes a file for one that is not there: nothing in the record is of what it holds now. */
  forget(file) { this.texts[file] = []; }

  /** Whether a picture is put in by a class or a package in the author's folder and by nothing the author wrote: the dots beside the headings of a journal. */
  isOfClass(name) {
    this.ofClass ??= new Map();
    if (this.ofClass.has(name)) return this.ofClass.get(name);
    const has = (file) => this.lines(file).some((line) => line.includes(`{${name}}`) && withoutComment(line).includes(`{${name}}`));
    const files = this.files.map((_, i) => i).filter((i) => i && /\.(cls|sty)$/.test(this.files[i]));
    const is = files.some(has) && !this.own().some(has);
    this.ofClass.set(name, is);
    return is;
  }

  /** Whether the paper explains bold letters: "bold upper case letters denote matrices", "vectors are denoted by \\mathbf{x}". Then each has to be heard. */
  saysBold() {
    const text = this.own().map((file) => this.lines(file).map(withoutComment).join(' ')).join(' ');
    // looked for at every letter of the paper, the words around "vector" took longer than all else asked of the source
    const about = text.split('.').filter((part) => /bold|\\mathbf|\\bm/i.test(part) && /vector|matri/i.test(part)).join('.');
    for (const [sentence] of about.matchAll(/[^.]{0,200}\b(?:vectors?|matri(?:x|ces))\b[^.]{0,200}/gi)) {
      if (/\bbold(?:-?faced?)?\b/i.test(sentence) && /\b(?:letters?|case|fonts?|symbols?|characters?|denot\w+|typed|written|typeset|represent\w*)\b/i.test(sentence)) return true;
      if (/\b(?:vectors?|matrices)\b[^.]{0,60}\b(?:are|is)\s+(?:denoted|represented|written|typeset)\b[^.]{0,60}\\(?:mathbf|boldsymbol|bm)\b/i.test(sentence)) return true;
    }
    return false;
  }

  /** The words an author types with blanks in one argument of a formula, \mathit{Number of loads}: Map of them without the blanks, as TeX sets them, to them. */
  phrasesInFormulas() {
    const text = this.own().map((file) => this.bare(file)).join('\n');
    const found = [...text.matchAll(/\\(?:math(?:it|rm|sf|bf|tt|normal)|operatorname\*?)\s*\{\s*([A-Za-z]+(?:\s+[A-Za-z]+)+)\s*\}/g)].map((m) => m[1].split(/\s+/));
    return new Map(found.filter((words) => words.some((w) => w.length > 2) && words.every((w) => w.length > 1 || w === 'a')).map((words) => [words.join(''), words.join(' ')]));
  }

  /** The files the author wrote. */
  own() {
    return this.files.map((_, i) => i).filter((i) => i && !GENERATED.test(this.files[i]) && this.lines(i).length);
  }

  /** A file without comments, as the patterns read it: in one piece, and no place in it is one of TeX's. */
  bare(file) { return (this.bares ??= [])[file] ??= this.lines(file).map(withoutComment).join('\n'); }

  /** The `n` characters before an event's place. */
  before(event, n) {
    const line = this.lines(event.file)[event.line];
    return line ? line.slice(Math.max(0, event.column - n), event.column) : '';
  }

  /** The names of \DeclareMathOperator and what each is set as. */
  operators() {
    return (this.operatorsHere ??= new Map(this.own().flatMap((file) => {
      const text = this.bare(file);
      return [...text.matchAll(/\\DeclareMathOperator\*?\s*(?:\{\s*)?\\([A-Za-z]+)\s*(?:\}\s*)?(?=\{)/g)].map((m) => [m[1], argumentsFrom(text, m.index + m[0].length, 1).braces[0] || '']);
    })));
  }

  /** From where to where the \xy … \endxy or \xygraph is typed that a place stands in: [from, to], or null. */
  xyAround(file, place) {
    this.xys ??= new Map();
    if (!this.xys.has(file)) {
      const lines = this.lines(file).map(withoutComment);
      const text = lines.join('\n');
      const starts = [];
      let sum = 0;
      for (const l of lines) { starts.push(sum); sum += l.length + 1; }
      const placeAt = (i) => { const n = starts.findLastIndex((x) => x <= i); return placeOf(n, i - starts[n]); };
      const found = [];
      const begin = /\\xy(?![A-Za-z])|\\begin\s*\{xy\}|\\xygraph(?![A-Za-z])/g;
      for (let m = begin.exec(text); m; m = begin.exec(text)) {
        let end = -1;
        if (m[0] === '\\xygraph') {
          const open = text.indexOf('{', begin.lastIndex);
          for (let k = open, depth = 0; open >= 0 && k < text.length && k < open + LONGEST_XY; k++) {
            if (text[k] === '\\') k++; else if (text[k] === '{') depth++; else if (text[k] === '}' && !--depth) { end = k + 1; break; }
          }
        } else {
          const close = m[0] === '\\xy' ? '\\endxy' : '\\end{xy}';
          const k = text.indexOf(close, begin.lastIndex);
          if (k >= 0) end = k + close.length;
        }
        if (end < 0) continue;
        found.push([placeAt(m.index), placeAt(end)]);
        begin.lastIndex = end;
      }
      this.xys.set(file, found);
    }
    return this.xys.get(file).find(([from, to]) => from < place && place <= to) || null;
  }

  /** The argument that ends at an event, which is all that TeX tells of the place of what stands in it; '' at any other place. */
  argumentEnding(event) {
    const L = this.lines(event.file);
    let line = event.line;
    let k = event.column - 1;
    if (L[line]?.[k] !== '}') return '';
    let depth = 0;
    for (let n = 0; n < 40000; n++, k--) {
      while (k < 0) { line--; if (L[line] === undefined || line < 1) return ''; k = L[line].length; }
      const c = L[line][k];
      if ((c === '}' || c === '{') && L[line][k - 1] !== '\\' && (depth += c === '}' ? 1 : -1) === 0) return this.between({ file: event.file, line, column: k + 1 }, event);
    }
    return '';
  }

  /** The source of a formula from its first sign on: TeX tells of its begin when it has read what comes next. '' when all of it is one argument. */
  formulaBetween(from, to, isInLine) {
    if (!from.column || (from.file === to.file && from.line === to.line && from.column === to.column)) return '';
    const before = this.before(from, 300);
    const start = isInLine ? Math.max(before.lastIndexOf('$'), before.lastIndexOf('\\(')) : -1;
    return (start < 0 ? '' : before.slice(start, -1)) + this.between(from, to);
  }

  /** The source between two events, or '' when they are not in one file. */
  between(from, to) {
    const L = this.lines(from.file);
    if (from.file !== to.file || !L[from.line]) return '';
    const start = Math.max(0, from.column - 1);
    if (from.line === to.line) return L[from.line].slice(start, to.column);
    return [L[from.line].slice(start), ...L.slice(from.line + 1, to.line), L[to.line]?.slice(0, to.column) || ''].join('\n');
  }

  /**
   * What stands in an environment, from the event of its begin to that of its
   * end. LuaTeX and XeTeX tell only the line of the end, and of the begin
   * where a macro holds it: then by \begin{name} and its \end; '' where the
   * first line has several.
   */
  inEnvironment(from, to, name) {
    if (to.column) return this.between(from, to);
    const L = this.lines(from.file);
    if (from.file !== to.file || !L[from.line]) return '';
    // the place of a begin is behind its name
    const text = [L[from.line].slice(from.column || 0), ...L.slice(from.line + 1, to.line + 1)].map(withoutComment).join('\n');
    const marks = [...text.matchAll(/\\(begin|end)\s*\{([^{}]*)\}/g)].filter((m) => m[2].trim() === name);
    let at = 0;
    let depth = 1;
    if (!from.column) {
      const first = marks.filter((m) => m[1] === 'begin' && !text.slice(0, m.index).includes('\n'));
      if (first.length !== 1) return '';
      at = first[0].index + first[0][0].length;
    }
    for (const m of marks) {
      if (m.index < at) continue;
      depth += m[1] === 'begin' ? 1 : -1;
      if (!depth) return text.slice(at, m.index + m[0].length);
    }
    return '';
  }

  /**
   * What stands in the environment \begin{name} … \end{name} that ends last
   * before a place, or `back` ones earlier: in the argument of a macro
   * (\resizebox) TeX has read past it when it begins. '' when there is none.
   */
  environmentBefore({ file, line, column }, name, back = 0) {
    const L = this.lines(file).slice(0, line + 1).map(withoutComment);
    if (L[line] !== undefined) L[line] = L[line].slice(0, column);
    const text = L.join('\n');
    const end = `\\end{${name}}`;
    let to = text.length;
    for (let i = 0; i <= back; i++) { to = text.lastIndexOf(end, to - 1); if (to < 1) return ''; }
    const from = text.lastIndexOf(`\\begin{${name}}`, to);
    return from < 0 ? '' : text.slice(from + end.length + 2, to + end.length);
  }

  /**
   * The arguments of a call: those in its text, else those that follow it in
   * the file, up to `want` in braces: { braces, brackets } and, from the file,
   * `file`, `from`, `to` (the places they span). Null when they are not there.
   */
  argumentsOf(event, want = 1) {
    if (event.code === 'X' && /^\S+\s+(?!\*?$)\S/.test(event.text) && !/^(title|lang)/.test(event.text)) return argumentsInText(event.text);
    return this.argumentsAt(event, want);
  }

  argumentsAt({ file, line, column, place }, want) {
    const L = this.lines(file);
    if (!L[line]) return null;
    let l = line;
    // TeX may have looked one token ahead
    let c = /[[{]$/.test(L[l].slice(0, column)) ? column - 1 : column;
    const next = () => {
      for (; l < L.length; l++, c = 0) {
        while (/\s/.test(L[l][c] || '')) c++;
        if (c < L[l].length && L[l][c] !== '%') return L[l][c];
      }
      return '';
    };
    // from an opening bracket to its partner; braces shield square brackets
    const group = (open, shut) => {
      let depth = 0;
      let braces = 0;
      let s = '';
      while (l < L.length && s.length < MAX_ARGUMENT) {
        const x = L[l][c];
        if (x === undefined) { l++; c = 0; s += '\n'; continue; }
        if (x === '%') { l++; c = 0; continue; }
        if (x === '\\') { s += L[l].slice(c, c + 2); c += 2; continue; }
        c++;
        if (x === '{') braces++;
        if (x === '}') braces--;
        const counts = open === '{' || braces === 0;
        if (counts && x === open && !depth++) continue;
        if (counts && x === shut && !--depth) return s;
        s += x;
      }
      return null;
    };
    const out = { braces: [], brackets: [] };
    if (next() === '*') c++;
    while (out.braces.length < want || (!want && next() === '[')) {
      const x = next();
      const s = x === '[' ? group('[', ']') : x === '{' ? group('{', '}') : null;
      if (s === null) return null;
      (x === '[' ? out.brackets : out.braces).push(s);
    }
    return Object.assign(out, { file, from: place, to: placeOf(l, c) });
  }

  /** The options straight after the \begin{…} an event stands for: [] or [text]. */
  optionsOf(event) {
    if (!/\\begin\s*\{[^{}]*\}\s*\[?$/.test(this.before(event, 200))) return [];
    return this.argumentsAt(event, 0)?.brackets || [];
  }

  /**
   * The author's words for the `nth` picture of an event's line, from a comment
   * above it: % !alt = …, or % !alt 2 = …; undefined without one, '' for one
   * that only decorates. They are plain words, not LaTeX.
   */
  describedAbove(event, nth) {
    const L = this.lines(event.file);
    for (let line = event.line - 1; line > 0 && /^\s*%/.test(L[line]); line--) {
      const m = /^\s*%+\s*!alt(?:\s+(\d+))?\s*=\s*(.*)$/.exec(L[line].trimEnd());
      if (m && Number(m[1] || 1) === nth) return utf8(m[2]);
    }
    return undefined;
  }

  /** The author's words for a figure with all its pictures, from a comment above the line it begins on: % !alt figure = …; '' without one. */
  figureDescribedAbove(event) {
    const L = this.lines(event.file);
    for (let line = event.line - 1; line > 0 && /^\s*%/.test(L[line]); line--) {
      const m = /^\s*%+\s*!alt\s+figure\s*=\s*(.*)$/i.exec(L[line].trimEnd());
      if (m) return utf8(m[1]);
    }
    return '';
  }

  /**
   * What the author says of the paper's notations, each in a comment line of
   * its own anywhere in it, or in a style or class in its folder, which comes
   * first as the paper knows better: % !say m^a = label. [{ typed, answer, file, line, isShared }],
   * and { isLast } for the first that is one too many.
   */
  answers() {
    const out = [];
    const shared = this.files.map((_, i) => i).filter((i) => i && /\.(?:cls|sty)$/.test(this.files[i]) && this.lines(i).length);
    for (const file of [...shared, ...this.own()]) {
      const L = this.lines(file);
      for (let line = 1; line < L.length; line++) {
        const said = /^\s*%+\s*!say\s(.*)$/.exec(L[line].slice(0, 400))?.[1].trim();
        const at = said ? said.lastIndexOf(' = ') : -1;
        if (said && out.length === MOST_ANSWERS) return [...out, { typed: '', answer: '', file, line, isLast: true }];
        if (said) out.push({ typed: utf8(at > 0 ? said.slice(0, at) : said).trim(), answer: at > 0 ? utf8(said.slice(at + 3)).trim() : '', file, line, ...(shared.includes(file) && { isShared: true }) });
      }
    }
    return out;
  }

  /**
   * What the author says about the headers of a table, in a comment line in it
   * or above it: % !header = none, first row, 2 rows, first column, 2 columns,
   * rows 1, 7 and 13 where there are heads further down, columns 1 and 3 where
   * others stand between them, or rows and columns.
   * { rows, more, columns, apart, column, file, line }, or null: `more` are the
   * numbers of the rows further down, `apart` those of columns with others between. `to` is the event that ends it.
   */
  headerOf(event, to) {
    const L = this.lines(event.file);
    const COUNT = '(first|1|2|3|two|three)';
    const LIST = '\\d{1,4}(?:(?: ?, ?(?:and )?| and )\\d{1,4}(?!\\d| column)){0,40}';
    const WHOLE = new RegExp(`^(?:none|(?:${COUNT} rows?|rows? (${LIST}))?(?: ?, ?| and |, and | )?(?:columns? (${LIST})|(?:${COUNT} )?columns?)?)$`);
    const read = (line) => {
      const said = /^\s*%+\s*!header\s*=\s*(.*)$/i.exec((L[line] || '').trimEnd())?.[1].toLowerCase().replace(/\s+/g, ' ').slice(0, 400);
      const parts = said && WHOLE.exec(said);
      if (said && !parts) (this.unreadHeaders ||= new Map()).set(`${event.file}:${line}`, { said, event: { file: event.file, line } });
      if (!parts) return null;
      const number = (word) => ({ first: 1, two: 2, three: 3 }[word] || Number(word || 0));
      const listed = [...new Set((parts[2] || '').match(/\d+/g)?.map(Number) || [])].filter(Boolean).sort((a, b) => a - b);
      let rows = number(parts[1]);
      while (listed[rows] === rows + 1) rows++;
      const apart = [...new Set((parts[3] || '').match(/\d+/g)?.map(Number) || [])].filter(Boolean).sort((a, b) => a - b);
      const isApart = apart.some((n, i) => n !== i + 1);
      const columns = isApart ? 0 : apart.length || (said.includes('column') ? number(parts[4]) || 1 : 0);
      return { rows, more: listed.slice(parts[1] ? 0 : rows), columns, apart: isApart ? apart : null, column: columns > 0 || isApart, file: event.file, line };
    };
    const last = to?.file === event.file ? Math.min(to.line, event.line + MOST_ROWS) : event.line;
    for (let line = event.line; line <= last; line++) { const said = read(line); if (said) return said; }
    // some read all of a table before they set it, \resizebox{…}{!}{…} among them: the event stands at its end
    const isEnd = /^\s*\}|\\end\s*\{/.test(L[event.line] || '') && !/^[^%]*\\begin\s*\{\w*(?:tab|tblr|array)/i.test(L[event.line]);
    let isAbove = false;
    let isBegun = !isEnd;
    let least = event.line - (isEnd ? MOST_ROWS : 12);
    for (let line = event.line - 1; line > 0 && line > least; line--) {
      const said = read(line);
      if (said) return said;
      if (isAbove && !/^\s*%/.test(L[line])) return null;
      const [begins, ends] = ['begin', 'end'].map((word) => new RegExp(`^[^%]*\\\\${word}\\s*\\{(?!threeparttable)(\\w*table|tab|tblr|longtab|xltab)`).test(L[line]));
      if (begins && /^[^%]*\\begin\s*\{(?!threeparttable)\w*table/.test(L[line])) isAbove = true;
      if (!isBegun) { if (begins) { isBegun = true; least = line - 12; } } else if (ends) return null;
    }
    return null;
  }

  /**
   * The source of the float whose captions have the words `captions`
   * (letters()), for floats typed inside the author's own commands: of copies,
   * the one with most of them; or null. `isPart`: a subfigure is asked for.
   */
  floatWithCaption(captions, isPart = false) {
    const found = new Map();
    const [begins, ends] = isPart ? [/\\begin\{\w*(figure|table)/, /\\end\{\w*(figure|table)/] : [/\\begin\{(?!sub)\w*(figure|table)/, /\\end\{(?!sub)\w*(figure|table)/];
    const textOf = ({ L, from, to }) => L.slice(from, to + 1).map(withoutComment).join('\n');
    for (const file of this.own()) {
      const L = this.lines(file);
      for (let line = 1; line < L.length; line++) {
        const m = /\\caption(?=[[{])/.exec(L[line]);
        if (!m) continue;
        const caption = this.argumentsAt({ file, line, column: m.index + m[0].length, place: 0 }, 1)?.braces[0];
        const all = caption ? this.lettersOf(caption) : '';
        if (all.length < 12) continue;
        // the longer beginning tells two captions of one float apart that begin alike
        const nth = [80, 50, 25].reduce((n, length) => (n < 0 ? captions.findIndex((words) => words.includes(all.slice(0, length))) : n), -1);
        if (nth < 0) continue;
        let from = line;
        let to = line;
        while (from > 1 && !begins.test(L[from])) from--;
        while (to < L.length && !ends.test(L[to])) to++;
        const key = `${file} ${from}`;
        if (!found.has(key)) found.set(key, { L, from, to, has: new Set() });
        found.get(key).has.add(nth);
        if (found.get(key).has.size === captions.length) return textOf(found.get(key));
      }
    }
    const most = [...found.values()].reduce((a, b) => (a && a.has.size >= b.has.size ? a : b), null);
    return most && textOf(most);
  }

  /** The commands and environments (`begin name`) defined in the project: name -> { count, first, body, end, file, line, isLocal, isNew, isProvided, all }: the last one, and in `all` each. */
  definitions() {
    if (this.defined) return this.defined;
    this.defined = new Map();
    this.redefined = new Set();
    const short = new Map();
    for (const [file] of this.files.entries()) {
      if (/\.(aux|toc|bbl|out|lof|lot)$/.test(this.files[file] || '') || !this.pathOf(file)) continue;
      let text = this.bare(file);
      // \nc for \newcommand
      for (const [, name, command] of text.matchAll(/\\(?:let|def|(?:re)?newcommand)\*?\s*\{?\\([A-Za-z@]+)\}?\s*(?:=\s*)?\{?\\((?:re)?newcommand|def)\}?(?![A-Za-z@])/g)) short.set(name, command);
      for (const [name, command] of short) text = text.replace(new RegExp(`\\\\${name}(?=\\*?\\s*[{\\\\])`, 'g'), () => `\\${command}`);
      const lineAt = lineCounter(text);
      const isInGroup = groupTeller(text);
      for (const m of text.matchAll(REDEFINED)) this.redefined.add(m[1] || m[2]);
      for (const m of text.matchAll(/\\(?:(?:re)?newcommand|providecommand|DeclareRobustCommand|(re)?newenvironment)\*?\s*(?:\{\s*\\?([A-Za-z@]+\*?)\s*\}|\\([A-Za-z@]+))|\\[gex]?def\s*\\([A-Za-z@]+)((?:#\d)*)\s*(?=\{)/g)) {
        const isEnvironment = m[0].includes('environment');
        const { options, braces: [body, end] } = argumentsFrom(text, m.index + m[0].length, isEnvironment ? 2 : 1);
        const name = (isEnvironment ? 'begin ' : '') + (m[2] || m[3] || m[4]);
        // line: that of the definition; the lines begin with an empty one
        if (body === undefined || body.length >= 20000) { this.redefined.add(m[2] || m[3] || m[4]); continue; }
        const made = { count: m[4] ? m[5].length / 2 : Number(options[0]) || 0, first: options[1], body, end, file, line: lineAt(m.index), isLocal: isInGroup(m.index), isNew: /^\\new/.test(m[0]), isProvided: m[0].startsWith('\\provide') };
        made.all = this.defined.get(name)?.all || [];
        made.all.push(made);
        this.defined.set(name, made);
      }
    }
    return this.defined;
  }

  /** `tex` with the commands and environments in `known` written out. */
  writeOut(tex, known, depth = 0) {
    if (!known.size || depth > 5) return tex;
    let out = '';
    let at = 0;
    for (const m of tex.matchAll(/\\(?:(begin|end)\s*\{([A-Za-z@]+\*?)\}|([A-Za-z@]+))/g)) {
      const command = m[1] ? known.get(`begin ${m[2]}`) : known.get(m[3]);
      if (!command || m.index < at) continue;
      out += tex.slice(at, m.index);
      at = m.index + m[0].length;
      let made = m[1] === 'end' ? command.end || '' : command.body;
      if (command.count && m[1] !== 'end') {
        const { to, options, braces } = argumentsFrom(tex, at, command.count - (command.first === undefined ? 0 : 1));
        const args = [...(command.first === undefined ? [] : [options[0] ?? command.first]), ...braces];
        at = to;
        made = made.replace(/#(\d)/g, (_, n) => args[n - 1] ?? '');
      }
      out += this.writeOut(made, known, depth + 1);
      if (out.length > 200000) return tex;
    }
    return out + tex.slice(at);
  }

  /** The text of a diagram with the author's own commands for arrows written out: \drpullback for \arrow[phantom]{dr}{\lrcorner}. */
  withArrows(tex) {
    this.arrowing ??= new Map([...this.definitions()].filter(([name, { body, count }]) => !/^(?:begin |ar$|arrow$)/.test(name) && /\\(?:arrow|ar)(?![A-Za-z])/.test(body) && !/@|\\(?:[gex]?def|let|if[a-z]*|fi|begin|end)(?![A-Za-z])/.test(body) && [...body.matchAll(/#(\d)/g)].every((m) => m[1] <= count)));
    return tex && this.writeOut(tex, this.arrowing);
  }

  /** `tex` with the author's own commands that stand for words written out. */
  expand(tex) {
    // those plain() knows, and the inner workings of a class, stay
    // \newcommand{\firstsection}[1]{\renewcommand{\words}{#1}} does not tell what \words are
    const isOwn = ({ body, count }) => [...body.matchAll(/#(\d)/g)].every((m) => m[1] <= count);
    this.wording ??= new Map([...this.definitions()].filter(([, command]) => isOwn(command)).filter(([name, { body }]) => !name.startsWith('begin ') && !/@|\\(?:[gex]?def|let|if[a-z]*|fi)(?![A-Za-z])/.test(name + body) && plain(`\\${name}{x}`).startsWith('\\')));
    return this.writeOut(tex, this.wording);
  }

  /**
   * What `tex`, a command for words, may stand for: a class defines \\ackname
   * once for each language, and only the page tells which of them was meant.
   */
  wordings(tex) {
    const [, name] = /^\s*\\([A-Za-z@]+)\s*$/.exec(tex) || [];
    const { count, all = [] } = this.definitions().get(name) || {};
    return [tex, ...(count ? [] : all.slice(0, -1).filter((x) => !x.body.includes('#')).reverse().slice(0, 50).map((x) => x.body))].map((x) => this.expand(x));
  }

  /** The letters and digits TeX makes of `tex`, to be compared with those of the page. */
  lettersOf(tex) { return letters(plain(utf8(this.expand(tex))).replace(/\\[A-Za-z@]+/g, '')); }

  /** What LaTeX noted for its next run. LuaTeX's notes do not name these files: then those of the main file, beside the PDF or the source. */
  auxLines() {
    const read = this.files.flatMap((f, i) => (/\.aux$/.test(f || '') ? this.lines(i) : []));
    if (read.length || this.root < 1) return read;
    const seen = new Set();
    const linesOf = (dir, name) => {
      const file = within(this.dir, path.resolve(dir, name));
      if (!file || seen.has(file)) return [];
      seen.add(file);
      let lines;
      try { lines = fs.readFileSync(file, 'latin1').split(LINE_END); } catch { return []; }
      return lines.flatMap((line) => { const [, inner] = /^\\@input\{([^{}]+\.aux)\}/.exec(line) || []; return inner ? linesOf(dir, inner) : [line]; });
    };
    const main = path.basename(this.files[this.root]).replace(/\.tex$/i, '') + '.aux';
    const beside = linesOf(path.join(this.home, '.aldine-out'), main);
    return beside.length ? beside : linesOf(this.home, main);
  }

  /** The number, and the kind of what has it, that a \\label got in the last run: { number, kind }. */
  label(name) {
    this.labels ??= new Map(this.auxLines().flatMap((line) => {
      const m = /^\\newlabel\{([^{}]+)\}\{\{((?:[^{}]|\{[^{}]*\})*)\}(.*)/.exec(line);
      return m ? [[m[1], { number: plain(m[2]), kind: /\{(figure|table|section|equation|algorithm)\.[^{}]*\}/.exec(m[3])?.[1] || '' }]] : [];
    }));
    return this.labels.get(name);
  }

  /** The source of a float with the author's commands that make pictures or describe them written out, and a drawing, whatever is in it, as one picture. */
  withPictures(tex) {
    if (!this.picturing) {
      const known = new Map();
      for (let size = -1; size < known.size;) {
        size = known.size;
        const names = [...known.keys()].filter((name) => !name.startsWith('begin '));
        const calls = names.length ? new RegExp(`\\\\(?:${names.join('|')})(?![A-Za-z])`) : null;
        for (const [name, made] of this.definitions()) {
          const text = made.body + (made.end || '');
          if (!/@|^(?:Description|includegraphics|caption)$/.test(name) && (text.search(DESCRIBED) >= 0 || calls?.test(text))) known.set(name, made);
        }
      }
      this.picturing = known;
    }
    return this.writeOut(tex, this.picturing)
      .replace(/(\\begin\s*\{(tikzpicture|picture)\})([\s\S]*?)(\\end\s*\{\2\})/g, (all, begin, _, inside, end) => (/\\Description(?![A-Za-z])/.test(inside) ? all : begin + end));
  }

  /** Whether words stand one behind the other in a line of the paper. */
  hasWords(words) {
    this.lowered ??= this.own().map((file) => this.lines(file).map(withoutComment).join(' ').toLowerCase().replace(/[\s~]+/g, ' ')).join(' ');
    return this.lowered.includes(words.toLowerCase().replace(/\s+/g, ' '));
  }

  /** Whether anything is described in the paper with \\Description. */
  hasDescriptions() { return (this.describes ??= this.own().some((file) => this.lines(file).some((line) => /\\Description(?![A-Za-z])/.test(withoutComment(line))))); }

  /** How many pictures the source of a float has. */
  picturesIn(tex) { return [...this.withPictures(tex).matchAll(DESCRIBED)].filter((m) => m[2]).length; }

  /**
   * The author's \\Descriptions in the source of a float, as plain words, and
   * how many of its pictures and tables each is about: those typed since the
   * one before; [{ words, pictures, tables }].
   */
  descriptionsIn(source) {
    const tex = this.withPictures(source);
    const out = [];
    let since = { pictures: 0, tables: 0 };
    let isAbove = null;
    // how many subfigures and the like are open at a place
    const depthAt = (to) => (tex.slice(0, to).match(PART_BEGINS) || []).length - (tex.slice(0, to).match(PART_ENDS) || []).length;
    let seen = 0;
    let isInPart = false;
    for (const m of tex.matchAll(DESCRIBED)) {
      isAbove ??= !!m[1];
      if (!m[1]) { since[m[2] ? 'pictures' : 'tables']++; if (m[2]) { seen++; isInPart = depthAt(m.index) > 0; } continue; }
      const words = this.wordsOf(argumentsFrom(tex, m.index + m[0].length, 1).braces[0] || '');
      // {...}, which a template has there
      if (!/[\p{L}\p{N}]/u.test(words)) continue;
      const one = { words, pictures: 0, tables: 0 };
      // what stands behind parts with descriptions of their own is said of them all
      if (isInPart && !depthAt(m.index) && out.some((x) => x.isOfPart)) { out.push({ ...one, isWhole: true }); since = isAbove ? one : { pictures: 0, tables: 0 }; continue; }
      if (!isAbove) Object.assign(one, since, { from: seen - since.pictures });
      if (depthAt(m.index)) one.isOfPart = true;
      out.push(one);
      since = isAbove ? one : { pictures: 0, tables: 0 };
    }
    return out;
  }

  /**
   * What a \\cite says: who wrote it and when, as natbib notes both, or else
   * the number or name in the list of sources. It holds in every style of
   * citing.
   */
  citation(how, names) {
    this.sources ??= new Map(this.auxLines().flatMap((line) => {
      const m = /^\\bibcite\{([^{}]+)\}/.exec(line);
      const [value] = m ? groupsAt(line, m[0].length, 1) : [];
      if (value === undefined) return [];
      const [number, year = '', authors = ''] = /^\{/.test(value) ? groupsAt(value, 0, 4).map(plain) : [plain(value)];
      return [[m[1], { number, year, authors }]];
    }));
    const found = names.split(',').map((name) => this.sources.get(name.trim())).filter(Boolean);
    if (!found.length) return '';
    if (found.some((x) => !x.authors)) return `[${found.map((x) => x.number).join(', ')}]`;
    if (/^(citet|textcite|citeauthor)/i.test(how)) return found.map((x) => x.authors).join(', ');
    return `(${found.map(({ authors, year }) => (/year/i.test(how) ? year : `${authors} ${year}`.trim())).join(', ')})`;
  }

  /** LaTeX text an author typed to be heard only: no command stays. */
  wordsOf(tex) {
    // before the signs come in, whose codes are no bytes: ≈ would lose half of its own and be an H
    const text = utf8(this.expand(tex))
      .replace(/[\s~]*\\(ref|eqref|[aA]utoref|[cC]ref)\*?\s*\{([^{}]*)\}/g, (_, how, names) => names.split(',').map((name) => { const x = this.label(name.trim()); return x ? ` ${/^(ref|eqref)$/.test(how) ? '' : x.kind} ${x.number}` : ''; }).join(','))
      .replace(/\\([cC]ite[a-zA-Z]*|(?:text|paren|auto)cite)\*?\s*(?:\[[^\]]*\]\s*)*\{([^{}]*)\}/g, (_, how, names) => this.citation(how, names))
      .replace(/\$([^$]*)\$/g, (_, formula) => typedFormula(formula) ?? formula.replace(/\^\s*(\{\s*)?\\circ(?![A-Za-z])\s*\}?/g, '°').replace(/\^\s*(?:2(?!\d)|\{2\})/g, ' squared').replace(/\^/g, ' to the ').replace(/_/g, ' sub ').replace(/\\([A-Za-z]+)\s*/g, (all, name) => (plain(all + '{x}').startsWith('\\') ? ` ${SIGNS[name] || name} ` : all)));
    return plain(text).replace(/\\[A-Za-z@]+\*?/g, '').replace(/\s+/g, ' ').replace(/(?<=[([]) /g, '').replace(/ (?=[,.;:)\]](?:\s|$|[)\]]))/g, '').trim();
  }

  /** The author's commands and environments that make drawings or parts of them, as in definitions(). */
  drawingCommands() {
    if (this.drawn) return this.drawn;
    const all = this.definitions();
    const draws = (body, depth = 0) => /\\(xymatrix|ar|arrow|[rlud]{1,2}ar)(?![A-Za-z])|\\begin\s*\{(tikzcd|CD)\}|@[>V)=|]/.test(body)
      || (depth < 5 && [...body.matchAll(/\\(?:begin\s*\{([A-Za-z@]+\*?)\}|([A-Za-z@]+))/g)].some((m) => { const x = all.get(m[1] ? `begin ${m[1]}` : m[2]); return x && draws(x.body, depth + 1); }));
    this.drawn = new Map([...all].filter(([, x]) => draws(x.body)));
    return this.drawn;
  }

  /**
   * The calls of commands and environments that end at an event's place, the
   * nearest first: TeX has read each as one argument. { name, text }, `text`
   * from the command to the place.
   */
  * callsEndingAt(event) {
    const L = this.lines(event.file);
    if (!L[event.line]) return;
    // LuaTeX tells the line alone: the call ends somewhere in it
    const room = event.column ? 1 : L[event.line].length;
    let from = event.line;
    let text = L[from].slice(0, event.column || Infinity);
    // an environment that takes its body as one argument has read no more than \end
    if (/\\end$/.test(text)) text += /^\s*\{[^{}]*\}/.exec(L[from].slice(text.length))?.[0] || '';
    let first = text;
    while (text.length < 30000) {
      for (const m of [...first.matchAll(/\\(?:begin\s*\{([^{}]*)\}|(xymatrix|[A-Za-z@]+)\*?)/g)].reverse()) {
        const rest = text.slice(m.index + m[0].length);
        const at = m[2] ? argumentsFrom(rest, m[2] === 'xymatrix' ? /^[^{]*/.exec(rest)[0].length : 0).to : rest.indexOf(`\\end{${m[1]}}`) + 6 + m[1].length;
        // TeX may have looked at the next sign
        if (at < 0 || rest.length - at > room || (m[1] !== undefined && !rest.includes(`\\end{${m[1]}}`))) continue;
        yield { name: m[2] || `begin ${m[1]}`, text: text.slice(m.index) };
      }
      if (--from < 1 || event.line - from > 150) return;
      first = withoutComment(L[from]);
      text = `${first}\n${text}`;
    }
  }

  /**
   * The source of what TeX read as one argument that ends at an event's place:
   * the call of a command or an environment that holds a match of `what`, the
   * author's commands for drawings written out. '' when there is none.
   */
  readAsOne(event, what) {
    for (const { text } of this.callsEndingAt(event)) {
      const whole = this.writeOut(text, this.drawingCommands());
      if (what.test(whole)) return whole;
    }
    return '';
  }

  /** The names of \todo and of the author's commands and environments, `begin NAME`, that lead to it, however they are defined. */
  noteCommands() {
    if (this.notes) return this.notes;
    this.notes = new Set(['todo']);
    const made = [];
    for (const [file, name] of this.files.entries()) {
      if (/\.(aux|toc|tdo|bbl|out|lof|lot)$/.test(name || '') || !this.pathOf(file)) continue;
      const text = this.bare(file);
      for (const m of text.matchAll(/\\(?:(?:re|provide)?(?:new)?commandx?|(?:New|Renew|Provide|Declare)(?:Expandable)?DocumentCommand|DeclareRobustCommand|[gex]?def|let)\*?\s*(?:\{\s*)?\\([A-Za-z@]+)\s*\}?|\\(?:(?:re)?newenvironment|(?:New|Renew|Provide|Declare)DocumentEnvironment)\*?\s*\{([^{}]*)\}/g)) {
        const at = m.index + m[0].length;
        if (m[0].startsWith('\\let')) { made.push([m[1], /^\s*(?:=\s*)?\\[A-Za-z@]+/.exec(text.slice(at, at + 80))?.[0] || '']); continue; }
        const skipped = /^(?:#\d)*/.exec(text.slice(at))[0].length;
        made.push([m[1] || `begin ${m[2]}`, argumentsFrom(text, at + skipped, 2).braces.join(' ')]);
      }
    }
    for (let before = 0; before < this.notes.size;) {
      before = this.notes.size;
      for (const [name, body] of made) if ([...body.matchAll(/\\([A-Za-z@]+)/g)].some(([, x]) => this.notes.has(x))) this.notes.add(name);
    }
    return this.notes;
  }

  /** Whether a drawing with these words, made at an event's place, is the frame of a note: a \todo ends there, or stands with the same words in the argument that ends there. */
  isNoteOfAuthor(event, words) {
    const own = letters(words);
    const isSaid = (text) => {
      for (const m of text.matchAll(/\\([A-Za-z@]+)\*?/g)) {
        if (!this.noteCommands().has(m[1])) continue;
        const said = this.lettersOf(argumentsFrom(text, m.index + m[0].length, 1).braces.at(-1) || '').slice(0, 20);
        if (said && own.includes(said)) return true;
      }
      return false;
    };
    // LuaTeX tells the line alone: an environment with these words that ends there
    const isCalled = (name, text) => this.noteCommands().has(name) && (event.column || (name.startsWith('begin ') && this.lettersOf(text).includes(own.slice(0, 20))));
    for (const { name, text } of this.callsEndingAt(event)) if (isCalled(name, text) || isSaid(text)) return true;
    return false;
  }

  /** Options and file of an \adjustimage or \adjincludegraphics that ends at an event's place, or null. */
  adjustedImage(event, anywhere = false) {
    const text = [...this.lines(event.file).slice(Math.max(1, event.line - 5), event.line), this.before(event, Infinity)].join('\n');
    const [call] = [...text.matchAll(/\\(adjustimage|adjincludegraphics)\*?(?=\s*[[{])/g)].slice(-1);
    if (!call) return null;
    const { to, options, braces } = argumentsFrom(`${text}}`, call.index + call[0].length, call[1] === 'adjustimage' ? 2 : 1);
    const file = braces.at(-1);
    // LuaTeX tells the line alone
    if (!file || (anywhere ? text.slice(call.index).includes('\n') && to < text.lastIndexOf('\n') : to < text.length - 1)) return null;
    return { options: call[1] === 'adjustimage' ? braces[0] : options.join(','), file };
  }

  /** Whether the drawing made at an event's place lies over what is there already, as an arrow between two boxes: by its options, or by those in the author's command; `called`: that one, where the place is not known. */
  drawsOver(event, called = '') {
    if (!this.pathOf(event.file)) return false;
    const [, name] = /\\([A-Za-z@]+)\*?(?:\s*(?:\[[^\]]*\]|\{[^{}]*(?:\}|(?=\{)|$)))*\s*$/.exec(this.before(event, 300)) || [, !event.column && called];
    if (name === 'begin') return /(^|,)\s*overlay\s*(,|$)/.test(this.optionsOf(event).join(','));
    const isOver = (body, depth) => /\\begin\s*\{tikzpicture\}\s*\[[^\]]*\boverlay\b/.test(body) || (depth < 3 && [...body.matchAll(/\\([A-Za-z@]+)/g)].some(([, x]) => { const inner = this.bodyOf(x); return !!inner && inner !== body && isOver(inner, depth + 1); }));
    return !!name && isOver(this.bodyOf(name), 0);
  }

  /** What a command of the author's own stands for; '' for others. */
  bodyOf(name) { return this.definitions().get(name)?.body || ''; }

  /** Whether ln typed as two letters is the logarithm: the paper has \ln too, or no l by itself, or an l times it and n only as an index. */
  typesLogarithm() {
    if (this.hasLogarithm === undefined) {
      const parts = [...this.partsInFormulas(false)].join('\n');
      const isAlone = (letter, before = '') => new RegExp(`${before}(?<![A-Za-z\\\\])${letter}(?![A-Za-z])`).test(parts);
      // l·ln(2^l − 1): nobody writes the square of a length so
      const isBesideLength = /(?<![A-Za-z\\])l\s*(?:_\s*(?:\{[^{}]*\}|\w)\s*)?(?:\*|\\cdot(?![A-Za-z])|\\times(?![A-Za-z]))\s*ln\s*(?:\\left\s*)?\(/.test(parts);
      this.hasLogarithm = /\\ln(?![A-Za-z])/.test(parts) || !isAlone('l') || (isBesideLength && !isAlone('n', '(?<![_^]\\s*(?:\\{\\s*)?)'));
    }
    return this.hasLogarithm;
  }

  /** The names the commands in a formula write, with those of the commands they hold. */
  namesInCalls(tex, depth = 3) {
    const given = this.namesGiven();
    const found = new Set();
    for (const [, name] of tex.matchAll(/\\([A-Za-z]+)/g)) {
      const body = this.definitions().get(name)?.body;
      if (!body || body.length > 400) continue;
      for (const [word] of body.replace(/\\[A-Za-z@]+\*?/g, ' ').matchAll(/(?<![A-Za-z])[A-Za-z]{2,5}(?![A-Za-z])/g)) if (given.has(word)) found.add(word);
      if (depth) for (const word of this.namesInCalls(body, depth - 1)) found.add(word);
    }
    return found;
  }

  /** Whether the author sets two upright letters each by itself, {\\mathrm{m}}\\mathrm{K}^{-1}, or the first with a command of its own, \\ii\\Gi: then they are no word. */
  setsApart(one, other) {
    const key = `${one} ${other}`;
    this.apart ??= new Map();
    if (!this.apart.has(key)) {
      const FACE = String.raw`\\(?:mathrm|text|textrm|rm)(?![A-Za-z])\s*(?:\{\s*)?`;
      const parts = [...this.partsInFormulas(false, true)].join('\n');
      const isOwnCommand = one === 'i' && /^[A-Z]$/.test(other) && [...this.definitions().values()].some(({ body, count }) => !count && new RegExp(`^[\\s{]*(?:\\\\ensuremath\\s*\\{\\s*)?${FACE}i[\\s}]*$`).test(body || ''));
      this.apart.set(key, (isOwnCommand && !new RegExp(`\\{\\s*i${other}`).test(parts)) || new RegExp(`${FACE}${one}\\s*\\}+\\s*(?:\\{\\s*)?${FACE}${other}(?![A-Za-z])`).test(parts));
    }
    return this.apart.get(key);
  }

  /** The words the author's commands without a parameter stand for, as the Norm of \newcommand{\Normi}{Norm_i}. */
  wordsInDefinitions() {
    this.inDefinitions ??= [...new Set([...this.definitions().values()].filter(({ body, count }) => body && !count).flatMap(({ body }) => body.replace(/\\[A-Za-z@]+\*?/g, ' ').match(/[A-Za-z]{3,}/g) || []))].filter((w) => w.length > 3 || (/^[A-Z][a-z]{2}$/.test(w) && this.isWord(w)));
    return this.inDefinitions;
  }

  /** An \adjustimage as if it were an \includegraphics: its options stand in braces. */
  asPicture(event) {
    const [options, file] = this.argumentsOf(event, 2)?.braces || [];
    return file === undefined ? event : { ...event, text: `G [${options}]{${file}}` };
  }

  /** The arguments of \title and its like in the author's files. */
  titles() { return this.firstArguments(/^[^%]*\\(?:title|icmltitle|Title|papertitle|mytitle)(?![A-Za-z])/); }

  /** [the argument of \chapter] in a source with one \chapter, else []. */
  onlyChapter() {
    const all = this.firstArguments(/^[^%]*\\chapter\*?(?![A-Za-z])/);
    return all.length === 1 ? all : [];
  }

  /** The first argument of each command that `command` matches from the start of its line. */
  firstArguments(command) {
    const out = [];
    for (const file of this.own()) {
      this.lines(file).forEach((text, line) => {
        const m = command.exec(text);
        const s = m && this.argumentsAt({ file, line, column: m[0].length, place: 0 }, 1)?.braces[0];
        if (s) out.push(s);
      });
    }
    return out;
  }
}

/** The place in `text` after the arguments that begin at `at`, and the arguments: { to, options, braces }. */
function argumentsFrom(text, at, want = Infinity) {
  const options = [];
  const braces = [];
  let to = at;
  while (braces.length < want) {
    const [blank] = /^(?:\s|%[^\n]*\n)*/.exec(text.slice(to, to + 400));
    const open = text[to + blank.length];
    if (open !== '{' && !(open === '[' && !braces.length)) break;
    const from = to + blank.length + 1;
    let depth = 0;
    let i = from;
    for (; i < text.length; i++) {
      if (text[i] === '\\') { i++; continue; }
      if (!depth && text[i] === (open === '{' ? '}' : ']')) break;
      if (text[i] === '{') depth++;
      else if (text[i] === '}') depth--;
    }
    if (i >= text.length) break;
    (open === '{' ? braces : options).push(text.slice(from, i));
    to = i + 1;
  }
  return { to, options, braces };
}

/** An argument without what hyperref's \texorpdfstring keeps for the bookmarks. */
function asTypeset(argument) {
  let tex = argument;
  for (let at, n = 0; n < 50 && (at = tex.lastIndexOf('\\texorpdfstring')) >= 0; n++) {
    const { braces, to } = argumentsFrom(tex, at + 15, 2);
    if (braces.length < 2) return argument;
    tex = tex.slice(0, at) + braces[0] + tex.slice(to);
  }
  return tex;
}

const none = () => new Set();
const no = () => false;
gathers(Source, {
  codeEnvironments: none, listFiles: none, words: () => new Map(), usesAxodraw: no, namesInBold: none, decimals: none, measured: none, hasDecimalComma: no, wordsInFormulas: () => [], indexed: none, hasNotedNumbers: no,
  namesOfFunctions: none, wordsInIndices: none, counters: () => ({ counts: new Set(), pairs: new Set() }), namesWithDigit: none, namesWithIndex: () => [], argumentsOfNames: none, namesGiven: () => new Map(), wordsAsTyped: none,
  saysBold: no, phrasesInFormulas: () => new Map(), definitions: () => new Map(), hasDescriptions: no, drawingCommands: none, noteCommands: none, typesLogarithm: no, wordsInDefinitions: () => [], titles: () => [], onlyChapter: () => [], namesEndingInDigits: none,
});

module.exports = { asTypeset, within, groupsAt, withoutAsides, Source, argumentsFrom, argumentsInText, plain, letters, lineCounter, groupTeller, uncommented, withoutComment, CAPTION_WORDS };
