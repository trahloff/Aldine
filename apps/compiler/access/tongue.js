/**
 * What is told of formulas and pictures, in the language of the paper. All of
 * it is made in English (speech.js, meaning.js, build.js and the rest), and
 * the rules and checks read it so. Here, behind them, it is put into another
 * language phrase by phrase: English tells a formula from left to right, and
 * so do the others. Where one word has no other, all of it stays English: a
 * mixture is worse to hear than either. Only the name of a rare sign may be
 * English in it, told as a name: "a Zeichen left wave arrow b".
 */
const { piecesOf, wordsOf } = require('./elements.js');
const { iconInTongue } = require('./iconwords.js');
const { leadsToSum, speech } = require('./speech.js');
const { forTheEar } = require('./listener.js');
const { namesOfSigns } = require('./signnames.js');
const { namesInFonts } = require('./mathsigns.js');
const { unitOf } = require('./unitwords.js');

const LANGUAGES = { de: require('./tongue-de.js'), es: require('./tongue-es.js'), fr: require('./tongue-fr.js'), it: require('./tongue-it.js'), pt: require('./tongue-pt.js') };

/** Stands behind each word of the author: "in" of the text is no ∈. A letter, so that speech.js takes the word for one. */
const OWN = '\ua78c';
/** Stands before the name of a part in what an intent reads, $b. */
const PART = '\ue000';
/** What has no words of its own: a letter, a number, a sign that stays, (2.3). */
const NAME = /^(?:.|[′‵!?]+|\p{L}\p{M}+|\ue000\w+|\(?\p{L}\.?\p{N}[\p{L}\p{N}.′’'–-]*\)?|\(?[\p{N}][\p{L}\p{N}.,:/⁄\u202f\u00a0’'′–-]*\)?%?|\p{L}[.’'](?:\p{L}\.?)*)$/su;
/** Whether the document has \mathscr beside \mathcal: then "script" needs a word of its own, which the other languages use for both. */
let hasTwoScripts = false;
const FACES = new Set(['mirrored', 'capital', 'bold', 'script', 'fraktur', 'blackboard', 'variant', 'sans-serif', 'typewriter', 'upright', 'calligraphic', 'italic', 'final']);
const languageOf = (tag) => LANGUAGES[(tag || '').slice(0, 2).toLowerCase()];

/** A text in words and the pauses behind them. */
const tokensOf = (text) => text.split(/\s+/).filter(Boolean).flatMap((word) => {
  const [, open, body, close, end] = /^(\(?)(.*?)(\)?)([,;:.]*)$/su.exec(word);
  // (2.3) is one word, "(capital E)" and "(its name in the source)" are told word by word
  const isApart = !!(open || close) && !(open && close && !/^\p{L}{2}/u.test(body));
  const parts = isApart ? [open, body, close, end] : [open + body + close, end];
  return parts.filter(Boolean).map((text, n) => ({ text, glued: n > 0 }));
});
const isPause = (t) => !!t && /^(?:[,;:.]+|[()])$/.test(t.text);
const isOwn = (t) => t.text.includes(OWN);
const bare = (text) => text.replaceAll(OWN, '');

/** The phrases of a language by their first word, the longest first. `isPlain`: as an intent has them, "equals with a dot above". */
function phrasesOf(language, isPlain) {
  const key = isPlain ? 'plain' : 'phrases';
  if (language[key]) return language[key];
  const phrases = new Map();
  for (const line of language.words.trim().split('\n')) {
    const [english, other] = line.split('|');
    const parts = tokensOf(isPlain ? english.replace(/[^\p{L}\p{N}]+/gu, ' ') : english).map((t) => t.text);
    if (!phrases.has(parts[0])) phrases.set(parts[0], []);
    phrases.get(parts[0]).push({ parts, other: isPlain ? other.replace(/,$/, '') : other, english });
  }
  for (const list of phrases.values()) list.sort((a, b) => b.parts.length - a.parts.length);
  return language[key] = phrases;
}

/** Puts "k parmi n" for "n choose k", in a language that says it so: the tokens anew, or null where nobody can tell where n begins. */
function swapped(tokens) {
  const isEnd = (i) => tokens[i]?.text === 'end' && tokens[i + 1]?.text === 'quantity';
  let list = tokens;
  for (let at = list.findLastIndex((t) => t.text === 'choose' && !t.done); at >= 0; at = list.findLastIndex((t) => t.text === 'choose' && !t.done)) {
    let [from, to, depth] = [at - 1, at + 1, 0];
    for (; from >= 0; from--) { if (list[from].text === 'quantity') { if (list[from - 1]?.text === 'end') depth++; else if (!depth) break; else depth--; } }
    for (depth = 0; to < list.length; to++) { if (list[to].text === 'end' && list[to + 1]?.text === 'quantity') { if (!depth) break; depth--; to++; } else if (list[to].text === 'quantity') depth++; }
    const isHeld = from >= 0 && isEnd.call(null, 0) !== undefined && to < list.length;
    if (!isHeld) {
      // n choose k: one letter or number on both sides
      [from, to] = [at - 2, at + 2];
      // or a sum with its own words around it: quantity n plus 1 end quantity choose k
      if (list[at - 1]?.text === 'quantity' && list[at - 2]?.text === 'end') {
        for (depth = 1, from = at - 3; from >= 0; from--) if (list[from].text === 'quantity') { if (list[from - 1]?.text === 'end') depth++; else if (!--depth) break; }
        if (from-- < 0) return null;
      }
      if (list[at + 1]?.text === 'quantity') {
        for (depth = 1, to = at + 2; to < list.length; to++) if (list[to].text === 'end' && list[to + 1]?.text === 'quantity') { to++; if (!--depth) break; } else if (list[to].text === 'quantity') depth++;
        if (to++ >= list.length) return null;
      }
      while (FACES.has(list[from]?.text)) from--;
      if (FACES.has(list[at + 1]?.text)) { to = at + 1; while (FACES.has(list[to]?.text)) to++; to++; }
      if (/^(?:sub|superscript|power|the|minus|over)$/.test(list[from]?.text || '') || /^(?:sub|superscript|to|squared|cubed)$/.test(list[to]?.text || '')) return null;
    }
    const [n, k] = [list.slice(from + 1, at), list.slice(at + 1, to)];
    list = [...list.slice(0, from + 1), ...k, { text: 'choose', done: true }, ...n, ...list.slice(to)];
  }
  return list;
}

let signs;
/** The names of rare signs, which only English has, by their first word: the longest first. */
function rareSigns() {
  if (signs) return signs;
  signs = new Map();
  // the struck ones of two are told as "does not precede …"
  const names = [...namesOfSigns().values(), ...namesInFonts()].flatMap((n) => (/^(?:precedes|succeeds) /.test(n) ? [n, `does not ${n.replace('s ', ' ')}`] : [n]));
  for (const name of new Set(names)) {
    const parts = tokensOf(name).map((t) => t.text);
    if (!signs.has(parts[0])) signs.set(parts[0], []);
    signs.get(parts[0]).push(parts);
  }
  for (const list of signs.values()) list.sort((a, b) => b.length - a.length);
  return signs;
}

class Teller {
  constructor(language, tokens, names, isPlain, decimals = null) {
    Object.assign(this, { language, tokens, names, isPlain, decimals, phrases: phrasesOf(language, isPlain), out: [], ranges: 0 });
  }

  /** Whether a sign stands by itself between the places `i` and `to`: at an end, or beside a comma or a bracket on both sides. */
  isAlone(i, to) {
    const { tokens } = this;
    const isEdge = (t, word) => !t || isPause(t) || t.text === 'comma' || t.text === word;
    return isEdge(tokens[i - 1], 'paren') && isEdge(tokens[to], 'close');
  }

  /** Whether the comma at `i` stands between two numbers in two faces, as "3, bold 3" beside a line of a drawing: no decimal has two. */
  isInTwoFaces(i) {
    const { tokens } = this;
    const isNumber = (n) => /^\p{N}+$/u.test(tokens[n]?.text || '');
    return isNumber(i - 1) && /^(?:bold|italic|sans-serif|monospace)$/.test(tokens[i + 1]?.text || '') && isNumber(i + 2) && !/^(?:bold|italic|sans-serif|monospace)$/.test(tokens[i - 2]?.text || '');
  }

  /** Whether the comma at `i` stands between two numbers of a list: in brackets, in an index, or with another. x = 0,5 may be one number. */
  isInList(i) {
    const { tokens } = this;
    const isNumber = (n) => /^\p{N}+(?:\.\p{N}+)?$/u.test(tokens[n]?.text || '');
    if (!isNumber(i - 1) || !isNumber(i + 1) || this.decimals.has(`${tokens[i - 1].text} comma ${tokens[i + 1].text}`)) return false;
    if ([i - 2, i + 2].some((n) => tokens[n]?.text === 'comma')) return true;
    // 1/60, 1/3600
    if (tokens[i - 2]?.text === 'over' && tokens[i + 2]?.text === 'over') return true;
    // λ ≥ 2, 0 < p with a blank behind the comma, and ]0,1[
    if (this.decimals.parted?.has(`${tokens[i - 1].text} comma ${tokens[i + 1].text}`)) return true;
    if (tokens[i - 2]?.text === 'bracket' && tokens[i - 3]?.text === 'close' && tokens[i + 2]?.text === 'open' && tokens[i + 3]?.text === 'bracket') return true;
    // x ≠ 0, 1
    if (/ is not equal to $/.test(` ${tokens.slice(Math.max(0, i - 5), i - 1).map((t) => t.text).join(' ')} `)) return true;
    // i = 1, 2: a counter has no decimals
    if (tokens[i - 2]?.text === 'equals' && /^[i-nrs]$/.test(tokens[i - 3]?.text || '') && !/^(?:sub|superscript|power)$/.test(tokens[i - 4]?.text || '')) return true;
    // an index of one letter has no end that is said: behind "x sub k equals" nothing is in it
    let [depth, isBehind] = [0, false];
    for (let n = i - 1; n >= 0; n--) {
      const word = tokens[n].text;
      if (/^(?:equals|is)$/.test(word) || tokens[n - 1]?.text === 'end') isBehind = true;
      if (word === 'close') depth++;
      else if (word === 'open' && !depth--) return true;
      else if (/^(?:sub|superscript)$/.test(word) && !isBehind && !depth && tokens.slice(i).some((t) => t.text === 'end')) return true;
    }
    return false;
  }

  /** The longest phrase that begins at `i`. */
  phraseAt(i) { return this.phrases.get(this.tokens[i]?.text)?.find(({ parts }) => parts.every((p, n) => this.tokens[i + n]?.text === p)); }

  /** The name of a rare sign that begins at `i` and has no words in the language: { said, to }. */
  signAt(i, isBare = false) {
    const parts = rareSigns().get(this.tokens[i].text)?.find((list) => list.every((p, n) => this.tokens[i + n]?.text === p));
    if (!parts || (!isBare && parts.length < 2)) return null;
    const tokens = this.tokens.slice(i, i + parts.length);
    const isKnown = tokens.length <= (this.phraseAt(i)?.parts.length || 0) || Object.assign(new Teller(this.language, tokens, new Set(), this.isPlain), { isPart: true }).tell() !== null;
    return isKnown ? null : { said: `${this.language.sign} ${parts.join(' ')}`, to: i + parts.length };
  }

  isName(t) { return !!t && !isPause(t) && (isOwn(t) || NAME.test(t.text) || this.names.has(t.text)); }

  push(text, glued = false, isTold = false) { if (text) this.out.push({ text, isTold, glued: glued || this.out.at(-1)?.text === '(' }); }

  /** Puts a noun with its article, in one with the word before it: "dell'integrale". */
  pushNoun(noun) {
    const before = this.out.at(-1);
    const [, start, word] = /^(.* )?(\S+)$/su.exec(before?.isTold ? before.text : '') || [];
    const joined = word && this.language.joined(word, noun);
    if (joined) before.text = (start || '') + joined;
    else this.push(noun);
  }

  /** What a sum or another sign is called whose limits follow: { said, to }. */
  nounAt(i) {
    const { tokens } = this;
    let to = i;
    while (to < i + 5 && tokens[to] && !isPause(tokens[to]) && !/^(?:over|from|to|of|as)$/.test(tokens[to].text)) to++;
    if (to === i || !/^(?:over|from|to|as)$/.test(tokens[to]?.text || '')) return null;
    // "the part the sum over j": the part is another thing
    if (tokens.slice(i, to).some((t) => t.text === 'the')) return null;
    const phrase = this.phraseAt(i);
    if (phrase && i + phrase.parts.length === to) return { said: phrase.other, to };
    // "the sum prime over a", "the max over x"
    const said = new Teller(this.language, tokens.slice(i, to), this.names).tell();
    // max and arg max have no article
    return said && { said, to, isName: tokens.slice(i, to).every((t, n) => this.isName(t) && !this.phraseAt(i + n)) };
  }

  /** Whether "direct sum over λ" begins at `i`: E to the direct sum is a map, and no power. */
  isSumAt(i) {
    const noun = this.nounAt(i);
    return !!noun && this.tokens[noun.to].text !== 'to' && /^(?:direct|sum|product|coproduct|union|intersection|limit|integral)$/.test(this.tokens[i].text);
  }

  /** "the n-th root of", also "the n plus 1-th root of": { degree, to }. */
  rootAt(i) {
    const end = this.tokens.findIndex((t, n) => n > i && n < i + 12 && /[-\u2011]th$/.test(t.text));
    if (end < 0 || this.tokens[end + 1]?.text !== 'root' || this.tokens[end + 2]?.text !== 'of') return null;
    return { degree: [...this.tokens.slice(i + 1, end), { text: this.tokens[end].text.replace(/[-\u2011]th$/, '') }], to: end + 3 };
  }

  /** A letter with what it is: bold capital A, script capital F, gamma. */
  letterAt(i) {
    const { tokens, language } = this;
    let at = i;
    const faces = [];
    while (FACES.has(tokens[at]?.text)) faces.push(tokens[at++].text);
    const t = tokens[at];
    const greek = t && language.greek(t.text);
    if (!t || isPause(t) || (!faces.length && !greek)) return null;
    const phrase = !greek && !isOwn(t) && faces.length ? this.phrases.get(t.text)?.find(({ parts }) => parts.length === 1) : null;
    const name = greek || (this.isName(t) ? bare(t.text) : phrase?.other);
    if (!name) return null;
    return { said: language.letter(name, hasTwoScripts ? faces.map((f) => (f === 'script' ? 'handwritten' : f)) : faces), to: at + 1 };
  }

  /** A unit behind a number, or "per" and one: { said, to }. Elsewhere "second" and "gram" are words like others. */
  unitAt(i) {
    const { tokens, language } = this;
    const isPer = tokens[i].text === 'per';
    const unit = unitOf(tokens[isPer ? i + 1 : i]?.text);
    const names = unit && language.units[unit.unit];
    if (!names) return null;
    const said = language.prefixed(unit.prefix, names[isPer || !unit.isMany ? 0 : 1]);
    return { said: isPer ? language.per(said) : said, to: i + (isPer ? 2 : 1) };
  }

  /** All in the language, or null. */
  tell() {
    const { tokens, language } = this;
    for (let i = 0; i < tokens.length;) {
      const t = tokens[i];
      if (isPause(t)) { this.isBetween = false; this.push(t.text, t.glued); i++; continue; }
      if (isOwn(t)) { this.push(bare(t.text)); i++; continue; }
      const unit = this.hasUnits && this.unitAt(i);
      if (unit) { this.push(unit.said); i = unit.to; continue; }
      const sign = !this.isPart && this.signAt(i);
      if (sign) { this.push(sign.said); i = sign.to; continue; }
      if (t.text === 'the') {
        // "the arrow labelled f to" is no sum
        const noun = !/ arrow\b/.test(this.phraseAt(i)?.english || '') && this.nounAt(i + 1);
        if (noun) {
          const word = tokens[noun.to].text;
          if (noun.isName) this.push(noun.said); else this.pushNoun(language.withArticle(noun.said));
          // the limit as n goes to infinity
          const end = tokens.findIndex((t, n) => n > noun.to && t.text === 'of');
          this.isLimit = word === 'as' || word === 'over' && /^(?:limit|lim|direct|inverse)$/.test(tokens[i + 1].text) && tokens.slice(noun.to, end < 0 ? undefined : end).some((t) => /^(?:to|goes)$/.test(t.text));
          this.push(this.isLimit ? language.limits.as : language.limits[word]);
          if (word === 'from') this.ranges++;
          i = noun.to + 1;
          continue;
        }
        const root = this.rootAt(i);
        const degree = root && new Teller(language, root.degree, this.names).tell();
        if (root && !degree) return null;
        if (root) { this.push(language.root(degree)); i = root.to; continue; }
      }
      // "to the 2" is a power, "to the fraction" none
      if (t.text === 'to' && (tokens[i + 1]?.text !== 'the' || this.phraseAt(i + 1) || this.isSumAt(i + 2)) && !(this.phraseAt(i)?.parts.length > 2)) {
        if (this.isLimit) { this.isLimit = false; this.push(language.limits.goesTo); } else if (this.ranges) { this.ranges--; this.push(language.limits.to, false, true); } else if (this.isRange) this.push(language.limits.to); else this.push(this.phrases.get('to').find(({ parts }) => parts.length === 1).other);
        i++;
        continue;
      }
      // (3 times)
      if (t.text === 'times' && tokens[i + 1]?.text === ')' && /^\d+$/.test(tokens[i - 1]?.text) && tokens[i - 2]?.text === '(') { this.push(language.times); i++; continue; }
      // "at least as good as", before "at"
      const relation = t.text === 'at' && this.relationAt(i);
      if (relation) { this.push(relation.said); i = relation.to; continue; }
      const letter = this.letterAt(i);
      if (letter) { this.push(letter.said); i = letter.to; continue; }
      let phrase = this.phraseAt(i);
      // "with left arrow above" before "short right arrow above", which is one sign with the arrow
      if (phrase?.parts.length > 1 && t.text === 'with' && !this.isPart && this.signAt(i + 1)?.to > i + phrase.parts.length) phrase = this.phrases.get('with').find(({ parts }) => parts.length === 1);
      // "greater than or about 3" with nothing before it
      const stated = phrase && /^(?:greater|less)$/.test(t.text) && this.relationAt(i);
      if (stated && stated.to > i + phrase.parts.length) { this.push(stated.said); i = stated.to; continue; }
      // 8 · 10: "8 point 10" is a decimal where both are called so
      if (phrase?.english === 'dot' && language.saysTimes && (/^\d/.test(tokens[i - 1]?.text || '') || (tokens[i - 1]?.text === 'fraction' && tokens[i - 2]?.text === 'end')) && (/^\d/.test(tokens[i + 1]?.text || '') || (tokens[i + 1]?.text === 'the' && tokens[i + 2]?.text === 'fraction'))) { this.push(this.phrases.get('times').find(({ parts }) => parts.length === 1).other); i++; continue; }
      if (phrase) {
        // A → ⨁ A_i: only the "to" of English is also that of a power
        if (phrase.english === 'right arrow' && this.leadsToSum) { this.push(this.phrases.get('to').find(({ parts }) => parts.length === 1).other); i += 2; continue; }
        // numbers 0 to 10
        if (phrase.english === 'numbers' && tokens.slice(i, tokens.findIndex((t, n) => n > i && isPause(t))).some((t) => t.text === 'to')) {
          this.push(phrase.other);
          this.push(language.limits.from);
          this.ranges++;
          i++;
          continue;
        }
        if (phrase.english === 'from' || phrase.english === 'evaluated from') this.ranges++;
        // n above k has no "with" before it, as an arrow with f above has
        if (phrase.english === 'above' && !this.isWith) { this.push(language.limits.above); i++; continue; }
        // μ(·, v): "point virgule" is a semicolon in French, and "punto virgola" as good as one in Italian
        if ((phrase.english === 'dot' || (phrase.english === 'period' && [tokens[i - 1], tokens[i + 1]].every((t) => /^(?:comma|paren|open|close|bracket|brace)$/.test(t?.text)))) && language.place && [i - 1, i + 1].some((n) => tokens[n]?.text === 'comma')) { this.push(language.place); i++; continue; }
        // [0, 1] is no number
        if (phrase.english === 'comma' && ((this.decimals && this.isInList(i)) || this.isInTwoFaces(i))) {
          this.push(',', true);
          this.push(phrase.other);
          this.push(',', true);
          i++;
          continue;
        }
        // "with f above and g below", "for i from 1 to n and j": it joins words and no statements
        if (phrase.english === 'and' && (this.isWith || this.isCounted || /^numbers$/.test(tokens[i + 1]?.text) || (tokens[i + 1]?.text === 'the' && (tokens[i + 2]?.text === 'number' || (tokens[i + 2]?.text === 'other' && tokens[i + 3]?.text === 'number'))) || (tokens[i + 1]?.text === 'other' && tokens[i + 2]?.text === 'numbers') || (/^\d+$/.test(tokens[i + 1]?.text) && /^(?:other|numbers?|lines?|arrows?|two-way|plots?)$/.test(tokens[i + 2]?.text)))) { this.push(language.limits.and); i++; continue; }
        // the two labels of an arrow: "labelled equivalence sign and f"
        if (phrase.english === 'and' && tokens.slice(tokens.slice(0, i).findLastIndex((t) => t.text === ';') + 1, i).some((t) => t.text === 'labelled')) { this.push(language.limits.and); i++; continue; }
        if (phrase.english === 'and' && this.isBetween) { this.isBetween = false; this.push(language.limits.and); i++; continue; }
        if (/^(?:a point )?between$/.test(phrase.english)) this.isBetween = true;
        if (phrase.english === 'for' || phrase.english === 'evaluated at') this.isCounted = true;
        else if (phrase.english === 'end range') this.isCounted = false;
        if (phrase.english === 'with' || phrase.english === 'equals with') this.isWith = (this.isWith || 0) + 1;
        else if (this.isWith && (phrase.english === 'below' || (phrase.english === 'above' && tokens[i + 1]?.text !== 'and'))) this.isWith--;
        // what a letter tends to or becomes nobody knows; a number or infinity is a limit
        if (phrase.english === 'goes to' && language.tends && /^(?:\d|infinity$)/.test(tokens[/^(?:minus|plus)$/.test(tokens[i + 2]?.text) ? i + 3 : i + 2]?.text || '')) { if (this.isLimit) { this.isLimit = false; this.push(language.limits.goesTo); } else this.push(language.tends); i += 2; continue; }
        if (phrase.english === 'goes to' && this.isLimit) { this.isLimit = false; this.push(language.limits.goesTo); i += 2; continue; }
        const said = this.isAlone(i, i + phrase.parts.length) && language.alone[phrase.english] || phrase.other;
        if (phrase.english.startsWith('the ')) this.pushNoun(said); else this.push(said, false, !/^end (?:paren|bracket|brace)|^close /.test(phrase.english));
        i += phrase.parts.length;
        // "uguale con punto sopra x" is said of a dot above x
        const next = tokens[i];
        if (language.isAboveOf && !this.isPlain && /^(?:above|below)$/.test(phrase.english) && next && !isPause(next) && next.text !== 'and') this.push(',', true);
        continue;
      }
      const other = !this.names.has(t.text) && this.otherAt(i);
      if (other) { this.push(other.said); i = other.to; continue; }
      const rare = !this.isName(t) && !this.isPart && this.signAt(i, true);
      if (rare) { this.push(rare.said); i = rare.to; continue; }
      if (!this.isName(t)) { this.missing = t.text; return null; }
      // the comma of thousands is that of decimals in the other languages
      this.push(/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(t.text) ? t.text.replaceAll(',', '') : t.text);
      i++;
    }
    return this.out.map((w, n) => (n && !w.glued ? ' ' : '') + w.text).join('');
  }

  /** "finer than" of "is finer than". */
  relationAt(i) {
    const stated = new Teller(this.language, [{ text: 'is' }, ...this.tokens.slice(i, i + 12)], this.names);
    stated.phrases = this.phrases;
    const relation = this.tokens[i].text !== 'is' && stated.phraseAt(0);
    return relation ? { said: this.language.withoutIs(relation.other), to: i + relation.parts.length - 1 } : null;
  }

  /** Words made of others: "is not finer than", micrometers, the j-th, 5th. */
  otherAt(i) {
    const { tokens, language } = this;
    const { text } = tokens[i];
    if (text === 'not' || (text === 'is' && tokens[i + 1]?.text === 'not')) {
      const at = text === 'not' ? i + 1 : i;
      const rest = new Teller(language, at === i ? [tokens[i], ...tokens.slice(i + 2)] : tokens.slice(at), this.names);
      rest.phrases = this.phrases;
      const phrase = rest.phraseAt(0);
      if (phrase) return { said: language.negated(phrase.other), to: at + phrase.parts.length + (at === i ? 1 : 0) };
    }
    const relation = this.relationAt(i);
    if (relation) return relation;
    const looks = [];
    while (language.drawn[tokens[i + looks.length]?.text] && !/^(?:arrow|line|and|from)$/.test(tokens[i + looks.length].text)) looks.push(language.drawn[tokens[i + looks.length].text]);
    const [kind, from] = tokens.slice(i + looks.length).map((t) => t.text);
    if (looks.length > 1 && /^(?:arrow|line)$/.test(kind) && from === 'from') return { said: `${language.drawn[kind]}, ${looks.join(` ${language.drawn.and} `)}, ${language.drawn.from}`, to: i + looks.length + 2 };
    const micro = /^micro(\p{L}+)$/u.exec(text);
    const unit = micro && this.phrases.get(micro[1])?.find(({ parts }) => parts.length === 1);
    if (unit) return { said: language.micro(unit.other), to: i + 1 };
    // behind a bracket, (a + b)th
    if (text === 'th') return { said: language.ordinal('').replace(/^-/, ''), to: i + 1 };
    // the j-th, 5th; "end" and "est" are none
    const ordinal = /^(?:(.+?)[-\u2011]?th|(\p{N}+|.+(?=[-\u2011]))[-\u2011]?(?:st|nd|rd))$/u.exec(text);
    const nth = ordinal && (ordinal[1] || ordinal[2]);
    if (nth && NAME.test(nth)) return { said: language.ordinal(nth), to: i + 1 };
    return null;
  }
}

/** What stands in English, in the language `tag`; null where a word is missing. `names`: the words the formula itself has, as the eff of an index. */
function inTongue(text, tag, { names = new Set(), decimals = null, isPlain = false, isRange = false, leadsToSum = false, hasUnits = false, onMissing } = {}) {
  const language = languageOf(tag);
  if (!language) return null;
  text = text.replace(/\bsans serif\b/g, 'sans-serif');
  const tokens = language.swapsChoice ? swapped(tokensOf(text)) : tokensOf(text);
  if (!tokens) return null;
  const teller = new Teller(language, tokens, names, isPlain, decimals);
  Object.assign(teller, { isRange, leadsToSum, hasUnits });
  const said = teller.tell();
  if (said === null) onMissing?.(teller.missing, text);
  return said;
}

const literal = (words) => `_${words.replace(/(?!\.\d)[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}`;
/** An intent, `_($b,_sub,$l,_end-sub)` or `_is-equal-to`, in the language `tag`, or null. */
function intentInTongue(intent, tag, options) {
  if (/^:[\w-]+$/.test(intent) || intent === '_') return intent;
  const inner = /^_\((.*)\)$/su.exec(intent)?.[1] ?? intent;
  const parts = inner.split(',');
  if (!parts.every((p) => /^(?:\$\w+|_[^()$]*)$/u.test(p))) return null;
  const text = parts.map((p) => (p[0] === '$' ? PART + p.slice(1) : p.slice(1).replace(/-(?=(?:th|st|nd|rd)(?:-|$))/g, '\u2011').replace(/-/g, ' '))).join(' ');
  const said = inTongue(text, tag, { ...options, isPlain: true });
  if (said === null) return null;
  const words = said.split(' ').reduce((all, w) => { if (w.startsWith(PART)) all.push(`$${w.slice(1)}`); else if (all.length && all.at(-1)[0] !== '$') all[all.length - 1] += ` ${w}`; else all.push(w); return all; }, []);
  const told = words.map((w) => (w[0] === '$' ? w : literal(w))).join(',');
  return inner === intent ? told : `_(${told})`;
}


const partsOf = (x) => [...(x.kids || []), ...(x.rows || []).flat(), ...['base', 'script', 'low', 'high', 'top', 'bottom', 'to', 'before'].map((k) => x[k])].filter((y) => y && typeof y === 'object');
/** The words a formula itself has: of its text, and names of several letters; its decimals as they are said, and with `parted` the numbers with a comma and a blank between them. */
function wordsIn(x, found = { text: new Set(), names: new Set(), decimals: Object.assign(new Set(), { parted: new Set() }) }) {
  if (x.type === 'mn' && x.said) found.decimals.add(x.said);
  x.kids?.forEach((k, i, kids) => { if (k.text === ',' && k.blankBehind && kids[i - 1]?.type === 'mn' && kids[i + 1]?.type === 'mn') found.decimals.parted.add(`${kids[i - 1].text} comma ${kids[i + 1].text}`); });
  if (x.number && x.type === 'mtext') for (const w of (x.text || '').trim().split(/\s+/)) found.names.add(w);
  // the author's own words for a sign, % !say \sim = …
  if (x.isOwnWords) for (const w of x.said.split(/[\s,.()]+/).filter(Boolean)) found.text.add(w);
  if (x.type === 'mtext' && !x.number) for (const w of [...((x.text || '').match(/[^\s,;:.]+/gu) || []), ...(x.text || '').split(/\s+/).filter(Boolean)]) found.text.add(w);
  else if (/^m[ino]$/.test(x.type) && x.text) for (const w of x.text.split(/[\s,;:]+/)) for (const form of [w.normalize('NFKC'), w.normalize('NFD').replace(/\p{M}/gu, '')]) found.names.add(form);
  if (wordOf(x)) found.names.add(x.said);
  if (x.type === 'mrow' && x.isWord) found.names.add(x.kids.map((k) => k.text).join(''));
  for (const y of partsOf(x)) wordsIn(y, found);
  return found;
}
/** Whether a dash in a formula is told as that of a range. */
const hasRange = (x) => (x.type === 'mo' && x.said === 'to' && /^[−–-]$/.test(x.text || '')) || partsOf(x).some(hasRange);
/** Whether units stand in a formula in words. */
const holdsUnits = (x) => !!x.isUnits || partsOf(x).some(holdsUnits);
/** Whether an arrow in a formula leads to a sum or a limit, and is told by its name for that. */
const hasSumBehindArrow = (x) => (!!x.kids && leadsToSum(x.kids)) || partsOf(x).some(hasSumBehindArrow);
/** What is told of a drawing or a diagram, also as the text within a formula. */
const OURS = /\b(?:drawing with|drawing: |a diagram of \d)/;
/** The words before labels: no others stand behind "with", a semicolon or a colon and are ours. */
const BEFORE = /(?:^ with|[;:]| and)(?: \d+)?(?: under)?(?: the(?: (?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth))?)? $/;
const SCAFFOLD = new Set(['the', 'label', 'labels', 'different', 'title', 'legend', 'axis', 'colour', 'bar', 'tree', 'nodes', 'levels', 'under', 'number', 'numbers', 'name', 'names', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']);
const BEHIND_THE = /^ (?:fraction|(?:square|cube) root of|part|(?:sum|product|integral|limit) (?:over|from|as)|absolute value of)\b/;
// E^{an}: no article stands above or below a letter
const isOurs = (word, before, after) => !(/^an?$/.test(word) && / (?:sub|superscript) $/.test(before)) && ((word === 'the' && BEHIND_THE.test(after)) || SCAFFOLD.has(word) && (BEFORE.test(before) || (/^(?:name|number)s?$/.test(word) && /, $/.test(before)) || /(?: [xyz]| colour| different) $/.test(before)) || (word === 'to' && /numbers \S+ $/.test(before)));
const LOOKING = '(?:thick |dashed |dotted |two-way )*';
const NTH = 'the (?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\\d+th|label beginning) ';
const COUNTED = '(?:\\d+ )?(?:other )?(?:two-way )?(?:lines?|arrows?|plots?|bars(?: in \\d+ series)?|points|mesh|coloured area)';
/** The statements of drawings.js, links.js and plots.js; what is ours in each stands in the groups. */
const STATEMENTS = [
  `^(${LOOKING}(?:arrow|line) from (?:${NTH})?)`,
  '(, labelled )', '( and labelled )', '(?:arrow|line|sign|head) from (each cell of (?:row|column) \\d+ to the (?:next|one before|one below|one above))$', '^.+( joined to )', `^${LOOKING}(?:arrow|line) from .+ to .+( through )`, `^(${LOOKING}line through )`,
  '^(arrow (?:to the (?:left|right)|upwards|downwards), with ).*( at its end)$', '^(accepting: )',
  '^((?:vertical|horizontal) line).*( at )[^,;]*$',
  '^(line|plot|bars|points|arrow|two-way arrow)\\b.*?(, values? )(?:(?! at ).)*( at )',
  '^(line|plot|arrow|two-way arrow)\\b.*?( through \\d+ points)(?: \\(\\d+ times\\))?$', '^\\d+ (bars|points)\\b', '^(arrow|two-way arrow)\\b.*?( from )x .*( to )x ',
  `^(${COUNTED}(?: and ${COUNTED})*(?: between the labels(?:, not told one by one)?)?)$`, '^(in all )', '^(the bars stand one on another)$', '^(panel) \\d+: ', '^(legend for all panels)', '^(other labels|another label): ', '^\\d+ (panels, not told apart)$', '^(many different labels)', '^many different labels(, among them: )',
  '^(not told: .+)$', '^((?:(?:the|other) )?(?:labels|values|values and error bars|error bars|pictures|coloured areas|bars|marked points|a marked point|a circle|what is plotted|how they belong together) (?:is|are) not told)$',
  '^((?:labels )?(?:on the left|on the right|in the middle|above all|below all|above|below|row \\d+|column \\d+|in \\d+ (?:rows|columns))(?::|$))',
  '^(numbers in \\d+ rows:)', '^numbers .*( from (?:left to right|top to bottom|bottom to top))(?: \\(\\d+ times\\))?$',
  '(\\(\\d+ times\\))', '^\\d+ (loops? from a label to itself)$', '^(\\d+ labels:)', '^under .*(, \\d+ nodes?:)', '^((?:the lines(?: and arrows)?|other lines(?: and arrows)?|other parts|other signs|(?:\\d+ )?(?:other )?arrows?(?: and other lines)?) (?:is|are) not told)$',
].map((statement) => new RegExp(statement, 'dgu'));
const PLACED = /^(?:panel \d+|on the left|on the right|in the middle|above|below|row \d+|column \d+): /;
const FROM_TO = new RegExp(`^${LOOKING}(?:arrow|line) from (?:${NTH})?(?=\\S)`, 'u');
const TO = new RegExp(` to (?:itself|${NTH})?`, 'gu');
/** The " to " of a line from one label to another: behind the words that are a label, "salt to taste". */
function goalOf(said, before) {
  const start = FROM_TO.exec(said)?.[0].length;
  const all = start ? [...said.matchAll(TO)].filter((m) => m.index > start) : [];
  return (all.length > 1 && all.find((m) => [',', ';', ' ('].some((end) => before.includes(` ${said.slice(start, m.index)}${end}`)))) || all[0];
}
/** Where words of ours stand in what is told of a drawing: [from, to] each. A label may have one of them too, "line" or "right". */
function oursIn(text) {
  const out = [];
  let at = text.startsWith(' with ') ? 6 : 0;
  if (at) out.push([1, 5]);
  const mark = (said, start) => {
    for (const statement of STATEMENTS) for (const { indices } of said.matchAll(statement)) for (const [from, to] of indices.slice(1).filter(Boolean)) out.push([start + from, start + to]);
    const goal = goalOf(said, text.slice(0, start));
    if (goal) out.push([start + goal.index, start + goal.index + goal[0].length]);
  };
  for (const said of text.slice(at).split('; ')) {
    mark(said, at);
    // "on the left: arrow from A to B": the statement behind the place too
    const own = PLACED.exec(said)?.[0].length;
    if (own) mark(said.slice(own), at + own);
    at += said.length + 2;
  }
  return out;
}
/** The text with the words of the author marked that stand on the page: of a drawing, or a diagram, whose words are no tree. */
function markedByPage(told, page) {
  const text = told.replace(/(?<=\bdrawing: )[^\s,;]+/gu, (name) => name + OWN);
  const ours = oursIn(text);
  return text.replace(/\p{L}[\p{L}\p{M}]+/gu, (w, at) => (page.has(w) && text[at + w.length] !== OWN && !ours.some(([from, to]) => at >= from && at < to) && !isOurs(w, text.slice(0, at), text.slice(at + w.length)) ? w + OWN : w));
}
const wordsOnPage = (x) => new Set(wordsOf(piecesOf(x)).match(/\p{L}[\p{L}\p{M}]+/gu));
/** The word the letters of a row are: F_{on}. */
const wordOf = (x) => (x.type === 'mrow' && x.said && x.kids?.every((k) => k.text) && x.kids.map((k) => k.text).join('').normalize('NFKC') === x.said ? x.said : '');
/** A tree whose words of the author are marked as such. Two bars that are a pair know it by having the same `pair`, which stays. */
function marked(x, has, page) {
  if (Array.isArray(x)) return x.map((y) => marked(y, has, page));
  if (!x || typeof x !== 'object') return x;
  const y = Object.fromEntries(Object.entries(x).map(([key, value]) => [key, value && typeof value === 'object' && key !== 'pair' ? marked(value, has, page) : value]));
  if (x.type === 'mtext' && !x.number && !x.said) y.text = OURS.test(x.text) ? markedByPage(x.text, page) : x.text.replace(/\p{L}{2,}/gu, (w) => w + OWN); // one letter has no row, and MathCAT is told by it what follows
  else if (x.isOwnWords) y.said = x.said.replace(/[\p{L}\p{M}]{2,}/gu, (w) => w + OWN);
  else if (x.type === 'mi' && !x.said && !x.operator && [...x.text].length > 1 && has(x.text)) y.text = x.text + OWN;
  else if (wordOf(x)) y.said = x.said + OWN;
  return y;
}

/** Tells one formula in the language `tag`; whether it could. `tellers`: speech and mathml. */
function formulaInTongue(x, tag, { speech, mathml }, onMissing) {
  const language = languageOf(tag);
  // an index named "final" or "bold" is no face of the letter behind it
  const hasUnits = !!x.tree && holdsUnits(x.tree);
  const has = (word) => phrasesOf(language).has(word) || FACES.has(word) || (hasUnits && !!unitOf(word));
  const own = x.tree ? wordsIn(x.tree) : { text: new Set(), names: new Set((x.text || '').split(/[\s,;:.]+/).filter(Boolean)) };
  const names = new Set([...own.names, ...own.text].flatMap((w) => [w, w.replace(/^\(|\)$/g, ''), ...w.split(/[-‐–/]/)]).filter(Boolean));
  let [alt, xml] = [x.alt, x.mathml || ''];
  const page = wordsOnPage(x);
  if (!x.tree && !xml) {
    // Alb_X and id_Y of a diagram stand on the page as AlbX and idY
    for (const word of new Set(alt.match(/\p{L}{2,}/gu))) if ((!has(word) || (word === 'an' && / (?:sub|superscript) an\b/.test(alt))) && [...page].some((other) => other.length > word.length && other.includes(word))) page.add(word);
    alt = markedByPage(alt, page);
  }
  if ([...own.text, ...own.names].some((w) => /\p{L}{2}/u.test(w) && has(w))) {
    if (!x.tree) return false;
    const tree = marked(x.tree, has, page);
    const [said, told] = [speech(tree), xml && mathml(tree, !!x.display)];
    // where the marks change what is told nobody knows whose words are whose
    if (bare(said) !== alt || bare(told) !== xml) { onMissing?.('(own words)', `${alt} ⟂ ${bare(said)} ⟂ ${bare(told) === xml}`); return false; }
    [alt, xml] = [said, told];
  }
  // 10⁻² − 10 of a range: "to" is no arrow
  const isRange = !!x.tree && hasRange(x.tree) && !/[→⟶↦]/.test(xml);
  const said = inTongue(alt, tag, { names, hasUnits, decimals: x.tree ? own.decimals : null, isRange, leadsToSum: !!x.tree && hasSumBehindArrow(x.tree), onMissing });
  if (said === null) return false;
  let isWhole = true;
  const told = xml.replace(/ intent="([^"]*)"/g, (_, intent) => {
    const other = isWhole && intentInTongue(intent, tag, { names, isRange, hasUnits, onMissing });
    if (!other) { isWhole = false; return ''; }
    return ` intent="${other}"`;
  });
  if (!isWhole) return false;
  x.alt = bare(said);
  // words of ours that stand in the MathML as text: a drawing within the formula, with its labels
  if (x.mathml) x.mathml = bare(told.replace(/(?<=<mtext(?: [^>]*)?>\s*)drawing [^<]*(?=<\/mtext>)/g, (words) => {
    const [, own, blank] = /^(.*?)(\s*)$/su.exec(words);
    const other = inTongue(own.replace(/&(lt|gt|amp|quot);/g, (_, name) => ({ lt: '<', gt: '>', amp: '&', quot: '"' })[name]), tag, { names, onMissing });
    return other ? other.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]) + blank : words;
  }));
  return true;
}

