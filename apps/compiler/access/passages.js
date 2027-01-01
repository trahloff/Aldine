/**
 * The languages of passages: what \foreignlanguage, \selectlanguage and the
 * environments of babel and polyglossia say in the source about the place a
 * character comes from or TeX itself said of it, and for what is left the script
 * it is written in.
 */
const { placeOf } = require('./record.js');
const { withoutComment, letters } = require('./source.js');
const { countWordsOf, hasOthersLetters, hasWordsOf, hasYear, languageOfFew, languageOfTitle, otherLanguage, tagOf, titleOf } = require('./languages.js');
const { englishTitle, isEnglishLine } = require('./entrytitles.js');
const { isText, element, leaf, isInline, piecesOf, textOf, textPieces, wordsOf, each } = require('./elements.js');

const CALL = /\\foreignlanguage\*?\s*(?:(?:\[[^\]]*\])\s*)?\{([^{}]*)\}\s*\{|\\text([a-z]+)\s*(?:(?:\[[^\]]*\])\s*)?\{|\\selectlanguage\s*(?:(?:\[[^\]]*\])\s*)?\{([^{}]*)\}|\\begin\s*\{(otherlanguage|[a-z]+)(\*?)\}(?:\s*(?:(?:\[[^\]]*\])\s*)?\{([^{}]*)\})?/g;

/** Languages a document says it has: options of babel, commands of babel and polyglossia. */
const DECLARED = /\\usepackage\s*\[([^\]]*)\]\s*\{babel\}|\\(?:setmainlanguage|setdefaultlanguage|setotherlanguages?|babelprovide)\s*(?:(?:\[[^\]]*\])\s*)?\{([^{}]*)\}/g;

/** Scripts one language has nearly alone, and the ones of many, whose language nobody can tell. */
const SCRIPTS = [
  ['he', /\p{Script=Hebrew}/u], ['th', /\p{Script=Thai}/u], ['ko', /\p{Script=Hangul}/u], ['ja', /[\p{Script=Hiragana}\p{Script=Katakana}]/u], ['el', /\p{Script=Greek}/u],
  ['ta', /\p{Script=Tamil}/u], ['te', /\p{Script=Telugu}/u], ['kn', /\p{Script=Kannada}/u], ['ml', /\p{Script=Malayalam}/u], ['gu', /\p{Script=Gujarati}/u], ['si', /\p{Script=Sinhala}/u],
  ['ka', /\p{Script=Georgian}/u], ['hy', /\p{Script=Armenian}/u], ['km', /\p{Script=Khmer}/u], ['lo', /\p{Script=Lao}/u], ['my', /\p{Script=Myanmar}/u],
  ['und-Arab', /\p{Script=Arabic}/u], ['und-Cyrl', /\p{Script=Cyrillic}/u], ['und-Deva', /\p{Script=Devanagari}/u], ['und-Beng', /\p{Script=Bengali}/u], ['und-Hani', /\p{Script=Han}/u],
];
/** Languages by the script they are written in, where it is not the Latin one: for the document's own. */
const WRITTEN_IN = { ar: 'Arab', fa: 'Arab', ur: 'Arab', ru: 'Cyrl', uk: 'Cyrl', be: 'Cyrl', bg: 'Cyrl', mk: 'Cyrl', sr: 'Cyrl', hi: 'Deva', bn: 'Beng', zh: 'Hani', ja: 'Hani' };
const primary = (tag) => tag.split('-')[0];

