/** The words of a picture that is a PDF's page: whole pages put in with \includepdf cannot be tagged, only told. */
const { operators, multiply, TextState, PAINT } = require('./content.js');
const { Stream, Str } = require('./pdf.js');

const MOST_DEPTH = 5;
/** Forms may show each other many times over. */
const MOST_FORMS = 2000;

/** Lines of cells become a table only with this many of them, and this many columns. */
const LEAST_ROWS = 4;
const LEAST_COLUMNS = 3;

const wordsOfLine = (line) => line.cells.flatMap((c) => c.words.map((w) => w.text)).join(' ');

/** Where the words of a line stand: the number of the column for each, or null when one stands in two. */
function placesIn(columns, { cells }) {
  const places = [];
  for (const { words } of cells) {
    let at = -1;
    for (const word of words) {
      const over = columns.flatMap((c, k) => (word.from < c.to && word.to > c.from ? [k] : []));
      if (over.length > 1) return null;
      const away = (c) => Math.max(c.from - word.to, word.from - c.to);
      // a word beside its column goes with the one before it, or to the nearest
      if (over.length) [at] = over;
      else if (at < 0) at = columns.reduce((best, c, k) => (away(c) < away(columns[best]) ? k : best), 0);
      places.push([word, at]);
    }
  }
  return places;
}

/**
 * The rows of `lines` as cells in columns, '' where one is blank. Null when
 * no clear gaps go down between the columns, when hardly a row fills them,
 * when the lines are those of a table of contents, or when some seem to go
 * on with a cell above.
 */
function columnsOf(lines) {
  const size = Math.max(...lines.map((l) => l.size));
  const most = Math.max(...lines.map((l) => l.cells.length));
  const columns = [];
  for (const { from, to } of lines.filter((l) => l.cells.length === most).flatMap((l) => l.cells).sort((a, b) => a.from - b.from)) {
    const last = columns.at(-1);
    if (last && from < last.to) last.to = Math.max(last.to, to);
    else columns.push({ from, to });
  }
  if (columns.length < LEAST_COLUMNS || columns.length < most) return null;
  const placed = lines.map((l) => placesIn(columns, l));
  if (placed.includes(null)) return null;
  for (const [{ from, to }, k] of placed.flat()) Object.assign(columns[k], { from: Math.min(columns[k].from, from), to: Math.max(columns[k].to, to) });
  if (columns.some((c, k) => k && c.from - columns[k - 1].to < 0.3 * size)) return null;
  const rows = placed.map((words) => columns.map((_, k) => words.filter(([, at]) => at === k).map(([w]) => w.text).join(' ')));
  if (rows.flat().some((c) => /(\. ?){5}/.test(c))) return null;
  const filled = (row) => row.filter(Boolean).length;
  if (rows.some((row, k) => k && !row[0] && filled(row) * 2 <= row.length)) return null;
  const isWhole = (row) => row.every(Boolean);
  return isWhole(rows[0]) || rows.filter(isWhole).length * 2 > rows.length ? rows : null;
}

/** The table that begins at line `i`: { rows, next }, or null. Between its rows may stand the title of a group. */
function tableAt(lines, i) {
  if (lines[i].cells.length < 2) return null;
  let next = i + 1;
  const follows = (a, b) => a.y - b.y > 0.5 * a.size && a.y - b.y < 4 * a.size && a.angle === b.angle && !a.isMixed && !b.isMixed;
  while (next < lines.length && follows(lines[next - 1], lines[next])) next++;
  // what follows a table is no part of it, nor is a title above the next one
  for (let last = next; last - i >= LEAST_ROWS; last = lines.findLastIndex((l, k) => k < last - 1 && l.cells.length > 1) + 1) {
    if (lines[last - 1].cells.length < 2) continue;
    const rows = columnsOf(lines.slice(i, last));
    if (rows) return { rows, next: last };
  }
  return null;
}

/** A comma inside a cell is told from one between two. */
function sayTable(rows, isAll) {
  const between = rows.flat().some((c) => /,\s/.test(c)) ? '; ' : ', ';
  const size = `${isAll ? `${rows.length} rows and ` : ''}${rows[0].length} columns`;
  return `a table of ${size}: ${rows.map((row, i) => `row ${i + 1}: ${row.map((c) => c || 'blank').join(between)}`).join('. ')}. ${isAll ? 'End of the table.' : ''}`;
}

/** The words of lines, a table among them row by row. `isAll`: no line is missing at the end. */
function wordsOfLines(lines, isAll) {
  let out = '';
  for (let i = 0; i < lines.length; i++) {
    const table = tableAt(lines, i);
    const words = table ? sayTable(table.rows, isAll || table.next < lines.length) : wordsOfLine(lines[i]);
    out = /\p{Ll}-$/u.test(out) && /^\p{Ll}/u.test(words) && !table ? out.slice(0, -1) + words : `${out}${table && /[^\s.:;,]$/.test(out) ? ';' : ''} ${words}`;
    if (table) i = table.next - 1;
  }
  return out;
}