/** Where the element that begins at `at` ends. */
function endOfElement(xml, at) {
  const step = /<(\/)?[a-z]+[^>]*?(\/)?>/g;
  step.lastIndex = at;
  for (let depth = 0, m; (m = step.exec(xml));) {
    if (m[1]) depth--; else if (!m[2]) depth++;
    if (depth <= 0) return step.lastIndex;
  }
  return -1;
}
const withArg = (element, name) => element.replace(/^<[a-z]+/, (start) => `${start} arg="${name}"`);
/** Our words for a binomial MathCAT would tell by itself: its French says "n parmi k" and has them the wrong way round. */
function chosenInTongue(xml, tag) {
  const OPEN = /<mo[^>]*>\(<\/mo><mfrac linethickness="0">/g;
  const out = [];
  let from = 0;
  for (let m; (m = OPEN.exec(xml));) {
    const top = m.index + m[0].length;
    const bottom = endOfElement(xml, top);
    const end = bottom < 0 ? -1 : endOfElement(xml, bottom);
    const close = end < 0 ? null : /^<\/mfrac><mo[^>]*>\)<\/mo>/.exec(xml.slice(end, end + 80));
    const [n, k] = [xml.slice(top, bottom), xml.slice(bottom, end)];
    if (!close || / arg=/.test(n + k)) continue;
    const isShort = [n, k].every((part) => /^<m[in][^>]*>[^<]*<\/m[in]>$/.test(part));
    const english = isShort ? '_($n,_choose,$k)' : '_(_quantity,$n,_end-quantity,_choose,_quantity,$k,_end-quantity)';
    const intent = !tag ? english : intentInTongue(english, tag);
    if (!intent) continue;
    out.push(xml.slice(from, m.index), `<mrow intent="${intent}">`, m[0], withArg(n, 'n'), withArg(k, 'k'), close[0], '</mrow>');
    from = end + close[0].length;
    OPEN.lastIndex = from;
  }
  return out.length ? out.join('') + xml.slice(from) : xml;
}
/** The sums and their like. */
const LARGE = /^[∑∏∐∫∬∭∮⋃⋂⨄⨆⨁⨂⨀⋀⋁]$/;
const ACCENTS = { '˙': 'with dot above', '¨': 'double dot' };
/** What is said of a sign in English. "ell" would be a plain l in the other languages. */
const saidOf = (type, text) => ACCENTS[text] || speech({ type, text: text === 'ℓ' ? '𝓁' : text });
/**
 * The signs MathCAT has wrong in `tag`, told in our words: its Spanish calls ℒ
 * "h barra L", ℓ "grados Fahrenheit l" and a sum over i one "partido por i",
 * its German a bold α "punktloses j kursiv alpha". `misnamed` of the language
 * says which.
 */