/** The language of a word by its script; null for Latin letters and for the document's own, undefined for digits, signs and one letter alone. */
function byScript(word, document) {
  const letters = word.match(/\p{L}/gu) || [];
  // a Greek letter or two are signs
  if (letters.length < 2 && !/[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(word)) return /[\p{Script=Latin}\p{Script=Greek}]/u.test(word) ? null : undefined;
  for (const [tag, is] of SCRIPTS) {
    if (letters.filter((c) => is.test(c)).length <= letters.length / 2) continue;
    if (tag === 'el' && letters.length < 3) return null;
    const own = primary(document);
    return tag === own || tag.slice(4) === WRITTEN_IN[own] ? null : tag;
  }
  return null;
}

/** Behind the brace that closes the one opened before `at`. */
function closing(text, at) {
  for (let depth = 1; at < text.length; at++) {
    if (text[at] === '\\') at++;
    else if (text[at] === '{') depth++;
    else if (text[at] === '}' && !--depth) return at;
  }
  return text.length;
}

/** Where the group or the environment around `at` ends. */
function endOfGroup(text, at) {
  let depth = 0;
  const step = /\\(begin|end)\s*\{|\\[\s\S]|[{}]/g;
  step.lastIndex = at;
  for (let m; (m = step.exec(text));) {
    if (m[1]) step.lastIndex = closing(text, m.index + m[0].length) + 1;
    if (m[0] === '{' || m[1] === 'begin') depth++;
    else if ((m[0] === '}' || m[1] === 'end') && --depth < 0) return m.index;
  }
  return text.length;
}

/** What is only shown, not done: listings and \verb. */
const SHOWN = /\\begin\s*\{(verbatim\*?|[BL]?Verbatim\*?|lstlisting|minted|comment|filecontents\*?)\}[\s\S]*?\\end\s*\{\1\}|\\(?:verb|lstinline)\*?([^\sa-zA-Z{*])[^\n]*?\2/g;

/** `languageOf(piece)`: the tag of the passage a character of the text belongs to, or null. */
class Passages {
  /** `source`: source.js; `document`: the document's language; `record`: record.js. */
  constructor(source, document, record) {
    this.source = source;
    this.document = document;
    this.files = new Map();
    /** The languages TeX itself told of its characters: no place in the source is needed for these. */
    this.told = new Set();
    /** The languages an author went into and never left. */
    this.left = new Set();
    for (const { pieces } of record.streams) for (const p of pieces) if (p.language) this.told.add(tagOf(p.language));
  }

  /** The one language of a script ("Arab") the source names, or null. */
  namedIn(script) {
    if (!this.named) {
      this.named = new Set();
      for (const file of this.source.own()) {
        for (const r of this.ranges(file)) this.named.add(r.tag);
        for (const [, options, names] of this.source.bare(file).matchAll(DECLARED)) for (const n of (options ?? names).split(',')) this.named.add(tagOf(n.trim()));
      }
    }
    const of = [...this.named].filter((tag) => tag && WRITTEN_IN[primary(tag)] === script);
    return of.length === 1 ? of[0] : null;
  }

  /** The language of a word that only its script tells, or null. */
  byScript(word) {
    const tag = byScript(word, this.document);
    return tag?.startsWith('und-') ? this.namedIn(tag.slice(4)) : tag;
  }

  /** [{ from, to, tag }] of a file, the inner ones last. */
  ranges(file) {
    if (this.files.has(file)) return this.files.get(file);
    const out = [];
    this.files.set(file, out);
    const lines = this.source.lines(file).map(withoutComment);
    const text = lines.join('\n').replace(SHOWN, (s) => s.replace(/[^\n]/g, ' '));
    if (!/\\(foreignlanguage|selectlanguage|text[a-z]|begin)/.test(text)) return out;
    const starts = [0];
    for (const l of lines) starts.push(starts[starts.length - 1] + l.length + 1);
    const place = (at) => {
      let [a, b] = [0, lines.length - 1];
      while (a < b) { const m = (a + b + 1) >> 1; if (starts[m] <= at) a = m; else b = m - 1; }
      return placeOf(a, at - starts[a]);
    };
    for (const m of text.matchAll(CALL)) {
      const [all, foreign, named, selected, environment, , option] = m;
      const behind = m.index + all.length;
      if (selected !== undefined) {
        out.push({ from: place(behind), to: place(endOfGroup(text, behind)), tag: tagOf(selected) });
        continue;
      }
      const tag = tagOf(foreign ?? named ?? (environment === 'otherlanguage' ? option || '' : environment));
      if (!tag) continue;
      // TeX has read the closing brace before it sets a word of the argument
      let to = foreign !== undefined || named !== undefined ? closing(text, behind) + 1 : text.indexOf(`\\end{${environment}`, behind);
      if (to < 0) to = text.length;
      // \\emph{\\foreignlanguage{english}{…}}: TeX has read that brace too
      else if (foreign !== undefined || named !== undefined) while (text[to] === '}') to++;
      out.push({ from: place(behind), to: place(to), tag });
    }
    return out;
  }

  /** The tag that holds at a place of a file, or where the file is read from. */
  languageAt(file, place, depth = 0) {
    let tag;
    for (const r of this.ranges(file)) if (place > r.from && place <= r.to) ({ tag } = r);
    const call = tag === undefined && depth < 5 && this.callOf(file);
    return call ? this.languageAt(call.file, call.place, depth + 1) : tag;
  }

  /** Where a file is read by \input, \include or \subfile: { file, place }, or null when that is nowhere, or in several places. */
  callOf(file) {
    if (!this.calls) {
      this.calls = new Map();
      const names = new Map(this.source.own().map((f) => [this.source.files[f].replace(/^\.\//, '').replace(/\.tex$/, ''), f]));
      for (const f of this.source.own()) this.source.lines(f).forEach((line, n) => {
        for (const m of withoutComment(line).matchAll(/\\(?:input|include|subfile)\s*\{\s*(?:\.\/)?([^{}]+?)(?:\.tex)?\s*\}/g)) {
          const read = names.get(m[1]);
          if (read !== undefined && read !== f) this.calls.set(read, this.calls.has(read) ? null : { file: f, place: placeOf(n, m.index) });
        }
      });
    }
    return this.calls.get(file) || null;
  }

  languageOf(piece) {
    let tag = tagOf(piece.titled || piece.language || '');
    if (!tag) {
      tag = this.languageAt(piece.file, piece.place);
      if (this.told.has(tag)) return null;
    }
    return tag && tag !== this.document && !this.left.has(tag) ? tag : null;
  }

  /**
   * \\selectlanguage{english} before the abstract, and no way back: a language
   * most paragraphs under it are not in, but in that of the document, counts for
   * nothing, and the words tell it everywhere.
   */
  leave(paragraphs) {
    const found = new Map();
    for (const x of paragraphs) {
      const first = piecesOf(x).find((p) => isText(p) && LETTER.test(p.text));
      const tag = first && this.languageOf(first);
      const words = tag && wordsAt(x);
      if (!tag || primary(tag) === primary(this.document) || words.split(' ').length < TELLS) continue;
      if (!found.has(tag)) found.set(tag, { own: 0, others: 0 });
      const other = otherLanguage(words, tag);
      if (other && primary(other) === primary(this.document)) found.get(tag).own++;
      else if (otherLanguage(words, this.document)) found.get(tag).others++;
    }
    for (const [tag, { own, others }] of found) if (own > 2 && own > 2 * others) this.left.add(tag);
  }
}

const LETTER = /[\p{L}\p{M}]/u;
/** The names of an abstract that one language has. */
const HEADS = { en: /^(abstract|summary|references|acknowledge?ments?)[^\p{L}]*$/iu, de: /^(zusammenfassung|kurzfassung)\W*$/i, fr: /^résumé\W*$/i, es: /^resumen\W*$/i, it: /^(sommario|riassunto)\W*$/i, pt: /^resumo\W*$/i, nl: /^samenvatting\W*$/i, pl: /^streszczenie\W*$/i, da: /^(resumé|sammenfatning)\W*$/i, sv: /^sammanfattning\W*$/i, cs: /^(abstrakt|souhrn)\W*$/i, tr: /^özet\W*$/i };
/** How a paragraph of key words begins that one language has. */
const KEY_WORDS = { en: /^(index terms|key ?words|jel classification|(?:\d{4} )?mathematics subject classification)(?!\p{L})/iu, de: /^(schlagw[oö]rter|schlüsselwörter|stichwörter)(?!\p{L})/iu, fr: /^mots[- ]cl[ée]s?(?!\p{L})/iu, es: /^palabras clave(?!\p{L})/iu, it: /^parole chiave(?!\p{L})/iu, pt: /^palavras[- ]chave(?!\p{L})/iu, nl: /^(trefwoorden|sleutelwoorden)(?!\p{L})/iu, pl: /^słowa kluczowe(?!\p{L})/iu, da: /^nøgleord(?!\p{L})/iu, sv: /^nyckelord(?!\p{L})/iu, cs: /^klíčová slova(?!\p{L})/iu, tr: /^anahtar (?:kelimeler|sözcükler)(?!\p{L})/iu };
/** "Primario: 11G05; Secundario: 14G05" behind the label of amsart, which is English. */
const CLASSED = /(?<!\p{L})(?:prim[aá]ri[oa]s?|secund[aá]ri[oa]s?|secondari[oa]|primaires?|secondaires?|primär|sekundär)(?!\p{L})/iu;
/** Elements whose words are no language: a formula's are said by its description. */
const NO_WORDS = new Set(['Formula', 'Figure', 'Code', 'TOC']);

/**
 * Writes `language` on the elements in another language than the document's:
 * on a block that is so as a whole, else on a Span around the words. A
 * language only the script speaks for and that nobody can name is left out.
 */
function markLanguages(doc, passages) {
  passages.leave(doc.filter((x) => x.role === 'P'));
  /** The pieces of a leaf in runs of one language: { language, pieces }. */
  const runs = (pieces) => {
    const words = [];
    for (const p of pieces) {
      if (p.space || !words.length) words.push({ pieces: [], language: null });
      words[words.length - 1].pieces.push(p);
    }
    // the English half alone of \\foreignlanguage{english}{Top-Down}"=Prinzip
    for (let i = 0; i < words.length; i++) {
      const { pieces: own } = words[i];
      const lettered = own.filter((p) => isText(p) && LETTER.test(p.text));
      if (lettered.length < 2 || !own.some((p) => /[-\u2010\u2011]/.test(p.text)) || passages.languageOf(lettered[0]) === passages.languageOf(lettered.at(-1))) continue;
      const first = passages.languageOf(lettered[0]);
      const change = own.indexOf(lettered.find((p) => passages.languageOf(p) !== first));
      const cut = own.slice(0, change).findLastIndex((p) => /[-\u2010\u2011]/.test(p.text)) + 1;
      if (cut) words.splice(i, 1, { pieces: own.slice(0, cut), language: null }, { pieces: own.slice(cut), language: null });
    }
    for (const w of words) {
      const letters = w.pieces.filter((p) => isText(p) && LETTER.test(p.text));
      w.language = letters.length ? passages.languageOf(letters[0]) || passages.byScript(letters.map((p) => p.text).join('')) : undefined;
    }
    for (let i = words.length - 1, next; i >= 0; i--) next = words[i].next = words[i].language === undefined ? next : words[i].language;
    const out = [];
    for (const w of words) {
      const last = out[out.length - 1];
      // a number or a sign between two words of a language belongs to it
      const language = w.language ?? (w.language === undefined && last?.language && w.next === last.language ? w.next : null);
      if (last?.language === language) for (const p of w.pieces) last.pieces.push(p);
      else out.push({ language, pieces: w.pieces });
    }
    return out;
  };
  const isLettered = (x) => !NO_WORDS.has(x.role) && (x.pieces ? x.pieces.some((p) => isText(p) && LETTER.test(p.text)) : (x.kids || []).some(isLettered));
  const visit = (x) => {
    if (x.role === 'Formula') {
      // the words of a formula are told in the language of the passage, also in a cell that has nothing else
      const first = piecesOf(x).find((p) => isText(p) && p.text);
      const language = first && passages.languageOf(first);
      if (language) x.passage = language;
      return;
    }
    if (NO_WORDS.has(x.role)) return;
    for (const k of x.kids) if (!k.pieces) visit(k);
    const kids = x.kids.map((k) => (k.pieces ? runs(k.pieces) : k));
    const flat = kids.flat();
    // a link to 3.2 has no language of its own, nor has a sign with words of ours, the box behind a proof
    const said = flat.filter((r) => (r.role ? !NO_WORDS.has(r.role) && !(r.role === 'Span' && r.alt) && (!!r.language || isLettered(r)) : isLettered(r)));
    if (x.kids.every((k) => k.pieces || isInline(k)) && said[0]?.language && said.every((r) => r.language === said[0].language)) { x.language = said[0].language; return; }
    if (!x.kids.every(isInline) || !flat.some((r) => r.language)) return;
    x.kids = kids.flatMap((k) => (Array.isArray(k) ? k.map((r) => (r.language ? element('Span', [leaf(r.pieces)], { language: r.language }) : leaf(r.pieces))) : [k]));
  };
  doc.forEach(visit);
  // an abstract in another language, of which the source says nothing
  const paragraphs = (x) => (/^(P|H\d)$/.test(x.role) ? [x] : /^(L|LI|LBody|BlockQuote|Sect)$/.test(x.role) ? x.kids.filter((k) => k.role).flatMap(paragraphs) : []);
  const mark = (x, i, of) => {
    if (x.language || x.kids.some((k) => k.language && !k.alt)) return;
    // the key words below it have no small words to tell their language
    const before = doc[i - 1];
    if (before?.role === 'P' && before.isGuessed && KEY_WORDS[before.language.slice(0, 2)]?.test(textOf(x))) { x.language = before.language; return; }
    if (of === 'list' && markEntry(x, passages.document)) return;
    const tag = otherLanguage(x.kids.filter((k) => !NO_WORDS.has(k.role)).map((k) => (k.pieces ? wordsOf(k.pieces) : textOf(k))).join(' '), passages.document, of);
    if (!tag) return;
    x.language = tag;
    x.isGuessed = true;
    const above = doc[i - 1];
    if (/^(?:H\d|P)$/.test(above?.role || '') && !above.language && HEADS[tag.slice(0, 2)]?.test(textOf(above).normalize('NFC'))) above.language = tag;
  };
  doc.forEach((x, i) => paragraphs(x).forEach((p) => mark(p, i, x.role === 'L' ? 'list' : /^H/.test(x.role) ? 'heading' : '')));
  each(doc, (x) => { if (x.role === 'Note') x.kids.filter((k) => k.role === 'P').forEach((p) => mark(p, undefined, hasYear(textOf(p)) ? 'list' : '')); });
  markShort(doc, passages.document);
  if (primary(passages.document) !== 'en') markShown(doc, passages.document);
  // formulas, keys of colours and pictures without the author's words are described in English
  const describe = (x, language) => {
    if (x.alt && (x.role === 'Formula' || x.key || x.isUndescribed || x.isBox || x.isOfMark) && primary(language) !== 'en') x.language = 'en-US';
    else for (const k of x.kids) if (!k.pieces) describe(k, x.language || language);
  };
  doc.forEach((x) => describe(x, passages.document));
}

/** The words of an element, without its formulas and pictures. */
const wordsAt = (x) => x.kids.filter((k) => !NO_WORDS.has(k.role) && k.role !== 'Note').map((k) => (k.pieces ? wordsOf(k.pieces) : k.kids ? wordsAt(k) : '')).join(' ').replace(/\s+/g, ' ').trim();
/** The word before the last of several names. */
const JOINED = /(?<!\p{L})(?:and|und|y|e|et|en)(?=\s+\p{Lu})/gu;
/** A line of a program, whose "if" and "for" are of no language: X:=[seq(i)]; and apply(delta,t,s): for t */
const PROGRAM = /:=|\p{L}\p{N}*\([^()]*\)\s*[;:]|(?<!\p{L})od\s*[;:]/u;
/** A date as \\today gives it: (Dated: November 14, 2023). */
const DATE = /^\(?(?:Dated: )?(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}\)?$/;
/** What templates and authors leave in English in a paper of any language, too short to tell its language. */
const SET_IN_ENGLISH = /^(?:a preprint|[*†‡]?\s*(?:corresponding authors?|(?:these|both|all) authors contributed equally(?: to this work)?|equal contributions?))[.:]?$/i;
/** The tag of a language where it is not its name twice. */
const TAGS = { en: 'en-US', da: 'da-DK', sv: 'sv-SE', cs: 'cs-CZ', pt: 'pt' };
/** Tells the English title of an entry in a list of references, or all of the entry where nothing in it is of the paper's language; whether it has one. */
function markEntry(x, document) {
  const pieces = x.kids.flatMap((k) => (NO_WORDS.has(k.role) ? [] : piecesOf(k))).filter((p) => isText(p) && p.text && !p.soft);
  let said = '';
  const places = pieces.map((p) => { if (said && (p.space || (p.newline && p.space !== false))) said += ' '; const from = said.length; said += p.text; return from; });
  if (!hasYear(said)) return false;
  const title = englishTitle(said, document);
  if (!title) return false;
  if (title.isAll) { x.language = 'en-US'; return true; }
  const own = new Set(pieces.filter((p, i) => places[i] >= title.from && places[i] < title.to));
  const isOfTitle = (p) => own.has(p);
  const parts = x.kids.flatMap((k) => {
    if (!k.pieces) return [{ k, isIn: piecesOf(k).some(isOfTitle) }];
    const [from, to] = [k.pieces.findIndex(isOfTitle), k.pieces.findLastIndex(isOfTitle) + 1];
    return from < 0 ? [{ k, isIn: false }] : [[0, from, false], [from, to, true], [to, k.pieces.length, false]].filter(([a, b]) => b > a).map(([a, b, isIn]) => ({ k: leaf(k.pieces.slice(a, b)), isIn }));
  });
  const [from, to] = [parts.findIndex((y) => y.isIn), parts.findLastIndex((y) => y.isIn) + 1];
  if (from < 0) return false;
  const kids = parts.map(({ k }) => k);
  x.kids = [...kids.slice(0, from), element('Span', kids.slice(from, to), { language: 'en-US' }), ...kids.slice(to)];
  return true;
}
/** Three key words and more, between commas or strokes. No word begins or ends with a blank: else each comma doubles the time. */
const LISTED = /^[^\s.:;,/·•][^.:;,/·•]{1,58}[^\s.:;,/·•](?:\s*[,;/·•]\s*[^\s.:;,/·•][^.:;,/·•]{1,58}[^\s.:;,/·•]){2,}\.?$/u;

/** Gives the words a paragraph begins with a language of their own. */
function markBegin(x, label, language) {
  const [first] = x.kids;
  let said = '';
  for (const [i, p] of (first?.pieces || []).entries()) {
    said += (i && (p.newline || p.space) ? ' ' : '') + (p.text || '');
    if (said.trim() !== label) continue;
    x.kids = [element('Span', [leaf(first.pieces.slice(0, i + 1))], { language }), leaf(first.pieces.slice(i + 1)), ...x.kids.slice(1)].filter((k) => !k.pieces || k.pieces.length);
    return;
  }
}

/** From so many words on the language of a paragraph is known for its neighbours. */
const TELLS = 15;

/**
 * The language of what has too few words for a sure guess: a title, a sentence
 * set apart, and the headings, tables and captions between paragraphs of
 * another language than the document's.
 */
function markShort(doc, document) {
  const blocks = [];
  const collect = (x, of) => {
    if (/^(P|H\d|Caption)$/.test(x.role)) blocks.push({ x, of, words: wordsAt(x) });
    // the key words of amsart
    else if (x.role === 'Note') for (const k of x.kids) { if (k.role === 'P') collect(k, 'note'); }
    else if (/^(L|LI|LBody)$/.test(x.role)) for (const k of x.kids) { if (k.role) collect(k, 'list'); }
    else if (x.role === 'BlockQuote') for (const k of x.kids) { if (k.role) collect(k, of); }
    // a table or a picture with its caption
    else if (/^(Sect|Table)$/.test(x.role)) {
      blocks.push({ x, of: 'float', words: wordsAt(x) });
      // the lines of an algorithm, each by itself
      if (x.role === 'Sect') for (const k of x.kids) if (k.role === 'L') collect(k, 'list'); else if (k.role === 'P') collect(k, 'box');
    }
  };
  for (const x of doc) collect(x, '');
  // words of the writer's own for a sign tell nothing of the text around it
  const hasLanguage = (x) => !!x.language || x.kids.some((k) => !k.alt && (k.language || (k.kids && !NO_WORDS.has(k.role) && hasLanguage(k))));
  const isOpen = ({ x, words }) => !hasLanguage(x) && !PROGRAM.test(words);
  const tell = ({ x }, tag) => { x.language = tag; };
  // \\selectlanguage{english} before \\title{Uma ferramenta} and the names and places below it
  let leftByTitle = null;
  const isOwnIn = ({ x, words }) => {
    const [own, others] = [countWordsOf(words, document, x.language), countWordsOf(words, x.language, document)];
    return own > 2 * others || (!others && x.language === leftByTitle && x.role === 'P' && words.split(' ').length < TELLS && !DATE.test(words) && !SET_IN_ENGLISH.test(words) && !KEY_WORDS[primary(x.language)]?.test(words));
  };
  blocks.forEach((b, i) => {
    if (b.of !== 'note' && (/^H[2-9]$/.test(b.x.role) || b.words.split(' ').length >= TELLS) && b.x.role !== 'H1') leftByTitle = null;
    // behind \\selectlanguage or in the group of another language: the words may know better
    if (b.x.language && !b.x.isGuessed && b.of !== 'list' && b.of !== 'float') { const tag = b.words.split(' ').length > 7 && languageOfFew(b.words, b.x.language); if (tag) tell(b, tag); else if (primary(b.x.language) !== primary(document) && isOwnIn(b)) { if (/^H1?$/.test(b.x.role)) leftByTitle = b.x.language; each([b.x], (y) => { if (y.passage === b.x.language) delete y.passage; }); delete b.x.language; } return; }
    if (!isOpen(b)) return;
    // a sentence broken by \\\\ into two paragraphs
    // the key words have no small words: below their heading, or behind it in the same line
    const last = blocks[i - 1];
    if (/^H\d$/.test(last?.x.role || '') && b.x.role === 'P' && last.x.language && KEY_WORDS[last.x.language.slice(0, 2)]?.test(last.words) && !hasWordsOf(b.words, document, last.x.language)) { tell(b, last.x.language); return; }
    // what the class or \\today set in English above a paper in another language
    if (primary(document) !== 'en' && ((/^H\d$/.test(b.x.role) && /^(?:abstract|references|acknowledge?ments?|key ?words|index terms)[.:]?$/i.test(b.words)) || SET_IN_ENGLISH.test(b.words) || DATE.test(b.words))) { tell(b, 'en-US'); return; }
    // the note of a title: "Electronic address: …" with the subject classes and the key words behind it
    if (b.of === 'note' && primary(document) !== 'en' && /(?<!\p{L})(?:Mathematics Subject Classification|Key ?words and phrases)\s*[:.]/iu.test(b.words) && !CLASSED.test(b.words) && !hasWordsOf(b.words, document, 'en') && !hasOthersLetters(b.words, 'en')) { tell(b, 'en-US'); return; }
    const ofKeys = b.x.role === 'P' && Object.keys(KEY_WORDS).find((l) => KEY_WORDS[l].test(b.words));
    // "Index Terms—" of a class above words of the paper's own language
    const label = ofKeys && primary(document) !== ofKeys && KEY_WORDS[ofKeys].exec(b.words)[0] + (/^[^.:]*?\s(?:and|or) phrases(?=[.:])/i.test(b.words) ? ' and phrases' : '');
    if (label && (hasWordsOf(b.words.slice(label.length), document, ofKeys) || hasOthersLetters(b.words.slice(label.length).toLowerCase(), ofKeys)) && !CLASSED.test(b.words)) { markBegin(b.x, label, TAGS[ofKeys] || `${ofKeys}-${ofKeys.toUpperCase()}`); return; }
    if (ofKeys && primary(document) !== ofKeys && b.words.split(' ').length > 3 && !hasWordsOf(b.words, document, ofKeys) && !CLASSED.test(b.words)) { tell(b, TAGS[ofKeys] || `${ofKeys}-${ofKeys.toUpperCase()}`); return; }
    const parts = [b];
    const isPart = (y) => y?.of === '' && y.x.role === 'P' && isOpen(y);
    while (parts.length < 6 && isPart(parts.at(-1)) && parts.at(-1).words && !/[.?!:;]$/.test(parts.at(-1).words) && isPart(blocks[i + parts.length]) && /^[\p{Ll}(]/u.test(blocks[i + parts.length].words)) parts.push(blocks[i + parts.length]);
    if (parts.length > 1) {
      const tag = languageOfFew(parts.map((y) => y.words).join(' '), document);
      if (tag) { for (const y of parts) tell(y, tag); return; }
    }
    const tag = languageOfFew(b.words, document, /^(list|note)$/.test(b.of) && hasYear(b.words) ? 2 : 3) || (b.of === 'list' && hasYear(b.words) && languageOfTitle(b.words, document));
    if (tag) tell(b, tag);
  });
  // "Dry walls / Water / Cost" below the summary in another language, as the paper's own key words stand below its own summary
  const isSummary = (b) => b?.x.role === 'P' && b.of === '' && b.words.split(' ').length > 2 * TELLS;
  const areKeys = (b) => b?.x.role === 'P' && b.of === '' && b.words.length < 600 && b.words.split(' ').length < 40 && LISTED.test(b.words);
  const own = blocks.findIndex((b, i) => areKeys(b) && isOpen(b) && isSummary(blocks[i - 1]) && !blocks[i - 1].x.language);
  if (own > 0) blocks.slice(0, own + 12).forEach((b, i) => {
    const { language, isGuessed } = blocks[i - 1]?.x || {};
    if (i > own && areKeys(b) && isOpen(b) && isSummary(blocks[i - 1]) && isGuessed && !hasWordsOf(b.words, document, language) && !hasOthersLetters(b.words.toLowerCase(), language)) tell(b, language);
  });
  // the nearest paragraph before and behind it that tells its language: null where that is the document's
  const count = (b) => b.words.split(' ').length;
  const tells = (b) => b.x.role === 'P' && b.of !== 'note' && count(b) >= TELLS && !(b.of === 'list' && hasYear(b.words));
  const nearest = (list) => { let last = null; return list.map((b) => { const now = last; if (tells(b)) last = b.x.language || null; return now; }); };
  const title = blocks.find((b) => b.x.role === 'H1')?.x;
  const [above, below] = [nearest(blocks), nearest([...blocks].reverse()).reverse()];
  blocks.forEach((b, i) => {
    if (!isOpen(b) || !/\p{L}{3}/u.test(b.words) || (b.x.role === 'P' && count(b) >= TELLS) || (b.of === 'list' && hasYear(b.words))) return;
    const [before, behind] = [above[i], below[i]];
    // the title stands before an abstract in any language: only words of its own tell
    if (b.x === title && !hasWordsOf(b.words, behind || document, document)) return;
    // a name in a line of its own is of no language
    // nor is one with others, where the class sets "and" before the last
    const own = b.words.replace(JOINED, ' ');
    const isOf = (tag) => !!tag && !hasWordsOf(b.words, document, tag) && !hasOthersLetters(b.words, tag) && (b.x.role !== 'P' || hasWordsOf(own, tag, document));
    if (isOf(behind) && ((!!before && primary(before) === primary(behind)) || hasWordsOf(own, behind, document))) tell(b, behind);
    else if (b.of === 'float' && isOf(before) && !hasWordsOf(b.words, document, before) && hasWordsOf(b.words, before, document)) tell(b, before);
  });
}

/** An address in English, which begins with what the place is, and the words amsart sets before one: also that of an author who writes in another language. */
const ADDRESS = /^[\d\s*∗†‡§,]{0,6}(?:(?:Department|Dept\.?|Faculty|School|Institute|Division|Laborator(?:y|ies)|Cent(?:er|re)|College|University) (?:of|for)|(?:\p{Lu}[\p{L}-]+ ){1,3}University)(?!\p{L})|^(?:E-?mail|Current) address(?:es)?:/u;
/** "Tabla 2:", "Fig. 3." and "2." before what a caption or a line of the contents says. */
const LABEL = /^(?:\p{L}+\.?\s*)?[\dIVX]+(?:\.\d+)*\s*[:.–-]?\s+/u;

/**
 * Marks what is English in a paper of another language and stands by itself: a
 * heading, a caption, a line of the contents and an address. Of a title in two
 * languages the half that is.
 */
function markShown(doc, document) {
  const isOpen = (x) => !x.language && !x.kids.some((k) => k.language && !k.alt);
  const isEnglish = (words) => !!titleOf(words.replace(LABEL, ''), document, true) || isEnglishLine(words.replace(LABEL, ''));
  const wordsIn = (kids) => wordsAt({ kids });
  const halve = (x) => {
    const cuts = [];
    for (const [n, k] of x.kids.entries()) for (let i = 0; i < (k.pieces?.length || 0); i++) {
      if (!(n || i) || !k.pieces[i].newline) continue;
      const [one, other] = [[...x.kids.slice(0, n), leaf(k.pieces.slice(0, i))], [leaf(k.pieces.slice(i)), ...x.kids.slice(n + 1)]];
      const [before, behind] = [one, other].map(wordsIn);
      if (!/^["“(]?\p{Lu}/u.test(behind) || before.split(' ').length < 3 || !isEnglish(behind) || isEnglish(before)) continue;
      const [last, p] = [textPieces({ kids: one }).at(-1), k.pieces[i]];
      cuts.push({ one, other, room: last && last.stream === p.stream && last.y !== undefined ? (last.y - p.y) / p.size : 0 });
    }
    if (!cuts.length) return;
    // the last word of the first may stand in a line of its own: more room parts the two
    const { one, other } = cuts.find(({ room }) => room > 1.6) || cuts[0];
    x.kids = [...one.filter((y) => !y.pieces || y.pieces.length), element('Span', other, { language: 'en-US' })];
  };
  // "Abstract: In this work …" in a line of its own of a paragraph that begins with the summary in the paper's language
  const markSummary = (x) => {
    for (const [n, k] of x.kids.entries()) for (let i = 0; i < (k.pieces?.length || 0); i++) {
      if (!(n || i) || !k.pieces[i].newline) continue;
      const other = [leaf(k.pieces.slice(i)), ...x.kids.slice(n + 1)];
      const words = wordsIn(other);
      const tag = SUMMARY.test(words) && words.split(' ').length > 20 && otherLanguage(words, document);
      if (!tag || otherLanguage(wordsIn([...x.kids.slice(0, n), leaf(k.pieces.slice(0, i))]), document)) continue;
      x.kids = [...x.kids.slice(0, n), ...(i ? [leaf(k.pieces.slice(0, i))] : []), element('Span', other, { language: tag })];
      return;
    }
  };
  // "Tabla 2:" is the paper's own, whatever follows it
  const markCaption = (x) => {
    const [first] = x.kids;
    let said = '';
    for (const [i, p] of (first?.pieces || []).entries()) {
      if (said && (p.space || p.newline) && LABEL.exec(`${said.trim()} `)?.[0].trim() === said.trim()) {
        x.kids = [leaf(first.pieces.slice(0, i)), element('Span', [leaf(first.pieces.slice(i)), ...x.kids.slice(1)], { language: 'en-US' })];
        return;
      }
      said += (p.newline || p.space ? ' ' : '') + (p.text || '');
    }
    x.language = 'en-US';
  };
  const visit = (x, isInContents) => {
    if (x.language) return;
    if (/^(?:H\d|Caption)$/.test(x.role) || (x.role === 'P' && isInContents)) {
      if (isOpen(x) && isEnglish(wordsAt(x))) { if (x.role === 'Caption') markCaption(x); else x.language = 'en-US'; } else if (isOpen(x) && !isInContents) halve(x);
    } else if (x.role === 'P' && isOpen(x) && ADDRESS.test(wordsAt(x)) && !hasYear(wordsAt(x)) && wordsAt(x).split(' ').length < 45) x.language = 'en-US';
    else if (x.role === 'P' && isOpen(x) && !hasYear(wordsAt(x)) && wordsAt(x).split(' ').length < 13 && isEnglishLine(wordsAt(x))) x.language = 'en-US';
    for (const k of x.kids || []) if (k.role && !k.alt) visit(k, isInContents || x.role === 'TOCI');
  };
  for (const x of doc) visit(x, false);
  for (const x of doc) if (x.role === 'P' && isOpen(x)) markSummary(x);
  // a sentence in another language and another face, as a quotation has it; an entry of a list has names and titles so
  for (const x of doc) {
    if (x.role !== 'P' || !isOpen(x)) continue;
    x.kids = x.kids.flatMap((k) => {
      if (!k.pieces) return [k];
      const runs = [];
      for (const p of k.pieces) if (runs.length && (!isText(p) || runs.at(-1).font === p.font)) runs.at(-1).pieces.push(p); else runs.push({ font: p.font, pieces: [p] });
      if (runs.length < 2) return [k];
      const told = runs.map(({ pieces }) => { const words = wordsOf(pieces).trim(); return { pieces, tag: words.split(/\s+/).length > 14 ? otherLanguage(words, document) : null }; });
      return told.some((r) => r.tag) ? told.map((r) => (r.tag ? element('Span', [leaf(r.pieces)], { language: r.tag }) : leaf(r.pieces))) : [k];
    });
  }
  // the title in English that some set below their own
  const at = doc.findIndex((x) => x.role === 'H1' || x.role === 'H');
  // a line with the dates of the journal may stand between them, and their notes
  if (at >= 0 && !isEnglish(wordsAt(doc[at]))) {
    const behind = doc.slice(at + 1, at + 8).filter((x) => x.role !== 'Note');
    const end = behind.findIndex((x) => x.role !== 'P');
    const below = behind.slice(0, end < 0 ? 3 : Math.min(end, 3)).find((x) => isOpen(x) && isEnglish(wordsAt(x)) && wordsAt(x).split(' ').length < 30);
    if (below) below.language = 'en-US';
  }
}

/** How a summary begins that stands in the line of a paragraph. */
const SUMMARY = /^(?:abstract|summary|resumo|resumen|résumé|zusammenfassung|kurzfassung|riassunto|sommario)\s*[.:—–-]/iu;

/** title={…}*{language={english}}, as package amsrefs has it. */
const TITLED = /\b(?:title|journal|booktitle|series|subtitle)\s*=\s*\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}\s*\*\s*\{\s*language\s*=\s*\{?([a-z]+)\}?\s*\}/g;
/** A part of a title shorter than this may stand anywhere. */
const LEAST_OF_TITLE = 8;

/** Gives the titles of a reference list the language that amsrefs is told of them: TeX has them in an argument, with no place of their own. */
function markTitles(doc, source) {
  if (!source.uses('amsrefs')) return;
  const titles = source.own().flatMap((file) => [...source.bare(file).matchAll(TITLED)].map(([, title, language]) => ({ parts: title.split(/\$[^$]*\$/).map((part) => source.lettersOf(part)).filter((part) => part.length >= LEAST_OF_TITLE), language })));
  if (!titles.length) return;
  each(doc, (x) => {
    if (!x.kids?.some((k) => k.pieces)) return;
    const pieces = x.kids.flatMap(piecesOf).filter((p) => isText(p) && p.text);
    const at = pieces.flatMap((p, i) => letters(p.text).split('').map(() => i));
    const all = at.length ? pieces.map((p) => letters(p.text)).join('') : '';
    // "Harmonic Analysis" is a title, and no part of "An Introduction to Abstract Harmonic Analysis"
    const beginsThere = (i) => { const [last, p] = [pieces[i - 1], pieces[i]]; return !last || last.font !== p.font || last.stream !== p.stream || !/\p{L}$/u.test(last.text); };
    for (const { parts, language } of titles) for (const [n, part] of parts.entries()) {
      let from = all.indexOf(part);
      while (from >= 0 && !n && !beginsThere(at[from])) from = all.indexOf(part, from + 1);
      if (from >= 0) for (let i = at[from]; i <= at[from + part.length - 1]; i++) pieces[i].titled = language;
    }
  });
}

module.exports = { Passages, byScript, markLanguages, markTitles };