/** The text of a form in the order it is drawn, lines and words apart and a table by its rows, at most about `limit` characters; null when the form is blank. */
function wordsOfForm(pdf, fonts, form, limit) {
  const lines = [];
  let length = 0;
  let end = null;
  /** Whether the next character begins a word. */
  let hasEnded = true;
  let blank = true;
  let forms = 0;
  // rows are counted beyond what is told
  const most = 20 * limit;
  /** `m`: the matrix a character is drawn with. */
  const add = (text, m, size) => {
    const [cos, sin] = [m[0], m[1]].map((v) => v / (Math.hypot(m[0], m[1]) || 1));
    const [x, y] = [m[4] * cos + m[5] * sin, m[5] * cos - m[4] * sin];
    const angle = Math.round(Math.atan2(sin, cos) * 100);
    let line = lines.at(-1);
    length += text.length;
    if (!line || angle !== line.angle || Math.abs(y - end.y) > 0.5 * size) {
      lines.push(line = { y, size, angle, cos, sin, cells: [] });
      hasEnded = true;
    } else if (x - end.x > 0.15 * size || x < end.x - size) hasEnded = true;
    if (!text.trim()) { hasEnded = true; return; }
    if (hasEnded) {
      const last = line.cells.at(-1)?.words.at(-1);
      if (last && x < last.to - size) line.isMixed = true;
      const word = { from: x, to: x, text: '' };
      if (last && x >= last.to && x - last.to < 0.8 * size) line.cells.at(-1).words.push(word);
      else line.cells.push({ words: [word], from: x, to: x });
      hasEnded = false;
    }
    line.cells.at(-1).words.at(-1).text += text;
    end = { x, y };
  };
  /** Where the character just added ends. */
  const close = (text, [, , , , left, up]) => {
    const { cos, sin, cells } = lines.at(-1);
    end = { x: left * cos + up * sin, y: up * cos - left * sin };
    if (text.trim()) cells.at(-1).to = cells.at(-1).words.at(-1).to = end.x;
  };
  const read = (stream, outer, depth) => {
    if (stream instanceof Stream && stream.dict.get('Subtype')?.name === 'Image') blank = false;
    if (!(stream instanceof Stream) || stream.dict.get('Subtype')?.name !== 'Form' || depth > MOST_DEPTH || ++forms > MOST_FORMS) return;
    const resources = pdf.get(stream.dict.get('Resources')) || new Map();
    const named = pdf.get(resources.get('Font')) || new Map();
    const objects = pdf.get(resources.get('XObject')) || new Map();
    const state = new TextState((n) => (named.has(n) ? fonts.info(named.get(n)) : null));
    state.page = multiply((pdf.get(stream.dict.get('Matrix')) || [1, 0, 0, 1, 0, 0]).map((v) => pdf.get(v)), outer);
    for (const o of operators(pdf.data(stream))) {
      if (length > most) return;
      if (o.op === 'Do') { read(pdf.get(objects.get(o.args[0]?.name)), state.page, depth + 1); continue; }
      if (PAINT.has(o.op) || o.op === 'sh' || o.op === 'BI') blank = false;
      if (!['Tj', 'TJ', "'", '"'].includes(o.op)) { state.apply(o); continue; }
      if (o.op === "'" || o.op === '"') state.apply(o);
      const { font } = state;
      for (const x of o.op === 'TJ' ? o.args[0] : [o.args[o.args.length - 1]]) {
        if (typeof x === 'number') state.move(-x / 1000 * state.size);
        if (!(x instanceof Str) || !font) continue;
        for (let k = 0; k < x.bytes.length; k += font.twoBytes ? 2 : 1) {
          const code = font.twoBytes ? x.bytes[k] * 256 + (x.bytes[k + 1] || 0) : x.bytes[k];
          const m = state.matrix();
          const text = fonts.meaning(font, code);
          if (text) add(text, m, state.size * Math.hypot(m[0], m[1]));
          state.move(font.width(code) * state.size + state.spacing);
          if (text) close(text, state.matrix());
        }
      }
    }
  };
  read(form, [1, 0, 0, 1, 0, 0], 0);
  const words = wordsOfLines(lines, length <= most).normalize('NFC').replace(/[\0-\x1f\ufffd]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!words && blank) return null;
  return words.length > limit ? `${words.slice(0, limit).replace(/\s\S*$/, '')} …` : words;
}

module.exports = { wordsOfForm };
