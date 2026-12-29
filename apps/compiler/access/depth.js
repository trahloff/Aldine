/**
 * How deep things may stand in each other in what a document made: the writer
 * goes down such nesting by calls, and Node ends those at a depth nobody can
 * name. Each way in counts it, so that nothing behind has to. Papers have up
 * to 20 parts of a page in each other and formulas of 80 brackets.
 */
class TooDeep extends RangeError {
  constructor() { super('nested too deeply'); }
}

/** Paragraphs, boxes, tables and their cells in each other. */
const MOST_PARTS = 400;
/** Brackets of a formula's list as the record writes it: up to eight for a formula in a box in a formula. */
const MOST_BRACKETS = 1000;
/** Forms that show forms. */
const MOST_FORMS = 200;

/** The value of JSON from the record. */
function parseList(json) {
  let depth = 0;
  for (let i = 0; i < json.length; i++) {
    const c = json.charCodeAt(i);
    if (c === 34) { for (i++; i < json.length && json.charCodeAt(i) !== 34; i++) if (json.charCodeAt(i) === 92) i++; }
    else if (c === 91 || c === 123) { if (++depth > MOST_BRACKETS) throw new TooDeep(); }
    else if (c === 93 || c === 125) depth--;
  }
  return JSON.parse(json);
}

module.exports = { TooDeep, MOST_PARTS, MOST_FORMS, parseList };
