/**
 * What authors set with a tabular and is no table: answers to choose from, each
 * with its letter, the sides of a statement around its sign, and pictures in
 * rows. Found before the heads of tables are weighed, so that nothing here gets
 * any.
 */
const { block, isImage, isText, piecesOf, wordsOf } = require('./elements.js');

const shows = (p) => isText(p) || isImage(p) || !!p.isSketch;
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];

/** (A), (B), (C) or 1), 2) or a. b.: marks that count from the first on, with a sign that no value has. */
function areMarks(labels) {
  const parts = labels.map((w) => /^([([]?)(\p{L}{1,4}|\d{1,2})([)\].:])$/u.exec(w));
  if (parts.length < 2 || !parts.every((m) => m && m[1] === parts[0][1] && m[3] === parts[0][3])) return false;
  const marks = parts.map((m) => m[2]);
  return [(i) => LETTERS[i], (i) => LETTERS[i]?.toUpperCase(), (i) => `${i + 1}`, (i) => ROMAN[i], (i) => ROMAN[i]?.toUpperCase()].some((mark) => marks.every((w, i) => w === mark(i)));
}

/** Takes the columns out that are empty from the first row to the last: a box thrown away, or room between pictures. */
function dropEmptyColumns(grid) {
  const columns = Math.max(0, ...grid.map((r) => r.cells.reduce((n, c) => Math.max(n, c.column + c.columns), 0)));
  for (let n = columns - 1; n >= 0; n--) {
    const cells = grid.map((r) => r.cells.find((c) => c.column <= n && c.column + c.columns > n));
    const own = cells.filter((c) => c && c.columns === 1);
    // a name over several columns goes over one less
    if (!own.length || own.some((c) => c.rows > 1 || c.pieces.some(shows))) continue;
    // Old mill over two columns, and by day below it behind a blank: that blank sets the second name in
    if (cells.some((c) => c && c.columns > 1 && c.column === n)) continue;
    if (columns < 3 || cells.every((c) => !c)) continue;
    grid.forEach((r, i) => {
      const c = cells[i];
      if (c?.columns === 1) r.cells.splice(r.cells.indexOf(c), 1);
      else if (c) c.columns--;
      for (const other of r.cells) if (other.column > n) other.column--;
    });
  }
}

/** Whether each row states something around a sign in the middle, x | = | y: lines of one statement, and no row or column has a name. */
const areStatements = (grid) => grid.length > 1 && grid.every((r) => r.cells.length === 3 && r.cells.every((c) => c.columns === 1 && c.rows === 1)
  && /^(?:=|≔|:=|≡|≤|≥|⊆|⊂|∼|≈|⇔|⇒|⟺|⟹)$/.test(wordsOf(r.cells[1].pieces.filter(isText)).trim()) && r.cells[2].pieces.some(shows)) && grid[0].cells[0].pieces.some(shows);

const SIGN = '(?:=|≔|:=|≡|≤|≥|⊆|⊂|∼|≈|⇔|⇒|⟺|⟹)';
/** A := | its matrix, and x | = y: definitions, one a row; Input: | all sacks, with more lines of it below: a few labels before their words. */
function areLabelled(grid) {
  if (grid.length < 2 || !grid.every((r) => r.cells.length === 2 && r.cells.every((c) => c.columns === 1 && c.rows === 1) && r.cells[1].pieces.some(shows)) || !grid[0].cells[0].pieces.some(shows)) return false;
  const words = (c) => wordsOf(c.pieces.filter(isText)).trim();
  const firsts = grid.map((r) => words(r.cells[0]));
  // two pictures in each row have no words at all
  if (!firsts[0]) return false;
  if (grid.every((r, i) => !firsts[i] || new RegExp(`${SIGN}$`).test(firsts[i].replace(/\s/g, ''))) || grid.every((r) => new RegExp(`^${SIGN}\\S`).test(words(r.cells[1]).replace(/\s/g, '')))) return true;
  return grid.length < 5 && firsts.every((w) => !w || (/^\p{Lu}[^:]{1,24}:$/u.test(w))) && grid.every((r) => /\p{L}{2}/u.test(words(r.cells[1])));
}

/** The rows of such statements as paragraphs; `inTable`: what a cell holds. */
const statements = (grid, inTable) => grid.map((r) => block('P', r.cells.flatMap((c) => inTable(c).flatMap((x) => (x.role === 'P' ? x.kids : [x])))));

/** Whether a picture is larger than a sign somebody compares in rows: about three lines of text high or wide. */
function isLarge(figure) {
  const boxes = piecesOf(figure).filter((p) => p.box).map((p) => p.box);
  const reach = (from, to) => Math.max(...boxes.map((b) => b[to])) - Math.min(...boxes.map((b) => b[from]));
  return boxes.length > 0 && Math.max(reach(0, 2), reach(1, 3)) > 36;
}
/** The pictures of a table that holds nothing else, row by row; null for others. */
function picturesIn(table) {
  const cells = table.kids.flatMap((r) => (r.role === 'TR' ? r.kids : r.kids.flatMap((y) => y.kids || [])));
  const filled = cells.filter((c) => c.kids.length);
  const own = filled.map((c) => c.kids.flatMap((k) => (k.role === 'P' ? k.kids : [k])));
  return filled.length > 1 && own.every((kids) => kids.length > 0 && kids.every((k) => k.role === 'Figure' && isLarge(k))) ? own.flat() : null;
}

module.exports = { areMarks, dropEmptyColumns, areStatements, areLabelled, statements, picturesIn };
