'use strict';
/**
 * The authors of a paper by name, for the metadata of its PDF. A wrong or
 * missing name is worse there than none: they are all given or none. Each
 * \author has to hold nothing but names and what is known to be no part of
 * one, and each name has to stand on the page before the text begins, so that
 * a paper made for a blind review names nobody.
 */
const { textOf } = require('./elements.js');
const { asTypeset, argumentsFrom, plain, letters } = require('./source.js');
const { utf8 } = require('./record.js');

// three characters that plain() keeps and no source has
/** Stands for a mark of a note or a place, which goes at the end of a name. */
const MARK = '\x01';
/** Stands between two authors. */
const NEXT = '\x02';
/** Begins a line of its own below a name. */
const LINE = '\x03';

/** Commands whose argument is no name. */
const ASIDES = new Set('thanks footnote footnotemark footnotetext authornote authornotemark inst textsuperscript corref fnref tnoteref thanksref orcid orcidlink orcidID orcidicon email ead mail IEEEauthorrefmark IEEEmembership IEEEcompsocitemizethanks fnmark cormark samethanks dag ddag dagger ddagger textdagger textdaggerdbl textasteriskcentered S P'.split(' '));
/** Commands that leave their argument where it is. */
const LOOKS = new Set('textbf textit textsc textsf textrm textmd textnormal textup emph mbox hbox bfseries itshape scshape sffamily rmfamily normalfont bf it sc rm sf large Large LARGE small normalsize footnotesize IEEEauthorblockN fnm sur spfx sfx givenname surname'.split(' '));
const GAPS = new Set('quad qquad hfill and And AND'.split(' '));
/** Commands plain() makes letters of. */
const LETTERS = /^(?:['`^"~=.]|[cvuHkrdb]|ss|o|O|ae|AE|oe|OE|aa|AA|l|L|i|j)$/;
/** Commands that add authors in a way not known here. */
const OTHERS = /\\(?:newauthor|coauthors?|altauthor|addauthor|authors|secondauthor|otherauthors?|numberofauthors|alignauthor|subauthor)(?![A-Za-z])/;

/** `tex` with a sign for what is no name; null where a command is not known. */
function signed(tex) {
  let out = '';
  for (let at = 0; at < tex.length;) {
    const c = tex[at];
    if (c === '$') {
      const m = /^\$\s*(?:\{\s*\})?\s*\^[^$]*\$/.exec(tex.slice(at, at + 200));
      if (!m) return null;
      out += MARK;
      at += m[0].length;
      continue;
    }
    if (c !== '\\') { if (!/[\x01-\x03]/.test(c)) out += c; at++; continue; }
    const [whole, name] = /^\\([A-Za-z@]+\*?|[\s\S])/.exec(tex.slice(at, at + 60)) || [];
    if (!whole) return null;
    at += whole.length;
    if (name === '\\') {
      at += /^\*?\s*(?:\[[^\]]{0,30}\])?/.exec(tex.slice(at, at + 40))[0].length;
      out += LINE;
    } else if (/^[,:;> \n]$/.test(name) || name === 'space') out += ' ';
    else if (/^[-!/]$/.test(name)) continue;
    else if (GAPS.has(name)) out += NEXT;
    else if (name === 'href') {
      const { braces, to } = argumentsFrom(tex, at, 2);
      // the icon of an ORCID
      if (!/orcid\.org/.test(braces[0] || '')) return null;
      at = to;
      out += MARK;
    }
    else if (ASIDES.has(name)) { at = argumentsFrom(tex, at, 1).to; out += MARK; }
    else if (name === 'IEEEauthorblockA') { at = argumentsFrom(tex, at, 1).to; out += NEXT; }
    else if (LOOKS.has(name)) out += /^[a-zA-Z]/.test(tex[at] || '') ? '' : ' ';
    else if (LETTERS.test(name)) out += whole;
    else if (name === '&') out += '&';
    else return null;
  }
  return out;
}

const WORD = "\\p{Lu}[\\p{L}\\p{M}]*(?:['’`‘-][\\p{L}\\p{M}]+)*";
const INITIAL = '\\p{Lu}\\.(?:[- ]?\\p{Lu}\\.)*';
const PARTICLE = "(?:van|von|der|den|de|del|della|di|da|do|dos|das|du|la|le|ten|ter|zu|zur|af|av|bin|ibn|al|el|d['’])";
const NAME = new RegExp(`^(?:${WORD}|${INITIAL})(?: (?:${PARTICLE}|${WORD}|${INITIAL})){0,5} (?:${WORD})$`, 'u');
/** What is a place, a group or a stand-in, in the languages of most papers. */
const NO_PERSON = /\b(?:univ\p{L}*|inst\p{L}*|d[eé]part\p{L}*|schools?|schule|hochschule|[eé]cole|escuela|colleges?|facult\p{L}*|fakult\p{L}*|lab\p{L}*|cent(?:er|re|ro)|zentrum|acad\p{L}*|akademie|hospital|clinic|group|team|collab\p{L}*|consorti\p{L}*|project|research|sciences?|technology|society|foundation|inc|ltd|gmbh|corp\p{L}*|company|street|road|avenue|authors?|name|names|anonymous|anon|submission|paper|member|fellow|editor|dated?|dr|prof|professor)\b/iu;
const DEGREE = /^(?:Ph\.? ?D\.?|M\.? ?D\.?|M\.?Sc\.?|B\.?Sc\.?)$/;
const isName = (text) => NAME.test(text) && !NO_PERSON.test(text);
/** A line that can only be a place or an address: a mark before it, or a word or number no name has. */
const isPlace = (line) => line.startsWith(MARK) || /[\d@]/.test(line) || (NO_PERSON.test(line.split(',')[0]) && !isName(line.split(',')[0].trim()));

/** The names in the argument of one \author; null where any of it is in doubt. */
function namesIn(tex) {
  const all = signed(asTypeset(tex).replace(/%[^\n]*\n\s*/g, ''));
  if (all === null) return null;
  const names = [];
  for (const part of all.split(NEXT)) {
    const [first, ...lines] = part.split(LINE).map((line) => plain(utf8(line)).replace(/\s+/g, ' ').trim());
    if (lines.some((line) => line.replaceAll(MARK, '').trim() && !isPlace(line))) return null;
    const own = first.replaceAll(new RegExp(`${MARK}\\s*[,;]\\s*(?=${MARK})`, 'g'), MARK);
    for (const one of own.split(/[,;]| (?:and|und|et|&) |^(?:and|und|et|&) | (?:and|und|et|&)$/)) {
      const name = one.replace(new RegExp(`^[\\s${MARK}]+|[\\s${MARK}*†‡§¶]+$`, 'g'), '');
      // a comma before the "and"
      if (!name || DEGREE.test(name)) continue;
      if (!isName(name)) return null;
      names.push(name);
    }
  }
  return names;
}

const MAX_AUTHORS = 200;
/** The names of all authors in their order, or [] where anything is in doubt. `doc`: the finished elements; `title`: the one of them that is the title, if any. */
function authorsOf(source, doc, title) {
  const names = [];
  for (const file of source.own()) {
    const tex = source.bare(file);
    if (/\.(?:cls|sty|bst|bib|bbl)$/i.test(source.files[file]) || !/\\author/.test(tex)) continue;
    if (OTHERS.test(tex)) return [];
    for (const m of tex.matchAll(/\\author\*?(?![A-Za-z@*])/g)) {
      if (/\\(?:[gex]?def|let|(?:re|provide)?newcommand\*?|renewcommand\*?)\s*\{?\s*$/.test(tex.slice(Math.max(0, m.index - 40), m.index))) return [];
      const [argument] = argumentsFrom(tex, m.index + m[0].length, 1).braces;
      const own = argument === undefined ? null : namesIn(source.expand(argument));
      if (!own || names.length + own.length > MAX_AUTHORS) return [];
      names.push(...own);
    }
  }
  if (!names.length || new Set(names).size < names.length) return [];
  const begins = doc.findIndex((x) => /^H\d?$/.test(x.role) && !x.isTitle && x !== title);
  // a paper without headings: its first paragraphs
  const front = letters(doc.slice(0, begins < 0 ? 12 : begins).map(textOf).join(' ').slice(0, 50000));
  return names.every((name) => front.includes(letters(name))) ? names : [];
}

module.exports = { authorsOf, namesIn };
