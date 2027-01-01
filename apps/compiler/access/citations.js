/**
 * Raised citations, as natbib's `super` and many journals set them. As a link
 * behind a word the number can only be one of a source; behind a number, a unit or a
 * formula, "532 nm⁵⁷", the ear takes it for a part of that. There it is told
 * as "reference 57", and so is every one that is no link: "TI15" would be a
 * name.
 */
const { element, isText, leaf, piecesOf, textPieces, textOf } = require('./elements.js');

/** 4 or 4,7–9; jpsj and its like raise 4). */
const NUMBERS = /^\d{1,4}[a-z]?(?:\s*[,–‐-]\s*\d{1,4}[a-z]?)*\)?$/;
/** 100, 5 K, 200 nm, 30%, eight hours. */
const UNIT = '[kKMGTmcdµμnpf]?(?:m|g|s|h|K|V|W|J|N|A|T|Pa|Hz|eV|L|l|M|mol|bar|Ω|C|F|B|b|cal)|Å|%|°\\s?[CF]?|min|yr|d|ppm|dB|rpm|percent|degrees?|(?:milli|micro|nano|pico|femto|kilo|mega|giga)?(?:seconds?|met(?:er|re)s?|volts?|watts?|hertz|kelvins?|pascals?|grams?|electronvolts?)|minutes?|hours?|days?|weeks?|months?|years?';
const QUANTITY = new RegExp(`(?:\\d|(?:^|[^\\p{L}])(?:\\d[\\d.,]*|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[\\s\\u00a0]*(?:${UNIT}))$`, 'u');
const isQuantity = (words) => QUANTITY.test(words.trimEnd().replace(/[.,;:)\]]+$/, ''));
const CITED = /\\(?:text|online|super|full|auto|paren|foot)?cite[a-zA-Z]*\*?\s*(?:\[[^\]]*\]\s*)*\{[^{}]*\}?$/;

const isOfSource = (x) => x.role === 'Link' && x.links?.some((l) => /^\(?cite\./.test(l.target || ''));
/** Whether `p` stands higher than `before`, and is smaller; $^{#1}$ of a style raises its number as large as the words. */
const isRaised = (p, before) => !!before && p.stream === before.stream && ((p.size < 0.88 * before.size && p.y > before.y + 0.15 * before.size) || (p.size < 1.01 * before.size && p.y > before.y + 0.25 * before.size && p.y < before.y + before.size));

/** Whether the source has a \cite right before the place of `p`; TeX may have read on to the next line for it. */
function isTyped(p, source) {
  const lines = source.lines(p.file) || [];
  let { line } = p;
  // LuaTeX tells the line alone, which may be the one behind the \cite: that is on it, and nothing raised by hand
  if (!(p.place % 1048576)) {
    // in a row of a table it is typed there, and the marks of a table's notes are raised too
    const rest = lines.slice(/(?<!\\)&/.test(lines[line] || '') ? line : Math.max(0, line - 1), line + 1).join('\n');
    return /\\[a-z]*cite[a-zA-Z]*\*?\s*[[{]/.test(rest) && !/\\(?:textsuperscript|tnote|tablefootnotemark|footnotemark)(?![A-Za-z])/.test(rest);
  }
  // a place is the line and the column in one number (record.js)
  const bare = (text) => (text || '').replace(/(?<!\\)%[^\n]*$/, '');
  let typed = bare((lines[line] || '').slice(0, p.place % 1048576));
  if (/^\s*(?:\\(?:par|end|begin|bibliography)\b.*)?$/.test(typed)) typed = bare(lines[--line]);
  // the keys, or the brace before them, may begin some lines above: \cite%
  for (let n = 0; n < 9 && line > 0 && /^(?:\s*\{)?[^{}\\]*\}?[.,;:]?\s*$/.test(typed); n++) typed = bare(lines[--line]).trimEnd() + typed.trimStart();
  // cite puts the comma behind it before the number
  return CITED.test(typed.trimEnd().replace(/(?<=\})[.,;:]$/, ''));
}

/** Parts the text of a leaf at its raised numbers: [{ pieces, isRaised }]. */
function partsOf(pieces, before) {
  const parts = [];
  let base = before;
  for (const p of pieces) {
    const up = isText(p) ? isRaised(p, base) : parts.at(-1)?.up || false;
    if (parts.at(-1)?.up === up) parts.at(-1).pieces.push(p); else parts.push({ up, pieces: [p], before: base });
    if (isText(p) && !up) base = p;
  }
  return parts;
}

/** Has raised citations behind numbers, units and formulas told as references, in a paper in English. */
function nameCitations(doc, source) {
  const said = (text, isMore) => `reference${isMore ? 's' : ''} ${text.replace(/[\s)]+/g, '')}`;
  const visit = (list) => {
    /** What was read last: the piece on the line, and the words up to there. */
    let base = null;
    let words = '';
    for (let i = 0; i < list.length; i++) {
      const x = list[i];
      if (x.pieces) {
        const out = [];
        for (const { up, pieces, before } of partsOf(x.pieces, base)) {
          const text = textOf(leaf(pieces)).trim();
          const isCited = up && NUMBERS.test(text) && isTyped(pieces.find(isText), source);
          out.push(isCited ? element('Span', [leaf(pieces)], { alt: said(text, /\D\s*\d/.test(text)), language: 'en-US' }) : leaf(pieces));
          if (up) continue;
          words = words + textOf(leaf(pieces));
          base = pieces.findLast(isText) || before;
        }
        if (out.some((y) => y.alt)) { list.splice(i, 1, ...out); i += out.length - 1; }
        words = words.slice(-40);
        continue;
      }
      // a class that raises its numbers with $^{…}$
      const [sign, ...others] = x.role === 'Link' ? x.kids : [];
      if (isOfSource(x) && sign?.role === 'Formula' && !others.length && /^superscript /.test(sign.alt || '') && NUMBERS.test(textOf(sign).trim())) {
        const text = textOf(sign).trim();
        x.kids = [element('Span', [leaf(piecesOf(sign))], { alt: said(text, /\D\s*\d/.test(text)), language: 'en-US' })];
        continue;
      }
      const [first] = textPieces(x);
      if (isOfSource(x) && first && isRaised(first, base) && isQuantity(words) && NUMBERS.test(textOf(x).trim())) {
        // the others of 57,58 stand behind their comma
        const isJoined = (y) => !!y?.pieces && /^\s*[,–‐-]\s*$/.test(textOf(y));
        let last = i;
        while (isJoined(list[last + 1]) && list[last + 2] && isOfSource(list[last + 2])) last += 2;
        x.kids = [element('Span', x.kids, { alt: said(textOf(x).trim(), last > i), language: 'en-US' })];
        i = last;
        continue;
      }
      if (x.role === 'Formula' && !x.display) {
        base = textPieces(x).find((p) => p.size >= Math.max(...textPieces(x).map((q) => q.size)) - 0.01) || base;
        // whatever a formula ends with, a number behind it could be its
        words = '0';
        continue;
      }
      if (/^(Link|Span|Reference|Note|Lbl|Code|Figure)$/.test(x.role)) { if (/^(Link|Span|Code)$/.test(x.role) && first && !isRaised(first, base)) { words = textOf(x).slice(-40); base = textPieces(x).at(-1); } continue; }
      // the 2 of m c² is no source, also where the line has a \cite before the formula
      if (x.role !== 'Formula') visit(x.kids);
      base = null;
      words = '';
    }
  };
  visit(doc);
}

module.exports = { isCite: isTyped, nameCitations };