function mendNames(xml, tag) {
  const { letters, signs, isOver, isLimit } = languageOf(tag)?.misnamed || {};
  if (!letters) return xml;
  const named = (type, text) => literal(inTongue(saidOf(type, text), tag));
  // its Spanish says "n aproximaciones infinito"
  const limits = isLimit ? xml.replace(/(<munder(?: [^>]*)?><mi(?: [^>]*)?>lim[^<]*<\/mi>(?:(?!<\/munder>).)*?)<mo>→<\/mo>/gsu, `$1<mo intent="${literal(languageOf(tag).tends)}">→</mo>`) : xml;
  const told = limits.replace(/<m([ino])((?: (?!intent=)[a-z]+="[^"]*")*)>([^<])<\/m\1>/gu, (whole, type, marks, text) => {
    if (type === 'o' ? !signs.test(text) : !letters.test(text)) return whole;
    // an intent of its own is not heard where ∇ is an operator
    if (text === '∇') return `<mrow${marks} intent="${named('mi', text)}"><m${type}>${text}</m${type}></mrow>`;
    return `<m${type}${marks} intent="${named(type === 'o' ? 'mo' : 'mi', text)}">${text}</m${type}>`;
  });
  if (!isOver) return told;
  const OVER = /<(munder|msub)((?: (?!intent=)[a-z]+="[^"]*")*)>(<mo(?: [^>]*)?>([^<])<\/mo>)(?=<m)/gu;
  const parts = [];
  let done = 0;
  for (let m; (m = OVER.exec(told));) {
    if (!LARGE.test(m[4])) continue;
    const at = OVER.lastIndex;
    const to = endOfElement(told, at);
    if (to <= at || !told.startsWith(`</${m[1]}>`, to)) continue;
    const [opening, name, marks] = /^<(m[a-z]+)((?: [^>]*)?)>/.exec(told.slice(at, to));
    const own = /(?<= arg=")[^"]*/.exec(marks)?.[0];
    const over = literal(inTongue(`the ${saidOf('mo', m[4])} over`, tag));
    parts.push(told.slice(done, m.index), `<${m[1]}${m[2]} intent="_(${over},$${own || 'low'},${literal(inTongue('of', tag))})">${m[3]}<${name}${marks}${own ? '' : ' arg="low"'}>`);
    done = at + opening.length;
    OVER.lastIndex = done;
  }
  return parts.join('') + told.slice(done);
}
/** Says where a root ends that has a sum in it and brackets or fractions besides: MathCAT leaves the end to a pause, as it does every part. */
function endRoots(xml, tag) {
  const ROOT = /<msqrt((?: arg="[^"]*")?)>(?!<[a-z]+ arg=)/g;
  const words = ['the square root of', 'end root'].map((said) => literal(inTongue(said, tag)));
  const signs = [];
  for (let m; (m = ROOT.exec(xml));) {
    const end = endOfElement(xml, m.index) - '</msqrt>'.length;
    const inside = xml.slice(ROOT.lastIndex, end);
    if (!/<mo>[+−]<\/mo>/.test(inside) || !/<mo>\(<\/mo>|<mfrac|<msqrt/.test(inside) || /^(?:<\/[a-z]+>)*$/.test(xml.slice(end))) continue;
    signs.push([m.index + '<msqrt'.length, ` intent="_(${words[0]},$root,${words[1]})"`]);
    if (endOfElement(xml, ROOT.lastIndex) === end) signs.push([ROOT.lastIndex + /^<[a-z]+/.exec(inside)[0].length, ' arg="root"']);
    else signs.push([ROOT.lastIndex, '<mrow arg="root">'], [end, '</mrow>']);
  }
  let [out, done] = ['', 0];
  for (const [at, sign] of signs.sort((a, b) => a[0] - b[0])) { out += xml.slice(done, at) + sign; done = at; }
  return out + xml.slice(done);
}

/**
 * MathML for a reader whose MathCAT speaks another language than English. Its
 * decimals have a comma: it leaves the point of 1.57 out and makes one number
 * of the last two of {0, 1, 2}. `tag`: the language of the words, or null for
 * English; `document`: that of the whole, which the reader's MathCAT speaks.
 */
function forListener(xml, tag, document) {
  const language = tag && languageOf(tag);
  let told = xml.replace(/<mn>(\d*\.\d+)<\/mn>/g, (_, number) => `<mn intent="_${number}">${number}</mn>`)
    .replace(/(<mn(?: [^>]*)?>[\d.]+<\/mn><mo>,<\/mo>)(?=<mn(?: [^>]*)?>[\d.])/g, '$1<mspace width="0em"/>');
  told = forTheEar(told, !!languageOf(document), languageOf(document)?.dropsBrackets);
  if (languageOf(document)) told = mendNames(endRoots(told, document), document);
  if (language?.place) {
    const dot = literal(inTongue('dot', tag));
    const place = literal(language.place);
    const UNSEEN = '(?:<mo>[\\u2061-\\u2064]</mo>)*';
    const EDGE = `<mo(?: [^>]*)?>[(\\[{)\\]},]</mo>`;
    // a dot of its own, of (., v): two of them are three dots someone typed
    told = told.replace(new RegExp(`(?<=${EDGE}(?:<mrow(?: [^>]*)?>)?${UNSEEN})<mo>\\.(?=</mo>${UNSEEN}<mo>,</mo>)|(?<=<mo>,</mo>${UNSEEN})<mo>\\.(?=</mo>${UNSEEN}(?:</mrow>)?${EDGE})`, 'gu'), `<mo intent="${place}">.`)
      .replace(new RegExp(`(<mo intent=")${dot}(">[^<]</mo>(?:<mo>[\\u2061-\\u2064]</mo>)*<mo>,</mo>)`, 'gu'), `$1${place}$2`)
      .replace(new RegExp(`(<mo>,</mo>(?:<mo>[\\u2061-\\u2064]</mo>)*<mo intent=")${dot}(">[^<]</mo>)`, 'gu'), `$1${place}$2`);
  }
  // its Spanish has no word for a bold 1 or 4 and leaves the number out
  if (language?.tellsBoldDigits) told = told.replace(/<mn mathvariant="bold">(\d)<\/mn>/g, (_, digit) => `<mn intent="${literal(language.letter(digit, ['bold']))}">${digit}</mn>`);
  // "h barra" is ħ
  if (language?.namesSlash) told = told.replace(/(<mi(?: [^>]*)?>h<\/mi>)<mo>\/<\/mo>/g, `$1<mo intent="${literal(phrasesOf(language).get('slash')[0].other)}">/</mo>`);
  // an extension K/k is divided by nothing, nor is k̄/k
  if (language?.dividesAtSlash) told = told.replace(/((?:<mi(?: [^>]*)?>[A-Z]<\/mi>(?:<mo>′<\/mo><\/msup>)?|<\/mover>))<mo>\/<\/mo>(?=<mi(?: [^>]*)?>[A-Za-z]<\/mi>)/g, `$1<mo intent="${literal(phrasesOf(language).get('over')[0].other)}">/</mo>`);
  return languageOf(document)?.swapsChoice ? chosenInTongue(told, tag) : told;
}

/**
 * Tells icons in the language of their passage, before the pages are marked,
 * which hold the words: each is one character of its font. A drawing has been
 * described in English by then, with the icon among its labels.
 */
function tellIcons(doc, document) {
  const visit = (x, tag) => {
    // a drawing is told in English up to here
    const own = x.language && !(x.alt && /^en/i.test(x.language)) ? x.language : tag;
    if (!languageOf(own)) { for (const k of x.kids || []) if (!k.pieces) visit(k, own); return; }
    for (const k of x.kids || []) {
      if (!k.pieces) { visit(k, own); continue; }
      for (const p of k.pieces) {
        const words = p.text?.length > 2 && iconInTongue(p.text, own);
        if (!words) continue;
        for (const key of ['alt', 'marked']) if (x[key]?.includes(p.text)) x[key] = x[key].replace(new RegExp(`(?<!\\p{L})${p.text}(?!\\p{L})`, 'gu'), words);
        p.text = p.as = words;
      }
    }
  };
  for (const x of doc) visit(x, document);
}

/**
 * Tells all of a document in the languages of its passages: the last step
 * before it is written. `document`: the language of the whole. Gives how many
 * formulas are told in another language than English, and how many stay.
 */
function tellInTongues(doc, document, tellers, onMissing) {
  const count = { told: 0, stays: 0 };
  const says = (x, face) => (x.role === 'Formula' && !!x.alt?.includes(`${face} `)) || (x.kids || []).some((k) => !k.pieces && says(k, face));
  hasTwoScripts = ['script', 'calligraphic'].every((face) => doc.some((x) => says(x, face)));
  const forAny = (xml) => (/^en/i.test(document) ? forTheEar(xml) : forListener(xml, null, document));
  const visit = (x, tag) => {
    // a mark the class sets in every entry of a list is told as the paper speaks, not as the entry
    const to = x.isOfPaper ? document : x.passage || tag;
    // "all blue" and the formula behind it: that has words of its own
    if (x.lookBefore && languageOf(to)) {
      visit(x.kids[0], to);
      x.alt = `${inTongue(x.lookBefore, to, { onMissing })}: ${x.kids[0].alt}`;
      if (to !== tag) x.language = to; else delete x.language;
      return;
    }
    if (x.alt && languageOf(to)) {
      const isTold = x.role === 'Formula' ? formulaInTongue(x, to, tellers, onMissing) : otherInTongue(x, to, onMissing);
      if (isTold && to !== tag) x.language = to;
      else if (isTold && /^en/i.test(x.language || '')) delete x.language;
      if (x.role === 'Formula') count[isTold ? 'told' : 'stays']++;
      if (isTold && x.mathml) x.mathml = forListener(x.mathml, to, document);
      else if (x.mathml) x.mathml = forAny(x.mathml);
    } else if (x.mathml) x.mathml = forAny(x.mathml);
    // "bold 0.21" in a table is English where the writer has no words of the language
    if ((x.isNumberInLook || x.indents) && !languageOf(to) && !/^en/i.test(tag)) x.language = 'en-US';
    const own = x.language && !(x.alt && /^en/i.test(x.language)) ? x.language : tag;
    for (const k of [...(x.kids || []), ...(x.parts || [])]) if (!k.pieces) visit(k, own);
  };
  for (const x of doc) visit(x, document);
  hasTwoScripts = false;
  return count;
}
const KEY = /^(?:(light|dark) )?(red|orange|yellow|green|turquoise|blue|purple|pink|brown)?((?: ?(?:open|dashed|dotted|dash-dotted))*) ?(line|square|rectangle|circle|triangle|diamond|check mark|cross)(?: with an? (.*))?$/;
/** The mark of a legend by its parts, or null. */
function keyIn(text) {
  const [, shade, colour, looks, shape, mark] = KEY.exec(text) || [];
  return shape ? { shade, colour, looks: looks.trim().split(' ').filter(Boolean), shape, mark: mark && keyIn(mark) } : null;
}
/** What is said of signs, drawings and pictures. The words of the author stay as they are. */
function otherInTongue(x, tag, onMissing) {
  // the others are of the author, or the name of a file
  const isOfOurs = x.role === 'Figure' ? x.isUndescribed || x.isBox || /: see the description of /.test(x.alt) || keyIn(x.alt) : x.language || x.key || x.isOfMark || x.isNumberInLook || x.indents || x.alt === 'drawing with';
  if (!isOfOurs) return false;
  const language = languageOf(tag);
  // the word behind it is that of the program
  if (x.indents) { x.alt = `${inTongue(`indent ${x.indents.level}`, tag, { onMissing })}, ${x.indents.word}`; return true; }
  const key = keyIn(x.alt);
  // the labels of a drawing are the author's, and so are the name of the figure and that of its file
  const isDrawing = x.role === 'Figure';
  const given = x.marked?.includes(OWN) ? x.marked.replace(/ \(([a-z -]+)\)/g, (all, look) => (keyIn(look) ? ` (${language.key(keyIn(look)).replace(/\p{L}+/gu, (w) => w + OWN)})` : all)) : null;
  const text = given || (isDrawing ? x.alt.replace(/ with .*?(?=; no description by the author yet$|$)/su, (labels) => markedByPage(labels, wordsOnPage(x))) : x.isNumberInLook ? x.alt.replace(/(?<=^all [a-z]+(?: [a-z]+)?(?:(?:,| and) all [a-z]+(?: [a-z]+)?)*: ).*/su, (words) => words.replace(/\p{L}[\p{L}\p{M}]*/gu, (w) => w + OWN)) : x.alt);
  const onPage = isDrawing ? wordsOf(piecesOf(x)) : '';
  const names = new Set((isDrawing ? [onPage, /^[^:]*/.exec(x.alt)[0], x.named || ''] : []).flatMap((words) => tokensOf(words).map((t) => t.text)));
  // G_pub stands on the page as Gpub, T^up as Tup; "up" begins phrases of ours, but is none
  const isPhrase = (word) => !!phrasesOf(language).get(word)?.some(({ parts }) => parts.length === 1);
  for (const { text: word } of tokensOf(text)) if (/^\p{L}{2,}$/u.test(word) && onPage.includes(word) && !isPhrase(word)) names.add(word); else if (/^-?[\dA-Z]+(?:-[\dA-Z]+)+$/.test(word) && onPage.includes(word)) names.add(word);
  // the name of a place that has no mark on the page, Jan beside Feb and Mar
  for (const [, places] of text.matchAll(/, values? (?:(?! at )[^;])* at ([^;]+)/g)) for (const { text: word } of tokensOf(places)) if (/^\p{L}{2,}$/u.test(word) && !isPhrase(word)) names.add(word);
  const said = key ? language.key(key) : inTongue(text, tag, { names, onMissing });
  if (said === null) return false;
  x.alt = said;
  return true;
}

const PAGE = { contents: 'Contents', skip: 'Skip to the text', notes: 'Notes', note: 'Note', noteOf: (label) => `note ${label}`, mark: 'Mark', back: 'Back to the text', cited: (i, n) => `Back to citation ${i} of ${n}`, formula: 'Formula', code: 'Code', table: 'Table', scrolls: (name) => `${name}, scrolls`, description: 'Description of the picture', untitled: 'Untitled', field: 'Field', linkTo: 'Link to', link: 'Link', here: 'target in this document' };
/** What the web page and the links say by themselves in a document in the language `tag`: English where there is no table. */
const pageWords = (tag) => languageOf(tag)?.page || PAGE;

module.exports = { LANGUAGES, PAGE, OWN, forListener, pageWords, inTongue, intentInTongue, tellIcons, tellInTongues, hasTongue: (tag) => !!languageOf(tag) };
