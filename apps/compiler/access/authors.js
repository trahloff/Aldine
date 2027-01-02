'use strict';
/**
 * The authors of a paper by name, for the metadata of its PDF. A wrong name, or
 * one that a blind review must not show, is worse there than none: they are all
 * given or none. Each \author has to hold nothing but names and what is known to
 * be no part of one, several in one list have to be confirmed as persons, and
 * the names have to stand on the page between the title and the text.
 */
const { textOf } = require('./elements.js');
const { asTypeset, argumentsFrom, plain } = require('./source.js');
const { utf8 } = require('./record.js');

// characters that plain() keeps and no source has
/** Stands for a mark of a note or a place, which goes at the end of a name. */
const MARK = '\x01';
/** Stands between two authors. */
const NEXT = '\x02';
/** Begins a line of its own below a name. */
const LINE = '\x03';
/** Stands at both ends of a group of several words: what is beside it belongs to another name. */
const EDGE = '\x04';
/** Stands for "and", and for a wide gap, which says no more than a comma. */
const WITH = '\x05';
const GAP = '\x06';

/** No argument of \author is longer, and no name. */
const MAX_TYPED = 20_000;
const MAX_NAME = 80;

/** Commands whose argument is no name. */
const ASIDES = new Set('thanks footnote footnotetext authornote inst textsuperscript corref fnref tnoteref thanksref orcid orcidlink orcidID orcidicon email ead mail IEEEauthorrefmark IEEEmembership IEEEcompsocitemizethanks fnmark cormark'.split(' '));
/** Marks without an argument in braces. */
const SIGNS = new Set('footnotemark authornotemark samethanks dag ddag dagger ddagger textdagger textdaggerdbl textasteriskcentered S P'.split(' '));
/** Commands that leave their argument where it is. */
const LOOKS = new Set('textbf textit textsc textsf textrm textmd textnormal textup emph mbox hbox bfseries itshape scshape sffamily rmfamily normalfont bf it sc rm sf large Large LARGE small normalsize footnotesize IEEEauthorblockN fnm sur spfx sfx givenname surname'.split(' '));
const GAPS = new Set('quad qquad hfill'.split(' '));
/** Commands plain() makes letters of. */
const LETTERS = /^(?:['`^"~=.]|[cvuHkrdb]|ss|o|O|ae|AE|oe|OE|aa|AA|l|L|i|j)$/;
/** Commands that add authors in a way not known here. */
const OTHERS = /\\(?:newauthor|coauthors?|altauthor|addauthor|authors|secondauthor|otherauthors?|numberofauthors|alignauthor|subauthor)(?![A-Za-z])/;

/** `tex` with a sign for what is no name; null where a command is not known or an argument does not end. */
function signed(tex) {
  const out = [];
  /** The groups that are open: where each begins in `out`, and how many words came before it. */
  const groups = [];
  let words = 0;
  let isBetween = true;
  const sign = (c) => { out.push(c); isBetween = true; };
  for (let at = 0; at < tex.length;) {
    const c = tex[at];
    if (c === '$') {
      const m = /^\$\s*(?:\{\s*\})?\s*\^[^$]*\$/.exec(tex.slice(at, at + 200));
      if (!m) return null;
      sign(MARK);
      at += m[0].length;
      continue;
    }
    if (c === '{') { groups.push([out.length, words]); out.push('', c); at++; continue; }
    if (c === '}') {
      const [from, before] = groups.pop() || [];
      if (from === undefined) return null;
      const isLong = words - before > 1;
      if (isLong) out[from] = EDGE;
      out.push(c, isLong ? EDGE : '');
      at++;
      continue;
    }
    if (c !== '\\') {
      if (/[\s~,;.]/.test(c)) isBetween = true; else if (isBetween && /[\p{L}\x80-\xff]/u.test(c)) { words++; isBetween = false; }
      if (!/[\x01-\x06]/.test(c)) out.push(c);
      at++;
      continue;
    }
    const [whole, name] = /^\\([A-Za-z@]+\*?|[\s\S])/.exec(tex.slice(at, at + 60)) || [];
    if (!whole) return null;
    at += whole.length;
    /** Goes behind the arguments of a command; false where one of them does not end. */
    const skip = (want) => {
      const { to } = argumentsFrom(tex, at, want);
      const isOpen = to === at && /^\s*[[{]/.test(tex.slice(at, at + 400)) && want > 0;
      at = to;
      return !isOpen;
    };
    if (name === '\\') {
      at += /^\*?\s*(?:\[[^\]]{0,30}\])?/.exec(tex.slice(at, at + 40))[0].length;
      sign(LINE);
    } else if (/^[,:;> \n]$/.test(name) || name === 'space') sign(' ');
    else if (/^[-!/]$/.test(name)) continue;
    else if (GAPS.has(name)) sign(GAP);
    else if (/^(?:and|And|AND)$/.test(name)) sign(NEXT);
    else if (name === 'href') {
      const { braces, to } = argumentsFrom(tex, at, 2);
      // the icon of an ORCID
      if (braces.length < 2 || !/orcid\.org/.test(braces[0])) return null;
      at = to;
      sign(MARK);
    }
    else if (ASIDES.has(name)) { if (!skip(1)) return null; sign(MARK); }
    else if (SIGNS.has(name)) { at += /^\s*(?:\[[^\]]{0,30}\])?/.exec(tex.slice(at, at + 60))[0].length; sign(MARK); }
    else if (name === 'IEEEauthorblockA') { if (!skip(1)) return null; sign(NEXT); }
    else if (LOOKS.has(name)) { if (!/^[a-zA-Z]/.test(tex[at] || '')) sign(' '); }
    else if (LETTERS.test(name)) { if (isBetween) words++; isBetween = false; out.push(whole); }
    else if (name === '&') sign('&');
    else return null;
  }
  return groups.length ? null : out.join('');
}

const WORD = /^\p{Lu}[\p{L}\p{M}]*(?:['’`‘-][\p{L}\p{M}]+)*$/u;
const INITIAL = /^\p{Lu}\.(?:-?\p{Lu}\.)*$/u;
const PARTICLE = /^(?:van|von|der|den|de|del|della|di|da|do|dos|das|du|la|le|ten|ter|zu|zur|af|av|bin|ibn|al|el)$/;
/** What is a place, a group, a part somebody had or a stand-in, in the languages of most papers. */
const NO_PERSON = new RegExp(`(?<!\\p{L})(?:${[
  'univ\\p{L}*|inst\\p{L}*|d[eé]part\\p{L}*|dept|division|section|schools?|schule|hochschule|[eé]cole|escuela|colleges?|polytech\\p{L}*|facult\\p{L}*|fakult\\p{L}*|lab\\p{L}*|cent(?:er|re|ro)|zentrum|acad\\p{L}*|akademie|observator\\p{L}*|museum|librar\\p{L}*|hospital|clinic',
  'groups?|teams?|collab\\p{L}*|consorti\\p{L}*|project|network|research\\p{L}*|sciences?|technolog\\p{L}*|engineering|mathematics|physics|computing|society|foundation|agency|ministry|council|bank|inc|ltd|llc|gmbh|corp\\p{L}*|company|street|road|avenue',
  'eth|mit|epfl|cnrs|inria|cern|nasa|tu|ucla|ibm|sap|google|deepmind|openai|anthropic|microsoft|amazon|apple|meta|facebook|nvidia|intel|huawei|tencent|alibaba|baidu|bytedance|samsung|adobe|salesforce|siemens|bosch',
  'authors?|names?|anonymous|anon|submission|paper|members?|fellow|editors?|dated?|dr|prof|professor|students?|equal|equally|contribut\\p{L}*|correspond\\p{L}*|joint\\p{L}*|lead|advisors?|supervis\\p{L}*|independent|work|done|present|address|current\\p{L}*',
  'new (?:york|delhi|haven|jersey|mexico|zealand|south wales|orleans|brunswick)|north carolina|south (?:korea|africa|carolina)|west virginia|hong kong|san (?:francisco|diego|jose|josé|antonio|marino|sebasti[aá]n)|santa (?:barbara|cruz|clara|monica|fe)|los (?:angeles|alamos)|las vegas|tel aviv|cape town|buenos aires|rio de janeiro|s[aã]o paulo|united \\p{L}+|saudi arabia|salt lake|palo alto|menlo park|mountain view|ann arbor|college park|oak ridge|abu dhabi|kuala lumpur|ho chi minh|new|great britain|le havre|sri lanka|costa rica|puerto rico|st louis|cambridge ma',
].join('|')})(?!\\p{L})`, 'iu');
const DEGREE = /^(?:Ph\.? ?D\.?|M\.? ?D\.?|M\.?Sc\.?|B\.?Sc\.?)$/;

/** Whether some words can be the name of one person: at least two, a family name last. More than three long ones may be two persons. */
function isName(text) {
  if (text.length > MAX_NAME) return false;
  const words = text.split(' ');
  const long = words.filter((w) => WORD.test(w));
  const isInside = (w, i) => PARTICLE.test(w) && i > 0;
  if (words.length < 2 || !WORD.test(words.at(-1)) || !words.every((w, i) => WORD.test(w) || INITIAL.test(w) || isInside(w, i))) return false;
  if (!WORD.test(words[0]) && !INITIAL.test(words[0])) return false;
  // Jane Doe A. Smith
  if (long.length > 3 || words.some((w, i) => INITIAL.test(w) && words.slice(0, i).filter((v) => WORD.test(v)).length > 1)) return false;
  // ETH Zurich, and no ADA EXAMPLE
  const capitals = long.filter((w) => /^\p{Lu}{2,}$/u.test(w)).length;
  return (!capitals || capitals === long.length) && !NO_PERSON.test(text);
}
/** A line below a name that is a place or an address, and holds nothing that could be one more author. */
function isPlace(line) {
  if (line.length > 2000) return false;
  const words = line.replaceAll(MARK, ' ').replaceAll(EDGE, ' ');
  return (line.startsWith(MARK) || /[\d@]/.test(line) || NO_PERSON.test(words)) && !words.split(/[,;\x05\x06]/).some((w) => isName(w.replace(/\s+/g, ' ').trim()));
}

/** The names in a list, [] in an empty one; null where anything is in doubt. */
function namesInList(list) {
  // the mark belongs to the name before the comma
  const items = list.replace(/([,;\x06]) ?(\x01[\x01 ]*)/g, '$2$1').split(/([,;\x05\x06])/);
  const found = [];
  let isWith = false;
  for (let i = 0; i < items.length; i++) {
    if (i % 2) { isWith ||= items[i] === WITH; continue; }
    const [, begins, held, marks] = /^([\x01\x04 ]*)([^\x01*†‡§¶]*)([\s\S]*)$/.exec(items[i]);
    const name = held.replace(/^[\x04 ]/, '').trim();
    const own = name.endsWith(EDGE) ? name.slice(0, -1).trim() : name;
    if (!own && !begins.includes(MARK) && !marks) continue;
    if (begins.includes(MARK) || /[^\x01\x04 *†‡§¶]/.test(marks)) return null;
    if (DEGREE.test(own)) continue;
    if (own.includes(EDGE) || !isName(own)) return null;
    found.push({ name: own, isMarked: !!marks.replace(/[\x04 ]/g, ''), isWith });
    isWith = false;
  }
  return found.length < 2 || found.every((x) => x.isMarked) || found.at(-1).isWith ? found.map((x) => x.name) : null;
}

/** The names in the argument of one \author; null where any of it is in doubt. */
function namesIn(tex) {
  if (tex.length > MAX_TYPED) return null;
  const all = signed(asTypeset(tex).split('\n').map((line, i, { length }) => { const at = i < length - 1 ? line.search(/(?<!\\)%/) : -1; return at < 0 ? `${line}\n` : line.slice(0, at); }).join(''));
  if (all === null || all.length > MAX_TYPED) return null;
  const names = [];
  for (const part of all.split(NEXT)) {
    const [first, ...lines] = part.split(LINE).map((line) => plain(utf8(line)).replace(/\s+/g, ' ').trim().replace(/(^|[ ,;\x01\x04\x06])(?:and|und|et|&)(?=[ \x04\x06]|$)/g, `$1${WITH}`));
    if (lines.some((line) => line.replace(/[\x01\x04 ]/g, '') && !isPlace(line))) return null;
    const own = namesInList(first);
    if (!own) return null;
    names.push(...own);
  }
  return names;
}

/** What begins the text of a paper, whether as a heading or in its line. */
const ABSTRACT = /(?<!\p{L})(?:abstract|summary|zusammenfassung|kurzfassung|r[eé]sum[eé]|resumen|resumo|riassunto|sommario|keywords?|introduction)(?!\p{L})/iu;
const BLIND = /anonym|(?<!\p{L})(?:double[- ])?blind(?:ed)?(?!\p{L})|(?<!\p{L})under review(?!\p{L})|(?<!\p{L})(?:paper|submission|manuscript) ?(?:id|no\.?|nr\.?|number)? ?[:#]* ?\d|(?<!\p{L})(?:paper|submission) id(?!\p{L})/iu;
/** What IEEEtran sets behind a name. */
const MEMBERSHIP = /(?<!\p{L})(?:(?:Life|Senior|Graduate|Student|Associate|Member|Fellow)[ ,]{1,3}){1,4}(?:IEEE|OSA|ACM|SPIE)(?!\p{L})/gu;
/** The number of a source, in brackets, and what takes its place among the words. */
const CITED = /\[ ?\d[^\]]{0,40}\]/g;
const SOURCE = '0000';
const YEAR = /^(?:0000|1[5-9]\d\d|20\d\d)[a-z]?$/;
/** Three small words in a row are a sentence. */
const SENTENCE = /(?<![\p{L}.@-])(?:\p{Ll}{2,} ){2}\p{Ll}{2,}/u;
const MAX_FRONT = 50_000;
const wordsIn = (text) => text.replace(/\p{Sk}/gu, '').normalize('NFKD').replace(/\p{M}/gu, '').match(/\p{L}+|\p{N}+/gu) || [];

/**
 * Whether the page names these persons between the title and the text, in this
 * order and with whole words: each at the beginning of a paragraph or right
 * behind the one before. A sentence that speaks of somebody is not enough.
 */
function areShown(names, doc, title) {
  const begin = doc.findIndex((x) => x === title || x.isTitle);
  if (begin < 0) return false;
  const front = [];
  let length = 0;
  for (const x of doc.slice(begin + 1)) {
    if ((/^H\d?$/.test(x.role) && !x.isTitle) || length > MAX_FRONT) break;
    if (x.isTitle) continue;
    const text = textOf(x).slice(0, MAX_FRONT).replace(/\s+/g, ' ');
    // the head of the first page is told here too, and names whoever teaches the course
    if (x.role === 'Note' || x.notice) { if (BLIND.test(text)) return false; continue; }
    length += text.length;
    const [own] = text.split(ABSTRACT, 1);
    front.push(own);
    if (own.length < text.length) break;
  }
  if (front.some((text) => BLIND.test(text))) return false;
  let n = 0;
  for (const text of front) {
    if (SENTENCE.test(text)) continue;
    const before = n;
    const words = wordsIn(text.replace(MEMBERSHIP, ' ').replace(CITED, ` ${SOURCE} `).split(' ').map((w) => (w.includes('@') ? '0' : w)).join(' '));
    for (let at = 0; n < names.length; n++) {
      while (/^(?:\p{N}+|\p{L}|by|and|und|et)$/iu.test(words[at] || '') && !isAt(words, at, names[n])) at++;
      if (!isAt(words, at, names[n])) break;
      at += wordsIn(names[n]).length;
      // Ada Example (2019), Ada Example [3] and Ada Example et al. are sources
      if (YEAR.test(words[at] || '') || (words[at] === 'et' && words[at + 1] === 'al')) { n = before; break; }
      // "Ada Example showed that …"
      if (/^\p{Ll}{2,}$/u.test(words[at] || '') && !/^(?:and|und|et)$/.test(words[at])) return false;
    }
  }
  return n === names.length;
}
const isAt = (words, at, name) => wordsIn(name).every((w, k) => words[at + k]?.toLowerCase() === w.toLowerCase());

const MAX_AUTHORS = 200;
/** The names of all authors in their order, or [] where anything is in doubt. `doc`: the finished elements; `title`: the one of them that is the title, if any. */
function authorsOf(source, doc, title) {
  const names = [];
  let calls = 0;
  for (const file of source.own()) {
    const tex = source.bare(file);
    if (/\.(?:cls|sty|bst|bib|bbl)$/i.test(source.files[file]) || !/\\author/.test(tex)) continue;
    if (OTHERS.test(tex)) return [];
    for (const m of tex.matchAll(/\\author\*?(?![A-Za-z@*])/g)) {
      if (++calls > MAX_AUTHORS || /\\(?:[gex]?def|let|(?:re|provide)?newcommand\*?|renewcommand\*?)\s*\{?\s*$/.test(tex.slice(Math.max(0, m.index - 40), m.index))) return [];
      const from = m.index + m[0].length;
      const [argument] = argumentsFrom(tex.slice(from, from + MAX_TYPED), 0, 1).braces;
      const own = argument === undefined ? null : namesIn(source.expand(argument));
      if (!own || names.length + own.length > MAX_AUTHORS) return [];
      names.push(...own);
    }
  }
  if (!names.length || new Set(names).size < names.length) return [];
  return areShown(names, doc, title) ? names : [];
}

module.exports = { authorsOf, namesIn };
